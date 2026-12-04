'use strict';
/**
 * origin-guard.js — CSRF defence for cookie-carrying, state-changing requests.
 *
 * Bearer-token requests are not CSRF-able (a browser never attaches them
 * automatically), so they pass. A request that carries COOKIES and changes
 * state must prove it came from our own origin:
 *   - Sec-Fetch-Site (sent by every modern browser) must be same-origin/none, or
 *   - Origin (or Referer) must match this host or ALLOWED_ORIGINS.
 * A cookie-carrying unsafe request with none of those headers is refused in
 * production (fail closed) and allowed off-prod for curl/local tooling.
 */
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function allowedOrigins(req) {
  const list = String(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
  const host = req.headers && req.headers.host;
  if (host) {
    list.push('https://' + host);
    if (process.env.NODE_ENV !== 'production') list.push('http://' + host);
  }
  if (process.env.RENDER_EXTERNAL_URL) list.push(String(process.env.RENDER_EXTERNAL_URL).replace(/\/$/, ''));
  return list;
}

function originOf(value) {
  try { return new URL(value).origin; } catch (_) { return null; }
}

function originGuard(req, res, next) {
  const method = String(req.method || '').toUpperCase();
  if (SAFE.has(method)) return next();
  const h = req.headers || {};
  if (!h.cookie) return next(); // no ambient credential → not CSRF-able
  const site = String(h['sec-fetch-site'] || '').toLowerCase();
  if (site === 'same-origin' || site === 'none') return next();
  if (site === 'cross-site' || site === 'same-site') {
    // fall through to an explicit Origin allowlist check
  }
  const origin = h.origin ? originOf(h.origin) : (h.referer ? originOf(h.referer) : null);
  if (origin) {
    if (allowedOrigins(req).includes(origin)) return next();
    return res.status(403).json({ ok: false, error: 'cross-origin request refused' });
  }
  if (process.env.NODE_ENV !== 'production') return next();
  return res.status(403).json({ ok: false, error: 'origin required for this request' });
}

module.exports = { originGuard, allowedOrigins };
