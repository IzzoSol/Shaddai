/* world-hitfx.js — HIT FEEDBACK (owner 2026-10-01 "hit markers", ORACLE: "crisp ping + 0.2 s hit-marker, readable, never noisy"):
 *   crosshair HIT MARKER (4 ticks; white on hit, gold+bigger on kill, 0.2 s) + a synthesized ping (WebAudio, no assets; kill = two-tone)
 *   floating DAMAGE NUMBERS projected from the world position (pooled DOM, max 20, rise 46 px over 0.7 s; size grows with damage; kills read "KILL")
 *   HURT feedback: red edge vignette scaled by damage + a directional arc pointing at where the hit came from
 *   NEAR-MISS whoosh (soft noise burst, no points) for projectiles that pass close.
 * API: var fx = WorldHitFX.create({ project(x,y,z)->{x,y,on}|null, getYaw()->heading rad, audio? }) ; fx.hit({dmg,x,y,z,killed}) · fx.hurt(dmg, {dx,dz}?) · fx.nearMiss() · fx.update(dt) · fx.dispose()
 * Pure helpers (tested): numberStyle(dmg, killed) · arcAngle(dx, dz, yaw)
 */
(function (root) {
  'use strict';
  function numberStyle(dmg, killed) { var d = +dmg; dmg = isFinite(d) && d > 0 ? d : 0; var big = Math.min(1, dmg / 60); return { size: Math.round(15 + big * 18), color: killed ? '#ffd24a' : dmg >= 30 ? '#ff8a3a' : '#ffffff', text: killed ? 'KILL ' + dmg : String(dmg) }; }
  function outcomeFor(h) { h = h || {}; return h.killed ? 'kill' : h.parried ? 'parry' : h.dodged ? 'dodge' : h.blocked ? 'block' : 'hit'; }
  function feedbackStyle(h) {
    h = h || {}; var rawDmg = +h.dmg, dmg = isFinite(rawDmg) && rawDmg > 0 ? Math.round(rawDmg) : 0, outcome = outcomeFor(h), base = numberStyle(dmg, outcome === 'kill');
    if (outcome === 'block') return { outcome: outcome, size: Math.max(16, base.size), color: '#7df9ff', text: dmg > 0 ? 'BLOCK -' + dmg : 'BLOCK', markerScale: 1.25, markerColor: '#7df9ff', markerPop: 0.3, markerLife: 0.24, numberY: 24, numberLift: 52, numberDur: 0.7 };
    if (outcome === 'parry') return { outcome: outcome, size: 20, color: '#ffe9a8', text: 'PARRY', markerScale: 1.45, markerColor: '#ffe9a8', markerPop: 0.5, markerLife: 0.26, numberY: 24, numberLift: 54, numberDur: 0.7 };
    if (outcome === 'dodge') return { outcome: outcome, size: 18, color: '#7df9ff', text: 'DODGE', markerScale: 0.85, markerColor: '#7df9ff', markerPop: 0.12, markerLife: 0.18, numberY: 22, numberLift: 48, numberDur: 0.7 };
    return { outcome: outcome, size: outcome === 'kill' ? base.size + 4 : base.size, color: base.color, text: base.text, markerScale: outcome === 'kill' ? 1.7 : 1, markerColor: outcome === 'kill' ? '#ffd24a' : '#fff', markerPop: outcome === 'kill' ? 0.55 : 0.22, markerLife: outcome === 'kill' ? 0.34 : 0.2, numberY: outcome === 'kill' ? 30 : 20, numberLift: outcome === 'kill' ? 64 : 52, numberDur: outcome === 'kill' ? 0.9 : 0.7 };
  }
  /* screen angle (rad, 0 = up/ahead, + = clockwise) of a hit that came from world offset (dx,dz) while facing heading yaw (0 = +z, clockwise; right hand = (-cos, sin)). */
  function arcAngle(dx, dz, yaw) { if (!isFinite(dx) || !isFinite(dz) || !isFinite(yaw)) return 0; var fwd = dx * Math.sin(yaw) + dz * Math.cos(yaw), right = -dx * Math.cos(yaw) + dz * Math.sin(yaw); return Math.atan2(right, fwd); }
  function create(o) {
    o = o || {}; var doc = o.document || (typeof document !== 'undefined' ? document : null), pool = [], live = [], MAXN = 20, markT = 0, markLife = 0.2, markKill = false, markStyle = feedbackStyle({}), hurtT = 0, hurtK = 0, arcT = 0, arcA = 0, ac = null, mk = null, vig = null, arc = null, ov = null;
    function mkEl(css) { var e = doc.createElement('div'); e.style.cssText = css; return e; }
    if (doc && doc.body) {
      ov = mkEl('position:fixed;inset:0;pointer-events:none;z-index:7350;overflow:hidden'); doc.body.appendChild(ov);
      mk = mkEl('position:absolute;left:50%;top:50%;width:0;height:0;opacity:0'); ['-1,-1', '1,-1', '-1,1', '1,1'].forEach(function (d) { var s = d.split(','), t = mkEl('position:absolute;width:12px;height:3px;background:#fff;left:' + (s[0] * 12 - 6) + 'px;top:' + (s[1] * 12 - 1) + 'px;transform:rotate(' + (s[0] * s[1] > 0 ? 45 : -45) + 'deg);box-shadow:0 0 7px #000,0 0 10px rgba(255,255,255,.45)'); mk.appendChild(t); }); mk.appendChild(mkEl('position:absolute;width:4px;height:4px;background:#fff;left:-2px;top:-2px;border-radius:50%;box-shadow:0 0 8px #000')); ov.appendChild(mk);
      vig = mkEl('position:absolute;inset:0;opacity:0;box-shadow:inset 0 0 140px 40px rgba(255,30,50,.75)'); ov.appendChild(vig);
      arc = mkEl('position:absolute;left:50%;top:50%;width:0;height:0;opacity:0'); arc.appendChild(mkEl('position:absolute;left:-46px;top:-150px;width:92px;height:22px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(255,50,70,.95),transparent 70%)')); ov.appendChild(arc);
    }
    function audio() { if (o.audio === false) return null; try { if (!ac) { var C = root.AudioContext || root.webkitAudioContext; if (C) ac = new C(); } } catch (e) { } return ac; }
    function tone(f0, f1, dur, vol, type) { var a = audio(); if (!a) return; try { var os = a.createOscillator(), g = a.createGain(); os.type = type || 'sine'; os.frequency.setValueAtTime(f0, a.currentTime); os.frequency.exponentialRampToValueAtTime(f1, a.currentTime + dur); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur); os.connect(g); g.connect(a.destination); os.start(); os.stop(a.currentTime + dur); } catch (e) { } }
    function numEl() { var e = pool.pop(); if (!e && doc) { e = mkEl('position:absolute;left:0;top:0;font:900 18px Orbitron,sans-serif;text-shadow:0 0 6px #000,0 2px 2px #000;white-space:nowrap;pointer-events:none;will-change:transform,opacity'); ov.appendChild(e); } return e; }
    function pushNumber(st, x, y, z) {
      if (!doc || !o.project) return; if (live.length >= MAXN) { var old = live.shift(); old.el.style.opacity = 0; pool.push(old.el); }
      var el = numEl(); if (!el) return; el.textContent = st.text; el.style.fontSize = st.size + 'px'; el.style.color = st.color; el.style.opacity = 1;
      var lane = live.length % 5;
      live.push({ el: el, x: x, y: y, z: z, t: 0, dx: (lane - 2) * 16 + (Math.random() - 0.5) * 8, yOff: st.numberY || 20, lift: st.numberLift || 52, dur: st.numberDur || 0.7 });
    }
    function hit(h) {
      h = h || {}; markStyle = feedbackStyle(h); markLife = markStyle.markerLife || 0.2; markT = markLife; markKill = markStyle.outcome === 'kill';
      if (markStyle.outcome === 'parry') tone(740, 1180, 0.09, 0.055, 'triangle');
      else if (markStyle.outcome === 'block') tone(520, 360, 0.07, 0.045, 'square');
      else if (markStyle.outcome === 'dodge') tone(980, 760, 0.06, 0.035, 'sine');
      else { tone(markKill ? 660 : 900, markKill ? 1200 : 700, markKill ? 0.16 : 0.07, markKill ? 0.07 : 0.05, 'triangle'); if (markKill) setTimeout(function () { tone(990, 1400, 0.1, 0.06, 'triangle'); }, 70); }
      if (h.dmg == null && markStyle.outcome === 'hit') return;
      pushNumber(markStyle, h.x, h.y, h.z);
    }
    function text(label, pos) {
      var key = String(label || '').toUpperCase(), h = { dmg: 0, x: pos && pos.x, y: pos && pos.y, z: pos && pos.z };
      if (/PARRY/.test(key)) h.parried = true; else if (/BLOCK/.test(key)) h.blocked = true; else if (/DODGE/.test(key)) h.dodged = true; else h.label = key;
      markStyle = feedbackStyle(h); if (h.label) markStyle.text = h.label;
      markLife = markStyle.markerLife || 0.2; markT = markLife; markKill = false; pushNumber(markStyle, h.x, h.y, h.z);
    }
    function hurt(dmg, from) { var hd = +dmg; hurtK = isFinite(hd) ? Math.min(1, Math.max(0, 0.25 + hd / 45)) : 0.25; hurtT = 0.45; tone(130, 70, 0.18, 0.09, 'sawtooth'); if (from && o.getYaw) { arcA = arcAngle(from.dx, from.dz, o.getYaw()); arcT = 0.8; } }
    function nearMiss() { var a = audio(); if (!a) return; try { var len = Math.floor(a.sampleRate * 0.12), b = a.createBuffer(1, len, a.sampleRate), d = b.getChannelData(0); for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len); var s = a.createBufferSource(), g = a.createGain(); s.buffer = b; g.gain.value = 0.05; s.connect(g); g.connect(a.destination); s.start(); } catch (e) { } }
    function update(dt) {
      if (!doc) return;
      dt = +dt; dt = isFinite(dt) && dt > 0 ? dt : 0; // bad clock reads as the frozen frame; timers/numbers never NaN or rewind
      if (markT > 0) { markT -= dt; var mr = Math.max(0, markT / (markLife || 0.2)), pop = 1 + (markStyle.markerPop || 0) * mr * mr; mk.style.opacity = Math.min(1, mr * 1.6); mk.style.transform = 'scale(' + (markStyle.markerScale * pop) + ')'; Array.prototype.forEach.call(mk.children, function (c) { c.style.background = markStyle.markerColor; }); } else if (mk) mk.style.opacity = 0;
      if (hurtT > 0) { hurtT -= dt; vig.style.opacity = Math.max(0, hurtT / 0.45) * hurtK; } else if (vig) vig.style.opacity = 0;
      if (arcT > 0) { arcT -= dt; arc.style.opacity = Math.max(0, arcT / 0.8); arc.style.transform = 'rotate(' + arcA + 'rad)'; } else if (arc) arc.style.opacity = 0;
      for (var i = live.length - 1; i >= 0; i--) {
        var n = live[i]; n.t += dt; var p = o.project(n.x, n.y, n.z);
        var dur = n.dur || 0.7, np = Math.min(1, n.t / dur);
        if (n.t >= dur || !p || !p.on || !isFinite(p.x) || !isFinite(p.y)) { n.el.style.opacity = 0; pool.push(n.el); live.splice(i, 1); continue; }
        n.el.style.transform = 'translate(' + Math.round(p.x + n.dx * (0.35 + 0.65 * np)) + 'px,' + Math.round(p.y + (n.yOff || 20) - (n.lift || 52) * np) + 'px) translate(-50%,-50%)'; n.el.style.opacity = 1 - Math.pow(np, 3);   // staggered lanes + lower start keep numbers off the lock-plate HP text
      }
    }
    return { hit: hit, text: text, hurt: hurt, nearMiss: nearMiss, update: update, dispose: function () { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); }, _live: function () { return live.length; }, _pool: function () { return pool.length; }, _marker: function () { var mr = Math.max(0, markT / (markLife || 0.2)); return { outcome: markStyle.outcome, scale: markStyle.markerScale, currentScale: markStyle.markerScale * (1 + (markStyle.markerPop || 0) * mr * mr), pop: markStyle.markerPop || 0, life: markLife, color: markStyle.markerColor, t: markT }; } };
  }
  root.WorldHitFX = { create: create, numberStyle: numberStyle, feedbackStyle: feedbackStyle, outcomeFor: outcomeFor, arcAngle: arcAngle };
})(typeof window !== 'undefined' ? window : globalThis);
