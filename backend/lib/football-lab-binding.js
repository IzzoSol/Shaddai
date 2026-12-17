'use strict';
/**
 * Football lab binding (G1(iii), 2026-11-26).
 *
 * POST /api/football/lab and /lab/compare mounted without softAuth:
 * every anonymous call ran up to 2,000 simulated matches (compare:
 * 2,000 per loadout) and appended a summary to the shared
 * 500-entry football-lab.json store behind GET /lab/recent — anyone
 * could burn server CPU and rotate real results out of the store
 * with no session. The lab itself stays guest-playable: anonymous,
 * 'local' and guest callers still get metrics, but their runs are
 * capped to a 200-match total budget and never persist. Only a
 * VERIFIED session (tokenVerified / isAuthenticated, usable
 * non-sentinel id) keeps the full 2,000-run cap and may persist.
 * Mirrors the battle-log binding law. Pure and dependency-free.
 */
const VERIFIED_LAB_RUNS_CAP = 2000;
const GUEST_LAB_RUNS_BUDGET = 200;

function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

/** Persist only when the caller did not opt out AND holds a verified session. */
function shouldPersistFootballLab(req, persistFlag) {
  return persistFlag !== false && !!verifiedUserId(req);
}

/**
 * Per-loadout run cap. Verified sessions keep 2,000 runs per
 * loadout; guests share a 200-match total budget across loadouts
 * (200 for /lab, 100 each for /lab/compare).
 */
function labRunsCapFor(req, loadouts) {
  const n = Math.max(1, (loadouts | 0) || 1);
  if (verifiedUserId(req)) return VERIFIED_LAB_RUNS_CAP;
  return Math.max(1, Math.floor(GUEST_LAB_RUNS_BUDGET / n));
}

module.exports = {
  shouldPersistFootballLab,
  labRunsCapFor,
  verifiedUserId,
  VERIFIED_LAB_RUNS_CAP,
  GUEST_LAB_RUNS_BUDGET,
};
