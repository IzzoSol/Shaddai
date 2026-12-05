/* world-practice.js — PRACTICE PROGRESSION (2026-11-30, Israel: "faster swimming as you get
 * better at it, better forging and fishing etc").
 *
 * Practice counters come from REAL actions only: metres actually swum, fish actually landed,
 * forge upgrades actually completed. Improvement is modest and visible: swim speed up a
 * little, fishing tension steadier, forging reads steadier. No XP economy, no Sparks, no
 * prices touched. Tier thresholds are PROPOSAL values for Israel to tune.
 *
 *   WorldPractice.record('swim'|'fishing'|'forging', amount) -> { tier, improved, notice }
 *   WorldPractice.tier(kind) · .count(kind) · .effects(kind) · .state()
 */
(function (root) {
  'use strict';
  // PROPOSAL thresholds (practice units per tier) — Israel to tune; not an XP economy.
  var THRESHOLDS = [0, 10, 30, 75, 150];
  var KINDS = { swim: 'Swimming', fishing: 'Fishing', forging: 'Forging' };
  var KEY = 'shd-practice-v1';
  var S = { swim: 0, fishing: 0, forging: 0 };
  try { var raw = root.localStorage && root.localStorage.getItem(KEY); if (raw) { var p = JSON.parse(raw); for (var k in KINDS) S[k] = Math.max(0, +p[k] || 0); } } catch (e) { /* fresh */ }
  function save() { try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* in-memory only */ } }
  function tierOf(count) { var t = 0; for (var i = 0; i < THRESHOLDS.length; i++) if (count >= THRESHOLDS[i]) t = i; return t; }
  function tier(kind) { return KINDS[kind] ? tierOf(S[kind]) : 0; }
  function count(kind) { return KINDS[kind] ? S[kind] : 0; }
  function record(kind, amount) {
    if (!KINDS[kind]) return { tier: 0, improved: false, notice: '' };
    var before = tier(kind);
    S[kind] += Math.max(0, +amount || 0); save();
    var after = tier(kind);
    var improved = after > before;
    return { tier: after, improved: improved, notice: improved ? KINDS[kind] + ' improved — tier ' + after : '' };
  }
  // Modest, bounded effects. Swim: up to +24% speed. Fishing: steadier tension + slightly
  // wider green band. Forging: presentation/read only (no cost or level changes).
  function effects(kind) {
    var t = tier(kind);
    if (kind === 'swim') return { tier: t, speedMult: 1 + 0.06 * t };
    if (kind === 'fishing') return { tier: t, tensionDamp: 1 - 0.05 * t, greenWiden: 0.01 * t };
    if (kind === 'forging') return { tier: t, steady: t > 0, read: t === 0 ? '' : 'Steady hands — forging tier ' + t };
    return { tier: 0 };
  }
  function toNext(kind) {
    var t = tier(kind);
    if (!KINDS[kind] || t >= THRESHOLDS.length - 1) return 0;
    return THRESHOLDS[t + 1] - S[kind];
  }
  function progress(kind) {
    var t = tier(kind), top = t >= THRESHOLDS.length - 1;
    var span = top ? 1 : THRESHOLDS[t + 1] - THRESHOLDS[t];
    var pct = top ? 100 : Math.round((S[kind] - THRESHOLDS[t]) / span * 100);
    return { count: count(kind), tier: t, toNext: toNext(kind), pct: Math.max(0, Math.min(100, pct)), top: top };
  }
  // Plain effect read per kind: what practice gives you right now, in words.
  function effectRead(kind) {
    var e = effects(kind);
    if (kind === 'swim') return e.tier > 0 ? 'Swim speed +' + Math.round((e.speedMult - 1) * 100) + '%' : 'Swim speed normal — practice to swim faster';
    if (kind === 'fishing') return e.tier > 0 ? 'Fishing tension steadier, green band wider' : 'Fishing tension normal — land fish to steady it';
    if (kind === 'forging') return e.read || 'Forge reads normal — finish upgrades for steady hands';
    return '';
  }
  var UNITS = { swim: 'metres swum', fishing: 'fish landed', forging: 'forge upgrades done' };
  // HUD practice panel: one plain row per practiced skill — count, tier, what it
  // gives you, and how far to the next tier. Thresholds stay PROPOSAL.
  function render(el) {
    if (!el) return;
    var html = '<div style="font:600 15px system-ui;color:#eafff2;margin-bottom:4px">Practice</div>'
      + '<div style="font:500 12px system-ui;color:#9fd8c0;margin-bottom:6px">You get better by doing it. Practice never costs or pays Sparks.</div>';
    Object.keys(KINDS).forEach(function (kind) {
      var p = progress(kind);
      html += '<div style="font:500 13px system-ui;color:#eafff2;padding:8px;border:1px solid rgba(125,255,212,.35);border-radius:8px;margin:4px 0">'
        + '<b>' + KINDS[kind] + '</b> — tier ' + p.tier + ' · ' + p.count + ' ' + UNITS[kind] + '<br>'
        + 'You get now: ' + effectRead(kind) + '<br>'
        + '<div style="height:6px;border-radius:4px;background:rgba(125,255,212,.18);overflow:hidden;margin:6px 0 4px"><div style="height:100%;width:' + p.pct + '%;background:linear-gradient(90deg,#34e5b0,#e8c45c)"></div></div>'
        + '<span style="font-size:12px;color:#9fd8c0">' + (p.top ? 'Top tier reached' : p.toNext + ' more to tier ' + (p.tier + 1)) + '</span>'
        + '</div>';
    });
    html += '<div style="font:500 11px system-ui;color:#9fd8c0;margin-top:8px">Practice thresholds are a proposal — Israel to tune.</div>';
    el.innerHTML = html;
  }
  root.WorldPractice = { THRESHOLDS: THRESHOLDS.slice(), record: record, tier: tier, count: count, effects: effects, toNext: toNext, progress: progress, effectRead: effectRead, render: render, state: function () { return { swim: S.swim, fishing: S.fishing, forging: S.forging }; }, _reset: function () { S = { swim: 0, fishing: 0, forging: 0 }; save(); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldPractice;
})(typeof window !== 'undefined' ? window : globalThis);
