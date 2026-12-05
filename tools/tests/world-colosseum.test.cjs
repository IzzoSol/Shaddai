'use strict';
// tools/tests/world-colosseum.test.cjs — public/world-colosseum.js (+ world-colosseum-metro.js wiring)
// against real three.js. Run: node tools/tests/world-colosseum.test.cjs
// Added 2026-12-01 (realm-polish lane 5 refill): island/metro/bowl constants + wiring — the gap named
// in lane5-interiors/RECEIPT.md (tests/colosseum/arena.test.mjs exists but needs a THREE_PATH module
// build; this file runs in the tools/tests house style like the other 244 lane-5 tests).
const path = require('path'), fs = require('fs'), assert = require('assert');
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
const PUB = path.join(__dirname, '..', '..', 'public');

// ── DOM stubs (same shape as tests/colosseum/harness.mjs): canvas 2d proxy, localStorage, location ──
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} }))), set: (t, k, v) => { t[k] = v; return true; } });
const mem = {}; const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
global.window = global;
Object.defineProperty(global, 'localStorage', { value: store, configurable: true, writable: true });
Object.defineProperty(global, 'location', { value: { search: '', origin: 'http://x' }, configurable: true, writable: true });
global.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), activeElement: null, body: { appendChild() {} } };
global.addEventListener = () => {}; global.__quality = 'POTATO';   // no crowd/lights/GLB in Node

require(path.join(PUB, 'world-colosseum-metro.js'));   // metro first: world-colosseum.js attaches it at build
require(path.join(PUB, 'world-colosseum.js'));

let pass = 0, fail = 0; const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const scene = new T.Scene();
const arena = window.buildColosseumArena(T, { scene });
const d = arena.dims, U = d.U, X0 = arena.group.position.x, Z0 = arena.group.position.z;
const dimsJson = JSON.parse(fs.readFileSync(path.join(PUB, 'colosseum-dims.json'), 'utf8'));

// ── island / bowl constants ──
test('island constants: COLOSSEUM_ISLAND x=12000 (no ROOM_ISLAND_X), U=7/1.8, A=62, B=44', () => {
  const I = window.COLOSSEUM_ISLAND;
  assert.strictEqual(I.x, 12000); assert.strictEqual(I.z, 0);
  assert(Math.abs(I.U - 7 / 1.8) < 1e-12); assert.strictEqual(I.A, 62); assert.strictEqual(I.B, 44);
  assert.strictEqual(X0, 12000); assert.strictEqual(arena.origin.x, 12000);
});
test('embedded dims literal matches colosseum-dims.json (single source of truth)', () => {
  for (const k of Object.keys(dimsJson)) { if (k[0] === '_') continue; assert(Math.abs(d[k] - dimsJson[k]) < 1e-9, 'drift on ' + k + ': js=' + d[k] + ' json=' + dimsJson[k]); }
});
test('derived bowl geometry: LOW1=16.4, PROM1=22.4, UP1=38.6, SHELL=40.6, H_LOW=12.1, H_UP=22, LOBBY_Z0=84.6', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert(near(d.LOW1, 16.4) && near(d.PROM1, 22.4) && near(d.UP1, 38.6) && near(d.SHELL, 40.6));
  assert(near(d.H_LOW, 12.1) && near(d.H_UP, 22.0) && near(d.LOBBY_Z0, 84.6) && near(d.RAMP, 11.6));
  assert(Math.abs(d.A + d.SHELL - 102.6) < 1e-9);   // ~205 m wide bowl, wider than the city — why it sits on its own island
  assert.strictEqual(window.COLOSSEUM_ISLAND.lobbyZ0, d.LOBBY_Z0); assert.strictEqual(window.COLOSSEUM_ISLAND.lobbyD, 32);
});
test('bowl built: interior_COLOSSEUM group at island x, metre-scaled root, boundary ring + centre medallion named', () => {
  assert.strictEqual(arena.group.name, 'interior_COLOSSEUM');
  assert(Math.abs(arena.root.scale.x - U) < 1e-12);
  const names = {}; arena.group.traverse(o => { if (o.name) names[o.name] = (names[o.name] || 0) + 1; });
  assert(names['arena-boundary-ring'] === 1 && names['arena-centre-medallion'] === 1, JSON.stringify(Object.keys(names).slice(0, 20)));
  assert(arena.floorMesh && arena.floorMesh.isMesh);
});
test('kiosks on the promenade ring (24 slots, lobby-arc slots skipped), lobby arc kept clear', () => {
  assert(arena.kiosks.length <= 24 && arena.kiosks.length >= 18, arena.kiosks.length);   // 18 built: 6 slots fall in the ±0.75 rad lobby arc
  assert.strictEqual(new Set(arena.kiosks.map(k => k.id)).size, arena.kiosks.length);
  assert.strictEqual(window.COLOSSEUM_KIOSKS, arena.kiosks);
  arena.kiosks.forEach(k => assert(Math.abs(Math.atan2(k.z, k.x) - Math.PI / 2) >= 0.75 - 1e-9, 'kiosk ' + k.id + ' in lobby arc'));
});

