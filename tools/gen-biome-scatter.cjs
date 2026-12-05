/* tools/gen-biome-scatter.cjs — writes public/assets/world/biome-scatter-v1.json (owner 2026-10-23: "there should be a forest in the green and
 * desert in the sand mountains and terrain in the mountains"). The CC0 nature pass (world-nature.js) is ~60 trees/km2 in one forest and nothing
 * in the desert or mountains; this adds code-built species (world-biome-scatter.js / tools/blender/realm_finish_to_blender.py build the same
 * meshes) at real densities, per realm, on the real heightfield (height16.bin) so slopes and summits get rocks and snow pines.
 * Entry = [species, x_m, z_m (game frame, z south), scale, rot_deg]. Ground height is resolved at runtime (game heightAt / Blender raycast).
 *   node tools/gen-biome-scatter.cjs
 */
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '../public'), M = JSON.parse(fs.readFileSync(PUB + '/assets/terrain/terrain.json'));
const HB = fs.readFileSync(PUB + '/assets/terrain/height16.bin'), N = Math.round(Math.sqrt(HB.length / 2)), HALF = M.half_m, NM1 = N - 1;
const HD = new Uint16Array(HB.buffer, HB.byteOffset, N * N);
function h(x, z) { let u = (x + HALF) * NM1 / (2 * HALF), v = (z + HALF) * NM1 / (2 * HALF); u = Math.max(0, Math.min(NM1 - 1e-6, u)); v = Math.max(0, Math.min(NM1 - 1e-6, v));
  const i = u | 0, j = v | 0, fx = u - i, fy = v - j, k = j * N + i, t = HD[k] + (HD[k + 1] - HD[k]) * fx, b = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx; return M.min_m + (M.max_m - M.min_m) / 65535 * (t + (b - t) * fy); }
function slope(x, z) { const d = 6; return Math.hypot(h(x + d, z) - h(x - d, z), h(x, z + d) - h(x, z - d)) / (2 * d); }
const ROADS = JSON.parse(fs.readFileSync(PUB + '/assets/world/realm-roads-v1.json')), TOWNS = JSON.parse(fs.readFileSync(PUB + '/assets/world/realm-towns-v2.json'));
const ZONES = JSON.parse(fs.readFileSync(PUB + '/assets/world/city-zones-v1.json'));
// keep-outs in the game frame (x, z south): road + spur polylines (Blender y -> -z), river lines, town discs, station towns, star city, terrace
const segs = []; const CELL = 100, grid = {};
function addLine(pts, pad) { for (let i = 0; i + 1 < pts.length; i++) { const s = { a: pts[i], b: pts[i + 1], pad }; segs.push(s);
  for (let gx = Math.floor((Math.min(s.a[0], s.b[0]) - pad) / CELL); gx <= Math.floor((Math.max(s.a[0], s.b[0]) + pad) / CELL); gx++)
    for (let gz = Math.floor((Math.min(s.a[1], s.b[1]) - pad) / CELL); gz <= Math.floor((Math.max(s.a[1], s.b[1]) + pad) / CELL); gz++) (grid[gx + ',' + gz] = grid[gx + ',' + gz] || []).push(s); } }
