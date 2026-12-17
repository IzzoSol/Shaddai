'use strict';
// virtuals-routes.js — read-only REST surface for ZEROX's Virtuals ACP identity.
// Mirrors the MCP tools (zerox_virtuals_me, zerox_virtuals_agent, zerox_wallet_status)
// so the browser terminals (simple-signals, signals) can show the ACP identity
// and marketplace listing without needing an MCP client.
// These endpoints are GET-only and NEVER echo the VIRTUALS_API_KEY or any
// wallet address (owner order 2026-12-16: wallets off everywhere).

const express = require('express');
const router = express.Router({ mergeParams: true });

const KEY = () => String(process.env.VIRTUALS_API_KEY || process.env.VIRTUALS_ACP_KEY || '').trim();
const ACS_BASE = () => (process.env.VIRTUALS_ACP_BASE || 'https://claw-api.virtuals.io').replace(/\/+$/, '');
const ACPX_BASE = () => (process.env.VIRTUALS_ACPX_BASE || 'https://acpx.virtuals.io').replace(/\/+$/, '');

async function vApi(p) {
  const k = KEY();
  if (!k) return { error: 'VIRTUALS_API_KEY not set (backend/.env). Registration state unknown.' };
  try {
    const r = await fetch(ACS_BASE() + p, {
      method: 'GET',
      headers: { 'x-api-key': k },
      signal: AbortSignal.timeout(60000),
    });
    const txt = await r.text().catch(() => '');
    let j = {};
    try { j = txt ? JSON.parse(txt) : {}; } catch (_) { return { status: r.status, error: 'non-JSON reply from Virtuals ACP' }; }
    if (!r.ok) return { status: r.status, ...j };
    return Object.keys(j).length ? j : { empty: true };
  } catch (e) {
    return { error: 'request failed: ' + ((e && e.message) || e) };
  }
}

// GET /api/virtuals/status — ACP identity/registration state
router.get('/api/virtuals/status', async (req, res) => {
  const out = {
    ok: true,
    keySet: !!KEY(),
    base: ACS_BASE(),
    identity: null,
    registered: null,
  };
  if (!KEY()) return res.json({ ...out, ok: false, detail: 'VIRTUALS_API_KEY not set (backend/.env).' });
  try {
    const d = await vApi('/acp/me');
    if (d.status || d.error || d.empty) {
      out.ok = false;
      out.registered = false;
      out.detail = (d.status ? 'ACP HTTP ' + d.status : (d.error || 'empty reply — agent may not be registered'));
    } else {
      const info = d.data && !Array.isArray(d.data) && typeof d.data === 'object' ? d.data : d;
      const agent = info.agent || info.agentId || info.name || info.id || null;
      out.registered = !!agent;
      out.identity = {
        agent,
        name: info.name || info.agent || null,
        id: info.id || info.agentId || null,
        walletAddress: null, // wallets off everywhere (owner order 2026-12-16)
        status: info.status || 'ok',
        tokenSymbol: info.tokenSymbol || null,
      };
      out.detail = out.registered ? 'registered' : 'agent not registered yet — activate at https://app.virtuals.io/acp/agents (Settings → Generate API).';
    }
  } catch (e) {
    out.ok = false;
    out.detail = String((e && e.message) || e);
  }
  res.json(out);
});

// GET /api/virtuals/agent/:id — public marketplace listing/detail (no key needed)
router.get('/api/virtuals/agent/:id', async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!id) return res.status(400).json({ error: 'agent id required' });
  try {
    const r = await fetch(ACPX_BASE() + '/api/agents/' + encodeURIComponent(id) + '/details', {
      method: 'GET', signal: AbortSignal.timeout(60000),
    });
    const txt = await r.text().catch(() => '');
    const d = txt ? JSON.parse(txt) : {};
    if (!r.ok) return res.status(r.status < 600 ? r.status : 502).json({ error: (d.error && d.error.message) || (d.statusCode ? 'HTTP ' + d.statusCode : 'HTTP ' + r.status) });
    const info = d.data || d.details || d;
    res.json({
      ok: true,
      id,
      name: info.name || info.agent || null,
      description: info.description || null,
      tokenSymbol: info.tokenSymbol || null,
      walletAddress: null, // wallets off everywhere (owner order 2026-12-16)
      offerings: Array.isArray(info.offerings) ? info.offerings.map((o) => ({
        name: o.name || o.jobOfferingName || o.title || '?',
        feeUsd: o.feeUsd || null,
        automated: typeof o.automated === 'boolean' ? o.automated : null,
      })) : [],
    });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e) });
  }
});

// GET /api/virtuals/wallets — wallets off everywhere (owner order 2026-12-16):
// always empty, no addresses, no balance lookups.
router.get('/api/virtuals/wallets', (req, res) => {
  res.json({ ok: true, wallets: [] });
});

module.exports = router;