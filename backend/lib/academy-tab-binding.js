'use strict';
/**
 * Academy tab binding (G1(iii), 2026-11-27).
 *
 * /api/academy mounted without softAuth: open_tab persisted sandbox
 * tabs keyed by a caller-named sessionId with no owner, and spend /
 * close_tab acted on any tabId presented — anyone who learned a
 * tabId could spend down or settle another caller's tab (pre-fix
 * pin RED: anonymous spend + close on a verified user's tab both
 * returned 200). Tabs are SIM/sandbox money only today, but the
 * channel shape is the real x402 shape, so ownership binds now:
 *   - a tab opened by a VERIFIED session is stamped with that
 *     session's userId (a body `ownerId` is never an identity);
 *     spend/close then require the same verified session
 *     (anonymous 401, foreign 403);
 *   - guest sandbox tabs stay playable by tabId bearer, matching
 *     the shipped games/academy.html caller, but a tab carrying a
 *     sessionId requires that exact sessionId on spend/close;
 *   - an ownerless NON-sandbox tab fails closed: real-money tabs
 *     must have a verified owner.
 * Pure and dependency-free.
 */

function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

/** Owner stamp for a newly opened tab. Body fields are never read. */
function resolveTabOwner(req) {
  const id = verifiedUserId(req);
  return { ownerId: id || null, ownerVerified: !!id };
}

/**
 * Authorize one spend/close against a tab record.
 * Returns { ok:true } or { ok:false, status, error }.
 */
function authorizeTabUse(req, tab, args) {
  if (!tab || typeof tab !== 'object') {
    return { ok: false, status: 404, error: 'Unknown academy tab' };
  }
  const ownerId = typeof tab.ownerId === 'string' ? tab.ownerId.trim() : '';
  if (ownerId) {
    const caller = verifiedUserId(req);
    if (!caller) return { ok: false, status: 401, error: 'Sign in required to use this academy tab' };
    if (caller !== ownerId) return { ok: false, status: 403, error: 'Academy tab belongs to another user' };
    return { ok: true };
  }
  if (tab.sandbox === false) {
    return { ok: false, status: 403, error: 'Academy tab has no verified owner' };
  }
  const tabSession = typeof tab.sessionId === 'string' ? tab.sessionId.trim() : '';
  if (tabSession) {
    const argSession = args && typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
    if (argSession !== tabSession) {
      return { ok: false, status: 403, error: 'Academy tab session mismatch' };
    }
  }
  return { ok: true };
}

/** Tab view safe to return to the caller: owner id stripped, flag kept. */
function publicTabView(tab) {
  if (!tab || typeof tab !== 'object') return tab;
  const ownerId = typeof tab.ownerId === 'string' ? tab.ownerId.trim() : '';
  const view = { ...tab, ownerVerified: !!ownerId };
  delete view.ownerId;
  return view;
}

module.exports = {
  verifiedUserId,
  resolveTabOwner,
  authorizeTabUse,
  publicTabView,
};
