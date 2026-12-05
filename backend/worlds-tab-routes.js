'use strict';
/**
 * worlds-tab-routes.js — Shaddai Worlds tab: user-created worlds with Sparks tickets.
 *
 * Flow: Draw (ink grid + stamps) -> Grow (server biome summary + seed) -> Walk.
 * Creator economy (standing rules): the creator sets the ticket price in Sparks;
 * a ticket sale pays the creator 80% and the platform keeps 20% (Israel ruling
 * 2026-11-30, world tickets only — the 95/5 split elsewhere is unchanged);
 * cost is shown before charge; paid tickets require an explicit PayBox
 * approval flag from the client approval step.
 * No platform price is invented here — price 0 means a free world.
 *
 *   GET  /api/worlds-tab/gallery            -> published worlds (public)
 *   GET  /api/worlds-tab/mine               -> my worlds (signed in)
 *   POST /api/worlds-tab/worlds             -> create draft {name, grid, stamps, ticketPriceSparks}
 *   POST /api/worlds-tab/worlds/:id/publish -> publish (PIKADON audit must pass)
 *   GET  /api/worlds-tab/worlds/:id         -> world record + canWalk (owner/ticket/free)
 *   POST /api/worlds-tab/worlds/:id/ticket  -> {payboxApproved} buy/claim a ticket
 *
 * Public records never carry a raw account id (owner_ref hash only).
 * Money path: EconomyService spendSparks/grantSparks only, idempotent keys.
 */
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { JsonStore } = require('./lib/json-store');

const UID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const GRID_W = 48, GRID_H = 32, GRID_LEN = GRID_W * GRID_H;
const INKS = ['meadow', 'forest', 'flowers', 'water', 'sand', 'hills', 'mountain', 'path', 'village'];
const STAMP_KINDS = ['campfire', 'windmill', 'tent', 'lighthouse'];
const CREATOR_SHARE = 0.80; // world tickets: creator 80%, platform 20% (Israel 2026-11-30)
const PLATFORM_SHARE = 0.20;

