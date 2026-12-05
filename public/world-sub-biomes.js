/* world-sub-biomes.js — sub-biomes + NPC mini-villages inside the existing realms (Israel 2026-11-30:
 *   "We can add more sub biomes and accents and NPCS mini villages etc"). Seven distinct sub-areas, each
 *   inside one parent realm (never a new realm), with its own ground tint, fog tint, accent flora/props,
 *   and three of them carry a small NPC village (finished huts, real glow-bot residents with roles,
 *   lanterns, a named signpost). Our own names/designs; the fantasy-biomes chart was inspiration only.
 *   Presentation + placement only — no prices, no balance numbers, no drops invented.
 *   Round 2 detail upgrade (Israel 2026-11-30 19:25 EST: "so basic... we can be more detailed than
 *   that"): every hut, station and prop rebuilt as deep-detailed kit-of-parts. Techniques applied
 *   (our own implementations): realm-modular-buildings kit composition (plinth/piers/bays/cornice/
 *   entry/roof, windows from bay arithmetic); realm-material-binding PBR slot recipes per theme
 *   (metals are true conductors); sh-ui slice-stack three-tone materials (shade/side/top) and
 *   stacked-slice layered construction; gamedev-tools three-core geometry (rounded-rect extrusion,
 *   lathe profiles); realm-light-inventory (every light motivated by a visible fixture);
 *   realm-perf-budget draw discipline (shared geometry/material caches); realm-world-authoring
 *   deterministic scatter with proven spacing; character-design harvest layering (silhouette →
 *   structure → tertiary detail).
 *   Pure: SUB_BIOMES · centerOf(layout, sb) · subBiomeAt(layout, x, z) · labels(layout) · scatter(sb, seed)
 *         fogTintFor(layout, x, z) · safeSpawn(layout, id, spawnPoints?) · stats()
 *   API: build(THREE, scene, opts) -> { group, update(dt, playerPos), stats() }
 *   opts: { layout (WORLD_LAYOUT), heightAt, botBodies (WorldBotBodies, optional), spawnPoints (optional) }
 */
