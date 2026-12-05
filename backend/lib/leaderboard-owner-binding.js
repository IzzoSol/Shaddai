'use strict';
/**
 * Leaderboard score owner binding (G1(iii), 2026-11-26).
 *
 * POST /api/leaderboard/:game wrote caller-named entries with no
 * session binding and no rate limit: anyone could forge a top
 * score under any display name and flood a board's 100 slots.
 * Scores carry no Sparks or spend (the Sparks-bearing surface,
 * /api/games/score, already binds server-side), so the guest tier
 * stays — games remain guest-playable — but entries now stamp
 * ownerId from the VERIFIED session identity (tokenVerified /
 * isAuthenticated) at post time; the 'local' sentinel and guest
 * ids are never owners. ownerId never leaves the server: reads
 * expose only a `verified` label, so a forged name can no longer
 * pass as a signed-in player's score. Pure and dependency-free
 * so the pin test runs without express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function stampScoreOwner(req) {
  return verifiedUserId(req) || null;
}

/** Entry as reads expose it: ownerId (a verified uid) never leaves the server. */
function publicEntry(entry) {
  const e = entry || {};
  return { name: e.name, score: e.score, at: e.at, verified: !!e.ownerId };
}

module.exports = { stampScoreOwner, publicEntry, verifiedUserId };
