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
  // Re-anchored 2026-12-05 against the real heightfield: the Nov 30 anchors sat on
  // 6-32 m lowland inside the ring; the snow peaks live at r 3100-4650 in the wedge.
  var PEAKS = [
    { id: 'arctic-peak-a', x: -1675, y: 2680, name: 'First Stair' },
    { id: 'arctic-peak-b', x: -2007, y: 3091, name: 'Second Stair' },
    { id: 'arctic-peak-c', x: -1963, y: 4210, name: 'Summit Stair' }
  ];

  // Switchback plan (2026-12-05 audit): the old straight run sampled terrain
  // every 1.1 m, so tread rises reached 6-7 m against a 0.42 m step depth —
  // separated slabs, not stairs. Now: zigzag legs lengthen the path until a
  // fixed-rise profile (<= stepRise per tread) can climb the face, treads are
  // solid masses extending into the ground, landings sit at the turns.
  function planRunDir(heightAt, peak, ang, opts) {
    var stepRise = opts.stepRiseM || 0.55, stepRun = opts.stepRunM || 1.1;
    var width = opts.widthM || 3.2;
    var dirX = Math.cos(ang), dirY = Math.sin(ang);          // approach axis (base → peak)
    var latX = -dirY, latY = dirX;                           // traverse axis
    var summitH = heightAt(peak.x * U, -peak.y * U) / U;
    // base: walk out along -dir until the ground is well below the summit
    var D = 600, baseY = summitH;
    for (var d = 160; d <= 700; d += 40) {
      var gy = heightAt((peak.x - dirX * d) * U, -(peak.y - dirY * d) * U) / U;
      if (gy < summitH * 0.45) { D = d; baseY = gy; break; }
      D = d; baseY = gy;
    }
    // Contour routing by A* over a height grid (2026-12-05 keep-working T1):
    // the old straight legs were too short to climb at the fixed 0.55 m rise,
    // so the capped profile ran up to 176 m UNDER the terrain (buried
    // treads), and greedy walkers bridge gullies into tall walls. A* with a
    // slope-priced edge cost finds the switchback/contour path a built
    // stairway would take: steep edges are expensive, contour edges cheap,
    // so the route spirals and traverses instead of charging the face.
    var raw = [], landings = [], lanterns = [], maxFloat = 0, maxRise = 0, dist = 0;
    function footprint(x, yy, legAng) {
      var lx = Math.cos(legAng), ly = Math.sin(legAng), px2 = -ly, py2 = lx;
      var gC = heightAt(x * U, -yy * U) / U, gMin = gC, gMax = gC;
      [[px2 * width * 0.5, py2 * width * 0.5], [-px2 * width * 0.5, -py2 * width * 0.5],
       [lx * stepRun * 0.6, ly * stepRun * 0.6], [-lx * stepRun * 0.6, -ly * stepRun * 0.6],
       [px2 * width * 0.5 + lx * stepRun * 0.6, py2 * width * 0.5 + ly * stepRun * 0.6],
       [-px2 * width * 0.5 - lx * stepRun * 0.6, -py2 * width * 0.5 - ly * stepRun * 0.6]].forEach(function (o) {
        var gg = heightAt((x + o[0]) * U, -(yy + o[1]) * U) / U;
        if (gg < gMin) gMin = gg; if (gg > gMax) gMax = gg;
      });
      return { ground: gC, groundMin: gMin, groundMax: gMax };
    }
    var bx = peak.x - dirX * D, by = peak.y - dirY * D;
    var GS = 6, GH = 780, GN = Math.floor(2 * GH / GS) + 1;
    var hGrid = new Float32Array(GN * GN);
    for (var gj = 0; gj < GN; gj++) for (var gi = 0; gi < GN; gi++) {
      hGrid[gj * GN + gi] = heightAt((peak.x - GH + gi * GS) * U, -(peak.y - GH + gj * GS) * U) / U;
    }
    function cellOf(x, y) { return [Math.max(0, Math.min(GN - 1, Math.round((x - (peak.x - GH)) / GS))), Math.max(0, Math.min(GN - 1, Math.round((y - (peak.y - GH)) / GS)))]; }
    var startC = cellOf(bx, by), goalC = cellOf(peak.x, peak.y);
    var gScore = new Float32Array(GN * GN).fill(Infinity), came = new Int32Array(GN * GN).fill(-1), closed = new Uint8Array(GN * GN);
    var heap = [], heapF = [];
    function hPush(idx, f) { heap.push(idx); heapF.push(f); var i = heap.length - 1; while (i > 0) { var par = (i - 1) >> 1; if (heapF[par] <= heapF[i]) break; var ti = heap[par]; heap[par] = heap[i]; heap[i] = ti; var tf = heapF[par]; heapF[par] = heapF[i]; heapF[i] = tf; i = par; } }
    function hPop() { var top = heap[0], li = heap.length - 1; heap[0] = heap[li]; heapF[0] = heapF[li]; heap.pop(); heapF.pop(); var i = 0; for (;;) { var l = i * 2 + 1, r = l + 1, m = i; if (l < heap.length && heapF[l] < heapF[m]) m = l; if (r < heap.length && heapF[r] < heapF[m]) m = r; if (m === i) break; var ti = heap[m]; heap[m] = heap[i]; heap[i] = ti; var tf = heapF[m]; heapF[m] = heapF[i]; heapF[i] = tf; i = m; } return top; }
    var sIdx = startC[1] * GN + startC[0], gIdx = goalC[1] * GN + goalC[0];
    gScore[sIdx] = 0; hPush(sIdx, 0);
    var found = false, guard = 0;
    while (heap.length && guard++ < GN * GN * 8) {
      var cur = hPop(); if (closed[cur]) continue; closed[cur] = 1;
      if (cur === gIdx) { found = true; break; }
      var ci = cur % GN, cj = (cur / GN) | 0, ch = hGrid[cur];
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        var ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
        var nIdx = nj * GN + ni; if (closed[nIdx]) continue;
        var dd = GS * ((di && dj) ? 1.4142 : 1), dh = Math.abs(hGrid[nIdx] - ch), slope = dh / dd;
        var ec = dd * (1 + 6 * slope) + (slope > 0.38 ? 800 * (slope - 0.38) * dd : 0);   // priced so the routed line stays under one tread-rise per tread incl. footprint cross-slope (T1)
        var ng = gScore[cur] + ec;
        if (ng < gScore[nIdx]) {
          gScore[nIdx] = ng; came[nIdx] = cur;
          var hx2 = (ni - goalC[0]) * GS, hy2 = (nj - goalC[1]) * GS;
          hPush(nIdx, ng + Math.hypot(hx2, hy2));
        }
      }
    }
    var pathPts = [];
    if (found) {
      var cur2 = gIdx, rev = [];
      while (cur2 >= 0) { rev.push(cur2); if (cur2 === sIdx) break; cur2 = came[cur2]; }
      rev.reverse();
      rev.forEach(function (idx) { pathPts.push({ x: peak.x - GH + (idx % GN) * GS, y: peak.y - GH + ((idx / GN) | 0) * GS }); });
      pathPts[0] = { x: bx, y: by }; pathPts[pathPts.length - 1] = { x: peak.x, y: peak.y };
      // Chaikin corner-cutting x1: grid steps become a walkable line without
      // cutting across the contours the router priced (T1)
      for (var pass = 0; pass < 1; pass++) {
        var sm = [pathPts[0]];
        for (var pi2 = 0; pi2 + 1 < pathPts.length; pi2++) {
          var a2 = pathPts[pi2], b2 = pathPts[pi2 + 1];
          sm.push({ x: a2.x * 0.75 + b2.x * 0.25, y: a2.y * 0.75 + b2.y * 0.25 });
          sm.push({ x: a2.x * 0.25 + b2.x * 0.75, y: a2.y * 0.25 + b2.y * 0.75 });
        }
        sm.push(pathPts[pathPts.length - 1]); pathPts = sm;
      }
    }
    // Resample the routed line into treads, footprint-seated.
    var prevAng = null, sinceTurn = 0;
    for (var li = 0; li + 1 < pathPts.length; li++) {
      var ax = pathPts[li].x, ay = pathPts[li].y, bx2 = pathPts[li + 1].x, by2 = pathPts[li + 1].y;
      var legD = Math.hypot(bx2 - ax, by2 - ay); if (legD < 0.01) continue;
      var legAng = Math.atan2(by2 - ay, bx2 - ax);
      var n = Math.max(1, Math.round(legD / stepRun));
      for (var si = 0; si < n; si++) {
        var f = si / n, x = ax + (bx2 - ax) * f, yy = ay + (by2 - ay) * f;
        var r0 = Object.assign({ x: x, y: yy, ang: legAng }, footprint(x, yy, legAng));
        if (prevAng !== null) {
          var dAng = Math.abs(legAng - prevAng); if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
          if (dAng > 0.9 && sinceTurn > 24 && raw.length) { raw[raw.length - 1].turn = true; sinceTurn = 0; }
        }
        prevAng = legAng; sinceTurn++;
        raw.push(r0); dist += stepRun;
      }
    }
    if (pathPts.length) {
      var lp = pathPts[pathPts.length - 1], lAng = raw.length ? raw[raw.length - 1].ang : Math.atan2(dirY, dirX);
      raw.push(Object.assign({ x: lp.x, y: lp.y, ang: lAng }, footprint(lp.x, lp.y, lAng)));
    }
    // Switchback insertion (2026-12-05 T1): where the envelope profile would
    // float more than 6 m over the ground (steep summit spike, gully walls),
    // replace that sub-path with contour switchback legs long enough to
    // climb at one tread-rise per tread. Recompute after each insertion.
    function needOf(fp) { return Math.max(fp.ground, fp.groundMax - 0.35); }
    function envelopeOf(list) {
      var pr = list.map(function (r) { return needOf(r) + 0.25; });
      for (var bi2 = pr.length - 2; bi2 >= 0; bi2--) { if (pr[bi2] < pr[bi2 + 1] - stepRise) pr[bi2] = pr[bi2 + 1] - stepRise; }
      for (var fi2 = 1; fi2 < pr.length; fi2++) { if (pr[fi2] < pr[fi2 - 1] - stepRise) pr[fi2] = pr[fi2 - 1] - stepRise; }
      return pr;
    }
    for (var round = 0; round < 60; round++) {
      if (raw.length < 30) break;
      var prNow = envelopeOf(raw);
      var i0 = -1;
      for (var ii = 0; ii < raw.length; ii++) { if (prNow[ii] - raw[ii].ground > 6) { i0 = ii; break; } }
      if (i0 < 0) break;
      var i1 = i0;
      while (i1 + 1 < raw.length && prNow[i1 + 1] - raw[i1 + 1].ground > 6 && i1 - i0 < 200) i1++;
      i0 = Math.max(0, i0 - 90); i1 = Math.min(raw.length - 1, i1 + 20);   // the bridge starts far before the spike: lengthen the whole approach
      var A = raw[i0], B = raw[i1];
      var runLen = Math.hypot(B.x - A.x, B.y - A.y); if (runLen < 4) break;
      var ux = (B.x - A.x) / runLen, uy = (B.y - A.y) / runLen, vx = -uy, vy = ux;
      // Gradient-headed switchback legs: each leg traverses at the heading
      // whose rise per tread is ~0.45 m on the local face (a cliff band is
      // crossed at a few degrees off contour, open face advances faster).
      var repl = [], P = { x: A.x, y: A.y }, side = 1, param = 0, legGuard = 0;
      function hAt(x, y) { return heightAt(x * U, -y * U) / U; }
      while (param < runLen - 2 && legGuard++ < 220) {
        var legSteps = 22;
        for (var ls = 0; ls < legSteps; ls++) {
          if (param >= runLen - 2) break;
          if (ls % 6 === 0) {
            var gu = (hAt(P.x + ux * 3, P.y + uy * 3) - hAt(P.x - ux * 3, P.y - uy * 3)) / 6;
            var gv = (hAt(P.x + vx * 3, P.y + vy * 3) - hAt(P.x - vx * 3, P.y - vy * 3)) / 6;
            var bestTh = side * 1.45, bestCost = 1e18;
            for (var thDeg = 55; thDeg <= 125; thDeg += 2) {
              var th = side * thDeg * Math.PI / 180;
              var riseStep = stepRun * (gu * Math.cos(th) + gv * Math.sin(th));
              var cost = Math.abs(riseStep - 0.45) + (Math.cos(th) < 0.03 ? 2 : 0);
              if (cost < bestCost) { bestCost = cost; bestTh = th; }
            }
            var hx = ux * Math.cos(bestTh) + vx * Math.sin(bestTh), hy = uy * Math.cos(bestTh) + vy * Math.sin(bestTh);
            var hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl;
          }
          P = { x: P.x + hx * stepRun, y: P.y + hy * stepRun };
          param = (P.x - A.x) * ux + (P.y - A.y) * uy;
          var segAng = Math.atan2(hy, hx);
          var rr = Object.assign({ x: P.x, y: P.y, ang: segAng }, footprint(P.x, P.y, segAng));
          if (ls === legSteps - 1) rr.turn = true;
          repl.push(rr);
        }
        side = -side;
      }
      var fAng2 = Math.atan2(B.y - P.y, B.x - P.x);
      var fLen = Math.hypot(B.x - P.x, B.y - P.y), fN = Math.max(1, Math.round(fLen / stepRun));
      for (var fj = 1; fj <= fN; fj++) {
        var fx2 = P.x + (B.x - P.x) * fj / fN, fy2 = P.y + (B.y - P.y) * fj / fN;
        repl.push(Object.assign({ x: fx2, y: fy2, ang: fAng2 }, footprint(fx2, fy2, fAng2)));
      }
      raw = raw.slice(0, i0 + 1).concat(repl, raw.slice(i1 + 1));
      dist += repl.length * stepRun;
    }
    // Profile = smallest stepRise-Lipschitz envelope at/above the footprint
    // need (2026-12-05 T1): treads never bury under the uphill edge and never
    // jump more than one rise; dips bridge on the solid tread mass below.
    var prof = raw.map(function (r) { return Math.max(r.ground, (r.groundMax != null ? r.groundMax : r.ground) - 0.35) + 0.25; });   // tread top may cut 0.35 m into the uphill edge (built stairways cut the slope); never buried under the centre ground
    for (var bi = prof.length - 2; bi >= 0; bi--) { if (prof[bi] < prof[bi + 1] - stepRise) prof[bi] = prof[bi + 1] - stepRise; }   // start rising earlier
    for (var fi = 1; fi < prof.length; fi++) { if (prof[fi] < prof[fi - 1] - stepRise) prof[fi] = prof[fi - 1] - stepRise; }   // bridge drops at one rise per tread
    var steps = raw.map(function (r, i) {
      if (i > 0 && Math.abs(prof[i] - prof[i - 1]) > maxRise) maxRise = Math.abs(prof[i] - prof[i - 1]);
      if (prof[i] - r.ground > maxFloat) maxFloat = prof[i] - r.ground;
      return { x: r.x, y: r.y, h: prof[i], ground: r.ground, groundMin: r.groundMin, groundMax: r.groundMax, w: width, run: stepRun, rise: stepRise, ang: r.ang };
    });
    raw.forEach(function (r, i) {
      if (!r.turn) return;
      landings.push({ x: r.x, y: r.y, h: prof[i], ground: r.ground, groundMin: r.groundMin, groundMax: r.groundMax, w: width * 1.7, ang: r.ang });
      lanterns.push({ x: r.x + width * 0.7, y: r.y, h: prof[i] + 1.6 });
    });
    var top = steps.length ? steps[steps.length - 1] : { x: peak.x, y: peak.y, h: baseY };
    var endDist = Math.hypot(top.x - peak.x, top.y - peak.y);
    var climb = steps.length ? top.h - steps[0].h : 0;
    return { peak: peak, steps: steps, landings: landings, lanterns: lanterns,
      summit: { x: peak.x, y: peak.y, h: Math.max(top.h, summitH), name: peak.name }, lengthM: dist,
      endDistM: endDist, climbM: climb, maxFloatM: maxFloat, maxRiseM: maxRise,
      score: climb - 8 * maxFloat - 0.3 * endDist - 40 * Math.max(0, maxRise - stepRise) };
  }

  function planRun(heightAt, peak, opts) {
    opts = opts || {};
    // climb diagonally: direction rotates per peak so runs read as diagonal switchbacks.
    // Scan nearby approach angles and keep the line that climbs most while staying
    // grounded on the face (real peaks have gullies a single fixed angle floats over).
    var base = Math.atan2(peak.y, peak.x) + (peak.id === 'arctic-peak-b' ? 0.6 : -0.5);
    var best = null;
    for (var off = -0.5; off <= 0.501; off += 0.25) {   // A* routing per base angle: five approaches are plenty (2026-12-05 T1)
      var run = planRunDir(heightAt, peak, base + off, opts);
      if (run.steps.length < 20) continue;
      if (!best || run.score > best.score) best = run;
    }
    return best || planRunDir(heightAt, peak, base, opts);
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
      var x = -2700 + rnd() * 1900, y = 2000 + rnd() * 2600; // arctic wedge snow peaks (real heightfield)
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
    var nSteps = inst(stepGeo, stone, allSteps, function (s) { Q.setFromAxisAngle(YAX, -s.ang); P.set(s.x * U, s.h * U, -s.y * U); var gLo = (s.groundMin != null ? s.groundMin : (s.ground != null ? s.ground : s.h)); S.set(s.w * U, Math.max(0.42, (s.h - gLo) + 1.2) * U, s.run * U * 1.18); }, 'snow-stair-steps');   // solid mass buried to the footprint low edge + LOD chord allowance: no floating downhill tread edge (T1)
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
      P.set(mx * U, (mh - 0.9) * U, -my * U); S.set(0.22 * U, 1.4 * U, len * U);   // stringer deepened so it stays grounded across dips between its end treads (T1)
    }, 'snow-stair-stringers');
    // landings: slab + gold trim ring + corner balusters
    var nLand = inst(box, stone, allLand, function (l) { Q.setFromAxisAngle(YAX, -(l.ang || 0)); var gLo = (l.groundMin != null ? l.groundMin : (l.ground != null ? l.ground : l.h)); var dep = Math.max(0.5, (l.h - gLo) + 1.0); P.set(l.x * U, (l.h - dep) * U, -l.y * U); S.set(l.w * U, dep * U, l.w * U); }, 'snow-stair-landings');   // landing slab buried to its footprint low edge (T1)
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
    var nRail = inst(postGeo, railMat, railPosts, function (rp) { var p = railPos(rp.s, rp.sd); Q.identity(); var gPost = heightAt(p[0] * U, -p[1] * U) / U; var baseY = Math.min(rp.s.h, gPost) - 0.25; P.set(p[0] * U, baseY * U, -p[1] * U); S.set(1, Math.max(1, rp.s.h + 1.0 - baseY), 1); }, 'snow-stair-rails');   // posts stand on the ground beside the tread, stretched to the handrail line: no floating downhill posts (T1)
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
    function groundMinAt(x, y, r) { var m = heightAt(x * U, -y * U) / U; [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7]].forEach(function (o) { var gg = heightAt((x + o[0]) * U, -(y + o[1]) * U) / U; if (gg < m) m = gg; }); return m; }
    var nFin = inst(finGeo, rockMat, detail.fins, function (f) { Q.setFromAxisAngle(YAX, f.rot); P.set(f.x * U, (groundMinAt(f.x, f.y, f.s * 0.3) - 2) * U, -f.y * U); S.set(f.s * U * 0.5, f.s * U, f.s * U * 0.28); }, 'mountain-rock-fins');   // fins buried to their footprint low edge (T1)
    var nCor = inst(box, snowMat, detail.cornices, function (c) { Q.setFromAxisAngle(YAX, c.rot); P.set(c.x * U, (groundMinAt(c.x, c.y, c.s * 0.3) - 0.2) * U, -c.y * U); S.set(c.s * U, 0.8 * U, c.s * U * 0.35); }, 'mountain-cornices');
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
    var nSpire = inst(spireGeo, iceMat, spires, function (f) { Q.setFromAxisAngle(YAX, f.rot); P.set(f.x * U, (groundMinAt(f.x, f.y, f.s * 0.15) - 1) * U, -f.y * U); S.set(f.s * U * 0.22, f.s * U * 1.6, f.s * U * 0.22); }, 'ice-spires');
    var nDome = 0, nGate = 0;
    plans.forEach(function (pl) {
      var sm = pl.summit;
      var platBase = groundMinAt(sm.x, sm.y, 4) - 0.5, platTop = sm.h + 0.3, platH = Math.max(0.6, platTop - platBase);
      var plat = new THREE.Mesh(new THREE.CylinderGeometry(4 * U, 4.6 * U, platH * U, 10), stone);
      plat.position.set(sm.x * U, (platBase + platH / 2) * U, -sm.y * U); plat.name = 'summit-platform-' + pl.peak.id; group.add(plat);   // platform mass reaches the low edge of the summit footprint: no floating disc edge (T1)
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
    var auroraMat = new THREE.MeshBasicMaterial({ color: 0x51ffb0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    var auroras = [];
    plans.forEach(function (pl, i) {
      var ribGeo = new THREE.PlaneGeometry(150 * U, 13 * U, 32, 3);
      var rp = ribGeo.attributes.position;
      for (var vi = 0; vi < rp.count; vi++) { var _rx = rp.getX(vi) / U; rp.setZ(vi, Math.sin(_rx * 0.09 + i * 2) * 14 * U); rp.setY(vi, rp.getY(vi) + Math.sin(_rx * 0.05 + i) * 9 * U - Math.abs(_rx) * 0.06 * U); }
      ribGeo.computeVertexNormals();
      var rib = new THREE.Mesh(ribGeo, auroraMat);
      rib.position.set(pl.summit.x * U, (pl.summit.h + 150) * U, -pl.summit.y * U);
      rib.rotation.x = -0.35; rib.rotation.y = i * 0.7; rib.name = 'aurora-ribbon-' + pl.peak.id; group.add(rib); auroras.push(rib);
    });
    var stats = { runs: plans.length, steps: nSteps, treads: nSnow, landings: nLand, rails: nRail, lanterns: nLamp, fins: nFin, cornices: nCor, summits: plans.length, spires: nSpire, domes: nDome, gates: nGate, auroras: auroras.length,
      detail: { stringers: nString, landingBalusters: nTrim, railCaps: nCap, handrails: nHand, lanternPosts: nLampPost, lanternCages: nCage, lanternCaps: nLampCap } };
    return { group: group, plans: plans, detail: detail, stats: stats,
      isOnStair: index.isOnStair, stairHeightAt: index.stairHeightAt,
      update: function (t) { lampMat.emissiveIntensity = 1.4 + 0.3 * Math.sin(t * 2.1); auroraMat.opacity = 0.055 + 0.03 * Math.sin(t * 0.4); beacons.forEach(function (b, i) { if (b.geometry && b.geometry.type === 'TetrahedronGeometry') b.rotation.y = t * 0.6 + i; }); } };
  }

  root.WorldSnowStairs = { PEAKS: PEAKS, planRun: planRun, planAll: planAll, detailPlan: detailPlan, makeIndex: makeIndex, build: build };
})(typeof window !== 'undefined' ? window : globalThis);