// ── metro constants + wiring ──
test('metro constants: hall x 150..250, z LOBBY_Z0+2..+26, platform 9 m, pads inside their zones', () => {
  const M = window.COLOSSEUM_METRO;
  assert.strictEqual(M.x0, 150); assert.strictEqual(M.x1, 250);
  assert(Math.abs(M.z0 - (d.LOBBY_Z0 + 2)) < 1e-9 && Math.abs(M.z1 - (d.LOBBY_Z0 + 26)) < 1e-9);
  assert.strictEqual(M.platform, 9);
  assert(M.lobbyPad[0] >= -30 && M.lobbyPad[0] <= 30 && M.lobbyPad[1] >= d.LOBBY_Z0 && M.lobbyPad[1] <= d.LOBBY_Z0 + 32, 'lobby pad in lobby');
  assert(M.metroPad[0] >= M.x0 && M.metroPad[0] <= M.x1 && M.metroPad[1] >= M.z0 && M.metroPad[1] <= M.z0 + M.platform, 'metro pad on platform strip');
  assert.strictEqual(arena.metro, M);
});
test('metro wiring: ColosseumMetro.attach ran at build (arena.metroApi + colosseum-metro group in scene)', () => {
  assert(arena.metroApi && typeof arena.metroApi.tick === 'function' && typeof arena.metroApi.useElevator === 'function');
  assert.strictEqual(arena.metroApi.group.name, 'colosseum-metro');
  let found = false; arena.group.traverse(o => { if (o.name === 'colosseum-metro') found = true; }); assert(found);
  assert.strictEqual(arena.metroApi.isRegistered(), false);   // no __worldTransitApi in Node: honest unregistered, no fake service
  assert.strictEqual(window.ColosseumMetro.bootTry(), false);
});
test('metro collision via hLocal: platform strip walkable (0), track trench solid (999)', () => {
  const M = window.COLOSSEUM_METRO;
  assert.strictEqual(arena.hLocal(200, M.z0 + 4), 0);
  assert.strictEqual(arena.hLocal(200, M.z0 + M.platform + 4), 999);
  assert.strictEqual(arena.hLocal(200, M.z1), 999);
});

