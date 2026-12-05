// backend/paybox-routes.js — customer-facing Paybox endpoints, mounted at /api/paybox.
// Separate from federation-routes.js (that's for EXTERNAL bots/agents calling SHADDAI's
// agents over MCP) — this is SHADDAI's own site talking to its own agents' wallets.
'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();
const json = express.json();
let guard = null; try { guard = require('./paybox-guard'); } catch (e) { console.warn('[paybox-routes] paybox-guard unavailable:', e.message); }
const pikadon = require('./pikadon-middleware');
const { settle } = require('./lib/paybox-settle');
// SECURITY: every money/admin route is fail-closed. If auth-guard can't load, admin and user routes refuse.
const _deny = (req, res) => res.status(503).json({ ok: false, error: 'auth unavailable' });
let _ag = null; try { _ag = require('./auth-guard'); } catch (_) {}
const softAuth = (_ag && _ag.softAuth) || _deny;
const requireRealUser = (_ag && _ag.requireRealUser) || _deny;
const limit = (max) => (_ag && _ag.rateLimit) ? _ag.rateLimit({ windowMs: 60000, max }) : _deny;
const SOL_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, EVM_ADDR = /^0x[0-9a-fA-F]{40}$/;
const validAddress = (a) => SOL_ADDR.test(a) || EVM_ADDR.test(a);
const AGENT_RE = /^[A-Z][A-Z0-9_]{1,23}$/;

const WALLETS_PATH = path.join(__dirname, 'data', 'paybox-wallets.json');

// GET /api/paybox/wallets — public addresses to show/QR on the front door.
// Deliberately file-backed and empty-by-default (see paybox-wallets.json) rather than
// pulling live from Paybox — showing a wallet before it's actually funded-and-ready is
// worse than showing nothing.
router.get('/wallets', (req, res) => {
  try {
    const data = JSON.parse(fs.readFileSync(WALLETS_PATH, 'utf8'));
    res.json({ ok: true, wallets: Array.isArray(data.wallets) ? data.wallets : [] });
  } catch (e) { res.json({ ok: true, wallets: [] }); }
});

// GET /api/paybox/tip-link?agent=ZEROX&amount_usd=5
// Generates a real MoonPay checkout URL that lands funds straight into that agent's
// Paybox wallet. Uses get_buy_link — a READ-ONLY Paybox tool ("Generating the link
// needs no approval, touches no key, and moves no money" per its own description), so
// this works regardless of paybox-config.json's enabled flag; a tip is money coming IN,
// not the agent spending, so the spend-gate doesn't apply here.
//
// tip_credentials in paybox-config.json currently points ZEROX at the general
// evm-default wallet — update it once ZEROX's own dedicated wallets ("Xerox Fomo
// Robinhood"/"Xerox Fomo Solana") are granted + their fresh signing key is pasted back
// into Paybox (owner action, pending as of 2026-08-29).
async function tipLink(agent, amountRaw) {
  if (!guard) return { status: 501, body: { ok: false, error: 'Paybox guard unavailable' } };
  const cfg = guard.getConfig();
  const credentialId = cfg.tip_credentials && cfg.tip_credentials[agent];
  if (!AGENT_RE.test(agent)) return { status: 400, body: { ok: false, error: 'unknown agent' } };
  if (!credentialId) return { status: 404, body: { ok: false, error: `No tip wallet configured for "${agent}"` } };

  const amount = amountRaw !== undefined && amountRaw !== null && amountRaw !== '' ? Number(amountRaw) : undefined;
  if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0 || amount > 10000)) {
    return { status: 400, body: { ok: false, error: 'amount_usd must be a positive number (max 10000)' } };
  }

  const r = await guard.payboxRead('get_buy_link', { credential_id: credentialId, amount_usd: amount }, agent);
  if (!r.ok) { console.warn('[paybox] get_buy_link failed:', typeof r.output === 'string' ? r.output.slice(0, 200) : r.output); return { status: 502, body: { ok: false, error: 'Checkout link unavailable right now' } }; }
  const url = r.output && r.output.url;
  if (!url || !/^https:\/\//.test(String(url))) return { status: 502, body: { ok: false, error: 'Checkout link unavailable right now' } };
  return { status: 200, body: { ok: true, agent, checkout_url: url, checkoutUrl: url } };
}

