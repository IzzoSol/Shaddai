/* world-building-accents.js — building detail + accents layer (2026-11-30).
 * Original accent geometry for the existing designed district GLBs: facade trim, window
 * frames/glow, roof accents, entry canopies, signage plates, gold/emerald accent lines
 * (matching the holographic window standard) and slice-stacked finials. The buildings
 * themselves are untouched — clusters appends ONE merged accent part per model type,
 * instanced with the building, so the citywide cost is one extra draw per type/LOD.
 * Pure plan() is Node-testable; buildPart() merges the plan into one vertex-coloured
 * geometry. Front of every sc-* model is +z in model space (interiors-v3 convention).
 */
(function (root) {
  'use strict';
  var GOLD = 0xd8a83c, GOLD_BRIGHT = 0xffd27a, EMERALD = 0x18c98a, EMERALD_DARK = 0x0b5c46,
    GLASS = 0x9fe8ff, WARM = 0xffc46b, DARK = 0x14202c, CREAM = 0xf2e8d5,
    FLAME_OUT = 0xff6a2a, FLAME_MID = 0xffa63c, FLAME_CORE = 0xffe6a3, EMBER = 0xff8a3c, GLOW_POOL = 0x8a4a1c;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function add(list, cx, cy, cz, sx, sy, sz, hex, tag, rz, ry) {
    if (!(sx > 0 && sy > 0 && sz > 0)) return;
    var b = { c: [cx, cy, cz], s: [sx, sy, sz], hex: hex, tag: tag || 'accent', rz: rz || 0, ry: ry || 0 };
    // per-pane glow variation (E5): deterministic position hash baked into vertex colour
    // at merge time — panes read lit/unlit-varied on the shared window material, no new slot.
    if (b.tag === 'window-glow') { var hs = Math.sin(cx * 12.9898 + cy * 78.233 + cz * 37.719) * 43758.5453, hf = hs - Math.floor(hs); b.shade = hf < 0.35 ? 0.32 + 0.23 * (hf / 0.35) : 0.95 + 0.45 * ((hf - 0.35) / 0.65); }   // Loop 6: two-band patterning — ~35% dim/unlit panes vs lit panes, so towers read patterned at night instead of uniformly dim
    list.push(b);
  }
  // fire boxes ride a separate merged geometry with a flickering shared material;
  // phase 0/1 splits flames across two materials so neighbouring braziers don't pulse in sync
  function addFire(list, cx, cy, cz, sx, sy, sz, hex, tag, rz, ry, phase) {
    if (!(sx > 0 && sy > 0 && sz > 0)) return;
    list.push({ c: [cx, cy, cz], s: [sx, sy, sz], hex: hex, tag: tag || 'flame', rz: rz || 0, ry: ry || 0, fire: phase ? 1 : 0 });
  }
  // slice-stacked flame: three shrinking rotated slices (outer/mid/core) seated on the bowl
  // rim (ember bed box reallocated to spire back/side window frames, E1 — the outer slice
  // already lands on the rim, so the bed was hidden inside the bowl)
  function flameStack(list, x, y, z, w, hgt, phase) {
    addFire(list, x, y + hgt * 0.30, z, w, hgt * 0.42, w, FLAME_OUT, 'flame', 0, Math.PI / 4, phase);
    addFire(list, x, y + hgt * 0.58, z, w * 0.68, hgt * 0.4, w * 0.68, FLAME_MID, 'flame', 0, 0, phase);
    addFire(list, x, y + hgt * 0.82, z, w * 0.4, hgt * 0.34, w * 0.4, FLAME_CORE, 'flame', 0, Math.PI / 4, phase);
  }
  // entry brazier: dark stand + gold bowl rim + flame + warm ground glow pool (emissive only, no light)
  function brazier(list, x, z, t, phase, s) {
    s = s || 1;
    var bw = Math.max(t * 3.2, 0.34) * s, bh = Math.max(t * 5, 0.62) * s;
    add(list, x, bh * 0.32, z, bw * 0.44, bh * 0.64, bw * 0.44, DARK, 'brazier');   // stand merged to one box (E1/E2 reallocation)
    add(list, x, bh * 0.72, z, bw, bh * 0.14, bw, GOLD, 'brazier-rim');
    flameStack(list, x, bh * 0.72, z, bw * 0.62, bh * 0.85, phase);
    addFire(list, x, 0.03, z, bw * 2.6, 0.05, bw * 2.6, GLOW_POOL, 'glow-pool', 0, Math.PI / 4, phase);
  }
  function entryBraziers(list, ex, t, s) {
    [-1, 1].forEach(function (sg, i) { brazier(list, sg * ex.hx * 0.55, ex.hz + t * 2.6, t, i, s); });
  }
  // horizontal ring band around the (possibly tapered) cross-section at height y
  function ring(list, y, hx, hz, t, bandH, hex, tag) {
    add(list, 0, y, hz + t * 0.4, hx * 2 + t * 1.6, bandH, t, hex, tag);
    add(list, 0, y, -hz - t * 0.4, hx * 2 + t * 1.6, bandH, t, hex, tag);
    add(list, -hx - t * 0.4, y, 0, t, bandH, hz * 2 + t * 1.6, hex, tag);
    add(list, hx + t * 0.4, y, 0, t, bandH, hz * 2 + t * 1.6, hex, tag);
  }
  // segmented ring that follows a round/elliptical cross-section (the spire is a tapered
  // round shaft — a rectangular ring floats off its corners)
  function segRing(list, y, hx, hz, t, bandH, hex, tag, seg) {
    seg = seg || 16;
    var circ = Math.PI * (hx + hz), len = circ / seg * 1.06;
    for (var i = 0; i < seg; i++) {
      var a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      var tx = -hx * sa, tz = hz * ca, tl = Math.sqrt(tx * tx + tz * tz) || 1;
      add(list, hx * ca + ca * t * 0.4, y, hz * sa + sa * t * 0.4, len, bandH, t, hex, tag, 0, Math.atan2(-tz / tl, tx / tl));
    }
  }
  // window glow panel with a finished frame on a +z face (2026-11-30 detail pass 2):
  // gold head + jamb pair + proud emerald sill ledge, glass recessed behind the frame
  // line so the window reads with depth up close instead of a flat slab.
  function windowPanel(list, x, y, z, w, h, t, tag) {
    var sg = z < 0 ? -1 : 1;   // frame stands proud of the glass on whichever face the panel sits
    // frame boxes run deep through the facade plane (inside pass): from inside, the
    // assembly reads as a finished reveal instead of a flat appliqué back.
    add(list, x, y, z - sg * t * 0.3, w + t * 2.2, h + t * 2.2, t * 0.35, DARK, 'window-reveal');   // E5: shallow dark reveal peeking past the frame line
    add(list, x, y, z, w, h, t * 0.45, GLASS, tag || 'window-glow');
    add(list, x, y + h / 2 + t * 0.4, z + sg * t * 0.1, w + t * 1.6, t * 0.85, t * 1.7, GOLD, 'window-frame');
    [-1, 1].forEach(function (s) { add(list, x + s * (w / 2 + t * 0.4), y, z + sg * t * 0.1, t * 0.85, h + t * 0.8, t * 1.7, GOLD, 'window-jamb'); });
    add(list, x, y, z + sg * t * 0.05, t * 0.6, h, t * 1.2, GOLD, 'window-mullion');   // Loop 2: divided-light centre bar
    add(list, x, y, z + sg * t * 0.05, w, t * 0.6, t * 1.2, GOLD, 'window-mullion');   // E5: horizontal rail — shopfront panes read as divided lights, not lit rectangles
    add(list, x, y - h / 2 - t * 0.45, z + sg * t * 0.15, w + t * 1.9, t * 0.6, t * 1.9, EMERALD, 'window-sill');
    add(list, x, y - h / 2 - t * 0.95, z + sg * t * 0.18, w + t * 2.1, t * 0.3, t * 2.0, GOLD_BRIGHT, 'window-sill-inlay');   // Loop 2: bright inlay line under the sill
  }
  // window panel on a ±x side face (thin in x, wide in z) — buildings are seen from every
  // side in the realm, so windows wrap the real faces instead of dressing the front only.
  function windowPanelSide(list, x, y, z, w, h, t) {
    var sg = x < 0 ? -1 : 1;
    add(list, x - sg * t * 0.3, y, z, t * 0.35, h + t * 2.2, w + t * 2.2, DARK, 'window-reveal');   // E5: shallow dark reveal
    add(list, x, y, z, t * 0.45, h, w, GLASS, 'window-glow');
    add(list, x + sg * t * 0.1, y + h / 2 + t * 0.4, z, t * 1.7, t * 0.85, w + t * 1.6, GOLD, 'window-frame');
    [-1, 1].forEach(function (s) { add(list, x + sg * t * 0.1, y, z + s * (w / 2 + t * 0.4), t * 1.7, h + t * 0.8, t * 0.85, GOLD, 'window-jamb'); });
    add(list, x + sg * t * 0.05, y, z, t * 1.2, h, t * 0.6, GOLD, 'window-mullion');
    add(list, x + sg * t * 0.05, y, z, t * 1.2, t * 0.6, w, GOLD, 'window-mullion');   // E5: horizontal rail
    add(list, x + sg * t * 0.15, y - h / 2 - t * 0.45, z, t * 1.9, t * 0.6, w + t * 1.9, EMERALD, 'window-sill');
    add(list, x + sg * t * 0.18, y - h / 2 - t * 0.95, z, t * 2.0, t * 0.3, w + t * 2.1, GOLD_BRIGHT, 'window-sill-inlay');
  }
  // window glow from the shared day clock (world-sky-v4 clockState shape): muted glass by
  // day, lit windows at golden hour, full glow at night. Pure + Node-testable.
  function windowGlowFor(cycle) {
    var night = cycle && cycle.night != null ? clamp(+cycle.night || 0, 0, 1) : (cycle && cycle.isNight ? 1 : 0);
    var golden = cycle && cycle.golden != null ? clamp(+cycle.golden || 0, 0, 1) : 0;
    var glow = clamp(night * 0.85 + golden * 0.5, 0, 1);
    // Loop 6: trimScalar on the SAME shared lamp curve as the dress module (1 + glow*0.9,
    // 1.765 at full night) — accents trim previously had no night lift, so city towers
    // read as dark masses with sparse panes after dark. Day trimScalar = 1 (no change).
    return { glow: glow, scalar: 0.55 + glow * 1.4, trimScalar: 1 + glow * 0.9 };
  }
  // Loop 7: pane hex per enterable type matches the interiors-v3 window-glow
  // family (world-interiors-v3 windowGlowFor: techlab cyan, office neutral,
  // civic gold, trade warm) so the exterior read matches the interior pool
  // family from outside. Hex only — counts/draws unchanged. Towers carry no
  // interior recipe and keep GLASS.
  function winHexFor(key) {
    var k = String(key || '');
    if (/techlab/.test(k)) return 0x9ffcff;
    if (/office/.test(k)) return 0xdfeaff;
    if (/civic/.test(k)) return 0xffe2a8;
    if (/storefront|market/.test(k)) return 0xffc37a;
    return GLASS;
  }
  // slice-stacked finial: stacked cross-sections shrinking upward, gold cap.
  // slim (towers at the box cap): two slices — emerald base + gold cap — freeing boxes
  // for ground finish and back/side window frames (E1/E2 reallocation).
  function sliceFinial(list, x, z, baseY, w, totalH, tag, slim) {
    var widths = slim ? [1, 0.55] : [1, 0.82, 0.64, 0.46], tones = slim ? [EMERALD, GOLD_BRIGHT] : [EMERALD_DARK, EMERALD, EMERALD, GOLD_BRIGHT], lh = totalH / widths.length;
    for (var i = 0; i < widths.length; i++) add(list, x, baseY + lh * (i + 0.5), z, w * widths[i], lh * 0.94, w * widths[i], tones[i], tag || 'slice-finial');
  }
  function profileAt(key, f) {
    if (key === 'sc-tower-spire') {
      var pts = [[0, 1], [0.25, 0.78], [0.5, 0.55], [0.75, 0.36], [1, 0.2]];
      for (var i = 1; i < pts.length; i++) if (f <= pts[i][0]) { var a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * ((f - a[0]) / (b[0] - a[0])); }
      return 0.2;
    }
    if (key === 'sc-tower-setback') return f < 0.38 ? 1 : f < 0.68 ? 0.76 : 0.52;
    if (key === 'sc-civic-tower') return f < 0.8 ? 1 : 0.88;
    return 1;
  }
  function entry(list, hw, hd, h, t, canopyY, signW, tag) {
    var cz = hd + t * 2.2;
    add(list, 0, canopyY, cz, hw * 0.62, t * 1.1, t * 5.2, DARK, tag || 'canopy');
    add(list, 0, canopyY + t * 0.75, cz + t * 2.2, hw * 0.62, t * 0.55, t * 0.8, GOLD, 'canopy-edge');
    add(list, 0, canopyY - t * 0.75, cz + t * 2.2, hw * 0.62, t * 0.45, t * 0.7, EMERALD, 'canopy-edge');
    [-1, 1].forEach(function (s) { add(list, s * hw * 0.30, canopyY - h * 0.035, hd + t * 0.7, t * 0.9, h * 0.07, t * 2.6, GOLD, 'canopy-bracket'); });
    var ph = Math.min(h * 0.05, 1.0), sy = canopyY + ph * 0.95;
    add(list, 0, sy, hd + t * 0.55, signW, ph, t * 0.7, DARK, 'sign-plate');
    add(list, 0, sy + ph * 0.56, hd + t * 0.55, signW + t, t * 0.6, t * 0.9, GOLD, 'sign-frame');
    add(list, 0, sy - ph * 0.56, hd + t * 0.55, signW + t, t * 0.6, t * 0.9, EMERALD, 'sign-frame');
    add(list, 0, sy, hd + t * 1.05, ph * 0.45, ph * 0.45, t * 0.5, GOLD_BRIGHT, 'sign-diamond', Math.PI / 4);
    [-1, 1].forEach(function (s) { add(list, s * hw * 0.42, canopyY * 0.5, hd + t * 0.5, t * 1.1, canopyY, t * 0.8, GOLD, 'entry-pilaster'); });
  }
  // finished door (2026-11-30 detail pass): jambs + lintel + threshold sill + jamb pulls.
  // Jambs/pulls sit outside the door corridor; the lintel clears the door head; the
  // threshold is a recessed sill plate at the facade line. mode: 'full' | 'tower' | 'sill'.
  function doorDetail(list, hw, hd, t, mode) {
    // jambs/lintel/transom run deep through the doorway plane (inside pass): the door
    // frame reads finished from inside looking out, not just from the street.
    if (mode !== 'sill') [-1, 1].forEach(function (s) { add(list, s * hw * 0.30, 1.55, hd + t * 0.2, t * 1.2, 3.1, t * 1.6, GOLD, 'door-frame'); });
    if (mode !== 'sill') add(list, 0, 3.18, hd + t * 0.2, hw * 0.64, t * 1.1, t * 1.6, GOLD, 'door-frame');
    add(list, 0, 3.42, hd + t * 0.25, hw * 0.5, t * 0.8, t * 1.3, EMERALD, 'door-transom');   // transom bar above the lintel, clears the door head
    add(list, 0, 0.09, hd - t * 0.8, hw * 0.56, 0.18, t * 1.0, EMERALD, 'door-threshold');
    if (mode === 'full' || mode === 'tower') [-1, 1].forEach(function (s) { add(list, s * hw * 0.285, 1.05, hd + t * 1.05, t * 0.7, 0.85, t * 0.5, GOLD_BRIGHT, 'door-handle'); });
  }

  // lower wall panel (2026-12-05 building-detail pass): dark inset + stone
  // rails/stiles on a ±z face (side=false) or ±x face (side=true), seated on
  // the measured extents so the wall foot reads panelled, not flat.
  function wallPanel(list, ex, t, side, sign, off, cy, pw, ph) {
    var railH = t * 0.7, stileW = t * 0.8;
    if (!side) {
      var z = sign * (ex.hz + t * 0.35);
      add(list, off, cy, z, pw, ph, t * 0.7, EMERALD_DARK, 'wall-panel');
      add(list, off, cy + ph / 2 + railH / 2, z, pw + stileW * 2, railH, t * 1.0, GOLD, 'wall-panel-rail');
      add(list, off, cy - ph / 2 - railH / 2, z, pw + stileW * 2, railH, t * 1.0, GOLD, 'wall-panel-rail');
      [-1, 1].forEach(function (s) { add(list, off + s * (pw / 2 + stileW / 2), cy, z, stileW, ph + railH * 2, t * 1.0, GOLD, 'wall-panel-rail'); });
    } else {
      var x = sign * (ex.hx + t * 0.35);
      add(list, x, cy, off, t * 0.7, ph, pw, EMERALD_DARK, 'wall-panel');
      add(list, x, cy + ph / 2 + railH / 2, off, t * 1.0, railH, pw + stileW * 2, GOLD, 'wall-panel-rail');
      add(list, x, cy - ph / 2 - railH / 2, off, t * 1.0, railH, pw + stileW * 2, GOLD, 'wall-panel-rail');
      [-1, 1].forEach(function (s) { add(list, x, cy, off + s * (pw / 2 + stileW / 2), t * 1.0, ph + railH * 2, stileW, GOLD, 'wall-panel-rail'); });
    }
  }
  // segmented base course above the plinth ring: short stone segments with
  // joints; front face segments flank the door corridor.
  function baseCourse(list, ex, t, y) {
    var segH = t * 1.1;
    [-0.66, -0.22, 0.22, 0.66].forEach(function (f) {
      add(list, f * ex.hx, y, -ex.hz - t * 0.4, ex.hx * 0.38, segH, t * 0.9, CREAM, 'base-course');
    });
    [-1, 1].forEach(function (s) {
      [-0.5, 0, 0.5].forEach(function (f) { add(list, s * (ex.hx + t * 0.4), y, f * ex.hz, t * 0.9, segH, ex.hz * 0.42, CREAM, 'base-course'); });
      add(list, s * ex.hx * 0.68, y, ex.hz + t * 0.4, ex.hx * 0.5, segH, t * 0.9, CREAM, 'base-course');
    });
  }

  function plan(size, key, profile) {
    var list = [], sx = Math.max(size.x || 1, 0.01), sz = Math.max(size.z || 1, 0.01), h = Math.max(size.y || 1, 0.01);
    var hw = sx / 2, hd = sz / 2, t = clamp(Math.min(sx, sz) * 0.014, 0.03, 0.2), bandH = clamp(h * 0.012, t * 0.8, t * 2.2);
    var i, f, p;
    // measured cross-section extents (from the real GLB vertices) beat the analytic taper:
    // bands/ribs/windows hug the actual surface instead of floating off it.
    function extAt(frac) {
      if (profile && profile.length) {
        var a = profile[0], b = profile[profile.length - 1];
        for (var j = 1; j < profile.length; j++) if (frac <= profile[j].f) { a = profile[j - 1]; b = profile[j]; break; }
        var k = b.f > a.f ? (frac - a.f) / (b.f - a.f) : 0;
        return { hx: a.hx + (b.hx - a.hx) * k, hz: a.hz + (b.hz - a.hz) * k };
      }
      var s = profileAt(key, frac);
      return { hx: hw * s, hz: hd * s };
    }
    if (key === 'sc-tower-spire' || key === 'sc-tower-setback' || key === 'sc-tower-slab' || key === 'sc-civic-tower') {
      var round = key === 'sc-tower-spire';
      // spire bands: the 0.06 ring (behind the entry canopy/transom zone) and the 0.93 ring
      // (under the finial) are reallocated to back/side window frames + corner quoins (E1/E2);
      // ground finish now carries the street-level read the low ring used to.
      var bands = round ? [0.18, 0.32, 0.48, 0.64, 0.8] : [0.08, 0.26, 0.44, 0.62, 0.8];
      bands.forEach(function (bf, bi) {
        var ex = extAt(bf), by = Math.max(h * bf, 3.3);   // lowest band stays above the door head
        if (round) segRing(list, by, ex.hx, ex.hz, t, bandH, bi % 2 ? EMERALD : GOLD, 'facade-band', 11);
        else ring(list, by, ex.hx, ex.hz, t, bandH, bi % 2 ? EMERALD : GOLD, 'facade-band');
      });
      // vertical ribs following the taper, seated BETWEEN window columns so no rib crosses
      // glass (detail pass 2: the old centre rib ran through the centre window). On the
      // round spire they sit ON the curved front in the gaps between arc windows.
      for (i = 1; i < bands.length - 1; i++) {   // lowest rib segment reallocated: quoins + plinth carry the ground read (E2)
        var f0 = bands[i], f1 = bands[i + 1];
        // seat ribs on the extents of the window row inside this segment: on a stepped
        // profile (setback) segment-mid extents drift ribs into the window columns.
        var em = extAt([0.24, 0.42, 0.6, 0.78][i] != null ? [0.24, 0.42, 0.6, 0.78][i] : (f0 + f1) / 2);
        var y0 = Math.max(h * f0, 3.1), y1 = h * f1, ym = (y0 + y1) / 2, segH = (y1 - y0) * 0.92;   // ribs start above the door head
        if (round) {
          [-0.24, 0.24].forEach(function (a) {
            add(list, (em.hx + t * 0.45) * Math.sin(a), ym, (em.hz + t * 0.45) * Math.cos(a), t * 1.1, segH, t * 0.8, EMERALD, 'facade-rib', 0, a);
          });
        } else {
          [-0.16, 0.16].forEach(function (xo) { add(list, xo * em.hx, ym, em.hz + t * 0.5, t * 1.0, segH, t * 0.8, GOLD_BRIGHT, 'facade-rib'); });
          [-1, 1].forEach(function (s) { add(list, s * em.hx * 0.94, ym, em.hz + t * 0.5, t * 0.9, segH, t * 0.8, EMERALD, 'facade-rib'); });
        }
      }
      [0.24, 0.42, 0.6, 0.78].forEach(function (wf) {
        var ew = extAt(wf), wy = h * wf, wh = h * 0.045;
        if (round) {
          [-0.48, 0, 0.48].forEach(function (a) {
            var px = (ew.hx + t * 0.4) * Math.sin(a), pz = (ew.hz + t * 0.4) * Math.cos(a);
            add(list, px, wy, pz, ew.hx * 0.3 + t, wh, t * 0.45, GLASS, 'window-glow', 0, a);
            add(list, (ew.hx + t * 0.35) * Math.sin(a), wy + wh / 2 + t * 0.4, (ew.hz + t * 0.35) * Math.cos(a), ew.hx * 0.3 + t * 2, t * 0.85, t * 2.05, GOLD_BRIGHT, 'window-frame', 0, a);
            add(list, (ew.hx + t * 0.45) * Math.sin(a), wy - wh / 2 - t * 0.45, (ew.hz + t * 0.45) * Math.cos(a), ew.hx * 0.3 + t * 2.4, t * 0.75, t * 2.2, EMERALD, 'window-sill', 0, a);
          });
          // back + side arc windows (narrower so the curved faces read clean). E1: every
          // back/side pane now carries the front's frame + sill finish, funded by the
          // reallocated low/crown band rings, lowest rib segment, slim finial and merged
          // brazier stands — the hero tower reads finished from behind and the sides too.
          [Math.PI - 0.48, Math.PI, Math.PI + 0.48, Math.PI / 2, -Math.PI / 2].forEach(function (a) {
            add(list, (ew.hx + t * 0.4) * Math.sin(a), wy, (ew.hz + t * 0.4) * Math.cos(a), ew.hx * 0.26 + t, wh, t * 0.45, GLASS, 'window-glow', 0, a);
            add(list, (ew.hx + t * 0.35) * Math.sin(a), wy + wh / 2 + t * 0.4, (ew.hz + t * 0.35) * Math.cos(a), ew.hx * 0.26 + t * 2, t * 0.85, t * 2.05, GOLD_BRIGHT, 'window-frame', 0, a);
            add(list, (ew.hx + t * 0.45) * Math.sin(a), wy - wh / 2 - t * 0.45, (ew.hz + t * 0.45) * Math.cos(a), ew.hx * 0.26 + t * 2.2, t * 0.75, t * 2.2, EMERALD, 'window-sill', 0, a);
          });
        } else {
          // framed window rows (detail pass 2): shared head strip + proud sill strip +
          // shared verticals between panes — full frame depth at the old box count.
          var ww = ew.hx * 0.22 + t;
          [1, -1].forEach(function (sd) {
            var fz = sd * (ew.hz + t * 0.4);
            [-0.32, 0, 0.32].forEach(function (xo) { add(list, xo * ew.hx, wy, fz, ww, wh, t * 0.45, GLASS, 'window-glow'); });
            // Loop 2 (zero-net at the 197/200 cap): layered materials + deeper reveals —
            // bright head, bright inner jambs over gold outer jambs, thicker proud sill.
            add(list, 0, wy + wh / 2 + t * 0.4, sd * (ew.hz + t * 0.35), ew.hx * 0.88, t * 0.85, t * 2.05, GOLD_BRIGHT, 'window-frame');
            add(list, 0, wy - wh / 2 - t * 0.45, sd * (ew.hz + t * 0.45), ew.hx * 0.9, t * 0.75, t * 2.2, EMERALD, 'window-sill');
            [-(0.32 * ew.hx + ww / 2 + t * 0.35), -0.16 * ew.hx, 0.16 * ew.hx, 0.32 * ew.hx + ww / 2 + t * 0.35].forEach(function (vx, vi) {
              add(list, vx, wy, sd * (ew.hz + t * 0.35), t * 0.9, wh + t * 1.7, t * 2.05, (vi === 1 || vi === 2) ? GOLD_BRIGHT : GOLD, 'window-jamb');
            });
          });
          var sw = ew.hz * 0.24 + t;
          [-1, 1].forEach(function (sd) {
            [-0.3, 0.3].forEach(function (zo) { add(list, sd * (ew.hx + t * 0.4), wy, zo * ew.hz, t * 0.45, wh, sw, GLASS, 'window-glow'); });
            add(list, sd * (ew.hx + t * 0.35), wy + wh / 2 + t * 0.4, 0, t * 2.05, t * 0.85, ew.hz * 0.86, GOLD_BRIGHT, 'window-frame');
            add(list, sd * (ew.hx + t * 0.45), wy - wh / 2 - t * 0.45, 0, t * 2.2, t * 0.75, ew.hz * 0.88, EMERALD, 'window-sill');
            [-1, 1].forEach(function (s2) { add(list, sd * (ew.hx + t * 0.35), wy, s2 * (0.3 * ew.hz + sw / 2 + t * 0.35), t * 2.05, wh + t * 1.7, t * 0.9, GOLD_BRIGHT, 'window-jamb'); });
          });
        }
      });
      var ee = extAt(0.13);
      entry(list, ee.hx, ee.hz, h, t, h * 0.13, ee.hx * 0.7, 'canopy');
      doorDetail(list, ee.hx, ee.hz, t, round ? 'sill' : 'tower');
      entryBraziers(list, ee, t, key === 'sc-civic-tower' ? 1.25 : 1);
      if (round) sliceFinial(list, 0, 0, h * 0.93, Math.max(extAt(0.93).hx * 1.5, t * 3), h * 0.05, 'roof-finial', true);
      else sliceFinial(list, 0, 0, h * 0.965, Math.min(sx, sz) * 0.06, h * 0.045, 'roof-finial', true);
    } else if (key === 'sc-office' || key === 'sc-office-mid') {
      // office-mid inverts the band/roof palette so the office pair reads apart at skyline distance (2026-12-01)
      var midSwap = key === 'sc-office-mid';
      [0.24, 0.42, 0.6, 0.78].forEach(function (bf, bi) { var ex = extAt(bf); ring(list, h * bf, ex.hx, ex.hz, t, bandH, (bi % 2 === 0) === midSwap ? EMERALD : GOLD, 'facade-band'); });   // lowest band above the door head
      var ef = extAt(0.55), es = extAt(0.5);
      [-0.64, -0.32, 0.32, 0.64].forEach(function (xo) { add(list, xo * ef.hx, h * 0.55, ef.hz + t * 0.45, t * 0.9, h * 0.62, t * 0.7, GOLD, 'facade-mullion'); });   // no centre mullion: the door owns the middle
      [-0.48, 0, 0.48].forEach(function (zo) { add(list, es.hx + t * 0.45, h * 0.5, zo * es.hz, t * 0.7, h * 0.72, t * 0.9, EMERALD, 'facade-mullion'); });
      // Loop 2: back + left-side mullions mirror the front/right (buildings are seen from every side)
      [-0.64, -0.32, 0.32, 0.64].forEach(function (xo) { add(list, xo * ef.hx, h * 0.55, -ef.hz - t * 0.45, t * 0.9, h * 0.62, t * 0.7, GOLD, 'facade-mullion'); });
      [-0.48, 0, 0.48].forEach(function (zo) { add(list, -es.hx - t * 0.45, h * 0.5, zo * es.hz, t * 0.7, h * 0.72, t * 0.9, EMERALD, 'facade-mullion'); });
      [0.28, 0.48, 0.68].forEach(function (wf) { var ew = extAt(wf), wy = h * wf, wh = h * 0.045;
        add(list, 0, wy, ew.hz + t * 0.4, ew.hx * 1.72, wh, t * 0.5, GLASS, 'window-glow'); add(list, 0, wy, -ew.hz - t * 0.4, ew.hx * 1.72, wh, t * 0.5, GLASS, 'window-glow');
        [1, -1].forEach(function (sd) { var fz = sd * (ew.hz + t * 0.3);
          add(list, 0, wy, sd * (ew.hz + t * 0.1), ew.hx * 1.84, wh + t * 2.2, t * 0.35, DARK, 'window-reveal');   // E5: dark reveal outline past the frame line
          add(list, 0, wy + wh / 2 + t * 0.35, fz, ew.hx * 1.76, t * 0.7, t * 1.7, GOLD, 'window-frame');
          add(list, 0, wy - wh / 2 - t * 0.35, fz, ew.hx * 1.76, t * 0.7, t * 1.7, GOLD, 'window-frame');
          add(list, 0, wy - wh / 2 - t * 0.85, sd * (ew.hz + t * 0.4), ew.hx * 1.8, t * 0.5, t * 1.9, EMERALD, 'window-sill');
          add(list, 0, wy - wh / 2 - t * 1.3, sd * (ew.hz + t * 0.42), ew.hx * 1.82, t * 0.28, t * 2.0, GOLD_BRIGHT, 'window-sill-inlay');
          [-0.43, 0, 0.43].forEach(function (xo) { add(list, xo * ew.hx, wy, sd * (ew.hz + t * 0.42), t * 0.9, wh, t * 1.2, GOLD, 'window-mullion'); }); }); });   // E5: ribbon subdivided into panes (rows sit above the door head)
      [0.38, 0.58].forEach(function (wf) { var ew2 = extAt(wf), wy2 = h * wf, wh2 = h * 0.045;
        add(list, ew2.hx + t * 0.4, wy2, 0, t * 0.5, wh2, ew2.hz * 1.6, GLASS, 'window-glow'); add(list, -ew2.hx - t * 0.4, wy2, 0, t * 0.5, wh2, ew2.hz * 1.6, GLASS, 'window-glow');
        [1, -1].forEach(function (sd) { add(list, sd * (ew2.hx + t * 0.35), wy2 + wh2 / 2 + t * 0.35, 0, t * 1.7, t * 0.7, ew2.hz * 1.64, GOLD, 'window-frame');   // side ribbons get the head frame the front/back already had
          add(list, sd * (ew2.hx + t * 0.1), wy2, 0, t * 0.35, wh2 + t * 2.2, ew2.hz * 1.72, DARK, 'window-reveal');   // E5: side reveal
          add(list, sd * (ew2.hx + t * 0.45), wy2 - wh2 / 2 - t * 0.85, 0, t * 1.9, t * 0.5, ew2.hz * 1.66, EMERALD, 'window-sill');
          add(list, sd * (ew2.hx + t * 0.47), wy2 - wh2 / 2 - t * 1.3, 0, t * 2.0, t * 0.28, ew2.hz * 1.68, GOLD_BRIGHT, 'window-sill-inlay');
          [-0.27, 0.27].forEach(function (zo) { add(list, sd * (ew2.hx + t * 0.42), wy2, zo * ew2.hz, t * 1.2, wh2, t * 0.6, GOLD, 'window-mullion'); }); }); });   // Loop 2: side ribbon dividers
      var er = extAt(0.985), er2 = extAt(0.945);
      ring(list, h * 0.985, er.hx, er.hz, t, bandH * 1.3, midSwap ? EMERALD : GOLD, 'roof-accent');
      ring(list, h * 0.945, er2.hx * 0.99, er2.hz * 0.99, t, bandH, midSwap ? GOLD : EMERALD, 'roof-accent');
      var eo = extAt(0.24);
      entry(list, eo.hx, eo.hz, h, t, h * 0.24, eo.hx * 0.8, 'canopy');
      doorDetail(list, eo.hx, eo.hz, t, 'full');
      entryBraziers(list, eo, t, 0.9);
      // lower wall panels under the first window row (front flanks keep the
      // door corridor clear; back pair mirrors) — 2026-12-05 detail pass.
      var ep = extAt(0.1);
      [-1, 1].forEach(function (s) { wallPanel(list, ep, t, false, 1, s * ep.hx * 0.58, 1.7, ep.hx * 0.34, 1.9); });
      [-1, 1].forEach(function (s) { wallPanel(list, ep, t, false, -1, s * ep.hx * 0.4, 1.7, ep.hx * 0.4, 1.9); });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) { sliceFinial(list, c[0] * er.hx * 0.82, c[1] * er.hz * 0.82, h, Math.min(sx, sz) * 0.07, h * 0.06, 'roof-finial'); });
    } else if (key === 'sc-storefront-s' || key === 'sc-storefront-l') {
      var ewS = extAt(0.52), esS = extAt(0.82), erS = extAt(0.985), ebS = extAt(0.05);
      // storefront-l GLB sign quad spans x 0.26-0.74 of the facade (half-width 0.488*hx) at
      // y 0.34-0.69 — the window row (y 0.52) sits inside that band, so the four front panes
      // flank the sign quad with narrower glass instead of covering the sign text (2026-12-01).
      var wins = key === 'sc-storefront-l' ? [-0.86, -0.62, 0.62, 0.86] : [-0.56, 0.56];
      var winW = key === 'sc-storefront-l' ? ewS.hx * 0.16 : ewS.hx * 0.26;
      wins.forEach(function (xo) { windowPanel(list, xo * ewS.hx, h * 0.52, ewS.hz + t * 0.45, winW, h * 0.2, t, 'window-glow'); });
      [-0.44, 0.44].forEach(function (zo) { windowPanelSide(list, ewS.hx + t * 0.45, h * 0.52, zo * ewS.hz, ewS.hz * 0.36, h * 0.2, t); windowPanelSide(list, -ewS.hx - t * 0.45, h * 0.52, zo * ewS.hz, ewS.hz * 0.36, h * 0.2, t); });
      [-0.4, 0.4].forEach(function (xo) { windowPanel(list, xo * ewS.hx, h * 0.52, -ewS.hz - t * 0.45, ewS.hx * 0.26, h * 0.2, t, 'window-glow'); });
      // kick panels under every shop window + segmented base course (2026-12-05
      // detail pass): the storefront wall foot reads panelled at eye level.
      var ek = extAt(0.2);
      wins.forEach(function (xo) {
        add(list, xo * ek.hx, h * 0.24, ek.hz + t * 0.35, winW * 0.92, h * 0.16, t * 0.7, EMERALD_DARK, 'kick-panel');
        add(list, xo * ek.hx, h * 0.155, ek.hz + t * 0.4, winW + t * 1.6, t * 0.7, t, GOLD, 'kick-panel-rail');
      });
      [-0.4, 0.4].forEach(function (xo) {
        add(list, xo * ek.hx, h * 0.24, -ek.hz - t * 0.35, ek.hx * 0.24, h * 0.16, t * 0.7, EMERALD_DARK, 'kick-panel');
        add(list, xo * ek.hx, h * 0.155, -ek.hz - t * 0.4, ek.hx * 0.26 + t * 1.6, t * 0.7, t, GOLD, 'kick-panel-rail');
      });
      [-1, 1].forEach(function (s) { [-0.44, 0.44].forEach(function (zo) {
        add(list, s * (ek.hx + t * 0.35), h * 0.24, zo * ek.hz, t * 0.7, h * 0.16, ek.hz * 0.33, EMERALD_DARK, 'kick-panel');
        add(list, s * (ek.hx + t * 0.4), h * 0.155, zo * ek.hz, t, t * 0.7, ek.hz * 0.36 + t * 1.6, GOLD, 'kick-panel-rail');
      }); });
      baseCourse(list, extAt(0.06), t, Math.max(h * 0.06, t * 1.6));
      // sign mounted proud on standoff brackets so it reads as a fitted sign over the GLB band, not an overlay (2026-12-01)
      [-0.55, 0.55].forEach(function (xo) { add(list, xo * esS.hx, h * 0.82, esS.hz + t * 0.5, t * 0.8, h * 0.1, t * 1.1, GOLD, 'sign-frame'); });
      add(list, 0, h * 0.82, esS.hz + t * 1.15, esS.hx * 1.36, h * 0.11, t * 0.6, DARK, 'sign-plate');
      add(list, 0, h * 0.885, esS.hz + t * 1.15, esS.hx * 1.4, t * 0.7, t * 0.8, GOLD, 'sign-frame');
      add(list, 0, h * 0.755, esS.hz + t * 1.15, esS.hx * 1.4, t * 0.7, t * 0.8, EMERALD, 'sign-frame');
      [-0.48, 0, 0.48].forEach(function (xo) { add(list, xo * esS.hx, h * 0.82, esS.hz + t * 1.55, h * 0.05, h * 0.05, t * 0.5, GOLD_BRIGHT, 'sign-diamond', Math.PI / 4); });
      entry(list, ewS.hx, ewS.hz, h, t, h * 0.36, ewS.hx * 0.5, 'canopy');
      doorDetail(list, ewS.hx, ewS.hz, t, 'full');
      entryBraziers(list, ewS, t, 1.1);
      ring(list, h * 0.985, erS.hx, erS.hz, t, bandH * 1.2, GOLD, 'roof-accent');
      [-1, 1].forEach(function (s) { add(list, s * ebS.hx * 0.6, h * 0.03, ebS.hz + t * 0.4, ebS.hx * 0.68, h * 0.035, t * 0.6, GOLD, 'base-trim'); });
      [-1, 1].forEach(function (s) { sliceFinial(list, s * erS.hx * 0.86, erS.hz * 0.8, h, Math.min(sx, sz) * 0.08, h * 0.09, 'roof-finial'); });
    } else if (key === 'sc-market') {
      var erM = extAt(0.97), erM2 = extAt(0.9), efM = extAt(0.8);
      ring(list, h * 0.97, erM.hx, erM.hz, t, bandH * 1.4, GOLD, 'roof-accent');
      ring(list, h * 0.9, erM2.hx * 0.99, erM2.hz * 0.99, t, bandH, EMERALD, 'roof-accent');
      for (i = 0; i < 7; i++) add(list, -erM.hx * 0.72 + i * erM.hx * 0.24, h * 1.005, 0, t * 1.2, bandH * 0.8, erM.hz * 1.8, GOLD_BRIGHT, 'roof-rib');
      add(list, 0, h * 0.8, efM.hz + t * 0.6, efM.hx * 0.8, h * 0.11, t * 0.7, DARK, 'sign-plate');
      add(list, 0, h * 0.86, efM.hz + t * 0.6, efM.hx * 0.84, t * 0.7, t * 0.9, GOLD, 'sign-frame');
      add(list, 0, h * 0.74, efM.hz + t * 0.6, efM.hx * 0.84, t * 0.7, t * 0.9, EMERALD, 'sign-frame');
      add(list, 0, h * 0.8, efM.hz + t * 1.1, h * 0.05, h * 0.05, t * 0.5, GOLD_BRIGHT, 'sign-diamond', Math.PI / 4);
      for (i = 0; i < 6; i++) {
        var lx = -efM.hx * 0.75 + i * efM.hx * 0.3;
        add(list, lx, h * 0.66, efM.hz + t * 1.2, t * 2.2, h * 0.07, t * 2.2, WARM, 'lantern');
        add(list, lx, h * 0.705, efM.hz + t * 1.2, t * 2.8, t * 0.7, t * 2.8, GOLD, 'lantern-cap');
        addFire(list, lx, h * 0.66, efM.hz + t * 1.2, t * 1.1, h * 0.05, t * 1.1, FLAME_CORE, 'flame', 0, Math.PI / 4, i % 2);
      }
      for (i = 0; i < 5; i++) add(list, -efM.hx * 0.64 + i * efM.hx * 0.32, h * 0.6, efM.hz + t * 1.6, efM.hx * 0.26, t * 0.8, t * 4.2, i % 2 ? EMERALD : GOLD, 'stall-canopy');
      // market warmth: braziers along the front walk (outside the door corridor)
      [-0.82, -0.4, 0.4, 0.82].forEach(function (xo, bi) { brazier(list, xo * efM.hx, efM.hz + t * 2.8, t, bi % 2, 1.15); });
      // lower wall panels + base course (2026-12-05 detail pass)
      var em = extAt(0.15);
      [-0.55, 0, 0.55].forEach(function (f) { wallPanel(list, em, t, false, 1, f * em.hx, h * 0.24, em.hx * 0.3, h * 0.2); });
      [-0.4, 0.4].forEach(function (f) { wallPanel(list, em, t, false, -1, f * em.hx, h * 0.24, em.hx * 0.34, h * 0.2); });
      baseCourse(list, extAt(0.06), t, Math.max(h * 0.06, t * 1.6));
    } else if (key === 'sc-techlab') {
      var efT = extAt(0.5), erT = extAt(0.985);
      [0.3, 0.5, 0.7].forEach(function (wf, wi) { var ew = extAt(wf); add(list, 0, h * wf, ew.hz + t * 0.45, ew.hx * (1.0 + wi * 0.24), t * 0.9, t * 0.6, EMERALD, 'circuit-line'); });
      [-0.48, 0, 0.48].forEach(function (xo) { add(list, xo * efT.hx, h * 0.5, efT.hz + t * 0.45, t * 0.9, h * 0.5, t * 0.6, EMERALD, 'circuit-line'); });
      [[-0.48, 0.3], [0, 0.5], [0.48, 0.7], [0, 0.3]].forEach(function (n) { var ew = extAt(n[1]); add(list, n[0] * ew.hx, h * n[1], ew.hz + t * 0.7, t * 2.2, t * 2.2, t * 0.6, GOLD_BRIGHT, 'circuit-node', Math.PI / 4); });
      [-0.6, 0.6].forEach(function (xo) { var ew = extAt(0.62); windowPanel(list, xo * ew.hx, h * 0.62, ew.hz + t * 0.45, ew.hx * 0.24, h * 0.14, t, 'window-glow'); windowPanel(list, xo * ew.hx, h * 0.62, -ew.hz - t * 0.45, ew.hx * 0.24, h * 0.14, t, 'window-glow'); });
      [-1, 1].forEach(function (s) { var ew = extAt(0.45); windowPanelSide(list, s * (ew.hx + t * 0.45), h * 0.45, 0, ew.hz * 0.5, h * 0.12, t); });
      ring(list, h * 0.985, erT.hx, erT.hz, t, bandH * 1.2, EMERALD, 'roof-accent');
      sliceFinial(list, 0, 0, h, Math.min(sx, sz) * 0.1, h * 0.08, 'roof-antenna');
      [-1, 1].forEach(function (s) { sliceFinial(list, s * erT.hx * 0.8, -erT.hz * 0.7, h, Math.min(sx, sz) * 0.06, h * 0.07, 'roof-finial'); });
      entry(list, efT.hx, efT.hz, h, t, h * 0.26, efT.hx * 0.6, 'canopy');
      doorDetail(list, efT.hx, efT.hz, t, 'full');
      // lower wall panels + base course (2026-12-05 detail pass)
      var et = extAt(0.1);
      [-1, 1].forEach(function (s) { wallPanel(list, et, t, false, 1, s * et.hx * 0.58, h * 0.13, et.hx * 0.32, h * 0.12); });
      [-1, 1].forEach(function (s) { wallPanel(list, et, t, false, -1, s * et.hx * 0.4, h * 0.13, et.hx * 0.36, h * 0.12); });
      baseCourse(list, extAt(0.05), t, Math.max(h * 0.05, t * 1.6));
    } else if (key === 'sc-garden') {
      var eg1 = extAt(0.92), eg2 = extAt(0.78);
      ring(list, h * 0.92, eg1.hx * 0.99, eg1.hz * 0.99, t, bandH, GOLD, 'planter-trim');
      ring(list, h * 0.78, eg2.hx * 0.99, eg2.hz * 0.99, t, bandH * 0.8, EMERALD, 'planter-trim');
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c, ci) {
        add(list, c[0] * hw * 0.82, h * 0.3, c[1] * hd * 0.82, t * 1.4, h * 0.6, t * 1.4, DARK, 'lantern-post');
        add(list, c[0] * hw * 0.82, h * 0.68, c[1] * hd * 0.82, t * 3, h * 0.12, t * 3, WARM, 'lantern');
        addFire(list, c[0] * hw * 0.82, h * 0.68, c[1] * hd * 0.82, t * 1.4, h * 0.09, t * 1.4, FLAME_CORE, 'flame', 0, Math.PI / 4, ci % 2);
        sliceFinial(list, c[0] * hw * 0.82, c[1] * hd * 0.82, h * 0.76, t * 4, h * 0.16, 'slice-finial');
      });
      // planter wall panels + base course (2026-12-05 detail pass)
      var eg = extAt(0.3);
      wallPanel(list, eg, t, false, 1, 0, h * 0.3, eg.hx * 0.7, h * 0.3);
      wallPanel(list, eg, t, false, -1, 0, h * 0.3, eg.hx * 0.7, h * 0.3);
      wallPanel(list, eg, t, true, 1, 0, h * 0.3, eg.hz * 0.7, h * 0.3);
      wallPanel(list, eg, t, true, -1, 0, h * 0.3, eg.hz * 0.7, h * 0.3);
      baseCourse(list, extAt(0.08), t, Math.max(h * 0.08, t * 1.4));
    }
    // finished base: plinth ring seated on the measured ground cross-section (every type;
    // towers sit near the box cap, so the plinth is a lean 4-box ring) + corner quoin
    // stacks where the cap allows — the building meets the ground finished, not raw.
    var eb = extAt(0.02), py = Math.max(h * 0.02, t * 1.2), ph2 = bandH * 1.6;
    if (!list.length) { var tags0 = {}; return { boxes: list, stats: { key: key, boxes: 0, tris: 0, fireBoxes: 0, windows: 0, tags: tags0 } }; }
    // back + sides full; front split so the door corridor stays clear
    add(list, 0, py, -eb.hz - t * 0.4, eb.hx * 2 + t * 1.6, ph2, t, GOLD, 'base-plinth');
    [-1, 1].forEach(function (s) { add(list, s * (eb.hx + t * 0.4), py, 0, t, ph2, eb.hz * 2 + t * 1.6, GOLD, 'base-plinth'); });
    // E2: gates are budget-exact (front pair +2, quoin stacks +8 against the 200 cap) so
    // towers that funded headroom by reallocation keep their street-level finish.
    if (list.length <= 198) {
      if (/tower|civic/.test(key)) {
        // towers at the cap: the front plinth pair becomes panelled base panels
        // (dark inset + gold rail per flank, +2 net) so the street-level wall
        // foot reads finished without breaking the 200-box budget.
        [-1, 1].forEach(function (s) {
          add(list, s * eb.hx * 0.62, py + ph2 * 0.55, eb.hz + t * 0.35, eb.hx * 0.66, ph2 * 1.7, t * 0.7, EMERALD_DARK, 'wall-panel');
          add(list, s * eb.hx * 0.62, py + ph2 * 1.5, eb.hz + t * 0.4, eb.hx * 0.72, t * 0.7, t, GOLD, 'wall-panel-rail');
        });
      } else [-1, 1].forEach(function (s) { add(list, s * eb.hx * 0.62, py, eb.hz + t * 0.4, eb.hx * 0.72, ph2, t, GOLD, 'base-plinth'); });
    }
    if (list.length <= 192) {
      if (key === 'sc-tower-spire') {
        // round shaft: quoins seat on the ellipse diagonals (square corners float off the
        // taper), short enough to stay in contact as the shaft narrows, caps stepped inward
        for (var qi = 0; qi < 4; qi++) {
          var qa = Math.PI / 4 + qi * Math.PI / 2, qry = Math.PI / 2 - qa;
          add(list, eb.hx * 0.96 * Math.cos(qa), h * 0.04, eb.hz * 0.96 * Math.sin(qa), t * 1.9, h * 0.065, t * 1.9, EMERALD_DARK, 'corner-quoin', 0, qry);
          add(list, eb.hx * 0.94 * Math.cos(qa), h * 0.0725 + t * 0.55, eb.hz * 0.94 * Math.sin(qa), t * 2.2, t * 1.1, t * 2.2, GOLD, 'corner-quoin-cap', 0, qry);
        }
      } else {
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
          add(list, c[0] * (eb.hx + t * 0.3), h * 0.09, c[1] * (eb.hz + t * 0.3), t * 1.6, h * 0.16, t * 1.6, EMERALD_DARK, 'corner-quoin');
          add(list, c[0] * (eb.hx + t * 0.3), h * 0.17 + t * 0.55, c[1] * (eb.hz + t * 0.3), t * 1.9, t * 1.1, t * 1.9, GOLD, 'corner-quoin-cap');
        });
      }
    }
    var _wh = winHexFor(key);   // Loop 7: pane family per enterable type (hex only)
    list.forEach(function (b) { if (b.tag === 'window-glow') b.hex = _wh; });
    var tags = {}, fireBoxes = 0;
    list.forEach(function (b) { tags[b.tag] = (tags[b.tag] || 0) + 1; if (b.fire != null) fireBoxes++; });
    return { boxes: list, stats: { key: key, boxes: list.length, tris: list.length * 12, fireBoxes: fireBoxes, windows: tags['window-glow'] || 0, tags: tags } };
  }

  // measured cross-sections from the model's own baked vertices (base-centred model space)
  function measureProfile(size, parts) {
    if (!parts || !parts.length) return null;
    var h = Math.max(size.y || 1, 0.01), samples = [], fracs = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    fracs.forEach(function (f) {
      var y = f * h, tol = h * 0.035, hx = 0, hz = 0;
      parts.forEach(function (pt) {
        var pa = pt.geo && pt.geo.attributes && pt.geo.attributes.position;
        if (!pa) return;
        for (var i = 0; i < pa.count; i++) {
          if (Math.abs(pa.getY(i) - y) > tol) continue;
          hx = Math.max(hx, Math.abs(pa.getX(i))); hz = Math.max(hz, Math.abs(pa.getZ(i)));
        }
      });
      samples.push({ f: f, hx: hx, hz: hz });
    });
    // fill empty slices from the nearest measured neighbour (long faces have sparse vertices)
    for (var i = 0; i < samples.length; i++) {
      if (samples[i].hx > 0) continue;
      var best = null, bd = 1e9;
      samples.forEach(function (s) { if (s.hx > 0 && Math.abs(s.f - samples[i].f) < bd) { bd = Math.abs(s.f - samples[i].f); best = s; } });
      if (best) { samples[i].hx = best.hx; samples[i].hz = best.hz; }
    }
    return samples.some(function (s) { return s.hx > 0; }) ? samples : null;
  }

  // E4 material slots (realm-material-binding: metals bind as true conductors, metalness 1
  // with the vertex colour as F0 tint; matte slots stay dielectric). Three shared slots
  // total for static accents + glass: metal trim / matte dark / glass-adjacent (windowMat).
  // No per-building clones; the split costs at most one extra merged draw per type.
  var MATERIAL_SLOTS = {
    metal: { roughness: 0.32, metalness: 1 },
    matte: { roughness: 0.85, metalness: 0, emissive: 0x06251c, emissiveIntensity: 0.5 }
  };
  function slotFor(hex) { return (hex === GOLD || hex === GOLD_BRIGHT) ? 'metal' : 'matte'; }
  var metalMat = null, matteMat = null, fireMats = null, windowMat = null;
  function mergeBoxes(THREE, boxes) {
    var P = [], N = [], C = [], col = new THREE.Color(), m4 = new THREE.Matrix4(), e = new THREE.Euler();
    boxes.forEach(function (b) {
      var g = new THREE.BoxGeometry(b.s[0], b.s[1], b.s[2]).toNonIndexed();
      e.set(0, b.ry || 0, b.rz || 0);
      m4.makeRotationFromEuler(e); m4.setPosition(b.c[0], b.c[1], b.c[2]);
      g.applyMatrix4(m4);
      var pa = g.attributes.position, na = g.attributes.normal;
      col.setHex(b.hex); if (b.shade) col.multiplyScalar(b.shade);   // E5 per-pane variation
      for (var i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); N.push(na.getX(i), na.getY(i), na.getZ(i)); C.push(col.r, col.g, col.b); }
      g.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    return geo;
  }
  function ensureMats(THREE) {
    metalMat = metalMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: MATERIAL_SLOTS.metal.roughness, metalness: MATERIAL_SLOTS.metal.metalness });
    matteMat = matteMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: MATERIAL_SLOTS.matte.roughness, metalness: MATERIAL_SLOTS.matte.metalness, emissive: MATERIAL_SLOTS.matte.emissive, emissiveIntensity: MATERIAL_SLOTS.matte.emissiveIntensity });
    fireMats = fireMats || [0, 1].map(function () { return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }); });
    // window glass rides its own shared material so the day clock can light every real
    // building's windows together (muted glass by day, lit at dusk/night) — one material,
    // zero extra lights. Colour scalar >1 at night reads as glow under ACES.
    windowMat = windowMat || new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    windowMat.color.setScalar(windowGlowFor(null).scalar);
  }
  function updateWindows(cycle) {
    if (!windowMat) return windowGlowFor(cycle);
    var g = windowGlowFor(cycle);
    windowMat.color.setScalar(g.scalar);
    // Loop 6: shared-material trim lift on the same curve — zero new lights/draws.
    if (metalMat) metalMat.color.setScalar(g.trimScalar);
    if (matteMat) matteMat.color.setScalar(g.trimScalar);
    return g;
  }
  // shared-material flicker: two phases so neighbouring flames don't pulse in lockstep.
  // Emissive/basic only — fire adds NO point lights citywide (perf budget).
  var _lastFireT = 0;
  function updateFire(t) {
    if (!fireMats) return;
    /* finite seam (2026-12-04 buildings slice): NaN/Infinity t NaNed the
       shared flame colour via setScalar(NaN). Bad t reuses the last finite
       time; valid t is bit-identical. Bounded seam (2026-12-06): a huge
       finite t overflowed t*11.3..t*27.1 to Infinity and NaNed the colour
       the same way; t wraps at 200π (all four flicker frequencies are
       multiples of 0.01, so every phase is preserved). */
    if (isFinite(t)) _lastFireT = t; t = _lastFireT;
    if (t > 1e6 || t < -1e6) t = t % (200 * Math.PI);
    var a = 0.94 + 0.11 * Math.sin(t * 11.3) + 0.05 * Math.sin(t * 23.7 + 1.3);
    var b = 0.94 + 0.11 * Math.sin(t * 12.9 + 2.4) + 0.05 * Math.sin(t * 27.1);
    fireMats[0].color.setScalar(a); fireMats[1].color.setScalar(b);
  }
  function buildPart(THREE, size, key, parts) {
    if (!THREE) return null;
    var p = plan(size, key, measureProfile(size, parts));
    if (!p.boxes.length) return null;
    ensureMats(THREE);
    var stat = [], trim = [], f0 = [], f1 = [], win = [];
    p.boxes.forEach(function (b) { if (b.fire === 0) f0.push(b); else if (b.fire === 1) f1.push(b); else if (b.tag === 'window-glow') win.push(b); else if (slotFor(b.hex) === 'metal') stat.push(b); else trim.push(b); });
    var out = { geo: mergeBoxes(THREE, stat), mat: metalMat, stats: p.stats, fire: [] };
    if (trim.length) out.trim = { geo: mergeBoxes(THREE, trim), mat: matteMat };   // E4: the one extra merged draw per type
    if (win.length) out.window = { geo: mergeBoxes(THREE, win), mat: windowMat };
    if (f0.length) out.fire.push({ geo: mergeBoxes(THREE, f0), mat: fireMats[0] });
    if (f1.length) out.fire.push({ geo: mergeBoxes(THREE, f1), mat: fireMats[1] });
    return out;
  }
  // one-off brazier group for landmarks (anvil forge glow / hearth plaza), same shared materials
  function buildBrazierGroup(THREE, scaleM) {
    if (!THREE) return null;
    ensureMats(THREE);
    var list = [], s = (scaleM || 1.4) / 1.4;
    brazier(list, 0, 0, 0.2, 0, s * 2.2);
    var stat = list.filter(function (b) { return b.fire == null && slotFor(b.hex) === 'metal'; }), trim = list.filter(function (b) { return b.fire == null && slotFor(b.hex) !== 'metal'; }), fire = list.filter(function (b) { return b.fire != null; });
    var g = new THREE.Group(); g.name = 'accent-brazier';
    var m1 = new THREE.Mesh(mergeBoxes(THREE, stat), metalMat); m1.castShadow = true; g.add(m1);
    var m0 = new THREE.Mesh(mergeBoxes(THREE, trim), matteMat); m0.castShadow = true; g.add(m0);
    var m2 = new THREE.Mesh(mergeBoxes(THREE, fire), fireMats[0]); g.add(m2);
    return g;
  }

  var api = { plan: plan, buildPart: buildPart, buildBrazierGroup: buildBrazierGroup, updateFire: updateFire, updateWindows: updateWindows, windowGlowFor: windowGlowFor, profileAt: profileAt, measureProfile: measureProfile, MATERIAL_SLOTS: MATERIAL_SLOTS, slotFor: slotFor, COLORS: { GOLD: GOLD, GOLD_BRIGHT: GOLD_BRIGHT, EMERALD: EMERALD, EMERALD_DARK: EMERALD_DARK, GLASS: GLASS, WARM: WARM, DARK: DARK, CREAM: CREAM, FLAME_OUT: FLAME_OUT, FLAME_MID: FLAME_MID, FLAME_CORE: FLAME_CORE } };
  if (root) root.WorldBuildingAccents = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