function ownerRef(userId) {
  return 'owner:' + crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 10);
}
function worldId(owner, name, grid) {
  return 'w_' + crypto.createHash('sha256').update(owner + '|' + name + '|' + grid + '|' + Date.now()).digest('hex').slice(0, 14);
}
function seedFor(grid) {
  return parseInt(crypto.createHash('sha256').update(grid).digest('hex').slice(0, 8), 16);
}
function validGrid(grid) {
  return typeof grid === 'string' && grid.length === GRID_LEN && /^[0-8]+$/.test(grid);
}
function validStamps(stamps) {
  if (!Array.isArray(stamps) || stamps.length > 24) return false;
  return stamps.every((s) => s && STAMP_KINDS.includes(s.kind) &&
    Number.isInteger(s.x) && Number.isInteger(s.y) && s.x >= 0 && s.x < GRID_W && s.y >= 0 && s.y < GRID_H);
}
const INK_HEIGHT = { meadow: 0, forest: 1, flowers: 0, water: -1, sand: 0, hills: 2, mountain: 4, path: 0, village: 1 };
// Grown-world features, derived deterministically from the ink grid:
// bridges (path cells crossing water), rivers (water components), village
// clusters and peaks (connected components). Original rules, no randomness.
function growFeatures(grid) {
  const at = (x, y) => (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) ? -1 : Number(grid[y * GRID_W + x]);
  const bridges = [];
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    if (at(x, y) !== 7) continue; // path ink
    const crossH = at(x - 1, y) === 3 && at(x + 1, y) === 3;
    const crossV = at(x, y - 1) === 3 && at(x, y + 1) === 3;
    const waterN = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter((v) => v === 3).length;
    if (crossH || crossV || waterN >= 2) bridges.push({ x, y });
  }
  function components(ink) {
    const seen = new Set(); const sizes = [];
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      const key = y * GRID_W + x;
      if (at(x, y) !== ink || seen.has(key)) continue;
      let size = 0; const stack = [[x, y]]; seen.add(key);
      while (stack.length) {
        const [cx, cy] = stack.pop(); size++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy, nk = ny * GRID_W + nx;
          if (at(nx, ny) === ink && !seen.has(nk)) { seen.add(nk); stack.push([nx, ny]); }
        }
      }
      sizes.push(size);
    }
    return sizes;
  }
  const waterComps = components(3);
  const villageComps = components(8);
  const peakComps = components(6);
  return {
    bridges,
    riverCount: waterComps.length,
    longestRiver: waterComps.length ? Math.max(...waterComps) : 0,
    villageClusters: villageComps.length,
    largestVillage: villageComps.length ? Math.max(...villageComps) : 0,
    peaks: peakComps.length,
  };
}
function growSummary(grid) {
  const counts = {};
  for (const ch of grid) { const k = INKS[Number(ch)]; counts[k] = (counts[k] || 0) + 1; }
  const present = INKS.filter((k) => counts[k]);
  const dominant = present.slice().sort((a, b) => counts[b] - counts[a])[0] || 'meadow';
  const heights = present.map((k) => INK_HEIGHT[k]);
  const f = growFeatures(grid);
  return {
    counts, seed: seedFor(grid), cells: GRID_LEN,
    biomes: present, dominantBiome: dominant,
    waterShare: Math.round(((counts.water || 0) / GRID_LEN) * 1000) / 1000,
    forestShare: Math.round(((counts.forest || 0) / GRID_LEN) * 1000) / 1000,
    elevationRange: [Math.min(...heights), Math.max(...heights)],
    villageCells: counts.village || 0,
    bridges: f.bridges.length, riverCount: f.riverCount, longestRiver: f.longestRiver,
    villageClusters: f.villageClusters, peaks: f.peaks,
  };
}
// Realm handoff: the payload the 3D realm host consumes to grow this world in
// the full realm (grid + seed + spawn + biome legend). Spawn prefers the first
// campfire stamp, else the walkable cell nearest the centre.
function realmHandoff(w) {
  const camp = (w.stamps || []).find((s) => s.kind === 'campfire');
  let spawn = camp ? { x: camp.x, y: camp.y } : null;
  if (!spawn) {
    let best = null, bestD = Infinity;
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      const v = Number(w.grid[y * GRID_W + x]);
      if (v === 3 || v === 6) continue;
      const d = Math.hypot(x - GRID_W / 2, y - GRID_H / 2);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
    spawn = best || { x: GRID_W / 2, y: GRID_H / 2 };
  }
  return {
    worldId: w.id, name: w.name, gridW: GRID_W, gridH: GRID_H, grid: w.grid, stamps: w.stamps || [],
    seed: w.summary.seed, cellMeters: 4, spawn,
    biomeLegend: INKS.map((k, i) => ({ ink: i, biome: k, height: INK_HEIGHT[k] })),
    features: growFeatures(w.grid),
    summary: w.summary,
  };
}
// PIKADON audit hook: structural + content checks on a world before publish.
function pikadonAudit(world) {
  const checks = [];
  const name = String(world.name || '');
  checks.push({ id: 'name-length', ok: name.trim().length >= 2 && name.length <= 48, detail: 'name 2-48 chars' });
  checks.push({ id: 'name-charset', ok: !/[<>{}]|https?:|www\./i.test(name), detail: 'no markup or links in name' });
  checks.push({ id: 'grid-valid', ok: validGrid(world.grid), detail: 'grid is 48x32 ink cells' });
  checks.push({ id: 'stamps-valid', ok: validStamps(world.stamps || []), detail: 'stamps known + in bounds' });
  checks.push({ id: 'price-valid', ok: Number.isFinite(world.ticketPriceSparks) && world.ticketPriceSparks >= 0 && world.ticketPriceSparks <= 100000, detail: 'ticket price 0-100000 Sparks' });
  const ok = checks.every((c) => c.ok);
  return { status: ok ? 'passed' : 'flagged', checks, at: new Date().toISOString(), by: 'PIKADON' };
}
function creatorEarns(priceSparks) {
  const units = Math.round(priceSparks * 100);
  return Math.floor(units * CREATOR_SHARE) / 100;
}
function platformKeeps(priceSparks) {
  const units = Math.round(priceSparks * 100);
  return (units - Math.floor(units * CREATOR_SHARE)) / 100;
}

