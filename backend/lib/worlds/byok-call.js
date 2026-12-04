'use strict';
/**
 * byok-call.js — send ONE world-generation request with the creator's own
 * provider key. The key arrives in the request body, is used for this call
 * only, is never stored or logged, and goes only to a FIXED provider host
 * (no user-supplied URLs → no SSRF). On any failure there is NO fallback to a
 * platform key: BYOK means the creator's provider bills them, or nothing runs.
 * OpenRouter covers 40+ further providers through the one key.
 */
const ENDPOINTS = {
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini', kind: 'openai' },
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', kind: 'openai' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', kind: 'openai' },
  xai: { url: 'https://api.x.ai/v1/chat/completions', model: 'grok-3-mini', kind: 'openai' },
  anthropic: { url: 'https://api.anthropic.com/v1/messages', model: 'claude-3-5-haiku-latest', kind: 'anthropic' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent', model: 'gemini-2.0-flash', kind: 'gemini' },
};

async function callWithKey(provider, key, messages, opts = {}) {
  const ep = ENDPOINTS[provider];
  if (!ep) throw new Error('unsupported provider for BYOK');
  const f = opts.fetch || fetch;
  const maxTokens = opts.maxTokens || 1400;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), opts.timeoutMs || 60000);
  try {
    let url = ep.url, headers = { 'content-type': 'application/json' }, body;
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const rest = messages.filter((m) => m.role !== 'system');
    if (ep.kind === 'openai') {
      headers.authorization = 'Bearer ' + key;
      body = { model: ep.model, messages, max_tokens: maxTokens, temperature: 0.8 };
    } else if (ep.kind === 'anthropic') {
      headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01';
      body = { model: ep.model, system: sys, messages: rest, max_tokens: maxTokens };
    } else {
      headers['x-goog-api-key'] = key;
      body = { systemInstruction: { parts: [{ text: sys }] }, contents: rest.map((m) => ({ role: 'user', parts: [{ text: m.content }] })), generationConfig: { maxOutputTokens: maxTokens } };
    }
    const r = await f(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ac.signal, redirect: 'error' });
    if (!r.ok) throw new Error('provider returned ' + r.status);
    const j = await r.json();
    let content = '';
    if (ep.kind === 'openai') content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    else if (ep.kind === 'anthropic') content = j.content && j.content[0] && j.content[0].text;
    else content = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;
    if (typeof content !== 'string' || !content) throw new Error('provider returned no content');
    return { content, provider, model: ep.model };
  } finally { clearTimeout(t); }
}

module.exports = { callWithKey, ENDPOINTS };
