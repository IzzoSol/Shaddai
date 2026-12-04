'use strict';
/**
 * /api/credits — paid Sparks balance for model usage (integer micro-Sparks;
 * 1 Spark = USD_PER_SPARK, default $1; see lib/credits/config.js).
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
    const cc = require('../lib/credits/config');
    const g = cc.guards();
    res.json({ ok: true, unit: 'Spark', usdPerSpark: cc.USD_PER_SPARK, microsPerSpark: cc.MICROS_PER_SPARK, bridge: c,
      tokenTopups: require('../lib/credits/token-topup').isEnabled(),
      limits: { maxSparksPerRun: cc.formatSparks(cc.microsForUsd(g.maxUsdPerRun)), userDailySparks: cc.formatSparks(cc.microsForUsd(g.userDailyUsd)), agentDailySparks: cc.formatSparks(cc.microsForUsd(g.agentDailyUsd)) } });
  });

  // Price a run BEFORE sending it (same math the meter uses). No charge.
  router.post('/quote', express.json({ limit: '64kb' }), (req, res) => {
    const cc = require('../lib/credits/config');
    const q = require('../lib/credits/llm-meter').quote(req);
    res.json({ ok: true, estimateSparks: cc.formatSparks(q.estimateMicros), maxChargeSparks: cc.formatSparks(q.holdMicros), estimateMicros: q.estimateMicros, maxChargeMicros: q.holdMicros, note: 'Upper bound. You are charged real token usage, never more than maxChargeSparks, and nothing if the run fails.' });
  });

  // Every model run leaves a receipt (demo, BYOK, paid, failed).
  router.get('/receipts', requireUser, async (req, res) => {
    try { res.json({ ok: true, receipts: await getLedger().runs(req.userId, req.query.limit) }); } catch (e) { send(res, e); }
  });

  // Admin kill switch for platform-paid model usage (BYOK keeps working).
  router.get('/admin/kill-switch', requireAdminUser, async (req, res) => {
    try { res.json({ ok: true, on: await getLedger().killSwitchOn(), spentTodayUsd: await getLedger().globalSpentToday() }); } catch (e) { send(res, e); }
  });
  router.post('/admin/kill-switch', requireAdminUser, async (req, res) => {
    try {
      const on = !!(req.body && req.body.on === true);
      await getLedger().setFlag('llm_kill_switch', on ? 'on' : 'off');
      console.warn('[credits] kill switch set to', on ? 'ON' : 'off', 'by an admin');
      res.json({ ok: true, on: await getLedger().killSwitchOn() });
    } catch (e) { send(res, e); }
  });

  router.get('/balance', requireUser, async (req, res) => {
    try {
      if (!req.isGuest) { try { await require('../credit-meter').ensureAccount(req.userId); } catch (_) {} }
      res.json({ ok: true, ...(await getLedger().balance(req.userId)) });
    } catch (e) { send(res, e); }
  });

  // One read for every surface (dashboard, game HUD, LLM meter): both Sparks pools in the same unit
  // (1 Spark = USD_PER_SPARK). Paid Sparks pay for model usage; game Sparks pay for items. Read-only.
  router.get('/wallet', requireUser, async (req, res) => {
    try {
      const paid = await getLedger().balance(req.userId);
      let game = null;
      try {
        const econ = require('../economy-service');
        const units = await econ.getDefault().getBalance(req.userId);
        const per = Number(econ.UNITS_PER_SPARK) || 100;
        game = { units, sparks: Math.floor(units) / per };
      } catch (_) { game = { units: 0, sparks: 0, unavailable: true }; }
      const usdPerSpark = Number(require('../lib/credits/config').USD_PER_SPARK || 1);
      res.json({ ok: true, usdPerSpark,
        paid: { sparks: Number(paid.availableSparks), reservedMicros: paid.reserved, availableMicros: paid.available, use: 'AI model usage' },
        game: { sparks: game.sparks, units: game.units, use: 'items, vendors, arena, city actions', unavailable: game.unavailable || undefined },
        totalSparks: Number(paid.availableSparks) + game.sparks });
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
      // body.sparks = whole in-game Sparks wanted; paid micro-Sparks are debited at the bridge rate.
      const want = Number(req.body && req.body.sparks);
      if (!Number.isSafeInteger(want) || want <= 0 || want > 1000) return res.status(400).json({ ok: false, error: 'sparks must be a whole number from 1 to 1000' });
      res.json(await bridge().convertCreditsToSparks(req.userId, want * bridge().config().creditsPerSpark, key));
    } catch (e) { send(res, e); }
  });

  // Admin: manual grant (support/refunds). Idempotency key required.
  router.post('/admin/grant', requireAdminUser, async (req, res) => {
    try {
      const { userId, sparks, reason } = req.body || {};
      const key = String(req.headers['idempotency-key'] || '');
      if (!/^[A-Za-z0-9_\-:.]{8,100}$/.test(key)) return res.status(400).json({ ok: false, error: 'Idempotency-Key header required' });
      const n = require('../lib/credits/config').sparksToMicros(sparks);
      if (!Number.isSafeInteger(n) || n <= 0 || n > 10_000 * 1e6) return res.status(400).json({ ok: false, error: 'sparks must be a positive amount up to 10,000' });
      const r = await getLedger().grant(String(userId || ''), n, 'admin_grant', 'admin:' + key, { meta: { reason: String(reason || '').slice(0, 200) } });
      res.json({ ok: true, ...r });
    } catch (e) { send(res, e); }
  });

  return router;
}

module.exports = createCreditsRouter;
module.exports.createCreditsRouter = createCreditsRouter;
