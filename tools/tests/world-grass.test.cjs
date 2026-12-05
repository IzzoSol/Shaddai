const vm = require('vm'), fs = require('fs'), assert = require('assert');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const ctx = { console, THREE }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync('public/world-grass.js', 'utf8'), ctx);
const W = ctx.WorldGrass, U = 7 / 1.8; let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const mk = (o) => { const scene = new THREE.Scene(), P = { pos: { x: 0, y: 0, z: 0 } }; const g = ctx.buildWorldGrass(Object.assign({ THREE, scene, heightAt: () => 0, getPlayer: () => P, quality: 'HIGH' }, o || {})); return { g, scene, P }; };
t('a cell always grows the same tuft (no popping or reshuffling), and about 60% of cells grow one', () => {
  const a = W.tuftFor(12, -7), b = W.tuftFor(12, -7); assert.deepStrictEqual(a, b); let keep = 0; for (let i = 0; i < 4000; i++) if (W.tuftFor(i, i * 3 - 17).keep) keep++; assert(keep / 4000 > 0.55 && keep / 4000 < 0.69, 'keep ' + keep / 4000);
  for (let i = 0; i < 50; i++) { const x = W.tuftFor(i, 3); assert(x.scale >= 0.7 && x.scale <= 1.4 && x.dx >= 0 && x.dx < 1 && x.rot >= 0 && x.rot < 6.29); }
});
t('edge fade: full size well inside the ring, shrinking to zero at the rim, monotonic', () => {
  const R = 100; assert.strictEqual(W.edgeScale(10, R), 1); assert.strictEqual(W.edgeScale(100, R), 0); let prev = 1; for (let d = 70; d <= 100; d += 2) { const s = W.edgeScale(d, R); assert(s <= prev + 1e-12); prev = s; }
});
t('grass appears around the player, inside the ring, within the quality budget (blades + clumps = 2 draw calls)', () => {
  const { g, scene, P } = mk(); g.update(0.016); const n = g.stats().tufts; assert(n > 1500 && n <= 9000, 'tufts ' + n); const R = W.R_M * U, M = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < n; i += 37) { g.mesh.getMatrixAt(i, M); v.setFromMatrixPosition(M); assert(Math.hypot(v.x, v.z) < R + 1e-6, 'inside ring'); } assert.strictEqual(scene.children.filter(c => c.isInstancedMesh).length, 2, 'blade tufts + textured clumps = 2 draw calls');
});
t('it follows the player: after moving more than 6 m the ring is rebuilt around the new spot, standing still does not rebuild', () => {
  const { g, P } = mk(); g.update(0.016); const first = g.mesh.instanceMatrix.version; P.pos.x = 2 * U; g.update(0.016); assert.strictEqual(g.mesh.instanceMatrix.version, first, 'small step: no rebuild');
  P.pos.x = 200 * U; g.update(0.016); assert(g.mesh.instanceMatrix.version > first); const M = new THREE.Matrix4(), v = new THREE.Vector3(); g.mesh.getMatrixAt(0, M); v.setFromMatrixPosition(M); assert(Math.abs(v.x - 200 * U) < W.R_M * U);
});
t('grows only where allowed, never on water, never on steep ground', () => {
  const none = mk({ allow: () => false }); none.g.update(0.016); assert.strictEqual(none.g.stats().tufts, 0);
  const half = mk({ allow: (x) => x > 0 }); half.g.update(0.016); const M = new THREE.Matrix4(), v = new THREE.Vector3(); for (let i = 0; i < half.g.stats().tufts; i += 13) { half.g.mesh.getMatrixAt(i, M); v.setFromMatrixPosition(M); assert(v.x > -1e-6); } assert(half.g.stats().tufts > 500);
  const lake = mk({ waterAt: () => 5, heightAt: () => 0 }); lake.g.update(0.016); assert.strictEqual(lake.g.stats().tufts, 0, 'underwater'); const cliff = mk({ heightAt: (x, z) => x * 3 }); cliff.g.update(0.016); assert.strictEqual(cliff.g.stats().tufts, 0, 'steep');
  const dry = mk({ waterAt: () => null }); dry.g.update(0.016); assert(dry.g.stats().tufts > 1000);
});
t('quality tiers cap the count; POTATO grows nothing; switching rebuilds', () => {
  const { g } = mk(); g.update(0.016); const high = g.stats().tufts; g.setQuality('LOW'); g.update(0.016); assert(g.stats().tufts <= 2800 && g.stats().tufts < high); g.setQuality('POTATO'); g.update(0.016); assert.strictEqual(g.stats().tufts, 0); assert.strictEqual(g.mesh.count, 0);
  g.setQuality('HIGH'); g.update(0.016); assert(g.stats().tufts > 1500); g.setQuality('nonsense'); assert.strictEqual(g.stats().quality, 'HIGH');
});
t('FPS 2026-12-03: re-applying the SAME quality tier does not rebuild a stationary ring', () => {
  let heightCalls = 0, waterCalls = 0;
  const { g } = mk({ heightAt: () => { heightCalls++; return 0; }, waterAt: () => { waterCalls++; return null; } });
  g.update(0.016);
  const bladeVersion = g.mesh.instanceMatrix.version, clumpVersion = g.clumpMesh.instanceMatrix.version;
  const h0 = heightCalls, w0 = waterCalls, tufts = g.stats().tufts, clumps = g.stats().clumps;
  g.setQuality('HIGH'); g.update(0.016);   // the host re-applies the current tier every 128 frames
  assert.strictEqual(g.mesh.instanceMatrix.version, bladeVersion, 'same tier: blade ring not rebuilt');
  assert.strictEqual(g.clumpMesh.instanceMatrix.version, clumpVersion, 'same tier: clump ring not rebuilt');
  assert.strictEqual(heightCalls, h0, 'same tier: no new terrain samples');
  assert.strictEqual(waterCalls, w0, 'same tier: no new water samples');
  assert.strictEqual(g.stats().tufts, tufts); assert.strictEqual(g.stats().clumps, clumps);
  g.setQuality('LOW'); g.update(0.016);
  assert(g.mesh.instanceMatrix.version > bladeVersion, 'a real tier change still rebuilds');
  assert(g.stats().tufts <= 2800 && g.stats().clumps <= W.CLUMP.QUALITY.LOW);
});
t('FPS 2026-12-03: budget caps keep the nearest VALID tufts/clumps, and water is sampled once per candidate', () => {
  const ringOnly = mk({ quality: 'LOW', allow: (x, z) => Math.hypot(x, z) > 14 * U });
  ringOnly.g.update(0.016);
  assert.strictEqual(ringOnly.g.stats().tufts, 2800, 'invalid centre does not waste the blade budget');
  assert.strictEqual(ringOnly.g.stats().clumps, W.CLUMP.QUALITY.LOW, 'invalid centre does not waste the clump budget');
  let heightCalls = 0, waterCalls = 0;
  const lake = mk({ heightAt: () => { heightCalls++; return 0; }, waterAt: () => { waterCalls++; return 5; } });
  lake.g.update(0.016);
  assert.strictEqual(lake.g.stats().tufts, 0); assert.strictEqual(lake.g.stats().clumps, 0);
  assert.strictEqual(waterCalls, heightCalls, 'one waterHeightAt sample per candidate, not two');
});
t('over budget keeps the NEAREST tufts (what you stand in), not random ones', () => {
  const reach = (q) => { const { g } = mk({ quality: q }); g.update(0.016); const M = new THREE.Matrix4(), v = new THREE.Vector3(); let far = 0; for (let i = 0; i < g.stats().tufts; i++) { g.mesh.getMatrixAt(i, M); v.setFromMatrixPosition(M); far = Math.max(far, Math.hypot(v.x, v.z)); } return far / U; };
  const low = reach('LOW'), high = reach('HIGH'); assert(low < high - 2, 'LOW reaches ' + low.toFixed(1) + ' m, HIGH ' + high.toFixed(1) + ' m'); assert(low > 20, 'still a decent patch');
});
t('wind + player-push shader patch is applied to the material and exposes its uniforms', () => {
  const { g } = mk(); const mat = g.mesh.material, sh = { uniforms: {}, vertexShader: '#include <common>\nvoid main(){\n#include <project_vertex>\n}' }; mat.onBeforeCompile(sh);
  assert(/uPlayer/.test(sh.vertexShader) && /uTime/.test(sh.vertexShader) && /instanceMatrix \* vec4\(transformed/.test(sh.vertexShader) && /gl_Position = projectionMatrix \* mvPosition/.test(sh.vertexShader)); assert(sh.uniforms.uTime && sh.uniforms.uPlayer && sh.uniforms.uWind);
  g.update(1.5); assert(Math.abs(g.uniforms.uTime.value - 1.5) < 1e-9); g.setWind(0.4); assert.strictEqual(g.uniforms.uWind.value, 0.4);
});
t('dispose removes it from the scene', () => { const { g, scene } = mk(); g.dispose(); assert.strictEqual(scene.children.length, 0); });
t('green mask: grass only where the ground colour map is green (not snow, sand, lava, asphalt, water), correct orientation', () => {
  const n = 4, px = new Uint8Array(n * n * 4), set = (c, r, rgb) => { const i = (r * n + c) * 4; px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2]; px[i + 3] = 255; };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) set(c, r, [120, 118, 112]);                                  // asphalt grey
  set(0, 0, [60, 140, 50]); set(3, 3, [90, 160, 70]); set(1, 1, [235, 240, 245]); set(2, 1, [210, 190, 130]); set(1, 2, [200, 70, 30]); set(2, 2, [30, 70, 140]);   // NW green, SE green, snow, sand, lava, water
  const half = 1000, ok = W.greenMask(px, n, half); assert(ok(-1000, -1000), 'north-west corner is green'); assert(ok(1000, 1000), 'south-east corner is green'); assert(!ok(1000, -1000), 'north-east is grey');
  const cell = 2000 / (n - 1); assert(!ok(-1000 + cell, -1000 + cell), 'snow'); assert(!ok(-1000 + 2 * cell, -1000 + cell), 'sand'); assert(!ok(-1000 + cell, -1000 + 2 * cell), 'lava'); assert(!ok(-1000 + 2 * cell, -1000 + 2 * cell), 'water'); assert(!ok(5000, 0) && !ok(0, -5000), 'outside the map');
  assert(Math.abs(ok.coverage - 2 / 16) < 1e-9, 'coverage ' + ok.coverage);
});

