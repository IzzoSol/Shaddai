/* world-dragonfish.js — DEEP-WATER DRAGON-FISH (2026-11-28, owner: "a dragon type fish that
 * needs to be a long fish that randomly comes from the deep waters and you have to be careful
 * about when not in a boat").
 *
 * Look: matched to Israel's "levi" reference thumbnail (dark coiled serpent, magenta eyes,
 * teal diamond marking, spiky crest) — long segmented slice-stack body, dragon head with
 * horns/whiskers, dorsal fin slices, teal diamond on the neck.
 *
 * Behaviour (fair + rare): lives deep and hidden. Only while the player is SWIMMING in deep
 * water (never in a boat, never in shallows) a random timer runs; when it fires the fish
 * telegraphs first — dorsal fin, moving shadow and wake circling the swimmer — then circles
 * once, then lunges at the spot the swimmer was at when the lunge began (dodgeable), bites
 * for mob-range damage with knockback, and retreats to the deep. Leaving the water or
 * boarding a boat aborts the attack with no damage.
 *
 *   var df = window.buildWorldDragonFish({ THREE, scene, getPlayer, waterHeightAt, heightAt, onHitPlayer, onTelegraph?, rng? })
 *   df.update(dt) · df.state() · df.forceApproach() · df.dispose()
 *   getPlayer() -> { pos:{x,y,z}, alive, swimming, inBoat }
 * Damage 12 sits inside the existing mob range (world-mobs TYPES: 4..16); knockback rides
 * the same info.knockback channel the mobs/dragons use. Units: world units, U = 7/1.8 per metre.
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;
  var TUNE = {
    dmg: 12,                 // inside world-mobs range 4..16
    knockback: 6,            // same scale as mob kb (golem 7, boar 4)
    minDepthM: 4,            // only hunts in genuinely deep water
    firstDelayS: [25, 70],   // random wait before the first approach (eligible time only)
    cooldownS: [60, 140],    // random wait between approaches
    telegraphS: 2.8,         // fin + shadow + wake circling before it commits
    circleS: 3.6,            // one tightening circle
    lungeS: 0.55,            // strike dash at the locked spot
    retreatS: 2.5,
    orbitRM: 11, circleRM: 8.5, biteRM: 2.6, lungeMps: 16
  };

  function createCore(o) {
    o = o || {};
    var rng = o.rng || Math.random;
    var waterAt = o.waterHeightAt || function () { return null; };
    var heightAt = o.heightAt || function () { return 0; };
    var onHit = o.onHitPlayer || function () {};
    var onEvent = o.onEvent || function () {};
    var rand = function (r) { return r[0] + rng() * (r[1] - r[0]); };
    var st = {
      mode: 'deep', t: 0, cooldown: rand(TUNE.firstDelayS),
      x: 0, y: -1e5, z: 0, heading: 0, orbit: rng() * Math.PI * 2,
      visK: 0, struck: false, tx: 0, tz: 0, depthM: 0, eligible: false
    };
    function depthAt(x, z) {
      var wy = waterAt(x, z); if (wy == null || !isFinite(wy)) return 0;
      var fy = heightAt(x, z); if (!isFinite(fy)) return 0;
      return (wy - fy) / U;
    }
    function eligible(p) {
      if (!p || !p.pos || p.alive === false) return false;
      if (!p.swimming || p.inBoat) return false;
      st.depthM = depthAt(p.pos.x, p.pos.z);
      return st.depthM >= TUNE.minDepthM;
    }
    function setMode(m, p) {
      st.mode = m; st.t = 0;
      if (m === 'telegraph' && p) {
        st.orbit = rng() * Math.PI * 2;
        st.x = p.pos.x + Math.cos(st.orbit) * TUNE.orbitRM * U;
        st.z = p.pos.z + Math.sin(st.orbit) * TUNE.orbitRM * U;
        onEvent('telegraph', { x: st.x, z: st.z });
      }
      if (m === 'lunge' && p) { st.tx = p.pos.x; st.tz = p.pos.z; st.struck = false; onEvent('lunge', { x: st.tx, z: st.tz }); }
      if (m === 'retreat') onEvent('retreat', {});
      if (m === 'deep') { st.cooldown = rand(TUNE.cooldownS); st.y = -1e5; }
    }
    function step(dt, p) {
      dt = Math.min(0.1, Math.max(0, dt || 0));
      st.eligible = eligible(p);
      var wy = p && p.pos ? waterAt(p.pos.x, p.pos.z) : null;
      var surfY = wy != null && isFinite(wy) ? wy : (p && p.pos ? p.pos.y : 0);
      st.t += dt;
      if (st.mode === 'deep') {
        st.visK = Math.max(0, st.visK - dt * 2);
        if (st.eligible) { st.cooldown -= dt; if (st.cooldown <= 0) setMode('telegraph', p); }
        return st;
      }
      if (!st.eligible && st.mode !== 'retreat') { onEvent('abort', { mode: st.mode }); setMode('retreat', p); }
      if (st.mode === 'telegraph' || st.mode === 'circle') {
        var R = (st.mode === 'telegraph' ? TUNE.orbitRM : TUNE.circleRM) * U;
        var w = st.mode === 'telegraph' ? 0.55 : 0.85;
        st.orbit += w * dt;
        var gx = p.pos.x + Math.cos(st.orbit) * R, gz = p.pos.z + Math.sin(st.orbit) * R;
        st.heading = Math.atan2(gx - st.x, gz - st.z);
        st.x += (gx - st.x) * Math.min(1, dt * 3); st.z += (gz - st.z) * Math.min(1, dt * 3);
        st.y = surfY - 0.9 * U;
        st.visK = Math.min(st.mode === 'telegraph' ? 0.55 : 0.85, st.visK + dt * 1.2);
        if (st.mode === 'telegraph' && st.t >= TUNE.telegraphS) setMode('circle', p);
        else if (st.mode === 'circle' && st.t >= TUNE.circleS) setMode('lunge', p);
      } else if (st.mode === 'lunge') {
        var dx = st.tx - st.x, dz = st.tz - st.z, d = Math.hypot(dx, dz) || 1;
        st.heading = Math.atan2(dx, dz);
        var stepLen = Math.min(d, TUNE.lungeMps * U * dt);
        st.x += dx / d * stepLen; st.z += dz / d * stepLen;
        st.y = surfY - 0.35 * U; st.visK = 1;
        var pd = Math.hypot(p.pos.x - st.x, p.pos.z - st.z) / U;
        if (!st.struck && st.eligible && pd <= TUNE.biteRM) {
          st.struck = true;
          var kx = (p.pos.x - st.x), kz = (p.pos.z - st.z), kd = Math.hypot(kx, kz) || 1;
          onHit(TUNE.dmg, 'dragonfish', { knockback: { x: kx / kd * TUNE.knockback, z: kz / kd * TUNE.knockback }, from: { x: st.x, y: st.y, z: st.z } });
          onEvent('hit', { dmg: TUNE.dmg });
        }
        if (st.t >= TUNE.lungeS || d <= stepLen + 0.01) setMode('retreat', p);
      } else if (st.mode === 'retreat') {
        st.y -= dt * 3 * U; st.visK = Math.max(0, st.visK - dt * 1.4);
        st.x += Math.sin(st.heading) * 6 * U * dt; st.z += Math.cos(st.heading) * 6 * U * dt;
        if (st.t >= TUNE.retreatS) setMode('deep', p);
      }
      return st;
    }
    return {
      step: step, state: function () { return { mode: st.mode, t: st.t, cooldown: st.cooldown, x: st.x, y: st.y, z: st.z, heading: st.heading, visK: st.visK, depthM: st.depthM, eligible: st.eligible }; },
      forceApproach: function (p) { if (st.mode === 'deep') { st.cooldown = 0; if (p && eligible(p)) setMode('telegraph', p); } },
      depthAt: depthAt, TUNE: TUNE
    };
  }

  function build(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene;
    var core = createCore(o);
    if (!THREE || !scene) return { update: function (dt) { return core.step(dt, o.getPlayer ? o.getPlayer() : null); }, state: core.state, forceApproach: core.forceApproach, dispose: function () {}, core: core };
    var group = new THREE.Group(); group.name = 'dragonfish'; group.visible = false; scene.add(group);
    var bodyMat = new THREE.MeshStandardMaterial({ color: 0x0d1626, roughness: 0.45, metalness: 0.25 });
    var bellyMat = new THREE.MeshStandardMaterial({ color: 0x1d3a4a, roughness: 0.6, metalness: 0.1 });
    var finMat = new THREE.MeshStandardMaterial({ color: 0x14324a, roughness: 0.5, metalness: 0.2, emissive: 0x0a2a3a, emissiveIntensity: 0.6 });
    var eyeMat = new THREE.MeshStandardMaterial({ color: 0xff4fd8, emissive: 0xff2fc4, emissiveIntensity: 2.2, roughness: 0.3 });
    var gemMat = new THREE.MeshStandardMaterial({ color: 0x2fe8c8, emissive: 0x18c8a8, emissiveIntensity: 1.6, roughness: 0.3 });
    var toothMat = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, roughness: 0.35 });
    var segGeo = new THREE.SphereGeometry(0.5, 10, 8);
    var finGeo = new THREE.ConeGeometry(0.32, 0.9, 4);
    var N = 16, segs = [];
    for (var i = 0; i < N; i++) {
      var g = new THREE.Group();
      var k = 1 - i / (N + 2);
      var m = new THREE.Mesh(segGeo, i % 2 ? bellyMat : bodyMat);
      m.scale.set(0.85 * k + 0.15, 0.8 * k + 0.15, 1.15); m.scale.multiplyScalar(U * 0.62);
      g.add(m);
      if (i > 0 && i < N - 2) { var f = new THREE.Mesh(finGeo, finMat); f.scale.set(0.25, 1, 1); f.scale.multiplyScalar(U * (0.5 + 0.5 * k)); f.position.y = U * 0.42 * k; f.rotation.x = -0.25; g.add(f); }
      if (i === 3 || i === 4) { [-1, 1].forEach(function (s) { var pf = new THREE.Mesh(finGeo, finMat); pf.scale.set(1.4, 0.5, 0.25); pf.scale.multiplyScalar(U * 0.55); pf.position.set(s * U * 0.5, -U * 0.1, 0); pf.rotation.z = s * 1.1; g.add(pf); }); }
      group.add(g); segs.push(g);
    }
    // head: dragon snout, jaw, horns, whiskers, magenta eyes, teal diamond (levi reference)
    var head = new THREE.Group();
    var skull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), bodyMat); skull.scale.set(0.95, 0.85, 1.5); skull.scale.multiplyScalar(U * 0.66); head.add(skull);
    var snout = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.1, 8), bodyMat); snout.scale.multiplyScalar(U * 0.66); snout.rotation.x = Math.PI / 2; snout.position.set(0, -U * 0.05, U * 0.62); head.add(snout);
    var jaw = new THREE.Group(); jaw.position.set(0, -U * 0.16, U * 0.1);
    var jawMesh = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.0, 8), bellyMat); jawMesh.scale.multiplyScalar(U * 0.66); jawMesh.rotation.x = Math.PI / 2; jawMesh.position.set(0, 0, U * 0.42); jaw.add(jawMesh);
    for (var ti = 0; ti < 5; ti++) { var tooth = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), toothMat); tooth.scale.multiplyScalar(U * 0.66); tooth.position.set((ti - 2) * U * 0.09, U * 0.1, U * (0.55 + (2 - Math.abs(ti - 2)) * 0.06)); jaw.add(tooth); }
    head.add(jaw);
    [-1, 1].forEach(function (s) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), eyeMat); eye.scale.multiplyScalar(U * 0.66); eye.position.set(s * U * 0.24, U * 0.14, U * 0.3); head.add(eye);
      var horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.8, 6), finMat); horn.scale.multiplyScalar(U * 0.66); horn.position.set(s * U * 0.2, U * 0.34, -U * 0.18); horn.rotation.x = -0.7; horn.rotation.z = s * 0.25; head.add(horn);
      var wh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.008, 1.1, 5), gemMat); wh.scale.multiplyScalar(U * 0.66); wh.position.set(s * U * 0.3, -U * 0.08, U * 0.55); wh.rotation.z = s * 1.25; wh.rotation.x = 0.5; head.add(wh);
    });
    var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), gemMat); gem.scale.set(1, 1.5, 0.4); gem.scale.multiplyScalar(U * 0.66); gem.position.set(0, U * 0.3, U * 0.18); head.add(gem);
    group.add(head);
    // telegraph dressing: moving shadow + wake ring at the surface
    var shadow = new THREE.Mesh(new THREE.CircleGeometry(1.1 * U, 24), new THREE.MeshBasicMaterial({ color: 0x02070c, transparent: true, opacity: 0.5, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.visible = false; scene.add(shadow);
    var wake = new THREE.Mesh(new THREE.RingGeometry(1.4 * U, 2.1 * U, 28), new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
    wake.rotation.x = -Math.PI / 2; wake.visible = false; scene.add(wake);
    var time = 0;
    function update(dt) {
      time += dt || 0;
      var p = o.getPlayer ? o.getPlayer() : null;
      var s = core.step(dt, p);
      group.visible = s.visK > 0.02;
      shadow.visible = wake.visible = s.visK > 0.05 && (s.mode === 'telegraph' || s.mode === 'circle' || s.mode === 'lunge');
      if (!group.visible) return s;
      var fx = Math.sin(s.heading), fz = Math.cos(s.heading), rx = fz, rz = -fx;
      head.position.set(s.x, s.y + Math.sin(time * 2.2) * 0.08 * U, s.z);
      head.rotation.y = s.heading;
      jaw.rotation.x = s.mode === 'lunge' ? 0.55 : 0.08 + Math.max(0, Math.sin(time * 1.7)) * 0.08;
      for (var i = 0; i < N; i++) {
        var back = (i + 1) * 0.55 * U;
        var lat = Math.sin(time * 3.1 - i * 0.55) * 0.32 * U * (i / N + 0.25);
        var arch = Math.sin(Math.min(1, i / 5) * Math.PI * 0.5) * 0.22 * U * s.visK;
        segs[i].position.set(s.x - fx * back + rx * lat, s.y + arch + Math.sin(time * 2.2 - i * 0.4) * 0.05 * U, s.z - fz * back + rz * lat);
        segs[i].rotation.y = s.heading + Math.cos(time * 3.1 - i * 0.55) * 0.18;
      }
      var wy = o.waterHeightAt ? o.waterHeightAt(s.x, s.z) : null;
      var sy = (wy != null && isFinite(wy) ? wy : s.y) + 0.06 * U;
      shadow.position.set(s.x - fx * 2.2 * U, sy, s.z - fz * 2.2 * U);
      shadow.scale.set(1, 4.2, 1); shadow.rotation.z = -s.heading;
      wake.position.set(s.x, sy + 0.02 * U, s.z);
      var wp = 1 + (time * 0.7 % 1) * 1.6; wake.scale.set(wp, wp, 1); wake.material.opacity = 0.5 * (1 - (time * 0.7 % 1));
      return s;
    }
    return {
      update: update, state: core.state, forceApproach: core.forceApproach, core: core,
      dispose: function () { scene.remove(group); scene.remove(shadow); scene.remove(wake); }
    };
  }

  root.WorldDragonFish = { TUNE: TUNE, createCore: createCore };
  root.buildWorldDragonFish = build;
})(typeof window !== 'undefined' ? window : globalThis);
