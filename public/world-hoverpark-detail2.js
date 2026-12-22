/* world-hoverpark-detail2.js — HOVERSKATE PARK coliseum detail, pass 2 (additive, presentation only).
 *
 * Sits ON TOP of world-hoverpark-k40.js without touching it: no ride surfaces, no height /
 * collision / seat / rail / door changes, no new lights, no text or canvas, no new mechanics.
 * It deliberately does NOT duplicate what K40 already ships (PR #69 seats/rails and the
 * league dress): horizontal stand banners, diagonal lighting rigs at r63, crowd figures +
 * glowsticks, bowl grid-floor canvas, tier tread tiles, seat pedestals/row trim. This pass
 * dresses the parts K40 leaves bare — the rim wall and the outer concourse:
 *
 *   pennant banners   vertical CYON/MAGMA pennants on the inner rim wall (r147.5), gold rod+stripe
 *   floodlight pylons outer coliseum pylons at r132, offset 22.5deg so they clear the diagonal
 *                     electric ramps and line up behind the real speed pads; emissive heads only
 *   goal rings        CYON east / MAGMA west team rings over the concourse at bx=+-78 (visual
 *                     league dressing only — no scoring is wired to them, do not advertise any)
 *   boost pads        flush chevron inlay on the REAL K40 speed pads (r75, angle pi/8 + j*pi/4,
 *                     the exact trigger centres in world-hoverpark-k40.js) so the existing burst
 *                     finally reads on the floor; this module adds no trigger of its own
 *   rim-wall chevrons instanced chevron arms low on the inner rim wall (r148.6, y8)
 *   crowd glow dots   small glow dots at crowd chest height over the stand arcs (the existing
 *                     glowsticks sit above heads; these are a separate, lower sparkle layer)
 *   floor tile inlay  diamond tile rings on the outer concourse (r76..124), skipping the
 *                     electric-ramp footprints, the drop ramp, and the speed-pad discs
 *
 * Palette is exactly four colours, CYON vs MAGMA: obsidian #0B1020, cyan #00D4FF,
 * gold #D4AF37, magenta #FF2E9E. Coloured instancing is split one InstancedMesh per colour
 * (never instanceColor over a tinted base), so every rendered colour is a palette colour.
 *
 * Kit-local metres, same frame as K40 stands/league dress: x=bx, z=-by, park floor y=0.4,
 * bowl centre origin, door on the city wall at by=-150, drop ramp at by>50. The group takes
 * the kit transform (anchor, rotation.y=atan2(-anchor.x,-anchor.z), scale U).
 *
 *   WorldHoverParkDetail2.attach({ THREE, scene, anchor:{x,z}, U, baseY, quality, rotationY? })
 *     -> { group, stats, plan, dispose() }   (null if THREE/scene/anchor are missing)
 *   WorldHoverParkDetail2.plan(quality) -> pure placement plan (no THREE needed; testable)
 * quality: 'low' | 'med' | 'high' (also 0|1|2, 'medium'); default 'med'. Quality gates
 * density only — structural pieces (pylons, goal rings, the 8 real boost pads) never vanish.
 */
