'use strict';
/* tools/fix-dress-landmark-colliders.cjs — Pass 14 (2026-11-28): repair/check realm-landmark
 * collider radii in public/assets/world/realm-dress-v1.json.
 *
 * Dress data is Blender-owned (tools/blender_dress.py dress_export reads dress_col props), so a
 * re-export from a stale .blend would restore the pre-Pass-12 r12 values. Since Pass 14 the
 * exporter overrides landmark col with the measured doorway-capped radius
 * (tools/dress_landmark_col.py); this script is the Blender-free equivalent for the shipped
 * JSON: it re-measures each landmark GLB exactly like tools/gen-realm-towns.cjs landmarkCol()
 * and rewrites only the landmark "col" numbers (all other bytes preserved, idempotent).
 *
 *   node tools/fix-dress-landmark-colliders.cjs           # repair in place (no-op when correct)
 *   node tools/fix-dress-landmark-colliders.cjs --check   # exit 1 if any landmark col regressed
 *   node tools/fix-dress-landmark-colliders.cjs --file <path> [--check]
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DEFAULT_FILE = path.join(ROOT, 'public', 'assets', 'world', 'realm-dress-v1.json');

/* Measurement: same GLB reader + doorway cap as tools/gen-realm-towns.cjs (Pass 12). */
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
  const col = target <= lo ? Math.ceil(target * 10 - 1e-9) / 10 : Math.floor(lo * 10 + 1e-9) / 10;
  return { col, margin: 40 - stop(col) };
}

/* Rewrite only landmark "col" numbers, preserving every other byte. Landmark blocks in the
 * shipped file are ordered file,x,z,yaw,h,col; the post-parse verification below fails closed
 * (throws, nothing written) if that ever stops holding. */
function fixText(text) {
  const cache = {};
  const changes = [];
  let curFile = null, curH = null;
  const lines = text.split('\n').map(line => {
    const fm = line.match(/"file":\s*"([^"]+)"/);
    if (fm) { curFile = fm[1]; curH = null; return line; }
    const hm = line.match(/"h":\s*([0-9]+(?:\.[0-9]+)?)/);
    if (hm) { curH = parseFloat(hm[1]); return line; }
    const cm = line.match(/^(\s*"col":\s*)([0-9]+(?:\.[0-9]+)?)(.*)$/);
    const lm = curFile && curFile.match(/realm_landmarks_([a-z]+)_v01\.glb/);
    if (cm && lm) {
      if (curH == null) throw new Error('landmark col before h for ' + curFile);
      const realm = lm[1];
      if (!cache[realm]) cache[realm] = measure(realm);
      const e = expectedCol(cache[realm], curH);
      const before = parseFloat(cm[2]);
      changes.push({ realm, file: curFile, h: curH, before, after: e.col, margin: e.margin });
      return cm[1] + String(e.col) + cm[3];
    }
    return line;
  });
  const out = lines.join('\n');
  const data = JSON.parse(out); // throws on malformed output; caller must not write
  let n = 0;
  Object.values(data.realms || {}).forEach(items => items.forEach(it => {
    const lm = (it.file || '').match(/realm_landmarks_([a-z]+)_v01\.glb/);
    if (!lm) return; n++;
    if (!cache[lm[1]]) cache[lm[1]] = measure(lm[1]);
    const e = expectedCol(cache[lm[1]], it.h);
    if (it.col !== e.col) throw new Error('post-fix verify failed: ' + it.file + ' col ' + it.col + ' != ' + e.col);
    if (e.margin < 2) throw new Error('post-fix doorway margin <2m: ' + it.file + ' ' + e.margin.toFixed(2));
  }));
  if (n !== changes.length) throw new Error('landmark count mismatch: parsed ' + n + ' vs rewritten ' + changes.length);
  return { text: out, changes };
}

function main(argv) {
  const check = argv.includes('--check');
  const fi = argv.indexOf('--file');
  const file = fi >= 0 ? path.resolve(argv[fi + 1]) : DEFAULT_FILE;
  const text = fs.readFileSync(file, 'utf8');
  const { text: fixed, changes } = fixText(text);
  let bad = 0;
  changes.forEach(c => {
    const ok = c.before === c.after;
    if (!ok) bad++;
    console.log((ok ? 'ok   ' : 'FIX  ') + c.realm.padEnd(8) + ' h=' + c.h + ' col ' + c.before + ' -> ' + c.after + ' margin ' + c.margin.toFixed(2) + 'm');
  });
  if (changes.length !== 5) { console.error('expected 5 dress landmarks, found ' + changes.length); process.exit(2); }
  if (check) {
    if (bad) { console.error(bad + ' landmark col value(s) regressed below measured doorway-safe radii'); process.exit(1); }
    console.log('check passed: 5/5 dress landmark colliders at measured doorway-safe radii');
    return;
  }
  if (fixed !== text) { fs.writeFileSync(file, fixed); console.log('rewrote ' + bad + ' col value(s) in ' + file); }
  else console.log('no change: dress landmark colliders already correct');
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { measure, expectedCol, fixText, DEFAULT_FILE };
