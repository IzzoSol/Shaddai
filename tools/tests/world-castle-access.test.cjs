/* world-castle-access.test.cjs — road-only castle access (2026-11-28 tunnels/road lane).
 * Builds the real castle grounds (world-realmprops) on a sloped synthetic terrain, then
 * simulates approaches: legacy stepping and the real player controller in a host loop
 * (step -> __castleAccess.resolve -> resync, mirroring world-main). Non-road ascents must
 * stop at the platform rim; the winding road + stair must reach the pad and the door point.
 * Run: node tools/tests/world-castle-access.test.cjs
 */
'use strict';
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
const THREE = require(path.join(root, 'tools/ual/node_modules/three/build/three.cjs'));
require('../../public/world-realmprops.js');
const buildPC = require('../../public/world-player-controller.js');

let pass = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
};

const PM = 7 / 1.8;
const L = global.WORLD_LAYOUT;
const castle = L.realmModels.find(m => m.id === 'hero-castle');
const C = { x: castle.x, z: castle.z };
const st = L.stations.find(s => s.id === 'darkvault');
let dx = st.pos[0] - C.x, dz = st.pos[1] - C.z;
const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
const fanA = Math.atan2(dz, dx);
const pol = (deg, rM) => { const a = fanA + deg * Math.PI / 180; return [C.x + Math.cos(a) * rM * PM, C.z + Math.sin(a) * rM * PM]; };

// sloped synthetic terrain (2% grade) so the seat/tiers sit on a real slope, not a billiard table
const H = (x, z) => (x - C.x) * 0.02 + (z - C.z) * 0.005;
const loader = {
  load(url, cb) {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(583, 140, 571), new THREE.MeshBasicMaterial());
    mesh.position.y = 70; g.add(mesh);
    cb({ scene: g });
  }
};
const scene = new THREE.Scene();
window.buildWorldRealmProps({ THREE, scene, layout: L, loader, heightAt: H });
const A = window.__castleAccess;
const grounds = scene.getObjectByName('castle-grounds');
const outerRM = A.outerR / PM, padRM = A.padR / PM;
const baileyRM = (A.baileyR || A.outerR) / PM;   // 2026-11-30: the outer bailey moved the gated rim outward
const rOf = (x, z) => Math.hypot(x - C.x, z - C.z) / PM;

t('castle grounds build exposes access API + junction metrics', () => {
  assert(A && grounds, 'access API or grounds missing');
  const road = grounds.userData.road;
  assert(road.junctionDist_m < 1, 'junction endpoint gap ' + road.junctionDist_m + ' m');
  assert(road.junctionTangentDiffDeg < 10, 'junction tangent kink ' + road.junctionTangentDiffDeg + ' deg');
  assert(road.junctionHeightSeam_m < 0.05, 'junction height seam ' + road.junctionHeightSeam_m + ' m');
  assert(A.roadPath.length === 181, 'road path points ' + A.roadPath.length);
});

t('ground hook is continuous and walkable along the whole road', () => {
  let maxSlope = 0;
  for (let i = 0; i < A.roadPath.length; i++) {
    const p = A.roadPath[i];
    const g = A.groundAt(p.x, p.z);
    assert(g != null && Math.abs(g - p.y) / PM < 0.05, 'ground hook mismatch at road point ' + i + ': ' + (Math.abs(g - p.y) / PM).toFixed(3) + ' m');   // apron blend zone: hook vs ribbon centre within 5 cm (controller stepUp is 45 cm)
    if (i > 0) {
      const q = A.roadPath[i - 1];
      const run = Math.hypot(p.x - q.x, p.z - q.z) / PM;
      if (run > 0.01) maxSlope = Math.max(maxSlope, Math.abs(p.y - q.y) / PM / run);
    }
  }
  assert(maxSlope < 0.9, 'road slope ' + maxSlope.toFixed(3) + ' exceeds controller walkable tan(42deg)');
  const ep = A.roadPath[A.roadPath.length - 1];
  assert(Math.abs(ep.y - (H(ep.x, ep.z) + 0.9 * PM)) / PM < 0.01, 'road endpoint not at network deck height');
});

function legacyWalk(start, target, steps) {
  const pos = { x: start[0], z: start[1] };
  let minR = rOf(pos.x, pos.z), blocked = 0;
  for (let i = 0; i < steps; i++) {
    const px = pos.x, pz = pos.z;
    const vx = target[0] - pos.x, vz = target[1] - pos.z, vl = Math.hypot(vx, vz) || 1;
    pos.x += vx / vl * 0.4 * PM; pos.z += vz / vl * 0.4 * PM;
    const dc = Math.hypot(pos.x - C.x, pos.z - C.z);   // castle collider push-out (world-collision circle + buffer)
    if (dc < 234.2) { pos.x = C.x + (pos.x - C.x) / dc * 234.2; pos.z = C.z + (pos.z - C.z) / dc * 234.2; }
    if (A.resolve(pos, px, pz)) blocked++;
    minR = Math.min(minR, rOf(pos.x, pos.z));
  }
  return { pos, minR, blocked };
}

