'use strict';
/**
 * credit-ledger.js — the durable, USD-backed prepaid ledger for LLM and
 * dashboard usage ("LLM Credits").
 *
 *   Unit: integer micro-Sparks (1 Spark = 1,000,000 micros; 1 Spark = USD_PER_SPARK, default $1).
 *   Integers only, never floats. See lib/credits/config.js.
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
const creditConfig = require('./config');

// Paid balance in integer micro-Sparks (1 Spark = 1,000,000 micros; value = USD_PER_SPARK).
const CURRENCY = 'SPARKS_MICRO';
// Pre-Dec-2026 ledger currency: integer "LLM credits" worth a fixed $0.001 each
// (historical rate, used ONLY to migrate those balances; see migrateLegacy()).
const LEGACY_CURRENCY = 'LLM_CREDITS';
const LEGACY_USD_EACH = 1 / 1000;
const MAX_AMOUNT = 1e15;   // 1e9 Sparks — far above any real balance, still a safe integer

class LedgerError extends Error { constructor(msg, code) { super(msg); this.name = 'LedgerError'; this.code = code || 'LEDGER_ERROR'; } }
class InsufficientCreditsError extends LedgerError { constructor(msg, info) { super(msg, 'INSUFFICIENT_CREDITS'); this.info = info || {}; } }
class CapExceededError extends LedgerError { constructor(msg, info) { super(msg, 'CAP_EXCEEDED'); this.info = info || {}; this.status = 429; } }

function assertUser(uid) {
  if (typeof uid !== 'string' || !uid.trim() || uid.length > 128) throw new LedgerError('valid userId required', 'BAD_USER');
}
function assertAmount(n) {
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_AMOUNT) throw new LedgerError('amount must be a positive integer number of micro-Sparks', 'BAD_AMOUNT');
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
CREATE TABLE IF NOT EXISTS llm_runs (
  id               TEXT   PRIMARY KEY,
  user_id          TEXT   NOT NULL,
  agent            TEXT   NOT NULL DEFAULT '',
  mode             TEXT   NOT NULL,
  status           TEXT   NOT NULL,
  route            TEXT,
  day              TEXT   NOT NULL,
  estimate_micros  BIGINT NOT NULL DEFAULT 0,
  hold_micros      BIGINT NOT NULL DEFAULT 0,
  charged_micros   BIGINT NOT NULL DEFAULT 0,
  estimate_usd     DOUBLE PRECISION NOT NULL DEFAULT 0,
  provider_usd     DOUBLE PRECISION NOT NULL DEFAULT 0,
  usd_per_spark    DOUBLE PRECISION NOT NULL,
  provider         TEXT,
  model            TEXT,
  input_tokens     BIGINT NOT NULL DEFAULT 0,
  output_tokens    BIGINT NOT NULL DEFAULT 0,
  meta             TEXT,
  created_at       TEXT   NOT NULL,
  finished_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_llm_runs_user_day ON llm_runs (user_id, day);
CREATE INDEX IF NOT EXISTS idx_llm_runs_day ON llm_runs (day);
CREATE TABLE IF NOT EXISTS credit_flags (
  name       TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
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
    return { userId: uid, currency: this.currency, balance, reserved, available: balance - reserved, usd: creditConfig.usdForMicros(balance), sparks: creditConfig.formatSparks(balance), availableSparks: creditConfig.formatSparks(balance - reserved) };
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
  /**
   * reserve(uid, amount, purpose, key, ttlMs | { ttlMs, run, caps })
   *   run  — receipt fields { agent, route, estimateMicros, estimateUsd } (writes an llm_runs row)
   *   caps — { userDailyMicros, agentDailyMicros, globalDailyUsd } checked INSIDE the
   *          same transaction as the hold (spent today + live holds + this hold).
   */
  async reserve(uid, amount, purpose, idempotencyKey, ttlOrOpts) {
    const opts = typeof ttlOrOpts === 'object' && ttlOrOpts ? ttlOrOpts : { ttlMs: ttlOrOpts };
    const ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : 10 * 60 * 1000;
    assertUser(uid); assertAmount(amount); assertKind(purpose); assertKey(idempotencyKey);
    await this.ready();
    return this.db.tx(async (t) => {
      const existing = await t.get('SELECT * FROM credit_reservations WHERE idempotency_key = ?', [idempotencyKey]);
      if (existing) return { replayed: true, id: existing.id, amount: num(existing.amount), status: existing.status };
      const acct = await this._account(t, uid);
      const available = acct.balance - acct.reserved;
      if (available < amount) throw new InsufficientCreditsError('insufficient credits', { needed: amount, available });
      const run = opts.run || null;
      if (opts.caps) await this._checkCaps(t, uid, (run && run.agent) || '', amount, (run && run.estimateUsd) || 0, opts.caps);
      const id = 'res_' + crypto.randomUUID();
      const created = this.clock();
      if (run) await this._insertRun(t, { id, uid, mode: 'credits', status: 'held', hold: amount, ...run });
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
      await this._finishRun(t, reservationId, 'settled', charge, { ...(opts.receipt || {}), overrunMicros: Math.max(0, actualAmount - held) });
      return { replayed: false, charged: charge, capped: actualAmount > held, balance: acct.balance - charge };
    });
  }

  /** Free a hold without charging (provider failed, request cancelled). */
  async release(reservationId, opts = {}) {
    await this.ready();
    return this.db.tx(async (t) => {
      const lock = this.db.dialect === 'pg' ? ' FOR UPDATE' : '';
      const r = await t.get('SELECT * FROM credit_reservations WHERE id = ?' + lock, [reservationId]);
      if (!r) throw new LedgerError('unknown reservation', 'NO_RESERVATION');
      if (r.status !== 'held') return { replayed: true, status: r.status };
      const acct = await this._account(t, r.user_id);
      await t.run('UPDATE credit_accounts SET reserved = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [Math.max(0, acct.reserved - num(r.amount)), now(), r.user_id, this.currency]);
      await t.run('UPDATE credit_reservations SET status = ? WHERE id = ?', ['released', reservationId]);
      await this._finishRun(t, reservationId, opts.status || 'failed', 0, opts.receipt || {});
      return { replayed: false, status: 'released' };
    });
  }

  /**
   * One-time, idempotent move of a pre-Dec-2026 "LLM credits" balance
   * (LLM_CREDITS, $0.001 each) into micro-Sparks at equal dollar value:
   *   micros = credits × $0.001 ÷ USD_PER_SPARK × 1,000,000   (= credits × 1,000 at $1/Spark)
   * Both legs are written to the append-only log in ONE transaction. Skipped
   * (retried later) while the legacy account still has live holds.
   */
  async migrateLegacy(uid) {
    assertUser(uid);
    await this.ready();
    return this.db.tx(async (t) => {
      const lock = this.db.dialect === 'pg' ? ' FOR UPDATE' : '';
      const old = await t.get('SELECT balance, reserved FROM credit_accounts WHERE user_id = ? AND currency = ?' + lock, [uid, LEGACY_CURRENCY]);
      if (!old || num(old.balance) <= 0) return { migrated: 0 };
      if (num(old.reserved) > 0) return { migrated: 0, pending: true };
      const credits = num(old.balance);
      const micros = Math.round((credits * LEGACY_USD_EACH / creditConfig.USD_PER_SPARK) * creditConfig.MICROS_PER_SPARK);
      const key = 'migrate:llm_credits:' + uid + ':' + credits + ':' + (await t.get('SELECT COUNT(*) AS n FROM credit_transactions WHERE user_id = ? AND currency = ?', [uid, LEGACY_CURRENCY])).n;
      if (await this._prior(t, key + ':in')) return { migrated: 0, replayed: true };
      await t.run('INSERT INTO credit_transactions (user_id, currency, amount, kind, ref, idempotency_key, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [uid, LEGACY_CURRENCY, -credits, 'migration_out', CURRENCY, key + ':out', JSON.stringify({ toMicros: micros }), now()]);
      await t.run('UPDATE credit_accounts SET balance = 0, updated_at = ? WHERE user_id = ? AND currency = ?', [now(), uid, LEGACY_CURRENCY]);
      const acct = await this._account(t, uid);
      if (micros > 0) {
        await this._append(t, { uid, amount: micros, kind: 'migration_in', ref: LEGACY_CURRENCY, key: key + ':in', meta: { fromCredits: credits, usdEach: LEGACY_USD_EACH } });
        await t.run('UPDATE credit_accounts SET balance = ?, updated_at = ? WHERE user_id = ? AND currency = ?', [acct.balance + micros, now(), uid, this.currency]);
      }
      return { migrated: micros, fromCredits: credits };
    });
  }

  /** Migrate every legacy account (boot-time job; safe to run repeatedly). */
  async migrateAllLegacy() {
    await this.ready();
    const rows = await this.db.all('SELECT user_id FROM credit_accounts WHERE currency = ? AND balance > 0', [LEGACY_CURRENCY]);
    let n = 0;
    for (const r of rows) { try { const x = await this.migrateLegacy(r.user_id); if (x.migrated) n++; } catch (e) { console.error('[credits] legacy migration failed for one account:', e && e.message); } }
    return n;
  }

  /* ── receipts (llm_runs) ─────────────────────────────────────────────── */
  _day(ms) { return new Date(ms == null ? this.clock() : ms).toISOString().slice(0, 10); }

  async _insertRun(t, r) {
    await t.run('INSERT INTO llm_runs (id, user_id, agent, mode, status, route, day, estimate_micros, hold_micros, charged_micros, estimate_usd, provider_usd, usd_per_spark, provider, model, input_tokens, output_tokens, meta, created_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [r.id, r.uid, String(r.agent || '').slice(0, 64), r.mode, r.status, r.route ? String(r.route).slice(0, 64) : null, this._day(),
        Math.max(0, Math.floor(r.estimateMicros || 0)), Math.max(0, Math.floor(r.hold || 0)), Math.max(0, Math.floor(r.charged || 0)),
        Number(r.estimateUsd) || 0, Number(r.providerUsd) || 0, creditConfig.USD_PER_SPARK,
        r.provider ? String(r.provider).slice(0, 64) : null, r.model ? String(r.model).slice(0, 128) : null,
        Math.max(0, Math.floor(r.inputTokens || 0)), Math.max(0, Math.floor(r.outputTokens || 0)),
        r.meta ? JSON.stringify(r.meta) : null, now(), r.status === 'held' ? null : now()]);
  }

  async _finishRun(t, id, status, charged, rc) {
    const meta = {};
    for (const k of ['termsConfirmed', 'overrunMicros', 'error', 'byok', 'pricing']) if (rc[k] !== undefined) meta[k] = rc[k];
    await t.run('UPDATE llm_runs SET status = ?, charged_micros = ?, provider_usd = ?, provider = COALESCE(?, provider), model = COALESCE(?, model), input_tokens = ?, output_tokens = ?, meta = ?, finished_at = ? WHERE id = ?',
      [status, charged, Number(rc.providerUsd) || 0, rc.provider ? String(rc.provider).slice(0, 64) : null, rc.model ? String(rc.model).slice(0, 128) : null,
        Math.max(0, Math.floor(rc.inputTokens || 0)), Math.max(0, Math.floor(rc.outputTokens || 0)), Object.keys(meta).length ? JSON.stringify(meta) : null, now(), id]);
  }

  async _checkCaps(t, uid, agent, holdMicros, holdUsd, caps) {
    const day = this._day();
    const used = 'SUM(CASE WHEN status = ? THEN hold_micros ELSE charged_micros END)';
    if (caps.userDailyMicros > 0) {
      const row = await t.get('SELECT ' + used + ' AS c FROM llm_runs WHERE user_id = ? AND day = ? AND mode = ?', ['held', uid, day, 'credits']);
      if (num(row && row.c) + holdMicros > caps.userDailyMicros) throw new CapExceededError('daily spending cap reached for this account', { cap: 'user_daily', limit: caps.userDailyMicros, used: num(row && row.c) });
    }
    if (caps.agentDailyMicros > 0 && agent) {
      const row = await t.get('SELECT ' + used + ' AS c FROM llm_runs WHERE user_id = ? AND agent = ? AND day = ? AND mode = ?', ['held', uid, agent, day, 'credits']);
      if (num(row && row.c) + holdMicros > caps.agentDailyMicros) throw new CapExceededError('daily spending cap reached for this agent', { cap: 'agent_daily', limit: caps.agentDailyMicros, used: num(row && row.c), agent });
    }
    if (caps.globalDailyUsd > 0) {
      const spent = await this._globalUsd(t, day);
      if (spent + (Number(holdUsd) || 0) > caps.globalDailyUsd) throw new CapExceededError('the platform daily model budget is used up — try again tomorrow or use your own key', { cap: 'global_daily' });
    }
  }

  async _globalUsd(t, day) {
    const row = await t.get("SELECT SUM(CASE WHEN status = 'held' THEN estimate_usd ELSE provider_usd END) AS u FROM llm_runs WHERE day = ? AND mode <> 'byok'", [day || this._day()]);
    return Number(row && row.u) || 0;
  }

  /** Platform-paid model spend today (USD), live holds counted at their estimate. */
  async globalSpentToday() { await this.ready(); return this._globalUsd(this.db, this._day()); }

  /** Receipt for a run that holds no credits (demo pool, BYOK, refused). */
  async recordRun(r) {
    assertUser(r.uid);
    await this.ready();
    const id = r.id || ('run_' + crypto.randomUUID());
    await this._insertRun(this.db, { ...r, id, status: r.status || 'settled' });
    return { id };
  }

  async runs(uid, limit = 50) {
    assertUser(uid);
    await this.ready();
    const n = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const rows = await this.db.all('SELECT id, agent, mode, status, route, day, estimate_micros, hold_micros, charged_micros, usd_per_spark, provider, model, input_tokens, output_tokens, meta, created_at, finished_at FROM llm_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ' + n, [uid]);
    return rows.map((r) => ({
      id: r.id, agent: r.agent, mode: r.mode, status: r.status, route: r.route, day: r.day,
      estimateMicros: num(r.estimate_micros), holdMicros: num(r.hold_micros), chargedMicros: num(r.charged_micros),
      chargedSparks: creditConfig.formatSparks(num(r.charged_micros)),
      chargedUsd: +((num(r.charged_micros) / creditConfig.MICROS_PER_SPARK) * Number(r.usd_per_spark)).toFixed(6),
      provider: r.provider, model: r.model, inputTokens: num(r.input_tokens), outputTokens: num(r.output_tokens),
      meta: r.meta ? JSON.parse(r.meta) : null, createdAt: r.created_at, finishedAt: r.finished_at,
    }));
  }

  /* ── kill switch (DB flag; LLM_KILL_SWITCH env forces it on) ─────────── */
  async getFlag(name) {
    await this.ready();
    const row = await this.db.get('SELECT value FROM credit_flags WHERE name = ?', [name]);
    return row ? row.value : null;
  }
  async setFlag(name, value) {
    await this.ready();
    await this.db.run('INSERT INTO credit_flags (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [name, String(value), now()]);
  }
  async killSwitchOn() {
    if (creditConfig.guards().killSwitch) return true;
    return (await this.getFlag('llm_kill_switch')) === 'on';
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
/** USD → micro-Sparks, rounded UP so we never under-charge. */
function microsForUsd(usd) { return creditConfig.microsForUsd(usd); }

let _default = null;
function getDefault() { if (!_default) _default = new CreditLedger(); return _default; }

module.exports = { CreditLedger, LedgerError, InsufficientCreditsError, CapExceededError, CURRENCY, LEGACY_CURRENCY, microsForUsd, schema, getDefault, _setDefaultForTests(l) { _default = l; } };
