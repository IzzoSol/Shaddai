'use strict';
/**
 * Hire buyer + poll-owner binding (G1(iii), 2026-11-26).
 *
 * POST /api/hire/:agent charges a deposit and starts paid agent
 * work. It carried softAuth but resolved the buyer as
 * req.userId || body.user: softAuth leaves anonymous callers as
 * 'local' (balance 0, so anon stalled at 402), but a guest session
 * (guest:<uuid>) auto-funds 100 demo credits in the x402 ledger,
 * so guests could spend minted credits and run server-key agent
 * work — repeatable with fresh guest sessions. The poll route
 * carried no auth at all: anyone holding a task id could read
 * the job's result and trigger its settlement/refund.
 *
 * Hiring must act for the VERIFIED session identity only
 * (tokenVerified / isAuthenticated); 'local', 'anon', and guest
 * ids are never buyers. A body.user naming someone else is a
 * mismatch (403), never a fallback. Polling is owner-only: the
 * task's stashed hireUser must equal the verified session, and
 * everyone else gets the uniform task-not-found 404 so the poll
 * is neither a result leak nor an existence oracle. Pure and
 * dependency-light so the pin test runs without express.
 */
const { verifiedUserId } = require('./media-actor-binding');

function isHireBuyerId(userId) {
  const rawId = String(userId == null ? '' : userId).trim();
  return !!rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
}

function resolveHireBuyer(req, namedUser) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to hire an agent' };
  }
  const named = String(namedUser == null ? '' : namedUser).trim();
  if (named && named !== userId) {
    return { ok: false, status: 403, message: 'hire buyer does not match the signed-in session' };
  }
  return { ok: true, userId };
}

function canPollHireTask(req, task) {
  const userId = verifiedUserId(req);
  if (!userId || !task) return false;
  const owner = task.options && task.options.hireUser ? String(task.options.hireUser).trim() : '';
  return !!owner && isHireBuyerId(owner) && owner === userId;
}

module.exports = { resolveHireBuyer, isHireBuyerId, canPollHireTask };
