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

function getPlatformFee(actionId) {
  const a = (_loadCosts().actions || {})[actionId];
  const c = a && Number(a.platformCredits);
  return Number.isFinite(c) && c > 0 ? c : 0;
}

/* ── Paid Sparks ledger (durable, integer micro-Sparks) ─────────────────────
 * Action costs above are in internal billing credits, fixed at 100 credits =
 * 1 Spark (lib/tiers.js). The durable ledger stores micro-Sparks
 * (lib/credits/config.js: 1 Spark = 1,000,000 micros), so one billing credit
 * is MICROS_PER_BILLING_CREDIT micros. No dollar constant lives here: the only
 * price constant is USD_PER_SPARK in lib/credits/config.js.
 */
const BILLING_CREDITS_PER_SPARK = 100;
const MICROS_PER_BILLING_CREDIT = require('./lib/credits/config').MICROS_PER_SPARK / BILLING_CREDITS_PER_SPARK;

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
  try { await ledger.migrateLegacy(userId); } catch (e) { if (e && e.code && /^BAD_/.test(e.code)) throw e; }
  try {
    const billing = require('./billing-service');
    const cust = billing.getCustomer(userId);
    const isGuest = String(userId).indexOf('guest:') === 0;
    const legacy = cust && !isGuest ? Math.floor(Number(cust.creditsRemaining) || 0) : 0;
    if (legacy > 0) await ledger.grant(userId, legacy * MICROS_PER_BILLING_CREDIT, 'migration', 'migrate:billing:' + userId);
  } catch (e) {
    if (e && e.code && /^BAD_/.test(e.code)) throw e;
    /* billing-service unavailable — nothing to migrate */
  }
  // FREE_MONTHLY_SPARKS (decimal Sparks, e.g. 0.25). 0 / unset = no allowance.
  const free = require('./lib/credits/config').sparksToMicros(process.env.FREE_MONTHLY_SPARKS || 0);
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
 * Costs returned here are in micro-Sparks (1 Spark = 1,000,000).
 */
async function debitForAction(userId, actionId, { byok = false, idempotencyKey } = {}) {
  // BYOK: the model call is free; an action may still carry a platform fee
  // (credit-costs.json actions[id].platformCredits, default 0).
  const { InsufficientCreditsError } = require('./lib/credits/credit-ledger');
  const { isRealUserId } = require('./lib/security/config');
  if (!isRealUserId(String(userId || ''))) {
    return { ok: false, blocked: true, needed: 0, remaining: 0, reason: 'auth_required', action: actionId };
  }
  const cost = getActionCost(actionId) * MICROS_PER_BILLING_CREDIT;
  const platformFee = getPlatformFee(actionId) * MICROS_PER_BILLING_CREDIT;
  const ledger = _ledger();
  await ensureAccount(userId);
  if (byok && !(platformFee > 0)) {
    const b = await ledger.balance(userId);
    return { ok: true, charged: 0, remaining: b.available, byok: true, action: actionId };
  }
  const amount = byok ? platformFee : cost;
  if (!(amount > 0)) {
    const b = await ledger.balance(userId);
    return { ok: true, charged: 0, remaining: b.available, action: actionId };
  }
  const key = 'action:' + actionId + ':' + userId + ':' + (idempotencyKey || require('crypto').randomUUID());
  try {
    const r = await ledger.debit(userId, Math.ceil(amount), 'action:' + actionId, key, { meta: byok ? { byok: true } : undefined });
    // keep the legacy dashboard number roughly in step (display only)
    if (!byok) { try { require('./billing-service').debit(userId, getActionCost(actionId), 'action:' + actionId); } catch (_) { /* display only */ } }
    return { ok: true, charged: Math.ceil(amount), remaining: r.balance - r.reserved, action: actionId, replayed: !!r.replayed, byok: byok || undefined };
  } catch (e) {
    if (e instanceof InsufficientCreditsError) {
      return { ok: false, blocked: true, needed: Math.ceil(amount), remaining: e.info.available || 0, reason: 'insufficient_credits', message: 'Insufficient credits — top up or upgrade to continue.', action: actionId };
    }
    throw e;
  }
}

/**
 * refundForAction(userId, actionId, amountMicros) — return an exact prior
 * action debit (micro-Sparks) to the ledger. Idempotent per call via a
 * fresh key is NOT safe for retries, so callers pass opts.idempotencyKey
 * when they have one; the grant itself is append-only either way.
 */
async function refundForAction(userId, actionId, amountMicros, opts = {}) {
  const amount = Math.floor(Number(amountMicros) || 0);
  if (!(amount > 0)) return { ok: true, refunded: 0 };
  const ledger = _ledger();
  const key = 'refund:action:' + actionId + ':' + userId + ':' + (opts.idempotencyKey || require('crypto').randomUUID());
  const r = await ledger.grant(userId, amount, 'refund:action:' + actionId, key, { meta: { refundOf: actionId } });
  try { require('./billing-service').credit(userId, amount / MICROS_PER_BILLING_CREDIT, 'refund:action:' + actionId); } catch (_) { /* display only */ }
  return { ok: true, refunded: amount, replayed: !!r.replayed, balance: r.balance };
}

module.exports = { debitForAction, refundForAction, getActionCost, getPlatformFee, ensureAccount, MICROS_PER_BILLING_CREDIT, BILLING_CREDITS_PER_SPARK };
