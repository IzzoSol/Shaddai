/* world-realm-dress.js — realm DRESSING authored in Blender, placed around every ring station (2026-10-22).
 *
 *   window.WorldRealmDress.build({ THREE, GLTFLoader, scene, transit, heightAt, getPlayer }) -> Promise<{ group, stats }>
 *
 * Source of truth: docs/blender/realm-scenes-20261022.blend — one Blender scene per realm, built from world-realm-kits.js's own
 * layout (station at the origin, Blender X = station-local x, Blender -Y = station-local z toward the lift/city, Z-rotation = yaw).
 * Everything in a scene's DRESS_<realm> collection is exported by tools/blender_dress_export.py to
 *   /assets/world/realm-dress-v1.json  { realms: { <realm>: [ { file, x, z, yaw, h | s, col } ] } }   (metres, degrees)
 * Each file is normalized once (footprint centred, feet on the ground); h = real height in metres (else s = raw scale).
 * so the owner arranges a realm in Blender and the game shows exactly that. Same transform as world-realm-kits placements().
 * Pass meshopt (MeshoptDecoder) + draco (DRACOLoader): most model-viewer GLBs are meshopt-compressed and fail without it.
 * Perf: each GLB parses once per session (shared load cache, Pass 18); every mesh primitive of a file is ONE InstancedMesh per station town (draw calls stay flat);
 * a town group is hidden beyond VIEW_M. col (metres, 0 = walk-through) pushes a circle collider. ?realmdress=0 = off.
 */
