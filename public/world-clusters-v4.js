/* world-clusters-v4.js — realm DISTRICTS + city GRID FABRIC for Map v4 (?map=v4), 2026-09-26 (rev 3: generic placement file + lod2 tier).
 *
 * Reads public/assets/world/realm-clusters-v4.json (tools/blender/realm-clusters-v4.py — the SAME file the Blender
 * scene uses, so Blender == game): Suburbs street-grid district, Sand Sea habitat domes, Crystal Sea island spires +
 * harbour town, Emberfall forge line, Arctic outposts, Darkforest ruin fields, Void crystal fields (only EXISTING models).
 * rev 3: the same loader also reads public/assets/world/grid-fabric-v4.json (city buildings, keys `sc-*`) — pass `url`.
 *
 * PERF (measured 2026-09-26: rev 1 drew 9.65 M triangles — 45 % of the frame — because every copy of every full-detail
 * model was one world-spanning InstancedMesh: never frustum-culled, always in the shadow pass). Same detail up close,
 * far cheaper overall (our gamedev repo's game-qa-performance checklist: cull, LOD, instance):
 *   • instances are split into CELLS (realm 1 km, grid fabric 250 m — preset cell_m) → each cell's InstancedMesh has a tight
 *     bounding sphere → frustum culling works
 *   • per cell, distance picks the model: < near_m → full model (casts shadows) · < far_m → lod1 (simplified, no shadow)
 *     · < hide_m → lod2 (coarser, no shadow) · beyond → hidden (fog)
 *   • lod1/lod2 = public/assets/models/lod/<key>-lod{1,2}.glb (gltf-transform simplify, generated from the same source model);
 *     sc-* keys: public/assets/models/shaddai-city/<key>.glb + shaddai-city/lod/<key>-lod{1,2}.glb
 *   • missing lod1 → full model covers the lod1 band; missing lod2 → lod1 (or full) covers the lod2 band.
 *   • C-2 (2026-11-16, FPS research #2): tier-flip rebuilds are AMORTIZED — a flip marks keys dirty and a
 *     round-robin pump refills at most 4 keys per update() call (was: every key x every cell in one tick,
 *     O(keys x cells) with a fresh Object.keys(cells) per key per set). Cell + per-key cell lists are
 *     precomputed once at build. ?clustersync=1 restores the synchronous rebuild; ?clusterbatch=N tunes it.
 *   • lod2 is only requested when hide_m > far_m (realm defaults: hide_m == far_m → identical to rev 2, no extra fetches).
 *
 *   window.buildWorldClustersV4({ THREE, scene, loader, heightAt (units),
 *       url?  (placement JSON, default '/assets/world/realm-clusters-v4.json'),
 *       name? (group name, default 'world-clusters-v4'),
 *       near_m?, far_m?, hide_m?  (tier distances in metres; defaults come from presetFor(url)) })
 *     → Promise<{ group, update(t, dt, camPos), stats(), dispose() }>
 *
 *   Extra opts: cell_m? (cell size), collide? (RegExp of keys that get circle colliders | false; default from preset),
 *     onMaterial? (fn(material) called once per UNIQUE material, deduped by material.uuid, as parts are built —
 *     grid-fabric night glow: host wires this to `var g = __clustersV4Internals.glowFor(mat); if (g) _v4Sky.addEmissive(mat, g);`
 *     — glowFor gates on the material ACTUALLY being emissive (emissive color non-black or an emissiveMap), so it
 *     needs the material object, not just its name).
 *   Pure helpers (for node tests) on window.__clustersV4Internals: { U, CELL_M, urlOf, presetFor, pickTier, collides, glowFor }.
 */
