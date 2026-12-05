'use strict';
/**
 * Gridiron save owner binding (G1(iii), 2026-11-26).
 *
 * POST /api/gridiron/save, GET /load/:id and POST /export-to-pro were
 * mounted without softAuth and trusted a caller-named character id:
 * anyone could overwrite or read anyone's persistent character save,
 * and an id containing ../ escaped the saves directory (pin-verified:
 * anon overwrite 200, foreign load 200, traversal read 200, anon
 * export 200).
 *
 * Saves now bind to the VERIFIED session identity only (tokenVerified /
 * isAuthenticated, set by softAuth). The 'local' sentinel, 'anon', and
 * guest ids are never actors; guests keep playing via the page's
 * localStorage fallback. Character ids are restricted to a safe charset
 * so a save path can never leave the saves directory. A save already
 * owned by someone else — or a legacy ownerless save — fails closed.
 * GET /difficulty/:city stays a public static read. Pure and
 * dependency-free so the pin test runs without express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function resolveGridironActor(req) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to save your character' };
  }
  return { ok: true, userId };
}

const CHARACTER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function sanitizeCharacterId(raw) {
  const id = raw == null ? '' : String(raw).trim();
  return CHARACTER_ID_RE.test(id) ? id : '';
}

/**
 * Decide a save/export write. `existing` is the parsed stored record or
 * null. Returns the record to persist (owner stamped from the session,
 * caller-named owner fields never trusted) or a refusal.
 */
function planGridironSave(actor, character, existing) {
  const namedOwner = character && (character.ownerId || character.owner);
  if (namedOwner && String(namedOwner) !== actor.userId) {
    return { ok: false, status: 403, message: 'character belongs to another player' };
  }
  if (existing) {
    if (!existing.ownerId || String(existing.ownerId) !== actor.userId) {
      return { ok: false, status: 403, message: 'character belongs to another player' };
    }
  }
  const record = Object.assign({}, character, { ownerId: actor.userId });
  delete record.owner;
  return { ok: true, record };
}

/** Owner-only load: foreign or legacy ownerless saves read as missing. */
function planGridironLoad(actor, existing) {
  if (!existing || !existing.ownerId || String(existing.ownerId) !== actor.userId) {
    return { ok: false, status: 404, message: 'Character not found' };
  }
  const character = Object.assign({}, existing);
  delete character.ownerId;
  return { ok: true, character };
}

module.exports = {
  resolveGridironActor,
  verifiedUserId,
  sanitizeCharacterId,
  planGridironSave,
  planGridironLoad,
};
