const assert = require('assert'), vm = require('vm'), fs = require('fs');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const canvasStub = { getContext: () => ({ fillStyle: '', fillRect() { }, save() { }, restore() { }, translate() { }, rotate() { } }), width: 0, height: 0 };
const ctx = { console, THREE, performance, document: { createElement: () => Object.assign({}, canvasStub) } }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-mobs.js', 'utf8'), ctx);
const U = 7 / 1.8; let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const nowS = () => performance.now() / 1000;
function mk() {
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0 });
  ['hit', 'kill', 'shot', 'aggro'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs'); const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, list };
}
const near = (r, kind) => r.list().find(g => g.userData.kind === kind);
const tick = (r, sec, dt) => { for (let i = 0; i < sec / (dt || 0.05); i++) r.mobs.update(dt || 0.05); };

t('control: setScentless(60) and the gadget value 90 grant scent for ~that long', () => {
  const r = mk(); let ret = r.mobs.setScentless(60); assert(r.mobs.isScentless()); assert(Math.abs(ret - nowS() - 60) < 2, 'ret ~now+60, got ' + ret);
  const r2 = mk(); ret = r2.mobs.setScentless(90); assert(r2.mobs.isScentless()); assert(Math.abs(ret - nowS() - 90) < 2, 'ret ~now+90, got ' + ret);
});
t('cap: setScentless(600) is the max accepted; 601 and 1e308 are refused and leave the prior scent untouched', () => {
  const r = mk(); const ret60 = r.mobs.setScentless(60); assert(r.mobs.isScentless());
  assert.strictEqual(r.mobs.setScentless(1e308), ret60, '1e308 refused: scentUntil unchanged');
  assert(r.mobs.isScentless(), 'still scentless for the original 60 s');
  assert.strictEqual(r.mobs.setScentless(601), ret60, '601 refused');
  const r2 = mk(); const ret600 = r2.mobs.setScentless(600); assert(r2.mobs.isScentless()); assert(Math.abs(ret600 - nowS() - 600) < 2, '600 accepted');
  const r3 = mk(); assert.strictEqual(r3.mobs.setScentless(1e308), 0, 'no prior scent: refused 1e308 leaves scentUntil 0');
  assert(!r3.mobs.isScentless(), 'refused call grants no scent');
});
t('strict number: strings, objects, NaN, Infinity, zero and negatives are refused (no coercion, no poisoned state)', () => {
  const r = mk(); const ret60 = r.mobs.setScentless(60);
  ['90', {}, [], NaN, Infinity, -Infinity, 0, -5, true, null, undefined].forEach(bad => {
    assert.strictEqual(r.mobs.setScentless(bad), ret60, 'refused: ' + String(bad));
    assert(r.mobs.isScentless(), 'prior scent kept after refused ' + String(bad));
  });
  const r2 = mk();
  ['90', {}, NaN, Infinity, 0, -5].forEach(bad => { assert.strictEqual(r2.mobs.setScentless(bad), 0, 'no prior scent, refused: ' + String(bad)); assert(!r2.mobs.isScentless()); });
});
t('gameplay: refused 1e308 grants no cover — wolves still aggro at 30 m', () => {
  const r = mk(); const w = near(r, 'wolf'); r.mobs.setScentless(1e308); assert(!r.mobs.isScentless());
  r.P.x = w.position.x + 30 * U; r.P.z = w.position.z; r.mobs.update(0.05);
  assert(r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'wolf aggro at 30 m without scent');
});
t('gameplay: a valid 60 s scent still suppresses wolf aggro at 30 m (valid path unchanged)', () => {
  const r = mk(); const w = near(r, 'wolf'); r.mobs.setScentless(60); assert(r.mobs.isScentless());
  r.P.x = w.position.x + 30 * U; r.P.z = w.position.z; tick(r, 2);
  assert(!r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'scent-away: no aggro at 30 m');
});
t('setSafeFn: truthy non-functions are ignored (treated as no safeFn) — update() never throws', () => {
  const r = mk(); const w = near(r, 'wolf'); r.P.x = w.position.x + 30 * U; r.P.z = w.position.z;
  ['not-a-function', 42, {}, [], true].forEach(bad => {
    r.mobs.setSafeFn(bad); assert.doesNotThrow(() => r.mobs.update(0.05), 'update with safeFn=' + String(bad));
  });
  assert(r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'no safeFn: wolf still aggros at 30 m');
});
t('setSafeFn: null/undefined clear the safeFn; a real function is still honoured', () => {
  const r = mk(); const w = near(r, 'wolf'); r.P.x = w.position.x + 30 * U; r.P.z = w.position.z;
  r.mobs.setSafeFn(() => true); tick(r, 0.5); assert(!r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'safeFn true: pack aggro suppressed at 30 m');
  r.mobs.setSafeFn(null); r.events.length = 0; r.mobs.update(0.05);
  assert(r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'safeFn cleared: wolf aggros again');
  const r2 = mk(); const w2 = near(r2, 'wolf'); r2.P.x = w2.position.x + 30 * U; r2.P.z = w2.position.z;
  r2.mobs.setSafeFn(() => false); r2.mobs.update(0.05);
  assert(r2.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'safeFn false: wolf aggros');
  r2.mobs.setSafeFn(undefined); assert.doesNotThrow(() => r2.mobs.update(0.05));
});
console.log(pass + ' passed');
