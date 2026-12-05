// world-splats.test.cjs — splat core + combat fx assertions (2026-11-30).
const path = require('path');
const root = path.join(__dirname, '..', '..');
const S = require(path.join(root, 'public/world-splats.js'));
const Fx = require(path.join(root, 'public/world-splat-fx.js'));
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }

// 1. .splat round-trip
{
  const buf = new ArrayBuffer(64); const dv = new DataView(buf); const u8 = new Uint8Array(buf);
  dv.setFloat32(0, 1.5, true); dv.setFloat32(4, -2, true); dv.setFloat32(8, 3.25, true);
  dv.setFloat32(12, 0.1, true); dv.setFloat32(16, 0.2, true); dv.setFloat32(20, 0.3, true);
  u8.set([255, 128, 0, 200], 24); u8.set([128, 128, 128, 255], 28);
  dv.setFloat32(32, 0, true); u8.set([0, 0, 0, 0], 56); u8.set([128, 128, 128, 255], 60);
  const c = S.parseSplatBuffer(u8);
  ok(c.count === 2, 'splat count');
  ok(Math.abs(c.positions[0] - 1.5) < 1e-6 && Math.abs(c.positions[2] - 3.25) < 1e-6, 'splat positions');
  ok(Math.abs(c.colors[1] - 128 / 255) < 1e-6 && Math.abs(c.colors[3] - 200 / 255) < 1e-6, 'splat colors');
  ok(Math.abs(Math.hypot(...c.rotations.subarray(0, 4)) - 1) < 1e-5, 'splat rotation normalized');
  let threw = false; try { S.parseSplatBuffer(new Uint8Array(10)); } catch (e) { threw = true; }
  ok(threw, 'splat bad length throws');
}

// 2. PLY ascii gaussian
{
  const ply = ['ply', 'format ascii 1.0', 'element vertex 1',
    'property float x', 'property float y', 'property float z',
    'property float scale_0', 'property float scale_1', 'property float scale_2',
    'property float rot_0', 'property float rot_1', 'property float rot_2', 'property float rot_3',
    'property float opacity', 'property float f_dc_0', 'property float f_dc_1', 'property float f_dc_2',
    'end_header', '1 2 3 -2.302585 -2.302585 -2.302585 1 0 0 0 2.197225 1.772454 0 -1.772454'].join('\n');
  const c = S.parsePlyBuffer(new TextEncoder().encode(ply));
  ok(c.count === 1 && Math.abs(c.positions[1] - 2) < 1e-6, 'ply ascii position');
  ok(Math.abs(c.scales[0] - 0.1) < 1e-4, 'ply log scale exp');
  ok(Math.abs(c.colors[3] - 0.9) < 1e-3, 'ply opacity sigmoid');
  ok(Math.abs(c.colors[0] - 1) < 1e-3 && Math.abs(c.colors[2]) < 1e-3, 'ply f_dc to rgb');
}

// 3. PLY binary
{
  const header = ['ply', 'format binary_little_endian 1.0', 'element vertex 1',
    'property float x', 'property float y', 'property float z',
    'property uchar red', 'property uchar green', 'property uchar blue', 'end_header', ''].join('\n');
  const hb = new TextEncoder().encode(header);
  const body = new ArrayBuffer(15); const dv = new DataView(body);
  dv.setFloat32(0, 4, true); dv.setFloat32(4, 5, true); dv.setFloat32(8, 6, true);
  new Uint8Array(body).set([10, 20, 30], 12);
  const all = new Uint8Array(hb.length + 15); all.set(hb); all.set(new Uint8Array(body), hb.length);
  const c = S.parsePlyBuffer(all);
  ok(Math.abs(c.positions[0] - 4) < 1e-6 && Math.abs(c.colors[2] - 30 / 255) < 1e-6, 'ply binary parse');
}

// 4. Depth sort back-to-front (identity view: depth = -z)
{
  const pos = new Float32Array([0, 0, -1, 0, 0, -5, 0, 0, -3]);
  const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const order = S.sortIndicesByDepth(pos, view);
  ok(order[0] === 1 && order[1] === 2 && order[2] === 0, 'sort farthest first');
}

