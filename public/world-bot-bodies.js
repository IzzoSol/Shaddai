/* world-bot-bodies.js — code-built, fully RIGGED bot bodies from the owner's refs (no fal spend). 2026-09-29.
 *   var b = WorldBotBodies.build(THREE, kind, style?)   kind: 'scrap' | 'lanky' | 'unicycle' | 'analyst' | 'casino'
 *   -> { root, nodes:{name:Object3D}, clips:{idle, walk, run, wave, talk, ...} (THREE.AnimationClip), sockets:{handR, back, head}, height, kind, wheeled }
 *   Rig = a named joint hierarchy (hip > torso > head/antennas/arms > forearms > hands ; hip > legs > shins ; wheeled: root > wheel, lean, torso...). Clips are real
 *   AnimationClips on those named joints, so an AnimationMixer plays them exactly like a GLB agent. Metres, +z = front, y up, feet/tire at y=0.
 *   Refs: scrap = e748c454 (box head, yellow eyes, antennas, orange/red torso, pink sneakers) · lanky = 92815f70 (tall cream/grey, red bands, red sneakers)
 *         unicycle = fc6ed6df (orange single-wheel, cyan eye, red cross) · analyst = 05befa54 (white ball head, red eye, gold rim wheel) · casino = 4a08a35e (slot-machine mech).
 *   Variants: pass a style {body, head, eye, accent} to recolour any kind (the other roster bots reuse these four bodies until new refs arrive).
 */