// GET /api/paybox/tip-link?agent=ZEROX&amount_usd=5
// Generates a real MoonPay checkout URL that lands funds straight into that agent's
// Paybox wallet. Uses get_buy_link — a READ-ONLY Paybox tool ("Generating the link
// needs no approval, touches no key, and moves no money" per its own description), so
// this works regardless of paybox-config.json's enabled flag; a tip is money coming IN,
// not the agent spending, so the spend-gate doesn't apply here.
//
// tip_credentials in paybox-config.json currently points ZEROX at the general
// evm-default wallet — update it once ZEROX's own dedicated wallets ("Xerox Fomo
// Robinhood"/"Xerox Fomo Solana") are granted + their fresh signing key is pasted back
// into Paybox (owner action, pending as of 2026-08-29).
router.get('/tip-link', limit(20), async (req, res) => {
  const { status, body } = await tipLink(String(req.query.agent || 'ZEROX').toUpperCase(), req.query.amount_usd);
  res.status(status).json(body);
});

// POST /api/paybox/tip { to, source, amount_usd? } — the front-door "Tip ZEROX" button
// calls THIS exact path/shape (public/enter.html) expecting { checkoutUrl } to redirect
// or { ok: true } to just say thanks. Same tipLink() logic as GET /tip-line above, just
// the contract the live button already ships against — keep both in sync, don't diverge.
// PIKADON pre-trade review: reject FAIL, offer override WARN, allow PASS.
router.post('/tip', limit(20), json, async (req, res) => {
  const b = req.body || {};
  // PIKADON review
  const [pikadonStatus, pikadonReasons] = pikadon.review(b);
  if (pikadonStatus === 'FAIL') {
    return res.status(403).json({ ok: false, error: 'PIKADON review FAIL', reasons: pikadonReasons });
  }
  if (pikadonStatus === 'WARN') {
    // WARN: user can proceed by sending an additional flag; for now we log and continue
    console.warn('[PIKADON-WARN] ' + pikadonReasons.join(', '));
  }
  const { status, body } = await tipLink(String(b.to || 'ZEROX').toUpperCase(), b.amount_usd);
  res.status(status).json(body);
});

