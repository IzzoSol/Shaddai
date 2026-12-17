/* world-lockon.js — lock-on targeting for PvP/fights. Pure logic + optional DOM overlay. No THREE.
 *   var lk = WorldLockOn.create({ getPlayer()->{x,z,yaw}, getTargets()->[{id,name,x,y,z,hp,maxHp,alive}],
 *                                 project(x,y,z)->{x,y,on}, canLock()->bool, onChange?(target|null), doc? });
 *   lk.toggle() lock best / release      lk.cycle() next target      lk.release()
 *   lk.update(dt)                         auto-release + overlay + felled timer
 *   lk.yawAssist(currentYaw, dt) -> yaw DELTA (host ADDS it; never overwrite). Yaw convention: forward = (sin yaw, cos yaw).
 *   lk.pitchAssist(currentPitch, dt) -> pitch DELTA (host ADDS it, then clamps). Needs getPlayer().y + target.y; 0 without them. Pitch: + = up.
 *   lk.felled(name, id?)                  gold "ENEMY FELLED" card, once per id, 1.6 s hold then fade
 *   lk.target() · lk.isLocked() · lk.state()
 * Lock acquire range 18 m, release hysteresis 20 m. Damping k=4. */
(function (root) {
  'use strict';
  var RANGE = 18, RELEASE = 20, K = 4, HOLD = 1.6, FADE = 0.4;
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  // modulo wrap: the old subtract-loop hung forever on ±Infinity and for ~1e11 turns on huge finite yaw.
  // Identical to the loop for |a| <= 2PI (the bearing-minus-yaw range); non-finite reads NaN so callers fail closed.
  function wrap(a) {
    if (!fin(a)) return NaN;
    a = a % (2 * Math.PI);
    if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI;
    return a + 0; // -0 -> 0
  }
  function hpPct(t) { var r = t.hp / (t.maxHp || 1); return fin(r) ? Math.max(0, Math.min(100, Math.round(r * 100))) : 0; }

  function create(o) {
    o = o || {};
    var range = (fin(o.range) && o.range > 0) ? o.range : RANGE, rel = (fin(o.release) && o.release > 0) ? o.release : RELEASE;   // lane05r: was `release`, which shadowed release() below — lk.release exported the number, not the function; non-finite/non-positive options read the standard ranges
    var doc = o.doc || null, lockedId = null, lastTarget = null, clock = 0;
    var felledSeen = {}, card = null, cardT0 = -1, cardOp = -1;
    var plate = null, bar = null, ghostBar = null, nameEl = null, hpEl = null, reticle = null;
    var cache = { px: null, py: null, op: -1, hp: -1, hpRaw: -1, name: null, tid: null, ghost: null, ghostShown: -1, ghostAt: 0, flashUntil: 0, flash: -1, low: -1, rx: null, ry: null, rop: -1, rstate: null, rscale: -1 };

    /* lockon-all 2026-12-05: fail closed on every non-enemy state — a target locks only with a real
       id, finite position, finite positive hp/maxHp, alive not false, and no friendly/non-enemy flag.
       NaN hp used to read as alive (NaN <= 0 is false) and a NaN position kept a stale lock; neither locks now. */
    function alive(t) {
      return !!t && t.id != null && t.id !== '' && t.alive !== false && t.enemy !== false && t.friendly !== true &&
        fin(t.x) && fin(t.z) && (t.y === undefined || fin(t.y)) && fin(t.hp) && fin(t.maxHp) && t.hp > 0 && t.maxHp > 0;
    }
    function dist(p, t) { var dx = t.x - p.x, dz = t.z - p.z; return Math.sqrt(dx * dx + dz * dz); }
    function bearing(p, t) { return Math.atan2(t.x - p.x, t.z - p.z); }
    function find(id) {
      var a = (o.getTargets && o.getTargets()) || [];
      for (var i = 0; i < a.length; i++) if (a[i] && a[i].id === id) return a[i];
      return null;
    }
    function candidates(range) {
      var p = o.getPlayer(), a = o.getTargets() || [], out = [], seen = {};
      for (var i = 0; i < a.length; i++) {
        var t = a[i]; if (!alive(t)) continue;
        if (seen[t.id]) continue; seen[t.id] = 1; // lockon-all: one entry per enemy id across merged feeds
        var d = dist(p, t); if (!(d <= range)) continue; // NaN distance fails closed (d > range read false)
        var ang = Math.abs(wrap(bearing(p, t) - p.yaw));
        if (!fin(ang)) continue; // NaN yaw/bearing never acquires
        out.push({ t: t, score: d + ang * 6, d: d }); // angle penalty: 1 rad ~ 6 m
      }
      out.sort(function (x, y) { return x.score - y.score; });
      return out;
    }
    function losOk(c) {
      if (!o.lineOfSight) return true;
      try { return !!o.lineOfSight(c.t); } catch (e) { return false; } // lockon-all: optional host occlusion raycast; absent = frustum-only
    }
    function visible(c) {
      if (!losOk(c)) return false;
      if (!o.project) return true;
      try { var s = o.project(c.t.x, c.t.y, c.t.z); return !!(s && s.on); } catch (e) { return false; }
    }
    function visibleFirst(list) {
      var vis = list.filter(visible);
      return vis.length ? vis : list;
    }
    function dampK(diff) { return K + Math.min(3, Math.abs(diff) * 1.5); }
    function set(t) {
      var id = t ? t.id : null; if (id === lockedId) return;
      lockedId = id; lastTarget = t || null;
      if (o.onChange) o.onChange(t || null);
    }
    function allowed() { return !o.canLock || !!o.canLock(); }
    /* lockon-all 2026-12-05: on death/vanish the lock transfers to the next valid enemy (visible-first,
       best score) instead of dropping to nothing; range/canLock breaks still release cleanly. */
    function transfer(fromId) {
      if (!allowed()) { set(null); return null; }
      var c = visibleFirst(candidates(range).filter(function (x) { return String(x.t.id) !== String(fromId); }));
      set(c.length ? c[0].t : null);
      return c.length ? c[0].t : null;
    }

    function toggle() {
      if (lockedId !== null) { set(null); return null; }
      if (!allowed()) return null;
      var c = visibleFirst(candidates(range)); if (!c.length) return null;
      set(c[0].t); return c[0].t;
    }
    function cycle(dir) {
      dir = dir < 0 ? -1 : 1;
      if (!allowed()) return null;
      var c = candidates(range); if (!c.length) return null;
      if (lockedId === null) { c = visibleFirst(c); set(c[0].t); return c[0].t; }
      var cur0 = find(lockedId); if (!cur0 || !alive(cur0)) return transfer(lockedId); // switching after a death hands on, never keeps a corpse
      // lane05r: the locked target may sit in the hysteresis band (beyond acquire, within release) and be
      // absent from candidates(range) — include it so switching steps from the actual current target
      // (before, the not-found index skipped c[0] and could jump two steps).
      var present = false; for (var j = 0; j < c.length; j++) if (c[j].t.id === lockedId) present = true;
      if (!present) { var cur = find(lockedId); if (cur && alive(cur) && dist(o.getPlayer(), cur) <= rel) c.push({ t: cur, score: 0, d: dist(o.getPlayer(), cur) }); }
      c.sort(function (x, y) { return bearing(o.getPlayer(), x.t) - bearing(o.getPlayer(), y.t); });
      var i = 0; for (; i < c.length; i++) if (c[i].t.id === lockedId) break;
      var start = i >= c.length ? 0 : i + dir, n = null;
      for (var s = 0; s < c.length; s++) { var cand = c[((start + s * dir) % c.length + c.length) % c.length]; if (cand.t.id !== lockedId && visible(cand)) { n = cand.t; break; } }
      if (!n) { // off-screen fallback stands, but an occluded (LOS-blocked) enemy is never a switch stop
        for (var s2 = 0; s2 < c.length; s2++) { var cand2 = c[((start + s2 * dir) % c.length + c.length) % c.length]; if (cand2.t.id !== lockedId && losOk(cand2)) { n = cand2.t; break; } }
      }
      if (!n) return target(); // no switchable enemy: keep the current lock
      set(n); return n;
    }
    function release() { set(null); }
    function target() { return lockedId === null ? null : (find(lockedId) || null); }

    function yawAssist(yaw, dt) {
      var t = target(); if (!t || !(dt > 0) || !fin(dt)) return 0; // bad dt reads as the frozen frame
      var diff = wrap(bearing(o.getPlayer(), t) - yaw);
      if (!fin(diff)) return 0; // a NaN delta would poison the host yaw permanently
      return diff * (1 - Math.exp(-dampK(diff) * dt));
    }

    // lane05r: pitch assist — same damp as yawAssist. Pitch convention: 0 = level, positive = looking up.
    // Needs getPlayer().y (eye height, same units as targets) and target.y; returns 0 when either is absent,
    // so hosts that only supply {x,z,yaw} keep the old yaw-only behaviour.
    function pitchAssist(pitch, dt) {
      var t = target(); if (!t || !(dt > 0) || !fin(dt)) return 0;
      var p = o.getPlayer(); if (!fin(p.y) || !fin(t.y)) return 0; // absent or NaN heights read yaw-only
      var want = Math.atan2(t.y - p.y, dist(p, t)), diff = want - pitch;
      if (!fin(diff)) return 0;
      return diff * (1 - Math.exp(-dampK(diff) * dt));
    }

    // Soft aim assist for ranged/staff play: same additive deltas as yaw/pitch assist, with a
    // stronger settle inside the soft cone so the reticle sticks without snapping across the screen.
    function aimAssist(yaw, pitch, dt, opts) {
      var t = target(); if (!t || !(dt > 0) || !fin(dt)) return { yawDelta: 0, pitchDelta: 0, locked: false, angle: null, soft: false, distance: null };
      opts = opts || {};
      var p = o.getPlayer(), cone = fin(opts.cone) ? opts.cone : 0.38;
      var yd = wrap(bearing(p, t) - yaw);
      if (!fin(yd)) return { yawDelta: 0, pitchDelta: 0, locked: true, angle: null, soft: false, distance: fin(dist(p, t)) ? dist(p, t) : null };
      var pd = 0;
      if (fin(p.y) && fin(t.y)) pd = Math.atan2(t.y - p.y, dist(p, t)) - pitch;
      if (!fin(pd)) pd = 0;
      var angle = Math.sqrt(yd * yd + pd * pd);
      var soft = angle <= cone;
      var boost = soft ? 1.65 : 1;
      var ky = (dampK(yd) + (soft ? 2.2 : 0)) * boost;
      var kp = (dampK(pd) + (soft ? 2.2 : 0)) * boost;
      return {
        yawDelta: yd * (1 - Math.exp(-ky * dt)),
        pitchDelta: pd * (1 - Math.exp(-kp * dt)),
        locked: true, angle: angle, soft: soft, distance: dist(p, t)
      };
    }
    function reticleState() {
      var t = target(); if (!t) return { locked: false, scale: 1, state: 'none' };
      var p = o.getPlayer(), d = dist(p, t);
      var scale = !fin(d) ? 1 : d <= 8 ? 0.88 : d >= 28 ? 1.18 : 0.88 + (d - 8) / 20 * 0.3;
      var pct = hpPct(t);
      return { locked: true, scale: scale, state: t.boss ? 'boss' : pct <= 25 ? 'low' : 'lock', distance: fin(d) ? d : null, hpPct: pct };
    }

    // ---- DOM ----
    function mk(css) { var e = doc.createElement('div'); e.style.cssText = css; (doc.body || doc.documentElement).appendChild(e); return e; }
    function ensureDom() {
      if (!doc || plate) return;
      plate = mk('position:fixed;left:0;top:0;pointer-events:none;z-index:60;display:none;transform:translate(-50%,-100%);text-align:left;font:800 15px/1.05 sans-serif;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.85);background-color:rgba(3,13,16,.96);background-image:linear-gradient(135deg,rgba(255,255,255,.10),transparent 34%),linear-gradient(180deg,rgba(9,31,35,.97),rgba(3,13,18,.96) 52%,rgba(1,6,9,.98));border:1px solid #18e6a3;border-radius:12px;padding:7px 11px 8px;min-width:178px;max-width:238px;box-shadow:0 0 0 1px rgba(255,210,74,.14),0 0 16px rgba(24,230,163,.20),0 7px 22px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.16);backdrop-filter:blur(3px)');
      nameEl = doc.createElement('div'); nameEl.style.cssText = 'font:800 15px/1.05 sans-serif;letter-spacing:.1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'; plate.appendChild(nameEl);
      var track = doc.createElement('div'); track.style.cssText = 'position:relative;width:156px;height:10px;overflow:hidden;background:linear-gradient(180deg,#26080e,#120306 52%,#050203);border:1px solid rgba(255,255,255,.18);border-radius:999px;margin:6px auto 0;box-shadow:inset 0 1px 4px rgba(0,0,0,.62),0 0 9px rgba(24,230,163,.12)';
      ghostBar = doc.createElement('div'); ghostBar.style.cssText = 'position:absolute;left:0;top:0;height:100%;width:100%;border-radius:999px;background:repeating-linear-gradient(90deg,rgba(2,10,12,.28) 0 1px,transparent 1px 15.6px),rgba(255,170,90,.78)'; track.appendChild(ghostBar);
      bar = doc.createElement('div'); bar.style.cssText = 'position:absolute;left:0;top:0;height:100%;width:100%;border-radius:999px;background:repeating-linear-gradient(90deg,rgba(2,10,12,.34) 0 1px,transparent 1px 15.6px),linear-gradient(180deg,#ff9a7c 0,#ff5438 28%,#dd1830 62%,#7a0d1c 100%);box-shadow:inset -3px 0 0 #fff7d6,inset 0 2px 0 rgba(255,255,255,.42),inset 0 -2px 0 rgba(0,0,0,.22),0 0 9px rgba(255,80,60,.38)'; track.appendChild(bar); plate.appendChild(track);
      hpEl = doc.createElement('div'); hpEl.style.cssText = 'font:700 11.5px/1.1 sans-serif;font-variant-numeric:tabular-nums;color:#c9f7e7;margin-top:4px;text-align:right'; plate.appendChild(hpEl);
      reticle = mk('position:fixed;left:0;top:0;pointer-events:none;z-index:59;display:none;width:44px;height:44px;margin:-22px 0 0 -22px;filter:drop-shadow(0 1px 3px rgba(0,0,0,.8))');
      reticle.innerHTML = '<i style="position:absolute;left:0;top:0;width:11px;height:11px;border:2px solid #ffd24a;border-right:0;border-bottom:0;border-radius:3px 0 0 0"></i><i style="position:absolute;right:0;top:0;width:11px;height:11px;border:2px solid #ffd24a;border-left:0;border-bottom:0;border-radius:0 3px 0 0"></i><i style="position:absolute;left:0;bottom:0;width:11px;height:11px;border:2px solid #ffd24a;border-right:0;border-top:0;border-radius:0 0 0 3px"></i><i style="position:absolute;right:0;bottom:0;width:11px;height:11px;border:2px solid #ffd24a;border-left:0;border-top:0;border-radius:0 0 3px 0"></i><i style="position:absolute;left:13px;top:13px;width:16px;height:16px;border:1px solid rgba(125,249,255,.75);border-radius:50%"></i><i style="position:absolute;left:20.5px;top:20.5px;width:3px;height:3px;border-radius:50%;background:#fff;box-shadow:0 0 5px #ffd24a"></i>';
      card = mk('position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);pointer-events:none;z-index:70;display:none;opacity:0;padding:10px 28px;font:700 28px serif;letter-spacing:6px;color:#e8c45c;border:1px solid #e8c45c;background:rgba(6,8,11,.7);text-shadow:0 0 12px #e8c45c');
      card.textContent = 'ENEMY FELLED';
    }
    function renderLock() {
      if (!doc) return;
      ensureDom();
      var t = target(), show = false;
      if (t && alive(t)) {
        var p = o.getPlayer();
        if (dist(p, t) <= rel && o.project) {   // lane05: indicator lives through the hysteresis band (locked until release, not just acquire range)
          var s = o.project(t.x, t.y, t.z);
          if (s && s.on && fin(s.x) && fin(s.y)) {
            show = true;
            var px = Math.round(s.x), py = Math.round(s.y);
            if (cache.op !== 1) { plate.style.display = 'block'; reticle.style.display = 'block'; cache.op = 1; }
            if (cache.px !== px || cache.py !== py) { plate.style.left = px + 'px'; plate.style.top = (py - 30) + 'px'; reticle.style.left = px + 'px'; reticle.style.top = py + 'px'; cache.px = px; cache.py = py; }
            var nm = (t.boss ? '★ ' : '') + (t.name || ''), pct = hpPct(t), hpRaw = fin(t.hp) ? Math.max(0, Math.round(t.hp)) : 0;
            if (cache.tid !== t.id) { cache.tid = t.id; cache.hp = -1; cache.hpRaw = -1; cache.ghost = pct; cache.ghostShown = -1; cache.ghostAt = clock; cache.flashUntil = 0; cache.flash = -1; cache.low = -1; }
            if (cache.name !== nm) { nameEl.textContent = nm; cache.name = nm; nameEl.style.fontSize = t.boss ? '16px' : '15px'; }
            if (cache.hp >= 0 && pct < cache.hp) { cache.ghost = Math.max(cache.ghost == null ? cache.hp : cache.ghost, cache.hp); cache.flashUntil = clock + 0.32; cache.ghostAt = clock; }
            else if (cache.hp >= 0 && pct > cache.hp) { cache.ghost = pct; cache.flashUntil = 0; cache.ghostAt = clock; }
            if (cache.ghost == null || cache.ghost < pct) cache.ghost = pct;
            if (cache.ghost > pct) { var gdt = Math.max(0, clock - (cache.ghostAt || clock)); cache.ghost = Math.max(pct, cache.ghost - gdt * 85); cache.ghostAt = clock; } else cache.ghostAt = clock;
            var flash = clock < cache.flashUntil ? Math.ceil(((cache.flashUntil - clock) / 0.32) * 4) : 0;
            var low = pct <= 25 && hpRaw > 0, lowBucket = low ? Math.floor(clock * 4) % 2 : 2, ghostPct = Math.round(cache.ghost);
            if (cache.hp !== pct || cache.hpRaw !== hpRaw || cache.ghostShown !== ghostPct || cache.flash !== flash || cache.low !== lowBucket) {
              bar.style.width = pct + '%'; if (ghostBar) ghostBar.style.width = ghostPct + '%';
              bar.style.background = low ? (lowBucket ? 'repeating-linear-gradient(90deg,rgba(2,10,12,.34) 0 1px,transparent 1px 15.6px),linear-gradient(180deg,#ffb08a 0,#ff6a55 32%,#8f0f1d 100%)' : 'repeating-linear-gradient(90deg,rgba(2,10,12,.34) 0 1px,transparent 1px 15.6px),linear-gradient(180deg,#ff8a6a 0,#ff2d20 32%,#8f0f1d 100%)') : pct > 50 ? 'repeating-linear-gradient(90deg,rgba(2,10,12,.34) 0 1px,transparent 1px 15.6px),linear-gradient(180deg,#ff9a7c 0,#ff5438 28%,#dd1830 62%,#7a0d1c 100%)' : 'repeating-linear-gradient(90deg,rgba(2,10,12,.34) 0 1px,transparent 1px 15.6px),linear-gradient(180deg,#ffc08a 0,#ffa04a 34%,#9a3410 100%)';
              if (ghostBar) ghostBar.style.background = flash ? 'repeating-linear-gradient(90deg,rgba(2,10,12,.28) 0 1px,transparent 1px 15.6px),rgba(255,224,150,.96)' : 'repeating-linear-gradient(90deg,rgba(2,10,12,.28) 0 1px,transparent 1px 15.6px),rgba(255,170,90,.78)';
              plate.style.borderColor = flash ? '#ffd9a0' : t.boss ? '#e8c45c' : low ? (lowBucket ? '#ffb199' : '#ff3b30') : '#18e6a3';
              plate.style.boxShadow = flash ? '0 0 0 1px rgba(255,217,160,.65),0 0 20px rgba(255,217,160,.38),0 7px 22px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.20)' : t.boss ? '0 0 0 1px rgba(24,230,163,.20),0 0 18px rgba(232,196,92,.30),0 7px 22px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.16)' : low ? '0 0 0 1px rgba(255,210,74,.14),0 0 18px rgba(255,59,48,.30),0 7px 22px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.16)' : '0 0 0 1px rgba(255,210,74,.14),0 0 16px rgba(24,230,163,.20),0 7px 22px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.16)';
              var rstate = flash ? 'flash' : t.boss ? 'boss' : low ? 'low' : 'lock';
              var rs = reticleState(), rscale = Math.round(rs.scale * 20);
              if (cache.rstate !== rstate || cache.rscale !== rscale) { cache.rstate = rstate; cache.rscale = rscale; reticle.style.filter = rstate === 'flash' ? 'drop-shadow(0 0 8px rgba(255,217,160,.95))' : rstate === 'low' ? 'drop-shadow(0 0 8px rgba(255,59,48,.85))' : rstate === 'boss' ? 'drop-shadow(0 0 8px rgba(232,196,92,.9))' : 'drop-shadow(0 0 7px rgba(24,230,163,.75))'; reticle.style.transform = 'scale(' + (rs.scale * (rstate === 'flash' || rstate === 'boss' ? 1.08 : 1)).toFixed(3) + ')'; }
              if (hpEl) hpEl.style.color = low ? '#ffd7d0' : '#c9f7e7';
              if (hpEl) hpEl.textContent = hpRaw + ' / ' + (t.maxHp || 0);
              cache.hp = pct; cache.hpRaw = hpRaw; cache.ghostShown = ghostPct; cache.flash = flash; cache.low = lowBucket;
            }
            var rs2 = reticleState(), rscale2 = Math.round(rs2.scale * 20);
            if (cache.rscale !== rscale2) { cache.rscale = rscale2; reticle.style.transform = 'scale(' + (rs2.scale * (cache.rstate === 'flash' || cache.rstate === 'boss' ? 1.08 : 1)).toFixed(3) + ')'; }
          }
        }
      }
      if (!show && cache.op !== 0) { plate.style.display = 'none'; reticle.style.display = 'none'; cache.op = 0; cache.px = cache.py = null; cache.tid = null; cache.hp = -1; cache.hpRaw = -1; cache.ghost = null; cache.ghostShown = -1; cache.flashUntil = 0; cache.flash = -1; cache.low = -1; cache.rstate = null; }
    }
    function renderCard() {
      if (!card || cardT0 < 0) return;
      var e = clock - cardT0, op;
      if (e < HOLD) op = 1; else if (e < HOLD + FADE) op = Math.round((1 - (e - HOLD) / FADE) * 20) / 20; else op = 0;
      if (op === cardOp) return;
      if (op > 0 && cardOp <= 0) card.style.display = 'block';
      card.style.opacity = String(op);
      if (op === 0) { card.style.display = 'none'; cardT0 = -1; }
      cardOp = op;
    }

    var lastSwingAt = -1; // attack-fluidity 2026-12-06: swing-stability grace anchor
    function swinging() { try { return !!(o.swinging && o.swinging()); } catch (e) { return false; } }
    function update(dt) {
      if (dt > 0 && fin(dt)) clock += dt; // Infinity dt used to poison the clock (and the ghost-bar math) permanently
      if (swinging()) lastSwingAt = clock;
      if (lockedId !== null) {
        var t = find(lockedId);
        if (!t || !alive(t)) transfer(lockedId); // death/vanish/NaN state: hand the lock to the next valid enemy — even mid-swing
        // Mid-swing the lock holds through a brief range/allowed flicker (target
        // lunging out and back during the swing) instead of dropping and
        // re-acquiring with a visible snap. Grace is bounded: 0.3 s past the
        // last swinging frame, then the normal release rules apply.
        else if (clock - lastSwingAt <= 0.3 && lastSwingAt >= 0) { /* hold through the swing */ }
        else if (!allowed() || !(dist(o.getPlayer(), t) <= rel)) set(null); // NaN distance releases instead of holding forever
      }
      if (doc) { renderLock(); renderCard(); }
    }

    function felled(name, id) {
      var key = id !== undefined && id !== null ? String(id) : 'n:' + name;
      if (felledSeen[key]) return false;
      felledSeen[key] = 1;
      if (lockedId !== null && String(lockedId) === key) transfer(key); // felled target hands the lock on, never to itself
      cardT0 = clock; cardOp = -1;
      if (doc) { ensureDom(); card.textContent = 'ENEMY FELLED'; renderCard(); }
      return true;
    }

    function state() {
      return { locked: lockedId !== null, id: lockedId, cardVisible: cardT0 >= 0 && clock - cardT0 < HOLD + FADE, cardOpacity: cardOp < 0 ? 0 : cardOp, clock: clock };
    }
    return {
      toggle: toggle, cycle: cycle, release: release, update: update, yawAssist: yawAssist, pitchAssist: pitchAssist, aimAssist: aimAssist, reticleState: reticleState, felled: felled,
      target: target, isLocked: function () { return lockedId !== null; }, state: state, RANGE: RANGE, RELEASE: RELEASE
    };
  }
  var api = { create: create, RANGE: RANGE, RELEASE: RELEASE, K: K };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldLockOn = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
