/* world-hoverpark-k40.js — the K40 HOVERSKATE PARK (owner 2026-10-23, refs image 58-64) replaces the v2 park's look and ride surfaces at the
 * PLAZA_SKATE spot: high wall-ride walls + stands, a drop-in tower with a glass ELEVATOR (E at its base / top), the drop ramp into a big bowl,
 * four ELECTRIC launch ramps (ride up one and the coils throw you high), speed pads, floating rings, grind rails.
 *   WorldHoverParkK40.attach({ THREE, GLTFLoader, scene, park (v2, kept for the race logic), T (terrain api), hover, U, anchor:{x,z} }) -> api
 * The v2 park group is hidden (its race gates/loop stay). Height profile = the Blender kit (tools/k37_landmarks_arctic.py park()).
 * ?park=v2 = the old park.
 */
(function (root) {
  'use strict';
  function attach(o) {
    if (typeof location !== 'undefined' && /[?&]park=v2\b/.test(location.search)) return null;
    var THREE = o.THREE, U = o.U || 7 / 1.8, T = o.T, A = o.anchor, th = Math.atan2(-A.x, -A.z), c = Math.cos(th), sn = Math.sin(th);
    var g0 = T.heightAt(A.x, A.z), S = { built: false };
    function local(x, z) { var dx = (x - A.x) / U, dz = (z - A.z) / U; var lx = dx * c - dz * sn, lz = dx * sn + dz * c; return [lx, -lz]; }   // -> Blender-local (bx, by)
    function world(bx, by) { var lx = bx, lz = -by; return { x: A.x + (lx * c + lz * sn) * U, z: A.z + (-lx * sn + lz * c) * U }; }
    var DOOR = { bx: 0, by: -150, w: 11, h: 9, corr: 42 };   // entry door on the city-facing wall (by<0 faces the city); corridor runs by -190..-148
    // SPECTATOR STANDS (2026-11-29, owner: hover skate seats for spectators like the racetrack):
    // four tiered arc grandstands (E/N/W/S) hugging the bowl bank crest (8 m at r48) so seated
    // sightlines clear the crest into the bowl — a stand on the flat ring behind the bank sees only
    // the bank wall (frame-verified). 4 rows on the bank's outer slope, rear stairs from the r67
    // walkway ring, seats face the bowl centre and register with WorldSit (racetrack standard:
    // world-race-kit VIEWING). The N arc leaves a centre gap for the drop ramp (|bx|<8.5, by>50).
    // Tier/stair heights are in prof() so standing/sitting height is real ground.
    var STAND = { rIn: 50.5, depth: 2, rows: 4, rise: 0.8, base: 9.2, floor: 0.4, stairOut: 66, halfSpan: 32 * Math.PI / 180, pitch: 1.7, centres: [0, Math.PI / 2, Math.PI, Math.PI * 1.5], aisles: [0, 21 * Math.PI / 180, -21 * Math.PI / 180] };
    function standTierY(row) { return STAND.base + row * STAND.rise; }
    function standArc(bx, by) {   // -> {row, aisle} on a stand tier, {stair:0..1} on rear stairs, else null
      var r = Math.hypot(bx, by); if (r < STAND.rIn || r > STAND.stairOut) return null;
      if (by > 50 && Math.abs(bx) < 8.5) return null;   // drop-ramp gap in the N stand
      var a = Math.atan2(by, bx);
      for (var ci = 0; ci < STAND.centres.length; ci++) {
        var d = ((a - STAND.centres[ci] + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        if (Math.abs(d) > STAND.halfSpan) continue;
        var aisle = STAND.aisles.some(function (al) { return Math.abs(d - al) * r < 1.1; });
        if (r >= STAND.rIn + STAND.depth * STAND.rows) return aisle ? { stair: (STAND.stairOut - r) / (STAND.stairOut - (STAND.rIn + STAND.depth * STAND.rows)) } : null;
        return { row: Math.floor((r - STAND.rIn) / STAND.depth), aisle: aisle, frac: ((r - STAND.rIn) % STAND.depth) / STAND.depth };
      }
      return null;
    }
    function standHeightAt(bx, by) {   // stand ground height (m), or -1 when not on a stand/stair
      var s = standArc(bx, by); if (!s) return -1;
      if (s.stair != null) { var n = Math.min(19, Math.floor(s.stair * 20)); return STAND.floor + (n + 1) / 20 * (standTierY(STAND.rows - 1) - STAND.floor); }
      if (!s.aisle) return standTierY(s.row);
      var prev = s.row === 0 ? STAND.base - STAND.rise : standTierY(s.row - 1);   // aisle sub-steps down each tier
      return prev + STAND.rise * (Math.floor(s.frac * 3) + 1) / 3;
    }
    function prof(bx, by) {   // metres above the park floor, or null outside
      if (Math.abs(bx - DOOR.bx) < DOOR.w / 2 && by < -148 && by >= -148 - DOOR.corr) return 0.4 * Math.min(1, Math.max(0, (by + 148 + DOOR.corr) / DOOR.corr));   // entry corridor: ground ramp up to the park floor at the door
      var r = Math.hypot(bx, by); if (r > 150) return null; var h = 0.4;
      if (r >= 34 && r < 48) h = Math.max(h, 8 * Math.pow((r - 34) / 14, 2)); else if (r >= 48 && r < 60) h = Math.max(h, 8 * (1 - (r - 48) / 12));
      if (Math.abs(bx) < 5 && by > 50 && by < 97) { var d = (97 - by) / 47; h = Math.max(h, 46 * (1 - d) * (1 - d)); }
      if (Math.abs(bx) < 9 && by >= 97 && by < 114) h = Math.max(h, 46.6);
      for (var k = 0; k < 4; k++) { var a = Math.PI / 4 + k * Math.PI / 2, u = bx * Math.cos(a) + by * Math.sin(a) - 88, v = -bx * Math.sin(a) + by * Math.cos(a);
        if (u > 0 && u < 24 && Math.abs(v) < 6) h = Math.max(h, 10 * Math.pow(u / 24, 2)); }
      var sh = standHeightAt(bx, by); if (sh >= 0) h = Math.max(h, sh);   // spectator tiers/stairs are real, walkable ground
      return h;
    }
    function heightAt(x, z) { var dx = x - A.x, dz = z - A.z, far = 205 * U; if (dx * dx + dz * dz > far * far) return null; var L = local(x, z), h = prof(L[0], L[1]); return h == null ? null : g0 + h * U; }   // squared-distance early-out: this runs on every terrain height query
    // hide the v2 park look (race logic keeps using its gates/loop)
    if (o.park && o.park.group) o.park.group.visible = false;
    // the hidden v2 stands must not stay sit-able: unregister their WorldSit points (K40 stands replace them)
    if (o.park && o.park.seats && root.WorldSit && root.WorldSit.unregister) o.park.seats.forEach(function (s) { root.WorldSit.unregister(s.id); });
    if (root.__parkDress && root.__parkDress.group) root.__parkDress.group.visible = false;
    if (T.setHeightExtra) T.setHeightExtra(heightAt);
    var loader = new o.GLTFLoader();
    // 2026-11-28 compression lane: kit is meshopt-compressed; decode via o.meshopt or a self-loaded decoder.
    if (o.meshopt) loader.setMeshoptDecoder(o.meshopt);
    else { var _mp = Promise.resolve().then(function () { return import('three/addons/libs/meshopt_decoder.module.js'); }).then(function (m) { return m.MeshoptDecoder; }).catch(function () { return null; }).then(function (d) { if (d && loader.setMeshoptDecoder) loader.setMeshoptDecoder(d); }); var _ol = loader.load.bind(loader); loader.load = function (u, ok, pr, er) { _mp.then(function () { _ol(u, ok, pr, er); }); }; }
    loader.load('/assets/kits/shaddai_hover_park_v01.glb?v=20261128a', function (gl) {
      var s = gl.scene; s.scale.setScalar(U); s.position.set(A.x, g0, A.z); s.rotation.y = th; s.name = 'hover-park-k40';
      s.traverse(function (m) { if (m.isMesh) { m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); } });
      // BUG 1 (2026-11-11, video df): the kit's pk_wall is a near-black metal
      // (base #212835, metalness 0.6, no emissive) and pk_floor is darker still
      // (#070c15). Vertical wall faces catch almost no light, so the 32 m
      // perimeter wall (r 150-174 m, 70% vertical faces, 374k m^2) rendered as
      // one giant black slab filling the view from the park / west approach.
      // Retint in place (code only, no binary GLB edit): lighter slate so the
      // wall reads as dark steel, low metalness so diffuse light shapes it,
      // and a faint blue emissive so it can never read void-black again.
      // Accent materials (pk_cyan/orange/violet/gold/white/glass) are untouched.
      s.traverse(function (m) {
        if (!m.isMesh || !m.material || !m.material.name) return;
        if (m.material.name === 'pk_wall') { m.material.color.set(0x7d8aa8); m.material.metalness = 0.15; m.material.roughness = 0.6; m.material.emissive.set(0x0e1830); m.material.emissiveIntensity = 0.9; }
        else if (m.material.name === 'pk_floor') { m.material.color.set(0x2e3642); m.material.metalness = 0.2; m.material.roughness = 0.85; }
      });
      o.scene.add(s); S.built = true; S.kit = s; cutDoorOpening(s); buildDoor();
    }, undefined, function (e) { console.warn('[park-k40]', e && e.message); });
    // ENTRY DOOR (2026-11-28): gold-trim arch + short tunnel through the perimeter wall + two sliding panels that open as you approach.
    // The tunnel lining covers the wall segment inside the doorway, so entry reads as a real door, not a clip through the wall.
    // Cut the doorway through the kit wall mesh (2026-11-28): the kit wall is one solid ring,
    // so the arch alone would face solid wall. Drop pk_wall triangles whose centroid sits in the
    // door sector (kit-local metres: |bx| < 6.2, by < -142, height < 10 m). The tunnel lining
    // covers the cut edges. No-op if the wall mesh or its index is missing.
    function cutDoorOpening(s) {
      try {
        s.updateMatrixWorld(true);
        s.traverse(function (m) {
          if (!m.isMesh || !m.material || m.material.name !== 'pk_wall' || !m.geometry || !m.geometry.index || !m.geometry.attributes.position) return;
          var pos = m.geometry.attributes.position, idx = m.geometry.index.array, keep = [], v = new THREE.Vector3(), c = new THREE.Vector3();
          var dw0 = world(DOOR.bx, DOOR.by), dl = s.worldToLocal(new THREE.Vector3(dw0.x, g0, dw0.z));
          var zOut = dl.z >= 0 ? 1 : -1;   // kit-local outward sign at the door (z = -by in this kit)
          var bx0 = dl.x - DOOR.w / 2 - 0.7, bx1 = dl.x + DOOR.w / 2 + 0.7;
          var bz0 = dl.z - 8 * zOut, bz1 = dl.z + 30 * zOut; if (bz0 > bz1) { var _t = bz0; bz0 = bz1; bz1 = _t; }
          var by1 = DOOR.h + 1;
          function inBox(p) { return p.x >= bx0 && p.x <= bx1 && p.z >= bz0 && p.z <= bz1 && p.y <= by1; }
          function segBox(a, b) {   // slab test: does segment a-b cross the door box?
            var t0 = 0, t1 = 1, axes = ['x', 'y', 'z'], los = [bx0, -1e9, bz0], his = [bx1, by1, bz1];
            for (var ai = 0; ai < 3; ai++) { var ax = axes[ai], d = b[ax] - a[ax];
              if (Math.abs(d) < 1e-9) { if (a[ax] < los[ai] || a[ax] > his[ai]) return false; }
              else { var ta = (los[ai] - a[ax]) / d, tb = (his[ai] - a[ax]) / d; if (ta > tb) { var tt = ta; ta = tb; tb = tt; } t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return false; } }
            return true;
          }
          var p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
          for (var t = 0; t + 2 < idx.length; t += 3) {
            var ps = [p0, p1, p2];
            for (var k = 0; k < 3; k++) { ps[k].fromBufferAttribute(pos, idx[t + k]); m.localToWorld(ps[k]); s.worldToLocal(ps[k]); }
            if (inBox(p0) || inBox(p1) || inBox(p2) || segBox(p0, p1) || segBox(p1, p2) || segBox(p2, p0)) continue;
            keep.push(idx[t], idx[t + 1], idx[t + 2]);
          }
          if (keep.length && keep.length < idx.length) { m.geometry.setIndex(keep); S.doorCutTris = (idx.length - keep.length) / 3; }
        });
      } catch (e) { console.warn('[park-k40] door cut', e && e.message); }
    }
    var doorOpen = 0, doorPanels = null, culled = false;
    function buildDoor() {
      var dw = world(DOOR.bx, DOOR.by), dw2 = world(DOOR.bx, DOOR.by - 10), yawOut = Math.atan2(dw2.x - dw.x, dw2.z - dw.z);
      var dg = new THREE.Group(); dg.name = 'park-entry-door'; dg.position.set(dw.x, g0, dw.z); dg.rotation.y = yawOut; dg.scale.setScalar(U);
      var obs = new THREE.MeshStandardMaterial({ color: 0x141c28, emissive: 0x0b3a2a, emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.4 });
      var gold = new THREE.MeshStandardMaterial({ color: 0xE8C45C, emissive: 0xE8C45C, emissiveIntensity: 0.45, metalness: 0.95, roughness: 0.25 });
      var lane = new THREE.MeshBasicMaterial({ color: 0x00FF9C });
      var dark = new THREE.MeshStandardMaterial({ color: 0x0a0f16, metalness: 0.4, roughness: 0.7, side: THREE.DoubleSide });
      function put(geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.matrixAutoUpdate = false; m.updateMatrix(); dg.add(m); return m; }
      put(new THREE.BoxGeometry(3.6, DOOR.h, 28), dark, -DOOR.w / 2 - 1.8, DOOR.h / 2, 10);
      put(new THREE.BoxGeometry(3.6, DOOR.h, 28), dark, DOOR.w / 2 + 1.8, DOOR.h / 2, 10);
      put(new THREE.BoxGeometry(DOOR.w + 7.2, 0.6, 28), dark, 0, DOOR.h + 0.3, 10);
      var ramp = put(new THREE.BoxGeometry(DOOR.w, 0.3, DOOR.corr + 4), obs, 0, 0.05, 20); ramp.rotation.x = Math.atan2(0.4, DOOR.corr); ramp.matrixAutoUpdate = true;
      put(new THREE.BoxGeometry(1.4, DOOR.h + 1.6, 1.4), obs, -DOOR.w / 2 - 0.7, (DOOR.h + 1.6) / 2, 24);
      put(new THREE.BoxGeometry(1.4, DOOR.h + 1.6, 1.4), obs, DOOR.w / 2 + 0.7, (DOOR.h + 1.6) / 2, 24);
      put(new THREE.BoxGeometry(DOOR.w + 3.4, 1.6, 1.8), gold, 0, DOOR.h + 1.2, 24);
      // readable park sign (2026-11-28): canvas texture on the arch beam, unlit so it reads day and night; one draw call, no new lights
      var signCv = document.createElement('canvas'); signCv.width = 1024; signCv.height = 160;
      var sx = signCv.getContext('2d');
      sx.fillStyle = '#0a0f16'; sx.fillRect(0, 0, 1024, 160);
      sx.strokeStyle = '#00FF9C'; sx.lineWidth = 6; sx.strokeRect(8, 8, 1008, 144);
      sx.fillStyle = '#E8C45C'; sx.font = '700 78px system-ui, sans-serif'; sx.textAlign = 'center'; sx.textBaseline = 'middle';
      sx.fillText('HOVER SKATE PARK', 512, 84);
      var signTex = new THREE.CanvasTexture(signCv); if ('colorSpace' in signTex && THREE.SRGBColorSpace) signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 4;
      var sign = put(new THREE.PlaneGeometry(DOOR.w + 3.2, 1.5), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }), 0, DOOR.h + 1.2, 25.0); sign.name = 'park-sign';
      // corridor guide strips (2026-11-28): reuse the existing lane material, hug the ramp slope; two draw calls, no new lights
      [-1, 1].forEach(function (sgn) { var gs = put(new THREE.BoxGeometry(0.35, 0.06, DOOR.corr + 2), lane, sgn * (DOOR.w / 2 - 0.6), 0.24, 20); gs.rotation.x = Math.atan2(0.4, DOOR.corr); gs.matrixAutoUpdate = true; gs.name = sgn < 0 ? 'park-guide-l' : 'park-guide-r'; });
      put(new THREE.BoxGeometry(0.35, DOOR.h, 0.35), lane, -DOOR.w / 2 - 0.7, DOOR.h / 2, 24.8);
      put(new THREE.BoxGeometry(0.35, DOOR.h, 0.35), lane, DOOR.w / 2 + 0.7, DOOR.h / 2, 24.8);
      put(new THREE.BoxGeometry(DOOR.w, 0.3, 0.3), lane, 0, DOOR.h + 0.35, 24.8);
      // ── VENUE ENTRY POLISH (2026-11-29 lane 09): arrival → viewing sequence. Venue only — no ride surfaces, no prices, no new lights
      // (emissive/basic materials only, same standard as the rest of the door). Local frame: +z = outward to the city, park floor y=0.4.
      var signIn = put(new THREE.PlaneGeometry(DOOR.w + 3.2, 1.5), sign.material, 0, DOOR.h + 1.2, 23.0); signIn.rotation.y = Math.PI; signIn.matrixAutoUpdate = true; signIn.name = 'park-sign-inner';   // inner face: the name reads from inside too (was outward-only)
      var ceil = put(new THREE.BoxGeometry(0.8, 0.08, 26), lane, 0, DOOR.h - 0.15, 10); ceil.name = 'park-tunnel-light';   // tunnel ceiling strip: the lining read near-black inside
      [-1, 1].forEach(function (sgn) { var wash = put(new THREE.BoxGeometry(0.06, 0.5, 26), lane, sgn * (DOOR.w / 2 - 0.04), 3.2, 10); wash.name = sgn < 0 ? 'park-tunnel-wash-l' : 'park-tunnel-wash-r'; });
      var thr = put(new THREE.BoxGeometry(DOOR.w, 0.07, 0.5), lane, 0, 0.44, 1); thr.name = 'park-threshold';   // door line on the park floor just inside the wall
      [-1, 1].forEach(function (sgn) { var fin = put(new THREE.SphereGeometry(0.55, 12, 10), gold, sgn * (DOOR.w / 2 + 0.7), DOOR.h + 2.1, 24); fin.name = sgn < 0 ? 'park-finial-l' : 'park-finial-r'; });   // arrival beacons on the arch posts
      var lampMat = new THREE.MeshBasicMaterial({ color: 0xE8C45C }); var lamp = put(new THREE.SphereGeometry(0.35, 12, 10), lampMat, 0, DOOR.h + 2.3, 24.9); lamp.name = 'park-door-lamp';   // real state: gold = closed, emerald = open (driven by the door tick below)
      // zone directory inside the mouth (right of the entry axis, angled to arrivals): every line is a built K40 feature, checked against prof()/railsWorld()
      var dirCv = document.createElement('canvas'); dirCv.width = 512; dirCv.height = 320; var dx2 = dirCv.getContext('2d');
      dx2.fillStyle = '#0a0f16'; dx2.fillRect(0, 0, 512, 320); dx2.strokeStyle = '#00FF9C'; dx2.lineWidth = 5; dx2.strokeRect(7, 7, 498, 306);
      dx2.fillStyle = '#E8C45C'; dx2.font = '700 34px system-ui, sans-serif'; dx2.textAlign = 'center'; dx2.fillText('HOVER SKATE PARK', 256, 52);
      dx2.fillStyle = '#d7ffe9'; dx2.font = '600 25px system-ui, sans-serif'; dx2.textAlign = 'left';
      ['BOWL — straight ahead', 'DROP TOWER + ELEVATOR — far side', 'ELECTRIC RAMPS — diagonals', 'WALL RIDE — perimeter wall', 'GRIND RAILS — park floor', 'VIEWING — behind the rails'].forEach(function (ln, li) { dx2.fillText(ln, 36, 108 + li * 36); });
      var dirTex = new THREE.CanvasTexture(dirCv); if ('colorSpace' in dirTex && THREE.SRGBColorSpace) dirTex.colorSpace = THREE.SRGBColorSpace; dirTex.anisotropy = 4;
      var dirG = new THREE.Group(); dirG.name = 'park-directory'; dirG.position.set(10.5, 0.4, -8); dirG.rotation.y = -0.42; dg.add(dirG);
      [-1.6, 1.6].forEach(function (px) { var dp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 0.3), obs); dp.position.set(px, 1.7, 0); dirG.add(dp); });
      var dirPanel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 0.15), dark); dirPanel.position.set(0, 2.2, 0); dirG.add(dirPanel);
      var dirSign = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 2.4), new THREE.MeshBasicMaterial({ map: dirTex, toneMapped: false })); dirSign.position.set(0, 2.2, 0.18); dirSign.name = 'park-directory-sign'; dirG.add(dirSign);
      // viewing apron + rails: standing zone inside the mouth, rails on its park edge (z=-16) with a centre gap for entry flow; bowl sightline straight ahead
      [-1, 1].forEach(function (sgn) {
        var cxr = sgn * 10;
        var top = put(new THREE.BoxGeometry(12, 0.18, 0.18), gold, cxr, 1.5, -16); top.name = sgn < 0 ? 'park-view-rail-l' : 'park-view-rail-r';
        put(new THREE.BoxGeometry(12, 0.1, 0.1), lane, cxr, 0.95, -16);
        [-5.8, 0, 5.8].forEach(function (ox) { put(new THREE.BoxGeometry(0.22, 1.1, 0.22), obs, cxr + ox, 0.95, -16); });
        put(new THREE.BoxGeometry(12, 0.05, 0.3), lane, cxr, 0.43, -16);
        var side = put(new THREE.BoxGeometry(0.3, 0.05, 12), lane, sgn * 16, 0.43, -10); side.name = sgn < 0 ? 'park-view-apron-l' : 'park-view-apron-r';
      });
      // rail + directory colliders (world units, park-dress pattern): rails are solid, the centre gap and apron stay walkable
      try {
        var WL = root.WORLD_LAYOUT;
        if (WL && WL.realmColliders) {
          var rCol = Math.max(1, Math.round(0.55 * U)), rDir = Math.max(1, Math.round(0.9 * U)), added = 0;
          [-16, -14, -12, -10, -8, -6, -4, 4, 6, 8, 10, 12, 14, 16].forEach(function (bx) { var wv = world(bx, DOOR.by + 16); WL.realmColliders.push({ x: Math.round(wv.x), z: Math.round(wv.z), r: rCol, label: 'parkview:rail' }); added++; });
          [9.2, 11.8].forEach(function (bx) { var wv = world(bx, DOOR.by + 8); WL.realmColliders.push({ x: Math.round(wv.x), z: Math.round(wv.z), r: rDir, label: 'parkview:directory' }); added++; });
          if (root.buildWorldCollision) root.buildWorldCollision(WL);
          S.venueColliders = added;
        }
      } catch (e) { console.warn('[park-k40] venue colliders', e && e.message); }
      var pgeo = new THREE.BoxGeometry(DOOR.w / 2 - 0.1, DOOR.h - 0.4, 0.5);
      var pl = new THREE.Mesh(pgeo, obs), pr = new THREE.Mesh(pgeo, obs);
      pl.position.set(-DOOR.w / 4, DOOR.h / 2, 23); pr.position.set(DOOR.w / 4, DOOR.h / 2, 23);
      var el = new THREE.Mesh(new THREE.BoxGeometry(0.3, DOOR.h - 0.6, 0.56), lane); el.position.x = DOOR.w / 4 - 0.2; pl.add(el);
      var er = new THREE.Mesh(new THREE.BoxGeometry(0.3, DOOR.h - 0.6, 0.56), lane); er.position.x = -DOOR.w / 4 + 0.2; pr.add(er);
      dg.add(pl); dg.add(pr); doorPanels = { l: pl, r: pr, g: dg, lampMat: lampMat };
      o.scene.add(dg); S.doorGroup = dg;
    }
    // SPECTATOR STANDS build (2026-11-29): tier platforms + instanced seats + rails + signs, in kit-local
    // metres (x=bx, z=-by) under the kit transform. Built synchronously so seats exist even if the GLB
    // kit is slow/missing. Seat count comes from the geometry loop (pitch 1.7 m, racetrack standard).
    var standSeats = [], standStats = { seats: 0, rows: STAND.rows, stands: STAND.centres.length, accessMaxRise: 0 };
    (function buildStands() {
      var sg = new THREE.Group(); sg.name = 'park-spectator-stands'; sg.position.set(A.x, g0, A.z); sg.rotation.y = th; sg.scale.setScalar(U);
      var tierMat = new THREE.MeshStandardMaterial({ color: 0x1c2530, emissive: 0x0b3a2a, emissiveIntensity: 0.55, metalness: 0.5, roughness: 0.4 });
      var trimMat = new THREE.MeshStandardMaterial({ color: 0xE8C45C, emissive: 0xE8C45C, emissiveIntensity: 0.45, metalness: 0.95, roughness: 0.25 });
      var laneMat = new THREE.MeshBasicMaterial({ color: 0x00FF9C });
      var tierXf = [], trimXf = [], railXf = [], postXf = [], seatXf = [], backXf = [], backCol = [], stairXf = [];
      // venue detail pass (additive): seat pedestals (cushions floated 0.36 m over the tier),
      // tier-tread tile seams, a front mid-rail + rear top-row rail. No seat/collision/height
      // changes; every new part is one instanced draw reusing the stand transforms/gaps.
      var pedestalXf = [], tileXf = [], rearRailXf = [], rearPostXf = [];
      var M4 = function (x, y, z, ry, sx, sy, sz) { return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz)); };
      var AISLES = STAND.aisles;
      STAND.centres.forEach(function (cen, ci) {
        var isN = ci === 1;
        for (var row = 0; row < STAND.rows; row++) {
          var rc = STAND.rIn + STAND.depth * (row + 0.5), top = standTierY(row);
          // tier platform: chord chunks of ~7.5 degrees, solid from the park floor to the tier top
          for (var ca = -STAND.halfSpan; ca < STAND.halfSpan; ca += 7.5 * Math.PI / 180) {
            var am = cen + ca + 3.75 * Math.PI / 180, bxm = Math.cos(am) * rc, bym = Math.sin(am) * rc;
            if (isN && Math.abs(bxm) < 8.5) continue;   // drop-ramp gap
            var chord = 2 * rc * Math.sin(3.75 * Math.PI / 180) + 0.06;
            tierXf.push(M4(bxm, (top + STAND.floor) / 2, -bym, am + Math.PI / 2, chord, top - STAND.floor, STAND.depth));
            trimXf.push(M4(Math.cos(am) * (rc - STAND.depth / 2 + 0.08), top + 0.05, -Math.sin(am) * (rc - STAND.depth / 2 + 0.08), am + Math.PI / 2, chord, 0.1, 0.16));
            // tread tile seams: radial grout strips at chunk joints + mid-chunk, so each tier
            // reads as laid floor tiles (CYON/MAGMA arena bar) instead of one plain slab
            [ca, ca + 3.75 * Math.PI / 180].forEach(function (ta) { var tm = cen + ta; tileXf.push(M4(Math.cos(tm) * rc, top + 0.02, -Math.sin(tm) * rc, tm + Math.PI / 2, 0.07, 0.04, STAND.depth - 0.35)); });
          }
          // seats along the row arc; alternate rows staggered half a pitch; aisles left open
          var step = STAND.pitch / rc, off = (row % 2) * step / 2;
          for (var sa = -STAND.halfSpan + step / 2 + off; sa <= STAND.halfSpan - step / 2 + 1e-6; sa += step) {
            var a2 = cen + sa, bx2 = Math.cos(a2) * rc, by2 = Math.sin(a2) * rc;
            if (isN && Math.abs(bx2) < 8.5) continue;
            var inAisle = AISLES.some(function (al) { return Math.abs(sa - al) * rc < 1.1; }); if (inAisle) continue;
            seatXf.push(M4(bx2, top + 0.45, -by2, a2 + Math.PI / 2, 1, 1, 1));
            pedestalXf.push(M4(bx2, top + 0.18, -by2, a2 + Math.PI / 2, 1, 1, 1));   // seat pedestal: tier top -> cushion underside
            backXf.push(M4(bx2 + Math.cos(a2) * 0.42, top + 0.85, -(by2 + Math.sin(a2) * 0.42), a2 + Math.PI / 2, 1, 1, 1));
            backCol.push(new THREE.Color(ci === 0 ? 0x1b6f86 : ci === 2 ? 0x8a2a5e : 0x1f7a5c));   // E=CYON slate, W=MAGMA slate, N/S keep the park green
            var wp = world(bx2, by2);
            standSeats.push({ id: 'hoverskate-stand-' + ci + '-r' + row + '-' + standSeats.length, x: wp.x, y: g0 + (top + 0.45) * U, z: wp.z, yaw: Math.atan2(A.x - wp.x, A.z - wp.z) });
          }
        }
        // front rail on the tier-0 edge (posts planted on the tier top), with gaps at the aisles
        for (var ra = -STAND.halfSpan; ra < STAND.halfSpan; ra += 7.5 * Math.PI / 180) {
          var rm = cen + ra + 3.75 * Math.PI / 180, rr2 = STAND.rIn + 0.3, bxr = Math.cos(rm) * rr2, byr = Math.sin(rm) * rr2;
          if (isN && Math.abs(bxr) < 8.5) continue;
          if (AISLES.some(function (al) { return Math.abs((ra + 3.75 * Math.PI / 180) - al) * rr2 < 1.3; })) continue;   // aisle entry gap
          railXf.push(M4(bxr, standTierY(0) + 0.95, -byr, rm + Math.PI / 2, 2 * rr2 * Math.sin(3.75 * Math.PI / 180), 0.09, 0.09));
          railXf.push(M4(bxr, standTierY(0) + 0.5, -byr, rm + Math.PI / 2, 2 * rr2 * Math.sin(3.75 * Math.PI / 180), 0.07, 0.07));   // front mid-rail, same aisle gaps
          var rr3 = STAND.rIn + STAND.depth * STAND.rows - 0.3;   // rear rail behind the top row, inside the fascia
          rearRailXf.push(M4(Math.cos(rm) * rr3, standTierY(STAND.rows - 1) + 0.95, -Math.sin(rm) * rr3, rm + Math.PI / 2, 2 * rr3 * Math.sin(3.75 * Math.PI / 180), 0.09, 0.09));
          rearRailXf.push(M4(Math.cos(rm) * rr3, standTierY(STAND.rows - 1) + 0.5, -Math.sin(rm) * rr3, rm + Math.PI / 2, 2 * rr3 * Math.sin(3.75 * Math.PI / 180), 0.07, 0.07));
          rearPostXf.push(M4(Math.cos(cen + ra) * rr3, standTierY(STAND.rows - 1) + 0.47, -Math.sin(cen + ra) * rr3, 0, 1, 0.95, 1));
          postXf.push(M4(Math.cos(cen + ra) * rr2, standTierY(0) + 0.47, -Math.sin(cen + ra) * rr2, 0, 1, 0.95, 1));
        }
        // rear access stairs at each aisle: 20 steps from the walkway ring (r66) to the top tier,
        // matching standHeightAt's stepped profile; aisle sub-steps continue down the tiers
        AISLES.forEach(function (al) {
          var aa = cen + al; if (isN && Math.abs(Math.cos(aa) * 60) < 8.5) return;
          for (var sn = 0; sn < 20; sn++) {
            var sr2 = STAND.stairOut - (sn + 0.5) * (STAND.stairOut - (STAND.rIn + STAND.depth * STAND.rows)) / 20;
            var sy2 = STAND.floor + (sn + 1) / 20 * (standTierY(STAND.rows - 1) - STAND.floor);
            stairXf.push(M4(Math.cos(aa) * sr2, sy2 - 0.15, -Math.sin(aa) * sr2, aa + Math.PI / 2, 2.2, 0.3, 0.42));
          }
          for (var srow = 0; srow < STAND.rows; srow++) for (var sub = 0; sub < 3; sub++) {
            var srr = STAND.rIn + STAND.depth * srow + STAND.depth * (sub + 0.5) / 3;
            var prevY = srow === 0 ? STAND.base - STAND.rise : standTierY(srow - 1);
            stairXf.push(M4(Math.cos(aa) * srr, prevY + STAND.rise * (sub + 1) / 3 - 0.12, -Math.sin(aa) * srr, aa + Math.PI / 2, 2.2, 0.24, STAND.depth / 3));
          }
        });
        // rear sign, readable from both sides (two planes back to back; a DoubleSide plane mirrors the text)
        var scv = document.createElement('canvas'); scv.width = 1024; scv.height = 160;
        var sx2 = scv.getContext('2d'); sx2.fillStyle = '#0a0f16'; sx2.fillRect(0, 0, 1024, 160);
        sx2.strokeStyle = '#00FF9C'; sx2.lineWidth = 6; sx2.strokeRect(8, 8, 1008, 144);
        sx2.fillStyle = '#E8C45C'; sx2.font = '700 84px system-ui, sans-serif'; sx2.textAlign = 'center'; sx2.textBaseline = 'middle';
        sx2.fillText('SPECTATORS', 512, 84);
        var stx = new THREE.CanvasTexture(scv); if ('colorSpace' in stx && THREE.SRGBColorSpace) stx.colorSpace = THREE.SRGBColorSpace; stx.anisotropy = 4;
        var sr3 = STAND.rIn + STAND.depth * STAND.rows + 0.4;
        [0, Math.PI].forEach(function (flip) {
          var sign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshBasicMaterial({ map: stx, toneMapped: false }));
          sign.position.set(Math.cos(cen) * sr3, standTierY(STAND.rows - 1) + 1.7, -Math.sin(cen) * sr3); sign.rotation.y = cen + Math.PI / 2 + flip; sign.name = 'stand-sign-' + ci; sg.add(sign);
        });
        [-5, 5].forEach(function (po) { var pm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 0.3), trimMat); var pa = cen + po / sr3; pm.position.set(Math.cos(pa) * sr3, standTierY(STAND.rows - 1) + 0.6, -Math.sin(pa) * sr3); pm.name = 'stand-sign-post'; sg.add(pm); });
      });
      // finish loop R2 building pass: rear fascia band + aisle nosing strips so the stands read as
      // a finished venue building from behind/above, on the same tier transforms. Seats unchanged.
      var fasciaXf = [], nosingXf = [];
      STAND.centres.forEach(function (cen2, ci2) {
        var fr = STAND.rIn + STAND.depth * STAND.rows + 0.12, ftop = standTierY(STAND.rows - 1);
        for (var fa = -STAND.halfSpan; fa < STAND.halfSpan; fa += 7.5 * Math.PI / 180) {
          var fm = cen2 + fa + 3.75 * Math.PI / 180;
          if (ci2 === 1 && Math.abs(Math.cos(fm) * fr) < 8.5) continue;
          fasciaXf.push(M4(Math.cos(fm) * fr, ftop + 0.55, -Math.sin(fm) * fr, fm + Math.PI / 2, 2 * fr * Math.sin(3.75 * Math.PI / 180) + 0.05, 1.1, 0.18));
        }
        AISLES.forEach(function (al2) { var na = cen2 + al2; if (ci2 === 1 && Math.abs(Math.cos(na) * 60) < 8.5) return;
          for (var nr = 0; nr < STAND.rows; nr++) { var nrr = STAND.rIn + STAND.depth * nr + 0.1; nosingXf.push(M4(Math.cos(na) * nrr, standTierY(nr) + 0.04, -Math.sin(na) * nrr, na + Math.PI / 2, 2.2, 0.08, 0.14)); } });
      });
      function inst(geo, mat, xf, name, colors) { var im = new THREE.InstancedMesh(geo, mat, Math.max(1, xf.length)); im.name = name; xf.forEach(function (m, i) { im.setMatrixAt(i, m); if (colors) im.setColorAt(i, colors[i]); }); im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); sg.add(im); return im; }
      inst(new THREE.BoxGeometry(1, 1, 1), tierMat, tierXf, 'stand-tiers');
      inst(new THREE.BoxGeometry(1, 1, 1), trimMat, fasciaXf, 'stand-rear-fascia');
      inst(new THREE.BoxGeometry(1, 1, 1), laneMat, nosingXf, 'stand-aisle-nosing');
      inst(new THREE.BoxGeometry(1, 1, 1), trimMat, trimXf, 'stand-row-trim');
      inst(new THREE.BoxGeometry(1, 1, 1), trimMat, railXf, 'stand-front-rail');
      inst(new THREE.BoxGeometry(0.1, 1, 0.1), trimMat, postXf, 'stand-rail-posts');
      inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x2b3644, emissive: 0x0a1420, emissiveIntensity: 0.4, metalness: 0.55, roughness: 0.35 }), tileXf, 'stand-tread-tiles');
      inst(new THREE.BoxGeometry(1, 1, 1), trimMat, rearRailXf, 'stand-rear-rail');
      inst(new THREE.BoxGeometry(0.1, 1, 0.1), trimMat, rearPostXf, 'stand-rear-rail-posts');
      inst(new THREE.BoxGeometry(0.95, 0.18, 0.85), new THREE.MeshStandardMaterial({ color: 0xe9ddc4, roughness: 0.5, metalness: 0.12 }), seatXf, 'stand-seat-cushions');
      inst(new THREE.BoxGeometry(0.2, 0.36, 0.5), new THREE.MeshStandardMaterial({ color: 0x141c28, metalness: 0.6, roughness: 0.4 }), pedestalXf, 'stand-seat-pedestals');
      inst(new THREE.BoxGeometry(0.95, 0.95, 0.16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.12, emissive: 0x06231a, emissiveIntensity: 0.3 }), backXf, 'stand-seat-backs', backCol);
      inst(new THREE.BoxGeometry(1, 1, 1), trimMat, stairXf, 'stand-access-steps');
      // walkway ring strip on the park floor behind the stands (access apron at the stair feet, r 67.5)
      var walk = new THREE.Mesh(new THREE.TorusGeometry(67.5, 0.14, 4, 128), laneMat); walk.rotation.x = Math.PI / 2; walk.position.y = STAND.floor + 0.06; walk.name = 'stand-walkway-ring'; sg.add(walk);
      o.scene.add(sg); S.stands = sg; S.seats = standSeats;
      standStats.seats = standSeats.length; standStats.tierChunks = tierXf.length; standStats.stairSteps = stairXf.length;
      standStats.pedestals = pedestalXf.length; standStats.treadTiles = tileXf.length; standStats.rearRailSegs = rearRailXf.length;
      // access continuity: walkway ring -> rear stairs (0.56 m steps) -> aisle sub-steps (0.27 m) -> every row
      standStats.accessMaxRise = (standTierY(STAND.rows - 1) - STAND.floor) / 20; standStats.topY = standTierY(STAND.rows - 1);
      if (root.WorldSit && root.WorldSit.register) standSeats.forEach(function (s) { root.WorldSit.register(s); });
    })();
    // LEAGUE DRESSING (2026-11-30, Israel: the R2 Shaddai Ball league arena is the visual bar —
    // neon CYON/MAGMA halves, glowing rim, grid floor, scoreboard presence, colored energy).
    // Presentation only: no ride surfaces, no ground changes, no new lights (emissive/basic
    // materials + one emissive-mapped floor, same standard as the door/stands). Kit-local
    // metres under the kit transform (x=bx, z=-by). The jumbotron shows REAL rider state
    // (speed / boost heat / last trick from the hover instance) — never invented scores.
    (function buildLeagueDress() {
      var dg2 = new THREE.Group(); dg2.name = 'park-league-dress'; dg2.position.set(A.x, g0, A.z); dg2.rotation.y = th; dg2.scale.setScalar(U);
      var goldB = new THREE.MeshBasicMaterial({ color: 0xE8C45C, toneMapped: false });
      var darkS = new THREE.MeshStandardMaterial({ color: 0x141c28, emissive: 0x0b3a2a, emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.45 });
      var M4 = function (x, y, z, ry, sx, sy, sz) { return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz)); };
      function inst2(geo, mat, xf, name, colors) { var im = new THREE.InstancedMesh(geo, mat, Math.max(1, xf.length)); im.name = name; xf.forEach(function (m, i) { im.setMatrixAt(i, m); if (colors) im.setColorAt(i, colors[i]); }); im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); dg2.add(im); return im; }
      // glowing gold rim lip on the bowl crest (league rim read)
      var lip = new THREE.Mesh(new THREE.TorusGeometry(48, 0.22, 8, 160), goldB); lip.rotation.x = Math.PI / 2; lip.position.y = 8.18; lip.name = 'league-rim-lip'; dg2.add(lip);
      // dashed team lanes on the bowl bank: CYON east, MAGMA west (league halves).
      // Dashes are laid ON the bank slope (basis from tangent/radial/normal) so they read
      // as painted neon lanes, not buried flat boxes.
      var laneXf = [], laneCol = [], CY = new THREE.Color(0x27E0FF), MG = new THREE.Color(0xFF3FA4);
      [44.5, 39.5].forEach(function (lr, ringI) {
        for (var li = ringI; li < 96; li += 2) { var la = 2 * Math.PI * li / 96, lbx = Math.cos(la) * lr, lby = Math.sin(la) * lr;
          var slope = 16 * (lr - 34) / 196;
          var Tv = new THREE.Vector3(-Math.sin(la), 0, -Math.cos(la));
          var Rv = new THREE.Vector3(Math.cos(la), slope, -Math.sin(la)).normalize();
          var Nv = new THREE.Vector3().crossVectors(Tv, Rv).normalize();
          var R2 = new THREE.Vector3().crossVectors(Nv, Tv).normalize();
          var lm = new THREE.Matrix4().makeBasis(Tv.multiplyScalar(4.2), Nv.clone().multiplyScalar(0.35), R2.multiplyScalar(1.4));
          lm.setPosition(lbx + Nv.x * 0.4, prof(lbx, lby) + 0.4, -lby + Nv.z * 0.4);
          laneXf.push(lm); laneCol.push(Math.cos(la) >= 0 ? CY : MG); }
      });
      inst2(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), laneXf, 'league-team-lanes', laneCol);
      // gold floor-edge ring where the flat floor meets the bank (league rim read at floor level)
      var fedge = new THREE.Mesh(new THREE.TorusGeometry(34, 0.14, 6, 128), goldB); fedge.rotation.x = Math.PI / 2; fedge.position.y = 0.52; fedge.name = 'league-floor-edge'; dg2.add(fedge);
      // grid floor with team halves + markings on the flat bowl floor (r<34)
      var fcv = document.createElement('canvas'); fcv.width = 1024; fcv.height = 1024; var fx2 = fcv.getContext('2d');
      function fpx(m) { return (m + 34) / 68 * 1024; }
      fx2.fillStyle = '#05070b'; fx2.fillRect(0, 0, 1024, 1024);
      fx2.fillStyle = 'rgba(39,224,255,0.10)'; fx2.fillRect(512, 0, 512, 1024); fx2.fillStyle = 'rgba(255,63,164,0.10)'; fx2.fillRect(0, 0, 512, 1024);
      // laid-tile detail (arena ref): 4 m checker clusters in each team colour + fine 2 m
      // grout under the main grid; deterministic, canvas-only, markings drawn over it below
      for (var tx4 = -32; tx4 < 32; tx4 += 4) for (var ty4 = -32; ty4 < 32; ty4 += 4) {
        if (Math.hypot(tx4 + 2, ty4 + 2) > 32 || ((tx4 / 4 + ty4 / 4) % 2 !== 0)) continue;
        fx2.fillStyle = tx4 >= 0 ? 'rgba(39,224,255,0.13)' : 'rgba(255,63,164,0.13)';
        fx2.fillRect(fpx(tx4) + 1, fpx(ty4) + 1, fpx(tx4 + 4) - fpx(tx4) - 2, fpx(ty4 + 4) - fpx(ty4) - 2);
      }
      fx2.strokeStyle = 'rgba(255,255,255,0.035)'; fx2.lineWidth = 1;
      for (var gf = -32; gf <= 32; gf += 2) { fx2.beginPath(); fx2.moveTo(fpx(gf), 0); fx2.lineTo(fpx(gf), 1024); fx2.stroke(); fx2.beginPath(); fx2.moveTo(0, fpx(gf)); fx2.lineTo(1024, fpx(gf)); fx2.stroke(); }
      fx2.strokeStyle = 'rgba(255,255,255,0.07)'; fx2.lineWidth = 1;
      for (var gg = -32; gg <= 32; gg += 4) { fx2.beginPath(); fx2.moveTo(fpx(gg), 0); fx2.lineTo(fpx(gg), 1024); fx2.stroke(); fx2.beginPath(); fx2.moveTo(0, fpx(gg)); fx2.lineTo(1024, fpx(gg)); fx2.stroke(); }
      fx2.strokeStyle = '#E8C45C'; fx2.lineWidth = 4; fx2.beginPath(); fx2.moveTo(512, 0); fx2.lineTo(512, 1024); fx2.stroke();
      fx2.beginPath(); fx2.arc(512, 512, (6 / 68) * 1024, 0, 6.283); fx2.stroke();
      // finish loop 2026-11-30: sacred centre detail — thin outer ring + 8 cardinal ticks (canvas only)
      fx2.lineWidth = 2; fx2.beginPath(); fx2.arc(512, 512, (7.6 / 68) * 1024, 0, 6.283); fx2.stroke();
      for (var tk = 0; tk < 8; tk++) { var ta = tk / 8 * 6.283, tr0 = (6.6 / 68) * 1024, tr1 = (7.6 / 68) * 1024; fx2.beginPath(); fx2.moveTo(512 + Math.cos(ta) * tr0, 512 + Math.sin(ta) * tr0); fx2.lineTo(512 + Math.cos(ta) * tr1, 512 + Math.sin(ta) * tr1); fx2.stroke(); }
      [[20, '#27E0FF'], [-20, '#FF3FA4']].forEach(function (sd) { fx2.strokeStyle = sd[1]; fx2.lineWidth = 5; fx2.beginPath(); fx2.arc(fpx(sd[0]), 512, (8 / 68) * 1024, 0, 6.283); fx2.stroke(); });
      fx2.textAlign = 'center'; fx2.fillStyle = '#E8C45C'; fx2.font = '900 54px system-ui, sans-serif'; fx2.fillText('SHADDAI', 512, 492);
      fx2.fillStyle = '#e8f6ff'; fx2.font = '700 34px system-ui, sans-serif'; fx2.fillText('H O V E R', 512, 540);
      fx2.font = '900 40px system-ui, sans-serif'; fx2.globalAlpha = 0.55; fx2.fillStyle = '#27E0FF'; fx2.fillText('CYON', fpx(17), 512); fx2.fillStyle = '#FF3FA4'; fx2.fillText('MAGMA', fpx(-17), 512); fx2.globalAlpha = 1;
      var ftex = new THREE.CanvasTexture(fcv); if ('colorSpace' in ftex && THREE.SRGBColorSpace) ftex.colorSpace = THREE.SRGBColorSpace; ftex.anisotropy = 4;
      var gfloor = new THREE.Mesh(new THREE.CircleGeometry(34, 72), new THREE.MeshStandardMaterial({ map: ftex, emissive: 0xffffff, emissiveMap: ftex, emissiveIntensity: 0.5, metalness: 0.4, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }));
      gfloor.rotation.x = -Math.PI / 2; gfloor.position.y = 0.47; gfloor.name = 'league-grid-floor'; dg2.add(gfloor);
      // banners over the stands (readable both sides)
      function bannerTex(text, color) { var bc = document.createElement('canvas'); bc.width = 1024; bc.height = 160; var bx2 = bc.getContext('2d');
        bx2.fillStyle = '#0a0f16'; bx2.fillRect(0, 0, 1024, 160); bx2.strokeStyle = color; bx2.lineWidth = 6; bx2.strokeRect(8, 8, 1008, 144);
        bx2.globalAlpha = 0.45; bx2.lineWidth = 2; bx2.strokeRect(20, 20, 984, 120); bx2.globalAlpha = 1;   // finish loop 2026-11-30: inner hairline + side diamonds
        bx2.fillStyle = color; [44, 980].forEach(function (dxp) { bx2.beginPath(); bx2.moveTo(dxp, 62); bx2.lineTo(dxp + 14, 80); bx2.lineTo(dxp, 98); bx2.lineTo(dxp - 14, 80); bx2.closePath(); bx2.fill(); });
        bx2.font = '900 72px system-ui, sans-serif'; bx2.textAlign = 'center'; bx2.textBaseline = 'middle'; bx2.fillText(text, 512, 84);
        var bt = new THREE.CanvasTexture(bc); if ('colorSpace' in bt && THREE.SRGBColorSpace) bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 4; return bt; }
      var rodXf = [];
      [['CYON', '#27E0FF', 0], ['HOVER SKATE PARK', '#00FF9C', Math.PI / 2], ['MAGMA', '#FF3FA4', Math.PI], ['SHADDAI HOVER LEAGUE', '#E8C45C', Math.PI * 1.5]].forEach(function (bn) {
        var btex = bannerTex(bn[0], bn[1]), br = 60.5, bxx = Math.cos(bn[2]) * br, byy = Math.sin(bn[2]) * br;
        [0, Math.PI].forEach(function (flip) { var bp = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.6), new THREE.MeshBasicMaterial({ map: btex, toneMapped: false })); bp.position.set(bxx, 13.4, -byy); bp.rotation.y = bn[2] + Math.PI / 2 + flip; bp.name = 'league-banner'; dg2.add(bp); });
        rodXf.push(M4(bxx, 14.85, -byy, bn[2] + Math.PI / 2, 18.6, 0.18, 0.18));   // door/window pass: finished banner rod over each sign
        rodXf.push(M4(bxx, 11.95, -byy, bn[2] + Math.PI / 2, 18.6, 0.14, 0.14));
      });
      inst2(new THREE.BoxGeometry(1, 1, 1), goldB, rodXf, 'league-banner-rods');
      // lighting rigs at the diagonals: truss towers + emissive lamp heads (visual rigs; scene lights do the lighting)
      var legXf = [], barXf = [], lampXf = [];
      [45, 135, 225, 315].forEach(function (deg) { var ra = deg * Math.PI / 180, rx = Math.cos(ra) * 63, ry2 = Math.sin(ra) * 63, txv = -Math.sin(ra), tzv = Math.cos(ra);
        [-1.3, 1.3].forEach(function (off) { legXf.push(M4(rx + txv * off, 7.9, -(ry2 + tzv * off), ra + Math.PI / 2, 0.35, 15, 0.35)); });
        barXf.push(M4(rx, 15.3, -ry2, ra + Math.PI / 2, 3.6, 0.4, 0.4));
        [-1.2, 0, 1.2].forEach(function (off) { lampXf.push(M4(rx + txv * off - Math.cos(ra) * 0.3, 14.7, -(ry2 + tzv * off - Math.sin(ra) * 0.3), ra + Math.PI / 2, 0.7, 0.5, 0.3)); }); });
      inst2(new THREE.BoxGeometry(1, 1, 1), darkS, legXf, 'league-rig-legs');
      inst2(new THREE.BoxGeometry(1, 1, 1), darkS, barXf, 'league-rig-bars');
      inst2(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xfff2c8, toneMapped: false }), lampXf, 'league-rig-lamps');
      // crowd in the stands: stacked-slice figures on a subset of real seats + glow sticks
      // (townsfolk dressing, static). Finish rework 2026-11-30: each figure is three stacked
      // slices — shade legs, side-tone torso, top-tone head — on the same proven seat
      // transforms, so the crowd stops reading as plain coloured blocks at close range.
      var crowdXf = [], legXf = [], legCol = [], torsoCol = [], headXf = [], headCol = [], stickXf = [], stickCol = [];
      var palE = [0x27E0FF, 0xE8C45C, 0xe9ddc4, 0x5a6a80], palW = [0xFF3FA4, 0xE8C45C, 0xe9ddc4, 0x5a6a80], palHead = [0xe8d8c0, 0xc9a17a, 0x8a5f3f];
      standSeats.forEach(function (st2, si) { if (si % 3 !== 0) return; var L2 = local(st2.x, st2.z), aa = Math.atan2(L2[1], L2[0]), yy = (st2.y - g0) / U + 0.35;
        var tc = new THREE.Color((L2[0] >= 0 ? palE : palW)[(si * 7) % 4]);
        crowdXf.push(M4(L2[0], yy, -L2[1], aa + Math.PI / 2, 1, 1, 1));
        legXf.push(M4(L2[0], yy - 0.28, -L2[1], aa + Math.PI / 2, 1, 1, 1)); legCol.push(tc.clone().multiplyScalar(0.5));
        torsoCol.push(tc);
        headXf.push(M4(L2[0], yy + 0.4, -L2[1], aa + Math.PI / 2, 1, 1, 1)); headCol.push(new THREE.Color(palHead[si % 3]));
        stickXf.push(M4(L2[0], yy + 0.85, -L2[1], aa, 1, 1, 1)); stickCol.push(new THREE.Color(si % 2 ? 0xE8C45C : 0xffffff)); });
      var crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 });
      inst2(new THREE.BoxGeometry(0.42, 0.34, 0.26), crowdMat, legXf, 'league-crowd-legs', legCol);
      inst2(new THREE.BoxGeometry(0.55, 0.38, 0.32), crowdMat, crowdXf.map(function (m, i) { var p = new THREE.Vector3().setFromMatrixPosition(m); var q = new THREE.Quaternion(); m.decompose(p, q, new THREE.Vector3()); return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 0.08, p.z), q, new THREE.Vector3(1, 1, 1)); }), 'league-crowd', torsoCol);
      inst2(new THREE.BoxGeometry(0.3, 0.26, 0.26), crowdMat, headXf, 'league-crowd-heads', headCol);
      inst2(new THREE.BoxGeometry(0.07, 0.55, 0.07), new THREE.MeshBasicMaterial({ toneMapped: false }), stickXf, 'league-glowsticks', stickCol);
      // jumbotron over the south stands, facing the bowl; screen = real rider state
      var jcv = document.createElement('canvas'); jcv.width = 1024; jcv.height = 576; var jx = jcv.getContext('2d');   // mobile readability 2026-11-30: 2x canvas, drawn in 512x288 logical units below
      var jtex = new THREE.CanvasTexture(jcv); if ('colorSpace' in jtex && THREE.SRGBColorSpace) jtex.colorSpace = THREE.SRGBColorSpace; jtex.anisotropy = 4;
      // finish rework 2026-11-30: jumbotron raised (centre 15.5 -> 21) so its lower third —
      // boost bar + trick line — clears the south banner and stand sign from bowl angles.
      var jframe = new THREE.Mesh(new THREE.BoxGeometry(26, 14.5, 0.6), darkS); jframe.position.set(0, 21, 62.4); jframe.name = 'league-jumbotron-frame'; dg2.add(jframe);
      var jscreen = new THREE.Mesh(new THREE.PlaneGeometry(25, 13.5), new THREE.MeshBasicMaterial({ map: jtex, toneMapped: false })); jscreen.position.set(0, 21, 62.05); jscreen.rotation.y = Math.PI; jscreen.name = 'league-jumbotron'; dg2.add(jscreen);
      [-9, 9].forEach(function (px2) { var post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 12, 0.5), darkS); post.position.set(px2, 8, 62.4); post.name = 'league-jumbotron-post'; dg2.add(post); });
      // door/window pass: gold trim frame on the jumbotron face (one instanced draw)
      inst2(new THREE.BoxGeometry(1, 1, 1), goldB, [M4(0, 28.4, 62.08, 0, 26.4, 0.35, 0.1), M4(0, 13.6, 62.08, 0, 26.4, 0.35, 0.1), M4(-13.1, 21, 62.08, 0, 0.35, 14.9, 0.1), M4(13.1, 21, 62.08, 0, 0.35, 14.9, 0.1)], 'league-jumbotron-trim');
      var jLast = '';
      function drawJumbo() {
        var hv = o.hover, st3 = hv && hv.state ? hv.state() : null, v = st3 ? Math.abs(st3.v || 0) : 0;
        var hot = Math.max(0, Math.min(1, (v - 14) / 6)), trick = S.lastTrick || 'RIDE THE BOWL';
        var key = v.toFixed(1) + '|' + hot.toFixed(2) + '|' + trick; if (key === jLast) return; jLast = key;
        jx.setTransform(2, 0, 0, 2, 0, 0);
        jx.fillStyle = '#060a12'; jx.fillRect(0, 0, 512, 288); jx.strokeStyle = '#E8C45C'; jx.lineWidth = 5; jx.strokeRect(6, 6, 500, 276);
        jx.fillStyle = '#FF3FA4'; jx.fillRect(6, 6, 8, 276); jx.fillStyle = '#27E0FF'; jx.fillRect(498, 6, 8, 276);   // finish loop 2026-11-30: MAGMA/CYON league edge bars (matches floor halves: magenta west, cyan east)
        jx.textAlign = 'center'; jx.fillStyle = '#E8C45C'; jx.font = '900 34px system-ui, sans-serif'; jx.fillText('HOVER SKATE PARK', 256, 52);
        jx.fillStyle = '#e8f6ff'; jx.font = '900 84px system-ui, sans-serif'; jx.fillText(v.toFixed(1), 256, 150);
        jx.font = '700 24px system-ui, sans-serif'; jx.fillStyle = '#9fd8ff'; jx.fillText('METRES / SECOND', 256, 178);
        jx.font = '700 20px system-ui, sans-serif'; jx.fillStyle = '#c7dcee'; jx.fillText('BOOST HEAT', 256, 200);
        jx.fillStyle = '#1b2230'; jx.fillRect(96, 208, 320, 18); jx.fillStyle = hot > 0.05 ? '#E8C45C' : '#27E0FF'; jx.fillRect(96, 208, 320 * Math.max(0.04, hot), 18);
        jx.fillStyle = 'rgba(6,10,18,0.85)'; for (var sg = 1; sg < 8; sg++) jx.fillRect(96 + sg * 40 - 1, 208, 2, 18);
        jx.fillStyle = '#e8f6ff'; jx.font = '800 26px system-ui, sans-serif'; jx.fillText(trick.toUpperCase(), 256, 260);
        jtex.needsUpdate = true;
      }
      drawJumbo(); S.jumbo = { draw: drawJumbo };
      try { if (o.hover && o.hover.onTrick) o.hover.onTrick(function (e) { if (e && e.name) S.lastTrick = e.name; }); } catch (e) { /* trick feed optional */ }
      o.scene.add(dg2); S.dress = dg2;
      S.league = { rimLip: true, lanes: laneXf.length, banners: 4, rigs: 4, crowd: crowdXf.length, jumbotron: true };
    })();
    // distance cull + door animation, one 200 ms tick: far away the whole park (kit + door) draws nothing
    var CULL_R = 330;
    setInterval(function () {
      var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P || !S.built) return;
      var dist = Math.hypot(P.x - A.x, P.z - A.z) / U, want = dist > CULL_R;
      if (want !== culled) { culled = want; if (S.kit) S.kit.visible = !culled; if (S.doorGroup) S.doorGroup.visible = !culled; if (S.stands) S.stands.visible = !culled; if (S.dress) S.dress.visible = !culled; }
      if (culled || !doorPanels) return;
      if (S.jumbo) S.jumbo.draw();   // jumbotron follows real rider state (redraws only on change)
      var dw = world(DOOR.bx, DOOR.by - 12), near = Math.hypot(P.x - dw.x, P.z - dw.z) / U < 16;
      doorOpen += ((near ? 1 : 0) - doorOpen) * 0.35; if (doorOpen < 0.001) doorOpen = 0; if (doorOpen > 0.999) doorOpen = 1;
      if (doorPanels.lampMat) doorPanels.lampMat.color.setHex(doorOpen > 0.5 ? 0x00FF9C : 0xE8C45C);   // venue lamp follows the real door state
      var slide = doorOpen * (DOOR.w / 2 + 0.6);
      doorPanels.l.position.x = -DOOR.w / 4 - slide; doorPanels.r.position.x = DOOR.w / 4 + slide;
    }, 200);
    // wall-ride: the inner face of the 150 m wall as 48 segments, 0-20 m
    if (o.hover && o.hover.wallride) { var W = []; for (var i = 0; i < 48; i++) { var a0 = 2 * Math.PI * i / 48, a1 = 2 * Math.PI * (i + 1) / 48, p0 = world(Math.cos(a0) * 149.6, Math.sin(a0) * 149.6), p1 = world(Math.cos(a1) * 149.6, Math.sin(a1) * 149.6);
      W.push({ x0: p0.x, z0: p0.z, x1: p1.x, z1: p1.z, y0: g0, y1: g0 + 20 * U }); } o.hover.wallride.setWalls(W); }
    // grind rails (2026-11-28 grind polish lane): the kit's two gold rails (tools/k37_landmarks_arctic.py park(): box at bx=+-70, by=-37..-3, top 1.5 m over the kit base) were advertised but never wired, so they could not be ground. K40 replaces the v2 look/surfaces at this anchor, so its rails replace the v2 rails in the moves system (same host pattern as world-main bootRace: hover.moves.setRails(park.railsWorld())).
    function railsWorld() { var y = g0 + 1.5 * U; return [-70, 70].map(function (bx) { var a = world(bx, -37), b = world(bx, -3); return { x0: a.x, z0: a.z, x1: b.x, z1: b.z, y: y }; }); }   // y = TOP of the rail (HoverboardMoves locks the board origin to y)
    if (o.hover && o.hover.moves) o.hover.moves.setRails(railsWorld());
    // ELEVATOR: E at the glass shaft base (13, 105) -> the drop deck (0, 105); E on the deck -> back down
    var base = world(13, 99), top = world(0, 108);
    addEventListener('keydown', function (e) {
      if (e.code !== 'KeyE' || e.repeat) return; var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P) return;
      var dB = Math.hypot(P.x - base.x, P.z - base.z) / U, dT = Math.hypot(P.x - top.x, P.z - top.z) / U, up = dB < 6, down = dT < 7 && P.y > g0 + 30 * U; if (!up && !down) return;
      e.stopImmediatePropagation(); e.preventDefault(); var to = up ? top : base; P.x = to.x; P.z = to.z; P.y = g0 + (up ? 46.6 : 0.4) * U;
      var say = (root.Navi && root.Navi.toast) || root.__toast; if (say) say(up ? 'Elevator ▲ Drop deck - ride the ramp into the bowl' : 'Elevator ▼ Park floor');
    }, true);
    // ELECTRIC RAMPS + SPEED PADS: launch off a ramp lip (u > 20 m, moving outward) and get thrown high; speed pads add a burst
    var cool = 0;
    setInterval(function () {
      if (culled) return; var hv = o.hover, st = hv && hv.isRiding && hv.isRiding() && hv.state && hv.state(); if (!st) return; cool = Math.max(0, cool - 0.05);
      var L = local(st.x, st.z), bx = L[0], by = L[1];
      for (var k = 0; k < 4; k++) { var a = Math.PI / 4 + k * Math.PI / 2, u = bx * Math.cos(a) + by * Math.sin(a) - 88, v = -bx * Math.sin(a) + by * Math.cos(a);
        if (u > 20 && u < 25 && Math.abs(v) < 6 && !st.air && cool <= 0 && st.v > 6) { st.vy = 22 * U; st.air = true; st.airT = 0; cool = 1.5; var say = root.__toast; if (say) say('⚡ Electric launch!'); } }
      for (var j = 0; j < 8; j++) { var b = 2 * Math.PI * j / 8 + Math.PI / 8; if (Math.hypot(bx - Math.cos(b) * 75, by - Math.sin(b) * 75) < 4 && cool <= 0) { st.v = Math.min((st.v || 0) * 1.5 + 4, 40); cool = 1; } }
    }, 50);
    root.__parkK40 = { heightAt: heightAt, local: local, world: world, railsWorld: railsWorld, state: S, seats: standSeats, standStats: standStats, league: S.league || null, standHeightAt: standHeightAt, door: function () { return { bx: DOOR.bx, by: DOOR.by, open: +doorOpen.toFixed(2), culled: culled, cutTris: S.doorCutTris || 0, venueColliders: S.venueColliders || 0 }; } };
    return root.__parkK40;
  }
  root.WorldHoverParkK40 = { attach: attach };
})(typeof window !== 'undefined' ? window : globalThis);
