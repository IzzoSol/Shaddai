'use strict';
/**
 * byok.js — Bring-Your-Own-Key validation that metering can trust.
 *
 * The old rule ("any apiKey string of 8+ characters is BYOK") let anyone skip
 * charging with `apiKey: "xxxxxxxx"` while the handler quietly fell back to the
 * PLATFORM key. Now a request only counts as BYOK when:
 *   1. the key matches a known provider's real key format, AND
 *   2. the provider confirms the key is live (cached by a SHA-384 HMAC of the
 *      key — the raw key is never stored or logged), AND
 *   3. the route opted in (it actually sends THAT key upstream; see
 *      enforceCredits({ allowByok: true }) in api-proxy-routes.js).
 *
 * BYOK_VERIFY=live (default in production) calls the provider's cheapest
 * read-only endpoint (list models / whoami). BYOK_VERIFY=format (default
 * off-prod) skips the network so local dev and tests stay offline. Anything
 * unknown or unverifiable is NOT BYOK and gets metered — fail closed.
 */
const crypto = require('crypto');

const PROVIDERS = {
  openrouter: { re: /^sk-or-v1-[a-f0-9]{64}$/, env: 'OPENROUTER_API_KEY', url: 'https://openrouter.ai/api/v1/key', auth: 'bearer' },
  anthropic: { re: /^sk-ant-[A-Za-z0-9_-]{40,200}$/, env: 'ANTHROPIC_API_KEY', url: 'https://api.anthropic.com/v1/models', auth: 'anthropic' },
  openai: { re: /^sk-(proj-|svcacct-)?[A-Za-z0-9_-]{32,200}$/, env: 'OPENAI_API_KEY', url: 'https://api.openai.com/v1/models', auth: 'bearer' },
  groq: { re: /^gsk_[A-Za-z0-9]{40,100}$/, env: 'GROQ_API_KEY', url: 'https://api.groq.com/openai/v1/models', auth: 'bearer' },
  xai: { re: /^xai-[A-Za-z0-9]{40,120}$/, env: 'XAI_API_KEY', url: 'https://api.x.ai/v1/models', auth: 'bearer' },
  gemini: { re: /^AIza[0-9A-Za-z_-]{35}$/, env: 'GEMINI_API_KEY', url: 'https://generativelanguage.googleapis.com/v1beta/models', auth: 'query' },
  huggingface: { re: /^hf_[A-Za-z0-9]{30,64}$/, env: 'HF_TOKEN', url: 'https://huggingface.co/api/whoami-v2', auth: 'bearer' },
};
const ORDER = ['openrouter', 'anthropic', 'openai', 'groq', 'xai', 'gemini', 'huggingface'];

function normalize(v) {
  if (typeof v !== 'string') return '';
  return v.trim().replace(/^Bearer\s+/i, '');
}

function detectProvider(key) {
  const k = normalize(key);
  if (!k || k.length > 256) return null;
  for (const id of ORDER) if (PROVIDERS[id].re.test(k)) return id;
  return null;
}

const _cache = new Map(); // hmac -> { ok, until }
const _salt = crypto.randomBytes(32); // per-process; cache keys are useless elsewhere
const POS_TTL = 60 * 60 * 1000;
const NEG_TTL = 5 * 60 * 1000;
const fp = (key) => crypto.createHmac('sha384', _salt).update(key).digest('base64url');

function mode() {
  const m = String(process.env.BYOK_VERIFY || '').toLowerCase();
  if (m === 'live' || m === 'format') return m;
  return process.env.NODE_ENV === 'production' ? 'live' : 'format';
}

async function verifyLive(provider, key, fetchImpl, timeoutMs) {
  const p = PROVIDERS[provider];
  const headers = { accept: 'application/json' };
  let url = p.url;
  if (p.auth === 'bearer') headers.authorization = 'Bearer ' + key;
  if (p.auth === 'anthropic') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; }
  if (p.auth === 'query') url += '?key=' + encodeURIComponent(key);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { method: 'GET', headers, signal: ac.signal, redirect: 'error' });
    return r.status >= 200 && r.status < 300;
  } catch (_) {
    return false; // network error → unverified → metered
  } finally { clearTimeout(t); }
}

/** → provider id when the key is a verified, live key; otherwise null. */
async function verifyKey(rawKey, opts = {}) {
  const key = normalize(rawKey);
  const provider = detectProvider(key);
  if (!provider) return null;
  if ((opts.mode || mode()) === 'format') return provider;
  const id = fp(key);
  const hit = _cache.get(id);
  const now = Date.now();
  if (hit && hit.until > now) return hit.ok ? provider : null;
  const ok = await verifyLive(provider, key, opts.fetchImpl || globalThis.fetch, opts.timeoutMs || 4000);
  _cache.set(id, { ok, until: now + (ok ? POS_TTL : NEG_TTL) });
  if (_cache.size > 5000) { for (const [k, v] of _cache) if (v.until <= now) _cache.delete(k); }
  return ok ? provider : null;
}

/** Candidate key a caller supplied (body.apiKey, then x-api-key / x-byok). */
function candidateKey(req) {
  const b = req && req.body;
  if (b && typeof b.apiKey === 'string' && b.apiKey.trim()) return normalize(b.apiKey);
  const h = (req && req.headers) || {};
  return normalize(h['x-byok'] || h['x-api-key'] || '');
}

/** → { key, provider } when the caller brought a verified key, else null. */
async function resolveByok(req, opts = {}) {
  const key = candidateKey(req);
  if (!key) return null;
  const provider = await verifyKey(key, opts);
  return provider ? { key, provider } : null;
}

module.exports = { PROVIDERS, detectProvider, verifyKey, resolveByok, candidateKey, mode, _clearCache() { _cache.clear(); } };