(function () {
  var U = 7 / 1.8, CELL_M = 1000;
  var REALM_URL = '/assets/world/realm-clusters-v4.json';
  var ROOT = ['bld-apartment-pod-block', 'bld-inverted-cube-hab', 'bld-neon-observatory', 'bld-sea-terrace-spire', 'bld-holo-market-v2',
    'homes-mushroom-pods', 'prop-obsidian-rocks', 'prop-crystal-cluster', 'volcano-forge-tower', 'volcano-ritual-circle', 'volcano-dragon', 'volcano-bridge', 'volcano-gate'];
  function urlOf(key, lod) {
    if (key.indexOf('sc-') === 0) return lod ? '/assets/models/shaddai-city/lod/' + key + '-lod' + lod + '.glb' : '/assets/models/shaddai-city/' + key + '.glb';
    return lod ? '/assets/models/lod/' + key + '-lod' + lod + '.glb' : (ROOT.indexOf(key) >= 0 ? '/assets/models/' : '/assets/models/fal/') + key + '.glb';
  }
  // default tier distances (metres) per placement file: realm = rev-2 behaviour; grid fabric = city buildings
  // cell_m: instancing/LOD cell size. The tier test is |cam − cell centroid| − 0.7·cell, so a 1 km cell turned the fabric's
  //   "full < 250 m" into "full < ~950 m" (≈ 46 M full-detail tris + shadow pass at spawn). 250 m cells keep the band honest.
  // collide: which keys push a circle collider into WORLD_LAYOUT.realmColliders (null = legacy rule: all but lamp|crystal).
  //   Grid fabric: canon-colliders-v4.json already has exact OBBs for every collider:true sc-* type, and sc-market / sc-garden /
  //   sc-teleport are walk-in (collider:false) — only sc-ad-pylon has no canon OBB.
  function presetFor(url) {
var _q = function (k, d) { try { var m = new RegExp('[?&]' + k + '=(\d+)').exec(location.search); return m ? +m[1] : d; } catch (e) { return d; } };   // ?cell= / ?hide= / ?near= / ?far= tuning overrides for perf A/B
    if (url && /grid-fabric/.test(url)) return { name: 'grid-fabric-v4', near_m: _q('near', 250), far_m: _q('far', 900), hide_m: _q('hide', 2600), cell_m: _q('cell', 250), collide: /^sc-ad-pylon$/ };
    return { name: 'world-clusters-v4', near_m: 450, far_m: 2500, hide_m: 2500, cell_m: CELL_M, collide: null };
  }
  function collides(key, rule) { return rule === false ? false : (rule && typeof rule.test === 'function' ? rule.test(key) : !/lamp|crystal/.test(key)); }
  // night glow (Task 2): grid-fabric building materials → _v4Sky.addEmissive(mat, {dayMul, nightMul}) multipliers.
  // Fix round 1 (review): name-regex alone false-positived on non-emissive Trim variants (MI_Trim_02/03/03_Dark,
  // MI_Trim_MetalConcrete — emissiveFactor all-zero, no emissiveMap) and false-negatived real emissive materials
  // whose names match no rule (MI_PaddedWall, Atlas_Sign, M_Light — confirmed via a full sweep of every
  // shaddai-city/*.glb + lod/*.glb with @gltf-transform/core; see task-2-report.md "Fix round 1"). A material is
  // now a glow CANDIDATE only if it actually emits (isEmissive); the name only picks which multiplier bucket a
  // true emissive candidate falls into, and any true emissive with no name match gets DEFAULT_GLOW rather than
  // being silently skipped.
  function isEmissive(mat) {
    if (!mat) return false;
    var c = mat.emissive, nonBlack = !!(c && (c.r || c.g || c.b));
    var intensityOk = mat.emissiveIntensity == null || mat.emissiveIntensity > 0;
    return (nonBlack || !!mat.emissiveMap) && intensityOk;
  }
  var DEFAULT_GLOW = { dayMul: 0.6, nightMul: 1.8 };   // any other genuinely-emissive material (e.g. Atlas_Sign, M_Light)
  var GLOW_RULES = [
    { test: /glass/i, dayMul: 0.2, nightMul: 2.4 },          // smoked glass (M_Glass)
    { test: /skylight/i, dayMul: 0.3, nightMul: 2.0 },       // lod2 block-skylight
    { test: /artslot/i, dayMul: 0.8, nightMul: 1.4 },        // artslot-* panels
    { test: /emerald|trim|padd/i, dayMul: 0.6, nightMul: 1.8 } // emerald trim + lod2 block-emerald + MI_PaddedWall
  ];
  function glowFor(mat) {   // mat: the real material (needs .name, .emissive {r,g,b}, .emissiveMap, .emissiveIntensity)
    if (!isEmissive(mat)) return null;
    var name = (mat && mat.name || '') + '';
    for (var i = 0; i < GLOW_RULES.length; i++) if (GLOW_RULES[i].test.test(name)) return { dayMul: GLOW_RULES[i].dayMul, nightMul: GLOW_RULES[i].nightMul };
    return { dayMul: DEFAULT_GLOW.dayMul, nightMul: DEFAULT_GLOW.nightMul };
  }
  // d = distance (units) from camera to the cell's nearest edge-ish; returns 0 full · 1 lod1 · 2 lod2 · 3 hidden
  function pickTier(d, near, far, hide, has1, has2) {
    if (d < near) return 0;
    if (d < far) return has1 ? 1 : 0;
    if (d < hide) return has2 ? 2 : (has1 ? 1 : 0);
    return 3;
  }
  // GHOST WALLS (2026-10-15): canon-colliders-v4.json was baked for the FULL fabric, but this loader keeps ~30% (hash) and drops offices + park/track
  // lots, so ~2400 box colliders + walkable roofs stood in empty lots (invisible walls all over the city). Keep a fabric-named canon solid only when a
  // live building stands on it. Pure: (live items in metres, solids in units) -> kept solids. Kinds outside the 3 fabric clusters are never touched.
  var FABRIC_KEEP = 0.07;   // share of grid-fabric pieces shown (stable position hash); 0.3 -> 0.15 -> 0.07 (owner 2026-10-16: 'too many buildings', ~145 kept; districts get the uses)
  var FAB_KIND = /^(commons|ne-campus|nw-race)-/;
  // CITY DECLUTTER (2026-11-28, Israel: "we don't want random extra clutter needs to be clean and crisp and organized"):
  // the raw fabric (grid-fabric-v4.json, 4,183 pieces) predates the designed district layout, so 1,419 pieces stand ON
  // district roads (752 with their centre on the road), 1,142 spill past the 1,350 m outer ring road, 67 crowd the
  // 185–260 m centre apron, and the SW quadrant has no cluster at all. fabricDeclutter is a pure placement filter
  // (same discipline as the canon-filler suppression and the builder's clearance re-seat): it drops a fabric piece
  // that (a) stands on a district road (builder's own rule: centre within w/2 + hd·0.6 + 2 m of a road segment),
  // (b) sits past the outer ring (r > 1,350 m), (c) crowds the centre apron (r < 260 m — the photos' quiet ring),
  // or (d) overlaps a designed district item or another kept fabric piece ((hdA+hdB)·0.8, the builder's overlap
  // rule; first piece in file order wins). District items themselves are never touched — they are the designed
  // layer (0 on roads, 80/80 ring items seated in plots). No data file changes; ?fabricdeclutter=0 restores the
  // raw fabric. Returns { kept, dropped: { road, ring, apron, overlap } }.
  function fabricDeclutter(items, layout) {
    var roads = (layout && layout.roads) || [], dist = (layout && layout.items) || [];
    var cells = {};
    roads.forEach(function (r) {
      var cx0 = Math.floor(Math.min(r.x0, r.x1) / 200) - 1, cx1 = Math.floor(Math.max(r.x0, r.x1) / 200) + 1;
      var cy0 = Math.floor(Math.min(r.y0, r.y1) / 200) - 1, cy1 = Math.floor(Math.max(r.y0, r.y1) / 200) + 1;
      for (var cx = cx0; cx <= cx1; cx++) for (var cy = cy0; cy <= cy1; cy++) {
        var k = cx + ',' + cy; (cells[k] = cells[k] || []).push(r);
      }
    });
    function segDist(px, py, r) {
      var dx = r.x1 - r.x0, dy = r.y1 - r.y0, l2 = dx * dx + dy * dy || 1;
      var t = ((px - r.x0) * dx + (py - r.y0) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(px - (r.x0 + t * dx), py - (r.y0 + t * dy));
    }
    var kept = [], dropped = { road: 0, ring: 0, apron: 0, overlap: 0 }, placed = [];
    items.forEach(function (it) {
      var x = it.x_m, y = it.y_m, hd = (it.len_m || 20) / 2, r = Math.hypot(x, y);
      if (r < 260) { dropped.apron++; return; }
      if (r > 1350) { dropped.ring++; return; }
      var cell = cells[Math.floor(x / 200) + ',' + Math.floor(y / 200)] || [], onRoad = false;
      for (var j = 0; j < cell.length; j++) if (segDist(x, y, cell[j]) < cell[j].w / 2 + hd * 0.6 + 2) { onRoad = true; break; }
      if (onRoad) { dropped.road++; return; }
      var over = false;
      for (j = 0; j < dist.length; j++) if (Math.hypot(x - dist[j].x_m, y - dist[j].y_m) < (hd + (dist[j].len_m || 20) / 2) * 0.8) { over = true; break; }
      if (!over) for (j = 0; j < placed.length; j++) if (Math.hypot(x - placed[j].x, y - placed[j].y) < (hd + placed[j].hd) * 0.8) { over = true; break; }
      if (over) { dropped.overlap++; return; }
      placed.push({ x: x, y: y, hd: hd }); kept.push(it);
    });
    return { kept: kept, dropped: dropped };
  }
  function ghostFilter(items, solids, kindOf) {
    var B = 24, grid = {};
    items.forEach(function (it) { var k = Math.floor(it.x_m / B) + ',' + Math.floor(it.y_m / B); (grid[k] = grid[k] || []).push(it); });
    function live(xm, ym) {
      var gx = Math.floor(xm / B), gy = Math.floor(ym / B);
      for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) { var c = grid[(gx + i) + ',' + (gy + j)]; if (!c) continue;
        for (var n = 0; n < c.length; n++) if (Math.hypot(c[n].x_m - xm, c[n].y_m - ym) < Math.max(6, (c[n].len_m || 10) * 0.6)) return true; }
      return false;
    }
    return solids.filter(function (s) { var k = kindOf(s); return !(k && FAB_KIND.test(k)) || live(s.x / U, -s.z / U); });
  }
  // REAL-BUILD CITY (2026-11-29, Israel: "Those buildings are added extra and not in our build"):
  // the organized city renders ONLY the designed district items (grid-fabric-districts-v1.json,
  // 245 pieces) — the raw grid-fabric-v4 layer is an older extra set and no longer swaps in by
  // default. Raw fabric returns only as an explicit opt-in (?rawfabric=1, decluttered; ?fullcity=1
  // keeps its existing raw path). Pure mode read so tests can assert the default.
  function organizedCityFabricMode(search) {
    var s = String(search || '');
    return /[?&]rawfabric=1\b/.test(s) || /[?&]fullcity=1\b/.test(s) ? 'raw' : 'designed';
  }
  // DISTRICT LANDMARK MARKS (Pass 7, 2026-11-28): the designed plan's podium/hero items carry the
  // district-landmark spawn marks (see the marks filter in buildWorldClustersV4). They must survive
  // any plan.items replacement (the fabric declutter swaps in fabric pieces, which have no marks).
  function designedMarks(items) {
    return (items || []).filter(function (it) { return it.role === 'district-podium' || it.role === 'district-hero'; });
  }
  // BUILDING FOUNDATIONS (2026-11-30): every district GLB gets a grounded base course in model
  // space — buried skirt, visible plinth, cap molding, corner blocks, and entry steps (a low
  // ramp for gardens). Pure plan so tests can prove the skirt starts below local ground and
  // the steps land on the model's front (+Z, the accents' door side).
  function foundationPlan(size, key) {
    var hw = Math.max(0.01, (size && size.x || 0) / 2), hd = Math.max(0.01, (size && size.z || 0) / 2), h = Math.max(0.01, size && size.y || 0);
    var margin = Math.max(0.12, Math.min(hw, hd) * 0.06);
    var skirtH = Math.max(0.28, Math.min(0.7, h * 0.018));
    var plinthH = Math.max(0.16, Math.min(0.55, h * 0.012));
    var capH = Math.max(0.06, plinthH * 0.35);
    var boxes = [
      { role: 'skirt', x0: -hw - margin, y0: -skirtH, z0: -hd - margin, x1: hw + margin, y1: 0.02, z1: hd + margin, hex: 0x3d3a36 },
      { role: 'plinth', x0: -hw - margin * 0.65, y0: -skirtH * 0.35, z0: -hd - margin * 0.65, x1: hw + margin * 0.65, y1: plinthH, z1: hd + margin * 0.65, hex: 0x8f8a80 },
      { role: 'cap', x0: -hw - margin * 0.8, y0: plinthH, z0: -hd - margin * 0.8, x1: hw + margin * 0.8, y1: plinthH + capH, z1: hd + margin * 0.8, hex: 0xc7b299 }
    ];
    var cs = Math.max(0.18, Math.min(hw, hd) * 0.12);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      boxes.push({ role: 'corner', x0: c[0] * (hw + margin * 0.65) - cs / 2, y0: -skirtH * 0.5, z0: c[1] * (hd + margin * 0.65) - cs / 2, x1: c[0] * (hw + margin * 0.65) + cs / 2, y1: plinthH + capH, z1: c[1] * (hd + margin * 0.65) + cs / 2, hex: 0x6f6a61 });
    });
    /* FOUNDATION DETAIL (2026-12-05 building-detail pass): layered base trim so
     * the wall foot reads finished at eye level — a dark shadow-gap reveal, a
     * second cap molding, plinth panel joints, alternating corner quoins, a
     * flat paving apron edge, and step cheeks/nosings at the door. All merged
     * into the one foundation geometry; grounded/buried like the base courses. */
    boxes.push({ role: 'toe', x0: -hw - margin * 1.68, y0: -skirtH * 0.78, z0: -hd - margin * 1.68, x1: hw + margin * 1.68, y1: 0.018, z1: hd + margin * 1.68, hex: 0x3d3a36 });
    boxes.push({ role: 'apron', x0: -hw - margin * 1.5, y0: -skirtH * 0.6, z0: -hd - margin * 1.5, x1: hw + margin * 1.5, y1: 0.055, z1: hd + margin * 1.5, hex: 0x7d7668 });
    boxes.push({ role: 'shadowgap', x0: -hw - margin * 0.72, y0: plinthH - 0.035, z0: -hd - margin * 0.72, x1: hw + margin * 0.72, y1: plinthH + 0.012, z1: hd + margin * 0.72, hex: 0x2e2b27 });
    boxes.push({ role: 'cap2', x0: -hw - margin * 0.88, y0: plinthH + capH, z0: -hd - margin * 0.88, x1: hw + margin * 0.88, y1: plinthH + capH * 1.55, z1: hd + margin * 0.88, hex: 0xd8c8a8 });
    var jw = Math.max(0.03, margin * 0.22), jp = margin * 0.65 + 0.012;
    [-0.5, 0, 0.5].forEach(function (f) {
      boxes.push({ role: 'joint', x0: f * hw - jw / 2, y0: -skirtH * 0.2, z0: -hd - jp - 0.01, x1: f * hw + jw / 2, y1: plinthH, z1: -hd - jp + 0.01, hex: 0x5d584f });
      boxes.push({ role: 'joint', x0: -hw - jp - 0.01, y0: -skirtH * 0.2, z0: f * hd - jw / 2, x1: -hw - jp + 0.01, y1: plinthH, z1: f * hd + jw / 2, hex: 0x5d584f });
      boxes.push({ role: 'joint', x0: hw + jp - 0.01, y0: -skirtH * 0.2, z0: f * hd - jw / 2, x1: hw + jp + 0.01, y1: plinthH, z1: f * hd + jw / 2, hex: 0x5d584f });
    });
    [-0.55, 0.55].forEach(function (f) {   // front joints flank the entry steps
      boxes.push({ role: 'joint', x0: f * hw - jw / 2, y0: -skirtH * 0.2, z0: hd + jp - 0.01, x1: f * hw + jw / 2, y1: plinthH, z1: hd + jp + 0.01, hex: 0x5d584f });
    });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      boxes.push({ role: 'quoin', x0: c[0] * (hw + margin * 0.65) - cs * 0.62, y0: plinthH * 0.08, z0: c[1] * (hd + margin * 0.65) - cs * 0.62, x1: c[0] * (hw + margin * 0.65) + cs * 0.62, y1: plinthH * 0.46, z1: c[1] * (hd + margin * 0.65) + cs * 0.62, hex: 0x847d6e });
      boxes.push({ role: 'quoin', x0: c[0] * (hw + margin * 0.65) - cs * 0.44, y0: plinthH * 0.62, z0: c[1] * (hd + margin * 0.65) - cs * 0.44, x1: c[0] * (hw + margin * 0.65) + cs * 0.44, y1: plinthH + capH * 0.5, z1: c[1] * (hd + margin * 0.65) + cs * 0.44, hex: 0x9a927f });
    });
    var stepW = Math.min(size.x * 0.34, Math.max(1.2, size.x * 0.22));
    var depth = Math.min(1.15, Math.max(0.45, hd * 0.16));
    if (key === 'sc-garden') {
      boxes.push({ role: 'ramp', x0: -size.x * 0.2, y0: -skirtH * 0.5, z0: hd, x1: size.x * 0.2, y1: 0.08, z1: hd + depth, hex: 0xa79b83 });
      [-1, 1].forEach(function (sg) {
        boxes.push({ role: 'curb', x0: sg * size.x * 0.2 - 0.05, y0: -skirtH * 0.5, z0: hd, x1: sg * size.x * 0.2 + 0.05, y1: 0.16, z1: hd + depth, hex: 0xc7b299 });
      });
    } else {
      boxes.push({ role: 'threshold', x0: -stepW / 2, y0: plinthH, z0: hd - 0.02, x1: stepW / 2, y1: plinthH + 0.05, z1: hd + 0.08, hex: 0xffcf4a });
      for (var i = 0; i < 3; i++) {
        boxes.push({ role: 'step', x0: -stepW / 2, y0: -skirtH * 0.5, z0: hd + depth * i / 3, x1: stepW / 2, y1: plinthH * (1 - i / 3), z1: hd + depth * (i + 1) / 3, hex: i === 0 ? 0xb8b0a2 : 0xa79b83 });
        boxes.push({ role: 'nosing', x0: -stepW / 2, y0: plinthH * (1 - i / 3) - 0.025, z0: hd + depth * (i + 1) / 3 - 0.05, x1: stepW / 2, y1: plinthH * (1 - i / 3) + 0.008, z1: hd + depth * (i + 1) / 3 + 0.012, hex: 0xd8c8a8 });
      }
      [-1, 1].forEach(function (sg) {
        boxes.push({ role: 'cheek', x0: sg * stepW / 2 - 0.06, y0: -skirtH * 0.5, z0: hd, x1: sg * stepW / 2 + 0.06, y1: plinthH + capH * 0.6, z1: hd + depth, hex: 0x8f8a80 });
      });
    }
    return { boxes: boxes, skirtH: skirtH, plinthH: plinthH, capH: capH, stepDepth: depth, stepWidth: stepW };
  }
  window.__clustersV4Internals = { U: U, CELL_M: CELL_M, urlOf: urlOf, presetFor: presetFor, pickTier: pickTier, collides: collides, glowFor: glowFor, ghostFilter: ghostFilter, fabricDeclutter: fabricDeclutter, designedMarks: designedMarks, organizedCityFabricMode: organizedCityFabricMode, foundationPlan: foundationPlan };

  window.buildWorldClustersV4 = function (opts) {
    var THREE = opts.THREE, scene = opts.scene, loader = opts.loader, heightAt = opts.heightAt || function () { return 0; };
    var url = opts.url || REALM_URL, pre = presetFor(url);
    var NEAR = (opts.near_m != null ? opts.near_m : pre.near_m) * U, FAR = (opts.far_m != null ? opts.far_m : pre.far_m) * U;
    var hideM = opts.hide_m != null ? opts.hide_m : (pre.hide_m > pre.far_m ? pre.hide_m : null);   // realm preset: no lod2 band
    var HIDE = hideM == null ? FAR : Math.max(FAR, hideM * U);
    var CELL = (opts.cell_m || pre.cell_m || CELL_M) * U, COLLIDE = opts.collide !== undefined ? opts.collide : pre.collide, pushed = 0;
    var WANT2 = HIDE > FAR, TAG = '[clusters-v4' + (opts.name ? ':' + opts.name : (url === REALM_URL ? '' : ':' + pre.name)) + '] ';
    var group = new THREE.Group(); group.name = opts.name || pre.name; scene.add(group);
    var allK = [];   // per-model batches (see BATCHED below)
    var st = { items: 0, types: 0, cells: 0, meshes: 0, near: 0, mid: 0, far: 0, hidden: 0, failed: [], noLod2: [] }, cells = {};
    var seenMat = {};   // dedupe by material.uuid: onMaterial fires once per unique material even though it's reused across many cells/instances
    function load(url) { return new Promise(function (res, rej) { if (window.__queueLoad) window.__queueLoad(loader, url, res, rej); else loader.load(url, res, undefined, rej); }); }
    function parts(root, crownKey, foundationKey) {   // mesh parts with transforms baked relative to the model's base-centre (one instance matrix places the whole model)
      root.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
      var toBase = new THREE.Matrix4().makeTranslation(-ctr.x, -box.min.y, -ctr.z), out = [];
      root.traverse(function (o) {
        if (!o.isMesh || o.isSkinnedMesh) return;
        var geo = o.geometry.clone();
        // CITY-INSIDES R2 FIX (2026-11-29): meshopt-quantized GLBs carry normalized integer
        // position/normal attributes. BufferGeometry.applyMatrix4 writes back through
        // BufferAttribute.setXYZ, which re-normalizes into the integer array and destroys
        // the baked node scale/translation — district buildings rendered ~7x too small and
        // half-sunk. Dequantize those attributes to Float32 before baking the transform.
        ['position', 'normal', 'tangent'].forEach(function (name) {
          var at = geo.attributes[name]; if (!at) return;
          if (at.array instanceof Float32Array && !at.normalized && !at.isInterleavedBufferAttribute) return;
          var n = at.count, is = at.itemSize, fa = new Float32Array(n * is);
          for (var i = 0; i < n; i++) { fa[i * is] = at.getX(i); if (is > 1) fa[i * is + 1] = at.getY(i); if (is > 2) fa[i * is + 2] = at.getZ(i); if (is > 3) fa[i * is + 3] = at.getW(i); }
          geo.setAttribute(name, new THREE.BufferAttribute(fa, is, false));
        });
        // POLISH (2026-12-01 refill-5): the storefront-s artslot-01 sign quad ships with NO
        // TEXCOORD_0 and NO NORMAL (POSITION + white COLOR_0 only — artslot-02/03/04 carry
        // both). Without uv the quad samples one constant texel: a flat peach panel at every
        // distance (frame 54 interior luminance p10 0.615 / p90 0.618). Synthesize planar UVs
        // over the quad bounds in the artslot convention (u with +x, v=1 at min y — probed on
        // artslot-02) and a +Z normal, before the bake so applyMatrix4 transforms the normal.
        if (o.material && /artslot/i.test(o.material.name || '') && geo.attributes.position && !geo.attributes.uv) {
          var _pa = geo.attributes.position, _mnx = 1e9, _mxx = -1e9, _mny = 1e9, _mxy = -1e9;
          for (var _vi = 0; _vi < _pa.count; _vi++) { var _px = _pa.getX(_vi), _py = _pa.getY(_vi); if (_px < _mnx) _mnx = _px; if (_px > _mxx) _mxx = _px; if (_py < _mny) _mny = _py; if (_py > _mxy) _mxy = _py; }
          var _uv = new Float32Array(_pa.count * 2), _wd = Math.max(_mxx - _mnx, 1e-6), _ht = Math.max(_mxy - _mny, 1e-6);
          for (var _vj = 0; _vj < _pa.count; _vj++) { _uv[_vj * 2] = (_pa.getX(_vj) - _mnx) / _wd; _uv[_vj * 2 + 1] = 1 - (_pa.getY(_vj) - _mny) / _ht; }
          geo.setAttribute('uv', new THREE.BufferAttribute(_uv, 2, false));
          if (!geo.attributes.normal) { var _na = new Float32Array(_pa.count * 3); for (var _vk = 0; _vk < _pa.count; _vk++) _na[_vk * 3 + 2] = 1; geo.setAttribute('normal', new THREE.BufferAttribute(_na, 3, false)); }
        }
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toBase, o.matrixWorld));
        // POLISH (2026-12-01 refill-6 sweep): the artslot-01 defect is not alone — sc-storefront-s
        // Plane.001 and sc-office Plane.204 ship POSITION-only on every primitive (full + LOD1).
        // (a) Normals: every normal-less primitive gets computed normals in model space (flat
        //     panels shade correctly instead of the zero-normal default).
        // (b) UVs: small textured sign/screen quads (M_Decal_Screen 0.33 u, Urban_Trim 3.9 u)
        //     get dominant-axis planar UVs over their bounds, the refill-5 artslot way. The
        //     large merged MI_Trim/MI_PaddedWall primitives are deliberately excluded: healthy
        //     siblings carry trim-sheet atlas UVs (sub-rectangles, e.g. MI_Trim_03 U 0.31-0.92 /
        //     V 0.28-0.72), so a synthesized projection would sample wrong atlas regions; their
        //     flat corner-texel read stands until a GLB re-export restores real UVs.
        if (geo.attributes.position && !geo.attributes.normal) geo.computeVertexNormals();
        if (o.material && (o.material.map || o.material.emissiveMap) && geo.attributes.position && !geo.attributes.uv) {
          geo.computeBoundingBox();
          var _bb = geo.boundingBox, _ex = [_bb.max.x - _bb.min.x, _bb.max.y - _bb.min.y, _bb.max.z - _bb.min.z];
          if (Math.max(_ex[0], _ex[1], _ex[2]) <= 5) {
            var _ax = [0, 1, 2].sort(function (a, b) { return _ex[b] - _ex[a]; });
            var _va = _ax.indexOf(1) < 2 ? 1 : _ax[1], _ua = _ax[0] === _va ? _ax[1] : _ax[0];
            var _mn = [_bb.min.x, _bb.min.y, _bb.min.z], _pa2 = geo.attributes.position;
            var _uv2 = new Float32Array(_pa2.count * 2), _get = function (i, a) { return a === 0 ? _pa2.getX(i) : (a === 1 ? _pa2.getY(i) : _pa2.getZ(i)); };
            for (var _vj2 = 0; _vj2 < _pa2.count; _vj2++) {
              _uv2[_vj2 * 2] = (_get(_vj2, _ua) - _mn[_ua]) / Math.max(_ex[_ua], 1e-6);
              var _vv = (_get(_vj2, _va) - _mn[_va]) / Math.max(_ex[_va], 1e-6);
              _uv2[_vj2 * 2 + 1] = _va === 1 ? 1 - _vv : _vv;
            }
            geo.setAttribute('uv', new THREE.BufferAttribute(_uv2, 2, false));
          }
        }
        if (o.material && o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
        // POLISH (2026-12-01 refill-2, measured in the lane harness): artslot sign art gets
        // anisotropy for grazing reads, and low-res sign art (<=256 px — the market GREEN
        // GLITCH) is capped at 0.7 emissive so 2x emissive + lit base stops clipping the
        // panel to a pale block (the sky ramp captures this capped base via onMaterial below).
        // Tower body vertex colours bake at 0-5/255 luminance — near-black under any host
        // light, environment or not — so the cloned geometry colours are lifted into a
        // dark-slate range with their baked variation kept (x6 + slate floor).
        var _mat = o.material;
        if (_mat && /artslot/i.test(_mat.name || '')) {
          if (_mat.map) _mat.map.anisotropy = Math.max(_mat.map.anisotropy || 1, 8);
          if (_mat.emissiveMap) { _mat.emissiveMap.colorSpace = THREE.SRGBColorSpace; _mat.emissiveMap.anisotropy = Math.max(_mat.emissiveMap.anisotropy || 1, 8); }
          var _iw = _mat.map && _mat.map.image ? _mat.map.image.width : 0;
          // low-res sign art: cap emissive AND scale the lit base down — emissive alone still
          // clipped through the diffuse term (frame 27 read pale at a 0.7 cap).
          if (_iw && _iw <= 256) { if (_mat.emissiveIntensity > 0.55) _mat.emissiveIntensity = 0.55; if (_mat.color) _mat.color.setScalar(0.4); }
          // POLISH (2026-12-01 refill-5): with the synthesized UVs the storefront-s collage art
          // renders, but its raw 2.5 emissive + full lit base clips the busy gold art toward
          // pale peach (the market lesson, frames 05/27). Tune to emissive 0.9 + lit base 0.5
          // so the gold letters stay bright against the dark matrix field at street/150 m reads.
          if (/artslot-01/i.test(_mat.name || '')) { _mat.emissiveIntensity = 0.9; if (_mat.color) _mat.color.setScalar(0.5); }
          // POLISH (2026-12-01 refill-3): the market GREEN GLITCH source art is 256x256 — the
          // remaining blockiness after the refill-2 material fix is source resolution. Regenerate
          // the same design language (layered translucent emerald rectangles on black, bright mint
          // cores, black gaps) procedurally at 1024x1024 on a canvas, original art, seeded so it
          // is stable across loads. The tuned refill-2 levels (emissive 0.55, lit base 0.4) are
          // kept explicitly — at 1024 px the low-res cap above no longer fires, and the raw 2.0
          // emissive would clip the panel pale again.
          if (/GREEN GLITCH/i.test(_mat.name || '') && typeof document !== 'undefined') {
            if (!parts._glitchTex) {
              var _gc = document.createElement('canvas'); _gc.width = 1024; _gc.height = 1024;
              var _gx = _gc.getContext('2d'), _seed = 20261201;
              var _rnd = function () { _seed = (_seed * 1103515245 + 12345) % 2147483648; return _seed / 2147483648; };
              _gx.fillStyle = '#000'; _gx.fillRect(0, 0, 1024, 1024);
              var _pal = ['#0a5c38', '#0e7a4a', '#12a15e', '#1cc473', '#3fe08d', '#7df0b2'];
              for (var _gi = 0; _gi < 340; _gi++) {   // coarse translucent blocks (the original read)
                var _s = 90 + _rnd() * 300, _x = _rnd() * 1024 - _s / 3, _y = _rnd() * 1024 - _s / 3;
                _gx.globalAlpha = 0.16 + _rnd() * 0.4; _gx.fillStyle = _pal[(Math.pow(_rnd(), 1.6) * _pal.length) | 0];
                _gx.fillRect(_x, _y, _s, _s * (0.55 + _rnd() * 0.7));
              }
              for (var _gj = 0; _gj < 900; _gj++) {   // fine glitch shards (the resolution the 256 source lacked)
                var _s2 = 8 + _rnd() * 64, _x2 = _rnd() * 1024, _y2 = _rnd() * 1024;
                _gx.globalAlpha = 0.2 + _rnd() * 0.55; _gx.fillStyle = _pal[(Math.pow(_rnd(), 1.3) * _pal.length) | 0];
                _gx.fillRect(_x2, _y2, _s2, _s2 * (0.3 + _rnd() * 0.9));
              }
              _gx.globalAlpha = 1;
              for (var _gk = 0; _gk < 26; _gk++) {   // horizontal glitch slices: shift a band sideways
                var _by = _rnd() * 1000, _bh = 4 + _rnd() * 22, _dx = (_rnd() - 0.5) * 90;
                try { _gx.drawImage(_gc, 0, _by, 1024, _bh, _dx, _by, 1024, _bh); } catch (e) {}
              }
              for (var _gl = 0; _gl < 60; _gl++) {   // bright mint cores
                _gx.globalAlpha = 0.25 + _rnd() * 0.4; _gx.fillStyle = '#a8ffd0';
                _gx.fillRect(_rnd() * 1024, _rnd() * 1024, 6 + _rnd() * 40, 6 + _rnd() * 40);
              }
              _gx.globalAlpha = 0.10; _gx.fillStyle = '#000';   // faint scanlines
              for (var _gm = 0; _gm < 1024; _gm += 4) _gx.fillRect(0, _gm, 1024, 1);
              _gx.globalAlpha = 1;
              var _gt = new THREE.CanvasTexture(_gc);
              _gt.colorSpace = THREE.SRGBColorSpace; _gt.anisotropy = 8; _gt.flipY = false;
              parts._glitchTex = _gt;
            }
            _mat.map = parts._glitchTex; _mat.emissiveMap = parts._glitchTex;
            _mat.emissiveIntensity = 0.55; if (_mat.color) _mat.color.setScalar(0.4);
            _mat.needsUpdate = true;
          }
        }
        // POLISH (2026-12-01 refill-3): LOD2 block-facade bakes at 0.08-0.10 base — after the
        // refill-2 tower/landmark lifts it is the darkest body left in the city, and its shaded
        // faces read formless black at distance (frame 33 right slab, raycast-confirmed
        // block-facade at 522 m). Lift to just under the lifted tower floor (0.14-0.17) so far
        // blocks keep form while staying darker than full bodies; the emissive skylight/emerald
        // strips still carry the night read.
        if (_mat && _mat.name === 'block-facade' && _mat.color) _mat.color.setRGB(0.13, 0.14, 0.16);
        if (_mat && /^shaddai_body/.test(_mat.name || '') && geo.attributes.color) {
          var _ca = geo.attributes.color, _is = _ca.itemSize, _fa = new Float32Array(_ca.count * _is);
          for (var _ci = 0; _ci < _ca.count; _ci++) {
            _fa[_ci * _is] = Math.min(1, 0.14 + _ca.getX(_ci) * 6);
            if (_is > 1) _fa[_ci * _is + 1] = Math.min(1, 0.15 + _ca.getY(_ci) * 6);
            if (_is > 2) _fa[_ci * _is + 2] = Math.min(1, 0.17 + _ca.getZ(_ci) * 6);
            if (_is > 3) _fa[_ci * _is + 3] = _ca.getW(_ci);
          }
          geo.setAttribute('color', new THREE.BufferAttribute(_fa, _is, false));
        }
        if (opts.onMaterial && o.material && !seenMat[o.material.uuid]) { seenMat[o.material.uuid] = true; opts.onMaterial(o.material); }
        out.push({ geo: geo, mat: o.material });
      });
      if (crownKey && CROWN_KEYS[crownKey] && (typeof location !== 'undefined' && /[?&]roofs=old/.test(location.search))) out.push(roofCrown(size, crownKey));   /* 2026-10-23: replaced by world-city-crowns.js per-district crowns; ?roofs=old = the single crown */
      if (crownKey === 'sc-garden') out.push(gardenStack(size));   // sprite-stack accent: layered foliage slices over the garden planters (original geometry, sizing unchanged)
      // BUILDING ACCENTS (2026-11-30): one merged accent part per model type (facade trim, window
      // glow, roof accents, entry canopy, signage, slice finials) instanced with the building.
      // ?accents=0 = off (before/after proof). LOD2 passes no crownKey, so far buildings stay lean.
      if (crownKey && window.WorldBuildingAccents && !(typeof location !== 'undefined' && /[?&]accents=0\b/.test(location.search))) {
        var _acc = window.WorldBuildingAccents.buildPart(THREE, size, crownKey, out);
        if (_acc) { out.push(_acc); if (_acc.trim) out.push(_acc.trim); if (_acc.window) out.push(_acc.window); (_acc.fire || []).forEach(function (fp) { out.push(fp); }); }   // trim part: matte accent slot (E4, one extra merged draw per type); window part: clock-lit glass on the real faces; fire parts: merged flames, shared flicker materials, no lights
      }
      // FOUNDATIONS (2026-11-30): separate from accents so the buried skirt can sit below
      // local ground without breaking the accents' above-ground envelope rule. Included at
      // every LOD so far buildings keep a grounded read. ?foundations=0 = off.
      var _fkey = foundationKey || crownKey;
      if (_fkey && !(typeof location !== 'undefined' && /[?&]foundations=0\b/.test(location.search))) {
        out.push(foundationPart(size, _fkey)); st.foundations = (st.foundations || 0) + 1;
      }
      return { parts: out, wid: Math.max(size.x, size.z, 1e-4), hgt: Math.max(size.y, 1e-4), sx: size.x, sz: size.z };
    }
    /* ROOF CROWN (2026-10-23, owner: "the tops of the square buildings are basic"): every flat-roofed city model gets a sci-fi crown - parapet
       walls, a glowing edge trim, a roof garden, a glass rooftop pavilion and solar fins - built ONCE per model type in model units (base-centred,
       added after the bounds are measured so sizing is unchanged) and instanced with the building. One part = one extra draw per model/LOD.
       ?roofs=0 = off. */
    var CROWN_KEYS = { 'sc-storefront-s': 1, 'sc-storefront-l': 1, 'sc-office': 1, 'sc-office-mid': 1, 'sc-market': 1, 'sc-techlab': 1, 'sc-civic-tower': 1 };
    var CROWN_GLOW = { 'sc-storefront-s': 0x27e0ff, 'sc-storefront-l': 0xffcf4a, 'sc-office': 0x27e0ff, 'sc-office-mid': 0x9b6bff, 'sc-market': 0xffcf4a, 'sc-techlab': 0x34e5b0, 'sc-civic-tower': 0xffcf4a };
    var crownMat = null;
    function roofCrown(size, key) {
      var P = [], N = [], C = [], col = new THREE.Color();
      function box(x0, y0, z0, x1, y1, z1, hex) {
        col.setHex(hex); var f = [[[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], -1, 0, 0],
          [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], 0, -1, 0],
          [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1]];
        f.forEach(function (q) { [0, 1, 2, 0, 2, 3].forEach(function (i) { P.push(q[i][0], q[i][1], q[i][2]); N.push(q[4], q[5], q[6]); C.push(col.r, col.g, col.b); }); });
      }
      var w = size.x / 2, d = size.z / 2, h = size.y, t = Math.min(w, d) * 0.045, ph = Math.max(h * 0.035, t * 1.4), g = CROWN_GLOW[key] || 0x27e0ff;
      box(-w, h, -d, w, h + ph, -d + t, 0xd9dde2); box(-w, h, d - t, w, h + ph, d, 0xd9dde2);                 // parapet
      box(-w, h, -d, -w + t, h + ph, d, 0xd9dde2); box(w - t, h, -d, w, h + ph, d, 0xd9dde2);
      var e = t * 0.35; box(-w - e, h + ph, -d - e, w + e, h + ph + e * 1.6, -d + e, g); box(-w - e, h + ph, d - e, w + e, h + ph + e * 1.6, d + e, g);   // glowing edge trim
      box(-w - e, h + ph, -d, -w + e, h + ph + e * 1.6, d, g); box(w - e, h + ph, -d, w + e, h + ph + e * 1.6, d, g);
      box(-w * 0.62, h, -d * 0.62, w * 0.1, h + ph * 0.35, d * 0.55, 0x3f8a4f);                                 // roof garden
      for (var i = 0; i < 4; i++) { var tx = -w * 0.5 + i * w * 0.18, tz = -d * 0.35 + (i % 2) * d * 0.5; box(tx - t * 0.5, h, tz - t * 0.5, tx + t * 0.5, h + ph * 2.2, tz + t * 0.5, 0x2f6e40); }   // planter trees
      box(w * 0.22, h, -d * 0.5, w * 0.78, h + ph * 2.6, d * 0.05, 0x9fd8ff);                                   // glass rooftop pavilion
      box(w * 0.2, h + ph * 2.6, -d * 0.52, w * 0.8, h + ph * 2.8, d * 0.07, 0xd9dde2);                           // its canopy
      for (var j = 0; j < 3; j++) { var sz = d * 0.25 + j * d * 0.16; box(w * 0.25, h + ph * 0.4, sz, w * 0.75, h + ph * 0.55, sz + d * 0.1, 0x1c2a44); }   // solar fins
      var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      crownMat = crownMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, emissive: 0x0a141a, side: THREE.DoubleSide });
      return { geo: geo, mat: crownMat };
    }
    /* GARDEN STACK (2026-11-30): sprite-stacking translated into the 3D city — each planter shrub is
       built from horizontal foliage slices stacked bottom-to-top with baked top/side tones, the same
       read as a SliceStack prop but as one instanced geometry part. Original boxes only; added after
       bounds are measured so garden sizing/placement is unchanged. */
    var gardenMat = null;
    function gardenStack(size) {
      var P = [], N = [], C = [], col = new THREE.Color();
      function box(x0, y0, z0, x1, y1, z1, hex) {
        col.setHex(hex); var f = [[[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], -1, 0, 0],
          [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], 0, -1, 0],
          [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1]];
        f.forEach(function (q) { [0, 1, 2, 0, 2, 3].forEach(function (i) { P.push(q[i][0], q[i][1], q[i][2]); N.push(q[4], q[5], q[6]); C.push(col.r, col.g, col.b); }); });
      }
      var w = size.x / 2, d = size.z / 2;
      var spots = [[-0.44, -0.38], [0.44, -0.38], [-0.44, 0.38], [0.44, 0.38]];
      var widths = [0.72, 0.98, 1.12, 0.98, 0.76, 0.48];
      var tones = [0x174a28, 0x1f5c30, 0x276f3a, 0x22703a, 0x2f8547, 0x3f9a55];
      spots.forEach(function (s, si) {
        var cx = s[0] * w, cz = s[1] * d;
        box(cx - 0.07, 0, cz - 0.07, cx + 0.07, 0.42, cz + 0.07, 0x4a3520);
        for (var i = 0; i < widths.length; i++) {
          var hw = widths[i] / 2, hd = widths[i] * 0.40, y0 = 0.36 + i * 0.21;
          var ox = ((i + si) % 2 ? 0.05 : -0.05), oz = ((i * 2 + si) % 2 ? -0.04 : 0.04);
          box(cx + ox - hw, y0, cz + oz - hd, cx + ox + hw, y0 + 0.21, cz + oz + hd, tones[i]);
        }
      });
      var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      gardenMat = gardenMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
      return { geo: geo, mat: gardenMat };
    }
    var foundationMat = null;
    function foundationPart(size, key) {
      var P = [], N = [], C = [], col = new THREE.Color();
      function box(b) {
        col.setHex(b.hex); var x0 = b.x0, y0 = b.y0, z0 = b.z0, x1 = b.x1, y1 = b.y1, z1 = b.z1;
        var f = [[[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], 1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], -1, 0, 0],
          [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0], [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], 0, -1, 0],
          [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1]];
        f.forEach(function (q) { [0, 1, 2, 0, 2, 3].forEach(function (i) { P.push(q[i][0], q[i][1], q[i][2]); N.push(q[4], q[5], q[6]); C.push(col.r, col.g, col.b); }); });
      }
      foundationPlan(size, key).boxes.forEach(box);
      var geo = new THREE.BufferGeometry(); geo.name = 'foundation:' + key;
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      foundationMat = foundationMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 });
      return { geo: geo, mat: foundationMat };
    }
    function minGround(x, z, r) {
      var m = heightAt(x, z), k, a;
      for (k = 0; k < 8; k++) { a = k / 8 * Math.PI * 2; m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); }
      return m;
    }
    // DISTRICTS (owner 2026-10-16, authored in Blender 35_DISTRICTS -> assets/world/districts-v1.json via tools/districts-select.cjs): the Grid shows
    // ONLY the buildings the districts chose (Academy NE, Trade SE, Forge NW, core + the 24 K1 towers); no file = the old hash thinning. ?districts=0 = off.
    var _distP = (/grid-fabric/.test(String(url)) && !(typeof location !== 'undefined' && /[?&](districts=0|fullcity=1)/.test(location.search)))
      ? fetch('/assets/world/districts-v1.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null);
    // DESIGNED LAYOUT (owner 2026-10-16, ref image 66): the Grid fabric comes from tools/city-layout-gen.cjs (districts: hero plaza + block grid + plots)
    var _designed = /grid-fabric-v4/.test(String(url)) && !(typeof location !== 'undefined' && /[?&](citylayout=0|fullcity=1)/.test(location.search));
    var _planP = _designed ? fetch('/assets/world/grid-fabric-districts-v1.json?v=20261023n').then(function (r) { if (!r.ok) throw new Error('no layout'); return r.json(); }).catch(function () { return fetch(url).then(function (r) { return r.json(); }); }) : fetch(url).then(function (r) { return r.json(); });
    return Promise.all([_planP, _designed ? Promise.resolve(null) : _distP]).then(async function (pr) { var plan = pr[0], dist = pr[1]; if (plan && plan.roads) { window.__cityLayout = plan; _designed = 'done'; console.info('[clusters-v4] __cityLayout set, roads=' + plan.roads.length); } else { console.warn('[clusters-v4] plan has no roads or is null', plan); }
      if (dist && dist.keep && dist.keep.length) { var ks = {}; dist.keep.forEach(function (k) { ks[k] = 1; }); plan.items = plan.items.filter(function (it) { return ks[it.x_m + "," + it.y_m]; }); window.__districts = dist; }
      // REAL-BUILD CITY (2026-11-29): the organized-city default keeps the designed district items
      // (245) as the only cluster layer — extra raw-fabric buildings are not in our build. The raw
      // fabric swap below runs ONLY on explicit opt-in (?rawfabric=1); when it runs, fabricDeclutter
      // still clears roads/ring/apron/overlaps before the track/park/ghost filters.
      if (_designed === 'done' && /grid-fabric/.test(String(url))) console.info(TAG + 'organized city: designed district items only (' + plan.items.length + '), raw fabric ' + (organizedCityFabricMode(typeof location !== 'undefined' ? location.search : '') === 'raw' ? 'opted in' : 'hidden'));
      if (_designed === 'done' && /grid-fabric/.test(String(url)) && organizedCityFabricMode(typeof location !== 'undefined' ? location.search : '') === 'raw') {
        var _fabP = fetch(url).then(function (r) { return r.json(); }).catch(function () { return null; });
        var _fab = await _fabP;
        if (_fab && _fab.items && _fab.items.length) {
          var _dc = fabricDeclutter(_fab.items, plan);
          plan.items = _dc.kept.concat(designedMarks(plan.items));   // Pass 7: keep podium/hero marks — the marks filter below turns podiums into the 3 district landmarks; fabric pieces carry no marks, so a bare replacement silently killed them
          console.info(TAG + 'fabric declutter: ' + _fab.items.length + ' -> ' + _dc.kept.length + ' (road ' + _dc.dropped.road + ', ring ' + _dc.dropped.ring + ', apron ' + _dc.dropped.apron + ', overlap ' + _dc.dropped.overlap + ')');
        }
      }
      // 2026-10-11 (owner: "so many office buildings that don't appear and are janky"): thin the dense city fabric to ~60% by a stable hash of position;
      // fewer instances = fewer cells to rebuild and less popping. ?fullcity=1 restores every piece.
      if (_designed !== 'done' && /grid-fabric/.test(String(url)) && plan.items.length > 300 && !(typeof location !== 'undefined' && /[?&]fullcity=1\b/.test(location.search)  /* MISSING-BUILDINGS fix: raw 0x08 -> \b so ?fullcity=1 can match */)) plan.items = plan.items.filter(function (it) { var h = Math.abs(Math.sin(it.x_m * 12.9898 + it.y_m * 78.233) * 43758.5453) % 1; return /^sc-tower-/.test(String(it.key)) || (h < (opts.keepFrac != null ? opts.keepFrac : FABRIC_KEEP) && !/office|garden/.test(String(it.key))); });   /* 2026-10-16 owner: keep ~half of what was shown (0.3 -> 0.15), K1 towers always, gardens become for-sale plots (world-sale-plots.js) */
      // 2026-10-11: buildings may not sit on a race deck - the keys come from tools/ (docs/track-*.json vs the fabric). ?trackclear=0 disables.
      var _tc = (typeof location !== 'undefined' && /[?&]trackclear=0\b/.test(location.search)  /* MISSING-BUILDINGS fix: raw 0x08 -> \b so ?trackclear=0 can match */) ? null : window.__trackClear;
      if (_tc && /grid-fabric/.test(String(url))) plan.items = plan.items.filter(function (it) { return !_tc[it.x_m + ',' + it.y_m]; });
      // HOVERSKATE PARK KEEP-OUT (2026-10-15, seen in the Blender world): 18 live fabric shops/labs/gardens stood inside the park (r 170 m at the PLAZA_SKATE
      // marker) and poked through its deck. Same rule world-grid-city-v4.js used. ?parkclear=0 disables.
      if (/grid-fabric/.test(String(url)) && !(typeof location !== 'undefined' && /[?&]parkclear=0/.test(location.search))) plan.items = plan.items.filter(function (it) { return Math.hypot(it.x_m + 880, it.y_m - 0) >= 172 + (it.len_m || 0) * 0.5; });
      if (/grid-fabric/.test(String(url)) && !(typeof location !== 'undefined' && /[?&](fullcity|ghostwalls)=1/.test(location.search))) {
        var LL = window.WORLD_LAYOUT, n0 = 0, n1 = 0;
        var inPlace = function (arr, kept) { arr.length = 0; Array.prototype.push.apply(arr, kept); };   // other modules hold these arrays: filter in place
        if (LL && LL.realmColliders) { n0 = LL.realmColliders.length; inPlace(LL.realmColliders, ghostFilter(plan.items, LL.realmColliders, function (c) { return /^canon:/.test(c.label || '') ? c.label.slice(6) : null; })); n1 = LL.realmColliders.length; }
        if (window.WORLD_WALKABLE_TOPS) inPlace(window.WORLD_WALKABLE_TOPS, ghostFilter(plan.items, window.WORLD_WALKABLE_TOPS, function (t) { return t.kind || null; }));
        if (n0 !== n1) { console.info(TAG + 'ghost walls removed: ' + (n0 - n1) + ' canon solids with no live building'); if (window.buildWorldCollision) try { window.buildWorldCollision(LL); } catch (e) { } }
      }
      var crownReqs = [], marks = [];
      // DISTRICT LANDMARKS (owner 2026-10-23: "you just added the tower on the top of the square building ... laughable"): the podium + hero tower
      // stacks are replaced by one designed landmark per district (K37: The Anvil / The Exchange Spire / The Hearth). ?oldheroes=1 = the old stacks.
      if (_designed === 'done' && !(typeof location !== 'undefined' && /[?&]oldheroes=1/.test(location.search))) plan.items = plan.items.filter(function (it) {
        if (it.role === 'district-podium') { marks.push(it); return false; } return it.role !== 'district-hero'; });
      var byKey = {};
      plan.items.forEach(function (it) { (byKey[it.key] = byKey[it.key] || []).push(it); });
      var keys = Object.keys(byKey); st.types = keys.length; st.items = plan.items.length;
      return Promise.all(keys.map(function (key) {
        var none = function () { return null; };
        return Promise.all([load(urlOf(key, 0)), load(urlOf(key, 1)).catch(none), WANT2 ? load(urlOf(key, 2)).catch(none) : null]).then(function (gs) {
          var L0 = parts(gs[0].scene, key), L1 = gs[1] ? parts(gs[1].scene, key) : null, L2 = gs[2] ? parts(gs[2].scene, null, key) : null;   // accents on full + lod1; foundations at every LOD
          if (WANT2 && !L2) st.noLod2.push(key);
          var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), yA = new THREE.Vector3(0, 1, 0);
          var byCell = {};
          byKey[key].forEach(function (it) {   // sized from the FULL model (lods share the same bounds, so one matrix fits all)
            var k = (it.by_height ? it.len_m / L0.hgt : it.len_m / L0.wid) * U, x = it.x_m * U, z = -it.y_m * U;
            var y = minGround(x, z, L0.wid * k * 0.35) + (it.lift_m || 0) * U;
            if (_designed === 'done' && CROWN_KEYS[key]) { var cb = (Math.atan2(it.x_m, it.y_m) * 180 / Math.PI + 360) % 360, cd = cb < 90 ? 'forge' : cb < 180 ? 'trade' : cb < 270 ? 'residential' : 'athenaeum';
              crownReqs.push({ d: /^(forge|trade|residential|athenaeum)$/.test(it.cluster) ? it.cluster : cd, x: x, z: z, y: y + L0.hgt * k, w: L0.sx * k, dz: L0.sz * k, yaw: -(it.yaw || 0) * Math.PI / 180 }); }
            var ck = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
            (byCell[ck] = byCell[ck] || []).push(m4.compose(p.set(x, y, z), q.setFromAxisAngle(yA, -(it.yaw || 0) * Math.PI / 180), s.set(k, k, k)).clone());
          });
          // BATCHED: one InstancedMesh per (model, LOD set, part) — capacity = every instance of the model — refilled from the cells that are in
          // that LOD band (see update). Draw calls drop from (cells x models x LODs x parts) to (models x LODs x parts). Content and LOD rules are unchanged.
          var total = byKey[key].length, K = { total: total, cellMats: {}, sets: [] };
          function makeSet(L, shadow) {
            return L.parts.map(function (pt) {
              var im = new THREE.InstancedMesh(pt.geo, pt.mat, total); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true;
              im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.visible = false; im.name = 'cluster:' + key; group.add(im); st.meshes++; return im;
            });
          }
          var s0 = makeSet(L0, true), s1 = L1 ? makeSet(L1, false) : null, s2 = L2 ? makeSet(L2, false) : null;
          K.sets = [s0, s1 || s0, s2 || s1 || s0];
          Object.keys(byCell).forEach(function (ck) {
            var mats = byCell[ck], c = cells[ck] || (cells[ck] = { entries: [], centre: new THREE.Vector3(), n: 0, state: -1 });
            var arr = new Float32Array(mats.length * 16); mats.forEach(function (m, i) { m.toArray(arr, i * 16); });
            K.cellMats[ck] = arr; c.entries.push({ K: K, ck: ck });
            mats.forEach(function (m) { c.centre.x += m.elements[12]; c.centre.z += m.elements[14]; c.n++; });
          });
          allK.push(K);
        }).catch(function (e) { st.failed.push(key); console.warn(TAG + key + ' failed: ' + (e && e.message)); });
      })).then(function () {
        if (crownReqs.length && window.WorldCityCrowns) try { window.WorldCityCrowns.build({ THREE: THREE, parent: group, reqs: crownReqs }); } catch (e) { console.warn(TAG + 'crowns', e && e.message); }
        var LM = { forge: 'anvil', trade: 'exchange', residential: 'hearth' };
        marks.forEach(function (it) { var id = LM[it.cluster]; if (!id) return;
          load('/assets/kits/shaddai_landmark_' + id + '_v01.glb?v=20261024a').then(function (g) {
            var x = it.x_m * U, z = -it.y_m * U, o = g.scene; o.scale.setScalar(U); o.position.set(x, minGround(x, z, 50 * U), z); o.rotation.y = -(it.yaw || 0) * Math.PI / 180; o.name = 'landmark-' + id;
            o.traverse(function (m) { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true;
              // POLISH (2026-12-01 refill-2): the Anvil landmark's forge/steel metals bake at
              // 0.01-0.04 base colour — black even with an environment (metal F0 = base colour).
              // Lift to dark slate / steel so the landmark keeps form at distance.
              if (m.material && m.material.name === 'lm_forge_dark') m.material.color.setRGB(0.10, 0.11, 0.13);
              if (m.material && m.material.name === 'lm_steel') m.material.color.setRGB(0.32, 0.36, 0.42);
            } }); group.add(o);
            // FIRE (2026-11-30): forge glow at the anvil landmark + hearth braziers — shared flicker
            // materials from the accents module, emissive only (no new point lights).
            if ((id === 'anvil' || id === 'hearth') && window.WorldBuildingAccents && window.WorldBuildingAccents.buildBrazierGroup) {
              var _rot = o.rotation.y, _fx = Math.sin(_rot), _fz = Math.cos(_rot), _lx = Math.cos(_rot), _lz = -Math.sin(_rot);
              // POLISH (2026-12-01 refill-7): braziers sat at ground level 17 m front / +-11 m
              // lateral — inside the plaza tiers and the shaft footprint, so they were buried
              // and invisible from outside (frames 78/80; tier raycast probe-tier7.log). Plaza
              // top tier stands 12 m (anvil) / 8 m (hearth) at 42 m front, clear of the shaft
              // faces (~36 m / ~30 m); seat the braziers on that tier flanking the doorway.
              var _tierY = id === 'anvil' ? 12 : 8;
              [-11, 11].forEach(function (off) {
                var bg = window.WorldBuildingAccents.buildBrazierGroup(THREE, 3.2);
                if (bg) { bg.position.set(x + _lx * off * U + _fx * 42 * U, o.position.y + _tierY * U, z + _lz * off * U + _fz * 42 * U); bg.scale.setScalar(U); group.add(bg); }
              });
            }
            // Pass 7 (2026-11-28): measured — full footprint is a 140–156 m plaza disc (walk-on square, must stay
            // approachable for the interior doorway), the ground-level tower shaft is 46–68 m wide. Collider =
            // widest mesh part starting within 20 m of the base, excluding the full-width plaza mesh (flat r30
            // clipped ~4 m into the Exchange shaft; a footprint-wide circle would seal the doorway approach).
            var _lb = new THREE.Box3().setFromObject(o), _ls = _lb.getSize(new THREE.Vector3()), _full = Math.max(_ls.x, _ls.z), _shaft = 30 * U;
            o.traverse(function (m) { if (!m.isMesh) return; var _pb = new THREE.Box3().setFromObject(m), _ps = _pb.getSize(new THREE.Vector3()), _pw = Math.max(_ps.x, _ps.z);
              if (_pb.min.y - _lb.min.y < 20 * U && _pw < _full * 0.9) _shaft = Math.max(_shaft, _pw / 2); });
            var LL = window.WORLD_LAYOUT, col = { x: Math.round(x), z: Math.round(z), r: Math.round(_shaft), label: 'landmark:' + id };
            if (LL && LL.realmColliders) { LL.realmColliders.push(col); if (window.buildWorldCollision) try { window.buildWorldCollision(LL); } catch (e) { } }
            // WALK-IN INTERIOR (owner 2026-10-23: "insides doors and insides on the buildings"): a ground-floor room in each landmark core, registered
            // with world-interiors-v3 through world-realm-interiors.js (same path as the realm-town kit buildings).
            var IR = { anvil: ['forge', 23, 17, 6], exchange: ['bank', 18, 14, 6], hearth: ['shaddai-hall', 23, 17, 6] }[id];
            if (IR) { (window.__realmDressInteriors = window.__realmDressInteriors || []).push({ id: 'landmark-int:' + id, recipe: IR[0], x: x, z: z, yaw: o.rotation.y, w: IR[1], d: IR[2], h: IR[3], canon: col });
              if (window.WorldRealmInteriors) try { window.WorldRealmInteriors.sync(); } catch (e) { } }
          }).catch(function (e) { console.warn(TAG + 'landmark ' + id, e && e.message); });
        });
        // C-2 (FPS research #2): precompute the cell list ONCE. The old update() allocated Object.keys(cells)
        // in the state pass every tick AND once per key per set in every rebuild. cellList is that one list;
        // each cell also learns its own key (c.ck) here.
        var cellList = [];
        Object.keys(cells).forEach(function (ck) { var c = cells[ck]; c.ck = ck; c.centre.x /= c.n; c.centre.z /= c.n; cellList.push(c); });
        st.cells = cellList.length;
        // C-2: per-key cell lists ONCE (the keys of K.cellMats) — rebuilding key K scans only cells that
        // actually contain K, not every cell in the world. K._rb is the amortized-rebuild dirty flag.
        allK.forEach(function (K) { K.cellList = Object.keys(K.cellMats); K._rb = false; });
        if (pushed && window.buildWorldCollision && window.WORLD_LAYOUT) window.buildWorldCollision(window.WORLD_LAYOUT);   // full rebuild — skip when nothing new
        console.info(TAG + st.items + ' pieces · ' + st.types + ' model types · ' + st.cells + ' cells · ' + st.meshes + ' chunk meshes · ' + Math.round(CELL / U) + ' m cells · ' + pushed + ' colliders (LOD: full < ' + Math.round(NEAR / U) + ' m, lod1 < ' + Math.round(FAR / U) + ' m' + (WANT2 ? ', lod2 < ' + Math.round(HIDE / U) + ' m' : '') + ')' + (st.failed.length ? ' · failed ' + st.failed.join(',') : '') + (st.noLod2.length ? ' · no lod2: ' + st.noLod2.join(',') : ''));
        var acc = 1, lastYaw = 9, lastX = 1e9, lastZ = 1e9;
        // FRUSTUM CULL (FPS S1, 2026-10-09): cells outside the view no longer draw (before, only cells clearly BEHIND the camera were
        // skipped, so whole side cells of fabric - ~1.3M tris - drew off-screen). Tall sphere per cell (towers reach ~320 m) and a 1.6x
        // radius margin so cells coming into view on a turn are already on; near cells always stay. ?fcull=0 = old behaviour.
        var FCULL = !(typeof location !== 'undefined' && /[?&]fcull=0\b/.test(location.search)), _frus = new THREE.Frustum(), _fm = new THREE.Matrix4(), _sph = new THREE.Sphere(new THREE.Vector3(), 1);
        var CELL_R = Math.hypot(CELL * 0.75, 170 * U) * 1.6;
        // C-2 (FPS research #2): AMORTIZED REBUILD. The old path refilled EVERY key's sets in the one tick a
        // cell flipped tier — O(keys x sets x cells) with a fresh Object.keys(cells) per key per set — a
        // multi-ms main-thread spike when crossing cell boundaries at driving speed. Now a flip (or a camera
        // turn) only MARKS every key dirty; a round-robin pump refills at most RB_BATCH keys per update()
        // call, and update() runs every frame, so the identical total work drains over ~100 ms of frames
        // instead of one spike. Final buffers are identical: same cells, same matrices, same counts — only
        // the schedule changes (a cell can show its previous LOD for a few extra frames; hysteresis already
        // masks this class of pop). ?clustersync=1 restores the old synchronous full rebuild in the state
        // tick; ?clusterbatch=N tunes the batch (default 4).
        var SYNC_REBUILD = typeof location !== 'undefined' && /[?&]clustersync=1/.test(location.search);
        var RB_BATCH = 4; try { var _cbm = /[?&]clusterbatch=(\d+)/.exec(location.search); if (_cbm) RB_BATCH = Math.max(1, +_cbm[1]); } catch (e) { }
        var rbCursor = 0;
        function rebuildK(K) {   // refill one key's unique sets from the cells currently in each LOD band
          var seen = [], si;
          for (si = 0; si < 3; si++) { if (seen.indexOf(K.sets[si]) < 0) seen.push(K.sets[si]); }
          seen.forEach(function (set) {
            var n = 0, arr0 = set[0].instanceMatrix.array;
            for (var i = 0; i < K.cellList.length; i++) {
              var ck = K.cellList[i], c = cells[ck]; if (!c || c.state < 0 || c.state > 2 || K.sets[c.state] !== set) continue;
              var src = K.cellMats[ck]; if (!src) continue; arr0.set(src, n * 16); n += src.length / 16;
            }
            for (var j = 0; j < set.length; j++) {
              var im = set[j]; if (j > 0) im.instanceMatrix.array.set(arr0.subarray(0, n * 16));
              im.count = n; im.visible = n > 0; im.instanceMatrix.needsUpdate = true;
            }
          });
          st.keysRebuilt = (st.keysRebuilt || 0) + 1;
        }
        function markAllDirty() { for (var i = 0; i < allK.length; i++) allK[i]._rb = true; st.keysPending = allK.length; }
        function pumpRebuild() {   // one full lap of the ring; refills at most RB_BATCH dirty keys
          var done = 0, pending = 0;
          for (var s = 0; s < allK.length; s++) {
            var K = allK[rbCursor]; rbCursor = (rbCursor + 1) % allK.length;
            if (!K._rb) continue;
            if (done < RB_BATCH) { K._rb = false; rebuildK(K); done++; } else pending++;
          }
          st.keysPending = pending;
          return done;
        }
        return {
          group: group,
          update: function (t, dt, cam) {       // re-pick LODs 4×/s — cells are 1 km, so that's plenty
            // CITY-VISIBLE FIX (2026-11-29): accept a camera object or a bare position, and the
            // single-arg update(cam) form. The old signature silently no-opped when a caller
            // passed the camera itself, leaving every district mesh visible=false forever.
            if (cam == null && t && (t.position || typeof t.x === 'number')) { cam = t; dt = 1; }
            if (cam && cam.position && typeof cam.x !== 'number') cam = cam.position;
            if (typeof t === 'number' && window.WorldBuildingAccents && window.WorldBuildingAccents.updateFire) window.WorldBuildingAccents.updateFire(t);   // flame flicker (shared materials, before the LOD throttle)
            if (window.WorldBuildingAccents && window.WorldBuildingAccents.updateWindows) {   // windows on the real buildings follow the shared day clock
              var _cyc = null; try { _cyc = (window.WorldDayClock && window.WorldDayClock.now) ? window.WorldDayClock.now() : (window.__w3dDebug && window.__w3dDebug.skyV4 && window.__w3dDebug.skyV4.clock ? window.__w3dDebug.skyV4.clock() : null); } catch (e) { _cyc = null; }
              window.WorldBuildingAccents.updateWindows(_cyc);
            }
            if (!SYNC_REBUILD) pumpRebuild();   // C-2: drain pending key rebuilds a batch per frame (the state pass below is throttled; the pump is not)
            acc += dt || 0; if (acc < (FCULL ? 0.15 : 0.25) || !cam || typeof cam.x !== 'number') return; acc = 0; st.near = st.mid = st.far = st.hidden = 0; st.frustumHidden = 0;
            // QUALITY-GOVERNOR LOD: scale the tier bands by the FPS governor's quality tier — a weak GPU
            // tightens the bands (less full-detail inventory, fewer cells → fewer draw calls), a fast machine
            // keeps the full preset distances. Content never changes: same models, same cells, only which
            // LOD each cell shows at a given distance. Restores automatically when the governor climbs.
            var qi = window.__w3dTierIdx, kf = qi === 0 ? 0.4 : qi === 1 ? 0.6 : qi === 2 ? 0.8 : qi === 3 ? 0.92 : 1;
            var nN = NEAR * kf, nF = FAR * kf, nH = HIDE * kf;
            // FOG CUTOFF: with exp2 fog, everything beyond ~2.05/density is >98.5% fog colour (invisible). Never draw what fog already hides:
            // the city fabric alone is ~2,000 draw calls at a 2.6 km hide radius. Content is untouched; only cells the fog fully covers switch off.
            var fg = scene.fog, fogD = Infinity; if (/[?&]nofogcut=1/.test(location.search)) fg = null;   // A/B switch for perf tests
            if (fg) { if (fg.density > 0) fogD = 2.05 / fg.density * 1.15; else if (fg.far) fogD = fg.far * 1.05; }
            nF = Math.min(nF, Math.max(fogD, nN * 1.1)); nH = Math.min(nH, Math.max(fogD, nF)); st.fogCutoffM = isFinite(fogD) ? Math.round(fogD / U) : null;
            var dirty = false, cx = cam.x, cz = cam.z, fx = 0, fz = 0, camObj = window.__w3dDebug && window.__w3dDebug.camera;
            if (camObj) { var me = camObj.matrixWorld.elements; fx = -me[8]; fz = -me[10]; var fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl; }
            var useF = FCULL && camObj; if (useF) { camObj.updateMatrixWorld(); _fm.multiplyMatrices(camObj.projectionMatrix, camObj.matrixWorldInverse); _frus.setFromProjectionMatrix(_fm); _sph.radius = CELL_R; }
            var yawNow = Math.atan2(fx, fz), turned = Math.abs(Math.atan2(Math.sin(yawNow - lastYaw), Math.cos(yawNow - lastYaw))) > 0.26 || Math.hypot(cx - lastX, cz - lastZ) > 40 * U;   // >15 deg or 40 m
            for (var ci = 0; ci < cellList.length; ci++) {   // C-2: precomputed list — no Object.keys(cells) per tick
              var c = cellList[ci], dx = c.centre.x - cx, dz = c.centre.z - cz, d = Math.hypot(dx, dz) - CELL * 0.7;
              // HYSTERESIS: keep the cell's CURRENT tier unless d is clearly outside its band edge ± HYST —
              // stops the popping/flicker when the camera sits right on a boundary, and cuts dirty flips,
              // which each drive a full O(cells×keys) instance-buffer rebuild. HYST = 0.15×cell ≈ 37 m.
              var HYST = CELL * 0.15, s;
              var lo = c.state === 0 ? -1e9 : c.state === 1 ? nN : c.state === 2 ? nF : nH;
              var hi = c.state === 0 ? nN : c.state === 1 ? nF : c.state === 2 ? nH : 1e9;
              if (c.state >= 0 && c.state <= 3 && d >= lo - HYST && d <= hi + HYST) s = c.state;
              else s = pickTier(d, nN, nF, nH, true, true);   // per-key fallbacks are baked into each entry's tiers[]
              // cells clearly BEHIND the camera are skipped (a cheap stand-in for per-chunk frustum culling); nearby cells always stay in
              var back = d > CELL * 1.5 && camObj && (dx * fx + dz * fz) < -0.35 * Math.hypot(dx, dz);
              if (back) s = 3;
              else if (useF && s < 3 && d > CELL * 0.5) { _sph.center.set(c.centre.x, 85 * U, c.centre.z); if (!_frus.intersectsSphere(_sph)) { s = 3; st.frustumHidden++; } }
              if (s === 0) st.near++; else if (s === 1) st.mid++; else if (s === 2) st.far++; else st.hidden++;
              if (s !== c.state) { c.state = s; dirty = true; }
            }
            if (!dirty && !turned) return;
            lastYaw = yawNow; lastX = cx; lastZ = cz;
            // C-2: sync mode = the old behaviour (every key refilled in this tick); amortized mode = mark
            // all keys dirty and let the per-frame pump drain them RB_BATCH at a time (first batch now).
            if (SYNC_REBUILD) { for (var ri = 0; ri < allK.length; ri++) rebuildK(allK[ri]); st.keysPending = 0; }
            else { markAllDirty(); pumpRebuild(); }
          },
          stats: function () { return st; },
          dispose: function () { scene.remove(group); }
        };
      });
    });
  };
})();
