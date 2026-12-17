/* world-dragon-shards.js — the eight dragon missions (owner 2026-10-23: "dragons sleeping in each terrain ... we can make it a mission to defeat
 * each and obtain the shard"). Each realm's dragon sleeps at its lair (world-dragons.js lairFor); beating it awards that realm's shard.
 *   WorldDragonShards.attach(dragonsApi)  - shows the mission tracker and announces a mission the first time you near a sleeping dragon
 *   WorldDragonShards.award(defeatedEvent) / owned() / list()
 * Shards are a story collectible only (no Sparks, no trade). CLIENT VIEW: stored in localStorage 'w3d_dragon_shards'; before shards unlock
 * anything of value the server must award and own them (PIKADON rule: the server is authoritative for items). ?shards=0 hides the tracker.
 */
(function (root) {
  'use strict';
  var KEY = 'w3d_dragon_shards', SEEN = 'w3d_dragon_missions_seen';
  var SHARD = { ice: 'Frost Shard', lava: 'Ember Shard', thorn: 'Verdant Shard', sand: 'Dune Shard', void: 'Void Shard', crystal: 'Tide Shard', lightning: 'Storm Shard', blight: 'Blight Shard' };
  function load(k) { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (e) { return {}; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { if (typeof console !== 'undefined') console.warn('[shards] save failed for ' + k + '; sweep/next grant retries', e && e.message); return false; } }   // lane17R9 D1: surface instead of silent swallow (a failed shard save leaves owned() false, so sweep re-drops and grant retries)
  var api = null, box = null, OPEN = 'w3d_dragon_tracker_open', peekUntil = 0, lastHtml = '';
  function owned() { return load(KEY); }
  function list() { var o = owned(); return (api && api.dragons || []).map(function (d) { return { id: d.id, name: d.name, element: d.element, shard: SHARD[d.element] || 'Dragon Shard', have: !!o[d.id], asleep: d.state === 'sleep' }; }); }
  // COMPACT TRACKER (2026-11-05, owner: "side popups ... make sure nothing is in the way"): a one-line chip by default; click to pin the full
  // list open (remembered). It peeks open for 6 s when something happens (mission briefing, shard won), then folds away again.
  function pinned() { try { return localStorage.getItem(OPEN) === '1'; } catch (e) { return false; } }
  function render() {
    if (!box || typeof document === 'undefined') return; var L = list(), n = L.filter(function (m) { return m.have; }).length, open = pinned() || Date.now() < peekUntil;
    var h = '<div style="font-weight:700;letter-spacing:.1em;color:#e8c45c;white-space:nowrap">DRAGON SHARDS ' + n + '/' + L.length + ' <span style="opacity:.7">' + (open ? '▾' : '▸') + '</span></div>' +
      (open ? L.map(function (m) { return '<div style="opacity:' + (m.have ? 1 : 0.75) + '">' + (m.have ? '◆ ' : '◇ ') + m.shard + (m.have ? '' : ' <span style="opacity:.6">- ' + m.name + '</span>') + '</div>'; }).join('') : '');
    if (h !== lastHtml) { box.innerHTML = h; lastHtml = h; }                                  // no DOM churn every 2 s when nothing changed
    box.style.padding = open ? '8px 11px' : '6px 11px';
  }
  function peek() { peekUntil = Date.now() + 6000; render(); setTimeout(render, 6100); }
  /* PHYSICAL SHARD DROP (lane03R): the defeat award used to be toast + tracker only. It now drops the shard in the
   * world through the existing mob pickup system (gem + ring + label, walk-over collect) and ownership lands only
   * when the player picks it up. Same shard, same storage, same toast on grant — no new item or value. If the pickup
   * system is unavailable (module missing/disabled), the award falls back to the old instant grant so a shard can
   * never be lost. A defeated-but-unclaimed shard is re-dropped by the sweep below (reload-safe: the dragon's defeat
   * persists, so 'defeated' will not fire again). */
  var pending = {};   // dragonId -> true while its shard drop is waiting in the world
  function grant(e) {
    var o = owned(), d = api && api.dragons.find(function (x) { return x.id === e.id; }), sh = SHARD[(d && d.element) || e.element] || 'Dragon Shard';
    if (!o[e.id]) { o[e.id] = { shard: sh, at: Date.now() }; save(KEY, o); }
    var L = list(), n = L.filter(function (m) { return m.have; }).length, total = L.length || n;   // count only current dragons: stale ids in storage must not inflate the tally past the total
    if (root.__toast) root.__toast('🐉 ' + (e.name || 'The dragon') + ' is defeated - you obtained the ' + sh + ' (' + n + '/' + total + ')'); peek();
    return { ok: true, msg: sh };
  }
  function dropAt(e, x, z) {
    if (!e || !e.id || owned()[e.id] || pending[e.id]) return false;
    var M = root.__mobs; if (!M || typeof M.spawnPickup !== 'function' || !isFinite(x) || !isFinite(z)) return false;
    var d = api && api.dragons.find(function (y) { return y.id === e.id; }), sh = SHARD[(d && d.element) || e.element] || 'Dragon Shard';
    var P = root.__w3dDebug && root.__w3dDebug.playerPos;   // set the drop a step toward the player so it clears the dragon's body
    if (P && isFinite(P.x) && isFinite(P.z)) { var U = 7 / 1.8, dx = P.x - x, dz = P.z - z, dl = Math.hypot(dx, dz); if (dl > 12 * U) { x += dx / dl * 12 * U; z += dz / dl * 12 * U; } }
    var p = M.spawnPickup('dragon-shard:' + e.id, x, z, { source: 'dragon-shard', kind: e.id, label: sh, onGrant: function () { pending[e.id] = false; return grant(e); } });
    if (!p) return false;
    pending[e.id] = true;
    if (root.__toast) root.__toast('🐉 ' + (e.name || 'The dragon') + ' is defeated - claim the ' + sh); peek();
    return true;
  }
  function sweep() {   // re-drop shards for dragons defeated in an earlier session (or before the pickup system was ready)
    if (!api || !api.dragons) return;
    api.dragons.forEach(function (d) {
      if (!d.defeated || owned()[d.id] || pending[d.id]) return;
      var e = { id: d.id, name: d.name, element: d.element };
      if (!dropAt(e, d.f && d.f.x, d.f && d.f.z)) grant(e);   // no pickup system: old instant award, shard never lost
    });
  }
  function award(e) {
    if (!e || !e.id) return;
    if (owned()[e.id]) { grant(e); return; }   // already claimed: keep the old idempotent toast, no second drop
    var d = api && api.dragons.find(function (x) { return x.id === e.id; });
    var x = e.pos && e.pos.x, z = e.pos && e.pos.z;
    if (!isFinite(x) && d && d.f) { x = d.f.x; z = d.f.z; }
    if (!dropAt(e, x, z)) grant(e);
  }
  function attach(dr) {
    api = dr; if (typeof document === 'undefined' || /[?&]shards=0\b/.test(location.search || '')) return;
    if (box) { render(); return; }   // re-attach (re-entry / debug) must not stack a second tracker box + interval
    box = document.createElement('div'); box.id = 'dragon-shards'; box.setAttribute('role', 'button'); box.setAttribute('tabindex', '0'); box.title = 'Dragon missions: click to show or hide the list';
    box.style.cssText = "position:fixed;right:14px;top:120px;z-index:40;font:600 11.5px/1.5 'Chakra Petch','IBM Plex Mono',ui-monospace,sans-serif;color:#e9f4ee;" +
      'background:linear-gradient(180deg,rgba(12,18,30,.88),rgba(5,8,15,.94));border:1px solid rgba(232,196,92,.34);border-radius:11px;padding:6px 11px;' +
      'box-shadow:0 6px 18px rgba(0,0,0,.5);pointer-events:auto;cursor:pointer;user-select:none;max-width:250px';
    var toggle = function () { try { localStorage.setItem(OPEN, pinned() ? '0' : '1'); } catch (e) { } peekUntil = 0; render(); };
    box.addEventListener('click', function (e) { e.stopPropagation(); toggle(); });
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    document.body.appendChild(box); render(); sweep();   // lane03R: a shard left unclaimed last session drops again at its dragon
    var seen = load(SEEN);
    setInterval(function () {   // mission briefing the first time you come within 700 m of a sleeping dragon
      var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P || !api) return; var U = 7 / 1.8;
      api.dragons.forEach(function (d) { if (seen[d.id] || d.defeated || owned()[d.id]) return; if (Math.hypot(d.f.x - P.x, d.f.z - P.z) / U < 700) { seen[d.id] = 1; save(SEEN, seen); peek(); if (root.__toast) root.__toast('Mission: ' + d.name + ' sleeps nearby - defeat it to claim the ' + (SHARD[d.element] || 'shard')); } });
      sweep();   // lane03R: keep an unclaimed shard drop present (also covers the pickup system arriving late)
      render();
    }, 2000);
  }
  root.WorldDragonShards = { attach: attach, award: award, owned: owned, list: list, SHARD: SHARD, pending: function () { return Object.keys(pending).filter(function (k) { return pending[k]; }); } };
})(typeof window !== 'undefined' ? window : globalThis);
