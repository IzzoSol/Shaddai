/* world-reef-interiors.js — reef home interior furnishing (2026-11-28).
 * The reef home-M and dome interiors shipped as bare shells (floor disc + centrepiece only).
 * This module furnishes them with the existing K12 furniture kit (world-furniture.js, the same
 * library the agent rooms use): sleep, seating, storage, hydro/terminal work points, planters
 * and emissive ceiling fixtures, instanced per reef pivot. Exteriors, doors, decks, deed lots
 * and prices are untouched. Placements are door-frame metres (z+ toward the hub-side door);
 * the door corridor and the rest-point centre stay clear. Solid pieces register OBB colliders
 * in WORLD_LAYOUT.realmColliders (interiors-v3 format). Off switches: ?reeffurnish=0, ?furniture=0.
 * API: WorldReefInteriors.dressHome({THREE,parent,centre,y,a,type,hub,yaw,stationId,setIndex,homeId,U,loadFurniture})
 *
 * FURNISHED GATING (2026-11-28): a home is dressed ONLY when its deed is furnished
 * (backend/home-deed-routes.js: deed.furnished). Unfurnished or unowned homes stay bare
 * shells — instances scale to 0, no furniture colliders, no seats. WorldHomeDeeds calls
 * syncFurnished(deeds) on every refresh, so a furnish purchase dresses the home live.
 * WALLS (2026-11-28): registerWalls() rings home-M/dome shells and boxes the shop with
 * OBB colliders (door gap left open on the hub side), radii from the measured GLB bounds
 * (reef-home-M r=11.0 h=6.4, reef-dome r=11.8 h=3.17, reef-shop 3.2 x 4.15 h=3.85).
 * SEATS (2026-11-28, completed 2026-12-05): sofa (2), bench (2), chair/stool/bed-pod (1)
 * register WorldSit seats while furnished, matching the player-placed reef seat seam.
 * Loop 2 interior finish: gallery frames join the furnished home/dome plans, and the shell
 * decor gains wall panel seams, ceiling beams, sconces and an entry-mat border (visual
 * only, same two instanced decor draws per parent).
 */
