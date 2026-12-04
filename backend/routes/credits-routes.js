'use strict';
/**
 * /api/credits — LLM Credits (USD-backed, 1 credit = $0.001).
 *
 * Two currencies, kept apart on purpose:
 *   - Sparks       — in-game soft currency (economy-service). Earned by playing.
 *   - LLM Credits  — prepaid, spent ONLY on model calls (lib/credits/credit-ledger).
 * Game spending never touches credits. The only bridge is credits → Sparks,
 * opt-in (CREDITS_TO_SPARKS_ENABLED), capped per day and idempotent. There is
 * no Sparks → credits path (that would let free/farmed Sparks buy real compute).
 */
const express = require('express');
const { softAuth, requireUser, requireRealUser, requireAdminUser, rateLimit } = require('../auth-guard');
const { BridgeError, createBridge } = require('../lib/credits/bridge');
const { LedgerError } = require('../lib/credits/credit-ledger');

function createCreditsRouter(opts = {}) {
  const getLedger = () => opts.ledger || require('../lib/credits/credit-ledger').getDefault();
  let _bridge = null;
  const bridge = () => _bridge || (_bridge = createBridge({ ledger: getLedger(), economy: opts.economy, env: opts.env }));
  const router = express.Router();
  router.use(express.json({ limit: '4kb' }));
  router.use(softAuth);
  router.use(rateLimit({ windowMs: 60000, max: 60 }));

  const send = (res, e) => {
    if (e instanceof BridgeError || e instanceof LedgerError) return res.status(e.status || 400).json({ ok: false, error: e.message, code: e.code });
    console.error('[credits] error:', e && e.message);
    return res.status(503).json({ ok: false, error: 'credits service unavailable' });
  };

  router.get('/config', (req, res) => {
    const c = bridge().config();
    res.json({ ok: true, currency: 'LLM_CREDITS', usdPerCredit: 0.001, bridge: c, tokenTopups: require('../lib/credits/token-topup').isEnabled() });
  });

  router.get('/balance', requireUser, async (req, res) => {
    try {
      if (!req.isGuest) { try { await require('../credit-meter').ensureAccount(req.userId); } catch (_) {} }
      res.json({ ok: true, ...(await getLedger().balance(req.userId)) });
    } catch (e) { send(res, e); }
  });

  router.get('/history', requireUser, async (req, res) => {
    try {
      const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
      res.json({ ok: true, entries: await getLedger().history(req.userId, limit) });
    } catch (e) { send(res, e); }
  });

  router.post('/bridge/daily', requireRealUser, async (req, res) => {
    try { res.json(await bridge().claimDailyFreePlay(req.userId)); } catch (e) { send(res, e); }
  });

  router.post('/bridge/convert', requireRealUser, async (req, res) => {
    try {
      const key = String(req.headers['idempotency-key'] || (req.body && req.body.idempotencyKey) || '');
      res.json(await bridge().convertCreditsToSparks(req.userId, Number(req.body && req.body.credits), key));
    } catch (e) { send(res, e); }
  });

  // Admin: manual grant (support/refunds). Idempotency key required.
  router.post('/admin/grant', requireAdminUser, async (req, res) => {
    try {
      const { userId, credits, reason } = req.body || {};
      const key = String(req.headers['idempotency-key'] || '');
      if (!/^[A-Za-z0-9_\-:.]{8,100}$/.test(key)) return res.status(400).json({ ok: false, error: 'Idempotency-Key header required' });
      const n = Number(credits);
      if (!Number.isSafeInteger(n) || n <= 0 || n > 10_000_000) return res.status(400).json({ ok: false, error: 'credits must be a positive integer' });
      const r = await getLedger().grant(String(userId || ''), n, 'admin_grant', 'admin:' + key, { meta: { reason: String(reason || '').slice(0, 200) } });
      res.json({ ok: true, ...r });
    } catch (e) { send(res, e); }
  });

  return router;
}

module.exports = createCreditsRouter;
module.exports.createCreditsRouter = createCreditsRouter;
