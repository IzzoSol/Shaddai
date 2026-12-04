'use strict';
/**
 * joins.js — joining a world, free or for a Spark entry fee.
 *
 * Money rules (same unit and ledger as the LLM meter — lib/credits):
 *   - Integer micro-Sparks only (1 Spark = 1,000,000 micros, $1 by default).
 *   - The price is read from the DATABASE on the server. A client may send the
 *     price it saw (expectedMicros) so a changed price is refused, but it can
 *     never set one.
 *   - Reserve → activate → settle. The hold is taken first; nothing is charged
 *     until the join is certain. If the join fails for any reason the hold is
 *     released (nothing was charged); if it fails AFTER settling, the full
 *     price is credited back (a refund entry in the append-only log).
 *   - Every attempt has an Idempotency-Key and writes a receipt row. A retry
 *     with the same key replays the same result and never charges twice.
 *   - Per-user daily spend cap and per-join maximum; a kill switch (env or the
 *     ledger flag worlds_paid_joins=off) stops paid joins while free ones work.
 *   - Creator earnings are written to a SEPARATE currency in the same ledger
 *     (WORLD_EARNINGS_MICRO). That balance cannot pay for model calls or
 *     anything else, and there is no payout or cash-out path: the cash-out
 *     route stays disabled behind WORLDS_PAYOUTS_ENABLED. No real-money or token
 *     movement exists in this code.
 */
const crypto = require('crypto');
const creditConfig = require('../credits/config');
const { InsufficientCreditsError, LedgerError, CreditLedger } = require('../credits/credit-ledger');

const EARNINGS_CURRENCY = 'WORLD_EARNINGS_MICRO';
const PLATFORM_ACCOUNT = '__platform__';

class JoinError extends Error {
  constructor(msg, code, status, extra) { super(msg); this.name = 'JoinError'; this.code = code; this.status = status || 400; this.extra = extra || {}; }
}

function intEnv(v, d) { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : d; }

function config(env = process.env) {
  const sp = creditConfig.sparksToMicros;
  return {
    minEntryMicros: sp(intEnv(env.WORLDS_MIN_ENTRY_SPARKS, 0.05)),
    maxEntryMicros: sp(intEnv(env.WORLDS_MAX_ENTRY_SPARKS, 25)),
    userDailyCapMicros: sp(intEnv(env.WORLDS_JOIN_DAILY_CAP_SPARKS, 50)),   // 0 = off (balance still enforced)
    platformFeeBps: Math.min(5000, Math.floor(intEnv(env.WORLDS_PLATFORM_FEE_BPS, 1000))),   // 10% default, max 50%
    holdTtlMs: 2 * 60 * 1000,
    pendingStaleMs: 5 * 60 * 1000,
    paidJoinsKill: /^(1|true|on|yes)$/i.test(String(env.WORLDS_PAID_JOINS_DISABLED || '')),
    payoutsEnabled: /^(1|true|on|yes)$/i.test(String(env.WORLDS_PAYOUTS_ENABLED || '')),
  };
}

/** Sparks (number/string from a form) → validated entry price in micros. 0 = free. */
function entryToMicros(sparks, cfg = config()) {
  if (sparks === undefined || sparks === null || sparks === '' || Number(sparks) === 0) return 0;
  const s = Number(sparks);
  if (!Number.isFinite(s) || s < 0) throw new JoinError('entry fee must be 0 or a positive number of Sparks', 'BAD_PRICE', 400);
  const micros = Math.round(s * creditConfig.MICROS_PER_SPARK);
  if (micros % 10000 !== 0) throw new JoinError('entry fee can have at most 2 decimals', 'BAD_PRICE', 400);
  if (micros < cfg.minEntryMicros) throw new JoinError('minimum entry fee is ' + creditConfig.formatSparks(cfg.minEntryMicros) + ' Sparks', 'BAD_PRICE', 400);
  if (micros > cfg.maxEntryMicros) throw new JoinError('maximum entry fee is ' + creditConfig.formatSparks(cfg.maxEntryMicros) + ' Sparks', 'BAD_PRICE', 400);
  return micros;
}

function split(price, bps) {
  const fee = Math.floor((price * bps) / 10000);
  return { fee, creator: price - fee };
}

class WorldJoins {
  /**
   * @param {{store, ledger, earnings?, presence?, env?, hooks?}} o
   *   hooks.beforeSettle / hooks.afterSettle are test seams (throw to simulate failure).
   */
  constructor(o) {
    this.store = o.store;
    this.ledger = o.ledger;
    this.earnings = o.earnings || new CreditLedger({ db: o.ledger.db, currency: EARNINGS_CURRENCY });
    this.presence = o.presence || null;
    this.env = o.env || process.env;
    this.hooks = o.hooks || {};
    this.clock = o.clock || (() => Date.now());
  }
  cfg() { return config(this.env); }
  _day() { return new Date(this.clock()).toISOString().slice(0, 10); }

