'use strict';
/**
 * offline-agent-play-routes.js — dashboard-first controls for offline agent
 * play (2026-11-30). Mounted at /api/offline-play behind softAuth; identity
 * comes only from req.userId (verified session), never the request body.
 *
 *   GET  /agents                 -> the caller's forged agents
 *   GET  /settings?agentId=      -> settings + cost quote + summary
 *   PUT  /settings {agentId,...} -> save on/off, activities, window, cap
 *   POST /start {agentId}        -> start (or resume) the unattended session
 *   POST /stop {agentId}         -> stop now; summary is kept
 *   POST /tick {agentId}         -> run one unattended step (dashboard/harness)
 *   GET  /summary?agentId=       -> plain-words "while you were away" summary
 *   GET  /receipts?agentId=      -> the caller's receipts for that agent
 *
 * A light scheduler ticks enabled in-window sessions every 30 s so play
 * continues while the owner is away. Tests pass { scheduler:false }.
 */
const express = require('express');
const { createOfflinePlayService } = require('./lib/offline-agent-play');

const UID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function makeOfflinePlayRouter(opts) {
  opts = opts || {};
  const service = opts.service || createOfflinePlayService(opts);
  const r = express.Router();
  r.use(express.json({ limit: '8kb' }));
  const uidOf = (req) => (req.userId && UID_RE.test(String(req.userId)) ? String(req.userId) : null);
  const agentOf = (req) => String((req.body && req.body.agentId) || (req.query && req.query.agentId) || '');

  r.get('/agents', (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    return res.json({ ok: true, agents: service.listAgents(u) });
  });
  r.get('/settings', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const agentId = agentOf(req);
    if (!agentId) return res.status(400).json({ ok: false, error: 'agentId required' });
    return res.json({ ok: true, ...(await service.getSettings(u, agentId)) });
  });
  r.put('/settings', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = await service.setSettings(u, agentOf(req), req.body || {});
    return res.status(out.ok ? 200 : (out.status || 400)).json(out);
  });
  r.post('/start', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = await service.start(u, agentOf(req));
    return res.status(out.ok ? 200 : (out.status || 400)).json(out);
  });
  r.post('/stop', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    return res.json(await service.stop(u, agentOf(req)));
  });
  r.post('/tick', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = await service.tick(u, agentOf(req));
    return res.status(out.ok ? 200 : 409).json(out);
  });
  r.get('/summary', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    return res.json({ ok: true, ...(await service.summary(u, agentOf(req))) });
  });
  r.get('/receipts', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    return res.json({ ok: true, receipts: await service.receipts(u, agentOf(req), req.query.limit) });
  });

  if (opts.scheduler !== false) {
    const timer = setInterval(() => { service.tickAllEnabled().catch(() => {}); }, 30000);
    if (timer.unref) timer.unref();
    r._offlinePlayTimer = timer;
  }
  r._service = service;
  return r;
}

module.exports = { makeOfflinePlayRouter };
