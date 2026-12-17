'use strict';
/**
 * Preview LLM binding (G1(iii), 2026-11-26).
 *
 * POST /api/coin-launch/preview and /api/thread-pack/preview are
 * no-signup funnels, but each preview fired 2 server-side callLLM
 * calls (cloud providers win when keyed; local Ollama is last), so
 * anonymous callers burned the server's provider credits/quota at
 * up to the global /api rate. The preview itself stays no-signup:
 * anonymous, 'local' and guest callers get the template engine
 * (receipt source 'template'), and only a VERIFIED session
 * (tokenVerified / isAuthenticated, usable non-sentinel id) may
 * spend server LLM calls. Mirrors the battle-log binding law.
 * Pure and dependency-free.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

/** Server LLM spend on a public preview requires a verified session. */
function llmAllowedForPreview(req) {
  return !!verifiedUserId(req);
}

module.exports = { llmAllowedForPreview, verifiedUserId };
