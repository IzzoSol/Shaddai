/* world-globot-roles.js — GLOBOT ROLE ABILITIES (Israel, 2026-11-30: wheel bots
 * manage plots / trade / give data / get items; walking bots like STRIDE
 * forge items and fight with you).
 *
 * Roles follow the LOCKED founder lineup tiers in backend/forge/forge-core.js
 * (progression.tier is the source of truth):
 *   wheeled  ORBIT (nebula-prime), GLIDE (nebula-wheel), LEDGER (auditor)
 *            -> plot-manage, trade-prep (paper), data-report, fetch-items
 *   walking  RIVET (salvage), STRIDE (courier)
 *            -> forge-items, fight-companion (+ every wheeled role)
 *   endgame  VAULT (high-roller) -> locked until the endgame unlock; no role
 *            is granted here and no perk is priced (tentative, Israel's call).
 *
 * Money rules (unchanged): spends need a recorded PayBox approval covering a
 * cost shown before charge and never exceed the owner's budget cap. Prices
 * come only from the existing tables (WorldShops.priceOf, WorldGear CATALOG
 * upgrade costs) — nothing is invented here. Companion strikes route through
 * a host-provided combat callback; this module sets no damage numbers.
 *
 *   WorldGlobotRoles.TIERS / ROLES / tierOf(botId) / rolesFor(botId)
 *   WorldGlobotRoles.canDo(botId, role) -> {ok, why}
 *   WorldGlobotRoles.fetchPlan(botId, itemId, budget)   shop errand plan
 *   WorldGlobotRoles.forgePlan(botId, gearId, level)    upgrade plan
 *   WorldGlobotRoles.createCompanion(opts)              fight-beside-you seam
 */
