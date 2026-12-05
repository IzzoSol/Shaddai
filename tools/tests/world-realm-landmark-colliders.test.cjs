'use strict';
/**
 * tools/tests/world-realm-landmark-colliders.test.cjs — Pass 12 (2026-11-28).
 * Realm-landmark collider radii in realm-dress-v1.json / realm-towns-v2.json were flat
 * r12 / r22 m against measured footprints of 30-39 m (dress) and 28-51 m (towns, scaled):
 * players could walk 8-29 m into the buildings. Radii are now the widest ground-shaft
 * part tangent radius (Pass 7 city precedent), scaled by h/rawH, capped so the interior
 * swap (ACTIVATE_M=40 m from the room rect, world-interiors-v3.js) triggers >=2 m before
 * the player (radius 0.55 m, world-actions.js) is stopped on the entry-side door approach.
 * This test re-measures the GLBs and pins both data files to the computed values.
 * Run: node tools/tests/world-realm-landmark-colliders.test.cjs
 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

function glbJson(file) { const b = fs.readFileSync(file); return JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString('utf8')); }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
function trs(n) { if (n.matrix) return n.matrix.slice(); const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], x = q[0], y = q[1], z = q[2], w = q[3]; const m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= s[c]; m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; return m; }
const xf = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

function measure(realm) {
  const g = glbJson(path.join(ROOT, 'public', 'assets', 'kits', 'shaddai_realm_landmarks_' + realm + '_v01.glb'));
  const prims = []; let hook = null, door = null;
  function walk(ni, pm) {
    const n = g.nodes[ni], m = mul(pm, trs(n));
    if (/^hook_interior_/.test(n.name || '')) hook = { p: xf(m, [0, 0, 0]), w: (n.extras || {}).interior_w || 12, d: (n.extras || {}).interior_d || 10 };
    if (/^door_/.test(n.name || '')) door = xf(m, [0, 0, 0]);
    if (n.mesh != null) g.meshes[n.mesh].primitives.forEach(pr => {
      const a = g.accessors[pr.attributes.POSITION], mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      for (const cx of [a.min[0], a.max[0]]) for (const cy of [a.min[1], a.max[1]]) for (const cz of [a.min[2], a.max[2]]) { const p = xf(m, [cx, cy, cz]); for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); } }
      prims.push({ mn, mx });
    });
    (n.children || []).forEach(c => walk(c, m));
  }
  const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  (g.scenes[g.scene || 0].nodes || []).forEach(ni => walk(ni, I4));
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  prims.forEach(p => { for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p.mn[i]); mx[i] = Math.max(mx[i], p.mx[i]); } });
  const cx = (mn[0] + mx[0]) / 2, cz = (mn[2] + mx[2]) / 2;
  let shaftR = 0;
  prims.forEach(p => {
    if (p.mn[1] > mn[1] + 2 || p.mx[1] < mn[1] + 3) return;
    shaftR = Math.max(shaftR, Math.max(Math.abs((p.mn[0] + p.mx[0]) / 2 - cx) + (p.mx[0] - p.mn[0]) / 2, Math.abs((p.mn[2] + p.mx[2]) / 2 - cz) + (p.mx[2] - p.mn[2]) / 2));
  });
  return { shaftR, rawH: mx[1] - mn[1], D: mx[2] - mn[2], cx, cz, hook, door };
}
function expectedCol(m, h) {
  const s = h / m.rawH, target = m.shaftR * s;
  const hx = (m.hook.p[0] - m.cx) * s, hz = (m.hook.p[2] - m.cz) * s, dx = (m.door[0] - m.cx) * s;
  const doorRelZ = m.door[2] - m.cz, side = m.D / 2 - doorRelZ <= doorRelZ + m.D / 2 ? 1 : -1;
  const stop = r => { const pz = side * Math.sqrt(Math.max(0, (r + 0.55) ** 2 - dx * dx)); return Math.hypot(Math.max(0, Math.abs(dx - hx) - m.hook.w * s / 2), Math.max(0, Math.abs(pz - hz) - m.hook.d * s / 2)); };
  let lo = 0, hi = 300; for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; (stop(mid) <= 38) ? lo = mid : hi = mid; }
  return { col: target <= lo ? Math.ceil(target * 10 - 1e-9) / 10 : Math.floor(lo * 10 + 1e-9) / 10, margin: 40 - stop(target <= lo ? Math.ceil(target * 10 - 1e-9) / 10 : Math.floor(lo * 10 + 1e-9) / 10) };
}

const dress = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'realm-dress-v1.json'), 'utf8'));
const towns = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'realm-towns-v2.json'), 'utf8'));
const REALMS = ['arctic', 'desert', 'ocean', 'void', 'volcano'];
const M = {}; REALMS.forEach(r => { M[r] = measure(r); });

test('measured shaft radii match the Pass 7 table (footR 34/30.15/31/32/39.2)', () => {
  const want = { arctic: 34, desert: 30.15, ocean: 31, void: 32, volcano: 39.2 };
  REALMS.forEach(r => assert.ok(Math.abs(M[r].shaftR - want[r]) < 0.05, r + ' shaftR ' + M[r].shaftR));
});

test('dress data: 5 landmark entries, col = measured doorway-safe radius', () => {
  let n = 0;
  Object.entries(dress.realms).forEach(([realm, items]) => items.forEach(it => {
    if (!/realm_landmarks/.test(it.file)) return; n++;
    const e = expectedCol(M[realm], it.h);
    assert.strictEqual(it.col, e.col, realm + ' dress col ' + it.col + ' != ' + e.col);
    assert.ok(e.margin >= 2, realm + ' dress doorway margin ' + e.margin.toFixed(2));
  }));
  assert.strictEqual(n, 5);
});

test('towns data: 5 landmark entries, col = measured doorway-safe radius', () => {
  let n = 0;
  towns.towns.forEach(tw => tw.items.forEach(it => {
    if (!/realm_landmarks/.test(it.file)) return; n++;
    const e = expectedCol(M[tw.realm], it.h);
    assert.strictEqual(it.col, e.col, tw.realm + ' town col ' + it.col + ' != ' + e.col);
    assert.ok(e.margin >= 2, tw.realm + ' town doorway margin ' + e.margin.toFixed(2));
  }));
  assert.strictEqual(n, 5);
});

test('volcano town is the doorway-capped case (full radius would seal the plaza-side door approach)', () => {
  const tw = towns.towns.find(t => t.realm === 'volcano');
  const lm = tw.items.find(i => /realm_landmarks/.test(i.file));
  const full = M.volcano.shaftR * (lm.h / M.volcano.rawH);
  assert.ok(lm.col < full - 5, 'col ' + lm.col + ' vs full ' + full.toFixed(1));
  assert.strictEqual(lm.col, 43.2);
});

test('no neighbour building centre sits inside a landmark collider (towns)', () => {
  towns.towns.forEach(tw => {
    const lm = tw.items.find(i => /realm_landmarks/.test(i.file)); if (!lm) return;
    tw.items.forEach(it => { if (it !== lm) assert.ok(Math.hypot(it.x - lm.x, it.z - lm.z) > lm.col, tw.id + ' neighbour inside landmark circle'); });
  });
});

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
