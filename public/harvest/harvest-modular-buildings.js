/* harvest-modular-buildings.js — Shaddai original parametric building composer (2026-11-29).
 *
 * Kit-of-parts composition: a building is assembled ONLY from a small registry of part
 * archetypes (base, floor band, pier, window, sill, cornice, parapet, roof, entry, step,
 * column, trim, banner). Facade rhythm comes from a bay grid: piers and windows repeat at
 * a fixed bay width with a taller ground floor and a frieze band under the cornice, so the
 * elevation reads as architecture instead of a textured block. Roof/trim systems are
 * interchangeable caps (flat+parapet, gable, hip, crown setback, spire). Every part also
 * carries a construction phase, so the same descriptor list can be revealed in build order
 * (foundation -> base -> floors -> cornice -> roof -> entry -> trim) for build-up animation.
 *
 * Output is PURE geometry descriptors in local metres (origin at footprint centre, y up
 * from ground). No THREE, no DOM. Two adapters bridge to the existing city pipeline:
 *   toTiers(building)  -> plan-style tiers [w_m, d_m, z0_m, h_m, ox_m, oy_m, type]
 *                         (the tuple world-city-builder.js planDistrict already consumes)
 *   toBoxes(building, {x, z, rotY, U, kind, accent}) -> planDistrict box shape
 *                         {x, z, y0, w, d, h, rotY, type, kind, accent} in world units,
 *                         one box per structural part (windows/trim stay descriptor-only
 *                         until the city lane instances them; see RECEIPT integration list).
 *
 * Materials are SLOTS, not baked colours: each part names a slot ('wall', 'trim-metal',
 * 'glass', 'roof', 'banner-cloth') plus PBR hints, so the materials family (family-07)
 * can bind real surfaces without this module changing. Deterministic: same spec + seed
 * always composes the identical part list (seeded variation only picks lit windows and
 * minor trim accents).
 *
 * API:
 *   composeBuilding(spec) -> { parts, bounds:{w,d,h}, stats, spec }
 *     spec: { w, d, floors, floorH?, bayW?, style?, roof?, faces?, entryFace?,
 *             entryWidth?, seed?, litRatio?, banner? }
 *     style: 'civic' | 'terrace' | 'tower' | 'hall'   (rhythm presets)
 *     roof:  'flat' | 'gable' | 'hip' | 'crown' | 'spire'
 *     faces: subset of ['front','back','left','right'] that carry windows (default all)
 *   sequence(building)        -> parts sorted by (phase, order) — the build order
 *   visibleAt(building, t)    -> [{part, progress}] for t in [0,1] build-up reveal
 *   toTiers(building)         -> structural tiers for plan-style consumers
 *   toBoxes(building, place)  -> world-unit boxes for planDistrict-style consumers
 *   PART_KINDS, PHASES        -> the registries (frozen)
 */
