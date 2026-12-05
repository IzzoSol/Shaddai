/* world-terrain-items.js — TERRAIN-SPECIFIC ITEMS + STARTING-TERRAIN GRANT (owner 2026-11-29: different terrains
 * need different items, e.g. heat; a player starting in a terrain comes with that terrain's item).
 *
 * Source of truth, no invented items: the requirement for a terrain is the hazard zone world-realm-zones.js
 * already applies there (REALM_ZONE) and the mask that zone needs (world-realm-hazards.js ZONES.need).
 * The starting item is the EXISTING world-gadgets.js catalog item whose WEAR perks meet that need:
 *   desert  -> desert-sun  (wrap 1)   -> 'desert-wrap'  grants mask-wrap 1     FULL
 *   arctic  -> arctic-cold (arctic 3) -> 'frost-kit'    grants mask-arctic 3   FULL
 *   void    -> void-drain  (gas 1)    -> 'respirator'   grants mask-gas 1      FULL for the realm zone
 *                                        (the castle-gas sub-zone needs gas 10: respirator is only partial there)
 *   volcano -> ember-heat  (lava 2)   -> GAP: no existing catalog item grants mask-lava (or resist-fire).
 *                                        Requirement is recorded and reported; nothing is invented or granted.
 *   grid / forest / suburb / meadow / ocean / darkforest: no hazard zone in the current systems, so no
 *   terrain item requirement exists and no starting item is granted. Flagged as 'none', not filled in.
 *
 * WorldTerrainItems.requirement(terrainId) -> { terrain, zone, need, item, status }   status: full|gap|none|unknown
 * WorldTerrainItems.check(terrainId, gear) -> { ok, warn, protectedPct, hpPerS }     via WorldRealmHazards.tick
 * WorldTerrainItems.grantStarting(terrainId, deps?) -> grants the terrain's existing item once per terrain
 *   (WorldGadgets.grant — the no-charge grant path, never buy(); idempotent via ShdInv perk
 *   'terrain-start:<terrainId>' and grant()'s own Already-owned guard). Gap/none terrains grant nothing.
 * WorldTerrainItems.watch({ getRealm, toast }) -> polls the strict realm; on first entry into a terrain
 *   (the player starting there) grants its item once. Returns { stop, granted }.
 * Pure rules part is DOM-free and node-testable; grant/watch use injected deps or the page globals.
 */
