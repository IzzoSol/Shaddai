/* world-realm-interiors.js — every realm-town building and Blender landmark becomes a walk-in interior (2026-10-22).
 *
 * Owner: "make the buildings functional with insides so we don't have to later". The K10/K10b/K28 kit GLBs are hollow shells
 * with a 3.0 x 3.4 m door on the front (= three +z, the interior engine's door wall); world-interiors-v3.js already furnishes
 * rooms by recipe. This glue registers them:
 *   - world-realm-kits.js fills window.__realmKitBuildings ({ id, realm, kind, x, z, yaw, canon }) — deed homes are listed
 *     with their deed id and register deed-gated (bare shell until furnished, 2026-12-01 lane9);
 *   - world-realm-dress.js fills window.__realmDressInteriors from hook_interior_* nodes (interior_recipe / _w / _d / _h extras).
 * sync() registers anything new once window.__interiorsV3 is ready; called by both builders and once the engine is ready, so
 * load order does not matter. canon = the building's circle collider, handed to the engine so the doorway opens when inside.
 * Sizes are the shell's inside (K10 KINDS / K10b TOWN_KINDS minus the 0.5 m walls), ground-floor ceiling. ?realminteriors=0 = off.
 */
(function (root) {
  'use strict';
  var OFF = typeof location !== 'undefined' && /[?&]realminteriors=0/.test(location.search || '');
  //            recipe           w     d     h   (metres, inside the shell)
  var KIND = {
    hall:       ['shaddai-hall', 23,   17,   8.5],
    shop:       ['storefront-s', 13,   11,   4.0],
    tower:      ['office',       15,   15,   3.8],
    inn:        ['home',         17,   13,   4.0],
    workshop:   ['techlab',      17,   13,   6.0],
    apartments: ['home',         13,   13,   3.6],
    home:       ['home',         10,   9,    3.8]    // deed home: GLB-measured inside (prim1 11.34x10.34 minus walls, lane9 2026-12-01)
  };
  var REALM_RECIPE = { volcano: { workshop: 'forge' } };   // Emberfall's workshop is a smithy
  // per-realm interior identity (2026-11-28 aesthetic pass): realm town interiors read as their realm,
  // not the city default. suburb/grid keep the city obsidian/emerald set (no entry = default).
  var REALM_STYLE = { desert: 'sand', arctic: 'ice', void: 'void', forest: 'forest', ocean: 'ocean', volcano: 'forge', darkforest: 'darkforest', meadow: 'meadow' };
  var done = {}, stats = { registered: 0, failed: 0 };
  function sync() {
    var iv3 = root.__interiorsV3; if (OFF || !iv3 || !iv3.register) return stats;
    (root.__realmKitBuildings || []).forEach(function (b) {
      if (done[b.id]) return; var k = KIND[b.kind]; if (!k) return;
      var recipe = (REALM_RECIPE[b.realm] && REALM_RECIPE[b.realm][b.kind]) || k[0], s = b.s || 1;
      // deed homes (2026-12-01 lane9): bare shell until the deed is furnished; the deed
      // refresh (world-home-deeds.js) syncs the state live. No price is set here.
      var spec = { id: b.id, key: 'realm-' + b.kind, recipe: recipe, style: REALM_STYLE[b.realm] || null, x: b.x, z: b.z, rot: b.yaw, w: k[1] * s, d: k[2] * s, h: k[3] * s, canon: b.canon || null };
      if (b.deed) {
        var deeds = (root.WorldHomeDeeds && root.WorldHomeDeeds.deeds) ? root.WorldHomeDeeds.deeds() : null;
        spec.deedGated = true; spec.homeId = b.id; spec.furnished = !!(deeds && deeds[b.id] && deeds[b.id].furnished);
      }
      try { iv3.register(spec); done[b.id] = 1; stats.registered++; }
      catch (e) { stats.failed++; console.warn('[realm-interiors] ' + b.id + ': ' + (e && e.message)); }   // not marked done: a later sync retries instead of leaving the building hollow forever
    });
    (root.__realmDressInteriors || []).forEach(function (b) {
      if (done[b.id]) return;
      try { iv3.register({ id: b.id, key: 'landmark', recipe: b.recipe, style: REALM_STYLE[b.realm] || null, x: b.x, z: b.z, rot: b.yaw, w: b.w, d: b.d, h: b.h, canon: b.canon || null }); done[b.id] = 1; stats.registered++; }
      catch (e) { stats.failed++; console.warn('[realm-interiors] ' + b.id + ': ' + (e && e.message)); }
    });
    return stats;
  }
  root.WorldRealmInteriors = { sync: sync, stats: function () { return stats; }, KIND: KIND };
})(typeof window !== 'undefined' ? window : this);
