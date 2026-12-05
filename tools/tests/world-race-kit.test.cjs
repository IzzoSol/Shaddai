// node tools/tests/world-race-kit.test.cjs — race kit dressing on a REAL built circuit (dragon-gate), fake kit GLBs
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const g2d = new Proxy({}, { get: (o, k) => k === 'measureText' ? (t) => ({ width: String(t).length * 10 }) : function () { } });
const ctx = { console, THREE, Math, Promise, document: { createElement: () => ({ getContext: () => g2d, width: 0, height: 0 }), addEventListener() {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ['world-race.js', 'world-race-track.js', 'world-race-kit.js']) vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx);
const U = 7 / 1.8;
const groundAt = (x, z) => { const xm = x / U, zm = -z / U; return (Math.hypot(xm - 2100, zm + 300) < 60 ? -25 : 0) * U; };
const tr = ctx.buildRaceTrack({ THREE, scene: new THREE.Scene(), groundAt, WorldRace: ctx.WorldRace, circuit: 'dragon-gate', U, gateTowers: 2 });
const node = (n) => { const g = new THREE.Group(); g.name = n; g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())); return g; };
class Loader { load(url, ok) { const s = new THREE.Group();
  if (/race_kit/.test(url)) ['race_pylon_foot', 'race_pylon_shaft', 'race_pylon_head', 'race_gantry', 'race_checkpoint', 'race_boost_ring', 'race_start_gate'].forEach((n) => s.add(node(n)));
  else ['race_grandstand', 'race_pit_garage', 'race_gate_tower', 'race_holo_billboard', 'race_boost_pad'].forEach((n) => s.add(node(n)));
  ok({ scene: s }); } }
