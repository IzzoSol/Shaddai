/* world-practice-panel.js — PRACTICE HUD PANEL (2026-12-01, realm 50-loop wave 1).
 *
 * Player-facing window over the practice counters: each practice family with a
 * visual progress bar, its current tier name in plain words, what it gives you
 * now, and "next tier at N". State is read live from WorldPractice (swim /
 * fishing / forging) and, read-only, from WorldMoveUpgrades (combat / cooking /
 * farming exp). Tier names below are presentation labels only — thresholds and
 * effects stay owned by world-practice.js / world-move-upgrades.js and are
 * PROPOSAL values for Israel to tune; this panel changes neither.
 *
 * Frame language: sh-ui window standard (public/shd-window-standard.css) —
 * holographic glass, thick glowing emerald rim, one gold accent, vine
 * signature, big readable type, SVG glyphs instead of emoji.
 *
 *   WorldPracticePanel.open() · .close() · .toggle() · .rows() · .tierName(kind, tier)
 */
(function (root) {
  'use strict';

  // Presentation-only tier names, plain words. Index = tier 0..4.
  var TIER_NAMES = {
    swim: ['Just starting', 'Finding the stroke', 'Strong swimmer', 'Smooth and fast', 'Master swimmer'],
    fishing: ['Just starting', 'Learning the tension', 'Steady hands', 'Calm angler', 'Master angler'],
    forging: ['Just starting', 'Steady hands', 'Clean work', 'Fine work', 'Master smith'],
    combat: ['Just starting', 'Finding the rhythm', 'Clean fighter', 'Flowing fighter', 'Master fighter'],
    cooking: ['Just starting', 'Even heat', 'Golden finish', 'Camp chef', 'Master cook'],
    farming: ['Just starting', 'Watered beds', 'Full beds', 'Village grower', 'Master farmer']
  };
  var PRACTICE_ORDER = ['swim', 'fishing', 'forging'];
  var MOVE_ORDER = ['combat', 'cooking', 'farming'];
  var LABELS = { swim: 'Swimming', fishing: 'Fishing', forging: 'Forging', combat: 'Combat', cooking: 'Cooking', farming: 'Farming' };
  var UNITS = { swim: 'metres swum', fishing: 'fish landed', forging: 'forge upgrades done', combat: 'exp from monsters beaten', cooking: 'exp from dishes cooked', farming: 'exp from harvests gathered' };
  // Small stroke glyphs (window standard: SVG, never emoji).
  var GLYPHS = {
    swim: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 9c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5-1"/><path d="M2 15c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5-1"/></svg>',
    fishing: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v9"/><path d="M12 12a5 5 0 1 1-5 5"/><circle cx="12" cy="3" r="1.6"/></svg>',
    forging: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16"/><path d="M6 20v-3h12v3"/><path d="M9 17v-2a3 3 0 0 1 6 0v2"/><path d="M12 12V6"/><path d="M8 6h8"/></svg>',
    combat: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19L17 7"/><path d="M17 7l2-2-1 4-3 1z"/><path d="M5 19l-1 1M7 15l2 2"/></svg>',
    cooking: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 11h16"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M9 7c0-1.5 1-1.5 1-3M14 7c0-1.5 1-1.5 1-3"/></svg>',
    farming: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-8"/><path d="M12 13c0-3-2.5-5-6-5 0 3.5 2 6 6 5z"/><path d="M12 11c0-3 2.5-5 6-5 0 3.5-2 6-6 5z"/></svg>'
  };

  function tierName(kind, tier) {
    var names = TIER_NAMES[kind] || TIER_NAMES.swim;
    var t = Math.max(0, Math.min(names.length - 1, tier | 0));
    return names[t];
  }
  function nextAt(kind, tier, thresholds) {
    if (!thresholds || tier >= thresholds.length - 1) return null;
    return thresholds[tier + 1];
  }

  // Pure row builder: reads live counters, mutates nothing. Testable in Node.
  function rows() {
    var out = { practice: [], moves: [] };
    var P = root.WorldPractice;
    if (P) {
      PRACTICE_ORDER.forEach(function (kind) {
        var p = P.progress(kind);
        out.practice.push({
          kind: kind, label: LABELS[kind], count: p.count, unit: UNITS[kind],
          tier: p.tier, tierName: tierName(kind, p.tier),
          nextName: p.top ? null : tierName(kind, p.tier + 1),
          nextAt: nextAt(kind, p.tier, P.THRESHOLDS), toNext: p.toNext,
          pct: p.pct, top: p.top, gives: P.effectRead(kind),
          thresholds: P.THRESHOLDS.slice()
        });
      });
    }
    var M = root.WorldMoveUpgrades;
    if (M) {
      MOVE_ORDER.forEach(function (kind) {
        var p = M.progress(kind);
        var mv = M.list(kind)[0] || {};
        out.moves.push({
          kind: kind, label: LABELS[kind], count: p.exp, unit: UNITS[kind],
          tier: p.tier, tierName: tierName(kind, p.tier),
          nextName: p.top ? null : tierName(kind, p.tier + 1),
          nextAt: nextAt(kind, p.tier, M.THRESHOLDS), toNext: p.toNext,
          pct: p.pct, top: p.top,
          gives: mv.improves || '', nextGives: mv.next || '',
          thresholds: M.THRESHOLDS.slice()
        });
      });
    }
    return out;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }

  function pips(r) {
    var h = '<div class="pp-pips" aria-hidden="true">';
    for (var i = 0; i < r.thresholds.length; i++) {
      h += '<span class="pp-pip' + (i <= r.tier ? ' on' : '') + (i === r.tier ? ' cur' : '') + '"></span>';
    }
    return h + '</div>';
  }
  function card(r, move) {
    var next = r.top
      ? '<div class="pp-next top">Top tier reached</div>'
      : '<div class="pp-next">Next tier at <b>' + r.nextAt + '</b> — ' + r.toNext + ' more to <b>' + esc(r.nextName) + '</b> <span class="pp-tag">PROPOSAL</span></div>';
    var gives = move
      ? '<div class="pp-gives">You get now: ' + esc(r.gives) + (r.top ? '' : '<br>Next tier gives: ' + esc(r.nextGives)) + '</div>'
      : '<div class="pp-gives">You get now: ' + esc(r.gives) + '</div>';
    return '<section class="pp-card" tabindex="0" role="group" aria-label="' + esc(r.label) + ', ' + esc(r.tierName) + ', ' + r.count + ' ' + esc(r.unit) + '">'
      + '<div class="pp-head"><span class="pp-glyph">' + GLYPHS[r.kind] + '</span>'
      + '<span class="pp-fam">' + esc(r.label) + '</span>'
      + '<span class="pp-count">' + r.count + ' <small>' + esc(r.unit) + '</small></span></div>'
      + '<div class="pp-tier">' + esc(r.tierName) + ' <small>tier ' + r.tier + ' of ' + (r.thresholds.length - 1) + '</small></div>'
      + '<div class="pp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + r.pct + '" aria-label="' + esc(r.label) + ' progress to next tier"><div class="pp-fill" style="width:' + r.pct + '%"></div></div>'
      + pips(r) + gives + next + '</section>';
  }
  function bodyHtml() {
    var r = rows();
    var h = '<p class="pp-lead">You get better by doing it. Practice comes only from real actions and never costs or pays Sparks.</p>';
    h += '<div class="pp-grid">' + r.practice.map(function (x) { return card(x, false); }).join('') + '</div>';
    if (r.moves.length) {
      h += '<h3 class="pp-sub">Move practice</h3><p class="pp-lead small">Exp from doing the move — beating monsters, cooking dishes, gathering harvests.</p>'
        + '<div class="pp-grid">' + r.moves.map(function (x) { return card(x, true); }).join('') + '</div>';
    }
    h += '<p class="pp-foot">Tier thresholds are a <b>PROPOSAL</b> — Israel to tune. Bars fill from your real counts.</p>';
    return h;
  }

  var CSS = ''
    + '#practicePanel{position:fixed!important;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9600;width:min(94vw,560px);max-height:94dvh;overflow:auto;padding:20px 20px 16px;box-sizing:border-box;font:500 16px/1.5 system-ui,sans-serif}'
    + '#practicePanel .pp-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}'
    + '#practicePanel .pp-title{font:800 22px/1.2 system-ui,sans-serif;letter-spacing:.06em;color:var(--shd-win-gold,#ffd45e);margin:0}'
    + '#practicePanel .pp-tag{display:inline-block;font:700 11px system-ui,sans-serif;letter-spacing:.08em;color:#1a1405;background:var(--shd-win-gold,#ffd45e);border-radius:6px;padding:2px 7px;vertical-align:2px}'
    + '#practicePanel .pp-x{min-width:48px;min-height:48px;border-radius:12px;border:2px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));background:rgba(4,12,16,.6);color:var(--shd-win-ink,#eafff6);font:700 20px system-ui,sans-serif;cursor:pointer}'
    + '#practicePanel .pp-lead{font-size:16px;color:var(--shd-win-ink,#eafff6);margin:8px 0 14px}'
    + '#practicePanel .pp-lead.small{font-size:14px;color:var(--shd-win-muted,#a9c8ba);margin:2px 0 10px}'
    + '#practicePanel .pp-sub{font:800 17px system-ui,sans-serif;letter-spacing:.05em;color:var(--shd-win-emerald,#00e5a0);margin:20px 0 2px}'
    + '#practicePanel .pp-grid{display:grid;grid-template-columns:1fr;gap:12px}'
    + '#practicePanel .pp-card{border:2px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));border-radius:14px;padding:14px 16px;background:rgba(4,16,20,.55);outline:none}'
    + '#practicePanel .pp-card:focus-visible,#practicePanel .pp-x:focus-visible,#practiceChip:focus-visible{box-shadow:0 0 0 3px var(--shd-win-gold,#ffd45e),0 0 18px rgba(255,212,94,.4)}'
    + '#practicePanel .pp-head{display:flex;align-items:center;gap:10px}'
    + '#practicePanel .pp-glyph{display:inline-flex;color:var(--shd-win-emerald,#00e5a0);filter:drop-shadow(0 0 5px rgba(0,229,160,.35))}'
    + '#practicePanel .pp-fam{font:800 20px system-ui,sans-serif;color:var(--shd-win-ink,#eafff6)}'
    + '#practicePanel .pp-count{margin-left:auto;font:800 20px system-ui,sans-serif;color:var(--shd-win-emerald,#00e5a0);text-align:right}'
    + '#practicePanel .pp-count small{display:block;font:600 12px system-ui,sans-serif;color:var(--shd-win-muted,#a9c8ba)}'
    + '#practicePanel .pp-tier{font:800 18px system-ui,sans-serif;color:var(--shd-win-gold,#ffd45e);margin:6px 0 8px}'
    + '#practicePanel .pp-tier small{font:600 13px system-ui,sans-serif;color:var(--shd-win-muted,#a9c8ba)}'
    + '#practicePanel .pp-bar{height:14px;border-radius:8px;background:rgba(0,229,160,.16);overflow:hidden}'
    + '#practicePanel .pp-fill{height:100%;border-radius:8px;background:linear-gradient(90deg,#00e5a0,#ffd45e)}'
    + '#practicePanel .pp-pips{display:flex;gap:6px;margin:7px 0 9px}'
    + '#practicePanel .pp-pip{flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,.14)}'
    + '#practicePanel .pp-pip.on{background:rgba(0,229,160,.55)}'
    + '#practicePanel .pp-pip.cur{background:var(--shd-win-gold,#ffd45e);box-shadow:0 0 8px rgba(255,212,94,.5)}'
    + '#practicePanel .pp-gives{font-size:15px;color:var(--shd-win-ink,#eafff6)}'
    + '#practicePanel .pp-next{font-size:15px;color:var(--shd-win-muted,#a9c8ba);margin-top:5px}'
    + '#practicePanel .pp-next b{color:var(--shd-win-ink,#eafff6)}'
    + '#practicePanel .pp-next.top{color:var(--shd-win-gold,#ffd45e);font-weight:700}'
    + '#practicePanel .pp-foot{font-size:13px;color:var(--shd-win-muted,#a9c8ba);margin:16px 0 2px}'
    + '#practiceChip{position:fixed;left:12px;bottom:76px;z-index:9500;min-height:48px;padding:10px 16px;border-radius:14px;border:2px solid var(--shd-win-emerald-strong,rgba(0,229,160,.78));background:var(--shd-win-glass,rgba(4,12,16,.85));color:var(--shd-win-ink,#eafff6);font:800 16px system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45)}'
    + '@media (min-width:760px){#practicePanel{width:min(96vw,1020px);padding:22px 24px}#practicePanel .pp-grid{grid-template-columns:repeat(3,1fr)}#practicePanel .pp-title{font-size:24px}#practicePanel .pp-card{padding:12px 14px}#practicePanel .pp-lead{margin:6px 0 10px}#practicePanel .pp-sub{margin:14px 0 2px}}'
    + '@media (prefers-reduced-motion:reduce){#practicePanel .pp-fill{transition:none}}';

  var panel = null, chip = null, timer = null, lastFocus = null;
  function styleOnce() {
    if (document.getElementById('practicePanelCss')) return;
    var s = document.createElement('style'); s.id = 'practicePanelCss'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  function refresh() {
    if (!panel) return;
    var body = panel.querySelector('.pp-body');
    var active = document.activeElement;
    var keep = active && panel.contains(active) ? Array.prototype.indexOf.call(panel.querySelectorAll('.pp-card,.pp-x'), active) : -1;
    body.innerHTML = bodyHtml();
    if (keep >= 0) { var els = panel.querySelectorAll('.pp-card,.pp-x'); if (els[keep]) els[keep].focus(); }
  }
  function focusables() { return panel ? Array.prototype.slice.call(panel.querySelectorAll('.pp-card,.pp-x')) : []; }
  function onKey(e) {
    if (!panel) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var els = focusables(); if (!els.length) return;
    var i = els.indexOf(document.activeElement);
    var n = e.key === 'ArrowDown' ? Math.min(els.length - 1, i + 1) : Math.max(0, i - 1);
    if (i < 0) n = 0;
    els[n].focus(); e.preventDefault();
  }
  function open() {
    if (typeof document === 'undefined') return;
    close(); styleOnce();
    lastFocus = document.activeElement;
    panel = document.createElement('div');
    panel.id = 'practicePanel'; panel.className = 'shd-window';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Practice progress');
    panel.innerHTML = '<div class="pp-top"><h2 class="pp-title">Practice <span class="pp-tag">PROPOSAL thresholds</span></h2>'
      + '<button type="button" class="pp-x" aria-label="Close practice panel">&#10005;</button></div><div class="pp-body"></div>';
    document.body.appendChild(panel);
    panel.querySelector('.pp-x').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    refresh();
    var first = panel.querySelector('.pp-card'); if (first) first.focus();
    timer = setInterval(refresh, 1000); // live counts while open; cleared on close
  }
  function close() {
    if (timer) { clearInterval(timer); timer = null; }
    if (typeof document !== 'undefined') document.removeEventListener('keydown', onKey);
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    lastFocus = null;
  }
  function mountChip() {
    if (typeof document === 'undefined' || chip) return;
    styleOnce();
    chip = document.createElement('button');
    chip.id = 'practiceChip'; chip.type = 'button'; chip.textContent = 'Practice';
    chip.setAttribute('aria-label', 'Open practice progress');
    chip.addEventListener('click', function () { panel ? close() : open(); });
    document.body.appendChild(chip);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountChip);
    else mountChip();
  }

  root.WorldPracticePanel = { open: open, close: close, toggle: function () { panel ? close() : open(); }, rows: rows, tierName: tierName, isOpen: function () { return !!panel; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldPracticePanel;
})(typeof window !== 'undefined' ? window : globalThis);
