/* world-spawn-points.js — safe spawn/respawn point resolver (2026-11-30).
 *
 * One place for the rule every spawn point should obey: grounded on the terrain
 * (or on an explicit floor/deck), clear of solid colliders, off steep slopes,
 * outside enemy-camp aggro range, and facing a useful target.
 *
 * Classic script. Loads after world-collision.js and before world-main.js.
 * Pure helpers are exported for Node tests (same pattern as world-goto.js).
 *
 *   WorldSpawnPoints.resolve(candidate, opts?) -> { x, z, y, groundY, yaw, ok, clear, campM, slope, movedM, score }
 *     candidate: { x, z, y?, yMode?: 'floor', yaw?, face?: {x,z}, allowWater? }
 *     opts: { heightAt?, collides?, boxes?, camps?, waterHeightAt?, minCampM?, maxSlope?, searchM?, clearRadiusM?, liftU? }
 *   WorldSpawnPoints.stationSpawn(station, opts?) -> resolved spawn on the city side of a station, facing it
 *   WorldSpawnPoints.realmSpawns(layout, opts?) -> [{ id, realm, stationId, name, x, z, y, yaw, ok, ... }]
 *   WorldSpawnPoints.spawnForRealm(layout, realm, opts?) -> one realm spawn (or null)
 *   WorldSpawnPoints.doorSpawn(desc) -> { door, inside, outside } for home/building descriptors
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;
  var DEFAULT_SEARCH_M = [0, 1.5, 3, 5, 8, 12, 18, 26];
  var DEFAULT_MIN_CAMP_M = 55;   // mob aggro is ~40 m (night/pack multipliers included in the buffer)
  var DEFAULT_MAX_SLOPE = 0.55;  // rise/run; steeper than this reads as a wall, not a spawn floor

  function finite(v) { return typeof v === 'number' && isFinite(v); }
  function yawTo(x, z, tx, tz) { return Math.atan2(tx - x, tz - z); }   // forward = (sin yaw, cos yaw)
  function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

  // Same rotated-box test as world-collision.js / world-goto.js.
  function pointInBox(x, z, b) {
    if (!b || !(b.hx > 0) || !(b.hz > 0)) return false;
    var dx = x - b.x, dz = z - b.z, rot = b.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
    var lx = dx * c - dz * s, lz = dx * s + dz * c;
    return Math.abs(lx) < b.hx && Math.abs(lz) < b.hz;
  }

  function heightFn(opts) {
    if (opts && typeof opts.heightAt === 'function') return opts.heightAt;
    if (root && typeof root.WORLD_HEIGHT_AT === 'function') return root.WORLD_HEIGHT_AT;
    var d = root && root.__w3dDebug, t = d && (d.terrainV4 || d.terrain);
    return t && typeof t.heightAt === 'function' ? function (x, z) { return t.heightAt(x, z); } : null;
  }
  function collidesFn(opts) {
    if (opts && typeof opts.collides === 'function') return opts.collides;
    if (root && typeof root.WORLD_COLLIDES === 'function') return root.WORLD_COLLIDES;
    if (opts && Array.isArray(opts.boxes)) {
      var boxes = opts.boxes;
      return function (x, z) { for (var i = 0; i < boxes.length; i++) if (pointInBox(x, z, boxes[i])) return true; return false; };
    }
    return null;
  }
  function campsList(opts) {
    var c = opts && opts.camps;
    if (typeof c === 'function') { try { c = c(); } catch (e) { c = null; } }
    if (Array.isArray(c)) return c;
    var m = root && (root.__mobs || (root.__w3dDebug && root.__w3dDebug.mobs));
    try { return m && typeof m.camps === 'function' ? m.camps() : []; } catch (e) { return []; }
  }
  function clearAt(x, z, opts) {
    var c = collidesFn(opts || {});
    if (!c) return true;
    try {
      if (c(x, z)) return false;
      var r = ((opts && opts.clearRadiusM != null) ? opts.clearRadiusM : 0.65) * U;
      if (r > 0) {
        if (c(x + r, z) || c(x - r, z) || c(x, z + r) || c(x, z - r)) return false;
      }
      return true;
    } catch (e) { return true; }
  }
  function campDistanceM(x, z, camps) {
    var best = Infinity;
    for (var i = 0; i < camps.length; i++) {
      var c = camps[i]; if (!c || !finite(c.x) || !finite(c.z)) continue;
      var d = Math.hypot(x - c.x, z - c.z) / U;
      if (d < best) best = d;
    }
    return best;
  }
  function slopeAt(x, z, hf) {
    if (!hf) return 0;
    try {
      var d = U;   // 1 m sample step
      var gx = (hf(x + d, z) - hf(x - d, z)) / (2 * d);
      var gz = (hf(x, z + d) - hf(x, z - d)) / (2 * d);
      var s = Math.hypot(gx, gz);
      return isFinite(s) ? s : 0;
    } catch (e) { return 0; }
  }
  function evaluate(x, z, cand, opts) {
    opts = opts || {};
    var hf = heightFn(opts);
    var floor = cand.yMode === 'floor' && finite(cand.y);
    var gy = null;
    if (hf) { try { gy = hf(x, z); } catch (e) { gy = null; } }
    var groundY = finite(gy) ? gy : null;
    var y = floor ? cand.y : (groundY != null ? groundY + (opts.liftU == null ? 0.1 : opts.liftU) : (finite(cand.y) ? cand.y : 0));
    var clear = clearAt(x, z, opts);
    var campM = campDistanceM(x, z, campsList(opts));
    var slope = floor ? 0 : slopeAt(x, z, hf);
    var waterBad = false;
    if (!floor && !cand.allowWater && typeof opts.waterHeightAt === 'function') {
      try { var wy = opts.waterHeightAt(x, z); if (finite(wy) && y < wy - 0.2) waterBad = true; } catch (e) {}
    }
    var minCamp = opts.minCampM == null ? DEFAULT_MIN_CAMP_M : opts.minCampM;
    var maxSlope = opts.maxSlope == null ? DEFAULT_MAX_SLOPE : opts.maxSlope;
    var ok = clear && campM >= minCamp && slope <= maxSlope && !waterBad;
    var movedM = Math.hypot(x - cand.x, z - cand.z) / U;
    var score = movedM + (clear ? 0 : 1000) + Math.max(0, minCamp - campM) * 2 + Math.max(0, slope - maxSlope) * 100 + slope * 4 + (waterBad ? 500 : 0);
    return { x: x, z: z, y: y, groundY: groundY, clear: clear, campM: campM, slope: slope, waterBad: waterBad, ok: ok, movedM: movedM, score: score };
  }
  function finish(ev, cand) {
    ev.yaw = cand.face ? yawTo(ev.x, ev.z, cand.face.x, cand.face.z) : (finite(cand.yaw) ? cand.yaw : 0);
    ev.face = cand.face || null;
    ev.kind = cand.kind || null;
    return ev;
  }
  function resolve(candidate, opts) {
    opts = opts || {}; candidate = candidate || {};
    var cand = { x: +candidate.x || 0, z: +candidate.z || 0, y: candidate.y, yMode: candidate.yMode, yaw: candidate.yaw, face: candidate.face || null, allowWater: !!candidate.allowWater, kind: candidate.kind || null };
    var radii = Array.isArray(opts.searchM) && opts.searchM.length ? opts.searchM : DEFAULT_SEARCH_M;
    var preferred = cand.face ? Math.atan2(cand.x - cand.face.x, cand.z - cand.face.z) : (finite(cand.yaw) ? cand.yaw + Math.PI : 0);
    var bearings = [];
    for (var i = 0; i < 16; i++) bearings.push(i * Math.PI / 8);
    bearings.sort(function (a, b) { return Math.abs(wrapAngle(a - preferred)) - Math.abs(wrapAngle(b - preferred)); });
    var best = null;
    for (var ri = 0; ri < radii.length; ri++) {
      var rM = radii[ri];
      if (rM === 0) {
        var ev0 = evaluate(cand.x, cand.z, cand, opts);
        if (ev0.ok) return finish(ev0, cand);
        best = ev0;
        continue;
      }
      for (var bi = 0; bi < bearings.length; bi++) {
        var b = bearings[bi], r = rM * U;
        var ev = evaluate(cand.x + Math.sin(b) * r, cand.z + Math.cos(b) * r, cand, opts);
        if (ev.ok) return finish(ev, cand);
        if (!best || ev.score < best.score) best = ev;
      }
    }
    return finish(best || evaluate(cand.x, cand.z, cand, opts), cand);
  }
  function apply(player, resolved) {
    if (!player || !resolved) return resolved;
    player.x = resolved.x; player.z = resolved.z;
    if (finite(resolved.y)) player.y = resolved.y;
    player.__spawnYaw = resolved.yaw;
    return resolved;
  }
  function stationPos(st) {
    if (!st) return null;
    if (Array.isArray(st.pos)) return { x: +st.pos[0] || 0, z: +st.pos[1] || 0 };
    if (finite(st.x) && finite(st.z)) return { x: st.x, z: st.z };
    return null;
  }
  function stationSpawn(station, opts) {
    opts = opts || {};
    var p = stationPos(station); if (!p) return null;
    var len = Math.hypot(p.x, p.z), off = (opts.offsetM == null ? 20 : opts.offsetM) * U;
    var cand = len > 1
      ? { x: p.x - (p.x / len) * off, z: p.z - (p.z / len) * off, face: p, kind: 'station' }
      : { x: p.x, z: p.z + off, face: p, kind: 'station' };
    var out = resolve(cand, opts);
    out.stationId = station.id || null; out.realm = station.realm || null; out.name = station.name || station.id || 'Station';
    return out;
  }
  function realmSpawns(layout, opts) {
    var out = [], L = layout || (root && root.WORLD_LAYOUT) || {};
    if (Array.isArray(L.spawn)) {
      var g = resolve({ x: L.spawn[0] || 0, z: L.spawn[2] || 0, face: { x: 0, z: 0 }, kind: 'realm' }, opts || {});
      g.id = 'realm:grid'; g.realm = 'grid'; g.stationId = 'central'; g.name = 'The Grid';
      out.push(g);
    }
    (L.stations || []).forEach(function (st) {
      if (!st || !st.realm || st.realm === 'grid') return;
      var s = stationSpawn(st, opts || {}); if (!s) return;
      s.id = 'realm:' + st.realm;
      out.push(s);
    });
    return out;
  }
  function spawnForRealm(layout, realm, opts) {
    var list = realmSpawns(layout, opts || {});
    for (var i = 0; i < list.length; i++) if (list[i].realm === realm || list[i].stationId === realm) return list[i];
    return null;
  }
  function doorSpawn(desc) {
    desc = desc || {};
    var cx = finite(desc.cx) ? desc.cx : (+desc.x || 0);
    var cz = finite(desc.cz) ? desc.cz : (+desc.z || 0);
    var rot = finite(desc.rot) ? desc.rot : (finite(desc.yaw) ? desc.yaw : 0);
    var W = finite(desc.w) ? desc.w : (Array.isArray(desc.size) ? desc.size[0] : 10);
    var D = finite(desc.d) ? desc.d : (Array.isArray(desc.size) ? desc.size[1] : 10);
    var doorX = finite(desc.doorX) ? desc.doorX : 0;
    var floorY = finite(desc.floorY) ? desc.floorY : (finite(desc.y) ? desc.y : null);
    function toWorld(a, c) { var co = Math.cos(rot), si = Math.sin(rot); return { x: cx + (a * co + c * si) * U, z: cz + (-a * si + c * co) * U }; }
    var door = toWorld(doorX, D / 2);
    var inside = toWorld(doorX, D / 2 - 1.4);
    var outside = toWorld(doorX, D / 2 + 1.8);
    return {
      door: { x: door.x, z: door.z, y: floorY },
      inside: { x: inside.x, z: inside.z, y: floorY, yMode: floorY != null ? 'floor' : null, yaw: rot + Math.PI, face: { x: cx, z: cz } },
      outside: { x: outside.x, z: outside.z, y: floorY, yMode: floorY != null ? 'floor' : null, yaw: rot, face: { x: cx, z: cz } }
    };
  }

  var API = {
    U: U, DEFAULT_SEARCH_M: DEFAULT_SEARCH_M, DEFAULT_MIN_CAMP_M: DEFAULT_MIN_CAMP_M, DEFAULT_MAX_SLOPE: DEFAULT_MAX_SLOPE,
    yawTo: yawTo, pointInBox: pointInBox, clearAt: clearAt, campDistanceM: campDistanceM, slopeAt: slopeAt,
    evaluate: evaluate, resolve: resolve, apply: apply,
    stationSpawn: stationSpawn, realmSpawns: realmSpawns, spawnForRealm: spawnForRealm, doorSpawn: doorSpawn
  };
  if (root) root.WorldSpawnPoints = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