t('legacy approaches from non-road bearings stop at the rim', () => {
  for (const deg of [40, 90, 140, 190, 240, 300, -40, -90]) {
    const r = legacyWalk(pol(deg, 230), [C.x, C.z], 700);
    assert(r.minR >= outerRM - 0.6, 'bearing ' + deg + ' entered the platform: minR ' + r.minR.toFixed(1) + ' m');
    assert(r.minR < baileyRM + 3, 'bearing ' + deg + ' never reached the bailey rim: minR ' + r.minR.toFixed(1) + ' m');
    assert(r.blocked > 0, 'bearing ' + deg + ' was never gated');
  }
});

t('legacy road route reaches the pad and the door point', () => {
  const pts = A.roadPath.slice().reverse().map(p => [p.x, p.z]);
  pts.push(pol(0, padRM - 10));
  const pos = { x: pts[0][0], z: pts[0][1] };
  let reachedPad = false;
  for (let s = 0; s + 1 < pts.length; s++) {
    let guard = 0;
    while (Math.hypot(pts[s + 1][0] - pos.x, pts[s + 1][1] - pos.z) > 0.5 * PM && guard++ < 4000) {
      const px = pos.x, pz = pos.z;
      const vx = pts[s + 1][0] - pos.x, vz = pts[s + 1][1] - pos.z, vl = Math.hypot(vx, vz) || 1;
      pos.x += vx / vl * 0.4 * PM; pos.z += vz / vl * 0.4 * PM;
      assert(!A.resolve(pos, px, pz), 'road route gated at segment ' + s);
    }
    if (rOf(pos.x, pos.z) < padRM) reachedPad = true;
  }
  assert(reachedPad, 'road route never reached the pad');
  const door = legacyWalk([pos.x, pos.z], [C.x, C.z], 400);
  const dDoor = Math.hypot(door.pos.x - C.x, door.pos.z - C.z);
  assert(dDoor <= 249 && dDoor >= 234, 'door point distance ' + dDoor.toFixed(1) + 'u (want inside 249u prompt, outside 233u collider)');
  const fl = Math.hypot(C.x, C.z), fx = -C.x / fl, fz = -C.z / fl;
  const dot = (door.pos.x - C.x) * fx + (door.pos.z - C.z) * fz;
  assert(dot * dot >= 0.25 * dDoor * dDoor, 'door point outside the front cone');
});

t('player controller host loop: non-road ascents blocked, road route traversable', () => {
  const win = { WORLD_LAYOUT: L, WORLD_WALKABLE_TOPS: [] };
  const heightAt = (x, z) => {
    for (const h of (window.__groundAtHooks || [])) { const g = h(x, z); if (g != null && isFinite(g)) return g; }
    return H(x, z);
  };
  function run(start, targets, maxSteps) {
    const c = buildPC({ heightAt, colliders: buildPC.worldColliders(win), tune: { walk: 4.4, run: 9.5, sprint: 17, staminaSeconds: 14 } });
    c.setPos(start[0], undefined, start[1]);
    const pos = { x: start[0], y: 0, z: start[1] };
    let minR = rOf(pos.x, pos.z), ti = 0, groundedFrames = 0, frames = 0;
    for (let i = 0; i < maxSteps && ti < targets.length; i++) {
      const tg = targets[ti];
      const vx = tg[0] - pos.x, vz = tg[1] - pos.z;
      if (Math.hypot(vx, vz) < 3 * PM) { ti++; continue; }
      const px = pos.x, pz = pos.z;
      const o = c.step(1 / 60, { fwd: true, sprint: true }, Math.atan2(vx, vz));
      pos.x = o.pos.x; pos.y = o.pos.y; pos.z = o.pos.z;
      if (A.resolve(pos, px, pz)) c.setPos(pos.x, pos.y, pos.z);
      if (o.grounded) groundedFrames++;
      frames++;
      minR = Math.min(minR, rOf(pos.x, pos.z));
    }
    return { pos, minR, ti, groundedRatio: frames ? groundedFrames / frames : 0 };
  }
  for (const deg of [90, 190, 300, -90]) {
    const r = run(pol(deg, 220), [[C.x, C.z]], 3600);
    assert(r.minR >= outerRM - 0.6, 'controller bearing ' + deg + ' entered: minR ' + r.minR.toFixed(1) + ' m');
    assert(r.minR < baileyRM + 3, 'controller bearing ' + deg + ' never reached the bailey rim');
  }
  const waypoints = [];
  for (let i = A.roadPath.length - 1; i >= 0; i -= 6) waypoints.push([A.roadPath[i].x, A.roadPath[i].z]);
  waypoints.push(pol(0, padRM + 8), pol(0, padRM - 10), [C.x + dx * 240, C.z + dz * 240]);
  const rr = run([A.roadPath[A.roadPath.length - 1].x, A.roadPath[A.roadPath.length - 1].z], waypoints, 30000);
  assert.strictEqual(rr.ti, waypoints.length, 'road route stalled at waypoint ' + rr.ti + '/' + waypoints.length);
  assert(rr.groundedRatio > 0.9, 'road route airborne ratio too high: grounded ' + rr.groundedRatio.toFixed(3));
  const dDoor = Math.hypot(rr.pos.x - C.x, rr.pos.z - C.z);
  assert(dDoor <= 249 + 3 * PM, 'controller door distance ' + dDoor.toFixed(1) + 'u');
});