(function (root) {
  'use strict';

  var TIERS = {
    'nebula-prime': 'wheeled', 'nebula-wheel': 'wheeled', 'auditor': 'wheeled',
    'salvage': 'walking', 'courier': 'walking',
    'high-roller': 'endgame'
  };
  var NAMES = {
    'nebula-prime': 'ORBIT', 'nebula-wheel': 'GLIDE', 'auditor': 'LEDGER',
    'salvage': 'RIVET', 'courier': 'STRIDE', 'high-roller': 'VAULT'
  };
  var WHEELED_ROLES = ['plot-manage', 'trade-prep', 'data-report', 'fetch-items'];
  var WALKING_ROLES = WHEELED_ROLES.concat(['forge-items', 'fight-companion']);
  var ROLES = {
    'plot-manage': { label: 'Manage plots', blurb: 'Tends, plants and harvests your plot beds inside your settings.' },
    'trade-prep': { label: 'Trade prep', blurb: 'Paper screening and offer plans only — spends stay blocked without your PayBox approval.' },
    'data-report': { label: 'Give data', blurb: 'Brings you market and realm reports from the existing tables.' },
    'fetch-items': { label: 'Get items', blurb: 'Runs shop errands inside your budget cap at catalog prices.' },
    'forge-items': { label: 'Forge items', blurb: 'Upgrades your gear at the existing Armory costs.' },
    'fight-companion': { label: 'Fight with you', blurb: 'Fights beside you on your lock-on target.' }
  };

  function tierOf(botId) { return TIERS[botId] || null; }
  function nameOf(botId) { return NAMES[botId] || botId; }
  function rolesFor(botId) {
    var t = tierOf(botId);
    if (t === 'wheeled') return WHEELED_ROLES.slice();
    if (t === 'walking') return WALKING_ROLES.slice();
    return [];   // endgame VAULT: no roles until the unlock (PROPOSAL, unpriced)
  }
  function canDo(botId, role) {
    var t = tierOf(botId);
    if (!t) return { ok: false, why: 'unknown bot' };
    if (!ROLES[role]) return { ok: false, why: 'unknown role' };
    if (t === 'endgame') return { ok: false, why: nameOf(botId) + ' is an endgame unlock — roles open when Israel opens the unlock' };
    if (rolesFor(botId).indexOf(role) < 0) return { ok: false, why: nameOf(botId) + ' is a ' + t + ' bot — ' + ROLES[role].label.toLowerCase() + ' needs a walking bot' };
    return { ok: true };
  }

  function shops() { return root.WorldShops || null; }
  function gear() { return root.WorldGear || null; }

  /* Shop errand plan: price from the existing shop catalog only. */
  function fetchPlan(botId, itemId, budget) {
    var gate = canDo(botId, 'fetch-items');
    if (!gate.ok) return { ok: false, why: gate.why };
    var S = shops();
    if (!S || !S.priceOf) return { ok: false, why: 'shop catalog unavailable' };
    var price = S.priceOf(itemId);
    if (!price) return { ok: false, why: 'not in the shop catalog' };
    var cap = (budget && typeof budget.capSparks === 'number') ? budget.capSparks : 0;
    var spent = (budget && typeof budget.spentSparks === 'number') ? budget.spentSparks : 0;
    var approved = !!(budget && budget.approval && budget.approval.approved && budget.approval.maxSparks >= price);
    return {
      ok: true, item: itemId, priceSparks: price, costShownBeforeCharge: price,
      withinBudget: spent + price <= cap, approved: approved,
      executable: approved && spent + price <= cap,
      blockers: [!approved && 'approval_required', spent + price > cap && 'budget_cap_reached'].filter(Boolean)
    };
  }

  /* Forge plan: upgrade cost from the existing Armory CATALOG only. */
  function forgePlan(botId, gearId, level) {
    var gate = canDo(botId, 'forge-items');
    if (!gate.ok) return { ok: false, why: gate.why };
    var G = gear();
    if (!G || !G.CATALOG) return { ok: false, why: 'armory catalog unavailable' };
    var c = null;
    G.CATALOG.forEach(function (x) { if (x.id === gearId) c = x; });
    if (!c) return { ok: false, why: 'not in the armory catalog' };
    if (c.kind === 'cosmetic' || !c.up) return { ok: false, why: c.name + ' does not upgrade' };
    var L = (typeof level === 'number' && level >= 1) ? Math.floor(level) : 0;
    if (L < 1) return { ok: false, why: 'not owned yet — forge upgrades owned gear' };
    if (L >= G.MAXL) return { ok: false, why: c.name + ' is already at max level ' + G.MAXL };
    return { ok: true, gear: gearId, name: c.name, fromLevel: L, toLevel: L + 1, costSparks: c.up[L - 1], costShownBeforeCharge: c.up[L - 1] };
  }

  /* Fight-beside-you companion seam. The host owns combat: opts.strike(target)
   * performs the hit through the existing combat path (damage numbers stay
   * with the host/combat core — none are set here). opts.target() returns the
   * owner's current lock-on target (WorldLockOn.target shape) or null.
   * opts.onReceipt(receipt) receives one receipt per companion action. */
  function createCompanion(opts) {
    opts = opts || {};
    var botId = opts.botId;
    var gate = canDo(botId, 'fight-companion');
    var seq = 0, lastStrikeAt = -Infinity, strikes = 0;
    var cadenceS = (typeof opts.cadenceS === 'number' && opts.cadenceS > 0) ? opts.cadenceS : 1.6;
    function emit(action, status, detail) {
      seq += 1;
      var r = { id: 'globot-companion-' + seq, kind: 'shaddai-globot-companion/1', botId: botId, botName: nameOf(botId), action: action, status: status, detail: detail || {} };
      if (typeof opts.onReceipt === 'function') { try { opts.onReceipt(r); } catch (e) { } }
      return r;
    }
    return {
      ok: gate.ok, why: gate.ok ? null : gate.why,
      /* step(nowS) -> receipt|null. Strikes the owner's lock-on target on the
       * cadence while a target exists; idles (no receipt) without one. */
      step: function (nowS) {
        if (!gate.ok) return emit('companion_blocked', 'blocked', { why: gate.why });
        var t = (typeof opts.target === 'function') ? opts.target() : null;
        if (!t) return null;
        if (nowS - lastStrikeAt < cadenceS) return null;
        lastStrikeAt = nowS;
        var res = null;
        if (typeof opts.strike === 'function') { try { res = opts.strike(t); } catch (e) { res = { ok: false, why: 'strike_failed' }; } }
        strikes += 1;
        return emit('companion_strike', res && res.ok === false ? 'blocked' : 'completed', {
          target: t.id || t.name || null,
          targetHpAfter: (res && typeof res.hpAfter === 'number') ? res.hpAfter : null,
          defeated: !!(res && res.defeated),
          strikes: strikes
        });
      },
      strikes: function () { return strikes; }
    };
  }

  root.WorldGlobotRoles = {
    TIERS: TIERS, NAMES: NAMES, ROLES: ROLES,
    WHEELED_ROLES: WHEELED_ROLES, WALKING_ROLES: WALKING_ROLES,
    tierOf: tierOf, nameOf: nameOf, rolesFor: rolesFor, canDo: canDo,
    fetchPlan: fetchPlan, forgePlan: forgePlan, createCompanion: createCompanion
  };
})(typeof window !== 'undefined' ? window : globalThis);
