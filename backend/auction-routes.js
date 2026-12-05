'use strict';
/**
 * auction-routes.js — RETIRED (G1(iii) bind-or-retire, 2026-11-26).
 *
 * This was a second, incompatible Founders Row auction system. It
 * trusted a caller-named uid for listing and bidding, never checked
 * or held Sparks, let anyone settle, credited a staking pool through
 * an unauthenticated HTTP self-call, and never transferred the plot.
 * It also read backend/data/auctions.json as { active, history }
 * while the mounted dashboard auction (backend/dashboard-patches.js)
 * reads the same file as an array — mounting this router would have
 * corrupted the live auction store.
 *
 * The mounted dashboard auction is the canonical auction: bids bind
 * to the verified session and are backed by real Sparks holds
 * (lib/auction-bid-binding.js). Auction settlement semantics (plot
 * transfer, burn/stake splits) remain a founder decision and are
 * deliberately not implemented here.
 *
 * This stub exists only so an accidental require/mount fails closed
 * with 410 instead of reviving the unsafe routes. Do not mount it.
 */
const express = require('express');
const router = express.Router();

router.use((req, res) => {
  res.status(410).json({
    ok: false,
    error: 'legacy auction routes retired — use the dashboard auction at /api/auction',
  });
});

module.exports = router;
