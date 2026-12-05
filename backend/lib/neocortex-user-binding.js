'use strict';

// Neocortex memory is per agent/user pair and can contain conversation
// content. The HTTP surface must therefore bind the user leg to the verified
// session, never to a caller-named ?user=/body.user value.

const SENTINELS = new Set(['local', 'anon', 'anonymous', 'guest']);

function isGuestId(id) {
  return SENTINELS.has(id) || id.startsWith('guest:') || id.startsWith('guest-');
}

function sessionUserId(req) {
  const raw = req && (req.userId || (req.user && req.user.id));
  const id = String(raw || '').trim();
  const verified = !!(req && (req.tokenVerified === true || req.isAuthenticated === true));
  if (!verified || !id || id.length > 128 || isGuestId(id)) return '';
  return id;
}

function resolveNeocortexUser(req, provided) {
  const userId = sessionUserId(req);
  if (!userId) return { ok: false, status: 401, error: 'authentication required' };
  const named = provided == null ? '' : String(provided).trim();
  if (named && named !== userId) {
    return { ok: false, status: 403, error: 'user does not match session' };
  }
  return { ok: true, userId };
}

module.exports = { resolveNeocortexUser, sessionUserId };
