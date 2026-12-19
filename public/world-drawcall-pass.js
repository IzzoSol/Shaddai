/* world-drawcall-pass.js — Lane 3 draw calls (2026-12-07).
 *
 * Merges static props into a handful of draw calls per source, so the
 * harness scene stops paying one draw call per building piece.
 *
 *   window.WorldDrawcallPass.apply({ THREE, scene, camera, mergeGeometries,
 *     BVH, sources, options }) -> pass
 *
 * What it does, in order:
 *  (1) MERGE static props per source with BufferGeometryUtils.mergeGeometries.
 *      Sources: anonymous top-level meshes (the city buildings, added straight
 *      to the scene) + the direct static children of the world-transit,
 *      realm-roads and hub-monument groups. Moving things are never merged:
 *      matrixAutoUpdate meshes (spinners), transit train cars + beacon
 *      crystals (children of car/hub groups, not of the transit group),
 *      roads shuttle cars (children of car groups), live lounge screens,
 *      the transmission-glass material, multi-material meshes, skinned /
 *      morph meshes.
 *  (2) TEXTURE ATLAS per source: one material per bucket. Mapped meshes keep
 *      their map (painted into a diffuse atlas); unmapped meshes get a solid
 *      flat-colour cell. Emissive, roughness and metalness are preserved in
 *      two more atlases sharing the same UV layout (emissive atlas,
 *      PBR atlas with G=roughness, B=metalness), so a merged mesh renders
 *      exactly like the pieces did — verified by before/after pixel diff.
 *  (3) three-mesh-bvh raycast + distance culling past 120 m: every merged
 *      mesh gets a MeshBVH (three-mesh-bvh 0.10.0, MIT, Copyright (c) 2018
 *      Garrett Johnson — vendored at public/vendor/three-mesh-bvh.js) so
 *      picking stays fast on the huge merged geometry; update() hides a
 *      merged mesh when it is past 120 m AND subtends < ~0.9 degrees, and
 *      hides any merged mesh fully beyond scene.fog.far when the fog colour
 *      equals the background colour (fully fogged == invisible there).
 *
 * Deliberately NOT merged (kept as-is, counted in stats().kept):
 *  - AdditiveBlending meshes (277 anon + 14 hub): their materials' opacity
 *    is pulsed per-mesh by the builders (landmarks list, staggered phases);
 *    merging them into one material would freeze the pulse. Next pass:
 *    per-vertex pulse attributes. See RECEIPT.
 *  - Live lounge screens (MeshBasicMaterial + CanvasTexture + toneMapped
 *    false): their canvases are redrawn with live prices/news.
 *  - The single transmission-glass material (world-transit.js): it is what
 *    makes three r180 run the transmission pass, doubling counted calls.
 *    Removing transmission is a visual decision for Izzo, not this lane.
 *  - Facade meshes (extra roughness/emissive/normal map slots, each with
 *    its own repeat 2-6x): one UV set cannot serve three atlases with
 *    different tilings. Next pass: per-map UV channels or tiled rects.
 *  - Terrain, biome-scatter, beauty polish, city-v3: already instanced /
 *    chunked / minimal; out of scope for this pass.
 *
 * Pure parts (packAtlas, classifyMesh, planMerge) are exported for node
 * tests; the THREE/canvas work runs in the browser only.
 *
 * Slice 2 (2026-12-08, muse/drawcall-instancing): InstancedMesh phase on top
 * of the merge, plus a merge fix found on the real world page (the harness
 * never hit it: mergeGeometries failed on world-transit because bucket
 * geometries carried mismatched attribute sets — attributes are now
 * normalised to position/normal/uv[/color] before merging).
 *   (4) INSTANCE repeated static props grouped per biome: after the merge,
 *       the whole scene is scanned for static meshes (matrixAutoUpdate
 *       false, same contract as the merge; dynamic-name subtrees excluded).
 *       Two group kinds, both one draw call per group:
 *       - shared-material: flat opaque standard/basic materials differing
 *         only in diffuse colour collapse onto ONE shared material per
 *         biome+bucket+geometry, colour carried by instanceColor;
 *       - exact-share: same material object + same geometry signature
 *         (additive pulsed glow, live screens, extra-map facades — the
 *         merge's exclusions) instance with the material object itself,
 *         so per-material pulse/live-canvas behaviour is preserved.
 *       Instanced groups join the same 120 m / fog culling update();
 *       merged meshes keep their BVH raycast, instanced groups keep
 *       three's native InstancedMesh raycast.
 *   Options: biomes [{id,center:[x,z],radius}] for per-biome grouping
 *   (nearest by distance/radius; no biomes -> one 'world' group),
 *   instancing:false to skip phase (4), minInstanceGroup (default 4).
 */
