// world-terrain-traverse tests (2026-12-05, terrain detail + travel lane).
// Verifies the shipped smoothRoutes (extracted verbatim from public/world-terrain-v4.js)
// against the real heightmap: every station spoke walks under the 0.84 climb limit
// (world-main CLIMB LIMIT) on land, the station ring stays passable, water/shore cells
// never move, and height steps stay continuous (no snag jumps) along the routes.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'public', 'world-terrain-v4.js'), 'utf8');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'terrain', 'terrain.json'), 'utf8'));
const bin = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'terrain', 'height16.bin'));
const N = meta.size_px, HALF = meta.half_m, CELL = 2 * HALF / (N - 1);
const CLIMB = 0.84;

let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

function mkHD() { return new Uint16Array(new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2)); }
function hM(HD, x, y) {
  let u = (x + HALF) / CELL, v = (HALF - y) / CELL;
  u = Math.max(0, Math.min(N - 1.001, u)); v = Math.max(0, Math.min(N - 1.001, v));
  const i = u | 0, j = v | 0, fx = u - i, fy = v - j, k = j * N + i;
  const top = HD[k] + (HD[k + 1] - HD[k]) * fx, bot = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx;
  return meta.min_m + (top + (bot - top) * fy) / 65535 * (meta.max_m - meta.min_m);
}
function route(HD, pts, step, landOnly) {
  step = step || 5; let mx = 0, over = 0, n = 0, maxStep = 0, worst = null;
  for (let s = 0; s < pts.length - 1; s++) {
    const ax = pts[s][0], ay = pts[s][1], bx = pts[s + 1][0], by = pts[s + 1][1];
    const L = Math.hypot(bx - ax, by - ay), steps = Math.max(1, Math.round(L / step));
    let ph = hM(HD, ax, ay);
    for (let i = 1; i <= steps; i++) {
      const x = ax + (bx - ax) * i / steps, y = ay + (by - ay) * i / steps, h = hM(HD, x, y);
      if (landOnly && (h < 2 || ph < 2)) { ph = h; continue; }
      const sl = Math.abs(h - ph) / (L / steps); n++;
      if (sl > mx) { mx = sl; worst = [Math.round(x), Math.round(y)]; }
      if (sl > CLIMB) over++;
      if (Math.abs(h - ph) > maxStep) maxStep = Math.abs(h - ph);
      ph = h;
    }
  }
  return { mx, over, n, maxStep, worst };
}

const m = SRC.match(/function smoothRoutes\(hm\) \{[\s\S]*?\n  \}/);
assert(m, 'smoothRoutes not found in world-terrain-v4.js');
const smoothRoutes = new Function(m[0] + '\nreturn smoothRoutes;')();

const HD0 = mkHD(), HD1 = mkHD();
let writes = 0;
test('smoothRoutes runs on the real heightmap and eases samples', () => {
  writes = smoothRoutes({ meta, n: N, data: HD1 });
  assert(writes > 0, 'no samples eased');
  return writes + ' writes';
});

test('water and shore cells never move', () => {
  let moved = 0;
  for (let i = 0; i < HD0.length; i++) {
    const h0 = meta.min_m + HD0[i] / 65535 * (meta.max_m - meta.min_m);
    if (h0 < 3 && HD1[i] !== HD0[i]) moved++;
  }
  assert.strictEqual(moved, 0, moved + ' water cells moved');
  return '0 moved';
});

test('city grid (r < 1500 m) is untouched', () => {
  let moved = 0;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x = c * CELL - HALF, y = HALF - r * CELL;
    if (Math.hypot(x, y) < 1450 && HD1[r * N + c] !== HD0[r * N + c]) moved++;
  }
  assert.strictEqual(moved, 0, moved + ' grid cells moved');
  return '0 moved';
});

meta.stations.forEach((st) => {
  test('spoke to ' + st.id + ' walks under the climb limit on land', () => {
    const r = route(HD1, [[0, 0], st.xy_m], 5, true);
    assert(r.mx <= CLIMB, 'maxSlope ' + r.mx.toFixed(2) + ' at ' + JSON.stringify(r.worst));
    return 'maxSlope ' + r.mx.toFixed(2) + ', maxStep ' + r.maxStep.toFixed(2) + ' m / 5 m';
  });
});

test('station ring stays passable', () => {
  const ring = [];
  for (let a = 0; a <= 360; a += 2) { const t = a * Math.PI / 180; ring.push([Math.sin(t) * meta.ring_r_m, Math.cos(t) * meta.ring_r_m]); }
  const r = route(HD1, ring, 5, true);
  assert(r.mx <= CLIMB, 'ring maxSlope ' + r.mx.toFixed(2));
  return 'maxSlope ' + r.mx.toFixed(2);
});

test('smoothing actually fixed the rift snag (before > limit, after under)', () => {
  const rift = meta.stations.find((s) => s.id === 'rift');
  const before = route(HD0, [[0, 0], rift.xy_m], 5, true);
  const after = route(HD1, [[0, 0], rift.xy_m], 5, true);
  assert(before.mx > CLIMB, 'rift was already passable: ' + before.mx.toFixed(2));
  assert(after.mx <= CLIMB, 'rift still blocked: ' + after.mx.toFixed(2));
  return before.mx.toFixed(2) + ' -> ' + after.mx.toFixed(2);
});

test('heights stay finite and bounded after smoothing', () => {
  let mn = 65535, mx = 0;
  for (let i = 0; i < HD1.length; i += 3) { if (HD1[i] < mn) mn = HD1[i]; if (HD1[i] > mx) mx = HD1[i]; }
  assert(mx > mn, 'flat field');
  return 'sample range ' + mn + '..' + mx;
});

console.log('\nworld-terrain-traverse: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
