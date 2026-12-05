'use strict';
/**
 * Auction bid binding + hold plan (G1(iii), 2026-11-26).
 *
 * POST /api/auction/bid (dashboard-patches) carried softAuth but
 * read the bidder as `req.userId || body.uid` — softAuth leaves
 * anonymous callers as the shared 'local' sentinel, so any
 * anonymous caller placed winning bids as 'local', and no Sparks
 * were ever checked, held, or debited: the highest number won a
 * Founders Row plot for free. A bid must act for the VERIFIED
 * session identity only ('local' sentinel and guest ids are never
 * bidders, anonymous -> 401), and a winning bid must be backed by
 * a real Sparks hold: debit the new high bid, refund the previous
 * holder's hold when outbid, and debit only the difference when a
 * bidder raises their own bid. Legacy high bids recorded before
 * holds existed carry no hold, so outbidding one refunds nothing —
 * refunding an unbacked bid would mint Sparks from nothing.
 * Pure and dependency-free so the pin test runs without express.
 */
const { verifiedUserId } = require('./media-actor-binding');
const { isSentinelOwner } = require('./operatives-actor-binding');

function resolveAuctionBidder(req) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to bid' };
  }
  return { ok: true, userId };
}

// The backed hold on an auction record, or null. A hold counts only
// when it names a real (non-sentinel) user and a positive amount.
function activeHold(auction) {
  const hold = auction && auction.hold;
  if (!hold || typeof hold !== 'object') return null;
  const userId = String(hold.userId == null ? '' : hold.userId).trim();
  const amount = Math.floor(Number(hold.amount));
  if (!userId || isSentinelOwner(userId) || !Number.isFinite(amount) || amount <= 0) return null;
  return { userId, amount };
}

// Plan the Sparks movement for a new winning bid of `amount` by
// `bidderId` on `auction`. Returns { debit, refund } where refund
// is { userId, amount } or null. The caller executes debit first
// (the ledger rejects insufficient balance atomically), then the
// refund, then persists hold = { userId: bidderId, amount }.
function planBidHold(bidderId, amount, auction) {
  const amt = Math.floor(Number(amount));
  const prev = activeHold(auction);
  if (!prev) return { debit: amt, refund: null };
  if (prev.userId === bidderId) {
    return { debit: Math.max(0, amt - prev.amount), refund: null };
  }
  return { debit: amt, refund: { userId: prev.userId, amount: prev.amount } };
}

// Ledger compensation when the bid's money moved (debit + previous
// refund) but the auction record could not be persisted: grant the
// new bidder's debit back and re-hold the previous holder, so the
// ledger again matches the persisted record. Keys are deterministic
// and distinct from the forward keys, so a retried compensation is
// idempotent. The caller executes ops in order; a failed re-hold
// spend means the previous holder already spent the refund and the
// slot needs operator reconciliation (surfaced, never silent).
function planPersistRollback(slot, bidderId, amount, prevHighBid, plan) {
  const amt = Math.floor(Number(amount));
  const ops = [];
  if (plan && plan.debit > 0) {
    ops.push({
      kind: 'grant', userId: bidderId, amount: plan.debit,
      reason: 'auction_bid_rollback',
      key: `auction-rollback:${slot}:${bidderId}:${amt}:${prevHighBid || 0}`,
    });
  }
  if (plan && plan.refund) {
    ops.push({
      kind: 'spend', userId: plan.refund.userId, amount: plan.refund.amount,
      reason: 'auction_bid_rehold',
      key: `auction-rehold:${slot}:${plan.refund.userId}:${plan.refund.amount}:${amt}`,
    });
  }
  return ops;
}

// Public view: the auction panel needs slot/prices/high bid/leader,
// never the hold's ledger details.
function publicAuction(auction) {
  if (!auction || typeof auction !== 'object') return auction;
  const view = { ...auction };
  delete view.hold;
  return view;
}

module.exports = { resolveAuctionBidder, planBidHold, planPersistRollback, activeHold, publicAuction };
