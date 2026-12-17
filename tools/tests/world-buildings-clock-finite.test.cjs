'use strict';
/**
 * tools/tests/world-buildings-clock-finite.test.cjs — finite seams for the
 * buildings update clock (2026-12-04 buildings slice): a bad frame time must
 * not poison the agent-building presentation or the lounge live screens.
 * Baseline faults: update(NaN/Infinity) NaNed spinner rotations + landmark /
 * trim opacities; _screenTick(Infinity) set lastDraw=Infinity so ticker
 * scroll + gallery cycle died for the session; _screenFetchCat(Infinity)
 * set the category clock to Infinity so it never refetched, while NaN
 * defeated the 60 s throttle entirely; accents updateFire(NaN) NaNed the
 * shared flame colour. Valid times keep the exact old behaviour.
 * Run: node tools/tests/world-buildings-clock-finite.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const ctx2d = () => new Proxy({}, {
  get(t, p) {
    if (p in t) return t[p];
    if (p === 'measureText') return () => ({ width: 10 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop() {} });
    return () => {};
  },
  set(t, p, v) { t[p] = v; return true; },
});
const el = () => ({ style: {}, width: 512, height: 256, appendChild() {}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [], getContext: () => ctx2d() });
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
global.Image = class { constructor() { setTimeout(() => { if (this.onerror) this.onerror(); }, 0); } };
let fetchCount = 0;
global.fetch = () => { fetchCount++; return Promise.resolve({ ok: true, json: async () => ({}) }); };
const THREE = require('./_three.cjs');
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-buildings.js'));
const Acc = require(path.join(ROOT, 'public/world-building-accents.js'));

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const settle = () => new Promise((r) => setTimeout(r, 10));

(async () => {
  const scene = new THREE.Scene();
  const B = global.buildWorldBuildings(THREE, scene, global.WORLD_LAYOUT, () => 23.34, null, null);
  await B.whenReady;
  const S = global.__nexusScreens;
  assert.ok(S && S.lounges.length > 0 && typeof S.tick === 'function' && typeof S.fetchCat === 'function', 'screen state not exposed');

  // ── fetch throttle: valid behaviour first ──────────────────────────────
  S.fetchCat('news', 100); await settle();
  const c1 = fetchCount;
  S.fetchCat('news', 120); await settle();
  test('valid 60s throttle still holds', () => assert.strictEqual(fetchCount, c1));

  S.fetchCat('news', Infinity); await settle();
  const c2 = fetchCount;
  S.fetchCat('news', 100000); await settle();
  test('Infinity fetch time does not poison the category clock', () => {
    assert.strictEqual(c2, c1, 'Infinity frame must not fire a fetch');
    assert.ok(fetchCount > c2, 'category must refetch on a later valid time');
  });

  S.fetchCat('fear', NaN); await settle();
  const c3 = fetchCount;
  S.fetchCat('fear', NaN); await settle();
  test('NaN fetch time fires nothing and defeats no throttle', () => assert.strictEqual(fetchCount, c3));

  // ── screen tick: scroll + gallery survive bad frames ───────────────────
  const lg = S.lounges.find((l) => l.screens.some((s) => s.kind === 'news'));
  global._playerPos = { x: lg.pos.x, y: 23.34, z: lg.pos.z };
  const news = lg.screens.find((s) => s.kind === 'news');
  S.tick(200);
  const sc1 = news.scroll || 0;
  test('valid tick scrolls the ticker', () => assert.ok(sc1 > 0));
  S.tick(Infinity); S.tick(NaN);
  S.tick(300);
  test('ticker still scrolls after Infinity/NaN frames', () => assert.ok((news.scroll || 0) > sc1, 'scroll stuck at ' + news.scroll));

  const gl = S.lounges.find((l) => l.screens.some((s) => s.kind === 'gallery'));
  global._playerPos = { x: gl.pos.x, y: 23.34, z: gl.pos.z };
  const gal = gl.screens.find((s) => s.kind === 'gallery');
  S.tick(400); await settle();
  const gi1 = gal.gIdx || 0;
  S.tick(Infinity); S.tick(NaN);
  S.tick(410); await settle();
  test('gallery still cycles after Infinity/NaN frames', () => assert.notStrictEqual(gal.gIdx || 0, gi1));

  // ── buildings update: spinners + opacities stay finite ─────────────────
  function nanCounts() {
    let rot = 0, op = 0;
    scene.traverse((o) => {
      if (o.rotation && !isFinite(o.rotation.y)) rot++;
      if (o.material && o.material.opacity !== undefined && !isFinite(o.material.opacity)) op++;
    });
    return { rot, op };
  }
  B.update(10);
  test('valid update leaves rotations/opacities finite', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  B.update(NaN);
  test('NaN update time does not NaN rotations/opacities', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  B.update(Infinity);
  test('Infinity update time does not NaN rotations/opacities', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  B.update(11);
  test('valid update still runs after bad frames', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  // bounded seam (2026-12-06): huge finite t overflowed t*1.6/t*1.8 into
  // sin(Infinity)=NaN opacities, and wedged the screen clocks at lastDraw=huge.
  B.update(1.5e308);
  test('huge finite update time does not NaN rotations/opacities', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  B.update(12);
  test('valid update still runs after a huge finite frame', () => {
    const n = nanCounts(); assert.strictEqual(n.rot + n.op, 0, JSON.stringify(n));
  });
  global._playerPos = { x: lg.pos.x, y: 23.34, z: lg.pos.z };
  S.tick(600);
  const scH = news.scroll || 0;
  S.tick(1e308); S.tick(700);
  test('ticker still scrolls after a huge finite tick', () => assert.ok((news.scroll || 0) > scH, 'scroll stuck at ' + news.scroll));
  S.fetchCat('news', 1e308); await settle();
  const cH = fetchCount;
  S.fetchCat('news', 800); await settle();
  test('huge finite fetch time does not wedge the category clock', () => assert.ok(fetchCount > cH, 'category must refetch on a later valid time'));

  // ── accents fire flicker ───────────────────────────────────────────────
  const g = Acc.buildBrazierGroup(THREE, 1.4);
  const fireMat = g.children[2].material;
  Acc.updateFire(1.0);
  const okR = fireMat.color.r;
  test('valid fire flicker is finite', () => assert.ok(isFinite(okR)));
  Acc.updateFire(NaN);
  test('NaN fire time keeps the last finite flame colour', () => assert.strictEqual(fireMat.color.r, okR));
  Acc.updateFire(Infinity);
  test('Infinity fire time keeps the last finite flame colour', () => assert.strictEqual(fireMat.color.r, okR));
  Acc.updateFire(2.0);
  test('valid fire time still flickers after bad frames', () => assert.ok(isFinite(fireMat.color.r)));
  Acc.updateFire(1e308);
  test('huge finite fire time keeps the flame colour finite', () => assert.ok(isFinite(fireMat.color.r), 'flame colour NaNed: ' + fireMat.color.r));
  Acc.updateFire(3.0);
  test('valid fire time still flickers after a huge finite frame', () => assert.ok(isFinite(fireMat.color.r)));

  console.log(`world-buildings-clock-finite: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('TEST ERROR', e); process.exit(2); });
