/* world-spectate.js — cinematic spectate director + realm event feed. Pure logic + optional DOM overlay. No THREE.
 *   var sp = WorldSpectate.create({ getTargets()->[{id,name,kind,level,x,y,z,hp,maxHp,boss,alive}],
 *                                   mode?: 'live'|'replay', offset?: {dist,height},
 *                                   groundY?: (x,z)->y, getObstacles?: ()->[{x,z,r,h}], clearance?, doc? });
 *   sp.update(dt)        director framing: intensity-scaled distance/height (boss wide, combat two-shot,
 *                        follow), rule-of-thirds look offset + movement lead, terrain/obstacle collision
 *                        avoidance, smootherstep transitions on target switch — never a snap cut.
 *   sp.cycle()           next valid target (transition eased by the same director blend)
 *   sp.pushEvent(ev)     {id?, type, text, at} — validated, deduped, capped; bad rows dropped
 *   sp.events()          newest-first copy (each row carries a tile letter + tone for the feed UI)
 *   sp.targetCard()      {id,name,kind,level,hp,maxHp,hpPct,boss,state} for the watched target, or null
 *   sp.camera()          {x,y,z,lx,ly,lz,targetId,mode,label,started,frame:{framing,intensity,dist,height}}
 *   sp.setMode(m)        'live' | 'replay' — replay is labelled REPLAY everywhere it shows
 * Real data only: events come from the host's realm state; empty states stay honest.
 * Finite guards throughout: non-finite dt/positions fail closed (camera holds, event dropped). */
