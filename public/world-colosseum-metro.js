/* world-colosseum-metro.js — Colosseum UNDERGROUND STATION (plan phase 5), connects the arena to the maglev ring.
 *
 *   ColosseumMetro.attach(THREE, arena)   (called by world-colosseum.js once the arena api exists)
 *   Layout (arena-local metres): a 100 x 24 m platform hall EAST of the lobby (arena.metro = { x0,x1,z0,z1, lobbyPad, metroPad, platform }).
 *   Only the near platform strip is walkable (arena.hLocal returns 0 there; the track trench is solid = 999), so collision needs no new system.
 *   ELEVATOR: lobby pad <-> platform pad, press E within 3 m (fade, no loading).
 *   TRAIN: registers window.__worldTransitApi.addStation({ id:'colosseum', underground:true, ... }) once the ring exists AND the station is unlocked
 *          (same rule as the dashboard Ring Train widget: localStorage shd_dist_visited >= 3 OR you own a room). Arriving by train drops you on the platform
 *          inside the arena (interiors.enter('COLOSSEUM') then place on the platform). Board = walk to the platform edge and use the ring train as usual.
 *   The arrival board shows ACTIVE / LOCKED / UNAVAILABLE from the real transit registry (no invented countdowns).
 *   REEF LINE (2026-12-16, Izzo: direct Colosseum tunnel -> Reef glass waterway; SIM/held-local until Izzo approves):
 *          a signed glass-tunnel portal + live board at the platform's east end. E at the portal rides DIRECTLY to
 *          window.__reefAnchor (Reef City) — no bazaar/ring hop. Same unlock rule as the ring train. The bazaar
 *          Undersea Line's trainRide is a closure inside world-underground-bazaar.js build() and is not reachable
 *          from here, so the ride reuses the reachable tunnel-line cutscene (WorldCutsceneTravel.travelTo('reef'),
 *          the water-tunnel cutscene whose reef arrival the bazaar line also targets); if that is unavailable the
 *          smallest honest equivalent runs: the same fade ride the elevator/bazaar fade lines use, exiting the
 *          arena interior and placing the player on the reef anchor. Fail-closed: locked, or anchor missing/invalid
 *          = no move and an honest board/toast (no fake service claim, no Harbor fallback, no price/toll invented).
 *   Everything is code-built, tiny, and only ticks while the arena is visible.
 */
