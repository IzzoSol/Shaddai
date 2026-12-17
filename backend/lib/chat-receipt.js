// backend/lib/chat-receipt.js
// CHAT METERING RECEIPT — the per-call proof a dashboard chat response carries.
// tokens {input,output,total} · latencyMs · cost {credits,sparks,metered,action}
// keySource 'byok'|'env'|'local'|'unknown' · byok (caller's key actually served)
// Honesty: whitelisted fields only (keys can never leak); missing usage stays
// visible (0 + usageReported:false); missing latency is null; cost.credits is
// what was ACTUALLY charged; unmetered lanes say metered:false, never "free".
// 1 Spark = $1 = 100 credits (lib/tiers.js — canonical).
'use strict';

const CREDITS_PER_SPARK = 100;

function _nonNegInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function _keySource(result) {
  const ks = result && result.keySource;
  if (ks === 'byok' || ks === 'env' || ks === 'local') return ks;
  if (result && result.byok === true) return 'byok';
  return 'unknown';
}

function _attempts(result) {
  const list = result && Array.isArray(result.attempts) ? result.attempts : [];
  return list.map(a => ({
    provider: String((a && a.provider) || 'unknown').slice(0, 32),
    ok: !!(a && a.ok),
    latencyMs: _nonNegInt(a && a.latencyMs),
    ...((a && a.skipped) ? { skipped: String(a.skipped).slice(0, 32) } : {})
  }));
}

/**
 * buildChatReceipt(result, charge) -> receipt object (JSON-safe).
 * result: llm-client / brains result. charge: {metered, chargedCredits,
 * action?, remaining?, blocked?}; omit -> lane charged nothing and says so.
 */
function buildChatReceipt(result, charge) {
  const r = result || {};
  const input = _nonNegInt(r.tokens && r.tokens.input);
  const output = _nonNegInt(r.tokens && r.tokens.output);
  const keySource = _keySource(r);
  const metered = !!(charge && charge.metered);
  const credits = metered ? _nonNegInt(charge.chargedCredits) : 0;

  return {
    provider: String(r.provider || 'unknown').slice(0, 32),
    model: String(r.model || 'unknown').slice(0, 128),
    tokens: { input, output, total: input + output },
    usageReported: (input + output) > 0,
    latencyMs: (r.latencyMs != null && Number.isFinite(Number(r.latencyMs)))
      ? _nonNegInt(r.latencyMs) : null,
    keySource,
    byok: keySource === 'byok',
    cost: {
      credits,
      sparks: credits / CREDITS_PER_SPARK,
      metered,
      ...(charge && charge.action ? { action: String(charge.action).slice(0, 64) } : {}),
      ...(charge && charge.remaining != null ? { remaining: _nonNegInt(charge.remaining) } : {}),
      ...(charge && charge.blocked ? { blocked: true } : {})
    },
    attempts: _attempts(r)
  };
}

module.exports = { buildChatReceipt, CREDITS_PER_SPARK };