t('CLUMPS (threex.grass textures): deterministic per cell, ~45% of cells, flowers are the minority, tiles are 0..3, normals tweaked straight up, crossed quads', () => {
  const a = W.clumpFor(7, -3), b = W.clumpFor(7, -3); assert.deepStrictEqual(a, b); let keep = 0, fl = 0, n = 4000; const tiles = {};
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) { const c = W.clumpFor(i, j); if (c.keep) { keep++; if (c.flower) fl++; tiles[c.tile] = (tiles[c.tile] || 0) + 1; assert(c.tile >= 0 && c.tile <= 3 && (c.tile >= 2) === c.flower); } }
  assert(keep / 3600 > 0.4 && keep / 3600 < 0.6, 'keep ' + keep / 3600); assert(fl / keep > 0.08 && fl / keep < 0.26, 'flowers ' + fl / keep); assert(Object.keys(tiles).length === 4);
  const g = W.clumpGeometry(THREE, U), nr = g.attributes.normal; assert.strictEqual(g.attributes.position.count, 8); for (let i = 0; i < nr.count; i++) assert(nr.getY(i) === 1 && nr.getX(i) === 0);
});
t('clump layer: instances near the player within its own budget, hidden until the atlas loads (no solid quads), POTATO grows none, the atlas file exists and is small', () => {
  const { g, P } = mk(); g.update(0.016); const s = g.stats(); assert(s.clumps > 100 && s.clumps <= W.CLUMP.QUALITY.HIGH, 'clumps ' + s.clumps); assert.strictEqual(g.clumpMesh.visible, false, 'hidden without the atlas texture');
  const R = W.CLUMP.R_M * U, M = new THREE.Matrix4(), v = new THREE.Vector3(); for (let i = 0; i < g.clumpMesh.count; i += 11) { g.clumpMesh.getMatrixAt(i, M); v.setFromMatrixPosition(M); assert(Math.hypot(v.x, v.z) < R + 1e-6); }
  g.setQuality('POTATO'); g.update(0.016); g.rebuild(P.pos.x, P.pos.z); assert.strictEqual(g.stats().clumps, 0);
  const f = 'public/assets/grass/clumps-atlas.webp'; assert(fs.existsSync(f) && fs.statSync(f).size < 150 * 1024); assert(fs.existsSync('public/assets/grass/threex.grass-LICENSE.txt'), 'MIT license kept with the art');
  const off = mk({ clumps: false }); off.g.update(0.016); assert.strictEqual(off.g.stats().clumps, 0, 'can be switched off');
});
t('FINITE 2026-12-04: bad dt / NaN player / NaN rebuild / bad wind fail closed, valid behaviour unchanged', () => {
  const { g, P } = mk(); g.update(0.5); assert(Math.abs(g.uniforms.uTime.value - 0.5) < 1e-9, 'valid dt advances time');
  g.update(NaN); assert.strictEqual(g.uniforms.uTime.value, 0.5, 'NaN dt does not poison time'); g.update(Infinity); assert.strictEqual(g.uniforms.uTime.value, 0.5, 'Infinity dt does not poison time');
  g.update(0.25); assert(Math.abs(g.uniforms.uTime.value - 0.75) < 1e-9, 'time resumes after bad dt');
  const tufts = g.stats().tufts, ver = g.mesh.instanceMatrix.version; assert(tufts > 1500);
  P.pos.x = NaN; g.update(0.016); assert(Number.isFinite(g.uniforms.uPlayer.value.x), 'NaN player x never reaches the shader'); assert.strictEqual(g.stats().tufts, tufts, 'NaN player does not wipe the ring');
  P.pos.x = 0; P.pos.z = Infinity; g.update(0.016); assert(Number.isFinite(g.uniforms.uPlayer.value.z), 'Infinity player z never reaches the shader'); P.pos.z = 0;
  g.rebuild(NaN, 0); assert.strictEqual(g.stats().tufts, tufts, 'NaN rebuild keeps the ring'); assert.strictEqual(g.mesh.instanceMatrix.version, ver, 'NaN rebuild does not touch instances');
  P.pos.x = 200 * U; g.update(0.016); assert(g.mesh.instanceMatrix.version > ver, 'ring still rebuilds after NaN inputs'); P.pos.x = 0;
  g.setWind(0.4); assert.strictEqual(g.uniforms.uWind.value, 0.4, 'valid wind applies'); g.setWind(NaN); assert.strictEqual(g.uniforms.uWind.value, 0.4, 'NaN wind refused'); g.setWind(Infinity); assert.strictEqual(g.uniforms.uWind.value, 0.4, 'Infinity wind refused');
});
console.log(pass + ' passed');
