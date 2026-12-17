/* world-anim.js — the ONE shared animation library on any Meshy v6 agent (24-bone skeleton).
 *
 *   const anim = window.buildAgentAnimator({ THREE, model, clips, meta, unitsPerMetre?, hipM? });
 *     model   the rigged GLB scene (gltf.scene) — call right after load, at rest pose (like attachUAL)
 *     clips   gltf.animations of /assets/anim/agent-clips.glb   (the library: skeleton + clips, no mesh)
 *     meta    /assets/anim/agent-clips.json                     (durations, loop, speedMps, tags, hitFrames …)
 *
 *   anim.setLocomotion(speedMps, grounded)  every frame: idle/walk/run(/sprint) blend by speed; the cycle is phase-
 *                                            locked and its rate = speed / stride, so walk alone plays at
 *                                            timeScale = speed / clip speedMps — the planted foot never slides.
 *                                            grounded false -> air loop; back to true -> land (automatic).
 *   anim.play(name, { fade, once, layer:'full'|'upper', onHit(i, name), onEnd(name), timeScale })
 *                                            one-shot or loop over locomotion. 'upper' = spine/arms/head only, legs
 *                                            keep walking (default for attacks that allow it: meta.clips[].upperOk).
 *   anim.stop(fade?)                         fade out every overlay.
 *   anim.jump() / anim.land() / anim.roll()  traversal hooks (jumpStart -> jumpLoop while airborne -> jumpLand).
 *   anim.update(dt)                          advance — allocation-free.
 *   anim.clip(name)                          the clip retargeted to THIS rig (built lazily, cached); anim.has(name)
 *   anim.rootMotion(name)                    [x, z] metres the source moved over the clip (clips are in place: move
 *                                            the capsule yourself if you want the lunge/roll distance)
 *   anim.debug                               live weights / timeScales (read-only, updated in place)
 *   anim.contact                             fulcrum contacts + balance cue (support feet, COM proxy, margin)
 *
 * Retarget: the library is stored on the canonical v6 bind (ZEROX). Per rig: L_t = A⁻¹·L_c·K for Hips, K_p⁻¹·L_c·K_b
 * for the rest, where K = canonical->target bind delta (full on Hips, twist about the bone for limbs). Identical rigs
 * skip it; the Hips path is scaled by the leg-length ratio and re-based on the rig's ankle height (feet on the floor).
 * Bones the model lacks are dropped from its clips. Pass gltf.scene itself as `model` (inverse binds are in its frame).
 */
