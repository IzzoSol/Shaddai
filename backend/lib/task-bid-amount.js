'use strict';

/**
 * Task marketplace bid-amount law (G1 money/trust, 2026-11-27).
 *
 * Pure amount validation for the task marketplace: a task cost is
 * a non-negative, cents-exact number, and a bid states a positive,
 * cents-exact amount no greater than the posted cost. Completion
 * pays the accepted bid amount, so a stored bid whose amount is
 * not payable (legacy negative, zero, non-numeric, sub-cent, or
 * above-cost records) can neither be accepted nor paid. No I/O:
 * callers surface the returned status/message and record nothing
 * on refusal.
 */

// Exact cents for a finite number, or null when the value is not
// a number, not finite, or carries sub-cent precision.
function toCents(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const scaled = amount * 100;
  const cents = Math.round(scaled);
  if (Math.abs(scaled - cents) > 1e-9) return null;
  return cents;
}

function validateTaskCost(cost) {
  const cents = toCents(cost);
  if (cents === null || cents < 0) {
    return { ok: false, status: 400, message: 'cost must be a non-negative amount exact to cents' };
  }
  return { ok: true, amount: cents / 100 };
}

function validateBidAmount(bidAmount, taskCost) {
  const costCents = toCents(taskCost);
  if (costCents === null || costCents <= 0) {
    return { ok: false, status: 409, message: 'task has no payable cost' };
  }
  if (bidAmount === undefined || bidAmount === null) {
    return { ok: false, status: 400, message: 'bidAmount required' };
  }
  const cents = toCents(bidAmount);
  if (cents === null || cents <= 0) {
    return { ok: false, status: 400, message: 'bidAmount must be a positive amount exact to cents' };
  }
  if (cents > costCents) {
    return { ok: false, status: 400, message: 'bidAmount exceeds task cost' };
  }
  return { ok: true, amount: cents / 100 };
}

// Accept-time revalidation: any stored amount that is not payable
// refuses as a conflict, whatever shape the legacy record took.
function validateStoredBidAmount(bid, task) {
  const check = validateBidAmount(bid && bid.bidAmount, task && task.cost);
  if (!check.ok) {
    return { ok: false, status: 409, message: 'bid amount is not payable' };
  }
  return check;
}

// Completion pays the accepted bid: resolve its amount from the
// task's accepted bid, refusing before any money moves when the
// accepted bid is missing or its amount is not payable.
function resolvePayableAmount(task) {
  const bids = task && Array.isArray(task.bids) ? task.bids : [];
  const bid = bids.find((b) => b && b.bidId === task.acceptedBid);
  if (!bid) {
    return { ok: false, status: 409, message: 'accepted bid not found' };
  }
  const check = validateStoredBidAmount(bid, task);
  if (!check.ok) {
    return { ok: false, status: 409, message: 'accepted bid amount is not payable' };
  }
  return check;
}

module.exports = {
  validateTaskCost,
  validateBidAmount,
  validateStoredBidAmount,
  resolvePayableAmount,
};
