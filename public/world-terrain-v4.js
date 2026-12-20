/* world-terrain-v4.js — streamed, LOD heightmap terrain for the ~10 km SHADDAI world (2026-09-25).
 *
 * WHY: world-terrain.js is one 300-segment mesh driven by an analytic elevation(). At ~19450 units half-extent
 * that is ~130 units between vertices — mush up close, and pushing the segment count up costs millions of tris.
 * v4 reads a Blender-baked HEIGHTMAP + COLOUR map and draws it as a QUADTREE of equal-resolution patches: every
 * node is a (G+1)² vertex grid (G = 32) over a square that halves per level, so near the camera patches are
 * small (fine spacing) and far away one patch covers kilometres. Tri count stays ~flat no matter where you fly.
 *
 * Data contract (public/assets/terrain/, written by the Blender export or tools/terrain/make-test-terrain.cjs):
 *   terrain.json   { half_units, min_m, max_m, sea_level_m, size_px }
 *   height16.bin   raw Uint16 LE, row-major, row 0 = north (z = -HALF), col 0 = west (x = -HALF)   ← preferred
 *   height16.png   same samples as a 16-bit gray PNG                                                 ← fallback
 *   color.jpg      ground colour, same footprint/orientation (color.png tried if the jpg 404s)
 *   Samples are GRID POINTS: sample k sits at -HALF + k·2·HALF/(N-1) (both edges inclusive).
 *   Height (m) = min_m + v/65535·(max_m − min_m);  units = m · 7/1.8 (scale law: character = 7 u = 1.8 m).
 *
 * Build:  window.buildWorldTerrainV4({ THREE, scene, camera, base: '/assets/terrain/', opts... }) → Promise<api>
 *   api = { heightAt(x,z), normalAt(x,z[,out]), update(t,dt), ready, stats(), dispose(), mesh (THREE.Group),
 *           meta, material, seaLevel (units) }
 *   Sets window.WORLD_HEIGHT_AT = api.heightAt once ready (other world modules read it).
 * Tunables (all optional in the opts object): G (32 segs/patch), splitK (1.2: split while camera-to-patch
 *   distance < size·K), maxBuildsPerFrame (4), buildMsPerFrame (2.5), cacheMax (320 built patches kept),
 *   leafSpacing (finest vertex spacing in units; default ≈ half a heightmap pixel), detailTile (units per
 *   detail-normal repeat), castShadow (false).
 *
 * Seams: every patch carries a SKIRT (a curtain hanging below its 4 edges) so the T-junction cracks between
 * neighbours at different LODs are hidden without stitching/index permutations. P1-9 (2026-11-20): the skirt
 * alone could NOT cover upward gaps (fine edge above the coarse chord), so refresh() also STITCHES each
 * edge dynamically (applyStitch) — a patch's odd edge vertices take the parent-level chord ONLY while its
 * displayed neighbour across that edge is exactly one level coarser, and are raw ground truth otherwise —
 * and update() caps neighbour LOD difference at 1 by force-splitting a too-coarse neighbour (enforceLodCap).
 * Together the shared edge coincides exactly in the settled state (crack = 0, verified by the built-mesh
 * harness). Lesson recorded 2026-11-20: stitching EVERY patch's edges unconditionally bent the coarse side's
 * edge too and left a residual (g[m+2]-g[m])/4 crack, worst 339.6u = 87.3 m at the map-edge cliff — the
 * stitch must be one-sided (fine side only) and driven by the live displayed neighbours.
 * Popping: a split only shows the 4 children once ALL are built (the parent stays up meanwhile), a merge keeps
 * the children up until the parent is built — no holes, and builds are budgeted per frame so flying fast never hitches.
 */
