/**
 * SHADDAI Provider-Agnostic LLM Client
 * ──────────────────────────────────────────────────────────────────────────────
 * Drop-in replacement for inline Groq calls in agent-engine.js.
 * Priority order: Ollama → Groq → OpenRouter → Anthropic → OpenAI
 *
 * Usage:
 *   const { callLLM, getAvailableProviders } = require('./llm-client');
 *
 *   const result = await callLLM(messages, { agentName: 'ZEROX', maxTokens: 800 });
 *   // result = { content, provider, model, tokens: { input, output } }
 *
 * Environment variables:
 *   OLLAMA_URL          — defaults to http://localhost:11434
 *   OLLAMA_MODEL        — defaults to llama3.2:1b
 *   OLLAMA_PROBE_TIMEOUT_MS — Ollama health-probe timeout (default 1500)
 *   OLLAMA_PROBE_TTL_MS     — Ollama health-cache TTL (default 30000)
 *   NVIDIA_API_KEY      — enables NVIDIA NIM provider
 *   NVIDIA_MODEL        — defaults to nvidia/nemotron-3.5-lightning-30b-a3b
 *   GROQ_API_KEY        — enables Groq provider
 *   GROQ_MODEL          — defaults to llama-3.1-70b-versatile
 *   OPENROUTER_API_KEY  — enables OpenRouter provider
 *   OPENROUTER_MODEL    — defaults to meta-llama/llama-3.1-8b-instruct:free
 *   ANTHROPIC_API_KEY   — enables Anthropic/Claude provider
 *   ANTHROPIC_MODEL     — defaults to claude-haiku-4-5-20251001
 *   OPENAI_API_KEY      — enables OpenAI provider
 *   OPENAI_MODEL        — defaults to gpt-4o-mini
 */

'use strict';

const pool = require('./key-pool');

// ─── Default models per provider ─────────────────────────────────────────────
const DEFAULTS = {
  ollama:      { model: process.env.OLLAMA_MODEL      || 'llama3.2:1b' },
  // llama-3.1-8b-instant was decommissioned by Groq (confirmed via their live
  // /v1/models list, 2026-09-13 — every request 404'd with model_not_found,
  // which silently degraded every RAG-brain answer to a raw-document fallback).
  // groq/compound-mini replaced it briefly, but was itself shut down
  // 2026-09-21 (Groq deprecations page). openai/gpt-oss-20b is Groq's named
  // replacement for llama-3.1-8b-instant (vendor docs checked 2026-11-11).
  groq:        { model: process.env.GROQ_MODEL        || 'openai/gpt-oss-20b' },
  nvidia:      { model: process.env.NVIDIA_MODEL      || 'nvidia/nemotron-3.5-lightning-30b-a3b' },
  openrouter:  { model: process.env.OPENROUTER_MODEL  || 'meta-llama/llama-3.1-8b-instruct:free' },
  anthropic:   { model: process.env.ANTHROPIC_MODEL   || 'claude-haiku-4-5-20251001' },
  openai:      { model: process.env.OPENAI_MODEL      || 'gpt-4o-mini' }
};

// ─── Message trimming (keeps total chars under maxChars) ─────────────────────
/**
 * Trim messages array so total character count of all content stays under
 * maxChars. Removes oldest non-system messages first. Always keeps system msg.
 * @param {Array<{role:string,content:string}>} messages
 * @param {number} maxChars
 * @returns {Array}
 */
function trimMessages(messages, maxChars = 8000) {
  // Count total chars
  const totalChars = () => messages.reduce((sum, m) => sum + (m.content || '').length, 0);

  if (totalChars() <= maxChars) return messages;

  // Separate system messages from the rest
  const system = messages.filter(m => m.role === 'system');
  let rest = messages.filter(m => m.role !== 'system');

  // Drop oldest non-system messages until we're under budget
  while (rest.length > 1 && totalChars() > maxChars) {
    rest.shift();
  }

  // If still over, truncate the oldest remaining message content
  const combined = [...system, ...rest];
  let chars = combined.reduce((s, m) => s + (m.content || '').length, 0);
  if (chars > maxChars && combined.length > 0) {
    const excess = chars - maxChars;
    // Truncate from the first non-system message content
    const target = combined.find(m => m.role !== 'system') || combined[0];
    if (target && target.content && target.content.length > excess) {
      target.content = target.content.slice(excess) + '\n[... trimmed ...]';
    }
  }

  return combined;
}