(function (root) {
  'use strict';

  var TYPES = {
    home: { radius: 8, floorTop: 0.3, centreClear: 2.6 },
    dome: { radius: 12, floorTop: 0.75, centreClear: 6.0 },
    shop: { radius: 6, floorTop: 0.15, centreClear: 0 }   // reef-int-shop round room; built-in counter/back shelf stay clear in issues('shop')
  };
  // fallback footprints/heights (m), mirroring world-interiors-v3 FALLBACK; live furniture meta wins at build
  var DIMS = {
    'bed-pod': [2.2, 1.3, 1.2], sofa: [2.2, 0.9, 0.8], wardrobe: [1.2, 0.6, 2.0], stash: [1.0, 0.6, 0.7],
    shelf: [2.0, 0.5, 1.6], 'holo-shelf': [1.6, 0.6, 1.5], 'hydro-station': [1.6, 0.7, 1.2],
    terminal: [0.8, 0.6, 1.2], desk: [1.6, 1.6, 0.9], planter: [0.8, 0.8, 0.9], counter: [3.0, 0.8, 1.05],
    rug: [3.0, 2.0, 0.02], 'ceiling-light': [0.5, 0.5, 0.08],
    // player-placed kinds (world-furniture-placement catalog, 2026-11-30 reef seam)
    bench: [1.6, 0.5, 0.45], stool: [0.45, 0.45, 0.5], chair: [0.55, 0.55, 0.9], 'gallery-frame': [1.2, 0.08, 0.9]
  };
  var NON_SOLID = { rug: 1, 'ceiling-light': 1, 'gallery-frame': 1 };
  // seat offsets (m along the piece's right axis), mirroring world-sit.js SEATS and the
  // player-placed reef seam below (bench seats sit at the reef 1.6 m bench quarter points)
  var SEAT_OFFSETS = { sofa: [-0.55, 0.55], bench: [-0.4, 0.4], chair: [0], stool: [0], 'bed-pod': [0] };
  // wall shells: measured GLB bounds (node-transform aware, 2026-11-28)
  var WALLS = {
    home: { R: 10.7, h: 6.4 },
    dome: { R: 11.5, h: 3.17 },
    shop: { hx: 1.6, front: 1.25, back: 2.9, h: 3.85 }   // door-frame: front/back swap when doorDir=-1
  };

  function P(kind, x, z, ry, y) { return { kind: kind, x: x, z: z, ry: ry || 0, y: (y == null ? null : y) }; }

  var PLANS = {
    home: [
      P('bed-pod', -4.2, -4.8, 0),
      P('shelf', -2.8, -5.8, 0),
      P('wardrobe', 4.8, -4.6, 0),
      P('holo-shelf', -5.8, -1.8, Math.PI / 2),
      P('stash', 6.0, -2.8, -Math.PI / 2),
      P('hydro-station', 5.6, 0.8, -Math.PI / 2),
      P('sofa', -4.9, 2.2, Math.PI / 2),
      P('rug', -2.7, 1.4, Math.PI / 2),
      P('terminal', 3.4, 4.6, Math.PI),
      P('chair', 3.4, 3.3, 0),   // reef detail pass: seat at the terminal, facing it (+z)
      P('stool', 3.9, 0.8, 0),   // seat at the hydro station
      P('bench', -4.2, -2.9, 0),   // bedside bench
      P('planter', -2.2, 5.6, 0),
      P('planter', 2.2, 5.6, 0),
      P('gallery-frame', -4.0, -6.2, 0, 1.7),
      P('gallery-frame', -6.9, 2.2, Math.PI / 2, 1.7),
      P('ceiling-light', 0, -1.5, 0, 4.0),
      P('ceiling-light', 0, 2.5, 0, 4.0)
    ],
    dome: [
      P('bed-pod', -6.6, -6.6, Math.PI / 4),
      P('shelf', -3.6, -8.6, 0),
      P('desk', 3.4, -8.4, 0),
      P('wardrobe', 7.2, -6.2, -Math.PI / 4),
      P('holo-shelf', -9.0, -2.6, Math.PI / 2),
      P('stash', 9.2, -3.4, -Math.PI / 2),
      P('hydro-station', 8.8, 1.8, -Math.PI / 2),
      P('sofa', -8.2, 3.8, Math.PI / 2),
      P('rug', -6.6, 3.8, Math.PI / 2),
      P('terminal', 4.6, 7.8, Math.PI),
      P('chair', 3.4, -7.1, Math.PI),   // reef detail pass: seat at the desk, facing it (-z)
      P('bench', -8.2, 1.2, Math.PI / 2),   // lounge bench beside the sofa
      P('stool', 7.5, 1.8, 0),   // seat at the hydro station
      P('planter', -3.0, 9.0, 0),
      P('planter', 3.0, 9.0, 0),
      P('gallery-frame', -5.8, -9.6, 0, 1.9),
      P('gallery-frame', 8.8, 5.2, -Math.PI / 2, 1.9),
      P('ceiling-light', 0, -3.0, 0, 7.4),
      P('ceiling-light', 0, 3.0, 0, 7.4)
    ],
    shop: [
      P('shelf', -3.8, -2.8, Math.PI / 4),
      P('stash', 3.9, -2.6, -Math.PI / 4),
      P('holo-shelf', -4.2, 0.8, Math.PI / 2),
      P('terminal', 4.2, 0.8, -Math.PI / 2),
      P('stool', -3.4, 1.8, 0),   // reef detail pass: customer stool
      P('planter', -3.4, 3.4, 0),
      P('planter', 3.4, 3.4, 0),
      P('ceiling-light', 0, -1.5, 0, 3.6),
      P('ceiling-light', 0, 1.5, 0, 3.6)
    ]
  };

  function plan(type) {
    var t = TYPES[type]; if (!t) return [];
    return PLANS[type].map(function (p) {
      return { kind: p.kind, x: p.x, z: p.z, ry: p.ry, y: (p.y == null ? t.floorTop : p.y) };
    });
  }

  // shell dressing (2026-11-28 detail pass): door threshold + door posts, floor inlay ring and a
  // wall glow ring, in door-frame metres. Visual only — no colliders, shown whether furnished or
  // not (it dresses the shell/landing, not the furniture). mat: 'teal' emissive / 'gold' trim.
  function decorPlan(type) {
    var t = TYPES[type]; if (!t || type === 'shop') return [];   // shop shell carries its own dressing; the furniture plan is the interior
    var out = [], R = t.radius, ft = t.floorTop;
    out.push({ x: 0, z: R - 0.9, ry: 0, y: ft + 0.03, sx: 2.8, sy: 0.06, sz: 0.7, mat: 'gold' });   // door threshold
    [-1.55, 1.55].forEach(function (px) { out.push({ x: px, z: R - 0.9, ry: 0, y: ft + 0.05, sx: 0.14, sy: 2.05, sz: 0.14, mat: 'teal' }); });   // door posts, floor-seated
    for (var i = 0; i < 16; i++) {
      var th = i / 16 * Math.PI * 2, seg = 2 * Math.PI * (R - 1.3) / 16 * 0.82;
      out.push({ x: Math.sin(th) * (R - 1.3), z: Math.cos(th) * (R - 1.3), ry: th, y: ft + 0.03, sx: seg, sy: 0.05, sz: 0.22, mat: 'gold' });   // floor inlay ring
      out.push({ x: Math.sin(th) * (R - 0.35), z: Math.cos(th) * (R - 0.35), ry: th, y: ft + 2.3, sx: seg, sy: 0.09, sz: 0.09, mat: 'teal' });   // wall glow ring
    }
    // round 2 (2026-11-28): wall trim run, ceiling ring, entry runner + door header — visual only
    for (var j = 0; j < 16; j++) {
      var th2 = j / 16 * Math.PI * 2, seg2 = 2 * Math.PI * (R - 0.35) / 16 * 0.82, seg3 = 2 * Math.PI * (R * 0.55) / 16 * 0.82;
      out.push({ x: Math.sin(th2) * (R - 0.35), z: Math.cos(th2) * (R - 0.35), ry: th2, y: ft + 1.1, sx: seg2, sy: 0.07, sz: 0.07, mat: 'gold' });   // wall trim run
      out.push({ x: Math.sin(th2) * (R * 0.55), z: Math.cos(th2) * (R * 0.55), ry: th2, y: ft + 3.4, sx: seg3, sy: 0.08, sz: 0.08, mat: 'teal' });   // ceiling ring
    }
    out.push({ x: 0, z: R - 2.6, ry: 0, y: ft + 0.03, sx: 1.6, sy: 0.05, sz: 2.6, mat: 'gold' });   // entry runner
    out.push({ x: 0, z: R - 0.9, ry: 0, y: ft + 2.1, sx: 3.4, sy: 0.16, sz: 0.16, mat: 'gold' });   // door header
    // round 3 (2026-11-30 reef-homes polish): porthole glow frames, baseboard ring, centre floor ring —
    // visual only, same shell-dressing contract; exteriors untouched.
    for (var k = 0; k < 16; k++) {
      var th3 = k / 16 * Math.PI * 2, seg4 = 2 * Math.PI * (R - 0.35) / 16 * 0.82;
      out.push({ x: Math.sin(th3) * (R - 0.35), z: Math.cos(th3) * (R - 0.35), ry: th3, y: ft + 0.22, sx: seg4, sy: 0.14, sz: 0.06, mat: 'gold' });   // baseboard ring
    }
    [0.6, 1.7, 2.8, 3.9, 5.0].forEach(function (th4) {   // portholes clear of the door arc (door faces +z, th=0)
      // E13 depth, rework r2: octagonal housing proud of the wall rings — 8-bar frame at
      // R-0.56, stepped 8-bar reveal at R-0.48, glow recessed at R-0.42, 8 proud bolts.
      // Axis-aligned bars only (decor yaw is Y-only): cut corners read octagonal.
      var tx4 = Math.cos(th4), tz4 = -Math.sin(th4), cy4 = ft + 2.325;
      [[0, 0.41, 0.54, 0.14], [0, -0.41, 0.54, 0.14], [-0.41, 0, 0.14, 0.54], [0.41, 0, 0.14, 0.54],
       [-0.36, 0.36, 0.2, 0.2], [0.36, 0.36, 0.2, 0.2], [-0.36, -0.36, 0.2, 0.2], [0.36, -0.36, 0.2, 0.2]].forEach(function (bar4) {
        out.push({ x: Math.sin(th4) * (R - 0.56) + tx4 * bar4[0], z: Math.cos(th4) * (R - 0.56) + tz4 * bar4[0], ry: th4, y: cy4 + bar4[1] - bar4[3] / 2, sx: bar4[2], sy: bar4[3], sz: 0.1, mat: 'gold' });   // porthole frame (octagonal)
      });
      [[0, 0.34, 0.46, 0.1], [0, -0.34, 0.46, 0.1], [-0.34, 0, 0.1, 0.46], [0.34, 0, 0.1, 0.46],
       [-0.3, 0.3, 0.16, 0.16], [0.3, 0.3, 0.16, 0.16], [-0.3, -0.3, 0.16, 0.16], [0.3, -0.3, 0.16, 0.16]].forEach(function (bar5) {
        out.push({ x: Math.sin(th4) * (R - 0.48) + tx4 * bar5[0], z: Math.cos(th4) * (R - 0.48) + tz4 * bar5[0], ry: th4, y: cy4 + bar5[1] - bar5[3] / 2, sx: bar5[2], sy: bar5[3], sz: 0.08, mat: 'gold' });   // porthole reveal ring (stepped)
      });
      out.push({ x: Math.sin(th4) * (R - 0.42), z: Math.cos(th4) * (R - 0.42), ry: th4, y: cy4 - 0.31, sx: 0.62, sy: 0.62, sz: 0.04, mat: 'teal' });   // porthole glow (recessed)
      [[0, 0.41], [0, -0.41], [-0.41, 0], [0.41, 0], [-0.36, 0.36], [0.36, 0.36], [-0.36, -0.36], [0.36, -0.36]].forEach(function (bp4) {
        out.push({ x: Math.sin(th4) * (R - 0.68) + tx4 * bp4[0], z: Math.cos(th4) * (R - 0.68) + tz4 * bp4[0], ry: th4, y: cy4 + bp4[1] - 0.075, sx: 0.15, sy: 0.15, sz: 0.1, mat: 'gold' });   // porthole bolt dots (proud, 8)
      });
    });
    for (var m = 0; m < 8; m++) {   // centre floor ring: sacred-geometry inlay, 8 spokes
      var th5 = m / 8 * Math.PI * 2;
      out.push({ x: Math.sin(th5) * 0.85, z: Math.cos(th5) * 0.85, ry: th5, y: ft + 0.04, sx: 0.09, sy: 0.04, sz: 0.8, mat: 'teal' });
    }
    // Loop 2 interior finish: wall panel seams, ceiling beams, sconces and entry-mat border —
    // visual only, no colliders, door gap kept clear; same two instanced decor draws.
    for (var k5 = 0; k5 < 24; k5++) {
      var th6 = k5 / 24 * Math.PI * 2;
      if (th6 < 0.35 || th6 > Math.PI * 2 - 0.35) continue;   // door gap stays clear
      out.push({ x: Math.sin(th6) * (R - 0.3), z: Math.cos(th6) * (R - 0.3), ry: th6, y: ft + 0.18, sx: 0.07, sy: 2.0, sz: 0.07, mat: k5 % 2 ? 'gold' : 'teal' });   // wall panel seam
    }
    [-2, 0, 2].forEach(function (bo) { out.push({ x: 0, z: bo * R / 8, ry: 0, y: ft + 3.35, sx: 2 * R * 0.55, sy: 0.08, sz: 0.12, mat: 'gold' }); });   // ceiling beams
    for (var k6 = 1; k6 < 6; k6++) {
      var th7 = k6 * Math.PI / 3;
      out.push({ x: Math.sin(th7) * (R - 0.45), z: Math.cos(th7) * (R - 0.45), ry: th7, y: ft + 1.85, sx: 0.28, sy: 0.12, sz: 0.1, mat: 'teal' });   // wall sconce
    }
    [-0.84, 0.84].forEach(function (mx) { out.push({ x: mx, z: R - 2.6, ry: 0, y: ft + 0.04, sx: 0.08, sy: 0.06, sz: 2.6, mat: 'teal' }); });   // entry-mat side borders
    out.push({ x: 0, z: R - 3.94, ry: 0, y: ft + 0.04, sx: 1.76, sy: 0.06, sz: 0.08, mat: 'teal' });   // entry-mat end border
    // Themed-homes density (2026-11-30 brief): built-ins over loose props. The porthole wall is
    // the room anchor; window seats sit under it, a low aquarium divider frames the lounge side,
    // pipe/rivet runs carry the submarine ceiling, and niches hold the warm accent. Palette stays
    // disciplined: teal water-light dominant, gold warm accent. Same two instanced decor draws.
    [1.7, 3.9].forEach(function (th8) {   // built-in window seats under the viewing portholes
      var sx8 = Math.sin(th8) * (R - 0.85), sz8 = Math.cos(th8) * (R - 0.85), tx8 = Math.cos(th8), tz8 = -Math.sin(th8);
      out.push({ x: sx8, z: sz8, ry: th8, y: ft + 0.45, sx: 1.8, sy: 0.12, sz: 0.45, mat: 'gold' });   // seat slab
      [-0.7, 0.7].forEach(function (off8) { out.push({ x: sx8 + tx8 * off8, z: sz8 + tz8 * off8, ry: th8, y: ft + 0.2, sx: 0.12, sy: 0.45, sz: 0.35, mat: 'teal' }); });   // seat brackets
      out.push({ x: sx8, z: sz8, ry: th8, y: ft + 0.54, sx: 1.6, sy: 0.06, sz: 0.36, mat: 'teal' });   // cushion stripe
    });
    var dvx = 2.8, dvz = -0.5, dvr = 0.35, dvc = Math.cos(dvr), dvs = Math.sin(dvr);
    function dv(dx9, dz9, y9, sx9, sy9, sz9, mat9) { out.push({ x: dvx + dx9 * dvc + dz9 * dvs, z: dvz - dx9 * dvs + dz9 * dvc, ry: dvr, y: ft + y9, sx: sx9, sy: sy9, sz: sz9, mat: mat9 }); }
    dv(0, 0, 0.06, 3.2, 0.12, 0.18, 'gold');   // aquarium divider base
    [-1.55, 1.55].forEach(function (px9) { dv(px9, 0, 0.55, 0.12, 1.0, 0.14, 'gold'); });   // divider posts
    dv(0, 0, 1.06, 3.2, 0.1, 0.14, 'gold');   // divider top rail
    dv(0, 0, 0.58, 3.0, 0.86, 0.04, 'teal');   // divider glass
    [-0.75, 0, 0.75].forEach(function (mx9) { dv(mx9, 0, 0.58, 0.06, 0.86, 0.06, 'gold'); });   // divider mullions
    [-1.2, -0.6, 0, 0.6, 1.2].forEach(function (cx9) { dv(cx9, 0.05, 0.3, 0.14, 0.14, 0.05, 'gold'); });   // coral accent studs
    [-R * 0.35, R * 0.35].forEach(function (px10) {   // ceiling pipe runs with rivet studs
      out.push({ x: px10, z: 0, ry: 0, y: ft + 3.15, sx: 0.09, sy: 0.09, sz: R * 1.0, mat: 'teal' });
      for (var r10 = 0; r10 < 8; r10++) out.push({ x: px10, z: -R * 0.44 + r10 * R * 0.126, ry: 0, y: ft + 3.15, sx: 0.16, sy: 0.16, sz: 0.08, mat: 'gold' });
    });
    [2.8, 5.0].forEach(function (th11, ni11) {   // wall niches: shelf, brackets, cheeks, warm back glow, seated items (shelf detail pass 2026-12-05)
      var nx11 = Math.sin(th11) * (R - 0.55), nz11 = Math.cos(th11) * (R - 0.55), tx11 = Math.cos(th11), tz11 = -Math.sin(th11);
      function niche(off, y, sx, sy, sz, mat) { out.push({ x: nx11 + tx11 * off, z: nz11 + tz11 * off, ry: th11, y: ft + y, sx: sx, sy: sy, sz: sz, mat: mat }); }
      niche(0, 1.35, 1.1, 0.08, 0.3, 'gold');   // niche shelf (top at ft + 1.43)
      [-0.35, 0.35].forEach(function (off11) { niche(off11, 1.2, 0.07, 0.15, 0.2, 'gold'); });   // brackets under the shelf
      [-0.5, 0.5].forEach(function (off11) { niche(off11, 1.43, 0.08, 0.6, 0.26, 'gold'); });   // cheeks seated on the shelf top
      out.push({ x: Math.sin(th11) * (R - 0.32), z: Math.cos(th11) * (R - 0.32), ry: th11, y: ft + 1.43, sx: 0.9, sy: 0.6, sz: 0.05, mat: 'teal' });   // niche back glow
      // items rest on the shelf top (y = 1.43), clear of the cheeks at ±0.5 and the back glow
      niche(-0.38, 1.43, 0.07, 0.3, 0.18, 'gold');   // book (gold reads against the teal back glow)
      niche(-0.29, 1.43, 0.06, 0.26, 0.18, ni11 ? 'teal' : 'gold');   // book
      niche(-0.21, 1.43, 0.07, 0.33, 0.18, 'gold');   // book
      niche(-0.02, 1.43, 0.2, 0.05, 0.18, 'gold');   // horizontal stack, lower book
      niche(-0.02, 1.48, 0.17, 0.05, 0.16, 'teal');   // horizontal stack, upper book
      niche(0.18, 1.43, 0.11, 0.2, 0.15, 'gold');   // jar
      niche(0.18, 1.63, 0.13, 0.03, 0.17, 'teal');   // jar lid
      niche(0.37, 1.43, 0.16, 0.16, 0.18, 'gold');   // crate
    });
    // Reef detail pass (2026-12-03): the doorway reads as a finished door from inside —
    // framed side panels + handle-height glow strips on the posts (gap stays walkable),
    // floor vent grilles around the baseboard, and ceiling-ring spokes. Visual only.
    [-1.95, 1.95].forEach(function (px12) {
      out.push({ x: px12, z: R - 1.0, ry: 0, y: ft + 0.12, sx: 0.56, sy: 1.95, sz: 0.09, mat: 'gold' });   // door side panel frame
      out.push({ x: px12, z: R - 1.06, ry: 0, y: ft + 0.32, sx: 0.4, sy: 1.55, sz: 0.05, mat: 'teal' });   // door side panel inset
    });
    [-1.55, 1.55].forEach(function (px13) { out.push({ x: px13, z: R - 1.02, ry: 0, y: ft + 1.0, sx: 0.2, sy: 0.09, sz: 0.12, mat: 'gold' }); });   // handle-height glow strip on each post
    for (var v12 = 0; v12 < 8; v12++) {
      var th12 = v12 / 8 * Math.PI * 2 + 0.4;
      out.push({ x: Math.sin(th12) * (R - 0.38), z: Math.cos(th12) * (R - 0.38), ry: th12, y: ft + 0.52, sx: 0.5, sy: 0.18, sz: 0.06, mat: 'teal' });   // floor vent grille
    }
    for (var s12 = 0; s12 < 8; s12++) {
      var th13 = s12 / 8 * Math.PI * 2;
      out.push({ x: Math.sin(th13) * R * 0.28, z: Math.cos(th13) * R * 0.28, ry: th13, y: ft + 3.4, sx: 0.08, sy: 0.08, sz: R * 0.55, mat: 'gold' });   // ceiling-ring spoke
    }
    // Interior finish round (2026-12-05): second skirting course, panel rails,
    // sconce backplates, an inner door step, and a framed wall screen on the back
    // wall. Visual only — same two instanced decor draws, door corridor clear.
    for (var sk14 = 0; sk14 < 16; sk14++) {
      var th14 = sk14 / 16 * Math.PI * 2, seg14 = 2 * Math.PI * (R - 0.35) / 16 * 0.82;
      out.push({ x: Math.sin(th14) * (R - 0.35), z: Math.cos(th14) * (R - 0.35), ry: th14, y: ft + 0.34, sx: seg14, sy: 0.06, sz: 0.06, mat: 'teal' });   // skirting second course
    }
    for (var pr14 = 0; pr14 < 24; pr14++) {
      var th15 = pr14 / 24 * Math.PI * 2;
      if (th15 < 0.35 || th15 > Math.PI * 2 - 0.35) continue;   // door gap stays clear
      if (Math.abs(th15 - Math.PI) < 0.18) continue;   // back-wall screen stays clear
      var seg15 = 2 * Math.PI * (R - 0.3) / 24 * 0.82;
      out.push({ x: Math.sin(th15) * (R - 0.3), z: Math.cos(th15) * (R - 0.3), ry: th15, y: ft + 1.55, sx: seg15, sy: 0.07, sz: 0.07, mat: 'gold' });   // wall panel rail
    }
    for (var bp14 = 1; bp14 < 6; bp14++) {
      var th16 = bp14 * Math.PI / 3;
      out.push({ x: Math.sin(th16) * (R - 0.38), z: Math.cos(th16) * (R - 0.38), ry: th16, y: ft + 1.78, sx: 0.4, sy: 0.3, sz: 0.05, mat: 'gold' });   // sconce backplate
    }
    out.push({ x: 0, z: R - 1.55, ry: 0, y: ft + 0.02, sx: 2.2, sy: 0.05, sz: 0.45, mat: 'teal' });   // inner door step
    var scrZ = -(R - 0.55), scrY = ft + 1.72;
    out.push({ x: 0, z: scrZ, ry: 0, y: scrY - 0.65, sx: 2.4, sy: 1.3, sz: 0.05, mat: 'teal' });   // wall screen glow
    out.push({ x: 0, z: scrZ + 0.04, ry: 0, y: scrY + 0.65, sx: 2.6, sy: 0.1, sz: 0.08, mat: 'gold' });   // wall screen top frame
    out.push({ x: 0, z: scrZ + 0.04, ry: 0, y: scrY - 0.75, sx: 2.6, sy: 0.1, sz: 0.08, mat: 'gold' });   // wall screen bottom frame
    [-1.27, 1.27].forEach(function (sx14) { out.push({ x: sx14, z: scrZ + 0.04, ry: 0, y: scrY - 0.74, sx: 0.1, sy: 1.48, sz: 0.08, mat: 'gold' }); });   // wall screen side frames
    return out;
  }

  // door-frame -> building-local frame (doorDir = +1 door on local +z, -1 door on local -z)
  function localOf(p, doorDir) {
    if (doorDir >= 0) return { x: p.x, z: p.z, ry: p.ry };
    return { x: -p.x, z: -p.z, ry: p.ry + Math.PI };
  }
  function rotAbout(p, H, yaw) {
    var c = Math.cos(yaw), s = Math.sin(yaw), dx = p.x - H.x, dz = p.z - H.z;
    return { x: H.x + dx * c + dz * s, z: H.z - dx * s + dz * c };
  }
  function pivotOf(centre, a, local, U) {
    var c = Math.cos(a), s = Math.sin(a);
    return { x: centre.x + (local.x * c + local.z * s) * U, z: centre.z + (-local.x * s + local.z * c) * U };
  }

  function aabb(p) {
    var d = DIMS[p.kind] || [1, 1, 1], c = Math.abs(Math.cos(p.ry)), s = Math.abs(Math.sin(p.ry));
    var w = c * d[0] + s * d[1], dep = s * d[0] + c * d[1];
    return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - dep / 2, z1: p.z + dep / 2 };
  }

  // pure plan validation: radius, door corridor, rest-centre clearance, solid overlaps
  function issues(type) {
    var t = TYPES[type], out = [], ps = plan(type), solids = [];
    if (type === 'shop') {
      var builtins = [
        { kind: 'built-in counter', x0: -1.8, x1: 1.8, z0: 1.7, z1: 2.3 },
        { kind: 'built-in back shelf', x0: -4.1, x1: 4.1, z0: -4.32, z1: -4.07 },
        { kind: 'exterior kiosk body', x0: -1.5, x1: 1.5, z0: -1.25, z1: 1.25 },
        { kind: 'exterior sign', x0: -1.3, x1: 1.3, z0: -2.55, z1: -2.49 }
      ];
      ps.forEach(function (p) {
        var d = DIMS[p.kind]; if (!d) { out.push('unknown kind ' + p.kind); return; }
        var b = aabb(p), r = Math.hypot(p.x, p.z), halfDiag = Math.hypot(d[0], d[1]) / 2;
        if (r + halfDiag > t.radius + 0.05) out.push(p.kind + ' outside shop room');
        if (!NON_SOLID[p.kind]) {
          solids.push(p);
          if (b.z1 > 2.3 && b.x0 < 0.7 && b.x1 > -0.7) out.push(p.kind + ' blocks shop door corridor');
          builtins.forEach(function (ob) {
            if (b.x0 < ob.x1 - 0.01 && ob.x0 < b.x1 - 0.01 && b.z0 < ob.z1 - 0.01 && ob.z0 < b.z1 - 0.01) out.push(p.kind + ' overlaps ' + ob.kind);
          });
        }
      });
      for (var i = 0; i < solids.length; i++) for (var j = i + 1; j < solids.length; j++) {
        var A = aabb(solids[i]), B = aabb(solids[j]);
        if (A.x0 < B.x1 - 0.01 && B.x0 < A.x1 - 0.01 && A.z0 < B.z1 - 0.01 && B.z0 < A.z1 - 0.01)
          out.push(solids[i].kind + ' overlaps ' + solids[j].kind);
      }
      return out;
    }
    ps.forEach(function (p) {
      var d = DIMS[p.kind]; if (!d) { out.push('unknown kind ' + p.kind); return; }
      var r = Math.hypot(p.x, p.z), halfDiag = Math.hypot(d[0], d[1]) / 2;
      if (r + halfDiag > t.radius + 0.05) out.push(p.kind + ' exceeds interior radius');
      if (!NON_SOLID[p.kind]) {
        solids.push(p);
        if (r < t.centreClear) out.push(p.kind + ' inside rest-centre clearance');
        var b = aabb(p);
        if (b.z1 > 2.0 && b.x0 < 1.6 && b.x1 > -1.6) out.push(p.kind + ' blocks door corridor');
      }
    });
    for (var i = 0; i < solids.length; i++) for (var j = i + 1; j < solids.length; j++) {
      var A = aabb(solids[i]), B = aabb(solids[j]);
      if (A.x0 < B.x1 - 0.01 && B.x0 < A.x1 - 0.01 && A.z0 < B.z1 - 0.01 && B.z0 < A.z1 - 0.01)
        out.push(solids[i].kind + ' overlaps ' + solids[j].kind);
    }
    return out;
  }

  // pure placed-furniture validation (2026-11-30 reef seam): candidate {kind,x,z,ry} in
  // door-frame metres against the shell radius, door corridor, rest-centre clearance and
  // solid overlaps with the furnished plan + already-placed pieces. Same rules as issues().
  function validatePlaced(type, placed, candidate) {
    var t = TYPES[type]; if (!t) return { ok: false, msg: 'Unknown reef home' };
    var d = DIMS[candidate.kind]; if (!d) return { ok: false, msg: 'Unknown furniture' };
    var p = { kind: candidate.kind, x: +candidate.x || 0, z: +candidate.z || 0, ry: candidate.ry || 0 };
    var r = Math.hypot(p.x, p.z), halfDiag = Math.hypot(d[0], d[1]) / 2;
    if (r + halfDiag > t.radius + 0.05) return { ok: false, msg: 'That spot is outside the shell' };
    if (!NON_SOLID[p.kind]) {
      if (r < t.centreClear) return { ok: false, msg: 'Keep the rest centre clear' };
      var b = aabb(p);
      if (b.z1 > 2.0 && b.x0 < 1.6 && b.x1 > -1.6) return { ok: false, msg: 'That spot would block the door' };
      var solids = plan(type).filter(function (q) { return !NON_SOLID[q.kind]; })
        .concat((placed || []).filter(function (q) { return q.id !== candidate.id && !NON_SOLID[q.kind]; })
          .map(function (q) { return { kind: q.kind, x: q.x, z: q.z, ry: (q.r8 != null ? q.r8 : (q.q || 0) * 2) * Math.PI / 4 }; }));
      for (var i = 0; i < solids.length; i++) {
        var B = aabb(solids[i]);
        if (b.x0 < B.x1 - 0.01 && B.x0 < b.x1 - 0.01 && b.z0 < B.z1 - 0.01 && B.z0 < b.z1 - 0.01)
          return { ok: false, msg: 'That spot is blocked' };
      }
    }
    return { ok: true, msg: 'Ready to place' };
  }

  // pure: is this deed furnished? (deeds = GET /api/home-deeds map; missing deed = bare shell)
  function deedFurnished(deeds, homeId) { return !!(deeds && homeId && deeds[homeId] && deeds[homeId].furnished); }

  // pure: wall collider segments in door-frame metres {x,z,ry,hx,hz} — ring for home/dome
  // (door gap centred on +z), box for the shop (door gap on the +z wall). Long axis = local x.
  function wallSegments(type, doorDir) {
    var W = WALLS[type]; if (!W) return [];
    var out = [];
    if (type === 'shop') {
      var front = doorDir >= 0 ? W.front : W.back, back = doorDir >= 0 ? W.back : W.front;
      var zc = (front - back) / 2, dep = front + back;   // side walls span front..back
      out.push({ x: -W.hx, z: zc, ry: Math.PI / 2, hx: dep / 2, hz: 0.25 });
      out.push({ x: W.hx, z: zc, ry: Math.PI / 2, hx: dep / 2, hz: 0.25 });
      out.push({ x: 0, z: -back, ry: 0, hx: W.hx, hz: 0.25 });
      var gapHalf = 0.7, segHx = (W.hx - gapHalf) / 2, segX = gapHalf + segHx;
      out.push({ x: -segX, z: front, ry: 0, hx: segHx, hz: 0.25 });
      out.push({ x: segX, z: front, ry: 0, hx: segHx, hz: 0.25 });
      return out;
    }
    var segLen = 3.0, n = Math.max(12, Math.round(2 * Math.PI * W.R / segLen));
    var gapHalfA = Math.asin(1.3 / W.R), segHalfA = Math.PI / n;
    for (var i = 0; i < n; i++) {
      var th = i / n * 2 * Math.PI; if (th > Math.PI) th -= 2 * Math.PI;
      if (Math.abs(th) < gapHalfA + segHalfA) continue;   // door gap stays open
      out.push({ x: W.R * Math.sin(th), z: W.R * Math.cos(th), ry: th, hx: segLen / 2 + 0.15, hz: 0.3 });
    }
    return out;
  }

  var jobs = [], decorJobs = [], timer = null, templates = {}, loadKicked = false, THREEref = null, loadFn = null;
  var homes = {};   // homeId -> { jobs:[], colliders:[], seatIds:[], furnished:bool }
  var stats = { placements: 0, meshes: 0, instances: 0, colliders: 0, walls: 0, seats: 0, furnishedHomes: 0, built: false, decor: 0, decorMeshes: 0 };

  function off() {
    try { return /[?&](reeffurnish=0|furniture=0)\b/.test(root.location.search); } catch (e) { return false; }
  }
  function furniture() { return root.SHADDAI_FURNITURE || null; }
  function ready() { var F = furniture(); return !!(F && F.kinds && F.kinds.length && F.build); }
  function currentDeeds() { var D = root.WorldHomeDeeds; return (D && D.deeds) ? D.deeds() : null; }

  function dressHome(opts) {
    if (off() || !opts || !opts.parent || !opts.centre || !TYPES[opts.type]) return;
    THREEref = opts.THREE || THREEref;
    if (opts.loadFurniture) loadFn = opts.loadFurniture;
    var U = opts.U || 1, doorDir = Math.cos(2 * opts.a) >= 0 ? 1 : -1;
    var homeId = opts.homeId || ('home:' + (opts.stationId || 'reef') + ':' + (opts.setIndex || 0) + ':' + opts.type);
    var home = homes[homeId] || (homes[homeId] = { jobs: [], colliders: [], seatIds: [], furnished: false });
    home.furnished = opts.type === 'shop' ? true : ((typeof opts.furnished === 'boolean') ? opts.furnished : deedFurnished(currentDeeds(), homeId));   // shops are public rooms, never deed-gated
    // placed-furniture seam (2026-11-30): keep the home frame so player-placed pieces can
    // be validated and rendered in the same door-frame coordinates as the plan.
    home.frame = { centre: opts.centre, a: opts.a, y: opts.y, U: U, parent: opts.parent, hub: opts.hub, yaw: opts.yaw || 0,
      stationId: opts.stationId || 'reef', setIndex: opts.setIndex || 0, type: opts.type, doorDir: doorDir };
    home.placedMeshes = home.placedMeshes || []; home.placedColliders = home.placedColliders || []; home.placedSeatIds = home.placedSeatIds || [];
    plan(opts.type).forEach(function (p) {
      var local = localOf(p, doorDir), pv = pivotOf(opts.centre, opts.a, local, U);
      var j = {
        kind: p.kind, x: pv.x, y: opts.y + p.y * U, z: pv.z, ry: opts.a + local.ry, U: U,
        parent: opts.parent, hub: opts.hub, yaw: opts.yaw || 0,
        stationId: opts.stationId || 'reef', setIndex: opts.setIndex || 0, type: opts.type, homeId: homeId, done: false
      };
      jobs.push(j); home.jobs.push(j);
    });
    decorPlan(opts.type).forEach(function (d) {
      var local = localOf(d, doorDir), pv = pivotOf(opts.centre, opts.a, local, U);
      decorJobs.push({ x: pv.x, y: opts.y + d.y * U, z: pv.z, ry: opts.a + local.ry, sx: d.sx * U, sy: d.sy * U, sz: d.sz * U, mat: d.mat, parent: opts.parent, done: false });
    });
    schedule();
  }

  function dressShop(opts) {
    if (!opts || !opts.parent || !opts.centre) return;
    var id = 'shop:' + (opts.stationId || 'reef') + ':' + (opts.setIndex || 0);
    if (homes[id]) return;
    dressHome({ THREE: opts.THREE, parent: opts.parent, centre: opts.centre, y: opts.y, a: opts.a, type: 'shop', homeId: id,
      hub: opts.hub, yaw: opts.yaw || 0, stationId: opts.stationId || 'reef', setIndex: opts.setIndex || 0, U: opts.U || 1, loadFurniture: opts.loadFurniture });
  }

  // shell walls are solid whether furnished or not; not gated by ?reeffurnish=0 (that switch is furniture-only)
  function registerWalls(opts) {
    if (!opts || !opts.centre || !WALLS[opts.type]) return 0;
    var L = root.WORLD_LAYOUT; if (!L || !L.realmColliders) return 0;
    var U = opts.U || 1, doorDir = Math.cos(2 * opts.a) >= 0 ? 1 : -1, n = 0;
    wallSegments(opts.type, doorDir).forEach(function (sg) {
      var local = localOf(sg, doorDir), pv = pivotOf(opts.centre, opts.a, local, U);
      var w = rotAbout(pv, opts.hub, opts.yaw || 0);
      L.realmColliders.push({
        x: Math.round(w.x), z: Math.round(w.z),
        hx: sg.hx * U, hz: sg.hz * U,
        rot: (opts.yaw || 0) + opts.a + local.ry,
        top: opts.y + WALLS[opts.type].h * U, bottom: opts.y,
        label: 'reef-wall:' + (opts.stationId || 'reef') + ':' + (opts.setIndex || 0) + ':' + opts.type
      });
      n++; stats.walls++;
    });
    if (n && root.buildWorldCollision) { try { root.buildWorldCollision(L); } catch (e) { /* collision rebuild is best-effort */ } }
    return n;
  }

  function schedule() {
    if (ready()) { build(); return; }
    if (timer) return;
    timer = setInterval(function () {
      if (ready()) { clearInterval(timer); timer = null; build(); return; }
      if (!loadKicked && loadFn && furniture()) { loadKicked = true; try { loadFn(); } catch (e) { /* furniture load is best-effort */ } }
    }, 500);
  }

  // reef-dark-lift: the shared K12 kit carries furniture masses that read as flat black
  // silhouettes under reef interior light (near-black diffuse, and high-metalness parts with
  // no environment map to reflect). Clone the material (the shared GLB material is never
  // mutated): lift near-black diffuse toward the Atlantian deep-teal family with a faint
  // teal emissive, and clamp high metalness so diffuse form reads. Coloured/gold/white
  // low-metal parts pass through cloned, unchanged.
  function reefLiftMat(mat) {
    if (!mat || !mat.clone || !mat.color) return mat;
    var m = mat.clone(), c = m.color, lifted = false;
    var lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (lum < 0.08) {
      c.r += (0.07 - c.r) * 0.65; c.g += (0.32 - c.g) * 0.65; c.b += (0.27 - c.b) * 0.65;
      if (m.emissive && m.emissive.setHex) { m.emissive.setHex(0x0a2e26); m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 0.35); }
      if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.55);
      lifted = true;
    }
    if (typeof m.metalness === 'number' && m.metalness > 0.55) { m.metalness = 0.3; lifted = true; }
    if (lifted) m.name = 'reef-dark-lift';
    return m;
  }

  // reef-vert-lift: the kit's body material is white with vertex colours on, so the black
  // masses are near-black vertex colours baked into the GLB. The template geometry is
  // already a reef-local clone; lift only near-black vertices toward deep teal there.
  function reefLiftGeo(g) {
    var attr = g && g.attributes && g.attributes.color; if (!attr) return g;
    var lifted = 0;
    for (var i = 0; i < attr.count; i++) {
      var r = attr.getX(i), gg = attr.getY(i), b = attr.getZ(i);
      if (0.2126 * r + 0.7152 * gg + 0.0722 * b < 0.14) {
        attr.setXYZ(i, r + (0.07 - r) * 0.65, gg + (0.32 - gg) * 0.65, b + (0.27 - b) * 0.65); lifted++;
      }
    }
    if (lifted) { attr.needsUpdate = true; g.name = (g.name || '') + ' reef-vert-lift'; }
    return g;
  }

  function template(kind) {
    if (templates[kind]) return templates[kind];
    var F = furniture(); if (!F) return null;
    var obj = F.build(kind); if (!obj) return null;
    obj.updateMatrixWorld(true);
    var parts = [];
    obj.traverse(function (o) {
      if (o.isMesh) { var g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); parts.push({ geo: reefLiftGeo(g), mat: reefLiftMat(o.material) }); }
    });
    templates[kind] = parts;
    return parts;
  }

  function setJobMatrix(j) {
    if (!j._ims || !THREEref) return;
    var home = homes[j.homeId], s = (home && home.furnished) ? j.U : 0;
    var m = new THREEref.Matrix4(), q = new THREEref.Quaternion(), e = new THREEref.Euler(), v = new THREEref.Vector3(), sv = new THREEref.Vector3();
    e.set(0, j.ry, 0); q.setFromEuler(e); v.set(j.x, j.y, j.z); sv.setScalar(s);
    m.compose(v, q, sv);
    j._ims.forEach(function (r) { r.im.setMatrixAt(r.idx, r.local ? m.clone().multiply(r.local) : m); r.im.instanceMatrix.needsUpdate = true; });   // local = shelf-item offset inside the furniture frame
  }

  // bounded kit dims (2026-12-06): kit meta is authoritative only as strict finite numbers under
  // caps far above every reef DIMS value (largest 3.0 m); absurd/coercive meta reads as DIMS, so a
  // bad kit measure can never push a NaN or room-swallowing collider into the realm.
  function kitDims(kind) {
    var F = furniture(), meta = (F && F.meta) ? F.meta(kind) : null;
    var num = function (v, cap) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= cap ? v : null; };
    if (meta && typeof meta === 'object' && Array.isArray(meta.footprint_m)) {
      var fx = num(meta.footprint_m[0], 12), fz = num(meta.footprint_m[1], 12), fh = num(meta.height_m, 8);
      if (fx != null && fz != null) return { fp: [fx, fz], h: fh != null ? fh : (Object.prototype.hasOwnProperty.call(DIMS, kind) ? DIMS[kind][2] : 1) };
    }
    var d = Object.prototype.hasOwnProperty.call(DIMS, kind) ? DIMS[kind] : null;
    return d ? { fp: [d[0], d[1]], h: d[2] } : null;
  }

  function registerCollider(j) {
    if (NON_SOLID[j.kind]) return null;
    var L = root.WORLD_LAYOUT; if (!L || !L.realmColliders) return null;
    var kd = kitDims(j.kind); if (!kd) return null;
    var fp = kd.fp, h = kd.h;
    var w = rotAbout({ x: j.x, z: j.z }, j.hub, j.yaw);
    var col = {
      x: Math.round(w.x), z: Math.round(w.z),
      hx: fp[0] / 2 * j.U * 0.92, hz: fp[1] / 2 * j.U * 0.92,
      rot: j.yaw + j.ry, top: j.y + h * j.U,
      label: 'reef-furn:' + j.stationId + ':' + j.setIndex + ':' + j.type + ':' + j.kind
    };
    L.realmColliders.push(col);
    stats.colliders++;
    return col;
  }

  function registerSeats(j) {
    var offs = SEAT_OFFSETS[j.kind]; if (!offs) return [];
    var WS = root.WorldSit; if (!WS || !WS.register) return [];
    var yaw = j.yaw + j.ry, rx = Math.cos(yaw), rz = -Math.sin(yaw), ids = [];
    offs.forEach(function (off, s) {
      var w = rotAbout({ x: j.x, z: j.z }, j.hub, j.yaw);
      var id = 'reef-seat:' + j.homeId + ':' + j.kind + ':' + s;
      WS.register({ id: id, x: w.x + rx * off * j.U, z: w.z + rz * off * j.U, yaw: yaw, floorY: j.y, y: j.y + 0.45 * j.U });
      ids.push(id); stats.seats++;
    });
    return ids;
  }

  function applyHome(homeId) {
    var home = homes[homeId]; if (!home) return;
    var L = root.WORLD_LAYOUT, changed = false;
    home.jobs.forEach(setJobMatrix);
    if (home.furnished && !home._dressed) { home._dressed = true;
      home.jobs.forEach(function (j) { var c = registerCollider(j); if (c) home.colliders.push(c); });
      home.jobs.forEach(function (j) { home.seatIds = home.seatIds.concat(registerSeats(j)); });
      changed = true;
    } else if (!home.furnished && home._dressed) { home._dressed = false;
      if (L && L.realmColliders) home.colliders.forEach(function (c) { var i = L.realmColliders.indexOf(c); if (i >= 0) L.realmColliders.splice(i, 1); });
      stats.colliders -= home.colliders.length; home.colliders = [];
      var WS = root.WorldSit;
      if (WS && WS.unregister) home.seatIds.forEach(function (id) { WS.unregister(id); });
      stats.seats -= home.seatIds.length; home.seatIds = [];
      changed = true;
    }
    if (changed && L && root.buildWorldCollision) { try { root.buildWorldCollision(L); } catch (e) { /* collision rebuild is best-effort */ } }
    stats.furnishedHomes = Object.keys(homes).filter(function (k) { return homes[k].furnished; }).length;
  }

  // deed refresh hook (WorldHomeDeeds.refresh): dress/undress homes whose furnished state changed
  function syncFurnished(deeds) {
    if (!deeds) return;   // no deed data yet is not proof of bare — keep current state until a real refresh lands
    Object.keys(homes).forEach(function (homeId) {
      if (homes[homeId].frame && homes[homeId].frame.type === 'shop') return;   // public shop stays furnished
      var f = deedFurnished(deeds, homeId);
      if (homes[homeId].furnished !== f) { homes[homeId].furnished = f; if (stats.built) applyHome(homeId); }
    });
  }

  function buildDecor(THREE) {
    // shell dressing: two instanced meshes per parent (teal glow / gold trim), no colliders.
    // Runs before the furniture-ready gate so door/floor dressing shows even while the kit loads.
    var decorByParent = new Map();
    decorJobs.forEach(function (d) { if (d.done) return; if (!decorByParent.has(d.parent)) decorByParent.set(d.parent, []); decorByParent.get(d.parent).push(d); });
    if (!decorByParent.size) return;
    var unit = new THREE.BoxGeometry(1, 1, 1); unit.translate(0, 0.5, 0);
    var decorMats = {
      teal: new THREE.MeshStandardMaterial({ color: 0x0f3a33, emissive: 0x00ff9c, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.2, name: 'reef-decor-teal' }),
      gold: new THREE.MeshStandardMaterial({ color: 0xc9a24a, emissive: 0xc9a24a, emissiveIntensity: 0.35, roughness: 0.35, metalness: 0.7, name: 'reef-decor-gold' })
    };
    decorByParent.forEach(function (list, parent) {
      ['teal', 'gold'].forEach(function (mk) {
        var sel = list.filter(function (d) { return d.mat === mk; }); if (!sel.length) return;
        var im = new THREE.InstancedMesh(unit, decorMats[mk], sel.length);
        im.name = 'reef-decor-' + mk; im.frustumCulled = false; im.receiveShadow = true;
        sel.forEach(function (d, i) {
          var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
          e.set(0, d.ry, 0); q.setFromEuler(e); v.set(d.x, d.y, d.z); sv.set(d.sx, d.sy, d.sz);
          m.compose(v, q, sv); im.setMatrixAt(i, m); d.done = true; stats.decor++;
        });
        im.instanceMatrix.needsUpdate = true; parent.add(im); stats.decorMeshes++;
      });
    });
  }

  function build() {
    var THREE = THREEref; if (!THREE) return;
    buildDecor(THREE);
    if (!ready()) return;
    var byParent = new Map();
    jobs.forEach(function (j) {
      if (j.done) return;
      if (!byParent.has(j.parent)) byParent.set(j.parent, []);
      byParent.get(j.parent).push(j);
    });
    byParent.forEach(function (list, parent) {
      var byKind = {};
      list.forEach(function (j) { (byKind[j.kind] = byKind[j.kind] || []).push(j); });
      Object.keys(byKind).forEach(function (kind) {
        var parts = template(kind); if (!parts) return;
        parts.forEach(function (part, pi) {
          var im = new THREE.InstancedMesh(part.geo, part.mat, byKind[kind].length);
          im.name = 'reef-furnish-' + kind + (pi ? '-' + pi : '');
          im.frustumCulled = false; im.receiveShadow = true;
          byKind[kind].forEach(function (j, i) {
            (j._ims = j._ims || []).push({ im: im, idx: i });
            var home = homes[j.homeId], s = (home && home.furnished) ? j.U : 0;
            var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
            e.set(0, j.ry, 0); q.setFromEuler(e); v.set(j.x, j.y, j.z); sv.setScalar(s);
            m.compose(v, q, sv); im.setMatrixAt(i, m);
          });
          im.instanceMatrix.needsUpdate = true;
          parent.add(im);
          stats.meshes++; stats.instances += byKind[kind].length;
        });
      });
      // shelf detail pass (2026-12-05): dress kit shelves/holo-shelves with seated books, stacks, jars and crates.
      // Items ride each job's furnished scale through setJobMatrix local offsets, so bare homes hide them with the shelf.
      var shelfJobs = list.filter(function (j) { return j.kind === 'shelf' || j.kind === 'holo-shelf'; });
      if (shelfJobs.length) {
        var itemMats = [0x7a1e1e, 0x1e3a5a, 0x264d2a, 0x8a6a1e, 0xc9a24a].map(function (c, mi) {
          return new THREE.MeshStandardMaterial({ color: c, roughness: mi === 4 ? 0.35 : 0.85, metalness: mi === 4 ? 0.7 : 0.05, name: 'reef-shelf-item-' + mi });
        });
        var unit = new THREE.BoxGeometry(1, 1, 1); unit.translate(0, 0.5, 0);
        var items = [];
        shelfJobs.forEach(function (j, ji) {
          var kd = kitDims(j.kind); if (!kd) return;
          var fp = kd.fp, h = kd.h;
          var levels = [0.42, 0.92, 1.42, 1.82].filter(function (y) { return y + 0.24 <= h - 0.05; });
          if (!levels.length) levels = [Math.min(0.42, Math.max(0.18, h * 0.3))];
          levels.forEach(function (y, li) {
            var head = (li + 1 < levels.length ? levels[li + 1] - 0.035 : h - 0.03) - y - 0.02, x = -fp[0] / 2 + 0.12;
            for (var ii = 0; ii < 24 && x < fp[0] / 2 - 0.12; ii++) {
              var pick = (ii * 5 + li * 3 + ji) % 9, mi = (ii + li + ji) % 4, z = fp[1] / 2 - 0.14;
              if (pick === 8) { x += 0.12; continue; }
              if (pick === 5) { if (x + 0.22 > fp[0] / 2 - 0.10) break; items.push({ j: j, mi: mi, x: x + 0.11, y: y, z: z, sx: 0.22, sy: 0.035, sz: 0.18 }); items.push({ j: j, mi: (mi + 1) % 4, x: x + 0.11, y: y + 0.037, z: z, sx: 0.19, sy: 0.035, sz: 0.16 }); x += 0.25; }
              else if (pick === 6) { var jh = Math.min(0.22, head - 0.03); if (x + 0.11 > fp[0] / 2 - 0.10 || jh < 0.08) break; items.push({ j: j, mi: mi, x: x + 0.055, y: y, z: z, sx: 0.11, sy: jh, sz: 0.14 }); items.push({ j: j, mi: 4, x: x + 0.055, y: y + jh, z: z, sx: 0.13, sy: 0.025, sz: 0.16 }); x += 0.145; }
              else if (pick === 7) { var ch = Math.min(0.18, head); if (x + 0.20 > fp[0] / 2 - 0.10 || ch < 0.08) break; items.push({ j: j, mi: mi, x: x + 0.10, y: y, z: z, sx: 0.20, sy: ch, sz: 0.18 }); x += 0.23; }
              else { var bw = 0.055 + ((ii * 7 + li) % 4) * 0.016, bh = Math.min(0.24 + ((ii * 5 + li) % 3) * 0.05, head); if (x + bw > fp[0] / 2 - 0.10) break; items.push({ j: j, mi: mi, x: x + bw / 2, y: y, z: z, sx: bw, sy: bh, sz: 0.16 }); x += bw + 0.012; }
            }
          });
        });
        itemMats.forEach(function (mat, mi) {
          var sel = items.filter(function (it) { return it.mi === mi; }); if (!sel.length) return;
          var im = new THREE.InstancedMesh(unit, mat, sel.length);
          im.name = 'reef-shelf-items-' + mi; im.frustumCulled = false; im.receiveShadow = true;
          sel.forEach(function (it, idx) {
            var local = new THREE.Matrix4().compose(new THREE.Vector3(it.x, it.y, it.z), new THREE.Quaternion(), new THREE.Vector3(it.sx, it.sy, it.sz));
            (it.j._ims = it.j._ims || []).push({ im: im, idx: idx, local: local });
          });
          parent.add(im); stats.meshes++; stats.instances += sel.length;
        });
        shelfJobs.forEach(function (j) { setJobMatrix(j); });
      }
      list.forEach(function (j) { j.done = true; stats.placements++; });
    });
    stats.built = true;
    // colliders/seats only for furnished homes; sync first in case deeds arrived while furniture loaded
    syncFurnished(currentDeeds());
    Object.keys(homes).forEach(applyHome);
    root.__reefInteriorsStats = stats;
  }

  // ── player-placed furniture (2026-11-30 reef seam) ──────────────────────────────
  // Placements arrive from world-furniture-placement in door-frame metres {id,kind,x,z,r8}.
  // Rendered as plain meshes from the same K12 templates (few pieces per home), with OBB
  // colliders + seats mirroring the furnished kit. Placed pieces are the player's own, so
  // they show whether or not the deed furnished upgrade is on.
  var PLACED_SEATS = { sofa: [-0.55, 0.55], bench: [-0.4, 0.4], stool: [0], chair: [0] };
  function clearPlaced(home) {
    var L = root.WORLD_LAYOUT;
    (home.placedMeshes || []).forEach(function (m) { if (m.parent) m.parent.remove(m); });
    home.placedMeshes = [];
    if (L && L.realmColliders) (home.placedColliders || []).forEach(function (c) { var i = L.realmColliders.indexOf(c); if (i >= 0) L.realmColliders.splice(i, 1); });
    home.placedColliders = [];
    var WS = root.WorldSit;
    if (WS && WS.unregister) (home.placedSeatIds || []).forEach(function (id) { WS.unregister(id); });
    home.placedSeatIds = [];
  }
  function setPlacedFurniture(homeId, placements) {
    var home = homes[homeId]; if (!home || !home.frame) return false;
    var f = home.frame, THREE = THREEref, L = root.WORLD_LAYOUT;
    clearPlaced(home);
    (placements || []).forEach(function (p) {
      var ry = (p.r8 != null ? p.r8 : (p.q || 0) * 2) * Math.PI / 4;
      var local = localOf({ x: p.x, z: p.z, ry: ry }, f.doorDir);
      var pv = pivotOf(f.centre, f.a, local, f.U);
      var y = f.y + TYPES[f.type].floorTop * f.U + (p.kind === 'gallery-frame' ? 1.4 * f.U : 0);
      if (THREE) {
        var parts = template(p.kind);
        if (parts) parts.forEach(function (part) {
          var m = new THREE.Mesh(part.geo, part.mat);
          m.name = 'reef-placed-' + p.kind; m.position.set(pv.x, y, pv.z); m.rotation.y = f.a + local.ry; m.scale.setScalar(f.U);
          m.castShadow = true; m.receiveShadow = true;
          f.parent.add(m); home.placedMeshes.push(m);
        });
      }
      if (!NON_SOLID[p.kind] && L && L.realmColliders) {
        var d = DIMS[p.kind] || [1, 1, 1], w = rotAbout(pv, f.hub, f.yaw);
        var col = { x: Math.round(w.x), z: Math.round(w.z), hx: d[0] / 2 * f.U * 0.92, hz: d[1] / 2 * f.U * 0.92,
          rot: f.yaw + f.a + local.ry, top: y + d[2] * f.U, label: 'reef-placed:' + homeId + ':' + p.kind };
        L.realmColliders.push(col); home.placedColliders.push(col);
      }
      var offs = PLACED_SEATS[p.kind], WS = root.WorldSit;
      if (offs && WS && WS.register) {
        var yaw = f.yaw + f.a + local.ry, rx = Math.cos(yaw), rz = -Math.sin(yaw), w2 = rotAbout(pv, f.hub, f.yaw);
        offs.forEach(function (off, si) {
          var id = 'reef-placed-seat:' + homeId + ':' + p.id + ':' + si;
          WS.register({ id: id, x: w2.x + rx * off * f.U, z: w2.z + rz * off * f.U, yaw: yaw, floorY: y, y: y + 0.45 * f.U });
          home.placedSeatIds.push(id);
        });
      }
    });
    if (L && root.buildWorldCollision) { try { root.buildWorldCollision(L); } catch (e) { /* best-effort */ } }
    return true;
  }
  // placement descriptor for world-furniture-placement (rect frame over the round shell)
  function descriptor(homeId) {
    var home = homes[homeId]; if (!home || !home.frame || home.frame.type === 'shop') return null;   // shops are not player-furniture homes
    var f = home.frame, t = TYPES[f.type], c = rotAbout(f.centre, f.hub, f.yaw);
    return { id: homeId, homeId: homeId, recipe: f.type === 'dome' ? 'reef-dome' : 'reef-home', reef: true, reefType: f.type,
      w: t.radius * 2, d: t.radius * 2, x: c.x, z: c.z, rot: f.yaw + f.a + (f.doorDir < 0 ? Math.PI : 0), floorY: f.y + t.floorTop * f.U };
  }
  function descriptorAt(pos) {
    if (!pos) return null;
    var ids = Object.keys(homes);
    for (var i = 0; i < ids.length; i++) {
      var d = descriptor(ids[i]); if (!d) continue;
      var f = homes[ids[i]].frame;
      if (Math.hypot(pos.x - d.x, pos.z - d.z) <= TYPES[f.type].radius * f.U) return d;
    }
    return null;
  }
  function placedDescriptors() { return Object.keys(homes).map(descriptor).filter(Boolean); }

  var api = {
    TYPES: TYPES, DIMS: DIMS, PLANS: PLANS, WALLS: WALLS, SEAT_OFFSETS: SEAT_OFFSETS,
    plan: plan, decorPlan: decorPlan, issues: issues, localOf: localOf, rotAbout: rotAbout, pivotOf: pivotOf, kitDims: kitDims,
    deedFurnished: deedFurnished, wallSegments: wallSegments, validatePlaced: validatePlaced,
    dressHome: dressHome, dressShop: dressShop, registerWalls: registerWalls, syncFurnished: syncFurnished, build: build,
    setPlacedFurniture: setPlacedFurniture, descriptor: descriptor, descriptorAt: descriptorAt, placedDescriptors: placedDescriptors,
    homes: function () { return homes; },
    stats: function () { return stats; }
  };
  root.WorldReefInteriors = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