function makeWorldsTabRouter(opts) {
  opts = opts || {};
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, 'data'), 'worlds-tab.json'), { worlds: {}, tickets: {} });
  const economy = opts.economy || require('./economy-service').getDefault();
  const r = express.Router();
  r.use(express.json({ limit: '16kb' }));
  const uidOf = (req) => (req.userId && UID_RE.test(String(req.userId)) ? String(req.userId) : null);

  function pub(w, uid, data) {
    const walk = data ? canWalk(data, w, uid) : (uid === w.owner || w.ticketPriceSparks === 0);
    return {
      id: w.id, name: w.name, owner_ref: ownerRef(w.owner), published: !!w.published,
      ticketPriceSparks: w.ticketPriceSparks, creatorEarnsSparks: creatorEarns(w.ticketPriceSparks),
      platformKeepsSparks: platformKeeps(w.ticketPriceSparks), creatorShare: CREATOR_SHARE,
      summary: w.summary, audit: { status: w.audit.status, at: w.audit.at },
      sharePath: '/?world=' + w.id, createdAt: w.createdAt, sales: w.sales || 0,
      earnedSparks: Math.round((w.sales || 0) * creatorEarns(w.ticketPriceSparks) * 100) / 100,
      canWalk: walk, enterPath: '/SHADDAI-WORLD-3D.html?world=' + w.id,
      mine: uid === w.owner,
    };
  }
  function canWalk(data, w, uid) {
    if (!uid) return w.ticketPriceSparks === 0 && w.published;
    if (uid === w.owner) return true;
    if (w.ticketPriceSparks === 0) return !!w.published;
    return !!(data.tickets[w.id] && data.tickets[w.id][uid]);
  }

  r.get('/gallery', async (req, res) => {
    const data = store._read();
    const uid = uidOf(req);
    const worlds = Object.values(data.worlds).filter((w) => w.published).map((w) => pub(w, uid, data));
    res.json({ ok: true, worlds });
  });

  r.get('/mine', async (req, res) => {
    const uid = uidOf(req); if (!uid) return res.status(401).json({ ok: false, error: 'sign in required' });
    const data = store._read();
    res.json({ ok: true, worlds: Object.values(data.worlds).filter((w) => w.owner === uid).map((w) => pub(w, uid, data)) });
  });

  r.post('/worlds', async (req, res) => {
    const uid = uidOf(req); if (!uid) return res.status(401).json({ ok: false, error: 'sign in required' });
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 64);
    const price = Math.round(Number(b.ticketPriceSparks || 0) * 10) / 10;
    if (!validGrid(b.grid)) return res.status(400).json({ ok: false, error: 'grid must be 48x32 ink cells' });
    if (!validStamps(b.stamps || [])) return res.status(400).json({ ok: false, error: 'invalid stamps' });
    if (!Number.isFinite(price) || price < 0 || price > 100000) return res.status(400).json({ ok: false, error: 'ticket price 0-100000 Sparks' });
    const w = {
      id: worldId(uid, name, b.grid), owner: uid, name, grid: b.grid, stamps: b.stamps || [],
      ticketPriceSparks: price, published: false, sales: 0,
      summary: growSummary(b.grid), createdAt: new Date().toISOString(),
    };
    w.audit = pikadonAudit(w);
    await store.withLock(async (d) => { d.worlds[w.id] = w; });
    res.json({ ok: true, world: pub(w, uid) });
  });

  r.post('/worlds/:id/publish', async (req, res) => {
    const uid = uidOf(req); if (!uid) return res.status(401).json({ ok: false, error: 'sign in required' });
    let out;
    await store.withLock(async (d) => {
      const w = d.worlds[req.params.id];
      if (!w) { out = { code: 404, body: { ok: false, error: 'world not found' } }; return; }
      if (w.owner !== uid) { out = { code: 403, body: { ok: false, error: 'not your world' } }; return; }
      w.audit = pikadonAudit(w);
      if (w.audit.status !== 'passed') { out = { code: 409, body: { ok: false, error: 'PIKADON audit flagged this world', audit: w.audit } }; return; }
      w.published = true;
      out = { code: 200, body: { ok: true, world: pub(w, uid, d) } };
    });
    res.status(out.code).json(out.body);
  });

  r.get('/worlds/:id', async (req, res) => {
    const uid = uidOf(req);
    const data = store._read(); const w = data.worlds[req.params.id];
    if (!w || (!w.published && uid !== w.owner)) return res.status(404).json({ ok: false, error: 'world not found' });
    res.json({ ok: true, world: { ...pub(w, uid, data), grid: w.grid, stamps: w.stamps }, canWalk: canWalk(data, w, uid) });
  });

  r.post('/worlds/:id/ticket', async (req, res) => {
    const uid = uidOf(req); if (!uid) return res.status(401).json({ ok: false, error: 'sign in required' });
    const data0 = store._read(); const w0 = data0.worlds[req.params.id];
    if (!w0 || !w0.published) return res.status(404).json({ ok: false, error: 'world not found' });
    const quote = { priceSparks: w0.ticketPriceSparks, creatorEarnsSparks: creatorEarns(w0.ticketPriceSparks), platformKeepsSparks: platformKeeps(w0.ticketPriceSparks), creatorShare: CREATOR_SHARE };
    if (uid === w0.owner) return res.json({ ok: true, ticket: { worldId: w0.id, free: true, reason: 'owner' }, quote });
    if (data0.tickets[w0.id] && data0.tickets[w0.id][uid]) return res.json({ ok: true, ticket: { worldId: w0.id, already: true }, quote });
    if (w0.ticketPriceSparks > 0) {
      if (!(req.body && req.body.payboxApproved === true)) {
        return res.status(402).json({ ok: false, error: 'PAYBOX_APPROVAL_REQUIRED', quote });
      }
      try {
        await economy.spendSparks(uid, w0.ticketPriceSparks, 'world-ticket', 'worldticket:' + w0.id + ':' + uid);
      } catch (e) {
        return res.status(402).json({ ok: false, error: 'INSUFFICIENT_SPARKS', quote });
      }
      const earns = creatorEarns(w0.ticketPriceSparks);
      if (earns > 0) await economy.grantSparks(w0.owner, earns, 'world-ticket-sale', 'worldticket-sale:' + w0.id + ':' + uid);
    }
    await store.withLock(async (d) => {
      d.tickets[w0.id] = d.tickets[w0.id] || {};
      if (!d.tickets[w0.id][uid]) { d.tickets[w0.id][uid] = { at: new Date().toISOString(), priceSparks: w0.ticketPriceSparks }; d.worlds[w0.id].sales = (d.worlds[w0.id].sales || 0) + 1; }
    });
    res.json({ ok: true, ticket: { worldId: w0.id, priceSparks: w0.ticketPriceSparks }, quote });
  });

  // 3D realm host seam: handoff payload for growing this world in the realm.
  // Grid-bearing payload requires walk access (owner / ticket / free world).
  r.get('/worlds/:id/realm', async (req, res) => {
    const uid = uidOf(req);
    const data = store._read(); const w = data.worlds[req.params.id];
    if (!w || (!w.published && uid !== w.owner)) return res.status(404).json({ ok: false, error: 'world not found' });
    if (!canWalk(data, w, uid)) return res.status(402).json({ ok: false, error: 'TICKET_REQUIRED', quote: { priceSparks: w.ticketPriceSparks, creatorEarnsSparks: creatorEarns(w.ticketPriceSparks), platformKeepsSparks: platformKeeps(w.ticketPriceSparks) } });
    res.json({ ok: true, realm: realmHandoff(w) });
  });

  return r;
}

module.exports = { makeWorldsTabRouter, pikadonAudit, growSummary, growFeatures, creatorEarns, platformKeeps, realmHandoff, CREATOR_SHARE, PLATFORM_SHARE, validGrid, validStamps, GRID_W, GRID_H, INKS, STAMP_KINDS };
