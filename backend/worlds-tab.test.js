'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { makeWorldsTabRouter, pikadonAudit, creatorEarns, platformKeeps, realmHandoff, growSummary, growFeatures, GRID_W, GRID_H } = require('./worlds-tab-routes');

function grid(fill) { return String(fill).repeat(GRID_W * GRID_H); }
function fakeEconomy() {
  const bal = { creator1: 0, buyer1: 1000, buyer2: 5 };
  const seen = new Set();
  return {
    bal,
    async spendSparks(u, amt, reason, key) {
      if (seen.has(key)) return { replayed: true };
      if ((bal[u] || 0) < amt) throw new Error('INSUFFICIENT');
      bal[u] -= amt; seen.add(key); return { replayed: false };
    },
    async grantSparks(u, amt, reason, key) {
      if (seen.has(key)) return { replayed: true };
      bal[u] = (bal[u] || 0) + amt; seen.add(key); return { replayed: false };
    },
  };
}
async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worlds-tab-'));
  const eco = fakeEconomy();
  const app = express();
  app.use((req, res, next) => { req.userId = req.headers['x-user-id'] || null; next(); });
  app.use('/api/worlds-tab', makeWorldsTabRouter({ dataDir: dir, economy: eco }));
  const srv = app.listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port + '/api/worlds-tab';
  return { srv, base, eco };
}
async function call(base, method, p, uid, body) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-user-id': uid } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
}

test('world tickets: creator earns 80%, platform keeps 20% (Israel 2026-11-30)', () => {
  assert.strictEqual(creatorEarns(10), 8);
  assert.strictEqual(platformKeeps(10), 2);
  assert.strictEqual(creatorEarns(0), 0);
  assert.strictEqual(platformKeeps(0), 0);
  assert.strictEqual(creatorEarns(25) + platformKeeps(25), 25, 'split conserves the ticket price');
});

test('grow summary reports biome variety; realm handoff spawns at campfire', () => {
  const g = grid(0).split(''); g[0] = '3'; g[1] = '6'; g[2] = '8';
  const s = growSummary(g.join(''));
  assert.strictEqual(s.dominantBiome, 'meadow');
  assert.deepStrictEqual(s.elevationRange, [-1, 4]);
  assert.ok(s.biomes.includes('water') && s.biomes.includes('mountain'));
  const h = realmHandoff({ id: 'w_x', grid: g.join(''), stamps: [{ kind: 'campfire', x: 5, y: 6 }], summary: s });
  assert.deepStrictEqual(h.spawn, { x: 5, y: 6 });
  assert.strictEqual(h.biomeLegend.length, 9);
});

test('PIKADON audit flags markup names, passes clean worlds', () => {
  const bad = pikadonAudit({ name: '<b>x</b>', grid: grid(0), stamps: [], ticketPriceSparks: 1 });
  assert.strictEqual(bad.status, 'flagged');
  const good = pikadonAudit({ name: 'Emerald Vale', grid: grid(0), stamps: [], ticketPriceSparks: 1 });
  assert.strictEqual(good.status, 'passed');
});

test('create -> publish -> ticket flow with PayBox gate and 80/20 split', async () => {
  const { srv, base, eco } = await boot();
  try {
    const created = await call(base, 'POST', '/worlds', 'creator1', { name: 'Emerald Vale', grid: grid(1), stamps: [{ kind: 'campfire', x: 3, y: 4 }], ticketPriceSparks: 10 });
    assert.strictEqual(created.status, 200);
    const id = created.json.world.id;
    assert.strictEqual(created.json.world.published, false);
    assert.ok(!JSON.stringify(created.json).includes('creator1'), 'no raw owner id in public record');

    const pub = await call(base, 'POST', '/worlds/' + id + '/publish', 'creator1');
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.json.world.published, true);

    const gallery = await call(base, 'GET', '/gallery', null);
    assert.strictEqual(gallery.json.worlds.length, 1);

    const noApproval = await call(base, 'POST', '/worlds/' + id + '/ticket', 'buyer1', {});
    assert.strictEqual(noApproval.status, 402);
    assert.strictEqual(noApproval.json.error, 'PAYBOX_APPROVAL_REQUIRED');
    assert.strictEqual(noApproval.json.quote.priceSparks, 10);
    assert.strictEqual(eco.bal.buyer1, 1000, 'no charge before approval');

    const bought = await call(base, 'POST', '/worlds/' + id + '/ticket', 'buyer1', { payboxApproved: true });
    assert.strictEqual(bought.status, 200);
    assert.strictEqual(eco.bal.buyer1, 990);
    assert.strictEqual(eco.bal.creator1, 8, 'creator earns 80% of 10');
    assert.strictEqual(bought.json.quote.platformKeepsSparks, 2, 'platform keeps 20%');

    const again = await call(base, 'POST', '/worlds/' + id + '/ticket', 'buyer1', { payboxApproved: true });
    assert.strictEqual(again.json.ticket.already, true);
    assert.strictEqual(eco.bal.buyer1, 990, 'idempotent: no double charge');

    const poor = await call(base, 'POST', '/worlds/' + id + '/ticket', 'buyer2', { payboxApproved: true });
    assert.strictEqual(poor.status, 402);
    assert.strictEqual(poor.json.error, 'INSUFFICIENT_SPARKS');

    const view = await call(base, 'GET', '/worlds/' + id, 'buyer1');
    assert.strictEqual(view.json.canWalk, true);
    const stranger = await call(base, 'GET', '/worlds/' + id, 'buyer2');
    assert.strictEqual(stranger.json.canWalk, false);

    const realmOk = await call(base, 'GET', '/worlds/' + id + '/realm', 'buyer1');
    assert.strictEqual(realmOk.status, 200);
    assert.deepStrictEqual(realmOk.json.realm.spawn, { x: 3, y: 4 }, 'spawn at campfire stamp');
    const realmDenied = await call(base, 'GET', '/worlds/' + id + '/realm', 'buyer2');
    assert.strictEqual(realmDenied.status, 402, 'realm handoff needs a ticket');
  } finally { srv.close(); }
});