(function (root) {
  function _f32(g, THREE) { Object.keys(g.attributes).forEach(function (k) { var a = g.attributes[k]; if (k === 'skinIndex' || k === 'skinWeight' || (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute)) return; var s = a.itemSize, out = new Float32Array(a.count * s); for (var i = 0; i < a.count; i++) for (var j = 0; j < s; j++) out[i * s + j] = a.getComponent ? a.getComponent(i, j) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][j]; g.setAttribute(k, new THREE.BufferAttribute(out, s)); }); return g; }   /* 2026-10-24: packed GLBs (KHR_mesh_quantization) store int16 normalized vertices; copying them into world space clamped them into spikes - convert the merge copy to float first */

  'use strict';
  var PM = 7 / 1.8, VIEW_M = 1200, DATA = '/assets/world/realm-dress-v1.json?v=20261023f', TOWNS2 = '/assets/world/realm-towns-v2.json?v=20261023a';
  // GLB load cache (Pass 18, 2026-11-28): one shared parse per file for the session, across builds and across the
  // dress + towns placements of the same kit (world-dragons glbCache pattern). The cached master scene is never
  // placed; each build works on a clone, and placements stay independent (InstancedMesh matrices, per-entry
  // colliders and hook registrations below are unchanged).
  var _glbCache = {};   // file -> Promise<gltf|null>
  function loadGLB(loader, file, stats) {
    var p = _glbCache[file];
    if (p) { stats.cacheHits++; return p; }
    stats.cacheMisses++;
    p = new Promise(function (res) { loader.load(file, res, undefined, function () { res(null); }); });
    _glbCache[file] = p;
    p.then(function (g) { if (!g && _glbCache[file] === p) delete _glbCache[file]; });   // a failed load stays retryable on the next build
    return p;
  }
  // REALM BUILDING WINDOWS + STYLE (2026-11-30): windows seated on each kit building's measured
  // bounds (front/back/sides), lit by the shared day clock; style identity per realm from
  // Israel's references — desert = sand-worn parapet + dust skirt + warm windows (Desert
  // Terminal), arctic/snow = snow roof cap + warm windows (snow outpost), void = dark trim +
  // violet windows against the dark masses (purple vortex). Pure plan, Node-testable.
  function realmStyle(realm) {
    var r = String(realm || '').replace('town2:', '');
    // frame = window/door frame colour with real contrast against the realm's masses
    // (detail pass 2: sand-on-sand and near-black void trim read invisible up close).
    // Loop 2 (2026-11-30): accent = the one jewel-tone inlay line per realm (desert teal,
    // void celestial gold, snow amber); depth = frame reveal depth factor — the void
    // close frame was too dark to judge, so void frames go brighter + deeper with gold
    // trim instead of near-black (themed-homes brief: gold celestial detail on dark).
    if (/desert|sand/.test(r)) return { key: 'desert', win: 0xffc46b, trim: 0xc9a06a, frame: 0x8a6a3e, accent: 0x2e8f86, depth: 1.15, roof: 0xb98d54, dust: true };
    // Loop 3 (2026-11-30): snow/forest/forge brought to the desert/void density bar.
    // Snow frame goes deep slate (pale-on-pale read invisible on the white masses),
    // parapet trim mid ice-blue; forest gets its own bark-timber + moss identity
    // (it previously fell through to the generic gold default); forge trim lifts
    // from near-black basalt to ember copper so the parapet/transom read at dusk.
    if (/arctic|snow|ice/.test(r)) return { key: 'snow', win: 0xffd9a0, trim: 0x7fa8c0, frame: 0x3e5f75, accent: 0xffc46b, depth: 1.2, roof: 0xf4f8fb, dust: false };
    // Loop 11 (2026-12-01): void was the last family without door lanterns and
    // carried the weakest frame/glass separation left — frame 0xa78bfa (lum
    // 0.336) sat at nearly the window value 0xb98cff (0.363), frame/win 1.07,
    // frame/trim 1.24, so frames, mullions and pilasters merged into the
    // violet glass up close. Ladder rebuilt in the same violet/celestial-gold
    // family: deep violet frame (0x7458cc, lum 0.151), brighter violet glass
    // (0xc9a0ff, 0.448), gold trim/accent and near-black roof unchanged.
    // Ratios: frame/win 2.48, frame/trim 2.39, frame/roof 3.50,
    // accent/frame 3.68, accent/win 1.48. Depth stays 1.25 (deepest reveal
    // without the crate read 1.45 gave on the upper band).
    if (/void/.test(r)) return { key: 'void', win: 0xc9a0ff, trim: 0xd8a83c, frame: 0x7458cc, accent: 0xffd27a, depth: 1.25, roof: 0x171126, dust: false };
    // Loop 5 (2026-12-01): forest bark trim read low day AND night — the bark frame
    // (0x5a3d24, luminance 0.056) sat at the same value as the dark kit masses and
    // the roof green (0.057), so frames/pilasters/caps vanished into the wall and
    // the shared night trim lift had nothing to lift. Bark lifts to a warm timber
    // value (0x8f6238, luminance 0.149) and moss trim brightens (0x6fae72, 0.349):
    // same bark/moss/emerald hues, value-separated from the masses at day, and the
    // shared lamp curve (trimScalar 1.765 at night) now lifts a visible pattern.
    if (/forest|meadow/.test(r)) return { key: 'forest', win: 0xffd9a0, trim: 0x6fae72, frame: 0x8f6238, accent: 0x3ecf8e, depth: 1.2, roof: 0x2e4a33, dust: false };
    // Loop 12 (2026-12-01): forge was the next weakest measured family after
    // Loop 11 — the whole palette sat in one orange value band (frame lum
    // 0.245, trim 0.395, win 0.489, accent 0.526), so frame/trim was 1.51,
    // frame/win 1.83 and accent/win 1.07: frames, mullions, ember inlays and
    // panes merged into a single copper-orange layer up close. Ladder rebuilt
    // in the same ember-copper family: deep copper frame (0x8a5426, lum
    // 0.119 — in the 0.105–0.161 frame band the other families carry, still
    // frame/roof 2.74 against the basalt roof), ember-copper trim unchanged
    // (0xe09a4e, 0.395), deeper ember glass (0xff9e36, 0.460), pale ember
    // accent (0xffd98a, 0.727, yellower than the glass). Ratios: frame/trim
    // 2.64, frame/win 3.02, accent/win 1.52, accent/frame 4.60,
    // accent/trim 1.75. Depth stays 1.2 (snow/forest bar); roof unchanged.
    // (Loop 3 note: the original frame read too dark against the basalt
    // masses before brightening to 0xb87a42 — 0x8a5426 keeps frame/roof at
    // 2.74 and the Loop 12 close frames judge it against the real kit.)
    if (/volcano|forge/.test(r)) return { key: 'forge', win: 0xff9e36, trim: 0xe09a4e, frame: 0x8a5426, accent: 0xffd98a, depth: 1.2, roof: 0x241a16, dust: false };
    // Loop 10 (2026-12-01): ocean was the weakest measured family after Loop 9 —
    // accent shared the window hex exactly (0x9fe8ff, ratio 1.00) so sill inlays,
    // pilaster bands and door pulls read as glass, trim sat at luminance 0.059
    // (trim/roof 1.44, the parapet merged into the dark roof), reveal depth was
    // the shallowest at 1.1, and the door carried no lanterns. Palette rebuilt as
    // a value ladder in the same marine family: deep frame (0x256b84, lum 0.126),
    // lagoon trim (0x3a9bb5, 0.277), seafoam accent (0x35c8a8, 0.449, green-
    // dominant against the blue-dominant glass), ice-cyan win unchanged. Ratios:
    // frame/trim 1.86, frame/win 4.40, frame/roof 2.32, trim/roof 4.31,
    // accent/win 1.55, accent/frame 2.84. Depth 1.1 -> 1.2 (snow/forest/forge bar).
    if (/ocean|reef/.test(r)) return { key: 'ocean', win: 0x9fe8ff, trim: 0x3a9bb5, frame: 0x256b84, accent: 0x35c8a8, depth: 1.2, roof: 0x12303e, dust: false };
    // Loop 9 (2026-12-01): default (grid/suburb) was the weakest measured family —
    // frame and trim shared one hex (0xd8a83c, luminance ratio 1.00), so window
    // frames, pilasters, parapet band and cap read as a single flat gold layer.
    // Frame drops to a bronze-gold value (0x96742f, lum 0.192 vs trim 0.429,
    // ratio 1.98; frame/win 3.24): same gold hue family, layered trim now reads.
    // Loop 13 (2026-12-01): default was the next candidate after Loop 12 — the
    // shallowest reveal left (depth 1.1) and the weakest accent/glass ratio
    // (accent/win 1.06: pale-gold accent 0xffd27a lum 0.688 sat just under the
    // 0xffd9a0 glass 0.734, so sill inlays, pilaster bands and door pulls read
    // as glass up close). Ladder rebuilt in the same gold family: deeper bronze
    // frame (0x82632a, lum 0.138 — inside the 0.105–0.161 frame band the other
    // families carry; frame/roof 2.42 against the slate roof), gold trim
    // unchanged (0xd8a83c, 0.429), deeper amber glass (0xffbe6e, 0.592), pale
    // gold accent (0xffedba, 0.854, yellower than the glass). Ratios:
    // frame/trim 2.54, frame/win 3.41, accent/win 1.41, accent/frame 4.80,
    // accent/trim 1.89. Depth 1.1 -> 1.2 (snow/forest/forge/ocean bar, the
    // Loop 10 ocean move); roof unchanged.
    return { key: 'default', win: 0xffbe6e, trim: 0xd8a83c, frame: 0x82632a, accent: 0xffedba, depth: 1.2, roof: 0x2a2f36, dust: false };
  }
  function realmWindowPlan(w, h, d, realm, profile) {
    var st = realmStyle(realm), win = [], trim = [];
    w = Math.max(w || 0, 0.01); h = Math.max(h || 0, 0.01); d = Math.max(d || 0, 0.01);
    var t = Math.max(Math.min(w, d) * 0.02, 0.02), ph = Math.max(h * 0.1, 0.05);
    // measured cross-sections (from the kit's own baked vertices) seat windows ON the real
    // surface — bounds alone float off domes and recessed walls. Falls back to bounds.
    function extAt(frac) {
      if (profile && profile.length) {
        var a = profile[0], b = profile[profile.length - 1];
        for (var j = 1; j < profile.length; j++) if (frac <= profile[j].f) { a = profile[j - 1]; b = profile[j]; break; }
        var k = b.f > a.f ? (frac - a.f) / (b.f - a.f) : 0;
        // Loop 7: stepped kits (ocean two-storey setback) — lerping across a
        // storey discontinuity floats panes off the upper wall; step to the
        // nearer slice on a steep jump (slope > 20/unit), lerp smooth domes.
        var jump = Math.max(Math.abs(b.hz - a.hz), Math.abs(b.hx - a.hx));
        if (jump > 1.0 && jump / Math.max(b.f - a.f, 0.001) > 20) { var n = k < 0.5 ? a : b; return { hx: n.hx, hz: n.hz }; }
        return { hx: a.hx + (b.hx - a.hx) * k, hz: a.hz + (b.hz - a.hz) * k };
      }
      return { hx: w / 2, hz: d / 2 };
    }
    // framed windows (detail pass 2): glass recessed, head bar + jamb pair + sill ledge
    // in the style's frame colour — bare slabs read flat/floating up close, worst on the
    // void kit. Slightly narrower panes keep the silhouette clean on curved walls.
    var eLo0 = extAt(0.1), eHi0 = extAt(0.9), domed = !(eHi0.hx > eLo0.hx * 0.7 && eHi0.hz > eLo0.hz * 0.7);
    var rows = h > 2.2 ? (domed ? [0.38, 0.6] : [0.34, 0.6]) : [0.45];   // domed: lower row clears the springing ring
    rows.forEach(function (rf) {
      var y = h * rf, ex = extAt(rf), pw = Math.max(ex.hx * 0.23, 0.05);
      var ph2 = Math.min(ph * 0.92, Math.max(pw * 1.8, 0.08));   // cap pane height vs width: tall kits read as glowing slits otherwise
      var fd = t * 2.1 * st.depth;   // Loop 2: per-realm reveal depth (void deepest); Loop 3: deepened so frame backs protrude past the wall plane and read as finished interior reveals inside hollow shells (zero-net)
      function curveZ(e2, xo) { return domed ? e2.hz * Math.sqrt(Math.max(0.3, 1 - xo * xo * 0.85)) : e2.hz; }
      function curveX(e2, zo) { return domed ? e2.hx * Math.sqrt(Math.max(0.3, 1 - zo * zo * 0.85)) : e2.hx; }
      [-0.3, 0, 0.3].forEach(function (xo) {
        // Loop 2: on domed profiles seat each window on the curve at its own x offset and
        // deepen the frame by the surface fall across its height + width, so the frame
        // back reaches the sloped surface instead of floating off it.
        var surfZ = curveZ(ex, xo), fdW = fd, gzA = surfZ + t * 0.35 * st.depth, fzA = gzA + fd * 0.15, sillZA = surfZ + t * 0.3 * st.depth, inZA = surfZ + t * 0.45 * st.depth;   // glass sits inside the frame depth, not at its back (crate read)
        if (domed) {
          var zT = curveZ(extAt(rf + ph2 / (2 * h)), xo), zB = curveZ(extAt(rf - ph2 / (2 * h)), xo);
          var zE = curveZ(ex, Math.abs(xo) + pw / (2 * Math.max(ex.hx, 0.01)));
          fdW = fd + Math.max(0, zB - zT) + Math.max(0, surfZ - zE) + t * 0.3;
          // Loop 4 proud-glass reseat: the deep 0.55 recess let kit blocks beside the
          // pane (and the frame jambs at oblique close angles) occlude the glass —
          // volcano panes read as slits inside crate frames. Frame depth now also
          // covers the centre-surface rise (surfZ - zT) so the glass back clears the
          // surface at window centre by >= 0.5t, and the glass seats shallow in the
          // frame (front 0.35t behind the frame front) so blocks cannot shadow it.
          // Frame back embed at the top surface is unchanged (interior reveal kept).
          fdW = Math.max(fdW, (surfZ - zT) + t * 2.3);
          gzA = zT + fdW / 2 - t * 0.25; fzA = zT + fdW - t * 1.2;
          sillZA = curveZ(extAt(rf - (ph2 / 2 + t * 0.4) / h), xo) + (t * 2.4 * st.depth + (fdW - fd) * 0.5) / 2 - t * 0.2;
          inZA = curveZ(extAt(rf - (ph2 / 2 + t * 0.95) / h), xo) + t * st.depth - t * 0.15;
        }
        [1, -1].forEach(function (sd) {
          // frame boxes run deep through the wall plane (inside pass): kit shells are
          // hollow and stay rendered from inside, so the backs must read as reveals.
          // Loop 3: glass thickened and sill deepened inward so the interior face
          // shows a recessed pane on a finished interior ledge, not a bare slab back.
          var cx = xo * ex.hx, fz = sd * fzA, gz = sd * gzA;
          win.push({ c: [cx, y, fz], s: [pw, ph2, t * 1.2], hex: st.win });
          trim.push({ c: [cx, y + ph2 / 2 + t * 0.35, gz], s: [pw * 1.18, t * 0.55, fdW], hex: st.frame });
          if (st.key === 'snow') trim.push({ c: [cx, y + ph2 / 2 + t * 0.82, gz], s: [pw * 1.32, t * 0.42, fdW * 0.92], hex: st.roof });   // Loop 3: snow cap on every head bar; Loop 4: thickened/widened so the cap reads at night, not a hairline
          [-1, 1].forEach(function (s2) { trim.push({ c: [cx + s2 * (pw / 2 + t * 0.3), y, gz], s: [t * 0.55, ph2 + t * 0.6, fdW], hex: st.frame }); });
          trim.push({ c: [cx, y, gz], s: [t * 0.5, ph2, fdW], hex: st.frame });   // Loop 2: centre mullion — pane reads as a divided window, not a slab; Loop 3: full depth so its back is flush with the interior reveal
          trim.push({ c: [cx, y - ph2 / 2 - t * 0.4, sd * sillZA], s: [pw * 1.24, t * 0.5, t * 2.4 * st.depth + (fdW - fd) * 0.5], hex: st.frame });
          trim.push({ c: [cx, y - ph2 / 2 - t * 0.95, sd * inZA], s: [pw * 1.3, t * 0.28, t * 2.0 * st.depth], hex: st.accent });   // Loop 2: accent inlay line under the sill
          if (st.key === 'forest' && sd === 1 && rf === rows[0]) trim.push({ c: [cx, y - ph2 / 2 - t * 1.5, sd * (sillZA + t * 0.6)], s: [pw * 1.1, t * 0.5, t * 1.0], hex: st.trim });   // Loop 3: moss planter under each front lower window
        });
      });
      [-0.28, 0.28].forEach(function (zo) {
        var sw2 = Math.max(ex.hz * 0.23, 0.05), phS = Math.min(ph * 0.92, Math.max(sw2 * 1.8, 0.08));
        var surfX = curveX(ex, zo), fdS = fd, gxA = surfX + t * 0.35 * st.depth, fxA = gxA + fd * 0.15, sillXA = surfX + t * 0.3 * st.depth, inXA = surfX + t * 0.45 * st.depth;
        if (domed) {
          var xT = curveX(extAt(rf + phS / (2 * h)), zo), xB = curveX(extAt(rf - phS / (2 * h)), zo);
          var xE = curveX(ex, Math.abs(zo) + sw2 / (2 * Math.max(ex.hz, 0.01)));
          fdS = fd + Math.max(0, xB - xT) + Math.max(0, surfX - xE) + t * 0.3;
          fdS = Math.max(fdS, (surfX - xT) + t * 2.3);   // Loop 4: side panes get the same proud-glass reseat as the front
          gxA = xT + fdS / 2 - t * 0.25; fxA = xT + fdS - t * 1.2;
          sillXA = curveX(extAt(rf - (phS / 2 + t * 0.4) / h), zo) + (t * 2.4 * st.depth + (fdS - fd) * 0.5) / 2 - t * 0.2;
          inXA = curveX(extAt(rf - (phS / 2 + t * 0.95) / h), zo) + t * st.depth - t * 0.15;
        }
        [1, -1].forEach(function (sd) {
          var cz = zo * ex.hz, fx = sd * fxA, gx = sd * gxA;
          win.push({ c: [fx, y, cz], s: [t * 1.2, phS, sw2], hex: st.win });
          trim.push({ c: [gx, y + phS / 2 + t * 0.35, cz], s: [fdS, t * 0.55, sw2 * 1.18], hex: st.frame });
          if (st.key === 'snow') trim.push({ c: [gx, y + phS / 2 + t * 0.82, cz], s: [fdS * 0.92, t * 0.42, sw2 * 1.32], hex: st.roof });   // Loop 3: snow cap on side heads too; Loop 4: same night-read thickening
          [-1, 1].forEach(function (s2) { trim.push({ c: [gx, y, cz + s2 * (sw2 / 2 + t * 0.3)], s: [fdS, phS + t * 0.6, t * 0.55], hex: st.frame }); });
          trim.push({ c: [gx, y, cz], s: [fdS, phS, t * 0.5], hex: st.frame });
          trim.push({ c: [sd * sillXA, y - phS / 2 - t * 0.4, cz], s: [t * 2.4 * st.depth + (fdS - fd) * 0.5, t * 0.5, sw2 * 1.24], hex: st.frame });
          trim.push({ c: [sd * inXA, y - phS / 2 - t * 0.95, cz], s: [t * 2.0 * st.depth, t * 0.28, sw2 * 1.3], hex: st.accent });
        });
      });
    });
    // finished door on the measured front surface: jambs + lintel + transom + threshold
    // + step stone + pulls, in the frame colour so the door reads against the mass.
    if (h > 1.2) {
      // Loop 5 door scale: the old absolute caps (dh <= 0.62, dw <= 0.3 model units)
      // shrank the dress door to ~0.5-0.8 m on the real kits (rawH 11.3-12.9 placed
      // at 9.2-17.2 m) — a hobbit door beside a 1.8 m character, lanterns at ankle
      // height. Door height now targets character scale in model units (kits are
      // authored near metre scale): 0.22h capped at 2.4 units, so the leaf clears a
      // 1.8 m character at every town placement scale (0.76-1.27x => 1.8-3.0 m),
      // and the top stays below the lower window row (0.34h boxy / 0.38h domed).
      // Half-width follows the height (opening ~= 0.54 dh), capped by the facade.
      // Loop 6 recess alignment (measured 2026-12-01 from the real b1 kit GLBs by
      // triangle raycast): the boxy kits (forest/arctic/volcano/void) carry a through
      // doorway opening 3.00 model units wide (half 1.50) with its top at ~3.3 — the
      // Loop 5 dress door (opening 1.30, dh 2.40) sat at 43% of the recess width.
      // Boxy plans now align the frame to the recess: dh rises to min(0.26h, 3.0)
      // (lintel still clears the 0.34h window row) and dw widens toward the recess
      // edge (0.16 hx scaled by dh/3.0 so small plans keep door proportions).
      // Domed plans (desert kit: continuous curved front, no through opening) keep
      // the Loop 5 character-scale door seated on the surface.
      var ed = extAt(0.12);
      // Alignment gate is the realm style, not the measured-profile domed flag:
      // sparse kit vertices make profile slices noisy (forest b1 measured domed
      // in harness despite its flat door wall), while the recess was measured
      // directly on the b1 kits. Loop 7 (2026-12-01, same raycast, Loop 6 kits
      // as controls): ocean/grid/suburb b1 carry the same through opening
      // (3.00 wide, top 3.30), so ocean/default styles align too. Desert's
      // domed front has no through opening and keeps the Loop 5 door.
      var alignDoor = ['forest', 'snow', 'forge', 'void', 'ocean', 'default'].indexOf(st.key) >= 0;
      // aligned dh also capped so the lintel top clears the lower window sill
      // (sill centre ~= 0.34h - wh/2 - 1.5t; lintel top = dh + 0.8t)
      // Loop 8 exact-stack cap (measured 2026-12-01, real-kit harness plans):
      // the 0.34h approximation caps domed plans whose lower row actually sits
      // at rows[0]=0.38h (void b1: accent-inlay bottom 3.387 vs formula cap
      // 2.769). On domed profiles the cap now also considers the exact centre
      // lower-window stack (accent bottom = h*rows[0] - ph2/2 - 1.09t; transom
      // top = dh + 1.4t) and only ever relaxes the formula cap when that stack
      // proves headroom — boxy plans (suburb: accent bottom 2.994) keep the
      // formula cap, so no door shrinks. Zero-net: sizing only, same 8 boxes.
      var sillCap = h * 0.34 - h * 0.0225 - t * 2.6;
      if (alignDoor && domed) {
        var ex0 = extAt(rows[0]), pw0 = Math.max(ex0.hx * 0.23, 0.05), ph20 = Math.min(ph * 0.92, Math.max(pw0 * 1.8, 0.08));
        sillCap = Math.max(sillCap, h * rows[0] - ph20 / 2 - t * 1.09 - t * 1.4 - 0.05);
      }
      var dh = alignDoor ? Math.min(h * 0.26, 3.0, sillCap) : Math.min(h * 0.22, 2.4);
      var dw = alignDoor ? Math.max(Math.min(Math.max(dh * 0.27, 1.30 * (dh / 3.0)), ed.hx * 0.22, 1.40), 0.08)   // jamb centre targets 1.30 (measured recess half 1.50 minus jamb+margin), scaled by dh so small plans keep proportions; 1.40 cap keeps the jamb edge inside the recess
        : Math.max(Math.min(dh * 0.27, ed.hx * 0.22), 0.08);
      // Loop 3: jambs/lintel/threshold deepened through the wall plane so the doorway
      // reads as a finished reveal from inside the hollow shell, not a flat back.
      [-1, 1].forEach(function (s) { trim.push({ c: [s * dw, dh / 2, ed.hz + t * 0.2], s: [t * 0.85, dh, t * 2.4], hex: st.frame }); });
      trim.push({ c: [0, dh + t * 0.4, ed.hz + t * 0.2], s: [dw * 2 + t, t * 0.8, t * 2.4], hex: st.frame });
      trim.push({ c: [0, dh + t * 1.15, ed.hz + t * 0.3], s: [dw * 1.8, t * 0.5, t * 1.8], hex: st.trim });
      trim.push({ c: [0, t * 0.25, ed.hz + t * 0.2], s: [dw * 2.2, t * 0.5, t * 2.0], hex: st.roof });
      trim.push({ c: [0, t * 0.12, ed.hz + t * 1.1], s: [dw * 2.6, t * 0.24, t * 1.6], hex: st.roof });
      [-1, 1].forEach(function (s) { trim.push({ c: [s * dw * 0.55, dh * 0.5, ed.hz + t * 0.85], s: [t * 0.4, dh * 0.3, t * 0.35], hex: st.accent }); });   // Loop 2: pulls in the accent tone so the door reads at dusk
      if (['desert', 'snow', 'forest', 'forge', 'default', 'ocean', 'void'].indexOf(st.key) >= 0) [-1, 1].forEach(function (s) {   // Loop 2 desert lanterns; Loop 3: snow storm lanterns, forest lanterns, forge ember lamps — lamp body in the realm's window tone; Loop 9: default door lanterns (grid/suburb had none — door read unlit at night; +4 boxes, 169→173, inside the 200 cap, same glow/trim draws); Loop 10: ocean door lanterns at the same parity (+4 boxes, 169→173); Loop 11: void door lanterns, the last family without them (+4 boxes, 169→173, no skirt on this style so lamps seat on the door wall line at dh·0.74)
        // Loop 4: lamp bodies ride the GLOW mesh (win), not the standard-material trim —
        // in trim they went dark with the night lighting and the snow/forest door
        // lanterns vanished in the night closes. Hoods stay trim. Zero-net move.
        // Lamps seat on the door wall line but above the base-skirt top edge
        // (dust/snowdrift/moss): at door height the skirt box buried them, and
        // seating them on the skirt front orphaned them from the door (rejected
        // frame). Raised clear of the skirt, they flank the door on the wall.
        var skTop = st.dust ? h * 0.108 : (st.key === 'snow' || st.key === 'forest') ? h * 0.088 : 0;
        var lampY = Math.max(dh * 0.74, skTop + t * 0.85);
        win.push({ c: [s * (dw + t * 1.7), lampY, ed.hz + t * 0.95], s: [t * 1.1, t * 1.6, t * 0.9], hex: st.key === 'snow' ? st.accent : st.win });   // snow lamp in amber accent: the pale window tone washed out against the grey wall in the first frame
        trim.push({ c: [s * (dw + t * 1.7), lampY + t * 1.0, ed.hz + t * 0.9], s: [t * 1.5, t * 0.35, t * 1.0], hex: st.frame });
      });
    }
    // silhouette finish (detail pass 2): corner pilasters on boxy profiles; on domed
    // profiles a springing ring where the dome leaves the wall instead.
    var eLo = extAt(0.1), eHi = extAt(0.9);
    if (eHi.hx > eLo.hx * 0.7 && eHi.hz > eLo.hz * 0.7) {
      var em2 = extAt(0.5);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        // Loop 3: pilaster cross-section deepened so its back reads as an interior corner post inside the shell
        trim.push({ c: [c[0] * (em2.hx + t * 0.25), h * 0.47, c[1] * (em2.hz + t * 0.25)], s: [t * 1.6, h * 0.82, t * 1.6], hex: st.frame });
        // Loop 2: accent bands on each pilaster — layered trim that catches dusk light
        [0.2, 0.75].forEach(function (bf) { trim.push({ c: [c[0] * (em2.hx + t * 0.25), h * bf, c[1] * (em2.hz + t * 0.25)], s: [t * 1.9, t * 0.7, t * 1.9], hex: st.accent }); });
        if (st.key === 'forge') trim.push({ c: [c[0] * (em2.hx + t * 0.35), h * 0.06, c[1] * (em2.hz + t * 0.35)], s: [t * 1.8, h * 0.12, t * 1.8], hex: st.frame });   // Loop 3: buttress feet at the pilaster bases
      });
      if (st.key === 'desert') {   // Loop 2: viga beam ends under the parapet (adobe roofline read)
        var ev = extAt(0.88);
        [-0.6, -0.3, 0, 0.3, 0.6].forEach(function (xo) {
          trim.push({ c: [xo * ev.hx, h * 0.88, ev.hz + t * 0.6], s: [t * 0.9, t * 0.9, t * 2.2], hex: 0x6b4a2e });
          trim.push({ c: [xo * ev.hx, h * 0.88, -ev.hz - t * 0.6], s: [t * 0.9, t * 0.9, t * 2.2], hex: 0x6b4a2e });
        });
      }
      if (st.key === 'forest') {   // Loop 3: timber corbel ends under the parapet (forest roofline read, the viga's timber counterpart)
        var ev2 = extAt(0.88);
        [-0.6, -0.3, 0, 0.3, 0.6].forEach(function (xo) {
          trim.push({ c: [xo * ev2.hx, h * 0.88, ev2.hz + t * 0.4], s: [t * 0.8, t * 1.1, t * 1.6], hex: 0x74502e });
          trim.push({ c: [xo * ev2.hx, h * 0.88, -ev2.hz - t * 0.4], s: [t * 0.8, t * 1.1, t * 1.6], hex: 0x74502e });
        });
      }
    } else {
      // octagonal springing ring: shortened face bars + corner blocks seated on the
      // curved profile (a full rectangular ring floats off a round dome at its corners).
      var es2 = extAt(0.3), sy2 = h * 0.3;
      // Loop 3: ring bars deepened inward so the ring reads from inside the shell too
      trim.push({ c: [0, sy2, es2.hz + t * 0.2], s: [es2.hx * 1.15, t * 1.0, t * 1.2], hex: st.frame });
      trim.push({ c: [0, sy2, -es2.hz - t * 0.2], s: [es2.hx * 1.15, t * 1.0, t * 1.2], hex: st.frame });
      trim.push({ c: [es2.hx + t * 0.2, sy2, 0], s: [t * 1.2, t * 1.0, es2.hz * 1.15], hex: st.frame });
      trim.push({ c: [-es2.hx - t * 0.2, sy2, 0], s: [t * 1.2, t * 1.0, es2.hz * 1.15], hex: st.frame });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        trim.push({ c: [c[0] * es2.hx * 0.76, sy2, c[1] * es2.hz * 0.76], s: [t * 2.4, t * 1.0, t * 2.4], hex: st.frame });
        if (st.key === 'forge') { var eb2 = extAt(0.08); trim.push({ c: [c[0] * eb2.hx * 0.76, h * 0.06, c[1] * eb2.hz * 0.76], s: [t * 2.2, h * 0.12, t * 2.2], hex: st.frame }); }   // Loop 3: buttress feet on domed forge profiles
      });
      if (st.key === 'desert') [-0.6, -0.3, 0, 0.3, 0.6].forEach(function (xo) {   // Loop 2: viga ends under the springing ring, seated on the dome curve (flat-row seating floated off the curve — rejected frame)
        var zc = es2.hz * Math.sqrt(Math.max(0.25, 1 - xo * xo * 0.85));
        trim.push({ c: [xo * es2.hx, sy2 - t * 1.5, zc + t * 0.1], s: [t * 0.9, t * 0.9, t * 2.4], hex: 0x6b4a2e });
        trim.push({ c: [xo * es2.hx, sy2 - t * 1.5, -zc - t * 0.1], s: [t * 0.9, t * 0.9, t * 2.4], hex: 0x6b4a2e });
      });
      if (st.key === 'forest') [-0.6, -0.3, 0, 0.3, 0.6].forEach(function (xo) {   // Loop 3: timber corbels under the ring, curve-seated like the desert vigas
        var zc2 = es2.hz * Math.sqrt(Math.max(0.25, 1 - xo * xo * 0.85));
        trim.push({ c: [xo * es2.hx, sy2 - t * 1.6, zc2 + t * 0.05], s: [t * 0.8, t * 1.1, t * 1.8], hex: 0x74502e });
        trim.push({ c: [xo * es2.hx, sy2 - t * 1.6, -zc2 - t * 0.05], s: [t * 0.8, t * 1.1, t * 1.8], hex: 0x74502e });
      });
    }
    // parapet band at the measured top cross-section + roof cap sized to it (a mast-thin top
    // gets no floating slab) + desert dust skirt at the measured base
    var ep = extAt(0.94), py = h * 0.94;
    // Loop 3: parapet band + cap deepened inward (interior parapet reveal, zero-net);
    // snow crowns the cap in roof white so the parapet reads snow-capped.
    // Loop 7: a mast/ridge top slice (small hx, hz well under hx — ocean flag
    // pole on a pitched ridge) is not a parapet cross-section; suppress the
    // band there. Round dome apexes (hx≈hz) keep their apex ring. A top
    // cross-section collapsed vs the roof below (suburb dormer/chimney top)
    // likewise floats the ring over sloped roof — suppress there too.
    var ep85 = extAt(0.85);
    if (!((ep.hx < 2.0 && ep.hz < ep.hx * 0.75) || ep.hx < ep85.hx * 0.5)) {
    trim.push({ c: [0, py, ep.hz + t * 0.25], s: [ep.hx * 2 + t, t * 1.4, t * 1.3], hex: st.trim });
    trim.push({ c: [0, py, -ep.hz - t * 0.25], s: [ep.hx * 2 + t, t * 1.4, t * 1.3], hex: st.trim });
    trim.push({ c: [ep.hx + t * 0.25, py, 0], s: [t * 1.3, t * 1.4, ep.hz * 2 + t], hex: st.trim });
    trim.push({ c: [-ep.hx - t * 0.25, py, 0], s: [t * 1.3, t * 1.4, ep.hz * 2 + t], hex: st.trim });
    // stepped parapet cap: a thinner frame-colour bar crowns the parapet band
    var capHex = st.key === 'snow' ? st.roof : st.frame;
    trim.push({ c: [0, py + t * 1.05, ep.hz + t * 0.25], s: [ep.hx * 2 + t * 1.2, t * 0.5, t * 1.4], hex: capHex });
    trim.push({ c: [0, py + t * 1.05, -ep.hz - t * 0.25], s: [ep.hx * 2 + t * 1.2, t * 0.5, t * 1.4], hex: capHex });
    trim.push({ c: [ep.hx + t * 0.25, py + t * 1.05, 0], s: [t * 1.4, t * 0.5, ep.hz * 2 + t * 1.2], hex: capHex });
    trim.push({ c: [-ep.hx - t * 0.25, py + t * 1.05, 0], s: [t * 1.4, t * 0.5, ep.hz * 2 + t * 1.2], hex: capHex });
    }
    if (st.key === 'forge') {   // Loop 3: ember strip under the parapet + corner vent stacks with ember caps
      trim.push({ c: [0, py - t * 1.0, ep.hz + t * 0.35], s: [ep.hx * 2 + t, t * 0.35, t * 0.9], hex: st.accent });
      trim.push({ c: [0, py - t * 1.0, -ep.hz - t * 0.35], s: [ep.hx * 2 + t, t * 0.35, t * 0.9], hex: st.accent });
      trim.push({ c: [ep.hx + t * 0.35, py - t * 1.0, 0], s: [t * 0.9, t * 0.35, ep.hz * 2 + t], hex: st.accent });
      trim.push({ c: [-ep.hx - t * 0.35, py - t * 1.0, 0], s: [t * 0.9, t * 0.35, ep.hz * 2 + t], hex: st.accent });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        trim.push({ c: [c[0] * (ep.hx + t * 0.25), py + t * 1.6, c[1] * (ep.hz + t * 0.25)], s: [t * 1.4, t * 2.2, t * 1.4], hex: st.frame });
        trim.push({ c: [c[0] * (ep.hx + t * 0.25), py + t * 2.9, c[1] * (ep.hz + t * 0.25)], s: [t * 1.8, t * 0.4, t * 1.8], hex: st.accent });
      });
    }
    var et = extAt(0.985);
    if (et.hx > w * 0.12 && et.hz > d * 0.12) trim.push({ c: [0, h + t * 0.35, 0], s: [et.hx * 1.75, t * 1.0, et.hz * 1.75], hex: st.roof });
    if (st.dust) { var eb = extAt(0.06); trim.push({ c: [0, h * 0.05, 0], s: [eb.hx * 2.02, h * 0.1, eb.hz * 2.02], hex: st.trim });
      trim.push({ c: [0, h * 0.108, 0], s: [eb.hx * 1.96, h * 0.016, eb.hz * 1.96], hex: st.trim }); }   // stepped dust skirt: thin drift line against the wall, not a platform slab
    if (st.key === 'snow' || st.key === 'forest') { var eb3 = extAt(0.06), skHex = st.key === 'snow' ? st.roof : st.trim;   // Loop 3: snowdrift / moss base skirt, the dust skirt's realm counterparts
      trim.push({ c: [0, h * 0.04, 0], s: [eb3.hx * 2.02, h * 0.08, eb3.hz * 2.02], hex: skHex });
      trim.push({ c: [0, h * 0.088, 0], s: [eb3.hx * 1.96, h * 0.016, eb3.hz * 1.96], hex: skHex }); }
    return { style: st, windows: win, trim: trim };
  }
  // measured cross-sections from baked model-space vertices (base-centred, y 0..h)
  function measureDressProfile(parts, h) {
    if (!parts || !parts.length) return null;
    var samples = [], fracs = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35,  0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];   // Loop 7: finer slices locate storey setbacks (ocean)
    // Loop 2: profile slices are the true face-centre surfaces (triangle raycast at
    // x=0 / z=0), not slice extents — the desert kit's side wings inflated extent-hz
    // by ~2.4 m over the dome front and floated every window. Extent fallback per slice.
    var tris = [];
    parts.forEach(function (pt) {
      var pa = pt.geo && pt.geo.attributes && pt.geo.attributes.position;
      if (!pa) return;
      var idx = pt.geo.index, n = idx ? idx.count : pa.count;
      for (var i = 0; i + 2 < n; i += 3) {
        var a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
        tris.push([pa.getX(a), pa.getY(a), pa.getZ(a), pa.getX(b), pa.getY(b), pa.getZ(b), pa.getX(c), pa.getY(c), pa.getZ(c)]);
      }
    });
    function raySurf(px, py, axis) {   // axis 2: front surface z at (x=px, y=py); axis 0: side surface x at (z=px, y=py)
      var best = null;
      for (var i = 0; i < tris.length; i++) {
        var t = tris[i], u = axis === 2 ? 0 : 2, v = axis;
        var d = (t[3 + u] - t[u]) * (t[6 + 1] - t[1]) - (t[6 + u] - t[u]) * (t[3 + 1] - t[1]);
        if (Math.abs(d) < 1e-9) continue;
        var w1 = ((px - t[u]) * (t[6 + 1] - t[1]) - (t[6 + u] - t[u]) * (py - t[1])) / d;
        var w2 = ((t[3 + u] - t[u]) * (py - t[1]) - (px - t[u]) * (t[3 + 1] - t[1])) / d;
        if (w1 < -1e-6 || w2 < -1e-6 || w1 + w2 > 1 + 1e-6) continue;
        var s = t[v] + w1 * (t[3 + v] - t[v]) + w2 * (t[6 + v] - t[v]);
        if (best === null || s > best) best = s;
      }
      return best;
    }
    fracs.forEach(function (f) {
      var y = f * h, tol = h * 0.04, hx = 0, hz = 0;
      parts.forEach(function (pt) {
        var pa = pt.geo && pt.geo.attributes && pt.geo.attributes.position;
        if (!pa) return;
        for (var i = 0; i < pa.count; i++) {
          if (Math.abs(pa.getY(i) - y) > tol) continue;
          hx = Math.max(hx, Math.abs(pa.getX(i))); hz = Math.max(hz, Math.abs(pa.getZ(i)));
        }
      });
      var hzR = raySurf(0, y, 2), hxR = raySurf(0, y, 0);
      // Loop 7: inside a doorway hole the centre ray hits the back wall, and the
      // extent fallback picks porch columns (ocean door floated at the column
      // line). Raycast beside the doorway for the door-wall plane instead.
      if (!(hzR !== null && hzR > 0)) { var hzS = Math.max(raySurf(3, y, 2) || -1, raySurf(-3, y, 2) || -1); if (hzS > 0) hzR = hzS; }
      samples.push({ f: f, hx: hxR !== null && hxR > 0 ? hxR : hx, hz: hzR !== null && hzR > 0 ? hzR : hz });
    });
    for (var i = 0; i < samples.length; i++) {
      if (samples[i].hx > 0) continue;
      var best = null, bd = 1e9;
      samples.forEach(function (s) { if (s.hx > 0 && Math.abs(s.f - samples[i].f) < bd) { bd = Math.abs(s.f - samples[i].f); best = s; } });
      if (best) { samples[i].hx = best.hx; samples[i].hz = best.hz; }
    }
    // Loop 4: a slice can measure hx>0 yet hz=0 (front raycast misses between kit
    // masses and no vertices fall in the slice band) — extAt then interpolated the
    // front surface toward 0 and buried the door/lanterns inside the base skirt on
    // the real arctic/volcano kits. Repair hz<=0 slices from the nearest valid hz.
    for (var j2 = 0; j2 < samples.length; j2++) {
      if (samples[j2].hz > 0) continue;
      var best2 = null, bd2 = 1e9;
      samples.forEach(function (s) { if (s.hz > 0 && Math.abs(s.f - samples[j2].f) < bd2) { bd2 = Math.abs(s.f - samples[j2].f); best2 = s; } });
      if (best2) samples[j2].hz = best2.hz;
    }
    return samples.some(function (s) { return s.hx > 0; }) ? samples : null;
  }
  function realmWindowGlow(cycle) {
    var night = cycle && cycle.night != null ? Math.max(0, Math.min(1, +cycle.night || 0)) : (cycle && cycle.isNight ? 1 : 0);
    var golden = cycle && cycle.golden != null ? Math.max(0, Math.min(1, +cycle.golden || 0)) : 0;
    var glow = Math.max(0, Math.min(1, night * 0.85 + golden * 0.5));
    // Loop 4: window scalar stays on the shared lamp curve (identical to the city
    // accents curve); trimScalar lifts the standard-material trim on the SAME glow
    // so frames/parapets/caps keep their pattern at night instead of vanishing
    // into the kit masses (wide-frame night read). Day trimScalar = 1 (no change).
    return { glow: glow, scalar: 0.55 + glow * 1.4, trimScalar: 1 + glow * 0.9 };
  }
  function stationList(transit) {
    var out = (transit && transit.stations || []).filter(function (t) { return t.onRing !== false && t.realm && t.group; })   // owner 2026-10-23: the grid dress at Central read as a random cluster - not placed
      .map(function (t) { return { id: t.id, realm: t.realm, x: t.group.position.x, z: t.group.position.z, rot: t.group.rotation.y }; });
    // 2026-10-23 audit: realms with NO station (forest) got no town at all - anchor them at the middle of their terrain wedge, facing the city
    try {
      var M = root.__w3dDebug && root.__w3dDebug.terrainV4 && root.__w3dDebug.terrainV4.meta, have = {};
      out.forEach(function (o) { have[o.realm] = 1; });
      ((M && M.realms) || []).forEach(function (R) {
        if (have[R.id]) return; var c0 = R.c0, c1 = R.c1 < c0 ? R.c1 + 360 : R.c1, cdeg = ((c0 + c1) / 2) % 360, rm = (+R.r0_m + +(R.r1_m || M.rim_m)) / 2;
        var a = cdeg * Math.PI / 180, x = Math.sin(a) * rm * PM, z = -Math.cos(a) * rm * PM, ang = Math.atan2(z, x);
        out.push({ id: 'anchor-' + R.id, realm: R.id, x: x, z: z, rot: -ang - Math.PI / 2 });
      });
    } catch (e) { }
    return out;
  }
  function toWorld(st, p) {   // station-local metres -> world units (identical to world-realm-kits placements())
    var c = Math.cos(st.rot), s = Math.sin(st.rot), lx = p.x * PM, lz = p.z * PM;
    return { x: st.x + lx * c + lz * s, z: st.z - lx * s + lz * c, yaw: st.rot + (p.yaw || 0) * Math.PI / 180, s: p.s || 1 };
  }
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]realmdress=0/.test(location.search || '')) return Promise.resolve(null);
    var THREE = o.THREE, heightAt = o.heightAt || function () { return 0; }, L = root.WORLD_LAYOUT, cols = L && L.realmColliders;
    var group = new THREE.Group(); group.name = 'world-realm-dress'; o.scene.add(group);
    var stats = { entries: 0, files: 0, instancedMeshes: 0, instances: 0, colliders: 0, missing: [], cacheHits: 0, cacheMisses: 0 };
    var getJ = function (u, n) { n = n == null ? 3 : n; return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(function () { return n > 0 ? new Promise(function (res) { setTimeout(res, 900); }).then(function () { return getJ(u, n - 1); }) : null; }); };   /* retries: a dropped request must not leave every realm town empty */
    return Promise.all([getJ(DATA), /[?&]realmtowns=0/.test(location.search || '') ? null : getJ(TOWNS2)]).then(function (both) {
      var data = both[0], t2 = both[1];
      if (!data || !data.realms) { console.info('[realm-dress] no data'); return { group: group, stats: stats }; }
      var stations = stationList(o.transit), byFile = {}, towns = {}, crownReqs = [];
      // REALM-HEART TOWNS (realm-towns-v2.json, tools/gen-realm-towns.cjs, TURTLE layouts 2026-10-23): one pseudo-station per town at its
      // centre (rot 0, so item x/z are plain game-metre offsets). float: the Crystal Sea town stands on a deck at the water line.
      ((t2 && t2.towns) || []).forEach(function (t) {
        var key = 'town2:' + t.realm; data.realms[key] = t.items;
        var st = { id: t.id, realm: key, x: t.c[0] * PM, z: t.c[1] * PM, rot: 0 };
        var wy = o.waterAt ? o.waterAt(st.x, st.z) : null; if (wy != null) st.floatY = wy + 1.2 * PM;
        stations.push(st); stats.towns2 = (stats.towns2 || 0) + 1;
      });
      stations.forEach(function (st) {
        (data.realms[st.realm] || []).forEach(function (p) {
          var w = toWorld(st, p); stats.entries++;
          (byFile[p.file] = byFile[p.file] || []).push({ st: st, w: w, col: p.col || 0, h: p.h || 0 });
        });
      });
      var loader = new o.GLTFLoader(); if (o.meshopt) loader.setMeshoptDecoder(o.meshopt); if (o.draco) loader.setDRACOLoader(o.draco);   // viewer models are meshopt-compressed
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pv = new THREE.Vector3(), sv = new THREE.Vector3();
      var jobs = Object.keys(byFile).map(function (file) {
        return loadGLB(loader, file, stats).then(function (g) {
          if (!g) { stats.missing.push(file); return; } stats.files++;
          var scene0 = g.scene.clone(true); scene0.updateMatrixWorld(true);   // clone of the cached master: geometry/material shared, node transforms + hook userData independent
          // normalize once: footprint centred on the spot, feet on the ground; raw height lets an entry ask for h metres
          var bb = new THREE.Box3().setFromObject(scene0), bc = bb.getCenter(new THREE.Vector3()), rawH = Math.max(1e-6, bb.max.y - bb.min.y);
          var inv = new THREE.Matrix4().makeTranslation(-bc.x, -bb.min.y, -bc.z).multiply(new THREE.Matrix4().copy(scene0.matrixWorld).invert()), perTown = {};
          byFile[file].forEach(function (e) { (perTown[e.st.id] = perTown[e.st.id] || { st: e.st, list: [] }).list.push(e); });
          Object.keys(perTown).forEach(function (sid) {
            var t = perTown[sid], town = towns[sid];
            if (!town) { town = towns[sid] = new THREE.Group(); town.name = 'realm-dress-' + sid; town.userData.x = t.st.x; town.userData.z = t.st.z; group.add(town);
              if (t.st.floatY != null && /[?&]oceandeck=code/.test(location.search || '')) {   /* 2026-10-23: replaced by the reef-style GLB platform + glass bridge (world-edge-realms.js); ?oceandeck=code = this one */ // HARBOUR PLATFORM (owner 2026-10-23: the plain white disc read as odd): dark teal tech-deck, white rim with a cyan glow edge,
                // eight piers out to the water with mooring posts. One merged mesh per material (3 draws).
                var Y = t.st.floatY, cx = t.st.x, cz = t.st.z, gD = [], gW = [], gG = [];
                var deckG = new THREE.CylinderGeometry(150 * PM, 146 * PM, 2.4 * PM, 64); deckG.translate(cx, Y - 1.2 * PM, cz); gD.push(deckG);
                var rimG = new THREE.TorusGeometry(152 * PM, 3 * PM, 6, 96); rimG.rotateX(Math.PI / 2); rimG.translate(cx, Y - 0.2 * PM, cz); gW.push(rimG);
                var glowG = new THREE.TorusGeometry(155.5 * PM, 0.6 * PM, 4, 96); glowG.rotateX(Math.PI / 2); glowG.translate(cx, Y - 0.6 * PM, cz); gG.push(glowG);
                for (var pk = 0; pk < 8; pk++) { var pa = pk * Math.PI / 4 + Math.PI / 8, px = Math.sin(pa), pz = Math.cos(pa);
                  var pier = new THREE.BoxGeometry(8 * PM, 1.2 * PM, 60 * PM); pier.rotateY(pa); pier.translate(cx + px * 182 * PM, Y - 0.8 * PM, cz + pz * 182 * PM); gW.push(pier);
                  for (var mk = 0; mk < 3; mk++) { var post = new THREE.CylinderGeometry(0.4 * PM, 0.4 * PM, 3 * PM, 6), d = 165 + mk * 20, sd = (mk % 2 ? 1 : -1) * 5;
                    post.translate(cx + px * d * PM + pz * sd * PM, Y + 0.3 * PM, cz + pz * d * PM - px * sd * PM); gG.push(post); } }
                function mg(list) { var pos = []; list.forEach(function (g) { g = _f32(g.index ? g.toNonIndexed() : g.clone(), THREE); pos.push.apply(pos, g.attributes.position.array); }); var o2 = new THREE.BufferGeometry(); o2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o2.computeVertexNormals(); return o2; }
                [[gD, new THREE.MeshStandardMaterial({ color: 0x1d3a44, roughness: 0.5, metalness: 0.4 })], [gW, new THREE.MeshStandardMaterial({ color: 0xeef2f5, roughness: 0.35, metalness: 0.3 })], [gG, new THREE.MeshBasicMaterial({ color: 0x5fe8ff, toneMapped: false })]]
                  .forEach(function (e) { var mm = new THREE.Mesh(mg(e[0]), e[1]); mm.receiveShadow = true; town.add(mm); });
              } }
            if (/_b[1-4]_v01\.glb$/.test(file) && root.WorldCityCrowns) t.list.forEach(function (e) {   // REALM CROWNS (owner 2026-10-24: realm buildings read basic) - same crown kit as the Grid, styled per realm
              var k2 = PM * (e.h ? e.h / rawH : e.w.s), gy = t.st.floatY != null ? Math.max(heightAt(e.w.x, e.w.z), t.st.floatY) : heightAt(e.w.x, e.w.z), rl = String(t.st.realm).replace('town2:', '');
              var dist = /volcano|desert/.test(rl) ? 'forge' : /arctic|ocean/.test(rl) ? 'trade' : /void/.test(rl) ? 'athenaeum' : 'residential';
              crownReqs.push({ d: dist, x: e.w.x, z: e.w.z, y: gy + rawH * k2, w: (bb.max.x - bb.min.x) * k2, dz: (bb.max.z - bb.min.z) * k2, yaw: e.w.yaw }); });
            var mats = t.list.map(function (e) { return m4.compose(pv.set(e.w.x, t.st.floatY != null ? Math.max(heightAt(e.w.x, e.w.z), t.st.floatY) : heightAt(e.w.x, e.w.z), e.w.z), q.setFromAxisAngle(up, e.w.yaw), sv.setScalar(PM * (e.h ? e.h / rawH : e.w.s))).clone(); });
            var _profParts = [];
            scene0.traverse(function (mesh) {
              if (!mesh.isMesh) return;
              if (mesh.material && mesh.material.map) mesh.material.map.colorSpace = THREE.SRGBColorSpace;
              // VOID LIFT (2026-11-30 polish): void kit bodies carry near-black vertex colours and
              // rendered unreadable; clone the material once per source and lift it with a violet
              // emissive floor + lighter base so towers read against the vortex sky.
              var meshMat = mesh.material;
              if (/void/.test(String(t.st.realm)) && meshMat && meshMat.isMeshStandardMaterial) {
                stats._voidLift = stats._voidLift || {};
                var lk = meshMat.uuid;
                if (!stats._voidLift[lk]) {
                  var lm = meshMat.clone();
                  lm.color = lm.color.clone().lerp(new THREE.Color(0x8a7fd8), 0.35);
                  lm.emissive = new THREE.Color(0x2a1e5e); lm.emissiveIntensity = 0.55;
                  stats._voidLift[lk] = lm;
                }
                meshMat = stats._voidLift[lk];
              }
              var local = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld), im = new THREE.InstancedMesh(mesh.geometry, meshMat, mats.length);
              if (/_b[1-4]_v01\.glb$/.test(file)) { var _bg = _f32(mesh.geometry.clone(), THREE); _bg.applyMatrix4(local); _profParts.push({ geo: _bg }); }
              im.name = 'dress-' + file.split('/').pop(); mats.forEach(function (w, i) { im.setMatrixAt(i, m4.multiplyMatrices(w, local)); });
              im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true;
              town.add(im); stats.instancedMeshes++; stats.instances += mats.length;
            });
            // WINDOWS + STYLE on the real kit building (2026-11-30): merged window/trim parts in
            // normalized model space, instanced with the same placement matrices as the building.
            if (/_b[1-4]_v01\.glb$/.test(file) && rawH > 1.5 && !(typeof location !== 'undefined' && /[?&]realmwindows=0/.test(location.search || ''))) {
              var _plan = realmWindowPlan(bb.max.x - bb.min.x, rawH, bb.max.z - bb.min.z, t.st.realm, measureDressProfile(_profParts, rawH));
              var _merge = function (boxes) {
                var P = [], N = [], C = [], col = new THREE.Color(), mm = new THREE.Matrix4();
                boxes.forEach(function (b) {
                  var g = new THREE.BoxGeometry(b.s[0], b.s[1], b.s[2]).toNonIndexed();
                  mm.makeTranslation(b.c[0], b.c[1], b.c[2]); g.applyMatrix4(mm);
                  var pa = g.attributes.position, na = g.attributes.normal; col.setHex(b.hex);
                  for (var i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); N.push(na.getX(i), na.getY(i), na.getZ(i)); C.push(col.r, col.g, col.b); }
                  g.dispose();
                });
                var geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
                geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
                geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
                return geo;
              };
              stats._winMat = stats._winMat || new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
              stats._trimMat = stats._trimMat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
              [[_plan.windows, stats._winMat, 'realm-windows'], [_plan.trim, stats._trimMat, 'realm-style-trim']].forEach(function (part) {
                if (!part[0].length) return;
                var im2 = new THREE.InstancedMesh(_merge(part[0]), part[1], mats.length);
                im2.name = part[2] + ':' + _plan.style.key;
                mats.forEach(function (w, i) { im2.setMatrixAt(i, w); });
                im2.instanceMatrix.needsUpdate = true; im2.computeBoundingSphere(); im2.castShadow = false; im2.receiveShadow = true;
                town.add(im2); stats.instancedMeshes++; stats.realmWindows = (stats.realmWindows || 0) + mats.length;
              });
            }
            var colOf = t.list.map(function (e) { if (!(cols && e.col > 0)) return null; var c = { x: Math.round(e.w.x), z: Math.round(e.w.z), r: Math.max(1.5, Math.round(e.col * PM)), label: 'dress:' + file.split('/').pop() }; cols.push(c); stats.colliders++; return c; });
            // WALK-IN INTERIORS: a hook_interior_* node carrying interior_recipe / interior_w / _d / _h (metres) becomes a room in
            // world-interiors-v3 (registered by world-realm-interiors.js); its collider is handed over so the doorway opens.
            scene0.traverse(function (hk) {
              var ud = hk.userData || {}; if (!/^hook_interior_/.test(hk.name || '') || !ud.interior_recipe) return;
              var hl = new THREE.Matrix4().multiplyMatrices(inv, hk.matrixWorld), hp = new THREE.Vector3(), hq = new THREE.Quaternion();
              mats.forEach(function (w, i) { new THREE.Matrix4().multiplyMatrices(w, hl).decompose(hp, hq, new THREE.Vector3());
                var yaw = new THREE.Euler().setFromQuaternion(hq, 'YXZ').y;
                (root.__realmDressInteriors = root.__realmDressInteriors || []).push({ id: 'dressint:' + sid + ':' + hk.name + ':' + i, recipe: ud.interior_recipe, realm: String(t.st.realm).replace('town2:', ''), x: hp.x, z: hp.z, yaw: yaw,
                  w: ud.interior_w || 12, d: ud.interior_d || 10, h: ud.interior_h || 4, canon: colOf[i] }); stats.interiors = (stats.interiors || 0) + 1; });
            });
          });
        });
      });
      return Promise.all(jobs).then(function () {
        if (crownReqs.length && root.WorldCityCrowns) try { var cr = root.WorldCityCrowns.build({ THREE: THREE, parent: group, reqs: crownReqs }); stats.crowns = cr && cr.stats; } catch (e) { console.warn('[realm-dress] crowns', e && e.message); }
        if (stats.colliders && root.buildWorldCollision && L) { try { root.buildWorldCollision(L); } catch (e) { console.warn('[realm-dress] collision rebuild', e && e.message); } }
        var R2 = Math.pow(VIEW_M * PM, 2);
        function update(pos) {
          // realm building windows follow the shared day clock (same curve as the city);
          // Loop 4: trim lifts on the same glow so frames/caps keep pattern at night
          if (stats._winMat) { var _c = null; try { _c = (root.WorldDayClock && root.WorldDayClock.now) ? root.WorldDayClock.now() : null; } catch (e) { _c = null; } var _g = realmWindowGlow(_c); stats._winMat.color.setScalar(_g.scalar); if (stats._trimMat) stats._trimMat.color.setScalar(_g.trimScalar); }
          if (!pos) return; Object.keys(towns).forEach(function (k) { var t = towns[k], dx = t.userData.x - pos.x, dz = t.userData.z - pos.z; t.visible = dx * dx + dz * dz < R2; });
        }
        update(o.getPlayer && o.getPlayer());
        if (o.getPlayer) setInterval(function () { update(o.getPlayer()); }, 500);
        console.info('[realm-dress]', stats);
        if (root.WorldRealmInteriors) root.WorldRealmInteriors.sync();
        return { group: group, towns: towns, stats: stats, update: update };
      });
    });
  }
  root.WorldRealmDress = { build: build, toWorld: toWorld, realmStyle: realmStyle, realmWindowPlan: realmWindowPlan, realmWindowGlow: realmWindowGlow, measureDressProfile: measureDressProfile };
})(typeof window !== 'undefined' ? window : this);
