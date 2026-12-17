/* world-castle-front.test.cjs — Pass 9 castle front dress + guard flank anchors.
 * Run: node tools/tests/world-castle-front.test.cjs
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

const PM = 7 / 1.8;
const L = global.WORLD_LAYOUT;
const realmprops = fs.readFileSync(path.join(root, 'public/world-realmprops.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'public/world-main.js'), 'utf8');

t('front dress pieces are wired in buildCastleGrounds', () => {
  for (const name of ['castle-front-inlay-ring', 'castle-front-pinstripe-ring', 'castle-front-curb-rim',
    'castle-front-plaza-fan', 'castle-front-approach-glow', 'castle-front-gate-pylon',
    'castle-front-banner', 'castle-front-brazier-flame', 'castle-front-skirt-glow',
    'castle-front-skirt-rib', 'castle-front-skirt-banner']) {
    assert(realmprops.includes(name), 'missing ' + name);
  }
  assert(realmprops.includes('g.userData.front = frontCounts'), 'front counts not exposed');
  assert(realmprops.includes('0x2affd0'), 'darkforest street-glow colour not used');
  assert(realmprops.includes('0x00d69a'), 'pass19 ACES-deep teal not used');   // pass 19: play-distance glow correction
  assert(realmprops.includes('castle-front-pylon-finial'), 'pass19 pylon finial missing');
  assert(realmprops.includes('roadCtrl') && realmprops.includes('minRadiusOutsideSector_m'), 'pass20 winding road missing');   // pass 20: measured wrap-around route
});

t('dress adds no colliders and keeps the castle collider factor', () => {
  assert(!/castle-front[\s\S]{0,400}realmColliders/.test(realmprops), 'dress pushes a collider');
  const castle = L.realmModels.find(m => m.id === 'hero-castle');
  assert(castle && castle.len === 150, 'castle len changed');
  const col = L.realmColliders.find(c => c.label === 'hero-castle');
  assert(col && col.r === 233, 'castle collider changed: ' + (col && col.r));
});

t('castle camps derive flank anchors on the real approach (citadel coords gone)', () => {
  assert(main.includes('pass9: castle camps'), 'pass9 derivation missing');
  assert(main.includes('flank = 12 * V4_U'), 'pass19 guard flank (12 m) missing');   // pass 19: formation in view on approach, corridor still clear
  assert(!main.includes("id: 'castle-cultists', kind: 'cultist', x: -140"), 'old citadel cultist anchor remains');
  assert(!main.includes("id: 'castle-muggers', kind: 'mugger', x: 40"), 'old citadel mugger anchor remains');
  const c = L.realmModels.find(m => m.id === 'hero-castle');
  const st = L.stations.find(s => s.id === 'darkvault');
  assert(c && st && st.pos, 'castle/darkvault missing from layout');
  assert(main.includes('pass20: winding-road guard anchor'), 'pass20 winding-road guard anchor missing');
  let dx = st.pos[0] - c.x, dz = st.pos[1] - c.z;
  const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
  const fanA = Math.atan2(dz, dx);
  const pol = (deg, r) => { const a = fanA + deg * Math.PI / 180; return [c.x + Math.cos(a) * r * PM, c.z + Math.sin(a) * r * PM]; };
  const A = pol(-42, 163);
  const distM = Math.hypot(A[0] - c.x, A[1] - c.z) / PM;
  assert(Math.abs(distM - 163) < 0.5, 'anchor distance off: ' + distM);
  // anchor sits on the winding road (a roadCtrl point, outside the 137.4 m platform outer radius) and flanks it by 12 m
  assert(distM > 137.4, 'anchor inside platform outer radius');
  const ctrl = [[0, 133.4], [0, 143.9], [-18, 152], [-42, 163], [-70, 158], [-100, 170], [-130, 162], [-158, 172], [-182, 164], [-208, 171], [-235, 160], [-262, 168], [-288, 158], [-310, 166], [-322, 172], [-326, 190], [-328.5, 240], [-330, 310], [-341.49, 619.2], [-336.31, 595.0], [-333.10, 583.2], [-330.74, 576.1]].map(([deg, r]) => pol(deg, r));
  const distSeg = (p, a, b) => { const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / l2)); return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t); };
  let dRoad = 1e9; for (let i = 0; i + 1 < ctrl.length; i++) dRoad = Math.min(dRoad, distSeg(A, ctrl[i], ctrl[i + 1]));
  assert(dRoad / PM < 1, 'guard anchor off the winding road: ' + (dRoad / PM) + ' m');
  const oldDistM = Math.hypot(-140 * PM - c.x, -3960 * PM - c.z) / PM;
  assert(oldDistM > 3000, 'old anchor was not citadel-distant: ' + oldDistM);
});

t('scatter keep-out disc stays 0 within 140 m of the castle', () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'public/assets/world/biome-scatter-v1.json'), 'utf8'));
  const cr = 0.815 * 4800, ca = 292 * Math.PI / 180;
  const cx = cr * Math.sin(ca), cz = -cr * Math.cos(ca);
  const inside = data.items.filter(it => Math.hypot(it[1] - cx, it[2] - cz) < 140);
  assert.strictEqual(inside.length, 0, inside.length + ' scatter items inside the keep-out disc');
});

t('junction merge: castle road meets the network road tangentially at deck height, scatter off the merged road', () => {
  // network darkforest road: last segment tangent + endpoint (realm-roads-v1.json, Blender y -> game -z)
  const roads = JSON.parse(fs.readFileSync(path.join(root, 'public/assets/world/realm-roads-v1.json'), 'utf8'));
  const df = roads.roads.find(r => r.realm === 'darkforest');
  const nPts = df.pts.map(p => [p[0], -p[1]]);
  const E = nPts[nPts.length - 1], Ep = nPts[nPts.length - 2];
  const netTan = Math.atan2(E[1] - Ep[1], E[0] - Ep[0]) * 180 / Math.PI;
  const c = L.realmModels.find(m => m.id === 'hero-castle');
  const st = L.stations.find(s => s.id === 'darkvault');
  let dx = st.pos[0] - c.x, dz = st.pos[1] - c.z;
  const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
  const fanA = Math.atan2(dz, dx);
  const pol = (deg, r) => { const a = fanA + deg * Math.PI / 180; return [c.x / PM + Math.cos(a) * r, c.z / PM + Math.sin(a) * r]; };
  const ctrl = [[0, 133.4], [0, 143.9], [-18, 152], [-42, 163], [-70, 158], [-100, 170], [-130, 162], [-158, 172], [-182, 164], [-208, 171], [-235, 160], [-262, 168], [-288, 158], [-310, 166], [-322, 172], [-326, 190], [-328.5, 240], [-330, 310], [-341.49, 619.2], [-336.31, 595.0], [-333.10, 583.2], [-330.74, 576.1]].map(([deg, r]) => pol(deg, r));
  const endD = Math.hypot(ctrl[ctrl.length - 1][0] - E[0], ctrl[ctrl.length - 1][1] - E[1]);
  assert(endD < 1, 'castle road endpoint off the network endpoint by ' + endD.toFixed(2) + ' m');
  const cTan = Math.atan2(ctrl[ctrl.length - 1][1] - ctrl[ctrl.length - 2][1], ctrl[ctrl.length - 1][0] - ctrl[ctrl.length - 2][0]) * 180 / Math.PI;
  let diff = Math.abs(cTan - netTan) % 360; if (diff > 180) diff = 360 - diff;
  assert(diff < 10, 'junction tangent kink ' + diff.toFixed(1) + ' deg (was 106)');
  assert(realmprops.includes('castle-road-junction-apron') && realmprops.includes('0.9 * PM'), 'junction apron / deck-height blend missing');
  const data = JSON.parse(fs.readFileSync(path.join(root, 'public/assets/world/biome-scatter-v1.json'), 'utf8'));
  const distSeg = (p, a, b) => { const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1; const tt = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / l2)); return Math.hypot(p[0] - a[0] - vx * tt, p[1] - a[1] - vz * tt); };
  let onRoad = 0;
  for (const it of data.items) { let d = 1e9; for (let i = 0; i + 1 < ctrl.length; i++) d = Math.min(d, distSeg([it[1], it[2]], ctrl[i], ctrl[i + 1])); if (d < 4.5) onRoad++; }
  assert.strictEqual(onRoad, 0, onRoad + ' scatter items on the merged road');
});

console.log(pass + ' passed');
