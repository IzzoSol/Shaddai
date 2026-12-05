'use strict';
/**
 * tools/tests/world-user-worlds.test.cjs — the 3D host seam for Shaddai Worlds
 * (public/world-user-worlds.js): realm handoff payload -> island plan -> THREE build.
 * Pure helpers run in a vm sandbox; build() runs against the real three.cjs.
 * Run: node tools/tests/world-user-worlds.test.cjs < /dev/null  (exits non-zero on failure)
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
const SRC = fs.readFileSync(path.join(ROOT, 'public', 'world-user-worlds.js'), 'utf8');
const sandbox = { console, Promise, Math, JSON };
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox);
const W = sandbox.WorldUserWorlds;

let pass = 0, fail = 0;
function test(name, fn) {
  try { const r = fn(); if (r && r.then) return r.then(() => { pass++; console.log('  ok  ' + name); }, (e) => { fail++; console.log('  FAIL ' + name + ' — ' + e.message); });
    pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); }
}

const GW = 48, GH = 32;
function makeRealm() {
  const g = new Array(GW * GH).fill('0');
  for (let y = 0; y < GH; y++) g[y * GW + 10] = '3';            // river
  for (let x = 0; x < GW; x++) g[16 * GW + x] = '7';            // path
  g[16 * GW + 10] = '7';                                        // bridge cell
  for (let y = 4; y < 10; y++) for (let x = 20; x < 28; x++) g[y * GW + x] = '1'; // forest
  g[20 * GW + 30] = '8'; g[20 * GW + 31] = '8'; g[21 * GW + 30] = '8';           // village
  g[6 * GW + 40] = '6'; g[6 * GW + 41] = '6';                                     // peaks
  g[24 * GW + 24] = '2';                                                          // flowers
  const legend = [['meadow', 0], ['forest', 1], ['flowers', 0], ['water', -1], ['sand', 0], ['hills', 2], ['mountain', 4], ['path', 0], ['village', 1]]
    .map((b, i) => ({ ink: i, biome: b[0], height: b[1] }));
  return {
    worldId: 'w_test', name: 'Test Vale', gridW: GW, gridH: GH, grid: g.join(''),
    stamps: [{ kind: 'campfire', x: 24, y: 18 }, { kind: 'lighthouse', x: 9, y: 9 }],
    seed: 424242, cellMeters: 4, spawn: { x: 24, y: 18 }, biomeLegend: legend,
    features: { bridges: [{ x: 10, y: 16 }], riverCount: 1, longestRiver: 31, villageClusters: 1, peaks: 1 },
  };
}

(async () => {
  await test('planWorld is deterministic and places dressing by biome', () => {
    const a = W.planWorld(makeRealm()), b = W.planWorld(makeRealm());
    assert.strictEqual(JSON.stringify(a.trees), JSON.stringify(b.trees), 'same seed -> same trees');
    assert.strictEqual(JSON.stringify(a.houses), JSON.stringify(b.houses), 'same seed -> same houses');
    assert.strictEqual(a.houses.length, 3, 'one house per village cell');
    assert.ok(a.trees.length >= 96, 'forest cells grow 2-4 trees each, got ' + a.trees.length);
    assert.strictEqual(JSON.stringify(a.bridges), JSON.stringify([{ x: 10, y: 16, axis: 'v' }]));
    assert.strictEqual(a.widthM, 192); assert.strictEqual(a.depthM, 128);
  });

  await test('heightAtLocal: water below base, bridge deck walkable, outside is null', () => {
    const p = W.planWorld(makeRealm());
    const river = p.heightAtLocal((10 - 23.5) * 4, (5 - 15.5) * 4);
    assert.ok(river < 0, 'river cell sits below the island base, got ' + river);
    const deck = p.heightAtLocal((10 - 23.5) * 4, (16 - 15.5) * 4);
    assert.ok(deck >= W.DECK_M - 1e-9, 'bridge deck is walkable height, got ' + deck);
    assert.strictEqual(p.heightAtLocal(9999, 0), null, 'outside the island returns null');
    const peak = p.heightAtLocal((40 - 23.5) * 4, (6 - 15.5) * 4);
    assert.ok(peak > 3, 'peak cell rises well above base, got ' + peak);
  });

  await test('findBridges matches the server rule', () => {
    const realm = makeRealm(); delete realm.features;
    const p = W.planWorld(realm);
    assert.strictEqual(JSON.stringify(p.bridges), JSON.stringify([{ x: 10, y: 16, axis: 'v' }]), 'client rule finds the same bridge');
  });

  await test('build() grows terrain, water, dressing and stamps in real THREE', () => {
    const built = W.build(THREE, makeRealm(), { origin: { x: 1000, z: -2000 }, baseY: 12, unitsPerMeter: 3.889 });
    const names = [];
    built.group.traverse((o) => { if (o.name) names.push(o.name); });
    for (const want of ['user-world-terrain', 'user-world-water', 'user-world-canopies', 'user-world-houses', 'user-world-bridge', 'user-world-stamp-campfire', 'user-world-stamp-lighthouse'])
      assert.ok(names.includes(want), 'missing ' + want);
    const h = built.heightAt(built.spawn.x, built.spawn.z);
    assert.ok(h != null && isFinite(h), 'spawn has ground height');
    assert.strictEqual(built.heightAt(0, 0), null, 'far from the island returns null');
    assert.ok(built.bounds.halfW > 300, 'island spans hundreds of realm units');
  });

  await test('findWaterSpot picks open water inside the rim, refuses dry rings', () => {
    const sea = 0;
    const wet = (x, z) => (Math.hypot(x, z) > 800 ? -5 : 10);
    const spot = W.findWaterSpot(wet, sea, 4000, 200);
    assert.ok(spot && Math.hypot(spot.x, spot.z) > 800, 'found a water spot');
    const dry = () => 10;
    assert.strictEqual(W.findWaterSpot(dry, sea, 4000, 200), null, 'no water -> null, never a land spot');
  });

  await test('fetchRealm surfaces the ticket gate instead of bypassing it', async () => {
    const fake402 = () => Promise.resolve({ status: 402, json: () => Promise.resolve({ ok: false, error: 'TICKET_REQUIRED', quote: { priceSparks: 10 } }) });
    const denied = await W.fetchRealm('w_x', { fetch: fake402, userId: 'buyer2' });
    assert.strictEqual(denied.ok, false);
    assert.strictEqual(denied.error, 'TICKET_REQUIRED');
    assert.strictEqual(denied.quote.priceSparks, 10);
    const fakeOk = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ ok: true, realm: { worldId: 'w_x' } }) });
    const ok = await W.fetchRealm('w_x', { fetch: fakeOk });
    assert.strictEqual(ok.ok, true);
    assert.strictEqual(ok.realm.worldId, 'w_x');
  });

  console.log('world-user-worlds: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})();
