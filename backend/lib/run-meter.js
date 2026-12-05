// backend/lib/run-meter.js
// ─────────────────────────────────────────────────────────────────────────────
// RUN METER — the usage-object chokepoint for LLM runs outside the HTTP
// llm-meter middleware (agent-engine task runs, api-proxy direct chat).
//
// Money: PR #4's durable micro-Sparks ledger (lib/credits/credit-ledger.js,
// lib/credits/config.js: 1 Spark = 1,000,000 micros). Flow:
//   authorizeRun → reserve a hold (estimate shown before charging; kill
//     switch + balance + daily caps checked inside the reserve transaction)
//   settleRun    → settle the real token cost, capped at the hold, ONLY on
//     success; failure releases the hold (charge 0); BYOK charges 0.
// Receipts carry micros + Spark value, plus billing-credit fields
// (100 credits = 1 Spark) for older surfaces. Every metered run lands in
// the ledger's llm_runs receipt table. Fails closed: a metering error
// refuses the paid lane instead of serving it free.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const crypto = require('crypto');

function _ledger() { return require('./credits/credit-ledger').getDefault(); }
function _cfg() { return require('./credits/config'); }
function _pricing() { return require('./credits/pricing'); }
function _cm() { return require('../credit-meter'); }

function isBillable(userId) {
  return !!userId && userId !== 'guest' && userId !== 'anon' && userId !== 'anonymous';
}

function actionForProvider(provider) {
  return String(provider || '').toLowerCase() === 'ollama' ? 'fast_chat' : 'strong_chat';
}

function paidLanesOpen(env) {
  return (env || process.env).SHADDAI_PAID_LANES_OFF !== '1';
}

/** Hold ceiling for an action, in micro-Sparks (action cost × micros/credit). */
function holdMicrosFor(action) {
  const cm = _cm();
  return Math.max(1, Math.ceil(cm.getActionCost(action) * cm.MICROS_PER_BILLING_CREDIT));
}

function _credits(micros) {
  const mpc = _cm().MICROS_PER_BILLING_CREDIT || 10000;
  return Math.floor((Number(micros) || 0) / mpc);
}

/**
 * Pre-run estimate + authorization. Reserves the hold on the ledger;
 * never debits. Pass the returned reservationId to settleRun.
 */
async function authorizeRun({ userId, provider, byok = false, env, agent = '', route = 'run_meter' } = {}) {
  const action = actionForProvider(provider);
  const open = paidLanesOpen(env);
  const hold = holdMicrosFor(action);
  const base = {
    action,
    estimatedCredits: _cm().getActionCost(action),
    estimatedMicros: hold,
    estimatedSparks: _cfg().formatSparks(hold),
    remaining: null,
    remainingMicros: null,
    reservationId: null,
    byok: !!byok,
    paidLanesOpen: open,
  };
  if (!isBillable(userId)) {
    return { ...base, allowed: true, estimatedCredits: 0, estimatedMicros: 0, estimatedSparks: '0.00', metered: false };
  }
  if (byok) {
    return { ...base, allowed: true, estimatedCredits: 0, estimatedMicros: 0, estimatedSparks: '0.00', metered: true };
  }
  const localLane = _pricing().isLocal(provider);
  if (!localLane && !open) {
    return { ...base, allowed: false, reason: 'paid lanes are off (kill switch)', paidLanesOpen: false, metered: true };
  }
  const ledger = _ledger();
  let killed = false;
  try { killed = await ledger.killSwitchOn(); } catch (_) { killed = true; } // fail closed
  if (killed && !localLane) {
    return { ...base, allowed: false, reason: 'paid lanes are off (kill switch)', paidLanesOpen: false, metered: true };
  }
  const g = _cfg().guards(env || process.env);
  try {
    await _cm().ensureAccount(userId);
    const r = await ledger.reserve(userId, hold, 'action:' + action, 'run:' + userId + ':' + crypto.randomUUID(), {
      ttlMs: g.holdTtlMs,
      run: { agent: String(agent || '').slice(0, 64), route, estimateMicros: hold, estimateUsd: _cfg().usdForMicros(hold) },
      caps: {
        userDailyMicros: _cfg().microsForUsd(g.userDailyUsd),
        agentDailyMicros: _cfg().microsForUsd(g.agentDailyUsd),
        globalDailyUsd: localLane ? 0 : g.globalDailyUsd,
      },
    });
    const b = await ledger.balance(userId);
    return { ...base, allowed: true, reservationId: r.id, remaining: _credits(b.available), remainingMicros: b.available, metered: true };
  } catch (e) {
    const { InsufficientCreditsError, CapExceededError } = require('./credits/credit-ledger');
    if (e instanceof InsufficientCreditsError) {
      return { ...base, allowed: false, reason: 'insufficient_credits', remaining: _credits(e.info.available || 0), remainingMicros: e.info.available || 0, metered: true };
    }
    if (e instanceof CapExceededError) {
      return { ...base, allowed: false, reason: 'cap_exceeded', metered: true };
    }
    return { ...base, allowed: false, reason: 'metering_error', metered: true };
  }
}