  async pausedPaid() {
    if (this.cfg().paidJoinsKill) return true;
    try { return (await this.ledger.getFlag('worlds_paid_joins')) === 'off'; } catch (_) { return true; }   // fail closed
  }

  /** Server-side price quote shown to the user before they confirm. */
  async quote(worldId, uid) {
    const w = await this.store.get(worldId);
    if (!w || w.status !== 'published') throw new JoinError('world not found', 'NOT_FOUND', 404);
    const cfg = this.cfg();
    const { fee, creator } = split(w.entryMicros, cfg.platformFeeBps);
    const member = uid ? await this.store.member(worldId, uid) : null;
    return {
      worldId, free: w.entryMicros === 0, priceMicros: w.entryMicros, priceSparks: creditConfig.formatSparks(w.entryMicros),
      usd: creditConfig.usdForMicros(w.entryMicros), feeMicros: fee, creatorMicros: creator,
      alreadyJoined: !!(member && member.status === 'active') || (!!uid && uid === w.ownerId),
      note: w.entryMicros ? 'Charged only if the join succeeds. A failed join is refunded in full.' : 'Free to join.',
    };
  }

  async join({ worldId, uid, idempotencyKey, expectedMicros }) {
    if (!uid) throw new JoinError('sign in to join a world', 'AUTH', 401);
    const w = await this.store.get(worldId);
    if (!w || w.status !== 'published') {
      if (!(w && w.ownerId === uid && w.status !== 'removed')) throw new JoinError('world not found', 'NOT_FOUND', 404);
    }
    // the owner always walks into their own world, free, even as a draft
    if (w.ownerId === uid) return { ok: true, free: true, owner: true, receipt: null };
    const existing = await this.store.member(worldId, uid);
    if (existing && existing.status === 'active') return { ok: true, already: true, receipt: null };

    const price = w.entryMicros;       // never from the client
    if (expectedMicros != null && Number(expectedMicros) !== price) {
      throw new JoinError('the entry price changed', 'PRICE_CHANGED', 409, { priceMicros: price, priceSparks: creditConfig.formatSparks(price) });
    }
    this._capacity(w);

    if (price === 0) return this._joinFree(w, uid, idempotencyKey);
    return this._joinPaid(w, uid, idempotencyKey, price);
  }

  _capacity(w) {
    if (!this.presence) return;
    if (this.presence.count(w.id) >= w.maxPlayers) throw new JoinError('this world is full right now', 'WORLD_FULL', 409);
  }

  async _joinFree(w, uid, key) {
    const db = this.store.db;
    const ts = new Date(this.clock()).toISOString();
    await db.tx(async (t) => {
      const m = await t.run('INSERT INTO worlds_members (world_id, user_id, status, paid_micros, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT DO NOTHING', [w.id, uid, 'active', ts]);
      if (m.changes) await t.run('UPDATE worlds SET joins = joins + 1 WHERE id = ?', [w.id]);
    });
    return { ok: true, free: true, receipt: null };
  }