(function (root) {
  'use strict';
  var K_POS = 3.2, K_LOOK = 5.0, K_FRAME = 2.2, K_ANGLE = 1.6, MAX_SPEED = 150, MAX_DT = 0.1, FEED_CAP = 30, DEDUPE_S = 2;
  var DEF_DIST = 26, DEF_HEIGHT = 12, DEF_CLEAR = 6, TRANS_DUR = 1.1, TELEPORT_JUMP = 400;
  var TILES = { kill: { tile: 'K', tone: 'gold' }, spawn: { tile: 'S', tone: 'emerald' }, dragon: { tile: 'D', tone: 'violet' }, boss: { tile: 'B', tone: 'violet' } };
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clampDt(dt) { return fin(dt) ? Math.max(0, Math.min(MAX_DT, dt)) : 0; }
  function clamp01(v) { return fin(v) ? Math.max(0, Math.min(1, v)) : 0; }
  function smoother(x) { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function angLerp(a, b, t) { var d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

  function validTarget(t) {
    return !!t && t.id != null && t.id !== '' && t.alive !== false && fin(t.x) && fin(t.z) && (t.y === undefined || fin(t.y));
  }
  function isBossy(t) {
    if (!t) return false;
    if (t.boss === true) return true;
    var s = (typeof t.kind === 'string' ? t.kind : '') + ' ' + (typeof t.name === 'string' ? t.name : '');
    return /dragon|boss|golem|serpent|warden/i.test(s);
  }

  function create(o) {
    o = o || {};
    var getTargets = typeof o.getTargets === 'function' ? o.getTargets : function () { return []; };
    var groundY = typeof o.groundY === 'function' ? o.groundY : null;
    var getObstacles = typeof o.getObstacles === 'function' ? o.getObstacles : null;
    var doc = o.doc || null;
    var mode = o.mode === 'replay' ? 'replay' : 'live';
    var dist = (o.offset && fin(o.offset.dist) && o.offset.dist > 0) ? o.offset.dist : DEF_DIST;
    var height = (o.offset && fin(o.offset.height) && o.offset.height >= 0) ? o.offset.height : DEF_HEIGHT;
    var clear = fin(o.clearance) && o.clearance >= 0 ? o.clearance : DEF_CLEAR;
    var cam = { x: 0, y: height, z: dist }, look = { x: 0, y: 0, z: 0 }, targetId = null, started = false;
    var feed = [], lastById = {}, clock = 0;
    var track = {}; // id -> {x,z,hp,vx,vz,hpLoss} smoothed motion read per target
    var curDist = dist, curHeight = height, angle = 0, angleInit = false;
    var trans = null; // {t, fromCam, fromLook} smootherstep blend on target switch
    var frame = { framing: 'follow', intensity: 0, dist: dist, height: height, neighborId: null };
    var badge = null, nameEl = null, subEl = null, hpFill = null, hpText = null, stateEl = null, listEl = null, rootEl = null;

    function targets() {
      var list;
      try { list = getTargets() || []; } catch (_) { return []; }
      var out = [];
      for (var i = 0; i < list.length; i++) if (validTarget(list[i])) out.push(list[i]);
      return out;
    }
    function current(list) {
      for (var i = 0; i < list.length; i++) if (list[i].id === targetId) return list[i];
      return list.length ? list[0] : null;
    }
    function groundAt(x, z) {
      if (!groundY) return null;
      var g; try { g = groundY(x, z); } catch (_) { return null; }
      return fin(g) ? g : null;
    }
    function obstacles() {
      if (!getObstacles) return [];
      var list; try { list = getObstacles() || []; } catch (_) { return []; }
      var out = [];
      for (var i = 0; i < list.length; i++) { var b = list[i]; if (b && fin(b.x) && fin(b.z) && fin(b.r) && b.r > 0) out.push(b); }
      return out;
    }

    // Smoothed velocity + hp-loss read for one target; teleports reset the read instead of spiking it.
    function trackOf(t, dt) {
      var tr = track[t.id];
      if (!tr) { tr = track[t.id] = { x: t.x, z: t.z, hp: fin(t.hp) ? t.hp : null, vx: 0, vz: 0, hpLoss: 0 }; return tr; }
      if (dt > 0) {
        var dx = t.x - tr.x, dz = t.z - tr.z;
        if (Math.sqrt(dx * dx + dz * dz) > TELEPORT_JUMP) { tr.vx = 0; tr.vz = 0; tr.hpLoss = 0; }
        else {
          var f = 1 - Math.exp(-4 * dt);
          tr.vx += (dx / dt - tr.vx) * f; tr.vz += (dz / dt - tr.vz) * f;
          if (fin(t.hp) && tr.hp != null) { var loss = Math.max(0, (tr.hp - t.hp) / dt); tr.hpLoss += (loss - tr.hpLoss) * f; }
        }
      }
      tr.x = t.x; tr.z = t.z; if (fin(t.hp)) tr.hp = t.hp;
      return tr;
    }

    function director(t, list, dt) {
      var ty = fin(t.y) ? t.y : 0;
      var tr = trackOf(t, dt);
      var speed = Math.sqrt(tr.vx * tr.vx + tr.vz * tr.vz);
      // nearest neighbour inside combat range -> two-shot framing that keeps both in frame
      var combatR = Math.max(90, dist * 1.4), nb = null, sep = 0;
      for (var i = 0; i < list.length; i++) {
        var u = list[i]; if (u.id === t.id) continue;
        var d = Math.sqrt((u.x - t.x) * (u.x - t.x) + (u.z - t.z) * (u.z - t.z));
        if (d < combatR && (!nb || d < sep)) { nb = u; sep = d; }
      }
      var bossy = isBossy(t);
      var intensity = clamp01(speed / 60 + tr.hpLoss * 0.02 + (nb ? 0.25 : 0) + (bossy ? 0.2 : 0));
      var goalDist = dist * (bossy ? 1.9 : 1 + intensity * 0.55);
      if (nb) goalDist = Math.max(goalDist, sep * 0.85 + dist * 0.5);
      var goalHeight = height * (bossy ? 1.5 : 1 + intensity * 0.35);
      var fk = 1 - Math.exp(-K_FRAME * dt);
      curDist += (goalDist - curDist) * fk; curHeight += (goalHeight - curHeight) * fk;
      // frame centre: weighted two-shot midpoint + movement lead
      var fx = t.x + tr.vx * 0.3, fz = t.z + tr.vz * 0.3, fy = ty + 2;
      if (nb) { fx = t.x * 0.62 + nb.x * 0.38 + tr.vx * 0.15; fz = t.z * 0.62 + nb.z * 0.38 + tr.vz * 0.15; fy = ty + 2 + ((fin(nb.y) ? nb.y : ty) - ty) * 0.3; }
      // camera angle: trail movement when travelling, slow orbit when holding
      var wantAngle = speed > 4 ? Math.atan2(tr.vx, tr.vz) + Math.PI : clock * 0.05;
      if (!angleInit) { angle = wantAngle; angleInit = true; }
      else angle = angLerp(angle, wantAngle, 1 - Math.exp(-K_ANGLE * dt));
      var sa = Math.sin(angle), ca = Math.cos(angle);
      // rule-of-thirds: look sits a lateral step off the subject so it never reads dead-centre
      var lx = fx + ca * curDist * 0.14, lz = fz - sa * curDist * 0.14;
      var cx = fx + sa * curDist, cz = fz + ca * curDist, cy = fy + curHeight;
      // terrain collision: never under the ground, and pull in when the sight-line crosses a rise
      var g = groundAt(cx, cz);
      if (g != null && cy < g + clear) cy = g + clear;
      var gm = groundAt((cx + fx) / 2, (cz + fz) / 2);
      if (gm != null && gm + clear > cy) {
        var factors = [0.72, 0.52, 0.36];
        for (var k = 0; k < factors.length; k++) {
          var px = fx + sa * curDist * factors[k], pz = fz + ca * curDist * factors[k];
          var gp = groundAt(px, pz), py = fy + curHeight;
          if (gp != null && py < gp + clear) py = gp + clear;
          cx = px; cz = pz; cy = py;
          var gm2 = groundAt((cx + fx) / 2, (cz + fz) / 2);
          if (gm2 == null || gm2 + clear <= cy) break;
        }
      }
      // obstacle cylinders (buildings/props the host registers): push the camera out radially
      var obs = obstacles();
      for (var j = 0; j < obs.length; j++) {
        var b = obs[j], ox = cx - b.x, oz = cz - b.z, od = Math.sqrt(ox * ox + oz * oz), rr = b.r + 2;
        var top = fin(b.h) ? (fin(b.y) ? b.y : 0) + b.h : Infinity;
        if (od < rr && cy < top) { if (od < 0.001) { cx = b.x + rr; } else { cx = b.x + ox / od * rr; cz = b.z + oz / od * rr; } }
      }
      frame = { framing: bossy ? 'boss' : (nb ? 'combat' : 'follow'), intensity: intensity, dist: curDist, height: curHeight, neighborId: nb ? nb.id : null };
      return { x: cx, y: cy, z: cz, lx: lx, ly: fy, lz: lz };
    }

    function stepVec(v, wx, wy, wz, k, dt, cap) {
      var f = 1 - Math.exp(-k * dt);
      var dx = (wx - v.x) * f, dy = (wy - v.y) * f, dz = (wz - v.z) * f;
      if (!fin(dx) || !fin(dy) || !fin(dz)) return;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > cap && len > 0) { var s = cap / len; dx *= s; dy *= s; dz *= s; }
      if (fin(v.x + dx)) v.x += dx;
      if (fin(v.y + dy)) v.y += dy;
      if (fin(v.z + dz)) v.z += dz;
    }

    function update(dtRaw) {
      var dt = clampDt(dtRaw);
      clock += dt;
      var list = targets(), t = current(list);
      if (!t) { targetId = null; trans = null; render(); return camera(); }
      if (started && t.id !== targetId && !trans) trans = { t: 0, fromCam: { x: cam.x, y: cam.y, z: cam.z }, fromLook: { x: look.x, y: look.y, z: look.z } };
      targetId = t.id;
      var d = director(t, list, dt);
      if (!started) { cam.x = d.x; cam.y = d.y; cam.z = d.z; look.x = d.lx; look.y = d.ly; look.z = d.lz; started = true; render(); return camera(); }
      if (trans) { // smootherstep blend from the old framing into the director's new one
        trans.t += dt;
        var s = smoother(trans.t / TRANS_DUR);
        d = { x: lerp(trans.fromCam.x, d.x, s), y: lerp(trans.fromCam.y, d.y, s), z: lerp(trans.fromCam.z, d.z, s),
              lx: lerp(trans.fromLook.x, d.lx, s), ly: lerp(trans.fromLook.y, d.ly, s), lz: lerp(trans.fromLook.z, d.lz, s) };
        if (trans.t >= TRANS_DUR) trans = null;
      }
      var rem = Math.sqrt((d.x - cam.x) * (d.x - cam.x) + (d.y - cam.y) * (d.y - cam.y) + (d.z - cam.z) * (d.z - cam.z));
      var cap = dt * (MAX_SPEED + (fin(rem) ? rem * 2.5 : 0));
      stepVec(cam, d.x, d.y, d.z, K_POS, dt, cap);
      stepVec(look, d.lx, d.ly, d.lz, K_LOOK, dt, cap);
      render();
      return camera();
    }

    function cycle() {
      var list = targets();
      if (!list.length) { targetId = null; return null; }
      var idx = -1;
      for (var i = 0; i < list.length; i++) if (list[i].id === targetId) idx = i;
      targetId = list[(idx + 1) % list.length].id;
      if (started) trans = { t: 0, fromCam: { x: cam.x, y: cam.y, z: cam.z }, fromLook: { x: look.x, y: look.y, z: look.z } };
      return targetId;
    }

    function targetCard() {
      var list = targets(), t = current(list);
      if (!t) return null;
      var hp = fin(t.hp) ? t.hp : null, maxHp = fin(t.maxHp) && t.maxHp > 0 ? t.maxHp : null;
      var tr = track[t.id];
      var speed = tr ? Math.sqrt(tr.vx * tr.vx + tr.vz * tr.vz) : 0;
      return {
        id: t.id,
        name: typeof t.name === 'string' && t.name ? t.name : String(t.id),
        kind: typeof t.kind === 'string' ? t.kind : null,
        level: fin(t.level) ? t.level : null,
        hp: hp, maxHp: maxHp,
        hpPct: hp != null && maxHp != null ? Math.max(0, Math.min(100, hp / maxHp * 100)) : null,
        boss: isBossy(t),
        state: isBossy(t) ? 'BOSS' : (frame.neighborId != null ? 'IN COMBAT' : (speed > 4 ? 'MOVING' : 'HOLDING'))
      };
    }

    function pushEvent(ev) {
      if (!ev || typeof ev !== 'object') return false;
      var text = typeof ev.text === 'string' ? ev.text.trim() : '';
      var type = typeof ev.type === 'string' && ev.type ? ev.type : 'event';
      var at = fin(ev.at) ? ev.at : clock;
      if (!text) return false;
      var id = ev.id != null && ev.id !== '' ? String(ev.id) : null;
      if (id && fin(lastById[id]) && Math.abs(at - lastById[id]) < DEDUPE_S) return false;
      if (id) lastById[id] = at;
      var tt = TILES[type] || { tile: 'E', tone: 'emerald' };
      feed.unshift({ id: id, type: type, text: text.slice(0, 160), at: at, mode: mode, tile: tt.tile, tone: tt.tone });
      if (feed.length > FEED_CAP) feed.length = FEED_CAP;
      render();
      return true;
    }
    function events() { return feed.slice(); }
    function emptyText() { return mode === 'replay' ? 'REPLAY — no recorded events in this window.' : 'No realm events yet — spectating live.'; }
    function label() { return mode === 'replay' ? 'REPLAY' : 'LIVE'; }
    function setMode(m) { mode = m === 'replay' ? 'replay' : 'live'; render(); return mode; }
    function camera() {
      return { x: cam.x, y: cam.y, z: cam.z, lx: look.x, ly: look.y, lz: look.z, targetId: targetId, mode: mode, label: label(), started: started,
               frame: { framing: frame.framing, intensity: frame.intensity, dist: frame.dist, height: frame.height, neighborId: frame.neighborId } };
    }

    var TONE = { gold: '#e7b958', emerald: '#34d399', violet: '#b79cff' };
    function render() {
      if (!doc || !doc.createElement) return;
      if (!rootEl) {
        var style = doc.createElement('style');
        style.textContent = '.wspec-root{position:fixed;right:14px;top:14px;z-index:60;width:324px;max-width:88vw;pointer-events:none;color:#eafff5;font:13px/1.5 system-ui,sans-serif;background:linear-gradient(160deg,rgba(10,32,26,.92),rgba(6,18,22,.9));border:2px solid rgba(52,211,153,.85);border-radius:14px;box-shadow:0 0 0 1px rgba(231,185,88,.35) inset,0 10px 34px rgba(0,0,0,.5),0 0 22px rgba(52,211,153,.18);backdrop-filter:blur(8px);padding:12px 14px}' +
          '.wspec-root .wspec-head{display:flex;align-items:center;gap:8px;border-bottom:1px solid rgba(231,185,88,.4);padding-bottom:8px;margin-bottom:9px}' +
          '.wspec-root .wspec-dot{width:9px;height:9px;border-radius:50%;background:#34d399;box-shadow:0 0 8px #34d399}' +
          '.wspec-root .wspec-badge{font-weight:800;letter-spacing:.14em;font-size:12px}' +
          '.wspec-root .wspec-title{margin-left:auto;font-size:11px;letter-spacing:.2em;color:#9fd8c0}' +
          '.wspec-root .wspec-name{font-size:16px;font-weight:700;line-height:1.25}' +
          '.wspec-root .wspec-sub{font-size:12px;color:#b9e6d2;margin:1px 0 7px}' +
          '.wspec-root .wspec-hpwrap{height:10px;border:1px solid rgba(231,185,88,.55);border-radius:6px;overflow:hidden;background:rgba(0,0,0,.45)}' +
          '.wspec-root .wspec-hpfill{height:100%;background:linear-gradient(90deg,#34d399,#e7b958);transition:width .3s}' +
          '.wspec-root .wspec-hprow{display:flex;align-items:center;gap:8px;margin-top:5px;font-size:12px}' +
          '.wspec-root .wspec-chip{border:1px solid rgba(231,185,88,.7);color:#e7b958;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;letter-spacing:.08em}' +
          '.wspec-root .wspec-feed{margin-top:9px;border-top:1px solid rgba(52,211,153,.3);padding-top:8px}' +
          '.wspec-root .wspec-row{display:flex;gap:8px;align-items:flex-start;margin:5px 0}' +
          '.wspec-root .wspec-tile{flex:0 0 auto;width:22px;height:22px;border-radius:6px;border:1.5px solid;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;background:rgba(0,0,0,.4)}' +
          '@media (max-width:640px){.wspec-root{right:8px;left:8px;top:8px;width:auto;max-width:none;font-size:12.5px;padding:10px 11px}.wspec-root .wspec-name{font-size:15px}}';
        (doc.head || doc.documentElement).appendChild(style);
        rootEl = doc.createElement('div'); rootEl.className = 'wspec-root';
        var head = doc.createElement('div'); head.className = 'wspec-head';
        var dot = doc.createElement('span'); dot.className = 'wspec-dot'; dot.id = 'wspec-dot';
        badge = doc.createElement('span'); badge.className = 'wspec-badge';
        var title = doc.createElement('span'); title.className = 'wspec-title'; title.textContent = 'SPECTATE';
        head.appendChild(dot); head.appendChild(badge); head.appendChild(title);
        nameEl = doc.createElement('div'); nameEl.className = 'wspec-name';
        subEl = doc.createElement('div'); subEl.className = 'wspec-sub';
        var hpWrap = doc.createElement('div'); hpWrap.className = 'wspec-hpwrap';
        hpFill = doc.createElement('div'); hpFill.className = 'wspec-hpfill'; hpWrap.appendChild(hpFill);
        var hpRow = doc.createElement('div'); hpRow.className = 'wspec-hprow';
        stateEl = doc.createElement('span'); stateEl.className = 'wspec-chip';
        hpText = doc.createElement('span');
        hpRow.appendChild(stateEl); hpRow.appendChild(hpText);
        listEl = doc.createElement('div'); listEl.className = 'wspec-feed';
        rootEl.appendChild(head); rootEl.appendChild(nameEl); rootEl.appendChild(subEl);
        rootEl.appendChild(hpWrap); rootEl.appendChild(hpRow); rootEl.appendChild(listEl);
        (doc.body || doc.documentElement).appendChild(rootEl);
      }
      badge.textContent = label() + (mode === 'replay' ? ' — recorded action' : ' — spectating the realm');
      badge.style.color = mode === 'replay' ? '#e7b958' : '#5fe0a8';
      var dotEl = doc.getElementById ? doc.getElementById('wspec-dot') : null;
      if (dotEl) { dotEl.style.background = mode === 'replay' ? '#e7b958' : '#34d399'; dotEl.style.boxShadow = '0 0 8px ' + (mode === 'replay' ? '#e7b958' : '#34d399'); }
      var card = targetCard();
      if (card) {
        nameEl.textContent = card.name;
        subEl.textContent = (card.kind ? card.kind.replace(/_/g, ' ') : 'realm target') + (card.level != null ? ' · Lv ' + card.level : '') + ' · ' + frame.framing + ' framing';
        hpFill.style.width = (card.hpPct != null ? card.hpPct : 100) + '%';
        hpFill.style.background = card.hpPct != null && card.hpPct < 30 ? 'linear-gradient(90deg,#e0654f,#e7b958)' : '';
        stateEl.textContent = card.state;
        hpText.textContent = card.hp != null ? ('HP ' + Math.round(card.hp) + (card.maxHp != null ? ' / ' + Math.round(card.maxHp) : '')) : 'HP —';
      } else {
        nameEl.textContent = 'No live target in view';
        subEl.textContent = 'waiting for realm action';
        hpFill.style.width = '0%'; stateEl.textContent = 'IDLE'; hpText.textContent = '';
      }
      listEl.textContent = '';
      if (!feed.length) { listEl.textContent = emptyText(); return; }
      for (var i = 0; i < Math.min(feed.length, 8); i++) {
        var row = doc.createElement('div'); row.className = 'wspec-row';
        var tile = doc.createElement('span'); tile.className = 'wspec-tile';
        tile.textContent = feed[i].tile || 'E';
        tile.style.borderColor = TONE[feed[i].tone] || TONE.emerald;
        tile.style.color = TONE[feed[i].tone] || TONE.emerald;
        var txt = doc.createElement('span'); txt.textContent = feed[i].text;
        row.appendChild(tile); row.appendChild(txt);
        listEl.appendChild(row);
      }
    }

    return { update: update, cycle: cycle, pushEvent: pushEvent, events: events, emptyText: emptyText, setMode: setMode, camera: camera, label: label, targetCard: targetCard, FEED_CAP: FEED_CAP, MAX_SPEED: MAX_SPEED };
  }

  var api = { create: create, FEED_CAP: FEED_CAP, MAX_SPEED: MAX_SPEED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldSpectate = api;

  /* Browser boot: ?spectate=1 drives the realm camera from live mob targets with the director
     framing above; terrain height comes from the host's own terrain probe so the camera never
     sinks through a rise. Events are real mob/dragon host events only. */
  if (typeof window !== 'undefined' && typeof location !== 'undefined' && /[?&]spectate=1\b/.test(location.search)) {
    var boot = function () {
      var dbg = window.__w3dDebug;
      if (!dbg || !dbg.camera || !window.__mobs || typeof window.__mobs.targets !== 'function') { setTimeout(boot, 500); return; }
      var terrain = dbg.terrainV4 || dbg.terrain || null;
      var sp = create({
        getTargets: function () { try { return window.__mobs.targets(); } catch (_) { return []; } },
        groundY: terrain && typeof terrain.heightAt === 'function' ? function (x, z) { try { return terrain.heightAt(x, z); } catch (_) { return null; } } : null,
        offset: { dist: 110, height: 48 }, clearance: 12,
        doc: document
      });
      window.__spectate = sp;
      try {
        window.__mobs.on('kill', function (e) { sp.pushEvent({ id: 'kill:' + (e && e.key || ''), type: 'kill', text: ((e && e.name) || 'A foe') + ' felled in the realm' }); });
        window.__mobs.on('spawn', function (e) { sp.pushEvent({ id: 'spawn:' + (e && e.key || ''), type: 'spawn', text: ((e && e.name) || 'Something') + ' stirs in the realm' }); });
      } catch (_) { }
      try {
        if (window.__dragons && window.__dragons.on) {
          window.__dragons.on('wake', function (e) { sp.pushEvent({ type: 'dragon', text: ((e && e.name) || 'A dragon') + ' wakes' }); });
          window.__dragons.on('defeated', function (e) { sp.pushEvent({ type: 'dragon', text: ((e && e.name) || 'The dragon') + ' bows' }); });
        }
      } catch (_) { }
      document.addEventListener('keydown', function (e) { if (e && (e.key === 'Tab' || e.key === 'n')) { sp.cycle(); if (e.key === 'Tab') e.preventDefault(); } });
      var last = performance.now();
      var frameFn = function (now) {
        var dt = (now - last) / 1000; last = now;
        var c = sp.update(dt);
        if (c.started) { dbg.camera.position.set(c.x, c.y, c.z); dbg.camera.lookAt(c.lx, c.ly, c.lz); }
        requestAnimationFrame(frameFn);
      };
      requestAnimationFrame(frameFn);
    };
    boot();
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
