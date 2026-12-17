'use strict';
/**
 * forge-mesh.js — TRELLIS + Meshy 3D mesh generation, MERGED into the mounted
 * forge router (lane 2, 2026-12-15; lane F verdict: merge, do not mount raw).
 *
 * The standalone backend/forge-mesh-routes.js was never mounted, so the
 * frontend calls (POST /api/forge/generate-mesh, GET /api/forge/mesh-status/:id
 * in public/index.html) 404'd. It also had NO auth, spent the platform FAL_KEY
 * for anyone, and its /models/:id/buy trusted a body `uid` for a Sparks settle.
 *
 * This merge, mounted via forge-routes.js at /api/forge:
 *   POST /generate-mesh        softAuth+requireRealUser, rate-limited, metered
 *   GET  /mesh-status/:jobId   softAuth+requireRealUser, owner-bound, unmetered poll
 *   POST /flux-image           softAuth+requireRealUser, rate-limited, metered
 *   GET  /agent-bodies         softAuth+requireRealUser
 *   POST /agent-body/:agentId  softAuth+requireRealUser, rate-limited, metered
 *   POST /agent-body/:agentId/complete  softAuth+requireRealUser (poll+persist, no spend)
 *
 * DROPPED from the standalone file (deliberate):
 *   POST /list-model, GET /models, POST /models/:id/buy — duplicate the mounted
 *   GET /api/forge/models manifest + market-3d/bazaar, and buy trusted body uid.
 *   Model selling stays on the existing marketplace surfaces.
 *
 * Metering (fail-closed): every provider-spending call first debits Sparks via
 * economy-service spendSparks() against the VERIFIED session uid (never body).
 * Price: FORGE_MESH_SPARKS env, default 0.1 Sparks (canon per-action price;
 * final price is Izzo's lock — PROPOSAL). Invalid/non-positive price, missing
 * FAL_KEY, metering error, or insufficient balance => NO provider call.
 * Provider failure after a successful debit refunds the same amount
 * (idempotency key + ':refund'). A replayed debit (same Idempotency-Key)
 * returns 409 and never calls the provider twice.
 *
 * Jobs are in-memory and owner-bound: only the creating user can poll, and an
 * unknown jobId is 404 (never an arbitrary fal lookup). Restart loses jobs —
 * durable job store is a follow-up PROPOSAL, not silently assumed.
 */
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FAL_QUEUE = 'https://queue.fal.run';
const FAL_DIRECT = 'https://fal.run';

const AGENT_DEFS = {
  shaddai: { name: 'SHADDAI', title: 'Supreme Orchestrator', color: '#e8c45c',
    fluxPrompt: 'regal cosmic being, obsidian armor with gold trim, emerald cape flowing, crown of sacred geometry, Kabbalah Tree of Life motif, divine light aura, full body character, white background, game-ready 3D style' },
  nexus: { name: 'NEXUS', title: 'Technical Architect', color: '#22d3ee',
    fluxPrompt: 'cyberpunk architect warrior, deep blue holographic armor with circuit patterns, glowing cyan data streams, neural visor helmet, blueprint lines overlay, full body character, white background, game-ready 3D style' },
  zerox: { name: 'ZEROX', title: 'Wealth Engine', color: '#00c8ff',
    fluxPrompt: 'neon valkyrie warrior woman, jet black armor with cyan accents, glowing katana blade, wealth coins orbiting, dramatic lighting, full body character, white background, game-ready 3D style' },
  oracle: { name: 'ORACLE', title: 'Research & Intelligence', color: '#a78bfa',
    fluxPrompt: 'mystical seer entity, flowing violet robes, glowing third eye, crystalline orb with data swirling, ancient symbols floating, ethereal light, full body character, white background, game-ready 3D style' },
  turtle: { name: 'TURTLE', title: 'UI/UX & Creative', color: '#00ff9c',
    fluxPrompt: 'emerald enforcer warrior, green plate armor with artistic paint splashes, ornate shield with design patterns, creative energy aura, full body character, white background, game-ready 3D style' },
  quill: { name: 'QUILL', title: 'Writing & Communication', color: '#f0abfc',
    fluxPrompt: 'elegant scholar scribe, flowing lavender robes, golden quill pen glowing, ancient scrolls swirling, ink magic effects, full body character, white background, game-ready 3D style' },
  pikadon: { name: 'PIKADON', title: 'Security & Compliance', color: '#ff6b6b',
    fluxPrompt: 'vigilant security guardian, reinforced red and black armor, shield with lock emblem, red alert data streams, stern stance, surveillance sensors, full body character, white background, game-ready 3D style' },
};

