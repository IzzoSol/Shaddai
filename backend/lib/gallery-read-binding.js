'use strict';
/**
 * Gallery read binding (G1(iii), 2026-11-26; write actor added
 * lane 41, 2026-11-27).
 *
 * GET /api/gallery is a public per-user view BY DESIGN (2026-11-25:
 * items are made to be listed in the bazaar), but the public view
 * returned EVERY item of the named user — including unlisted items
 * with their urls/meta — and GET /api/gallery/stats with no user
 * returned a global aggregate over the whole store. The viewer's
 * identity must come from the VERIFIED session (tokenVerified /
 * isAuthenticated), never the shared 'local' sentinel:
 * - Owner (verified session == viewed user): full gallery.
 * - Anyone else naming a user: LISTED items only (the bazaar view).
 * - No user named and no verified session: empty view (unchanged).
 * Stats are the owner's own rollup: anonymous -> 401, signed-in
 * naming a foreign user -> 403; the global aggregate is gone.
 *
 * Writes (save/list/delete/mint) act for the verified session only:
 * anonymous/guest/unverified -> 401; a signed-in caller naming a
 * foreign user in body/query -> 403 (the name is never trusted as
 * the actor). Pure and dependency-free so the pin test runs
 * without express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function resolveGalleryView(req, named) {
  const session = verifiedUserId(req);
  const n = named == null ? '' : String(named).trim();
  const target = n || session;
  if (!target) return { ok: true, userId: '', owner: false };
  return { ok: true, userId: target, owner: !!session && session === target };
}

function resolveGalleryStatsUser(req, named) {
  const session = verifiedUserId(req);
  if (!session) {
    return { ok: false, status: 401, message: 'sign in to view your gallery stats' };
  }
  const n = named == null ? '' : String(named).trim();
  if (n && n !== session) {
    return { ok: false, status: 403, message: 'you can only view your own gallery stats' };
  }
  return { ok: true, userId: session };
}

function resolveGalleryWriteActor(req, named) {
  const session = verifiedUserId(req);
  if (!session) {
    return { ok: false, status: 401, message: 'sign in to use your gallery' };
  }
  const n = named == null ? '' : String(named).trim();
  if (n && n !== 'local' && n !== 'guest' && n !== session) {
    return { ok: false, status: 403, message: 'you can only act on your own gallery', userId: session };
  }
  return { ok: true, userId: session };
}

module.exports = { resolveGalleryView, resolveGalleryStatsUser, resolveGalleryWriteActor, verifiedUserId };
