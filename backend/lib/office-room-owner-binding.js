'use strict';
/**
 * Office / agent-room / world-save identity binding (G1(iii), 2026-11-26).
 *
 * Office claim/update/lot-switch, agent-room edits, and cloud world
 * saves all persist state under an account id. That account must be
 * the VERIFIED session identity (tokenVerified / isAuthenticated) —
 * never the shared 'local' anonymous sentinel softAuth leaves behind,
 * never a guest identity, and never a caller-named owner. The routes
 * previously checked only `if (!req.userId)`, which softAuth's 'local'
 * sentinel always passes, so anonymous callers claimed/edited the
 * shared 'local' office and edited ownerless/'local' agent rooms.
 *
 * Legacy operative records with no owner, or a sentinel/guest owner,
 * fail closed (403): they have no verified owner who could authorize
 * an edit. Pure and dependency-free so the pin test runs without
 * express or the stores.
 */
function usableOwnerId(rawId) {
  const id = rawId == null ? '' : String(rawId).trim();
  if (!id || id === 'local' || id === 'anon' || id === 'guest') return '';
  if (id.startsWith('guest:') || id.startsWith('guest-')) return '';
  return id;
}

function resolveOfficeRoomActor(req, named) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const userId = usableOwnerId(rawId);
  if (!verified || !userId) {
    return { ok: false, status: 401, message: 'sign in first' };
  }
  const n = named == null ? '' : String(named).trim();
  if (n && n !== userId) {
    return { ok: false, status: 403, message: 'you can only act for your own account' };
  }
  return { ok: true, userId };
}

function resolveRoomEditActor(req, operative) {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return actor;
  const owner = usableOwnerId(operative && operative.owner);
  if (!owner) {
    return { ok: false, status: 403, message: 'not your agent' };
  }
  if (owner !== actor.userId) {
    return { ok: false, status: 403, message: 'not your agent' };
  }
  return actor;
}

function resolveWorldSaveActor(req) {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return actor;
  // Same path-safe shape the save routes always used: the uid becomes a
  // filename under data/world-saves/, so strip anything outside
  // [A-Za-z0-9_@.-] and cap the length. Dots alone cannot climb a
  // directory, and '/' never survives the strip.
  const uid = actor.userId.replace(/[^a-zA-Z0-9_@.\-]/g, '').trim();
  if (!uid || uid.length > 120) {
    return { ok: false, status: 401, message: 'sign in to sync saves' };
  }
  return { ok: true, userId: actor.userId, uid };
}

module.exports = { resolveOfficeRoomActor, resolveRoomEditActor, resolveWorldSaveActor, usableOwnerId };
