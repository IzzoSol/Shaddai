'use strict';
/**
 * credit-ledger.js — the durable, USD-backed prepaid ledger for LLM and
 * dashboard usage ("LLM Credits").
 *
 *   1 credit = $0.001 (one tenth of a cent). Integers only, never floats.
 *
 * This is deliberately a DIFFERENT currency from in-game Sparks
 * (economy-service.js). Game spending can never touch this ledger: there is no
 * code path from a Sparks spend to a credit debit. The only link between the
 * two is the optional, one-way, rate-limited bridge in ./bridge.js, which is
 * OFF by default.
 *
 * Guarantees
 *   - Append-only transaction log (UPDATE/DELETE blocked by DB triggers).
 *   - Every mutation carries an idempotency key (UNIQUE) — retries never
 *     double-charge or double-grant.
 *   - Balance and log change in ONE database transaction.
 *   - balance >= 0 and reserved >= 0 enforced by CHECK constraints.
 *   - Reserve-then-settle for LLM calls: hold the max cost before calling the
 *     provider, settle the real cost after, release on failure. Stale holds
 *     auto-expire.
 *   - Fails CLOSED: any storage error surfaces as an error, never as "free".
 */
const crypto = require('crypto');

const CURRENCY = 'LLM_CREDITS';
const USD_PER_CREDIT = 0.001;
const MAX_AMOUNT = 1e12;

class LedgerError extends Error { constructor(msg, code) { super(msg); this.name = 'LedgerError'; this.code = code || 'LEDGER_ERROR'; } }
class InsufficientCreditsError extends LedgerError { constructor(msg, info) { super(msg, 'INSUFFICIENT_CREDITS'); this.info = info || {}; } }

function assertUser(uid) {
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128) throw new LedgerError('valid userId required', 'BAD_USER');
}
function assertAmount(n) {
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_AMOUNT) throw new LedgerError('amount must be a positive integer number of credits', 'BAD_AMOUNT');
}
function assertKey(k) {
  if (typeof k !== 'string' || k.length < 1 || k.length > 200) throw new LedgerError('idempotency key required (1-200 chars)', 'BAD_KEY');
}
function assertKind(k) {
  if (typeof k !== 'string' || !/^[a-z0-9_:.-]{1,64}$/i.test(k)) throw new LedgerError('kind must be a short identifier', 'BAD_KIND');
}
const now = () => new Date().toISOString();
const num = (v) => (v == null ? 0 : Number(v));

function schema(dialect) {
  const id = dialect === 'pg' ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const base = `
CREATE TABLE IF NOT EXISTS credit_accounts (
  user_id    TEXT   NOT NULL,
  currency   TEXT   NOT NULL,
  balance    BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  reserved   BIGINT NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  updated_at TEXT   NOT NULL,
  PRIMARY KEY (user_id, currency)
);
CREATE TABLE IF NOT EXISTS credit_transactions (
  id              ${id},
  user_id         TEXT   NOT NULL,
  currency        TEXT   NOT NULL,
  amount          BIGINT NOT NULL,
  kind            TEXT   NOT NULL,
  ref             TEXT,
  idempotency_key TEXT   NOT NULL UNIQUE,
  meta            TEXT,
  created_at      TEXT   NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_tx_user ON credit_transactions (user_id, currency, id);
CREATE TABLE IF NOT EXISTS credit_reservations (
  id              TEXT   PRIMARY KEY,
  user_id         TEXT   NOT NULL,
  currency        TEXT   NOT NULL,
  amount          BIGINT NOT NULL CHECK (amount > 0),
  status          TEXT   NOT NULL,
  purpose         TEXT   NOT NULL,
  idempotency_key TEXT   NOT NULL UNIQUE,
  settled_amount  BIGINT,
  created_at      TEXT   NOT NULL,
  expires_at      TEXT   NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_res_status ON credit_reservations (status, expires_at);
`;
  const guard = dialect === 'pg' ? `
CREATE OR REPLACE FUNCTION credit_tx_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'credit_transactions is append-only'; END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS credit_tx_no_update ON credit_transactions;
CREATE TRIGGER credit_tx_no_update BEFORE UPDATE OR DELETE ON credit_transactions
  FOR EACH ROW EXECUTE FUNCTION credit_tx_append_only();
` : `
CREATE TRIGGER IF NOT EXISTS credit_tx_no_update BEFORE UPDATE ON credit_transactions
BEGIN SELECT RAISE(ABORT, 'credit_transactions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS credit_tx_no_delete BEFORE DELETE ON credit_transactions
BEGIN SELECT RAISE(ABORT, 'credit_transactions is append-only'); END;
`;
  return base + guard;
}