test('grow features: bridges where paths cross rivers, village clusters, peaks', () => {
  const g = grid(0).split('');
  // vertical river at x=10, horizontal path at y=16 crossing it
  for (let y = 0; y < GRID_H; y++) g[y * GRID_W + 10] = '3';
  for (let x = 0; x < GRID_W; x++) g[16 * GRID_W + x] = '7';
  g[16 * GRID_W + 10] = '7'; // path cell in the river = bridge
  // two village clusters + one peak cluster
  g[2 * GRID_W + 2] = '8'; g[2 * GRID_W + 3] = '8'; g[20 * GRID_W + 30] = '8';
  g[5 * GRID_W + 40] = '6'; g[5 * GRID_W + 41] = '6';
  const f = growFeatures(g.join(''));
  assert.deepStrictEqual(f.bridges, [{ x: 10, y: 16 }]);
  assert.strictEqual(f.riverCount, 2, 'the bridge cell splits the river into two reaches');
  assert.strictEqual(f.longestRiver, 16);
  assert.strictEqual(f.villageClusters, 2);
  assert.strictEqual(f.largestVillage, 2);
  assert.strictEqual(f.peaks, 1);
  const s = growSummary(g.join(''));
  assert.strictEqual(s.bridges, 1);
  assert.strictEqual(s.villageClusters, 2);
  const h = realmHandoff({ id: 'w_y', name: 'River Vale', grid: g.join(''), stamps: [], summary: s });
  assert.deepStrictEqual(h.features.bridges, [{ x: 10, y: 16 }], 'handoff carries bridge features for the 3D host');
  assert.strictEqual(h.name, 'River Vale');
});

test('gallery carries canWalk + 3D enter path; owners see earned total', async () => {
  const { srv, base } = await boot();
  try {
    const created = await call(base, 'POST', '/worlds', 'creator1', { name: 'Ticket Vale', grid: grid(1), stamps: [], ticketPriceSparks: 10 });
    const id = created.json.world.id;
    await call(base, 'POST', '/worlds/' + id + '/publish', 'creator1');
    const anon = await call(base, 'GET', '/gallery', null);
    assert.strictEqual(anon.json.worlds[0].canWalk, false, 'paid world: no walk without ticket');
    assert.strictEqual(anon.json.worlds[0].enterPath, '/SHADDAI-WORLD-3D.html?world=' + id);
    await call(base, 'POST', '/worlds/' + id + '/ticket', 'buyer1', { payboxApproved: true });
    const buyerView = await call(base, 'GET', '/gallery', 'buyer1');
    assert.strictEqual(buyerView.json.worlds[0].canWalk, true, 'ticket holder can enter');
    const mine = await call(base, 'GET', '/mine', 'creator1');
    assert.strictEqual(mine.json.worlds[0].earnedSparks, 8, 'owner earned 80% of one 10-Spark ticket');
    assert.strictEqual(mine.json.worlds[0].canWalk, true, 'owner always walks');
  } finally { srv.close(); }
});

test('free worlds need no ticket; invalid grid rejected', async () => {
  const { srv, base } = await boot();
  try {
    const bad = await call(base, 'POST', '/worlds', 'creator1', { name: 'Bad', grid: '000', stamps: [], ticketPriceSparks: 0 });
    assert.strictEqual(bad.status, 400);
    const created = await call(base, 'POST', '/worlds', 'creator1', { name: 'Free Meadow', grid: grid(2), stamps: [], ticketPriceSparks: 0 });
    const id = created.json.world.id;
    await call(base, 'POST', '/worlds/' + id + '/publish', 'creator1');
    const view = await call(base, 'GET', '/worlds/' + id, 'buyer2');
    assert.strictEqual(view.json.canWalk, true);
  } finally { srv.close(); }
});