// ─── Fetch wrapper with timeout ───────────────────────────────────────────────
async function fetchJSON(url, options, timeoutMs = 30000) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs)
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 300)}`);
  }

  return res.json();
}

// ─── Ollama health probe + circuit ────────────────────────────────────────────
// Local Ollama is the free fallback, but when it is offline (cloud deploy, app
// not started) a chat attempt burns the full 25s timeout before failing. A
// cheap GET /api/tags probe (1.5s) with a 30s cache decides up front: known-
// offline Ollama is skipped instantly and the chain routes to NVIDIA/Groq/BYOK.
// A connection failure mid-chat trips the same circuit, so the next call skips
// fast instead of re-burning the timeout. State is in-memory only.
const _ollamaHealth = { online: null, checkedAt: 0, lastError: '' };

function _probeTtlMs() { return Number(process.env.OLLAMA_PROBE_TTL_MS) || 30000; }
function _probeTimeoutMs() { return Number(process.env.OLLAMA_PROBE_TIMEOUT_MS) || 1500; }
function _ollamaBase() { return process.env.OLLAMA_URL || 'http://localhost:11434'; }

function isConnError(err) {
  if (!err) return false;
  const code = (err.cause && err.cause.code) || err.code || '';
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) return true;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  return /fetch failed|ECONNREFUSED|timed? ?out|aborted|socket hang up/i.test(String(err.message || err));
}

function _markOllama(online, err) {
  _ollamaHealth.online = online;
  _ollamaHealth.checkedAt = Date.now();
  _ollamaHealth.lastError = online ? '' : String((err && err.message) || err || 'probe failed').slice(0, 160);
}

async function probeOllama() {
  if (_ollamaHealth.online !== null && (Date.now() - _ollamaHealth.checkedAt) < _probeTtlMs()) {
    return _ollamaHealth.online;
  }
  try {
    const res = await fetch(`${_ollamaBase()}/api/tags`, { signal: AbortSignal.timeout(_probeTimeoutMs()) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ollama probe`);
    _markOllama(true);
    return true;
  } catch (err) {
    _markOllama(false, err);
    return false;
  }
}

function getOllamaHealth() {
  return {
    online: _ollamaHealth.online,
    checkedAt: _ollamaHealth.checkedAt ? new Date(_ollamaHealth.checkedAt).toISOString() : null,
    lastError: _ollamaHealth.lastError || null,
    baseUrl: _ollamaBase()
  };
}

function _resetOllamaHealthForTests() {
  _ollamaHealth.online = null;
  _ollamaHealth.checkedAt = 0;
  _ollamaHealth.lastError = '';
}

// The caller's own key for a provider, if plausible (mirrors key-pool's rule).
// Anthropic also answers to the dashboard's 'claude' BYOK name.
function _byokKey(options, name) {
  const b = (options && options.byok) || {};
  const raw = name === 'anthropic' ? (b.anthropic || b.claude) : b[name];
  return (typeof raw === 'string' && raw.trim().length > 8) ? raw.trim() : '';
}

function _keySource(options, name, apiKey) {
  const k = _byokKey(options, name);
  return (k && apiKey === k) ? 'byok' : 'env';
}

// ═══════════════════════════════════════════════════════════════════════════════
// PROVIDER IMPLEMENTATIONS
// ═══════════════════════════════════════════════════════════════════════════════

// ── 1. Ollama (always attempted — free local) ─────────────────────────────────
async function callOllama(messages, options) {
  const baseUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
  const model   = options.model || DEFAULTS.ollama.model;
  const url     = `${baseUrl}/api/chat`;

  const body = {
    model,
    messages: trimMessages(messages),
    stream: false,
    options: {
      temperature: options.temperature ?? 0.7,
      num_predict: options.maxTokens || 1500
    }
  };

  const data = await fetchJSON(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, 25000);

  const content = data.message?.content;
  if (!content) throw new Error('Ollama returned empty content');

  return {
    content,
    provider: 'ollama',
    model,
    keySource: 'local',
    tokens: {
      input:  data.prompt_eval_count  || 0,
      output: data.eval_count         || 0
    }
  };
}