t('dragon lair and guard flank stay outside the gate and coherent with the road', () => {
  /* 2026-12-01 lane7: read the along/perp constants from world-main's darkforest lairFor so
     this test tracks the shipped placement, and assert the guard actually wakes for road
     travellers: lair within the 45 m sleep-wake radius (world-dragons tune.sleepWake default)
     of the road, but off the road itself and outside the bailey. */
  const main = fs.readFileSync(path.join(root, 'public/world-main.js'), 'utf8');
  const m = main.match(/adx \* (\d+) \* V4_U - adz \* (\d+) \* V4_U, z: cz2 \+ adz \* (\d+) \* V4_U \+ adx \* (\d+) \* V4_U/);
  assert(m, 'darkforest lair constants not found in world-main.js');
  assert.strictEqual(m[1], m[3], 'lair along constants disagree');
  assert.strictEqual(m[2], m[4], 'lair perp constants disagree');
  const along = +m[1], perp = +m[2];
  const lair = [C.x + dx * along * PM - dz * perp * PM, C.z + dz * along * PM + dx * perp * PM];
  assert(rOf(lair[0], lair[1]) > baileyRM, 'lair inside the bailey ring');
  let dRoad = Infinity;
  for (let i = 0; i + 1 < A.roadPath.length; i++) {
    const a = A.roadPath[i], b = A.roadPath[i + 1];
    const vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz || 1;
    const tt = Math.max(0, Math.min(1, ((lair[0] - a.x) * vx + (lair[1] - a.z) * vz) / l2));
    dRoad = Math.min(dRoad, Math.hypot(lair[0] - a.x - vx * tt, lair[1] - a.z - vz * tt) / PM);
  }
  assert(dRoad < 45, 'lair ' + dRoad.toFixed(1) + ' m from road: outside the 45 m sleep-wake radius, road travellers never wake the guard');
  assert(dRoad > 12, 'lair ' + dRoad.toFixed(1) + ' m from road: dragon sleeping on the road');
  const r = legacyWalk(pol(19, 320), lair, 400);
  assert.strictEqual(r.blocked, 0, 'gate blocked the lair approach');
  assert(Math.hypot(r.pos.x - lair[0], r.pos.z - lair[1]) / PM < 3, 'lair unreachable on foot');
});

t('bailey gate: visible jamb edge equals the passable edge on both sides', () => {
  /* 2026-12-01 lane7: mechanics (gateCross bailey cap) and visuals (gate jambs at the tower
     inner edge) must agree; before the fix the road-curve side passed radial crossings
     through the gate tower. */
  const halfW = A.baileyGateHalfW_m;
  assert(halfW > 4 && halfW < 7, 'baileyGateHalfW_m exposed: ' + halfW);
  const jambs = [];
  scene.traverse(o => { if (o.name === 'castle-bailey-gate-jamb') jambs.push(o); });
  assert.strictEqual(jambs.length, 2, 'two gate jambs built');
  const px = -dz, pz = dx;
  jambs.forEach(j => {
    const side = Math.abs(((j.position.x - C.x) * px + (j.position.z - C.z) * pz) / PM);
    const inner = side - j.geometry.parameters.depth / PM / 2;
    assert(Math.abs(inner - halfW) < 0.1, 'jamb inner face ' + inner.toFixed(2) + ' m vs passable ' + halfW + ' m');
  });
  for (const sgn of [1, -1]) {
    const cross = lat => {
      const bx = C.x + dx * (baileyRM + 6) * PM + px * lat * PM, bz = C.z + dz * (baileyRM + 6) * PM + pz * lat * PM;
      const pos = { x: C.x + dx * (baileyRM - 4) * PM + px * lat * PM, z: C.z + dz * (baileyRM - 4) * PM + pz * lat * PM };
      return A.resolve(pos, bx, bz);
    };
    assert.strictEqual(cross(sgn * (halfW - 0.3)), false, 'side ' + sgn + ' blocked inside the visible opening');
    assert.strictEqual(cross(sgn * (halfW + 0.5)), true, 'side ' + sgn + ' passes outside the visible opening (clip-through)');
  }
});

