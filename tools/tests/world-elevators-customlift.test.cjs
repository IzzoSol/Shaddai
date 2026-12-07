const assert = require('assert'), vm = require('vm'), fs = require('fs');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : (() => { })), set: () => true });
const elStub = () => ({ getContext: () => ctx2d, width: 0, height: 0, style: {} });
const ctx = { console, THREE, performance, document: { createElement: elStub, body: { appendChild() { } } } };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-elevators.js', 'utf8'), ctx);
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function mk(sectors) {
  const scene = new THREE.Scene();
  const playerPos = { x: 0, y: 0, z: 0 };
  const api = ctx.buildWorldElevators({ THREE, scene, layout: { sectors: sectors || [], roads: [] }, playerPos, getGroundY: () => 0 });
  return { api, scene, playerPos };
}
const BASE = { code: 'T', padX: 10, padZ: 10, baseY: 0, lowY: 0.08, highY: 200, colorHex: 0x00ffcc, label: 'T', destLabel: 'D', rideLabel: 'R' };
const cfg = (over) => Object.assign({}, BASE, over);
const tick = (api, sec, dt) => { for (let i = 0; i < sec / (dt || 0.05); i++) api.update(dt || 0.05, 0); };
const railHeight = (p) => p.columns[0].group.children[0].geometry.parameters.height;
const finitePlatform = (p) => Number.isFinite(p.curPos.x) && Number.isFinite(p.curPos.y) && Number.isFinite(p.curPos.z)
  && Number.isFinite(p.lowY) && Number.isFinite(p.highY) && Number.isFinite(p.yNorm) && Number.isFinite(p.pauseT)
  && (!p.stops || p.stops.every(Number.isFinite));

t('control: constructor builds the 2 grand lifts, all finite', () => {
  const { api } = mk();
  assert.strictEqual(api.platforms.length, 2, '2 grand lifts, got ' + api.platforms.length);
  const codes = api.platforms.map(p => p.code).sort();
  assert.strictEqual(codes.join(','), 'GRAND-A,GRAND-B'); // join, not deepStrictEqual: vm-realm arrays fail it on prototype
  api.platforms.forEach(p => {
    assert(finitePlatform(p), 'grand lift finite: ' + p.code);
    assert(p.lowY < p.highY, 'lowY < highY');
    assert(p.dir === 1 || p.dir === -1, 'dir is +-1');
  });
  const a = api.platforms.find(p => p.code === 'GRAND-A');
  assert.strictEqual(a.yNorm, 0); assert.strictEqual(a.dir, 1);
  const b = api.platforms.find(p => p.code === 'GRAND-B');
  assert.strictEqual(b.yNorm, 1); assert.strictEqual(b.dir, -1);
});

t('control: one sector builds its multi-stop building lift with exact fields', () => {
  const { api } = mk([{ code: 'NEXUS', pos: [300, 0], color: 0x00ffcc }]);
  assert.strictEqual(api.platforms.length, 3, '2 grand + 1 building lift, got ' + api.platforms.length);
  const lift = api.platforms.find(p => p.code === 'NEXUS-LIFT');
  assert(lift, 'NEXUS-LIFT registered');
  assert.strictEqual(JSON.stringify(lift.stops), '[0.08,46,200]'); // JSON, not deepStrictEqual: vm-realm array
  assert.strictEqual(lift.lowY, 0.08); assert.strictEqual(lift.highY, 200);
  assert.strictEqual(lift.stopPause, 3.6);
  assert.strictEqual(railHeight(lift), 54, 'colHeight BUILD_LIFT+8 = 54');
  assert(finitePlatform(lift));
});

t('hook: _buildCustomLift is exposed on the API', () => {
  const { api } = mk();
  assert.strictEqual(typeof api._buildCustomLift, 'function');
});

t('valid 2-point lift: exact fields, then moves after the dwell', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  const p = api._buildCustomLift(cfg({ code: 'V2' }));
  assert(p, 'valid lift builds');
  assert.strictEqual(api.platforms.length, n0 + 1);
  assert.strictEqual(p.lowY, 0.08); assert.strictEqual(p.highY, 200);
  assert.strictEqual(p.stops, null); assert.strictEqual(p.yNorm, 0); assert.strictEqual(p.dir, 1);
  assert.strictEqual(p.pauseT, 1.6); assert.strictEqual(p.stopPause, 1.6);
  assert.strictEqual(p.curPos.y, 0.08); assert.strictEqual(railHeight(p), 202.2, 'default colHeight = span + 2.2');
  assert(finitePlatform(p));
  tick(api, 2); assert(p.curPos.y > 0.08, 'lift rises after dwell, y=' + p.curPos.y);
});

t('valid multi-stop lift: exact fields, rides stop to stop', () => {
  const { api } = mk();
  const p = api._buildCustomLift(cfg({ code: 'VMS', stops: [0.08, 100, 200], stopPause: 3.6, colHeight: 54 }));
  assert(p, 'valid multi-stop lift builds');
  assert.strictEqual(JSON.stringify(p.stops), '[0.08,100,200]');
  assert.strictEqual(p.curStop, 0); assert.strictEqual(p.segNorm, 0);
  assert.strictEqual(p.stopPause, 3.6); assert.strictEqual(railHeight(p), 54);
  tick(api, 20); // ~19.4 s to dock at the top stop, still dwelling there at 20 s
  assert.strictEqual(p.curStop, 2, 'reached the top stop, curStop=' + p.curStop);
  assert.strictEqual(p.curPos.y, 200, 'docked exactly on the top floor');
  assert(finitePlatform(p));
});

