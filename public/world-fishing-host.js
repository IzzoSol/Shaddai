/* world-fishing-host.js — FISHING HOST (2026-11-28): the runtime half of world-fishing.js (pure rules).
 * Stand in Reef water (the same ocean-dock anchor the Reef visit objective uses) and a CAST prompt appears
 * (farm-button pattern): tap R or CAST to cast, hold R (or the REEL button) to reel, release to ease.
 * Keep tension in the green band to tire the fish. A landed catch grants its items (raw-fish feeds dragon
 * taming) and notes the Reef Catch mission. Sparks value is recorded on the catch, not paid — no fish
 * stand exists yet. Hand Line (rod tier 1) only — rod tiers have no acquisition source yet.
 * API: WorldFishingHost.create({ getPlayer, getHour, rng?, anchor?, autoTick? }) -> { cast, setReel, tick, state, dispose }
 *      WorldFishingHost.reefAnchor(layout?) -> { pos:[x,z], r }   (mirrors world-quests anchors())
 */
(function (root) {
  'use strict';
  var REEF_R = 600, ROD_TIER = 1;
  function reefAnchor(layout) {
    var L = layout || root.WORLD_LAYOUT || {}, out = { pos: [0, 0], r: REEF_R };
    try { var ocean = (L.biomes || []).filter(function (x) { return x.id === 'ocean'; })[0]; if (ocean) out.pos = ocean.dock || ocean.center; } catch (e) { }
    return out;
  }
  function create(o) {
    o = o || {};
    var rng = o.rng || Math.random, getPlayer = o.getPlayer || function () { return null; }, getHour = o.getHour || function () { return 12; };
    var fight = null, species = null, kg = 0, reeling = false, lastOutcome = null, lastCatch = null, timer = null, lastT = 0, castT = 1, rodT = 0;
    var catchCard = null, catchCardT = 0;   // presentation only: the landed-catch read stays on screen a few seconds
    var castBtn = null, panel = null, tensionNeedle = null, distFill = null, titleEl = null, statusEl = null, shownCast = false, shownPanel = false;
    var fightEl = null, catchEl = null, rodEl = null;
    function F() { return root.WorldFishing; }
    function pos() { var p = getPlayer(); return p && (p.pos || p); }
    function isNear() { var P = pos(); if (!P) return false; var a = o.anchor || reefAnchor(); return Math.hypot(P.x - a.pos[0], P.z - a.pos[1]) <= a.r; }
    function toast(m) { try { if (root.Navi && root.Navi.toast) root.Navi.toast(m); } catch (e) { } }
    function rodPose() { var f = fight ? fight.state() : null; var R = root.WorldFishingRod; if (!R) return null; return R.pose({ phase: fight ? 'fighting' : (castT < 1 ? 'casting' : (isNear() ? 'idle' : 'hidden')), castT: castT, tension: f ? f.tension : 0, reeling: reeling, surging: f ? f.surging : false, dist: f ? f.dist : 1, rodTier: ROD_TIER }, rodT); }
    function rodName() { return (F() && F().RODS[ROD_TIER] || {}).name || 'Hand Line'; }
    // bite cue: fight strength + rarity read from the existing species table while the fish is on;
    // the species name stays hidden until it lands (the catch card reveals it)
    function cue() { if (!fight || !F() || !F().biteCue) return null; var c = F().biteCue(species, kg); return { fight: c.fight, rarity: c.rarity }; }
    function state() { var f = fight ? fight.state() : null; return { phase: fight ? 'fighting' : 'idle', fightPhase: f ? f.phase : 'idle', near: isNear(), reeling: reeling, tension: f ? f.tension : 0, band: f ? f.band : 'slack', dist: f ? f.dist : 0, stamina: f ? f.stamina : 0, staminaK: f ? f.staminaK : 0, surging: f ? f.surging : false, green: F() ? F().GREEN : [0.35, 0.7], species: species, kg: kg, cue: cue(), catchCard: catchCardT > 0 ? catchCard : null, rodName: rodName(), lastOutcome: lastOutcome, lastCatch: lastCatch, rod: rodPose() }; }
    function cast() {
      if (!F()) return { ok: false, msg: 'Fishing rules not loaded' };
      if (fight) return { ok: false, msg: 'Already fighting a fish' };
      if (root._currentInterior) return { ok: false, msg: 'Not indoors' };
      if (!isNear()) return { ok: false, msg: 'No Reef water here — fish at the Reef' };
      catchCard = null; catchCardT = 0;
      castT = 0;
      var id = F().rollBite('reef', getHour(), 'coast', rng, ROD_TIER);
      if (!id) { toast('No bite — cast again'); return { ok: false, msg: 'No bite' }; }
      species = id; kg = F().rollWeight(id, rng); fight = F().createFight(id, kg, ROD_TIER, rng, root.WorldPractice ? root.WorldPractice.tier('fishing') : 0); reeling = false; lastOutcome = null;
      toast('BITE! Hold R (or REEL) — keep tension in the green'); render();
      return { ok: true, msg: 'Fish on', species: id, kg: kg };
    }
    function land() {
      var rw = F().rewards(species, kg, rng);
      lastCatch = { species: species, name: rw.name, kg: kg, length_cm: rw.length_cm, sparks: rw.sparks, items: rw.items, rarity: rw.rarity, fight: rw.fight };
      try { if (root.ShdInv && root.ShdInv.add) Object.keys(rw.items).forEach(function (k) { root.ShdInv.add(k, rw.items[k]); }); } catch (e) { }
      try { if (root.WorldQuests && root.WorldQuests.noteMission) root.WorldQuests.noteMission('fish', { species: species, kg: kg }); } catch (e) { }
      // plain item read: what was stored, with the real bag count after the grant
      var itemsText = Object.keys(rw.items).map(function (k) { var bag = 0; try { bag = root.ShdInv && root.ShdInv.get ? root.ShdInv.get(k) : 0; } catch (e) { } return k + ' +' + rw.items[k] + (bag ? ' (bag x' + bag + ')' : ''); }).join(' · ');
      var look = null; try { look = F().speciesLook(species); } catch (e) { }
      var practiceNotice = ''; try { if (root.WorldPractice) practiceNotice = root.WorldPractice.record('fishing', 1).notice; } catch (e) { }
      catchCard = { species: species, look: look, name: rw.name, rarity: rw.rarity, fight: rw.fight, kg: kg, length_cm: rw.length_cm, items: rw.items, itemsText: itemsText, practiceNotice: practiceNotice, text: rw.rarity + ' · ' + rw.fight + ' fight · ' + kg + ' kg · ' + rw.length_cm + ' cm' + (practiceNotice ? ' · ' + practiceNotice : '') };
      catchCardT = 6;
      toast('Caught ' + rw.name + ' · ' + catchCard.text + (itemsText ? ' · stored: ' + itemsText : ''));
    }
    function tick(dt) {
      rodT += Math.max(0, dt || 0); if (castT < 1) castT = Math.min(1, castT + Math.max(0, dt || 0) / 0.45);
      if (catchCardT > 0) catchCardT = Math.max(0, catchCardT - Math.min(Math.max(dt || 0, 0), 0.25));
      if (o.onRodPose) { try { o.onRodPose(rodPose()); } catch (e) { } }
      if (fight) {
        var r = fight.step(Math.max(0, Math.min(dt || 0, 0.25)), reeling);
        if (r.state !== 'fighting') { lastOutcome = r.state; if (r.state === 'caught') land(); else toast(r.state === 'broke' ? 'Line snapped — cast again' : 'It slipped away — cast again'); fight = null; species = null; reeling = false; }
      }
      render(); return state();
    }
    function setReel(on) { reeling = !!on; return reeling; }
    // ---- DOM: proximity CAST button + fight panel (farm-button pattern; R key covers pointer-lock play) ----
    function buildDom() {
      if (typeof document === 'undefined' || castBtn) return;
      castBtn = document.createElement('button'); castBtn.textContent = 'REEF WATER — cast line (R)';
      castBtn.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:9500;display:none;background:linear-gradient(180deg,rgba(39,224,255,.3),rgba(0,90,120,.45));border:1px solid #27e0ff;border-bottom-width:3px;border-radius:10px;color:#eaffff;padding:8px 16px;cursor:pointer;font:700 14px Rajdhani,sans-serif;letter-spacing:.08em';
      castBtn.onclick = function () { cast(); }; document.body.appendChild(castBtn);
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:9500;display:none;width:min(88vw,320px);padding:10px 12px;border-radius:12px;background:rgba(5,12,22,.9);border:1px solid #27e0ff;color:#eaffff;font:700 13px Rajdhani,sans-serif;letter-spacing:.06em;text-align:center';
      panel.innerHTML = '<div data-title>BITE! — hold R / REEL, keep tension in the green</div>' +
        '<div data-rod style="margin-top:2px;font-size:11px;opacity:.75">Hand Line</div>' +
        '<div data-fight>' +
        '<div style="position:relative;height:12px;margin:8px 0 4px;border-radius:6px;background:linear-gradient(90deg,#3a5a6a 0%,#3a5a6a 31.8%,#00ff9c 31.8%,#00ff9c 63.6%,#3a5a6a 63.6%,#ff4a5e 86.4%,#ff4a5e 100%)"><div data-n style="position:absolute;top:-3px;width:4px;height:18px;background:#fff;border-radius:2px;left:40%"></div></div>' +
        '<div style="height:8px;border-radius:4px;background:rgba(255,255,255,.14);overflow:hidden"><div data-d style="height:100%;width:100%;background:#27e0ff"></div></div>' +
        '<div data-s style="margin-top:6px;font-size:12px;opacity:.9">Tension green · fish stamina 100%</div>' +
        '<button data-r style="margin-top:9px;background:linear-gradient(180deg,rgba(39,224,255,.3),rgba(0,90,120,.45));border:1px solid #27e0ff;border-bottom-width:3px;border-radius:10px;color:#eaffff;padding:8px 22px;cursor:pointer;font:700 14px Rajdhani,sans-serif;letter-spacing:.08em">HOLD TO REEL</button>' +
        '</div>' +
        '<div data-catch style="display:none;margin-top:6px;font-size:12px;line-height:1.5"></div>';
      tensionNeedle = panel.querySelector('[data-n]'); distFill = panel.querySelector('[data-d]'); titleEl = panel.querySelector('[data-title]'); statusEl = panel.querySelector('[data-s]');
      fightEl = panel.querySelector('[data-fight]'); catchEl = panel.querySelector('[data-catch]'); rodEl = panel.querySelector('[data-rod]');
      var rb = panel.querySelector('[data-r]');
      rb.addEventListener('pointerdown', function (e) { e.preventDefault(); setReel(true); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { rb.addEventListener(ev, function () { setReel(false); }); });
      document.body.appendChild(panel);
    }
    // the catch read shows the actual fish: a drawn silhouette in the species' own colours/profile
    function fishSvg(look) {
      if (!look) return '';
      function hx(n) { return '#' + ('000000' + (n >>> 0).toString(16)).slice(-6); }
      var body = hx(look.body), belly = hx(look.belly), fin = hx(look.fin);
      var deep = look.profile === 'deep', eel = look.profile === 'eel', lng = look.profile === 'long';
      var bh = deep ? 34 : eel ? 14 : lng ? 20 : 26;   // body half-height by profile
      var bl = eel ? 150 : lng ? 140 : 120;           // body length
      var x0 = 10, x1 = x0 + bl, cy = 40;
      // catch read mirrors the 3D surface marks: same mark descriptor, same body fractions
      // (fz +1 head -> left, fy +1 back -> up), so the card shows the pattern the fish wears.
      var marks = '';
      var mk = look.mark;
      if (mk) {
        var mc = hx(mk.color);
        (mk.stripes || []).forEach(function (st) {
          var sx = x0 + (1 - st.z1) / 2 * bl, ex = x0 + (1 - st.z0) / 2 * bl, sy = cy - st.fy * bh;
          marks += '<path d="M' + sx + ' ' + sy + ' Q ' + ((sx + ex) / 2) + ' ' + (sy - st.fy * 3) + ' ' + ex + ' ' + sy + '" stroke="' + mc + '" stroke-width="' + Math.max(1.6, st.width * bh * 1.7) + '" stroke-linecap="round" fill="none" opacity=".85"/>';
        });
        (mk.spots || []).forEach(function (sp) {
          marks += '<ellipse cx="' + (x0 + (1 - sp.fz) / 2 * bl) + '" cy="' + (cy - sp.fy * bh) + '" rx="' + Math.max(1.8, sp.r * bl * 0.5) + '" ry="' + Math.max(1.4, sp.r * bh * 1.5) + '" fill="' + mc + '" opacity=".8"/>';
        });
      } else if (look.stripe) marks = '<path d="M' + (x0 + bl * 0.35) + ' ' + (cy - bh * 0.8) + ' Q ' + (x0 + bl * 0.45) + ' ' + cy + ' ' + (x0 + bl * 0.35) + ' ' + (cy + bh * 0.8) + '" stroke="' + fin + '" stroke-width="3" fill="none" opacity=".7"/>';
      else if (look.spots) marks = '<circle cx="' + (x0 + bl * 0.5) + '" cy="' + (cy - 6) + '" r="3" fill="' + fin + '" opacity=".7"/><circle cx="' + (x0 + bl * 0.65) + '" cy="' + (cy + 5) + '" r="2.4" fill="' + fin + '" opacity=".7"/><circle cx="' + (x0 + bl * 0.4) + '" cy="' + (cy + 8) + '" r="2" fill="' + fin + '" opacity=".7"/>';
      var tail = look.tail === 'round'
        ? '<path d="M' + x1 + ' ' + cy + ' L' + (x1 + 26) + ' ' + (cy - bh * 0.9) + ' Q ' + (x1 + 32) + ' ' + cy + ' ' + (x1 + 26) + ' ' + (cy + bh * 0.9) + ' Z" fill="' + fin + '"/>'
        : '<path d="M' + x1 + ' ' + cy + ' L' + (x1 + 28) + ' ' + (cy - bh) + ' L' + (x1 + 18) + ' ' + cy + ' L' + (x1 + 28) + ' ' + (cy + bh) + ' Z" fill="' + fin + '"/>';
      return '<svg width="190" height="80" viewBox="0 0 190 80" style="display:block;margin:2px auto 4px" aria-label="' + look.name + '">' +
        '<path d="M' + x0 + ' ' + cy + ' Q ' + (x0 + bl * 0.4) + ' ' + (cy - bh) + ' ' + x1 + ' ' + cy + ' Q ' + (x0 + bl * 0.4) + ' ' + (cy + bh) + ' ' + x0 + ' ' + cy + ' Z" fill="' + body + '"/>' +
        '<path d="M' + x0 + ' ' + cy + ' Q ' + (x0 + bl * 0.4) + ' ' + (cy + bh) + ' ' + x1 + ' ' + cy + ' Q ' + (x0 + bl * 0.4) + ' ' + (cy + bh * 0.35) + ' ' + x0 + ' ' + cy + ' Z" fill="' + belly + '" opacity=".85"/>' +
        tail +
        '<path d="M' + (x0 + bl * 0.45) + ' ' + (cy - bh * 0.85) + ' L' + (x0 + bl * 0.6) + ' ' + (cy - bh - 8 * (look.finK || 1)) + ' L' + (x0 + bl * 0.7) + ' ' + (cy - bh * 0.7) + ' Z" fill="' + fin + '"/>' +
        '<path d="M' + (x0 + bl * 0.3) + ' ' + (cy + 4) + ' L' + (x0 + bl * 0.42) + ' ' + (cy + bh * 0.7) + ' L' + (x0 + bl * 0.48) + ' ' + (cy + 2) + ' Z" fill="' + fin + '" opacity=".9"/>' +
        marks +
        '<circle cx="' + (x0 + 14) + '" cy="' + (cy - 4) + '" r="3.2" fill="#0b1c26"/><circle cx="' + (x0 + 15) + '" cy="' + (cy - 5) + '" r="1.1" fill="#fff"/>' +
        '</svg>';
    }
    function render() {
      if (typeof document === 'undefined') return; buildDom();
      var card = catchCardT > 0 ? catchCard : null;
      var wantCast = !fight && !card && isNear() && !root._currentInterior, wantPanel = !!fight || !!card;
      if (wantCast !== shownCast) { shownCast = wantCast; castBtn.style.display = wantCast ? 'block' : 'none'; }
      if (wantPanel !== shownPanel) { shownPanel = wantPanel; panel.style.display = wantPanel ? 'block' : 'none'; }
      if (wantPanel) {
        var s = state();
        if (rodEl) rodEl.textContent = s.rodName + (s.cue ? ' · ' + s.cue.fight + ' fight · ' + s.cue.rarity : '');
        if (fightEl) fightEl.style.display = fight ? 'block' : 'none';
        if (catchEl) catchEl.style.display = card && !fight ? 'block' : 'none';
        if (fight) { tensionNeedle.style.left = 'calc(' + Math.round(Math.min(1.1, s.tension) / 1.1 * 100) + '% - 2px)'; distFill.style.width = Math.round(s.dist * 100) + '%'; if (titleEl) titleEl.textContent = s.fightPhase === 'bite' ? 'BITE! — hold R / REEL' : s.surging ? 'FISH RUNNING — ease off' : s.band === 'danger' ? 'DANGER — ease off' : s.band === 'slack' ? 'SLACK — reel in' : 'FISH ON — keep tension in the green'; if (statusEl) statusEl.textContent = 'Tension ' + s.band + ' · fish stamina ' + Math.round(s.staminaK * 100) + '% · line out ' + Math.round(s.dist * 100) + '%'; }
        else if (card) { if (titleEl) titleEl.textContent = 'CAUGHT — ' + card.name; if (catchEl) catchEl.innerHTML = fishSvg(card.look) + card.text + (card.itemsText ? '<br>Stored in your bag: ' + card.itemsText : '') + '<br><span style="opacity:.8">Cast again (R)</span>'; }
      }
    }
    function onKeyDown(e) { if (e.code !== 'KeyR' || e.repeat || /input|textarea|select/i.test((document.activeElement || {}).tagName || '')) return; if (fight) setReel(true); else cast(); }
    function onKeyUp(e) { if (e.code === 'KeyR') setReel(false); }
    if (typeof document !== 'undefined' && root.addEventListener) { root.addEventListener('keydown', onKeyDown); root.addEventListener('keyup', onKeyUp); }
    if (o.autoTick !== false && typeof setInterval !== 'undefined') timer = setInterval(function () { var now = Date.now(), dt = lastT ? (now - lastT) / 1000 : 0.05; lastT = now; tick(dt); }, 50);
    render();
    return { cast: cast, setReel: setReel, tick: tick, state: state, dispose: function () { if (timer) clearInterval(timer); if (castBtn) castBtn.remove(); if (panel) panel.remove(); castBtn = panel = null; if (root.removeEventListener) { root.removeEventListener('keydown', onKeyDown); root.removeEventListener('keyup', onKeyUp); } } };
  }
  root.WorldFishingHost = { create: create, reefAnchor: reefAnchor, REEF_R: REEF_R, ROD_TIER: ROD_TIER };
})(typeof window !== 'undefined' ? window : globalThis);
