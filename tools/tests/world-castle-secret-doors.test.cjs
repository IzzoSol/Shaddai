/* world-castle-secret-doors.test.cjs — castle secret doors + realm keys (2026-11-28).
 * Locked secret doors serve no ground beyond their line (the 16 m riser blocks);
 * holding every named realm key opens them. Keys drop from realm camps through
 * the mobs loot path and persist through WorldGadgets ownership.
 * Run: node tools/tests/world-castle-secret-doors.test.cjs
 */
'use strict';
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '../..');
const THREE = require(path.join(root, 'tools/ual/node_modules/three/build/three.cjs'));
const U = 7 / 1.8;
let pass = 0;
const queue = [];
const t = (n, f) => { queue.push([n, f]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function gradStub() { return { addColorStop() { } }; }
function ctx2dStub() {
  const base = { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', fillRect() { }, strokeRect() { }, fillText() { }, beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, stroke() { }, fill() { }, save() { }, restore() { }, translate() { }, rotate() { }, createLinearGradient: gradStub, createRadialGradient: gradStub };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => { }), set: () => true });
}
function mkCtx(store) {
  const ctx = { console, THREE, performance, setTimeout, clearTimeout, Date, addEventListener() { }, removeEventListener() { },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    location: { search: '' },
    document: { createElement: () => ({ width: 0, height: 0, style: {}, id: '', textContent: '', appendChild() { }, setAttribute() { }, addEventListener() { }, querySelectorAll: () => [], getContext: ctx2dStub }), body: { appendChild() { } }, addEventListener() { }, querySelectorAll: () => [] },
    Navi: { toast: m => { ctx.__toasts.push(m); } }, __toasts: [] };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-gadgets.js'), 'utf8'), ctx);
  return ctx;
}

t('realm keys: 9 reward-only keys in the catalog, one per realm wedge, no price', () => {
  const ctx = mkCtx({});
  const G = ctx.WorldGadgets;
  assert.strictEqual(G.REALM_KEYS.length, 9);
  const layout = fs.readFileSync(path.join(root, 'public/world-layout.js'), 'utf8');
  G.REALM_KEYS.forEach(id => {
    const c = G.CATALOG.find(x => x.id === id);
    assert(c, id + ' in catalog');
    assert.strictEqual(c.rewardOnly, true, id + ' rewardOnly');
    assert(!('price' in c), id + ' has no price');
    assert(/Key$/.test(c.name), id + ' named as a key: ' + c.name);
  });
  ['void', 'desert', 'volcano', 'forest', 'suburb', 'meadow', 'ocean', 'darkforest', 'arctic'].forEach(r => {
    assert(G.REALM_KEYS.includes('key-' + r), 'key for realm ' + r);
    assert(layout.includes("id: '" + r + "'"), 'realm wedge exists in layout: ' + r);
  });
  assert(!G.buy('key-forest').ok, 'keys cannot be bought');
});

t('key grant persists through WorldGadgets ownership (reload keeps the key)', () => {
  const store = {};
  const ctx = mkCtx(store);
  assert(ctx.WorldGadgets.grant('key-forest', 1).ok);
  assert(ctx.WorldGadgets.has('key-forest'));
  assert(!ctx.WorldGadgets.grant('key-forest', 1).ok, 'second grant refused (already owned)');
  const ctx2 = mkCtx(store);   // fresh module over the same storage = reload
  assert(ctx2.WorldGadgets.has('key-forest'), 'key survives reload');
  assert(ctx2.WorldGadgets.owned().includes('key-forest'));
});

t('realm camp kill drops the key; pickup grants ownership; owned key stops dropping', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-mobs.js'), 'utf8'), ctx);
  const scene = new THREE.Scene(), P = { x: 0, z: 0 };
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 },
    getPlayer: () => ({ pos: P, alive: true }), nightFactor: () => 0,
    extraCamps: [{ id: 'forest-stalkers', kind: 'stalker', x: 0, z: -60 * U, n: 2, spread_m: 9, key: 'key-forest' }] });
  assert.strictEqual(mobs.camps().find(c => c.id === 'forest-stalkers').key, 'key-forest');
  const st = mobs._mobs().find(m => m.camp.id === 'forest-stalkers');
  P.x = st.x - 2 * U; P.z = st.z; mobs.update(0.05);
  const before = mobs.stats().activePickups;
  mobs.meleeHit({ x: P.x, z: P.z }, { x: 1, z: 0 }, 6 * U, 999);
  const keyPk = mobs.pickups().find(p => p.item === 'key-forest');
  assert(keyPk, 'key pickup dropped on kill');
  assert.strictEqual(keyPk.source, 'realm-key');
  P.x = keyPk.x; P.z = keyPk.z;
  for (let i = 0; i < 14; i++) mobs.update(0.05);
  assert(ctx.WorldGadgets.has('key-forest'), 'ownership landed from the pickup');
  assert(!mobs.pickups().some(p => p.item === 'key-forest'), 'pickup consumed only after grant');
  const st2 = mobs._mobs().find(m => m.camp.id === 'forest-stalkers' && !m.dead);
  P.x = st2.x - 2 * U; P.z = st2.z; mobs.update(0.05);
  mobs.meleeHit({ x: P.x, z: P.z }, { x: 1, z: 0 }, 6 * U, 999);
  assert(!mobs.pickups().some(p => p.item === 'key-forest'), 'no duplicate key drop once owned');
});