(function (root) {
  'use strict';

  /* ---- registries ------------------------------------------------------- */

  // Construction phases, in build order. A part may only appear once every lower
  // phase exists, which is what makes the reveal read as construction, not a fade.
  var PHASES = Object.freeze({
    FOUNDATION: 0, BASE: 1, FLOORS: 2, CORNICE: 3, ROOF: 4, ENTRY: 5, TRIM: 6
  });

  // The kit of parts. tierType mirrors the city plan's tier type codes:
  // 0 = box tier, 1 = tapered tier (world-city-builder renders type!=0 tapered).
  var PART_KINDS = Object.freeze({
    foundation: { phase: PHASES.FOUNDATION, mat: 'wall',        tierType: 0, structural: true },
    base:       { phase: PHASES.BASE,       mat: 'wall',        tierType: 0, structural: true },
    floor:      { phase: PHASES.FLOORS,     mat: 'wall',        tierType: 0, structural: true },
    pier:       { phase: PHASES.FLOORS,     mat: 'wall',        tierType: 0, structural: false },
    window:     { phase: PHASES.FLOORS,     mat: 'glass',       tierType: 0, structural: false },
    sill:       { phase: PHASES.FLOORS,     mat: 'trim-metal',  tierType: 0, structural: false },
    frieze:     { phase: PHASES.CORNICE,    mat: 'wall',        tierType: 0, structural: true },
    cornice:    { phase: PHASES.CORNICE,    mat: 'trim-metal',  tierType: 0, structural: true },
    parapet:    { phase: PHASES.ROOF,       mat: 'wall',        tierType: 0, structural: true },
    roof:       { phase: PHASES.ROOF,       mat: 'roof',        tierType: 1, structural: true },
    crown:      { phase: PHASES.ROOF,       mat: 'wall',        tierType: 0, structural: true },
    entry:      { phase: PHASES.ENTRY,      mat: 'trim-metal',  tierType: 0, structural: false },
    door:       { phase: PHASES.ENTRY,      mat: 'glass',       tierType: 0, structural: false },
    step:       { phase: PHASES.ENTRY,      mat: 'wall',        tierType: 0, structural: false },
    column:     { phase: PHASES.ENTRY,      mat: 'wall',        tierType: 0, structural: false },
    banner:     { phase: PHASES.TRIM,       mat: 'banner-cloth', tierType: 0, structural: false },
    trim:       { phase: PHASES.TRIM,       mat: 'trim-metal',  tierType: 0, structural: false }
  });

  // Material-slot PBR hints (cross-feed: family-07 materials). Descriptors only —
  // the materials lane binds real textures/environments to these slots.
  var MATERIAL_SLOTS = Object.freeze({
    'wall':         { roughness: 0.92, metalness: 0.0 },
    'trim-metal':   { roughness: 0.38, metalness: 1.0, note: 'true conductor: F0 tint, roughness-varied finish' },
    'glass':        { roughness: 0.12, metalness: 0.0, emissiveWhenLit: true },
    'roof':         { roughness: 0.85, metalness: 0.05 },
    'banner-cloth': { roughness: 0.95, metalness: 0.0, sheen: true, note: 'woven: hem thickness, no texture stretch' }
  });

  // Style presets: rhythm parameters, not geometry. All dimensions in metres.
  var STYLES = Object.freeze({
    civic:   { bayW: 3.6, groundH: 4.2, floorH: 3.4, baseH: 0.9, corniceH: 0.55, pierW: 0.55, winW: 1.5, winH: 2.0, columns: true },
    terrace: { bayW: 3.0, groundH: 3.6, floorH: 3.0, baseH: 0.6, corniceH: 0.35, pierW: 0.4,  winW: 1.2, winH: 1.7, columns: false },
    tower:   { bayW: 3.2, groundH: 4.6, floorH: 3.3, baseH: 1.2, corniceH: 0.45, pierW: 0.5,  winW: 1.4, winH: 2.2, columns: false },
    hall:    { bayW: 4.4, groundH: 5.0, floorH: 3.8, baseH: 1.0, corniceH: 0.7,  pierW: 0.7,  winW: 1.9, winH: 2.6, columns: true }
  });

  var FACES = ['front', 'back', 'left', 'right'];

  /* ---- small deterministic helpers -------------------------------------- */

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function finite(v, fallback) { return (typeof v === 'number' && isFinite(v)) ? v : fallback; }

  // mulberry32 — tiny seeded PRNG so variation is reproducible build-to-build.
  function rng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Bay grid for one facade length: n bays of bayW centred, leftover split as margins.
  function bayGrid(length, bayW) {
    var n = Math.max(1, Math.floor(length / bayW));
    var used = n * bayW;
    var margin = (length - used) / 2;
    var centres = [];
    for (var i = 0; i < n; i++) centres.push(-length / 2 + margin + bayW * (i + 0.5));
    return { n: n, centres: centres, margin: margin };
  }

  /* ---- composition ------------------------------------------------------ */

  function composeBuilding(spec) {
    spec = spec || {};
    var style = STYLES[spec.style] ? spec.style : 'civic';
    var S = STYLES[style];
    var w = clamp(finite(spec.w, 24), 6, 200);
    var d = clamp(finite(spec.d, 16), 6, 200);
    var floors = Math.round(clamp(finite(spec.floors, 4), 1, 40));
    var floorH = clamp(finite(spec.floorH, S.floorH), 2.4, 6);
    var bayW = clamp(finite(spec.bayW, S.bayW), 1.8, 8);
    var roofKind = ['flat', 'gable', 'hip', 'crown', 'spire'].indexOf(spec.roof) >= 0 ? spec.roof : 'flat';
    var entryFace = FACES.indexOf(spec.entryFace) >= 0 ? spec.entryFace : 'front';
    var entryWidth = clamp(finite(spec.entryWidth, bayW), 1.6, Math.min(w, d));
    var litRatio = clamp(finite(spec.litRatio, 0.35), 0, 1);
    var faces = (Array.isArray(spec.faces) ? spec.faces.filter(function (f) { return FACES.indexOf(f) >= 0; }) : FACES.slice());
    if (!faces.length) faces = ['front'];
    var rand = rng(Math.round(finite(spec.seed, 1)));

    var parts = [];
    var order = 0;
    function add(kind, x, y, z, pw, ph, pd, extra) {
      var def = PART_KINDS[kind];
      var p = {
        id: kind + '-' + order, kind: kind,
        x: x, y: y, z: z, w: pw, h: ph, d: pd,
        rotY: 0, mat: def.mat, phase: def.phase, order: order,
        structural: def.structural, tierType: def.tierType
      };
      if (extra) for (var k in extra) p[k] = extra[k];
      parts.push(p); order++;
      return p;
    }

    /* foundation + base: the building meets the ground with a plinth, never a raw box edge */
    add('foundation', 0, 0.15, 0, w + 1.2, 0.3, d + 1.2);
    add('base', 0, 0.3 + S.baseH / 2, 0, w + 0.5, S.baseH, d + 0.5);
    var yBase = 0.3 + S.baseH;

    /* floors: one structural band per storey; ground floor taller (rhythm rule 1) */
    var floorTops = [];
    var y = yBase;
    for (var f = 0; f < floors; f++) {
      var fh = (f === 0) ? Math.max(S.groundH, floorH) : floorH;
      add('floor', 0, y + fh / 2, 0, w, fh, d, { floor: f });
      floorTops.push({ y0: y, y1: y + fh, h: fh });
      y += fh;
    }
    var yTop = y;

    /* facade rhythm: piers between bays, a window + sill per bay per floor.
       The entry bay on the ground floor of the entry face is skipped — the door owns it. */
    var entryBay = null; // {face, index} resolved below
    var windowCount = 0;
    faces.forEach(function (face) {
      var len = (face === 'front' || face === 'back') ? w : d;
      var grid = bayGrid(len, bayW);
      var isEntryFace = face === entryFace;
      var entryIdx = isEntryFace ? Math.floor(grid.n / 2) : -1;
      if (isEntryFace) entryBay = { face: face, index: entryIdx, centre: grid.centres[entryIdx] };
      // piers: vertical strips at bay boundaries, full height of the shaft
      for (var pi = 0; pi <= grid.n; pi++) {
        var px = -len / 2 + grid.margin + pi * bayW;
        placeOnFace(add, 'pier', face, px, yBase + (yTop - yBase) / 2, S.pierW, yTop - yBase, 0.18, w, d, { face: face });
      }
      for (var fl = 0; fl < floors; fl++) {
        var ft = floorTops[fl];
        var winH = Math.min(S.winH, ft.h - 0.9);
        var winY = ft.y0 + 0.75 + winH / 2;
        for (var bi = 0; bi < grid.n; bi++) {
          if (isEntryFace && fl === 0 && bi === entryIdx) continue; // door bay
          var lit = rand() < litRatio;
          placeOnFace(add, 'window', face, grid.centres[bi], winY, S.winW, winH, 0.1, w, d,
            { face: face, floor: fl, bay: bi, lit: lit });
          placeOnFace(add, 'sill', face, grid.centres[bi], winY - winH / 2 - 0.06, S.winW + 0.24, 0.12, 0.2, w, d,
            { face: face, floor: fl, bay: bi });
          windowCount++;
        }
      }
    });

    /* frieze + cornice: rhythm rule 2 — a calm band, then a projecting cap line */
    add('frieze', 0, yTop + 0.3, 0, w + 0.24, 0.6, d + 0.24);
    add('cornice', 0, yTop + 0.6 + S.corniceH / 2, 0, w + 0.7, S.corniceH, d + 0.7);
    var yCornice = yTop + 0.6 + S.corniceH;

    /* roof systems */
    var roofH = 0;
    if (roofKind === 'flat') {
      add('parapet', 0, yCornice + 0.35, 0, w + 0.3, 0.7, d + 0.3);
      add('roof', 0, yCornice + 0.06, 0, w - 0.4, 0.12, d - 0.4, { shape: 'flat' });
      roofH = 0.7;
    } else if (roofKind === 'gable') {
      roofH = clamp(Math.min(w, d) * 0.32, 1.2, 6);
      add('roof', 0, yCornice + roofH / 2, 0, w + 0.6, roofH, d + 0.6,
        { shape: 'gable', ridgeAxis: w >= d ? 'x' : 'z' });
    } else if (roofKind === 'hip') {
      roofH = clamp(Math.min(w, d) * 0.3, 1.2, 5.5);
      add('roof', 0, yCornice + roofH / 2, 0, w + 0.6, roofH, d + 0.6, { shape: 'hip' });
    } else if (roofKind === 'crown') {
      add('crown', 0, yCornice + 0.8, 0, w * 0.72, 1.6, d * 0.72);
      add('cornice', 0, yCornice + 1.75, 0, w * 0.78, 0.3, d * 0.78);
      add('roof', 0, yCornice + 1.96, 0, w * 0.7, 0.12, d * 0.7, { shape: 'flat' });
      roofH = 2.02;
    } else { // spire
      add('crown', 0, yCornice + 0.5, 0, w * 0.5, 1.0, d * 0.5);
      roofH = clamp(Math.max(w, d) * 0.5, 3, 12);
      add('roof', 0, yCornice + 1.0 + roofH / 2, 0, w * 0.44, roofH, d * 0.44, { shape: 'spire' });
      roofH += 1.0;
    }

    /* entry: door in the reserved bay, steps, optional portico columns (civic/hall) */
    var eb = entryBay || { face: 'front', centre: 0 };
    var doorH = Math.min(floorTops[0].h - 0.6, 3.2);
    placeOnFace(add, 'entry', eb.face, eb.centre, yBase + doorH / 2 + 0.25, entryWidth + 0.5, doorH + 0.5, 0.3, w, d, { face: eb.face });
    placeOnFace(add, 'door', eb.face, eb.centre, yBase + doorH / 2, entryWidth, doorH, 0.14, w, d, { face: eb.face });
    placeOnFace(add, 'step', eb.face, eb.centre, yBase - 0.12, entryWidth + 1.4, 0.24, 1.1, w, d, { face: eb.face, out: 0.55 });
    placeOnFace(add, 'step', eb.face, eb.centre, yBase - 0.32, entryWidth + 2.0, 0.2, 1.7, w, d, { face: eb.face, out: 0.85 });
    if (S.columns) {
      var colH = floorTops[0].h + 0.4;
      [-1, 1].forEach(function (sgn) {
        placeOnFace(add, 'column', eb.face, eb.centre + sgn * (entryWidth / 2 + 0.9), yBase + colH / 2, 0.45, colH, 0.45, w, d, { face: eb.face, out: 1.3 });
      });
      placeOnFace(add, 'trim', eb.face, eb.centre, yBase + colH + 0.2, entryWidth + 3.0, 0.4, 1.8, w, d, { face: eb.face, out: 1.3 });
    }

    /* trim phase: optional cloth banner on the entry face (materials cross-feed) */
    if (spec.banner) {
      placeOnFace(add, 'banner', eb.face, eb.centre, yTop - 1.6, Math.min(entryWidth, 2.2), 3.2, 0.06, w, d, { face: eb.face, out: 0.25 });
    }
    // corner trim strips tie the shaft corners (cheap silhouette detail)
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
      add('trim', c[0] * (w / 2 + 0.03), yBase + (yTop - yBase) / 2, c[1] * (d / 2 + 0.03), 0.16, yTop - yBase, 0.16);
    });

    var totalH = yCornice + roofH;
    var byKind = {};
    parts.forEach(function (p) { byKind[p.kind] = (byKind[p.kind] || 0) + 1; });
    // draw groups = distinct (kind, mat) pairs an instancing renderer needs: O(archetypes)
    var groups = {};
    parts.forEach(function (p) { groups[p.kind + '|' + p.mat] = true; });

    return {
      parts: parts,
      bounds: { w: w + 1.2, d: d + 1.2, h: totalH },
      stats: {
        parts: parts.length, windows: windowCount, floors: floors,
        heightM: totalH, byKind: byKind, drawGroups: Object.keys(groups).length,
        naiveDrawCalls: parts.length
      },
      spec: { w: w, d: d, floors: floors, style: style, roof: roofKind, entryFace: entryFace, faces: faces.slice(), seed: Math.round(finite(spec.seed, 1)) }
    };
  }

  // Place a facade part: `along` = offset along the face, `out` = proud of the wall plane.
  function placeOnFace(add, kind, face, along, y, pw, ph, pd, w, d, extra) {
    var out = (extra && extra.out != null) ? extra.out : pd / 2;
    var x, z, rotY = 0, ww = pw, dd = pd;
    if (face === 'front') { x = along; z = d / 2 + out; }
    else if (face === 'back') { x = -along; z = -(d / 2 + out); rotY = Math.PI; }
    else if (face === 'right') { x = w / 2 + out; z = -along; rotY = Math.PI / 2; ww = pd; dd = pw; }
    else { x = -(w / 2 + out); z = along; rotY = -Math.PI / 2; ww = pd; dd = pw; }
    var e = {}; if (extra) for (var k in extra) if (k !== 'out') e[k] = extra[k];
    e.rotY = rotY;
    return add(kind, x, y, z, ww, ph, dd, e);
  }

  /* ---- construction sequencing ------------------------------------------ */

  function sequence(building) {
    return building.parts.slice().sort(function (a, b) {
      return (a.phase - b.phase) || (a.order - b.order);
    });
  }

  // Reveal at build-time t in [0,1]: each part owns a slice of the timeline by phase;
  // progress ramps 0->1 inside its slice so a renderer can scale/slide it in.
  function visibleAt(building, t) {
    t = clamp(finite(t, 0), 0, 1);
    var seq = sequence(building);
    var n = seq.length;
    var out = [];
    for (var i = 0; i < n; i++) {
      var start = i / n, end = (i + 1) / n;
      if (t <= start) break; // progress 0 means not yet visible
      out.push({ part: seq[i], progress: clamp((t - start) / (end - start), 0, 1) });
    }
    return out;
  }

  /* ---- adapters to the existing city pipeline ---------------------------- */

  // Structural parts -> plan tiers [w_m, d_m, z0_m, h_m, ox_m, oy_m, type].
  // Plan convention (world-city-builder): oy is plan-north, world z = -oy*U, and a
  // tier's local offset rotates with the building; our local +z is "front", which is
  // plan-south, so oy = -z. z0 is the tier base height.
  function toTiers(building) {
    return building.parts.filter(function (p) { return p.structural; }).map(function (p) {
      return [round3(p.w), round3(p.d), round3(p.y - p.h / 2), round3(p.h), round3(p.x), round3(-p.z), p.tierType];
    });
  }

  // Structural parts -> planDistrict box shape in world units, placed at (x, z).
  function toBoxes(building, place) {
    place = place || {};
    var U = finite(place.U, 7 / 1.8);
    var cx = finite(place.x, 0), cz = finite(place.z, 0), rotY = finite(place.rotY, 0);
    var c = Math.cos(rotY), s = Math.sin(rotY);
    return building.parts.filter(function (p) { return p.structural; }).map(function (p) {
      // local (x, z) rotated by rotY about Y: wx = x*c + z*s, wz = -x*s + z*c
      var wx = p.x * c + p.z * s, wz = -p.x * s + p.z * c;
      return {
        x: cx + wx * U, z: cz + wz * U, y0: (p.y - p.h / 2) * U,
        w: p.w * U, d: p.d * U, h: p.h * U,
        rotY: rotY + (p.rotY || 0), type: p.tierType,
        kind: place.kind || 'tower', accent: place.accent || null,
        partKind: p.kind, partId: p.id
      };
    });
  }

  function round3(v) { return Math.round(v * 1000) / 1000; }

  var api = {
    composeBuilding: composeBuilding,
    sequence: sequence,
    visibleAt: visibleAt,
    toTiers: toTiers,
    toBoxes: toBoxes,
    PART_KINDS: PART_KINDS,
    PHASES: PHASES,
    MATERIAL_SLOTS: MATERIAL_SLOTS,
    STYLES: STYLES
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HarvestModularBuildings = api;
})(typeof window !== 'undefined' ? window : globalThis);
