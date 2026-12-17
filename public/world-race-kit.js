/* world-race-kit.js — dresses a built race circuit (world-race-track.js) with the Blender race kits (K6 + K6b), 2026-10-15.
 *
 *   WorldRaceKit.dress({ THREE, GLTFLoader, track, U, getPlayer, groundAt?, base? }) → Promise<{ group, lift, stats }>
 *
 * In place of the code pieces (same positions, read back from the track's own InstancedMeshes):
 *   track-pylons -> foot + unit shaft (stretched to the deck) + fork head · track-gantries -> race_gantry
 *   track-sector-gates -> race_checkpoint (hex arch) · track-boost pads -> a race_boost_ring floating over each pad
 *   track-gate-towers -> race_gate_tower (fitted to the code span/height) · a race_holo_billboard on the ground beside each checkpoint
 * Added: race_start_gate (5 start lights) on the start line, a grandstand + pit garages beside the start at ground level,
 * and a glass START ELEVATOR from the ground up to the deck (E at either end; owner 2026-10-15 "an elevator to the start").
 * Kit frame == the track's frame basis (x = side S, y = deck normal N, z = travel T), metres -> scale U.
 * Missing GLB = the code pieces stay. ?racekit=0 = off.
 */
(function (root) {
  'use strict';
  var BASE = '/assets/kits/';
  function load(loader, url) { return new Promise(function (res) { loader.load(url, res, undefined, function () { console.warn('[race-kit] missing', url); res(null); }); }); }
  function named(group, name) { var hit = null; group.traverse(function (o) { if (!hit && o.name === name) hit = o; }); return hit; }

  /* Jumbotron text from REAL race state only (WorldRaceRun.state()). No state -> honest standby board.
     Never invents positions, laps, times, or winners: every line below reads from the state passed in. */
  function fmtClock(sec) {
    if (sec == null || !isFinite(sec) || sec < 0) return '';
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function jumboLines(st, cid) {
    var C = (root.WorldRace && root.WorldRace.CIRCUITS && cid && root.WorldRace.CIRCUITS[cid]) || null;
    var cname = (C ? C.name : (cid || 'SHADDAI RACEWAY')).toUpperCase();
    var lapsTotal = C && C.laps ? C.laps : null;
    if (!st) {
      // Idle board carries real circuit facts only (laps/gates/length/par from CIRCUITS) — never standings.
      var info = [];
      if (C && C.laps) info.push(C.laps + (C.laps === 1 ? ' LAP' : ' LAPS'));
      if (C && C.gates && C.gates.length) info.push(C.gates.length + ' GATES');
      if (C && C.lengthM) info.push(C.lengthM >= 1000 ? (C.lengthM / 1000).toFixed(2) + ' KM' : C.lengthM + ' M');
      if (C && C.cleanLapS) info.push('PAR LAP ' + fmtClock(C.cleanLapS));
      return { mode: 'idle', title: 'SHADDAI RACEWAY', status: 'STANDBY', clock: '', sub: cname, rows: [], info: info, footer: 'No race running — E at the booth to enter', lines: ['SHADDAI RACEWAY', cname, 'STANDBY'].concat(info).concat(['No race running', 'E at the booth to enter']) };
    }
    var rows = (st.standings || []).slice(0, 8).map(function (s) {
      var detail;
      if (s.dnf) detail = 'DNF';
      else if (s.finished) detail = s.score != null ? fmtClock(s.score) : 'FINISHED';
      else detail = 'LAP ' + s.lap + (lapsTotal ? '/' + lapsTotal : '');
      return { place: s.place, name: String(s.name || s.id || ''), detail: detail, dnf: !!s.dnf, finished: !!s.finished };
    });
    var rowLines = rows.map(function (r) { return 'P' + r.place + '  ' + r.name + '  ' + r.detail; });
    if (st.phase === 'count') {
      var digit = st.count != null ? (st.count > 0.4 ? String(Math.ceil(st.count - 0.4)) : 'GO!') : '';
      return { mode: 'count', title: cname, status: 'STARTING GRID', clock: digit, sub: digit ? 'Race starting in ' + digit : 'Race starting', rows: rows, footer: '', lines: [cname, 'STARTING GRID'].concat(rowLines) };
    }
    if (st.phase === 'done') {
      var win = rows.length && rows[0].finished ? 'WINNER  ' + rows[0].name : '';
      return { mode: 'done', title: cname, status: 'RESULTS', clock: fmtClock(st.t), sub: win, rows: rows, footer: '', lines: [cname, 'RESULTS'].concat(rowLines) };
    }
    var lead = rows.length ? rows[0] : null;
    var lapSub = lead && !lead.finished && !lead.dnf ? 'LEADER LAP ' + ((st.standings[0] || {}).lap || '') + (lapsTotal ? '/' + lapsTotal : '') : '';
    return { mode: 'live', title: cname, status: 'LIVE', clock: fmtClock(st.t), sub: lapSub, rows: rows, footer: '', lines: [cname, 'LIVE'].concat(rowLines) };
  }
  function buildJumbotron(THREE, cid) {
    var U = 7 / 1.8, grp = new THREE.Group(); grp.name = 'race-jumbotron';
    var gold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.75, roughness: 0.3, emissive: 0x3a2a00, emissiveIntensity: 0.35 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x14202c, metalness: 0.4, roughness: 0.4 });
    var housing = new THREE.MeshStandardMaterial({ color: 0x1b2a38, metalness: 0.55, roughness: 0.34, emissive: 0x06121e, emissiveIntensity: 0.25 });
    // R2 (2026-11-29, owner: "jumbotron needs to be thicker and moved so it more seeable"): deep body with
    // rear housing, side cheeks, truss pylons with cross-braces and a service catwalk — a built screen, not a plane.
    [-13, 13].forEach(function (x) {
      var py = new THREE.Mesh(new THREE.BoxGeometry(1.6 * U, 13 * U, 1.6 * U), dark); py.name = 'race-jumbotron-pylon'; py.position.set(x * U, 6.5 * U, -0.8 * U); grp.add(py);
      var foot = new THREE.Mesh(new THREE.BoxGeometry(3.4 * U, 2.7 * U, 3.4 * U), housing); foot.name = 'race-jumbotron-foot'; foot.position.set(x * U, -0.65 * U, -0.8 * U); grp.add(foot);   // lane 14: plinth feet bury 2 m so sloped ground cannot float them
    });
    [-6.5, 6.5].forEach(function (x) { var brace = new THREE.Mesh(new THREE.BoxGeometry(0.5 * U, 11 * U, 0.5 * U), dark); brace.name = 'race-jumbotron-brace'; brace.position.set(x * U, 6 * U, -0.8 * U); brace.rotation.z = x < 0 ? 0.5 : -0.5; grp.add(brace); });
    var cross = new THREE.Mesh(new THREE.BoxGeometry(27 * U, 0.6 * U, 0.6 * U), dark); cross.name = 'race-jumbotron-crossbar'; cross.position.set(0, 10.5 * U, -0.8 * U); grp.add(cross);
    var body = new THREE.Mesh(new THREE.BoxGeometry(37 * U, 14.6 * U, 3.4 * U), housing); body.name = 'race-jumbotron-body'; body.position.set(0, 18 * U, -1.4 * U); grp.add(body);
    var frame = new THREE.Mesh(new THREE.BoxGeometry(38 * U, 15.2 * U, 0.8 * U), gold); frame.name = 'race-jumbotron-frame'; frame.position.set(0, 18 * U, 0.45 * U); grp.add(frame);
    [-18.6, 18.6].forEach(function (x) { var cheek = new THREE.Mesh(new THREE.BoxGeometry(0.7 * U, 14.6 * U, 3.8 * U), gold); cheek.name = 'race-jumbotron-cheek'; cheek.position.set(x * U, 18 * U, -1.2 * U); grp.add(cheek); });
    var catwalk = new THREE.Mesh(new THREE.BoxGeometry(36 * U, 0.3 * U, 1.6 * U), dark); catwalk.name = 'race-jumbotron-catwalk'; catwalk.position.set(0, 10.2 * U, -2.6 * U); grp.add(catwalk);
    var rearSign = new THREE.Mesh(new THREE.BoxGeometry(20 * U, 2 * U, 0.3 * U), gold); rearSign.name = 'race-jumbotron-rear-sign'; rearSign.position.set(0, 18 * U, -3.25 * U); grp.add(rearSign);
    var cv = null, cx = null, tex = null;
    try {
      if (typeof document !== 'undefined' && document.createElement) { cv = document.createElement('canvas'); cv.width = 1024; cv.height = 400; cx = cv.getContext && cv.getContext('2d'); if (cx && typeof cx.fillText === 'function') { tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; } }
    } catch (e) { tex = null; }
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(35.5 * U, 13.4 * U), new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : 0x0d2b3a, map: tex, toneMapped: false }));
    screen.name = 'race-jumbotron-screen'; screen.position.set(0, 18 * U, 0.9 * U); grp.add(screen);
    var last = null, lastSig = '';
    function fitText(text, maxW) {
      if (cx.measureText(text).width <= maxW) return text;
      var t = text;
      while (t.length > 1 && cx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
      return t + '…';
    }
    function draw(board) {
      last = board;
      if (!cx || !tex) return;
      var sig = JSON.stringify(board);
      if (sig === lastSig) return;   // change-only redraw: 250ms poll, texture uploads only on real change
      lastSig = sig;
      var accent = board.mode === 'live' ? '#ff6b5a' : (board.mode === 'count' ? '#7de8ff' : (board.mode === 'done' ? '#ffd25a' : '#2ee6a8'));
      cx.fillStyle = '#06121e'; cx.fillRect(0, 0, 1024, 400);
      cx.strokeStyle = accent; cx.lineWidth = 6; cx.strokeRect(10, 10, 1004, 380);
      cx.textBaseline = 'middle';
      // Header: circuit title left, status + clock right.
      cx.textAlign = 'left'; cx.fillStyle = '#ffd25a'; cx.font = '800 42px system-ui, sans-serif';
      cx.fillText(fitText(board.title || '', 620), 36, 48);
      cx.textAlign = 'right'; cx.fillStyle = accent; cx.font = '800 40px system-ui, sans-serif';
      cx.fillText(board.status || '', 988, 48);
      if (board.clock) { cx.fillStyle = '#eaf6ff'; cx.font = '700 34px system-ui, sans-serif'; cx.fillText(board.clock, 988, 92); }
      if (board.sub) { cx.textAlign = 'left'; cx.fillStyle = '#7de8ff'; cx.font = '700 30px system-ui, sans-serif'; cx.fillText(fitText(board.sub, 640), 36, 92); }
      cx.fillStyle = 'rgba(46,230,168,0.35)'; cx.fillRect(36, 116, 952, 3);
      // Rows: place / name / detail columns, row height fitted so 8 rows always fit the canvas.
      var rows = board.rows || [];
      var top = 140, bottom = board.footer ? 344 : 376;
      var rowH = rows.length ? Math.min(34, (bottom - top) / rows.length) : 0;
      var rowFont = Math.max(20, Math.min(30, Math.floor(rowH * 0.82)));
      rows.forEach(function (r, i) {
        var y = top + rowH * (i + 0.5);
        if (i === 0 && board.mode !== 'idle') { cx.fillStyle = 'rgba(255,210,90,0.14)'; cx.fillRect(28, y - rowH / 2 + 1, 968, rowH - 2); }
        cx.font = '800 ' + rowFont + 'px system-ui, sans-serif';
        cx.textAlign = 'left'; cx.fillStyle = i === 0 ? '#ffd25a' : '#7de8ff';
        cx.fillText('P' + r.place, 40, y);
        cx.fillStyle = r.dnf ? '#8aa3b5' : '#eaf6ff';
        cx.fillText(fitText(r.name, 600), 130, y);
        cx.textAlign = 'right'; cx.fillStyle = r.dnf ? '#ff6b5a' : (r.finished ? '#2ee6a8' : '#eaf6ff');
        cx.fillText(r.detail, 984, y);
      });
      if (!rows.length && board.info && board.info.length) {
        // Idle circuit facts: two-column stat cards, real CIRCUITS data only.
        var info = board.info.slice(0, 4), iw = 452, ih = 82;
        info.forEach(function (line, i) {
          var ix = 36 + (i % 2) * (iw + 48), iy = 142 + Math.floor(i / 2) * (ih + 18);
          cx.fillStyle = 'rgba(255,210,90,0.08)'; cx.fillRect(ix, iy, iw, ih);
          cx.strokeStyle = 'rgba(255,210,90,0.45)'; cx.lineWidth = 3; cx.strokeRect(ix, iy, iw, ih);
          cx.textAlign = 'center'; cx.fillStyle = '#ffd25a'; cx.font = '800 34px system-ui, sans-serif';
          cx.fillText(fitText(line, iw - 36), ix + iw / 2, iy + ih / 2);
        });
      }
      if (board.footer) { cx.textAlign = 'center'; cx.fillStyle = '#eaf6ff'; cx.font = '700 28px system-ui, sans-serif'; cx.fillText(fitText(board.footer, 940), 512, 368); }
      tex.needsUpdate = true;
    }
    draw(jumboLines(null, cid));
    return { group: grp, draw: draw, board: function () { return last; } };
  }

  function dress(o) {
    var THREE = o.THREE, t = o.track, U = o.U || 7 / 1.8, base = o.base || BASE;
    if (!t || !t.group || !t.frames || !t.frames.length) return Promise.resolve(null);
    var loader = new o.GLTFLoader(), out = new THREE.Group(); out.name = 'race-kit'; t.group.add(out);
    var stats = { pylons: 0, gantries: 0, checkpoints: 0, rings: 0, gateTowers: 0, billboards: 0, instancedMeshes: 0 };
    return Promise.all([load(loader, base + 'shaddai_race_kit_v01.glb'), load(loader, base + 'shaddai_race_extras_v01.glb')]).then(function (g) {
      var kit = g[0], ex = g[1]; if (!kit) return { group: out, stats: stats };
      kit.scene.updateMatrixWorld(true); if (ex) ex.scene.updateMatrixWorld(true);
      var node = function (n) { return named(kit.scene, n) || (ex && named(ex.scene, n)); };
      var m4 = new THREE.Matrix4(), S = new THREE.Matrix4().makeScale(U, U, U);
      function polishedMaterial(mesh, key) {
        var mat = mesh.material;
        if (Array.isArray(mat)) return mat.map(function (m) { return polishedMaterial({ material: m }, key); });
        if (!mat || !mat.clone) return mat;
        var m = mat.clone();
        var isEmissive = /^em_/.test(m.name || '') || (m.emissive && m.emissiveIntensity > 1);
        if (!isEmissive) {
          var palette = {
            grandstand: 0xe9ddc4, pits: 0x3f8f8a, start_gate: 0x2f8fa3, race_gantry: 0x7396ad,
            race_checkpoint: 0x4f9a86, race_gate_tower: 0xd9c9a3, race_holo_billboard: 0x35566b,
            race_pylon_foot: 0xb9c7d1, race_pylon_shaft: 0x9db4c4, race_pylon_head: 0xd8e2ea
          };
          // The kit body primitives carry near-black COLOR_0 values; ignoring them keeps the authored form
          // readable instead of collapsing grandstand/pits/gates into plain black silhouettes.
          m.vertexColors = false;
          if (m.color) m.color.setHex(palette[key] || 0xc9d4dc);
          if ('roughness' in m) m.roughness = 0.36;
          if ('metalness' in m) m.metalness = 0.26;
          if (m.emissive) { m.emissive.setHex(palette[key] || 0xc9d4dc); m.emissiveIntensity = 0.2; }
        }
        m.needsUpdate = true;
        return m;
      }
      function place(n, mats, tag) {                                   // one InstancedMesh per primitive of node n (and its children)
        var nd = node(n); if (!nd || !mats.length) return 0;
        var inv = new THREE.Matrix4().copy(nd.matrixWorld).invert();
        nd.traverse(function (mesh) {
          if (!mesh.isMesh) return;
          var local = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
          var im = new THREE.InstancedMesh(mesh.geometry, polishedMaterial(mesh, tag || n), mats.length); im.name = 'racekit-' + (tag || n);
          mats.forEach(function (w, i) { im.setMatrixAt(i, m4.multiplyMatrices(w, local)); });
          im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); out.add(im); stats.instancedMeshes++;
        });
        return mats.length;
      }
      function matsOf(name) {                                          // read the code pieces' instance matrices, then hide them
        var im = named(t.group, name), list = []; if (!im || !im.isInstancedMesh) return list;
        for (var i = 0; i < im.count; i++) { var m = new THREE.Matrix4(); im.getMatrixAt(i, m); list.push(m); }
        im.visible = false; return list;
      }
      // pylons: code matrix = position (x, g + h/2, z), scale (1, h + 0.5 U, 1)
      var feet = [], shafts = [], heads = [], p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      matsOf('track-pylons').forEach(function (m) {
        m.decompose(p, q, s); var g0 = p.y - s.y / 2, top = p.y + s.y / 2, avail = top - g0;
        var k = Math.min(1, avail / (6.4 * U)), fH = 1.6 * U * k, hH = 3.8 * U * k, sh = Math.max(1e-4, avail - fH - hH);   // short pylons: foot + head shrink so the stack always fits
        feet.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, g0, p.z), q, new THREE.Vector3(U * k, U * k, U * k)));
        shafts.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, g0 + fH, p.z), q, new THREE.Vector3(U, sh, U)));
        heads.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, top, p.z), q, new THREE.Vector3(U * k, U * k, U * k)));
      });
      stats.pylons = place('race_pylon_foot', feet); place('race_pylon_shaft', shafts); place('race_pylon_head', heads);
      matsOf('track-gantry-lights');
      stats.gantries = place('race_gantry', matsOf('track-gantries').map(function (m) { return m.clone().multiply(S); }));
      var sectorMats = matsOf('track-sector-gates');
      stats.checkpoints = place('race_checkpoint', sectorMats.map(function (m) { return m.clone().multiply(S); }));
      // GATE TOWERS: the K6b race_gate_tower fitted to the code tower's span + height (code slabs + glow hidden)
      var gtIm = named(t.group, 'track-gate-towers'), gtNode = ex && named(ex.scene, 'race_gate_tower');
      if (gtIm && gtIm.isInstancedMesh && gtNode) {
        gtIm.geometry.computeBoundingBox(); var cb = gtIm.geometry.boundingBox, kb = new THREE.Box3();
        var gInv = new THREE.Matrix4().copy(gtNode.matrixWorld).invert();
        gtNode.traverse(function (mm) { if (mm.isMesh) { mm.geometry.computeBoundingBox(); kb.union(mm.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(gInv, mm.matrixWorld))); } });
        var ks = kb.getSize(new THREE.Vector3()), cs = cb.getSize(new THREE.Vector3()), kc = kb.getCenter(new THREE.Vector3()), cc = cb.getCenter(new THREE.Vector3());
        var sx = cs.x / Math.max(1e-3, ks.x), sy = cs.y / Math.max(1e-3, ks.y);
        var fit = new THREE.Matrix4().makeTranslation(cc.x, cb.min.y, cc.z).multiply(new THREE.Matrix4().makeScale(sx, sy, sx)).multiply(new THREE.Matrix4().makeTranslation(-kc.x, -kb.min.y, -kc.z));
        stats.gateTowers = place('race_gate_tower', matsOf('track-gate-towers').map(function (m) { return m.clone().multiply(fit); }));
        matsOf('track-gate-tower-glow');
      }
      // HOLO BILLBOARDS: one on the ground beside each checkpoint, outer side, screen turned toward the deck
      if (ex && sectorMats.length) {
        var bb = [], ax = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        sectorMats.forEach(function (m) {
          m.decompose(p, q, s); ax.setFromMatrixColumn(m, 0).setY(0).normalize();
          var bx = p.x + ax.x * 60 * U, bz = p.z + ax.z * 60 * U, by = o.groundAt ? o.groundAt(bx, bz) : 0;
          bb.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, by, bz), new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(-ax.x, -ax.z)), new THREE.Vector3(U * 1.6, U * 1.6, U * 1.6)));
        });
        stats.billboards = place('race_holo_billboard', bb);
      }
      // boost rings hover 4 m over each boost pad (pads stay: they are the gameplay trigger)
      var boost = named(t.group, 'track-boost'), rings = [];
      if (boost && boost.isInstancedMesh) for (var b = 0; b < boost.count; b++) { var bm = new THREE.Matrix4(); boost.getMatrixAt(b, bm); bm.decompose(p, q, s); rings.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 4.6 * U, p.z), q, new THREE.Vector3(U, U, U))); }
      stats.rings = place('race_boost_ring', rings);
      // BLENDER BOOST PADS (K6b race_boost_pad, 2026-10-16: was built but never placed): the kit pad sits on each code pad in the pad's own deck frame
      // (x = S, y = N, z = T); the flat code decal hides when the kit lands. The gameplay trigger is t.boostAt (positions), not the mesh.
      var padMats = [];
      if (boost && boost.isInstancedMesh) for (var b2 = 0; b2 < boost.count; b2++) { var pm = new THREE.Matrix4(); boost.getMatrixAt(b2, pm); pm.decompose(p, q, s); padMats.push(new THREE.Matrix4().compose(p.clone(), q.clone(), new THREE.Vector3(U, U, U))); }
      stats.pads = place('race_boost_pad', padMats);
      if (stats.pads && boost) boost.visible = false;
      // start gate on the start line (frame 0): the code frame basis (S, N, T) at the deck point
      var F0 = t.frames[0], start = new THREE.Matrix4().makeBasis(F0.S, F0.N, F0.T).setPosition(F0.P).multiply(S);
      place('race_start_gate', [start], 'start_gate');
      // grandstand + pits at ground level beside the start, on the outer side; the START ELEVATOR between them and the deck
      var side = F0.S.clone().setY(0).normalize(), fwd = F0.T.clone().setY(0).normalize(), gnd = (o.groundAt ? o.groundAt(F0.P.x, F0.P.z) : F0.g);
      var yaw = Math.atan2(side.x, side.z), at = function (lat, along, up) { return new THREE.Vector3(F0.P.x + side.x * lat * U + fwd.x * along * U, gnd + (up || 0), F0.P.z + side.z * lat * U + fwd.z * along * U); };
      var faceTrack = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI);   // seats/doors (+X) face the deck
      if (ex) {
        // LANE 10 (2026-12-01): the GLB race_grandstand is no longer placed — the code grandstand
        // building (VIEWING section below) occupies the same volume, and the GLB form sat in front
        // of the code seats, blocking the jumbotron centre sightline from 16 of 96 seats
        // (real-GLB raycast, lane10 diag). The code building is the grandstand.
        place('race_pit_garage', [new THREE.Matrix4().compose(at(32, -10), faceTrack, new THREE.Vector3(U, U, U))], 'pits');
      }
      // LANE 14 slope seating: venue pieces seat on the LOCAL ground under them, not the single
      // frame-0 sample (gnd) — on sloped terrain the booth buried 1.3 m and the pads 2.3 m while the
      // terrain-following path slabs floated clear of them. Flat ground: local == gnd, unchanged.
      var gAt = function (p) { return o.groundAt ? o.groundAt(p.x, p.z) : gnd; };
      var liftBase = at(-14, -8), liftTop = F0.P.clone().addScaledVector(side, -6 * U), liftG = gAt(liftBase), H = Math.max(2 * U, liftTop.y - liftG);
      var glass = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.2, depthWrite: false });
      var gold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.8, roughness: 0.3, emissive: 0x3a2a00 });
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(2.2 * U, 2.2 * U, H, 20, 1, true), glass); tube.position.set(liftBase.x, liftG + H / 2, liftBase.z); out.add(tube);
      var pad = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * U, 2.6 * U, 0.3 * U, 24), gold); pad.position.set(liftBase.x, liftG + 0.15 * U, liftBase.z); out.add(pad);
      var cap = new THREE.Mesh(new THREE.TorusGeometry(2.3 * U, 0.18 * U, 8, 28), gold); cap.rotation.x = Math.PI / 2; cap.position.set(liftBase.x, liftG + H, liftBase.z); out.add(cap);
      var bridge = new THREE.Mesh(new THREE.BoxGeometry(2.4 * U, 0.4 * U, liftBase.distanceTo(new THREE.Vector3(liftTop.x, gnd, liftTop.z)) + 2 * U), gold);
      bridge.position.set((liftBase.x + liftTop.x) / 2, liftTop.y - 0.2 * U, (liftBase.z + liftTop.z) / 2); bridge.lookAt(liftTop.x, liftTop.y - 0.2 * U, liftTop.z); out.add(bridge);
      var lift = { base: { x: liftBase.x, y: liftG, z: liftBase.z }, top: { x: F0.P.x, y: F0.P.y, z: F0.P.z }, r: 4 * U, booth: { x: at(-14, 6).x, y: gAt(at(-14, 6)), z: at(-14, 6).z } };
      wireLift(lift, o);
      // TICKET BOOTH (2026-11-28 showcase audit): walk-in entry point beside the lift base — booth + counter a bot
      // can staff (botPost), gold TICKETS sign; E at the counter opens the same race select as the lift.
      var boothAt = at(-14, 6), boothG = gAt(boothAt), booth = new THREE.Group(); booth.name = 'race-ticket-booth';
      var boothBodyMat = new THREE.MeshStandardMaterial({ color: 0x24565c, roughness: 0.34, metalness: 0.28, emissive: 0x06231f, emissiveIntensity: 0.22 });
      var boothGlassMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.15, emissive: 0x0a3a44, emissiveIntensity: 0.35, depthWrite: false });
      var bBody = new THREE.Mesh(new THREE.BoxGeometry(3.2 * U, 2.6 * U, 2.2 * U), boothBodyMat);
      bBody.position.set(boothAt.x, boothG + 1.3 * U, boothAt.z); bBody.rotation.y = yaw + Math.PI; booth.add(bBody);
      var bRoof = new THREE.Mesh(new THREE.BoxGeometry(3.8 * U, 0.25 * U, 2.8 * U), gold); bRoof.position.set(boothAt.x, boothG + 2.75 * U, boothAt.z); bRoof.rotation.y = yaw + Math.PI; booth.add(bRoof);
      var bCounter = new THREE.Mesh(new THREE.BoxGeometry(3.2 * U, 0.18 * U, 0.7 * U), gold);
      var cOff = new THREE.Vector3(side.x * -1.45 * U, 0, side.z * -1.45 * U);
      bCounter.position.set(boothAt.x + cOff.x, boothG + 1.05 * U, boothAt.z + cOff.z); bCounter.rotation.y = yaw + Math.PI; booth.add(bCounter);
      var bWindow = new THREE.Mesh(new THREE.BoxGeometry(2.55 * U, 0.95 * U, 0.08 * U), boothGlassMat);
      bWindow.name = 'race-entry-polish-booth-window'; bWindow.position.set(boothAt.x + cOff.x * 0.78, boothG + 1.72 * U, boothAt.z + cOff.z * 0.78); bWindow.rotation.y = yaw + Math.PI; booth.add(bWindow);
      var bSign = new THREE.Mesh(new THREE.BoxGeometry(3.4 * U, 0.6 * U, 0.12 * U), new THREE.MeshBasicMaterial({ color: 0xffd25a, toneMapped: false }));
      bSign.position.set(boothAt.x + cOff.x * 0.8, boothG + 3.2 * U, boothAt.z + cOff.z * 0.8); bSign.rotation.y = yaw + Math.PI; booth.add(bSign);
      // foundation skirt: booth body sits on local ground; the skirt reaches the lowest terrain under the footprint
      var boothMinG = boothG; [[-15.8, 4.8], [-12.2, 4.8], [-15.8, 7.2], [-12.2, 7.2]].forEach(function (c) { boothMinG = Math.min(boothMinG, gAt(at(c[0], c[1]))); });
      var bFound = new THREE.Mesh(new THREE.BoxGeometry(3.7 * U, Math.max(0.3 * U, boothG - boothMinG + 0.3 * U), 2.7 * U), new THREE.MeshStandardMaterial({ color: 0x8f9aa6, metalness: 0.2, roughness: 0.55 }));
      bFound.name = 'race-ticket-booth-foundation'; bFound.position.set(boothAt.x, (boothG + 0.05 * U + boothMinG - 0.25 * U) / 2, boothAt.z); bFound.rotation.y = yaw + Math.PI; booth.add(bFound);
      out.add(booth);
      // ENTRY POLISH (2026-11-28): same layout/track; readable forms, trim, signage, lighting, and a visible
      // stair connection beside the existing glass lift so the ground-to-deck route reads at a glance.
      var polish = new THREE.Group(); polish.name = 'race-entry-polish'; out.add(polish);
      var trimGold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.72, roughness: 0.28, emissive: 0x3a2a00, emissiveIntensity: 0.35 });
      var trimEmerald = new THREE.MeshBasicMaterial({ color: 0x2ee6a8, toneMapped: false });
      var trimCyan = new THREE.MeshBasicMaterial({ color: 0x7de8ff, toneMapped: false });
      var stairMat = new THREE.MeshStandardMaterial({ color: 0xd8e2ea, metalness: 0.28, roughness: 0.36, emissive: 0x10202a, emissiveIntensity: 0.12 });
      function addBox(name, w, h, d, pos, rotY, mat, rotX) {
        var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); mesh.name = name;
        mesh.position.copy(pos); mesh.rotation.order = 'YXZ'; mesh.rotation.y = rotY || 0; mesh.rotation.x = rotX || 0;
        polish.add(mesh); return mesh;
      }
      function signTexture(text, sub) {
        try {
          if (typeof document === 'undefined' || !document.createElement) return null;
          var c = document.createElement('canvas'); c.width = 512; c.height = 128;
          var x = c.getContext && c.getContext('2d'); if (!x || typeof x.fillText !== 'function') return null;
          x.fillStyle = '#101820'; x.fillRect(0, 0, 512, 128);
          x.strokeStyle = '#e8c45c'; x.lineWidth = 8; x.strokeRect(8, 8, 496, 112);
          x.fillStyle = '#ffd25a'; x.font = '700 58px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
          x.fillText(text, 256, sub ? 50 : 64);
          if (sub) { x.fillStyle = '#bff7e4'; x.font = '700 28px system-ui, sans-serif'; x.fillText(sub, 256, 94); }
          var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; return tex;
        } catch (e) { return null; }
      }
      function addSign(name, text, sub, w, h, pos, rotY) {
        var tex = signTexture(text, sub);
        // LANE 10: two back-to-back faces — a single DoubleSide plane reads mirrored from behind
        // (seat view showed reversed sign backs).
        var mat = new THREE.MeshBasicMaterial({ color: 0xffd25a, map: tex || null, toneMapped: false, side: THREE.FrontSide });
        var mesh = new THREE.Group(); mesh.name = name;
        [0, Math.PI].forEach(function (ry) {
          var f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); f.name = name + '-face';
          f.rotation.y = ry; f.position.z = ry ? -0.03 * U : 0.03 * U; mesh.add(f);
        });
        mesh.position.copy(pos); mesh.rotation.y = rotY || 0; polish.add(mesh); return mesh;
      }
      // Lift: gold mullions, a visible cabin at the base, bridge rails and posts.
      for (var rib = 0; rib < 6; rib++) {
        var ra = rib / 6 * Math.PI * 2;
        addBox('race-entry-polish-lift-rib', 0.12 * U, H, 0.12 * U, new THREE.Vector3(liftBase.x + Math.cos(ra) * 2.25 * U, liftG + H / 2, liftBase.z + Math.sin(ra) * 2.25 * U), ra, trimGold);
      }
      var cabin = new THREE.Mesh(new THREE.CylinderGeometry(1.75 * U, 1.75 * U, 2.1 * U, 20, 1, true), boothGlassMat);
      cabin.name = 'race-entry-polish-lift-cabin'; cabin.position.set(liftBase.x, liftG + 1.35 * U, liftBase.z); polish.add(cabin);
      var cabinCap = new THREE.Mesh(new THREE.TorusGeometry(1.85 * U, 0.12 * U, 8, 28), trimGold);
      cabinCap.name = 'race-entry-polish-lift-cabin-cap'; cabinCap.rotation.x = Math.PI / 2; cabinCap.position.set(liftBase.x, liftG + 2.45 * U, liftBase.z); polish.add(cabinCap);
      var bridgeLen = liftBase.distanceTo(new THREE.Vector3(liftTop.x, gnd, liftTop.z)) + 2 * U;
      var bridgeYaw = Math.atan2(liftTop.x - liftBase.x, liftTop.z - liftBase.z);
      var bridgePerp = new THREE.Vector3(-(liftTop.z - liftBase.z), 0, liftTop.x - liftBase.x).normalize();
      [-1, 1].forEach(function (sgn) {
        addBox('race-entry-polish-bridge-rail', 0.12 * U, 0.12 * U, bridgeLen, new THREE.Vector3((liftBase.x + liftTop.x) / 2 + bridgePerp.x * sgn * 1.15 * U, liftTop.y + 0.55 * U, (liftBase.z + liftTop.z) / 2 + bridgePerp.z * sgn * 1.15 * U), bridgeYaw, trimCyan);
        for (var post = 0; post < 4; post++) {
          var t = post / 3, px = liftBase.x + (liftTop.x - liftBase.x) * t + bridgePerp.x * sgn * 1.15 * U, pz = liftBase.z + (liftTop.z - liftBase.z) * t + bridgePerp.z * sgn * 1.15 * U;
          addBox('race-entry-polish-bridge-post', 0.1 * U, 0.65 * U, 0.1 * U, new THREE.Vector3(px, liftTop.y + 0.25 * U, pz), bridgeYaw, trimGold);
        }
      });
      // Stair flight beside the lift: ground beside the booth/lift up to the same deck edge the bridge serves.
      var stairStart = new THREE.Vector3(liftBase.x + bridgePerp.x * 3.1 * U, 0, liftBase.z + bridgePerp.z * 3.1 * U);
      stairStart.y = gAt(stairStart);
      var stairEnd = new THREE.Vector3(liftTop.x + bridgePerp.x * 3.1 * U, liftTop.y, liftTop.z + bridgePerp.z * 3.1 * U);
      var stairRun = Math.hypot(stairEnd.x - stairStart.x, stairEnd.z - stairStart.z), stairRise = Math.max(0, stairEnd.y - stairStart.y);
      var steps = Math.max(8, Math.min(28, Math.round(stairRise / (0.45 * U)) || 8));
      for (var step = 0; step < steps; step++) {
        var st = (step + 0.5) / steps;
        addBox('race-entry-polish-stair-step', 2.1 * U, 0.16 * U, stairRun / steps + 0.25 * U, new THREE.Vector3(stairStart.x + (stairEnd.x - stairStart.x) * st, stairStart.y + stairRise * st, stairStart.z + (stairEnd.z - stairStart.z) * st), bridgeYaw, stairMat);
      }
      // LANE 14: stringers + posts — the treads were floating slabs held only by the side rails.
      [-1, 1].forEach(function (sgn) {
        var sMid = new THREE.Vector3((stairStart.x + stairEnd.x) / 2 + bridgePerp.x * sgn * 0.85 * U, (stairStart.y + stairEnd.y) / 2 - 0.45 * U, (stairStart.z + stairEnd.z) / 2 + bridgePerp.z * sgn * 0.85 * U);
        addBox('race-entry-polish-stair-stringer', 0.16 * U, 1.1 * U, Math.hypot(stairRun, stairRise) + 0.6 * U, sMid, bridgeYaw, stairMat, -Math.atan2(stairRise, stairRun));
        [0.25, 0.5, 0.75].forEach(function (tt) {
          var px = stairStart.x + (stairEnd.x - stairStart.x) * tt + bridgePerp.x * sgn * 0.85 * U, pz = stairStart.z + (stairEnd.z - stairStart.z) * tt + bridgePerp.z * sgn * 0.85 * U;
          var topY = stairStart.y + stairRise * tt - 0.9 * U, gy = gAt({ x: px, z: pz });
          if (topY - gy > 0.15 * U) addBox('race-entry-polish-stair-post', 0.14 * U, topY - gy, 0.14 * U, new THREE.Vector3(px, (topY + gy) / 2, pz), bridgeYaw, trimGold);
        });
      });
      [-1, 1].forEach(function (sgn) {
        addBox('race-entry-polish-stair-rail', 0.1 * U, 0.1 * U, Math.hypot(stairRun, stairRise), new THREE.Vector3((stairStart.x + stairEnd.x) / 2 + bridgePerp.x * sgn * 1.05 * U, (stairStart.y + stairEnd.y) / 2 + 0.75 * U, (stairStart.z + stairEnd.z) / 2 + bridgePerp.z * sgn * 1.05 * U), bridgeYaw, trimGold, -Math.atan2(stairRise, stairRun));
      });
      // Grandstand + pits: fascia strips, seat-row glow, banners and readable signs on the existing forms.
      addBox('race-entry-polish-grandstand-roofline', 0.35 * U, 0.35 * U, 32 * U, at(-30.35, 0, 13.85 * U), yaw + Math.PI / 2, trimGold);
      // LANE 10: seat-row glow sits on each tier riser face (below the eye line of the row behind)
      // instead of four fascia strips at lat -30.45 that crossed seat->jumbotron sightlines (14 seats).
      for (var gr = 0; gr < 6; gr++) addBox('race-entry-polish-grandstand-seatglow', 0.16 * U, 0.16 * U, 30 * U, at(-31.4 - gr * 1.85 + 0.95, 0, (2.1 + gr * 1.55 - 0.6) * U), yaw + Math.PI / 2, trimEmerald);
      // LANE 10: sign mounted on the canopy fascia (lat -33.2, y 14.3U) — at lat -30.15/y 11.2U it
      // blocked the jumbotron centre sightline from 9 seats.
      addSign('race-entry-polish-grandstand-sign', 'GRANDSTAND', 'RACE ENTRY', 18 * U, 2.3 * U, at(-33.2, 0, 14.3 * U), yaw);
      addBox('race-entry-polish-grandstand-rear-trim', 0.3 * U, 0.3 * U, 30 * U, at(-41.25, 0, 12.6 * U), yaw + Math.PI / 2, trimGold);
      addBox('race-entry-polish-grandstand-rear-trim', 0.22 * U, 0.22 * U, 30 * U, at(-41.25, 0, 4.2 * U), yaw + Math.PI / 2, trimCyan);
      addSign('race-entry-polish-grandstand-rear-sign', 'RACE ENTRY', 'GRANDSTAND', 16 * U, 2.1 * U, at(-41.45, 0, 9.4 * U), yaw + Math.PI);
      // LANE 10: end banners lowered (centre 3.4U, spans 2.1..4.7U) — at 4.1..8.7U they crossed
      // end-seat sightlines to the jumbotron (2 seats).
      [-15.2, 15.2].forEach(function (along) { addBox('race-entry-polish-grandstand-banner', 0.14 * U, 2.6 * U, 1.1 * U, at(-30.3, along, 3.4 * U), yaw + Math.PI / 2, trimGold); });
      addBox('race-entry-polish-pits-roofline', 0.32 * U, 0.32 * U, 36 * U, at(30.75, -10, 7.85 * U), yaw + Math.PI / 2, trimGold);
      addSign('race-entry-polish-pits-sign', 'PITS', 'TEAM BAYS', 14 * U, 2 * U, at(30.55, -10, 6.4 * U), yaw + Math.PI);
      [-22, -10, 2].forEach(function (along) { addBox('race-entry-polish-pits-door-glow', 0.16 * U, 4.8 * U, 0.16 * U, at(30.65, along, 2.6 * U), yaw + Math.PI / 2, trimCyan); });
      addSign('race-entry-polish-tickets-sign', 'TICKETS', 'RACE ENTRY', 3.3 * U, 0.58 * U, new THREE.Vector3(boothAt.x + cOff.x * 0.86, boothG + 3.2 * U, boothAt.z + cOff.z * 0.86), yaw + Math.PI);
      var entryLight = new THREE.PointLight(0xffd98a, 260, 70 * U, 2); entryLight.name = 'race-entry-polish-light'; entryLight.position.set(liftBase.x, liftG + 6 * U, liftBase.z); polish.add(entryLight);
      var boothLight = new THREE.PointLight(0x9fe8ff, 160, 45 * U, 2); boothLight.name = 'race-entry-polish-booth-light'; boothLight.position.set(boothAt.x + cOff.x, boothG + 3 * U, boothAt.z + cOff.z); polish.add(boothLight);
      // ARRIVAL CONNECTION (2026-11-29 lane 07, owner: booth connected to the venue — booth -> lobby ->
      // stands): the booth (lat -14) and the grandstand entry flight (lat -27.4) sat ~13U apart with no
      // paved route, no queue space and no wayfinding, and the stair flight topped out 1.9U short of the
      // bridge edge. Build the missing links in the booth/lift/stair section only: queue lane at the
      // counter, a slab path with glowing edges to a lobby forecourt that meets the entry flight's first
      // point (lat -27.4, along 0, ground) exactly, signs at each decision point, and a stair-top landing
      // flush with the bridge deck. Path points are recorded so tests can assert booth->stands continuity
      // by concatenating this path with the viewing accessPath.
      var arrivalPath = [];
      function arrivalPoint(lat, along) {
        var pp = at(lat, along), gy = o.groundAt ? o.groundAt(pp.x, pp.z) : gnd;
        return { x: pp.x, y: gy + 0.12 * U, z: pp.z, lat: lat, along: along };
      }
      // Queue lane in front of the counter (counter face at lat -15.45): pad + rails, exit toward the path.
      var queueAt = at(-17.8, 6), queueG = gAt(queueAt);
      addBox('race-entry-polish-queue-pad', 5.2 * U, 0.2 * U, 4.4 * U, new THREE.Vector3(queueAt.x, queueG + 0.02 * U, queueAt.z), yaw + Math.PI / 2, stairMat);
      [-2.3, 2.3].forEach(function (da) {
        var rp = at(-17.9, 6 + da);
        addBox('race-entry-polish-queue-rail', 0.1 * U, 0.1 * U, 4 * U, new THREE.Vector3(rp.x, queueG + 0.85 * U, rp.z), yaw, trimGold);
        [-19.7, -17.9, -16.1].forEach(function (la) { var pp = at(la, 6 + da), pg = gAt(pp), topY = queueG + 0.85 * U; addBox('race-entry-polish-queue-post', 0.1 * U, Math.max(0.85 * U, topY - pg), 0.1 * U, new THREE.Vector3(pp.x, (topY + pg) / 2, pp.z), yaw, trimGold); });
      });
      // Slab path: booth front -> queue exit -> lobby forecourt -> entry flight start. Sampled <=1.8U.
      var arrivalLine = [[-15.45, 6], [-19.9, 6], [-23.5, 4.2], [-26.2, 1.6], [-27.4, 0]];
      for (var ai2 = 0; ai2 < arrivalLine.length - 1; ai2++) {
        var a0 = arrivalLine[ai2], a1 = arrivalLine[ai2 + 1];
        var segLen = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), segN = Math.max(1, Math.ceil(segLen / 1.8));
        var segYaw = Math.atan2((a1[0] - a0[0]) * side.x + (a1[1] - a0[1]) * fwd.x, (a1[0] - a0[0]) * side.z + (a1[1] - a0[1]) * fwd.z);
        var pl = -(a1[1] - a0[1]) / segLen, pa = (a1[0] - a0[0]) / segLen;
        for (var si2 = ai2 === 0 ? 0 : 1; si2 <= segN; si2++) {
          var pt = arrivalPoint(a0[0] + (a1[0] - a0[0]) * si2 / segN, a0[1] + (a1[1] - a0[1]) * si2 / segN);
          arrivalPath.push(pt);
          addBox('race-entry-polish-path-slab', 2.6 * U, 0.14 * U, segLen / segN * U + 0.3 * U, new THREE.Vector3(pt.x, pt.y - 0.07 * U, pt.z), segYaw, stairMat);
          [-1, 1].forEach(function (sgn) {
            var ep = at(pt.lat + pl * sgn * 1.25, pt.along + pa * sgn * 1.25);
            addBox('race-entry-polish-path-edge', 0.12 * U, 0.08 * U, segLen / segN * U + 0.3 * U, new THREE.Vector3(ep.x, pt.y + 0.02 * U, ep.z), segYaw, trimEmerald);
          });
        }
      }
      // Lobby forecourt meeting the grandstand apron + entry flight.
      var lobbyAt = at(-27.4, 0), lobbyG = gAt(lobbyAt);
      addBox('race-entry-polish-lobby-pad', 5.4 * U, 0.2 * U, 4.6 * U, new THREE.Vector3(lobbyAt.x, lobbyG + 0.02 * U, lobbyAt.z), yaw + Math.PI / 2, stairMat);
      var lobbyLight = new THREE.PointLight(0xffd98a, 140, 40 * U, 2); lobbyLight.name = 'race-entry-polish-lobby-light'; lobbyLight.position.set(lobbyAt.x, lobbyG + 4 * U, lobbyAt.z); polish.add(lobbyLight);
      // Race station finish (2026-12-05): waiting benches + lamp posts on the lobby forecourt,
      // seated on local ground like the sign posts.
      [-6, 6].forEach(function (along) {
        var bp = at(-27.4, along), bg = gAt(bp);
        addBox('race-entry-polish-bench-seat', 3.6 * U, 0.22 * U, 1 * U, new THREE.Vector3(bp.x, bg + 0.85 * U, bp.z), yaw, stairMat);
        addBox('race-entry-polish-bench-back', 3.6 * U, 1 * U, 0.16 * U, new THREE.Vector3(bp.x, bg + 1.5 * U, bp.z), yaw, trimGold);
        [-1.5, 1.5].forEach(function (off) { var lp3 = at(-27.4, along + off); addBox('race-entry-polish-bench-leg', 0.28 * U, 0.85 * U, 0.8 * U, new THREE.Vector3(lp3.x, gAt(lp3) + 0.42 * U, lp3.z), yaw, trimGold); });
      });
      [-9, 9].forEach(function (along) {
        var lp4 = at(-27.4, along), lg = gAt(lp4);
        addBox('race-entry-polish-lamp-post', 0.14 * U, 4.2 * U, 0.14 * U, new THREE.Vector3(lp4.x, lg + 2.1 * U, lp4.z), yaw, trimGold);
        addBox('race-entry-polish-lamp-head', 0.5 * U, 0.5 * U, 0.5 * U, new THREE.Vector3(lp4.x, lg + 4.4 * U, lp4.z), yaw, trimCyan);
      });
      // Wayfinding at each decision point: queue exit, lobby, lift base.
      function addSignPost(lat, along, hgt) { var pp = at(lat, along), pg = gAt(pp), topY = gnd + hgt; addBox('race-entry-polish-sign-post', 0.12 * U, Math.max(hgt, topY - pg + 0.2 * U), 0.12 * U, new THREE.Vector3(pp.x, (topY + pg - 0.2 * U) / 2, pp.z), yaw, trimGold); }   // lane 14: posts reach local ground
      addSignPost(-20.6, 7.4, 2.6 * U); addSignPost(-20.6, 10.2, 2.6 * U);
      addSign('race-entry-polish-stands-sign', 'STANDS', 'THIS WAY', 3.4 * U, 0.8 * U, at(-20.6, 8.8, 2.6 * U), yaw);
      addSignPost(-28.6, -2.2, 3.4 * U); addSignPost(-28.6, 2.2, 3.4 * U);
      addSign('race-entry-polish-lobby-sign', 'LOBBY', 'STANDS', 4.4 * U, 1 * U, at(-28.6, 0, 3.4 * U), yaw);
      addSignPost(-14, -5.4, 3 * U);
      addSign('race-entry-polish-lift-sign', 'LIFT', 'START DECK', 3 * U, 0.75 * U, at(-14, -5.4, 3 * U), Math.atan2(fwd.x, fwd.z));
      // Stair-top landing: spans the 1.9U gap between the stair top (perp 3.1U, half-width 1.05U) and the
      // bridge (half-width 1.2U), top flush with the bridge deck (liftTop.y). Foot pad grounds the start.
      addBox('race-entry-polish-stair-foot-pad', 3 * U, 0.2 * U, 3 * U, new THREE.Vector3(stairStart.x, stairStart.y + 0.02 * U, stairStart.z), bridgeYaw, stairMat);
      var landingC = new THREE.Vector3(liftTop.x + bridgePerp.x * 1.55 * U, liftTop.y - 0.15 * U, liftTop.z + bridgePerp.z * 1.55 * U);
      addBox('race-entry-polish-stair-landing', 3.6 * U, 0.3 * U, 2.6 * U, landingC, bridgeYaw, stairMat);
      addBox('race-entry-polish-stair-landing-rail', 0.1 * U, 0.1 * U, 2.6 * U, new THREE.Vector3(liftTop.x + bridgePerp.x * 3.3 * U, liftTop.y + 0.55 * U, liftTop.z + bridgePerp.z * 3.3 * U), bridgeYaw, trimCyan);
      [-1, 1].forEach(function (sgn) {
        var lp2 = new THREE.Vector3(liftTop.x + bridgePerp.x * 3.3 * U + (liftTop.x - liftBase.x) / bridgeLen * sgn * 1.2 * U, liftTop.y + 0.27 * U, liftTop.z + bridgePerp.z * 3.3 * U + (liftTop.z - liftBase.z) / bridgeLen * sgn * 1.2 * U);
        addBox('race-entry-polish-stair-landing-post', 0.1 * U, 0.55 * U, 0.1 * U, lp2, bridgeYaw, trimGold);
        // LANE 14: support posts under the landing's outer edge (the slab was held only by its bridge overlap)
        var spx = liftTop.x + bridgePerp.x * 3.1 * U + (liftTop.x - liftBase.x) / bridgeLen * sgn * 1.0 * U, spz = liftTop.z + bridgePerp.z * 3.1 * U + (liftTop.z - liftBase.z) / bridgeLen * sgn * 1.0 * U;
        var sgy = gAt({ x: spx, z: spz }), sTop = liftTop.y - 0.3 * U;
        if (sTop - sgy > 0.15 * U) addBox('race-entry-polish-stair-landing-support', 0.16 * U, sTop - sgy, 0.16 * U, new THREE.Vector3(spx, (sTop + sgy) / 2, spz), bridgeYaw, trimGold);
      });
      var arrMaxGap = 0, arrMaxRise = 0, arrLen = 0;
      for (var ai3 = 1; ai3 < arrivalPath.length; ai3++) {
        var gap3 = Math.hypot(arrivalPath[ai3].x - arrivalPath[ai3 - 1].x, arrivalPath[ai3].z - arrivalPath[ai3 - 1].z);
        arrMaxGap = Math.max(arrMaxGap, gap3); arrLen += gap3;
        arrMaxRise = Math.max(arrMaxRise, Math.abs(arrivalPath[ai3].y - arrivalPath[ai3 - 1].y));
      }
      stats.arrival = { points: arrivalPath.length, maxGap: arrMaxGap, maxRise: arrMaxRise, length: arrLen, from: arrivalPath[0], to: arrivalPath[arrivalPath.length - 1] };
      stats.stair = { steps: steps, risePerStep: steps ? stairRise / steps : 0, landingTopY: liftTop.y, bridgeTopY: liftTop.y, landingBridgeOverlap: (1.55 + 1.8) - 1.2 > 0 ? 1.2 - (1.55 - 1.8) : 0, landingStairOverlap: (1.55 + 1.8) - (3.1 - 1.05) };
      stats.polish = polish.children.length + 1;
      // VIEWING (2026-11-29, owner: "seats and jumbotron for people to watch the race"): usable grandstand
      // seats (instanced cushions/backs + registered WorldSit points, centre aisle + stairs from the front
      // walkway) and a jumbotron across the track bound to the real race state (window.__raceRun.state()).
      var viewing = new THREE.Group(); viewing.name = 'race-viewing'; out.add(viewing);
      var seatYaw = Math.atan2(side.x, side.z);   // seats face the deck (+side, toward the track)
      var seatQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), seatYaw);
      var seatRows = 6, seatMats = [], seatList = [];
      for (var sr = 0; sr < seatRows; sr++) {
        var rowLat = -31.4 - sr * 1.85, rowY = gnd + (2.1 + sr * 1.55) * U;
        // Lane 04 (2026-11-29): integer seat index — the float loop skipped +1.7 but kept -1.7
        // (accumulated rounding), leaving an asymmetric centre aisle. 16 seats/row x 6 = 96.
        for (var si = -8; si <= 8; si++) {
          if (si === 0) continue;   // centre aisle
          var sa = si * 1.7;
          var sp = at(rowLat, sa); sp.y = rowY; seatMats.push(sp);
          seatList.push({ id: 'race-grandstand-' + (o.cid || 'circuit') + '-r' + sr + '-' + seatList.length, x: sp.x, y: rowY + 0.45 * U, z: sp.z, yaw: seatYaw });
        }
        var trim = new THREE.Mesh(new THREE.BoxGeometry(0.14 * U, 0.14 * U, 29 * U), trimGold);
        trim.name = 'race-viewing-row-trim'; var tp = at(rowLat + 0.55, 0); trim.position.set(tp.x, rowY + 0.1 * U, tp.z); trim.rotation.y = yaw + Math.PI / 2; viewing.add(trim);
      }
      var cushionIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95 * U, 0.18 * U, 0.85 * U), new THREE.MeshStandardMaterial({ color: 0xe9ddc4, roughness: 0.5, metalness: 0.12 }), seatMats.length);
      cushionIM.name = 'race-viewing-seat-cushions';
      var backIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95 * U, 1.2 * U, 0.16 * U), new THREE.MeshStandardMaterial({ color: 0x1f7a5c, roughness: 0.5, metalness: 0.12, emissive: 0x06231a, emissiveIntensity: 0.3 }), seatMats.length);
      backIM.name = 'race-viewing-seat-backs';
      // Lane 04 (2026-11-29): seats read as floating slabs — add pedestals + side frames (armrests)
      // and recline the backs so every seat is visibly supported, venue-style. Sit points unmoved.
      var seatFrameMat = new THREE.MeshStandardMaterial({ color: 0x24313e, metalness: 0.4, roughness: 0.4 });
      var pedestalIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5 * U, 0.36 * U, 0.5 * U), seatFrameMat, seatMats.length);
      pedestalIM.name = 'race-viewing-seat-pedestals';
      var frameIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08 * U, 0.75 * U, 0.7 * U), seatFrameMat, seatMats.length * 2);
      frameIM.name = 'race-viewing-seat-frames';
      var backQ = seatQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.14));
      seatMats.forEach(function (sp, i) {
        cushionIM.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(sp.x, sp.y + 0.45 * U, sp.z), seatQ, new THREE.Vector3(1, 1, 1)));
        backIM.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(sp.x - side.x * 0.44 * U, sp.y + 0.72 * U, sp.z - side.z * 0.44 * U), backQ, new THREE.Vector3(1, 1, 1)));
        pedestalIM.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(sp.x, sp.y + 0.18 * U, sp.z), seatQ, new THREE.Vector3(1, 1, 1)));
        [-1, 1].forEach(function (sgn, k) {
          frameIM.setMatrixAt(i * 2 + k, new THREE.Matrix4().compose(new THREE.Vector3(sp.x + fwd.x * sgn * 0.52 * U, sp.y + 0.375 * U, sp.z + fwd.z * sgn * 0.52 * U), seatQ, new THREE.Vector3(1, 1, 1)));
        });
      });
      cushionIM.instanceMatrix.needsUpdate = true; backIM.instanceMatrix.needsUpdate = true;
      pedestalIM.instanceMatrix.needsUpdate = true; frameIM.instanceMatrix.needsUpdate = true;
      cushionIM.computeBoundingSphere(); backIM.computeBoundingSphere(); pedestalIM.computeBoundingSphere(); frameIM.computeBoundingSphere();
      viewing.add(cushionIM); viewing.add(backIM); viewing.add(pedestalIM); viewing.add(frameIM);
      // Row markers on each riser face beside the aisles (venue wayfinding read).
      var markerIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34 * U, 0.34 * U, 0.06 * U), trimGold, seatRows * 4);
      markerIM.name = 'race-viewing-row-markers';
      var mi = 0;
      for (var mr = 0; mr < seatRows; mr++) {
        var mLat = -31.4 - mr * 1.85 + 0.97, mY = gnd + (2.1 + mr * 1.55 - 0.5) * U;
        [-14, -1.35, 1.35, 14].forEach(function (along) {
          var mp = at(mLat, along);
          markerIM.setMatrixAt(mi++, new THREE.Matrix4().compose(new THREE.Vector3(mp.x, mY, mp.z), seatQ, new THREE.Vector3(1, 1, 1)));
        });
      }
      markerIM.instanceMatrix.needsUpdate = true; markerIM.computeBoundingSphere(); viewing.add(markerIM);
      if (root.WorldSit && root.WorldSit.register) seatList.forEach(function (s) { root.WorldSit.register(s); });
      // R2 (2026-11-29, owner: grandstand "fixed and more intricate compared to the ground like a real
      // building and access to it"): the GLB was placed at one sampled ground height with no foundation,
      // so on sloped terrain it read as a floating slab. Build the building under/around it: stepped
      // foundation seated from the lowest sampled terrain under the footprint, piers, tier structure,
      // side/rear walls, canopy on supports, railings — then continuous access ground -> walkway -> rows.
      var building = new THREE.Group(); building.name = 'race-grandstand-building'; viewing.add(building);
      var stoneMat = new THREE.MeshStandardMaterial({ color: 0x8f9aa6, metalness: 0.2, roughness: 0.55, emissive: 0x0c141c, emissiveIntensity: 0.15 });
      var ivoryMat = new THREE.MeshStandardMaterial({ color: 0xe9ddc4, metalness: 0.18, roughness: 0.42, emissive: 0x2a2110, emissiveIntensity: 0.12 });
      var darkMat = new THREE.MeshStandardMaterial({ color: 0x24313e, metalness: 0.35, roughness: 0.45 });
      function bBox(name, latW, h, alongW, lat, along, y, mat, rotX) {
        var m = new THREE.Mesh(new THREE.BoxGeometry(latW, h, alongW), mat); m.name = name;
        var pp = at(lat, along); m.position.set(pp.x, y, pp.z); m.rotation.order = 'YXZ'; m.rotation.y = yaw + Math.PI / 2; m.rotation.x = rotX || 0;
        building.add(m); return m;
      }
      var minG = gnd, maxG = gnd;
      for (var gl = -42; gl <= -29; gl += 3.25) for (var ga = -17; ga <= 17; ga += 4.25) {
        var gp = at(gl, ga), gv = o.groundAt ? o.groundAt(gp.x, gp.z) : gnd;
        if (gv < minG) minG = gv; if (gv > maxG) maxG = gv;
      }
      var foundBottom = minG - 0.5 * U, foundTop = gnd + 0.35 * U;
      bBox('race-grandstand-foundation', 14.5 * U, foundTop - foundBottom, 35 * U, -35.5, 0, (foundTop + foundBottom) / 2, stoneMat);
      bBox('race-grandstand-plinth', 13 * U, 0.5 * U, 33.5 * U, -35.5, 0, foundTop + 0.25 * U, ivoryMat);
      bBox('race-grandstand-apron', 3.4 * U, 0.22 * U, 33 * U, -28.2, 0, gnd + 0.11 * U, stoneMat);
      // piers under the tier structure (front + rear rows of columns)
      for (var pa = -15; pa <= 15; pa += 5) {
        bBox('race-grandstand-pier', 0.8 * U, 2.1 * U, 0.8 * U, -30.6, pa, foundTop + 1.05 * U, stoneMat);
        bBox('race-grandstand-pier', 0.8 * U, 9.8 * U, 0.8 * U, -40.6, pa, foundTop + 4.9 * U, stoneMat);
      }
      // stepped tier structure under every seat row (solid building mass, not floating seats)
      // Lane 04: tiers widened 30 -> 32 so the end aisles sit beside the seat block (not through
      // the end seats) and meet the side walls.
      for (var tr2 = 0; tr2 < seatRows; tr2++) {
        var tLat = -31.4 - tr2 * 1.85, tTop = gnd + (2.1 + tr2 * 1.55) * U;
        bBox('race-grandstand-tier', 1.85 * U, tTop - foundTop, 32 * U, tLat, 0, (tTop + foundTop) / 2, tr2 % 2 ? ivoryMat : stoneMat);
      }
      // side walls + rear facade with window strips (building enclosure)
      [-16.4, 16.4].forEach(function (along) {
        // LANE 10: the sidewall is built around real glass openings (columns + sill bands), not a
        // solid slab with strips on it — end-seat sightlines to the jumbotron cross this wall.
        // Glass span lat -40.5..-29.9; bands y 2.8..6.3 / 6.8..10.8 / 10.8..13.8 (foundTop-relative).
        bBox('race-grandstand-sidewall', 0.75 * U, 13.8 * U, 0.5 * U, -40.875, along, foundTop + 6.9 * U, ivoryMat);
        // glass runs to the wall front edge (-29.75): a front column sliver clipped 2 sightlines
        bBox('race-grandstand-sidewall', 10.75 * U, 2.8 * U, 0.5 * U, -35.125, along, foundTop + 1.4 * U, ivoryMat);
        // Lane 10 refill (host terrain): the 6.2..7.0U mullion band clipped seat r2-47's screen-centre
        // ray on real terrain (screen sits lower relative to the stand); band narrowed to 6.3..6.8U.
        bBox('race-grandstand-sidewall', 10.75 * U, 0.5 * U, 0.5 * U, -35.125, along, foundTop + 6.55 * U, ivoryMat);
        // Side-facade finish (2026-11-30): the side walls were plain ivory slabs from the track.
        // Window strips, piers, a gold cornice and a stone base band make each end read as the
        // same finished venue building as the rear facade. Accent layer only; no access change.
        var out = along + (along < 0 ? -0.34 : 0.34);
        var sideGlass = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0.15, emissive: 0x0a3a44, emissiveIntensity: 0.35, depthWrite: false });
        [[4.55, 3.5], [8.8, 4.0], [12.3, 3.0]].forEach(function (wb) { bBox('race-grandstand-side-window', 10.75 * U, wb[1] * U, 0.18 * U, -35.125, out, foundTop + wb[0] * U, sideGlass); });
        [-40.875].forEach(function (plat) { bBox('race-grandstand-side-pier', 0.55 * U, 12.6 * U, 0.62 * U, plat, out, foundTop + 6.3 * U, stoneMat); });   // rear pier only: a front pier clips end-seat sightlines
        bBox('race-grandstand-side-cornice', 11.8 * U, 0.45 * U, 0.72 * U, -35.5, out, foundTop + 13.55 * U, trimGold);
        bBox('race-grandstand-side-base', 11.8 * U, 0.7 * U, 0.72 * U, -35.5, out, foundTop + 0.55 * U, stoneMat);
      });
      bBox('race-grandstand-rearwall', 0.5 * U, 13.8 * U, 32.5 * U, -41.4, 0, foundTop + 6.9 * U, ivoryMat);
      [4.5, 8, 11.5].forEach(function (wy) { bBox('race-grandstand-rear-window', 0.2 * U, 1.1 * U, 28 * U, -41.05, 0, foundTop + wy * U, darkMat); });
      // canopy roof over the top rows + gold fascia. Lane 04: the old front posts hung from the
      // canopy with their feet 4.6U above the tiers (floating, and in the centre aisle sightline).
      // Cantilever instead: rear-wall pilasters grounded on the foundation + struts to the front edge.
      var canH = (gnd + 14.375 * U) - foundTop;
      [-15, -7.5, 0, 7.5, 15].forEach(function (along) {
        bBox('race-grandstand-canopy-post', 0.4 * U, canH, 0.45 * U, -41.35, along, foundTop + canH / 2, trimGold);
        var strut = bBox('race-grandstand-canopy-strut', 7.81 * U, 0.28 * U, 0.28 * U, -37.475, along, gnd + 13.875 * U, trimGold);
        strut.rotation.z = -0.122;
      });
      bBox('race-grandstand-canopy', 8.5 * U, 0.35 * U, 33 * U, -37.6, 0, gnd + 14.55 * U, ivoryMat, 0.06);
      bBox('race-grandstand-canopy-fascia', 0.3 * U, 0.9 * U, 33 * U, -33.4, 0, gnd + 14.3 * U, trimGold);
      // front railing along the walkway: top rail + mid-rail + kick plate (venue guard standard),
      // run wall-to-wall over the widened walkway. Lane 04.
      bBox('race-grandstand-rail', 0.12 * U, 0.12 * U, 32 * U, -29.55, 0, gnd + 2.55 * U, trimGold);
      bBox('race-grandstand-rail-mid', 0.09 * U, 0.09 * U, 32 * U, -29.55, 0, gnd + 2.08 * U, trimGold);
      bBox('race-grandstand-rail-kick', 0.06 * U, 0.3 * U, 32 * U, -29.55, 0, gnd + 1.78 * U, darkMat);
      for (var rp = -15; rp <= 15; rp += 3) bBox('race-grandstand-rail-post', 0.1 * U, 1 * U, 0.1 * U, -29.55, rp, gnd + 2.05 * U, trimGold);
      stats.foundation = { bottom: foundBottom, top: foundTop, minGround: minG, maxGround: maxG, ground: gnd };
      // ACCESS: ground -> entry stairs -> front walkway -> aisle stairs -> every row. Lane 04:
      // rises halved (6 steps/row, max 0.26U), end aisles moved beside the seat block (the old
      // side flights climbed through the end seats), handrails rebuilt up-slope with posts (the
      // old rails ran along-track through the seats), entry flights get rails + stringers, and
      // every tread gets a gold nosing. The centre path is recorded for tests.
      var walk = new THREE.Mesh(new THREE.BoxGeometry(2.2 * U, 0.16 * U, 32 * U), stairMat);
      walk.name = 'race-viewing-walkway'; var wp = at(-30.2, 0); walk.position.set(wp.x, gnd + 1.55 * U, wp.z); walk.rotation.y = yaw + Math.PI / 2; viewing.add(walk);
      var accessPath = [], nosings = [];
      // LANE 14: treads are solid risers down to their support (tier top / walkway / apron), not
      // floating slabs — tread tops and the recorded path are unchanged.
      function treadSupportY(lat, along) {
        if (lat <= -30.475) { var r = Math.min(5, Math.max(0, Math.floor((-30.475 - lat) / 1.85))); return gnd + (2.1 + r * 1.55) * U; }   // tier tops tile the seat block
        if (lat <= -29.1) return gnd + 1.63 * U;   // walkway top
        var sup = gAt(at(lat, along)); if (lat >= -29.9) sup = Math.max(sup, gnd + 0.22 * U);   // apron top
        return sup;
      }
      function accessStep(lat, along, y, wAlong) {
        var sp2 = at(lat, along);
        var topY = y + 0.07 * U, supY = Math.min(treadSupportY(lat, along), y - 0.07 * U);
        var hgt = Math.max(0.14 * U, topY - supY);
        var step = new THREE.Mesh(new THREE.BoxGeometry(0.6 * U, hgt, wAlong * U), stairMat);
        step.name = 'race-viewing-aisle-step'; step.position.set(sp2.x, topY - hgt / 2, sp2.z); step.rotation.y = yaw + Math.PI / 2; viewing.add(step);
        nosings.push({ lat: lat + 0.23, along: along, y: y + 0.09 * U, w: wAlong });
        return { x: sp2.x, y: y, z: sp2.z, lat: lat, along: along };
      }
      function slopeRail(name, latA, yA, latB, yB, along, postLats) {
        var run = Math.abs(latB - latA), rise = (yB - yA) / U, len = Math.hypot(run, rise);
        var rail = new THREE.Mesh(new THREE.BoxGeometry(len * U, 0.1 * U, 0.1 * U), trimGold);
        rail.name = name; var rp3 = at((latA + latB) / 2, along);
        rail.position.set(rp3.x, (yA + yB) / 2, rp3.z); rail.rotation.order = 'YXZ'; rail.rotation.y = yaw + Math.PI / 2; rail.rotation.z = Math.atan2(rise, run); viewing.add(rail);
        postLats.forEach(function (plat) {
          // Posts run 0.45U below the nominal tread line: the stepped treads sit up to 0.33U
          // under the linear rail slope, so a flush-cut post would float (lane 04 resume fix).
          var surfY = yA + (yB - yA) * Math.abs(plat - latA) / run - 0.9 * U;
          var post = new THREE.Mesh(new THREE.BoxGeometry(0.08 * U, 1.35 * U, 0.08 * U), trimGold);
          post.name = name + '-post'; var pp3 = at(plat, along);
          post.position.set(pp3.x, surfY + 0.225 * U, pp3.z); post.rotation.y = yaw + Math.PI / 2; viewing.add(post);
        });
      }
      [{ entry: 0, climb: 0, w: 1.9 }, { entry: -13.6, climb: -15, w: 1.6 }, { entry: 13.6, climb: 15, w: 1.6 }].forEach(function (aisle) {
        var entryG = gAt(at(-27.4, aisle.entry));   // LANE 14: flight starts on the local terrain (the arrival path ends there), not the frame-0 sample
        var epath = [{ lat: -27.4, y: entryG }];
        for (var es = 1; es <= 6; es++) epath.push({ lat: -27.4 - es * (2.8 / 6), y: entryG + (gnd + 1.55 * U - entryG) * es / 6 });   // entry flight: ground -> walkway
        epath.forEach(function (pt) { var rec = accessStep(pt.lat, aisle.entry, pt.y, 1.9); if (aisle.entry === 0) accessPath.push(rec); });
        for (var rr2 = 0; rr2 < seatRows; rr2++) {
          var fromY = gnd + (rr2 === 0 ? 1.55 : 2.1 + (rr2 - 1) * 1.55) * U, toY = gnd + (2.1 + rr2 * 1.55) * U;
          var fromLat = rr2 === 0 ? -30.2 : -31.4 - (rr2 - 1) * 1.85, toLat = -31.4 - rr2 * 1.85;
          for (var ss = 1; ss <= 6; ss++) {
            var rec2 = accessStep(fromLat + (toLat - fromLat) * ss / 6, aisle.climb, fromY + (toY - fromY) * ss / 6, aisle.w);
            if (aisle.climb === 0) accessPath.push(rec2);
          }
        }
        var railOff = aisle.w / 2 + 0.1;
        [-1, 1].forEach(function (sgn) {
          slopeRail('race-viewing-entry-rail', -27.4, gnd + 0.9 * U, -30.2, gnd + 2.45 * U, aisle.entry + sgn * 1.05, [-28.1, -29.5]);
          slopeRail('race-viewing-aisle-rail', -30.2, gnd + 2.45 * U, -40.65, gnd + 10.75 * U, aisle.climb + sgn * railOff, [-31.4, -34.1, -36.8, -39.5]);
          var stringer = new THREE.Mesh(new THREE.BoxGeometry(3.2 * U, 0.35 * U, 0.12 * U), darkMat);
          stringer.name = 'race-viewing-entry-stringer'; var stp = at(-28.8, aisle.entry + sgn * 0.8);
          stringer.position.set(stp.x, gnd + 0.65 * U, stp.z); stringer.rotation.order = 'YXZ'; stringer.rotation.y = yaw + Math.PI / 2; stringer.rotation.z = Math.atan2(1.55, 2.8); viewing.add(stringer);
        });
      });
      var nosingIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14 * U, 0.05 * U, 1 * U), trimGold, nosings.length);
      nosingIM.name = 'race-viewing-step-nosing';
      nosings.forEach(function (n, i) {
        var np = at(n.lat, n.along);
        nosingIM.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(np.x, n.y, np.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI / 2), new THREE.Vector3(1, 1, n.w)));
      });
      nosingIM.instanceMatrix.needsUpdate = true; nosingIM.computeBoundingSphere(); viewing.add(nosingIM);
      var maxRise = 0; for (var ai = 1; ai < accessPath.length; ai++) maxRise = Math.max(maxRise, accessPath[ai].y - accessPath[ai - 1].y);
      stats.access = { steps: accessPath.length, maxRise: maxRise, topY: accessPath.length ? accessPath[accessPath.length - 1].y : 0 };
      stats.seats = seatList.length; stats.seatRows = seatRows; stats.seatsPerRow = seatList.length / seatRows;
      // JUMBOTRON R2: moved down-track and angled at the seat block so the full screen clears the start
      // gate and pits from every seat; thick body from buildJumbotron. Data = real race state only.
      var jumbo = buildJumbotron(THREE, o.cid);
      var jPos = at(42, 64), jG = gAt(jPos); jumbo.group.position.set(jPos.x, jG, jPos.z);   // LANE 14: seated on local ground (feet bury 2 m as plinths)
      var jDir = new THREE.Vector3(side.x * -78 + fwd.x * -64, 0, side.z * -78 + fwd.z * -64).normalize();
      jumbo.group.rotation.y = Math.atan2(jDir.x, jDir.z);
      viewing.add(jumbo.group); stats.jumbotron = 1;
      stats.jumbotronPos = { x: jPos.x, y: jG, z: jPos.z, lat: 42, along: 64, thickness: 3.4 * U, screenW: 35.5 * U, screenH: 13.4 * U, screenY: jG + 18 * U };
      var jumboUpdate = function () { var st = root.__raceRun && root.__raceRun.state ? root.__raceRun.state() : null; jumbo.draw(jumboLines(st, o.cid)); return st; };
      jumboUpdate();
      if (typeof setInterval !== 'undefined') setInterval(jumboUpdate, 250);   // poll fast; draw() uploads only on change
      // Clerk post behind the counter, OUTSIDE the booth body: the body front face sits at
      // cOff*(1.1/1.45) (half-depth 1.1U toward the counter) and the counter centre at cOff
      // (1.45U), so cOff*0.88 (~1.28U) stands the clerk between face and counter, visible
      // above the counter slab. The previous post (boothAt - cOff*0.4) sat inside the solid
      // booth box facing away from the counter — a bot assigned there would be invisible.
      // yaw faces the counter/player side (cOff direction), like the booth window/sign.
      var botPost = { x: boothAt.x + cOff.x * 0.88, y: boothG, z: boothAt.z + cOff.z * 0.88, yaw: yaw + Math.PI, role: 'race-ticket-clerk' };
      stats.ticketBooth = 1;
      // Staff the post through the existing townsfolk post system (world-townsfolk.js:
      // authored posts {file, glb, realm, x, z, yaw, label}, proximity-spawned bots).
      // Publish to __raceBotPosts for a townsfolk build that has not run yet, and push
      // live into __townsfolk.posts when it has — dress() is async per circuit, so
      // either order must land the clerk. Deduped by label per circuit.
      var clerkPost = { file: 'analyst', glb: 'engineer', realm: 'grid', x: botPost.x, z: botPost.z, yaw: botPost.yaw, label: 'race-ticket-' + (o.cid || 'circuit'), role: botPost.role };
      var reg = root.__raceBotPosts = root.__raceBotPosts || [];
      if (!reg.some(function (p) { return p.label === clerkPost.label; })) reg.push(clerkPost);
      var tf = root.__townsfolk;
      if (tf && tf.posts && !tf.posts.some(function (p) { return p.label === clerkPost.label; })) {
        clerkPost.useGlb = tf.mode === 'glb';
        tf.posts.push(clerkPost);
      }
      stats.ticketClerk = 1;
      console.info('[race-kit]', stats);
      return { group: out, lift: lift, ticketBooth: { pos: { x: boothAt.x, y: boothG, z: boothAt.z }, botPost: botPost }, arrivalPath: arrivalPath, seats: seatList, accessPath: accessPath, jumbotron: { update: jumboUpdate, board: jumbo.board, group: jumbo.group }, stats: stats };
    });
  }

  /* E at the lift base -> stand on the deck at the start line; E on the deck near the start -> back to the base. */
  function wireLift(lift, o) {
    if (typeof document === 'undefined' || !o.getPlayer) return;
    var near = function (p, a, r) { return p && Math.hypot(p.x - a.x, p.z - a.z) < r && Math.abs((p.y || a.y) - a.y) < 12 * (o.U || 3.89); };
    document.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyE' || e.repeat) return; var tg = e.target && e.target.tagName; if (tg === 'INPUT' || tg === 'TEXTAREA') return;
      var p = o.getPlayer(); if (!p) return; var dest = null;
      // 2026-10-23 owner: "when you're on the track you're in a car": the lift no longer drops you on foot onto the deck - it opens the
      // car select for this circuit, and the race starts you on the start line in your car. (Deck -> ground still works for anyone stuck up there.)
      if (near(p, lift.base, lift.r) || (lift.booth && near(p, lift.booth, lift.r))) { var RS = root.WorldRaceSelect; if (RS && (RS.openDirect || RS.open)) { (RS.openDirect || RS.open).call(RS, { cid: o.cid }); e.stopImmediatePropagation(); e.preventDefault(); return; } dest = lift.top; }
      else if (near(p, lift.top, lift.r * 2)) dest = lift.base;
      if (!dest) return;
      p.x = dest.x; p.z = dest.z; if ('y' in p) p.y = dest.y + 0.2; e.stopImmediatePropagation(); e.preventDefault();
      if (root.Navi && root.Navi.toast) root.Navi.toast(dest === lift.top ? 'Start deck - race board is at the gate' : 'Ground level');
    }, true);
  }

  root.WorldRaceKit = { dress: dress, jumboLines: jumboLines };
})(typeof window !== 'undefined' ? window : globalThis);
