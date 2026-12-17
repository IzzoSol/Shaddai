/* world-underground-bazaar.js — THE UNDERGROUND MARKETPLACE under SHADDAI City (2026-10-23, owner: "in the middle of shaddai city ... an
 * elevator into this underground marketplace and city ... the middle is a platform elevator that goes up and down into this realm";
 * "the underground marketplace city has a train station that connects to the colosseum train and the underwater train").
 *
 *   WorldUndergroundBazaar.build({ THREE, GLTFLoader, scene, heightAt, getPlayer, setPlayer(x,y,z,yaw), isInside?, anchor? }) -> Promise<api>
 *
 * Art: Blender kit K32 v02 (Shaddai/public/assets/kits/_src/k32_underground_bazaar.py -> shaddai_bazaar_city_v02.glb, headless
 * tools/k32_export_bg.py). The cavern sits DEPTH_M under the Grid centre.
 *
 * v02 SURFACE (owner 2026-11-05: "an underground elevator that connects to the middle of the map with the top of the pyramid there ...
 * still has ground there but perfect opening parts for the elevator and a cool cinematic view to the bottom layer, a good mix between the
 * opening and a solid floor in the middle of the city"). Owner picks: the capstone is the centrepiece, glow gap + 6 glass oculi, cinematic.
 *   - The street stays SOLID. Two kinds of openings are cut (terrain-v4 setHoles + a ground-material patch for the plaza floor):
 *     the GAP round the pyramid's flush gold top step (GAP_M), crossed by four gold BRIDGES on the diagonals, railed everywhere else;
 *     six walk-on GLASS OCULI (OC_R_M) on the plaza ring between the six roads - look straight down the funnel into the cavern.
 *   - The CAPSTONE SHRINE (4 gold pillars + pyramidion) stands on the top step; the marketplace fountain it replaces is hidden.
 *   - THE INCLINE: a glass car docked at the shrine's east edge rides the rail down the pyramid's east face (step corners) to the arrival
 *     platform at its foot. E in the car = a ~12 s CINEMATIC descent (camera sweeps out over the cavern); E / Esc / click skips. E on the
 *     arrival platform = ride back up. The Sky Nexus stop stays (fade ride).
 * CAVERN: STATION (west wall): E at the Colosseum Line = ride to the Colosseum door; E at the Undersea Line = the reef tube to Reef City
 * (Harbor Line Station fallback only). Hidden door on the pyramid's south face = the fight pit (open, no access code). The pyramid, canal (except the four bridges) and
 * cavern wall are solid. ?bazaar=0 = off (was off by default while the old 145 m shaft swallowed the city centre).
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8, DEPTH_M = 288, USE_M = 9, FILE = '/assets/kits/shaddai_bazaar_city_v02.glb?v=20261128a';
  // v02 layout (metres, must match k32 BZ: gap_r, oc_r, oc_ring, oc_a0, rail_clear, pyr_base, pyr_h)
  var GAP_M = 14, OC_R_M = 5, OC_RING_M = 28, OC_A0 = 30, TOP_HALF_M = 130 / 18, BRIDGE_W_M = 4.2, RIDE_S = 12;
  function railX(zm) { return 130 * (1 + 1 / 18) - (130 / 18) * (zm / 16) + 1.2; }   // K32 rail_x: the east-face step corners + clearance
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]bazaar=0/.test(location.search || '')) return Promise.resolve(null);
    var THREE = o.THREE, A = (o.anchor && o.anchor()) || { x: 0, z: 0 };
    var gy = o.heightAt ? o.heightAt(A.x, A.z) : 0, BY = gy - DEPTH_M * U;
    function W(x, y, z) { return new THREE.Vector3(A.x + x * U, BY + z * U, A.z - y * U); }   // cavern metres (Blender x east, y north, z up) -> world
    var st = { inside: false, busy: false, hooks: {}, root: null, wallR: 420 }, group = new THREE.Group(); group.name = 'underground-marketplace'; group.visible = false; o.scene.add(group);
    // 2026-11-28 aesthetic pass: warmer emissive gold + a bright trim gold + the realm emerald accent, so the capstone/car read at distance and in the cavern dark
    var gold = new THREE.MeshStandardMaterial({ color: 0xe3b04a, metalness: 0.85, roughness: 0.26, emissive: 0x2a1a05, emissiveIntensity: 0.55 }),
      goldTrim = new THREE.MeshStandardMaterial({ color: 0xf2c96a, metalness: 0.9, roughness: 0.18, emissive: 0x3a2408, emissiveIntensity: 0.6 }),
      glow = new THREE.MeshBasicMaterial({ color: 0xffc35a }), emerald = new THREE.MeshBasicMaterial({ color: 0x2ee6a8 });

    // ── SURFACE: openings (gap + oculi), bridges, railing, glass, the capstone shrine and the docked car ──
    var surf = new THREE.Group(); surf.name = 'bazaar-surface'; o.scene.add(surf);
    var OC = []; for (var k = 0; k < 6; k++) { var a = (OC_A0 + 60 * k) * Math.PI / 180; OC.push({ x: A.x + OC_RING_M * Math.cos(a) * U, z: A.z - OC_RING_M * Math.sin(a) * U }); }
    var HOLES = [[A.x, A.z, GAP_M * U]].concat(OC.map(function (c) { return [c.x, c.z, OC_R_M * U]; }));
    var holeSet = false; function cutHole() { try { var TV = root.__w3dDebug && root.__w3dDebug.terrainV4; if (TV && TV.setHoles) { TV.setHoles(HOLES); holeSet = true; } else if (TV && TV.setHole) { TV.setHole(A.x, A.z, GAP_M * U); holeSet = true; } } catch (e) { } }
    cutHole();
    // gap collar (gold lip + glow band) and the railing: posts + rail arcs, open where the four diagonal bridges land
    var collar = new THREE.Mesh(new THREE.TorusGeometry(GAP_M + 0.35, 0.35, 8, 120), gold); collar.rotation.x = Math.PI / 2; collar.scale.setScalar(U); collar.position.set(A.x, gy + 0.2 * U, A.z); surf.add(collar);
    var band = new THREE.Mesh(new THREE.TorusGeometry(GAP_M + 0.05, 0.12, 6, 120), glow); band.rotation.x = Math.PI / 2; band.scale.setScalar(U); band.position.set(A.x, gy + 0.02 * U, A.z); surf.add(band);
    var openHalf = (BRIDGE_W_M / 2 + 0.4) / GAP_M;   // angular half-width of each bridge opening in the rail (radians)
    for (var q = 0; q < 4; q++) {
      var a0 = q * Math.PI / 2 + Math.PI / 4 + openHalf, arc = Math.PI / 2 - 2 * openHalf;
      var rail = new THREE.Mesh(new THREE.TorusGeometry(GAP_M + 0.6, 0.09, 6, 40, arc), gold); rail.rotation.x = -Math.PI / 2; rail.rotation.z = a0; rail.scale.setScalar(U); rail.position.set(A.x, gy + 1.1 * U, A.z); surf.add(rail);
      for (var pi = 0; pi <= 6; pi++) { var pa = a0 + arc * pi / 6, post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.1, 6), gold); post.scale.setScalar(U); post.position.set(A.x + Math.cos(pa) * (GAP_M + 0.6) * U, gy + 0.55 * U, A.z - Math.sin(pa) * (GAP_M + 0.6) * U); surf.add(post); }
    }
    // four bridges on the diagonals: from the rail to the top step's corner
    var bridgeLen = GAP_M + 0.8 - (TOP_HALF_M * Math.SQRT2 - 1.2);
    for (var bq = 0; bq < 4; bq++) {
      var ba = bq * Math.PI / 2 + Math.PI / 4, mid = (GAP_M + 0.8 + TOP_HALF_M * Math.SQRT2 - 1.2) / 2;
      var br = new THREE.Group(); br.position.set(A.x + Math.cos(ba) * mid * U, gy, A.z - Math.sin(ba) * mid * U); br.rotation.y = ba; surf.add(br);
      var deck = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen * U, 0.35 * U, BRIDGE_W_M * U), gold); deck.position.y = -0.12 * U; br.add(deck);
      var under = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen * U, 0.08 * U, BRIDGE_W_M * 0.4 * U), glow); under.position.y = -0.32 * U; br.add(under);
      [-1, 1].forEach(function (s) { var hr = new THREE.Mesh(new THREE.BoxGeometry(bridgeLen * U, 0.1 * U, 0.1 * U), gold); hr.position.set(0, 1.0 * U, s * BRIDGE_W_M / 2 * U); br.add(hr); });
    }
    // six glass oculi: walk-on glass, gold rim, a soft glow ring; you look straight down the funnel into the cavern
    var glassMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false });
    var ocInsetMat = new THREE.MeshStandardMaterial({ color: 0x0d2b33, metalness: 0.2, roughness: 0.25, transparent: true, opacity: 0.62, depthWrite: false, emissive: 0x06222c, emissiveIntensity: 0.5 });
    OC.forEach(function (c) {
      var inset = new THREE.Mesh(new THREE.CircleGeometry(OC_R_M * 0.82 * U, 48), ocInsetMat); inset.rotation.x = -Math.PI / 2; inset.position.set(c.x, gy + 0.045 * U, c.z); inset.renderOrder = 5; inset.name = 'bazaar-oculus-inset'; surf.add(inset);
      var gl = new THREE.Mesh(new THREE.CircleGeometry(OC_R_M * U, 48), glassMat); gl.rotation.x = -Math.PI / 2; gl.position.set(c.x, gy + 0.06 * U, c.z); gl.renderOrder = 6; surf.add(gl);
      var iring = new THREE.Mesh(new THREE.TorusGeometry(OC_R_M * 0.82 + 0.05, 0.07, 6, 64), goldTrim); iring.rotation.x = Math.PI / 2; iring.scale.setScalar(U); iring.position.set(c.x, gy + 0.09 * U, c.z); surf.add(iring);
      var rim = new THREE.Mesh(new THREE.TorusGeometry(OC_R_M + 0.15, 0.22, 8, 64), gold); rim.rotation.x = Math.PI / 2; rim.scale.setScalar(U); rim.position.set(c.x, gy + 0.1 * U, c.z); surf.add(rim);
      var gr = new THREE.Mesh(new THREE.TorusGeometry(OC_R_M - 0.1, 0.06, 6, 64), glow); gr.rotation.x = Math.PI / 2; gr.scale.setScalar(U); gr.position.set(c.x, gy + 0.08 * U, c.z); surf.add(gr);
    });
    // the CAPSTONE SHRINE on the gold top step: four pillars, a lintel ring and a pyramidion; the beacon marks the middle of the map
    var shrine = new THREE.Group(); shrine.position.set(A.x, gy, A.z); shrine.scale.setScalar(U); surf.add(shrine);
    var ph = 9, pc = TOP_HALF_M - 1.0;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) { var p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, ph, 12), gold); p.position.set(s[0] * pc, ph / 2, s[1] * pc); shrine.add(p); });
    var lintel = new THREE.Mesh(new THREE.BoxGeometry(pc * 2 + 1.4, 0.7, pc * 2 + 1.4), gold); lintel.position.y = ph + 0.35; shrine.add(lintel);
    var pyramidion = new THREE.Mesh(new THREE.ConeGeometry((pc + 0.7) * Math.SQRT2, 5.5, 4), gold); pyramidion.rotation.y = Math.PI / 4; pyramidion.position.y = ph + 0.7 + 2.75; shrine.add(pyramidion);
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 60, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    beam.position.y = ph + 36; shrine.add(beam);
    var plinthGlow = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.1, 6, 48), glow); plinthGlow.rotation.x = Math.PI / 2; plinthGlow.position.y = 0.08; shrine.add(plinthGlow);
    // shrine trim (2026-11-28): pillar bands, a bright lintel frame, an emerald inlay ring under the pyramidion, and a warm heart light
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) { var band2 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.07, 6, 20), goldTrim); band2.rotation.x = Math.PI / 2; band2.position.set(s[0] * pc, ph * 0.55, s[1] * pc); shrine.add(band2); });
    [-1, 1].forEach(function (s) {
      var e1 = new THREE.Mesh(new THREE.BoxGeometry(pc * 2 + 1.5, 0.12, 0.18), goldTrim); e1.position.set(0, ph + 0.76, s * (pc + 0.66)); shrine.add(e1);
      var e2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, pc * 2 + 1.5), goldTrim); e2.position.set(s * (pc + 0.66), ph + 0.76, 0); shrine.add(e2);
    });
    var inlay = new THREE.Mesh(new THREE.TorusGeometry(pc * 0.92, 0.06, 6, 64), emerald); inlay.rotation.x = Math.PI / 2; inlay.position.y = ph + 0.8; shrine.add(inlay);
    var heart = new THREE.PointLight(0xffd27a, 1.8, 120, 1.5); heart.position.y = 4; shrine.add(heart);
    // THE CAR: a glass capsule on a gold chassis, docked at the rail top (east edge of the top step)
    var car = new THREE.Group(); car.name = 'bazaar-incline-car'; car.scale.setScalar(U); o.scene.add(car);
    var chassis = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.5, 4.6), gold); chassis.position.y = 0.25; car.add(chassis);
    var cabin = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 3.2, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xbff4ff, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); cabin.position.y = 2.1; car.add(cabin);
    var roof = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.35, 24), gold); roof.position.y = 3.85; car.add(roof);
    var carGlow = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.08, 6, 48), glow); carGlow.rotation.x = Math.PI / 2; carGlow.position.y = 0.55; car.add(carGlow);
    // readable in the wide cinematic shots (verified 2026-11-05: the clear cabin vanished against the pyramid): a beacon + halo on the roof
    var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), glow); beacon.position.y = 4.4; car.add(beacon);
    var halo = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending })); halo.position.y = 4.4; car.add(halo);
    cabin.material.opacity = 0.34;
    // car trim (2026-11-28): gold mullions so the glass capsule has a silhouette, a lit floor, a roof ring, and an interior light for the cavern leg
    [45, 135, 225, 315].forEach(function (deg) { var ma = deg * Math.PI / 180, mull = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.2, 0.12), goldTrim); mull.position.set(Math.cos(ma) * 2.0, 2.1, Math.sin(ma) * 2.0); car.add(mull); });
    var floorGlow = new THREE.Mesh(new THREE.CircleGeometry(1.9, 32), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.5 })); floorGlow.rotation.x = -Math.PI / 2; floorGlow.position.y = 0.52; car.add(floorGlow);
    var roofRing = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.07, 6, 48), goldTrim); roofRing.rotation.x = Math.PI / 2; roofRing.position.y = 4.05; car.add(roofRing);
    var carLight = new THREE.PointLight(0xffd27a, 1.6, 60, 1.6); carLight.position.y = 2.6; car.add(carLight);
    var carAccentsOn = !(typeof location !== 'undefined' && /[?&]accents=0\b/.test(location.search || ''));
    var carDoors = [], carTicks = [];
    if (carAccentsOn) {
      var carRail = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.06, 6, 40), goldTrim); carRail.rotation.x = Math.PI / 2; carRail.position.y = 1.55; car.add(carRail);
      var carPlate = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 1.86, 0.06, 28), gold); carPlate.position.y = 0.56; car.add(carPlate);
      var carCeil = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.06, 20), glow); carCeil.position.y = 3.58; car.add(carCeil);
      var carThreshold = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 1.5), goldTrim); carThreshold.position.set(-2.08, 0.56, 0); car.add(carThreshold);
      [-1, 1].forEach(function (s) {
        var door = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.45, 0.82), new THREE.MeshStandardMaterial({ color: 0xbff4ff, metalness: 0.15, roughness: 0.08, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
        door.position.set(-2.02, 2.05, s * 0.43); car.add(door); carDoors.push(door);
        var tick = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.2), glow);
        tick.position.set(-1.72, 3.22, s * 0.28); car.add(tick); carTicks.push(tick);
      });
    }
    var RTOP = W(railX(DEPTH_M), 0, DEPTH_M + 0.5), RBOT = W(railX(0), 0, 0.5);
    function placeCar(u) {
      car.position.lerpVectors(RTOP, RBOT, u);
      if (carAccentsOn) {
        var doorOpen = Math.max(0, 1 - Math.min(u, 1 - u) / 0.08);
        carDoors.forEach(function (door, di) { door.position.z = (di ? 1 : -1) * (0.43 + doorOpen * 0.34); });
        carTicks.forEach(function (tick, ti) {
          var active = (u < 0.5 && ti === 0) || (u >= 0.5 && ti === 1);
          tick.scale.set(1, active ? 1.7 : 1, active ? 1.5 : 1);
        });
      }
    }
    placeCar(0);
    var TOP_STEP = W(TOP_HALF_M - 2.2, 0, DEPTH_M);   // where you stand to board at the top (just west of the car)
    // boarding marker (2026-11-28): a lit ring on the top step so the E boarding spot reads without a HUD prompt
    var boardRing = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.09, 6, 48), glow); boardRing.rotation.x = Math.PI / 2; boardRing.scale.setScalar(U); boardRing.position.set(TOP_STEP.x, gy + 0.12 * U, TOP_STEP.z); surf.add(boardRing);
    var boardIn = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.05, 6, 48), emerald); boardIn.rotation.x = Math.PI / 2; boardIn.scale.setScalar(U); boardIn.position.copy(boardRing.position); surf.add(boardIn);
    // MAIN FLOOR ABOVE THE MARKETPLACE (2026-11-28, owner correction: the capstone shrine is not the platform — the plaza
    // floor over the cavern is the main floor; elevators from here rise to the upper Sky Nexus platform). Dress the
    // main floor so it reads as the primary floor: inlay rings clear of the gap (r 14) and oculi ring (28±5),
    // runner strips continuing the four bridges outward, and an arrival light path from the incline top step.
    [19, 38].forEach(function (rr, ri) {
      var mfRing = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.09, 6, 96), ri ? emerald : goldTrim);
      mfRing.rotation.x = Math.PI / 2; mfRing.scale.setScalar(U); mfRing.position.set(A.x, gy + 0.07 * U, A.z);
      mfRing.name = 'bazaar-mainfloor-ring-' + rr; surf.add(mfRing);
    });
    for (var mq2 = 0; mq2 < 4; mq2++) {
      var ma3 = mq2 * Math.PI / 2 + Math.PI / 4;
      var mfRun2 = new THREE.Mesh(new THREE.BoxGeometry(24 * U, 0.05 * U, 1.6 * U), goldTrim);
      mfRun2.position.set(A.x + Math.cos(ma3) * 32 * U, gy + 0.05 * U, A.z - Math.sin(ma3) * 32 * U);
      mfRun2.rotation.y = ma3; mfRun2.name = 'bazaar-mainfloor-runner-' + mq2; surf.add(mfRun2);
      var mfGlow = new THREE.Mesh(new THREE.BoxGeometry(24 * U, 0.03 * U, 0.35 * U), glow);
      mfGlow.position.set(A.x + Math.cos(ma3) * 32 * U, gy + 0.09 * U, A.z - Math.sin(ma3) * 32 * U);
      mfGlow.rotation.y = ma3; mfGlow.name = 'bazaar-mainfloor-runner-glow-' + mq2; surf.add(mfGlow);
    }
    var mfArr = new THREE.Mesh(new THREE.BoxGeometry(10 * U, 0.04 * U, 0.5 * U), emerald);
    mfArr.position.set(TOP_STEP.x + 6 * U, gy + 0.08 * U, TOP_STEP.z); mfArr.name = 'bazaar-mainfloor-arrival-strip'; surf.add(mfArr);
    // PERF 2026-11-29 lane 18R5: the surface dressing was 98 individual meshes that only reached 21 draws
    // after the default auto-merger ran (lane 18R4 census). Bake the static surface into one mesh per
    // material bucket at build time — same mergeStatic pattern as world-transit.js (lane 18R2): plain
    // concat of non-indexed position/normal/uv, transforms baked into surf-local space, shared materials
    // kept so the look is unchanged. Eligibility mirrors world-auto-merge.js: single-material opaque (or
    // additive) meshes only, so the transparent oculus glass keeps its per-disc alpha sort and the lone
    // additive beacon beam stays a singleton. Bucket key carries renderOrder + shadow flags like the
    // auto-merger; no cell split (the whole surface spans ~90 m, inside one auto-merge cell).
    (function mergeSurfaceStatic() {
      if (surf.userData._merged) return; surf.userData._merged = true;
      surf.updateMatrixWorld(true);
      var inv = new THREE.Matrix4().copy(surf.matrixWorld).invert(), m4 = new THREE.Matrix4(), byKey = new Map(), kill = [];
      function eligible(o) {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible) return false;
        var m = o.material; if (!m || Array.isArray(m) || m.wireframe) return false;
        if (m.transparent && m.blending !== THREE.AdditiveBlending) return false;   // normal-blended transparents keep per-mesh sort
        if (m.blending !== THREE.NormalBlending && m.blending !== THREE.AdditiveBlending) return false;
        if (m.depthWrite === false && m.blending !== THREE.AdditiveBlending) return false;
        if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || m.isShaderMaterial) return false;
        var g = o.geometry; if (!g || !g.attributes.position || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return false;
        if (o.userData && (o.userData.interactive || o.userData.noMerge)) return false;
        return true;
      }
      surf.traverse(function (o) {
        if (o === surf || !eligible(o)) return;
        var k = o.material.uuid + '|' + o.renderOrder + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0);
        if (!byKey.has(k)) byKey.set(k, { mat: o.material, ro: o.renderOrder, cast: o.castShadow, recv: o.receiveShadow, geos: [], src: [] });
        var e = byKey.get(k), g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        if (!g.attributes.normal) g.computeVertexNormals();
        g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
        e.geos.push(g); e.src.push(o);
      });
      byKey.forEach(function (e) {
        if (e.src.length < 2) { e.geos.forEach(function (g) { g.dispose(); }); return; }   // singletons stay as built
        var uv = e.geos.every(function (g) { return !!g.attributes.uv; }), n = 0, off = 0;
        e.geos.forEach(function (g) { n += g.attributes.position.count; });
        var P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = uv ? new Float32Array(n * 2) : null;
        e.geos.forEach(function (g) {
          P.set(g.attributes.position.array, off * 3); N.set(g.attributes.normal.array, off * 3);
          if (UV) UV.set(g.attributes.uv.array, off * 2); off += g.attributes.position.count; g.dispose();
        });
        var mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(P, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        if (UV) mg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); mg.computeBoundingSphere();
        var mesh = new THREE.Mesh(mg, e.mat); mesh.name = 'bazaar-surface-merged'; mesh.renderOrder = e.ro; mesh.castShadow = e.cast; mesh.receiveShadow = e.recv;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix(); surf.add(mesh);
        e.src.forEach(function (o) { kill.push(o); });
      });
      var disposed = new Set();
      kill.forEach(function (o) { if (o.parent) o.parent.remove(o); if (o.geometry && !disposed.has(o.geometry)) { disposed.add(o.geometry); o.geometry.dispose(); } });
    })();

    // hide the marketplace fountain the shrine replaces (world-buildings.js exposes it) + drop its collider
    var monumentDone = false;
    function hideMonument() { var M = root.__hubMonument; if (!M || monumentDone) return; monumentDone = true; if (M.group) M.group.visible = false;
      var hc = root.__hubColliders; if (hc && M.collider) { var i = hc.indexOf(M.collider); if (i >= 0) hc.splice(i, 1); } }
    // the plaza floor meshes (marketplace disc, rings, tiles) get the same openings: flat ground-level meshes near the centre are patched to
    // discard fragments inside a hole. Position-based, so a patched shared material is unaffected away from the centre.
    var holeU = { value: HOLES.map(function (h) { return new THREE.Vector4(h[0], h[1], h[2], 1); }) }, holeY = { value: new THREE.Vector2(gy - 8 * U, gy + 1.5 * U) };
    while (holeU.value.length < 8) holeU.value.push(new THREE.Vector4(0, 0, 0, 0));
    var _bx = new THREE.Box3(), patched = 0;
    function patchMat(m) {
      if (!m || m.isShaderMaterial || m.isRawShaderMaterial || m.userData.__bzHoles) return; m.userData.__bzHoles = true;
      var prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
      m.onBeforeCompile = function (sh, r) {
        if (prev) prev.call(this, sh, r);
        sh.uniforms.uBzHoles = holeU; sh.uniforms.uBzHoleY = holeY;
        sh.vertexShader = 'varying vec3 vBzW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n vBzW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\n vBzW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
        sh.fragmentShader = 'varying vec3 vBzW; uniform vec4 uBzHoles[8]; uniform vec2 uBzHoleY;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\n if (vBzW.y > uBzHoleY.x && vBzW.y < uBzHoleY.y) { for (int bzI = 0; bzI < 8; bzI++) { if (uBzHoles[bzI].w > 0.5 && distance(vBzW.xz, uBzHoles[bzI].xy) < uBzHoles[bzI].z) discard; } }');
      };
      m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '|bzholes'; };
      m.needsUpdate = true; patched++;
    }
    function patchGround() {
      var R = (OC_RING_M + OC_R_M + 2) * U, TV = root.__w3dDebug && root.__w3dDebug.terrainV4, tmesh = TV && TV.mesh;
      o.scene.traverse(function (n) {
        if (!n.isMesh || n === tmesh || n.userData.__bzSeen) return; var p = n; while (p) { if (p === surf || p === group || p === car) return; p = p.parent; }
        var g = n.geometry; if (!g) return; if (!g.boundingBox) g.computeBoundingBox(); if (!g.boundingBox) return;
        if (n.isInstancedMesh) { if (n.computeBoundingBox) { n.computeBoundingBox(); _bx.copy(n.boundingBox).applyMatrix4(n.matrixWorld); } else return; } else _bx.copy(g.boundingBox).applyMatrix4(n.matrixWorld);
        n.userData.__bzSeen = true;
        if (_bx.max.y > gy + 3 * U || _bx.min.y < gy - 8 * U) return;                                       // flat, at street level only
        var hits = false;                                                                                     // only meshes that actually overlap an opening
        for (var hi = 0; hi < HOLES.length && !hits; hi++) { var H = HOLES[hi], cx = Math.max(_bx.min.x, Math.min(H[0], _bx.max.x)), cz = Math.max(_bx.min.z, Math.min(H[1], _bx.max.z)); if (Math.hypot(cx - H[0], cz - H[1]) < H[2]) hits = true; }
        if (!hits) return;
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(patchMat);
      });
    }


    // ── MARKET DRESSING (2026-11-28 aesthetic pass, toward the golden-dome / beach-market reference: dark shell, teal glow,
    // gold ring light, glass-front stalls, kiosk screens, signposts, holo fountain). Procedural + instanced (8 draw calls for
    // the stall ring); library GLBs stay reference-only until re-packed. Stalls sit on the r=165 m ring between the pyramid
    // foot (132 m) and the canal (191 m), clear of the east arrival corridor, the west station and the diagonal bridges.
    var STALLS = [25, 65, 115, 155, 205, 245, 295, 335].map(function (deg, i) {
      var a = deg * Math.PI / 180;
      return { x: 165 * Math.cos(a), z: 165 * Math.sin(a), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)),
        name: ['Teal Dome Goods', 'Gold Ring Textiles', 'Canal Spice', 'Lantern Works', 'Sky Glass', 'Reef Pearls', 'Capstone Curios', 'Station Sundries'][i] };
    });
    // SIGNAGE (2026-12-16 polish pass): readable text panels in the existing elevator
    // marquee style (world-elevators.js makeSign: dark panel, coloured border + text,
    // Orbitron) — stall name boards + station line signs were blank geometry before.
    function makeTextSign(text, w, h, colorHex) {
      var cvs = document.createElement('canvas'); cvs.width = 512; cvs.height = 128;
      var ctx = cvs.getContext('2d');
      var hex = '#' + ('000000' + (colorHex >>> 0).toString(16)).slice(-6);
      ctx.fillStyle = 'rgba(6,14,14,0.94)'; ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = hex; ctx.lineWidth = 6; ctx.strokeRect(5, 5, 502, 118);
      ctx.fillStyle = hex; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var fs = 44; ctx.font = 'bold ' + fs + 'px Orbitron, Arial, sans-serif';
      while (ctx.measureText && ctx.measureText(text).width > 472 && fs > 20) { fs -= 4; ctx.font = 'bold ' + fs + 'px Orbitron, Arial, sans-serif'; }
      ctx.fillText(text, 256, 66);
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cvs), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      sign.name = 'bazaar-text-sign'; sign.userData.signText = text;
      return sign;
    }
    function buildMarketDressing() {
      var mg = new THREE.Group(); mg.name = 'bazaar-market-dressing'; group.add(mg); st.market = mg;
      var dark = new THREE.MeshStandardMaterial({ color: 0x14181f, metalness: 0.4, roughness: 0.6 }),
        cream = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, metalness: 0.1, roughness: 0.7 }),
        teal = new THREE.MeshBasicMaterial({ color: 0x1de9d0 }),
        awnA = new THREE.MeshStandardMaterial({ color: 0x0e3a3a, emissive: 0x1de9d0, emissiveIntensity: 0.18, roughness: 0.7 }),
        awnB = new THREE.MeshStandardMaterial({ color: 0x3a2a10, emissive: 0xffc35a, emissiveIntensity: 0.15, roughness: 0.7 });
      var dummy = new THREE.Object3D();
      function inst(geo, mat, list) { var m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(function (t, i) { dummy.position.set(t[0], t[1], t[2]); dummy.rotation.set(0, t[4] || 0, t[5] || 0); if (t[3]) dummy.rotateX(t[3]); dummy.scale.setScalar(U); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); }); m.instanceMatrix.needsUpdate = true; mg.add(m); return m; }
      function at(sx, ox, oy, oz) { var c = Math.cos(sx.yaw), sn = Math.sin(sx.yaw); return [A.x + (sx.x + ox * c + oz * sn) * U, BY + oy * U, A.z + (sx.z - ox * sn + oz * c) * U, 0, sx.yaw, 0]; }
      var counters = [], backs = [], strips = [], signs = [], posts = [], lanterns = [], crates = [], awns = [[], []];
      STALLS.forEach(function (sx, i) {
        counters.push(at(sx, 0, 0.6, 0.6)); backs.push(at(sx, 0, 1.3, -1.4)); strips.push(at(sx, 0, 2.9, 1.9)); signs.push(at(sx, 0, 3.9, 1.2));
        var aw = at(sx, 0, 3.4, 0); aw[3] = -0.18; awns[i % 2].push(aw);
        [[-3, -1.8], [3, -1.8], [-3, 1.8], [3, 1.8]].forEach(function (q) { posts.push(at(sx, q[0], 1.7, q[1])); });
        [[-2.6, 2.6, 1.9], [2.6, 2.6, 1.9]].forEach(function (q) { lanterns.push(at(sx, q[0], q[1], q[2])); });
        [[-2, 0.45, 1.6], [2.2, 0.45, 1.5]].forEach(function (q) { crates.push(at(sx, q[0], q[1], q[2])); });
      });
      inst(new THREE.BoxGeometry(6, 1.2, 2.2), dark, counters);
      inst(new THREE.BoxGeometry(6, 2.6, 0.3), dark, backs);
      inst(new THREE.BoxGeometry(7, 0.25, 4.2), awnA, awns[0]);
      inst(new THREE.BoxGeometry(7, 0.25, 4.2), awnB, awns[1]);
      inst(new THREE.BoxGeometry(6.4, 0.18, 0.18), teal, strips);
      inst(new THREE.BoxGeometry(3.4, 0.7, 0.15), cream, signs);
      // stall name boards: text panel on the front face of each (previously blank) sign box,
      // colour matched to the stall's awning lane (teal / gold alternating, as built above)
      STALLS.forEach(function (sx, i) {
        var board = makeTextSign(sx.name.toUpperCase(), 3.3 * U, 0.64 * U, i % 2 ? 0xffc35a : 0x1de9d0);
        var bp = at(sx, 0, 3.9, 1.29); board.position.set(bp[0], bp[1], bp[2]); board.rotation.y = sx.yaw; mg.add(board);
      });
      inst(new THREE.CylinderGeometry(0.12, 0.12, 3.4, 6), gold, posts);
      inst(new THREE.SphereGeometry(0.32, 10, 8), glow, lanterns);
      inst(new THREE.BoxGeometry(0.9, 0.9, 0.9), cream, crates);
      // signposts beside the four canal bridges + kiosk screens facing the arrival deck + the holo fountain landmark
      var sp = [], sb = [];
      [57, 147, 237, 327].forEach(function (deg) { var a = deg * Math.PI / 180, x = 178 * Math.cos(a), z = 178 * Math.sin(a), yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
        sp.push([A.x + x * U, BY + 2.2 * U, A.z + z * U, 0, yaw, 0]); sb.push([A.x + x * U, BY + 3.6 * U, A.z + z * U, 0, yaw, 0]); });
      inst(new THREE.CylinderGeometry(0.15, 0.15, 4.4, 6), gold, sp);
      inst(new THREE.BoxGeometry(2.6, 0.8, 0.12), teal, sb);
      [-20, 20].forEach(function (kz) {
        var kb = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.5), dark); kb.scale.setScalar(U); kb.position.set(A.x + 172 * U, BY + 1.3 * U, A.z + kz * U); kb.rotation.y = -Math.PI / 2; mg.add(kb);
        var ks = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 0.08), teal); ks.scale.setScalar(U); ks.position.set(A.x + 171.7 * U, BY + 1.7 * U, A.z + kz * U); ks.rotation.y = -Math.PI / 2; mg.add(ks);
      });
      var fr = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.35, 8, 40), gold); fr.rotation.x = Math.PI / 2; fr.scale.setScalar(U); fr.position.set(A.x + 178 * U, BY + 0.3 * U, A.z); mg.add(fr);
      var fd = new THREE.Mesh(new THREE.CircleGeometry(4.2, 32), new THREE.MeshBasicMaterial({ color: 0x1de9d0, transparent: true, opacity: 0.35, depthWrite: false })); fd.rotation.x = -Math.PI / 2; fd.scale.setScalar(U); fd.position.set(A.x + 178 * U, BY + 0.45 * U, A.z); mg.add(fd);
      var fo = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), teal); fo.scale.setScalar(U); fo.position.set(A.x + 178 * U, BY + 3.0 * U, A.z); mg.add(fo);
      var rim = new THREE.PointLight(0x1de9d0, 1.1, 420 * U, 1.4); rim.position.set(A.x, BY + 36 * U, A.z); mg.add(rim);       // teal cavern rim (reference glow)
      var warm = new THREE.PointLight(0xffc35a, 1.4, 260 * U, 1.4); warm.position.set(A.x + 160 * U, BY + 14 * U, A.z); mg.add(warm);   // gold arrival wash
    }
    // PYRAMID POLISH (2026-11-28, owner: "polish this pyramid and the area underneath"): gold step-edge + corner trim so the
    // stepped form reads at distance, foot/canal inlay tying the pyramid to the cavern floor, rail glow strips, arrival and
    // station platform edge trim, line-hook marker rings, and a dressed pit ring (apron + warm light). One instanced trim
    // mesh (goldTrim) + a few glow meshes; geometry follows the K32 step math already trusted by railX (18 steps x 16 m,
    // tread half-width 130 m at the base, inset 130/18 per step).
    function buildPyramidPolish() {
      var pg = new THREE.Group(); pg.name = 'pyramid-polish'; group.add(pg);
      function P(lx, lz, h) { return new THREE.Vector3(A.x + lx * U, BY + h * U, A.z + lz * U); }
      var boxes = [];   // [pos, quat, scale] world units, one instanced gold-trim mesh
      var q0 = new THREE.Quaternion(), q90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      function box(lx, lz, h, len, th, dep, rot90) { boxes.push([P(lx, lz, h), rot90 ? q90 : q0, new THREE.Vector3(len * U, th * U, dep * U)]); }
      // step-edge trim: tread outer corners at h=16(i+1), half=130-(130/18)i (i=17 is the gold capstone step, skipped)
      for (var i = 0; i < 17; i++) {
        var half = 130 - (130 / 18) * i, hh = 16 * (i + 1) + 0.06, off = half + 0.14, L = 2 * half + 0.5;
        box(0, off, hh, L, 0.22, 0.55, false); box(0, -off, hh, L, 0.22, 0.55, false);
        box(off, 0, hh, L, 0.22, 0.55, true); box(-off, 0, hh, L, 0.22, 0.55, true);
      }
      // corner edges: sloped trim through the step corners (130,16)->(130/18,288) + vertical posts over the base riser
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) {
        var a = P(s[0] * 130.18, s[1] * 130.18, 16), b = P(s[0] * (130 / 18 + 0.18), s[1] * (130 / 18 + 0.18), 288);
        var dir = b.clone().sub(a), len = dir.length();
        var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        boxes.push([a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(0.4 * U, len, 0.4 * U)]);
        box(s[0] * 130.18, s[1] * 130.18, 8, 0.4, 16, 0.4, false);
      });
      // foot trim square where the pyramid meets the cavern floor
      var fh = 131.3;
      box(0, fh, 0.14, 2 * fh + 0.6, 0.26, 0.7, false); box(0, -fh, 0.14, 2 * fh + 0.6, 0.26, 0.7, false);
      box(fh, 0, 0.14, 2 * fh + 0.6, 0.26, 0.7, true); box(-fh, 0, 0.14, 2 * fh + 0.6, 0.26, 0.7, true);
      // arrival platform edge trim (platform: lx railX(0)-2 .. railX(0)+22, |lz| < 14, top 1 m)
      var rx0 = railX(0);
      box(rx0 + 21.8, 0, 1.06, 28.4, 0.2, 0.5, true);
      box(rx0 + 10, 13.85, 1.06, 24.4, 0.2, 0.5, false); box(rx0 + 10, -13.85, 1.06, 24.4, 0.2, 0.5, false);
      // pit ring apron + gold rim (ring centre from hook_boxing)
      var RB = hookWorld('hook_boxing');
      if (RB) {
        var rlx = (RB.x - A.x) / U, rlz = (RB.z - A.z) / U;
        var apron = new THREE.Mesh(new THREE.BoxGeometry(17 * U, 0.25 * U, 17 * U), new THREE.MeshStandardMaterial({ color: 0x0d2b22, metalness: 0.1, roughness: 0.85 }));
        apron.position.copy(P(rlx, rlz, 0.18)); pg.add(apron);
        box(rlx, rlz + 8.4, 0.34, 17.2, 0.3, 0.45, false); box(rlx, rlz - 8.4, 0.34, 17.2, 0.3, 0.45, false);
        box(rlx + 8.4, rlz, 0.34, 17.2, 0.3, 0.45, true); box(rlx - 8.4, rlz, 0.34, 17.2, 0.3, 0.45, true);
        var pitLight = new THREE.PointLight(0xffd27a, 2.0, 120 * U, 1.4); pitLight.position.copy(P(rlx, rlz, 16)); pg.add(pitLight);
      }
      // canal rim inlay: gold inner rim + teal outer glow (canal spans r 191..221; the bridges cross above it)
      var rimIn = new THREE.Mesh(new THREE.TorusGeometry(190.6, 0.18, 6, 128), goldTrim); rimIn.rotation.x = Math.PI / 2; rimIn.scale.setScalar(U); rimIn.position.set(A.x, BY + 0.16 * U, A.z); pg.add(rimIn);
      var rimOut = new THREE.Mesh(new THREE.TorusGeometry(221.4, 0.14, 6, 128), glow); rimOut.rotation.x = Math.PI / 2; rimOut.scale.setScalar(U); rimOut.position.set(A.x, BY + 0.16 * U, A.z); pg.add(rimOut);
      // rail glow strips along the incline path so the car route reads on the face
      var rMid = RTOP.clone().add(RBOT).multiplyScalar(0.5), rLen = RTOP.distanceTo(RBOT);
      var rAng = Math.atan2(RTOP.y - RBOT.y, RTOP.x - RBOT.x);
      [-2.35, 2.35].forEach(function (zo) {
        var strip = new THREE.Mesh(new THREE.BoxGeometry(rLen, 0.12 * U, 0.12 * U), glow);
        strip.position.set(rMid.x + 0.35 * U, rMid.y, rMid.z + zo * U); strip.rotation.z = rAng; pg.add(strip);
      });
      // station platform edge glow strips + line-hook marker rings (west hall: platform |lz| < 24.6, top 1.3 m)
      var SXm = -(st.wallR + 2), STX0 = SXm - 112, STX1 = SXm - 6;
      [-24.3, 24.3].forEach(function (lz2) {
        var es = new THREE.Mesh(new THREE.BoxGeometry((STX1 - STX0 - 4) * U, 0.16 * U, 0.45 * U), glow);
        es.position.copy(P((STX0 + STX1) / 2, lz2, 1.36)); pg.add(es);
      });
      [['hook_line_colosseum', 'COLOSSEUM LINE', 0xffc35a], ['hook_line_undersea', 'UNDERSEA LINE', 0x22e6ff]].forEach(function (ln) {
        var H = hookWorld(ln[0]); if (!H) return;
        var hr = new THREE.Mesh(new THREE.TorusGeometry(2.6 * U, 0.1 * U, 6, 40), glow); hr.rotation.x = Math.PI / 2; hr.position.set(H.x, H.y + 0.15 * U, H.z); pg.add(hr);
        var hi = new THREE.Mesh(new THREE.TorusGeometry(1.9 * U, 0.06 * U, 6, 40), emerald); hi.rotation.x = Math.PI / 2; hi.position.copy(hr.position); pg.add(hi);
        // in-world line sign over the boarding ring, train colour, facing the platform approach (east)
        var ls = makeTextSign(ln[1], 13 * U, 2.2 * U, ln[2]);
        ls.position.set(H.x, H.y + 5.4 * U, H.z); ls.rotation.y = Math.PI / 2; pg.add(ls);
      });
      var stLight = new THREE.PointLight(0xffd27a, 1.6, 170 * U, 1.4); stLight.position.copy(P((STX0 + STX1) / 2, 0, 14)); pg.add(stLight);
      // PLATFORM-ABOVE-MARKETPLACE POLISH (2026-11-28): capstone top-platform inlay + arrival/station floor strips.
      // Visual only; car dock, hooks, lift stops and train connection untouched.
      var capRing = new THREE.Mesh(new THREE.TorusGeometry(6.0 * U, 0.14 * U, 6, 64), goldTrim); capRing.rotation.x = Math.PI / 2; capRing.position.copy(P(0, 0, 288.22)); capRing.name = 'bazaar-platform-capstone-ring'; pg.add(capRing);
      var capIn = new THREE.Mesh(new THREE.TorusGeometry(4.1 * U, 0.08 * U, 6, 48), glow); capIn.rotation.x = Math.PI / 2; capIn.position.copy(P(0, 0, 288.22)); capIn.name = 'bazaar-platform-capstone-inlay'; pg.add(capIn);
      [[6.6, 6.6], [6.6, -6.6], [-6.6, 6.6], [-6.6, -6.6]].forEach(function (s) { box(s[0], s[1], 288.55, 0.45, 0.9, 0.45, false); });
      var trim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), goldTrim, boxes.length);
      trim.name = 'pyramid-polish-trim'; trim.frustumCulled = false;
      var m4 = new THREE.Matrix4();
      boxes.forEach(function (bx, bi) { m4.compose(bx[0], bx[1], bx[2]); trim.setMatrixAt(bi, m4); });
      trim.instanceMatrix.needsUpdate = true; pg.add(trim);
      [-7, 0, 7].forEach(function (lz3) {
        var fs = new THREE.Mesh(new THREE.BoxGeometry(22 * U, 0.1 * U, 0.4 * U), glow);
        fs.position.copy(P(rx0 + 10, lz3, 1.08)); fs.name = 'bazaar-platform-arrival-strip'; pg.add(fs);
      });
      var stStrip = new THREE.Mesh(new THREE.BoxGeometry((STX1 - STX0 - 8) * U, 0.1 * U, 0.5 * U), emerald);
      stStrip.position.copy(P((STX0 + STX1) / 2, 0, 1.38)); stStrip.name = 'bazaar-platform-station-strip'; pg.add(stStrip);
      var capLight = new THREE.PointLight(0xffd27a, 1.5, 90 * U, 1.4); capLight.position.copy(P(0, 0, 296)); capLight.name = 'bazaar-platform-capstone-light'; pg.add(capLight);
    }
    var stallCard = null;
    function closeStallCard() { if (stallCard) stallCard.remove(); stallCard = null; }
    function openStallCard(sx) {
      closeStallCard(); stallCard = document.createElement('div'); stallCard.id = 'bzStallCard';
      stallCard.style.cssText = 'position:fixed;right:24px;top:50%;transform:translateY(-50%);z-index:9600;background:rgba(8,14,14,.94);border:1px solid #1de9d0;border-radius:16px;padding:14px 16px;font:600 13px system-ui;color:#eafffa;min-width:230px';
      stallCard.innerHTML = '<div style="font-size:11px;letter-spacing:.22em;opacity:.65">MARKET STALL</div><div style="font-size:18px;margin:6px 0">' + sx.name + '</div><div style="opacity:.8">Goods are display-only in this local build.</div><div style="opacity:.55;font-size:11px;margin-top:8px">E / Esc · close</div>';
      document.body.appendChild(stallCard);
      setTimeout(function () { addEventListener('keydown', function escStall(e) { if (e.code === 'Escape') { closeStallCard(); removeEventListener('keydown', escStall, true); } }, true); }, 0);
    }
    function hookWorld(name) { var h = st.hooks[name]; if (!h) return null; var v = new THREE.Vector3(); h.getWorldPosition(v); return v; }
    var stars = null;
    var ready = new Promise(function (res) {
      var _bzLoader = new o.GLTFLoader();
      // 2026-11-28 compression lane: kit is meshopt-compressed; decode via o.meshopt or a self-loaded decoder.
      if (o.meshopt) _bzLoader.setMeshoptDecoder(o.meshopt);
      else { var _mp = Promise.resolve().then(function () { return import('three/addons/libs/meshopt_decoder.module.js'); }).then(function (m) { return m.MeshoptDecoder; }).catch(function () { return null; }).then(function (d) { if (d && _bzLoader.setMeshoptDecoder) _bzLoader.setMeshoptDecoder(d); }); var _ol = _bzLoader.load.bind(_bzLoader); _bzLoader.load = function (u, ok, pr, er) { _mp.then(function () { _ol(u, ok, pr, er); }); }; }
      _bzLoader.load(FILE, function (g) {
        var s = g.scene; s.scale.setScalar(U); s.position.set(A.x, BY, A.z); group.add(s);
        var hemi = new THREE.HemisphereLight(0xffe0a8, 0x2a1a10, 1.6); hemi.position.set(A.x, BY + 150 * U, A.z); group.add(hemi);   // warm cavern light
        var key = new THREE.PointLight(0xffd27a, 3, 900 * U, 1.2); key.position.set(A.x, BY + 160 * U, A.z); group.add(key);
        s.traverse(function (n) {
          if (/^hook_/.test(n.name)) st.hooks[n.name.replace(/\.\d+$/, '')] = n;
          if (n.userData && n.userData.wall_r) st.wallR = n.userData.wall_r;
          if (n.isMesh) { n.material.side = THREE.DoubleSide; var mn = (n.material && n.material.name) || ''; if (/^em_/.test(mn)) n.material.toneMapped = false;
            // pyramid polish (2026-11-28): kit stone reads less plastic; emissive niches/neon stop blowing out to pale slabs
            if (mn === 'shaddai_body') { n.material.roughness = 0.55; n.material.metalness = 0.15; }
            else if (mn === 'em_bazaar') n.material.emissiveIntensity = 0.75;
            else if (mn === 'em_neon_pink' || mn === 'em_neon_violet') n.material.emissiveIntensity = 0.8;
            else if (mn === 'em_neon_cyan' || mn === 'em_grate_light') n.material.emissiveIntensity = 0.85;
            if (mn === 'bazaar_water') { n.material = new THREE.MeshStandardMaterial({ color: 0x1a6fd0, metalness: 0.2, roughness: 0.15, transparent: true, opacity: 0.85 }); st.water = n.material; } }
        });
        buildMarketDressing();
        buildPyramidPolish();
        // daylight from the street falling through the gap + oculi down the funnel
        stars = new THREE.Mesh(new THREE.CylinderGeometry(18 * U, 75 * U, 110 * U, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1d0, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
        stars.position.set(A.x, BY + 230 * U, A.z); group.add(stars);
        group.updateMatrixWorld(true);
        // arrival marker (2026-11-28): a lit ring + warm light on the cavern arrival platform so the return boarding spot reads in the dark
        var _L = hookWorld('hook_lift');
        if (_L) {
          var aRing = new THREE.Mesh(new THREE.TorusGeometry(3.2 * U, 0.12 * U, 6, 48), glow); aRing.rotation.x = Math.PI / 2; aRing.position.set(_L.x, _L.y + 0.15 * U, _L.z); group.add(aRing);
          var aIn = new THREE.Mesh(new THREE.TorusGeometry(2.3 * U, 0.07 * U, 6, 48), emerald); aIn.rotation.x = Math.PI / 2; aIn.position.copy(aRing.position); group.add(aIn);
          var aLight = new THREE.PointLight(0xffd27a, 2.2, 90 * U, 1.4); aLight.position.set(_L.x, _L.y + 5 * U, _L.z); group.add(aLight);
        }
        res(true);
      }, null, function (e) { console.warn('[marketplace]', e && e.message); res(false); });
    });

    var fade = null;
    function fadeTo(on, ms) { if (!fade) { fade = document.createElement('div'); fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:9400;transition:opacity .6s'; document.body.appendChild(fade); }
      fade.style.transition = 'opacity ' + (ms || 600) + 'ms'; fade.style.opacity = on ? 1 : 0; }
    function arrive(to) { st.inside = !!to.inside; group.visible = st.inside || group.visible; if (o.setPlayer) o.setPlayer(to.x, to.y, to.z, to.yaw || 0); surface(!st.inside, to); }
    function ride(to, label) {   // fade ride (Sky Nexus, station lines, the pit door)
      if (st.busy || !to) return; st.busy = true; if (root.__toast) root.__toast(label);
      fadeTo(true, 700);
      setTimeout(function () { arrive(to); setTimeout(function () { fadeTo(false, 900); st.busy = false; }, 500); }, 800);
    }
    // while underground the surface city is not drawn (288 m of rock away): top-level scene children are hidden and restored on the way up.
    var hidden = [];
    function surface(show, at) {
      if (show) { hidden.forEach(function (c) { c.visible = true; }); hidden = []; return; }
      o.scene.children.forEach(function (c) {
        if (c === group || c === car || c.isLight || c.isCamera || !c.visible) return;
        var w = c.position; if (Math.hypot(w.x - at.x, w.y - at.y, w.z - at.z) < 80 * U) return;
        c.visible = false; hidden.push(c);
      });
    }

    // ── THE CINEMATIC INCLINE RIDE (camera driven through a renderer.render wrap, like world-colosseum-intro.js) ──
    var cine = { on: false, t0: 0, down: true, ov: null, hooked: false, done: null, hidSurface: false };
    function ease(k) { return k * k * (3 - 2 * k); }   // smoothstep: the car leaves the capstone promptly (cubic sat at the top for seconds)
    var _c = new THREE.Vector3(), _l = new THREE.Vector3(), _ka = new THREE.Vector3(), _kb = new THREE.Vector3();
    // CAMERA KEYS in cavern metres (Blender x east, y north, z up), checked against the v02 geometry: street level for the dive into the
    // gap; then a CUT to just under the 75 m ceiling opening (the sight line to the car passes through it at r ~65 m, the pyramid face
    // at that height is 66 m out); a wide pull-out kept under the ceiling and inside the terraces (r < 285 m); settle on the arrival deck.
    var CAM_KEYS = [[0.00, -9, -11, 297], [0.15, -4, -15, 293], [0.15, 80, -30, 140], [0.40, 92, -44, 132], [0.80, 238, -150, 80], [1.00, 176, -36, 12]];
    function camAt(s) {
      for (var i = 0; i < CAM_KEYS.length - 1; i++) { var a = CAM_KEYS[i], b = CAM_KEYS[i + 1]; if (s <= b[0] || i === CAM_KEYS.length - 2) {
        var t = b[0] > a[0] ? Math.max(0, Math.min(1, (s - a[0]) / (b[0] - a[0]))) : 1; t = t * t * (3 - 2 * t);
        _ka.set(a[1], a[2], a[3]); _kb.set(b[1], b[2], b[3]); _ka.lerp(_kb, t); return W(_ka.x, _ka.y, _ka.z); } }
      return W(0, 0, DEPTH_M + 8);
    }
    function hookRender() {
      var D = root.__w3dDebug; if (cine.hooked || !D || !D.renderer) return; cine.hooked = true;
      var r0 = D.renderer.render.bind(D.renderer);
      D.renderer.render = function (sc, cam) {
        if (tr.on) trainFrame(cam);
        if (cine.on) {
          var k = cine.holdK != null ? cine.holdK : Math.min(1, (performance.now() - cine.t0) / 1000 / RIDE_S), u = ease(k), pos = cine.down ? u : 1 - u, s = cine.down ? k : 1 - k;
          placeCar(pos);
          if (cine.down && !cine.hidSurface && s > 0.15) { cine.hidSurface = true; group.visible = true; surface(false, car.position); }   // below the street: the city is not drawn
          if (!cine.down && !cine.hidSurface && s < 0.15) { cine.hidSurface = true; surface(true); }                                         // back above the street
          _c.copy(camAt(s)); _l.set(car.position.x, car.position.y + 2 * U, car.position.z);
          cam.position.copy(_c); cam.lookAt(_l); cam.updateMatrixWorld(true);
          if (k >= 1) endRide();
        }
        r0(sc, cam);
      };
    }
    function rideOverlay(title, sub) {
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:9500;pointer-events:auto;cursor:pointer;font-family:"Chakra Petch",system-ui,sans-serif';
      ov.innerHTML = '<div style="position:absolute;left:0;right:0;top:0;height:10vh;background:#000;transform:translateY(-100%);transition:transform .5s"></div>' +
        '<div style="position:absolute;left:0;right:0;bottom:0;height:10vh;background:#000;transform:translateY(100%);transition:transform .5s"></div>' +
        '<div style="position:absolute;left:0;right:0;bottom:14vh;text-align:center;opacity:0;transition:opacity 1s 1s">' +
        '<div style="font:700 clamp(22px,4vw,52px)/1 \'Chakra Petch\',system-ui;letter-spacing:.3em;color:#f5d27a;text-shadow:0 0 24px rgba(232,196,92,.6)">' + title + '</div>' +
        '<div style="margin-top:10px;font:600 clamp(11px,1.3vw,16px) system-ui;letter-spacing:.38em;color:#e8f6ff;opacity:.85">' + sub + '</div></div>' +
        '<div style="position:absolute;right:20px;bottom:calc(10vh + 12px);font:600 13px system-ui;color:#eaf6ff;background:rgba(0,0,0,.55);padding:6px 12px;border-radius:999px;border:1px solid rgba(255,210,122,.35)">E / Esc / click · skip</div>';
      document.body.appendChild(ov);
      requestAnimationFrame(function () { ov.children[0].style.transform = 'none'; ov.children[1].style.transform = 'none'; ov.children[2].style.opacity = 1; });
      ov.addEventListener('click', endRide); return ov;
    }
    function skipKey(e) { if (cine.on && (e.code === 'KeyE' || e.code === 'Escape')) { e.stopImmediatePropagation(); e.preventDefault(); endRide(); } }
    function inclineRide(down) {
      if (st.busy) return; var D = root.__w3dDebug;
      if (!D || !D.renderer || /[?&]bazaarcine=0/.test(location.search || '')) {   // no render hook -> plain fade ride
        var L0 = hookWorld('hook_lift'); return ride(down ? (L0 ? { x: L0.x, y: L0.y, z: L0.z, inside: true } : { x: RBOT.x + 10 * U, y: BY, z: RBOT.z, inside: true }) : { x: TOP_STEP.x, y: gy, z: TOP_STEP.z, inside: false }, down ? 'Descending to the Underground Marketplace' : 'Rising to the capstone');
      }
      st.busy = true; hookRender(); cine.down = down; cine.hidSurface = false; cine.holdK = null; cine.on = true; cine.t0 = performance.now();
      beacon.scale.setScalar(1); halo.material.opacity = 0.18;
      placeCar(down ? 0 : 1);   // call: the empty car starts from the boarding end even if a prior ride left it at the other
      group.visible = true;   // the surface is hidden / restored inside the render hook as the camera crosses the street
      cine.ov = rideOverlay(down ? 'THE UNDERGROUND MARKETPLACE' : 'SHADDAI GRID', down ? 'DESCENDING THE PYRAMID' : 'RISING TO THE CAPSTONE');
      addEventListener('keydown', skipKey, true);
    }
    function endRide() {
      if (!cine.on) return; cine.on = false; removeEventListener('keydown', skipKey, true);
      placeCar(cine.down ? 1 : 0);
      beacon.scale.setScalar(1.35); halo.material.opacity = 0.32;
      setTimeout(function () { beacon.scale.setScalar(1); halo.material.opacity = 0.18; }, 1200);
      var L = hookWorld('hook_lift');
      if (cine.down) arrive(L ? { x: L.x, y: L.y, z: L.z, inside: true, yaw: -Math.PI / 2 } : { x: RBOT.x + 10 * U, y: BY, z: RBOT.z, inside: true });
      else { arrive({ x: TOP_STEP.x, y: gy, z: TOP_STEP.z, inside: false, yaw: Math.PI / 2 }); placeCar(0); }
      if (cine.ov) { var ov = cine.ov; cine.ov = null; ov.style.transition = 'opacity .45s'; ov.style.opacity = 0; setTimeout(function () { ov.remove(); }, 480); }
      st.busy = false;
      if (!cine.down) setTimeout(function () { placeCar(0); }, 50);
    }
    function near(p, v, m) { return v && Math.hypot(p.x - v.x, p.z - v.z) < (m || USE_M) * U; }

    // ── THE STATION TRAINS (owner 2026-11-05: "the underground tunnel train that connects to the marketplace"). A three-car train per line rides
    // its sunken track (hook_track_*): E at the platform edge -> it pulls in from the tunnel, the doors glow, it leaves into the bore with the
    // camera following, then you arrive at the line's far station (Colosseum door / Harbor). ~9 s; E / Esc / click skips. ?bazaartrain=0 = fade.
    var TRAIN_S = 9, tr = { on: false, t0: 0, line: null, to: null, ov: null, holdK: null }, trains = {};
    function makeTrain(col) {
      var g = new THREE.Group(); g.visible = false; g.scale.setScalar(U); group.add(g);
      var body = new THREE.MeshStandardMaterial({ color: 0xe9eef5, metalness: 0.6, roughness: 0.3 }), stripe = new THREE.MeshBasicMaterial({ color: col }), win = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.85 });
      for (var c = 0; c < 3; c++) {
        var car = new THREE.Group(); car.position.x = c * 17.0; g.add(car);
        var shell = new THREE.Mesh(new THREE.BoxGeometry(16.2, 3.6, 3.3), body); shell.position.y = 2.1; car.add(shell);
        var band = new THREE.Mesh(new THREE.BoxGeometry(16.25, 0.35, 3.35), stripe); band.position.y = 1.0; car.add(band);
        [-1, 1].forEach(function (s) { var w = new THREE.Mesh(new THREE.BoxGeometry(13.5, 1.1, 0.06), win); w.position.set(0, 2.7, s * 1.68); car.add(w); });
        if (c === 0 || c === 2) { var e = c === 0 ? -1 : 1;   // a cab at both ends: the marketplace is a terminus, the train leaves the way it came
          var nose = new THREE.Mesh(new THREE.SphereGeometry(1.65, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), body); nose.rotation.z = -e * Math.PI / 2; nose.scale.set(1, 0.9, 1); nose.position.set(e * 8.1, 2.1, 0); car.add(nose);
          var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff6d8 })); lamp.position.set(e * 9.5, 1.7, 0); car.add(lamp); }
      }
      return g;
    }
    function trackHook(line) { return hookWorld(line === 'colosseum' ? 'hook_track_colosseum' : 'hook_track_undersea'); }
    function trainPos(g, line, xm) { var T = trackHook(line); if (!T) return; g.position.set(A.x + xm * U, T.y, T.z); }   // xm = cavern-metres x of the nose
    var SXm = function () { return -(st.wallR + 2); };
    function trainFrame(cam) {
      var k = tr.holdK != null ? tr.holdK : Math.min(1, (performance.now() - tr.t0) / 1000 / TRAIN_S), g = trains[tr.line]; if (!g) return;
      var S0 = SXm(), stopX = S0 - 70, inX = S0 - 175, outX = S0 - 230, xm, T = trackHook(tr.line), side = tr.line === 'colosseum' ? -1 : 1;
      if (k < 0.38) { var a = k / 0.38; a = 1 - Math.pow(1 - a, 3); xm = inX + (stopX - inX) * a; }                        // pulls in, braking
      else if (k < 0.5) xm = stopX;                                                                                     // doors
      else { var b = (k - 0.5) / 0.5; b = b * b; xm = stopX + (outX - stopX) * b; }                                     // leaves into the bore
      trainPos(g, tr.line, xm);
      if (T) {
        if (k < 0.5) { _c.set(A.x + (S0 - 30) * U, T.y + 5.2 * U, T.z + side * 10 * U); _l.set(A.x + xm * U, T.y + 2 * U, T.z); }   // on the platform (10 m in from the track), watching it arrive
        else { _c.set(A.x + (xm + 26) * U, T.y + 6 * U, T.z + side * 7 * U); _l.set(A.x + (xm - 6) * U, T.y + 2 * U, T.z); }         // chase it into the tunnel
        cam.position.copy(_c); cam.lookAt(_l); cam.updateMatrixWorld(true);
      }
      if (k > 0.9 && tr.ov && !tr.faded) { tr.faded = true; fadeTo(true, 500); }
      if (k >= 1) endTrain();
    }
    function trainSkip(e) { if (tr.on && (e.code === 'KeyE' || e.code === 'Escape')) { e.stopImmediatePropagation(); e.preventDefault(); endTrain(); } }
    function trainRide(line, to, label) {
      if (st.busy) return; var D = root.__w3dDebug;
      if (!D || !D.renderer || !trackHook(line) || /[?&]bazaartrain=0/.test(location.search || '')) return ride(to, label);
      if (!trains[line]) trains[line] = makeTrain(line === 'colosseum' ? 0xffc35a : 0x22e6ff);
      st.busy = true; hookRender(); tr.line = line; tr.to = to; tr.faded = false; tr.holdK = null; trains[line].visible = true; tr.on = true; tr.t0 = performance.now();
      tr.ov = rideOverlay(line === 'colosseum' ? 'COLOSSEUM LINE' : 'UNDERSEA LINE', line === 'colosseum' ? 'NEXT STOP · THE COLOSSEUM' : 'THROUGH THE REEF TUBE · REEF CITY');
      tr.ov.removeEventListener('click', endRide); tr.ov.addEventListener('click', endTrain);
      addEventListener('keydown', trainSkip, true);
    }
    function endTrain() {
      if (!tr.on) return; tr.on = false; removeEventListener('keydown', trainSkip, true);
      if (trains[tr.line]) trains[tr.line].visible = false;
      if (tr.ov) { var ov = tr.ov; tr.ov = null; ov.style.transition = 'opacity .45s'; ov.style.opacity = 0; setTimeout(function () { ov.remove(); }, 480); }
      fadeTo(true, 300); var to = tr.to;
      setTimeout(function () { arrive(to); setTimeout(function () { fadeTo(false, 800); st.busy = false; }, 400); }, 350);
    }

    // THE LIFT STOPS: the capstone car (Grid), the arrival platform (Marketplace) and the Sky Nexus pad (the top platform over the circle).
    var DECK_Y = 200, DECK_PAD = { x: A.x + 60, z: A.z };                                              // world-elevators.js PLAZA_Y (units)
    var deckPad = new THREE.Group(); deckPad.name = 'bazaar-sky-pad';
    var dDisc = new THREE.Mesh(new THREE.CylinderGeometry(10, 11, 0.8, 48), gold); dDisc.position.y = 0.4; deckPad.add(dDisc);
    var dRing = new THREE.Mesh(new THREE.TorusGeometry(10.6, 0.25, 8, 64), glow); dRing.rotation.x = Math.PI / 2; dRing.position.y = 0.85; deckPad.add(dRing);
    deckPad.position.set(DECK_PAD.x, DECK_Y - 0.8 * U * 0.7, DECK_PAD.z); deckPad.scale.setScalar(U * 0.7); o.scene.add(deckPad);   // disc top (local 0.8 × scale) flush with the Sky Nexus deck floor (PLAZA_Y) — was 2.18 proud, burying arriving feet
    function stops() {
      return [{ id: 'bazaar', label: 'Underground Marketplace (incline)', go: function () { inclineRide(true); } },
        { id: 'grid', label: 'SHADDAI Grid (the capstone)', go: function () { if (st.inside) inclineRide(false); else ride({ x: TOP_STEP.x, y: gy, z: TOP_STEP.z, inside: false }, 'The Grid — the capstone'); } },
        { id: 'sky', label: 'Sky Nexus (top platform)', go: function () { ride({ x: DECK_PAD.x + 10, y: DECK_Y + 0.6, z: DECK_PAD.z, inside: false }, 'Rising to the Sky Nexus'); } }];
    }
    var picker = null;
    function closePicker() { if (picker) picker.remove(); picker = null; removeEventListener('keydown', escPick, true); }
    function openPicker(here) {
      closePicker(); picker = document.createElement('div');
      picker.style.cssText = 'position:fixed;right:24px;top:50%;transform:translateY(-50%);z-index:9600;background:rgba(10,8,4,.94);border:1px solid #8a6a28;border-radius:16px;padding:12px;display:flex;flex-direction:column;gap:7px;font:600 14px system-ui;color:#fff3d6;box-shadow:0 10px 40px rgba(0,0,0,.55)';
      var t = document.createElement('div'); t.textContent = 'GRID LIFT — CHOOSE A STOP'; t.style.cssText = 'text-align:center;opacity:.8;font-size:12px;letter-spacing:.22em'; picker.appendChild(t);
      stops().forEach(function (sx) {
        var b = document.createElement('button'); b.textContent = sx.label + (sx.id === here ? '  (you are here)' : '');
        b.style.cssText = 'min-width:260px;padding:11px 14px;border-radius:10px;border:1px solid ' + (sx.id === here ? '#ffc35a' : '#3a2e14') + ';background:#14100a;color:#fff;cursor:pointer;font:inherit;text-align:left';
        b.disabled = sx.id === here; b.onclick = function () { closePicker(); sx.go(); }; picker.appendChild(b);
      });
      var hint = document.createElement('div'); hint.textContent = 'Esc to close · E toggles'; hint.style.cssText = 'text-align:center;opacity:.6;font-size:11px'; picker.appendChild(hint);
      document.body.appendChild(picker); setTimeout(function () { addEventListener('keydown', escPick, true); var f = picker && picker.querySelector('button:not([disabled])'); if (f) f.focus(); }, 0);
    }
    function escPick(e) { if (e.code === 'Escape') { closePicker(); removeEventListener('keydown', escPick, true); } }
    // boarding zone = the capstone top step by the rail head, NOT the car's current spot: if the car was left at the
    // cavern floor, E here still opens the lift picker and the ride calls the empty car back to this end first.
    function atCarTop(p) { return Math.hypot(p.x - TOP_STEP.x, p.z - TOP_STEP.z) < 9 * U && Math.abs(p.y - gy) < 6 * U; }
    function use() {
      var p = o.getPlayer && o.getPlayer(); if (!p || st.busy) return false;
      if (st.inside) { var PD = hookWorld('hook_pitdoor'); if (!st.inPit && near(p, PD, 4)) { var S2 = hookWorld('hook_pitspawn'); if (S2) { st.inPit = true; ride({ x: S2.x, y: S2.y, z: S2.z, inside: true }, 'The door slides open... welcome to the Pit'); } return true; }
        if (st.inPit && PD && Math.hypot(p.x - PD.x, p.z - (PD.z - 8 * U)) < 6 * U) { st.inPit = false; ride({ x: PD.x, y: PD.y, z: PD.z - 2 * U, inside: true }, 'Back out into the Marketplace'); return true; } }
      if (o.isInside && o.isInside()) return false;
      if (picker) { closePicker(); return true; }
      if (!st.inside && atCarTop(p)) { openPicker('grid'); return true; }
      if (!st.inside && Math.hypot(p.x - DECK_PAD.x, p.z - DECK_PAD.z) < 8 * U && Math.abs(p.y - DECK_Y) < 6 * U) { openPicker('sky'); return true; }
      if (!st.inside) return false;
      var L2 = hookWorld('hook_lift'); if (near(p, L2, 14)) { openPicker('bazaar'); return true; }
      if (stallCard) { closeStallCard(); return true; }
      for (var si = 0; si < STALLS.length; si++) { var sx2 = STALLS[si]; if (Math.hypot(p.x - (A.x + sx2.x * U), p.z - (A.z + sx2.z * U)) < 8 * U) { openStallCard(sx2); return true; } }
      var C = hookWorld('hook_line_colosseum'), CW = root.COLOSSEUM_WORLD;
      if (near(p, C, 12) && CW) { var dx = CW.door[0] + CW.front[0] * 30 * U, dz = CW.door[1] + CW.front[1] * 30 * U; trainRide('colosseum', { x: dx, y: o.heightAt ? o.heightAt(dx, dz) : 0, z: dz, inside: false }, 'Colosseum Line — next stop: the Colosseum'); return true; }
      var Wl = hookWorld('hook_line_undersea');
      if (near(p, Wl, 12)) {
        // 2026-11-28 (owner): the Marketplace train goes to the REEF — ride the reef tube to Reef City
        // (root.__reefAnchor, the same arrival the tunnel-line cutscene uses). The Harbor Line
        // Station stays as the fallback only if the reef anchor is unavailable.
        var RA = root.__reefAnchor;
        if (RA && isFinite(RA.x) && isFinite(RA.z)) { trainRide('undersea', { x: RA.x, y: o.heightAt ? o.heightAt(RA.x, RA.z) : 0, z: RA.z, inside: false }, 'Undersea Line — through the reef tube to Reef City'); return true; }
        var T = (root.__worldTransitApi && root.__worldTransitApi.stations || []).filter(function (s) { return s.realm === 'ocean' && s.group; })[0];
        if (T) { var tp = T.group.position; trainRide('undersea', { x: tp.x + 12 * U, y: o.heightAt ? o.heightAt(tp.x + 12 * U, tp.z) : tp.y, z: tp.z, inside: false }, 'Undersea Line — through the reef tube to the Harbor'); return true; }
      }
      return false;
    }
    addEventListener('keydown', function (e) { if (e.code !== 'KeyE' || e.repeat || cine.on) return; if (use()) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    // floor + solids inside the cavern (metres in cavern space)
    (root.__groundHooks = root.__groundHooks || []).push(function (p) {
      if (!st.inside) return null;
      var lx = (p.x - A.x) / U, lz = (p.z - A.z) / U, r = Math.hypot(lx, lz), wr = st.wallR - 3;
      var stx = lx < -wr + 2 && Math.abs(lz) < 40 && lx > -wr - 122;                                  // station hall (west, beyond the wall)
      if (!stx && r > wr) { lx *= wr / r; lz *= wr / r; }
      // v02 station: the island platform (|y| < 24.6 between x ST_X0..ST_X1, 1.3 m) and its stairs (8 m, |y| < 12) down to the cavern;
      // the two track trenches either side are off limits (trains only)
      var SXm = -(st.wallR + 2), STX0 = SXm - 112, STX1 = SXm - 6, onStairs = false, stairH = 0;
      if (stx || (lx < STX1 + 8 && lx > STX0 - 2 && Math.abs(lz) < 42)) {
        if (lx >= STX1 && lx < STX1 + 8 && Math.abs(lz) < 12) { onStairs = true; stairH = 1.3 * (1 - (lx - STX1) / 8); }
        else if (lx < STX1) { lz = Math.max(-24, Math.min(24, lz)); lx = Math.max(STX0 + 1, lx); stx = true; }
      }
      if (st.inPit) {   // inside the pyramid: the fight hall (|x| < 47, z 18..102 game = Blender y -102..-18) + the corridor to the door
        var inHall = Math.abs(lx) < 47 && lz > 15 && lz < 105, inCor = Math.abs(lx) < 3.6 && lz >= 105 && lz < 130;
        if (!inHall && !inCor) { lx = Math.max(-46, Math.min(46, lx)); lz = Math.max(16, Math.min(129, lz)); if (lz >= 105) lx = Math.max(-3.5, Math.min(3.5, lx)); }
        p.x = A.x + lx * U; p.z = A.z + lz * U; return BY + 0.06 * U;
      }
      var PB = 132; if (Math.abs(lx) < PB && Math.abs(lz) < PB) { if (Math.abs(lx) > Math.abs(lz)) lx = lx < 0 ? -PB : PB; else lz = lz < 0 ? -PB : PB; }   // pyramid base is solid (K32: base 260 m)
      for (var sj = 0; sj < STALLS.length; sj++) { var sd = STALLS[sj], sdx = lx - sd.x, sdz = lz - sd.z, sd2 = sdx * sdx + sdz * sdz; if (sd2 < 19.4) { var sdd = Math.sqrt(sd2) || 0.001; lx = sd.x + sdx / sdd * 4.4; lz = sd.z + sdz / sdd * 4.4; } }   // market stalls are solid (walk the aisles)
      var rr = Math.hypot(lx, lz), ang = Math.atan2(lz, lx), onBridge = false;
      for (var k = 0; k < 4; k++) { var d = Math.abs(Math.atan2(Math.sin(ang - (k * Math.PI / 2 + Math.PI / 4)), Math.cos(ang - (k * Math.PI / 2 + Math.PI / 4)))); if (d * rr < 7) onBridge = true; }
      if (!onBridge && rr > 191 && rr < 221) { var to = rr < 206 ? 191 : 221; lx *= to / rr; lz *= to / rr; }   // canal (192-220 m): walk the bridges
      p.x = A.x + lx * U; p.z = A.z + lz * U;
      var onArrival = lx > railX(0) - 2 && lx < railX(0) + 22 && Math.abs(lz) < 14;                        // v02 arrival platform (1 m tall)
      return BY + (onBridge && rr > 190 && rr < 222 ? 2.0 * U * Math.sin(Math.PI * (rr - 190) / 32) : 0) + (onStairs ? stairH * U : (stx ? 1.3 * U : 0)) + (onArrival ? 1.0 * U : 0);
    });
    (root.__groundAtHooks = root.__groundAtHooks || []).push(function (x, z) { return st.inside ? BY : null; });   // controller floor in the cavern
    (root.__groundHooks = root.__groundHooks || []).push(function (p) {   // surface: the gap is railed; the four diagonal bridges lead onto the capstone
      if (st.inside || cine.on) return null; var dx = (p.x - A.x) / U, dz = (p.z - A.z) / U, r = Math.hypot(dx, dz);
      if (r > GAP_M + 1.2 || Math.abs(p.y - gy) > 30 * U) return null;
      var onTop = Math.abs(dx) < TOP_HALF_M - 0.4 && Math.abs(dz) < TOP_HALF_M - 0.4, ang = Math.atan2(-dz, dx), onBr = false;
      for (var k = 0; k < 4; k++) { var dA = Math.atan2(Math.sin(ang - (k * Math.PI / 2 + Math.PI / 4)), Math.cos(ang - (k * Math.PI / 2 + Math.PI / 4))); if (Math.abs(dA) * Math.max(r, 1) < BRIDGE_W_M / 2 - 0.3 && Math.abs(dA) < 0.6) onBr = true; }
      if (onTop || onBr) return null;
      var R = GAP_M + 1.2, s = r < 1e-3 ? 1 : r;
      if (r > TOP_HALF_M * 1.2) { p.x = A.x + dx / s * R * U; p.z = A.z + dz / s * R * U; }                // in the gap ring: back behind the rail
      else { p.x = A.x + Math.max(-TOP_HALF_M + 0.5, Math.min(TOP_HALF_M - 0.5, dx)) * U; p.z = A.z + Math.max(-TOP_HALF_M + 0.5, Math.min(TOP_HALF_M - 0.5, dz)) * U; }   // a corner sliver: onto the top
      return null;
    });
    var nearT = 0, scanT = -1e9, scansAfter = 0, t0Scan = null;
    function tick(t) {
      if (t - nearT > 0.5) {
        nearT = t; if (!holeSet) cutHole();
        // the plaza is built in slices AFTER spawn (can be minutes on slow machines): scan every 4 s until the marketplace exists, then
        // a few more passes for late pieces; give up after 15 min. Each pass only looks at meshes it has not seen (userData.__bzSeen).
        if (t0Scan == null) t0Scan = t;
        if (scansAfter < 4 && t - t0Scan < 900 && t - scanT > 4) { scanT = t; var had = monumentDone; hideMonument(); patchGround(); if (had || monumentDone) scansAfter++; }
        var pp = o.getPlayer && o.getPlayer(); var near_ = pp && Math.hypot(pp.x - A.x, pp.z - A.z) < 900 * U;
        if (!cine.on) group.visible = st.inside || !!near_;
      }
      if (st.inside && st.water) st.water.opacity = 0.8 + 0.05 * Math.sin(t * 1.3);
      var pulse = 0.6 + 0.08 * Math.sin(t * 2); glow.color.setHSL(0.11, 1, pulse); dRing.material.color.setHSL(0.11, 1, pulse);
    }
    return ready.then(function (ok) {
      var api = { group: group, surface: surf, car: car, tick: tick, use: use, ride: inclineRide, isInside: function () { return st.inside; },
        _train: function (line) { var p = o.getPlayer && o.getPlayer(); trainRide(line || 'colosseum', { x: p ? p.x : A.x, y: p ? p.y : gy, z: p ? p.z : A.z, inside: st.inside }, 'test'); },   // debug / probes
        _trainSeek: function (k) { if (tr.on) { tr.holdK = k >= 1 ? null : k; if (k >= 1) tr.t0 = performance.now() - TRAIN_S * 1000; } },
        _cineSeek: function (k) { if (cine.on) { cine.holdK = k; if (k >= 1) cine.holdK = null, cine.t0 = performance.now() - RIDE_S * 1000; } },   // debug / probes: freeze the ride at fraction k (>= 1 ends it)
        stalls: function () { return STALLS.map(function (sx) { return { name: sx.name, x: A.x + sx.x * U, y: BY, z: A.z + sx.z * U }; }); },
        stats: function () { return { loaded: ok, stalls: STALLS.length, market: !!st.market, hooks: Object.keys(st.hooks), inside: st.inside, depthM: DEPTH_M, holes: HOLES.length, groundPatched: patched, monumentHidden: monumentDone }; } };
      root.__bazaar = api; return api;
    });
  }
  root.WorldUndergroundBazaar = { build: build };
})(typeof window !== 'undefined' ? window : this);
