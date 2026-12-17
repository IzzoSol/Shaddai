/* world-forge-ui.js — THE FORGE WINDOW (2026-11-30, Israel: "Needs to be way easier
 * to understand and amazing UI no weak slop"; visual r2 2026-12-01, Israel:
 * "Not cool enough" + "More holographic neon futuristic depth design").
 *
 * Player-facing forging + exp progression on the emerald-tile window standard
 * (holographic glass, thick glowing emerald rim, one gold accent — frame comes
 * from shd-window-standard.css via .shd-window, deepened here with layered
 * neon glass, scanlines, shimmer, and parallax-style depth shadows). Three
 * plain steps a nontechnical player reads at a glance: 1 Pick your gear →
 * 2 See what it needs → 3 Forge. Everything shown is real state from
 * world-gear.js (CATALOG/RECIPES/upgrade), world-gadgets.js (resource counts),
 * world-practice.js and world-move-upgrades.js (exp/tiers). No invented
 * numbers; tier thresholds stay labelled PROPOSAL. Real <button>s throughout,
 * so the gamepad menu focus (world-gamepad.js panel scope:
 * [data-gamepad-scope] / [id$="Panel"]) drives it with no extra wiring.
 *
 *   WorldForgeUI.open() · .close() · .forgeModel(id) · .progressModel() · .html()
 */