// ── walkability wiring (hLocal is the sole collision source) ──
test('hLocal: floor 0, podium wall 4 m, shell solid 999, lobby 0', () => {
  assert.strictEqual(arena.hLocal(0, 0), 0);
  // offset-1 ellipse point at atan2 = 45 deg: off every tunnel axis and vomitorium ray (22.5 + k*45 deg)
  const t45 = Math.atan2(d.A + 1, d.B + 1);
  assert.strictEqual(arena.hLocal((d.A + 1) * Math.cos(t45), (d.B + 1) * Math.sin(t45)), d.POD_H);
  assert.strictEqual(arena.hLocal(0, d.LOBBY_Z0 + 10), 0);          // lobby
  assert.strictEqual(arena.hLocal(d.A + d.SHELL + 1, 0), 999);      // beyond shell
});
test('south grand tunnel reaches the lobby without a step-up block (resolve never fires)', () => {
  const pos = { x: 0, z: 0 }; let px = X0, pz = Z0;
  for (let z = 0; z < d.LOBBY_Z0 + 10; z += 0.05) { pos.x = X0; pos.z = Z0 + z * U; assert(!arena.resolve(pos, px, pz), 'blocked at z=' + z.toFixed(2)); px = pos.x; pz = pos.z; }
  assert.strictEqual(arena.heightAt(X0, Z0 + (d.LOBBY_Z0 + 10) * U), 0);
});
test('podium wall blocks a walker at a non-gap angle (30 deg)', () => {
  const th = 30 * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th), pos = { x: 0, z: 0 };
  let px = X0 + 40 * cs * U, pz = Z0 + 40 * sn * U, blocked = false;
  for (let r = 40; r < 90; r += 0.05) { pos.x = X0 + r * cs * U; pos.z = Z0 + r * sn * U; if (arena.resolve(pos, px, pz)) { blocked = true; break; } px = pos.x; pz = pos.z; }
  assert(blocked);
});
test('contains(): bowl+lobby+metro true, outside false', () => {
  const P = (mx, mz) => arena.contains(X0 + mx * U, Z0 + mz * U);
  assert(P(0, 0) && P(95, 0) && P(0, -80) && P(0, 100) && P(200, d.LOBBY_Z0 + 10));
  assert(!P(130, 0) && !P(0, 160) && !P(0, -130) && !P(300, 300));
});
test('heightAt scales metres to world units and passes 999 through', () => {
  assert.strictEqual(arena.heightAt(X0, Z0), 0);
  assert.strictEqual(arena.heightAt(X0 + (d.A + d.SHELL + 1) * U, Z0), 999);
  const hTier = arena.heightAt(X0 + (d.A + d.LOW1 + 3) * U, Z0);   // promenade at H_LOW metres
  assert(Math.abs(hTier - d.H_LOW * U) < 1e-6, hTier);
});

// ── interiors wiring ──
test('room record for world-interiors: code, origin in lobby, animObjs/motes/glowEntries, clock ticks', () => {
  assert.strictEqual(arena.code, 'COLOSSEUM');
  const spawnZ = (arena.origin.z + 28 - Z0) / U;   // interiors spawn = origin.z + 28 → must land in the lobby
  assert(spawnZ >= d.LOBBY_Z0 && spawnZ <= d.LOBBY_Z0 + 32, 'spawn z=' + spawnZ);
  assert(arena.animObjs.length >= 1 && arena.glowEntries.length >= 1 && arena.motes.count > 0);
  const t0 = arena.time.value; arena.animObjs[0].mesh.rotation[arena.animObjs[0].axis] += 0.5;
  assert(Math.abs(arena.time.value - t0 - 0.5) < 1e-9);
  assert.strictEqual(window.__colosseumArena, arena);
});
test('themes/fields/spectate surface exists (setTheme/setField/spectate functions, cams named)', () => {
  assert(typeof arena.setTheme === 'function' && typeof arena.setField === 'function' && typeof arena.spectate === 'function');
  assert(arena.themes.length >= 5 && arena.cams.length >= 1 && arena.cams.every(c => c.name));
  assert.strictEqual(arena.quality(), 'POTATO');
});

test('exterior return record carries position for post-build reads (round 5)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-colosseum.js'), 'utf8');
  assert(src.includes('return { group: group, position: group.position, door: ext.door'), 'exterior record must expose position');
});

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
