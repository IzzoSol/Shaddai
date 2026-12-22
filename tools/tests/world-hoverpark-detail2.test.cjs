// world-hoverpark-detail2.test.cjs — coliseum detail pass 2 guards.
// Pure-plan checks (palette, quality gating, placement clearances, real speed-pad
// alignment) plus an attach() smoke test against a recording THREE stub.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'public', 'world-hoverpark-detail2.js');
const src = fs.readFileSync(SRC, 'utf8');
const D2 = require(SRC);

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name); }
}

// --- palette: exactly the four CYON/MAGMA colours, nothing else in the source ---
const PALETTE_HEX = ['0b1020', '00d4ff', 'd4af37', 'ff2e9e'];
const hexes = [...src.matchAll(/(?:0x|#)([0-9a-fA-F]{6})\b/g)].map((m) => m[1].toLowerCase());
check('source uses only the 4 palette hexes',
  hexes.length > 0 && hexes.every((h) => PALETTE_HEX.includes(h)) &&
  PALETTE_HEX.every((h) => hexes.includes(h)));
check('no lights / canvas / text in module',
  !/Light\b|Canvas|createElement|fillText/.test(src));
check('no height/collision/seat hooks touched',
  !/setHeightExtra|realmColliders|WorldSit|setRails|setWalls/.test(src));

// --- quality gating: monotonic density, structural pieces never vanish ---
const plans = { low: D2.plan('low'), med: D2.plan('med'), high: D2.plan('high') };
check('quality aliases normalize',
  D2.normQuality(0) === 'low' && D2.normQuality(2) === 'high' &&
  D2.normQuality('medium') === 'med' && D2.normQuality(undefined) === 'med' &&
  D2.plan().quality === 'med');
for (const key of ['banners', 'pylons', 'ringDots', 'chevrons', 'crowdDots', 'tiles', 'total']) {
  check(`counts monotonic low<=med<=high: ${key}`,
    plans.low.counts[key] <= plans.med.counts[key] &&
    plans.med.counts[key] <= plans.high.counts[key]);
}
check('density actually grows low<high',
  plans.low.counts.total < plans.med.counts.total &&
  plans.med.counts.total < plans.high.counts.total);
check('goal rings + boost pads present at every quality',
  ['low', 'med', 'high'].every((q) =>
    plans[q].counts.goalRings === 2 && plans[q].counts.boostPads === 8 &&
    plans[q].counts.pylons >= 4));
check('pad chevrons quality-gated 2/3/4',
  plans.low.boostPads[0].chevrons === 2 && plans.med.boostPads[0].chevrons === 3 &&
  plans.high.boostPads[0].chevrons === 4);

// --- every planned item carries a palette colour name only ---
const NAMES = ['obsidian', 'cyan', 'gold', 'magenta'];
const allItems = (p) => [...p.banners, ...p.pylons, ...p.goalRings, ...p.ringDots,
  ...p.boostPads, ...p.chevrons, ...p.crowdDots, ...p.tiles];
check('all plan colours are palette names',
  ['low', 'med', 'high'].every((q) => allItems(plans[q]).every((it) => NAMES.includes(it.color))));
check('CYON east / MAGMA west on banners, chevrons, pads, rings',
  plans.med.banners.every((b) => b.color === (b.bx >= 0 ? 'cyan' : 'magenta')) &&
  plans.med.chevrons.every((c) => c.color === 'gold' || c.color === (c.bx >= 0 ? 'cyan' : 'magenta')) &&
  plans.med.boostPads.every((p) => p.color === (p.bx >= 0 ? 'cyan' : 'magenta')) &&
  plans.med.goalRings[0].color === 'magenta' && plans.med.goalRings[1].color === 'cyan');

// --- boost pads sit exactly on the real K40 speed-pad triggers (r75, pi/8 + j*pi/4) ---
check('boost pads match K40 speed-pad centres',
  plans.med.boostPads.every((p, j) => {
    const a = Math.PI / 8 + j * Math.PI / 4;
    return Math.abs(p.bx - Math.cos(a) * 75) < 1e-9 &&
           Math.abs(p.by - Math.sin(a) * 75) < 1e-9;
  }));

// --- placement clearances ---
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
check('banners/chevrons clear the door sector, on the rim wall',
  plans.high.banners.every((b) => angDiff(b.angle, -Math.PI / 2) > 9 * Math.PI / 180 &&
    Math.abs(Math.hypot(b.bx, b.by) - 147.5) < 1e-9) &&
  plans.high.chevrons.every((c) => angDiff(c.angle, -Math.PI / 2) > 7 * Math.PI / 180 &&
    Math.abs(Math.hypot(c.bx, c.by) - 148.6) < 1e-9));
check('pylons on r132 offset axes (off ramps/door/drop)',
  plans.med.pylons.every((p) => Math.abs(Math.hypot(p.bx, p.by) - 132) < 1e-9 &&
    angDiff(p.angle, -Math.PI / 2) > 0.3 && angDiff(p.angle, Math.PI / 2) > 0.3));
function onRamp(bx, by) {
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2;
    const u = bx * Math.cos(a) + by * Math.sin(a) - 88;
    const v = -bx * Math.sin(a) + by * Math.cos(a);
    if (u > -2 && u < 26 && Math.abs(v) < 7.5) return true;
  }
  return false;
}
check('tiles avoid electric ramps, drop ramp and speed-pad discs',
  plans.high.tiles.every((t) => !onRamp(t.bx, t.by) &&
    !(Math.abs(t.bx) < 7 && t.by > 48 && t.by < 100) &&
    D2.SPEED_PADS.every((pad) => Math.hypot(t.bx - pad.bx, t.by - pad.by) >= 5.5)));
check('tiles stay on the outer concourse (r70..130, off stands/bowl)',
  plans.high.tiles.every((t) => { const r = Math.hypot(t.bx, t.by); return r >= 70 && r <= 130; }));
check('crowd dots on stand arcs, clear of aisles and the N drop gap',
  plans.high.crowdDots.every((d) => {
    const r = Math.hypot(d.bx, d.by);
    return r > 49 && r < 59 && !(d.by > 50 && Math.abs(d.bx) < 8.5) && d.y > 9.5 && d.y < 13;
  }));
check('ring dots lie on their goal-ring rims',
  plans.med.ringDots.every((d) =>
    Math.abs(Math.hypot(d.by, d.y - 18) - 6.5) < 1e-9 && Math.abs(Math.abs(d.bx) - 78) < 1e-9));

// --- attach() against a recording THREE stub ---
function makeTHREE() {
  class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
  class Quat {
    setFromAxisAngle() { return this; }
    multiply() { return this; }
  }
  class M4 { compose(p, q, s) { this.p = p; this.q = q; this.s = s; return this; } }
  class Geo { constructor(...a) { this.args = a; } dispose() { this.disposed = true; } }
  class Mat { constructor(o) { Object.assign(this, o); } dispose() { this.disposed = true; } }
  class Group {
    constructor() { this.children = []; this.position = { set: (x, y, z) => { this.pos = [x, y, z]; } };
      this.rotation = {}; this.scale = { setScalar: (s) => { this.scaleVal = s; } }; }
    add(c) { c.parent = this; this.children.push(c); }
    remove(c) { this.children = this.children.filter((x) => x !== c); c.parent = null; }
  }
  class InstancedMesh {
    constructor(geo, mat, count) { this.geometry = geo; this.material = mat; this.count = count;
      this.instanceMatrix = {}; this.mats = []; }
    setMatrixAt(i, m) { this.mats[i] = m; }
    computeBoundingSphere() { this.bounded = true; }
  }
  return { Vector3: V3, Quaternion: Quat, Matrix4: M4, Group, InstancedMesh,
    BoxGeometry: Geo, PlaneGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo,
    TorusGeometry: Geo, MeshBasicMaterial: Mat, MeshStandardMaterial: Mat, DoubleSide: 2 };
}
for (const q of ['low', 'med', 'high']) {
  const THREE = makeTHREE();
  const scene = new THREE.Group();
  const api = D2.attach({ THREE, scene, anchor: { x: 30, z: -40 }, U: 7 / 1.8, baseY: 12, quality: q });
  const P = plans[q];
  const instanced = api.group.children;
  const totalInstances = instanced.reduce((n, m) => n + m.count, 0);
  // Expected instances: banners x3 (cloth+rod+stripe), pylons x6 (pole+base+bar+3 lamps),
  // rings x3 + dots, pads 1 + 2 arms/chevron, chevrons x2 arms, crowd dots, tiles.
  const expected = P.counts.banners * 3 + P.counts.pylons * 6 + P.counts.goalRings * 3 +
    P.counts.ringDots + P.counts.boostPads * (1 + 2 * P.boostPads[0].chevrons) +
    P.counts.chevrons * 2 + P.counts.crowdDots + P.counts.tiles;
  check(`attach(${q}): group in scene at anchor/baseY, kit rotation+scale`,
    scene.children.includes(api.group) && api.group.name === 'park-detail2' &&
    JSON.stringify(api.group.pos) === JSON.stringify([30, 12, -40]) &&
    Math.abs(api.group.rotation.y - Math.atan2(-30, 40)) < 1e-12 &&
    Math.abs(api.group.scaleVal - 7 / 1.8) < 1e-12);
  check(`attach(${q}): all instanced, instance total matches plan (${totalInstances})`,
    instanced.every((m) => m instanceof THREE.InstancedMesh && m.mats.length === m.count) &&
    totalInstances === expected && api.stats.drawCalls === instanced.length &&
    api.stats.lights === 0);
  check(`attach(${q}): every material colour is a palette colour`,
    instanced.every((m) => Object.values(D2.PALETTE).includes(m.material.color)));
  const names = instanced.map((m) => m.name).join(' ');
  check(`attach(${q}): all seven features present`,
    ['detail2-banner', 'detail2-pylon', 'detail2-goal-ring', 'detail2-boost-pad',
     'detail2-rim-chevron', 'detail2-crowd-dot', 'detail2-floor-tile']
      .every((n) => names.includes(n)));
  api.dispose();
  check(`attach(${q}): dispose detaches group`, !scene.children.includes(api.group));
}
check('attach guards missing inputs',
  D2.attach(null) === null && D2.attach({}) === null &&
  D2.attach({ THREE: makeTHREE(), scene: null, anchor: { x: 0, z: 0 } }) === null);

console.log(`world-hoverpark-detail2: ${pass} passed, ${fail} failed`);
console.log('counts low/med/high totals:',
  plans.low.counts.total, plans.med.counts.total, plans.high.counts.total,
  JSON.stringify(plans.med.counts));
process.exit(fail ? 1 : 0);
