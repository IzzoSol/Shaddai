/* world-canal-ride.js — RIDEABLE CANAL BOATS + CANAL FISHING (2026-12-05).
 * Owner: "Water and boats in the canal under the bridge you can ride" +
 * "And even catch fish." Board the lantern ferry at any of the 24 canal
 * moorings, ride the ring under the arched spoke bridges (the hinged mast
 * folds before every bridge — clearance is numeric, see
 * WorldAgentWings.canalBridgeClearance), step ashore at any mooring.
 * Canal fishing reuses the fishing host with river water: cast from the
 * boat or the bank, the catch lands in the same catch card + bag.
 * Gameplay rewards are items only — no Sparks are minted or paid here.
 *   WorldCanalRide.create({ THREE, scene, layout, heightAt, playerPos, getHour })
 *     -> { isRiding, board, disembark, tick, state, dispose, fishing }
 *   WorldCanalRide.createRideCore(plan, spots) — pure ride math (tested).
 */
(function (root) {
  'use strict';

  function fin(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function angDist(a, b) {
    var d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    return Math.abs(d);
  }
  function bridgeAngles(plan) {
    var out = [], n = (plan && plan.midBand && plan.midBand.connectors) || 12;
    for (var i = 0; i < n; i++) out.push(i / n * Math.PI * 2 + 0.13);
    return out;
  }

  // ── pure ride core ──────────────────────────────────────────────────────
  function createRideCore(plan, spots) {
    var C = plan.canal;
    var rMin = C.rIn + 8, rMax = C.rOut - 8, rMid = (C.rIn + C.rOut) / 2;
    var bridges = bridgeAngles(plan);
    var S = { mode: 'moored', angle: 0, radius: rMid, speed: 0, mooring: 0, mastFold: 0 };
    if (spots && spots[0]) { S.radius = Math.hypot(spots[0][0], spots[0][1]); S.angle = spots[0][2] + 11 / Math.max(S.radius, 1); }
    function pos() {
      return { x: Math.cos(S.angle) * S.radius, z: Math.sin(S.angle) * S.radius, angle: S.angle, radius: S.radius };
    }
    function nearestMooring(x, z) {
      var best = -1, bd = Infinity;
      (spots || []).forEach(function (sp, i) {
        var d = Math.hypot(fin(x, 0) - sp[0], fin(z, 0) - sp[1]);
        if (d < bd) { bd = d; best = i; }
      });
      return { idx: best, dist: bd };
    }
    function board(idx) {
      if (!spots || !spots[idx]) return { ok: false, msg: 'No mooring there' };
      S.mode = 'riding'; S.mooring = idx;
      S.radius = Math.hypot(spots[idx][0], spots[idx][1]);
      // The ferry ties up alongside the moored boat, never inside it.
      S.angle = spots[idx][2] + 11 / Math.max(S.radius, 1);
      S.speed = 0;
      return { ok: true, msg: 'Aboard' };
    }
    function canDisembark() {
      if (S.mode !== 'riding') return false;
      var p = pos();
      return nearestMooring(p.x, p.z).dist < 16;
    }
    function disembark() {
      if (!canDisembark()) return { ok: false, msg: 'No mooring alongside' };
      var p = pos(), nm = nearestMooring(p.x, p.z);
      S.mode = 'moored'; S.mooring = nm.idx; S.speed = 0;
      S.radius = Math.hypot(spots[nm.idx][0], spots[nm.idx][1]);
      S.angle = spots[nm.idx][2] + 11 / Math.max(S.radius, 1);
      return { ok: true, msg: 'Ashore', mooring: nm.idx };
    }
    function nearestBridgeDist() {
      var bd = Infinity;
      bridges.forEach(function (ba) { bd = Math.min(bd, angDist(S.angle, ba)); });
      return bd;
    }
    // Mast top above the waterline: 14.1 up, 3.65 folded (lantern top).
    function boatTop() {
      var k = clamp(S.mastFold, 0, 1);
      return 3.65 + (14.1 - 3.65) * Math.cos(k * Math.PI / 2);
    }
    function step(dt, input) {
      dt = clamp(fin(dt, 0), 0, 0.1);
      input = input || {};
      if (S.mode !== 'riding' || dt <= 0) return state();
      var accel = (input.w ? 3.2 : 0) - (input.s ? 3.2 : 0);
      S.speed = clamp(fin(S.speed, 0) + accel * dt, -2.5, 7);
      if (!input.w && !input.s) S.speed *= Math.max(0, 1 - dt * 0.35);   // gentle drift-down
      var steer = (input.d ? 1 : 0) - (input.a ? 1 : 0);
      S.radius = clamp(fin(S.radius, rMid) + steer * 6 * dt, rMin, rMax);
      S.angle = fin(S.angle, 0) + (S.speed / Math.max(S.radius, 1)) * dt;
      if (S.angle > Math.PI * 2) S.angle -= Math.PI * 2; else if (S.angle < 0) S.angle += Math.PI * 2;
      // Fold the mast well before every bridge: 0.055 rad ≈ 23 units of
      // run-up, fold completes in under a second at cruise speed.
      var foldTarget = nearestBridgeDist() < 0.055 ? 1 : 0;
      var dir = foldTarget > S.mastFold ? 1 : (foldTarget < S.mastFold ? -1 : 0);
      S.mastFold = clamp(S.mastFold + dir * 1.2 * dt, 0, 1);
      if (!isFinite(S.speed)) S.speed = 0;
      if (!isFinite(S.angle)) S.angle = 0;
      if (!isFinite(S.radius)) S.radius = rMid;
      return state();
    }
    function state() {
      var p = pos();
      return {
        mode: S.mode, riding: S.mode === 'riding', angle: S.angle, radius: S.radius,
        speed: S.speed, mooring: S.mooring, mastFold: S.mastFold, boatTop: boatTop(),
        x: p.x, z: p.z, bridgeDist: nearestBridgeDist(), canDisembark: canDisembark(),
      };
    }
    return {
      board: board, disembark: disembark, canDisembark: canDisembark, step: step,
      state: state, pos: pos, nearestMooring: nearestMooring, boatTop: boatTop,
      setAngle: function (a) { S.angle = fin(a, S.angle); return state(); },
    };
  }

  // ── scene + host ────────────────────────────────────────────────────────
  function create(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene, playerPos = o.playerPos;
    var heightAt = o.heightAt || function () { return 0; };
    var W = root.WorldAgentWings;
    var plan = W.wingPlan(o.layout || root.WORLD_LAYOUT || {});
    var spots = W.canalBoatSpots(plan);
    var core = createRideCore(plan, spots);
    var C = plan.canal;
    var group = new THREE.Group(); group.name = 'canal-ride';
    scene.add(group);
    function mat(c, r, e, ei) { return new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? 0.85 : r, metalness: 0.05, emissive: e || 0x000000, emissiveIntensity: ei || 0 }); }
    function gy(x, z) { var v = 0; try { v = heightAt(x, z) || 0; } catch (e) { v = 0; } return fin(v, 0); }

    // Hero ferry boat, same read as the moored lantern boats.
    var boat = new THREE.Group(); boat.name = 'canal-ride-boat';
    function part(geo, m, name, x, y, z) { var ms = new THREE.Mesh(geo, m); ms.position.set(x, y, z); ms.name = name; ms.castShadow = true; boat.add(ms); return ms; }
    part(new THREE.BoxGeometry(5.2, 1.7, 16), mat(0x5d3f28, 0.85), 'canal-ride-hull', 0, 0.55, 0);
    var bowGeo = new THREE.ConeGeometry(2.6, 5, 4); bowGeo.rotateX(Math.PI / 2); bowGeo.rotateY(Math.PI / 4);
    part(bowGeo, mat(0x4a3426, 0.85), 'canal-ride-bow', 0, 0.55, 10.2);
    part(new THREE.BoxGeometry(4.4, 0.35, 13.5), mat(0xa97c50, 0.85), 'canal-ride-deck', 0, 1.5, -0.4);
    part(new THREE.BoxGeometry(5.6, 0.35, 16.4), mat(0xe8c45c, 0.5, 0xe8c45c, 0.22), 'canal-ride-trim', 0, 1.68, 0);
    part(new THREE.BoxGeometry(3.4, 0.5, 1.6), mat(0x6b4a2f, 0.9), 'canal-ride-seat', 0, 1.95, -3.4);
    var mastPivot = new THREE.Group(); mastPivot.position.set(0, 1.8, -0.5); mastPivot.name = 'canal-ride-mast-pivot';
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 13, 6), mat(0x6b4a2f, 0.9));
    mast.position.set(0, 5.8, 0); mast.name = 'canal-ride-mast'; mast.castShadow = true; mastPivot.add(mast);
    var sailGeo = new THREE.PlaneGeometry(6.5, 8); sailGeo.rotateY(Math.PI / 2);
    var sailMat = mat(0xf3e5c3, 0.85, 0xffe9a8, 0.10); sailMat.side = THREE.DoubleSide;
    var sail = new THREE.Mesh(sailGeo, sailMat); sail.position.set(0, 5.4, 0.3); sail.name = 'canal-ride-sail'; mastPivot.add(sail);
    boat.add(mastPivot);
    [7.6, -7.4].forEach(function (lz) {
      part(new THREE.CylinderGeometry(0.12, 0.16, 1, 6), mat(0x39414f, 0.9), 'canal-ride-lantern-post', 0, 2.25, lz);
      part(new THREE.SphereGeometry(0.55, 8, 6), mat(0xffe9a8, 0.4, 0xffe9a8, 0.95), 'canal-ride-lantern', 0, 3.1, lz);
    });
    var lampLight = new THREE.PointLight(0xffc46b, 1.1, 42, 1.6);
    lampLight.position.set(0, 3.4, 0); lampLight.name = 'canal-ride-lantern-light'; boat.add(lampLight);
    var wakeGeo = new THREE.RingGeometry(3, 5.4, 20); wakeGeo.rotateX(-Math.PI / 2);
    var wake = new THREE.Mesh(wakeGeo, new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.3, depthWrite: false }));
    wake.position.set(0, 0.1, -1); wake.scale.set(1, 1, 2.2); wake.name = 'canal-ride-wake'; boat.add(wake);
    group.add(boat);

    // Canal fish: visible at the surface (body centre just under the
    // waterline, dorsal fin + ripple breaking it), river species colours.
    var fish = [];
    var fishSpecies = ['riverTrout', 'goldenCarp', 'salmon'];
    for (var fi = 0; fi < 36; fi++) {
      var look = null;
      try { look = root.WorldFishing && root.WorldFishing.speciesLook(fishSpecies[fi % 3]); } catch (e) { look = null; }
      var bodyC = look ? look.body : 0x9a8f5e, finC = look ? look.fin : 0xc46a4e;
      var fg = new THREE.Group(); fg.name = 'canal-fish';
      var fb = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), mat(bodyC, 0.6));
      fb.scale.set(0.45, 0.34, 1.5); fb.name = 'canal-fish-body'; fg.add(fb);
      var ft = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 4), mat(finC, 0.7));
      ft.rotation.x = -Math.PI / 2; ft.position.set(0, 0, -1.7); ft.name = 'canal-fish-tail'; fg.add(ft);
      var fd = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.55, 4), mat(finC, 0.7));
      fd.position.set(0, 0.42, 0.1); fd.name = 'canal-fish-fin'; fg.add(fd);
      var rip = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 14), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.35, depthWrite: false }));
      rip.rotation.x = -Math.PI / 2; rip.position.set(0, 0.16, 0); rip.name = 'canal-fish-ripple'; fg.add(rip);
      group.add(fg);
      fish.push({ g: fg, a: fi / 36 * Math.PI * 2, r: C.rIn + 10 + (fi % 5) * 5.5, sp: 0.014 + (fi % 4) * 0.004, ph: fi * 1.7 });
    }

    // Canal fishing: same host, river water, ring-or-boat proximity.
    var fishing = null;
    try {
      if (root.WorldFishingHost && root.WorldFishing) {
        fishing = root.WorldFishingHost.create({
          getPlayer: function () { return { pos: playerPos }; },
          getHour: o.getHour || function () { return 12; },
          water: 'shallows', realm: 'river',
          label: 'CANAL — cast line (R)', noWaterMsg: 'No canal water here — fish from the canal bank or boat',
          isNearFn: function (P) {
            if (core.state().riding) return true;
            var r = Math.hypot(P.x, P.z);
            return r >= C.rIn - 9 && r <= C.rOut + 9;
          },
        });
      }
    } catch (e) { fishing = null; }

    // Prompt + HUD.
    var btn = null, hud = null;
    function buildDom() {
      if (typeof document === 'undefined' || btn) return;
      btn = document.createElement('button');
      btn.style.cssText = 'position:fixed;left:50%;bottom:205px;transform:translateX(-50%);z-index:9500;display:none;background:linear-gradient(180deg,rgba(255,196,107,.32),rgba(120,72,0,.5));border:1px solid #ffc46b;border-bottom-width:3px;border-radius:10px;color:#fff6e0;padding:8px 16px;cursor:pointer;font:700 14px Rajdhani,sans-serif;letter-spacing:.08em';
      btn.onclick = function () { toggleBoard(); };
      document.body.appendChild(btn);
      hud = document.createElement('div');
      hud.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:9500;display:none;padding:7px 14px;border-radius:10px;background:rgba(10,16,8,.88);border:1px solid #ffc46b;color:#fff6e0;font:700 13px Rajdhani,sans-serif;letter-spacing:.06em;text-align:center';
      document.body.appendChild(hud);
    }
    function toggleBoard() {
      var s = core.state();
      if (!s.riding) {
        var nm = core.nearestMooring(playerPos.x, playerPos.z);
        if (nm.dist < 26) core.board(nm.idx);
      } else if (s.canDisembark) {
        var r = core.disembark();
        if (r.ok) {
          var sp = spots[r.mooring], side = sp[3] > 0 ? 1 : -1;
          var rimR = side > 0 ? C.rOut + 4 : C.rIn - 4;
          playerPos.x = Math.cos(sp[2]) * rimR; playerPos.z = Math.sin(sp[2]) * rimR;
          playerPos.y = gy(playerPos.x, playerPos.z) + 1;
        }
      }
    }
    var keys = {};
    function onKey(e, down) {
      if (/input|textarea|select/i.test(((typeof document !== 'undefined' && document.activeElement) || {}).tagName || '')) return;
      keys[e.code] = down;
      if (down && e.code === 'KeyE' && !e.repeat) toggleBoard();
    }
    function kd(e) { onKey(e, true); } function ku(e) { onKey(e, false); }
    if (root.addEventListener) { root.addEventListener('keydown', kd); root.addEventListener('keyup', ku); }

    var bp = null;
    try { if (root.WorldBoatPhysics) bp = root.WorldBoatPhysics.create({ len: 16, beam: 5.2, response: 0.8 }); } catch (e) { bp = null; }
    var t = 0, raf = 0, last = 0, disposed = false;
    function tick(dt) {
      dt = clamp(fin(dt, 0), 0, 0.1); t += dt;
      var s = core.step(dt, { w: !!keys.KeyW, s: !!keys.KeyS, a: !!keys.KeyA, d: !!keys.KeyD });
      var p = core.pos();
      var wy = gy(p.x, p.z) + 0.46;
      var heave = Math.sin(t * 1.4) * 0.07, pitch = Math.sin(t * 1.1 + 1) * 0.012, roll = Math.sin(t * 0.9) * 0.016;
      if (bp) {
        try {
          var out = bp.step({ x: p.x, z: p.z, psi: -s.angle, v: s.speed }, function (x, z, tt) { return Math.sin(x * 0.08 + tt * 1.4) * 0.07 + Math.sin(z * 0.06 - tt * 1.1) * 0.05; }, t, Math.max(dt, 0.001));
          heave = fin(out.heave, heave); pitch = fin(out.pitch, pitch); roll = fin(out.roll, roll);
        } catch (e) { /* keep the sine bob */ }
      }
      boat.position.set(p.x, wy + heave, p.z);
      boat.rotation.set(pitch, -s.angle, roll);
      mastPivot.rotation.x = -s.mastFold * (Math.PI / 2 - 0.06);   // hinge the mast flat for bridges
      wake.material.opacity = 0.18 + clamp(Math.abs(s.speed) / 7, 0, 1) * 0.3;
      if (s.riding && playerPos) {
        playerPos.x = p.x; playerPos.z = p.z; playerPos.y = wy + heave + 1.75;
      }
      fish.forEach(function (f) {
        f.a += f.sp * dt * 10;
        var fx = Math.cos(f.a) * f.r, fz = Math.sin(f.a) * f.r;
        f.g.position.set(fx, gy(fx, fz) + 0.46 - 0.12 + Math.sin(t * 2 + f.ph) * 0.05, fz);
        f.g.rotation.y = -f.a + Math.sin(t * 3 + f.ph) * 0.18;
      });
      if (typeof document !== 'undefined') {
        buildDom();
        var nm2 = core.nearestMooring(playerPos.x, playerPos.z);
        var showBtn = (!s.riding && nm2.dist < 26) || (s.riding && s.canDisembark);
        btn.style.display = showBtn ? 'block' : 'none';
        btn.textContent = s.riding ? 'CANAL BOAT — step ashore (E)' : 'CANAL BOAT — board (E)';
        hud.style.display = s.riding && !s.canDisembark ? 'block' : 'none';
        if (s.riding) hud.textContent = 'CANAL RIDE · W/S speed · A/D steer · R cast for fish · E ashore at a mooring' + (s.mastFold > 0.5 ? ' · mast folded for the bridge' : '');
      }
      return core.state();
    }
    function loop(now) {
      if (disposed) return;
      var dt = last ? (now - last) / 1000 : 0.016; last = now;
      tick(dt);
      raf = root.requestAnimationFrame ? root.requestAnimationFrame(loop) : 0;
    }
    if (root.requestAnimationFrame) raf = root.requestAnimationFrame(loop);
    tick(0.016);
    return {
      isRiding: function () { return core.state().riding; },
      board: function (i) { return core.board(i == null ? core.nearestMooring(playerPos.x, playerPos.z).idx : i); },
      disembark: function () { toggleBoard(); return core.state(); },
      tick: tick, state: function () { return core.state(); },
      fishing: fishing, core: core, boat: boat, group: group,
      setAngle: function (a) { core.setAngle(a); return tick(0.016); },
      dispose: function () {
        disposed = true;
        if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
        if (root.removeEventListener) { root.removeEventListener('keydown', kd); root.removeEventListener('keyup', ku); }
        if (btn) btn.remove(); if (hud) hud.remove();
        if (fishing && fishing.dispose) fishing.dispose();
        scene.remove(group);
      },
    };
  }

  root.WorldCanalRide = { create: create, createRideCore: createRideCore, bridgeAngles: bridgeAngles, angDist: angDist };
})(typeof window !== 'undefined' ? window : globalThis);