/**
 * Settle a finished run. Charges only when ok:true and the serving key was
 * platform-paid; the charge is the real token cost (× margin), capped at
 * the hold. Always returns a receipt; never throws.
 */
async function settleRun({ userId, agent = 'unknown', provider = 'unknown', model = 'unknown', usage = {}, byok = false, ok = false, estimatedCredits = null, reservationId = null } = {}) {
  const inputTokens = Number(usage.inputTokens ?? usage.input) || 0;
  const outputTokens = Number(usage.outputTokens ?? usage.output) || 0;
  const tokens = inputTokens + outputTokens;
  const action = actionForProvider(provider);
  const receipt = {
    kind: 'llm-run',
    agent, provider, model, action,
    inputTokens, outputTokens, tokens,
    byok: !!byok,
    ok: !!ok,
    estimatedCredits,
    chargedCredits: 0,
    chargedMicros: 0,
    chargedSparks: '0.00',
    metered: isBillable(userId),
    remaining: null,
    remainingMicros: null,
    blocked: false,
    at: new Date().toISOString(),
  };
  if (!receipt.metered) { receipt.reason = 'no billable identity'; return receipt; }

  // Usage stats always recorded (debitCredits:false — the ledger settle
  // below is the single charge, so stats never double-charge).
  try {
    require('../billing-service').recordUsage({ userId, agent, brain: model, tokens, costUsd: 0, debitCredits: false });
  } catch (_) { /* stats are best-effort; the ledger below is the money */ }

  const ledger = _ledger();
  const hold = holdMicrosFor(action);
  try {
    if (!ok) {
      if (reservationId) await ledger.release(reservationId, { status: 'failed', receipt: { provider, model, inputTokens, outputTokens, error: 'run_failed' } });
      else await ledger.recordRun({ uid: userId, agent, route: 'run_meter', mode: 'credits', status: 'failed', estimateMicros: hold, provider, model, inputTokens, outputTokens }).catch(() => {});
      receipt.reason = 'run failed — no charge';
    } else if (byok) {
      if (reservationId) await ledger.settle(reservationId, 0, { receipt: { provider, model, inputTokens, outputTokens, byok: true } });
      else await ledger.recordRun({ uid: userId, agent, route: 'run_meter', mode: 'byok', status: 'settled', estimateMicros: 0, provider, model, inputTokens, outputTokens }).catch(() => {});
      receipt.reason = 'BYOK — provider bills the user';
    } else {
      // Real cost from real usage; unknown usage charges the estimate
      // (capped at the hold) — unknown never means free. Local providers
      // cost 0 by pricing law.
      const g = _cfg().guards();
      const providerUsd = _pricing().providerCostUsd({ provider, model, inputTokens, outputTokens });
      const actual = tokens > 0 ? _cfg().microsForUsd(providerUsd * g.marginMultiplier) : hold;
      if (reservationId) {
        const s = await ledger.settle(reservationId, actual, { receipt: { provider, model, inputTokens, outputTokens, providerUsd } });
        receipt.chargedMicros = s.charged || 0;
      } else if (actual > 0) {
        const r = await ledger.debit(userId, Math.min(actual, hold), 'action:' + action, 'run:' + userId + ':' + crypto.randomUUID(), { meta: { agent, provider, model } });
        receipt.chargedMicros = r.charged || 0;
        await ledger.recordRun({ uid: userId, agent, route: 'run_meter', mode: 'credits', status: 'settled', estimateMicros: hold, charged: receipt.chargedMicros, provider, model, inputTokens, outputTokens }).catch(() => {});
      }
    }
    const b = await ledger.balance(userId);
    receipt.remainingMicros = b.available;
    receipt.remaining = _credits(b.available);
  } catch (e) {
    const { InsufficientCreditsError } = require('./credits/credit-ledger');
    receipt.blocked = true;
    receipt.reason = e instanceof InsufficientCreditsError ? 'insufficient_credits' : 'metering_error';
  }
  receipt.chargedCredits = _credits(receipt.chargedMicros);
  receipt.chargedSparks = _cfg().formatSparks(receipt.chargedMicros);
  return receipt;
}

module.exports = { authorizeRun, settleRun, actionForProvider, isBillable, paidLanesOpen, holdMicrosFor };
