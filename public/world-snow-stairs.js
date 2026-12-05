/* world-snow-stairs.js — snow-mountain stairways + mountain detail (2026-11-30).
 * Literal snow-stair geometry was missing from every repo checked; this builds it:
 * diagonal stair runs climbing the arctic peaks — steps, landings, rails, lanterns —
 * plus ridge detail (rock fins, snow cornices, summit platforms with view beacons
 * toward the floating cities). Pure plan first (testable), then instanced build.
 * Walkable logic: isOnStair(x,z) + stairHeightAt(x,z) so climb rules can treat the
 * stairs as the sanctioned ascent (road/stair-only where that rule applies). */
(function (root) {
  'use strict';
  var U = 7 / 1.8; // game units per metre (matches terrain v4)

  // Peak anchors in the arctic wedge (metres, plan frame X east / Y north).
  var PEAKS = [
    { id: 'arctic-peak-a', x: -420, y: 1500, name: 'First Stair' },
    { id: 'arctic-peak-b', x: 380, y: 1620, name: 'Second Stair' },
    { id: 'arctic-peak-c', x: -60, y: 1780, name: 'Summit Stair' }
  ];

  function planRun(heightAt, peak, opts) {
    opts = opts || {};
    var stepRise = opts.stepRiseM || 0.55, stepRun = opts.stepRunM || 1.1;
    var width = opts.widthM || 3.2, landingEvery = opts.landingEvery || 18;
    // climb diagonally: direction rotates per peak so runs read as diagonal switchbacks
    var ang = Math.atan2(peak.y, peak.x) + (peak.id === 'arctic-peak-b' ? 0.6 : -0.5);
    var dirX = Math.cos(ang), dirY = Math.sin(ang);
    var baseY = heightAt((peak.x - dirX * 170) * U, -(peak.y - dirY * 170) * U) / U;
    var steps = [], landings = [], lanterns = [];
    var dist = 0, y = baseY, guard = 0, prevGround = baseY;
    var startX = peak.x - dirX * 170, startY = peak.y - dirY * 170;
    var x = startX, yy = startY;
    while (guard++ < 400) {
      var ground = heightAt(x * U, -yy * U) / U;
      if (dist > 30 && y > baseY + 20 && ground < prevGround - 1.5) break; // past the summit — stop, never float
      prevGround = ground;
      y = Math.max(y, ground + 0.25); // tread rides proud of the slope so the run reads on the face
      steps.push({ x: x, y: yy, h: y, w: width, run: stepRun, rise: stepRise, ang: ang });
      dist += stepRun;
      if (steps.length % landingEvery === 0) { landings.push({ x: x, y: yy, h: y, w: width * 1.7 }); lanterns.push({ x: x + width * 0.7, y: yy, h: y + 1.6 }); }
      x += dirX * stepRun; yy += dirY * stepRun;
      if (dist > 220) break;
    }
    var top = steps.length ? steps[steps.length - 1] : { x: peak.x, y: peak.y, h: baseY };
    return { peak: peak, steps: steps, landings: landings, lanterns: lanterns,
      summit: { x: top.x, y: top.y, h: top.h, name: peak.name }, lengthM: dist };
  }

  function planAll(heightAt, opts) {
    return PEAKS.map(function (p) { return planRun(heightAt, p, opts); });
  }

  function makeIndex(plans) {
    var pts = [];
    plans.forEach(function (pl) { pl.steps.forEach(function (s) { pts.push(s); }); pl.landings.forEach(function (l) { pts.push({ x: l.x, y: l.y, h: l.h, w: l.w }); }); });
    return {
      isOnStair: function (gx, gz) {
        var x = gx / U, y = -gz / U;
        for (var i = 0; i < pts.length; i++) { var p = pts[i]; if (Math.abs(p.x - x) < p.w && Math.abs(p.y - y) < p.w) return true; }
        return false;
      },
      stairHeightAt: function (gx, gz) {
        var x = gx / U, y = -gz / U, best = null, bd = 1e9;
        for (var i = 0; i < pts.length; i++) { var p = pts[i], d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (d < bd) { bd = d; best = p; } }
        return best && bd < 36 ? best.h * U : null;
      }
    };
  }

  // Mountain detail plan: rock fins + cornices sampled along high ground.
  function detailPlan(heightAt, opts) {
    opts = opts || {}; var fins = [], cornices = [];
    var seed = 991; function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 260; i++) {
      var x = -900 + rnd() * 1800, y = 1150 + rnd() * 850;
      var h = heightAt(x * U, -y * U) / U;
      if (h < 180) continue;
      if (rnd() < 0.55) fins.push({ x: x, y: y, h: h, s: 4 + rnd() * 14, rot: rnd() * 3.14 });
      else cornices.push({ x: x, y: y, h: h, s: 6 + rnd() * 16, rot: rnd() * 3.14 });
    }
    return { fins: fins, cornices: cornices };
  }

  function build(o) {
    var THREE = o.THREE, scene = o.scene, heightAt = o.heightAt;
    var plans = planAll(heightAt, o), detail = detailPlan(heightAt, o), index = makeIndex(plans);
    var group = new THREE.Group(); group.name = 'snow-stairs'; scene.add(group);
    var stone = new THREE.MeshStandardMaterial({ color: 0x8fa3b5, roughness: 0.85 });
    var snowMat = new THREE.MeshStandardMaterial({ color: 0xeef4fb, roughness: 0.95 });
    var rockMat = new THREE.MeshStandardMaterial({ color: 0x4d5866, roughness: 0.95, flatShading: true });
    var railMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 });
    var lampMat = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb347, emissiveIntensity: 1.6 });
    var M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), YAX = new THREE.Vector3(0, 1, 0);
    function inst(geo, mat, list, place, name) {
      if (!list.length) return 0;
      var im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach(function (it, i) { place(it, i); im.setMatrixAt(i, M4.compose(P, Q, S)); });
      im.instanceMatrix.needsUpdate = true; im.name = name; im.computeBoundingSphere(); group.add(im); return list.length;
    }
    var allSteps = [], allLand = [], allLamp = [], rails = [];
    plans.forEach(function (pl) {
      pl.steps.forEach(function (s, i) { allSteps.push(s); if (i % 3 === 0) rails.push(s); });
      pl.landings.forEach(function (l) { allLand.push(l); });
      pl.lanterns.forEach(function (l) { allLamp.push(l); });
    });
    var box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    // Detailed step: extruded cross-section with a nosing lip and chamfered riser —
    // finished stonework, not a raw box. Unit step: width 1 (x), rise 1 (y), run 1 (z),
    // origin at tread top centre-front so instances seat exactly like the plan.
    function stepGeometry() {
      var sh = new THREE.Shape();
      sh.moveTo(-0.5, -1); sh.lineTo(0.42, -1); sh.lineTo(0.5, -0.72); sh.lineTo(0.5, -0.16);
      sh.lineTo(0.58, -0.08); sh.lineTo(0.58, 0); sh.lineTo(-0.5, 0); sh.closePath();
      var g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1, steps: 1 });
      g.translate(0, 0, -0.5); g.rotateY(Math.PI / 2);
      return g;
    }
    var stepGeo = stepGeometry();
    var nSteps = inst(stepGeo, stone, allSteps, function (s) { Q.setFromAxisAngle(YAX, -s.ang); P.set(s.x * U, s.h * U, -s.y * U); S.set(s.w * U, 0.42 * U, s.run * U * 1.18); }, 'snow-stair-steps');
    var nSnow = inst(box, snowMat, allSteps, function (s) { Q.setFromAxisAngle(YAX, -s.ang); P.set(s.x * U, s.h * U, -s.y * U); S.set(s.w * U * 0.9, 0.07 * U, s.run * U * 0.94); }, 'snow-stair-treads');
    // side stringers: sloped beams carrying each run (one segment per 6 steps, both sides)
    var stringers = [];
    plans.forEach(function (pl) {
      for (var si = 0; si + 6 < pl.steps.length; si += 6) {
        var a = pl.steps[si], b = pl.steps[si + 6];
        [-1, 1].forEach(function (sd) { stringers.push({ a: a, b: b, sd: sd }); });
      }
    });
    var nString = inst(box, stone, stringers, function (sg) {
      var mx = (sg.a.x + sg.b.x) / 2 + Math.sin(sg.a.ang) * sg.a.w * 0.52 * sg.sd, my = (sg.a.y + sg.b.y) / 2 - Math.cos(sg.a.ang) * sg.a.w * 0.52 * sg.sd;
      var mh = (sg.a.h + sg.b.h) / 2 - 0.55, len = Math.hypot(sg.b.x - sg.a.x, sg.b.y - sg.a.y, sg.b.h - sg.a.h);
      var sdir = new THREE.Vector3(sg.b.x - sg.a.x, sg.b.h - sg.a.h, -(sg.b.y - sg.a.y)).normalize();
      Q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sdir);
      P.set(mx * U, mh * U, -my * U); S.set(0.22 * U, 0.5 * U, len * U);
    }, 'snow-stair-stringers');
    // landings: slab + gold trim ring + corner balusters
    var nLand = inst(box, stone, allLand, function (l) { Q.identity(); P.set(l.x * U, (l.h - 0.5) * U, -l.y * U); S.set(l.w * U, 0.5 * U, l.w * U); }, 'snow-stair-landings');
    var trimMat = new THREE.MeshStandardMaterial({ color: 0xd8a83c, roughness: 0.4, metalness: 0.55 });
    var landTrim = [];
    allLand.forEach(function (l) { [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { landTrim.push({ l: l, sx: sx, sz: sz }); }); }); });
    var nTrim = inst(box, trimMat, landTrim, function (tp) { Q.identity(); P.set((tp.l.x + tp.sx * tp.l.w * 0.46) * U, tp.l.h * U, -(tp.l.y + tp.sz * tp.l.w * 0.46) * U); S.set(0.16 * U, 0.85 * U, 0.16 * U); }, 'snow-stair-landing-balusters');
    // rails: turned posts with caps + continuous handrail segments, both sides
    var postGeo = new THREE.CylinderGeometry(0.09 * U, 0.12 * U, 1.0 * U, 8); postGeo.translate(0, 0.5 * U, 0);
    var capGeo = new THREE.SphereGeometry(0.15 * U, 8, 6);
    var railPosts = [];
    rails.forEach(function (s) { [-1, 1].forEach(function (sd) { railPosts.push({ s: s, sd: sd }); }); });
    function railPos(s, sd) { return [s.x + Math.sin(s.ang) * s.w * 0.55 * sd, s.y - Math.cos(s.ang) * s.w * 0.55 * sd]; }
    var nRail = inst(postGeo, railMat, railPosts, function (rp) { var p = railPos(rp.s, rp.sd); Q.identity(); P.set(p[0] * U, rp.s.h * U, -p[1] * U); S.set(1, 1, 1); }, 'snow-stair-rails');
    var nCap = inst(capGeo, trimMat, railPosts, function (rp) { var p = railPos(rp.s, rp.sd); Q.identity(); P.set(p[0] * U, (rp.s.h + 1.04) * U, -p[1] * U); S.set(1, 0.8, 1); }, 'snow-stair-rail-caps');
    var handSegs = [];
    plans.forEach(function (pl) {
      var rp2 = pl.steps.filter(function (s, i) { return i % 3 === 0; });
      for (var hi = 0; hi + 1 < rp2.length; hi++) [-1, 1].forEach(function (sd) { handSegs.push({ a: rp2[hi], b: rp2[hi + 1], sd: sd }); });
    });
    var handGeo = new THREE.CylinderGeometry(0.07 * U, 0.07 * U, 1, 6);
    var nHand = inst(handGeo, railMat, handSegs, function (hs) {
      var pa = railPos(hs.a, hs.sd), pb = railPos(hs.b, hs.sd);
      var dx = pb[0] - pa[0], dy = pb[1] - pa[1], dh = hs.b.h - hs.a.h, len = Math.hypot(dx, dy, dh);
      var dir = new THREE.Vector3(dx, dh, -dy).normalize();
      Q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      P.set((pa[0] + pb[0]) / 2 * U, (hs.a.h + hs.b.h) / 2 * U + 0.98 * U, -(pa[1] + pb[1]) / 2 * U); S.set(1, len * U, 1);
    }, 'snow-stair-handrails');
    // lanterns: post + cage frame + cap + finial + glowing core (finished fixture, not a bare sphere)
    var lampPostGeo = new THREE.CylinderGeometry(0.07 * U, 0.1 * U, 1.5 * U, 7); lampPostGeo.translate(0, 0.75 * U, 0);
    var nLampPost = inst(lampPostGeo, railMat, allLamp, function (l) { Q.identity(); P.set(l.x * U, (l.h - 1.6) * U, -l.y * U); S.set(1, 1, 1); }, 'snow-stair-lantern-posts');
    var cageGeo = new THREE.BoxGeometry(0.44 * U, 0.5 * U, 0.44 * U);
    var cageMat = new THREE.MeshStandardMaterial({ color: 0x2a3442, roughness: 0.5, metalness: 0.6, wireframe: true });
    var nCage = inst(cageGeo, cageMat, allLamp, function (l) { Q.identity(); P.set(l.x * U, l.h * U, -l.y * U); S.set(1, 1, 1); }, 'snow-stair-lantern-cages');
    var lampCapGeo = new THREE.ConeGeometry(0.36 * U, 0.3 * U, 6);
    var nLampCap = inst(lampCapGeo, trimMat, allLamp, function (l) { Q.identity(); P.set(l.x * U, (l.h + 0.38) * U, -l.y * U); S.set(1, 1, 1); }, 'snow-stair-lantern-caps');
    var lampGeo = new THREE.SphereGeometry(0.17 * U, 10, 8);
    var nLamp = inst(lampGeo, lampMat, allLamp, function (l) { Q.identity(); P.set(l.x * U, l.h * U, -l.y * U); S.set(1, 1, 1); }, 'snow-stair-lanterns');
    var finGeo = new THREE.ConeGeometry(1, 1, 5); finGeo.translate(0, 0.5, 0);
    var nFin = inst(finGeo, rockMat, detail.fins, function (f) { Q.setFromAxisAngle(YAX, f.rot); P.set(f.x * U, (f.h - 2) * U, -f.y * U); S.set(f.s * U * 0.5, f.s * U, f.s * U * 0.28); }, 'mountain-rock-fins');
    var nCor = inst(box, snowMat, detail.cornices, function (c) { Q.setFromAxisAngle(YAX, c.rot); P.set(c.x * U, c.h * U, -c.y * U); S.set(c.s * U, 0.5 * U, c.s * U * 0.35); }, 'mountain-cornices');
    // summit platforms + view beacons toward the floating cities
    var beacons = [];
    // 2026-11-30 arctic aurora-city reference: ice spires + glass domes on the summits,
    // stone ring gates at the stair bases, aurora ribbons overhead. Our own builds only.
    var iceMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.82, emissive: 0x3d7ea6, emissiveIntensity: 0.35 });
    var domeMat = new THREE.MeshStandardMaterial({ color: 0xcfeeff, roughness: 0.15, transparent: true, opacity: 0.4, emissive: 0x66d9ff, emissiveIntensity: 0.25, side: THREE.DoubleSide });
    var goldMat = new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.35, metalness: 0.7, emissive: 0x8a6a1f, emissiveIntensity: 0.3 });
    var spires = [];
    detail.fins.forEach(function (f, i) { if (i % 3 === 0) spires.push(f); });
    var spireGeo = new THREE.ConeGeometry(1, 1, 6); spireGeo.translate(0, 0.5, 0);
    var nSpire = inst(spireGeo, iceMat, spires, function (f) { Q.setFromAxisAngle(YAX, f.rot); P.set(f.x * U, (f.h - 1) * U, -f.y * U); S.set(f.s * U * 0.22, f.s * U * 1.6, f.s * U * 0.22); }, 'ice-spires');
    var nDome = 0, nGate = 0;
    plans.forEach(function (pl) {
      var sm = pl.summit;
      var plat = new THREE.Mesh(new THREE.CylinderGeometry(4 * U, 4.6 * U, 0.6 * U, 10), stone);
      plat.position.set(sm.x * U, sm.h * U, -sm.y * U); plat.name = 'summit-platform-' + pl.peak.id; group.add(plat);
      var dome = new THREE.Mesh(new THREE.SphereGeometry(3.4 * U, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
      dome.position.set(sm.x * U, (sm.h + 0.3) * U, -sm.y * U); dome.name = 'summit-dome-' + pl.peak.id; group.add(dome); nDome++;
      var bc = new THREE.Mesh(new THREE.SphereGeometry(0.5 * U, 10, 8), lampMat);
      bc.position.set(sm.x * U, (sm.h + 3.2) * U, -sm.y * U); bc.name = 'summit-beacon-' + pl.peak.id; group.add(bc);
      beacons.push(bc);
      // stone ring gate at the stair base: broken ring + floating tetrahedron (sacred geometry)
      var s0 = pl.steps[0];
      if (s0) {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(3.2 * U, 0.55 * U, 8, 24, Math.PI * 1.55), stone);
        ring.position.set(s0.x * U, (s0.h + 3.4) * U, -s0.y * U); ring.rotation.z = Math.PI * 0.72; ring.rotation.y = -s0.ang;
        ring.name = 'mountain-ring-gate-' + pl.peak.id; group.add(ring); nGate++;
        var tri = new THREE.Mesh(new THREE.TetrahedronGeometry(0.9 * U), goldMat);
        tri.position.set(s0.x * U, (s0.h + 3.4) * U, -s0.y * U); tri.name = 'ring-gate-tetra-' + pl.peak.id; group.add(tri); beacons.push(tri);
      }
    });
    // aurora ribbons over the peaks (night accent; sky cycle owns the main light)
    var auroraMat = new THREE.MeshBasicMaterial({ color: 0x51ffb0, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    var auroras = [];
    plans.forEach(function (pl, i) {
      var ribGeo = new THREE.PlaneGeometry(260 * U, 26 * U, 24, 1);
      var rp = ribGeo.attributes.position;
      for (var vi = 0; vi < rp.count; vi++) { rp.setZ(vi, Math.sin(rp.getX(vi) / U * 0.05 + i * 2) * 8 * U); rp.setY(vi, rp.getY(vi) + Math.sin(rp.getX(vi) / U * 0.03 + i) * 5 * U); }
      ribGeo.computeVertexNormals();
      var rib = new THREE.Mesh(ribGeo, auroraMat);
      rib.position.set(pl.summit.x * U, (pl.summit.h + 90) * U, -pl.summit.y * U);
      rib.rotation.x = -0.35; rib.rotation.y = i * 0.7; rib.name = 'aurora-ribbon-' + pl.peak.id; group.add(rib); auroras.push(rib);
    });
    var stats = { runs: plans.length, steps: nSteps, treads: nSnow, landings: nLand, rails: nRail, lanterns: nLamp, fins: nFin, cornices: nCor, summits: plans.length, spires: nSpire, domes: nDome, gates: nGate, auroras: auroras.length,
      detail: { stringers: nString, landingBalusters: nTrim, railCaps: nCap, handrails: nHand, lanternPosts: nLampPost, lanternCages: nCage, lanternCaps: nLampCap } };
    return { group: group, plans: plans, detail: detail, stats: stats,
      isOnStair: index.isOnStair, stairHeightAt: index.stairHeightAt,
      update: function (t) { lampMat.emissiveIntensity = 1.4 + 0.3 * Math.sin(t * 2.1); auroraMat.opacity = 0.12 + 0.06 * Math.sin(t * 0.4); beacons.forEach(function (b, i) { if (b.geometry && b.geometry.type === 'TetrahedronGeometry') b.rotation.y = t * 0.6 + i; }); } };
  }

  root.WorldSnowStairs = { PEAKS: PEAKS, planRun: planRun, planAll: planAll, detailPlan: detailPlan, makeIndex: makeIndex, build: build };
})(typeof window !== 'undefined' ? window : globalThis);
