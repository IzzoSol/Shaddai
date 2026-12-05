/* world-castle-scale.test.cjs — Darkrealm castle landmark scale + grounds wiring.
 * Run: node tools/tests/world-castle-scale.test.cjs
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '../..');
global.window = global;
global.location = { search: '' };
global.XMLHttpRequest = class {
  open(method, url) { this.url = url; }
  send() {
    const file = path.join(root, 'public', this.url.replace(/^\//, ''));
    this.responseText = fs.readFileSync(file, 'utf8');
    this.status = 200;
  }
};
require('../../public/world-layout.js');

let pass = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
};

const L = global.WORLD_LAYOUT;
const castle = L.realmModels.find(m => m.id === 'hero-castle');
const collider = L.realmColliders.find(c => c.label === 'hero-castle');
const PM = 7 / 1.8;
const atlasX = Math.round(Math.sin(292 * Math.PI / 180) * 0.815 * 4800 * PM);
const atlasZ = Math.round(-Math.cos(292 * Math.PI / 180) * 0.815 * 4800 * PM);

t('castle keeps its Darkforest atlas position and identity', () => {
  assert(castle, 'hero-castle missing');
  assert.strictEqual(castle.realm, 'darkforest');
  assert.strictEqual(castle.x, atlasX);
  assert.strictEqual(castle.z, atlasZ);
  assert.strictEqual(castle.url, '/assets/models/fal/hero-castle.glb');
});

t('castle is scaled to landmark size with a proportional collider', () => {
  assert.strictEqual(castle.len, 150);
  assert(Math.abs(castle.w - 150 * PM) < 1e-9);
  assert(collider, 'hero-castle collider missing');
  assert.strictEqual(collider.x, castle.x);
  assert.strictEqual(collider.z, castle.z);
  assert.strictEqual(collider.r, Math.round(castle.w / 2 * castle.col));
  assert.strictEqual(collider.r, 233);
});

t('realm props build castle grounds and seat the keep on its terrace', () => {
  const src = fs.readFileSync(path.join(root, 'public/world-realmprops.js'), 'utf8');
  assert(src.includes("cfg.id === 'hero-castle'"), 'hero-castle mount hook missing');
  assert(src.includes("castle-grounds"), 'castle-grounds group missing');
  assert(src.includes('castleSeatY'), 'castle terrace seat calculation missing');
  assert(src.includes('castle-moat-glow'), 'castle moat glow missing');
  assert(src.includes('castle-approach'), 'castle approach path missing');
  assert(src.includes('window.__groundHooks.push'), 'castle terrace ground hook missing');
});

t('castle door prompt fires at the gate, outside the scaled collider', () => {
  const src = fs.readFileSync(path.join(root, 'public/world-interiors.js'), 'utf8');
  assert(src.includes("(_ds.code === 'CASTLE' || _ds.code === 'FORTRESS') ? colliderR(_ds.code) + DOOR_EXTRA"), 'castle/fortress door threshold missing');
  assert(!src.includes("(_ds.code === 'CASTLE' || _ds.code === 'FORTRESS') ? 60"), 'old inside-collider door cap still present');
});

t('castle siege rules remain a tested module, not silently wired into the realm boot', () => {
  const main = fs.readFileSync(path.join(root, 'public/world-main.js'), 'utf8');
  assert(!main.includes('world-castle-siege.js'), 'world-main unexpectedly loads castle siege rules');
  assert(fs.existsSync(path.join(root, 'public/world-castle-siege.js')));
});

t('castle upgrade: tiered platform, keep interior + crypt, dragon guards the approach', () => {
  const rp = fs.readFileSync(path.join(root, 'public/world-realmprops.js'), 'utf8');
  assert(rp.includes('castle-platform-merlons'), 'platform merlons missing');
  assert(rp.includes('castle-platform-stair'), 'platform stair flight missing');
  assert(rp.includes('tier-1 tread') && rp.includes('tier-2 tread'), 'tier ground hook missing');
  const wi = fs.readFileSync(path.join(root, 'public/world-interiors.js'), 'utf8');
  assert(wi.includes("propFn: 'castleKeep'"), 'CASTLE sector not wired to castleKeep');
  assert(wi.includes('castle-crypt-chest') && wi.includes('__castleCryptHook'), 'crypt build/ground hook missing');
  const main = fs.readFileSync(path.join(root, 'public/world-main.js'), 'utf8');
  assert(main.includes("st.realm === 'darkforest'") && main.includes('205 * V4_U'), 'darkforest dragon castle-guard lair missing');   // 2026-12-01 lane7: flank 205/90 so the guard wakes for road travellers (behaviour asserted in world-castle-access)
  assert(main.includes("const KEY = 'w3d_dragons_defeated'") && main.includes('isDefeated:') && main.includes('setDefeated:'), 'defeat-once save wiring missing');
  const gen = fs.readFileSync(path.join(root, 'tools/gen-biome-scatter.cjs'), 'utf8');
  assert(gen.includes('140]);'), 'scatter keep-out disc not grown to 140 m');
});

t('road-only access + tunnels: controller ground hook, rim gate, west ossuary/tunnel/corridors wired', () => {
  const rp = fs.readFileSync(path.join(root, 'public/world-realmprops.js'), 'utf8');
  assert(rp.includes('window.__groundAtHooks.push'), 'player-controller castle ground hook missing');
  assert(rp.includes('castleAccessResolve') && rp.includes('window.__castleAccess'), 'castle access gate missing');
  assert(rp.includes('castle-road-junction-apron'), 'junction apron missing');
  const main = fs.readFileSync(path.join(root, 'public/world-main.js'), 'utf8');
  assert(main.includes('window.__castleAccess.resolve(playerPos, _px0, _pz0)'), 'host movement gate call missing');
  const wi = fs.readFileSync(path.join(root, 'public/world-interiors.js'), 'utf8');
  assert(wi.includes('castle-ossuary-sarcophagus'), 'west ossuary missing');
  assert(wi.includes('tunnel: { floorY: -16'), 'tunnel metadata missing');
  assert(wi.includes('corridors: 2'), 'side corridors metadata missing');
  assert(wi.includes('belowLevel'), 'tunnel level-aware hook missing');
  assert(wi.includes("return -((lx - 16) / 10.5) * 16") || wi.includes('-((lx - 16) / 10.5) * 16'), 'east stair interpolation changed');
  for (const id of ['dressing-spray', 'holowall', 'emp', 'jetpack']) assert(wi.includes(id), 'chest gadget tag lost: ' + id);
});

console.log(pass + ' passed');