(function () {
  'use strict';

  var CULL_DISTANCE_M = 120;          // task spec: distance culling past 120 m
  var CULL_ANGULAR = 0.015;           // ...only when the chunk subtends < ~0.9 deg
  var ATLAS_MAX = 4096;
  var ATLAS_PAD = 4;                  // gutter px between atlas cells

  // ---------------------------------------------------------------- pure ---

  // Shelf packing: cells [{w,h}] -> { size, rects: [{x,y,w,h}] } or null when
  // the content does not fit in ATLAS_MAX. Pure — no DOM, no THREE.
  function packAtlas(cells, maxSize) {
    var size = 256;
    while (size <= (maxSize || ATLAS_MAX)) {
      var rects = tryPack(cells, size);
      if (rects) return { size: size, rects: rects };
      size *= 2;
    }
    return null;
  }
  function tryPack(cells, size) {
    var rects = new Array(cells.length), x = 0, y = 0, rowH = 0;
    for (var i = 0; i < cells.length; i++) {
      var w = cells[i].w + ATLAS_PAD * 2, h = cells[i].h + ATLAS_PAD * 2;
      if (w > size || h > size) return null;
      if (x + w > size) { x = 0; y += rowH; rowH = 0; }
      if (y + h > size) return null;
      rects[i] = { x: x + ATLAS_PAD, y: y + ATLAS_PAD, w: cells[i].w, h: cells[i].h };
      x += w; if (h > rowH) rowH = h;
    }
    return rects;
  }

  // Material signature for one atlas cell. Meshes sharing a signature share a
  // cell (and therefore a UV rect) across the diffuse / emissive / PBR atlases.
  function cellKey(mat, mapUuid) {
    var e = mat.emissive ? mat.emissive.getHexString() + '@' + (+mat.emissiveIntensity).toFixed(3) : 'noem';
    return (mapUuid || 'flat') + '|' + (mat.color ? mat.color.getHexString() : 'nocol')
      + '|' + e + '|' + (+(mat.roughness == null ? 1 : mat.roughness)).toFixed(3)
      + ':' + (+(mat.metalness == null ? 0 : mat.metalness)).toFixed(3);
  }

  // Classify one mesh for the merge. Returns { include, bucket, reason }.
  // `shared` = how many meshes use this exact material object (for stats).
  function classifyMesh(o, opts) {
    var m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!o.isMesh) return { include: false, reason: 'not-mesh' };
    if (o.isSkinnedMesh) return { include: false, reason: 'skinned' };
    if (Array.isArray(o.material)) return { include: false, reason: 'multi-material' };
    if (!m) return { include: false, reason: 'no-material' };
    if (o.matrixAutoUpdate) return { include: false, reason: 'auto-matrix (animated)' };
    if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position)
      return { include: false, reason: 'no-position' };
    if (o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length)
      return { include: false, reason: 'morph' };
    if (m.transmission && m.transmission > 0)
      return { include: false, reason: 'transmission-glass' };
    if (m.blending === 2) return { include: false, reason: 'additive (pulsed glow)' };
    if ((opts.excludeNames || []).indexOf(o.name) >= 0)
      return { include: false, reason: 'excluded-by-name' };
    if (m.map) {
      var map = m.map;
      if (map.image && map.image.tagName === 'CANVAS' && m.toneMapped === false)
        return { include: false, reason: 'live-screen' };
      // Async image maps (TextureLoader banners/reliefs) may not be decoded
      // yet at apply time; a flat cell would freeze them at the wrong look.
      if (!map.image || (map.image.tagName === 'IMG' && (!map.image.complete || !map.image.naturalWidth)))
        return { include: false, reason: 'map-not-loaded' };
      if (+map.repeat.x !== 1 || +map.repeat.y !== 1 || +map.offset.x !== 0 || +map.offset.y !== 0)
        return { include: false, reason: 'map-repeat-offset' };
    }
    // Extra map slots (facade roughness/emissive/normal maps, each with its
    // own repeat) cannot share one UV set with the diffuse atlas — keep.
    if (m.roughnessMap || m.metalnessMap || m.emissiveMap || m.normalMap || m.aoMap || m.bumpMap || m.displacementMap || m.alphaMap)
      return { include: false, reason: 'extra-maps' };
    if (m.emissive && m.emissiveIntensity > 1)
      return { include: false, reason: 'emissive-intensity>1' };
    var cls = (m.type === 'MeshBasicMaterial') ? 'basic' : 'standard';
    var bucket = cls + '|' + (m.transparent ? 'transp' : 'opaque')
      + '|' + (m.blending || 1) + '|' + (m.side || 0) + '|' + (m.depthWrite ? 1 : 0)
      + '|' + (m.toneMapped === false ? 0 : 1);
    return { include: true, bucket: bucket, cls: cls, transparent: !!m.transparent };
  }

  // Plan the merge for a list of candidate meshes (pure; stub-friendly).
  // Returns { buckets: Map bucket -> { cls, transparent, meshes[] },
  //           excluded: [{ mesh, reason }], cells: Map cellKey -> cell }.
  function planMerge(candidates, opts) {
    opts = opts || {};
    var buckets = new Map(), excluded = [], cells = new Map();
    candidates.forEach(function (o) {
      var c = classifyMesh(o, opts);
      if (!c.include) { excluded.push({ mesh: o, reason: c.reason }); return; }
      var m = o.material;
      var key = cellKey(m, m.map ? m.map.uuid : null);
      if (!cells.has(key)) {
        var img = m.map && m.map.image ? m.map.image : null;
        cells.set(key, {
          key: key, mapUuid: m.map ? m.map.uuid : null, image: img,
          imgW: img ? (img.width || 0) : 0, imgH: img ? (img.height || 0) : 0,
          color: m.color ? '#' + m.color.getHexString() : '#ffffff',
          emissive: m.emissive ? '#' + m.emissive.getHexString() : '#000000',
          emissiveIntensity: m.emissive ? +m.emissiveIntensity : 0,
          roughness: (m.roughness == null ? 1 : +m.roughness),
          metalness: (m.metalness == null ? 0 : +m.metalness),
          map: m.map || null,
        });
      }
      var b = buckets.get(c.bucket);
      if (!b) { b = { bucket: c.bucket, cls: c.cls, transparent: c.transparent, meshes: [] }; buckets.set(c.bucket, b); }
      b.meshes.push(o);
    });
    return { buckets: buckets, excluded: excluded, cells: cells };
  }

  // ------------------------------------------------- instancing (pure) ---
  var DYNAMIC_SUBTREE = /(train|shuttle|dragon|mob|npc|player|avatar|vehicle|boat|ship|wildlife|spinner|car-)/i;

  // Nearest biome by distance/radius (sectors overlap; normalised distance
  // picks the biome whose disc the point is deepest inside). No biomes
  // supplied -> single 'world' group.
  function biomeFor(x, z, biomes) {
    if (!biomes || !biomes.length) return 'world';
    var best = null, bestScore = Infinity;
    biomes.forEach(function (b) {
      var c = b.center || [0, 0];
      var d = Math.hypot(x - c[0], z - c[1]) / Math.max(1, b.radius || 1);
      if (d < bestScore) { bestScore = d; best = b.id; }
    });
    return best || 'world';
  }

  function hashArray(arr) {
    var h = 2166136261;
    for (var i = 0; i < arr.length; i++) {
      var v = Math.round(arr[i] * 4096);
      h ^= (v & 0xffff); h = Math.imul(h, 16777619);
      h ^= ((v >> 16) & 0xffff); h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  // Structural geometry signature: two geometries with the same key render
  // identically under the same material + instance matrix, so one can stand
  // in for the other in an InstancedMesh. Parametric geometries key on type
  // + parameters; free-form geometries key on attribute shape + a hash of
  // positions (and colours when present).
  function geometryKey(geo) {
    if (!geo || !geo.attributes || !geo.attributes.position) return 'none';
    var pos = geo.attributes.position;
    var attrs = Object.keys(geo.attributes).sort().join(',');
    var idx = geo.index ? geo.index.count : 0;
    if (geo.parameters && geo.type && geo.type !== 'BufferGeometry') {
      var p = geo.parameters, keys = Object.keys(p).sort(), parts = [];
      keys.forEach(function (k) {
        var v = p[k];
        if (typeof v === 'number') parts.push(k + '=' + (+v).toFixed(4));
        else if (typeof v === 'boolean' || typeof v === 'string') parts.push(k + '=' + v);
      });
      var pk = geo.type + '(' + parts.join(',') + ')|' + pos.count + '|' + idx + '|' + attrs;
      if (geo.attributes.color) pk += '|c' + hashArray(geo.attributes.color.array || []);
      return pk;
    }
    var k2 = 'buf|' + pos.count + '|' + idx + '|' + attrs + '|p' + hashArray(pos.array || []);
    if (geo.attributes.color) k2 += '|c' + hashArray(geo.attributes.color.array || []);
    if (geo.attributes.uv) k2 += '|u' + hashArray(geo.attributes.uv.array || []);
    return k2;
  }

  // Scale-normalised instancing: builders bake prop dimensions into
  // geometry parameters (BoxGeometry(w,h,d) per prop) instead of the mesh
  // matrix, so exact geometry keys almost never repeat. For parametric
  // types whose shape is a per-axis scale of a unit shape, group on
  // type+segments and carry the dimensions in the instance matrix
  // (world * diag(size/representativeSize)). Returns [sx,sy,sz] or null.
  var SCALE_DIMS = {
    BoxGeometry: ['width', 'height', 'depth'],
    PlaneGeometry: ['width', 'height', null],
    CircleGeometry: ['radius', 'radius', null],
    SphereGeometry: ['radius', 'radius', 'radius'],
    CylinderGeometry: ['radiusTop', 'height', 'radiusTop'],
    ConeGeometry: ['radius', 'height', 'radius'],
    RingGeometry: ['outerRadius', 'outerRadius', null],
  };
  function geometryScale(geo) {
    if (!geo || !geo.parameters || !SCALE_DIMS[geo.type]) return null;
    var dims = SCALE_DIMS[geo.type], p = geo.parameters, out = [];
    for (var i = 0; i < 3; i++) {
      if (!dims[i]) { out.push(1); continue; }
      var v = +p[dims[i]];
      if (!isFinite(v) || v === 0) return null;
      out.push(v);
    }
    // Tapered cylinder / ring hole ratio are shape, not scale: keep them
    // in the key (below) and refuse degenerate ratios here.
    if (geo.type === 'CylinderGeometry' && +p.radiusBottom === 0 && +p.radiusTop === 0) return null;
    return out;
  }
  function normalizedGeometryKey(geo) {
    var scale = geometryScale(geo);
    if (!scale) return null;
    var dims = SCALE_DIMS[geo.type], p = geo.parameters;
    var skip = {};
    dims.forEach(function (d) { if (d) skip[d] = true; });
    var parts = [];
    Object.keys(p).sort().forEach(function (k) {
      if (skip[k]) return;
      var v = p[k];
      if (typeof v === 'number') parts.push(k + '=' + (+v).toFixed(4));
      else if (typeof v === 'boolean' || typeof v === 'string') parts.push(k + '=' + v);
    });
    // Shape ratios that per-axis scale cannot express.
    if (geo.type === 'CylinderGeometry')
      parts.push('taper=' + ((+p.radiusBottom || 0) / (+p.radiusTop || 1)).toFixed(4));
    if (geo.type === 'RingGeometry')
      parts.push('hole=' + ((+p.innerRadius || 0) / (+p.outerRadius || 1)).toFixed(4));
    var attrs = Object.keys(geo.attributes).sort().join(',');
    var k = 'norm:' + geo.type + '(' + parts.join(',') + ')|' + geo.attributes.position.count + '|' + attrs;
    if (geo.attributes.color) k += '|c' + hashArray(geo.attributes.color.array || []);
    return k;
  }

  // Classify one mesh for instancing. Unlike classifyMesh, additive /
  // live-screen / extra-map meshes ARE eligible: exact-share groups keep
  // the material object, so pulse and live canvases survive.
  function classifyInstanced(o, opts) {
    opts = opts || {};
    var m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!o.isMesh) return { include: false, reason: 'not-mesh' };
    if (o.isInstancedMesh) return { include: false, reason: 'already-instanced' };
    if (o.isSkinnedMesh) return { include: false, reason: 'skinned' };
    if (Array.isArray(o.material)) return { include: false, reason: 'multi-material' };
    if (!m) return { include: false, reason: 'no-material' };
    if (o.matrixAutoUpdate) return { include: false, reason: 'auto-matrix (animated)' };
    if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position)
      return { include: false, reason: 'no-position' };
    if (o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length)
      return { include: false, reason: 'morph' };
    if (m.transmission && m.transmission > 0)
      return { include: false, reason: 'transmission-glass' };
    if (['MeshStandardMaterial', 'MeshBasicMaterial', 'MeshPhysicalMaterial'].indexOf(m.type) < 0)
      return { include: false, reason: 'material-type ' + m.type };
    if ((opts.excludeNames || []).indexOf(o.name) >= 0)
      return { include: false, reason: 'excluded-by-name' };
    if (o.name && o.name.indexOf('drawcall-merged:') === 0)
      return { include: false, reason: 'merged-output' };
    // Shared-material eligibility: flat, opaque, normal blending, no maps,
    // no emissive — everything but diffuse colour must already match, the
    // colour rides instanceColor. Anything else is exact-share only.
    var hasMaps = !!(m.map || m.roughnessMap || m.metalnessMap || m.emissiveMap || m.normalMap || m.aoMap || m.bumpMap || m.displacementMap || m.alphaMap);
    var emissive = !!(m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex && m.emissive.getHex() !== 0);
    var shared = !hasMaps && !emissive && !m.transparent && (m.blending == null || m.blending === 1)
      && m.type !== 'MeshPhysicalMaterial';
    return { include: true, shared: shared };
  }

  // Plan instancing for candidates [{ mesh, x, z }] (pure; stub-friendly).
  // Returns { groups: [{ key, biome, kind, meshes }], kept: [{mesh,reason}] }.
  // Groups smaller than minGroup are kept as-is (instancing 2 meshes saves
  // one call but costs an instance buffer + loses per-mesh frustum culling).
  function planInstancing(candidates, opts) {
    opts = opts || {};
    var minGroup = opts.minGroup || 4;
    var byKey = new Map(), kept = [];
    candidates.forEach(function (c) {
      var o = c.mesh;
      var cls = classifyInstanced(o, opts);
      if (!cls.include) { kept.push({ mesh: o, reason: cls.reason }); return; }
      var m = o.material;
      var biome = biomeFor(c.x || 0, c.z || 0, opts.biomes);
      var ngk = normalizedGeometryKey(o.geometry);
      var gk = ngk || geometryKey(o.geometry);
      var shadow = (o.castShadow ? 1 : 0) + ':' + (o.receiveShadow ? 1 : 0) + ':' + (o.renderOrder || 0);
      var key, kind, atlasSet = null, bucket = null;
      // Atlas kind (preferred): merge-eligible opaque meshes with a
      // scale-normalisable geometry share ONE atlas material per
      // biome+bucket; colour/emissive/roughness/metalness/map ride the
      // atlas cell, selected per instance by an aAtlasRect attribute.
      // Materials here are near-unique per prop, so exact/shared grouping
      // alone barely collapses anything (measured 2026-12-08).
      var mergeCls = ngk ? classifyMesh(o, opts) : null;
      if (mergeCls && mergeCls.include && !m.wireframe) {
        kind = 'atlas';
        bucket = mergeCls.bucket;
        // flatShading / vertexColors / opacity are material-level state the
        // atlas cannot carry per instance: they split the atlas set instead
        // (vertex colours themselves are in the geometry key hash).
        atlasSet = biome + '|atlas|' + bucket
          + '|' + (m.flatShading ? 1 : 0) + '|' + (m.vertexColors ? 1 : 0)
          + '|' + (mergeCls.transparent ? (+(m.opacity == null ? 1 : m.opacity)).toFixed(3) : 'opaque');
        key = atlasSet + '|' + shadow + '|' + ngk;
      } else if (cls.shared) {
        kind = 'shared';
        key = biome + '|shared|' + m.type + '|' + (m.side || 0) + '|' + (m.depthWrite ? 1 : 0)
          + '|' + (m.toneMapped === false ? 0 : 1) + '|' + (m.flatShading ? 1 : 0)
          + '|' + (m.vertexColors ? 1 : 0) + '|' + (m.wireframe ? 1 : 0)
          + '|' + (+(m.roughness == null ? 1 : m.roughness)).toFixed(3)
          + ':' + (+(m.metalness == null ? 0 : m.metalness)).toFixed(3)
          + '|' + shadow + '|' + gk;
      } else {
        kind = 'exact';
        key = biome + '|exact|' + m.uuid + '|' + shadow + '|' + gk;
      }
      var g = byKey.get(key);
      if (!g) { g = { key: key, biome: biome, kind: kind, atlasSet: atlasSet, bucket: bucket, meshes: [] }; byKey.set(key, g); }
      g.meshes.push(o);
    });
    var groups = [];
    byKey.forEach(function (g) {
      if (g.meshes.length >= minGroup) groups.push(g);
      else g.meshes.forEach(function (o) { kept.push({ mesh: o, reason: 'group-too-small (' + g.meshes.length + ')' }); });
    });
    groups.sort(function (a, b) { return b.meshes.length - a.meshes.length; });
    return { groups: groups, kept: kept };
  }

  // ------------------------------------------------------------ browser -----
  // Paint the three atlases for one source from the planned cells + packing.
  // Diffuse: source image, or a flat 4x4 cell of the material colour.
  // Emissive: flat cell of emissive colour x intensity (black when none).
  // PBR: flat cell, G = roughness, B = metalness.
  function paintAtlases(THREE, plan, packing, size) {
    function mkCanvas(srgb) {
      var cv = document.createElement('canvas'); cv.width = cv.height = size;
      var tex = new THREE.CanvasTexture(cv);
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return { cv: cv, ctx: cv.getContext('2d'), tex: tex };
    }
    var dif = mkCanvas(true), emi = mkCanvas(true), pbr = mkCanvas(false);
    var rects = packing.rects;
    var keys = Array.from(plan.cells.keys());
    keys.forEach(function (key, i) {
      var cell = plan.cells.get(key), r = rects[i];
      // diffuse
      if (cell.image) {
        dif.ctx.drawImage(cell.image, r.x, r.y, r.w, r.h);
        // 2px edge dilation into the gutter (mip-bleed guard)
        var g = ATLAS_PAD;
        dif.ctx.drawImage(cell.image, 0, 0, cell.imgW, 1, r.x, r.y - g, r.w, g);
        dif.ctx.drawImage(cell.image, 0, cell.imgH - 1, cell.imgW, 1, r.x, r.y + r.h, r.w, g);
        dif.ctx.drawImage(cell.image, 0, 0, 1, cell.imgH, r.x - g, r.y, g, r.h);
        dif.ctx.drawImage(cell.image, cell.imgW - 1, 0, 1, cell.imgH, r.x + r.w, r.y, g, r.h);
      } else {
        dif.ctx.fillStyle = cell.color; dif.ctx.fillRect(r.x - ATLAS_PAD, r.y - ATLAS_PAD, r.w + ATLAS_PAD * 2, r.h + ATLAS_PAD * 2);
      }
      // Emissive (flat). The multiply MUST happen in linear space: the hex
      // is sRGB-encoded, intensity is linear. (Painting hex*intensity in
      // sRGB space darkens everything — the hub cluster went dim.)
      var ec = '#' + new THREE.Color(cell.emissive).multiplyScalar(cell.emissiveIntensity).getHexString();
      emi.ctx.fillStyle = ec; emi.ctx.fillRect(r.x - ATLAS_PAD, r.y - ATLAS_PAD, r.w + ATLAS_PAD * 2, r.h + ATLAS_PAD * 2);
      // PBR (flat): G = roughness, B = metalness
      var pr = Math.round(cell.roughness * 255), pm = Math.round(cell.metalness * 255);
      pbr.ctx.fillStyle = 'rgb(0,' + pr + ',' + pm + ')';
      pbr.ctx.fillRect(r.x - ATLAS_PAD, r.y - ATLAS_PAD, r.w + ATLAS_PAD * 2, r.h + ATLAS_PAD * 2);
    });
    dif.tex.needsUpdate = emi.tex.needsUpdate = pbr.tex.needsUpdate = true;
    return { size: size, dif: dif.tex, emi: emi.tex, pbr: pbr.tex, rects: rects, keys: keys };
  }

  function collectCandidates(scene, sources) {
    var out = [];
    sources.forEach(function (s) {
      if (s.kind === 'anon') {
        scene.children.forEach(function (o) { if (o.isMesh) out.push({ mesh: o, source: s.name }); });
      } else if (s.kind === 'group') {
        var g = scene.getObjectByName(s.name);
        if (!g) return;
        g.children.forEach(function (o) { if (o.isMesh) out.push({ mesh: o, source: s.name }); });
      }
    });
    return out;
  }

  function apply(opts) {
    var THREE = opts.THREE, scene = opts.scene, camera = opts.camera;
    var mergeGeometries = opts.mergeGeometries;
    if (!THREE || !scene || !mergeGeometries) throw new Error('WorldDrawcallPass.apply needs THREE, scene, mergeGeometries');
    var sources = opts.sources || [
      { kind: 'anon', name: 'anon' },
      { kind: 'group', name: 'world-transit' },
      { kind: 'group', name: 'realm-roads' },
      { kind: 'group', name: 'hub-monument' },
    ];
    var excludeNames = (opts.excludeNames || []).concat(['realm-road-strips', 'realm-road-deck']);
    var t0 = Date.now();

    // Per-source planning (atlas + buckets are per source: one material set
    // per source, culling per source, stats per source).
    var cand = collectCandidates(scene, sources);
    var bySource = new Map();
    cand.forEach(function (c) {
      if (!bySource.has(c.source)) bySource.set(c.source, []);
      bySource.get(c.source).push(c.mesh);
    });

    var merged = [], originals = [], perSource = {}, excludedAll = [];
    var atlasTotal = { canvases: 0, px: 0 };
    bySource.forEach(function (meshes, source) {
      var plan = planMerge(meshes, { excludeNames: excludeNames });
      plan.excluded.forEach(function (e) { excludedAll.push({ source: source, reason: e.reason }); });
      // Atlas cells: mapped images at native size (downscaled on overflow),
      // flat cells 4x4.
      var cells = Array.from(plan.cells.values());
      var packed = null, scale = 1;
      for (var attempt = 0; attempt < 4 && !packed; attempt++) {
        var sized = cells.map(function (c) {
          return c.image ? { w: Math.max(4, Math.round(c.imgW * scale)), h: Math.max(4, Math.round(c.imgH * scale)) } : { w: 4, h: 4 };
        });
        packed = packAtlas(sized, ATLAS_MAX);
        if (!packed) scale /= 2;
      }
      if (!packed) throw new Error('atlas does not fit for source ' + source + ' even at 1/8 scale');
      var atlases = paintAtlases(THREE, plan, packed, packed.size);
      atlasTotal.canvases += 3; atlasTotal.px += packed.size * packed.size * 3;
      var rectByKey = new Map();
      atlases.keys.forEach(function (k, i) { rectByKey.set(k, packed.rects[i]); });
      var srcStats = { collected: meshes.length, mergedMeshes: 0, kept: plan.excluded.length, atlasSize: packed.size, atlasScale: scale, cells: cells.length, buckets: 0 };
      plan.buckets.forEach(function (b) {
        var geos = [], needsColor = false, castShadow = false, receiveShadow = false;
        b.meshes.forEach(function (mesh) {
          var m = mesh.material;
          var key = cellKey(m, m.map ? m.map.uuid : null);
          var rect = rectByKey.get(key);
          if (!rect) return;
          var base = mesh.geometry;
          var list = [];
          if (mesh.isInstancedMesh) {
            var im4 = new THREE.Matrix4(), cnt = mesh.count;
            for (var i = 0; i < cnt; i++) {
              mesh.getMatrixAt(i, im4);
              var g = base.index ? base.toNonIndexed() : base.clone();
              g.applyMatrix4(im4);
              if (mesh.instanceColor) {
                var ic = new THREE.Color(); mesh.getColorAt(i, ic);
                var n = g.attributes.position.count, col = new Float32Array(n * 3);
                for (var v = 0; v < n; v++) { col[v * 3] = ic.r; col[v * 3 + 1] = ic.g; col[v * 3 + 2] = ic.b; }
                g.setAttribute('color', new THREE.BufferAttribute(col, 3));
                needsColor = true;
              }
              list.push(g);
            }
          } else {
            var g0 = base.index ? base.toNonIndexed() : base.clone();
            list.push(g0);
          }
          list.forEach(function (g) {
            // to world space
            mesh.updateWorldMatrix(true, false);
            g.applyMatrix4(mesh.matrixWorld);
            if (!g.attributes.normal) g.computeVertexNormals();
            // UVs -> atlas rect. Canvas Y is top-down but texture V is
            // bottom-up (flipY): V must be mirrored or the sample lands in
            // the empty black part of the atlas (the hub statue went black).
            var uv = g.attributes.uv, n2 = g.attributes.position.count;
            var u0 = rect.x / packed.size, v0 = 1 - (rect.y + rect.h) / packed.size;
            var uw = rect.w / packed.size, vh = rect.h / packed.size;
            if (!uv) {
              var uarr = new Float32Array(n2 * 2);
              for (var q = 0; q < n2; q++) { uarr[q * 2] = u0 + uw / 2; uarr[q * 2 + 1] = v0 + vh / 2; }
              g.setAttribute('uv', new THREE.BufferAttribute(uarr, 2));
            } else {
              var arr = uv.array;
              for (var q2 = 0; q2 < n2; q2++) {
                arr[q2 * 2] = u0 + arr[q2 * 2] * uw;
                arr[q2 * 2 + 1] = v0 + arr[q2 * 2 + 1] * vh;
              }
              uv.needsUpdate = true;
            }
            // vertex alpha for transparent buckets (opacity baked per mesh)
            if (b.transparent) {
              var a = (m.opacity == null ? 1 : +m.opacity);
              var carr = g.attributes.color ? g.attributes.color.array : null;
              var nc = new Float32Array(n2 * 4);
              for (var q3 = 0; q3 < n2; q3++) {
                if (carr) { nc[q3 * 4] = carr[q3 * 3]; nc[q3 * 4 + 1] = carr[q3 * 3 + 1]; nc[q3 * 4 + 2] = carr[q3 * 3 + 2]; }
                else { nc[q3 * 4] = 1; nc[q3 * 4 + 1] = 1; nc[q3 * 4 + 2] = 1; }
                nc[q3 * 4 + 3] = a;
              }
              g.setAttribute('color', new THREE.BufferAttribute(nc, 4));
              needsColor = true;
            }
            geos.push(g);
          });
          castShadow = castShadow || mesh.castShadow;
          receiveShadow = receiveShadow || mesh.receiveShadow;
        });
        if (!geos.length) return;
        // mergeGeometries needs identical attributes across inputs.
        if (needsColor) geos.forEach(function (g) {
          if (!g.attributes.color) {
            var n3 = g.attributes.position.count;
            var wcol = new Float32Array(n3 * (b.transparent ? 4 : 3));
            for (var q4 = 0; q4 < n3; q4++) {
              wcol[q4 * (b.transparent ? 4 : 3)] = 1;
              wcol[q4 * (b.transparent ? 4 : 3) + 1] = 1;
              wcol[q4 * (b.transparent ? 4 : 3) + 2] = 1;
              if (b.transparent) wcol[q4 * 4 + 3] = 1;
            }
            g.setAttribute('color', new THREE.BufferAttribute(wcol, b.transparent ? 4 : 3));
          }
        });
        // mergeGeometries needs IDENTICAL attribute sets. Real-world bucket
        // geometries carry extras (uv1/tangent/...) the harness never had —
        // strip to the set the atlas material samples. (2026-12-08 fix:
        // 'mergeGeometries failed for world-transit' on the shipped page.)
        if (!needsColor && geos.some(function (g) { return !!g.attributes.color; })) {
          needsColor = true;
          geos.forEach(function (g) {
            if (!g.attributes.color) {
              var n4 = g.attributes.position.count, wc = new Float32Array(n4 * 3).fill(1);
              g.setAttribute('color', new THREE.BufferAttribute(wc, 3));
            }
          });
        }
        geos.forEach(function (g) {
          Object.keys(g.attributes).forEach(function (name) {
            if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color')
              g.deleteAttribute(name);
          });
          if (g.morphAttributes) g.morphAttributes = {};
          var want = b.transparent ? 4 : 3;
          if (g.attributes.color && g.attributes.color.itemSize !== want) {
            var src = g.attributes.color, n5 = g.attributes.position.count, nc2 = new Float32Array(n5 * want);
            for (var q5 = 0; q5 < n5; q5++) {
              nc2[q5 * want] = src.getX(q5); nc2[q5 * want + 1] = src.getY(q5); nc2[q5 * want + 2] = src.getZ(q5);
              if (want === 4) nc2[q5 * 4 + 3] = src.itemSize === 4 ? src.getW(q5) : 1;
            }
            g.setAttribute('color', new THREE.BufferAttribute(nc2, want));
          }
        });
        var mergedGeo = mergeGeometries(geos, false);
        if (!mergedGeo) throw new Error('mergeGeometries failed for ' + source + ' / ' + b.bucket);
        geos.forEach(function (g) { g.dispose(); });
        mergedGeo.computeBoundingSphere();
        var parts = b.bucket.split('|');
        var mat;
        if (b.cls === 'basic') {
          mat = new THREE.MeshBasicMaterial({ map: atlases.dif, vertexColors: needsColor, transparent: b.transparent, blending: +parts[2], side: +parts[3], depthWrite: parts[4] === '1', toneMapped: parts[5] === '1' });
        } else {
          mat = new THREE.MeshStandardMaterial({ map: atlases.dif, emissiveMap: atlases.emi, emissive: 0xffffff, emissiveIntensity: 1, roughnessMap: atlases.pbr, metalnessMap: atlases.pbr, roughness: 1, metalness: 1, vertexColors: needsColor, transparent: b.transparent, blending: +parts[2], side: +parts[3], depthWrite: parts[4] === '1', toneMapped: parts[5] === '1' });
        }
        var mesh = new THREE.Mesh(mergedGeo, mat);
        mesh.name = 'drawcall-merged:' + source + ':' + b.bucket;
        mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow;
        mesh.frustumCulled = true;
        mesh.userData.drawcallPass = { source: source, bucket: b.bucket, meshes: b.meshes.length };
        // three-mesh-bvh raycast on the merged geometry (fast picking on the
        // huge merged mesh; unmerged meshes keep the default raycast).
        if (opts.BVH && opts.BVH.MeshBVH && opts.BVH.acceleratedRaycast) {
          try {
            mergedGeo.boundsTree = new opts.BVH.MeshBVH(mergedGeo, { lazyGeneration: false });
            mesh.raycast = opts.BVH.acceleratedRaycast;
          } catch (e) { /* BVH optional: raycast falls back to default */ }
        }
        scene.add(mesh);
        merged.push(mesh);
        srcStats.mergedMeshes++;
        srcStats.buckets++;
        b.meshes.forEach(function (om) {
          if (om.parent) { om.userData._drawcallParent = om.parent; om.parent.remove(om); }
          originals.push(om);
        });
      });
      perSource[source] = srcStats;
    });

    // ---- Phase (4): InstancedMesh per biome (Slice 2, 2026-12-08) -------
    var instanced = [], instancedStats = { groups: 0, meshesRemoved: 0, atlas: 0, shared: 0, exact: 0, atlasSets: 0, perBiome: {}, keptReasons: {} };
    if (opts.instancing !== false) {
      var candidates = [];
      var wp = new THREE.Vector3();
      scene.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh) return;
        // Invisible chain or dynamic-name subtree: never instance.
        for (var n = o; n && n !== scene; n = n.parent) {
          if (n.visible === false) return;
          if (n.name && DYNAMIC_SUBTREE.test(n.name)) return;
          if (n.isBone) return;
        }
        o.updateWorldMatrix(true, false);
        wp.setFromMatrixPosition(o.matrixWorld);
        candidates.push({ mesh: o, x: wp.x, z: wp.z });
      });
      var plan = planInstancing(candidates, {
        biomes: opts.biomes || [], minGroup: opts.minInstanceGroup || 4,
        excludeNames: excludeNames,
      });
      plan.kept.forEach(function (k) {
        instancedStats.keptReasons[k.reason] = (instancedStats.keptReasons[k.reason] || 0) + 1;
      });
      // Atlas sets: one shared atlas material per biome+bucket, painted
      // with the merge phase's atlas machinery (diffuse/emissive/PBR).
      var atlasSets = new Map();
      plan.groups.forEach(function (g) {
        if (g.kind !== 'atlas') return;
        var set = atlasSets.get(g.atlasSet);
        if (!set) { set = { bucket: g.bucket, cells: new Map(), repMaterial: g.meshes[0].material }; atlasSets.set(g.atlasSet, set); }
        g.meshes.forEach(function (om) {
          var m = om.material;
          var key = cellKey(m, m.map ? m.map.uuid : null);
          if (!set.cells.has(key)) {
            var img = m.map && m.map.image ? m.map.image : null;
            set.cells.set(key, {
              key: key, mapUuid: m.map ? m.map.uuid : null, image: img,
              imgW: img ? (img.width || 0) : 0, imgH: img ? (img.height || 0) : 0,
              color: m.color ? '#' + m.color.getHexString() : '#ffffff',
              emissive: m.emissive ? '#' + m.emissive.getHexString() : '#000000',
              emissiveIntensity: m.emissive ? +m.emissiveIntensity : 0,
              roughness: (m.roughness == null ? 1 : +m.roughness),
              metalness: (m.metalness == null ? 0 : +m.metalness),
              map: m.map || null,
            });
          }
        });
      });
      atlasSets.forEach(function (set) {
        var cells = Array.from(set.cells.values());
        var packed = null, scale = 1;
        for (var attempt = 0; attempt < 4 && !packed; attempt++) {
          var sized = cells.map(function (c) {
            return c.image ? { w: Math.max(4, Math.round(c.imgW * scale)), h: Math.max(4, Math.round(c.imgH * scale)) } : { w: 4, h: 4 };
          });
          packed = packAtlas(sized, ATLAS_MAX);
          if (!packed) scale /= 2;
        }
        if (!packed) throw new Error('instancing atlas does not fit for ' + set.bucket);
        var atlases = paintAtlases(THREE, { cells: set.cells }, packed, packed.size);
        atlasTotal.canvases += 3; atlasTotal.px += packed.size * packed.size * 3;
        set.size = packed.size;
        set.rectByKey = new Map();
        atlases.keys.forEach(function (k, i) { set.rectByKey.set(k, packed.rects[i]); });
        var parts = set.bucket.split('|');
        var rep = set.repMaterial;
        var common = { transparent: parts[1] === 'transp', opacity: rep.opacity == null ? 1 : +rep.opacity, blending: +parts[2], side: +parts[3], depthWrite: parts[4] === '1', toneMapped: parts[5] === '1', flatShading: !!rep.flatShading, vertexColors: !!rep.vertexColors };
        var mat;
        if (parts[0] === 'basic') {
          mat = new THREE.MeshBasicMaterial(Object.assign({ map: atlases.dif }, common));
        } else {
          mat = new THREE.MeshStandardMaterial(Object.assign({ map: atlases.dif, emissiveMap: atlases.emi, emissive: 0xffffff, emissiveIntensity: 1, roughnessMap: atlases.pbr, metalnessMap: atlases.pbr, roughness: 1, metalness: 1 }, common));
        }
        // Per-instance atlas rect: remap every map UV into the instance's
        // cell (same flipY convention as the merge phase).
        mat.onBeforeCompile = function (shader) {
          shader.vertexShader = 'attribute vec4 aAtlasRect;\n' + shader.vertexShader.replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\n'
            + '#ifdef USE_MAP\n vMapUv = aAtlasRect.xy + vMapUv * aAtlasRect.zw;\n#endif\n'
            + '#ifdef USE_EMISSIVEMAP\n vEmissiveMapUv = aAtlasRect.xy + vEmissiveMapUv * aAtlasRect.zw;\n#endif\n'
            + '#ifdef USE_ROUGHNESSMAP\n vRoughnessMapUv = aAtlasRect.xy + vRoughnessMapUv * aAtlasRect.zw;\n#endif\n'
            + '#ifdef USE_METALNESSMAP\n vMetalnessMapUv = aAtlasRect.xy + vMetalnessMapUv * aAtlasRect.zw;\n#endif\n');
        };
        mat.customProgramCacheKey = function () { return 'drawcall-atlas-instanced'; };
        set.material = mat;
        instancedStats.atlasSets++;
      });
      plan.groups.forEach(function (g) {
        var first = g.meshes[0];
        var mat, geo = first.geometry;
        if (g.kind === 'atlas') {
          var set = atlasSets.get(g.atlasSet);
          mat = set.material;
          geo = first.geometry.clone();
          Object.keys(geo.attributes).forEach(function (name) {
            if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') geo.deleteAttribute(name);
          });
          if (!geo.attributes.normal) geo.computeVertexNormals();
          if (!geo.attributes.uv) {
            var nn = geo.attributes.position.count, uvArr = new Float32Array(nn * 2).fill(0.5);
            geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
          }
          var rects = new Float32Array(g.meshes.length * 4);
          g.meshes.forEach(function (om, i) {
            var m = om.material;
            var rect = set.rectByKey.get(cellKey(m, m.map ? m.map.uuid : null));
            rects[i * 4] = rect.x / set.size;
            rects[i * 4 + 1] = 1 - (rect.y + rect.h) / set.size;
            rects[i * 4 + 2] = rect.w / set.size;
            rects[i * 4 + 3] = rect.h / set.size;
          });
          geo.setAttribute('aAtlasRect', new THREE.InstancedBufferAttribute(rects, 4));
        } else if (g.kind === 'shared') {
          // One shared material per biome+bucket+geometry; diffuse colour
          // per instance. Clone so the builders' materials stay untouched.
          mat = first.material.clone();
          if (mat.color) mat.color.setHex(0xffffff);
        } else {
          mat = first.material; // exact-share: pulse/live behaviour preserved
        }
        var im = new THREE.InstancedMesh(geo, mat, g.meshes.length);
        im.name = 'drawcall-instanced:' + g.biome + ':' + g.kind + ':' + g.meshes.length;
        im.castShadow = first.castShadow; im.receiveShadow = first.receiveShadow;
        im.renderOrder = first.renderOrder || 0;
        var col = new THREE.Color();
        var repScale = geometryScale(first.geometry);
        var m4 = new THREE.Matrix4(), s4 = new THREE.Matrix4();
        g.meshes.forEach(function (om, i) {
          om.updateWorldMatrix(true, false);
          var sc = repScale && geometryScale(om.geometry);
          if (sc) {
            // Representative geometry + per-instance dimension scale.
            s4.makeScale(sc[0] / repScale[0], sc[1] / repScale[1], sc[2] / repScale[2]);
            m4.multiplyMatrices(om.matrixWorld, s4);
            im.setMatrixAt(i, m4);
          } else {
            im.setMatrixAt(i, om.matrixWorld);
          }
          if (g.kind === 'shared') {
            col.copy(om.material.color || col.setHex(0xffffff));
            im.setColorAt(i, col);
          }
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        if (im.computeBoundingSphere) im.computeBoundingSphere();
        im.frustumCulled = true;
        im.userData.drawcallPass = { biome: g.biome, kind: g.kind, meshes: g.meshes.length };
        scene.add(im);
        instanced.push(im);
        instancedStats.groups++;
        instancedStats.meshesRemoved += g.meshes.length;
        instancedStats[g.kind]++;
        instancedStats.perBiome[g.biome] = (instancedStats.perBiome[g.biome] || 0) + 1;
        g.meshes.forEach(function (om) {
          if (om.parent) { om.userData._drawcallParent = om.parent; om.parent.remove(om); }
          originals.push(om);
        });
      });
    }
    var cullables = merged.concat(instanced);

    // Fog culling is exact only when the fog colour equals the background
    // colour (a fully fogged object IS the background there).
    var fogCullActive = false;
    if (scene.fog && scene.fog.color && scene.background && scene.background.isColor) {
      fogCullActive = scene.background.getHex() === scene.fog.color.getHex();
    }
    var culledNow = 0;
    var pass = {
      merged: merged,
      instanced: instanced,
      originals: originals,
      perSource: perSource,
      fogCullActive: fogCullActive,
      cullDistanceM: CULL_DISTANCE_M,
      applyMs: Date.now() - t0,
      _time: 0,
      update: function (dt, cam) {
        this._time += (dt || 0);
        var c = cam || camera;
        if (!c) return 0;
        var hidden = 0;
        var fogFar = (scene.fog && isFinite(scene.fog.far)) ? scene.fog.far : Infinity;
        cullables.forEach(function (m) {
          // InstancedMesh carries its world bounds on itself, merged Mesh
          // on its geometry.
          var s = m.boundingSphere || m.geometry.boundingSphere;
          if (!s) return;
          var d = Math.hypot(c.position.x - s.center.x, c.position.y - s.center.y, c.position.z - s.center.z) - s.radius;
          var hide = false;
          if (d > CULL_DISTANCE_M && (s.radius / Math.max(1, d + s.radius)) < CULL_ANGULAR) hide = true;
          if (fogCullActive && d > fogFar) hide = true;
          m.visible = !hide;
          if (hide) hidden++;
        });
        culledNow = hidden;
        return hidden;
      },
      stats: function () {
        var excl = {};
        excludedAll.forEach(function (e) { excl[e.reason] = (excl[e.reason] || 0) + 1; });
        return {
          sources: perSource,
          mergedMeshes: merged.length,
          instanced: instancedStats,
          originalsRemoved: originals.length,
          excluded: excl,
          atlasCanvases: atlasTotal.canvases,
          fogCullActive: fogCullActive,
          cullDistanceM: CULL_DISTANCE_M,
          culledNow: culledNow,
          bvh: merged.filter(function (m) { return !!(m.geometry.boundsTree && m.raycast); }).length + '/' + merged.length + ' merged meshes BVH-accelerated',
          applyMs: this.applyMs,
        };
      },
      dispose: function () {
        var seenTex = new Set();
        merged.forEach(function (m) {
          if (m.parent) m.parent.remove(m);
          if (m.geometry.boundsTree) { try { m.geometry.boundsTree.dispose(); } catch (e) {} }
          m.geometry.dispose();
          [m.material.map, m.material.emissiveMap, m.material.roughnessMap, m.material.metalnessMap].forEach(function (t) {
            if (t && !seenTex.has(t)) { seenTex.add(t); t.dispose(); }
          });
          m.material.dispose();
        });
        var seenAtlasMat = new Set();
        instanced.forEach(function (m) {
          if (m.parent) m.parent.remove(m);
          // Shared/atlas materials and atlas geometries are owned by the
          // pass; exact-kind materials and shared/exact geometries belong
          // to the originals — the restore below puts them back, so do
          // not dispose those here.
          var kind = m.userData.drawcallPass && m.userData.drawcallPass.kind;
          if (kind === 'shared') m.material.dispose();
          if (kind === 'atlas') {
            m.geometry.dispose();
            if (!seenAtlasMat.has(m.material)) {
              seenAtlasMat.add(m.material);
              [m.material.map, m.material.emissiveMap, m.material.roughnessMap].forEach(function (t) { if (t) t.dispose(); });
              m.material.dispose();
            }
          }
          if (m.dispose) m.dispose();
        });
        originals.forEach(function (o) {
          var p = o.userData._drawcallParent || scene;
          delete o.userData._drawcallParent;
          p.add(o);
        });
        merged.length = 0;
        instanced.length = 0;
      },
      // Release the removed originals (lets them GC). Call only when the
      // scene will never be restored: after this, dispose() cannot restore.
      // The probe keeps them (its RESTORED check needs them); a shipped
      // caller that never disposes should call this after apply().
      dropOriginals: function () { originals.length = 0; },
    };
    return pass;
  }

  var api = { apply: apply, packAtlas: packAtlas, classifyMesh: classifyMesh, planMerge: planMerge, cellKey: cellKey, biomeFor: biomeFor, geometryKey: geometryKey, classifyInstanced: classifyInstanced, planInstancing: planInstancing, geometryScale: geometryScale, normalizedGeometryKey: normalizedGeometryKey, CULL_DISTANCE_M: CULL_DISTANCE_M };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.WorldDrawcallPass = api;
})();
