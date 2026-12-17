/* world-interiors-v3.js — SHADDAI INTERIOR ENGINE v3 (Map v4, ?map=v4), 2026-09-28.
 *
 * Real walk-in interiors for the city: the door slides open as you approach, you walk straight through (no loading
 * screen), the room lives INSIDE the building volume, furniture has colliders, NPCs stand at their slots and every
 * furniture use point is an E-prompt through the existing city-v3 → city-actions pipeline.
 * v2 (world-interiors.js: the 7 agent buildings, portal enter/exit) is untouched and keeps working.
 *
 *   var iv3 = window.buildWorldInteriorsV3({ THREE, scene, getPlayer: () => ({pos}), heightAt?, furniture?, city?,
 *       onUse?({building, kind, marker}), onEnter?(building), onExit?(building),
 *       data?: { fabric, canon, markers },          // parsed JSON; default: fetched from base ('/assets/world/')
 *       fetchJSON?, base?, fabricGroup?, setExteriorVisible?(building, visible), layout? (WORLD_LAYOUT), win? })
 *     → { ready, update(dt), nearestDoor(pos), enter(id), exit(), isInside(), current(), stats(), dispose(),
 *         handleInteract(marker), register(building), building(id), setNpcFactory(fn), active() }
 *
 * Coordinates: game units, U = 7/1.8 per metre. Every interior is built in its building's LOCAL frame in METRES
 * (x = width, z = depth, the door on the +z wall, y up from the floor) inside a group that carries
 * position (building centre, floor), rotation.y (= the building's collider rot) and scale U.
 * Local (a, b) metres → world: x = cx + (a·cos r + b·sin r)·U, z = cz + (−a·sin r + b·cos r)·U   (world-collision OBB rule).
 *
 * Furniture: window.SHADDAI_FURNITURE { build(kind, opts) → Group, kinds, meta(kind) } in metres when present; the
 * built-in FALLBACK (boxes, same meta shape) is used for any kind it does not have, so interiors work without it.
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;
  var WALL_T = 0.2;                 // m, interior shell wall thickness
  var ACTIVATE_M = 40, RELEASE_M = 48;   // collider swap + interior build radius (hysteresis), metres from the footprint
  var DOOR_OPEN_M = 2.0;            // leaves slide open inside this distance
  var MAX_NPCS = 12, CACHE_N = 3, MAX_LIGHTS = 4;
  var SCAN_S = 0.25;                // building scan rate (s)
  var PLAYER_R = 0.35;              // m (player-controller DEFAULT_TUNE.radius)

  // ── building types (.bl-cache/sc/sc-types.json; front = −Y Blender local = +z three local, door centred) ──
  var SC_TYPES = {
    'sc-storefront-s': { w: 16, d: 12, h: 6.4, recipe: 'storefront-s' },
    'sc-storefront-l': { w: 24, d: 16, h: 9.6, recipe: 'storefront-l' },
    'sc-office': { w: 20, d: 20, h: 12.8, recipe: 'office' },
    'sc-office-mid': { w: 20, d: 16, h: 16.0, recipe: 'office-mid' },
    'sc-market': { w: 28, d: 20, h: 7.2, recipe: 'market' },
    'sc-techlab': { w: 20, d: 16, h: 9.6, recipe: 'techlab' },
    'sc-civic-tower': { w: 16, d: 16, h: 48.4, recipe: 'civic-tower' },
    'sc-garden': { w: 24, d: 20, h: 3.0, recipe: null },      // open park, no interior
    'sc-teleport': { w: 20, d: 20, h: 6.5, recipe: null },    // open pad, no interior
    'sc-ad-pylon': { w: 4, d: 4, h: 18, recipe: null }
  };
  // Measured full-GLB bounds (metres, 2026-11-29). world-clusters-v4 scales each placed model by
  // len_m / max(sx,sz) (or len_m / h when by_height), so the interior frame must use the same
  // scale: the designed city places these models at 1.25–5.14× native size, and a native-size
  // room would bury its door metres inside the scaled façade.
  var SC_MODEL_BOUNDS = {
    'sc-storefront-s': { sx: 17.036, sz: 14.238, h: 8.924 },
    'sc-storefront-l': { sx: 24.568, sz: 17.105, h: 11.616 },
    'sc-office': { sx: 20.916, sz: 20.631, h: 14.864 },
    'sc-office-mid': { sx: 20.568, sz: 16.568, h: 18.017 },
    'sc-market': { sx: 29.0, sz: 20.998, h: 7.218 },
    'sc-techlab': { sx: 24.325, sz: 17.165, h: 13.599 },
    'sc-civic-tower': { sx: 16.569, sz: 16.882, h: 48.4 }
  };
  function fabricFrame(it, T) {
    var B = SC_MODEL_BOUNDS[it.key] || { sx: T.w, sz: T.d, h: T.h };
    var len = +it.len_m || 0;
    var scale = len > 0 ? (it.by_height ? len / B.h : len / Math.max(B.sx, B.sz)) : 1;
    if (!isFinite(scale) || scale <= 0) scale = 1;
    return { w: B.sx * scale, d: B.sz * scale, h: B.h * scale, scale: scale };
  }
  // canon (one-off) buildings: canon-colliders kind → recipe + the marker that stands at its door (1.2 m outside a wall)
  var CANON_BUILDINGS = {
    'culture-bld_arcade': { recipe: 'arcade', anchor: 'BLD_ARCADE' },
    'culture-bld_broadcast': { recipe: 'broadcast', anchor: 'BLD_BROADCAST' },
    'culture-bld_gallery_shop': { recipe: 'gallery', anchor: 'BLD_GALLERY_SHOP' },
    'culture-studio_01': { recipe: 'studio', anchor: null }, 'culture-studio_02': { recipe: 'studio', anchor: null },
    'culture-studio_03': { recipe: 'studio', anchor: null }, 'culture-studio_04': { recipe: 'studio', anchor: null },
    'deed-office': { recipe: 'deed-office', anchor: 'DEED_OFFICE' },
    'academy-hall': { recipe: 'campus', anchor: 'CLASS_02' }   // CLASS_01 was moved away from the hall (markers-v4 moved 2026-10-17); CLASS_02 stands 1.2 m outside its wall
  };
  // production-board building family (fal-assets/production/manifest.json) → recipe, for register() of future placements
  var BOARD_RECIPES = { 'bld-shop': 'storefront-s', 'bld-arcade': 'arcade', 'bld-forge': 'forge', 'bld-bank': 'bank', 'bld-office': 'office', 'bld-shaddai-hall': 'shaddai-hall' };
  var HOME_UNIT = { w: 10, d: 8, h: 4.2 };

  // ── SHADDAI Arcade games (IzzoSol/Shaddai-Arcade hall/packs: blackjack, skate, skillplay · IzzoSol/shaddai-games:
  //    gridiron, neon-hoops, dodgeball, starfall · Culture Lane cabinets ARCADE_CAB_01-04: reflex, rhythm, prediction, skill) ──
  var ARCADE_GAMES = [
    { id: 'blackjack', title: 'Royale Blackjack', src: 'Shaddai-Arcade' }, { id: 'skate', title: 'SKATE', src: 'Shaddai-Arcade' },
    { id: 'skillplay', title: 'Skill Play', src: 'Shaddai-Arcade' }, { id: 'gridiron', title: 'Gridiron', src: 'shaddai-games' },
    { id: 'neon-hoops', title: 'Neon Hoops', src: 'shaddai-games' }, { id: 'dodgeball', title: 'Dodgeball', src: 'shaddai-games' },
    { id: 'starfall', title: 'Starfall', src: 'shaddai-games' }, { id: 'reflex', title: 'Reflex', src: 'culture-lane' },
    { id: 'rhythm', title: 'Rhythm', src: 'culture-lane' }, { id: 'prediction', title: 'Prediction', src: 'culture-lane' }
  ];

  // ── built-in FALLBACK furniture meta (metres; item front = +z; usePoint / npcSlots in item-local metres) ──
  // fp = footprint [w, d] (includes chairs/stools that belong to the piece), col = collider half-extents + height,
  // overlay = flat / ceiling piece (no overlap test, no collider), color = fallback box colour.
  var FALLBACK = {
    'counter': { fp: [3.0, 0.8], h: 1.05, use: [0, 1.0], npc: [[0, -0.9]], color: 0x1c2a26 },
    'shelf': { fp: [2.0, 0.5], h: 2.1, color: 0x22262c },
    'holo-shelf': { fp: [1.6, 0.6], h: 2.0, color: 0x0f3a33 },
    'desk': { fp: [1.6, 1.6], h: 0.75, col: [0.8, 0.35], colZ: 0.4, use: [0, 1.2], npc: [[0, -0.45]], color: 0x2a2f36 },
    'meeting-table': { fp: [3.6, 2.4], h: 0.75, col: [1.5, 0.6], use: [0, 1.75], npc: [[-0.8, -1.0], [0.8, -1.0]], color: 0x2a2f36 },   // use 1.75: kit table is 2.62 deep (hz 1.31), so at 1.6 the stand point sat inside the footprint and the table never placed with the real kit (furniture lane 2026-11-28)
    'sofa': { fp: [2.2, 0.9], h: 0.8, seat: [[-0.55, 0.06], [0.55, 0.06]], seatY: 0.45, color: 0x303844 },   // seats: agents sit here (world-interior-agents.js)
    'bench': { fp: [1.8, 0.5], h: 0.45, seat: [[-0.45, 0], [0.45, 0]], seatY: 0.45, color: 0x6b5033 },   // WorldSit kinds (realm homes + placeable furniture)
    'stool': { fp: [0.5, 0.5], h: 0.45, seat: [[0, 0]], seatY: 0.45, color: 0x6b5033 },
    'chair': { fp: [0.6, 0.6], h: 0.9, seat: [[0, 0]], seatY: 0.45, color: 0x6b5033 },
    'bed-pod': { fp: [2.2, 1.3], h: 1.1, use: [0, 1.1], color: 0x1d2b3a },
    'wardrobe': { fp: [1.2, 0.6], h: 2.2, use: [0, 0.8], color: 0x262a30 },
    'stash': { fp: [1.0, 0.6], h: 0.9, use: [0, 0.8], color: 0x3a3320 },
    'terminal': { fp: [0.8, 0.6], h: 1.4, use: [0, 0.8], color: 0x0c1e1a },
    'mail-terminal': { fp: [0.7, 0.5], h: 1.3, use: [0, 0.8], color: 0x0c1e1a },
    'server-rack': { fp: [0.8, 1.0], h: 2.2, color: 0x14181c },
    'workbench': { fp: [2.0, 0.9], h: 0.95, use: [0, 1.0], npc: [[0.6, -0.95]], color: 0x2e3238 },
    'anvil-station': { fp: [2.0, 1.6], h: 1.1, use: [0, 1.4], npc: [[0.9, -1.25]], color: 0x3a2a1c },
    'class-desk-row': { fp: [4.0, 1.4], h: 0.75, col: [2.0, 0.35], colZ: 0.35, npc: [[0, -1.1]], color: 0x2a2f36 },   // student slot behind the row (lane V09R17 campus life work)
    'lectern': { fp: [0.8, 0.6], h: 1.2, use: [0, 0.9], npc: [[0, -0.8]], color: 0x2a2f36 },
    'gallery-frame': { fp: [1.6, 0.12], h: 1.4, use: [0, 1.1], color: 0x0a0c10, wall: true, mountY: 0.9 },   // wall piece: hangs with centre ~1.6 m (kit frame spans y 0.2–1.4, so at y=0 it floated 0.2 m off the floor; furniture lane 2026-11-28)
    'arcade-cabinet': { fp: [0.9, 0.9], h: 1.9, use: [0, 1.0], color: 0x10202a },
    'casino-table': { fp: [2.4, 1.4], h: 0.8, use: [0, 1.2], npc: [[0, -1.15]], color: 0x0e3a24 },
    'bar-counter': { fp: [3.0, 1.4], h: 1.1, col: [1.5, 0.35], colZ: -0.35, use: [0, 1.1], npc: [[0, -1.1]], color: 0x1c2a26 },   // use 1.1: at 0.8 the stand point sat inside the 1.4-deep footprint, so the bar could never place (furniture-props lane 2026-11-28)
    'planter': { fp: [0.8, 0.8], h: 1.0, color: 0x1f3a22 },
    'stall': { fp: [2.4, 1.6], h: 2.4, col: [1.2, 0.2], colZ: 0.5, use: [0, 1.3], npc: [[0, -0.3]], color: 0x2c2418 },
    'broadcast-desk': { fp: [2.4, 1.2], h: 0.9, use: [0, 1.1], npc: [[0, -0.95]], color: 0x241c2e },
    'lift': { fp: [2.2, 2.2], h: 3.0, use: [0, 1.6], color: 0x1a1e24 },
    'stairs': { fp: [1.4, 4.2], h: 0.2, color: 0x2a2e34, noCol: true },
    'hydro-station': { fp: [1.6, 0.7], h: 1.1, use: [0, 0.9], color: 0x1c3a44 },          // cook / water still (sand houses)
    'comms-console': { fp: [1.2, 0.8], h: 1.3, use: [0, 0.95], npc: [[1.05, 0.3]], color: 0x241c2e },
    'grow-rack': { fp: [2.0, 0.7], h: 2.4, use: [0, 0.9], npc: [[1.4, 0.5]], color: 0x1f3a22 },   // food-wall harvest station
    'rug': { fp: [3.0, 2.0], h: 0.02, overlay: true, color: 0x123a30 },
    'ceiling-light': { fp: [1.2, 1.2], h: 0.08, overlay: true, ceiling: true, color: 0xd8fff0 }
  };
  // my kind → names the furniture library may use (compared normalised: lower-case, no - _ space)
  var ALIASES = {
    'shelf': ['display-shelf', 'display shelf'], 'desk': ['office-desk', 'office desk', 'desk-chair', 'office-desk-chair'],
    'bed-pod': ['bed', 'pod', 'bed-pod'], 'anvil-station': ['forge-anvil', 'forge anvil station', 'anvil'],
    'class-desk-row': ['class-desk', 'desk-row'], 'casino-table': ['casino', 'blackjack-table'], 'server-rack': ['rack'],
    'mail-terminal': ['terminal'], 'broadcast-desk': ['desk', 'office-desk'], 'stall': ['counter'], 'lift': ['elevator'],
    'gallery-frame': ['frame', 'gallery frame'], 'arcade-cabinet': ['cabinet', 'arcade'], 'bar-counter': ['bar'],
    'ceiling-light': ['light', 'ceiling light'], 'holo-shelf': ['holoshelf', 'shelf']
  };
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s_-]+/g, ''); }

  // meta(kind) normalised: { fp:[w,d], h, col:{hx,hz,h,oz}|null, use:[x,z]|null, npc:[[x,z]], overlay, libKind }
  function resolveKind(kind, furniture) {
    if (!furniture || !furniture.kinds) return null;
    var list = Array.isArray(furniture.kinds) ? furniture.kinds : Object.keys(furniture.kinds), want = [kind].concat(own(ALIASES, kind) ? ALIASES[kind] : []);
    for (var i = 0; i < want.length; i++) for (var j = 0; j < list.length; j++) if (norm(list[j]) === norm(want[i])) return list[j];
    return null;
  }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  // bounded kit seam (2026-12-06): kit-supplied numbers are strict finite numbers under caps far
  // above every real kit/fallback value (largest piece 4.2 m, tallest 3.0 m, stand spots ≤1.6 m);
  // coercive or absurd values read as absent, so the fallback size/spot wins and the piece places.
  function kitNum(v, cap) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= cap ? v : null; }
  function pt(p) {
    var a = Array.isArray(p) ? p : (p && typeof p === 'object' ? [p.x, p.z != null ? p.z : p.y] : null);
    if (!a) return null;
    var x = a[0], z = a[1];
    return (typeof x === 'number' && isFinite(x) && Math.abs(x) <= 16 && typeof z === 'number' && isFinite(z) && Math.abs(z) <= 16) ? [x, z] : null;
  }
  // LIGHTING DEPTH 2026-11-30: interiors lit per building type — warm trade light, cool lab light,
  // neutral office light, gold civic light, warm home light. Pure (tested).
  // FINISH LOOP 2: the tint now resolves from BOTH the building key and its recipe, so realm
  // buildings (key 'realm-shop'/'realm-tower'/… with recipes storefront-s/office/…) and bare
  // recipe names get their type tint instead of falling through to the mint default — the
  // per-type read is the same in the city fabric and the realm towns.
  // THEME LIGHT PAIRS (2026-11-30 detail r2, E10): world-highend-homes register() fills this
  // registry from its AESTHETICS warmLight/coolExterior pairs (keyed by recipe and style).
  // Themed homes then light warm inside (pool tint = warmLight) against cool window glass
  // (windowGlowFor colour = coolExterior) — same fixed pool, zero new lights.
  var THEME_LIGHT_PAIRS = {};
  function themePairFor(key, recipe) {
    var r = String(recipe || ''), k = String(key || '');
    if (THEME_LIGHT_PAIRS[r]) return THEME_LIGHT_PAIRS[r];
    if (THEME_LIGHT_PAIRS[k]) return THEME_LIGHT_PAIRS[k];
    var s = (k + ' ' + r).toLowerCase(), ids = Object.keys(THEME_LIGHT_PAIRS);
    for (var i = 0; i < ids.length; i++) if (s.indexOf(ids[i]) >= 0) return THEME_LIGHT_PAIRS[ids[i]];
    return null;
  }
  // CEILING FIXTURE VARIANT (2026-11-30 detail r2, E9): homes/markets/civic rooms get a pendant
  // fixture (rod + shade + glow core, emissive only); labs/offices/shops keep the flush plate.
  function ceilingFixtureFor(recipe) {
    return /home|market|castle|library|civic|gallery|hall|inn|burrow|dome|pod|farm/.test(String(recipe || '')) ? 'pendant' : 'flush';
  }
  function interiorLightTint(key, recipe) {
    var pair = themePairFor(key, recipe);
    if (pair && pair.warmLight != null) return pair.warmLight;
    var s = (String(key || '') + ' ' + String(recipe || '')).toLowerCase();
    if (/techlab/.test(s)) return 0xbfe8ff;
    if (/market/.test(s)) return 0xffd9a0;
    if (/storefront|shop/.test(s)) return 0xffe2b8;
    if (/civic|hall|bank|deed|campus|gallery|library|castle/.test(s)) return 0xffe9c4;
    if (/office|broadcast|tower/.test(s)) return 0xe8f0ff;
    if (/forge/.test(s)) return 0xffc98a;
    if (/home|inn|apartment/.test(s)) return 0xffdfae;
    return 0xdffff4;
  }
  function metaFor(kind, furniture) {
    var fb = own(FALLBACK, kind) ? FALLBACK[kind] : { fp: [1, 1], h: 1, color: 0x2a2f36 }, lib = resolveKind(kind, furniture), m = null;
    if (lib && typeof furniture.meta === 'function') { try { m = furniture.meta(lib); } catch (e) { m = null; } }
    if (!m || typeof m !== 'object') m = null;
    // the library is authoritative for size only when its meta is usable (bounded seam 2026-12-06:
    // huge-finite/coercive sizes passed the old isFinite gates and silently unplaced the piece, and a
    // truthy-but-unusable meta still claimed the kit template against the fallback footprint)
    var fpPresent = !!(m && Array.isArray(m.footprint_m));
    var fx = fpPresent ? kitNum(m.footprint_m[0], 12) : null;
    var fz = fpPresent ? kitNum(m.footprint_m[1], 12) : null;
    var fpValid = fx != null && fz != null;
    var kitOk = fpValid && !fb.overlay;
    // a present-but-absurd footprint distrusts the kit geometry too (it was measured from it);
    // a meta with no footprint keeps the old contract (kit geometry at the fallback size)
    var out = { kind: kind, libKind: m && (!fpPresent || fpValid) ? lib : null, fp: fb.fp.slice(), h: fb.h, use: fb.use ? fb.use.slice() : null,
      npc: (fb.npc || []).map(function (p) { return p.slice(); }), overlay: !!fb.overlay, ceiling: !!fb.ceiling, color: fb.color, wall: !!fb.wall, mountY: fb.mountY || 0,
      seat: fb.seat ? fb.seat.map(function (p) { return p.slice(); }) : null, seatY: fb.seatY || 0.45 };   // seat/seatY were dropped here, so L.seats stayed empty and seated agents never spawned (furniture-props lane 2026-11-28)
    var cx = fb.col ? fb.col[0] : fb.fp[0] / 2, cz = fb.col ? fb.col[1] : fb.fp[1] / 2;
    out.col = (fb.overlay || fb.noCol) ? null : { hx: cx, hz: cz, h: fb.h, oz: fb.colZ || 0 };
    if (kitOk) {
      out.fp = [Math.max(fx, 0.2), Math.max(fz, 0.1)];
      var kh = kitNum(m.height_m, 8); if (kh != null) out.h = kh;
      if (m.collider === null) out.col = null;
      else if (m.collider && typeof m.collider === 'object') {
        var chx = kitNum(m.collider.hx, 12), chz = kitNum(m.collider.hz, 12), chh = kitNum(m.collider.h, 8);
        if (chx != null && chz != null) out.col = { hx: Math.min(chx, out.fp[0] / 2), hz: Math.min(chz, out.fp[1] / 2), h: chh != null ? chh : out.h, oz: 0 };
      }
      var ku = m.usePoint ? pt(m.usePoint) : null; if (ku) out.use = ku;
      var kn = null;
      if (Array.isArray(m.npcSlots)) { kn = m.npcSlots.slice(0, 16).map(pt).filter(Boolean); if (kn.length) out.npc = kn; else kn = null; }
      // lane V09R26: a kit that deepens a footprint without supplying its own usePoint/npcSlots left the
      // fallback stand spots inside the inflated footprint — a 1.2 m-deep lectern put use 0.9 inside
      // 0.6+0.35, so place() rejected every lectern and halls lost all teachers with no solids present.
      // Push a spot that would overlap out along its dominant axis to clear by 0.05 m; spots that
      // already clear (canon + the real kit) are byte-identical, and kit-supplied spots are never moved.
      var pushOut = function (p, hx, hz, oz) {
        if (Math.abs(p[0]) < hx + PLAYER_R && Math.abs(p[1] - oz) < hz + PLAYER_R) {
          if (Math.abs(p[1] - oz) >= Math.abs(p[0])) p[1] = oz + (p[1] - oz < 0 ? -1 : 1) * (hz + PLAYER_R + 0.05);
          else p[0] = (p[0] < 0 ? -1 : 1) * (hx + PLAYER_R + 0.05);
        }
      };
      if (!ku && out.use) { pushOut(out.use, out.fp[0] / 2, out.fp[1] / 2, 0); if (out.col) pushOut(out.use, out.col.hx, out.col.hz, out.col.oz || 0); }
      if (!kn && out.col) out.npc.forEach(function (p) { pushOut(p, out.col.hx, out.col.hz, out.col.oz || 0); });
    }
    return out;
  }

  // ── seeded RNG (same building → same room) ──
  function hash(s) { s = String(s); var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rngOf(seed) {
    var a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // item-local (a, b) → room-local for quarter-turn q (front +z → q0 +z, q1 +x, q2 −z, q3 −x)
  function rotPt(a, b, q) { q = q & 3; return q === 0 ? [a, b] : q === 1 ? [b, -a] : q === 2 ? [-a, -b] : [-b, a]; }
  // 45°-step rotation for player-placed furniture (r8 = 0..7, angle = r8·π/4); layout rects stay
  // axis-aligned by using the rotated footprint's AABB, so every existing overlap test still holds.
  function rotPtA(a, b, ang) { var c = Math.cos(ang), s = Math.sin(ang); return [a * c + b * s, -a * s + b * c]; }
  function aabbHalf(w, d, ang) { var c = Math.abs(Math.cos(ang)), s = Math.abs(Math.sin(ang)); return [(w * c + d * s) / 2, (w * s + d * c) / 2]; }
  // role idle motion (lane V09R17 life work; accessories/anim/interiors polish 2026-11-30): pure,
  // allocation-light; arms in radians (forward = negative), headY yaw drift. Added bounded secondary
  // reads — headX nod, torso lean, bob, armZ sway — so work/idle inside buildings reads alive without
  // changing arm/headY bounds. Bounds: arms [-1.45,-0.05], |headY| <= 0.15, |headX| <= 0.18,
  // |torso| <= 0.12, bob [-0.02,0.03], |armZ| <= 0.25.
  function motionFor(role, t, phase) {
    // finite seam (2026-12-04 buildings slice): a non-finite clock/phase read as 0 (a valid idle pose),
    // never NaN arms/head/bob. Valid numbers pass through bit-identical.
    if (!isFinite(t)) t = 0;
    if (!isFinite(phase)) phase = 0;
    var s = Math.sin;
    switch (role) {
      case 'smith': { var u = ((t * 3.4 + phase) / (Math.PI * 2)) % 1; if (u < 0) u += 1; var lift = u < 0.68 ? 1 - Math.pow(1 - u / 0.68, 3) : 1 - Math.pow((u - 0.68) / 0.32, 2); return { armL: -0.8 + s(t * 1.7 + phase) * 0.05, armR: -0.05 - lift, headY: s(t * 0.6 + phase) * 0.05, headX: 0.08 + lift * 0.08, torso: 0.04 + lift * 0.07, bob: -lift * 0.012, armLZ: s(t * 1.7 + phase) * 0.03, armRZ: -lift * 0.05 }; }   // hammer: slow lift, fast strike, shoulders follow
      case 'host': return { armL: -0.7 + s(t * 1.9 + phase + 2.1) * 0.3, armR: -0.7 + s(t * 1.9 + phase) * 0.3, headY: s(t * 0.9 + phase) * 0.15, headX: s(t * 1.3 + phase) * 0.05, torso: s(t * 0.9 + phase + 0.4) * 0.04, bob: s(t * 2.4 + phase) * 0.012, armLZ: s(t * 1.9 + phase + 2.1) * 0.08, armRZ: -s(t * 1.9 + phase) * 0.08 };   // on-air gestures
      case 'teacher': return { armL: -0.45 + s(t * 1.1 + phase) * 0.06, armR: -1.3 + s(t * 0.8 + phase) * 0.12, headY: s(t * 0.6 + phase) * 0.12, headX: 0.03 + s(t * 0.9 + phase) * 0.04, torso: 0.02, bob: s(t * 1.8 + phase) * 0.006, armLZ: s(t * 1.1 + phase) * 0.02, armRZ: s(t * 0.8 + phase) * 0.03 };   // pointing arm
      case 'student': return { armL: -0.8 + s(t * 1.3 + phase) * 0.03, armR: -0.85 + s(t * 4.6 + phase) * 0.08, headY: s(t * 0.5 + phase) * 0.06, headX: 0.12 + s(t * 1.1 + phase) * 0.03, torso: 0.05, bob: s(t * 2.0 + phase) * 0.004, armLZ: 0, armRZ: s(t * 4.6 + phase) * 0.02 };   // writing hand, head down
      case 'crafter': { var cw = s(t * 2.6 + phase); cw = cw * cw * cw; return { armL: -0.85 - cw * 0.18, armR: -0.85 + cw * 0.18, headY: s(t * 0.7 + phase) * 0.05, headX: 0.07 + Math.abs(cw) * 0.04, torso: 0.03 + cw * 0.025, bob: -Math.abs(cw) * 0.006, armLZ: cw * 0.04, armRZ: -cw * 0.04 }; }   // alternating bench work, dwells at each reach
      case 'farmer': { var fw = s(t * 1.4 + phase); fw = fw * fw * fw; return { armL: -0.6 - fw * 0.15, armR: -0.9 + fw * 0.25, headY: s(t * 0.6 + phase) * 0.07, headX: 0.05 + fw * 0.05, torso: 0.03 + fw * 0.05, bob: -fw * 0.008, armLZ: fw * 0.03, armRZ: -fw * 0.04 }; }   // tending reach with a held end pose
      case 'bartender': case 'dealer': return { armL: -0.95 + s(t * 1.6 + phase) * 0.07, armR: -0.9 + s(t * 2.2 + phase) * 0.2, headY: s(t * 0.7 + phase) * 0.08, headX: s(t * 1.2 + phase) * 0.04, torso: s(t * 1.1 + phase) * 0.025, bob: s(t * 2.1 + phase) * 0.007, armLZ: s(t * 1.6 + phase) * 0.03, armRZ: -s(t * 2.2 + phase) * 0.05 };   // serve / deal
      default: return { armL: -0.95 + s(t * 1.6 + phase) * 0.07, armR: -0.95 + s(t * 1.6 + phase + 1.3) * 0.07, headY: s(t * 0.7 + phase) * 0.08, headX: s(t * 1.0 + phase) * 0.03, torso: s(t * 0.8 + phase) * 0.018, bob: s(t * 2.0 + phase) * 0.006, armLZ: s(t * 1.6 + phase) * 0.02, armRZ: -s(t * 1.6 + phase + 1.3) * 0.02 };   // merchant idle + subtle life
    }
  }
  // Interior cycle/finish reads (2026-11-30): window glow follows the day/night clock; floor finish
  // names the per-type surface so dusk frames can prove stone/carpet/medallion/grid/planks distinctly.
  function clamp01(x) { return !(x > 0) ? 0 : x > 1 ? 1 : x; }   // NaN reads as 0 (2026-12-04): a bad day-clock state must not NaN window glow / lamp boost
  function interiorCycleFor(state) {
    var night = 0, golden = 0, day = 1, phase = 'day', lamp = null;
    if (typeof state === 'number') { night = clamp01(state); day = 1 - night; }
    else if (state) {
      night = clamp01(state.night != null ? state.night : (state.nightFactor != null ? state.nightFactor : (state.isNight ? 1 : 0)));
      golden = clamp01(state.golden || 0);
      day = clamp01(state.day != null ? state.day : 1 - night);
      phase = state.phase || (night >= 0.5 ? 'night' : (golden > 0.35 ? 'dusk' : 'day'));
      // FINISH LOOP 2: when the sky clock supplies its lamp factor, interior window glow rides
      // the SAME lampFactor curve as the exterior lamps/windows. The old night+golden blend
      // lagged badly just after sunset (exterior lamps full, interiors at ~0.37), so inside
      // and outside lit up at different times. The blend stays as the no-lamp fallback.
      if (state.lamp != null) lamp = clamp01(state.lamp);
      else if (state.lampFactor != null) lamp = clamp01(state.lampFactor);
    }
    var windowGlow = lamp != null ? lamp : clamp01(night * 0.82 + golden * 0.55);
    return { night: night, golden: golden, day: day, phase: phase, lamp: lamp, windowGlow: windowGlow, lampBoost: 0.72 + windowGlow * 0.55, floorSheen: 0.18 + golden * 0.5 + night * 0.22 };
  }
  function windowGlowFor(key, cycle) {
    var c = interiorCycleFor(cycle), k = String(key || '');
    var warm = /market|storefront|home|shaddai-hall|castle-hall|forge/.test(k) ? 1 : /techlab|office|broadcast/.test(k) ? 0.55 : 0.78;
    var cool = /techlab|office|broadcast/.test(k) ? 1 : 0.35;
    // FINISH LOOP 2: window colour matches the per-type pool tint family — techlab cool cyan,
    // office neutral (was cyan, read as a second techlab), civic gold, trade/home warm.
    // FINISH LOOP 3 spot-check: forge windows now read ember (matching its 0xffc98a pool tint)
    // instead of the generic trade warm — bank already rides the civic gold family.
    var pair = themePairFor(null, k);
    var color = (pair && pair.coolExterior != null) ? pair.coolExterior
      : /techlab/.test(k) ? 0x9ffcff
      : /office|broadcast/.test(k) ? 0xdfeaff
      : /forge/.test(k) ? 0xffb066
      : /civic|hall|bank|deed|campus|gallery|library|castle/.test(k) ? 0xffe2a8
      : 0xffc37a;
    return {
      intensity: 0.22 + c.windowGlow * (0.85 + warm * 0.75),
      warm: warm, cool: cool,
      color: color,
      lampBoost: c.lampBoost, floorSheen: c.floorSheen, phase: c.phase
    };
  }
  function floorFinishFor(key) {
    var k = String(key || '');
    if (k === 'market') return { kind: 'stone', label: 'market stone', sheen: 0.42 };
    if (/^(office|office-mid|broadcast)$/.test(k)) return { kind: 'carpet', label: 'office carpet seams', sheen: 0.12 };
    if (/^(civic-tower|bank|deed-office|campus|shaddai-hall|gallery|library)$/.test(k)) return { kind: 'medallion', label: 'civic medallion', sheen: 0.5 };
    if (k === 'techlab') return { kind: 'grid', label: 'techlab grid', sheen: 0.62 };
    if (/^(home|sand-dome|sand-tower|sand-stepped|sand-courtyard|earth-burrow|cave-home|leaf-tree-home|pod-home|forge-home|arctic-dome)$/.test(k)) return { kind: 'planks', label: 'home planks', sheen: 0.2 };
    if (/^storefront/.test(k)) return { kind: 'tile', label: 'storefront tile', sheen: 0.38 };
    return { kind: 'tile', label: 'interior tile', sheen: 0.3 };
  }
  // render-cap NPC selection (lane V09R18): slice(0, cap) starved whole roles at real sizes — append
  // order put the campus smiths and the third classroom's teacher past the cap at 56x30. Fair pick:
  // round-robin allocation across roles (first-appearance order), stride-spread within a role,
  // original layout order preserved. At or under cap this is the identity. Pure + deterministic.
  function pickNpcs(npcs, cap) {
    if (!npcs || npcs.length <= cap) return (npcs || []).slice();
    var groups = [], byRole = {}, i, g;
    for (i = 0; i < npcs.length; i++) { var r = npcs[i].role; if (!byRole[r]) { byRole[r] = []; groups.push(byRole[r]); } byRole[r].push(i); }
    var alloc = groups.map(function () { return 0; }), left = cap;
    while (left > 0) { var progressed = false; for (g = 0; g < groups.length && left > 0; g++) if (alloc[g] < groups[g].length) { alloc[g]++; left--; progressed = true; } if (!progressed) break; }
    var keep = {};
    groups.forEach(function (idxs, gi) {
      var n = idxs.length, k = alloc[gi]; if (!k) return;
      // lane V09R21: tagged subgroups (campus classrooms) share the role's allocation evenly, and within a
      // subgroup the starting slot-depth band rotates per subgroup — the plain stride left the middle desk
      // band empty in every classroom at 36x24/56x30 (bands 2/3). Untagged roles keep the legacy stride.
      var subs = [], byTag = {};
      idxs.forEach(function (ix) { var t = npcs[ix].tag || ''; if (!byTag[t]) { byTag[t] = []; subs.push(byTag[t]); } byTag[t].push(ix); });
      if (subs.length < 2) { for (var j = 0; j < k; j++) keep[idxs[Math.floor((j + 0.5) * n / k)]] = 1; return; }
      var sAlloc = subs.map(function () { return 0; }), sLeft = k;
      while (sLeft > 0) { var prog = false; for (var s2 = 0; s2 < subs.length && sLeft > 0; s2++) if (sAlloc[s2] < subs[s2].length) { sAlloc[s2]++; sLeft--; prog = true; } if (!prog) break; }
      subs.forEach(function (sub, si) {
        var ks = sAlloc[si]; if (!ks) return;
        var bands = [], byZ = {};
        sub.forEach(function (ix) { var zk = Math.round(npcs[ix].z * 10); if (!byZ[zk]) { byZ[zk] = []; bands.push(byZ[zk]); } byZ[zk].push(ix); });
        var nb = bands.length, bAlloc = bands.map(function () { return 0; }), bLeft = ks, bi = si % nb;
        while (bLeft > 0) { if (bAlloc[bi] < bands[bi].length) { bAlloc[bi]++; bLeft--; } bi = (bi + 1) % nb; }
        bands.forEach(function (band, bj) { var kb = bAlloc[bj]; for (var j2 = 0; j2 < kb; j2++) keep[band[Math.floor((j2 + 0.5) * band.length / kb)]] = 1; });
      });
    });
    return npcs.filter(function (_, i2) { return keep[i2]; });
  }
  function rectsOverlap(a, b, eps) {
    eps = eps == null ? 1e-4 : eps;
    return Math.abs(a.x - b.x) < a.hx + b.hx - eps && Math.abs(a.z - b.z) < a.hz + b.hz - eps;
  }
  function inRect(x, z, r, pad) { pad = pad || 0; return Math.abs(x - r.x) < r.hx + pad && Math.abs(z - r.z) < r.hz + pad; }

  // ════════════════════════════ LAYOUT (pure, deterministic) ════════════════════════════
  // A layout is plain data in room-local metres (x ∈ ±W/2, z ∈ ±D/2, door on the +z wall):
  //   { id, recipe, W, D, H, ceil, open, door:{x,w,h}, walls:[rect+h], items:[…], uses:[…], npcs:[…], lights:[…], colliders:[…], solids:[…] }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function grow(r, p) { return { x: r.x, z: r.z, hx: r.hx + p, hz: r.hz + p }; }
  function makeLayout(b, furniture) {
    var R = own(RECIPES, b.recipe) ? RECIPES[b.recipe] : null;
    if (!R) throw new Error('no recipe ' + b.recipe);
    // finite seam (2026-12-05 furniture slice): bad room dims read as the recipe's standard room —
    // NaN dims poisoned every layout number, Infinity width hung the recipe loops, negative width
    // clamped the door outside the room. Cap 400 m sits far above the largest real frame (56 m).
    var dim = function (v, std, cap) { v = +v; return isFinite(v) && v > 0 ? (cap && v > cap ? cap : v) : std; };
    var W = dim(b.w, R.size ? R.size[0] : 12, 400), D = dim(b.d, R.size ? R.size[1] : 10, 400), H = dim(b.h, R.size ? R.size[2] : 4.2, 0), dw = R.doorW || 2.4;
    var L = { id: b.id, recipe: b.recipe, W: W, D: D, H: H, ceil: clamp(Math.min(H - 0.3, R.ceil || 4.2), 3.0, 8), open: !!R.open,
      door: { x: clamp(isFinite(b.doorX) ? b.doorX : 0, -W / 2 + dw / 2 + 0.6, W / 2 - dw / 2 - 0.6), w: dw, h: Math.min(3.0, H - 0.4) },
      walls: [], items: [], decor: [], clear: [], uses: [], npcs: [], seats: [], lights: [], colliders: [], solids: (b.solids || []).filter(function (s) { return s && isFinite(s.x) && isFinite(s.z) && isFinite(s.hx) && isFinite(s.hz) && s.hx > 0 && s.hz > 0; }), style: b.style || R.style || null };
    var T = WALL_T, inner = { x0: -W / 2 + T, x1: W / 2 - T, z0: -D / 2 + T, z1: D / 2 - T };
    var rng = rngOf(hash(b.id + '|' + b.recipe)), metas = Object.create(null);
    function M(kind) { return metas[kind] || (metas[kind] = metaFor(kind, furniture)); }
    function wall(x, z, hx, hz, kind, y0, hh) { if (hx > 0.01 && hz > 0.01) L.walls.push({ x: x, z: z, hx: hx, hz: hz, h: hh == null ? L.ceil : hh, y0: y0 || 0, kind: kind || 'shell' }); }
    function clearRect(x, z, hx, hz, tag) { L.clear.push({ x: x, z: z, hx: hx, hz: hz, tag: tag || '' }); }
    // ── shell: 4 walls, the front one split around the door gap ──
    if (!L.open) {
      var dr = L.door, fz = D / 2 - T / 2, gl = dr.x - dr.w / 2, gr = dr.x + dr.w / 2;
      wall(0, -D / 2 + T / 2, W / 2, T / 2); wall(-W / 2 + T / 2, 0, T / 2, D / 2 - T); wall(W / 2 - T / 2, 0, T / 2, D / 2 - T);
      wall((-W / 2 + gl) / 2, fz, (gl + W / 2) / 2, T / 2, 'front');
      wall((gr + W / 2) / 2, fz, (W / 2 - gr) / 2, T / 2, 'front');
      if (L.ceil > dr.h + 0.05) wall(dr.x, fz, dr.w / 2, T / 2, 'lintel', dr.h, L.ceil - dr.h);   // transom wall above the door: the split front wall left sky showing over every door taller than 3 m rooms
    }
    clearRect(L.door.x, D / 2 - 1.7, L.door.w / 2 + 0.4, 1.7, 'door');   // keep the entry walkable
    function blocked(r) {
      var i;
      for (i = 0; i < L.walls.length; i++) if (rectsOverlap(r, L.walls[i])) return true;
      for (i = 0; i < L.solids.length; i++) if (rectsOverlap(r, L.solids[i])) return true;
      return false;
    }
    function pointFree(x, z, selfItem) {   // a standing spot: inside, off walls and off every other footprint
      var p = { x: x, z: z, hx: PLAYER_R, hz: PLAYER_R }, i;
      if (x - PLAYER_R < inner.x0 || x + PLAYER_R > inner.x1 || z - PLAYER_R < inner.z0 || z + PLAYER_R > inner.z1) return false;
      if (blocked(p)) return false;
      for (i = 0; i < L.items.length; i++) { var it = L.items[i]; if (it === selfItem || it.overlay) continue; if (rectsOverlap(p, it.rect)) return false; }
      if (selfItem && selfItem.col && rectsOverlap(p, selfItem.col)) return false;
      return true;
    }
    // place(kind, x, z, q, opt{use, npc, tag, data}) → item | null  (all checks; nothing is added on failure)
    function place(kind, x, z, q, opt) {
      opt = opt || {}; q = (q || 0) & 3;
      var r8 = opt.r8 != null ? (opt.r8 & 7) : q * 2, ang = r8 * Math.PI / 4, fine = r8 & 1;
      var m = M(kind), odd = q & 1, i, s;
      var hh = fine ? aabbHalf(m.fp[0], m.fp[1], ang) : [(odd ? m.fp[1] : m.fp[0]) / 2, (odd ? m.fp[0] : m.fp[1]) / 2];
      var hx = hh[0], hz = hh[1];
      var rect = { x: x, z: z, hx: hx, hz: hz };
      if (x - hx < inner.x0 - 1e-6 || x + hx > inner.x1 + 1e-6 || z - hz < inner.z0 - 1e-6 || z + hz > inner.z1 + 1e-6) return null;
      var item = { kind: kind, x: x, z: z, q: q, r8: r8, rect: rect, h: m.h, overlay: m.overlay, ceiling: m.ceiling, mountY: m.mountY || 0, color: m.color, libKind: m.libKind,
        col: null, use: null, npcs: [], tag: opt.tag || null, data: opt.data || null };
      if (!m.overlay) {
        if (blocked(rect)) return null;
        for (i = 0; i < L.items.length; i++) if (!L.items[i].overlay && rectsOverlap(rect, L.items[i].rect)) return null;
        for (i = 0; i < L.clear.length; i++) if (rectsOverlap(rect, L.clear[i])) return null;
        if (m.col) {
          var co = fine ? rotPtA(0, m.col.oz || 0, ang) : rotPt(0, m.col.oz || 0, q);
          var ch = fine ? aabbHalf(m.col.hx * 2, m.col.hz * 2, ang) : [odd ? m.col.hz : m.col.hx, odd ? m.col.hx : m.col.hz];
          item.col = { x: x + co[0], z: z + co[1], hx: ch[0], hz: ch[1], h: m.col.h };
        }
      }
      var spots = [];
      if (opt.use && m.use) { var up = fine ? rotPtA(m.use[0], m.use[1], ang) : rotPt(m.use[0], m.use[1], q); spots.push({ t: 'use', x: x + up[0], z: z + up[1] }); }
      var roles = opt.npc ? (Array.isArray(opt.npc) ? opt.npc : [opt.npc]) : [];
      for (i = 0; i < roles.length && i < m.npc.length; i++) { var np = fine ? rotPtA(m.npc[i][0], m.npc[i][1], ang) : rotPt(m.npc[i][0], m.npc[i][1], q); spots.push({ t: 'npc', role: roles[i], x: x + np[0], z: z + np[1] }); }
      for (i = 0; i < spots.length; i++) {
        s = spots[i];
        if (!pointFree(s.x, s.z, item)) return null;
        if (s.t === 'use' && rectsOverlap({ x: s.x, z: s.z, hx: PLAYER_R, hz: PLAYER_R }, rect)) return null;   // stand in front, not in it
      }
      L.items.push(item);
      if (m.seat && L.seats) m.seat.forEach(function (sp) { var sp2 = fine ? rotPtA(sp[0], sp[1], ang) : rotPt(sp[0], sp[1], q); L.seats.push({ t: 'seat', role: 'guest', x: x + sp2[0], z: z + sp2[1], face: q, r8: r8, placementId: (opt.data && opt.data.placementId) || null, kind: kind, seatY: m.seatY || 0.45 }); });   // furniture 2026-12-03: seats carry r8 so diagonal placements face the placed angle, not the rounded quarter turn
      for (i = 0; i < spots.length; i++) {
        s = spots[i];
        clearRect(s.x, s.z, PLAYER_R + 0.1, PLAYER_R + 0.1, s.t);
        if (s.t === 'use') { item.use = { x: s.x, z: s.z, type: opt.use, kind: kind, face: q, tag: opt.tag || null, data: opt.data || null }; L.uses.push(item.use); }
        else { var n = { x: s.x, z: s.z, role: s.role, face: q, kind: kind, tag: opt.tag || null }; item.npcs.push(n); L.npcs.push(n); }   // lane V09R21: slot carries its placement tag (pickNpcs classroom subgroups)
      }
      return item;
    }
    // straight run of one kind (along x when axis 'x', along z when 'z'); returns placed items
    function run(kind, axis, fixed, a0, a1, q, opt) {
      opt = opt || {}; q = (q || 0) & 3;
      var m = M(kind), odd = q & 1, along = axis === 'x' ? (odd ? m.fp[1] : m.fp[0]) : (odd ? m.fp[0] : m.fp[1]);
      var gap = opt.gap == null ? 0.4 : opt.gap, max = opt.max || 99, out = [], p = a0 + along / 2;
      while (p + along / 2 <= a1 + 1e-6 && out.length < max) {
        var o = opt.each ? opt.each(out.length) : opt;
        var it = axis === 'x' ? place(kind, p, fixed, q, o) : place(kind, fixed, p, q, o);
        if (it) { out.push(it); p += along + gap; } else p += 0.25;
      }
      return out;
    }
    function depth(kind) { return M(kind).fp[1] / 2; }   // extent away from the wall it backs onto (any quarter turn)
    // against a wall, facing into the room: back (q0), left (q1), right (q3)
    function atBack(kind, x, opt, off) { return place(kind, x, inner.z0 + depth(kind, 0) + (off || 0.02), 0, opt); }
    function atLeft(kind, z, opt, off) { return place(kind, inner.x0 + depth(kind, 1) + (off || 0.02), z, 1, opt); }
    function atRight(kind, z, opt, off) { return place(kind, inner.x1 - depth(kind, 3) - (off || 0.02), z, 3, opt); }
    // interior partitions (walls with doorway gaps; each doorway is kept clear 1 m each side)
    function partX(z, x0, x1, gaps) {
      var cur = x0;
      (gaps || []).slice().sort(function (a, c) { return a.x - c.x; }).forEach(function (g) {
        wall((cur + g.x - g.w / 2) / 2, z, (g.x - g.w / 2 - cur) / 2, T / 2, 'part'); cur = g.x + g.w / 2;
        if (L.ceil > L.door.h + 0.05) wall(g.x, z, g.w / 2, T / 2, 'lintel', L.door.h, L.ceil - L.door.h);
        clearRect(g.x, z, g.w / 2 + 0.2, 1.1, 'doorway');
      });
      wall((cur + x1) / 2, z, (x1 - cur) / 2, T / 2, 'part');
    }
    function partZ(x, z0, z1, gaps) {
      var cur = z0;
      (gaps || []).slice().sort(function (a, c) { return a.z - c.z; }).forEach(function (g) {
        wall(x, (cur + g.z - g.w / 2) / 2, T / 2, (g.z - g.w / 2 - cur) / 2, 'part'); cur = g.z + g.w / 2;
        if (L.ceil > L.door.h + 0.05) wall(x, g.z, T / 2, g.w / 2, 'lintel', L.door.h, L.ceil - L.door.h);
        clearRect(x, g.z, 1.1, g.w / 2 + 0.2, 'doorway');
      });
      wall(x, (cur + z1) / 2, T / 2, (z1 - cur) / 2, 'part');
    }
    function light(x, z) {
      var variant = ceilingFixtureFor(b.recipe);
      if (L.lights.length < MAX_LIGHTS - 1) L.lights.push({ x: x, z: z, y: L.ceil - 0.3, variant: variant });
      place('ceiling-light', x, z, 0);   // flush plate / pendant canopy — same item, same pool cap
      if (variant === 'pendant') L.decor.push({ type: 'ceiling-pendant', x: x, z: z, q: 0, h: L.ceil });   // emissive fixture depth, no new light
    }
    var ctx = { W: W, D: D, H: H, L: L, b: b, inner: inner, T: T, rng: rng, place: place, run: run, atBack: atBack, atLeft: atLeft, atRight: atRight,
      partX: partX, partZ: partZ, clearRect: clearRect, light: light, depth: depth, M: M,
      range: function (a, c) { return a + (c - a) * rng(); }, pick: function (arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; } };
    // BARE SHELL (2026-12-01 lane9): deed homes start unfurnished — shell, door and ceiling
    // lights only; no recipe items/uses/NPCs/seats. Player-placed furniture still rides
    // place() below (the player's own pieces show in a bare shell, reef precedent).
    L.bare = b.furnished === false;
    if (L.bare) light(0, 0); else R.build(ctx);
    // STORE DRESSING (2026-11-28 store UI/assets lane): visual-only decor derived from existing shop furniture.
    // It adds no items, uses, NPC slots, or colliders; counters/stalls keep their exact triggers and footprints.
    (function addStoreDecor() {
      var shopUse = { shop: 1, trade: 1, 'farm-market': 1 }, primary = null;
      L.items.forEach(function (it) {
        if (it.kind === 'counter' || it.kind === 'stall' || it.kind === 'bar-counter') L.decor.push({ type: 'counter-front', kind: it.kind, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        if (it.kind === 'shelf' || it.kind === 'holo-shelf') L.decor.push({ type: 'shelf-stock', kind: it.kind, x: it.x, z: it.z, q: it.q, w: (it.q & 1 ? it.rect.hz : it.rect.hx) * 2, d: (it.q & 1 ? it.rect.hx : it.rect.hz) * 2, h: it.h });   // local width/depth: rect halves swap on odd quarters
        if (!primary && it.use && shopUse[it.use.type]) primary = it;
      });
      if (!primary) return;
      // SPECIALIZED STORES (2026-11-28): one store category per building; signage names that store only.
      // Rule mirrors WorldShops.storeCategoryFor exactly (same FNV-1a hash) so sign and menu agree.
      var storeCat = (function () {
        var r = String(b.recipe || '');
        if (r === 'forge') return 'mounts';
        if (r === 'techlab' || r === 'farm-tower' || r === 'farm-market') return 'health';
        if (r === 'gallery') return 'items';
        return ['items', 'mounts', 'ships', 'health'][hash('store-cat|' + String(b.id || '')) % 4];
      })();
      L.storeCat = storeCat;
      var catLabel = { items: 'ITEMS', mounts: 'MOUNTS & RACE', ships: 'SHIPS', health: 'HEALTH' }[storeCat];
      var label = storeCat === 'mounts' ? 'MOUNT STORE' : storeCat === 'ships' ? 'SHIP STORE' : storeCat === 'health' ? 'HEALTH STORE'
        : b.recipe === 'market' ? 'MARKET' : b.recipe === 'gallery' ? 'GALLERY SHOP' : b.recipe === 'farm-tower' ? 'FARM MARKET' : b.recipe === 'sand-courtyard' ? 'TRADE' : 'STORE';
      var f = rotPt(0, 1, primary.q), lat = rotPt(1, 0, primary.q), pw = primary.rect.hx * 2, pd = primary.rect.hz * 2;
      L.decor.push({ type: 'shop-sign', label: label, x: primary.x + f[0] * (pd / 2 + 0.10), z: primary.z + f[1] * (pd / 2 + 0.10), q: primary.q, y: Math.min(L.ceil - 0.45, 2.25), w: Math.min(3.2, Math.max(1.8, pw)), h: 0.55 });
      L.decor.push({ type: 'category-sign', label: catLabel, cat: storeCat, x: primary.x + f[0] * (pd / 2 + 0.055), z: primary.z + f[1] * (pd / 2 + 0.055), q: primary.q, y: 0.58, w: Math.min(1.6, pw * 0.5), h: 0.26 });
      // HIRING KIOSK (2026-11-28 store detail lane): visual-only corner kiosk in every shop interior.
      // Hiring is CLOSED for now — no use point, no signup, no Sparks, no rates; the existing live
      // agent-hire pipeline (OBJ_HIRING_BOARD → /api/hire/rates) is deliberately NOT wired here.
      (function addHiringKiosk() {
        var cand = [[-L.W / 2 + 1.9, primary.z + 0.8], [L.W / 2 - 1.9, primary.z + 0.8], [-L.W / 2 + 1.9, L.D / 2 - 1.05], [L.W / 2 - 1.9, L.D / 2 - 1.05]];
        for (var i = 0; i < cand.length; i++) {
          var r = { x: cand[i][0], z: cand[i][1], hx: 0.45, hz: 0.32 };
          var blocked = L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
          var doorBlock = Math.abs(r.x - L.door.x) < L.door.w / 2 + 0.9 && r.z > L.D / 2 - 1.7;
          if (!blocked && !doorBlock) { L.decor.push({ type: 'hiring-kiosk', cat: storeCat, x: r.x, z: r.z, q: 0, w: 0.9, d: 0.64, h: 1.9 }); return; }
        }
      })();
    })();
    // PLACED FURNITURE (2026-11-28 walls/furniture/placement lane): player-placed pieces ride the same
    // place() contract as recipe furniture, so bounds, walls, clear rects, seats and colliders derive
    // identically. Rejected placements stay visible to the placement module (pickup can still return them).
    L.placed = []; L.placedRejected = [];
    (Array.isArray(b.placedFurniture) ? b.placedFurniture : []).forEach(function (p) {
      if (!p || !p.kind) return;
      var it = place(p.kind, +p.x, +p.z, p.q | 0, { r8: p.r8 != null ? (p.r8 & 7) : undefined, tag: p.id || null, data: { placementId: p.id || null, itemId: p.itemId || null, placed: true } });
      if (it) { it.placed = true; it.placementId = p.id || null; it.itemId = p.itemId || null; L.placed.push({ id: p.id || null, itemId: p.itemId || null, kind: p.kind, x: it.x, z: it.z, q: it.q, r8: it.r8 }); }
      else L.placedRejected.push({ id: p.id || null, itemId: p.itemId || null, kind: p.kind, x: +p.x, z: +p.z, q: p.q | 0, r8: p.r8 != null ? (p.r8 & 7) : (p.q | 0) * 2 });
    });
    // COUNCIL POSTERS (2026-12-16): placed poster-* gallery frames show the real banner art.
    // Item ids/art mirror world-furniture-placement.js CATALOG poster entries.
    (function addPosterArt() {
      var ART = { 'poster-shaddai': 'shaddai', 'poster-zerox': 'zerox', 'poster-oracle': 'oracle', 'poster-nexus': 'nexus', 'poster-turtle': 'turtle', 'poster-quill': 'quill', 'poster-pikadon': 'pikadon' };
      L.items.forEach(function (it) {
        if (it.kind === 'gallery-frame' && it.itemId && ART[it.itemId]) {
          L.decor.push({ type: 'poster-art', art: ART[it.itemId], x: it.x, z: it.z, q: it.q, y: it.mountY || 0, w: 1.35, h: 1.15 });
        }
      });
    })();
    // WALLS + FURNITURE ROUND 2 (2026-11-28): framed wall art/signage slots, door sidelight window
    // treatments, seating rugs, lamps and tabletop props. Decor is visual-only except rug/planter
    // pieces, which go through place() like any other kit piece. No uses, stock slots or kiosk change.
    (function addWallsFurnitureR2() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function decorBlock(r) {
        return L.decor.some(function (d) {
          if (d.type !== 'shop-sign' && d.type !== 'category-sign' && d.type !== 'hiring-kiosk') return false;
          return rectsOverlap(r, { x: d.x, z: d.z, hx: (d.w || 0.9) / 2, hz: (d.d || 0.35) / 2 });
        });
      }
      function freeFloor(r) {
        if (r.x - r.hx < inner.x0 || r.x + r.hx > inner.x1 || r.z - r.hz < inner.z0 || r.z + r.hz > inner.z1) return false;
        if (blocked(r)) return false;
        if (L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); })) return false;
        if (L.clear.some(function (c) { return rectsOverlap(r, c); })) return false;
        return true;
      }
      var LABELS = { 'storefront-s': 'SHOP', 'storefront-l': 'SHOP', office: 'OFFICE', 'office-mid': 'OFFICE', market: 'MARKET', techlab: 'LAB', 'civic-tower': 'CIVIC',
        home: 'HOME', arcade: 'ARCADE', gallery: 'GALLERY', broadcast: 'STUDIO', studio: 'STUDIO', 'deed-office': 'DEEDS', campus: 'ACADEMY', bank: 'BANK', forge: 'FORGE',
        'shaddai-hall': 'HALL', dungeon: 'CRYPT', 'castle-hall': 'HALL', 'sand-dome': 'HOME', 'sand-tower': 'HOME', 'sand-stepped': 'HOME', 'sand-courtyard': 'HOME', 'farm-tower': 'FARM' };
      var label = LABELS[b.recipe] || (/home|burrow|dome/.test(String(b.recipe || '')) ? 'HOME' : 'ROOM');
      if (!L.open) {
        function panelCenter(len, target) {   // align art with wall panel centres so stiles never cross the frame
          var n = Math.max(1, Math.floor(len / 2.2)), seg = len / n, best = 0, bd = 1e9;
          for (var i = 0; i < n; i++) { var c = -len / 2 + (i + 0.5) * seg; if (Math.abs(c - target) < bd) { bd = Math.abs(c - target); best = c; } }
          return best;
        }
        var artSlots = [
          { x: panelCenter(W, -W / 4), z: inner.z0 + 0.055, q: 0 }, { x: panelCenter(W, W / 4), z: inner.z0 + 0.055, q: 0 },
          { x: inner.x0 + 0.055, z: panelCenter(D, -D / 4), q: 1 }, { x: inner.x1 - 0.055, z: panelCenter(D, -D / 4), q: 3 },
          { x: inner.x0 + 0.055, z: panelCenter(D, D / 4), q: 1 }, { x: inner.x1 - 0.055, z: panelCenter(D, D / 4), q: 3 }
        ];
        var artN = 0, start = hash(b.id + '|wall-art') % artSlots.length;
        for (var ai = 0; ai < artSlots.length && artN < 2; ai++) {
          var s = artSlots[(start + ai) % artSlots.length], odd = s.q & 1;
          var r = { x: s.x, z: s.z, hx: odd ? 0.055 : 0.8, hz: odd ? 0.8 : 0.055 };
          if (tallBlock(r) || decorBlock(r)) continue;
          var av = hash(b.id + '|art-var|' + ai) % 4;   // round-3 framed-art variety: wide / tall / square / triptych
          var aw = av === 1 ? 0.95 : av === 2 ? 1.1 : 1.6, ah = av === 1 ? 1.35 : av === 2 ? 1.1 : 0.9;
          L.decor.push({ type: 'wall-art', label: label, variant: av, x: s.x, z: s.z, q: s.q, y: Math.min(L.ceil - 0.55, 1.95), w: aw, h: ah });
          artN++;
        }
        // The v3 shell has no cut window openings; treatments dress framed glass sidelights beside the door.
        [-1, 1].forEach(function (side) {
          var x = L.door.x + side * (L.door.w / 2 + 1.05), r = { x: x, z: inner.z1 - 0.055, hx: 0.55, hz: 0.055 };
          if (x - r.hx < inner.x0 + 0.25 || x + r.hx > inner.x1 - 0.25) return;
          if (tallBlock(r) || decorBlock(r)) return;
          // E12 variants: blind for work rooms, deep frame reveal for civic rooms, curtain pair elsewhere
          var wv = /techlab|office|broadcast|studio/.test(String(b.recipe || '')) ? 1
            : /civic|castle|gallery|library|bank|deed|campus/.test(String(b.recipe || '')) ? 2 : 0;
          L.decor.push({ type: 'window-treatment', variant: wv, x: x, z: inner.z1 - 0.055, q: 2, y: Math.min(L.ceil - 0.65, 1.85), w: 1.1, h: 1.5 });
        });
      }
      var seatKinds = { sofa: 1, bench: 1, stool: 1, chair: 1 };
      var tableKinds = { desk: 1, 'meeting-table': 1, workbench: 1, 'broadcast-desk': 1, 'class-desk-row': 1, 'casino-table': 1 };
      var lamps = 0, planters = 0;
      L.items.slice().forEach(function (it) {
        var f = rotPt(0, 1, it.q), lat = rotPt(1, 0, it.q);
        if (tableKinds[it.kind]) L.decor.push({ type: 'tabletop-props', kind: it.kind, variant: hash(b.id + '|props|' + it.kind + '|' + Math.round(it.x * 10) + '|' + Math.round(it.z * 10)) % 4, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        if (!seatKinds[it.kind]) return;
        if ((it.kind === 'sofa' || it.kind === 'bench') && !L.bare) {
          var rugNear = L.items.some(function (o) { return o.kind === 'rug' && Math.hypot(o.x - it.x, o.z - it.z) < 1.4; });
          if (!rugNear) place('rug', it.x + f[0] * 0.55, it.z + f[1] * 0.55, it.q);
        }
        var latHalf = (it.q & 1) ? it.rect.hz : it.rect.hx;
        var side = (hash(b.id + '|lamp|' + it.kind + '|' + Math.round(it.x * 10) + '|' + Math.round(it.z * 10)) % 2) ? 1 : -1;
        if (lamps < 3) {
          var lx = it.x + lat[0] * side * (latHalf + 0.30) + f[0] * 0.08, lz = it.z + lat[1] * side * (latHalf + 0.30) + f[1] * 0.08;
          if (freeFloor({ x: lx, z: lz, hx: 0.18, hz: 0.18 })) { L.decor.push({ type: 'lamp', kind: it.kind, x: lx, z: lz, q: it.q, h: 1.45 }); lamps++; }
        }
        if ((it.kind === 'sofa' || it.kind === 'bench') && planters < 2 && !L.bare) {
          var px = it.x + lat[0] * -side * (latHalf + 0.45) + f[0] * 0.05, pz = it.z + lat[1] * -side * (latHalf + 0.45) + f[1] * 0.05;
          if (place('planter', px, pz, 0)) planters++;
        }
      });
    })();
    // WALLS + FURNITURE ROUND 3 (2026-11-28): wall sconces, shelf books, bedding, side tables,
    // dining + kitchen sets in homes. Same contract as round 2: decor is visual-only (no uses,
    // no colliders beyond kit items), placed only where the floor/wall checks accept it.
    (function addWallsFurnitureR3() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function freeFloor(r) {
        if (r.x - r.hx < inner.x0 || r.x + r.hx > inner.x1 || r.z - r.hz < inner.z0 || r.z + r.hz > inner.z1) return false;
        if (blocked(r)) return false;
        if (L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); })) return false;
        if (L.clear.some(function (c) { return rectsOverlap(r, c); })) return false;
        if (L.decor.some(function (d) { return (d.type === 'side-table' || d.type === 'dining-set' || d.type === 'kitchen-counter') && rectsOverlap(r, { x: d.x, z: d.z, hx: (d.w || 0.6) / 2, hz: (d.d || 0.6) / 2 }); })) return false;
        return true;
      }
      if (!L.open) {
        // sconces: warm wall fixtures on back-wall panel centres the art slots did not take
        var nSeg = Math.max(1, Math.floor(W / 2.2)), seg = W / nSeg, sconces = 0;
        for (var si = 0; si < nSeg && sconces < 3; si++) {
          var sx = -W / 2 + (si + 0.5) * seg, sr = { x: sx, z: inner.z0 + 0.055, hx: 0.16, hz: 0.055 };
          if (tallBlock(sr)) continue;
          if (L.decor.some(function (d) { return d.type === 'wall-art' && d.q === 0 && Math.abs(d.x - sx) < (d.w || 1.6) / 2 + 0.35; })) continue;
          L.decor.push({ type: 'wall-sconce', x: sx, z: inner.z0 + 0.055, q: 0, y: Math.min(L.ceil - 0.7, 2.05) });
          sconces++;
        }
      }
      var sideTables = 0;
      L.items.slice().forEach(function (it) {
        var f = rotPt(0, 1, it.q), lat = rotPt(1, 0, it.q);
        if ((it.kind === 'shelf' || it.kind === 'holo-shelf') && !L.storeCat) {
          L.decor.push({ type: 'shelf-books', kind: it.kind, x: it.x, z: it.z, q: it.q, w: (it.q & 1 ? it.rect.hz : it.rect.hx) * 2, d: (it.q & 1 ? it.rect.hx : it.rect.hz) * 2, h: it.h });
        }
        if (it.kind === 'stash' || it.kind === 'wardrobe') {   // homes round 2: storage pieces read as storage (brass trim + warm slot glow), visual only
          L.decor.push({ type: 'storage-read', kind: it.kind, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        }
        if (it.kind === 'bed-pod') {
          L.decor.push({ type: 'bedding', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        }
        if (it.kind === 'hydro-station') {
          var kx = it.x + lat[0] * (it.rect.hx + 0.85), kz = it.z + lat[1] * (it.rect.hx + 0.85);
          if (freeFloor({ x: kx, z: kz, hx: 0.8, hz: 0.35 })) L.decor.push({ type: 'kitchen-counter', x: kx, z: kz, q: it.q, w: 1.6, d: 0.7, h: 0.92 });
        }
        if ((it.kind === 'sofa' || it.kind === 'bench') && sideTables < 2) {
          var latHalf = (it.q & 1) ? it.rect.hz : it.rect.hx;
          [-1, 1].forEach(function (side) {
            if (sideTables >= 2) return;
            var tx = it.x + lat[0] * side * (latHalf + 0.32), tz = it.z + lat[1] * side * (latHalf + 0.32);
            if (freeFloor({ x: tx, z: tz, hx: 0.22, hz: 0.22 })) { L.decor.push({ type: 'side-table', x: tx, z: tz, q: it.q, w: 0.44, d: 0.44, h: 0.55 }); sideTables++; }
          });
        }
      });
      // dining set: homes get a table + chairs read where a clear patch of floor exists
      var homeLike = { home: 1, 'sand-dome': 1, 'sand-tower': 1, 'sand-stepped': 1, 'sand-courtyard': 1, 'earth-burrow': 1, 'cave-home': 1, 'leaf-tree-home': 1, 'pod-home': 1, 'forge-home': 1, 'arctic-dome': 1 };
      if (homeLike[b.recipe] && !L.bare) {   // bare shell: no dining furniture read either
        var placedDining = false;
        for (var gx = inner.x0 + 1.3; gx < inner.x1 - 1.2 && !placedDining; gx += 0.5) {
          for (var gz = inner.z0 + 1.1; gz < inner.z1 - 1.0 && !placedDining; gz += 0.5) {
            if (freeFloor({ x: gx, z: gz, hx: 1.15, hz: 0.85 })) { L.decor.push({ type: 'dining-set', x: gx, z: gz, q: 0, w: 2.3, d: 1.7, h: 0.75 }); placedDining = true; }
          }
        }
      }
    })();
    // CASTLE DETAIL (2026-11-29 lane 12): throne-hall dressing — hanging banners flanking the lectern
    // on the back wall + torch sconces down the side walls. Same visual-only contract as rounds 2–3:
    // no uses, no colliders; every piece passes the tall-block / wall-art checks before it is added.
    (function addCastleHallDecor() {
      if (b.recipe !== 'castle-hall' || L.open) return;
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      [-2.3, 2.3].forEach(function (bx) {
        var r = { x: bx, z: inner.z0 + 0.055, hx: 0.45, hz: 0.055 };
        if (tallBlock(r)) return;
        if (L.decor.some(function (d) { return d.type === 'wall-art' && d.q === 0 && Math.abs(d.x - bx) < (d.w || 1.6) / 2 + 0.5; })) return;
        L.decor.push({ type: 'castle-banner', x: bx, z: inner.z0 + 0.055, q: 0, y: Math.min(L.ceil - 0.35, 2.6), w: 0.9, h: 1.9 });
      });
      var nSegZ = Math.max(1, Math.floor(D / 2.2)), segZ = D / nSegZ, sconces = 0;
      for (var si2 = 0; si2 < nSegZ && sconces < 4; si2++) {
        var sz = -D / 2 + (si2 + 0.5) * segZ;
        [1, 3].forEach(function (q) {
          if (sconces >= 4) return;
          var sx2 = q === 1 ? inner.x0 + 0.055 : inner.x1 - 0.055;
          var sr2 = { x: sx2, z: sz, hx: 0.055, hz: 0.16 };
          if (tallBlock(sr2)) return;
          if (L.decor.some(function (d) { return d.type === 'wall-art' && d.q === q && Math.abs(d.z - sz) < (d.w || 1.6) / 2 + 0.35; })) return;
          L.decor.push({ type: 'wall-sconce', x: sx2, z: sz, q: q, y: Math.min(L.ceil - 0.7, 2.05) });
          sconces++;
        });
      }
    })();
    // SIDE-WALL SCONCES (2026-11-30 buildings/insides polish): standard rooms carried sconces on the
    // back wall only; side walls read unfinished. Same visual-only contract + overlap checks as the
    // castle pass; castle-hall and dungeon keep their own torch placement.
    (function addSideWallSconces() {
      if (L.open || b.recipe === 'castle-hall' || b.recipe === 'dungeon') return;
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      var nSegZ = Math.max(1, Math.floor(D / 2.2)), segZ = D / nSegZ, sconces = 0;
      for (var si2 = 0; si2 < nSegZ && sconces < 4; si2++) {
        var sz = -D / 2 + (si2 + 0.5) * segZ;
        [1, 3].forEach(function (q) {
          if (sconces >= 4) return;
          var sx2 = q === 1 ? inner.x0 + 0.055 : inner.x1 - 0.055;
          var sr2 = { x: sx2, z: sz, hx: 0.055, hz: 0.16 };
          if (tallBlock(sr2)) return;
          if (L.decor.some(function (d) { return d.type === 'wall-art' && d.q === q && Math.abs(d.z - sz) < (d.w || 1.6) / 2 + 0.35; })) return;
          if (L.decor.some(function (d) { return d.type === 'wall-sconce' && d.q === q && Math.abs(d.z - sz) < 1.2; })) return;
          L.decor.push({ type: 'wall-sconce', x: sx2, z: sz, q: q, y: Math.min(L.ceil - 0.7, 2.05) });
          sconces++;
        });
      }
    })();
    // FINISH DECOR (lane V09R10, 2026-11-30): identity set pieces from the V09R9 finish audit — dungeon
    // cell fronts, forge furnace, bank vault door, broadcast ON AIR + mics, studio backdrop. Visual-only
    // decor (no uses, colliders, markers or light-pool changes); each placement is overlap-checked.
    (function addFinishDecorR10() {
      if (L.open) return;
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      if (b.recipe === 'dungeon') {
        // cell fronts stand just in front of each rack row so the rows read as barred cells, not server racks
        [1, 3].forEach(function (q) {
          var cx = q === 1 ? inner.x0 + 1.02 : inner.x1 - 1.02;
          var z0 = inner.z0 + 1.2, z1 = inner.z1 - 3.2, span = z1 - z0;
          if (span < 2) return;
          var n = Math.max(1, Math.floor(span / 2.2)), seg = span / n;
          for (var k = 0; k < n; k++) L.decor.push({ type: 'cell-front', x: cx, z: z0 + (k + 0.5) * seg, q: q, w: seg - 0.15, h: 2.25 });
          L.decor.push({ type: 'wall-sconce', x: q === 1 ? inner.x0 + 0.055 : inner.x1 - 0.055, z: (z0 + z1) / 2, q: q, y: Math.min(L.ceil - 0.7, 2.05) });   // torch read between cells
        });
      } else if (b.recipe === 'forge') {
        var fr = { x: inner.x1 - 0.55, z: -2.6, hx: 0.5, hz: 1.35 };
        if (!floorBlock(fr)) L.decor.push({ type: 'forge-furnace', x: inner.x1 - 0.55, z: -2.6, q: 3, h: L.ceil });
      } else if (b.recipe === 'bank') {
        var vr = { x: 5.2, z: inner.z0 + 0.055, hx: 1.0, hz: 0.05 };
        if (!tallBlock(vr)) L.decor.push({ type: 'vault-door', x: 5.2, z: inner.z0 + 0.055, q: 0 });
      } else if (b.recipe === 'broadcast') {
        var desk = L.items.filter(function (it) { return it.kind === 'broadcast-desk'; })[0];
        if (desk) L.decor.push({ type: 'onair-sign', x: desk.x, z: inner.z0 + 0.06, q: 0, y: Math.min(L.ceil - 0.6, 2.5), w: 1.5, h: 0.5, deskZ: desk.z });
      } else if (b.recipe === 'studio') {
        var sr = { x: 0, z: inner.z0 + 0.055, hx: 1.6, hz: 0.05 };
        if (!tallBlock(sr)) L.decor.push({ type: 'studio-backdrop', x: 0, z: inner.z0 + 0.055, q: 0, w: 3.0 });
      }
    })();
    // FINISH DECOR (lane V09R11, 2026-11-30): next identity set pieces from the V09R9 finish audit —
    // store category hero displays, market stall canopies, techlab rack lights + lab board, deed plot
    // map + queue rails, campus teaching boards, hall bar back-shelves, farm grow greenery + harvest
    // crates, sand-dome ceiling ribs, gallery centre plinth, home desk chair. Visual-only decor (no
    // uses, colliders, markers or light-pool changes); every placement is overlap-checked and
    // skipped, never forced, on collision. (Lane V09R13: the home chair was converted from a
    // place() item to decor — as an item it broke the recipe seat count and seat-blocked placement.)
    (function addFinishDecorR11() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      if (b.recipe === 'market') {   // open hall: canopies ride the stall items themselves
        // real-shop pass (2026-12-01): canopy carries the stall number so the renderer can
        // give each stall its own specialized shop identity (Israel: "too copy paste").
        var canopyN = 0;
        L.items.forEach(function (it) { if (it.kind === 'stall') { canopyN++; L.decor.push({ type: 'stall-canopy', n: canopyN, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); } });
      }
      if (L.open) return;
      if (L.storeCat) {   // category hero display on the primary shop counter (every specialized store)
        var prim = L.items.filter(function (it) { return it.use && (it.use.type === 'shop' || it.use.type === 'trade' || it.use.type === 'farm-market'); })[0];
        if (prim) L.decor.push({ type: 'hero-display', cat: L.storeCat, x: prim.x, z: prim.z, q: prim.q, w: prim.rect.hx * 2, d: prim.rect.hz * 2, h: prim.h });
      }
      if (b.recipe === 'techlab') {
        L.items.forEach(function (it) { if (it.kind === 'server-rack') L.decor.push({ type: 'rack-lights', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); });
        var lr = { x: 5.2, z: inner.z0 + 0.055, hx: 1.3, hz: 0.05 };
        if (!tallBlock(lr)) L.decor.push({ type: 'lab-board', x: 5.2, z: inner.z0 + 0.055, q: 0, w: 2.6 });
      } else if (b.recipe === 'deed-office') {
        var placedMap = false;
        [-5.2, 5.2, 0].forEach(function (mx) {
          if (placedMap) return;
          var mr = { x: mx, z: inner.z0 + 0.055, hx: 1.3, hz: 0.05 };
          if (!tallBlock(mr)) { L.decor.push({ type: 'plot-map', x: mx, z: inner.z0 + 0.055, q: 0, w: 2.6 }); placedMap = true; }
        });
        var ctr = L.items.filter(function (it) { return it.kind === 'counter'; })[0];
        if (ctr) {
          var qhx = Math.min(5.5, (inner.x1 - inner.x0) / 2 - 0.2), placedQ = false;   // lane V09R16: clamp rail span to the room (width 11 vanished at 10 m rooms)
          [[qhx, 1.9], [qhx, 2.6], [qhx, 1.4], [Math.min(2.2, qhx), 1.9], [Math.min(2.2, qhx), 2.6]].forEach(function (qc) {
            if (placedQ) return;
            var qr = { x: 0, z: ctr.z + qc[1], hx: qc[0], hz: 0.1 };
            if (!floorBlock(qr)) { L.decor.push({ type: 'queue-rails', x: 0, z: ctr.z + qc[1], q: 0, w: qc[0] * 2 }); placedQ = true; }
          });
        }
      } else if (b.recipe === 'campus') {
        L.items.forEach(function (it) {
          if (it.kind !== 'lectern' || !it.use || it.use.type !== 'class') return;
          var br = { x: it.x, z: inner.z0 + 0.055, hx: 1.6, hz: 0.05 };
          if (!tallBlock(br)) L.decor.push({ type: 'class-board', x: it.x, z: inner.z0 + 0.055, q: 0, w: 3.2 });
        });
      } else if (b.recipe === 'shaddai-hall') {
        var bar = L.items.filter(function (it) { return it.kind === 'bar-counter'; })[0];
        // shelves mount on the bar's own back edge: the cabinet row lines the wall behind it, so a wall mount would collide
        if (bar) L.decor.push({ type: 'bar-shelves', x: bar.x, z: bar.z, q: bar.q, w: Math.min(3.2, bar.rect.hx * 2), d: bar.rect.hz * 2, h: bar.h });
      } else if (b.recipe === 'farm-tower') {
        L.items.forEach(function (it) { if (it.kind === 'grow-rack') L.decor.push({ type: 'grow-greenery', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); });
        var placedCrates = false;
        [[-3.4, 2.2], [3.4, 2.2], [-3.4, -0.5], [3.4, -0.5]].forEach(function (cp) {
          if (placedCrates) return;
          var cr = { x: cp[0], z: cp[1], hx: 0.75, hz: 0.45 };
          if (!floorBlock(cr)) { L.decor.push({ type: 'harvest-crates', x: cp[0], z: cp[1], q: 0, w: 1.5 }); placedCrates = true; }
        });
      } else if (b.recipe === 'sand-dome') {
        L.decor.push({ type: 'dome-ribs', x: 0, z: 0, q: 0, w: W, d: D, h: L.ceil });   // ceiling decor: arched ribs + emissive seams
      } else if (b.recipe === 'gallery') {
        var placedPlinth = false;
        [[0, 0], [0, -2.2], [0, 2.2], [-2.4, 0], [2.4, 0], [-2.4, -2.2], [2.4, 2.2], [0, -3.4], [0, 3.4]].forEach(function (pp) {   // lane V09R16: wider candidate ring — the first three all floor-block at 10 m rooms
          if (placedPlinth) return;
          var pr = { x: pp[0], z: pp[1], hx: 0.55, hz: 0.55 };
          if (!floorBlock(pr)) { L.decor.push({ type: 'gallery-plinth', x: pp[0], z: pp[1], q: 0 }); placedPlinth = true; }
        });
      } else if (b.recipe === 'home') {
        // lane V09R13 seat-regression fix: the desk chair is visual-only decor like the rest of
        // R11. As a place() item it registered a third recipe seat (repo placement test expects
        // the recipe sofa's 2) and its collider seat-blocked the fixed placed-sofa spot.
        var desk = L.items.filter(function (it) { return it.kind === 'desk'; })[0];
        if (desk) {
          var df = rotPt(0, 1, desk.q), dl = rotPt(1, 0, desk.q), seated = false;
          [0.78, 0.95, 1.12].forEach(function (off) {
            [0, -0.3, 0.3].forEach(function (latOff) {
              if (seated) return;
              var cx2 = desk.x + df[0] * off + dl[0] * latOff, cz2 = desk.z + df[1] * off + dl[1] * latOff;
              if (!floorBlock({ x: cx2, z: cz2, hx: 0.3, hz: 0.3 })) { L.decor.push({ type: 'desk-chair', x: cx2, z: cz2, q: (desk.q + 2) % 4 }); seated = true; }
            });
          });
        }
      }
    })();
    // FINISH DECOR (lane V09R12, 2026-11-30): sand-tower + sand-stepped finishes (the last two
    // REMAINING v3 recipes from the V09R9 audit) plus named PARTIAL remainders — civic crest +
    // queue, bank SPARKS kiosks + queue, forge weapon racks, office directory/lift trim/desk
    // screens, market stall name boards, home identity wall + kitchenette, dungeon stone floor,
    // sand-dome entry awning. Visual-only decor (no uses, colliders, markers, economy or
    // light-pool changes); every placement is overlap-checked and skipped, never forced.
    (function addFinishDecorR12() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      function backBoard(type, wHalf, xs) {   // wall board on the back wall, first free slot wins
        var done = false;
        xs.forEach(function (mx) {
          if (done) return;
          var mr = { x: mx, z: inner.z0 + 0.055, hx: wHalf, hz: 0.05 };
          if (!tallBlock(mr)) { L.decor.push({ type: type, x: mx, z: inner.z0 + 0.055, q: 0, w: wHalf * 2 }); done = true; }
        });
        return done;
      }
      function queueBefore(kind) {
        var ctr = L.items.filter(function (it) { return it.kind === kind; })[0];
        if (!ctr) return;
        var qhx = Math.min(5.5, (inner.x1 - inner.x0) / 2 - 0.2), placedQ = false;   // lane V09R16: clamp rail span to the room (width 11 vanished at 10 m rooms)
        [[qhx, 1.9], [qhx, 2.6], [qhx, 1.4], [Math.min(2.2, qhx), 1.9], [Math.min(2.2, qhx), 2.6]].forEach(function (qc) {
          if (placedQ) return;
          var qr = { x: 0, z: ctr.z + qc[1], hx: qc[0], hz: 0.1 };
          if (!floorBlock(qr)) { L.decor.push({ type: 'queue-rails', x: 0, z: ctr.z + qc[1], q: 0, w: qc[0] * 2 }); placedQ = true; }
        });
      }
      if (b.recipe === 'market') {   // open hall: name boards ride the stall items themselves
        var stallN = 0;
        L.items.forEach(function (it) { if (it.kind === 'stall') { stallN++; L.decor.push({ type: 'stall-board', n: stallN, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); } });
      }
      if (L.open) return;
      if (b.recipe === 'sand-tower') {
        L.decor.push({ type: 'tower-ring', x: 0, z: 0, q: 0, w: W, d: D, h: L.ceil });   // ceiling seam-glow ring (V09R9 sand-tower 5)
        if (!backBoard('solar-band', 2.2, [0, -3.4, 3.4])) backBoard('solar-band', 1.3, [-1.8, 1.8, -3.2, 3.2, 0]);   // solar-wing window band (V09R9 sand-tower 2); lane V09R16 narrower fallback — wide slots tall-block at 10 m rooms
        [[inner.x0 + 0.55, inner.z0 + 0.55], [inner.x1 - 0.55, inner.z0 + 0.55], [inner.x0 + 0.55, inner.z1 - 0.55], [inner.x1 - 0.55, inner.z1 - 0.55]].forEach(function (cp) {
          var cr = { x: cp[0], z: cp[1], hx: 0.5, hz: 0.5 };                              // dead-corner fillers (V09R9 sand-tower 1)
          if (!floorBlock(cr)) L.decor.push({ type: 'corner-fill', x: cp[0], z: cp[1], q: 0 });
        });
        var comms = L.items.filter(function (it) { return it.kind === 'comms-console'; })[0];
        if (comms) L.decor.push({ type: 'operator-screens', x: comms.x, z: comms.z, q: comms.q, w: comms.rect.hx * 2, d: comms.rect.hz * 2, h: comms.h });   // operator station screens (V09R9 sand-tower 3)
      } else if (b.recipe === 'sand-stepped') {
        L.items.forEach(function (it) { if (it.kind === 'stairs') L.decor.push({ type: 'stair-rail', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: L.ceil }); });   // rail + tread edge light (V09R9 sand-stepped 1)
        var roof = L.items.filter(function (it) { return it.kind === 'terminal' && it.use && it.use.type === 'roof'; })[0];
        if (roof) L.decor.push({ type: 'terrace-sign', x: roof.x, z: roof.z, q: roof.q, w: roof.rect.hx * 2, d: roof.rect.hz * 2, h: roof.h });   // terrace doorway read + signage (V09R9 sand-stepped 2, 5)
        backBoard('step-shelves', 1.3, [-3.4, 3.4, 0]);                                     // stepped wall shelves (V09R9 sand-stepped 3)
      } else if (b.recipe === 'civic-tower') {
        backBoard('civic-crest', 0.9, [-2.6, 2.6, -5.8, 5.8]);                              // crest/directory wall (V09R9 civic 1); narrow board clears the lift + flanking holo-shelves
        queueBefore('counter');                                                             // queue rails (V09R9 civic 2)
      } else if (b.recipe === 'bank') {
        L.items.forEach(function (it) { if (it.kind === 'terminal' && it.use && it.use.type === 'bank') L.decor.push({ type: 'sparks-kiosk', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); });   // distinct SPARKS kiosks (V09R9 bank 2)
        queueBefore('counter');                                                             // queue rails (V09R9 bank 3)
      } else if (b.recipe === 'forge') {
        var placedRack = false;
        [-2.2, 0, 2.2].forEach(function (zc) {                                              // weapon/tool racks on the left wall (V09R9 forge 2)
          if (placedRack) return;
          var rr = { x: inner.x0 + 0.055, z: zc, hx: 0.05, hz: 1.1 };
          if (!tallBlock(rr)) { L.decor.push({ type: 'weapon-rack', x: inner.x0 + 0.055, z: zc, q: 1, w: 2.2 }); placedRack = true; }
        });
      } else if (b.recipe === 'office' || b.recipe === 'office-mid') {
        backBoard('office-directory', 1.3, [3.2, -3.2, 0]);                                 // reception directory board (V09R9 office 2)
        var lift = L.items.filter(function (it) { return it.kind === 'lift'; })[0];
        if (lift) L.decor.push({ type: 'lift-trim', x: lift.x, z: lift.z, q: lift.q, w: lift.rect.hx * 2, d: lift.rect.hz * 2, h: lift.h });   // lift lobby trim + indicator (V09R9 office 5)
        L.items.forEach(function (it) { if (it.kind === 'desk') L.decor.push({ type: 'desk-screen', x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h }); });   // workstation screens (V09R9 office 3)
      } else if (b.recipe === 'home' && !L.bare) {
        backBoard('home-identity', 1.1, [2.6, -2.6, 0]);                                    // personal identity wall (V09R9 home 3)
        var placedKitchen = false;
        [[inner.x1 - 1.1, inner.z0 + 2.2], [inner.x1 - 1.1, 0.8], [inner.x0 + 1.1, 0.8]].forEach(function (kp) {
          if (placedKitchen) return;
          var kr = { x: kp[0], z: kp[1], hx: 0.9, hz: 0.4 };                                // kitchenette counter read (V09R9 home 1)
          if (!floorBlock(kr)) { L.decor.push({ type: 'home-kitchen', x: kp[0], z: kp[1], q: 0, w: 1.8 }); placedKitchen = true; }
        });
      } else if (b.recipe === 'dungeon') {
        L.decor.push({ type: 'stone-floor', x: 0, z: 0, q: 0, w: W, d: D });                // stone floor treatment (V09R9 dungeon 4)
      } else if (b.recipe === 'sand-dome') {
        var ar = { x: L.door.x, z: inner.z1 - 0.055, hx: 1.6, hz: 0.05 };
        if (!tallBlock(ar)) L.decor.push({ type: 'awning-read', x: L.door.x, z: inner.z1 - 0.055, q: 2, w: 3.2 });   // entry awning shade read (V09R9 sand-dome 3)
      }
    })();
    // FINISH DECOR (lane V09R13, 2026-11-30): next PARTIAL remainders from the V09R12 tally —
    // storefront window/back-office + island/lounge, office meeting dressing, market stall stock,
    // techlab bench robotics, civic lift indicator + notices, home dining fallback, gallery frame
    // art + spots, broadcast camera + acoustics, studio creator station, deed counter/kiosk
    // dressing, campus class signs, bank teller screens + rate board, hall stage corner, dungeon
    // dimmer rig, sand-tower floor label, farm pod labels, store-category bay/case/race/chart/
    // remedy reads. Visual-only decor (no uses, colliders, markers, economy or light-pool
    // changes); every placement is overlap-checked and skipped, never forced. NPC-figure/motion
    // remainders are life work and are named in the lane receipt, not faked here.
    (function addFinishDecorR13() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      function backBoard(type, wHalf, xs) {   // wall board on the back wall, first in-bounds free slot wins
        var done = false;
        xs.forEach(function (mx) {
          if (done) return;
          if (mx - wHalf < inner.x0 + 0.1 || mx + wHalf > inner.x1 - 0.1) return;
          var mr = { x: mx, z: inner.z0 + 0.055, hx: wHalf, hz: 0.05 };
          if (!tallBlock(mr)) { L.decor.push({ type: type, x: mx, z: inner.z0 + 0.055, q: 0, w: wHalf * 2 }); done = true; }
        });
        return done;
      }
      function ride(kind, type, extra) {   // decor riding every item of a kind (canopy/board pattern)
        var n = 0;
        L.items.forEach(function (it) {
          if (it.kind !== kind) return;
          n++;
          var d = { type: type, n: n, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h };
          if (extra) for (var k in extra) d[k] = typeof extra[k] === 'function' ? extra[k](it) : extra[k];
          L.decor.push(d);
        });
        return n;
      }
      function tryFloor(type, cands, hx, hz, q) {   // first collision-free floor candidate wins
        var done = false;
        cands.forEach(function (cp) {
          if (done) return;
          var r = { x: cp[0], z: cp[1], hx: hx, hz: hz };
          if (r.x - hx < inner.x0 || r.x + hx > inner.x1 || r.z - hz < inner.z0 || r.z + hz > inner.z1) return;
          if (!floorBlock(r)) { L.decor.push({ type: type, x: cp[0], z: cp[1], q: q || 0, w: hx * 2, d: hz * 2 }); done = true; }
        });
        return done;
      }
      if (b.recipe === 'market') {   // open hall: stock reads ride the stall items themselves
        ride('stall', 'stall-stock');
      }
      if (L.open) return;
      if (b.recipe === 'storefront-s') {
        [-1, 1].forEach(function (side) {   // window display plinths flanking the door (V09R9 storefront-s window display)
          var wx = L.door.x + side * (L.door.w / 2 + 1.7), wr = { x: wx, z: inner.z1 - 0.95, hx: 0.75, hz: 0.4 };
          if (wx - wr.hx >= inner.x0 && wx + wr.hx <= inner.x1 && !floorBlock(wr)) L.decor.push({ type: 'window-display', x: wx, z: inner.z1 - 0.95, q: 2, w: 1.5, d: 0.8 });
        });
        ride('desk', 'backoffice-dressing');   // back-office desk screen + papers (V09R9 storefront-s back-office dressing)
      } else if (b.recipe === 'storefront-l') {
        tryFloor('island-display', [[0, 0], [0, -2.4], [0, 2.4], [-3, 0], [3, 0]], 1.5, 0.75, 0);   // flagship island display
        var sofaL = L.items.filter(function (it) { return it.kind === 'sofa'; })[0];
        if (sofaL) {   // lounge grouping: table before the lounge sofa
          var sf = rotPt(0, 1, sofaL.q);
          tryFloor('lounge-table', [[sofaL.x + sf[0] * 1.15, sofaL.z + sf[1] * 1.15], [sofaL.x + sf[0] * 1.5, sofaL.z + sf[1] * 1.5]], 0.55, 0.35, sofaL.q);
        }
      } else if (b.recipe === 'office' || b.recipe === 'office-mid') {
        ride('meeting-table', 'meeting-dressing');   // meeting-room table dressing (V09R9 office meeting dressing)
      } else if (b.recipe === 'techlab') {
        ride('workbench', 'bench-dressing');   // bench robotics read: parts tray + arm (V09R9 techlab bench dressing)
      } else if (b.recipe === 'civic-tower') {
        ride('lift', 'lift-indicator');   // lift floor indicator panel (V09R9 civic lift indicator)
        backBoard('notice-board', 1.1, [6.8, -6.8, 8.8, -8.8]);   // public notices board (V09R9 civic notices)
      } else if (b.recipe === 'home' && !L.bare) {
        if (!L.decor.some(function (d) { return d.type === 'dining-set'; })) {   // dining guaranteed-placement fallback: smaller set, second grid pass
          var placedDining2 = false;
          for (var gx2 = inner.x0 + 1.0; gx2 < inner.x1 - 0.9 && !placedDining2; gx2 += 0.5) {
            for (var gz2 = inner.z0 + 0.85; gz2 < inner.z1 - 0.8 && !placedDining2; gz2 += 0.5) {
              var dr2 = { x: gx2, z: gz2, hx: 0.85, hz: 0.65 };
              var dBlock = floorBlock(dr2) || L.decor.some(function (d) {
                if (d.type !== 'side-table' && d.type !== 'kitchen-counter' && d.type !== 'home-kitchen' && d.type !== 'desk-chair') return false;
                return rectsOverlap(dr2, { x: d.x, z: d.z, hx: (d.w || 0.6) / 2, hz: d.type === 'desk-chair' ? 0.3 : (d.d || 0.7) / 2 });
              });
              if (!dBlock) { L.decor.push({ type: 'dining-set', x: gx2, z: gz2, q: 0, w: 1.7, d: 1.3, h: 0.75 }); placedDining2 = true; }
            }
          }
        }
      } else if (b.recipe === 'gallery') {
        ride('gallery-frame', 'frame-art', { y: function (it) { return it.mountY || 0; }, ceil: L.ceil });   // artwork content + spot bar per frame
      } else if (b.recipe === 'broadcast') {
        var bdesk = L.items.filter(function (it) { return it.kind === 'broadcast-desk'; })[0];
        if (bdesk) {   // studio camera on tripod facing the host desk (V09R9 broadcast camera)
          var bf = rotPt(0, 1, bdesk.q), bl = rotPt(1, 0, bdesk.q), camDone = false;
          [2.4, 3.0, 1.9].forEach(function (off) {
            [0, -0.9, 0.9].forEach(function (latOff) {
              if (camDone) return;
              var cx3 = bdesk.x + bf[0] * off + bl[0] * latOff, cz3 = bdesk.z + bf[1] * off + bl[1] * latOff;
              if (!floorBlock({ x: cx3, z: cz3, hx: 0.35, hz: 0.35 })) { L.decor.push({ type: 'camera-rig', x: cx3, z: cz3, q: (bdesk.q + 2) % 4 }); camDone = true; }
            });
          });
        }
        backBoard('acoustic-panels', 1.6, [-3.4, 3.4, 0]);   // acoustic wall treatment (V09R9 broadcast acoustics)
      } else if (b.recipe === 'studio') {
        ride('workbench', 'creator-station');   // creator station gear: monitor, mic arm, ring light (V09R9 studio creator station)
        tryFloor('prop-crates', [[inner.x0 + 0.85, inner.z1 - 0.85], [inner.x1 - 0.85, inner.z1 - 0.85], [inner.x0 + 0.85, inner.z0 + 0.85], [inner.x1 - 0.85, inner.z0 + 0.85]], 0.55, 0.4, 0);   // studio gear crates
      } else if (b.recipe === 'deed-office') {
        ride('counter', 'counter-dressing');   // clerk counter dressing (V09R9 deed counter dressing)
        ride('terminal', 'kiosk-screen');      // claim kiosk lit screens (V09R9 deed kiosk screens)
      } else if (b.recipe === 'campus') {
        ride('lectern', 'class-sign');   // per-class identity signs (V09R9 campus per-class identity; student figures are life work)
      } else if (b.recipe === 'bank') {
        ride('counter', 'teller-screen');   // teller workstation screens (V09R9 bank teller screens)
        backBoard('rate-board', 1.3, [-3.4, 3.4, 0]);   // rate board read — strips only, no invented figures (V09R9 bank rate board)
      } else if (b.recipe === 'shaddai-hall') {
        tryFloor('stage-corner', [[inner.x0 + 1.7, inner.z0 + 1.4], [inner.x1 - 1.7, inner.z0 + 1.4], [5.0, inner.z0 + 2.0], [inner.x1 - 2.0, inner.z0 + 3.2], [-5.0, inner.z1 - 2.0], [inner.x0 + 1.7, inner.z1 - 1.4], [inner.x1 - 1.7, inner.z1 - 1.4]], 1.4, 1.0, 0);   // stage corner platform + mic (figure motion is life work)
      } else if (b.recipe === 'dungeon') {
        L.decor.push({ type: 'dimmer-rig', x: 0, z: 0, q: 0, w: W, d: D, h: L.ceil });   // ceiling dimmer rig over the cell rows (V09R9 dungeon dimmer rig)
      } else if (b.recipe === 'sand-tower') {
        backBoard('floor-label', 1.1, [3.4, -3.4, 0]);   // single-floor label (V09R9 sand-tower stair/lift read or single-floor label)
      } else if (b.recipe === 'farm-tower') {
        ride('grow-rack', 'pod-label');   // grow-pod signage strips (V09R9 farm pod signage; farmer figure is life work)
      }
      // store-category finish reads (specialized stores; market excluded above as open)
      if (L.storeCat === 'items') {
        ride('shelf', 'bay-label'); ride('holo-shelf', 'bay-label');   // bay labels (STORE ITEMS bay labels)
        var primI = L.items.filter(function (it) { return it.use && (it.use.type === 'shop' || it.use.type === 'trade' || it.use.type === 'farm-market'); })[0];
        if (primI) {   // glass display case before the counter (STORE ITEMS glass-case reads)
          var pf = rotPt(0, 1, primI.q), pl = rotPt(1, 0, primI.q), pd2 = (primI.q & 1) ? primI.rect.hx : primI.rect.hz;
          tryFloor('glass-case', [[primI.x + pf[0] * (pd2 + 1.7), primI.z + pf[1] * (pd2 + 1.7)], [primI.x + pf[0] * (pd2 + 1.7) + pl[0] * 2.2, primI.z + pf[1] * (pd2 + 1.7) + pl[1] * 2.2], [primI.x + pf[0] * (pd2 + 1.7) - pl[0] * 2.2, primI.z + pf[1] * (pd2 + 1.7) - pl[1] * 2.2]], 0.8, 0.4, primI.q);
        }
      } else if (L.storeCat === 'mounts') {
        backBoard('race-board', 1.4, [-3.4, 3.4, 0]);   // race board read — strips only, no invented results (MOUNT STORE race board)
        tryFloor('stall-bay', [[0, -1.2], [0, 1.6], [inner.x0 + 1.8, 0], [inner.x1 - 1.8, 0]], 1.2, 0.8, 0);   // mount stall bay rails (MOUNT STORE stall bay)
      } else if (L.storeCat === 'ships') {
        backBoard('chart-wall', 1.4, [3.4, -3.4, 0]);   // chart wall (SHIP STORE chart wall)
        ride('counter', 'dock-counter');   // dock counter dressing: rope + lantern (SHIP STORE dock counter)
      } else if (L.storeCat === 'health') {
        ride('counter', 'remedy-counter');   // remedy vial rows on the counter (HEALTH STORE remedy counter)
        var sofaH = L.items.filter(function (it) { return it.kind === 'sofa'; })[0];
        if (sofaH) {   // waiting corner read beside the sofa (HEALTH STORE waiting corner)
          var hl = rotPt(1, 0, sofaH.q), hHalf = (sofaH.q & 1) ? sofaH.rect.hz : sofaH.rect.hx;
          tryFloor('waiting-corner', [[sofaH.x + hl[0] * (hHalf + 0.85), sofaH.z + hl[1] * (hHalf + 0.85)], [sofaH.x - hl[0] * (hHalf + 0.85), sofaH.z - hl[1] * (hHalf + 0.85)]], 0.5, 0.5, sofaH.q);
        }
      }
    })();
    // FINISH DECOR (lane V09R14, 2026-11-30): PARTIAL-recipe decor remainders — office-mid
    // mezzanine (resolves office/office-mid distinctness: same builder, taller shell now reads
    // differently inside), broadcast teleprompter, campus lecture screen, forge anvil tools +
    // quench trough, hall banners, sand craft benches + terrace planters, farm irrigation read.
    // Visual-only decor (no uses, colliders, markers, economy or light-pool changes); every
    // placement is overlap-checked and skipped, never forced. NPC-figure/motion remainders stay
    // life work and are named in the lane receipt, not faked here.
    (function addFinishDecorR14() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      function backBoard(type, wHalf, xs) {
        var done = false;
        xs.forEach(function (mx) {
          if (done) return;
          if (mx - wHalf < inner.x0 + 0.1 || mx + wHalf > inner.x1 - 0.1) return;
          var mr = { x: mx, z: inner.z0 + 0.055, hx: wHalf, hz: 0.05 };
          if (!tallBlock(mr)) { L.decor.push({ type: type, x: mx, z: inner.z0 + 0.055, q: 0, w: wHalf * 2 }); done = true; }
        });
        return done;
      }
      function ride(kind, type) {
        var n = 0;
        L.items.forEach(function (it) {
          if (it.kind !== kind) return;
          n++;
          L.decor.push({ type: type, n: n, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        });
        return n;
      }
      function tryFloor(type, cands, hx, hz, q) {
        var done = false;
        cands.forEach(function (cp) {
          if (done) return;
          var r = { x: cp[0], z: cp[1], hx: hx, hz: hz };
          if (r.x - hx < inner.x0 || r.x + hx > inner.x1 || r.z - hz < inner.z0 || r.z + hz > inner.z1) return;
          if (!floorBlock(r)) { L.decor.push({ type: type, x: cp[0], z: cp[1], q: q || 0, w: hx * 2, d: hz * 2 }); done = true; }
        });
        return done;
      }
      if (L.open) return;
      if (b.recipe === 'office-mid') {
        backBoard('mid-mezzanine', 3.2, [0, -4.5, 4.5]);   // mezzanine gallery rail read — office-mid only (taller shell)
      } else if (b.recipe === 'broadcast') {
        ride('broadcast-desk', 'teleprompter');   // prompter screen + cue light at the host desk (host motion is life work)
      } else if (b.recipe === 'campus') {
        backBoard('lecture-screen', 2.2, [0, -4, 4]);   // lecture projection screen (student figures are life work)
      } else if (b.recipe === 'forge') {
        ride('anvil-station', 'anvil-tools');   // hammer + tongs read per anvil (smith motion is life work)
        tryFloor('quench-trough', [[inner.x0 + 1.1, inner.z0 + 1.1], [inner.x1 - 1.1, inner.z0 + 1.1], [inner.x0 + 1.1, inner.z1 - 1.1], [inner.x1 - 1.1, inner.z1 - 1.1], [0, inner.z0 + 1.1]], 0.6, 0.35, 0);   // quench trough
      } else if (b.recipe === 'shaddai-hall') {
        [-3.6, 3.6].forEach(function (mx) {   // wall banners flanking the back wall (figure motion is life work)
          if (mx - 0.55 < inner.x0 + 0.1 || mx + 0.55 > inner.x1 - 0.1) return;
          var br = { x: mx, z: inner.z0 + 0.055, hx: 0.55, hz: 0.05 };
          if (!tallBlock(br)) L.decor.push({ type: 'hall-banner', x: mx, z: inner.z0 + 0.055, q: 0, w: 1.1 });
        });
      } else if (b.recipe === 'sand-dome') {
        ride('workbench', 'craft-bench');   // crafter bench dressing: tools + pots (crafter figure is life work)
      } else if (b.recipe === 'sand-stepped') {
        ride('workbench', 'craft-bench');   // crafter bench dressing (crafter figure is life work)
        tryFloor('terrace-planters', [[inner.x0 + 0.85, inner.z1 - 0.85], [inner.x1 - 0.85, inner.z1 - 0.85], [inner.x0 + 0.85, inner.z0 + 0.85], [inner.x1 - 0.85, inner.z0 + 0.85]], 0.55, 0.35, 0);   // terrace planter read
      } else if (b.recipe === 'farm-tower') {
        ride('grow-rack', 'irrigation-read');   // irrigation pipe + mist nozzles per rack (farmer figure is life work)
      }
    })();
    // FINISH DECOR (lane V09R15, 2026-11-30): thin-recipe identity reads (arcade/hall cabinet
    // marquees, castle frame + throne reads, campus desk-row dressing) plus small-room identity
    // fallbacks — identity boards/screens whose primary placement is out of bounds or blocked at
    // small sizes get narrower, still overlap-checked candidates so the building keeps its read.
    // Visual-only decor (no uses, colliders, markers, economy or light-pool changes); every
    // placement is overlap-checked and skipped, never forced. Life-work remainders stay named
    // in the lane receipt, not faked here.
    (function addFinishDecorR15() {
      function tallBlock(r) {
        return L.items.some(function (it) { return !it.overlay && (it.h > 1.25 || it.mountY > 0) && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); });
      }
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      function has(type) { return L.decor.some(function (d) { return d.type === type; }); }
      function backBoard(type, wHalf, xs) {
        var done = false;
        xs.forEach(function (mx) {
          if (done) return;
          if (mx - wHalf < inner.x0 + 0.1 || mx + wHalf > inner.x1 - 0.1) return;
          var mr = { x: mx, z: inner.z0 + 0.055, hx: wHalf, hz: 0.05 };
          if (!tallBlock(mr)) { L.decor.push({ type: type, x: mx, z: inner.z0 + 0.055, q: 0, w: wHalf * 2 }); done = true; }
        });
        return done;
      }
      function ride(kind, type, opt) {
        var n = 0;
        L.items.forEach(function (it) {
          if (it.kind !== kind) return;
          n++;
          var d = { type: type, n: n, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h };
          if (opt && opt.y) d.y = opt.y(it);
          if (opt && opt.ceil != null) d.ceil = opt.ceil;
          L.decor.push(d);
        });
        return n;
      }
      function tryFloor(type, cands, hx, hz, q) {
        var done = false;
        cands.forEach(function (cp) {
          if (done) return;
          var r = { x: cp[0], z: cp[1], hx: hx, hz: hz };
          if (r.x - hx < inner.x0 || r.x + hx > inner.x1 || r.z - hz < inner.z0 || r.z + hz > inner.z1) return;
          if (!floorBlock(r)) { L.decor.push({ type: type, x: cp[0], z: cp[1], q: q || 0, w: hx * 2, d: hz * 2 }); done = true; }
        });
        return done;
      }
      if (L.open) return;
      if (b.recipe === 'arcade' || b.recipe === 'shaddai-hall') {
        ride('arcade-cabinet', 'cabinet-marquee');   // marquee glow + screen read per cabinet
      } else if (b.recipe === 'castle-hall') {
        ride('gallery-frame', 'castle-frame', { y: function (it) { return it.mountY || 0; }, ceil: L.ceil });   // heraldic panel + gilt border per frame
        ride('lectern', 'throne-read');   // throne back panel + crest behind the throne lectern
      } else if (b.recipe === 'campus') {
        ride('class-desk-row', 'desk-row-read');   // books + paper read per desk row (student figures are life work)
        if (!has('lecture-screen')) backBoard('lecture-screen', 0.7, [0, -1.6, 1.6]);   // small-room screen fallback between partitions
        if (!has('class-board')) {   // small-room board fallback: narrower board per lectern
          L.items.forEach(function (it) {
            if (it.kind !== 'lectern' || !it.use || it.use.type !== 'class') return;
            var br = { x: it.x, z: inner.z0 + 0.055, hx: 0.7, hz: 0.05 };
            if (br.x - 0.7 < inner.x0 + 0.1 || br.x + 0.7 > inner.x1 - 0.1) return;
            if (!tallBlock(br)) L.decor.push({ type: 'class-board', x: it.x, z: inner.z0 + 0.055, q: 0, w: 1.4 });
          });
        }
      } else if (b.recipe === 'broadcast') {
        if (!has('acoustic-panels')) backBoard('acoustic-panels', 1.2, [0, -2, 2]);   // small-room acoustic fallback
      } else if (b.recipe === 'civic-tower') {
        if (!has('notice-board')) backBoard('notice-board', 1.1, [3.2, -3.2, 0]);   // small-room notices fallback (primary xs out of bounds)
      } else if (b.recipe === 'bank') {
        if (!has('vault-door')) {   // small-room vault fallback (primary x out of bounds)
          [inner.x1 - 1.15, -3.2, 3.2, 0].forEach(function (mx) {
            if (has('vault-door')) return;
            var vr = { x: mx, z: inner.z0 + 0.055, hx: 1.0, hz: 0.05 };
            if (mx - 1.0 < inner.x0 + 0.1 || mx + 1.0 > inner.x1 - 0.1) return;
            if (!tallBlock(vr)) L.decor.push({ type: 'vault-door', x: mx, z: inner.z0 + 0.055, q: 0 });
          });
        }
      } else if (b.recipe === 'techlab') {
        if (!has('lab-board')) backBoard('lab-board', 1.0, [1.6, 2.2, 0.8]);   // small-room lab board fallback
      } else if (b.recipe === 'forge') {
        if (!has('quench-trough')) tryFloor('quench-trough', [[inner.x0 + 0.75, 2.6], [inner.x0 + 0.75, -2.6], [2.8, 3.4], [-2.8, 3.4]], 0.6, 0.35, 0);   // small-room trough fallback (clear of use spots + door lane)
      } else if (b.recipe === 'office-mid') {
        if (!has('mid-mezzanine')) backBoard('mid-mezzanine', 1.6, [0, -2.4, 2.4]);   // small-room mezzanine fallback keeps office-mid distinct
      }
    })();
    // FURNITURE ROUND (2026-11-30, city furniture lane): richer lived-in furniture reads —
    // market stall goods + lanterns, office chairs + filing cabinets, store display table +
    // goods rack, civic info stand + waiting table, home living/sleep/work corners (seeded
    // variety: each home skips one corner). Visual-only decor (no uses, colliders, seats,
    // markers, economy or light-pool changes); every placement is overlap-checked and
    // skipped, never forced. Warm accents are emissive reads only, coordinated with the
    // building-accents lane's fire work (no new point lights).
    (function addFurnitureRound20261130() {
      function floorBlock(r) {
        return L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); }) || L.walls.some(function (w) { return rectsOverlap(r, w); }) || L.clear.some(function (c) { return rectsOverlap(r, c); });
      }
      function decorBlock(r) {
        return L.decor.some(function (d) {
          if (d.type !== 'office-chair' && d.type !== 'filing-cabinet' && d.type !== 'display-table' && d.type !== 'goods-rack' && d.type !== 'info-stand' && d.type !== 'waiting-table' && d.type !== 'living-corner' && d.type !== 'sleep-corner' && d.type !== 'work-corner') return false;
          return rectsOverlap(r, { x: d.x, z: d.z, hx: (d.w || 0.6) / 2, hz: (d.d || 0.6) / 2 });
        });
      }
      function tryFloor(type, cands, hx, hz, q) {
        var done = false;
        cands.forEach(function (cp) {
          if (done) return;
          var r = { x: cp[0], z: cp[1], hx: hx, hz: hz };
          if (r.x - hx < inner.x0 || r.x + hx > inner.x1 || r.z - hz < inner.z0 || r.z + hz > inner.z1) return;
          if (!floorBlock(r) && !decorBlock(r)) { L.decor.push({ type: type, x: cp[0], z: cp[1], q: q || 0, w: hx * 2, d: hz * 2 }); done = true; }
        });
        return done;
      }
      if (b.recipe === 'market') {   // open hall: goods + lanterns ride the stall items themselves
        var stallN = 0;
        L.items.forEach(function (it) {
          if (it.kind !== 'stall') return;
          stallN++;
          L.decor.push({ type: 'stall-goods', n: stallN, variant: (stallN + (hash(b.id + '|stall-goods') % 3)) % 3, x: it.x, z: it.z, q: it.q, w: it.rect.hx * 2, d: it.rect.hz * 2, h: it.h });
        });
      }
      if (L.open) return;
      if (b.recipe === 'office' || b.recipe === 'office-mid') {
        // worker chairs behind desks (visual-only like the home desk chair: no seat/collider)
        L.items.forEach(function (it) {
          if (it.kind !== 'desk') return;
          var f = rotPt(0, 1, it.q), lat = rotPt(1, 0, it.q), seated = false;
          [-1.12, -1.28].forEach(function (off) {   // desk fp is 1.6 deep (hz 0.8): chair centre must clear -1.08 or the desk rect blocks it
            [0, -0.3, 0.3].forEach(function (latOff) {
              if (seated) return;
              var cx = it.x + f[0] * off + lat[0] * latOff, cz = it.z + f[1] * off + lat[1] * latOff;
              var r = { x: cx, z: cz, hx: 0.28, hz: 0.28 };
              if (r.x - 0.28 < inner.x0 || r.x + 0.28 > inner.x1 || r.z - 0.28 < inner.z0 || r.z + 0.28 > inner.z1) return;
              if (!floorBlock(r) && !decorBlock(r)) { L.decor.push({ type: 'office-chair', x: cx, z: cz, q: it.q, w: 0.56, d: 0.56 }); seated = true; }
            });
          });
        });
        tryFloor('filing-cabinet', [[inner.x1 - 0.45, -3.2], [inner.x1 - 0.45, 3.2], [inner.x0 + 0.45, -3.2], [inner.x0 + 0.45, 3.2], [inner.x1 - 0.45, 0]], 0.4, 0.9, 1);
      } else if (b.recipe === 'storefront-s' || b.recipe === 'storefront-l') {
        if (b.recipe === 'storefront-s') tryFloor('display-table', [[0, 0.8], [0, -0.6], [-2.4, 0.8], [2.4, 0.8]], 1.1, 0.5, 0);
        tryFloor('goods-rack', [[inner.x0 + 1.05, 0.4], [inner.x1 - 1.05, 0.4], [inner.x0 + 1.05, -1.8], [inner.x1 - 1.05, -1.8], [inner.x0 + 1.05, 1.6], [inner.x1 - 1.05, 1.6]], 0.35, 1.1, 1);   // clear of the wall shelf runs (rect reaches x0+0.52)
      } else if (b.recipe === 'civic-tower') {
        var ctr = L.items.filter(function (it) { return it.kind === 'counter'; })[0];
        if (ctr) tryFloor('info-stand', [[ctr.x + 2.2, ctr.z + 1.6], [ctr.x - 2.2, ctr.z + 1.6], [ctr.x + 2.2, ctr.z + 2.4], [ctr.x - 2.2, ctr.z + 2.4]], 0.4, 0.3, 0);
        tryFloor('waiting-table', [[0, 2.6], [0, 1.8], [-3.4, 2.6], [3.4, 2.6]], 0.55, 0.35, 0);
      } else if ({ home: 1, 'sand-dome': 1, 'sand-tower': 1, 'sand-stepped': 1, 'sand-courtyard': 1, 'earth-burrow': 1, 'cave-home': 1, 'leaf-tree-home': 1, 'pod-home': 1, 'forge-home': 1, 'arctic-dome': 1 }[b.recipe]) {
        var skip = hash(b.id + '|home-corners') % 3;   // seeded variety: 0 skip living, 1 skip sleep, 2 skip work
        var sofa = L.items.filter(function (it) { return it.kind === 'sofa'; })[0];
        if (skip !== 0 && sofa) {
          var sf = rotPt(0, 1, sofa.q);
          tryFloor('living-corner', [[sofa.x + sf[0] * 1.05, sofa.z + sf[1] * 1.05], [sofa.x + sf[0] * 1.35, sofa.z + sf[1] * 1.35]], 0.65, 0.45, sofa.q);
        }
        var bed = L.items.filter(function (it) { return it.kind === 'bed-pod'; })[0];
        if (skip !== 1 && bed) {
          var bl = rotPt(1, 0, bed.q), bhx = (bed.q & 1) ? bed.rect.hz : bed.rect.hx;
          tryFloor('sleep-corner', [[bed.x + bl[0] * (bhx + 0.35), bed.z + bl[1] * (bhx + 0.35)], [bed.x - bl[0] * (bhx + 0.35), bed.z - bl[1] * (bhx + 0.35)]], 0.28, 0.28, bed.q);
        }
        var desk = L.items.filter(function (it) { return it.kind === 'desk'; })[0];
        if (skip !== 2 && desk) {
          var dl = rotPt(1, 0, desk.q), dhx = (desk.q & 1) ? desk.rect.hz : desk.rect.hx;
          tryFloor('work-corner', [[desk.x + dl[0] * (dhx + 0.45), desk.z + dl[1] * (dhx + 0.45)], [desk.x - dl[0] * (dhx + 0.45), desk.z - dl[1] * (dhx + 0.45)]], 0.4, 0.3, desk.q);
        }
      }
    })();
    // MID-ROOM GROUPING (2026-11-30 detail r2, E11): homes/markets gain one lived-in centre
    // cluster (rug + table + chairs, existing kinds so seats register) instead of an empty
    // middle. Guarded: whole cluster + 0.55 m walkway must clear items/walls/clear rects and
    // floor decor; per-item place() re-checks everything; partial clusters roll back.
    (function addMidRoomGrouping() {
      var homeLike = { home: 1, 'sand-dome': 1, 'sand-tower': 1, 'sand-stepped': 1, 'sand-courtyard': 1, 'earth-burrow': 1, 'cave-home': 1, 'leaf-tree-home': 1, 'pod-home': 1, 'forge-home': 1, 'arctic-dome': 1, market: 1 };
      if (!homeLike[b.recipe] || L.bare || L.items.length + 6 > 64) return;   // MAX_PER_HOME headroom; bare shell stays bare
      function clusterBlock(r) {
        if (r.x - r.hx < inner.x0 || r.x + r.hx > inner.x1 || r.z - r.hz < inner.z0 || r.z + r.hz > inner.z1) return true;
        if (L.items.some(function (it) { return !it.overlay && rectsOverlap(r, it.rect); })) return true;
        if (L.walls.some(function (w) { return rectsOverlap(r, w); })) return true;
        if (L.clear.some(function (c) { return rectsOverlap(r, c); })) return true;
        if (L.decor.some(function (d) { return d.w && d.d && d.type !== 'window-treatment' && rectsOverlap(r, { x: d.x, z: d.z, hx: d.w / 2, hz: d.d / 2 }); })) return true;
        return false;
      }
      var cands = [];
      for (var gx = inner.x0 + 2.3; gx < inner.x1 - 2.2; gx += 0.5) for (var gz = inner.z0 + 2.2; gz < inner.z1 - 2.1; gz += 0.5) cands.push([gx, gz]);
      cands.sort(function (a, c) { return Math.hypot(a[0], a[1] + 0.6) - Math.hypot(c[0], c[1] + 0.6); });   // mid-room first
      for (var ci = 0; ci < cands.length; ci++) {
        var cx = cands[ci][0], cz = cands[ci][1];
        if (clusterBlock({ x: cx, z: cz, hx: 2.25, hz: 2.15 })) continue;   // cluster + walkway
        if (L.items.some(function (it) { return it.kind === 'rug' && Math.hypot(it.x - cx, it.z - cz) < 2.2; })) continue;
        var itemN = L.items.length, seatN = L.seats.length;
        place('rug', cx, cz, 0);
        var table = place('desk', cx, cz, 0, {});
        var chairs = 0;
        if (table) {
          [[-0.55, -1.18, 0], [0.55, -1.18, 0], [-0.55, 1.18, 2], [0.55, 1.18, 2]].forEach(function (cp) {
            if (place('chair', cx + cp[0], cz + cp[1], cp[2], {})) chairs++;
          });
        }
        if (table && chairs >= 2) { L.decor.push({ type: 'tabletop-props', kind: 'desk', variant: hash(b.id + '|midroom') % 4, x: cx, z: cz, q: 0, w: 1.6, d: 1.6, h: 0.75 }); return; }
        L.items.length = itemN; L.seats.length = seatN;   // roll back a partial cluster, keep scanning
      }
    })();
    // SKIRTING + COVE FINISH (2026-12-05, Izzo "fix the interior more"): universal wall-base
    // skirting + ceiling cove glow ring so every enclosed room reads finished at eye level.
    // Visual-only decor (no uses, colliders, seats, markers or light-pool changes). Skirting
    // runs derive from L.walls itself — shell/front/part segments already split around the
    // door gap and partition doorways, so no run can cross a doorway. Glass partitions
    // (office/office-mid/broadcast, render glassParts) stay clear, matching the panelling
    // precedent. Runs last so no placement pass ever sees this decor.
    (function addSkirtingCove20261205() {
      if (L.open) return;
      var glassParts = /^(office|office-mid|broadcast)$/.test(String(b.recipe || ''));
      var SK_H = 0.14, SK_OFF = 0.015;   // skirting height; centre sits 15 mm proud of the wall face (30 mm deep board)
      L.walls.forEach(function (w) {
        if (w.kind === 'lintel') return;   // transom above a doorway carries no skirting
        if (w.kind === 'part' && glassParts) return;
        var horiz = w.hx > w.hz, half = (horiz ? w.hx : w.hz) - 0.03;   // 30 mm mitre inset per end: corner runs never overlap
        if (half * 2 < 0.3) return;
        var faces = w.kind === 'part' ? [-1, 1] : [horiz ? (w.z < 0 ? 1 : -1) : (w.x < 0 ? 1 : -1)];   // shell: interior face only
        faces.forEach(function (sgn) {
          var q = horiz ? (sgn > 0 ? 0 : 2) : (sgn > 0 ? 1 : 3);
          var px = horiz ? w.x : w.x + sgn * (w.hx + SK_OFF), pz = horiz ? w.z + sgn * (w.hz + SK_OFF) : w.z;
          var c = horiz ? w.x : w.z, perp = horiz ? pz : px, segs = [[c - half, c + half]];
          L.walls.forEach(function (o) {   // a perpendicular wall meeting this face ends the run (partition junctions, shell corners)
            if (o === w || o.kind === 'lintel') return;
            var oPerp0 = horiz ? o.z - o.hz : o.x - o.hx, oPerp1 = horiz ? o.z + o.hz : o.x + o.hx;
            if (perp + 0.015 <= oPerp0 || perp - 0.015 >= oPerp1) return;
            var oc = horiz ? o.x : o.z, oh = (horiz ? o.hx : o.hz) + 0.01, next = [];
            segs.forEach(function (s) {
              if (oc + oh <= s[0] || oc - oh >= s[1]) { next.push(s); return; }
              if (oc - oh > s[0]) next.push([s[0], oc - oh]);
              if (oc + oh < s[1]) next.push([oc + oh, s[1]]);
            });
            segs = next;
          });
          segs.forEach(function (s) {
            if (s[1] - s[0] < 0.3) return;
            L.decor.push({ type: 'wall-skirting', x: horiz ? (s[0] + s[1]) / 2 : px, z: horiz ? pz : (s[0] + s[1]) / 2, q: q, w: s[1] - s[0], h: SK_H });
          });
        });
      });
      if (W - 2 * T > 1 && D - 2 * T > 1) L.decor.push({ type: 'ceiling-cove', x: 0, z: 0, q: 0, w: W - 2 * T, d: D - 2 * T, h: L.ceil });   // glow ring at the ceiling edge
    })();
    if (!L.lights.length) light(0, 0);
    // colliders (room-local rects + height): shell/partition walls, furniture, and the solid leftovers of a host block
    L.walls.forEach(function (w) { if (w.kind !== 'lintel') L.colliders.push({ x: w.x, z: w.z, hx: w.hx, hz: w.hz, h: L.ceil, kind: 'wall:' + w.kind }); });   // lintels hang above head height: no collider, the doorway stays walkable
    L.items.forEach(function (it) { if (it.col) L.colliders.push({ x: it.col.x, z: it.col.z, hx: it.col.hx, hz: it.col.hz, h: it.col.h, kind: 'furn:' + it.kind }); });
    L.steps = [];
    L.items.forEach(function (it) { if (it.kind === 'stairs') stairSteps(it, L).forEach(function (st) { L.steps.push(st); L.colliders.push({ x: st.x, z: st.z, hx: st.hx, hz: st.hz, h: st.h, kind: 'step' }); }); });
    L.solids.forEach(function (s) { L.colliders.push({ x: s.x, z: s.z, hx: s.hx, hz: s.hz, h: s.h || H, kind: 'solid' }); });
    delete L.clear;
    return L;
  }

  /* WALKABLE STAIRS: a 'stairs' item becomes a run of boxes rising along its long axis (ascent = the item's +local z, rotated by q).
   * Risers are 0.2 m (the controller steps up to 0.45 m), the top tread stays under the ceiling so the head clears it. Returns room-local boxes {x,z,hx,hz,h}. */
  var STAIR = { riser: 0.2, tread: 0.42, headroom: 1.9 };
  function stairSteps(it, L) {
    var m = it.rect, odd = it.q & 1, len = odd ? 2 * m.hx : 2 * m.hz, wid = odd ? 2 * m.hz : 2 * m.hx, dir = rotPt(0, 1, it.q);
    var n = Math.max(2, Math.min(Math.floor(len / STAIR.tread), Math.floor((L.ceil - STAIR.headroom) / STAIR.riser))), tread = len / n, out = [];
    for (var i = 0; i < n; i++) {
      var t = (i + 0.5) * tread - len / 2;
      out.push({ x: it.x + dir[0] * t, z: it.z + dir[1] * t, hx: odd ? tread / 2 : wid / 2, hz: odd ? wid / 2 : tread / 2, h: (i + 1) * STAIR.riser });
    }
    return out;
  }
  // ════════════════════════════ RECIPES ════════════════════════════
  // build(ctx) places everything with ctx.place / run / atBack / atLeft / atRight / partX / partZ / light.
  // `use` = the E-prompt type (see USE_MARKERS), `npc` = role(s) for the piece's npcSlots.
  function lights3(c, zs) { var W = c.W; c.light(-W / 4, zs[0]); c.light(W / 4, zs[1] != null ? zs[1] : zs[0]); if (zs[2] != null) c.light(0, zs[2]); }
  function firstOf(c, kind, xs, z, q, opt) { for (var i = 0; i < xs.length; i++) { var it = c.place(kind, xs[i], z, q, opt); if (it) return it; } return null; }
  function seatFallback(c, spots) {   // finalization: small shells keep real sittable seating even when the room's sofa run no longer fits
    for (var i = 0; i < spots.length && (c.L.seats || []).length < 2; i++) c.place(spots[i][0], spots[i][1], spots[i][2], spots[i][3] || 0, {});
  }
  function storefront(c, big) {
    var i = c.inner, W = c.W, officeD = big ? 4.2 : 3.4 + c.rng() * 0.4, pz = i.z0 + officeD;
    var gx = c.range(-W / 4, W / 4);
    c.partX(pz, i.x0, i.x1, [{ x: gx, w: 1.8 }]);                                             // back office wall + doorway
    c.run('desk', 'x', i.z0 + c.depth('desk', 0) + 0.32, i.x0 + 0.2, i.x1 - 3.2, 0, { gap: 1.2, max: big ? 2 : 1, npc: 'clerk' });   // +0.32 off the wall: at +0.02 the clerk slot clipped the wall with the kit desk (1.51 deep) so no clerk desk placed, and the chair corridor was too narrow to reach (furniture lane 2026-11-28)
    c.atBack('stash', i.x1 - 0.7, { use: 'stash' });
    c.atBack('terminal', i.x1 - 2.1, { use: 'terminal' });
    var cz = pz + WALL_T / 2 + 1.3 + 0.4;                                                     // shopkeeper stands between counter and wall
    firstOf(c, 'counter', [c.range(-2, 2), 0, -W / 4, W / 4, -W / 3, W / 3], cz, 0, { use: 'shop', npc: 'shopkeeper' });
    c.run('shelf', 'z', i.x0 + c.depth('shelf', 1) + 0.02, pz + 0.5, i.z1 - 2.0, 1, { gap: 0.3 });
    c.run('shelf', 'z', i.x1 - c.depth('shelf', 3) - 0.02, pz + 0.5, i.z1 - 2.0, 3, { gap: 0.3 });
    c.run('holo-shelf', 'x', cz + 3.1, -W / 2 + 3.0, W / 2 - 3.0, 0, { gap: 1.8, max: big ? 4 : 2 });
    if (big) { c.place('rug', 0, cz + 1.9, 0); c.run('sofa', 'x', i.z1 - c.depth('sofa', 2) - 0.02, i.x0 + 1.4, i.x1 - 1.4, 2, { gap: 4, max: 2 }); } else { c.run('sofa', 'x', i.z1 - c.depth('sofa', 2) - 0.02, i.x0 + 1.4, i.x1 - 1.4, 2, { gap: 4, max: 1 }); } // small shop gets one waiting sofa too (furniture polish 2026-11-28)
    seatFallback(c, [['bench', i.x0 + 1.3, 2.0, 1], ['bench', i.x1 - 1.3, 2.0, 3], ['stool', -2.2, cz + 1.6, 0], ['stool', 2.2, cz + 1.6, 0]]);
    c.place('planter', i.x0 + 0.45, i.z1 - 0.45, 0); c.place('planter', i.x1 - 0.45, i.z1 - 0.45, 0);
    lights3(c, [cz + 1.5, cz + 1.5, (i.z0 + pz) / 2]);
  }
  function office(c) {
    var i = c.inner, W = c.W, D = c.D, mx = i.x0 + Math.min(7.5, Math.max(5.2, W * 0.42)), mz = i.z0 + Math.min(6.5, Math.max(4.8, D * 0.48)), dx = c.L.door.x;
    c.partZ(mx, i.z0, mz, []); c.partX(mz, i.x0, mx, [{ x: mx - 2.2, w: 1.8 }]);                // glass meeting room (back-left)
    c.place('meeting-table', (i.x0 + mx) / 2, i.z0 + 3.0, 0, { use: 'meet', npc: ['staff', 'staff'] });
    var rz = Math.max(mz + 1.2, D / 2 - 5.6);                                                  // reception faces the door; small shells keep it clear of the meeting-room doorway
    firstOf(c, 'counter', [dx, dx - 3.5, dx + 3.5], rz, 0, { use: 'hire', npc: 'receptionist' });
    c.run('desk', 'x', i.z0 + c.depth('desk', 0) + 0.32, mx + 0.6, i.x1 - 0.2, 0, { gap: 1.0, use: 'hire', npc: 'worker' });   // +0.32/gap 1.0: back-row workers were sealed behind the desk colliders and the kit desk (1.51 deep) clipped its worker slot into the wall (furniture lane 2026-11-28)
    c.run('desk', 'x', i.z0 + 4.4, mx + 0.6, i.x1 - 1.8, 0, { gap: 1.0, use: 'hire', npc: 'worker' });
    c.atRight('lift', i.z1 - 3.6, { use: 'lift' });
    c.run('sofa', 'z', i.x0 + c.depth('sofa', 1) + 0.02, mz + 1.5, i.z1 - 1.0, 1, { gap: 1.0, max: 2 });
    seatFallback(c, [['bench', i.x0 + 1.0, mz + 1.6, 1], ['bench', i.x0 + 1.0, i.z1 - 1.6, 1], ['stool', -2.0, rz + 1.5, 0], ['stool', 2.0, rz + 1.5, 0]]);
    c.run('planter', 'x', i.z1 - 0.45, i.x0 + 0.1, i.x1 - 0.1, 0, { gap: 5, max: 4 });
    c.atRight('shelf', -1.0);   // furniture completeness: office storage (furniture-all-buildings 2026-11-28)
    lights3(c, [0, 0, i.z0 + 3]);
  }
  function market(c) {
    // declutter pass (2026-12-01): wider stall gaps + wider island service lane so rows read
    // as separate stalls with clear sightlines, not one packed wall (Israel: "very cluttery").
    var i = c.inner, opt = { gap: 1.7, use: 'shop', npc: 'vendor' };
    c.run('stall', 'x', i.z0 + 0.82, i.x0 + 0.4, i.x1 - 0.4, 0, opt);                         // back row faces the hall
    c.run('stall', 'x', -2.7, i.x0 + 1.6, i.x1 - 1.6, 2, opt);                                 // island, back-to-back with a service lane between backs
    c.run('stall', 'x', 0.7, i.x0 + 1.6, i.x1 - 1.6, 0, opt);
    c.run('stall', 'x', i.z1 - 4.4, i.x0 + 0.4, i.x1 - 0.4, 2, opt);                          // front row faces the island
    c.place('planter', i.x0 + 0.45, i.z1 - 0.45, 0); c.place('planter', i.x1 - 0.45, i.z1 - 0.45, 0);   // dressing: entry planters (furniture-props lane 2026-11-28)
    c.place('sofa', i.x0 + 2.6, i.z1 - 0.55, 2); c.place('sofa', i.x1 - 2.6, i.z1 - 0.55, 2);   // furniture completeness: market rest seating clear of the door lane
    // shoppers in the aisles (2026-12-01): spaced with breathing room, overlap-checked, door lane kept clear
    [[-5.5, 2.4, 2], [0, 2.4, 2], [5.5, 2.4, 2], [-3.5, -4.2, 0], [3.5, -4.2, 0]].forEach(function (sp) {
      var sx = Math.max(i.x0 + 1.2, Math.min(i.x1 - 1.2, sp[0])), sz = sp[1];
      var blocked = c.L.items.some(function (it) { return !it.overlay && Math.abs(sx - it.rect.x) < it.rect.hx + 0.45 && Math.abs(sz - it.rect.z) < it.rect.hz + 0.45; });
      if (!blocked && sz > i.z0 + 1 && sz < i.z1 - 1.2) c.L.npcs.push({ x: sx, z: sz, role: 'shopper', face: sp[2], kind: 'stall', tag: null });
    });
    lights3(c, [-5, -5, 3]);
  }
  function techlab(c) {
    var i = c.inner, W = c.W;
    c.run('server-rack', 'x', i.z0 + c.depth('server-rack', 0) + 0.02, i.x0 + 0.2, 0, 0, { gap: 0.15, max: 7 });
    c.atBack('terminal', i.x1 - 1.0, { use: 'terminal' });
    c.run('workbench', 'x', -1.6, -W / 2 + 1.5, W / 2 - 1.5, 0, { gap: 1.4, use: 'seat', npc: 'engineer', max: 4 });
    c.run('workbench', 'x', 1.9, -W / 2 + 2.5, W / 2 - 2.5, 0, { gap: 1.6, use: 'seat', npc: 'engineer', max: 3 });
    c.run('holo-shelf', 'z', i.x0 + c.depth('holo-shelf', 1) + 0.02, -1, i.z1 - 2, 1, { gap: 0.6, max: 3 });
    c.atRight('terminal', 0.5, { use: 'terminal' });
    c.place('sofa', Math.min(6.5, i.x1 - 1.25), i.z1 - 0.55, 2);   // furniture completeness: lab rest seating (kept inside small realm labs)
    seatFallback(c, [['bench', i.x0 + 1.2, i.z1 - 0.8, 2], ['stool', -1.6, i.z1 - 1.2, 0], ['stool', 1.6, i.z1 - 1.2, 0]]);
    lights3(c, [0, 0, i.z0 + 2]);
  }
  function civic(c) {
    var i = c.inner;
    c.atBack('lift', 0, { use: 'lift' });
    c.place('rug', 0, 0.5, 0);
    firstOf(c, 'counter', [-3.5, 3.5, 0], -1.2, 0, { use: 'info', npc: 'receptionist' });
    c.atLeft('sofa', 0.8); c.atRight('sofa', 0.8);
    c.place('bench', -2.2, 2.6, 0); c.place('bench', 2.2, 2.6, 0);   // lane V09R10: waiting benches fill the empty lobby centre
    c.place('planter', i.x0 + 0.45, i.z0 + 0.45, 0); c.place('planter', i.x1 - 0.45, i.z0 + 0.45, 0);
    c.atBack('holo-shelf', -4.5); c.atBack('holo-shelf', 4.5);   // dressing: lobby info shelves flanking the lift (furniture-props lane 2026-11-28)
    lights3(c, [0, 0, i.z0 + 2]);
  }
  function home(c) {
    var i = c.inner;
    firstOf(c, 'bed-pod', [i.x0 + 1.2, i.x0 + 1.6], i.z0 + c.depth('bed-pod', 0) + 0.02, 0, { use: 'rest' });
    c.atBack('stash', i.x1 - 0.6, { use: 'stash' });
    c.atLeft('wardrobe', i.z0 + 2.6, { use: 'wardrobe' }) || c.atLeft('wardrobe', 0.4, { use: 'wardrobe' });
    c.atRight('mail-terminal', 0, { use: 'mail' }) || c.atRight('mail-terminal', -1, { use: 'mail' });
    c.place('rug', 0, -0.3, 0);
    firstOf(c, 'sofa', [-2.6, 2.6, 0], 0.6, 0, {}) || firstOf(c, 'sofa', [0, -2.6, 2.6], -1.6, 0, {});   // 10 m HUB homes: the z 0.6 row always clipped the door-clear rect, so no sofa ever placed (furniture-props lane 2026-11-28)
    firstOf(c, 'desk', [-3.4, -2.9, 3.4], 2.6, 2, {});   // furniture completeness: home work surface clear of the door lane
    seatFallback(c, [['bench', 0, -1.6, 0], ['bench', -2.6, -1.6, 0], ['bench', 2.6, -1.6, 0], ['stool', 0, -0.7, 0], ['stool', -1.3, -0.7, 0], ['stool', 1.3, -0.7, 0]]);
    c.place('planter', i.x1 - 0.45, i.z1 - 0.45, 0);
    lights3(c, [-0.5, -0.5, 2.2]);   // homes round 2: three pooled lights (sleep/storage back row + entry) instead of one flat centre light
  }
  function placeGames(c, games) {
    var i = c.inner, n = 0, cab = 'arcade-cabinet', d = c.depth(cab, 0);
    function go(axis, fixed, a0, a1, q) {
      if (n >= games.length) return;
      // run() asks each() before every try and only counts placed ones, so games stay in order
      c.run(cab, axis, fixed, a0, a1, q, { gap: 0.35, max: games.length - n, each: function (k) { var g = games[n + k]; return g ? { use: 'arcade', tag: g.id, data: g } : {}; } }).forEach(function () { n++; });
    }
    go('x', i.z0 + d + 0.02, i.x0 + 0.2, i.x1 - 0.2, 0);
    go('z', i.x0 + d + 0.02, i.z0 + 1.6, i.z1 - 0.3, 1);
    go('z', i.x1 - d - 0.02, i.z0 + 1.6, i.z1 - 0.3, 3);
    return n;
  }
  function arcade(c) {
    c.place('casino-table', 0, -0.2, 0, { use: 'casino', npc: 'dealer', tag: 'blackjack' }) || firstOf(c, 'casino-table', [-2, 2], 0.4, 0, { use: 'casino', npc: 'dealer', tag: 'blackjack' });
    c.L.gamesPlaced = placeGames(c, ARCADE_GAMES);
    c.place('sofa', c.inner.x0 + 1.3, c.inner.z1 - 0.5, 2); c.place('sofa', c.inner.x1 - 1.3, c.inner.z1 - 0.5, 2);   // seating: arcade lounge corners (furniture lane 2026-11-28)
    c.atRight('shelf', 2.0);   // furniture completeness: arcade storage
    lights3(c, [-1, -1, -3.5]);
  }
  function gallery(c) {
    var i = c.inner, n = 0, fr = 'gallery-frame';
    function each(k) { return { use: 'gallery', tag: 'SLOT_GALLERY_0' + (n + k + 1) }; }
    function go(axis, fixed, a0, a1, q) { if (n < 8) c.run(fr, axis, fixed, a0, a1, q, { gap: 1.3, max: 8 - n, each: each }).forEach(function () { n++; }); }
    go('x', i.z0 + c.depth(fr, 0) + 0.02, i.x0 + 1.0, i.x1 - 1.0, 0);
    go('z', i.x0 + c.depth(fr, 1) + 0.02, i.z0 + 1.2, i.z1 - 1.2, 1);
    go('z', i.x1 - c.depth(fr, 3) - 0.02, i.z0 + 1.2, i.z1 - 1.2, 3);
    c.L.framesPlaced = n;
    firstOf(c, 'counter', [c.W / 2 - 4.5, -c.W / 2 + 4.5], 1.2, 0, { use: 'shop', npc: 'curator', tag: 'BLD_GALLERY_SHOP' });
    c.run('sofa', 'x', -1.5, -5, 5, 0, { gap: 3, max: 2 });
    c.atRight('shelf', 4.5);   // furniture completeness: gallery storage
    lights3(c, [-1, -1, -3]);
  }
  function broadcast(c) {
    var i = c.inner, px = 1.6, pz = i.z0 + 5.0;
    c.partZ(px, i.z0, pz, []); c.partX(pz, px, i.x1, [{ x: (px + i.x1) / 2, w: 1.8 }]);        // control room (back-right)
    c.run('server-rack', 'x', i.z0 + c.depth('server-rack', 0) + 0.02, px + 0.3, i.x1 - 0.2, 0, { gap: 0.2, max: 3 });
    c.atRight('terminal', i.z0 + 3.2, { use: 'terminal' });
    firstOf(c, 'broadcast-desk', [-3.2, -4, -2.5], i.z0 + 2.2, 0, { use: 'radio', npc: 'host' });
    firstOf(c, 'sofa', [-3.2, -4, -2], 1.8, 2, {});
    c.place('rug', -3.2, 0.4, 0);
    lights3(c, [-1, -1, i.z0 + 2.5]);
  }
  function studio(c) {
    var i = c.inner;
    c.atBack('workbench', 0, { use: 'studio' });
    c.atLeft('terminal', -0.5, { use: 'terminal' });
    c.atRight('sofa', -0.2);
    c.place('rug', 0, 0.3, 0);
    c.atBack('shelf', -3.2); c.place('planter', i.x0 + 0.45, i.z1 - 0.45, 0); c.place('planter', i.x1 - 0.45, i.z1 - 0.45, 0);   // dressing: shelf + corner planters (furniture-props lane 2026-11-28)
    c.light(0, 0);
  }
  function deed(c) {
    var i = c.inner, cz = i.z0 + 1.3 + 0.4 + 0.02;
    c.run('counter', 'x', cz, -10.5, 10.5, 0, { gap: 2.0, max: 3, use: 'deed', npc: 'clerk' });
    c.place('rug', 0, 1.5, 0);
    c.run('sofa', 'x', 2.0, i.x0 + 2, -4, 0, { gap: 0.8, max: 2 }); c.run('sofa', 'x', 2.0, 4, i.x1 - 2, 0, { gap: 0.8, max: 2 });
    c.run('terminal', 'z', i.x0 + c.depth('terminal', 1) + 0.02, -2, i.z1 - 2, 1, { gap: 2.0, max: 3, use: 'deed' });
    c.run('planter', 'z', i.x1 - 0.45, -3, i.z1 - 0.5, 0, { gap: 3, max: 3 });
    c.atBack('shelf', 8.5);   // furniture completeness: deed-office records storage
    lights3(c, [-1, -1, -5]);
  }
  function campusCellFree(c, x, z) {   // lane V09R22: reachability tests the 0.15 m cell centre, so a slot that merely clears a solid by its point can still sit in a blocked cell
    var gx = -c.W / 2 - 1.5, gz = -c.D / 2 - 1.5, S = 0.15;
    var px = gx + (Math.floor((x - gx) / S) + 0.5) * S, pz = gz + (Math.floor((z - gz) / S) + 0.5) * S;
    var rects = c.L.walls.concat(c.L.solids || []);
    c.L.items.forEach(function (it) { if (it.col) rects.push(it.col); });
    for (var ri = 0; ri < rects.length; ri++) { var r = rects[ri]; if (Math.abs(px - r.x) < r.hx + PLAYER_R && Math.abs(pz - r.z) < r.hz + PLAYER_R) return false; }
    return true;
  }
  function campusTeacherPocketOpen(c, lx, lz, m) {   // lane V09R22: a grid-free teacher cell can still sit in a pocket bridged shut by lectern + solid + wall
    var np = m.npc && m.npc[0] ? rotPt(m.npc[0][0], m.npc[0][1], 0) : [0, -0.8];
    var gx = -c.W / 2 - 1.5, gz = -c.D / 2 - 1.5, S = 0.15;
    var px = gx + (Math.floor((lx + np[0] - gx) / S) + 0.5) * S, pz = gz + (Math.floor((lz + np[1] - gz) / S) + 0.5) * S;
    var rects = c.L.walls.concat(c.L.solids || []);
    c.L.items.forEach(function (it) { if (it.col) rects.push(it.col); });
    if (m.col) rects.push({ x: lx, z: lz + (m.col.oz || 0), hx: m.col.hx, hz: m.col.hz });
    var left = c.inner.x0, right = c.inner.x1;
    rects.forEach(function (r) {
      var x0 = r.x - r.hx - PLAYER_R, x1 = r.x + r.hx + PLAYER_R, z0 = r.z - r.hz - PLAYER_R, z1 = r.z + r.hz + PLAYER_R;
      if (pz > z0 && pz < z1) { if (x1 <= px) left = Math.max(left, x1); if (x0 >= px) right = Math.min(right, x0); }
    });
    for (var x = gx + (Math.floor((left - gx) / S) + 0.5) * S; x < right; x += S) {
      if (x <= left) continue;
      var blocked = rects.some(function (r) { return x > r.x - r.hx - PLAYER_R && x < r.x + r.hx + PLAYER_R && r.z - r.hz - PLAYER_R < lz + 1.0 && r.z + r.hz + PLAYER_R > pz; });
      if (!blocked) return true;
    }
    return false;
  }
  function campusLectern(c, cx, tag, left, right) {   // lane V09R22: finer back-wall fallback than R21's ±4.8 m list; wide solids left teacherless halls with usable back-wall space beyond the list
    var i = c.inner, m = c.M('lectern'), npOffZ = m.npc && m.npc[0] ? m.npc[0][1] : -0.8;
    var lz = Math.max(i.z0 + c.depth('lectern', 0) + 1.0, i.z0 + 0.5 - npOffZ);   // lane V09R25: a shallow kit lectern (depth 0.2) put the teacher spot at z0+0.4, whose grid cell sits inside the back wall's inflated zone — every tryX failed and the hall lost all teachers with no solids present; keep the teacher spot at the default z0+0.5 clearance (default/real-kit depth 0.3 is unchanged)
    function tryX(lx) {
      if (lx < left || lx > right) return false;
      var up = m.use ? rotPt(m.use[0], m.use[1], 0) : null, np = m.npc && m.npc[0] ? rotPt(m.npc[0][0], m.npc[0][1], 0) : null;
      if (up && !campusCellFree(c, lx + up[0], lz + up[1])) return false;
      if (np && !campusCellFree(c, lx + np[0], lz + np[1])) return false;
      if (np && !campusTeacherPocketOpen(c, lx, lz, m)) return false;
      return !!c.atBack('lectern', lx, { use: 'class', npc: 'teacher', tag: tag }, lz - i.z0 - c.depth('lectern', 0));
    }
    if (tryX(cx)) return true;
    for (var n = 1; ; n++) { var off = n * 0.4; if (cx - off < left && cx + off > right) break; if (tryX(cx - off) || tryX(cx + off)) return true; }
    if (tryX(left) || tryX(right)) return true;   // lane V09R24: the 0.4 m stepping missed grid-safe lectern pockets at the classroom edge (24x24 back-wall hx2.25: pocket at the left bound, unreachable by centre stepping, teacher dropped with a usable pocket standing) — try the bounds, then refine at 0.05 m (17x14 hx6.75: the surviving pocket sits at x7.15, between 0.1 m steps)
    for (var m2 = 1; ; m2++) { var off2 = m2 * 0.05; if (cx - off2 < left && cx + off2 > right) return false; if (tryX(cx - off2) || tryX(cx + off2)) return true; }
  }
  function campusDeskRows(c, cx, k, z, cw) {   // lane V09R22: run() shifting could strand a student cell beside a solid or seal a narrow classroom by closing both side aisles (17.2x13 doorX probe)
    var m = c.M('class-desk-row'), fpW = m.fp[0], a0 = cx - cw / 2 + 0.6, a1 = cx + cw / 2 - 0.6, p = a0 + fpW / 2, placed = 0;
    var np = m.npc && m.npc[0] ? rotPt(m.npc[0][0], m.npc[0][1], 2) : [0, 1.1];
    function laneSafe(x) {
      if (placed > 0) return true;   // the 1.0 m inter-row gap leaves a 0.30 m inflated lane
      var left = (x - fpW / 2) - (cx - cw / 2), right = (cx + cw / 2) - (x + fpW / 2);
      var lg = left - PLAYER_R - (k === 0 ? PLAYER_R : PLAYER_R + 0.1), rg = right - PLAYER_R - (k === 2 ? PLAYER_R : PLAYER_R + 0.1);
      return Math.max(lg, rg) >= 0.15 || right >= fpW + 1.925;
    }
    while (p + fpW / 2 <= a1 + 1e-6 && placed < 3) {
      if (laneSafe(p) && campusCellFree(c, p + np[0], z + np[1])) {
        var it = c.place('class-desk-row', p, z, 2, { npc: 'student', tag: 'CLASS_0' + (k + 1) });
        if (it) { placed++; p += fpW + 1.0; continue; }
      }
      p += 0.25;
    }
  }
  function campusRepair(c) {   // lane V09R23: a desk-band solid can bridge desk colliders + partition + next band into a sealed student pocket (cell-free slot, unreachable figure), and a doorway-approach solid beyond R22's pz±0.6 corridor can seal a whole classroom — placement-time cell checks cannot see pockets formed by later bands, so verify on the finished classroom grid and remove only the desk row whose removal provably reopens it
    var L = c.L, hasSolids = !!(L.solids && L.solids.length);   // lane V09R25: desk/forge phases stay solids-gated (pockets need a solid to bridge; canon academy solids are 0), but the lectern rescue below also runs without solids — it only acts when a teacher is missing or unreachable, which the canon build never triggers
    var deskRows = L.items.filter(function (it) { return it.kind === 'class-desk-row'; });
    function unreachable(removed) {
      var rects = L.walls.concat(L.solids), gone = [];
      removed.forEach(function (it) { it.npcs.forEach(function (n) { gone.push(n); }); });
      L.items.forEach(function (it) { if (it.col && removed.indexOf(it) < 0) rects.push(it.col); });
      var S = 0.15, gx = -c.W / 2 - 1.5, gz = -c.D / 2 - 1.5, nx = Math.ceil((c.W + 3) / S), nz = Math.ceil((c.D + 4.5) / S);
      var grid = new Uint8Array(nx * nz), q = new Int32Array(nx * nz), qh = 0, qt = 0;
      var rowRects = [];   // same centre tests as reachability(), z-hoisted per row so candidate re-checks stay cheap
      for (var rz = 0; rz < nz; rz++) { var zc = gz + (rz + 0.5) * S; rowRects[rz] = rects.filter(function (r) { return Math.abs(zc - r.z) < r.hz + PLAYER_R; }); }
      function blocked(cx, cz) {
        var x = gx + (cx + 0.5) * S, rr = rowRects[cz];
        for (var j = 0; j < rr.length; j++) { var r = rr[j]; if (Math.abs(x - r.x) < r.hx + PLAYER_R) return true; }
        return false;
      }
      function push(cx, cz) { if (cx < 0 || cz < 0 || cx >= nx || cz >= nz) return; var k = cz * nx + cx; if (grid[k]) return; grid[k] = blocked(cx, cz) ? 2 : 1; if (grid[k] === 1) q[qt++] = k; }
      push(Math.floor((L.door.x - gx) / S), Math.floor((c.D / 2 + 2.2 - gz) / S));
      while (qh < qt) { var k = q[qh++], cx = k % nx, cz = (k / nx) | 0; push(cx + 1, cz); push(cx - 1, cz); push(cx, cz + 1); push(cx, cz - 1); }
      function ok(x, z) { var cx = Math.floor((x - gx) / S), cz = Math.floor((z - gz) / S); if (cx < 0 || cz < 0 || cx >= nx || cz >= nz) return false; return grid[cz * nx + cx] === 1; }
      var out = [];
      L.npcs.forEach(function (n) { if (gone.indexOf(n) < 0 && !ok(n.x, n.z)) out.push(n); });
      L.uses.forEach(function (u) { if (!ok(u.x, u.z)) out.push(u); });
      return out;
    }
    var removed = [], cur = (hasSolids && deskRows.length) ? unreachable(removed) : [];
    while (cur.length && deskRows.length - removed.length > 1) {
      var tags = {};
      cur.forEach(function (s) { if (s.tag) tags[s.tag] = 1; });
      var cand = deskRows.filter(function (it) { return removed.indexOf(it) < 0 && tags[it.tag]; });
      if (!cand.length) cand = deskRows.filter(function (it) { return removed.indexOf(it) < 0; });
      var best = null, bestScore = cur.length, bestOwn = -1, bestDist = Infinity;
      for (var ci2 = 0; ci2 < cand.length; ci2++) {
        var it = cand[ci2];
        var score = unreachable(removed.concat([it])).length;
        var own = it.npcs.some(function (n) { return cur.indexOf(n) >= 0; }) ? 1 : 0;
        var dist = Infinity;
        cur.forEach(function (s) { dist = Math.min(dist, Math.abs(it.x - s.x) + Math.abs(it.z - s.z)); });
        if (score < bestScore || (score === bestScore && best && (own > bestOwn || (own === bestOwn && dist < bestDist)))) { best = it; bestScore = score; bestOwn = own; bestDist = dist; }
        if (bestScore === 0) break;   // fully reopened — no candidate can beat it
      }
      if (!best || bestScore >= cur.length) break;   // no desk-row removal reopens the pocket — leave the residual named, never strip rows on a guess
      removed.push(best); cur = unreachable(removed);
    }
    // lane V09R24: a sole desk row can bridge the teacher/student pocket shut where the last-row guard bars removal (8x8 back-wall solid: teacher unreachable behind the only row; 8-wide slot-lane: student stranded) — a sideways shift reopens the aisle while keeping the student. Shifts run only when removal left slots unreachable, and a shift is kept only when it strictly reduces the unreachable count with no new overlap.
    function shiftItem(it, dx, dz) {   // lane V09R25: generalized from R24's desk-row x-shift — moves the item, its collider, its npc/use spots and their clear rects together (layout spots are moved by identity when shared, else by matching the pre-shift coords — the combo snapshot restore breaks object sharing)
      var spots = it.npcs.map(function (n) { return { x: n.x, z: n.z, role: n.role }; });
      var oldUse = it.use ? { x: it.use.x, z: it.use.z, type: it.use.type } : null;
      if (oldUse) spots.push(oldUse);
      it.x += dx; it.z += dz; it.rect.x += dx; it.rect.z += dz;
      if (it.col) { it.col.x += dx; it.col.z += dz; }
      it.npcs.forEach(function (n) { n.x += dx; n.z += dz; });
      if (it.use) { it.use.x += dx; it.use.z += dz; }
      spots.forEach(function (sp) {
        L.npcs.forEach(function (n) { if (it.npcs.indexOf(n) < 0 && n.role === sp.role && Math.abs(n.x - sp.x) < 1e-9 && Math.abs(n.z - sp.z) < 1e-9) { n.x += dx; n.z += dz; } });
        if (oldUse && sp === oldUse) L.uses.forEach(function (u) { if (u !== it.use && u.type === sp.type && Math.abs(u.x - sp.x) < 1e-9 && Math.abs(u.z - sp.z) < 1e-9) { u.x += dx; u.z += dz; } });
        L.clear.forEach(function (cl) { if (Math.abs(cl.x - sp.x) < 1e-9 && Math.abs(cl.z - sp.z) < 1e-9) { cl.x += dx; cl.z += dz; } });
      });
    }
    function shiftLegal(it, dx, dz) {
      var r = { x: it.x + dx, z: it.z + dz, hx: it.rect.hx, hz: it.rect.hz }, j;
      if (r.x - r.hx < c.inner.x0 - 1e-9 || r.x + r.hx > c.inner.x1 + 1e-9) return false;
      if (r.z - r.hz < c.inner.z0 - 1e-9 || r.z + r.hz > c.inner.z1 + 1e-9) return false;
      for (j = 0; j < L.walls.length; j++) if (rectsOverlap(r, L.walls[j])) return false;
      for (j = 0; j < L.solids.length; j++) if (rectsOverlap(r, L.solids[j])) return false;
      for (j = 0; j < L.items.length; j++) { var o = L.items[j]; if (o !== it && !o.overlay && removed.indexOf(o) < 0 && rectsOverlap(r, o.rect)) return false; }
      var spots = it.npcs.map(function (n) { return { x: n.x + dx, z: n.z + dz }; });
      if (it.use) spots.push({ x: it.use.x + dx, z: it.use.z + dz });
      for (j = 0; j < spots.length; j++) {
        var p = { x: spots[j].x, z: spots[j].z, hx: PLAYER_R, hz: PLAYER_R };
        if (p.x - PLAYER_R < c.inner.x0 || p.x + PLAYER_R > c.inner.x1 || p.z - PLAYER_R < c.inner.z0 || p.z + PLAYER_R > c.inner.z1) return false;
        if (L.walls.some(function (w) { return rectsOverlap(p, w); })) return false;
        if (L.solids.some(function (s) { return rectsOverlap(p, s); })) return false;
        if (L.items.some(function (o2) { return o2 !== it && !o2.overlay && removed.indexOf(o2) < 0 && rectsOverlap(p, o2.rect); })) return false;
        if (it.col && rectsOverlap(p, { x: it.col.x + dx, z: it.col.z + dz, hx: it.col.hx, hz: it.col.hz })) return false;
      }
      return true;
    }
    var shiftGuard = 0;
    while (cur.length && shiftGuard++ < deskRows.length * 2 + 2) {
      var sTags = {};
      cur.forEach(function (s) { if (s.tag) sTags[s.tag] = 1; });
      var sCand = deskRows.filter(function (it) { return removed.indexOf(it) < 0 && sTags[it.tag]; });
      if (!sCand.length) sCand = deskRows.filter(function (it) { return removed.indexOf(it) < 0; });
      var sBest = null, sBestDx = 0, sBestDz = 0, sBestScore = cur.length;
      for (var si = 0; si < sCand.length; si++) {
        var sit = sCand[si];
        var moves = [];
        for (var sd = 1; sd <= 8; sd++) { moves.push([sd * 0.25, 0]); moves.push([-sd * 0.25, 0]); }
        for (var sz = 1; sz <= 4; sz++) { moves.push([0, sz * 0.25]); moves.push([0, -sz * 0.25]); }   // lane V09R25: a z-shift can pull a student cell out of a solid's inflated zone where every x-shift stays bridged
        for (var smi = 0; smi < moves.length; smi++) {
          var mdx = moves[smi][0], mdz = moves[smi][1];
          if (!shiftLegal(sit, mdx, mdz)) continue;
          shiftItem(sit, mdx, mdz);
          var sScore = unreachable(removed).length;
          shiftItem(sit, -mdx, -mdz);
          if (sScore < sBestScore) { sBest = sit; sBestDx = mdx; sBestDz = mdz; sBestScore = sScore; }
          if (sBestScore === 0) break;
        }
        if (sBestScore === 0) break;
      }
      if (!sBest) break;   // no shift reopens the pocket — leave the residual named
      shiftItem(sBest, sBestDx, sBestDz); cur = unreachable(removed);
    }
    removed.forEach(function (it) {
      L.items.splice(L.items.indexOf(it), 1);
      it.npcs.forEach(function (n) { L.npcs.splice(L.npcs.indexOf(n), 1); });
    });
    // lane V09R25: a front-zone bridge can be built by forge furniture the desk phases cannot move (9.5x8 slot-lane solid: anvil + workbench + solid span the room, teacher/student sealed behind it; shifting the anvil 0.5 m reopens the lane with the smith kept) — shift any non-desk collider item when the shift provably reduces the unreachable count
    if (hasSolids) {
      var fGuard = 0;
      while (unreachable([]).length && fGuard++ < 8) {
        var fCur = unreachable([]).length, fBest = null, fBestDx = 0, fBestDz = 0, fBestScore = fCur;
        var fCand = L.items.filter(function (it) { return it.col && !it.overlay && it.kind !== 'class-desk-row' && it.kind !== 'lectern'; });
        for (var fi = 0; fi < fCand.length; fi++) {
          var fit = fCand[fi], fMoves = [];
          for (var fd = 1; fd <= 8; fd++) { fMoves.push([fd * 0.25, 0]); fMoves.push([-fd * 0.25, 0]); fMoves.push([0, fd * 0.25]); fMoves.push([0, -fd * 0.25]); }
          for (var fmi = 0; fmi < fMoves.length; fmi++) {
            if (!shiftLegal(fit, fMoves[fmi][0], fMoves[fmi][1])) continue;
            shiftItem(fit, fMoves[fmi][0], fMoves[fmi][1]);
            var fScore = unreachable([]).length;
            shiftItem(fit, -fMoves[fmi][0], -fMoves[fmi][1]);
            if (fScore < fBestScore) { fBest = fit; fBestDx = fMoves[fmi][0]; fBestDz = fMoves[fmi][1]; fBestScore = fScore; }
            if (fBestScore === 0) break;
          }
          if (fBestScore === 0) break;
        }
        if (!fBest) break;
        shiftItem(fBest, fBestDx, fBestDz);
      }
    }
    // lane V09R25: finished-grid lectern rescue — a wide back-wall solid can cover the whole back teaching lane while a grid-safe lectern pocket stands deeper in the classroom (20x13/22x13 backwall hx2: pocket at z0+3.6, in front of the solid), and a solid bridging partition-to-partition can seal a placed teacher behind it (17.2x13 zo3.4). For any classroom whose teacher is missing or unreachable, re-place the lectern at the first finished-grid-verified spot (back-most first); if no spot verifies, an unreachable lectern is removed rather than left as an unreachable figure (the desk-row removal trade)
    function removeItemFull(it) {
      var spots = it.npcs.map(function (n) { return { x: n.x, z: n.z, role: n.role }; });
      if (it.use) spots.push({ x: it.use.x, z: it.use.z, type: it.use.type });
      L.items.splice(L.items.indexOf(it), 1);
      it.npcs.forEach(function (n) { var k = L.npcs.indexOf(n); if (k < 0) k = L.npcs.findIndex(function (m) { return m.role === n.role && Math.abs(m.x - n.x) < 1e-9 && Math.abs(m.z - n.z) < 1e-9; }); if (k >= 0) L.npcs.splice(k, 1); });
      if (it.use) { var ku = L.uses.indexOf(it.use); if (ku < 0) ku = L.uses.findIndex(function (u) { return u.type === it.use.type && Math.abs(u.x - it.use.x) < 1e-9 && Math.abs(u.z - it.use.z) < 1e-9; }); if (ku >= 0) L.uses.splice(ku, 1); }
      L.clear = L.clear.filter(function (cl) { return !spots.some(function (sp) { return Math.abs(cl.x - sp.x) < 1e-9 && Math.abs(cl.z - sp.z) < 1e-9; }); });
    }
    function rescueLecterns() {
      var i = c.inner, cwR = (i.x1 - i.x0) / 3, smallR = cwR < c.M('class-desk-row').fp[0] + 1.6;
      var classes = smallR ? [{ tag: 'CLASS_01', cx: 0, left: i.x0, right: i.x1 }] : [0, 1, 2].map(function (k) { return { tag: 'CLASS_0' + (k + 1), cx: i.x0 + cwR * (k + 0.5), left: i.x0 + cwR * k, right: i.x0 + cwR * (k + 1) }; });
      // without solids a placed teacher cannot be pocketed (no-solid sweeps clean since R22), so the canon path only pays a cheap npc scan; the grid is built only when a rescue actually runs, and rebuilt only after an accepted placement
      var anyMissing = classes.some(function (cls) { return !L.npcs.some(function (n) { return n.role === 'teacher' && n.tag === cls.tag; }); });
      if (!hasSolids && !anyMissing) return;
      var S = 0.15, gx = -c.W / 2 - 1.5, gz = -c.D / 2 - 1.5, nx = Math.ceil((c.W + 3) / S), nz = Math.ceil((c.D + 4.5) / S), blocked = null;
      function buildGrid() {
        var rects = L.walls.concat(L.solids);
        L.items.forEach(function (it) { if (it.col) rects.push(it.col); });
        blocked = new Uint8Array(nx * nz);
        for (var cz = 0; cz < nz; cz++) {
          var zc = gz + (cz + 0.5) * S, rr = rects.filter(function (r) { return Math.abs(zc - r.z) < r.hz + PLAYER_R; });
          for (var cx2 = 0; cx2 < nx; cx2++) {
            var xc = gx + (cx2 + 0.5) * S;
            for (var j = 0; j < rr.length; j++) if (Math.abs(xc - rr[j].x) < rr[j].hx + PLAYER_R) { blocked[cz * nx + cx2] = 1; break; }
          }
        }
      }
      function unreachWith(extra) {   // same centre tests and start cell as unreachable(), on the cached blocked grid plus one trial collider
        var seen = new Uint8Array(nx * nz), q = new Int32Array(nx * nz), qh = 0, qt = 0;
        function isB(k) {
          if (blocked[k]) return true;
          if (!extra) return false;
          var cx2 = k % nx, cz = (k / nx) | 0;
          return Math.abs(gx + (cx2 + 0.5) * S - extra.x) < extra.hx + PLAYER_R && Math.abs(gz + (cz + 0.5) * S - extra.z) < extra.hz + PLAYER_R;
        }
        var start = Math.floor((c.D / 2 + 2.2 - gz) / S) * nx + Math.floor((L.door.x - gx) / S);
        if (!isB(start)) { seen[start] = 1; q[qt++] = start; }
        while (qh < qt) {
          var k = q[qh++], cx3 = k % nx, cz3 = (k / nx) | 0;
          var nb = [cx3 > 0 ? k - 1 : -1, cx3 < nx - 1 ? k + 1 : -1, cz3 > 0 ? k - nx : -1, cz3 < nz - 1 ? k + nx : -1];
          for (var ni = 0; ni < 4; ni++) { var nn = nb[ni]; if (nn >= 0 && !seen[nn] && !isB(nn)) { seen[nn] = 1; q[qt++] = nn; } }
        }
        function ok(x, z) { var cx4 = Math.floor((x - gx) / S), cz4 = Math.floor((z - gz) / S); return cx4 >= 0 && cz4 >= 0 && cx4 < nx && cz4 < nz && seen[cz4 * nx + cx4] === 1; }
        var out = [];
        L.npcs.forEach(function (n) { if (!ok(n.x, n.z)) out.push(n); });
        L.uses.forEach(function (u) { if (!ok(u.x, u.z)) out.push(u); });
        return out;
      }
      classes.forEach(function (cls) {
        var teacher = null, lect = null;
        L.npcs.forEach(function (n) { if (n.role === 'teacher' && n.tag === cls.tag) teacher = n; });
        L.items.forEach(function (it) { if (it.kind === 'lectern' && it.tag === cls.tag) lect = it; });
        var bad = !teacher;
        if (!bad && hasSolids) { buildGrid(); var un0 = unreachWith(null); bad = un0.indexOf(teacher) >= 0 || (lect && lect.use && un0.some(function (u) { return u.type === lect.use.type && Math.abs(u.x - lect.use.x) < 1e-9 && Math.abs(u.z - lect.use.z) < 1e-9; })); }
        if (!bad) return;
        if (lect) removeItemFull(lect);
        buildGrid();
        var before = unreachWith(null).length, placed = null;
        function trial(x, z, q) {
          var it = c.place('lectern', x, z, q, { use: 'class', npc: 'teacher', tag: cls.tag });
          if (!it) return false;
          function cellB(px, pz) {   // cheap pre-filter: a spot whose own cell is blocked can never verify, skip the BFS
            var cx5 = Math.floor((px - gx) / S), cz5 = Math.floor((pz - gz) / S);
            if (cx5 < 0 || cz5 < 0 || cx5 >= nx || cz5 >= nz || blocked[cz5 * nx + cx5]) return true;
            return it.col && Math.abs(gx + (cx5 + 0.5) * S - it.col.x) < it.col.hx + PLAYER_R && Math.abs(gz + (cz5 + 0.5) * S - it.col.z) < it.col.hz + PLAYER_R;
          }
          if (!it.npcs.length || !it.use || cellB(it.npcs[0].x, it.npcs[0].z) || cellB(it.use.x, it.use.z)) { removeItemFull(it); return false; }
          var un2 = unreachWith(it.col);
          var okT = it.npcs.length && un2.indexOf(it.npcs[0]) < 0 && it.use && un2.indexOf(it.use) < 0 && un2.length <= before;
          if (okT) { placed = it; return true; }
          removeItemFull(it);
          return false;
        }
        var lo = cls.left + 0.55, hi = cls.right - 0.55;
        for (var zo = 1.3; zo <= 4.61 && !placed; zo += 0.2) {
          for (var off = 0; ; off += 0.1) {
            var xs2 = off === 0 ? [cls.cx] : [cls.cx - off, cls.cx + off];
            var anyIn = false;
            for (var xi = 0; xi < xs2.length && !placed; xi++) {
              if (xs2[xi] < lo - 1e-9 || xs2[xi] > hi + 1e-9) continue;
              anyIn = true;
              trial(+xs2[xi].toFixed(2), +(i.z0 + zo).toFixed(2), 0);
            }
            if (!anyIn || (cls.cx - off < lo && cls.cx + off > hi)) break;
          }
        }
        if (!placed) {
          for (var z2 = i.z0 + 1.0; z2 <= i.z0 + 4.61 && !placed; z2 += 0.2) {
            trial(+(lo).toFixed(2), +z2.toFixed(2), 1) || trial(+(hi).toFixed(2), +z2.toFixed(2), 3);
          }
        }
      });
    }
    rescueLecterns();
    // lane V09R25: two-move pockets — a desk z-shift that trades an unreachable student for an unreachable class use (wide-desk 8x8 slot-lane) only pays off once the lectern is re-placed; keep the pair only when the finished grid strictly improves, else restore the snapshot
    if (hasSolids && unreachable([]).length) {
      var snapTotal = unreachable([]).length;
      var snap = JSON.stringify({ items: L.items, npcs: L.npcs, uses: L.uses, clear: L.clear });
      var comboDone = false;
      var rowsNow = L.items.filter(function (it) { return it.kind === 'class-desk-row'; });
      for (var cri = 0; cri < rowsNow.length && !comboDone; cri++) {
        for (var cdz = -1; cdz <= 1.01 && !comboDone; cdz += 0.25) {
          if (!cdz) continue;
          var s0 = JSON.parse(snap); L.items = s0.items; L.npcs = s0.npcs; L.uses = s0.uses; L.clear = s0.clear;
          var rowNow = L.items.filter(function (it) { return it.kind === 'class-desk-row'; })[cri];
          if (!rowNow || !shiftLegal(rowNow, 0, +cdz.toFixed(2))) continue;
          shiftItem(rowNow, 0, +cdz.toFixed(2));
          if (unreachable([]).length > snapTotal) continue;
          rescueLecterns();
          if (unreachable([]).length < snapTotal) comboDone = true;
        }
      }
      if (!comboDone) { var s1 = JSON.parse(snap); L.items = s1.items; L.npcs = s1.npcs; L.uses = s1.uses; L.clear = s1.clear; }
    }
  }
  function campusSmall(c) {   // lane V09R19: single-classroom academy for halls too narrow to seat a desk row in a third-width classroom (10x10 placed 0 rows; 3 teachers, 0 students)
    var i = c.inner;
    campusLectern(c, 0, 'CLASS_01', i.x0 + 0.55, i.x1 - 0.55);   // lane V09R21/R22: a solid on the lectern spot falls back along the back wall, grid-checked
    var bz = i.z0 + 4.2, hzRow = c.depth('class-desk-row', 2);
    if (bz + hzRow > i.z1 - 3.2) bz = Math.max(i.z0 + 3.0, i.z1 - 3.2 - hzRow);   // lane V09R20: shallow halls (D8) put the first band inside the door-clear (bottom at z1-3.2), placing 0 rows — pull the bands back clear of the entry lane
    if (bz + 4.6 + hzRow > i.z1 - 1.5) bz = Math.max(i.z0 + 3.35, i.z1 - 1.5 - 4.6 - hzRow);   // lane V09R21: at D10.5 the third band's slot passed placement with 0.05 m to spare but its grid cell sat inside the front wall's inflated zone (unreachable) — pull the bands back for a walkable slot strip (floor keeps band 1 clear of the lectern use-clear)
    [bz, bz + 2.3, bz + 4.6].forEach(function (z) { if (i.z1 - (z + hzRow) >= 1.0) c.run('class-desk-row', 'x', z, i.x0 + 0.6, i.x1 - 0.6, 2, { gap: 1.0, max: 3, npc: 'student', tag: 'CLASS_01' }); });   // lane V09R21: a band whose slot strip is under 1.0 m is grid-unsafe (threshold 0.825 m) — omit it rather than strand its students
    var shelfFpS = c.M('shelf').fp[0], shelfSealS = (c.L.solids || []).some(function (s) { return s.z + s.hz + PLAYER_R > i.z0 && s.z - s.hz - PLAYER_R < i.z0 + 1.65; });
    if (!shelfSealS) c.atBack('shelf', i.x0 + shelfFpS / 2 + 0.3) || c.atBack('shelf', i.x1 - shelfFpS / 2 - 0.3);   // classroom storage; lane V09R23: footprint-relative (fixed x0+1.3 put a 3 m kit shelf through the wall, placing 0) and yields when a solid touches the back lane (shelf + solid bridged the teacher pocket at 10x10)
    c.place('anvil-station', i.x0 + 1.6, i.z1 - 1.75, 2, { use: 'seat', npc: 'smith' }) || c.place('anvil-station', i.x1 - 1.6, i.z1 - 1.75, 2, { use: 'seat', npc: 'smith' });   // forge corner where the front floor allows it (place() enforces validity); lane V09R21: right-corner fallback keeps the smith when the left corner is blocked by the second desk band (10x10)
    c.place('workbench', i.x1 - 1.6, i.z1 - 1.3, 2, { use: 'seat' });
    lights3(c, [i.z0 + 4, i.z1 - 2, 0]);
    campusRepair(c);   // lane V09R23: small-campus desk rows still come from run() — verify pockets on the finished grid
  }
  function campus(c) {
    var i = c.inner, W = c.W, pz = i.z0 + 11, cw = (i.x1 - i.x0) / 3, xs = [i.x0 + cw / 2, 0, i.x1 - cw / 2];
    if (cw < c.M('class-desk-row').fp[0] + 1.6) { campusSmall(c); return; }   // lane V09R19: a third-width classroom must fit a desk row AND a walkable aisle beside it (16x16: 0.6 m aisles sealed the room) — build one real classroom instead of three empty/sealed ones
    var pzIn = i.z1 - pz >= 1.5;   // lane V09R19: shallow halls (30x10) put pz outside the room — partitions there sealed classrooms and stranded NPCs; open teaching bays instead. Lane V09R20: pz inside the room is not enough — at D12 the partition sat 0.6 m from the front wall, sealing the entry strip so every slot was unreachable; partitions need a walkable entry strip (inflated partition + wall zones leave a 0.6 m lane at 1.5 m)
    if (pzIn && c.L.solids && c.L.solids.length) {   // lane V09R21/R22: a solid that leaves under 0.20 m of inflated doorway clear width seals that classroom (partial and centre blocks escaped R21's full-cover test) — open bays instead of sealing
      var sealed = xs.some(function (cx) {
        var dx = cx + Math.min(3, cw / 2 - 1.2), blocks = [];
        c.L.solids.forEach(function (s) {
          var x0 = s.x - s.hx - PLAYER_R, x1 = s.x + s.hx + PLAYER_R, z0 = s.z - s.hz - PLAYER_R, z1 = s.z + s.hz + PLAYER_R;
          if (z1 > pz - 0.6 && z0 < pz + 0.6 && x1 > dx - 1.0 && x0 < dx + 1.0) blocks.push([Math.max(x0, dx - 1.0), Math.min(x1, dx + 1.0)]);
        });
        blocks.sort(function (a, b) { return a[0] - b[0]; });
        var cur = dx - 1.0, clear = 0;
        blocks.forEach(function (b) { if (b[0] > cur) clear = Math.max(clear, b[0] - cur); cur = Math.max(cur, b[1]); });
        clear = Math.max(clear, dx + 1.0 - cur);
        return clear < 0.2;
      });
      if (sealed) pzIn = false;
    }
    var bz = i.z0 + 4.2, hzRow = c.depth('class-desk-row', 2);
    if (bz + 4.6 + hzRow > i.z1 - 1.5) bz = Math.max(i.z0 + 3.35, i.z1 - 1.5 - 4.6 - hzRow);   // lane V09R21: third-band slot strip (D10.5 grid-unreachable slots) — pull the bands back; floor keeps band 1 clear of the lectern use-clear
    var bands = [bz, bz + 2.3, bz + 4.6].filter(function (z) { return i.z1 - (z + hzRow) >= 1.0; });   // lane V09R21: omit a band whose slot strip is grid-unsafe (< 1.0 m; threshold 0.825 m)
    if (pzIn) {
      c.partZ(i.x0 + cw, i.z0, pz, []); c.partZ(i.x1 - cw, i.z0, pz, []);
      c.partX(pz, i.x0, i.x1, xs.map(function (x) { return { x: x + Math.min(3, cw / 2 - 1.2), w: 2.0 }; }));   // lane V09R19: doorway stays inside its classroom at mid widths (cx+3 overshot narrow classrooms, sealing them)
    }
    xs.forEach(function (cx, k) {
      campusLectern(c, cx, 'CLASS_0' + (k + 1), cx - cw / 2 + 0.55, cx + cw / 2 - 0.55);   // lane V09R21/R22: solid on the lectern spot — fall back within the classroom so the class keeps its teacher
      bands.forEach(function (z) { campusDeskRows(c, cx, k, z, cw); });   // student slot on every desk row incl. back row (lane V09R18; render density still bounded by pickNpcs/MAX_NPCS)
      var shelfX = cx - cw / 2 + c.M('shelf').fp[0] / 2 + 0.3, shelfSeal = (c.L.solids || []).some(function (s) { return s.z + s.hz + PLAYER_R > i.z0 && s.z - s.hz - PLAYER_R < i.z0 + 1.65 && s.x + s.hx + PLAYER_R > cx - cw / 2 && s.x - s.hx - PLAYER_R < cx + cw / 2; });
      if (!shelfSeal) {   // furniture completeness: classroom storage; lane V09R22: shelf is classroom-relative (fixed cx-4.6 vanished or crossed partitions under 36 m wide) and yields when a solid touches the back lane
        var shPlaced = c.atBack('shelf', shelfX) || c.atBack('shelf', cx + cw / 2 - c.M('shelf').fp[0] / 2 - 0.3);
        if (!shPlaced && !(c.L.solids || []).length) {   // lane V09R23: a wide kit shelf (3 m in a 5.6 m classroom) overlaps the teacher clear at every back-wall x and vanished — stand it against the classroom's side partition instead
          var shD = c.depth('shelf', 1);
          c.place('shelf', cx - cw / 2 + 0.12 + shD, i.z0 + 1.9, 1) || c.place('shelf', cx + cw / 2 - 0.12 - shD, i.z0 + 1.9, 3);
        }
      }
    });
    if (pzIn) {
      c.run('anvil-station', 'x', pz + 3.6, 4, i.x1 - 1, 0, { gap: 1.6, max: 3, use: 'seat', npc: 'smith' });   // forge bays (front-right)
      c.run('workbench', 'x', i.z1 - 3.6, 8, i.x1 - 1, 0, { gap: 1.6, max: 3, use: 'seat' });
      c.atLeft('terminal', pz + 3, { use: 'class-board' });
      c.run('sofa', 'x', pz + 4, i.x0 + 4, -6, 0, { gap: 2, max: 3 });
    }
    lights3(c, [pzIn ? pz + 3 : i.z1 - 2, pzIn ? pz + 3 : i.z1 - 2, i.z0 + 4]);
    campusRepair(c);   // lane V09R23: verify student/teacher pockets on the finished grid (solids-gated)
  }
  function bank(c) {
    var i = c.inner;
    c.run('counter', 'x', i.z0 + 1.72, i.x0 + 1, i.x1 - 1, 0, { gap: 1.2, max: 4, use: 'bank', npc: 'teller' });
    c.run('terminal', 'z', i.x0 + c.depth('terminal', 1) + 0.02, -1, i.z1 - 2, 1, { gap: 1.5, max: 3, use: 'bank' });
    c.place('rug', 0, 1, 0); c.run('planter', 'z', i.x1 - 0.45, -1, i.z1 - 1, 0, { gap: 3, max: 2 });
    firstOf(c, 'sofa', [-5, 5], i.z1 - 2.2, 2, {});   // dressing: waiting bench clear of the door lane (furniture-props lane 2026-11-28)
    c.atRight('shelf', 1.3);   // furniture completeness: bank records storage
    lights3(c, [0, 0, i.z0 + 2]);
  }
  function forge(c) {
    var i = c.inner;
    c.run('anvil-station', 'x', -1.0, i.x0 + 1, i.x1 - 1, 0, { gap: 1.6, max: 4, use: 'seat', npc: 'smith' });
    c.run('workbench', 'x', i.z0 + c.depth('workbench', 0) + 0.02, i.x0 + 0.5, i.x1 - 0.5, 0, { gap: 0.8, max: 4, use: 'seat' });
    c.run('server-rack', 'z', i.x1 - 0.52, 0.5, i.z1 - 2, 3, { gap: 0.2, max: 3 });
    c.place('planter', i.x0 + 0.45, i.z1 - 0.45, 0); c.place('planter', i.x1 - 0.45, i.z1 - 0.45, 0);   // dressing: entry planters (furniture-props lane 2026-11-28)
    c.place('sofa', i.x0 + 3.8, i.z1 - 0.55, 2);   // furniture completeness: forge rest seating clear of the door lane
    lights3(c, [-1, -1, i.z0 + 2]);
  }
  // CITADEL (owner 2026-10-24: the castle "needs an underground and interior"): a DUNGEON - cell rows of dark racks down both walls, chests, an altar at
  // the back, a stair, dim light - and the CASTLE HALL (throne room): gallery frames down the walls, a long council table, the throne lectern, chests.
  function dungeon(c) {
    var i = c.inner;
    c.run('server-rack', 'z', i.x0 + 0.52, i.z0 + 1, i.z1 - 3, 1, { gap: 1.4, max: 8 });
    c.run('server-rack', 'z', i.x1 - 0.52, i.z0 + 1, i.z1 - 3, 3, { gap: 1.4, max: 8 });
    c.atBack('lectern', 0, { use: 'info' }, 0.6);   // altar first: placed after the stash row it always collided with it and never appeared (furniture-props lane 2026-11-28)
    c.run('stash', 'x', i.z0 + 0.6, i.x0 + 3, i.x1 - 3, 0, { gap: 2.4, max: 4 });
    lights3(c, [0, 0, i.z0 + 3]);
  }
  function castleHall(c) {
    var i = c.inner;
    c.run('gallery-frame', 'z', i.x0 + 0.1, i.z0 + 1, i.z1 - 2, 1, { gap: 2.2, max: 6 });
    c.run('gallery-frame', 'z', i.x1 - 0.1, i.z0 + 1, i.z1 - 2, 3, { gap: 2.2, max: 6 });
    c.run('meeting-table', 'z', 0, i.z0 + 3, i.z1 - 4, 0, { gap: 1.0, max: 2, use: 'seat' });
    c.atBack('lectern', 0, { use: 'info' }, 0.8); c.run('stash', 'x', i.z1 - 0.6, i.x0 + 1.5, i.x0 + 4, 0, { max: 1 }); c.run('stash', 'x', i.z1 - 0.6, i.x1 - 4, i.x1 - 1.5, 0, { max: 1 });
    c.place('planter', -1.7, i.z0 + 0.55, 0); c.place('planter', 1.7, i.z0 + 0.55, 0);   // dressing: planters flank the throne lectern (castle detail lane 2026-11-29)
    c.place('shelf', i.x0 + 1.25, i.z0 + 0.35, 0); c.place('shelf', i.x1 - 1.25, i.z0 + 0.35, 0);   // archive shelves in the back corners (shelf detail pass 2026-12-05)
    c.place('sofa', i.x0 + 4.6, i.z1 - 0.5, 2); c.place('sofa', i.x1 - 5.6, i.z1 - 0.5, 2);   // seating: throne hall had no sittable seat (furniture lane 2026-11-28)
    lights3(c, [0, 0, i.z0 + 3]);
  }
  function hall(c) {
    var i = c.inner;
    c.run('casino-table', 'x', -0.5, i.x0 + 2, i.x1 - 2, 0, { gap: 3.0, max: 2, use: 'casino', npc: 'dealer', tag: 'blackjack' });
    c.atBack('bar-counter', i.x0 + 3.0, { use: 'info', npc: 'bartender' }, 2.2);   // 2.2 (was 1.3): leaves a service corridor between bar and cabinet row so bartender + cabinet uses stay reachable (furniture-props lane 2026-11-28)
    placeGames(c, ARCADE_GAMES.slice(0, 6));
    c.place('sofa', i.x0 + 1.3, i.z1 - 0.5, 2); c.place('sofa', i.x1 - 1.3, i.z1 - 0.5, 2);   // seating: hall had no sittable seat (furniture lane 2026-11-28)
    c.atBack('shelf', 8.0);   // furniture completeness: hall storage
    lights3(c, [0, 0, i.z0 + 3]);
  }
  // ── SAND HOUSES (owner ref LF2/MODELS FOR FAL/7b8b…jpg): printed sand-glass, warm emissive seams. Every one has
  //    sleep (rest/respawn), cook/hydration, workbench (craft), comms, 1–2 NPC slots (humans + agents use the same slots) ──
  function sandCore(c, zone, opt) {   // zone: {x0,x1,z0,z1} room-local; opt.npc roles
    var cx = (zone.x0 + zone.x1) / 2;
    var out = {};
    out.bed = firstOf(c, 'bed-pod', [zone.x0 + 1.2, zone.x0 + 1.6, cx], zone.z0 + c.depth('bed-pod', 0) + 0.02, 0, { use: 'respawn' });
    out.hydro = firstOf(c, 'hydro-station', [zone.x1 - 0.9, zone.x1 - 1.4, cx], zone.z0 + c.depth('hydro-station', 0) + 0.02, 0, { use: 'cook' });
    return out;
  }
  function sandDome(c) {          // 01 twin-dome home + awning: two domes joined by an arch (partition with a doorway)
    var i = c.inner, mx = 0.4;
    c.partZ(mx, i.z0, i.z1 - 2.6, [{ z: i.z0 + 2.2, w: 1.8 }]);
    sandCore(c, { x0: i.x0, x1: mx - 0.1, z0: i.z0, z1: i.z1 });
    c.atRight('workbench', -0.4, { use: 'craft', npc: 'crafter' }, 1.25) || c.atBack('workbench', (mx + i.x1) / 2, { use: 'craft' });
    firstOf(c, 'comms-console', [i.x1 - 1.0, mx + 1.2], i.z1 - 3.4, 2, { use: 'comms' }) || c.atLeft('comms-console', 0.8, { use: 'comms' });
    c.atBack('shelf', 3.2); c.atBack('stash', i.x1 - 0.7, { use: 'stash' }); c.atRight('wardrobe', -1.9, { use: 'wardrobe' }); c.place('sofa', (i.x0 + mx) / 2 - 0.3, i.z1 - 0.55, 2);   // furniture completeness: sand-home storage + seating
    c.place('rug', (i.x0 + mx) / 2, 0.6, 0);
    c.light((i.x0 + mx) / 2, -0.5); c.light((mx + i.x1) / 2, -0.5);
  }
  function sandTower(c) {         // 02 round tower + solar wing (square room inscribed in the round shell; ring caps stay solid)
    var i = c.inner;
    sandCore(c, { x0: i.x0, x1: i.x1, z0: i.z0, z1: i.z1 });
    c.atLeft('comms-console', 0.6, { use: 'comms', npc: 'operator' }) || c.atLeft('comms-console', 2.0, { use: 'comms', npc: 'operator' }) || c.atRight('comms-console', 2.0, { use: 'comms', npc: 'operator' }) || c.atLeft('comms-console', 1.2, { use: 'comms' });
    c.atRight('workbench', 0.4, { use: 'craft' }, 0.02);
    c.atBack('shelf', 0); c.atBack('stash', 2.8, { use: 'stash' }); c.atBack('wardrobe', -2.8, { use: 'wardrobe' }); c.atLeft('sofa', 3.2);   // furniture completeness: sand-home storage + seating
    c.place('rug', 0, 0.6, 0);
    lights3(c, [0, 0]);
  }
  function sandStepped(c) {       // 03 stepped block, stairs to the roof terrace
    var i = c.inner;
    c.place('stairs', i.x1 - 0.8, i.z0 + 2.3, 0, {}) && c.clearRect(i.x1 - 0.8, i.z0 + 5.0, 0.9, 0.6, 'stairs-foot');
    c.atRight('terminal', i.z0 + 5.6 + 0.6, { use: 'roof' });   // stair head → roof terrace (host moves the player up)
    sandCore(c, { x0: i.x0, x1: i.x1 - 2.0, z0: i.z0, z1: i.z1 });
    c.atLeft('workbench', 0.6, { use: 'craft', npc: 'crafter' }, 1.25) || c.atLeft('workbench', 0.6, { use: 'craft' });
    firstOf(c, 'comms-console', [-1.0, 1.0, -2.5], 1.6, 0, { use: 'comms' });
    c.atBack('shelf', 0.5); c.atBack('stash', -3.2, { use: 'stash' }); c.atLeft('wardrobe', -2.0, { use: 'wardrobe' }); c.place('sofa', -3.5, i.z1 - 0.55, 2);   // furniture completeness: sand-home storage + seating
    lights3(c, [-1, -1]);
  }
  function sandCourtyard(c) {     // 04 arched courtyard compound: rooms on three sides of an open court
    var i = c.inner, rz = i.z0 + 5.0, lx = i.x0 + 5.5, rx = i.x1 - 5.5;
    c.partX(rz, lx, rx, [{ x: 0, w: 2.0 }]);                                               // back rooms (sleep / cook)
    c.partZ(lx, i.z0, i.z1 - 3.0, [{ z: rz + 3.0, w: 2.0 }]); c.partZ(rx, i.z0, i.z1 - 3.0, [{ z: rz + 3.0, w: 2.0 }]);
    sandCore(c, { x0: lx + 0.1, x1: rx - 0.1, z0: i.z0, z1: rz - 0.1 });
    c.atLeft('workbench', rz + 1.5, { use: 'craft' }) || c.atLeft('workbench', 0, { use: 'craft' });
    c.atRight('comms-console', rz + 1.5, { use: 'comms' });
    firstOf(c, 'counter', [0, -1.5, 1.5], rz + 3.2, 0, { use: 'trade', npc: 'trader' });            // courtyard trade counter
    firstOf(c, 'lectern', [i.x0 + 2.5, i.x1 - 2.5], i.z1 - 3.2, 2, { use: 'quest', npc: 'quest-giver' });
    c.atBack('shelf', 0); c.atLeft('stash', 6.8, { use: 'stash' }); c.atRight('wardrobe', 6.8, { use: 'wardrobe' }); c.place('sofa', 0, 3.8, 0);   // furniture completeness: sand-home storage + courtyard seating
    c.place('planter', lx + 0.6, i.z1 - 3.6, 0); c.place('planter', rx - 0.6, i.z1 - 3.6, 0);
    lights3(c, [i.z0 + 2.5, rz + 2, i.z0 + 2.5]);
  }
  // ── GROWTH-FARM TOWER (docs/FAL-MODEL-MAP.md "Growth-farm towers"): ownable; data hooks only, no economy code.
  //    Ground floor: community market counter (SPARKS only) + food-wall harvest stations + farmer-agent slot + lift;
  //    upper rings (L.farm.levels): rentable living pods + harvest stations as data for the multi-floor pass. ──
  function farmTower(c) {
    var i = c.inner, L = c.L;
    firstOf(c, 'counter', [0, -2, 2], i.z0 + 1.3 + 0.4 + 0.02 + 3.2, 0, { use: 'farm-market', npc: 'vendor' });
    var harvest = [];
    harvest = harvest.concat(c.run('grow-rack', 'x', i.z0 + c.depth('grow-rack', 0) + 0.02, i.x0 + 0.3, i.x1 - 0.3, 0, { gap: 0.6, max: 5, use: 'harvest', each: function (k) { return { use: 'harvest', npc: k === 0 ? 'farmer' : null, tag: 'ring0-' + k }; } }));
    harvest = harvest.concat(c.run('grow-rack', 'z', i.x0 + c.depth('grow-rack', 1) + 0.02, i.z0 + 2.2, i.z1 - 2.5, 1, { gap: 0.8, max: 3, each: function (k) { return { use: 'harvest', tag: 'ring0-w' + k }; } }));
    c.atRight('lift', -2.5, { use: 'lift' }) || c.atRight('lift', 0, { use: 'lift' });
    c.run('bed-pod', 'z', i.x1 - c.depth('bed-pod') - 0.02, 0.5, i.z1 - 0.3, 3, { gap: 0.6, max: 2, each: function (k) { return { use: 'pod', tag: 'pod-0-' + k }; } });   // ground-floor rentable pods
    c.run('sofa', 'x', 1.2, i.x0 + 2.5, -2.5, 0, { gap: 1.0, max: 2 });
    seatFallback(c, [['bench', -3.5, 1.2, 0], ['stool', -2.0, 2.8, 0], ['stool', 0, 2.8, 0]]);
    c.place('rug', -1, 2.0, 0);
    lights3(c, [0, 0, i.z0 + 2]);
    var ringH = 3.6, rings = Math.max(1, Math.min(8, Math.floor((c.H - 8) / ringH))), levels = [];     // top ~8 m = solar canopy + rain pool
    for (var r = 1; r <= rings; r++) {
      var pods = [], racks = [], k;
      for (k = 0; k < 4; k++) pods.push({ id: 'pod-' + r + '-' + k, x: i.x0 + 1.4 + k * ((i.x1 - i.x0 - 2.8) / 3), z: i.z0 + 1.0, face: 0, seat: true, bed: true, tenant: null });
      for (k = 0; k < 3; k++) racks.push({ id: 'ring' + r + '-' + k, x: i.x0 + 2 + k * ((i.x1 - i.x0 - 4) / 2), z: i.z1 - 1.5, face: 2 });
      levels.push({ level: r, y: 0.2 + r * ringH, pods: pods, harvest: racks });
    }
    L.farm = { ownerId: c.b.ownerId || null, farmerSlot: null, cycle: 0, currency: 'SPARKS', levels: levels,
      harvest: harvest.map(function (it) { return it.use; }), market: null };
    L.npcs.forEach(function (n) { if (n.role === 'farmer') L.farm.farmerSlot = n; });
    L.uses.forEach(function (u) { if (u.type === 'farm-market') L.farm.market = u; });
  }
  var RECIPES = {
    'storefront-s': { label: 'Shop floor + counter + shelves + back office', build: function (c) { storefront(c, false); } },
    'storefront-l': { label: 'Flagship store: counter, shelves, holo-shelves, lounge, back office', doorW: 3.0, build: function (c) { storefront(c, true); } },
    'office': { label: 'Reception, desk rows, meeting room, lift', build: office },
    'office-mid': { label: 'Reception, desk rows, meeting room, lift', build: office },
    'market': { label: 'Open market hall, 4 stall rows', open: true, doorW: 6.0, build: market },
    'techlab': { label: 'NEXUS lab: server racks, workbenches, terminals', build: techlab },
    'civic-tower': { label: 'Lobby, reception, lift', build: civic },
    'home': { label: 'HUB home: bed pod, wardrobe, stash, mail terminal', ceil: 3.4, build: home },
    'arcade': { label: 'Culture Lane arcade: a cabinet per SHADDAI Arcade game + blackjack table with dealer bot', build: arcade },
    'gallery': { label: 'Gallery: SLOT_GALLERY walls, shop counter, benches', build: gallery },
    'broadcast': { label: 'Broadcast studio + control room', build: broadcast },
    'studio': { label: 'Rentable creator studio', build: studio },
    'deed-office': { label: 'Deed office: clerk counters, claim kiosks, waiting area', doorW: 3.0, build: deed },
    'campus': { label: 'Academy hall: 3 classrooms + forge bays', doorW: 3.0, build: campus },
    'bank': { label: 'Bank: teller counters + SPARKS kiosks', doorW: 3.0, build: bank },
    'forge': { label: 'Forge: anvil stations + workbenches', doorW: 3.0, build: forge },
    'shaddai-hall': { label: 'SHADDAI Hall: casino tables, bar, cabinets', doorW: 3.0, build: hall },
    'dungeon': { label: 'Citadel dungeon: cell rows, chests, altar', doorW: 3.0, build: dungeon },
    'castle-hall': { label: 'Citadel throne hall: gallery, council table, throne', doorW: 3.0, build: castleHall },
    'sand-dome': { label: 'Sand house 01: twin domes + awning — sleep/respawn, hydration, workbench, comms', style: 'sand', ceil: 4.0, size: [14, 9, 5.5], build: sandDome },
    'sand-tower': { label: 'Sand house 02: round tower + solar wing — respawn, hydration, craft, comms + operator', style: 'sand', ceil: 4.2, size: [12, 12, 12], build: sandTower },
    'sand-stepped': { label: 'Sand house 03: stepped block, stairs to the roof terrace', style: 'sand', ceil: 3.8, size: [13, 10, 7], build: sandStepped },
    'sand-courtyard': { label: 'Sand house 04: arched courtyard compound — rooms round a court, trader + quest-giver', style: 'sand', ceil: 4.0, doorW: 3.0, size: [20, 18, 6], build: sandCourtyard },
    'farm-tower': { label: 'Growth-farm tower: market counter, food-wall harvest ring, farmer slot, lift; pod rings as data', style: 'farm', doorW: 3.0, ceil: 4.6, size: [18, 18, 40], build: farmTower }
  };
  BOARD_RECIPES['sand-house-01'] = 'sand-dome'; BOARD_RECIPES['sand-house-02'] = 'sand-tower'; BOARD_RECIPES['sand-house-03'] = 'sand-stepped';
  BOARD_RECIPES['sand-house-04'] = 'sand-courtyard'; BOARD_RECIPES['bld-farm-tower'] = 'farm-tower'; BOARD_RECIPES['farm-tower'] = 'farm-tower';

  // ════════════════════════════ USE → city marker (city-v3 / city-actions pipeline) ════════════════════════════
  // Each use point becomes a marker shaped like world-city-v3's normMarker(), so city-v3 shows the E-prompt and
  // city-actions picks the panel family from the NAME / dashboard_id exactly as for Blender markers.
  function up(s) { return String(s).toUpperCase().replace(/[^A-Z0-9]+/g, '_'); }
  var USE_MARKERS = {
    shop: function (b, u) { var t = u.tag && /^[A-Z]/.test(u.tag) ? u.tag : 'STALL_' + up(b.short); return { name: t, dashboard_id: t === 'BLD_GALLERY_SHOP' ? 'culture.gallery' : 'stall.' + b.short, endpoints: [{ service: 'bazaar', method: 'GET', path: '/api/bazaar/list' }] }; },
    hire: function () { return { name: 'OBJ_HIRING_BOARD', dashboard_id: 'hiring', props: { skill_required: 'work.hire', paybox_merchant_id: 'city.hiring' }, endpoints: [{ service: 'hire', method: 'GET', path: '/api/hire/rates' }] }; },
    seat: function () { return { name: 'NODE_SKILL_INSTALL', dashboard_id: 'forge.install', props: { paybox_merchant_id: 'forge.install', seat_anim_s: 3 }, endpoints: [{ service: 'skills-market', method: 'POST', path: '/api/skills/market/:id/run' }] }; },
    casino: function (b, u) { return { name: 'CASINO_TABLE_' + up(u.tag || 'blackjack'), dashboard_id: 'culture.arcade.casino', props: { game: u.tag || 'blackjack', dealer: 'bot', prize: 'SPARKS or cosmetics (no gambling)' } }; },
    arcade: function (b, u) { var g = u.data || { id: u.tag }; return { name: 'ARCADE_CAB_' + up(g.id), dashboard_id: 'culture.arcade.cab.' + g.id, props: { game: g.id, title: g.title || g.id, source: g.src || null, prize: 'SPARKS or cosmetics (no gambling)' } }; },
    rest: function (b) { return homeMk(b, 'rest'); }, stash: function (b) { return homeMk(b, 'stash'); }, wardrobe: function (b) { return homeMk(b, 'wardrobe'); },
    mail: function () { return { name: 'NODE_MAIL', dashboard_id: 'mail', endpoints: [{ service: 'agentmail', method: 'GET', path: '/api/agentmail/messages' }] }; },
    'class': function (b, u) { var n = /\d+$/.exec(u.tag || '') ; n = n ? n[0] : '01'; return { name: 'CLASS_' + n, dashboard_id: 'academy.class.' + n, endpoints: [{ service: 'academy', method: 'GET', path: '/api/academy/catalog' }] }; },
    'class-board': function () { return { name: 'OBJ_CLASS_BOARD', dashboard_id: 'academy.board', endpoints: [{ service: 'academy', method: 'GET', path: '/api/academy/catalog' }] }; },
    gallery: function (b, u) { var n = /\d+$/.exec(u.tag || '01')[0]; return { name: 'SLOT_GALLERY_' + n, dashboard_id: 'culture.gallery.slot.' + n, props: { slot_kind: 'SLOT_GALLERY' }, endpoints: [{ service: 'bazaar', method: 'GET', path: '/api/bazaar/list' }] }; },
    deed: function () { return { name: 'DEED_OFFICE', dashboard_id: 'plots.deeds', props: { paybox_merchant_id: 'city.deeds' } }; },
    radio: function () { return { name: 'BLD_BROADCAST', dashboard_id: 'culture.radio', endpoints: [{ service: 'radio', method: 'GET', path: '/api/radio/queue' }] }; },
    bank: function () { return { name: 'OBJ_SPARKS_KIOSK', dashboard_id: 'sparks', props: { paybox_merchant_id: 'city.kiosk' } }; },
    studio: function (b) { return { name: 'STUDIO_' + up(b.short), dashboard_id: 'culture.studio.' + b.short }; },
    // sand houses (realm habitats) — humans and agents
    respawn: function (b) { return { name: 'SAND_RESPAWN_' + up(b.short), dashboard_id: 'realm.respawn.' + b.short, props: { action: 'rest', respawn: true } }; },
    cook: function (b) { return { name: 'NODE_HYDRATION', dashboard_id: 'realm.hydration', props: { action: 'cook' } }; },
    craft: function () { return { name: 'NODE_CRAFT', dashboard_id: 'realm.craft', props: { action: 'craft' } }; },
    comms: function () { return { name: 'NODE_MAIL', dashboard_id: 'mail', props: { action: 'comms' }, endpoints: [{ service: 'agentmail', method: 'GET', path: '/api/agentmail/messages' }] }; },
    trade: function (b) { return { name: 'STALL_' + up(b.short), dashboard_id: 'stall.' + b.short, props: { currency: 'SPARKS' }, endpoints: [{ service: 'bazaar', method: 'GET', path: '/api/bazaar/list' }] }; },
    quest: function (b) { return { name: 'NODE_QUEST', dashboard_id: 'realm.quest.' + b.short, props: { action: 'quest' } }; },
    roof: function () { return { name: 'NODE_ROOF', dashboard_id: 'interior.roof', props: { action: 'roof' } }; },
    // growth-farm tower — data hooks only (SPARKS closed-loop; no cash-out, no yield-on-deposit)
    'farm-market': function (b) { return { name: 'STALL_FARM_' + up(b.short), dashboard_id: 'farm.' + b.short + '.market', props: { currency: 'SPARKS', owner_id: b.ownerId || null }, endpoints: [{ service: 'bazaar', method: 'GET', path: '/api/bazaar/list' }] }; },
    harvest: function (b, u) { return { name: 'NODE_HARVEST', dashboard_id: 'farm.' + b.short + '.harvest', props: { station: u.tag || null, owner_id: b.ownerId || null, action: 'harvest' } }; },
    pod: function (b, u) { return { name: 'NODE_POD', dashboard_id: 'farm.' + b.short + '.pod', props: { pod: u.tag || null, owner_id: b.ownerId || null, rent_currency: 'SPARKS' } }; }
  };
  function homeMk(b, action) { var hid = b.homeId || 'home.' + b.short; return { name: b.homeName || 'HUB_HOME_' + up(b.short), dashboard_id: hid, props: { home_id: hid, action: action } }; }
  function niceTitle(name) { return String(name).replace(/^(OBJ|NODE|BLD|HUB)_/, '').toLowerCase().split('_').map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' '); }
  function useMarker(b, u) {
    var f = USE_MARKERS[u.type], t = f ? f(b, u) : { name: 'NODE_' + up(u.type), dashboard_id: 'interior.' + u.type };
    var props = {}, k; t.props = t.props || {};
    for (k in t.props) props[k] = t.props[k];
    props.dashboard_id = t.dashboard_id; props.endpoints = t.endpoints || [];
    props.interior = { building: b.id, recipe: b.recipe, kind: u.kind, type: u.type, tag: u.tag || null };
    return { name: t.name, title: niceTitle(t.name), pos_m: [0, 0, 0], pos: { x: 0, y: 0, z: 0 }, props: props, interactive: true,
      dashboard_id: t.dashboard_id, endpoints: props.endpoints, endpoint: null, merchant: props.paybox_merchant_id || null,
      sparks_price: null, price_rule: null, price_unit: null, skill: props.skill_required || null, skills: props.skill_required ? [props.skill_required] : [],
      interior: props.interior, use: u };
  }

  // ════════════════════════════ BUILDINGS (which ones are enterable, and their frames) ════════════════════════════
  // descriptor: { id, short, recipe, source, cx, cz (units, room centre), rot (rad, collider convention), w, d, h (m),
  //   doorX (m, along the front wall), canon: {x,z,hx,hz,rot,kind}|null (the solid OBB swapped out while near),
  //   solids: [room-local rects] (rest of a host block), ext: {key, x, z}|null (fabric instance to hide), homeId, homeName }
  function toWorld(b, a, c, out) { var co = Math.cos(b.rot), si = Math.sin(b.rot); out = out || [0, 0]; out[0] = b.cx + (a * co + c * si) * U; out[1] = b.cz + (-a * si + c * co) * U; return out; }
  function toLocal(b, x, z, out) { var co = Math.cos(b.rot), si = Math.sin(b.rot), dx = x - b.cx, dz = z - b.cz; out = out || [0, 0]; out[0] = (dx * co - dz * si) / U; out[1] = (dx * si + dz * co) / U; return out; }
  function obbLocal(o, x, z) { var co = Math.cos(o.rot), si = Math.sin(o.rot), dx = x - o.x, dz = z - o.z; return [(dx * co - dz * si) / U, (dx * si + dz * co) / U]; }
  // re-frame an OBB so its door face (the side the anchor stands at) becomes local +z → { rot, W, D, lateral }
  function faceFrame(o, ax, az) {
    var p = obbLocal(o, ax, az), hx = o.hx / U, hz = o.hz / U, lx = p[0], lz = p[1];
    if (Math.abs(lx) / hx > Math.abs(lz) / hz) return lx > 0 ? { rot: o.rot + Math.PI / 2, W: 2 * hz, D: 2 * hx, lateral: -lz } : { rot: o.rot - Math.PI / 2, W: 2 * hz, D: 2 * hx, lateral: lz };
    return lz > 0 ? { rot: o.rot, W: 2 * hx, D: 2 * hz, lateral: lx } : { rot: o.rot + Math.PI, W: 2 * hx, D: 2 * hz, lateral: -lx };
  }
  function outsideDist(o, x, z) { var p = obbLocal(o, x, z); return Math.max(Math.abs(p[0]) - o.hx / U, Math.abs(p[1]) - o.hz / U); }
  function markerList(markers) { var a = markers && (Array.isArray(markers) ? markers : markers.markers); return Array.isArray(a) ? a : []; }
  function mkPos(m) { var p = m.pos_m || [0, 0, 0]; return { x: (+p[0] || 0) * U, z: -(+p[1] || 0) * U }; }
  function shortId(s) { return String(s).replace(/^[a-z]+:/, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase(); }

  function indexBuildings(data) {
    var out = [], canon = (data.canon && data.canon.obb) || [], mks = markerList(data.markers), i, k;
    // 1) the grid fabric: every storefront / office / market / techlab / civic tower (lazy — only data here)
    var items = (data.fabric && (Array.isArray(data.fabric) ? data.fabric : data.fabric.items)) || [];
    var canonByKind = {};
    canon.forEach(function (o) { (canonByKind[o.kind] = canonByKind[o.kind] || []).push(o); });
    items.forEach(function (it) {
      var T = SC_TYPES[it.key]; if (!T || !T.recipe) return;
      // District podium/hero marks are not placed as these models: clusters replaces each mark
      // pair with a landmark GLB whose interior registers separately (landmark-int:*). Indexing
      // the podium here would create a phantom shop/lab interior inside the landmark.
      if (it.role === 'district-podium' || it.role === 'district-hero') return;
      var id = 'fab:' + it.key + '@' + Math.round(it.x_m * 10) + ',' + Math.round(it.y_m * 10);
      var cx = it.x_m * U, cz = -it.y_m * U, rot = -(it.yaw || 0) * Math.PI / 180, ck = (it.cluster || '') + '-' + it.key.replace(/^sc-/, ''), obb = null;
      (canonByKind[ck] || []).some(function (o) { if (Math.abs(o.x - cx) < 1.5 && Math.abs(o.z - cz) < 1.5) { obb = o; return true; } return false; });
      if (!obb) {
        // Designed-city items carry district cluster names (towers/ring/…) that never match a
        // canon kind, yet clusters' ghost filter can keep a same-key canon solid whose centre is
        // within max(6, len*0.6) m of the live building. Claim that same solid here so the
        // interior swap removes it while near instead of leaving it blocking the door/room.
        var base = it.key.replace(/^sc-/, ''), lim = Math.max(6, (+it.len_m || 10) * 0.6) * U, bestD = lim;
        canon.forEach(function (o) {
          if (!(o.kind === base || String(o.kind || '').slice(-(base.length + 1)) === '-' + base)) return;
          var dd = Math.hypot(o.x - cx, o.z - cz); if (dd < bestD) { bestD = dd; obb = o; }
        });
      }
      var fr = fabricFrame(it, T);
      out.push({ id: id, short: shortId(id), key: it.key, recipe: T.recipe, source: 'fabric', cx: cx, cz: cz, rot: rot, w: fr.w, d: fr.d, h: fr.h, doorX: 0,
        canon: obb, solids: [], ext: { key: it.key, x: cx, z: cz }, lift: (it.lift_m || 0), len_m: it.len_m, extScale: fr.scale });
    });
    // 2) canon one-offs (Culture Lane, deed office, academy hall): door on the side the anchor marker stands at
    canon.forEach(function (o) {
      var C = CANON_BUILDINGS[o.kind]; if (!C) return;
      var anchor = null, best = 3.0;
      mks.forEach(function (m) {
        if (C.anchor ? m.name !== C.anchor : !/^STUDIO_/.test(m.name)) return;
        var p = mkPos(m), dd = outsideDist(o, p.x, p.z); if (dd < best && dd > -1) { best = dd; anchor = p; }
      });
      var fr = anchor ? faceFrame(o, anchor.x, anchor.z) : { rot: o.rot, W: 2 * o.hx / U, D: 2 * o.hz / U, lateral: 0 };
      var id = 'canon:' + o.kind;
      out.push({ id: id, short: shortId(o.kind), key: o.kind, recipe: C.recipe, source: 'canon', cx: o.x, cz: o.z, rot: fr.rot, w: fr.W, d: fr.D,
        h: Math.max(4, (o.top || 0) / U - 6), topAbs: o.top, doorX: fr.lateral, canon: o, solids: [], ext: null, anchored: !!anchor });
    });
    // 3) HUB homes: a home unit carved into the block the HUB_HOME marker stands against (or a stand-alone unit)
    mks.forEach(function (m) {
      if (!/^HUB_HOME_/.test(m.name)) return;
      var p = mkPos(m), host = null, best = 2.5, props = m.props || {};
      if (typeof props === 'string') { try { props = JSON.parse(props); } catch (e) { props = {}; } }
      canon.forEach(function (o) { if (o.walkableTop) return; var dd = outsideDist(o, p.x, p.z); if (dd > -0.5 && dd < best && o.hx / U >= 6 && o.hz / U >= 5) { best = dd; host = o; } });
      var id = 'home:' + m.name, hw = HOME_UNIT.w, hd = HOME_UNIT.d, b;
      if (host) {
        var fr = faceFrame(host, p.x, p.z), Wb = fr.W, Db = fr.D, w = Math.min(hw, Wb - 1), d = Math.min(hd, Db - 1);
        var ux = clamp(fr.lateral, -Wb / 2 + w / 2, Wb / 2 - w / 2), uz = Db / 2 - d / 2;
        var tmpB = { cx: host.x, cz: host.z, rot: fr.rot }, c = toWorld(tmpB, ux, uz), bh = Math.max(4, (host.top || 0) / U - 6);
        var solids = [], bx0 = -ux - Wb / 2, bx1 = -ux + Wb / 2, bz0 = -uz - Db / 2;
        function solid(x0, x1, z0, z1) { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, h: bh }); }
        solid(bx0, bx1, bz0, -d / 2); solid(bx0, -w / 2, -d / 2, d / 2); solid(w / 2, bx1, -d / 2, d / 2);
        b = { cx: c[0], cz: c[1], rot: fr.rot, w: w, d: d, doorX: fr.lateral - ux, canon: host, solids: solids };
      } else {
        var len = Math.hypot(p.x, p.z) || 1, dx = -p.x / len, dz = -p.z / len;    // stand-alone: the door faces the city centre
        b = { cx: p.x - dx * (hd / 2 + 1.2) * U, cz: p.z - dz * (hd / 2 + 1.2) * U, rot: Math.atan2(dx, dz), w: hw, d: hd, doorX: 0, canon: null, solids: [], standalone: true };
      }
      b.id = id; b.short = shortId(m.name); b.key = 'home'; b.recipe = 'home'; b.source = 'home'; b.h = HOME_UNIT.h; b.ext = null;
      b.homeId = props.home_id || props.dashboard_id || null; b.homeName = m.name;
      out.push(b);
    });
    // 4) Sand realm habitats (realms_v1.py build_sand → circle colliders kind 'sand-habitat-base', game units) — when exported
    var circles = ((data.canon && data.canon.circle) || []).concat(data.sandHabitats || []);
    circles.forEach(function (o) { if (o && o.kind === 'sand-habitat-base' && o.r > 0) out.push(circleHabitat(o, 'sand-tower')); });
    return out;
  }
  // round habitat: a square room inscribed in the round shell; the 4 ring caps between square and circle stay solid
  // (front cap split by the door gap); the door faces the city centre.
  function circleHabitat(o, recipe) {
    if (!own(RECIPES, recipe)) throw new Error('unknown recipe for ' + recipe);
    var r = o.r / U, s = Math.floor(r * Math.SQRT2 * 10) / 10, dw = RECIPES[recipe].doorW || 2.4, len = Math.hypot(o.x, o.z) || 1;
    var dx = -o.x / len, dz = -o.z / len, h = RECIPES[recipe].size[2], hs = s / 2, solids = [];
    function cap(x0, x1, z0, z1) { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, h: h }); }
    cap(-hs, hs, -r, -hs); cap(-r, -hs, -hs, hs); cap(hs, r, -hs, hs); cap(-hs, -dw / 2, hs, r); cap(dw / 2, hs, hs, r);
    var id = 'sand:' + Math.round(o.x) + ',' + Math.round(o.z);
    return { id: id, short: shortId(id), key: o.kind, recipe: recipe, source: 'realm', cx: o.x, cz: o.z, rot: Math.atan2(dx, dz), w: s, d: s, h: h,
      doorX: 0, canon: o, solids: solids, ext: null, ownerId: null };
  }
  function registerBoard(spec) {   // placements of the production-board family (bld-bank, bld-forge, bld-shaddai-hall, sand-house-0n, farm-tower …)
    var recipe = spec.recipe || (own(BOARD_RECIPES, spec.key) ? BOARD_RECIPES[spec.key] : null) || null;
    if (!recipe || !own(RECIPES, recipe)) throw new Error('unknown recipe for ' + (spec.key || spec.recipe));
    if (spec.r > 0) { var ch = circleHabitat({ x: spec.x, z: spec.z, r: spec.r, kind: spec.key || recipe }, recipe); if (spec.id) { ch.id = spec.id; ch.short = shortId(spec.id); } ch.ownerId = spec.ownerId || null; ch.furnished = spec.furnished; ch.deedGated = !!spec.deedGated; ch.homeId = spec.homeId || null; return ch; }
    var sz = RECIPES[recipe].size || [20, 16, 8];
    return { id: spec.id || 'board:' + (spec.key || recipe) + '@' + Math.round(spec.x) + ',' + Math.round(spec.z), short: shortId(spec.id || spec.key || recipe),
      key: spec.key || recipe, recipe: recipe, source: 'board', cx: spec.x, cz: spec.z, rot: spec.rot || 0, w: spec.w || sz[0], d: spec.d || sz[1], h: spec.h || sz[2],
      doorX: spec.doorX || 0, canon: spec.canon || null, solids: [], ext: spec.ext || null, ownerId: spec.ownerId || null, style: spec.style || null, placedFurniture: spec.placedFurniture || null,
      furnished: spec.furnished, deedGated: !!spec.deedGated, homeId: spec.homeId || null };
  }

  // room-local collider rects → world OBBs (realmColliders format: {x,z,hx,hz,rot,top,label}); bottom = floor
  function worldColliders(b, L, floorY) {
    return L.colliders.map(function (c) {
      var p = toWorld(b, c.x, c.z);
      return { x: p[0], z: p[1], hx: c.hx * U, hz: c.hz * U, rot: b.rot, top: floorY + c.h * U, label: 'int3:' + b.id + ':' + c.kind };
    });
  }

  // flood fill on a 0.15 m grid (player radius inflated): which spots are walkable from outside the door?
  function reachability(L, opt) {
    opt = opt || {};
    var S = 0.15, x0 = -L.W / 2 - 1.5, z0 = -L.D / 2 - 1.5, nx = Math.ceil((L.W + 3) / S), nz = Math.ceil((L.D + 4.5) / S);
    var cols = L.colliders.slice(), i;
    if (opt.doorClosed) cols.push({ x: L.door.x, z: L.D / 2 - WALL_T / 2, hx: L.door.w / 2 + 0.01, hz: WALL_T / 2 });
    var grid = new Uint8Array(nx * nz), q = new Int32Array(nx * nz), qh = 0, qt = 0;
    function cellBlocked(cx, cz) {
      var x = x0 + (cx + 0.5) * S, z = z0 + (cz + 0.5) * S;
      for (var j = 0; j < cols.length; j++) { var c = cols[j]; if (Math.abs(x - c.x) < c.hx + PLAYER_R && Math.abs(z - c.z) < c.hz + PLAYER_R) return true; }
      return false;
    }
    function push(cx, cz) { if (cx < 0 || cz < 0 || cx >= nx || cz >= nz) return; var k = cz * nx + cx; if (grid[k]) return; grid[k] = cellBlocked(cx, cz) ? 2 : 1; if (grid[k] === 1) q[qt++] = k; }
    push(Math.floor((L.door.x - x0) / S), Math.floor((L.D / 2 + 2.2 - z0) / S));
    while (qh < qt) { var k = q[qh++], cx = k % nx, cz = (k / nx) | 0; push(cx + 1, cz); push(cx - 1, cz); push(cx, cz + 1); push(cx, cz - 1); }
    function ok(x, z) { var cx = Math.floor((x - x0) / S), cz = Math.floor((z - z0) / S); if (cx < 0 || cz < 0 || cx >= nx || cz >= nz) return false; return grid[cz * nx + cx] === 1; }
    var inside = 0;
    for (i = 0; i < grid.length; i++) if (grid[i] === 1) { var x = x0 + ((i % nx) + 0.5) * S, z = z0 + (((i / nx) | 0) + 0.5) * S; if (Math.abs(x) < L.W / 2 - WALL_T && Math.abs(z) < L.D / 2 - WALL_T) inside++; }
    return { ok: ok, inside: inside };
  }

  // ════════════════════════════ RUNTIME ════════════════════════════
  var STYLE_DEF = {
    sand: { wall: 0xc8a676, floor: 0x9c7b52, ceil: 0xb08d60, seam: 0xffa24a, glassWalls: false },   // printed sand-glass, warm print-seam glow
    farm: { wall: 0x1d3326, floor: 0x243a2a, ceil: 0x18261c, seam: 0x7dff6a, glassWalls: false },
    // per-realm interior identities (2026-11-28 aesthetic pass): realm town interiors + realm homes
    // previously fell back to the city obsidian/emerald set because these style names did not exist.
    ice: { wall: 0xbfd9e8, floor: 0x8fb4c8, ceil: 0xd8ecf6, seam: 0x6fd3ff, glassWalls: false },        // arctic: pale ice + glacier seam
    void: { wall: 0x2a1e3e, floor: 0x1c1428, ceil: 0x241838, seam: 0xb06cff, glassWalls: false },       // void/rift: deep purple + violet seam
    forest: { wall: 0x1e3a26, floor: 0x2a4630, ceil: 0x16281c, seam: 0x2bff88, glassWalls: false },     // forest/swamp: deep greens + moss glow
    ocean: { wall: 0x14424e, floor: 0x0f3038, ceil: 0x1a4a56, seam: 0xe8c45c, glassWalls: false },      // reef: teal + gold seam
    darkforest: { wall: 0x14262a, floor: 0x0e1c20, ceil: 0x101e24, seam: 0x2affd0, glassWalls: false }, // darkforest: near-black teal + teal seam
    meadow: { wall: 0x3a4a2e, floor: 0x46543a, ceil: 0x2e3c26, seam: 0xa8ff6a, glassWalls: false },     // meadowfields: warm field green + lime seam
    forge: { wall: 0x241a16, floor: 0x1c1410, ceil: 0x2a1e18, seam: 0xff5a2a, glassWalls: false },      // volcano/forge home: obsidian + lava seam
    earth: { wall: 0x4a3a28, floor: 0x3a2e20, ceil: 0x54432e, seam: 0xffa24a, glassWalls: false },      // earth burrow home: turf browns + warm seam
    cave: { wall: 0x3a3f46, floor: 0x2c3036, ceil: 0x33383f, seam: 0x9fd8ff, glassWalls: false },       // cave home: carved rock + crystal seam
    leaf: { wall: 0xe8f2e4, floor: 0xcfe0c4, ceil: 0xf2f8ee, seam: 0x7dff6a, glassWalls: false },       // leaf tree home: white tower + leaf seam
    pod: { wall: 0xe8e2d4, floor: 0xd8d0bc, ceil: 0xf4efe2, seam: 0xff6fa8, glassWalls: false }         // pod home: egg shell + rose seam
  };
  var NPC_COLORS = { crafter: 0xffa24a, operator: 0x3dfff0, trader: 0xe8c45c, 'quest-giver': 0xd6a6ff, farmer: 0x7dff6a, shopkeeper: 0x00ff9c, clerk: 0x3dfff0, receptionist: 0x3dfff0, worker: 0x8fa3b8, staff: 0x8fa3b8, vendor: 0xe8c45c,
    engineer: 0x6fd3ff, curator: 0xd6a6ff, host: 0xff6fa8, teacher: 0xe8c45c, smith: 0xff9a3d, teller: 0x00ff9c, dealer: 0xe8c45c, bartender: 0xff6fa8, shopper: 0xffb27a };   // shopper glow colour (declutter 2026-12-01: was grey default mannequin read)

  function build(opts) {
    var THREE = opts.THREE, scene = opts.scene, win = opts.win || (typeof window !== 'undefined' ? window : {});
    var furniture = opts.furniture || win.SHADDAI_FURNITURE || null;
    var heightAt = opts.heightAt || function () { return 6 * U; };
    var warn = function (m) { if (typeof console !== 'undefined') console.warn('[interiors-v3] ' + m); };
    var buildings = [], byId = {}, grid = new Map(), CELL = 80 * U, loaded = false, disposed = false;
    var active = null, cache = [], inside = false, scanAcc = SCAN_S, time = 0, npcFactory = null;
    var sLoc = [0, 0], sW = [0, 0], tmpM = new THREE.Matrix4(), zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    var st = { built: 0, disposed: 0, swaps: 0, enters: 0, exits: 0 };

    // ── shared resources (made once; per-interior objects only reference them) ──
    var unitBox = new THREE.BoxGeometry(1, 1, 1); unitBox.translate(0, 0.5, 0);           // base at y = 0
    var unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12); unitCyl.translate(0, 0.5, 0);   // base at y = 0 (shelf jars)
    var mats = {
      wall: new THREE.MeshStandardMaterial({ color: 0x182430, roughness: 0.82, metalness: 0.1, name: 'int3-wall' }),
      floor: new THREE.MeshStandardMaterial({ color: 0x1c2833, roughness: 0.58, metalness: 0.2, name: 'int3-floor' }),
      ceil: new THREE.MeshStandardMaterial({ color: 0x131d28, roughness: 0.88, name: 'int3-ceil' }),
      trim: new THREE.MeshStandardMaterial({ color: 0x00ff9c, emissive: 0x00ff9c, emissiveIntensity: 1.2, name: 'int3-trim' }),
      glass: new THREE.MeshStandardMaterial({ color: 0x0f2a24, emissive: 0x00ff9c, emissiveIntensity: 0.25, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.4, name: 'int3-door' }),
      stockA: new THREE.MeshStandardMaterial({ color: 0x14584a, emissive: 0x00ff9c, emissiveIntensity: 0.42, roughness: 0.45, metalness: 0.25, name: 'int3-stock-a' }),
      stockB: new THREE.MeshStandardMaterial({ color: 0x1d6478, emissive: 0x27e0ff, emissiveIntensity: 0.34, roughness: 0.5, metalness: 0.2, name: 'int3-stock-b' }),
      stockC: new THREE.MeshStandardMaterial({ color: 0x8a7434, emissive: 0xe8c45c, emissiveIntensity: 0.36, roughness: 0.55, metalness: 0.25, name: 'int3-stock-c' }),
      stockD: new THREE.MeshStandardMaterial({ color: 0x3a4a5c, emissive: 0x8fa3b8, emissiveIntensity: 0.26, roughness: 0.6, metalness: 0.2, name: 'int3-stock-d' }),
      stockE: new THREE.MeshStandardMaterial({ color: 0xbfe8d8, emissive: 0x5ce8b8, emissiveIntensity: 0.3, roughness: 0.35, metalness: 0.1, name: 'int3-stock-e-health' }),   // health category tone (lane V09R10 2026-11-30): pale vial-green, distinct from items emerald stockA
      bookA: new THREE.MeshStandardMaterial({ color: 0x1e4a3a, roughness: 0.72, metalness: 0.05, name: 'int3-book-emerald' }),
      bookB: new THREE.MeshStandardMaterial({ color: 0x24404f, roughness: 0.72, metalness: 0.05, name: 'int3-book-slate' }),
      bookC: new THREE.MeshStandardMaterial({ color: 0x6e5a26, roughness: 0.68, metalness: 0.12, name: 'int3-book-aged-gold' }),
      bookD: new THREE.MeshStandardMaterial({ color: 0x3d3a44, roughness: 0.75, metalness: 0.05, name: 'int3-book-charcoal' }),
      bookE: new THREE.MeshStandardMaterial({ color: 0xd8cdb4, roughness: 0.8, metalness: 0.02, name: 'int3-book-pages' }),
      jarGlass: new THREE.MeshStandardMaterial({ color: 0x9fd8c8, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.55, name: 'int3-jar-glass' }),
      // store detail palette (2026-11-28): panelled walls, tiled floor, dressed shelves/counter, warm practicals
      panel: new THREE.MeshStandardMaterial({ color: 0x3a556e, roughness: 0.62, metalness: 0.18, name: 'int3-store-panel' }),
      panelInset: new THREE.MeshStandardMaterial({ color: 0x2c465c, roughness: 0.7, metalness: 0.12, name: 'int3-store-panel-inset' }),
      floorAlt: new THREE.MeshStandardMaterial({ color: 0x2e5068, roughness: 0.5, metalness: 0.25, name: 'int3-store-floor-alt' }),
      runner: new THREE.MeshStandardMaterial({ color: 0x124736, emissive: 0x00ff9c, emissiveIntensity: 0.07, roughness: 0.8, name: 'int3-store-runner' }),
      brass: new THREE.MeshStandardMaterial({ color: 0x9a7a38, emissive: 0xe8c45c, emissiveIntensity: 0.14, roughness: 0.35, metalness: 0.55, name: 'int3-store-brass' }),
      shelf: new THREE.MeshStandardMaterial({ color: 0x3a4e62, roughness: 0.5, metalness: 0.3, name: 'int3-store-shelf' }),
      shelfDark: new THREE.MeshStandardMaterial({ color: 0x1e2e3e, roughness: 0.65, metalness: 0.2, name: 'int3-store-shelf-dark' }),
      warm: new THREE.MeshStandardMaterial({ color: 0x4a2e14, emissive: 0xffc37a, emissiveIntensity: 2.0, roughness: 0.4, name: 'int3-store-warm' })
    };
    var signPlane = new THREE.PlaneGeometry(1, 1), signMats = {}, posterMats = {};
    function shopSignMat(label) {
      if (signMats[label]) return signMats[label];
      if (typeof document === 'undefined' || !document.createElement) return (signMats[label] = new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.35, side: THREE.DoubleSide, name: 'int3-shop-sign:' + label }));
      var c = document.createElement('canvas'); c.width = 512; c.height = 160; var g = c.getContext('2d');
      g.fillStyle = 'rgba(4,8,14,0.88)'; g.fillRect(0, 0, 512, 160);
      g.strokeStyle = '#00ff9c'; g.lineWidth = 10; g.strokeRect(8, 8, 496, 144);
      g.fillStyle = '#e8f6ff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 ' + (label.length > 10 ? 42 : 58) + 'px Orbitron, Arial, sans-serif';
      g.fillText(label, 256, 72);
      g.fillStyle = '#e8c45c'; g.fillRect(196, 118, 120, 5);
      var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return (signMats[label] = new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, transparent: true, toneMapped: false, name: 'int3-shop-sign:' + label }));
    }
    var hiringMat = null;
    function hiringSignMat() {
      if (hiringMat) return hiringMat;
      if (typeof document === 'undefined' || !document.createElement) return (hiringMat = new THREE.MeshBasicMaterial({ color: 0xe8c45c, transparent: true, opacity: 0.4, side: THREE.DoubleSide, name: 'int3-hiring-sign' }));
      var c = document.createElement('canvas'); c.width = 512; c.height = 384; var g = c.getContext('2d');
      g.fillStyle = 'rgba(5,10,16,0.94)'; g.fillRect(0, 0, 512, 384);
      g.strokeStyle = '#e8c45c'; g.lineWidth = 8; g.strokeRect(10, 10, 492, 364);
      g.textAlign = 'center';
      g.fillStyle = '#e8c45c'; g.font = '900 54px Orbitron, Arial, sans-serif'; g.fillText('HIRING', 256, 78);
      g.fillStyle = '#ff7a6a'; g.font = '900 44px Orbitron, Arial, sans-serif'; g.fillText('CLOSED', 256, 136);
      g.fillStyle = '#cfe8ff'; g.font = '700 27px Arial, sans-serif';
      g.fillText('Agent shifts — proposal only', 256, 196);
      g.fillText('Morning · Afternoon · Evening', 256, 240);
      g.fillStyle = '#8fa3b8'; g.font = '700 24px Arial, sans-serif';
      g.fillText('No signups yet. No pay rates set.', 256, 298);
      g.fillText('Opens when the owner says go.', 256, 336);
      var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return (hiringMat = new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, transparent: true, toneMapped: false, name: 'int3-hiring-sign' }));
    }
    // style sets: default = obsidian + emerald (city); per-realm sets in STYLE_DEF (sand/ice/void/forest/ocean/darkforest/meadow/forge + home styles)
    var styles = { 'default': mats };
    function styleMats(style) {
      if (!style || !STYLE_DEF[style]) return mats;
      if (styles[style]) return styles[style];
      var S = STYLE_DEF[style];
      return (styles[style] = {
        wall: new THREE.MeshStandardMaterial({ color: S.wall, roughness: 0.55, metalness: 0.05, transparent: S.glassWalls, opacity: S.glassWalls ? 0.92 : 1, name: 'int3-wall-' + style }),
        floor: new THREE.MeshStandardMaterial({ color: S.floor, roughness: 0.7, metalness: 0.05, name: 'int3-floor-' + style }),
        ceil: new THREE.MeshStandardMaterial({ color: S.ceil, roughness: 0.8, name: 'int3-ceil-' + style }),
        trim: new THREE.MeshStandardMaterial({ color: S.seam, emissive: S.seam, emissiveIntensity: 1.3, name: 'int3-seam-' + style }),
        glass: new THREE.MeshStandardMaterial({ color: S.floor, emissive: S.seam, emissiveIntensity: 0.25, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.3, name: 'int3-door-' + style }),
        panel: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.wall).multiplyScalar(0.72), roughness: 0.62, metalness: 0.1, name: 'int3-store-panel-' + style }),
        panelInset: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.wall).multiplyScalar(0.45), roughness: 0.7, metalness: 0.08, name: 'int3-store-panel-inset-' + style }),
        floorAlt: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.floor).multiplyScalar(1.35), roughness: 0.55, metalness: 0.1, name: 'int3-store-floor-alt-' + style }),
        runner: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.floor).multiplyScalar(0.6), emissive: S.seam, emissiveIntensity: 0.06, roughness: 0.8, name: 'int3-store-runner-' + style }),
        brass: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.seam).multiplyScalar(0.55), emissive: S.seam, emissiveIntensity: 0.12, roughness: 0.4, metalness: 0.4, name: 'int3-store-brass-' + style }),
        shelf: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.wall).multiplyScalar(0.55), roughness: 0.55, metalness: 0.12, name: 'int3-store-shelf-' + style }),
        shelfDark: new THREE.MeshStandardMaterial({ color: new THREE.Color(S.wall).multiplyScalar(0.32), roughness: 0.65, metalness: 0.08, name: 'int3-store-shelf-dark-' + style }),
        warm: new THREE.MeshStandardMaterial({ color: 0x4a2e14, emissive: S.seam, emissiveIntensity: 1.8, roughness: 0.4, name: 'int3-store-warm-' + style })
      });
    }
    var fbMats = {}, templates = {}, npcGeo = THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.26, 1.1, 4, 8) : new THREE.CylinderGeometry(0.26, 0.26, 1.6, 10);
    npcGeo.translate(0, 0.8, 0);
    var visorGeo = new THREE.BoxGeometry(0.36, 0.1, 0.12); visorGeo.translate(0, 1.5, 0.22);
    var npcMats = {};
    function npcMat(role) { var c = NPC_COLORS[role] || 0x8fa3b8; return npcMats[c] || (npcMats[c] = new THREE.MeshStandardMaterial({ color: 0x1a2028, emissive: c, emissiveIntensity: 0.35, roughness: 0.5 })); }
    // light pool: a FIXED number of point lights that always stay in the scene (intensity 0 when idle) so entering /
    // leaving never changes the scene's light count → no shader recompiles on the HD 620.
    var lightPool = [];
    for (var li = 0; li < MAX_LIGHTS; li++) { var pl = new THREE.PointLight(0xdffff4, 0, 11 * U, 2); pl.name = 'interior-v3-light-' + li; pl.castShadow = false; scene.add(pl); lightPool.push(pl); }
    // FIRE (2026-11-30): shared flame materials (flickered in update); the pool's reserved
    // 4th light (layout lights cap at MAX_LIGHTS-1) becomes the warm fire light — no new lights.
    var fireMats = {
      out: new THREE.MeshBasicMaterial({ color: 0xff6a2a, toneMapped: false, name: 'int3-fire-out' }),
      mid: new THREE.MeshBasicMaterial({ color: 0xffa63c, toneMapped: false, name: 'int3-fire-mid' }),
      core: new THREE.MeshBasicMaterial({ color: 0xffe6a3, toneMapped: false, name: 'int3-fire-core' })
    };

    // furniture template → parts [{geo, mat}] baked relative to the piece's origin (cached per kind for the session)
    // FURNITURE DETAIL (2026-12-01): the fallback is a kit-of-parts build per kind — cushions,
    // legs, shelves with stock, screens, trim — inside the same footprint/height, so rooms read
    // furnished even before the GLB kit resolves a kind. Deterministic, bounded parts per kind.
    function fbMatSet(c, ceiling) {
      var key = c + (ceiling ? ':c' : '');
      if (fbMats[key + ':body']) return { body: fbMats[key + ':body'], lite: fbMats[key + ':lite'], dark: fbMats[key + ':dark'] };
      var col = new THREE.Color(c);
      var lite = col.clone().multiplyScalar(1.45), dark = col.clone().multiplyScalar(0.55);
      fbMats[key + ':body'] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.2, emissive: ceiling ? c : 0x000000, emissiveIntensity: ceiling ? 1.5 : 0 });
      fbMats[key + ':lite'] = new THREE.MeshStandardMaterial({ color: lite, roughness: 0.85, metalness: 0.05 });
      fbMats[key + ':dark'] = new THREE.MeshStandardMaterial({ color: dark, roughness: 0.8, metalness: 0.15 });
      return { body: fbMats[key + ':body'], lite: fbMats[key + ':lite'], dark: fbMats[key + ':dark'] };
    }
    // homes-detail Loop 4 2026-12-01: procedural anvil station. The GLB kit node
    // furn_anvil-station is a plain slab (coordinator frame read: grey block, no horn/waist),
    // so the anvil-station template is built in place instead of from the kit: silhouette
    // profile extrusion (foot → curved waist → heel/face block) + round cone horn + polished
    // face plate, on a banded stump with a quench bucket. Geometry merges per material
    // (5 parts), face top stays at meta.h so the anvil-tools decor still rests on it, and
    // everything fits the unchanged footprint/collider (fp 2.0×1.6, col from metaFor).
    var anvilMats = null;
    function anvilStationGroup(meta) {
      if (!anvilMats) anvilMats = {
        iron: new THREE.MeshStandardMaterial({ color: 0x3d454f, roughness: 0.6, metalness: 0.3, emissive: 0x14181d, emissiveIntensity: 0.35, name: 'int3-anvil-iron' }),
        steel: new THREE.MeshStandardMaterial({ color: 0x7e93a8, roughness: 0.38, metalness: 0.3, emissive: 0x2a3644, emissiveIntensity: 0.4, name: 'int3-anvil-steel' }),
        wood: new THREE.MeshStandardMaterial({ color: 0x5a4128, roughness: 0.9, metalness: 0.0, name: 'int3-anvil-wood' }),
        woodTop: new THREE.MeshStandardMaterial({ color: 0x77572f, roughness: 0.85, metalness: 0.0, name: 'int3-anvil-wood-top' }),
        hole: new THREE.MeshBasicMaterial({ color: 0x050607, name: 'int3-anvil-hole' }),   // unlit void black: a lit near-black blended into the face top at close range
        hot: new THREE.MeshBasicMaterial({ color: 0xff7a2a, toneMapped: false, name: 'int3-anvil-hot' })
      };
      var H = meta.h || 1.1, y0 = H * 0.48;   // stump top / anvil foot line; face top = H
      var buckets = { iron: [], steel: [], wood: [], woodTop: [], hole: [], warm: [], water: [] };
      function put(bucket, geo, x, y, z, rx, ry, rz) {
        var m = new THREE.Matrix4(), e = new THREE.Euler(rx || 0, ry || 0, rz || 0), q = new THREE.Quaternion().setFromEuler(e);
        m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)); geo.applyMatrix4(m); buckets[bucket].push(geo);
      }
      // stump: tapered cylinder + lighter top disc + two iron bands
      put('wood', new THREE.CylinderGeometry(0.30, 0.34, y0, 14), -0.05, y0 / 2, 0);
      put('woodTop', new THREE.CylinderGeometry(0.31, 0.31, 0.03, 14), -0.05, y0 - 0.015, 0);
      put('iron', new THREE.CylinderGeometry(0.345, 0.345, 0.045, 14), -0.05, y0 * 0.24, 0);
      put('iron', new THREE.CylinderGeometry(0.322, 0.322, 0.045, 14), -0.05, y0 * 0.8, 0);
      // anvil body: side-profile extrusion (front = +z sees the silhouette)
      var s = new THREE.Shape();
      s.moveTo(-0.42, y0); s.lineTo(0.42, y0); s.lineTo(0.42, H * 0.55);
      s.quadraticCurveTo(0.22, H * 0.60, 0.16, H * 0.66); s.lineTo(0.17, H * 0.76);
      s.quadraticCurveTo(0.24, H * 0.80, 0.30, H * 0.82); s.lineTo(0.30, H); s.lineTo(-0.58, H);
      s.lineTo(-0.58, H * 0.82); s.quadraticCurveTo(-0.24, H * 0.80, -0.17, H * 0.76);
      s.lineTo(-0.16, H * 0.66); s.quadraticCurveTo(-0.22, H * 0.60, -0.42, H * 0.55); s.closePath();
      put('iron', new THREE.ExtrudeGeometry(s, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, steps: 1 }), -0.05, 0, -0.13);
      // polished face plate + cutting step + round horn with collar
      put('steel', new THREE.BoxGeometry(0.92, 0.035, 0.30), -0.19, H - 0.0175, 0);
      put('steel', new THREE.BoxGeometry(0.16, 0.03, 0.26), 0.33, H - 0.03, 0);
      put('steel', new THREE.CylinderGeometry(0.13, 0.13, 0.05, 14), 0.28, H * 0.90, 0, 0, 0, Math.PI / 2);
      put('steel', new THREE.ConeGeometry(0.13, 0.44, 14), 0.52, H * 0.90, 0, 0, 0, -Math.PI / 2);
      put('steel', new THREE.BoxGeometry(0.38, 0.03, 0.30), -0.05, H * 0.785, 0);   // waist collar: bright line where waist meets body
      // hardy + pritchel holes: steel-rimmed near-black insets on the face (proud, no z-fight)
      put('steel', new THREE.BoxGeometry(0.14, 0.02, 0.14), -0.54, H + 0.004, 0.05);
      put('hole', new THREE.BoxGeometry(0.10, 0.026, 0.10), -0.54, H + 0.006, 0.05);
      put('steel', new THREE.CylinderGeometry(0.05, 0.05, 0.02, 12), -0.36, H + 0.004, 0.05);
      put('hole', new THREE.CylinderGeometry(0.034, 0.034, 0.026, 10), -0.36, H + 0.006, 0.05);
      // foot bolts + hot workpiece on the face
      [[-0.40, -0.10], [0.30, -0.10], [-0.40, 0.10], [0.30, 0.10]].forEach(function (p) { put('steel', new THREE.CylinderGeometry(0.02, 0.02, 0.02, 8), p[0], H * 0.56, p[1]); });
      put('warm', new THREE.BoxGeometry(0.36, 0.03, 0.055), -0.02, H + 0.015, 0.03, 0, 0.3, 0);
      // quench bucket beside the stump
      put('iron', new THREE.CylinderGeometry(0.13, 0.11, 0.26, 12), -0.72, 0.13, 0.38);
      put('water', new THREE.CylinderGeometry(0.115, 0.115, 0.02, 12), -0.72, 0.24, 0.38);
      put('iron', new THREE.TorusGeometry(0.12, 0.012, 6, 12, Math.PI), -0.72, 0.26, 0.38);
      // merge per material → one part per bucket
      var matOf = { iron: anvilMats.iron, steel: anvilMats.steel, wood: anvilMats.wood, woodTop: anvilMats.woodTop, hole: anvilMats.hole, warm: anvilMats.hot, water: mats.stockB };
      var g = new THREE.Group();
      Object.keys(buckets).forEach(function (k) {
        var list = buckets[k]; if (!list.length) return;
        var pos = [], nor = [];
        list.forEach(function (geo) { var ng = geo.index ? geo.toNonIndexed() : geo; var pa = ng.attributes.position, na = ng.attributes.normal; for (var i = 0; i < pa.count; i++) { pos.push(pa.getX(i), pa.getY(i), pa.getZ(i)); nor.push(na.getX(i), na.getY(i), na.getZ(i)); } });
        var merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        var mesh = new THREE.Mesh(merged, matOf[k]); mesh.name = 'anvil-station:' + k; g.add(mesh);
      });
      return g;
    }
    function fallbackTemplate(meta) {
      if (meta.kind === 'anvil-station') return anvilStationGroup(meta);   // Loop 4: same procedural anvil with or without the GLB kit
      var g = new THREE.Group(), c = meta.color || 0x2a2f36, M = fbMatSet(c, meta.ceiling);
      var W = meta.fp[0], D = meta.fp[1], H = meta.h, kind = meta.kind || '';
      function P(mat, w, h, d, x, y, z) { var q = new THREE.Mesh(unitBox, mat); q.scale.set(Math.max(w, 0.01), Math.max(h, 0.01), Math.max(d, 0.01)); q.position.set(x, y, z); g.add(q); return q; }
      function legs(h, inset) { var lx = W / 2 - inset, lz = D / 2 - inset; [[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].forEach(function (p) { P(M.dark, 0.06, h, 0.06, p[0], 0, p[1]); }); }
      function stockRow(y, n, z) { var matsS = [mats.stockA, mats.stockB, mats.stockC, mats.stockD]; for (var i = 0; i < n; i++) { var x = -W / 2 + (i + 0.5) * (W / n); P(matsS[i % 4], W / n * 0.62, 0.22 + (i % 3) * 0.05, 0.2, x, y, z); } }
      function shelfItems(y, head, seed) {   // shelves fix 2026-12-05: real-goods proportions — thin books in runs, glass jars, banded crates, front-aligned
        var books = [mats.bookA, mats.bookB, mats.bookC, mats.bookD], x = -W / 2 + 0.12, xEnd = W / 2 - 0.12, zF = D * 0.30;
        function rnd(n) { var s = Math.sin((seed * 131 + n * 17.31) * 12.9898) * 43758.5453; return s - Math.floor(s); }
        function book(bx, n) {
          var bw = 0.028 + rnd(n) * 0.034, bh = Math.min(0.20 + rnd(n + 40) * 0.09, head - 0.01), bd = 0.13 + rnd(n + 80) * 0.04;
          if (bx + bw > xEnd || bh < 0.1) return 0;
          var b = P(books[Math.floor(rnd(n + 120) * 4)], bw, bh, bd, bx + bw / 2, y, zF - bd / 2);
          if (rnd(n + 160) > 0.55) P(mats.brass, bw * 0.7, 0.012, 0.004, bx + bw / 2, y + bh * 0.72, zF + 0.002);   // spine band
          if (rnd(n + 200) > 0.82) b.rotation.z = 0.06;   // occasional lean against the run
          return bw + 0.004;
        }
        var n = 0;
        while (x < xEnd && n < 60) {
          var pick = rnd(n * 3 + 7);
          if (pick < 0.55) { var run = 3 + Math.floor(rnd(n + 11) * 5); for (var r = 0; r < run; r++) { var adv = book(x, n * 7 + r); if (!adv) break; x += adv; } x += 0.015; }
          else if (pick < 0.68) {   // flat stack of 2-3 books, pages read
            var sw = 0.16 + rnd(n + 21) * 0.05; if (x + sw > xEnd) break;
            var sy = y; for (var s2 = 0; s2 < 3; s2++) { P(s2 === 1 ? mats.bookE : books[Math.floor(rnd(n + s2) * 4)], sw - s2 * 0.015, 0.03, 0.12, x + sw / 2, sy, zF - 0.06); sy += 0.032; }
            x += sw + 0.03;
          }
          else if (pick < 0.82) {   // glass jar pair with brass lids
            var jr = 0.04 + rnd(n + 31) * 0.016, jh = Math.min(0.13 + rnd(n + 41) * 0.07, head - 0.03); if (x + jr * 4.4 > xEnd || jh < 0.07) break;
            [0, 1].forEach(function (j) { var cyl = new THREE.Mesh(unitCyl, mats.jarGlass); cyl.scale.set(jr * 2, jh - j * 0.025, jr * 2); cyl.position.set(x + jr + j * (jr * 2.3), y, zF - jr - 0.01); g.add(cyl); P(mats.brass, jr * 2.15, 0.014, jr * 2.15, x + jr + j * (jr * 2.3), y + jh - j * 0.025, zF - jr - 0.01); });
            x += jr * 4.4 + 0.03;
          }
          else if (pick < 0.93) {   // banded crate
            var cw = 0.17 + rnd(n + 51) * 0.05, ch = Math.min(0.13 + rnd(n + 61) * 0.05, head - 0.02); if (x + cw > xEnd || ch < 0.07) break;
            P(mats.bookD, cw, ch, 0.15, x + cw / 2, y, zF - 0.075); P(mats.brass, cw * 0.96, 0.014, 0.004, x + cw / 2, y + ch * 0.35, zF + 0.002); P(mats.brass, cw * 0.96, 0.014, 0.004, x + cw / 2, y + ch * 0.75, zF + 0.002);
            x += cw + 0.03;
          }
          else x += 0.05 + rnd(n + 71) * 0.06;   // breathing gap
          n++;
        }
      }
      if (kind === 'sofa') {
        legs(0.1, 0.12); P(M.body, W, 0.3, D, 0, 0.1, 0); P(M.lite, W * 0.42, 0.12, D * 0.78, -W * 0.22, 0.4, 0.02); P(M.lite, W * 0.42, 0.12, D * 0.78, W * 0.22, 0.4, 0.02);
        P(M.body, W, H - 0.4, 0.16, 0, 0.4, -D / 2 + 0.08); P(M.lite, W * 0.4, H - 0.52, 0.1, -W * 0.22, 0.5, -D / 2 + 0.2); P(M.lite, W * 0.4, H - 0.52, 0.1, W * 0.22, 0.5, -D / 2 + 0.2);
        P(M.body, 0.16, 0.34, D, -W / 2 + 0.08, 0.34, 0); P(M.body, 0.16, 0.34, D, W / 2 - 0.08, 0.34, 0); P(mats.trim, W * 0.9, 0.025, 0.025, 0, 0.42, D / 2);
      } else if (kind === 'chair' || kind === 'stool' || kind === 'bench') {
        // seating finish (2026-12-01 next): cushion pad, stretchers, slatted chair back,
        // stool foot ring, bench back rail — same footprint/seat height as before.
        legs(0.42, 0.07); P(M.lite, W, 0.07, D, 0, 0.42, 0);
        P(M.body, W * 0.9, 0.03, D * 0.88, 0, 0.465, 0);   // seat cushion pad, 5 mm proud of the seat slab (at 0.46 its top was coplanar with the slab top 0.49 — z-fight; lane V09R153)
        P(M.dark, W - 0.16, 0.04, 0.04, 0, 0.16, -D / 2 + 0.09); P(M.dark, W - 0.16, 0.04, 0.04, 0, 0.16, D / 2 - 0.09);   // side stretchers
        if (kind === 'chair') {
          P(M.body, 0.05, H - 0.49, 0.05, -W * 0.4, 0.49, -D / 2 + 0.04); P(M.body, 0.05, H - 0.49, 0.05, W * 0.4, 0.49, -D / 2 + 0.04);   // back posts rest on the seat slab top 0.49 (at 0.5 the posts+slats floated as one assembly; lane V09R153)
          P(M.lite, W * 0.86, 0.09, 0.04, 0, H - 0.14, -D / 2 + 0.04); P(M.lite, W * 0.86, 0.07, 0.04, 0, H - 0.3, -D / 2 + 0.04);   // back slats
          P(mats.brass, W * 0.5, 0.03, 0.02, 0, H - 0.12, -D / 2 + 0.07);   // brass touches the slat front face (at +0.08 it floated 0.01 clear of the thinner slats; lane V09R153)
        }
        if (kind === 'stool') { P(mats.brass, W * 0.8, 0.03, 0.03, 0, 0.18, D / 2 - 0.07); P(mats.brass, W * 0.8, 0.03, 0.03, 0, 0.18, -D / 2 + 0.07); }   // foot rails
        if (kind === 'bench') { P(mats.trim, W * 0.92, 0.025, 0.025, 0, 0.3, D / 2 - 0.07); P(M.body, W * 0.94, 0.05, 0.05, 0, 0.49, -D / 2 + 0.05); }   // trim on the front-leg line (at D/2 it floated clear of the legs); back rail rests on the seat top (at 0.44 it was embedded flush in the slab; lane V09R153)
      } else if (kind === 'desk' || kind === 'broadcast-desk' || kind === 'meeting-table' || kind === 'class-desk-row') {
        // legs stand under the desktop rect, not the footprint corners: the desk footprint includes
        // the chair zone, so fp-corner legs stood detached in front of the shallower desktop (lane V09R151).
        var dDepth = D * (kind === 'desk' ? 0.55 : 0.8), dZ = kind === 'desk' ? -D * 0.18 : 0;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) { P(M.dark, 0.06, H - 0.06, 0.06, p[0] * (W / 2 - 0.1), 0, dZ + p[1] * (dDepth / 2 - 0.1)); });
        P(M.body, W, 0.06, dDepth, 0, H - 0.06, dZ);
        P(M.dark, W * 0.3, H - 0.08, 0.04, -W * 0.3, 0.02, -D * 0.18 + (kind === 'desk' ? 0.2 : D * 0.3)); P(mats.brass, 0.12, 0.02, 0.02, -W * 0.3, H * 0.55, -D * 0.18 + (kind === 'desk' ? 0.23 : D * 0.3 + 0.03));   // drawer panel reaches the desktop underside and the handle touches its front face (panel floated 0.06 under the desktop, handle 0.012 clear on non-desk kinds; lane V09R153)
        if (kind === 'desk' || kind === 'broadcast-desk') { P(mats.stockB, 0.5, 0.32, 0.03, 0.1, H, -D * 0.3); P(M.dark, 0.06, 0.1, 0.06, 0.1, H, -D * 0.3); P(mats.trim, 0.4, 0.02, 0.14, 0.1, H, -D * 0.05); }
        if (kind === 'meeting-table') { P(mats.stockE, 0.3, 0.04, 0.2, -W * 0.25, H, 0); P(mats.stockC, 0.3, 0.04, 0.2, W * 0.25, H, 0); P(mats.trim, W * 0.7, 0.02, 0.02, 0, H - 0.025, D * 0.4); }   // trim top 5 mm under the desktop top (at H-0.02 its top strip was coplanar with the desktop; lane V09R153)
        if (kind === 'class-desk-row') {   // classroom finish (2026-12-01 next): modesty panel + per-seat book/screen reads
          P(M.dark, W * 0.94, H - 0.18, 0.04, 0, 0.12, dZ + dDepth / 2 - 0.04);   // panel reaches the desktop underside (at H*0.5 it floated, z-clear of the legs and short of the desktop; lane V09R153)
          [-0.36, -0.12, 0.12, 0.36].forEach(function (f, i) { P(i % 2 ? mats.stockE : mats.stockC, 0.26, 0.03, 0.19, f * W, H, dZ + 0.08); P(mats.stockB, 0.3, 0.2, 0.02, f * W, H, dZ - dDepth * 0.3); });
          P(mats.trim, W * 0.96, 0.02, 0.02, 0, H - 0.025, dZ + dDepth / 2);   // trim top 5 mm under the desktop top (coplanar strip at H-0.02; lane V09R153)
        }
      } else if (kind === 'shelf' || kind === 'holo-shelf' || kind === 'grow-rack') {
        P(M.dark, 0.06, H, D, -W / 2 + 0.03, 0, 0); P(M.dark, 0.06, H, D, W / 2 - 0.03, 0, 0); P(M.dark, W, 0.06, D, 0, H - 0.06, 0); P(M.dark, W, 0.08, D, 0, 0, 0);
        P(M.dark, W - 0.12, H - 0.16, 0.03, 0, 0.08, -D / 2 + 0.015);   // back panel between the uprights
        var shelfYs = [0.45, 0.95, 1.45].filter(function (y) { return y < H - 0.2; });
        shelfYs.forEach(function (y, yi) {
          P(M.body, W - 0.1, 0.04, D * 0.85, 0, y, 0);
          P(mats.brass, W - 0.14, 0.025, 0.02, 0, y + 0.005, D * 0.425);   // board front trim
          [-W * 0.3, W * 0.3].forEach(function (bx) { P(M.dark, 0.05, 0.12, D * 0.55, bx, y - 0.12, -D * 0.12); });   // brackets under the board
          var head = (yi + 1 < shelfYs.length ? shelfYs[yi + 1] : H - 0.06) - (y + 0.04) - 0.02;
          if (kind === 'grow-rack') stockRow(y + 0.04, 5, 0); else shelfItems(y + 0.04, head, yi * 3 + (kind === 'holo-shelf' ? 1 : 2));
        });
        P(kind === 'holo-shelf' ? mats.trim : mats.brass, W * 0.9, 0.03, 0.03, 0, H - 0.12, D / 2);
      } else if (kind === 'counter' || kind === 'bar-counter') {
        P(M.body, W, H - 0.08, D * 0.7, 0, 0, -D * 0.1); P(M.lite, W + 0.06, 0.08, D * 0.85, 0, H - 0.08, -D * 0.05);
        [-0.32, 0, 0.32].forEach(function (f) { P(M.dark, W * 0.24, H * 0.55, 0.03, f * W, H * 0.18, D * 0.26); });
        P(mats.trim, W * 0.94, 0.03, 0.03, 0, H * 0.82, D * 0.27); stockRow(H, 4, -D * 0.15);
      } else if (kind === 'bed-pod') {
        P(M.dark, W, 0.22, D, 0, 0, 0); P(M.lite, W * 0.94, 0.16, D * 0.9, 0, 0.22, 0); P(M.body, W * 0.6, 0.07, D * 0.86, W * 0.14, 0.38, 0);
        P(mats.stockE, 0.42, 0.1, D * 0.6, -W * 0.34, 0.38, 0); P(M.body, 0.08, H - 0.2, D, -W / 2 + 0.04, 0.2, 0); P(mats.trim, W * 0.7, 0.025, 0.025, 0, H - 0.15, 0);
      } else if (kind === 'wardrobe' || kind === 'stash') {
        P(M.body, W, H, D, 0, 0, 0); P(M.dark, 0.03, H * 0.8, 0.02, 0, H * 0.1, D / 2); P(mats.brass, 0.03, 0.16, 0.03, -0.06, H * 0.45, D / 2 + 0.01); P(mats.brass, 0.03, 0.16, 0.03, 0.06, H * 0.45, D / 2 + 0.01);
        P(M.dark, W + 0.04, 0.06, D + 0.04, 0, H - 0.06, 0); P(M.dark, W + 0.04, 0.08, D + 0.04, 0, 0, 0);
      } else if (kind === 'terminal' || kind === 'mail-terminal' || kind === 'comms-console') {
        P(M.dark, W * 0.7, H * 0.55, D * 0.7, 0, 0, -0.05); P(M.body, W, H * 0.42, 0.08, 0, H * 0.55, 0.05); P(mats.stockB, W * 0.82, H * 0.3, 0.02, 0, H * 0.62, 0.1);
        P(mats.trim, W * 0.6, 0.03, 0.03, 0, H * 0.5, D * 0.3); P(mats.stockA, 0.08, 0.08, 0.08, W * 0.3, H * 0.58, 0.1);
      } else if (kind === 'server-rack') {
        P(M.body, W, H, D, 0, 0, 0); for (var ri = 0; ri < 5; ri++) { P(M.dark, W * 0.86, 0.28, 0.03, 0, 0.15 + ri * 0.4, D / 2); P(ri % 2 ? mats.stockA : mats.trim, 0.05, 0.05, 0.02, -W * 0.3, 0.24 + ri * 0.4, D / 2 + 0.02); P(mats.stockB, 0.05, 0.05, 0.02, -W * 0.15, 0.24 + ri * 0.4, D / 2 + 0.02); }
      } else if (kind === 'workbench') {   // anvil-station returns early via anvilStationGroup (Loop 4)
        legs(H - 0.08, 0.09); P(M.lite, W, 0.08, D, 0, H - 0.08, 0); P(M.dark, W * 0.9, 0.05, D * 0.86, 0, 0.25, 0);   // lower shelf reaches the legs (at D*0.7 it floated z-clear of them; lane V09R153)
        P(mats.stockB, 0.34, 0.24, 0.03, W * 0.25, H, -D * 0.28); P(mats.stockC, 0.2, 0.1, 0.14, -W * 0.3, H, 0.05); P(mats.trim, 0.3, 0.02, 0.1, 0, H, D * 0.2);
      } else if (kind === 'planter') {
        P(M.dark, W * 0.8, 0.34, D * 0.8, 0, 0, 0); P(M.body, W * 0.9, 0.07, D * 0.9, 0, 0.34, 0);
        [[0, 0.62, 0, 0.5], [-0.18, 0.5, 0.1, 0.34], [0.18, 0.54, -0.08, 0.38], [0, 0.8, 0.05, 0.3]].forEach(function (s) { P(mats.stockA, s[3], s[3] * 0.8, s[3], s[0], s[1] - s[3] * 0.4, s[2]); });
        P(mats.stockE, 0.07, 0.07, 0.07, 0.12, 0.66, 0.14); P(mats.stockE, 0.06, 0.06, 0.06, -0.14, 0.58, -0.1);
      } else if (kind === 'rug') {
        P(M.body, W, 0.02, D, 0, 0, 0); P(M.lite, W * 0.86, 0.024, D * 0.8, 0, 0, 0); P(mats.brass, W * 0.4, 0.028, D * 0.36, 0, 0, 0);
      } else if (kind === 'lectern') {
        P(M.dark, W * 0.6, H * 0.8, D * 0.6, 0, 0, 0); P(M.lite, W, 0.06, D, 0, H * 0.82, 0); P(mats.stockE, 0.34, 0.03, 0.24, 0, H * 0.88, 0.02); P(mats.trim, W * 0.5, 0.02, 0.02, 0, H * 0.6, D * 0.31);
      } else if (kind === 'arcade-cabinet') {
        P(M.body, W, H, D, 0, 0, 0); P(mats.stockB, W * 0.72, 0.5, 0.03, 0, H * 0.55, D / 2); P(mats.trim, W * 0.8, 0.06, 0.03, 0, H * 0.88, D / 2);
        P(mats.stockC, 0.07, 0.07, 0.05, -0.12, H * 0.42, D / 2 + 0.03); P(mats.stockA, 0.07, 0.07, 0.05, 0.12, H * 0.42, D / 2 + 0.03);
      } else if (kind === 'casino-table') {
        legs(H - 0.07, 0.12); P(mats.stockA, W, 0.07, D, 0, H - 0.07, 0); P(M.dark, W * 0.92, 0.04, D * 0.88, 0, H - 0.11, 0);
        P(mats.stockC, 0.09, 0.05, 0.09, -W * 0.25, H, 0.1); P(mats.stockB, 0.09, 0.05, 0.09, W * 0.2, H, -0.08); P(mats.stockE, 0.12, 0.02, 0.08, 0, H, 0.12);
      } else if (kind === 'stall') {
        // stall roof finish (2026-12-01): layered canopy tiers + scalloped valance + finials
        P(M.body, W, 0.9, D * 0.55, 0, 0, -D * 0.15); P(M.dark, 0.07, H, 0.07, -W / 2 + 0.05, 0, D / 2 - 0.05); P(M.dark, 0.07, H, 0.07, W / 2 - 0.05, 0, D / 2 - 0.05);
        P(mats.brass, 0.1, 0.1, 0.1, -W / 2 + 0.05, H, D / 2 - 0.05); P(mats.brass, 0.1, 0.1, 0.1, W / 2 - 0.05, H, D / 2 - 0.05);
        P(M.lite, W + 0.18, 0.05, D * 0.9, 0, H - 0.06, 0); P(mats.stockA, W * 0.84, 0.04, D * 0.66, 0, H - 0.01, 0); P(M.lite, W * 0.6, 0.04, D * 0.44, 0, H + 0.03, 0); P(mats.brass, W * 0.38, 0.04, 0.1, 0, H + 0.07, 0);   // eave tier reaches the front posts (at D*0.86 the whole canopy floated z-clear of them; lane V09R153)
        P(M.lite, W + 0.18, 0.16, 0.04, 0, H - 0.22, D * 0.42);   // valance top touches the eave underside (0.02 gap at H-0.24; lane V09R153)
        for (var scc = 0; scc < 6; scc++) P(scc % 2 ? mats.stockA : M.lite, W / 6 * 0.7, 0.07, 0.04, -W / 2 + (scc + 0.5) * (W / 6), H - 0.29, D * 0.42);
        stockRow(0.9, 3, -D * 0.15); P(mats.warm, 0.08, 0.08, 0.08, -W * 0.3, H - 0.3, D * 0.2); P(mats.warm, 0.08, 0.08, 0.08, W * 0.3, H - 0.3, D * 0.2); P(M.dark, 0.02, 0.16, 0.02, -W * 0.3, H - 0.22, D * 0.2); P(M.dark, 0.02, 0.16, 0.02, W * 0.3, H - 0.22, D * 0.2);   // declutter (2026-12-01): neat trio on the counter, not a packed row; stock rests on the counter top 0.9 (floated 0.02 at 0.92); lamp strings ground the warm cubes to the eave (lane V09R153); mid-line comment had commented out the second cube + strings (lane V09R155)
      } else if (kind === 'hydro-station') {
        // screen and cube rest on the body top (H*0.7): at H*0.75/H*0.72 both floated clear of
        // the body, the post at W*0.32 is a separate grounded assembly, and the screen top
        // exceeded H (lane V09R152).
        P(M.body, W, H * 0.7, D, 0, 0, 0); P(mats.stockB, W * 0.5, 0.3, 0.04, -W * 0.15, H * 0.7, 0); P(mats.trim, 0.06, H * 0.3, 0.06, W * 0.32, H * 0.7, 0); P(mats.stockE, 0.12, 0.12, 0.12, W * 0.32, H * 0.7, 0.12);
      } else if (kind === 'gallery-frame') {
        P(mats.brass, W, H, 0.05, 0, 0, 0); P(mats.stockB, W * 0.84, H * 0.8, 0.06, 0, H * 0.1, 0.01); P(mats.stockE, W * 0.4, H * 0.3, 0.07, -W * 0.1, H * 0.3, 0.01);
      } else if (kind === 'lift') {
        // lift finish (2026-12-01 next): corner posts, door frame + centre seam, threshold,
        // floor indicator ticks — glass capsule read inside the same footprint.
        P(M.body, W, H, D, 0, 0, 0); P(mats.glass, W * 0.6, H * 0.8, 0.04, 0, H * 0.08, D / 2); P(mats.trim, W * 0.7, 0.05, 0.03, 0, H * 0.92, D / 2); P(mats.stockA, 0.07, 0.07, 0.03, W * 0.38, H * 0.5, D / 2 + 0.01);
        [-1, 1].forEach(function (s) { P(mats.brass, 0.08, H * 0.94, 0.08, s * (W / 2 - 0.06), H * 0.03, D / 2 - 0.02); P(M.dark, 0.05, H * 0.8 - 0.005, 0.05, s * W * 0.31, H * 0.08, D / 2 + 0.01); });   // frame tops 5 mm under the glass top (coplanar slivers at H*0.8; lane V09R153)
        P(M.dark, 0.03, H * 0.8 - 0.005, 0.03, 0, H * 0.08, D / 2 + 0.01);   // door centre seam
        P(mats.brass, W * 0.72, 0.04, 0.1, 0, 0.02, D / 2 + 0.02);   // threshold plate
        [-0.18, -0.06, 0.06, 0.18].forEach(function (f) { P(mats.trim, 0.05, 0.05, 0.02, f * W, H * 0.92 - 0.005, D / 2 + 0.02); });   // indicator ticks, tops 5 mm under the trim bar top (lane V09R153)
        P(mats.glass, 0.04, H * 0.7, D * 0.6, -W / 2, H * 0.12, 0); P(mats.glass, 0.04, H * 0.7, D * 0.6, W / 2, H * 0.12, 0);   // side glass
      } else if (kind === 'ceiling-light') {
        P(M.body, W, 0.08, D, 0, 0, 0); P(mats.warm, W * 0.7, 0.03, D * 0.7, 0, -0.02, 0);
      } else if (kind === 'stairs') {
        // stair finish (2026-12-01 next): tread nosings + side stringers on the same run
        for (var si = 0; si < 6; si++) { P(M.body, W, 0.06 + si * 0.02, D / 6, 0, si * 0.03, -D / 2 + (si + 0.5) * (D / 6)); P(mats.trim, W * 0.96, 0.015, 0.03, 0, 0.06 + si * 0.05, -D / 2 + (si + 1) * (D / 6) - 0.02); }
        [-1, 1].forEach(function (s) { P(M.dark, 0.05, 0.16, D * 0.96, s * (W / 2 - 0.03), 0.02, 0); });
      } else {
        P(M.body, W, H, D, 0, 0, 0); P(M.lite, W + 0.03, 0.05, D + 0.03, 0, H - 0.05, 0); P(M.dark, W + 0.03, 0.08, D + 0.03, 0, 0, 0);
        if (!meta.overlay) P(mats.trim, W * 0.96, 0.03, 0.03, 0, H, D / 2);
      }
      return g;
    }
    // kit dark-lift (2026-12-01 lane9): the K12 kit body material is white with vertex
    // colours on, and its near-black masses (sofa backs read as flat black blocks from the
    // door in lane9 frames 01-03) lose all form under interior point light. Lift only
    // near-black vertices on the template's cloned geometry toward a warm neutral, and
    // clamp high metalness on a cloned material — the shared GLB/materials are never
    // mutated, and procedural/fallback geometry (no vertex colours) is untouched.
    var liftMats = {};
    function kitLiftMat(mat) {
      if (!mat || typeof mat.metalness !== 'number' || mat.metalness <= 0.55 || !mat.clone) return mat;
      var key = mat.uuid;
      if (!liftMats[key]) { var m = mat.clone(); m.metalness = 0.3; m.name = 'int3-kit-lift'; liftMats[key] = m; }
      return liftMats[key];
    }
    function kitLiftGeo(geo) {
      var attr = geo && geo.attributes && geo.attributes.color; if (!attr) return geo;
      var lifted = 0;
      for (var i = 0; i < attr.count; i++) {
        var r = attr.getX(i), gg = attr.getY(i), b = attr.getZ(i);
        if (0.2126 * r + 0.7152 * gg + 0.0722 * b < 0.14) { attr.setXYZ(i, r + (0.22 - r) * 0.65, gg + (0.20 - gg) * 0.65, b + (0.17 - b) * 0.65); lifted++; }
      }
      if (lifted) attr.needsUpdate = true;
      return geo;
    }
    function templateFor(kind, meta) {
      // Cache by geometry source, not kind alone: a room built before the furniture kit lands
      // must not pin every later room to its fallback template after the kit becomes available.
      var wantKit = kind !== 'anvil-station' && !!(meta && meta.libKind);
      var fallbackKey = kind + '|fallback|' + meta.fp.join('x') + '|' + meta.h + '|' + meta.color + '|' + (meta.ceiling ? 1 : 0) + '|' + (meta.overlay ? 1 : 0);
      var cacheKey = kind === 'anvil-station' ? kind + '|anvil|' + (meta.h || 1.1) : wantKit ? kind + '|kit|' + meta.libKind : fallbackKey;
      if (templates[cacheKey]) return templates[cacheKey];
      var g = null, fromKit = false;
      // homes-detail Loop 4 2026-12-01: anvil-station bypasses the GLB slab and uses the
      // procedural profiled anvil (anvilStationGroup); the Loop 3 vertex-colour lift is retired
      // with it — the shared GLB and its materials are never touched either way.
      if (kind === 'anvil-station') g = anvilStationGroup(meta);
      else if (meta.libKind && furniture && typeof furniture.build === 'function') { try { g = furniture.build(meta.libKind, {}); fromKit = !!g; } catch (e) { warn('furniture.build(' + meta.libKind + ') threw: ' + (e && e.message)); g = null; } }
      if (!g) {
        g = fallbackTemplate(meta);
        if (wantKit) { cacheKey = fallbackKey; if (templates[cacheKey]) return templates[cacheKey]; }
      }
      g.updateMatrixWorld(true);
      var parts = [];
      g.traverse(function (o) { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh) { var geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); parts.push({ geo: fromKit ? kitLiftGeo(geo) : geo, mat: fromKit ? kitLiftMat(o.material) : o.material }); } });
      return (templates[cacheKey] = { parts: parts });
    }

    function minGround(x, z, r) { var m = heightAt(x, z), k, a; for (k = 0; k < 8; k++) { a = k / 8 * Math.PI * 2; m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); } return m; }
    function floorOf(b) {
      if (b.floorY != null) return b.floorY;
      var r = b.source === 'fabric' ? (b.len_m || Math.max(b.w, b.d)) * U * 0.35 : Math.max(b.w, b.d) * U * 0.3;
      return minGround(b.cx, b.cz, r) + (b.lift || 0) * U;
    }

    // ── one interior (layout + meshes + colliders + markers + npcs) ──
    function buildRecord(b) {
      var floorY = floorOf(b);
      if (b.topAbs != null) b.h = Math.max(4, (b.topAbs - floorY) / U);
      var L = makeLayout(b, furniture), g = new THREE.Group(), own = [], T = WALL_T, I = 0.08;   // I = visual inset from the façade
      g.name = 'interior-v3:' + b.id; g.position.set(b.cx, floorY, b.cz); g.rotation.y = b.rot; g.scale.setScalar(U);
      function inst(geo, mat, list, name) {   // list: [[x, y, z, sx, sy, sz, rotY]]
        if (!list.length) return null;
        var im = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
        for (var i = 0; i < list.length; i++) { var e = list[i]; o.position.set(e[0], e[1], e[2]); o.rotation.set(0, e[6] || 0, 0); o.scale.set(e[3], e[4], e[5]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.name = name; im.castShadow = false; im.receiveShadow = false; g.add(im); own.push(im); return im;
      }
      // shell (walls drawn inset by I so they never z-fight the exterior façade; colliders use the true positions)
      var W = L.W, D = L.D, walls = [], glassWalls = [];
      var glassParts = /^(office|office-mid|broadcast)$/.test(String(L.recipe || ''));   // lane V09R10: meeting-room + control-room partitions render as glass, not solid panels
      L.walls.forEach(function (w) {
        var x = w.x, z = w.z, hx = w.hx, hz = w.hz;
        if (w.kind !== 'part') { if (Math.abs(Math.abs(z) - (D / 2 - T / 2)) < 1e-3 && hx > hz) z -= Math.sign(z) * I; else if (Math.abs(Math.abs(x) - (W / 2 - T / 2)) < 1e-3) x -= Math.sign(x) * I; }
        (glassParts && w.kind === 'part' ? glassWalls : walls).push([x, w.y0 || 0, z, hx * 2, w.h, hz * 2, 0]);
      });
      var sm = styleMats(L.style);
      var windowMat = new THREE.MeshBasicMaterial({ color: 0x9fc4e8, transparent: true, opacity: 0.5, toneMapped: false, name: 'int3-window-glow' });
      windowMat.userData.dayColor = new THREE.Color(0x9fc4e8); windowMat.userData.tmpColor = new THREE.Color(0xffc37a);
      inst(unitBox, sm.wall, walls, 'int3-walls');
      inst(unitBox, sm.glass, glassWalls, 'int3-glass-partitions');
      inst(unitBox, sm.floor, [[0, 0, 0, W - 2 * I, 0.04, D - 2 * I, 0]], 'int3-floor');
      if (!L.open) inst(unitBox, sm.ceil, [[0, L.ceil, 0, W - 2 * I, 0.06, D - 2 * I, 0]], 'int3-ceil');
      var dr = L.door, fz = D / 2 - I;
      inst(unitBox, sm.trim, [
        [dr.x - dr.w / 2 - 0.06, 0, fz, 0.12, dr.h, T + 0.1, 0], [dr.x + dr.w / 2 + 0.06, 0, fz, 0.12, dr.h, T + 0.1, 0],
        [dr.x, dr.h, fz, dr.w + 0.24, 0.12, T + 0.1, 0], [0, L.ceil - 0.05, -D / 2 + T + I, W - 2 * T - 2 * I, 0.04, 0.04, 0]
      ], 'int3-trim');
      var leaves = [];
      for (var s = 0; s < 2; s++) { var lf = new THREE.Mesh(unitBox, sm.glass); lf.scale.set(dr.w / 2, dr.h, 0.06); lf.position.set(dr.x + (s ? 1 : -1) * dr.w / 4, 0, D / 2 + 0.04); lf.name = 'int3-door-leaf'; g.add(lf); leaves.push(lf); }
      // door-leaf finish (2026-12-01 next): stiles, rails, meeting handles, kick plates on the
      // glass leaves — visual only, leaves still slide/open exactly as before (detail rides the
      // leaf meshes so it moves with them; no collider or door-lane change).
      leaves.forEach(function (lf, li) {
        var sgn = li ? 1 : -1, lw = dr.w / 2;
        function leafPart(mat, w, h, d, x, y, z) { var q = new THREE.Mesh(unitBox, mat); q.scale.set(w / lw, h / dr.h, d / 0.06); q.position.set(x / lw, y / dr.h, z / 0.06); lf.add(q); return q; }
        leafPart(sm.trim, 0.07, dr.h * 0.96, 0.02, -sgn * (lw / 2 - 0.05), dr.h * 0.02, -0.04);   // meeting stile (z -0.04: back face touches the leaf inner face; at -0.045 every detail part floated 0.005 off the leaf — lane V09R153)
        leafPart(sm.trim, 0.07, dr.h * 0.96, 0.02, sgn * (lw / 2 - 0.05), dr.h * 0.02, -0.04);    // hinge stile
        leafPart(sm.trim, lw * 0.94, 0.09, 0.02, 0, dr.h - 0.12, -0.04);   // head rail
        leafPart(sm.trim, lw * 0.94, 0.07, 0.02, 0, dr.h * 0.52, -0.04);   // mid rail
        leafPart(sm.trim, lw * 0.94, 0.16, 0.02, 0, 0.04, -0.04);          // kick plate
        leafPart(sm.trim, 0.04, 0.5, 0.05, -sgn * (lw / 2 - 0.14), dr.h * 0.42, -0.055);   // pull handle (back face touches the leaf; floated 0.015 at -0.07 — lane V09R153)
      });
      if (L.steps && L.steps.length) inst(unitBox, sm.floor, L.steps.map(function (st) { return [st.x, 0, st.z, st.hx * 2, st.h, st.hz * 2, 0]; }), 'int3-steps');   // walkable stair treads (colliders match)
      // furniture: one InstancedMesh per template part per kind
      var byKind = {};
      L.items.forEach(function (it) { (byKind[it.kind] = byKind[it.kind] || []).push(it); });
      Object.keys(byKind).forEach(function (kind) {
        var list = byKind[kind], meta = metaFor(kind, furniture), tp = templateFor(kind, meta);
        var ents = list.map(function (it) { return [it.x, it.ceiling ? L.ceil - it.h - 0.02 : (it.mountY || 0), it.z, 1, 1, 1, (it.r8 != null ? it.r8 : it.q * 2) * Math.PI / 4]; });
        // style variants (2026-12-16): placed furn-*-<style> pieces tint per instance;
        // ids/tints mirror world-furniture-placement.js CATALOG. Untinted = white (no change).
        var TINT = { 'furn-sofa-emerald': 0x2e8f66, 'furn-sofa-gold': 0xc9a24d, 'furn-chair-emerald': 0x2e8f66, 'furn-rug-violet': 0x7a4fb0, 'furn-rug-ember': 0xc05a24, 'furn-desk-onyx': 0x3a4048 };
        var tinted = list.some(function (it) { return it.itemId && TINT[it.itemId]; });
        tp.parts.forEach(function (p, k) {
          var im = inst(p.geo, p.mat, ents, 'int3-furn:' + kind + ':' + k);
          if (im && tinted && im.setColorAt) {
            var c = new THREE.Color();
            list.forEach(function (it, i) { im.setColorAt(i, c.setHex(it.itemId && TINT[it.itemId] ? TINT[it.itemId] : 0xffffff)); });
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
          }
        });
      });
      // store dressing (detail pass 2026-11-28): panelled shell, tiled floor, framed shelves, dressed
      // counter, warm practicals, SliceStack-style layered goods — all visual-only instanced boxes.
      var frontPanels = [], frontStrips = [], frontBacks = [], frontRails = [], shelfGlow = [], stock = { stockA: [], stockB: [], stockC: [], stockD: [] };
      var floorTilesA = [], floorTilesB = [], floorTrim = [], runnerParts = [], wallPanels = [], wallInsets = [], wallRails = [];
      var wallBase = [], wallCrown = [], wallStiles = [], wallCorners = [], artFrames = [], artPanels = [], artSconces = [];
      var wallMould = [], wallPatternA = [], wallPatternB = [], sconceArms = [], sconceShades = [], castleBannerParts = [];
      var bookA = [], bookB = [], bookC = [], beddingParts = [], pillowParts = [], sideTableParts = [], diningParts = [], kitchenParts = [];
      var windowGlass = [], windowFrames = [], windowDrapes = [], lampBases = [], lampShades = [], propA = [], propB = [], propC = [];
      var ceilBeams = [], ceilCove = [], warmStrips = [], shelfFrames = [], shelfBoards = [], shelfBacks = [], shelfLabels = [];
      var counterTops = [], counterPosts = [], brassParts = [], glassCase = [], kioskBody = [], kioskDark = [];
      var sliceLow = [], sliceSide = [], sliceTop = [], sliceGold = [];
      var accentGold = [], accentEmerald = [], accentWarm = [], accentGlass = [], accentDark = [];
      var fireOut = [], fireMid = [], fireCore = [], fireLightPos = null;   // FIRE (2026-11-30): flame layers + pooled-light anchor
      var cellBars = [], furnaceParts = [], fireParts = [], vaultParts = [], studioParts = [];   // lane V09R10 finish decor
      var heroCat = [], heroDark = [], canopyParts = [], cropParts = [], boardParts = [];   // lane V09R11 finish decor
      var shopCatParts = { items: [], mounts: [], ships: [], health: [] }, shopClothParts = [];   // real-shop pass (2026-12-01): per-category market shop dressing, instanced by material slot
      function shopCatOf(n) { return ['items', 'mounts', 'ships', 'health'][(((n || 1) - 1) % 4 + 4) % 4]; }   // market stalls cycle the four specialized store categories
      function shopParts(cat) { return shopCatParts[cat] || shopCatParts.items; }
      var ringParts = [], stoneParts = [];   // lane V09R12 finish decor
      var storeCat = L.storeCat || 'items';
      var sliceCatMat = storeCat === 'mounts' ? mats.stockC : storeCat === 'ships' ? mats.stockB : storeCat === 'health' ? mats.stockE : mats.stockA;   // health no longer shares the items emerald (lane V09R10)
      var SLICE_SHAPES = {
        items: [[0.72, 0.72], [1, 1], [0.86, 0.86], [0.58, 0.58], [0.3, 0.3]],
        mounts: [[1, 0.8], [0.78, 0.7], [0.92, 0.78], [0.62, 0.6], [0.36, 0.4]],
        ships: [[0.42, 0.95], [0.9, 1], [1, 0.92], [0.7, 0.7], [0.22, 0.3]],
        health: [[0.8, 0.8], [0.92, 0.92], [0.55, 0.55], [0.42, 0.42], [0.62, 0.62]]
      };
      // stacked cross-sections with baked tones (lower third dark, sides category tone, exposed top bright)
      function sliceStack(cx, baseY, cz, f, lat, rotY, w, dpt, totalH) {
        var shape = SLICE_SHAPES[storeCat] || SLICE_SHAPES.items, lh = totalH / shape.length;
        for (var i = 0; i < shape.length; i++) {
          var off = (storeCat === 'ships' && i === shape.length - 1) ? w * 0.08 : 0;
          var list = i === shape.length - 1 ? (storeCat === 'mounts' ? sliceGold : sliceTop) : (i < 2 ? sliceLow : sliceSide);
          list.push([cx + lat[0] * off, baseY + i * lh, cz + lat[1] * off, w * shape[i][0], lh * 0.96, dpt * shape[i][1], rotY]);
        }
      }
      function boxAt(list, d, f, lat, rotY, latOff, fOff, y, sx, sy, sz) {
        list.push([d.x + lat[0] * latOff + f[0] * fOff, y, d.z + lat[1] * latOff + f[1] * fOff, sx, sy, sz, rotY]);
      }
      function shelfLevels(h) {   // shelf detail pass (2026-12-05): one board rhythm for store goods and non-store books; short shelves drop the top bay instead of clipping the cornice
        var lv = [0.42, 0.92, 1.42, 1.82].filter(function (y) { return y + 0.24 <= h - 0.05; });
        return lv.length ? lv : [Math.min(0.42, Math.max(0.18, h * 0.3))];
      }
      function shelfHead(levels, j, h) { return (j + 1 < levels.length ? levels[j + 1] - 0.035 : h - 0.03) - levels[j] - 0.02; }
      var primaryCounter = null;
      L.items.forEach(function (it) { if (!primaryCounter && it.use && (it.use.type === 'shop' || it.use.type === 'trade' || it.use.type === 'farm-market')) primaryCounter = it; });
      var focalItem = primaryCounter || L.items.filter(function (it) { return it.use; })[0] || null;
      // building detail r2 (2026-11-28): every recipe gets the panelled shell treatment; stores keep the counter runner
      {
        // floor: patterned tiles (skipped under furniture), brass perimeter, runner from door to the focal counter/use
        var tile = L.style === 'sand' ? 1.6 : (W * D > 520 ? 1.5 : 1.2), tileD = L.style === 'farm' ? tile * 0.62 : tile, ti = 0;
        for (var tx = -W / 2 + tile / 2; tx < W / 2 - 0.2; tx += tile, ti++) {
          var tj = 0;
          for (var tz = -D / 2 + tileD / 2; tz < D / 2 - 0.2; tz += tileD, tj++) {
            var under = L.items.some(function (it) { return !it.overlay && Math.abs(tx - it.rect.x) < it.rect.hx + 0.05 && Math.abs(tz - it.rect.z) < it.rect.hz + 0.05; });
            if (!under) ((ti + tj) % 2 ? floorTilesA : floorTilesB).push([tx, 0.041, tz, tile - 0.05, 0.012, tileD - 0.05, 0]);
          }
        }
        floorTrim.push([0, 0.045, -D / 2 + T + I + 0.16, W - 2 * T - 0.2, 0.02, 0.05, 0], [0, 0.045, D / 2 - T - I - 0.16, W - 2 * T - 0.2, 0.02, 0.05, 0],
          [-W / 2 + T + I + 0.16, 0.045, 0, 0.05, 0.02, D - 2 * T - 0.2, 0], [W / 2 - T - I - 0.16, 0.045, 0, 0.05, 0.02, D - 2 * T - 0.2, 0]);
        if (focalItem) {
          var rz0 = focalItem.z + focalItem.rect.hz + 0.7, rz1 = D / 2 - 0.35, rlen = rz1 - rz0;
          if (rlen > 0.5) {
            runnerParts.push([L.door.x, 0.055, (rz0 + rz1) / 2, 2.0, 0.014, rlen, 0]);
            floorTrim.push([L.door.x - 1.04, 0.055, (rz0 + rz1) / 2, 0.05, 0.02, rlen, 0], [L.door.x + 1.04, 0.055, (rz0 + rz1) / 2, 0.05, 0.02, rlen, 0]);
          }
        }
        // walls: wainscot + chair rail + inset panels on shell runs and the shop-side partition
        // round 3: moulding profile per building type + panel pattern per realm style
        var mouldProfile = /office|civic|bank|deed|campus|shaddai-hall|castle-hall/.test(String(L.recipe || '')) ? 'civic'
          : /home|burrow|dome|pod/.test(String(L.recipe || '')) ? 'home'
          : /storefront|market|gallery/.test(String(L.recipe || '')) ? 'shop'
          : /dungeon/.test(String(L.recipe || '')) ? 'sparse' : 'standard';
        var wallPattern = { void: 'diamond', forest: 'stripes', meadow: 'stripes', farm: 'stripes', sand: 'bands', ice: 'bands', leaf: 'bands', pod: 'bands', forge: 'studs', cave: 'studs', earth: 'studs', ocean: 'waves', darkforest: 'waves' }[L.style] || 'none';
        function wallRun(cx, cz, len, rotY) {
          if (len < 0.6) return;
          var wainsH = mouldProfile === 'home' ? 0.92 : mouldProfile === 'civic' ? 1.14 : 1.02;
          wallPanels.push([cx, 0, cz, len, wainsH, 0.035, rotY]);
          wallRails.push([cx, wainsH + 0.02, cz, len, 0.05, 0.05, rotY]);
          // wall-base skirting is plan-driven since 2026-12-05 (wall-skirting decor below); wallRun keeps panels/rails/crown only
          wallCrown.push([cx, Math.min(2.55, L.ceil - 0.35), cz, len, 0.07, 0.06, rotY]);   // round-2 crown trim run; back on the wall/partition face (run plane sits 0.03 off the face; at 0.05 deep the crown floated 5 mm clear on partition runs, shell runs grounded only via corner posts; lane V09R162)
          var n = Math.max(1, Math.floor(len / 2.2)), seg = len / n, co = Math.cos(rotY), si = Math.sin(rotY);
          for (var i = 0; i < n; i++) {
            var off = -len / 2 + (i + 0.5) * seg, px = cx + off * co, pz = cz - off * si;
            var iw = Math.min(1.6, seg - 0.5);
            wallInsets.push([px, 1.32, pz, iw, 1.05, 0.06, rotY]);   // inset back on the wall face (run plane sits 0.03 off the face; at 0.03 deep the inset assembly floated 7.5-15 mm clear of every wall; lane V09R161)
            brassParts.push([px, 2.4, pz, iw, 0.03, 0.06, rotY]);   // brass back on the wall face, front flush with the inset front (lane V09R161)
            if (mouldProfile === 'civic' || mouldProfile === 'home') {   // inner picture-frame moulding around each inset
              var mw = iw - 0.18, mh = 0.87, my = 1.32 + 0.09;
              wallMould.push([px, my + mh, pz, mw, 0.035, 0.07, rotY], [px, my, pz, mw, 0.035, 0.07, rotY]);   // mould fronts stay 5 mm proud of the inset front, backs reach the wall (lane V09R161)
              wallMould.push([px - (mw / 2) * co, my, pz + (mw / 2) * si, 0.035, mh, 0.07, rotY], [px + (mw / 2) * co, my, pz - (mw / 2) * si, 0.035, mh, 0.07, rotY]);
              wallMould.push([px, 0.14, pz, iw - 0.3, 0.04, 0.07, rotY]);   // wainscot lower rail read
            }
            if (mouldProfile === 'shop') {   // slat strips across the inset
              for (var sl = 0; sl < 4; sl++) wallPatternB.push([px + (-iw / 2 + (sl + 0.5) * iw / 4) * co, 1.32, pz - (-iw / 2 + (sl + 0.5) * iw / 4) * si, 0.04, 1.0, 0.07, rotY]);   // slat fronts stay 5 mm proud of the inset front (lane V09R161)
            }
            if (wallPattern === 'stripes') {
              for (var st2 = 0; st2 < 3; st2++) wallPatternA.push([px + (-iw / 3 + st2 * iw / 3) * co, 1.36, pz - (-iw / 3 + st2 * iw / 3) * si, 0.05, 0.95, 0.07, rotY]);   // pattern fronts stay proud of the inset front, backs reach the wall (lane V09R161)
            } else if (wallPattern === 'bands') {
              wallPatternA.push([px, 1.62, pz, iw - 0.1, 0.05, 0.07, rotY], [px, 1.95, pz, iw - 0.1, 0.05, 0.07, rotY]);
            } else if (wallPattern === 'diamond') {
              wallPatternA.push([px, 1.78, pz, 0.16, 0.16, 0.07, rotY], [px - (iw / 4) * co, 1.78, pz + (iw / 4) * si, 0.1, 0.1, 0.07, rotY], [px + (iw / 4) * co, 1.78, pz - (iw / 4) * si, 0.1, 0.1, 0.07, rotY]);
            } else if (wallPattern === 'studs') {
              wallPatternA.push([px, 1.6, pz, 0.09, 0.09, 0.08, rotY], [px, 2.05, pz, 0.09, 0.09, 0.08, rotY]);   // stud fronts stay 10 mm proud of the inset front (lane V09R161)
            } else if (wallPattern === 'waves') {
              wallPatternA.push([px, 1.55, pz, iw - 0.15, 0.045, 0.07, rotY], [px + (iw / 6) * co, 1.85, pz - (iw / 6) * si, iw * 0.6, 0.045, 0.07, rotY], [px, 2.12, pz, iw - 0.15, 0.045, 0.07, rotY]);
            }
          }
          for (var j = 0; j <= n; j++) {   // round-2 vertical stiles at panel boundaries
            var so = -len / 2 + j * seg;
            wallStiles.push([cx + so * co, 0.12, cz - so * si, 0.06, Math.min(2.3, L.ceil - 0.45), 0.045, rotY]);
          }
        }
        if (!L.open) {
          wallRun(0, -D / 2 + T + I + 0.03, W - 2 * T - 0.2, 0);
          wallRun(-W / 2 + T + I + 0.03, 0, D - 2 * T - 0.2, Math.PI / 2);
          wallRun(W / 2 - T - I - 0.03, 0, D - 2 * T - 0.2, Math.PI / 2);
          var fl = (-W / 2 + T + L.door.x - L.door.w / 2 - 0.15) / 2, fr = (W / 2 - T + L.door.x + L.door.w / 2 + 0.15) / 2;
          wallRun(fl, D / 2 - T - I - 0.03, (L.door.x - L.door.w / 2 - 0.15) - (-W / 2 + T), 0);
          wallRun(fr, D / 2 - T - I - 0.03, (W / 2 - T) - (L.door.x + L.door.w / 2 + 0.15), 0);
          L.walls.forEach(function (w) {
            if (w.kind !== 'part' || glassParts) return;   // glass partitions stay clear of panelling (lane V09R10)
            if (w.hx > w.hz) { wallRun(w.x, w.z + w.hz + 0.03, w.hx * 2, 0); wallRun(w.x, w.z - w.hz - 0.03, w.hx * 2, 0); }
            else { wallRun(w.x + w.hx + 0.03, w.z, w.hz * 2, Math.PI / 2); wallRun(w.x - w.hx - 0.03, w.z, w.hz * 2, Math.PI / 2); }
          });
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {   // round-2 corner posts where shell runs meet
            wallCorners.push([c[0] * (W / 2 - T - I - 0.05), 0, c[1] * (D / 2 - T - I - 0.05), 0.09, Math.min(2.6, L.ceil - 0.3), 0.09, 0]);
          });
          // ceiling: beams, emerald cove, warm practical strips over lights + counter/shelf aisles (emissive only; light pool unchanged)
          for (var bz = -D / 2 + 2.2; bz < D / 2 - 1; bz += 3.0) ceilBeams.push([0, L.ceil - 0.07, bz, W - 2 * T - 0.2, 0.07, 0.18, 0]);   // beam tops on the ceiling underside (at ceil-0.09 the beams floated 20 mm below it, ends short of the walls; lane V09R156)
          // ceiling cove ring is plan-driven since 2026-12-05 (ceiling-cove decor below, same geometry: tops on the ceiling underside, lane V09R156)
          (L.lights || []).forEach(function (li) { warmStrips.push([li.x, L.ceil - 0.05, li.z, 2.4, 0.05, 0.22, 0]); });   // fixture strips flush to the ceiling (floated 150 mm below it with no mount; lane V09R156)
          if (primaryCounter) warmStrips.push([primaryCounter.x, L.ceil - 0.05, primaryCounter.z + 0.9, Math.min(W - 3, primaryCounter.rect.hx * 2 + 2.6), 0.05, 0.22, 0]);
          warmStrips.push([-W / 2 + 1.5, L.ceil - 0.05, 0.5, 0.22, 0.05, Math.max(2, D - 5), 0], [W / 2 - 1.5, L.ceil - 0.05, 0.5, 0.22, 0.05, Math.max(2, D - 5), 0]);
        }
      }
      (L.decor || []).forEach(function (d) {
        var f = rotPt(0, 1, d.q), lat = rotPt(1, 0, d.q), rotY = d.q * Math.PI / 2;
        if (d.type === 'wall-skirting') {   // 2026-12-05: grounded baseboard board + brass top bead (plan-driven; replaces the wallRun baseboard run). Plan x/z hug the plan wall face; render shifts out by the visual inset I so the board back sits on the rendered wall face
          wallBase.push([d.x + f[0] * (I + 0.015), 0, d.z + f[1] * (I + 0.015), d.w, d.h, 0.03, rotY]);
          brassParts.push([d.x + f[0] * (I + 0.019), d.h, d.z + f[1] * (I + 0.019), d.w, 0.02, 0.038, rotY]);   // bead proud of the board face, caps the top edge
        } else if (d.type === 'ceiling-cove') {   // 2026-12-05: emerald glow ring at the ceiling edge + mitred corner caps (plan-driven, V09R156 geometry)
          ceilCove.push([0, d.h - 0.04, -(d.d / 2 - 0.25), d.w - 0.3, 0.04, 0.05, 0], [0, d.h - 0.04, d.d / 2 - 0.25, d.w - 0.3, 0.04, 0.05, 0],
            [-(d.w / 2 - 0.25), d.h - 0.04, 0, 0.05, 0.04, d.d - 0.3, 0], [d.w / 2 - 0.25, d.h - 0.04, 0, 0.05, 0.04, d.d - 0.3, 0]);
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { ceilCove.push([c[0] * (d.w / 2 - 0.25), d.h - 0.04, c[1] * (d.d / 2 - 0.25), 0.09, 0.04, 0.09, 0]); });   // corner caps close the ring mitres
        } else if (d.type === 'counter-front') {
          frontBacks.push([d.x + f[0] * (d.d / 2 + 0.012), 0.10, d.z + f[1] * (d.d / 2 + 0.012), d.w * 0.94, 0.72, 0.03, rotY]);
          frontPanels.push([d.x + f[0] * (d.d / 2 + 0.032), 0.20, d.z + f[1] * (d.d / 2 + 0.032), d.w * 0.88, 0.50, 0.03, rotY]);
          frontStrips.push([d.x + f[0] * (d.d / 2 + 0.04), Math.min(d.h - 0.035, 1.08), d.z + f[1] * (d.d / 2 + 0.04), d.w * 0.92, 0.045, 0.06, rotY]);
          frontStrips.push([d.x + f[0] * (d.d / 2 + 0.035), 0.03, d.z + f[1] * (d.d / 2 + 0.035), d.w * 0.92, 0.035, 0.05, rotY]);   // underglow
          frontRails.push([d.x + f[0] * (d.d / 2 + 0.048), 0.735, d.z + f[1] * (d.d / 2 + 0.048), d.w * 0.94, 0.03, 0.04, rotY]);
          frontRails.push([d.x + f[0] * (d.d / 2 + 0.048), 0.425, d.z + f[1] * (d.d / 2 + 0.048), d.w * 0.94, 0.03, 0.04, rotY]);
          // detail: top slab + brass edge, end posts, front stiles, kick plate, glass display case with slice goods
          boxAt(counterTops, d, f, lat, rotY, 0, 0, d.h - 0.02, d.w * 1.04, 0.06, d.d * 1.14);
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.055, d.h - 0.01, d.w * 1.0, 0.035, 0.04);
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.04, 0, d.w * 0.94, 0.07, 0.03);
          [-1, 1].forEach(function (s) {
            boxAt(counterPosts, d, f, lat, rotY, s * d.w * 0.47, d.d / 2 + 0.045, 0.08, 0.07, 0.86, 0.07);
            boxAt(wallInsets, d, f, lat, rotY, s * d.w * 0.30, d.d / 2 + 0.045, 0.18, 0.05, 0.50, 0.02);   // stile top below panel top 0.70 (coplanar-top sliver; lane V09R155)
          });
          boxAt(glassCase, d, f, lat, rotY, -d.w * 0.27, d.d / 2 - 0.20, d.h + 0.03, 0.72, 0.30, 0.36);
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.27, d.d / 2 - 0.20, d.h + 0.02, 0.76, 0.03, 0.40);
          sliceStack(d.x + lat[0] * (-d.w * 0.27) + f[0] * (d.d / 2 - 0.20), d.h + 0.04, d.z + lat[1] * (-d.w * 0.27) + f[1] * (d.d / 2 - 0.20), f, lat, rotY, 0.30, 0.20, 0.22);
          sliceStack(d.x + lat[0] * (d.w * 0.30) + f[0] * (d.d / 2 - 0.20), d.h + 0.04, d.z + lat[1] * (d.w * 0.30) + f[1] * (d.d / 2 - 0.20), f, lat, rotY, 0.26, 0.18, 0.26);
          // lane-11 polish (2026-11-29): counter depth — end returns, centre stile, two-tier back riser
          // with a category display. Visual-only; counter footprint, use point and category sign unchanged.
          [-1, 1].forEach(function (s) { boxAt(counterPosts, d, f, lat, rotY, s * d.w * 0.49, 0, 0.08, 0.06, 0.86, d.d * 0.92); });
          boxAt(wallInsets, d, f, lat, rotY, 0, d.d / 2 + 0.045, 0.18, 0.05, 0.50, 0.02);
          boxAt(shelfBoards, d, f, lat, rotY, d.w * 0.08, -d.d / 2 + 0.14, d.h + 0.04, d.w * 0.62, 0.04, 0.24);
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.08, -d.d / 2 + 0.14, d.h + 0.08, d.w * 0.62, 0.025, 0.26);
          sliceStack(d.x + lat[0] * (d.w * 0.08) + f[0] * (-d.d / 2 + 0.14), d.h + 0.09, d.z + lat[1] * (d.w * 0.08) + f[1] * (-d.d / 2 + 0.14), f, lat, rotY, 0.30, 0.18, 0.30);
        } else if (d.type === 'shelf-stock') {
          var levels = shelfLevels(d.h), count = Math.max(3, Math.floor(d.w / 0.30)), slot = d.w / count, shelfGoods = !!L.storeCat;   // shelf detail pass: store shelves carry goods; offices/homes use shelf-books on this same frame (no overlapping stock + books)
          // detail: framed shelf unit — back panel, uprights, boards, cornice, plinth (slot centres unchanged for the marker)
          boxAt(shelfBacks, d, f, lat, rotY, 0, -d.d / 2 + 0.03, 0.06, d.w * 0.98, d.h * 0.94, 0.04);
          [-1, 1].forEach(function (s) { boxAt(shelfFrames, d, f, lat, rotY, s * (d.w / 2 + 0.01), 0, 0, 0.06, d.h, d.d * 0.95); });
          boxAt(shelfFrames, d, f, lat, rotY, 0, 0.01, d.h - 0.03, d.w * 1.02, 0.09, d.d * 0.98);
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.02, d.h - 0.02, d.w * 0.98, 0.03, 0.03);
          boxAt(shelfBacks, d, f, lat, rotY, 0, 0.01, 0, d.w * 0.96, 0.12, d.d * 0.92);   // plinth narrower than back panel (shared side faces; lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.06, d.h - 0.14, d.w * 0.92, 0.035, 0.05);   // under-cornice warm strip (r2 readability)
          levels.forEach(function (y, j) {
            // lane-11 polish (2026-11-29): thicker edge glow + warm under-board strip per level so each
            // shelf row reads at counter distance; slot dividers + deeper stock keep bays legible.
            shelfGlow.push([d.x + f[0] * (d.d / 2 + 0.015), y - 0.02, d.z + f[1] * (d.d / 2 + 0.015), d.w * 0.98, 0.035, 0.045, rotY]);
            boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.05, y - 0.075, d.w * 0.94, 0.025, 0.04);
            boxAt(shelfBoards, d, f, lat, rotY, 0, 0.01, y - 0.035, d.w * 0.96, 0.035, d.d * 0.9);
            boxAt(shelfBoards, d, f, lat, rotY, 0, d.d / 2 - 0.01, y - 0.06, d.w * 0.94, 0.05, 0.04);   // front lip: board edge depth (front proud of host front plane; lane V09R155)
            var head = shelfHead(levels, j, d.h);   // bay headroom: stock and dividers must clear board/cornice above
            if (shelfGoods) {
              for (var dv = 1; dv < count; dv++) boxAt(shelfFrames, d, f, lat, rotY, -d.w / 2 + dv * slot, d.d / 2 - 0.12, y, 0.025, Math.min(0.36, head), 0.20);   // bay dividers, capped to the bay
              for (var k = 0; k < count; k++) {   // shelves fix 2026-12-05: goods as clusters of small items, not slot-filling blocks
                var off = -d.w / 2 + (k + 0.5) * slot;
                var cx = d.x + lat[0] * off + f[0] * (d.d / 2 - 0.12), cz = d.z + lat[1] * off + f[1] * (d.d / 2 - 0.12);
                if ((k + j) % 4 === 0) sliceStack(cx, y, cz, f, lat, rotY, slot * 0.6, 0.2, Math.min(0.3, head));
                else {
                  var keys = ['stockA', 'stockB', 'stockD', 'stockC'];
                  var gx = -slot * 0.32;
                  for (var gi = 0; gi < 3 && gx < slot * 0.3; gi++) {
                    var gw = 0.06 + ((k * 7 + gi * 3 + j) % 3) * 0.02, gh = Math.min(0.14 + ((k * 5 + gi + j * 2) % 4) * 0.035, head - 0.02);
                    var px = d.x + lat[0] * (off + gx + gw / 2) + f[0] * (d.d / 2 - 0.12), pz = d.z + lat[1] * (off + gx + gw / 2) + f[1] * (d.d / 2 - 0.12);
                    stock[keys[(k + gi + j) % 4]].push([px, y, pz, gw, gh, gw, rotY]);
                    if ((k + gi) % 2 === 0) stock.stockC.push([px, y + gh, pz, gw * 0.6, 0.018, gw * 0.6, rotY]);   // lid read
                    gx += gw + 0.02;
                  }
                }
                boxAt(shelfLabels, d, f, lat, rotY, off, d.d / 2 + 0.018, y - 0.055, slot * 0.55, 0.035, 0.014);
              }
            }
          });
          if (shelfGoods) {   // shelf-top category display rests on the cornice top (d.h + 0.06)
            sliceStack(d.x, d.h + 0.06, d.z, f, lat, rotY, 0.34, 0.22, 0.34);
            if (d.w > 2.2) [-1, 1].forEach(function (s) { sliceStack(d.x + lat[0] * s * d.w * 0.34, d.h + 0.06, d.z + lat[1] * s * d.w * 0.34, f, lat, rotY, 0.22, 0.16, 0.24); });
          }
        } else if (d.type === 'shop-sign' || d.type === 'category-sign') {
          if (d.type === 'shop-sign') {
            frontRails.push([d.x - f[0] * 0.02, d.y - d.h / 2 - 0.03, d.z - f[1] * 0.02, d.w + 0.1, d.h + 0.1, 0.03, rotY]);   // trim backing frame
            [-1, 1].forEach(function (s) { brassParts.push([d.x + lat[0] * s * (d.w / 2 - 0.05) - f[0] * 0.03, 1.02, d.z + lat[1] * s * (d.w / 2 - 0.05) - f[1] * 0.03, 0.06, Math.max(0.2, d.y - 1.0), 0.04, rotY]); });   // post front clear of backing frame front (lane V09R155)
          }
          var smesh = new THREE.Mesh(signPlane, shopSignMat(d.label));
          smesh.position.set(d.x, d.y, d.z); smesh.rotation.y = rotY; smesh.scale.set(d.w, d.h, 1); smesh.name = 'int3-store-sign:' + d.label;
          g.add(smesh); own.push(smesh);
        } else if (d.type === 'wall-art') {
          if (d.variant === 3) {   // triptych: three narrow framed panels
            [-0.56, 0, 0.56].forEach(function (off) {
              boxAt(artFrames, d, f, lat, rotY, off, -0.012, d.y - d.h / 2 - 0.05, 0.56, d.h + 0.12, 0.035);
              boxAt(artPanels, d, f, lat, rotY, off, 0.012, d.y - d.h / 2, 0.46, d.h, 0.03);
            });
          } else {
            boxAt(artFrames, d, f, lat, rotY, 0, -0.012, d.y - d.h / 2 - 0.05, d.w + 0.12, d.h + 0.12, 0.035);
            if (d.variant === 2) boxAt(artFrames, d, f, lat, rotY, 0, 0.0, d.y - d.h / 2 - 0.01, d.w + 0.04, d.h + 0.04, 0.04);   // square: double frame
            boxAt(artPanels, d, f, lat, rotY, 0, 0.012, d.y - d.h / 2, d.w, d.h, 0.03);
          }
          [-1, 1].forEach(function (s) { boxAt(artSconces, d, f, lat, rotY, s * (d.w / 2 + 0.16), 0.03, d.y - 0.18, 0.05, 0.36, 0.05); });
          var amesh = new THREE.Mesh(signPlane, shopSignMat(d.label || 'ROOM'));
          amesh.position.set(d.x + f[0] * 0.035, d.y, d.z + f[1] * 0.035); amesh.rotation.y = rotY; amesh.scale.set(d.w * 0.86, d.h * 0.72, 1); amesh.name = 'int3-wall-art:' + (d.label || 'ROOM');
          g.add(amesh); own.push(amesh);
        } else if (d.type === 'castle-banner') {   // lane 12: hanging throne-hall banner — cloth + brass rail/weight
          boxAt(castleBannerParts, d, f, lat, rotY, 0, 0.02, d.y - d.h, d.w, d.h, 0.03);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.02, d.y + 0.02, d.w + 0.16, 0.05, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.02, d.y - d.h - 0.06, d.w * 0.9, 0.05, 0.05);
          boxAt(castleBannerParts, d, f, lat, rotY, 0, 0.035, d.y - d.h * 0.55, d.w * 0.5, d.h * 0.3, 0.035);   // centre panel read
        } else if (d.type === 'wall-sconce') {
          // E8 fixture depth, rework r2: brass shade silhouette (rim/mid/upper/cap) over a
          // recessed warm glow core, stepped arm projecting 0.30 off a raised backplate.
          // Same two instanced lists (brass arms / warm shades), emissive only, pool unchanged.
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.025, d.y - 0.44, 0.22, 0.72, 0.05);   // backplate
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.065, d.y - 0.34, 0.14, 0.52, 0.04);   // backplate raised inner plate
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.155, d.y - 0.3, 0.07, 0.06, 0.3);     // bracket lower step
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.24, d.y - 0.15, 0.06, 0.05, 0.2);     // bracket upper step
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y - 0.24, 0.05, 0.23, 0.06);     // bracket riser to shade (foot on lower step top; lane V09R155)
          boxAt(sconceShades, d, f, lat, rotY, 0, 0.3, d.y - 0.11, 0.15, 0.09, 0.15);   // glow core below shade (recessed, narrower than rim)
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y - 0.02, 0.34, 0.05, 0.34);     // shade rim (dark brass lip over glow)
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y + 0.03, 0.27, 0.1, 0.27);      // shade mid taper
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y + 0.13, 0.19, 0.08, 0.19);     // shade upper taper
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y + 0.21, 0.24, 0.04, 0.24);     // shade cap (top contrast)
          boxAt(sconceArms, d, f, lat, rotY, 0, 0.3, d.y + 0.25, 0.07, 0.07, 0.07);     // finial
        } else if (d.type === 'ceiling-pendant') {
          // E9 pendant: canopy + rod + tapered shade + glow core (existing brass/warm lists)
          boxAt(brassParts, d, f, lat, rotY, 0, 0, d.h - 0.07, 0.3, 0.07, 0.3);         // canopy
          boxAt(brassParts, d, f, lat, rotY, 0, 0, d.h - 0.52, 0.05, 0.45, 0.05);       // rod
          boxAt(brassParts, d, f, lat, rotY, 0, 0, d.h - 0.62, 0.34, 0.1, 0.34);        // shade crown
          boxAt(sconceShades, d, f, lat, rotY, 0, 0, d.h - 0.78, 0.46, 0.16, 0.46);     // shade
          boxAt(sconceShades, d, f, lat, rotY, 0, 0, d.h - 0.85, 0.2, 0.07, 0.2);       // glow core
          boxAt(brassParts, d, f, lat, rotY, 0, 0, d.h - 0.91, 0.07, 0.06, 0.07);       // finial
        } else if (d.type === 'shelf-books') {
          // shelf detail pass (2026-12-05): non-store shelves carry seated books, stacks, jars and crates on the shelf-stock frame.
          var bLevels = shelfLevels(d.h), bookLists = [bookA, bookB, bookC];
          bLevels.forEach(function (y, j) {   // shelves fix 2026-12-05: thin books in runs, necked jars, banded crates
            var bx = -d.w / 2 + 0.12, head2 = shelfHead(bLevels, j, d.h), zB = d.d / 2 - 0.14;
            function brnd(n) { var s = Math.sin(((d.x * 3.1 + d.z * 7.7 + j * 131) + n * 17.31) * 12.9898) * 43758.5453; return s - Math.floor(s); }
            var bk = 0;
            while (bx < d.w / 2 - 0.12 && bk < 60) {
              var pick = brnd(bk * 3 + 7);
              if (pick < 0.68) {   // run of thin upright books, front-aligned, spine bands
                var run = 4 + Math.floor(brnd(bk + 11) * 6);
                for (var r = 0; r < run; r++) {
                  var bw2 = 0.028 + brnd(bk * 7 + r) * 0.034, bh2 = Math.min(0.20 + brnd(bk * 7 + r + 40) * 0.09, head2 - 0.01), bd2 = 0.13 + brnd(bk * 7 + r + 80) * 0.04;
                  if (bx + bw2 > d.w / 2 - 0.10 || bh2 < 0.1) break;
                  boxAt(bookLists[Math.floor(brnd(bk * 7 + r + 120) * 3)], d, f, lat, rotY, bx + bw2 / 2, zB - (0.16 - bd2) / 2, y, bw2, bh2, bd2);
                  if (brnd(bk * 7 + r + 160) > 0.55) boxAt(brassParts, d, f, lat, rotY, bx + bw2 / 2, zB + 0.082, y + bh2 * 0.72, bw2 * 0.7, 0.012, 0.004);
                  bx += bw2 + 0.004;
                }
                bx += 0.015;
              } else if (pick < 0.78) {   // horizontal book stack
                var sw = 0.16 + brnd(bk + 21) * 0.05; if (bx + sw > d.w / 2 - 0.10) break;
                for (var sl = 0; sl < 3; sl++) boxAt(bookLists[(bk + sl) % 3], d, f, lat, rotY, bx + sw / 2, zB - 0.02, y + sl * 0.032, sw - sl * 0.015, 0.03, 0.12);
                bx += sw + 0.03;
              } else if (pick < 0.88) {   // necked jar pair with brass lids
                var jw = 0.075, jh = Math.min(0.14 + brnd(bk + 41) * 0.06, head2 - 0.03); if (bx + jw * 2.3 > d.w / 2 - 0.10 || jh < 0.08) break;
                [0, 1].forEach(function (jj) {
                  boxAt(bookLists[(bk + jj) % 3], d, f, lat, rotY, bx + jw / 2 + jj * (jw + 0.02), zB, y, jw, jh - jj * 0.02, jw);
                  boxAt(brassParts, d, f, lat, rotY, bx + jw / 2 + jj * (jw + 0.02), zB, y + jh - jj * 0.02, jw * 0.55, 0.02, jw * 0.55);
                });
                bx += jw * 2.3 + 0.03;
              } else if (pick < 0.96) {   // banded crate
                var cw = 0.17 + brnd(bk + 51) * 0.05, ch = Math.min(0.13 + brnd(bk + 61) * 0.05, head2 - 0.02); if (bx + cw > d.w / 2 - 0.10 || ch < 0.07) break;
                boxAt(bookLists[bk % 3], d, f, lat, rotY, bx + cw / 2, zB - 0.01, y, cw, ch, 0.15);
                boxAt(brassParts, d, f, lat, rotY, bx + cw / 2, zB + 0.067, y + ch * 0.35, cw * 0.96, 0.014, 0.004);
                boxAt(brassParts, d, f, lat, rotY, bx + cw / 2, zB + 0.067, y + ch * 0.75, cw * 0.96, 0.014, 0.004);
                bx += cw + 0.03;
              } else bx += 0.05 + brnd(bk + 71) * 0.06;
              bk++;
            }
          });
          if (d.h + 0.22 < L.ceil) {   // shelf-top stack + jar rest on the cornice top
            boxAt(bookB, d, f, lat, rotY, -d.w * 0.22, 0, d.h + 0.06, 0.26, 0.04, 0.18);
            boxAt(bookC, d, f, lat, rotY, -d.w * 0.22, 0, d.h + 0.10, 0.22, 0.04, 0.16);
            boxAt(bookA, d, f, lat, rotY, d.w * 0.24, 0, d.h + 0.06, 0.11, 0.16, 0.14);
            boxAt(brassParts, d, f, lat, rotY, d.w * 0.24, 0, d.h + 0.22, 0.13, 0.025, 0.16);
          }
        } else if (d.type === 'storage-read') {   // brass trim + warm slot glow so stash/wardrobe read as storage at phone size
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.0175, d.h * 0.72, d.w * 0.72, 0.045, 0.035);   // trim backs on host face (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.015, d.h * 0.38, d.w * 0.5, 0.035, 0.03);
          boxAt(sconceShades, d, f, lat, rotY, 0, d.d / 2 + 0.015, d.h * 0.55, Math.min(0.34, d.w * 0.34), 0.07, 0.03);
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.32, d.d / 2 + 0.015, d.h * 0.12, 0.05, d.h * 0.5, 0.03);
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.32, d.d / 2 + 0.015, d.h * 0.12, 0.05, d.h * 0.5, 0.03);
        } else if (d.type === 'bedding') {
          boxAt(beddingParts, d, f, lat, rotY, 0, d.d * 0.14, d.h * 0.52, d.w * 0.92, 0.1, d.d * 0.62);          // blanket
          boxAt(beddingParts, d, f, lat, rotY, 0, d.d * 0.14, d.h * 0.52 + 0.1, d.w * 0.92, 0.035, d.d * 0.2); // folded throw band
          boxAt(pillowParts, d, f, lat, rotY, -d.w * 0.22, -d.d * 0.3, d.h * 0.55, d.w * 0.36, 0.11, d.d * 0.24);
          boxAt(pillowParts, d, f, lat, rotY, d.w * 0.22, -d.d * 0.3, d.h * 0.55, d.w * 0.36, 0.11, d.d * 0.24);
        } else if (d.type === 'side-table') {
          boxAt(sideTableParts, d, f, lat, rotY, 0, 0, 0.5, 0.46, 0.05, 0.46);
          boxAt(sideTableParts, d, f, lat, rotY, 0, 0, 0.05, 0.08, 0.45, 0.08);   // column foot on base top (lane V09R155)
          boxAt(sideTableParts, d, f, lat, rotY, 0, 0, 0, 0.3, 0.05, 0.3);
          boxAt(propB, d, f, lat, rotY, 0.05, 0.03, 0.55, 0.16, 0.05, 0.12);   // book on top
        } else if (d.type === 'dining-set') {
          boxAt(diningParts, d, f, lat, rotY, 0, 0, 0.72, 1.7, 0.06, 0.95);
          [[-0.75, -0.38], [0.75, -0.38], [-0.75, 0.38], [0.75, 0.38]].forEach(function (lp) { boxAt(diningParts, d, f, lat, rotY, lp[0], lp[1], 0, 0.07, 0.72, 0.07); });
          [[-0.45, -0.72], [0.45, -0.72], [-0.45, 0.72], [0.45, 0.72]].forEach(function (cp) {
            boxAt(diningParts, d, f, lat, rotY, cp[0], cp[1], 0.44, 0.42, 0.05, 0.42);
            boxAt(diningParts, d, f, lat, rotY, cp[0], cp[1] + (cp[1] < 0 ? -0.2 : 0.2), 0.44, 0.40, 0.5, 0.05);
            [-0.16, 0.16].forEach(function (lx) { [-0.16, 0.16].forEach(function (lz) { boxAt(diningParts, d, f, lat, rotY, cp[0] + lx, cp[1] + lz, 0, 0.05, 0.44, 0.05); }); });   // chair legs (seats floated legless; lane V09R155)
          });
          boxAt(propC, d, f, lat, rotY, 0, 0, 0.78, 0.3, 0.06, 0.2);   // centrepiece
        } else if (d.type === 'kitchen-counter') {
          boxAt(kitchenParts, d, f, lat, rotY, 0, 0, 0, 1.6, 0.86, 0.66);
          boxAt(kitchenParts, d, f, lat, rotY, 0, 0, 0.86, 1.66, 0.06, 0.72);
          boxAt(propA, d, f, lat, rotY, -0.4, 0.05, 0.92, 0.24, 0.12, 0.24);   // pot read (rests on counter top; lane V09R155)
          boxAt(propB, d, f, lat, rotY, 0.35, -0.05, 0.92, 0.3, 0.04, 0.2);    // board read
        } else if (d.type === 'window-treatment') {
          // E12 variants (0 curtain pair / 1 blind / 2 frame reveal) over a shared deep reveal
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.02, d.y - d.h / 2 - 0.1, d.w + 0.26, d.h + 0.2, 0.03);   // reveal back plate
          boxAt(windowGlass, d, f, lat, rotY, 0, 0.05, d.y - d.h / 2, d.w, d.h, 0.03);   // glass back on reveal plate (lane V09R155)
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.1, d.y + d.h / 2, d.w + 0.16, 0.06, 0.05);
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.1, d.y - d.h / 2 - 0.06, d.w + 0.16, 0.06, 0.05);
          [-1, 1].forEach(function (s) {
            boxAt(windowFrames, d, f, lat, rotY, s * (d.w / 2 + 0.03), 0.085, d.y - d.h / 2 - 0.03, 0.06, d.h + 0.12, 0.04);
          });
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.1, d.y - d.h / 2, 0.04, d.h, 0.04);   // centre mullion (spans the glass; floated above it at d.y)
          if (d.variant === 1) {   // blind: slats over the upper glass + bottom rail
            for (var sl2 = 0; sl2 < 6; sl2++) boxAt(windowFrames, d, f, lat, rotY, 0, 0.08, d.y + d.h / 2 - 0.16 - sl2 * 0.13, d.w - 0.04, 0.045, 0.03);   // slats on glass face (lane V09R155)
            boxAt(windowFrames, d, f, lat, rotY, 0, 0.085, d.y + d.h / 2 - 0.98, d.w - 0.02, 0.06, 0.04);
            boxAt(windowFrames, d, f, lat, rotY, d.w / 2 - 0.08, 0.1, d.y - d.h / 2 + 0.3, 0.03, d.h - 0.4, 0.03);   // pull cord read
          } else if (d.variant === 2) {   // frame reveal: deep side reveals + protruding sill, glass left bare
            [-1, 1].forEach(function (s) { boxAt(windowFrames, d, f, lat, rotY, s * (d.w / 2 + 0.09), 0.05, d.y - d.h / 2 - 0.03, 0.07, d.h + 0.10, 0.14); });
            boxAt(windowFrames, d, f, lat, rotY, 0, 0.115, d.y - d.h / 2 - 0.1, d.w + 0.3, 0.06, 0.16);   // sill ledge (back on reveal plate; lane V09R155)
            boxAt(windowFrames, d, f, lat, rotY, 0, 0.1, d.y + d.h * 0.18, d.w, 0.04, 0.03);   // transom bar
          } else {   // curtain pair: drapes + tiebacks + valance
            [-1, 1].forEach(function (s) {
              boxAt(windowDrapes, d, f, lat, rotY, s * (d.w / 2 - 0.09), 0.1, d.y - d.h / 2 - 0.02, 0.18, d.h + 0.02, 0.04);   // drape top below valance top (lane V09R155)
              boxAt(windowFrames, d, f, lat, rotY, s * (d.w / 2 - 0.09), 0.13, d.y - 0.05, 0.2, 0.05, 0.03);   // tieback band
            });
            boxAt(windowDrapes, d, f, lat, rotY, 0, 0.115, d.y + d.h / 2 - 0.14, d.w + 0.1, 0.16, 0.05);   // valance
          }
        } else if (d.type === 'lamp') {
          boxAt(lampBases, d, f, lat, rotY, 0, 0, 0, 0.30, 0.05, 0.30);
          boxAt(lampBases, d, f, lat, rotY, 0, 0, 0.05, 0.05, 1.13, 0.05);   // pole top meets shade (lane V09R155)
          boxAt(lampShades, d, f, lat, rotY, 0, 0, 1.18, 0.36, 0.24, 0.36);
          boxAt(lampShades, d, f, lat, rotY, 0, 0, 1.42, 0.24, 0.04, 0.24);
        } else if (d.type === 'tabletop-props') {
          var pv = d.variant || 0;
          if (pv === 1) {   // papers + mug + pen pot (props rest on host top d.h; lane V09R155)
            boxAt(propC, d, f, lat, rotY, -d.w * 0.2, d.d * 0.1, d.h, 0.4, 0.015, 0.3);
            boxAt(propA, d, f, lat, rotY, d.w * 0.28, -d.d * 0.22, d.h, 0.1, 0.11, 0.1);
            boxAt(propB, d, f, lat, rotY, -d.w * 0.34, -d.d * 0.24, d.h, 0.09, 0.14, 0.09);
          } else if (pv === 2) {   // plant pot + stacked books
            boxAt(propC, d, f, lat, rotY, d.w * 0.3, -d.d * 0.2, d.h, 0.14, 0.12, 0.14);
            boxAt(propA, d, f, lat, rotY, d.w * 0.3, -d.d * 0.2, d.h + 0.12, 0.2, 0.12, 0.2);
            boxAt(propB, d, f, lat, rotY, -d.w * 0.28, -d.d * 0.18, d.h, 0.3, 0.06, 0.22);
            boxAt(propA, d, f, lat, rotY, -d.w * 0.28, -d.d * 0.18, d.h + 0.06, 0.26, 0.05, 0.19);
          } else if (pv === 3) {   // mini lamp + tray
            boxAt(lampBases, d, f, lat, rotY, -d.w * 0.3, -d.d * 0.22, d.h, 0.05, 0.3, 0.05);
            boxAt(lampShades, d, f, lat, rotY, -d.w * 0.3, -d.d * 0.22, d.h + 0.30, 0.2, 0.13, 0.2);
            boxAt(propC, d, f, lat, rotY, d.w * 0.18, d.d * 0.08, d.h, 0.44, 0.03, 0.3);
          } else {
            boxAt(propA, d, f, lat, rotY, -d.w * 0.26, -d.d * 0.20, d.h, 0.34, 0.07, 0.24);
            boxAt(propB, d, f, lat, rotY, -d.w * 0.26, -d.d * 0.20, d.h + 0.07, 0.28, 0.06, 0.20);
            boxAt(propC, d, f, lat, rotY, d.w * 0.24, -d.d * 0.18, d.h, 0.30, 0.10, 0.22);
            boxAt(propB, d, f, lat, rotY, 0, -d.d * 0.28, d.h, 0.16, 0.16, 0.16);
          }
        } else if (d.type === 'cell-front') {   // lane V09R10: dungeon cell bars + door frame in front of the rack row
          var nb = Math.max(3, Math.floor(d.w / 0.18));
          for (var cb = 0; cb <= nb; cb++) boxAt(cellBars, d, f, lat, rotY, -d.w / 2 + cb * (d.w / nb), 0, 0, 0.035, d.h, 0.035);
          boxAt(cellBars, d, f, lat, rotY, 0, 0, d.h - 0.05, d.w, 0.06, 0.05);
          boxAt(cellBars, d, f, lat, rotY, 0, 0, 0.55, d.w, 0.05, 0.045);
          [-0.32, 0.32].forEach(function (s) { boxAt(cellBars, d, f, lat, rotY, s, 0.01, 0, 0.06, 1.9, 0.06); });   // cell door posts
          boxAt(cellBars, d, f, lat, rotY, 0, 0.01, 1.9, 0.7, 0.06, 0.06);   // door lintel
          boxAt(brassParts, d, f, lat, rotY, 0.26, 0.03, 1.0, 0.05, 0.16, 0.05);   // door handle read
        } else if (d.type === 'forge-furnace') {   // lane V09R10: furnace body, fire mouth, chimney, quench barrel, ingots
          boxAt(furnaceParts, d, f, lat, rotY, 0, 0, 0, 1.5, 1.45, 0.85);
          boxAt(furnaceParts, d, f, lat, rotY, 0, 0, 1.45, 1.2, 0.18, 0.7);
          boxAt(fireParts, d, f, lat, rotY, 0, 0.44, 0.28, 0.62, 0.5, 0.04);   // fire mouth glow
          boxAt(fireParts, d, f, lat, rotY, 0, 0.44, 0.86, 0.4, 0.1, 0.04);
          boxAt(furnaceParts, d, f, lat, rotY, -0.3, -0.1, 1.6, 0.34, Math.max(0.4, d.h - 1.6), 0.34);   // chimney to ceiling
          boxAt(furnaceParts, d, f, lat, rotY, 1.05, 0.25, 0, 0.5, 0.62, 0.5);   // quench barrel
          boxAt(brassParts, d, f, lat, rotY, 1.05, 0.25, 0.62, 0.44, 0.05, 0.44);
          [-0.2, 0.05, 0.3].forEach(function (s, k) { boxAt(brassParts, d, f, lat, rotY, -1.0 + s * 0.4, 0.3, k * 0.08, 0.34, 0.08, 0.16); });   // ingot stack (resting, no inter-ingot gap; lane V09R155)
        } else if (d.type === 'vault-door') {   // lane V09R10: bank vault door read on the back wall
          boxAt(vaultParts, d, f, lat, rotY, 0, 0, 0, 1.9, 2.35, 0.1);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.06, 2.3, 1.7, 0.07, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.06, 0.05, 1.7, 0.07, 0.05);
          [-0.85, 0.85].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s, 0.06, 0.12, 0.07, 2.18, 0.05); });   // side rails butt between head/sill rails (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, 0, 0.07, 1.12, 0.9, 0.06, 0.05);   // wheel spokes
          boxAt(brassParts, d, f, lat, rotY, 0, 0.07, 0.72, 0.06, 0.86, 0.04);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.085, 1.06, 0.18, 0.18, 0.06);   // hub
        } else if (d.type === 'onair-sign') {   // lane V09R10: broadcast ON AIR sign + mic stands at the desk
          var omesh = new THREE.Mesh(signPlane, shopSignMat('ON AIR'));
          omesh.position.set(d.x, d.y, d.z); omesh.rotation.y = rotY; omesh.scale.set(d.w, d.h, 1); omesh.name = 'int3-onair-sign';
          g.add(omesh); own.push(omesh);
          var mOff = (d.deskZ != null ? d.deskZ - d.z : 0.55);   // wall-to-desk distance: mics stand on the desk, arms toward the host seat
          [-0.55, 0.55].forEach(function (s) {
            boxAt(studioParts, d, f, lat, rotY, s, mOff - 0.3, 0.92, 0.04, 0.5, 0.04);   // mic stand pole above desk height
            boxAt(studioParts, d, f, lat, rotY, s, mOff - 0.48, 1.4, 0.03, 0.04, 0.34);   // mic arm toward host seat (side faces clear of pole; lane V09R155)
            boxAt(fireParts, d, f, lat, rotY, s, mOff - 0.62, 1.36, 0.09, 0.12, 0.09);   // mic head read
          });
        } else if (d.type === 'studio-backdrop') {   // lane V09R10: creator-studio backdrop + two light stands
          boxAt(wallInsets, d, f, lat, rotY, 0, 0.02, 0, d.w, 2.25, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.04, 2.25, d.w + 0.1, 0.05, 0.05);
          [-1, 1].forEach(function (s) {
            boxAt(studioParts, d, f, lat, rotY, s * (d.w / 2 + 0.45), 0.7, 0, 0.05, 1.7, 0.05);
            boxAt(lampShades, d, f, lat, rotY, s * (d.w / 2 + 0.45), 0.7, 1.70, 0.34, 0.22, 0.34);   // shade on stand pole top (lane V09R155)
          });
        } else if (d.type === 'hero-display') {   // lane V09R11: category hero on the counter riser, clear of the slice display at +0.08w
          var hx0 = -d.w * 0.30, hy0 = d.h + 0.09, hz0 = -d.d / 2 + 0.14;
          boxAt(heroDark, d, f, lat, rotY, hx0, hz0, hy0, 0.62, 0.04, 0.3);
          if (d.cat === 'mounts') {   // saddle read: seat, pommel, cantle, stirrup strips, race pennant
            boxAt(heroCat, d, f, lat, rotY, hx0, hz0, hy0 + 0.04, 0.44, 0.1, 0.24);
            boxAt(heroCat, d, f, lat, rotY, hx0 - 0.2, hz0, hy0 + 0.14, 0.07, 0.12, 0.2);
            boxAt(heroCat, d, f, lat, rotY, hx0 + 0.2, hz0, hy0 + 0.14, 0.07, 0.16, 0.2);
            [-0.1, 0.1].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, hx0 + s, hz0 + 0.14, hy0 + 0.04, 0.03, 0.16, 0.03); });
            boxAt(heroDark, d, f, lat, rotY, hx0 + 0.3, hz0 - 0.05, hy0 + 0.04, 0.03, 0.5, 0.03);
            boxAt(heroCat, d, f, lat, rotY, hx0 + 0.38, hz0 - 0.05, hy0 + 0.42, 0.16, 0.1, 0.02);
          } else if (d.cat === 'ships') {   // hull model: stepped hull, mast, sail panel, lantern
            boxAt(heroDark, d, f, lat, rotY, hx0, hz0, hy0 + 0.04, 0.56, 0.09, 0.16);
            boxAt(heroCat, d, f, lat, rotY, hx0, hz0, hy0 + 0.13, 0.46, 0.08, 0.13);
            boxAt(heroDark, d, f, lat, rotY, hx0, hz0, hy0 + 0.21, 0.03, 0.42, 0.03);
            boxAt(heroCat, d, f, lat, rotY, hx0 + 0.1, hz0, hy0 + 0.3, 0.2, 0.26, 0.02);
            boxAt(brassParts, d, f, lat, rotY, hx0 - 0.24, hz0, hy0 + 0.2, 0.05, 0.07, 0.05);
          } else if (d.cat === 'health') {   // vial row + herb bundle
            [-0.18, -0.06, 0.06, 0.18].forEach(function (s, k) { boxAt(heroCat, d, f, lat, rotY, hx0 + s, hz0, hy0 + 0.04, 0.07, 0.16 + (k % 2) * 0.08, 0.07); });
            boxAt(cropParts, d, f, lat, rotY, hx0 + 0.3, hz0, hy0 + 0.04, 0.12, 0.14, 0.12);
          } else {   // items: featured gear stack with an upright blade read
            boxAt(heroCat, d, f, lat, rotY, hx0, hz0, hy0 + 0.04, 0.4, 0.1, 0.22);
            boxAt(heroCat, d, f, lat, rotY, hx0 - 0.04, hz0, hy0 + 0.14, 0.3, 0.09, 0.18);
            boxAt(brassParts, d, f, lat, rotY, hx0 + 0.12, hz0, hy0 + 0.2, 0.04, 0.34, 0.1);   // blade foot in gear stack (lane V09R155)
          }
        } else if (d.type === 'stall-canopy') {   // lane V09R11 + roof finish (2026-12-01) + real-shop pass (2026-12-01): each stall is a specialized shop — canopy shape/colour, hanging wares and shop mat follow its trade
          var shopCat = shopCatOf(d.n), cp = shopParts(shopCat), sv = ((d.n || 1) - 1) % 3;
          [-1, 1].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx * (d.w / 2 - 0.06), -(d.d / 2 - 0.06), 0, 0.06, 2.5, 0.06); boxAt(brassParts, d, f, lat, rotY, sx * (d.w / 2 - 0.06), -(d.d / 2 - 0.06), 2.5, 0.1, 0.12, 0.1); });   // back posts + finials only — front posts come from the stall template (declutter 2026-12-01: was doubled)
          boxAt(shopClothParts, d, f, lat, rotY, 0, 0, 2.5, d.w + 0.34, 0.06, d.d + 0.34);   // eave tier (cloth)
          if (shopCat === 'mounts') {   // stepped gable read + race pennants on the ridge
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.56, d.w * 0.82, 0.05, d.d * 0.74);
            boxAt(shopClothParts, d, f, lat, rotY, 0, 0, 2.61, d.w * 0.58, 0.05, d.d * 0.5);
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.66, d.w * 0.34, 0.05, d.d * 0.3);
            boxAt(brassParts, d, f, lat, rotY, 0, 0, 2.71, d.w * 0.42, 0.04, 0.1);          // ridge cap
            [-1, 1].forEach(function (sx) { boxAt(brassParts, d, f, lat, rotY, sx * d.w * 0.3, 0, 2.61, 0.03, 0.48, 0.03); boxAt(cp, d, f, lat, rotY, sx * d.w * 0.3 + 0.09, 0, 2.98, 0.16, 0.09, 0.02); });   // pennant poles + flags (poles rest on the mid-tier top 2.61; at 2.75 they floated 0.09 clear of the cloth tier, carrying the flags; lane V09R158)
          } else if (shopCat === 'ships') {   // flat sail canopy on mast poles + hanging lantern
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.57, d.w * 0.94, 0.04, d.d * 0.88);
            boxAt(shopClothParts, d, f, lat, rotY, 0, 0, 2.61, d.w * 0.7, 0.04, d.d * 0.6);   // sail tier 2 rests on tier 1 top 2.61 (at 2.62 it floated 0.01 clear; lane V09R159)
            [-1, 1].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx * (d.w / 2 - 0.06), d.d / 2 - 0.06, 2.5, 0.05, 0.42, 0.05); boxAt(brassParts, d, f, lat, rotY, sx * (d.w / 2 - 0.06), d.d / 2 - 0.06, 2.92, 0.09, 0.09, 0.09); });   // mast poles rise from the front posts
            boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 - 0.06, 2.9, d.w - 0.12, 0.02, 0.02);   // rigging line between masts
            boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 - 0.06, 2.68, 0.02, 0.22, 0.02); boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.06, 2.52, 0.13, 0.16, 0.13);   // lantern on its drop (visible emitter)
          } else if (shopCat === 'health') {   // soft domed steps + herb bundles at the eave corners
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.56, d.w * 0.8, 0.05, d.d * 0.72);
            boxAt(shopClothParts, d, f, lat, rotY, 0, 0, 2.61, d.w * 0.56, 0.05, d.d * 0.48);
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.66, d.w * 0.32, 0.05, d.d * 0.28);
            boxAt(brassParts, d, f, lat, rotY, 0, 0, 2.71, 0.12, 0.06, 0.12);          // dome cap
            [-1, 1].forEach(function (sx) { boxAt(brassParts, d, f, lat, rotY, sx * (d.w / 2 - 0.12), d.d / 2 - 0.08, 2.3, 0.02, 0.2, 0.02); boxAt(cropParts, d, f, lat, rotY, sx * (d.w / 2 - 0.12), d.d / 2 - 0.08, 2.08, 0.13, 0.22, 0.13); });   // hanging herb bundles
          } else {   // items/gadgets: stepped tiers with band seams (the original roof finish, trade-coloured)
            boxAt(cp, d, f, lat, rotY, 0, 0, 2.56, d.w * 0.86, 0.05, d.d * 0.8);       // striped mid tier
            boxAt(shopClothParts, d, f, lat, rotY, 0, 0, 2.61, d.w * 0.62, 0.05, d.d * 0.54);   // upper tier
            boxAt(brassParts, d, f, lat, rotY, 0, 0, 2.66, d.w * 0.4, 0.05, 0.12);          // ridge cap
            [-0.36, -0.12, 0.12, 0.36].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * d.w, 0, 2.575, 0.05, 0.02, d.d * 0.8 + 0.02); });   // canopy band seams (proud of mid-tier faces)
          }
          boxAt(shopClothParts, d, f, lat, rotY, 0, d.d / 2 + 0.14, 2.3, d.w + 0.34, 0.2, 0.04);   // front valance
          var scN = 5 + sv * 2;   // scallop rhythm varies per shop (5/7/9)
          for (var sc = 0; sc < scN; sc++) boxAt(sc % 2 ? cp : shopClothParts, d, f, lat, rotY, -d.w / 2 + (sc + 0.5) * (d.w / scN), d.d / 2 + 0.14, 2.22, d.w / scN * 0.72, 0.09, 0.045);   // scalloped valance drops
          [-1, 1].forEach(function (sx) { boxAt(shopClothParts, d, f, lat, rotY, sx * (d.w / 2 + 0.15), 0, 2.32, 0.04, 0.18, d.d + 0.24); });   // side valances (butt the front valance back face)
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.16, 2.47, d.w * 0.9, 0.03, 0.05);   // under-eave warm strip (top touches eave underside)
          [-0.25, 0.25].forEach(function (s, hi) {   // hanging wares on strings — two, tidy, trade-true (declutter 2026-12-01: was four competing with the sign)
            boxAt(brassParts, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 2.27, 0.02, 0.25, 0.02);
            if (shopCat === 'mounts') { boxAt(brassParts, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 2.02, 0.16, 0.2, 0.03); boxAt(cp, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 2.1, 0.1, 0.04, 0.04); }   // bridle ring + strap
            else if (shopCat === 'health') { boxAt(cropParts, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 1.98, 0.13, 0.24, 0.13); }   // herb bundle
            else if (shopCat === 'ships') { boxAt(warmStrips, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 2.02, 0.11, 0.18, 0.11); }   // small lantern (visible emitter)
            else { boxAt(cp, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 1.98, 0.14, 0.22, 0.1); boxAt(brassParts, d, f, lat, rotY, s * d.w, d.d / 2 - 0.1, 2.2, 0.16, 0.03, 0.12); }   // tool pouch + clasp
          });
          boxAt(runnerParts, d, f, lat, rotY, 0, d.d / 2 + 0.52, 0.04, 2.0, 0.014, 0.72);   // shop mat before the counter (flat dressing, aisle stays walkable; rests on slab top 0.04 — at 0.045 the mat+border floated, border 0.01 clear; lane V09R160)
          boxAt(cp, d, f, lat, rotY, 0, d.d / 2 + 0.86, 0.045, 2.0, 0.016, 0.06);   // trade-coloured mat border
        } else if (d.type === 'rack-lights') {   // lane V09R11: techlab rack status strips + cable run
          [0.45, 0.95, 1.45, 1.9].forEach(function (y, k) { boxAt(k % 2 ? shelfGlow : warmStrips, d, f, lat, rotY, 0, d.d / 2 + 0.01, y, d.w * 0.8, 0.04, 0.02); });   // strip backs on rack face (lane V09R155)
          boxAt(heroDark, d, f, lat, rotY, d.w / 2 - 0.05, d.d / 2 + 0.01, 0.1, 0.05, 1.9, 0.03);
        } else if (d.type === 'lab-board' || d.type === 'plot-map' || d.type === 'class-board') {   // lane V09R11: wall boards
          var bh = d.type === 'class-board' ? 1.4 : 1.3, by = d.type === 'class-board' ? 1.15 : 1.35;
          boxAt(boardParts, d, f, lat, rotY, 0, 0, by, d.w, bh, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.03, by + bh, d.w + 0.06, 0.05, 0.05);
          if (d.type === 'plot-map') {
            [-0.25, 0.25].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * d.w, 0.0375, by + 0.1, 0.03, bh - 0.2, 0.02); });   // grid/markers on board face (lane V09R155)
            boxAt(brassParts, d, f, lat, rotY, 0, 0.0325, by + bh / 2, d.w - 0.2, 0.03, 0.015);
            [-0.37, -0.12, 0.12, 0.37].forEach(function (s, k) { boxAt(heroCat, d, f, lat, rotY, s * d.w, 0.0325, by + 0.25 + (k % 2) * 0.55, 0.22, 0.3, 0.015); });
          } else {
            [0.3, 0.55, 0.8].forEach(function (fr) { boxAt(warmStrips, d, f, lat, rotY, -d.w * 0.08, 0.0325, by + bh * fr, d.w * 0.7, 0.025, 0.015); });
          }
          if (d.type !== 'class-board') {
            var bmesh = new THREE.Mesh(signPlane, shopSignMat(d.type === 'lab-board' ? 'NEXUS LAB' : 'PLOT MAP'));
            bmesh.position.set(d.x + f[0] * 0.06, by + bh + 0.22, d.z + f[1] * 0.06); bmesh.rotation.y = rotY; bmesh.scale.set(1.5, 0.34, 1); bmesh.name = 'int3-board-sign:' + d.type;   // sign foot on brass rail top
            g.add(bmesh); own.push(bmesh);
          }
        } else if (d.type === 'queue-rails') {   // lane V09R11: deed-office queue rails before the counters
          var nq = Math.max(2, Math.floor(d.w / 1.6));
          for (var qi = 0; qi <= nq; qi++) boxAt(heroDark, d, f, lat, rotY, -d.w / 2 + qi * (d.w / nq), 0, 0, 0.05, 0.9, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.86, d.w, 0.045, 0.045);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.5, d.w, 0.035, 0.035);
        } else if (d.type === 'bar-shelves') {   // lane V09R11: hall bar back-shelves with bottle reads, mounted on the bar's back edge
          var bz = -d.d / 2 + 0.08;
          boxAt(boardParts, d, f, lat, rotY, 0, bz - 0.03, d.h, d.w, 1.3, 0.04);
          [0.12, 0.55, 0.98].forEach(function (yo, lvl) {
            boxAt(shelfBoards, d, f, lat, rotY, 0, bz + 0.08, d.h + yo, d.w * 0.94, 0.04, 0.2);
            for (var bi = 0; bi < 7; bi++) boxAt((bi + lvl) % 3 ? heroCat : brassParts, d, f, lat, rotY, -d.w * 0.4 + bi * d.w * 0.13, bz + 0.08, d.h + yo + 0.04, 0.07, 0.2 + ((bi + lvl) % 2) * 0.07, 0.07);
          });
        } else if (d.type === 'grow-greenery') {   // lane V09R11: farm grow-rack crop rows + grow-light strips
          [0.45, 1.1, 1.75].forEach(function (y) {
            boxAt(cropParts, d, f, lat, rotY, 0, 0, y, d.w * 0.88, 0.2, d.d * 0.66);
            boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.04, y + 0.34, d.w * 0.9, 0.03, 0.04);
          });
        } else if (d.type === 'harvest-crates') {   // lane V09R11: farm harvest crates by the market counter
          [-0.38, 0.38].forEach(function (s) {
            boxAt(heroDark, d, f, lat, rotY, s, 0, 0, 0.68, 0.42, 0.5);
            boxAt(cropParts, d, f, lat, rotY, s, 0, 0.42, 0.6, 0.12, 0.42);
          });
        } else if (d.type === 'dome-ribs') {   // lane V09R11: sand-dome arched ceiling ribs + emissive seams
          [-0.25, 0, 0.25].forEach(function (zf) {
            for (var rk = -4; rk <= 4; rk++) {
              var ry = d.h - 0.18 - Math.pow(Math.abs(rk) / 4, 2) * 0.95;
              boxAt(wallInsets, d, f, lat, rotY, rk * (d.w / 9), zf * d.d, ry, d.w / 9, 0.13, 0.2);   // butt-jointed segments (lane V09R155)
              boxAt(heroDark, d, f, lat, rotY, rk * (d.w / 9), zf * d.d, ry + 0.13, 0.03, d.h - ry - 0.13, 0.03);   // hanger rod to ceiling (segments floated; lane V09R155)
              boxAt(warmStrips, d, f, lat, rotY, rk * (d.w / 9), zf * d.d, ry + 0.13, d.w / 9, 0.03, 0.05);
            }
          });
        } else if (d.type === 'gallery-plinth') {   // lane V09R11: gallery centre plinth + faceted sculpture read
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 0.9, 1.0, 0.9);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 1.0, 0.95, 0.05, 0.95);
          boxAt(heroCat, d, f, lat, rotY, -0.08, 0.05, 1.05, 0.34, 0.3, 0.3);
          boxAt(brassParts, d, f, lat, rotY, 0.1, -0.06, 1.35, 0.24, 0.26, 0.22);
          boxAt(heroCat, d, f, lat, rotY, 0.02, 0.08, 1.61, 0.14, 0.2, 0.14);
        } else if (d.type === 'tower-ring') {   // lane V09R12: sand-tower ceiling seam-glow ring
          var rr2 = Math.min(d.w, d.d) * 0.32;
          for (var rk2 = 0; rk2 < 16; rk2++) {
            var ang = rk2 / 16 * Math.PI * 2;
            ringParts.push([d.x + Math.cos(ang) * rr2, d.h - 0.05, d.z + Math.sin(ang) * rr2, 0.34, 0.05, 0.1, -ang]);   // ring on ceiling (lane V09R155)
          }
          boxAt(warmStrips, d, f, lat, rotY, 0, 0, d.h - 0.04, 0.5, 0.04, 0.5);
        } else if (d.type === 'solar-band') {   // lane V09R12: sand-tower solar-wing window band
          boxAt(windowGlass, d, f, lat, rotY, 0, 0.01, 1.5, d.w, 1.1, 0.03);
          [-0.5, -0.25, 0, 0.25, 0.5].forEach(function (s) { boxAt(windowFrames, d, f, lat, rotY, s * d.w, 0.03, 1.5, 0.05, 1.12, 0.04); });   // mullion tops embed top rail (lane V09R155)
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.03, 2.6, d.w + 0.08, 0.06, 0.05);
          boxAt(windowFrames, d, f, lat, rotY, 0, 0.03, 1.44, d.w + 0.08, 0.06, 0.05);
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.02, 1.41, d.w * 0.9, 0.03, 0.03);   // strip top meets bottom rail
        } else if (d.type === 'corner-fill') {   // lane V09R12: sand-tower dead-corner planter + storage read
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 0.7, 0.42, 0.7);
          boxAt(cropParts, d, f, lat, rotY, 0, 0, 0.42, 0.55, 0.4, 0.55);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.82, 0.6, 0.04, 0.6);
        } else if (d.type === 'operator-screens' || d.type === 'desk-screen') {   // lane V09R12: lit screens on comms/desk tops
          boxAt(kioskDark, d, f, lat, rotY, 0, -d.d / 2 + 0.16, d.h, 0.62, 0.42, 0.03);
          boxAt(accentGlass, d, f, lat, rotY, 0, -d.d / 2 + 0.18, d.h + 0.03, 0.54, 0.34, 0.02);
          boxAt(kioskDark, d, f, lat, rotY, 0, -d.d / 2 + 0.16, d.h - 0.02, 0.1, 0.04, 0.08);
          if (d.type === 'operator-screens') {
            boxAt(kioskDark, d, f, lat, rotY, -d.w * 0.3, -d.d / 2 + 0.17, d.h, 0.4, 0.3, 0.03);   // side screen faces clear of main panel (lane V09R155)
            boxAt(warmStrips, d, f, lat, rotY, d.w * 0.3, -d.d / 2 + 0.185, d.h + 0.1, 0.3, 0.05, 0.02);
          }
        } else if (d.type === 'stair-rail') {   // lane V09R12: sand-stepped stair rail + tread edge lighting
          var sLen = Math.max(d.w, d.d), sWid = Math.min(d.w, d.d), sN = Math.max(3, Math.floor(sLen / 0.85));
          for (var si = 0; si <= sN; si++) {
            var sFrac = si / sN, sAlong = (sFrac - 0.5) * sLen, sY = 0.2 + sFrac * (d.h - 2.1);
            var sLat = d.w >= d.d ? sAlong : sWid / 2 - 0.05, sFwd = d.w >= d.d ? sWid / 2 - 0.05 : sAlong;
            boxAt(heroDark, d, f, lat, rotY, sLat, sFwd, sY, 0.05, 0.85, 0.05);
            boxAt(brassParts, d, f, lat, rotY, sLat, sFwd, sY + 0.85, d.w >= d.d ? sLen / sN + 0.05 : 0.05, 0.045, d.w >= d.d ? 0.05 : sLen / sN + 0.05);
            boxAt(warmStrips, d, f, lat, rotY, d.w >= d.d ? sAlong : 0, d.w >= d.d ? 0 : sAlong, sY - 0.16, d.w >= d.d ? 0.06 : sWid * 0.9, 0.025, d.w >= d.d ? sWid * 0.9 : 0.06);
          }
        } else if (d.type === 'terrace-sign') {   // lane V09R12: sand-stepped roof-terrace doorway read + signage
          boxAt(windowGlass, d, f, lat, rotY, 0, -d.d / 2 + 0.005, 0, d.w + 0.5, 2.3, 0.03);   // doorway glass floor to frame rail (lane V09R155)
          boxAt(windowFrames, d, f, lat, rotY, 0, -d.d / 2 + 0.015, 2.3, d.w + 0.6, 0.07, 0.05);
          var tmesh = new THREE.Mesh(signPlane, shopSignMat('ROOF TERRACE'));
          tmesh.position.set(d.x + f[0] * (-d.d / 2 + 0.02), 2.46, d.z + f[1] * (-d.d / 2 + 0.02)); tmesh.rotation.y = rotY; tmesh.scale.set(1.4, 0.32, 1); tmesh.name = 'int3-terrace-sign';   // sign on doorway frame
          g.add(tmesh); own.push(tmesh);
        } else if (d.type === 'step-shelves') {   // lane V09R12: sand-stepped stepped wall shelves
          [0.7, 1.15, 1.6].forEach(function (y, lvl) {
            boxAt(shelfBoards, d, f, lat, rotY, -lvl * 0.18, 0.12, y, d.w - lvl * 0.36, 0.04, 0.24);
            boxAt(bookA, d, f, lat, rotY, -d.w * 0.3, 0.12, y + 0.04, 0.3, 0.22, 0.16);
            boxAt(bookC, d, f, lat, rotY, d.w * 0.12 - lvl * 0.1, 0.12, y + 0.04, 0.24, 0.18, 0.16);
          });
        } else if (d.type === 'civic-crest' || d.type === 'office-directory' || d.type === 'home-identity') {   // lane V09R12: identity/directory wall boards
          boxAt(boardParts, d, f, lat, rotY, 0, 0, 1.3, d.w, 1.3, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.03, 2.6, d.w + 0.06, 0.05, 0.05);
          if (d.type === 'home-identity') {
            [-0.3, 0, 0.3].forEach(function (s, k) { boxAt(artPanels, d, f, lat, rotY, s * d.w, 0.035, 1.55 + (k % 2) * 0.45, 0.34, 0.4, 0.02); });   // panels on board face (lane V09R155)
          } else {
            [0.35, 0.6, 0.85].forEach(function (fr) { boxAt(warmStrips, d, f, lat, rotY, -d.w * 0.08, 0.0325, 1.3 + 1.3 * fr, d.w * 0.7, 0.025, 0.015); });
            boxAt(heroCat, d, f, lat, rotY, -d.w * 0.38, 0.035, 2.15, 0.24, 0.3, 0.02);   // crest/emblem read
          }
          var cmesh = new THREE.Mesh(signPlane, shopSignMat(d.type === 'civic-crest' ? 'CIVIC DIRECTORY' : d.type === 'office-directory' ? 'OFFICE DIRECTORY' : 'HOME'));
          cmesh.position.set(d.x + f[0] * 0.06, 2.82, d.z + f[1] * 0.06); cmesh.rotation.y = rotY; cmesh.scale.set(1.5, 0.34, 1); cmesh.name = 'int3-board-sign:' + d.type;   // sign foot on rail top
          g.add(cmesh); own.push(cmesh);
        } else if (d.type === 'sparks-kiosk') {   // lane V09R12: bank SPARKS kiosk dressing on bank terminals
          boxAt(kioskBody, d, f, lat, rotY, 0, d.d / 2 + 0.02, 0.1, d.w * 0.9, d.h * 0.92, 0.04);   // panel back on terminal face (lane V09R155)
          boxAt(accentGlass, d, f, lat, rotY, 0, d.d / 2 + 0.05, d.h * 0.55, d.w * 0.7, 0.4, 0.02);
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 + 0.05, d.h * 0.95, d.w * 0.8, 0.04, 0.02);
          var kmesh = new THREE.Mesh(signPlane, shopSignMat('SPARKS'));
          kmesh.position.set(d.x + f[0] * (d.d / 2 + 0.08), d.h * 0.92 + 0.2, d.z + f[1] * (d.d / 2 + 0.08)); kmesh.rotation.y = rotY; kmesh.scale.set(0.7, 0.2, 1); kmesh.name = 'int3-sparks-kiosk-sign';   // sign foot on panel top
          g.add(kmesh); own.push(kmesh);
        } else if (d.type === 'weapon-rack') {   // lane V09R12: forge weapon/tool rack
          boxAt(boardParts, d, f, lat, rotY, 0, 0, 0.8, d.w, 1.5, 0.05);
          [1.05, 1.55, 2.05].forEach(function (y, lvl) {
            boxAt(shelfBoards, d, f, lat, rotY, 0, 0.1, y, d.w * 0.92, 0.04, 0.18);
            [-0.35, -0.12, 0.12, 0.35].forEach(function (s, k) { boxAt((k + lvl) % 2 ? brassParts : heroDark, d, f, lat, rotY, s * d.w, 0.12, y + 0.04, 0.05, 0.34, 0.08); });   // weapons rest on shelf boards (lane V09R155)
          });
        } else if (d.type === 'lift-trim') {   // lane V09R12: office lift lobby trim + floor indicator
          [-1, 1].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * (d.w / 2 + 0.06), d.d / 2 + 0.02, 0, 0.07, 2.3, 0.05); });
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.02, 2.3, d.w + 0.2, 0.07, 0.05);
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 + 0.01, 2.42, 0.4, 0.08, 0.02);   // indicator back on lift face (lane V09R155)
        } else if (d.type === 'stall-board') {   // lane V09R12 + sign finish (2026-12-01) + real-shop pass (2026-12-01): framed trade sign naming the shop's trade, stall number kept as its own plate
          var bw2 = Math.min(2.15, d.w * 0.9), bCat = shopCatOf(d.n), bcp = shopParts(bCat);
          var trade = { items: 'GEAR & GADGETS', mounts: 'MOUNT & RACE', ships: 'SHIP CHANDLER', health: 'HEALTH & TONICS' }[bCat];
          [-1, 1].forEach(function (sx) { boxAt(brassParts, d, f, lat, rotY, sx * bw2 * 0.42, d.d / 2 + 0.02, 2.28, 0.04, 0.04, 0.16); });   // bracket arms to the canopy posts line
          boxAt(boardParts, d, f, lat, rotY, 0, d.d / 2 + 0.1, 1.94, bw2, 0.44, 0.04);   // board
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.13, 2.36, bw2 + 0.06, 0.04, 0.03);   // frame head
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.13, 1.92, bw2 + 0.06, 0.04, 0.03);   // frame sill
          [-1, 1].forEach(function (sx) { boxAt(brassParts, d, f, lat, rotY, sx * (bw2 / 2 + 0.01), d.d / 2 + 0.13, 1.96, 0.04, 0.40, 0.03); });   // frame sides (butt between sill top and head bottom)
          boxAt(bcp, d, f, lat, rotY, 0, d.d / 2 + 0.125, 1.9, bw2, 0.045, 0.02);   // trade-coloured sill accent under the board face
          var smesh2 = new THREE.Mesh(signPlane, shopSignMat(trade));   // signage names the shop's trade (real-shop pass 2026-12-01)
          smesh2.position.set(d.x + f[0] * (d.d / 2 + 0.14) + lat[0] * -0.16, 2.13, d.z + f[1] * (d.d / 2 + 0.14) + lat[1] * -0.16); smesh2.rotation.y = rotY; smesh2.scale.set(1.68, 0.34, 1); smesh2.name = 'int3-stall-board';
          g.add(smesh2); own.push(smesh2);
          var nmesh = new THREE.Mesh(signPlane, shopSignMat(String(d.n || 1)));   // unique stall number plate (declutter 2026-12-01: was cycling 1-4, repeating signs read as clutter)
          nmesh.position.set(d.x + f[0] * (d.d / 2 + 0.14) + lat[0] * (bw2 / 2 - 0.19), 2.13, d.z + f[1] * (d.d / 2 + 0.14) + lat[1] * (bw2 / 2 - 0.19)); nmesh.rotation.y = rotY; nmesh.scale.set(0.32, 0.3, 1); nmesh.name = 'int3-stall-number';
          g.add(nmesh); own.push(nmesh);
        } else if (d.type === 'home-kitchen') {   // lane V09R12: home kitchenette counter read
          boxAt(kitchenParts, d, f, lat, rotY, 0, 0, 0, 1.7, 0.88, 0.55);
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.88, 1.8, 0.05, 0.62);
          boxAt(accentGlass, d, f, lat, rotY, -0.3, 0, 0.93, 0.4, 0.03, 0.3);
          boxAt(heroCat, d, f, lat, rotY, 0.5, 0.05, 0.93, 0.14, 0.12, 0.14);
        } else if (d.type === 'stone-floor') {   // lane V09R12: dungeon stone floor slabs + drain grate
          var sTile = 2.0;
          for (var stx = -d.w / 2 + sTile / 2; stx < d.w / 2 - 0.2; stx += sTile) {
            for (var stz = -d.d / 2 + sTile / 2; stz < d.d / 2 - 0.2; stz += sTile) {
              stoneParts.push([d.x + stx, 0.055, d.z + stz, sTile - 0.08, 0.02, sTile - 0.08, 0]);
            }
          }
          boxAt(cellBars, d, f, lat, rotY, 0, 0, 0.07, 0.7, 0.02, 0.7);
        } else if (d.type === 'awning-read') {   // lane V09R12: sand-dome entry awning shade read
          boxAt(canopyParts, d, f, lat, rotY, 0, 0.35, 2.35, d.w, 0.06, 0.75);
          boxAt(canopyParts, d, f, lat, rotY, 0, 0.68, 2.12, d.w - 0.04, 0.24, 0.04);   // valance side faces clear of slab (lane V09R155)
          [-1, 1].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * (d.w / 2 - 0.08), 0.05, 1.7, 0.05, 0.7, 0.05); });
        } else if (d.type === 'desk-chair') {   // lane V09R13: home desk chair read (visual-only; seat/collider removed to fix the placement regression)
          [-0.2, 0.2].forEach(function (sx) { [-0.2, 0.2].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.05, 0.42, 0.05); }); });
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0.42, 0.52, 0.06, 0.52);
          boxAt(heroCat, d, f, lat, rotY, 0, 0, 0.48, 0.46, 0.05, 0.46);
          [-0.2, 0.2].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx, -0.24, 0.48, 0.05, 0.42, 0.05); });
          boxAt(heroDark, d, f, lat, rotY, 0, -0.24, 0.60, 0.5, 0.28, 0.04);   // back panel faces clear of posts (lane V09R155)
        } else if (d.type === 'window-display' || d.type === 'glass-case') {   // lane V09R13: glass display plinth + featured piece
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 1.4, 0.5, 0.7);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.5, 1.44, 0.04, 0.74);
          boxAt(accentGlass, d, f, lat, rotY, 0, 0, 0.54, 1.3, 0.62, 0.6);
          boxAt(heroCat, d, f, lat, rotY, -0.25, 0, 0.54, 0.3, 0.34, 0.3);
          boxAt(brassParts, d, f, lat, rotY, 0.3, 0, 0.54, 0.16, 0.44, 0.16);
        } else if (d.type === 'backoffice-dressing') {   // lane V09R13: back-office desk screen + paper stack
          boxAt(kioskDark, d, f, lat, rotY, 0.25, -d.d / 2 + 0.18, d.h, 0.56, 0.38, 0.03);
          boxAt(accentGlass, d, f, lat, rotY, 0.25, -d.d / 2 + 0.2, d.h + 0.03, 0.48, 0.3, 0.02);
          boxAt(heroCat, d, f, lat, rotY, -0.35, 0.15, d.h, 0.34, 0.05, 0.24);   // papers rest on desk top (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, -0.35, 0.15, d.h + 0.05, 0.3, 0.02, 0.2);
        } else if (d.type === 'island-display') {   // lane V09R13: flagship island display
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 2.8, 0.6, 1.3);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.6, 2.84, 0.04, 1.34);
          boxAt(accentGlass, d, f, lat, rotY, 0, 0, 0.64, 2.6, 0.5, 1.1);
          [-0.8, 0, 0.8].forEach(function (s, k) { boxAt(k % 2 ? brassParts : heroCat, d, f, lat, rotY, s, 0, 0.64, 0.36, 0.3 + (k % 2) * 0.12, 0.36); });
        } else if (d.type === 'lounge-table') {   // lane V09R13: lounge grouping table
          [-0.45, 0.45].forEach(function (sx) { [-0.25, 0.25].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.05, 0.42, 0.05); }); });
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.42, 1.1, 0.05, 0.7);
          boxAt(heroCat, d, f, lat, rotY, 0.2, 0.05, 0.47, 0.3, 0.04, 0.22);
        } else if (d.type === 'meeting-dressing') {   // lane V09R13: meeting table runner, centrepiece, pads
          boxAt(heroCat, d, f, lat, rotY, 0, 0, d.h, d.w * 0.8, 0.02, 0.5);   // runner/pads rest on table top (lane V09R155)
          boxAt(cropParts, d, f, lat, rotY, 0, 0, d.h + 0.02, 0.4, 0.18, 0.3);
          [-0.3, 0.3].forEach(function (s) { [-0.28, 0.28].forEach(function (sz) { boxAt(boardParts, d, f, lat, rotY, s * d.w, sz * d.d, d.h, 0.42, 0.015, 0.3); }); });
        } else if (d.type === 'stall-stock') {   // lane V09R13 + declutter (2026-12-01) + real-shop pass (2026-12-01): back shelf with trade stock rows + one neat stock-left crate (stock-left read kept)
          var sCat = shopCatOf(d.n), scp = shopParts(sCat);
          [-1, 1].forEach(function (sx) { boxAt(shelfFrames, d, f, lat, rotY, sx * 0.92, -0.58, 0.9, 0.05, 1.05, 0.05); });   // shelf uprights rise from behind the counter
          boxAt(shelfBacks, d, f, lat, rotY, 0, -0.66, 0.9, 1.9, 1.05, 0.04);   // shelf back panel
          [1.28, 1.62].forEach(function (sy) { boxAt(shelfBoards, d, f, lat, rotY, 0, -0.52, sy, 1.86, 0.04, 0.3); });   // shelf boards
          boxAt(brassParts, d, f, lat, rotY, 0, -0.52, 1.95, 1.9, 0.04, 0.32);   // shelf crown rail
          for (var sk = -2; sk <= 2; sk++) {   // trade stock rows: tidy bays, heights vary per shop so shelves never read copy-paste
            boxAt(scp, d, f, lat, rotY, sk * 0.37, -0.52, 1.32, 0.24, 0.2 + ((sk + (d.n || 1)) % 3) * 0.04, 0.2);
            if (sk !== 0 || sCat !== 'health') boxAt(sk % 2 ? scp : shopClothParts, d, f, lat, rotY, sk * 0.37, -0.52, 1.66, 0.22, 0.16 + ((sk + 1) % 2) * 0.05, 0.18);
          }
          if (sCat === 'health') { for (var vk = -2; vk <= 2; vk++) boxAt(scp, d, f, lat, rotY, vk * 0.14, -0.52, 1.66, 0.08, 0.2, 0.08); }   // tonic vial row on the top shelf
          boxAt(heroDark, d, f, lat, rotY, -0.3 * d.w, d.d / 2 - 0.55, 0.9, 0.5, 0.3, 0.4);   // stock-left crate rests on stall counter top 0.9 (lane V09R155)
          boxAt(scp, d, f, lat, rotY, -0.3 * d.w, d.d / 2 - 0.55, 1.2, 0.44, 0.13, 0.34);   // trade stock showing in the crate
        } else if (d.type === 'stall-goods') {   // furniture round 2026-11-30 + real-shop pass (2026-12-01): category-true counter displays per trade (was identical crates + one shared goods pile)
          var gCat = shopCatOf(d.n), gcp = shopParts(gCat), cf = d.d / 2 - 0.55;   // counter display line (rested on counter top 0.9; lane V09R155)
          boxAt(gcp, d, f, lat, rotY, 0, 0.21, 0.48, 1.5, 0.2, 0.02);   // trade banner back on the counter body front face z=0.20 (floated 10 mm clear at 0.22; lane V09R157)
          boxAt(brassParts, d, f, lat, rotY, 0, 0.215, 0.68, 1.5, 0.03, 0.015);   // banner top rail
          if (gCat === 'mounts') {   // saddle on its stand + pennant + hay bale
            boxAt(heroDark, d, f, lat, rotY, 0.1, cf - 0.06, 0.9, 0.08, 0.3, 0.08);   // saddle stand post on the counter top (at cf its z 0.21..0.29 missed the body front edge 0.20; lane V09R157)
            boxAt(gcp, d, f, lat, rotY, 0.1, cf - 0.06, 1.2, 0.52, 0.1, 0.3);   // saddle seat
            boxAt(brassParts, d, f, lat, rotY, 0.1, cf + 0.06, 1.3, 0.1, 0.12, 0.06);   // pommel
            boxAt(brassParts, d, f, lat, rotY, 0.1, cf - 0.18, 1.3, 0.34, 0.12, 0.05);   // cantle
            boxAt(heroDark, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0, 0.46, 0.42, 0.4);   // hay bale at the counter foot
            boxAt(gcp, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0.14, 0.48, 0.05, 0.42); boxAt(gcp, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0.3, 0.48, 0.05, 0.42);   // bale bands
          } else if (gCat === 'ships') {   // sail rolls + counter lantern + rope coil
            boxAt(shopClothParts, d, f, lat, rotY, -0.05, cf - 0.08, 0.9, 0.95, 0.12, 0.14);   // sail roll lying on the counter
            boxAt(gcp, d, f, lat, rotY, -0.05, cf - 0.08, 1.02, 0.85, 0.08, 0.11);   // second roll stacked
            boxAt(brassParts, d, f, lat, rotY, 0.55, cf - 0.03, 0.9, 0.16, 0.04, 0.16); boxAt(warmStrips, d, f, lat, rotY, 0.55, cf - 0.03, 0.94, 0.12, 0.18, 0.12); boxAt(brassParts, d, f, lat, rotY, 0.55, cf - 0.03, 1.12, 0.15, 0.03, 0.15);   // counter lantern on the counter top (at cf+0.05 its base floated 20 mm past the body front edge; lane V09R157)
            [0, 1, 2].forEach(function (rk) { boxAt(gcp, d, f, lat, rotY, d.w * 0.36, cf + 0.08, 0.9 + rk * 0.06, 0.3 - rk * 0.05, 0.06, 0.3 - rk * 0.05); });   // rope coil stack, rings touching (0.07 step left 10 mm gaps; lane V09R157)
          } else if (gCat === 'health') {   // tonic vial row + mortar + herb crate
            for (var hv = 0; hv < 5; hv++) boxAt(gcp, d, f, lat, rotY, -0.3 + hv * 0.15, cf - 0.02, 0.9, 0.09, 0.2 + (hv % 2) * 0.05, 0.09);   // vial row on the counter top (at cf+0.06 the vials floated 65 mm past the body front edge; lane V09R157)
            boxAt(heroDark, d, f, lat, rotY, 0.45, cf, 0.9, 0.24, 0.12, 0.24); boxAt(gcp, d, f, lat, rotY, 0.45, cf, 1.02, 0.18, 0.04, 0.18);   // mortar + ground herbs
            boxAt(heroDark, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0, 0.46, 0.34, 0.4); boxAt(cropParts, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0.34, 0.4, 0.1, 0.34);   // herb crate at the counter foot
          } else {   // items/gadgets: display riser, upright blade, lens discs, tool crate
            boxAt(brassParts, d, f, lat, rotY, 0.05, cf, 0.9, 0.7, 0.06, 0.3);   // display riser
            boxAt(gcp, d, f, lat, rotY, -0.12, cf, 0.96, 0.3, 0.1, 0.22);   // gear stack on the riser
            boxAt(brassParts, d, f, lat, rotY, 0.22, cf, 0.96, 0.04, 0.36, 0.09);   // upright blade read
            [-0.45, -0.3].forEach(function (lx) { boxAt(propA, d, f, lat, rotY, lx, cf + 0.08, 0.9, 0.11, 0.16, 0.03); });   // lens discs standing on the counter
            boxAt(heroDark, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0, 0.46, 0.36, 0.4); boxAt(gcp, d, f, lat, rotY, d.w * 0.36, cf + 0.1, 0.36, 0.4, 0.09, 0.34);   // tool crate at the counter foot
          }
          // declutter (2026-12-01): hanging lanterns removed here — the canopy under-eave strip +
          // template lamps already light the stall; three light layers read as clutter.
        } else if (d.type === 'office-chair') {   // furniture round 2026-11-30: worker chair read (visual-only, no seat/collider)
          [-0.2, 0.2].forEach(function (sx) { [-0.2, 0.2].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.05, 0.42, 0.05); }); });
          boxAt(heroCat, d, f, lat, rotY, 0, 0, 0.42, 0.52, 0.07, 0.52);
          [-0.26, 0.26].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx, 0, 0.48, 0.05, 0.16, 0.4); });   // armrests
          [-0.2, 0.2].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx, -0.24, 0.48, 0.05, 0.44, 0.05); });
          boxAt(heroCat, d, f, lat, rotY, 0, -0.24, 0.64, 0.5, 0.3, 0.04);   // back panel faces clear of posts (lane V09R155)
        } else if (d.type === 'filing-cabinet') {   // furniture round 2026-11-30: records cabinet with drawer reads
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 0.7, 1.35, 1.7);
          [0.22, 0.55, 0.88, 1.21].forEach(function (y) { boxAt(brassParts, d, f, lat, rotY, 0.36, 0, y, 0.03, 0.04, 1.5); });
          boxAt(propB, d, f, lat, rotY, 0, -0.4, 1.35, 0.4, 0.09, 0.3);   // file stack on top (lane V09R155)
          boxAt(propA, d, f, lat, rotY, 0, 0.35, 1.35, 0.3, 0.12, 0.24);
        } else if (d.type === 'display-table') {   // furniture round 2026-11-30: mid-floor goods table (small storefront)
          [-0.95, 0.95].forEach(function (sx) { [-0.4, 0.4].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.07, 0.72, 0.07); }); });
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.72, 2.15, 0.06, 0.95);
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 0.78, 1.5, 0.03, 0.5);   // riser (on tabletop; lane V09R155)
          sliceStack(d.x + lat[0] * -0.5, 0.81, d.z + lat[1] * -0.5, f, lat, rotY, 0.36, 0.24, 0.3);
          sliceStack(d.x + lat[0] * 0.45, 0.81, d.z + lat[1] * 0.45, f, lat, rotY, 0.3, 0.2, 0.24);
          boxAt(heroCat, d, f, lat, rotY, 0, 0.25, 0.78, 0.3, 0.16, 0.24);
        } else if (d.type === 'goods-rack') {   // furniture round 2026-11-30: hanging-goods rack by the shelf runs
          [-1.0, 1.0].forEach(function (sz) { boxAt(shelfFrames, d, f, lat, rotY, 0, sz, 0, 0.06, 1.7, 0.06); });
          boxAt(brassParts, d, f, lat, rotY, 0, 0, 1.68, 0.05, 0.05, 2.1);
          boxAt(shelfBoards, d, f, lat, rotY, 0, 0, 0.12, 0.5, 0.04, 2.0);
          [-0.75, -0.38, 0, 0.38, 0.75].forEach(function (sz, k) {
            boxAt(k % 3 === 0 ? propA : k % 3 === 1 ? propB : heroCat, d, f, lat, rotY, 0, sz, 0.90, 0.34, 0.78, 0.2);   // goods tops meet the rail (lane V09R155)
          });
          boxAt(warmStrips, d, f, lat, rotY, 0.04, 0, 1.6, 0.03, 0.03, 1.9);
        } else if (d.type === 'info-stand') {   // furniture round 2026-11-30: civic information stand
          [-0.3, 0.3].forEach(function (sx) { boxAt(brassParts, d, f, lat, rotY, sx, -0.045, 0, 0.05, 1.05, 0.05); });   // legs meet board back (lane V09R155)
          boxAt(boardParts, d, f, lat, rotY, 0, 0, 0.62, 0.72, 0.62, 0.04);
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.03, 1.16, 0.6, 0.03, 0.02);
          boxAt(heroCat, d, f, lat, rotY, 0, 0.03, 0.78, 0.5, 0.3, 0.015);
        } else if (d.type === 'waiting-table') {   // furniture round 2026-11-30: civic waiting-area table
          [-0.45, 0.45].forEach(function (sx) { [-0.25, 0.25].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.05, 0.4, 0.05); }); });
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.4, 1.1, 0.05, 0.7);
          boxAt(propB, d, f, lat, rotY, -0.2, 0, 0.45, 0.32, 0.03, 0.24);   // reading material read (on tabletop; lane V09R155)
          boxAt(cropParts, d, f, lat, rotY, 0.28, 0.05, 0.45, 0.2, 0.14, 0.2);   // small plant read
        } else if (d.type === 'living-corner') {   // furniture round 2026-11-30: home coffee table + floor cushions
          [-0.5, 0.5].forEach(function (sx) { [-0.3, 0.3].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx, sz, 0, 0.05, 0.36, 0.05); }); });
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.36, 1.2, 0.05, 0.75);
          boxAt(propC, d, f, lat, rotY, -0.25, 0, 0.41, 0.3, 0.05, 0.22);   // props rest on tabletop (lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, 0.3, 0.05, 0.41, 0.12, 0.1, 0.12);   // candle read (emissive only)
          [-0.85, 0.85].forEach(function (sx) { boxAt(pillowParts, d, f, lat, rotY, sx, 0.55, 0, 0.5, 0.14, 0.5); });   // floor cushions
        } else if (d.type === 'sleep-corner') {   // furniture round 2026-11-30: nightstand + bedside lamp
          boxAt(sideTableParts, d, f, lat, rotY, 0, 0, 0.48, 0.46, 0.05, 0.46);
          boxAt(sideTableParts, d, f, lat, rotY, 0, 0, 0, 0.36, 0.48, 0.36);   // body floor to top slab (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, 0, 0.19, 0.26, 0.2, 0.03, 0.02);   // drawer pull
          boxAt(lampBases, d, f, lat, rotY, -0.1, -0.08, 0.53, 0.04, 0.23, 0.04);
          boxAt(lampShades, d, f, lat, rotY, -0.1, -0.08, 0.76, 0.2, 0.14, 0.2);
          boxAt(propA, d, f, lat, rotY, 0.12, 0.08, 0.53, 0.18, 0.04, 0.14);   // book
        } else if (d.type === 'work-corner') {   // furniture round 2026-11-30: desk-side mini shelf with books
          [-0.36, 0.36].forEach(function (sx) { boxAt(shelfFrames, d, f, lat, rotY, sx, 0, 0, 0.05, 1.15, 0.5); });
          [0.3, 0.7, 1.1].forEach(function (y) { boxAt(shelfBoards, d, f, lat, rotY, 0, 0, y, 0.78, 0.04, 0.52); });
          [-0.24, -0.08, 0.08, 0.24].forEach(function (sx, k) {
            boxAt(k % 3 === 0 ? bookA : k % 3 === 1 ? bookB : bookC, d, f, lat, rotY, sx, 0.05, 0.34, 0.07, 0.28, 0.2);
            boxAt(k % 2 ? bookB : bookA, d, f, lat, rotY, sx + 0.04, 0.05, 0.74, 0.06, 0.24, 0.18);
          });
          boxAt(propC, d, f, lat, rotY, 0, 0, 1.14, 0.24, 0.1, 0.18);   // prop rests on top board (lane V09R155)
        } else if (d.type === 'bench-dressing') {   // lane V09R13: techlab bench robotics read — parts tray + bench arm
          boxAt(heroDark, d, f, lat, rotY, -d.w * 0.28, -d.d / 2 + 0.2, d.h, 0.6, 0.05, 0.3);   // tray rests on bench top (lane V09R155)
          [-0.18, 0, 0.18].forEach(function (s, k) { boxAt(k % 2 ? brassParts : heroCat, d, f, lat, rotY, -d.w * 0.28 + s, -d.d / 2 + 0.2, d.h + 0.05, 0.1, 0.07, 0.1); });
          boxAt(heroDark, d, f, lat, rotY, d.w * 0.3, -d.d / 2 + 0.2, d.h, 0.16, 0.12, 0.16);
          boxAt(heroCat, d, f, lat, rotY, d.w * 0.3, -d.d / 2 + 0.2, d.h + 0.12, 0.07, 0.34, 0.07);
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.3 - 0.12, -d.d / 2 + 0.2, d.h + 0.42, 0.3, 0.05, 0.05);
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 - 0.08, d.h, d.w * 0.7, 0.025, 0.04);
        } else if (d.type === 'lift-indicator') {   // lane V09R13: civic lift indicator panel
          boxAt(kioskDark, d, f, lat, rotY, 0, d.d / 2 + 0.02, 2.42, 0.7, 0.3, 0.04);   // panel back on lift face (lane V09R155)
          [-0.2, 0, 0.2].forEach(function (s, k) { boxAt(k === 1 ? warmStrips : shelfGlow, d, f, lat, rotY, s, d.d / 2 + 0.05, 2.5, 0.12, 0.14, 0.02); });
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.02, 2.36, 0.8, 0.04, 0.04);
        } else if (d.type === 'notice-board' || d.type === 'rate-board' || d.type === 'race-board' || d.type === 'chart-wall' || d.type === 'floor-label') {   // lane V09R13: labelled wall boards (strips only — no invented figures or results)
          boxAt(boardParts, d, f, lat, rotY, 0, 0, 1.3, d.w, 1.3, 0.05);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.03, 2.6, d.w + 0.06, 0.05, 0.05);
          if (d.type === 'notice-board') {
            [-0.3, 0, 0.3].forEach(function (s, k) { boxAt(heroCat, d, f, lat, rotY, s * d.w, 0.0325, 1.5 + (k % 2) * 0.5, 0.3, 0.38, 0.015); });   // board-face dressing (lane V09R155)
          } else if (d.type === 'chart-wall') {
            [-0.25, 0.25].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * d.w, 0.0375, 1.4, 0.03, 1.1, 0.02); });
            boxAt(brassParts, d, f, lat, rotY, 0, 0.0325, 1.95, d.w - 0.2, 0.03, 0.015);
            boxAt(heroCat, d, f, lat, rotY, -d.w * 0.25, 0.0325, 2.05, 0.3, 0.22, 0.015);
          } else {
            [0.3, 0.55, 0.8].forEach(function (fr) { boxAt(warmStrips, d, f, lat, rotY, -d.w * 0.08, 0.0325, 1.3 + 1.3 * fr, d.w * 0.7, 0.025, 0.015); });
          }
          var r13mesh = new THREE.Mesh(signPlane, shopSignMat(d.type === 'notice-board' ? 'NOTICES' : d.type === 'rate-board' ? 'RATES' : d.type === 'race-board' ? 'RACE BOARD' : d.type === 'chart-wall' ? 'CHARTS' : 'LEVEL 1'));
          r13mesh.position.set(d.x + f[0] * 0.06, 2.82, d.z + f[1] * 0.06); r13mesh.rotation.y = rotY; r13mesh.scale.set(1.5, 0.34, 1); r13mesh.name = 'int3-board-sign:' + d.type;   // sign foot on rail top
          g.add(r13mesh); own.push(r13mesh);
        } else if (d.type === 'poster-art') {   // council poster: real banner texture on the placed frame
          var pmat = posterMats[d.art];
          if (!pmat) {
            pmat = new THREE.MeshBasicMaterial({ color: 0x10161c, toneMapped: false });
            posterMats[d.art] = pmat;
            new THREE.TextureLoader().load('/assets/banners/' + d.art + '.jpg', function (tex) {
              if (tex.colorSpace !== undefined && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
              pmat.map = tex; pmat.color.setHex(0xffffff); pmat.needsUpdate = true;
            }, undefined, function () { /* art missing: frame keeps its dark panel, never a broken quad */ });
          }
          var pmesh = new THREE.Mesh(signPlane, pmat);
          pmesh.position.set(d.x + f[0] * 0.09, (d.y || 0) + 0.72, d.z + f[1] * 0.09);
          pmesh.rotation.y = rotY; pmesh.scale.set(d.w, d.h, 1); pmesh.name = 'int3-poster:' + d.art;
          g.add(pmesh); own.push(pmesh);
        } else if (d.type === 'frame-art') {   // lane V09R13: gallery artwork content + spot bar per frame
          boxAt(artPanels, d, f, lat, rotY, 0, 0.035, (d.y || 0) + 0.18, d.w * 0.8, d.h * 0.72, 0.02);   // panel on frame front (lane V09R155)
          var barY = Math.min((d.ceil || 3) - 0.35, (d.y || 0) + d.h + 0.5);
          [-0.25, 0.25].forEach(function (s) { boxAt(heroDark, d, f, lat, rotY, s * d.w, 0.05, (d.y || 0) + d.h - 0.15, 0.04, barY - (d.y || 0) - d.h + 0.2, 0.05); boxAt(heroDark, d, f, lat, rotY, s * d.w, 0.175, barY, 0.03, 0.04, 0.25); });   // spot-bar posts + arms from frame top
          boxAt(heroDark, d, f, lat, rotY, 0, 0.3, barY, d.w * 0.7, 0.05, 0.05);
          [-0.25, 0.25].forEach(function (s) { boxAt(warmStrips, d, f, lat, rotY, s * d.w, 0.3, barY - 0.05, 0.14, 0.05, 0.14); });
        } else if (d.type === 'camera-rig') {   // lane V09R13: broadcast studio camera on tripod
          [-0.3, 0, 0.3].forEach(function (s) { boxAt(studioParts, d, f, lat, rotY, s, s === 0 ? -0.25 : 0.15, 0, 0.05, 1.25, 0.05); });
          boxAt(studioParts, d, f, lat, rotY, 0, 0, 1.19, 0.66, 0.05, 0.4);   // tripod head mount joins legs to body (lane V09R155)
          boxAt(kioskDark, d, f, lat, rotY, 0, 0, 1.25, 0.42, 0.3, 0.6);
          boxAt(accentGlass, d, f, lat, rotY, 0, 0.33, 1.32, 0.16, 0.16, 0.06);
          boxAt(fireParts, d, f, lat, rotY, 0.16, 0.1, 1.55, 0.06, 0.05, 0.06);
        } else if (d.type === 'acoustic-panels') {   // lane V09R13: broadcast acoustic wall panels
          [-0.33, 0, 0.33].forEach(function (s, k) {
            boxAt(boardParts, d, f, lat, rotY, s * d.w, 0, 1.1, d.w * 0.28, 1.7, 0.05);
            boxAt(k % 2 ? warmStrips : heroCat, d, f, lat, rotY, s * d.w, 0.035, 1.35, d.w * 0.2, 0.04, 0.02);   // strip back on panel face (lane V09R155)
          });
        } else if (d.type === 'creator-station') {   // lane V09R13: studio creator station — monitor, mic arm, ring light
          boxAt(kioskDark, d, f, lat, rotY, -0.3, -d.d / 2 + 0.16, d.h, 0.62, 0.42, 0.03);
          boxAt(accentGlass, d, f, lat, rotY, -0.3, -d.d / 2 + 0.18, d.h + 0.03, 0.54, 0.34, 0.02);
          boxAt(studioParts, d, f, lat, rotY, 0.35, -d.d / 2 + 0.2, d.h, 0.04, 0.5, 0.04);
          boxAt(studioParts, d, f, lat, rotY, 0.35, -d.d / 2 + 0.32, d.h + 0.48, 0.03, 0.04, 0.3);   // mic arm on pole axis (lane V09R155)
          boxAt(fireParts, d, f, lat, rotY, 0.35, -d.d / 2 + 0.5, d.h + 0.44, 0.08, 0.11, 0.08);
          boxAt(studioParts, d, f, lat, rotY, 0.55, 0.1, d.h, 0.04, 0.15, 0.04);   // ring-light stand
          boxAt(warmStrips, d, f, lat, rotY, 0.55, 0.1, d.h + 0.55, 0.44, 0.04, 0.03);
          boxAt(warmStrips, d, f, lat, rotY, 0.55, 0.1, d.h + 0.15, 0.44, 0.04, 0.03);
          [-0.2, 0.2].forEach(function (s) { boxAt(warmStrips, d, f, lat, rotY, 0.55 + s, 0.1, d.h + 0.19, 0.04, 0.36, 0.03); });
        } else if (d.type === 'prop-crates') {   // lane V09R13: studio gear crates
          boxAt(heroDark, d, f, lat, rotY, -0.28, 0, 0, 0.5, 0.4, 0.45);
          boxAt(heroDark, d, f, lat, rotY, 0.28, 0, 0, 0.5, 0.3, 0.45);
          boxAt(heroCat, d, f, lat, rotY, -0.28, 0, 0.4, 0.4, 0.12, 0.36);
        } else if (d.type === 'counter-dressing') {   // lane V09R13: deed clerk counter dressing
          boxAt(boardParts, d, f, lat, rotY, -d.w * 0.3, -d.d / 2 + 0.2, d.h, 0.5, 0.06, 0.3);   // tray rests on counter top (lane V09R155)
          boxAt(heroCat, d, f, lat, rotY, -d.w * 0.3, -d.d / 2 + 0.2, d.h + 0.06, 0.42, 0.03, 0.24);
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.28, -d.d / 2 + 0.19, d.h, 0.12, 0.1, 0.12);   // bell clear of riser board face (lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, d.w * 0.28, d.d / 2 + 0.05, d.h * 0.6, 0.3, 0.03, 0.02);   // strip on counter front (was embedded in body)
        } else if (d.type === 'kiosk-screen') {   // lane V09R13: deed claim-kiosk lit screen
          boxAt(accentGlass, d, f, lat, rotY, 0, d.d / 2 + 0.01, d.h * 0.5, d.w * 0.66, 0.42, 0.02);   // screen backs on kiosk face (lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 + 0.01, d.h * 0.92, d.w * 0.7, 0.04, 0.02);
        } else if (d.type === 'class-sign') {   // lane V09R13: campus per-class identity sign
          boxAt(boardParts, d, f, lat, rotY, 0, 0.35, 2.02, 1.1, 0.3, 0.04);
          [-0.45, 0.45].forEach(function (sx) { boxAt(heroDark, d, f, lat, rotY, sx, 0.35, d.h, 0.04, 2.02 - d.h, 0.04); });   // sign posts from desk row (lane V09R155)
          var csmesh = new THREE.Mesh(signPlane, shopSignMat('CLASS ' + (((d.n || 1) - 1) % 4 + 1)));
          csmesh.position.set(d.x + f[0] * 0.375, 2.17, d.z + f[1] * 0.375); csmesh.rotation.y = rotY; csmesh.scale.set(0.9, 0.24, 1); csmesh.name = 'int3-class-sign';
          g.add(csmesh); own.push(csmesh);
        } else if (d.type === 'teller-screen') {   // lane V09R13: bank teller workstation screen
          boxAt(kioskDark, d, f, lat, rotY, 0.3, -d.d / 2 + 0.14, d.h, 0.54, 0.36, 0.03);
          boxAt(accentGlass, d, f, lat, rotY, 0.3, -d.d / 2 + 0.12, d.h + 0.03, 0.46, 0.28, 0.02);
          boxAt(warmStrips, d, f, lat, rotY, -0.35, d.d / 2 + 0.01, d.h * 0.62, 0.36, 0.03, 0.02);   // strip on desk front (was embedded in body; lane V09R155)
        } else if (d.type === 'stage-corner') {   // lane V09R13: hall stage corner platform + mic stand
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 2.6, 0.18, 1.8);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.92, 0.1, 2.6, 0.05, 0.04);
          boxAt(studioParts, d, f, lat, rotY, 0.4, 0.2, 0.18, 0.04, 1.35, 0.04);
          boxAt(heroCat, d, f, lat, rotY, 0.4, 0.24, 1.5, 0.08, 0.11, 0.08);   // mic head on pole (lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, -0.5, -0.4, 0.18, 0.5, 0.04, 0.5);
        } else if (d.type === 'dimmer-rig') {   // lane V09R13: dungeon ceiling dimmer rig
          [-0.25, 0.25].forEach(function (zf) {
            boxAt(heroDark, d, f, lat, rotY, 0, zf * d.d, d.h - 0.07, d.w * 0.8, 0.07, 0.07);   // rig rail on ceiling (lane V09R155)
            [-0.3, -0.1, 0.1, 0.3].forEach(function (s, k) {
              boxAt(kioskDark, d, f, lat, rotY, s * d.w, zf * d.d, d.h - 0.29, 0.22, 0.22, 0.22);
              boxAt(warmStrips, d, f, lat, rotY, s * d.w, zf * d.d, d.h - 0.32, 0.16, 0.03, 0.16);
            });
          });
        } else if (d.type === 'pod-label' || d.type === 'bay-label') {   // lane V09R13: pod / bay label strips
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.01, d.h - 0.22, d.w * 0.6, 0.12, 0.02);   // label back on host face (lane V09R155)
          boxAt(warmStrips, d, f, lat, rotY, -d.w * 0.18, d.d / 2 + 0.025, d.h - 0.19, d.w * 0.2, 0.04, 0.01);
        } else if (d.type === 'stall-bay') {   // lane V09R13: mount stall bay rails
          [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { boxAt(heroDark, d, f, lat, rotY, sx * 1.1, sz * 0.7, 0, 0.06, 1.1, 0.06); }); });
          [-0.7, 0.7].forEach(function (sz) { boxAt(brassParts, d, f, lat, rotY, 0, sz, 1.02, 2.2, 0.05, 0.05); boxAt(brassParts, d, f, lat, rotY, 0, sz, 0.55, 2.2, 0.04, 0.04); });   // rail ends embed posts (lane V09R155)
          boxAt(cropParts, d, f, lat, rotY, -0.7, 0, 0, 0.5, 0.22, 0.9);
        } else if (d.type === 'dock-counter') {   // lane V09R13: ship-store dock counter rope + lantern
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.3, 0.1, d.h, 0.34, 0.06, 0.34);   // rope coils rest on counter top (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.3, 0.1, d.h + 0.06, 0.26, 0.05, 0.26);
          boxAt(kioskDark, d, f, lat, rotY, d.w * 0.32, 0.05, d.h, 0.12, 0.2, 0.12);
          boxAt(warmStrips, d, f, lat, rotY, d.w * 0.32, 0.05, d.h + 0.06, 0.09, 0.1, 0.09);
        } else if (d.type === 'remedy-counter') {   // lane V09R13: health-store remedy vial rows
          [-0.3, -0.18, -0.06, 0.06, 0.18].forEach(function (s, k) { boxAt(k % 2 ? cropParts : heroCat, d, f, lat, rotY, s * d.w, -d.d / 2 + 0.16, d.h, 0.07, 0.15 + (k % 2) * 0.07, 0.07); });   // vials rest on counter top (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.32, -d.d / 2 + 0.16, d.h, 0.16, 0.05, 0.16);
        } else if (d.type === 'waiting-corner') {   // lane V09R13: health-store waiting corner table + plant read
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 0.5, 0.45, 0.5);
          boxAt(counterTops, d, f, lat, rotY, 0, 0, 0.45, 0.56, 0.04, 0.56);
          boxAt(cropParts, d, f, lat, rotY, 0, 0, 0.49, 0.3, 0.3, 0.3);
        } else if (d.type === 'mid-mezzanine') {   // lane V09R14: office-mid mezzanine gallery rail read
          boxAt(heroDark, d, f, lat, rotY, 0, 0.14, 2.55, d.w, 0.1, 0.28);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.26, 3.28, d.w, 0.05, 0.05);
          [-0.45, -0.22, 0, 0.22, 0.45].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * d.w, 0.26, 2.65, 0.04, 0.63, 0.04); });
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.29, 2.52, d.w * 0.7, 0.03, 0.02);   // strip meets slab underside (lane V09R155)
        } else if (d.type === 'teleprompter') {   // lane V09R14: broadcast prompter screen + cue light
          boxAt(kioskDark, d, f, lat, rotY, 0, d.d / 2 - 0.18, d.h, 0.62, 0.42, 0.04);   // prompter rests on desk top (lane V09R155)
          boxAt(studioParts, d, f, lat, rotY, 0, d.d / 2 - 0.1525, d.h + 0.04, 0.54, 0.34, 0.015);
          boxAt(heroCat, d, f, lat, rotY, 0, d.d / 2 - 0.18, d.h + 0.42, 0.2, 0.05, 0.05);
        } else if (d.type === 'lecture-screen') {   // lane V09R14: campus lecture projection screen
          boxAt(heroDark, d, f, lat, rotY, 0, 0.04, 2.85, d.w + 0.16, 0.08, 0.08);   // housing on wall, screen hung from it (lane V09R155)
          boxAt(studioParts, d, f, lat, rotY, 0, 0.055, 1.55, d.w, 1.3, 0.03);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.06, 1.5, d.w + 0.08, 0.05, 0.04);
        } else if (d.type === 'anvil-tools') {   // lane V09R14: forge hammer + tongs read per anvil
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.18, 0, d.h, 0.3, 0.04, 0.05);   // tools rest on anvil top (lane V09R155)
          boxAt(kioskDark, d, f, lat, rotY, -d.w * 0.24, 0, d.h + 0.01, 0.1, 0.09, 0.09);   // hammer head on handle (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, d.w * 0.2, 0.05, d.h, 0.26, 0.03, 0.03);
          boxAt(warmStrips, d, f, lat, rotY, 0, -d.d / 2 + 0.06, d.h, 0.16, 0.03, 0.06);
        } else if (d.type === 'quench-trough') {   // lane V09R14: forge quench trough
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 1.2, 0.5, 0.7);
          boxAt(studioParts, d, f, lat, rotY, 0, 0, 0.44, 1.06, 0.04, 0.56);
          boxAt(brassParts, d, f, lat, rotY, 0.45, 0.2, 0.5, 0.22, 0.05, 0.05);
        } else if (d.type === 'hall-banner') {   // lane V09R14: hall wall banner + rod
          boxAt(brassParts, d, f, lat, rotY, 0, 0.025, 3.1, 1.24, 0.05, 0.05);   // rod on wall, cloth hung from it (lane V09R155)
          boxAt(heroCat, d, f, lat, rotY, 0, 0.04, 1.6, 1.0, 1.5, 0.03);
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.0625, 2.15, 0.34, 0.34, 0.015);
        } else if (d.type === 'craft-bench') {   // lane V09R14: sand crafter bench dressing — tools + pots
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.25, 0, d.h, 0.3, 0.04, 0.06);   // bench dressing rests on bench top (lane V09R155)
          boxAt(cropParts, d, f, lat, rotY, d.w * 0.22, 0.05, d.h, 0.16, 0.2, 0.16);
          boxAt(heroCat, d, f, lat, rotY, d.w * 0.36, -0.08, d.h, 0.12, 0.14, 0.12);
        } else if (d.type === 'terrace-planters') {   // lane V09R14: sand-stepped terrace planter read
          boxAt(heroDark, d, f, lat, rotY, 0, 0, 0, 1.1, 0.42, 0.7);
          boxAt(cropParts, d, f, lat, rotY, -0.25, 0, 0.42, 0.42, 0.3, 0.5);
          boxAt(cropParts, d, f, lat, rotY, 0.28, 0.05, 0.42, 0.36, 0.24, 0.44);
        } else if (d.type === 'irrigation-read') {   // lane V09R14: farm irrigation pipe + mist nozzles per rack
          boxAt(brassParts, d, f, lat, rotY, 0, 0, d.h + 0.12, d.w * 0.9, 0.05, 0.05);
          [-0.3, 0, 0.3].forEach(function (s) { boxAt(studioParts, d, f, lat, rotY, s * d.w, 0, d.h, 0.05, 0.12, 0.05); });   // nozzles stand on rack top to pipe (lane V09R155)
        } else if (d.type === 'cabinet-marquee') {   // lane V09R15: arcade cabinet marquee glow + screen read
          boxAt(warmStrips, d, f, lat, rotY, 0, d.d / 2 + 0.01, d.h - 0.28, d.w * 0.86, 0.16, 0.02);   // marquee/screen on cabinet front (was embedded; lane V09R155)
          boxAt(accentGlass, d, f, lat, rotY, 0, d.d / 2 + 0.0075, d.h - 0.85, d.w * 0.7, 0.5, 0.015);
          boxAt(brassParts, d, f, lat, rotY, 0, d.d / 2 + 0.01, d.h - 0.46, d.w * 0.86, 0.03, 0.02);
        } else if (d.type === 'castle-frame') {   // lane V09R15: castle heraldic panel + gilt border per frame
          boxAt(heroCat, d, f, lat, rotY, 0, 0.035, (d.y || 0) + 0.18, d.w * 0.8, d.h * 0.72, 0.02);   // panel on frame front (lane V09R155)
          boxAt(heroDark, d, f, lat, rotY, 0, 0.045, (d.y || 0) + 0.30, d.w * 0.58, d.h * 0.48, 0.015);   // painted inner field so frames never read blank (2026-12-05 audit)
          boxAt(warmStrips, d, f, lat, rotY, -d.w * 0.16, 0.05, (d.y || 0) + 0.42, d.w * 0.2, d.h * 0.22, 0.015);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.05, (d.y || 0) + 0.18 + d.h * 0.72, d.w * 0.84, 0.04, 0.015);
          boxAt(brassParts, d, f, lat, rotY, 0, 0.05, (d.y || 0) + 0.14, d.w * 0.84, 0.04, 0.015);
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.05, (d.y || 0) + 0.18 + d.h * 0.36, 0.3, 0.3, 0.015);   // crest glow on panel front (lane V09R155)
        } else if (d.type === 'throne-read') {   // lane V09R15: throne back panel + crest behind the lectern
          boxAt(heroDark, d, f, lat, rotY, 0, -d.d / 2 + 0.04, 0, d.w * 1.1, 2.2, 0.06);
          boxAt(heroCat, d, f, lat, rotY, 0, -d.d / 2 + 0.08, 1.2, d.w * 0.7, 0.8, 0.02);
          boxAt(brassParts, d, f, lat, rotY, 0, -d.d / 2 + 0.04, 2.2, d.w * 1.16, 0.06, 0.05);
          boxAt(warmStrips, d, f, lat, rotY, 0, -d.d / 2 + 0.09, 1.5, 0.24, 0.24, 0.015);
        } else if (d.type === 'desk-row-read') {   // lane V09R15: campus desk-row books + paper read
          [-0.3, 0.05, 0.35].forEach(function (s, k) { boxAt(k % 2 ? boardParts : heroCat, d, f, lat, rotY, s * d.w, 0.02, d.h, 0.24, 0.05, 0.3); });   // books rest on desk-row top (lane V09R155)
          boxAt(brassParts, d, f, lat, rotY, -d.w * 0.42, 0, d.h, 0.08, 0.12, 0.08);
        } else if (d.type === 'hiring-kiosk') {
          boxAt(kioskDark, d, f, lat, rotY, 0, 0, 0, 0.92, 0.08, 0.62);
          boxAt(kioskBody, d, f, lat, rotY, 0, -0.16, 0.08, 0.80, 1.72, 0.10);
          [-1, 1].forEach(function (s) { boxAt(brassParts, d, f, lat, rotY, s * 0.42, 0.16, 0.08, 0.06, 1.78, 0.06); });
          boxAt(shelfBoards, d, f, lat, rotY, 0, 0.16, 0.80, 0.82, 0.04, 0.30);
          boxAt(warmStrips, d, f, lat, rotY, 0, 0.16, 1.84, 0.80, 0.04, 0.05);
          sliceStack(d.x + f[0] * 0.16, 0.84, d.z + f[1] * 0.16, f, lat, rotY, 0.14, 0.12, 0.20);   // stack rests on shelf (lane V09R155)
          var hmesh = new THREE.Mesh(signPlane, hiringSignMat());
          hmesh.position.set(d.x + f[0] * 0.19, 1.28, d.z + f[1] * 0.19); hmesh.rotation.y = rotY; hmesh.scale.set(0.72, 0.54, 1); hmesh.name = 'int3-hiring-sign';   // sign on post fronts
          g.add(hmesh); own.push(hmesh);
        }
      });
      // BUILDING ACCENTS (2026-11-30): interior detail layer — floor inlay borders, door glow,
      // furniture edge accents, hanging lanterns, slice-stacked corner planters. Visual only:
      // no layout, collider, marker or light-pool changes. ?accents=0 = off (before/after proof).
      if (!/[?&]accents=0\b/.test((win.location && win.location.search) || '')) {
        var inX = W / 2 - T - I - 0.55, inZ = D / 2 - T - I - 0.55;
        accentGold.push([0, 0.058, -inZ, inX * 2, 0.016, 0.05, 0], [0, 0.058, inZ, inX * 2, 0.016, 0.05, 0],
          [-inX, 0.058, 0, 0.05, 0.016, inZ * 2, 0], [inX, 0.058, 0, 0.05, 0.016, inZ * 2, 0]);
        accentEmerald.push([0, 0.06, -inZ + 0.22, inX * 2 - 0.3, 0.014, 0.035, 0], [0, 0.06, inZ - 0.22, inX * 2 - 0.3, 0.014, 0.035, 0],
          [-inX + 0.22, 0.06, 0, 0.035, 0.014, inZ * 2 - 0.3, 0], [inX - 0.22, 0.06, 0, 0.035, 0.014, inZ * 2 - 0.3, 0]);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { accentGold.push([c[0] * inX, 0.062, c[1] * inZ, 0.16, 0.018, 0.16, Math.PI / 4]); });
        // door glow: emerald jambs + gold header inside the entry
        accentEmerald.push([L.door.x - L.door.w / 2 - 0.16, 0, D / 2 - T - I - 0.06, 0.05, L.door.h, 0.05, 0],
          [L.door.x + L.door.w / 2 + 0.16, 0, D / 2 - T - I - 0.06, 0.05, L.door.h, 0.05, 0]);
        accentGold.push([L.door.x, L.door.h + 0.06, D / 2 - T - I - 0.06, L.door.w + 0.4, 0.05, 0.05, 0]);
        // floor identity (2026-11-30): threshold transition + per-type surface reads on shared instanced boxes.
        accentGold.push([L.door.x, 0.07, D / 2 - T - I - 0.35, L.door.w + 0.5, 0.025, 0.18, 0]);
        accentEmerald.push([L.door.x, 0.072, D / 2 - T - I - 0.62, L.door.w + 0.2, 0.02, 0.06, 0]);
        var floorRecipe = String(L.recipe || '');
        if (floorRecipe === 'market') {
          var mX = inX - 0.7, mZ = inZ - 0.7;
          accentEmerald.push([0, 0.066, -mZ, mX * 2, 0.018, 0.045, 0], [0, 0.066, mZ, mX * 2, 0.018, 0.045, 0],
            [-mX, 0.066, 0, 0.045, 0.018, mZ * 2, 0], [mX, 0.066, 0, 0.045, 0.018, mZ * 2, 0]);
          accentGold.push([L.door.x, 0.068, D / 2 - T - I - 1.55, 1.5, 0.02, 0.07, Math.PI / 4], [L.door.x, 0.068, D / 2 - T - I - 1.55, 1.5, 0.02, 0.07, -Math.PI / 4]);
        } else if (/^(office|office-mid|broadcast)$/.test(floorRecipe)) {
          for (var cx = -W / 2 + 3; cx < W / 2 - 2; cx += 3) accentDark.push([cx, 0.064, 0, 0.035, 0.012, Math.max(2, D - 3), 0]);
          for (var cz = -D / 2 + 3; cz < D / 2 - 2; cz += 3) accentDark.push([0, 0.064, cz, Math.max(2, W - 3), 0.012, 0.035, 0]);
          accentGold.push([L.door.x - 1.05, 0.07, D / 2 - T - I - 2.2, 0.05, 0.018, 3.2, 0], [L.door.x + 1.05, 0.07, D / 2 - T - I - 2.2, 0.05, 0.018, 3.2, 0]);
        } else if (/^(civic-tower|bank|deed-office|campus|shaddai-hall|gallery|library)$/.test(floorRecipe)) {
          accentGold.push([0, 0.068, 0, 2.2, 0.02, 0.07, Math.PI / 4], [0, 0.068, 0, 2.2, 0.02, 0.07, -Math.PI / 4]);
          accentEmerald.push([0, 0.07, 0, 0.42, 0.022, 0.42, Math.PI / 4]);
        } else if (floorRecipe === 'techlab') {
          for (var gx = -W / 2 + 2; gx < W / 2 - 1; gx += 2) accentEmerald.push([gx, 0.064, 0, 0.03, 0.012, Math.max(2, D - 2.4), 0]);
          for (var gz = -D / 2 + 2; gz < D / 2 - 1; gz += 2) accentEmerald.push([0, 0.064, gz, Math.max(2, W - 2.4), 0.012, 0.03, 0]);
        } else if (/^(home|sand-dome|sand-tower|sand-stepped|sand-courtyard|earth-burrow|cave-home|leaf-tree-home|pod-home|forge-home|arctic-dome)$/.test(floorRecipe)) {
          for (var pz2 = -D / 2 + 1.6; pz2 < D / 2 - 1; pz2 += 1.2) accentDark.push([0, 0.064, pz2, Math.max(2, W - 2.6), 0.012, 0.035, 0]);
        } else if (/^storefront/.test(floorRecipe)) {
          for (var tx2 = -W / 2 + 1.5; tx2 < W / 2 - 1; tx2 += 1.5) accentDark.push([tx2, 0.064, 0, 0.03, 0.012, Math.max(2, D - 2.4), 0]);
          for (var tz2 = -D / 2 + 1.5; tz2 < D / 2 - 1; tz2 += 1.5) accentDark.push([0, 0.064, tz2, Math.max(2, W - 2.4), 0.012, 0.03, 0]);
          accentGold.push([L.door.x, 0.068, D / 2 - T - I - 1.25, L.door.w + 0.8, 0.018, 0.06, 0]);
        } else if (/^(forge|dungeon|castle-hall)$/.test(floorRecipe)) {
          for (var fx2 = -W / 2 + 2; fx2 < W / 2 - 1; fx2 += 2) accentDark.push([fx2, 0.064, 0, 0.045, 0.012, Math.max(2, D - 2.4), 0]);
          for (var fz2 = -D / 2 + 2; fz2 < D / 2 - 1; fz2 += 2) accentDark.push([0, 0.064, fz2, Math.max(2, W - 2.4), 0.012, 0.045, 0]);
          accentEmerald.push([0, 0.066, 0, 0.5, 0.016, 0.5, Math.PI / 4]);
        }
        // lift landing detail + stair tread edge glow.
        (L.items || []).forEach(function (it) {
          if (it.kind === 'lift' && it.rect) {
            var lx = it.rect.x, lz = it.rect.z, lhx = it.rect.hx + 0.35, lhz = it.rect.hz + 0.35;
            accentGold.push([lx, 0.07, lz - lhz, lhx * 2, 0.025, 0.07, 0], [lx, 0.07, lz + lhz, lhx * 2, 0.025, 0.07, 0],
              [lx - lhx, 0.07, lz, 0.07, 0.025, lhz * 2, 0], [lx + lhx, 0.07, lz, 0.07, 0.025, lhz * 2, 0]);
            var lf = rotPt(0, 1, it.q), loff = (it.q & 1) ? it.rect.hx + 0.58 : it.rect.hz + 0.58;
            accentEmerald.push([it.x + lf[0] * loff, 0.072, it.z + lf[1] * loff, 0.24, 0.03, 0.24, Math.PI / 4]);
            var liftSign = new THREE.Mesh(signPlane, shopSignMat('LIFT'));
            liftSign.position.set(it.x + lf[0] * (loff - 0.5), 1.85, it.z + lf[1] * (loff - 0.5));
            liftSign.rotation.y = it.q * Math.PI / 2; liftSign.scale.set(1.15, 0.34, 1); liftSign.name = 'int3-lift-sign';
            g.add(liftSign); own.push(liftSign);
          }
          if (it.kind === 'stairs') {
            var sdir = rotPt(0, 1, it.q), sodd = it.q & 1;
            stairSteps(it, L).forEach(function (st) {
              var edgeOff = (sodd ? st.hx : st.hz) * 0.82;
              accentEmerald.push([st.x - sdir[0] * edgeOff, st.h + 0.015, st.z - sdir[1] * edgeOff, sodd ? 0.06 : st.hx * 1.84, 0.025, sodd ? st.hz * 1.84 : 0.06, 0]);
            });
          }
        });
        // furniture edge accents: gold top edge + emerald front line on desks/counters/stalls/shelves
        (L.items || []).forEach(function (it) {
          if (it.overlay || it.ceiling || !it.rect || !(it.h > 0.3)) return;
          if (!/desk|counter|stall|shelf|bench|table|kiosk|terminal|rack/.test(String(it.kind || ''))) return;
          var f = rotPt(0, 1, it.q), lat2 = rotPt(1, 0, it.q), rotY = it.q * Math.PI / 2, fw = it.rect.hx * 2, fd = it.rect.hz;
          accentGold.push([it.x + f[0] * fd, it.h + 0.012, it.z + f[1] * fd, fw * 0.96, 0.03, 0.04, rotY]);
          accentEmerald.push([it.x + f[0] * (fd + 0.012), Math.max(0.12, it.h * 0.55), it.z + f[1] * (fd + 0.012), fw * 0.9, 0.03, 0.03, rotY]);
          // gold corner posts on the front face so the piece reads detailed from down the aisle
          [-1, 1].forEach(function (s) {
            accentGold.push([it.x + f[0] * (fd + 0.01) + lat2[0] * s * (fw / 2 - 0.05), it.h * 0.5, it.z + f[1] * (fd + 0.01) + lat2[1] * s * (fw / 2 - 0.05), 0.045, it.h * 0.92, 0.045, rotY]);
          });
          if (/shelf|rack/.test(String(it.kind || ''))) accentWarm.push([it.x, it.h + 0.05, it.z, fw * 0.7, 0.035, 0.05, rotY]);
        });
        // hanging lanterns: warm drops on gold stems over the focal aisle (emissive only);
        // three rows so the detail reads from the entry, not just beside the focal piece
        if (!L.open || L.recipe === 'market') {
          var lz = focalItem ? focalItem.z + focalItem.rect.hz + 1.6 : 0;
          [lz - 3.4, lz, lz + 3.4].forEach(function (rz) {
            if (Math.abs(rz) > D / 2 - T - I - 0.8) return;
            [-0.25, 0, 0.25].forEach(function (xo) {
              accentGold.push([xo * W, L.ceil - 0.5, rz, 0.045, 0.55, 0.045, 0]);
              accentWarm.push([xo * W, L.ceil - 0.8, rz, 0.3, 0.22, 0.3, 0]);
              accentGold.push([xo * W, L.ceil - 0.62, rz, 0.38, 0.05, 0.38, 0]);
              accentEmerald.push([xo * W, L.ceil - 0.95, rz, 0.18, 0.06, 0.18, Math.PI / 4]);
              fireCore.push([xo * W, L.ceil - 0.86, rz, 0.13, 0.14, 0.13, Math.PI / 4]);   // living flame core inside the lantern
            });
          });
        }
        // slice-stacked corner planters where the floor is genuinely free
        [[-1, -1], [1, -1]].forEach(function (c) {
          var px = c[0] * (W / 2 - T - I - 0.75), pz = c[1] * (D / 2 - T - I - 0.75);
          var blocked = (L.items || []).some(function (it) { return !it.overlay && it.rect && Math.abs(px - it.rect.x) < it.rect.hx + 0.45 && Math.abs(pz - it.rect.z) < it.rect.hz + 0.45; })
            || (L.clear || []).some(function (cl) { return Math.abs(px - cl.x) < cl.hx + 0.3 && Math.abs(pz - cl.z) < cl.hz + 0.3; });
          if (blocked) return;
          accentDark.push([px, 0, pz, 0.52, 0.3, 0.52, 0]);
          accentEmerald.push([px, 0.3, pz, 0.44, 0.16, 0.44, 0], [px, 0.46, pz, 0.34, 0.14, 0.34, Math.PI / 4]);
          accentGold.push([px, 0.6, pz, 0.2, 0.1, 0.2, 0]);
        });
        // ceiling reveal: emerald line under the crown on the back wall
        if (!L.open) accentEmerald.push([0, Math.min(2.68, L.ceil - 0.22), -D / 2 + T + I + 0.05, W - 2 * T - 0.4, 0.035, 0.04, 0]);
        // FIRE (2026-11-30): hearths, torches, candles, braziers where they fit the recipe.
        // Flames are instanced boxes on shared flicker materials; ONE pooled light (the reserved
        // 4th) carries the warm pool. Visual only — no layout/collider/marker changes.
        var flameAt = function (x, y, z, w, hgt) {
          fireOut.push([x, y, z, w, hgt * 0.45, w, Math.PI / 4]);
          fireMid.push([x, y + hgt * 0.3, z, w * 0.68, hgt * 0.4, w * 0.68, 0]);
          fireCore.push([x, y + hgt * 0.55, z, w * 0.4, hgt * 0.35, w * 0.4, Math.PI / 4]);
        };
        var floorFree = function (x, z, r) {
          return !(L.items || []).some(function (it) { return !it.overlay && it.rect && Math.abs(x - it.rect.x) < it.rect.hx + r && Math.abs(z - it.rect.z) < it.rect.hz + r; })
            && !(L.clear || []).some(function (cl) { return Math.abs(x - cl.x) < cl.hx + r * 0.6 && Math.abs(z - cl.z) < cl.hz + r * 0.6; });
        };
        var recipe = String(L.recipe || '');
        var hearthRecipe = /^(home|sand-dome|sand-tower|sand-stepped|sand-courtyard|earth-burrow|cave-home|leaf-tree-home|pod-home|forge-home|arctic-dome|shaddai-hall|castle-hall|civic-tower)$/.test(recipe);
        if (hearthRecipe && !L.open) {
          var hz0 = -D / 2 + T + I, hx = null;
          [0, -W / 4, W / 4].forEach(function (cx) { if (hx == null && floorFree(cx, hz0 + 0.7, 1.05)) hx = cx; });
          if (hx != null) {
            [-1, 1].forEach(function (s) { accentDark.push([hx + s * 0.78, 0, hz0 + 0.26, 0.3, 1.55, 0.52, 0]); });
            accentDark.push([hx, 1.55, hz0 + 0.26, 1.86, 0.3, 0.52, 0]);
            accentDark.push([hx, 0.06, hz0 + 0.14, 1.26, 1.3, 0.1, 0]);
            accentDark.push([hx, 0, hz0 + 0.62, 2.1, 0.06, 0.95, 0]);
            accentGold.push([hx, 1.88, hz0 + 0.3, 2.0, 0.07, 0.6, 0]);
            accentDark.push([hx - 0.12, 0.08, hz0 + 0.3, 0.62, 0.11, 0.13, 0.4], [hx + 0.14, 0.16, hz0 + 0.34, 0.55, 0.11, 0.13, -0.35]);
            flameAt(hx, 0.14, hz0 + 0.32, 0.58, 0.85);
            [-0.62, 0.62].forEach(function (o) { accentGold.push([hx + o, 1.95, hz0 + 0.3, 0.07, 0.16, 0.07, 0]); flameAt(hx + o, 2.11, hz0 + 0.3, 0.09, 0.2); });
            fireLightPos = { x: hx, z: hz0 + 1.15, y: 1.0 };
          }
        }
        var torchAt = function (x, z) {
          accentGold.push([x, 1.72, z, 0.07, 0.22, 0.07, 0]);
          accentDark.push([x, 1.92, z, 0.16, 0.07, 0.16, 0]);
          flameAt(x, 1.98, z, 0.17, 0.36);
        };
        if (/^(storefront-s|storefront-l)$/.test(recipe)) {
          [-1, 1].forEach(function (s) { torchAt(L.door.x + s * (L.door.w / 2 + 0.8), D / 2 - T - I - 0.28); });
          if (primaryCounter) {
            [-0.3, 0, 0.3].forEach(function (o) { flameAt(primaryCounter.x + o * primaryCounter.rect.hx, primaryCounter.h + 0.1, primaryCounter.z + primaryCounter.rect.hz * 0.4, 0.09, 0.2); });
            fireLightPos = { x: primaryCounter.x, z: primaryCounter.z + primaryCounter.rect.hz + 0.9, y: 1.4 };
          }
        }
        if (/^(dungeon|castle-hall)$/.test(recipe) && !L.open) {
          [-1, 1].forEach(function (s) { [-D / 4, D / 4].forEach(function (tz) { torchAt(s * (W / 2 - T - I - 0.28), tz); }); });
          if (!fireLightPos) fireLightPos = { x: 0, z: 0, y: 2.0 };
        }
        if (recipe === 'market') {
          var mz = focalItem ? focalItem.z + focalItem.rect.hz + 1.6 : 0;
          [-1, 1].forEach(function (s) {
            var bx = s * (W / 2 - T - I - 1.6);
            if (!floorFree(bx, mz, 0.55)) return;
            accentDark.push([bx, 0, mz, 0.2, 0.55, 0.2, 0], [bx, 0.52, mz, 0.62, 0.14, 0.62, 0]);
            accentGold.push([bx, 0.64, mz, 0.72, 0.06, 0.72, 0]);
            accentWarm.push([bx, 0.015, mz, 1.7, 0.02, 1.7, Math.PI / 4]);
            flameAt(bx, 0.68, mz, 0.42, 0.6);
          });
          fireLightPos = { x: 0, z: mz, y: 1.3 };
        }
        if (/^(office|office-mid)$/.test(recipe)) {
          var lanternN = 0;
          (L.items || []).forEach(function (it) {
            if (lanternN >= 4 || it.overlay || !it.rect || !/desk|table/.test(String(it.kind || ''))) return;
            lanternN++;
            var lx2 = it.x + it.rect.hx * 0.55, lz2 = it.z - it.rect.hz * 0.4;
            accentDark.push([lx2, it.h + 0.02, lz2, 0.14, 0.05, 0.14, 0]);
            flameAt(lx2, it.h + 0.07, lz2, 0.1, 0.22);
          });
        }
        if (recipe === 'forge') {
          (L.decor || []).forEach(function (d) {
            if (d.type !== 'forge-furnace') return;
            flameAt(d.x - 0.55, 0.3, d.z, 0.5, 0.85);
            fireLightPos = { x: d.x - 1.2, z: d.z, y: 1.0 };
          });
        }
      }
      inst(unitBox, sm.floorAlt, floorTilesA, 'int3-store-floor-tiles');
      inst(unitBox, sm.panelInset, floorTilesB, 'int3-store-floor-tiles-b');
      inst(unitBox, sm.brass, floorTrim, 'int3-store-floor-trim');
      inst(unitBox, sm.runner, runnerParts, 'int3-store-runner');
      inst(unitBox, sm.panel, wallPanels, 'int3-store-wall-panels');
      inst(unitBox, sm.panelInset, wallInsets, 'int3-store-wall-insets');
      inst(unitBox, sm.trim, wallRails, 'int3-store-wall-rails');
      inst(unitBox, sm.panelInset, wallBase, 'int3-wall-baseboards');
      inst(unitBox, sm.brass, wallCrown, 'int3-wall-crown-trim');
      inst(unitBox, sm.brass, wallStiles, 'int3-wall-stiles');
      inst(unitBox, sm.brass, wallCorners, 'int3-wall-corner-posts');
      inst(unitBox, sm.brass, wallMould, 'int3-wall-moulding');
      inst(unitBox, sm.trim, wallPatternA, 'int3-wall-pattern-a');
      inst(unitBox, sm.panelInset, wallPatternB, 'int3-wall-pattern-b');
      inst(unitBox, sm.brass, sconceArms, 'int3-wall-sconce-arms');
      inst(unitBox, sm.warm, sconceShades, 'int3-wall-sconces');
      inst(unitBox, sm.runner, castleBannerParts, 'int3-castle-banners');
      inst(unitBox, mats.bookA, bookA, 'int3-shelf-books-a');
      inst(unitBox, mats.bookB, bookB, 'int3-shelf-books-b');
      inst(unitBox, mats.bookC, bookC, 'int3-shelf-books-c');
      inst(unitBox, sm.runner, beddingParts, 'int3-bedding');
      inst(unitBox, sm.warm, pillowParts, 'int3-pillows');
      inst(unitBox, sm.shelf, sideTableParts, 'int3-side-tables');
      inst(unitBox, sm.shelf, diningParts, 'int3-dining-set');
      inst(unitBox, sm.panel, kitchenParts, 'int3-kitchen-counter');
      inst(unitBox, sm.brass, artFrames, 'int3-wall-art-frames');
      inst(unitBox, sm.panelInset, artPanels, 'int3-wall-art-panels');
      inst(unitBox, sm.warm, artSconces, 'int3-wall-art-sconces');
      inst(unitBox, windowMat, windowGlass, 'int3-window-glass');
      inst(unitBox, sm.brass, windowFrames, 'int3-window-frames');
      inst(unitBox, sm.panelInset, windowDrapes, 'int3-window-drapes');
      inst(unitBox, sm.shelfDark, lampBases, 'int3-furniture-lamp-bases');
      inst(unitBox, sm.warm, lampShades, 'int3-furniture-lamps');
      inst(unitBox, mats.stockB, propA, 'int3-tabletop-props-a');
      inst(unitBox, mats.stockC, propB, 'int3-tabletop-props-b');
      inst(unitBox, sm.trim, propC, 'int3-tabletop-props-c');
      inst(unitBox, sm.panelInset, ceilBeams, 'int3-store-ceiling-beams');
      inst(unitBox, sm.trim, ceilCove, 'int3-store-ceiling-cove');
      inst(unitBox, sm.warm, warmStrips, 'int3-store-warm-strips');
      inst(unitBox, sm.wall, frontBacks, 'int3-store-counter-backs');
      inst(unitBox, mats.glass, frontPanels, 'int3-store-counter-fronts');
      inst(unitBox, sm.trim, frontStrips, 'int3-store-counter-strips');
      inst(unitBox, sm.trim, frontRails, 'int3-store-sign-rails');
      inst(unitBox, sm.trim, shelfGlow, 'int3-store-shelf-glow');
      inst(unitBox, sm.shelf, shelfFrames, 'int3-store-shelf-frames');
      inst(unitBox, sm.shelf, shelfBoards, 'int3-store-shelf-boards');
      inst(unitBox, sm.shelfDark, shelfBacks, 'int3-store-shelf-backs');
      inst(unitBox, sm.brass, shelfLabels, 'int3-store-shelf-labels');
      inst(unitBox, sm.shelfDark, counterTops, 'int3-store-counter-tops');
      inst(unitBox, sm.brass, counterPosts, 'int3-store-counter-posts');
      inst(unitBox, mats.glass, glassCase, 'int3-store-glass-case');
      inst(unitBox, sm.brass, brassParts, 'int3-store-brass');
      inst(unitBox, sm.panel, kioskBody, 'int3-hiring-kiosk');
      inst(unitBox, sm.shelfDark, kioskDark, 'int3-hiring-kiosk-base');
      inst(unitBox, mats.stockD, sliceLow, 'int3-store-slice-low');
      inst(unitBox, sliceCatMat, sliceSide, 'int3-store-slice-goods');
      inst(unitBox, sm.trim, sliceTop, 'int3-store-slice-top');
      inst(unitBox, sm.brass, sliceGold, 'int3-store-slice-gold');
      inst(unitBox, sm.brass, accentGold, 'int3-accent-gold');
      inst(unitBox, sm.trim, accentEmerald, 'int3-accent-emerald');
      inst(unitBox, sm.warm, accentWarm, 'int3-accent-warm');
      inst(unitBox, sm.glass, accentGlass, 'int3-accent-glass');
      inst(unitBox, sm.panelInset, accentDark, 'int3-accent-dark');
      inst(unitBox, fireMats.out, fireOut, 'int3-fire-out');
      inst(unitBox, fireMats.mid, fireMid, 'int3-fire-mid');
      inst(unitBox, fireMats.core, fireCore, 'int3-fire-core');
      inst(unitBox, mats.stockD, cellBars, 'int3-dungeon-cell-bars');
      inst(unitBox, sm.shelfDark, furnaceParts, 'int3-forge-furnace');
      inst(unitBox, sm.warm, fireParts, 'int3-forge-fire');
      inst(unitBox, sm.shelfDark, vaultParts, 'int3-bank-vault-door');
      inst(unitBox, sm.shelfDark, studioParts, 'int3-studio-stands');
      inst(unitBox, sliceCatMat, heroCat, 'int3-hero-display');
      inst(unitBox, sm.shelfDark, heroDark, 'int3-finish-dark');
      inst(unitBox, sm.runner, canopyParts, 'int3-market-canopies');
      inst(unitBox, mats.stockA, shopCatParts.items, 'int3-shop-items');
      inst(unitBox, mats.stockC, shopCatParts.mounts, 'int3-shop-mounts');
      inst(unitBox, mats.stockB, shopCatParts.ships, 'int3-shop-ships');
      inst(unitBox, mats.stockE, shopCatParts.health, 'int3-shop-health');
      inst(unitBox, sm.panel, shopClothParts, 'int3-shop-cloth');
      inst(unitBox, sm.trim, cropParts, 'int3-farm-crops');
      inst(unitBox, sm.panelInset, boardParts, 'int3-finish-boards');
      inst(unitBox, sm.warm, ringParts, 'int3-tower-ring');
      inst(unitBox, sm.panelInset, stoneParts, 'int3-dungeon-stone-floor');
      Object.keys(stock).forEach(function (key) { inst(unitBox, mats[key], stock[key], 'int3-store-' + key); });
      // shop selection marker (2026-11-28 specialized stores): host moves it to the selected asset's shelf slot
      var selMark = new THREE.Mesh(unitBox, sm.trim); selMark.name = 'int3-shop-selection'; selMark.visible = false; g.add(selMark); own.push(selMark);
      // NPCs (placeholder capsules; setNpcFactory swaps in rigged agents later). Store-running roles get a
      // richer merchant figure (detail pass 2026-11-28): slice-layered torso, apron, arms forward at the
      // counter, cap + visor, role nameplate. Still an NPC placeholder — never an agent or realm character.
      var armGeo = new THREE.BoxGeometry(1, 1, 1); armGeo.translate(0, -0.5, 0);
      function merchantFigure(role) {
        var grp = new THREE.Group(); grp.name = 'int3-merchant:' + role;
        var bodyMat = npcMat(role), parts = {};
        function part(mat, x, y, z, sx, sy, sz, geo) {
          var m = new THREE.Mesh(geo || unitBox, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); grp.add(m); own.push(m); return m;
        }
        [-1, 1].forEach(function (s) {
          part(mats.stockD, s * 0.11, 0.06, 0, 0.16, 0.46, 0.20);                    // legs
          part(sm.shelfDark, s * 0.11, 0, 0.03, 0.18, 0.07, 0.27);                 // boots
        });
        part(bodyMat, 0, 0.52, 0, 0.44, 0.20, 0.28); part(bodyMat, 0, 0.72, 0, 0.50, 0.20, 0.30); part(bodyMat, 0, 0.92, 0, 0.46, 0.18, 0.27);   // slice-layered torso
        part(sm.panelInset, 0, 0.56, 0.155, 0.34, 0.50, 0.03);                     // apron
        part(sm.brass, 0, 1.04, 0.16, 0.36, 0.035, 0.03);                          // apron strap
        part(sm.trim, 0.10, 0.88, 0.175, 0.09, 0.09, 0.02);                        // chest badge (r2)
        part(sm.warm, 0, 0.80, 0.16, 0.10, 0.10, 0.03);                            // glow chest core — resident glow-bot read (declutter 2026-12-01)
        part(bodyMat, 0, 1.10, 0, 0.58, 0.12, 0.30);                               // shoulders
        parts.armL = part(bodyMat, -0.33, 1.14, 0.02, 0.11, 0.44, 0.13, armGeo); parts.armL.rotation.x = -0.95; parts.armL.rotation.z = 0.12;
        parts.armR = part(bodyMat, 0.33, 1.14, 0.02, 0.11, 0.44, 0.13, armGeo); parts.armR.rotation.x = -0.95; parts.armR.rotation.z = -0.12;
        var head = new THREE.Group(); head.position.set(0, 1.22, 0); grp.add(head); parts.head = head;
        var hm = new THREE.Mesh(unitBox, bodyMat); hm.scale.set(0.30, 0.30, 0.28); head.add(hm); own.push(hm);
        var vs = new THREE.Mesh(unitBox, sm.trim); vs.position.set(0, 0.16, 0.145); vs.scale.set(0.24, 0.07, 0.03); head.add(vs); own.push(vs);
        var cap = new THREE.Mesh(unitBox, sm.brass); cap.position.set(0, 0.30, 0); cap.scale.set(0.37, 0.06, 0.35); head.add(cap); own.push(cap);
        var brim = new THREE.Mesh(unitBox, sm.brass); brim.position.set(0, 0.27, 0.22); brim.scale.set(0.30, 0.03, 0.14); head.add(brim); own.push(brim);
        var capTop = new THREE.Mesh(unitBox, bodyMat); capTop.position.set(0, 0.36, 0); capTop.scale.set(0.24, 0.09, 0.24); head.add(capTop); own.push(capTop);
        if (role !== 'shopper') {   // declutter (2026-12-01): shoppers are customers — no floating role plate competing with stall signs
          var plate = new THREE.Mesh(signPlane, shopSignMat(role === 'shopkeeper' ? 'SHOPKEEPER' : String(role).toUpperCase()));
          plate.position.set(0, 1.88, 0); plate.scale.set(0.74, 0.19, 1); plate.name = 'int3-merchant-nameplate'; grp.add(plate); own.push(plate);
        }
        return { obj: grp, parts: parts };
      }
      var npcs = [];
      pickNpcs(L.npcs, MAX_NPCS).forEach(function (n, k) {   // lane V09R18: fair cap selection (was slice — starved late-appended roles at real sizes)
        var obj = null, parts = null;
        if (npcFactory) { try { obj = npcFactory(n, b); } catch (e) { obj = null; } }
        if (!obj && (n.role === 'shopkeeper' || n.role === 'vendor' || n.role === 'trader' || n.role === 'curator' || n.role === 'host' || n.role === 'smith' || n.role === 'teacher' || n.role === 'student' || n.role === 'crafter' || n.role === 'farmer' || n.role === 'bartender' || n.role === 'dealer' || n.role === 'shopper')) { var mf = merchantFigure(n.role); obj = mf.obj; parts = mf.parts; }   // lane V09R17: life roles get the articulated figure (was partless capsule); shoppers added 2026-12-01
        if (!obj) { obj = new THREE.Mesh(npcGeo, npcMat(n.role)); var v = new THREE.Mesh(visorGeo, mats.trim); obj.add(v); }
        obj.position.set(n.x, 0, n.z); obj.rotation.y = n.face * Math.PI / 2; if (!parts) obj.name = 'int3-npc:' + n.role; g.add(obj);
        npcs.push({ obj: obj, slot: n, phase: (k * 1.7) % 6.28, base: n.face * Math.PI / 2, wx: 0, wz: 0, parts: parts });
      });
      // SEATED agents (2026-10-16): up to 3 sofa seats per room get a seated agent - only with a real agent factory (no seated capsules)
      if (npcFactory) (L.seats || []).slice(0, 3).forEach(function (n, k) {
        var obj = null; try { obj = npcFactory(n, b); } catch (e) { obj = null; } if (!obj) return;
        obj.position.set(n.x, 0, n.z); obj.rotation.y = n.face * Math.PI / 2; obj.name = 'int3-seated:' + k; g.add(obj);
      });
      var cols = worldColliders(b, L, floorY);
      var markers = L.uses.map(function (u) {
        var mk = useMarker(b, u), p = toWorld(b, u.x, u.z);
        mk.pos.x = p[0]; mk.pos.y = floorY; mk.pos.z = p[1]; mk.pos_m = [p[0] / U, -p[1] / U, floorY / U]; return mk;
      });
      npcs.forEach(function (n) { var p = toWorld(b, n.slot.x, n.slot.z); n.wx = p[0]; n.wz = p[1]; });
      st.built++;
      return { b: b, L: L, group: g, own: own, leaves: leaves, npcs: npcs, cols: cols, markers: markers, floorY: floorY, door: 0, removed: null, hidden: null, selMark: selMark, fire: fireLightPos, mats: sm, windowMat: windowMat, cycle: interiorCycleFor(null), floorFinish: floorFinishFor(L.recipe) };
    }
    function disposeRecord(r) {
      r.own.forEach(function (m) { if (m.dispose) m.dispose(); });   // InstancedMesh.dispose frees instance buffers; geometries/materials are shared
      r.group.clear && r.group.clear();
      r.own.length = 0; st.disposed++;
    }

    // ── colliders: swap the building's solid OBB for its shell while near (never edits canon data) ──
    function layoutRef() { return opts.layout || win.WORLD_LAYOUT || null; }
    function sameObb(c, o) {
      if (!c || !o || Math.abs(c.x - o.x) >= 0.5 || Math.abs(c.z - o.z) >= 0.5) return false;
      return o.hx > 0 ? (c.hx > 0 && Math.abs(c.hx - o.hx) < 0.5 && Math.abs(c.hz - o.hz) < 0.5) : (c.r > 0 && Math.abs(c.r - o.r) < 0.5);
    }
    function swap(r, on) {
      var Lay = layoutRef(), rc = Lay && Lay.realmColliders;
      if (!rc) return;
      var i, o = r.b.canon;
      if (on) {
        if (o) for (i = rc.length - 1; i >= 0; i--) if (sameObb(rc[i], o)) { r.removed = rc.splice(i, 1)[0]; break; }
        for (i = 0; i < r.cols.length; i++) rc.push(r.cols[i]);
      } else {
        for (i = rc.length - 1; i >= 0; i--) if (r.cols.indexOf(rc[i]) >= 0) rc.splice(i, 1);
        if (r.removed) { rc.push(r.removed); r.removed = null; }
      }
      st.swaps++;
      if (typeof win.buildWorldCollision === 'function') { try { win.buildWorldCollision(Lay); } catch (e) { warn('buildWorldCollision threw'); } }
      if (opts.onCollidersChanged) { try { opts.onCollidersChanged(on, r.b); } catch (e) {} }
    }

    // ── exterior: hide the building's own fabric instance while inside (restored exactly on exit) ──
    function fabricGroup() { return opts.fabricGroup || (scene.getObjectByName && scene.getObjectByName('grid-fabric-v4')) || null; }
    function setExterior(r, visible) {
      if (opts.setExteriorVisible) { try { opts.setExteriorVisible(r.b, visible); } catch (e) {} return; }
      var ext = r.b.ext, fg = ext && fabricGroup();
      if (!fg) return;
      if (!visible) {
        if (r.hidden) return;
        r.hidden = [];
        fg.traverse(function (m) {
          if (!m.isInstancedMesh || m.name !== 'cluster:' + ext.key) return;
          for (var i = 0; i < m.count; i++) {
            m.getMatrixAt(i, tmpM); var e = tmpM.elements;
            if (Math.abs(e[12] - ext.x) < 0.6 && Math.abs(e[14] - ext.z) < 0.6) { r.hidden.push({ m: m, i: i, mat: tmpM.clone() }); m.setMatrixAt(i, zeroM); m.instanceMatrix.needsUpdate = true; }
          }
        });
      } else if (r.hidden) {
        r.hidden.forEach(function (h) { h.m.setMatrixAt(h.i, h.mat); h.m.instanceMatrix.needsUpdate = true; });
        r.hidden = null;
      }
    }
    function cityMarkers() { var c = opts.city || win.__cityV3; return c && Array.isArray(c.markers) ? c.markers : null; }
    function injectMarkers(r, on) {
      var list = cityMarkers(); if (!list) return;
      for (var i = list.length - 1; i >= 0; i--) if (list[i] && list[i].interior && list[i].interior.building === r.b.id) list.splice(i, 1);
      if (on) for (i = 0; i < r.markers.length; i++) list.push(r.markers[i]);
    }
    function setInside(v) {
      if (!active || v === inside) return;
      inside = v;
      setExterior(active, !v);
      injectMarkers(active, v);
      if (v) { st.enters++; if (opts.onEnter) try { opts.onEnter(active.b); } catch (e) {} }
      else { st.exits++; if (opts.onExit) try { opts.onExit(active.b); } catch (e) {} }
    }
    function lightsFor(r) {
      for (var i = 0; i < lightPool.length; i++) {
        var l = lightPool[i], p = r && r.L.lights[i];
        if (!p) { l.intensity = 0; continue; }
        var w = toWorld(r.b, p.x, p.z, sW); l.position.set(w[0], r.floorY + p.y * U, w[1]); l.color.setHex(interiorLightTint(r.b && r.b.key, r.L && r.L.recipe)); l.intensity = 40 * U * U;
      }
      // FIRE (2026-11-30): the reserved 4th pool light carries the warm fire pool (flickered in update)
      if (r && r.fire) {
        var fl = lightPool[MAX_LIGHTS - 1], fw = toWorld(r.b, r.fire.x, r.fire.z, sW);
        fl.position.set(fw[0], r.floorY + r.fire.y * U, fw[1]); fl.color.setHex(0xff9a3c); fl.intensity = 24 * U * U;
      }
    }
    function activate(b) {
      if (active && active.b === b) return active;
      if (active) deactivate();
      var r = null;
      for (var i = 0; i < cache.length; i++) if (cache[i].b === b) { r = cache.splice(i, 1)[0]; break; }
      if (!r) r = buildRecord(b);
      scene.add(r.group); swap(r, true); lightsFor(r); active = r;
      return r;
    }
    function deactivate() {
      if (!active) return;
      var r = active;
      setInside(false);
      swap(r, false); scene.remove(r.group); lightsFor(null); active = null;
      cache.unshift(r);
      while (cache.length > CACHE_N) disposeRecord(cache.pop());
    }
    function refreshRecord(b) {   // placed furniture changed: rebuild this interior so meshes/colliders/seats match the layout
      var wasActive = !!(active && active.b === b);
      if (wasActive) deactivate();
      for (var i = cache.length - 1; i >= 0; i--) if (cache[i].b === b) disposeRecord(cache.splice(i, 1)[0]);
      if (wasActive) activate(b);
      return true;
    }

    // ── spatial index (80 m cells, numeric keys → no per-frame allocation) ──
    function gk(ix, iz) { return ix * 131071 + iz; }
    function addBuilding(b) {
      if (byId[b.id]) return byId[b.id];
      byId[b.id] = b; buildings.push(b);
      var k = gk(Math.floor(b.cx / CELL), Math.floor(b.cz / CELL)), a = grid.get(k); if (!a) grid.set(k, a = []); a.push(b);
      return b;
    }
    function distTo(b, x, z) {   // metres from (x,z) to the footprint rectangle (0 inside)
      toLocal(b, x, z, sLoc);
      var ex = Math.abs(sLoc[0]) - b.w / 2, ez = Math.abs(sLoc[1]) - b.d / 2;
      ex = ex > 0 ? ex : 0; ez = ez > 0 ? ez : 0; return Math.sqrt(ex * ex + ez * ez);
    }
    var qBest = null, qBestD = 0;
    function nearestBuilding(x, z, maxM) {
      qBest = null; qBestD = maxM;
      var ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), dx, dz, a, i, d;
      for (dx = -1; dx <= 1; dx++) for (dz = -1; dz <= 1; dz++) {
        a = grid.get(gk(ix + dx, iz + dz)); if (!a) continue;
        for (i = 0; i < a.length; i++) { d = distTo(a[i], x, z); if (d <= qBestD) { qBestD = d; qBest = a[i]; } }
      }
      return qBest;
    }

    // ── load ──
    function ingest(data) { indexBuildings(data).forEach(addBuilding); loaded = true; return api; }
    var ready;
    if (opts.data) ready = Promise.resolve(ingest(opts.data));
    else {
      var base = opts.base || '/assets/world/';
      var fj = opts.fetchJSON || function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }); };
      // 2026-10-16: interiors follow the buildings that are actually drawn - the designed district layout (tools/city-layout-gen.cjs); ?citylayout=0 = old fabric
      var fabFile = (typeof location !== 'undefined' && /[?&](citylayout=0|fullcity=1)/.test(location.search)) ? 'grid-fabric-v4.json' : 'grid-fabric-districts-v1.json?v=20261023n';
      ready = Promise.all([fj(base + fabFile).catch(function () { return fj(base + 'grid-fabric-v4.json'); }), fj(base + 'canon-colliders-v4.json?v=7'), fj(base + 'markers-v4.json?v=20261023a')])
        .then(function (res) { return disposed ? api : ingest({ fabric: res[0], canon: res[1], markers: res[2] }); });
    }
    if (opts.data) loaded = true;

    // ── per frame (allocation-free) ──
    function update(dt) {
      if (!loaded || disposed) return;
      // finite frame clock (2026-12-04 buildings slice): non-finite/non-positive dt reads as the frozen
      // frame (0) — Infinity used to poison `time` (fire/NPC sin() NaN forever), negative dt rewound the
      // clock (doors shut at the door, activation scan delayed). Valid dt > 0 is bit-identical.
      dt = (typeof dt === 'number' && isFinite(dt) && dt > 0) ? dt : 0;
      time += dt; if (!isFinite(time)) time = 0;   // overflow self-heal: never leave the clock non-finite
      scanAcc += dt;
      // FIRE flicker (2026-11-30): shared materials + the pooled fire light, allocation-free
      var fk = 0.94 + 0.11 * Math.sin(time * 11.3) + 0.05 * Math.sin(time * 23.7 + 1.3);
      fireMats.out.color.setHex(0xff6a2a).multiplyScalar(fk);
      fireMats.mid.color.setHex(0xffa63c).multiplyScalar(0.94 + 0.11 * Math.sin(time * 13.1 + 2.1));
      fireMats.core.color.setHex(0xffe6a3).multiplyScalar(0.96 + 0.08 * Math.sin(time * 17.7 + 0.6));
      if (active && active.fire) lightPool[MAX_LIGHTS - 1].intensity = 24 * U * U * fk;
      var P = opts.getPlayer ? opts.getPlayer() : null, pos = P && P.pos;
      if (!pos) return;
      if (scanAcc >= SCAN_S) {
        scanAcc = 0;
        var keep = active && distTo(active.b, pos.x, pos.z) <= RELEASE_M;
        var nb = nearestBuilding(pos.x, pos.z, ACTIVATE_M);
        if (active && (inside || (keep && (!nb || nb === active.b || distTo(active.b, pos.x, pos.z) <= qBestD + 0.5)))) { /* stay */ }
        else if (nb) activate(nb);
        else if (active && !keep) deactivate();
      }
      if (!active) return;
      var r = active, b = r.b, L = r.L;
      var cycleState = null;
      try { cycleState = opts.getCycle ? opts.getCycle() : (win.WorldDayClock && win.WorldDayClock.now ? win.WorldDayClock.now() : (win.__w3dDebug && win.__w3dDebug.skyV4 && win.__w3dDebug.skyV4.clock ? win.__w3dDebug.skyV4.clock() : null)); } catch (e) { cycleState = null; }
      var cyc = interiorCycleFor(cycleState), wg = windowGlowFor(L.recipe, cyc);
      r.cycle = cyc; r.windowGlow = wg;
      if (r.windowMat) { r.windowMat.color.copy(r.windowMat.userData.dayColor).lerp(r.windowMat.userData.tmpColor.setHex(wg.color), cyc.windowGlow); r.windowMat.opacity = 0.42 + cyc.windowGlow * 0.38; }
      if (r.mats) {
        if (r.mats.glass) { r.mats.glass.emissive.setHex(wg.color); r.mats.glass.color.setHex(wg.color).multiplyScalar(0.22 + cyc.windowGlow * 0.5); r.mats.glass.emissiveIntensity = wg.intensity * 1.35; r.mats.glass.opacity = 0.42 + cyc.windowGlow * 0.28; }
        if (r.mats.warm) r.mats.warm.emissiveIntensity = 1.15 + wg.intensity * 0.75;
        if (r.mats.trim) r.mats.trim.emissiveIntensity = 0.95 + cyc.floorSheen * 0.55;
        if (r.mats.floorAlt) r.mats.floorAlt.roughness = clamp(0.68 - (r.floorFinish ? r.floorFinish.sheen : 0.3) * cyc.floorSheen * 0.42, 0.18, 0.78);
      }
      for (var li2 = 0; li2 < Math.min(L.lights.length, MAX_LIGHTS); li2++) {
        if (r.fire && li2 === MAX_LIGHTS - 1) continue;
        lightPool[li2].intensity = 40 * U * U * wg.lampBoost;
      }
      toLocal(b, pos.x, pos.z, sLoc);
      var lx = sLoc[0], lz = sLoc[1], py = pos.y;
      var inY = !isFinite(py) || (py >= r.floorY - 1.5 * U && py <= r.floorY + (L.ceil + 0.5) * U);
      setInside(inY && Math.abs(lx) < L.W / 2 - 0.05 && Math.abs(lz) < L.D / 2 - 0.05);
      // door leaves
      var ddx = lx - L.door.x, ddz = lz - L.D / 2, near = inY && (ddx * ddx + ddz * ddz) < DOOR_OPEN_M * DOOR_OPEN_M;
      var tgt = near ? 1 : 0;
      if (r.door !== tgt) {
        r.door += (tgt > r.door ? 1 : -1) * dt * 3; r.door = r.door < 0 ? 0 : r.door > 1 ? 1 : r.door;
        var doorEase = r.door * r.door * (3 - 2 * r.door);   // animations polish: same travel time, no hard start/stop pop
        var off = L.door.w / 4 + doorEase * L.door.w * 0.48;
        r.leaves[0].position.x = L.door.x - off; r.leaves[1].position.x = L.door.x + off;
      }
      // NPCs: idle bob, face the player when close
      for (var i = 0; i < r.npcs.length; i++) {
        var n = r.npcs[i], o = n.obj, ex = lx - n.slot.x, ez = lz - n.slot.z;
        var mo = n.parts ? motionFor(n.slot.role, time, n.phase) : null;
        o.position.y = Math.sin(time * 2 + n.phase) * 0.025 + (mo ? mo.bob : 0);
        var want = (inside && ex * ex + ez * ez < 16) ? Math.atan2(ex, ez) : n.base, cur = o.rotation.y, dlt = want - cur;
        while (dlt > Math.PI) dlt -= 2 * Math.PI; while (dlt < -Math.PI) dlt += 2 * Math.PI;
        o.rotation.y = cur + dlt * (dt * 4 < 1 ? dt * 4 : 1);
        if (n.parts && mo) {   // role idle/work motion (V09R17 + 2026-11-30 secondary reads)
          n.parts.armL.rotation.x = mo.armL; n.parts.armR.rotation.x = mo.armR;
          n.parts.armL.rotation.z = 0.12 + mo.armLZ; n.parts.armR.rotation.z = -0.12 + mo.armRZ;
          n.parts.head.rotation.y = mo.headY; n.parts.head.rotation.x = mo.headX;
          n.parts.head.position.y = 1.22 + mo.bob; n.parts.head.position.z = mo.torso * 0.35;
        }
      }
    }

    // ── API ──
    function handleInteract(m) {
      if (!m || !m.interior || !active || m.interior.building !== active.b.id) return false;
      if (opts.onUse) { try { opts.onUse({ building: active.b, kind: m.interior.kind, type: m.interior.type, marker: m }); } catch (e) { warn('onUse threw: ' + (e && e.message)); } }
      return true;
    }
    function nearestUse(pos, r_m) {
      if (!active || !pos) return null;
      /* Y-GATE (2026-12-03 buildings slice): markers live on the ground floor (pos.y = floorY),
         but the XZ-only scan fired through the floor — a player on an upper level (storey =
         ceil + 0.5 m, world-interior-levels), on the roof, or below the floor triggered ground
         uses and suppressed WorldSit's E-to-sit. Gate to ±1.5 m of the marker floor (jump/step
         slack); a missing/non-finite y keeps the old contract, mirroring update()'s inY. */
      var py = (typeof pos.y === 'number' && isFinite(pos.y)) ? pos.y : null;
      var best = null, bd = (r_m || 1.6) * U, i, m;
      for (i = 0; i < active.markers.length; i++) { m = active.markers[i]; if (py != null && Math.abs(py - m.pos.y) > 1.5 * U) continue; var dx = m.pos.x - pos.x, dz = m.pos.z - pos.z, d = Math.sqrt(dx * dx + dz * dz); if (d < bd) { bd = d; best = m; } }
      return best;
    }
    function doorWorld(b, dz) { var p = toWorld(b, b._doorX != null ? b._doorX : clamp(b.doorX || 0, -b.w / 2 + 1.8, b.w / 2 - 1.8), b.d / 2 + dz); return { x: p[0], y: floorOf(b), z: p[1] }; }
    var api = {
      ready: ready, update: update,
      nearestDoor: function (pos) {
        if (!pos) return null;
        var b = nearestBuilding(pos.x, pos.z, ACTIVATE_M); if (!b) return null;
        var d = doorWorld(b, 0), dx = d.x - pos.x, dz = d.z - pos.z;
        /* Y-GATE (2026-12-03 buildings slice): the door is a ground-floor feature (d.y = floorY);
           XZ-only reporting showed a ghost door while flying over, on the roof, or below the
           floor. Band = floorY −1.5 m (step-down slack, as in update()'s inY) to floorY +3 m
           (door head + step-up; the lowest storey is ceil+0.5 ≥ 3.5 m, so level 1 stays out).
           A missing/non-finite y keeps the old contract. */
        if (typeof pos.y === 'number' && isFinite(pos.y) && (pos.y < d.y - 1.5 * U || pos.y > d.y + 3 * U)) return null;
        return { building: b, id: b.id, recipe: b.recipe, door: d, dist_m: Math.sqrt(dx * dx + dz * dz) / U };
      },
      enter: function (id) { var b = byId[id]; if (!b) return null; var r = activate(b); var p = toWorld(b, r.L.door.x, r.L.D / 2 - 1.4); return { x: p[0], y: r.floorY, z: p[1], rotY: b.rot + Math.PI }; },
      exit: function () { if (!active) return null; var b = active.b, p = toWorld(b, active.L.door.x, active.L.D / 2 + 1.8); return { x: p[0], y: active.floorY, z: p[1], rotY: b.rot }; },
      isInside: function () { return inside; },
      current: function () { return active ? active.b : null; },
      active: function () { return active; },
      building: function (id) { return byId[id] || null; },
      buildings: function () { return buildings; },
      register: function (spec) { return addBuilding(spec && spec.recipe && spec.cx != null ? spec : registerBoard(spec)); },
      handleInteract: handleInteract, nearestUse: nearestUse,
      use: function (pos) { var m = nearestUse(pos); return m ? handleInteract(m) : false; },
      setNpcFactory: function (fn) { npcFactory = typeof fn === 'function' ? fn : null; },
      // specialized-store selection: sel = { slot } (row index) or null to clear. Marker lands on the
      // shelf-stock slot for that row; with no shelves it frames the counter-front category sign zone.
      setShopSelection: function (sel) {
        if (!active || !active.selMark) return false;
        var mk = active.selMark;
        if (!sel) { mk.visible = false; return true; }
        var decor = active.L.decor || [], shelves = decor.filter(function (d) { return d.type === 'shelf-stock'; });
        var slot = Math.max(0, sel.slot | 0);
        if (shelves.length) {
          var d = shelves[slot % shelves.length], f = rotPt(0, 1, d.q), lat = rotPt(1, 0, d.q);
          var count = Math.max(3, Math.floor(d.w / 0.30)), k = slot % count, off = -d.w / 2 + (k + 0.5) * (d.w / count);
          mk.position.set(d.x + lat[0] * off + f[0] * (d.d / 2 + 0.05), 1.08, d.z + lat[1] * off + f[1] * (d.d / 2 + 0.05));
          mk.scale.set(d.w / count * 0.98, 0.58, 0.06); mk.rotation.y = d.q * Math.PI / 2;
        } else {
          var sign = decor.filter(function (d) { return d.type === 'category-sign'; })[0];
          if (!sign) { mk.visible = false; return false; }
          mk.position.set(sign.x, sign.y, sign.z); mk.scale.set(sign.w + 0.08, sign.h + 0.08, 0.04); mk.rotation.y = sign.q * Math.PI / 2;
        }
        mk.visible = true; return true;
      },
      layoutOf: function (id) { var b = byId[id]; return b ? makeLayout(b, furniture) : null; },
      layoutRevision: function (id) { var b = byId[id]; return b ? (b._placedRevision || 0) : 0; },
      placedFurniture: function (id) { var b = byId[id]; return b && Array.isArray(b.placedFurniture) ? b.placedFurniture.map(function (p) { return { id: p.id || null, itemId: p.itemId || null, kind: p.kind, x: +p.x, z: +p.z, q: p.q | 0 }; }) : []; },
      setPlacedFurniture: function (id, placements) {
        var b = byId[id]; if (!b) return false;
        b.placedFurniture = (Array.isArray(placements) ? placements : []).filter(function (p) { return p && p.kind && isFinite(+p.x) && isFinite(+p.z); })
          .map(function (p) { return { id: p.id || null, itemId: p.itemId || null, kind: String(p.kind), x: +p.x, z: +p.z, q: p.q | 0 }; });
        b._placedRevision = (b._placedRevision || 0) + 1;
        return refreshRecord(b);
      },
      // deed furnished state (2026-12-01 lane9): bare shell until the deed is furnished.
      // Price stays server-side/unset here — this only dresses/undresses the room.
      setFurnished: function (id, furnished) {
        var b = byId[id]; if (!b) return false;
        var f = !!furnished;
        if (b.furnished === f) return true;
        b.furnished = f;
        return refreshRecord(b);
      },
      syncFurnished: function (deeds) {
        if (!deeds) return;   // no deed data yet is not proof of bare — keep current state
        buildings.forEach(function (b) {
          if (!b.deedGated) return;
          var f = !!(deeds[b.id] && deeds[b.id].furnished);
          if (b.furnished !== f) { b.furnished = f; refreshRecord(b); }
        });
      },
      // agents use the same slots as humans: world positions of every NPC slot and use point of a building
      slots: function (id) {
        var b = byId[id]; if (!b) return null;
        var L = (active && active.b === b) ? active.L : makeLayout(b, furniture), y = floorOf(b);
        function w(p, extra) { var q = toWorld(b, p.x, p.z), o = { x: q[0], y: y, z: q[1] }; for (var k in extra) o[k] = extra[k]; return o; }
        return { npcs: L.npcs.map(function (n) { return w(n, { role: n.role, kind: n.kind }); }),
          uses: L.uses.map(function (u) { return w(u, { type: u.type, kind: u.kind, tag: u.tag }); }), door: w({ x: L.door.x, z: L.D / 2 + 1.0 }, {}), farm: L.farm || null };
      },
      // ownable buildings (growth-farm towers, homes): data hook only — the plot/ledger backend owns claims and SPARKS
      setOwner: function (id, ownerId) {
        var b = byId[id]; if (!b) return false;
        b.ownerId = ownerId == null ? null : String(ownerId);
        var recs = cache.concat(active ? [active] : []);
        recs.forEach(function (r) {
          if (r.b !== b) return;
          if (r.L.farm) r.L.farm.ownerId = b.ownerId;
          r.markers.forEach(function (m) { if ('owner_id' in m.props) m.props.owner_id = b.ownerId; });
        });
        return true;
      },
      stats: function () {
        var by = {}; buildings.forEach(function (b) { by[b.recipe] = (by[b.recipe] || 0) + 1; });
        return { loaded: loaded, buildings: buildings.length, byRecipe: by, active: active ? active.b.id : null, inside: inside,
          cached: cache.map(function (r) { return r.b.id; }), alive: cache.length + (active ? 1 : 0), inScene: active ? 1 : 0,
          npcs: active ? active.npcs.length : 0, uses: active ? active.markers.length : 0, colliders: active ? active.cols.length : 0,
          lights: active ? Math.min(active.L.lights.length, MAX_LIGHTS) : 0, drawCalls: active ? active.own.length + 2 + active.npcs.length * 2 : 0,
          built: st.built, disposed: st.disposed, swaps: st.swaps, enters: st.enters, exits: st.exits };
      },
      dispose: function () {
        deactivate(); while (cache.length) disposeRecord(cache.pop());
        lightPool.forEach(function (l) { scene.remove(l); }); disposed = true;
        Object.keys(templates).forEach(function (k) { templates[k].parts.forEach(function (p) { p.geo.dispose(); }); });
        unitBox.dispose(); npcGeo.dispose(); visorGeo.dispose();
        Object.keys(styles).forEach(function (s) { var set = styles[s]; Object.keys(set).forEach(function (k) { set[k].dispose(); }); });
        Object.keys(fbMats).forEach(function (k) { fbMats[k].dispose(); }); Object.keys(npcMats).forEach(function (k) { npcMats[k].dispose(); });
      }
    };
    return api;
  }

  var PURE = { U: U, WALL_T: WALL_T, PLAYER_R: PLAYER_R, ACTIVATE_M: ACTIVATE_M, RELEASE_M: RELEASE_M, MAX_NPCS: MAX_NPCS, MAX_LIGHTS: MAX_LIGHTS, CACHE_N: CACHE_N,
    SC_TYPES: SC_TYPES, SC_MODEL_BOUNDS: SC_MODEL_BOUNDS, fabricFrame: fabricFrame, CANON_BUILDINGS: CANON_BUILDINGS, STYLE_DEF: STYLE_DEF, circleHabitat: circleHabitat, BOARD_RECIPES: BOARD_RECIPES, RECIPES: RECIPES, FALLBACK: FALLBACK, ARCADE_GAMES: ARCADE_GAMES,
    hash: hash, rngOf: rngOf, rotPt: rotPt, rotPtA: rotPtA, aabbHalf: aabbHalf, motionFor: motionFor, interiorCycleFor: interiorCycleFor, windowGlowFor: windowGlowFor, floorFinishFor: floorFinishFor, pickNpcs: pickNpcs, rectsOverlap: rectsOverlap, inRect: inRect, metaFor: metaFor, resolveKind: resolveKind, interiorLightTint: interiorLightTint, THEME_LIGHT_PAIRS: THEME_LIGHT_PAIRS, themePairFor: themePairFor, ceilingFixtureFor: ceilingFixtureFor,
    makeLayout: makeLayout, indexBuildings: indexBuildings, registerBoard: registerBoard, faceFrame: faceFrame, toWorld: toWorld, toLocal: toLocal,
    worldColliders: worldColliders, reachability: reachability, useMarker: useMarker, USE_MARKERS: USE_MARKERS };
  build.pure = PURE;
  if (root) root.buildWorldInteriorsV3 = build;
  if (typeof module !== 'undefined' && module.exports) { module.exports = PURE; module.exports.build = build; }
})(typeof window !== 'undefined' ? window : null);
