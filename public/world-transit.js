/* world-transit.js — the Ringed Realm maglev (owner atlas + transit refs, 2026-09-25).
 *
 * The golden ring on the atlas is a real elevated MAGLEV LINE: a double-track viaduct on pylons around
 * WORLD_LAYOUT.transit.radius, one station per atlas station (+ Central Station on the city edge, linked by a
 * spoke), and two 5-car trains looping the ring. At a station press E → pick a destination → ride there.
 * Real sizes (1 m = 7/1.8 u): deck 10 m wide ~9 m up, pylons every ~18 m, cars 20 m, stations 40 m.
 * Refs: fal-assets/refs/transit/*.jpg (white capsule maglevs, glass tubes, viaducts over snow + city).
 *
 * Parse time: pushes every pylon into WORLD_LAYOUT.realmColliders (solid) — load right after world-layout.js.
 * Spokes: every station links to an inner-ring HUB on The Grid's edge (E at a hub also opens the ride menu).
 * Build:  window.buildWorldTransit({ THREE, scene, layout, heightAt }) → { update(t, dt), stations, near(x,z), addStation(st), … }
 * Ride:   with the v2 trainset (world-train-v2.js) the ride is WALKABLE — board through a door, walk the cars, E to sit,
 *         step out at arrival. Host API: aboard(), walk(dt, inp, camYaw), aboardYawDelta(), seatYaw(). Spec: docs/TRAIN-RIDE.md.
 */