(function (root) {
  'use strict';
  /* mirrors world-realm-zones.js REALM_ZONE (void-drain wired realm-wide in the zones runtime 2026-11-29,
     lane 15R2; castle-gas / castle-lava sub-zones override it near the keep) */
  var REALM_ZONE = { arctic: 'arctic-cold', volcano: 'ember-heat', desert: 'desert-sun', void: 'void-drain' };
  /* terrain -> existing catalog item whose WEAR perks (world-gadgets.js) meet the zone need; null = no existing item */
  var TERRAIN_ITEM = { desert: 'desert-wrap', arctic: 'frost-kit', void: 'respirator', volcano: null };
  var TERRAINS = ['grid', 'void', 'desert', 'volcano', 'forest', 'suburb', 'meadow', 'ocean', 'darkforest', 'arctic'];
  function zones() { var H = root.WorldRealmHazards; return (H && H.ZONES) || {}; }
  function requirement(terrainId) {
    if (TERRAINS.indexOf(terrainId) < 0) return { terrain: terrainId, zone: null, need: null, item: null, status: 'unknown' };
    var zid = REALM_ZONE[terrainId] || null;
    if (!zid) return { terrain: terrainId, zone: null, need: null, item: null, status: 'none' };
    var z = zones()[zid];
    var item = Object.prototype.hasOwnProperty.call(TERRAIN_ITEM, terrainId) ? TERRAIN_ITEM[terrainId] : null;
    return { terrain: terrainId, zone: zid, zoneName: z ? z.name : zid, element: z ? z.element : null,
      need: z && z.need ? { mask: z.need.mask, level: z.need.level } : null, item: item,
      status: item ? 'full' : 'gap' };
  }
  function check(terrainId, gear) {
    var r = requirement(terrainId), H = root.WorldRealmHazards;
    if (!r.zone || !H) return { ok: true, warn: null, protectedPct: 100, hpPerS: 0, requirement: r };
    var t = H.tick(r.zone, gear || {}, 1);
    return { ok: !t.warn, warn: t.warn, protectedPct: t.protectedPct, hpPerS: t.hp, requirement: r };
  }
  function grantStarting(terrainId, deps) {
    deps = deps || {};
    var G = deps.gadgets || root.WorldGadgets, I = deps.inv || root.ShdInv;
    var r = requirement(terrainId);
    if (r.status === 'unknown') return { ok: false, granted: false, reason: 'unknown-terrain', requirement: r };
    if (r.status === 'none') return { ok: true, granted: false, reason: 'no-terrain-item', requirement: r };
    if (r.status === 'gap') return { ok: false, granted: false, reason: 'gap-no-existing-item', requirement: r };
    if (!G || !G.grant) return { ok: false, granted: false, reason: 'no-gadgets', requirement: r };
    var flag = 'terrain-start:' + terrainId;
    /* heal wear perks when the item is owned but perks went stale (store divergence / hydrate; lane 15R6).
       wearGear only raises perks, never lowers a better one; a genuinely lost item (not owned) is never re-granted. */
    function healWear() { try { if (G.has && G.has(r.item) && G.wearGear) G.wearGear(r.item); } catch (e) { } }
    if (I && I.perk && I.perk(flag)) { healWear(); return { ok: true, granted: false, reason: 'already-granted', requirement: r }; }
    if (G.has && G.has(r.item)) { if (I && I.setPerk) I.setPerk(flag, 1); healWear(); return { ok: true, granted: false, reason: 'already-owned', requirement: r }; }
    var res; try { res = G.grant(r.item, 1); } catch (e) { return { ok: false, granted: false, reason: 'grant-failed', requirement: r }; }   // throwing grant = transient: watch retries next poll
    if (res && res.ok) { if (I && I.setPerk) I.setPerk(flag, 1); return { ok: true, granted: true, reason: 'granted', item: r.item, msg: res.msg, requirement: r }; }
    return { ok: false, granted: false, reason: (res && res.msg) || 'grant-failed', requirement: r };
  }
  function watch(o) {
    o = o || {}; var seen = {}, granted = [], iv = null;
    function step() {
      var realm = o.getRealm && o.getRealm(); if (!realm || seen[realm]) return null;
      var r = grantStarting(realm, o.deps);
      /* mark seen only on a terminal outcome; a transient failure (no-gadgets / grant error) retries next poll (lane 15R3) */
      if (r.granted || r.reason === 'already-granted' || r.reason === 'already-owned' || r.reason === 'no-terrain-item' || r.reason === 'gap-no-existing-item' || r.reason === 'unknown-terrain') seen[realm] = 1;
      if (r.granted) { granted.push(realm); if (o.toast) o.toast('Starting gear for this terrain: ' + (r.msg || r.item), { tag: 'terrain-start', life: 3500 }); }
      else if (r.reason === 'gap-no-existing-item' && o.toast) o.toast('This terrain needs ' + r.requirement.need.mask + ' protection level ' + r.requirement.need.level + ' — no gear for it exists yet.', { tag: 'terrain-start', life: 3500 });
      return r;
    }
    if (typeof setInterval !== 'undefined' && !o.manual) iv = setInterval(step, o.pollMs || 1000);
    return { step: step, granted: granted, stop: function () { if (iv) clearInterval(iv); iv = null; } };
  }
  root.WorldTerrainItems = { TERRAINS: TERRAINS, REALM_ZONE: REALM_ZONE, TERRAIN_ITEM: TERRAIN_ITEM,
    requirement: requirement, check: check, grantStarting: grantStarting, watch: watch,
    report: function () { return TERRAINS.map(requirement); } };
})(typeof window !== 'undefined' ? window : globalThis);
