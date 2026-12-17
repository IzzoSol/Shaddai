'use strict';

/**
 * Task marketplace accept-state law (G1 money/trust, 2026-11-27).
 *
 * Accept previously had no state or idempotency guard: the creator
 * could accept the same bid repeatedly (duplicate escrow ledger
 * notes), accept a different bid after one was already accepted
 * (overwriting the accepted agent), or accept again after
 * completion — resurrecting a completed task to executing so it
 * could be executed and charged a second time.
 *
 * Law: a new acceptance is allowed only before any bid is accepted
 * (open/bidding). Once a bid is accepted, only that same bid may be
 * re-presented: with its escrow already recorded it is an
 * idempotent no-op, and with the escrow note missing (the ledger
 * failed after the acceptance was recorded) it retries the escrow
 * note only. Completed, completing, canceled, disputed, and other
 * non-accepting states refuse with a conflict and record nothing.
 * Pure and dependency-free: callers surface the returned
 * status/message and move no money on refusal.
 */

function conflict(message) {
  return { ok: false, status: 409, message };
}

function resolveTaskAcceptState(task, bidId) {
  if (!task || typeof task !== 'object') {
    return conflict('Task cannot accept bids');
  }
  if (task.status === 'completed') {
    return conflict('Task already completed; bids cannot be accepted');
  }
  if (task.status === 'completing') {
    return conflict('Task payment in progress; bids cannot be accepted');
  }
  if (task.status === 'canceled' || task.status === 'cancelled' || task.status === 'disputed') {
    return conflict(`Task is ${task.status}, cannot accept bids`);
  }
  if (task.acceptedBid) {
    if (task.acceptedBid !== bidId) {
      return conflict('Task already has an accepted bid');
    }
    if (task.escrowRecorded === true) {
      return { ok: true, mode: 'already-accepted' };
    }
    return { ok: true, mode: 'retry-escrow' };
  }
  if (task.status === 'open' || task.status === 'bidding') {
    return { ok: true, mode: 'accept' };
  }
  return conflict(`Task is ${task.status}, cannot accept bids`);
}

module.exports = { resolveTaskAcceptState };
