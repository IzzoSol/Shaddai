'use strict';
/**
 * paybox-permission-routes.js — PayBox permission + agent-pay loop API.
 * Mounted under /api/paybox. Identity comes only from the verified session
 * (softAuth req.userId); body user fields are never trusted. The webhook
 * route is HMAC-verified and does not use user identity.
 */
const express = require('express');
const { createPayboxPermissionService } = require('./lib/paybox-permissions');

const UID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function makePayboxPermissionRouter(opts = {}) {
  const service = opts.service || createPayboxPermissionService(opts);
  const softAuth = opts.softAuth || ((req, res, next) => next());
  const r = express.Router();
  const json = express.json({ limit: '32kb' });
  const uidOf = (req) => {
    const u = String(req.userId || '');
    return UID_RE.test(u) && u !== 'local' ? u : null;
  };
  const needUser = (req, res) => {
    const u = uidOf(req);
    if (!u) res.status(401).json({ ok: false, error: 'sign in first' });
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
  return r;
}

module.exports = { makePayboxPermissionRouter };
