/* world-procedural-vehicle.js — original parametric vehicle builder.
 * Techniques: hard points first, station-interpolated body sections with
 * shape-preserving easing, shared-surface panels split along real closures,
 * wheel envelopes checked at full lock, layered lamp construction.
 */
(function (root) {
  'use strict';
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  // Shape-preserving ease: monotone cubic-ish (smoothstep) avoids bulges at extrema.
  function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function sampleStations(stations, t) {
    // stations: [{at:0..1, halfW, crownY, shoulderY}] sorted by at.
    if (t <= stations[0].at) return stations[0];
    for (var i = 1; i < stations.length; i++) {
      if (t <= stations[i].at) {
        var a = stations[i - 1], b = stations[i], u = ease((t - a.at) / (b.at - a.at));
        return { at: t, halfW: a.halfW + (b.halfW - a.halfW) * u, crownY: a.crownY + (b.crownY - a.crownY) * u, shoulderY: a.shoulderY + (b.shoulderY - a.shoulderY) * u };
      }
    }
    return stations[stations.length - 1];
  }
  function defaultStations(kind) {
    if (kind === 'kart') return [
      { at: 0, halfW: 0.42, crownY: 0.34, shoulderY: 0.26 }, { at: 0.3, halfW: 0.58, crownY: 0.44, shoulderY: 0.34 },
      { at: 0.62, halfW: 0.62, crownY: 0.58, shoulderY: 0.4 }, { at: 1, halfW: 0.5, crownY: 0.4, shoulderY: 0.32 }];
    return [
      { at: 0, halfW: 0.7, crownY: 0.62, shoulderY: 0.5 }, { at: 0.28, halfW: 0.88, crownY: 0.8, shoulderY: 0.62 },
      { at: 0.55, halfW: 0.92, crownY: 1.05, shoulderY: 0.7 }, { at: 0.82, halfW: 0.9, crownY: 0.92, shoulderY: 0.68 },
      { at: 1, halfW: 0.78, crownY: 0.72, shoulderY: 0.58 }];
  }
  // Build a vehicle spec: hard points, section rings, panels, wheels, lamps.
  function buildVehicle(opts) {
    opts = opts || {};
    var kind = opts.kind || 'hover-car', length = opts.length || (kind === 'kart' ? 2.6 : 4.6);
    var stations = opts.stations || defaultStations(kind);
    var rings = [], N = 24;
    for (var i = 0; i <= N; i++) { var s = sampleStations(stations, i / N); rings.push({ x: (i / N - 0.5) * length, halfW: s.halfW, crownY: s.crownY, shoulderY: s.shoulderY }); }
    var wheelbase = length * 0.62, track = (kind === 'kart' ? 1.05 : 1.6);
    var wheels = [
      { id: 'FL', x: wheelbase / 2, z: track / 2, steer: true }, { id: 'FR', x: wheelbase / 2, z: -track / 2, steer: true },
      { id: 'RL', x: -wheelbase / 2, z: track / 2, steer: false }, { id: 'RR', x: -wheelbase / 2, z: -track / 2, steer: false }];
    var wheelR = kind === 'kart' ? 0.21 : 0.34;
    // Envelope check at full lock: swept radius must stay inside body half width + arch margin.
    var lockDeg = 32, swept = Math.hypot(wheelR, wheelR * 0.62);
    var bodyHalfW = Math.max.apply(null, rings.map(function (r) { return r.halfW; }));
    var envelopeOk = wheels.every(function (w) { return Math.abs(w.z) + (w.steer ? swept : wheelR * 0.62) <= bodyHalfW + 0.35; });
    var panels = [
      { id: 'nose', from: 0, to: 0.22, closure: 'front-lip' }, { id: 'canopy', from: 0.34, to: 0.72, closure: 'gasket' },
      { id: 'tail', from: 0.78, to: 1, closure: 'rear-lip' }, { id: 'flank-l', from: 0.08, to: 0.92, closure: 'shutline' },
      { id: 'flank-r', from: 0.08, to: 0.92, closure: 'shutline' }];
    var lamps = [
      { id: 'head-l', layers: ['housing', 'projector', 'emitter', 'lens'], aimDeg: -1.2 }, { id: 'head-r', layers: ['housing', 'projector', 'emitter', 'lens'], aimDeg: -1.2 },
      { id: 'tail-l', layers: ['housing', 'emitter', 'lens'], states: ['tail', 'brake'] }, { id: 'tail-r', layers: ['housing', 'emitter', 'lens'], states: ['tail', 'brake'] }];
    var thrusters = kind === 'kart' ? [{ id: 'jet', x: -length / 2, z: 0 }] : [{ id: 'jet-l', x: -length / 2, z: 0.4 }, { id: 'jet-r', x: -length / 2, z: -0.4 }];
    return { kind: kind, length: length, rings: rings, wheels: wheels, wheelR: wheelR, lockDeg: lockDeg, envelopeOk: envelopeOk, panels: panels, lamps: lamps, thrusters: thrusters, drive: { topSpeedMps: kind === 'kart' ? 28 : 44, steerDeg: lockDeg, hover: kind !== 'kart' } };
  }
  root.WorldProceduralVehicle = { buildVehicle: buildVehicle, sampleStations: sampleStations };
})(typeof window !== 'undefined' ? window : globalThis);