async function mkKeep() {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-layout.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-interiors.js'), 'utf8'), ctx);
  const scene = new THREE.Scene();
  const playerPos = new THREE.Vector3(0, 0, 0);
  const interiors = ctx.buildWorldInteriors({ THREE, scene, camera: new THREE.PerspectiveCamera(), controls: {}, playerPos, layout: ctx.WORLD_LAYOUT });
  interiors.enter('CASTLE');
  await sleep(300);   // enter completes through the fade timer
  const o = interiors.origin();
  assert(o, 'castle room entered');
  const hook = ctx.__groundHooks[ctx.__groundHooks.length - 1];
  const at = (lx, lz) => hook({ x: o.x + lx, z: o.z + lz });
  return { ctx, interiors, scene, o, at };
}

t('secret doors: locked boss vault + shortcut serve no ground; prompts name the missing keys', async () => {
  const r = await mkKeep();
  const D = r.ctx.__castleSecretDoors;
  assert(D, 'secret-door API exposed');
  assert.strictEqual(JSON.stringify(D.missing('boss-vault').sort()), JSON.stringify(['key-darkforest', 'key-void', 'key-volcano']));
  assert.strictEqual(JSON.stringify(D.missing('tunnel-shortcut')), JSON.stringify(['key-forest']));
  assert(/Darkforest Key/.test(D.promptText('boss-vault')) && /Deep Void Key/.test(D.promptText('boss-vault')) && /Emberfall Key/.test(D.promptText('boss-vault')), 'boss prompt names all missing keys: ' + D.promptText('boss-vault'));
  assert(/Quill Forest Key/.test(D.promptText('tunnel-shortcut')), 'shortcut prompt names its key');
  // walk the legal route to vault level, then probe the gated ground
  assert.strictEqual(r.at(28, -23), -16, 'east crypt floor');
  assert.strictEqual(r.at(28, -42), null, 'boss-vault annex blocked while locked');
  assert.strictEqual(r.at(0, -12), -16, 'tunnel floor at vault level');
  assert.strictEqual(r.at(0, 0), null, 'shortcut stair blocked while locked');
  assert(r.ctx.__toasts.some(m => /Sealed/.test(m)), 'locked approach toasted the key prompt: ' + JSON.stringify(r.ctx.__toasts));
});

t('secret doors: keys open them — annex and shortcut stair serve ground, slabs slide', async () => {
  const r = await mkKeep();
  const D = r.ctx.__castleSecretDoors, G = r.ctx.WorldGadgets;
  G.grant('key-forest', 1);
  assert(D.isOpen('tunnel-shortcut') && !D.isOpen('boss-vault'), 'forest key opens only the shortcut');
  assert.strictEqual(r.at(28, -23), -16);
  assert.strictEqual(r.at(0, -12), -16);
  assert.strictEqual(r.at(0, 0), -8, 'shortcut stair mid-height serves ground');
  assert.strictEqual(r.at(0, 7), -1, 'shortcut stair near hall level');
  assert.strictEqual(r.at(28, -42), null, 'boss vault still sealed without its three keys');
  G.grant('key-darkforest', 1); G.grant('key-void', 1);
  assert(!D.isOpen('boss-vault'), 'two of three keys is not enough');
  assert.strictEqual(JSON.stringify(D.missing('boss-vault')), JSON.stringify(['key-volcano']));
  G.grant('key-volcano', 1);
  assert(D.isOpen('boss-vault'), 'all three keys open the boss vault');
  assert.strictEqual(r.at(28, -42), -16, 'annex floor served once open');
  for (let i = 0; i < 40; i++) D.refresh();
  const boss = r.scene.getObjectByName('castle-secret-door-boss');
  const sc = r.scene.getObjectByName('castle-secret-door-shortcut');
  assert(boss && boss.position.y <= -9, 'boss slab sunk open: ' + (boss && boss.position.y));
  assert(sc && sc.position.x >= 6, 'shortcut slab slid open: ' + (sc && sc.position.x));
});

(async () => {
  for (const [n, f] of queue) {
    try { await f(); pass++; console.log('  ok  ' + n); }
    catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; }
  }
  console.log('world-castle-secret-doors: ' + pass + ' passed' + (process.exitCode ? ' (FAILURES)' : ''));
})();
