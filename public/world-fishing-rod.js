/* world-fishing-rod.js — FISHING ROD presentation (2026-11-30): the visible rod for world-fishing.
 * Pure pose math, no DOM, no rules: given the host fight state it returns the rod pose a renderer
 * draws — cast swing on cast, idle sway while waiting, bend by line tension, reel crank while reeling,
 * line from rod tip to the water point. Presentation only: no species, price, drop, or fight numbers.
 * API: WorldFishingRod.pose(state, t) -> { phase, grip:[x,y,z], tip:[x,y,z], bend, crank, lineTo:[x,y,z], visible }
 *      state: { phase:'idle'|'casting'|'fighting', castT?, tension?, reeling?, surging?, dist? }
 */
(function (root) {
  'use strict';
  var GRIP = [0.32, -0.28, -0.55];        // camera-space grip (right hand, low)
  var ROD_LEN = 2.1;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pose(state, t) {
    state = state || {}; t = t || 0;
    var phase = state.phase || 'idle';
    var tension = clamp(state.tension || 0, 0, 1.1);
    var bend = phase === 'fighting' ? clamp(tension / 1.1, 0, 1) : 0.06;
    var sway = Math.sin(t * 1.7) * 0.012;
    var pitch = -0.62 + sway;              // rod angled up-forward at rest
    var yaw = 0.18;
    if (phase === 'casting') {
      var k = clamp(state.castT || 0, 0, 1);
      pitch = -0.62 - Math.sin(k * Math.PI) * 0.85 + k * 0.35;   // back-swing then forward whip
      bend = 0.15 + Math.sin(k * Math.PI) * 0.5;
    }
    if (phase === 'fighting') {
      pitch = -0.5 + bend * 0.34 + (state.surging ? Math.sin(t * 22) * 0.02 : 0);   // load pulls the tip down toward the fish
      yaw = 0.18 + Math.sin(t * 0.9) * 0.03 * (0.4 + bend);
    }
    var dir = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    var tip = [GRIP[0] + dir[0] * ROD_LEN * (1 - bend * 0.12), GRIP[1] + dir[1] * ROD_LEN - bend * 0.22, GRIP[2] + dir[2] * ROD_LEN];
    var dist = phase === 'fighting' ? clamp(state.dist == null ? 1 : state.dist, 0, 1) : 1;
    var lineTo = [tip[0] + dir[0] * (2 + dist * 9), -1.4, tip[2] + dir[2] * (2 + dist * 9)];
    return {
      phase: phase, visible: phase !== 'hidden', grip: GRIP.slice(), tip: tip, bend: bend,
      crank: state.reeling ? (t * 9) % (Math.PI * 2) : 0, lineTo: lineTo,
      rodTier: state.rodTier || 1, rodName: (root.WorldFishing && root.WorldFishing.RODS[state.rodTier || 1] || {}).name || 'Hand Line'
    };
  }
  root.WorldFishingRod = { pose: pose, GRIP: GRIP, ROD_LEN: ROD_LEN };
})(typeof window !== 'undefined' ? window : globalThis);