(function (root) {
  'use strict';
  var U0 = 7 / 1.8;

  // parent = layout biome id; bearing/distFrac place the centre inside the parent; radius in world units.
  var SUB_BIOMES = [
    { id: 'lanterncap', name: 'Lanterncap Grove', parent: 'forest', bearing: 0.9, distFrac: 0.42, radius: 120,
      ground: 0x2a1f3d, fog: 0x140a24, accent: 0xb98cff, prop: 'mushroom', propCount: 34,
      village: { name: 'Caplight Village', huts: 4, npcs: [{ role: 'elder', kind: 'lanky' }, { role: 'trader', kind: 'analyst' }] } },
    { id: 'crimsonwood', name: 'Crimsonwood', parent: 'forest', bearing: -2.2, distFrac: 0.45, radius: 110,
      ground: 0x3d1418, fog: 0x1c0608, accent: 0xff4a5e, prop: 'redtree', propCount: 30, village: null },
    { id: 'worldroot', name: 'Worldroot Grove', parent: 'meadow', bearing: 2.4, distFrac: 0.40, radius: 130,
      ground: 0x1e3316, fog: 0x0a1808, accent: 0x9fe870, prop: 'worldtree', propCount: 16, village: null },
    { id: 'mistfen', name: 'Mistfen', parent: 'meadow', bearing: -0.6, distFrac: 0.48, radius: 140,
      ground: 0x1b3a32, fog: 0x14302a, accent: 0x7fd8c8, prop: 'reed', propCount: 56,
      village: { name: 'Reedhaven', huts: 3, npcs: [{ role: 'fisher', kind: 'scrap' }, { role: 'elder', kind: 'lanky' }] } },
    { id: 'crystalhollow', name: 'Crystal Hollow', parent: 'darkforest', bearing: 0.5, distFrac: 0.42, radius: 130,
      ground: 0x101c2e, fog: 0x060c18, accent: 0x54e0ff, prop: 'crystal', propCount: 32, village: null },
    { id: 'mirrorflats', name: 'Mirror Flats', parent: 'arctic', bearing: -1.2, distFrac: 0.45, radius: 140,
      ground: 0xcfe8f5, fog: 0xbfe0f2, accent: 0xeaf7ff, prop: 'mirror', propCount: 48, village: null },
    { id: 'sulfurflats', name: 'Sulfur Flats', parent: 'volcano', bearing: 1.8, distFrac: 0.44, radius: 130,
      ground: 0x4a3a14, fog: 0x241a06, accent: 0xffd94a, prop: 'vent', propCount: 22, hazardR: 16, accents: ['lavacracks'],
      village: { name: 'Cinderpost', huts: 3, style: 'terraced', npcs: [{ role: 'smith', kind: 'scrap' }, { role: 'trader', kind: 'analyst' }] } },
    { id: 'dunehaven', name: 'Dunehaven', parent: 'desert', bearing: 2.6, distFrac: 0.44, radius: 130,
      ground: 0x8a6a34, fog: 0x2a1c08, accent: 0xffb84a, prop: 'dune', propCount: 20, accents: ['paths'],
      village: { name: 'Dunewatch', huts: 4, style: 'dome', npcs: [{ role: 'trader', kind: 'analyst' }, { role: 'elder', kind: 'lanky' }] } },
    { id: 'ringgate', name: 'Ringgate Hollow', parent: 'void', bearing: 0.8, distFrac: 0.42, radius: 120,
      ground: 0x1a1030, fog: 0x0a0518, accent: 0xc084fc, prop: 'ringstone', propCount: 14, accents: ['stonering', 'glyphrings'], village: null }
  ];
  // accent assignments (reference-inspired, our own builds): forest bridges + stone paths, ring gardens,
  // aurora ribbons, sacred-geometry glyph rings (never occult runes — standing direction).
  SUB_BIOMES[0].accents = ['bridges', 'paths']; SUB_BIOMES[0].village.style = 'hobbit';
  SUB_BIOMES[2].accents = ['bridges', 'ringgarden'];
  SUB_BIOMES[3].village.style = 'hobbit';
  SUB_BIOMES[4].accents = ['glyphrings'];
  SUB_BIOMES[5].accents = ['aurora'];

  // Station anchors (Israel 2026-11-30 station references): the named transit stations anchor their
  // realms' sub-biomes — small finished station builds with NPC roles at the layout station positions.
  var STATION_ANCHORS = [
    { station: 'forge', name: 'Emberfall Forge Station', build: 'forge', npc: { role: 'smith', kind: 'scrap' } },
    { station: 'harbor', name: 'Harbor Line Station', build: 'harbor', npc: { role: 'dockmaster', kind: 'analyst' } },
    { station: 'darkvault', name: 'Darkvault Station', build: 'darkvault', npc: { role: 'guardian', kind: 'lanky' } },
    { station: 'suburb', name: 'Suburb Transit Hub', build: 'suburb', npc: { role: 'stationmaster', kind: 'analyst' } },
    { station: 'meadow', name: 'Meadowfields Halt', build: 'meadow', npc: { role: 'trainer', kind: 'scrap' } }
  ];
  function stationOf(layout, id) {
    var st = (layout && layout.stations) || [];
    for (var i = 0; i < st.length; i++) if (st[i].id === id) return st[i];
    return null;
  }

  function parentOf(layout, sb) {
    var b = (layout && layout.biomes) || [];
    for (var i = 0; i < b.length; i++) if (b[i].id === sb.parent) return b[i];
    return null;
  }
  // pure: sub-biome centre in world units, derived from the parent realm centre (stays inside the parent)
  function centerOf(layout, sb) {
    var p = parentOf(layout, sb); if (!p) return null;
    var d = sb.distFrac * p.radius;
    return { x: p.center[0] + Math.cos(sb.bearing) * d, z: p.center[1] + Math.sin(sb.bearing) * d };
  }
  // pure: which sub-biome (if any) contains a point — nearest centre wins on overlap
  function subBiomeAt(layout, x, z) {
    var best = null, bd = Infinity;
    SUB_BIOMES.forEach(function (sb) {
      var c = centerOf(layout, sb); if (!c) return;
      var d = Math.hypot(x - c.x, z - c.z);
      if (d <= sb.radius && d < bd) { bd = d; best = sb; }
    });
    return best;
  }
  // pure: fog tint for a point — the sub-biome's tint inside it, else null (host keeps its own fog)
  function fogTintFor(layout, x, z) { var sb = subBiomeAt(layout, x, z); return sb ? sb.fog : null; }
  // pure: Map/Navi labels — every sub-biome and village, named and placed
  function labels(layout) {
    var out = [];
    SUB_BIOMES.forEach(function (sb) {
      var c = centerOf(layout, sb); if (!c) return;
      var p = parentOf(layout, sb), atlas = p ? p.name : sb.parent; // atlas realm name (SHADDAI atlas: Sand Sea, Emberfall, Arctic Vault, Deep Void, Darkforest, Meadowfields, Quill Forest, Crystal Sea)
      out.push({ id: sb.id, name: sb.name, kind: 'sub-biome', parent: sb.parent, atlas: atlas, x: Math.round(c.x), z: Math.round(c.z) });
      if (sb.village) out.push({ id: sb.id + '-village', name: sb.village.name, kind: 'village', parent: sb.parent, atlas: atlas, x: Math.round(c.x), z: Math.round(c.z) });
    });
    STATION_ANCHORS.forEach(function (sa) {
      var st = stationOf(layout, sa.station); if (!st) return;
      var p = parentOf(layout, { parent: st.realm });
      out.push({ id: 'station-' + sa.station, name: sa.name, kind: 'station-anchor', parent: st.realm, atlas: p ? p.name : st.realm, x: Math.round(st.pos[0]), z: Math.round(st.pos[1]) });
    });
    return out;
  }
  function mulberry(seed) { var s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // pure: deterministic prop scatter with proven minimum spacing; village pad (r 30) and hazards stay clear
  function scatter(sb, seed) {
    var rnd = mulberry((seed == null ? 42 : seed) + sb.id.length * 131), pts = [], minD = 15, tries = 0;
    var clearR = sb.village ? 30 : 8;
    while (pts.length < sb.propCount && tries < sb.propCount * 60) {
      tries++;
      var a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * sb.radius * 0.88;
      var x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x, z) < clearR) continue;
      var ok = true;
      for (var i = 0; i < pts.length; i++) if (Math.hypot(x - pts[i].x, z - pts[i].z) < minD) { ok = false; break; }
      if (ok) pts.push({ x: x, z: z, s: 0.7 + rnd() * 0.7, yaw: rnd() * Math.PI * 2 });
    }
    return pts;
  }
  // pure: hazards (sulfur vents) in world units — spawns and village pads must stay clear of these
  function hazardsOf(layout, sb) {
    if (!sb.hazardR) return [];
    var c = centerOf(layout, sb); if (!c) return [];
    return scatter(sb).map(function (p) { return { x: c.x + p.x, z: c.z + p.z, r: sb.hazardR }; });
  }
  // spawn safety: village pad at the sub-biome centre (scatter keeps it clear); resolved through
  // WorldSpawnPoints when available so slope/collider rules apply exactly like every other spawn.
  function safeSpawn(layout, id, spawnPoints) {
    var sb = null;
    SUB_BIOMES.forEach(function (s) { if (s.id === id) sb = s; });
    if (!sb) return null;
    var c = centerOf(layout, sb); if (!c) return null;
    var hz = hazardsOf(layout, sb), clear = true;
    hz.forEach(function (h) { if (Math.hypot(c.x - h.x, c.z - h.z) < h.r + 10) clear = false; });
    var out = { x: c.x, z: c.z, subBiome: sb.id, clear: clear, resolved: false };
    if (spawnPoints && spawnPoints.resolve) {
      var r = spawnPoints.resolve({ x: c.x, z: c.z, kind: 'sub-biome' });
      if (r && r.ok !== false) { out.x = r.x; out.z = r.z; out.resolved = true; out.clear = clear && r.clear !== false; }
    }
    return out;
  }

  function build(THREE, scene, o) {
    o = o || {}; var U = o.U || U0, layout = o.layout || root.WORLD_LAYOUT;
    var hAt = o.heightAt || function () { return 0; };
    var g = new THREE.Group(); g.name = 'sub-biomes'; scene.add(g);
    var bots = [], lanternMats = [], counts = { subBiomes: 0, props: 0, villages: 0, huts: 0, npcs: 0, labels: 0, accents: 0, bridges: 0, rings: 0, stationAnchors: 0, detailParts: 0 };
    /* realm-perf-budget (2026-12-01 perf pass): materials cached by full parameter key — the r2
     * detail pass created one material per call site (2,057 unique measured), which also blocked
     * static merging. Cache collapses identical recipes to one material; theme glass stays
     * uncached (own=true) because lanternMats animates its emissiveIntensity per theme. */
    var matKeyCache = {};
    function lam(c, extra) { var k = 'L' + c + '|' + JSON.stringify(extra || {}); return matKeyCache[k] || (matKeyCache[k] = new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra || {}))); }
    function std(c, extra) { var k = 'S' + c + '|' + JSON.stringify(extra || {}); return matKeyCache[k] || (matKeyCache[k] = new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6, metalness: 0.2 }, extra || {}))); }
    function glow(c, i, own) { if (own) return new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i || 1.2, roughness: 0.4 }); var k = 'G' + c + '|' + (i || 1.2); return matKeyCache[k] || (matKeyCache[k] = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i || 1.2, roughness: 0.4 })); }
    function mesh(geo, mat, x, y, z, ry) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (ry) m.rotation.y = ry; counts.detailParts++; return m; }

    /* ── round-2 detail kit ──
     * realm-material-binding: named PBR slot recipes per theme (wall/wallAlt/roof/trim/wood/stone/
     * metal/accent/glass); metals bind as true conductors (metalness 1, tinted F0 colour).
     * sh-ui slice-stack: three-tone material model — every wall/roof slot carries shade/side/top tones. */
    function shade(hex, f) { var r = Math.min(255, ((hex >> 16) & 255) * f), g = Math.min(255, ((hex >> 8) & 255) * f), b = Math.min(255, (hex & 255) * f); return (r << 16) | (g << 8) | b; }
    // E15: glass/accent differentiated per theme inside the existing slots (material-only,
    // no new meshes) — cool glass for darkvault/suburb/harbor, ember for forge/terraced,
    // warm lantern families split so hobbit/classic/meadow stop reading as one kit recoloured.
    var THEMES = {
      hobbit:   { wall: 0xe8dcc0, roof: 0x5d8a3c, trim: 0x6d4a26, wood: 0x7a5a34, stone: 0x8a8f96, metal: 0xc9a24a, accent: 0xb98cff, glass: 0xffc46a },
      dome:     { wall: 0xe3c491, roof: 0xc99a5b, trim: 0x8a5a30, wood: 0x6d4a26, stone: 0xb08d4e, metal: 0xb87333, accent: 0x3fb8a8, glass: 0xffcf7a },
      terraced: { wall: 0x9a8a74, roof: 0x4e3a28, trim: 0x2e2118, wood: 0x5c4632, stone: 0x5c5348, metal: 0x8a929b, accent: 0xff8a3c, glass: 0xff9a3c },
      classic:  { wall: 0xd8c8a4, roof: 0x6b4e34, trim: 0x5c4632, wood: 0x7a5a34, stone: 0x8a8f96, metal: 0xc9a24a, accent: 0x9fe870, glass: 0xffe0a0 },
      forge:    { wall: 0x6b5a4e, roof: 0x3a3438, trim: 0x2e2a30, wood: 0x5c4632, stone: 0x4a423e, metal: 0x9aa2ac, accent: 0xff5a1a, glass: 0xff8a2a },
      harbor:   { wall: 0xb8a888, roof: 0x4a6a72, trim: 0x4a3a28, wood: 0x6d5638, stone: 0x7a8a92, metal: 0xb87333, accent: 0x54e0c8, glass: 0xa8e6d5 },
      darkvault:{ wall: 0x4a5468, roof: 0x2e3444, trim: 0x232a38, wood: 0x3a3230, stone: 0x39424f, metal: 0xa8b4c8, accent: 0xc084fc, glass: 0x8ab8ff },
      suburb:   { wall: 0xc8ccd4, roof: 0x5a6672, trim: 0x39424c, wood: 0x6d5638, stone: 0x8a94a2, metal: 0xb8c2cc, accent: 0x54c8e0, glass: 0xa8d4ff },
      meadow:   { wall: 0xdcc8a0, roof: 0x5d8a3c, trim: 0x6d4a26, wood: 0x7a5a34, stone: 0x9a9484, metal: 0xc9a24a, accent: 0xb8e05a, glass: 0xe8e0a0 }
    };
    var matCache = {};
    function themeMats(key) {
      if (matCache[key]) return matCache[key];
      var p = THEMES[key] || THEMES.classic;
      var M = {
        wall: std(p.wall, { roughness: 0.85, metalness: 0 }), wallAlt: std(shade(p.wall, 0.86), { roughness: 0.88, metalness: 0 }),
        wallTop: std(shade(p.wall, 1.1), { roughness: 0.8, metalness: 0 }), wallShade: std(shade(p.wall, 0.72), { roughness: 0.9, metalness: 0 }),
        roof: std(p.roof, { roughness: 0.72, metalness: 0 }), roofTop: std(shade(p.roof, 1.18), { roughness: 0.68, metalness: 0 }), roofShade: std(shade(p.roof, 0.74), { roughness: 0.78, metalness: 0 }),
        trim: std(p.trim, { roughness: 0.62, metalness: 0 }), wood: std(p.wood, { roughness: 0.76, metalness: 0 }),
        stone: std(p.stone, { roughness: 0.95, metalness: 0, flatShading: true }), stoneSmooth: std(p.stone, { roughness: 0.9, metalness: 0 }),
        metal: std(p.metal, { roughness: 0.32, metalness: 1 }), accent: glow(p.accent, 1.15),
        glass: glow(p.glass, 1.5, true), dark: std(0x241a12, { roughness: 0.85, metalness: 0 })
      };
      lanternMats.push(M.glass);
      return (matCache[key] = M);
    }
    /* gamedev-tools three-core geometry: rounded-rect extrusion (bevelled boxes) + lathe profiles.
     * realm-perf-budget: geometries cached by dimension key, shared across every builder. */
    var geoCache = {};
    function roundedRectShape(w, h, r) {
      var s = new THREE.Shape(), x = -w / 2, y = -h / 2;
      s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
      return s;
    }
    function rbox(w, h, d, r) { // bevelled box, centred on all axes
      var k = 'rb' + w.toFixed(2) + ',' + h.toFixed(2) + ',' + d.toFixed(2) + ',' + (r || 0.06).toFixed(2);
      if (geoCache[k]) return geoCache[k];
      var g = new THREE.ExtrudeGeometry(roundedRectShape(w, d, Math.min(r || 0.06, w / 2.01, d / 2.01)), { depth: Math.max(0.01, h - 0.04), bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 6 });
      g.rotateX(-Math.PI / 2); g.translate(0, -h / 2, 0);
      return (geoCache[k] = g);
    }
    function prism(w, h, d) { // triangular gable prism, base at y=0, depth centred
      var k = 'pr' + w.toFixed(2) + ',' + h.toFixed(2) + ',' + d.toFixed(2);
      if (geoCache[k]) return geoCache[k];
      var s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
      var g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2);
      return (geoCache[k] = g);
    }
    function lathe(pts, seg) {
      var k = 'la' + pts.map(function (p) { return p[0].toFixed(2) + ':' + p[1].toFixed(2); }).join(',') + '/' + (seg || 14);
      if (geoCache[k]) return geoCache[k];
      return (geoCache[k] = new THREE.LatheGeometry(pts.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), seg || 14));
    }
    function postGeo(r, h) { return lathe([[r * 1.3, 0], [r * 1.3, h * 0.07], [r * 0.82, h * 0.14], [r * 0.82, h * 0.78], [r * 1.12, h * 0.86], [r * 1.12, h * 0.93], [r * 0.72, h]], 12); }
    function barrelGeo(r, h) { return lathe([[r * 0.82, 0], [r, h * 0.3], [r * 1.04, h * 0.5], [r, h * 0.7], [r * 0.82, h]], 14); }
    /* realm-modular-buildings kit parts: window/door units composed from frame, glass, mullions, sill;
     * window placement follows bay arithmetic at each call site, never a plain block. */
    function windowUnit(M, w, h) {
      var grp = new THREE.Group();
      grp.add(mesh(rbox(w + 0.24 * U, h + 0.24 * U, 0.14 * U, 0.05 * U), M.trim, 0, 0, 0));
      grp.add(mesh(new THREE.BoxGeometry(w, h, 0.07 * U), M.glass, 0, 0, 0.05 * U));
      grp.add(mesh(new THREE.BoxGeometry(0.07 * U, h, 0.05 * U), M.trim, 0, 0, 0.09 * U));
      grp.add(mesh(new THREE.BoxGeometry(w, 0.07 * U, 0.05 * U), M.trim, 0, 0, 0.09 * U));
      grp.add(mesh(rbox(w + 0.38 * U, 0.11 * U, 0.24 * U, 0.04 * U), M.trim, 0, -h / 2 - 0.14 * U, 0.04 * U));
      grp.add(mesh(rbox(w + 0.3 * U, 0.09 * U, 0.18 * U, 0.04 * U), M.trim, 0, h / 2 + 0.13 * U, 0.02 * U));
      return grp;
    }
    function roundWindow(M, r) {
      var grp = new THREE.Group();
      grp.add(mesh(new THREE.TorusGeometry(r, 0.09 * U, 8, 20), M.trim, 0, 0, 0.02 * U));
      grp.add(mesh(new THREE.CylinderGeometry(r, r, 0.06 * U, 18).rotateX(Math.PI / 2), M.glass, 0, 0, 0));
      grp.add(mesh(new THREE.BoxGeometry(0.06 * U, r * 2, 0.05 * U), M.trim, 0, 0, 0.05 * U));
      grp.add(mesh(new THREE.BoxGeometry(r * 2, 0.06 * U, 0.05 * U), M.trim, 0, 0, 0.05 * U));
      return grp;
    }
    function doorUnit(M, w, h) {
      var grp = new THREE.Group();
      grp.add(mesh(rbox(0.17 * U, h + 0.2 * U, 0.18 * U, 0.05 * U), M.trim, -w / 2 - 0.09 * U, 0, 0));
      grp.add(mesh(rbox(0.17 * U, h + 0.2 * U, 0.18 * U, 0.05 * U), M.trim, w / 2 + 0.09 * U, 0, 0));
      grp.add(mesh(rbox(w + 0.4 * U, 0.2 * U, 0.2 * U, 0.05 * U), M.trim, 0, h / 2 + 0.1 * U, 0));
      grp.add(mesh(rbox(w, h, 0.11 * U, 0.04 * U), M.wood, 0, 0, 0.02 * U));
      [-w / 6, w / 6].forEach(function (x) { grp.add(mesh(new THREE.BoxGeometry(0.05 * U, h * 0.92, 0.04 * U), M.dark, x, 0, 0.09 * U)); });
      grp.add(mesh(new THREE.BoxGeometry(w * 0.88, 0.09 * U, 0.04 * U), M.metal, 0, h * 0.27, 0.09 * U));
      grp.add(mesh(new THREE.BoxGeometry(w * 0.88, 0.09 * U, 0.04 * U), M.metal, 0, -h * 0.27, 0.09 * U));
      grp.add(mesh(new THREE.SphereGeometry(0.09 * U, 10, 8), M.metal, w / 2 - 0.17 * U, 0, 0.13 * U));
      return grp;
    }
    function gableRoof(M, w, d, h) {
      var grp = new THREE.Group(), ov = 0.38 * U, slope = Math.hypot(w / 2 + ov, h), ang = Math.atan2(h, w / 2 + ov);
      [-1, 1].forEach(function (s) {
        var slab = mesh(rbox(slope, 0.15 * U, d + ov * 2, 0.05 * U), s < 0 ? M.roof : M.roofTop, s * (w / 4 + ov / 2), h / 2, 0);
        slab.rotation.z = -s * ang; grp.add(slab);
        grp.add(mesh(rbox(0.13 * U, 0.13 * U, d + ov * 2, 0.04 * U), M.trim, s * (w / 2 + ov), 0, 0));
        grp.add(mesh(prism(w, h, 0.14 * U), M.wallAlt, 0, 0, s * (d / 2 - 0.07 * U)));
      });
      grp.add(mesh(new THREE.CylinderGeometry(0.1 * U, 0.1 * U, d + ov * 2, 8).rotateX(Math.PI / 2), M.trim, 0, h + 0.03 * U, 0));
      grp.add(mesh(lathe([[0.16 * U, 0], [0.07 * U, 0.2 * U], [0.13 * U, 0.34 * U], [0.02 * U, 0.5 * U]], 10), M.metal, 0, h + 0.05 * U, d / 2 + ov * 0.6));
      return grp;
    }
    function hipRoof(M, w, d, h) {
      var grp = new THREE.Group(), ov = 0.36 * U;
      grp.add(mesh(rbox(w + ov * 2, 0.14 * U, d + ov * 2, 0.05 * U), M.trim, 0, 0, 0));
      var cone = mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2 + ov, h, 4), M.roof, 0, h / 2 + 0.05 * U, 0, Math.PI / 4);
      cone.scale.set(1, 1, d / w); grp.add(cone);
      grp.add(mesh(lathe([[0.15 * U, 0], [0.06 * U, 0.18 * U], [0.12 * U, 0.3 * U], [0.02 * U, 0.44 * U]], 10), M.metal, 0, h + 0.02 * U, 0));
      return grp;
    }
    function chimney(M, h) {
      var grp = new THREE.Group();
      grp.add(mesh(rbox(0.56 * U, h, 0.56 * U, 0.06 * U), M.stoneSmooth, 0, h / 2, 0));
      grp.add(mesh(rbox(0.76 * U, 0.15 * U, 0.76 * U, 0.04 * U), M.stone, 0, h + 0.06 * U, 0));
      grp.add(mesh(new THREE.CylinderGeometry(0.16 * U, 0.2 * U, 0.34 * U, 9), M.trim, 0, h + 0.28 * U, 0));
      return grp;
    }
    /* realm-light-inventory: every village/station light is motivated by this visible fixture. */
    function lanternFixture(M, h) {
      var grp = new THREE.Group();
      grp.add(mesh(postGeo(0.11 * U, h), M.trim, 0, 0, 0));
      grp.add(mesh(new THREE.SphereGeometry(0.17 * U, 10, 8), M.glass, 0, h + 0.16 * U, 0));
      grp.add(mesh(new THREE.ConeGeometry(0.3 * U, 0.22 * U, 8), M.metal, 0, h + 0.38 * U, 0));
      grp.add(mesh(new THREE.TorusGeometry(0.2 * U, 0.03 * U, 6, 14).rotateX(Math.PI / 2), M.metal, 0, h + 0.02 * U, 0));
      return grp;
    }
    function rock(M, s) { var r = mesh(new THREE.OctahedronGeometry(0.5 * s), M.stone, 0, 0.16 * s, 0); r.scale.set(1, 0.62, 0.85); return r; }
    function tuft(M, s) {
      var grp = new THREE.Group();
      [[0, 0, 0], [0.3, 0.15, 0.5], [-0.28, -0.1, -0.6]].forEach(function (o) {
        var c = mesh(new THREE.ConeGeometry(0.16 * s, 0.7 * s, 6), M.roofTop, o[0] * s, 0.32 * s, o[1] * s); c.rotation.z = o[2] * 0.3; grp.add(c);
      });
      return grp;
    }
    function pathStones(M, x0, z0, x1, z1, n) {
      for (var i = 1; i <= n; i++) {
        var t = i / (n + 0.5), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        var st = mesh(new THREE.CylinderGeometry(0.55 * U, 0.65 * U, 0.16 * U, 9), M.stoneSmooth, x, hAt(x, z) + 0.5, z); g.add(st);
        g.add(mesh(new THREE.SphereGeometry(0.12 * U, 7, 5), M.stone, x + 0.6 * U, hAt(x, z) + 0.45, z + 0.3 * U));
      }
    }
    function crate(M, s) {
      var grp = new THREE.Group();
      grp.add(mesh(rbox(s, s * 0.85, s, 0.04 * U), M.wood, 0, s * 0.42, 0));
      grp.add(mesh(new THREE.BoxGeometry(s * 1.02, s * 0.12, 0.05 * U), M.trim, 0, s * 0.42, s / 2));
      grp.add(mesh(new THREE.BoxGeometry(s * 0.12, s * 0.87, 0.05 * U), M.trim, 0, s * 0.42, s / 2));
      return grp;
    }
    function barrel(M, s) {
      var grp = new THREE.Group();
      grp.add(mesh(barrelGeo(0.42 * s, 0.95 * s), M.wood, 0, 0, 0));
      [0.22, 0.72].forEach(function (t) { grp.add(mesh(new THREE.TorusGeometry(0.44 * s, 0.035 * s, 6, 16).rotateX(Math.PI / 2), M.metal, 0, 0.95 * s * t, 0)); });
      return grp;
    }

    function prop(sb, p, cx, cz) {
      var x = cx + p.x, z = cz + p.z, y = hAt(x, z), grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = p.yaw;
      var s = p.s * U, M = themeMats(sb.village ? sb.village.style : 'classic');
      if (sb.prop === 'mushroom') { // lathe stem, rimmed cap with gills + spots, companion cluster
        grp.add(mesh(lathe([[0.52 * s, 0], [0.34 * s, 0.5 * s], [0.3 * s, 1.5 * s], [0.42 * s, 2.05 * s]], 10), std(0xd8cfc0, { roughness: 0.8, metalness: 0 }), 0, 0, 0));
        grp.add(mesh(new THREE.CircleGeometry(1.34 * s, 16).rotateX(Math.PI / 2), std(0xe8dcc8, { roughness: 0.9, metalness: 0 }), 0, 2.06 * s, 0));
        grp.add(mesh(new THREE.SphereGeometry(1.5 * s, 16, 9, 0, Math.PI * 2, 0, Math.PI / 2), glow(sb.accent, 0.85), 0, 2.05 * s, 0));
        grp.add(mesh(new THREE.TorusGeometry(1.46 * s, 0.07 * s, 6, 20).rotateX(Math.PI / 2), glow(shade(sb.accent, 1.25), 1.1), 0, 2.08 * s, 0));
        [[0.6, 2.72, 0.3, 0.2], [-0.7, 2.6, -0.4, 0.14], [0.1, 3.05, -0.7, 0.16]].forEach(function (o) { var sp = mesh(new THREE.SphereGeometry(o[3] * s, 8, 6), glow(0xffffff, 1.5), o[0] * s, o[1] * s, o[2] * s); sp.scale.y = 0.45; grp.add(sp); });
        grp.add(mesh(lathe([[0.24 * s, 0], [0.16 * s, 0.4 * s], [0.2 * s, 0.85 * s]], 8), std(0xd8cfc0, { roughness: 0.8, metalness: 0 }), 1.15 * s, 0, 0.7 * s));
        grp.add(mesh(new THREE.SphereGeometry(0.55 * s, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), glow(sb.accent, 1.05), 1.15 * s, 0.84 * s, 0.7 * s));
        var rk = rock(M, 0.7 * s); rk.position.set(-1.1 * s, 0, -0.5 * s); grp.add(rk);
      } else if (sb.prop === 'redtree') { // lathe trunk with root flare, tapered branches, faceted canopy, hanging lanterns
        grp.add(mesh(lathe([[0.55 * s, 0], [0.38 * s, 0.5 * s], [0.3 * s, 2 * s], [0.22 * s, 3.3 * s]], 9), std(0x3a2020, { roughness: 0.9, metalness: 0, flatShading: true }), 0, 0, 0));
        [[0.7, 2.9, -0.7], [-0.65, 2.5, 0.65]].forEach(function (o) { var br = mesh(new THREE.CylinderGeometry(0.08 * s, 0.17 * s, 1.7 * s, 6), std(0x3a2020, { roughness: 0.9, metalness: 0 }), o[0] * s, o[1] * s, 0); br.rotation.z = o[2]; grp.add(br); });
        grp.add(mesh(new THREE.SphereGeometry(1.9 * s, 12, 9), std(0xa01828, { roughness: 0.85, metalness: 0, flatShading: true }), 0, 4.3 * s, 0));
        grp.add(mesh(new THREE.SphereGeometry(1.3 * s, 10, 8), std(0xc02838, { roughness: 0.85, metalness: 0, flatShading: true }), 1.15 * s, 3.5 * s, 0.4 * s));
        grp.add(mesh(new THREE.SphereGeometry(1.05 * s, 10, 8), std(0x8a1420, { roughness: 0.85, metalness: 0, flatShading: true }), -1.2 * s, 3.7 * s, -0.4 * s));
        [[1.35, 2.75, 0.5], [-0.95, 3.2, -0.45]].forEach(function (o) { grp.add(mesh(new THREE.CylinderGeometry(0.02 * s, 0.02 * s, 0.4 * s, 4), M.dark, o[0] * s, o[1] * s + 0.2 * s, o[2] * s)); grp.add(mesh(new THREE.SphereGeometry(0.16 * s, 8, 6), glow(0xffd94a, 1.5), o[0] * s, o[1] * s, o[2] * s)); });
      } else if (sb.prop === 'worldtree') { // great lathe trunk, root flares, layered canopy, stone ring
        grp.add(mesh(lathe([[1.5 * s, 0], [1.05 * s, 0.7 * s], [0.85 * s, 2.6 * s], [0.62 * s, 5.2 * s]], 11), std(0x4a3826, { roughness: 0.92, metalness: 0, flatShading: true }), 0, 0, 0));
        [-0.9, 0, 0.9].forEach(function (rx) { var root = mesh(new THREE.ConeGeometry(0.32 * s, 1.7 * s, 6), std(0x4a3826, { roughness: 0.92, metalness: 0 }), rx * s, 0.4 * s, 0.55 * s); root.rotation.z = rx * 0.55; grp.add(root); });
        grp.add(mesh(new THREE.SphereGeometry(3.2 * s, 14, 10), std(0x2e6b22, { roughness: 0.88, metalness: 0, flatShading: true }), 0, 7.1 * s, 0));
        grp.add(mesh(new THREE.SphereGeometry(2.1 * s, 12, 9), std(0x3d8a2e, { roughness: 0.88, metalness: 0, flatShading: true }), 2 * s, 5.9 * s, 0.6 * s));
        grp.add(mesh(new THREE.SphereGeometry(1.7 * s, 11, 8), std(0x357a28, { roughness: 0.88, metalness: 0, flatShading: true }), -2.1 * s, 6.2 * s, -0.6 * s));
        for (var ri = 0; ri < 6; ri++) { var ra = ri / 6 * Math.PI * 2; var rk2 = rock(M, 0.55 * s); rk2.position.set(Math.cos(ra) * 2.2 * s, 0, Math.sin(ra) * 2.2 * s); grp.add(rk2); }
        [[1.6, 4.7, 0.8], [-1.4, 5.3, -0.5]].forEach(function (o) { grp.add(mesh(new THREE.SphereGeometry(0.19 * s, 8, 6), glow(0xffc46a, 1.6), o[0] * s, o[1] * s, o[2] * s)); });
      } else if (sb.prop === 'reed') { // wet reed clump: thicker blades, cattails, mud-rimmed pool, lilies
        var reedA = std(0x3f7355, { roughness: 0.85, metalness: 0 }), reedB = std(0x54855f, { roughness: 0.85, metalness: 0 });
        [[-0.85, 2.5, -0.35, -0.10], [-0.5, 3.1, 0.25, -0.05], [-0.15, 2.7, -0.5, 0.03], [0.2, 3.35, 0.1, 0.06], [0.55, 2.85, -0.25, 0.10], [0.9, 2.35, 0.35, 0.14], [0.05, 2.2, 0.65, -0.02]].forEach(function (o) {
          var rd = mesh(new THREE.CylinderGeometry(0.045 * s, 0.09 * s, o[1] * s, 5), o[0] < 0 ? reedA : reedB, o[0] * s, o[1] * s / 2, o[2] * s); rd.rotation.z = o[3]; grp.add(rd);
        });
        [[-0.5, 3.1, 0.25], [0.2, 3.35, 0.1]].forEach(function (o) {
          grp.add(mesh(new THREE.CylinderGeometry(0.11 * s, 0.13 * s, 0.62 * s, 7), std(0x6d4a26, { roughness: 0.9, metalness: 0 }), o[0] * s, (o[1] - 0.32) * s, o[2] * s));
          grp.add(mesh(new THREE.ConeGeometry(0.045 * s, 0.34 * s, 5), std(0x8a6a3a, { roughness: 0.9, metalness: 0 }), o[0] * s, (o[1] + 0.12) * s, o[2] * s));
        });
        grp.add(mesh(new THREE.SphereGeometry(0.13 * s, 8, 6), glow(sb.accent, 1.25), -0.3 * s, 2.45 * s, 0.1 * s));
        var mud = mesh(new THREE.CircleGeometry(2.35 * s, 18).rotateX(-Math.PI / 2), lam(0x183026), 0.55 * s, 0.04 * s, 0.8 * s); mud.scale.set(1.25, 1, 0.82); grp.add(mud);
        var pool = mesh(new THREE.CircleGeometry(1.9 * s, 18).rotateX(-Math.PI / 2), std(0x1f5f6e, { metalness: 0.35, roughness: 0.12 }), 0.55 * s, 0.075 * s, 0.8 * s); pool.scale.set(1.25, 1, 0.82); grp.add(pool);
        [[0.05, 0.55, 0.34], [1.05, 1.05, 0.28], [0.65, 0.35, 0.24]].forEach(function (o) { grp.add(mesh(new THREE.CircleGeometry(o[2] * s, 10).rotateX(-Math.PI / 2), std(0x3d8a5e, { roughness: 0.8, metalness: 0 }), o[0] * s, 0.1 * s, o[1] * s)); });
        var rk3 = rock(M, 0.5 * s); rk3.position.set(-1.15 * s, 0, 1.15 * s); grp.add(rk3);
      } else if (sb.prop === 'crystal') { // faceted crystal cluster with lit cores on a rock base
        var base = mesh(new THREE.SphereGeometry(1.35 * s, 9, 6), std(0x232c3d, { roughness: 0.95, metalness: 0, flatShading: true }), 0, 0.08 * s, 0); base.scale.y = 0.35; grp.add(base);
        [[0, 1.7, 0, 1.05, 2.3, sb.accent], [0.95, 0.95, 0.4, 0.58, 1.9, 0xb98cff], [-0.85, 0.65, -0.3, 0.4, 1.7, sb.accent]].forEach(function (o) {
          var c = mesh(new THREE.OctahedronGeometry(o[3] * s), std(o[5], { roughness: 0.15, metalness: 0.1, flatShading: true, emissive: o[5], emissiveIntensity: 0.55 }), o[0] * s, o[1] * s, o[2] * s); c.scale.y = o[4]; grp.add(c);
          var core = mesh(new THREE.OctahedronGeometry(o[3] * 0.45 * s), glow(0xffffff, 1.2), o[0] * s, o[1] * s, o[2] * s); core.scale.y = o[4]; grp.add(core);
        });
      } else if (sb.prop === 'mirror') { // rimmed mirror disc, upright ice shards, frost tufts
        grp.add(mesh(new THREE.CylinderGeometry(1.85 * s, 1.9 * s, 0.14 * s, 20), std(0xeaf7ff, { metalness: 0.95, roughness: 0.08, emissive: 0x9fd8ff, emissiveIntensity: 0.32 }), 0, 0.09 * s, 0));
        grp.add(mesh(new THREE.TorusGeometry(1.88 * s, 0.06 * s, 6, 24).rotateX(Math.PI / 2), std(0xbfe0f2, { roughness: 0.5, metalness: 0.2, emissive: 0x9fd8ff, emissiveIntensity: 0.18 }), 0, 0.14 * s, 0));
        [[1.35, 0.85, 0.3, 0.55], [-1.2, 0.6, -0.6, 0.4], [0.15, 1.25, -1.25, 0.48]].forEach(function (o) { var sh = mesh(new THREE.OctahedronGeometry(o[3] * s), std(0xcfeeff, { metalness: 0.85, roughness: 0.15, flatShading: true, emissive: 0x9fd8ff, emissiveIntensity: 0.28 }), o[0] * s, o[1] * s, o[2] * s); sh.scale.y = 2.1; grp.add(sh); });
        grp.add(mesh(new THREE.BoxGeometry(2.4 * s, 0.04 * s, 0.11 * s), glow(0xffffff, 0.75), -0.3 * s, 0.18 * s, 0.4 * s, 0.5));
        var ft = tuft(themeMats('classic'), 0.8 * s); ft.position.set(1.05 * s, 0, -1.0 * s); grp.add(ft);
        var ft2 = tuft(themeMats('classic'), 0.65 * s); ft2.position.set(-1.25 * s, 0, 0.85 * s); grp.add(ft2);
      } else if (sb.prop === 'vent') { // lathe sulfur cone, crust ring, layered steam
        grp.add(mesh(lathe([[1.3 * s, 0], [1.05 * s, 0.35 * s], [0.55 * s, 0.95 * s], [0.34 * s, 1.25 * s]], 11), std(0x8a7422, { roughness: 0.95, metalness: 0, flatShading: true }), 0, 0, 0));
        grp.add(mesh(new THREE.TorusGeometry(0.85 * s, 0.12 * s, 6, 14).rotateX(Math.PI / 2), std(0xc9a227, { roughness: 0.9, metalness: 0 }), 0, 0.42 * s, 0));
        grp.add(mesh(new THREE.SphereGeometry(0.36 * s, 9, 7), glow(sb.accent, 1.5), 0, 1.3 * s, 0));
        [[0.55, 2.1, 0.22], [0.75, 3.0, 0.13]].forEach(function (o) { grp.add(mesh(new THREE.SphereGeometry(o[0] * s, 9, 7), new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: o[2], depthWrite: false }), 0, o[1] * s, 0)); });
        var rk4 = rock(M, 0.5 * s); rk4.position.set(1.3 * s, 0, 0.6 * s); grp.add(rk4);
      } else if (sb.prop === 'dune') { // lathe dune profile, ripple arcs, dry tufts, rocks
        grp.add(mesh(lathe([[2.45 * s, 0], [2.05 * s, 0.42 * s], [1.25 * s, 0.9 * s], [0.45 * s, 1.22 * s], [0.01 * s, 1.32 * s]], 14), std(0xc9a35c, { roughness: 0.95, metalness: 0 }), 0, 0, 0));
        [1.15, 1.75].forEach(function (rr) { grp.add(mesh(new THREE.TorusGeometry(rr * s, 0.045 * s, 5, 22, 2.4).rotateX(Math.PI / 2), std(0xe0c078, { roughness: 0.9, metalness: 0 }), 0, 0.34 * s, 0)); });
        var dt = tuft(themeMats('dome'), 0.9 * s); dt.position.set(1.5 * s, 0.1 * s, 0.5 * s); grp.add(dt);
        var rk5 = rock(M, 0.45 * s); rk5.position.set(-1.6 * s, 0, -0.7 * s); grp.add(rk5);
      } else if (sb.prop === 'ringstone') { // bevelled standing stone, glyph disc, base stones, moss cap
        var st = mesh(rbox(0.95 * s, 3.4 * s, 0.62 * s, 0.09 * s), std(0x3a3450, { roughness: 0.92, metalness: 0, flatShading: true }), 0, 1.6 * s, 0); st.rotation.z = 0.06; grp.add(st);
        grp.add(mesh(new THREE.CircleGeometry(0.3 * s, 14), glow(sb.accent, 1.1), 0, 2.5 * s, 0.34 * s));
        grp.add(mesh(new THREE.TorusGeometry(0.3 * s, 0.035 * s, 5, 16), glow(sb.accent, 1.3), 0, 2.5 * s, 0.35 * s));
        grp.add(mesh(new THREE.SphereGeometry(0.16 * s, 8, 6), glow(sb.accent, 1.5), 0, 3.42 * s, 0));
        [[-0.7, 0.5], [0.75, -0.4]].forEach(function (o) { var rk6 = rock(M, 0.5 * s); rk6.position.set(o[0] * s, 0, o[1] * s); grp.add(rk6); });
      }
      g.add(grp); counts.props++;
    }

    /* realm-modular-buildings composition: plinth → corner piers → wall bays → band/cornice → entry →
     * roof system. Windows follow bay arithmetic (front bays flank the entry; one bay per side). */
    function hut(sb, x, z, yaw) {
      var y = hAt(x, z), h = new THREE.Group(); h.position.set(x, y, z); h.rotation.y = yaw;
      var style = (sb.village && sb.village.style) || 'classic';
      var M = themeMats(style);
      if (style === 'hobbit') { // grass mound over a stone-faced facade, round door + round windows
        var mound = mesh(new THREE.SphereGeometry(3.25 * U, 18, 11, 0, Math.PI * 2, 0, Math.PI / 2), M.roof, 0, 0, -0.2 * U); mound.scale.set(1, 0.64, 0.92); h.add(mound);
        var moundTop = mesh(new THREE.SphereGeometry(2.2 * U, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.roofTop, -0.4 * U, 0.75 * U, -0.5 * U); moundTop.scale.set(1, 0.5, 0.9); h.add(moundTop);
        h.add(mesh(rbox(3.6 * U, 2.3 * U, 0.34 * U, 0.1 * U), M.wall, 0, 1.15 * U, 2.35 * U)); // facade panel
        h.add(mesh(rbox(3.8 * U, 0.3 * U, 0.44 * U, 0.06 * U), M.stone, 0, 0.15 * U, 2.4 * U)); // stone plinth
        h.add(mesh(rbox(3.8 * U, 0.18 * U, 0.42 * U, 0.05 * U), M.trim, 0, 2.34 * U, 2.38 * U)); // facade cornice
        [-1.7, 1.7].forEach(function (px) { h.add(mesh(rbox(0.3 * U, 2.3 * U, 0.4 * U, 0.06 * U), M.stone, px * U, 1.15 * U, 2.38 * U)); }); // corner piers
        var door = new THREE.Group(); door.position.set(0, 1.02 * U, 2.56 * U);
        door.add(mesh(new THREE.TorusGeometry(1.02 * U, 0.11 * U, 8, 22), M.trim, 0, 0, 0));
        door.add(mesh(new THREE.CylinderGeometry(0.98 * U, 0.98 * U, 0.12 * U, 20).rotateX(Math.PI / 2), M.wood, 0, 0, -0.02 * U));
        [-0.3, 0.3].forEach(function (px) { door.add(mesh(new THREE.BoxGeometry(0.05 * U, 1.7 * U, 0.04 * U), M.dark, px * U, 0, 0.06 * U)); });
        door.add(mesh(new THREE.SphereGeometry(0.1 * U, 10, 8), M.metal, 0.55 * U, 0, 0.1 * U));
        h.add(door);
        [-1.25, 1.25].forEach(function (px) { var rw = roundWindow(M, 0.42 * U); rw.position.set(px * U, 1.45 * U, 2.56 * U); h.add(rw); });
        var chim = chimney(M, 1.1 * U); chim.position.set(-1.3 * U, 1.7 * U, -0.7 * U); h.add(chim);
        h.add(mesh(rbox(1.5 * U, 0.18 * U, 0.7 * U, 0.05 * U), M.stone, 0, 0.09 * U, 2.95 * U)); // door step
        var lf = lanternFixture(M, 1.5 * U); lf.position.set(1.9 * U, 0, 2.7 * U); h.add(lf);
        [[-2.2, 1.6], [2.3, 1.2], [-1.4, 2.6]].forEach(function (o) { var tf = tuft(M, 1.1 * U); tf.position.set(o[0] * U, 0.5 * U, o[1] * U); h.add(tf); });
        [[-1.5, 1.5, 1.0], [1.5, 1.5, 1.0], [0, 1.55, 1.8]].forEach(function (o) { var tf2 = tuft(M, 0.9 * U); tf2.position.set(o[0] * U, o[1] * U, o[2] * U); h.add(tf2); }); // grass on the mound slope
        var rk = rock(M, 0.8 * U); rk.position.set(-2.5 * U, 0, 2.2 * U); h.add(rk);
      } else if (style === 'dome') { // lathe adobe dome, band rings, vigas, shuttered windows
        h.add(mesh(new THREE.CylinderGeometry(2.95 * U, 3.1 * U, 0.5 * U, 18), M.stone, 0, 0.25 * U, 0));
        h.add(mesh(lathe([[2.72 * U, 0], [2.66 * U, 0.55 * U], [2.34 * U, 1.25 * U], [1.72 * U, 1.95 * U], [0.92 * U, 2.42 * U], [0.26 * U, 2.66 * U]], 20), M.wall, 0, 0.42 * U, 0));
        [1.15, 1.95].forEach(function (yy) { h.add(mesh(new THREE.TorusGeometry((yy < 1.5 ? 2.52 : 1.95) * U, 0.07 * U, 6, 24).rotateX(Math.PI / 2), M.wallAlt, 0, yy * U, 0)); });
        for (var vi = 0; vi < 5; vi++) { var va = -0.7 + vi * 0.35; var vg = mesh(new THREE.CylinderGeometry(0.07 * U, 0.07 * U, 0.55 * U, 7).rotateX(Math.PI / 2), M.wood, Math.sin(va) * 2.15 * U, 2.05 * U, Math.cos(va) * 2.15 * U); vg.rotation.y = va; h.add(vg); }
        var dd = doorUnit(M, 0.95 * U, 1.65 * U); dd.position.set(0, 1.25 * U, 2.62 * U); h.add(dd);
        h.add(mesh(new THREE.CylinderGeometry(0.09 * U, 0.09 * U, 1.7 * U, 8).rotateZ(Math.PI / 2), M.wood, 0, 2.32 * U, 2.5 * U)); // lintel beam
        [-1, 1].forEach(function (s) {
          var wu = windowUnit(M, 0.66 * U, 0.56 * U); wu.position.set(s * 1.35 * U, 1.5 * U, 2.28 * U); wu.rotation.y = s * 0.32; h.add(wu);
          var sh = mesh(rbox(0.34 * U, 0.62 * U, 0.05 * U, 0.03 * U), M.accent, s * 1.78 * U, 1.5 * U, 2.14 * U); sh.rotation.y = s * 0.32; h.add(sh);
        });
        h.add(mesh(lathe([[0.3 * U, 0], [0.2 * U, 0.22 * U], [0.28 * U, 0.4 * U], [0.05 * U, 0.55 * U]], 10), M.metal, 0, 3.02 * U, 0)); // roof vent finial
        h.add(mesh(rbox(1.4 * U, 0.16 * U, 0.66 * U, 0.05 * U), M.stone, 0, 0.08 * U, 3.05 * U));
        var lf2 = lanternFixture(M, 1.4 * U); lf2.position.set(-1.95 * U, 0, 2.5 * U); h.add(lf2);
        var dt2 = tuft(M, 1.0 * U); dt2.position.set(2.4 * U, 0, 1.8 * U); h.add(dt2);
      } else if (style === 'terraced') { // stacked-slice terraces (slice-stack layering), stone stair, hip roof
        h.add(mesh(rbox(6.4 * U, 0.55 * U, 5.4 * U, 0.08 * U), M.stone, 0, 0.28 * U, 0));
        h.add(mesh(rbox(5.4 * U, 0.55 * U, 4.6 * U, 0.08 * U), M.wallShade, 0, 0.83 * U, 0));
        h.add(mesh(rbox(4.6 * U, 0.5 * U, 3.9 * U, 0.08 * U), M.stone, 0, 1.35 * U, 0));
        [0.56, 1.11, 1.6].forEach(function (yy, li) { h.add(mesh(rbox((6.4 - li) * U, 0.09 * U, 0.12 * U, 0.03 * U), M.trim, 0, yy * U, (2.7 - li * 0.4) * U)); }); // terrace band strips
        for (var si = 0; si < 4; si++) h.add(mesh(rbox(1.3 * U, 0.16 * U, 0.5 * U, 0.04 * U), M.stone, 0, (0.2 + si * 0.38) * U, (3.15 - si * 0.42) * U)); // front stair
        h.add(mesh(rbox(4.0 * U, 2.3 * U, 3.2 * U, 0.09 * U), M.wall, 0, 2.75 * U, 0));
        [-1.9, 1.9].forEach(function (px) { [-1.5, 1.5].forEach(function (pz) { h.add(mesh(rbox(0.28 * U, 2.3 * U, 0.28 * U, 0.05 * U), M.trim, px * U, 2.75 * U, pz * U)); }); });
        h.add(mesh(rbox(4.3 * U, 0.2 * U, 3.5 * U, 0.05 * U), M.trim, 0, 3.95 * U, 0)); // cornice
        var hr = hipRoof(M, 4.0 * U, 3.2 * U, 1.5 * U); hr.position.set(0, 4.05 * U, 0); h.add(hr);
        var td = doorUnit(M, 0.9 * U, 1.6 * U); td.position.set(0, 2.4 * U, 1.66 * U); h.add(td);
        [-1.25, 1.25].forEach(function (px) { var wu = windowUnit(M, 0.7 * U, 0.62 * U); wu.position.set(px * U, 3.0 * U, 1.66 * U); h.add(wu); });
        var sw = windowUnit(M, 0.62 * U, 0.55 * U); sw.position.set(2.06 * U, 3.0 * U, 0); sw.rotation.y = Math.PI / 2; h.add(sw);
        var lf3 = lanternFixture(M, 1.3 * U); lf3.position.set(1.15 * U, 1.6 * U, 1.9 * U); h.add(lf3);
        var rk3 = rock(M, 0.9 * U); rk3.position.set(-2.7 * U, 0, 2.3 * U); h.add(rk3);
      } else { // classic kit: plinth, piers, bays, cornice, gable roof, porch
        h.add(mesh(rbox(5.0 * U, 0.5 * U, 4.0 * U, 0.08 * U), M.stone, 0, 0.25 * U, 0));
        h.add(mesh(rbox(4.6 * U, 2.6 * U, 3.6 * U, 0.09 * U), M.wall, 0, 1.8 * U, 0));
        [-2.2, 2.2].forEach(function (px) { [-1.7, 1.7].forEach(function (pz) { h.add(mesh(rbox(0.3 * U, 2.6 * U, 0.3 * U, 0.05 * U), M.trim, px * U, 1.8 * U, pz * U)); }); });
        h.add(mesh(rbox(4.85 * U, 0.22 * U, 3.85 * U, 0.05 * U), M.wallAlt, 0, 3.02 * U, 0)); // wall band
        h.add(mesh(rbox(5.0 * U, 0.16 * U, 4.0 * U, 0.05 * U), M.trim, 0, 3.2 * U, 0)); // cornice
        var gr = gableRoof(M, 4.6 * U, 3.6 * U, 1.7 * U); gr.position.set(0, 3.28 * U, 0); h.add(gr);
        var cd = doorUnit(M, 0.92 * U, 1.7 * U); cd.position.set(0, 1.35 * U, 1.86 * U); h.add(cd);
        [-1.45, 1.45].forEach(function (px) { var wu = windowUnit(M, 0.74 * U, 0.66 * U); wu.position.set(px * U, 1.95 * U, 1.86 * U); h.add(wu); });
        [-1, 1].forEach(function (s) { var wu = windowUnit(M, 0.66 * U, 0.58 * U); wu.position.set(s * 2.36 * U, 1.95 * U, 0); wu.rotation.y = s * Math.PI / 2; h.add(wu); });
        var ch2 = chimney(M, 1.5 * U); ch2.position.set(1.4 * U, 4.1 * U, -0.8 * U); h.add(ch2);
        [-0.85, 0.85].forEach(function (px) { h.add(mesh(postGeo(0.1 * U, 1.9 * U), M.trim, px * U, 0.1 * U, 2.45 * U)); }); // porch posts
        var awn = mesh(rbox(2.3 * U, 0.1 * U, 1.0 * U, 0.04 * U), M.roofShade, 0, 2.15 * U, 2.3 * U); awn.rotation.x = 0.28; h.add(awn);
        h.add(mesh(rbox(1.4 * U, 0.16 * U, 0.6 * U, 0.05 * U), M.stone, 0, 0.08 * U, 2.5 * U));
        var lf4 = lanternFixture(M, 1.4 * U); lf4.position.set(-1.9 * U, 0, 2.3 * U); h.add(lf4);
        var tf4 = tuft(M, 1.0 * U); tf4.position.set(2.5 * U, 0, 1.9 * U); h.add(tf4);
      }
      g.add(h); counts.huts++;
    }

    // reference-inspired accents, our own builds. Glyph rings are sacred geometry (concentric rings +
    // seed-of-life circles), never occult runes — standing direction.
    function accents(sb, c, pts) {
      (sb.accents || []).forEach(function (kind) {
        counts.accents++;
        var gy = hAt(c.x, c.z);
        if (kind === 'bridges' && pts.length >= 3) { // plank decks on stringers, lathe posts, twin rails
          var BM = themeMats('classic');
          [[0, 1], [1, 2]].forEach(function (pair) {
            var a = pts[pair[0]], b = pts[pair[1]], len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(3, Math.floor(len / (1.3 * U)));
            var yawB = Math.atan2(b.x - a.x, b.z - a.z), mx = c.x + (a.x + b.x) / 2, mz = c.z + (a.z + b.z) / 2, my = hAt(mx, mz);
            for (var i = 0; i <= n; i++) {
              var t = i / n, x = c.x + a.x + (b.x - a.x) * t, z = c.z + a.z + (b.z - a.z) * t;
              g.add(mesh(rbox(1.6 * U, 0.15 * U, 0.95 * U, 0.04 * U), BM.wood, x, hAt(x, z) + 3.1 * U, z, yawB + Math.PI / 2));
            }
            [-0.72, 0.72].forEach(function (side) {
              var ox = Math.cos(yawB) * side * U, oz = -Math.sin(yawB) * side * U;
              var str = mesh(rbox(0.16 * U, 0.3 * U, len, 0.04 * U), BM.trim, mx + ox, my + 2.9 * U, mz + oz, yawB); g.add(str);
              [3.95, 3.5].forEach(function (ry) { g.add(mesh(rbox(0.09 * U, 0.09 * U, len, 0.03 * U), BM.wood, mx + ox, my + ry * U, mz + oz, yawB)); });
              [0.06, 0.5, 0.94].forEach(function (t2) { g.add(mesh(postGeo(0.08 * U, 1.05 * U), BM.trim, c.x + a.x + (b.x - a.x) * t2 + ox, hAt(c.x + a.x + (b.x - a.x) * t2, c.z + a.z + (b.z - a.z) * t2) + 3.1 * U, c.z + a.z + (b.z - a.z) * t2 + oz)); });
            });
            counts.bridges++;
          });
        } else if (kind === 'paths') { // edged stepping stones with a lantern at the far end
          var PM = themeMats(sb.village ? sb.village.style : 'classic');
          pathStones(PM, c.x, c.z, c.x + Math.cos(sb.bearing + Math.PI) * 92, c.z + Math.sin(sb.bearing + Math.PI) * 92, 10);
          var lx = c.x + Math.cos(sb.bearing + Math.PI) * 96, lz = c.z + Math.sin(sb.bearing + Math.PI) * 96;
          var plf = lanternFixture(PM, 1.6 * U); plf.position.set(lx, hAt(lx, lz), lz); g.add(plf);
        } else if (kind === 'ringgarden') { // glow rings with stemmed blooms and stone edging
          var GM = themeMats('meadow');
          [20, 34, 48].forEach(function (r, ri) {
            g.add(mesh(new THREE.RingGeometry(r - 1.6, r, 40).rotateX(-Math.PI / 2), glow(ri === 1 ? 0xffd94a : sb.accent, 0.8), c.x, gy + 0.6, c.z));
            for (var i = 0; i < 8; i++) {
              var a = i / 8 * Math.PI * 2 + ri, fx = c.x + Math.cos(a) * r, fz = c.z + Math.sin(a) * r;
              g.add(mesh(new THREE.CylinderGeometry(0.04 * U, 0.05 * U, 0.9 * U, 5), GM.roof, fx, gy + 0.95 * U, fz));
              g.add(mesh(new THREE.SphereGeometry(0.32 * U, 9, 7), glow(ri === 1 ? 0xff9ad5 : 0xffffff, 1.3), fx, gy + 1.45 * U, fz));
              var rk = rock(GM, 0.4 * U); rk.position.set(c.x + Math.cos(a + 0.4) * (r + 2.2), gy + 0.4, c.z + Math.sin(a + 0.4) * (r + 2.2)); g.add(rk);
            }
          });
        } else if (kind === 'lavacracks') {
          pts.slice(0, 8).forEach(function (p) {
            for (var i = 0; i < 3; i++) {
              var a = p.yaw + i * 2.1, x = c.x + p.x + Math.cos(a) * 3.4 * U, z = c.z + p.z + Math.sin(a) * 3.4 * U;
              g.add(mesh(new THREE.BoxGeometry(6.5 * U, 0.12 * U, 0.32 * U), glow(0xff6a1a, 1.8), x, hAt(x, z) + 0.55, z, -a));
              g.add(mesh(new THREE.BoxGeometry(3.2 * U, 0.1 * U, 0.2 * U), glow(0xffa03a, 1.4), x + Math.cos(a + 0.8) * 2 * U, hAt(x, z) + 0.56, z + Math.sin(a + 0.8) * 2 * U, -a + 0.8));
            }
          });
        } else if (kind === 'aurora') {
          [[70, 0x54e0c8, 55], [95, 0x9b7bff, 75], [120, 0x54e0c8, 95]].forEach(function (r) {
            var arc = mesh(new THREE.TorusGeometry(r[0], 1.1, 8, 40, 2.3), new THREE.MeshBasicMaterial({ color: r[1], transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), c.x, gy + r[2], c.z);
            arc.rotation.set(0.5, 0.4, 0.2); g.add(arc);
          });
        } else if (kind === 'glyphrings') { // sacred geometry: concentric + seed-of-life rings, marker stones
          var QM = themeMats('darkvault');
          g.add(mesh(new THREE.RingGeometry(9.4, 10, 40).rotateX(-Math.PI / 2), glow(sb.accent, 1.2), c.x, gy + 0.6, c.z));
          for (var i = 0; i < 6; i++) {
            var a = i / 6 * Math.PI * 2;
            g.add(mesh(new THREE.RingGeometry(3.4, 3.9, 24).rotateX(-Math.PI / 2), glow(sb.accent, 1.0), c.x + Math.cos(a) * 10, gy + 0.6, c.z + Math.sin(a) * 10));
            var ms = mesh(rbox(0.5 * U, 1.1 * U, 0.4 * U, 0.06 * U), QM.stone, c.x + Math.cos(a) * 14.5, gy + 0.9 * U, c.z + Math.sin(a) * 14.5, -a); g.add(ms);
          }
          counts.rings++;
        } else if (kind === 'stonering') { // bevelled standing stones with cap stones and base ring
          var SM = themeMats('darkvault');
          for (var i = 0; i < 9; i++) {
            var a = i / 9 * Math.PI * 2, x = c.x + Math.cos(a) * 34, z = c.z + Math.sin(a) * 34;
            var stone = mesh(rbox(1.6 * U, 5.2 * U, 1.0 * U, 0.12 * U), SM.stone, x, hAt(x, z) + 2.5 * U, z, -a); stone.rotation.z = (i % 3 - 1) * 0.04; g.add(stone);
            g.add(mesh(rbox(1.85 * U, 0.4 * U, 1.2 * U, 0.06 * U), SM.stoneSmooth, x, hAt(x, z) + 5.2 * U, z, -a));
            var bk = rock(SM, 0.6 * U); bk.position.set(x + Math.cos(a) * 1.6 * U, hAt(x, z) + 0.3, z + Math.sin(a) * 1.6 * U); g.add(bk);
          }
          var ring = mesh(new THREE.TorusGeometry(7 * U, 0.35 * U, 10, 36), glow(sb.accent, 1.4), c.x, gy + 7.5 * U, c.z); g.add(ring);
          g.add(mesh(new THREE.TorusGeometry(5.2 * U, 0.16 * U, 8, 30), glow(sb.accent, 1.0), c.x, gy + 7.5 * U, c.z));
          counts.rings++;
        }
      });
    }

    function signpost(sb, x, z) {
      var y = hAt(x, z), sp = new THREE.Group(); sp.position.set(x, y, z);
      var M = themeMats(sb.village ? sb.village.style : 'classic');
      sp.add(mesh(postGeo(0.11 * U, 2.5 * U), M.trim, 0, 0, 0));
      sp.add(mesh(rbox(2.7 * U, 0.78 * U, 0.14 * U, 0.05 * U), M.wood, 0, 2.25 * U, 0));
      sp.add(mesh(rbox(2.85 * U, 0.1 * U, 0.2 * U, 0.04 * U), M.trim, 0, 2.68 * U, 0));
      sp.add(mesh(rbox(2.85 * U, 0.1 * U, 0.2 * U, 0.04 * U), M.trim, 0, 1.82 * U, 0));
      sp.add(mesh(new THREE.SphereGeometry(0.13 * U, 9, 7), M.metal, 0, 2.85 * U, 0));
      sp.add(mesh(new THREE.SphereGeometry(0.11 * U, 8, 6), M.glass, 1.25 * U, 1.95 * U, 0.16 * U)); // hanging lantern glow
      sp.add(mesh(new THREE.ConeGeometry(0.2 * U, 0.16 * U, 7), M.metal, 1.25 * U, 2.1 * U, 0.16 * U));
      if (typeof document !== 'undefined' && document.createElement) {
        var cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
        var ctx = cv.getContext('2d'); ctx.fillStyle = '#6d5638'; ctx.fillRect(0, 0, 512, 128);
        ctx.fillStyle = '#ffe9b0'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(sb.village.name, 256, 66);
        var tex = new THREE.CanvasTexture(cv);
        var face = new THREE.Mesh(new THREE.PlaneGeometry(2.55 * U, 0.64 * U), new THREE.MeshBasicMaterial({ map: tex }));
        face.position.set(0, 2.25 * U, 0.09 * U); sp.add(face);
      }
      g.add(sp);
    }

    // station anchor builds (our own builds from the station references): smelter + rail loop at Forge,
    // pier + boat at Harbor, intel post + forest gate at Darkvault, platform at Suburb, training yard at Meadowfields.
    function stationAnchor(sa) {
      var st = stationOf(layout, sa.station); if (!st) return;
      var x = st.pos[0], z = st.pos[1], y = hAt(x, z), grp = new THREE.Group(); grp.position.set(x, y, z); grp.name = 'station-anchor-' + sa.station;
      var M = themeMats(sa.build);
      if (sa.build === 'forge') { // smelter hall: piers, arched furnace mouth, banded stack; workshop; sleepered rail loop
        grp.add(mesh(rbox(5.4 * U, 0.5 * U, 4.4 * U, 0.08 * U), M.stone, -4 * U, 0.25 * U, 0));
        grp.add(mesh(rbox(5 * U, 3.4 * U, 4 * U, 0.09 * U), M.wall, -4 * U, 2.2 * U, 0));
        [-6.4, -1.6].forEach(function (px) { [-1.9, 1.9].forEach(function (pz) { grp.add(mesh(rbox(0.32 * U, 3.4 * U, 0.32 * U, 0.05 * U), M.trim, px * U, 2.2 * U, pz * U)); }); });
        grp.add(mesh(rbox(5.3 * U, 0.2 * U, 4.3 * U, 0.05 * U), M.trim, -4 * U, 3.95 * U, 0)); // cornice
        grp.add(mesh(rbox(5.5 * U, 0.16 * U, 4.5 * U, 0.05 * U), M.roofShade, -4 * U, 4.12 * U, 0)); // roof slab
        grp.add(mesh(new THREE.TorusGeometry(0.95 * U, 0.14 * U, 8, 18, Math.PI), M.stone, -4 * U, 1.75 * U, 2.06 * U)); // furnace arch
        grp.add(mesh(rbox(1.7 * U, 1.75 * U, 0.14 * U, 0.05 * U), M.dark, -4 * U, 1.35 * U, 2.04 * U));
        grp.add(mesh(rbox(1.3 * U, 0.9 * U, 0.1 * U, 0.04 * U), glow(0xff6a1a, 2.0), -4 * U, 1.0 * U, 2.1 * U));
        grp.add(mesh(new THREE.CylinderGeometry(0.55 * U, 0.78 * U, 3.6 * U, 10), M.trim, -5.6 * U, 5.6 * U, -0.6 * U)); // stack
        [4.6, 6.2].forEach(function (yy) { grp.add(mesh(new THREE.TorusGeometry(0.66 * U, 0.05 * U, 6, 14).rotateX(Math.PI / 2), M.metal, -5.6 * U, yy * U, -0.6 * U)); });
        grp.add(mesh(new THREE.CylinderGeometry(0.72 * U, 0.6 * U, 0.3 * U, 10), M.stone, -5.6 * U, 7.5 * U, -0.6 * U));
        var fw = windowUnit(M, 0.7 * U, 0.6 * U); fw.position.set(-2.2 * U, 2.8 * U, 2.06 * U); grp.add(fw);
        // workshop: timber posts, gable roof, bench + anvil
        [[1.6, -3.4], [5.4, -3.4], [1.6, -0.6], [5.4, -0.6]].forEach(function (o) { grp.add(mesh(postGeo(0.11 * U, 2.4 * U), M.trim, o[0] * U, 0, o[1] * U)); });
        grp.add(mesh(rbox(4.4 * U, 2.2 * U, 3.2 * U, 0.08 * U), M.wallAlt, 3.5 * U, 1.35 * U, -2 * U));
        var wgr = gableRoof(M, 4.4 * U, 3.2 * U, 1.3 * U); wgr.position.set(3.5 * U, 2.5 * U, -2 * U); grp.add(wgr);
        var wd = doorUnit(M, 0.9 * U, 1.6 * U); wd.position.set(3.5 * U, 1.05 * U, -0.34 * U); grp.add(wd);
        grp.add(mesh(rbox(1.8 * U, 0.14 * U, 0.7 * U, 0.04 * U), M.wood, 5.6 * U, 0.85 * U, 0.6 * U)); // bench
        grp.add(mesh(rbox(0.9 * U, 0.34 * U, 0.4 * U, 0.05 * U), M.metal, 5.6 * U, 1.1 * U, 0.6 * U)); // anvil
        // rail loop with sleepers
        grp.add(mesh(new THREE.TorusGeometry(9 * U, 0.16 * U, 8, 40).rotateX(Math.PI / 2), M.metal, 2 * U, 0.4 * U, 3.4 * U));
        grp.add(mesh(new THREE.TorusGeometry(8.2 * U, 0.13 * U, 8, 40).rotateX(Math.PI / 2), M.metal, 2 * U, 0.4 * U, 3.4 * U));
        for (var sli = 0; sli < 14; sli++) { var sa2 = sli / 14 * Math.PI * 2; grp.add(mesh(rbox(1.5 * U, 0.1 * U, 0.4 * U, 0.03 * U), M.wood, 2 * U + Math.cos(sa2) * 8.6 * U, 0.28 * U, 3.4 * U + Math.sin(sa2) * 8.6 * U, -sa2)); }
        var flf = lanternFixture(M, 1.7 * U); flf.position.set(-0.8 * U, 0, 2.6 * U); grp.add(flf);
      } else if (sa.build === 'harbor') { // plank pier on posts, crates/barrels, detailed boat, bollards
        for (var i = 0; i < 6; i++) {
          grp.add(mesh(rbox(2.2 * U, 0.2 * U, 1.05 * U, 0.04 * U), i % 2 ? M.wood : M.wallAlt, i * 2.3 * U - 4 * U, 0.75 * U, 3 * U));
          grp.add(mesh(new THREE.CylinderGeometry(0.11 * U, 0.13 * U, 1.6 * U, 7), M.trim, i * 2.3 * U - 4 * U, 0.1 * U, 2.55 * U));
          grp.add(mesh(new THREE.CylinderGeometry(0.11 * U, 0.13 * U, 1.6 * U, 7), M.trim, i * 2.3 * U - 4 * U, 0.1 * U, 3.45 * U));
        }
        grp.add(mesh(rbox(13.5 * U, 0.14 * U, 0.18 * U, 0.04 * U), M.trim, 1.7 * U, 0.62 * U, 2.5 * U));
        var cr1 = crate(M, 1.3 * U); cr1.position.set(-4.5 * U, 0, -1 * U); grp.add(cr1);
        var cr2 = crate(M, 1.0 * U); cr2.position.set(-3.1 * U, 0, -1.3 * U); cr2.rotation.y = 0.4; grp.add(cr2);
        var cr3 = crate(M, 0.9 * U); cr3.position.set(-4.4 * U, 1.15 * U, -1 * U); cr3.rotation.y = -0.3; grp.add(cr3);
        var br1 = barrel(M, 1.1 * U); br1.position.set(-1.6 * U, 0, -1.1 * U); grp.add(br1);
        var br2 = barrel(M, 0.95 * U); br2.position.set(-0.6 * U, 0, -1.5 * U); grp.add(br2);
        // boat: tapered hull, gunwale, benches, mast + sail + boom
        var hull = mesh(rbox(5 * U, 1.1 * U, 1.8 * U, 0.18 * U), M.wood, 3 * U, 0.55 * U, 5.6 * U); grp.add(hull);
        var bow = mesh(new THREE.ConeGeometry(0.92 * U, 1.7 * U, 4), M.wood, 6.2 * U, 0.55 * U, 5.6 * U); bow.rotation.z = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.62); grp.add(bow);
        grp.add(mesh(rbox(5.2 * U, 0.14 * U, 2.0 * U, 0.05 * U), M.trim, 3 * U, 1.14 * U, 5.6 * U));
        [1.8, 3.2].forEach(function (px) { grp.add(mesh(rbox(0.5 * U, 0.1 * U, 1.5 * U, 0.03 * U), M.wallAlt, px * U, 0.95 * U, 5.6 * U)); });
        grp.add(mesh(postGeo(0.09 * U, 4.4 * U), M.trim, 3 * U, 0.9 * U, 5.6 * U));
        grp.add(mesh(new THREE.BoxGeometry(0.07 * U, 2.3 * U, 1.7 * U), std(0xe8e2d0, { roughness: 0.85, metalness: 0 }), 3 * U, 3.6 * U, 6.05 * U));
        grp.add(mesh(new THREE.CylinderGeometry(0.05 * U, 0.05 * U, 1.9 * U, 6).rotateX(Math.PI / 2), M.trim, 3 * U, 2.5 * U, 6.05 * U));
        [-2, 4.5].forEach(function (px) { grp.add(mesh(postGeo(0.14 * U, 0.8 * U), M.metal, px * U, 0.8 * U, 2.6 * U)); }); // bollards
        var hlf = lanternFixture(M, 1.7 * U); hlf.position.set(-5.2 * U, 0, 1.6 * U); grp.add(hlf);
      } else if (sa.build === 'darkvault') { // intel tower with battlements, railed yard, forest gate with lantern
        grp.add(mesh(rbox(2.6 * U, 0.5 * U, 2.6 * U, 0.07 * U), M.stone, -3.5 * U, 0.25 * U, 0));
        grp.add(mesh(new THREE.CylinderGeometry(1.05 * U, 1.3 * U, 5.2 * U, 8), M.wall, -3.5 * U, 3.1 * U, 0));
        grp.add(mesh(new THREE.CylinderGeometry(1.35 * U, 1.35 * U, 0.3 * U, 8), M.trim, -3.5 * U, 5.85 * U, 0));
        for (var bi = 0; bi < 8; bi++) { var ba = bi / 8 * Math.PI * 2; grp.add(mesh(rbox(0.34 * U, 0.5 * U, 0.2 * U, 0.04 * U), M.stone, -3.5 * U + Math.cos(ba) * 1.22 * U, 6.25 * U, Math.sin(ba) * 1.22 * U, -ba)); }
        grp.add(mesh(new THREE.ConeGeometry(1.5 * U, 1.3 * U, 8), M.roof, -3.5 * U, 7.15 * U, 0));
        grp.add(mesh(lathe([[0.12 * U, 0], [0.05 * U, 0.16 * U], [0.1 * U, 0.26 * U], [0.02 * U, 0.38 * U]], 8), M.metal, -3.5 * U, 7.8 * U, 0));
        var dw = windowUnit(M, 0.55 * U, 0.7 * U); dw.position.set(-3.5 * U, 4.3 * U, 1.18 * U); grp.add(dw);
        var dd2 = doorUnit(M, 0.85 * U, 1.55 * U); dd2.position.set(-3.5 * U, 1.05 * U, 1.24 * U); grp.add(dd2);
        // guardian yard: posts + twin rails
        var yardPosts = [];
        for (var yi = 0; yi < 5; yi++) { var yx = -1 * U + yi * 1.4 * U; yardPosts.push(yx); grp.add(mesh(postGeo(0.09 * U, 1.5 * U), M.trim, yx, 0, 3.4 * U)); }
        [1.25, 0.7].forEach(function (ry) { grp.add(mesh(rbox(5.9 * U, 0.09 * U, 0.09 * U, 0.03 * U), M.wood, 1.8 * U, ry * U, 3.4 * U)); });
        // forest gate: twin stone posts, lintel, hanging lantern, banner
        [-1.6, 1.6].forEach(function (pz) { grp.add(mesh(rbox(0.7 * U, 4.6 * U, 0.7 * U, 0.08 * U), M.stone, 4 * U, 2.3 * U, pz * U)); grp.add(mesh(rbox(0.9 * U, 0.24 * U, 0.9 * U, 0.05 * U), M.stoneSmooth, 4 * U, 4.72 * U, pz * U)); });
        grp.add(mesh(rbox(0.8 * U, 0.6 * U, 4.4 * U, 0.07 * U), M.stoneSmooth, 4 * U, 5.0 * U, 0));
        grp.add(mesh(new THREE.SphereGeometry(0.16 * U, 9, 7), M.glass, 4 * U, 4.45 * U, 0));
        grp.add(mesh(new THREE.BoxGeometry(0.06 * U, 1.3 * U, 0.9 * U), std(THEMES.darkvault.accent, { roughness: 0.85, metalness: 0 }), 4.45 * U, 3.6 * U, -1.6 * U));
        var rk = rock(M, 0.8 * U); rk.position.set(1.5 * U, 0, -2.5 * U); grp.add(rk);
      } else if (sa.build === 'suburb') { // platform + canopy + benches + sign; ticket buildings with bays
        grp.add(mesh(rbox(11 * U, 0.5 * U, 3 * U, 0.07 * U), M.stone, 0, 0.5 * U, 2.5 * U));
        grp.add(mesh(rbox(11 * U, 0.08 * U, 0.3 * U, 0.03 * U), M.accent, 0, 0.78 * U, 1.25 * U)); // platform edge strip
        grp.add(mesh(rbox(11 * U, 0.2 * U, 3.5 * U, 0.06 * U), M.roof, 0, 3.7 * U, 2.5 * U));
        grp.add(mesh(rbox(11.2 * U, 0.12 * U, 3.7 * U, 0.04 * U), M.trim, 0, 3.56 * U, 2.5 * U));
        [-4.4, -1.5, 1.5, 4.4].forEach(function (px) { grp.add(mesh(postGeo(0.11 * U, 2.9 * U), M.metal, px * U, 0.75 * U, 2.5 * U)); });
        [-2.8, 2.8].forEach(function (px) { // benches: slats + legs
          [0, 0.16, 0.32].forEach(function (dz) { grp.add(mesh(rbox(1.9 * U, 0.07 * U, 0.13 * U, 0.03 * U), M.wood, px * U, 1.15 * U, (2.9 + dz) * U)); });
          [-0.8, 0.8].forEach(function (lx) { grp.add(mesh(rbox(0.1 * U, 0.4 * U, 0.4 * U, 0.03 * U), M.metal, (px + lx) * U, 0.95 * U, 3.05 * U)); });
        });
        grp.add(mesh(rbox(2.2 * U, 0.55 * U, 0.1 * U, 0.04 * U), M.trim, 0, 3.15 * U, 1.05 * U)); // hanging sign board
        grp.add(mesh(new THREE.BoxGeometry(1.9 * U, 0.34 * U, 0.05 * U), M.glass, 0, 3.15 * U, 1.12 * U));
        // ticket building
        grp.add(mesh(rbox(3.8 * U, 0.4 * U, 3.4 * U, 0.06 * U), M.stone, -3 * U, 0.2 * U, -2.5 * U));
        grp.add(mesh(rbox(3.4 * U, 2.6 * U, 3 * U, 0.08 * U), M.wall, -3 * U, 1.7 * U, -2.5 * U));
        grp.add(mesh(rbox(3.7 * U, 0.18 * U, 3.3 * U, 0.05 * U), M.trim, -3 * U, 3.05 * U, -2.5 * U));
        var sgr = gableRoof(M, 3.4 * U, 3 * U, 1.1 * U); sgr.position.set(-3 * U, 3.14 * U, -2.5 * U); grp.add(sgr);
        var sd = doorUnit(M, 0.9 * U, 1.65 * U); sd.position.set(-3.9 * U, 1.2 * U, -0.94 * U); grp.add(sd);
        var sw2 = windowUnit(M, 0.85 * U, 0.7 * U); sw2.position.set(-2.0 * U, 1.95 * U, -0.94 * U); grp.add(sw2);
        // shelter building
        grp.add(mesh(rbox(3.0 * U, 0.35 * U, 2.8 * U, 0.06 * U), M.stone, 2.8 * U, 0.18 * U, -2.5 * U));
        grp.add(mesh(rbox(2.8 * U, 2.2 * U, 2.6 * U, 0.08 * U), M.wallAlt, 2.8 * U, 1.45 * U, -2.5 * U));
        var shr = hipRoof(M, 2.8 * U, 2.6 * U, 1.0 * U); shr.position.set(2.8 * U, 2.55 * U, -2.5 * U); grp.add(shr);
        var sw3 = windowUnit(M, 0.8 * U, 0.65 * U); sw3.position.set(2.8 * U, 1.7 * U, -1.14 * U); grp.add(sw3);
        var slf = lanternFixture(M, 1.6 * U); slf.position.set(5.2 * U, 0, 0.4 * U); grp.add(slf);
      } else if (sa.build === 'meadow') { // training ring with dummies + fence; housing hut (classic kit, smaller)
        grp.add(mesh(new THREE.RingGeometry(4.3 * U, 5.1 * U, 30).rotateX(-Math.PI / 2), glow(0x9fe870, 0.85), 3 * U, 0.55, 2 * U));
        grp.add(mesh(new THREE.TorusGeometry(4.7 * U, 0.07 * U, 6, 30).rotateX(Math.PI / 2), M.trim, 3 * U, 0.6, 2 * U));
        [-1.5, 0, 1.5].forEach(function (px) { // practice dummies: post, crossbar, straw head, base
          grp.add(mesh(new THREE.CylinderGeometry(0.55 * U, 0.7 * U, 0.25 * U, 9), M.stone, (3 + px) * U, 0.12 * U, 2 * U));
          grp.add(mesh(postGeo(0.13 * U, 2 * U), M.wood, (3 + px) * U, 0.2 * U, 2 * U));
          grp.add(mesh(new THREE.CylinderGeometry(0.06 * U, 0.06 * U, 1.3 * U, 6).rotateZ(Math.PI / 2), M.trim, (3 + px) * U, 1.7 * U, 2 * U));
          grp.add(mesh(new THREE.SphereGeometry(0.42 * U, 10, 8), std(0xc9a35c, { roughness: 0.95, metalness: 0, flatShading: true }), (3 + px) * U, 2.35 * U, 2 * U));
        });
        grp.add(mesh(rbox(3.9 * U, 0.45 * U, 3.3 * U, 0.07 * U), M.stone, -3.5 * U, 0.22 * U, -2 * U));
        grp.add(mesh(rbox(3.6 * U, 2.2 * U, 3 * U, 0.08 * U), M.wall, -3.5 * U, 1.55 * U, -2 * U));
        [-5.2, -1.8].forEach(function (px) { [-3.4, -0.6].forEach(function (pz) { grp.add(mesh(rbox(0.26 * U, 2.2 * U, 0.26 * U, 0.05 * U), M.trim, px * U, 1.55 * U, pz * U)); }); });
        grp.add(mesh(rbox(3.9 * U, 0.16 * U, 3.3 * U, 0.05 * U), M.trim, -3.5 * U, 2.7 * U, -2 * U));
        var mgr = gableRoof(M, 3.6 * U, 3 * U, 1.4 * U); mgr.position.set(-3.5 * U, 2.78 * U, -2 * U); grp.add(mgr);
        var md = doorUnit(M, 0.88 * U, 1.6 * U); md.position.set(-3.5 * U, 1.2 * U, -0.44 * U); grp.add(md);
        [-4.5, -2.5].forEach(function (px) { var mw = windowUnit(M, 0.66 * U, 0.58 * U); mw.position.set(px * U, 1.8 * U, -0.44 * U); grp.add(mw); });
        var mlf = lanternFixture(M, 1.5 * U); mlf.position.set(-0.9 * U, 0, 0.2 * U); grp.add(mlf);
        var mtf = tuft(M, 1.1 * U); mtf.position.set(-5.6 * U, 0, 0.6 * U); grp.add(mtf);
      }
      g.add(grp); counts.stationAnchors++;
      if (o.botBodies && o.botBodies.build) {
        var bot = o.botBodies.build(THREE, sa.npc.kind, { eye: 0xffc46a, accent: 0xffc46a });
        bot.root.position.set(x + 2 * U, hAt(x + 2 * U, z), z); bot.root.scale.setScalar(U); bot.root.rotation.y = Math.PI;
        bot.root.name = 'npc-station-' + sa.station + '-' + sa.npc.role;
        if (bot.setExpression) bot.setExpression('happy');
        g.add(bot.root); bots.push({ bot: bot, baseY: bot.root.position.y, phase: counts.stationAnchors * 1.3 });
        counts.npcs++;
      }
    }

    function rimNoise(sb, a) { var seed = sb.id.length * 1.37; return Math.sin(a * 3 + seed) * 0.02 + Math.sin(a * 7 + seed * 1.7) * 0.014 + Math.sin(a * 13 + seed * 0.6) * 0.008; }
    function conformPatch(geo, sb, c, gy, maxR, lift) {
      var pos = geo && geo.attributes && geo.attributes.position;
      if (!pos || !pos.array || !pos.getX) return geo;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z);
        if (r > 0.01) { var a = Math.atan2(z, x), t = Math.min(1, r / maxR), w = t * t * (3 - 2 * t), sc = 1 + rimNoise(sb, a) * w; x *= sc; z *= sc; pos.setX(i, x); pos.setZ(i, z); }
        pos.setY(i, hAt(c.x + x, c.z + z) - gy + lift);
      }
      pos.needsUpdate = true;
      if (geo.computeVertexNormals) geo.computeVertexNormals();
      if (geo.computeBoundingSphere) geo.computeBoundingSphere();
      return geo;
    }
    function groundPatch(sb, c, gy) { // 2026-12-02 ground rework: one polar-grid tint mesh, conformed at every vertex (the old 6 flat ring bands chorded across slopes and stepped visibly); vertex alpha feathers with angular noise so the rim dissolves instead of reading as a disc
      var opScale = sb.id === 'mistfen' ? 1.35 : 1;
      var NA = 96, NR = 14, R = sb.radius;
      var pos = [], col = [], alp = [], idx = [];
      var baseCol = new THREE.Color(sb.ground);
      var rnd = mulberry(900 + sb.id.length * 31), cellNoise = [];
      for (var ci = 0; ci < 24; ci++) cellNoise.push(rnd());
      for (var ri = 0; ri <= NR; ri++) {
        var tt = ri / NR;
        for (var ai = 0; ai <= NA; ai++) {
          var a = ai / NA * Math.PI * 2;
          var r = R * tt * (1 + rimNoise(sb, a) * tt * tt);
          var x = Math.cos(a) * r, z = Math.sin(a) * r;
          pos.push(x, hAt(c.x + x, c.z + z) - gy + 0.3, z);
          var nz = cellNoise[Math.floor(ai / NA * 24) % 24];
          var feather = Math.pow(1 - tt, 1.6);
          alp.push(Math.min(0.72, (0.08 + 0.5 * feather) * opScale) * (0.75 + 0.25 * nz));
          var shade = 0.9 + 0.2 * nz;
          col.push(baseCol.r * shade, baseCol.g * shade, baseCol.b * shade);
        }
      }
      for (var rj = 0; rj < NR; rj++) for (var aj = 0; aj < NA; aj++) {
        var v0 = rj * (NA + 1) + aj, v1 = v0 + 1, v2 = v0 + NA + 1, v3 = v2 + 1;
        idx.push(v0, v1, v2, v1, v3, v2);
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alp, 1));
      geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
      var mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      mat.onBeforeCompile = function (sh) {
        sh.vertexShader = 'attribute float aAlpha; varying float vPatchA;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPatchA = aAlpha;');
        sh.fragmentShader = 'varying float vPatchA;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vPatchA;');
      };
      mat.customProgramCacheKey = function () { return 'subbiome-groundpatch-v2'; };
      var m = mesh(geo, mat, c.x, gy, c.z); m.renderOrder = 1; g.add(m);
    }
    function mistfenWet(sb, c, pts) { // low mist veils + extra wet sheen pools so Mistfen reads wet at frame range
      var mistMat = new THREE.MeshBasicMaterial({ color: 0xeafff8, transparent: true, opacity: 0.26, depthWrite: false });
      var mrnd = mulberry(4242);
      for (var mi = 0; mi < 10; mi++) {
        var ma = mrnd() * Math.PI * 2, mr = 30 + Math.sqrt(mrnd()) * sb.radius * 0.62;
        var mx = c.x + Math.cos(ma) * mr, mz = c.z + Math.sin(ma) * mr;
        var mist = mesh(new THREE.SphereGeometry(9 + mrnd() * 7, 10, 6), mistMat, mx, hAt(mx, mz) + 1.1 * U, mz);
        mist.scale.set(1.8, 0.26, 1); mist.rotation.y = ma; mist.renderOrder = 6; g.add(mist);
      }
      [5, 17, 29, 41, 53].forEach(function (pi, k) { // pool-anchored veils: mist sits visibly over reed water
        var p = pts[pi]; if (!p) return;
        var px = c.x + p.x, pz = c.z + p.z;
        var veil = mesh(new THREE.SphereGeometry(10 + k, 10, 6), mistMat, px, hAt(px, pz) + 1.0 * U, pz);
        veil.scale.set(1.9, 0.25, 1); veil.rotation.y = k * 0.8; veil.renderOrder = 7; g.add(veil);
      });
      [3, 11, 19, 27, 35, 43].forEach(function (pi, k) {
        var p = pts[pi]; if (!p) return;
        var px = c.x + p.x + 6, pz = c.z + p.z - 4;
        var sheen = mesh(new THREE.CircleGeometry(6 + k, 16).rotateX(-Math.PI / 2), std(0x1f5f6e, { metalness: 0.35, roughness: 0.12 }), px, hAt(px, pz) + 0.18, pz);
        sheen.scale.set(1.35, 1, 0.8); sheen.rotation.y = k * 0.7; g.add(sheen);
      });
    }

    SUB_BIOMES.forEach(function (sb) {
      var c = centerOf(layout, sb); if (!c) return;
      counts.subBiomes++;
      var gy = hAt(c.x, c.z);
      groundPatch(sb, c, gy);
      var pts = scatter(sb);
      pts.forEach(function (p) { prop(sb, p, c.x, c.z); });
      accents(sb, c, pts);
      if (sb.id === 'mistfen') mistfenWet(sb, c, pts);
      // ground detail: rocks / tufts / glow motes scattered inside the rim (deterministic, pad stays clear)
      var drnd = mulberry(777 + sb.id.length * 57), DM = themeMats(sb.village ? sb.village.style : 'classic');
      for (var di = 0; di < 26; di++) {
        var da = drnd() * Math.PI * 2, dr = 12 + Math.sqrt(drnd()) * sb.radius * 0.8;
        var dx = c.x + Math.cos(da) * dr, dz = c.z + Math.sin(da) * dr;
        if (sb.village && Math.hypot(dx - c.x, dz - c.z) < 24) continue;
        if (di % 3 === 0) g.add(mesh(new THREE.SphereGeometry(0.16 * U, 7, 5), glow(sb.accent, 1.2), dx, hAt(dx, dz) + 0.55, dz));
        else if (di % 3 === 1) { var drk = rock(DM, (0.5 + drnd() * 0.5) * U); drk.position.set(dx, hAt(dx, dz) + 0.3, dz); g.add(drk); }
        else { var dtf = tuft(DM, (0.7 + drnd() * 0.5) * U); dtf.position.set(dx, hAt(dx, dz) + 0.35, dz); g.add(dtf); }
      }
      if (sb.village) {
        counts.villages++;
        var n = sb.village.huts;
        for (var i = 0; i < n; i++) {
          var a = (i / n) * Math.PI * 2 + 0.4, hx = c.x + Math.cos(a) * 17, hz = c.z + Math.sin(a) * 17;
          hut(sb, hx, hz, -a + Math.PI / 2);
        }
        signpost(sb, c.x + 8, c.z + 10);
        // village dressing: railed fence with a gate gap, stone paths to every door, detailed well,
        // crates/barrels, a centre lantern fixture motivating the village light (realm-light-inventory)
        var VM = themeMats(sb.village.style || 'classic');
        var fencePts = [];
        for (var fi = 0; fi < 12; fi++) {
          var fa = fi / 12 * Math.PI * 2, fx = c.x + Math.cos(fa) * 23, fz = c.z + Math.sin(fa) * 23;
          fencePts.push({ x: fx, z: fz });
          g.add(mesh(postGeo(0.1 * U, 1.35 * U), VM.trim, fx, hAt(fx, fz), fz));
        }
        for (var fj = 0; fj < 12; fj++) {
          if (fj === 1) continue; // gate gap facing the signpost
          var p0 = fencePts[fj], p1 = fencePts[(fj + 1) % 12];
          var fl = Math.hypot(p1.x - p0.x, p1.z - p0.z), fyaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
          [1.1, 0.6].forEach(function (ry) { g.add(mesh(rbox(0.09 * U, 0.1 * U, fl, 0.03 * U), VM.wood, (p0.x + p1.x) / 2, hAt((p0.x + p1.x) / 2, (p0.z + p1.z) / 2) + ry * U, (p0.z + p1.z) / 2, fyaw)); });
        }
        for (var hi = 0; hi < n; hi++) { // edged stone path from the pad centre to each hut door
          var ha = (hi / n) * Math.PI * 2 + 0.4;
          pathStones(VM, c.x, c.z, c.x + Math.cos(ha) * 13.5, c.z + Math.sin(ha) * 13.5, 3);
        }
        var well = new THREE.Group(); well.position.set(c.x - 9, hAt(c.x - 9, c.z - 6), c.z - 6);
        well.add(mesh(new THREE.CylinderGeometry(1.15 * U, 1.3 * U, 0.95 * U, 12), VM.stone, 0, 0.48 * U, 0));
        well.add(mesh(new THREE.TorusGeometry(1.18 * U, 0.09 * U, 6, 16).rotateX(Math.PI / 2), VM.stoneSmooth, 0, 0.95 * U, 0));
        well.add(mesh(new THREE.CircleGeometry(0.95 * U, 14).rotateX(-Math.PI / 2), std(0x2a6a7a, { metalness: 0.5, roughness: 0.2 }), 0, 0.8 * U, 0));
        [-0.95, 0.95].forEach(function (px) { well.add(mesh(postGeo(0.08 * U, 1.9 * U), VM.trim, px * U, 0.6 * U, 0)); });
        var wroof = gableRoof(VM, 2.3 * U, 1.5 * U, 0.7 * U); wroof.position.set(0, 2.5 * U, 0); well.add(wroof);
        well.add(mesh(new THREE.CylinderGeometry(0.03 * U, 0.03 * U, 0.9 * U, 5), VM.dark, 0, 1.95 * U, 0));
        well.add(mesh(barrelGeo(0.3 * U, 0.42 * U), VM.wood, 0, 1.35 * U, 0));
        g.add(well);
        var vc1 = crate(VM, 1.15 * U); vc1.position.set(c.x + 5, hAt(c.x + 5, c.z - 8), c.z - 8); g.add(vc1);
        var vb1 = barrel(VM, 1.0 * U); vb1.position.set(c.x + 6.6, hAt(c.x + 6.6, c.z - 7.4), c.z - 7.4); g.add(vb1);
        // village finish pass (2026-12-01): gate banner poles, lantern strings, garden beds, firewood stacks
        [0, 1].forEach(function (bi2) {
          var ba = (1.5 + bi2 * 0.5) / 12 * Math.PI * 2, bx = c.x + Math.cos(ba) * 23, bz = c.z + Math.sin(ba) * 23;
          g.add(mesh(postGeo(0.11 * U, 3.4 * U), VM.trim, bx, hAt(bx, bz), bz));
          var ban = mesh(new THREE.BoxGeometry(0.06 * U, 1.5 * U, 0.85 * U), VM.accent, bx, hAt(bx, bz) + 2.45 * U, bz, -ba);
          ban.rotation.z = 0.06; g.add(ban);
          g.add(mesh(new THREE.SphereGeometry(0.13 * U, 8, 6), glow(sb.accent, 1.3), bx, hAt(bx, bz) + 3.5 * U, bz));
        });
        for (var li = 0; li < 6; li++) { // lantern string across the pad, sagging between two posts
          var la = li / 5, lx = c.x - 10 + la * 20, lz = c.z + 4, ly = hAt(lx, lz) + (3.1 - Math.sin(la * Math.PI) * 0.55) * U;
          g.add(mesh(new THREE.SphereGeometry(0.17 * U, 8, 6), glow(sb.accent, 1.25), lx, ly, lz));
        }
        [-10, 10].forEach(function (px2) { g.add(mesh(postGeo(0.09 * U, 3.1 * U), VM.trim, c.x + px2, hAt(c.x + px2, c.z + 4), c.z + 4)); });
        for (var gi2 = 0; gi2 < 3; gi2++) { // garden beds with crop rows near the well
          var gx = c.x - 13 + gi2 * 3.2, gz = c.z - 11, gy2 = hAt(gx, gz);
          g.add(mesh(rbox(2.6 * U, 0.32 * U, 1.5 * U, 0.06 * U), VM.wood, gx, gy2 + 0.16 * U, gz));
          for (var ci2 = 0; ci2 < 4; ci2++) g.add(mesh(new THREE.ConeGeometry(0.16 * U, 0.5 * U, 6), glow(sb.accent, 0.55), gx - 0.9 * U + ci2 * 0.6 * U, gy2 + 0.55 * U, gz));
        }
        for (var wi = 0; wi < 5; wi++) { // firewood stack by the crates
          var wx = c.x + 8.5, wz = c.z - 5.5 + (wi % 3) * 0.35 * U;
          var log = mesh(new THREE.CylinderGeometry(0.13 * U, 0.13 * U, 1.1 * U, 7), VM.wood, wx, hAt(wx, wz) + (0.14 + Math.floor(wi / 3) * 0.26) * U, wz);
          log.rotation.z = Math.PI / 2; g.add(log);
        }
        var clf = lanternFixture(VM, 2.1 * U); clf.position.set(c.x, gy, c.z); g.add(clf);
        var lamp = new THREE.PointLight(sb.accent, 0.7, 90); lamp.position.set(c.x, gy + 2.3 * U, c.z); g.add(lamp);
        sb.village.npcs.forEach(function (npc, ni) {
          if (o.botBodies && o.botBodies.build) {
            var bot = o.botBodies.build(THREE, npc.kind, { eye: sb.accent, accent: sb.accent });
            var na = ni * 2.2 + 0.8, nx = c.x + Math.cos(na) * 7, nz = c.z + Math.sin(na) * 7;
            bot.root.position.set(nx, hAt(nx, nz), nz); bot.root.scale.setScalar(U); bot.root.rotation.y = -na + Math.PI / 2;
            bot.root.name = 'npc-' + sb.id + '-' + npc.role;
            if (bot.setExpression) bot.setExpression('happy');
            g.add(bot.root); bots.push({ bot: bot, baseY: bot.root.position.y, phase: ni * 1.7 });
            counts.npcs++;
            var rp = new THREE.Group(); rp.position.set(nx + 1.6 * U, hAt(nx + 1.6 * U, nz), nz);
            if (npc.role === 'trader') { // stall: posts, canopy, counter, goods
              [-1, 1].forEach(function (px) { rp.add(mesh(postGeo(0.07 * U, 1.9 * U), VM.trim, px * U, 0, 0.3 * U)); });
              var can = mesh(rbox(2.5 * U, 0.09 * U, 1.4 * U, 0.04 * U), VM.accent, 0, 1.95 * U, 0.1 * U); can.rotation.x = 0.16; rp.add(can);
              rp.add(mesh(rbox(2.2 * U, 0.14 * U, 1.0 * U, 0.04 * U), VM.wood, 0, 0.95 * U, 0));
              rp.add(mesh(new THREE.SphereGeometry(0.28 * U, 9, 7), glow(sb.accent, 1.2), -0.55 * U, 1.28 * U, 0));
              rp.add(mesh(rbox(0.5 * U, 0.4 * U, 0.5 * U, 0.05 * U), VM.metal, 0.5 * U, 1.22 * U, 0));
              var tc = crate(VM, 0.7 * U); tc.position.set(-0.6 * U, 0, 0.7 * U); rp.add(tc);
            } else if (npc.role === 'smith') { // anvil on stump, quench barrel, hammer
              rp.add(mesh(lathe([[0.42 * U, 0], [0.36 * U, 0.3 * U], [0.4 * U, 0.5 * U]], 10), VM.wood, 0, 0, 0));
              rp.add(mesh(rbox(1.05 * U, 0.34 * U, 0.42 * U, 0.06 * U), VM.metal, 0, 0.68 * U, 0));
              var horn = mesh(new THREE.ConeGeometry(0.16 * U, 0.5 * U, 8), VM.metal, 0.72 * U, 0.68 * U, 0); horn.rotation.z = -Math.PI / 2; rp.add(horn);
              var qb = barrel(VM, 0.75 * U); qb.position.set(0.9 * U, 0, 0.5 * U); rp.add(qb);
              rp.add(mesh(rbox(0.5 * U, 0.12 * U, 0.12 * U, 0.03 * U), VM.trim, -0.3 * U, 0.92 * U, 0.1 * U));
            } else if (npc.role === 'fisher') { // basket, fish, net pole
              rp.add(mesh(barrelGeo(0.5 * U, 0.65 * U), VM.wood, 0, 0, 0));
              rp.add(mesh(new THREE.TorusGeometry(0.5 * U, 0.04 * U, 5, 14).rotateX(Math.PI / 2), VM.trim, 0, 0.62 * U, 0));
              var fsh = mesh(new THREE.SphereGeometry(0.22 * U, 9, 7), std(0xbfe8f5, { metalness: 0.6, roughness: 0.25 }), 0.1 * U, 0.72 * U, 0); fsh.scale.set(1.5, 0.55, 0.5); rp.add(fsh);
              rp.add(mesh(postGeo(0.05 * U, 1.7 * U), VM.trim, 0.85 * U, 0, -0.3 * U));
              rp.add(mesh(new THREE.BoxGeometry(0.04 * U, 0.8 * U, 0.7 * U), std(0x9fb8a8, { roughness: 0.9, metalness: 0, transparent: true, opacity: 0.55 }), 0.85 * U, 1.15 * U, -0.3 * U));
            } else { // elder: book stand with open book
              rp.add(mesh(rbox(0.9 * U, 1.05 * U, 0.28 * U, 0.05 * U), VM.trim, 0, 0.52 * U, 0));
              var bk = mesh(rbox(0.72 * U, 0.08 * U, 0.5 * U, 0.03 * U), std(0xe8e2d0, { roughness: 0.85, metalness: 0 }), 0, 1.12 * U, 0.12 * U); bk.rotation.x = -0.35; rp.add(bk);
              rp.add(mesh(new THREE.BoxGeometry(0.04 * U, 0.03 * U, 0.44 * U), VM.dark, 0, 1.16 * U, 0.12 * U));
              rp.add(mesh(new THREE.SphereGeometry(0.1 * U, 8, 6), VM.glass, 0.55 * U, 1.0 * U, 0.2 * U));
            }
            g.add(rp);
          }
        });
      }
    });
    STATION_ANCHORS.forEach(stationAnchor);
    counts.labels = labels(layout).length;

    /* realm-perf-budget static merge (2026-12-01): every sub-biome mesh is static scenery, so
     * bake each cluster's meshes into one geometry per material (cluster = nearest sub-biome
     * centre or station anchor, keeping frustum culling local). Triangles and placement are
     * unchanged — only draw submissions drop. Excluded: NPC bot bodies (they bob in update),
     * transparent steam, and textured signpost faces. Fail-safe: any mesh whose geometry
     * lacks position/normal attributes is left unmerged. */
    (function mergeStatic() {
      counts.drawCallsBefore = counts.detailParts; counts.drawCallsAfter = counts.detailParts; counts.mergedGroups = 0;
      if (!g.traverse || typeof THREE.BufferGeometry !== 'function' || typeof THREE.Matrix4 !== 'function') return;
      var botRoots = {}; bots.forEach(function (b) { if (b.bot && b.bot.root) botRoots[b.bot.root.uuid || b.bot.root.name] = b.bot.root; });
      function inBot(o) { for (var n = o; n; n = n.parent) { if (botRoots[n.uuid || n.name]) return true; } return false; }
      var centers = [];
      SUB_BIOMES.forEach(function (sb) { var c = centerOf(layout, sb); if (c) centers.push({ id: sb.id, x: c.x, z: c.z }); });
      STATION_ANCHORS.forEach(function (sa) { var st = stationOf(layout, sa.station); if (st) centers.push({ id: 'st-' + sa.station, x: st.pos[0], z: st.pos[1] }); });
      function clusterOf(x, z) { var best = 'misc', bd = Infinity; centers.forEach(function (c) { var d = Math.hypot(x - c.x, z - c.z); if (d < bd) { bd = d; best = c.id; } }); return best; }
      g.updateMatrixWorld(true);
      var inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
      var groups = {}, order = [], before = 0;
      g.traverse(function (o) {
        if (!o.isMesh || inBot(o)) return;
        before++;
        var m = o.material;
        if (!m || Array.isArray(m) || m.transparent || m.map) return;
        var geo = o.geometry;
        if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.normal) return;
        var e = o.matrixWorld.elements;
        var key = clusterOf(e[12], e[14]) + '|' + m.uuid;
        if (!groups[key]) { groups[key] = { mat: m, meshes: [] }; order.push(key); }
        groups[key].meshes.push(o);
      });
      counts.drawCallsBefore = before;
      var removed = 0;
      order.forEach(function (key) {
        var grp = groups[key]; if (grp.meshes.length < 2) return;
        var pos = [], nor = [], uv = [], idx = [], voff = 0;
        grp.meshes.forEach(function (o) {
          var geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
          var p = geo.attributes.position, n = geo.attributes.normal, u = geo.attributes.uv;
          for (var i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
          if (geo.index) { for (var j = 0; j < geo.index.count; j++) idx.push(geo.index.getX(j) + voff); }
          else { for (var j2 = 0; j2 < p.count; j2++) idx.push(j2 + voff); }
          voff += p.count;
        });
        var merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        merged.setIndex(idx);
        merged.computeBoundingSphere();
        var mm = new THREE.Mesh(merged, grp.mat); mm.matrixAutoUpdate = false; mm.name = 'sb-merged';
        g.add(mm);
        grp.meshes.forEach(function (o) { if (o.parent) o.parent.remove(o); removed++; });
        counts.mergedGroups++;
      });
      g.traverse(function (o) { if (!inBot(o)) o.matrixAutoUpdate = false; });
      g.updateMatrixWorld(true);
      counts.drawCallsAfter = before - removed + counts.mergedGroups;
    })();

    var t = 0;
    function update(dt, playerPos) {
      t += dt || 0;
      bots.forEach(function (b) {
        if (b.bot.updateGlow) b.bot.updateGlow(t + b.phase);
        b.bot.root.position.y = b.baseY + Math.sin(t * 1.6 + b.phase) * 0.12;
      });
      lanternMats.forEach(function (m, i) { m.emissiveIntensity = 1.35 + 0.25 * Math.sin(t * 3 + i * 1.3); });
      if (scene.fog && playerPos) {
        var tint = fogTintFor(layout, playerPos.x, playerPos.z);
        if (tint != null && scene.fog.color && scene.fog.color.lerp) {
          var target = new THREE.Color(tint); scene.fog.color.lerp(target, Math.min(1, (dt || 0.016) * 1.5));
        }
      }
    }
    return { group: g, update: update, stats: function () { return Object.assign({}, counts); } };
  }

  var api = { SUB_BIOMES: SUB_BIOMES, STATION_ANCHORS: STATION_ANCHORS, centerOf: centerOf, subBiomeAt: subBiomeAt, fogTintFor: fogTintFor, labels: labels, scatter: scatter, hazardsOf: hazardsOf, safeSpawn: safeSpawn, build: build };
  root.WorldSubBiomes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