(function (root) {
  'use strict';
  function build(THREE, kind, style) {
    var st = Object.assign({}, DEF[kind] || DEF.scrap, style || {});
    var N = {}, sock = {}, R = new THREE.Group(); R.name = 'bot-' + kind; N.root = R;
    var mats = {};
    function M(c, o) { var k = c + JSON.stringify(o || {}); return mats[k] || (mats[k] = new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.35 }, o || {}))); }
    function J(name, parent, x, y, z) { var g = new THREE.Group(); g.name = name; g.position.set(x || 0, y || 0, z || 0); (parent || R).add(g); N[name] = g; return g; }
    function P(parent, geo, mat, x, y, z, rx, ry, rz, sx, sy, sz) { var m = new THREE.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0); if (sx != null) m.scale.set(sx, sy == null ? sx : sy, sz == null ? sx : sz); parent.add(m); return m; }
    var Bx = function (w, h, d) { return new THREE.BoxGeometry(w, h, d); }, Cy = function (rt, rb, h, s) { return new THREE.CylinderGeometry(rt, rb, h, s || 16); }, Sp = function (r, a, b) { return new THREE.SphereGeometry(r, a || 20, b || 14); }, To = function (R1, r, s) { return new THREE.TorusGeometry(R1, r, 10, s || 28); };
    var body = M(st.body), head = M(st.head), acc = M(st.accent), dark = M(0x2a2f36, { metalness: 0.5 }), steel = M(0x8a929b, { metalness: 0.8, roughness: 0.35 }), eye = M(0x111111, { emissive: st.eye, emissiveIntensity: 1.6 }), wire = M(0x15171b, { roughness: 0.9, metalness: 0.1 });
    var H = 1.8, wheeled = false;

    function hand(parent, side, big) { var s = big ? 1.5 : 1, g = J('hand' + side, parent, 0, -0.04 * s, 0); P(g, Bx(0.09 * s, 0.09 * s, 0.05 * s), dark, 0, -0.05 * s, 0); for (var f = -1; f <= 1; f++) P(g, Bx(0.022 * s, 0.07 * s, 0.03 * s), dark, f * 0.03 * s, -0.115 * s, 0.005); sock['hand' + side] = g; return g; }
    function arm(parent, side, sx, y, len, thick, upperMat, foreMat, big) {
      var u = J('arm' + side, parent, sx, y, 0); P(u, Cy(thick * 1.15, thick * 1.15, thick * 1.5, 14), acc, 0, 0, 0, 0, 0, Math.PI / 2);   // shoulder joint disc
      P(u, Bx(thick * 1.6, len, thick * 1.6), upperMat, 0, -len / 2, 0); var f = J('fore' + side, u, 0, -len, 0); P(f, Sp(thick * 0.9, 12, 10), dark, 0, 0, 0); P(f, Bx(thick * 1.5, len * 0.9, thick * 1.5), foreMat, 0, -len * 0.45, 0); hand(f, side, big); return u;
    }
    function leg(parent, side, sx, y, thigh, shin, thick, boot) {
      var u = J('leg' + side, parent, sx, y, 0); P(u, Sp(thick * 1.3, 12, 10), acc, 0, 0, 0); P(u, Cy(thick, thick * 0.9, thigh, 12), dark, 0, -thigh / 2, 0);
      var s = J('shin' + side, u, 0, -thigh, 0); P(s, Cy(thick * 1.25, thick * 1.25, thick * 1.4, 14), acc, 0, 0, 0, 0, 0, Math.PI / 2); P(s, Cy(thick * 0.9, thick * 0.8, shin, 12), dark, 0, -shin / 2, 0);
      var foot = P(s, Bx(0.2, 0.1, 0.34), M(boot.toe), 0, -shin - 0.03, 0.06); P(s, Bx(0.2, 0.06, 0.34), M(boot.sole), 0, -shin - 0.1, 0.06); P(s, Bx(0.2, 0.08, 0.12), M(boot.toe), 0, -shin - 0.03, 0.2); return u;
    }
    function antenna(parent, name, x, y, tilt, len, ball) { var a = J(name, parent, x, y, 0); a.rotation.z = tilt; P(a, Cy(0.008, 0.012, len, 6), dark, 0, len / 2, 0); if (ball) P(a, Sp(0.024, 8, 6), acc, 0, len, 0); return a; }
    function neckCoil(parent, y, h) { var n = J('neck', parent, 0, y, 0); P(n, Cy(0.05, 0.05, h, 10), wire, 0, h / 2, 0); for (var i = 0; i < 4; i++) P(n, To(0.055, 0.012, 14), steel, 0, h * (i + 0.5) / 4, 0, Math.PI / 2); return n; }

    if (kind === 'scrap' || kind === 'lanky') {
      var L = kind === 'lanky' ? 1.22 : 1, legT = 0.46 * L, legS = 0.5 * L, hipY = legT + legS + 0.12, torsoH = 0.5 * L, thick = kind === 'lanky' ? 0.045 : 0.06;
      var boot = kind === 'lanky' ? { toe: 0xe8e2d0, sole: 0xd94a4a } : { toe: 0xe86a72, sole: 0xf1ece4 };
      var hip = J('hip', R, 0, hipY, 0); P(hip, kind === 'lanky' ? Sp(0.2, 18, 12) : Bx(0.36, 0.2, 0.26), kind === 'lanky' ? M(0xd8cfb8) : M(st.accent), 0, 0, 0, 0, 0, 0, kind === 'lanky' ? 1.15 : 1, 0.8, 0.9); P(hip, To(0.06, 0.016, 12), M(0xffb060, { emissive: 0xff6a3a, emissiveIntensity: 0.9 }), 0.15, 0.02, 0.16, 0, 0, 0);
      for (var w = 0; w < 5; w++) P(hip, Cy(0.008, 0.008, 0.3, 5), wire, -0.12 + w * 0.06, 0.12, 0.05, 0.3 * (w % 2 ? 1 : -1), 0, 0.2 * (w - 2));
      leg(hip, 'L', 0.12, -0.08, legT, legS, thick, boot); leg(hip, 'R', -0.12, -0.08, legT, legS, thick, boot);
      var torso = J('torso', hip, 0, 0.08, 0); P(torso, Cy(0.3 * (kind === 'lanky' ? 0.9 : 1), 0.25, torsoH, 16), body, 0, torsoH / 2 + 0.04, 0);
      if (kind === 'lanky') { P(torso, Cy(0.11, 0.11, 0.02, 20), M(0xd94a4a, { emissive: 0xd94a4a, emissiveIntensity: 0.4 }), 0, torsoH * 0.62, 0.235, Math.PI / 2); P(torso, Cy(0.3, 0.3, 0.04, 16), M(0xd94a4a), 0, torsoH * 0.98, 0); }
      else { P(torso, To(0.29, 0.03, 16), dark, 0, torsoH + 0.02, 0, Math.PI / 2); P(torso, Bx(0.12, 0.09, 0.02), M(0xf0ece4), 0.1, torsoH * 0.6, 0.255); P(torso, Bx(0.1, 0.1, 0.02), M(0xf0ece4), -0.1, torsoH * 0.35, 0.24, 0, 0, 0.3); }
      arm(torso, 'L', 0.36 * (kind === 'lanky' ? 0.95 : 1), torsoH, (kind === 'lanky' ? 0.56 : 0.44), thick * 0.85, acc, kind === 'lanky' ? M(0x7a8794) : M(0xd4504a), false);
      arm(torso, 'R', -0.36 * (kind === 'lanky' ? 0.95 : 1), torsoH, (kind === 'lanky' ? 0.56 : 0.44), thick * 0.85, acc, kind === 'lanky' ? M(0x7a8794) : M(0xd4504a), false);
      var neck = neckCoil(torso, torsoH + 0.06, 0.14), hd = J('head', neck, 0, 0.14, 0);
      if (kind === 'scrap') { P(hd, Bx(0.44, 0.36, 0.34), head, 0, 0.2, 0); P(hd, Cy(0.075, 0.075, 0.03, 20), eye, -0.1, 0.22, 0.175, Math.PI / 2); P(hd, Cy(0.075, 0.075, 0.03, 20), eye, 0.1, 0.22, 0.175, Math.PI / 2); P(hd, Cy(0.08, 0.08, 0.05, 16), M(0xc9403a), -0.25, 0.2, 0, 0, 0, Math.PI / 2); P(hd, Bx(0.1, 0.03, 0.02), dark, 0, 0.06, 0.175); antenna(hd, 'antL', -0.17, 0.38, 0.25, 0.28, true); antenna(hd, 'antR', 0.17, 0.38, -0.25, 0.3, false); antenna(hd, 'antM', 0, 0.38, 0, 0.16, false); }
      else { P(hd, Sp(0.16, 20, 14), head, 0, 0.16, 0, 0, 0, 0, 1, 0.95, 0.95); P(hd, To(0.06, 0.02, 16), M(0xe8c45c), -0.07, 0.2, 0.135); P(hd, To(0.06, 0.02, 16), M(0xe8c45c), 0.07, 0.2, 0.135); P(hd, Cy(0.045, 0.045, 0.02, 16), eye, -0.07, 0.2, 0.148, Math.PI / 2); P(hd, Cy(0.045, 0.045, 0.02, 16), eye, 0.07, 0.2, 0.148, Math.PI / 2); antenna(hd, 'antL', -0.1, 0.3, 0.3, 0.16, true); antenna(hd, 'antR', 0.1, 0.3, -0.3, 0.16, false); }
      sock.head = hd; sock.back = J('backSock', torso, 0, torsoH * 0.7, -0.28); H = hipY + torsoH + 0.55;
    } else if (kind === 'unicycle' || kind === 'analyst') {
      wheeled = true; var white = kind === 'analyst', tireR = 0.4, tireW = 0.15;
      var lean = J('lean', R, 0, tireR, 0), wheel = J('wheel', lean, 0, 0, 0);
      P(wheel, new THREE.TorusGeometry(tireR - 0.09, 0.09, 14, 36), M(0x1b1c20, { roughness: 0.9, metalness: 0.1 }), 0, 0, 0, 0, Math.PI / 2, 0, 1, 1, 1.6);
      for (var t = 0; t < 12; t++) { var ta = t / 12 * Math.PI * 2; P(wheel, Bx(0.02, 0.03, 0.14), dark, 0, Math.sin(ta) * (tireR + 0.005), Math.cos(ta) * (tireR + 0.005), -ta, 0, 0); }
      P(wheel, Cy(tireR - 0.13, tireR - 0.13, 0.12, 24), white ? M(0xc9a24a, { metalness: 0.9 }) : M(0xe08a2a), 0, 0, 0, 0, 0, Math.PI / 2); P(wheel, Cy(0.11, 0.11, 0.16, 16), dark, 0, 0, 0, 0, 0, Math.PI / 2); for (var sp = 0; sp < 6; sp++) P(wheel, Bx(0.03, 0.3, 0.14), steel, 0, 0, 0, sp / 6 * Math.PI, 0, 0);
      var fork = J('fork', lean, 0, 0, 0); P(fork, Bx(0.3, 0.06, 0.14), dark, 0, tireR * 0.98, 0); P(fork, Bx(0.02, 0.44, 0.2), dark, 0.11, 0.2, 0); P(fork, Bx(0.02, 0.44, 0.2), dark, -0.11, 0.2, 0);
      var shell = P(lean, Sp(0.3, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), body, 0, tireR * 0.86, -0.02, 0, 0, 0, 1, 0.75, 1.15); P(lean, Cy(0.22, 0.28, 0.3, 16), body, 0, tireR + 0.25, 0);
      if (!white) { P(lean, Bx(0.07, 0.4, 0.02), acc, 0.03, tireR + 0.28, 0.285, 0, 0, 0.5); P(lean, Bx(0.07, 0.3, 0.02), acc, -0.05, tireR + 0.3, 0.285, 0, 0, -0.5); }
      var torso = J('torso', lean, 0, tireR + 0.35, 0); P(torso, Sp(0.28, 20, 14), body, 0, 0.15, 0, 0, 0, 0, 1, 1.05, 0.95); P(torso, Cy(0.09, 0.09, 0.12, 14), dark, 0, -0.02, 0);
      if (white) { P(torso, Sp(0.05, 10, 8), M(0xe8a02a, { emissive: 0xe8a02a, emissiveIntensity: 0.5 }), 0.24, 0.1, 0.12); P(torso, Sp(0.05, 10, 8), M(0xe8a02a, { emissive: 0xe8a02a, emissiveIntensity: 0.5 }), -0.24, 0.1, 0.12); }
      var hd = J('head', torso, 0, 0.36, 0.02); if (white) { P(hd, Sp(0.24, 24, 16), head, 0, 0.14, 0); P(hd, Cy(0.06, 0.06, 0.05, 18), eye, 0, 0.16, 0.225, Math.PI / 2); P(hd, To(0.07, 0.016, 18), M(0xe8a02a), 0, 0.16, 0.222); P(hd, Sp(0.045, 10, 8), M(0xe8a02a), -0.2, 0.14, 0.1); P(hd, Sp(0.045, 10, 8), M(0xe8a02a), 0.2, 0.14, 0.1); }
      else { P(hd, Sp(0.25, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), head, 0, 0.1, 0, 0, 0, 0, 1, 0.9, 1); P(hd, Cy(0.075, 0.075, 0.04, 18), eye, 0.06, 0.16, 0.235, Math.PI / 2); P(hd, To(0.085, 0.014, 18), M(0xd4302a), 0.06, 0.16, 0.238); P(hd, Bx(0.32, 0.05, 0.02), acc, 0, 0.26, 0.19, -0.3); P(hd, Bx(0.05, 0.34, 0.02), acc, 0, 0.22, 0.2, -0.3); }
      arm(torso, 'L', 0.34, 0.2, white ? 0.4 : 0.36, white ? 0.045 : 0.075, white ? M(0xe8e4dc) : acc, white ? M(0xd8d2c4) : dark, !white); arm(torso, 'R', -0.34, 0.2, white ? 0.4 : 0.36, white ? 0.045 : 0.075, white ? M(0xe8e4dc) : acc, white ? M(0xd8d2c4) : dark, !white);
      sock.head = hd; sock.back = J('backSock', torso, 0, 0.3, -0.26); H = tireR + 0.35 + 0.6;
    } else {   // casino: slot-machine mech (arcade-building dealer). stationary, rocks + blinks
      var slot = M(0x6a3b1a, { metalness: 0.6, roughness: 0.4 }), gold = M(0xe8b43c, { metalness: 0.9, roughness: 0.3 }), glow = function (c) { return M(0x222222, { emissive: c, emissiveIntensity: 1.4 }); };
      var hip = J('hip', R, 0, 0.95, 0); P(hip, Bx(0.7, 0.3, 0.45), slot, 0, 0, 0); leg(hip, 'L', 0.22, -0.1, 0.42, 0.42, 0.11, { toe: 0x6a3b1a, sole: 0x2a1a0e }); leg(hip, 'R', -0.22, -0.1, 0.42, 0.42, 0.11, { toe: 0x6a3b1a, sole: 0x2a1a0e });
      var torso = J('torso', hip, 0, 0.15, 0); P(torso, Bx(0.95, 0.85, 0.55), slot, 0, 0.45, 0); P(torso, Bx(0.6, 0.36, 0.05), glow(0xff3fa4), 0, 0.62, 0.29); P(torso, Bx(0.62, 0.38, 0.03), gold, 0, 0.62, 0.275);
      var cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; var cx = cv.getContext('2d'); cx.fillStyle = '#120a1a'; cx.fillRect(0, 0, 256, 96); cx.fillStyle = '#ff3fa4'; cx.font = '700 78px Georgia,serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText('7 7 7', 128, 52); var tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; P(torso, new THREE.PlaneGeometry(0.56, 0.32), new THREE.MeshBasicMaterial({ map: tx }), 0, 0.62, 0.3);
      var bulbs = []; for (var bI = 0; bI < 12; bI++) { var b = P(torso, Sp(0.03, 8, 6), glow(bI % 2 ? 0xffdd55 : 0xff5599), -0.33 + (bI % 6) * 0.132, bI < 6 ? 0.84 : 0.4, 0.3); bulbs.push(b); } N.bulbs = bulbs;
      P(torso, Bx(0.13, 0.13, 0.13), M(0xf6f0e6), -0.5, 0.95, 0, 0.4, 0.6, 0.2); P(torso, Bx(0.13, 0.13, 0.13), M(0xf6f0e6), 0.5, 0.95, 0, 0.2, 0.4, 0.5); P(torso, Sp(0.09, 12, 8), glow(0xff2a3a), 0, 1.03, -0.1, 0, 0, 0, 1, 0.9, 0.6);
      arm(torso, 'L', 0.62, 0.8, 0.5, 0.11, gold, slot, true); arm(torso, 'R', -0.62, 0.8, 0.5, 0.11, gold, slot, true);
      var hd = J('head', torso, 0, 0.95, 0.02); P(hd, Bx(0.4, 0.3, 0.32), slot, 0, 0.15, 0); P(hd, Bx(0.28, 0.06, 0.02), glow(0xffdd55), 0, 0.17, 0.17); P(hd, Cy(0.05, 0.05, 0.03, 12), glow(0xff5599), -0.09, 0.08, 0.17, Math.PI / 2); P(hd, Cy(0.05, 0.05, 0.03, 12), glow(0xff5599), 0.09, 0.08, 0.17, Math.PI / 2);
      sock.head = hd; sock.back = J('backSock', torso, 0, 0.7, -0.3); H = 2.3;
    }
    R.userData.nodes = N; R.userData.sockets = sock;

    /* ── clips (real AnimationClips on the named joints) ── */
    var T = Math.PI * 2, clips = {}, eu = new THREE.Euler(), qq = new THREE.Quaternion();
    function clip(name, dur, spec, steps) {   // spec: { joint: fn(t01) -> [rx, ry, rz] (rotation) } ; '$pos:joint': fn -> [x,y,z] offset ; '$loop:joint:axis': continuous spin
      steps = steps || Math.max(12, Math.round(dur * 16)); var tracks = [], times = []; for (var i = 0; i <= steps; i++) times.push(dur * i / steps);
      Object.keys(spec).forEach(function (k) {
        if (k.indexOf('$pos:') === 0) { var nd = N[k.slice(5)]; if (!nd) return; var v = []; for (var i = 0; i <= steps; i++) { var o = spec[k](i / steps); v.push(nd.position.x + o[0], nd.position.y + o[1], nd.position.z + o[2]); } tracks.push(new THREE.VectorKeyframeTrack(nd.name + '.position', times, v)); return; }
        var nd2 = N[k]; if (!nd2) return; var vals = []; for (var j = 0; j <= steps; j++) { var e = spec[k](j / steps); eu.set(nd2.rotation.x + e[0], nd2.rotation.y + e[1], nd2.rotation.z + e[2]); qq.setFromEuler(eu); vals.push(qq.x, qq.y, qq.z, qq.w); }
        tracks.push(new THREE.QuaternionKeyframeTrack(nd2.name + '.quaternion', times, vals));
      });
      var c = new THREE.AnimationClip(name, dur, tracks); clips[name] = c; return c;
    }
    var s = function (t, ph) { return Math.sin(t * T + (ph || 0)); };
    if (!wheeled && kind !== 'casino') {
      var gait = function (dur, a, bob) { return { hip: t => [0, s(t) * 0.05, 0], torso: t => [0.04, s(t) * 0.12, 0], head: t => [s(t * 2) * 0.03, -s(t) * 0.1, 0], legL: t => [-s(t) * a, 0, 0], legR: t => [s(t) * a, 0, 0], shinL: t => [Math.max(0, s(t, -0.9)) * a * 1.2, 0, 0], shinR: t => [Math.max(0, -s(t, -0.9)) * a * 1.2, 0, 0], armL: t => [s(t) * a * 0.9, 0, 0.04], armR: t => [-s(t) * a * 0.9, 0, -0.04], foreL: t => [-0.25 - Math.max(0, s(t)) * 0.4, 0, 0], foreR: t => [-0.25 - Math.max(0, -s(t)) * 0.4, 0, 0], antL: t => [0, 0, s(t * 2, 0.4) * 0.12], antR: t => [0, 0, -s(t * 2) * 0.12], '$pos:hip': t => [0, Math.abs(s(t)) * bob, 0] }; };
      clip('walk', 1.0, gait(1, 0.6, 0.035)); clip('run', 0.6, gait(1, 0.95, 0.07));
      clip('idle', 3.2, { torso: t => [s(t) * 0.02, s(t) * 0.05, 0], head: t => [0, s(t, 1) * 0.25, s(t) * 0.04], armL: t => [s(t, 1) * 0.05, 0, 0.06], armR: t => [s(t, 2) * 0.05, 0, -0.06], antL: t => [0, 0, s(t, 0.5) * 0.15], antR: t => [0, 0, -s(t, 1.5) * 0.15], '$pos:hip': t => [0, s(t) * 0.006, 0] });
      clip('wave', 1.6, { armR: t => [0, 0, -2.4 - Math.max(0, s(t * 2)) * 0.2], foreR: t => [-0.2 + s(t * 3) * 0.6, 0, 0], head: t => [0, 0.2, 0], torso: t => [0, 0.1, 0] });
      clip('talk', 1.2, { head: t => [s(t * 2) * 0.06, s(t) * 0.12, 0], torso: t => [s(t * 2) * 0.02, 0, 0], armL: t => [s(t * 2, 1) * 0.25, 0, 0.15], armR: t => [s(t * 2) * 0.25, 0, -0.15], antL: t => [0, 0, s(t * 3) * 0.2] });
    } else if (wheeled) {
      var roll = function (dur, lean, arms) { return { lean: t => [lean, 0, 0], torso: t => [s(t * 2) * 0.03, s(t) * 0.06, 0], head: t => [0, s(t) * 0.12, 0], armL: t => [-0.5 + s(t * 2) * arms, 0, 0.3], armR: t => [-0.5 - s(t * 2) * arms, 0, -0.3], wheel: t => [t * T, 0, 0] }; };
      clip('walk', 1.0, roll(1, 0.1, 0.1)); clip('run', 0.6, roll(1, 0.2, 0.18));
      clip('idle', 3.2, { torso: t => [s(t) * 0.02, s(t) * 0.05, 0], head: t => [0, s(t, 1) * 0.3, s(t) * 0.05], armL: t => [-0.15 + s(t, 1) * 0.06, 0, 0.35], armR: t => [-0.15 + s(t, 2) * 0.06, 0, -0.35], lean: t => [s(t) * 0.015, 0, 0] });
      clip('wave', 1.6, { armR: t => [0, 0, -2.3], foreR: t => [-0.3 + s(t * 3) * 0.6, 0, 0], head: t => [0, 0.25, 0] }); clip('talk', 1.2, { head: t => [s(t * 2) * 0.06, s(t) * 0.14, 0], armL: t => [-0.5 + s(t * 2, 1) * 0.3, 0, 0.3], armR: t => [-0.5 + s(t * 2) * 0.3, 0, -0.3] });
    } else {
      clip('idle', 3.0, { torso: t => [s(t) * 0.02, s(t) * 0.08, 0], head: t => [0, s(t, 1) * 0.2, 0], armL: t => [s(t) * 0.12, 0, 0.18], armR: t => [-s(t) * 0.12, 0, -0.18], '$pos:hip': t => [0, s(t) * 0.01, 0] });
      clip('talk', 1.2, { head: t => [s(t * 2) * 0.06, s(t) * 0.14, 0], armL: t => [s(t * 2) * 0.4, 0, 0.2], armR: t => [-s(t * 2) * 0.4, 0, -0.2], torso: t => [0, s(t) * 0.1, 0] }); clip('wave', 1.6, { armR: t => [0, 0, -2.4], foreR: t => [-0.2 + s(t * 3) * 0.6, 0, 0] });
    }
    /* ── glow-ball layer (2026-11-30): brighter body glow, face/expression, office presence ──
     * Additive only: a soft additive shell around the head, an emissive chest core, a mouth arc
     * driven by setExpression(), eye blinking + glow pulse in updateGlow(t), and a soft light
     * pool under the bot for office scenes. No joints, clips, sockets or fits change. */
    var eyeMeshes = []; R.traverse(function (o) { if (o.isMesh && o.material === eye) eyeMeshes.push(o); });
    var FACE = { scrap: { shell: [0.34, 0.2, 1, 0.85, 0.8], mouth: [0, 0.1, 0.178], core: [0, 0.32, 0.27] }, lanky: { shell: [0.2, 0.16, 1, 1, 1], mouth: [0, 0.1, 0.152], core: [0, 0.35, 0.24] }, unicycle: { shell: [0.3, 0.1, 1, 0.95, 1], mouth: [0, 0.05, 0.225], core: [0, 0.15, 0.26] }, analyst: { shell: [0.29, 0.14, 1, 1, 1], mouth: [0, 0.045, 0.215], core: [0, 0.15, 0.26] }, casino: { shell: [0.31, 0.15, 1, 0.85, 0.85], mouth: null, core: [0, 0.18, 0.29] } };
    var fc = FACE[kind] || FACE.scrap, glowShell = null, glowCore = null, mouth = null, officePool = null;
    if (N.head && fc.shell) { glowShell = P(N.head, Sp(fc.shell[0], 20, 14), new THREE.MeshBasicMaterial({ color: st.eye, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false }), 0, fc.shell[1], 0, 0, 0, 0, fc.shell[2], fc.shell[3], fc.shell[4]); glowShell.name = 'glow-shell'; }
    if (N.torso && fc.core) { glowCore = P(N.torso, Sp(0.055, 14, 10), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: st.eye, emissiveIntensity: 1.8, roughness: 0.4 }), fc.core[0], fc.core[1], fc.core[2]); glowCore.name = 'glow-core'; P(N.torso, To(0.075, 0.012, 16), M(st.accent, { emissive: st.accent, emissiveIntensity: 0.5 }), fc.core[0], fc.core[1], fc.core[2] - 0.01); }
    if (N.head && fc.mouth) { mouth = P(N.head, new THREE.TorusGeometry(0.045, 0.009, 8, 16, Math.PI), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: st.eye, emissiveIntensity: 1.2 }), fc.mouth[0], fc.mouth[1], fc.mouth[2], 0, 0, Math.PI); mouth.name = 'glow-mouth'; }
    officePool = P(R, new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: st.accent, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.012, 0, -Math.PI / 2); officePool.name = 'office-glow-pool';
    var EXPR = { neutral: { eyeY: 1, mouth: 0.8, flip: false }, happy: { eyeY: 0.7, mouth: 1.25, flip: false }, curious: { eyeY: 1.18, mouth: 0.5, flip: true }, focused: { eyeY: 0.55, mouth: 0.7, flip: false }, sleepy: { eyeY: 0.25, mouth: 0.6, flip: false } };
    var exprName = 'neutral';
    function setExpression(name) { var e = EXPR[name]; if (!e) return false; exprName = name; if (mouth) { mouth.scale.set(e.mouth, e.mouth, 1); mouth.rotation.z = e.flip ? 0 : Math.PI; } return true; }
    setExpression('neutral');
    function updateGlow(t) {
      t = t || 0; var e = EXPR[exprName];
      var cyc = t % 3.7, blinkF = cyc < 0.14 ? 0.12 + 0.88 * Math.abs(cyc - 0.07) / 0.07 : 1;
      eyeMeshes.forEach(function (m) { m.scale.z = e.eyeY * blinkF; }); // eye discs are rotX(PI/2): local Z is world height
      if (glowShell) glowShell.material.opacity = 0.09 + 0.035 * (0.5 + 0.5 * Math.sin(t * 2.1));
      if (glowCore) glowCore.material.emissiveIntensity = 1.6 + 0.5 * Math.sin(t * 2.6);
      if (officePool) officePool.material.opacity = 0.14 + 0.04 * (0.5 + 0.5 * Math.sin(t * 1.7 + 1));
    }
    return { root: R, nodes: N, sockets: sock, clips: clips, height: H, kind: kind, wheeled: wheeled, eyeMeshes: eyeMeshes, glowShell: glowShell, glowCore: glowCore, mouth: mouth, officePool: officePool, setExpression: setExpression, updateGlow: updateGlow, expression: function () { return exprName; }, EXPRESSIONS: Object.keys(EXPR), blink: function (t) { if (N.bulbs) N.bulbs.forEach(function (b, i) { b.material.emissiveIntensity = 0.3 + 1.4 * (0.5 + 0.5 * Math.sin(t * 5 + i)); }); } };
  }
  var DEF = {
    scrap: { body: 0xd9772a, head: 0x4a5566, eye: 0xffc933, accent: 0xd4504a }, lanky: { body: 0xd8cfb8, head: 0xe0d6bd, eye: 0xffd35a, accent: 0x7a8794 },
    unicycle: { body: 0xf08a1c, head: 0xf08a1c, eye: 0x33d6ff, accent: 0xd4302a }, analyst: { body: 0xece8de, head: 0xf1eee6, eye: 0xff3a30, accent: 0xc9a24a }, casino: { body: 0x6a3b1a, head: 0x6a3b1a, eye: 0xff3fa4, accent: 0xe8b43c }
  };
  /* ── setBody: Forge operative → glow-bot visuals (fix/world-gaps 2026-11-11) ──
   * setBody(THREE, agentId, operative) — operative = { slots:{body,headwear,outfit,aura,handheld,hair,eyes,background,accent}, buildHash, archetype } (backend/forge/forge-core.js).
   * Slot map (finalize plan §7): body → base kind/mesh, outfit → torso colour + overlay, aura → deterministic particle shell + point light, eyes → eye emissive, accent → accent colour, handheld → mesh in the right-hand socket, headwear → mesh on the head socket, hair → hair-cap colour, background → returned as `backdrop` data plus an unattached `backdropMesh` preview group (the caller positions it; this file owns no scene).
   * Unknown/missing slot values fall back to the kind default and never throw; an operative with no slots renders the plain procedural glow bot with forged:false. */
  var BODY_KIND = { humanoid: 'scrap', android: 'analyst', cyborg: 'unicycle', 'sylvan-form': 'lanky' };
  // Founder endgame override: VAULT (stable id high-roller) uses the Casino rig. There is
  // no casino Forge body slot, so the archetype carries the rig without inventing a slot.
  var ARCHETYPE_KIND = { 'high-roller': 'casino' };
  var AURA_COLOUR = { neon: 0x33d6ff, flames: 0xff6a3a, 'sprouting-vines': 0x39d353, 'cosmic-nebula': 0x9b59ff };
  var EYE_COLOUR = { glowing: 0xffe066, scanner: 0x33d6ff, 'third-eye': 0x9b59ff };
  var OUTFIT_BODY = { hoodie: 0x2a2f36, 'plate-armor': 0x8a929b, 'leaf-woven-mantle': 0x3f7a4a, 'tech-kimono': 0x4a3a6a };
  var ACCENT_COLOUR = { azure: 0x33aaff, magenta: 0xff3fa4, green: 0x39d353, gold: 0xe8b43c };
  var HAIR_COLOUR = { natural: 0x2a2018, silver: 0xd8d8d8, green: 0x39d353, violet: 0x9b59ff };
  var HEAD_FIT = { scrap: { top: 0.38, r: 0.24, faceZ: 0.2 }, lanky: { top: 0.32, r: 0.18, faceZ: 0.17 }, unicycle: { top: 0.35, r: 0.22, faceZ: 0.26 }, analyst: { top: 0.38, r: 0.25, faceZ: 0.25 }, casino: { top: 0.3, r: 0.22, faceZ: 0.19 } };
  function hashSeed(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  // Round 3 premium aura: two glow layers (dense core + wide halo), denser shaped
  // fields with distinct silhouettes per aura, and per-particle motion data so
  // updateAura(t) moves the field itself (flames rise, vines climb, nebula swirls,
  // neon rings breathe) instead of only rotating the group.
  function makeAuraShell(THREE, aura, seedKey, height, kind) {
    var baseHex = AURA_COLOUR[aura];
    if (baseHex == null || !THREE.BufferGeometry || !THREE.Points || !THREE.PointsMaterial) return null;
    height = height || 1.8;
    var rand = mulberry32(hashSeed(seedKey + '|' + aura));
    var base = new THREE.Color(baseHex);
    var secondary = new THREE.Color(aura === 'flames' ? 0xffd23f : aura === 'cosmic-nebula' ? 0x4fc3ff : aura === 'sprouting-vines' ? 0xd8ff7a : 0x9ffcff);
    var tertiary = new THREE.Color(aura === 'flames' ? 0xfff3b0 : aura === 'cosmic-nebula' ? 0xff8ae2 : aura === 'sprouting-vines' ? 0x8affc1 : 0xffffff);
    var radius = kind === 'casino' ? 0.82 : (kind === 'analyst' || kind === 'unicycle' ? 0.66 : 0.58);
    var centerY = height * 0.52;
    function shapePoint(i, layer) {
      var u = rand(), v = rand(), w = rand(), x = 0, y = centerY, z = 0, mix = rand() * 0.6;
      var spread = layer === 1 ? 1.35 : 1.0; // halo layer sits wider
      if (aura === 'neon') {
        if (i % 7 === 6) { // vertical spark streaks stitching the rings
          var sa = u * Math.PI * 2;
          x = Math.cos(sa) * radius * spread; z = Math.sin(sa) * radius * spread; y = height * (0.2 + 0.64 * v); mix = 0.75;
        } else {
          var ring = i % 3, ang = u * Math.PI * 2, rad = radius * spread * (0.94 + 0.1 * w) * (ring === 1 ? 1.08 : 0.96);
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad; y = centerY + (ring - 1) * height * 0.19 + (v - 0.5) * 0.045;
        }
      } else if (aura === 'flames') {
        if (i % 9 === 8) { // ember crown above the column
          var ea = v * Math.PI * 2, er = radius * spread * (0.5 + 0.5 * w);
          x = Math.cos(ea) * er; z = Math.sin(ea) * er; y = height * (0.9 + 0.14 * u); mix = 0.9;
        } else {
          var fa = v * Math.PI * 2, fr = radius * spread * (0.2 + 0.8 * Math.pow(1 - u, 1.4)) * (0.65 + 0.55 * w);
          x = Math.cos(fa) * fr; z = Math.sin(fa) * fr; y = height * (0.05 + 0.88 * u); mix = u;
        }
      } else if (aura === 'sprouting-vines') {
        if (i % 8 === 7) { // leaf clusters at helix nodes
          var node = i % 6, nu = node / 6, na = nu * Math.PI * 6 + (node % 2) * Math.PI;
          var nr = radius * spread * 0.85;
          x = Math.cos(na) * nr + (w - 0.5) * 0.14; z = Math.sin(na) * nr + (v - 0.5) * 0.14; y = height * (0.14 + 0.72 * nu) + (u - 0.5) * 0.1; mix = 0.8;
        } else {
          var va = u * Math.PI * 6 + (i % 2) * Math.PI, vr = radius * spread * (0.74 + 0.16 * Math.sin(u * Math.PI * 4));
          x = Math.cos(va) * vr; z = Math.sin(va) * vr; y = height * (0.06 + 0.88 * u);
        }
      } else { // cosmic-nebula: sphere shell + equatorial disc + far stars
        if (i % 5 === 4) {
          var da = u * Math.PI * 2, dr = radius * spread * (0.9 + 0.55 * w);
          x = Math.cos(da) * dr; z = Math.sin(da) * dr; y = centerY + (v - 0.5) * 0.07; mix = 0.55;
        } else if (i % 11 === 10) {
          var ta = u * Math.PI * 2, tp = Math.acos(2 * v - 1), tr = radius * spread * (1.5 + 0.5 * w);
          x = Math.sin(tp) * Math.cos(ta) * tr; z = Math.sin(tp) * Math.sin(ta) * tr; y = centerY + Math.cos(tp) * height * 0.5; mix = 0.9;
        } else {
          var th = u * Math.PI * 2, ph = Math.acos(2 * v - 1), rr = radius * spread * (0.72 + 0.4 * w);
          x = Math.sin(ph) * Math.cos(th) * rr; z = Math.sin(ph) * Math.sin(th) * rr; y = centerY + Math.cos(ph) * height * 0.36;
        }
      }
      return { x: x, y: y, z: z, mix: mix };
    }
    function makeLayer(count, layer, size, opacity) {
      var pos = new Float32Array(count * 3), col = new Float32Array(count * 3), phase = new Float32Array(count);
      for (var i = 0; i < count; i++) {
        var p = shapePoint(i, layer);
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
        phase[i] = rand();
        var c = p.mix > 0.72 ? secondary.clone().lerp(tertiary, (p.mix - 0.72) / 0.28) : base.clone().lerp(secondary, p.mix / 0.72 * 0.85);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeBoundingSphere();
      var mat = new THREE.PointsMaterial({ size: size, vertexColors: true, transparent: true, opacity: opacity, depthWrite: false, blending: THREE.AdditiveBlending });
      var points = new THREE.Points(geo, mat);
      points.name = (layer === 1 ? 'aura-halo-' : 'aura-shell-') + aura; points.frustumCulled = false;
      points.userData = { basePos: pos.slice(), phase: phase, layer: layer };
      return points;
    }
    var coreCount = aura === 'cosmic-nebula' ? 430 : aura === 'flames' ? 350 : 330;
    var haloCount = aura === 'cosmic-nebula' ? 210 : 150;
    var core = makeLayer(coreCount, 0, aura === 'cosmic-nebula' ? 0.06 : 0.055, 0.95);
    var halo = makeLayer(haloCount, 1, 0.15, 0.32);
    var group = new THREE.Group(); group.name = 'aura-shell'; group.add(core); group.add(halo);
    group.userData = {
      aura: aura, particleCount: coreCount + haloCount, coreCount: coreCount, haloCount: haloCount,
      speed: aura === 'flames' ? 1.7 : aura === 'cosmic-nebula' ? 0.45 : 0.8,
      height: height, layers: [core, halo],
      animate: function (t) {
        t = t || 0;
        [core, halo].forEach(function (pts) {
          var attr = pts.geometry.attributes.position, arr = attr.array, bp = pts.userData.basePos, ph = pts.userData.phase;
          var n = ph.length;
          for (var i = 0; i < n; i++) {
            var bx = bp[i * 3], by = bp[i * 3 + 1], bz = bp[i * 3 + 2], p = ph[i];
            if (aura === 'flames') {
              var span = height * 0.95, rise = (by + t * (0.22 + 0.3 * p)) % span;
              var sw = t * (0.8 + p) + p * 6.28;
              arr[i * 3] = bx + Math.sin(sw) * 0.03; arr[i * 3 + 1] = rise; arr[i * 3 + 2] = bz + Math.cos(sw) * 0.03;
            } else if (aura === 'sprouting-vines') {
              var climb = Math.sin(t * 0.9 + p * 6.28) * 0.05;
              arr[i * 3] = bx; arr[i * 3 + 1] = by + climb; arr[i * 3 + 2] = bz;
            } else if (aura === 'cosmic-nebula') {
              var pulse = 1 + Math.sin(t * 1.3 + p * 6.28) * 0.06;
              arr[i * 3] = bx * pulse; arr[i * 3 + 1] = by + Math.sin(t * 0.7 + p * 6.28) * 0.02; arr[i * 3 + 2] = bz * pulse;
            } else { // neon rings breathe radially
              var breathe = 1 + Math.sin(t * 2.0 + p * 6.28) * 0.045;
              arr[i * 3] = bx * breathe; arr[i * 3 + 1] = by; arr[i * 3 + 2] = bz * breathe;
            }
          }
          attr.needsUpdate = true;
        });
      }
    };
    return group;
  }
  function makeBackdrop(THREE, key, opts) {
    if (!key || !THREE.Group || !THREE.Mesh || !THREE.PlaneGeometry) return null;
    opts = opts || {};
    var W = opts.width || 4.2, H = opts.height || 3.2;
    var g = new THREE.Group(); g.name = 'backdrop-' + key; g.userData = { backdrop: key };
    function basic(c, o) { return new THREE.MeshBasicMaterial(Object.assign({ color: c }, o || {})); }
    function plane(c, x, y, z, w, h, o) { var m = new THREE.Mesh(new THREE.PlaneGeometry(w || W, h || H), basic(c, o)); m.position.set(x || 0, y == null ? H / 2 : y, z || 0); g.add(m); return m; }
    function box(c, x, y, z, w, h, d, o) { var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d || 0.04), basic(c, o)); m.position.set(x, y, z); g.add(m); return m; }
    if (key === 'neon-city') {
      plane(0x0b1026, 0, H / 2, 0);
      [-1.7, -1.15, -0.55, 0.1, 0.75, 1.35, 1.85].forEach(function (x, i) { var h = 1.1 + (i % 3) * 0.45; box(i % 2 ? 0x172554 : 0x111827, x, h / 2, 0.03, 0.42, h, 0.04); for (var j = 0; j < 5; j++) box(j % 2 ? 0x39ff88 : 0xff4fd8, x + (j % 2 ? 0.08 : -0.08), 0.35 + j * 0.22, 0.06, 0.05, 0.05, 0.02); });
    } else if (key === 'crystal-cavern') {
      plane(0x071a22, 0, H / 2, 0);
      [-1.6, -0.9, -0.25, 0.45, 1.15, 1.75].forEach(function (x, i) { var cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.0 + (i % 3) * 0.35, 5), basic(i % 2 ? 0x7dd3fc : 0xb46bff, { transparent: true, opacity: 0.88 })); cone.position.set(x, 0.55 + (i % 2) * 0.12, 0.05); cone.rotation.z = (i % 2 ? -0.12 : 0.1); g.add(cone); });
    } else if (key === 'matrix-rain') {
      plane(0x021007, 0, H / 2, 0);
      for (var i = 0; i < 34; i++) { var x = -W / 2 + (i / 33) * W; box(0x39ff88, x, 0.45 + (i % 7) * 0.32, 0.04, 0.035, 0.5 + (i % 5) * 0.22, 0.02, { transparent: true, opacity: 0.55 + (i % 3) * 0.15 }); }
    } else { // void (and unknown-key fallback)
      plane(0x050914, 0, H / 2, 0);
      for (var s = 0; s < 70; s++) box(s % 5 ? 0xdbeafe : 0xb46bff, -W / 2 + ((s * 37) % 100) / 100 * W, 0.25 + ((s * 53) % 100) / 100 * (H - 0.4), 0.03, 0.025, 0.025, 0.01);
    }
    return g;
  }
  function makeHandheld(THREE, key, style, auraC) {
    style = style || {};
    var accent = style.accent == null ? 0xd4af37 : style.accent;
    var g = new THREE.Group(); g.name = 'handheld-' + key;
    function mat(c, o) { return new THREE.MeshLambertMaterial(Object.assign({ color: c, emissive: c, emissiveIntensity: 0.22 }, o || {})); }
    function add(m, x, y, z, rx, ry, rz) { m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0); g.add(m); return m; }
    if (key === 'cyber-katana') {
      add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.62, 0.07), mat(0x9ffcff, { emissiveIntensity: 0.55 })), 0, 0.38, 0);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.018, 12), mat(accent)), 0, 0.06, 0);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.15, 8), mat(0x1f2937)), 0, -0.03, 0);
    } else if (key === 'mage-staff') {
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.82, 8), mat(0x8b5a2b)), 0, 0.22, 0);
      add(new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.01, 8, 18), mat(accent)), 0, 0.58, 0, Math.PI / 2, 0, 0);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), mat(auraC == null ? 0xb46bff : auraC, { emissiveIntensity: 0.75 })), 0, 0.7, 0);
    } else if (key === 'wooden-scythe') {
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.82, 8), mat(0x8b5a2b)), 0, 0.2, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.045, 0.02), mat(0xd7dde8, { emissiveIntensity: 0.35 })), 0.16, 0.58, 0, 0, 0, 0.45);
      add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 8), mat(0xd7dde8)), 0.32, 0.5, 0, 0, 0, -1.2);
    } else if (key === 'coffee-cup') {
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.11, 12), mat(0xf5f0e6, { emissiveIntensity: 0.08 })), 0, 0.07, 0);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 12), mat(0x8b5a2b)), 0, 0.06, 0);
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.015, 12), mat(accent)), 0, 0.13, 0);
      add(new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 8, 16), mat(0xf5f0e6)), 0.055, 0.07, 0);
    }
    return g;
  }
  function makeHeadwear(THREE, key, fit, style) {
    fit = fit || HEAD_FIT.scrap; style = style || {};
    var accent = style.accent == null ? 0xd4af37 : style.accent;
    var g = new THREE.Group(); g.name = 'headwear-' + key;
    function mat(c, o) { return new THREE.MeshLambertMaterial(Object.assign({ color: c, emissive: c, emissiveIntensity: 0.25 }, o || {})); }
    function add(m, x, y, z, rx, ry, rz) { m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0); g.add(m); return m; }
    if (key === 'neural-crown') {
      // Seated crown (round 3): a gripping band low on the skull + spikes, so it
      // reads as worn headwear instead of a floating halo ring.
      var bandY = fit.top - 0.045;
      add(new THREE.Mesh(new THREE.CylinderGeometry(fit.r * 1.0, fit.r * 1.06, 0.075, 24, 1, true), mat(accent, { emissiveIntensity: 0.5, side: THREE.DoubleSide })), 0, bandY, 0);
      add(new THREE.Mesh(new THREE.TorusGeometry(fit.r * 1.0, 0.014, 8, 28), mat(accent, { emissiveIntensity: 0.65 })), 0, bandY + 0.04, 0, Math.PI / 2, 0, 0);
      add(new THREE.Mesh(new THREE.TorusGeometry(fit.r * 1.05, 0.012, 8, 28), mat(accent, { emissiveIntensity: 0.4 })), 0, bandY - 0.04, 0, Math.PI / 2, 0, 0);
      for (var i = 0; i < 7; i++) {
        var a = i / 7 * Math.PI * 2, cx = Math.cos(a) * fit.r, cz = Math.sin(a) * fit.r;
        add(new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.1, 6), mat(accent, { emissiveIntensity: 0.55 })), cx, bandY + 0.085, cz, Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.18);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), mat(i % 2 ? 0x9ffcff : 0xb46bff, { emissiveIntensity: 0.85 })), cx * 1.01, bandY, cz * 1.01);
      }
      add(new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), mat(0xff8ae2, { emissiveIntensity: 0.9 })), 0, bandY + 0.01, fit.r * 1.06);
    } else if (key === 'mage-hood') {
      add(new THREE.Mesh(new THREE.ConeGeometry(fit.r + 0.12, 0.42, 14, 1, true, 0.65, Math.PI * 2 - 1.3), mat(0x3b2d6b, { side: THREE.DoubleSide })), 0, fit.top - 0.06, 0);
      add(new THREE.Mesh(new THREE.TorusGeometry(fit.r + 0.05, 0.018, 8, 24), mat(accent)), 0, fit.top - 0.24, 0, Math.PI / 2, 0, 0);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), mat(accent, { emissiveIntensity: 0.7 })), 0, fit.top - 0.22, fit.r + 0.07);
    } else if (key === 'antlers') {
      [-1, 1].forEach(function (s) {
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.46, 8), mat(0xc9a06a)), s * fit.r * 0.55, fit.top + 0.2, 0, 0, 0, s * -0.35);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.26, 8), mat(0xc9a06a)), s * fit.r * 0.78, fit.top + 0.31, 0.02, 0, 0, s * -0.85);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 0.2, 8), mat(0xc9a06a)), s * fit.r * 0.44, fit.top + 0.33, -0.02, 0.25, 0, s * 0.25);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.15, 8), mat(0xc9a06a)), s * fit.r * 0.66, fit.top + 0.42, 0.03, -0.2, 0, s * -0.5);
        // leaf clusters at the tips (sylvan fullness)
        [[0.8, 0.44, 0.02], [0.5, 0.45, -0.03], [0.68, 0.52, 0.04]].forEach(function (lp) {
          add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(0x39d353, { emissiveIntensity: 0.35 })), s * fit.r * lp[0], fit.top + lp[1], lp[2]);
        });
      });
      add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat(0x2f9e44, { emissiveIntensity: 0.3 })), 0, fit.top + 0.06, -0.02);
    } else if (key === 'oni-mask') {
      // Sculpted mask (round 3): contoured dome shell, brow ridge, curved horns,
      // nose ridge, cheek guards, fang grille — no flat slab.
      var mg = new THREE.Group(); mg.position.set(0, fit.top - 0.16, fit.faceZ); g.add(mg);
      function madd(m, x, y, z, rx, ry, rz) { m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0); mg.add(m); return m; }
      var shell = madd(new THREE.Mesh(new THREE.SphereGeometry(fit.r * 1.12, 22, 16), mat(0xb91c1c, { emissiveIntensity: 0.32 })), 0, 0, -fit.r * 0.42);
      shell.scale.set(0.92, 1.12, 0.62);
      var brow = madd(new THREE.Mesh(new THREE.TorusGeometry(fit.r * 0.78, 0.026, 8, 20, Math.PI * 0.9), mat(0x7f1d1d, { emissiveIntensity: 0.3 })), 0, 0.1, fit.r * 0.28, 0.35, 0, Math.PI * 0.05);
      brow.scale.set(1, 0.55, 1);
      madd(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.13, 0.05), mat(0x991b1b, { emissiveIntensity: 0.3 })), 0, -0.02, fit.r * 0.34, 0.15, 0, 0); // nose ridge
      [-1, 1].forEach(function (s) {
        madd(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.15, 8), mat(0xf5f0e6)), s * fit.r * 0.52, 0.24, -0.01, 0, 0, s * -0.3);
        madd(new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.11, 8), mat(0xf5f0e6)), s * fit.r * 0.66, 0.32, -0.02, 0, 0, s * -0.75);
        madd(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.02, 0.016), mat(0xffd23f, { emissiveIntensity: 1.0 })), s * fit.r * 0.3, 0.045, fit.r * 0.36, 0, s * 0.3, s * -0.18); // eye slits
        madd(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.03), mat(0x991b1b, { emissiveIntensity: 0.28 })), s * fit.r * 0.62, -0.06, fit.r * 0.1, 0, s * 0.5, s * 0.12); // cheek guards
        madd(new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.07, 6), mat(0xf5f0e6)), s * 0.045, -0.15, fit.r * 0.3, Math.PI, 0, 0); // fangs
      });
      madd(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.075, 0.035), mat(0x450a0a, { emissiveIntensity: 0.15 })), 0, -0.11, fit.r * 0.3); // mouth plate
      [-0.055, -0.02, 0.02, 0.055].forEach(function (x) { madd(new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.055, 0.014), mat(0xd7dde8)), x, -0.11, fit.r * 0.325); }); // grille bars
      madd(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), mat(0x7f1d1d)), 0, -0.22, fit.r * 0.12, Math.PI, 0, 0); // chin point
      madd(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.016, 14), mat(accent, { emissiveIntensity: 0.6 })), 0, 0.17, fit.r * 0.3, Math.PI / 2.3, 0, 0); // forehead crest (third-eye seat)
    }
    return g;
  }
  function normBoneName(n) { return String(n || '').toLowerCase().replace(/^mixamorig\d*[:_]?/, '').replace(/[^a-z0-9]/g, ''); }
  function findNamed(root, names) { var found = null; root.traverse(function (o) { if (!found && names.indexOf(normBoneName(o.name)) >= 0) found = o; }); return found; }
  function basisQuat(THREE, Y, Zhint) {
    Y = Y.clone().normalize();
    var Z = Zhint.clone().addScaledVector(Y, -Zhint.dot(Y));
    if (Z.lengthSq() < 1e-8) Z = new THREE.Vector3(0, 0, 1).cross(Y);
    Z.normalize();
    var X = new THREE.Vector3().crossVectors(Y, Z).normalize();
    Z.crossVectors(X, Y).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  }
  function mountOn(THREE, parent, posW, quatW) {
    var m = new THREE.Object3D();
    var wm = new THREE.Matrix4().compose(posW, quatW, new THREE.Vector3(1, 1, 1));
    var lm = new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(wm);
    lm.decompose(m.position, m.quaternion, m.scale);
    parent.add(m); m.updateMatrixWorld(true);
    return m;
  }
  function attachCharacterAccessories(THREE, root, slots, opts) {
    if (!THREE || !root || !slots) return null;
    opts = opts || {};
    root.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(root);
    var H = box.max.y - box.min.y;
    if (!isFinite(H) || H <= 0) H = 1.8;
    var head = findNamed(root, ['head']);
    var hand = findNamed(root, ['righthand', 'handr', 'rhand', 'handright']);
    var up = new THREE.Vector3(0, 1, 0);
    var fwd = new THREE.Vector3();
    var lf = findNamed(root, ['leftfoot', 'footl']), lt = findNamed(root, ['lefttoebase', 'balll', 'toel', 'lefttoe']), rf = findNamed(root, ['rightfoot', 'footr']), rt = findNamed(root, ['righttoebase', 'ballr', 'toer', 'righttoe']);
    function wp(o) { return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); }
    if (lf && lt) fwd.add(wp(lt).sub(wp(lf)));
    if (rf && rt) fwd.add(wp(rt).sub(wp(rf)));
    if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    fwd.y = 0; if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1); fwd.normalize();
    var style = { accent: ACCENT_COLOUR[slots.accent] == null ? 0xd4af37 : ACCENT_COLOUR[slots.accent] };
    var out = { headBone: head || null, handBone: hand || null, height: H, forward: fwd };
    if (head && slots.headwear) {
      var hp = wp(head);
      var fit = { top: 0, r: H * 0.075, faceZ: H * 0.058 };
      var mountPos = hp.clone(); mountPos.y = box.max.y - H * 0.045;
      var mount = mountOn(THREE, head, mountPos, basisQuat(THREE, up, fwd));
      var hw = makeHeadwear(THREE, slots.headwear, fit, style);
      mount.add(hw); mount.updateMatrixWorld(true);
      out.headFit = fit; out.headwearMount = mount; out.headwearMesh = hw;
    }
    if (hand && slots.handheld) {
      var hp2 = wp(hand);
      var fore = hand.parent && hand.parent.isBone ? hand.parent : findNamed(root, ['rightforearm', 'lowerarmr', 'forearmr']);
      var A = fore ? hp2.clone().sub(wp(fore)) : fwd.clone();
      if (A.lengthSq() < 1e-10) A.copy(fwd); A.normalize();
      var Y = slots.handheld === 'cyber-katana' ? fwd.clone().addScaledVector(A, -fwd.dot(A)) : up.clone().addScaledVector(A, -up.dot(A));
      if (Y.lengthSq() < 1e-8) Y.copy(fwd);
      var q = basisQuat(THREE, Y, slots.handheld === 'cyber-katana' ? up : fwd);
      var zAx = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      var grip = hp2.clone().addScaledVector(A, H * 0.045).addScaledVector(zAx, -H * 0.01);
      var mount2 = mountOn(THREE, hand, grip, q);
      var hm = makeHandheld(THREE, slots.handheld, style, AURA_COLOUR[slots.aura]);
      mount2.add(hm); mount2.updateMatrixWorld(true);
      out.handheldMount = mount2; out.handheldMesh = hm;
    }
    if (head && slots.eyes === 'third-eye') {
      var eyePos = wp(head).addScaledVector(fwd, H * 0.062);
      eyePos.y = box.max.y - H * (slots.headwear === 'oni-mask' ? 0.055 : 0.075);
      var eyeMount = mountOn(THREE, head, eyePos, basisQuat(THREE, up, fwd));
      var teG = new THREE.Group(); teG.name = 'third-eye';
      var te = new THREE.Mesh(new THREE.SphereGeometry(H * 0.028, 12, 10), new THREE.MeshStandardMaterial({ color: 0x1a0533, emissive: 0x9b59ff, emissiveIntensity: 2.2 }));
      te.scale.set(0.85, 1.1, 0.6); teG.add(te);
      var teRing = new THREE.Mesh(new THREE.TorusGeometry(H * 0.035, H * 0.006, 8, 20), new THREE.MeshStandardMaterial({ color: 0xe8b43c, emissive: 0xe8b43c, emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 }));
      teG.add(teRing); teG.rotation.x = -0.12;
      eyeMount.add(teG); eyeMount.updateMatrixWorld(true);
      out.thirdEyeMount = eyeMount; out.thirdEyeMesh = teG;
    }
    var accBase = {
      headwear: storeAccessoryBase(out.headwearMesh),
      handheld: storeAccessoryBase(out.handheldMesh),
      thirdEye: storeAccessoryBase(out.thirdEyeMesh)
    };
    out.updateAccessories = function (t, motion) {
      var m = accessoryMotion(t, motion);
      if (out.headwearMesh && accBase.headwear) {
        out.headwearMesh.rotation.z = accBase.headwear.rz + m.headLag;
        out.headwearMesh.rotation.x = accBase.headwear.rx + m.headBob * 2.2;
        out.headwearMesh.position.y = accBase.headwear.y + m.headBob;
        pulseAccessoryGlow(out.headwearMesh, t, 0.4);
      }
      if (out.handheldMesh && accBase.handheld) {
        out.handheldMesh.rotation.z = accBase.handheld.rz + m.handSway;
        out.handheldMesh.rotation.x = accBase.handheld.rx + m.handLift * 4;
        out.handheldMesh.position.y = accBase.handheld.y + m.handLift;
        pulseAccessoryGlow(out.handheldMesh, t, 1.1);
      }
      if (out.thirdEyeMesh && accBase.thirdEye) {
        out.thirdEyeMesh.scale.set(accBase.thirdEye.sx * m.eyePulse, accBase.thirdEye.sy * m.eyePulse, accBase.thirdEye.sz);
        pulseAccessoryGlow(out.thirdEyeMesh, t, 2.0);
      }
      return m;
    };
    root.updateMatrixWorld(true);
    return out;
  }
  // Accessories motion-follow polish (2026-11-30): accessories are socket/bone-parented, so they
  // already follow the body; this adds bounded secondary motion (lag, sway, glow pulse) so crowns,
  // mantles, handhelds and third-eyes read alive during idle/work/walk instead of rigidly glued.
  // Pure + bounded: motion = { speed (m/s), headTurn (-1..1), armSwing (-1..1), phase }.
  function accessoryMotion(t, motion) {
    t = t || 0; motion = motion || {};
    var speed = Math.max(0, Math.min(3, motion.speed || 0));
    var headTurn = Math.max(-1, Math.min(1, motion.headTurn || 0));
    var armSwing = Math.max(-1, Math.min(1, motion.armSwing || 0));
    var ph = motion.phase || 0;
    var gait = Math.min(1, speed / 1.6);
    return {
      headLag: -headTurn * 0.045 + Math.sin(t * 2.1 + ph) * 0.012 * (0.4 + gait),
      headBob: Math.sin(t * (2.4 + gait * 3.2) + ph) * (0.004 + gait * 0.008),
      handSway: armSwing * 0.05 + Math.sin(t * 2.7 + ph + 1.2) * 0.018,
      handLift: Math.sin(t * (2.2 + gait * 2.4) + ph + 0.6) * (0.003 + gait * 0.006),
      mantleSway: Math.sin(t * 1.9 + ph + 0.4) * (0.02 + gait * 0.03),
      eyePulse: 1 + Math.sin(t * 3.4 + ph) * 0.16
    };
  }
  function pulseAccessoryGlow(obj, t, phase) {
    if (!obj || !obj.traverse) return;
    obj.traverse(function (o) {
      if (!o.isMesh || !o.material || o.material.emissiveIntensity == null) return;
      if (o.userData._accGlowBase == null) o.userData._accGlowBase = o.material.emissiveIntensity;
      var base = o.userData._accGlowBase;
      if (base > 0) o.material.emissiveIntensity = base * (1 + Math.sin(t * 3.1 + (phase || 0)) * 0.12);
    });
  }
  function storeAccessoryBase(obj) {
    if (!obj) return null;
    return { x: obj.position.x, y: obj.position.y, z: obj.position.z, rx: obj.rotation.x, ry: obj.rotation.y, rz: obj.rotation.z, sx: obj.scale.x, sy: obj.scale.y, sz: obj.scale.z };
  }
  function setBody(THREE, agentId, operative) {
    var slots = (operative && operative.slots) || null;
    if (!slots) { var plain = build(THREE, 'scrap'); plain.forged = false; plain.agentId = agentId || null; plain.operative = operative || null; return plain; }
    var kind = ARCHETYPE_KIND[operative.archetype] || BODY_KIND[slots.body] || 'scrap';
    var def = DEF[kind] || DEF.scrap;
    var style = {
      body: OUTFIT_BODY[slots.outfit] != null ? OUTFIT_BODY[slots.outfit] : def.body,
      head: def.head,
      eye: EYE_COLOUR[slots.eyes] != null ? EYE_COLOUR[slots.eyes] : def.eye,
      accent: ACCENT_COLOUR[slots.accent] != null ? ACCENT_COLOUR[slots.accent] : def.accent
    };
    var out = build(THREE, kind, style);
    out.forged = true; out.agentId = agentId || null; out.operative = operative;
    out.buildHash = operative.buildHash || null; out.archetype = operative.archetype || null;
    out.aura = slots.aura || null; out.backdrop = slots.background || null;
    out.backdropMesh = makeBackdrop(THREE, slots.background);
    var auraC = AURA_COLOUR[slots.aura];
    if (auraC != null) {
      var li = new THREE.PointLight(auraC, 0.35, 2.5); li.position.set(0, 1.2, 0); out.root.add(li); out.auraLight = li;
      var shell = makeAuraShell(THREE, slots.aura, String(agentId || '') + '|' + String(operative.archetype || '') + '|' + String(operative.buildHash || ''), out.height, kind);
      if (shell) {
        out.root.add(shell); out.auraShell = shell; out.auraParticles = shell.children[0] || null;
        out.auraParticleCount = shell.userData.particleCount || 0;
        out.updateAura = function (t) {
          t = t || 0;
          shell.rotation.y = t * (shell.userData.speed || 0.8);
          var pulse = 1 + Math.sin(t * 2.2) * 0.035;
          shell.scale.set(pulse, 1, pulse);
          if (shell.userData.animate) shell.userData.animate(t);
          if (out.auraParticles && out.auraParticles.material) out.auraParticles.material.opacity = 0.9 + Math.sin(t * 3.1) * 0.06;
          var haloPts = shell.children[1];
          if (haloPts && haloPts.material) haloPts.material.opacity = 0.3 + Math.sin(t * 2.3 + 1.2) * 0.07;
          if (out.auraLight) out.auraLight.intensity = 0.36 + Math.sin(t * 2.6) * 0.06;
        };
      }
    }
    var hand = out.sockets && out.sockets.handR;
    if (hand && slots.handheld) {
      var hm = makeHandheld(THREE, slots.handheld, style, auraC);
      if (slots.handheld === 'cyber-katana') hm.rotation.x = Math.PI;
      if (slots.handheld === 'coffee-cup') hm.position.y = -0.04;
      hand.add(hm); out.handheldMesh = hm;
    }
    var hd = out.sockets && out.sockets.head;
    if (hd) {
      // Per-kind head fit (accessories audit 2026-11-29): fixed offsets clipped the
      // crown/hair into the scrap box head and analyst ball head. top = head top in
      // head-node space; r = crown/hair radius that clears that head's width.
      var fit = HEAD_FIT[kind] || HEAD_FIT.scrap;
      if (slots.headwear) { var hw = makeHeadwear(THREE, slots.headwear, fit, style); hd.add(hw); out.headwearMesh = hw; }
      if (slots.eyes === 'third-eye') {
        // Round 3: larger eye with a gold ring, seated on the oni-mask forehead
        // crest when the mask is worn so it stays visible in the combined look.
        var teG = new THREE.Group();
        var te = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), new THREE.MeshStandardMaterial({ color: 0x1a0533, emissive: 0x9b59ff, emissiveIntensity: 2.2 }));
        te.scale.set(0.85, 1.1, 0.6); teG.add(te);
        var teRing = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.011, 8, 20), new THREE.MeshStandardMaterial({ color: 0xe8b43c, emissive: 0xe8b43c, emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 }));
        teG.add(teRing);
        if (slots.headwear === 'oni-mask') teG.position.set(0, fit.top + 0.015, fit.faceZ + fit.r * 0.32);
        else teG.position.set(0, fit.top - 0.035, fit.faceZ + 0.015);
        teG.rotation.x = -0.12;
        hd.add(teG); out.thirdEyeMesh = teG;
      }
      var hairC = HAIR_COLOUR[slots.hair];
      if (hairC != null) { var hr = new THREE.Mesh(new THREE.SphereGeometry(fit.r + 0.01, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: hairC, roughness: 0.85 })); hr.position.y = fit.top - (fit.r + 0.01) * 0.8 - 0.02; hr.scale.set(1, 0.8, 1); hd.add(hr); out.hairMesh = hr; }
    }
    // Outfit overlays (accessories audit 2026-11-29): outfit was torso colour only.
    // Code-built shells on the torso node; colours still come from OUTFIT_BODY.
    var torsoN = out.nodes && out.nodes.torso;
    if (torsoN && slots.outfit) {
      var om2 = null, oMat = new THREE.MeshStandardMaterial({ color: style.body, roughness: 0.7, metalness: 0.25 });
      if (slots.outfit === 'hoodie') { om2 = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 18), oMat); om2.position.set(0, 0.42, -0.02); om2.rotation.x = Math.PI / 2.4; }
      else if (slots.outfit === 'plate-armor') { om2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.06), new THREE.MeshStandardMaterial({ color: 0x8a929b, metalness: 0.85, roughness: 0.3, emissive: style.accent, emissiveIntensity: 0.25 })); om2.position.set(0, 0.28, 0.26); }
      else if (slots.outfit === 'leaf-woven-mantle') {
        // Round 3: layered mantle — two cones + leaf clusters on the shoulders.
        om2 = new THREE.Group();
        var leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7a4a, roughness: 0.9, side: THREE.DoubleSide });
        var c1 = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.32, 12, 1, true), leafMat); c1.position.set(0, 0.4, 0); om2.add(c1);
        var c2 = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f9e44, roughness: 0.9, side: THREE.DoubleSide })); c2.position.set(0, 0.5, 0); om2.add(c2);
        [-0.26, -0.12, 0.12, 0.26].forEach(function (lx, li) { var lf = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ color: li % 2 ? 0x39d353 : 0x2f9e44, emissive: 0x39d353, emissiveIntensity: 0.25, roughness: 0.85 })); lf.position.set(lx, 0.44, li % 2 ? 0.16 : -0.16); lf.scale.set(1, 0.6, 1); om2.add(lf); });
      }
      else if (slots.outfit === 'tech-kimono') { om2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.4), new THREE.MeshStandardMaterial({ color: 0x4a3a6a, roughness: 0.6, emissive: style.accent, emissiveIntensity: 0.35 })); om2.position.set(0, 0.16, 0); }
      if (om2) { torsoN.add(om2); out.outfitMesh = om2; }
    }
    var accBase = {
      headwear: storeAccessoryBase(out.headwearMesh),
      handheld: storeAccessoryBase(out.handheldMesh),
      thirdEye: storeAccessoryBase(out.thirdEyeMesh),
      outfit: storeAccessoryBase(out.outfitMesh),
      hair: storeAccessoryBase(out.hairMesh)
    };
    out.updateAccessories = function (t, motion) {
      var m = accessoryMotion(t, motion);
      if (out.headwearMesh && accBase.headwear) {
        out.headwearMesh.rotation.z = accBase.headwear.rz + m.headLag;
        out.headwearMesh.rotation.x = accBase.headwear.rx + m.headBob * 2.2;
        out.headwearMesh.position.y = accBase.headwear.y + m.headBob;
        pulseAccessoryGlow(out.headwearMesh, t, 0.4);
      }
      if (out.hairMesh && accBase.hair) {
        out.hairMesh.rotation.z = accBase.hair.rz + m.headLag * 0.6;
        out.hairMesh.position.y = accBase.hair.y + m.headBob * 0.7;
      }
      if (out.handheldMesh && accBase.handheld) {
        out.handheldMesh.rotation.z = accBase.handheld.rz + m.handSway;
        out.handheldMesh.rotation.x = accBase.handheld.rx + m.handLift * 4;
        out.handheldMesh.position.y = accBase.handheld.y + m.handLift;
        pulseAccessoryGlow(out.handheldMesh, t, 1.1);
      }
      if (out.thirdEyeMesh && accBase.thirdEye) {
        out.thirdEyeMesh.scale.set(accBase.thirdEye.sx * m.eyePulse, accBase.thirdEye.sy * m.eyePulse, accBase.thirdEye.sz);
        pulseAccessoryGlow(out.thirdEyeMesh, t, 2.0);
      }
      if (out.outfitMesh && accBase.outfit) {
        out.outfitMesh.rotation.z = accBase.outfit.rz + m.mantleSway;
        out.outfitMesh.rotation.x = accBase.outfit.rx + m.headBob * 1.4;
        pulseAccessoryGlow(out.outfitMesh, t, 2.6);
      }
      return m;
    };
    var baseGlow = out.updateGlow;
    out.updateGlow = function (t, motion) {
      if (baseGlow) baseGlow(t);
      return out.updateAccessories(t, motion);
    };
    return out;
  }
  root.WorldBotBodies = { build: build, setBody: setBody, makeAuraShell: makeAuraShell, makeBackdrop: makeBackdrop, makeHeadwear: makeHeadwear, makeHandheld: makeHandheld, attachCharacterAccessories: attachCharacterAccessories, accessoryMotion: accessoryMotion, HEAD_FIT: HEAD_FIT, KINDS: Object.keys(DEF), DEFAULTS: DEF, BODY_KIND: BODY_KIND, ARCHETYPE_KIND: ARCHETYPE_KIND };
})(typeof window !== 'undefined' ? window : globalThis);
