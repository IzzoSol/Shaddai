/* world-playable-props.js — playable room/world props (2026-12-16, Izzo: "playable
 * rigging like kick a soccer ball around").
 *
 * Pure physics core (metres, Node-testable): a kickable soccer ball — gravity,
 * ground bounce with restitution, rolling friction, air drag, player-contact
 * kick (direction away from the player, lift scaled by approach speed), spin
 * from ground travel, and a leash reset so the ball can never be lost.
 * Fail-closed: non-finite input/dt never moves the ball; dt is clamped.
 *
 * THREE seam: buildBall(THREE, U) code-drawn ball (white sphere + black
 * pentagon patches, no new asset), attach({THREE, scene, U, getPlayer,
 * heightAt}) spawns it beside the player once playable and updates it.
 * Presentation/play only — no prices, no Sparks, no gameplay numbers.
 * ?playball=0 disables.
 */
(function (root) {
  'use strict';
  var R = 0.11;                 // soccer ball radius, metres
  var GRAV = 9.8, REST = 0.62;  // gravity m/s^2, bounce restitution
  var ROLL = 1.6;               // rolling friction m/s^2
  var DRAG = 0.12;              // air drag /s
  var KICK_R = 0.55;            // player contact radius, metres
  var LEASH = 60;               // reset if farther than this from spawn anchor

  function fin(v) { return typeof v === 'number' && isFinite(v); }

  function createBall(spawn) {
    spawn = spawn || {};
    var home = { x: fin(spawn.x) ? spawn.x : 0, y: fin(spawn.y) ? spawn.y : R, z: fin(spawn.z) ? spawn.z : 0 };
    var s = { x: home.x, y: home.y, z: home.z, vx: 0, vy: 0, vz: 0, spin: 0, kicks: 0, grounded: true };
    function reset(anchor) {
      if (anchor && fin(anchor.x) && fin(anchor.z)) { home.x = anchor.x; home.z = anchor.z; home.y = fin(anchor.y) ? anchor.y : R; }
      s.x = home.x; s.y = home.y; s.z = home.z; s.vx = s.vy = s.vz = 0; s.grounded = true;
      return s;
    }
    // player: {x,z,vx,vz} metres (+y ignored: feet). groundY: metres at ball xz.
    function step(dt, player, groundY) {
      if (!fin(dt) || dt <= 0) return s;
      dt = Math.min(dt, 0.05);
      var gy = fin(groundY) ? groundY : 0;
      // contact kick: only when the ball is low enough to be kicked, not headed
      if (player && fin(player.x) && fin(player.z) && s.y - gy < 0.6) {
        var dx = s.x - player.x, dz = s.z - player.z, d = Math.hypot(dx, dz);
        if (d < KICK_R + R) {
          var pvx = fin(player.vx) ? player.vx : 0, pvz = fin(player.vz) ? player.vz : 0;
          var ps = Math.hypot(pvx, pvz);
          var nx = d > 1e-4 ? dx / d : (ps > 0.1 ? pvx / ps : 1), nz = d > 1e-4 ? dz / d : (ps > 0.1 ? pvz / ps : 0);
          var power = 2.2 + Math.min(ps, 7) * 1.15;          // walk-in dribble .. sprint strike
          s.vx = nx * power + pvx * 0.35; s.vz = nz * power + pvz * 0.35;
          s.vy = 0.8 + Math.min(ps, 7) * 0.55;               // lift grows with approach speed
          s.x = player.x + nx * (KICK_R + R + 0.01); s.z = player.z + nz * (KICK_R + R + 0.01);
          s.grounded = false; s.kicks++;
        }
      }
      s.vy -= GRAV * dt;
      var drag = Math.max(0, 1 - DRAG * dt); s.vx *= drag; s.vz *= drag;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      var floor = gy + R;
      if (s.y <= floor) {
        s.y = floor;
        if (s.vy < -0.9) { s.vy = -s.vy * REST; s.grounded = false; }
        else {
          s.vy = 0; s.grounded = true;
          var sp = Math.hypot(s.vx, s.vz);
          if (sp > 0) { var ns = Math.max(0, sp - ROLL * dt); s.vx *= ns / sp; s.vz *= ns / sp; }
        }
      } else s.grounded = false;
      s.spin = Math.hypot(s.vx, s.vz) / R;                  // rolling angular speed rad/s
      if (!fin(s.x) || !fin(s.y) || !fin(s.z) || Math.hypot(s.x - home.x, s.z - home.z) > LEASH || s.y < gy - 5) reset();
      return s;
    }
    return { state: function () { return s; }, step: step, reset: reset, home: function () { return home; } };
  }

  function buildBall(THREE, U) {
    U = fin(U) && U > 0 ? U : 1;
    var g = new THREE.Group(); g.name = 'playable-soccer-ball';
    var white = new THREE.MeshStandardMaterial({ color: 0xf4f6f2, roughness: 0.55, metalness: 0 });
    var black = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.6, metalness: 0 });
    var core = new THREE.Mesh(new THREE.SphereGeometry(R * U, 24, 18), white);
    core.castShadow = true; g.add(core);
    // 12 pentagon patches at icosahedron vertices, flattened onto the surface
    var t = (1 + Math.sqrt(5)) / 2, verts = [];
    [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
      .forEach(function (v) { var l = Math.hypot(v[0], v[1], v[2]); verts.push([v[0] / l, v[1] / l, v[2] / l]); });
    var patchGeo = new THREE.CircleGeometry(R * U * 0.42, 5);
    verts.forEach(function (v) {
      var p = new THREE.Mesh(patchGeo, black);
      p.position.set(v[0] * R * U * 1.005, v[1] * R * U * 1.005, v[2] * R * U * 1.005);
      p.lookAt(v[0] * 2, v[1] * 2, v[2] * 2); g.add(p);
    });
    return g;
  }

  function attach(o) {
    if (typeof location !== 'undefined' && /[?&]playball=0/.test(location.search || '')) return null;
    var THREE = o.THREE, U = fin(o.U) && o.U > 0 ? o.U : 7 / 1.8;
    var mesh = buildBall(THREE, U); mesh.visible = false; o.scene.add(mesh);
    var ball = null, prev = null, axis = new THREE.Vector3(), q = new THREE.Quaternion();
    function update(dt) {
      var p = o.getPlayer && o.getPlayer(); if (!p || !fin(p.x) || !fin(p.z)) return;
      var gy = o.heightAt ? o.heightAt(p.x, p.z) : 0; if (!fin(gy)) gy = 0;
      if (!ball) {  // spawn 1.2 m in front-ish of the player, on the ground
        ball = createBall({ x: p.x / U + 1.2, y: gy / U + R, z: p.z / U });
        mesh.visible = true; prev = { x: p.x, z: p.z };
      }
      var pvx = 0, pvz = 0;
      if (prev && fin(dt) && dt > 0) { pvx = (p.x - prev.x) / U / Math.min(dt, 0.05); pvz = (p.z - prev.z) / U / Math.min(dt, 0.05); }
      prev = { x: p.x, z: p.z };
      var s0 = ball.state(), bgy = o.heightAt ? o.heightAt(s0.x * U, s0.z * U) : 0;
      var s = ball.step(dt, { x: p.x / U, z: p.z / U, vx: pvx, vz: pvz }, fin(bgy) ? bgy / U : 0);
      mesh.position.set(s.x * U, s.y * U, s.z * U);
      var sp = Math.hypot(s.vx, s.vz);
      if (sp > 0.01 && fin(dt)) { axis.set(s.vz / sp, 0, -s.vx / sp); q.setFromAxisAngle(axis, s.spin * Math.min(dt, 0.05)); mesh.quaternion.premultiply(q); }
    }
    return { update: update, mesh: mesh, ball: function () { return ball; },
      dispose: function () { o.scene.remove(mesh); } };
  }

  var api = { createBall: createBall, buildBall: buildBall, attach: attach, R: R, KICK_R: KICK_R, LEASH: LEASH };
  root.WorldPlayableProps = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
