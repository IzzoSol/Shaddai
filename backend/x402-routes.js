// x402-routes.js — off-chain credit ledger for SHADDAI World (x402 pay-per-call).
//   Hiring an agent, entering a paid portal, or unlocking premium debits credits here.
//   Off-chain now (USDC on Solana/Base later). 5% marketplace fee → treasury.
//   GET  /api/x402/balance?user=        — current credit balance
//   GET  /api/x402/txns?user=           — recent transactions
//   POST /api/x402/charge {user,amount,reason,payee}  — debit (402 if insufficient)
//   POST /api/x402/grant  {user,amount} — top-up credits (demo / purchase callback)
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const json = express.json();
const { requireAdmin, softAuth } = require('./auth-guard');
const { resolveChargeActor } = require('./lib/x402-money-binding');
const X = require('./x402-security');   // Phase 0 #2: kill-switch / replay / budgets / PII-safe log
let sparksBridge = null; try { sparksBridge = require('./lib/economy-x402-bridge'); } catch (e) { /* bridge unavailable — additive only */ }

const LEDGER = path.join(__dirname, 'data', 'x402-ledger.json');
// Env-overridable ledger path so tests/tooling can use a scratch ledger.
const ledgerPath = () => process.env.X402_LEDGER_FILE || LEDGER;
// Demo credits for new ids: 100 in dev/tests, 0 in production unless X402_DEMO_CREDITS is set (no free money from nothing).
const START_CREDITS = Math.max(0, Math.floor(Number(process.env.X402_DEMO_CREDITS ?? (process.env.NODE_ENV === 'production' ? 0 : 100)) || 0));        // every new wallet starts with demo credits
const FEE_RATE = 0.05;            // 5% marketplace fee
const TREASURY = 'SHADDAI_TREASURY';

// In-memory cache + no-change write skip (BACKEND_PERF §7 item 5 — cache
// only, NO store-semantics change): read() serves the parsed ledger from
// memory (the chat-routes.js pattern) instead of a sync disk read per call.
// write() still persists every real mutation, but skips the disk write when
// the serialized ledger is byte-identical to the last persisted one — the
// /balance handler calls write() after every read (to persist first-visit
// account creation), which today rewrites the file even when nothing
// changed. File contents after any effective write are exactly as before.
// Off-switch: SHADDAI_X402_CACHE=0 restores read-from-disk + always-write.
// NOTE: lib/x402-ledger.js is a second, separate implementation of this
// file (used by x402-ledger-routes / zerox-paid) — the two-writer question
// is the G-4/G-5 decision, deliberately untouched here.
let _cache = null, _persisted = null;
const read = () => {
  if (_cache && process.env.SHADDAI_X402_CACHE !== '0') return _cache;
  try { _cache = JSON.parse(fs.readFileSync(ledgerPath(), 'utf8')); _persisted = JSON.stringify(_cache, null, 2); } catch (e) { if (!_cache) _cache = { balances: {}, txns: [] }; }
  return _cache;
};
const write = (d) => {
  _cache = d;
  const s = JSON.stringify(d, null, 2);
  if (process.env.SHADDAI_X402_CACHE !== '0' && s === _persisted) return; // unchanged — skip the rewrite
  try { fs.writeFileSync(ledgerPath(), s); _persisted = s; } catch (e) {}
};
const bal = (db, u) => {
  const id = String(u || '');
  // Never auto-fund the anonymous shared identity ('local'/empty read as 0).
  if (!id || id === 'local') return 0;
  return (id in db.balances ? db.balances[id] : (db.balances[id] = START_CREDITS));
};

// Credit units for the SAP fee-routing split: 1 SHAD-Credit = 100 units.
const CREDIT_UNIT_SCALE = 100;

/**
 * SAP fee-routing gate — the x402 marketplace fee is split 40/40/20 into the
 * SAP treasury ONLY when explicitly enabled. Default OFF: with the flag
 * unset the legacy behaviour is untouched and the treasury sees nothing.
 * Only the literal values '1' / 'true' (case-insensitive) turn it on.
 */


router.get('/api/x402/balance', (req, res) => {
  const user = String(req.query.user || 'guest');
  const db = read(); const balance = bal(db, user); write(db);
  res.json({ ok: true, user, balance, currency: 'SHAD-Credits' });
});

router.get('/api/x402/txns', (req, res) => {
  const user = String(req.query.user || 'guest'); const db = read();
  const txns = db.txns.filter(t => t.user === user || t.payee === user).slice(0, 30);
  res.json({ ok: true, user, txns });
});

