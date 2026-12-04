'use strict';
/**
 * llm-meter.js — reserve-then-settle metering for LLM chat routes.
 *
 * Order of payment for one chat request:
 *   1. the free daily demo pool (demo-limit.js) — no account needed;
 *   2. the caller's LLM Credits: HOLD `LLM_HOLD_CREDITS` before the provider
 *      call, SETTLE the real cost after, RELEASE on failure.
 * Anything else is refused: 401 (no identity), 402 (no credits) or 503 (the
 * ledger is unavailable — we fail CLOSED, never "free").
 *
 * Handlers report their cost by setting res.locals.llmCostUsd (preferred) or
 * res.locals.llmTokens. If neither is set on success we charge
 * LLM_UNKNOWN_COST_CREDITS (capped at the hold) so unknown never means free.
 *
 * Config: LLM_HOLD_CREDITS=50 ($0.05), LLM_PRICE_MARKUP=1.0,
 *         LLM_FALLBACK_USD_PER_1K_TOKENS=0.002, LLM_UNKNOWN_COST_CREDITS=5
 */
const crypto = require('crypto');
const { InsufficientCreditsError, creditsForUsd } = require('./credit-ledger');

function num(v, d) { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; }

function chargeFor(res, hold) {
  const markup = num(process.env.LLM_PRICE_MARKUP, 1);
  const usd = res.locals && res.locals.llmCostUsd;
  if (typeof usd === 'number' && Number.isFinite(usd) && usd >= 0) return Math.min(hold, creditsForUsd(usd * markup));
  const tokens = res.locals && res.locals.llmTokens;
  if (typeof tokens === 'number' && tokens > 0) {
    return Math.min(hold, creditsForUsd((tokens / 1000) * num(process.env.LLM_FALLBACK_USD_PER_1K_TOKENS, 0.002) * markup));
  }
  return Math.min(hold, Math.max(1, Math.floor(num(process.env.LLM_UNKNOWN_COST_CREDITS, 5))));
}

function createLlmMeter(opts = {}) {
  const getLedger = () => opts.ledger || require('./credit-ledger').getDefault();
  const demo = opts.demo !== undefined ? opts.demo : require('../../demo-limit');
  const { isRealUserId } = require('../security/config');

  return async function llmMeter(req, res, next) {
    const hold = Math.max(1, Math.floor(num(process.env.LLM_HOLD_CREDITS, opts.holdCredits || 50)));
    // 1) free demo pool
    if (demo) {
      const d = demo.consume(req);
      if (d && d.ok) {
        req.llmBilling = { mode: 'demo' };
        if (Number.isFinite(d.remaining)) res.setHeader('X-Demo-Remaining', String(d.remaining));
        return next();
      }
    }
    // 2) prepaid credits
    const uid = req.userId;
    if (!isRealUserId(String(uid || ''))) {
      return res.status(401).json({ ok: false, error: 'Free messages are used up for today — sign in and add LLM credits to keep going.', needsCredits: true });
    }
    const ledger = getLedger();
    const idem = String((req.headers && req.headers['idempotency-key']) || '').slice(0, 100) || crypto.randomUUID();
    let reservation;
    try {
      try { await require('../../credit-meter').ensureAccount(uid); } catch (_) { /* migration is best-effort */ }
      reservation = await ledger.reserve(uid, hold, 'llm_chat', 'llm:' + uid + ':' + idem);
    } catch (e) {
      if (e instanceof InsufficientCreditsError) {
        return res.status(402).json({ ok: false, error: 'Out of LLM credits — top up to continue.', needsCredits: true, needed: hold, available: e.info.available || 0 });
      }
      return res.status(503).json({ ok: false, error: 'Billing is temporarily unavailable — try again shortly.' });
    }
    req.llmBilling = { mode: 'credits', reservationId: reservation.id, hold };
    let done = false;
    const finish = async () => {
      if (done) return; done = true;
      try {
        if (res.statusCode < 400) await ledger.settle(reservation.id, chargeFor(res, hold));
        else await ledger.release(reservation.id);
      } catch (e) {
        console.error('[llm-meter] settle failed (hold will auto-expire):', e && e.message);
      }
    };
    res.on('finish', finish);
    res.on('close', finish);
    return next();
  };
}

module.exports = { createLlmMeter, chargeFor };