let pass = 0; const t = async (n, fn) => { await fn(); pass++; console.log('  ok ', n); };
(async () => {
  const codeCount = (n) => tr.group.getObjectByName(n).count;
  const nPyl = codeCount('track-pylons'), nGan = codeCount('track-gantries'), nGate = codeCount('track-sector-gates');
  const gan0 = new THREE.Matrix4(); tr.group.getObjectByName('track-gantries').getMatrixAt(0, gan0);
  const player = { x: 0, y: 0, z: 0 };
  ctx.WorldSit = { registered: [], register(s) { this.registered.push(s); } };
  const r = await ctx.WorldRaceKit.dress({ THREE, GLTFLoader: Loader, track: tr, U, groundAt, getPlayer: () => player });
  const kit = (n) => r.group.children.find((m) => m.name === 'racekit-' + n);
  await t('code pylons/gantries/gates hidden and replaced one-for-one', () => {
    for (const n of ['track-pylons', 'track-gantries', 'track-gantry-lights', 'track-sector-gates']) assert.strictEqual(tr.group.getObjectByName(n).visible, false, n);
    assert.strictEqual(kit('race_pylon_foot').count, nPyl); assert.strictEqual(kit('race_gantry').count, nGan); assert.strictEqual(kit('race_checkpoint').count, nGate);
    assert(kit('race_boost_ring').count === 4 && kit('start_gate').count === 1 && kit('pits'));
    assert(!kit('grandstand'), 'GLB grandstand not placed (lane10: code building is the grandstand; GLB blocked seat sightlines)');
    assert.strictEqual(kit('race_boost_pad').count, 4, 'Blender boost pad on every code pad'); assert.strictEqual(tr.group.getObjectByName('track-boost').visible, false, 'flat decal hidden');
  });
  await t('entry polish: body forms are coloured (not black vertex-colour silhouettes) and connection trim exists', () => {
    assert(r.stats.polish > 20, 'polish objects counted');
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    for (const n of ['race-entry-polish-stair-step', 'race-entry-polish-lift-rib', 'race-entry-polish-grandstand-sign', 'race-entry-polish-tickets-sign']) assert(names.includes(n), n);
    for (const n of ['pits', 'start_gate']) {
      const m = kit(n).material; const mats = Array.isArray(m) ? m : [m];
      assert(mats.some((mm) => mm.vertexColors === false && mm.color && mm.color.getHex() !== 0x000000), n + ' body material is coloured');
    }
  });
  await t('each shaft reaches its fork head; foot sits on the ground', () => {
    const a = new THREE.Matrix4(), b = new THREE.Matrix4(), c = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < nPyl; i++) {
      kit('race_pylon_shaft').getMatrixAt(i, a); kit('race_pylon_head').getMatrixAt(i, b); kit('race_pylon_foot').getMatrixAt(i, c);
      a.decompose(p, q, s); const shaftTop = p.y + s.y, shaftBot = p.y;
      const hs = new THREE.Vector3(); b.decompose(new THREE.Vector3(), q, hs); const headY = new THREE.Vector3().setFromMatrixPosition(b).y, footY = new THREE.Vector3().setFromMatrixPosition(c).y;
      assert(Math.abs(shaftTop + 3.8 * hs.y - headY) < 1e-3, 'shaft meets head'); assert(Math.abs(shaftBot - 1.6 * hs.y - footY) < 1e-3, 'shaft on foot');
    }
  });
  await t('gantry 0 sits exactly where the code gantry was', () => {
    const m = new THREE.Matrix4(); kit('race_gantry').getMatrixAt(0, m);
    assert(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(new THREE.Vector3().setFromMatrixPosition(gan0)) < 1e-3);
  });
  await t('start gate on the start line; elevator runs ground -> deck', () => {
    const m = new THREE.Matrix4(); kit('start_gate').getMatrixAt(0, m); assert(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(tr.frames[0].P) < 1e-3);
    const L = r.lift; assert(L.top.y > L.base.y); assert(Math.abs(L.top.y - tr.frames[0].P.y) < 1e-6);
  });
  await t('gate towers: kit tower fitted to the code tower box; code slabs + glow hidden', () => {
    assert.strictEqual(tr.group.getObjectByName('track-gate-towers').visible, false); assert.strictEqual(tr.group.getObjectByName('track-gate-tower-glow').visible, false);
    const code = tr.group.getObjectByName('track-gate-towers'), km = kit('race_gate_tower'); assert.strictEqual(km.count, code.count);
    const box = (geo, m) => { geo.computeBoundingBox(); return geo.boundingBox.clone().applyMatrix4(m); }, a = new THREE.Matrix4(), b = new THREE.Matrix4();
    code.getMatrixAt(0, a); km.getMatrixAt(0, b); code.geometry.computeBoundingBox(); const A = code.geometry.boundingBox;   // compare in the track frame: width + height match, depth keeps kit proportions
    const B = box(km.geometry, new THREE.Matrix4().copy(a).invert().multiply(b));
    for (const k of ['x', 'y']) assert(Math.abs(A.min[k] - B.min[k]) < 0.1 * U && Math.abs(A.max[k] - B.max[k]) < 0.1 * U, 'fitted ' + k + ' should match the code tower');
  });
  await t('billboards: one per checkpoint, on the ground, outside the deck, screen (+z) toward the track', () => {
    const km = kit('race_holo_billboard'), gates = tr.group.getObjectByName('track-sector-gates'); assert.strictEqual(km.count, nGate);
    const m = new THREE.Matrix4(), g = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), gp = new THREE.Vector3();
    km.getMatrixAt(0, m); gates.getMatrixAt(0, g); m.decompose(p, q, sc); gp.setFromMatrixPosition(g);
    assert(Math.abs(p.y - groundAt(p.x, p.z)) < 1e-3); assert(Math.hypot(p.x - gp.x, p.z - gp.z) > 40 * U);
    const face = new THREE.Vector3(0, 0, 1).applyQuaternion(q), toGate = new THREE.Vector3(gp.x - p.x, 0, gp.z - p.z).normalize(); assert(face.dot(toGate) > 0.99);
  });
  await t('viewing seats: instanced rows with registered sit points facing the track', () => {
    assert.strictEqual(r.stats.seatRows, 6);
    assert(r.stats.seats >= 80, 'seat count from geometry: ' + r.stats.seats);
    assert.strictEqual(r.seats.length, r.stats.seats);
    assert.strictEqual(ctx.WorldSit.registered.length, r.stats.seats, 'every seat registered with WorldSit');
    const cush = r.group.getObjectByName('race-viewing-seat-cushions'); assert(cush && cush.count === r.stats.seats);
    const F0 = tr.frames[0], side = F0.S.clone().setY(0).normalize();
    r.seats.forEach((s) => { const f = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); assert(f.dot(side) > 0.99, 'seat faces track'); });
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    assert(names.includes('race-viewing-aisle-step') && names.includes('race-viewing-walkway'), 'aisle access exists');
  });
  await t('jumbotron: idle standby, then live standings from real race state', () => {
    assert.strictEqual(r.stats.jumbotron, 1);
    assert.strictEqual(r.jumbotron.board().mode, 'idle');
    assert(r.jumbotron.board().lines.some((l) => /STANDBY/.test(l)));
    const idle = ctx.WorldRaceKit.jumboLines(null, 'dragon-gate');
    assert.strictEqual(idle.rows.length, 0, 'idle board invents no standings');
    assert(idle.info.includes('3 LAPS') && idle.info.includes('10 GATES') && idle.info.includes('1.57 KM'), 'idle board carries real circuit facts: ' + idle.info.join('|'));
    ctx.__raceRun = { state: () => ({ phase: 'race', standings: [{ place: 1, name: 'ORION', lap: 2 }, { place: 2, name: 'You', lap: 2 }] }) };
    r.jumbotron.update();
    const b = r.jumbotron.board(); assert.strictEqual(b.mode, 'live');
    assert(b.lines.some((l) => /P1\s+ORION\s+LAP 2/.test(l)), b.lines.join('|'));
    const done = ctx.WorldRaceKit.jumboLines({ phase: 'done', standings: [{ place: 1, name: 'ORION', finished: true, score: 95.25 }] }, 'dragon-gate');
    assert.strictEqual(done.mode, 'done'); assert(done.lines.some((l) => /1:35\.3/.test(l)));
    delete ctx.__raceRun;
  });
  await t('grandstand building: foundation seated on terrain, structure + canopy present', () => {
    const f = r.stats.foundation; assert(f, 'foundation stats');
    assert(f.bottom <= f.minGround + 1e-6, 'foundation reaches below lowest terrain under footprint');
    assert(f.top >= f.ground, 'foundation top meets grandstand base');
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    for (const n of ['race-grandstand-foundation', 'race-grandstand-pier', 'race-grandstand-tier', 'race-grandstand-sidewall', 'race-grandstand-side-window', 'race-grandstand-side-pier', 'race-grandstand-side-cornice', 'race-grandstand-side-base', 'race-grandstand-rearwall', 'race-grandstand-canopy', 'race-grandstand-rail']) assert(names.includes(n), n);
  });
  await t('access: continuous ground -> walkway -> top row with capped rises', () => {
    const p = r.accessPath; assert(p && p.length >= 20, 'centre access path recorded: ' + (p && p.length));
    assert(Math.abs(p[0].y - r.stats.foundation.ground) < 1e-6, 'path starts at ground');
    assert(r.stats.access.maxRise <= 0.55 * U + 1e-6, 'max step rise capped: ' + r.stats.access.maxRise);
    for (let i = 1; i < p.length; i++) {
      const gap = Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
      assert(gap <= 2.4 * U, 'horizontal gap continuous at ' + i + ': ' + gap);
      assert(p[i].y >= p[i - 1].y - 1e-6, 'path never drops at ' + i);
    }
    const topRowY = Math.max(...r.seats.map((s) => s.y));
    assert(Math.abs(p[p.length - 1].y + 0.45 * U - topRowY) < 0.6 * U, 'path tops out at the top seat row');
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    assert(names.includes('race-viewing-aisle-rail'), 'aisle handrails exist');
  });
  await t('jumbotron R2: thick body, moved, full screen visible from seat block', () => {
    const jp = r.stats.jumbotronPos; assert(jp && jp.thickness >= 3 * U, 'screen body has real thickness');
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    for (const n of ['race-jumbotron-body', 'race-jumbotron-cheek', 'race-jumbotron-brace', 'race-jumbotron-catwalk']) assert(names.includes(n), n);
    const F0 = tr.frames[0], side = F0.S.clone().setY(0).normalize(), fwd = F0.T.clone().setY(0).normalize();
    const toLA = (v) => ({ lat: (v.x - F0.P.x) * side.x + (v.z - F0.P.z) * side.z, along: (v.x - F0.P.x) * fwd.x + (v.z - F0.P.z) * fwd.z, y: v.y });
    r.jumbotron.group.updateMatrixWorld(true);
    const corners = [[-17.75, 11.3], [17.75, 11.3], [-17.75, 24.7], [17.75, 24.7], [0, 18]].map(([x, y]) => toLA(new THREE.Vector3(x * U, y * U, 0.9 * U).applyMatrix4(r.jumbotron.group.matrixWorld)));
    const obstacles = [
      { lat: [-10.85 * U, 10.85 * U], along: [-1.75 * U, 1.75 * U], y: [F0.P.y - 1.6 * U, F0.P.y + 16.5 * U], name: 'start gate' },
      { lat: [18 * U, 46 * U], along: [-28.4 * U, 8.4 * U], y: [jp.y, jp.y + 8 * U], name: 'pits' },
      { lat: [-16 * U, -12 * U], along: [4 * U, 8 * U], y: [jp.y, jp.y + 3.4 * U], name: 'booth' },
    ];
    const segHitsBox = (a, b, box) => {
      let t0 = 0, t1 = 1;
      for (const k of ['lat', 'along', 'y']) {
        const d = b[k] - a[k];
        if (Math.abs(d) < 1e-9) { if (a[k] < box[k][0] || a[k] > box[k][1]) return false; continue; }
        let ta = (box[k][0] - a[k]) / d, tb = (box[k][1] - a[k]) / d; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return false;
      }
      return true;
    };
    const seatsLA = r.seats.map((s) => ({ lat: (s.x - F0.P.x) * side.x + (s.z - F0.P.z) * side.z, along: (s.x - F0.P.x) * fwd.x + (s.z - F0.P.z) * fwd.z, y: s.y + 0.9 * U }));
    const pick = [seatsLA[0], seatsLA[seatsLA.length - 1], seatsLA[Math.floor(seatsLA.length / 2)],
      seatsLA.reduce((a, b) => (b.along < a.along ? b : a)), seatsLA.reduce((a, b) => (b.along > a.along ? b : a)),
      seatsLA.reduce((a, b) => (b.y < a.y ? b : a)), seatsLA.reduce((a, b) => (b.y > a.y ? b : a))];
    pick.forEach((eye, si) => corners.forEach((c, ci) => obstacles.forEach((ob) => assert(!segHitsBox(eye, c, ob), `seat ${si} -> screen ${ci} blocked by ${ob.name}`))));
    const mid = pick[2], dist = Math.hypot(corners[4].lat - mid.lat, corners[4].along - mid.along);
    const ang = 2 * Math.atan((jp.screenW / 2) / dist) * 180 / Math.PI;
    assert(ang > 15, 'screen angular width readable from seats: ' + ang.toFixed(1) + 'deg');
  });
  await t('jumbotron sightlines: every seat eye reaches the screen centre (lane10 raycast)', () => {
    // Real-geometry raycast (fake kit GLBs): blockers = all opaque meshes except the jumbotron
    // group and the seat instanced meshes. Regression for lane10: GLB grandstand + sign + glow
    // strips + sidewall blocked 47/96 centre sightlines with real GLBs.
    const jg = r.jumbotron.group; jg.updateMatrixWorld(true);
    const screen = jg.getObjectByName('race-jumbotron-screen'); screen.updateMatrixWorld(true);
    const sc = new THREE.Vector3(); screen.getWorldPosition(sc);
    const blockers = [];
    tr.group.traverse((o) => { if (!o.isMesh) return; let n = o; while (n) { if (n === jg) return; n = n.parent; }
      if (/seat-cushions|seat-backs|seat-pedestals|seat-frames|row-markers|step-nosing/.test(o.name)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material]; if (mats.some((m) => m && m.transparent)) return;
      blockers.push(o); });
    const ray = new THREE.Raycaster(); const blockedBy = {};
    for (const s of r.seats) { const eye = new THREE.Vector3(s.x, s.y + 1.15 * U, s.z);
      const d = sc.clone().sub(eye), dist = d.length(); ray.set(eye, d.normalize()); ray.far = dist - 0.5 * U;
      const hits = ray.intersectObjects(blockers, false); if (hits.length) { const n = hits[0].object.name || '(unnamed)'; blockedBy[n] = (blockedBy[n] || 0) + 1; } }
    assert.strictEqual(Object.keys(blockedBy).length, 0, 'blocked sightlines: ' + JSON.stringify(blockedBy));
  });
  await t('arrival: booth -> lobby -> stands is one continuous path (lane 07)', () => {
    const ap = r.arrivalPath; assert(ap && ap.length >= 10, 'arrival path recorded: ' + (ap && ap.length));
    assert(r.stats.arrival && r.stats.arrival.points === ap.length, 'arrival stats');
    assert(r.stats.arrival.maxGap <= 2.4 * U, 'arrival max gap capped: ' + r.stats.arrival.maxGap);
    assert(r.stats.arrival.maxRise <= 0.55 * U + 1e-6, 'arrival max rise capped: ' + r.stats.arrival.maxRise);
    // starts at the booth counter front, inside the E-interaction radius of the booth
    const bp = r.ticketBooth.pos;
    assert(Math.hypot(ap[0].x - bp.x, ap[0].z - bp.z) <= r.lift.r + 1e-6, 'path starts at the booth');
    // ends exactly where the viewing access path begins (entry flight, lat -27.4 ground)
    const entry = r.accessPath[0];
    assert(Math.hypot(ap[ap.length - 1].x - entry.x, ap[ap.length - 1].z - entry.z) < 1e-6, 'arrival meets access path');
    assert(Math.abs(ap[ap.length - 1].y - 0.12 * U - entry.y) < 1e-6, 'arrival meets access at ground');
    // concatenated booth->top-row path: no gaps, no drops beyond a slab step
    const full = ap.concat(r.accessPath.slice(1));
    for (let i = 1; i < full.length; i++) {
      assert(Math.hypot(full[i].x - full[i - 1].x, full[i].z - full[i - 1].z) <= 2.4 * U, 'booth->stands gap at ' + i);
      assert(full[i].y >= full[i - 1].y - 0.2 * U, 'booth->stands drop at ' + i);
    }
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    for (const n of ['race-entry-polish-queue-pad', 'race-entry-polish-queue-rail', 'race-entry-polish-path-slab', 'race-entry-polish-path-edge', 'race-entry-polish-lobby-pad', 'race-entry-polish-stands-sign', 'race-entry-polish-lobby-sign', 'race-entry-polish-lift-sign', 'race-entry-polish-lobby-light']) assert(names.includes(n), n);
  });
  await t('stair landing: flight tops out flush onto the bridge (lane 07)', () => {
    const st = r.stats.stair; assert(st && st.steps >= 8, 'stair stats');
    assert(st.risePerStep <= 0.55 * U + 1e-6, 'rise per step capped: ' + st.risePerStep);
    assert(Math.abs(st.landingTopY - st.bridgeTopY) < 1e-6, 'landing flush with bridge deck');
    assert(st.landingBridgeOverlap > 0 && st.landingStairOverlap > 0, 'landing overlaps bridge and stair top');
    const landing = r.group.getObjectByName('race-entry-polish-stair-landing'); assert(landing, 'landing mesh');
    landing.geometry.computeBoundingBox();
    const top = landing.position.y + landing.geometry.boundingBox.max.y;
    assert(Math.abs(top - r.lift.top.y) < 0.05 * U, 'landing top at deck height: ' + top);
    const names = []; r.group.traverse((o) => { if (o.name) names.push(o.name); });
    assert(names.includes('race-entry-polish-stair-landing-rail') && names.includes('race-entry-polish-stair-foot-pad'), 'landing rail + foot pad');
  });
  console.log(`${pass} passed, 0 failed`);
})().catch((e) => { console.error('FAIL', e.message); process.exitCode = 1; });
