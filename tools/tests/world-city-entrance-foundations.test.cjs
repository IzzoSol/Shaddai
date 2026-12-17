// City entrance, walls, roads, building bases (2026-11-30).
// Guards: wall openings align to the four gate boulevards, road junctions are derived
// from the designed road graph, and every district model foundation plan is grounded
// (buried skirt) with entry steps on the door side (ramp for gardens).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const REPO = path.resolve(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name, detail || ''); } }

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(REPO, 'public', 'world-city-layout.js'), 'utf8'), { window, Math, console }, { filename: 'world-city-layout.js' });
vm.runInNewContext(fs.readFileSync(path.join(REPO, 'public', 'world-clusters-v4.js'), 'utf8'), { window, Math, console }, { filename: 'world-clusters-v4.js' });
const CL = window.WorldCityLayout;
const I = window.__clustersV4Internals;
const L = JSON.parse(fs.readFileSync(path.join(REPO, 'public', 'assets', 'world', 'grid-fabric-districts-v1.json'), 'utf8'));

ok('layout: wallPlan + roadJunctions exposed', CL && typeof CL.wallPlan === 'function' && typeof CL.roadJunctions === 'function');
const w = CL.wallPlan();
ok('wall: radius beyond outer ring road', w.radiusM === 1385, 'r=' + w.radiusM);
ok('wall: 704 segments after gate gaps', w.segments.length === 704, 'n=' + w.segments.length);
ok('wall: 172 piers (end towers own the opening edges)', w.piers.length === 172, 'n=' + w.piers.length);
ok('wall: gate gap is 48.3 m', Math.abs(w.gapM - 48.3) < 0.2, 'gap=' + w.gapM);
function angDist(a, b) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
ok('wall: no segment within 1 deg of a gate axis', w.segments.every((s) => w.gates.every((g) => angDist(s.deg, g) >= 1.0)));
ok('wall: gates are the four diagonal boulevards', JSON.stringify(w.gates) === JSON.stringify([45, 135, 225, 315]));
ok('wall: segments sit on the wall radius', w.segments.every((s) => Math.abs(Math.hypot(s.x_m, s.y_m) - w.radiusM) < 0.01));

const junctions = CL.roadJunctions(L.roads);
ok('roads: 243 junctions (241 + west park avenue T-joins at ring 560 and park circle, arms >= 3)', junctions.length === 243, 'n=' + junctions.length);
ok('roads: junction pads carry the widest incident road', junctions.every((j) => j.w >= 14 && j.degree >= 3));
const avenue = L.roads.filter((r) => r.district === 'park' && r.y0 === 0 && r.y1 === 0);
ok('roads: west park avenue present exactly once (-560,0)->(-666,0) w22', avenue.length === 1 && avenue[0].x0 === -560 && avenue[0].x1 === -666 && avenue[0].w === 22, JSON.stringify(avenue));

const layoutSrc = fs.readFileSync(path.join(REPO, 'public', 'world-city-layout.js'), 'utf8');
ok('layout: kerbs + markings + junction meshes present', layoutSrc.includes('city-road-kerbs') && layoutSrc.includes('city-road-markings') && layoutSrc.includes('city-road-junctions'));
ok('layout: wall parts present', layoutSrc.includes('city-wall-segments') && layoutSrc.includes('city-wall-piers') && layoutSrc.includes('city-wall-caps') && layoutSrc.includes('city-wall-towers'));
ok('layout: approach walls + lantern posts + gate steps present', layoutSrc.includes('city-approach-walls') && layoutSrc.includes('city-gate-lantern-posts') && layoutSrc.includes('city-gate-steps'));
ok('layout: api returns construction counts', layoutSrc.includes('kerbs: kerbs.length') && layoutSrc.includes('wallSegments: wallSegments.length'));

ok('clusters: foundationPlan exposed', I && typeof I.foundationPlan === 'function');
const sizes = {
  'sc-storefront-s': { x: 17, y: 4.5, z: 17 },
  'sc-tower-spire': { x: 17, y: 48, z: 17 },
  'sc-techlab': { x: 18, y: 9, z: 18 },
  'sc-garden': { x: 17, y: 4.5, z: 17 }
};
for (const [key, size] of Object.entries(sizes)) {
  const fp = I.foundationPlan(size, key);
  const skirt = fp.boxes.find((b) => b.role === 'skirt');
  const plinth = fp.boxes.find((b) => b.role === 'plinth');
  ok(`foundation ${key}: skirt buried below ground`, !!skirt && skirt.y0 < 0 && skirt.y1 >= 0, JSON.stringify(skirt));
  ok(`foundation ${key}: plinth rises above ground`, !!plinth && plinth.y1 > 0.1);
  ok(`foundation ${key}: four corner blocks`, fp.boxes.filter((b) => b.role === 'corner').length === 4);
  ok(`foundation ${key}: layered base trim (apron/shadowgap/cap2)`, ['apron', 'shadowgap', 'cap2'].every((r) => fp.boxes.some((b) => b.role === r)));
  ok(`foundation ${key}: plinth joints + corner quoins`, fp.boxes.filter((b) => b.role === 'joint').length === 11 && fp.boxes.filter((b) => b.role === 'quoin').length === 8);
  ok(`foundation ${key}: detail boxes grounded`, fp.boxes.every((b) => b.y1 > b.y0 && b.x1 > b.x0 && b.z1 > b.z0));
  if (key === 'sc-garden') {
    ok('foundation sc-garden: ramp instead of steps', fp.boxes.some((b) => b.role === 'ramp') && !fp.boxes.some((b) => b.role === 'step'));
  } else {
    const steps = fp.boxes.filter((b) => b.role === 'step');
    ok(`foundation ${key}: three front steps`, steps.length === 3 && steps.every((b) => b.z0 >= size.z / 2 - 0.001));
    ok(`foundation ${key}: gold threshold at door side`, fp.boxes.some((b) => b.role === 'threshold' && b.hex === 0xffcf4a));
    ok(`foundation ${key}: steps descend outward`, steps[0].y1 > steps[1].y1 && steps[1].y1 > steps[2].y1);
    ok(`foundation ${key}: step cheeks + nosings`, fp.boxes.filter((b) => b.role === 'cheek').length === 2 && fp.boxes.filter((b) => b.role === 'nosing').length === 3);
  }
}
const clustersSrc = fs.readFileSync(path.join(REPO, 'public', 'world-clusters-v4.js'), 'utf8');
ok('clusters: foundations wired at every LOD', clustersSrc.includes('parts(gs[2].scene, null, key)') && clustersSrc.includes('foundationPart(size, _fkey)'));
ok('clusters: foundations off-switch present', clustersSrc.includes('foundations=0'));

console.log(`world-city-entrance-foundations: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
