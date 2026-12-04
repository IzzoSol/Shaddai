'use strict';
/**
 * config.js — the ONE place that says what the paid balance is worth, plus the
 * spend guards (caps, kill switch) that keep usage from outrunning what was paid.
 *
 * Unit: the user-facing unit is the Spark, and USD_PER_SPARK (default 1.0, env
 * USD_PER_SPARK) is the only price constant. The ledger stores INTEGER
 * micro-Sparks: 1 Spark = 1,000,000 micros, so token-metered model calls can be
 * charged to the millionth of a Spark exactly, with no floats anywhere.
 *
 * The paid LLM balance and the in-game item economy (economy-service.js) are
 * separate ledgers. They share the Spark name and value (game ledger: 100
 * units = 1 Spark), but no game spend can ever touch the paid balance.
 */
const MICROS_PER_SPARK = 1_000_000;

function positive(v, d) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; }
function nonNeg(v, d) { if (v === undefined || v === '') return d; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; }

const USD_PER_SPARK = positive(process.env.USD_PER_SPARK, 1.0);
const USD_PER_MICRO = USD_PER_SPARK / MICROS_PER_SPARK;

/** USD → micro-Sparks, rounded UP so the platform never under-charges. */
function microsForUsd(usd) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.ceil((n / USD_PER_SPARK) * MICROS_PER_SPARK - 1e-6);
}
const usdForMicros = (m) => +((Number(m || 0) / MICROS_PER_SPARK) * USD_PER_SPARK).toFixed(6);
const sparksToMicros = (s) => { const n = Number(s); if (!Number.isFinite(n) || n < 0) return 0; return Math.round(n * MICROS_PER_SPARK); };

/** Display: 2 decimals at ≥ 1 Spark, up to 4 below that (never more). */
function formatSparks(micros) {
  const s = Number(micros || 0) / MICROS_PER_SPARK;
  if (Math.abs(s) >= 1 || s === 0) return s.toFixed(2);
  const t = s.toFixed(4).replace(/0+$/, '');
  return /\.\d{0,1}$/.test(t) ? s.toFixed(2) : t;
}

/**
 * Spend guards. Caps are in USD so they keep their meaning if USD_PER_SPARK
 * ever changes. 0 turns a cap off (the prepaid balance is always enforced).
 */
function guards(env = process.env) {
  return {
    killSwitch: /^(1|true|on|yes)$/i.test(String(env.LLM_KILL_SWITCH || '')),
    marginMultiplier: Math.max(1, nonNeg(env.LLM_PRICE_MARKUP, 1.25)),   // hosted price = provider cost × margin
    maxUsdPerRun: nonNeg(env.LLM_MAX_USD_PER_RUN, 0.05),
    userDailyUsd: nonNeg(env.LLM_USER_DAILY_CAP_USD, 5),
    agentDailyUsd: nonNeg(env.LLM_AGENT_DAILY_CAP_USD, 2),
    globalDailyUsd: nonNeg(env.LLM_GLOBAL_DAILY_CAP_USD, 25),           // platform-paid provider spend, demo included
    byokPlatformUsd: nonNeg(env.LLM_BYOK_PLATFORM_USD, 0),              // BYOK: model is free; optional platform fee
    defaultMaxOutputTokens: Math.max(1, Math.floor(nonNeg(env.LLM_DEFAULT_MAX_OUTPUT_TOKENS, 1024))),
    holdTtlMs: Math.max(60000, Math.floor(nonNeg(env.LLM_HOLD_TTL_MS, 10 * 60 * 1000))),
  };
}

module.exports = { MICROS_PER_SPARK, USD_PER_SPARK, USD_PER_MICRO, microsForUsd, usdForMicros, sparksToMicros, formatSparks, guards };