ROADS.roads.forEach(r => addLine(r.pts.map(p => [p[0], -p[1]]), 14)); ROADS.spurs.forEach(r => addLine(r.pts.map(p => [p[0], -p[1]]), 12));
ZONES.rivers.forEach(rv => addLine((rv.points || rv).map(p => [p[0], -p[1]]), 22));
const discs = TOWNS.towns.map(t => [t.c[0], t.c[1], 175]);
(M.stations || []).forEach(s => { const p = s.pos_m || s.pos || s.at; if (p) discs.push([p[0], -p[1], 240]); });
[[0, 2829], [31, 2829], [54, 2829], [90, 2829], [142.1, 2829], [225, 2829], [299.1, 2829], [333.4, 2829]].forEach(([d, r]) => discs.push([r * Math.sin(d * Math.PI / 180), -r * Math.cos(d * Math.PI / 180), 240]));
discs.push([4330 * Math.sin(97 * Math.PI / 180), -4330 * Math.cos(97 * Math.PI / 180), 560]);
const EMB = M.features && M.features.emberfall; if (EMB) discs.push([EMB.terrace_centre_m[0], -EMB.terrace_centre_m[1], (EMB.terrace_r_m || 175) + 10]);
const VOIDF = M.features && M.features.void; if (VOIDF) discs.push([VOIDF.pit_centre_m[0], -VOIDF.pit_centre_m[1], VOIDF.pit_r_m + 40]);
// castle terrace keep-out (2026-11-28 castle scale lane): hero-castle atlas [292 deg, 0.815 of 4800 m] in world-layout.js realmModels;
// terrace outer radius ~137.4 m at len 150 (world-realmprops.js buildCastleGrounds) — disc 140 m keeps scatter off the pad/moat/tiers.
{ const cr = 0.815 * 4800, ca = 292 * Math.PI / 180; discs.push([cr * Math.sin(ca), -cr * Math.cos(ca), 140]); }
// castle winding-road keep-out (2026-11-28 pass 20): the approach ribbon wraps ~331° around the
// platform to the darkvault road endpoint (world-realmprops.js buildCastleGrounds roadCtrl, same
// polar control points [angleDeg rel. station dir, radius_m]); exclude scatter from the ribbon
// corridor (pad 12 m, spur precedent) so no tree/shrub sits on the road.
{ const cr = 0.815 * 4800, ca = 292 * Math.PI / 180, C = [cr * Math.sin(ca), -cr * Math.cos(ca)];
  const dv = (M.stations || []).find(s => s.id === 'darkvault');
  const S = dv && dv.xy_m ? [dv.xy_m[0], -dv.xy_m[1]] : [C[0] + 1156, C[1] + 90];
  const fanA = Math.atan2(S[1] - C[1], S[0] - C[0]);
  const ctrl = [[0, 133.4], [0, 143.9], [-18, 152], [-42, 163], [-70, 158], [-100, 170], [-130, 162], [-158, 172], [-182, 164], [-208, 171], [-235, 160], [-262, 168], [-288, 158], [-310, 166], [-322, 172], [-326, 190], [-328.5, 240], [-330, 310], [-341.49, 619.2], [-336.31, 595.0], [-333.10, 583.2], [-330.74, 576.1]]   // tail = 2026-11-28 tangential junction merge (world-realmprops roadCtrl)
    .map(([deg, r]) => { const a = fanA + deg * Math.PI / 180; return [C[0] + Math.cos(a) * r, C[1] + Math.sin(a) * r]; });
  const pts = [];
  for (let i = 0; i + 1 < ctrl.length; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let s = 0; s < 12; s++) { const t = s / 12, t2 = t * t, t3 = t2 * t;
      pts.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]); }
  }
  pts.push(ctrl[ctrl.length - 1]);
  addLine(pts, 12);
}
function blocked(x, z) {
  for (const d of discs) if (Math.hypot(x - d[0], z - d[1]) < d[2]) return true;
  const L = grid[Math.floor(x / CELL) + ',' + Math.floor(z / CELL)] || [];
  for (const s of L) { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2)); if (Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t) < s.pad) return true; }
  return false;
}
function realmAt(x, z) {   // compass: 0 = north (-z), clockwise
  const c = (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360, r = Math.hypot(x, z);
  let best = null; for (const R of M.realms) { const c0 = R.c0, c1 = R.c1 < c0 ? R.c1 + 360 : R.c1, cc = c < c0 ? c + 360 : c; if (cc >= c0 && cc <= c1 && r >= R.r0_m && r <= (R.r1_m || M.rim_m)) { if (!best || R.id === 'forest') best = R; } }
  return best ? best.id : null;
}
let seed = 20261023; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
// JS replica of the terrain shader's value noise (world-terrain-v4 tvH/tvN) so scatter can follow shader features like the swamp pools
function tvH(px, py) { px *= 127.1; py *= 311.7; px -= Math.floor(px); py -= Math.floor(py); const d = px * (px + 34.5) + py * (py + 34.5); px += d; py += d; const v = px * py; return v - Math.floor(v); }
function tvN(px, py) { const ix = Math.floor(px), iy = Math.floor(py); let fx = px - ix, fy = py - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = tvH(ix, iy), b = tvH(ix + 1, iy), c = tvH(ix, iy + 1), d = tvH(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
// species weights per realm (per km2). Clustered species place in groves: a seed point then 4-14 neighbours within 40 m.
const PLAN = {   // densities raised 2026-11-28 (terrain depth pass: ground read barren at 55–170 trees/km2); r2: forest floor reads as forest; r3: massive walk-through forest + swampier swamp; r4: canopy/understory/swamp/meadow richness; lane13 (2026-11-29): giant 175->210 + bigger scale, lily 340->420, fern up — swamp/forest read polish
  forest:     { pine: 520, broad: 640, giant: 210, shrub: 380, fern: 300 },
  darkforest: { pine: 300, reed: 1050, snag: 120, lily: 420, fern: 140, crystal: 20, boulder: 45, shrub: 160 },   // reeds + dead snags up, pines down: swamp must not read as forest (2026-11-28 r3); lily pads on pools (r4)
  meadow:     { broad: 200, shrub: 260, bloom: 300, boulder: 22 },
  arctic:     { snowpine: 230, boulder: 70 },
  desert:     { hoodoo: 95, crystal: 55, shrub: 95, boulder: 70 },
  volcano:    { lavarock: 150, boulder: 45 },
  void:       { crystal: 75, boulder: 25 },
  suburb:     { shrub: 45 },
};
const GROVE = { pine: 1, broad: 1, giant: 1, snowpine: 1, hoodoo: 1, crystal: 1, reed: 1, snag: 1, fern: 1, lily: 1, bloom: 1 };
const SIZE = { pine: [0.8, 1.35], broad: [0.8, 1.3], giant: [1.0, 1.45], snag: [0.8, 1.4], snowpine: [0.8, 1.4], shrub: [0.7, 1.4], fern: [0.8, 1.6], lily: [1.0, 1.9], bloom: [0.8, 1.6], reed: [1.1, 1.9], hoodoo: [0.6, 1.6], crystal: [0.6, 1.5], boulder: [0.6, 2.2], lavarock: [0.6, 1.8], arch: [1, 1] };
const out = [], counts = {};
function tryPut(sp, x, z) {
  const r = Math.hypot(x, z); if (r < 1760 || r > 4650 || blocked(x, z)) return false;
  const g = h(x, z), sl = slope(x, z); if (g < (M.water_level_m || 2) + 0.6) return false;
  if (sl > 0.9 && sp !== 'boulder') return false;                                       // cliffs: only rocks hold
  if (sp === 'reed') { const pn = tvN(x * 3.8889 * 0.005 + 23, z * 3.8889 * 0.005 + 23); if (sl > 0.3 || pn < 0.38 || pn > 0.86) return false; }   // reeds fringe the shader swamp pools, widened to match r3 pool thresholds (tvN replica, approximate)
  if (sp === 'snag') { const pn = tvN(x * 3.8889 * 0.005 + 23, z * 3.8889 * 0.005 + 23); if (sl > 0.35 || pn < 0.4) return false; }   // snags stand in/near swamp pools and mud (2026-11-28 r3)
  if (sp === 'lily') { const pn = tvN(x * 3.8889 * 0.005 + 23, z * 3.8889 * 0.005 + 23); if (sl > 0.2 || pn < 0.48 || pn > 0.85) return false; }   // lily pads sit on shader pool water (2026-11-28 r4)
  if (sp === 'fern' && sl > 0.5) return false;   // ferns hold gentle forest floor (2026-11-28 r4)
  if (sp === 'bloom' && sl > 0.4) return false;   // meadow blooms on gentle grass (2026-11-28 r4)
  let spp = sp;
  if ((sp === 'pine' || sp === 'broad' || sp === 'giant') && g > 190) spp = 'snowpine';                    // summits turn to snow pines
  if ((sp === 'broad' || sp === 'giant') && sl > 0.45) spp = 'pine';
  const s = SIZE[spp], sc = s[0] + rnd() * (s[1] - s[0]);
  out.push([spp, Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(sc * 100) / 100, Math.round(rnd() * 360)]); counts[spp] = (counts[spp] || 0) + 1; return true;
}
// sample the annulus on a jittered 40 m lattice: each cell rolls each species of its realm with p = density * cellArea
const STEP = 40, A = STEP * STEP / 1e6;
for (let x = -4700; x <= 4700; x += STEP) for (let z = -4700; z <= 4700; z += STEP) {
  const jx = x + (rnd() - 0.5) * STEP, jz = z + (rnd() - 0.5) * STEP, R = realmAt(jx, jz); if (!R || !PLAN[R]) continue;
  for (const sp in PLAN[R]) {
    const dens = PLAN[R][sp], groveN = GROVE[sp] ? 8 : 1;
    if (rnd() < dens * A / groveN) { if (tryPut(sp, jx, jz) && GROVE[sp]) { for (let k = 0; k < 5 + Math.floor(rnd() * 11); k++) tryPut(sp, jx + (rnd() - 0.5) * 80, jz + (rnd() - 0.5) * 80);
      if (sp === 'pine' || sp === 'broad' || sp === 'giant' || sp === 'snowpine') for (let k = 0; k < 2 + Math.floor(rnd() * 4); k++) tryPut('shrub', jx + (rnd() - 0.5) * 60, jz + (rnd() - 0.5) * 60); } }   // undergrowth fringe around tree groves (2026-11-28 r2)
  }
  // MOUNTAINS anywhere outside the city: steep ground gets scree boulders, high ground gets snow pines
  const sl = slope(jx, jz), g = h(jx, jz);
  if (Math.hypot(jx, jz) > 1760 && sl > 0.5 && rnd() < 0.35) tryPut('boulder', jx, jz);
  if (Math.hypot(jx, jz) > 1760 && g > 220 && sl < 0.8 && rnd() < 0.25) tryPut('snowpine', jx, jz);
}
// TREE MAZE around the Meadowfields town (owner 2026-10-23: "add trees around the city here like a circle of trees in a maze"): three rings of
// broadleaf trees at 190 / 215 / 240 m, ~9 m apart, each ring with 3 openings staggered so you wind through; the road entrance stays open.
{ const T = TOWNS.towns.find(t => t.realm === 'meadow'); if (T) { const cx = T.c[0], cz = T.c[1], road = Math.atan2(-cx, -cz);
  [190, 215, 240].forEach((rr, ri) => { const n = Math.round(2 * Math.PI * rr / 9);
    for (let k = 0; k < n; k++) { const a = road + 2 * Math.PI * k / n, rel = ((a - road) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (rel < 0.09 || rel > 2 * Math.PI - 0.09) continue;                                                    // road gap
      if ([0, 1, 2].some(g => Math.abs(rel - (ri * 0.7 + 0.9 + g * 2.1)) < 0.07)) continue;                    // staggered maze openings
      const x = cx + Math.sin(a) * rr, z = cz + Math.cos(a) * rr; out.push([ri === 1 ? 'pine' : 'broad', Math.round(x * 10) / 10, Math.round(z * 10) / 10, 0.9 + rnd() * 0.25, Math.round(rnd() * 360)]); counts.maze = (counts.maze || 0) + 1; } }); } }
// three colossal rock arches in the Sand Sea (TURTLE: rock arches), on open dune ground
for (const [d, r] of [[22, 3900], [36, 3650], [27, 4300]]) { const x = r * Math.sin(d * Math.PI / 180), z = -r * Math.cos(d * Math.PI / 180); if (!blocked(x, z)) { out.push(['arch', Math.round(x), Math.round(z), 1, Math.round(d + 90)]); counts.arch = (counts.arch || 0) + 1; } }
const OUTJ = process.env.SCATTER_OUT || (PUB + '/assets/world/biome-scatter-v1.json');
fs.writeFileSync(OUTJ, JSON.stringify({ version: 1, note: 'generated by tools/gen-biome-scatter.cjs - [species, x_m, z_m (game, z south), scale, rot_deg]', items: out }));
console.log('biome scatter', out.length, JSON.stringify(counts), (fs.statSync(OUTJ).size / 1024).toFixed(0) + ' KB');
