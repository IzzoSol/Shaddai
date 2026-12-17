'use strict';
/*
 * ollama-gate.js — Ollama health probe + circuit for agent-engine.
 *
 * Local Ollama is the free fallback, but when it is offline (cloud deploy,
 * app not started) a chat attempt burns the full chat timeout (120s in
 * agent-engine) before failing. A cheap GET /api/tags probe (1.5s) with a
 * 30s cache decides up front: known-offline Ollama is skipped instantly and
 * the provider chain routes to the cloud providers. A connection failure
 * mid-chat trips the same circuit, so the next call skips fast instead of
 * re-burning the timeout. State is in-memory only.
 *
 * Semantics mirror backend/llm-client.js (probeOllama / isConnError) so both
 * Ollama paths behave identically. Env knobs (read per probe):
 *   OLLAMA_PROBE_TIMEOUT_MS — probe timeout (default 1500)
 *   OLLAMA_PROBE_TTL_MS     — health-cache TTL (default 30000)
 */

function isConnError(err) {
  if (!err) return false;
  const code = (err.cause && err.cause.code) || err.code || '';
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) return true;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  return /fetch failed|ECONNREFUSED|timed? ?out|aborted|socket hang up/i.test(String(err.message || err));
}

function createOllamaGate(opts) {
  opts = opts || {};
  const baseUrl = typeof opts.baseUrl === 'function'
    ? opts.baseUrl
    : function () { return opts.baseUrl || process.env.OLLAMA_API_URL || process.env.OLLAMA_URL || 'http://localhost:11434'; };
  const fetchImpl = opts.fetchImpl || function (url, o) { return fetch(url, o); };
  const now = opts.now || Date.now;
  const health = { online: null, checkedAt: 0, lastError: '' };

  function ttlMs() { return opts.ttlMs != null ? opts.ttlMs : (Number(process.env.OLLAMA_PROBE_TTL_MS) || 30000); }
  function timeoutMs() { return opts.timeoutMs != null ? opts.timeoutMs : (Number(process.env.OLLAMA_PROBE_TIMEOUT_MS) || 1500); }

  function mark(online, err) {
    health.online = online;
    health.checkedAt = now();
    health.lastError = online ? '' : String((err && err.message) || err || 'probe failed').slice(0, 160);
  }

  async function probe() {
    if (health.online !== null && (now() - health.checkedAt) < ttlMs()) {
      return health.online;
    }
    try {
      const res = await fetchImpl(baseUrl() + '/api/tags', { signal: AbortSignal.timeout(timeoutMs()) });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' from ollama probe');
      mark(true);
      return true;
    } catch (err) {
      mark(false, err);
      return false;
    }
  }

  function getHealth() {
    return {
      online: health.online,
      checkedAt: health.checkedAt ? new Date(health.checkedAt).toISOString() : null,
      lastError: health.lastError || null,
    };
  }

  function markOnline() { mark(true); }
  function markOffline(err) { mark(false, err); }

  // Trip the circuit only on a connection-class failure (dead local model).
  // An HTTP error means Ollama answered — reachable, just unhappy — and must
  // not mark it offline. Returns true when the circuit tripped.
  function tripIfConnError(err) {
    if (!isConnError(err)) return false;
    mark(false, err);
    return true;
  }

  function reset() {
    health.online = null;
    health.checkedAt = 0;
    health.lastError = '';
  }

  return { probe, getHealth, markOnline, markOffline, tripIfConnError, reset, isConnError };
}

module.exports = { createOllamaGate, isConnError };
