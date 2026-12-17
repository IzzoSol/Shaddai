'use strict';
/**
 * agent-proof-routes.js — Proof Passport API (2026-11-30).
 * Mounted at /api/agent-proof behind softAuth. Identity comes only from
 * req.userId (verified session), never the request body.
 *
 *   GET  /registry        -> honest LIVE/SIM/PROPOSAL capability registry
 *   POST /quote           -> cost-before-charge quote (fixed Sparks)
 *   POST /receipts        -> hash-chained receipt for a quoted action
 *   GET  /passport        -> caller's receipts + chain verification
 *   POST /verify          -> verify supplied receipts
 *   POST /embed-snippet   -> local embed snippet generator (SIM)
 *   POST /creator-split   -> 95% creator / 5% platform split
 */
const express = require('express');
const { createProofPassportService } = require('./lib/agent-proof-passport');

const UID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function makeAgentProofRouter(opts) {
  opts = opts || {};
  const service = opts.service || createProofPassportService(opts);
  const r = express.Router();
  r.use(express.json({ limit: '32kb' }));
  const uidOf = (req) => (req.userId && UID_RE.test(String(req.userId)) ? String(req.userId) : null);

  r.get('/registry', (req, res) => res.json({ ok: true, ...service.registry() }));

  r.post('/quote', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = await service.quote(u, req.body || {});
    return res.status(out.ok ? 200 : 400).json(out);
  });
  r.post('/receipts', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = await service.receipt(u, req.body || {});
    return res.status(out.ok ? 200 : (out.status || 400)).json(out);
  });
  r.get('/passport', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const agentId = String((req.query && req.query.agentId) || '');
    if (!agentId) return res.status(400).json({ ok: false, error: 'agentId required' });
    return res.json({ ok: true, ...(await service.passport(u, agentId)) });
  });
  r.post('/verify', (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    return res.json({ ok: true, verification: service.verify((req.body && req.body.receipts) || []) });
  });
  r.post('/embed-snippet', (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = service.embedSnippet(req.body || {});
    return res.status(out.ok ? 200 : 400).json(out);
  });
  r.post('/creator-split', (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const out = service.creatorSplit(req.body && req.body.priceSparks);
    return res.status(out.ok ? 200 : 400).json(out);
  });

  r._service = service;
  return r;
}

module.exports = { makeAgentProofRouter };
