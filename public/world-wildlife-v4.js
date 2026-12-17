/* world-wildlife-v4.js — WOLF PACKS in the wilderness (Map v4, ?map=v4), 2026-09-27.
 *
 * Owner: "wolves should be in the wilderness — and more at night".
 *   • WHERE: only wilderness — the belt between The Grid and the realms, and the corridors between realm wedges
 *     (terrain.json realms, compass degrees + radii). Never in The Grid, never inside a realm's core, never on water.
 *   • WHEN: day → a few calm packs that keep their distance (flee if you come close); night (sky nightFactor) → many
 *     more packs, and they HUNT: stalk inside ~60 m, charge, bite (telegraphed snarl ≥ 0.6 s so a roll gets you out).
 *   • HOW: packs spawn in a ring 180–520 m around the player and despawn beyond 900 m → only nearby wolves exist.
 *     Mixers update only for wolves within 150 m (others coast). One shared rigged GLB (SkeletonUtils clone per wolf).
 * Model: /assets/creatures/wolf.glb (owner download, 59 bones; clips walk/run/idle/creep/sit…), 1.6 m long.
 *
 *   window.buildWorldWildlifeV4({ THREE, scene, loader, cloneSkinned, heightAt (units), terrainMeta, getPlayer():{pos},
 *                                 nightFactor():0..1, onHitPlayer(dmg, kind, info), isWater(x,z)? })
 *     → { update(dt), meleeHit(pos, fwd, range, dmg), beamHit(pos, fwd, range, dmg), hitTest(pos, r) → id|null, damage(id, dmg), stats(), dispose() }
 */
