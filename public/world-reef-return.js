/* world-reef-return.js — signed REEF-SIDE return portal to the Colosseum (2026-12-16, Izzo realm-deep
 * order; SIM/held-local until Izzo approves). Closes lane G's named gap: the Colosseum metro has a
 * signed Reef Line departure, but Reef City only had the J tunnel-line menu for the way back.
 *
 *   A glass-tunnel portal + live board on the Reef City hub plaza (west side, facing the hub centre
 *   where the Reef Line arrival lands; the hub elevator stays clear at +22 m east), in the same
 *   sign/material style as the Colosseum metro Reef Line portal (world-colosseum-metro.js).
 *   Press E at the portal: rides the tunnel-line water cutscene back
 *   (WorldCutsceneTravel.travelTo('colosseum', 'reef')); if the cutscene is unavailable/refused, the
 *   smallest honest equivalent runs — the elevator/bazaar fade ride, entering the Colosseum interior
 *   and placing the player on the metro pad, exactly where the cutscene arrival puts them.
 *
 *   Gate: NONE added. The existing return leg (cutscene LINES reef->colosseum, J menu at Reef City)
 *   is ungated today, so this portal matches it — no lock, no toll/price invented, no Sparks/balance
 *   touching. (The outbound Colosseum->Reef leg keeps its ring-train unlock rule in the metro.)
 *   Fail-closed: destination anchor (COLOSSEUM_ISLAND + COLOSSEUM_METRO.metroPad) missing/invalid =
 *   E consumed, honest board/toast, no move, no service claim.
 *   Auto-boots once window.__reefAnchor + the debug scene/player hooks exist; ?reefreturn=0 = off.
 *   UMD: window.WorldReefReturn or module.exports (pure decision + attach are test-pinned).
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;   // world units per metre (scale law, same as world-cutscene-travel.js)
  // Portal sits on the hub plaza disc (r = 44 m walkable, world-main reefWalk) west of the arrival
  // anchor, face toward the hub centre; pad is 3.5 m hub-side of the portal face.
  var PORTAL_OFF_M = { x: -18, z: 0 }, PAD_OFF_M = { x: -14.5, z: 0 }, BOARD_OFF_M = { x: -18, z: 7.5 };

  function destValid(d) { return !!d && Number.isFinite(d.x) && Number.isFinite(d.z); }
  // Destination = the Colosseum metro pad in world coords, the same anchor the cutscene zones()
  // builds for 'colosseum'. Anything short of finite island + pad + scale is null (fail-closed).
  function colosseumDest(island, metro) {
    if (!island || !metro || !Array.isArray(metro.metroPad)) return null;
    if (![island.x, island.z, island.U, metro.metroPad[0], metro.metroPad[1]].every(Number.isFinite) || island.U <= 0) return null;
    var d = { x: island.x + metro.metroPad[0] * island.U, z: island.z + metro.metroPad[1] * island.U };
    return destValid(d) ? d : null;
  }
  // Pure gate (test-pinned): no lock on the return leg (see header); only a real destination
  // anchor allows the ride, cutscene preferred, fade fallback.
  function returnDecision(o) {
    o = o || {};
    if (!destValid(o.dest)) return { allow: false, mode: 'no-dest', dest: null, msg: 'Colosseum Line unavailable — Colosseum metro anchor not loaded yet. No service claim.' };
    return { allow: true, mode: o.cutscene ? 'cutscene' : 'fade', dest: { x: o.dest.x, z: o.dest.z }, msg: 'Colosseum Line — through the glass tunnel to the Colosseum' };
  }

  function attach(THREE, opts) {
    opts = opts || {};
    var anchor = opts.anchor, deckY = Number.isFinite(opts.deckY) ? opts.deckY : 0;
    var getPlayer = opts.getPlayer || function () { return root.__w3dDebug && root.__w3dDebug.playerPos; };
    var toast = opts.toast || function (m) { if (root.__toast) root.__toast(m); };
    var destNow = opts.dest || function () { return colosseumDest(root.COLOSSEUM_ISLAND, root.COLOSSEUM_METRO); };
    var travel = opts.travel || function () {
      var C = root.WorldCutsceneTravel;
      return !!(C && C.travelTo && C.travelTo('colosseum', 'reef'));
    };
    var cutsceneReady = opts.cutsceneReady || function () { return !!(root.WorldCutsceneTravel && root.WorldCutsceneTravel.travelTo); };

    var g = new THREE.Group(); g.name = 'reef-return-portal';
    // Children use pre-pivot absolute coords (anchor + offset), matching how world-main places reef
    // pieces inside the reef-a-pivot; when parented to the scene directly the same coords are world.
    function at(off, y) { return [anchor.x + off.x * U, deckY + (y || 0) * U, anchor.z + off.z * U]; }
    function mat(c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.75, metalness: 0.2 }, o || {})); }
    var mDark = mat(0x07090c), mGold = mat(0xe8c45c, { emissive: 0xe8c45c, emissiveIntensity: 0.5 }),
      mTrim = mat(0x00d4ff, { emissive: 0x00d4ff, emissiveIntensity: 1.4 }),
      mGlass = mat(0x0f2a30, { emissive: 0x00d4ff, emissiveIntensity: 0.25, transparent: true, opacity: 0.55 });
    function box(w, h, d, m, off, y, name) {
      var b = new THREE.Mesh(new THREE.BoxGeometry(w * U, h * U, d * U), m), p = at(off, y);
      b.position.set(p[0], p[1], p[2]); if (name) b.name = name; g.add(b); return b;
    }
    // Portal face looks +x toward the hub centre/arrival: dark bore recess, open glass tube,
    // cyan rim, gold posts/lintel, tunnel light strips — lane G's portal, mirrored.
    var recess = box(0.3, 5.6, 7, mDark, PORTAL_OFF_M, 2.8, 'reef-colosseum-portal');
    var tube = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * U, 2.6 * U, 1.6 * U, 24, 1, true), mGlass);
    tube.rotation.z = Math.PI / 2; tube.name = 'reef-colosseum-portal-glass';
    var tp = at({ x: PORTAL_OFF_M.x + 0.9, z: 0 }, 2.8); tube.position.set(tp[0], tp[1], tp[2]); g.add(tube);
    var rim = new THREE.Mesh(new THREE.TorusGeometry(2.6 * U, 0.18 * U, 8, 40), mTrim);
    rim.rotation.y = Math.PI / 2; rim.name = 'reef-colosseum-portal-rim';
    var rp = at({ x: PORTAL_OFF_M.x + 1.7, z: 0 }, 2.8); rim.position.set(rp[0], rp[1], rp[2]); g.add(rim);
    [-3.4, 3.4].forEach(function (dz) { box(0.35, 5.8, 0.35, mGold, { x: PORTAL_OFF_M.x + 0.5, z: dz }, 2.9); });
    box(0.4, 0.4, 7.2, mGold, { x: PORTAL_OFF_M.x + 0.5, z: 0 }, 5.9);   // gold lintel, matching the metro trim
    [1.4, 2.8, 4.2].forEach(function (y) { box(0.06, 0.12, 5, mTrim, { x: PORTAL_OFF_M.x + 0.36, z: 0 }, y); });   // tunnel light strips inside the bore
    function boardTex(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; var tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return { c: c, x: c.getContext('2d'), tex: tx }; }
    var sg = boardTex(1024, 192); sg.x.fillStyle = '#05080e'; sg.x.fillRect(0, 0, 1024, 192); sg.x.strokeStyle = '#e8c45c'; sg.x.lineWidth = 6; sg.x.strokeRect(6, 6, 1012, 180);
    sg.x.fillStyle = '#2fe8c9'; sg.x.font = '700 52px monospace'; sg.x.textAlign = 'center'; sg.x.textBaseline = 'middle'; sg.x.fillText('COLOSSEUM LINE · GLASS TUNNEL → COLOSSEUM', 512, 100); sg.tex.needsUpdate = true;
    var sign = new THREE.Mesh(new THREE.PlaneGeometry(9 * U, 1.7 * U), new THREE.MeshBasicMaterial({ map: sg.tex, side: THREE.DoubleSide }));
    sign.name = 'reef-colosseum-sign'; sign.rotation.y = Math.PI / 2;
    var sp = at({ x: PORTAL_OFF_M.x + 0.1, z: 0 }, 6.9); sign.position.set(sp[0], sp[1], sp[2]); g.add(sign);
    // Live honest board beside the portal: ACTIVE only while the destination anchor really exists.
    var rb = boardTex(768, 256), rbMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4 * U, 2.1 * U), new THREE.MeshBasicMaterial({ map: rb.tex, side: THREE.DoubleSide }));
    rbMesh.name = 'reef-colosseum-board'; rbMesh.rotation.y = Math.PI / 2;
    var bp = at(BOARD_OFF_M, 3.4); rbMesh.position.set(bp[0], bp[1], bp[2]); g.add(rbMesh);
    [-2.6, 2.6].forEach(function (dz) { box(0.16, 3.4, 0.16, mGold, { x: BOARD_OFF_M.x, z: BOARD_OFF_M.z + dz }, 1.7); });   // board posts, seated on the deck
    var rbLast = '', rbState = { state: 'unavailable', line1: '', line2: '', line3: '', checked: '' };
    function decisionNow() { return returnDecision({ dest: destNow(), cutscene: cutsceneReady() }); }
    function drawBoard() {
      var d = decisionNow(), st = d.allow ? 'active' : 'unavailable';
      var line1 = st === 'active' ? 'COLOSSEUM LINE · ACTIVE' : 'COLOSSEUM LINE · UNAVAILABLE';
      var line2 = st === 'active' ? 'direct glass tunnel to the Colosseum' : 'Colosseum metro anchor not loaded';
      var line3 = st === 'active' ? 'press E at the glass portal to ride' : 'no service claim — try the J tunnel line';
      var now = new Date(), pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
      var checked = pad2(now.getHours()) + ':' + pad2(now.getMinutes()), key = st + '|' + checked;
      if (key === rbLast) return rbState; rbLast = key;
      rbState = { state: st, line1: line1, line2: line2, line3: line3, checked: checked };
      var x = rb.x, col = st === 'active' ? '#2fe8c9' : '#9fb3a8';
      x.fillStyle = '#05080e'; x.fillRect(0, 0, 768, 256); x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(6, 6, 756, 244);
      x.textAlign = 'center';
      x.fillStyle = col; x.font = '700 40px monospace'; x.fillText(line1, 384, 66);
      x.fillStyle = '#e8f6ff'; x.font = '600 28px monospace'; x.fillText(line2, 384, 132); x.fillText(line3, 384, 178);
      x.fillStyle = '#8fa79a'; x.font = '400 22px monospace'; x.fillText('source: COLOSSEUM_METRO.metroPad · checked ' + checked, 384, 224);
      rb.tex.needsUpdate = true;
      return rbState;
    }
    if (opts.parent) opts.parent.add(g);
    // World pad position (pivot rotation included) for the E proximity check.
    var padLocal = at(PAD_OFF_M, 0), padWorld = { x: padLocal[0], z: padLocal[2] };
    function refreshPadWorld() {
      if (g.parent && g.updateWorldMatrix) {
        g.updateWorldMatrix(true, false);
        var v = new THREE.Vector3(padLocal[0], padLocal[1], padLocal[2]).applyMatrix4(g.matrixWorld);
        padWorld = { x: v.x, z: v.z };
      }
      return padWorld;
    }
    refreshPadWorld();
    function nearPad(r) {
      var p = getPlayer(); if (!p) return false;
      return Math.hypot(p.x - padWorld.x, p.z - padWorld.z) < (r || 3.6) * U;
    }
    var fade = null, busy = false;
    function fadeRide(d) {
      if (busy) return true; busy = true;
      toast(d.msg);
      if (typeof document !== 'undefined' && document.body) {
        if (!fade) { fade = document.createElement('div'); fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:8400;transition:opacity .22s'; document.body.appendChild(fade); }
        fade.style.opacity = '1';
      }
      setTimeout(function () {
        // Mirror the cutscene arena arrival: enter the Colosseum interior, then stand on the pad.
        var V = opts.interiors || (root.__w3dDebug && root.__w3dDebug.interiors);
        var entered = false;
        if (V && V.enter) { try { if (!V.isInside || !V.isInside()) V.enter('COLOSSEUM'); entered = true; } catch (e) { entered = false; } }
        setTimeout(function () {
          var p = getPlayer();
          if (p) {
            p.x = d.dest.x; p.z = d.dest.z;
            if (!entered) {   // no interior to enter: honest surface placement on the anchor
              var T = root.__w3dDebug && root.__w3dDebug.terrainV4, y = T && T.heightAt ? T.heightAt(d.dest.x, d.dest.z) : null;
              if (Number.isFinite(y)) p.y = y + 1;
            }
          }
          if (fade) fade.style.opacity = '0';
          busy = false;
        }, 400);
      }, 240);
      return true;
    }
    function useReturn() {
      if (!nearPad(3.6)) return false;
      var d = decisionNow();
      if (!d.allow) { toast(d.msg); return true; }   // fail-closed: E consumed, honest refusal, no move
      if (d.mode === 'cutscene' && travel()) return true;   // tunnel-line water cutscene owns the ride
      return fadeRide(d);   // cutscene unavailable/refused: smallest honest equivalent
    }
    if (opts.listen !== false && typeof addEventListener !== 'undefined') {
      addEventListener('keydown', function (e) {
        if (e.code === 'KeyE' && !e.repeat && useReturn()) { e.stopImmediatePropagation(); e.preventDefault(); }
      }, true);
    }
    var hintNear = false;
    function tick() {
      drawBoard();
      var nr = nearPad(3.6);
      if (nr && !hintNear) { var d = decisionNow(); toast(d.allow ? '[E] Colosseum Line — direct glass tunnel to the Colosseum' : '[E] ' + d.msg); }
      hintNear = nr;
    }
    drawBoard();
    var iv = (opts.tickMs === 0 || typeof setInterval === 'undefined') ? null : setInterval(tick, opts.tickMs || 500);
    return {
      group: g, useReturn: useReturn, tick: tick, refreshPadWorld: refreshPadWorld,
      padWorld: function () { return { x: padWorld.x, z: padWorld.z }; },
      boardState: function () { return drawBoard(); },
      dispose: function () { if (iv) clearInterval(iv); if (g.parent) g.parent.remove(g); }
    };
  }

  // Browser auto-boot: wait for the reef anchor + scene/player hooks, then attach inside the
  // reef-a-pivot (so the hub cull + yaw apply) at hub deck height (water + 4 m, as world-main).
  function boot() {
    if (typeof document === 'undefined' || /[?&]reefreturn=0\b/.test(root.location ? root.location.search : '')) return;
    var n = 0, iv = setInterval(function () {
      if (++n > 600) { clearInterval(iv); return; }
      var D = root.__w3dDebug, a = root.__reefAnchor;
      if (!D || !D.scene || !D.THREE || !D.playerPos || !destValid(a)) return;
      clearInterval(iv);
      var w = D.waterV4 && D.waterV4.waterHeightAt ? D.waterV4.waterHeightAt(a.x, a.z) : null;
      var api = attach(D.THREE, {
        anchor: a, deckY: (w != null ? w : 0) + 4 * U,
        parent: D.scene.getObjectByName('reef-a-pivot') || D.scene
      });
      root.__reefReturn = api;
    }, 1000);
  }
  boot();

  var api = { attach: attach, returnDecision: returnDecision, colosseumDest: colosseumDest, destValid: destValid, U: U, PORTAL_OFF_M: PORTAL_OFF_M, PAD_OFF_M: PAD_OFF_M };
  root.WorldReefReturn = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