class CreditLedger {
  /** @param {{db?: object, currency?: string, clock?: () => number}} opts */
  constructor(opts = {}) {
    this.db = opts.db || require('../db').getDefault();
    this.currency = opts.currency || CURRENCY;
    this.clock = opts.clock || (() => Date.now());
    this._ready = null;
  }

  ready() {
    if (!this._ready) this._ready = this.db.exec(schema(this.db.dialect));
    return this._ready;
  }

  async _account(t, uid) {
    await t.run('INSERT INTO credit_accounts (user_id, currency, balance, reserved, updated_at) VALUES (?, ?, 0, 0, ?) ON CONFLICT DO NOTHING', [uid, this.currency, now()]);
    const lock = this.db.dialect === 'pg' ? ' FOR UPDATE' : '';
    const row = await t.get('SELECT balance, reserved FROM credit_accounts WHERE user_id = ? AND currency = ?' + lock, [uid, this.currency]);
    return { balance: num(row.balance), reserved: num(row.reserved) };
  }

  async _prior(t, key) {
    return t.get('SELECT * FROM credit_transactions WHERE idempotency_key = ?', [key]);
  }

  async _append(t, { uid, amount, kind, ref, key, meta }) {
    await t.run('INSERT INTO credit_transactions (user_id, currency, amount, kind, ref, idempotency_key, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [uid, this.currency, amount, kind, ref == null ? null : String(ref), key, meta ? JSON.stringify(meta) : null, now()]);
  }

  async balance(uid) {
    assertUser(uid);
    await this.ready();
    const row = await this.db.get('SELECT balance, reserved FROM credit_accounts WHERE user_id = ? AND currency = ?', [uid, this.currency]);
    const balance = row ? num(row.balance) : 0;
    const reserved = row ? num(row.reserved) : 0;
    return { userId: uid, currency: this.currency, balance, reserved, available: balance - reserved, usd: +(balance * USD_PER_CREDIT).toFixed(3) };
  }

  async history(uid, limit = 50) {
    assertUser(uid);
    await this.ready();
    const n = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 500);
    const rows = await this.db.all('SELECT id, amount, kind, ref, created_at FROM credit_transactions WHERE user_id = ? AND currency = ? ORDER BY id DESC LIMIT ' + n, [uid, this.currency]);
    return rows.map((r) => ({ id: num(r.id), amount: num(r.amount), kind: r.kind, ref: r.ref, created_at: r.created_at }));
  }

