/* world-realmprops.js — FULL MAP (2026-09-21): the three remaining outer realms,
 * built from EXISTING shipped models — zero fal spend (realer props Thursday).
 *
 *   DARKFOREST (NW): castle-siege keep on a mist rise + obsidian rocks + crystal
 *                    clusters — matches the 2D darkforest realm (moat castle).
 *   SUBURB (E):      the pod-block residential arc + inverted-cube hab + a business
 *                    crescent (neon-observatory office, sea-terrace-spire office,
 *                    holo-market) — the "offices" district matching the 2D city rooms.
 *   MEADOW (SE):     homes-mushroom-pods village circle — the farm/meadow realm.
 *
 * Integration (classic script, same pattern as world-ocean.js / world-volcano.js):
 *   worldRealmProps = window.buildWorldRealmProps({ THREE, scene, layout, loader });
 *   worldRealmProps.update(t);
 */
window.buildWorldRealmProps = function (opts) {
  var THREE = opts.THREE, scene = opts.scene, layout = opts.layout || window.WORLD_LAYOUT;
  if (!THREE || !scene || !layout) return null;
  var group = new THREE.Group();
  group.name = 'world-realm-props';
  scene.add(group);
  var disposables = [];
  var track = function (o) { disposables.push(o); return o; };
  var placed = 0;
  var placedList = [];   // { m, x, z, r } — for update()'s distance-hide (landmarks are km apart; far ones are behind fog)
  var upAcc = 1e9, upCam = null;

  function biome(id) { return (layout.biomes || []).find(function (x) { return x.id === id; }); }
  function fit(m, w) {
    var box = new THREE.Box3().setFromObject(m);
    var sz = box.getSize(new THREE.Vector3());
    m.scale.multiplyScalar(w / Math.max(sz.x, sz.z, 0.001));
    var box2 = new THREE.Box3().setFromObject(m);
    return -box2.min.y;
  }
  function place(b, cfg) {
    if (cfg.abs) return { x: cfg.x, z: cfg.z, w: cfg.w };   // MAP v2 master list: absolute position + real-size width
    var cx = b ? b.center[0] : 0, cz = b ? b.center[1] : 0, r = (b && b.radius) || 120;
    return { x: cx + (cfg.dx || 0) * r, z: cz + (cfg.dz || 0) * r, w: (cfg.w || 0.5) * r };
  }

  // Darkrealm castle grounds (2026-11-28): the keep sits on a steep Darkforest slope, so a centre-height
  // seat buried the uphill base and floated the downhill base. Build a terrain-fitted basalt terrace:
  // level pad at the highest footprint ground, skirt down to the slope, teal moat glow, and a short
  // approach toward Darkvault Station. Existing scatter/props stay untouched.
  function buildCastleGrounds(P, halfX, halfZ, ry) {
    var PM = 7 / 1.8;
    var H = opts.heightAt || function () { return 0; };
    var cy = Math.cos(ry || 0), sy = Math.sin(ry || 0);
    var castleSeatY = H(P.x, P.z);
    for (var ix = -4; ix <= 4; ix++) for (var iz = -4; iz <= 4; iz++) {
      var lx = halfX * ix / 4, lz = halfZ * iz / 4;
      castleSeatY = Math.max(castleSeatY, H(P.x + lx * cy + lz * sy, P.z - lx * sy + lz * cy));
    }
    castleSeatY += 0.4 * PM;
    var padR = Math.hypot(halfX, halfZ) + 14 * PM;
    var outerR = padR + 20 * PM;
    var g = new THREE.Group(); g.name = 'castle-grounds';
    g.userData.seatY = castleSeatY; g.userData.padR = padR; g.userData.outerR = outerR;
    var seg = 72, pos = [], idx = [], col = [];
    // Pass 20 stone variation: per-band vertex colours with per-segment ashlar shading, so the
    // pad / risers / treads / skirt read as coursed stone at wide angles instead of one grey disc.
    function ring(r, yFn, hex) {
      var start = pos.length / 3, cc = new THREE.Color(hex);
      for (var i = 0; i <= seg; i++) {
        var a = i / seg * Math.PI * 2, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
        pos.push(x, yFn(x, z), z);
        var f = (i % 2 ? 0.86 : 1.0) * (1 + 0.05 * (((i * 5) % 3) - 1));
        col.push(cc.r * f, cc.g * f, cc.b * f);
      }
      return start;
    }
    var c0 = pos.length / 3; pos.push(P.x, castleSeatY + 0.05 * PM, P.z);
    var c0c = new THREE.Color(0x4a5866); col.push(c0c.r, c0c.g, c0c.b);
    var r1 = ring(padR * 0.45, function () { return castleSeatY + 0.05 * PM; }, 0x4a5866);
    var r2 = ring(padR * 0.75, function () { return castleSeatY + 0.05 * PM; }, 0x4a5866);
    var r3 = ring(padR, function () { return castleSeatY + 0.05 * PM; }, 0x4a5866);
    // Tiered fortress steps (2026-11-28 castle upgrade): the flat disc read as a grey puck, so the rim
    // now steps down in two stone tiers before the skirt — a built fortress platform, not a slab.
    var tier1R = padR + 6 * PM, tier2R = padR + 14 * PM;
    var r3a = ring(padR, function () { return castleSeatY - 1.4 * PM; }, 0x323d49);            // tier-1 riser foot
    var r3b = ring(tier1R, function () { return castleSeatY - 1.4 * PM; }, 0x525f6d);          // tier-1 tread
    var r3c = ring(tier1R, function () { return castleSeatY - 2.8 * PM; }, 0x2c3641);          // tier-2 riser foot
    var r3d = ring(tier2R, function () { return castleSeatY - 2.8 * PM; }, 0x46525e);          // tier-2 tread
    var r4 = ring(outerR, function (x, z) { return Math.max(castleSeatY - 2.8 * PM, H(x, z)) + 0.05 * PM; }, 0x3a4652);
    var r5 = ring(outerR, function (x, z) { return Math.min(castleSeatY, H(x, z)) - 2 * PM; }, 0x2e3944);
    for (var i = 0; i < seg; i++) idx.push(c0, r1 + i + 1, r1 + i);
    [[r1, r2], [r2, r3], [r3, r3a], [r3a, r3b], [r3b, r3c], [r3c, r3d], [r3d, r4], [r4, r5]].forEach(function (pair) {
      for (var j = 0; j < seg; j++) {
        var a = pair[0] + j, b = pair[1] + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    });
    var tg = track(new THREE.BufferGeometry());
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tg.setIndex(idx); tg.computeVertexNormals();
    var terrace = new THREE.Mesh(tg, track(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0.05, emissive: 0x0a1f1c, emissiveIntensity: 0.3, flatShading: true })));
    terrace.name = 'castle-terrace'; g.add(terrace);

    var mp = [], mi = [], mr = padR * 0.96, mw = 1.8 * PM;
    for (var k = 0; k <= seg; k++) {
      var aa = k / seg * Math.PI * 2, ca = Math.cos(aa), sa = Math.sin(aa);
      [mr - mw, mr + mw].forEach(function (rr) {
        var x = P.x + ca * rr, z = P.z + sa * rr;
        mp.push(x, Math.max(castleSeatY, H(x, z)) + 0.28 * PM, z);
      });
      if (k < seg) { var b0 = k * 2; mi.push(b0, b0 + 2, b0 + 1, b0 + 2, b0 + 3, b0 + 1); }
    }
    var mg = track(new THREE.BufferGeometry());
    mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); mg.setIndex(mi); mg.computeVertexNormals();
    var moat = new THREE.Mesh(mg, track(new THREE.MeshBasicMaterial({ color: 0x2ee6c8, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide })));
    moat.name = 'castle-moat-glow'; g.add(moat);

    var st = (layout.stations || []).find(function (s) { return s.id === 'darkvault'; });
    var tx = st && st.pos ? st.pos[0] : 0, tz = st && st.pos ? st.pos[1] : 0;
    var dx = tx - P.x, dz = tz - P.z, dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    var px = -dz, pz = dx, startR = padR * 0.72, endR = padR + 190 * PM, halfW = 4.5 * PM;   // startR/endR: radial stair-sector ground hook + userData compat
    // Pass 20 winding road (Israel: "the road goes into a wall — have it go around the castle on
    // the winding road"): polar control points [angleDeg rel. station dir, radius_m]. The route
    // starts at the stair foot (apron, open approach sector), wraps ~331° around the platform at
    // r>=152 m (outside outerR 137.4 m + ribbon half-width), and exits to the darkvault road
    // endpoint (measured from realm-roads-v1.json: 576.1 m at +29.26° rel. station dir). No
    // segment terminates against a wall: the only sub-outerR points are the apron in the open
    // stair sector, measured below from the sampled path.
    // Junction merge (2026-11-28 tunnels/road lane, Israel: "the road isn't connected still"):
    // the Pass 20 tail met the network endpoint at 0 m but at a 106° tangent kink, 0.72 m below
    // the network deck (castle ribbon +0.18 m vs network deck +0.9 m) and 2 m narrower — a visible
    // seam. The last controls now swing out to the network road's own approach line (darkforest
    // last segment heading 139.35°, measured from realm-roads-v1.json) so the castle ribbon
    // merges tangentially, overlaps the network terminus, and blends up to deck height below.
    var fanA0 = Math.atan2(dz, dx);
    var roadCtrl = [[0, 133.4], [0, 143.9], [-18, 152], [-42, 163], [-70, 158], [-100, 170], [-130, 162], [-158, 172], [-182, 164], [-208, 171], [-235, 160], [-262, 168], [-288, 158], [-310, 166], [-322, 172], [-326, 190], [-328.5, 240], [-330, 310], [-341.49, 619.2], [-336.31, 595.0], [-333.10, 583.2], [-330.74, 576.1]];
    var roadCurve = new THREE.CatmullRomCurve3(roadCtrl.map(function (cp) { var a = fanA0 + cp[0] * Math.PI / 180; return new THREE.Vector3(P.x + Math.cos(a) * cp[1] * PM, 0, P.z + Math.sin(a) * cp[1] * PM); }), false, 'centripetal');
    var roadPts = roadCurve.getSpacedPoints(180);
    roadPts.forEach(function (p) { p.y = H(p.x, p.z) + 0.18 * PM; });
    for (var sm = 0; sm < 2; sm++) { var srcY = roadPts.map(function (p) { return p.y; }); roadPts.forEach(function (p, i) { p.y = (srcY[Math.max(0, i - 2)] + srcY[Math.max(0, i - 1)] + srcY[i] + srcY[Math.min(srcY.length - 1, i + 1)] + srcY[Math.min(srcY.length - 1, i + 2)]) / 5; }); }
    var meetY = Math.max(castleSeatY - 2.8 * PM, H(roadPts[0].x, roadPts[0].z)) + 0.18 * PM;
    // Junction height blend: over the last 60 m the castle ribbon rises from its +0.18 m terrain
    // offset to the network deck's +0.9 m offset (world-realm-roads.js vtx), so the merged
    // segment sits flush on the network deck instead of stepping under its edge skirt.
    var roadCum = [0];
    for (var rc2 = 1; rc2 < roadPts.length; rc2++) roadCum.push(roadCum[rc2 - 1] + Math.hypot(roadPts[rc2].x - roadPts[rc2 - 1].x, roadPts[rc2].z - roadPts[rc2 - 1].z));
    var roadTotal = roadCum[roadCum.length - 1];
    roadPts.forEach(function (p, i) {
      var fromEnd = roadTotal - roadCum[i], jb = fromEnd >= 60 * PM ? 0 : 1 - fromEnd / (60 * PM);
      jb = jb * jb * (3 - 2 * jb); p.jb = jb;
      if (jb > 0) p.y = p.y * (1 - jb) + (H(p.x, p.z) + 0.9 * PM) * jb;
    });
    // No-burial clamp (2026-12-02 lane7 host-context refill): the 5-tap smoothing cuts terrain
    // ridges — on the real v4 heightfield the centreline sat 5.66 m BELOW terrain at r 393 m
    // (host probe), and castleGroundAt returns deck y in the corridor, so the player sank into
    // the ridge. The deck never drops under terrain + 0.18 m; apron/junction blends already sit
    // above terrain, so this only lifts the buried ridge crossings.
    roadPts.forEach(function (p, i) { var hy = H(p.x, p.z) + 0.18 * PM; if (p.y < hy) p.y = hy; });
    // Apron profile (2026-12-02 lane7 REFILL-3): the old index blend (meetY over i<8) let the
    // deck fall 6 m below the bailey sill while stair-sector ground stayed at meetY — a 6.26 m
    // ground step at the sector edge (r 145.3 m, fine-profile probe), unclimbable at the
    // controller's 0.45 m stepUp. Hold the deck at meetY through the whole stair sector (so
    // deck = stair-ramp ground = bailey sill at the gate), then descend at slope 0.55 until
    // the terrain deck takes over — continuous ground, walkable slope, fortress face untouched.
    var sHold = 0;
    for (var hi = 0; hi < 20 && hi + 1 < roadPts.length; hi++) {
      var pa = roadPts[hi], pb = roadPts[hi + 1];
      var al0 = (pa.x - P.x) * dx + (pa.z - P.z) * dz, al1 = (pb.x - P.x) * dx + (pb.z - P.z) * dz;
      var sd0 = Math.abs((pa.x - P.x) * px + (pa.z - P.z) * pz), sd1 = Math.abs((pb.x - P.x) * px + (pb.z - P.z) * pz);
      var alLim = outerR + 8 * PM, sdLim = halfW + 3, tExit = null;
      if (al0 <= alLim && al1 > alLim) tExit = (alLim - al0) / (al1 - al0);
      if (sd0 <= sdLim && sd1 > sdLim) { var ts = (sdLim - sd0) / (sd1 - sd0); tExit = tExit == null ? ts : Math.min(tExit, ts); }
      if (tExit != null) { sHold = roadCum[hi + 1]; break; }   // hold through the first point past the exit: deck is piecewise-linear, so the interpolated deck must still read meetY AT the sector boundary
      sHold = roadCum[hi + 1];
    }
    roadPts.forEach(function (p, i) {
      if (roadCum[i] <= sHold) p.y = meetY;
      else { var ay = meetY - 0.55 * (roadCum[i] - sHold); if (p.y < ay) p.y = ay; }
    });
    function roadRibbon(offC, wid, lift, mat, name, skirt) {
      var rp2 = [], ri2 = [], sp2 = [], si2 = [];
      roadPts.forEach(function (p, i) {
        var pn = roadPts[Math.min(roadPts.length - 1, i + 1)], pp = roadPts[Math.max(0, i - 1)];
        var tx2 = pn.x - pp.x, tz2 = pn.z - pp.z, tl = Math.hypot(tx2, tz2) || 1; tx2 /= tl; tz2 /= tl;
        var nx2 = -tz2, nz2 = tx2;
        [offC - wid, offC + wid].forEach(function (off, ei) {
          var x = p.x + nx2 * off, z = p.z + nz2 * off;
          var ny = Math.max(p.y * 0.6 + (H(x, z) + 0.18 * PM) * 0.4 + lift, p.y + lift);   // 2026-12-02 lane7 REFILL-3: causeway surface never sinks below deck/ground level (0.6 blend floated the player metres over the ribbon where deck >> terrain)
          var jy = H(x, z) + 0.9 * PM + lift;   // network-deck height at the junction blend
          var fy = ny * (1 - (p.jb || 0)) + jy * (p.jb || 0);
          var minY = H(x, z) + 0.18 * PM + lift;   // 2026-12-02 lane7: edge verts never bury on side slopes
          if (fy < minY) fy = minY;
          rp2.push(x, fy, z);
          if (skirt) {   // drop strip edge->terrain so raised deck reads as causeway, not floating ribbon
            sp2.push(x, fy, z, x, H(x, z) - 0.6 * PM, z);
            if (i < roadPts.length - 1) { var s0 = (i * 2 + ei) * 2; si2.push(s0, s0 + 1, s0 + 4, s0 + 4, s0 + 1, s0 + 5); }
          }
        });
        if (i < roadPts.length - 1) { var b0 = i * 2; ri2.push(b0, b0 + 1, b0 + 2, b0 + 2, b0 + 1, b0 + 3); }
      });
      var rg2 = track(new THREE.BufferGeometry());
      rg2.setAttribute('position', new THREE.Float32BufferAttribute(rp2, 3)); rg2.setIndex(ri2); rg2.computeVertexNormals();
      var rm = new THREE.Mesh(rg2, mat); rm.name = name; g.add(rm);
      if (skirt) {
        var sg2 = track(new THREE.BufferGeometry());
        sg2.setAttribute('position', new THREE.Float32BufferAttribute(sp2, 3)); sg2.setIndex(si2); sg2.computeVertexNormals();
        var sm2 = new THREE.Mesh(sg2, mat); sm2.name = name + '-skirt'; g.add(sm2);
      }
      return rm;
    }
    roadRibbon(0, halfW, 0, track(new THREE.MeshStandardMaterial({ color: 0x46525e, roughness: 1, metalness: 0.02, flatShading: true, side: THREE.DoubleSide })), 'castle-approach', true);
    // Junction apron: a terrain-fitted stone fan at the network endpoint covering the ribbon
    // seam (widths differ: castle 9 m, network 11 m) so no gap or step reads at the merge.
    (function () {
      var ep = roadPts[roadPts.length - 1], ap = [], ai = [], an = 20, aR = 8 * PM;
      ap.push(ep.x, H(ep.x, ep.z) + 0.94 * PM, ep.z);
      for (var ak = 0; ak <= an; ak++) {
        var aa = ak / an * Math.PI * 2, ax2 = ep.x + Math.cos(aa) * aR, az2 = ep.z + Math.sin(aa) * aR;
        ap.push(ax2, H(ax2, az2) + 0.94 * PM, az2);
        if (ak < an) ai.push(0, ak + 1, ak + 2);
      }
      var ag = track(new THREE.BufferGeometry());
      ag.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)); ag.setIndex(ai); ag.computeVertexNormals();
      var apron = new THREE.Mesh(ag, track(new THREE.MeshStandardMaterial({ color: 0x46525e, roughness: 1, metalness: 0.02, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
      apron.name = 'castle-road-junction-apron'; g.add(apron);
    })();
    var roadMinOut = Infinity, roadMinAll = Infinity;
    roadPts.forEach(function (p) { var rM = Math.hypot(p.x - P.x, p.z - P.z) / PM; roadMinAll = Math.min(roadMinAll, rM); var pa = Math.atan2(p.z - P.z, p.x - P.x); var da = Math.abs(Math.atan2(Math.sin(pa - fanA0), Math.cos(pa - fanA0))); if (da > 0.24) roadMinOut = Math.min(roadMinOut, rM); });
    var epT = roadPts[roadPts.length - 1], epP = roadPts[roadPts.length - 2];
    var castleTanDeg = Math.atan2(epT.z - epP.z, epT.x - epP.x) * 180 / Math.PI;
    var tanDiff = Math.abs(castleTanDeg - 139.35) % 360; if (tanDiff > 180) tanDiff = 360 - tanDiff;
    var jx = P.x + Math.cos(fanA0 + 29.26 * Math.PI / 180) * 576.1 * PM, jz = P.z + Math.sin(fanA0 + 29.26 * Math.PI / 180) * 576.1 * PM;
    var roadInfo = { points: roadPts.length, minRadius_m: Math.round(roadMinAll * 10) / 10, minRadiusOutsideSector_m: Math.round(roadMinOut * 10) / 10, outerR_m: Math.round(outerR / PM * 10) / 10, wrapDeg: 331, endpointDist_m: 576.1, endpointRelDeg: 29.26, junctionDist_m: Math.round(Math.hypot(epT.x - jx, epT.z - jz) / PM * 10) / 10, junctionTangentDiffDeg: Math.round(tanDiff * 10) / 10, junctionHeightSeam_m: Math.round(Math.abs(epT.y - (H(epT.x, epT.z) + 0.9 * PM)) / PM * 100) / 100 };

    // Castle front dress (2026-11-28 pass 9): the terrace disc + bare ribbon read flat at play distance.
    // Dress with existing-system pieces only: realm-kits street-glow edge strips (darkforest 0x2affd0),
    // basalt inlay rings + plaza fan on the pad, a raised curb rim, gate pylons with hanging banners
    // (tower-banner precedent, procedural teal/gold to match the keep facade), and emissive braziers
    // flanking the ribbon. All dress sits outside the walk corridor (halfW 4.5 m) — no new colliders,
    // no new structures; the castle collider and scatter keep-out are untouched.
    var GLOW = 0x2affd0;
    var GLOW_DEEP = 0x00d69a;   // pass 19: ACES-corrected teal — 0x2affd0 tonemaps to pale mint at play distance (verified in pass19 before frames); flames keep GLOW
    function band(rIn, rOut, yOff, mat, name, a0, a1) {
      var bp = [], bi = [], n = Math.max(8, Math.round(seg * ((a1 - a0) / (Math.PI * 2))));
      for (var j = 0; j <= n; j++) {
        var a = a0 + (a1 - a0) * j / n, ca = Math.cos(a), sa = Math.sin(a);
        [rIn, rOut].forEach(function (rr) {
          var x = P.x + ca * rr, z = P.z + sa * rr;
          bp.push(x, Math.max(castleSeatY, H(x, z)) + yOff, z);
        });
        if (j < n) { var b0 = j * 2; bi.push(b0, b0 + 2, b0 + 1, b0 + 2, b0 + 3, b0 + 1); }
      }
      var bg = track(new THREE.BufferGeometry());
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setIndex(bi); bg.computeVertexNormals();
      var bm = new THREE.Mesh(bg, mat); bm.name = name; g.add(bm); return bm;
    }
    band(padR * 0.52, padR * 0.565, 0.09 * PM, track(new THREE.MeshStandardMaterial({ color: 0x2c3641, roughness: 0.98, flatShading: true, side: THREE.DoubleSide })), 'castle-front-inlay-ring', 0, Math.PI * 2);
    band(padR * 0.78, padR * 0.805, 0.09 * PM, track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide })), 'castle-front-pinstripe-ring', 0, Math.PI * 2);
    band(padR * 0.985, padR * 1.03, 0.22 * PM, track(new THREE.MeshStandardMaterial({ color: 0x525f6d, roughness: 0.95, flatShading: true, side: THREE.DoubleSide })), 'castle-front-curb-rim', 0, Math.PI * 2);
    var fanA = Math.atan2(dz, dx);
    band(padR * 0.4, padR * 0.985, 0.08 * PM, track(new THREE.MeshStandardMaterial({ color: 0x4d5a68, roughness: 1, flatShading: true, side: THREE.DoubleSide })), 'castle-front-plaza-fan', fanA - 0.34, fanA + 0.34);
    // Castle detail (2026-11-29 lane 12): ashlar joint rings + plaza fan spokes so the pad top reads as
    // coursed stonework at play distance instead of flat bands. Same band() helper, same heights.
    band(padR * 0.62, padR * 0.637, 0.085 * PM, track(new THREE.MeshStandardMaterial({ color: 0x232d38, roughness: 0.98, flatShading: true, side: THREE.DoubleSide })), 'castle-front-joint-ring', 0, Math.PI * 2);
    band(padR * 0.88, padR * 0.897, 0.085 * PM, track(new THREE.MeshStandardMaterial({ color: 0x232d38, roughness: 0.98, flatShading: true, side: THREE.DoubleSide })), 'castle-front-joint-ring', 0, Math.PI * 2);
    [-0.24, -0.12, 0, 0.12, 0.24].forEach(function (da6) {
      band(padR * 0.42, padR * 0.98, 0.095 * PM, track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide })), 'castle-front-plaza-spoke', fanA + da6 - 0.006, fanA + da6 + 0.006);
    });
    [-1, 1].forEach(function (sd) {
      roadRibbon(sd * (halfW - 0.5 * PM), 0.35 * PM, 0.06 * PM, track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })), 'castle-front-approach-glow');
    });
    function roadPointAt(frac) { return roadPts[Math.max(0, Math.min(roadPts.length - 1, Math.round(frac * (roadPts.length - 1))))]; }
    var basaltMat = track(new THREE.MeshStandardMaterial({ color: 0x323d49, roughness: 0.92, metalness: 0.08, flatShading: true }));
    var goldMat = track(new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.45, metalness: 0.65, emissive: 0x2a1e04, emissiveIntensity: 0.5 }));
    var bannerMat = track(new THREE.MeshStandardMaterial({ color: 0x14584a, roughness: 0.85, emissive: 0x0e4a3c, emissiveIntensity: 1.0, side: THREE.DoubleSide }));   // pass 19: brighter face — dark teal vanished against the black keep
    var pylonMat = track(new THREE.MeshStandardMaterial({ color: 0x4a5866, roughness: 0.9, metalness: 0.1, flatShading: true }));   // pass 19: lighter stone — basalt pylons were camouflaged on the castle base
    var ribMat = track(new THREE.MeshStandardMaterial({ color: 0x525f6d, roughness: 0.95, flatShading: true }));   // pass 19: curb-rim stone so skirt ribs contrast the dark skirt
    var flameMat = track(new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.85 }));
    var frontCounts = { pylons: 0, banners: 0, braziers: 0, glowStrips: 2, rings: 3, plazaFan: 1, skirtGlow: 0, skirtRibs: 0, skirtBanners: 0, jointRings: 2, plazaSpokes: 5, pylonPlinths: 0, pylonCollars: 0, brazierDiscs: 0, edgeStones: 0, stairLanterns: 0 };
    [-1, 1].forEach(function (sd) {
      var gx2 = P.x + dx * padR * 0.97 + px * sd * 8 * PM, gz2 = P.z + dz * padR * 0.97 + pz * sd * 8 * PM;
      var gy = Math.max(castleSeatY, H(gx2, gz2));
      // Pass 19 legibility: 9 m dark pylons with centreline-facing banners were invisible at play
      // distance (pad frame: camouflaged on the black castle base, banners edge-on). Taller lighter
      // pylons, glow finials, and approach-facing banners with gold top+bottom trims. Same positions
      // and counts; still outside the walk corridor, no colliders.
      var pylon = new THREE.Mesh(track(new THREE.BoxGeometry(2.2 * PM, 14 * PM, 2.2 * PM)), pylonMat);
      pylon.position.set(gx2, gy + 7 * PM, gz2); pylon.name = 'castle-front-gate-pylon'; g.add(pylon); frontCounts.pylons++;
      // lane 12 stonework trim: stepped plinth at the pylon foot + a gold collar band mid-shaft,
      // so the gate pylons read as built stone posts instead of bare boxes.
      var plinth = new THREE.Mesh(track(new THREE.BoxGeometry(3.4 * PM, 0.9 * PM, 3.4 * PM)), ribMat);
      plinth.position.set(gx2, gy + 0.45 * PM, gz2); plinth.name = 'castle-front-pylon-plinth'; g.add(plinth); frontCounts.pylonPlinths++;
      var collar = new THREE.Mesh(track(new THREE.BoxGeometry(2.7 * PM, 0.5 * PM, 2.7 * PM)), goldMat);
      collar.position.set(gx2, gy + 10.5 * PM, gz2); collar.name = 'castle-front-pylon-collar'; g.add(collar); frontCounts.pylonCollars++;
      var cap = new THREE.Mesh(track(new THREE.BoxGeometry(3.2 * PM, 0.7 * PM, 3.2 * PM)), goldMat);
      cap.position.set(gx2, gy + 14.35 * PM, gz2); cap.name = 'castle-front-pylon-cap'; g.add(cap);
      var finial = new THREE.Mesh(track(new THREE.BoxGeometry(0.5 * PM, 1.8 * PM, 0.5 * PM)), flameMat);
      finial.position.set(gx2, gy + 15.6 * PM, gz2); finial.name = 'castle-front-pylon-finial'; g.add(finial);
      var banner = new THREE.Mesh(track(new THREE.PlaneGeometry(3.6 * PM, 8.5 * PM)), bannerMat);
      banner.position.set(gx2 + dx * 1.16 * PM, gy + 9.2 * PM, gz2 + dz * 1.16 * PM);
      banner.rotation.y = Math.atan2(dx, dz); banner.name = 'castle-front-banner'; g.add(banner); frontCounts.banners++;
      var trim = new THREE.Mesh(track(new THREE.BoxGeometry(3.6 * PM, 0.45 * PM, 0.08 * PM)), goldMat);
      trim.position.set(banner.position.x, gy + 5.1 * PM, banner.position.z); trim.rotation.y = banner.rotation.y;
      trim.name = 'castle-front-banner-trim'; g.add(trim);
      var trimTop = new THREE.Mesh(track(new THREE.BoxGeometry(3.6 * PM, 0.45 * PM, 0.08 * PM)), goldMat);
      trimTop.position.set(banner.position.x, gy + 13.3 * PM, banner.position.z); trimTop.rotation.y = banner.rotation.y;
      trimTop.name = 'castle-front-banner-trim-top'; g.add(trimTop);
    });
    [0.3, 0.55, 0.82].forEach(function (fr) {
      var rp3 = roadPointAt(fr), ri4 = roadPts.indexOf(rp3);
      var pn3 = roadPts[Math.min(roadPts.length - 1, ri4 + 1)], pp3 = roadPts[Math.max(0, ri4 - 1)];
      var tx3 = pn3.x - pp3.x, tz3 = pn3.z - pp3.z, tl3 = Math.hypot(tx3, tz3) || 1; tx3 /= tl3; tz3 /= tl3;
      [-1, 1].forEach(function (sd) {
        var bx = rp3.x - tz3 * sd * 7.5 * PM, bz = rp3.z + tx3 * sd * 7.5 * PM, by = H(bx, bz) + 0.05 * PM;
        var stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22 * PM, 0.3 * PM, 1.1 * PM, 8)), basaltMat);
        stem.position.set(bx, by + 0.55 * PM, bz); stem.name = 'castle-front-brazier'; g.add(stem);
        var bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95 * PM, 0.45 * PM, 0.5 * PM, 10)), basaltMat);
        bowl.position.set(bx, by + 1.3 * PM, bz); bowl.name = 'castle-front-brazier-bowl'; g.add(bowl);
        var flame = new THREE.Mesh(track(new THREE.ConeGeometry(0.55 * PM, 1.7 * PM, 8)), flameMat);
        flame.position.set(bx, by + 2.3 * PM, bz); flame.name = 'castle-front-brazier-flame'; g.add(flame);
        // lane 12: emissive glow disc at the bowl mouth so each brazier reads as a lit fire source
        var disc = new THREE.Mesh(track(new THREE.CylinderGeometry(1.25 * PM, 1.25 * PM, 0.06 * PM, 12)), flameMat);
        disc.position.set(bx, by + 1.58 * PM, bz); disc.name = 'castle-front-brazier-disc'; g.add(disc); frontCounts.brazierDiscs++;
        frontCounts.braziers++;
      });
    });
    // Castle detail (2026-11-29 lane 12): stone edge markers along the winding road + lantern posts at
    // the stair foot. Edge stones are one InstancedMesh sampled from the real roadPts (outside the
    // ribbon half-width, past the stair apron); lanterns flank the stair cheeks outside the corridor.
    // Visual only — no colliders, no ground-hook or access change.
    (function () {
      var spots3 = [];
      for (var ei = 10; ei < roadPts.length - 2; ei += 6) {
        var ep3 = roadPts[ei], en3 = roadPts[ei + 1], epr = roadPts[ei - 1];
        var etx = en3.x - epr.x, etz = en3.z - epr.z, etl = Math.hypot(etx, etz) || 1; etx /= etl; etz /= etl;
        [-1, 1].forEach(function (sd) {
          var ex = ep3.x - etz * sd * (halfW + 1.1 * PM), ez = ep3.z + etx * sd * (halfW + 1.1 * PM);
          spots3.push([ex, H(ex, ez) + 0.25 * PM, ez, Math.atan2(etx, etz)]);
        });
      }
      var stoneGeo = track(new THREE.BoxGeometry(0.7 * PM, 0.5 * PM, 0.7 * PM));
      var stones = new THREE.InstancedMesh(stoneGeo, ribMat, spots3.length);
      var mtx3 = new THREE.Matrix4(), q3 = new THREE.Quaternion(), e3 = new THREE.Euler(), s3 = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3();
      spots3.forEach(function (sp3, k3) {
        e3.set(0, sp3[3], 0); q3.setFromEuler(e3); p3.set(sp3[0], sp3[1], sp3[2]);
        mtx3.compose(p3, q3, s3); stones.setMatrixAt(k3, mtx3);
      });
      stones.name = 'castle-front-edge-stones'; g.add(stones); frontCounts.edgeStones = spots3.length;
      [-1, 1].forEach(function (sd) {
        var lx2 = P.x + dx * (padR + 17.5 * PM) + px * sd * 6.2 * PM, lz2 = P.z + dz * (padR + 17.5 * PM) + pz * sd * 6.2 * PM;
        var ly = Math.max(castleSeatY - 2.8 * PM, H(lx2, lz2));
        var post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16 * PM, 0.22 * PM, 2.2 * PM, 8)), basaltMat);
        post.position.set(lx2, ly + 1.1 * PM, lz2); post.name = 'castle-front-stair-lantern'; g.add(post);
        var lamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.5 * PM, 0.5 * PM, 0.5 * PM)), flameMat);
        lamp.position.set(lx2, ly + 2.45 * PM, lz2); lamp.name = 'castle-front-stair-lantern-glow'; g.add(lamp);
        var lcap = new THREE.Mesh(track(new THREE.BoxGeometry(0.7 * PM, 0.14 * PM, 0.7 * PM)), goldMat);
        lcap.position.set(lx2, ly + 2.77 * PM, lz2); lcap.name = 'castle-front-stair-lantern-cap'; g.add(lcap);
        frontCounts.stairLanterns++;
      });
    })();
    // Skirt dress (pass 9 continuation): from the approach at eye level the pad-top dress hides behind
    // the rim and the terrace skirt (r4->r5) reads as one blank dark slab. Dress the approach sector of
    // the skirt face itself: a glow band following the drop, basalt ribs with gold caps, and hanging
    // banners flanking the ribbon. All pieces sit on the skirt face at outerR, >=15 m lateral of the
    // ribbon centreline (corridor halfW 4.5 m) — no colliders, no ground-hook change.
    function skirtTopY(x, z) { return Math.max(castleSeatY, H(x, z)) + 0.05 * PM; }
    function skirtBotY(x, z) { return Math.min(castleSeatY, H(x, z)) - 2 * PM; }
    (function () {
      var sp = [], si = [], sn = 28, sa0 = fanA - 0.85, sa1 = fanA + 0.85;
      for (var j2 = 0; j2 <= sn; j2++) {
        var a2 = sa0 + (sa1 - sa0) * j2 / sn, ca2 = Math.cos(a2), sa3 = Math.sin(a2);
        var sx = P.x + ca2 * outerR, sz = P.z + sa3 * outerR;
        var top = skirtTopY(sx, sz), drop = top - skirtBotY(sx, sz);
        [0.24, 0.5].forEach(function (fr) { sp.push(P.x + ca2 * (outerR + 0.12 * PM), top - fr * drop, P.z + sa3 * (outerR + 0.12 * PM)); });   // pass 19: wider band
        if (j2 < sn) { var b2 = j2 * 2; si.push(b2, b2 + 2, b2 + 1, b2 + 2, b2 + 3, b2 + 1); }
      }
      var sg = track(new THREE.BufferGeometry());
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(si); sg.computeVertexNormals();
      var sm = new THREE.Mesh(sg, track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })));   // pass 19: deep teal, was pale mint under ACES
      sm.name = 'castle-front-skirt-glow'; g.add(sm); frontCounts.skirtGlow = 1;
    })();
    [-0.58, -0.3, 0.3, 0.58].forEach(function (da) {
      var a3 = fanA + da, ca3 = Math.cos(a3), sa4 = Math.sin(a3);
      var rx = P.x + ca3 * outerR, rz = P.z + sa4 * outerR;
      var rTop = skirtTopY(rx, rz), rDrop = rTop - skirtBotY(rx, rz), rH = Math.max(2 * PM, rDrop * 0.92);
      var rib = new THREE.Mesh(track(new THREE.BoxGeometry(2.4 * PM, rH, 1.2 * PM)), ribMat);   // pass 19: wider, lighter — thin basalt ribs vanished on the skirt
      rib.position.set(P.x + ca3 * (outerR + 0.2 * PM), rTop - rH / 2, P.z + sa4 * (outerR + 0.2 * PM));
      rib.rotation.y = Math.PI / 2 - a3; rib.name = 'castle-front-skirt-rib'; g.add(rib); frontCounts.skirtRibs++;
      var rcap = new THREE.Mesh(track(new THREE.BoxGeometry(3.0 * PM, 0.5 * PM, 1.4 * PM)), goldMat);
      rcap.position.set(rib.position.x, rTop + 0.2 * PM, rib.position.z); rcap.rotation.y = rib.rotation.y;
      rcap.name = 'castle-front-skirt-rib-cap'; g.add(rcap);
    });
    [-0.14, 0.14].forEach(function (da2) {
      var a4 = fanA + da2, ca4 = Math.cos(a4), sa5 = Math.sin(a4);
      var bx2 = P.x + ca4 * outerR, bz2 = P.z + sa5 * outerR;
      var bTop = skirtTopY(bx2, bz2), bDrop = bTop - skirtBotY(bx2, bz2);
      if (bDrop < 3 * PM) return;
      var bH = Math.min(9 * PM, bDrop * 0.7), bY = bTop - 0.8 * PM - bH / 2;   // pass 19: larger banners — 3.2 m read as dark marks at 260 m
      var sb = new THREE.Mesh(track(new THREE.PlaneGeometry(4.6 * PM, bH)), bannerMat);
      sb.position.set(P.x + ca4 * (outerR + 0.35 * PM), bY, P.z + sa5 * (outerR + 0.35 * PM));
      sb.rotation.y = Math.PI / 2 - a4; sb.name = 'castle-front-skirt-banner'; g.add(sb); frontCounts.skirtBanners++;
      var sTrim = new THREE.Mesh(track(new THREE.BoxGeometry(4.6 * PM, 0.5 * PM, 0.08 * PM)), goldMat);
      sTrim.position.set(sb.position.x, bY - bH / 2 + 0.2 * PM, sb.position.z); sTrim.rotation.y = sb.rotation.y;
      sTrim.name = 'castle-front-skirt-banner-trim'; g.add(sTrim);
      var sTrimTop = new THREE.Mesh(track(new THREE.BoxGeometry(4.6 * PM, 0.5 * PM, 0.08 * PM)), goldMat);
      sTrimTop.position.set(sb.position.x, bY + bH / 2 - 0.2 * PM, sb.position.z); sTrimTop.rotation.y = sb.rotation.y;
      sTrimTop.name = 'castle-front-skirt-banner-trim-top'; g.add(sTrimTop);
    });
    // Fortress platform finish (2026-11-28 castle upgrade): crenellated rim + approach stair flight over
    // the new tiers, so the platform reads as built stone fortification from every side. Merlons are one
    // InstancedMesh (single draw call); the approach sector stays open for the stair flight.
    var platformCounts = { merlons: 0, stairSteps: 0, tiers: 2, merlonCaps: 0, rimRail: 0, tierTrims: 0, buttresses: 0, stairCheeks: 0 };
    (function () {
      var merlonGeo = track(new THREE.BoxGeometry(2.2 * PM, 1.6 * PM, 0.7 * PM));
      var spots = [];
      for (var mi2 = 0; mi2 < 56; mi2++) {
        var ma = mi2 / 56 * Math.PI * 2;
        var da3 = Math.atan2(Math.sin(ma - fanA), Math.cos(ma - fanA));
        if (Math.abs(da3) < 0.24) continue;   // approach opening
        spots.push(ma);
      }
      var merlons = new THREE.InstancedMesh(merlonGeo, pylonMat, spots.length);   // pass 20: lighter stone so the rim reads against the dark keep
      var mtx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), eul = new THREE.Euler(), scl = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
      spots.forEach(function (ma2, k2) {
        var hs = k2 % 4 === 0 ? 1.3 : 1;   // pass 20: every 4th merlon stands taller — varied crenellation rhythm
        var mx2 = P.x + Math.cos(ma2) * (padR + 1.2 * PM), mz2 = P.z + Math.sin(ma2) * (padR + 1.2 * PM);
        var my2 = Math.max(castleSeatY, H(mx2, mz2)) + 0.8 * PM * hs;
        eul.set(0, Math.PI / 2 - ma2, 0); q4.setFromEuler(eul); pv.set(mx2, my2, mz2); scl.set(1, hs, 1);
        mtx.compose(pv, q4, scl); merlons.setMatrixAt(k2, mtx);
      });
      merlons.name = 'castle-platform-merlons'; g.add(merlons); platformCounts.merlons = spots.length;
      var mcapGeo = track(new THREE.BoxGeometry(2.4 * PM, 0.3 * PM, 0.9 * PM));
      var mcaps = new THREE.InstancedMesh(mcapGeo, goldMat, spots.length);
      spots.forEach(function (ma2, k2) {
        var hs2 = k2 % 4 === 0 ? 1.3 : 1;
        var mx2 = P.x + Math.cos(ma2) * (padR + 1.2 * PM), mz2 = P.z + Math.sin(ma2) * (padR + 1.2 * PM);
        var my2 = Math.max(castleSeatY, H(mx2, mz2)) + 1.6 * PM * hs2 + 0.12 * PM;
        eul.set(0, Math.PI / 2 - ma2, 0); q4.setFromEuler(eul); pv.set(mx2, my2, mz2); scl.set(1, 1, 1);
        mtx.compose(pv, q4, scl); mcaps.setMatrixAt(k2, mtx);
      });
      mcaps.name = 'castle-platform-merlon-caps'; g.add(mcaps); platformCounts.merlonCaps = spots.length;
      // stair flight: 8 stone steps descending the tiers along the approach centreline
      for (var si = 0; si < 8; si++) {
        var srr = padR + (si + 0.5) * 2 * PM, sy2 = castleSeatY - (si + 1) * 0.35 * PM;
        var step = new THREE.Mesh(track(new THREE.BoxGeometry(9 * PM, 0.35 * PM, 2 * PM)), basaltMat);
        step.position.set(P.x + dx * srr, sy2, P.z + dz * srr);
        step.rotation.y = Math.atan2(dx, dz);
        step.name = 'castle-platform-stair'; g.add(step); platformCounts.stairSteps++;
        var nos = new THREE.Mesh(track(new THREE.BoxGeometry(9 * PM, 0.12 * PM, 0.3 * PM)), goldMat);   // pass 20: gold nosing per tread
        nos.position.set(P.x + dx * (srr + 0.9 * PM), sy2 + 0.2 * PM, P.z + dz * (srr + 0.9 * PM));
        nos.rotation.y = Math.atan2(dx, dz); nos.name = 'castle-platform-stair-nosing'; g.add(nos);
      }
      // pass 20: sloped cheek walls flanking the flight (outside the 9 m tread width — corridor stays open)
      [-1, 1].forEach(function (sd) {
        var cheek = new THREE.Mesh(track(new THREE.BoxGeometry(0.5 * PM, 0.8 * PM, 17 * PM)), ribMat);
        cheek.position.set(P.x + dx * (padR + 8 * PM) + px * sd * 5.2 * PM, castleSeatY - 0.85 * PM, P.z + dz * (padR + 8 * PM) + pz * sd * 5.2 * PM);
        cheek.rotation.order = 'YXZ'; cheek.rotation.y = Math.atan2(dx, dz); cheek.rotation.x = Math.atan2(2.8, 16);
        cheek.name = 'castle-platform-stair-cheek'; g.add(cheek);
        var ccap = new THREE.Mesh(track(new THREE.BoxGeometry(0.7 * PM, 0.18 * PM, 17 * PM)), goldMat);
        ccap.position.copy(cheek.position); ccap.position.y += 0.49 * PM;
        ccap.rotation.order = 'YXZ'; ccap.rotation.y = cheek.rotation.y; ccap.rotation.x = cheek.rotation.x;
        ccap.name = 'castle-platform-stair-cheek-cap'; g.add(ccap);
      });
      platformCounts.stairCheeks = 2;
    })();
    // Pass 20 platform stone detail: rim rail under the merlons, tier trim + glow strata lines,
    // and stepped buttresses against both tier risers. All sit on the existing tier geometry —
    // ground hook, stair flight, approach sector, collider and scatter keep-out are untouched.
    (function () {
      var rp = [], ri = [], rr2 = padR + 1.2 * PM, yB = castleSeatY - 0.1 * PM, yT = castleSeatY + 0.55 * PM;
      for (var j = 0; j < seg; j++) {
        var a0 = j / seg * Math.PI * 2, a1 = (j + 1) / seg * Math.PI * 2;
        var am = (a0 + a1) / 2, da4 = Math.atan2(Math.sin(am - fanA), Math.cos(am - fanA));
        if (Math.abs(da4) < 0.24) continue;   // approach opening, same sector as the merlons
        var b0 = rp.length / 3;
        [[a0, yB], [a0, yT], [a1, yB], [a1, yT]].forEach(function (pr) { rp.push(P.x + Math.cos(pr[0]) * rr2, pr[1], P.z + Math.sin(pr[0]) * rr2); });
        ri.push(b0, b0 + 1, b0 + 2, b0 + 2, b0 + 1, b0 + 3);
      }
      var rg = track(new THREE.BufferGeometry());
      rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setIndex(ri); rg.computeVertexNormals();
      var rail = new THREE.Mesh(rg, track(new THREE.MeshStandardMaterial({ color: 0x323d49, roughness: 0.92, flatShading: true, side: THREE.DoubleSide })));
      rail.name = 'castle-platform-rim-rail'; g.add(rail); platformCounts.rimRail = 1;
    })();
    function tierBand(rIn, rOut, y, mat, name) {
      var bp = [], bi = [];
      for (var j = 0; j <= seg; j++) {
        var a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        [rIn, rOut].forEach(function (rr) { bp.push(P.x + ca * rr, y, P.z + sa * rr); });
        if (j < seg) { var b0 = j * 2; bi.push(b0, b0 + 2, b0 + 1, b0 + 2, b0 + 3, b0 + 1); }
      }
      var bg = track(new THREE.BufferGeometry());
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setIndex(bi); bg.computeVertexNormals();
      var bm = new THREE.Mesh(bg, mat); bm.name = name; g.add(bm); return bm;
    }
    var glowBandMat = track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    tierBand(tier1R - 1.3 * PM, tier1R + 0.1 * PM, castleSeatY - 1.4 * PM + 0.07 * PM, ribMat, 'castle-platform-tier1-trim');
    tierBand(tier1R - 0.35 * PM, tier1R + 0.1 * PM, castleSeatY - 1.4 * PM + 0.1 * PM, glowBandMat, 'castle-platform-tier1-glow');
    tierBand(tier2R - 1.3 * PM, tier2R + 0.1 * PM, castleSeatY - 2.8 * PM + 0.07 * PM, ribMat, 'castle-platform-tier2-trim');
    tierBand(tier2R - 0.35 * PM, tier2R + 0.1 * PM, castleSeatY - 2.8 * PM + 0.1 * PM, glowBandMat, 'castle-platform-tier2-glow');
    platformCounts.tierTrims = 4;
    (function () {
      var spots2 = [];
      for (var bi2 = 0; bi2 < 24; bi2++) {
        var ba = bi2 / 24 * Math.PI * 2;
        var da5 = Math.atan2(Math.sin(ba - fanA), Math.cos(ba - fanA));
        if (Math.abs(da5) < 0.35) continue;   // keep the stair flight + approach corridor clear
        spots2.push(ba);
      }
      var buttGeo = track(new THREE.BoxGeometry(1.8 * PM, 1.6 * PM, 2.4 * PM));
      var bcapGeo = track(new THREE.BoxGeometry(2.0 * PM, 0.25 * PM, 2.6 * PM));
      var butts = new THREE.InstancedMesh(buttGeo, ribMat, spots2.length * 2);
      var bcaps = new THREE.InstancedMesh(bcapGeo, goldMat, spots2.length * 2);
      var mtx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), eul = new THREE.Euler(), scl = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
      var n2 = 0;
      spots2.forEach(function (ba2) {
        [[padR + 0.8 * PM, castleSeatY - 0.75 * PM], [tier1R + 0.8 * PM, castleSeatY - 2.15 * PM]].forEach(function (tier) {
          eul.set(0, Math.PI / 2 - ba2, 0); q4.setFromEuler(eul);
          pv.set(P.x + Math.cos(ba2) * tier[0], tier[1], P.z + Math.sin(ba2) * tier[0]);
          mtx.compose(pv, q4, scl); butts.setMatrixAt(n2, mtx);
          pv.y = tier[1] + 0.92 * PM; mtx.compose(pv, q4, scl); bcaps.setMatrixAt(n2, mtx);
          n2++;
        });
      });
      butts.name = 'castle-platform-buttresses'; bcaps.name = 'castle-platform-buttress-caps';
      g.add(butts); g.add(bcaps); platformCounts.buttresses = n2;
    })();
    g.userData.platform = platformCounts;
    g.userData.front = frontCounts;
    g.userData.approachDir = [dx, dz]; g.userData.approachStartR = startR; g.userData.approachEndR = endR;
    g.userData.road = roadInfo;
    g.userData.roadPath = roadPts.map(function (p) { return [Math.round((p.x - P.x) / PM * 10) / 10, Math.round((p.z - P.z) / PM * 10) / 10]; });

    // OUTER BAILEY (2026-11-30 castle-deep lane, Israel: "Castle is huge let's make it bigger"):
    // an instanced curtain wall + towers + gatehouse ring beyond the platform (mechanics deep-dive
    // approach: grow the fortress footprint with instancing, never raw GLB scaling). The wall sits
    // inside the winding road's closest wrap (152 m) and opens only at the stair-sector gate, so
    // road-only access and the existing rim gate are unchanged — the bailey adds a second gated ring.
    var baileyR = outerR + 7 * PM;
    var baileyCounts = { wallBlocks: 0, merlons: 0, towers: 0, gateTowers: 0, braziers: 0, gateJambs: 0, radius_m: Math.round(baileyR / PM * 10) / 10 };
    var gateHalf = 0.06;   // gate gap half-angle at the stair sector (~8.6 m at baileyR)
    /* 2026-12-01 lane7: the passable bailey-gate half-width = the gate towers' inner base edge
       (towers sit at gateHalf*1.15, base radius 3.6*1.25 = 4.5 m). gateCross uses it for the
       bailey crossing so mechanics match the visible opening on BOTH sides — the old
       road-corridor allowance let a radial walker pass through the road-curve-side tower. */
    var gatePassHalf = Math.sin(gateHalf * 1.15) * baileyR - 4.5 * PM;
    (function buildBailey() {
      var wallMat = track(new THREE.MeshStandardMaterial({ color: 0x4a5866, roughness: 0.92, metalness: 0.08, flatShading: true }));
      var wallMat2 = track(new THREE.MeshStandardMaterial({ color: 0x3a4652, roughness: 0.95, metalness: 0.06, flatShading: true }));
      function angDiff(a) { var d = Math.abs(Math.atan2(Math.sin(a - fanA0), Math.cos(a - fanA0))); return d; }
      function baseYAt(x, z) { return Math.max(castleSeatY - 2.8 * PM, H(x, z)); }
      var dum2 = new THREE.Object3D();
      var segN = 160, wallSpots = [], merlonSpots = [];
      for (var wi = 0; wi < segN; wi++) {
        var wa = wi / segN * Math.PI * 2;
        if (angDiff(wa) < gateHalf) continue;
        var wx = P.x + Math.cos(wa) * baileyR, wz = P.z + Math.sin(wa) * baileyR;
        wallSpots.push([wx, baseYAt(wx, wz), wz, wa]);
        merlonSpots.push([wx, baseYAt(wx, wz), wz, wa]);
      }
      var wallGeo = track(new THREE.BoxGeometry(2.2 * PM, 8 * PM, 5.6 * PM));
      var walls = new THREE.InstancedMesh(wallGeo, wallMat, wallSpots.length);
      wallSpots.forEach(function (s2, i2) { dum2.position.set(s2[0], s2[1] + 4 * PM, s2[2]); dum2.rotation.set(0, -s2[3], 0); dum2.updateMatrix(); walls.setMatrixAt(i2, dum2.matrix); });
      walls.instanceMatrix.needsUpdate = true; walls.name = 'castle-bailey-wall'; g.add(walls); baileyCounts.wallBlocks = wallSpots.length;
      var merGeo = track(new THREE.BoxGeometry(1.1 * PM, 1.4 * PM, 1.6 * PM));
      var mers = new THREE.InstancedMesh(merGeo, wallMat2, merlonSpots.length * 2);
      var mi2 = 0;
      merlonSpots.forEach(function (s2) {
        [-1.4, 1.4].forEach(function (off) {
          var tx3 = -Math.sin(s2[3]), tz3 = Math.cos(s2[3]);
          dum2.position.set(s2[0] + tx3 * off * PM, s2[1] + 8.7 * PM, s2[2] + tz3 * off * PM); dum2.rotation.set(0, -s2[3], 0); dum2.updateMatrix(); mers.setMatrixAt(mi2++, dum2.matrix);
        });
      });
      mers.instanceMatrix.needsUpdate = true; mers.name = 'castle-bailey-merlons'; g.add(mers); baileyCounts.merlons = mi2;
      /* towers every 30 degrees, offset from the gate */
      var towerGeo = track(new THREE.CylinderGeometry(3 * PM, 3.6 * PM, 16 * PM, 10));
      var capGeo = track(new THREE.ConeGeometry(3.8 * PM, 4 * PM, 10));
      var towerSpots = [];
      for (var ti = 0; ti < 12; ti++) { var ta = fanA0 + (ti + 0.5) * Math.PI / 6; towerSpots.push(ta); }
      var towers = new THREE.InstancedMesh(towerGeo, wallMat, towerSpots.length);
      var caps = new THREE.InstancedMesh(capGeo, wallMat2, towerSpots.length);
      towerSpots.forEach(function (ta, i2) {
        var tx4 = P.x + Math.cos(ta) * baileyR, tz4 = P.z + Math.sin(ta) * baileyR, ty = baseYAt(tx4, tz4);
        dum2.position.set(tx4, ty + 8 * PM, tz4); dum2.rotation.set(0, 0, 0); dum2.updateMatrix(); towers.setMatrixAt(i2, dum2.matrix);
        dum2.position.set(tx4, ty + 18 * PM, tz4); dum2.updateMatrix(); caps.setMatrixAt(i2, dum2.matrix);
      });
      towers.instanceMatrix.needsUpdate = true; caps.instanceMatrix.needsUpdate = true;
      towers.name = 'castle-bailey-towers'; caps.name = 'castle-bailey-tower-caps'; g.add(towers); g.add(caps); baileyCounts.towers = towerSpots.length;
      /* gatehouse: twin taller towers + arch + banners + braziers at the stair-sector gate */
      [-1, 1].forEach(function (sd) {
        var ga = fanA0 + sd * gateHalf * 1.15, gx2 = P.x + Math.cos(ga) * baileyR, gz2 = P.z + Math.sin(ga) * baileyR, gy = baseYAt(gx2, gz2);
        var gt = new THREE.Mesh(towerGeo, wallMat); gt.scale.set(1.25, 1.3, 1.25); gt.position.set(gx2, gy + 10.4 * PM, gz2); gt.name = 'castle-bailey-gate-tower'; g.add(gt); baileyCounts.gateTowers++;
        var gc = new THREE.Mesh(capGeo, wallMat2); gc.scale.set(1.25, 1.2, 1.25); gc.position.set(gx2, gy + 23.2 * PM, gz2); gc.name = 'castle-bailey-gate-cap'; g.add(gc);
        var bn = new THREE.Mesh(new THREE.PlaneGeometry(3.4 * PM, 7 * PM), bannerMat); bn.position.set(gx2 - Math.cos(ga) * 3.9 * PM, gy + 12 * PM, gz2 - Math.sin(ga) * 3.9 * PM); bn.rotation.y = Math.atan2(-Math.cos(ga), -Math.sin(ga)); bn.name = 'castle-bailey-gate-banner'; g.add(bn);
        var bx = P.x + Math.cos(ga) * (baileyR - 5 * PM), bz = P.z + Math.sin(ga) * (baileyR - 5 * PM), by = baseYAt(bx, bz);
        var bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.8 * PM, 0.45 * PM, 0.7 * PM, 8), wallMat2); bowl.position.set(bx, by + 1.2 * PM, bz); bowl.name = 'castle-bailey-brazier'; g.add(bowl);
        var fl = new THREE.Mesh(new THREE.ConeGeometry(0.55 * PM, 1.6 * PM, 8), track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.9 }))); fl.position.set(bx, by + 2.3 * PM, bz); fl.name = 'castle-bailey-brazier-flame'; g.add(fl); baileyCounts.braziers++;
      });
      /* gate jambs (2026-12-01 lane7): flat wall faces whose inner edge sits exactly at
         gatePassHalf, so the visible opening equals the passable opening; they overlap the
         round towers and the nearest wall blocks, leaving no slit. */
      [-1, 1].forEach(function (sd) {
        var ja = fanA0 + sd * (gatePassHalf + 1.8 * PM) / baileyR;
        var jx = P.x + Math.cos(ja) * baileyR, jz = P.z + Math.sin(ja) * baileyR, jy = baseYAt(jx, jz);
        var jamb = new THREE.Mesh(track(new THREE.BoxGeometry(2.2 * PM, 8 * PM, 3.6 * PM)), wallMat);
        jamb.position.set(jx, jy + 4 * PM, jz); jamb.rotation.y = -ja; jamb.name = 'castle-bailey-gate-jamb'; g.add(jamb); baileyCounts.gateJambs++;
      });
      var archY = baseYAt(P.x + Math.cos(fanA0) * baileyR, P.z + Math.sin(fanA0) * baileyR);
      var arch = new THREE.Mesh(new THREE.BoxGeometry(2.2 * PM, 1.6 * PM, 19 * PM), wallMat); arch.position.set(P.x + Math.cos(fanA0) * baileyR, archY + 11 * PM, P.z + Math.sin(fanA0) * baileyR); arch.rotation.y = -fanA0; arch.name = 'castle-bailey-gate-arch'; g.add(arch);
      var archGlow = new THREE.Mesh(new THREE.BoxGeometry(2.3 * PM, 0.35 * PM, 19 * PM), track(new THREE.MeshBasicMaterial({ color: GLOW_DEEP, transparent: true, opacity: 0.8 }))); archGlow.position.set(arch.position.x, archY + 10.1 * PM, arch.position.z); archGlow.rotation.y = -fanA0; archGlow.name = 'castle-bailey-gate-glow'; g.add(archGlow);
      g.userData.bailey = baileyCounts;
    })();

    // Castle ground + access (2026-11-28 tunnels/road lane, Israel: "make sure the road is the
    // only way up and you can't walk up on the terrain"). One ground function feeds BOTH movement
    // paths: __groundHooks (legacy host loop) and __groundAtHooks (player controller — it never
    // read the legacy hook, so the controller walked on raw terrain through the platform). The
    // stair sector is checked BEFORE the tier returns and ramps seat->meetY across the 16 m stair
    // flight, so the controller (stepUp 0.45 m) can climb the flight while the 1.4 m tier risers
    // elsewhere stay unclimbable. Access: crossing the platform outer radius inward is allowed
    // only through the stair sector / road corridor; the host calls __castleAccess.resolve after
    // each on-foot move (world-main castle hunk). Terrain outside the platform (dragon lair,
    // guard camps) stays freely walkable — the gate protects the ascent, not the approach.
    function inStairSector(x, z) {
      var gx = x - P.x, gz = z - P.z;
      var along = gx * dx + gz * dz, side = Math.abs(gx * px + gz * pz);
      return along >= startR && along <= outerR + 8 * PM && side <= halfW + 3;
    }
    function roadNearest(x, z) {
      var bestD = Infinity, bestY = null;
      for (var ri3 = 0; ri3 + 1 < roadPts.length; ri3++) {
        var a3 = roadPts[ri3], b3 = roadPts[ri3 + 1];
        var vx = b3.x - a3.x, vz = b3.z - a3.z, l2 = vx * vx + vz * vz || 1;
        var tt = Math.max(0, Math.min(1, ((x - a3.x) * vx + (z - a3.z) * vz) / l2));
        var dd = Math.hypot(x - a3.x - vx * tt, z - a3.z - vz * tt);
        if (dd < bestD) { bestD = dd; bestY = a3.y + (b3.y - a3.y) * tt; }
      }
      return { d: bestD, y: bestY };
    }
    function castleGroundAt(x, z) {
      var gx = x - P.x, gz = z - P.z, gr = Math.hypot(gx, gz);
      if (inStairSector(x, z)) {
        var along = gx * dx + gz * dz;
        if (along <= padR) return Math.max(castleSeatY, H(x, z));
        var rampLen = Math.max(4 * PM, (roadPts[0].x - P.x) * dx + (roadPts[0].z - P.z) * dz - padR);
        var tt = Math.max(0, Math.min(1, (along - padR) / rampLen));   // the 8-step flight: seat -> road apron (meetY)
        return castleSeatY * (1 - tt) + meetY * tt;
      }
      if (gr <= padR) return Math.max(castleSeatY, H(x, z));
      if (gr <= padR + 6 * PM) return Math.max(castleSeatY - 1.4 * PM, H(x, z));   // tier-1 tread
      if (gr <= padR + 14 * PM) return Math.max(castleSeatY - 2.8 * PM, H(x, z));  // tier-2 tread
      if (gr <= baileyR) return Math.max(castleSeatY - 2.8 * PM, H(x, z));   // bailey courtyard (2026-11-30): between platform skirt and curtain wall
      if (gr > 650 * PM) return null;   // road max radius 619 m + corridor: skip the segment scan elsewhere in the world
      var rn = roadNearest(x, z);
      if (rn.d <= halfW + 3) return rn.y;
      return null;
    }
    function gateCross(pos, prevX, prevZ, R, gateHalfW) {
      var r0 = Math.hypot(prevX - P.x, prevZ - P.z), r1 = Math.hypot(pos.x - P.x, pos.z - P.z);
      if (r0 <= R || r1 > R) return false;   // already inside, or still outside: no crossing to gate
      var vx = pos.x - prevX, vz = pos.z - prevZ, fx = prevX - P.x, fz = prevZ - P.z;
      var a = vx * vx + vz * vz; if (a < 1e-9) return false;
      var b = 2 * (fx * vx + fz * vz), c = fx * fx + fz * fz - R * R;
      var disc = b * b - 4 * a * c; if (disc < 0) return false;
      var t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0 || t > 1) return false;
      var qx = prevX + vx * t, qz = prevZ + vz * t;
      if (gateHalfW != null) {
        /* bailey gate (2026-12-01 lane7): passable exactly where the gate visibly opens
           (|side| <= tower inner edge). The road centreline crosses at lat -2.7 m, inside it. */
        if (Math.abs((qx - P.x) * px + (qz - P.z) * pz) <= gateHalfW) return false;
      } else if (inStairSector(qx, qz) || roadNearest(qx, qz).d <= halfW + 3) return false;   // the road/stair way in
      var qr = Math.hypot(qx - P.x, qz - P.z) || 1, keep = (R + 0.05 * PM) / qr;
      pos.x = P.x + (qx - P.x) * keep; pos.z = P.z + (qz - P.z) * keep;   // stop just outside the rim; tangential slide continues next frame
      return true;
    }
    function castleAccessResolve(pos, prevX, prevZ) {
      if (gateCross(pos, prevX, prevZ, baileyR, gatePassHalf)) return true;   // 2026-11-30: bailey curtain wall gates at the stair sector too
      return gateCross(pos, prevX, prevZ, outerR);
    }
    g.userData.access = { protectedR_m: Math.round(outerR / PM * 10) / 10, padR_m: Math.round(padR / PM * 10) / 10, stairHalfW_m: Math.round((halfW + 3) / PM * 10) / 10, junction: { dist_m: roadInfo.junctionDist_m, tangentDiffDeg: roadInfo.junctionTangentDiffDeg, heightSeam_m: roadInfo.junctionHeightSeam_m } };
    if (typeof window !== 'undefined') {
      window.__groundHooks = window.__groundHooks || [];
      window.__groundHooks.push(function (pos) { return castleGroundAt(pos.x, pos.z); });
      window.__groundAtHooks = window.__groundAtHooks || [];
      window.__groundAtHooks.push(function (x, z) { return castleGroundAt(x, z); });
      window.__castleAccess = {
        resolve: castleAccessResolve, groundAt: castleGroundAt,
        inStairSector: inStairSector,
        inRoadCorridor: function (x, z) { return roadNearest(x, z).d <= halfW + 3; },
        center: { x: P.x, z: P.z }, dir: [dx, dz], padR: padR, outerR: outerR, baileyR: baileyR, seatY: castleSeatY,
        baileyGateHalfW_m: Math.round(gatePassHalf / PM * 100) / 100,   // 2026-12-01 lane7: passable bailey-gate half-width (= visible tower inner edge)
        roadPath: roadPts.map(function (p) { return { x: p.x, z: p.z, y: p.y }; })
      };
    }

    group.add(g);
    placedList.push({ m: g, x: P.x, z: P.z, r: outerR });
    return castleSeatY;
  }

  // ── per-realm model manifests (dx/dz = fraction of biome radius; w = fraction too) ──
  // MAP v2: realm models come from the master list in world-layout.js (real sizes); literal below = v1 fallback
  // Pass 5 (2026-11-28): volcano ownership + lift semantics mirror world-volcano.js — with ?volcano=1 the
  // volcano module mounts these models itself (mounting here too double-places them), and layout y is a
  // shelf lift that only the animated volcano-dragon keeps (mountModel applies y solely to anim:'dragon';
  // applying it to every model floated fortress/tower/ritual-circle 6.6u = 1.7 m over the terrain).
  // Map v4 drops the static volcano-dragon entirely (real flying dragons replace it), same as volcano.js.
  var _volcanoOwned = typeof location !== 'undefined' && /[?&]volcano=1\b/.test(location.search || '');
  var _mv2 = layout.realmModelsFor ? ['darkforest', 'suburb', 'meadow', 'forest', 'arctic', 'desert', 'void', 'ocean', 'volcano']  /* MISSING-BUILDINGS fix: 'volcano' was missing, so the 6 volcano realm models were never even listed */.map(function (r) {
    return { biome: r, models: layout.realmModelsFor(r)
      .filter(function (m) { return !(r === 'volcano' && _volcanoOwned) && !(layout.mapVersion === 'v4' && m.id === 'volcano-dragon'); })
      .map(function (m) { return { id: m.id, abs: true, x: m.x, z: m.z, w: m.w, y: m.y || 0, ry: m.ry || 0, office: m.office, url: m.url, anim: m.anim }; }) };
  }).filter(function (mf) { return mf.models.length; }) : [];
  var MANIFESTS = _mv2.length ? _mv2 : [
    { biome: 'darkforest', models: [
      { id: 'castle-siege',          dx: 0,     dz: 0,     w: 0.72, ry: 0.4 },
      { id: 'prop-obsidian-rocks',  dx: 0.52,  dz: -0.4,  w: 0.20, ry: 0 },
      { id: 'prop-obsidian-rocks',  dx: -0.55, dz: 0.45,  w: 0.24, ry: 1.2 },
      { id: 'prop-crystal-cluster', dx: 0.58,  dz: 0.5,   w: 0.16, ry: 0.6 },
      { id: 'prop-crystal-cluster', dx: -0.5,  dz: -0.52, w: 0.14, ry: 2.1 },
      { id: 'prop-crystal-cluster', dx: 0.1,   dz: 0.62,  w: 0.18, ry: 1.5 },
    ]},
    { biome: 'suburb', models: [
      { id: 'bld-apartment-pod-block', dx: -0.5, dz: 0.35, w: 0.62, ry: 0.2 },
      { id: 'bld-inverted-cube-hab',   dx: -0.15, dz: -0.5, w: 0.55, ry: -0.3 },
      { id: 'bld-neon-observatory',    dx: 0.45, dz: 0.4,  w: 0.60, ry: 0.5, office: true },
      { id: 'bld-sea-terrace-spire',   dx: 0.55, dz: -0.2, w: 0.58, ry: -0.6, office: true },
      { id: 'bld-holo-market-v2',      dx: 0.0,  dz: 0.55, w: 0.50, ry: 3.14 },
    ]},
    { biome: 'meadow', models: [
      { id: 'homes-mushroom-pods', dx: 0,     dz: 0,     w: 0.85, ry: 0 },
      { id: 'homes-mushroom-pods', dx: -0.5,  dz: 0.4,   w: 0.5,  ry: 0.8 },
      { id: 'homes-mushroom-pods', dx: 0.45,  dz: -0.42, w: 0.45, ry: 2.4 },
    ]},
  ];

  function fallback(cfg, w) {
    var g = new THREE.Group();
    var core = new THREE.Mesh(track(new THREE.BoxGeometry(w * 0.35, w * 0.45, w * 0.35)),
      track(new THREE.MeshStandardMaterial({ color: 0x141a24, roughness: 0.6, metalness: 0.35, emissive: 0x0a1420, emissiveIntensity: 0.3 })));
    core.position.y = w * 0.22; g.add(core);
    return g;
  }

  // MISSING-BUILDINGS fix (2026-11-11): the 2026-10-11 removal is reversed — realm buildings
  // (bld-*/homes-*/hero-* + volcano) build by DEFAULT now. The old ?realmbuildings=1 opt-in
  // never worked anyway: its regex held a raw backspace byte (0x08) instead of \b, so it
  // could never match a URL. ?realmbuildings=0 opts back out. Distance-hide in update()
  // stays the perf control (tier-scaled, fog-covered).
  if (typeof location !== 'undefined' && /[?&]realmbuildings=0\b/.test(location.search || '')) {
    MANIFESTS.forEach(function (mf) { mf.models = mf.models.filter(function (c) { return !/^(bld-|homes-|hero-)/.test(String(c.id)) || /^hero-castle/.test(String(c.id)); }); });
  }
  MANIFESTS.forEach(function (mf) {
    var b = biome(mf.biome);
    if (!b) return;
    mf.models.forEach(function (cfg) {
      var P = place(b, cfg);
      function mount(m, fromGLB) {
        if (fromGLB) m.traverse(function (o) {
          if (o.isMesh && o.material && o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
        });
        var yOff = fit(m, P.w);
        var fitSize = null;
        try { fitSize = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()); } catch (e) {}
        m.name = 'realm-' + mf.biome + '-' + cfg.id + (cfg.office ? '-office' : '');
        var gH = opts.heightAt ? opts.heightAt(P.x, P.z) : 0;   // MAP v3: sit ON the terrain (was hard y=0 — models sank/floated)
        var seatY = gH + (cfg.anim === 'dragon' ? (cfg.y || 0) : 0);   // Pass 5: layout y is the volcano shelf lift — only the animated dragon keeps it (world-volcano.js mountModel semantics); everything else sits on the terrain
        if (cfg.id === 'hero-castle' && fitSize) seatY = buildCastleGrounds(P, fitSize.x / 2, fitSize.z / 2, cfg.ry || 0);
        m.position.set(P.x, seatY + yOff, P.z);
        m.rotation.y = cfg.ry || 0;
        group.add(m);
        placed++;
        // track for the distance-hide: bounding radius from the fitted box (computed once per model at load)
        try {
          var bb = new THREE.Box3().setFromObject(m), bsz = bb.getSize(new THREE.Vector3());
          placedList.push({ m: m, x: P.x, z: P.z, r: Math.max(bsz.x, bsz.z) * 0.6 });
        } catch (e) { placedList.push({ m: m, x: P.x, z: P.z, r: P.w * 0.6 }); }
        if (window.__registerPlaceable) window.__registerPlaceable('realm:' + mf.biome + ':' + cfg.id, m, { source: 'world-layout.js realmModels', realm: mf.biome, id: cfg.id });
      }
      if (opts.loader) {
        opts.loader.load(cfg.url || ('/assets/models/' + cfg.id + '.glb'), function (g) { mount(g.scene, true); },
          undefined, function () { mount(fallback(cfg, P.w), false); });
      } else {
        mount(fallback(cfg, P.w), false);
      }
    });
  });

  var api = {
    group: group,
    count: function () { return placed; },
    update: function (t, camPos) {   // distance-hide far realm GLBs — throttled 2×/s, never per-frame
      var cam = camPos || (window.__w3dDebug && window.__w3dDebug.camera && window.__w3dDebug.camera.position); if (!cam || !placedList.length) return;
      upAcc += 0.016; if (upAcc < 0.5 && upCam && Math.abs(cam.x - upCam.x) + Math.abs(cam.z - upCam.z) < 200) return;
      upAcc = 0; upCam = { x: cam.x, z: cam.z };
      // hide radius scales with the FPS governor's tier — weak GPUs hide farther-out landmarks sooner.
      // Everything is fog-covered at these distances (base 0.0006 × ~4 u/m), so the hide is invisible;
      // a model reappears the moment you approach. Full quality (ULTRA) never hides.
      var qi = window.__w3dTierIdx, hideM = qi === 0 ? 900 : qi === 1 ? 1200 : qi === 2 ? 1800 : qi === 3 ? 2400 : Infinity;
      var h2 = hideM * hideM;
      for (var i = 0; i < placedList.length; i++) {
        var e = placedList[i], dx = e.x - cam.x, dz = e.z - cam.z;
        e.m.visible = (dx * dx + dz * dz) < h2;
      }
    },
    dispose: function () {
      scene.remove(group);
      disposables.forEach(function (d) { if (d.geometry) d.geometry.dispose(); if (d.material) d.material.dispose(); });
      try { if (window.__worldRealmProps === api) delete window.__worldRealmProps; } catch (e) {}
    },
  };
  try { window.__worldRealmProps = api; } catch (e) {}
  return api;
};