(function () {
  var L = window.WORLD_LAYOUT; if (!L || !L.transit) return;
  var PM = 7 / 1.8, R = L.transit.radius, PYLON_EVERY = 18 * PM;
  var N_PYL = Math.round((2 * Math.PI * R) / PYLON_EVERY);
  // realm roads (same bearings as world-trails / world-nature): no pylon may stand on one (12u each side)
  var ROAD_A = (L.biomes || []).filter(function (b) { return b.id !== 'grid'; }).map(function (b) { return Math.atan2(b.center[1], b.center[0]); });
  var _co = L.landmark && L.landmark('colosseum'); if (_co) ROAD_A.push(Math.atan2(_co.pos[1], _co.pos[0]));
  function onRoad(x, z) { return ROAD_A.some(function (a) { return x * Math.cos(a) + z * Math.sin(a) > 0 && Math.abs(-x * Math.sin(a) + z * Math.cos(a)) < 20; }); }
  var pylons = [];
  for (var i = 0; i < N_PYL; i++) { var a = i / N_PYL * Math.PI * 2, px = Math.cos(a) * R, pz = Math.sin(a) * R; if (!onRoad(px, pz)) pylons.push([px, pz, a]); }
  // SPOKES (atlas): every station is linked to The Grid by a straight elevated line. Ring stations start at an
  // inner-ring HUB on the city edge; Central Station's own spoke starts at the station. Straddle bents (twin
  // pylons ±7 m either side of the deck) keep the realm road under each spoke clear.
  var central = (L.stations || []).find(function (s) { return s.id === 'central'; });
  var HUB_R = ((L.city && L.city.radius) || 650) + 12 * PM, LAT = 7 * PM;
  var spokes = (L.stations || []).map(function (s) {
    var a = Math.atan2(s.pos[1], s.pos[0]), r0 = s.id === 'central' ? Math.hypot(s.pos[0], s.pos[1]) : HUB_R;
    return { id: s.id, st: s, a: a, r0: r0 };
  }).filter(function (sp) { return R - sp.r0 > PYLON_EVERY; });
  var spoke = [];   // bent pylons
  spokes.forEach(function (sp) {
    var ca = Math.cos(sp.a), sa = Math.sin(sp.a);
    for (var r = sp.r0 + PYLON_EVERY; r < R - PYLON_EVERY * 0.5; r += PYLON_EVERY)
      [-LAT, LAT].forEach(function (l) { spoke.push([ca * r - sa * l, sa * r + ca * l, sp.a]); });
  });
  pylons.concat(spoke).forEach(function (p) { L.realmColliders.push({ x: Math.round(p[0]), z: Math.round(p[1]), r: Math.round(1.6 * PM), label: 'maglev-pylon' }); });

  window.buildWorldTransit = function (opts) {
    var THREE = opts.THREE, scene = opts.scene, heightAt = opts.heightAt || function () { return 0; };
    var group = new THREE.Group(); group.name = 'world-transit'; scene.add(group);
    // deck rides a constant height ~9 m above the highest ground under the ring (smooth, level line)
    var gMax = 0; pylons.forEach(function (p) { gMax = Math.max(gMax, heightAt(p[0], p[1])); });
    var DECK_Y = gMax + 9 * PM, DECK_W = 10 * PM, DECK_T = 1.4 * PM;
    // Cheap glass by default: transmission > 0 makes three re-render opaque
    // geometry (~+800 counted calls, SIM 2026-12-08). ?glass=hq restores it.
    var GLASS_HQ = /[?&]glass=hq\b/.test(location.search);
    var M = {
      concrete: new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.55, metalness: 0.35 }),
      white: new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.22, metalness: 0.25 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.3, metalness: 0.8, emissive: 0x3a2a08, emissiveIntensity: 0.4 }),
      rail: new THREE.MeshStandardMaterial({ color: 0x5fe0ff, emissive: 0x5fe0ff, emissiveIntensity: 1.6, roughness: 0.2 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.08, metalness: 0, transmission: GLASS_HQ ? 0.6 : 0, transparent: true, opacity: 0.35, envMapIntensity: 1.2, side: THREE.DoubleSide }),
      window: new THREE.MeshStandardMaterial({ color: 0x0b1a26, emissive: 0x5fe0ff, emissiveIntensity: 0.9, roughness: 0.1 }),
    };
    // ── viaduct deck: an annulus band + parapet walls + gold edge lines ──
    function band(r0, r1, y0, y1, mat, seg) {   // vertical wall (r0==r1) or flat ring (y0==y1)
      var g = r0 === r1 ? new THREE.CylinderGeometry(r0, r0, y1 - y0, seg || 256, 1, true) : new THREE.RingGeometry(r0, r1, seg || 256, 1);
      var m = new THREE.Mesh(g, mat); if (r0 === r1) m.position.y = (y0 + y1) / 2; else { m.rotation.x = -Math.PI / 2; m.position.y = y0; }
      m.material.side = THREE.DoubleSide; m.receiveShadow = true; group.add(m); return m;
    }
    band(R - DECK_W / 2, R + DECK_W / 2, DECK_Y, DECK_Y, M.concrete);                       // deck top
    band(R - DECK_W / 2, R + DECK_W / 2, DECK_Y - DECK_T, DECK_Y - DECK_T, M.concrete);     // deck underside
    // LANE 10 (2026-12-01): the inner parapet ran unbroken along every station platform edge,
    // rising 1.1 m above the platform top between the platform and the train doors (train floor
    // sits ~0.75 m over the deck). The inner parapet + its gold trim now gap at each ring
    // station (platform half-length 20 m + 2 m margin); boarding crosses open deck edge.
    function bandGapped(r, y0, y1, mat) {
      var gaps = (L.stations || []).filter(function (s) { return s.id !== 'central'; }).map(function (s) {
        var a = Math.atan2(s.pos[1], s.pos[0]); if (a < 0) a += Math.PI * 2; return a;
      }).sort(function (x, y) { return x - y; });
      var half = 22 * PM / R, segs = [];
      if (!gaps.length) segs.push([0, Math.PI * 2]);
      else for (var gi = 0; gi < gaps.length; gi++) {
        var a0 = gaps[gi] + half, a1 = gaps[(gi + 1) % gaps.length] - half + (gi + 1 === gaps.length ? Math.PI * 2 : 0);
        if (a1 > a0) segs.push([a0, a1]);
      }
      segs.forEach(function (sg) {
        var len = sg[1] - sg[0], seg = Math.max(8, Math.round(256 * len / (Math.PI * 2)));
        var g = new THREE.CylinderGeometry(r, r, y1 - y0, seg, 1, true, Math.PI / 2 - sg[1], len);
        var m = new THREE.Mesh(g, mat); m.position.y = (y0 + y1) / 2; m.material.side = THREE.DoubleSide; m.receiveShadow = true; m.name = 'inner-parapet'; group.add(m);
      });
    }
    bandGapped(R - DECK_W / 2, DECK_Y - DECK_T, DECK_Y + 1.1 * PM, M.white);               // inner parapet (station gaps)
    band(R + DECK_W / 2, R + DECK_W / 2, DECK_Y - DECK_T, DECK_Y + 1.1 * PM, M.white);      // outer parapet
    bandGapped(R - DECK_W / 2 - 0.2, DECK_Y + 1.1 * PM - 0.5, DECK_Y + 1.1 * PM, M.gold);   // inner gold trim (station gaps)
    band(R + DECK_W / 2 + 0.2, R + DECK_W / 2 + 0.2, DECK_Y + 1.1 * PM - 0.5, DECK_Y + 1.1 * PM, M.gold);
    // two tracks, each a pair of glowing rails
    var TRACKS = [-2.4 * PM, 2.4 * PM];
    TRACKS.forEach(function (off) { [-0.72 * PM, 0.72 * PM].forEach(function (g) { var t = new THREE.Mesh(new THREE.TorusGeometry(R + off + g, 0.22 * PM, 5, 256), M.rail); t.rotation.x = Math.PI / 2; t.position.y = DECK_Y + 0.25 * PM; group.add(t); }); });
    // pylons (instanced): tapered column + gold collar, standing on the terrain
    var colGeo = new THREE.CylinderGeometry(1.2 * PM, 1.7 * PM, 1, 12); colGeo.translate(0, 0.5, 0);
    var all = pylons.concat(spoke), cols = new THREE.InstancedMesh(colGeo, M.concrete, all.length), collars = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.9 * PM, 1.9 * PM, 0.6 * PM, 12), M.gold, all.length);
    var mm = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    all.forEach(function (p, k) {
      var g = heightAt(p[0], p[1]), h = Math.max(1, DECK_Y - DECK_T - g + 2);
      cols.setMatrixAt(k, mm.compose(pv.set(p[0], g - 2, p[1]), q.identity(), sv.set(1, h, 1)));
      collars.setMatrixAt(k, mm.compose(pv.set(p[0], DECK_Y - DECK_T - 0.4 * PM, p[1]), q.identity(), sv.set(1, 1, 1)));
    });
    cols.castShadow = true; group.add(cols); group.add(collars);
    var pylonInfo = { cols: cols, collars: collars, list: all.map(function (p) { var g = heightAt(p[0], p[1]); return { x: p[0], z: p[1], g: g }; }), deckBottom: DECK_Y - DECK_T, PM: PM };   // world-transit-kit.js swaps these for the Blender pylon kit
    // spoke decks (straight) from each hub / Central Station out to the ring, with a crossbeam on every bent
    var beams = [];
    spokes.forEach(function (sp) {
      var len = R - sp.r0 - DECK_W / 2, mid = sp.r0 + len / 2, yaw = Math.atan2(Math.cos(sp.a), Math.sin(sp.a));
      var sd = new THREE.Mesh(new THREE.BoxGeometry(DECK_W * 0.6, DECK_T, len), M.concrete);
      sd.position.set(Math.cos(sp.a) * mid, DECK_Y - DECK_T / 2, Math.sin(sp.a) * mid); sd.rotation.y = yaw; sd.receiveShadow = true; group.add(sd);
      [-1, 1].forEach(function (s) {
        var sr = new THREE.Mesh(new THREE.BoxGeometry(0.4 * PM, 0.3 * PM, len), M.rail); sr.position.copy(sd.position); sr.position.y = DECK_Y + 0.2 * PM; sr.rotation.y = yaw;
        sr.position.x += Math.cos(yaw) * s * 1.2 * PM; sr.position.z -= Math.sin(yaw) * s * 1.2 * PM; group.add(sr);
        var ed = new THREE.Mesh(new THREE.BoxGeometry(0.25 * PM, 0.25 * PM, len), M.gold); ed.position.copy(sd.position); ed.position.y = DECK_Y + 0.1 * PM; ed.rotation.y = yaw;
        ed.position.x += Math.cos(yaw) * s * DECK_W * 0.3; ed.position.z -= Math.sin(yaw) * s * DECK_W * 0.3; group.add(ed);
      });
      for (var r = sp.r0 + PYLON_EVERY; r < R - PYLON_EVERY * 0.5; r += PYLON_EVERY) beams.push([Math.cos(sp.a) * r, Math.sin(sp.a) * r, yaw]);
    });
    if (beams.length) {
      var bm = new THREE.InstancedMesh(new THREE.BoxGeometry(2 * LAT + 3 * PM, 1.4 * PM, 2.2 * PM), M.concrete, beams.length), qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      beams.forEach(function (b, k) { bm.setMatrixAt(k, mm.compose(pv.set(b[0], DECK_Y - DECK_T - 0.7 * PM, b[1]), qy.setFromAxisAngle(up, b[2] + Math.PI / 2), sv.set(1, 1, 1))); });
      bm.castShadow = true; group.add(bm);
    }
    // ── inner-ring HUBS (atlas cyan nodes on the city edge): gold-ringed plaza, floating beacon crystal, lift to the spoke ──
    var hubs = [], beacons = [];
    spokes.forEach(function (sp) {
      if (sp.id === 'central') return;
      var hx = Math.cos(sp.a) * sp.r0, hz = Math.sin(sp.a) * sp.r0, g = heightAt(hx, hz);
      var H = new THREE.Group(); H.position.set(hx, g, hz); group.add(H);
      var disc = new THREE.Mesh(new THREE.CylinderGeometry(10 * PM, 10.5 * PM, 0.5 * PM, 48), M.concrete); disc.position.y = 0.25 * PM; disc.receiveShadow = true; H.add(disc);
      var rim = new THREE.Mesh(new THREE.TorusGeometry(10 * PM, 0.25 * PM, 6, 64), M.gold); rim.rotation.x = Math.PI / 2; rim.position.y = 0.55 * PM; H.add(rim);
      var inner = new THREE.Mesh(new THREE.TorusGeometry(4 * PM, 0.18 * PM, 6, 48), M.rail); inner.rotation.x = Math.PI / 2; inner.position.y = 0.55 * PM; H.add(inner);
      var lift = new THREE.Mesh(new THREE.CylinderGeometry(2.2 * PM, 2.2 * PM, DECK_Y - g, 16, 1, true), M.glass); lift.position.set(0, (DECK_Y - g) / 2, 0); H.add(lift);
      beacons.push({ x: hx, y: DECK_Y + 6 * PM, z: hz, rot: 0, off: 0 });   // lane 18R: hub crystals render as ONE InstancedMesh (built below), animated per-instance in update()
      var board = nameBoard(sp.st.name.replace(/ (Station|Terminal|Halt|Hub)$/i, '') + ' Line'); board.scale.setScalar(0.6); board.position.set(0, 6 * PM, 0); board.rotation.y = -sp.a - Math.PI / 2; H.add(board);
      hubs.push({ id: 'hub-' + sp.id, name: sp.st.name.replace(/ (Station|Terminal|Halt|Hub)$/i, '') + ' Line · Grid Hub', station: sp.id, x: hx, z: hz, group: H });
      if (window.__registerPlaceable) window.__registerPlaceable('transit:hub-' + sp.id, H, { source: 'world-transit.js', id: 'hub-' + sp.id });
    });
    // hub beacon crystals: one InstancedMesh for all hubs (lane 18R — was one mesh per hub)
    var beaconMesh = null;
    if (beacons.length) {
      beaconMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(2.4 * PM, 0), M.rail, beacons.length);
      beaconMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(beaconMesh);
    }
    var _bq = new THREE.Quaternion(), _bp = new THREE.Vector3(), _bs = new THREE.Vector3(1, 1.6, 1), _bm = new THREE.Matrix4(), _bup = new THREE.Vector3(0, 1, 0);
    function placeBeacons() { if (!beaconMesh) return; beacons.forEach(function (b, bi) { beaconMesh.setMatrixAt(bi, _bm.compose(_bp.set(b.x, b.y + b.off, b.z), _bq.setFromAxisAngle(_bup, b.rot), _bs)); }); beaconMesh.instanceMatrix.needsUpdate = true; }
    placeBeacons();
    // ── stations: platform + curved glass canopy with gold ribs + name board, and a ground lift pad ──
    var stations = [];
    function nameBoard(text) {
      var c = document.createElement('canvas'); c.width = 1024; c.height = 160; var x = c.getContext('2d');
      x.fillStyle = '#06080b'; x.fillRect(0, 0, 1024, 160); x.strokeStyle = '#e8c45c'; x.lineWidth = 8; x.strokeRect(6, 6, 1012, 148);
      x.fillStyle = '#e8c45c'; x.font = '700 64px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text.toUpperCase(), 512, 84);
      var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      // LANE 10: two back-to-back faces — a single DoubleSide plane reads mirrored from behind
      // (station names reversed from the track side, frame 08). Both faces atlas as before.
      var bm = new THREE.Group();
      [0, Math.PI].forEach(function (ry) {
        var f = new THREE.Mesh(new THREE.PlaneGeometry(24 * PM, 3.75 * PM), new THREE.MeshBasicMaterial({ map: t, side: THREE.FrontSide }));
        f.rotation.y = ry; f.position.z = ry ? -0.05 * PM : 0.05 * PM;
        f.userData.nameBoard = true;   // lane 18R: mergeStatic atlases these into one draw
        bm.add(f);
      });
      return bm;
    }
    (L.stations || []).forEach(function (st) {
      var sx = st.pos[0], sz = st.pos[1], ang = Math.atan2(sz, sx), onRing = st.id !== 'central';
      var S = new THREE.Group(); S.position.set(sx, 0, sz); S.rotation.y = -ang - Math.PI / 2; group.add(S);   // local +x = along the track, +z = toward the city
      // A1 (2026-12-05): Central Station's platform top was local ground + 9 m while its spoke
      // deck rides DECK_Y (global max ground + 9 m), so the platform sat below its own spoke
      // deck and read disconnected. Every platform top is DECK_Y: the spoke deck starts at
      // Central Station, and the walkable platform strip (PLAT_Y) is derived from DECK_Y.
      var ground = heightAt(sx, sz), top = DECK_Y;
      // LANE 10: platform edge at 4.45 m from the ring centreline (0.3 m from the train side,
      // A=1.75 + track offset 2.4) so the visual edge matches the walkable platform strip
      // (floorAt starts at A+0.3 m). The old 5 m edge left 0.55 m of walkable strip floating.
      var plat = new THREE.Mesh(new THREE.BoxGeometry(40 * PM, 1.2 * PM, 7 * PM), M.white); plat.position.set(0, top - 0.6 * PM, (onRing ? 7.95 * PM : 0)); S.add(plat);
      var canopy = new THREE.Mesh(new THREE.CylinderGeometry(9 * PM, 9 * PM, 40 * PM, 32, 1, true, 0, Math.PI), M.glass); canopy.rotation.z = Math.PI / 2; canopy.position.set(0, top + 1 * PM, plat.position.z * 0.5); canopy.userData.codeCanopy = true; plat.userData.codePlatform = true; S.add(canopy);
      for (var ri = -4; ri <= 4; ri++) { var rib = new THREE.Mesh(new THREE.TorusGeometry(9 * PM, 0.25 * PM, 6, 24, Math.PI), M.gold); rib.rotation.y = Math.PI / 2; rib.position.set(ri * 5 * PM, top + 1 * PM, plat.position.z * 0.5); rib.userData.codeCanopy = true; S.add(rib); }
      var board = nameBoard(st.name); board.position.set(0, top + 11 * PM, plat.position.z + 3 * PM); S.add(board);
      var lift = new THREE.Mesh(new THREE.CylinderGeometry(2.2 * PM, 2.2 * PM, top - ground, 16, 1, true), M.glass); lift.position.set(0, ground + (top - ground) / 2, plat.position.z + 6 * PM); S.add(lift);
      var pad = new THREE.Mesh(new THREE.CylinderGeometry(4 * PM, 4 * PM, 0.3 * PM, 32), M.gold); pad.position.set(0, ground + 0.15 * PM, plat.position.z + 6 * PM); S.add(pad);
      // station polish (visual only): emerald edge line + gold tactile strip on the platform's track edge, beacon crystal over the board, light posts at the lift pad
      var edgeZ = onRing ? 4.65 * PM : -3.3 * PM;   // LANE 10: edge line follows the shifted platform edge (4.45 m)
      var edge = new THREE.Mesh(new THREE.BoxGeometry(40 * PM, 0.12 * PM, 0.35 * PM), M.rail); edge.position.set(0, top + 0.06 * PM, edgeZ); edge.userData.codePlatform = true; S.add(edge);
      var tact = new THREE.Mesh(new THREE.BoxGeometry(40 * PM, 0.08 * PM, 0.5 * PM), M.gold); tact.position.set(0, top + 0.04 * PM, edgeZ + (onRing ? 0.6 : -0.6) * PM); tact.userData.codePlatform = true; S.add(tact);
      var beacon = new THREE.Mesh(new THREE.OctahedronGeometry(1.6 * PM, 0), M.rail); beacon.scale.y = 1.6; beacon.position.set(0, top + 15.5 * PM, plat.position.z + 3 * PM); S.add(beacon);
      [-3, 3].forEach(function (lx) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * PM, 0.12 * PM, 4 * PM, 8), M.white); post.position.set(lx * PM, ground + 2 * PM, plat.position.z + 6 * PM); S.add(post);
        var head = new THREE.Mesh(new THREE.SphereGeometry(0.35 * PM, 10, 8), M.rail); head.position.set(lx * PM, ground + 4.2 * PM, plat.position.z + 6 * PM); S.add(head);
      });
      // station finish (2026-12-05): platform support piers down to the ground (the platform
      // slab cantilevered with nothing under it), benches on the platform, platform lamps.
      var pierH = Math.max(1, top - 1.2 * PM - ground + 2);
      [-16, -8, 0, 8, 16].forEach(function (px) {
        var pier = new THREE.Mesh(new THREE.BoxGeometry(1.4 * PM, pierH, 1.4 * PM), M.concrete);
        pier.position.set(px * PM, ground - 2 + pierH / 2, plat.position.z + 2.6 * PM); pier.castShadow = true; pier.name = 'station-platform-pier'; pier.userData.codePlatform = true; S.add(pier);
        var collar = new THREE.Mesh(new THREE.BoxGeometry(1.8 * PM, 0.5 * PM, 1.8 * PM), M.gold);
        collar.position.set(px * PM, top - 1.45 * PM, plat.position.z + 2.6 * PM); collar.name = 'station-platform-pier-collar'; collar.userData.codePlatform = true; S.add(collar);
      });
      [-12, 0, 12].forEach(function (bx) {
        var bench = new THREE.Group(); bench.name = 'station-bench'; bench.position.set(bx * PM, top, plat.position.z + 2.4 * PM); S.add(bench);
        var seat = new THREE.Mesh(new THREE.BoxGeometry(4.2 * PM, 0.22 * PM, 1.1 * PM), M.white); seat.position.y = 0.85 * PM; seat.castShadow = true; seat.userData.codePlatform = true; bench.add(seat);
        var back = new THREE.Mesh(new THREE.BoxGeometry(4.2 * PM, 1.1 * PM, 0.18 * PM), M.gold); back.position.set(0, 1.5 * PM, 0.55 * PM); back.userData.codePlatform = true; bench.add(back);
        [-1.8, 1.8].forEach(function (lx) { var leg = new THREE.Mesh(new THREE.BoxGeometry(0.3 * PM, 0.85 * PM, 0.9 * PM), M.concrete); leg.position.set(lx * PM, 0.42 * PM, 0); leg.userData.codePlatform = true; bench.add(leg); });
      });
      [-18, 18].forEach(function (lx) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * PM, 0.18 * PM, 5 * PM, 8), M.white); post.position.set(lx * PM, top + 2.5 * PM, plat.position.z + 2.8 * PM); post.name = 'station-platform-lamp'; post.userData.codePlatform = true; S.add(post);
        var head = new THREE.Mesh(new THREE.SphereGeometry(0.42 * PM, 10, 8), M.rail); head.position.set(lx * PM, top + 5.2 * PM, plat.position.z + 2.8 * PM); head.name = 'station-platform-lamp-head'; head.userData.codePlatform = true; S.add(head);
      });
      S.updateMatrixWorld(true); var wp = new THREE.Vector3(); pad.getWorldPosition(wp);
      stations.push({ id: st.id, name: st.name, x: wp.x, z: wp.z, group: S, realm: st.realm, top: top, onRing: onRing, finish: { piers: 5, benches: 3, lamps: 2, pierBottom: ground - 2, ground: ground } });
      if (window.__registerPlaceable) window.__registerPlaceable('transit:' + st.id, S, { source: 'world-transit.js', id: st.id });
    });
    // ── trains: 2 × 5 capsule cars, one per track, opposite directions ──
    var CAR = 20 * PM, GAP = 1.2 * PM;
    function car(nose) {
      var g = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CapsuleGeometry(1.7 * PM, CAR - 3.4 * PM, 8, 20), M.white); body.rotation.z = Math.PI / 2; body.scale.set(1, 1, 0.95); g.add(body);
      var win = new THREE.Mesh(new THREE.BoxGeometry(CAR * 0.82, 0.7 * PM, 3.5 * PM), M.window); win.position.y = 0.5 * PM; g.add(win);
      var stripe = new THREE.Mesh(new THREE.BoxGeometry(CAR * 0.9, 0.18 * PM, 3.46 * PM), M.gold); stripe.position.y = -0.55 * PM; g.add(stripe);
      if (nose) { var n = new THREE.Mesh(new THREE.SphereGeometry(1.1 * PM, 16, 12), M.gold); n.position.x = CAR / 2 - 0.4 * PM; n.scale.set(0.6, 0.7, 1.2); g.add(n); }
      g.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
      return g;
    }
    var trains = [0, 1].map(function (k) { var cars = []; for (var c = 0; c < 5; c++) { var m = car(c === 0 || c === 4); m.userData.live = true;   /* 2026-11-29 lane 18: static mergers (auto-merge/batch) must never bake a train — the ridden train parks indefinitely, so the mergers' motion watch alone cannot protect it; the live mark is the generic subtree exclusion both mergers already honor */ group.add(m); cars.push(m); } return { cars: cars, r: R + TRACKS[k], dir: k ? -1 : 1, s: k * Math.PI }; });
    var SPEED = 30 * PM;   // world units / s (30 m/s)
    function placeTrain(tr) {
      for (var c = 0; c < tr.cars.length; c++) {
        var m = tr.cars[c], a = tr.s - tr.dir * c * (CAR + GAP) / tr.r;
        m.position.set(Math.cos(a) * tr.r, DECK_Y + 2.2 * PM, Math.sin(a) * tr.r);
        m.rotation.y = -a + (tr.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    }
    trains.forEach(placeTrain);

    // ── WALKABLE RIDE (v2 trainset, docs/TRAIN-RIDE.md): the player lives in TRAIN-LOCAL model metres while aboard ──
    // board: train parks at the station, platform-side doors open, you start on the platform and walk in through a door
    // run:   doors shut, the train runs the ring; WASD walks the aisle (floors + colliders from userData), E sits / stands
    // arrive: doors open on the platform side; walk out onto the platform → released at the station (lift pad)
    // Only E is ever consumed while aboard, so the map (M), chat (C), talk (T), Tab and every HUD/phone/inventory key still work.
    var WALK = null, occ = [];                                   // walkable layout (model userData) + seat occupancy
    var PR = 0.24, REACH = 1.8, WALK_MS = 2.6, RUN_MS = 4.2;     // player radius (m), E reach (m), walk / run speed inside (m/s)
    var CAR_Y = DECK_Y + 2.2 * PM, PLAT_Y = (DECK_Y - CAR_Y) / PM + 2.0, PLAT_HALF = 19.5;   // platform top in model metres (≈ -0.2)
    var ab = { x: 0, y: 0, z: 0, seat: -1, yawPrev: 0, yawD: 0, dropM: 0 }, _wv = { x: 0, z: 0 }, _t = { x: 0, y: 0, z: 0 };
    var _info = { phase: null, seat: -1, kind: null, x: 0, y: 0, z: 0, side: 0, doors: 0 };
    function toWorld(tr, mx, my, mz, out) {   // model metres → world (setTrainModel: clone rot PI/2, scale PM, y −2 m)
      var w = tr.cars[0], th = w.rotation.y, c = Math.cos(th), s = Math.sin(th), lx = PM * mz, lz = -PM * mx;
      out.x = w.position.x + lx * c + lz * s; out.y = w.position.y + PM * (my - 2.0); out.z = w.position.z - lx * s + lz * c; return out;
    }
    function innerSide(tr) { toWorld(tr, 1, 0, 0, _t); var r1 = _t.x * _t.x + _t.z * _t.z; toWorld(tr, -1, 0, 0, _t); return r1 < _t.x * _t.x + _t.z * _t.z ? 1 : -1; }
    function inBox(b, x, z, pad) { return x > b.min.x - pad && x < b.max.x + pad && z > b.min.z - pad && z < b.max.z + pad; }
    function floorAt(x, z) {   // floor height (model m) under x,z, or NaN off every walkable floor
      var F = WALK.floors, i; for (i = 0; i < F.length; i++) if (inBox(F[i], x, z, 0)) return F[i].min.y;
      if (!riding || !riding.walk || riding.tr.doorOpen < 0.85) return NaN;
      var C = WALK.cabin, sd = riding.side, ax = x * sd, D = WALK.doors;
      if (ax > C.A + 0.3 && ax < C.A + 3.2 && z > -PLAT_HALF && z < PLAT_HALF) return PLAT_Y;            // the platform strip
      if (ax > C.halfW - 0.1 && ax <= C.A + 0.4)
        for (i = 0; i < D.length; i++) if (D[i].side === sd && Math.abs(z - D[i].z) < C.doorW / 2 - 0.1) return PLAT_Y + (C.floorY - PLAT_Y) * Math.min(1, Math.max(0, (C.A + 0.4 - ax) / (C.A + 0.4 - C.halfW)));   // open doorway: ramp platform -> cabin floor (no 1.14 m pop)
      return NaN;
    }
    function solid(x, z) { var C = WALK.colliders; for (var i = 0; i < C.length; i++) if (inBox(C[i], x, z, PR)) return true; if (WALK.corridorSolid && WALK.corridorSolid(WALK.corridorDoors, x, z, PR)) return true; return false; }   // closed corridor doors block their doorway
    function ok(x, z) { var f = floorAt(x, z); return f === f && !solid(x, z); }
    function me() { return window.__w3dDebug && window.__w3dDebug.playerPos; }
    function placePlayer() { var P = me(); if (P && riding && riding.walk) toWorld(riding.tr, ab.x, ab.y, ab.z, P); }
    function inside() { return Math.abs(ab.x) <= WALK.cabin.halfW; }
    function nearestDoorZ(sd) { var D = WALK.doors, bz = 0, bd = 1e9; for (var i = 0; i < D.length; i++) if (D[i].side === sd && Math.abs(D[i].z - ab.z) < bd) { bd = Math.abs(D[i].z - ab.z); bz = D[i].z; } return bz; }
    function doorsTo(tr, target, dt) {   // ease the platform-side panels open (slide +Z into the pocket) / shut
      tr.doorOpen += Math.max(-dt * 1.6, Math.min(dt * 1.6, target - tr.doorOpen));
      var P = tr.doorPanels || [], sd = riding ? riding.side : 0;
      for (var i = 0; i < P.length; i++) P[i].position.z = P[i].userData.doorZ + (P[i].userData.side === sd ? tr.doorOpen * WALK.cabin.doorW * 0.95 : 0);
    }
    function corridorDoorsUpdate(dt) {   // corridor doors ease open as the rider approaches, shut behind them
      if (!WALK || !WALK.corridorDoors) return;
      var aboard = !!(riding && riding.walk);
      WALK.corridorDoors.forEach(function (d) {
        d.target = (aboard && Math.abs(ab.x) < 0.9 && Math.abs(ab.z - d.z) < 1.35) ? 1 : 0;
        d.open += Math.max(-dt * 1.8, Math.min(dt * 1.8, d.target - d.open));
      });
      trains.forEach(function (tr) { (tr.corridorPanels || []).forEach(function (p) { var d = WALK.corridorDoors[p.userData.corridorDoorIdx]; if (d) p.position.x = p.userData.baseX + p.userData.corridorSide * d.open * 0.52; }); });
    }
    function sitToggle() {   // E aboard: stand up if seated, else take the nearest FREE seat within reach
      if (!riding || !riding.walk) return null;
      var S = WALK.seats, s;
      if (ab.seat >= 0) { s = S[ab.seat]; occ[ab.seat] = false; ab.seat = -1; ab.x = s.ax; ab.z = s.az; ab.y = WALK.cabin.floorY; placePlayer(); return 'stand'; }
      var best = -1, bd = REACH * REACH;
      for (var i = 0; i < S.length; i++) { if (occ[i]) continue; var dx = S[i].x - ab.x, dz = S[i].z - ab.z, d2 = dx * dx + dz * dz; if (d2 < bd) { bd = d2; best = i; } }
      if (WALK.terminals && WALK.ticker) {   // E at a corridor terminal cycles the ticker mode (in-world toggle point) — but only when the terminal is the closer target: terminal-row aisle spots sit inside both reaches, and terminal-first priority made those seats unsittable (E cycled forever)
        for (var ti = 0; ti < WALK.terminals.length; ti++) { var tm = WALK.terminals[ti], td2 = (tm.x - ab.x) * (tm.x - ab.x) + (tm.z - ab.z) * (tm.z - ab.z); if (td2 < 1.7 * 1.7 && td2 < bd) { var mode = WALK.ticker.cycleMode(); if (window.__toast) window.__toast('Ticker: ' + mode); return 'ticker'; } }
      }
      if (best < 0) { if (window.__toast) window.__toast('No free seat in reach — walk closer'); return null; }
      s = S[best]; ab.seat = best; occ[best] = true; ab.x = s.x; ab.z = s.z; ab.y = WALK.cabin.floorY; placePlayer();
      if (window.__toast) window.__toast({ standard: '💺 Seated', lounge: '🛋️ Lounge sofa', bar: '🍸 Window bar', pilot: '🕹️ Pilot seat — view only' }[s.kind] + ' · E to stand');
      return s.kind;
    }
    function release(auto) {   // off the train at the destination: the platform lift sets you down at the station pad
      var rd = riding, d = rd.dest, P = me();
      if (ab.seat >= 0) occ[ab.seat] = false; ab.seat = -1; ab.yawD = 0; ab.dropM = 0;
      rd.side = 0; doorsTo(rd.tr, 0, 1); rd.tr.doorOpen = 0; doorsTo(rd.tr, 0, 1);
      if (P) { P.x = d.x; P.z = d.z; if (d.y != null) P.y = d.y; }
      riding = null;
      if (window.__toast) window.__toast((auto ? '🚪 Doors closing — you step onto the platform · ' : '🚉 Arrived: ') + d.name);
      if (typeof d.onArrive === 'function') try { d.onArrive(d); } catch (e) {}
    }

    // ── boarding: E at a station pad → destination menu → ride → arrive ──
    var ui = null, riding = null;
    function near(x, z) { var best = null, bd = 16 * PM; stations.concat(hubs).forEach(function (s) { var d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }); return best; }
    // ── dragon transit gate (lane 17R7 badge prep; Israel's ruling pending — 17R6 options A/B/C) ──
    // ONE predicate drives the menu lock badge AND ride()'s enforcement, so the badge can never disagree
    // with the gate. Defeat state is the existing save, read through __dragons.isOpen (beaten once = open
    // forever, restored from w3d_dragons_defeated at spawn). The ruling is a one-line flip in gateHard():
    // B (hard by default) = return !/[?&]dragongates=0\b/.test(location.search); C reads a per-station flag here.
    function gateOwner() { return window.__shdOwnerAccess === true; }   // owner test access opens every dragon gate (server-confirmed, see owner-access.js)
    function gateHard() { return /[?&]dragongates=1\b/.test(location.search); }   // strict mode only (?dragongates=1) — flip point, see above
    function gateGuarded(id) { return !!(window.__dragons && window.__dragons.isOpen && !window.__dragons.isOpen(id)); }
    function gateDefeated(id) { var D = window.__dragons; if (!D || !D.dragons) return false; for (var i = 0; i < D.dragons.length; i++) if (D.dragons[i].station === id) return !!D.dragons[i].defeated; return false; }
    function gateLocked(id) { return gateGuarded(id) && gateHard() && !gateOwner(); }   // the ride will actually be refused
    function gateBadge(s) {   // destination-menu lock badge ('' = open with no dragon history, no badge)
      if (gateLocked(s.id)) return ' <span data-gate="locked" style="font-size:11px;color:#ffb37a;border:1px solid #7a4a26;border-radius:6px;padding:1px 6px;margin-left:8px;white-space:nowrap">🔒 locked — defeat its dragon first</span>';
      if (gateGuarded(s.id)) return ' <span data-gate="guarded" style="font-size:11px;color:#e8c45c;border:1px solid #6b5a2a;border-radius:6px;padding:1px 6px;margin-left:8px;white-space:nowrap">🐉 dragon-guarded — ' + (gateOwner() ? 'owner access: rides' : 'Alpha: rides anyway') + '</span>';
      if (gateDefeated(s.id)) return ' <span data-gate="defeated" style="font-size:11px;color:#8fd8a8;border:1px solid #2e5a3c;border-radius:6px;padding:1px 6px;margin-left:8px;white-space:nowrap">✓ dragon defeated</span>';
      return '';
    }
    function menu(from) {
      if (ui) ui.remove();
      ui = document.createElement('div');
      ui.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99998;background:rgba(6,8,11,.94);border:1px solid #e8c45c;border-radius:14px;padding:18px 20px;font:14px Georgia,serif;color:#dfe7ee;min-width:320px';
      var dests = stations.filter(function (s) { return s !== from && s.id !== from.station; });
      var anyGuarded = dests.some(function (s) { return gateGuarded(s.id); });
      var legend = !anyGuarded ? '' : '<div data-gate-legend="' + (gateHard() && !gateOwner() ? 'hard' : gateOwner() ? 'owner' : 'soft') + '" style="color:#7a8794;font-size:12px;margin-top:8px">' +
        (gateHard() && !gateOwner() ? '🔒 locked stations open forever once their dragon is defeated' : gateOwner() ? '🐉 dragon-guarded — owner access rides anyway' : '🐉 dragon-guarded — Alpha: the train still rides') + '</div>';
      ui.innerHTML = '<div style="color:#e8c45c;letter-spacing:.2em;font-size:12px;margin-bottom:4px">RINGED REALM MAGLEV</div><div style="font-size:18px;margin-bottom:12px">' + from.name + '</div>' +
        dests.map(function (s) { return '<button data-to="' + s.id + '" style="display:block;width:100%;text-align:left;margin:4px 0;padding:8px 10px;background:#101822;border:1px solid ' + (gateLocked(s.id) ? '#7a4a26' : '#1d2733') + ';color:#dfe7ee;border-radius:8px;cursor:pointer;font:inherit">→ ' + s.name + (s.underground ? ' ⤓' : '') + gateBadge(s) + '</button>'; }).join('') +
        legend +
        '<div style="color:#7a8794;font-size:12px;margin-top:8px">Esc to close</div>';
      document.body.appendChild(ui);
      if (document.exitPointerLock) document.exitPointerLock();
      // FIX 2026-10-04 (owner: "buttons don't work"): in play mode the host re-grabs the mouse on mousedown, so a real 'click'
      // never reached the buttons. Pick on POINTERDOWN in the capture phase (stopped before the host sees it), or with keys 1-8.
      function pick(to) { var dest = stations.find(function (s) { return s.id === to; }); if (!dest || !ui) return; ui.remove(); ui = null; removeEventListener('keydown', onKey, true); ride(from, dest); if (window.enterPlayMode) try { window.enterPlayMode(); } catch (er) {} }
      ui.addEventListener('pointerdown', function (e) { var b = e.target.closest ? e.target.closest('button[data-to]') : null; e.stopPropagation(); e.preventDefault(); if (b) pick(b.getAttribute('data-to')); }, true);
      ui.addEventListener('click', function (e) { e.stopPropagation(); }, true);
      var btns = ui.querySelectorAll('button[data-to]'); btns.forEach(function (b, i) { if (i < 9) b.insertBefore(document.createTextNode((i + 1) + '  '), b.firstChild); });   // text node, not textContent: keep the gate badge span intact
      function onKey(e) { if (!ui) { removeEventListener('keydown', onKey, true); return; } var n = parseInt(e.key, 10); if (e.key === 'Escape') { ui.remove(); ui = null; removeEventListener('keydown', onKey, true); return; } if (n >= 1 && n <= btns.length) { e.stopImmediatePropagation(); e.preventDefault(); pick(btns[n - 1].getAttribute('data-to')); } }
      addEventListener('keydown', onKey, true);
    }
    function ride(from, dest) {
      if (gateLocked(dest.id)) {   // crossing dragons: beaten once = open forever (strict mode only: ?dragongates=1 — ruling flip lives in gateHard())
        if (window.__toast) window.__toast('A dragon guards ' + dest.name + ' - defeat it at the crossing first'); return;
      }
      if (!gateOwner() && gateGuarded(dest.id) && window.__toast) window.__toast('Alpha: the dragon at ' + dest.name + ' is still free, riding anyway');   // 2026-10-11: the gate no longer blocks the train silently
      if (from && from.underground) { var _I = window.__w3dDebug && window.__w3dDebug.interiors; if (_I && _I.isInside && _I.isInside() && _I.exit) try { _I.exit(); } catch (e) {} }   // departing an underground stop: leave the interior before the train parks beside you (mirror of onArrive's enter)
      var tr = trains[0], a0 = Math.atan2(from.z, from.x), a1 = Math.atan2(dest.z, dest.x);
      var da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      var arc = Math.abs(da) * tr.r / SPEED;
      riding = { tr: tr, a0: a0, da: da, t: 0, dur: Math.max(4, Math.min(12, arc)), dest: dest, dir: tr.dir, walk: !!WALK };
      tr.dir = da >= 0 ? 1 : -1; tr.s = a0;
      if (WALK) {   // walkable: park at the platform, open the doors, put the player on the platform beside the nearest door
        placeTrain(tr); riding.phase = 'board'; riding.dur = Math.max(20, Math.min(60, arc)); riding.inT = 0;
        riding.side = innerSide(tr); tr.doorOpen = 0;
        ab.seat = -1; ab.dropM = 0; ab.z = 0; ab.z = nearestDoorZ(riding.side); ab.x = riding.side * (WALK.cabin.A + 1.4); ab.y = PLAT_Y;
        ab.yawPrev = tr.cars[0].rotation.y; ab.yawD = 0; placePlayer();
        if (window.__toast) window.__toast('🚄 ' + from.name + ' → ' + dest.name + ' · doors open — walk aboard (E = sit)');
        return;
      }
      if (window.__toast) window.__toast('🚄 ' + from.name + ' → ' + dest.name);
    }
    addEventListener('keydown', function (e) {
      if (e.code !== 'KeyE' || e.repeat) return;
      if (riding && riding.walk) { e.stopImmediatePropagation(); e.preventDefault(); sitToggle(); return; }   // aboard: E = sit / stand (the ONLY key the ride takes)
      if (ui && ui.isConnected === false) ui = null;   // another module tore the menu down: never leave the line dead
      if (riding || ui) return;
      var P = window.__w3dDebug && window.__w3dDebug.playerPos; if (!P) return;
      var s = near(P.x, P.z); if (!s) return;
      var I = window.__w3dDebug.interiors; if (I && I.isInside && I.isInside() && !s.underground) return;   // underground stops (Colosseum metro) are boarded from inside their interior; surface stations stay blocked through walls
      e.stopImmediatePropagation(); e.preventDefault(); menu(s);
    }, true);

    // Bake every static mesh of a model into one mesh per material (door panels + skinned/morph meshes stay live).
    // Plain concat of non-indexed position/normal(/uv) — no addon import needed in this classic script.
    // 2026-11-29 lane 18R: multi-material skins are split per material group into the same buckets (the v2 trainset
    // skins were 48 draws across 2 trainsets); ticker bands / terminal screens (static in model space, shared
    // material) merge into their first mesh so the ticker visibility toggle keeps working; station/hub name
    // boards merge through a texture atlas (same canvas pixels, UV-remapped) instead of one draw per board.
    function mergeStatic(model, skip) {   // skip: Set of live objects (and their subtrees) to leave alone
      if (model.userData._merged) return; model.userData._merged = true;
      model.updateMatrixWorld(true);
      var inv = new THREE.Matrix4().copy(model.matrixWorld).invert(), m4 = new THREE.Matrix4(), byMat = new Map(), kill = [];
      function bucket(mt) {
        var k = skip ? (mt.type + '|' + (mt.color ? mt.color.getHex() : '') + '|' + (mt.emissive ? mt.emissive.getHex() + ':' + mt.emissiveIntensity : '') + '|' + mt.transparent + ':' + mt.opacity + ':' + mt.blending + ':' + mt.side + '|' + (mt.map ? mt.map.uuid : '') + '|' + mt.roughness + ':' + mt.metalness) : mt;
        if (!byMat.has(k)) byMat.set(k, { geos: [], cast: false, recv: false, mat: mt });
        return byMat.get(k);
      }
      function pushGeo(o, g, mt) {
        if (!g.attributes.normal) g.computeVertexNormals();
        g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
        var e = bucket(mt); e.geos.push(g); e.cast = e.cast || o.castShadow; e.recv = e.recv || o.receiveShadow;
      }
      function splitGroup(o, grp) {   // one material group's triangles as a standalone non-indexed geometry
        var g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal, uvA = g.attributes.uv, idx = g.index ? g.index.array : null;
        var P = [], N = [], UV = uvA ? [] : null;
        for (var i = grp.start; i < grp.start + grp.count; i++) {
          var vi = idx ? idx[i] : i;
          P.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
          if (nor) N.push(nor.getX(vi), nor.getY(vi), nor.getZ(vi));
          if (UV) UV.push(uvA.getX(vi), uvA.getY(vi));
        }
        var ng = new THREE.BufferGeometry();
        ng.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        if (nor) ng.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
        if (UV) ng.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
        return ng;
      }
      var liveStatic = [], boards = [];
      model.traverse(function (o) {
        if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) return;
        if (o.userData && (o.userData.doorIdx != null || o.userData.corridorDoorIdx != null)) return;   // door/corridor panels stay separate (they slide)
        if (skip) for (var a = o; a && a !== model; a = a.parent) if (skip.has(a)) return;
        var g = o.geometry; if (!g || !g.attributes.position || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return;
        if (o.userData && o.userData.trainLive) { if (o.userData.tickerBand || o.userData.terminal) liveStatic.push(o); return; }   // bands/screens merge below; other live pieces stay
        if (o.userData && o.userData.nameBoard) { boards.push(o); return; }
        if (Array.isArray(o.material)) {
          if (!g.groups || !g.groups.length) return;
          g.groups.forEach(function (grp) { var mt = o.material[grp.materialIndex]; if (mt && grp.count) pushGeo(o, splitGroup(o, grp), mt); });
          kill.push(o); return;
        }
        pushGeo(o, g.index ? g.toNonIndexed() : g.clone(), o.material); kill.push(o);
      });
      // ticker bands / terminal screens: static in model space, one shared material each — bake all into the
      // first mesh (its name/userData/visibility are what the ticker toggle drives), drop the rest.
      (function () {
        var byLiveMat = new Map();
        liveStatic.forEach(function (o) { if (!byLiveMat.has(o.material)) byLiveMat.set(o.material, []); byLiveMat.get(o.material).push(o); });
        byLiveMat.forEach(function (list) {
          if (list.length < 2) return;
          var first = list[0], geos = [];
          list.forEach(function (o) { var g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld)); geos.push(g); });
          var n = 0, off = 0; geos.forEach(function (g) { n += g.attributes.position.count; });
          var P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2);
          geos.forEach(function (g) { P.set(g.attributes.position.array, off * 3); N.set(g.attributes.normal.array, off * 3); UV.set(g.attributes.uv.array, off * 2); off += g.attributes.position.count; g.dispose(); });
          var mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(P, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(N, 3)); mg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); mg.computeBoundingSphere();
          first.geometry.dispose(); first.geometry = mg;
          if (first.parent !== model) model.add(first);
          first.position.set(0, 0, 0); first.rotation.set(0, 0, 0); first.scale.set(1, 1, 1);
          list.slice(1).forEach(function (o) { if (o.parent) o.parent.remove(o); });
        });
      })();
      // name boards: one atlas texture, one merged mesh. Each board canvas is drawn inset by PAD and its UVs
      // remapped to the inset rect, so the sampled pixels are identical to the per-board texture.
      (function () {
        if (boards.length < 2) { boards.forEach(function (o) { pushGeo(o, o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), o.material); kill.push(o); }); return; }
        try {
          var PAD = 4, CW = 1024 + PAD * 2, CH = 160 + PAD * 2, COLS = 4, ROWS = Math.ceil(boards.length / COLS);
          var ac = document.createElement('canvas'); ac.width = CW * COLS; ac.height = CH * ROWS;
          var ax = ac.getContext('2d'); if (!ax || !ax.drawImage) throw new Error('no 2d canvas');
          var geos = [];
          boards.forEach(function (o, bi) {
            var img = o.material.map && o.material.map.image; if (!img) throw new Error('board without canvas');
            var cx = (bi % COLS) * CW, cy = Math.floor(bi / COLS) * CH;
            ax.drawImage(img, cx + PAD, cy + PAD, 1024, 160);
            var g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
            var uvA = g.attributes.uv, u0 = (cx + PAD) / ac.width, u1 = (cx + PAD + 1024) / ac.width, v1 = 1 - (cy + PAD) / ac.height, v0 = 1 - (cy + PAD + 160) / ac.height;
            for (var i = 0; i < uvA.count; i++) uvA.setXY(i, u0 + uvA.getX(i) * (u1 - u0), v0 + uvA.getY(i) * (v1 - v0));
            g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld)); geos.push(g); kill.push(o);
          });
          var tex = new THREE.CanvasTexture(ac); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
          var n = 0, off = 0; geos.forEach(function (g) { n += g.attributes.position.count; });
          var P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2);
          geos.forEach(function (g) { P.set(g.attributes.position.array, off * 3); N.set(g.attributes.normal.array, off * 3); UV.set(g.attributes.uv.array, off * 2); off += g.attributes.position.count; g.dispose(); });
          var mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(P, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(N, 3)); mg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); mg.computeBoundingSphere();
          var mesh = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })); mesh.name = 'name-boards-atlas'; model.add(mesh);
        } catch (e) { boards.forEach(function (o) { pushGeo(o, o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), o.material); kill.push(o); }); }
      })();
      kill.forEach(function (o) { if (o.parent) o.parent.remove(o); });
      byMat.forEach(function (e, key) { var mat = e.mat;
        var uv = e.geos.every(function (g) { return !!g.attributes.uv; }), n = 0, off = 0;
        e.geos.forEach(function (g) { n += g.attributes.position.count; });
        var P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = uv ? new Float32Array(n * 2) : null;
        e.geos.forEach(function (g) {
          P.set(g.attributes.position.array, off * 3); N.set(g.attributes.normal.array, off * 3);
          if (UV) UV.set(g.attributes.uv.array, off * 2); off += g.attributes.position.count; g.dispose();
        });
        var mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(P, 3)); mg.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        if (UV) mg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); mg.computeBoundingSphere();
        var mesh = new THREE.Mesh(mg, mat); mesh.name = 'train-merged'; mesh.castShadow = e.cast; mesh.receiveShadow = e.recv; model.add(mesh);
      });
    }

    // PERF 2026-10-03: stations/viaduct/canopies were ~280 draw calls of static pieces → one mesh per identical material. Trains + beacons stay live.
    (function () { var live = new Set(); trains.forEach(function (tr) { tr.cars.forEach(function (c) { live.add(c); }); }); mergeStatic(group, live); group.userData._merged = false; })();   // hub crystals are instanced now (mergeStatic skips InstancedMesh)

    var api = {
      // Swap the procedural capsule cars for a real train model (owner download: Superconductor maglev, 60 m, length along
      // the model's Z). Each train becomes 2 coupled 60 m units; placeTrain keeps driving them along the ring.
      // A full v2 trainset (units = 1, userData.floors/colliders/seats) also makes the ride WALKABLE.
      setTrainModel: function (model, unitLenM, units) {   // units: coupled copies per train (default 2; a full trainset = 1)
        CAR = (unitLenM || 60) * PM; GAP = 0.8 * PM;
        var ud = model.userData || {};
        mergeStatic(model);   // PERF 2026-10-03: the code-built trainset was ~300 draw calls per copy → ~1 per material
        WALK =(units === 1 && ud.floors && ud.colliders && ud.seats && ud.cabin) ? ud : null;
        occ = WALK ? WALK.seats.map(function () { return false; }) : [];
        trains.forEach(function (tr) {
          tr.cars.forEach(function (m) { group.remove(m); });
          tr.doorPanels = []; tr.doorOpen = 0; tr.corridorPanels = [];
          if (WALK && WALK.corridorDoors) WALK.corridorDoors.forEach(function (d) { d.open = 0; d.target = 0; });
          tr.cars = Array.from({ length: units || 2 }, function () {
            var w = new THREE.Group(), c = model.clone(true); w.userData.live = true;   /* lane 18: parked-train bake guard (see fallback cars) */ c.rotation.y = Math.PI / 2; c.scale.setScalar(PM); c.position.y = -2.0 * PM;   // base 0.2 m over the guideway (placeTrain puts car centres 2.2 m up); model metres → units; length Z → the car's X axis
            c.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } if (o.userData && o.userData.doorIdx != null) tr.doorPanels.push(o); if (o.userData && o.userData.corridorDoorIdx != null) tr.corridorPanels.push(o); }); w.add(c); w.position.y = 0; group.add(w); return w;
          });
          placeTrain(tr);
        });
        return true;
      },
      // HOOK for other modules (e.g. colosseum-underground.js): register a stop. The train serves it on the ring at its
      // bearing; arrival sets you down at (x, z) (and y when given, e.g. an underground platform) then calls onArrive(st).
      addStation: function (st) {
        if (!st || !st.id || !isFinite(st.x) || !isFinite(st.z)) return null;
        var old = stations.find(function (s) { return s.id === st.id; }); if (old) stations.splice(stations.indexOf(old), 1);
        var s = { id: st.id, name: st.name || st.id, x: st.x, z: st.z, y: st.y != null ? st.y : null, underground: !!st.underground, onArrive: st.onArrive || null, group: st.group || null, external: true };
        stations.push(s); return s;
      },
      removeStation: function (id) { var s = stations.find(function (x) { return x.id === id && x.external; }); if (s) stations.splice(stations.indexOf(s), 1); return !!s; },
      group: group, stations: stations, hubs: hubs, near: near, deckY: DECK_Y, ride: ride, pylons: pylonInfo,
      _frames: 0,
      status: function () { return riding ? { f: api._frames, t: +riding.t.toFixed(2), dur: +riding.dur.toFixed(2), to: riding.dest.id, phase: riding.phase || 'cutscene' } : null; },   // probe/debug
      // ── aboard API for the host (SHADDAI-WORLD-3D.html) ──
      aboard: function () { return !!(riding && riding.walk); },
      walk: function (dt, inp, camYaw) {   // WASD in train-local space; camYaw = atan2(fwd.x, fwd.z). → world velocity (u/s), reused object
        _wv.x = 0; _wv.z = 0;
        if (!riding || !riding.walk || ab.seat >= 0 || !inp) return _wv;
        var f = (inp.fwd ? 1 : 0) - (inp.back ? 1 : 0), r = (inp.right ? 1 : 0) - (inp.left ? 1 : 0); if (!f && !r) return _wv;
        var sy = Math.sin(camYaw), cy = Math.cos(camYaw), dx = sy * f - cy * r, dz = cy * f + sy * r, n = Math.sqrt(dx * dx + dz * dz);
        var ms = inp.sprint ? RUN_MS : WALK_MS, step = ms * Math.min(dt || 0.016, 0.1) / n;
        var th = riding.tr.cars[0].rotation.y, c = Math.cos(th), s = Math.sin(th), lx = dx * c - dz * s, lz = dx * s + dz * c;   // world dir → wrapper-local
        var nx = ab.x - lz * step, nz = ab.z + lx * step;                                                               // wrapper-local → model (x = −lz, z = lx)
        if (ok(nx, ab.z)) ab.x = nx;
        if (ok(ab.x, nz)) ab.z = nz;
        var fy = floorAt(ab.x, ab.z); if (fy === fy) ab.y = fy;
        placePlayer();
        _wv.x = dx / n * ms * PM; _wv.z = dz / n * ms * PM; return _wv;
      },
      sit: sitToggle,
      trainTicker: function () { return WALK && WALK.ticker ? WALK.ticker : null; },   // settings surface for hosts (setSettings / cycleMode / snapshot)
      seatDrop: function () { return riding && riding.walk ? ab.dropM * PM : 0; },   // world units for the host camera/avatar drop while train-seated
      seatWorld: function (idx, out) {   // world transform of train seat idx (cushion y, facing yaw, cabin floor y) — for agent sitting
        if (!WALK || !WALK.seats[idx] || !out) return null;
        var s = WALK.seats[idx], tr = riding ? riding.tr : trains[0];
        toWorld(tr, s.x, s.y, s.z, out);
        var th = tr.cars[0].rotation.y, c = Math.cos(th), sn = Math.sin(th), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        out.yaw = Math.atan2(fz * c - fx * sn, -fz * sn - fx * c);
        out.floorY = toWorld(tr, 0, WALK.cabin.floorY, 0, _t).y;
        return out;
      },
      seatFollow: function (idx) { return function (out) { return api.seatWorld(idx, out); }; },   // WorldSit follow hook: re-pins an agent as the train moves
      agentSeat: function (idx) {   // claim train seat idx for an agent: returns a WorldSit seat (host calls agentSeatRelease when the agent has stood + exited)
        if (!WALK || !WALK.seats[idx] || occ[idx]) return null;
        var o = { x: 0, y: 0, z: 0 }; if (!api.seatWorld(idx, o)) return null;
        occ[idx] = true;   // the player's E-sit skips agent-claimed seats
        return { id: 'train:' + idx, x: o.x, y: o.y, z: o.z, yaw: o.yaw, floorY: o.floorY, follow: api.seatFollow(idx) };
      },
      agentSeatRelease: function (idx) { if (occ[idx]) occ[idx] = false; },
      aboardYawDelta: function () { return riding && riding.walk ? ab.yawD : 0; },   // host adds this to the look yaw so the view turns with the train
      seatYaw: function () {   // world facing of the occupied seat (host convention atan2(fx, fz)), or null
        if (!riding || !riding.walk || ab.seat < 0) return null;
        var sw = WALK.seats[ab.seat], fx = Math.sin(sw.yaw), fz = Math.cos(sw.yaw), th = riding.tr.cars[0].rotation.y, c = Math.cos(th), s = Math.sin(th);
        return Math.atan2(fz * c - fx * s, -fz * s - fx * c);
      },
      aboardInfo: function () {
        var on = !!(riding && riding.walk); _info.phase = on ? riding.phase : null; _info.seat = on ? ab.seat : -1;
        _info.kind = on && ab.seat >= 0 ? WALK.seats[ab.seat].kind : null; _info.x = ab.x; _info.y = ab.y; _info.z = ab.z;
        _info.side = on ? riding.side : 0; _info.doors = on ? riding.tr.doorOpen : 0; return _info;
      },
      update: function (t, dt) {
        api._frames++; dt = Math.min(dt || 0.016, 0.1);
        if (WALK && WALK.ticker) WALK.ticker.update(dt);   // smooth scroll + throttled real-data refresh
        corridorDoorsUpdate(dt);
        for (var bi = 0; bi < beacons.length; bi++) { beacons[bi].rot += dt * 0.9; beacons[bi].off += Math.sin(t * 1.6 + bi) * 0.02; } placeBeacons();
        for (var ti = 0; ti < trains.length; ti++) { var tr = trains[ti]; if (riding && riding.tr === tr) continue; tr.s += tr.dir * SPEED * dt / tr.r; placeTrain(tr); }
        if (riding && riding.walk) {
          var rw = riding; rw.t += dt;
          if (rw.phase === 'board') {
            doorsTo(rw.tr, 1, dt);
            if (inside()) rw.inT += dt;
            if (rw.inT > 1.5 || rw.t > 7) {   // aboard (or the 7 s all-aboard - alpha: nobody should stand on a platform wondering if the train works): doors shut, depart
              if (!inside()) { if (window.__toast) window.__toast('🚄 All aboard!'); ab.z = nearestDoorZ(rw.side); ab.x = 0; ab.y = WALK.cabin.floorY; }
              else if (Math.abs(ab.x) > WALK.cabin.halfW - 0.3) ab.x = (ab.x > 0 ? 1 : -1) * (WALK.cabin.halfW - 0.3);
              rw.phase = 'run'; rw.t = 0;
            }
          } else if (rw.phase === 'run') {
            doorsTo(rw.tr, 0, dt);
            var kk = Math.min(1, rw.t / rw.dur), ee = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
            rw.tr.s = rw.a0 + rw.da * ee; placeTrain(rw.tr);
            if (kk >= 1) { rw.phase = 'arrive'; rw.t = 0; rw.side = innerSide(rw.tr); if (window.__toast) window.__toast('🚉 ' + rw.dest.name + ' — doors open, step out onto the platform'); }
          } else if (rw.phase === 'arrive') {
            doorsTo(rw.tr, 1, dt);
            if (Math.abs(ab.x) > WALK.cabin.A + 0.6) { release(false); return; }   // walked out onto the platform
            if (rw.t > 45) { release(true); return; }
          }
          var yw = rw.tr.cars[0].rotation.y, yd = yw - ab.yawPrev; while (yd > Math.PI) yd -= 2 * Math.PI; while (yd < -Math.PI) yd += 2 * Math.PI;
          ab.yawD = yd; ab.yawPrev = yw;
          var _dtgt = ab.seat >= 0 ? Math.min(0.55, Math.max(0.1, 0.9 - (WALK.seats[ab.seat].y - WALK.cabin.floorY))) : 0;   // seated eye drop (m): cushion + torso vs standing eye
          ab.dropM += (_dtgt - ab.dropM) * Math.min(1, dt * 8);
          placePlayer();
        } else if (riding) {   // legacy camera-follow ride (downloaded GLB / capsule cars)
          var rd = riding; rd.t += dt; var k = Math.min(1, rd.t / rd.dur), e2 = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          rd.tr.s = rd.a0 + rd.da * e2; placeTrain(rd.tr);
          var lead = rd.tr.cars[0].position, ah = rd.tr.s + (rd.da >= 0 ? 0.08 : -0.08);
          window.__probeCam = { pos: [lead.x * 1.04, lead.y + 5 * PM, lead.z * 1.04], look: [Math.cos(ah) * R, DECK_Y, Math.sin(ah) * R] };
          if (k >= 1) { var P = window.__w3dDebug.playerPos; P.x = rd.dest.x; P.z = rd.dest.z; if (rd.dest.y != null) P.y = rd.dest.y; window.__probeCam = null; riding = null; if (window.__toast) window.__toast('🚉 Arrived: ' + rd.dest.name); if (typeof rd.dest.onArrive === 'function') try { rd.dest.onArrive(rd.dest); } catch (e) {} }
        }
      },
      _debug: { trains: trains, ab: ab, occ: function () { return occ; }, ok: function (x, z) { return !!WALK && ok(x, z); }, toWorld: toWorld, walkLayout: function () { return WALK; }, platY: PLAT_Y, gateBadge: gateBadge, gateGuarded: gateGuarded, gateLocked: gateLocked, gateHard: gateHard },
    };
    window.__worldTransit = api;
    return api;
  };
})();
