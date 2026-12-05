/* world-reef-access.js — above-ground reef support surfaces (2026-12-03).
 * Pure surface math for the reef cities' walkable decks: flat spans, water ramps,
 * hub/station deck discs, reef home/dome floor discs, shop floor OBBs and the short
 * door corridors that bridge the front walkway to each raised home floor.
 * The host (world-main.js reefWalk) builds descriptors from the placed spans/ramps
 * and the reef layout, then registers surfaceAt() as a terrain ride extra.
 * All coordinates are world units. UMD: window.WorldReefAccess or module.exports. */
(function (root) {
  'use strict';

  // Shell measurements mirrored from world-reef-interiors.js (WALLS + TYPES.floorTop);
  // world-reef-access.test.cjs pins the two modules to the same values.
  var FLOORS = {
    home: { R: 10.7, floorTop: 0.3 },
    dome: { R: 11.5, floorTop: 0.75 },
    shop: { hx: 1.6, front: 1.25, back: 2.9, floorTop: 0.15 }
  };

  // Harbour measurements from the shipped GLBs: the harbour house footprint is
  // 24 x 24 m (spans meet it at deck height); the pier deck top sits 1.6 m over
  // the water, 105.6 m long and 16 m deep, centred 4.5 m hub-side of the pier
  // origin. The host registers both as support surfaces.
  var HARBOUR = {
    houseSpan: 24,
    pier: { hx: 52.8, hz: 8, centreZ: -230.5, deckTop: 1.6 }
  };

  function finite(n) { return typeof n === 'number' && isFinite(n); }
  function pos(n) { return finite(n) && n > 0; }

  function framed(kind, x, z, rot, len, w, y0, y1) {
    if (!finite(x) || !finite(z) || !finite(rot) || !pos(len) || !pos(w) || !finite(y0) || !finite(y1)) return null;
    return { kind: kind, x: x, z: z, rot: rot, c: Math.cos(rot), s: Math.sin(rot), len: len, w: w, y0: y0, y1: y1 };
  }
  function segment(x, z, rot, len, w, y) { return framed('segment', x, z, rot, len, w, y, y); }
  function ramp(x, z, rot, len, w, y0, y1) { return framed('ramp', x, z, rot, len, w, y0, y1); }
  function disc(x, z, r, y) {
    if (!finite(x) || !finite(z) || !pos(r) || !finite(y)) return null;
    return { kind: 'disc', x: x, z: z, r: r, y: y };
  }
  function obb(x, z, hx, hz, rot, y) {
    if (!finite(x) || !finite(z) || !pos(hx) || !pos(hz) || !finite(rot) || !finite(y)) return null;
    return { kind: 'obb', x: x, z: z, hx: hx, hz: hz, rot: rot, c: Math.cos(rot), s: Math.sin(rot), y: y };
  }

  // Door corridor: from the front-walkway centreline (13 m from the building centre)
  // to 1 m inside the shell radius, rising deck -> floor top. The host centres it on
  // the door radial; slope stays far under the controller's 42 deg walkable limit.
  function doorCorridor(type, U, deckY) {
    var f = FLOORS[type];
    if (!f || !f.R || !pos(U) || !finite(deckY)) return null;
    var outerR = 13, innerR = f.R - 1, runM = outerR - innerR;
    return {
      len: runM * U, w: 2.6 * U, y0: deckY, y1: deckY + f.floorTop * U,
      rise: f.floorTop, slopeDeg: Math.atan2(f.floorTop, runM) * 180 / Math.PI,
      innerR: innerR, outerR: outerR
    };
  }

  function surfaceY(s, x, z) {
    if (!s) return null;
    var dx = x - s.x, dz = z - s.z;
    if (s.kind === 'disc') return (dx * dx + dz * dz <= s.r * s.r) ? s.y : null;
    var u = dx * s.c - dz * s.s, v = dx * s.s + dz * s.c;
    if (s.kind === 'obb') return (Math.abs(u) <= s.hx && Math.abs(v) <= s.hz) ? s.y : null;
    if (s.kind === 'segment' || s.kind === 'ramp') {
      if (Math.abs(u) > s.len / 2 || Math.abs(v) > s.w / 2) return null;
      return s.y0 + (u / s.len + 0.5) * (s.y1 - s.y0);
    }
    return null;
  }

  // Highest matching support height at (x,z), or null when no reef surface is underfoot.
  function surfaceAt(list, x, z) {
    if (!list || !finite(x) || !finite(z)) return null;
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var y = surfaceY(list[i], x, z);
      if (y !== null && finite(y) && (best === null || y > best)) best = y;
    }
    return best;
  }

  // Both reef cities: 22 spans/city (4 spokes + 4 rows + 4 ring + 4 station + 4 shop
  // + 2 harbour), ramps 8 (A: 3 station + 4 set + 1 harbour) + 4 (B: 3 station +
  // 1 harbour) — the harbour stations get no station ramp: it ran through the
  // harbour house and its surface was fully masked by the harbour deck, while the
  // gangway + pier is that station's water access. 1 hub + 4 stations per city,
  // 12 building floors + 8 door corridors + 2 harbour surfaces (house crossing +
  // pier deck) per city.
  function layoutCounts() {
    return { spans: 44, ramps: 12, hubs: 2, stations: 8, floors: 24, corridors: 16, harbours: 4, total: 110 };
  }

  var api = {
    FLOORS: FLOORS, HARBOUR: HARBOUR, segment: segment, ramp: ramp, disc: disc, obb: obb,
    doorCorridor: doorCorridor, surfaceAt: surfaceAt, layoutCounts: layoutCounts
  };
  root.WorldReefAccess = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
