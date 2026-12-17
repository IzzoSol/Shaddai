'use strict';
/**
 * city-deed-routes.js — city plot deeds: the dashboard-first claim path for city plots.
 * Sparks are closed-loop points (no cash-out); a deed is a server record only.
 *
 *   GET  /api/city-deeds/catalog -> { ok, pricing:{set}, counts, plots:[record] }   (public)
 *   GET  /api/city-deeds         -> { ok, deeds: { plotId: {owner_ref, claimed_at, record_ref, price_sparks} } } (public)
 *   GET  /api/city-deeds/mine    -> { ok, plots:[record] }                          (signed in)
 *   POST /api/city-deeds/buy {plotId} -> { ok, plot }  (signed in; 402 not enough Sparks,
 *        409 already claimed / not open, 503 PRICING_NOT_SET while no price is set)
 *
 * Two city plot sources, kept distinct and labelled on every record:
 *   city-ring : the designed district plots (grid-fabric-districts-v1.json). A plot whose pad
 *               overlaps a placed district building is an occupied parcel (state 'built',
 *               not claimable, occupant recorded); clear plots are open and claimable.
 *   city-sw   : the SW city plots (plots-v4.json) with their file states.
 * Town-home deeds (/api/home-deeds) and District 1 paper plots are separate systems and are
 * NOT merged into this catalog.
 *
 * Pricing: price = plot area (m2) x CITY_PLOT_PRICE_PER_M2_SPARKS. While that env value is
 * unset, price_sparks is null and /buy returns 503 without charging — no price is invented.
 *
 * Public records never carry a raw account id: owners appear as owner_ref (a short hash) and
 * deeds carry a record_ref. The raw owner id stays in the server-side store only.
 * Money path: EconomyService.spend() is the ONLY Sparks writer; idempotency key
 * 'citydeed:<plotId>:<userId>'; ownership check + spend + record run inside the store lock.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { JsonStore } = require('./lib/json-store');

const UID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DEFAULT_LAYOUT_FILE = path.join(PUBLIC_DIR, 'assets', 'world', 'grid-fabric-districts-v1.json');
const DEFAULT_SW_FILE = path.join(PUBLIC_DIR, 'assets', 'world', 'plots-v4.json');

function ownerRef(userId) {
  return 'owner:' + crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 10);
}
function recordRef(plotId, userId, claimedAt) {
  return 'rec:' + crypto.createHash('sha256').update(plotId + '|' + userId + '|' + claimedAt).digest('hex').slice(0, 16);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

// Occupied = the plot pad overlaps a placed district building footprint (centre distance
// below plot half-size + building half-length + 2 m). Returns the occupant item or null.
function occupantFor(plot, items) {
  const half = (plot.size_m || 70) / 2;
  for (const it of items) {
    const ih = (it.len_m || 24) / 2;
    if (Math.hypot(plot.x_m - it.x_m, plot.y_m - it.y_m) < half + ih + 2) return it;
  }
  return null;
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
  let t = ((px - x1) * dx + (py - y1) * dy) / l2; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
// Road-blocked = the plot pad crosses a road ribbon. The R1 band is saturated (no clear slot
// at strict clearances), so these plots stay visible but are not claimable until a layout rework.
function roadBlockedFor(plot, roads) {
  const half = (plot.size_m || 70) / 2;
  return (roads || []).some((r) => segDist(plot.x_m, plot.y_m, r.x0, r.y0, r.x1, r.y1) < half + (r.w || 24) / 2);
}

function buildCatalog(opts) {
  opts = opts || {};
  const layout = readJson(opts.layoutFile || DEFAULT_LAYOUT_FILE, { items: [], plots: [] });
  const sw = readJson(opts.swFile || DEFAULT_SW_FILE, { plots: [] });
  const out = [];
  for (const p of layout.plots || []) {
    const occ = occupantFor(p, layout.items || []);
    out.push({
      plotId: p.id, source: 'city-ring', zone: p.district || 'ring',
      x_m: p.x_m, y_m: p.y_m, w_m: p.size_m, d_m: p.size_m, area_m2: p.size_m * p.size_m,
      baseState: occ ? 'built' : 'open', occupant: occ ? (occ.key || occ.id || null) : null,
      roadBlocked: roadBlockedFor(p, layout.roads || []),
      fileOwner: null,
    });
  }
  for (const p of sw.plots || []) {
    out.push({
      plotId: p.plot_id, source: 'city-sw', zone: 'city-sw',
      x_m: p.x_m, y_m: p.y_m, w_m: p.w_m, d_m: p.d_m, area_m2: Math.round(p.w_m * p.d_m),
      baseState: p.state === 'empty' ? 'open' : (p.state || 'open'), occupant: null,
      fileOwner: p.owner_id || null,
    });
  }
  return out;
}

function makeCityDeedRouter(opts) {
  opts = opts || {};
  const _pp = opts.pricePerM2 != null ? Number(opts.pricePerM2) : Number(process.env.CITY_PLOT_PRICE_PER_M2_SPARKS);
  const pricePerM2 = _pp > 0 ? _pp : null; // PROPOSAL slot: null = no price set yet, /buy must not charge
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, 'data'), 'city-deeds.json'), { deeds: {} });
  const economy = opts.economy || require('./economy-service').getDefault();
  const catalog = opts.catalog || buildCatalog(opts);
  const byId = new Map(catalog.map((c) => [c.plotId, c]));
  const r = express.Router();
  r.use(express.json({ limit: '2kb' }));
  const uidOf = (req) => (req.userId && UID_RE.test(String(req.userId)) ? String(req.userId) : null);

  function priceFor(c) { return pricePerM2 == null ? null : Math.round(c.area_m2 * pricePerM2); }
  function record(c, deed) {
    return {
      plotId: c.plotId, source: c.source, zone: c.zone,
      x_m: c.x_m, y_m: c.y_m, w_m: c.w_m, d_m: c.d_m, area_m2: c.area_m2,
      state: deed ? 'claimed' : c.baseState,
      claimable: !deed && c.baseState === 'open' && !c.roadBlocked,
      road_blocked: !!c.roadBlocked,
      occupant: c.occupant,
      owner_ref: deed ? ownerRef(deed.owner) : (c.fileOwner ? ownerRef(c.fileOwner) : null),
      deed_kind: deed ? 'deed' : null,
      record_ref: deed ? deed.record_ref : null,
      claimed_at: deed ? deed.claimed_at : null,
      price_sparks: priceFor(c),
    };
  }

  r.get('/catalog', async (_req, res) => {
    const db = await store.read(); const deeds = db.deeds || {};
    const plots = catalog.map((c) => record(c, deeds[c.plotId]));
    const counts = { total: plots.length, open: 0, claimed: 0, built: 0, other: 0 };
    for (const p of plots) {
      if (p.state === 'open') counts.open++;
      else if (p.state === 'claimed') counts.claimed++;
      else if (p.state === 'built') counts.built++;
      else counts.other++;
    }
    res.json({ ok: true, pricing: { set: pricePerM2 != null }, counts, plots });
  });

  r.get('/', async (_req, res) => {
    const db = await store.read(); const out = {};
    Object.keys(db.deeds || {}).forEach((k) => {
      const d = db.deeds[k];
      out[k] = { owner_ref: ownerRef(d.owner), claimed_at: d.claimed_at, record_ref: d.record_ref, price_sparks: d.price_sparks };
    });
    res.json({ ok: true, deeds: out });
  });

  r.get('/mine', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const db = await store.read(); const deeds = db.deeds || {};
    const mine = catalog.filter((c) => deeds[c.plotId] && deeds[c.plotId].owner === u).map((c) => record(c, deeds[c.plotId]));
    res.json({ ok: true, plots: mine });
  });

  r.post('/buy', async (req, res) => {
    const u = uidOf(req); if (!u) return res.status(401).json({ ok: false, error: 'sign in first' });
    const plotId = String((req.body && req.body.plotId) || '');
    const c = byId.get(plotId);
    if (!c) return res.status(404).json({ ok: false, error: 'unknown plot' });
    const price = priceFor(c);
    if (price == null) return res.status(503).json({ ok: false, code: 'PRICING_NOT_SET', error: 'city plot pricing is not set yet' });
    try {
      const out = await store.withLock(async (db) => {
        db.deeds = db.deeds || {};
        const d = db.deeds[plotId];
        if (d && d.owner === u) return { replayed: true, deed: d };
        if (d) return { taken: true };
        if (c.baseState !== 'open' || c.roadBlocked) return { notOpen: true };
        await economy.spend(u, price, 'city_plot:' + plotId, 'citydeed:' + plotId + ':' + u, { refId: plotId });
        const claimedAt = new Date().toISOString();
        db.deeds[plotId] = { owner: u, claimed_at: claimedAt, price_sparks: price, area_m2: c.area_m2, record_ref: recordRef(plotId, u, claimedAt) };
        return { deed: db.deeds[plotId] };
      });
      if (out.taken) return res.status(409).json({ ok: false, error: 'this plot already has an owner' });
      if (out.notOpen) return res.status(409).json({ ok: false, error: 'this plot is not open', state: c.baseState });
      return res.json({ ok: true, replayed: !!out.replayed, plot: record(c, out.deed) });
    } catch (e) {
      if (e && e.code === 'INSUFFICIENT_FUNDS') return res.status(402).json({ ok: false, error: 'not enough Sparks (' + price + ' needed)' });
      if (e && e.code === 'VALIDATION') return res.status(400).json({ ok: false, error: e.message });
      return res.status(500).json({ ok: false, error: 'purchase failed' });
    }
  });

  return r;
}

module.exports = { makeCityDeedRouter, buildCatalog, occupantFor, roadBlockedFor, ownerRef, recordRef };
