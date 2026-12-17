// ============================================================================
// Brains preflight binding — paid-spend law for brains.agentLLM (2026-11-27).
// ----------------------------------------------------------------------------
// Pure decision logic (no IO): agentLLM debits BEFORE provider spend when
// the caller is a billable identity, the routed provider is platform-PAID,
// and no caller BYOK key is present. Fail-closed: a missing/throwing/
// non-ok meter blocks with 503 METER_UNAVAILABLE (never free paid work);
// insufficient credits block with 402 before any provider call. Free/local
// lanes and guest callers (no billable identity) are never gated. If the
// upfront debit was taken but a free lane or the caller's own key actually
// served, the exact debit is refunded (needsRefund).
// ============================================================================
'use strict';

// Providers the PLATFORM pays for (democlean usage-coverage law, 2026-11-22).
// Every other lane (ollama local, groq, gemini, openrouter, cloudflare,
// sambanova free tiers) is unmetered for gating purposes.
const PAID_PROVIDERS = new Set(['anthropic', 'openai', 'xai', 'ollamacloud']);

function isPaidProvider(p) { return PAID_PROVIDERS.has(String(p || '').toLowerCase()); }

// Identities that carry no billable account: guest demo / internal callers.
const NON_BILLABLE = new Set(['', 'anon', 'anonymous', 'guest', 'local']);

function isBillableIdentity(userId) {
  if (userId == null) return false;
  return !NON_BILLABLE.has(String(userId).trim().toLowerCase());
}

/**
 * decidePreflight({ userId, provider, byokPresent })
 *   → { required, reason }
 * Upfront debit is required only for billable + platform-paid + no BYOK.
 * BYOK-present callers debit post-call instead, because BYOK-free follows
 * the key that actually served (result.byok), not mere key presence.
 */
function decidePreflight({ userId, provider, byokPresent } = {}) {
  if (!isBillableIdentity(userId)) return { required: false, reason: 'no_billable_identity' };
  if (!isPaidProvider(provider)) return { required: false, reason: 'free_lane' };
  if (byokPresent) return { required: false, reason: 'byok_present' };
  return { required: true, reason: 'paid_platform_spend' };
}

/**
 * evaluateDebit(r) → { allow:true, debit } | { allow:false, status, code,
 * needed, remaining, message }. Fail-closed on every non-ok shape.
 */
function evaluateDebit(r) {
  if (!r || typeof r !== 'object') {
    return { allow: false, status: 503, code: 'METER_UNAVAILABLE', message: 'Billing meter unavailable — paid action paused' };
  }
  if (r.metering_error || r.reason === 'metering_error') {
    return { allow: false, status: 503, code: 'METER_UNAVAILABLE', needed: r.needed, remaining: r.remaining, message: 'Billing meter unavailable — paid action paused' };
  }
  if (r.blocked) {
    return { allow: false, status: 402, code: 'insufficient_credits', needed: r.needed, remaining: r.remaining, message: 'Insufficient credits — top up or upgrade to continue.' };
  }
  if (r.ok !== true) {
    return { allow: false, status: 503, code: 'METER_UNAVAILABLE', message: 'Billing meter unavailable — paid action paused' };
  }
  return { allow: true, debit: r };
}

/** Build the coded Error route layers pass through (status/code/needed). */
function makeBlockError(ev) {
  const e = new Error((ev && ev.message) || 'Billing meter unavailable — paid action paused');
  e.status = (ev && ev.status) || 503;
  e.code = (ev && ev.code) || 'METER_UNAVAILABLE';
  if (ev && ev.needed != null) e.needed = ev.needed;
  if (ev && ev.remaining != null) e.remaining = ev.remaining;
  return e;
}

/**
 * needsRefund({ upfrontCharged, result }) — the upfront debit must be
 * returned in full when the caller's own key served (result.byok) or the
 * serving provider is a free lane: the platform paid nothing for the answer.
 */
function needsRefund({ upfrontCharged, result } = {}) {
  if (!(Number(upfrontCharged) > 0)) return false;
  if (!result || typeof result !== 'object') return true;
  if (result.byok === true) return true;
  return !isPaidProvider(result.provider);
}

module.exports = { PAID_PROVIDERS, isPaidProvider, isBillableIdentity, decidePreflight, evaluateDebit, makeBlockError, needsRefund };