// chargeCredits / grantCredits (2026-09-11): the actual ledger logic, factored
// out of the route handlers so an IN-PROCESS caller (e.g. hire-routes.js) can
// settle a charge directly instead of making an internal HTTP self-call to
// this same server. That self-call pattern silently lost the caller's real
// identity (no Authorization header is forwarded on a server-to-server
// fetch), so softAuth always saw an anonymous request and every such charge
// landed on the shared 'local' account regardless of who was actually
// paying -- correct now only because the caller passes an already-resolved,
// trusted `user` string straight into these functions, no HTTP hop involved.
async function chargeCredits({ user, amount, reason, payee, nonce }) {
  const amt = Number(amount);
  if (!(amt > 0)) return { status: 400, body: { error: 'amount must be a positive number' } };
  // ── Phase 0 #2 hardening ──
  if (X.isPaused()) return { status: 503, body: { error: 'x402 payments temporarily paused', gated: true } };
  if (nonce) { const rp = X.checkReplay('charge:' + user + ':' + nonce); if (!rp.ok) return { status: 409, body: { error: 'replay detected' } }; }
  const bud = X.checkDailyBudget(user, amt);
  if (!bud.ok) return { status: 402, body: { error: 'daily spend limit reached', x402: { limit: bud.limit, spent: bud.spent, remaining: bud.remaining, currency: 'SHAD-Credits' }, gated: true } };
  const db = read(); const balance = bal(db, user);
  if (balance < amt) {
    return { status: 402, body: { error: 'Insufficient SHAD-Credits.', x402: { required: amt, balance, currency: 'SHAD-Credits', topup: '/api/x402/grant' }, gated: true } };
  }
  const fee = Math.round(amt * FEE_RATE * 100) / 100;
  const net = Math.round((amt - fee) * 100) / 100;
  db.balances[user] = Math.round((balance - amt) * 100) / 100;
  if (payee) db.balances[payee] = Math.round((bal(db, payee) + net) * 100) / 100; // payee receives net
  db.balances[TREASURY] = Math.round((bal(db, TREASURY) + fee) * 100) / 100;       // treasury takes the fee
  const tx = { id: Date.now().toString(36), user, payee: payee || null, amount: amt, fee, net, reason: reason || 'agent call', at: Date.now() };
  db.txns.unshift(tx); db.txns = db.txns.slice(0, 1000); write(db);
  // SAP fee routing (flag-gated, additive): split the fee 40/40/20 into the
  // treasury as a SHAD-Credits allocation and mirror it in the credits
  // ledger. A malformed policy (or any routing failure) is swallowed — the
  // charge above already succeeded and must still be reported as such.
  let feeRouting;
  if (sapFeeRoutingEnabled(process.env)) {
    try {
      const { randomUUID } = require('crypto');
      feeRouting = await routeFeeToSapTreasury({ fee, allocationId: `x402_fee:${randomUUID()}` });
      if (feeRouting) {
        if (!Array.isArray(db.feeAllocations)) db.feeAllocations = [];
        db.feeAllocations.unshift({
          ...feeRouting,
          allocationCreditUnits: { ...feeRouting.allocation },
          txId: tx.id,
          user,
          payee: payee || null,
          at: tx.at,
        });
        write(db);
      }
    } catch (e) { feeRouting = undefined; /* additive only — never break the charge */ }
  }
  X.recordSpend(user, amt);   // count against the daily budget
  // Phase 2: ADDITIVELY settle into the canonical Sparks economy. Off by default
  // (X402_SPARKS_BRIDGE). A failure here is logged and non-fatal — the legacy
  // SHAD-Credits charge above already succeeded and must still be reported.
  let settledInSparks = false;
  if (sparksBridge) {
    try {
      const bridgeResult = await sparksBridge.settleCharge({ user, payee, amount: amt, reason: reason || 'agent call', nonce });
      settledInSparks = !!(bridgeResult && bridgeResult.settledInSparks);
    } catch (e) { /* additive — ignore */ }
  }
  // Phase 2 premium routing: report Sparks balance & insufficiency non-fatally.
  // This is purely informational — the SHAD-Credits charge above already succeeded.
  let sparkBalance = null;
  let sparksInsufficient = false;
  if (sparksBridge && sparksBridge.enabled()) {
    try {
      const eco = require('./economy-service');
      const b = await eco.getDefault().getBalance(user);
      sparkBalance = b != null ? b : null;
      sparksInsufficient = b != null && b < amt;
    } catch (e) { /* non-fatal — never break the charge */ }
  }
  const body = { ok: true, charged: amt, fee, net, balance: db.balances[user], tx, settledInSparks, sparkBalance, sparksInsufficient };
  if (feeRouting) body.feeRouting = feeRouting;
  return { status: 200, body };
}

