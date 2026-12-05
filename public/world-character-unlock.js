/* world-character-unlock.js — CHARACTER UNLOCK ORDER (2026-11-30, Israel:
 * "they need to start with one of the side characters first before they can
 * unlock the main agents" + "they can play for fun but maybe no saving or
 * something or on their account" + tentative "maybe not allowing unless they
 * have a code or something").
 *
 * Order: the 8 Forge archetypes (side characters) are the starting picks.
 * The 7 council agents start locked and unlock through real progression
 * (practice/exp counters + claimed missions) and/or a code, depending on
 * Israel's call — the mode is CONFIG, not settled here:
 *   unlockPath: 'progression' | 'code' | 'both'   (default 'both', PROPOSAL)
 *   trialEnabled: true | false                    (default true, PROPOSAL)
 * Locked agents may be tried for fun (trial): playable, but NOTHING saves —
 * no exp, no loot, no persistence, no unlock progress from trial play.
 * Codes are issued by Israel/the host through config.codes; with no codes
 * configured the code path fails closed. No Sparks prices, no pay-to-unlock.
 * All thresholds below are PROPOSAL values for Israel to tune.
 *
 *   WorldCharacterUnlock.create(storage?, config?) -> store
 *   store.isUnlocked(id) · store.unlockText(id, progress)
 *   store.evaluate(progress) -> [newly unlocked ids]  (persists)
 *   store.tryCode(id, code) -> { ok }                 (persists on success)
 *   store.beginTrial(id) -> session (savesBlocked) · store.endTrial()
 *   store.recordProgress(fn) — runs fn only outside trial; in trial the
 *     write is refused so a trial session persists zero progress.
 *   WorldCharacterUnlock.progressFrom(env) — reads real counters
 *     (WorldMoveUpgrades exp families + WorldQuests claimed missions).
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'shaddai.characterUnlocks.v1';
  var STARTERS = ['vanguard', 'ghost', 'artisan', 'oracle-forge', 'street-deity', 'gaia-link', 'psionic', 'harvester'];
  // PROPOSAL unlock thresholds — Israel to tune. totalExp = sum of the six
  // move-exp families (real actions only); missions = claimed board missions.
  var RULES = {
    turtle:  { totalExp: 30,  missions: 1 },
    quill:   { totalExp: 75,  missions: 2 },
    nexus:   { totalExp: 150, missions: 3 },
    oracle:  { totalExp: 225, missions: 4 },
    zerox:   { totalExp: 300, missions: 5 },
    pikadon: { totalExp: 450, missions: 7 },
    shaddai: { totalExp: 600, missions: 10 }
  };
  var LOCKED_IDS = Object.keys(RULES);
  var DEFAULT_CONFIG = { unlockPath: 'both', trialEnabled: true, codes: {} };

  function progressFrom(env) {
    env = env || {};
    var MU = env.moveUpgrades || (root && root.WorldMoveUpgrades);
    var Q = env.quests || (root && root.WorldQuests);
    var totalExp = 0;
    if (MU && typeof MU.exp === 'function') {
      ['combat', 'swim', 'fishing', 'forging', 'cooking', 'farming'].forEach(function (k) { totalExp += Math.max(0, +MU.exp(k) || 0); });
    }
    var missions = 0;
    if (Q && typeof Q.missions === 'function') {
      missions = Q.missions().filter(function (m) { return m && m.claimed; }).length;
    }
    return { totalExp: totalExp, missions: missions };
  }

  function create(storage, config) {
    var cfg = {
      unlockPath: (config && config.unlockPath) || DEFAULT_CONFIG.unlockPath,
      trialEnabled: config && typeof config.trialEnabled === 'boolean' ? config.trialEnabled : DEFAULT_CONFIG.trialEnabled,
      codes: (config && config.codes) || {}
    };
    if (['progression', 'code', 'both'].indexOf(cfg.unlockPath) < 0) cfg.unlockPath = 'both';
    var unlocked = {};
    var trial = null;
    function load() {
      if (!storage) return;
      try {
        var raw = storage.getItem(STORAGE_KEY);
        if (!raw) return;
        var p = JSON.parse(raw);
        if (p && p.unlocked) LOCKED_IDS.forEach(function (id) { if (p.unlocked[id]) unlocked[id] = p.unlocked[id]; });
      } catch (e) { /* fresh */ }
    }
    function save() {
      if (!storage) return true;
      try { storage.setItem(STORAGE_KEY, JSON.stringify({ unlocked: unlocked })); return true; } catch (e) { return false; }   // Loop2: a failed save must fail closed, never report an unlock that did not persist
    }
    load();

    function isStarter(id) { return STARTERS.indexOf(id) >= 0; }
    function isUnlocked(id) { return isStarter(id) || !!unlocked[id]; }
    function meets(id, progress) {
      var r = RULES[id]; if (!r || !progress) return false;
      return progress.totalExp >= r.totalExp && progress.missions >= r.missions;
    }
    function unlockText(id, progress) {
      var r = RULES[id]; if (!r) return '';
      if (isUnlocked(id)) return 'Unlocked';
      progress = progress || { totalExp: 0, missions: 0 };
      var parts = [];
      if (cfg.unlockPath !== 'code') {
        parts.push('Unlock: reach ' + r.totalExp + ' total exp and finish ' + r.missions + (r.missions === 1 ? ' mission' : ' missions')
          + ' (now ' + progress.totalExp + ' exp · ' + progress.missions + ' missions)');
      }
      if (cfg.unlockPath !== 'progression') parts.push('or enter an unlock code');
      return parts.join(' ');
    }
    // Plain read of the nearest locked agent and exactly what is still missing,
    // so the roster can say "next unlock" without inventing any numbers.
    function nextUnlock(progress) {
      progress = progress || { totalExp: 0, missions: 0 };
      var best = null;
      LOCKED_IDS.forEach(function (id) {
        if (unlocked[id]) return;
        var r = RULES[id];
        var expLeft = Math.max(0, r.totalExp - progress.totalExp);
        var missionsLeft = Math.max(0, r.missions - progress.missions);
        var score = expLeft + missionsLeft * 1000;
        if (!best || score < best.score) best = { id: id, expLeft: expLeft, missionsLeft: missionsLeft, score: score };
      });
      if (!best) return null;
      var bits = [];
      if (best.expLeft > 0) bits.push(best.expLeft + ' more exp');
      if (best.missionsLeft > 0) bits.push(best.missionsLeft + (best.missionsLeft === 1 ? ' more mission' : ' more missions'));
      return { id: best.id, expLeft: best.expLeft, missionsLeft: best.missionsLeft, text: 'Next unlock: ' + best.id.toUpperCase() + (bits.length ? ' — ' + bits.join(' and ') : ' — ready') };
    }
    function evaluate(progress, now) {
      var fresh = [];
      if (trial) return fresh; // trial play never earns unlock progress
      if (cfg.unlockPath === 'code') return fresh;
      LOCKED_IDS.forEach(function (id) {
        if (!unlocked[id] && meets(id, progress)) {
          unlocked[id] = { via: 'progression', at: now || null };
          fresh.push(id);
        }
      });
      if (fresh.length && !save()) { fresh.forEach(function (id) { delete unlocked[id]; }); return []; }   // rolled back: unlock did not persist, progress will re-evaluate later
      return fresh;
    }
    function tryCode(id, code, now) {
      if (trial) return { ok: false, error: 'trial-no-save' };   // Loop2: trial persists zero progress — even a correct code waits until trial ends
      if (!RULES[id]) return { ok: false, error: 'not-a-locked-agent' };
      if (unlocked[id]) return { ok: true, already: true };
      if (cfg.unlockPath === 'progression') return { ok: false, error: 'codes-not-enabled' };
      var want = cfg.codes[id];
      var given = String(code == null ? '' : code).trim();
      if (!want || !given || given !== String(want)) return { ok: false, error: 'wrong-code' };
      unlocked[id] = { via: 'code', at: now || null };
      if (!save()) { delete unlocked[id]; return { ok: false, error: 'save-failed' }; }
      return { ok: true };
    }
    function beginTrial(id) {
      if (!RULES[id]) return { ok: false, error: 'not-a-locked-agent' };
      if (unlocked[id]) return { ok: false, error: 'already-unlocked' };
      if (!cfg.trialEnabled) return { ok: false, error: 'trial-disabled' };
      trial = { characterId: id, savesBlocked: true };
      return { ok: true, trial: trial };
    }
    function endTrial() { var t = trial; trial = null; return t; }
    // Plain trial read for the roster: what trial play does and does not save.
    function trialText(id) {
      if (!RULES[id]) return '';
      if (unlocked[id]) return id.toUpperCase() + ' is unlocked — progress saves.';
      if (!cfg.trialEnabled) return id.toUpperCase() + ' is locked. ' + unlockText(id, { totalExp: 0, missions: 0 });
      return 'Trial: play ' + id.toUpperCase() + ' for fun — nothing saves (no exp, no loot, no unlock progress) until unlocked.';
    }
    function inTrial() { return !!trial; }
    // The one gate every progress write must pass: in trial, the write is
    // refused outright, so a trial session persists zero progress.
    function recordProgress(fn) {
      if (trial) return { ok: false, error: 'trial-no-save' };
      if (typeof fn === 'function') fn();
      return { ok: true };
    }
    return {
      config: cfg, isStarter: isStarter, isUnlocked: isUnlocked, meets: meets,
      unlockText: unlockText, nextUnlock: nextUnlock, evaluate: evaluate, tryCode: tryCode,
      beginTrial: beginTrial, endTrial: endTrial, inTrial: inTrial, trialText: trialText,
      recordProgress: recordProgress,
      state: function () { return { unlocked: JSON.parse(JSON.stringify(unlocked)), trial: trial ? { characterId: trial.characterId, savesBlocked: true } : null }; },
      _reset: function () { unlocked = {}; trial = null; save(); }
    };
  }

  var API = {
    STORAGE_KEY: STORAGE_KEY, STARTERS: STARTERS.slice(), RULES: RULES,
    LOCKED_IDS: LOCKED_IDS.slice(), DEFAULT_CONFIG: DEFAULT_CONFIG,
    progressFrom: progressFrom, create: create
  };
  if (root) root.WorldCharacterUnlock = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
