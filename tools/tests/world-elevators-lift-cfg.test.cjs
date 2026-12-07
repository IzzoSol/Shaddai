const assert = require('assert'), vm = require('vm'), fs = require('fs');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const mkEl = () => Object.assign({ style: {}, textContent: '', appendChild() { } }, { getContext: () => ({ fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', fillRect() { }, strokeRect() { }, fillText() { }, save() { }, restore() { }, translate() { }, rotate() { } }), width: 0, height: 0 });
const ctx = { console, THREE, performance, document: { createElement: () => mkEl(), body: { appendChild() { } } } }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-elevators.js', 'utf8'), ctx);
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function mk() {
  const scene = new THREE.Scene();
  const playerPos = { x: 0, y: 0, z: 0 };
  const api = ctx.buildWorldElevators({ THREE, scene, layout: { sectors: [] }, playerPos, getGroundY: () => 0 });
  return { api, scene, playerPos };
}
const BASE = { padX: 10, padZ: -20, baseY: 5, lowY: 5.08, highY: 200, colorHex: 0x00ffcc };
const lift = (cfg) => mk().api._buildCustomLift(cfg);
const refused = (cfg) => { const r = mk(); const before = r.api.platforms.length; let p = null, threw = null; try { p = r.api._buildCustomLift(cfg); } catch (e) { threw = e; } assert.strictEqual(p, null, 'hostile cfg must return null, got ' + JSON.stringify(p && { lowY: p.lowY, highY: p.highY })); assert.strictEqual(threw, null, 'hostile cfg must not throw: ' + (threw && threw.message)); assert.strictEqual(r.api.platforms.length, before, 'refused build must register nothing'); };
const tick = (api, sec, dt) => { for (let i = 0; i < sec / (dt || 0.05); i++) api.update(dt || 0.05, i * (dt || 0.05)); };

t('hook: _buildCustomLift is exposed on the API (world-mobs _mobs/_hit precedent)', () => {
  assert.strictEqual(typeof mk().api._buildCustomLift, 'function');
});
t('construction: stub layout builds exactly the 2 grand lifts, opposite phase', () => {
  const r = mk();
  assert.strictEqual(r.api.platforms.length, 2);
  const a = r.api.platforms[0], b = r.api.platforms[1];
  assert.strictEqual(a.code, 'GRAND-A'); assert.strictEqual(b.code, 'GRAND-B');
  assert.strictEqual(a.lowY, 0.08); assert.strictEqual(a.highY, 200);
  assert.strictEqual(a.yNorm, 0); assert.strictEqual(a.dir, 1); assert.strictEqual(a.curPos.y, 0.08);
  assert.strictEqual(b.yNorm, 1); assert.strictEqual(b.dir, -1); assert.strictEqual(b.curPos.y, 200);
});
t('refused: null / non-object cfg', () => {
  [null, undefined, 'x', 42, true].forEach(c => refused(c));
});
t('refused: empty cfg (no geometry at all)', () => { refused({}); });
t('refused: bad padX / padZ (NaN, string, out of world)', () => {
  [NaN, '120', 1e308, 2001, -2001, undefined].forEach(v => refused(Object.assign({}, BASE, { padX: v })));
  [NaN, '0', 1e308, -2001].forEach(v => refused(Object.assign({}, BASE, { padZ: v })));
});
t('refused: bad baseY (NaN, undefined, out of range)', () => {
  [NaN, undefined, 1e308, 1001, -101].forEach(v => refused(Object.assign({}, BASE, { baseY: v })));
});
t('refused: bad lowY/highY (NaN, huge, inverted, degenerate)', () => {
  refused(Object.assign({}, BASE, { lowY: NaN }));
  refused(Object.assign({}, BASE, { highY: NaN }));
  refused(Object.assign({}, BASE, { lowY: 1e308, highY: 1e308 }));
  refused(Object.assign({}, BASE, { lowY: 200, highY: 0 }));
  refused(Object.assign({}, BASE, { lowY: 100, highY: 100 }));
  refused(Object.assign({}, BASE, { lowY: '5', highY: 200 }));
});
t('refused: bad stops (NaN entry, descending, flat, too short, non-array, huge)', () => {
  refused(Object.assign({}, BASE, { stops: [5.08, NaN, 200] }));
  refused(Object.assign({}, BASE, { stops: [200, 100, 5.08] }));
  refused(Object.assign({}, BASE, { stops: [5.08, 5.08, 200] }));
  refused(Object.assign({}, BASE, { stops: [5.08] }));
  refused(Object.assign({}, BASE, { stops: [] }));
  refused(Object.assign({}, BASE, { stops: 'x' }));
  refused(Object.assign({}, BASE, { stops: [5.08, 51, 1e308] }));
  refused(Object.assign({}, BASE, { stops: [5.08, '51', 200] }));
});
t('refused: bad colHeight (NaN, zero, negative, huge)', () => {
  [NaN, 0, -5, 1e308, 501, '54'].forEach(v => refused(Object.assign({}, BASE, { colHeight: v })));
});
t('refused: bad startYNorm (NaN, out of [0,1], string)', () => {
  [NaN, -0.1, 1.1, 1e308, '0.5'].forEach(v => refused(Object.assign({}, BASE, { startYNorm: v })));
});
t('refused: bad startDir (0, 5, string)', () => {
  [0, 5, -2, '1', NaN].forEach(v => refused(Object.assign({}, BASE, { startDir: v })));
});
t('refused: bad pauses (NaN, negative, near-forever, over cap)', () => {
  [NaN, -1, 1e308, 61, '3.6'].forEach(v => refused(Object.assign({}, BASE, { stopPause: v })));
  [NaN, -1, 1e308, 61].forEach(v => refused(Object.assign({}, BASE, { startPause: v })));
});
t('valid: grand-A-style 2-point lift spawns exact', () => {
  const p = lift({ padX: 120, padZ: 0, baseY: 0, lowY: 0.08, highY: 200, colorHex: 0x27e0ff, startYNorm: 0, startDir: 1 });
  assert(p, 'must build');
  assert.strictEqual(p.lowY, 0.08); assert.strictEqual(p.highY, 200);
  assert.strictEqual(p.yNorm, 0); assert.strictEqual(p.dir, 1);
  assert.strictEqual(p.curPos.x, 120); assert.strictEqual(p.curPos.y, 0.08); assert.strictEqual(p.curPos.z, 0);
  assert.strictEqual(p.pauseT, 1.6); assert.strictEqual(p.stopPause, 1.6);
  assert.strictEqual(p.stops, null); assert.strictEqual(p.curStop, 0); assert.strictEqual(p.segNorm, 0);
  assert.strictEqual(p.columns[0].group.children[0].geometry.parameters.height, 202.2); // default colHeight (200-0)+2.2
  assert(p.columns.every(c => c.group.children.every(m => isFinite(m.position.y))), 'columns finite');
});
t('valid: grand-B-style lift spawns at the top, opposite phase', () => {
  const p = lift({ padX: -120, padZ: 0, baseY: 0, lowY: 0.08, highY: 200, colorHex: 0x27e0ff, startYNorm: 1, startDir: -1 });
  assert(p, 'must build');
  assert.strictEqual(p.curPos.y, 200); assert.strictEqual(p.yNorm, 1); assert.strictEqual(p.dir, -1);
});
t('valid: unified multi-stop lift spawns exact, stops copied not aliased', () => {
  const stops = [5.08, 51, 200];
  const p = lift(Object.assign({}, BASE, { stops, stopPause: 3.6, colHeight: 54 }));
  assert(p, 'must build');
  assert.strictEqual(p.lowY, 5.08); assert.strictEqual(p.highY, 200);
  assert.deepStrictEqual(p.stops, [5.08, 51, 200]);
  assert.strictEqual(p.stopPause, 3.6); assert.strictEqual(p.pauseT, 1.6);
  assert.strictEqual(p.curStop, 0); assert.strictEqual(p.segNorm, 0); assert.strictEqual(p.curPos.y, 5.08);
  assert.strictEqual(p.columns[0].group.children[0].geometry.parameters.height, 54);
  stops[1] = 999; assert.deepStrictEqual(p.stops, [5.08, 51, 200], 'mutating caller stops must not move the lift');
});
t('valid: boundary values accepted (startYNorm 1, pauses 60, colHeight 500, 16 stops)', () => {
  const stops = []; for (let i = 0; i < 16; i++) stops.push(10 + i * 10);
  const p = lift({ padX: 0, padZ: 0, baseY: 0, lowY: 0, highY: 160, stops, stopPause: 60, startPause: 60, colHeight: 500, startYNorm: 1, startDir: -1 });
  assert(p, 'must build');
  assert.strictEqual(p.stops.length, 16); assert.strictEqual(p.stopPause, 60); assert.strictEqual(p.pauseT, 60);
});
t('valid: locked lift accepted with the intentional 1e9 park', () => {
  const p = lift(Object.assign({}, BASE, { locked: true }));
  assert(p, 'must build');
  assert.strictEqual(p.locked, true); assert.strictEqual(p.pauseT, 1e9);
});
t('valid: 2-point lift travels after dwell (grand-A timing)', () => {
  const r = mk();
  const p = r.api._buildCustomLift({ padX: 120, padZ: 0, baseY: 0, lowY: 0.08, highY: 200, colorHex: 0x27e0ff, startYNorm: 0, startDir: 1 });
  tick(r.api, 1); assert.strictEqual(p.yNorm, 0, 'still dwelling at 1 s');
  tick(r.api, 9); assert(p.yNorm > 0.5 && p.yNorm < 1, 'rising at 10 s, yNorm ' + p.yNorm);
  assert(p.curPos.y > 100 && p.curPos.y < 200, 'pad mid-run, y ' + p.curPos.y);
  tick(r.api, 6); assert.strictEqual(p.yNorm, 1, 'docked at top at 16 s'); assert.strictEqual(p.curPos.y, 200);
});
t('valid: multi-stop lift dwells at each floor in sequence', () => {
  const r = mk();
  const p = r.api._buildCustomLift(Object.assign({}, BASE, { stops: [5.08, 51, 200], stopPause: 3.6, colHeight: 54 }));
  tick(r.api, 2); assert(p.curPos.y > 5.08 && p.curPos.y < 51, 'travelling 0->1 at 2 s, y ' + p.curPos.y);
  tick(r.api, 3); assert.strictEqual(p.curStop, 1, 'arrived floor 1 by 5 s'); assert(p.pauseT > 0, 'dwelling at floor 1');
  assert.strictEqual(p.curPos.y, 51, 'pad level with floor 1 while dwelling');
  tick(r.api, 7); assert.strictEqual(p.curStop, 1, 'still on segment 1->2 at 12 s');
  assert(p.curPos.y > 51 && p.curPos.y < 200, 'travelling 1->2 at 12 s, y ' + p.curPos.y);
  tick(r.api, 8); assert.strictEqual(p.curStop, 2, 'arrived top floor by 20 s'); assert.strictEqual(p.curPos.y, 200);
});
t('valid: construction grand lifts travel in opposite phase', () => {
  const r = mk();
  const a = r.api.platforms[0], b = r.api.platforms[1];
  tick(r.api, 10);
  assert(a.yNorm > 0.5 && b.yNorm < 0.5, 'A rising while B descending at 10 s (A ' + a.yNorm.toFixed(2) + ' / B ' + b.yNorm.toFixed(2) + ')');
});
console.log(pass + ' passed');