function grantCredits({ user, amount, reason }) {
  const amt = Number(amount);
  if (!(amt > 0)) return { status: 400, body: { error: 'amount must be a positive number' } };
  const db = read(); db.balances[user] = Math.round((bal(db, user) + amt) * 100) / 100;
  db.txns.unshift({ id: Date.now().toString(36), user, amount: amt, reason: reason || 'top-up', at: Date.now() }); write(db);
  return { status: 200, body: { ok: true, user, balance: db.balances[user], granted: amt } };
}

// refundCredits (2026-11-23, hire charge-on-failure fix; transplanted
// 2026-11-27 with hire settlement durability): the exact inverse of
// chargeCredits — buyer +amount, payee -net, TREASURY -fee, with the same
// rounding — recorded on the ledger as a reversal (refund: true). This is
// NOT grantCredits: a grant MINTS new credits and leaves the
// operative/treasury shares of the original charge in place, so the books
// would not balance. Deliberately NOT gated on the payments pause or the
// daily budget: those exist to stop NEW charges draining users, and
// blocking a refund would trap a customer's money behind the very failure
// the refund exists to repair.
function refundCredits({ user, amount, reason, payee }) {
  const amt = Number(amount);
  if (!(amt > 0)) return { status: 400, body: { error: 'amount must be a positive number' } };
  const fee = Math.round(amt * FEE_RATE * 100) / 100;
  const net = Math.round((amt - fee) * 100) / 100;
  const db = read();
  db.balances[user] = Math.round((bal(db, user) + amt) * 100) / 100;
  if (payee) db.balances[payee] = Math.round((bal(db, payee) - net) * 100) / 100;
  db.balances[TREASURY] = Math.round((bal(db, TREASURY) - fee) * 100) / 100;
  const tx = { id: Date.now().toString(36), user, payee: payee || null, amount: amt, fee, net, reason: reason || 'refund', refund: true, at: Date.now() };
  db.txns.unshift(tx); db.txns = db.txns.slice(0, 1000); write(db);
  return { status: 200, body: { ok: true, refunded: amt, fee, net, balance: db.balances[user], tx } };
}

router.post('/api/x402/charge', softAuth, json, async (req, res) => {
  // Money-write binding (2026-11-26 democlean; transplanted 2026-11-27): the
  // payer is the VERIFIED session only — anon/guest sessions (auto-funded
  // demo credits) are 401 before any ledger work, and a body.user naming
  // someone else is 403, never a fallback. Trusted in-process callers use
  // chargeCredits directly.
  const actor = resolveChargeActor(req, req.body && req.body.user);
  if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
  const user = actor.userId;
  const { amount, reason, payee, nonce } = req.body || {};
  const result = await chargeCredits({ user, amount, reason, payee, nonce });
  if (result.status === 200) {
    // Phase 0 #3: a successful paid call builds the caller's DID reputation.
    try { if (req.did) require('./services/reputation-service').recordAttestation(req.did, 'x402_success', 'success', { endpoint: '/api/x402/charge', amount: Number(amount), counterpartyDid: payee || null }); } catch (e) {}
  }
  res.status(result.status).json(result.body);
});

// Phase 0 #2: admin kill-switch for x402 (pause/resume all charges).
router.post('/api/x402/pause', requireAdmin, json, (req, res) => {
  const paused = X.setPaused(!!(req.body && req.body.paused));
  res.json({ ok: true, paused });
});

router.post('/api/x402/grant', requireAdmin, json, (req, res) => {
  const { user = 'guest', amount } = req.body || {};
  const result = grantCredits({ user, amount });
  res.status(result.status).json(result.body);
});

// Exposed as properties on the router (not a separate module.exports shape)
// so `require('./x402-routes')` keeps working exactly as before when mounted
// as Express middleware, while also letting an in-process caller like
// hire-routes.js settle a charge directly -- see the comment above
// chargeCredits for why that matters.
router.chargeCredits = chargeCredits;
router.grantCredits = grantCredits;
router.refundCredits = refundCredits;
router.sapFeeRoutingEnabled = sapFeeRoutingEnabled;
router.routeFeeToSapTreasury = routeFeeToSapTreasury;

module.exports = router;
