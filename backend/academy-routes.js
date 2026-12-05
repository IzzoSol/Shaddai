'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// SHADDAI Agent Academy — HTTP routes (constitution §6).
//   GET  /api/academy/catalog            discovery ($0)
//   POST /api/academy/quote              dry-run ($0)
//   POST /api/academy/open_tab           payment channel (sandbox or real)
//   POST /api/academy/spend              metered call (AURA cache + PIKADON gate)
//   POST /api/academy/close_tab          settle + refund
//   POST /api/academy/lesson01           full Channel Opener lab + badge
//   POST /x402/academy/pay-lab           MERCHANT: sell lesson @ $0.10
//        unpaid -> 402 with requirements; paid/mock -> 200 + {sessionId, wsUrl}
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const router = express.Router();
const engine = require('./lib/academy-engine');
const { verifiedUserId, authorizeTabUse, publicTabView } = require('./lib/academy-tab-binding');
const { resolveLessonSession, payLabPaymentState, lessonBadgeAllowed } = require('./lib/academy-lesson-binding');
let tabWriteLimit;
try { tabWriteLimit = require('./auth-guard').rateLimit({ windowMs: 60000, max: 20 }); }
catch (_) { tabWriteLimit = (req, res, next) => next(); }

// discovery — always $0, no payment required
router.get('/catalog', (req, res) => {
  try { res.json(engine.academyCatalog({ query: req.query.q, provider: req.query.provider, sessionId: req.query.sessionId })); }
  catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// quote — dry run, $0
router.post('/quote', (req, res) => {
  try { res.json(engine.academyQuote(req.body || {})); }
  catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// open a tab (payment channel) — owner stamped from the verified
// session; a body ownerId is overwritten, never trusted
router.post('/open_tab', tabWriteLimit, (req, res) => {
  try {
    const tab = engine.academyOpenTab({ ...(req.body || {}), ownerId: verifiedUserId(req) || null });
    res.json(publicTabView(tab));
  } catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// spend against a tab (AURA cache + PIKADON gate) — tab ownership
// authorized before any debit (academy-tab-binding)
router.post('/spend', tabWriteLimit, (req, res) => {
  try {
    const body = req.body || {};
    const g = engine.getTab(body.tabId);
    if (!g.error) {
      const auth = authorizeTabUse(req, g.tab, body);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    }
    const r = engine.academySpend(body);
    if (!r.success && r.humanApprovalRequired) return res.status(402).json({ error: 'humanApprovalRequired', details: r });
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  } catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// close tab + refund — tab ownership authorized before settlement
router.post('/close_tab', tabWriteLimit, (req, res) => {
  try {
    const body = req.body || {};
    const g = engine.getTab(body.tabId);
    if (!g.error) {
      const auth = authorizeTabUse(req, g.tab, body);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    }
    res.json(engine.academyCloseTab(body));
  } catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// full lesson 01 run — session id is server-generated; a caller-named
// body sessionId never keys lesson receipts or badges
router.post('/lesson01', tabWriteLimit, async (req, res) => {
  try {
    const sessionId = resolveLessonSession(req);
    const result = await engine.runLesson01(sessionId, { ownerId: verifiedUserId(req) || null });
    const safeResult = { ...result, tab: publicTabView(result.tab) };
    engine.logReceipt('[lesson01] session=' + sessionId + ' rail=' + (engine.PAY_SANDBOX ? 'sandbox' : 'x402') + ' badge=' + (result.badgeGranted ? 'channel-opener' : 'none') + ' sandbox=' + engine.PAY_SANDBOX);
    if (!result.badgeGranted) {
      return res.status(503).json({ ok: false, sessionId, error: (result.spend && result.spend.error) || 'Lesson spend did not complete; no badge granted', ...safeResult });
    }
    res.json({ ok: true, sessionId, ...safeResult });
  } catch (e) { res.status(500).json({ error: String(e && e.message || e) }); }
});

// ── MERCHANT: sell the pay-lab lesson (constitution §6) ──────────────────────
// Mounted at /x402/academy/pay-lab separately (see exports + server-production).
// Unpaid -> 402 with x402 requirements. Paid/mock -> 200 + {sessionId, wsUrl, badge}
const LESSON_PRICE = engine.ACADEMY_LESSON_PRICE_USDC; // 0.10 USDC Solana
const paylabRouter = express.Router();
paylabRouter.post('/pay-lab', tabWriteLimit, (req, res) => {
  const sessionId = resolveLessonSession(req);
  const payment = payLabPaymentState(req, { sandbox: engine.PAY_SANDBOX });
  const wsUrl = 'ws://' + (req.headers.host || 'localhost:3000') + '/ws/academy?sessionId=' + encodeURIComponent(sessionId);

  if (!payment.paid) {
    // 402 + payment requirements (standard x402 shape)
    res.set('Accept-Payments', 'x402+json');
    return res.status(402).json({
      reason: 'paymentRequired',
      paymentReason: payment.reason,
      sessionId,
      sandbox: engine.PAY_SANDBOX,
      price: { amount: String(Math.round(LESSON_PRICE * 1e6)), asset: 'USDC', network: 'solana:mainnet' },
      requirements: {
        'solana:mainnet': {
          scheme: 'exact',
          asset: 'USDC',
          price: String(LESSON_PRICE),
          address: 'SHADDAI_MERCHANT' // no key on the wire — PayBox/x402 facilitator resolves
        }
      },
      _instructions: engine.PAY_SANDBOX
        ? 'POST { mockPaid:true } to test in sandbox, or settle via PayBox/x402 then replay.'
        : 'Settle via PayBox/x402 facilitator then replay; mockPaid, body paid flags, and bare payment headers do not unlock.',
    });
  }

  // unlocked: run lesson + badge, return sessionId + wsUrl
  engine.academyCatalog({ query: 'solana rpc', sessionId });
  engine.academyQuote({ provider: 'helius', endpoint: 'https://api.helius-rpc.com/', method: 'POST', body: '{}', sessionId });
  const tab = engine.academyOpenTab({ provider: 'helius', max_usdc: 0.50, ttl_hours: 24, sessionId, ownerId: verifiedUserId(req) || null });
  const spend = engine.academySpend({ tabId: tab.tabId, endpoint: 'https://api.helius-rpc.com/', method: 'POST', body: { jsonrpc: '2.0', method: 'getBalance', params: ['YourWallet'] }, sessionId });
  const closed = engine.academyCloseTab({ tabId: tab.tabId, sessionId });
  if (!lessonBadgeAllowed({ spend, closed })) {
    engine.logReceipt('[pay-lab] session=' + sessionId + ' badge=none rail=' + payment.rail + ' reason=spend-incomplete sandbox=' + engine.PAY_SANDBOX);
    return res.status(503).json({
      ok: false,
      sessionId,
      wsUrl,
      lesson: 'academy-pay-lab',
      sandbox: engine.PAY_SANDBOX,
      paymentRail: payment.rail,
      price: LESSON_PRICE,
      pricePaid: 0,
      badge: null,
      badgeGranted: false,
      spend,
      receipt: closed && closed.receipt ? closed.receipt : null,
      error: (spend && spend.error) || 'Lesson spend did not complete; no badge granted',
    });
  }
  const badge = engine.grantBadge(sessionId, 'channel-opener');
  engine.logReceipt('[pay-lab] session=' + sessionId + ' sold rail=' + payment.rail + ' price=' + LESSON_PRICE + ' badge=channel-opener sandbox=' + engine.PAY_SANDBOX);

  res.json({
    ok: true,
    sessionId,
    wsUrl,
    lesson: 'academy-pay-lab',
    sandbox: engine.PAY_SANDBOX,
    paymentRail: payment.rail,
    price: LESSON_PRICE,
    pricePaid: payment.rail === 'sandbox-mock' ? 0 : LESSON_PRICE,
    badge,
    badgeGranted: !!badge,
    receipt: closed.receipt,
    memo: '402 is not a trade. Channels are loops. PayBox is the vault.',
  });
});

module.exports = router;
module.exports.paylabRouter = paylabRouter;