function defaultAuth() {
  try {
    const g = require('../auth-guard');
    return [g.softAuth, g.requireRealUser];
  } catch (_) {
    // Fail closed: no auth module => no provider spend, ever.
    return [(req, res) => res.status(503).json({ ok: false, error: 'auth unavailable' })];
  }
}

function makeForgeMeshRouter(deps = {}) {
  const router = express.Router();
  const json = express.json({ limit: '64kb' });
  const auth = deps.auth || defaultAuth();
  const falKey = deps.falKey || (() => process.env.FAL_KEY || '');
  const fetchFn = deps.fetchFn || ((...a) => globalThis.fetch(...a));
  const bodiesFile = deps.bodiesFile || path.join(__dirname, '..', 'data', 'agent-bodies.json');
  const priceSparks = () => {
    if (deps.priceSparks != null) return Number(deps.priceSparks);
    const raw = process.env.FORGE_MESH_SPARKS;
    return raw == null || raw === '' ? 0.1 : Number(raw);
  };
  const economy = () => deps.economy || require('../economy-service').getDefault();

  let limit;
  try { limit = require('../auth-guard').rateLimit({ windowMs: 60000, max: 10 }); }
  catch (_) { limit = (req, res, next) => next(); }
  if (deps.rateLimit) limit = deps.rateLimit;

  // In-memory, owner-bound job cache keyed by fal requestId.
  const jobs = new Map();
  const sweep = setInterval(() => {
    const cutoff = Date.now() - 7200000;
    jobs.forEach((v, k) => { if (v.ts < cutoff) jobs.delete(k); });
  }, 600000);
  if (sweep.unref) sweep.unref();

  const falHeaders = () => ({ Authorization: `Key ${falKey()}`, 'Content-Type': 'application/json' });

  async function falJson(url, opts = {}) {
    const r = await fetchFn(url, { ...opts, headers: { ...falHeaders(), ...(opts.headers || {}) } });
    let data = null;
    try { data = await r.json(); } catch (_) { data = null; }
    if (!r.ok) throw new Error('fal ' + r.status);
    return data || {};
  }

  /**
   * Debit before any provider spend. Returns { price, key } on success, or
   * sends the refusal response and returns null. Fail-closed on every path.
   */
  async function charge(req, res, kind) {
    const price = priceSparks();
    if (!Number.isFinite(price) || price <= 0) {
      res.status(503).json({ ok: false, error: 'forge mesh pricing not configured' });
      return null;
    }
    if (!falKey()) {
      res.status(503).json({ ok: false, error: 'FAL_KEY not configured' });
      return null;
    }
    const clientKey = String(req.headers['idempotency-key'] || '').replace(/[^A-Za-z0-9:_-]/g, '').slice(0, 80);
    const key = 'forge-mesh:' + kind + ':' + req.userId + ':' + (clientKey || crypto.randomUUID());
    let result;
    try {
      result = await economy().spendSparks(req.userId, price, 'forge-mesh:' + kind, key);
    } catch (e) {
      const insufficient = e && e.name === 'InsufficientFundsError';
      res.status(insufficient ? 402 : 503).json({
        ok: false,
        error: insufficient ? 'Not enough Sparks' : 'metering unavailable',
        priceSparks: price,
      });
      return null;
    }
    if (result && result.replayed) {
      res.status(409).json({ ok: false, error: 'duplicate request (idempotency key already used)', priceSparks: price });
      return null;
    }
    return { price, key };
  }

  async function refund(req, kind, charged) {
    try {
      await economy().grantSparks(req.userId, charged.price, 'forge-mesh-refund:' + kind, charged.key + ':refund');
      return true;
    } catch (_) { return false; }
  }

  // POST /api/forge/flux-image { prompt } -> { ok, imageUrl, chargedSparks }
  router.post('/flux-image', auth, limit, json, async (req, res) => {
    const prompt = String((req.body || {}).prompt || '').slice(0, 500);
    if (!prompt) return res.status(400).json({ ok: false, error: 'prompt required' });
    const charged = await charge(req, res, 'flux-image');
    if (!charged) return;
    try {
      const data = await falJson(`${FAL_DIRECT}/fal-ai/flux/schnell`, {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt + ', isometric 3D render, clean white background, single subject',
          image_size: 'square_hd', num_images: 1,
        }),
      });
      const imageUrl = data.images && data.images[0] && data.images[0].url;
      if (!imageUrl) throw new Error('fal FLUX returned no image');
      return res.json({ ok: true, imageUrl, chargedSparks: charged.price });
    } catch (e) {
      const refunded = await refund(req, 'flux-image', charged);
      return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200), refunded });
    }
  });

  // POST /api/forge/generate-mesh { type:'trellis'|'meshy', prompt?, imageUrl?, plotId?, agentName? }
  router.post('/generate-mesh', auth, limit, json, async (req, res) => {
    const body = req.body || {};
    const type = body.type === 'meshy' ? 'meshy' : body.type == null || body.type === 'trellis' ? 'trellis' : null;
    if (!type) return res.status(400).json({ ok: false, error: "type must be 'trellis' or 'meshy'" });
    const prompt = String(body.prompt || '').slice(0, 500);
    const imageUrl = String(body.imageUrl || '').slice(0, 2048);
    if (type === 'meshy' && !prompt) return res.status(400).json({ ok: false, error: 'prompt required for meshy' });
    if (type === 'trellis') {
      if (!imageUrl) return res.status(400).json({ ok: false, error: 'imageUrl required for trellis' });
      let u; try { u = new URL(imageUrl); } catch (_) { u = null; }
      if (!u || u.protocol !== 'https:') return res.status(400).json({ ok: false, error: 'imageUrl must be an https URL' });
    }
    const charged = await charge(req, res, 'generate-mesh');
    if (!charged) return;
    try {
      const falModel = type === 'meshy' ? 'fal-ai/meshy-ai/text-to-3d' : 'fal-ai/trellis';
      const falInput = type === 'meshy'
        ? { prompt, art_style: 'realistic', should_remesh: true }
        : { image_url: imageUrl, simplify: 0.95, texture_size: 1024 };
      const data = await falJson(`${FAL_QUEUE}/${falModel}`, { method: 'POST', body: JSON.stringify(falInput) });
      const jobId = data.request_id;
      if (!jobId || !/^[A-Za-z0-9-]+$/.test(String(jobId))) throw new Error('fal queue returned no request_id');
      jobs.set(String(jobId), {
        ts: Date.now(), owner: req.userId, model: falModel, type,
        plotId: body.plotId != null ? String(body.plotId).slice(0, 80) : null,
        agentName: body.agentName != null ? String(body.agentName).slice(0, 80) : null,
        status: 'QUEUED', glbUrl: null, previewUrl: null,
      });
      return res.json({ ok: true, jobId: String(jobId), model: falModel, type, chargedSparks: charged.price });
    } catch (e) {
      const refunded = await refund(req, 'generate-mesh', charged);
      return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200), refunded });
    }
  });

  // GET /api/forge/mesh-status/:jobId — owner-bound poll, no charge.
  router.get('/mesh-status/:jobId', auth, async (req, res) => {
    const jobId = String(req.params.jobId || '');
    if (!/^[A-Za-z0-9-]+$/.test(jobId)) return res.status(400).json({ ok: false, error: 'invalid jobId' });
    const cached = jobs.get(jobId);
    if (!cached || cached.owner !== req.userId) {
      return res.status(404).json({ ok: false, error: 'job not found' });
    }
    if (!falKey()) return res.status(503).json({ ok: false, error: 'FAL_KEY not configured' });
    try {
      const data = await falJson(`${FAL_QUEUE}/${cached.model}/requests/${jobId}`, { method: 'GET' });
      const status = data.status || 'UNKNOWN';
      if (status === 'COMPLETED') {
        const out = data.output || {};
        const glbUrl = (out.model_mesh && out.model_mesh.url) || out.model_url
          || (out.model_urls && (out.model_urls.glb || out.model_urls.fbx)) || null;
        const previewUrl = (out.video && out.video.url) || null;
        cached.status = 'COMPLETED'; cached.glbUrl = glbUrl; cached.previewUrl = previewUrl;
        return res.json({ ok: true, status: 'COMPLETED', glbUrl, previewUrl, plotId: cached.plotId, agentName: cached.agentName });
      }
      if (status === 'FAILED') {
        cached.status = 'FAILED';
        return res.json({ ok: false, status: 'FAILED', error: 'fal job failed' });
      }
      return res.json({ ok: true, status, jobId });
    } catch (e) {
      return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200) });
    }
  });

  function loadBodies() {
    try { return JSON.parse(fs.readFileSync(bodiesFile, 'utf8')); } catch (_) { return {}; }
  }
  function saveBodies(obj) {
    fs.mkdirSync(path.dirname(bodiesFile), { recursive: true });
    const tmp = bodiesFile + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, bodiesFile);
  }

  // GET /api/forge/agent-bodies — status of all 7 agent bodies.
  router.get('/agent-bodies', auth, (req, res) => {
    const bodies = loadBodies();
    const agents = Object.entries(AGENT_DEFS).map(([id, def]) => {
      const b = bodies[id] || {};
      return {
        id, name: def.name, title: def.title, color: def.color,
        status: b.glbUrl ? 'COMPLETED' : (b.jobId ? (b.jobStatus || 'QUEUED') : 'PENDING'),
        glbUrl: b.glbUrl || null, previewUrl: b.previewUrl || null,
        jobId: b.jobId || null, updatedAt: b.updatedAt || null,
      };
    });
    res.json({ ok: true, agents });
  });

  // POST /api/forge/agent-body/:agentId — kick off body generation (metered).
  router.post('/agent-body/:agentId', auth, limit, json, async (req, res) => {
    const agentId = String(req.params.agentId || '');
    const def = AGENT_DEFS[agentId];
    if (!def) return res.status(404).json({ ok: false, error: 'Unknown agentId. Valid: ' + Object.keys(AGENT_DEFS).join(', ') });
    const bodies = loadBodies();
    const existing = bodies[agentId];
    if (existing && existing.glbUrl && !req.query.force) {
      return res.json({ ok: true, already: true, agentId, glbUrl: existing.glbUrl });
    }
    if (existing && existing.jobId && !existing.glbUrl && !req.query.force) {
      return res.json({ ok: true, queued: true, agentId, jobId: existing.jobId });
    }
    const charged = await charge(req, res, 'agent-body');
    if (!charged) return;
    try {
      const flux = await falJson(`${FAL_DIRECT}/fal-ai/flux/schnell`, {
        method: 'POST',
        body: JSON.stringify({ prompt: def.fluxPrompt, image_size: 'square_hd', num_images: 1 }),
      });
      const imageUrl = flux.images && flux.images[0] && flux.images[0].url;
      if (!imageUrl) throw new Error('FLUX returned no image');
      const trellis = await falJson(`${FAL_QUEUE}/fal-ai/trellis`, {
        method: 'POST',
        body: JSON.stringify({ image_url: imageUrl, simplify: 0.95, texture_size: 1024 }),
      });
      const jobId = trellis.request_id;
      if (!jobId || !/^[A-Za-z0-9-]+$/.test(String(jobId))) throw new Error('TRELLIS returned no request_id');
      bodies[agentId] = { jobId: String(jobId), jobStatus: 'QUEUED', imageUrl, glbUrl: null, previewUrl: null, updatedAt: Date.now() };
      saveBodies(bodies);
      jobs.set(String(jobId), { ts: Date.now(), owner: req.userId, model: 'fal-ai/trellis', type: 'trellis', agentId, status: 'QUEUED', glbUrl: null, previewUrl: null });
      return res.json({ ok: true, agentId, jobId: String(jobId), imageUrl, status: 'QUEUED', chargedSparks: charged.price });
    } catch (e) {
      const refunded = await refund(req, 'agent-body', charged);
      return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200), refunded });
    }
  });

  // POST /api/forge/agent-body/:agentId/complete — poll fal + persist GLB (no spend).
  router.post('/agent-body/:agentId/complete', auth, json, async (req, res) => {
    const agentId = String(req.params.agentId || '');
    if (!AGENT_DEFS[agentId]) return res.status(404).json({ ok: false, error: 'Unknown agentId' });
    const bodies = loadBodies();
    const b = bodies[agentId];
    if (!b || !b.jobId) return res.status(400).json({ ok: false, error: 'No active job for this agent — call POST /agent-body/:id first' });
    if (b.glbUrl) return res.json({ ok: true, already: true, glbUrl: b.glbUrl });
    if (!falKey()) return res.status(503).json({ ok: false, error: 'FAL_KEY not configured' });
    try {
      const data = await falJson(`${FAL_QUEUE}/fal-ai/trellis/requests/${encodeURIComponent(b.jobId)}`, { method: 'GET' });
      if (data.status !== 'COMPLETED') return res.json({ ok: false, status: data.status || 'UNKNOWN' });
      const out = data.output || {};
      const glbUrl = (out.model_mesh && out.model_mesh.url) || null;
      const previewUrl = (out.video && out.video.url) || null;
      if (!glbUrl) return res.status(502).json({ ok: false, error: 'COMPLETED but no GLB url in response' });
      bodies[agentId] = { ...b, glbUrl, previewUrl, jobStatus: 'COMPLETED', updatedAt: Date.now() };
      saveBodies(bodies);
      return res.json({ ok: true, agentId, glbUrl, previewUrl });
    } catch (e) {
      return res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200) });
    }
  });

  router._jobs = jobs; // test seam only
  return router;
}

module.exports = { makeForgeMeshRouter, AGENT_DEFS };
