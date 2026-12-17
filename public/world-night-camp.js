/* world-night-camp.js — a wilderness camp that reads at night (Israel 2026-11-30: "Making a camp at nighttime").
 *   A stone-ring campfire (WorldCampfire dressing fire: real point light, warmth + safe zone rules apply),
 *   two tents, three bedrolls, log seats around the fire, and two lantern posts whose glow ramps with
 *   the sky's night factor. Presentation/dressing only — no prices, no balance changes.
 *   Pure: campPlan() · lanternGlow(night) · API: build(THREE, scene, opts) -> { group, fire, update(dt), stats() }
 *   opts: { x, z, heightAt, campfire (a WorldCampfire.create instance), getNight, U }
 */
(function (root) {
  'use strict';
  var U0 = 7 / 1.8;
  // pure: deterministic camp layout around the fire at origin (metres, yaw radians)
  function campPlan() {
    return {
      fire: { x: 0, z: 0 },
      tents: [{ x: -4.2, z: -2.6, yaw: 0.7 }, { x: 4.4, z: -3.0, yaw: -0.6 }],
      bedrolls: [{ x: -2.2, z: 2.4, yaw: 0.3 }, { x: 0.4, z: 3.1, yaw: -0.2 }, { x: 2.6, z: 2.2, yaw: 0.9 }],
      seats: [{ x: -2.6, z: -0.4, yaw: 1.2 }, { x: 2.7, z: -0.2, yaw: -1.3 }, { x: 0.2, z: -2.9, yaw: 0.1 }],
      lanterns: [{ x: -3.4, z: 1.6 }, { x: 3.6, z: 1.4 }]
    };
  }
  // pure: lantern glow strength from the sky night factor (0 day .. 1 night) — faint by day, full at night
  function lanternGlow(night) { var n = Math.max(0, Math.min(1, night || 0)); return 0.12 + 0.88 * n; }
  function build(THREE, scene, o) {
    o = o || {}; var U = o.U || U0, plan = campPlan(), cx = o.x || 0, cz = o.z || 0;
    var hAt = o.heightAt || function () { return 0; };
    var g = new THREE.Group(); g.name = 'night-camp'; scene.add(g);
    var canvasMat = new THREE.MeshLambertMaterial({ color: 0x8a6f4d }), canvasDark = new THREE.MeshLambertMaterial({ color: 0x6d5638 });
    var woodMat = new THREE.MeshLambertMaterial({ color: 0x4a3322 }), rollMat = new THREE.MeshLambertMaterial({ color: 0x3f5a4a });
    var lanternMats = [];
    function at(p) { var x = cx + p.x * U, z = cz + p.z * U; return { x: x, z: z, y: hAt(x, z) }; }
    plan.tents.forEach(function (t) {
      var p = at(t), tent = new THREE.Group(); tent.position.set(p.x, p.y, p.z); tent.rotation.y = t.yaw;
      [-1, 1].forEach(function (s) { var side = new THREE.Mesh(new THREE.BoxGeometry(2.6 * U, 0.08 * U, 1.7 * U), s < 0 ? canvasMat : canvasDark); side.position.set(0, 0.75 * U, s * 0.42 * U); side.rotation.x = s * 0.72; tent.add(side); });
      var back = new THREE.Mesh(new THREE.BoxGeometry(0.08 * U, 1.3 * U, 1.5 * U), canvasDark); back.position.set(-1.28 * U, 0.6 * U, 0); tent.add(back);
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * U, 0.05 * U, 1.6 * U, 6), woodMat); pole.position.set(1.25 * U, 0.8 * U, 0); tent.add(pole);
      g.add(tent);
    });
    plan.bedrolls.forEach(function (b) { var p = at(b); var roll = new THREE.Mesh(new THREE.BoxGeometry(2.1 * U, 0.22 * U, 0.85 * U), rollMat); roll.position.set(p.x, p.y + 0.12 * U, p.z); roll.rotation.y = b.yaw; g.add(roll); var pillow = new THREE.Mesh(new THREE.BoxGeometry(0.5 * U, 0.18 * U, 0.6 * U), canvasMat); pillow.position.set(p.x - Math.cos(b.yaw) * 0.8 * U, p.y + 0.2 * U, p.z + Math.sin(b.yaw) * 0.8 * U); pillow.rotation.y = b.yaw; g.add(pillow); });
    plan.seats.forEach(function (s) { var p = at(s); var log = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * U, 0.32 * U, 2.2 * U, 8), woodMat); log.rotation.z = Math.PI / 2; log.rotation.y = s.yaw; log.position.set(p.x, p.y + 0.3 * U, p.z); g.add(log); });
    plan.lanterns.forEach(function (l) {
      var p = at(l), post = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * U, 0.09 * U, 2.0 * U, 6), woodMat); post.position.set(p.x, p.y + 1.0 * U, p.z); g.add(post);
      var lm = new THREE.MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.9, fog: false }); lanternMats.push(lm);
      var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34 * U, 0.44 * U, 0.34 * U), lm); lamp.position.set(p.x, p.y + 2.05 * U, p.z); g.add(lamp);
      var glow = new THREE.Mesh(new THREE.CircleGeometry(2.6 * U, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb050, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); glow.position.set(p.x, p.y + 0.06 * U, p.z); g.add(glow); lanternMats.push(glow.material);
    });
    var fire = null;
    if (o.campfire && o.campfire.placeAt) fire = o.campfire.placeAt(cx, cz, 'classic');
    var t = 0;
    // FINISH LOOP 2: lanterns ride the shared lampFactor curve (getLamp opt, else the sky
    // clock's lamp()) so camp lanterns warm through dusk with the city lamps and interiors,
    // instead of waiting for the deep-night factor. getNight stays the fallback.
    function update(dt) { t += dt; var lamp = null; try { lamp = o.getLamp ? o.getLamp() : (root.WorldDayClock && root.WorldDayClock.lamp ? root.WorldDayClock.lamp() : null); } catch (e) { lamp = null; } var gl = lanternGlow(lamp != null ? lamp : (o.getNight ? o.getNight() : 1)); lanternMats.forEach(function (m, i) { m.opacity = i % 2 === 0 ? 0.35 + 0.6 * gl : 0.3 * gl * (0.92 + 0.08 * Math.sin(t * 5 + i)); }); }
    update(0);
    return { group: g, fire: fire, update: update, stats: function () { return { tents: plan.tents.length, bedrolls: plan.bedrolls.length, seats: plan.seats.length, lanterns: plan.lanterns.length, fire: !!fire }; } };
  }
  var api = { campPlan: campPlan, lanternGlow: lanternGlow, build: build };
  root.WorldNightCamp = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
