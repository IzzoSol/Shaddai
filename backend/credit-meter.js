// ============================================================================
// SHADDAI Credit Meter — outcome/hybrid per-action credit metering.
// ----------------------------------------------------------------------------
// Reads the tunable cost model from data/credit-costs.json and debits the
// billing-service ledger per ACTION (fast_chat, strong_chat, image_generate…),
// instead of per-token. This is the chokepoint route handlers + the brain layer
// call to charge a user for a unit of work.
//
// Rules (approved model):
//   - BYOK (user brought their own API key) → cost 0, never debited, never blocked.
//   - balance < cost (and not BYOK)         → BLOCK, do NOT debit, never go negative.
//   - otherwise                             → debit cost via billing-service.debit().
//   - unknown actionId                      → default cost (defaultActionCredits, 1).
//   - missing user                          → getOrCreateCustomer first.
//
// billing-service.js re-exports debitForAction / getActionCost from here.
// billing-service is required LAZILY (inside the functions) to avoid the
// circular-require load-order problem (billing-service requires this file too).
// ============================================================================
'use strict';

const fs   = require('fs');
const path = require('path');

const COSTS_PATH = path.join(__dirname, 'data', 'credit-costs.json');

// Cached, hot-reloadable cost model. Falls back to safe defaults if the file
// is missing or malformed so metering never crashes the caller.
let _costs = null;
let _costsMtime = 0;

function _loadCosts() {
  try {
    const stat = fs.statSync(COSTS_PATH);
    if (_costs && stat.mtimeMs === _costsMtime) return _costs; // unchanged → cached
    const parsed = JSON.parse(fs.readFileSync(COSTS_PATH, 'utf8'));
    _costs = parsed;
    _costsMtime = stat.mtimeMs;
    return _costs;
  } catch (_) {
    // Safe built-in fallback mirroring credit-costs.json.
    _costs = _costs || {
      actions: {
        fast_chat: { credits: 1 }, strong_chat: { credits: 10 },
        image_generate: { credits: 15 }, image_generate_free: { credits: 0 }, image_generate_fal: { credits: 25 }, workflow_run: { credits: 25 },
        website_build: { credits: 200 }, clip_generate: { credits: 80 },
        video_commercial: { credits: 400 }, voice_tts: { credits: 10 }
      },
      defaultActionCredits: 1
    };
    return _costs;
  }
}

/**
 * getActionCost(actionId) → number of credits for an action.
 * Unknown / missing action → defaultActionCredits (1).
 */
function getActionCost(actionId) {
  const costs = _loadCosts();
  const def = Number.isFinite(costs.defaultActionCredits) ? costs.defaultActionCredits : 1;
  const a = costs.actions && costs.actions[actionId];
  const c = a && Number(a.credits);
  return Number.isFinite(c) && c >= 0 ? c : def;
}

/* ── LLM Credits ledger (durable, USD-backed) ───────────────────────────────
 * Action costs above are in the LEGACY billing-service unit ($0.01 each, the
 * scale credit packs were sold in: $10 → 1,000). The durable ledger
 * (lib/credits/credit-ledger.js) uses 1 credit = $0.001, so every legacy cost
 * is multiplied by LEGACY_CREDIT_SCALE (10) at this boundary.
 */
const LEGACY_CREDIT_SCALE = 10;

function _ledger() { return require('./lib/credits/credit-ledger').getDefault(); }

function _monthKey(d = new Date()) { return d.toISOString().slice(0, 7); }

/**
 * ensureAccount(uid) — idempotent one-time migration of a legacy
 * billing-service balance into the ledger, plus the signed-in free monthly
 * allowance. Guests (guest:*) get NO allowance: guest identities are cheap to
 * mint, so granting them credits would be farmable.
 */
async function ensureAccount(userId) {
  const ledger = _ledger();
  try {
    const billing = require('./billing-service');
    const cust = billing.getCustomer(userId);
    const isGuest = String(userId).indexOf('guest:') === 0;
    const legacy = cust && !isGuest ? Math.floor(Number(cust.creditsRemaining) || 0) : 0;
    if (legacy > 0) await ledger.grant(userId, legacy * LEGACY_CREDIT_SCALE, 'migration', 'migrate:billing:' + userId);
  } catch (e) {
    if (e && e.code && /^BAD_/.test(e.code)) throw e;
    /* billing-service unavailable — nothing to migrate */
  }
  const free = Number.isFinite(Number(process.env.FREE_MONTHLY_CREDITS)) && process.env.FREE_MONTHLY_CREDITS !== undefined
    ? Math.floor(Number(process.env.FREE_MONTHLY_CREDITS))
    : 0;
  if (free > 0 && String(userId).indexOf('guest:') !== 0) {
    await ledger.grant(userId, free, 'free_monthly', 'free:' + userId + ':' + _monthKey());
  }
}

/**
 * debitForAction(userId, actionId, { byok, idempotencyKey })  → Promise<result>
 *
 *   - byok:true            → { ok:true, charged:0, byok:true }   (no debit)
 *   - cost 0               → { ok:true, charged:0 }
 *   - available < cost     → { ok:false, blocked:true, needed, remaining }
 *   - otherwise            → { ok:true, charged, remaining }      (debited)
 *
 * FAILS CLOSED: a storage error throws; callers must refuse the action. (The
 * old meter swallowed errors and let the expensive call run for free.)
 * Costs returned here are in ledger credits ($0.001).
 */
async function debitForAction(userId, actionId, { byok = false, idempotencyKey } = {}) {
  const { InsufficientCreditsError } = require('./lib/credits/credit-ledger');
  const { isRealUserId } = require('./lib/security/config');
  if (!isRealUserId(String(userId || ''))) {
    return { ok: false, blocked: true, needed: 0, remaining: 0, reason: 'auth_required', action: actionId };
  }
  const cost = getActionCost(actionId) * LEGACY_CREDIT_SCALE;
  const ledger = _ledger();
  await ensureAccount(userId);
  if (byok) {
    const b = await ledger.balance(userId);
    return { ok: true, charged: 0, remaining: b.available, byok: true, action: actionId };
  }
  if (!(cost > 0)) {
    const b = await ledger.balance(userId);
    return { ok: true, charged: 0, remaining: b.available, action: actionId };
  }
  const key = 'action:' + actionId + ':' + userId + ':' + (idempotencyKey || require('crypto').randomUUID());
  try {
    const r = await ledger.debit(userId, Math.ceil(cost), 'action:' + actionId, key);
    // keep the legacy dashboard number roughly in step (display only)
    try { require('./billing-service').debit(userId, getActionCost(actionId), 'action:' + actionId); } catch (_) { /* display only */ }
    return { ok: true, charged: Math.ceil(cost), remaining: r.balance - r.reserved, action: actionId, replayed: !!r.replayed };
  } catch (e) {
    if (e instanceof InsufficientCreditsError) {
      return { ok: false, blocked: true, needed: Math.ceil(cost), remaining: e.info.available || 0, reason: 'insufficient_credits', message: 'Insufficient credits — top up or upgrade to continue.', action: actionId };
    }
    throw e;
  }
}

module.exports = { debitForAction, getActionCost, ensureAccount, LEGACY_CREDIT_SCALE };