(function (root) {
  'use strict';

  var GOLD = '#ffd45e', EM = '#00e5a0', CYAN = '#35f5ff', INK = '#eafff6', MUT = '#b7d8cb', BAD = '#ff8a9a';

  // ── icons: small inline SVGs (tile icons, never emoji) ─────────────────────
  function svg(path, size) {
    return '<svg width="' + (size || 26) + '" height="' + (size || 26) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
  }
  var ICON = {
    buckler: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>', 38),
    tower: svg('<path d="M6 3.5h12v9c0 4.5-2.6 7-6 8.5C8.6 19.5 6 17 6 12.5v-9z"/><path d="M9.5 7.5h5M12 7.5v8"/>', 38),
    aegis: svg('<path d="M12 3l7 3v6c0 4.2-3 7-7 9-4-2-7-4.8-7-9V6l7-3z"/><path d="M12 7.5l3.5 1.5v3c0 2.2-1.5 3.6-3.5 4.6-2-1-3.5-2.4-3.5-4.6V9L12 7.5z"/>', 38),
    'bloodwood-bark': svg('<path d="M5 19C5 11 9 5.5 19 4.5c.5 10-4 14.5-12 14.5"/><path d="M5 19c2.5-5 6-8.5 10.5-11"/>', 24),
    'ember-shard': svg('<path d="M12 3c1 3.5 4.5 5.2 4.5 9a4.5 4.5 0 0 1-9 0c0-1.8.8-3 1.8-4.2.4 1 1 1.7 1.7 2.2C10.6 7.4 11.2 5 12 3z"/>', 24),
    'crystal-shard': svg('<path d="M12 3l4.5 6L12 21 7.5 9 12 3z"/><path d="M7.5 9h9M12 3v18"/>', 24),
    'sulfur-crystal': svg('<path d="M8 21l1.5-9L5 8l5-2 2 4 2-4 5 2-4.5 4L16 21"/><path d="M8 21h8"/>', 24),
    'storm-cell': svg('<path d="M13 2.5L5.5 13H11l-1.5 8.5L17 11h-5.5L13 2.5z"/>', 24),
    'frost-crystal': svg('<path d="M12 2.5v19M4 7l16 10M20 7L4 17M12 2.5L9.5 5M12 2.5L14.5 5M12 21.5L9.5 19M12 21.5l2.5-2.5"/>', 24),
    sparks: svg('<path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3-6.3-2.2 6.3-2.2L12 2.5z"/>', 24),
    combat: svg('<path d="M5 19L16.5 7.5M14 4l6 6M17 3.5l3.5 3.5M4 15.5l4.5 4.5"/>', 26),
    swim: svg('<path d="M2.5 16c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2.5 20c2-2 4-2 6 0s4 2 6 0 4-2 6 0M7 12l3.5-6 2 3 4.5-2"/>', 26),
    fishing: svg('<path d="M4 20c6-1 12-6 14-14l2-2M18 6v5a3 3 0 0 1-6 0"/><circle cx="18" cy="14.5" r="1.6"/>', 26),
    forging: svg('<path d="M4 20h16M6 20v-4l3-2h6l3 2v4M12 14V8M8.5 8h7l-1.2-3H9.7L8.5 8z"/>', 26),
    cooking: svg('<path d="M4 10h16v3a8 8 0 0 1-16 0v-3zM8 6c0-1.5 1.5-1.5 1.5-3M13 6c0-1.5 1.5-1.5 1.5-3"/>', 26),
    farming: svg('<path d="M12 21v-8M12 13c0-3.5-2.5-5.5-6.5-5.5 0 4 2 6 6.5 5.5zM12 11c0-3.5 2.5-5.5 6.5-5.5 0 4-2 6-6.5 5.5z"/>', 26)
  };

  function gear() { return root.WorldGear || null; }
  function gadgets() { return root.WorldGadgets || null; }
  function sparks() { return root.ShdSparks && root.ShdSparks.get ? root.ShdSparks.get() : 0; }
  function cat(id) { var G = gear(); return G ? G.CATALOG.filter(function (c) { return c.id === id; })[0] : null; }
  function lvl(id) { var G = gear(); if (!G) return 0; var o = G.owned().filter(function (x) { return x.id === id; })[0]; return o ? o.level : 0; }
  function resName(id) { var G = gadgets(); var c = G && G.CATALOG ? G.CATALOG.filter(function (x) { return x.id === id; })[0] : null; return c ? c.name : id; }
  function resCount(id) { var G = gadgets(); return G && G.count ? G.count(id) : 0; }

  // Plain effect read from the real catalog numbers (existing game values).
  function effectText(c, level) {
    if (!c) return '';
    if (c.kind === 'reduce') return 'Blocks ' + Math.round((c.base + c.per * (level - 1)) * 100) + '% of damage';
    if (c.kind === 'barrier') return 'Soaks ' + (c.base + c.per * (level - 1)) + ' damage, then recharges';
    return c.note || '';
  }

  var SHIELDS = ['buckler', 'tower', 'aegis'];

  function forgeModel(id) {
    var G = gear(), c = cat(id);
    if (!G || !c) return null;
    var L = lvl(id), max = G.MAXL;
    var m = {
      id: id, name: c.name, level: L, maxLevel: max, owned: L > 0,
      equipped: G.state().equipped[c.slot] === id,
      effectNow: L > 0 ? effectText(c, L) : effectText(c, 1),
      price: c.price, sparksHave: sparks(),
      needs: [], canForge: false, blocker: '', nextLevel: null, effectNext: ''
    };
    if (!m.owned) {
      m.canBuy = m.sparksHave >= c.price;
      m.blocker = m.canBuy ? '' : 'You need ' + (c.price - m.sparksHave) + ' more Sparks.';
      return m;
    }
    if (L >= max) { m.blocker = 'Top level — nothing more to forge.'; return m; }
    m.nextLevel = L + 1;
    m.effectNext = effectText(c, L + 1);
    var rec = G.recipeFor(id);
    if (rec) {
      var have = resCount(rec.res);
      m.needs.push({ kind: 'resource', id: rec.res, name: resName(rec.res), have: have, need: rec.n, ok: have >= rec.n });
    }
    var cost = c.up[L - 1];
    m.needs.push({ kind: 'sparks', id: 'sparks', name: 'Sparks', have: m.sparksHave, need: cost, ok: m.sparksHave >= cost });
    m.canForge = m.needs.every(function (n) { return n.ok; });
    if (!m.canForge) {
      var short = m.needs.filter(function (n) { return !n.ok; })[0];
      m.blocker = short.kind === 'resource'
        ? 'You need ' + (short.need - short.have) + ' more ' + short.name + ' — find it in the world or missions.'
        : 'You need ' + (short.need - short.have) + ' more Sparks.';
    }
    return m;
  }

  var FAMILY_ORDER = ['combat', 'swim', 'fishing', 'forging', 'cooking', 'farming'];
  var FAMILY_NAME = { combat: 'Combat', swim: 'Swimming', fishing: 'Fishing', forging: 'Forging', cooking: 'Cooking', farming: 'Farming' };

  function progressModel() {
    var MU = root.WorldMoveUpgrades, PR = root.WorldPractice;
    if (!MU) return [];
    return FAMILY_ORDER.map(function (fam) {
      var p = MU.progress(fam);
      var moves = MU.list(fam).map(function (r) {
        return { move: r.move, now: r.improves, next: r.next };
      });
      var youGet = '';
      if (PR && (fam === 'swim' || fam === 'fishing' || fam === 'forging')) youGet = PR.effectRead(fam);
      else if (moves.length) youGet = moves[0].now;
      return {
        family: fam, name: FAMILY_NAME[fam], tier: p.tier, exp: p.exp,
        pct: p.pct, top: p.top, toNext: p.toNext, youGet: youGet, moves: moves
      };
    });
  }

  function forgingProgress() {
    var MU = root.WorldMoveUpgrades;
    if (!MU) return null;
    var p = MU.progress('forging');
    return { exp: p.exp, tier: p.tier, pct: p.pct, top: p.top, toNext: p.toNext };
  }

  // ── view state ──────────────────────────────────────────────────────────────
  var view = { tab: 'forge', sel: 'buckler', result: null };
  var panel = null;

  function styleBlock() {
    return '<style>'
      + '#forgePanel.fu-holo{border:1px solid rgba(53,245,255,.78)!important;border-radius:24px!important;background:radial-gradient(680px 320px at 12% -8%,rgba(53,245,255,.28),transparent 58%),radial-gradient(560px 300px at 92% 0%,rgba(255,212,94,.20),transparent 55%),radial-gradient(520px 360px at 50% 115%,rgba(0,229,160,.20),transparent 60%),linear-gradient(155deg,rgba(8,34,38,.96),rgba(2,12,18,.97) 48%,rgba(3,24,20,.96))!important;box-shadow:0 34px 90px rgba(0,0,0,.72),0 0 0 1px rgba(0,229,160,.28),0 0 38px rgba(53,245,255,.28),0 0 70px rgba(0,229,160,.18),inset 0 1px 0 rgba(255,255,255,.28),inset 0 0 46px rgba(53,245,255,.08)!important;backdrop-filter:blur(18px) saturate(165%)!important;-webkit-backdrop-filter:blur(18px) saturate(165%)!important}'
      + '#forgePanel button{font-family:inherit}#forgePanel button:focus-visible{outline:3px solid ' + GOLD + ';outline-offset:3px;box-shadow:0 0 0 6px rgba(53,245,255,.28),0 0 30px rgba(255,212,94,.55)!important;position:relative;z-index:5}'
      + '.fu-shell{position:relative;isolation:isolate}.fu-shell::before{content:"";position:absolute;inset:-8px;z-index:0;pointer-events:none;border-radius:20px;background:repeating-linear-gradient(0deg,rgba(53,245,255,.05) 0 1px,transparent 1px 6px),linear-gradient(90deg,rgba(53,245,255,.035) 1px,transparent 1px),linear-gradient(0deg,rgba(53,245,255,.025) 1px,transparent 1px);background-size:auto,42px 42px,42px 42px;-webkit-mask-image:linear-gradient(180deg,rgba(0,0,0,.78),transparent 94%);mask-image:linear-gradient(180deg,rgba(0,0,0,.78),transparent 94%)}'
      + '.fu-shell::after{content:"";position:absolute;left:-24%;top:-32%;width:46%;height:165%;z-index:0;pointer-events:none;background:linear-gradient(100deg,transparent,rgba(53,245,255,.10),rgba(255,255,255,.06),transparent);transform:rotate(12deg);animation:fuSweep 7s ease-in-out infinite}.fu-shell>*{position:relative;z-index:1}'
      + '.fu-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.fu-title{font-size:28px;font-weight:900;letter-spacing:.16em;color:#ffe9a3;text-shadow:0 0 12px rgba(255,212,94,.45),0 0 28px rgba(53,245,255,.28)}'
      + '.fu-sparks{position:relative;overflow:hidden;margin-left:auto;display:inline-flex;align-items:center;gap:7px;padding:8px 15px;border-radius:999px;border:1px solid rgba(255,212,94,.92);background:linear-gradient(135deg,rgba(255,212,94,.22),rgba(53,245,255,.10),rgba(0,20,18,.74));color:' + GOLD + ';font-weight:900;font-size:16px;box-shadow:0 0 22px rgba(255,212,94,.24),inset 0 1px 0 rgba(255,255,255,.28)}.fu-sparks::after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.38) 50%,transparent 65%);transform:translateX(-130%);animation:fuSweep 3.4s ease-in-out infinite}'
      + '.fu-close{width:44px;height:44px;border-radius:13px;border:1px solid rgba(53,245,255,.55);background:linear-gradient(150deg,rgba(53,245,255,.14),rgba(0,18,22,.72));color:' + INK + ';font-size:20px;font-weight:900;cursor:pointer;box-shadow:0 10px 24px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.18)}'
      + '.fu-tabs{display:flex;gap:10px;margin-top:10px;padding:5px;border-radius:18px;background:linear-gradient(145deg,rgba(53,245,255,.10),rgba(0,0,0,.30));border:1px solid rgba(53,245,255,.28);box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 -14px 24px rgba(0,0,0,.30),0 14px 30px rgba(0,0,0,.32)}.fu-tab{flex:1;padding:11px;border-radius:14px;border:1px solid rgba(53,245,255,.38);background:linear-gradient(150deg,rgba(53,245,255,.08),rgba(0,16,20,.54));color:' + INK + ';font-size:18px;font-weight:900;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}.fu-tab.on{border-color:rgba(255,212,94,.95);background:linear-gradient(150deg,rgba(255,212,94,.24),rgba(53,245,255,.10),rgba(0,20,18,.62));box-shadow:0 0 24px rgba(255,212,94,.24),inset 0 1px 0 rgba(255,255,255,.24)}'
      + '.fu-step{display:flex;align-items:center;gap:11px;margin:12px 0 8px}.fu-step::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(255,212,94,.75),rgba(53,245,255,.55),transparent);box-shadow:0 0 12px rgba(53,245,255,.35)}.fu-step-num{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff7c2,#ffd45e 55%,#b8860b);color:#1a1405;font-weight:900;font-size:16px;box-shadow:0 0 0 1px rgba(255,255,255,.35),0 0 18px rgba(255,212,94,.55),0 8px 18px rgba(0,0,0,.40)}.fu-step-text{font-size:20px;font-weight:900;letter-spacing:.02em;text-shadow:0 0 14px rgba(53,245,255,.18)}'
      + '.fu-card{position:relative;isolation:isolate;overflow:hidden;border:1px solid rgba(53,245,255,.42);border-radius:18px;background:linear-gradient(150deg,rgba(53,245,255,.12),rgba(255,255,255,.035) 34%,rgba(2,14,18,.84) 72%),radial-gradient(240px 120px at 20% 0%,rgba(0,229,160,.16),transparent 65%);box-shadow:0 18px 38px rgba(0,0,0,.50),0 0 0 1px rgba(0,229,160,.10),0 0 24px rgba(53,245,255,.12),inset 0 1px 0 rgba(255,255,255,.18),inset 0 -22px 34px rgba(0,0,0,.28);backdrop-filter:blur(10px) saturate(150%);-webkit-backdrop-filter:blur(10px) saturate(150%)}.fu-card::before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background:linear-gradient(115deg,transparent 0 38%,rgba(255,255,255,.13) 47%,transparent 58%);transform:translateX(-130%);animation:fuShimmer 6s ease-in-out infinite}.fu-card::after{content:"";position:absolute;left:12px;right:12px;bottom:0;height:1px;z-index:0;background:linear-gradient(90deg,transparent,rgba(53,245,255,.65),rgba(255,212,94,.50),transparent);box-shadow:0 0 14px rgba(53,245,255,.45)}.fu-card>*{position:relative;z-index:1}'
      + '.fu-gear-row{display:flex;gap:12px;flex-wrap:wrap}.fu-pick{flex:1;min-width:150px;text-align:left;padding:12px;color:' + INK + ';cursor:pointer;transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}.fu-pick:hover{transform:translateY(-2px)}.fu-pick.sel{border-color:rgba(255,212,94,.95);transform:translateY(-3px);box-shadow:0 24px 46px rgba(0,0,0,.58),0 0 0 1px rgba(255,212,94,.35),0 0 34px rgba(255,212,94,.28),0 0 54px rgba(53,245,255,.18),inset 0 1px 0 rgba(255,255,255,.22),inset 0 -22px 34px rgba(0,0,0,.28)}'
      + '.fu-gear-orb{position:relative;display:grid;place-items:center;width:48px;height:48px;border-radius:50%;color:' + CYAN + ';background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.30),rgba(53,245,255,.16) 34%,rgba(0,24,24,.80) 72%);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -12px 20px rgba(0,0,0,.35),0 0 22px rgba(53,245,255,.28),0 12px 24px rgba(0,0,0,.38)}.fu-gear-orb::before{content:"";position:absolute;inset:-6px;border-radius:50%;border:1px solid rgba(53,245,255,.55);border-top-color:rgba(255,212,94,.95);border-right-color:rgba(0,229,160,.75);animation:fuSpin 9s linear infinite}.fu-gear-orb::after{content:"";position:absolute;inset:7px;border-radius:50%;border:1px dashed rgba(53,245,255,.28)}.fu-gear-orb svg{position:relative;z-index:1;filter:drop-shadow(0 0 7px currentColor)}.fu-pick.sel .fu-gear-orb{color:' + GOLD + ';box-shadow:inset 0 1px 0 rgba(255,255,255,.38),inset 0 -12px 20px rgba(0,0,0,.35),0 0 28px rgba(255,212,94,.42),0 0 42px rgba(53,245,255,.20),0 12px 24px rgba(0,0,0,.38)}.fu-gear-orb-lg{width:64px;height:64px;color:' + GOLD + '}'
      + '.fu-gear-name{font-size:20px;font-weight:900;margin-top:9px}.fu-gear-note{color:' + MUT + ';font-size:14px;line-height:1.35}.fu-pips{display:inline-flex;gap:5px;vertical-align:middle;margin-right:7px}.fu-pip{width:14px;height:14px;border-radius:50%;border:2px solid ' + EM + ';box-shadow:inset 0 0 8px rgba(0,229,160,.25)}.fu-pip.on{background:radial-gradient(circle at 35% 30%,#d8fff4,#00e5a0 60%,#008f68);box-shadow:0 0 12px rgba(0,229,160,.75)}'
      + '.fu-needs-card{padding:14px}.fu-selected-head{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.fu-selected-title{font-size:23px;font-weight:900}.fu-chips{display:flex;gap:12px;flex-wrap:wrap;margin-top:14px}.fu-chip{display:flex;align-items:center;gap:12px;padding:9px 11px;border-radius:15px;min-width:210px;flex:1}.fu-chip.ok{border-color:rgba(0,229,160,.78)}.fu-chip.bad{border-color:rgba(255,138,154,.88)}.fu-chip-icon{display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;border-radius:13px;color:inherit;background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.24),rgba(53,245,255,.12),rgba(0,20,20,.72));box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 0 16px rgba(53,245,255,.18)}.fu-chip-status{margin-left:auto;display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;border-radius:50%;font-size:20px;font-weight:900;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.24),rgba(0,229,160,.18),rgba(0,20,18,.74));box-shadow:0 0 16px rgba(0,229,160,.28),inset 0 1px 0 rgba(255,255,255,.22)}.fu-chip.bad .fu-chip-status{background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.20),rgba(255,138,154,.18),rgba(24,4,10,.76));box-shadow:0 0 16px rgba(255,138,154,.28),inset 0 1px 0 rgba(255,255,255,.20)}'
      + '.fu-forge-btn{position:relative;overflow:hidden;width:100%;padding:15px;border-radius:17px;border:1px solid rgba(255,233,163,.95);background:linear-gradient(180deg,#fff0ae,#ffd45e 48%,#f5b93f);color:#1a1405;font-size:22px;font-weight:900;letter-spacing:.05em;cursor:pointer;box-shadow:0 18px 38px rgba(0,0,0,.48),0 0 34px rgba(255,212,94,.42),0 0 58px rgba(53,245,255,.16),inset 0 1px 0 rgba(255,255,255,.65),inset 0 -10px 18px rgba(146,92,0,.28);animation:fuPulse 2.6s ease-in-out infinite}.fu-forge-btn::before{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 0 35%,rgba(255,255,255,.55) 48%,transparent 62%);transform:translateX(-130%);animation:fuSweep 2.8s ease-in-out infinite}.fu-forge-btn::after{content:"";position:absolute;left:14px;right:14px;bottom:7px;height:2px;background:linear-gradient(90deg,transparent,#35f5ff,#fff,transparent);opacity:.75}.fu-forge-btn:disabled{background:linear-gradient(180deg,rgba(53,245,255,.14),rgba(0,20,18,.74));border-color:rgba(255,212,94,.42);color:' + INK + ';cursor:not-allowed;animation:none;box-shadow:0 14px 30px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.14)}.fu-forge-btn:disabled::before{animation:none;opacity:.25}'
      + '.fu-blocker{margin-top:10px;color:' + BAD + ';font-size:15px;text-align:center}.fu-note{margin-top:8px;color:' + MUT + ';font-size:13px;text-align:center}.fu-progress-intro{color:' + MUT + ';font-size:15px;margin:6px 0 10px}'
      + '.fu-bar{position:relative;height:16px;border-radius:999px;overflow:hidden;border:1px solid rgba(53,245,255,.42);background:linear-gradient(180deg,rgba(0,0,0,.42),rgba(0,229,160,.12)),repeating-linear-gradient(90deg,rgba(255,255,255,.07) 0 8px,transparent 8px 16px);box-shadow:inset 0 2px 6px rgba(0,0,0,.55),inset 0 -1px 0 rgba(255,255,255,.12),0 0 16px rgba(53,245,255,.10)}.fu-bar.small{height:10px}.fu-bar-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#00c98a,#35f5ff,#ffd45e,#00e5a0);background-size:220% 100%;animation:fuFlow 2.4s linear infinite;box-shadow:0 0 18px rgba(53,245,255,.55),inset 0 1px 0 rgba(255,255,255,.45)}'
      + '.fu-progress-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.fu-progress-card{padding:15px}.fu-tier{margin-left:auto;padding:4px 11px;border-radius:999px;border:1px solid rgba(255,212,94,.90);color:' + GOLD + ';background:linear-gradient(135deg,rgba(255,212,94,.18),rgba(53,245,255,.08));box-shadow:0 0 16px rgba(255,212,94,.22),inset 0 1px 0 rgba(255,255,255,.20);font-size:13px;font-weight:900}.fu-move-row{margin-top:6px;padding-top:6px;border-top:1px solid rgba(53,245,255,.18);font-size:13px}'
      + '.fu-result{margin-top:20px;padding:24px;text-align:center}.fu-result-core{position:relative;display:grid;place-items:center;width:86px;height:86px;margin:0 auto;border-radius:50%;font-size:42px;font-weight:900;color:' + GOLD + ';background:radial-gradient(circle at 35% 28%,rgba(255,255,255,.34),rgba(255,212,94,.20) 38%,rgba(0,24,20,.82) 74%);box-shadow:0 0 34px rgba(255,212,94,.38),0 0 54px rgba(53,245,255,.20),inset 0 1px 0 rgba(255,255,255,.35)}.fu-result-core::before{content:"";position:absolute;inset:-8px;border-radius:50%;border:1px solid rgba(53,245,255,.55);border-top-color:rgba(255,212,94,.95);animation:fuSpin 7s linear infinite}.fu-result-core::after{content:"";position:absolute;inset:8px;border-radius:50%;border:1px dashed rgba(255,212,94,.34)}.fu-result-core.bad{color:' + BAD + '}.fu-action{padding:14px 26px;border-radius:14px;border:1px solid rgba(53,245,255,.62);background:linear-gradient(150deg,rgba(53,245,255,.12),rgba(0,18,20,.68));color:' + INK + ';font-size:17px;font-weight:800;cursor:pointer;box-shadow:0 12px 26px rgba(0,0,0,.36),inset 0 1px 0 rgba(255,255,255,.16)}.fu-action.primary{border-color:rgba(255,233,163,.95);background:linear-gradient(180deg,#fff0ae,#ffd45e);color:#1a1405;font-weight:900;box-shadow:0 14px 30px rgba(0,0,0,.40),0 0 26px rgba(255,212,94,.34)}'
      + '@keyframes fuSpin{to{transform:rotate(360deg)}}@keyframes fuSweep{0%,18%{transform:translateX(-130%) rotate(0deg)}55%,100%{transform:translateX(130%) rotate(0deg)}}@keyframes fuShimmer{0%,22%{transform:translateX(-130%)}58%,100%{transform:translateX(130%)}}@keyframes fuFlow{to{background-position:220% 0}}@keyframes fuPulse{0%,100%{box-shadow:0 18px 38px rgba(0,0,0,.48),0 0 30px rgba(255,212,94,.38),0 0 52px rgba(53,245,255,.14),inset 0 1px 0 rgba(255,255,255,.65),inset 0 -10px 18px rgba(146,92,0,.28)}50%{box-shadow:0 20px 42px rgba(0,0,0,.50),0 0 46px rgba(255,212,94,.58),0 0 72px rgba(53,245,255,.24),inset 0 1px 0 rgba(255,255,255,.70),inset 0 -10px 18px rgba(146,92,0,.28)}}'
      + '@media (max-width:560px){#forgePanel{padding:12px 12px 36px!important}.fu-title{font-size:20px!important}.fu-sparks{font-size:13px!important;padding:6px 10px!important}.fu-tabs{gap:8px;padding:5px}.fu-tab{font-size:16px;padding:10px 8px}.fu-step{margin:10px 0 7px}.fu-step-text{font-size:18px}.fu-gear-row{gap:8px}.fu-pick{min-width:0!important;flex:1 1 30%!important;padding:9px!important}.fu-gear-orb{width:38px;height:38px}.fu-gear-orb svg{width:22px;height:22px}.fu-gear-orb-lg{width:52px;height:52px}.fu-gear-name{font-size:15px!important;margin-top:5px}.fu-gear-note{font-size:12px!important}.fu-selected-head{flex-wrap:nowrap;gap:10px}.fu-selected-title{font-size:18px}.fu-chip{min-width:0;flex:1 1 100%;padding:9px 10px}.fu-chip-icon{flex-basis:36px;width:36px;height:36px}.fu-chip-status{flex-basis:32px;width:32px;height:32px}.fu-forge-btn{font-size:19px;padding:14px}}'
      + '@media (prefers-reduced-motion:reduce){#forgePanel *,#forgePanel *::before,#forgePanel *::after{animation:none!important;transition:none!important}}'
      + '</style>';
  }

  function pips(level, max) {
    var s = '<span class="fu-pips">';
    for (var i = 1; i <= max; i++) s += '<span class="fu-pip' + (i <= level ? ' on' : '') + '"></span>';
    return s + '</span>';
  }
  function bar(pct, big) {
    return '<div class="fu-bar' + (big ? '' : ' small') + '"><div class="fu-bar-fill" style="width:' + Math.max(0, Math.min(100, pct)) + '%"></div></div>';
  }
  function chip(n) {
    var col = n.ok ? EM : BAD;
    return '<div class="fu-card fu-chip ' + (n.ok ? 'ok' : 'bad') + '">'
      + '<span class="fu-chip-icon" style="color:' + col + '">' + (ICON[n.id] || ICON.sparks) + '</span>'
      + '<span><b style="font-size:17px">' + n.name + '</b><br><span style="color:' + MUT + ';font-size:14px">You have ' + n.have + ' · Need ' + n.need + '</span></span>'
      + '<span class="fu-chip-status" style="color:' + col + '">' + (n.ok ? '✓' : '✗') + '</span></div>';
  }
  function stepLabel(n, text) {
    return '<div class="fu-step"><span class="fu-step-num">' + n + '</span><b class="fu-step-text">' + text + '</b></div>';
  }

  function forgeHtml() {
    var h = '';
    // Step 1 — pick gear
    h += stepLabel(1, 'Pick your gear');
    h += '<div class="fu-gear-row">';
    SHIELDS.forEach(function (id) {
      var m = forgeModel(id); if (!m) return;
      var sel = view.sel === id;
      h += '<button class="fu-card fu-pick' + (sel ? ' sel' : '') + '" data-fu="pick" data-i="' + id + '" aria-pressed="' + sel + '">'
        + '<span class="fu-gear-orb">' + ICON[id] + '</span>'
        + '<div class="fu-gear-name">' + m.name + '</div>'
        + '<div style="margin:6px 0">' + pips(m.level, m.maxLevel) + '<span style="color:' + MUT + ';font-size:13px">' + (m.owned ? 'Level ' + m.level : 'Not owned') + '</span></div>'
        + '<div class="fu-gear-note">' + m.effectNow + '</div>'
        + '<div style="margin-top:8px;font-size:13px;font-weight:800;color:' + (m.equipped ? GOLD : MUT) + '">' + (m.equipped ? 'EQUIPPED' : m.owned ? 'OWNED' : m.price + ' Sparks') + '</div>'
        + '</button>';
    });
    h += '</div>';

    var m = forgeModel(view.sel);
    if (!m) return h + '<p style="color:' + MUT + '">The forge is warming up…</p>';

    if (view.result) {
      var r = view.result, fp = forgingProgress();
      h += '<div id="forgeResult" class="fu-card fu-result">'
        + '<div class="fu-result-core' + (r.ok ? '' : ' bad') + '">' + (r.ok ? '✓' : '!') + '</div>'
        + '<div style="font-size:26px;font-weight:900;margin:10px 0 6px">' + r.headline + '</div>'
        + '<div style="color:' + MUT + ';font-size:16px">' + r.detail + '</div>';
      if (r.ok && fp) {
        h += '<div style="max-width:420px;margin:16px auto 0;text-align:left"><div style="font-size:15px;margin-bottom:6px"><b>+1 Forging exp</b> · ' + (fp.top ? 'Top tier reached' : fp.toNext + ' more to Tier ' + (fp.tier + 1)) + '</div>' + bar(fp.pct, true) + '</div>';
      }
      h += '<div style="margin-top:18px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap">'
        + '<button class="fu-action" data-fu="again">Forge more</button>'
        + '<button class="fu-action primary" data-fu="done">Done</button></div></div>';
      return h;
    }

    if (!m.owned) {
      h += stepLabel(2, 'Get this gear');
      h += '<div class="fu-card fu-needs-card">'
        + '<div class="fu-selected-head"><span class="fu-gear-orb fu-gear-orb-lg">' + ICON[m.id] + '</span><div style="font-size:18px">The <b>' + m.name + '</b> ' + m.effectNow.toLowerCase() + '.</div></div>'
        + '<div class="fu-chips">' + chip({ id: 'sparks', name: 'Sparks', have: m.sparksHave, need: m.price, ok: m.canBuy }) + '</div>'
        + '<button class="fu-forge-btn" data-fu="buy" ' + (m.canBuy ? '' : 'disabled') + ' style="margin-top:16px">BUY — ' + m.price + ' Sparks</button>'
        + (m.blocker ? '<div class="fu-blocker">' + m.blocker + '</div>' : '')
        + '</div>';
      return h;
    }

    if (m.level >= m.maxLevel) {
      h += '<div class="fu-card fu-needs-card" style="margin-top:20px;text-align:center;font-size:19px"><span class="fu-gear-orb fu-gear-orb-lg" style="margin:0 auto 12px">' + ICON[m.id] + '</span><b>' + m.name + ' is at top level.</b><br><span style="color:' + MUT + '">' + m.effectNow + '</span></div>';
      return h;
    }

    // Step 2 — needs
    h += stepLabel(2, 'What it needs');
    h += '<div class="fu-card fu-needs-card">'
      + '<div class="fu-selected-head"><span class="fu-gear-orb fu-gear-orb-lg">' + ICON[m.id] + '</span>'
      + '<div><div class="fu-selected-title">' + m.name + ' · Level ' + m.level + ' → Level ' + m.nextLevel + '</div>'
      + '<div style="color:' + MUT + ';font-size:15px">' + m.effectNow + ' → <b style="color:' + INK + '">' + m.effectNext + '</b></div></div></div>'
      + '<div class="fu-chips">' + m.needs.map(chip).join('') + '</div></div>';

    // Step 3 — forge
    h += stepLabel(3, 'Forge it');
    h += '<button class="fu-forge-btn" data-fu="forge" ' + (m.canForge ? '' : 'disabled') + '>FORGE — LEVEL ' + m.nextLevel + '</button>';
    if (m.blocker) h += '<div class="fu-blocker">' + m.blocker + '</div>';
    h += '<div class="fu-note">Forging spends only what is shown above. Nothing is spent if it fails.</div>';
    return h;
  }

  function progressHtml() {
    var rows = progressModel();
    var h = '<div class="fu-progress-intro">You get better by doing it. Exp never costs or pays Sparks.</div>';
    h += '<div class="fu-progress-grid">';
    rows.forEach(function (r) {
      h += '<div class="fu-card fu-progress-card">'
        + '<div style="display:flex;align-items:center;gap:10px"><span class="fu-chip-icon" style="color:' + EM + '">' + (ICON[r.family] || '') + '</span>'
        + '<b style="font-size:19px">' + r.name + '</b>'
        + '<span class="fu-tier">TIER ' + r.tier + '</span></div>'
        + '<div style="margin:10px 0 6px">' + bar(r.pct, true) + '</div>'
        + '<div style="font-size:14px;color:' + MUT + '">' + (r.top ? 'Top tier reached' : r.toNext + ' exp to Tier ' + (r.tier + 1)) + ' · ' + r.exp + ' exp total</div>'
        + '<div style="margin-top:8px;font-size:15px"><span style="color:' + MUT + '">You get now:</span> <b>' + r.youGet + '</b></div>';
      r.moves.forEach(function (mv) {
        h += '<div class="fu-move-row"><b>' + mv.move + '</b><br><span style="color:' + MUT + '">Now:</span> ' + mv.now + (r.top ? '' : '<br><span style="color:' + MUT + '">Next tier gives:</span> ' + mv.next) + '</div>';
      });
      h += '</div>';
    });
    h += '</div>';
    h += '<div style="margin-top:14px;color:' + MUT + ';font-size:13px">Tier steps are a <b>proposal</b> — Israel to tune.</div>';
    return h;
  }

  function html() {
    var tabBtn = function (id, label) {
      var on = view.tab === id;
      return '<button class="fu-tab' + (on ? ' on' : '') + '" data-fu="tab" data-i="' + id + '" aria-pressed="' + on + '">' + label + '</button>';
    };
    return styleBlock() + '<div class="fu-shell"><div class="fu-head">'
      + '<div class="fu-title">THE FORGE</div>'
      + '<span class="fu-sparks">' + ICON.sparks + sparks() + ' Sparks</span>'
      + '<button class="fu-close" data-fu="x" aria-label="Close">✕</button></div>'
      + '<div class="fu-tabs">' + tabBtn('forge', 'Forge gear') + tabBtn('progress', 'Your progress') + '</div>'
      + '<div>' + (view.tab === 'forge' ? forgeHtml() : progressHtml()) + '</div>'
      // weapon customization at the forge (2026-12-16): colour/style/length live in
      // world-weapon-customization.js + its window; the forge is where players look for it.
      + '<button class="fu-action" data-fu="customize" style="width:100%;margin-top:16px">Customize weapon — colour, style, length</button>'
      + '<div class="fu-note">Colour is cosmetic only. Fire burns, ice freezes for 1 second — every gain has a cost, shown before you keep it.</div></div>';
  }

  function render() {
    if (!panel) return;
    panel.innerHTML = html();
    if (view.result) { var r = panel.querySelector('#forgeResult'); if (r) r.scrollIntoView({ block: 'center' }); }
    else if (view.tab === 'progress') panel.scrollTop = 0;
  }
  function close() { if (panel) { panel.remove(); panel = null; } }

  function open() {
    if (typeof document === 'undefined') return;
    close();
    view = { tab: 'forge', sel: view.sel || 'buckler', result: null };
    panel = document.createElement('div');
    panel.id = 'forgePanel';
    panel.className = 'shd-window fu-holo';
    panel.setAttribute('data-gamepad-scope', '');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'The Forge');
    panel.style.cssText = 'position:fixed!important;left:50%!important;top:50%!important;transform:translate(-50%,-50%)!important;z-index:9700!important;width:min(97vw,920px)!important;max-height:96dvh!important;overflow:auto;padding:16px 20px 38px;color:' + INK + ';font-family:Rajdhani,system-ui,sans-serif;box-sizing:border-box';
    document.body.appendChild(panel);
    panel.addEventListener('click', function (e) {
      var t = e.target.closest('[data-fu]'); if (!t || t.disabled) return;
      var a = t.getAttribute('data-fu'), id = t.getAttribute('data-i');
      if (a === 'x' || a === 'done') return close();
      if (a === 'tab') { view.tab = id; view.result = null; render(); return; }
      if (a === 'pick') { view.sel = id; view.result = null; render(); return; }
      if (a === 'again') { view.result = null; render(); return; }
      if (a === 'customize') {
        var W = root.WorldWeaponCustomizerUI;
        if (W && W.open) { close(); W.open(); }
        else if (root.Navi && root.Navi.toast) root.Navi.toast('Weapon customizer is still loading');
        return;
      }
      if (a === 'buy') {
        var rb = gear().buy(view.sel);
        view.result = rb.ok
          ? { ok: true, headline: rb.msg + '!', detail: 'Now forge it stronger whenever you are ready.' }
          : { ok: false, headline: 'Not bought', detail: rb.msg + ' Nothing was spent.' };
        render(); return;
      }
      if (a === 'forge') {
        var before = forgeModel(view.sel);
        var r = gear().upgrade(view.sel);
        view.result = r.ok
          ? { ok: true, headline: r.msg + '!', detail: before.name + ' now ' + effectText(cat(view.sel), before.nextLevel).toLowerCase() + '.' }
          : { ok: false, headline: 'Forge did not go through', detail: r.msg };
        render(); return;
      }
    });
    render();
    panel.scrollTop = 0;
    var first = panel.querySelector('[data-fu="pick"][data-i="' + view.sel + '"]') || panel.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  root.WorldForgeUI = {
    open: open, close: close, html: html,
    forgeModel: forgeModel, progressModel: progressModel, forgingProgress: forgingProgress,
    effectText: effectText, SHIELDS: SHIELDS.slice(),
    _view: function () { return view; }, _setView: function (v) { view = v; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldForgeUI;
})(typeof window !== 'undefined' ? window : globalThis);
