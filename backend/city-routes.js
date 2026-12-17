/* CITY ROUTES — Phase A (extracted verbatim from server-production.js
 * 2026-11-24 so the signal-drop spend path is regression-testable).
 *
 * POST /signal-drop history:
 * - Originally trusted the raw x-user-id header / body userId and called
 *   economy-service.getInstance(), which does not exist — every call threw
 *   and the catch returned { ok: true, note: 'client-side only' } while
 *   deducting NOTHING. The rescue fee was a lie.
 * - G1 X-USER-ID (2026-11-23): identity moved to the verified session
 *   (softAuth; never a raw header/body userId) so an anonymous caller could
 *   not spend from any named user's wallet.
 * - 2026-11-24: spend path repaired — the real export is getDefault();
 *   failures are honest (401 unauthenticated, 402 insufficient funds, 500
 *   generic). Never ok:true on failure. Signed-in required: a money-moving
 *   mutation must not charge the shared 'local' bucket.
 *
 * Factory takes a service override so tests run against an isolated
 * ledger; production uses the singleton, exactly like economy-routes.
 */
const express = require('express');
const { softAuth } = require('./auth-guard');
const {
  getDefault,
  InsufficientFundsError,
  ValidationError,
} = require('./economy-service');

// 50 units = 0.5 Sparks (UNITS_PER_SPARK = 100).
const SIGNAL_DROP_FEE_UNITS = 50;

function createRouter(serviceOverride) {
  const router = express.Router();
  const svc = serviceOverride || getDefault();

  router.get('/plots', (req, res) => {
    const plots = Array.from({ length: 30 }, (_, i) => ({
      id: 'plot-founders-' + i, slot: i,
      col: 6 + (i % 10) * 5, row: 4 + ((i / 10) | 0) * 5,
      district: 'agentcity', rate: 0.5,
    }));
    res.json({ plots });
  });

  router.post('/signal-drop', softAuth, async (req, res) => {
    try {
      const userId = (req.isAuthenticated && req.userId && req.userId !== 'local') ? req.userId : null;
      if (!userId) return res.status(401).json({ ok: false, error: 'authentication required' });
      const key = 'signal-drop-' + userId + '-' + Date.now();
      const result = await svc.spend(userId, SIGNAL_DROP_FEE_UNITS, 'Signal rescue taxi fee', key);
      return res.json({ ok: true, deducted: SIGNAL_DROP_FEE_UNITS, balance: result.balance });
    } catch (err) {
      if (err instanceof InsufficientFundsError) {
        return res.status(402).json({ ok: false, error: err.message, code: err.code });
      }
      if (err instanceof ValidationError) {
        return res.status(400).json({ ok: false, error: err.message, code: err.code });
      }
      // Unexpected: log server-side, return generic 500 (no stack to client).
      // eslint-disable-next-line no-console
      console.error('[city-routes] signal-drop failed:', err && err.stack ? err.stack : err);
      return res.status(500).json({ ok: false, error: 'Signal drop failed', code: 'INTERNAL' });
    }
  });

  return router;
}

module.exports = createRouter;
module.exports.createRouter = createRouter;
module.exports.SIGNAL_DROP_FEE_UNITS = SIGNAL_DROP_FEE_UNITS;