// ── 1b. Ollama Cloud / Turbo (hosted, KEYED — big models) ─────────────────────
// Same /api/chat shape as local Ollama, but against https://ollama.com with a
// Bearer key. Rotates through the OLLAMA_API_KEY pool on rate-limit. This is a
// separate provider from local Ollama (which stays keyless as the free backstop).
async function callOllamaCloud(messages, options) {
  const model = options.model || process.env.OLLAMA_CLOUD_MODEL || 'gpt-oss:120b';
  const keyList = pool.keys('ollamacloud', { byok: options.byok?.ollamacloud });
  if (!keyList.length) throw new Error('OLLAMA_API_KEY not set');
  const baseUrl = process.env.OLLAMA_CLOUD_URL || 'https://ollama.com';

  const body = {
    model,
    messages: trimMessages(messages),
    stream: false,
    options: { temperature: options.temperature ?? 0.7, num_predict: options.maxTokens || 1500 }
  };

  let lastErr;
  for (const apiKey of keyList) {                     // rotate keys on rate-limit
    try {
      const data = await fetchJSON(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify(body)
      }, 35000);

      const content = data.message?.content;
      if (!content) throw new Error('Ollama Cloud returned empty content');

      return {
        content,
        provider: 'ollamacloud',
        model,
        keySource: _keySource(options, 'ollamacloud', apiKey),
        tokens: { input: data.prompt_eval_count || 0, output: data.eval_count || 0 }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('ollamacloud', apiKey); continue; }
      throw err;
    }
  }
  throw lastErr || new Error('Ollama Cloud: all keys exhausted');
}

// ── 2. Groq (OpenAI-compatible) ───────────────────────────────────────────────
async function callGroq(messages, options) {
  const model = options.model || DEFAULTS.groq.model;
  const keyList = pool.keys('groq', { byok: options.byok?.groq });
  if (!keyList.length) throw new Error('GROQ_API_KEY not set');

  let lastErr;
  for (const apiKey of keyList) {                     // rotate keys on rate-limit
    try {
      const data = await fetchJSON('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: trimMessages(messages),
          max_tokens:  options.maxTokens  || 1500,
          temperature: options.temperature ?? 0.6
        })
      }, 30000);

      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('Groq returned empty choices');

      return {
        content,
        provider: 'groq',
        model,
        keySource: _keySource(options, 'groq', apiKey),
        tokens: {
          input:  data.usage?.prompt_tokens     || 0,
          output: data.usage?.completion_tokens || 0
        }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('groq', apiKey); continue; }
      throw err;                                       // non-quota error → let chain fall through
    }
  }
  throw lastErr || new Error('Groq: all keys exhausted');
}

// ── 2b. NVIDIA NIM (OpenAI-compatible) ────────────────────────────────────────
// Nemotron-class models can spend the whole completion budget on reasoning
// tokens and return empty visible content at small max_tokens. Give NVIDIA
// calls a floor budget and treat empty content as a provider failure so the
// chain falls through instead of presenting a blank answer as success.
async function callNvidia(messages, options) {
  const model = options.model || DEFAULTS.nvidia.model;
  const keyList = pool.keys('nvidia', { byok: options.byok?.nvidia });
  if (!keyList.length) throw new Error('NVIDIA_API_KEY not set');
  const baseUrl = process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1';
  const maxTokens = Math.max(options.maxTokens || 1500, /nemotron/i.test(model) ? 4096 : 1500);
  const byokKey = _byokKey(options, 'nvidia');

  let lastErr;
  for (const apiKey of keyList) {
    try {
      const data = await fetchJSON(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: trimMessages(messages),
          max_tokens: maxTokens,
          temperature: options.temperature ?? 0.6
        })
      }, 60000);

      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('NVIDIA returned empty content');

      return {
        content,
        provider: 'nvidia',
        model,
        keySource: (byokKey && apiKey === byokKey) ? 'byok' : 'env',
        tokens: {
          input:  data.usage?.prompt_tokens     || 0,
          output: data.usage?.completion_tokens || 0
        }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('nvidia', apiKey); continue; }
      throw err;
    }
  }
  throw lastErr || new Error('NVIDIA: all keys exhausted');
}

// ── 3. OpenRouter (OpenAI-compatible, multi-model) ────────────────────────────
async function callOpenRouter(messages, options) {
  const model = options.model || DEFAULTS.openrouter.model;
  const keyList = pool.keys('openrouter', { byok: options.byok?.openrouter });
  if (!keyList.length) throw new Error('OPENROUTER_API_KEY not set');

  let lastErr;
  for (const apiKey of keyList) {                     // rotate keys on rate-limit
    try {
      const data = await fetchJSON('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://shaddai-r383.onrender.com',
          'X-Title': 'SHADDAI'
        },
        body: JSON.stringify({
          model,
          messages: trimMessages(messages),
          max_tokens:  options.maxTokens  || 1500,
          temperature: options.temperature ?? 0.7
        })
      }, 30000);

      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('OpenRouter returned empty choices');

      return {
        content,
        provider: 'openrouter',
        model,
        keySource: _keySource(options, 'openrouter', apiKey),
        tokens: {
          input:  data.usage?.prompt_tokens     || 0,
          output: data.usage?.completion_tokens || 0
        }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('openrouter', apiKey); continue; }
      throw err;
    }
  }
  throw lastErr || new Error('OpenRouter: all keys exhausted');
}

