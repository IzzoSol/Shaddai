// Fixture server for sev4-external-fix.test.js — NOT a test file.
// Mounts the REAL backend/api-proxy-routes on an ephemeral port and prints
// `READY <port>` on stdout. Run by the test in a child process because
// requiring api-proxy-routes in-process leaves a never-settling promise
// behind that makes `node --test` report the file as cancelled even when
// every test passes. The test kills this process.
//
// Posture: NODE_ENV=production, REQUIRE_AUTH unset, ADMIN_TOKEN set to the
// test-only value from the environment, JWT_SECRET shared with the test
// (auth-service otherwise mints a random ephemeral secret per process).
// Inline extracts (reset-circuit, forge/upload) are VERBATIM from
// backend/server-production.js as fixed 2026-11-24 — the full prod server
// cannot boot on this VM (RAM below the 1.5 GB gate), so these two routes
// are proven here in their fixed shape (real requireAdmin middleware +
// real handler bodies). The ONLY deviation from verbatim is the path base:
// __dirname here is backend/tests, so FORGE_DIR is joined one level higher
// to land on the same repo/public/assets/forge-models the prod code writes.
// (Probe server precedent: ~/workspace/scratch/sev4-external-2026-11-24/probe-server.js)
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
delete process.env.FIREBASE_SERVICE_ACCOUNT;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
const express = require('express');
const path = require('path');
const fs = require('fs');
const B = path.join(__dirname, '..');
const R = path.join(__dirname, '..', '..');
const { requireAdmin, softAuth } = require(B + '/auth-guard');
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/api', require(B + '/api-proxy-routes'));
// ── MMO legacy agent routes (SEV-4 #5) — mounted exactly as prod does
// (server-production.js:2140-2142: softAuth + _mmoId shim). Data isolated
// via SHADDAI_MMO_DATA (test fork env); seeded below.
const MMO_SCRATCH = path.join('/home/hatch/workspace/scratch/sev4-external-fix-2026-11-24', 'mmo');
const MMO_VICTIM = 'victim-2026-11-24-sev4';
const MMO_ATTACKER = 'attacker-2026-11-24-sev4';
fs.mkdirSync(MMO_SCRATCH, { recursive: true });
fs.writeFileSync(path.join(MMO_SCRATCH, 'characters.json'), JSON.stringify({
  c1: { id: 'c1', userId: MMO_VICTIM, inventory: {}, stats: { hp: 100, maxHp: 100, energy: 100, maxEnergy: 100 }, currency: { sparks: 0 } },
  c2: { id: 'c2', userId: MMO_ATTACKER, inventory: {}, stats: { hp: 100, maxHp: 100, energy: 100, maxEnergy: 100 }, currency: { sparks: 0 } },
}, null, 2));
fs.writeFileSync(path.join(MMO_SCRATCH, 'agents.json'), JSON.stringify({
  c1: {
    gatherer: { key: 'gatherer', name: 'Gatherer', emoji: null, energy: 10, durationMs: 300000, yield: { ore: 3 }, hiredAt: Date.now(), shiftEndAt: 0, shifts: 0 },
    merchant: { key: 'merchant', name: 'Merchant', emoji: null, energy: 15, durationMs: 300000, yield: { sparks: 20 }, hiredAt: Date.now(), shiftEndAt: 1, shifts: 0 },
  },
  c2: {},
}, null, 2));
const _mmoId = (req, res, next) => { req.headers['x-user-id'] = req.userId || ''; next(); };
app.use('/api/mmo/agent', softAuth, _mmoId, require(R + '/server/agentServer'));
// ── VERBATIM backend/server-production.js (fixed 2026-11-24): POST /api/providers/reset-circuit ──
app.post('/api/providers/reset-circuit', requireAdmin, (req, res) => {
  try {
    const { name } = req.body;
    const providers = require(B + '/providers');
    if (name) { providers.resetCircuit(name); res.json({ ok: true, reset: name }); }
    else { res.status(400).json({ error: 'provider name required' }); }
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// ── VERBATIM backend/server-production.js (fixed 2026-11-24): POST /api/forge/upload ──
const FORGE_DIR = path.join(__dirname, '..', '..', 'public', 'assets', 'forge-models');
app.post('/api/forge/upload', requireAdmin, express.raw({ type: 'application/octet-stream', limit: '100mb' }), async (req, res) => {
  const buf = req.body;
  if (!buf || !buf.length) return res.status(400).json({ ok: false, error: 'no data' });
  const safeName = path.basename(Date.now().toString(36) + '.glb');
  const dest = path.join(FORGE_DIR, safeName);
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    const manifestPath = path.join(FORGE_DIR, 'manifest.json');
    let manifest = { archetypes: {} };
    try { if (fs.existsSync(manifestPath)) manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (e) {}
    const newId = safeName.replace('.glb', '').toLowerCase();
    if (!manifest.archetypes[newId]) {
      manifest.archetypes[newId] = { glb: '/assets/forge-models/' + safeName, thumb: '/assets/forge-models/' + safeName.replace('.glb', '.png') || '/assets/forge-models/placeholder.png', name: newId.replace(/^./, newId[0].toUpperCase()) };
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    res.json({ ok: true, id: newId });
  } catch (e) { res.status(500).json({ ok: false, error: String(e && e.message || e) }); }
});
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
