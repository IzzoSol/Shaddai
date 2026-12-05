/* world-intro-pick.js — intro screen: character pick + realm pick (2026-11-30).
 *
 * Flow: cinematic title -> character pick -> realm pick -> enter.
 * Character pick shows ONLY the real 15 full-body characters:
 *   7 council agents (SHADDAI, ZEROX, ORACLE, NEXUS, TURTLE, QUILL, PIKADON)
 *   8 Forge archetypes (Vanguard, Ghost, Artisan, Oracle, Street-Deity,
 *   Gaia-Link, Psionic, Harvester).
 * VILLAIN is not selectable (possible 16th character, unruled). Leadr,
 * Lantern/NPC small bodies and chibi bodies are not characters and never
 * appear here. Every portrait/hero/realm image below is OUR OWN render
 * of the real GLBs / real realm models (public/assets/intro-art/,
 * rendered 2026-11-30 — Israel: "Don't use those pictures make our
 * own"). No shipped action art, no reference photos. GLB paths kept
 * alongside so the host can swap the still for the live body.
 *
 * Realm pick lists the real layout realms. Entering routes the choice
 * through WorldSpawnPoints (spawnForRealm, falling back to resolve() at
 * the biome centre for realms without a transit station) so the pick
 * lands the player on a checked safe spawn, then persists the choice.
 *
 * Player-character structure (play AS an agent vs an archetype vs a bot
 * complement) is still Israel's ruling: this screen only records the
 * pick, so either ruling fits without rebuilding the flow.
 *
 * Classic script. Pure helpers exported for Node tests (same pattern as
 * world-spawn-points.js). DOM mount stays opt-in: WorldIntroPick.mount(el).
 * Host boot wiring (2026-12-01): WorldIntroPick.autoMount() shows the pick
 * only when autoShowDecision() says so, gates #enterBtn until the pick
 * completes, skips instantly for a valid saved pick, and fails open if the
 * mount throws — entry is never trapped by a broken pick screen.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'shaddai.introPick.v1';

  // ── The real 15 ────────────────────────────────────────────────────────
  var COUNCIL = [
    { id: 'shaddai', name: 'SHADDAI', group: 'council', role: 'The Source — organisation and the whole picture', color: '#ffd45e' },
    { id: 'zerox',   name: 'ZEROX',   group: 'council', role: 'Markets — trading, risk, the honest number',     color: '#27e0ff' },
    { id: 'oracle',  name: 'ORACLE',  group: 'council', role: 'Prediction — pattern, foresight, crowds',        color: '#c084fc' },
    { id: 'nexus',   name: 'NEXUS',   group: 'council', role: 'Builder — building, engineering, tools',         color: '#34e5b0' },
    { id: 'turtle',  name: 'TURTLE',  group: 'council', role: 'Design — design, music, nature',                 color: '#1fd6c4' },
    { id: 'quill',   name: 'QUILL',   group: 'council', role: 'Words — story, language, the written record',    color: '#b98cff' },
    { id: 'pikadon', name: 'PIKADON', group: 'council', role: 'Security — guard, shield, prevention',           color: '#ff5a6e' }
  ].map(function (c) {
    var code = c.id.toUpperCase();
    c.portrait = '/assets/intro-art/' + c.id + '-portrait.webp';
    c.hero = '/assets/intro-art/' + c.id + '-hero.webp';
    c.glb = '/assets/agents/' + code + '.glb';
    return c;
  });

  var ARCHETYPES = [
    { id: 'vanguard',     name: 'Vanguard',     role: 'Front-line guard',        color: '#e8c45c' },
    { id: 'ghost',        name: 'Ghost',        role: 'Quiet scout',             color: '#9fd8ff' },
    { id: 'artisan',      name: 'Artisan',      role: 'Maker and repairer',      color: '#ffb37a' },
    { id: 'oracle-forge', name: 'Oracle',       role: 'Star reader (Forge body, distinct from agent ORACLE)', color: '#c9a8ff' },
    { id: 'street-deity', name: 'Street-Deity', role: 'City guardian',           color: '#ff7ad9' },
    { id: 'gaia-link',    name: 'Gaia-Link',    role: 'Nature keeper',           color: '#7ae08a' },
    { id: 'psionic',      name: 'Psionic',      role: 'Mind fighter',            color: '#8ab8ff' },
    { id: 'harvester',    name: 'Harvester',    role: 'Field worker',            color: '#ffd98a' }
  ].map(function (c) {
    var file = c.id === 'oracle-forge' ? 'oracle' : c.id;
    c.group = 'forge';
    c.portrait = '/assets/intro-art/' + c.id + '-portrait.webp';
    c.hero = '/assets/intro-art/' + c.id + '-hero.webp';
    c.glb = '/assets/forge-models/' + file + '-final.glb';
    return c;
  });

  var CHARACTERS = COUNCIL.concat(ARCHETYPES);
  var BY_ID = {};
  CHARACTERS.forEach(function (c) { BY_ID[c.id] = c; });

  // ── Real realms (mirror of world-layout biomes/stations) ──────────────
  // station: transit station id used by WorldSpawnPoints.spawnForRealm.
  // art: OUR OWN render of the realm's real models (intro-art assets);
  // the host may override per realm via opts.realmArt[realmId].
  var REALMS = [
    { id: 'grid',       name: 'The Grid',       station: 'central',   color: '#27e0ff', line: 'The ringed city around the Source. Start at the centre.' },
    { id: 'desert',     name: 'Sand Sea',       station: 'desert',    color: '#ff7a18', line: 'Desert Terminal outposts in open dunes.' },
    { id: 'arctic',     name: 'Arctic Vault',   station: 'arctic',    color: '#aaddff', line: 'Snow outposts under white mountains.' },
    { id: 'void',       name: 'Deep Void',      station: 'rift',      color: '#9b59f5', line: 'Dark towers under a violet vortex sky.' },
    { id: 'volcano',    name: 'Emberfall',      station: 'forge',     color: '#ff5a3c', line: 'Forge towers and lava ground.' },
    { id: 'forest',     name: 'Quill Forest',   station: null,        color: '#3ddc84', line: 'Tall trees and the amphitheatre clearing.' },
    { id: 'meadow',     name: 'Meadowfields',   station: 'meadow',    color: '#8fd06a', line: 'Open fields and mushroom-pod homes.' },
    { id: 'ocean',      name: 'Crystal Sea',    station: 'harbor',    color: '#4ad8e0', line: 'Reef water, docks and boats.' },
    { id: 'suburb',     name: 'The Suburbs',    station: 'suburb',    color: '#9aa8b8', line: 'Hab blocks and the megatower skyline.' },
    { id: 'darkforest', name: 'Darkforest',     station: 'darkvault', color: '#5a7a9a', line: 'The dark castle realm. Hard ground.' }
  ].map(function (r) { r.art = '/assets/intro-art/realm-' + r.id + '.webp'; return r; });
  var REALM_BY_ID = {};
  REALMS.forEach(function (r) { REALM_BY_ID[r.id] = r; });

  // ── Pure flow ──────────────────────────────────────────────────────────
  // Unlock order (2026-11-30): archetypes start; council agents unlock via
  // WorldCharacterUnlock when a store is attached (mount always attaches
  // one). Without a store the legacy permissive flow is unchanged.
  function createState(saved, unlocks) {
    var s = { screen: 'title', characterId: null, realmId: null, entered: null, unlocks: unlocks || null, trial: false, unlockMoment: null };
    if (saved && BY_ID[saved.characterId]) s.characterId = saved.characterId;
    if (saved && REALM_BY_ID[saved.realmId]) s.realmId = saved.realmId;
    return s;
  }
  function start(s) { if (s.screen === 'title') s.screen = 'character'; return s; }
  function endTrial(s) {
    if (s.unlocks && typeof s.unlocks.endTrial === 'function') s.unlocks.endTrial();
    s.trial = false;
  }
  function pickCharacter(s, id) {
    if (!BY_ID[id]) return { ok: false, error: 'unknown-character' };
    if (s.unlocks && !s.unlocks.isUnlocked(id)) {
      return { ok: false, error: 'locked', character: BY_ID[id], unlockText: s.unlocks.unlockText(id), trialAvailable: !!s.unlocks.config.trialEnabled };
    }
    endTrial(s);
    s.characterId = id; s.screen = 'realm';
    return { ok: true, character: BY_ID[id] };
  }
  // Trial: play a locked agent for fun. Nothing saves — enter() skips the
  // persisted choice and the unlock store refuses every progress write.
  function trialPick(s, id) {
    if (!BY_ID[id]) return { ok: false, error: 'unknown-character' };
    if (!s.unlocks) return { ok: false, error: 'trial-unavailable' };
    var out = s.unlocks.beginTrial(id);
    if (!out.ok) return out;
    s.trial = true; s.characterId = id; s.screen = 'realm';
    return { ok: true, character: BY_ID[id], trial: true };
  }
  function pickRealm(s, id) {
    if (!REALM_BY_ID[id]) return { ok: false, error: 'unknown-realm' };
    s.realmId = id;
    return { ok: true, realm: REALM_BY_ID[id] };
  }
  function back(s) {
    if (s.screen === 'realm') { endTrial(s); s.screen = 'character'; }
    else if (s.screen === 'character') { endTrial(s); s.screen = 'title'; }
    return s;
  }

  // Route the realm choice through the safe-spawn resolver.
  function resolveEntry(s, env) {
    env = env || {};
    if (!s.characterId) return { ok: false, error: 'pick-a-character-first' };
    if (s.unlocks && !s.trial && !s.unlocks.isUnlocked(s.characterId)) return { ok: false, error: 'locked', unlockText: s.unlocks.unlockText(s.characterId) };
    if (!s.realmId) return { ok: false, error: 'pick-a-realm-first' };
    var SP = env.spawnPoints || (root && root.WorldSpawnPoints);
    var layout = env.layout || (root && root.WORLD_LAYOUT);
    if (!SP || !layout) return { ok: false, error: 'spawn-resolver-unavailable' };
    var realm = REALM_BY_ID[s.realmId];
    var spawn = SP.spawnForRealm(layout, realm.id, env.spawnOpts || {});
    if (!spawn) {
      // No transit station (Quill Forest): resolve at the biome centre so
      // the pick still lands on a checked safe spawn.
      var biome = (layout.biomes || []).filter(function (b) { return b.id === realm.id; })[0];
      if (!biome) return { ok: false, error: 'no-spawn-for-realm' };
      spawn = SP.resolve({ x: biome.center[0], z: biome.center[1], face: { x: 0, z: 0 }, kind: 'realm' }, env.spawnOpts || {});
      spawn.realm = realm.id; spawn.name = realm.name; spawn.stationId = null;
    }
    return { ok: true, character: BY_ID[s.characterId], realm: realm, spawn: spawn };
  }

  function enter(s, env) {
    env = env || {};
    var plan = resolveEntry(s, env);
    if (!plan.ok) return plan;
    var SP = env.spawnPoints || (root && root.WorldSpawnPoints);
    if (env.player && SP && typeof SP.apply === 'function') SP.apply(env.player, plan.spawn);
    s.screen = 'done';
    s.entered = {
      characterId: plan.character.id, realmId: plan.realm.id,
      spawn: { x: plan.spawn.x, y: plan.spawn.y, z: plan.spawn.z, yaw: plan.spawn.yaw, ok: plan.spawn.ok, name: plan.spawn.name || plan.realm.name },
      savedAt: env.now || null, trial: !!s.trial
    };
    // Trial sessions persist nothing: no saved choice, no progress writes.
    if (env.storage && !s.trial) { try { env.storage.setItem(STORAGE_KEY, JSON.stringify(s.entered)); } catch (e) {} }
    return { ok: true, entered: s.entered, character: plan.character, realm: plan.realm, spawn: plan.spawn, trial: !!s.trial };
  }

  function loadSaved(storage) {
    if (!storage) return null;
    try { var raw = storage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }

  // ── Auto-show decision (pure; no DOM, no storage writes) ───────────────
  // A saved pick skips the intro only when it still names a real roster
  // character and a real realm, was not a trial session (trials persist
  // nothing), and — when an unlock store is attached — the character is
  // unlocked. Council and Forge ids stay in separate namespaces here
  // ('oracle' the agent vs 'oracle-forge' the archetype), so a saved pick
  // can never validate against the wrong body.
  function isValidSavedPick(saved, unlocks) {
    if (!saved || typeof saved !== 'object') return false;
    if (saved.trial) return false;
    if (!BY_ID[saved.characterId] || !REALM_BY_ID[saved.realmId]) return false;
    if (unlocks && typeof unlocks.isUnlocked === 'function' && !unlocks.isUnlocked(saved.characterId)) return false;
    return true;
  }
  function autoShowDecision(saved, unlocks) {
    if (!saved || typeof saved !== 'object') return { show: true, reason: 'no-saved-pick', characterId: null, realmId: null };
    var characterId = BY_ID[saved.characterId] ? saved.characterId : null;
    var realmId = REALM_BY_ID[saved.realmId] ? saved.realmId : null;
    if (saved.trial || !characterId || !realmId) return { show: true, reason: 'invalid-saved-pick', characterId: characterId, realmId: realmId };
    if (unlocks && typeof unlocks.isUnlocked === 'function' && !unlocks.isUnlocked(characterId)) {
      return { show: true, reason: 'saved-pick-locked', characterId: characterId, realmId: realmId };
    }
    return { show: false, reason: 'valid-saved-pick', characterId: characterId, realmId: realmId };
  }
  function shouldAutoShow(saved, unlocks) { return autoShowDecision(saved, unlocks).show; }

  // ── DOM mount (opt-in; host decides when to show it) ───────────────────
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  var DIAMOND = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 L22 12 L12 22 L2 12 Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';

  var STYLE = '.ip-sim{font-size:11px;letter-spacing:.12em;color:#ffd45e;text-transform:uppercase;margin-bottom:10px}'
    + '.ip-title{text-align:center;padding:18px 8px}.ip-title h1{font-size:44px;letter-spacing:.18em;margin:10px 0 4px;color:#eafff6}'
    + '.ip-title p{color:#a9c8ba;font-size:16px}.ip-h{font-size:20px;letter-spacing:.06em;margin:4px 0 12px;color:#eafff6}'
    + '.ip-note{color:#a9c8ba;font-size:13px;margin:6px 0 12px}'
    + '.ip-hero{position:relative;border:2px solid var(--ip-c,#00e5a0);border-radius:16px;overflow:hidden;min-height:210px;background:#04120c;margin-bottom:12px}'
    + '.ip-hero img{width:100%;height:230px;object-fit:contain;object-position:center;display:block;background:#04120c}'
    + '.ip-hero-txt{position:absolute;left:0;right:0;bottom:0;padding:26px 14px 12px;background:linear-gradient(transparent,rgba(2,8,6,.94))}'
    + '.ip-name{font-size:28px;font-weight:800;letter-spacing:.08em;color:#fff}.ip-role{font-size:14px;color:#cfeee0;margin-top:2px}'
    + '.ip-group{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#ffd45e;margin-top:4px}'
    + '.ip-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:12px}'
    + '.ip-cell{min-height:104px;border:2px solid rgba(0,229,160,.35);border-radius:12px;background:rgba(4,16,12,.85);color:#eafff6;padding:4px;cursor:pointer}'
    + '.ip-cell img{width:100%;height:78px;object-fit:contain;object-position:center;border-radius:8px;display:block;background:#04120c}'
    + '.ip-cell span{display:block;font-size:10px;letter-spacing:.05em;margin-top:3px;white-space:nowrap;overflow:hidden}'
    + '.ip-cell.ip-on{border-color:#ffd45e;box-shadow:0 0 14px rgba(255,212,94,.45)}'
    + '.ip-realms{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}'
    + '.ip-realm{position:relative;min-height:104px;border:2px solid var(--ip-c,#00e5a0);border-radius:14px;background:linear-gradient(160deg,rgba(255,255,255,.06),rgba(2,8,6,.92));color:#eafff6;text-align:left;padding:10px;cursor:pointer;overflow:hidden}'
    + '.ip-realm img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.55}'
    + '.ip-rname{position:relative;display:block;font-size:16px;font-weight:800;letter-spacing:.04em;text-shadow:0 2px 8px #000}'
    + '.ip-rline{position:relative;display:block;font-size:12px;color:#d8f2e4;margin-top:4px;text-shadow:0 2px 8px #000}'
    + '.ip-realm.ip-on{box-shadow:0 0 0 2px #ffd45e,0 0 16px rgba(255,212,94,.4)}'
    + '.ip-row{display:flex;gap:10px;justify-content:space-between;align-items:center}'
    + '.ip-btn{min-height:48px;padding:10px 18px;border:2px solid rgba(0,229,160,.6);border-radius:12px;background:rgba(4,16,12,.9);color:#eafff6;font-size:15px;cursor:pointer}'
    + '.ip-btn.ip-big{border-color:#ffd45e;font-weight:700}.ip-btn[disabled]{opacity:.4;cursor:default}'
    + '.ip-code{min-height:48px;flex:1;padding:10px;border:2px solid rgba(0,229,160,.6);border-radius:12px;background:rgba(4,16,12,.9);color:#eafff6;font-size:15px}'
    + '@media (max-width:520px){.ip-grid{grid-template-columns:repeat(3,1fr)}.ip-realms{grid-template-columns:1fr}.ip-title h1{font-size:34px}}';

  function mount(el, opts) {
    opts = opts || {};
    if (!el || typeof document === 'undefined') return null;
    if (!document.getElementById('ip-style')) {
      var st = document.createElement('style'); st.id = 'ip-style'; st.textContent = STYLE; document.head.appendChild(st);
    }
    var storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    var unlocks = opts.unlocks || (root && root.WorldCharacterUnlock ? root.WorldCharacterUnlock.create(storage, opts.unlockConfig) : null);
    var state = createState(loadSaved(storage), unlocks);
    if (unlocks) {
      var fresh = unlocks.evaluate(root && root.WorldCharacterUnlock ? root.WorldCharacterUnlock.progressFrom(opts.progressEnv || {}) : { totalExp: 0, missions: 0 }, opts.now);
      if (fresh.length) state.unlockMoment = fresh[0];
      if (state.characterId && !unlocks.isUnlocked(state.characterId)) state.characterId = null;
    }
    var art = opts.realmArt || {};
    el.classList.add('shd-window');
    el.setAttribute('data-intro-pick', '1');

    function isLocked(c) { return !!(unlocks && !unlocks.isUnlocked(c.id)); }
    function heroHTML(c) {
      var locked = isLocked(c);
      return '<div class="ip-hero" style="--ip-c:' + esc(c.color) + '">'
        + '<img alt="" src="' + esc(c.hero) + '"' + (locked ? ' style="filter:grayscale(.85) brightness(.55)"' : '') + '>'
        // The hero render already carries the name/role/group in the image;
        // the overlay only adds lock state so nothing doubles up.
        + (locked ? '<div class="ip-hero-txt"><div class="ip-name">' + esc(c.name) + ' · Locked</div>'
          + '<div class="ip-role">' + esc(unlocks.unlockText(c.id)) + '</div>'
          + (unlocks.config.trialEnabled ? '<div class="ip-role">Try for fun — progress won\'t save until unlocked</div>' : '')
          + '</div>' : '')
        + '</div>';
    }
    function cellHTML(c, sel) {
      var locked = isLocked(c);
      return '<button class="ip-cell' + (c.id === sel.id ? ' ip-on' : '') + '" data-char="' + esc(c.id) + '" aria-pressed="' + (c.id === sel.id) + '">'
        + '<img alt="" src="' + esc(c.portrait) + '"' + (locked ? ' style="filter:grayscale(.85) brightness(.55)"' : '') + '><span>' + esc(c.name) + (locked ? ' · Locked' : '') + '</span></button>';
    }
    function render() {
      var h = '<div class="ip-sim">SIM · intro pick — local proof</div>';
      if (state.screen === 'title') {
        h += '<div class="ip-title">' + DIAMOND + '<h1>SHADDAI</h1><p>Pick your character. Pick your realm. Enter.</p>'
          + '<button class="ip-btn ip-big" data-act="start">Start</button>'
          + (state.characterId ? '<p class="ip-note">Last pick: ' + esc(BY_ID[state.characterId].name) + ' · ' + esc(REALM_BY_ID[state.realmId] ? REALM_BY_ID[state.realmId].name : '') + '</p>' : '')
          + '</div>';
      } else if (state.unlockMoment && BY_ID[state.unlockMoment]) {
        var um = BY_ID[state.unlockMoment];
        h += '<h2 class="ip-h">Unlocked</h2>' + heroHTML(um)
          + '<p class="ip-note">' + esc(um.name) + ' joins you. Progress now saves with ' + esc(um.name) + '.</p>'
          + '<div class="ip-row"><span></span><button class="ip-btn ip-big" data-act="unlock-ok">Continue</button></div>';
      } else if (state.screen === 'character') {
        var sel = BY_ID[state.characterId] || ARCHETYPES[0];
        var selLocked = isLocked(sel);
        h += '<h2 class="ip-h">Choose your character</h2>'
          + '<p class="ip-note">Start with a side character. The main agents unlock as you play.</p>' + heroHTML(sel)
          + '<div class="ip-group">Side characters — start here</div>'
          + '<div class="ip-grid" role="listbox" aria-label="Side characters">' + ARCHETYPES.map(function (c) { return cellHTML(c, sel); }).join('') + '</div>'
          + '<div class="ip-group">Main agents</div>'
          + '<div class="ip-grid" role="listbox" aria-label="Main agents">' + COUNCIL.map(function (c) { return cellHTML(c, sel); }).join('') + '</div>'
          + (selLocked && unlocks.config.unlockPath !== 'progression'
            ? '<div class="ip-row"><input class="ip-code" data-code placeholder="Unlock code" aria-label="Unlock code"><button class="ip-btn" data-act="code">Unlock with code</button></div>' : '')
          + (state.codeError ? '<p class="ip-note">' + esc(state.codeError) + '</p>' : '')
          + '<div class="ip-row"><button class="ip-btn" data-act="back">Back</button>'
          + (selLocked
            ? (unlocks.config.trialEnabled ? '<button class="ip-btn ip-big" data-act="trial">Try ' + esc(sel.name) + ' for fun</button>' : '<button class="ip-btn ip-big" disabled>Locked</button>')
            : '<button class="ip-btn ip-big" data-act="confirm-char">Use ' + esc(sel.name) + '</button>')
          + '</div>';
      } else if (state.screen === 'realm') {
        var c2 = BY_ID[state.characterId];
        h += '<h2 class="ip-h">Choose your starting realm</h2>'
          + '<p class="ip-note">' + esc(c2.name) + ' starts where you pick. You can travel after.</p>'
          + (state.trial ? '<p class="ip-note">Trial — progress won\'t save until unlocked.</p>' : '')
          + '<div class="ip-realms">' + REALMS.map(function (r) {
            var img = '<img alt="" src="' + esc(art[r.id] || r.art) + '">';
            return '<button class="ip-realm' + (r.id === state.realmId ? ' ip-on' : '') + '" data-realm="' + esc(r.id) + '" style="--ip-c:' + esc(r.color) + '">'
              + img + '<span class="ip-rname">' + esc(r.name) + '</span><span class="ip-rline">' + esc(r.line) + '</span></button>';
          }).join('') + '</div>'
          + '<div class="ip-row"><button class="ip-btn" data-act="back">Back</button>'
          + '<button class="ip-btn ip-big" data-act="enter"' + (state.realmId ? '' : ' disabled') + '>Enter the realm</button></div>';
      } else {
        var e = state.entered || {};
        h += '<div class="ip-title"><h2 class="ip-h">You are in</h2>'
          + '<p>' + esc(BY_ID[e.characterId] ? BY_ID[e.characterId].name : '') + ' · ' + esc(REALM_BY_ID[e.realmId] ? REALM_BY_ID[e.realmId].name : '') + '</p>'
          + '<p class="ip-note">Spawn: ' + esc(e.spawn && e.spawn.name ? e.spawn.name : '') + ' (safe spawn checked)</p></div>';
      }
      el.innerHTML = h;
      el.querySelectorAll('[data-char]').forEach(function (b) { b.addEventListener('click', function () { state.characterId = b.getAttribute('data-char'); render(); }); });
      el.querySelectorAll('[data-realm]').forEach(function (b) { b.addEventListener('click', function () { pickRealm(state, b.getAttribute('data-realm')); render(); }); });
      el.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('click', function () {
          var act = b.getAttribute('data-act');
          if (act === 'start') start(state);
          else if (act === 'back') back(state);
          else if (act === 'unlock-ok') state.unlockMoment = null;
          else if (act === 'trial') trialPick(state, state.characterId);
          else if (act === 'code') {
            var inp = el.querySelector('[data-code]');
            var out2 = unlocks ? unlocks.tryCode(state.characterId, inp ? inp.value : '', opts.now) : { ok: false };
            if (out2.ok) { state.codeError = null; state.unlockMoment = state.characterId; }
            else state.codeError = 'That code did not unlock ' + (BY_ID[state.characterId] ? BY_ID[state.characterId].name : 'this agent') + '.';
          }
          else if (act === 'confirm-char') pickCharacter(state, state.characterId || ARCHETYPES[0].id);
          else if (act === 'enter') {
            var out = enter(state, { storage: storage, player: opts.player, spawnOpts: opts.spawnOpts, now: opts.now });
            if (!out.ok) { state.screen = 'realm'; }
            if (typeof opts.onEnter === 'function') opts.onEnter(out);
          }
          render();
        });
      });
    }
    render();
    return { state: state, render: render };
  }

  // ── Auto-mount (host boot wiring) ──────────────────────────────────────
  // Shows the pick at boot when autoShowDecision() says show, and holds
  // #enterBtn (capture-phase, so the host's own entry handler never runs
  // early) until the pick completes. A held or already-ready entry replays
  // on completion; an entry attempted before the world is ready simply
  // proceeds when the host fires it. Any mount error fails open: the gate
  // lifts, the overlay is removed, and boot continues untouched.
  function autoMount(opts) {
    opts = opts || {};
    if (typeof document === 'undefined' || !document.body) return { ok: false, shown: false, reason: 'no-dom' };
    if (root && root.__introPickAuto && root.__introPickAuto.active) return root.__introPickAuto;
    var btnId = opts.enterButtonId || 'enterBtn';
    var gate = { held: false, released: false };
    var host = null, handle = null;
    function getBtn() { try { return document.getElementById(btnId); } catch (e) { return null; } }
    function entryReady() { var b = getBtn(); return !!(b && (b.classList.contains('show') || (root && root.__loadPlayable))); }
    function onEnterClick(ev) {
      if (gate.released) return;
      var b = getBtn(); if (!b) return;
      var t = ev.target;
      if (t !== b && !(b.contains && b.contains(t))) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      gate.held = true;
    }
    function release(replay) {
      if (gate.released) return;
      gate.released = true;
      document.removeEventListener('click', onEnterClick, true);
      var b = getBtn(); if (b) b.removeEventListener('click', onEnterClick, true);
      if (host && host.parentNode) host.parentNode.removeChild(host);
      if (handle) { handle.active = false; handle.shown = false; }
      if (replay && b && (gate.held || entryReady())) { try { b.click(); } catch (e) {} }
    }
    try {
      var storage = opts.storage || null;
      if (!storage) { try { storage = (typeof localStorage !== 'undefined' ? localStorage : null); } catch (e1) { storage = null; } }
      var unlocks = opts.unlocks || null;
      if (!unlocks && root && root.WorldCharacterUnlock) unlocks = root.WorldCharacterUnlock.create(storage, opts.unlockConfig);
      var decision = autoShowDecision(loadSaved(storage), unlocks);
      if (!decision.show) {
        var skipped = { ok: true, shown: false, active: false, reason: decision.reason, decision: decision };
        if (root) root.__introPickAuto = skipped;
        if (typeof opts.onSkip === 'function') { try { opts.onSkip(decision); } catch (e2) {} }
        return skipped;
      }
      document.addEventListener('click', onEnterClick, true);
      var btn0 = getBtn(); if (btn0) btn0.addEventListener('click', onEnterClick, true);
      host = document.createElement('div');
      host.id = opts.hostId || 'introPickAuto';
      host.setAttribute('role', 'dialog');
      host.setAttribute('aria-modal', 'true');
      host.setAttribute('aria-label', 'Choose your character and starting realm');
      host.style.cssText = 'position:fixed;inset:0;z-index:100001;display:flex;align-items:center;justify-content:center;padding:12px;overflow:auto;background:radial-gradient(120% 90% at 50% 42%,rgba(10,16,36,.94),rgba(4,6,13,.98));';
      var panel = document.createElement('div');
      panel.style.cssText = 'width:min(980px,96vw);max-height:94vh;overflow:auto;padding:20px;box-sizing:border-box;';
      host.appendChild(panel);
      document.body.appendChild(host);
      handle = { ok: true, shown: true, active: true, reason: decision.reason, decision: decision, release: function () { release(false); } };
      if (root) root.__introPickAuto = handle;
      var mounted = mount(panel, {
        storage: storage, unlocks: unlocks, unlockConfig: opts.unlockConfig, progressEnv: opts.progressEnv,
        now: opts.now, player: opts.player, spawnOpts: opts.spawnOpts, realmArt: opts.realmArt,
        onEnter: function (out) {
          if (typeof opts.onEnter === 'function') { try { opts.onEnter(out); } catch (e3) {} }
          if (out && out.ok) release(true);
        }
      });
      if (!mounted) throw new Error('intro-pick mount returned no handle');
      handle.state = mounted.state; handle.mounted = mounted;
      try { var first = panel.querySelector('[data-act="start"], [data-act]'); if (first && first.focus) first.focus({ preventScroll: true }); } catch (e4) {}
      return handle;
    } catch (err) {
      // Fail open: never trap entry behind a broken pick screen.
      var failed = { ok: false, shown: false, active: false, reason: 'mount-error', error: String((err && err.message) || err) };
      if (root) root.__introPickAuto = failed;
      if (typeof opts.onFailOpen === 'function') { try { opts.onFailOpen(err); } catch (e5) {} }
      release(true);
      return failed;
    }
  }

  var API = {
    STORAGE_KEY: STORAGE_KEY, CHARACTERS: CHARACTERS, COUNCIL: COUNCIL, ARCHETYPES: ARCHETYPES,
    REALMS: REALMS, createState: createState, start: start, pickCharacter: pickCharacter, trialPick: trialPick,
    pickRealm: pickRealm, back: back, resolveEntry: resolveEntry, enter: enter, loadSaved: loadSaved,
    isValidSavedPick: isValidSavedPick, autoShowDecision: autoShowDecision, shouldAutoShow: shouldAutoShow,
    mount: mount, autoMount: autoMount
  };
  if (root) root.WorldIntroPick = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