// ── Paybox order confirmation (2026-08-30) ──────────────────────────────────
// A Paybox checkout (MoonPay) is not something SHADDAI gets notified about —
// no webhook is wired, so nothing here can tell on its own that a payment
// landed. This closes the loop honestly instead of pretending it's automatic:
// every paybox-method service order gets recorded pending; an admin checks
// the real balance (get_portfolio) and confirms, which credits Sparks and
// unblocks re-ordering with method:"sparks". Manual review, not a guess.
const ORDERS_PATH = path.join(process.env.PAYBOX_DATA_DIR || path.join(__dirname, 'data'), 'paybox-orders.json');
function readOrders() { try { return JSON.parse(fs.readFileSync(ORDERS_PATH, 'utf8')); } catch { return []; } }
function writeOrders(list) { fs.mkdirSync(path.dirname(ORDERS_PATH), { recursive: true }); fs.writeFileSync(ORDERS_PATH, JSON.stringify(list, null, 2)); }
function recordOrder(entry) {
  const list = readOrders();
  const order = { id: 'pbo_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), status: 'pending', createdAt: new Date().toISOString(), ...entry };
  list.push(order);
  writeOrders(list);
  return order;
}

const requireAdmin = (_ag && _ag.requireAdmin) || _deny; // fail closed (was: allow-all fallback)

// GET /api/paybox/orders?status=pending — admin: what's waiting on confirmation
router.get('/orders', requireAdmin, (req, res) => {
  const status = req.query.status;
  const list = readOrders().filter(o => !status || o.status === status);
  res.json({ ok: true, orders: list });
});

// POST /api/paybox/confirm-order { orderId } — admin: I checked get_portfolio myself
// and the payment is really there. Credits Sparks (idempotent on orderId), marks
// confirmed. Does NOT re-check the balance itself — that's real Paybox↔order-amount
// reconciliation, a bigger feature; this is the honest v1: human-verified, not guessed.
router.post('/confirm-order', requireAdmin, json, async (req, res) => {
  const { orderId } = req.body || {};
  try {
    const order = await confirmOrder(orderId);
    return res.json({ ok: true, order });
  } catch (err) {
    const status = (err && (err.code === 'NOT_FOUND' ? 404 : err.code === 'DONE' ? 400 : 500)) || 500;
    return res.status(status).json({ ok: false, error: status === 500 ? 'confirm failed' : ((err && err.message) || 'confirm failed') });
  }
});
// Shared idempotent confirmation (also used by the REAL Paybox webhook in
// server-production). Marks the order confirmed, grants Sparks, and — when the
// order recorded a payer `address` + `usdc` — credits that wallet 1:1 with
// Ask-ZEROX credits (ZEROX Revenue rule: every confirmed dollar top-up funds the
// pool that pays ZEROX's AI bill; 1 USDC = 1 credit, spent 1-for-1 per question).
async function confirmOrder(orderId) {
  if (!orderId) { const e = new Error('orderId required'); e.code = 'BAD_REQ'; throw e; }
  const list = readOrders();
  const order = list.find(o => o.id === orderId);
  if (!order) { const e = new Error('order not found'); e.code = 'NOT_FOUND'; throw e; }
  if (order.status !== 'pending') { const e = new Error(`already ${order.status}`); e.code = 'DONE'; throw e; }

  try {
    const economy = require('./economy-service').getDefault();
    await economy.grant(order.userId, order.sparks, 'paybox_topup', `paybox_${orderId}`);
  } catch (e) {
    throw new Error(`Sparks credit failed: ${(e && e.message) || e}`);
  }
  // Ask-ZEROX credits — proportional to USDC actually paid; idempotent on orderId.
  let credits = null;
  const payer = order.address || order.from;
  const usdc = Number(order.usdc != null ? order.usdc : (order.amountUsdc || order.amount || order.sparks));
  if (payer && usdc > 0) {
    try {
      const c = require('./lib/zerox-credits');
      credits = c.grant(payer, usdc, `paybox_${orderId}`, 'paybox-topup');
    } catch (e) { console.warn('[paybox] credit grant skipped:', e.message); }
  }

  order.status = 'confirmed';
  order.confirmedAt = new Date().toISOString();
  order.credits = credits || null;
  writeOrders(list);
  return order;
}

// GET /api/paybox/credit/balance?address= — how many Ask-ZEROX credits a wallet holds.
router.get('/credit/balance', limit(60), (req, res) => {
  try {
    const addr = String(req.query.address || '').trim();
    if (!validAddress(addr)) return res.status(400).json({ ok: false, error: 'a valid Solana or EVM address is required' });
    const c = require('./lib/zerox-credits');
    return res.json({ ok: true, address: addr, balance: c.balance(addr), unit: 'ask-credit', spend: '1 credit per question' });
  } catch (err) {
    console.warn('[paybox] credit balance failed:', err.message);
    return res.status(500).json({ ok: false, error: 'balance unavailable' });
  }
});
// POST /api/paybox/credit/topup { address, usdc, ref } — admin-verified claim:
// after checking the payment reached the ZEROX wallet (same honest flow as
// /confirm-order — human-verified, not guessed), grants proportional credits.
router.post('/credit/topup', requireAdmin, json, async (req, res) => {
  const { address, usdc, ref } = req.body || {};
  if (!validAddress(String(address || ''))) return res.status(400).json({ ok: false, error: 'a valid Solana or EVM address is required' });
  if (!(Number(usdc) > 0 && Number(usdc) <= 10000)) return res.status(400).json({ ok: false, error: 'usdc amount required (0-10000)' });
  if (!ref) return res.status(400).json({ ok: false, error: 'ref required (idempotency key)' });
  try {
    const c = require('./lib/zerox-credits');
    const r = c.grant(address, usdc, String(ref), 'paybox-topup-claim');
    return res.json({ ok: true, ...r });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// POST /api/paybox/agent-tip { buyerUserId, agentCodename, amountCredits } —
// settles a tip from a user into an agent's paybox ledger (5% fee, non-custodial).
// after debiting buyer, credits the agent's paybox balance under the same ledger.
// PIKADON pre-trade review: lightweight check on required fields.
// SECURITY: the buyer is the signed-in user (never the body), amounts are whole credits 1..1000,
// and each tip needs an Idempotency-Key so a double-click or retry can't charge twice.
router.post('/agent-tip', softAuth, requireRealUser, limit(20), json, async (req, res) => {
  const b = req.body || {};
  const buyer = String(req.userId || '');
  const agent = String(b.agentCodename || '').toUpperCase();
  const amount = Number(b.amountCredits);
  const idem = String(req.headers['idempotency-key'] || b.idempotencyKey || '').trim();
  const reasons = [];
  if (!buyer) reasons.push('sign in first');
  if (b.buyerUserId && String(b.buyerUserId) !== buyer) reasons.push('buyerUserId does not match your session');
  if (!AGENT_RE.test(agent)) reasons.push('invalid agentCodename');
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000) reasons.push('amountCredits must be a whole number from 1 to 1000');
  if (!/^[A-Za-z0-9_.:-]{8,80}$/.test(idem)) reasons.push('Idempotency-Key header required (8-80 chars)');
  if (reasons.length) return res.status(400).json({ ok: false, error: 'PIKADON review FAIL', reasons });
  try {
    const result = await settle({
      user: buyer,
      itemId: `agent:${agent}:tip:${idem}`,   // one receipt per tip intent
      sellerAgent: agent,
      amountCredits: amount,
      reason: 'agent-tip',
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[paybox] agent-tip failed:', err && err.message);
    return res.status(status).json({ ok: false, error: status >= 500 ? 'agent-tip failed' : (err.code || err.message) });
  }
});

// GET /api/paybox/status — what mode the PayBox rail is in, for the UI (no secrets).
router.get('/status', (req, res) => {
  if (!guard) return res.json({ ok: true, mode: 'off', reason: 'guard unavailable' });
  const c = guard.getConfig();
  res.json({ ok: true, mode: guard.mode(), per_call_cap_usd: c.per_call_cap_usd, daily_budget_usd: c.daily_budget_usd,
    approval_threshold_usd: c.approval_threshold_usd, spent_today_usd: guard.spentToday() });
});

// Admin approval queue for gated PayBox calls (server-side; agents can never approve themselves).
router.get('/approvals', requireAdmin, (req, res) => {
  if (!guard) return _deny(req, res);
  const list = guard.getPending().filter(p => !req.query.status || p.status === req.query.status).slice(-200);
  res.json({ ok: true, approvals: list });
});
router.post('/approvals/:id', requireAdmin, json, (req, res) => {
  if (!guard) return _deny(req, res);
  const decision = String((req.body && req.body.decision) || '');
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ ok: false, error: 'decision must be approved or rejected' });
  const p = guard.getPending().find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'approval not found' });
  if (p.status !== 'pending') return res.status(409).json({ ok: false, error: `already ${p.status}` });
  res.json({ ok: true, approval: guard.setPendingStatus(p.id, decision) });
});
// PayBox permission layer + agent-pay loop (2026-11-30): scoped/revocable
// permissions, quote → PayBox approval → execute → HMAC webhook receipt,
// MoonPay widget/platform seams, and commerce intents. Local SIM by default;
// no provider is called and no money moves in this build.
try { router.use(require('./paybox-permission-routes').makePayboxPermissionRouter({ softAuth })); } catch (e) { console.warn('[paybox-routes] permission loop unavailable:', e.message); }

// GET /api/paybox/agent-wallets — each agent's PAYBOX balance (read-only; Solana and Hyperliquid report coming_soon)
try { router.use('/agent-wallets', require('./lib/paybox-agent-wallets')()); } catch (e) { console.warn('[paybox-routes] agent-wallets unavailable:', e.message); }

module.exports = router;
module.exports.recordOrder = recordOrder;
module.exports.confirmOrder = confirmOrder;
module.exports.findOrder = (id) => readOrders().find(o => o.id === id) || null;
