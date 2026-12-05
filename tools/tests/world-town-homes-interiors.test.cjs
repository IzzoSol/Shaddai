/* world-town-homes-interiors.test.cjs — lane9 homes audit (2026-12-01):
 * deed town homes register enterable interiors (bare shell until furnished),
 * the bare-shell layout contract, deed sync, high-end install order, kit dark-lift. */
'use strict';
const path = require('path'), fs = require('fs'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.window = global; global.THREE = THREE;
const P = require(path.join(ROOT, 'public/world-interiors-v3.js'));
let pass = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; } }
const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

t('bare shell layout: shell + ceiling light only, no uses/seats/NPCs, door-closed leak 0', () => {
  const L = P.makeLayout({ id: 'home:test:0', recipe: 'home', w: 10, d: 9, h: 3.8, doorX: 0, solids: [], furnished: false, deedGated: true }, null);
  assert.strictEqual(L.bare, true);
  assert.deepStrictEqual(L.items.map(i => i.kind), ['ceiling-light']);
  assert.strictEqual(L.uses.length, 0); assert.strictEqual(L.seats.length, 0); assert.strictEqual(L.npcs.length, 0);
  assert.ok(L.lights.length >= 1 && L.walls.length >= 5);
  assert.strictEqual(P.reachability(L, { doorClosed: true }).inside, 0);
  assert.ok(!L.decor.some(d => d.type === 'dining-set' || d.type === 'home-kitchen' || d.type === 'home-identity'), 'no furniture decor in a bare shell');
});

t('bare shell still takes player-placed furniture (seats register), furnished layout unchanged', () => {
  const L = P.makeLayout({ id: 'home:test:0', recipe: 'home', w: 10, d: 9, h: 3.8, doorX: 0, solids: [], furnished: false,
    placedFurniture: [{ id: 'p1', kind: 'sofa', x: 0, z: -2, q: 0 }] }, null);
  assert.strictEqual(L.placed.length, 1); assert.strictEqual(L.seats.length, 2);
  const F = P.makeLayout({ id: 'home:test:0', recipe: 'home', w: 10, d: 9, h: 3.8, doorX: 0, solids: [] }, null);
  assert.ok(F.items.length >= 10 && F.uses.length >= 4 && !F.bare, 'default stays furnished');
});

t('registerBoard carries furnished/deedGated/homeId; runtime setFurnished + syncFurnished dress/undress', () => {
  const b = P.registerBoard({ id: 'home:test:0', recipe: 'home', x: 0, z: 0, w: 10, d: 9, h: 3.8, furnished: false, deedGated: true, homeId: 'home:test:0' });
  assert.strictEqual(b.furnished, false); assert.strictEqual(b.deedGated, true); assert.strictEqual(b.homeId, 'home:test:0');
  const scene = new THREE.Scene(), L = { realmColliders: [] };
  const win = { WORLD_LAYOUT: L, buildWorldCollision: () => {} };
  const player = { pos: { x: 0, y: 0, z: 0 } };
  const iv = P.build({ THREE, scene, win, city: { markers: [] }, data: { fabric: { items: [] }, canon: { obb: [] }, markers: [] }, getPlayer: () => player, heightAt: () => 0 });
  const rb = iv.register({ id: 'home:test:0', recipe: 'home', x: 0, z: 0, w: 10, d: 9, h: 3.8, furnished: false, deedGated: true, homeId: 'home:test:0' });
  iv.enter('home:test:0');
  assert.deepStrictEqual(iv.active().L.items.map(i => i.kind), ['ceiling-light'], 'enters bare');
  iv.syncFurnished({ 'home:test:0': { furnished: true } });
  assert.ok(iv.active().L.items.length >= 10, 'syncFurnished dresses the room');
  iv.syncFurnished({ 'home:test:0': { furnished: false } });
  assert.deepStrictEqual(iv.active().L.items.map(i => i.kind), ['ceiling-light'], 'syncFurnished undresses');
  iv.syncFurnished(null);
  assert.strictEqual(rb.furnished, false, 'null deeds keep state');
  assert.strictEqual(iv.setFurnished('home:test:0', true), true);
  assert.ok(iv.active().L.items.length >= 10);
  iv.dispose();
});

