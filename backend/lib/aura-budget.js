'use strict';
/**
 * aura-budget.js — token budgeting, context guardrails, and tier→model routing.
 *
 * Answers, BEFORE any LLM call:
 *   - Will this prompt fit the model's context window?       → "context out of model limits"
 *   - Is it within this user's tier request cap?             → "prompt too big — upgrade tier"
 *   - How much of their session budget have they used?       → "you've used 50% of your limit"
 *   - Which model class should this tier run on?             → tier→model routing (AINL L1/L2/L3)
 *
 * Deterministic + offline. No LLM/API needed. Usage persisted to data/aura-usage.json.
 *
 * Exports: { estimateTokens, preflight, pickModel, recordUsage, getUsage,
 *            MODEL_LIMITS, TIER_POLICY }
 */

const fs = require('fs');
const path = require('path');
const USAGE_FILE = path.join(__dirname, '..', 'data', 'aura-usage.json');

const estimateTokens = (input) => {
  const text = Array.isArray(input) ? input.map(m => (m && m.content) || '').join('\n') : String(input || '');
  return Math.ceil(text.length / 4); // ~4 chars/token heuristic
};

// ── Model catalog: context window + a safe request cap (leave room for output
//    + free-tier TPM realities). class = L1 cheap/fast … L3 elite. ──
const MODEL_LIMITS = {
  'ollama:llama3.2:1b':            { ctx: 4096,    reqCap: 3200,   class: 'L1', free: true,  label: 'Ollama 1B (local)' },
  'groq:llama-3.1-8b-instant':     { ctx: 8192,    reqCap: 6000,   class: 'L1', free: true,  label: 'Groq Llama-3.1-8B' },
  'gemini:gemini-2.0-flash-lite':  { ctx: 1000000, reqCap: 30000,  class: 'L1', free: true,  label: 'Gemini Flash-Lite' },
  'groq:llama-3.3-70b-versatile':  { ctx: 32768,   reqCap: 12000,  class: 'L2', free: true,  label: 'Groq Llama-3.3-70B' },
  'gemini:gemini-2.0-flash':       { ctx: 1000000, reqCap: 60000,  class: 'L2', free: true,  label: 'Gemini 2.0 Flash' },
  'cerebras:llama-3.3-70b':        { ctx: 8192,    reqCap: 7500,   class: 'L2', free: true,  label: 'Cerebras 70B' },
  'anthropic:claude-haiku-4-5':    { ctx: 200000,  reqCap: 120000, class: 'L2', free: false, label: 'Claude Haiku 4.5' },
  'openai:gpt-4o':                 { ctx: 128000,  reqCap: 100000, class: 'L3', free: false, label: 'GPT-4o' },
  'anthropic:claude-opus-4-8':     { ctx: 200000,  reqCap: 150000, class: 'L3', free: false, label: 'Claude Opus 4.8' },
};

// ── Tier policy: which models, per-request cap, daily session budget. ──
const TIER_POLICY = {
  free:    { label: 'Free',    models: ['gemini:gemini-2.0-flash-lite','groq:llama-3.1-8b-instant','ollama:llama3.2:1b'], maxReqTokens: 6000,   sessionBudget: 60000,    next: 'builder' },
  builder: { label: 'Builder', models: ['gemini:gemini-2.0-flash','groq:llama-3.3-70b-versatile','gemini:gemini-2.0-flash-lite'], maxReqTokens: 16000,  sessionBudget: 400000,   next: 'pro' },
  pro:     { label: 'Pro',     models: ['gemini:gemini-2.0-flash','cerebras:llama-3.3-70b','groq:llama-3.3-70b-versatile','anthropic:claude-haiku-4-5'], maxReqTokens: 60000, sessionBudget: 2000000, next: 'alpha' },
  alpha:   { label: 'Alpha',   models: ['anthropic:claude-opus-4-8','openai:gpt-4o','anthropic:claude-haiku-4-5','gemini:gemini-2.0-flash'], maxReqTokens: 150000, sessionBudget: Infinity, next: null },
};

// ── usage store (per account, daily reset) ──
function loadUsage() { try { return JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8')); } catch { return {}; } }
function saveUsage(u) { try { fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true }); fs.writeFileSync(USAGE_FILE, JSON.stringify(u, null, 2)); } catch (_) {} }
const today = () => new Date().toISOString().slice(0, 10);

