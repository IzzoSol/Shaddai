/* world-agent-wings.js — agent wings + civic court for the centre city (2026-11-30).
 * Israel's direction: agent wings + TurtleTunez studio, with a civic court and gardens.
 * Everything derives from WORLD_LAYOUT.sectors, so if the sacred radius R changes
 * (260 today; 320–340 or two-ring still undecided) the wings, court ring and paths
 * move with the buildings — no hard-coded centre positions.
 * Ground dressing only: paths, plazas, garden beds, pond, yard props, studio shell.
 * No interiors, no economy, no door wiring (the TurtleTunez doorway is a marked
 * PROPOSAL plate; the Listening Room seam stays where it already lives).
 */
(function (root) {
  'use strict';

  // ── pure layout (testable without THREE) ──────────────────────────────────
  function wingPlan(layout) {
    var sectors = (layout && layout.sectors) || [];
    var R = (layout && layout.sacred && layout.sacred.radius) || 260;
    var ringR = R + 230;                         // civic court ring OUTSIDE the widest building extent (library portico reaches R+145; the old R*1.27 ring cut through the buildings)
    var outR = Math.round(R * 2.5);              // outward spokes end (toward district roads)
    var wings = [];
    var kinds = {
      NEXUS: 'nexus-yard', QUILL: 'quill-campus', ORACLE: 'oracle-garden',
      TURTLE: 'turtletunez-studio', PIKADON: 'aegis-training', ZEROX: 'markets-edge',
    };
    sectors.forEach(function (s) {
      if (s.code === 'SHADDAI') return;
      var x = s.pos[0], z = s.pos[1], len = Math.hypot(x, z) || 1;
      var ux = x / len, uz = z / len;
      wings.push({
        code: s.code, kind: kinds[s.code] || 'yard', color: s.color,
        building: [x, z],
        anchor: [Math.round(ux * ringR), Math.round(uz * ringR)],       // wing node on the court ring
        spoke: [[Math.round(ux * 60), Math.round(uz * 60)], [Math.round(ux * outR), Math.round(uz * outR)]],
      });
    });
    // pond: upper-left of centre (Blender reference), clear of every building + wing anchor
    var pond = { x: -Math.round(R * 0.65), z: -Math.round(R * 0.58), r: Math.round(R * 0.21) };
    // ── MID-BAND (2026-11-30, Israel: "the space between the city the inner and
    // outer it's pretty big") — the 170–576 m band between the agent centre and
    // the district rings was largely empty. Three inhabited rings bridge it so
    // inner and outer city read as one continuous city (Blender density):
    // garden terraces → pavilion commons → market gardens, tied to the court
    // by the wing spokes and two extra ring paths. Radii derive from R.
    var midBand = {
      rings: [
        { r: Math.round(R * 3.2), kind: 'lawn-band' },
        { r: Math.round(R * 4.6), kind: 'terrace-band' },
        { r: Math.round(R * 6.0), kind: 'lawn-band-outer' },
      ],
      // radial connectors: court ring → outer band edge, on the 6 wing bearings
      // plus the 6 between-bearings, so no wedge of the band is left pathless.
      connectors: 12,
    };
    // INNER-CITY ENTRANCE (2026-12-04, owner: there is no entrance to the
    // inner city, and the inner/outer city gap must close): a south gateway
    // on the 170 m core apron (170 m × 7/1.8 units-per-metre = 661u, the same
    // apron world-city-layout draws) with a ceremonial boulevard running
    // inward across the civic court ring, so the outer subdivision spokes,
    // the apron, the court ring and the agent centre read as one city.
    var entrance = {
      x: 0, gatewayZ: Math.round(170 * 7 / 1.8),
      boulevard: [[0, ringR - 40], [0, Math.round(170 * 7 / 1.8) + 40]],
    };
    // CITY LOOK (2026-12-04, owner reference; corrected same day after the
    // frame was rejected): the water ring sits OUTSIDE every building
    // footprint — the widest reach is the library portico at R+145, so the
    // canal inner bank clears it and the court ring road runs outside the
    // water, bridged where the spokes cross.
    var canal = { rIn: R + 146, rOut: R + 190 };
    return { R: R, ringR: ringR, outR: outR, wings: wings, pond: pond, midBand: midBand, entrance: entrance, canal: canal };
  }

  function clearanceOk(plan, layout) {
    var sectors = (layout && layout.sectors) || [];
    var minD = Infinity;
    plan.wings.forEach(function (w) {
      sectors.forEach(function (s) {
        if (s.code === w.code) return;
        minD = Math.min(minD, Math.hypot(w.anchor[0] - s.pos[0], w.anchor[1] - s.pos[1]));
      });
    });
    var pondD = Infinity;
    sectors.forEach(function (s) { pondD = Math.min(pondD, Math.hypot(plan.pond.x - s.pos[0], plan.pond.z - s.pos[1]) - plan.pond.r); });
    return { wingClearance: Math.round(minD), pondClearance: Math.round(pondD) };
  }

  // Canal-boat mooring geometry (2026-12-05 boats pass): the gangplank
  // slopes from the boat trim top down to the canal rim, the bollard
  // seats on the rim beside it, and lantern posts carry the bow/stern
  // lanterns. Pure math so the seating is testable without THREE.
  function canalBoatMooring(canal, spot, groundAt) {
    function gy(x, z) {
      var v = 0;
      try { v = groundAt ? groundAt(x, z) : 0; } catch (e) { v = 0; }
      return (typeof v === 'number' && isFinite(v)) ? v : 0;
    }
    var a = spot[2], side = spot[3] > 0 ? 1 : -1;
    var ux = Math.cos(a), uz = Math.sin(a), tx = -uz, tz = ux;
    var baseY = gy(spot[0], spot[1]) + 0.46;          // canal waterline
    var rimR = side > 0 ? canal.rOut + 1.5 : canal.rIn - 1.5;
    var plankZ = -4, bollardZ = -6.6;
    var rimPlankY = gy(ux * rimR + tx * plankZ, uz * rimR + tz * plankZ) + 0.54;
    var rimBollardY = gy(ux * rimR + tx * bollardZ, uz * rimR + tz * bollardZ) + 0.54;
    var innerTop = baseY + 1.855;                     // boat trim top
    var outerTop = rimPlankY + 0.3;                   // plank rests on the rim
    var run = 8.3;                                    // deck edge 2.2 → rim centre 10.5
    var drop = innerTop - outerTop;
    return {
      plank: {
        x: side * 6.35,
        y: (innerTop + outerTop) / 2 - baseY - 0.15,
        z: plankZ,
        length: Math.hypot(run, drop) + 0.8,
        pitch: -side * Math.atan2(drop, run),
      },
      bollard: { x: side * 10.5, y: rimBollardY + 0.8 - baseY, z: bollardZ },
      lanternPost: { y: 2.25, height: 1.0 },
    };
  }

  // Canal ride geometry (2026-12-05, owner: boats in the canal under the
  // bridge you can ride). The 24 mooring spots are pure plan math so the
  // ride module boards at the same moorings the instanced boats use.
  function canalBoatSpots(plan) {
    var C = plan.canal, spots = [];
    for (var wnd = 0; wnd < plan.midBand.connectors; wnd++) {
      var ca = wnd / plan.midBand.connectors * Math.PI * 2 + 0.13;
      var a0 = ca + 0.055, a1 = ca + Math.PI * 2 / plan.midBand.connectors - 0.055;
      [0.30, 0.68].forEach(function (bf, bi) {
        var bang = a0 + (a1 - a0) * bf;
        var side = (wnd + bi) % 2 ? 1 : -1;
        var brad = side > 0 ? C.rOut - 9 : C.rIn + 9;
        spots.push([Math.cos(bang) * brad, Math.sin(bang) * brad, bang, side]);
      });
    }
    return spots;
  }

  // Arched canal bridges (2026-12-05): the flat spoke decks sat at ground
  // level, below the waterline — nothing could pass under them. The deck
  // now arches over the water: 0.35 at both approaches, 5.4 at mid-channel,
  // so the underside clears the waterline by ~4.4 and a canal boat with
  // its mast folded passes with room to spare. Pure math, tested.
  var CANAL_BRIDGE = { baseY: 0.35, crestY: 5.4, thickness: 0.5, waterY: 0.46 };
  function canalBridgeDeckY(canal, r) {
    var r0 = canal.rIn - 6, r1 = canal.rOut + 6;
    if (!(r > r0) || !(r < r1)) return CANAL_BRIDGE.baseY;
    var u = (r - r0) / (r1 - r0);
    var lift = Math.pow(Math.sin(Math.PI * u), 1.35);
    return CANAL_BRIDGE.baseY + (CANAL_BRIDGE.crestY - CANAL_BRIDGE.baseY) * lift;
  }
  // Highest point of the ride boat above the waterline, mast folded vs up.
  // Folded: stern lantern top (3.1 + 0.55). Up: mast top (7.6 + 6.5).
  var CANAL_BOAT_TOP = { folded: 3.65, mastUp: 14.1 };
  function canalBridgeClearance(canal) {
    var mid = (canal.rIn + canal.rOut) / 2;
    var underside = canalBridgeDeckY(canal, mid) - CANAL_BRIDGE.thickness;
    var aboveWater = underside - CANAL_BRIDGE.waterY;
    return {
      crestDeckY: canalBridgeDeckY(canal, mid),
      undersideAboveWater: aboveWater,
      foldedClearance: aboveWater - CANAL_BOAT_TOP.folded,
      mastUpClearance: aboveWater - CANAL_BOAT_TOP.mastUp,
    };
  }

  // Building-bearing canal bridges (2026-12-13, Izzo: road/walkway to the
  // other part back, finished polished): connector bridges sit at +0.13 rad
  // offsets, so the six building spokes crossed open water flat/under the
  // waterline. Every wing bearing now gets its own arched bridge.
  function canalBridgeBearings(plan) {
    return plan.wings.map(function (w) {
      return { code: w.code, angle: Math.atan2(w.building[1], w.building[0]),
               r0: plan.canal.rIn - 10, r1: plan.ringR, segs: 11 };
    });
  }

  // ── scene build ───────────────────────────────────────────────────────────
  function buildWorldAgentWings(opts) {
    var THREE = opts.THREE, scene = opts.scene, layout = opts.layout;
    var heightAt = opts.heightAt || function () { return 0; };
    var plan = wingPlan(layout);
    var group = new THREE.Group(); group.name = 'agent-wings-civic-court';
    var stats = { wings: 0, paths: 0, beds: 0, plazas: 0, meshes: 0, canopies: 0 };
    var hedgeSpots = [];   // draw-call pass 2026-12-07: hedge runs collect transforms; one InstancedMesh flushes at the end (885 meshes -> 1 draw)
    var colliders = [];
    function mat(color, rough, emissive, ei) {
      return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.85 : rough, metalness: 0.05, emissive: emissive || 0x000000, emissiveIntensity: ei || 0 });
    }
    var pathMat = mat(0x6f6250, 0.95), plazaMat = mat(0x77694f, 0.9), soilMat = mat(0x4a3826, 1), leafMat = mat(0x3f9e4d, 0.9);
    function add(mesh) { group.add(mesh); stats.meshes++; return mesh; }
    function groundY(x, z) { try { return heightAt(x, z) || 0; } catch (e) { return 0; } }
    function pathStrip(a, b, w, m) {
      var dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, len), m || pathMat);
      mesh.position.set((a[0] + b[0]) / 2, groundY((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) + 0.18, (a[1] + b[1]) / 2);
      mesh.rotation.y = Math.atan2(dx, dz); mesh.receiveShadow = true; stats.paths++;
      return add(mesh);
    }
    // Continuous band ground (2026-12-04, owner: the square pads that
    // replaced the discs are rejected too — "I don't want them at all").
    // Outside the centre there are NO pad/disc/dot nodes: the band between
    // the spokes is continuous wedge ground following the road geometry,
    // with hedge lines and lamps tied to the roads themselves.
    var lawnMat = mat(0x2f7d3e, 0.95, 0x0a2e12, 0.3), lawnDarkMat = mat(0x256b34, 0.95, 0x08240e, 0.28), hedgeMat = mat(0x256b34, 0.95, 0x08240e, 0.25);
    lawnMat.side = THREE.DoubleSide; lawnDarkMat.side = THREE.DoubleSide;
    lawnMat.vertexColors = true; lawnDarkMat.vertexColors = true;   // round 5: wedgeGround tints multiply in
    var terraceBandMat = mat(0x77694f, 0.9, 0x1a1408, 0.2); terraceBandMat.side = THREE.DoubleSide; terraceBandMat.vertexColors = true;
    function wedgeGround(rIn, rOut, a0, a1, m, name) {
      // Round 5: finer grid + per-vertex tint (mowing stripes across the
      // wedge + radial tone drift) so the lawn base carries visible
      // ground detail at the widest day zoom instead of flat green.
      // Vertex colours multiply the material colour; geometry only.
      var rSteps = 6, aSteps = 20, pos = [], col = [], idx = [];
      for (var ri = 0; ri <= rSteps; ri++) {
        var r = rIn + (rOut - rIn) * ri / rSteps;
        for (var ai = 0; ai <= aSteps; ai++) {
          var a = a0 + (a1 - a0) * ai / aSteps;
          var x = Math.cos(a) * r, z = Math.sin(a) * r;
          pos.push(x, groundY(x, z) + 0.28, z);
          var stripe = (Math.floor(ai / 2) % 2 === 0) ? 1.0 : 0.82;
          var tone = 0.9 + 0.1 * Math.sin(r * 0.011 + ai * 1.7);
          var v = stripe * tone;
          col.push(v, v, v);
        }
      }
      for (var rj = 0; rj < rSteps; rj++) for (var aj = 0; aj < aSteps; aj++) {
        var v0 = rj * (aSteps + 1) + aj, v1 = v0 + 1, v2 = v0 + aSteps + 1, v3 = v2 + 1;
        idx.push(v0, v2, v1, v1, v2, v3);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      var mesh = new THREE.Mesh(geo, m || lawnMat);
      mesh.receiveShadow = true; mesh.name = name || 'band-wedge-ground';
      stats.wedges = (stats.wedges || 0) + 1;
      return add(mesh);
    }
    function hedgeRun(a, b) {
      var dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      var mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      // Instanced (2026-12-07 draw-call pass): every hedge is the same box
      // (3.4 x 3.2 x len, Y-rotated, shared hedgeMat) — collect the transform
      // and flush one InstancedMesh at the end of the build instead of a Mesh
      // per segment. Position/rotation/scale reproduce the old mesh exactly.
      hedgeSpots.push({ x: mx, y: groundY(mx, mz) + 1.6, z: mz, rotY: Math.atan2(dx, dz), len: len });
      stats.hedges = (stats.hedges || 0) + 1;
    }
    // Hedge rings break at every road crossing (2026-12-04, owner circled
    // the intersection pads: roads must cross cleanly with nothing sitting
    // on them) — segments whose midpoint falls inside a connector or
    // boulevard crossing are skipped.
    function hedgeGap(a, r) {
      var halfW = 11 / r;
      for (var c = 0; c < 12; c++) {
        var ca = c / 12 * Math.PI * 2 + 0.13;
        var d = Math.abs(((a - ca) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        if (d < halfW) return true;
      }
      var db = Math.abs(((a - Math.PI / 2) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
      return db < 14 / r;
    }
    function hedgeRing(r) {
      var segs = 72, pts = [];
      for (var i = 0; i < segs; i++) { var a = i / segs * Math.PI * 2; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      for (var j = 0; j < pts.length; j++) {
        var segA0 = j / segs * Math.PI * 2, segA1 = (j + 1) / segs * Math.PI * 2;
        // skip any segment whose span touches a crossing, not just its midpoint
        if (hedgeGap(segA0, r) || hedgeGap((segA0 + segA1) / 2, r) || hedgeGap(segA1, r)) continue;
        hedgeRun(pts[j], pts[(j + 1) % pts.length]);
      }
    }
    // Hedge line along a radial road, split so it never crosses a ring road.
    function hedgeRadial(a, r0, r1, off, cuts) {
      var ux = Math.cos(a), uz = Math.sin(a), tx = -uz, tz = ux;
      var edges = [r0].concat(cuts.filter(function (c) { return c > r0 && c < r1; }), [r1]);
      for (var e = 0; e < edges.length - 1; e++) {
        var s0 = edges[e] + (e === 0 ? 0 : 12), s1 = edges[e + 1] - (e === edges.length - 2 ? 0 : 12);
        if (s1 - s0 < 8) continue;
        hedgeRun([ux * s0 + tx * off, uz * s0 + tz * off], [ux * s1 + tx * off, uz * s1 + tz * off]);
      }
    }
    function lampAt(x, z) {
      var y = groundY(x, z);
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 4.2, 6), mat(0x39414f, 0.9));
      post.position.set(x, y + 2.1, z); post.name = 'band-lamp-post'; add(post);
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.8));
      lamp.position.set(x, y + 4.4, z); lamp.name = 'band-lamp'; add(lamp);
      stats.lamps = (stats.lamps || 0) + 1;
    }
    function gardenBed(x, z, w, d, rot) {
      var bed = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), soilMat);
      bed.position.set(x, groundY(x, z) + 0.55, z); bed.rotation.y = rot || 0; add(bed);
      // slice-stacked planting: three shrinking green tiers read as layered foliage
      for (var t = 0; t < 3; t++) {
        var tier = new THREE.Mesh(new THREE.BoxGeometry(w * (0.92 - t * 0.16), 0.55, d * (0.88 - t * 0.15)), t === 2 ? mat(0x7fd069, 0.9) : leafMat);
        tier.position.set(x, groundY(x, z) + 1.25 + t * 0.5, z); tier.rotation.y = (rot || 0) + t * 0.06; add(tier);
      }
      stats.beds++;
    }
    // SliceStack-style canopy: thin horizontal slices stacked with shrinking radius —
    // layered foliage volume without a heavy mesh (original code, kit technique).
    function sliceCanopy(x, z, s) {
      var y0 = groundY(x, z);
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.7 * s, 1.0 * s, 7 * s, 8), mat(0x5a4230, 0.95));
      trunk.position.set(x, y0 + 3.5 * s, z); add(trunk);
      var tones = [0x2e7d3b, 0x3f9e4d, 0x55b45e, 0x7fd069];
      for (var i = 0; i < 7; i++) {
        var r = (7.5 - i * 0.85) * s;
        var slice = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, 0.9 * s, 14), mat(tones[Math.min(3, (i / 2) | 0)], 0.9));
        slice.position.set(x + Math.sin(i * 1.7) * 0.5 * s, y0 + (7 + i * 1.05) * s, z + Math.cos(i * 2.3) * 0.5 * s);
        slice.rotation.y = i * 0.35; add(slice);
      }
      stats.canopies++;
    }
    function box(x, y, z, w, h, d, m, rot) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z); if (rot) mesh.rotation.y = rot; mesh.castShadow = true; return add(mesh);
    }
    function ring(x, y, z, r, tube, m, flat) {
      var mesh = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 40), m);
      mesh.position.set(x, y, z); if (flat) mesh.rotation.x = Math.PI / 2; return add(mesh);
    }
    function signPlate(x, y, z, color, rot) {
      var plate = new THREE.Mesh(new THREE.BoxGeometry(16, 4.5, 0.6), mat(0x1b1526, 0.7, color, 0.35));
      plate.position.set(x, y, z); plate.rotation.y = rot || 0; return add(plate);
    }

    // ── GROUND POLISH (2026-11-30): plaza trim rings so the court ground
    // reads finished, not bare (Blender reference standard). Ground discs
    // removed 2026-12-04 (owner: weird circles outside the city).
    function trimRing(r, color, tube) {
      var m = new THREE.Mesh(new THREE.TorusGeometry(r, tube || 0.5, 8, 72), mat(0x222222, 0.55, color, 0.35));
      m.rotation.x = Math.PI / 2; m.position.set(0, groundY(0, 0) + 0.45, 0); m.name = 'court-trim-ring'; return add(m);
    }
    trimRing(plan.ringR - 6, 0xffcf4a); trimRing(plan.ringR + 6, 0x1fd6c4);

    // civic court ring path (segmented) + spokes centre→wing→district
    var ringPts = [];
    for (var i = 0; i < 36; i++) { var a = i / 36 * Math.PI * 2; ringPts.push([Math.cos(a) * plan.ringR, Math.sin(a) * plan.ringR]); }
    for (var j = 0; j < ringPts.length; j++) pathStrip(ringPts[j], ringPts[(j + 1) % ringPts.length], 7);
    // No court-heart disc: the marketplace floor (r=90) already covers the
    // centre, and the duplicate disc under it read as a stray white centre.

    // ── INNER-CITY ENTRANCE (2026-12-04): south boulevard + gateway ────────
    // Boulevard from inside the civic ring out through the gateway on the
    // core apron, twin pylons with gold caps, a beam + crest, threshold
    // steps, lanterns and flanking gardens. Visual only; no colliders, the
    // boulevard stays walkable end to end.
    (function buildEntrance() {
      // GRAND GATEWAY (2026-12-04 correction, owner: entrance must be grander,
      // sleeker, more detailed): taller tapered pylons with light strips and
      // finials, a double beam + arch crest, wing walls, banners mounted on
      // the pylons (never over the boulevard), wider threshold steps.
      var E = plan.entrance, gz = E.gatewayZ, gy = groundY(0, gz);
      var stone = mat(0x39414f, 0.9), stoneLight = mat(0x8f8a80, 0.9), goldM = mat(0xe8c45c, 0.5, 0xe8c45c, 0.25);
      var boulevard = pathStrip(E.boulevard[0], E.boulevard[1], 14, plazaMat);
      boulevard.name = 'inner-city-boulevard';
      [-1, 1].forEach(function (s) {
        var edge = pathStrip([s * 7.6, E.boulevard[0][1]], [s * 7.6, E.boulevard[1][1]], 0.8, goldM);
        edge.name = 'inner-city-boulevard-edge';
      });
      // No gateway apron pad (2026-12-04): the boulevard itself runs
      // continuous through the gateway; market stalls line the boulevard
      // (the only stalls in the band), hedges edge it end to end.
      [-1, 1].forEach(function (s) {
        // boulevard hedges break where ring roads cross the boulevard
        [[540, 558], [582, 678]].forEach(function (seg) { hedgeRun([s * 10, seg[0]], [s * 10, seg[1]]); });
        [592, 632].forEach(function (sz) {
          var sx = s * 17, sy = groundY(sx, sz);
          var stall = box(sx, sy + 2, sz, 9, 4, 6, mat(0x8a5a33, 0.9), s > 0 ? Math.PI / 2 : -Math.PI / 2);
          stall.name = 'boulevard-market-stall';
          var roof = box(sx, sy + 5.2, sz, 10.5, 0.6, 7.5, mat(0xff7a18, 0.8), s > 0 ? Math.PI / 2 : -Math.PI / 2);
          roof.name = 'boulevard-market-stall-roof';
          stats.stalls = (stats.stalls || 0) + 1;
        });
      });
      [-1, 1].forEach(function (s) {
        var px = s * 17;
        var plinth = box(px, gy + 1.2, gz, 10, 2.4, 10, stoneLight); plinth.name = 'inner-city-gateway-plinth';
        var pylon = box(px, gy + 24, gz, 6.4, 46, 6.4, stone); pylon.name = 'inner-city-gateway-pylon';
        var inlay = box(px - s * 3.4, gy + 24, gz, 0.4, 38, 3, goldM); inlay.name = 'inner-city-gateway-inlay';
        var strip = box(px, gy + 24, gz + 3.3, 0.5, 40, 0.3, mat(0xffe9a8, 0.4, 0xffe9a8, 0.7)); strip.name = 'inner-city-gateway-light-strip';
        var cap = box(px, gy + 47.8, gz, 7.4, 1.6, 7.4, goldM); cap.name = 'inner-city-gateway-cap';
        var finial = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), goldM);
        finial.position.set(px, gy + 50, gz); finial.name = 'inner-city-gateway-finial'; add(finial);
        var wing = box(px + s * 8, gy + 7, gz, 9, 14, 3.4, stone); wing.name = 'inner-city-gateway-wing';
        var banner = box(px, gy + 33, gz + 3.4, 5.4, 12, 0.3, mat(0x0e5c3a, 0.85)); banner.name = 'inner-city-gateway-banner';
        hedgeRun([s * 26, gz - 14], [s * 26, gz + 20]);
      });
      var beam = box(0, gy + 45, gz, 47, 3.6, 4, stone); beam.name = 'inner-city-gateway-beam';
      var beam2 = box(0, gy + 40.5, gz, 40, 1.6, 3, goldM); beam2.name = 'inner-city-gateway-beam';
      var arch = ring(0, gy + 45, gz, 7.5, 0.6, goldM, false); arch.name = 'inner-city-gateway-arch';
      var crest = ring(0, gy + 45, gz, 4.2, 0.45, goldM, false); crest.name = 'inner-city-gateway-crest';
      signPlate(0, gy + 36.5, gz + 2.6, 0xffcf4a, 0);
      [[3, 0.18], [1, 0.36], [-1, 0.54]].forEach(function (st) {
        var step = box(0, gy + st[1] / 2, gz + st[0] * 2, 36, st[1], 3.4, mat(0xa79b83, 0.9));
        step.name = 'inner-city-gateway-step';
      });
      [-60, -40, -20, 20, 40, 60].forEach(function (dz) {
        [-1, 1].forEach(function (s) {
          var lx = s * 11, lz = gz + dz, ly = groundY(lx, lz);
          var post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 3.4, 6), stone);
          post.position.set(lx, ly + 1.7, lz); post.name = 'inner-city-gateway-lantern-post'; add(post);
          var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.8));
          lamp.position.set(lx, ly + 3.6, lz); lamp.name = 'inner-city-gateway-lantern'; add(lamp);
        });
      });
      stats.entrance = 1; stats.entranceGrand = 1;
    })();

    // pond (new piece, same material family as city fountain ponds) + rim + garden ring
    var pondY = groundY(plan.pond.x, plan.pond.z);
    var pondMesh = new THREE.Mesh(new THREE.CylinderGeometry(plan.pond.r, plan.pond.r, 0.5, 28),
      new THREE.MeshStandardMaterial({ color: 0x1e7f8c, roughness: 0.15, metalness: 0, emissive: 0x0a3d46, emissiveIntensity: 0.6 }));
    pondMesh.name = 'civic-court-pond'; pondMesh.position.set(plan.pond.x, pondY + 0.26, plan.pond.z); add(pondMesh);
    ring(plan.pond.x, pondY + 0.5, plan.pond.z, plan.pond.r + 1.5, 0.8, mat(0xc9cfd6, 0.6), true);
    colliders.push({ cx: plan.pond.x, cz: plan.pond.z, r: plan.pond.r + 2 });
    for (var pb = 0; pb < 6; pb++) {
      var pa = pb / 6 * Math.PI * 2 + 0.4;
      gardenBed(plan.pond.x + Math.cos(pa) * (plan.pond.r + 12), plan.pond.z + Math.sin(pa) * (plan.pond.r + 12), 14, 6, -pa);
      sliceCanopy(plan.pond.x + Math.cos(pa + 0.5) * (plan.pond.r + 26), plan.pond.z + Math.sin(pa + 0.5) * (plan.pond.r + 26), 1.15);
    }
    // court ring canopies removed 2026-12-04 (owner: green dot markers
    // outside the centre read as clutter, not trees, at city zoom).

    // ── CITY LOOK (2026-12-04, owner reference image): water ring/canal
    // around the centre buildings, market stalls along the ring road,
    // dense tree cover in the wedges, lit gateway arches at the spoke
    // entrances, warm lamps. Everything stays off the road crossings:
    // canal segments break at every spoke (bridged decks cross it),
    // stalls and trees sit inside the wedges, arch pylons stand beside
    // the roads with the beam over them.
    (function buildCityLook() {
      var canalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, emissive: 0x083f4d, emissiveIntensity: 0.52, side: THREE.DoubleSide, vertexColors: true });
      var rimMat = mat(0xe8c45c, 0.5, 0xe8c45c, 0.3); rimMat.side = THREE.DoubleSide;
      function canalSeg(rIn, rOut, a0, a1, m, name, yOff) {
        var rSteps = 6, aSteps = 18, pos = [], idx = [];
        for (var ri = 0; ri <= rSteps; ri++) {
          var r = rIn + (rOut - rIn) * ri / rSteps;
          for (var ai = 0; ai <= aSteps; ai++) {
            var a = a0 + (a1 - a0) * ai / aSteps;
            var x = Math.cos(a) * r, z = Math.sin(a) * r;
            pos.push(x, groundY(x, z) + (yOff == null ? 0.34 : yOff), z);
          }
        }
        for (var rj = 0; rj < rSteps; rj++) for (var aj = 0; aj < aSteps; aj++) {
          var v0 = rj * (aSteps + 1) + aj, v1 = v0 + 1, v2 = v0 + aSteps + 1, v3 = v2 + 1;
          idx.push(v0, v2, v1, v1, v2, v3);
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        if (name === 'centre-canal-water') {
          // Water read (2026-12-05 trees/water/boats): a real bank-to-
          // channel depth ramp — bright teal at both rims, deep teal at
          // mid-channel — with a faint angular shimmer baked into the
          // vertex tint so the ring reads as lit water, not a flat band.
          var col = [];
          for (var cri = 0; cri <= rSteps; cri++) {
            var depthK = Math.pow(Math.sin(Math.PI * cri / rSteps), 0.65);
            for (var cai = 0; cai <= aSteps; cai++) {
              var shimmer = 0.012 * Math.sin(cai * 1.7 + cri * 0.9);
              col.push(0.045 - 0.035 * depthK, 0.38 - 0.25 * depthK + shimmer, 0.42 - 0.22 * depthK + shimmer);
            }
          }
          geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        }
        geo.setIndex(idx); geo.computeVertexNormals();
        var mesh = new THREE.Mesh(geo, m);
        mesh.name = name; mesh.receiveShadow = true;
        return add(mesh);
      }
      var C = plan.canal;
      stats.canalSegs = 0; stats.ringStalls = 0; stats.wedgeTrees = 0; stats.arches = 0;
      stats.wedgePlanting = 0; stats.wedgeDrifts = 0; stats.apronProps = 0; stats.apronStalls = 0; stats.apronLanterns = 0;
      var stallRoofs = [0xff7a18, 0x1fd6c4, 0xd94fd9, 0xffcf4a];
      var apronMat = mat(0x6b5d49, 0.92, 0x1c1408, 0.25); apronMat.side = THREE.DoubleSide;
      var seed = 1234567;
      function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
      var treeSpots = [];
      var plantingSpots = [];
      var driftSpots = [];
      var beadSpots = [];
      var glintSpots = [];
      var boatSpots = [];
      stats.stallDetail = 0; stats.canalBeads = 0; stats.archDetail = 0; stats.canalGlints = 0; stats.canalBoats = 0; stats.canalBoatMooring = 0;
      // Stall micro-dressing (2026-12-05 detail): corner posts, front
      // counter, goods crates + jars, awning valance and a lantern string
      // so stalls read as dressed market stalls at close zoom, not plain
      // boxes. Front faces the water (radially inward).
      var goodsTones = [0xd94f30, 0xffcf4a, 0x3f9e4d, 0xd94fd9, 0x1fd6c4];
      function dressStall(cx, cy, cz, sa, w, h, d, roofTone, gi) {
        var ux3 = Math.cos(sa), uz3 = Math.sin(sa), tx3 = -uz3, tz3 = ux3;
        var rot3 = -sa + Math.PI / 2;
        function at(dx, dzr, y) { return [cx + tx3 * dx + ux3 * dzr, y, cz + tz3 * dx + uz3 * dzr]; }
        var postM = mat(0x5a4230, 0.9);
        [[-w / 2 + 0.8, -d / 2 + 0.8], [w / 2 - 0.8, -d / 2 + 0.8], [-w / 2 + 0.8, d / 2 - 0.8], [w / 2 - 0.8, d / 2 - 0.8]].forEach(function (pc) {
          var pp = at(pc[0], pc[1], cy + h * 0.62);
          var post = box(pp[0], pp[1], pp[2], 0.9, h * 1.24, 0.9, postM, rot3); post.name = 'market-stall-post'; stats.stallDetail++;
        });
        // Front curtain strips break the plain body slab behind the
        // counter (2026-12-05 detail).
        for (var c2 = 0; c2 < 5; c2++) {
          var fp = at(-w * 0.4 + c2 * w * 0.2, -d / 2 - 0.15, cy + h * 0.78);
          var curtain = box(fp[0], fp[1], fp[2], w * 0.16, h * 0.4, 0.4, mat(c2 % 2 ? roofTone : 0xf3e5c3, 0.85, roofTone, 0.08), rot3);
          curtain.name = 'market-stall-curtain'; stats.stallDetail++;
        }
        var cp = at(0, -d / 2 - 0.7, cy + h * 0.42);
        var counter = box(cp[0], cp[1], cp[2], w * 0.92, 0.8, 2.2, mat(0xa97c50, 0.85), rot3); counter.name = 'market-stall-counter'; stats.stallDetail++;
        for (var g = 0; g < 3; g++) {
          var gp = at(-w * 0.28 + g * w * 0.28, -d / 2 - 0.7, cy + h * 0.42 + 1.5);
          var crate = box(gp[0], gp[1], gp[2], 3.4, 2.2, 2.6, mat(goodsTones[(gi + g) % goodsTones.length], 0.85, goodsTones[(gi + g) % goodsTones.length], 0.12), rot3 + g * 0.12);
          crate.name = 'market-stall-goods'; stats.stallDetail++;
        }
        for (var j = 0; j < 4; j++) {
          var jp = at(-w * 0.36 + j * w * 0.24, -d / 2 + 1.8, cy + h * 0.55);
          var jar = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 6), mat(goodsTones[(gi + j + 2) % goodsTones.length], 0.6, goodsTones[(gi + j + 2) % goodsTones.length], 0.18));
          jar.position.set(jp[0], jp[1], jp[2]); jar.name = 'market-stall-jar'; add(jar); stats.stallDetail++;
        }
        // Back slats + roof ridge so the stall reads finished from the
        // ring road too, not a plain brown box (2026-12-05 detail).
        for (var s2 = 0; s2 < 4; s2++) {
          var bp = at(-w * 0.36 + s2 * w * 0.24, d / 2 + 0.25, cy + h * 0.5);
          var slat = box(bp[0], bp[1], bp[2], 1.1, h * 0.92, 0.5, mat(0x6b4a2f, 0.9), rot3); slat.name = 'market-stall-back-slat'; stats.stallDetail++;
        }
        var rp = at(0, 0, cy + h + 2.6);
        var ridge = box(rp[0], rp[1], rp[2], w + 3.4, 0.9, 1.6, mat(roofTone, 0.8, roofTone, 0.25), rot3); ridge.name = 'market-stall-ridge'; stats.stallDetail++;
        var vp = at(0, -d / 2 - 1.6, cy + h + 1.2);
        var valance = box(vp[0], vp[1], vp[2], w + 3, 1.6, 0.5, mat(roofTone, 0.8, roofTone, 0.3), rot3); valance.name = 'market-stall-valance'; stats.stallDetail++;
        for (var l = 0; l < 3; l++) {
          var lp = at(-w * 0.3 + l * w * 0.3, -d / 2 - 1.6, cy + h - 0.6);
          var bead = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95));
          bead.position.set(lp[0], lp[1], lp[2]); bead.name = 'market-stall-lantern-string'; add(bead); stats.stallDetail++;
        }
      }
      for (var wnd2 = 0; wnd2 < plan.midBand.connectors; wnd2++) {
        var ca = wnd2 / plan.midBand.connectors * Math.PI * 2 + 0.13;
        var a0 = ca + 0.055, a1 = ca + Math.PI * 2 / plan.midBand.connectors - 0.055;
        // finished stone apron inside the water ring (marketplace floor
        // covers r<90; the apron carries the court ground out to the canal)
        canalSeg(90, C.rIn - 3, a0, a1, apronMat, 'centre-court-apron', 0.30);
        canalSeg(C.rIn, C.rOut, a0, a1, canalMat, 'centre-canal-water', 0.46); stats.canalSegs++;
        canalSeg(C.rIn - 3, C.rIn, a0, a1, rimMat, 'centre-canal-rim', 0.54);
        canalSeg(C.rOut, C.rOut + 3, a0, a1, rimMat, 'centre-canal-rim', 0.54);
        // Rim light beads (2026-12-05 detail): warm points along both
        // banks so the water edge trims and glows at night like the
        // reference; instanced after the loop.
        for (var ba = a0 + 0.02; ba < a1; ba += 0.045) {
          beadSpots.push([Math.cos(ba) * (C.rIn - 1.5), Math.sin(ba) * (C.rIn - 1.5)]);
          beadSpots.push([Math.cos(ba) * (C.rOut + 1.5), Math.sin(ba) * (C.rOut + 1.5)]);
        }
        // Water glints + moored canal boats (2026-12-05 trees/water/boats):
        // short bright dashes ride the channel centre so the surface
        // sparkles at night; two lantern boats moor per segment, clear
        // of the spoke bridges at both ends.
        for (var ga = a0 + 0.05; ga < a1 - 0.03; ga += 0.09) {
          var gr = (C.rIn + C.rOut) / 2 + Math.sin(ga * 37.0) * 7;
          glintSpots.push([Math.cos(ga) * gr, Math.sin(ga) * gr, ga, 0.7 + ((Math.sin(ga * 91.0) * 0.5 + 0.5) * 0.7)]);
        }
        [0.30, 0.68].forEach(function (bf, bi2) {
          var bang = a0 + (a1 - a0) * bf;
          var side = (wnd2 + bi2) % 2 ? 1 : -1;
          var brad = side > 0 ? C.rOut - 9 : C.rIn + 9;
          boatSpots.push([Math.cos(bang) * brad, Math.sin(bang) * brad, bang, side]);
          stats.canalBoats++;
        });
        lampAt(Math.cos(a0 + (a1 - a0) / 3) * (C.rOut + 9), Math.sin(a0 + (a1 - a0) / 3) * (C.rOut + 9));
        lampAt(Math.cos(a0 + (a1 - a0) * 2 / 3) * (C.rOut + 9), Math.sin(a0 + (a1 - a0) * 2 / 3) * (C.rOut + 9));
        // Arched bridge where the spoke crosses the canal (2026-12-05):
        // segmented deck rising over the water so canal boats pass UNDER
        // it; walkable floor corridors registered per profile span so
        // walkers climb the arch instead of sinking through it.
        var ux2 = Math.cos(ca), uz2 = Math.sin(ca);
        var tx2 = -uz2, tz2 = ux2;
        var br0 = C.rIn - 10, br1 = C.rOut + 18, bSegs = 11;
        var railMat = mat(0x8a6a3d, 0.85);
        for (var bs4 = 0; bs4 < bSegs; bs4++) {
          var sr0 = br0 + (br1 - br0) * bs4 / bSegs, sr1 = br0 + (br1 - br0) * (bs4 + 1) / bSegs;
          var srm = (sr0 + sr1) / 2;
          var sy0 = groundY(ux2 * sr0, uz2 * sr0) + canalBridgeDeckY(C, sr0);
          var sy1 = groundY(ux2 * sr1, uz2 * sr1) + canalBridgeDeckY(C, sr1);
          var segLen = Math.hypot(sr1 - sr0, sy1 - sy0);
          var deck = new THREE.Mesh(new THREE.BoxGeometry(12, CANAL_BRIDGE.thickness, segLen + 0.5), plazaMat);
          deck.position.set(ux2 * srm, (sy0 + sy1) / 2 - CANAL_BRIDGE.thickness / 2, uz2 * srm);
          deck.rotation.order = 'YXZ';
          deck.rotation.y = Math.atan2(ux2, uz2);
          deck.rotation.x = -Math.atan2(sy1 - sy0, sr1 - sr0);
          deck.name = 'centre-canal-bridge'; deck.receiveShadow = true; deck.castShadow = true;
          add(deck);
          [-5.6, 5.6].forEach(function (lo) {
            var rail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, segLen + 0.5), railMat);
            rail.position.set(ux2 * srm + tx2 * lo, (sy0 + sy1) / 2 + 0.45, uz2 * srm + tz2 * lo);
            rail.rotation.order = 'YXZ';
            rail.rotation.y = Math.atan2(ux2, uz2);
            rail.rotation.x = deck.rotation.x;
            rail.name = 'centre-canal-bridge-rail'; rail.castShadow = true;
            add(rail);
          });
        }
        [C.rIn - 4, C.rOut + 4].forEach(function (ar2) {
          var ab = box(ux2 * ar2, groundY(ux2 * ar2, uz2 * ar2) + 1.6, uz2 * ar2, 13, 3.6, 3.4, mat(0x77694f, 0.9), -ca + Math.PI / 2);
          ab.name = 'centre-canal-bridge-abutment';
        });
        if (root.addWorldBridge) {
          var profR = [br0, C.rIn + 8, (C.rIn + C.rOut) / 2, C.rOut - 8, br1];
          for (var bp2 = 0; bp2 < profR.length - 1; bp2++) {
            var pa2 = profR[bp2], pb2 = profR[bp2 + 1];
            root.addWorldBridge(
              ux2 * pa2, uz2 * pa2, groundY(ux2 * pa2, uz2 * pa2) + canalBridgeDeckY(C, pa2),
              ux2 * pb2, uz2 * pb2, groundY(ux2 * pb2, uz2 * pb2) + canalBridgeDeckY(C, pb2), 5.6);
          }
        }
        stats.canalBridges = (stats.canalBridges || 0) + 1;
        // market stalls between the water and the court ring road, facing the water
        [-0.11, 0, 0.11].forEach(function (off, si) {
          var sa = (a0 + a1) / 2 + off, sr = C.rOut + 22;
          var sx2 = Math.cos(sa) * sr, sz2 = Math.sin(sa) * sr, sy2 = groundY(sx2, sz2);
          var stall = box(sx2, sy2 + 3.5, sz2, 22, 7, 12, mat(0x8a5a33, 0.9, 0xff9a3c, 0.12), -sa + Math.PI / 2);
          stall.name = 'ring-market-stall';
          var roof = box(sx2, sy2 + 8.8, sz2, 25, 1.1, 15, mat(stallRoofs[(wnd2 + si) % stallRoofs.length], 0.8, stallRoofs[(wnd2 + si) % stallRoofs.length], 0.22), -sa + Math.PI / 2);
          roof.name = 'ring-market-stall-roof';
          var slamp = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.9));
          slamp.position.set(sx2 - Math.cos(sa) * 7, sy2 + 7.4, sz2 - Math.sin(sa) * 7); slamp.name = 'ring-market-stall-lantern'; add(slamp);
          dressStall(sx2, sy2, sz2, sa, 22, 7, 12, stallRoofs[(wnd2 + si) % stallRoofs.length], wnd2 * 3 + si);
          stats.ringStalls++;
        });
        lampAt(Math.cos((a0 + a1) / 2) * (C.rOut + 10), Math.sin((a0 + a1) / 2) * (C.rOut + 10));
        // court-apron market dressing (2026-12-04 round 2): planters,
        // benches and crate stacks on the apron inside the canal at the
        // wedge mid-angle, clear of spoke paths, bridges and crossings.
        var midA = (a0 + a1) / 2, apronR = C.rIn - 34;
        [-0.085, 0.085].forEach(function (po) {
          var pa = midA + po, px3 = Math.cos(pa) * apronR, pz3 = Math.sin(pa) * apronR, py3 = groundY(px3, pz3);
          var planter = box(px3, py3 + 2.4, pz3, 26, 4.8, 7, mat(0x7a5a38, 0.9), -pa + Math.PI / 2);
          planter.name = 'court-apron-planter';
          var green = box(px3, py3 + 5.8, pz3, 24, 2.4, 6, mat(0x2f7d3e, 0.9), -pa + Math.PI / 2);
          green.name = 'court-apron-planter-green';
          stats.apronProps += 2;
        });
        var bx3 = Math.cos(midA) * apronR, bz3 = Math.sin(midA) * apronR, by3 = groundY(bx3, bz3);
        var bench = box(bx3, by3 + 1.8, bz3, 20, 1.6, 4.6, mat(0x6b4a2f, 0.9), -midA + Math.PI / 2);
        bench.name = 'court-apron-bench'; stats.apronProps++;
        var cx3 = Math.cos(midA) * (apronR - 26), cz3 = Math.sin(midA) * (apronR - 26), cy3 = groundY(cx3, cz3);
        var crate1 = box(cx3, cy3 + 3.4, cz3, 10, 6.8, 10, mat(0x8a5a33, 0.9), -midA);
        crate1.name = 'court-apron-crate';
        var crate2 = box(cx3 + 2, cy3 + 9.4, cz3 - 1.4, 7.4, 5.2, 7.4, mat(0x9a6a3d, 0.9), -midA + 0.3);
        crate2.name = 'court-apron-crate'; stats.apronProps += 2;
        lampAt(Math.cos(midA) * (C.rIn - 14), Math.sin(midA) * (C.rIn - 14));
        // apron market cluster (2026-12-04 round 3): full-size stalls on
        // the apron inside the canal so the foreground reads at the
        // reference angle. Stalls sit at the wedge mid-angle ±0.06 rad,
        // clear of spoke paths, bridges, crossings and building
        // footprints; lantern poles flank the planters.
        [-0.06, 0.06].forEach(function (so, si2) {
          var sa2 = midA + so, sr2 = apronR - 18;
          var sx3 = Math.cos(sa2) * sr2, sz3 = Math.sin(sa2) * sr2, sy3 = groundY(sx3, sz3);
          var astall = box(sx3, sy3 + 4.5, sz3, 30, 9, 16, mat(0x8a5a33, 0.9, 0xff9a3c, 0.14), -sa2 + Math.PI / 2);
          astall.name = 'apron-market-stall';
          var aroof = box(sx3, sy3 + 11.4, sz3, 34, 1.4, 19, mat(stallRoofs[(wnd2 + si2 + 1) % stallRoofs.length], 0.8, stallRoofs[(wnd2 + si2 + 1) % stallRoofs.length], 0.24), -sa2 + Math.PI / 2);
          aroof.name = 'apron-market-stall-roof';
          var alamp = new THREE.Mesh(new THREE.SphereGeometry(2, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95));
          alamp.position.set(sx3 - Math.cos(sa2) * 9, sy3 + 9.6, sz3 - Math.sin(sa2) * 9); alamp.name = 'apron-market-stall-lantern'; add(alamp);
          dressStall(sx3, sy3, sz3, sa2, 30, 9, 16, stallRoofs[(wnd2 + si2 + 1) % stallRoofs.length], wnd2 * 2 + si2 + 5);
          stats.apronStalls++; stats.apronProps += 3;
        });
        var fore = Math.sin(midA) > 0;
        [-0.14, 0.14].forEach(function (lo) {
          var la3 = midA + lo, lr3 = apronR - 6;
          var lx3 = Math.cos(la3) * lr3, lz3 = Math.sin(la3) * lr3, ly3 = groundY(lx3, lz3);
          var poleH = fore ? 17 : 13;
          var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, poleH, 6), mat(0x39414f, 0.9));
          pole.position.set(lx3, ly3 + poleH / 2, lz3); pole.name = 'apron-lantern-pole'; add(pole);
          var globe = new THREE.Mesh(new THREE.SphereGeometry(fore ? 2.6 : 2, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95));
          globe.position.set(lx3, ly3 + poleH + 1.6, lz3); globe.name = 'apron-lantern'; add(globe);
          stats.apronLanterns++; stats.apronProps += 2;
        });
        // dense tree cover inside the wedge, clear of every ring road
        // (radii sit between the court ring, band rings and mid-band rings)
        [640, 760, 940, 1240, 1500, 1850].forEach(function (tr2) {
          for (var tk = 0; tk < 10; tk++) {   // 2026-12-05: denser groves toward the reference tree mass
            var ta = (a0 + a1) / 2 + (rnd() - 0.5) * 0.20;
            var trr = tr2 + (rnd() - 0.5) * 36;
            treeSpots.push([Math.cos(ta) * trr, Math.sin(ta) * trr, 2.4 + rnd() * 3.0]);
            stats.wedgeTrees++;
          }
        });
        // wedge garden planting (2026-12-04 round 2; round 3 raised
        // height + density): shrub + flower clusters between the ring
        // roads so day wedges read planted, not flat lawn. Radii sit
        // mid-band, clear of every road ring; jitter stays inside the
        // wedge, clear of the spoke paths.
        [660, 760, 940, 1240, 1400, 1750, 1950].forEach(function (pr2) {
          for (var pk = 0; pk < 9; pk++) {
            var pa2 = (a0 + a1) / 2 + (rnd() - 0.5) * 0.34;
            var prr = pr2 + (rnd() - 0.5) * 24;
            plantingSpots.push([Math.cos(pa2) * prr, Math.sin(pa2) * prr, 1.4 + rnd() * 1.2, rnd()]);
            stats.wedgePlanting++;
          }
        });
        // wedge planting drifts (2026-12-04 round 4): broad tangential
        // shrub masses between the ring roads so the lawn base reads
        // finished at the widest day zoom, not flat green. Elongated
        // instanced masses, never discs/dots; jitter stays inside the
        // wedge, clear of spoke paths and crossings.
        [730, 960, 1210, 1460, 1760, 1960, 2090].forEach(function (dr2) {
          for (var dk = 0; dk < 7; dk++) {   // round 5: denser drifts so planting structure reads at world zoom
            var da2 = (a0 + a1) / 2 + (rnd() - 0.5) * 0.30;
            var drr = dr2 + (rnd() - 0.5) * 28;
            driftSpots.push([Math.cos(da2) * drr, Math.sin(da2) * drr, da2, rnd()]);
            stats.wedgeDrifts++;
          }
        });
        // lit gateway arch at the spoke entrance, just outside the canal
        // bridge and clear of the court ring crossing: pylons beside the road
        var archR = C.rOut + 16;
        var ax2 = Math.cos(ca) * archR, az2 = Math.sin(ca) * archR;
        var tx2 = -uz2, tz2 = ux2;
        var stone2 = mat(0x39414f, 0.9), gold2 = mat(0xe8c45c, 0.5, 0xe8c45c, 0.3);
        [-1, 1].forEach(function (s2) {
          var px2 = ax2 + tx2 * s2 * 11, pz2 = az2 + tz2 * s2 * 11, py2 = groundY(px2, pz2);
          var pylon = box(px2, py2 + 11, pz2, 3.4, 22, 3.4, stone2, -ca); pylon.name = 'spoke-gateway-pylon';
          var cap2 = box(px2, py2 + 22.6, pz2, 4.4, 1.2, 4.4, gold2, -ca); cap2.name = 'spoke-gateway-cap';
          var lamp2 = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.9));
          lamp2.position.set(px2, py2 + 24, pz2); lamp2.name = 'spoke-gateway-lantern'; add(lamp2);
          // Arch ornament (2026-12-05 detail): lit panel inset, gold
          // vertical trim and a base plinth so pylons read finished at
          // close zoom, not plain stone boxes.
          var panel = box(px2 - ux2 * 1.85, py2 + 12, pz2 - uz2 * 1.85, 2.2, 13, 0.35, mat(0x8a93a6, 0.7, 0xffe9a8, 0.18), -ca); panel.name = 'spoke-gateway-panel'; stats.archDetail++;
          var trim = box(px2 - ux2 * 1.95, py2 + 12, pz2 - uz2 * 1.95, 0.5, 15, 0.3, gold2, -ca); trim.name = 'spoke-gateway-trim'; stats.archDetail++;
          var plinth = box(px2, py2 + 1.1, pz2, 5.2, 2.2, 5.2, mat(0x2c3342, 0.9), -ca); plinth.name = 'spoke-gateway-plinth'; stats.archDetail++;
        });
        // Hanging lanterns + banners under the beam (2026-12-05 detail).
        [-7, 0, 7].forEach(function (ho) {
          var hx = ax2 + tx2 * ho, hz = az2 + tz2 * ho;
          var hl = new THREE.Mesh(new THREE.SphereGeometry(0.85, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95));
          hl.position.set(hx, groundY(ax2, az2) + 18.6, hz); hl.name = 'spoke-gateway-hanging-lantern'; add(hl); stats.archDetail++;
        });
        [-4.2, 4.2].forEach(function (bo) {
          var bnr = box(ax2 + tx2 * bo, groundY(ax2, az2) + 16.4, az2 + tz2 * bo, 3.6, 5.4, 0.3, mat(0x14532d, 0.85, 0xe8c45c, 0.12), -ca + Math.PI / 2);
          bnr.name = 'spoke-gateway-banner'; stats.archDetail++;
        });
        var beam3 = box(ax2, groundY(ax2, az2) + 21, az2, 26, 2.2, 3, stone2, -ca + Math.PI / 2); beam3.name = 'spoke-gateway-beam';
        var archRing = ring(ax2, groundY(ax2, az2) + 21, az2, 4.5, 0.4, gold2, false); archRing.name = 'spoke-gateway-arch';
        archRing.rotation.y = -ca + Math.PI / 2;
        stats.arches++;
      }
      if (beadSpots.length) {
        var bd = new THREE.Object3D();
        var beadIM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95), beadSpots.length);
        beadIM.name = 'centre-canal-rim-bead';
        beadSpots.forEach(function (bs, bi) {
          bd.rotation.set(0, 0, 0); bd.scale.set(1, 1, 1);
          bd.position.set(bs[0], groundY(bs[0], bs[1]) + 1.1, bs[1]); bd.updateMatrix(); beadIM.setMatrixAt(bi, bd.matrix);
        });
        beadIM.instanceMatrix.needsUpdate = true; add(beadIM);
        stats.canalBeads = beadSpots.length;
      }
      if (glintSpots.length) {
        var gd = new THREE.Object3D();
        var glintIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.09, 9), mat(0x9ff4e8, 0.25, 0x54e0cc, 0.85), glintSpots.length);
        glintIM.name = 'centre-canal-water-glint';
        glintSpots.forEach(function (gs, gi2) {
          gd.rotation.set(0, -gs[2], 0); gd.scale.set(1, 1, gs[3]);
          gd.position.set(gs[0], groundY(gs[0], gs[1]) + 0.62, gs[1]); gd.updateMatrix(); glintIM.setMatrixAt(gi2, gd.matrix);
        });
        glintIM.instanceMatrix.needsUpdate = true; add(glintIM);
        stats.canalGlints = glintSpots.length;
      }
      // Moored canal boats (2026-12-05): instanced hull/bow/deck/mast/
      // sail/lantern/wake/plank/bollard — hulls sit at the canal
      // waterline with draft below it, lanterns lit for the night read.
      if (boatSpots.length) {
        var boatBase = new THREE.Object3D(), boatLocal = new THREE.Object3D(), boatM = new THREE.Matrix4();
        function boatPart(geo, m, name, per) {
          var im = new THREE.InstancedMesh(geo, m, boatSpots.length * (per || 1));
          im.name = name; add(im); return im;
        }
        function boatSet(im, bi3, lx, ly, lz, sx, sy, sz, extraYaw, pitch) {
          var bs = boatSpots[bi3];
          boatBase.rotation.set(0, -bs[2], 0); boatBase.scale.set(1, 1, 1);
          boatBase.position.set(bs[0], groundY(bs[0], bs[1]) + 0.46, bs[1]); boatBase.updateMatrix();
          boatLocal.rotation.set(0, extraYaw || 0, pitch || 0); boatLocal.scale.set(sx, sy, sz);
          boatLocal.position.set(lx, ly, lz); boatLocal.updateMatrix();
          boatM.multiplyMatrices(boatBase.matrix, boatLocal.matrix);
          im.setMatrixAt(bi3, boatM);
        }
        var hullIM = boatPart(new THREE.BoxGeometry(5.2, 1.7, 16), mat(0x5d3f28, 0.85), 'centre-canal-boat-hull');
        var bowGeo = new THREE.ConeGeometry(2.6, 5, 4); bowGeo.rotateX(Math.PI / 2); bowGeo.rotateY(Math.PI / 4);
        var bowIM = boatPart(bowGeo, mat(0x4a3426, 0.85), 'centre-canal-boat-bow');
        var deckIM = boatPart(new THREE.BoxGeometry(4.4, 0.35, 13.5), mat(0xa97c50, 0.85), 'centre-canal-boat-deck');
        var trimIM = boatPart(new THREE.BoxGeometry(5.6, 0.35, 16.4), mat(0xe8c45c, 0.5, 0xe8c45c, 0.22), 'centre-canal-boat-trim');
        var mastIM = boatPart(new THREE.CylinderGeometry(0.18, 0.25, 13, 6), mat(0x6b4a2f, 0.9), 'centre-canal-boat-mast');
        var sailGeo = new THREE.PlaneGeometry(6.5, 8); sailGeo.rotateY(Math.PI / 2);
        var sailMat = mat(0xf3e5c3, 0.85, 0xffe9a8, 0.10); sailMat.side = THREE.DoubleSide;
        var sailIM = boatPart(sailGeo, sailMat, 'centre-canal-boat-sail');
        var boatLampIM = boatPart(new THREE.SphereGeometry(0.55, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95), 'centre-canal-boat-lantern', 2);
        var boatLampPostIM = boatPart(new THREE.CylinderGeometry(0.12, 0.16, 1, 6), mat(0x39414f, 0.9), 'centre-canal-boat-lantern-post', 2);
        var wakeGeo = new THREE.RingGeometry(3, 5.2, 20); wakeGeo.rotateX(-Math.PI / 2);
        var wakeIM = boatPart(wakeGeo, new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.30, depthWrite: false }), 'centre-canal-boat-wake');
        var plankIM = boatPart(new THREE.BoxGeometry(1, 0.3, 2), mat(0x8a5a33, 0.9), 'centre-canal-boat-plank');
        var bollardIM = boatPart(new THREE.CylinderGeometry(0.35, 0.45, 1.6, 6), mat(0x39414f, 0.9), 'centre-canal-boat-bollard');
        boatSpots.forEach(function (bs2, bi3) {
          boatSet(hullIM, bi3, 0, 0.55, 0, 1, 1, 1);
          boatSet(bowIM, bi3, 0, 0.55, 10.2, 1, 1, 1);
          boatSet(deckIM, bi3, 0, 1.5, -0.4, 1, 1, 1);
          boatSet(trimIM, bi3, 0, 1.68, 0, 1, 1, 1);
          boatSet(mastIM, bi3, 0, 7.6, -0.5, 1, 1, 1);
          boatSet(sailIM, bi3, 0, 7.2, -0.2, 1, 1, 1);
          boatSet(wakeIM, bi3, 0, 0.10, -1, 1, 1, 2.2);
          // Mooring (2026-12-05): gangplank slopes from the trim top to
          // the rim, bollard seats on the rim beside it, lantern posts
          // carry the lanterns — nothing floats at the waterline.
          var moor = canalBoatMooring(C, bs2, groundY); stats.canalBoatMooring++;
          boatSet(plankIM, bi3, moor.plank.x, moor.plank.y, moor.plank.z, moor.plank.length, 1, 1, 0, moor.plank.pitch);
          boatSet(bollardIM, bi3, moor.bollard.x, moor.bollard.y, moor.bollard.z, 1, 1, 1);
          // two lanterns per boat: bow + stern, each on its post
          [7.6, -7.4].forEach(function (lz2, li2) {
            var bs3 = boatSpots[bi3];
            boatBase.rotation.set(0, -bs3[2], 0); boatBase.scale.set(1, 1, 1);
            boatBase.position.set(bs3[0], groundY(bs3[0], bs3[1]) + 0.46, bs3[1]); boatBase.updateMatrix();
            boatLocal.rotation.set(0, 0, 0); boatLocal.scale.set(1, 1, 1);
            boatLocal.position.set(0, 3.1, lz2); boatLocal.updateMatrix();
            boatM.multiplyMatrices(boatBase.matrix, boatLocal.matrix);
            boatLampIM.setMatrixAt(bi3 * 2 + li2, boatM);
            boatLocal.scale.set(1, moor.lanternPost.height, 1);
            boatLocal.position.set(0, moor.lanternPost.y, lz2); boatLocal.updateMatrix();
            boatM.multiplyMatrices(boatBase.matrix, boatLocal.matrix);
            boatLampPostIM.setMatrixAt(bi3 * 2 + li2, boatM);
          });
        });
        [hullIM, bowIM, deckIM, trimIM, mastIM, sailIM, boatLampIM, boatLampPostIM, wakeIM, plankIM, bollardIM].forEach(function (im) { im.instanceMatrix.needsUpdate = true; });
      }
      // Wedge trees as instanced rounded canopies (2026-12-05 trees pass):
      // trunk + root flare + ground contact shadow + three faceted canopy
      // lobes + one offset shoulder lobe, so trees read full and grounded
      // like the reference instead of stacked discs.
      if (treeSpots.length) {
        var td = new THREE.Object3D();
        var trunkIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.7, 1.0, 7, 8), mat(0x5a4230, 0.95), treeSpots.length);
        trunkIM.name = 'wedge-tree-trunk';
        var flareIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.5, 2.3, 1.3, 8), mat(0x4a3426, 0.95), treeSpots.length);
        flareIM.name = 'wedge-tree-root-flare';
        var shadowIM = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), mat(0x10240f, 1), treeSpots.length);
        shadowIM.name = 'wedge-tree-contact-shadow';
        var tierMats = [mat(0x256b34, 0.9, 0x06240e, 0.16), mat(0x2f7d3e, 0.9, 0x0a2e12, 0.14), mat(0x55b45e, 0.9, 0x123d18, 0.12)];
        var tierIMs = tierMats.map(function (tm, ti) {
          var im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), tm, treeSpots.length);
          im.name = 'wedge-tree-canopy-' + ti; return im;
        });
        var lobeIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat(0x478a38, 0.9, 0x0a2e12, 0.14), treeSpots.length);
        lobeIM.name = 'wedge-tree-canopy-lobe';
        var treeTint = new THREE.Color();
        treeSpots.forEach(function (ts, ti2) {
          var tx3 = ts[0], tz3 = ts[1], ts3 = ts[2], ty3 = groundY(tx3, tz3);
          var spin = ((ti2 * 2654435761) % 628) / 100; // per-tree rotation jitter (2026-12-05 detail)
          td.rotation.set(0, spin, 0); td.scale.set(ts3, ts3, ts3);
          td.position.set(tx3, ty3 + 3.5 * ts3, tz3); td.updateMatrix(); trunkIM.setMatrixAt(ti2, td.matrix);
          td.scale.set(ts3, ts3, ts3); td.position.set(tx3, ty3 + 0.55 * ts3, tz3); td.updateMatrix(); flareIM.setMatrixAt(ti2, td.matrix);
          td.scale.set(6.2 * ts3, 0.28 * ts3, 6.2 * ts3); td.position.set(tx3, ty3 + 0.16 * ts3, tz3); td.updateMatrix(); shadowIM.setMatrixAt(ti2, td.matrix);
          treeTint.setHSL(0.33 + ((ti2 * 97) % 40) / 400, 0.45, 0.82 + ((ti2 * 53) % 30) / 200);
          tierIMs.forEach(function (im, tj) {
            var rr = (7.5 - tj * 1.2) * ts3 * (0.9 + ((ti2 + tj * 7) % 5) * 0.05);
            td.scale.set(rr, ts3 * 2.0, rr); td.rotation.set(0, spin + tj * 0.35, 0);
            td.position.set(tx3 + Math.sin(ti2 * 1.7 + tj * 2.1) * 0.6 * ts3, ty3 + (7.2 + tj * 1.55) * ts3, tz3 + Math.cos(ti2 * 2.3 + tj * 1.9) * 0.6 * ts3); td.updateMatrix(); im.setMatrixAt(ti2, td.matrix);
            if (im.setColorAt) im.setColorAt(ti2, treeTint);
          });
          var lobeSide = (ti2 % 2) ? 1 : -1;
          td.scale.set(3.7 * ts3, 2.3 * ts3, 3.7 * ts3); td.rotation.set(0, spin + 0.8, 0);
          td.position.set(tx3 + lobeSide * 3.4 * ts3, ty3 + 8.6 * ts3, tz3 - lobeSide * 1.8 * ts3); td.updateMatrix(); lobeIM.setMatrixAt(ti2, td.matrix);
          if (lobeIM.setColorAt) lobeIM.setColorAt(ti2, treeTint);
        });
        tierIMs.forEach(function (im) { if (im.instanceColor) im.instanceColor.needsUpdate = true; });
        if (lobeIM.instanceColor) lobeIM.instanceColor.needsUpdate = true;
        trunkIM.instanceMatrix.needsUpdate = true; add(trunkIM);
        flareIM.instanceMatrix.needsUpdate = true; add(flareIM);
        shadowIM.instanceMatrix.needsUpdate = true; add(shadowIM);
        tierIMs.forEach(function (im) { im.instanceMatrix.needsUpdate = true; add(im); });
        lobeIM.instanceMatrix.needsUpdate = true; add(lobeIM);
        stats.canopies += treeSpots.length;
        stats.canopyLobes = treeSpots.length;
      }
      // Wedge planting as instanced shrubs + flower clusters (4 draw
      // calls): two shrub greens and two flower colours, split by the
      // per-spot seed so the beds read varied, never scattered dots.
      if (plantingSpots.length) {
        var pd = new THREE.Object3D();
        var shrubIMs = [mat(0x256b34, 0.95), mat(0x3f9e4d, 0.95)].map(function (sm, si3) {
          var im2 = new THREE.InstancedMesh(new THREE.SphereGeometry(4.4, 10, 7), sm, plantingSpots.length);
          im2.name = 'wedge-planting-shrub-' + si3; return im2;
        });
        var flowerIMs = [mat(0xffcf4a, 0.8, 0xffcf4a, 0.15), mat(0xd94fd9, 0.8, 0xd94fd9, 0.15)].map(function (fm, fi3) {
          var im3 = new THREE.InstancedMesh(new THREE.SphereGeometry(1.7, 8, 6), fm, plantingSpots.length);
          im3.name = 'wedge-planting-flower-' + fi3; return im3;
        });
        var zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
        plantingSpots.forEach(function (ps, pi) {
          var px4 = ps[0], pz4 = ps[1], ps4 = ps[2], py4 = groundY(px4, pz4);
          pd.rotation.set(0, ps[3] * Math.PI * 2, 0);
          pd.scale.set(ps4 * 1.6, ps4 * 1.25, ps4 * 1.6);
          pd.position.set(px4, py4 + 2.6 * ps4, pz4); pd.updateMatrix();
          shrubIMs.forEach(function (im4, si4) { im4.setMatrixAt(pi, (ps[3] < 0.5 ? 0 : 1) === si4 ? pd.matrix : zeroM); });
          pd.scale.set(ps4, ps4, ps4);
          pd.position.set(px4 + 2.4 * ps4, py4 + 4.6 * ps4, pz4 - 1.6 * ps4); pd.updateMatrix();
          flowerIMs.forEach(function (im5, fi4) { im5.setMatrixAt(pi, (ps[3] < 0.5 ? 0 : 1) === fi4 ? pd.matrix : zeroM); });
        });
        shrubIMs.concat(flowerIMs).forEach(function (im6) { im6.instanceMatrix.needsUpdate = true; add(im6); });
      }
      // Wedge planting drifts as elongated instanced shrub masses (2 draw
      // calls): long tangential bodies with a low profile, so the base
      // lawn carries visible planting structure at world zoom.
      if (driftSpots.length) {
        var dd = new THREE.Object3D();
        var driftIMs = [mat(0x215e2d, 0.95), mat(0x357a3f, 0.95)].map(function (dm, di3) {
          var im7 = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), dm, driftSpots.length);
          im7.name = 'wedge-planting-drift-' + di3; return im7;
        });
        var zeroD = new THREE.Matrix4().makeScale(0, 0, 0);
        driftSpots.forEach(function (ds, di4) {
          var dx4 = ds[0], dz4 = ds[1], da4 = ds[2], ds4 = ds[3], dy4 = groundY(dx4, dz4);
          var len4 = 44 + ds4 * 30, hgt4 = 6 + ds4 * 4, dep4 = 13 + ds4 * 8;   // round 5: broader masses, still elongated, never discs
          dd.rotation.set(0, Math.PI / 2 - da4, 0);
          dd.scale.set(len4, hgt4, dep4);
          dd.position.set(dx4, dy4 + hgt4 * 0.34, dz4); dd.updateMatrix();
          driftIMs.forEach(function (im8, di5) { im8.setMatrixAt(di4, (ds4 < 0.5 ? 0 : 1) === di5 ? dd.matrix : zeroD); });
        });
        driftIMs.forEach(function (im9) { im9.instanceMatrix.needsUpdate = true; add(im9); });
      }
    })();

    // CONTINUOUS BAND GROUND (2026-12-04, owner: green discs rejected,
    // square pads rejected — "I don't want them at all"). No nodes at
    // all outside the centre: wedge ground planes follow the spoke
    // geometry from the court ring to the outer band edge, split into
    // concentric lawn/terrace bands by the ring roads, with hedge lines
    // and lamps tied to the roads. The ring paths stay as roads.
    var bandRings = [plan.ringR + 120, plan.ringR + 260, plan.ringR + 470];
    bandRings.forEach(function (br2) {
      var pts2 = [];
      for (var i2 = 0; i2 < 48; i2++) { var a2 = i2 / 48 * Math.PI * 2; pts2.push([Math.cos(a2) * br2, Math.sin(a2) * br2]); }
      for (var j2 = 0; j2 < pts2.length; j2++) pathStrip(pts2[j2], pts2[(j2 + 1) % pts2.length], 8);
      hedgeRing(br2 - 7); hedgeRing(br2 + 7);
      for (var l2 = 0; l2 < 12; l2++) {
        var la2 = l2 / 12 * Math.PI * 2 + 0.26, lr2 = br2 + (l2 % 2 ? 11 : -11);
        lampAt(Math.cos(la2) * lr2, Math.sin(la2) * lr2);
      }
    });
    var outerEdge = plan.midBand.rings[2].r + 100;
    var radialCuts = [plan.ringR + 8].concat(bandRings.map(function (r) { return r + 6; }),
      plan.midBand.rings.map(function (b) { return b.r + 6; }), [outerEdge]);
    var bandMats = [lawnMat, lawnDarkMat, lawnMat, terraceBandMat, lawnDarkMat, lawnMat];
    for (var wnd = 0; wnd < plan.midBand.connectors; wnd++) {
      var wa0 = wnd / plan.midBand.connectors * Math.PI * 2 + 0.13 + 0.006;
      var wa1 = (wnd + 1) / plan.midBand.connectors * Math.PI * 2 + 0.13 - 0.006;
      for (var rc = 0; rc < radialCuts.length - 1; rc++) {
        wedgeGround(radialCuts[rc], radialCuts[rc + 1] - 8, wa0, wa1, bandMats[rc % bandMats.length]);
      }
    }

    // per-agent wings
    plan.wings.forEach(function (w) {
      stats.wings++;
      var ax = w.anchor[0], az = w.anchor[1], ay = groundY(ax, az);
      var ux = ax / (Math.hypot(ax, az) || 1), uz = az / (Math.hypot(ax, az) || 1);
      var tx = -uz, tz = ux, face = Math.atan2(ux, uz);
      // spoke split at the canal: arched bridge carries it over the water
      pathStrip(w.spoke[0], [ux * (plan.canal.rIn - 10), uz * (plan.canal.rIn - 10)], 8);
      pathStrip([ux * plan.ringR, uz * plan.ringR], w.spoke[1], 8);
      // wing ground is a wedge of the continuous band, never a pad
      var wAng = Math.atan2(az, ax);
      wedgeGround(plan.ringR - 34, plan.ringR + 58, wAng - 0.17, wAng + 0.17, terraceBandMat, 'wing-ground-wedge');
      hedgeRun([ax + tx * 26 + ux * 9, az + tz * 26 + uz * 9], [ax + tx * 26 + ux * 30, az + tz * 26 + uz * 30]);
      hedgeRun([ax - tx * 26 + ux * 9, az - tz * 26 + uz * 9], [ax - tx * 26 + ux * 30, az - tz * 26 + uz * 30]);
      var accent = mat(0x222222, 0.6, w.color, 0.5);
      if (w.kind === 'nexus-yard') {
        ring(ax, ay + 9, az, 12, 0.8, accent, false);
        box(ax + tx * 14, ay + 3, az + tz * 14, 5, 6, 2, accent, face);
        box(ax - tx * 14, ay + 3, az - tz * 14, 5, 6, 2, accent, face);
        signPlate(ax - ux * 20, ay + 7, az - uz * 20, w.color, face + Math.PI);
      } else if (w.kind === 'quill-campus') {
        hedgeRun([ax + tx * 16 + ux * 9, az + tz * 16 + uz * 9], [ax + tx * 16 + ux * 24, az + tz * 16 + uz * 24]);
        hedgeRun([ax - tx * 16 + ux * 9, az - tz * 16 + uz * 9], [ax - tx * 16 + ux * 24, az - tz * 16 + uz * 24]);
        box(ax, ay + 1.2, az, 12, 1.2, 3, mat(0x6b4a2f, 0.9), face);            // reading bench
        box(ax + ux * 10, ay + 2.2, az + uz * 10, 4, 4.4, 3, mat(0xb98cff, 0.7), face); // book stack totem
        signPlate(ax - ux * 20, ay + 7, az - uz * 20, w.color, face + Math.PI);
      } else if (w.kind === 'oracle-garden') {
        ring(ax, ay + 0.7, az, 16, 0.5, accent, true);
        for (var s = 0; s < 6; s++) { var sa = s / 6 * Math.PI * 2; box(ax + Math.cos(sa) * 16, ay + 2, az + Math.sin(sa) * 16, 1.6, 4, 1.6, accent, sa); }
        hedgeRun([ax + ux * 22 - tx * 12, az + uz * 22 - tz * 12], [ax + ux * 22 + tx * 12, az + uz * 22 + tz * 12]);
        signPlate(ax - ux * 20, ay + 7, az - uz * 20, w.color, face + Math.PI);
      } else if (w.kind === 'aegis-training') {
        ring(ax, ay + 0.7, az, 18, 0.6, mat(0xff5a6e, 0.7, 0xff5a6e, 0.25), true);
        box(ax + tx * 12, ay + 2.5, az + tz * 12, 8, 5, 1.5, mat(0x3a3f4a, 0.8), face);
        box(ax - tx * 12, ay + 2.5, az - tz * 12, 8, 5, 1.5, mat(0x3a3f4a, 0.8), face);
        box(ax + ux * 14, ay + 3.5, az + uz * 14, 2, 7, 2, accent, face);
        signPlate(ax - ux * 22, ay + 7, az - uz * 22, w.color, face + Math.PI);
      } else if (w.kind === 'markets-edge') {
        // market stalls live only on the entrance boulevard (2026-12-04);
        // the ZEROX wing keeps ticker totems + a bench instead.
        [-1, 1].forEach(function (mk) {
          box(ax + tx * mk * 15, ay + 4, az + tz * mk * 15, 3, 8, 2, accent, face);
        });
        box(ax, ay + 1.2, az, 12, 1.2, 3, mat(0x6b4a2f, 0.9), face);
        signPlate(ax - ux * 22, ay + 7, az - uz * 22, w.color, face + Math.PI);
      } else if (w.kind === 'turtletunez-studio') {
        // studio shell: torus sculpture (the torus instrument motif) + sign,
        // standing on the continuous wing wedge ground (no stage pad).
        // Doorway to TurtleTunez itself is PROPOSAL — no portal wired here.
        var torus = new THREE.Mesh(new THREE.TorusGeometry(11, 2.6, 14, 44), mat(0x1fd6c4, 0.35, 0x1fd6c4, 0.45));
        torus.position.set(ax, ay + 13, az); torus.rotation.x = Math.PI / 2.6; torus.name = 'turtletunez-torus'; add(torus);
        box(ax - tx * 13, ay + 4, az - tz * 13, 3, 8, 3, mat(0x22242e, 0.8), face);   // speaker stack
        box(ax + tx * 13, ay + 4, az + tz * 13, 3, 8, 3, mat(0x22242e, 0.8), face);
        ring(ax, ay + 0.8, az, 14, 0.45, accent, true);                               // listening ring motif
        signPlate(ax - ux * 24, ay + 8, az - uz * 24, 0x1fd6c4, face + Math.PI);
        colliders.push({ cx: ax - tx * 13, cz: az - tz * 13, r: 3 }, { cx: ax + tx * 13, cz: az + tz * 13, r: 3 });
      }
      // (wing flanks are hedge lines on the wedge ground — no bed boxes)
    });

    // ── MID-BAND ROADS: ring paths + hedges + lamps + tree rows ───────────
    // No mid-band nodes (2026-12-04): the wedge ground above already covers
    // the band continuously. The rings stay as roads with hedge lines and
    // lamps; tree rows line the radial connectors.
    plan.midBand.rings.forEach(function (band) {
      var pts = [];
      var segs = 48;
      for (var i = 0; i < segs; i++) { var a = i / segs * Math.PI * 2; pts.push([Math.cos(a) * band.r, Math.sin(a) * band.r]); }
      for (var j = 0; j < pts.length; j++) pathStrip(pts[j], pts[(j + 1) % pts.length], band.kind === 'terrace-band' ? 10 : 7);
      hedgeRing(band.r - 7); hedgeRing(band.r + 7);
      for (var l = 0; l < 12; l++) {
        var la = l / 12 * Math.PI * 2 + 0.13, lr = band.r + (l % 2 ? 11 : -11);
        lampAt(Math.cos(la) * lr, Math.sin(la) * lr);
      }
    });
    // radial connectors: 12 paths court ring → outer band edge, with tree
    // rows and lamps lining them (rows tied to the road, never scattered).
    stats.treeRows = 0;
    for (var c = 0; c < plan.midBand.connectors; c++) {
      var ca2 = c / plan.midBand.connectors * Math.PI * 2 + 0.13;
      var cux = Math.cos(ca2), cuz = Math.sin(ca2), ctx = -cuz, ctz = cux;
      pathStrip([cux * plan.ringR, cuz * plan.ringR],
                [cux * 2240, cuz * 2240], 8);   // reach district ring road r576m, no near-miss gap
      var roadCuts = bandRings.concat(plan.midBand.rings.map(function (b) { return b.r; }));
      hedgeRadial(ca2, plan.ringR + 30, plan.midBand.rings[2].r + 90, 7, roadCuts);
      hedgeRadial(ca2, plan.ringR + 30, plan.midBand.rings[2].r + 90, -7, roadCuts);
      [560, 900, 1240, 1580].forEach(function (tr, ti) {
        var side = ti % 2 ? 1 : -1;
        sliceCanopy(cux * tr + ctx * side * 20, cuz * tr + ctz * side * 20, 3.0);
        stats.treeRows++;
        lampAt(cux * (tr + 60) - ctx * side * 11, cuz * (tr + 60) - ctz * side * 11);
      });
    }

    // Building-bearing canal bridges, instanced: 6 bridges x 11 deck segs
    // in ONE draw + rails in ONE draw, corridors registered walkable.
    (function () {
      var bearings = canalBridgeBearings(plan), C2 = plan.canal;
      var deckIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plazaMat, bearings.length * 11);
      var railIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(0x8a6a3d, 0.85), bearings.length * 22);
      deckIM.name = 'building-canal-bridge-instanced'; railIM.name = 'building-canal-bridge-rail-instanced';
      var d = new THREE.Object3D(), di = 0, ri = 0;
      bearings.forEach(function (b) {
        var ux3 = Math.cos(b.angle), uz3 = Math.sin(b.angle), tx3 = -uz3, tz3 = ux3;
        for (var i = 0; i < b.segs; i++) {
          var sr0 = b.r0 + (b.r1 - b.r0) * i / b.segs, sr1 = b.r0 + (b.r1 - b.r0) * (i + 1) / b.segs, srm = (sr0 + sr1) / 2;
          var sy0 = groundY(ux3 * sr0, uz3 * sr0) + canalBridgeDeckY(C2, sr0);
          var sy1 = groundY(ux3 * sr1, uz3 * sr1) + canalBridgeDeckY(C2, sr1);
          var segLen = Math.hypot(sr1 - sr0, sy1 - sy0);
          d.rotation.order = 'YXZ'; d.rotation.y = Math.atan2(ux3, uz3); d.rotation.x = -Math.atan2(sy1 - sy0, sr1 - sr0); d.rotation.z = 0;
          d.position.set(ux3 * srm, (sy0 + sy1) / 2 - CANAL_BRIDGE.thickness / 2, uz3 * srm);
          d.scale.set(12, CANAL_BRIDGE.thickness, segLen + 0.5); d.updateMatrix(); deckIM.setMatrixAt(di++, d.matrix);
          [-5.6, 5.6].forEach(function (lo) {
            d.position.set(ux3 * srm + tx3 * lo, (sy0 + sy1) / 2 + 0.45, uz3 * srm + tz3 * lo);
            d.scale.set(0.5, 0.9, segLen + 0.5); d.updateMatrix(); railIM.setMatrixAt(ri++, d.matrix);
          });
        }
        if (root.addWorldBridge) {
          var prof = [b.r0, C2.rIn + 8, (C2.rIn + C2.rOut) / 2, C2.rOut - 8, b.r1];
          for (var j = 0; j < prof.length - 1; j++) {
            root.addWorldBridge(ux3 * prof[j], uz3 * prof[j], groundY(ux3 * prof[j], uz3 * prof[j]) + canalBridgeDeckY(C2, prof[j]),
                                ux3 * prof[j + 1], uz3 * prof[j + 1], groundY(ux3 * prof[j + 1], uz3 * prof[j + 1]) + canalBridgeDeckY(C2, prof[j + 1]), 5.6);
          }
        }
        stats.buildingCanalBridges = (stats.buildingCanalBridges || 0) + 1;
      });
      deckIM.instanceMatrix.needsUpdate = true; railIM.instanceMatrix.needsUpdate = true;
      deckIM.frustumCulled = false; railIM.frustumCulled = false;
      deckIM.receiveShadow = true; deckIM.castShadow = true; railIM.castShadow = true;
      add(deckIM); add(railIM);
    })();

    // Draw-call pass (2026-12-07): flush the collected hedge runs as one
    // InstancedMesh — unit box + per-instance matrix reproduces every segment
    // exactly (same 3.4 x 3.2 x len, same Y rotation, same shared hedgeMat).
    // frustumCulled=false: the set spans the whole city and the unit-box
    // bounds would cull it wrongly; one always-drawn instanced mesh is cheap.
    if (hedgeSpots.length) {
      var hedgeIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), hedgeMat, hedgeSpots.length);
      hedgeIM.name = 'band-hedge-instanced';
      var hedgeDummy = new THREE.Object3D();
      hedgeSpots.forEach(function (s, i) {
        hedgeDummy.position.set(s.x, s.y, s.z);
        hedgeDummy.rotation.set(0, s.rotY, 0);
        hedgeDummy.scale.set(3.4, 3.2, s.len);
        hedgeDummy.updateMatrix();
        hedgeIM.setMatrixAt(i, hedgeDummy.matrix);
      });
      hedgeIM.instanceMatrix.needsUpdate = true;
      hedgeIM.frustumCulled = false;
      add(hedgeIM);
      stats.hedgeInstances = hedgeSpots.length;
    }

    scene.add(group);
    if (root.window) {
      root.window.__hubColliders = root.window.__hubColliders || [];
      colliders.forEach(function (c) { root.window.__hubColliders.push(c); });
      root.window.__agentWings = { plan: plan, stats: stats, group: group };
    }
    return { plan: plan, stats: stats, group: group, colliders: colliders };
  }

  var api = { wingPlan: wingPlan, clearanceOk: clearanceOk, canalBoatMooring: canalBoatMooring, canalBoatSpots: canalBoatSpots, canalBridgeDeckY: canalBridgeDeckY, canalBridgeClearance: canalBridgeClearance, canalBridgeBearings: canalBridgeBearings, CANAL_BRIDGE: CANAL_BRIDGE, CANAL_BOAT_TOP: CANAL_BOAT_TOP, buildWorldAgentWings: buildWorldAgentWings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WorldAgentWings = api;
  root.buildWorldAgentWings = buildWorldAgentWings;
})(typeof window !== 'undefined' ? window : globalThis);