(function () {
  'use strict';
  function unlocked() {
    try {
      var v = Number(localStorage.getItem('shd_dist_visited') || 0), uid = localStorage.getItem('shd_uid') || '';
      var city = JSON.parse(localStorage.getItem('shaddai.city') || '[]');
      var has = city.some(function (p) { return p.rooms && p.rooms.some(function (r) { return r.owner === uid; }); });
      return v >= 3 || has || /[?&]metro=1/.test(location.search);
    } catch (e) { return /[?&]metro=1/.test(location.search); }
  }
  // Reef Line gate (pure, test-pinned): direct destination is the reef anchor itself; anything
  // short of unlocked + a finite anchor is fail-closed with an honest message and no destination.
  function reefAnchorValid(a) { return !!a && Number.isFinite(a.x) && Number.isFinite(a.z); }
  function reefLineDecision(o) {
    o = o || {};
    if (!o.unlocked) return { allow: false, mode: 'locked', dest: null, msg: 'Reef Line locked — visit 3 districts or own a room (same rule as the Ring Line).' };
    if (!reefAnchorValid(o.anchor)) return { allow: false, mode: 'no-anchor', dest: null, msg: 'Reef Line unavailable — Reef City anchor not loaded yet. No service claim.' };
    return { allow: true, mode: o.cutscene ? 'cutscene' : 'fade', dest: { x: o.anchor.x, z: o.anchor.z }, msg: 'Reef Line — through the glass tunnel to Reef City' };
  }
  function attach(THREE, arena) {
    var M = arena.metro, root = arena.root, U = arena.dims.U, X0 = arena.origin.x - 0, Z0 = 0;
    // arena.origin.x == X0 (island x); local metres -> world: x = X0 + lx*U, z = Z0 + lz*U
    var g = new THREE.Group(); g.name = 'colosseum-metro'; root.add(g);
    var W = M.x1 - M.x0, D = M.z1 - M.z0, H = 8;
    function mat(c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.75, metalness: 0.2 }, o || {})); }
    var mTile = mat(0x2a2f38, { emissive: 0x141a22, emissiveIntensity: 1 }), mWall = mat(0x2b3860, { emissive: 0x17224a, emissiveIntensity: 0.9 }), mTrim = mat(0x00d4ff, { emissive: 0x00d4ff, emissiveIntensity: 1.4 }), mGold = mat(0xe8c45c, { emissive: 0xe8c45c, emissiveIntensity: 0.5 }),
      mRail = mat(0x9aa3ad, { metalness: 0.9, roughness: 0.3 }), mCar = mat(0xdfe6ee, { metalness: 0.6, roughness: 0.35 }), mWin = mat(0x0a1a22, { emissive: 0x66f0ff, emissiveIntensity: 0.7 }),
      mLight = mat(0xffffff, { emissive: 0xfff3d0, emissiveIntensity: 1.2 }), mDark = mat(0x07090c), mGlass = mat(0x0f2a30, { emissive: 0x00d4ff, emissiveIntensity: 0.25, transparent: true, opacity: 0.55 });
    function box(w, h, d, m, x, y, z) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; }
    var cx = (M.x0 + M.x1) / 2, cz = (M.z0 + M.z1) / 2, pz1 = M.z0 + M.platform;
    // floor (platform tiles) + trench + ceiling + walls
    var _shell0 = g.children.length;   // code hall shell [floor .. rails] - replaced by the Blender K9 hall when it loads
    var tc = document.createElement('canvas'); tc.width = tc.height = 256; var t = tc.getContext('2d'); t.fillStyle = '#2a2f38'; t.fillRect(0, 0, 256, 256); t.strokeStyle = '#3b4250'; t.lineWidth = 3; t.strokeRect(0, 0, 256, 256); t.strokeStyle = '#e8c45c'; t.lineWidth = 6; t.beginPath(); t.moveTo(0, 246); t.lineTo(256, 246); t.stroke();
    var tex = new THREE.CanvasTexture(tc); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(W / 4, M.platform / 4); tex.colorSpace = THREE.SRGBColorSpace;
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(W, M.platform), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.25, emissive: 0x2a3140, emissiveMap: tex, emissiveIntensity: 0.55 })); floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, M.z0 + M.platform / 2); g.add(floor);
    box(W, 0.2, D - M.platform, mDark, cx, -1.1, pz1 + (D - M.platform) / 2);                            // trench bed
    box(W, 0.3, D, mWall, cx, H + 0.15, cz);                                                             // ceiling
    box(W + 1.6, 0.6, 0.6, mGold, cx, H + 0.6, M.z0 - 0.8); box(W + 1.6, 0.6, 0.6, mGold, cx, H + 0.6, M.z1 + 0.8); box(0.6, 0.6, D + 1.6, mGold, M.x0 - 0.8, H + 0.6, cz); box(0.6, 0.6, D + 1.6, mGold, M.x1 + 0.8, H + 0.6, cz); box(W + 1.2, 0.25, 0.3, mTrim, cx, H + 1.05, M.z0 - 0.6); box(W + 1.2, 0.25, 0.3, mTrim, cx, H + 1.05, M.z1 + 0.6); box(0.3, 0.25, D + 1.2, mTrim, M.x0 - 0.6, H + 1.05, cz); box(0.3, 0.25, D + 1.2, mTrim, M.x1 + 0.6, H + 1.05, cz);   // gold cornice + cyan cap: reads as a building, not a black box
    box(W, H, 0.6, mWall, cx, H / 2, M.z0 - 0.3); box(W, H, 0.6, mWall, cx, H / 2, M.z1 + 0.3);         // long walls
    box(0.6, H, D, mWall, M.x0 - 0.3, H / 2, cz); box(0.6, H, D, mWall, M.x1 + 0.3, H / 2, cz);          // end walls
    box(W, 0.3, 0.3, mGold, cx, 0.02, pz1 - 0.3); box(W, 0.12, 0.4, mTrim, cx, H - 0.1, M.z0 + 0.4);   // platform edge strip + cyan cove
    for (var x = M.x0 + 6; x < M.x1 - 4; x += 8) box(3.2, 0.12, 1.0, mLight, x, H - 0.05, pz1 - 4);   // ceiling light strips
    for (var p = M.x0 + 12; p < M.x1 - 6; p += 14) box(1.0, H, 1.0, mWall, p, H / 2, pz1 + 3.6);         // pillars in the trench zone
    var _shell1 = g.children.length;   // the code rails below stay: the metro train runs on them
    [pz1 + 2.2, pz1 + 5.0].forEach(function (rz) { box(W, 0.14, 0.14, mRail, cx, -0.6, rz); box(W, 0.5, 0.5, mTrim, cx, -0.9, rz); });   // rails + glow guide
    // BLENDER K9 METRO HALL (shaddai_transit_kit_v01.glb, metro_hall_100m: same 100 x 24 x 8 m box, origin = hall centre on the platform floor,
    // kit +Y = the z0 side). On load the code shell (floor, walls, ceiling, frame, pillars, light strips) hides; rails, boards, elevator and train stay.
    var LC = window.__GLTFLoaderClass;
    if (LC && !/[?&]metrokit=0/.test(location.search)) new LC().load('/assets/kits/shaddai_transit_kit_v01.glb', function (gl) {
      var hall = gl.scene.getObjectByName('metro_hall_100m'); if (!hall || !g.parent) return;
      hall = hall.clone(true); hall.position.set(cx, 0, cz); hall.rotation.set(0, 0, 0); hall.name = 'colosseum-metro-k9';
      var kr = hall.getObjectByName('metro_hall_rails'); if (kr) kr.visible = false;   // kit's twin tracks sit off the code train's line (code rails kept)
      for (var k = _shell0; k < _shell1; k++) if (g.children[k]) g.children[k].visible = false;
      g.add(hall); arena.metroKit = hall;
    }, undefined, function () { console.warn('[colosseum-metro] K9 hall missing, code hall kept'); });
    // parked maglev (3 cars) on the track, doors toward the platform
    for (var c = 0; c < 3; c++) { var carx = M.x0 + 40 + c * 19; box(18, 3.4, 3.8, mCar, carx, 1.2, pz1 + 3.7); box(15, 1.1, 0.06, mWin, carx, 2.0, pz1 + 1.78); box(2.4, 2.6, 0.08, mGlass, carx, 1.3, pz1 + 1.76); }
    // benches
    for (var b = 0; b < 6; b++) box(2.4, 0.5, 0.7, mTile, M.x0 + 18 + b * 13, 0.3, M.z0 + 1.2);
    // name board + arrival board (canvas textures)
    function boardTex(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; var tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return { c: c, x: c.getContext('2d'), tex: tx }; }
    var name = boardTex(1024, 160); name.x.fillStyle = '#070b12'; name.x.fillRect(0, 0, 1024, 160); name.x.strokeStyle = '#e8c45c'; name.x.lineWidth = 6; name.x.strokeRect(6, 6, 1012, 148);
    name.x.fillStyle = '#e8c45c'; name.x.font = '700 76px Georgia, serif'; name.x.textAlign = 'center'; name.x.textBaseline = 'middle'; name.x.fillText('COLOSSEUM  UNDERGROUND', 512, 84); name.tex.needsUpdate = true;
    var nb = new THREE.Mesh(new THREE.PlaneGeometry(22, 3.4), new THREE.MeshBasicMaterial({ map: name.tex })); nb.position.set(cx, 5.2, M.z0 + 0.05); g.add(nb);
    var ab = boardTex(768, 256), abMesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ map: ab.tex })); abMesh.position.set(M.x0 + 34, 5.6, M.z0 + 0.06); g.add(abMesh);
    var abMesh2 = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ map: ab.tex })); abMesh2.position.set(M.x0 + 70, 5.6, M.z0 + 0.06); g.add(abMesh2);   // same live board repeated east of the name board, readable from the arrival point
    var abLast = '', abState = { state: 'unavailable', line1: '', line2: '', line3: '', checked: '' };
    function boardClock() { var d = new Date(); function p(n) { return (n < 10 ? '0' : '') + n; } return p(d.getHours()) + ':' + p(d.getMinutes()); }
    function drawBoard() {
      // Honest board: ACTIVE only while this stop is actually registered with the ring transit.
      // No invented countdowns: LOCKED shows the real unlock rule, no registry = UNAVAILABLE.
      var on = unlocked(), hasApi = !!(window.__worldTransitApi && window.__worldTransitApi.addStation);
      var st = !on ? 'locked' : (bootState.registered ? 'active' : 'unavailable');
      var line1 = st === 'active' ? 'RING LINE · ACTIVE' : st === 'locked' ? 'RING LINE · LOCKED' : 'RING LINE · UNAVAILABLE';
      var line2 = st === 'active' ? 'Colosseum Underground is a ring stop' : st === 'locked' ? 'visit 3 districts or own a room' : (hasApi ? 'registering this stop…' : 'ring transit offline');
      var line3 = st === 'active' ? 'press E at the platform edge to ride' : st === 'locked' ? 'the elevator still runs — E at the cab' : 'no service claim — try the elevator';
      var checked = boardClock(), key = st + '|' + checked; if (key === abLast) return; abLast = key;
      abState = { state: st, line1: line1, line2: line2, line3: line3, checked: checked };
      var x = ab.x, col = st === 'active' ? '#00d4ff' : st === 'locked' ? '#ff5a6e' : '#9fb3a8';
      x.fillStyle = '#05080e'; x.fillRect(0, 0, 768, 256); x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(6, 6, 756, 244);
      x.textAlign = 'center';
      x.fillStyle = col; x.font = '700 44px monospace'; x.fillText(line1, 384, 66);
      x.fillStyle = '#e8f6ff'; x.font = '600 30px monospace'; x.fillText(line2, 384, 132); x.fillText(line3, 384, 178);
      x.fillStyle = '#8fa79a'; x.font = '400 22px monospace'; x.fillText('source: ring transit registry · checked ' + checked, 384, 224);
      ab.tex.needsUpdate = true;
    }
    // wayfinding: hanging signs so an arrival can find the elevator and the boarding edge without guessing
    function hangSign(text, x, y, z, alongX) {
      var st2 = boardTex(1024, 192); st2.x.fillStyle = '#05080e'; st2.x.fillRect(0, 0, 1024, 192); st2.x.strokeStyle = '#e8c45c'; st2.x.lineWidth = 6; st2.x.strokeRect(6, 6, 1012, 180);
      st2.x.fillStyle = '#00d4ff'; st2.x.font = '700 58px monospace'; st2.x.textAlign = 'center'; st2.x.textBaseline = 'middle'; st2.x.fillText(text, 512, 100); st2.tex.needsUpdate = true;
      var m = new THREE.MeshBasicMaterial({ map: st2.tex });
      box(alongX ? 0.12 : 6.4, 1.3, alongX ? 6.4 : 0.12, mDark, x, y, z);
      var offs = alongX ? [[0.08, Math.PI / 2], [-0.08, -Math.PI / 2]] : [[0.08, 0], [-0.08, Math.PI]];
      offs.forEach(function (o) { var p = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.16), m); if (alongX) { p.position.set(x + o[0], y, z); p.rotation.y = o[1]; } else { p.position.set(x, y, z + o[0]); p.rotation.y = o[1]; } g.add(p); });
      box(0.08, H - y - 0.6, 0.08, mRail, x, (H + y + 0.65) / 2, z);
    }
    hangSign('ELEVATOR · COLOSSEUM LOBBY', M.x0 + 26, 4.3, M.z0 + 4.5, true);
    hangSign('RING TRAIN · PRESS E TO RIDE', cx, 4.3, pz1 - 0.7, false);
    // elevator cabs (lobby side + platform side): glass box, glowing ring pad, "METRO" sign
    function elevator(px, pz, faceX, label) {
      var cab = new THREE.Group(); cab.position.set(px, 0, pz); g.add(cab);
      var m = function (w, h, d, mt, x, y, z) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt); b.position.set(x, y, z); cab.add(b); };
      m(3.4, 0.2, 3.4, mGold, 0, 0.1, 0); m(3.4, 0.2, 3.4, mWall, 0, 3.7, 0); m(0.15, 3.6, 3.4, mGlass, -faceX * 1.7, 1.9, 0); m(3.4, 3.6, 0.15, mGlass, 0, 1.9, -1.7); m(3.4, 3.6, 0.15, mGlass, 0, 1.9, 1.7);
      var ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.4, 32), new THREE.MeshBasicMaterial({ color: 0x00d4ff, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.25; cab.add(ring);
      var lt = boardTex(512, 128); lt.x.fillStyle = '#05080e'; lt.x.fillRect(0, 0, 512, 128); lt.x.fillStyle = '#00d4ff'; lt.x.font = '700 60px monospace'; lt.x.textAlign = 'center'; lt.x.textBaseline = 'middle'; lt.x.fillText(label, 256, 68); lt.tex.needsUpdate = true;
      var sg = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshBasicMaterial({ map: lt.tex })); sg.position.set(-faceX * 1.6, 4.4, 0); sg.rotation.y = faceX > 0 ? -Math.PI / 2 : Math.PI / 2; cab.add(sg);
    }
    elevator(M.lobbyPad[0], M.lobbyPad[1], 1, '▼ METRO');
    elevator(M.metroPad[0], M.metroPad[1], -1, '▲ COLOSSEUM');
    // subway vision pass (2026-12-03): the Colosseum-side entrance reads as a subway
    // entry — a stair flight beside the lobby cab, an entry sign, and the line map
    // (Colosseum ↔ Marketplace ↔ Reef) on the platform wall. Interaction unchanged (E cab).
    (function subwayEntry() {
      var sx0 = M.lobbyPad[0] + 5, sz0 = M.lobbyPad[1];
      // Visible stairwell mouth beside the cab: parapets + a dark lower slot frame a
      // descending flight whose treads stay readable from the lobby floor (the earlier
      // below-floor flight was hidden by the lobby floor plane). The cab remains the
      // working descent; the flight is the signed subway entrance.
      var mouth = box(13.6, 0.1, 4.1, mDark, sx0 + 6.1, 0.05, sz0); mouth.name = 'colosseum-stairwell-mouth';
      [-1, 1].forEach(function (sd) {
        var par = box(13.6, 0.55, 0.2, mWall, sx0 + 6.1, 0.32, sz0 + sd * 1.95); par.name = 'colosseum-stairwell-parapet';
        box(13.6, 0.1, 0.3, mGold, sx0 + 6.1, 0.64, sz0 + sd * 1.95);   // parapet cap
      });
      for (var s = 0; s < 10; s++) {
        var tread = box(1.15, 0.22, 3.4, mTile, sx0 + 0.7 + s * 1.15, 0.62 - s * 0.055, sz0); tread.name = 'colosseum-subway-step';
        var nosing = box(0.14, 0.07, 3.4, mGold, sx0 + 1.2 + s * 1.15, 0.74 - s * 0.055, sz0); nosing.name = 'colosseum-subway-step-nosing';   // gold nosing: each tread edge reads at lobby distance
      }
      [-1, 1].forEach(function (sd) {
        var stringer = box(12.2, 0.34, 0.16, mWall, sx0 + 6.1, 0.3, sz0 + sd * 1.62); stringer.rotation.z = Math.atan2(-0.55, 11.5); stringer.name = 'colosseum-subway-stringer';   // sloped stringer boards carry the flight sides
      });
      box(2.2, 0.08, 3.4, mDark, sx0 + 12.2, 0.1, sz0);   // dark lower landing slot the flight descends into
      [-1, 1].forEach(function (sd) {
        var rail = box(13.9, 0.12, 0.12, mGold, sx0 + 6.1, 1.32, sz0 + sd * 1.78); rail.rotation.z = Math.atan2(-0.55, 13.9); rail.name = 'colosseum-stair-rail';   // sloped handrail following the flight
        for (var rp = 0; rp < 5; rp++) box(0.1, 0.85 - rp * 0.06, 0.1, mRail, sx0 + 0.9 + rp * 2.9, 0.95 - rp * 0.045, sz0 + sd * 1.78);   // rail posts seated on the parapet
      });
      [-3.6, 3.6].forEach(function (dx) { [-1.75, 1.75].forEach(function (dz) { box(0.16, 4.6, 0.16, mRail, sx0 + 3 + dx, 2.3, sz0 + dz); }); });   // sign posts (the entry sign no longer floats)
      var stairSign = boardTex(1024, 192); stairSign.x.fillStyle = '#05080e'; stairSign.x.fillRect(0, 0, 1024, 192); stairSign.x.strokeStyle = '#e8c45c'; stairSign.x.lineWidth = 6; stairSign.x.strokeRect(6, 6, 1012, 180);
      stairSign.x.fillStyle = '#e8c45c'; stairSign.x.font = '700 58px monospace'; stairSign.x.textAlign = 'center'; stairSign.x.textBaseline = 'middle'; stairSign.x.fillText('SUBWAY ▼ MARKETPLACE · REEF LINE', 512, 100); stairSign.tex.needsUpdate = true;
      var ss = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.6), new THREE.MeshBasicMaterial({ map: stairSign.tex })); ss.name = 'colosseum-subway-sign'; ss.position.set(sx0 + 3, 4.6, sz0 - 1.75); ss.rotation.y = Math.PI; g.add(ss);
      var ssB = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.6), new THREE.MeshBasicMaterial({ map: stairSign.tex })); ssB.position.set(sx0 + 3, 4.6, sz0 + 1.75); g.add(ssB);
      var map = boardTex(1024, 384); map.x.fillStyle = '#04141c'; map.x.fillRect(0, 0, 1024, 384); map.x.strokeStyle = '#00d4ff'; map.x.lineWidth = 8; map.x.strokeRect(8, 8, 1008, 368);
      map.x.textAlign = 'center'; map.x.fillStyle = '#eafff3'; map.x.font = '700 52px monospace'; map.x.fillText('UNDERGROUND LINE', 512, 72);
      map.x.strokeStyle = '#e8c45c'; map.x.lineWidth = 10; map.x.beginPath(); map.x.moveTo(150, 190); map.x.lineTo(874, 190); map.x.stroke();
      [['COLOSSEUM', 150, '#ffc35a'], ['MARKETPLACE', 512, '#c89fff'], ['REEF CITY', 874, '#2fe8c9']].forEach(function (st) {
        map.x.fillStyle = st[2]; map.x.beginPath(); map.x.arc(st[1], 190, 24, 0, Math.PI * 2); map.x.fill();
        map.x.font = '700 40px monospace'; map.x.fillText(st[0], st[1], 272);
      });
      map.x.fillStyle = '#4ac8ff'; map.x.font = '600 34px monospace'; map.x.fillText('REEF LEG · GLASS TUNNEL', 512, 336); map.tex.needsUpdate = true;
      var lm = new THREE.Mesh(new THREE.PlaneGeometry(11, 4.1), new THREE.MeshBasicMaterial({ map: map.tex })); lm.name = 'colosseum-line-map'; lm.position.set(cx, 5.4, M.z1 - 0.05); lm.rotation.y = Math.PI; g.add(lm);
    })();

    /* ── REEF LINE departure: signed glass-tunnel portal + live board, east end of the platform ── */
    var reefX = M.x1 - 10, reefPad = [reefX, M.z0 + 3.4];
    (function reefPortal() {
      var recess = box(7, 5.6, 0.3, mDark, reefX, 2.8, M.z0 + 0.18); recess.name = 'colosseum-reef-portal';
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 1.6, 24, 1, true), mGlass);
      tube.rotation.x = Math.PI / 2; tube.position.set(reefX, 2.8, M.z0 + 0.9); tube.name = 'colosseum-reef-portal-glass'; g.add(tube);
      var rim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.18, 8, 40), mTrim); rim.position.set(reefX, 2.8, M.z0 + 1.7); rim.name = 'colosseum-reef-portal-rim'; g.add(rim);
      [-3.4, 3.4].forEach(function (dx) { box(0.35, 5.8, 0.35, mGold, reefX + dx, 2.9, M.z0 + 0.5); });
      box(7.2, 0.4, 0.4, mGold, reefX, 5.9, M.z0 + 0.5);   // gold lintel, matching the hall trim
      [1.4, 2.8, 4.2].forEach(function (y) { box(5, 0.12, 0.06, mTrim, reefX, y, M.z0 + 0.36); });   // tunnel light strips inside the bore
      var sg = boardTex(1024, 192); sg.x.fillStyle = '#05080e'; sg.x.fillRect(0, 0, 1024, 192); sg.x.strokeStyle = '#e8c45c'; sg.x.lineWidth = 6; sg.x.strokeRect(6, 6, 1012, 180);
      sg.x.fillStyle = '#2fe8c9'; sg.x.font = '700 56px monospace'; sg.x.textAlign = 'center'; sg.x.textBaseline = 'middle'; sg.x.fillText('REEF LINE · GLASS TUNNEL → REEF CITY', 512, 100); sg.tex.needsUpdate = true;
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7), new THREE.MeshBasicMaterial({ map: sg.tex })); sign.name = 'colosseum-reef-sign'; sign.position.set(reefX, 6.9, M.z0 + 0.1); g.add(sign);
    })();
    var rb = boardTex(768, 256), rbMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.1), new THREE.MeshBasicMaterial({ map: rb.tex }));
    rbMesh.name = 'colosseum-reef-board'; rbMesh.position.set(reefX - 9.5, 5.6, M.z0 + 0.06); g.add(rbMesh);
    var rbLast = '', rbState = { state: 'unavailable', line1: '', line2: '', line3: '', checked: '' };
    function reefDecisionNow() {
      return reefLineDecision({ unlocked: unlocked(), anchor: window.__reefAnchor,
        cutscene: !!(window.WorldCutsceneTravel && window.WorldCutsceneTravel.travelTo) });
    }
    function drawReefBoard() {
      // Honest board: ACTIVE only while unlocked AND the reef anchor really exists.
      var d = reefDecisionNow(), st = d.allow ? 'active' : (d.mode === 'locked' ? 'locked' : 'unavailable');
      var line1 = st === 'active' ? 'REEF LINE · ACTIVE' : st === 'locked' ? 'REEF LINE · LOCKED' : 'REEF LINE · UNAVAILABLE';
      var line2 = st === 'active' ? 'direct glass tunnel to Reef City' : st === 'locked' ? 'visit 3 districts or own a room' : 'Reef City anchor not loaded';
      var line3 = st === 'active' ? 'press E at the glass portal to ride' : st === 'locked' ? 'same rule as the Ring Line' : 'no service claim — try the Ring Line';
      var checked = boardClock(), key = st + '|' + checked; if (key === rbLast) return; rbLast = key;
      rbState = { state: st, line1: line1, line2: line2, line3: line3, checked: checked };
      var x = rb.x, col = st === 'active' ? '#2fe8c9' : st === 'locked' ? '#ff5a6e' : '#9fb3a8';
      x.fillStyle = '#05080e'; x.fillRect(0, 0, 768, 256); x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(6, 6, 756, 244);
      x.textAlign = 'center';
      x.fillStyle = col; x.font = '700 44px monospace'; x.fillText(line1, 384, 66);
      x.fillStyle = '#e8f6ff'; x.font = '600 30px monospace'; x.fillText(line2, 384, 132); x.fillText(line3, 384, 178);
      x.fillStyle = '#8fa79a'; x.font = '400 22px monospace'; x.fillText('source: window.__reefAnchor · checked ' + checked, 384, 224);
      rb.tex.needsUpdate = true;
    }

    /* ── interaction: E at either pad teleports to the other (fade) ── */
    var fade = document.createElement('div'); fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:8400;transition:opacity .22s'; document.body.appendChild(fade);
    function pp() { return window.__w3dDebug && window.__w3dDebug.playerPos; }
    function local() { var p = pp(); return p ? [(p.x - X0) / U, (p.z - Z0) / U] : null; }
    function near(pad, r) { var l = local(); return !!l && Math.hypot(l[0] - pad[0], l[1] - pad[1]) < (r || 3.2); }
    function place(lx, lz) { var p = pp(); if (!p) return; p.x = X0 + lx * U; p.z = Z0 + lz * U; }
    function useElevator() {
      var to = near(M.lobbyPad) ? [M.metroPad[0] + 3.2, M.metroPad[1]] : (near(M.metroPad) ? [M.lobbyPad[0] - 3.4, M.lobbyPad[1]] : null); if (!to) return false;
      fade.style.opacity = '1'; setTimeout(function () { place(to[0], to[1]); setTimeout(function () { fade.style.opacity = '0'; }, 120); }, 240); return true;
    }
    var reefBusy = false;
    function useReefLine() {
      if (!near(reefPad, 3.6)) return false;
      var d = reefDecisionNow();
      if (!d.allow) { if (window.__toast) window.__toast(d.msg); return true; }   // fail-closed: E consumed, honest refusal, no move
      if (d.mode === 'cutscene' && window.WorldCutsceneTravel.travelTo('reef')) return true;   // tunnel-line water cutscene owns the ride (its own busy guard)
      if (reefBusy) return true; reefBusy = true;   // cutscene unavailable/refused: smallest honest equivalent, the elevator/bazaar fade ride
      if (window.__toast) window.__toast(d.msg);
      fade.style.opacity = '1';
      setTimeout(function () {
        var V = window.__w3dDebug && window.__w3dDebug.interiors;
        if (V && V.isInside && V.isInside() && V.exit) { try { V.exit(); } catch (e) { } }
        setTimeout(function () {
          var p = pp(); if (p) { p.x = d.dest.x; p.z = d.dest.z;
            var T = window.__w3dDebug && window.__w3dDebug.terrainV4, y = T && T.heightAt ? T.heightAt(d.dest.x, d.dest.z) : null;
            if (Number.isFinite(y)) p.y = y + 1; }
          fade.style.opacity = '0'; reefBusy = false;
        }, 400);
      }, 240);
      return true;
    }
    addEventListener('keydown', function (e) { if (e.code === 'KeyE' && !e.repeat && (arena && arena.group && arena.group.visible) && (useReefLine() || useElevator())) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    var hintNear = false, hintReefNear = false;
    function tick(dt) {
      if (!(arena && arena.group && arena.group.visible)) return; drawBoard(); drawReefBoard();
      var nl = near(M.lobbyPad), nn = nl || near(M.metroPad);
      if (nn && !hintNear && window.__toast) window.__toast('[E] Elevator ' + (nl ? '▼ to the metro platform' : '▲ back to the Colosseum'));   // once per approach, not every 3 s while standing on the pad
      hintNear = nn;
      var nr = near(reefPad, 3.6);
      if (nr && !hintReefNear && window.__toast) { var d = reefDecisionNow(); window.__toast(d.allow ? '[E] Reef Line — direct glass tunnel to Reef City' : '[E] ' + d.msg); }
      hintReefNear = nr;
    }

    var registered = false;   // registration is done at load by bootRegister() (below) so the stop exists BEFORE the arena is first built
    arena.metroApi = { tick: tick, unlocked: unlocked, isRegistered: function () { return bootState.registered; }, useElevator: useElevator, group: g, tryRegister: bootTry, boardState: function () { return abState; },
      useReefLine: useReefLine, reefPad: reefPad, reefLineState: function () { drawReefBoard(); return rbState; } };
    return arena.metroApi;
  }
  /* ── train stop: registered at load (does not need the arena built). Arriving by train enters the arena room and stands you on the platform. ── */
  var bootState = { registered: false };
  function bootTry() {
    var T = window.__worldTransitApi, M = window.COLOSSEUM_METRO, I = window.COLOSSEUM_ISLAND; if (!T || !T.addStation || !M || !I) return false;
    var pl = [(M.x0 + M.x1) / 2, M.z0 + M.platform - 3];
    if (unlocked() && !bootState.registered) {
      T.addStation({ id: 'colosseum', name: 'Colosseum Underground', x: I.x + pl[0] * I.U, z: I.z + pl[1] * I.U, y: 0, underground: true,
        onArrive: function () {
          var V = window.__w3dDebug && window.__w3dDebug.interiors; if (!V) return;
          if (!V.isInside()) { try { V.enter('COLOSSEUM'); } catch (e) { return; } }
          var n = 0, iv = setInterval(function () { if (V.isInside() || ++n > 60) { clearInterval(iv); var p = window.__w3dDebug.playerPos; if (V.isInside() && p) { p.x = I.x + pl[0] * I.U; p.z = I.z + pl[1] * I.U; } } }, 150);
        } });
      bootState.registered = true;
    } else if (!unlocked() && bootState.registered && T.removeStation) { T.removeStation('colosseum'); bootState.registered = false; }
    return true;
  }
  setInterval(bootTry, 3000);
  window.ColosseumMetro = { attach: attach, unlocked: unlocked, bootTry: bootTry, state: bootState, reefLineDecision: reefLineDecision, reefAnchorValid: reefAnchorValid };
})();
