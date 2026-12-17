'use strict';
/**
 * tools/tests/townsfolk-glb.test.cjs — townsfolk body-mode guard (2026-11-27).
 * Default spawn stays procedural bots; GLB NPC bodies are opt-in (?townsfolk=glb|mixed or o.mode),
 * capped, distance-gated, and fall back to bots on failure. Runs world-townsfolk.js against stubs.
 * Run: node tools/tests/townsfolk-glb.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(name, fn) { return Promise.resolve().then(fn).then(() => { pass++; console.log('  ok  ' + name); }).catch((e) => { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); }); }

const SRC = fs.readFileSync(path.join(ROOT, 'public/world-townsfolk.js'), 'utf8');
const PM = 7 / 1.8;

function makeWorld(opts) {
  opts = opts || {};
  const rafCbs = [];
  const sandbox = {
    console, setTimeout, Promise, Math, Object, location: { search: opts.search || '' },
    requestAnimationFrame: (cb) => { rafCbs.push(cb); return rafCbs.length; },
    cancelAnimationFrame: () => {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);

  function FakeGroup() { this.children = []; this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.rotation = { y: 0 }; this.scale = { v: 1, setScalar(s) { this.v = s; } }; this.visible = true; this.name = ''; }
  FakeGroup.prototype.add = function (c) { this.children.push(c); };
  FakeGroup.prototype.traverse = function (fn) { fn(this); this.children.forEach((c) => c.traverse && c.traverse(fn)); };
  FakeGroup.prototype.updateMatrixWorld = function () {};

  function skinnedScene() {
    const bones = [
      { name: 'Hips', matrixWorld: { elements: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 1] } },
      { name: 'Head', matrixWorld: { elements: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.65, 0, 1] } },
      { name: 'LeftToeBase', matrixWorld: { elements: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.04, 0, 1] } },
    ];
    const mesh = { isMesh: true, isSkinnedMesh: true, skeleton: { bones }, traverse(fn) { fn(this); }, updateMatrixWorld() {} };
    const g = new FakeGroup(); g.children = [mesh];
    return g;
  }
  const THREE = {
    Group: FakeGroup, LoopOnce: 1,
    AnimationMixer: function () { this.clipAction = () => ({ play() {}, reset() { return this; }, setLoop() {}, crossFadeTo() {}, time: 0 }); this.update = () => {}; this.stopAllAction = () => {}; },
  };
  sandbox.WorldBotBodies = { build: (T, kind) => { const g = new FakeGroup(); return { root: g, clips: { idle: { duration: 2 }, wave: { duration: 1 } } }; } };
  const loads = [];
  function FakeLoader() {}
  FakeLoader.prototype.setMeshoptDecoder = function () {};
  FakeLoader.prototype.setDRACOLoader = function () {};
  FakeLoader.prototype.load = function (url, ok, _p, err) {
    loads.push(url);
    if (opts.failGlb) { err(new Error('stub 404')); return; }
    ok({ scene: skinnedScene(), animations: [{ name: 'idle', duration: 2.5 }, { name: 'walk', duration: 1 }] });
  };
  const scene = new FakeGroup(); scene.remove = () => {};
  const stations = ['grid', 'void', 'desert', 'volcano', 'forest', 'suburb', 'meadow', 'ocean', 'darkforest', 'arctic']
    .map((r, i) => ({ realm: r, onRing: true, group: { position: { x: i * 10000 * PM, z: 0 }, rotation: { y: 0 } } }));
  const api = sandbox.buildWorldTownsfolk({
    THREE, GLTFLoader: FakeLoader, cloneSkinned: (s) => s, scene,
    transit: { stations }, heightAt: () => 0,
    getPlayer: () => ({ x: 0, z: 54 * PM }), // at the grid hall-steps post
    mode: opts.mode, mobileLite: opts.mobileLite, glbCap: opts.glbCap,
  });
  return { api, loads, tick: (t) => { const cb = rafCbs.shift(); if (cb) cb(t); }, sandbox };
}
const flush = () => new Promise((r) => setImmediate(r));

(async () => {
  await test('default mode spawns bots, loads no GLB', async () => {
    const w = makeWorld({});
    assert.strictEqual(w.api.mode, 'bots');
    w.tick(16); await flush();
    assert.ok(w.api.stats().spawned >= 1, 'bot spawned');
    assert.strictEqual(w.loads.length, 0, 'no GLB loads in default mode');
    assert.strictEqual(w.api.stats().glbLoaded, 0);
  });
  await test('glb mode spawns a rigged NPC body at the post', async () => {
    const w = makeWorld({ mode: 'glb' });
    w.tick(16); await flush(); await flush();
    assert.ok(w.loads.length >= 1, 'GLB load attempted');
    assert.ok(/\/assets\/npcs\/(warrior|mage|scout|engineer|explorer|gabi|gaeli)\.glb/.test(w.loads[0]), 'loads a catalog NPC: ' + w.loads[0]);
    assert.ok(w.api.stats().glbLoaded >= 1, 'GLB NPC spawned (both grid posts are in range)');
    assert.strictEqual(w.api.stats().glbFailed, 0);
  });
  await test('glb load failure falls back to the bot body', async () => {
    const w = makeWorld({ mode: 'glb', failGlb: true });
    w.tick(16); await flush(); await flush();
    assert.ok(w.api.stats().glbFailed >= 1, 'GLB failure counted');
    assert.strictEqual(w.api.stats().glbLoaded, 0);
    assert.ok(w.api.stats().spawned >= 1, 'bot fallback spawned');
  });
  await test('mixed mode marks every second post GLB', async () => {
    const w = makeWorld({ mode: 'mixed' });
    const glbPosts = w.api.posts.filter((p) => p.useGlb).length;
    assert.ok(glbPosts > 0 && glbPosts < w.api.posts.length, 'mixed split: ' + glbPosts + '/' + w.api.posts.length);
  });
  await test('mobile-lite caps GLB spawns at 2', async () => {
    const w = makeWorld({ mode: 'glb', mobileLite: true });
    assert.strictEqual(w.api.stats().glbCap, 2);
  });
  await test('desktop caps GLB spawns at 8', async () => {
    const w = makeWorld({ mode: 'glb', mobileLite: false });
    assert.strictEqual(w.api.stats().glbCap, 8);
  });
  await test('body shelf catalog lists the 7 rigged NPC bodies', async () => {
    const w = makeWorld({});
    assert.strictEqual(JSON.stringify(w.sandbox.TOWNSFOLK_GLB_BODIES), JSON.stringify(['warrior', 'mage', 'scout', 'engineer', 'explorer', 'gabi', 'gaeli']));
    w.sandbox.TOWNSFOLK_GLB_BODIES.forEach((n) => assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/npcs', n + '.glb')), n + '.glb served'));
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