function getUsage(account) {
  const u = loadUsage()[account || 'anon'];
  return (u && u.day === today()) ? u.tokens : 0;
}
function recordUsage(account, tokens) {
  const all = loadUsage(); const key = account || 'anon';
  const cur = (all[key] && all[key].day === today()) ? all[key].tokens : 0;
  all[key] = { day: today(), tokens: cur + Math.max(0, tokens | 0) };
  saveUsage(all); return all[key].tokens;
}

/** Pick the best allowed model for a tier given task complexity (1=simple..3=hard). */
function pickModel(tier, complexity = 2) {
  const pol = TIER_POLICY[tier] || TIER_POLICY.free;
  const wantClass = complexity >= 3 ? 'L3' : complexity === 2 ? 'L2' : 'L1';
  const byClass = pol.models.filter(m => (MODEL_LIMITS[m] || {}).class === wantClass);
  return (byClass[0] || pol.models[0]);
}

/**
 * preflight({ messages|text, tier, account, complexity }) — the guardrail.
 * Returns { ok, tokens, model, modelLabel, action, message, usagePct, budgetLeft }.
 * action ∈ ok | compress | upgrade | over_context | session_limit
 */
function preflight({ messages, text, tier = 'free', account = 'anon', complexity = 2 } = {}) {
  const pol = TIER_POLICY[tier] || TIER_POLICY.free;
  const tokens = estimateTokens(messages || text);
  const model = pickModel(tier, complexity);
  const lim = MODEL_LIMITS[model] || { reqCap: 6000, ctx: 8192, label: model };

  const used = getUsage(account);
  const budget = pol.sessionBudget;
  const usagePct = budget === Infinity ? 0 : Math.min(100, Math.round((used / budget) * 100));
  const budgetLeft = budget === Infinity ? Infinity : Math.max(0, budget - used);

  // 1) session budget exhausted
  if (budget !== Infinity && used >= budget) {
    return { ok: false, tokens, model, modelLabel: lim.label, action: 'session_limit', usagePct: 100, budgetLeft: 0,
      message: `You've used 100% of your ${pol.label} session limit. Upgrade${pol.next ? ' to ' + TIER_POLICY[pol.next].label : ''} for more, or try again tomorrow.` };
  }
  // 2) exceeds the model's hard context window → can't even compress enough
  if (tokens > lim.ctx) {
    return { ok: false, tokens, model, modelLabel: lim.label, action: 'over_context', usagePct, budgetLeft,
      message: `Context out of model limits (${tokens.toLocaleString()} tok > ${lim.label} ${lim.ctx.toLocaleString()} window). Shorten the input or split the task.` };
  }
  // 3) over the tier's per-request cap → suggest upgrade (higher tier = higher-class model)
  if (tokens > pol.maxReqTokens) {
    const nextModel = pol.next ? pickModel(pol.next, complexity) : null;
    return { ok: false, tokens, model, modelLabel: lim.label, action: 'upgrade', usagePct, budgetLeft,
      message: `Prompt too big for ${pol.label} (${tokens.toLocaleString()} tok > ${pol.maxReqTokens.toLocaleString()} cap).` +
        (pol.next ? ` Upgrade to ${TIER_POLICY[pol.next].label} to run this on ${(MODEL_LIMITS[nextModel]||{}).label||nextModel}.` : '') };
  }
  // 4) over the model's safe request cap but within tier → AURA compression can fit it
  if (tokens > lim.reqCap) {
    return { ok: true, tokens, model, modelLabel: lim.label, action: 'compress', usagePct, budgetLeft,
      message: `Large prompt (${tokens.toLocaleString()} tok) — AURA will compress it to fit ${lim.label}.` };
  }
  // 5) all good
  return { ok: true, tokens, model, modelLabel: lim.label, action: 'ok', usagePct, budgetLeft,
    message: usagePct >= 50
      ? `${usagePct}% of your ${pol.label} session limit used — ${tokens.toLocaleString()} tok on ${lim.label}.`
      : `OK — ${tokens.toLocaleString()} tok on ${lim.label}.` };
}

module.exports = { estimateTokens, preflight, pickModel, recordUsage, getUsage, MODEL_LIMITS, TIER_POLICY };