(function (root) {
  'use strict';

  var PALETTE = { obsidian: 0x0B1020, cyan: 0x00D4FF, gold: 0xD4AF37, magenta: 0xFF2E9E };
  var FLOOR_Y = 0.4;                 // K40 park floor height (prof() base), kit-local metres
  var DOOR_ANGLE = -Math.PI / 2;     // entry door sector on the rim wall (bx=0, by=-150)
  // K40 spectator-stand constants (copied values, read-only): crowd dots reuse the seat arcs.
  var STAND = { rIn: 50.5, depth: 2, rows: 4, rise: 0.8, base: 9.2, halfSpan: 32 * Math.PI / 180,
    pitch: 1.7, centres: [0, Math.PI / 2, Math.PI, Math.PI * 1.5],
    aisles: [0, 21 * Math.PI / 180, -21 * Math.PI / 180] };
  // Real K40 speed-pad trigger centres: r75 at pi/8 + j*pi/4 (see the speed-pad tick in K40).
  var SPEED_PADS = [];
  for (var sp = 0; sp < 8; sp++) {
    var spa = Math.PI / 8 + sp * Math.PI / 4;
    SPEED_PADS.push({ bx: Math.cos(spa) * 75, by: Math.sin(spa) * 75, angle: spa });
  }

  var TIERS = {
    low:  { bannerStep: 30, chevronStep: 20, pylons: 4, ringDots: 8,  padChevrons: 2,
            crowdEvery: 6, tileRings: [84, 116],        tileSpacing: 11 },
    med:  { bannerStep: 15, chevronStep: 10, pylons: 8, ringDots: 12, padChevrons: 3,
            crowdEvery: 3, tileRings: [76, 96, 124],    tileSpacing: 8 },
    high: { bannerStep: 10, chevronStep: 7.5, pylons: 8, ringDots: 24, padChevrons: 4,
            crowdEvery: 2, tileRings: [76, 88, 108, 124], tileSpacing: 5.5 }
  };

  function normQuality(q) {
    if (q === 0 || q === 'low') return 'low';
    if (q === 2 || q === 'high') return 'high';
    return 'med';   // 'med' | 'medium' | 1 | anything else
  }
  function teamColor(bx) { return bx >= 0 ? 'cyan' : 'magenta'; }   // CYON east, MAGMA west
  function nearDoor(angle, halfWidth) {
    var d = Math.atan2(Math.sin(angle - DOOR_ANGLE), Math.cos(angle - DOOR_ANGLE));
    return Math.abs(d) < halfWidth;
  }
  // Electric launch-ramp footprint (K40 prof()): diagonals, u in (0,24), |v|<6 from r88.
  function onElectricRamp(bx, by) {
    for (var k = 0; k < 4; k++) {
      var a = Math.PI / 4 + k * Math.PI / 2;
      var u = bx * Math.cos(a) + by * Math.sin(a) - 88;
      var v = -bx * Math.sin(a) + by * Math.cos(a);
      if (u > -2 && u < 26 && Math.abs(v) < 7.5) return true;
    }
    return false;
  }

  /* Pure placement plan. Every item: { bx, by, y, angle, color } in kit-local metres,
   * plus feature-specific fields. Counts are quality-gated and monotonic low<=med<=high. */
  function plan(quality) {
    var q = normQuality(quality), T = TIERS[q];
    var P = { quality: q, banners: [], pylons: [], goalRings: [], ringDots: [],
              boostPads: [], chevrons: [], crowdDots: [], tiles: [] };

    // Pennant banners on the inner rim wall, clear of the door sector.
    for (var ba = 0; ba < 360; ba += T.bannerStep) {
      var bang = ba * Math.PI / 180;
      if (nearDoor(bang, 9 * Math.PI / 180)) continue;
      var bbx = Math.cos(bang) * 147.5, bby = Math.sin(bang) * 147.5;
      P.banners.push({ bx: bbx, by: bby, y: 19, angle: bang, color: teamColor(bbx), w: 4.6, h: 10 });
    }

    // Floodlight pylons: 22.5deg offset axes (behind the speed pads, off the ramps/door/drop).
    for (var pi = 0; pi < T.pylons; pi++) {
      var pang = Math.PI / 8 + pi * (2 * Math.PI / T.pylons);
      P.pylons.push({ bx: Math.cos(pang) * 132, by: Math.sin(pang) * 132, y: FLOOR_Y,
                      angle: pang, color: 'obsidian', height: 34, lamps: 3 });
    }

    // Goal rings over the east/west concourse + gold lamp dots around each rim.
    [-1, 1].forEach(function (side) {
      var ring = { bx: side * 78, by: 0, y: 18, angle: side > 0 ? 0 : Math.PI,
                   color: side > 0 ? 'cyan' : 'magenta', radius: 6.5 };
      P.goalRings.push(ring);
      for (var di = 0; di < T.ringDots; di++) {
        var dt = di / T.ringDots * Math.PI * 2;
        P.ringDots.push({ bx: ring.bx, by: -Math.cos(dt) * ring.radius,
                          y: ring.y + Math.sin(dt) * ring.radius,
                          angle: ring.angle, color: 'gold' });
      }
    });

    // Boost-pad inlay on the 8 real speed pads; chevron count is the quality gate.
    SPEED_PADS.forEach(function (pad) {
      P.boostPads.push({ bx: pad.bx, by: pad.by, y: FLOOR_Y + 0.06, angle: pad.angle,
                         color: teamColor(pad.bx), chevrons: T.padChevrons, size: 7 });
    });

    // Rim-wall chevrons, low on the inner wall, gold every fourth, clear of the door.
    var ci = 0;
    for (var ca = 0; ca < 360; ca += T.chevronStep, ci++) {
      var cang = ca * Math.PI / 180;
      if (nearDoor(cang, 7 * Math.PI / 180)) continue;
      var cbx = Math.cos(cang) * 148.6, cby = Math.sin(cang) * 148.6;
      P.chevrons.push({ bx: cbx, by: cby, y: 8, angle: cang,
                        color: ci % 4 === 0 ? 'gold' : teamColor(cbx) });
    }

    // Crowd glow dots over the stand seat arcs: same centres/rows/aisles/drop-gap as K40
    // seats, chest height (tier + 1.15), pulled 0.55 m toward the bowl off the seat backs.
    var seatIdx = 0;
    STAND.centres.forEach(function (cen, cenI) {
      for (var row = 0; row < STAND.rows; row++) {
        var rc = STAND.rIn + STAND.depth * (row + 0.5) - 0.55;
        var top = STAND.base + row * STAND.rise;
        var step = STAND.pitch / (STAND.rIn + STAND.depth * (row + 0.5));
        var off = (row % 2) * step / 2;
        for (var sa = -STAND.halfSpan + step / 2 + off; sa <= STAND.halfSpan - step / 2 + 1e-6; sa += step) {
          var a2 = cen + sa, bx2 = Math.cos(a2) * rc, by2 = Math.sin(a2) * rc;
          if (cenI === 1 && Math.abs(bx2) < 8.5) continue;              // drop-ramp gap, N stand
          if (STAND.aisles.some(function (al) { return Math.abs(sa - al) * rc < 1.1; })) continue;
          if ((seatIdx++ % T.crowdEvery) !== 0) continue;
          P.crowdDots.push({ bx: bx2, by: by2, y: top + 1.15, angle: a2,
                             color: cenI === 0 ? 'cyan' : cenI === 2 ? 'magenta'
                                  : (seatIdx % 2 ? 'gold' : teamColor(bx2)) });
        }
      }
    });

    // Outer-concourse diamond tile inlay. Skips ramp footprints, drop ramp and pad discs;
    // mostly obsidian with a team-colour accent every 6th tile and gold every 24th.
    T.tileRings.forEach(function (ringR, ringI) {
      var n = Math.max(12, Math.round(2 * Math.PI * ringR / T.tileSpacing));
      for (var ti = 0; ti < n; ti++) {
        var tang = (ti + (ringI % 2) * 0.5) / n * Math.PI * 2;
        var tbx = Math.cos(tang) * ringR, tby = Math.sin(tang) * ringR;
        if (onElectricRamp(tbx, tby)) continue;
        if (Math.abs(tbx) < 7 && tby > 48 && tby < 100) continue;      // drop ramp
        var onPad = SPEED_PADS.some(function (pad) {
          return Math.hypot(tbx - pad.bx, tby - pad.by) < 5.5;
        });
        if (onPad) continue;
        P.tiles.push({ bx: tbx, by: tby, y: FLOOR_Y + 0.04, angle: tang,
                       color: ti % 24 === 0 ? 'gold' : ti % 6 === 0 ? teamColor(tbx) : 'obsidian',
                       size: ringR > 100 ? 3.4 : 2.8 });
      }
    });

    P.counts = { banners: P.banners.length, pylons: P.pylons.length,
      goalRings: P.goalRings.length, ringDots: P.ringDots.length,
      boostPads: P.boostPads.length, chevrons: P.chevrons.length,
      crowdDots: P.crowdDots.length, tiles: P.tiles.length };
    P.counts.total = P.counts.banners + P.counts.pylons + P.counts.goalRings +
      P.counts.ringDots + P.counts.boostPads + P.counts.chevrons +
      P.counts.crowdDots + P.counts.tiles;
    return P;
  }

  function attach(o) {
    if (!o || !o.THREE || !o.scene || !o.anchor) return null;
    var THREE = o.THREE, A = o.anchor;
    var U = o.U || 7 / 1.8;
    var baseY = (typeof o.baseY === 'number') ? o.baseY : (typeof o.g0 === 'number' ? o.g0 : 0);
    var th = (typeof o.rotationY === 'number') ? o.rotationY : Math.atan2(-A.x, -A.z);
    var P = plan(o.quality);

    var group = new THREE.Group();
    group.name = 'park-detail2';
    group.position.set(A.x, baseY, A.z);
    group.rotation.y = th;
    group.scale.setScalar(U);

    // One material per (kind, palette colour); glow = basic/unlit, structure = standard.
    var mats = {};
    function mat(kind, colorName) {
      var key = kind + ':' + colorName;
      if (!mats[key]) {
        mats[key] = kind === 'glow'
          ? new THREE.MeshBasicMaterial({ color: PALETTE[colorName], toneMapped: false,
              side: THREE.DoubleSide })
          : new THREE.MeshStandardMaterial({ color: PALETTE[colorName],
              emissive: PALETTE[colorName],
              emissiveIntensity: colorName === 'obsidian' ? 0.18 : 0.35,
              metalness: 0.55, roughness: 0.4, side: THREE.DoubleSide });
      }
      return mats[key];
    }
    var boxGeo = new THREE.BoxGeometry(1, 1, 1);
    var planeGeo = new THREE.PlaneGeometry(1, 1);
    var cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
    var sphereGeo = new THREE.SphereGeometry(0.5, 8, 6);
    var torusGeo = new THREE.TorusGeometry(1, 0.055, 8, 48);

    var Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
    // Kit-local matrix: position (bx, y, -by), yaw about Y, optional tilt about local Z
    // (chevron arms), then scale. Yaw conventions match K40 (tangent = angle + pi/2).
    function M4(bx, y, by, yaw, sx, sy, sz, tiltZ) {
      var q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
      if (tiltZ) q.multiply(new THREE.Quaternion().setFromAxisAngle(Z_AXIS, tiltZ));
      return new THREE.Matrix4().compose(
        new THREE.Vector3(bx, y, -by), q, new THREE.Vector3(sx, sy, sz));
    }
    // Split a transform list by palette colour -> one InstancedMesh per colour present.
    function instByColor(geo, kind, items, name) {
      var byColor = {};
      items.forEach(function (it) { (byColor[it.color] = byColor[it.color] || []).push(it.m); });
      Object.keys(byColor).forEach(function (colorName) {
        var xf = byColor[colorName];
        var im = new THREE.InstancedMesh(geo, mat(kind, colorName), xf.length);
        im.name = name + '-' + colorName;
        xf.forEach(function (m, i) { im.setMatrixAt(i, m); });
        im.instanceMatrix.needsUpdate = true;
        if (im.computeBoundingSphere) im.computeBoundingSphere();
        group.add(im);
      });
    }
    function tag(items, make) {
      return items.map(function (it) { return { color: it.color, m: make(it) }; });
    }

    // Pennant banners: cloth plane facing the bowl centre + gold rod and mid stripe.
    instByColor(planeGeo, 'structure', tag(P.banners, function (b) {
      return M4(b.bx, b.y, b.by, b.angle - Math.PI / 2, b.w, b.h, 1);
    }), 'detail2-banner');
    var bannerTrim = [];
    P.banners.forEach(function (b) {
      bannerTrim.push({ color: 'gold', m: M4(b.bx, b.y + b.h / 2 + 0.15, b.by, b.angle + Math.PI / 2, b.w + 0.7, 0.22, 0.22) });
      bannerTrim.push({ color: 'gold', m: M4(b.bx, b.y, b.by, b.angle + Math.PI / 2, b.w, 0.5, 0.08) });
    });
    instByColor(boxGeo, 'glow', bannerTrim, 'detail2-banner-trim');

    // Floodlight pylons: tapered-look pole (scaled cylinder), base block, crossbar, lamp heads.
    var pylonBody = [], pylonLamps = [];
    P.pylons.forEach(function (p) {
      var tangentYaw = p.angle + Math.PI / 2;
      pylonBody.push({ color: 'obsidian', m: M4(p.bx, p.y + p.height / 2, p.by, 0, 1.5, p.height, 1.5) });
      pylonBody.push({ color: 'obsidian', m: M4(p.bx, p.y + 0.7, p.by, tangentYaw, 4.4, 1.4, 4.4) });
      pylonBody.push({ color: 'obsidian', m: M4(p.bx, p.y + p.height + 0.4, p.by, tangentYaw, 7.6, 0.55, 0.55) });
      for (var li = 0; li < p.lamps; li++) {
        var off = (li - (p.lamps - 1) / 2) * 2.4;
        var lx = p.bx + (-Math.sin(p.angle)) * off - Math.cos(p.angle) * 0.55;
        var ly = p.by + Math.cos(p.angle) * off - Math.sin(p.angle) * 0.55;
        pylonLamps.push({ color: 'gold', m: M4(lx, p.y + p.height - 0.5, ly, tangentYaw, 1.5, 1.0, 0.45) });
      }
    });
    instByColor(cylGeo, 'structure', pylonBody.filter(function (_, i) { return i % 3 === 0; }), 'detail2-pylon-pole');
    instByColor(boxGeo, 'structure', pylonBody.filter(function (_, i) { return i % 3 !== 0; }), 'detail2-pylon-frame');
    instByColor(boxGeo, 'glow', pylonLamps, 'detail2-pylon-lamp');

    // Goal rings: team torus + gold inner torus + obsidian support pylon under each.
    instByColor(torusGeo, 'glow', tag(P.goalRings, function (r) {
      return M4(r.bx, r.y, r.by, Math.PI / 2, r.radius, r.radius, r.radius);
    }), 'detail2-goal-ring');
    instByColor(torusGeo, 'glow', P.goalRings.map(function (r) {
      var inner = r.radius * 0.82;
      return { color: 'gold', m: M4(r.bx, r.y, r.by, Math.PI / 2, inner, inner, inner) };
    }), 'detail2-goal-ring-inner');
    instByColor(boxGeo, 'structure', tag(P.goalRings, function (r) {
      return M4(r.bx, (FLOOR_Y + r.y - r.radius) / 2, r.by, 0, 1.1, r.y - r.radius - FLOOR_Y, 1.1);
    }).map(function (it) { return { color: 'obsidian', m: it.m }; }), 'detail2-goal-ring-post');
    instByColor(sphereGeo, 'glow', tag(P.ringDots, function (d) {
      return M4(d.bx, d.y, d.by, 0, 0.85, 0.85, 0.85);
    }), 'detail2-goal-ring-dot');

    // Boost pads: obsidian flush base + outward chevron arms in the team colour.
    instByColor(boxGeo, 'structure', tag(P.boostPads, function (p) {
      return M4(p.bx, p.y, p.by, p.angle, p.size, 0.12, p.size * 0.72);
    }).map(function (it) { return { color: 'obsidian', m: it.m }; }), 'detail2-boost-pad-base');
    var padArms = [];
    P.boostPads.forEach(function (p) {
      for (var k = 0; k < p.chevrons; k++) {
        var along = -p.size * 0.32 + k * (p.size * 0.64 / Math.max(1, p.chevrons - 1 || 1));
        var cx = p.bx + Math.cos(p.angle) * along, cy = p.by + Math.sin(p.angle) * along;
        [-1, 1].forEach(function (sgn) {
          var armOff = 1.05;
          var ax = cx + (-Math.sin(p.angle)) * armOff * sgn - Math.cos(p.angle) * 0.55;
          var ay = cy + Math.cos(p.angle) * armOff * sgn - Math.sin(p.angle) * 0.55;
          padArms.push({ color: p.color,
            m: M4(ax, p.y + 0.09, ay, p.angle + sgn * 0.72, 2.6, 0.1, 0.62) });
        });
      }
    });
    instByColor(boxGeo, 'glow', padArms, 'detail2-boost-pad-chevron');

    // Rim-wall chevrons: two tilted arms in the tangent/vertical plane, apex up.
    var chevArms = [];
    P.chevrons.forEach(function (c) {
      [-1, 1].forEach(function (sgn) {
        var off = 1.35 * sgn;
        var ax = c.bx + (-Math.sin(c.angle)) * off;
        var ay = c.by + Math.cos(c.angle) * off;
        chevArms.push({ color: c.color,
          m: M4(ax, c.y - 0.75, ay, c.angle - Math.PI / 2, 3.4, 0.55, 0.3, sgn * 0.62) });
      });
    });
    instByColor(boxGeo, 'glow', chevArms, 'detail2-rim-chevron');

    // Crowd glow dots.
    instByColor(sphereGeo, 'glow', tag(P.crowdDots, function (d) {
      return M4(d.bx, d.y, d.by, 0, 0.42, 0.42, 0.42);
    }), 'detail2-crowd-dot');

    // Floor tile inlay: flat diamonds (square rotated 45deg in plan).
    instByColor(boxGeo, 'structure', tag(P.tiles, function (t) {
      return M4(t.bx, t.y, t.by, t.angle + Math.PI / 4, t.size, 0.08, t.size);
    }), 'detail2-floor-tile');

    o.scene.add(group);
    var stats = { quality: P.quality, counts: P.counts,
                  drawCalls: group.children.length, lights: 0 };
    return {
      group: group, stats: stats, plan: P,
      dispose: function () {
        if (group.parent) group.parent.remove(group);
        [boxGeo, planeGeo, cylGeo, sphereGeo, torusGeo].forEach(function (g) {
          if (g.dispose) g.dispose();
        });
        Object.keys(mats).forEach(function (k) { if (mats[k].dispose) mats[k].dispose(); });
      }
    };
  }

  var api = { attach: attach, plan: plan, PALETTE: PALETTE, TIERS: TIERS,
              SPEED_PADS: SPEED_PADS, normQuality: normQuality };
  root.WorldHoverParkDetail2 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
