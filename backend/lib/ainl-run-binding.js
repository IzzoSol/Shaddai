'use strict';
/**
 * AINL run actor binding (G1(iii), 2026-11-26).
 *
 * POST /api/ainl/run executes a workflow through agent-engine.runSkill
 * (web search, finance summaries, summarization, code review, and any
 * future skill a workflow names). The route was mounted without
 * softAuth, so an anonymous caller could spend that execution surface
 * (pin-verified: anon POST reached runAINL with a 200).
 *
 * Running a workflow must act for the VERIFIED session identity only
 * (tokenVerified / isAuthenticated, set by softAuth from a verified
 * bearer — or, off-production only, softAuth's x-user-id dev path).
 * The 'local' sentinel, 'anon', and guest ids are never actors.
 * GET /api/ainl/list stays a public catalog read; only execution is
 * bound here. Pure and dependency-free so the pin test runs without
 * express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function resolveAinlRunActor(req) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to run an AINL workflow' };
  }
  return { ok: true, userId };
}

module.exports = { resolveAinlRunActor, verifiedUserId };
