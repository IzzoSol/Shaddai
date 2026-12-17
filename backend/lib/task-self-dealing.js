'use strict';

/**
 * Task marketplace self-dealing law (G1 money/trust,
 * 2026-11-27).
 *
 * Nothing stopped a task's creator from bidding on their own
 * task with their own agent, accepting their own bid,
 * executing it, and completing it: the completion charged the
 * creator and credited their own agent's earnings, fabricating
 * a paid completion and an earnings record no second party
 * ever stood behind.
 *
 * Law: the creator cannot bid on their own task. A stored
 * self-bid (recorded before this law) cannot be accepted, and
 * a self-accepted task cannot execute or be paid — the
 * refusal lands before any escrow note, result, claim, or
 * charge. Pure and dependency-free: callers surface the
 * returned status/message and record nothing on refusal.
 */

function conflict(message) {
  return { ok: false, status: 409, message };
}

function resolveTaskBidderEligibility(task, userId) {
  if (!task || typeof task !== 'object') {
    return conflict('Task cannot accept bids');
  }
  if (typeof userId !== 'string' || userId.length === 0) {
    return conflict('Task cannot accept bids');
  }
  if (task.createdBy === userId) {
    return conflict('Task creator cannot bid on their own task');
  }
  return { ok: true };
}

// With a bidId, judges that stored bid (accept time); without
// one, judges the task's accepted bid (execute/complete time).
// A task with no judged bid has nothing self-dealt to refuse.
function resolveTaskSelfDealing(task, bidId) {
  if (!task || typeof task !== 'object') {
    return conflict('Task cannot proceed');
  }
  const judgedId = bidId || task.acceptedBid;
  if (!judgedId) return { ok: true };
  const bids = Array.isArray(task.bids) ? task.bids : [];
  const bid = bids.find((b) => b && b.bidId === judgedId);
  if (!bid) return { ok: true };
  if (bid.bidderId && bid.bidderId === task.createdBy) {
    return conflict('Task creator cannot accept or be paid for their own bid');
  }
  return { ok: true };
}

module.exports = { resolveTaskBidderEligibility, resolveTaskSelfDealing };