// ── 4. Anthropic/Claude (different API format) ────────────────────────────────
async function callAnthropic(messages, options) {
  const model = options.model || DEFAULTS.anthropic.model;
  const keyList = pool.keys('anthropic', { byok: options.byok?.anthropic || options.byok?.claude });
  if (!keyList.length) throw new Error('ANTHROPIC_API_KEY not set');

  // Anthropic separates system prompt from the messages array
  const trimmed   = trimMessages(messages);
  const systemMsg = trimmed.find(m => m.role === 'system');
  const userMsgs  = trimmed.filter(m => m.role !== 'system').map(m => ({
    role:    m.role === 'assistant' ? 'assistant' : 'user',
    content: m.content || ''
  }));

  // Anthropic requires at least one user message
  if (userMsgs.length === 0) {
    userMsgs.push({ role: 'user', content: 'Hello' });
  }

  const requestBody = {
    model,
    max_tokens:  options.maxTokens  || 1500,
    temperature: options.temperature ?? 0.7,
    messages:    userMsgs
  };

  if (systemMsg) {
    requestBody.system = systemMsg.content;
  }

  let lastErr;
  for (const apiKey of keyList) {                     // rotate keys on rate-limit
    try {
      const data = await fetchJSON('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type':      'application/json',
          'x-api-key':         apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify(requestBody)
      }, 35000);

      // Anthropic returns content as an array of blocks
      const content = data.content
        ?.filter(b => b.type === 'text')
        .map(b => b.text)
        .join('') || '';

      if (!content) throw new Error('Anthropic returned empty content');

      return {
        content,
        provider: 'anthropic',
        model,
        keySource: _keySource(options, 'anthropic', apiKey),
        tokens: {
          input:  data.usage?.input_tokens  || 0,
          output: data.usage?.output_tokens || 0
        }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('anthropic', apiKey); continue; }
      throw err;
    }
  }
  throw lastErr || new Error('Anthropic: all keys exhausted');
}

// ── 5. OpenAI (OpenAI-compatible) ─────────────────────────────────────────────
async function callOpenAI(messages, options) {
  const model = options.model || DEFAULTS.openai.model;
  const keyList = pool.keys('openai', { byok: options.byok?.openai });
  if (!keyList.length) throw new Error('OPENAI_API_KEY not set');

  let lastErr;
  for (const apiKey of keyList) {                     // rotate keys on rate-limit
    try {
      const data = await fetchJSON('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: trimMessages(messages),
          max_tokens:  options.maxTokens  || 1500,
          temperature: options.temperature ?? 0.7
        })
      }, 30000);

      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('OpenAI returned empty choices');

      return {
        content,
        provider: 'openai',
        model,
        keySource: _keySource(options, 'openai', apiKey),
        tokens: {
          input:  data.usage?.prompt_tokens     || 0,
          output: data.usage?.completion_tokens || 0
        }
      };
    } catch (err) {
      lastErr = err;
      if (pool.isRateLimit(err) && keyList.length > 1) { pool.cool('openai', apiKey); continue; }
      throw err;
    }
  }
  throw lastErr || new Error('OpenAI: all keys exhausted');
}

// ═══════════════════════════════════════════════════════════════════════════════
// PROVIDER CHAIN
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Ordered list of providers. Each entry has:
 *   name     — provider identifier
 *   enabled  — function returning bool (based on env vars)
 *   call     — async function(messages, options) → LLMResult
 */
// Order = speed/quality priority. Fast cloud providers (when keyed) win;
// Ollama is LAST — the free local fallback used only when no cloud key works.
// This makes responses sub-second instead of 20s+ on local llama3.2:1b.
// A provider is usable with a server env key OR the caller's own BYOK key.
// (Env-only gating silently skipped BYOK-only users — their key was never tried.)
function _hasKey(name, options) {
  return pool.envKeys(name).length > 0 || !!_byokKey(options, name);
}

const PROVIDER_CHAIN = [
  {
    name:    'groq',
    enabled: (options) => _hasKey('groq', options),
    call:    callGroq
  },
  {
    name:    'nvidia',
    enabled: (options) => _hasKey('nvidia', options),
    call:    callNvidia
  },
  {
    name:    'openrouter',
    enabled: (options) => _hasKey('openrouter', options),
    call:    callOpenRouter
  },
  {
    name:    'anthropic',
    enabled: (options) => _hasKey('anthropic', options),
    call:    callAnthropic
  },
  {
    name:    'openai',
    enabled: (options) => _hasKey('openai', options),
    call:    callOpenAI
  },
  {
    name:    'ollamacloud',
    enabled: (options) => _hasKey('ollamacloud', options),
    call:    callOllamaCloud
  },
  {
    name:    'ollama',
    enabled: () => true, // free local fallback — health-gated in callLLM, skipped fast when offline
    call:    callOllama
  }
];

