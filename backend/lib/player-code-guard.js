'use strict';
// backend/lib/player-code-guard.js — abuse limits for Player Code identity routes.
//
// A Player Code IS an identity (it becomes shd_userid), so /api/world/redeem
// is a credential check: without a failed-attempt limit an attacker can
// guess codes at line rate. /api/player/new is the matching issuance
// surface: unlimited minting grows the code store without bound.
//
// Pure and injectable (clock + caps) so routes stay thin and tests need no
// server. Keys are trusted client IPs (req.ip under `trust proxy`); callers
// must never key on a caller-named value. Per-IP (not per-code) limiting is
// deliberate: a per-code lockout would let an attacker lock a victim out of
// their own code. A successful redeem clears the IP's failure window so a
// legitimate player who typo'd a few times is not punished after signing in.

const DEFAULT_MAX_FAILS = 10;
const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_MAX_KEYS = 20000;

function createWindowLimiter({ max = DEFAULT_MAX_FAILS, windowMs = DEFAULT_WINDOW_MS, maxKeys = DEFAULT_MAX_KEYS, now = Date.now } = {}) {
  const hits = new Map(); // key -> ascending timestamps inside the window

  function prune(key, t) {
    const arr = hits.get(key);
    if (!arr) return [];
    const cutoff = t - windowMs;
    let i = 0;
    while (i < arr.length && arr[i] <= cutoff) i++;
    const kept = i ? arr.slice(i) : arr;
    if (kept.length) hits.set(key, kept); else hits.delete(key);
    return kept;
  }

  function evictIfNeeded(t) {
    if (hits.size <= maxKeys) return;
    for (const key of hits.keys()) {
      prune(key, t);
      if (hits.size <= maxKeys) break;
    }
    // Still over cap with only live windows: drop oldest-inserted keys so
    // memory stays bounded; a dropped key simply starts a fresh window.
    while (hits.size > maxKeys) hits.delete(hits.keys().next().value);
  }

  return {
    // { ok:true, remaining } or { ok:false, retryAfterMs }
    check(key) {
      const t = now();
      const arr = prune(String(key || 'unknown'), t);
      if (arr.length >= max) return { ok: false, retryAfterMs: Math.max(0, arr[0] + windowMs - t) };
      return { ok: true, remaining: max - arr.length };
    },
    record(key) {
      const t = now();
      const k = String(key || 'unknown');
      const arr = prune(k, t);
      arr.push(t);
      hits.set(k, arr);
      evictIfNeeded(t);
    },
    clear(key) { hits.delete(String(key || 'unknown')); },
    size() { return hits.size; },
  };
}

// Failed-credential limiter: record() on each failed attempt, clear() on success.
function createFailedAttemptLimiter(opts) {
  const inner = createWindowLimiter(opts);
  return {
    check: inner.check,
    recordFail: inner.record,
    recordSuccess: inner.clear,
    size: inner.size,
  };
}

// Trusted client-IP key for a request. req.ip is resolved by Express via
// `trust proxy` (set in server-production); never trust a raw
// x-forwarded-for header or any body/query value here.
function ipKey(req) {
  const ip = (req && (req.ip || (req.socket && req.socket.remoteAddress) || (req.connection && req.connection.remoteAddress))) || 'unknown';
  return String(ip);
}

module.exports = { createWindowLimiter, createFailedAttemptLimiter, ipKey, DEFAULT_MAX_FAILS, DEFAULT_WINDOW_MS };
