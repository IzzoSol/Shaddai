'use strict';
/**
 * pricing.js — what one model call really cost, from real token usage.
 *
 *   provider cost (USD) = in_tokens × in_rate + out_tokens × out_rate   (rates per 1M tokens)
 *   price to the user   = provider cost × margin (config.guards().marginMultiplier)
 *
 * Rates: LLM_PRICES_JSON='{"model-id":{"in":0.05,"out":0.08}}' (USD per 1M tokens)
 * overrides everything; otherwise the tracer's COST_TABLE (input rate, output 2×);
 * otherwise LLM_FALLBACK_USD_PER_1K_TOKENS for both.
 *
 * Reselling hosted usage: only some provider terms allow it. List the providers
 * whose terms you have confirmed in LLM_HOSTED_RESALE_PROVIDERS (comma list).
 * Runs on any other provider are flagged on the receipt (termsConfirmed:false),
 * and with LLM_ENFORCE_PROVIDER_TERMS=1 they are refused up front when the
 * route can name its provider before the call.
 */
const LOCAL = new Set(['ollama', 'lmstudio', 'janai', 'shaddai_agent', 'local', 'aura-cache', 'skill-runner']);

let _envPrices = null; let _envRaw;
function envPrices() {
  const raw = process.env.LLM_PRICES_JSON || '';
  if (raw === _envRaw) return _envPrices;
  _envRaw = raw; _envPrices = null;
  if (raw) { try { const p = JSON.parse(raw); if (p && typeof p === 'object') _envPrices = p; } catch (_) { console.warn('[pricing] LLM_PRICES_JSON is not valid JSON — ignored'); } }
  return _envPrices;
}

function tracerTable() {
  try { const t = require('../../llm-tracer'); return t.COST_TABLE || (t._internals && t._internals.COST_TABLE) || null; } catch (_) { return null; }
}

function rates(model) {
  const p = envPrices();
  if (p && p[model] && Number.isFinite(+p[model].in) && Number.isFinite(+p[model].out)) return { in: +p[model].in, out: +p[model].out, source: 'env' };
  const t = tracerTable();
  if (t && model && Number.isFinite(+t[model])) return { in: +t[model], out: +t[model] * 2, source: 'tracer' };
  const per1k = Number(process.env.LLM_FALLBACK_USD_PER_1K_TOKENS);
  const r = (Number.isFinite(per1k) && per1k >= 0 ? per1k : 0.002) * 1000;
  return { in: r, out: r, source: 'fallback' };
}

function isLocal(provider) { return LOCAL.has(String(provider || '').toLowerCase()); }

/** Real provider cost in USD for one finished call. */
function providerCostUsd({ provider, model, inputTokens = 0, outputTokens = 0 }) {
  if (isLocal(provider)) return 0;
  const r = rates(model);
  const i = Math.max(0, Number(inputTokens) || 0), o = Math.max(0, Number(outputTokens) || 0);
  return (i * r.in + o * r.out) / 1e6;
}

/** Rough token count before a call (≈4 chars per token, plus per-message overhead). */
function estimateInputTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  let chars = 0;
  for (const m of messages) chars += String((m && m.content) || '').length;
  return Math.ceil(chars / 4) + messages.length * 4;
}

/** Highest known hosted rate — the safe default when the model is picked after the quote. */
function worstRates() {
  let best = rates('default');
  const names = new Set([...Object.keys(envPrices() || {}), ...Object.keys(tracerTable() || {})]);
  for (const n of names) { const r = rates(n); if (r.in + r.out > best.in + best.out) best = r; }
  return best;
}

/** Upper-bound USD estimate before a call (full output budget at the priciest known rate unless a model is named). */
function estimateUsd({ messages, maxOutputTokens, model }) {
  const named = model || process.env.LLM_ESTIMATE_MODEL;
  const r = named ? rates(named) : worstRates();
  return (estimateInputTokens(messages) * r.in + Math.max(0, maxOutputTokens || 0) * r.out) / 1e6;
}

function resaleProviders() {
  const raw = String(process.env.LLM_HOSTED_RESALE_PROVIDERS || '').trim();
  return raw ? new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;
}
/** true = terms confirmed, false = provider not on the confirmed list, null = no list configured. */
function termsConfirmed(provider) {
  if (isLocal(provider)) return true;
  const set = resaleProviders();
  if (!set) return null;
  return set.has(String(provider || '').toLowerCase());
}
const enforceTerms = () => /^(1|true)$/i.test(String(process.env.LLM_ENFORCE_PROVIDER_TERMS || ''));

module.exports = { rates, providerCostUsd, estimateInputTokens, estimateUsd, termsConfirmed, enforceTerms, isLocal };