// 5. Covariance PSD + projection
{
  const cov = S.covariance3([0.2, 0.1, 0.05], [0, 0, 0, 1]);
  ok(Math.abs(cov[0] - 0.04) < 1e-9 && Math.abs(cov[4] - 0.01) < 1e-9, 'covariance diagonal');
  const p = S.projectCovariance2D(cov, [0, 0, -2], 500);
  ok(p.a > 0.3 && p.c > 0.3 && p.a * p.c - p.b * p.b > 0, 'projected covariance positive definite');
}

// 6. Budget governor
{
  ok(S.budgetPlan(1000, 'phone').stride === 1, 'budget under cap');
  const plan = S.budgetPlan(1000000, 'phone');
  ok(plan.draw <= S.TIERS.phone && plan.stride > 1, 'budget caps phone tier');
}

// 7. Editable cloud
{
  const c = S.makeCloud(2); const e = S.editableCloud(c);
  e.setColor(0, 1, 0, 0, 0.5); e.translate(1, 0, 0);
  ok(c.colors[3] === 0.5 && c.positions[0] === 1, 'editable setColor/translate');
  ok(e.stats().count === 2, 'editable stats');
}

// 8. Combat fx: bursts spawn, integrate, fade out
{
  const fx = Fx.createFx(500);
  const n = fx.spawnHitBurst([0, 1, 0], 'fire');
  ok(n === 26 && fx.aliveCount() === 26, 'hit burst spawns');
  const ring = fx.spawnRingBurst([0, 1, 0], 'sun', { points: 6, perEdge: 5 });
  ok(ring === 30, 'ring burst star polygon count');
  fx.update(0.1);
  ok(fx.aliveCount() === 56, 'fx alive after step');
  for (let t = 0; t < 20; t++) fx.update(0.1);
  ok(fx.aliveCount() === 0, 'fx fully fades');
  const kill = fx.spawnKillBurst([0, 0, 0], 'void');
  ok(kill === 60 + 36, 'kill burst count');
  ok(Object.keys(Fx.PALETTES).length === 8, 'eight element palettes');
}

// 9. Detail layers: anisotropy, sacred sampling, detail bursts, profiles
{
  const fx = Fx.createFx(2000);
  fx.spawnHitBurst([0, 1, 0], 'blade', { count: 40 });
  let aniso = 0, layers = new Set();
  for (let i = 0; i < fx.cloud.count; i++) {
    if (fx.cloud.colors[i * 4 + 3] <= 0) continue;
    const sx = fx.cloud.scales[i * 3], sy = fx.cloud.scales[i * 3 + 1];
    if (sx / Math.max(1e-6, sy) > 3) aniso++;
  }
  ok(aniso >= 5, 'hit burst has anisotropic streak splats');
  const geo = Fx.sampleSacredGeometry('sun', 1);
  ok(geo.length > 60 && geo.some(p => p.gold), 'sacred geometry samples star + gold nodes');
  ok(Fx.sampleSacredGeometry('nature', 2).every(p => Math.hypot(p.x, p.z) <= 2.01), 'sacred geometry respects radius');
  const q = Fx.quatAlignX(0, 1, 0);
  ok(Math.abs(Math.hypot(...q) - 1) < 1e-6, 'quatAlignX normalized');
  const before = fx.aliveCount();
  const detail = fx.spawnDetailBurst([0, 1, 0], 'void');
  ok(detail > 100 && fx.aliveCount() === before + detail, 'detail burst layers hit + geometry + motes');
  const killD = fx.spawnDetailKillBurst([0, 1, 0], 'fire');
  ok(killD > detail, 'detail kill burst is bigger');
  ok(Fx.PROFILES.wind.swirl > Fx.PROFILES.blade.swirl && Fx.PROFILES.water.rise < 0, 'element motion profiles distinct');
  for (let t = 0; t < 30; t++) fx.update(0.1);
  ok(fx.aliveCount() === 0, 'detail fx fully fades');
}

console.log(`\nworld-splats: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
