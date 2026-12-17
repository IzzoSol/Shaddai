'use strict';
/**
 * Battle log binding (G1(iii), 2026-11-26).
 *
 * POST /api/battle/simulate recorded every anonymous match into
 * data/battle-results.json by default, and GET /leaderboard derives
 * skill/agent win rates from all logged matches — anyone could
 * flood the store and skew the data learner with no session.
 * Battles carry no Sparks or spend, so the simulation itself stays
 * guest-playable; only the persistent recording binds to the
 * VERIFIED session identity (tokenVerified / isAuthenticated).
 * The 'local' sentinel and guest ids never record. Mirrors the
 * arcade score binding semantics. Pure and dependency-free.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

/** Record only when the caller asked to log AND holds a verified session. */
function shouldRecordBattle(req, logFlag) {
  return logFlag !== false && !!verifiedUserId(req);
}

module.exports = { shouldRecordBattle, verifiedUserId };
