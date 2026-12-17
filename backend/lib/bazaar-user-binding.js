'use strict';
/**
 * Bazaar identity binding (G1(iii), 2026-11-26).
 *
 * Bazaar money writes — POST /api/bazaar/buy and /purchase (Sparks
 * spend + seller grant), POST /list-item (seller of record receives
 * sale proceeds), DELETE /:id (delist), and POST /order-external
 * (fulfillment queue) — must act for the VERIFIED session identity
 * (softAuth isAuthenticated / tokenVerified) only. The legacy
 * bazaarUser() fell back to a caller-named buyer/seller/user for
 * unauthenticated requests, so an anonymous caller could spend a
 * named victim's Sparks, list as any seller, or delist any listing
 * by naming its seller. A signed-in caller naming another account
 * is 403; an anonymous caller is 401; the shared 'local' sentinel
 * is never an owner. The public GET /list stays public. Pure and
 * dependency-free so the pin test runs without express.
 */
function resolveBazaarUser(req, namedRaw) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verifiedId = (req && (req.tokenVerified || req.isAuthenticated) && rawId && rawId !== 'local')
    ? rawId
    : '';
  const named = typeof namedRaw === 'string' ? namedRaw.trim() : '';
  if (verifiedId) {
    if (named && named !== verifiedId) {
      return { ok: false, status: 403, message: 'cannot act for another user' };
    }
    return { ok: true, userId: verifiedId };
  }
  return { ok: false, status: 401, message: 'sign in required' };
}

module.exports = { resolveBazaarUser };
