'use strict';
/**
 * Media/capture actor binding (G1(iii), 2026-11-26).
 *
 * /api/media/fetch spends the loopback media engine's quota and
 * bandwidth, and /api/capture/run runs scrape + clipper compute —
 * both were mounted without softAuth, so any anonymous caller
 * could spend them (per-IP cap only) while the audit trail
 * trusted the spoofable x-user-id header. Compute must act for
 * the VERIFIED session identity (tokenVerified / isAuthenticated)
 * only; the 'local' sentinel and guest ids are never actors.
 * A service-key caller (x-shaddai-key, the MCP bridge — the
 * caller injects its timing-safe matcher) may act and name its
 * user via x-user-id, defaulting to 'mcp-service'. Anonymous is
 * 401. Pure and dependency-free so the pin test runs without
 * express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function header(req, name) {
  if (req && typeof req.get === 'function') return req.get(name) || '';
  return (req && req.headers && req.headers[name]) || '';
}

function resolveMediaActor(req, serviceKeyMatches) {
  const session = verifiedUserId(req);
  if (session) return { ok: true, userId: session };
  if (typeof serviceKeyMatches === 'function' && serviceKeyMatches(header(req, 'x-shaddai-key'))) {
    const named = String(header(req, 'x-user-id') || '').trim();
    const usable = named && named !== 'local' && named !== 'anon' && named !== 'guest'
      && !named.startsWith('guest:') && !named.startsWith('guest-');
    return { ok: true, userId: usable ? named : 'mcp-service', service: true };
  }
  return { ok: false, status: 401, message: 'sign in to capture media' };
}

module.exports = { resolveMediaActor, verifiedUserId };