(function () {
  'use strict';

  var LOCO = ['idle', 'walk', 'run', 'sprint'];
  var AIR_DELAY = 0.15;         // s ungrounded before a fall (no jump()) switches to the air loop
  var MAX_TS = 1.6;             // cap on locomotion timeScale beyond the fastest clip
  var SPEED_TAU_UP = 0.08;      // s — speed smoothing, accelerating (snappier start, less foot-slide on step-off)
  var SPEED_TAU_DOWN = 0.12;    // s — speed smoothing, decelerating (softer stop, no weight pops)
  var SPEED_CAP = 20;           // m/s — beyond any valid gait (sprint 9.5, fastest clip 5.8 at MAX_TS); guards non-finite/huge host speeds
  var START_PHASE = 0.9;        // shared cycle phase where gait feet sit closest to the idle stance (start-pop fix below)
  var WEIGHT_TAU = 0.06;        // s — locomotion weight smoothing (brief-stop restart pop fix below); steady weights unchanged

  // ── attack phase (pass11): measurable windup/strike/recovery from the meta hit frames ──────────────
  // hitTimes mark CONTACT (measured on the library: hand-speed peaks land on/just before them), so a strike
  // window ENDS at its hit frame: [hit - min(0.16, half the gap to the previous hit), hit + 0.06].
  // Before the first window = windup (anticipation); between windows and after the last = recover (return
  // to guard). Weapon-state mapping for world-weapons: windup -> 'charge', strike -> 'attack', recover ->
  // 'drawn'. The result object is REUSED (no allocation): read its fields before the next call.
  var phaseOut = { phase: 'idle', weaponState: 'idle', hitIndex: -1, phaseT: 0, phaseDur: 0, windup: 0, strike: 0, recover: 0, duration: 0 };
  function phaseForClip(m, t) {
    phaseOut.hitIndex = -1; phaseOut.phaseT = 0; phaseOut.phaseDur = 0; phaseOut.windup = 0; phaseOut.strike = 0; phaseOut.recover = 0;
    if (!m) { phaseOut.phase = 'idle'; phaseOut.weaponState = 'idle'; phaseOut.duration = 0; return phaseOut; }
    var dur = m.duration || 0; phaseOut.duration = dur;
    if (!(t > 0)) t = 0; if (dur > 0 && t > dur) t = dur;
    var hits = m.hitTimes;
    if (!hits || !hits.length) {
      if (/_Rec$/.test(m.name || '')) { phaseOut.phase = 'recover'; phaseOut.phaseT = t; phaseOut.phaseDur = dur; }
      else if (m.tags && m.tags.indexOf('attack') >= 0 && dur > 0) { var third = dur / 3; phaseOut.phase = t < third ? 'windup' : t < third * 2 ? 'strike' : 'recover'; phaseOut.phaseT = t - (phaseOut.phase === 'windup' ? 0 : phaseOut.phase === 'strike' ? third : third * 2); phaseOut.phaseDur = third; phaseOut.windup = phaseOut.strike = phaseOut.recover = third; }
      else phaseOut.phase = 'idle';
      phaseOut.weaponState = phaseOut.phase === 'windup' ? 'charge' : phaseOut.phase === 'strike' ? 'attack' : phaseOut.phase === 'recover' ? 'drawn' : 'idle';
      return phaseOut;
    }
    var firstStart = 0;
    for (var i = 0; i < hits.length; i++) {
      var prev = i ? hits[i - 1] : 0, s0 = hits[i] - Math.min(0.16, (hits[i] - prev) * 0.5), s1 = hits[i] + 0.06;
      if (i === 0) firstStart = s0;
      if (t >= s0 && t <= s1) { phaseOut.phase = 'strike'; phaseOut.hitIndex = i; phaseOut.phaseT = t - s0; phaseOut.phaseDur = s1 - s0; break; }
      if (t < s0) { phaseOut.phase = i === 0 ? 'windup' : 'recover'; phaseOut.phaseT = i === 0 ? t : t - (prev + 0.06); phaseOut.phaseDur = i === 0 ? s0 : s0 - (prev + 0.06); break; }
      if (i === hits.length - 1) { phaseOut.phase = 'recover'; phaseOut.phaseT = t - s1; phaseOut.phaseDur = dur - s1; }
    }
    phaseOut.windup = firstStart; phaseOut.strike = Math.min(0.16, hits[0] * 0.5) + 0.06; phaseOut.recover = Math.max(0, dur - (hits[hits.length - 1] + 0.06));
    phaseOut.weaponState = phaseOut.phase === 'windup' ? 'charge' : phaseOut.phase === 'strike' ? 'attack' : 'drawn';
    return phaseOut;
  }

  // ── sole-aware stance data (rigging r3, 2026-11-29) ────────────────────────────────────────────────
  // The joint-based clamp compared toe JOINTS to the sole plane, so rigs whose sole verts extend
  // further below the joint than the 2.2% expansion (measured: stance penetration to -4.7 cm, swing
  // toe graze at 5 mm) sank and grazed with lift 0. Collect each foot/toe bone's lowest sole verts
  // (dominant-bone weight > 0.5, within 1.2 cm of that bone's bind sole, capped 24/bone) in
  // bone-local bind coords; per frame their model-space Y is the true sole. terrainY keeps the
  // host's toe->sole formula zero (the plane the host grounded the body on). groundOffset is the
  // bind sole's height above that plane: when a rig's mesh sole sits above it (ORACLE +10.8 cm —
  // its toe bones extend below the boot sole), the host grounds the body floating, so the clamp
  // may lower the pelvis by that offset to plant the mesh sole. Build at rest pose.
  function collectSole(THREE, model, bindW) {
    model.updateMatrixWorld(true);
    var modelInv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    var boneByName = {}, minY = Infinity, maxY = -Infinity, toeY = Infinity;
    var _p = new THREE.Vector3(), _bm = new THREE.Matrix4(), _mtm = new THREE.Matrix4();
    model.traverse(function (n) { if (n.isBone && n.name && !boneByName[n.name]) boneByName[n.name] = n; });
    // Bind-pose bone heights (pose-independent: a host may build a second animator on a posed rig).
    // bindW (the animator's corrected bind) wins; else the skin's inverse binds via the mesh node.
    var bindBoneY = {}, bindBonePos = {};
    if (bindW) {
      for (var bn0 in bindW) { bindBoneY[bn0] = bindW[bn0].p.y; bindBonePos[bn0] = bindW[bn0].p.clone(); }
    } else {
      model.traverse(function (n) {
        if (!n.isSkinnedMesh || !n.skeleton) return;
        _mtm.multiplyMatrices(modelInv, n.matrixWorld);
        var sk0 = n.skeleton;
        for (var j0 = 0; j0 < sk0.bones.length; j0++) {
          var b0 = sk0.bones[j0]; if (!b0.name || bindBoneY[b0.name] !== undefined) continue;
          _bm.copy(sk0.boneInverses[j0]).invert();
          _p.setFromMatrixPosition(_bm).applyMatrix4(_mtm);
          bindBoneY[b0.name] = _p.y; bindBonePos[b0.name] = _p.clone();
        }
      });
    }
    for (var bn1 in bindBoneY) {
      var y1 = bindBoneY[bn1];
      if (y1 < minY) minY = y1; if (y1 > maxY) maxY = y1;
      if (/toe|foot/i.test(bn1) && y1 < toeY) toeY = y1;
    }
    var FOOT = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'];
    // Skinned-sole scan (rigging gaps lane, 2026-12-01): the r3 scan transformed sole verts
    // rigidly by their dominant bone, but the rendered mesh blends bones, and blended sole verts
    // dip below the rigid scan at toe-off (measured ORACLE walk: rigid scan +0.41 cm, rendered
    // sole -0.69 cm), so the clamp under-lifted and the boot visibly penetrated. Store each sole
    // vert's bind-space position plus its real skin influences; per frame the scan evaluates the
    // same blend the renderer does: model = rel * sum(w * boneWorld * boneInverse * bind * v),
    // with rel = modelInv * meshWorld * bindInverse precomputed per mesh. Candidate rule is
    // unchanged (dominant foot/toe bone weight > 0.5, within 1.2 cm of that bone's bind sole,
    // capped 24/bone); the bind sole itself is now measured on skinned verts, not rigid points.
    var slots = [], slotKey = {}, meshes = [], meshKey = {};
    var perBone = {};   // FOOT name -> { minY, lowX, lowZ, cand: [{bx,by,bz,inf,mesh,y}] }
    var v = new THREE.Vector3();
    model.traverse(function (n) {
      if (!n.isSkinnedMesh || !n.skeleton) return;
      var geo = n.geometry, pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
      if (!pos || !si || !sw) return;
      var sk = n.skeleton, mk = n.uuid;
      if (meshKey[mk] === undefined) {
        var rel = new THREE.Matrix4().multiplyMatrices(modelInv, n.matrixWorld).multiply(n.bindMatrixInverse);
        meshKey[mk] = meshes.length; meshes.push(new Float64Array(rel.elements));
      }
      var meshIdx = meshKey[mk], relE = meshes[meshIdx];
      var skinM = [];
      for (var j = 0; j < sk.bones.length; j++) skinM.push(new THREE.Matrix4().multiplyMatrices(sk.bones[j].matrixWorld, sk.boneInverses[j]).elements);
      for (var i = 0; i < pos.count; i++) {
        var bw = 0, best = -1, idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], wts = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
        for (var k = 0; k < 4; k++) if (wts[k] > bw) { bw = wts[k]; best = idx[k]; }
        if (best < 0 || bw <= 0.5) continue;
        var bn = sk.bones[best] && sk.bones[best].name;
        if (FOOT.indexOf(bn) < 0) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(n.bindMatrix);   // bind-space position
        var ax = 0, ay = 0, az = 0, inf = [];
        for (k = 0; k < 4; k++) {
          var wgt = wts[k]; if (!(wgt > 0.001)) continue;
          var bi2 = idx[k]; if (bi2 < 0 || bi2 >= sk.bones.length) continue;
          var se = skinM[bi2];
          ax += wgt * (se[0] * v.x + se[4] * v.y + se[8] * v.z + se[12]);
          ay += wgt * (se[1] * v.x + se[5] * v.y + se[9] * v.z + se[13]);
          az += wgt * (se[2] * v.x + se[6] * v.y + se[10] * v.z + se[14]);
          var skey = mk + ':' + bi2;
          if (slotKey[skey] === undefined) { slotKey[skey] = slots.length; slots.push({ bone: sk.bones[bi2], inv: new Float64Array(sk.boneInverses[bi2].elements) }); }
          inf.push(slotKey[skey], wgt);
        }
        if (!inf.length) continue;
        var mx = relE[0] * ax + relE[4] * ay + relE[8] * az + relE[12];
        var my = relE[1] * ax + relE[5] * ay + relE[9] * az + relE[13];
        var mz = relE[2] * ax + relE[6] * ay + relE[10] * az + relE[14];
        var rec = perBone[bn] || (perBone[bn] = { minY: Infinity, lowX: 0, lowZ: 0, cand: [] });
        rec.cand.push({ bx: v.x, by: v.y, bz: v.z, inf: inf, mesh: meshIdx, y: my });
        if (my < rec.minY) { rec.minY = my; rec.lowX = mx; rec.lowZ = mz; }
      }
    });
    var bones = [], bside = [], names = [], lens = [], soleBindY = Infinity;
    var pBind = [], pInf = [], pW = [], pMesh = [], bidx = [];
    FOOT.forEach(function (bn) {
      var rec = perBone[bn]; if (!rec || !isFinite(rec.minY)) return;
      if (rec.minY < soleBindY) soleBindY = rec.minY;
      var cand = [];
      // Band 3.5 cm (2026-12-01): sole-edge verts up to ~2.1 cm above the bind sole rotate below
      // the plane in gait/idle poses (measured ORACLE walk +1.26 cm, psionic idle +2.08 cm bind
      // offset); the old 1.2 cm band missed them and the clamp under-lifted by their dip.
      for (var i = 0; i < rec.cand.length; i++) if (rec.cand[i].y <= rec.minY + 0.035) cand.push(rec.cand[i]);
      cand.sort(function (a, b) { return a.y - b.y; });
      // Cap 512/bone: stride sampling over bind-Y order skips sole-edge verts whose pose dip
      // differs from their bind-Y neighbours (measured gaia-link vert 3118 dipping 1.4 cm below
      // the sampled scan), so keep effectively every band vert.
      var stride = Math.max(1, Math.floor(cand.length / 512));
      var bi2 = bones.length; bones.push(boneByName[bn]); bside.push(bn.indexOf('Left') === 0 ? 0 : 1); names.push(bn);
      var bp = bindBonePos[bn];
      lens.push(bp ? Math.sqrt((rec.lowX - bp.x) * (rec.lowX - bp.x) + (rec.lowZ - bp.z) * (rec.lowZ - bp.z)) : 0.08);
      for (var c = 0; c < cand.length; c += stride) {
        var cd = cand[c];
        pBind.push(cd.bx, cd.by, cd.bz); pMesh.push(cd.mesh); bidx.push(bi2);
        for (var q = 0; q < 4; q++) { pInf.push(q * 2 < cd.inf.length ? cd.inf[q * 2] : 65535); pW.push(q * 2 + 1 < cd.inf.length ? cd.inf[q * 2 + 1] : 0); }
      }
    });
    if (!bones.length || !isFinite(soleBindY)) return null;
    var terrainY = isFinite(toeY) && maxY > minY ? toeY - (maxY - minY) * 0.022 : soleBindY;
    // baseShift: constant pelvis shift planting the BIND sole on the terrain plane (signed: ORACLE
    // -10.8 cm float, shaddai-rigged +8 cm sink). Constant, so gait plant timing is untouched; the
    // dynamic clamp only adds dip correction on top.
    var baseShift = terrainY - soleBindY;
    if (baseShift < 0.01 && baseShift > -0.01) baseShift = 0;
    if (baseShift > 0.16) baseShift = 0.16; if (baseShift < -0.16) baseShift = -0.16;
    var slotBones = [], slotInv = new Float64Array(slots.length * 16);
    slots.forEach(function (s, si2) { slotBones.push(s.bone); slotInv.set(s.inv, si2 * 16); });
    var meshRel = new Float64Array(meshes.length * 16);
    meshes.forEach(function (m, mi) { meshRel.set(m, mi * 16); });
    // v: [terrainY, baseShift, soleBindY] — typed array so per-frame reads never box a double
    return {
      bones: bones, bside: new Uint8Array(bside), names: names, lens: new Float64Array(lens),
      count: bidx.length, bidx: new Uint16Array(bidx),
      pBind: new Float64Array(pBind), pInf: new Uint16Array(pInf), pW: new Float64Array(pW), pMesh: new Uint16Array(pMesh),
      slotBones: slotBones, slotInv: slotInv, skinM: new Float64Array(slots.length * 16), meshRel: meshRel,
      tmp3: new Float64Array(3), v: new Float64Array([terrainY, baseShift, soleBindY])
    };
  }
  function updateSkinM(sole) {
    var sm = sole.skinM, inv = sole.slotInv;
    for (var s = 0; s < sole.slotBones.length; s++) {
      var bone = sole.slotBones[s];
      bone.updateWorldMatrix(true, false);
      var a = bone.matrixWorld.elements, o = s * 16, r, c, k, sum;
      for (c = 0; c < 4; c++) for (r = 0; r < 4; r++) {
        sum = 0;
        for (k = 0; k < 4; k++) sum += a[k * 4 + r] * inv[o + c * 4 + k];
        sm[o + c * 4 + r] = sum;
      }
    }
  }
  function solePoint(sole, i) {   // model-space skinned position of sole point i, written to sole.tmp3
    var pb = sole.pBind, x = pb[i * 3], y = pb[i * 3 + 1], z = pb[i * 3 + 2];
    var sm = sole.skinM, ax = 0, ay = 0, az = 0, q, si2, w, o;
    for (q = 0; q < 4; q++) {
      si2 = sole.pInf[i * 4 + q]; if (si2 === 65535) break;
      w = sole.pW[i * 4 + q]; o = si2 * 16;
      ax += w * (sm[o] * x + sm[o + 4] * y + sm[o + 8] * z + sm[o + 12]);
      ay += w * (sm[o + 1] * x + sm[o + 5] * y + sm[o + 9] * z + sm[o + 13]);
      az += w * (sm[o + 2] * x + sm[o + 6] * y + sm[o + 10] * z + sm[o + 14]);
    }
    var e = sole.meshRel, mo = sole.pMesh[i] * 16, t = sole.tmp3;
    t[0] = e[mo] * ax + e[mo + 4] * ay + e[mo + 8] * az + e[mo + 12];
    t[1] = e[mo + 1] * ax + e[mo + 5] * ay + e[mo + 9] * az + e[mo + 13];
    t[2] = e[mo + 2] * ax + e[mo + 6] * ay + e[mo + 10] * az + e[mo + 14];
  }
  function lowestSoleY(model, sole, _cm, out, outIdx) {   // writes out[outIdx]; a returned double would box per call
    updateSkinM(sole);
    var low = Infinity, t = sole.tmp3;
    for (var i = 0; i < sole.count; i++) { solePoint(sole, i); if (t[1] < low) low = t[1]; }
    out[outIdx] = low;
  }

  // ── fulcrum contacts, balance cue, two-bone IK (Cascadeur learning lane, 2026-11-30) ─────────────
  // Original Shaddai code from general animation principles: a planted foot is a fulcrum only while
  // it stays near the ground plane without leaving it quickly; the pelvis lift is driven by those
  // support feet, while a fast swing toe that merely grazes is handled by a small leg-IK lift instead
  // of bobbing the whole pelvis. Balance is a cue, not a controller: a segment-mass centre-of-mass
  // proxy is compared with the contact support segment and exposed for hosts/tools. All per-frame
  // state lives in typed arrays and preallocated THREE temps; update() stays allocation-free.
  // scan out: [globalLow, leftLow, rightLow, leftCx, leftCz, rightCx, rightCz, leftNear, rightNear]
  function soleContacts(model, sole, _cm, out) {
    updateSkinM(sole);
    var low = Infinity, lLow = Infinity, rLow = Infinity, i, side, t = sole.tmp3;
    for (i = 0; i < sole.count; i++) {
      solePoint(sole, i);
      side = sole.bside[sole.bidx[i]];
      if (t[1] < low) low = t[1];
      if (side === 0) { if (t[1] < lLow) lLow = t[1]; } else if (t[1] < rLow) rLow = t[1];
    }
    var lcx = 0, lcz = 0, rcx = 0, rcz = 0, ln = 0, rn = 0;
    for (i = 0; i < sole.count; i++) {
      solePoint(sole, i);
      side = sole.bside[sole.bidx[i]];
      if (side === 0) { if (t[1] <= lLow + 0.012) { lcx += t[0]; lcz += t[2]; ln++; } }
      else if (t[1] <= rLow + 0.012) { rcx += t[0]; rcz += t[2]; rn++; }
    }
    out[0] = low; out[1] = lLow; out[2] = rLow;
    out[3] = ln ? lcx / ln : 0; out[4] = ln ? lcz / ln : 0;
    out[5] = rn ? rcx / rn : 0; out[6] = rn ? rcz / rn : 0;
    out[7] = ln; out[8] = rn;
  }
  function soleBoneLows(model, sole, _cm, out) {
    updateSkinM(sole);
    for (var b = 0; b < sole.bones.length; b++) out[b] = Infinity;
    var t = sole.tmp3;
    for (var i = 0; i < sole.count; i++) {
      solePoint(sole, i);
      var bi = sole.bidx[i];
      if (t[1] < out[bi]) out[bi] = t[1];
    }
  }
  // Foot flatten (2026-11-30): the shared idle poses these rigs heel-planted with toes curled
  // ~5 cm up (measured TURTLE/PIKADON/ZEROX idle), so boots read as floating. When a foot is a
  // grounded support contact and its toe sole sits above its foot sole, pitch the whole foot at
  // the ankle by the measured gap (toe-bone-only rotation lifts ball verts weighted to the toe).
  // Swing dorsiflexion and walk toe-off are untouched: the gate requires contact plus the foot
  // sole already at the terrain plane.
  function flattenToe(model, sole, tmp, boneLow, side) {
    if (!sole.names) return false;
    var fi = sole.names.indexOf(side === 0 ? 'LeftFoot' : 'RightFoot');
    var ti = sole.names.indexOf(side === 0 ? 'LeftToeBase' : 'RightToeBase');
    if (fi < 0 || ti < 0) return false;
    var footLow = boneLow[fi], toeLow = boneLow[ti];
    if (!isFinite(footLow) || !isFinite(toeLow)) return false;
    var diff = toeLow - footLow;
    if (diff <= 0.008 || diff > 0.09) return false;
    if (footLow > sole.v[0] + 0.02) return false;
    var footBone = sole.bones[fi], toeBone = sole.bones[ti];
    footBone.getWorldPosition(tmp.M); toeBone.getWorldPosition(tmp.R);
    tmp.from.copy(tmp.R).sub(tmp.M);
    if (tmp.from.lengthSq() < 1e-10) return false;
    tmp.from.normalize();
    model.getWorldQuaternion(tmp.qParent);
    tmp.to.set(0, 1, 0).applyQuaternion(tmp.qParent).normalize();
    tmp.axis.crossVectors(tmp.to, tmp.from);
    if (tmp.axis.lengthSq() < 1e-10) return false;
    tmp.axis.normalize();
    var len = sole.lens[ti]; if (!(len > 0.02)) len = 0.08;
    var fdx = tmp.R.x - tmp.M.x, fdz = tmp.R.z - tmp.M.z;
    var footLen = Math.sqrt(fdx * fdx + fdz * fdz) + len;
    if (!(footLen > 0.05)) footLen = 0.22;
    // 1.2x: the lowest blended toe vert sits slightly behind the rigid sole point, so the
    // rigid-gap angle alone leaves ~1 cm of toe lift on the rendered mesh.
    var ang = Math.asin(Math.max(-1, Math.min(1, diff * 1.2 / footLen)));
    if (ang > 0.42) ang = 0.42;
    tmp.qAlign.setFromAxisAngle(tmp.axis, ang);
    footBone.getWorldQuaternion(tmp.qWorld);
    tmp.qWorld.premultiply(tmp.qAlign);
    if (footBone.parent) {
      footBone.parent.getWorldQuaternion(tmp.qParent);
      tmp.qParent.invert();
      footBone.quaternion.copy(tmp.qParent).multiply(tmp.qWorld);
    } else footBone.quaternion.copy(tmp.qWorld);
    footBone.updateWorldMatrix(true, false);
    return true;
  }
  // state: [prevLeftLow, prevRightLow, hasPrev, contactLeft, contactRight]
  // out:   [liftTarget, leftVel, rightVel, supportCount, contactLeft, contactRight]
  function fulcrumLiftTarget(sole, scan, state, dt, clearance, out) {
    var terrain = sole.v[0], base = sole.v[1];
    var lVel = 0, rVel = 0;
    if (dt > 0 && state[2] > 0) {
      if (isFinite(scan[1]) && isFinite(state[0])) lVel = (scan[1] - state[0]) / dt;
      if (isFinite(scan[2]) && isFinite(state[1])) rVel = (scan[2] - state[1]) / dt;
    }
    var lAdj = scan[1] + base, rAdj = scan[2] + base;
    var lContact = isFinite(scan[1]) && (state[3] > 0.5 ? (lAdj <= terrain + 0.02 && lVel <= 0.6) : (lAdj <= terrain + 0.012 && lVel <= 0.35));
    var rContact = isFinite(scan[2]) && (state[4] > 0.5 ? (rAdj <= terrain + 0.02 && rVel <= 0.6) : (rAdj <= terrain + 0.012 && rVel <= 0.35));
    var lPen = terrain + clearance - scan[1] - base;
    var rPen = terrain + clearance - scan[2] - base;
    // Support feet drive the full lift. A non-support foot only drives a partial lift when it clips
    // deeper than 1 cm; shallower swing grazes are left to the leg-IK lift so the pelvis does not bob.
    var lCand = !isFinite(lPen) ? 0 : (lContact ? lPen : (lPen > 0.01 ? lPen - 0.006 : 0));
    var rCand = !isFinite(rPen) ? 0 : (rContact ? rPen : (rPen > 0.01 ? rPen - 0.006 : 0));
    var target = lCand > rCand ? lCand : rCand;
    if (!(target > 0)) target = 0;
    if (target > 0.16) target = 0.16;
    state[0] = scan[1]; state[1] = scan[2]; state[2] = 1;
    state[3] = lContact ? 1 : 0; state[4] = rContact ? 1 : 0;
    out[0] = target; out[1] = lVel; out[2] = rVel;
    out[3] = (lContact ? 1 : 0) + (rContact ? 1 : 0);
    out[4] = lContact ? 1 : 0; out[5] = rContact ? 1 : 0;
  }
  var COM_MASS = {
    Hips: 0.16, Spine02: 0.10, Spine01: 0.10, Spine: 0.08, neck: 0.02, Head: 0.08, head_end: 0.005, headfront: 0.005,
    LeftUpLeg: 0.07, LeftLeg: 0.045, LeftFoot: 0.015, LeftToeBase: 0.005,
    RightUpLeg: 0.07, RightLeg: 0.045, RightFoot: 0.015, RightToeBase: 0.005,
    LeftShoulder: 0.015, LeftArm: 0.03, LeftForeArm: 0.02, LeftHand: 0.01,
    RightShoulder: 0.015, RightArm: 0.03, RightForeArm: 0.02, RightHand: 0.01
  };
  function makeIKTmp(THREE) {
    return {
      R: new THREE.Vector3(), M: new THREE.Vector3(), E: new THREE.Vector3(), T: new THREE.Vector3(),
      axis: new THREE.Vector3(), poleDir: new THREE.Vector3(), midNew: new THREE.Vector3(),
      from: new THREE.Vector3(), to: new THREE.Vector3(), target: new THREE.Vector3(), pole: new THREE.Vector3(),
      qAlign: new THREE.Quaternion(), qWorld: new THREE.Quaternion(), qParent: new THREE.Quaternion(), qEnd: new THREE.Quaternion()
    };
  }
  function alignBoneTo(tmp, bone, fromDir, toDir) {
    tmp.from.copy(fromDir); tmp.to.copy(toDir);
    if (tmp.from.lengthSq() < 1e-12 || tmp.to.lengthSq() < 1e-12) return false;
    tmp.from.normalize(); tmp.to.normalize();
    tmp.qAlign.setFromUnitVectors(tmp.from, tmp.to);
    bone.getWorldQuaternion(tmp.qWorld);
    tmp.qWorld.premultiply(tmp.qAlign);
    if (bone.parent) {
      bone.parent.getWorldQuaternion(tmp.qParent);
      tmp.qParent.invert();
      bone.quaternion.copy(tmp.qParent).multiply(tmp.qWorld);
    } else bone.quaternion.copy(tmp.qWorld);
    bone.updateWorldMatrix(true, false);
    return true;
  }
  // Two-bone IK in world space. Preserves segment lengths and the end bone's world orientation.
  // tmp is optional for hosts/tests; the animator passes preallocated temps so update() allocates nothing.
  function solveTwoBoneIK(THREE, root, mid, end, target, pole, tmp) {
    if (!THREE || !root || !mid || !end || !target) return false;
    tmp = tmp || makeIKTmp(THREE);
    root.updateWorldMatrix(true, false); mid.updateWorldMatrix(true, false); end.updateWorldMatrix(true, false);
    tmp.R.setFromMatrixPosition(root.matrixWorld);
    tmp.M.setFromMatrixPosition(mid.matrixWorld);
    tmp.E.setFromMatrixPosition(end.matrixWorld);
    var a = tmp.R.distanceTo(tmp.M), b = tmp.M.distanceTo(tmp.E);
    if (!(a > 1e-6) || !(b > 1e-6)) return false;
    tmp.T.copy(target);
    tmp.axis.copy(tmp.T).sub(tmp.R);
    var d = tmp.axis.length();
    if (!(d > 1e-6)) return false;
    var maxD = a + b - 1e-4, minD = Math.abs(a - b) + 1e-4;
    if (d > maxD) { tmp.axis.multiplyScalar(maxD / d); tmp.T.copy(tmp.R).add(tmp.axis); d = maxD; }
    else if (d < minD) { tmp.axis.multiplyScalar(minD / d); tmp.T.copy(tmp.R).add(tmp.axis); d = minD; }
    tmp.axis.normalize();
    tmp.poleDir.copy(tmp.M).sub(tmp.R);
    tmp.poleDir.addScaledVector(tmp.axis, -tmp.poleDir.dot(tmp.axis));
    if (tmp.poleDir.lengthSq() < 1e-10) {
      if (pole) tmp.poleDir.copy(pole); else tmp.poleDir.set(0, 0, 1);
      tmp.poleDir.addScaledVector(tmp.axis, -tmp.poleDir.dot(tmp.axis));
      if (tmp.poleDir.lengthSq() < 1e-10) return false;
    }
    tmp.poleDir.normalize();
    var x = (a * a - b * b + d * d) / (2 * d);
    var h2 = a * a - x * x;
    var h = h2 > 0 ? Math.sqrt(h2) : 0;
    tmp.midNew.copy(tmp.R).addScaledVector(tmp.axis, x).addScaledVector(tmp.poleDir, h);
    end.getWorldQuaternion(tmp.qEnd);
    tmp.from.copy(tmp.M).sub(tmp.R); tmp.to.copy(tmp.midNew).sub(tmp.R);
    if (!alignBoneTo(tmp, root, tmp.from, tmp.to)) return false;
    root.updateWorldMatrix(true, true);
    tmp.M.setFromMatrixPosition(mid.matrixWorld);
    tmp.E.setFromMatrixPosition(end.matrixWorld);
    tmp.from.copy(tmp.E).sub(tmp.M); tmp.to.copy(tmp.T).sub(tmp.M);
    if (!alignBoneTo(tmp, mid, tmp.from, tmp.to)) return false;
    mid.updateWorldMatrix(true, true);
    mid.getWorldQuaternion(tmp.qWorld);
    tmp.qWorld.invert();
    end.quaternion.copy(tmp.qWorld).multiply(tmp.qEnd);
    end.updateWorldMatrix(true, false);
    return true;
  }

  function buildAgentAnimator(o) {
    var THREE = o.THREE, model = o.model, meta = o.meta;
    if (!THREE || !model || !meta || !o.clips) throw new Error('buildAgentAnimator: THREE, model, clips, meta required');
    var skel = meta.skeleton, upm = o.unitsPerMetre || 1;
    var byName = {}; for (var i = 0; i < meta.clips.length; i++) byName[meta.clips[i].name] = meta.clips[i];
    var srcClips = {}; for (i = 0; i < o.clips.length; i++) srcClips[o.clips[i].name] = o.clips[i];

    // ── bones of this model + its bind (from the skin's inverse bind matrices when there is one) ──────
    var bone = {}, upperSet = {};
    model.traverse(function (n) { if (n.name && skel.bones.indexOf(n.name) >= 0 && !bone[n.name]) bone[n.name] = n; });
    for (i = 0; i < skel.upper.length; i++) upperSet[skel.upper[i]] = true;
    var hips = bone.Hips;
    if (!hips) throw new Error('buildAgentAnimator: model has no Hips bone');
    // bind of every bone in MODEL space (the gltf.scene frame): skin inverse bind matrices when there is a skin,
    // else the loaded rest pose. Positions are model units (metres in a Meshy GLB).
    model.updateMatrixWorld(true);
    var modelInv = new THREE.Matrix4().copy(model.matrixWorld).invert(), bindW = {};
    model.traverse(function (n) {
      if (!n.isSkinnedMesh || !n.skeleton) return;
      var sk = n.skeleton;
      for (var j = 0; j < sk.bones.length; j++) {
        var b = sk.bones[j]; if (!bone[b.name] || bone[b.name] !== b || bindW[b.name]) continue;
        var m = new THREE.Matrix4().copy(sk.boneInverses[j]).invert(), bp = new THREE.Vector3(), bq = new THREE.Quaternion();
        m.decompose(bp, bq, new THREE.Vector3()); bindW[b.name] = { q: bq, p: bp };
      }
    });
    function restW(name) { var m = new THREE.Matrix4().multiplyMatrices(modelInv, bone[name].matrixWorld), bp = new THREE.Vector3(), bq = new THREE.Quaternion(); m.decompose(bp, bq, new THREE.Vector3()); return { q: bq, p: bp }; }
    // Re-packed GLBs (gltfpack / meshopt + KHR_mesh_quantization) can store inverse binds in a re-quantized frame that no longer
    // matches the skeleton (measured on the council agents: hips 0.17 m vs 1.05 m). The model is at its rest pose here (contract),
    // so when the skin's bind disagrees with the node rest pose by more than 5 cm at the hips, trust the rest pose for every bone.
    if (bindW.Hips && bone.Hips && bindW.Hips.p.distanceTo(restW('Hips').p) > 0.05) bindW = {};
    skel.bones.forEach(function (name) {
      if (!bone[name] || bindW[name]) return;
      bindW[name] = restW(name);
    });
    // the Armature (Hips parent) relative to the model: rotation A, and the inverse to map model space -> Hips local
    var armM = new THREE.Matrix4().multiplyMatrices(modelInv, hips.parent.matrixWorld), armInv = armM.clone().invert();
    var A = new THREE.Quaternion(); armM.decompose(new THREE.Vector3(), A, new THREE.Vector3());

    // ── stance clamp: sole-aware foot-plant pelvis solve (rigging r3) ───────────────────────────────
    // After the mixer poses the rig, shift the Hips by the smoothed amount the lowest sole VERT sits
    // below the terrain plane (+ a speed-scaled swing clearance, set in update()). The pelvis shift
    // (not the model) keeps the host's terrain placement authoritative; the mixer rewrites
    // Hips.position every update, so the shift is re-applied fresh and never accumulates. The shift
    // may go negative by the rig's groundOffset (mesh sole bound above the host's formula plane —
    // ORACLE) so a host-grounded float plants instead of hovering. Scalar math only: update() must
    // stay allocation-free.
    var sole = collectSole(THREE, model, bindW);
    var clampV = new Float64Array([0, 0, 0, 0, 0, 1]);   // [total lift, dyn target, lowest sole Y, swing clearance, smoothed dyn, air decay]
    var _cm = new THREE.Matrix4();
    // Fulcrum/balance state (2026-11-30): scan + contact state + diagnostics, all typed arrays.
    // contactV: [leftLow, rightLow, leftVel, rightVel, contactL, contactR, supportCount,
    //            leftCx, leftCz, rightCx, rightCz, liftTarget, comX, comZ, balanceMargin, supportX, supportZ]
    var scanV = new Float64Array(9), contactState = new Float64Array(5), targetV = new Float64Array(6), contactV = new Float64Array(17);
    var boneLowV = new Float64Array(8), flatTmp = makeIKTmp(THREE);
    var comEls = [], comMassArr = [];
    skel.bones.forEach(function (name) { if (bone[name] && COM_MASS[name]) { comEls.push(bone[name].matrixWorld.elements); comMassArr.push(COM_MASS[name]); } });
    var comMass = new Float64Array(comMassArr), comCount = comEls.length;
    var legIK = [null, null], ikTmp = makeIKTmp(THREE);
    [['LeftUpLeg', 'LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg', 'RightFoot']].forEach(function (names, side) {
      if (bone[names[0]] && bone[names[1]] && bone[names[2]] && bindW[names[0]] && bindW[names[1]] && bindW[names[2]]) {
        var la = bindW[names[0]].p.distanceTo(bindW[names[1]].p), lb = bindW[names[1]].p.distanceTo(bindW[names[2]].p);
        if (la > 1e-4 && lb > 1e-4) legIK[side] = { root: bone[names[0]], mid: bone[names[1]], end: bone[names[2]] };
      }
    });
    function updateBalance() {
      if (!comCount) return;
      model.updateMatrixWorld(true);
      var e = _cm.elements, sx = 0, sz = 0, sw = 0, i, fe, wx, wy, wz, w;
      for (i = 0; i < comCount; i++) {
        fe = comEls[i]; wx = fe[12]; wy = fe[13]; wz = fe[14]; w = comMass[i];
        sx += (e[0] * wx + e[4] * wy + e[8] * wz + e[12]) * w;
        sz += (e[2] * wx + e[6] * wy + e[10] * wz + e[14]) * w;
        sw += w;
      }
      if (!(sw > 0)) return;
      var comX = sx / sw, comZ = sz / sw;
      contactV[12] = comX; contactV[13] = comZ;
      var lOn = contactV[4] > 0.5, rOn = contactV[5] > 0.5;
      var ax, az, bx, bz, margin, px, pz;
      if (lOn && rOn) {
        ax = contactV[7]; az = contactV[8]; bx = contactV[9]; bz = contactV[10];
        var vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz;
        var t = len2 > 1e-12 ? ((comX - ax) * vx + (comZ - az) * vz) / len2 : 0;
        if (t < 0) t = 0; if (t > 1) t = 1;
        px = ax + vx * t; pz = az + vz * t;
        var dx = comX - px, dz = comZ - pz;
        margin = 0.05 - Math.sqrt(dx * dx + dz * dz);
      } else if (lOn || rOn) {
        px = lOn ? contactV[7] : contactV[9]; pz = lOn ? contactV[8] : contactV[10];
        var dx1 = comX - px, dz1 = comZ - pz;
        margin = 0.07 - Math.sqrt(dx1 * dx1 + dz1 * dz1);
      } else {
        var useLeft = contactV[0] <= contactV[1];
        px = useLeft ? contactV[7] : contactV[9]; pz = useLeft ? contactV[8] : contactV[10];
        var dx0 = comX - px, dz0 = comZ - pz;
        margin = -0.05 - Math.sqrt(dx0 * dx0 + dz0 * dz0);
      }
      contactV[14] = margin; contactV[15] = px; contactV[16] = pz;
    }
    function liftSwingFoot(side, amount) {
      var leg = legIK[side];
      if (!leg || !(amount > 0)) return false;
      if (amount > 0.03) amount = 0.03;
      model.updateWorldMatrix(true, false);
      leg.end.updateWorldMatrix(true, false);
      ikTmp.target.setFromMatrixPosition(leg.end.matrixWorld);
      var me = model.matrixWorld.elements;   // model up axis (column 1) carries model scale
      ikTmp.target.x += me[4] * amount; ikTmp.target.y += me[5] * amount; ikTmp.target.z += me[6] * amount;
      ikTmp.pole.set(me[8], me[9], me[10]);
      return solveTwoBoneIK(THREE, leg.root, leg.mid, leg.end, ikTmp.target, ikTmp.pole, ikTmp);
    }
    // Foot-strike lock (rigging gaps lane, 2026-12-01): at run touchdown the clip foot still
    // carries forward velocity through its first stance frames (measured strike skid RMS
    // 0.8-3.6 m/s vs 0.15-0.44 m/s mid-stance across the 15 bodies), so the boot skids before
    // it plants. On contact onset, anchor the foot's model-space XZ and walk the anchor
    // backward at the animator's own cycle speed; a capped two-bone IK holds the foot on that
    // anchor through the strike window, then the correction weight decays so the authored
    // trajectory resumes. The IK preserves foot orientation and segment lengths; clip timing
    // and balance numbers are untouched. A predictive pre-lock (engage during final descent,
    // anchor projected to touchdown) was tried 2026-12-01 and reverted: the IK drag kept the
    // sole out of the contact band and broke the gait (rigging-gaps test n=3/0 strikes). The
    // age-0 residual is instead planted in the touchdown frame itself (sole-patch anchor,
    // below): correction starts at contact, never during descent.
    var lockV = new Float64Array(24);   // per side: [anchorX, anchorZ, ageSeconds, active, prevSoleX, prevSoleZ, velX, velZ, velValid, prevSoleValid, spare, spare]
    var lockFwd = new Float64Array(2);
    (function () {
      var f = bindW.LeftFoot, t = bindW.LeftToeBase;
      if (f && t) { var dx = t.p.x - f.p.x, dz = t.p.z - f.p.z, l = Math.sqrt(dx * dx + dz * dz); if (l > 1e-6) { lockFwd[0] = dx / l; lockFwd[1] = dz / l; return; } }
      lockFwd[1] = 1;
    })();
    function lockStanceFoot(side, soleVel, dt) {
      var o = side * 12, leg = legIK[side];
      // Sole-patch tracking runs every frame (swing included) so the touchdown frame knows
      // where the contact patch was one frame earlier. scanV here is the post-lift rescan;
      // its per-side centroid (scanV[3..6]) is the same 1.2 cm near-min patch the grounding
      // scan uses, in model space.
      var scx = scanV[3 + side * 2], scz = scanV[4 + side * 2];
      var pscx = lockV[o + 4], pscz = lockV[o + 5];
      var psValid = lockV[o + 9] > 0.5 && isFinite(scx) && isFinite(scz);
      if (isFinite(scx) && isFinite(scz)) { lockV[o + 4] = scx; lockV[o + 5] = scz; lockV[o + 9] = 1; }
      // Strike gate: anchor once the lifted sole reaches the travelling clearance band
      // (within 2 cm rigid scan, ~1 cm rendered) while still descending or planted
      // (soleVel <= 0.35 m/s). The fulcrum contact flag alone engaged a frame after
      // rendered touchdown (its 1.2 cm rigid onset vs the ~1 cm rigid-over-rendered
      // offset), leaving the age-0 and age-1 deltas uncorrected (per-age probe,
      // 2026-12-01: SHADDAI age0 RMS 3.98, age1 1.59). adj matches fulcrumLiftTarget's
      // definition (scan + base): scanV is re-scanned after the lift/flatten pass above,
      // so adding clampV[4] (dyn) double-counted the lift and the gate never passed
      // during run stance (probe, 2026-12-01).
      var adj = scanV[1 + side] + sole.v[1];
      var struck = adj <= sole.v[0] + 0.02;
      // Run-only engagement: at walk speeds the authored gait already plants (world-anim.test
      // walk slide check passes unlocked); engaging the anchor there fights the authored
      // stance and slides the planted foot (measured 0.338 m/s on shaddai-rigged walk,
      // 2026-12-01). The 2.5 m/s threshold gates ENGAGEMENT only.
      // Release hysteresis: once planted, the lock holds through band/velocity flicker
      // (foot roll switches the rigid low point mid-stance) and releases only on clear
      // toe-off (sole 3.5 cm clear or rising fast) or the age decay below. Releasing on
      // the strict onset gate dropped the ~0.11 m correction in one frame and snapped
      // the sole forward (measured age-3 skid 5.4-6.5 m/s on alternate SHADDAI strikes,
      // 2026-12-01). The speed threshold must not release either: decelerating through
      // 2.5 m/s mid-stance dropped the correction in one frame and snapped the planted
      // foot 266 mm (SHADDAI run->walk decel probe, 2026-12-05).
      var gateOk = lockV[o + 3] > 0.5 ? (adj <= sole.v[0] + 0.08 && soleVel <= 3) : (struck && soleVel <= 0.35 && sv[0] >= 2.5);
      if (!leg || !gateOk || !(dt > 0)) { lockV[o + 3] = 0; return; }
      model.updateWorldMatrix(true, false);
      leg.end.updateWorldMatrix(true, false);
      if (lockV[o + 3] < 0.5) {
        // Touchdown plant (2026-12-01 refill): anchor the SOLE contact patch, not the
        // ankle, at its previous-frame position advanced by one frame of stance travel
        // (anchor = prevSole + vel*dt), and apply the correction in the touchdown frame
        // itself. The swing-to-touchdown delta becomes planted travel instead of skid.
        // Descent is untouched: no correction applies before contact, the IK target keeps
        // the authored foot height, and the shift moves the foot toward the hip (the leg
        // bends, never over-extends), so the sole reaches the contact band on the authored
        // schedule. This is not the reverted predictive pre-lock, which dragged the foot
        // during descent and kept the sole out of the band (strikes n=3/0).
        if (lockV[o + 8] < 0.5) {
          var sp0 = sv[0] * legRatio / (num[0] > 0 ? num[0] : 1);
          lockV[o + 6] = -lockFwd[0] * sp0; lockV[o + 7] = -lockFwd[1] * sp0; lockV[o + 8] = 1;
        }
        if (psValid) { lockV[o] = pscx + lockV[o + 6] * dt; lockV[o + 1] = pscz + lockV[o + 7] * dt; }
        else { lockV[o] = scx; lockV[o + 1] = scz; }
        lockV[o + 2] = 0; lockV[o + 3] = 1;
      } else {
        lockV[o + 2] += dt;
        // Anchor velocity learns the rig's true stance speed from late-stance frames
        // (age > 0.05 s, authored sole already travelling at stance speed) and persists
        // across steps, replacing the formula speed after the first stance. During the
        // strike window the velocity stays fixed so the anchor does not chase the
        // touchdown transient it exists to cancel (the formula speed alone mismatches
        // retargeted rigs and drags the planted foot: measured 1.008 m/s median slide
        // on shaddai-rigged run, 2026-12-01).
        if (lockV[o + 2] > 0.05 && psValid) {
          var svx = (scx - pscx) / dt, svz = (scz - pscz) / dt;
          var ka = 1 - Math.exp(-dt / 0.04);
          lockV[o + 6] += (svx - lockV[o + 6]) * ka;
          lockV[o + 7] += (svz - lockV[o + 7]) * ka;
        }
        lockV[o] += lockV[o + 6] * dt;
        lockV[o + 1] += lockV[o + 7] * dt;
      }
      var age = lockV[o + 2];
      // Hold full weight through stance and decay during toe-off unload (0.11-0.17 s):
      // the planted correction reaches ~0.19 m (touchdown snap plus the authored ramp
      // lag) and the authored sole path never converges back to the planted path, so
      // decaying mid-stance slides the loaded foot, and a cap cliff at 0.05 s dropped
      // the correction in one frame (measured age-3 skid 5.4-6.5 m/s, 2026-12-01).
      // Unload decay returns the foot to the authored swing while it is leaving the
      // ground, where the give-back reads as swing initiation, not skid.
      var w = age <= 0.11 ? 1 : (age >= 0.17 ? 0 : 1 - (age - 0.11) / 0.06);
      if (!(w > 0)) return;
      var cx = (lockV[o] - scx) * w, cz = (lockV[o + 1] - scz) * w;
      var cl = Math.sqrt(cx * cx + cz * cz);
      if (cl < 1e-5) return;
      // Cap guards pathological centroid jumps only; the planted correction itself
      // measures ~0.19 m at run speed (rigging-gaps probe, 2026-12-01).
      var cap = 0.30;
      if (cl > cap) { cx *= cap / cl; cz *= cap / cl; }
      var me = model.matrixWorld.elements;
      ikTmp.target.setFromMatrixPosition(leg.end.matrixWorld);
      ikTmp.target.x += me[0] * cx + me[8] * cz;
      ikTmp.target.y += me[1] * cx + me[9] * cz;
      ikTmp.target.z += me[2] * cx + me[10] * cz;
      ikTmp.pole.set(me[8], me[9], me[10]);
      solveTwoBoneIK(THREE, leg.root, leg.mid, leg.end, ikTmp.target, ikTmp.pole, ikTmp);
    }
    function applyStanceClamp(dt) {
      if (!sole) return;
      soleContacts(model, sole, _cm, scanV);
      fulcrumLiftTarget(sole, scanV, contactState, dt, clampV[3], targetV);
      // Swing-foot IK grounding: if one foot is the support fulcrum and the other merely clips the
      // plane, bend the swing leg up (<= 3 cm) instead of lifting the pelvis off the support foot.
      var lPen = sole.v[0] + clampV[3] - scanV[1] - sole.v[1];
      var rPen = sole.v[0] + clampV[3] - scanV[2] - sole.v[1];
      var didIK = false;
      if (targetV[4] < 0.5 && targetV[5] > 0.5 && lPen > 0.002) didIK = liftSwingFoot(0, lPen) || didIK;
      if (targetV[5] < 0.5 && targetV[4] > 0.5 && rPen > 0.002) didIK = liftSwingFoot(1, rPen) || didIK;
      if (didIK) {
        soleContacts(model, sole, _cm, scanV);
        fulcrumLiftTarget(sole, scanV, contactState, 0, clampV[3], targetV);
      }
      clampV[2] = scanV[0];
      contactV[0] = scanV[1]; contactV[1] = scanV[2];
      contactV[2] = targetV[1]; contactV[3] = targetV[2];
      contactV[4] = targetV[4]; contactV[5] = targetV[5]; contactV[6] = targetV[3];
      contactV[7] = scanV[3]; contactV[8] = scanV[4]; contactV[9] = scanV[5]; contactV[10] = scanV[6];
      contactV[11] = targetV[0];
      updateBalance();
      var target = targetV[0];
      // Idle settle (rigging gaps lane, 2026-12-01): the clamp only lifted, so a rig whose idle
      // pose holds its sole above the terrain plane hovered (measured psionic idle +2.41 cm).
      // When nearly stopped and both feet are quiet, let the pelvis settle down until the lowest
      // sole meets the plane (capped 5 cm, smoothed by the release tau below). Travelling and
      // fast-foot poses (kicks, landings) never settle: the speed/velocity gates exclude them.
      if (target <= 0 && sv[0] < 0.3 && targetV[1] < 0.25 && targetV[1] > -0.25 && targetV[2] < 0.25 && targetV[2] > -0.25) {
        var floatAmt = scanV[0] + sole.v[1] - sole.v[0];
        if (floatAmt > 0.004) { target = -floatAmt; if (target < -0.05) target = -0.05; }
      }
      clampV[1] = target;
      var dyn = clampV[4];
      // fast attack, slow release while travelling: the dip correction must catch a stance dip in a
      // frame or two, but gait penetration varies with phase (leg-proportion mismatch), so releasing
      // between steps pulses the pelvis and shifts the swing foot's apparent plant timing. Hold near
      // the cycle peak while moving; settle faster once stopped.
      if (dt > 0) { var tau = target > dyn ? 0.006 : (sv[0] > 0.3 ? 1.0 : 0.25); dyn += (target - dyn) * (1 - Math.exp(-dt / tau)); clampV[5] += (1 - clampV[5]) * (1 - Math.exp(-dt / 0.03)); }
      else { dyn = target; clampV[5] = 1; }
      clampV[4] = dyn;
      var lift = (sole.v[1] + dyn) * clampV[5];
      clampV[0] = lift;
      if (lift > 1e-5 || lift < -1e-5) {
        var ae = armInv.elements;                    // model-space (0,lift,0) -> Hips-parent space: lift * column 1
        hips.position.x += ae[4] * lift; hips.position.y += ae[5] * lift; hips.position.z += ae[6] * lift;
      }
      soleBoneLows(model, sole, _cm, boneLowV);
      if (targetV[4] > 0.5) flattenToe(model, sole, flatTmp, boneLowV, 0);
      if (targetV[5] > 0.5) flattenToe(model, sole, flatTmp, boneLowV, 1);
      // Post-flatten verification (rigging gaps lane, 2026-12-01): flattenToe pitches the toe
      // down after the lift is applied and its 1.2x overshoot can push sole-edge verts below
      // the plane (measured gaia-link idle -1.41 cm with lift 0). Re-scan and add the exact
      // shortfall, capped 3 cm, folded into the smoothed dyn so the next frame starts there.
      soleContacts(model, sole, _cm, scanV);
      var finalLow = scanV[0];   // post-lift rescan: bone worlds already carry base+dyn
      if (finalLow < sole.v[0] - 0.001) {
        var extra = sole.v[0] - finalLow; if (extra > 0.03) extra = 0.03;
        clampV[4] += extra;
        var liftExtra = extra * clampV[5];
        clampV[0] += liftExtra;
        var ae3 = armInv.elements;
        hips.position.x += ae3[4] * liftExtra; hips.position.y += ae3[5] * liftExtra; hips.position.z += ae3[6] * liftExtra;
      }
      lockStanceFoot(0, targetV[1], dt);
      lockStanceFoot(1, targetV[2], dt);
      // no return value: a returned double boxes a HeapNumber per call (read clampV via stanceLift)
    }

    var I = new THREE.Quaternion(), K = {}, identity = A.angleTo(I) < 0.009;
    skel.bones.forEach(function (name) {
      if (!bone[name]) return;
      var c = skel.bindWorldQ[name], O = new THREE.Quaternion(c[0], c[1], c[2], c[3]).invert().multiply(bindW[name].q);
      if (name !== 'Hips') { O.set(0, O.y, 0, O.w); if (O.length() < 1e-6) O.set(0, 0, 0, 1); O.normalize(); }   // twist about the bone only
      if (O.angleTo(I) > 0.009) identity = false;   // > 0.5°
      K[name] = O;
    });
    // Palm-roll correction: some rigs skin the hand mesh rolled off the canonical palm axis in
    // hand-bone local space (measured 2026-11-29: Gaia-Link palm normal (0.54,0.16,0.83) vs
    // canonical ZEROX (0.23,0.07,0.97); Harvester binds palms forward). Retarget preserves the
    // bind-relative pose, so that mesh roll survives into idle as palms turned out/up. Measure this
    // rig's palm normal from its skinned hand verts (PCA smallest axis) and rotate hand tracks
    // about the finger axis (local Y) so the posed palm matches the canonical one. Finger direction
    // and hit frames are untouched; canonical rigs measure ~0 and skip it.
    var palmCorr = {}, handRelax = {};
    (function () {
      if (!skel.palmLocal) return;
      var mesh = null;
      model.traverse(function (n) { if (n.isSkinnedMesh && n.skeleton && !mesh) mesh = n; });
      if (!mesh) return;
      var geo = mesh.geometry, pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
      if (!pos || !si || !sw) return;
      var v = new THREE.Vector3();
      ['LeftHand', 'RightHand'].forEach(function (hn) {
        if (!bone[hn] || !bindW[hn]) return;
        var bi = -1; for (var j = 0; j < mesh.skeleton.bones.length; j++) if (mesh.skeleton.bones[j] === bone[hn]) { bi = j; break; }
        if (bi < 0) return;
        var inv = mesh.skeleton.boneInverses[bi], pts = [], vidx = [];
        for (var i = 0; i < pos.count; i++) {
          var w = 0, idx = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], wts = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
          for (var k = 0; k < 4; k++) if (idx[k] === bi && wts[k] > w) w = wts[k];
          if (w > 0.5) { v.fromBufferAttribute(pos, i).applyMatrix4(inv); pts.push(v.x, v.y, v.z); vidx.push(i); }
        }
        if (pts.length < 30) return;
        var cx = 0, cy = 0, cz = 0, n = pts.length / 3;
        for (i = 0; i < pts.length; i += 3) { cx += pts[i]; cy += pts[i + 1]; cz += pts[i + 2]; }
        cx /= n; cy /= n; cz /= n;
        var a = [[0,0,0],[0,0,0],[0,0,0]], vv = [[1,0,0],[0,1,0],[0,0,1]];
        for (i = 0; i < pts.length; i += 3) { var dx = pts[i] - cx, dy = pts[i + 1] - cy, dz = pts[i + 2] - cz, d = [dx, dy, dz]; for (var r = 0; r < 3; r++) for (var c2 = 0; c2 < 3; c2++) a[r][c2] += d[r] * d[c2]; }
        for (var sweep = 0; sweep < 30; sweep++) for (var pq = 0; pq < 3; pq++) {
          var p = [0, 0, 1][pq], q = [1, 2, 2][pq];
          if (Math.abs(a[p][q]) < 1e-12) continue;
          var th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), cs = Math.cos(th), sn = Math.sin(th), kk, t1, t2;
          for (kk = 0; kk < 3; kk++) { t1 = a[kk][p]; t2 = a[kk][q]; a[kk][p] = cs * t1 - sn * t2; a[kk][q] = sn * t1 + cs * t2; }
          for (kk = 0; kk < 3; kk++) { t1 = a[p][kk]; t2 = a[q][kk]; a[p][kk] = cs * t1 - sn * t2; a[q][kk] = sn * t1 + cs * t2; }
          for (kk = 0; kk < 3; kk++) { t1 = vv[kk][p]; t2 = vv[kk][q]; vv[kk][p] = cs * t1 - sn * t2; vv[kk][q] = sn * t1 + cs * t2; }
        }
        var mi = 0; if (a[1][1] < a[mi][mi]) mi = 1; if (a[2][2] < a[mi][mi]) mi = 2;
        var nt = new THREE.Vector3(vv[0][mi], vv[1][mi], vv[2][mi]);
        if (nt.z < 0) nt.multiplyScalar(-1);   // canonical convention: palm normal +Z in hand local space
        var nc = skel.palmLocal[hn]; if (!nc) return;
        // Target palm normal in this rig's hand-local space under the twist-only retarget chain:
        // at bind the chain poses the hand at canonicalBind * K[hand], so the posed palm equals the
        // canonical posed palm exactly when corr * palmLocal(this rig) = K[hand]^-1 * palmLocal
        // (canonical). The correction is the shortest-arc rotation onto that target: palm
        // orientation matches the canonical clip, finger direction moves only by that same minimal
        // rotation, and limb swing directions (the twist chain's contract) are untouched.
        // (Gaia-Link's bind palm sits ~50° off canonical including pitch; a Y-only roll cannot fix
        // the pitch component.) Hit frames and clip timing are untouched.
        var mN = new THREE.Vector3(nc[0], nc[1], nc[2]).applyQuaternion(K[hn].clone().invert()).normalize();
        var corr = new THREE.Quaternion().setFromUnitVectors(nt.clone().normalize(), mN);
        if (corr.angleTo(new THREE.Quaternion()) > 0.035) palmCorr[hn] = corr;
        // Hand naturalness (round 2, 2026-11-29): palm-correct hands still read odd — flat splayed
        // fingers, stiff wrist. These rigs have NO finger bones (24-bone skeleton), so the relaxed
        // curl is baked into the hand verts at build: bend distal verts progressively toward the
        // palm about the measured side axis, draw distal spread in slightly (less splay, thumb
        // seats with the fingers), and add a small wrist-flexion relax to the hand tracks. Hit
        // frames, clip timing, and limb swing directions are untouched.
        (function () {
          var mx = 0; if (a[1][1] > a[mx][mx]) mx = 1; if (a[2][2] > a[mx][mx]) mx = 2;
          var ft = new THREE.Vector3(vv[0][mx], vv[1][mx], vv[2][mx]).normalize();
          var cen = new THREE.Vector3(cx, cy, cz);
          if (ft.dot(cen) < 0) ft.multiplyScalar(-1);   // wrist (local origin) -> fingertips
          var nt2 = nt.clone().addScaledVector(ft, -nt.dot(ft)).normalize();
          var st = new THREE.Vector3().crossVectors(ft, nt2).normalize();
          nt2 = new THREE.Vector3().crossVectors(st, ft).normalize();
          var wristQ = new THREE.Quaternion().setFromAxisAngle(st, 0.10);   // ~6° wrist flexion relax
          var uMin = Infinity, uMax = -Infinity, us = [];
          for (var ii = 0; ii < pts.length; ii += 3) { var uu = pts[ii] * ft.x + pts[ii + 1] * ft.y + pts[ii + 2] * ft.z; us.push(uu); if (uu < uMin) uMin = uu; if (uu > uMax) uMax = uu; }
          var len = uMax - uMin; if (!(len > 1e-6)) return;
          var uK = uMin + len * 0.52, CURL = 0.55, bent = 0;
          geo.userData.__handRelaxHands = geo.userData.__handRelaxHands || {};
          if (!geo.userData.__handRelaxHands[hn]) {
            geo.userData.__handRelaxHands[hn] = true;
            var bindM = new THREE.Matrix4().copy(inv).invert();
            var nrm = geo.attributes.normal;
            var pv = new THREE.Vector3(), nv = new THREE.Vector3();
            for (var vi = 0; vi < vidx.length; vi++) {
              var u = us[vi]; if (u <= uK) continue;
              var t = (u - uK) / (uMax - uK), ang = CURL * Math.pow(t, 1.3);
              var ca = Math.cos(ang), sa = Math.sin(ang);
              pv.set(pts[vi * 3], pts[vi * 3 + 1], pts[vi * 3 + 2]);
              var du = u - uK, dn = pv.dot(nt2), ds = pv.dot(st) * (1 - 0.15 * t);
              var ru = du * ca - dn * sa, rn = du * sa + dn * ca;
              pv.copy(ft).multiplyScalar(uK + ru).addScaledVector(nt2, rn).addScaledVector(st, ds);
              pv.applyMatrix4(bindM); pos.setXYZ(vidx[vi], pv.x, pv.y, pv.z);
              if (nrm) {
                nv.fromBufferAttribute(nrm, vidx[vi]).transformDirection(inv);
                var nu = nv.dot(ft), nn = nv.dot(nt2), ns = nv.dot(st);
                nv.copy(ft).multiplyScalar(nu * ca - nn * sa).addScaledVector(nt2, nu * sa + nn * ca).addScaledVector(st, ns).normalize();
                nv.transformDirection(bindM); nrm.setXYZ(vidx[vi], nv.x, nv.y, nv.z);
              }
              bent++;
            }
            pos.needsUpdate = true; if (nrm) nrm.needsUpdate = true;
          }
          handRelax[hn] = { q: wristQ, curlDeg: +(CURL * 180 / Math.PI).toFixed(1), wristDeg: 5.7, bentVerts: bent };
        })();
      });
    })();
    // Hips path: library -> model space (canonical armature = uniform scale), scaled by the LEG-length ratio and
    // re-based on this rig's ankle height so the feet meet the floor; then into this rig's Hips-parent space.
    function dist(a, b) { return bindW[a] && bindW[b] ? bindW[a].p.distanceTo(bindW[b].p) : 0; }
    var legT = (dist('LeftUpLeg', 'LeftLeg') + dist('LeftLeg', 'LeftFoot') + dist('RightUpLeg', 'RightLeg') + dist('RightLeg', 'RightFoot')) / 2;
    var legRatio = legT > 0 ? legT / skel.legM : 1;
    var ankT = bindW.LeftFoot && bindW.RightFoot ? Math.min(bindW.LeftFoot.p.y, bindW.RightFoot.p.y) : skel.ankleM * legRatio;
    // (rigging r3: bind-sole grounding offset is corrected by the stance clamp's constant baseShift,
    // not here — the retargeted hips path keeps the rig's ankle height, and the clamp plants the
    // mesh sole on the terrain plane at runtime.)
    var hipsT = bindW.Hips.p, hipsC = skel.hipsM, sc = skel.armatureScale;
    if (Math.abs(legRatio - 1) > 0.002 || Math.abs(ankT - skel.ankleM) > 0.001 || Math.abs(hipsT.x - hipsC[0]) + Math.abs(hipsT.z - hipsC[2]) > 0.002) identity = false;
    if (identity) {   // the armature must also be the canonical one (same uniform scale, no offset)
      var ae = armM.elements; if (Math.abs(ae[0] - sc) + Math.abs(ae[5] - sc) + Math.abs(ae[10] - sc) + Math.abs(ae[12]) + Math.abs(ae[13]) + Math.abs(ae[14]) > 1e-4) identity = false;
    }

    // ── clip retarget (lazy, cached per name + part) ───────────────────────────────────────────────
    var cache = {};
    function retarget(name) {
      if (cache[name]) return cache[name];
      var src = srcClips[name]; if (!src) return null;
      var tracks = [];
      var qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v = new THREE.Vector3();
      for (var t = 0; t < src.tracks.length; t++) {
        var tr = src.tracks[t], pn = THREE.PropertyBinding.parseTrackName(tr.name), bn = pn.nodeName, prop = pn.propertyName;
        if (!bone[bn]) continue;
        // Root anchor: in-place clips must start at the rig root. Some library clips keep the source
        // recording's absolute root (Double_Combo_Attack starts 1.70 m behind canonical hips), so the
        // overlay blend-in snapped the pelvis ~0.3 m in one frame. Shift the Hips XZ path so its first
        // key lands on canonical hips; relative travel inside the clip is preserved. Y is untouched.
        var ax = 0, az = 0;
        if (prop === 'position' && bn === 'Hips' && tr.values.length >= 3) { ax = tr.values[0] - hipsC[0] / sc; az = tr.values[2] - hipsC[2] / sc; }
        if (identity) {
          if (prop === 'quaternion' && (palmCorr[bn] || handRelax[bn])) {
            var pvals = new Float32Array(tr.values.length);
            for (k = 0; k < tr.values.length; k += 4) { qa.fromArray(tr.values, k); if (palmCorr[bn]) qa.multiply(palmCorr[bn]); if (handRelax[bn]) qa.multiply(handRelax[bn].q); qa.toArray(pvals, k); }
            tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, pvals));
            continue;
          }
          if (!ax && !az) { tracks.push(tr); continue; }
          var ivals = new Float32Array(tr.values);
          for (k = 0; k < ivals.length; k += 3) { ivals[k] -= ax; ivals[k + 2] -= az; }
          tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, ivals));
          continue;
        }
        var vals = new Float32Array(tr.values.length), k;
        if (prop === 'quaternion') {
          var parentName = bone[bn].parent && bone[bn].parent.name, Kp = bn === 'Hips' ? A : (K[parentName] || A);
          qb.copy(Kp).invert();
          for (k = 0; k < tr.values.length; k += 4) { qa.fromArray(tr.values, k); qa.premultiply(qb).multiply(K[bn]); if (palmCorr[bn]) qa.multiply(palmCorr[bn]); if (handRelax[bn]) qa.multiply(handRelax[bn].q); qa.toArray(vals, k); }
          tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, vals));
        } else if (prop === 'position' && bn === 'Hips') {
          for (k = 0; k < tr.values.length; k += 3) {
            v.fromArray(tr.values, k); v.x -= ax; v.z -= az; v.multiplyScalar(sc);          // canonical model space, root-anchored
            v.set(hipsT.x + (v.x - hipsC[0]) * legRatio, ankT + (v.y - skel.ankleM) * legRatio, hipsT.z + (v.z - hipsC[2]) * legRatio);
            v.applyMatrix4(armInv); v.toArray(vals, k);
          }
          tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, vals));
        }
      }
      return (cache[name] = new THREE.AnimationClip(name, src.duration, tracks));
    }
    function part(name, which) {        // 'upper' | 'lower' subset of a retargeted clip
      var key = name + '#' + which; if (cache[key]) return cache[key];
      var c = retarget(name); if (!c) return null;
      var up = which === 'upper';
      var tr = c.tracks.filter(function (t) { return !!upperSet[THREE.PropertyBinding.parseTrackName(t.name).nodeName] === up; });
      return (cache[key] = new THREE.AnimationClip(key, c.duration, tr));
    }

    var mixer = o.mixer || new THREE.AnimationMixer(model);

    // ── size: clip speeds are for the canonical leg; strides scale with THIS agent's leg in world metres ──
    // (o.hipM = the agent's hip height in metres, if the host prefers to state it)
    var num = new Float64Array(3);   // [strideScale, full sum, upper sum] — doubles returned via this, never boxed
    // three's getMaxScaleOnAxis() returns a boxed double, so the world scale is re-read only every 32nd call (a model's
    // scale changes rarely); the result lives in num[0]
    var ssTick = 0;
    function strideScale() {
      if (o.hipM) { num[0] = o.hipM / skel.hipM; return; }
      if ((ssTick++ & 31) !== 0 && num[0] > 0) return;
      model.updateWorldMatrix(true, false);
      var s = legRatio * model.matrixWorld.getMaxScaleOnAxis() / upm;
      num[0] = s > 0.1 && s < 10 ? s : 1;
    }

    // idle desync: every body breathes on its own phase/rate so a camp of 15 does not pulse in
    // lockstep. Set ONCE at slot creation (action time + timeScale) — update() never rewrites them,
    // so the allocation-free steady state is untouched. Deterministic per instance from the model uuid.
    var idleHash = 2166136261, uuidStr = (model && model.uuid) || '';
    for (i = 0; i < uuidStr.length; i++) { idleHash ^= uuidStr.charCodeAt(i); idleHash = (idleHash * 16777619) >>> 0; }
    if (!uuidStr) idleHash = (Math.abs(hipsT.x * 12582917 + hipsT.z * 741103 + legRatio * 104729) * 1000) >>> 0;
    var idleRate = 0.97 + ((idleHash % 1000) / 1000) * 0.06;          // 0.97–1.03
    var dIdle = new Float64Array(1); dIdle[0] = idleRate;             // typed-array copy: the per-frame debug mirror reads this, never a boxed closure double
    var idlePhase = ((idleHash >>> 10) % 1000) / 1000;                // 0–1 of the idle cycle

    // ── locomotion slots: lower + upper actions each, phase-locked ─────────────────────────────────
    var slots = [], slotBy = {};
    LOCO.forEach(function (key) {
      var name = meta.locomotion[key]; if (!name || !srcClips[name] || !byName[name]) return;
      var m = byName[name], lo = mixer.clipAction(part(name, 'lower')), hi = mixer.clipAction(part(name, 'upper'));
      lo.setEffectiveWeight(0); hi.setEffectiveWeight(0); lo.timeScale = 0; hi.timeScale = 0; lo.play(); hi.play();
      var s = { key: key, idx: LOCO.indexOf(key), name: name, dur: m.duration, speed: m.speedMps || 0, phaseOff: m.footPhase || 0, lo: lo, hi: hi, w: 0, tw: 0, ts: 0, cts: key === 'idle' ? 1 : 0, wlo: 0, whi: 0, on: false };
      if (key === 'idle') { lo.timeScale = idleRate; hi.timeScale = idleRate; lo.time = idlePhase * m.duration; hi.time = idlePhase * m.duration; }
      slots.push(s); slotBy[key] = s;
    });
    var moving = slots.filter(function (s) { return s.key !== 'idle' && s.speed > 0; }).sort(function (a, b) { return a.speed - b.speed; });

    // ── overlays: a small fixed pool (2 full + 2 upper), crossfaded ─────────────────────────────────
    function mkOverlay() { return { action: null, name: '', meta: null, w: 0, target: 0, fade: 0.15, once: true, onHit: null, onEnd: null, hitIdx: 0, prevT: 0, age: 0, next: '', tag: '' }; }
    var full = [mkOverlay(), mkOverlay()], upper = [mkOverlay(), mkOverlay()];

    var sv = new Float64Array(4);   // [smoothed speed, cycle phase, seconds airborne, target speed] (typed array: a double field write can box)
    var st = { grounded: true, jumping: false, fallLoop: false, upperLatch: false, wInit: false };
    // debug values live in typed arrays (a keyed double store would box a HeapNumber every frame); read via getters
    var dW = new Float64Array(4), dTS = new Float64Array(4), dS = new Float64Array(4);   // dS: full, upper, speed, stride
    function view(arr) { var o = {}; LOCO.forEach(function (k, i) { Object.defineProperty(o, k, { get: function () { return arr[i]; }, enumerable: true }); }); return o; }
    var debug = { w: view(dW), timeScale: view(dTS) };
    ['full', 'upper', 'speed', 'stride'].forEach(function (k, i) { Object.defineProperty(debug, k, { get: function () { return dS[i]; }, enumerable: true }); });
    Object.defineProperty(debug, 'idleRate', { get: function () { return idleRate; }, enumerable: true });
    Object.defineProperty(debug, 'idlePhase', { get: function () { return idlePhase; }, enumerable: true });

    function clearOverlay(ov) {
      if (ov.action) ov.action.stop();
      var cb = ov.onEnd, nm = ov.name;
      ov.action = null; ov.meta = null; ov.onHit = null; ov.onEnd = null; ov.w = 0; ov.target = 0; ov.next = ''; ov.tag = '';
      if (cb) cb(nm);
    }
    function startOverlay(pool, name, opts, layer) {
      var clip = layer === 'upper' ? part(name, 'upper') : retarget(name); if (!clip) return false;
      var m = byName[name] || {};
      var action = mixer.clipAction(clip), carry = 0;
      // slot 0 = newest (fading in), slot 1 = the one it replaces (fading out); the oldest is dropped
      var old = pool[1], cur = pool[0];
      if (old.action && old.action !== action) clearOverlay(old);
      pool[0] = old; pool[1] = cur;
      if (cur.action === action) { carry = cur.w; cur.action = null; cur.onEnd = null; clearOverlay(cur); }   // re-trigger: restart in place
      else if (cur.action) cur.target = 0;
      if (old.action === action) { carry = old.w; old.action = null; }
      var ov = pool[0], once = opts.once !== undefined ? !!opts.once : !m.loop;
      action.reset(); action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); action.clampWhenFinished = true;
      action.timeScale = opts.timeScale || 1; action.setEffectiveWeight(carry); action.play();
      ov.action = action; ov.name = name; ov.meta = m; ov.w = carry; ov.target = 1; ov.fade = opts.fade !== undefined ? opts.fade : 0.15;
      // attack readability: a stock 0.15 s fade-in eats most of a short clip's windup (Sword_Regular_A hits at
      // 0.333 s, Melee_Hook at 0.267 s), so the anticipation never reaches full weight before contact. Cap the
      // fade at 30% of the time to the first hit frame (floor 0.04 s) so windup reads at full pose.
      if (m.hitTimes && m.hitTimes.length) { var fadeCap = Math.max(0.04, m.hitTimes[0] * 0.3); if (ov.fade > fadeCap) ov.fade = fadeCap; }
      ov.once = once; ov.onHit = opts.onHit || null; ov.onEnd = opts.onEnd || null; ov.hitIdx = 0; ov.prevT = 0; ov.age = 0; ov.next = opts.next || ''; ov.tag = opts.tag || '';
      if (pool[1].action) pool[1].fade = ov.fade;
      return true;
    }
    var chainOpts = { fade: 0.15, once: false, layer: 'full', tag: 'air' };   // reused: chaining happens inside update()
    // Contact/balance diagnostics view (getters over contactV; reading is host-side, never per-frame ours).
    var contactView = {};
    [['leftLow', 0], ['rightLow', 1], ['leftVel', 2], ['rightVel', 3], ['supportCount', 6], ['leftX', 7], ['leftZ', 8], ['rightX', 9], ['rightZ', 10], ['liftTarget', 11], ['comX', 12], ['comZ', 13], ['balanceMargin', 14], ['supportX', 15], ['supportZ', 16]].forEach(function (pair) {
      Object.defineProperty(contactView, pair[0], { get: function () { return contactV[pair[1]]; }, enumerable: true });
    });
    Object.defineProperty(contactView, 'left', { get: function () { return contactV[4] > 0.5; }, enumerable: true });
    Object.defineProperty(contactView, 'right', { get: function () { return contactV[5] > 0.5; }, enumerable: true });

    // Interaction poses (2026-11-30 animations polish): existing work clips get stable host names so
    // pickup/storage/forge/home actions can ask for intent instead of hard-coding clip names. Visual
    // only — hosts keep their own grant/use timing; these helpers never change damage or economy.
    var INTERACTIONS = {
      pickup: ['Farm_Harvest'], harvest: ['Farm_Harvest'], storage: ['Chest_Open'], storageOpen: ['Chest_Open'], chest: ['Chest_Open'],
      forge: ['TreeChopping_Loop'], forgeWork: ['TreeChopping_Loop'], work: ['TreeChopping_Loop'],
      plant: ['Farm_PlantSeed'], water: ['Farm_Watering'], carry: ['Walk_Carry_Loop'], consume: ['Consume'], use: ['Consume'],
      sit: ['Sit_Chair_Loop']
    };
    function interactionClip(kind) {
      var list = INTERACTIONS[kind] || [];
      for (var i = 0; i < list.length; i++) if (srcClips[list[i]] && byName[list[i]]) return list[i];
      var a = meta.actions && meta.actions[kind];
      return a && srcClips[a] && byName[a] ? a : null;
    }

    var api = {
      mixer: mixer, meta: meta, debug: debug, retargeted: !identity, palmCorr: palmCorr, handRelax: handRelax,
      applyStanceClamp: applyStanceClamp,
      stanceLift: function () { return clampV[0]; },
      contact: contactView,
      has: function (name) { return !!srcClips[name]; },
      clip: retarget,
      rootMotion: function (name) { var m = byName[name]; return m ? m.rootMotionM : null; },
      // attack phase at clip time t (reused result object — read fields before the next call), the live
      // phase of the newest overlay, and the world-weapons state ('charge'|'attack'|'drawn'|'idle') for a time
      attackPhase: function (name, t) { return phaseForClip(byName[name], t); },
      activeAttackPhase: function () { var ov = full[0].action ? full[0] : upper[0]; if (!ov.action) { phaseOut.phase = 'idle'; phaseOut.weaponState = 'idle'; phaseOut.hitIndex = -1; return phaseOut; } return phaseForClip(ov.meta, ov.action.time); },
      weaponStateFor: function (name, t) { return phaseForClip(byName[name], t).weaponState; },
      setLocomotion: function (speedMps, grounded) {
        // Sanitize: an Infinity/huge host speed used to poison the smoothed speed
        // (Inf -> NaN on the next frame) and NaN the whole rig permanently
        // (probe, 2026-12-05). Finite speeds in [0, SPEED_CAP] are untouched.
        var v = +speedMps;
        sv[3] = v > 0 ? (v < SPEED_CAP ? v : SPEED_CAP) : 0;
        var g = grounded !== false;
        if (g && !st.grounded && (st.jumping || st.fallLoop)) { st.grounded = true; api.land(); }
        st.grounded = g;
      },
      play: function (name, opts) {
        opts = opts || {};
        var m = byName[name]; if (!m || !srcClips[name]) return false;
        var layer = opts.layer;
        if (!layer) {   // hysteresis: engage upper-body attacks above 0.35 m/s, release below 0.2 — no layer flip-flop at the old 0.3 edge
          if (sv[0] > 0.35) st.upperLatch = true; else if (sv[0] < 0.2) st.upperLatch = false;
          layer = m.upperOk && st.upperLatch ? 'upper' : 'full';
        }
        return startOverlay(layer === 'upper' ? upper : full, name, opts, layer);
      },
      interactionClip: interactionClip,
      playInteraction: function (kind, opts) {
        opts = opts || {};
        var name = interactionClip(kind); if (!name) return false;
        var loopWork = kind === 'forge' || kind === 'forgeWork' || kind === 'work' || kind === 'carry' || kind === 'sit';
        return api.play(name, {
          fade: opts.fade !== undefined ? opts.fade : 0.12,
          once: opts.once !== undefined ? !!opts.once : !loopWork,
          layer: opts.layer || 'full',
          timeScale: opts.timeScale || 1,
          onEnd: opts.onEnd || null,
          tag: opts.tag || ('interaction:' + kind)
        });
      },
      stop: function (fade) {
        for (var i = 0; i < 2; i++) { full[i].target = 0; upper[i].target = 0; if (fade !== undefined) { full[i].fade = fade; upper[i].fade = fade; } }
        st.jumping = false; st.fallLoop = false;
      },
      jump: function () {
        var a = meta.actions; st.jumping = true; st.fallLoop = false;
        return a.jumpStart ? api.play(a.jumpStart, { fade: 0.06, once: true, layer: 'full', next: a.jumpLoop || '', tag: 'air' }) : false;
      },
      land: function () {
        var a = meta.actions, was = st.jumping || st.fallLoop; st.jumping = false; st.fallLoop = false;
        strideScale(); var walk = slotBy.walk ? slotBy.walk.speed * num[0] : 1.5;
        if (sv[3] > walk * 0.6 || !a.jumpLand) { if (was) { full[0].target = 0; full[0].fade = 0.12; } return false; }   // moving: blend straight back
        // landing weight reads from air time (r3): a hop settles soft (1.15x), a long fall lands hard
        // and fast (up to 1.75x) — sv[2] still holds the airborne seconds at this call.
        var lts = 1.15 + sv[2] * 0.5; if (lts > 1.75) lts = 1.75;
        return api.play(a.jumpLand, { fade: 0.05, once: true, layer: 'full', timeScale: lts });
      },
      roll: function () { var a = meta.actions; return a.roll ? api.play(a.roll, { fade: 0.06, once: true, layer: 'full' }) : false; },
      update: update,
    };

    function stepOverlays(pool, dt, out) {
      var total = 0;
      for (var i = 0; i < 2; i++) {
        var ov = pool[i]; if (!ov.action) continue;
        ov.age += dt;
        var dur = ov.action.getClip().duration;
        // once: start fading out so the fade ends with the clip. Attacks fade over their recovery
        // tail (rigging r3): the stock 0.2 s fade snapped the combo tail (hand velocity 3.7 -> 29.6
        // rad/s at blend-out); a recovery-scaled window (45% of post-hit recovery, cap 0.45 s,
        // never starting before the last hit frame) settles the follow-through. Hit times untouched.
        if (ov.once && ov.target > 0) {
          var fo = Math.min(ov.fade > 0 ? ov.fade : 0.15, dur * 0.25);
          if (ov.meta && ov.meta.hitTimes && ov.meta.hitTimes.length) {
            var lastHit = ov.meta.hitTimes[ov.meta.hitTimes.length - 1];
            var recover = dur - (lastHit + 0.06);
            if (recover > 0) { fo = Math.min(0.45, Math.max(fo, recover * 0.45)); if (dur - fo < lastHit + 0.06) fo = dur - (lastHit + 0.06); }
          }
          if (ov.action.time >= dur - fo * ov.action.timeScale || !ov.action.isRunning() && ov.age > 0.05) {
            ov.target = 0; ov.fade = fo;
            if (ov.next && pool === full && !st.grounded) { var nx = ov.next; ov.next = ''; if (nx === meta.actions.jumpLoop) st.fallLoop = true; chainOpts.fade = fo; api.play(nx, chainOpts); stepOverlays(pool, 0, out); return; }
          }
        }
        // both fade directions settle exponentially (ease-out): the pose arrives fast then settles, so
        // short windups read at near-full weight early, and the tail no longer stops dead at zero the
        // way the old linear fade-out did. Rate 6.9/fade reaches 99.9% inside the fade window, so
        // retire timing and hit frames are unchanged. Snap the last 0.002 so a settled overlay stops
        // writing weights (the allocation-free steady state depends on it).
        var dw = ov.target - ov.w;
        if (dw < 0.002 && dw > -0.002) ov.w = ov.target;
        else ov.w += dw * (1 - Math.exp(-dt * 6.9 / (ov.fade > 0 ? ov.fade : 0.15)));
        if (i === 1) ov.w = Math.min(ov.w, 1 - pool[0].w);       // the older one never pushes the sum past 1
        total += ov.w;
      }
      num[out] = total;
    }
    function fireHits(ov) {
      if (!ov.action || !ov.meta || !ov.meta.hitTimes) { if (ov.action) ov.prevT = ov.action.time; return; }
      var t = ov.action.time, h = ov.meta.hitTimes;
      if (t < ov.prevT - 1e-6) { ov.hitIdx = 0; ov.prevT = -1; }   // clip looped (or restarted): hit frames must fire again next pass (prevT reset too, or the stale end-of-clip time skips them)
      while (ov.hitIdx < h.length && h[ov.hitIdx] <= t && h[ov.hitIdx] > ov.prevT - 1e-6) { if (ov.onHit) ov.onHit(ov.hitIdx, ov.name); ov.hitIdx++; }
      while (ov.hitIdx < h.length && h[ov.hitIdx] <= ov.prevT) ov.hitIdx++;
      ov.prevT = t;
    }
    function retire(pool) {
      for (var i = 0; i < 2; i++) if (pool[i].action && pool[i].w <= 0 && pool[i].target <= 0) clearOverlay(pool[i]);
    }

    function update(dt) {
      if (!(dt > 0)) dt = 0;
      if (dt > 0.1) dt = 0.1;
      // requested speed, smoothed; air state
      var vPrev = sv[0];
      sv[0] += (sv[3] - sv[0]) * (1 - Math.exp(-dt / (sv[3] > sv[0] ? SPEED_TAU_UP : SPEED_TAU_DOWN)));
      // self-heal: a poisoned speed/phase must never NaN the rig. Comparison checks, not
      // isFinite(): passing a double to the global isFinite boxes a HeapNumber per call
      // (measured 35.6 B/call steady-state regression, 2026-12-05).
      if (sv[0] !== sv[0] || sv[0] === Infinity || sv[0] === -Infinity) sv[0] = sv[3];
      if (sv[1] !== sv[1] || sv[1] === Infinity || sv[1] === -Infinity) sv[1] = START_PHASE;
      // Start pop (2026-12-05): the cycle phase froze wherever the last stop ended, so
      // restarting blended idle into a mid-stride pose in ~3 frames and teleported the
      // feet (measured max bone step 392 mm in one frame, SHADDAI 0->1.7 m/s). A start
      // from a full stop (smoothed speed was ~0) resumes at START_PHASE, where the gait
      // feet sit closest to the idle stance (measured max foot displacement 136 mm vs
      // 629 mm at the worst frozen phase); brief stops keep their phase continuity.
      if (vPrev < 1e-3 && sv[0] >= 1e-3) sv[1] = START_PHASE;
      if (!st.grounded) {
        sv[2] += dt;
        if (sv[2] > AIR_DELAY && !st.jumping && !st.fallLoop && meta.actions.jumpLoop) { st.fallLoop = true; chainOpts.fade = 0.2; api.play(meta.actions.jumpLoop, chainOpts); }
      } else sv[2] = 0;

      // locomotion weights (sum to 1) + phase-locked cycle
      strideScale(); var sc = num[0], v = sv[0], i, s;
      for (i = 0; i < slots.length; i++) { if (slots[i].tw !== 0) slots[i].tw = 0; if (slots[i].ts !== 0) slots[i].ts = 0; }   // write-on-change only: steady frames must allocate nothing
      var idle = slotBy.idle, stride = 0, rate = 0;
      if (moving.length === 0 || v < 1e-3) { if (idle) { if (idle.tw !== 1) idle.tw = 1; } else if (moving.length && moving[0].tw !== 1) moving[0].tw = 1; }
      else {
        var lo = moving[0], sLo = lo.speed * sc;
        if (v <= sLo) {                                  // idle -> slowest gait
          var a = idle ? Math.min(1, v / (0.5 * sLo)) : 1;
          a = a * a * (3 - 2 * a);                       // smoothstep: weight eases in/out of idle instead of ramping linearly
          if (lo.tw !== a) lo.tw = a; if (idle && idle.tw !== 1 - a) idle.tw = 1 - a;
          stride = sLo * lo.dur;
        } else {
          var j = 0; while (j < moving.length - 1 && v > moving[j + 1].speed * sc) j++;
          var A1 = moving[j], B1 = moving[j + 1];
          if (!B1) { if (A1.tw !== 1) A1.tw = 1; stride = A1.speed * sc * A1.dur; if (v / (A1.speed * sc) > MAX_TS) stride = v / MAX_TS * A1.dur; }
          else {
            var sa = A1.speed * sc, sb = B1.speed * sc, t = (v - sa) / (sb - sa);
            t = t * t * (3 - 2 * t);                     // smoothstep gait crossfade; stride follows the same eased t so phase stays locked
            if (A1.tw !== 1 - t) A1.tw = 1 - t; if (B1.tw !== t) B1.tw = t;
            stride = (sa * A1.dur) * (1 - t) + (sb * B1.dur) * t;
          }
        }
        rate = stride > 0 ? v / stride : 0;             // cycles per second, shared by every gait
        sv[1] = (sv[1] + rate * dt) % 1;
      }
      // Weight smoothing (2026-12-05): target weights follow the smoothed speed, whose
      // idle->gait ramp saturates in ~3 frames, so a restart after a brief stop snapped
      // the pose half-idle -> full gait in one frame (measured max bone step 227 mm,
      // SHADDAI restart after a 10-frame stop). Ease the applied weights toward the
      // targets (same factor for every slot, so the sum stays 1; snap when settled so
      // the allocation-free steady state still writes nothing). Steady weights, rate
      // and stride are unchanged — only the transient blend spreads over ~0.15 s.
      // Weight smoothing (2026-12-05): target weights follow the smoothed speed, whose
      // idle->gait ramp saturates in ~3 frames, so a restart after a brief stop snapped
      // the pose half-idle -> full gait in one frame (measured max bone step 227 mm,
      // SHADDAI restart after a 10-frame stop). Ease the applied weights toward the
      // targets (same factor for every slot, so the sum stays 1; snap when settled so
      // the allocation-free steady state still writes nothing). Steady weights, rate
      // and stride are unchanged — only the transient blend spreads over ~0.15 s.
      var wMax = 0;
      for (i = 0; i < slots.length; i++) { var dw = slots[i].tw - slots[i].w; if (dw < 0) dw = -dw; if (dw > wMax) wMax = dw; }
      if (!st.wInit || wMax < 0.001) { for (i = 0; i < slots.length; i++) if (slots[i].w !== slots[i].tw) slots[i].w = slots[i].tw; }
      else if (dt > 0) { var wk = 1 - Math.exp(-dt / WEIGHT_TAU); for (i = 0; i < slots.length; i++) slots[i].w += (slots[i].tw - slots[i].w) * wk; }
      st.wInit = true;
      stepOverlays(full, dt, 1); stepOverlays(upper, dt, 2); var F = num[1], U = num[2];
      if (F > 1) F = 1; if (U > 1) U = 1;
      for (i = 0; i < slots.length; i++) {
        s = slots[i];
        // the mixer advances each gait at timeScale = cycles/s × duration, so all gaits share one phase; a gait that
        // fades in is snapped onto that phase first. Fields are written only on change (three boxes each double write).
        if (s.key === 'idle') { if (s.ts !== 1) s.ts = 1; }
        else {
          var nts = rate * s.dur; if (s.ts !== nts) s.ts = nts;
          if (s.w > 0 && !s.on) { var t0 = (((sv[1] - rate * dt + s.phaseOff) % 1 + 1) % 1) * s.dur; s.lo.time = t0; s.hi.time = t0; }
          if (s.ts !== s.cts) { s.lo.timeScale = s.ts; s.hi.timeScale = s.ts; s.cts = s.ts; }
        }
        s.on = s.w > 0;
        var wl = s.w * (1 - F), wh = wl * (1 - U);
        if (wl !== s.wlo) { s.lo.setEffectiveWeight(wl); s.wlo = wl; }
        if (wh !== s.whi) { s.hi.setEffectiveWeight(wh); s.whi = wh; }
        dW[s.idx] = s.w; dTS[s.idx] = s.key === 'idle' ? dIdle[0] : s.ts;
      }
      for (i = 0; i < 2; i++) {
        if (full[i].action) full[i].action.setEffectiveWeight(full[i].w);
        if (upper[i].action) upper[i].action.setEffectiveWeight(upper[i].w * (1 - F));
      }
      dS[0] = F; dS[1] = U; dS[2] = v; dS[3] = stride;
      mixer.update(dt);
      // stance clamp: grounded frames only — airborne feet are supposed to leave the sole plane, and
      // the 'air' overlay (jump loop) owns the pelvis while it runs. Attacks stay clamped: their
      // stance foot must plant, not sink (measured kick dip -0.116 m before this clamp).
      clampV[3] = 0.008 * (sv[0] >= 0.8 ? 1 : sv[0] / 0.8);   // swing clearance while travelling; idle/attacks plant at the plane
      if (o.stanceClamp !== false && st.grounded && !st.jumping && !st.fallLoop) applyStanceClamp(dt);
      else if (clampV[5] > 0) { clampV[5] *= Math.exp(-dt / 0.04); if (clampV[5] < 1e-4) clampV[5] = 0; var lf = sole ? (sole.v[1] + clampV[4]) * clampV[5] : 0; clampV[0] = lf; if (lf > 1e-5 || lf < -1e-5) { var ae2 = armInv.elements; hips.position.x += ae2[4] * lf; hips.position.y += ae2[5] * lf; hips.position.z += ae2[6] * lf; } }   // takeoff: decay the plant shift instead of dropping the pelvis in one frame
      for (i = 0; i < 2; i++) { fireHits(full[i]); fireHits(upper[i]); }
      retire(full); retire(upper);
    }

    return api;
  }

  // Standalone stance clamp for hosts that drive their own mixer (the player hero's baked-clip path):
  // same foot-plant pelvis solve as the animator's, built from the model's rest pose. Build at rest
  // (before the first mixer update), then call apply(dt) once per frame after that mixer poses the rig,
  // grounded frames only. Returns null when the model has no Hips/foot bones to clamp.
  function buildStanceClamp(o) {
    var THREE = o && o.THREE, model = o && o.model;
    if (!THREE || !model) return null;
    model.updateMatrixWorld(true);
    var modelInv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    var hips = null;
    model.traverse(function (n) { if (!hips && n.isBone && n.name === 'Hips') hips = n; });
    var sole = collectSole(THREE, model);
    if (!hips || !sole) return null;
    var armInv = new THREE.Matrix4().multiplyMatrices(modelInv, hips.parent.matrixWorld).invert();
    var clampV = new Float64Array(2);   // [total lift, lowest sole Y] in model units
    var _cm = new THREE.Matrix4();
    var scanV = new Float64Array(9), contactState = new Float64Array(5), targetV = new Float64Array(6);
    var boneLowV = new Float64Array(8), flatTmp = makeIKTmp(THREE);
    var stV = new Float64Array([0, NaN, NaN, 0, 0]);   // [swing clearance, prev model X, prev model Z, smoothed dyn, model speed]
    function apply(dt) {
      model.updateWorldMatrix(true, false);
      var me = model.matrixWorld.elements;
      if (dt > 0 && isFinite(stV[1])) {
        var sc = Math.sqrt(me[0] * me[0] + me[1] * me[1] + me[2] * me[2]) || 1;
        var dx = me[12] - stV[1], dz = me[14] - stV[2];
        var sp = Math.sqrt(dx * dx + dz * dz) / dt / sc;
        stV[4] = sp;
        var want = 0.008 * (sp >= 0.8 ? 1 : sp / 0.8);
        stV[0] += (want - stV[0]) * (1 - Math.exp(-dt / 0.08));
      }
      stV[1] = me[12]; stV[2] = me[14];
      soleContacts(model, sole, _cm, scanV);
      clampV[1] = scanV[0];
      fulcrumLiftTarget(sole, scanV, contactState, dt, stV[0], targetV);
      var target = targetV[0];
      // Idle settle (2026-12-01, same rule as the animator's clamp): nearly stopped with quiet
      // feet, settle the pelvis down until the lowest sole meets the plane (capped 5 cm).
      if (target <= 0 && stV[4] < 0.3 && targetV[1] < 0.25 && targetV[1] > -0.25 && targetV[2] < 0.25 && targetV[2] > -0.25) {
        var floatAmt = scanV[0] + sole.v[1] - sole.v[0];
        if (floatAmt > 0.004) { target = -floatAmt; if (target < -0.05) target = -0.05; }
      }
      var dyn = stV[3];
      if (dt > 0) { var tau = target > dyn ? 0.006 : (stV[0] > 0.006 ? 1.0 : 0.25); dyn += (target - dyn) * (1 - Math.exp(-dt / tau)); }
      else dyn = target;
      stV[3] = dyn;
      var lift = sole.v[1] + dyn;
      clampV[0] = lift;
      if (lift > 1e-5 || lift < -1e-5) {
        var ae = armInv.elements;
        hips.position.x += ae[4] * lift; hips.position.y += ae[5] * lift; hips.position.z += ae[6] * lift;
      }
      soleBoneLows(model, sole, _cm, boneLowV);
      if (targetV[4] > 0.5) flattenToe(model, sole, flatTmp, boneLowV, 0);
      if (targetV[5] > 0.5) flattenToe(model, sole, flatTmp, boneLowV, 1);
      // Post-flatten verification (2026-12-01, same rule as the animator's clamp).
      soleContacts(model, sole, _cm, scanV);
      var finalLow = scanV[0];   // post-lift rescan: bone worlds already carry base+dyn
      if (finalLow < sole.v[0] - 0.001) {
        var extra = sole.v[0] - finalLow; if (extra > 0.03) extra = 0.03;
        stV[3] += extra; clampV[0] += extra;
        var ae3 = armInv.elements;
        hips.position.x += ae3[4] * extra; hips.position.y += ae3[5] * extra; hips.position.z += ae3[6] * extra;
      }
    }
    return { apply: apply, reset: function () { clampV[0] = 0; stV[0] = 0; stV[1] = NaN; stV[2] = NaN; stV[3] = 0; stV[4] = 0; contactState[2] = 0; contactState[3] = 0; contactState[4] = 0; }, supportCount: function () { return targetV[3]; } };
  }

  // Combat animation coverage (combat r3): one auditable map from combat action to library clip.
  // Hosts use it to prove attack/block/hit/death/get-up exist before claiming a rig is combat-ready.
  var COMBAT_CLIPS = {
    attack1: 'Left_Jab_from_Guard', attack2: 'Lunge_Spin_Kick', heavy: 'Sword_Heavy_Combo',
    kick: 'Large_step_then_high_kick', combo: 'Double_Combo_Attack', aimfire: 'Aim_Fire',
    block: 'Sword_Block', shieldLoop: 'Idle_Shield_Loop', shieldBreak: 'Idle_Shield_Break',
    shieldDash: 'Shield_Dash', shieldStrike: 'Shield_OneShot',
    hit: 'Hit_Knockback', death: 'Lie_Down', getUp: 'LayToIdle'
  };
  function combatAnimCoverage(meta) {
    var names = {};
    if (meta && meta.clips) meta.clips.forEach(function (c) { names[c.name] = c; });
    var actions = (meta && meta.actions) || {};
    var out = {}, missing = [];
    Object.keys(COMBAT_CLIPS).forEach(function (action) {
      var clip = actions[action] || COMBAT_CLIPS[action];
      var present = !!names[clip];
      out[action] = { clip: clip, present: present, hitTimes: present ? (names[clip].hitTimes || []).slice() : [] };
      if (!present) missing.push(action);
    });
    out.missing = missing;
    out.complete = missing.length === 0;
    return out;
  }

  var root = typeof window !== 'undefined' ? window : globalThis;
  root.buildAgentAnimator = buildAgentAnimator;
  root.buildStanceClamp = buildStanceClamp;
  root.fulcrumLiftTarget = fulcrumLiftTarget;
  root.solveTwoBoneIK = solveTwoBoneIK;
  root.COMBAT_CLIPS = COMBAT_CLIPS;
  root.combatAnimCoverage = combatAnimCoverage;
  // standalone phase lookup for hosts driving baked clips with their own mixer (no animator instance):
  // attackPhaseFor(meta, 'Sword_Heavy_Combo', t) -> reused {phase, weaponState, hitIndex, phaseT, ...}
  root.attackPhaseFor = function (meta, name, t) {
    var m = null; if (meta && meta.clips) for (var i = 0; i < meta.clips.length; i++) if (meta.clips[i].name === name) { m = meta.clips[i]; break; }
    return phaseForClip(m, t);
  };
})();
