'use strict';
/* world-night-camp: camp plan + lantern night ramp + campfire placeAt dressing fire. Run: node tools/tests/world-night-camp.test.cjs */
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(n, fn) { try { fn(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e)); } }
const sandbox = { console, Math, localStorage: { getItem: () => null, setItem: () => {} } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-night-camp.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-campfire.js'), 'utf8'), sandbox);
const NC = sandbox.WorldNightCamp, CF = sandbox.WorldCampfire;

test('camp plan: 2 tents, 3 bedrolls, 3 seats, 2 lanterns around the fire', () => {
  const p = NC.campPlan();
  assert.strictEqual(p.tents.length, 2); assert.strictEqual(p.bedrolls.length, 3);
  assert.strictEqual(p.seats.length, 3); assert.strictEqual(p.lanterns.length, 2);
  p.tents.concat(p.bedrolls, p.seats, p.lanterns).forEach(s => assert.ok(Math.hypot(s.x, s.z) > 1.8 && Math.hypot(s.x, s.z) < 6, 'props ring the fire, clear of it'));
});
test('lantern glow ramps with night factor and clamps', () => {
  assert.ok(Math.abs(NC.lanternGlow(0) - 0.12) < 1e-9);
  assert.ok(Math.abs(NC.lanternGlow(1) - 1) < 1e-9);
  assert.ok(NC.lanternGlow(0.5) > NC.lanternGlow(0.25));
  assert.strictEqual(NC.lanternGlow(9), NC.lanternGlow(1));
  assert.strictEqual(NC.lanternGlow(-2), NC.lanternGlow(0));
});
test('campfire placeAt: dressing fire burns with warm/safe rules, no kit spent', () => {
  const added = [];
  const THREE = { PointLight: function () { return { castShadow: false, position: { set() {} }, color: { setHex() {} }, intensity: 0 }; },
    CylinderGeometry: function () {}, BoxGeometry: function () {}, ConeGeometry: function () {}, CircleGeometry: function () { return { rotateX() { return this; } }; }, SphereGeometry: function () {},
    MeshLambertMaterial: function () {}, MeshBasicMaterial: function () {}, PointsMaterial: function () {},
    Group: function () { return { position: { set() {} }, add() {}, scale: { set() {} } }; },
    Mesh: function () { return { position: { set() {}, y: 0 }, rotation: {}, scale: { setScalar() {} }, material: {} }; },
    BufferGeometry: function () { return { setAttribute() {}, attributes: { position: {} } }; }, BufferAttribute: function () {},
    Points: function () { return { geometry: { attributes: { position: {} } }, material: {}, frustumCulled: false }; },
    AdditiveBlending: 1, DoubleSide: 2 };
  const scene = { add(o) { added.push(o); }, remove() {} };
  const cf = CF.create({ THREE, scene, heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 } }), getNight: () => 1 });
  const before = CF.state().kits;
  const f = cf.placeAt(10, 20, 'classic');
  assert.strictEqual(CF.phaseOf(f), 'burning');
  assert.strictEqual(CF.state().kits, before, 'no kit spent');
  assert.ok(cf.isSafe(10, 20), 'safe zone at the camp fire');
  assert.ok(cf.warmAt(10, 20) > 0, 'warmth heals at the camp fire');
  assert.ok(added.length >= 2, 'fire group + light in scene');
});
test('lanterns ride the lampFactor curve when supplied (finish loop 2)', () => {
  const basics = [];
  const THREE = {
    Group: function () { return { position: { set() {} }, rotation: {}, add() {} }; },
    Mesh: function (g, m) { return { position: { set() {} }, rotation: {}, material: m }; },
    BoxGeometry: function () {}, CylinderGeometry: function () {},
    CircleGeometry: function () { return { rotateX() { return this; } }; },
    MeshLambertMaterial: function () { return {}; },
    MeshBasicMaterial: function (o) { const m = { opacity: (o && o.opacity) || 0 }; basics.push(m); return m; },
    AdditiveBlending: 1
  };
  const scene = { add() {} };
  // dusk: lamp curve already high while deep-night factor is still low → lanterns lit
  NC.build(THREE, scene, { x: 0, z: 0, heightAt: () => 0, getNight: () => 0.1, getLamp: () => 0.88 });
  const lampMats = basics.filter(m => m.opacity > 0.5);
  assert.ok(lampMats.length >= 2, 'lantern heads lit on the lamp curve at dusk, opacities: ' + basics.map(m => m.opacity.toFixed(2)).join(','));
  const src = fs.readFileSync(path.join(ROOT, 'public/world-night-camp.js'), 'utf8');
  assert.ok(/WorldDayClock\.lamp/.test(src) && /getLamp/.test(src), 'lamp curve wired with night fallback');
});
console.log('\nworld-night-camp: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
