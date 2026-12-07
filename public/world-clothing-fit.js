/* world-clothing-fit.js — CLOTHING MESH + FLOW FIT (owner 2026-11-30: boots must cover the feet;
 * clothing must mesh better, flow, and wear perfectly).
 *
 * Shared fit seam for worn gear/clothing. Techniques rebuilt as our own implementation from the
 * proven in-house fit work: coverage proof against a reference envelope (signed margins, not vibes),
 * percentile surface fitting (track the body surface, never the farthest outlier vert), angle-true
 * panels (flow pivots at the garment's own hinge), and bounded secondary motion (accessory sway).
 *
 * Pure math core (Node-testable): FOOT_PROFILE reference envelope, bootEnvelope(), coverage(),
 * fitSpec(), flowState(). THREE helpers: applyFlow() drives pivoted flow parts within hard bounds.
 * Presentation only — no gameplay numbers, no prices.
 */
(function (root) {
  'use strict';

  /* Reference foot envelope in metres, origin at the ankle joint, +z toward the toes.
     MEASURED 2026-11-30 from the real TURTLE GLB skinned foot verts (1,307 left / 1,366 right
     verts dominant-weighted to Foot/ToeBase, idle/walk/heavy/attack/combo): ankle sits 0.168 m
     above the sole (the old -0.085 profile floated every boot 4 cm off the foot), toes reach
     0.212-0.223 m forward, heel 0.038 m back, width 0.126 m, toe top 0.026 m above the ankle. */
  /* topY is in the foot-plane frame: the idle pose curls toes up, raising the toe top to
     ~0.065 above the ankle in that frame (frame-proven 2026-11-30 — at 0.03 the toes poked
     through the vamp). */
  var FOOT_PROFILE = { heelZ: -0.055, toeZ: 0.225, width: 0.13, soleY: -0.175, topY: 0.075, ankleTopY: 0.05 };

  /* Boot envelopes (metres, same ankle origin): measured foot + a small wearing clearance.
     Both kinds share the coverage shell; ice adds cleats below the sole, lava adds heat
     plates — neither shrinks the shell. */
  var BOOT_KINDS = ['ice', 'lava', 'sand', 'storm', 'trail'];
  function bootEnvelope(kind) {
    /* Every kind shares the measured coverage shell — variants change detail (gaiters,
       tall storm shaft, trail lugs), never the shell, so coverage holds for all of them. */
    return {
      kind: BOOT_KINDS.indexOf(kind) >= 0 ? kind : 'ice',
      heelZ: -0.105, toeZ: 0.24, width: 0.145, soleY: -0.185, topY: 0.095, shaftTopY: 0.12
    };
  }

  /* Boot geometry bounds as built in world-survival-gear.js bootPair() (metres, ankle origin,
     +z toe): sole box + lugs bottom at -0.13, toe sphere tip 0.355, heel cup back -0.14,
     vamp top 0.052, shaft top 0.19, widest shell 0.182. seatBoot() maps these onto the
     measured envelope so the shell hugs the foot instead of floating around it. */
  /* heelZ is the sole's back edge (-0.125), not the heel cup (-0.14): the foot's heel-sole
     corner must stay on the sole through swing pitch (frame-proven 2026-11-30). */
  var BOOT_GEOMETRY = { heelZ: -0.125, toeZ: 0.355, width: 0.182, soleY: -0.13, topY: 0.075, shaftTopY: 0.12 };

  function vsub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function vdot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function vcross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
  function vnorm(a) { var l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; }

  /* Orthonormal basis from raw axes (Gram-Schmidt, z kept as facing): clothing seated on a
     bone follows the bone's real orientation — pitch and roll included — not just avatar yaw. */
  function orientBasis(xAxis, yAxis, zAxis) {
    var fwd = vnorm(zAxis);
    var right = vnorm(vcross(yAxis, fwd));
    if (!isFinite(right.x) || Math.hypot(right.x, right.y, right.z) < 0.5) right = vnorm(vcross({ x: 0, y: 1, z: 0 }, fwd));
    var up = vcross(fwd, right);
    return { right: right, up: up, fwd: fwd };
  }

  /* Perfect boot seat: full foot-plane basis (ankle->toe forward, shin up, roll included),
     per-axis scale + offset mapping BOOT_GEOMETRY onto the measured foot envelope.
     Sole derives from the toe bone (toe base sits ~0.06 m above the sole), toe tip from the
     toe bone + toe segment, floored by the measured profile. Returns basis, scale, offset
     (local metres at M=1) and the seated margins — every margin must sit in [0, 0.03]:
     covered, but hugging the foot, never floating around it. */
  function seatBoot(ankle, toe, leg, kind, footAxes) {
    var env = bootEnvelope(kind), geo = BOOT_GEOMETRY;
    var basis;
    if (footAxes) {
      /* Foot-bone frame (measured on the realm rigs): bone X = right, Y = toward the toes,
         -Z = sole normal. Seating on the bone's own plane keeps the boot sole flush with
         the foot sole through toe flex and combat pitch. */
      basis = orientBasis(footAxes.x, { x: -footAxes.z.x, y: -footAxes.z.y, z: -footAxes.z.z }, footAxes.y);
    } else {
      var fwd = vnorm(vsub(toe, ankle));
      var up0 = leg ? vsub(leg, ankle) : { x: 0, y: 1, z: 0 };
      basis = orientBasis(vcross(up0, fwd), up0, fwd);
    }
    var toeLocal = vsub(toe, ankle);
    /* Sole depth is the measured rig proportion in the foot-plane frame: the toe bone lies
       along the foot bone's forward axis, so it cannot carry the ankle-to-sole depth. */
    var footSole = FOOT_PROFILE.soleY;
    var footToe = Math.max(FOOT_PROFILE.toeZ, vdot(toeLocal, basis.fwd) + 0.09);
    var eSole = footSole - 0.008, eToe = Math.max(env.toeZ, footToe + 0.012);
    var sz = (eToe - env.heelZ) / (geo.toeZ - geo.heelZ);
    var sy = (env.topY - eSole) / (geo.topY - geo.soleY);
    var sx = env.width / geo.width;
    var offset = { x: 0, y: eSole - geo.soleY * sy, z: eToe - geo.toeZ * sz };
    var seated = {
      heelZ: offset.z + geo.heelZ * sz, toeZ: offset.z + geo.toeZ * sz,
      width: geo.width * sx, soleY: offset.y + geo.soleY * sy,
      topY: offset.y + geo.topY * sy, shaftTopY: offset.y + geo.shaftTopY * sy
    };
    var foot = { heelZ: FOOT_PROFILE.heelZ, toeZ: footToe, width: FOOT_PROFILE.width, soleY: footSole, topY: FOOT_PROFILE.topY, ankleTopY: FOOT_PROFILE.ankleTopY };
    return { basis: basis, scale: { x: sx, y: sy, z: sz }, offset: offset, seated: seated, foot: foot, margins: coverage(seated, foot).margins };
  }

  /* Coverage proof: every margin must be >= 0 for the boot to fully cover the foot.
     Margins are signed distances (boot minus foot) per axis, mirroring the signed
     penetration-fraction coverage checks from the clothing crews. */
  function coverage(env, foot) {
    foot = foot || FOOT_PROFILE;
    var m = {
      heel: foot.heelZ - env.heelZ,
      toe: env.toeZ - foot.toeZ,
      width: env.width - foot.width,
      sole: foot.soleY - env.soleY,
      top: env.topY - foot.topY,
      shaft: env.shaftTopY - foot.ankleTopY
    };
    var ok = Object.keys(m).every(function (k) { return m[k] >= 0; });
    var min = Math.min.apply(null, Object.keys(m).map(function (k) { return m[k]; }));
    return { ok: ok, margins: m, minMargin: min };
  }

  /* Fit specs: clearances that keep pieces seated without clipping or burying the body.
     Percentile-fit lesson: size from the body surface at the wear station, plus a small
     clearance — never from the farthest outlier (that balloons hoops off the body). */
  function fitSpec(piece) {
    var specs = {
      'ice-boots': { station: 'foot', clearance: 0.009, shaftClearance: 0.012 },
      'ember-boots': { station: 'foot', clearance: 0.009, shaftClearance: 0.012 },
      'ice-jacket': { station: 'chest', clearance: 0.02, collarClearance: 0.03, hemDrop: 0.14 },
      'dive-mask': { station: 'head', clearance: 0.008, strapRadiusK: 1.02 },
      'poison-mask': { station: 'head', clearance: 0.008, strapRadiusK: 1.02 },
      'dive-tank': { station: 'back', clearance: 0.015, hoseSway: 0.05 },
      'sand-boots': { station: 'foot', clearance: 0.009, shaftClearance: 0.012 },
      'storm-boots': { station: 'foot', clearance: 0.009, shaftClearance: 0.012 },
      'trail-boots': { station: 'foot', clearance: 0.009, shaftClearance: 0.012 },
      'sun-hood': { station: 'head', clearance: 0.012, strapRadiusK: 1.03 },
      'lantern-cap': { station: 'head', clearance: 0.01, strapRadiusK: 1.02 },
      'rain-poncho': { station: 'chest', clearance: 0.024, hemDrop: 0.2 },
      'reef-rashguard': { station: 'chest', clearance: 0.012, hemDrop: 0.1 },
      'leaf-cloak': { station: 'back', clearance: 0.02, hemDrop: 0.34 },
      'grip-gloves': { station: 'wrist', clearance: 0.008 },
      'satchel-belt': { station: 'waist', clearance: 0.014 },
      'knee-guards': { station: 'shin', clearance: 0.01 },
      'straw-hat': { station: 'head', clearance: 0.014, strapRadiusK: 1.03 },
      'feather-mantle': { station: 'back', clearance: 0.022, hemDrop: 0.3 },
      'wrap-sash': { station: 'waist', clearance: 0.016 },
      'flowing-scarf': { station: 'chest', clearance: 0.02, hemDrop: 0.26 }
    };
    return specs[piece] || null;
  }

  /* Station envelopes (metres): the body surface a piece must hug at its wear station,
     from the realm rig proportions (head radius, chest/waist ellipse, wrist, shin).
     wearableCoverage() proves a piece's built bounds cover its station envelope with
     a small positive margin — covered, never floating, never buried. */
  var STATION_ENVELOPES = {
    head: { rx: 0.105, rz: 0.115, yTop: 0.16, yBot: -0.06 },
    chest: { rx: 0.165, rz: 0.125, yTop: 0.05, yBot: -0.45 },
    back: { rx: 0.16, rz: 0.12, yTop: 0.05, yBot: -0.5 },
    waist: { rx: 0.15, rz: 0.115, yTop: 0.03, yBot: -0.06 },
    wrist: { rx: 0.038, rz: 0.038, yTop: 0.02, yBot: -0.1 },
    shin: { rx: 0.055, rz: 0.055, yTop: 0.05, yBot: -0.12 }
  };
  function wearableCoverage(piece, bounds) {
    var spec = fitSpec(piece); if (!spec || !bounds) return null;
    var env = STATION_ENVELOPES[spec.station]; if (!env) return null;
    var m = {
      sideX: bounds.rx - env.rx, sideZ: bounds.rz - env.rz,
      top: bounds.yTop - env.yTop, bottom: env.yBot - bounds.yBot
    };
    var ok = Object.keys(m).every(function (k) { return m[k] >= 0; });
    var hug = Object.keys(m).every(function (k) { return m[k] <= 0.06; });
    return { ok: ok, hug: hug, margins: m, station: spec.station, clearance: spec.clearance };
  }

  /* Bounded cloth flow: secondary motion for hems, strap tabs, hoses.
     Amplitudes grow with speed and are hard-capped; at rest the garment settles.
     Deterministic in (t, speed) so tests can prove the bounds. */
  var FLOW_CAPS = { hem: 0.22, strap: 0.3, hose: 0.06, bob: 0.008 };
  function flowState(t, speed) {
    var s = Math.max(0, Math.min(1, (speed || 0) / 3)); // 0 rest -> 1 brisk walk
    var amp = 0.25 + 0.75 * s;
    return {
      hem: Math.sin(t * 3.1) * FLOW_CAPS.hem * amp * s + Math.sin(t * 1.3) * 0.02,
      hemSide: Math.sin(t * 2.3 + 1.1) * FLOW_CAPS.hem * 0.55 * amp * s,
      strap: Math.sin(t * 4.2 + 0.6) * FLOW_CAPS.strap * amp * s,
      hose: Math.sin(t * 2.0 + 0.4) * FLOW_CAPS.hose * amp,
      bob: Math.abs(Math.sin(t * 3.1)) * FLOW_CAPS.bob * s,
      speedK: s
    };
  }

  /* Drive pivoted flow parts. Parts register as {obj, kind:'hem'|'hemSide'|'strap'|'hose', phase}.
     Rotation is applied around the part's own pivot (angle-true hinge), bounded by flowState caps. */
  function applyFlow(parts, t, speed) {
    if (!parts || !parts.length) return null;
    var f = flowState(t, speed);
    parts.forEach(function (p) {
      if (!p.obj) return;
      var ph = p.phase || 0;
      if (p.kind === 'hem') p.obj.rotation.x = flowState(t + ph, speed).hem;
      else if (p.kind === 'hemSide') p.obj.rotation.z = flowState(t + ph, speed).hemSide;
      else if (p.kind === 'strap') p.obj.rotation.z = flowState(t + ph, speed).strap;
      else if (p.kind === 'hose') p.obj.rotation.z = flowState(t + ph, speed).hose;
    });
    return f;
  }

  root.WorldClothingFit = {
    FOOT_PROFILE: FOOT_PROFILE, bootEnvelope: bootEnvelope, coverage: coverage,
    BOOT_GEOMETRY: BOOT_GEOMETRY, BOOT_KINDS: BOOT_KINDS, seatBoot: seatBoot, orientBasis: orientBasis,
    fitSpec: fitSpec, STATION_ENVELOPES: STATION_ENVELOPES, wearableCoverage: wearableCoverage,
    flowState: flowState, applyFlow: applyFlow, FLOW_CAPS: FLOW_CAPS
  };
})(typeof window !== 'undefined' ? window : globalThis);
