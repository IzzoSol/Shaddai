// P0 dashboard-patch router — wires the 5 endpoints the UI calls but were never implemented.
// Auction (plot auctions), pricing (hire cost catalog), city/boost, news/analyze.
// JSON-backed stores in backend/data/ to survive restarts (mirrors museum-routes pattern).
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { softAuth } = require('./auth-guard');
const { resolveAuctionBidder, planBidHold, planPersistRollback, publicAuction } = require('./lib/auction-bid-binding');
const auctionStore = require('./lib/auction-store');
const boostStore = require('./lib/boost-store');
const { verifiedUserId } = require('./lib/media-actor-binding');
const { getDefault: getEconomy, InsufficientFundsError } = require('./economy-service');

const router = express.Router();
const DATA_DIR = path.join(__dirname, 'data');
// SHADDAI_AUCTIONS_FILE lets tests run against a throwaway store
// instead of backend/data/auctions.json. Never set it in prod.
const AUCTION_FILE = process.env.SHADDAI_AUCTIONS_FILE || path.join(DATA_DIR, 'auctions.json');
// SHADDAI_BOOST_FILE lets tests run against a throwaway store
// instead of backend/data/city-boosts.json. Never set it in prod.
const BOOST_FILE = process.env.SHADDAI_BOOST_FILE || path.join(DATA_DIR, 'city-boosts.json');

function readJSON(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { /* ignore */ }
  return fallback;
}
function writeJSON(file, data) {
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (e) { /* ignore */ }
}

// \u2500\u2500 Plot Auctions \u2500\u2500
// A few listing slots on "Founders Row"; new-relic style seeded + user-posted.
// Holds persist through lib/auction-store: a corrupt store fails
// closed (503, no money moves) instead of reseeding over recorded
// holds, writes are atomic, and bids on a slot serialize so two
// debits can never race one persisted hold. Settlement (plot
// transfer, burn/stake splits) remains a founder decision.
function seedAuctions() {
  return [
    { slot: 0, startPrice: 100, endsAt: Date.now() + 6 * 3600e3, highBid: 0, highBidder: null },
    { slot: 1, startPrice: 120, endsAt: Date.now() + 9 * 3600e3, highBid: 0, highBidder: null },
    { slot: 2, startPrice: 90,  endsAt: Date.now() + 24 * 3600e3, highBid: 0, highBidder: null },
  ];
}
function loadAuctions() {
  return auctionStore.loadAuctions(AUCTION_FILE, seedAuctions);
}

router.get('/auction', (req, res) => {
  const loaded = loadAuctions();
  if (!loaded.ok) return res.status(503).json({ ok: false, error: 'auction store unavailable' });
  res.json({ ok: true, auctions: loaded.auctions.map(publicAuction) });
});

