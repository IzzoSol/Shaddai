/* world-cooking.js — COOKING FISH + COOKING SKILL (2026-11-30).
 * Stand by a burning campfire (or a declared cooking spot) with raw-fish from fishing and cook it
 * into grilled-fish. The raw -> cooked swap and the practice increment land in ONE inventory
 * exchange, so a failed save keeps the raw fish and records no practice.
 * Eating grilled fish uses the existing WorldBuffs food pattern (Rested) — no new heal number.
 * Cooking practice is local player progression; the Atheneum hook is a seam for lessons/exams,
 * not a claim that an Atheneum completion receipt exists.
 * API: WorldCooking.create({ getPlayer, getCampfire?, getCookingSpots?, inventory?, buffs?,
 *   onAction?, onPractice?, autoTick? }) -> { startCook, cancelCook, eat, tick, state, dispose }
 * Pure: rankFor(practice) · learningHook(practice) · cookRead(practice, bag)
 */
(function (root) {
  'use strict';
  var U0 = 7 / 1.8;
  var RAW_ITEM = 'raw-fish', COOKED_ITEM = 'grilled-fish', COOK_S = 4, PRACTICE_PERK = 'cookingPractice';
  var RANKS = [
    { at: 0, name: 'Novice' },
    { at: 1, name: 'Camp Cook' },
    { at: 3, name: 'Grill Hand' },
    { at: 6, name: 'Hearth Cook' },
    { at: 10, name: 'Fire Master' }
  ];
  function cleanPractice(n) { n = Math.floor(+n || 0); return n > 0 ? n : 0; }
  function rankFor(practice) {
    var p = cleanPractice(practice), cur = RANKS[0], next = null;
    for (var i = 0; i < RANKS.length; i++) {
      if (p >= RANKS[i].at) cur = RANKS[i];
      else { next = RANKS[i]; break; }
    }
    return { practice: p, rank: cur.name, rankAt: cur.at, nextRank: next ? next.name : null, nextAt: next ? next.at : null, toNext: next ? next.at - p : 0 };
  }
  function learningHook(practice) {
    var r = rankFor(practice);
    return {
      skillId: 'cooking-fish', name: 'Cooking Fish', source: 'practice',
      practice: r.practice, rank: r.rank, nextRank: r.nextRank, nextAt: r.nextAt, toNext: r.toNext,
      atheneum: '/dashboard?view=skills', skillsApi: '/api/school/skills', progressApi: '/api/school/progress',
      note: 'Practice is recorded locally. Atheneum lessons and exams remain the learning door; no Atheneum completion receipt is claimed here.'
    };
  }
  function cookRead(practice, bag) {
    var r = rankFor(practice);
    return 'Cooked: grilled fish +1 (bag x' + Math.max(0, Math.floor(+bag || 0)) + ') · Cooking practice ' + r.practice + ' · ' + r.rank;
  }
  function create(o) {
    o = o || {};
    var getPlayer = o.getPlayer || function () { return null; };
    var cooking = null, lastCook = null, lastEat = null, lastMsg = '', timer = null, lastT = 0;
    var panel = null, titleEl = null, statusEl = null, skillEl = null, progressFill = null, cookBtn = null, eatBtn = null, shownPanel = false;
    function inv() { return o.inventory || root.ShdInv; }
    function buffs() { return Object.prototype.hasOwnProperty.call(o, 'buffs') ? o.buffs : root.WorldBuffs; }
    function pos() { var p = getPlayer(); return p && (p.pos || p); }
    function toast(m) { lastMsg = m; try { if (root.Navi && root.Navi.toast) root.Navi.toast(m); } catch (e) { } }
    function action(kind) { if (o.onAction) { try { o.onAction(kind); } catch (e) { } } }
    function practice() { var I = inv(); try { return cleanPractice(I && I.perk ? I.perk(PRACTICE_PERK) : 0); } catch (e) { return 0; } }
    function count(k) { var I = inv(); try { return I && I.get ? I.get(k) : 0; } catch (e) { return 0; } }
    function firePhase(f) {
      try { if (root.WorldCampfire && root.WorldCampfire.phaseOf) return root.WorldCampfire.phaseOf(f); } catch (e) { }
      return f && f.phase;
    }
    function spots() {
      var out = [];
      try {
        var cf = o.getCampfire ? o.getCampfire() : root.__campfire;
        if (cf && cf.fires) cf.fires().forEach(function (f) {
          var ph = firePhase(f);
          if (ph === 'burning' || ph === 'dying') out.push({ x: f.x, z: f.z, r: 6 * (f.U || U0), label: 'Campfire', kind: 'campfire', fire: f, phase: ph });
        });
      } catch (e) { }
      try {
        var custom = o.getCookingSpots ? o.getCookingSpots() : [];
        (custom || []).forEach(function (s) {
          if (s && s.active !== false && isFinite(+s.x) && isFinite(+s.z)) out.push({ x: +s.x, z: +s.z, r: +s.r || 6 * U0, label: s.label || 'Cooking spot', kind: s.kind || 'cooking-spot' });
        });
      } catch (e) { }
      return out;
    }
    function spotAt() {
      var P = pos(); if (!P) return null;
      var best = null, bd = Infinity;
      spots().forEach(function (s) {
        var d = Math.hypot(P.x - s.x, P.z - s.z);
        if (d <= s.r && d < bd) { bd = d; best = s; }
      });
      return best ? { x: best.x, z: best.z, r: best.r, label: best.label, kind: best.kind, phase: best.phase || null, dist: bd } : null;
    }
    function effect() {
      var B = buffs(), d = B && B.DEFS && B.DEFS.rested;
      return d ? { buffId: 'rested', name: d.name, note: d.note, source: 'existing WorldBuffs food pattern' } : null;
    }
    function state() {
      var spot = spotAt(), p = practice(), r = rankFor(p);
      return {
        phase: cooking ? 'cooking' : 'idle',
        progress: cooking ? Math.max(0, Math.min(1, cooking.t / COOK_S)) : 0,
        nearSpot: !!spot, spot: spot,
        raw: count(RAW_ITEM), cooked: count(COOKED_ITEM),
        canCook: !cooking && !!spot && count(RAW_ITEM) >= 1 && !!(inv() && inv().exchange),
        canEat: !cooking && count(COOKED_ITEM) >= 1 && !!effect(),
        skill: r, learningHook: learningHook(p), effect: effect(),
        lastCook: lastCook, lastEat: lastEat, message: lastMsg
      };
    }
    function startCook() {
      var I = inv();
      if (cooking) return { ok: false, msg: 'Already cooking' };
      if (!I || !I.exchange) return { ok: false, msg: 'Inventory exchange not loaded' };
      if (count(RAW_ITEM) < 1) return { ok: false, msg: 'Catch raw fish first' };
      var spot = spotAt();
      if (!spot) return { ok: false, msg: 'Stand by a burning campfire' };
      cooking = { t: 0, spot: spot };
      action('work');
      toast('Cooking raw fish at the ' + spot.label.toLowerCase() + '...');
      render();
      return { ok: true, msg: 'Cooking', spot: spot };
    }
    function cancelCook(msg) {
      if (!cooking) return { ok: false, msg: 'Not cooking' };
      cooking = null;
      toast(msg || 'Cooking stopped — raw fish kept');
      render();
      return { ok: true, msg: lastMsg };
    }
    function finishCook(spot) {
      var I = inv(), before = practice(), after = before + 1;
      var take = {}; take[RAW_ITEM] = 1;
      var add = {}; add[COOKED_ITEM] = 1;
      var perks = {}; perks[PRACTICE_PERK] = after;
      var ex = I.exchange({ action: 'cook-fish', take: take, add: add, perks: perks });
      cooking = null;
      if (!ex || !ex.ok) {
        toast('Cooking did not save — raw fish kept');
        render();
        return { ok: false, msg: lastMsg, receipt: ex && ex.receipt };
      }
      var bag = count(COOKED_ITEM), hook = learningHook(after);
      lastCook = { item: COOKED_ITEM, bag: bag, practice: after, rank: hook.rank, spot: spot, receipt: ex.receipt, learningHook: hook, text: cookRead(after, bag) };
      // Feed the Cooking exp family so the move-upgrade list agrees with the
      // practice count (1 cook = 1 practice = 1 exp). Guarded: absent module = no-op.
      try { var MU = root.WorldMoveUpgrades; if (MU && MU.gainExp) { var g = MU.gainExp('cooking', 1); lastCook.expNotice = g.notice; if (g.leveled) lastCook.text += ' · ' + g.notice; } } catch (e) { }
      if (o.onPractice) { try { o.onPractice(hook, lastCook); } catch (e) { } }
      toast(lastCook.text);
      render();
      return { ok: true, msg: lastCook.text, cook: lastCook };
    }
    function tick(dt) {
      dt = Math.max(0, Math.min(dt || 0, 0.25));
      if (cooking) {
        var spot = spotAt();
        if (!spot) cancelCook('Cooking stopped — stay by the fire; raw fish kept');
        else {
          cooking.t += dt;
          cooking.spot = spot;
          if (cooking.t >= COOK_S) finishCook(spot);
        }
      }
      render();
      return state();
    }
    function eat() {
      var I = inv(), B = buffs(), d = B && B.DEFS && B.DEFS.rested;
      if (cooking) return { ok: false, msg: 'Finish cooking first' };
      if (!I || !I.take) return { ok: false, msg: 'Inventory not loaded' };
      if (count(COOKED_ITEM) < 1) return { ok: false, msg: 'No grilled fish in your bag' };
      if (!B || !B.add || !d) return { ok: false, msg: 'Food effects not loaded' };
      if (!I.take(COOKED_ITEM, 1)) return { ok: false, msg: 'Grilled fish did not save — nothing eaten' };
      B.add('rested');
      var bag = count(COOKED_ITEM);
      lastEat = { item: COOKED_ITEM, bag: bag, buffId: 'rested', buffName: d.name, note: d.note, text: 'Ate grilled fish — ' + d.name + ': ' + d.note + ' (bag x' + bag + ')' };
      action('consume');
      toast(lastEat.text);
      render();
      return { ok: true, msg: lastEat.text, eat: lastEat };
    }
    function buildDom() {
      if (typeof document === 'undefined' || panel) return;
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;left:50%;bottom:210px;transform:translateX(-50%);z-index:9500;display:none;width:min(88vw,340px);padding:10px 12px;border-radius:12px;background:rgba(12,8,4,.92);border:1px solid #ffb050;color:#fff3df;font:700 13px Rajdhani,sans-serif;letter-spacing:.06em;text-align:center';
      panel.innerHTML = '<div data-title>COOKING</div>' +
        '<div data-status style="margin-top:3px;font-size:12px;opacity:.92">Raw fish x0 · Grilled fish x0</div>' +
        '<div style="height:8px;margin:8px 0 4px;border-radius:4px;background:rgba(255,255,255,.14);overflow:hidden"><div data-progress style="height:100%;width:0%;background:#ffb050"></div></div>' +
        '<div data-skill style="font-size:12px;opacity:.9">Cooking practice 0 · Novice</div>' +
        '<div style="display:flex;gap:8px;justify-content:center;margin-top:9px">' +
        '<button data-cook style="background:linear-gradient(180deg,rgba(255,176,80,.34),rgba(120,55,0,.5));border:1px solid #ffb050;border-bottom-width:3px;border-radius:10px;color:#fff3df;padding:8px 14px;cursor:pointer;font:700 13px Rajdhani,sans-serif;letter-spacing:.06em">COOK FISH</button>' +
        '<button data-eat style="background:linear-gradient(180deg,rgba(0,255,156,.24),rgba(0,90,55,.45));border:1px solid #00ff9c;border-bottom-width:3px;border-radius:10px;color:#eafff6;padding:8px 14px;cursor:pointer;font:700 13px Rajdhani,sans-serif;letter-spacing:.06em">EAT GRILLED FISH</button>' +
        '</div>';
      titleEl = panel.querySelector('[data-title]'); statusEl = panel.querySelector('[data-status]'); skillEl = panel.querySelector('[data-skill]');
      progressFill = panel.querySelector('[data-progress]'); cookBtn = panel.querySelector('[data-cook]'); eatBtn = panel.querySelector('[data-eat]');
      cookBtn.onclick = function () { startCook(); };
      eatBtn.onclick = function () { eat(); };
      document.body.appendChild(panel);
    }
    function render() {
      if (typeof document === 'undefined') return;
      buildDom();
      var s = state(), want = !!cooking || s.nearSpot || s.cooked > 0;
      if (want !== shownPanel) { shownPanel = want; panel.style.display = want ? 'block' : 'none'; }
      if (!want) return;
      if (titleEl) titleEl.textContent = cooking ? 'COOKING FISH...' : s.nearSpot ? 'CAMPFIRE — COOK FISH' : 'GRILLED FISH';
      if (statusEl) statusEl.textContent = 'Raw fish x' + s.raw + ' · Grilled fish x' + s.cooked + (s.spot ? ' · ' + s.spot.label : '');
      if (progressFill) progressFill.style.width = Math.round(s.progress * 100) + '%';
      if (skillEl) skillEl.textContent = 'Cooking practice ' + s.skill.practice + ' · ' + s.skill.rank + (s.skill.nextRank ? ' · next: ' + s.skill.nextRank + ' at ' + s.skill.nextAt : ' · top rank') + (s.effect ? ' · Eat: ' + s.effect.name : '') + ' · Cook: raw fish → grilled fish in your bag (' + COOK_S + 's by the fire)';
      if (cookBtn) { cookBtn.disabled = !s.canCook; cookBtn.style.opacity = s.canCook ? '1' : '.45'; }
      if (eatBtn) { eatBtn.disabled = !s.canEat; eatBtn.style.opacity = s.canEat ? '1' : '.45'; }
    }
    if (o.autoTick !== false && typeof setInterval !== 'undefined') timer = setInterval(function () { var now = Date.now(), dt = lastT ? (now - lastT) / 1000 : 0.05; lastT = now; tick(dt); }, 50);
    render();
    return {
      startCook: startCook, cancelCook: cancelCook, eat: eat, tick: tick, state: state,
      dispose: function () { if (timer) clearInterval(timer); if (panel) panel.remove(); panel = null; }
    };
  }
  root.WorldCooking = { RAW_ITEM: RAW_ITEM, COOKED_ITEM: COOKED_ITEM, COOK_S: COOK_S, PRACTICE_PERK: PRACTICE_PERK, RANKS: RANKS, rankFor: rankFor, learningHook: learningHook, cookRead: cookRead, create: create };
})(typeof window !== 'undefined' ? window : globalThis);
