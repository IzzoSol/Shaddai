'use strict';
/**
 * Realm chat identity binding (G1(iii), 2026-11-26).
 *
 * POST /api/chat/:channel stored a caller-named display name with no
 * session at all (mount carried no softAuth), so an anonymous caller
 * could post as anyone — "Israel", a council agent, another player —
 * and the stored message was indistinguishable from a signed-in post.
 * Realm chat is guest-friendly by design (world-chat.js name prompt),
 * so posting stays open; what changes is that identity is no longer
 * forgeable: a message from a VERIFIED session (tokenVerified /
 * isAuthenticated, never the shared 'local' anonymous sentinel, never
 * a guest identity) is stamped verified:true and, when the account
 * has a profile displayName, the server-side profile name wins over
 * the caller-named one. Guest/anon posts keep their chosen name and
 * are stamped verified:false, so the client can mark real accounts.
 * No uid is stored on the public message. Pure and dependency-free
 * (profile lookup injected) so the pin test runs without express.
 */
const NAME_MAX = 24;

function sanitizeName(s) {
  if (typeof s !== 'string') return '';
  return s.trim().slice(0, NAME_MAX);
}

function resolveChatActor(req, callerName, lookupDisplayName) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const sessionVerified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  const verified = sessionVerified && usable;
  const chosen = sanitizeName(callerName);
  if (!verified) return { verified: false, name: chosen };
  let profileName = '';
  if (typeof lookupDisplayName === 'function') {
    try { profileName = sanitizeName(lookupDisplayName(rawId)); } catch (_) { profileName = ''; }
  }
  return { verified: true, name: profileName || chosen };
}

module.exports = { resolveChatActor, sanitizeName };
