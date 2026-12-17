/* world-character-detail.js — character detail polish (2026-11-30).
 *
 * Presentation-only polish for the real 15 full-body characters:
 *   7 council agents + 8 Forge archetypes.
 *
 * What it does, in place on the loaded GLB scene:
 *   - material polish: sRGB albedo, anisotropy, sleek roughness/metalness,
 *     IBL response, and a restrained accent-tinted emissive floor so the
 *     painted texture reads detailed instead of flat or blown out;
 *   - bone-attached trim: chest core, collar seam, shoulder plates,
 *     emissive seam bands/lines on arms and shins, hip plates, spine seam.
 *
 * What it never does:
 *   - no body replacement, no skeleton edits, no clip edits. Trim meshes are
 *     ordinary children of existing bones; the 24-joint / 23-clip contract
 *     is measured and reported, never changed.
 *   - VILLAIN, Leadr, Lantern/NPC and old-model bodies are not in the
 *     catalog and are never polished as characters.
 *
 *   WorldCharacterDetail.apply(THREE, root, idOrUrl) -> stats
 *   WorldCharacterDetail.install(THREE, GLTFLoader)  -> wraps loader.load
 *   ?chardetail=0 disables the loader install.
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-02';
  var BONES = [
    'Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
    'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
    'Spine02', 'Spine01', 'Spine', 'LeftShoulder', 'LeftArm',
    'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm',
    'RightForeArm', 'RightHand', 'neck', 'Head', 'head_end', 'headfront'
  ];
  var CLIPS = [
    'idle', 'walk', 'run', 'jumpStart', 'jumpLoop', 'jumpLand',
    'doubleJump', 'roll', 'vault', 'climb', 'slideStart', 'slideLoop',
    'slideExit', 'hit', 'death', 'getUp', 'sit', 'block', 'attack1',
    'attack2', 'heavy', 'kick', 'combo'
  ];

  var CHARACTERS = [
    { id: 'shaddai', name: 'SHADDAI', group: 'council', glb: '/assets/agents/SHADDAI.glb', accent: '#ffd45e', secondary: '#fff3c4', metal: 0.16, roughness: 0.46, core: 'diamond', trim: 1.0 },
    { id: 'zerox', name: 'ZEROX', group: 'council', glb: '/assets/agents/ZEROX.glb', accent: '#27e0ff', secondary: '#bffcff', metal: 0.2, roughness: 0.42, core: 'blade', trim: 1.0 },
    { id: 'oracle', name: 'ORACLE', group: 'council', glb: '/assets/agents/ORACLE.glb', accent: '#c084fc', secondary: '#e9d5ff', metal: 0.12, roughness: 0.5, core: 'orb', trim: 1.0 },
    { id: 'nexus', name: 'NEXUS', group: 'council', glb: '/assets/agents/NEXUS.glb', accent: '#34e5b0', secondary: '#c8ffe9', metal: 0.2, roughness: 0.44, core: 'diamond', trim: 1.0 },
    { id: 'turtle', name: 'TURTLE', group: 'council', glb: '/assets/agents/TURTLE.glb', accent: '#1fd6c4', secondary: '#d8fff8', metal: 0.1, roughness: 0.52, core: 'orb', trim: 0.95 },
    { id: 'quill', name: 'QUILL', group: 'council', glb: '/assets/agents/QUILL.glb', accent: '#ffb35c', secondary: '#ffe2b0', metal: 0.12, roughness: 0.5, core: 'blade', trim: 0.95 },
    { id: 'pikadon', name: 'PIKADON', group: 'council', glb: '/assets/agents/PIKADON.glb', accent: '#ff5a6e', secondary: '#ffd166', metal: 0.22, roughness: 0.44, core: 'diamond', trim: 1.05, trimStyle: 'armored', seamColor: '#ffd166', seamIntensity: 0.55 },
    { id: 'vanguard', name: 'Vanguard', group: 'forge', glb: '/assets/forge-models/vanguard-final.glb', accent: '#e8c45c', secondary: '#fff0bd', metal: 0.2, roughness: 0.46, core: 'diamond', trim: 1.0 },
    { id: 'ghost', name: 'Ghost', group: 'forge', glb: '/assets/forge-models/ghost-final.glb', accent: '#9fd8ff', secondary: '#e6f6ff', metal: 0.08, roughness: 0.56, core: 'blade', trim: 0.9 },
    { id: 'artisan', name: 'Artisan', group: 'forge', glb: '/assets/forge-models/artisan-final.glb', accent: '#ffb37a', secondary: '#ffe7d1', metal: 0.18, roughness: 0.5, core: 'diamond', trim: 0.95 },
    { id: 'oracle-forge', name: 'Oracle', group: 'forge', glb: '/assets/forge-models/oracle-final.glb', accent: '#c9a8ff', secondary: '#efe6ff', metal: 0.1, roughness: 0.52, core: 'orb', trim: 0.95 },
    { id: 'street-deity', name: 'Street-Deity', group: 'forge', glb: '/assets/forge-models/street-deity-final.glb', accent: '#ff7ad9', secondary: '#ffd7f2', metal: 0.16, roughness: 0.46, core: 'blade', trim: 1.0 },
    { id: 'gaia-link', name: 'Gaia-Link', group: 'forge', glb: '/assets/forge-models/gaia-link-final.glb', accent: '#7ae08a', secondary: '#e2ffd9', metal: 0.08, roughness: 0.54, core: 'orb', trim: 0.92 },
    { id: 'psionic', name: 'Psionic', group: 'forge', glb: '/assets/forge-models/psionic-final.glb', accent: '#8ab8ff', secondary: '#e1edff', metal: 0.14, roughness: 0.48, core: 'orb', trim: 0.95 },
    { id: 'harvester', name: 'Harvester', group: 'forge', glb: '/assets/forge-models/harvester-final.glb', accent: '#ffd98a', secondary: '#fff3cf', metal: 0.14, roughness: 0.52, core: 'diamond', trim: 0.92 }
  ];
  var BY_ID = {};
  var BY_GLB = {};
  CHARACTERS.forEach(function (c) { BY_ID[c.id] = c; BY_GLB[c.glb.toLowerCase()] = c; });

  function cleanPath(url) {
    return String(url == null ? '' : url).split('?')[0].split('#')[0].replace(/\\/g, '/').toLowerCase();
  }
  function characterForUrl(url) {
    var p = cleanPath(url);
    if (BY_GLB[p]) return BY_GLB[p].id;
    var m = p.match(/\/assets\/agents\/([a-z]+)\.glb$/);
    if (m && BY_ID[m[1]] && BY_ID[m[1]].group === 'council') return m[1];
    m = p.match(/\/assets\/forge-models\/([a-z-]+)-final\.glb$/);
    if (m) {
      var id = m[1] === 'oracle' ? 'oracle-forge' : m[1];
      if (BY_ID[id] && BY_ID[id].group === 'forge') return id;
    }
    return null;
  }
  function profileFor(idOrUrl) {
    if (!idOrUrl) return null;
    if (BY_ID[idOrUrl]) return BY_ID[idOrUrl];
    var id = characterForUrl(idOrUrl);
    return id ? BY_ID[id] : null;
  }

  // The trim plan is pure data so Node tests can prove every piece hangs on
  // a real contract bone before any geometry exists.
  function detailPlan(idOrUrl) {
    var p = profileFor(idOrUrl);
    if (!p) return [];
    var pieces = [
      { piece: 'chest-core-back', bone: 'Spine', kind: 'core-back' },
      { piece: 'chest-core', bone: 'Spine', kind: 'core' },
      { piece: 'collar-seam', bone: 'neck', kind: 'collar' },
      { piece: 'spine-seam', bone: 'Spine01', kind: 'spine-seam' }
    ];
    ['Left', 'Right'].forEach(function (side) {
      pieces.push({ piece: side.toLowerCase() + '-shoulder-plate', bone: side + 'Arm', kind: 'shoulder-plate', side: side });
      pieces.push({ piece: side.toLowerCase() + '-upperarm-band', bone: side + 'Arm', kind: 'band', side: side, from: side + 'Arm', to: side + 'ForeArm', t: 0.24, radiusK: 0.19 });
      pieces.push({ piece: side.toLowerCase() + '-forearm-band-a', bone: side + 'ForeArm', kind: 'band', side: side, from: side + 'ForeArm', to: side + 'Hand', t: 0.18, radiusK: 0.17 });
      pieces.push({ piece: side.toLowerCase() + '-forearm-band-b', bone: side + 'ForeArm', kind: 'band', side: side, from: side + 'ForeArm', to: side + 'Hand', t: 0.74, radiusK: 0.155 });
      pieces.push({ piece: side.toLowerCase() + '-forearm-seam', bone: side + 'ForeArm', kind: 'seam', side: side, from: side + 'ForeArm', to: side + 'Hand', radiusK: 0.17 });
      pieces.push({ piece: side.toLowerCase() + '-hip-plate', bone: 'Hips', kind: 'hip-plate', side: side });
      pieces.push({ piece: side.toLowerCase() + '-shin-band-a', bone: side + 'Leg', kind: 'band', side: side, from: side + 'Leg', to: side + 'Foot', t: 0.24, radiusK: 0.13, fit: p.trimStyle === 'armored' ? 'armored' : 'fitted', material: p.trimStyle === 'armored' ? 'trim' : 'seam' });
      pieces.push({ piece: side.toLowerCase() + '-shin-band-b', bone: side + 'Leg', kind: 'band', side: side, from: side + 'Leg', to: side + 'Foot', t: 0.72, radiusK: 0.115, fit: p.trimStyle === 'armored' ? 'armored' : 'fitted', material: p.trimStyle === 'armored' ? 'trim' : 'seam' });
      pieces.push({ piece: side.toLowerCase() + '-shin-seam', bone: side + 'Leg', kind: 'seam', side: side, from: side + 'Leg', to: side + 'Foot', radiusK: 0.13, fit: p.trimStyle === 'armored' ? 'armored' : 'fitted' });
    });
    return pieces;
  }

  function isDetailObject(o) {
    return !!(o && o.userData && o.userData.shdCharacterDetail);
  }
  function inspect(rootObj) {
    var out = { bones: 0, skinnedMeshes: 0, meshes: 0, trimPieces: 0, polishedMaterials: 0, selfEmittingMaterials: 0 };
    if (!rootObj || !rootObj.traverse) return out;
    var seenMat = {};
    rootObj.traverse(function (o) {
      if (o.isMesh) out.meshes++;
      if (o.isSkinnedMesh) {
        out.skinnedMeshes++;
        if (o.skeleton && o.skeleton.bones) out.bones = Math.max(out.bones, o.skeleton.bones.length);
      }
      if (isDetailObject(o)) out.trimPieces++;
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      mats.forEach(function (m) {
        if (m && m.userData && m.userData.shdCharacterDetailBody && !seenMat[m.uuid]) {
          seenMat[m.uuid] = 1; out.polishedMaterials++;
          if (m.map && m.emissiveMap === m.map && (m.emissiveIntensity || 0) > 0) out.selfEmittingMaterials++;
        }
      });
    });
    return out;
  }

  function apply(THREE, rootObj, idOrUrl, opts) {
    opts = opts || {};
    var profile = profileFor(idOrUrl);
    if (!THREE || !rootObj || !profile) {
      return { ok: false, error: 'unknown-character', id: null, version: VERSION, bones: 0, skinnedMeshes: 0, materialsPolished: 0, trimPieces: 0, missingBones: BONES.slice() };
    }
    if (rootObj.userData && rootObj.userData.shdCharacterDetail && !opts.force) {
      var prev = rootObj.userData.shdCharacterDetail;
      return { ok: prev.bones === 24 && prev.trimPieces > 0, id: profile.id, version: VERSION, bones: prev.bones, skinnedMeshes: prev.skinnedMeshes, materialsPolished: prev.materialsPolished, trimPieces: prev.trimPieces, missingBones: prev.missingBones || [], alreadyApplied: true };
    }

    rootObj.updateMatrixWorld(true);
    var bones = {};
    rootObj.traverse(function (o) {
      if (o && o.name && BONES.indexOf(o.name) >= 0 && !bones[o.name]) bones[o.name] = o;
    });
    var missingBones = BONES.filter(function (n) { return !bones[n]; });

    // ── material polish (clone first; cached originals stay clean) ──
    var accent = new THREE.Color(profile.accent);
    var emissiveTint = accent.clone().lerp(new THREE.Color(0xffffff), 0.55);
    var cloneMap = new Map();
    var materialsPolished = 0;
    var selfEmissionRemoved = 0;
    function polishMaterial(m, isBody) {
      if (!m) return m;
      if (m.userData && m.userData.shdCharacterDetail) return m;
      if (!cloneMap.has(m)) cloneMap.set(m, m.clone ? m.clone() : m);
      var c = cloneMap.get(m);
      if (c.userData && c.userData.shdCharacterDetailBody) return c;
      if (c.map && THREE.SRGBColorSpace) c.map.colorSpace = THREE.SRGBColorSpace;
      if (c.map) c.map.anisotropy = Math.max(c.map.anisotropy || 1, 8);
      if (c.emissiveMap) c.emissiveMap.anisotropy = Math.max(c.emissiveMap.anisotropy || 1, 8);
      if (isBody) {
        if (c.color) {
          if (c.map) c.color.set(0xffffff);
          else c.color.lerp(accent, 0.45);
        }
        if ('metalness' in c) c.metalness = profile.metal;
        if ('roughness' in c) c.roughness = profile.roughness;
        if ('envMapIntensity' in c) c.envMapIntensity = 1.15;
        if (c.emissive) {
          // The shipped body GLBs reuse the albedo texture as the emissive
          // texture. That makes the painted texture emit itself (neon soles,
          // pink-washed red armor). Body polish keeps the albedo lit by the
          // scene/IBL only; a genuinely distinct emissive map is capped.
          if (c.map && c.emissiveMap === c.map) { c.emissiveMap = null; selfEmissionRemoved++; }
          if (c.emissiveMap) {
            c.emissive.setRGB(1, 1, 1);
            c.emissiveIntensity = Math.min(c.emissiveIntensity || 0, 0.08);
          } else if (c.map) {
            c.emissive.setRGB(0, 0, 0);
            c.emissiveIntensity = 0;
          } else {
            c.emissive.copy(emissiveTint);
            c.emissiveIntensity = 0.08;
          }
        }
      } else {
        // Held props (e.g. PIKADON's hammer): sheen only, no identity tint,
        // and no runtime-added albedo self-emission.
        if (c.emissive && c.map && c.emissiveMap === c.map) {
          c.emissiveMap = null; c.emissive.setRGB(0, 0, 0); c.emissiveIntensity = 0; selfEmissionRemoved++;
        }
        if ('metalness' in c) c.metalness = Math.min(c.metalness != null ? c.metalness : 0.25, 0.25);
        if ('roughness' in c) c.roughness = Math.min(Math.max(c.roughness != null ? c.roughness : 0.5, 0.35), 0.6);
        if ('envMapIntensity' in c) c.envMapIntensity = 1.0;
      }
      c.userData = c.userData || {};
      c.userData.shdCharacterDetailBody = { id: profile.id, version: VERSION };
      c.needsUpdate = true;
      materialsPolished++;
      return c;
    }
    rootObj.traverse(function (o) {
      if (!o.isMesh || isDetailObject(o)) return;
      var isBody = !!o.isSkinnedMesh;
      if (Array.isArray(o.material)) o.material = o.material.map(function (m) { return polishMaterial(m, isBody); });
      else if (o.material) o.material = polishMaterial(o.material, isBody);
    });

    // ── bone-attached trim ──
    var trimPieces = 0;
    if (!missingBones.length) {
      var V = function (x, y, z) { return new THREE.Vector3(x || 0, y || 0, z || 0); };
      var pos = {};
      BONES.forEach(function (n) { pos[n] = bones[n].getWorldPosition(V()); });
      var spineDir = pos.neck.clone().sub(pos.Hips).normalize();
      if (spineDir.lengthSq() < 0.5) spineDir = V(0, 1, 0);
      var right = pos.RightShoulder.clone().sub(pos.LeftShoulder).normalize();
      var forward = V().crossVectors(spineDir, right).normalize();
      var headFront = pos.headfront.clone().sub(pos.Head);
      if (headFront.lengthSq() > 0.0001 && forward.dot(headFront) < 0) forward.multiplyScalar(-1);
      right = V().crossVectors(forward, spineDir).normalize(); // character right, orthonormal
      var basisQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, spineDir, forward));
      var torsoWidth = Math.max(0.2, pos.LeftShoulder.distanceTo(pos.RightShoulder));
      var torsoDepth = Math.max(0.14, torsoWidth * 0.42);
      var hipWidth = Math.max(0.14, pos.LeftUpLeg.distanceTo(pos.RightUpLeg));
      var k = profile.trim || 1;

      var trimMat = new THREE.MeshStandardMaterial({ color: 0x11161d, metalness: 0.78, roughness: 0.3, emissive: accent, emissiveIntensity: 0.18, envMapIntensity: 1.2 });
      var seamColor = new THREE.Color(profile.seamColor || profile.accent);
      var seamMat = new THREE.MeshStandardMaterial({ color: seamColor, metalness: 0.25, roughness: 0.28, emissive: seamColor, emissiveIntensity: profile.seamIntensity != null ? profile.seamIntensity : 1.15, envMapIntensity: 1.0 });
      var strapMat = new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.8, roughness: 0.35, emissive: seamColor, emissiveIntensity: 0.12, envMapIntensity: 1.1 });
      strapMat.userData = { shdCharacterDetail: true };
      var coreMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(profile.secondary), metalness: 0.2, roughness: 0.24, emissive: accent, emissiveIntensity: 1.6, envMapIntensity: 1.0 });
      [trimMat, seamMat, coreMat].forEach(function (m) { m.userData = { shdCharacterDetail: true }; });

      function seg(from, to) {
        var a = pos[from], b = pos[to];
        var dir = b.clone().sub(a); var len = dir.length() || 0.001; dir.normalize();
        return { a: a, b: b, dir: dir, len: len, at: function (t) { return a.clone().addScaledVector(dir, len * t); } };
      }
      function measureShinFit(side) {
        var s = seg(side + 'Leg', side + 'Foot');
        var samples = [];
        var perpF = forward.clone().addScaledVector(s.dir, -forward.dot(s.dir));
        if (perpF.lengthSq() < 0.01) perpF = right.clone().addScaledVector(s.dir, -right.dot(s.dir));
        perpF.normalize();
        var perpS = V().crossVectors(perpF, s.dir).normalize();
        var tmp = V();
        rootObj.traverse(function (o) {
          if (!o.isSkinnedMesh || !o.skeleton || !o.geometry || !o.getVertexPosition) return;
          if (o.skeleton.update) o.skeleton.update();
          var posAttr = o.geometry.attributes && o.geometry.attributes.position;
          var skinIndex = o.geometry.attributes && o.geometry.attributes.skinIndex;
          var skinWeight = o.geometry.attributes && o.geometry.attributes.skinWeight;
          if (!posAttr || !skinIndex || !skinWeight) return;
          var names = (o.skeleton.bones || []).map(function (b) { return b && b.name; });
          var comp = function (attr, i, c) { return c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i); };
          for (var i = 0; i < posAttr.count; i++) {
            // Blended Leg/Foot filter: any real Leg/Foot influence keeps armored plates
            // (dominant-Leg-only sampling buried band arcs in plates, 2026-12-02), while
            // robe/cape verts hanging beside the shin carry no Leg/Foot weight and are
            // dropped — unfiltered sampling let SHADDAI's robe inflate the section
            // bounds until the bands floated as rings (2026-12-02 after8 frames).
            // Note: same-side UpLeg-dominant verts are NOT kept — SHADDAI's right shin
            // knee-blend verts are UpLeg-dominant, but they pose away with the thigh
            // under knee bend, so including them oversized the right band into a
            // floating ring (2026-12-02 REFILL-3 after15 frames, reverted).
            var legW = 0;
            for (var c = 0; c < 4; c++) {
              var bn = names[Math.round(comp(skinIndex, i, c))];
              if (bn === side + 'Leg' || bn === side + 'Foot') legW += comp(skinWeight, i, c);
            }
            if (legW < 0.1) continue;
            o.getVertexPosition(i, tmp);
            tmp.applyMatrix4(o.matrixWorld);
            var rel = tmp.clone().sub(s.a);
            var t = rel.dot(s.dir) / s.len;
            if (t < 0 || t > 1) continue;
            var radial = rel.addScaledVector(s.dir, -t * s.len);
            if (radial.length() > s.len * 0.26 * k) continue;
            samples.push({ t: t, f: radial.dot(perpF), s: radial.dot(perpS), r: radial.length() });
          }
        });
        // Cross-section fit, not bone-axis radius: the Leg->Foot joint line can sit in front
        // of the visible shin centre, so radii measured from that line made bands hug one
        // side and float off the other (2026-12-02 side frames). Measure a local section's
        // robust bounds, centre the ellipse on those bounds, and size it from the bounds.
        function quantile(vals, pct) {
          if (!vals.length) return 0;
          return vals[Math.min(vals.length - 1, Math.max(0, Math.floor(vals.length * pct)))];
        }
        function sectionAt(t) {
          // Tight window first: a wide window catches knee-armor flare above the band
          // plane and sizes the ellipse to the flare, so the band floats off the narrower
          // shin at its own height (PIKADON upper band, 2026-12-02 close frame). Widen
          // only until the section has enough verts to bound.
          var half = 0.02, chosen = [];
          while (half <= 0.081) {
            chosen = [];
            for (var i = 0; i < samples.length; i++) if (Math.abs(samples[i].t - t) <= half) chosen.push(samples[i]);
            if (chosen.length >= 40) break;
            half += 0.012;
          }
          if (chosen.length < 12) return null;
          // Median-centred trim: robe/boot verts that survive the weight filter sit in
          // outlier clusters off the shin surface; drop samples far from the section
          // median before bounding (SHADDAI after9 still floated, 2026-12-02).
          var mf = [], ms = [];
          for (var m = 0; m < chosen.length; m++) { mf.push(chosen[m].f); ms.push(chosen[m].s); }
          mf.sort(function (a, b) { return a - b; }); ms.sort(function (a, b) { return a - b; });
          var medF = quantile(mf, 0.5), medS = quantile(ms, 0.5);
          var dists = chosen.map(function (p) { return Math.sqrt((p.f - medF) * (p.f - medF) + (p.s - medS) * (p.s - medS)); });
          var distSorted = dists.slice().sort(function (a, b) { return a - b; });
          var distCap = Math.max(0.012, quantile(distSorted, 0.85) * 1.35);
          chosen = chosen.filter(function (p, idx) { return dists[idx] <= distCap; });
          if (chosen.length < 12) return null;
          var fs = [], ss = [];
          for (var j = 0; j < chosen.length; j++) { fs.push(chosen[j].f); ss.push(chosen[j].s); }
          fs.sort(function (a, b) { return a - b; }); ss.sort(function (a, b) { return a - b; });
          var fLo = quantile(fs, 0.01), fHi = quantile(fs, 0.99);
          var sLo = quantile(ss, 0.01), sHi = quantile(ss, 0.99);
          var cap = s.len * 0.17 * k;
          // 0.96 inset: the torus tube (10% of radius) embeds in the surface so the
          // band reads seated, not ringed (0.94 buried PIKADON's upper band in the
          // knee plate, after12 2026-12-02).
          var front = Math.min(((fHi - fLo) / 2 + 0.0012) * 0.96, cap);
          var sideR = Math.min(((sHi - sLo) / 2 + 0.0012) * 0.96, cap);
          if (front <= 0.005 || sideR <= 0.005) return null;
          var centerF = (fHi + fLo) / 2, centerS = (sHi + sLo) / 2;
          // Per-angle section profile: a bounds ellipse cannot fit a ridged shin —
          // SHADDAI's gold-plate front sits at 72% of the ellipse radius on the front
          // diagonals while the calf back sits at 122% (2026-12-02 REFILL-3 probe), so
          // ellipse corners float off the front diagonals and the band reads
          // tilted/ring-like in close view. Bin samples by ellipse-normalised angle,
          // take each bin's surface/ellipse radius ratio, and let band() deform the
          // torus ring to that profile; axis radii/centre above stay the fallback and
          // still drive the seam. Factors clamp to [0.72, 1.12] and are smoothed, so
          // boxy armored sections keep their corners and true ellipses stay ~1.
          var profile = null;
          var NB = 24, bins = [];
          for (var bi = 0; bi < NB; bi++) bins.push([]);
          for (var d = 0; d < chosen.length; d++) {
            var df = chosen[d].f - centerF, ds = chosen[d].s - centerS;
            var q = Math.sqrt((df / front) * (df / front) + (ds / sideR) * (ds / sideR));
            if (q < 0.05) continue;
            var ang = Math.atan2(ds / sideR, df / front);
            var bin = Math.floor((ang + Math.PI) / (2 * Math.PI) * NB) % NB;
            bins[bin].push(q);
          }
          var filled = 0, factors = [];
          for (var bj = 0; bj < NB; bj++) {
            if (bins[bj].length >= 3) {
              bins[bj].sort(function (a, b) { return a - b; });
              factors.push(Math.min(1.12, Math.max(0.72, quantile(bins[bj], 0.85))));
              filled++;
            } else factors.push(1);
          }
          if (filled >= 12) {
            profile = factors.map(function (f, idx) {
              return f * 0.5 + factors[(idx + NB - 1) % NB] * 0.25 + factors[(idx + 1) % NB] * 0.25;
            });
          }
          var center = perpF.clone().multiplyScalar(centerF).addScaledVector(perpS, centerS);
          return {
            front: front, side: sideR, centerF: centerF, centerS: centerS,
            center: center, center3D: s.at(t).add(center),
            fAxis: perpF.clone(), sAxis: perpS.clone(), frontSurface: centerF + front,
            profile: profile
          };
        }
        return { sectionAt: sectionAt };
      }
      function attach(piece, boneName, mesh) {
        mesh.name = 'shd-detail-' + profile.id + '-' + piece;
        mesh.userData = { shdCharacterDetail: { id: profile.id, piece: piece, version: VERSION } };
        mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
        rootObj.add(mesh);
        rootObj.updateMatrixWorld(true);
        bones[boneName].attach(mesh);
        trimPieces++;
        return mesh;
      }
      function band(piece, boneName, s, t, radiusK, opts) {
        opts = opts || {};
        var radius = Math.max(0.018, opts.radius != null ? opts.radius : s.len * radiusK * k);
        var geo = new THREE.TorusGeometry(radius, Math.max(0.0035, radius * (opts.tubeK || 0.1)), 10, 28);
        geo.rotateX(Math.PI / 2); // torus axis -> local Y, aligned to segment below
        if (opts.ellipse && opts.ellipse.profile) {
          // Deform the ring to the measured per-angle section profile (see
          // measureShinFit): local +X maps to the side axis, local +Z to -front
          // (basis below), so normalised angle a = atan2(cos t, -sin t) for local
          // ring angle t = atan2(z, x).
          var prof = opts.ellipse.profile, NBp = prof.length;
          var posAttr = geo.attributes.position;
          for (var vi = 0; vi < posAttr.count; vi++) {
            var vx = posAttr.getX(vi), vz = posAttr.getZ(vi);
            if (Math.abs(vx) < 1e-9 && Math.abs(vz) < 1e-9) continue;
            var th = Math.atan2(vz, vx);
            var av = Math.atan2(Math.cos(th), -Math.sin(th));
            var fb = (av + Math.PI) / (2 * Math.PI) * NBp - 0.5;
            var b0 = Math.floor(fb), frac = fb - b0;
            var f0 = prof[((b0 % NBp) + NBp) % NBp], f1 = prof[(((b0 + 1) % NBp) + NBp) % NBp];
            var fac = f0 * (1 - frac) + f1 * frac;
            posAttr.setX(vi, vx * fac); posAttr.setZ(vi, vz * fac);
          }
          posAttr.needsUpdate = true;
          geo.computeVertexNormals();
        }
        var mesh = new THREE.Mesh(geo, opts.material || seamMat);
        mesh.position.copy(s.at(t));
        if (opts.ellipse && opts.ellipse.center) mesh.position.add(opts.ellipse.center);
        if (opts.ellipse) {
          var xAxis = opts.ellipse.sAxis.clone().addScaledVector(s.dir, -opts.ellipse.sAxis.dot(s.dir)).normalize();
          var zAxis = V().crossVectors(xAxis, s.dir).normalize();
          var basis = new THREE.Matrix4().makeBasis(xAxis, s.dir.clone(), zAxis);
          mesh.quaternion.setFromRotationMatrix(basis);
          mesh.scale.set(opts.ellipse.side / radius, 1, opts.ellipse.front / radius);
        } else {
          mesh.quaternion.setFromUnitVectors(V(0, 1, 0), s.dir);
        }
        return attach(piece, boneName, mesh);
      }
      function seam(piece, boneName, s, radiusK, opts) {
        opts = opts || {};
        var radius = Math.max(0.018, s.len * radiusK * k);
        var perp = forward.clone().addScaledVector(s.dir, -forward.dot(s.dir));
        if (perp.lengthSq() < 0.01) perp = right.clone().addScaledVector(s.dir, -right.dot(s.dir));
        perp.normalize();
        var perpSide = V().crossVectors(perp, s.dir).normalize();
        var geo = new THREE.BoxGeometry(0.0045, s.len * (opts.lengthK || 0.44), 0.003);
        var mesh = new THREE.Mesh(geo, seamMat);
        mesh.position.copy(s.at(0.46)).addScaledVector(perp, opts.offset != null ? opts.offset : radius * 0.92).addScaledVector(perpSide, opts.lateral || 0);
        mesh.quaternion.setFromUnitVectors(V(0, 1, 0), s.dir);
        return attach(piece, boneName, mesh);
      }
      function plate(piece, boneName, center, radius, sx, sy, sz, mat, quat) {
        var mesh = new THREE.Mesh(new THREE.OctahedronGeometry(radius, 0), mat || trimMat);
        mesh.position.copy(center);
        mesh.quaternion.copy(quat || basisQ);
        mesh.scale.set(sx, sy, sz);
        return attach(piece, boneName, mesh);
      }
      // ── measured surface fit for collar / upperarm band / hip + shoulder plates ──
      // REFILL-6 close audit (2026-12-02): fixed-formula sizing floated the collar
      // ring on slim necks and buried it on ZEROX, hovered upperarm bands, floated
      // hip plates as fins (offset derived from stance-dependent UpLeg distance),
      // and left shoulder plates as flat floating tiles. Same root cause as the
      // pre-fix shin bands; same remedy — measure the skinned surface section at
      // the wear station and seat the piece on it. Every helper falls back to the
      // previous formula when sampling is too thin, and the shin fit above is
      // untouched.
      function collectVerts(weightNames) {
        var out = [];
        var tmp = V();
        rootObj.traverse(function (o) {
          if (!o.isSkinnedMesh || !o.skeleton || !o.geometry || !o.getVertexPosition) return;
          if (o.skeleton.update) o.skeleton.update();
          var posAttr = o.geometry.attributes && o.geometry.attributes.position;
          var skinIndex = o.geometry.attributes && o.geometry.attributes.skinIndex;
          var skinWeight = o.geometry.attributes && o.geometry.attributes.skinWeight;
          if (!posAttr || !skinIndex || !skinWeight) return;
          var names = (o.skeleton.bones || []).map(function (b) { return b && b.name; });
          var comp = function (attr, i, c) { return c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i); };
          for (var i = 0; i < posAttr.count; i++) {
            var w = 0;
            for (var c = 0; c < 4; c++) {
              if (weightNames.indexOf(names[Math.round(comp(skinIndex, i, c))]) >= 0) w += comp(skinWeight, i, c);
            }
            if (w < 0.1) continue;
            o.getVertexPosition(i, tmp);
            tmp.applyMatrix4(o.matrixWorld);
            out.push(tmp.clone());
          }
        });
        return out;
      }
      function quantileOf(vals, pct) {
        if (!vals.length) return 0;
        var sorted = vals.slice().sort(function (a, b) { return a - b; });
        return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * pct)))];
      }
      // Elliptical section of the surface around segment a->b at parameter t,
      // from verts carrying real weight on weightNames. Mirrors the shin fit:
      // tight window at the wear plane, median-centred outlier trim, bounds
      // ellipse centred on the measured section (bone axes sit off-centre).
      function sectionFit(a, b, t, weightNames, radialCap, inset) {
        var dir = b.clone().sub(a); var len = dir.length() || 0.001; dir.normalize();
        var perpF = forward.clone().addScaledVector(dir, -forward.dot(dir));
        if (perpF.lengthSq() < 0.01) perpF = right.clone().addScaledVector(dir, -right.dot(dir));
        perpF.normalize();
        var perpS = V().crossVectors(perpF, dir).normalize();
        var samples = [];
        var verts = collectVerts(weightNames);
        for (var i = 0; i < verts.length; i++) {
          var rel = verts[i].clone().sub(a);
          var tt = rel.dot(dir) / len;
          if (tt < -0.1 || tt > 1.1) continue;
          var radial = rel.addScaledVector(dir, -tt * len);
          if (radial.length() > radialCap) continue;
          samples.push({ t: tt, f: radial.dot(perpF), s: radial.dot(perpS) });
        }
        var half = 0.02, chosen = [];
        while (half <= 0.081) {
          chosen = samples.filter(function (p) { return Math.abs(p.t - t) <= half; });
          if (chosen.length >= 40) break;
          half += 0.012;
        }
        if (chosen.length < 12) return null;
        var medF = quantileOf(chosen.map(function (p) { return p.f; }), 0.5);
        var medS = quantileOf(chosen.map(function (p) { return p.s; }), 0.5);
        var dists = chosen.map(function (p) { return Math.sqrt((p.f - medF) * (p.f - medF) + (p.s - medS) * (p.s - medS)); });
        var distCap = Math.max(0.012, quantileOf(dists, 0.85) * 1.35);
        chosen = chosen.filter(function (p, idx) { return dists[idx] <= distCap; });
        if (chosen.length < 12) return null;
        var fs = chosen.map(function (p) { return p.f; }), ss = chosen.map(function (p) { return p.s; });
        var fLo = quantileOf(fs, 0.01), fHi = quantileOf(fs, 0.99);
        var sLo = quantileOf(ss, 0.01), sHi = quantileOf(ss, 0.99);
        var front = (fHi - fLo) / 2 * inset, side = (sHi - sLo) / 2 * inset;
        if (front <= 0.005 || side <= 0.005) return null;
        var centerF = (fHi + fLo) / 2, centerS = (sHi + sLo) / 2;
        return {
          front: front, side: side, centerF: centerF, centerS: centerS,
          center: perpF.clone().multiplyScalar(centerF).addScaledVector(perpS, centerS),
          fAxis: perpF.clone(), sAxis: perpS.clone()
        };
      }
      // Hip plate seat: lateral surface extent at Hips height on this side, so
      // the plate embeds in the hip instead of floating off it (the old offset
      // scaled with bind-stance leg spread, not hip width).
      function hipSeat(side, out) {
        var verts = collectVerts(['Hips', side + 'UpLeg']);
        var sideSamples = [];
        for (var i = 0; i < verts.length; i++) {
          var rel = verts[i].clone().sub(pos.Hips);
          if (Math.abs(rel.dot(spineDir)) > 0.035) continue;
          var s = rel.dot(right);
          if (s * out <= 0.015) continue;
          sideSamples.push({ s: Math.abs(s), f: rel.dot(forward) });
        }
        if (sideSamples.length < 20) return null;
        var extent = quantileOf(sideSamples.map(function (p) { return p.s; }), 0.98);
        var near = sideSamples.filter(function (p) { return p.s >= extent - 0.02; });
        var fCentre = quantileOf((near.length >= 4 ? near : sideSamples).map(function (p) { return p.f; }), 0.5);
        return { extent: Math.min(0.24, Math.max(0.05, extent)), fCentre: fCentre };
      }
      // Shoulder plate seat: deltoid surface height above the Arm bone inside
      // the plate footprint, so the plate rests on the shoulder curve.
      function shoulderSeat(side, out) {
        var armPos = pos[side + 'Arm'];
        var footS = out * torsoWidth * 0.05;
        var verts = collectVerts([side + 'Arm', side + 'Shoulder']);
        var heights = [];
        for (var i = 0; i < verts.length; i++) {
          var rel = verts[i].clone().sub(armPos);
          if (rel.length() > 0.11) continue;
          if (Math.abs(rel.dot(right) - footS) > 0.05) continue;
          if (Math.abs(rel.dot(forward)) > 0.055) continue;
          heights.push(rel.dot(spineDir));
        }
        if (heights.length < 12) return null;
        return { top: Math.min(0.07, Math.max(-0.01, quantileOf(heights, 0.85))) };
      }

      // Spine seam seat: measured back-surface extent near the centreline
      // along Spine01->Spine, so the seam strip sits on the back instead of
      // inside it (REFILL-7: the fixed torsoDepth*0.52 offset buried the
      // seam 13-188mm deep on all 15 — spine joints sit forward in the
      // torso and torsoWidth hits its floor, so the formula offset never
      // reaches the surface; TURTLE/GHOST showed only a poke-through
      // sliver). The surface slope between the upper/lower bins tilts the
      // strip to follow the back curve.
      function spineSeat() {
        var s = seg('Spine01', 'Spine');
        // Spine01-dominant verts only: the seam is rigid to Spine01, so the
        // measured surface must track that bone — torso-wide sampling picked
        // armor-ridge/cape surfaces that recede from the spine in idle and
        // left the strip floating (Vanguard/Harvester side frames,
        // REFILL-7). Falls back to torso-wide verts, then the formula.
        var verts = [];
        var tmpV = V();
        rootObj.traverse(function (o) {
          if (!o.isSkinnedMesh || !o.skeleton || !o.geometry || !o.getVertexPosition) return;
          if (o.skeleton.update) o.skeleton.update();
          var posAttr = o.geometry.attributes && o.geometry.attributes.position;
          var skinIndex = o.geometry.attributes && o.geometry.attributes.skinIndex;
          var skinWeight = o.geometry.attributes && o.geometry.attributes.skinWeight;
          if (!posAttr || !skinIndex || !skinWeight) return;
          var names = (o.skeleton.bones || []).map(function (b) { return b && b.name; });
          var comp = function (attr, i, c) { return c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i); };
          for (var i = 0; i < posAttr.count; i++) {
            var w = 0;
            for (var c = 0; c < 4; c++) if (names[Math.round(comp(skinIndex, i, c))] === 'Spine01') w += comp(skinWeight, i, c);
            if (w < 0.25) continue;
            o.getVertexPosition(i, tmpV);
            tmpV.applyMatrix4(o.matrixWorld);
            verts.push(tmpV.clone());
          }
        });
        function seatFrom(vlist) {
          var samples = [];
          for (var i = 0; i < vlist.length; i++) {
            var rel = vlist[i].clone().sub(s.a);
            var t = rel.dot(s.dir) / s.len;
            if (t < -0.1 || t > 1.1) continue;
            var off = rel.addScaledVector(s.dir, -t * s.len);
            var back = -off.dot(forward);
            if (back < -0.02) continue;
            samples.push({ t: t, back: back, r: off.dot(right) });
          }
          function surfAt(t, halfRight) {
            var near = samples.filter(function (p) { return Math.abs(p.t - t) <= 0.18 && Math.abs(p.r) <= halfRight; });
            if (near.length < 6) return null;
            return quantileOf(near.map(function (p) { return p.back; }), 0.97);
          }
          var sTop = surfAt(0.2, 0.025), sMid = surfAt(0.5, 0.025), sBot = surfAt(0.8, 0.025);
          var have = [sTop, sMid, sBot].filter(function (v) { return v != null; });
          if (have.length < 2) {
            sTop = surfAt(0.2, 0.05); sMid = surfAt(0.5, 0.05); sBot = surfAt(0.8, 0.05);
            have = [sTop, sMid, sBot].filter(function (v) { return v != null; });
            if (have.length < 2) return null;
          }
          var offMid = sMid != null ? sMid : (sTop + sBot) / 2;
          // 3mm inset + 0.19 cap: bind-measured surfaces recede a few mm in
          // idle (Vanguard armor), and cape surfaces beyond body depth stay
          // garment-occluded instead of carrying a floating strip. The bin
          // surfaces ride along so the strip geometry can bend to the back
          // curve (a straight strip floats at the ends of convex backs).
          return { off: Math.min(0.19, Math.max(0.03, offMid - 0.003)), sTop: sTop, sMid: sMid, sBot: sBot };
        }
        var seat = verts.length >= 40 ? seatFrom(verts) : null;
        if (!seat) seat = seatFrom(collectVerts(['Hips', 'Spine', 'Spine01', 'Spine02', 'neck']));
        return seat;
      }

      var chest = pos.Spine.clone().addScaledVector(spineDir, pos.Spine.distanceTo(pos.neck) * 0.18);
      plate('chest-core-back', 'Spine', chest.clone().addScaledVector(forward, torsoDepth * 0.5), torsoWidth * 0.13 * k, 1, 1.35, 0.3, trimMat);
      var coreGeo = profile.core === 'orb' ? new THREE.SphereGeometry(torsoWidth * 0.085 * k, 20, 14) : new THREE.OctahedronGeometry(torsoWidth * 0.095 * k, 0);
      var core = new THREE.Mesh(coreGeo, coreMat);
      core.position.copy(chest).addScaledVector(forward, torsoDepth * 0.56);
      core.quaternion.copy(basisQ);
      core.scale.set(1, profile.core === 'blade' ? 1.7 : 1.35, 0.38);
      attach('chest-core', 'Spine', core);

      // Collar ring sized to the measured neck section (REFILL-6: the fixed
      // torsoWidth radius floated on slim necks and buried on thick ones).
      var collarFit = sectionFit(
        pos.neck.clone().addScaledVector(spineDir, -0.05),
        pos.neck.clone().addScaledVector(spineDir, 0.05),
        0.35, ['neck', 'Head', 'Spine02'], 0.09, 1.0);
      var collarRadius = torsoWidth * 0.21 * k;
      var collarGeo = new THREE.TorusGeometry(collarRadius, 0.006, 10, 32);
      collarGeo.rotateX(Math.PI / 2);
      var collar = new THREE.Mesh(collarGeo, seamMat);
      collar.position.copy(pos.neck).addScaledVector(spineDir, -0.015);
      if (collarFit) {
        var cFront = Math.min(0.085, Math.max(0.02, collarFit.front - 0.002));
        var cSide = Math.min(0.085, Math.max(0.02, collarFit.side - 0.002));
        var cBase = Math.max(cFront, cSide);
        collar.geometry.dispose();
        collar.geometry = new THREE.TorusGeometry(cBase, 0.006, 10, 32);
        collar.geometry.rotateX(Math.PI / 2);
        collar.position.add(collarFit.center);
        var cxAxis = collarFit.sAxis.clone().addScaledVector(spineDir, -collarFit.sAxis.dot(spineDir)).normalize();
        var czAxis = V().crossVectors(cxAxis, spineDir).normalize();
        collar.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(cxAxis, spineDir.clone(), czAxis));
        collar.scale.set(cSide / cBase, 1, cFront / cBase);
      } else {
        collar.quaternion.setFromUnitVectors(V(0, 1, 0), spineDir);
      }
      attach('collar-seam', 'neck', collar);

      var spineSeg = seg('Spine01', 'Spine');
      var spSeat = spineSeat();
      var spineGeo = new THREE.BoxGeometry(0.012, spineSeg.len * 0.85, 0.004, 1, 8, 1);
      if (spSeat) {
        // Bend the strip to the measured back profile: local +Y is up
        // (toward Spine01, segment t->0), local +Z is forward, so a deeper
        // surface bin displaces its vertices toward -Z.
        var prof = [];
        if (spSeat.sTop != null) prof.push({ t: 0.2, v: spSeat.sTop });
        if (spSeat.sMid != null) prof.push({ t: 0.5, v: spSeat.sMid });
        if (spSeat.sBot != null) prof.push({ t: 0.8, v: spSeat.sBot });
        var offMidRaw = spSeat.sMid != null ? spSeat.sMid : (spSeat.sTop + spSeat.sBot) / 2;
        function surfProfile(t) {
          if (t <= prof[0].t) return prof[0].v;
          for (var pi = 1; pi < prof.length; pi++) {
            if (t <= prof[pi].t) {
              var f = (t - prof[pi - 1].t) / (prof[pi].t - prof[pi - 1].t);
              return prof[pi - 1].v + (prof[pi].v - prof[pi - 1].v) * f;
            }
          }
          return prof[prof.length - 1].v;
        }
        var gpos = spineGeo.attributes.position;
        for (var gi = 0; gi < gpos.count; gi++) {
          var gt = 0.5 - gpos.getY(gi) / spineSeg.len;
          var dz = -(surfProfile(gt) - offMidRaw);
          dz = Math.max(-0.05, Math.min(0.05, dz));
          gpos.setZ(gi, gpos.getZ(gi) + dz);
        }
        spineGeo.computeVertexNormals();
      }
      var spineSeam = new THREE.Mesh(spineGeo, seamMat);
      if (spSeat) {
        spineSeam.position.copy(spineSeg.at(0.5)).addScaledVector(forward, -spSeat.off);
      } else {
        spineSeam.position.copy(spineSeg.at(0.5)).addScaledVector(forward, -torsoDepth * 0.52);
      }
      spineSeam.quaternion.copy(basisQ);
      attach('spine-seam', 'Spine01', spineSeam);

      ['Left', 'Right'].forEach(function (side) {
        var out = side === 'Left' ? -1 : 1;
        // Shoulder plate seated on the measured deltoid surface, tilted down
        // the shoulder slope (REFILL-6: flat tiles floated above slim shoulders).
        var shoulderPos = pos[side + 'Arm'].clone().addScaledVector(right, out * torsoWidth * 0.05).addScaledVector(spineDir, 0.015);
        var shoulderQuat = basisQ;
        var sSeat = shoulderSeat(side, out);
        if (sSeat) {
          shoulderPos = pos[side + 'Arm'].clone().addScaledVector(right, out * torsoWidth * 0.05)
            .addScaledVector(spineDir, sSeat.top - 0.055 * k * 0.38 * 0.45);
          shoulderQuat = new THREE.Quaternion().setFromAxisAngle(forward, -out * 0.30).multiply(basisQ);
        }
        plate(side.toLowerCase() + '-shoulder-plate', side + 'Arm',
          shoulderPos, 0.055 * k, 1.25, 0.38, 0.72, trimMat, shoulderQuat);
        // Upperarm band on the measured arm section (REFILL-6: the fixed
        // radiusK ring hovered off-centre; forearm bands hug and stay as-is).
        var upperSeg = seg(side + 'Arm', side + 'ForeArm');
        var upperFit = sectionFit(pos[side + 'Arm'], pos[side + 'ForeArm'], 0.24,
          [side + 'Arm', side + 'ForeArm'], upperSeg.len * 0.30 * k, 0.96);
        if (upperFit) {
          band(side.toLowerCase() + '-upperarm-band', side + 'Arm', upperSeg, 0.24, 0.19, {
            radius: Math.max(upperFit.front, upperFit.side),
            ellipse: upperFit
          });
        } else {
          band(side.toLowerCase() + '-upperarm-band', side + 'Arm', upperSeg, 0.24, 0.19);
        }
        var fore = seg(side + 'ForeArm', side + 'Hand');
        band(side.toLowerCase() + '-forearm-band-a', side + 'ForeArm', fore, 0.18, 0.17);
        band(side.toLowerCase() + '-forearm-band-b', side + 'ForeArm', fore, 0.74, 0.155);
        seam(side.toLowerCase() + '-forearm-seam', side + 'ForeArm', fore, 0.17);
        // Hip plate seated on the measured hip surface (REFILL-6: stance-scaled
        // offset floated plates as fins off slim hips).
        var hipPos = pos.Hips.clone().addScaledVector(right, out * hipWidth * 0.58);
        var hSeat = hipSeat(side, out);
        if (hSeat) {
          hipPos = pos.Hips.clone()
            .addScaledVector(right, out * (hSeat.extent - 0.05 * k * 1.1 * 0.45))
            .addScaledVector(forward, hSeat.fCentre);
        }
        plate(side.toLowerCase() + '-hip-plate', 'Hips',
          hipPos, 0.05 * k, 1.1, 0.5, 0.55, trimMat);
        var shin = seg(side + 'Leg', side + 'Foot');
        var shinFit = measureShinFit(side);
        var shinSectionA = shinFit.sectionAt(0.21);
        var shinSectionB = shinFit.sectionAt(0.72);
        var shinSectionMid = shinFit.sectionAt(0.46);
        // Surface axis, not joint line: under a bent knee/ankle the Leg->Foot joint
        // line tilts away from the visible shin axis and bands read tilted/floating
        // (SHADDAI after8–12). Orient each band on its LOCAL surface axis (upper band
        // through the A and mid section centres, lower through mid and B): the shin
        // centreline bends sharply below the knee, so the long A->B axis left the
        // upper band plane oblique to the local shin and its back arc lifted off in
        // close view (2026-12-02 REFILL-3). Fall back to the A->B axis, then to the
        // joint segment, when a section is missing.
        var shinAxis = shin, shinAxisB = shin;
        var ellipseA = shinSectionA, ellipseB = shinSectionB;
        function localAxis(fromSec, toSec, tFrom, tTo) {
          if (!fromSec || !toSec) return null;
          var d = toSec.center3D.clone().sub(fromSec.center3D);
          var l = d.length();
          if (l <= 0.02) return null;
          d.normalize();
          var c0 = fromSec.center3D.clone();
          return {
            len: shin.len, dir: d,
            at: function (t) { return c0.clone().addScaledVector(d, l * (t - tFrom) / (tTo - tFrom)); }
          };
        }
        if (shinSectionA && shinSectionB) {
          var axisAB = localAxis(shinSectionA, shinSectionB, 0.21, 0.72);
          if (axisAB) {
            shinAxis = localAxis(shinSectionA, shinSectionMid, 0.21, 0.46) || axisAB;
            shinAxisB = localAxis(shinSectionMid, shinSectionB, 0.46, 0.72) || axisAB;
            ellipseA = Object.assign({}, shinSectionA, { center: null });
            ellipseB = Object.assign({}, shinSectionB, { center: null });
          }
        }
        var armored = profile.trimStyle === 'armored';
        band(side.toLowerCase() + '-shin-band-a', side + 'Leg', shinAxis, 0.21, 0.13, {
          radius: shinSectionA ? Math.max(shinSectionA.front, shinSectionA.side) : shin.len * 0.13 * k,
          ellipse: ellipseA,
          material: armored ? strapMat : seamMat,
          tubeK: 0.1
        });
        band(side.toLowerCase() + '-shin-band-b', side + 'Leg', shinAxisB, 0.72, 0.115, {
          radius: shinSectionB ? Math.max(shinSectionB.front, shinSectionB.side) : shin.len * 0.115 * k,
          ellipse: ellipseB,
          material: armored ? strapMat : seamMat,
          tubeK: 0.1
        });
        seam(side.toLowerCase() + '-shin-seam', side + 'Leg', shin, 0.13, {
          offset: shinSectionMid ? shinSectionMid.frontSurface - 0.001 : shin.len * 0.13 * k * 0.92,
          lateral: shinSectionMid ? shinSectionMid.centerS : 0,
          lengthK: armored ? 0.34 : 0.44
        });
      });
    }

    var after = inspect(rootObj);
    var stats = {
      ok: missingBones.length === 0 && after.bones === 24 && trimPieces === detailPlan(profile.id).length,
      id: profile.id, version: VERSION, bones: after.bones,
      skinnedMeshes: after.skinnedMeshes, materialsPolished: materialsPolished,
      selfEmissionRemoved: selfEmissionRemoved, selfEmittingMaterials: after.selfEmittingMaterials,
      trimPieces: trimPieces, missingBones: missingBones
    };
    rootObj.userData = rootObj.userData || {};
    rootObj.userData.shdCharacterDetail = stats;
    return stats;
  }

  function install(THREE, GLTFLoader) {
    if (!THREE || !GLTFLoader || GLTFLoader.prototype.__shdCharacterDetail) return false;
    if (root.location && /[?&]chardetail=0\b/.test(root.location.search || '')) return false;
    var orig = GLTFLoader.prototype.load;
    GLTFLoader.prototype.load = function (url, onLoad, onProgress, onError) {
      var id = characterForUrl(url);
      if (!id) return orig.call(this, url, onLoad, onProgress, onError);
      return orig.call(this, url, function (g) {
        try {
          var st = apply(THREE, g.scene, id);
          g.userData = g.userData || {};
          g.userData.characterDetail = st;
          g.userData.characterDetailClips = g.animations ? g.animations.length : 0;
        } catch (e) {
          if (root.console) console.warn('[character-detail]', e && e.message);
        }
        if (onLoad) onLoad(g);
      }, onProgress, onError);
    };
    GLTFLoader.prototype.__shdCharacterDetail = true;
    return true;
  }

  var API = {
    VERSION: VERSION, BONES: BONES.slice(), CLIPS: CLIPS.slice(),
    CHARACTERS: CHARACTERS, COUNCIL: CHARACTERS.filter(function (c) { return c.group === 'council'; }),
    ARCHETYPES: CHARACTERS.filter(function (c) { return c.group === 'forge'; }),
    characterForUrl: characterForUrl, profileFor: profileFor,
    detailPlan: detailPlan, inspect: inspect, apply: apply, install: install
  };
  if (root) root.WorldCharacterDetail = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
