'use strict';
/* world-forest-wolves.test.cjs — forest den wolves (2026-12-05): den packs in forest/darkforest wedges,
 * roles (alpha/flanker/young), howl telegraph before charge, young never bite, lock-on registration
 * (targets/setLocked, death clears lock). Real module, stubbed THREE/loader. No browser.
 * Run: node tools/tests/world-forest-wolves.test.cjs
 */
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const U = 7 / 1.8;

function fakeRoot() {
  return {
    isMesh: false, visible: true,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { y: 0 },
    scale: { setScalar() {} },
    traverse(cb) { cb(this); },
    add() {},
  };
}
const action = () => ({ reset() { return this; }, fadeIn() { return this; }, fadeOut() { return this; }, play() {} });
const THREE = {
  Group: class { constructor() { this.children = []; } add() {} remove() {} },
  AnimationMixer: class { clipAction() { return action(); } update() {} stopAllAction() {} },
};
const ctx = { console };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-wildlife-v4.js'), 'utf8'), ctx);

let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

// forest wedge: compass 90 (east, +x), r 500-1500 m; darkforest wedge: compass 270 (west, -x)
const player = { pos: { x: 1000 * U, y: 0, z: 0 }, alive: true };
const api = ctx.buildWorldWildlifeV4({
  THREE, scene: { add() {}, remove() {} },
  loader: { load(url, onLoad) { onLoad({ scene: fakeRoot(), animations: [] }); } },
  cloneSkinned: () => fakeRoot(),
  heightAt: () => 0,
  terrainMeta: { grid_r_m: 0, water_level_m: -10, rim_m: 100000, realms: [
    { id: 'forest', c0: 60, c1: 120, r0_m: 500, r1_m: 1500 },
    { id: 'darkforest', c0: 240, c1: 300, r0_m: 500, r1_m: 1500 },
  ] },
  getPlayer: () => player,
  nightFactor: () => 0,
});
for (let i = 0; i < 30; i++) api.update(0.1);
const wolves = api._wolves();

t('den packs spawn in the forest wedges with alpha/flanker/young roles', () => {
  const denWolves = wolves.filter(w => w.pack && w.pack.den);
  assert(denWolves.length >= 4, 'den wolves exist near the forest player: ' + denWolves.length);
  const roles = new Set(denWolves.map(w => w.role));
  assert(roles.has('alpha') && roles.has('flanker') && roles.has('young'), 'all roles present: ' + [...roles].join(','));
  const alpha = denWolves.find(w => w.role === 'alpha'), young = denWolves.find(w => w.role === 'young');
  assert.strictEqual(alpha.maxHp, 55, 'alpha hp 55');
  assert.strictEqual(young.maxHp, 18, 'young hp 18');
  assert(api.stats().dens >= 1, 'active den counted');
});

t('howl telegraph fires before any charge; no bites during the howl', () => {
  const denWolves = wolves.filter(w => w.pack && w.pack.den);
  const pk = denWolves[0].pack;
  player.pos.x = pk.den.x + 30 * U; player.pos.z = pk.den.z;
  const bites0 = api.stats().bites, howls0 = api.stats().howls;
  for (let i = 0; i < 5; i++) api.update(0.1);   // 0.5 s < howl 1.2 s
  assert(api.stats().howls > howls0, 'howl fired on approach');
  assert.strictEqual(pk.alert, 1, 'pack still in howl state');
  assert.strictEqual(api.stats().bites, bites0, 'no bites during telegraph');
  for (let i = 0; i < 20; i++) api.update(0.1);  // howl ends -> engaged
  assert.strictEqual(pk.alert, 2, 'pack engages after the howl');
});

t('young wolves never bite; attackers capped at 2', () => {
  const denWolves = wolves.filter(w => w.pack && w.pack.den);
  const pk = denWolves[0].pack;
  assert.strictEqual(pk.alert, 2, 'precondition: engaged');
  denWolves.forEach(w => { w.x = player.pos.x + 2 * U; w.z = player.pos.z; w.biteT = 0; w.snarlT = 0; });
  const bites0 = api.stats().bites;
  for (let i = 0; i < 60; i++) api.update(0.1);
  const attackers = denWolves.filter(w => w.state === 'attack');
  assert(attackers.length <= 2, 'at most 2 attackers: ' + attackers.length);
  assert(!attackers.some(w => w.role === 'young'), 'young never in attack state');
  assert(api.stats().bites >= bites0, 'bites only from capped attackers');
});

t('lock-on registration: targets() shape, setLocked, death clears lock', () => {
  const tg = api.targets();
  assert(tg.length >= 4, 'wolves registered as lock-on targets');
  const a = tg.find(x => x.name === 'Alpha Wolf');
  assert(a && a.boss === true && a.alive === true && a.maxHp === 55, 'alpha target shape');
  api.setLocked(a.id);
  assert.strictEqual(api.lockedId(), a.id, 'lock set');
  api.damage(a.id, 999);
  assert.strictEqual(api.lockedId(), null, 'death clears the lock');
  assert(!api.targets().some(x => x.id === a.id), 'dead wolf leaves targets (switching moves on)');
});

t('pack resets when the player leaves the territory', () => {
  const denWolves = wolves.filter(w => w.pack && w.pack.den);
  const pk = denWolves[0].pack;
  player.pos.x = pk.den.x + 400 * U; player.pos.z = pk.den.z;
  denWolves.forEach(w => { if (!w.dead) { w.x = pk.den.x; w.z = pk.den.z; } });
  for (let i = 0; i < 10; i++) api.update(0.1);
  assert.strictEqual(pk.alert, 0, 'alert reset after leaving');
});

console.log(pass + ' passed, ' + (process.exitCode ? 'FAILURES' : '0 failed'));
