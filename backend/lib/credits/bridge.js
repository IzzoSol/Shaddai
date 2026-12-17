'use strict';
/**
 * bridge.js — the ONLY link between LLM Credits and in-game Sparks.
 *
 * Two currencies, on purpose:
 *   - Sparks       soft currency, earned and spent in games (economy-service).
 *   - LLM Credits  USD-backed prepaid ledger for LLM/dashboard usage.
 *
 * Players should be able to play without burning the credits they bought for
 * LLM work, and LLM users should never be forced to grind game items. So:
 *   - Game spending NEVER debits credits (no code path exists).
 *   - Sparks can NEVER be turned into credits (no code path exists; that would
 *     also make Sparks redeemable for value).
 *   - Everything here is OFF unless explicitly enabled by config, and every
 *     operation is idempotent and capped per user per UTC day.
 *
 * Config (env):
 *   SPARKS_DAILY_FREE_PLAY=0              Sparks granted once per UTC day (0 = off)
 *   CREDITS_TO_SPARKS_ENABLED=false       allow a small one-way conversion
 *   MICROS_PER_GAME_SPARK=1000000         paid micro-Sparks per in-game Spark (default 1:1 value)
 *   CREDITS_TO_SPARKS_DAILY_MAX_SPARKS=1  max paid Sparks converted per user per day
 */
const { InsufficientCreditsError } = require('./credit-ledger');

class BridgeError extends Error { constructor(msg, code, status) { super(msg); this.code = code; this.status = status || 400; } }

function config(env = process.env) {
  const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
  return {
    dailyFreePlaySparks: 0, // lock: no daily faucet, env cannot re-enable minted Sparks
    conversionEnabled: String(env.CREDITS_TO_SPARKS_ENABLED || '').toLowerCase() === 'true',
    creditsPerSpark: Math.max(1, int(env.MICROS_PER_GAME_SPARK, require('./config').MICROS_PER_SPARK)),
    dailyMaxCredits: require('./config').sparksToMicros(env.CREDITS_TO_SPARKS_DAILY_MAX_SPARKS != null ? env.CREDITS_TO_SPARKS_DAILY_MAX_SPARKS : 1),
  };
}

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

function createBridge({ ledger, economy, clock = () => Date.now(), env } = {}) {
  if (!ledger) throw new Error('bridge needs the credit ledger');
  const econ = () => economy || require('../../economy-service').getDefault();

  async function claimDailyFreePlay(uid) {
    const cfg = config(env);
    if (!cfg.dailyFreePlaySparks) throw new BridgeError('daily free play is not enabled', 'BRIDGE_DISABLED', 403);
    const day = utcDay(clock());
    const { UNITS_PER_SPARK } = require('../../economy-service');
    const units = cfg.dailyFreePlaySparks * UNITS_PER_SPARK;
    const r = await econ().grant(uid, units, 'daily_free_play', `daily_free_play:${uid}:${day}`);
    return { ok: true, day, sparks: cfg.dailyFreePlaySparks, alreadyClaimed: !!r.replayed, balanceUnits: r.balance };
  }

  async function convertedToday(uid) {
    const day = utcDay(clock());
    const rows = await ledger.db.all(
      "SELECT amount FROM credit_transactions WHERE user_id = ? AND currency = ? AND kind = 'bridge_to_sparks' AND created_at >= ?",
      [uid, ledger.currency, day + 'T00:00:00.000Z']);
    return rows.reduce((s, r) => s + Math.abs(Number(r.amount)), 0);
  }

  async function convertCreditsToSparks(uid, credits, idempotencyKey) {
    const cfg = config(env);
    if (!cfg.conversionEnabled) throw new BridgeError('credits-to-Sparks conversion is not enabled', 'BRIDGE_DISABLED', 403);
    if (!Number.isSafeInteger(credits) || credits <= 0) throw new BridgeError('amount must be a positive integer number of micro-Sparks', 'BAD_AMOUNT');
    if (credits % cfg.creditsPerSpark !== 0) throw new BridgeError('convert whole in-game Sparks only', 'BAD_AMOUNT');
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_\-:.]{8,100}$/.test(idempotencyKey)) throw new BridgeError('idempotencyKey (8-100 chars) required', 'BAD_KEY');
    const used = await convertedToday(uid);
    if (used + credits > cfg.dailyMaxCredits) {
      throw new BridgeError('daily conversion cap reached', 'BRIDGE_CAP', 429);
    }
    const sparks = credits / cfg.creditsPerSpark;
    const { UNITS_PER_SPARK } = require('../../economy-service');
    const key = `bridge:${uid}:${idempotencyKey}`;
    try {
      await ledger.debit(uid, credits, 'bridge_to_sparks', key, { meta: { sparks } });
    } catch (e) {
      if (e instanceof InsufficientCreditsError) throw new BridgeError('not enough paid Sparks', 'INSUFFICIENT_CREDITS', 402);
      throw e;
    }
    try {
      const g = await econ().grant(uid, sparks * UNITS_PER_SPARK, 'bridge_from_credits', key);
      return { ok: true, credits, sparks, sparksBalanceUnits: g.balance, replayed: !!g.replayed };
    } catch (e) {
      // compensate: never keep the credits if the Sparks did not land
      await ledger.grant(uid, credits, 'bridge_refund', 'refund:' + key);
      throw new BridgeError('conversion failed and was refunded', 'BRIDGE_FAILED', 502);
    }
  }

  return { config: () => config(env), claimDailyFreePlay, convertCreditsToSparks, convertedToday };
}

module.exports = { createBridge, config, BridgeError };
