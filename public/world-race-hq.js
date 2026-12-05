/* world-race-hq.js — RACE HQ (owner 2026-10-16: "a building for the one on the ground and a shop center in it to buy a car, later car upgrades ...
 * that could be the starting point, and you can do the short race or the long one across the map and back down to the building").
 *
 *   WorldRaceHQ.init({ THREE, scene, GLTFLoader, heightAt(x,z), getPlayer():{x,z}|null, U })
 *   Places the Blender K27 Race HQ (1.5x, gold-capped beacon spire spins) (assets/kits/shaddai_race_hq_v01.glb) on the ground beside Dragon Gate, its door facing the Skyline Circuit pit straight
 *   (the long race starts there). Four showroom turntables carry slowly turning race ships. E anywhere inside the showroom opens the HQ desk:
 *     1 Short race (Dragon Gate)   2 Full Course (Skyline Circuit)   3 Showroom (buy a ride with Sparks)   4 Upgrades (coming soon)
 *   Owned rides: localStorage 'shd.raceGarage' = { owned:[typeId] } (client-side like the existing garage; must move server-side before real money).
 *   ?racehq=0 disables.
 */
(function (root) {
  'use strict';
  var POS_M = { e: 1737, n: -302.9 }, YAW = -0.182, SC = 1.5, FOOT_M = 28 * SC, KEY = 'shd.raceGarage';   // owner moved it to Dragon Gate's west tip (Blender); 1.5x (TURTLE), 12 m west so the podium clears the deck
  var FEATURED = ['arrow', 'viper', 'raptor', 'lancer'];
  var PRICE = function (T) { return T.ship ? 1500 : T.bike ? 900 : T.water ? 1100 : 600; };
  var H = null, grp = null, panel = null, tables = [], center = null, inner = 0, beacon = null;

  function garage() { try { var g = JSON.parse(localStorage.getItem(KEY) || '{}'); g.owned = g.owned || []; return g; } catch (e) { return { owned: [] }; } }
  function save(g) { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch (e) {} }
  function owns(id) { return garage().owned.indexOf(id) >= 0; }
  function toast(m) { if (root.Navi && root.Navi.toast) root.Navi.toast(m); }
  function sparks() { return root.ShdSparks && root.ShdSparks.get ? root.ShdSparks.get() : 0; }
  function el(tag, css, html) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; }

  function buy(T) {
    if (owns(T.id)) return toast(T.name + ' is already in your garage');
    var p = PRICE(T); if (!root.ShdSparks || !root.ShdSparks.spend(p, 'race-hq', 'buy ' + T.id)) return toast('Not enough Sparks (' + p + ' needed)');
    var g = garage(); g.owned.push(T.id); save(g); toast('Bought: ' + T.name + ' - it is in your garage'); draw('showroom');
  }
  /* SOUVENIRS (2026-11-29): the lobby souvenir stand sells ONLY real WorldShops catalog items
     (type 'race-souvenirs', assembled by id from the existing storefront/gallery pools — same
     closed-loop Sparks path as every city shop: spend -> ShdInv.add). Prices render from the
     catalog stock rows, never from this file. Race-branded merch has no catalog entry, so the
     panel labels it coming-soon with no buy button and no charge path. If WorldShops failed to
     load, the stand shows an honest offline note and sells nothing. */
  var souvShop = null;
  function souvenirShop() {
    if (souvShop) return souvShop;
    if (!root.WorldShops || !root.WorldShops.create) return null;
    souvShop = root.WorldShops.create({ key: 'race-hq-souvenirs', type: 'race-souvenirs', seed: 'race-hq' });
    return souvShop;
  }
  function buySouvenir(id) {
    var s = souvenirShop(); if (!s) return toast('Souvenir stand offline');
    var r = s.buy(id); toast(r.msg); draw('souvenirs');
  }
  function race(cid) { close(); if (root.WorldRaceSelect) root.WorldRaceSelect.open({ cid: cid }); else if (root.__raceStart) root.__raceStart(cid, {}); }
  function close() { if (panel) panel.style.display = 'none'; }
  function draw(view) {
    if (!panel) { panel = el('div', 'position:fixed;right:18px;top:80px;width:330px;max-height:72vh;overflow:auto;z-index:9300;background:rgba(5,8,14,.94);border:1px solid #27e0ff;box-shadow:0 0 24px rgba(255,63,164,.25);border-radius:12px;color:#eaf6ff;font:600 13px Rajdhani,"Segoe UI",sans-serif;padding:14px 16px;display:none');
      document.body.appendChild(panel);
      panel.addEventListener('click', function (e) { var t = e.target.closest('[data-a]'); if (!t) return; var a = t.getAttribute('data-a');
        if (a === 'short') race('dragon-gate'); else if (a === 'full') race('grand-course'); else if (a === 'show') draw('showroom'); else if (a === 'souv') draw('souvenirs'); else if (a === 'home') draw('home'); else if (a === 'x') close();
        else if (a === 'buy') { var T = (root.WorldHoverCars.TYPES || []).filter(function (q) { return q.id === t.getAttribute('data-id'); })[0]; if (T) buy(T); }
        else if (a === 'sbuy') buySouvenir(t.getAttribute('data-id')); }); }
    var head = '<div style="font:900 12px Orbitron,sans-serif;letter-spacing:.28em;color:#27e0ff">SHADDAI RACE HQ</div><div style="color:#ff3fa4;font-size:12px;margin:2px 0 10px">Balance: ' + sparks() + ' Sparks</div>';
    var btn = function (a, label, sub, dis) { return '<div data-a="' + a + '" style="cursor:' + (dis ? 'default' : 'pointer') + ';opacity:' + (dis ? 0.45 : 1) + ';padding:10px 12px;margin:6px 0;border-radius:9px;border:1px solid ' + (dis ? '#445' : '#27e0ff') + ';background:rgba(39,224,255,.06)"><b>' + label + '</b><div style="opacity:.7;font-size:12px">' + sub + '</div></div>'; };
    if (view === 'souvenirs') {
      var s = souvenirShop(), stock = s ? s.stock() : [], ownedMap = {};
      if (s) s.owned().forEach(function (o) { ownedMap[o.id] = o.count; });
      panel.innerHTML = head + '<div style="font-weight:800;margin-bottom:6px">SOUVENIRS</div>' +
        (s ? stock.map(function (x) { var out = x.qty <= 0, own = ownedMap[x.id] || 0;
          return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06)"><span>' + x.name + '<small style="opacity:.55"> ' + x.kind + (own ? ' · owned ×' + own : '') + '</small><div style="opacity:.7;font-size:12px">' + x.desc + (out ? ' · sold out until tomorrow' : ' · ' + x.qty + ' left today') + '</div></span>' +
            (out ? '<span style="color:#8aa3b5">SOLD OUT</span>' : '<button data-a="sbuy" data-id="' + x.id + '" style="background:' + (sparks() >= x.price ? '#ff3fa4' : '#444') + ';color:#fff;border:0;padding:4px 9px;border-radius:5px;cursor:pointer">' + x.price + '</button>') + '</div>'; }).join('')
          : '<div style="opacity:.75;padding:6px 0">Souvenir stand offline — nothing for sale right now.</div>') +
        '<div style="opacity:.55;font-size:12px;padding:8px 0 2px">Race-branded souvenirs (circuit tees, caps) — coming soon.</div>' +
        btn('home', 'Back', 'Race desk') + '<div style="opacity:.55;font-size:11px">E to close</div>';
    } else if (view === 'showroom') {
      var list = (root.WorldHoverCars && root.WorldHoverCars.TYPES || []).filter(function (T) { return !T.water || T.id === 'pod'; });
      panel.innerHTML = head + '<div style="font-weight:800;margin-bottom:6px">SHOWROOM</div>' + list.map(function (T) { var o = owns(T.id), p = PRICE(T);
        return '<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06)"><span>' + T.name + '<small style="opacity:.55"> ' + (T.ship ? 'race ship' : T.bike ? 'lightcycle' : 'hover car') + '</small></span>' +
          (o ? '<span style="color:#00ff9c">OWNED</span>' : '<button data-a="buy" data-id="' + T.id + '" style="background:' + (sparks() >= p ? '#ff3fa4' : '#444') + ';color:#fff;border:0;padding:4px 9px;border-radius:5px;cursor:pointer">' + p + '</button>') + '</div>'; }).join('') +
        btn('home', 'Back', 'Race desk') + '<div style="opacity:.55;font-size:11px">E to close</div>';
    } else {
      panel.innerHTML = head + btn('short', '1 · Short race', 'Dragon Gate - 3 laps on the ground track next door') + btn('full', '2 · Full course', 'Skyline Circuit - out of the HQ, up onto the sky ring round the city, back down here (11.5 km)') +
        btn('show', '3 · Showroom', 'Buy a race ship, hover car or lightcycle (' + garage().owned.length + ' owned)') + btn('up', '4 · Upgrades', 'Engines, hulls and paint - coming soon', true) +
        btn('souv', '5 · Souvenirs', 'Lobby souvenir stand — apparel, prints and keepsakes for Sparks') + '<div style="opacity:.55;font-size:11px">E to close</div>';
    }
    panel.style.display = 'block';
  }
  function nearInside() { var p = H.getPlayer && H.getPlayer(); return p && center && Math.hypot(p.x - center.x, p.z - center.z) < inner; }

  /* Lineup board lines from REAL circuit data (WorldRace.CIRCUITS) — names/laps/length/gates only, nothing invented. */
  function lineupLines() {
    var C = (root.WorldRace && root.WorldRace.CIRCUITS) || {}, out = ['RACE LINEUP'];
    ['dragon-gate', 'grand-course'].forEach(function (id) { var c = C[id]; if (c) out.push(c.name + ' · ' + c.laps + (c.laps === 1 ? ' lap' : ' laps') + ' · ' + (c.lengthM / 1000).toFixed(1) + ' km' + (c.gates ? ' · ' + c.gates.length + ' gates' : '')); });
    out.push('E · RACE DESK TO ENTER');
    return out;
  }
  /* Board layout (pure, testable): every line fits the 1024x512 canvas — a live board carries up to
     10 lines (header + LIVE + 8 standings from jumboLines), which the old fixed 56px pitch clipped. */
  function boardLayout(lines) {
    var n = Math.max(1, (lines || []).length);
    var rowH = Math.min(72, Math.floor(460 / n));   // mobile readability 2026-11-30: fuller canvas use, larger body type on a full live board
    var head = Math.min(56, Math.max(28, rowH - 6));
    var body = Math.min(44, Math.max(24, rowH - 12));
    var y0 = Math.round((512 - rowH * (n - 1)) / 2);
    return { rowH: rowH, headPx: head, bodyPx: body, y0: y0, lastY: y0 + rowH * (n - 1) };
  }
  function boardTexture(THREE, lines, accent) {
    try {
      if (typeof document === 'undefined' || !document.createElement) return null;
      var cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
      var cx = cv.getContext && cv.getContext('2d'); if (!cx || typeof cx.fillText !== 'function') return null;
      cx.fillStyle = '#06121e'; cx.fillRect(0, 0, 1024, 512);
      cx.strokeStyle = accent || '#2ee6a8'; cx.lineWidth = 6; cx.strokeRect(10, 10, 1004, 492);
      // finish loop 2026-11-30: venue readability — top accent bar, corner ticks and alternating
      // standings row bands so P-rows stay separable from the seats. Layout math unchanged.
      cx.fillStyle = accent || '#2ee6a8'; cx.fillRect(10, 10, 1004, 6);
      cx.lineWidth = 5; [[10, 10, 1, 1], [1014, 10, -1, 1], [10, 502, 1, -1], [1014, 502, -1, -1]].forEach(function (c) { cx.beginPath(); cx.moveTo(c[0] + c[2] * 30, c[1]); cx.lineTo(c[0], c[1]); cx.lineTo(c[0], c[1] + c[3] * 30); cx.stroke(); });
      cx.textAlign = 'center'; cx.textBaseline = 'middle';
      var L = boardLayout(lines);
      lines.forEach(function (ln, i) {
        var px = i === 0 ? L.headPx : L.bodyPx;
        cx.font = '800 ' + px + 'px system-ui, sans-serif';
        if (typeof cx.measureText === 'function') { var mw = cx.measureText(ln), w = mw && mw.width; if (w > 940) { px = Math.max(20, Math.floor(px * 940 / w)); cx.font = '800 ' + px + 'px system-ui, sans-serif'; } }
        if (i >= 2 && i % 2 === 0) { cx.fillStyle = 'rgba(255,255,255,0.09)'; cx.fillRect(40, L.y0 + i * L.rowH - L.rowH / 2, 944, L.rowH); }
        cx.fillStyle = i === 0 ? '#ffd25a' : (i === 1 ? '#7de8ff' : '#eaf6ff');
        cx.fillText(ln, 512, L.y0 + i * L.rowH);
      });
      cx.fillStyle = accent || '#2ee6a8'; cx.fillRect(212, L.y0 + Math.floor(L.rowH / 2) + 4, 600, 3);
      var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; return tex;
    } catch (e) { return null; }
  }
  /* Furnished interior (2026-11-29): entry threshold + reception desk on the door axis (+Z local),
     bench seating facing a live race screen (-Z wall, same real-state board as the jumbotron),
     lineup board from circuit data, lamps/planters. Seats register with WorldSit in world space.
     The door path and lobby spawn stay clear; showroom turntables are untouched. */
  function furnish(THREE, grp, U, ctr) {
    var g = new THREE.Group(); g.name = 'race-hq-interior'; grp.add(g);
    var gold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.75, roughness: 0.3, emissive: 0x3a2a00, emissiveIntensity: 0.3 });
    var ivory = new THREE.MeshStandardMaterial({ color: 0xe9ddc4, roughness: 0.5, metalness: 0.12 });
    var emerald = new THREE.MeshStandardMaterial({ color: 0x1f7a5c, roughness: 0.5, metalness: 0.12, emissive: 0x06231a, emissiveIntensity: 0.3 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x14202c, metalness: 0.4, roughness: 0.4 });
    function box(name, w, h, d, x, y, z, mat, ry) { var m = new THREE.Mesh(new THREE.BoxGeometry(w * U, h * U, d * U), mat); m.name = name; m.position.set(x * U, y * U, z * U); m.rotation.y = ry || 0; g.add(m); return m; }
    function signTexture(lines, accent) {
      try {
        if (typeof document === 'undefined' || !document.createElement) return null;
        var cv = document.createElement('canvas'); cv.width = 1024; cv.height = 288;
        var cx = cv.getContext && cv.getContext('2d'); if (!cx || typeof cx.fillText !== 'function') return null;
        cx.fillStyle = '#06121e'; cx.fillRect(0, 0, 1024, 288);
        cx.strokeStyle = accent || '#ffd25a'; cx.lineWidth = 6; cx.strokeRect(10, 10, 1004, 268);
        cx.fillStyle = accent || '#ffd25a'; cx.fillRect(10, 10, 1004, 6);   // finish loop 2026-11-30: top accent bar matches the race boards
        cx.textAlign = 'center'; cx.textBaseline = 'middle';
        var n = Math.max(1, lines.length), rowH = Math.min(96, Math.floor(220 / n)), y0 = Math.round((288 - rowH * (n - 1)) / 2);
        lines.forEach(function (ln, i) {
          var px = i === 0 ? Math.min(72, rowH - 14) : Math.min(52, rowH - 24);
          cx.font = '800 ' + px + 'px system-ui, sans-serif';
          if (typeof cx.measureText === 'function') { var mw = cx.measureText(ln), w = mw && mw.width; if (w > 940) { px = Math.max(18, Math.floor(px * 940 / w)); cx.font = '800 ' + px + 'px system-ui, sans-serif'; } }
          cx.fillStyle = i === 0 ? '#ffd25a' : '#7de8ff'; cx.fillText(ln, 512, y0 + i * rowH);
          if (i === 0 && n > 1) { cx.fillStyle = accent || '#ffd25a'; cx.fillRect(362, y0 + Math.floor(rowH / 2) + 4, 300, 3); }
        });
        var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; return tex;
      } catch (e) { return null; }
    }
    function sign(name, lines, w, h, x, y, z, ry, accent) {
      var tex = signTexture(lines, accent || '#ffd25a');
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w * U, h * U), new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : 0x0d2b3a, map: tex, toneMapped: false }));
      m.name = name; m.position.set(x * U, y * U, z * U); m.rotation.y = ry || 0; g.add(m); return m;
    }
    /* Entry sequence (lane 03): mat → signed threshold → desk with its own sign → guided side aisles
       around the desk → seating/screen ahead, exit/track wayfinding on the way back out. */
    box('race-hq-entry-mat', 7, 0.12, 3.4, 0, 0.06, 19, emerald);
    box('race-hq-entry-post', 0.35, 3.2, 0.35, -3.6, 1.6, 20.4, gold); box('race-hq-entry-post', 0.35, 3.2, 0.35, 3.6, 1.6, 20.4, gold);
    box('race-hq-entry-lintel', 7.6, 0.4, 0.4, 0, 3.4, 20.4, gold);
    sign('race-hq-entry-sign', ['RACE HQ LOBBY', 'E · RACE DESK'], 6.4, 1.8, 0, 4.5, 20.4, 0);
    box('race-hq-desk', 7, 1.15, 1.7, 0, 0.58, 13.5, ivory); box('race-hq-desk-trim', 7.2, 0.16, 1.9, 0, 1.2, 13.5, gold);
    sign('race-hq-desk-sign', ['RACE DESK', 'PRESS E'], 4.2, 1.15, 0, 0.62, 14.42, 0, '#2ee6a8');
    box('race-hq-flow-guide', 0.5, 0.06, 9, -4.6, 0.03, 11.5, gold); box('race-hq-flow-guide', 0.5, 0.06, 9, 4.6, 0.03, 11.5, gold);
    box('race-hq-flow-guide', 0.5, 0.06, 14, -4.6, 0.03, 0, emerald); box('race-hq-flow-guide', 0.5, 0.06, 14, 4.6, 0.03, 0, emerald);
    sign('race-hq-wayfinding-screen', ['RACE SCREEN', 'SEATING AHEAD'], 6.4, 1.8, 0, 3.6, 8.5, 0, '#2ee6a8');
    box('race-hq-sign-rod', 0.08, 2.6, 0.08, -2.6, 5.8, 8.5, gold); box('race-hq-sign-rod', 0.08, 2.6, 0.08, 2.6, 5.8, 8.5, gold);
    sign('race-hq-wayfinding-exit', ['EXIT', 'GRANDSTAND · BOOTH'], 6.4, 1.8, 0, 3.6, 16.8, Math.PI, '#ffd25a');
    box('race-hq-sign-rod', 0.08, 2.6, 0.08, -2.6, 5.8, 16.8, gold); box('race-hq-sign-rod', 0.08, 2.6, 0.08, 2.6, 5.8, 16.8, gold);
    box('race-hq-rug', 16, 0.08, 13, 0, 0.04, -7, dark);
    var seats = [];
    [[-5.5, 0], [-10.5, 0.35]].forEach(function (cfg, row) {
      var rz = cfg[0], rise = cfg[1];
      if (rise) box('race-hq-bench-riser', 14, rise, 2.2, 0, rise / 2, rz, dark);
      [-3.55, 3.55].forEach(function (cx) { box('race-hq-bench', 5.9, 0.35, 1.1, cx, 0.45 + rise, rz, ivory); box('race-hq-bench-back', 5.9, 1.0, 0.22, cx, 0.95 + rise, rz + 0.55, emerald); });
      box('race-hq-bench-aisle-trim', 0.3, 0.06, 1.4, 0, 0.08 + rise, rz, gold);
      for (var i = 0; i < 6; i++) {
        var lx = i < 3 ? -5.5 + i * 2.0 : 1.5 + (i - 3) * 2.0, lz = rz;
        box('race-hq-seat-cushion', 1.7, 0.14, 0.95, lx, 0.7 + rise, rz, emerald);
        var wx = ctr.x + (lx * Math.cos(YAW) + lz * Math.sin(YAW)) * U, wz = ctr.z + (-lx * Math.sin(YAW) + lz * Math.cos(YAW)) * U;
        seats.push({ id: 'race-hq-bench-r' + row + '-' + i, x: wx, y: ctr.y + (0.78 + rise) * U, z: wz, yaw: YAW + Math.PI });
      }
    });
    box('race-hq-standing-rail', 12, 0.14, 0.14, 0, 1.05, -13.2, gold); box('race-hq-standing-rail-post', 0.14, 1.05, 0.14, -5.8, 0.52, -13.2, gold); box('race-hq-standing-rail-post', 0.14, 1.05, 0.14, 5.8, 0.52, -13.2, gold);
    if (root.WorldSit && root.WorldSit.register) seats.forEach(function (s) { root.WorldSit.register(s); });
    var screenTex = boardTexture(THREE, ['SHADDAI RACEWAY', 'STANDBY'], '#2ee6a8');
    var screen = new THREE.Mesh(new THREE.PlaneGeometry(19 * U, 6.5 * U), new THREE.MeshBasicMaterial({ color: screenTex ? 0xffffff : 0x0d2b3a, map: screenTex, toneMapped: false }));
    screen.name = 'race-hq-screen'; screen.position.set(0, 5.2 * U, -17.5 * U); g.add(screen);
    box('race-hq-screen-frame', 19.6, 7.1, 0.3, 0, 5.2, -17.8, gold);
    var lineupTex = boardTexture(THREE, lineupLines(), '#ffd25a');
    var lineup = new THREE.Mesh(new THREE.PlaneGeometry(12.5 * U, 6.2 * U), new THREE.MeshBasicMaterial({ color: lineupTex ? 0xffffff : 0x0d2b3a, map: lineupTex, toneMapped: false }));
    lineup.name = 'race-hq-lineup-board'; lineup.position.set(-15 * U, 4.4 * U, 6 * U); lineup.rotation.y = Math.PI / 2 - 0.3; g.add(lineup);
    box('race-hq-lineup-frame', 0.3, 6.8, 13.1, -15.3, 4.4, 6, gold, -0.3);
    /* Finish detail (2026-11-30, frame rework): stacked three-tone slices so the desk and
       benches stop reading as plain boxes — dark plinth (shade), ivory body (side), emerald
       cushion (top), gold piping/end-caps as the finished edge. Same seats/signs/screens;
       the screen glow strip is a motivated emissive attached to its frame, no new lights. */
    /* Door/window pass (2026-11-30): finished signage edges — gold backing frames behind the
       entry and wayfinding signs, lintel end caps and a threshold step at the door. */
    box('race-hq-entry-sign-frame', 6.75, 2.15, 0.12, 0, 4.5, 20.3, gold);
    box('race-hq-wayfinding-frame', 6.75, 2.15, 0.12, 0, 3.6, 8.42, gold);
    box('race-hq-wayfinding-frame', 6.75, 2.15, 0.12, 0, 3.6, 16.88, gold);
    [-3.85, 3.85].forEach(function (lx2) { box('race-hq-lintel-cap', 0.45, 0.62, 0.62, lx2, 3.4, 20.4, gold); });
    box('race-hq-threshold', 7.6, 0.18, 0.9, 0, 0.09, 20.4, dark);
    box('race-hq-desk-kick', 7.1, 0.14, 0.08, 0, 0.09, 14.38, gold);
    [-2.7, 2.7].forEach(function (px) { box('race-hq-desk-panel', 1.7, 0.78, 0.06, px, 0.6, 14.37, dark); box('race-hq-desk-panel-trim', 1.82, 0.06, 0.07, px, 1.02, 14.37, gold); });
    box('race-hq-entry-mat-trim', 0.14, 0.14, 3.4, -3.55, 0.07, 19, gold); box('race-hq-entry-mat-trim', 0.14, 0.14, 3.4, 3.55, 0.07, 19, gold);
    [[-5.5, 0], [-10.5, 0.35]].forEach(function (cfg) {
      var rz2 = cfg[0], rise2 = cfg[1];
      [-3.55, 3.55].forEach(function (cx2) {
        box('race-hq-bench-plinth', 5.5, 0.2, 0.92, cx2, 0.13 + rise2, rz2, dark);
        box('race-hq-bench-piping', 5.9, 0.06, 0.06, cx2, 0.79 + rise2, rz2 - 0.5, gold);
        [-2.98, 2.98].forEach(function (ex) { box('race-hq-bench-endcap', 0.14, 1.5, 1.14, cx2 + ex, 0.78 + rise2, rz2, gold); });
      });
    });
    var glowStrip = new THREE.Mesh(new THREE.BoxGeometry(19 * U, 0.12 * U, 0.05 * U), new THREE.MeshBasicMaterial({ color: 0x2ee6a8, toneMapped: false }));
    glowStrip.name = 'race-hq-screen-glow'; glowStrip.position.set(0, 1.82 * U, -17.58 * U); g.add(glowStrip);
    /* Finish loop R2 building pass (2026-11-30): cleaner HQ architecture in place — rug inlay
       border, screen-frame inner hairline, entry pilaster caps and lineup wall pilasters, so the
       room reads as a finished building interior rather than furniture on a floor. Seats (12),
       signs (4) and screens (2) unchanged; no new lights. */
    box('race-hq-rug-inlay', 16.4, 0.1, 0.18, 0, 0.05, -13.6, gold); box('race-hq-rug-inlay', 16.4, 0.1, 0.18, 0, 0.05, -0.4, gold);
    box('race-hq-rug-inlay', 0.18, 0.1, 13.4, -8.2, 0.05, -7, gold); box('race-hq-rug-inlay', 0.18, 0.1, 13.4, 8.2, 0.05, -7, gold);
    box('race-hq-screen-hairline', 19.2, 0.12, 0.06, 0, 8.62, -17.62, dark); box('race-hq-screen-hairline', 19.2, 0.12, 0.06, 0, 1.78, -17.62, dark);
    [-3.6, 3.6].forEach(function (px3) { box('race-hq-entry-pilaster-cap', 0.55, 0.22, 0.55, px3, 3.28, 20.4, gold); box('race-hq-entry-pilaster-base', 0.55, 0.3, 0.55, px3, 0.15, 20.4, dark); });
    box('race-hq-lineup-pilaster', 0.35, 7.6, 0.35, -15.3, 4.4, -1.2, gold, -0.3); box('race-hq-lineup-pilaster', 0.35, 7.6, 0.35, -15.3, 4.4, 13.2, gold, -0.3);
    [[-17.24, 7.8, -0.26], [-13.36, 7.8, 12.26], [-17.24, 1.0, -0.26], [-13.36, 1.0, 12.26]].forEach(function (cp) { box('race-hq-lineup-corner', 0.55, 0.55, 0.55, cp[0], cp[1], cp[2], gold, -0.3); });
    [[-13, 12], [13, 12], [-13, -13], [13, -13]].forEach(function (p) { box('race-hq-lamp', 0.3, 3.4, 0.3, p[0], 1.7, p[1], gold); box('race-hq-planter', 1.6, 0.8, 1.6, p[0] * 1.12, 0.4, p[1] * 1.12, emerald); });
    function refresh() {
      var st = root.__raceRun && root.__raceRun.state ? root.__raceRun.state() : null;
      var board = root.WorldRaceKit && root.WorldRaceKit.jumboLines ? root.WorldRaceKit.jumboLines(st, 'dragon-gate') : { lines: ['SHADDAI RACEWAY', 'STANDBY'] };
      var tex = boardTexture(THREE, board.lines, '#2ee6a8'); if (tex) { screen.material.map = tex; screen.material.color.setHex(0xffffff); screen.material.needsUpdate = true; }
      return board;
    }
    refresh(); if (typeof document !== 'undefined' && typeof setInterval !== 'undefined') setInterval(refresh, 900);
    return { group: g, seats: seats, screens: 2, signs: 4, desk: 1, aisle: true, enterable: true, refresh: refresh };
  }

  /* Souvenir stand (2026-11-29): counter + shelves + sign on the lobby's east wall, mirroring the
     lineup board. The coloured blocks are shelf dressing only — what is actually for sale (and its
     price) comes from WorldShops stock in the desk panel, never from these meshes. */
  function souvenirStand(THREE, grp, U) {
    var g = new THREE.Group(); g.name = 'race-hq-souvenir-stand'; grp.add(g);
    var gold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.75, roughness: 0.3, emissive: 0x3a2a00, emissiveIntensity: 0.3 });
    var ivory = new THREE.MeshStandardMaterial({ color: 0xe9ddc4, roughness: 0.5, metalness: 0.12 });
    var emerald = new THREE.MeshStandardMaterial({ color: 0x1f7a5c, roughness: 0.5, metalness: 0.12, emissive: 0x06231a, emissiveIntensity: 0.3 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x14202c, metalness: 0.4, roughness: 0.4 });
    function box(name, w, h, d, x, y, z, mat) { var m = new THREE.Mesh(new THREE.BoxGeometry(w * U, h * U, d * U), mat); m.name = name; m.position.set(x * U, y * U, z * U); g.add(m); return m; }
    box('race-hq-souvenir-counter', 1.6, 1.1, 9, 15.2, 0.55, 2, ivory);
    box('race-hq-souvenir-counter-trim', 1.8, 0.14, 9.2, 15.2, 1.15, 2, gold);
    box('race-hq-souvenir-back', 0.4, 5.6, 9, 17.6, 2.8, 2, dark);
    [1.6, 2.7, 3.8].forEach(function (sy) { box('race-hq-souvenir-shelf', 1.1, 0.12, 8.4, 16.9, sy, 2, gold); });
    var dressMats = [0xff3fa4, 0x2ee6a8, 0xe8c45c, 0x7de8ff, 0xb18cff, 0xff8a5c].map(function (c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.15, emissive: c, emissiveIntensity: 0.12 }); });
    [1.6, 2.7, 3.8].forEach(function (sy, row) {
      for (var i = 0; i < 6; i++) box('race-hq-souvenir-display', 0.55, 0.7, 0.9, 16.9, sy + 0.41, -1.2 + i * 1.3, dressMats[(row * 6 + i) % dressMats.length]);
    });
    box('race-hq-souvenir-post', 0.3, 3.4, 0.3, 14.6, 1.7, -2.2, gold); box('race-hq-souvenir-post', 0.3, 3.4, 0.3, 14.6, 1.7, 6.2, gold);
    box('race-hq-souvenir-canopy', 2.2, 0.16, 9.4, 15.9, 5.9, 2, emerald);
    var signTex = boardTexture(THREE, ['SOUVENIRS', 'Race HQ lobby'], '#ffd25a');
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(7.5 * U, 1.6 * U), new THREE.MeshBasicMaterial({ color: signTex ? 0xffffff : 0x0d2b3a, map: signTex, toneMapped: false, side: THREE.DoubleSide }));
    sign.name = 'race-hq-souvenir-sign'; sign.position.set(14.55 * U, 5.3 * U, 2 * U); sign.rotation.y = -Math.PI / 2; g.add(sign);
    box('race-hq-souvenir-sign-frame', 0.18, 1.9, 7.9, 14.7, 5.3, 2, gold);
    return { group: g, counter: { x: 15.2, z: 2 }, display: 18, enterable: true };
  }

  function init(h) {
    if (typeof location !== 'undefined' && /[?&]racehq=0\b/.test(location.search)) return null;
    H = h; var THREE = h.THREE, U = h.U || 7 / 1.8, x = POS_M.e * U, z = -POS_M.n * U, y = -Infinity;
    for (var r = 0; r <= FOOT_M; r += FOOT_M / 2) for (var a = 0; a < 8; a++) y = Math.max(y, h.heightAt(x + Math.cos(a * Math.PI / 4) * r * U, z + Math.sin(a * Math.PI / 4) * r * U));   // highest ground under the footprint (the podium skirt covers the rest)
    center = { x: x, y: y, z: z }; inner = 24 * SC * U;
    grp = new THREE.Group(); grp.name = 'race-hq'; grp.position.set(x, y, z); grp.rotation.y = YAW; h.scene.add(grp);
    var interior = furnish(THREE, grp, U, center);
    var souvenirs = souvenirStand(THREE, grp, U);
    var _rhLoader = new h.GLTFLoader();
    // 2026-11-28 compression lane: kit is meshopt-compressed; decode via h.meshopt or a self-loaded decoder.
    if (h.meshopt) _rhLoader.setMeshoptDecoder(h.meshopt);
    else { var _mp = Promise.resolve().then(function () { return import('three/addons/libs/meshopt_decoder.module.js'); }).then(function (m) { return m.MeshoptDecoder; }).catch(function () { return null; }).then(function (d) { if (d && _rhLoader.setMeshoptDecoder) _rhLoader.setMeshoptDecoder(d); }); var _ol = _rhLoader.load.bind(_rhLoader); _rhLoader.load = function (u, ok, pr, er) { _mp.then(function () { _ol(u, ok, pr, er); }); }; }
    _rhLoader.load('/assets/kits/shaddai_race_hq_v01.glb?v=20261128a', function (g) {
      var m = g.scene; m.scale.setScalar(U * SC); grp.add(m); m.updateMatrixWorld(true); beacon = m.getObjectByName('race_hq_beacon');
      for (var k = 0; k < 4; k++) { var hk = m.getObjectByName('hook_plinth_' + k); if (!hk || !root.WorldHoverCars) continue;
        var car = root.WorldHoverCars.buildGroup(THREE, FEATURED[k]), tt = new THREE.Group(); tt.position.copy(hk.position).multiplyScalar(U * SC); tt.add(car); car.scale.setScalar(U * 1.2); grp.add(tt); tables.push(tt); }
    }, undefined, function (e) { if (root.console) console.warn('[race-hq] GLB failed:', e && e.message); });
    document.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyE' || e.repeat) return;
      if (panel && panel.style.display === 'block') { close(); return; }
      if (nearInside()) { draw('home'); e.stopImmediatePropagation(); }
    }, true);
    // FPS: the HQ (shell + showroom ships, ~74 draws) only draws within 1.2 km
    setInterval(function () { var p = H.getPlayer && H.getPlayer(); if (p && grp) grp.visible = Math.hypot(p.x - center.x, p.z - center.z) < 1200 * U; }, 500);
    var last = false; setInterval(function () { var n = !!nearInside(); if (n && !last) toast('Race HQ - press E for the race desk'); if (!n && panel) close(); last = n; }, 600);
    (function spin() { requestAnimationFrame(spin); for (var i = 0; i < tables.length; i++) tables[i].rotation.y += 0.004; if (beacon) beacon.rotation.y += 0.01; })();
    // ORGANIZED FLOW (owner 2026-10-23: "click the mode and go to the track lobby then start from there ... when you're on the track you're
    // in a car, no walking around"): every race entry goes through this lobby; the race select (car pick) opens here; on-foot players on a
    // race deck are walked back to the lobby.
    function goLobby(then) {
      var D = root.__w3dDebug, P = D && D.playerPos; if (!P) return false;
      var near = Math.hypot(P.x - center.x, P.z - center.z) < inner * 1.5;
      if (!near) { P.set(center.x + Math.sin(YAW) * 6 * U, center.y + 0.2, center.z + Math.cos(YAW) * 6 * U); toast('Race HQ lobby: pick your race and your car'); }
      if (then) setTimeout(then, near ? 0 : 900); return true;
    }
    var RS = root.WorldRaceSelect;
    if (RS && RS.open && !RS.__lobbyWrapped) { var open0 = RS.open; RS.__lobbyWrapped = true; RS.openDirect = open0; /* the start elevator opens the car select in place */ RS.open = function (o) { var args = arguments; return goLobby(function () { open0.apply(RS, args); }); }; }
    setInterval(function () {                                                                    // track keeper: no walking on race decks
      if (root.__raceActive || root.__freeRide) return; var D = root.__w3dDebug, P = D && D.playerPos, T = root.__raceTracks; if (!P || !T) return;
      var M = root.__mountRide; if (M && M.isRiding && M.isRiding()) return;
      for (var k in T) { var t = T[k]; if (!t || !t.surfaceAt || (t.group && !t.group.visible)) continue; var y = t.surfaceAt(P.x, P.z);
        /* surfaceAt is null off the deck footprint and the ride-extra ground puts an on-foot player on the deck top, so footprint + vertical proximity already scope this to deck walkers. The old extra `y > center.y + 2U` gate exempted every deck stretch at or below HQ ground + 2 m (the 0.7 m start deck included: 316/393 dragon-gate frames on flat ground), leaving those stretches walkable. */
        if (y != null && Math.abs(P.y - y) < 4 * U) { goLobby(); toast('Race decks are car-only: start a race from the Race HQ desk'); return; } }
    }, 700);
    root.__raceHQ = { pos: center, interior: interior, souvenirs: souvenirs, souvenirShop: souvenirShop, owned: function () { return garage().owned.slice(); }, goLobby: goLobby, desk: function () { goLobby(function () { draw('home'); }); } };
    return root.__raceHQ;
  }
  root.WorldRaceHQ = { init: init, PRICE: PRICE, POS_M: POS_M, _owns: owns, _lineupLines: lineupLines, _boardLayout: boardLayout, _furnish: furnish, _souvenirStand: souvenirStand, _souvenirShop: souvenirShop };
})(typeof window !== 'undefined' ? window : globalThis);
