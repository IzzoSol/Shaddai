/* world-sit.js — SITTING. E next to a seat (sofa, bench, stool, chair) sits you down; E or any move key stands you up.
 *
 *   WorldSit.register({ id, x, y?, z, yaw, r?, floorY? })   world-space seats (any module: benches in plazas, arena stands, Hoverskate lounge...). yaw = facing (atan2(dx, dz)). y = cushion world Y, floorY = floor the sitter stands on; the player seat scan is floor-gated to ±1.5 m of that floor when either is known (no sitting through floors/stands from below).
 *   WorldSit.update(dt, playerPos, playPlayerOnce, time, U) -> drop (world units) to subtract from the camera/avatar height (host calls once a frame)
 *   WorldSit.isSeated() · WorldSit.yaw() (null when standing) · WorldSit.stand() · WorldSit.sitNearest()
 *   Interiors: seats are read straight from the walk-in interior layout (interiors v3 layoutOf) — no extra data: sofa = 2 seats, bench = 2, stool/chair = 1.
 * The host: skips movement while seated, forces the avatar facing to WorldSit.yaw(), plays the library clip Sit_Chair_Loop, and lowers the camera by the seat drop.
 */
(function () {
  'use strict';
  if (window.WorldSit) return;
  var SEATS = { sofa: { n: 2, off: 0.55 }, bench: { n: 2, off: 0.45 }, stool: { n: 1, off: 0 }, chair: { n: 1, off: 0 }, 'bar-stool': { n: 1, off: 0 } };
  var REACH_M = 1.9, DROP_M = 0.42, SEAT_FLOOR_TOL_M = 1.5, U = 7 / 1.8;
  var st = { seated: null, yaw: null, drop: 0, hintT: 0, clipT: 0, cacheId: null, cache: [], taken: {}, extra: [] };

  function pure() { return window.buildWorldInteriorsV3 && window.buildWorldInteriorsV3.pure; }
  /* v2 agent rooms (world-interiors.js): sofa seats derived from the same FURNISH plan
   * furnishRoom() builds from, so the seat points always match the visible sofas.
   * Room-local math mirrors furnishRoom: half = ROOM_W/2 - 1.5 - depth/2, side -1 faces +x. */
  function v2Seats() {
    var iv2 = window.__w3dDebug && window.__w3dDebug.interiors;
    if (!iv2 || !iv2.isInside || !iv2.isInside() || !iv2.code || !iv2.origin) return [];
    var code = iv2.code(), o = iv2.origin(); if (!code || !o) return [];
    var F = window._interiorFurnish, plan = F && F.FURNISH && F.FURNISH[code]; if (!plan) return [];
    var PM = 7 / 1.8, RW = 80, RD = 80, out = [];
    var meta = (window.SHADDAI_FURNITURE && window.SHADDAI_FURNITURE.meta) ? window.SHADDAI_FURNITURE.meta('sofa') : null;
    var d = ((meta && meta.footprint_m) ? meta.footprint_m[1] : 1) * PM;
    var half = RW / 2 - 1.5 - d / 2;
    plan.forEach(function (it, k) {
      if (it[0] !== 'sofa') return;
      var side = it[1], along = it[2], cx, cz, yaw;
      if (side === -1) { cx = -half; cz = along * RD * 0.42; yaw = Math.PI / 2; }
      else if (side === 1) { cx = half; cz = along * RD * 0.42; yaw = -Math.PI / 2; }
      else return;
      [-0.55, 0.55].forEach(function (off, s) {
        out.push({ id: 'room:' + code + ':' + k + ':' + s, x: o.x + cx, z: o.z + cz + off * PM, yaw: yaw, fx: Math.sin(yaw), fz: Math.cos(yaw), kind: 'sofa', floorY: isFinite(o.y) ? o.y : null, y: isFinite(o.y) ? o.y + 0.45 * PM : undefined, seatY: 0.45 });
      });
    });
    return out;
  }
  function interiorSeats() {
    return v3Seats().concat(v2Seats());
  }
  function v3Seats() {
    var iv = window.__interiorsV3, P = pure(); if (!iv || !P || !iv.isInside || !iv.isInside()) { st.cacheId = null; return []; }
    var b = iv.current && iv.current(); if (!b) return [];
    var cacheKey = b.id + ':' + (iv.layoutRevision ? iv.layoutRevision(b.id) : 0);   // placed furniture bumps the revision
    if (st.cacheId === cacheKey) return st.cache;
    var L = iv.layoutOf(b.id), out = [], co = Math.cos(b.rot), si = Math.sin(b.rot);
    var act = iv.active && iv.active(), floorY = (act && isFinite(act.floorY)) ? act.floorY : (isFinite(b.floorY) ? b.floorY : null);
    function yawOf(f) { var fx = f[0] * co + f[1] * si, fz = -f[0] * si + f[1] * co; return { fx: fx, fz: fz, yaw: Math.atan2(fx, fz) }; }   // room-local front -> world facing
    function frontOf(r8, q) { return (r8 & 1) ? P.rotPtA(0, 1, r8 * Math.PI / 4) : P.rotPt(0, 1, q & 3); }
    if (L && Array.isArray(L.seats)) {
      // furniture 2026-12-03: real layouts already carry exact seat points (meta offsets, r8-rotated);
      // read them directly so diagonal placements and high-end sofas seat like core furniture.
      L.seats.forEach(function (s, k) {
        var r8 = s.r8 != null ? (s.r8 & 7) : ((s.face || 0) & 3) * 2, yv = yawOf(frontOf(r8, s.face || 0)), w = P.toWorld(b, s.x, s.z);
        var sy = isFinite(s.seatY) ? s.seatY : 0.45;
        out.push({ id: b.id + ':' + (s.placementId || ('seat' + k)) + ':' + k, x: w[0], z: w[1], yaw: yv.yaw, fx: yv.fx, fz: yv.fz, kind: s.kind, placementId: s.placementId || null, floorY: floorY, y: floorY != null ? floorY + sy * U : undefined, seatY: sy });
      });
    } else if (L) L.items.forEach(function (it, k) {
      var S = SEATS[it.kind], m = P.metaFor ? P.metaFor(it.kind, window.SHADDAI_FURNITURE) : null, pts = (m && m.seat) ? m.seat : null;
      if (!pts && !S) return;
      var r8 = it.r8 != null ? (it.r8 & 7) : (it.q & 3) * 2, fine = r8 & 1, ang = r8 * Math.PI / 4, yv = yawOf(frontOf(r8, it.q));
      if (pts) pts.forEach(function (sp, s) {
        var rp = fine ? P.rotPtA(sp[0], sp[1], ang) : P.rotPt(sp[0], sp[1], it.q), w = P.toWorld(b, it.x + rp[0], it.z + rp[1]);
        var sy2 = (m && isFinite(m.seatY)) ? m.seatY : 0.45;
        out.push({ id: b.id + ':' + (it.placementId || k) + ':' + s, x: w[0], z: w[1], yaw: yv.yaw, fx: yv.fx, fz: yv.fz, kind: it.kind, placementId: it.placementId || null, floorY: floorY, y: floorY != null ? floorY + sy2 * U : undefined, seatY: sy2 });
      });
      else for (var s2 = 0; s2 < S.n; s2++) {
        var r = fine ? P.rotPtA(1, 0, ang) : P.rotPt(1, 0, it.q), off = S.n === 1 ? 0 : (s2 === 0 ? -S.off : S.off), w2 = P.toWorld(b, it.x + r[0] * off, it.z + r[1] * off);
        out.push({ id: b.id + ':' + (it.placementId || k) + ':' + s2, x: w2[0], z: w2[1], yaw: yv.yaw, fx: yv.fx, fz: yv.fz, kind: it.kind, placementId: it.placementId || null, floorY: floorY, y: floorY != null ? floorY + 0.45 * U : undefined, seatY: 0.45 });
      }
    });
    st.cacheId = cacheKey; st.cache = out; return out;
  }
  function allSeats() { return interiorSeats().concat(st.extra); }
  function seatFloorY(s) {
    if (isFinite(s.floorY)) return s.floorY;
    if (isFinite(s.y)) return s.y - (isFinite(s.seatY) ? s.seatY : 0.45) * U;   // cushion Y minus cushion height = the floor the sitter stands on
    return null;
  }
  function nearest(px, pz, py) {
    var best = null, bd = REACH_M * U, pyKnown = isFinite(py);
    allSeats().forEach(function (s) {
      if (st.taken[s.id]) return;
      var fl = seatFloorY(s);
      if (fl != null && pyKnown && Math.abs(py - fl) > SEAT_FLOOR_TOL_M * U) return;   // floor gate: no sitting through a floor/stand from another level (unknown height keeps the old contract)
      var d = Math.hypot(s.x - px, s.z - pz); if (d < bd) { bd = d; best = s; }
    });
    return best;
  }
  function pp() { return window.__w3dDebug && window.__w3dDebug.playerPos; }
  function toast(m) { if (window.Navi && window.Navi.toast) window.Navi.toast(m); else if (window.__toast) window.__toast(m); }
  function sit(s) {
    var p = pp(); if (!p || !s) return false; st.seated = s; st.yaw = s.yaw; st.taken[s.id] = true; p.x = s.x; p.z = s.z; st.clipT = 0; toast('Seated · move or [E] to stand'); return true;
  }
  function stand() {
    var s = st.seated; if (!s) return false; var p = pp(); st.seated = null; st.yaw = null; delete st.taken[s.id];
    if (p) { var fx = isFinite(s.fx) ? s.fx : Math.sin(s.yaw), fz = isFinite(s.fz) ? s.fz : Math.cos(s.yaw); var nx = s.x + fx * 1.1 * U, nz = s.z + fz * 1.1 * U; if (isFinite(nx)) p.x = nx; if (isFinite(nz)) p.z = nz; }   // a poisoned facing/seat stands the player up in place, never NaNs them
    return true;
  }
  function sitNearest() { var p = pp(); if (!p) return false; return sit(nearest(p.x, p.z, p.y)); }
  function useWins(p, s) {
    var iv = window.__interiorsV3;
    if (!iv || !iv.nearestUse) return false;
    var m = iv.nearestUse(p);
    if (!m) return false;
    if (!m.pos || !isFinite(m.pos.x) || !isFinite(m.pos.z)) return true;   // an unpositioned real prompt keeps E; positioned prompts compete by distance
    return Math.hypot(m.pos.x - p.x, m.pos.z - p.z) <= Math.hypot(s.x - p.x, s.z - p.z);
  }

  addEventListener('keydown', function (e) {
    if (/input|textarea|select/i.test(((document.activeElement || {}).tagName || ''))) return;
    if (st.seated) {
      if (e.code === 'KeyE' || e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' || e.code === 'Space' || e.code.indexOf('Arrow') === 0) { if (e.code === 'KeyE') { e.stopImmediatePropagation(); e.preventDefault(); } stand(); }
      return;
    }
    if (e.code === 'KeyE' && !e.repeat) {
      var p = pp(); if (!p) return; var s = nearest(p.x, p.z, p.y);
      // let a real use-point win (shop counter, bed, terminal) only when it is at least as close as the seat
      if (s && !useWins(p, s)) { if (sit(s)) { e.stopImmediatePropagation(); e.preventDefault(); } }
    }
  }, true);

  function update(dt, p, play, time, u) {
    dt = +dt; if (!isFinite(dt) || dt < 0) dt = 0;   // a bad frame clock freezes the sit easing/hint like the devkit frozen frame, never NaNs them
    if (isFinite(u) && u > 0 && u <= 100) U = u;   // real scale is 7/1.8; a huge finite sample would defeat the reach gate and blow the drop up, so out-of-band scales keep the last good one
    if (!isFinite(st.drop)) st.drop = 0;
    var tgt = st.seated ? DROP_M * U : 0; st.drop += (tgt - st.drop) * Math.min(1, dt * 10);
    if (st.seated && p) {
      if (!isFinite(st.seated.x) || !isFinite(st.seated.z)) { delete st.taken[st.seated.id]; st.seated = null; st.yaw = null; }   // seat poisoned under the sitter: release in place instead of pinning the player to NaN
      else {
      p.x = st.seated.x; p.z = st.seated.z;
      if (play && isFinite(time) && time >= st.clipT) { play('ual_Sit_Chair_Loop'); st.clipT = time + 0.8; }
      if (st.seated.id.indexOf('room:') === 0) { var iv2 = window.__w3dDebug && window.__w3dDebug.interiors; if (!iv2 || !iv2.isInside || !iv2.isInside()) stand(); }   // left the v2 room -> stand
      else { var iv = window.__interiorsV3; if (iv && iv.isInside && !iv.isInside() && st.seated.id.indexOf('reg:') !== 0) stand(); }   // left the v3 room (teleport / exit) -> stand
      }
    } else if (p) {
      if (!isFinite(st.hintT)) st.hintT = 0;
      st.hintT -= dt; if (st.hintT <= 0) { st.hintT = 4; var s = nearest(p.x, p.z, p.y); if (s && !useWins(p, s)) toast('[E] Sit'); }
    }
    return st.drop;
  }
  // ── AGENT sitting (2026-11-28): full-body agents walk to a seat, align, sit, stand. Player path above untouched.
  // agent = { id, body:{position:{x,y,z}, rotation:{y}}, play(name), hipSitM?, floorY? }  (hipSitM = hip height above body origin in the sit pose, metres)
  // seat  = { id, x, z, yaw, y? (cushion world Y), floorY? }  — registered seats + train/colosseum seat points both fit.
  var agents = {};
  function angLerp(a, b, t) { if (!isFinite(a)) return isFinite(b) ? b : 0; if (!isFinite(b)) return a; var d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * Math.min(1, t); }
  function sitM(v, dflt) { return (isFinite(v) && v >= 0) ? v : dflt; }   // hip/sole sit heights: a negative value would levitate the agent above the cushion
  function agentSit(agent, seat) {
    if (!agent || !agent.body || !agent.body.position || !seat) return false;
    if (!isFinite(seat.x) || !isFinite(seat.z)) return false;   // a seat without a finite place cannot be walked to; refuse before taking it
    if (!isFinite(agent.body.position.x) || !isFinite(agent.body.position.z) || !isFinite(agent.body.position.y)) return false;
    if (st.taken[seat.id]) return false;
    seat.yaw = isFinite(seat.yaw) ? seat.yaw : 0;
    var fx = Math.sin(seat.yaw), fz = Math.cos(seat.yaw);
    var floorY = isFinite(seat.floorY) ? seat.floorY : (isFinite(agent.floorY) ? agent.floorY : agent.body.position.y);
    var cushionY = isFinite(seat.y) ? seat.y : floorY + 0.45 * U;
    st.taken[seat.id] = true;
    agents[agent.id] = { agent: agent, seat: seat, phase: 'walk', t: 0, fx: fx, fz: fz, floorY: floorY,
      ax: seat.x + fx * 0.55 * U, az: seat.z + fz * 0.55 * U,
      // feet planted wins: never let the sit pose push soles under the floor (pelvis mesh covers the small hip float)
      sitY: Math.max(cushionY - sitM(agent.hipSitM, 0.52) * U, floorY - sitM(agent.soleSitM, 0.02) * U), fromY: agent.body.position.y, played: '' };
    return true;
  }
  function agentStand(id) { var a = agents[id]; if (!a || a.phase === 'rise' || a.phase === 'exit') return false; a.phase = 'rise'; a.t = 0; a.fromY = a.agent.body.position.y; return true; }
  var _fw = { x: 0, y: 0, z: 0, yaw: 0, floorY: 0 };
  function agentUpdate(dt) {
    dt = +dt; if (!isFinite(dt) || dt < 0) dt = 0;   // a bad frame clock freezes agent sitting, never NaNs or teleports a body
    Object.keys(agents).forEach(function (id) {
      var a = agents[id], b = a.agent.body, p = b.position;
      if (!isFinite(p.x) || !isFinite(p.z) || !isFinite(p.y)) {   // body poisoned mid-sit heals to its phase anchor instead of NaNing forever
        if (a.phase === 'align' || a.phase === 'seated') { p.x = a.seat.x; p.z = a.seat.z; p.y = a.sitY; }
        else { p.x = a.ax; p.z = a.az; p.y = a.floorY; }
      }
      if (!isFinite(b.rotation.y)) b.rotation.y = a.seat.yaw || 0;
      if (a.seat.follow) {   // moving seat (train): refresh seat transform, approach point and seated height before pinning
        var fw = a.seat.follow(_fw);
        if (fw && isFinite(fw.x) && isFinite(fw.z)) {
          // carry: move the body with the seat frame (translate + rotate the offset) so walk/exit happen in seat-local space
          var _fyaw = isFinite(fw.yaw) ? fw.yaw : (a._fy0 || 0);
          if (a._fx0 != null) {
            var _dy = _fyaw - a._fy0, _cd = Math.cos(_dy), _sd = Math.sin(_dy), _ox = p.x - a._fx0, _oz = p.z - a._fz0;
            p.x = fw.x + _ox * _cd + _oz * _sd; p.z = fw.z - _ox * _sd + _oz * _cd; b.rotation.y += _dy;
          }
          a._fx0 = fw.x; a._fz0 = fw.z; a._fy0 = _fyaw;
          a.seat.x = fw.x; a.seat.z = fw.z; if (isFinite(fw.y)) a.seat.y = fw.y; if (isFinite(fw.yaw)) a.seat.yaw = fw.yaw; if (isFinite(fw.floorY)) a.floorY = fw.floorY;
          a.fx = Math.sin(a.seat.yaw || 0); a.fz = Math.cos(a.seat.yaw || 0);
          a.ax = a.seat.x + a.fx * 0.55 * U; a.az = a.seat.z + a.fz * 0.55 * U;
          a.sitY = Math.max((isFinite(a.seat.y) ? a.seat.y : a.floorY + 0.45 * U) - sitM(a.agent.hipSitM, 0.52) * U, a.floorY - sitM(a.agent.soleSitM, 0.02) * U);
        }
      }
      var play = function (n) { if (a.played !== n && a.agent.play) { a.agent.play(n); a.played = n; } };
      if (a.phase === 'walk' || a.phase === 'exit') {
        var dx = a.ax - p.x, dz = a.az - p.z, d = Math.hypot(dx, dz), step = 1.4 * U * dt;
        play('walk');
        if (d <= Math.max(step, 0.05 * U)) { p.x = a.ax; p.z = a.az; a.t = 0; a.fromY = p.y; if (a.phase === 'walk') a.phase = 'align'; else { delete st.taken[a.seat.id]; delete agents[id]; play('idle'); } }
        else { p.x += dx / d * step; p.z += dz / d * step; b.rotation.y = angLerp(b.rotation.y, Math.atan2(dx, dz), dt * 8); }
      } else if (a.phase === 'align') {
        a.t += dt; play('sit');
        var k = Math.min(1, a.t / 0.45);
        p.x += (a.seat.x - p.x) * Math.min(1, dt * 8); p.z += (a.seat.z - p.z) * Math.min(1, dt * 8);
        b.rotation.y = angLerp(b.rotation.y, a.seat.yaw || 0, dt * 8);
        p.y = a.fromY + (a.sitY - a.fromY) * k;
        if (k >= 1) { p.x = a.seat.x; p.z = a.seat.z; p.y = a.sitY; b.rotation.y = a.seat.yaw || 0; a.phase = 'seated'; }
      } else if (a.phase === 'seated') {
        p.x = a.seat.x; p.z = a.seat.z; p.y = a.sitY; b.rotation.y = a.seat.yaw || 0; play('sit');
      } else if (a.phase === 'rise') {
        a.t += dt; play('idle');
        var k2 = Math.min(1, a.t / 0.4); p.y = a.fromY + (a.floorY - a.fromY) * k2;
        if (k2 >= 1) { p.y = a.floorY; a.phase = 'exit'; }
      }
    });
  }
  window.WorldSit = {
    register: function (s) { if (!s || !isFinite(s.x) || !isFinite(s.z)) return; s.yaw = isFinite(s.yaw) ? s.yaw : 0; s.id = 'reg:' + (s.id || (Math.round(s.x) + ',' + Math.round(s.z))); s.fx = Math.sin(s.yaw); s.fz = Math.cos(s.yaw); st.extra = st.extra.filter(function (q) { return q.id !== s.id; }); st.extra.push(s); },
    unregister: function (id) { if (!id) return; var t = id.indexOf('reg:') === 0 ? id : 'reg:' + id; if (st.seated && st.seated.id === t) stand(); st.extra = st.extra.filter(function (q) { return q.id !== t; }); delete st.taken[t]; },
    update: update, isSeated: function () { return !!st.seated; }, yaw: function () { return st.yaw; }, stand: stand, sitNearest: sitNearest, seats: allSeats, _state: st,
    invalidate: function () { st.cacheId = null; st.cache = []; },
    agentSit: agentSit, agentStand: agentStand, agentUpdate: agentUpdate,
    agentState: function (id) { var a = agents[id]; return a ? a.phase : null; }, _agents: agents
  };

})();
