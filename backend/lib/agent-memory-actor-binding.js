'use strict';
/**
 * Agent-memory actor binding (G1(iii), 2026-11-26).
 *
 * GET/POST /api/agent-memory/:agent read and write per-user agent
 * memory. The router carried softAuth and used req.userId directly,
 * but softAuth leaves anonymous callers as the shared 'local'
 * sentinel (isAuthenticated=false) unless REQUIRE_AUTH=true — so
 * every anonymous caller read and polluted one shared 'local'
 * memory bucket per agent (pin-verified: anon POST 200, anon GET
 * 200 returning the anonymous-written fact).
 *
 * Memory reads/writes must act for the VERIFIED session identity
 * only (tokenVerified / isAuthenticated, set by softAuth from a
 * verified bearer — or, off-production only, softAuth's x-user-id
 * dev path). The 'local' sentinel, 'anon', and guest ids are never
 * actors. A caller-named user (query/body user or userId) is never
 * an identity: naming another account is 403 when signed in and
 * 401 when anonymous. The server-side remember/recall/contextString
 * functions are unchanged — in-process callers pass an explicit
 * user and never cross the HTTP boundary. Pure and
 * dependency-free so the pin test runs without express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function namedUserId(req) {
  const raw = (req && req.query && (req.query.user || req.query.userId))
    || (req && req.body && (req.body.user || req.body.userId))
    || '';
  return String(raw).trim();
}

function resolveAgentMemoryActor(req) {
  const userId = verifiedUserId(req);
  const named = namedUserId(req);
  if (userId) {
    if (named && named !== 'local' && named !== userId) {
      return { ok: false, status: 403, message: 'agent memory does not match the signed-in user' };
    }
    return { ok: true, userId };
  }
  return { ok: false, status: 401, message: 'sign in to access agent memory' };
}

module.exports = { resolveAgentMemoryActor, verifiedUserId };