(function () {
  var PM = 7 / 1.8;

  // ── 16-bit PNG decoder ──────────────────────────────────────────────────────────────────────────────────────
  // WHY hand-rolled: canvas drawImage/getImageData is 8-bit, so a 700 m range would quantise to ~2.7 m steps
  // (visible terraces). We inflate IDAT with the browser's DecompressionStream('deflate') (= zlib-wrapped, which
  // is exactly what PNG stores) and undo the per-row filters ourselves. Gray (0) and gray+alpha (4), 8/16-bit,
  // non-interlaced — what Blender / PIL / our generator write.
  function inflateZlib(u8) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('no DecompressionStream'));
    var ds = new DecompressionStream('deflate');
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function decodePng16(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    if (u8[0] !== 137 || u8[1] !== 80 || u8[2] !== 78 || u8[3] !== 71) return Promise.reject(new Error('not a PNG'));
    var p = 8, W = 0, H = 0, depth = 0, ctype = 0, interlace = 0, idat = [], idatLen = 0;
    while (p < u8.length) {
      var len = dv.getUint32(p), type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
      if (type === 'IHDR') { W = dv.getUint32(p + 8); H = dv.getUint32(p + 12); depth = u8[p + 16]; ctype = u8[p + 17]; interlace = u8[p + 20]; }
      else if (type === 'IDAT') { idat.push(u8.subarray(p + 8, p + 8 + len)); idatLen += len; }
      else if (type === 'IEND') break;
      p += 12 + len;
    }
    if (interlace) return Promise.reject(new Error('interlaced PNG not supported'));
    var chans = ctype === 0 ? 1 : ctype === 4 ? 2 : ctype === 2 ? 3 : ctype === 6 ? 4 : 0;
    if (!chans || (depth !== 16 && depth !== 8)) return Promise.reject(new Error('unsupported PNG type ' + ctype + '/' + depth));
    var all = new Uint8Array(idatLen), o = 0;
    idat.forEach(function (c) { all.set(c, o); o += c.length; });
    return inflateZlib(all).then(function (raw) {
      var bpp = chans * depth / 8, stride = W * bpp, out = new Uint16Array(W * H);
      var prev = new Uint8Array(stride), cur = new Uint8Array(stride), rp = 0;
      for (var y = 0; y < H; y++) {
        var f = raw[rp++];
        for (var i = 0; i < stride; i++) {
          var x = raw[rp++], a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
          if (f === 1) x += a; else if (f === 2) x += b; else if (f === 3) x += (a + b) >> 1;
          else if (f === 4) { var pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); x += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
          cur[i] = x & 255;
        }
        // first channel only (gray); 16-bit samples are BIG-endian in PNG; 8-bit gets stretched to 16
        var row = y * W;
        if (depth === 16) for (var k = 0; k < W; k++) out[row + k] = (cur[k * bpp] << 8) | cur[k * bpp + 1];
        else for (var k2 = 0; k2 < W; k2++) out[row + k2] = cur[k2 * bpp] * 257;
        var t = prev; prev = cur; cur = t;
      }
      return { w: W, h: H, data: out };
    });
  }

  function fetchOk(url, kind) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return kind === 'json' ? r.json() : r.arrayBuffer(); });
  }

  // ── procedural detail normal map ────────────────────────────────────────────────────────────────────────────
  // WHY: a 4096² colour map over 38900 units is ~9.5 units/texel — a character's footprint is one texel. A tiling
  // tangent-space normal map (value noise, a few octaves, wraps seamlessly) adds micro relief so close ground
  // reads as surface, not blur. Mipmaps average it to flat in the distance, so it never shimmers far away.
  function makeDetailNormal(THREE, S) {
    S = S || 256;
    var h = new Float32Array(S * S);
    function lattice(n) { var g = new Float32Array(n * n), s = 1234567 + n; for (var i = 0; i < n * n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; g[i] = s / 0x7fffffff; } return g; }
    [[8, 0.5], [16, 0.28], [32, 0.14], [64, 0.08]].forEach(function (oc) {
      var n = oc[0], amp = oc[1], g = lattice(n);
      for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
        var fx = x / S * n, fy = y / S * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        var x0 = ix % n, x1 = (ix + 1) % n, y0 = iy % n, y1 = (iy + 1) % n;   // modulo → seamless tiling
        var a = g[y0 * n + x0], b = g[y0 * n + x1], c = g[y1 * n + x0], d = g[y1 * n + x1];
        h[y * S + x] += amp * ((a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty);
      }
    });
    var px = new Uint8Array(S * S * 4), STR = 3.0;
    for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
      var dx = (h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]) * STR, dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * STR;
      var il = 1 / Math.sqrt(dx * dx + dy * dy + 1), k = (y * S + x) * 4;
      px[k] = (-dx * il * 0.5 + 0.5) * 255; px[k + 1] = (-dy * il * 0.5 + 0.5) * 255; px[k + 2] = (il * 0.5 + 0.5) * 255; px[k + 3] = 255;
    }
    var tex = new THREE.DataTexture(px, S, S, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  window.buildWorldTerrainV4 = function (opts) {
    opts = opts || {};
    var THREE = opts.THREE, scene = opts.scene, camera = opts.camera;
    var base = opts.base || '/assets/terrain/';
    if (base.charAt(base.length - 1) !== '/') base += '/';
    var _t0 = (performance || Date).now();
    var colorP = loadColor(THREE, base);   // start the colour map now, in parallel with terrain.json + height16.bin (it used to wait for the 8 MB heightfield, serialising the ENTER-critical chain); loadColor never rejects

    return fetchOk(base + 'terrain.json', 'json').then(function (meta) {
      // height: raw .bin first (zero decode cost, exact), PNG decode as fallback
      return fetchOk(base + 'height16.bin').then(function (ab) {
        var n = Math.round(Math.sqrt(ab.byteLength / 2));
        if (n * n * 2 !== ab.byteLength) throw new Error('height16.bin is not square');
        // WHY no byte swap: every browser platform is little-endian; a fresh ArrayBuffer is 2-byte aligned
        return { meta: meta, n: n, data: new Uint16Array(ab), src: 'bin' };
      }).catch(function (e) {
        console.warn('[terrain-v4] height16.bin unavailable (' + e.message + ') — decoding height16.png');
        return fetchOk(base + 'height16.png').then(decodePng16).then(function (img) {
          if (img.w !== img.h) throw new Error('height16.png must be square');
          return { meta: meta, n: img.w, data: img.data, src: 'png' };
        });
      });
    }).then(function (hm) {
      return colorP.then(function (colorTex) { hm.colorTex = colorTex; return hm; });
    }).then(function (hm) {
      // RIVER CHANNEL (owner 2026-10-24: the city river "needs to be ACTUAL terrain water"): carve the city river loop + its links into the
      // heightfield before the mesh is built - 4 m deep across 32 m, banks easing out to 30 m from the centre line. world-rivers.js then sits
      // its water 1.4 m above the new bed, i.e. down inside the channel. ?rivercarve=0 = flat (old ribbon on top).
      if (typeof location !== 'undefined' && /[?&]rivercarve=0/.test(location.search)) return build(THREE, scene, camera, opts, hm, _t0);
      return fetch('/assets/world/city-zones-v1.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (Z) {
        try { if (Z && Z.rivers) carveRivers(hm, Z.rivers.concat([[[1645, -1048], [1770, -1110], [1894, -1173]], [[-1947, -116], [-2018, -115]]])); } catch (e) { console.warn('[terrain-v4] river carve', e && e.message); }
        // ROUTE SMOOTHING (2026-12-05, owner: "perfect terrain to travel"): ease the station spokes where the
        // baked heightfield crosses the 0.84 climb limit, so every spoke is walkable end to end. ?routesmooth=0 = off.
        if (!(typeof location !== 'undefined' && /[?&]routesmooth=0\b/.test(location.search))) { try { smoothRoutes(hm); } catch (e) { console.warn('[terrain-v4] route smooth', e && e.message); } }
        return build(THREE, scene, camera, opts, hm, _t0);
      });
    });
  };
  function carveRivers(hm, lines) {
    var meta = hm.meta, N = hm.n, HD = hm.data, HALFM = +meta.half_m || 5000, CELLM = 2 * HALFM / (N - 1), PER_M = 65535 / ((+meta.max_m) - (+meta.min_m));
    var DEPTH = 4 * PER_M, CORE = 16, EDGE = 30, cut = new Float32Array(N * N), touched = [];
    lines.forEach(function (L) {
      for (var i = 0; i + 1 < L.length; i++) {
        var ax = L[i][0], az = -L[i][1], bx = L[i + 1][0], bz = -L[i + 1][1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        var c0 = Math.max(0, Math.floor((Math.min(ax, bx) - EDGE + HALFM) / CELLM)), c1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + EDGE + HALFM) / CELLM));
        var r0 = Math.max(0, Math.floor((Math.min(az, bz) - EDGE + HALFM) / CELLM)), r1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + EDGE + HALFM) / CELLM));
        for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
          var x = c * CELLM - HALFM, z = r * CELLM - HALFM, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
          if (d >= EDGE) continue; var k = r * N + c, amt = d <= CORE ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (d - CORE) / (EDGE - CORE));
          if (cut[k] === 0) touched.push(k); if (amt > cut[k]) cut[k] = amt;
        }
      }
    });
    for (var j = 0; j < touched.length; j++) { var k2 = touched[j]; HD[k2] = Math.max(0, HD[k2] - Math.round(cut[k2] * DEPTH)); }
    console.info('[terrain-v4] city river channel carved:', touched.length, 'samples');
  }

  // ROUTE SMOOTHING (2026-12-05): the station spokes are the travel routes between the city grid and the
  // realms. Where a spoke's baked profile crosses the climb limit (slope 0.84, world-main CLIMB LIMIT),
  // ease the heightfield toward a slope-clamped profile inside a narrow corridor. Only snag segments
  // change: the blend weight is zero wherever the profile already walks, cells under water never move
  // (shores and lake beds keep their shape), and the city grid (r < 1500 m) is untouched.
  function smoothRoutes(hm) {
    var meta = hm.meta, N = hm.n, HD = hm.data;
    if (!meta || !Array.isArray(meta.stations) || !meta.stations.length) return 0;
    var HALFM = +meta.half_m || 5000, CELLM = 2 * HALFM / (N - 1), PER_M = 65535 / ((+meta.max_m) - (+meta.min_m));
    var MINM = +meta.min_m, RANGE = (+meta.max_m) - MINM, WATERM = meta.water_level_m != null ? +meta.water_level_m : 2;
    var MAXSLOPE = 0.55, HALFW = 36, R0 = 1500, MAXCHANGE = 22;
    function hAtM(x, y) {   // metres in, metres out (x east, y north; row 0 = north)
      var u = (x + HALFM) / CELLM, v = (HALFM - y) / CELLM;
      if (u < 0) u = 0; else if (u > N - 1.001) u = N - 1.001;
      if (v < 0) v = 0; else if (v > N - 1.001) v = N - 1.001;
      var i = u | 0, j = v | 0, fx = u - i, fy = v - j, k = j * N + i;
      var top = HD[k] + (HD[k + 1] - HD[k]) * fx, bot = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx;
      return MINM + (top + (bot - top) * fy) / 65535 * RANGE;
    }
    var changed = 0, ORIG = HD.slice();
    for (var pass = 0; pass < 6; pass++) { var PASSORIG = HD.slice(); meta.stations.forEach(function (st) {   // later passes re-read the eased field: bilinear reads settle under the limit
      var sx = st.xy_m[0], sy = st.xy_m[1], L = Math.hypot(sx, sy); if (!(L > R0)) return;
      var ux = sx / L, uy = sy / L, px = -uy, py = ux, ds = CELLM;
      var n = Math.floor((L - R0) / ds), prof = new Float64Array(n + 1), sm = new Float64Array(n + 1);
      for (var i = 0; i <= n; i++) { var d = R0 + i * ds; prof[i] = hAtM(ux * d, uy * d); }
      // slope-limited profile: alternating forward/backward clamp passes (taut-string) cap every step at
      // MAXSLOPE; crests ease down and dips ease up, endpoints stay anchored to the baked profile
      for (var a = 0; a <= n; a++) sm[a] = prof[a];
      var capStep = MAXSLOPE * ds;
      for (var it = 0; it < 60; it++) {
        var excess = 0;
        for (var b = 1; b <= n; b++) { var lo = sm[b - 1] - capStep, hi = sm[b - 1] + capStep; if (sm[b] < lo) { excess += lo - sm[b]; sm[b] = lo; } else if (sm[b] > hi) { excess += sm[b] - hi; sm[b] = hi; } }
        for (var c = n - 1; c >= 0; c--) { var lo2 = sm[c + 1] - capStep, hi2 = sm[c + 1] + capStep; if (sm[c] < lo2) { excess += lo2 - sm[c]; sm[c] = lo2; } else if (sm[c] > hi2) { excess += sm[c] - hi2; sm[c] = hi2; } }
        sm[0] = prof[0]; sm[n] = prof[n];
        if (excess < 0.01) break;
      }
      function diffAt(d) {   // continuous centreline correction: per-cell interpolation, no sample-step artefacts
        var f = (d - R0) / ds; if (f < 0) f = 0; else if (f > n) f = n;
        var i0 = Math.min(n - 1, Math.floor(f)), fr = f - i0;
        return (prof[i0] - sm[i0]) * (1 - fr) + (prof[i0 + 1] - sm[i0 + 1]) * fr;
      }
      for (var s = 0; s <= n; s++) {
        if (Math.abs(prof[s] - sm[s]) <= 0.25 && Math.abs(diffAt(R0 + s * ds + ds)) <= 0.25) continue;   // only snag segments move
        var dS = R0 + s * ds, cx = ux * dS, cy = uy * dS;
        var w0 = 1;
        var c0 = Math.max(0, Math.floor((cx - HALFW + HALFM) / CELLM)), c1 = Math.min(N - 1, Math.ceil((cx + HALFW + HALFM) / CELLM));
        var r0 = Math.max(0, Math.floor((HALFM - (cy + HALFW)) / CELLM)), r1 = Math.min(N - 1, Math.ceil((HALFM - (cy - HALFW)) / CELLM));
        for (var r = r0; r <= r1; r++) for (var cc = c0; cc <= c1; cc++) {
          var x = cc * CELLM - HALFM, y = HALFM - r * CELLM;
          var along = (x - cx) * ux + (y - cy) * uy, side = Math.abs((x - cx) * px + (y - cy) * py);
          if (Math.abs(along) > ds * 0.75 || side >= HALFW) continue;
          var k = r * N + cc, hCell = MINM + HD[k] / 65535 * RANGE;
          if (hCell < WATERM + 1) continue;   // never move water/shore cells
          var origH = MINM + ORIG[k] / 65535 * RANGE;   // cumulative cap anchors to the BAKED height
          var cellDiff = diffAt(x * ux + y * uy); if (Math.abs(cellDiff) <= 0.25) continue;
          var target = (MINM + PASSORIG[k] / 65535 * RANGE) - cellDiff;   // target from this pass's start field: repeated samples must not stack raises
          var w = w0 * 0.5 * (1 + Math.cos(Math.PI * side / HALFW));
          var nh = hCell + (target - hCell) * w;
          if (nh > origH + MAXCHANGE) nh = origH + MAXCHANGE; else if (nh < origH - MAXCHANGE) nh = origH - MAXCHANGE;
          var nv = Math.round((nh - MINM) / RANGE * 65535);
          if (nv < 0) nv = 0; else if (nv > 65535) nv = 65535;
          if (nv !== HD[k]) { HD[k] = nv; changed++; }
        }
      }
    }); }
    if (typeof console !== 'undefined' && console.info) console.info('[terrain-v4] route smoothing eased', changed, 'samples');
    return changed;
  }

  function loadColor(THREE, base) {
    var loader = new THREE.TextureLoader();
    function load(url) { return new Promise(function (res, rej) { loader.load(url, res, undefined, function () { rej(new Error('404 ' + url)); }); }); }
    return load(base + 'color.jpg').catch(function () { return load(base + 'color.png'); }).catch(function (e) {
      console.warn('[terrain-v4] no colour map (' + e.message + ') — flat grey ground'); return null;
    });
  }

  function build(THREE, scene, camera, opts, hm, _t0) {
    var meta = hm.meta, N = hm.n, HD = hm.data;
    if (meta.size_px && meta.size_px !== N) console.warn('[terrain-v4] terrain.json size_px', meta.size_px, '≠ data', N);
    var HALF = +meta.half_units, MIN_M = +meta.min_m, MAX_M = +meta.max_m;
    var NM1 = N - 1, INV_CELL = NM1 / (2 * HALF), CELL = (2 * HALF) / NM1;
    var HA = MIN_M * PM, HB = (MAX_M - MIN_M) / 65535 * PM;   // units = HA + HB · sample
    var SEA_U = (+meta.sea_level_m || 0) * PM;

    // ── heightAt: bilinear over the raw Uint16 samples ──────────────────────────────────────────────────────
    // WHY Uint16 not a Float32 copy: 4096² would be 64 MB of floats; the affine HA+HB·v after interpolation is
    // two flops. Clamped at the footprint edge (the world is an island; beyond is the edge sea).
    var EXTRA = { fn: null };   // setHeightExtra(fn): (x,z) -> height or null; the world takes max(terrain, extra). Used by the Hoverskate park (deck, banks, ramps).
    // RIDE EXTRAS (2026-10-08, race track): surfaces the player/boards stand on but the terrain MESH must not rise to
    // (an elevated track deck would otherwise pull the ground up into a wall under it). heightAt = mesh height + these;
    // the patch builder uses meshHeightAt. addRideExtra(fn): fn(x,z) -> height or null.
    var RIDE = [];
    function heightAt(x, z) {
      var h = meshHeightAt(x, z);
      for (var ri = 0; ri < RIDE.length; ri++) { var e = RIDE[ri](x, z); if (e !== null && isFinite(e) && e > h) h = e; }   // finite guard: an Infinity extra must never raise the ground to Infinity
      return h;
    }
    function meshHeightAt(x, z) {
      if (!isFinite(x) || !isFinite(z)) return SEA_U;   // a NaN/Infinity sample must never propagate into grounding, flight floors, or placement
      var u = (x + HALF) * INV_CELL, v = (z + HALF) * INV_CELL;
      if (u < 0) u = 0; else if (u > NM1) u = NM1;
      if (v < 0) v = 0; else if (v > NM1) v = NM1;
      var i = u | 0, j = v | 0;
      if (i >= NM1) i = NM1 - 1;
      if (j >= NM1) j = NM1 - 1;
      var fx = u - i, fy = v - j, k = j * N + i;
      var h00 = HD[k], h10 = HD[k + 1], h01 = HD[k + N], h11 = HD[k + N + 1];
      var top = h00 + (h10 - h00) * fx, bot = h01 + (h11 - h01) * fx;
      var hb = HA + HB * (top + (bot - top) * fy);
      if (EXTRA.fn !== null) { var ex = EXTRA.fn(x, z); if (ex !== null && isFinite(ex) && ex > hb) return ex; }   // finite guard: same contract as the sample guard above
      return hb;
    }
    // normalAt: central differences; eps defaults to one heightmap cell (the data's own resolution)
    function normalAt(x, z, out, eps) {
      eps = eps || CELL;
      var dx = heightAt(x + eps, z) - heightAt(x - eps, z), dz = heightAt(x, z + eps) - heightAt(x, z - eps);
      var nx = -dx, ny = 2 * eps, nz = -dz, il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      out = out || { x: 0, y: 0, z: 0 };
      out.x = nx * il; out.y = ny * il; out.z = nz * il; return out;
    }

    // ── tunables ─────────────────────────────────────────────────────────────────────────────────────────────
    var G = opts.G || 32, GV = G + 1;
    var SPLIT_K = opts.splitK || 1.2;
    var MAX_BUILDS = opts.maxBuildsPerFrame || 4, BUILD_MS = opts.buildMsPerFrame || 2.5;
    var CACHE_MAX = opts.cacheMax || 320;
    var LEAF_SPACING = opts.leafSpacing || Math.max(2, CELL * 0.5);   // ½ px: vertices land on + between samples
    // QUALITY SCALING (additive): the host FPS governor already calls api.setAnisotropy(af)
    // per tier (world-main _applyTerrainAF) and broadcasts window.__quality, but this module
    // exposed neither hook, so terrain stayed at fixed anisotropy 8 / splitK 1.2 on every GPU.
    // MEDIUM below is exactly the previous behaviour; ?terrainq=0 pins the old fixed values.
    var _terrainQOff = typeof location !== 'undefined' && /[?&]terrainq=0\b/.test(location.search);
    var TERRAIN_QUALITY = {
      POTATO: { splitK: 0.95, cacheMax: 192, buildMs: 1.5 },
      LOW:    { splitK: 1.1,  cacheMax: 256, buildMs: 2.0 },
      MEDIUM: { splitK: 1.2,  cacheMax: 320, buildMs: 2.5 },
      HIGH:   { splitK: 1.35, cacheMax: 384, buildMs: 3.0 },
      ULTRA:  { splitK: 1.5,  cacheMax: 448, buildMs: 3.5 }
    };
    var _pinned = { splitK: !!opts.splitK, cacheMax: !!opts.cacheMax, buildMs: !!opts.buildMsPerFrame };
    var curQuality = null, curAF = 8, ANISO_TEX = [];
    function regTex(tx) { if (tx) { tx.anisotropy = curAF; ANISO_TEX.push(tx); } return tx; }
    function setAnisotropy(n) {
      n = Math.max(1, Math.min(16, Math.round(+n) || 0));
      if (!n || n === curAF) return curAF;
      curAF = n;
      for (var i = 0; i < ANISO_TEX.length; i++) { var tx = ANISO_TEX[i]; if (tx.anisotropy !== n) { tx.anisotropy = n; if (tx.version > 0) tx.needsUpdate = true; } }
      return curAF;
    }
    function setQuality(name) {
      if (_terrainQOff || !Object.prototype.hasOwnProperty.call(TERRAIN_QUALITY, name) || name === curQuality) return curQuality;
      var q = TERRAIN_QUALITY[name]; curQuality = name;
      if (!_pinned.splitK) SPLIT_K = q.splitK;
      if (!_pinned.cacheMax) CACHE_MAX = q.cacheMax;
      if (!_pinned.buildMs) BUILD_MS = q.buildMs;
      selectionSettled = false; selMargin = 0;   // re-select LOD under the new split distance
      return curQuality;
    }
    var ROOT = 2 * HALF, MAX_LEVEL = 0;
    while (MAX_LEVEL < 12 && ROOT / Math.pow(2, MAX_LEVEL) / G > LEAF_SPACING * 1.001) MAX_LEVEL++;
    var DETAIL_TILE = opts.detailTile || 5 * PM;   // 8 m per detail repeat

    // ── shared material ──────────────────────────────────────────────────────────────────────────────────────
    var colorTex = hm.colorTex;
    if (colorTex) {
      colorTex.colorSpace = THREE.SRGBColorSpace;
      colorTex.wrapS = colorTex.wrapT = THREE.ClampToEdgeWrapping;
      regTex(colorTex); colorTex.needsUpdate = true;
    }
    var detail = regTex(makeDetailNormal(THREE, 256));   // was fixed anisotropy 4; now follows the tier (8 = LOW/MEDIUM)
    detail.channel = 1;   // WHY channel 1: normal map tiles on the 'uv1' attribute (world/DETAIL_TILE); colour on 'uv' (0..1 footprint)
    var material = new THREE.MeshStandardMaterial({
      map: colorTex || null, color: colorTex ? 0xffffff : 0x7a8a6a,
      normalMap: detail, normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94, metalness: 0.0,
    });
    material.name = 'terrain-v4';

    // ── SURFACE SHADING (2026-10-08, owner refs: jet-combat / Tesana mountains) ──────────────────────────────────
    // The colour map is ~10 m per pixel, so up close the ground read as one flat smear. On top of it, per pixel:
    // macro brightness variation (breaks the smear), rock on steep slopes (keeps the realm's hue: desert rock stays
    // red, forest rock grey-green), snow on high ground (not on cliffs), wet darker sand at the shoreline.
    // Two value-noise lookups + a few mixes: no textures, no extra draws. ?tsplat=0 = old flat look.
    var SPLAT = !(typeof location !== 'undefined' && /[?&]tsplat=0\b/.test(location.search));
    if (SPLAT) {
      // up to 8 round openings (x, z, radius, on) cut into the ground: the Underground Marketplace's capstone gap + its six glass oculi (2026-11-05;
      // was a single 145 m shaft that swallowed the whole Grid centre). setHole(x, z, r) = one opening, setHoles([[x, z, r], ...]) = several.
      var HOLES = []; for (var hi = 0; hi < 8; hi++) HOLES.push(new THREE.Vector4(0, 0, 0, 0));
      var SU = { uHoles: { value: HOLES },

        uSnowLo: { value: (opts.snowLoM != null ? opts.snowLoM : 430) * PM }, uSnowHi: { value: (opts.snowHiM != null ? opts.snowHiM : 520) * PM },
        uSea: { value: SEA_U }, uWater: { value: (meta.water_level_m != null ? +meta.water_level_m : (+meta.sea_level_m || 0)) * PM }, uRock: { value: opts.rockMix != null ? opts.rockMix : 1.0 }
      };
      // REALM SURFACE LAYERS (2026-10-15, owner: "get the terrains done"): each realm wedge from terrain.json realms[]
      // gets its own tiled material (the previously unused assets/terrain/*.webp set); Emberfall gets glowing crust cracks
      // + molten rivers in the flats, the forest swamp puddles + mud, the Void violet veins. ?tlayers=0 = off.
      var LAYERS = !(typeof location !== 'undefined' && /[?&]tlayers=0\b/.test(location.search)) && Array.isArray(meta.realms);
      if (LAYERS) {
        var LAYER_ID = { void: 1, desert: 2, volcano: 3, forest: 4, meadow: 5, ocean: 6, darkforest: 7, arctic: 8, suburb: 9 }, RA = [], RB = [];
        meta.realms.forEach(function (r) { var id = LAYER_ID[r.id]; if (!id) return; RA.push(new THREE.Vector4(r.c0 * Math.PI / 180, r.c1 * Math.PI / 180, r.r0_m * PM, r.r1_m * PM)); RB.push(id); });
        while (RA.length < 10) { RA.push(new THREE.Vector4(0, 0, 0, 0)); RB.push(0); }
        SU.uRA = { value: RA.slice(0, 10) }; SU.uRB = { value: RB.slice(0, 10) }; SU.uTime = { value: 0 };
        var white = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1); white.needsUpdate = true;
        var LTEX = { tLava: 'ground-lava-crust.webp', tDune: 'ground-sand.webp', tMoss: 'ground-forest-floor.webp', tFrost: 'ground-frost.webp', tRego: 'ground-regolith.webp', tObs: 'ground-obsidian.webp', tHarv: 'ground-harvest.webp', tGrass: 'ground-meadow-grass.webp', tRock: 'ground-rock.webp', tSnow: 'ground-snow.webp' };   // 2026-12-02 ground rework: seamless periodic textures (old set measured 8–41 edge discontinuity; root-moss was a macro mushroom photo at 12 m tiles)
        var tl = new THREE.TextureLoader(), lbase = opts.base || '/assets/terrain/';
        ['tRipN', 'tRipH'].forEach(function (k) {   // K23 sand ripples (Blender-previewed, kits/_src/k23_sand_ripples.py): 6 m tile, linear data
          SU[k] = { value: white };
          tl.load(lbase + (k === 'tRipN' ? 'ground-ripple-n.webp' : 'ground-ripple-h.webp'), function (tx) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; regTex(tx); SU[k].value = tx; }, undefined, function () { console.warn('[terrain-v4] ripple map missing', k); });
        });
        Object.keys(LTEX).forEach(function (k) {
          SU[k] = { value: white };
          tl.load(lbase + LTEX[k], function (tx) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace; regTex(tx); SU[k].value = tx; }, undefined, function () { console.warn('[terrain-v4] layer texture missing', LTEX[k]); });
        });
      }
      material.customProgramCacheKey = function () { return LAYERS ? 'tv4-splat-layers-v3' : 'tv4-splat-v3'; };
      material.onBeforeCompile = function (sh) {
        for (var k in SU) sh.uniforms[k] = SU[k];
        sh.vertexShader = 'varying vec3 vTWP; varying vec3 vTWN;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n  vTWP = (modelMatrix * vec4(position, 1.0)).xyz; vTWN = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = [
          'varying vec3 vTWP; varying vec3 vTWN; uniform float uSnowLo, uSnowHi, uSea, uWater, uRock; uniform vec4 uHoles[8];',
          (LAYERS ? '#define TV_LAYERS\nuniform vec4 uRA[10]; uniform float uRB[10]; uniform float uTime;\nuniform sampler2D tLava, tDune, tMoss, tFrost, tRego, tObs, tHarv, tGrass, tRock, tSnow, tRipN, tRipH;' : ''),
          'vec3 tvEmit = vec3(0.0); float tvRough = -1.0; float tvRip = 0.0; float tvVolc = 0.0; float tvArc = 0.0;',
          'float tvH(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.5); return fract(p.x * p.y); }',
          'float tvN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
          '  return mix(mix(tvH(i), tvH(i + vec2(1.0, 0.0)), f.x), mix(tvH(i + vec2(0.0, 1.0)), tvH(i + vec2(1.0, 1.0)), f.x), f.y); }',
          '#ifdef TV_LAYERS',
          'vec3 tvTx(sampler2D t, float tileM){ float sc = 1.0 / (tileM * 3.8889); vec2 u = vTWP.xz * sc; float w = tvN(vTWP.xz * 0.006); vec2 warp = (vec2(tvN(vTWP.xz * 0.011), tvN(vTWP.xz * 0.011 + 7.0)) - 0.5) * 0.85; vec3 c = texture2D(t, u + warp).rgb; vec2 ur = mat2(0.7648, -0.6442, 0.6442, 0.7648) * (u * 0.31) + 0.37; c = mix(c, texture2D(t, ur).rgb, 0.30 + 0.22 * w); c = mix(c, texture2D(t, u * 2.9 + 0.13).rgb, 0.16); float side = smoothstep(0.18, 0.55, 1.0 - clamp(vTWN.y, 0.0, 1.0)); if (side > 0.001) { vec2 us = (abs(vTWN.x) > abs(vTWN.z)) ? vTWP.zy * sc : vTWP.xy * sc; c = mix(c, texture2D(t, us + warp * 0.5).rgb, side * 0.85); } return c; }',   // 2026-12-02: slope-aware side projection kills XZ smear on steep ground; rotated macro sample + wider warp break tile repetition
          '#endif'
        ].join('\n') + '\n' + sh.fragmentShader.replace('#include <map_fragment>', [
          '#include <map_fragment>',
          '  for (int hI = 0; hI < 8; hI++) { if (uHoles[hI].w > 0.5 && distance(vTWP.xz, uHoles[hI].xy) < uHoles[hI].z) discard; }',
          '  {',
          '    float n1 = tvN(vTWP.xz * 0.004), n2 = tvN(vTWP.xz * 0.045) * 0.6 + tvN(vTWP.xz * 0.21) * 0.4;',
          '    vec3 base = diffuseColor.rgb;',
          '    base *= 0.88 + 0.24 * n1;',                                                            // macro variation
          '    float lum = dot(base, vec3(0.299, 0.587, 0.114));',
          '    base = max(mix(vec3(lum), base, 1.18), 0.0);',                                         // a touch more colour (refs are saturated)
          '    float green = smoothstep(0.0, 0.05, base.g - max(base.r, base.b));',                   // grassland: patchy light/dark grass
          '    base = mix(base, base * mix(vec3(0.78, 0.86, 0.72), vec3(1.16, 1.12, 0.86), n2), green * 0.5);',
          '#ifdef TV_LAYERS',
          '    {',
          '      vec2 Pm = vec2(vTWP.x, -vTWP.z); float rad0 = length(Pm), cmp0 = atan(Pm.x, Pm.y); if (cmp0 < 0.0) cmp0 += 6.2831853;',
          '      float cmp = cmp0 + (tvN(Pm * 0.0016) - 0.5) * 0.11 + (tvN(Pm * 0.005 + 3.0) - 0.5) * 0.045;',   // 2026-12-02: noise-warped wedge edges — boundaries wobble like real biome edges, no straight radial seams
          '      float rad = rad0 + (tvN(Pm * 0.0011 + 13.0) - 0.5) * 460.0;',
          '      float w1 = 0.0, w2 = 0.0, w3 = 0.0, w4 = 0.0, w5 = 0.0, w6 = 0.0, w7 = 0.0, w8 = 0.0, w9 = 0.0;',
          '      for (int i = 0; i < 10; i++) {',
          '        vec4 R = uRA[i]; int id = int(uRB[i] + 0.5); if (id == 0) continue;',
          '        float span = R.y - R.x; if (span < 0.0) span += 6.2831853;',
          '        float d = cmp - R.x; if (d < 0.0) d += 6.2831853; if (d > 6.2831853 - 0.05) d -= 6.2831853;',
          '        float ww = smoothstep(-0.20, 0.20, d) * (1.0 - smoothstep(span - 0.20, span + 0.20, d));',   // wider biome blend (2026-12-02: ±0.20 rad over noise-warped edges)
          '        ww *= smoothstep(R.z - 900.0, R.z + 900.0, rad) * (1.0 - smoothstep(R.w - 900.0, R.w + 900.0, rad));',   // radial biome fade widened: no inner-radius ring seam (2026-12-05 keep-working T20)
          '        if (id == 1) w1 = max(w1, ww); else if (id == 2) w2 = max(w2, ww); else if (id == 3) w3 = max(w3, ww); else if (id == 4) w4 = max(w4, ww);',
          '        else if (id == 5) w5 = max(w5, ww); else if (id == 6) w6 = max(w6, ww); else if (id == 7) w7 = max(w7, ww); else if (id == 9) w9 = max(w9, ww); else w8 = max(w8, ww);',
          '      }',
          '      float sw = w1 + w2 + w3 + w4 + w5 + w6 + w7 + w8 + w9; tvArc = w8;',
          '      if (sw > 0.001) {',
          '        float flat0 = clamp(vTWN.y, 0.0, 1.0); vec3 lay = vec3(0.0); vec3 lavaT = vec3(0.0);',
          '        if (w1 > 0.0) lay += tvTx(tObs, 24.0) * vec3(0.55, 0.5, 0.78) * w1;',
          '        if (w2 > 0.0) lay += mix(tvTx(tDune, 34.0), tvTx(tRego, 26.0), smoothstep(0.1, 0.3, 1.0 - flat0)) * w2;',
          '        if (w3 > 0.0) { lavaT = mix(tvTx(tLava, 28.0), tvTx(tLava, 7.5), 0.45); lay += vec3(dot(lavaT, vec3(0.3, 0.4, 0.3))) * vec3(0.5, 0.46, 0.46) * w3; }',
          '        if (w4 > 0.0) lay += tvTx(tMoss, 18.0) * 0.85 * w4;',
          '        if (w5 > 0.0) lay += mix(tvTx(tGrass, 10.0), tvTx(tHarv, 14.0) * vec3(0.92, 0.98, 0.82), smoothstep(0.45, 0.75, n1) * 0.10 * (0.5 + 0.5 * n2)) * mix(0.92, 1.08, n2) * w5;',   // meadow green-first, harvest a soft accent — no checkerboard quilt (2026-12-05 audit)
          '        if (w5 > 0.0) { float gNear = 1.0 - smoothstep(40.0, 380.0, distance(vTWP, cameraPosition)); float blade = tvN(vTWP.xz * vec2(2.4, 0.7)) * 0.55 + tvN(vTWP.xz * vec2(0.7, 2.4) + 31.0) * 0.45; base *= mix(1.0, 0.82 + 0.36 * blade, gNear * w5 * 0.8); float dry = smoothstep(0.6, 0.85, tvN(vTWP.xz * 0.008 + 83.0)) * smoothstep(0.85, 0.97, flat0); base = mix(base, base * vec3(1.12, 1.05, 0.72), dry * w5 * 0.12 * (0.5 + 0.5 * n2)); float flw = smoothstep(0.82, 0.92, tvN(vTWP.xz * 0.35 + 71.0)) * smoothstep(0.85, 0.97, flat0); base = mix(base, mix(vec3(0.95, 0.82, 0.32), vec3(0.94, 0.9, 0.94), step(0.5, tvN(vTWP.xz * 0.5 + 5.0))), flw * w5 * 0.55); float lush = smoothstep(0.45, 0.75, tvN(vTWP.xz * 0.012 + 37.0)); base = mix(base, base * vec3(0.9, 1.12, 0.85), lush * w5 * 0.15 * (0.5 + 0.5 * n2)); }',   // meadow flower speckle + lush green drifts (2026-11-28 r4)
          '        if (w6 > 0.0) lay += tvTx(tDune, 30.0) * vec3(1.06, 1.03, 0.97) * w6;',
          '        if (w7 > 0.0) lay += tvTx(tMoss, 16.0) * vec3(0.36, 0.46, 0.42) * w7;',   // swamp base darker than forest moss, green-leaning so pools stop reading as teal camo (2026-12-05 keep-working)
          '        if (w8 > 0.0) lay += mix(tvTx(tFrost, 20.0) * vec3(1.02, 1.05, 1.12), vec3(0.86, 0.90, 0.95), 0.38) * w8;',   // frost reads pale blue-white, not green-teal camo (2026-12-05 audit)
          '        if (w9 > 0.0) lay += mix(tvTx(tGrass, 12.0) * vec3(0.72, 0.78, 0.66), tvTx(tRock, 20.0) * vec3(0.52, 0.53, 0.55), smoothstep(0.58, 0.78, tvN(vTWP.xz * 0.01 + 71.0))) * w9;',   // suburb layer: lawns + paved patches (was missing → dark slab)
          '        float far = smoothstep(900.0, 7000.0, distance(vTWP, cameraPosition));',
          '        base = mix(base, lay / sw, smoothstep(0.02, 0.4, sw) * mix(0.97, 0.95, far));',   // 2026-12-02: normalized coverage — color map is macro tint only; 2026-12-05: far coverage raised so painted path ribbons stop showing through at distance
          '        float rockM = smoothstep(0.22, 0.55, 1.0 - flat0); base = mix(base, base * vec3(0.7, 0.68, 0.66) + vec3(0.03), rockM * 0.4);',   // slope rock breakup on every biome (2026-11-28 r2)
          '        base *= mix(1.0, 0.9 + 0.2 * n2, (w4 + w7) * 0.7);',   // forest-floor litter patchiness (2026-11-28 r2)
          '        if (w2 + w6 > 0.0) {',                                                                // wind ripples (desert + beaches): fade by 1400 u, none on slip faces (2026-11-28: longer read + dune crest shading)
          '          tvRip = (w2 + w6 * 0.6) * (1.0 - smoothstep(120.0, 1400.0, distance(vTWP, cameraPosition))) * smoothstep(0.78, 0.95, flat0);',
          '          float rh = texture2D(tRipH, vTWP.xz / 23.3333).r; base *= mix(1.0, 0.88 + 0.24 * rh, tvRip);',   // stronger ripple read (2026-11-28 r3)
          '          float duneFade = 1.0 - smoothstep(1600.0, 4200.0, distance(vTWP, cameraPosition));',   // ridge shading fades with distance: far LOD patches stop striping into band lines (2026-12-05 keep-working T4)
          '          float crest = clamp(dot(normalize(vec3(vTWN.x, 0.0, vTWN.z) + vec3(0.0001)), normalize(vec3(0.8, 0.0, 0.6))), -1.0, 1.0);',   // windward faces catch light, slip faces fall into shade
          '          base *= mix(1.0, 0.94 + 0.10 * crest, (w2 + w6 * 0.6) * smoothstep(0.05, 0.35, 1.0 - flat0) * duneFade);',
          '          float moist = smoothstep(0.55, 0.8, tvN(vTWP.xz * 0.004 + 31.0)) * smoothstep(0.9, 0.98, flat0); base = mix(base, base * vec3(0.82, 0.76, 0.68), moist * (w2 + w6 * 0.6) * 0.5);',   // damp hollows read darker than dry crests
          '          float duneBand = sin(dot(vTWP.xz, vec2(0.8, 0.6)) * 0.012 + tvN(vTWP.xz * 0.003) * 9.0); float duneBand2 = sin(dot(vTWP.xz, vec2(0.8, 0.6)) * 0.031 + tvN(vTWP.xz * 0.008 + 5.0) * 7.0); float duneBand3 = sin(dot(vTWP.xz, vec2(0.8, 0.6)) * 0.075 + tvN(vTWP.xz * 0.02 + 9.0) * 5.0); float duneRidge = duneBand * 0.6 + duneBand2 * 0.28 + duneBand3 * 0.12; base *= mix(1.0, 0.84 + 0.26 * duneRidge, w2 * smoothstep(0.5, 0.95, flat0) * duneFade); base = mix(base, base * vec3(1.18, 1.12, 1.02), smoothstep(0.6, 0.95, duneRidge) * w2 * 0.65 * duneFade); float duneLee = sin(dot(vTWP.xz + vec2(0.8, 0.6) * 14.0, vec2(0.8, 0.6)) * 0.012 + tvN((vTWP.xz + vec2(0.8, 0.6) * 14.0) * 0.003) * 9.0); base *= mix(1.0, 0.92 + 0.1 * clamp(duneBand - duneLee, -1.0, 1.0), w2 * smoothstep(0.5, 0.95, flat0) * duneFade);',   // three-scale wind-carved dune ridges: stronger lit crests, lee faces in shade (2026-11-28 r4)
          '          float grain2 = tvN(vTWP.xz * 0.4) * 0.6 + tvN(vTWP.xz * 1.3) * 0.4; base *= mix(1.0, 0.94 + 0.12 * grain2, (w2 + w6 * 0.6) * (1.0 - smoothstep(200.0, 1600.0, distance(vTWP, cameraPosition))));',   // sand grain speckle at play distance (2026-11-28 r2)
          '          float peb2 = smoothstep(0.78, 0.9, tvN(vTWP.xz * 0.16 + 13.0)); base = mix(base, base * vec3(0.72, 0.62, 0.52), peb2 * w2 * 0.5);',
          '          float sNear = 1.0 - smoothstep(30.0, 320.0, distance(vTWP, cameraPosition)); float grain3 = tvN(vTWP.xz * 3.1) * 0.5 + tvN(vTWP.xz * 7.0 + 9.0) * 0.5; base *= mix(1.0, 0.9 + 0.2 * grain3, sNear * (w2 + w6 * 0.6) * 0.85); float shell = smoothstep(0.93, 0.98, tvN(vTWP.xz * 1.7 + 47.0)) * sNear; base = mix(base, vec3(0.93, 0.9, 0.84), shell * (w2 + w6) * 0.5);',   // pebble/dark-sand patches break the flat read (2026-11-28 r2)
          '        }',
          '        if (w3 > 0.0) {',
          '          float crack = pow(clamp((lavaT.r - lavaT.g) * 2.4, 0.0, 1.0), 2.2) * smoothstep(0.4, 0.8, w3);',   // cracks only, core-gated so lava never bleeds into neighbours (2026-12-05 polish)
          '          float pulse = 0.72 + 0.28 * sin(uTime * 1.6 + tvN(vTWP.xz * 0.01) * 6.2831853);',
          '          tvEmit += vec3(1.0, 0.32, 0.04) * crack * pulse * w3 * 0.85;',
          '          tvVolc = w3; float alt = smoothstep(466.0, 1478.0, vTWP.y); base = mix(base, vec3(0.07, 0.035, 0.025), alt * w3 * 0.55);',
          '          tvEmit += vec3(1.0, 0.36, 0.05) * crack * pulse * w3 * alt * 1.4; float crater = smoothstep(2050.0, 2250.0, vTWP.y); tvEmit += vec3(1.0, 0.45, 0.08) * crater * (0.15 + 0.85 * crack) * pulse * w3 * 1.2;',
          '          float slp = 1.0 - flat0;',                                                                                 // mountain magma: hot core + downhill streaks on slopes
          '          tvEmit += vec3(1.0, 0.55, 0.12) * pow(crack, 3.0) * pulse * w3 * 1.6;',
          '          float streak = smoothstep(0.55, 0.85, tvN(vec2(vTWP.x * 0.02, vTWP.z * 0.004) + tvN(vTWP.xz * 0.006) * 2.0)) * smoothstep(0.18, 0.45, slp);',
          '          tvEmit += vec3(1.0, 0.38, 0.05) * streak * crack * pulse * w3 * 2.2;',
          '          float rv = 1.0 - smoothstep(0.008, 0.025, abs(tvN(vTWP.xz * 0.0011) - 0.5));',
          '          rv *= smoothstep(0.86, 0.96, flat0) * smoothstep(0.55, 0.85, w3) * smoothstep(300.0, 900.0, vTWP.y);',
          '          float flow = 0.65 + 0.35 * tvN(vTWP.xz * 0.05 + vec2(uTime * 0.3, uTime * 0.11));',
          '          base = mix(base, vec3(0.3, 0.06, 0.01), rv);',
          '          tvEmit += vec3(1.0, 0.30, 0.03) * rv * flow * 0.85; tvRough = mix(0.94, 0.45, rv);',
          '        }',
          '        if (w4 > 0.0) {',
          '          float pn = tvN(vTWP.xz * 0.006 + 11.0), fl = smoothstep(0.9, 0.97, flat0) * w4;',
          '          float mud = smoothstep(0.64, 0.70, pn) * fl, pud = smoothstep(0.72, 0.78, pn) * fl * smoothstep(0.5, 0.9, w4);',   // forest puddles sparse, not a grey maze (2026-12-05 audit)
          '          base = mix(base, base * vec3(0.55, 0.45, 0.32), mud * 0.8);',
          '          float pudD = smoothstep(0.57, 0.72, pn) * fl; base = mix(base, mix(vec3(0.06, 0.12, 0.1), vec3(0.015, 0.05, 0.05), pudD), pud); tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.06, pud);',
          '          vec3 vDir4 = normalize(cameraPosition - vTWP); float fres4 = pow(1.0 - clamp(vDir4.y, 0.0, 1.0), 2.0); base = mix(base, vec3(0.35, 0.45, 0.42), fres4 * pud * 0.2); float rip4 = sin(pn * 90.0 - uTime * 1.4 + tvN(vTWP.xz * 0.4) * 4.0) * 0.5 + 0.5; base *= mix(1.0, 0.92 + 0.16 * rip4, pud * 0.6); float rim4 = pud * (1.0 - pud) * 4.0; base = mix(base, vec3(0.55, 0.6, 0.5), rim4 * 0.25);',
          '          float dapple = smoothstep(0.58, 0.85, tvN(vTWP.xz * 0.03 + 17.0)) * smoothstep(0.5, 0.8, tvN(vTWP.xz * 0.11 + 3.0)) * fl; base = mix(base, base * vec3(1.35, 1.3, 0.95), dapple * 0.5); float litter = smoothstep(0.6, 0.85, tvN(vTWP.xz * 0.07 + 29.0)) * fl; base = mix(base, base * vec3(0.85, 0.72, 0.5), litter * 0.45);',   // canopy light dapple + leaf-litter patches on the forest floor (2026-11-28 r4)
          '        }',
          '        if (w7 > 0.0) {',   // darkforest swamp: flat ground pools into murky dark-teal water, mud darkens the rim (REFILL-2 2026-12-01: pool diffuse/emissive darkened from neon-teal so pools read murky, w7 terms only)
          '          float pn7 = tvN(vTWP.xz * 0.005 + 23.0), fl7 = smoothstep(0.86, 0.96, flat0) * w7;',   // pool noise scale matches the scatter generator replica so reeds/lilies fringe real pools (2026-12-05 keep-working)
          '          float far7 = smoothstep(900.0, 3200.0, distance(vTWP, cameraPosition));',   // wide-altitude read: pools/mist settle into a macro swamp tone instead of bright mottle (2026-12-05 keep-working2)
          '          float pudT7 = mix(0.70, 0.82, far7); float mud7 = smoothstep(0.62, 0.68, pn7) * fl7 * mix(1.0, 0.45, far7), pud7 = smoothstep(pudT7, pudT7 + 0.06, pn7) * fl7 * smoothstep(0.65, 0.95, w7) * mix(1.0, 0.12, far7);',   // sparser, core-gated pools: swamp water, not half-ground camo (2026-12-05 keep-working)
          '          base = mix(base, base * vec3(0.34, 0.36, 0.32), mud7 * 0.85); tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.35, mud7 * 0.6);',   // wide wet mud rims with sheen (2026-11-28 r2)
          '          base = mix(base, vec3(0.01, 0.075, 0.065), pud7); tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.05, pud7);',   // murkier pool water: less teal contrast against the moss (2026-12-05 keep-working)
          '          float alg7 = smoothstep(0.55, 0.78, tvN(vTWP.xz * 0.09 + 7.0)) * pud7; base = mix(base, vec3(0.04, 0.13, 0.07), alg7 * 0.45);',   // algae speckle on pool surfaces (2026-11-28 r3, softened 2026-12-05)
          '          float deep7 = smoothstep(0.72, 0.84, pn7) * pud7; base = mix(base, vec3(0.005, 0.06, 0.055), deep7 * 0.7); float shal7 = smoothstep(0.5, 0.62, tvN(vTWP.xz * 0.02 + 53.0)) * mud7 * (1.0 - pud7); base = mix(base, vec3(0.025, 0.1, 0.07), shal7 * 0.3); tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.08, shal7);',   // pool variety: deep dark centres, shallow pans kept subtle (2026-11-28 r4, softened 2026-12-05)
          '          tvEmit += vec3(0.0, 0.05, 0.035) * pud7 * (0.45 + 0.5 * tvN(vTWP.xz * 0.05));',
          '          vec3 vDir7 = normalize(cameraPosition - vTWP); float fres7 = pow(1.0 - clamp(vDir7.y, 0.0, 1.0), 2.0); base = mix(base, vec3(0.26, 0.36, 0.34), fres7 * pud7 * 0.22 * mix(1.0, 0.3, far7)); float rip7 = sin(pn7 * 110.0 - uTime * 1.1 + tvN(vTWP.xz * 0.3 + 3.0) * 5.0) * 0.5 + 0.5; base *= mix(1.0, 0.9 + 0.2 * rip7, pud7 * 0.55); float reed7 = smoothstep(0.75, 0.92, tvN(vec2(vTWP.x * 2.6, vTWP.z * 0.25) + 61.0)) * mud7 * (1.0 - pud7); base = mix(base, vec3(0.1, 0.22, 0.08), reed7 * 0.6); float rim7b = pud7 * (1.0 - pud7) * 4.0; base = mix(base, vec3(0.42, 0.5, 0.42), rim7b * 0.12 * mix(1.0, 0.25, far7));',
          '          float mist7 = smoothstep(0.38, 0.7, tvN(vTWP.xz * 0.002 + 41.0)) * fl7 * mix(1.0, 0.35, far7); base = mix(base, vec3(0.3, 0.4, 0.38), mist7 * 0.1); tvEmit += vec3(0.02, 0.035, 0.028) * mist7; float rim7 = pud7 * (1.0 - deep7) * mud7; base = mix(base, vec3(0.04, 0.13, 0.09), rim7 * 0.3); base = mix(base, vec3(0.035, 0.09, 0.07), far7 * fl7 * 0.55);',   // mist + pool rims kept quiet so the swamp reads finished, not patchwork (2026-12-05 keep-working)
          '        }',
          '        if (w1 > 0.0) { float vein = 1.0 - smoothstep(0.0, 0.008, abs(tvN(vTWP.xz * 0.0016 + 5.0) - 0.5)); tvEmit += vec3(0.42, 0.22, 0.9) * vein * smoothstep(0.75, 0.95, w1) * 0.45; }',   // thin violet veins, no spill into neighbour wedges (2026-12-05 audit)
          '      }',
          '    }',
          '#endif',
          '    float slope = 1.0 - clamp(vTWN.y, 0.0, 1.0);',
          '    float rock = smoothstep(0.20, 0.50, slope + (n2 - 0.5) * 0.16) * uRock;',
          '#ifdef TV_LAYERS',
          '    vec3 rockCol = mix(tvTx(tRock, 48.0), vec3(0.42, 0.40, 0.38), 0.5) * mix(vec3(0.7, 0.68, 0.66), vec3(1.06, 1.0, 0.94), smoothstep(0.04, 0.30, lum));',   // 2026-12-02: real rock texture, slope-projected; 2026-12-05: larger tile + softened so steep faces read rock, not cobble mosaic
          '#else',
          '    vec3 grey = mix(vec3(0.16, 0.15, 0.15), vec3(0.52, 0.50, 0.47), smoothstep(0.04, 0.30, lum));',
          '    vec3 rockCol = mix(grey, base, 0.25) * (0.80 + 0.40 * n2);',
          '#endif',
          '    base = mix(base, rockCol, rock); base = mix(base, vec3(0.04, 0.02, 0.01), tvVolc * smoothstep(466.0, 1478.0, vTWP.y) * 0.90);',
          '    float sLo = mix(uSnowLo, 200.0 * 3.8889, tvArc); float sHi = mix(uSnowHi, 320.0 * 3.8889, tvArc);',   // arctic wedge: snowline drops so the snow peaks read white (2026-12-05: global 430/520 + steep slope gate measured 0% snow on the 427-613 m peaks)
          '    float snow = smoothstep(sLo, sHi, vTWP.y + (n1 - 0.5) * (sHi - sLo)) * (1.0 - smoothstep(mix(0.38, 0.60, tvArc), mix(0.62, 0.88, tvArc), slope)) * (1.0 - tvVolc);',   // no snow cap on the magma mountain (Emberfall wedge); cliffs stay rock
          '#ifdef TV_LAYERS',
          '    base = mix(base, mix(tvTx(tSnow, 55.0), vec3(0.93, 0.95, 0.98), 0.45) * (0.94 + 0.06 * n2), snow);',   // snow reads as snow, not grey cobble mosaic (2026-12-05 audit)
          '#else',
          '    base = mix(base, vec3(0.90, 0.93, 0.97) * (0.94 + 0.06 * n2), snow);',
          '#endif',
          '    float depthW = uWater - vTWP.y;',   // 2026-12-02: shoreline at the real water level (water_level_m), not sea_level_m
          '    float shoreWob = (tvN(vTWP.xz * 0.06) - 0.5) * 4.0 + (tvN(vTWP.xz * 0.3 + 7.0) - 0.5) * 1.2;',
          '    float wet = 1.0 - smoothstep(uWater + 1.0 + shoreWob, uWater + 10.0 + shoreWob, vTWP.y); float wet2 = 1.0 - smoothstep(uWater + 0.2 + shoreWob, uWater + 3.0 + shoreWob, vTWP.y);',
          '    base = mix(base, base * vec3(0.62, 0.58, 0.5), wet * 0.85); base = mix(base, base * vec3(0.5, 0.47, 0.42), wet2 * 0.5); tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.45, wet2 * 0.7);',   // wet sand darkens and desaturates
          '    if (depthW > 0.0) {',   // submerged bed: shallow sand → deep teal, so the water edge reads as water from the ground side too
          '      vec3 bed = mix(base * vec3(0.85, 0.8, 0.62), vec3(0.05, 0.16, 0.16), smoothstep(0.0, 14.0, depthW));',
          '      bed = mix(bed, vec3(0.02, 0.07, 0.1), smoothstep(10.0, 60.0, depthW));',
          '      base = mix(base, bed, smoothstep(0.0, 2.5, depthW));',
          '      tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.25, smoothstep(0.0, 6.0, depthW));',
          '      float caust = pow(tvN(vTWP.xz * 0.55 + vec2(uTime * 0.22, uTime * 0.13)) * tvN(vTWP.xz * 0.4 - vec2(uTime * 0.17, uTime * 0.1) + 5.0), 2.0) * 3.2; base += vec3(0.35, 0.5, 0.45) * caust * smoothstep(0.5, 3.0, depthW) * (1.0 - smoothstep(8.0, 26.0, depthW)) * 0.5;',
          '    }',
          '    float fwD = fwidth(depthW); float bandW = 3.2 + fwD * 2.4; float laceSoft = min(fwD * 0.35, 0.22);',   // 2026-12-06: far-bank feather — band + lace threshold widen with pixel footprint so distant waterlines stop reading as a hard line
          '    float foamBand = (1.0 - smoothstep(0.0, bandW, abs(depthW + 0.6 + shoreWob * 0.5))) * smoothstep(0.45 - laceSoft, 0.75 + laceSoft, tvN(vTWP.xz * 0.32 + tvN(vTWP.xz * 0.05) * 3.0));',
          '    base = mix(base, vec3(0.92, 0.96, 0.97), foamBand * 0.55);',
          '    float near = 1.0 - smoothstep(60.0, 420.0, distance(vTWP, cameraPosition));',          // fine grain only where you can see it
          '    if (near > 0.0) { float n3 = tvN(vTWP.xz * 0.9) * 0.6 + tvN(vTWP.xz * 2.3) * 0.4; base *= mix(1.0, 0.80 + 0.40 * n3, near * 0.9); }',
          '    float dirt = smoothstep(0.55, 0.8, tvN(vTWP.xz * 0.02 + 51.0)) * (1.0 - slope); base = mix(base, base * vec3(0.78, 0.68, 0.55), dirt * 0.35);',   // 2026-12-02: worn dirt patches on flat ground, every biome
          '    float peb = smoothstep(0.8, 0.92, tvN(vTWP.xz * 0.5 + 23.0)); base = mix(base, base * vec3(0.75, 0.74, 0.72) + vec3(0.04), peb * near * 0.5);',
          '    float pathN = tvN(vTWP.xz * 0.006 + 97.0) + (tvN(vTWP.xz * 0.02 + 3.0) - 0.5) * 0.12; float path = (1.0 - smoothstep(0.0, 0.02, abs(pathN - 0.5))) * (1.0 - smoothstep(0.25, 0.5, slope)) * smoothstep(0.0, 3.0, depthW + 6.0); float pathEdge = (1.0 - smoothstep(0.035, 0.09, abs(pathN - 0.5))) * (1.0 - smoothstep(0.25, 0.5, slope)); float pathGate = 1.0 - smoothstep(0.3, 0.7, tvVolc); base = mix(base, base * vec3(0.8, 0.7, 0.55), pathEdge * pathGate * 0.35); base = mix(base, vec3(0.16, 0.12, 0.08) * (0.85 + 0.3 * n2), path * pathGate * 0.30);',   // near-camera pebble speckle
          '    tvRough = mix(tvRough < 0.0 ? 0.94 : tvRough, 0.86 + 0.14 * n2, 0.3);',   // roughness breakup so light stops reading as one flat sheet
          '    diffuseColor.rgb = base;',
          '  }'
        ].join('\n'))
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n#ifdef TV_LAYERS\n  if (tvRip > 0.001) { vec3 rn = texture2D(tRipN, vTWP.xz / 23.3333).xyz * 2.0 - 1.0; vec3 nW = normalize(vTWN + vec3(rn.x, 0.0, rn.y) * 0.8); float ripK = tvRip * smoothstep(0.08, 0.4, abs(normal.z)); normal = normalize(mix(normal, normalize((viewMatrix * vec4(nW, 0.0)).xyz), ripK)); }\n#endif')   // 2026-12-02: ripple normal fades at grazing view angles (moiré)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += tvEmit;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (tvRough >= 0.0) roughnessFactor = tvRough;');
      };
      material.userData.splat = SU;
    }

    var group = new THREE.Group(); group.name = 'world-terrain-v4';
    if (scene) scene.add(group);

    // ── shared index buffer (identical topology for every patch) ────────────────────────────────────────────
    // verts: GV² grid (row-major, j = z) then 4 skirts × GV (north, east, south, west edges)
    var GRID_V = GV * GV, VCOUNT = GRID_V + 4 * GV;
    var idx = [];
    for (var j = 0; j < G; j++) for (var i = 0; i < G; i++) {
      var a = j * GV + i, b = a + 1, c = a + GV, d = c + 1;
      idx.push(a, c, b, b, c, d);   // CCW seen from +Y (derived: (c-a)×(b-a) = +Y)
    }
    // skirt quads: top edge list ordered so (t_k, t_k+1, s_k) winds outward
    function edgeTop(e, k) {   // e: 0 N(z-), 1 E(x+), 2 S(z+), 3 W(x-)
      if (e === 0) return k;                                  // i increasing along north edge
      if (e === 1) return k * GV + G;                         // j increasing along east edge
      if (e === 2) return G * GV + (G - k);                   // i decreasing along south edge
      return (G - k) * GV;                                    // j decreasing along west edge
    }
    for (var e = 0; e < 4; e++) for (var k = 0; k < G; k++) {
      var t0 = edgeTop(e, k), t1 = edgeTop(e, k + 1), s0 = GRID_V + e * GV + k, s1 = s0 + 1;
      idx.push(t0, t1, s0, t1, s1, s0);
    }
    var INDEX = new THREE.BufferAttribute(VCOUNT > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1);
    var TRIS = idx.length / 3;

    // ── geometry pool ────────────────────────────────────────────────────────────────────────────────────────
    // WHY a pool: all patches share one vertex layout, so an evicted patch's BufferGeometry (and its GPU buffers)
    // is just rewritten for the next patch — no allocation churn, no GC spikes while flying.
    var pool = [], allGeos = [];
    function takeGeo() {
      var g = pool.pop();
      if (g) return g;
      g = new THREE.BufferGeometry();
      g.setIndex(INDEX);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VCOUNT * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(VCOUNT * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(VCOUNT * 2), 2));
      g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(VCOUNT * 2), 2));
      g.boundingBox = new THREE.Box3(); g.boundingSphere = new THREE.Sphere();
      allGeos.push(g);
      return g;
    }

    // ── quadtree nodes ───────────────────────────────────────────────────────────────────────────────────────
    // node: { lvl, x0, z0, size, cx, cz, hmin, hmax, kids|null, mesh|null, shownFrame, usedFrame }
    // hmin/hmax come from a coarse 9×9 sampling at creation (for the split distance) and are replaced by the
    // exact vertex range once built.
    function makeNode(lvl, x0, z0, size) {
      var hmin = Infinity, hmax = -Infinity, S = 8;
      for (var b = 0; b <= S; b++) for (var a = 0; a <= S; a++) {
        var h = meshHeightAt(x0 + size * a / S, z0 + size * b / S); if (h < hmin) hmin = h; if (h > hmax) hmax = h;
      }
      return { lvl: lvl, x0: x0, z0: z0, size: size, cx: x0 + size / 2, cz: z0 + size / 2, hmin: hmin, hmax: hmax, kids: null, mesh: null, usedFrame: 0 };
    }
    var root = makeNode(0, -HALF, -HALF, ROOT);
    var builtCount = 0, builtList = [];

    // bordered height scratch: (GV+2)² samples = the patch grid + a 1-vertex ring, so normals come from central
    // differences of samples we already have (1 heightAt per vertex instead of 5). WHY patch spacing as the
    // difference step: a coarse patch lit with pixel-scale normals sparkles; lit at its own spacing it reads as
    // the smoothed shape it actually is — and both sides of a shared edge see the same neighbour samples.
    var BW = GV + 2, HB_ = new Float32Array(BW * BW);
    function buildNode(nd) {
      var geo = takeGeo(), P = geo.attributes.position.array, NR = geo.attributes.normal.array, UV = geo.attributes.uv.array, UV1 = geo.attributes.uv1.array;
      var sp = nd.size / G, hmin = Infinity, hmax = -Infinity, inv2 = 1 / (2 * HALF);
      for (var bj = 0; bj < BW; bj++) for (var bi = 0; bi < BW; bi++) HB_[bj * BW + bi] = meshHeightAt(nd.x0 + (bi - 1) * sp, nd.z0 + (bj - 1) * sp);
      var sp2 = 2 * sp;
      for (var jj = 0; jj < GV; jj++) for (var ii = 0; ii < GV; ii++) {
        var x = nd.x0 + ii * sp, z = nd.z0 + jj * sp, c0 = (jj + 1) * BW + ii + 1, h = HB_[c0], v = jj * GV + ii;
        P[v * 3] = x; P[v * 3 + 1] = h; P[v * 3 + 2] = z;
        var NE = 2 * CELL, ne2 = 2 * NE;   // fixed world-space epsilon: shared edge vertices get identical normals at every LOD (no Sand Sea seam lines)
        var nx = meshHeightAt(x - NE, z) - meshHeightAt(x + NE, z), nz = meshHeightAt(x, z - NE) - meshHeightAt(x, z + NE), il = 1 / Math.sqrt(nx * nx + ne2 * ne2 + nz * nz);
        NR[v * 3] = nx * il; NR[v * 3 + 1] = ne2 * il; NR[v * 3 + 2] = nz * il;
        UV[v * 2] = (x + HALF) * inv2; UV[v * 2 + 1] = 1 - (z + HALF) * inv2;   // flipY: image row 0 (north) at v=1
        UV1[v * 2] = x / DETAIL_TILE; UV1[v * 2 + 1] = z / DETAIL_TILE;
        if (h < hmin) hmin = h; if (h > hmax) hmax = h;
      }
      // skirt depth: must exceed the worst mismatch vs a neighbour one LOD coarser — scales with spacing & relief
      var skirt = Math.max(2, sp * 1.2 + (hmax - hmin) * 0.12);
      nd.skirt = skirt; nd.stitchMask = 0;   // P1-9: edges are built at raw ground truth; applyStitch()
      // (end of refresh) stitches an edge only while its DISPLAYED neighbour is exactly one level coarser.
      // WHY not at build time: stitching every patch's edges unconditionally ALSO bends the coarse side's
      // edge away from the chord the fine side targets — measured residual (g[m+2]-g[m])/4, worst 339.6u =
      // 87.3 m (confirm-79m.cjs, 2026-11-20). A static build-time stitch can never be right for both
      // neighbours: the same vertex must be the chord average (neighbour coarser) and ground truth
      // (neighbour same level), so the stitch is applied per frame from the live displayed set instead.
      // Trade-off (unchanged): meshHeightAt/heightAt still return the raw heightmap, so objects seated by
      // heightAt can float/sink vs a stitched edge by up to the local chord curvature.
      for (var e2 = 0; e2 < 4; e2++) for (var k2 = 0; k2 < GV; k2++) {
        var t = edgeTop(e2, k2), s = GRID_V + e2 * GV + k2;
        P[s * 3] = P[t * 3]; P[s * 3 + 1] = P[t * 3 + 1] - skirt; P[s * 3 + 2] = P[t * 3 + 2];
        NR[s * 3] = NR[t * 3]; NR[s * 3 + 1] = NR[t * 3 + 1]; NR[s * 3 + 2] = NR[t * 3 + 2];   // lit like the edge it hangs from
        UV[s * 2] = UV[t * 2]; UV[s * 2 + 1] = UV[t * 2 + 1]; UV1[s * 2] = UV1[t * 2]; UV1[s * 2 + 1] = UV1[t * 2 + 1];
      }
      geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = geo.attributes.uv.needsUpdate = geo.attributes.uv1.needsUpdate = true;
      geo.boundingBox.min.set(nd.x0, hmin - skirt, nd.z0); geo.boundingBox.max.set(nd.x0 + nd.size, hmax, nd.z0 + nd.size);
      geo.boundingBox.getBoundingSphere(geo.boundingSphere);
      nd.hmin = hmin; nd.hmax = hmax;
      var m = new THREE.Mesh(geo, material);
      m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = !!opts.castShadow;
      m.visible = false; m.name = 'tv4-L' + nd.lvl; m.userData.tv4Level = nd.lvl;
      group.add(m);
      nd.mesh = m; builtCount++; builtList.push(nd);
    }
    function freeNode(nd) {
      group.remove(nd.mesh); pool.push(nd.mesh.geometry); nd.mesh = null; builtCount--;
    }

    // ── selection ────────────────────────────────────────────────────────────────────────────────────────────
    var cam = new THREE.Vector3(0, HALF, 0), camTmp = new THREE.Vector3(), frame = 0, queue = [];
    // finite guard: a bad camera sample keeps the last finite camera (the default high view until one
    // lands) — a NaN sample fed distTo() NaN, wantSplit() read false at the root, and the whole world
    // collapsed to the single root patch for that frame, with every finer patch evictable.
    function sampleCam() {
      if (!camera) return false;
      camera.getWorldPosition(camTmp);
      if (!isFinite(camTmp.x) || !isFinite(camTmp.y) || !isFinite(camTmp.z)) return false;
      var changed = camTmp.x !== cam.x || camTmp.y !== cam.y || camTmp.z !== cam.z;
      if (changed) cam.copy(camTmp);
      return changed;
    }
    function distTo(nd) {   // camera → patch AABB (3D; hmin/hmax from sampling or the built vertices)
      var dx = Math.max(nd.x0 - cam.x, 0, cam.x - (nd.x0 + nd.size));
      var dz = Math.max(nd.z0 - cam.z, 0, cam.z - (nd.z0 + nd.size));
      var dy = Math.max(nd.hmin - cam.y, 0, cam.y - nd.hmax);
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    // decision margin: smallest |dist - threshold| over the split decisions a selection makes.
    // distTo() is the distance to a fixed AABB, so it changes by at most the camera displacement;
    // while the camera stays within selMargin of selCam (the sample the settled selection was
    // computed for) no decision can flip. Forced splits are excluded: their split does not read
    // dist, and the LOD-cap pass that forced them re-derives the same forcing from the same
    // shown levels whenever a full update does run.
    var marginAcc = Infinity, selMargin = 0, selCam = { x: 0, y: 0, z: 0 };
    function wantSplit(nd) {   // P1-9: forceFrame = LOD-cap forced split (see enforceLodCap)
      if (nd.lvl >= MAX_LEVEL) return false;
      if (nd.forceFrame === frame) return true;
      var d = distTo(nd), th = nd.size * SPLIT_K, m = d < th ? th - d : d - th;
      if (m < marginAcc) marginAcc = m;
      return d < th;
    }
    function kidsOf(nd) {
      if (!nd.kids) { var h = nd.size / 2, L = nd.lvl + 1; nd.kids = [makeNode(L, nd.x0, nd.z0, h), makeNode(L, nd.x0 + h, nd.z0, h), makeNode(L, nd.x0, nd.z0 + h, h), makeNode(L, nd.x0 + h, nd.z0 + h, h)]; }
      return nd.kids;
    }
    function request(nd) { if (!nd.mesh && nd.queuedFrame !== frame) { nd.queuedFrame = frame; nd.prio = distTo(nd) / nd.size; queue.push(nd); } }
    // readyCover: already-built meshes that tile nd's area (used while a merge target is still building)
    function readyCover(nd, out) {
      if (nd.mesh) { out.push(nd); return true; }
      if (!nd.kids) return false;
      var mark = out.length;
      for (var q = 0; q < 4; q++) if (!readyCover(nd.kids[q], out)) { out.length = mark; return false; }
      return true;
    }
    // select: pushes the patches to draw for nd's area into out; returns true when the area is fully covered
    function select(nd, out) {
      if (nd.mesh) nd.usedFrame = frame;   // visited = wanted soon; a built sibling waiting on others must not be evicted
      if (wantSplit(nd)) {
        var kids = kidsOf(nd), mark = out.length, ok = true;
        for (var q = 0; q < 4; q++) if (!select(kids[q], out)) ok = false;
        if (ok) return true;
        // children not all ready → keep this coarser patch up instead (no holes, no overlap)
        out.length = mark;
        if (nd.mesh) { out.push(nd); return true; }
        request(nd);
        return false;
      }
      if (nd.mesh) { out.push(nd); return true; }
      request(nd);
      return !!(nd.kids && readyCover(nd, out));   // merging: finer patches stay until this one is built
    }

    var shown = [], selectionSettled = false, stats_ = { chunks: 0, tris: 0, lodCounts: {}, built: 0, pooled: 0, queued: 0, updateMs: 0, maxLevel: MAX_LEVEL, maxBuildMs: 0, builds: 0, lodCapForced: 0, selectionRuns: 0, stationarySkips: 0, marginSkips: 0, selMargin: 0 };
    function runBuilds(maxN, maxMs) {
      if (!queue.length) return;
      queue.sort(function (a, b) { return a.lvl - b.lvl || a.prio - b.prio; });   // coarse first = fills holes fastest
      var t0 = performance.now(), n = 0;
      while (queue.length && n < maxN) {
        var nd = queue.shift();
        if (!nd.mesh) { var tb = performance.now(); buildNode(nd); n++; var db = performance.now() - tb; if (db > stats_.maxBuildMs) stats_.maxBuildMs = db; stats_.builds++; }
        if (performance.now() - t0 > maxMs) break;
      }
    }
    function evict() {
      if (builtCount <= CACHE_MAX) return;
      builtList.sort(function (a, b) { return a.usedFrame - b.usedFrame; });   // oldest-used first
      var keep = [];
      for (var q = 0; q < builtList.length; q++) {
        var nd = builtList[q];
        if (builtCount > CACHE_MAX && nd.mesh && nd.usedFrame < frame && nd !== root) freeNode(nd);
        else if (nd.mesh) keep.push(nd);
      }
      builtList = keep;
    }
    function refresh() {
      stats_.selectionRuns++;
      marginAcc = Infinity;
      for (var q = 0; q < shown.length; q++) { if (shown[q].mesh) shown[q].mesh.visible = false; shown[q].shown = false; }
      var out = [];
      select(root, out);
      var lc = {}, tris = 0;
      for (var r = 0; r < out.length; r++) { var nd = out[r]; nd.mesh.visible = true; nd.usedFrame = frame; nd.shown = true; lc[nd.lvl] = (lc[nd.lvl] || 0) + 1; tris += TRIS; }
      shown = out;
      stats_.chunks = out.length; stats_.tris = tris; stats_.lodCounts = lc;
      selMargin = marginAcc; stats_.selMargin = selMargin;
      applyStitch();
    }

    // P1-9 DYNAMIC STITCH (2026-11-20, replaces the unconditional build-time stitch): after each
    // selection, every displayed patch stitches an edge ONLY while the displayed neighbour across
    // that edge is exactly one level coarser — odd edge vertices take the average of their two even
    // neighbours (ground truth at the coarse vertices), so the fine edge lies exactly on the coarse
    // neighbour's rendered edge (crack = 0). When the neighbour is the same level or finer (or the
    // map edge: no neighbour), the edge is restored to raw ground truth, so same-level neighbours
    // agree exactly. Per-edge bitmask on the node; geometry is touched only when a bit flips (a few
    // vertices per flip — no per-frame upload). Skirt tops follow the edge vertex (nd.skirt depth).
    // Corners (k = 0, G) are even on both edges, so the rule is orientation-independent (G = 32 is
    // even). Stitch normals follow the stitched heights (even-neighbour average while stitched,
    // fixed-epsilon ground normal when restored) so the seam shades as one surface — stale
    // build-time normals left a faint straight LOD line in the Sand Sea close read. Transient
    // note: while an enforceLodCap forced split is still building, the displayed neighbour can be 2
    // levels coarser and the stitch targets the 1-level chord — a residual crack for those few frames
    // until the child builds; the settled state (what the harness measures) is exact.
    function applyStitch() {
      for (var i = 0; i < shown.length; i++) {
        var nd = shown[i];
        if (!nd.mesh) continue;
        var eps = 1, want = 0;
        // nb[] is indexed by the edgeTop convention: 0 N(z-), 1 E(x+), 2 S(z+), 3 W(x-).
        var nb = [displayedAt(nd.cx, nd.z0 - eps), displayedAt(nd.x0 + nd.size + eps, nd.cz),
                  displayedAt(nd.cx, nd.z0 + nd.size + eps), displayedAt(nd.x0 - eps, nd.cz)];
        for (var e = 0; e < 4; e++) {
          var n2 = nb[e];
          if (n2 && n2 !== nd && n2.lvl === nd.lvl - 1) want |= (1 << e);
        }
        var mask = nd.stitchMask || 0;
        if (want === mask) continue;
        var geo = nd.mesh.geometry, P = geo.attributes.position.array, NR = geo.attributes.normal.array, sk = nd.skirt || 0;
        for (var e2 = 0; e2 < 4; e2++) {
          var bit = 1 << e2, on = !!(want & bit), was = !!(mask & bit);
          if (on === was) continue;
          for (var k = 1; k < G; k += 2) {
            var v = edgeTop(e2, k), s = GRID_V + e2 * GV + k, ny;
            if (on) {
              var va = edgeTop(e2, k - 1), vb = edgeTop(e2, k + 1);
              ny = (P[va * 3 + 1] + P[vb * 3 + 1]) / 2;
              var anx = (NR[va * 3] + NR[vb * 3]) / 2, any = (NR[va * 3 + 1] + NR[vb * 3 + 1]) / 2, anz = (NR[va * 3 + 2] + NR[vb * 3 + 2]) / 2;
              var ail = 1 / Math.sqrt(anx * anx + any * any + anz * anz);
              NR[v * 3] = anx * ail; NR[v * 3 + 1] = any * ail; NR[v * 3 + 2] = anz * ail;
            } else {
              ny = meshHeightAt(P[v * 3], P[v * 3 + 2]);
              var NE = 2 * CELL, ne2 = 2 * NE;
              var gnx = meshHeightAt(P[v * 3] - NE, P[v * 3 + 2]) - meshHeightAt(P[v * 3] + NE, P[v * 3 + 2]), gnz = meshHeightAt(P[v * 3], P[v * 3 + 2] - NE) - meshHeightAt(P[v * 3], P[v * 3 + 2] + NE), gil = 1 / Math.sqrt(gnx * gnx + ne2 * ne2 + gnz * gnz);
              NR[v * 3] = gnx * gil; NR[v * 3 + 1] = ne2 * gil; NR[v * 3 + 2] = gnz * gil;
            }
            P[v * 3 + 1] = ny;
            P[s * 3 + 1] = ny - sk;
            NR[s * 3] = NR[v * 3]; NR[s * 3 + 1] = NR[v * 3 + 1]; NR[s * 3 + 2] = NR[v * 3 + 2];
          }
        }
        nd.stitchMask = want;
        geo.attributes.position.needsUpdate = true;
        geo.attributes.normal.needsUpdate = true;
      }
    }

    // P1-9 LOD CAP (2026-11-20): the stitch is exact only when neighbours differ by at most 1 level, so after
    // each selection, any displayed patch whose edge neighbour is >1 level coarser forces that neighbour to
    // split (frame-stamped, recomputed every frame — no sticky state). select() falls back to the parent while
    // children are still building, so a forced split can never open a hole. Bounded to 6 passes; a pass that
    // forces nothing new ends the loop. Neighbours are found by walking the tree along the displayed path.
    function displayedAt(x, z) {
      if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return null;
      var nd = root;
      while (nd.kids && !nd.shown) {
        var h = nd.size / 2, q = (x >= nd.x0 + h ? 1 : 0) + (z >= nd.z0 + h ? 2 : 0);
        nd = nd.kids[q];
      }
      return nd.shown ? nd : null;
    }
    function enforceLodCap() {
      for (var iter = 0; iter < 6; iter++) {
        var forcedAny = false;
        for (var i = 0; i < shown.length; i++) {
          var nd = shown[i], eps = 1;
          var nb = [displayedAt(nd.cx, nd.z0 - eps), displayedAt(nd.cx, nd.z0 + nd.size + eps),
                    displayedAt(nd.x0 - eps, nd.cz), displayedAt(nd.x0 + nd.size + eps, nd.cz)];
          for (var e = 0; e < 4; e++) {
            var n2 = nb[e];
            if (n2 && n2 !== nd && n2.lvl < nd.lvl - 1 && n2.forceFrame !== frame) { n2.forceFrame = frame; stats_.lodCapForced++; forcedAny = true; }
          }
        }
        if (!forcedAny) return true;
        refresh();   // re-select with the forced splits (unbuilt children fall back to the parent: no holes)
      }
      return false;   // bounded passes exhausted with forcing still active: not settled
    }

    function update(/* t, dt */) {
      if (!api.ready) return;
      if ((frame % 30) === 0 && typeof window !== 'undefined' && window.__quality) setQuality(window.__quality);   // governor tier → terrain LOD/cache/build budget
      if (material.userData.splat && material.userData.splat.uTime) material.userData.splat.uTime.value = performance.now() / 1000;   // lava pulse + flow
      var t0 = performance.now();
      frame++;
      var camChanged = sampleCam();
      // Stationary fast path (2026-12-05): selection is a pure function of the finite camera
      // sample, so once a full update ends with nothing queued and the cache inside its cap,
      // an unchanged (or bad, hence last-finite) sample cannot change the shown set, stitches
      // or LOD-cap state. Skip refresh/enforce/evict until the camera actually moves; the
      // next full update re-marks shown patches before evict() can see them.
      if (!camChanged && selectionSettled) {
        stats_.stationarySkips++;
        stats_.built = builtCount; stats_.pooled = pool.length; stats_.queued = queue.length;
        stats_.updateMs = performance.now() - t0; stats_.phaseMs = [stats_.updateMs, 0, 0];
        return;
      }
      // Margin fast path (2026-12-06): the settled selection's split decisions all sit at
      // least selMargin from their thresholds, and patch distance moves by at most the
      // camera displacement, so drift within the margin of selCam cannot flip a decision —
      // shown set, stitches and LOD-cap state are identical to a full update. selCam only
      // moves on full updates, so cumulative drift re-selects the moment it crosses.
      var mdx = cam.x - selCam.x, mdy = cam.y - selCam.y, mdz = cam.z - selCam.z;
      if (selectionSettled && isFinite(selMargin) && selMargin > 0 && mdx * mdx + mdy * mdy + mdz * mdz < selMargin * selMargin) {
        stats_.marginSkips++;
        stats_.built = builtCount; stats_.pooled = pool.length; stats_.queued = queue.length;
        stats_.updateMs = performance.now() - t0; stats_.phaseMs = [stats_.updateMs, 0, 0];
        return;
      }
      queue.length = 0;
      refresh();
      var t1 = performance.now();
      if (queue.length) { runBuilds(MAX_BUILDS, BUILD_MS); refresh(); }   // WHY re-select: newly built patches show this frame
      var lodCapSettled = enforceLodCap();   // P1-9: cap neighbour LOD difference at 1 (forced splits + re-select; see enforceLodCap)
      var t2 = performance.now();
      evict();
      var t3 = performance.now();
      selectionSettled = lodCapSettled && queue.length === 0 && builtCount <= CACHE_MAX;
      selCam.x = cam.x; selCam.y = cam.y; selCam.z = cam.z;
      stats_.built = builtCount; stats_.pooled = pool.length; stats_.queued = queue.length;
      stats_.updateMs = t3 - t0; stats_.phaseMs = [t1 - t0, t2 - t1, t3 - t2];   // [select, build+reselect, evict]
    }

    var api = {
      ready: false, mesh: group, material: material, meta: meta, seaLevel: SEA_U, half: HALF, source: hm.src,
      setHole: function (x, z, r) { if (!HOLES) return; HOLES.forEach(function (v, i) { if (i === 0) v.set(x, z, r || 0, r ? 1 : 0); else v.set(0, 0, 0, 0); }); },   // one opening (world units); r = 0 closes all
      setHoles: function (list) { if (!HOLES) return; HOLES.forEach(function (v, i) { var h = list && list[i]; if (h && h[2] > 0) v.set(h[0], h[1], h[2], 1); else v.set(0, 0, 0, 0); }); },   // up to 8 [x, z, r]
      setAnisotropy: setAnisotropy, setQuality: setQuality,
      heightAt: heightAt, setHeightExtra: function (f) { EXTRA.fn = typeof f === 'function' ? f : null; },
      meshHeightAt: meshHeightAt,   // ground the terrain mesh shows (no ride extras) — for builders that sit things ON the ground under a deck
      groundAt: function (x, z) { if (!isFinite(x) || !isFinite(z)) return SEA_U; var u = (x + HALF) * INV_CELL, v = (z + HALF) * INV_CELL; u = u < 0 ? 0 : (u > NM1 ? NM1 : u); v = v < 0 ? 0 : (v > NM1 ? NM1 : v); var i = Math.min(u | 0, NM1 - 1), j = Math.min(v | 0, NM1 - 1), fx = u - i, fy = v - j, k = j * N + i, t = HD[k] + (HD[k + 1] - HD[k]) * fx, b = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx; return HA + HB * (t + (b - t) * fy); },   // raw heightmap only
      addRideExtra: function (f) { if (typeof f === 'function') RIDE.push(f); return function () { var i = RIDE.indexOf(f); if (i >= 0) RIDE.splice(i, 1); }; },
      normalAt: function (x, z, out) { return normalAt(x, z, out); },
      update: update,
      stats: function () { var s = {}; for (var k in stats_) s[k] = stats_[k]; s.quality = curQuality; s.anisotropy = curAF; s.splitK = SPLIT_K; s.cacheMax = CACHE_MAX; s.lodCounts = JSON.parse(JSON.stringify(stats_.lodCounts)); return s; },
      dispose: function () {
        api.ready = false;
        if (group.parent) group.parent.remove(group);
        allGeos.forEach(function (g) { g.dispose(); });
        material.dispose(); detail.dispose(); if (colorTex) colorTex.dispose();
        if (window.WORLD_HEIGHT_AT === heightAt) window.WORLD_HEIGHT_AT = null;
        root = null; shown = []; builtList = []; pool = [];
      },
    };

    // first frame complete: build everything the initial view wants synchronously (load time, not play time)
    api.ready = true;
    sampleCam();   // cam already holds the default high view; a bad first sample keeps it
    for (var pass = 0; pass < MAX_LEVEL + 2; pass++) {
      frame++; queue.length = 0; refresh();
      if (!queue.length) break;
      runBuilds(1e9, 1e9);
    }
    refresh();
    window.WORLD_HEIGHT_AT = heightAt;
    console.log('[BENCH] world-terrain-v4 ready in', Math.round(performance.now() - _t0), 'ms —', N + '² from', hm.src, '· levels 0..' + MAX_LEVEL, '· leaf spacing', (ROOT / Math.pow(2, MAX_LEVEL) / G).toFixed(1) + 'u ·', stats_.chunks, 'patches /', stats_.tris, 'tris');
    return api;
  }
})();
