'use strict';

/**
 * Task marketplace bid-state law (G1 money/trust, 2026-11-27).
 *
 * The first bid moved a task from open to bidding, and the bid
 * route then refused every later bid because it accepted bids
 * only while the task was open. That made the marketplace a
 * one-bid surface: no competing agent could bid before the
 * creator accepted, even though accept already allowed bidding
 * tasks and completion pays the accepted bid.
 *
 * Law: bids are accepted only while a task is open or bidding
 * and no bid has been accepted. Executing, completing,
 * completed, canceled, disputed, and unknown states refuse with
 * a conflict and record nothing. One agent carries one live bid
 * per task: a second pending bid from the same agent refuses,
 * while a rejected bid does not block a fresh bid. Pure and
 * dependency-free: callers surface the returned status/message
 * and record nothing on refusal.
 */

function conflict(message) {
  return { ok: false, status: 409, message };
}

function resolveTaskBidState(task, agentId) {
  if (!task || typeof task !== 'object') {
    return conflict('Task cannot accept bids');
  }
  if (task.bids !== undefined && !Array.isArray(task.bids)) {
    return conflict('Task bids unavailable');
  }
  const bids = Array.isArray(task.bids) ? task.bids : [];
  if (task.acceptedBid || bids.some((b) => b && b.status === 'accepted')) {
    return conflict('Task already has an accepted bid');
  }
  if (task.status === 'completed') {
    return conflict('Task already completed; bids cannot be placed');
  }
  if (task.status === 'completing') {
    return conflict('Task payment in progress; bids cannot be placed');
  }
  if (task.status === 'executing') {
    return conflict('Task is executing, cannot bid');
  }
  if (task.status === 'canceled' || task.status === 'cancelled' || task.status === 'disputed') {
    return conflict(`Task is ${task.status}, cannot bid`);
  }
  if (task.status !== 'open' && task.status !== 'bidding') {
    return conflict(`Task is ${task.status}, cannot bid`);
  }
  if (agentId !== undefined && agentId !== null && agentId !== '') {
    const duplicate = bids.some((b) => b && b.agentId === agentId && b.status !== 'rejected');
    if (duplicate) {
      return conflict('Agent already has a pending bid on this task');
    }
  }
  return { ok: true, mode: task.status };
}

module.exports = { resolveTaskBidState };