  /** Add credits (purchase, admin grant, migration, token top-up). */
  async grant(uid, amount, kind, idempotencyKey, opts = {}) {
    assertUser(uid); assertAmount(amount); assertKind(kind); assertKey(idempotencyKey);
    await this.ready();
    return this.db.tx(async (t) => {
      const prior = await this._prior(t, idempotencyKey);
      if (prior) return { replayed: true, ...(await this._account(t, uid)) };
      const acct = await this._account(t, uid);
      await this._append(t, { uid, amount, kind, ref: opts.ref, key: idempotencyKey, meta: opts.meta });
      const balance = acct.balance + amount;
      await t.run('UPDATE credit_accounts SET balance = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [balance, now(), uid, this.currency]);
      return { replayed: false, balance, reserved: acct.reserved };
    });
  }

  /** Immediate debit for a fixed-price action. Never goes negative. */
  async debit(uid, amount, kind, idempotencyKey, opts = {}) {
    assertUser(uid); assertAmount(amount); assertKind(kind); assertKey(idempotencyKey);
    await this.ready();
    return this.db.tx(async (t) => {
      const prior = await this._prior(t, idempotencyKey);
      if (prior) return { replayed: true, ...(await this._account(t, uid)) };
      const acct = await this._account(t, uid);
      const available = acct.balance - acct.reserved;
      if (available < amount) throw new InsufficientCreditsError('insufficient credits', { needed: amount, available });
      await this._append(t, { uid, amount: -amount, kind, ref: opts.ref, key: idempotencyKey, meta: opts.meta });
      const balance = acct.balance - amount;
      await t.run('UPDATE credit_accounts SET balance = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [balance, now(), uid, this.currency]);
      return { replayed: false, balance, reserved: acct.reserved, charged: amount };
    });
  }

  /** Hold `amount` credits before an LLM call. Idempotent on the key. */
  async reserve(uid, amount, purpose, idempotencyKey, ttlMs = 10 * 60 * 1000) {
    assertUser(uid); assertAmount(amount); assertKind(purpose); assertKey(idempotencyKey);
    await this.ready();
    return this.db.tx(async (t) => {
      const existing = await t.get('SELECT * FROM credit_reservations WHERE idempotency_key = ?', [idempotencyKey]);
      if (existing) return { replayed: true, id: existing.id, amount: num(existing.amount), status: existing.status };
      const acct = await this._account(t, uid);
      const available = acct.balance - acct.reserved;
      if (available < amount) throw new InsufficientCreditsError('insufficient credits', { needed: amount, available });
      const id = 'res_' + crypto.randomUUID();
      const created = this.clock();
      await t.run('INSERT INTO credit_reservations (id, user_id, currency, amount, status, purpose, idempotency_key, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, uid, this.currency, amount, 'held', purpose, idempotencyKey, new Date(created).toISOString(), new Date(created + ttlMs).toISOString()]);
      await t.run('UPDATE credit_accounts SET reserved = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [acct.reserved + amount, now(), uid, this.currency]);
      return { replayed: false, id, amount, status: 'held' };
    });
  }

  /** Charge the real cost (capped at the hold) and free the rest. */
  async settle(reservationId, actualAmount, opts = {}) {
    if (!Number.isSafeInteger(actualAmount) || actualAmount < 0) throw new LedgerError('actualAmount must be a non-negative integer', 'BAD_AMOUNT');
    await this.ready();
    return this.db.tx(async (t) => {
      const lock = this.db.dialect === 'pg' ? ' FOR UPDATE' : '';
      const r = await t.get('SELECT * FROM credit_reservations WHERE id = ?' + lock, [reservationId]);
      if (!r) throw new LedgerError('unknown reservation', 'NO_RESERVATION');
      if (r.status === 'settled') return { replayed: true, charged: num(r.settled_amount) };
      if (r.status !== 'held') throw new LedgerError('reservation is ' + r.status, 'RESERVATION_CLOSED');
      const held = num(r.amount);
      const charge = Math.min(actualAmount, held);
      const acct = await this._account(t, r.user_id);
      if (charge > 0) {
        await this._append(t, { uid: r.user_id, amount: -charge, kind: r.purpose, ref: reservationId, key: 'settle:' + reservationId, meta: opts.meta });
      }
      await t.run('UPDATE credit_accounts SET balance = ?, reserved = ?, updated_at = ? WHERE user_id = ? AND currency = ?',
        [acct.balance - charge, Math.max(0, acct.reserved - held), now(), r.user_id, this.currency]);
      await t.run('UPDATE credit_reservations SET status = ?, settled_amount = ? WHERE id = ?', ['settled', charge, reservationId]);
      return { replayed: false, charged: charge, capped: actualAmount > held, balance: acct.balance - charge };
    });
  }

  /** Free a hold without charging (provider failed, request cancelled). */
  async release(reservationId) {
    await this.ready();
    return this.db.tx(async (t) => {
      const lock = this.db.dialect === 'pg' ? ' FOR UPDATE' : '';
      const r = await t.get('SELECT * FROM credit_reservations WHERE id = ?' + lock, [reservationId]);
      if (!r) throw new LedgerError('unknown reservation', 'NO_RESERVATION');
      if (r.status !== 'held') return { replayed: true, status: r.status };
      const acct = await this._account(t, r.user_id);
      await t.run('UPDATE credit_accounts SET reserved = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [Math.max(0, acct.reserved - num(r.amount)), now(), r.user_id, this.currency]);
      await t.run('UPDATE credit_reservations SET status = ? WHERE id = ?', ['released', reservationId]);
      return { replayed: false, status: 'released' };
    });
  }

  /** Release holds whose TTL passed (crash between reserve and settle). */
  async expireStale() {
    await this.ready();
    const rows = await this.db.all('SELECT id FROM credit_reservations WHERE status = ? AND expires_at < ?', ['held', new Date(this.clock()).toISOString()]);
    for (const r of rows) { try { await this.release(r.id); } catch (_) { /* raced */ } }
    return rows.length;
  }
}

/** Credits for a USD amount, rounded UP so we never under-charge. */
function creditsForUsd(usd) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.ceil(n / USD_PER_CREDIT - 1e-9);
}

let _default = null;
function getDefault() { if (!_default) _default = new CreditLedger(); return _default; }

module.exports = { CreditLedger, LedgerError, InsufficientCreditsError, CURRENCY, USD_PER_CREDIT, creditsForUsd, schema, getDefault, _setDefaultForTests(l) { _default = l; } };
