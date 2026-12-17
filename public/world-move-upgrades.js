/* world-move-upgrades.js — MOVE UPGRADE LISTS + EXP GAIN (2026-11-30, Israel:
 * "move upgrade lists and exp gain etc").
 *
 * Every move family shows a plain upgrade list: what improves now, what unlocks next.
 * Exp comes from REAL actions only — the practice counters (metres swum, fish landed,
 * forge upgrades done) plus combat/cooking action counters here. Exp feeds the same
 * tiers the practice system uses, so the list always matches what actually changed.
 * Alive, not grindy: early tiers come quickly, gains read immediately ("+3 exp").
 * All exp thresholds are PROPOSAL values for Israel to tune — not settled numbers.
 * No Sparks, damage, HP, or prices touched.
 *
 *   WorldMoveUpgrades.gainExp(kind, amount) -> { exp, tier, leveled, notice }
 *   WorldMoveUpgrades.exp(kind) · .tier(kind) · .toNext(kind)
 *   WorldMoveUpgrades.list(kind?) -> [{ family, move, tier, improves, next, expToNext }]
 *   WorldMoveUpgrades.render(el) — plain list UI
 */
(function (root) {
  'use strict';
  // PROPOSAL exp thresholds per tier — Israel to tune. Mirrors the practice tiers so
  // exp and practice improvement always agree.
  var THRESHOLDS = [0, 10, 30, 75, 150];
  var FAMILIES = {
    combat: 'Combat', swim: 'Swimming', fishing: 'Fishing', forging: 'Forging', cooking: 'Cooking', farming: 'Farming'
  };
  // Plain exp-source read per family: where the exp comes from, in words.
  var SOURCE = {
    combat: 'Exp from defeating monsters', swim: 'Exp from metres swum', fishing: 'Exp from fish landed',
    forging: 'Exp from forge upgrades done', cooking: 'Exp from dishes cooked', farming: 'Exp from harvests gathered'
  };
  // Practice-backed families read their exp from WorldPractice counters (real actions).
  var PRACTICE_KIND = { swim: 'swim', fishing: 'fishing', forging: 'forging' };
  var KEY = 'shd-move-exp-v1';
  // Loop4: practice-backed families keep a fallback counter here, used only when
  // WorldPractice is absent — exp() prefers the practice counter whenever the
  // practice module is loaded, so the fallback can never double-count. Before
  // this, gainExp('swim'|'fishing'|'forging') silently dropped exp with no
  // practice module present.
  var own = { combat: 0, cooking: 0, farming: 0, swim: 0, fishing: 0, forging: 0 };
  try { var raw = root.localStorage && root.localStorage.getItem(KEY); if (raw) { var p = JSON.parse(raw); for (var k in own) own[k] = Math.max(0, +p[k] || 0); } } catch (e) { /* fresh */ }
  function save() { try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(own)); } catch (e) { /* in-memory only */ } }

  // Move catalog: each move's upgrade path in plain words. Tier text describes what
  // improves at that tier and what the next tier unlocks. Presentation/progression
  // reads only — no damage, HP, timing, or price numbers live here.
  var MOVES = [
    { id: 'strike', family: 'combat', name: 'Strike', tiers: ['Basic strike', 'Cleaner strike read', 'Combo strike read', 'Flowing combo read', 'Master strike read'] },
    { id: 'block-parry', family: 'combat', name: 'Block & Parry', tiers: ['Basic block', 'Steadier block read', 'Parry window read', 'Counter-flash read', 'Master guard read'] },
    { id: 'quick-dodge', family: 'combat', name: 'Quick Dodge', tiers: ['Basic dodge', 'Snappier dodge read', 'Dodge-chain read', 'Flip dodge read', 'Master dodge read'] },
    { id: 'turtle-plasma-forms', family: 'combat', name: 'Turtle Plasma Forms', tiers: ['Plasma flail', 'Plasma blade form', 'Plasma shield disc form', 'Plasma whip form', 'Master plasma forms'] },
    { id: 'swim-stroke', family: 'swim', name: 'Swim Stroke', tiers: ['Basic stroke', 'Faster stroke (+6%)', 'Stronger stroke (+12%)', 'Smooth stroke (+18%)', 'Master stroke (+24%)'] },
    { id: 'dive-strike', family: 'swim', name: 'Dive Strike', tiers: ['Surface strike', 'Dive strike read', 'Deep lunge read', 'Coil strike read', 'Master dive read'] },
    { id: 'cast-reel', family: 'fishing', name: 'Cast & Reel', tiers: ['Basic cast', 'Steadier tension', 'Wider green band', 'Calm hands read', 'Master angler read'] },
    { id: 'forge-upgrade', family: 'forging', name: 'Forge Upgrade', tiers: ['Basic forging', 'Steady hands', 'Cleaner forge read', 'Fine work read', 'Master smith read'] },
    { id: 'cook-fish', family: 'cooking', name: 'Cook Fish', tiers: ['Basic cooking', 'Even heat read', 'Golden finish read', 'Camp chef read', 'Master cook read'] },
    { id: 'hover-strike', family: 'combat', name: 'Hover Strike', tiers: ['Basic hover strike', 'Carve strike read', 'Boost strike read', 'Aerial combo read', 'Master hover read'] },
    { id: 'elemental-style', family: 'combat', name: 'Elemental Style', tiers: ['Plain style', 'Fire style read', 'Ice style read (freezes for 1 second)', 'Plasma style read', 'Master style read'] },
    { id: 'harvest-hand', family: 'farming', name: 'Harvest Hand', tiers: ['Basic harvest', 'Watered-bed read', 'Full-beds read', 'Village store read', 'Master farmer read'] }
  ];

  function exp(kind) {
    if (!FAMILIES[kind]) return 0;
    var pk = PRACTICE_KIND[kind];
    if (pk && root.WorldPractice) return root.WorldPractice.count(pk);
    return own[kind] || 0;
  }
  function tierOf(e) { var t = 0; for (var i = 0; i < THRESHOLDS.length; i++) if (e >= THRESHOLDS[i]) t = i; return t; }
  function tier(kind) { return FAMILIES[kind] ? tierOf(exp(kind)) : 0; }
  function toNext(kind) {
    var t = tier(kind);
    if (t >= THRESHOLDS.length - 1) return 0;
    return THRESHOLDS[t + 1] - exp(kind);
  }
  function progress(kind) {
    var e = exp(kind), t = tier(kind), top = t >= THRESHOLDS.length - 1;
    var span = top ? 1 : THRESHOLDS[t + 1] - THRESHOLDS[t];
    var pct = top ? 100 : Math.round((e - THRESHOLDS[t]) / span * 100);
    return { exp: e, tier: t, toNext: toNext(kind), pct: Math.max(0, Math.min(100, pct)), top: top };
  }
  function gainExp(kind, amount) {
    if (!FAMILIES[kind]) return { exp: 0, tier: 0, leveled: false, notice: '' };
    var amt = Math.max(0, +amount || 0);
    if (!isFinite(amt)) amt = 0;
    var before = tier(kind);
    var pk = PRACTICE_KIND[kind];
    if (pk && root.WorldPractice) { root.WorldPractice.record(pk, amt); }
    else if (own[kind] != null) { own[kind] += amt; save(); }
    var after = tier(kind);
    var leveled = after > before;
    var notice = amt > 0 ? '+' + amt + ' exp — ' + FAMILIES[kind] : '';
    if (leveled) notice = FAMILIES[kind] + ' tier ' + after + ' — moves upgraded';
    return { exp: exp(kind), tier: after, leveled: leveled, notice: notice };
  }
  function list(kind) {
    var out = [];
    MOVES.forEach(function (m) {
      if (kind && m.family !== kind) return;
      var t = tier(m.family);
      out.push({
        family: FAMILIES[m.family], move: m.name, tier: t,
        improves: m.tiers[t],
        next: t < m.tiers.length - 1 ? m.tiers[t + 1] : 'Top tier reached',
        expToNext: toNext(m.family), exp: exp(m.family)
      });
    });
    return out;
  }
  function render(el) {
    if (!el) return;
    // Group by family for display: MOVES interleaves combat moves (hover-strike,
    // elemental-style sit after cooking), so raw list order would repeat the
    // Combat header. list() order itself is unchanged for other consumers.
    var all = list(), rows = [];
    Object.keys(FAMILIES).forEach(function (k) { all.forEach(function (r) { if (r.family === FAMILIES[k]) rows.push(r); }); });
    var html = '<div style="font:600 15px system-ui;color:#eafff2;margin-bottom:8px">Move upgrades</div>'
      + '<div style="font:500 12px system-ui;color:#9fd8c0;margin-bottom:4px">Exp comes from doing the move. Each row shows what you have now and what the next tier gives you.</div>';
    var lastFam = '';
    rows.forEach(function (r) {
      if (r.family !== lastFam) {
        lastFam = r.family;
        var p = progress(Object.keys(FAMILIES).filter(function (k) { return FAMILIES[k] === r.family; })[0]);
        var fk = Object.keys(FAMILIES).filter(function (k) { return FAMILIES[k] === r.family; })[0];
        html += '<div style="font:700 12px system-ui;color:#7dffd4;margin:12px 0 4px">' + r.family + ' · ' + r.exp + ' exp · tier ' + r.tier + '</div>'
          + '<div style="font:500 11px system-ui;color:#9fd8c0">' + (SOURCE[fk] || '') + '</div>'
          + '<div style="height:6px;border-radius:4px;background:rgba(125,255,212,.18);overflow:hidden;margin:0 0 6px"><div style="height:100%;width:' + p.pct + '%;background:linear-gradient(90deg,#34e5b0,#e8c45c)"></div></div>'
          + '<div style="font:500 11px system-ui;color:#9fd8c0">' + (p.top ? 'Top tier reached' : p.toNext + ' exp to tier ' + (r.tier + 1)) + '</div>';
      }
      html += '<div style="font:500 13px system-ui;color:#eafff2;padding:6px 8px;border:1px solid rgba(125,255,212,.35);border-radius:8px;margin:4px 0">'
        + '<b>' + r.move + '</b> — tier ' + r.tier + '<br>'
        + 'You get now: ' + r.improves + '<br>'
        + (r.expToNext > 0 ? 'Next tier gives: ' + r.next + ' (' + r.expToNext + ' exp to go)' : 'Next: ' + r.next)
        + '</div>';
    });
    html += '<div style="font:500 11px system-ui;color:#9fd8c0;margin-top:8px">Exp thresholds are a proposal — Israel to tune. Exp never costs or pays Sparks.</div>';
    el.innerHTML = html;
  }
  root.WorldMoveUpgrades = {
    THRESHOLDS: THRESHOLDS.slice(), MOVES: MOVES, gainExp: gainExp, exp: exp, tier: tier,
    toNext: toNext, progress: progress, list: list, render: render,
    _reset: function () { own = { combat: 0, cooking: 0, farming: 0, swim: 0, fishing: 0, forging: 0 }; save(); if (root.WorldPractice) root.WorldPractice._reset(); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldMoveUpgrades;
})(typeof window !== 'undefined' ? window : globalThis);