t('road deck never buries under a terrain ridge (host-context regression)', () => {
  // 2026-12-02 lane7: on the real v4 heightfield the smoothed centreline sat 5.66 m below
  // terrain at r 393 m and corridor ground = deck y, sinking the player into the ridge.
  // Rebuild on a ridged terrain (sharp crest ring at r 393 m across the exit leg) and assert
  // the deck stays at/above terrain + 0.18 m outside the stair apron, slope still walkable.
  const H2 = (x, z) => H(x, z) + 9 * PM * Math.exp(-Math.pow((rOf(x, z) - 393) / 10, 2));
  const scene2 = new THREE.Scene();
  window.buildWorldRealmProps({ THREE, scene: scene2, layout: L, loader, heightAt: H2 });
  const A2 = window.__castleAccess;
  let maxSlope = 0;
  for (let i = 8; i < A2.roadPath.length; i++) {
    const p = A2.roadPath[i];
    const off = (p.y - H2(p.x, p.z)) / PM;
    assert(off >= 0.17, 'deck buried at road point ' + i + ': ' + off.toFixed(2) + ' m vs terrain');
    const q = A2.roadPath[i - 1];
    const run = Math.hypot(p.x - q.x, p.z - q.z) / PM;
    if (run > 0.01) maxSlope = Math.max(maxSlope, Math.abs(p.y - q.y) / PM / run);
  }
  assert(maxSlope < 0.9, 'ridged road slope ' + maxSlope.toFixed(3) + ' exceeds walkable');
});

t('apron ground is step-continuous on a steep-drop terrain (host-context regression)', () => {
  // 2026-12-02 lane7 REFILL-3: on the real v4 heightfield the terrain falls ~26 m below the
  // seat across the apron; the old i<8 deck blend sank the deck 6 m under the bailey sill
  // while stair-sector ground held meetY — a 6.26 m rise per 0.25 m step at r 145.3 m
  // (fine-profile probe), blocking the controller (stepUp 0.45 m) at the gate. Rebuild on a
  // steep-drop terrain and assert step-continuous ground + deck meeting the sill.
  const H3 = (x, z) => H(x, z) - 26 * PM * Math.min(1, Math.max(0, (rOf(x, z) - 135) / 20));
  const scene3 = new THREE.Scene();
  window.buildWorldRealmProps({ THREE, scene: scene3, layout: L, loader, heightAt: H3 });
  const A3 = window.__castleAccess;
  const rp = A3.roadPath;
  let maxRise = 0, maxRiseR = 0, prevG = null;
  for (let i = rp.length - 1; i > 0; i--) {
    const a = rp[i], b = rp[i - 1];
    const run = Math.hypot(b.x - a.x, b.z - a.z) / PM, n = Math.max(1, Math.ceil(run / 0.25));
    for (let s = (i === rp.length - 1 ? 0 : 1); s <= n; s++) {
      const tt = s / n, x = a.x + (b.x - a.x) * tt, z = a.z + (b.z - a.z) * tt;
      const g = A3.groundAt(x, z);
      assert(g != null, 'ground hook null on road at r ' + rOf(x, z).toFixed(1));
      if (prevG != null) { const dy = (g - prevG) / PM; if (dy > maxRise) { maxRise = dy; maxRiseR = rOf(x, z); } }
      prevG = g;
    }
  }
  assert(maxRise <= 0.45, 'ground rise ' + maxRise.toFixed(2) + ' m per 0.25 m step at r ' + maxRiseR.toFixed(1) + ' exceeds controller stepUp 0.45 m');
  const sillM = A3.seatY / PM - 2.8;
  let gateDeck = null;
  for (let i = rp.length - 1; i > 0; i--) {
    const ra = rOf(rp[i].x, rp[i].z), rb = rOf(rp[i - 1].x, rp[i - 1].z);
    if (ra > baileyRM && rb <= baileyRM) { const tt = (ra - baileyRM) / (ra - rb); gateDeck = (rp[i].y + (rp[i - 1].y - rp[i].y) * tt) / PM; break; }
  }
  assert(gateDeck != null && gateDeck >= sillM - 0.45, 'deck at bailey gate ' + (gateDeck && gateDeck.toFixed(1)) + ' m vs sill ' + sillM.toFixed(1) + ' m');
});

console.log(pass + ' passed');
