'use strict';
/**
 * Federation portal registration binding (G1(iii), 2026-11-26).
 *
 * POST /api/grid/portals/register appended a community portal to
 * backend/community-portals.json with no session at all and trusted a
 * caller-named owner (pin-verified: anonymous registration as
 * "victim" returned 200 and the portal was served by
 * GET /api/grid/portals). Community portals render in the public
 * NEXUS ring, so registration is a public persistent write and must
 * act for the VERIFIED session identity only (tokenVerified /
 * isAuthenticated, set by softAuth); the shared 'local' sentinel and
 * guest ids are never portal owners. A caller-named owner is never
 * an identity: naming another account is 403 when signed in and 401
 * when anonymous. The stored record keeps ownerId for accountability;
 * the public view strips it and shows the server-side operator label
 * (profile displayName when present, else the session user id).
 * Pure and dependency-free (profile lookup injected) so the pin test
 * runs without express or the profile store.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function sanitizeOperator(value) {
  return String(value == null ? '' : value).trim().slice(0, 40);
}

function profileNameOf(lookupDisplayName, userId) {
  if (typeof lookupDisplayName !== 'function') return '';
  try {
    const found = lookupDisplayName(userId);
    if (typeof found === 'string') return sanitizeOperator(found);
    if (found && typeof found === 'object') return sanitizeOperator(found.displayName);
  } catch (_) { /* profile lookup failure -> session id label, never a caller name */ }
  return '';
}

const PLACEHOLDER_OWNERS = new Set(['', 'a shaddai user', 'guest', 'local', 'anon']);

function resolvePortalRegistrationActor(req, namedOwner, lookupDisplayName) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to register a community portal' };
  }
  const profileName = profileNameOf(lookupDisplayName, userId);
  const named = String(namedOwner == null ? '' : namedOwner).trim();
  if (!PLACEHOLDER_OWNERS.has(named.toLowerCase()) && named !== userId && named !== profileName) {
    return { ok: false, status: 403, message: 'you can only register portals as yourself', userId };
  }
  return { ok: true, userId, operator: profileName || sanitizeOperator(userId) };
}

function publicPortalView(portal) {
  if (!portal || typeof portal !== 'object') return portal;
  const view = { ...portal };
  delete view.ownerId;
  return view;
}

module.exports = {
  resolvePortalRegistrationActor,
  publicPortalView,
  verifiedUserId,
};