t('realm-kits lists deed homes with deed ids; realm-interiors registers them deed-gated at measured size', () => {
  const kits = src('public/world-realm-kits.js'), ints = src('public/world-realm-interiors.js'), deeds = src('public/world-home-deeds.js');
  assert.ok(kits.includes("id: 'home:' + st.id + ':' + (homeLot++)"), 'deed id in buildings list');
  assert.ok(!kits.includes("if (p.name !== 'home')"), 'homes no longer excluded');
  assert.ok(/home:\s+\['home',\s+10,\s+9,\s+3\.8\]/.test(ints), 'home KIND at GLB-measured inside size');
  assert.ok(ints.includes('spec.deedGated = true') && ints.includes('spec.furnished = !!'), 'deed-gated registration');
  assert.ok(deeds.includes('__interiorsV3.syncFurnished(deeds)'), 'deed refresh syncs interiors');
  // runtime: sync registers a deed home bare by default, furnished when the deed says so
  global.__interiorsV3 = { register: s => { global.__lastSpec = s; } };
  global.__realmKitBuildings = [{ id: 'home:meadow:0', realm: 'meadow', kind: 'home', x: 10, z: 20, yaw: 0, s: 1, canon: { x: 10, z: 20, r: 25 }, deed: true }];
  delete global.WorldHomeDeeds;
  require(path.join(ROOT, 'public/world-realm-interiors.js'));
  global.WorldRealmInteriors.sync();
  assert.strictEqual(global.__lastSpec.deedGated, true);
  assert.strictEqual(global.__lastSpec.furnished, false, 'bare until deed data proves furnished');
  assert.strictEqual(global.__lastSpec.w, 10); assert.strictEqual(global.__lastSpec.d, 9);
  delete global.__interiorsV3; delete global.__realmKitBuildings;
});

t('high-end install order: live host loads furniture AFTER highend installs its builders', () => {
  const main = src('public/world-main.js');
  const heAt = main.indexOf("world-highend-homes.js"), loadAt = main.indexOf('SHADDAI_FURNITURE.load(THREE, GLTFLoader)');
  assert.ok(heAt > 0 && loadAt > heAt, 'load() runs after the highend script so the wrapped load captures THREE');
  // runtime: install-then-load builds detailed geometry; the old order produced fallback boxes
  const HE = require(path.join(ROOT, 'public/world-highend-homes.js'));
  const lib = { kinds: [], _p: null, meta: () => null, build: () => null,
    load: function (T) { lib._p = Promise.resolve(0); return lib._p; } };
  HE.installFurniture(lib);
  lib.load(THREE);   // wrapped load captures THREE synchronously (live order after the fix)
  const g = lib.build('he-city-anchor');
  assert.ok(g, 'anchor builds');
  let meshes = 0; g.traverse(o => { if (o.isMesh) meshes++; });
  assert.ok(meshes >= 10, 'detailed anchor parts: ' + meshes);
});

t('kit dark-lift: near-black vertex colours lift on cloned geometry, shared kit untouched', () => {
  const scene = new THREE.Scene(), L = { realmColliders: [] };
  const win = { WORLD_LAYOUT: L, buildWorldCollision: () => {} };
  const player = { pos: { x: 0, y: 0, z: 0 } };
  const geo = new THREE.BoxGeometry(2, 1, 1);
  const n = geo.attributes.position.count, cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { cols[i * 3] = 0.01; cols[i * 3 + 1] = 0.01; cols[i * 3 + 2] = 0.01; }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0.9 });
  const kit = { kinds: ['sofa'], meta: k => ({ footprint_m: [2, 1], height_m: 1 }),
    build: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(geo, sharedMat)); return g; } };
  const iv = P.build({ THREE, scene, win, city: { markers: [] }, data: { fabric: { items: [] }, canon: { obb: [] }, markers: [] }, getPlayer: () => player, heightAt: () => 0, furniture: kit });
  iv.register({ id: 'home:lift:0', recipe: 'home', x: 0, z: 0, w: 10, d: 9, h: 3.8 });
  iv.enter('home:lift:0');
  let lifted = false, clamped = false;
  iv.active().group.traverse(o => {
    if (!o.isMesh || !o.geometry.attributes.color) return;
    if (o.geometry.attributes.color.getX(0) > 0.1) lifted = true;
    if (o.material !== sharedMat && o.material.metalness === 0.3) clamped = true;
  });
  assert.ok(lifted, 'template vertex colours lifted');
  assert.ok(clamped, 'high-metalness kit material cloned + clamped');
  assert.ok(Math.abs(geo.attributes.color.getX(0) - 0.01) < 1e-6, 'shared kit geometry untouched');
  assert.strictEqual(sharedMat.metalness, 0.9, 'shared kit material untouched');
  iv.dispose();
});

console.log(pass + ' passed');
