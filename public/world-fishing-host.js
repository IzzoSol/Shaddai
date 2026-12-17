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
    // Water body options (2026-12-05 canal fishing): defaults keep the Reef
    // behaviour; the canal host passes its own water/realm/label + ring test.
    var waterKind = o.water || 'reef', realmKind = o.realm || 'coast';
    var castLabel = o.label || 'REEF WATER — cast line (R)';
    var noWaterMsg = o.noWaterMsg || 'No Reef water here — fish at the Reef';
    var fight = null, species = null, kg = 0, reeling = false, lastOutcome = null, lastCatch = null, timer = null, lastT = 0, castT = 1, rodT = 0;
    var catchCard = null, catchCardT = 0;   // presentation only: the landed-catch read stays on screen a few seconds
    var castBtn = null, panel = null, tensionNeedle = null, distFill = null, titleEl = null, statusEl = null, shownCast = false, shownPanel = false;
    var fightEl = null, catchEl = null, rodEl = null;
    function F() { return root.WorldFishing; }
    function pos() { var p = getPlayer(); return p && (p.pos || p); }
    function isNear() { var P = pos(); if (!P) return false; if (o.isNearFn) { try { return !!o.isNearFn(P); } catch (e) { return false; } } var a = o.anchor || reefAnchor(); return Math.hypot(P.x - a.pos[0], P.z - a.pos[1]) <= a.r; }
    function toast(m) { try { if (root.Navi && root.Navi.toast) root.Navi.toast(m); } catch (e) { } }
    function rodPose() { var f = fight ? fight.state() : null; var R = root.WorldFishingRod; if (!R) return null; return R.pose({ phase: fight ? 'fighting' : (castT < 1 ? 'casting' : (isNear() ? 'idle' : 'hidden')), castT: castT, tension: f ? f.tension : 0, reeling: reeling, surging: f ? f.surging : false, dist: f ? f.dist : 1, rodTier: ROD_TIER }, rodT); }
    function rodName() { return (F() && F().RODS[ROD_TIER] || {}).name || 'Hand Line'; }
    // bite cue: fight strength + rarity read from the existing species table while the fish is on;
    // the species name stays hidden until it lands (the catch card reveals it)
    function cue() { if (!fight || !F() || !F().biteCue) return null; var c = F().biteCue(species, kg); return { fight: c.fight, rarity: c.rarity }; }
    function state() { var f = fight ? fight.state() : null; return { phase: fight ? 'fighting' : 'idle', fightPhase: f ? f.phase : 'idle', near: isNear(), water: waterKind, realm: realmKind, reeling: reeling, tension: f ? f.tension : 0, band: f ? f.band : 'slack', dist: f ? f.dist : 0, stamina: f ? f.stamina : 0, staminaK: f ? f.staminaK : 0, surging: f ? f.surging : false, green: F() ? F().GREEN : [0.35, 0.7], species: species, kg: kg, cue: cue(), catchCard: catchCardT > 0 ? catchCard : null, rodName: rodName(), lastOutcome: lastOutcome, lastCatch: lastCatch, rod: rodPose() }; }
    function cast() {
      if (!F()) return { ok: false, msg: 'Fishing rules not loaded' };
      if (fight) return { ok: false, msg: 'Already fighting a fish' };
      if (root._currentInterior) return { ok: false, msg: 'Not indoors' };
      if (!isNear()) return { ok: false, msg: noWaterMsg };
      catchCard = null; catchCardT = 0;
      castT = 0;
      var id = F().rollBite(waterKind, getHour(), realmKind, rng, ROD_TIER);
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
    // Window-standard dress (2026-12-05 fishing-UI lane): holo glass frame, emerald rim + one gold
    // accent, 44px select buttons (48px mobile), readable type. Presentation only — fight/catch
    // numbers, rewards, and bag grants are untouched.
    var reelBtn = null, againBtn = null, closeBtn = null, statsEl = null;
    function fishStyle() {
      if (document.getElementById('shd-fish-ui-style')) return;
      var st = document.createElement('style'); st.id = 'shd-fish-ui-style';
      st.textContent =
        '.shd-fish-win{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:9500;display:none;width:min(92vw,368px);box-sizing:border-box;padding:14px 16px 16px;border-radius:18px;border:3px solid var(--shd-win-emerald-strong,rgba(0,229,160,.78));background:var(--shd-win-glass,linear-gradient(150deg,rgba(0,229,160,.10),rgba(255,255,255,.035) 42%,rgba(4,10,16,.92)));box-shadow:var(--shd-win-shadow,0 0 0 1px rgba(0,229,160,.22),0 0 30px rgba(0,229,160,.20),0 24px 60px rgba(0,0,0,.52),inset 0 1px 0 rgba(255,212,94,.28));backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);color:var(--shd-win-ink,#eafff6);font:700 14px Rajdhani,sans-serif;letter-spacing:.05em;text-align:center;animation:shdFishIn .22s ease-out}' +
        '@keyframes shdFishIn{from{opacity:0;transform:translateX(-50%) translateY(6px) scale(.985)}to{opacity:1;transform:translateX(-50%)}}' +
        '.shd-fish-title{font-size:16px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--shd-win-emerald,#00e5a0);border-bottom:1px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));padding-bottom:8px}' +
        '.shd-fish-rod{margin-top:7px;font-size:12px;color:var(--shd-win-muted,#a9c8ba)}' +
        '.shd-fish-tension{position:relative;height:16px;margin:12px 0 6px;border-radius:8px;border:1px solid rgba(0,229,160,.3);background:linear-gradient(90deg,#3a5a6a 0%,#3a5a6a 31.8%,#00ff9c 31.8%,#00ff9c 63.6%,#3a5a6a 63.6%,#ff4a5e 86.4%,#ff4a5e 100%)}' +
        '.shd-fish-needle{position:absolute;top:-4px;width:6px;height:22px;background:#fff;border-radius:3px;left:40%;box-shadow:0 0 8px rgba(255,255,255,.8)}' +
        '.shd-fish-dist{height:10px;border-radius:5px;background:rgba(255,255,255,.14);overflow:hidden}' +
        '.shd-fish-distfill{height:100%;width:100%;background:linear-gradient(90deg,#00e5a0,#27e0ff)}' +
        '.shd-fish-status{margin-top:8px;font-size:13px;color:var(--shd-win-ink,#eafff6)}' +
        '.shd-fish-btn{min-height:44px;padding:10px 22px;border-radius:12px;border:1px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));background:linear-gradient(155deg,rgba(0,229,160,.14),rgba(4,12,16,.72));color:var(--shd-win-ink,#eafff6);font:800 14px Rajdhani,sans-serif;letter-spacing:.06em;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,212,94,.2),0 4px 12px rgba(0,0,0,.35);transition:transform .12s ease,box-shadow .15s ease,border-color .15s ease}' +
        '.shd-fish-btn:hover{border-color:var(--shd-win-emerald-strong,rgba(0,229,160,.78));box-shadow:0 0 16px rgba(0,229,160,.25),inset 0 1px 0 rgba(255,212,94,.28)}' +
        '.shd-fish-btn:active{transform:scale(.97)}' +
        '.shd-fish-btn:focus-visible{outline:2px solid var(--shd-win-gold,#ffd45e);outline-offset:2px}' +
        '.shd-fish-btn[aria-pressed="true"]{border-color:var(--shd-win-gold,#ffd45e);box-shadow:0 0 0 1px var(--shd-win-gold,#ffd45e),0 0 16px rgba(255,212,94,.35)}' +
        '.shd-fish-btn-primary{background:linear-gradient(155deg,rgba(0,229,160,.24),rgba(4,12,16,.72));border-color:var(--shd-win-emerald-strong,rgba(0,229,160,.78))}' +
        '.shd-fish-cast{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:9500;display:none}' +
        '.shd-fish-reel{margin-top:12px;width:100%}' +
        '.shd-fish-catch{display:none;margin-top:6px}' +
        '.shd-fish-stats{margin-top:8px;text-align:left}' +
        '.shd-fish-row{display:flex;justify-content:space-between;gap:12px;padding:5px 2px;border-bottom:1px solid rgba(0,229,160,.16);font-size:13px}' +
        '.shd-fish-row b{font-weight:800}' +
        '.shd-fish-row span:first-child{color:var(--shd-win-muted,#a9c8ba);text-transform:uppercase;letter-spacing:.08em;font-size:12px}' +
        '.shd-fish-chip{color:var(--shd-win-gold,#ffd45e);border:1px solid var(--shd-win-gold-soft,rgba(255,212,94,.42));border-radius:999px;padding:1px 10px}' +
        '.shd-fish-actions{display:flex;gap:10px;margin-top:12px}' +
        '.shd-fish-actions .shd-fish-btn{flex:1}' +
        '@media (max-width:700px){.shd-fish-win{width:94vw;bottom:118px;padding:16px}.shd-fish-cast{bottom:118px}.shd-fish-btn{min-height:48px;font-size:15px}.shd-fish-title{font-size:17px}}' +
        '@media (prefers-reduced-motion:reduce){.shd-fish-win{animation:none}.shd-fish-btn{transition:none}}';
      document.head.appendChild(st);
    }
    function buildDom() {
      if (typeof document === 'undefined' || castBtn) return;
      fishStyle();
      castBtn = document.createElement('button'); castBtn.type = 'button'; castBtn.className = 'shd-fish-btn shd-fish-btn-primary shd-fish-cast'; castBtn.textContent = castLabel;
      castBtn.onclick = function () { cast(); }; document.body.appendChild(castBtn);
      panel = document.createElement('div'); panel.className = 'shd-fish-win'; panel.setAttribute('role', 'status');
      panel.innerHTML = '<div data-title class="shd-fish-title">BITE! — hold R / REEL, keep tension in the green</div>' +
        '<div data-rod class="shd-fish-rod">Hand Line</div>' +
        '<div data-fight>' +
        '<div class="shd-fish-tension"><div data-n class="shd-fish-needle"></div></div>' +
        '<div class="shd-fish-dist"><div data-d class="shd-fish-distfill"></div></div>' +
        '<div data-s class="shd-fish-status">Tension green · fish stamina 100%</div>' +
        '<button type="button" data-r class="shd-fish-btn shd-fish-btn-primary shd-fish-reel" aria-pressed="false">HOLD TO REEL</button>' +
        '</div>' +
        '<div data-catch class="shd-fish-catch"><div data-fish></div><div data-stats class="shd-fish-stats"></div>' +
        '<div class="shd-fish-actions"><button type="button" data-again class="shd-fish-btn shd-fish-btn-primary">CAST AGAIN (R)</button>' +
        '<button type="button" data-close class="shd-fish-btn">CLOSE</button></div></div>';
      tensionNeedle = panel.querySelector('[data-n]'); distFill = panel.querySelector('[data-d]'); titleEl = panel.querySelector('[data-title]'); statusEl = panel.querySelector('[data-s]');
      fightEl = panel.querySelector('[data-fight]'); catchEl = panel.querySelector('[data-catch]'); rodEl = panel.querySelector('[data-rod]'); statsEl = panel.querySelector('[data-stats]');
      reelBtn = panel.querySelector('[data-r]'); againBtn = panel.querySelector('[data-again]'); closeBtn = panel.querySelector('[data-close]');
      reelBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); setReel(true); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { reelBtn.addEventListener(ev, function () { setReel(false); }); });
      againBtn.addEventListener('click', function () { cast(); });
      closeBtn.addEventListener('click', function () { catchCard = null; catchCardT = 0; render(); });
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
        if (fight) { tensionNeedle.style.left = 'calc(' + Math.round(Math.min(1.1, s.tension) / 1.1 * 100) + '% - 2px)'; distFill.style.width = Math.round(s.dist * 100) + '%'; if (reelBtn) reelBtn.setAttribute('aria-pressed', reeling ? 'true' : 'false'); if (titleEl) titleEl.textContent = s.fightPhase === 'bite' ? 'BITE! — hold R / REEL' : s.surging ? 'FISH RUNNING — ease off' : s.band === 'danger' ? 'DANGER — ease off' : s.band === 'slack' ? 'SLACK — reel in' : 'FISH ON — keep tension in the green'; if (statusEl) statusEl.textContent = 'Tension ' + s.band + ' · fish stamina ' + Math.round(s.staminaK * 100) + '% · line out ' + Math.round(s.dist * 100) + '%'; }
        else if (card) { if (titleEl) titleEl.textContent = 'CAUGHT — ' + card.name; var fishBox = catchEl ? catchEl.querySelector('[data-fish]') : null; if (fishBox) fishBox.innerHTML = fishSvg(card.look); if (statsEl) statsEl.innerHTML =
          '<div class="shd-fish-row"><span>Rarity</span><b class="shd-fish-chip">' + card.rarity + '</b></div>' +
          '<div class="shd-fish-row"><span>Fight</span><b>' + card.fight + '</b></div>' +
          '<div class="shd-fish-row"><span>Weight</span><b>' + card.kg + ' kg</b></div>' +
          '<div class="shd-fish-row"><span>Length</span><b>' + card.length_cm + ' cm</b></div>' +
          (card.itemsText ? '<div class="shd-fish-row"><span>Stored in your bag</span><b>' + card.itemsText + '</b></div>' : '') +
          (card.practiceNotice ? '<div class="shd-fish-row"><span>Practice</span><b>' + card.practiceNotice + '</b></div>' : ''); }
      }
    }
    function onKeyDown(e) { if (e.code !== 'KeyR' || e.repeat || /input|textarea|select/i.test((document.activeElement || {}).tagName || '')) return; if (fight) setReel(true); else cast(); }
    function onKeyUp(e) { if (e.code === 'KeyR') setReel(false); }
    if (typeof document !== 'undefined' && root.addEventListener) { root.addEventListener('keydown', onKeyDown); root.addEventListener('keyup', onKeyUp); }
    if (o.autoTick !== false && typeof setInterval !== 'undefined') timer = setInterval(function () { var now = Date.now(), dt = lastT ? (now - lastT) / 1000 : 0.05; lastT = now; tick(dt); }, 50);
    render();
    return { cast: cast, setReel: setReel, tick: tick, state: state, dispose: function () { if (timer) clearInterval(timer); if (castBtn) castBtn.remove(); if (panel) panel.remove(); castBtn = panel = reelBtn = againBtn = closeBtn = statsEl = null; if (root.removeEventListener) { root.removeEventListener('keydown', onKeyDown); root.removeEventListener('keyup', onKeyUp); } } };
  }
  root.WorldFishingHost = { create: create, reefAnchor: reefAnchor, REEF_R: REEF_R, ROD_TIER: ROD_TIER };
})(typeof window !== 'undefined' ? window : globalThis);