t('refused: NaN / 1e308 / string stops return null and add no platform', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [
    [0.08, NaN, 200], [0.08, 1e308, 200], [0.08, Infinity, 200], [0.08, '100', 200],
    [NaN, 100, 200], [0.08, 100, -1e308], [0.08], [0.08, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700],
  ].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg({ code: 'BAD', stops: bad })) === null, true, 'refused stops=' + JSON.stringify(bad));
  });
  assert.strictEqual(api.platforms.length, n0, 'no platform added');
});

t('refused: descending / flat / duplicate stops return null', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [[200, 100, 0.08], [0.08, 200, 100], [0.08, 100, 100], [100, 100, 200], [0.08, 0.08, 200]].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg({ code: 'BAD', stops: bad })) === null, true, 'refused stops=' + JSON.stringify(bad));
  });
  assert.strictEqual(api.platforms.length, n0);
});

t('refused: bad span — NaN / 1e308 / inverted / equal lowY/highY', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [
    { lowY: NaN }, { highY: NaN }, { lowY: 1e308 }, { highY: 1e308 },
    { lowY: '0.08' }, { highY: '200' }, { lowY: 200, highY: 0.08 }, { lowY: 100, highY: 100 },
    { lowY: -200 }, { highY: 2000 },
  ].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg(Object.assign({ code: 'BAD' }, bad))) === null, true, 'refused ' + JSON.stringify(bad));
  });
  assert.strictEqual(api.platforms.length, n0);
});

t('refused: bad pad/base positions — NaN / Infinity / 1e308 / string', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [
    { padX: NaN }, { padX: 1e308 }, { padX: '10' }, { padZ: Infinity }, { padZ: -1e308 },
    { baseY: NaN }, { baseY: 1e308 }, { padX: undefined }, { padZ: null },
  ].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg(Object.assign({ code: 'BAD' }, bad))) === null, true, 'refused ' + JSON.stringify(bad));
  });
  assert.strictEqual(api.platforms.length, n0);
});

t('refused: bad colHeight — NaN / 1e308 / zero / negative / string', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [NaN, 1e308, Infinity, 0, -5, '54'].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg({ code: 'BAD', colHeight: bad })) === null, true, 'refused colHeight=' + String(bad));
  });
  assert.strictEqual(api.platforms.length, n0);
});

t('control: colHeight null means default (module-wide != null convention)', () => {
  const { api } = mk();
  const p = api._buildCustomLift(cfg({ code: 'DEF', colHeight: null }));
  assert(p, 'null colHeight builds with the default');
  assert.strictEqual(railHeight(p), 202.2, 'default colHeight = span + 2.2');
});

t('refused: bad phase/timing — startYNorm / startDir / stopPause / startPause', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [
    { startYNorm: NaN }, { startYNorm: 1e308 }, { startYNorm: 2 }, { startYNorm: -0.5 }, { startYNorm: '0' },
    { startDir: 0 }, { startDir: 2 }, { startDir: -2 }, { startDir: '1' }, { startDir: true },
    { stopPause: NaN }, { stopPause: 1e308 }, { stopPause: -1 }, { stopPause: '3.6' },
    { startPause: NaN }, { startPause: 1e308 }, { startPause: -1 },
  ].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(cfg(Object.assign({ code: 'BAD' }, bad))) === null, true, 'refused ' + JSON.stringify(bad));
  });
  // boundary pins: the edges of each range ARE accepted
  assert(api._buildCustomLift(cfg({ code: 'EDGE', startYNorm: 1, startDir: -1, stopPause: 0, startPause: 0 })), 'edges accepted');
  assert(api._buildCustomLift(cfg({ code: 'EDGE2', startYNorm: 0, stopPause: 600, startPause: 600 })), '600 s pause accepted');
  assert.strictEqual(api.platforms.length, n0 + 2, 'only the 2 edge lifts added');
});

t('refused: non-object cfg returns null instead of throwing', () => {
  const { api } = mk(); const n0 = api.platforms.length;
  [null, undefined, 42, 'x', true, []].forEach(bad => {
    assert.strictEqual(api._buildCustomLift(bad) === null, true, 'refused cfg=' + String(bad));
  });
  assert.strictEqual(api.platforms.length, n0);
});

t('refused calls keep prior state: valid lift still rides, everything finite', () => {
  const { api } = mk();
  const good = api._buildCustomLift(cfg({ code: 'KEEP' }));
  assert(good, 'valid lift builds');
  const n0 = api.platforms.length;
  const snap = JSON.stringify({ lowY: good.lowY, highY: good.highY, y: good.curPos.y, dir: good.dir, pauseT: good.pauseT });
  const bads = [
    cfg({ code: 'B', stops: [0.08, NaN, 200] }), cfg({ code: 'B', highY: 1e308 }),
    cfg({ code: 'B', colHeight: NaN }), cfg({ code: 'B', startYNorm: NaN }),
    cfg({ code: 'B', startDir: 0 }), cfg({ code: 'B', stopPause: 1e308 }),
    cfg({ code: 'B', stops: [200, 100, 0.08] }), null,
  ];
  bads.forEach(b => assert.strictEqual(api._buildCustomLift(b) === null, true, 'refused bad cfg'));
  assert.strictEqual(api.platforms.length, n0, 'no platform added by refused calls');
  assert.strictEqual(JSON.stringify({ lowY: good.lowY, highY: good.highY, y: good.curPos.y, dir: good.dir, pauseT: good.pauseT }), snap, 'valid lift untouched');
  tick(api, 5);
  api.platforms.forEach(p => assert(finitePlatform(p), 'all platforms finite after refused calls + ticks: ' + p.code));
  assert(good.curPos.y > 0.08, 'valid lift still rides, y=' + good.curPos.y);
});

console.log(pass + ' passed');