// ═══════════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Call the LLM using the first available provider in priority order.
 *
 * @param {Array<{role: string, content: string}>} messages
 *   Standard OpenAI-style messages array. System prompt should be first if present.
 *
 * @param {Object} [options={}]
 * @param {string}  [options.model]       Override the default model for the chosen provider
 * @param {number}  [options.temperature] Sampling temperature (0–1). Default: provider default.
 * @param {number}  [options.maxTokens]   Max tokens to generate. Default: 1500.
 * @param {string}  [options.agentName]   For logging only. e.g. "ZEROX"
 *
 * @returns {Promise<{content: string, provider: string, model: string, tokens: {input: number, output: number}}>}
 *
 * @throws {Error} If all providers fail.
 */
async function callLLM(messages, options = {}) {
  const errors = [];
  const attempts = [];
  const t0 = Date.now();

  // brains.js may request a specific provider first (per-agent brain); still fall back through the chain.
  const chain = options.provider
    ? [...PROVIDER_CHAIN].sort((a, b) => (a.name === options.provider ? -1 : b.name === options.provider ? 1 : 0))
    : PROVIDER_CHAIN;

  for (const provider of chain) {
    if (!provider.enabled(options)) continue;

    // Ollama-offline detection: probe (cached) before burning a chat timeout.
    // Known-offline local model is skipped instantly; cloud/BYOK lanes serve.
    if (provider.name === 'ollama') {
      const online = await probeOllama();
      if (!online) {
        attempts.push({ provider: 'ollama', ok: false, skipped: 'offline', latencyMs: 0 });
        errors.push(`ollama: offline — local model unreachable at ${_ollamaBase()} (probe failed${_ollamaHealth.lastError ? ': ' + _ollamaHealth.lastError : ''})`);
        continue;
      }
    }

    const attemptT0 = Date.now();
    try {
      const result = await provider.call(messages, options);
      const latencyMs = Date.now() - attemptT0;
      attempts.push({ provider: provider.name, ok: true, latencyMs });
      if (provider.name === 'ollama') _markOllama(true);
      // Receipt fields: token totals + latency + attempt trail + BYOK flag
      // (BYOK wins are charged 0 credits downstream; keySource says whose key paid).
      const input = (result.tokens && result.tokens.input) || 0;
      const output = (result.tokens && result.tokens.output) || 0;
      result.tokens = { input, output, total: input + output };
      result.latencyMs = Date.now() - t0;
      result.attempts = attempts;
      result.byok = result.keySource === 'byok';
      console.log(`[LLM] provider:${result.provider} model:${result.model} tokens:${input}in/${output}out${options.agentName ? ` agent:${options.agentName}` : ''}`);
      return result;
    } catch (err) {
      const short = err.message?.slice(0, 120) || 'unknown error';
      attempts.push({ provider: provider.name, ok: false, latencyMs: Date.now() - attemptT0, error: short });
      // Trip the circuit on a dead local model so the next call skips fast.
      if (provider.name === 'ollama' && isConnError(err)) _markOllama(false, err);
      console.warn(`[LLM] provider:${provider.name} failed — ${short}`);
      errors.push(`${provider.name}: ${short}`);
      // Continue to next provider
    }
  }

  const failure = new Error(`All LLM providers failed:\n${errors.join('\n')}`);
  failure.attempts = attempts;
  throw failure;
}

/**
 * Returns an array of provider names that are currently configured (have API keys set,
 * or in Ollama's case, are always included since it's free/local).
 *
 * @returns {string[]}
 */
function getAvailableProviders(options) {
  return PROVIDER_CHAIN
    .filter(p => p.enabled(options))
    // Honest availability: a known-offline local model is not "available".
    // (Unknown — never probed — still lists; the first call probes.)
    .filter(p => !(p.name === 'ollama' && _ollamaHealth.online === false))
    .map(p => p.name);
}

// ─── Exports ──────────────────────────────────────────────────────────────────
module.exports = {
  callLLM,
  getAvailableProviders,
  probeOllama,
  getOllamaHealth,
  isConnError,
  trimMessages,  // exported for testing
  _resetOllamaHealthForTests
};
