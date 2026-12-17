/* world-highend-homes.js — high-end home + furniture sets per realm aesthetic (2026-11-30).
 * Round 2 (2026-11-30, Pinterest themed-home refs): one anchor per room, warm interior
 * light against cool exteriors, palette discipline (one dominant material + one accent),
 * built-ins (niches, book nooks, tool walls, window seats). Our own original assets.
 *
 *   WorldHighEndHomes.register(pure)        -> styles + FALLBACK kinds + recipes into world-interiors-v3 pure
 *   WorldHighEndHomes.installFurniture(lib) -> detailed procedural builders into SHADDAI_FURNITURE
 *   WorldHighEndHomes.buildExterior(THREE, aestheticId) -> merged-geometry exterior Group (few draw calls)
 *   WorldHighEndHomes.AESTHETICS            -> the seven sets
 *
 * Techniques: bevelled extrusions, lathe profiles, torus inlays, merged-by-material geometry
 * (one mesh per material per exterior), MeshStandardMaterial PBR reads, emissive seams.
 * Prices: none invented — catalog entries stay 'proposal' until Israel sets SKUs/prices.
 */
(function (root) {
  'use strict';

  var AESTHETICS = [
    { id: 'city', label: 'City Emerald', style: 'he-city', recipe: 'he-city-home', size: [12, 9, 4.6], ceil: 3.8,
      pal: { body: 0x14201c, soft: 0x1e3a30, accent: 0x00ff9c, glow: 0x00ff9c, trim: 0xe8c45c, dark: 0x0b1210 },
      styleDef: { wall: 0x16241e, floor: 0x1c2e26, ceil: 0x101a16, seam: 0x00ff9c, glassWalls: false },
      anchor: 'emerald panel wall + statement chandelier', dominant: 'emerald velvet', accentName: 'gold', warmLight: 0xffd9a0, coolExterior: 0x9fd8c8 },
    { id: 'desert', label: 'Desert Terminal', style: 'he-desert', recipe: 'he-desert-home', size: [13, 9, 4.2], ceil: 3.6,
      pal: { body: 0xc8a676, soft: 0xb08d60, accent: 0x2aa198, glow: 0xffb060, trim: 0x7a5530, dark: 0x5a4028 },
      styleDef: { wall: 0xc8a676, floor: 0x9c7b52, ceil: 0xb08d60, seam: 0xffb060, glassWalls: false },
      anchor: 'kiva hearth', dominant: 'sand plaster', accentName: 'teal', warmLight: 0xffc98a, coolExterior: 0xd8e8f0 },
    { id: 'snow', label: 'Snow Outpost', style: 'he-snow', recipe: 'he-snow-home', size: [12, 9, 4.4], ceil: 3.6,
      pal: { body: 0x8a6a45, soft: 0xeef2f4, accent: 0xffd9a0, glow: 0xffc477, trim: 0x5a4028, dark: 0x3a2c1e },
      styleDef: { wall: 0x9a7a52, floor: 0x6e5636, ceil: 0xd8ecf6, seam: 0xffc477, glassWalls: false },
      anchor: 'view window + window seat', dominant: 'warm pine', accentName: 'amber', warmLight: 0xffc477, coolExterior: 0xd8ecf6 },
    { id: 'void', label: 'Deep Void', style: 'he-void', recipe: 'he-void-home', size: [12, 9, 4.6], ceil: 3.8,
      pal: { body: 0x241838, soft: 0x33224e, accent: 0xb06cff, glow: 0xc770ff, trim: 0xe8c45c, dark: 0x120c1e },
      styleDef: { wall: 0x2a1e3e, floor: 0x1c1428, ceil: 0x241838, seam: 0xb06cff, glassWalls: false },
      anchor: 'star ceiling', dominant: 'midnight navy', accentName: 'gold', warmLight: 0xffd9a0, coolExterior: 0x8a7aff },
    { id: 'reef', label: 'Reef', style: 'he-reef', recipe: 'he-reef-home', size: [12, 9, 4.2], ceil: 3.6,
      pal: { body: 0x14424e, soft: 0x1a5a68, accent: 0xff7a5c, glow: 0x66f0ff, trim: 0xd8b46a, dark: 0x0a2a34 },
      styleDef: { wall: 0x14424e, floor: 0x0f3038, ceil: 0x1a4a56, seam: 0x66f0ff, glassWalls: false },
      anchor: 'aquarium wall', dominant: 'teal water light', accentName: 'coral', warmLight: 0xffd9a0, coolExterior: 0x66f0ff },
    { id: 'forest', label: 'Forest', style: 'he-forest', recipe: 'he-forest-home', size: [12, 9, 4.4], ceil: 3.8,
      pal: { body: 0x7a5530, soft: 0x2a4630, accent: 0x6a9a4a, glow: 0xffc477, trim: 0xb58a55, dark: 0x2c1e12 },
      styleDef: { wall: 0x2a3a26, floor: 0x3a2e20, ceil: 0x1e3a26, seam: 0xffc477, glassWalls: false },
      anchor: 'stone hearth + round book nook', dominant: 'honey wood', accentName: 'moss', warmLight: 0xffc477, coolExterior: 0xa8d8a8 },
    { id: 'volcano', label: 'Volcano Forge', style: 'he-volcano', recipe: 'he-volcano-home', size: [12, 9, 4.4], ceil: 3.8,
      pal: { body: 0x1c1822, soft: 0x2a2428, accent: 0xff7a24, glow: 0xff5a2a, trim: 0x8c5a3a, dark: 0x100c12 },
      styleDef: { wall: 0x241a16, floor: 0x1c1410, ceil: 0x2a1e18, seam: 0xff5a2a, glassWalls: false },
      anchor: 'forge hearth', dominant: 'charcoal stone', accentName: 'ember', warmLight: 0xff9a4a, coolExterior: 0x9aa8c8 }
  ];
  var FORMS = {
    sofa: { fp: [2.4, 1.0], h: 0.88, seat: [[-0.58, 0.05], [0.58, 0.05]], seatY: 0.46 },
    bed: { fp: [2.3, 1.5], h: 1.18, use: [0, 1.25] },
    table: { fp: [1.9, 1.0], h: 0.78, use: [0, 1.05] },
    shelf: { fp: [2.0, 0.5], h: 2.2 },
    lamp: { fp: [0.5, 0.5], h: 1.72 },
    stash: { fp: [1.1, 0.65], h: 0.96, use: [0, 0.88] }
  };
  var FORM_NAMES = Object.keys(FORMS);
  /* Architecture kinds (round 2): the room anchor + built-ins. Not purchasable furniture —
     detail lives in the architecture, so they stay out of the 42-entry placement catalog. */
  var ARCH_FORMS = {
    anchor: { fp: [3.4, 0.9], h: 2.9 },
    builtin: { fp: [3.0, 0.6], h: 2.4 }
  };
  function archKindOf(aesId, form) { return 'he-' + aesId + '-' + form; }
  var ARCH_KINDS = [];
  AESTHETICS.forEach(function (a) { Object.keys(ARCH_FORMS).forEach(function (f) { ARCH_KINDS.push(archKindOf(a.id, f)); }); });
  function kindOf(aesId, form) { return 'he-' + aesId + '-' + form; }
  var KINDS = [];
  AESTHETICS.forEach(function (a) { FORM_NAMES.forEach(function (f) { KINDS.push(kindOf(a.id, f)); }); });
  function aesOf(kind) { var m = /^he-([a-z]+)-/.exec(String(kind || '')); if (!m) return null; for (var i = 0; i < AESTHETICS.length; i++) if (AESTHETICS[i].id === m[1]) return AESTHETICS[i]; return null; }
  function formOf(kind) { var m = /^he-[a-z]+-([a-z]+)$/.exec(String(kind || '')); return m ? m[1] : null; }

  /* ── interiors registration ── */
  function register(pure) {
    if (!pure || pure.__highEndHomes) return false;
    pure.__highEndHomes = true;
    AESTHETICS.forEach(function (a) { pure.STYLE_DEF[a.style] = a.styleDef; });
    // E10 light-pair exposure (2026-11-30 detail r2): interiors-v3 consumes these pairs so
    // themed homes light warm inside against cool exterior glass — no new lights.
    if (pure.THEME_LIGHT_PAIRS) AESTHETICS.forEach(function (a) {
      pure.THEME_LIGHT_PAIRS[a.recipe] = { warmLight: a.warmLight, coolExterior: a.coolExterior };
      pure.THEME_LIGHT_PAIRS[a.style] = pure.THEME_LIGHT_PAIRS[a.recipe];
    });
    AESTHETICS.forEach(function (a) {
      FORM_NAMES.forEach(function (f) {
        var F = FORMS[f], e = { fp: F.fp.slice(), h: F.h, color: a.pal.body };
        if (F.seat) { e.seat = F.seat.map(function (p) { return p.slice(); }); e.seatY = F.seatY; }
        if (F.use) e.use = F.use.slice();
        pure.FALLBACK[kindOf(a.id, f)] = e;
      });
    });
    AESTHETICS.forEach(function (a) {
      Object.keys(ARCH_FORMS).forEach(function (f) {
        pure.FALLBACK[archKindOf(a.id, f)] = { fp: ARCH_FORMS[f].fp.slice(), h: ARCH_FORMS[f].h, color: a.pal.body };
      });
    });
    AESTHETICS.forEach(function (a) {
      pure.RECIPES[a.recipe] = {
        label: a.label + ' high-end home — sleep/respawn, stash, wardrobe, trade, craft', style: a.style, ceil: a.ceil, size: a.size.slice(),
        build: function (c) {
          var i = c.inner, cx = (i.x0 + i.x1) / 2, K = function (f) { return kindOf(a.id, f); };
          var first = function (kind, xs, z, q, o) { for (var n = 0; n < xs.length; n++) { var it = c.place(kind, xs[n], z, q, o); if (it) return it; } return null; };
          first(K('bed'), [i.x0 + 1.5, cx], i.z0 + c.depth(K('bed'), 0) + 0.02, 0, { use: 'respawn' });
          c.atBack(K('stash'), i.x1 - 0.8, { use: 'stash' });
          // round 2: one anchor per room on the back wall; seating orients to it
          c.atBack(archKindOf(a.id, 'anchor'), cx, {}) || c.place(archKindOf(a.id, 'anchor'), cx, i.z0 + 0.5, 0, {});
          c.atBack(K('shelf'), cx - 2.9, {}) || c.atBack(K('shelf'), cx + 2.9, {});
          c.atLeft(archKindOf(a.id, 'builtin'), i.z0 + 2.2, {}) || c.atLeft(archKindOf(a.id, 'builtin'), 0.4, {});
          c.atLeft('wardrobe', i.z0 + 2.8, { use: 'wardrobe' }) || c.atLeft('wardrobe', 0.6, { use: 'wardrobe' });
          c.atRight('mail-terminal', i.z0 + 2.4, { use: 'mail' }) || c.atRight('mail-terminal', 0, { use: 'mail' });
          first(K('sofa'), [0, -2.2, 2.2], 0.35, 2, {});   // faces the anchor, clear of the door lane
          first(K('table'), [0, -2.2, 2.2], -1.1, 0, {});
          c.place('workbench', -3.4, 0.8, 0, { use: 'craft', npc: 'crafter' }) || c.atLeft('workbench', 0.6, { use: 'craft', npc: 'crafter' }, 1.25);
          first('stall', [-2.4, 2.4, 0], i.z1 - 1.4, 2, { use: 'trade', npc: 'trader' });
          c.place(K('lamp'), i.x0 + 0.6, i.z1 - 0.6, 0, {}); c.place(K('lamp'), i.x1 - 0.6, i.z0 + 0.6, 0, {});
          c.place('rug', 0, 0.1, 0); c.place('planter', i.x0 + 0.5, i.z1 - 0.5, 0);
          // interior reference accents (2026-11-30 18:52 EST, our own assets): forge hall / tournament lounge / station cluster
          if (a.id === 'volcano') { c.place('anvil-station', 3.2, 1.6, 0, { use: 'craft' }) || c.atRight('anvil-station', 1.8, { use: 'craft' }); c.place('gallery-frame', 0, i.z0 + 0.3, 0, {}); }
          if (a.id === 'city') { c.place('broadcast-desk', -3.2, -1.8, 0, { use: 'comms' }) || c.atLeft('broadcast-desk', -1.8, { use: 'comms' }); c.place('gallery-frame', 0, i.z0 + 0.3, 0, {}); }
          if (a.id === 'reef' || a.id === 'forest') { c.place('grow-rack', 3.4, -1.6, 0, { use: 'craft' }) || c.atRight('grow-rack', -1.6, { use: 'craft' }); }
          if (a.id === 'desert' || a.id === 'snow') { c.place('hydro-station', 3.4, -1.8, 0, { use: 'cook' }) || c.atRight('hydro-station', -1.8, { use: 'cook' }); }
          c.light(0, 0); c.light(cx - 3, -1); c.light(cx + 3, -1); c.light(cx, i.z0 + 1.6);   // warm pool at the anchor
        }
      };
    });
    return true;
  }

  /* ── geometry helpers ── */
  function roundedRectShape(w, h, r) {
    var s = new (THREEref.Shape)(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  var THREEref = null;
  function rbox(w, h, d, r) {   // bevelled box: rounded-rect extrusion, centred, height along y
    var g = new THREEref.ExtrudeGeometry(roundedRectShape(w, d, Math.min(r || 0.06, w / 2.01, d / 2.01)), { depth: Math.max(0.01, h - 0.04), bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 6 });
    // homes-detail Loop 5 2026-12-01: after rotateX the extrusion runs y 0..h, so centre it on
    // the mesh position — the old +h/2 shift floated every rbox part one height above its
    // authored centre (anchor bodies detached from their fireboxes/medallions, shelf uprights
    // towered past their boards, stash bodies hovered over their bands).
    g.rotateX(-Math.PI / 2); g.computeBoundingBox();
    var c = new THREEref.Vector3(); g.boundingBox.getCenter(c); g.translate(0, -c.y, 0); return g;
  }
  function mesh(geo, mat, x, y, z, rx, ry, rz) {
    var m = new THREEref.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0);
    if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.castShadow = false; m.receiveShadow = true; return m;
  }
  var matCache = {};
  function matsFor(a) {
    if (matCache[a.id]) return matCache[a.id];
    var T = THREEref, p = a.pal;
    var M = {
      body: new T.MeshStandardMaterial({ color: p.body, roughness: 0.55, metalness: 0.25 }),
      soft: new T.MeshStandardMaterial({ color: p.soft, roughness: 0.85, metalness: 0.05 }),
      trim: new T.MeshStandardMaterial({ color: p.trim, roughness: 0.35, metalness: 0.7 }),
      dark: new T.MeshStandardMaterial({ color: p.dark, roughness: 0.6, metalness: 0.3 }),
      glow: new T.MeshStandardMaterial({ color: 0x0a0a0a, emissive: p.glow, emissiveIntensity: 1.6, roughness: 0.4 }),
      warm: new T.MeshStandardMaterial({ color: 0x1a0f06, emissive: a.warmLight, emissiveIntensity: 2.2, roughness: 0.5 }),   // warm interior light read
      accent: new T.MeshStandardMaterial({ color: p.accent, roughness: 0.6, metalness: 0.15 }),
      glass: new T.MeshStandardMaterial({ color: 0x22384a, emissive: p.glow, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.92 })   // Loop 5: glass glows the set's light colour (reef teal), not its accent (reef coral read as red water)
    };
    return (matCache[a.id] = M);
  }

  /* ── furniture builders (detailed, per aesthetic) ── */
  /* ── round 2: room anchors + built-ins (detailed architecture, our own assets) ── */
  function buildAnchor(THREE, a) {
    THREEref = THREE;
    var M = matsFor(a), g = new THREE.Group(), T = THREE;
    var cyl = function (rt, rb, h, seg) { return new T.CylinderGeometry(rt, rb, h, seg || 18); };
    var sph = function (r, seg) { return new T.SphereGeometry(r, seg || 18, 12); };
    if (a.id === 'desert') {   // kiva hearth: rounded corner fireplace, niches, vigas
      g.add(mesh(rbox(2.2, 2.5, 0.8, 0.3), M.body, 0, 1.25, -0.05));
      g.add(mesh(new T.CylinderGeometry(0.85, 0.95, 1.5, 20, 1, false, 0, Math.PI), M.body, 0, 0.75, 0.32, 0, Math.PI));
      g.add(mesh(new T.CircleGeometry(0.52, 20), M.dark, 0, 0.72, 0.36));
      g.add(mesh(sph(0.3, 14), M.warm, 0, 0.62, 0.3, 0, 0, 0));
      g.children[g.children.length - 1].scale.set(1, 0.7, 0.6);
      [-0.16, 0.16].forEach(function (x) { g.add(mesh(cyl(0.045, 0.045, 0.55, 8), M.dark, x, 0.5, 0.3, Math.PI / 2.3, 0, x * 2)); });
      g.add(mesh(rbox(2.3, 0.1, 0.85, 0.04), M.trim, 0, 1.62, 0));
      [-1.45, 1.45].forEach(function (x) {   // candle niches carved into the wall thickness
        g.add(mesh(rbox(0.44, 0.7, 0.3, 0.1), M.body, x, 1.3, 0.1));
        g.add(mesh(new T.CircleGeometry(0.13, 14), M.warm, x, 1.32, 0.27));
        g.add(mesh(cyl(0.03, 0.04, 0.16, 8), M.accent, x, 1.06, 0.24));
      });
      [-1.2, -0.6, 0, 0.6, 1.2].forEach(function (x) { g.add(mesh(cyl(0.055, 0.055, 0.5, 8), M.trim, x, 2.62, 0.1, Math.PI / 2)); });   // vigas
      g.add(mesh(rbox(2.4, 0.06, 0.9, 0.02), M.accent, 0, 0.04, 0.55));   // teal rug pop at the hearth
    } else if (a.id === 'snow') {   // view window + window seat: the view is the art
      // Loop 5: frame is a border, not a solid slab — the centred slab occluded its own glass
      g.add(mesh(rbox(3.2, 0.15, 0.18, 0.05), M.trim, 0, 2.925, -0.3));
      g.add(mesh(rbox(3.2, 0.15, 0.18, 0.05), M.trim, 0, 0.775, -0.3));
      [-1.525, 1.525].forEach(function (x) { g.add(mesh(rbox(0.15, 2.3, 0.18, 0.05), M.trim, x, 1.85, -0.3)); });
      g.add(mesh(new T.BoxGeometry(2.9, 2.0, 0.06), M.glass, 0, 1.85, -0.28));
      g.add(mesh(new T.BoxGeometry(0.07, 2.0, 0.08), M.trim, 0, 1.85, -0.26));
      g.add(mesh(new T.BoxGeometry(2.9, 0.07, 0.08), M.trim, 0, 1.85, -0.26));
      g.add(mesh(rbox(3.0, 0.42, 0.75, 0.06), M.body, 0, 0.24, 0.05));   // built-in window seat
      g.add(mesh(rbox(2.9, 0.14, 0.66, 0.06), M.soft, 0, 0.5, 0.05));
      [-0.95, 0, 0.95].forEach(function (x) { g.add(mesh(rbox(0.6, 0.34, 0.14, 0.06), M.accent, x, 0.72, -0.18, -0.18)); });
      [-1.55, 1.55].forEach(function (x) { g.add(mesh(cyl(0.04, 0.04, 1.1, 8), M.trim, x, 1.15, 0.1)); g.add(mesh(sph(0.09, 12), M.warm, x, 1.78, 0.1)); });
      g.add(mesh(rbox(1.6, 0.05, 0.5, 0.02), M.warm, 0, 0.05, 0.7));
    } else if (a.id === 'volcano') {   // forge hearth: central forge, chimney, ember bed
      g.add(mesh(rbox(2.4, 1.5, 0.9, 0.08), M.dark, 0, 0.75, -0.1));
      g.add(mesh(rbox(1.7, 0.5, 0.7, 0.06), M.body, 0, 1.55, -0.1));
      g.add(mesh(new T.CylinderGeometry(0.28, 0.55, 1.1, 12), M.dark, 0, 2.3, -0.15));
      g.add(mesh(new T.CircleGeometry(0.55, 18), M.warm, 0, 1.06, 0.37));
      [-0.3, 0, 0.3].forEach(function (x) { g.add(mesh(sph(0.13, 10), M.warm, x, 1.0, 0.3)); });
      g.add(mesh(rbox(2.5, 0.09, 0.95, 0.03), M.trim, 0, 1.86, -0.1));
      [-1.35, 1.35].forEach(function (x) { g.add(mesh(cyl(0.05, 0.05, 0.8, 8), M.trim, x, 2.2, 0.15)); g.add(mesh(new T.TorusGeometry(0.09, 0.018, 6, 14), M.trim, x, 1.82, 0.15)); });   // hanging chains
      g.add(mesh(cyl(0.22, 0.26, 0.5, 12), M.body, -1.5, 0.25, 0.3));   // quench barrel
      g.add(mesh(new T.CircleGeometry(0.19, 14), M.glass, -1.5, 0.51, 0.3, -Math.PI / 2));
      g.add(mesh(new T.BoxGeometry(2.2, 0.03, 0.03), M.warm, 0, 0.06, 0.5));
    } else if (a.id === 'reef') {   // aquarium wall: glass divider, coral, caustic floor read
      // Loop 5: tank carcass is a back panel + frame bars — the centred solid body occluded the glass and fish
      g.add(mesh(rbox(3.2, 2.2, 0.1, 0.04), M.body, 0, 1.35, -0.3));
      [-1.51, 1.51].forEach(function (x) { g.add(mesh(rbox(0.18, 2.2, 0.5, 0.05), M.body, x, 1.35, -0.05)); });
      g.add(mesh(rbox(3.2, 0.2, 0.5, 0.05), M.body, 0, 2.35, -0.05));
      g.add(mesh(rbox(3.2, 0.4, 0.5, 0.05), M.body, 0, 0.45, -0.05));
      g.add(mesh(new T.BoxGeometry(2.9, 1.7, 0.3), M.glass, 0, 1.5, -0.05));
      g.add(mesh(new T.BoxGeometry(2.9, 0.12, 0.34), M.glow, 0, 2.3, -0.05));
      [[-0.9, 0.9], [0.2, 1.3], [0.95, 0.8]].forEach(function (f) {   // fish silhouettes in the tank
        g.add(mesh(sph(0.11, 10), M.accent, f[0], f[1] + 0.6, 0.02));
        g.children[g.children.length - 1].scale.set(1.7, 0.8, 0.5);
        g.add(mesh(new T.ConeGeometry(0.07, 0.14, 8), M.accent, f[0] - 0.22, f[1] + 0.6, 0.02, 0, 0, Math.PI / 2));
      });
      [-1.1, 1.15].forEach(function (x) { g.add(mesh(new T.ConeGeometry(0.16, 0.5, 8), M.accent, x, 0.85, 0)); g.add(mesh(sph(0.1, 10), M.accent, x + 0.18, 0.72, 0)); });
      [-1.4, -0.7, 0, 0.7, 1.4].forEach(function (x) { g.add(mesh(new T.TorusGeometry(0.22, 0.02, 6, 18, Math.PI), M.glow, x, 0.06, 0.75, Math.PI / 2)); });   // caustic arcs
      g.add(mesh(rbox(3.0, 0.3, 0.6, 0.05), M.trim, 0, 0.15, 0.1));
    } else if (a.id === 'void') {   // star ceiling over a pod nook
      g.add(mesh(rbox(3.2, 0.14, 1.0, 0.04), M.dark, 0, 2.8, 0.1));
      for (var si = 0; si < 18; si++) { var sx = -1.45 + (si % 6) * 0.58, sz = -0.25 + Math.floor(si / 6) * 0.3; g.add(mesh(sph(0.028, 8), si % 4 ? M.glow : M.trim, sx, 2.72, sz)); }
      g.add(mesh(new T.TorusGeometry(0.5, 0.02, 6, 6), M.trim, 0, 2.7, 0.1, Math.PI / 2));   // sacred-geometry star inlay
      g.add(mesh(new T.TorusGeometry(0.3, 0.016, 6, 36), M.trim, 0, 2.7, 0.1, Math.PI / 2));
      g.add(mesh(new T.CylinderGeometry(1.05, 1.05, 0.9, 20, 1, true, 0, Math.PI), M.body, 0, 0.9, -0.15, 0, Math.PI / 2));   // pod shell
      g.add(mesh(rbox(1.9, 0.3, 0.85, 0.1), M.soft, 0, 0.32, 0.05));
      g.add(mesh(rbox(0.55, 0.13, 0.38, 0.06), M.soft, -0.45, 0.52, -0.15, -0.2));
      g.add(mesh(sph(0.09, 12), M.warm, 1.35, 0.75, 0.3));   // moon lamp
      g.add(mesh(cyl(0.02, 0.03, 0.6, 8), M.trim, 1.35, 0.35, 0.3));
      g.add(mesh(new T.TorusGeometry(0.28, 0.02, 6, 6), M.trim, 0, 1.62, 0.42));   // front-facing sacred-geometry medallion (homes-detail 2026-11-30)
      g.add(mesh(sph(0.045, 10), M.warm, 0, 1.62, 0.44));
      g.add(mesh(new T.BoxGeometry(2.4, 0.025, 0.025), M.trim, 0, 0.06, 0.55));
    } else if (a.id === 'forest') {   // stone hearth + circular book nook
      g.add(mesh(rbox(1.7, 2.2, 0.7, 0.08), M.dark, -0.7, 1.1, -0.1));
      g.add(mesh(new T.CircleGeometry(0.42, 18), M.dark, -0.7, 0.62, 0.27));
      g.add(mesh(sph(0.24, 12), M.warm, -0.7, 0.55, 0.22));
      g.children[g.children.length - 1].scale.set(1, 0.75, 0.6);
      g.add(mesh(rbox(1.85, 0.1, 0.78, 0.03), M.body, -0.7, 1.28, -0.05));   // mantel
      [-1.25, -0.7, -0.15].forEach(function (x) { g.add(mesh(cyl(0.028, 0.038, 0.2, 8), M.warm, x, 1.43, 0.05)); });
      g.add(mesh(new T.TorusGeometry(0.62, 0.09, 10, 24), M.body, 1.0, 1.35, 0.05));   // round book nook
      g.add(mesh(new T.CircleGeometry(0.55, 20), M.soft, 1.0, 1.35, -0.02));
      g.add(mesh(rbox(0.8, 0.12, 0.3, 0.05), M.accent, 1.0, 0.95, 0.1));
      [-0.2, 0, 0.2].forEach(function (dx) { g.add(mesh(new T.BoxGeometry(0.09, 0.3, 0.2), M.trim, 1.0 + dx, 1.16, 0.08)); });
      g.add(mesh(cyl(0.05, 0.07, 2.4, 8), M.body, -1.65, 1.2, 0.1, 0, 0, 0.06));   // curved timber
    } else {   // city: emerald panel wall, gold inlay, statement chandelier
      g.add(mesh(rbox(3.3, 2.6, 0.16, 0.04), M.soft, 0, 1.45, -0.35));
      [-1.1, 0, 1.1].forEach(function (x) { g.add(mesh(new T.BoxGeometry(0.035, 2.4, 0.03), M.trim, x, 1.45, -0.25)); });
      g.add(mesh(new T.BoxGeometry(3.1, 0.035, 0.03), M.trim, 0, 2.55, -0.25));
      g.add(mesh(new T.TorusGeometry(0.42, 0.03, 8, 28), M.trim, 0, 2.35, 0.35, Math.PI / 2));
      g.add(mesh(new T.TorusGeometry(0.26, 0.025, 8, 24), M.trim, 0, 2.5, 0.35, Math.PI / 2));
      for (var ci = 0; ci < 8; ci++) { var ct = ci / 8 * Math.PI * 2; g.add(mesh(sph(0.045, 10), M.warm, Math.sin(ct) * 0.42, 2.42, 0.35 + Math.cos(ct) * 0.42)); g.add(mesh(sph(0.032, 8), M.warm, Math.sin(ct) * 0.42, 2.24, 0.35 + Math.cos(ct) * 0.42)); }
      g.add(mesh(cyl(0.02, 0.02, 0.5, 8), M.trim, 0, 2.75, 0.35));
      // homes-detail 2026-11-30: front-facing gold medallion + panel border so the anchor reads from the sofa
      g.add(mesh(new T.TorusGeometry(0.34, 0.025, 8, 28), M.trim, 0, 1.85, -0.22));
      g.add(mesh(sph(0.07, 12), M.warm, 0, 1.85, -0.2));
      g.add(mesh(new T.BoxGeometry(2.2, 0.035, 0.03), M.trim, 0, 2.32, -0.24)); g.add(mesh(new T.BoxGeometry(2.2, 0.035, 0.03), M.trim, 0, 1.38, -0.24));
      g.add(mesh(new T.BoxGeometry(0.035, 0.98, 0.03), M.trim, -1.1, 1.85, -0.24)); g.add(mesh(new T.BoxGeometry(0.035, 0.98, 0.03), M.trim, 1.1, 1.85, -0.24));
      g.add(mesh(rbox(1.8, 0.34, 0.6, 0.05), M.body, 0, 0.2, 0.05));   // marble-top console
      g.add(mesh(rbox(1.9, 0.06, 0.66, 0.02), M.soft, 0, 0.4, 0.05));
      g.add(mesh(new T.BoxGeometry(2.6, 0.025, 0.025), M.glow, 0, 0.06, 0.5));
    }
    return g;
  }

  function buildBuiltin(THREE, a) {
    THREEref = THREE;
    var M = matsFor(a), g = new THREE.Group(), T = THREE;
    var cyl = function (rt, rb, h, seg) { return new T.CylinderGeometry(rt, rb, h, seg || 16); };
    var sph = function (r, seg) { return new T.SphereGeometry(r, seg || 14, 10); };
    g.add(mesh(rbox(3.0, 2.4, 0.14, 0.04), M.body, 0, 1.2, -0.22));   // built-in wall carcass
    if (a.id === 'volcano') {   // tool wall: hammers + tongs in rows, bench, chains
      g.add(mesh(rbox(2.7, 0.08, 0.5, 0.03), M.trim, 0, 0.85, 0.05));
      [-1.0, -0.5, 0, 0.5, 1.0].forEach(function (x, ti) {
        g.add(mesh(cyl(0.025, 0.025, 0.5, 8), M.body, x, 1.55, 0.02));
        g.add(mesh(rbox(0.16, 0.09, 0.09, 0.02), M.trim, x, 1.84, 0.02));
        g.add(mesh(new T.TorusGeometry(0.06, 0.015, 6, 12), M.trim, x, 1.28, 0.02));
      });
      g.add(mesh(rbox(0.5, 0.3, 0.3, 0.04), M.dark, -0.9, 1.05, 0.05));
      g.add(mesh(sph(0.07, 10), M.warm, 0.9, 1.0, 0.1));
    } else if (a.id === 'forest' || a.id === 'city') {   // book nook wall: shelves + reading bench
      [0.7, 1.25, 1.8].forEach(function (y, si) {
        g.add(mesh(rbox(2.7, 0.06, 0.4, 0.02), M.body, 0, y, 0));
        for (var bi = 0; bi < 8; bi++) { var bh = 0.28 + ((bi * 3 + si) % 3) * 0.05; g.add(mesh(new T.BoxGeometry(0.1, bh, 0.28), [M.trim, M.soft, M.accent, M.dark][(bi + si) % 4], -1.15 + bi * 0.3, y + 0.03 + bh / 2, 0)); }
      });
      g.add(mesh(rbox(1.6, 0.3, 0.5, 0.06), M.soft, 0, 0.18, 0.15));   // reading bench
      g.add(mesh(sph(0.07, 10), M.warm, 1.25, 2.05, 0.1));
    } else if (a.id === 'desert') {   // niches + built-in bench
      [-1.0, 0, 1.0].forEach(function (x) {
        g.add(mesh(rbox(0.6, 0.9, 0.24, 0.12), M.soft, x, 1.5, -0.05));
        g.add(mesh(cyl(0.07, 0.1, 0.22, 10), M.accent, x, 1.2, 0.05));
      });
      g.add(mesh(rbox(2.8, 0.34, 0.55, 0.08), M.body, 0, 0.2, 0.1));   // wall bench
      g.add(mesh(rbox(2.7, 0.1, 0.5, 0.04), M.accent, 0, 0.42, 0.1));
      g.add(mesh(new T.BoxGeometry(2.6, 0.03, 0.03), M.warm, 0, 2.2, 0.05));
    } else if (a.id === 'snow') {   // loft shelf + plaid bench
      g.add(mesh(rbox(2.7, 0.07, 0.45, 0.02), M.body, 0, 1.9, 0));
      [-0.9, -0.3, 0.3, 0.9].forEach(function (x) { g.add(mesh(cyl(0.05, 0.07, 0.2, 10), M.trim, x, 2.03, 0)); });
      g.add(mesh(rbox(2.6, 0.32, 0.55, 0.06), M.body, 0, 0.2, 0.1));
      [-0.8, 0, 0.8].forEach(function (x) { g.add(mesh(rbox(0.55, 0.12, 0.45, 0.05), M.accent, x, 0.42, 0.1)); });
      g.add(mesh(new T.BoxGeometry(2.5, 0.03, 0.03), M.warm, 0, 1.55, 0.08));
    } else if (a.id === 'reef') {   // porthole niches + shell shelf
      [-0.95, 0, 0.95].forEach(function (x) {
        g.add(mesh(new T.TorusGeometry(0.3, 0.05, 8, 20), M.trim, x, 1.6, 0));
        g.add(mesh(new T.CircleGeometry(0.27, 18), M.glass, x, 1.6, -0.02));
        g.add(mesh(sph(0.06, 8), M.glow, x - 0.08, 1.62, 0.03));
      });
      g.add(mesh(rbox(2.6, 0.07, 0.4, 0.02), M.body, 0, 0.85, 0));
      [-1.0, -0.4, 0.3, 0.95].forEach(function (x) { g.add(mesh(new T.ConeGeometry(0.09, 0.18, 8), M.accent, x, 0.97, 0)); });
      g.add(mesh(rbox(1.8, 0.28, 0.5, 0.06), M.soft, 0, 0.16, 0.1));
    } else {   // void: constellation wall + telescope corner
      for (var vi = 0; vi < 12; vi++) { g.add(mesh(sph(0.025, 8), vi % 3 ? M.glow : M.trim, -1.3 + (vi % 6) * 0.52, 1.5 + Math.floor(vi / 6) * 0.5 + (vi % 2) * 0.12, -0.1)); }
      g.add(mesh(new T.TorusGeometry(0.34, 0.018, 6, 6), M.trim, -0.8, 1.8, -0.08));
      g.add(mesh(cyl(0.05, 0.07, 0.7, 10), M.trim, 0.85, 0.75, 0.1, 0.5, 0, -0.3));   // telescope
      [-0.15, 0.15].forEach(function (dx) { g.add(mesh(cyl(0.02, 0.02, 0.6, 8), M.trim, 0.85 + dx, 0.3, 0.1, 0, 0, dx * 1.2)); });
      g.add(mesh(rbox(1.4, 0.26, 0.5, 0.08), M.soft, -0.6, 0.15, 0.12));
      g.add(mesh(sph(0.07, 10), M.warm, 1.3, 0.5, 0.1));
    }
    return g;
  }

  function buildFurniture(THREE, kind) {
    THREEref = THREE;
    var a = aesOf(kind), form = formOf(kind);
    if (a && form === 'anchor') return buildAnchor(THREE, a);
    if (a && form === 'builtin') return buildBuiltin(THREE, a);
    if (!a || !FORMS[form]) return null;
    var M = matsFor(a), g = new THREE.Group(), T = THREE;
    var cyl = function (rt, rb, h, seg) { return new T.CylinderGeometry(rt, rb, h, seg || 18); };
    if (form === 'sofa') {
      g.add(mesh(rbox(2.4, 0.34, 1.0, 0.09), M.body, 0, 0.22, 0));
      g.add(mesh(rbox(2.3, 0.5, 0.22, 0.08), M.body, 0, 0.62, -0.39));
      [-0.57, 0.57].forEach(function (x) { g.add(mesh(rbox(1.06, 0.16, 0.72, 0.07), M.soft, x, 0.47, 0.05)); g.add(mesh(rbox(1.0, 0.42, 0.14, 0.06), M.soft, x, 0.72, -0.3, -0.16)); });
      [-1.12, 1.12].forEach(function (x) { g.add(mesh(rbox(0.2, 0.3, 0.95, 0.07), M.body, x, 0.55, 0)); });
      [-1.05, 1.05].forEach(function (x) { [-0.38, 0.38].forEach(function (z) { g.add(mesh(cyl(0.035, 0.05, 0.14, 10), M.trim, x, 0.07, z)); }); });
      g.add(mesh(new T.BoxGeometry(2.3, 0.03, 0.03), M.glow, 0, 0.36, 0.51));
      if (a.id === 'void') g.add(mesh(new T.TorusGeometry(1.05, 0.03, 8, 40), M.glow, 0, 0.06, 0, Math.PI / 2));
    } else if (form === 'bed') {
      g.add(mesh(rbox(2.3, 0.3, 1.5, 0.07), M.body, 0, 0.2, 0));
      var hs = new T.Shape(); hs.moveTo(-0.75, 0); hs.lineTo(-0.75, 0.7); hs.absarc(0, 0.7, 0.75, Math.PI, 0, true); hs.lineTo(0.75, 0); hs.lineTo(-0.75, 0);
      g.add(mesh(new T.ExtrudeGeometry(hs, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 14 }), M.body, 0, 0.3, -0.78));
      g.add(mesh(rbox(2.14, 0.22, 1.34, 0.08), M.soft, 0, 0.46, 0.02));
      [-0.5, 0.5].forEach(function (x) { g.add(mesh(rbox(0.62, 0.13, 0.4, 0.06), M.soft, x, 0.6, -0.42, -0.22)); });
      g.add(mesh(new T.BoxGeometry(2.16, 0.025, 0.025), M.glow, 0, 0.38, 0.76));
      [-1.05, 1.05].forEach(function (x) { [-0.65, 0.65].forEach(function (z) { g.add(mesh(cyl(0.04, 0.055, 0.16, 10), M.trim, x, 0.08, z)); }); });
    } else if (form === 'table') {
      g.add(mesh(rbox(1.9, 0.09, 1.0, 0.05), M.body, 0, 0.72, 0));
      g.add(mesh(new T.TorusGeometry(0.34, 0.018, 8, 36), M.trim, 0, 0.775, 0, Math.PI / 2));
      g.add(mesh(cyl(0.16, 0.22, 0.06, 20), M.glow, 0, 0.78, 0));
      [-0.82, 0.82].forEach(function (x) { [-0.38, 0.38].forEach(function (z) { g.add(mesh(cyl(0.035, 0.055, 0.68, 10), M.trim, x, 0.34, z)); }); });
      g.add(mesh(new T.BoxGeometry(1.7, 0.05, 0.8), M.dark, 0, 0.18, 0));
    } else if (form === 'shelf') {
      var floating = (a.id === 'city' || a.id === 'forest' || a.id === 'void');   // floating-library shelves (ref d775ab5d): no uprights, glow underlight
      if (!floating) [-0.95, 0.95].forEach(function (x) { g.add(mesh(rbox(0.09, 2.2, 0.5, 0.03), M.body, x, 1.1, 0)); });
      g.add(mesh(rbox(2.0, 0.09, 0.5, 0.03), M.body, 0, 2.16, 0));
      g.add(mesh(rbox(2.0, 0.09, 0.5, 0.03), M.body, 0, 0.06, 0));
      var bookCols = [M.trim, M.soft, M.glow, M.dark];
      [0.62, 1.14, 1.66].forEach(function (y, si) {
        g.add(mesh(rbox(1.84, 0.06, 0.44, 0.02), M.body, 0, y, 0));
        if (floating) g.add(mesh(new T.BoxGeometry(1.7, 0.02, 0.03), M.glow, 0, y - 0.045, 0.2));
        for (var i = 0; i < 7; i++) { var bw = 0.09 + ((i * 7 + si * 3) % 4) * 0.02, bh = 0.3 + ((i * 5 + si) % 3) * 0.05; g.add(mesh(new T.BoxGeometry(bw, bh, 0.3), bookCols[(i + si) % 4], -0.78 + i * 0.24, y + 0.03 + bh / 2, 0.02)); }
      });
      g.add(mesh(new T.BoxGeometry(1.84, 0.025, 0.025), M.glow, 0, 2.08, 0.26));
    } else if (form === 'lamp') {
      var pts = []; [[0.2, 0], [0.2, 0.05], [0.05, 0.1], [0.04, 1.15], [0.09, 1.28], [0.05, 1.34]].forEach(function (p) { pts.push(new T.Vector2(p[0], p[1])); });
      g.add(mesh(new T.LatheGeometry(pts, 20), M.trim, 0, 0, 0));
      g.add(mesh(new T.CylinderGeometry(0.17, 0.26, 0.34, 20, 1, true), M.soft, 0, 1.5, 0));
      g.add(mesh(new T.SphereGeometry(0.09, 16, 12), M.glow, 0, 1.44, 0));
      g.add(mesh(new T.TorusGeometry(0.24, 0.015, 8, 28), M.trim, 0, 1.34, 0, Math.PI / 2));
      g.add(mesh(new T.TorusGeometry(0.18, 0.012, 8, 24), M.trim, 0, 1.66, 0, Math.PI / 2));
      g.add(mesh(new T.TorusGeometry(0.21, 0.014, 8, 24), M.glow, 0, 0.03, 0, Math.PI / 2));
    } else if (form === 'stash') {
      g.add(mesh(rbox(1.1, 0.55, 0.65, 0.06), M.body, 0, 0.32, 0));
      g.add(mesh(new T.CylinderGeometry(0.34, 0.34, 1.06, 18, 1, false, 0, Math.PI), M.body, 0, 0.6, 0, 0, 0, Math.PI / 2));
      [-0.38, 0, 0.38].forEach(function (x) { g.add(mesh(new T.BoxGeometry(0.07, 0.62, 0.68), M.trim, x, 0.34, 0)); });
      g.add(mesh(rbox(0.2, 0.24, 0.06, 0.03), M.trim, 0, 0.52, 0.34));
      g.add(mesh(new T.SphereGeometry(0.045, 12, 10), M.glow, 0, 0.52, 0.38));
      [-0.45, 0.45].forEach(function (x) { [-0.24, 0.24].forEach(function (z) { g.add(mesh(new T.BoxGeometry(0.1, 0.1, 0.1), M.dark, x, 0.05, z)); }); });
    }
    return g;
  }

  function installFurniture(lib) {
    if (!lib || lib.__highEnd) return false;
    lib.__highEnd = true;
    var oBuild = lib.build, oMeta = lib.meta, oLoad = lib.load;
    function addKinds() { KINDS.concat(ARCH_KINDS).forEach(function (k) { if (lib.kinds.indexOf(k) < 0) lib.kinds.push(k); }); }
    lib.build = function (kind, opts) { if (aesOf(kind)) return buildFurniture(THREEref || root.THREE, kind); return oBuild ? oBuild.call(lib, kind, opts) : null; };
    lib.meta = function (kind) { var a = aesOf(kind), f = formOf(kind); if (a && FORMS[f]) return { footprint_m: FORMS[f].fp.slice(), height_m: FORMS[f].h }; if (a && ARCH_FORMS[f]) return { footprint_m: ARCH_FORMS[f].fp.slice(), height_m: ARCH_FORMS[f].h }; return oMeta ? oMeta.call(lib, kind) : null; };
    if (typeof oLoad === 'function') lib.load = function (THREE, GLTFLoader) { THREEref = THREE; return oLoad.call(lib, THREE, GLTFLoader).then(function (n) { addKinds(); return n; }); };
    addKinds();
    return true;
  }

  /* ── exteriors: merged per material ── */
  function mergeParts(THREE, parts, mats) {
    var by = {};
    parts.forEach(function (p) { (by[p.mat] = by[p.mat] || []).push(p); });
    var g = new THREE.Group(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
    Object.keys(by).forEach(function (k) {
      var pos = [], nor = [];
      by[k].forEach(function (p) {
        var geo = p.geo.index ? p.geo.toNonIndexed() : p.geo, pa = geo.attributes.position, na = geo.attributes.normal;
        nm.getNormalMatrix(p.m);
        for (var i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(p.m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); }
      });
      var bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      var m = new THREE.Mesh(bg, mats[k]); m.name = 'he-ext-' + k; m.receiveShadow = true; g.add(m);
    });
    return g;
  }
  function buildExterior(THREE, aesId) {
    THREEref = THREE;
    var a = null; AESTHETICS.forEach(function (x) { if (x.id === aesId) a = x; });
    if (!a) return null;
    var M = matsFor(a), T = THREE, parts = [];
    var _m = new T.Matrix4(), _q = new T.Quaternion(), _e = new T.Euler(), _p = new T.Vector3(), _s = new T.Vector3();
    function part(mat, geo, x, y, z, rx, ry, rz, sx, sy, sz) { _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e); _p.set(x || 0, y || 0, z || 0); _s.set(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz); parts.push({ mat: mat, geo: geo, m: new T.Matrix4().compose(_p, _q, _s) }); }
    var box = function (w, h, d) { return new T.BoxGeometry(w, h, d); };
    var cyl = function (rt, rb, h, seg) { return new T.CylinderGeometry(rt, rb, h, seg || 20); };
    var sph = function (r, seg) { return new T.SphereGeometry(r, seg || 22, 14); };
    // shared: foundation plinth + framed door/window assemblies seated on each shell (homes-detail 2026-11-30)
    part('dark', cyl(5.6, 6.0, 0.5, 28), 0, 0.25, 0);
    if (a.id !== 'reef') part('trim', new T.TorusGeometry(5.68, 0.06, 6, 40), 0, 0.5, 0, Math.PI / 2);
    function doorAt(x, z, ry, leafMat, trimMat, pullMat, depth) {
      depth = depth || 0.3;   // deep jambs bridge tapered shells so the leaf never floats
      var f = [Math.sin(ry), Math.cos(ry)], r = [Math.cos(ry), -Math.sin(ry)];
      function at(mat, geo, dx, y, dz) { part(mat, geo, x + r[0] * dx + f[0] * dz, y, z + r[1] * dx + f[1] * dz, 0, ry, 0); }
      at(leafMat, box(1.18, 2.2, 0.16), 0, 1.6, depth / 2 - 0.08);
      at(trimMat, box(0.16, 2.34, depth), -0.68, 1.64, 0); at(trimMat, box(0.16, 2.34, depth), 0.68, 1.64, 0);
      at(trimMat, box(1.56, 0.18, depth), 0, 2.78, 0); at(pullMat, box(0.08, 0.42, 0.08), 0.42, 1.55, depth / 2 + 0.02);
      at(trimMat, box(1.7, 0.1, 0.5), 0, 0.55, 0.16); at('dark', box(2.0, 0.16, 0.7), 0, 0.42, 0.55);
      // homes-detail Loop 2 (2026-12-01): accent-glow door lanterns so the door reads at night (existing glow family, no new draw call)
      [-1, 1].forEach(function (s) { at('glow', box(0.13, 0.2, 0.1), s * 0.98, 2.05, depth / 2 + 0.02); at(trimMat, box(0.18, 0.05, 0.14), s * 0.98, 2.18, depth / 2 + 0.02); });
    }
    function windowAt(x, y, z, ry, w, h, frameMat, depth) {
      depth = depth || 0.14;
      var f = [Math.sin(ry), Math.cos(ry)], r = [Math.cos(ry), -Math.sin(ry)];
      function at(mat, geo, dx, dy, dz) { part(mat, geo, x + r[0] * dx + f[0] * dz, y + dy, z + r[1] * dx + f[1] * dz, 0, ry, 0); }
      at('glass', box(w, h, 0.08), 0, 0, depth / 2 - 0.03);
      at(frameMat, box(0.09, h + 0.12, depth), -(w / 2 + 0.045), 0, 0); at(frameMat, box(0.09, h + 0.12, depth), w / 2 + 0.045, 0, 0);
      at(frameMat, box(w + 0.18, 0.09, depth), 0, h / 2 + 0.045, 0); at(frameMat, box(w + 0.18, 0.09, depth), 0, -(h / 2 + 0.045), 0);
      at(frameMat, box(0.05, h, 0.1), 0, 0, depth / 2 + 0.01); at(frameMat, box(w, 0.05, 0.1), 0, 0, depth / 2 + 0.01);
      at(frameMat, box(w + 0.3, 0.09, depth + 0.1), 0, -(h / 2 + 0.13), 0.02);
    }
    if (a.id === 'reef') {   // Reef-home exteriors stay untouched (standing ruling): legacy shared door/windows verbatim
      part('trim', box(1.2, 2.2, 0.24), 0, 1.35, 3.62);
      part('glow', box(0.14, 0.14, 0.08), 0.42, 1.35, 3.78);
      [-2.2, 2.2].forEach(function (x) { part('glass', box(1.1, 1.3, 0.12), x, 1.9, 3.66); part('trim', box(1.24, 0.1, 0.16), x, 2.6, 3.66); });
    } else if (a.id === 'city') {
      doorAt(0, 3.9, 0, 'soft', 'trim', 'glow', 0.7);   // Loop 2: leaf in soft emerald so it reads against the dark shell at player distance
      [-0.68, 0.68].forEach(function (ang) { windowAt(Math.sin(ang) * 3.78, 2.0, Math.cos(ang) * 3.78, ang, 1.0, 1.5, 'trim', 0.45); });
    } else if (a.id === 'desert') {
      doorAt(0, 3.68, 0, 'dark', 'trim', 'accent', 0.34);
      [-2.25, 2.25].forEach(function (x) { part('dark', box(1.35, 1.55, 0.08), x, 1.95, 3.62); windowAt(x, 1.95, 3.68, 0, 1.15, 1.35, 'trim', 0.3); });
    } else if (a.id === 'snow') {
      doorAt(0, 3.58, 0, 'body', 'trim', 'glow');
      [-2.2, 2.2].forEach(function (x) { windowAt(x, 2.0, 3.56, 0, 1.25, 1.5, 'trim'); part('soft', box(1.5, 0.12, 0.3), x, 1.16, 3.66); });
    } else if (a.id === 'void') {
      doorAt(0, 3.34, 0, 'dark', 'trim', 'glow', 0.9);
      [-1.178, -0.393, 0.393, 1.178].forEach(function (ang) { windowAt(Math.sin(ang) * 2.82, 2.25, Math.cos(ang) * 2.82, ang, Math.abs(ang) < 0.5 ? 0.45 : 0.75, 1.6, 'trim', 0.65); });
    } else if (a.id === 'volcano') {
      doorAt(0, 3.98, 0, 'dark', 'trim', 'glow', 0.85);
      [-1.178, -0.393, 0.393, 1.178].forEach(function (ang) { windowAt(Math.sin(ang) * 3.42, 2.1, Math.cos(ang) * 3.42, ang, 0.7, 1.2, 'trim', 0.6); });
    }   // forest: round door + round windows are seated on the trunk in its branch below
    if (a.id === 'city') {
      part('body', cyl(3.4, 4.0, 3.4, 24), 0, 2.1, 0);
      part('body', cyl(2.5, 3.3, 2.4, 24), 0, 4.9, 0);
      part('trim', new T.TorusGeometry(2.6, 0.09, 8, 36), 0, 6.15, 0, Math.PI / 2);
      part('glow', new T.TorusGeometry(3.55, 0.05, 8, 40), 0, 3.85, 0, Math.PI / 2);
      part('dark', cyl(0.12, 0.3, 1.8, 10), 0, 7.0, 0); part('glow', sph(0.22, 14), 0, 8.0, 0);
      part('soft', new T.TorusGeometry(4.9, 0.32, 8, 44), 0, 0.55, 0, Math.PI / 2);   // ring-garden terrace (ref 5b79e9e5)
      part('trim', new T.TorusGeometry(3.9, 0.07, 8, 44), 0, 6.9, 0, Math.PI / 2);   // golden ring-city centre accent (ref 8dbebeeac)
      part('trim', new T.CylinderGeometry(0.01, 0.8, 1.0, 4), 0, 7.6, 0, 0, Math.PI / 4);
      for (var gi = 0; gi < 8; gi++) { var gt = (gi + 0.5) / 8 * Math.PI * 2; part('soft', sph(0.3, 10), Math.sin(gt) * 4.9, 0.95, Math.cos(gt) * 4.9); part('glow', sph(0.09, 8), Math.sin(gt) * 4.9, 1.3, Math.cos(gt) * 4.9); }   // Loop 2: half-step offset — no garden orb sits on the door axis
      for (var i = 1; i < 6; i++) { var th = i / 6 * Math.PI * 2, px = Math.sin(th) * 3.62, pz = Math.cos(th) * 3.62, rx = Math.cos(th), rz = -Math.sin(th); part('glass', box(0.7, 2.6, 0.1), px, 2.2, pz, 0, th); part('trim', box(0.06, 2.6, 0.12), px - rx * 0.38, 2.2, pz - rz * 0.38, 0, th); part('trim', box(0.06, 2.6, 0.12), px + rx * 0.38, 2.2, pz + rz * 0.38, 0, th); part('trim', box(0.82, 0.08, 0.12), px, 3.52, pz, 0, th); }
    } else if (a.id === 'desert') {
      part('body', box(7.6, 2.9, 7.2), 0, 1.9, 0);
      part('body', sph(3.4, 24), 0, 3.3, 0, 0, 0, 0, 1, 0.62, 1);
      part('trim', cyl(0.5, 0.7, 1.1, 12), 0, 5.6, 0);
      [-3.4, 3.4].forEach(function (x) { part('body', box(0.5, 3.4, 0.5), x, 2.1, 4.4); });
      part('soft', box(7.4, 0.12, 1.8), 0, 3.9, 4.4, 0.18);
      part('glow', box(6.8, 0.08, 0.08), 0, 3.2, 3.66);
      part('soft', sph(1.7, 18), 5.6, 0.5, 2.4, 0, 0, 0, 1, 0.72, 1);   // Mars-dome annex option (ref 50c8dd69)
      part('glass', sph(1.2, 16), 5.6, 1.1, 3.4, 0, 0, 0, 1, 0.8, 0.5);
      part('body', sph(2.6, 16), -5.8, 0.1, 3.6, 0, 0, 0, 1, 0.3, 1); part('body', sph(2.0, 14), 4.8, 0.05, -3.8, 0, 0, 0, 1, 0.28, 1);   // dune mounds (refs 17ce9c81/12ecc550)
      [[5.2, 0.09, 5.3], [4.2, 0.27, 4.85], [3.2, 0.45, 4.4]].forEach(function (ts) { part('body', box(ts[0], 0.18, 0.9), 0, ts[1], ts[2]); });   // terraced steps now lead to the door threshold, not across it
    } else if (a.id === 'snow') {
      part('body', box(7.4, 3.0, 7.0), 0, 2.0, 0);
      var roof = new T.CylinderGeometry(0.01, 4.6, 2.6, 4); part('soft', roof, 0, 4.8, 0, 0, Math.PI / 4, 0, 1.18, 1, 1.12);
      part('trim', box(0.7, 1.8, 0.7), 2.4, 5.2, -1.4); part('soft', box(0.9, 0.3, 0.9), 2.4, 6.2, -1.4);
      [-3.2, -1.6, 1.6, 3.2].forEach(function (x) { part('trim', box(0.24, 3.0, 0.24), x, 2.0, 3.56); });
      part('soft', box(8.2, 0.35, 1.6), 0, 3.55, 3.9);
      part('glow', new T.TorusGeometry(4.6, 0.06, 8, 40, Math.PI * 0.9), 0, 7.6, -1.5, 0.3, 0, 0.4);   // aurora ribbons (ref b55f2c79)
      part('glass', new T.TorusGeometry(5.4, 0.05, 8, 40, Math.PI * 0.8), 0, 8.3, -2.0, 0.25, 0, 0.55);
    } else if (a.id === 'void') {
      part('body', cyl(1.8, 3.6, 5.2, 8), 0, 3.1, 0);
      part('dark', cyl(0.4, 1.9, 2.6, 8), 0, 6.9, 0);
      part('glow', sph(0.55, 18), 0, 8.6, 0);
      part('glow', new T.TorusGeometry(2.9, 0.07, 8, 44), 0, 5.4, 0, Math.PI / 2.4, 0, 0.3);
      for (var j = 0; j < 4; j++) { var t2 = j / 4 * Math.PI * 2 + 0.4; part('glow', sph(0.16, 10), Math.sin(t2) * 3.1, 4.4 + (j % 2) * 0.7, Math.cos(t2) * 3.1); }
      [-2.6, 2.6].forEach(function (x) { part('dark', cyl(0.06, 0.5, 2.8, 6), x, 1.6, 2.6); });
      part('dark', new T.TorusGeometry(1.5, 0.28, 8, 26), 5.4, 1.9, 3.4);   // stone ring portal gate (ref 543793fd)
      part('trim', new T.TorusGeometry(1.5, 0.07, 8, 26), 5.4, 1.9, 3.62);
      part('glow', new T.TorusGeometry(1.05, 0.03, 6, 6), 5.4, 1.9, 3.64);   // sacred-geometry glyph ring, hexagram read (ref 5038f985 — sacred only)
      part('glow', new T.TorusGeometry(0.55, 0.025, 6, 36), 5.4, 1.9, 3.64);
      part('glow', sph(0.14, 10), 5.4, 3.55, 3.4);
    } else if (a.id === 'reef') {
      var pts = []; [[3.9, 0], [3.8, 0.8], [3.2, 2.0], [2.2, 3.2], [1.0, 4.1], [0.15, 4.5]].forEach(function (p) { pts.push(new T.Vector2(p[0], p[1])); });
      part('body', new T.LatheGeometry(pts, 26), 0, 0.45, 0);
      part('glass', sph(1.5, 20), 0, 1.7, 3.1, 0, 0, 0, 1, 0.9, 0.5);
      part('trim', new T.TorusGeometry(3.85, 0.08, 8, 40), 0, 1.1, 0, Math.PI / 2);
      [-3.6, 3.6].forEach(function (x) { part('glow', cyl(0.08, 0.3, 1.3, 8), x, 1.0, 2.2); part('soft', sph(0.34, 12), x, 1.75, 2.2); });
      [[-4.6, 3.4, 0.5], [4.4, 3.8, 0.38], [-4.2, -2.6, 0.3]].forEach(function (mu) { part('soft', cyl(0.07, 0.12, mu[2] * 1.6, 8), mu[0], mu[2] * 0.8, mu[1]); part('glow', sph(mu[2], 12), mu[0], mu[2] * 1.7, mu[1], 0, 0, 0, 1, 0.55, 1); });   // mushroom-cavern accents (ref 670ba13e)
      part('trim', sph(0.3, 14), 0, 5.05, 0);
    } else if (a.id === 'forest') {
      part('body', cyl(1.5, 2.3, 5.4, 14), 0, 3.1, 0);
      part('trim', cyl(2.6, 2.9, 0.4, 18), 0, 3.4, 0);
      [[3.6, 5.2], [2.7, 6.6], [1.8, 7.8]].forEach(function (t) { part('soft', cyl(0.2, t[0], 0.9, 18), 0, t[1], 0); });
      part('glow', sph(0.26, 14), 0, 8.6, 0);
      [-1.9, 1.9].forEach(function (x) { part('trim', box(0.5, 2.6, 0.5), x, 1.5, 1.2, 0, 0, x > 0 ? -0.35 : 0.35); });
      part('glass', cyl(2.02, 2.12, 1.0, 18), 0, 2.6, 0);   // window band seated outside the trunk surface
      [-1.5, -0.7, 0, 0.7, 1.5].forEach(function (ang) { part('trim', new T.TorusGeometry(0.34, 0.06, 8, 20), Math.sin(ang) * 2.08, 2.72, Math.cos(ang) * 2.08, 0, ang); part('glass', new T.CircleGeometry(0.3, 18), Math.sin(ang) * 2.1, 2.72, Math.cos(ang) * 2.1, 0, ang); });
      part('trim', new T.TorusGeometry(0.85, 0.12, 8, 24), 0, 1.45, 2.22);   // hobbit round door seated on the trunk (ref 6fec51cf)
      part('body', new T.CircleGeometry(0.8, 24), 0, 1.45, 2.18);
      part('glow', sph(0.09, 10), 0.38, 1.45, 2.36);
      [-1, 1].forEach(function (s) { part('glow', sph(0.09, 10), s * 1.18, 1.95, 2.3); part('trim', box(0.16, 0.05, 0.12), s * 1.18, 2.07, 2.3); });   // Loop 2: warm door lanterns flanking the round door (night read)
      part('trim', box(1.7, 0.12, 0.5), 0, 0.52, 2.45); part('body', box(2.0, 0.16, 0.8), 0, 0.28, 3.0); part('trim', box(1.5, 0.09, 0.5), 0, 0.3, 3.7);
      for (var bi = 0; bi < 5; bi++) part('trim', box(1.5, 0.09, 0.5), 0, 0.32 + Math.sin(bi / 4 * Math.PI) * 0.22, 4.3 + bi * 0.55, -0.12 + bi * 0.06);   // forest bridge planks (ref e83d0128)
      [[5.2, 0.45], [4.3, 0.9], [3.4, 1.35]].forEach(function (ts) { part('body', box(ts[0], 0.45, 1.0), 1.4, ts[1], -4.4); part('soft', box(ts[0] * 0.9, 0.14, 0.8), 1.4, ts[1] + 0.28, -4.4); });   // terraced village levels (ref debeed7f)
      [[-4.8, 2.8, 0.42], [4.6, -2.2, 0.3]].forEach(function (mu) { part('soft', cyl(0.07, 0.12, mu[2] * 1.6, 8), mu[0], mu[2] * 0.8, mu[1]); part('glow', sph(mu[2], 12), mu[0], mu[2] * 1.7, mu[1], 0, 0, 0, 1, 0.55, 1); });
    } else if (a.id === 'volcano') {
      part('body', cyl(3.2, 4.2, 3.2, 8), 0, 2.0, 0);
      part('dark', cyl(0.3, 3.3, 2.2, 8), 0, 4.7, 0);
      part('glow', new T.TorusGeometry(3.3, 0.06, 8, 32), 0, 3.65, 0, Math.PI / 2);
      part('trim', cyl(0.4, 0.55, 1.6, 10), -2.2, 5.2, -1.2); part('glow', cyl(0.3, 0.42, 0.2, 10), -2.2, 6.05, -1.2);
      [-3.4, 3.4].forEach(function (x) { part('dark', cyl(0.05, 0.55, 2.2, 6), x, 1.3, 2.4); });
      part('glow', box(1.6, 0.08, 0.1), 0, 2.95, 4.02);   // ember lintel glow above the framed door
      [[-2.5, 2.55, 0.5], [2.5, 2.2, -0.4], [-2.2, 1.2, 0.3], [2.25, 3.0, 0.7]].forEach(function (ck) { var cr = 4.2 - (ck[1] - 0.4) * (1.0 / 3.2); part('glow', box(0.07, 1.1, 0.06), ck[0], ck[1], Math.sqrt(Math.max(0.5, cr * cr - ck[0] * ck[0])) + 0.02, 0, 0, ck[2]); });   // lava cracks seated on the tapered shell surface, clear of the door/windows (Loop 2: fixed-z cracks floated at player distance)
      part('glow', new T.TorusGeometry(4.4, 0.05, 6, 36, Math.PI * 1.3), 0, 0.62, 0, Math.PI / 2, 0, 0.6 + Math.PI);   // Loop 2: arc gap rotated to the door sector so the ember ring never crosses the threshold
    }
    var g = mergeParts(T, parts, M);
    g.name = 'he-exterior-' + a.id;
    var tris = 0, meshes = 0;
    g.traverse(function (o) { if (o.isMesh) { meshes++; tris += (o.geometry.attributes.position.count / 3) | 0; } });
    g.userData.stats = { meshes: meshes, triangles: tris, parts: parts.length };
    return g;
  }

  var api = { AESTHETICS: AESTHETICS, FORMS: FORMS, KINDS: KINDS, ARCH_FORMS: ARCH_FORMS, ARCH_KINDS: ARCH_KINDS, kindOf: kindOf, archKindOf: archKindOf, register: register, installFurniture: installFurniture, buildFurniture: buildFurniture, buildAnchor: buildAnchor, buildBuiltin: buildBuiltin, buildExterior: buildExterior };
  root.WorldHighEndHomes = api;
  if (root.buildWorldInteriorsV3 && root.buildWorldInteriorsV3.pure) register(root.buildWorldInteriorsV3.pure);
  if (root.SHADDAI_FURNITURE) installFurniture(root.SHADDAI_FURNITURE);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
