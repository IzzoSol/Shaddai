'use strict';
/**
 * paybox-permission-routes.js — PayBox permission + agent-pay loop API.
 * Mounted under /api/paybox. Identity comes only from the verified session
 * (softAuth req.userId); body user fields are never trusted. The webhook
 * route is HMAC-verified and does not use user identity.
 */
const express = require('express');
const { createPayboxPermissionService } = require('./lib/paybox-permissions');
const { createMarketsTradeService } = require('./lib/markets-paybox-trade');

const UID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function makePayboxPermissionRouter(opts = {}) {
  const service = opts.service || createPayboxPermissionService(opts);
  const trade = opts.tradeService || createMarketsTradeService({ permissionService: service });
  const softAuth = opts.softAuth || ((req, res, next) => next());
  const r = express.Router();
  const json = express.json({ limit: '32kb' });
  // Lane 5: PayBox caps/quotes are money-adjacent — guest identities are
  // refused (anyone can mint a guest token; requireRealUser law). Identity
  // must be the verified session uid, never a body/header claim.
  const uidOf = (req) => {
    const u = String(req._verifiedUid || (req.isAuthenticated === false ? '' : req.userId) || '');
    return UID_RE.test(u) && u !== 'local' && u.indexOf('guest:') !== 0 ? u : null;
  };
  const needUser = (req, res) => {
    const u = uidOf(req);
    if (!u) res.status(401).json({ ok: false, error: 'sign in with an account to use PayBox', needsAccount: true });
    return u;
  };
  const send = (res, out) => res.status(out && out.status ? out.status : (out && out.ok ? 200 : 400)).json(out);

  r.get('/permission-registry', (req, res) => res.json({ ok: true, ...service.registry() }));

  r.post('/permissions', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.createPermission(u, req.body || {}));
  });
  r.get('/permissions', softAuth, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return res.json({ ok: true, permissions: await service.listPermissions(u) });
  });
  r.post('/permissions/:id/revoke', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.revokePermission(u, req.params.id));
  });

  r.post('/quotes', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.createQuote(u, req.body || {}));
  });
  r.post('/quotes/:id/approve', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.approveQuote(u, req.params.id, req.body || {}));
  });
  r.post('/quotes/:id/execute', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.executeQuote(u, req.params.id));
  });
  // Markets tab: trade intent -> cap check -> PayBox approval gate -> receipt.
  r.get('/markets/venues', (req, res) => res.json({ ok: true, ...trade.venues() }));
  r.post('/markets/trade-intents', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await trade.createIntent(u, req.body || {}));
  });
  r.post('/markets/trade-intents/:id/approve', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await trade.approveIntent(u, req.params.id, req.body || {}));
  });
  r.post('/markets/trade-intents/:id/execute', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await trade.executeIntent(u, req.params.id));
  });

  r.get('/loop-receipts', softAuth, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return res.json({ ok: true, ...(await service.listReceipts(u, String(req.query.agentId || ''))) });
  });

  r.post('/webhooks/paybox', express.raw({ type: 'application/json', limit: '64kb' }), async (req, res) => {
    const out = await service.receiveWebhook({ rawBody: req.body, signature: req.headers['x-paybox-signature'] });
    return send(res, out);
  });

  r.post('/moonpay/widget-session', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.moonPayWidgetSession(u, req.body || {}));
  });
  r.post('/moonpay/platform-session', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, service.moonPayPlatformSession(req.body || {}));
  });
  r.post('/commerce/intents', softAuth, json, async (req, res) => {
    const u = needUser(req, res); if (!u) return;
    return send(res, await service.createCommerceIntent(u, req.body || {}));
  });

  r._service = service;
  r._trade = trade;
  return r;
}

module.exports = { makePayboxPermissionRouter };