router.post('/auction/bid', softAuth, express.json(), async (req, res) => {
  const slotNum = Number((req.body || {}).slot);
  return auctionStore.runExclusive('auction:' + slotNum, async () => {
  try {
    const { slot, amount } = req.body || {};
    // SECURITY: the bidder is the VERIFIED session identity only
    // (auction-bid-binding). softAuth leaves anonymous callers as
    // the shared 'local' sentinel and the old `|| body.uid`
    // fallback trusted a caller-named id \u2014 either let anyone place
    // a winning bid attributed to someone else, with no Sparks
    // ever checked or held.
    const bidder = resolveAuctionBidder(req);
    if (!bidder.ok) return res.status(bidder.status).json({ ok: false, error: bidder.message });
    const uid = bidder.userId;
    const loaded = loadAuctions();
    if (!loaded.ok) return res.status(503).json({ ok: false, error: 'auction store unavailable' });
    const auctions = loaded.auctions;
    const a = auctions.find(x => x.slot === Number(slot));
    if (!a) return res.json({ ok: false, error: 'No such plot' });
    if (Date.now() > a.endsAt) return res.json({ ok: false, error: 'Auction ended' });
    const min = Math.max((a.highBid || 0) + 1, a.startPrice || 1);
    if (!Number.isFinite(amount) || amount < min) return res.json({ ok: false, error: 'Bid must be at least ' + min + ' Sparks' });
    const amt = Math.floor(amount);
    const prevHighBid = a.highBid || 0;
    // Back the bid with a real Sparks hold before it can win: debit
    // the new high bid (only the difference on a self-raise), then
    // refund the previous holder. The ledger rejects insufficient
    // balance atomically, so an unbacked bid never persists.
    const plan = planBidHold(uid, amt, a);
    const economy = getEconomy();
    const holdKey = `auction-hold:${a.slot}:${uid}:${amt}:${a.highBid || 0}`;
    if (plan.debit > 0) {
      try {
        await economy.spendSparks(uid, plan.debit, 'auction_bid_hold', holdKey, { refId: 'auction:' + a.slot });
      } catch (e) {
        if (e instanceof InsufficientFundsError) {
          return res.status(402).json({ ok: false, error: 'Insufficient Sparks balance for this bid' });
        }
        throw e;
      }
    }
    if (plan.refund) {
      try {
        await economy.grantSparks(plan.refund.userId, plan.refund.amount, 'auction_bid_refund',
          `auction-refund:${a.slot}:${plan.refund.userId}:${plan.refund.amount}:${amt}`, { refId: 'auction:' + a.slot });
      } catch (e) {
        // Refund failed after the debit: roll the new hold back so
        // no bidder is charged for a bid that did not land.
        if (plan.debit > 0) {
          try {
            await economy.grantSparks(uid, plan.debit, 'auction_bid_rollback',
              `auction-rollback:${a.slot}:${uid}:${amt}:${a.highBid || 0}`, { refId: 'auction:' + a.slot });
          } catch (_) { /* best effort; surfaced below */ }
        }
        throw e;
      }
    }
    a.highBid = amt;
    a.highBidder = uid;
    a.hold = { userId: uid, amount: amt, key: holdKey };
    a.endsAt = Math.min(a.endsAt + 30 * 60e3, Date.now() + 48 * 3600e3); // soft anti-snipe
    if (!auctionStore.persistAuctions(AUCTION_FILE, auctions) && !auctionStore.persistAuctions(AUCTION_FILE, auctions)) {
      // Money moved but the record did not persist: compensate so
      // the ledger matches the persisted record again. A failed
      // re-hold means the previous holder already spent the refund;
      // surface it for operator reconciliation, never silently.
      let reconciled = true;
      for (const op of planPersistRollback(a.slot, uid, amt, prevHighBid, plan)) {
        try {
          if (op.kind === 'grant') await economy.grantSparks(op.userId, op.amount, op.reason, op.key, { refId: 'auction:' + a.slot });
          else await economy.spendSparks(op.userId, op.amount, op.reason, op.key, { refId: 'auction:' + a.slot });
        } catch (e) {
          reconciled = false;
          console.error('auction persist rollback failed', op.key, e.message);
        }
      }
      return res.status(503).json({ ok: false, error: reconciled ? 'bid could not be recorded; holds restored' : 'bid could not be recorded; slot needs reconciliation' });
    }
    res.json({ ok: true, slot: a.slot, highBid: a.highBid, held: amt });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
  });
});

// ── Hire pricing catalog ──
// Keyed by agent id → { priceUsd } so x402LoadPricing maps into X402_PRICE.
const PRICING = {
  quill:    { priceUsd: 0.25 },
  oracle:   { priceUsd: 0.40 },
  nexus:    { priceUsd: 0.55 },
  zerox:    { priceUsd: 0.45 },
  turtle:   { priceUsd: 0.35 },
  pikadon:  { priceUsd: 0.50 },
  shaddai:  { priceUsd: 0.65 },
  general:  { priceUsd: 0.30 },
  mock:     { priceUsd: 0.05 },
  grok:     { priceUsd: 0.60 },
};
router.get('/pricing', (req, res) => {
  res.json(PRICING);
});

// ── City boost ──
router.post('/city/boost', softAuth, express.json(), (req, res) => {
  try {
    // SECURITY: identity comes from the verified session (req.userId, set by
    // softAuth), never a raw x-user-id header or body field — either was
    // spoofable and let anyone record a boost as any other user.
    if (!req.userId) return res.status(401).json({ ok: false, error: 'authentication required' });
    const uid = String(req.userId);
    const amount = Math.max(0, Number((req.body && req.body.amount) || 0));
    // Persist honesty (lib/boost-store): a corrupt store fails
    // closed (503, nothing recorded) instead of reseeding over
    // recorded counts, and a failed write 503s instead of claiming
    // the boost recorded behind a swallowed error.
    const loaded = boostStore.loadBoosts(BOOST_FILE);
    if (!loaded.ok) return res.status(503).json({ ok: false, error: 'boost store unavailable' });
    const boosts = loaded.boosts;
    boosts[uid] = { amount, at: Date.now(), count: (boosts[uid] ? boosts[uid].count : 0) + 1 };
    if (!boostStore.persistBoosts(BOOST_FILE, boosts)) {
      return res.status(503).json({ ok: false, error: 'boost store unavailable' });
    }
    res.json({ ok: true, amount, at: boosts[uid].at, count: boosts[uid].count });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── News sentiment analyze ──
router.post('/news/analyze', express.json(), (req, res) => {
  try {
    const items = Array.isArray(req.body && req.body.items) ? req.body.items : [];
    const limit = Number((req.body && req.body.limit) || 20);
    const sample = items.slice(0, limit);
    // Deterministic pseudo-sentiment over headline text (no external model needed).
    const pos = ['bull','gain','surge','rally','beat','up','growth','record','win','jump','rise'];
    const neg = ['crash','drop','loss','fear','sell','down','plunge','dip','risk','fall','ban'];
    let score = 0, bullish = 0, bearish = 0, neutral = 0;
    (sample.length ? sample : [{ title: 'market steady', score: 0 }]).forEach(it => {
      const t = String(it.title || it.headline || '').toLowerCase();
      let s = 0;
      pos.forEach(w => { if (t.includes(w)) s += 1; });
      neg.forEach(w => { if (t.includes(w)) s -= 1; });
      score += s;
      if (s > 0) bullish++; else if (s < 0) bearish++; else neutral++;
    });
    const overall = score > 0 ? 'bullish' : score < 0 ? 'bearish' : 'neutral';
    res.json({
      ok: true,
      overallSentiment: overall,
      score,
      bullishCount: bullish,
      bearishCount: bearish,
      neutralCount: neutral,
      summary: `Sentiment over ${sample.length} headlines: ${overall} (net score ${score}).`,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