  async _joinPaid(w, uid, rawKey, price) {
    const cfg = this.cfg();
    if (!rawKey || typeof rawKey !== 'string' || rawKey.length < 8 || rawKey.length > 100) {
      throw new JoinError('an Idempotency-Key header (8-100 chars) is required for paid joins', 'IDEMPOTENCY_KEY_REQUIRED', 400);
    }
    if (await this.pausedPaid()) throw new JoinError('Paid joins are paused right now. Free worlds still work.', 'PAID_PAUSED', 503);
    if (price > cfg.maxEntryMicros) throw new JoinError('entry price is above the platform maximum', 'BAD_PRICE', 409);
    const key = 'worldjoin:' + uid + ':' + w.id + ':' + rawKey;

    const prior = await this.store.receiptByKey(key);
    if (prior) return this._replay(prior);

    const { fee, creator } = split(price, cfg.platformFeeBps);
    const receiptId = 'wr_' + crypto.randomBytes(9).toString('base64url');
    const ts = new Date(this.clock()).toISOString();
    const day = this._day();

    // 1) receipt + pending membership + per-user daily cap, ONE transaction
    try {
      await this.store.db.tx(async (t) => {
        if (cfg.userDailyCapMicros > 0) {
          const row = await t.get("SELECT COALESCE(SUM(price_micros), 0) AS s FROM worlds_receipts WHERE user_id = ? AND day = ? AND status IN ('held', 'settled')", [uid, day]);
          const spent = Number(row.s) || 0;
          if (spent + price > cfg.userDailyCapMicros) {
            throw new JoinError('Daily world-entry limit reached (' + creditConfig.formatSparks(cfg.userDailyCapMicros) + ' Sparks). Try again tomorrow.', 'DAILY_CAP', 429, { spentSparks: creditConfig.formatSparks(spent), capSparks: creditConfig.formatSparks(cfg.userDailyCapMicros) });
          }
        }
        await t.run('INSERT INTO worlds_receipts (id, user_id, world_id, creator_id, kind, status, price_micros, fee_micros, creator_micros, idempotency_key, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [receiptId, uid, w.id, w.ownerId, 'join', 'held', price, fee, creator, key, day, ts]);
        await t.run('INSERT INTO worlds_members (world_id, user_id, status, paid_micros, receipt_id, created_at) VALUES (?, ?, ?, 0, ?, ?) ON CONFLICT (world_id, user_id) DO UPDATE SET receipt_id = excluded.receipt_id WHERE worlds_members.status = ?', [w.id, uid, 'pending', receiptId, ts, 'pending']);
      });
    } catch (e) {
      if (e instanceof JoinError) throw e;
      const again = await this.store.receiptByKey(key);   // lost an idempotency race
      if (again) return this._replay(again);
      throw e;
    }

    // 2) reserve (hold) the price
    let reservation;
    try {
      reservation = await this.ledger.reserve(uid, price, 'world_join', 'worldjoin-hold:' + receiptId, { ttlMs: cfg.holdTtlMs });
    } catch (e) {
      await this._fail(receiptId, w.id, uid, e instanceof InsufficientCreditsError ? 'insufficient_credits' : 'hold_failed');
      if (e instanceof InsufficientCreditsError) {
        throw new JoinError('Not enough Sparks to join. Top up and try again.', 'INSUFFICIENT_CREDITS', 402, { neededSparks: creditConfig.formatSparks(price), availableSparks: creditConfig.formatSparks((e.info && e.info.available) || 0) });
      }
      throw new JoinError('Billing is temporarily unavailable. You were not charged.', 'BILLING_DOWN', 503);
    }
    await this.store.db.run('UPDATE worlds_receipts SET reservation_id = ? WHERE id = ?', [reservation.id, receiptId]);

    // 3) the join itself — can fail; if it does the hold is released, nothing charged
    try {
      if (this.hooks.beforeSettle) await this.hooks.beforeSettle({ worldId: w.id, uid, receiptId });
      const fresh = await this.store.get(w.id);
      if (!fresh || fresh.status !== 'published') throw new JoinError('world is no longer available', 'NOT_FOUND', 404);
      if (fresh.entryMicros !== price) throw new JoinError('the entry price changed', 'PRICE_CHANGED', 409, { priceMicros: fresh.entryMicros });
      this._capacity(fresh);
    } catch (e) {
      try { await this.ledger.release(reservation.id, { status: 'failed' }); } catch (_) { /* hold auto-expires */ }
      await this._fail(receiptId, w.id, uid, 'join_failed:' + (e.code || 'error'));
      if (e instanceof JoinError) throw e;
      throw new JoinError('Could not join. You were not charged.', 'JOIN_FAILED', 502);
    }

    // 4) settle the charge
    try {
      await this.ledger.settle(reservation.id, price, { meta: { world: w.id, receipt: receiptId } });
    } catch (e) {
      try { await this.ledger.release(reservation.id, { status: 'failed' }); } catch (_) { /* auto-expires */ }
      await this._fail(receiptId, w.id, uid, 'settle_failed');
      throw new JoinError('Could not complete the payment. You were not charged.', 'SETTLE_FAILED', 502);
    }

    // 5) record creator earnings, activate. If this fails the buyer is refunded in full.
    try {
      await this._finish(receiptId, w, uid, price, fee, creator);
    } catch (e) {
      await this._refund(receiptId, w.id, uid, price, 'finish_failed');
      throw new JoinError('Could not complete the join. Your Sparks were refunded.', 'JOIN_FAILED_REFUNDED', 502, { refunded: true });
    }
    return this._replay(await this.store.receipt(receiptId));
  }

  /** Earnings + activation. Idempotent: safe to run again from reconcile(). */
  async _finish(receiptId, w, uid, price, fee, creator) {
    if (this.hooks.afterSettle) await this.hooks.afterSettle({ worldId: w.id, uid, receiptId });
    if (creator > 0) await this.earnings.grant(w.ownerId, creator, 'world_join_earning', 'earn:' + receiptId, { ref: w.id, meta: { world: w.id, buyer_receipt: receiptId } });
    if (fee > 0) await this.earnings.grant(PLATFORM_ACCOUNT, fee, 'world_platform_fee', 'fee:' + receiptId, { ref: w.id, meta: { world: w.id, buyer_receipt: receiptId } });
    const ts = new Date(this.clock()).toISOString();
    await this.store.db.tx(async (t) => {
      const r = await t.get('SELECT status FROM worlds_receipts WHERE id = ?', [receiptId]);
      if (!r || r.status !== 'held') return;
      await t.run('UPDATE worlds_receipts SET status = ?, finished_at = ? WHERE id = ?', ['settled', ts, receiptId]);
      await t.run('UPDATE worlds_members SET status = ?, paid_micros = ? WHERE world_id = ? AND user_id = ?', ['active', price, w.id, uid]);
      await t.run('UPDATE worlds SET joins = joins + 1 WHERE id = ?', [w.id]);
    });
  }

  async _fail(receiptId, worldId, uid, error) {
    const ts = new Date(this.clock()).toISOString();
    await this.store.db.tx(async (t) => {
      await t.run('UPDATE worlds_receipts SET status = ?, error = ?, finished_at = ? WHERE id = ? AND status = ?', ['failed', error, ts, receiptId, 'held']);
      await t.run('DELETE FROM worlds_members WHERE world_id = ? AND user_id = ? AND status = ?', [worldId, uid, 'pending']);
    });
  }

  /** Credit the buyer back after a post-settle failure (append-only; idempotent). */
  async _refund(receiptId, worldId, uid, price, error) {
    await this.ledger.grant(uid, price, 'world_join_refund', 'refund:' + receiptId, { ref: worldId, meta: { receipt: receiptId, reason: error } });
    const ts = new Date(this.clock()).toISOString();
    await this.store.db.tx(async (t) => {
      await t.run('UPDATE worlds_receipts SET status = ?, error = ?, finished_at = ? WHERE id = ?', ['refunded', error, ts, receiptId]);
      await t.run('DELETE FROM worlds_members WHERE world_id = ? AND user_id = ? AND status <> ?', [worldId, uid, 'active']);
    });
  }

  _replay(r) {
    const base = { receipt: this._pub(r) };
    if (r.status === 'settled') return { ok: true, replayed: true, ...base };
    if (r.status === 'held') throw new JoinError('This join is still being processed.', 'IN_PROGRESS', 409, base);
    if (r.status === 'refunded') throw new JoinError('This join failed and was refunded.', 'JOIN_FAILED_REFUNDED', 409, { ...base, refunded: true });
    throw new JoinError('This join did not go through. You were not charged.', 'JOIN_FAILED', 409, base);
  }
  _pub(r) {
    return {
      id: r.id, worldId: r.world_id, status: r.status,
      priceMicros: Number(r.price_micros), priceSparks: creditConfig.formatSparks(Number(r.price_micros)),
      chargedSparks: r.status === 'settled' ? creditConfig.formatSparks(Number(r.price_micros)) : '0.00',
      createdAt: r.created_at, finishedAt: r.finished_at, error: r.error || null,
    };
  }

  /**
   * Crash recovery (run on an interval): a receipt stuck in 'held' past the
   * stale window is either finished (the charge went through) or failed.
   */
  async reconcile() {
    const cutoff = new Date(this.clock() - this.cfg().pendingStaleMs).toISOString();
    const rows = await this.store.db.all("SELECT * FROM worlds_receipts WHERE status = 'held' AND created_at < ?", [cutoff]);
    let finished = 0, failed = 0;
    for (const r of rows) {
      try {
        const res = r.reservation_id ? await this.store.db.get('SELECT status FROM credit_reservations WHERE id = ?', [r.reservation_id]) : null;
        const price = Number(r.price_micros);
        if (res && res.status === 'settled') {
          const w = await this.store.get(r.world_id);
          await this._finish(r.id, w || { id: r.world_id, ownerId: r.creator_id }, r.user_id, price, Number(r.fee_micros), Number(r.creator_micros));
          finished++;
        } else {
          if (res && res.status === 'held') await this.ledger.release(r.reservation_id, { status: 'failed' });
          await this._fail(r.id, r.world_id, r.user_id, 'reconciled_unsettled');
          failed++;
        }
      } catch (e) { console.error('[worlds] reconcile failed for one receipt:', e && e.message); }
    }
    return { finished, failed };
  }

  /* ── creator earnings (read-only; there is no payout path) ───────────── */
  async earningsFor(uid) {
    const b = await this.earnings.balance(uid);
    const cfg = this.cfg();
    return {
      currency: EARNINGS_CURRENCY, earnedMicros: b.balance, earnedSparks: creditConfig.formatSparks(b.balance),
      usd: creditConfig.usdForMicros(b.balance),
      payouts: { enabled: false, flagOn: cfg.payoutsEnabled, note: 'Earnings are recorded in the ledger. Cash-out is disabled until it is approved; nothing is paid out in money or tokens.' },
    };
  }
}

module.exports = { WorldJoins, JoinError, config, entryToMicros, split, EARNINGS_CURRENCY, PLATFORM_ACCOUNT, LedgerError };
