'use strict';
/**
 * Arcade score binding (G1(iii), 2026-11-26).
 *
 * POST /api/arcade/result and /play recorded caller-asserted scores
 * for any council agent with no session binding and no rate limit:
 * anyone could forge a max score under any agent and flood the
 * 2000-record store, evicting real history. Scores carry no Sparks
 * or spend, so the guest tier stays — games remain guest-playable —
 * but entries now stamp ownerId from the VERIFIED session identity
 * (tokenVerified / isAuthenticated) at post time; the 'local'
 * sentinel and guest ids are never owners. ownerId never leaves
 * the server: reads expose only a `verified` label, so a forged
 * score can no longer pass as a signed-in player's. Mirrors the
 * leaderboard score binding semantics. Pure and dependency-free.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function stampArcadeScoreOwner(req) {
  return verifiedUserId(req) || null;
}

/** Entry as reads expose it: ownerId (a verified uid) never leaves the server. */
function publicArcadeScore(entry) {
  const e = entry || {};
  return { game: e.game, agent: e.agent, score: e.score, win: !!e.win, ts: e.ts, verified: !!e.ownerId };
}

module.exports = { stampArcadeScoreOwner, publicArcadeScore, verifiedUserId };