(function () {
  var U = 7 / 1.8;
  window.buildWorldWildlifeV4 = function (opts) {
    var THREE = opts.THREE, scene = opts.scene, heightAt = opts.heightAt, T = opts.terrainMeta;
    var group = new THREE.Group(); group.name = 'world-wildlife-v4'; scene.add(group);
    var GRID = T.grid_r_m, WL = T.water_level_m, realms = T.realms || [];
    var TUNE = { dayPacks: 2, nightPacks: 7, packMin: 3, packMax: 5, spawnMin: 180, spawnMax: 520, despawn: 900, animNear: 150,
      walk: 1.6, trot: 4.5, run: 11.0, hp: 30, stalkR: 60, chargeR: 28, biteR: 2.6, biteDmg: 7, biteCd: 1.4, snarl: 0.6, fleeR: 35, attackers: 2, biteGap: 0.9, circleR: 9,
      howlT: 1.2, ambushR: 70, denDefendR: 45, denResetR: 160, denRoamR: 70, alphaHp: 55, youngHp: 18, alphaScale: 1.22, youngScale: 0.64 };   // forest-wolves 2026-12-05: den packs, roles, howl telegraph
    var scentUntil = 0;   // lane C: Scent-Away now reaches wildlife wolves too (was mobs-only)

  /* PERCEPTION (lane C 2026-12-16): unaware -> suspicious -> aggro, by distance + facing + line-of-sight.
     Pure step so tests can prove it. facingCos = cos(angle between mob facing and direction to target):
     front fills fastest, behind slowest (hearing/smell still work at close range). los=false (host hook
     opts.lineOfSight; no occluder set exists yet, default true) decays instead of filling. scentK<1 is the
     Scent-Away detection multiplier on top of the existing aggro-radius shrink. Point-blank (<18% of
     radius) fills in ~0.3 s so close combat feel is unchanged; the far edge takes seconds, giving the
     player a readable suspicious window to back off. */
  function perceptionStep(cur, dt, o2) {
    var v = Math.max(0, Math.min(1, +cur || 0)), d = +o2.d, r = Math.max(0.001, +o2.radius || 0.001);
    if (!isFinite(d) || !(dt > 0)) return { value: v, state: v >= 1 ? 'aggro' : v >= 0.35 ? 'suspicious' : 'unaware' };
    if (o2.los === false || d > r * 1.15) v = Math.max(0, v - dt * (d > r * 1.15 ? 0.45 : 0.25));
    else {
      var close = Math.max(0, Math.min(1, 1 - d / r));
      var fc = isFinite(o2.facingCos) ? o2.facingCos : 1;
      var facingK = fc > 0.5 ? 1 : fc > -0.2 ? 0.55 : 0.25;
      var rate = (0.25 + 1.6 * close * close) * facingK * (o2.scentK == null ? 1 : Math.max(0, Math.min(1, o2.scentK)));
      if (d < r * 0.18) rate = Math.max(rate, 3);
      v = Math.min(1, v + rate * dt);
    }
    return { value: v, state: v >= 1 ? 'aggro' : v >= 0.35 ? 'suspicious' : 'unaware' };
  }

    function norm(c) { return (c % 360 + 360) % 360; }
    function compassOf(x, z) { return norm(Math.atan2(x, -z) * 180 / Math.PI); }       // game: north = -z
    function inRealmCore(c, r) {
      for (var i = 0; i < realms.length; i++) {
        var R = realms[i], span = norm(R.c1 - R.c0), rel = norm(c - R.c0);
        if (rel > 6 && rel < span - 6 && r > R.r0_m + 150 && r < R.r1_m) return true;          // ≥ 6° inside the wedge = realm core
      }
      return false;
    }
    function isWild(x, z) {
      var r = Math.hypot(x, z) / U, c = compassOf(x, z);
      if (r < GRID + 180 || r > T.rim_m - 60) return false;
      if (heightAt(x, z) < (WL + 0.8) * U) return false;
      if (opts.isWater && opts.isWater(x, z)) return false;
      return !inRealmCore(c, r);
    }
    var model = null, clips = {};
    opts.loader.load('/assets/creatures/wolf.glb?v=1', function (g) { model = g; g.animations.forEach(function (a) { clips[a.name] = a; }); }, undefined,
      function (e) { if (window.console) console.warn('[wildlife] wolf model failed:', e && e.message); });

    var packs = [], wolves = [], nextId = 1, st = { packs: 0, wolves: 0, hostile: 0, bites: 0, kills: 0, howls: 0, dens: 0 }, lockedId = null;
    var eyeMat = null;
    try { if (THREE.SpriteMaterial) eyeMat = new THREE.SpriteMaterial({ color: 0xffc46b, transparent: true, opacity: 0, depthWrite: false }); } catch (e) { eyeMat = null; }
    function makeWolf(x, z, pack, role) {
      role = role || 'flanker';
      var root = opts.cloneSkinned ? opts.cloneSkinned(model.scene) : model.scene.clone(true);
      var sc = role === 'alpha' ? TUNE.alphaScale : role === 'young' ? TUNE.youngScale : (0.9 + Math.random() * 0.18);
      root.scale.setScalar(U * sc);
      root.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true;
        try { if (o.material && o.material.color && o.material.clone && role !== 'flanker') { o.material = o.material.clone(); o.material.color.multiplyScalar(role === 'alpha' ? 0.72 : 1.18); } } catch (e) { } } });
      try { if (eyeMat && THREE.Sprite && root.add) { [-0.09, 0.09].forEach(function (ex) { var sp = new THREE.Sprite(eyeMat); sp.scale.set(0.09, 0.09, 1); sp.position.set(ex, 1.02, 0.72); root.add(sp); }); } } catch (e) { }   // root already scaled by U*roleScale — local units
      group.add(root);
      var mixer = new THREE.AnimationMixer(root), acts = {};
      ['walk', 'run', 'idle', 'creep', 'sit'].forEach(function (n) { if (clips[n]) acts[n] = mixer.clipAction(clips[n]); });
      var hp = role === 'alpha' ? TUNE.alphaHp : role === 'young' ? TUNE.youngHp : TUNE.hp;
      var w = { id: 'wolf' + (nextId++), root: root, mixer: mixer, acts: acts, cur: null, x: x, z: z, yaw: Math.random() * 6.28, speed: 0, hp: hp, maxHp: hp, role: role,
        pack: pack, state: 'roam', biteT: 0, snarlT: 0, dead: 0, offx: (Math.random() - 0.5) * 8 * U, offz: (Math.random() - 0.5) * 8 * U };
      play(w, 'idle'); addBar(w); return w;
    }
    function play(w, n) { var a = w.acts[n] || w.acts.walk; if (!a || w.cur === a) return; a.reset().fadeIn(0.25).play(); if (w.cur) w.cur.fadeOut(0.25); w.cur = a; }
    function spawnPack(P) {
      for (var t = 0; t < 30; t++) {
        var a = Math.random() * Math.PI * 2, d = (TUNE.spawnMin + Math.random() * (TUNE.spawnMax - TUNE.spawnMin)) * U;
        var x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
        if (!isWild(x, z)) continue;
        var pk = { id: packs.length + 1, lx: x, lz: z, tx: x, tz: z, retarget: 0, alive: true }, n = TUNE.packMin + Math.floor(Math.random() * (TUNE.packMax - TUNE.packMin + 1));
        pk.members = [];
        for (var i = 0; i < n; i++) { var role = i === 0 ? 'alpha' : (i === n - 1 && n >= 4) ? 'young' : 'flanker'; var w = makeWolf(x + (Math.random() - 0.5) * 10 * U, z + (Math.random() - 0.5) * 10 * U, pk, role); pk.members.push(w); wolves.push(w); }
        packs.push(pk); return true;
      }
      return false;
    }

    /* FOREST DENS (2026-12-05): fixed wolf territories inside the forest realms (Quill Forest 'forest',
       Darkforest 'darkforest') — the wilderness ring packs above deliberately skip realm cores, so the
       forests themselves had no wolves. Two dens per forest wedge at mid-angle; packs hold the den,
       howl before charging (fair telegraph), flankers circle, young stay near the den. */
    var dens = [];
    (function buildDens() {
      realms.forEach(function (R) {
        if (R.id !== 'forest' && R.id !== 'darkforest') return;
        var span = norm(R.c1 - R.c0);
        [0.32, 0.68].forEach(function (f) {
          var c = norm(R.c0 + span * f), r = ((R.r0_m || 0) + (R.r1_m || 0)) / 2, rad = c * Math.PI / 180;
          var x = Math.sin(rad) * r * U, z = -Math.cos(rad) * r * U;
          if (heightAt(x, z) < (WL + 0.8) * U) return;
          dens.push({ x: x, z: z, realm: R.id, pack: null, prey: [], preyT: 0 });
        });
      });
      try {   // den dressing: stone ring + bone props + paw-print trail (guarded; stub THREE in tests skips)
        if (!THREE.Mesh || !THREE.SphereGeometry) return;
        var stoneGeo = new THREE.SphereGeometry(0.32 * U, 7, 5), stoneMat = new THREE.MeshLambertMaterial({ color: 0x6b6f66 });
        var boneGeo = new THREE.CylinderGeometry(0.05 * U, 0.05 * U, 0.7 * U, 5), boneMat = new THREE.MeshLambertMaterial({ color: 0xd8d2c2 });
        var pawGeo = new THREE.CircleGeometry(0.14 * U, 8), pawMat = new THREE.MeshBasicMaterial({ color: 0x1c1a14, transparent: true, opacity: 0.55 });
        dens.forEach(function (dn) {
          var gy = heightAt(dn.x, dn.z);
          for (var i = 0; i < 9; i++) { var a = i / 9 * 6.283, st2 = new THREE.Mesh(stoneGeo, stoneMat); st2.scale.y = 0.55; st2.position.set(dn.x + Math.cos(a) * 3.2 * U, gy + 0.1 * U, dn.z + Math.sin(a) * 3.2 * U); group.add(st2); }
          for (var b = 0; b < 4; b++) { var bn = new THREE.Mesh(boneGeo, boneMat); bn.rotation.set(Math.PI / 2, 0, b * 1.7); bn.position.set(dn.x + (b - 1.5) * 0.8 * U, gy + 0.06 * U, dn.z + 1.2 * U); group.add(bn); }
          for (var p2 = 0; p2 < 6; p2++) { var pw = new THREE.Mesh(pawGeo, pawMat); pw.rotation.x = -Math.PI / 2; pw.position.set(dn.x + p2 * 1.1 * U, gy + 0.03 * U, dn.z + (p2 % 2 ? 0.3 : -0.3) * U); group.add(pw); }
          for (var q = 0; q < 6; q++) { var pr = new THREE.Mesh(new THREE.ConeGeometry(0.16 * U, 0.4 * U, 6), new THREE.MeshLambertMaterial({ color: 0x9a8a72 })); var qa = q / 6 * 6.283; pr.position.set(dn.x + Math.cos(qa) * 7 * U, gy + 0.2 * U, dn.z + Math.sin(qa) * 7 * U); group.add(pr); dn.prey.push({ m: pr, x: pr.position.x, z: pr.position.z, vx: 0, vz: 0 }); }
        });
      } catch (e) { }
    })();
    function spawnDenPack(dn) {
      var pk = { id: packs.length + 1, lx: dn.x, lz: dn.z, tx: dn.x, tz: dn.z, retarget: 0, alive: true, den: dn, alert: 0, howlT: 0 };
      pk.members = [];
      ['alpha', 'flanker', 'flanker', 'young'].forEach(function (role, i) {
        var a = i / 4 * 6.283, w = makeWolf(dn.x + Math.cos(a) * 4 * U, dn.z + Math.sin(a) * 4 * U, pk, role); pk.members.push(w); wolves.push(w);
      });
      dn.pack = pk; packs.push(pk); return pk;
    }
    function removeWolf(w) { group.remove(w.root); w.mixer.stopAllAction(); var i = wolves.indexOf(w); if (i >= 0) wolves.splice(i, 1); }
    var acc = 0, biteGapT = 0;
    function update(dt) {
      if (!model) return;
      dt = Math.min(dt || 0, 0.1);
      var P = opts.getPlayer ? opts.getPlayer() : null; if (!P || !P.pos) return;
      var night = opts.nightFactor ? opts.nightFactor() : 0, hostileNow = night > 0.55;
      // pack budget by time of day (spawn at most one pack per 1.5 s so it never hitches)
      acc += dt;
      var want = Math.round(TUNE.dayPacks + (TUNE.nightPacks - TUNE.dayPacks) * night);
      packs = packs.filter(function (pk) { return pk.members.some(function (w) { return !w.dead || w.dead < 3; }); });
      if (packs.length < want && acc > 1.5) { acc = 0; spawnPack(P.pos); }
      if (eyeMat) eyeMat.opacity = night * 0.95;   // night glowing eyes
      dens.forEach(function (dn) {   // den packs exist only near their forest territory
        var dd = Math.hypot(dn.x - P.pos.x, dn.z - P.pos.z);
        if (!dn.pack && dd < 620 * U) spawnDenPack(dn);
        if (dn.pack && dd > TUNE.despawn * U) { dn.pack.members.forEach(removeWolf); dn.pack.members = []; dn.pack = null; }
        if (dn.preyT > 0) { dn.preyT -= dt; dn.prey.forEach(function (pr) { pr.x += pr.vx * dt; pr.z += pr.vz * dt; pr.m.position.set(pr.x, heightAt(pr.x, pr.z) + 0.2 * U, pr.z); }); }
      });
      st.dens = dens.filter(function (dn) { return !!dn.pack; }).length;
      packs.forEach(function (pk) {       // leader roams the wilderness: pick wild targets 60-200 m away
        if (pk.den) {   // den pack: hold territory, howl before charging, reset when the player leaves
          var dDen = Math.hypot(pk.den.x - P.pos.x, pk.den.z - P.pos.z);
          var scentK = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 < scentUntil ? 0.35 : 1;
          var nearMember = pk.members.some(function (w) { return !w.dead && Math.hypot(P.pos.x - w.x, P.pos.z - w.z) < TUNE.stalkR * U * scentK; });
          var alpha = pk.members[0];
          var _fc = alpha ? (Math.sin(alpha.yaw) * (P.pos.x - alpha.x) + Math.cos(alpha.yaw) * (P.pos.z - alpha.z)) / Math.max(1, Math.hypot(P.pos.x - alpha.x, P.pos.z - alpha.z)) : 1;
          var _los = opts.lineOfSight ? !!opts.lineOfSight(pk.den.x, pk.den.z, P.pos.x, P.pos.z) : true;
          var _ps = perceptionStep(pk.percept || 0, dt, { d: (P.alive === false ? 1e9 : dDen / U), radius: TUNE.ambushR * scentK, facingCos: _fc, los: _los, scentK: scentK });
          pk.percept = _ps.value; pk.perceptState = pk.alert === 2 ? 'aggro' : _ps.state;
          if (pk.alert === 0 && _ps.state === 'aggro' && P.alive !== false) {
            pk.alert = 1; pk.howlT = TUNE.howlT; st.howls++;
            pk.den.preyT = 3; pk.den.prey.forEach(function (pr) { var pa = Math.atan2(pr.z - pk.den.z, pr.x - pk.den.x); pr.vx = Math.cos(pa) * 9 * U; pr.vz = Math.sin(pa) * 9 * U; });   // prey scatter on the howl
          } else if (pk.alert === 1) { pk.howlT -= dt; if (pk.howlT <= 0) pk.alert = 2; }
          else if (pk.alert === 2 && dDen > TUNE.denResetR * U && !nearMember) { pk.alert = 0; pk.percept = 0; pk.perceptState = 'unaware'; pk.den.prey.forEach(function (pr, qi) { var qa = qi / 6 * 6.283; pr.x = pk.den.x + Math.cos(qa) * 7 * U; pr.z = pk.den.z + Math.sin(qa) * 7 * U; pr.vx = 0; pr.vz = 0; }); }
          pk.tx = pk.den.x; pk.tz = pk.den.z; pk.lx += (pk.den.x - pk.lx) * Math.min(1, dt * 0.2); pk.lz += (pk.den.z - pk.lz) * Math.min(1, dt * 0.2);
          return;
        }
        pk.retarget -= dt;
        var dl = Math.hypot(pk.tx - pk.lx, pk.tz - pk.lz);
        if (pk.retarget <= 0 || dl < 4 * U) {
          for (var t = 0; t < 12; t++) { var a = Math.random() * 6.28, d = (60 + Math.random() * 140) * U, x = pk.lx + Math.cos(a) * d, z = pk.lz + Math.sin(a) * d; if (isWild(x, z)) { pk.tx = x; pk.tz = z; break; } }
          pk.retarget = 8 + Math.random() * 10;
        }
        var sp = TUNE.walk * U, dx = pk.tx - pk.lx, dz = pk.tz - pk.lz, L = Math.hypot(dx, dz) || 1;
        var nx = pk.lx + dx / L * sp * dt, nz = pk.lz + dz / L * sp * dt; if (isWild(nx, nz)) { pk.lx = nx; pk.lz = nz; } else pk.retarget = 0;
        var far = Math.hypot(pk.lx - P.pos.x, pk.lz - P.pos.z) > TUNE.despawn * U;
        if (far) { pk.members.forEach(removeWolf); pk.members = []; }
      });
      st.hostile = 0; biteGapT -= dt;
      // attack slots: only the nearest few hostile wolves close in to bite; the rest circle and wait (readable, survivable fights)
      var engaged = {};
      function packHostile(w) { var pk = w.pack; if (pk && pk.den) return pk.alert === 2; return hostileNow; }
      var scentK2 = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 < scentUntil ? 0.35 : 1;   // lane C scent-repel
      if (P.alive !== false) wolves.filter(function (w) { return !w.dead && w.role !== 'young' && packHostile(w) && Math.hypot(P.pos.x - w.x, P.pos.z - w.z) < TUNE.stalkR * U * scentK2; })
        .sort(function (a, b) { var ra = a.role === 'alpha' ? 0 : 1, rb = b.role === 'alpha' ? 0 : 1; return ra - rb || Math.hypot(P.pos.x - a.x, P.pos.z - a.z) - Math.hypot(P.pos.x - b.x, P.pos.z - b.z); })
        .slice(0, TUNE.attackers).forEach(function (w) { engaged[w.id] = true; });
      for (var i = 0; i < wolves.length; i++) {
        var w = wolves[i], pk = w.pack;
        if (w.dead) { w.dead += dt; w.root.position.y -= 0.4 * U * dt; if (w.dead > 3) { removeWolf(w); i--; } continue; }
        var dxp = P.pos.x - w.x, dzp = P.pos.z - w.z, dp = Math.hypot(dxp, dzp), tx, tz, spd;
        if (pk && pk.den && pk.alert === 0 && pk.perceptState === 'suspicious') {   // lane C: suspicious — heads up, face the player, no howl yet; back off and it decays
          w.state = 'suspicious'; spd = 0; tx = w.x; tz = w.z; w.yaw = Math.atan2(dxp, dzp); play(w, 'idle');
        } else if (pk && pk.den && pk.alert === 1) {   // howl telegraph: alpha holds and howls, pack holds position
          w.state = w.role === 'alpha' ? 'howl' : 'stalk'; spd = 0; tx = w.x; tz = w.z; w.yaw = Math.atan2(dxp, dzp); play(w, 'idle');
        } else if (packHostile(w) && dp < TUNE.stalkR * U * scentK2 && (P.alive !== false)) {
          st.hostile++; w.state = engaged[w.id] ? 'attack' : 'circle';
          if (!engaged[w.id]) {                                       // flankers/young circle wider, pacing (young never bite)
            var ca = Math.atan2(-dzp, -dxp) + (w.role === 'young' ? 1.9 : 0.6); var cr = (w.role === 'young' ? TUNE.circleR + 5 : TUNE.circleR) * U; tx = P.pos.x + Math.cos(ca) * cr; tz = P.pos.z + Math.sin(ca) * cr;
            spd = TUNE.trot * U; play(w, 'creep');
          } else if (dp < TUNE.biteR * U) {                                  // bite: snarl telegraph, then damage (cooldown)
            spd = 0; tx = P.pos.x; tz = P.pos.z; w.biteT -= dt;
            if (w.snarlT <= 0 && w.biteT <= 0 && biteGapT <= 0) { w.snarlT = TUNE.snarl; biteGapT = TUNE.biteGap; }
            if (w.snarlT > 0) { w.snarlT -= dt; if (w.snarlT <= 0) { w.biteT = TUNE.biteCd + Math.random() * 0.6; st.bites++; if (opts.onHitPlayer) opts.onHitPlayer(TUNE.biteDmg, 'bite', { knockback: { x: dxp / dp * 6 * U, z: dzp / dp * 6 * U } }); } }
            play(w, 'idle');
          } else { tx = P.pos.x; tz = P.pos.z; spd = (dp < TUNE.chargeR * U ? TUNE.run : TUNE.trot) * U; play(w, dp < TUNE.chargeR * U ? 'run' : 'creep'); }
        } else if (!packHostile(w) && !(pk && pk.den) && dp < TUNE.fleeR * U * scentK2) {
          w.state = 'flee';              // daytime: keep their distance
          tx = w.x - dxp; tz = w.z - dzp; spd = TUNE.run * U; play(w, 'run');
        } else {                                                        // follow the pack leader in loose formation
          w.state = 'roam';
          tx = pk.lx + w.offx; tz = pk.lz + w.offz; var dd = Math.hypot(tx - w.x, tz - w.z);
          spd = dd > 12 * U ? TUNE.trot * U : (dd > 1.5 * U ? TUNE.walk * U : 0); play(w, spd > TUNE.walk * U + 0.1 ? 'run' : (spd > 0 ? 'walk' : 'idle'));
        }
        var ddx = tx - w.x, ddz = tz - w.z, dl2 = Math.hypot(ddx, ddz);
        if (spd > 0 && dl2 > 0.5) {
          var ty = Math.atan2(ddx, ddz), dy = ((ty - w.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI; w.yaw += dy * Math.min(1, dt * 6);
          var step = Math.min(spd * dt, dl2); w.x += Math.sin(w.yaw) * step; w.z += Math.cos(w.yaw) * step;
        }
        var gy = heightAt(w.x, w.z);
        w.root.position.set(w.x, gy, w.z); w.root.rotation.y = w.yaw;
        if (dp < TUNE.animNear * U) w.mixer.update(dt);              // far wolves: no skinning update (cheap)
        w.root.visible = dp < 700 * U;
      }
      st.packs = packs.length; st.wolves = wolves.length;
    }

    function setBar(w) { try { if (!w.bar || !w.barCtx) return; var c = w.barCtx, f = Math.max(0, Math.min(1, w.hp / (w.maxHp || TUNE.hp))); c.clearRect(0, 0, 128, 20); c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 4, 128, 12); c.fillStyle = f > 0.35 ? '#7ddc5a' : '#e05252'; c.fillRect(2, 6, 124 * f, 8); if (w.barTex) w.barTex.needsUpdate = true; } catch (e) { } }
    function addBar(w) {
      try {
        if (typeof document === 'undefined' || !THREE.Sprite || !THREE.CanvasTexture) return;
        var cv = document.createElement('canvas'); cv.width = 128; cv.height = 20; var cx = cv.getContext('2d'); if (!cx) return;
        var tex = new THREE.CanvasTexture(cv); var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        sp.scale.set(1.5, 0.24, 1); sp.position.y = 1.65; sp.renderOrder = 999;   // root already scaled by U*roleScale — local units w.root.add(sp); w.bar = sp; w.barCtx = cx; w.barTex = tex; setBar(w);
      } catch (e) { }
    }
    function damage(id, dmg) {
      var w = wolves.find(function (x) { return x.id === id; }); if (!w || w.dead || !isFinite(dmg) || !(dmg > 0)) return false;   // attacks/movesets 2026-12-03: NaN damage poisoned hp, negative damage healed
      w.hp -= dmg; setBar(w); if (w.hp <= 0) { w.dead = 0.001; st.kills++; w.mixer.stopAllAction(); if (lockedId === w.id) lockedId = null; if (w.bar) w.bar.visible = false; }
      else { w.pack.members.forEach(function (m) { if (!m.dead) m.pack.retarget = 0; }); }
      return true;
    }
    return {
      group: group, update: update, damage: damage, get ready() { return !!model; }, _wolves: function () { return wolves; },
      hitTest: function (pos, r) { var rr = (r || 1.5) * U; for (var i = 0; i < wolves.length; i++) { var w = wolves[i]; if (!w.dead && Math.hypot(w.x - pos.x, w.z - pos.z) < rr + 0.6 * U && Math.abs((pos.y || 0) - heightAt(w.x, w.z)) < 3 * U) return w.id; } return null; },
      meleeHit: function (pos, fwd, range, dmg) {
        if (!pos || !fwd || !isFinite(range) || !(range > 0)) return 0;   // attacks/movesets 2026-12-03: Infinity range hit at any distance
        var hits = 0;
        wolves.forEach(function (w) { if (w.dead) return; var dx = w.x - pos.x, dz = w.z - pos.z, d = Math.hypot(dx, dz); if (!(d <= range) || d < 1e-3) return;
          if ((dx * fwd.x + dz * fwd.z) / d > 0.35) { if (damage(w.id, dmg)) hits++; } });   // attacks/movesets 2026-12-03: a refused damage no longer reports a hit
        return hits;
      },
      /* lane05r5: NEXUS laser beam vs wildlife — its own 3D hitscan test (was resolving through the melee cone
         while the beam visual fired). Segment vs the body sphere hitTest already defines: centre (w.x,
         heightAt(w.x, w.z), w.z), radius 0.6*U (hitTest's body allowance); nearest along the ray wins, single
         target; damage through damage() (kill count / pack retarget unchanged). fwd may carry y (camera
         direction). Returns 1 if a wolf was damaged, else 0 (meleeHit count semantics, max 1). */
      beamHit: function (pos, fwd, range, dmg, out) {
        var best = null, bd = 1e9, be = 0, fy0 = fwd.y || 0, fl = Math.sqrt(fwd.x * fwd.x + fy0 * fy0 + fwd.z * fwd.z) || 1, fx = fwd.x / fl, fy = fy0 / fl, fz = fwd.z / fl; range = isFinite(range) && range > 0 ? range : 32 * U;   // attacks/movesets 2026-12-03: Infinity beam range keeps the default
        for (var i = 0; i < wolves.length; i++) { var w = wolves[i]; if (w.dead) continue;
          var dx = w.x - pos.x, dy = heightAt(w.x, w.z) - (pos.y || 0), dz = w.z - pos.z, along = dx * fx + dy * fy + dz * fz;
          if (along < 0 || along > range) continue;
          var px = dx - fx * along, py = dy - fy * along, pz = dz - fz * along, rr = 0.6 * U, p2 = px * px + py * py + pz * pz;
          if (p2 < rr * rr && along < bd) { bd = along; best = w; be = along - Math.sqrt(rr * rr - p2); } }
        if (best && out) out.entry = Math.max(0, be);   // lane05r6: sphere entry distance for the beam visual endpoint
        return (best && damage(best.id, dmg || 12)) ? 1 : 0;
      },
      isWild: isWild, perceptionStep: perceptionStep,
      setScentless: function (sec) { scentUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 + Math.max(0, sec || 0); return scentUntil; },
      isScentless: function () { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 < scentUntil; },
      perception: function () { return packs.filter(function (pk) { return pk.den; }).map(function (pk) { return { realm: pk.den.realm, alert: pk.alert, percept: pk.percept || 0, state: pk.perceptState || 'unaware' }; }); },
      targets: function () { var out = []; wolves.forEach(function (w) { if (w.dead) return; out.push({ id: w.id, kind: 'wolf', name: w.role === 'alpha' ? 'Alpha Wolf' : w.role === 'young' ? 'Young Wolf' : 'Forest Wolf', x: w.x, y: heightAt(w.x, w.z) + 1.4 * U, z: w.z, hp: Math.max(0, w.hp), maxHp: w.maxHp || TUNE.hp, alive: !w.dead, boss: w.role === 'alpha' }); }); return out; },
      setLocked: function (id) { lockedId = id || null; }, lockedId: function () { return lockedId; },
      stats: function () { return st; },
      dispose: function () { wolves.slice().forEach(removeWolf); scene.remove(group); }
    };
  };
})();
