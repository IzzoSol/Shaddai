// world-visual-detail.js — combined detail layer (original).
// Mixes the realm's own systems into one visual-detail seam:
//   - Gaussian splat bursts + assets (world-splats / world-splat-fx)
//   - sacred-geometry line work sampled from world-attack-fx pattern specs
//   - slice-stacked trim: stacked horizontal slabs with three-tone shading,
//     the SliceStack idea rebuilt as instanced THREE geometry
//   - per-tier budgets so phone tiers stay inside the splat governor caps
// Visual only: never touches combat timing, damage or balance. Pure builders
// run under Node for tests; the THREE layer is created with explicit deps.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WorldVisualDetail = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BUDGETS = {
    phone:   { fxCap: 2200, burstCount: 44, motes: 8,  trimSegments: 18, assetSplats: 2600 },
    tablet:  { fxCap: 3200, burstCount: 56, motes: 12, trimSegments: 24, assetSplats: 3800 },
    desktop: { fxCap: 4500, burstCount: 64, motes: 14, trimSegments: 30, assetSplats: 5200 },
    ultra:   { fxCap: 7000, burstCount: 84, motes: 20, trimSegments: 40, assetSplats: 8000 },
  };
  function detailBudget(tier) { return BUDGETS[tier] || BUDGETS.desktop; }

  function seededRand(seed) {
    let s = seed || 424243;
    return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  }

  // Quaternion rotating +Y onto a direction (for facet streaks).
  function quatAlignY(vx, vy, vz) {
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-6) return [0, 0, 0, 1];
    const x = vx / len, y = vy / len, z = vz / len;
    if (y < -0.9999) return [1, 0, 0, 0];
    // axis = cross((0,1,0), dir) = (z, 0, -x); w = 1 + y
    let qx = z, qy = 0, qz = -x, qw = 1 + y;
    const n = Math.hypot(qx, qy, qz, qw) || 1;
    return [qx / n, qy / n, qz / n, qw / n];
  }

  // Detail world-asset cloud: anisotropic crystal facets (elongated splats
  // aligned to each spire's lean), a bright inner core, sparkle points, a
  // flattened ground-glow disc and an orbiting mote ring. Deterministic.
  function makeDetailAssetCloud(Splats, opts) {
    opts = opts || {};
    const budget = detailBudget(opts.tier || 'desktop');
    const N = opts.count || budget.assetSplats;
    const cloud = Splats.makeCloud(N);
    const rnd = seededRand(opts.seed || 99);
    let i = 0;
    const put = (x, y, z, sv, quat, r, g, b, a) => {
      if (i >= N) return;
      cloud.positions.set([x, y, z], i * 3);
      cloud.scales.set(sv, i * 3);
      cloud.rotations.set(quat, i * 4);
      cloud.colors.set([r, g, b, a], i * 4);
      i++;
    };
    const spires = opts.spires || [
      { x: 0, z: 0, h: 2.3, lean: 0.06, tint: [0.45, 0.9, 0.95] },
      { x: -0.95, z: 0.15, h: 1.35, lean: -0.16, tint: [0.65, 0.5, 1] },
      { x: 1.0, z: -0.1, h: 1.55, lean: 0.14, tint: [0.4, 0.95, 0.6] },
      { x: -0.45, z: -0.35, h: 0.85, lean: -0.08, tint: [0.65, 0.5, 1] },
      { x: 0.55, z: 0.4, h: 0.75, lean: 0.1, tint: [0.45, 0.9, 0.95] },
    ];
    const groundShare = Math.floor(N * 0.16), moteShare = Math.floor(N * 0.06), sparkShare = Math.floor(N * 0.08);
    const spireBudget = N - groundShare - moteShare - sparkShare;
    for (const sp of spires) {
      const n = Math.floor(spireBudget * (sp.h / 6.8));
      const q = quatAlignY(sp.lean, 1, sp.lean * 0.4);
      for (let k = 0; k < n; k++) {
        const t = Math.pow(rnd(), 0.55);
        const rad = 0.3 * (1 - t * 0.88) * Math.sqrt(rnd());
        const a = rnd() * Math.PI * 2;
        const core = rad < 0.09;
        const glow = (core ? 0.95 : 0.5) + t * 0.5;
        const thin = 0.014 + rnd() * 0.016;
        put(sp.x + Math.cos(a) * rad + sp.lean * t * sp.h, t * sp.h - 0.62, sp.z + Math.sin(a) * rad,
          [thin, 0.07 + rnd() * 0.1, thin], q,
          sp.tint[0] * glow, sp.tint[1] * glow, sp.tint[2] * glow, core ? 0.95 : 0.6 + rnd() * 0.35);
      }
    }
    // sparkle points on spire surfaces
    for (let k = 0; k < sparkShare; k++) {
      const sp = spires[Math.floor(rnd() * spires.length)];
      const t = rnd(), a = rnd() * Math.PI * 2, rad = 0.3 * (1 - t * 0.88);
      put(sp.x + Math.cos(a) * rad + sp.lean * t * sp.h, t * sp.h - 0.62, sp.z + Math.sin(a) * rad,
        [0.012, 0.012, 0.012], [0, 0, 0, 1], 1, 0.97, 0.85, 0.95);
    }
    // ground glow: flattened splats in a disc + gold ring
    for (let k = 0; k < groundShare; k++) {
      const ring = k % 3 === 0;
      const a = rnd() * Math.PI * 2;
      const r = ring ? 1.55 + (rnd() - 0.5) * 0.1 : Math.sqrt(rnd()) * 1.5;
      put(Math.cos(a) * r, -0.63, Math.sin(a) * r, [0.09 + rnd() * 0.06, 0.012, 0.09 + rnd() * 0.06], [0, 0, 0, 1],
        ring ? 1 : 0.35, ring ? 0.8 : 0.75, ring ? 0.35 : 0.85, ring ? 0.85 : 0.35);
    }
    // orbiting motes
    for (let k = 0; k < moteShare; k++) {
      const a = rnd() * Math.PI * 2, r = 1.1 + rnd() * 0.7;
      put(Math.cos(a) * r, -0.2 + rnd() * 1.6, Math.sin(a) * r, [0.016, 0.016, 0.016], [0, 0, 0, 1], 0.85, 0.95, 1, 0.8);
    }
    while (i < N) put(0, -5, 0, [0.01, 0.01, 0.01], [0, 0, 0, 1], 0, 0, 0, 0);
    return cloud;
  }

  function assetStats(cloud) {
    let alive = 0, maxRatio = 1, aniso = 0;
    for (let i = 0; i < cloud.count; i++) {
      if (cloud.colors[i * 4 + 3] <= 0) continue;
      alive++;
      const sx = cloud.scales[i * 3], sy = cloud.scales[i * 3 + 1], sz = cloud.scales[i * 3 + 2];
      const ratio = Math.max(sx, sy, sz) / Math.max(1e-6, Math.min(sx, sy, sz));
      if (ratio > maxRatio) maxRatio = ratio;
      if (ratio > 2) aniso++;
    }
    return { alive, maxRatio, aniso };
  }

  // Slice-stacked trim spec: horizontal slab rings, three tones (top/side/
  // shade), shrinking as they rise — the SliceStack read in THREE geometry.
  function sliceStackTrimSpec(opts) {
    opts = opts || {};
    const segments = opts.segments || 30;
    const radius = opts.radius || 1.2;
    const layers = opts.layers || 3;
    const out = [];
    for (let l = 0; l < layers; l++) {
      out.push({
        radius: radius * (1 - l * 0.16),
        y: l * 0.09,
        count: segments,
        slab: [0.22, 0.045, 0.09],
        tone: l === layers - 1 ? 'top' : (l === 0 ? 'shade' : 'side'),
      });
    }
    return out;
  }

  // Build THREE line geometry from an attack-fx sacred pattern spec.
  function patternLineGeometry(THREE, spec, radius) {
    const pos = [];
    const seg = (x1, y1, z1, x2, y2, z2) => pos.push(x1 * radius, y1, z1 * radius, x2 * radius, y2, z2 * radius);
    for (const c of spec.circles || []) {
      const n = 36, len = c.length == null ? Math.PI * 2 : c.length, start = c.start || 0;
      for (let i = 0; i < n; i++) {
        const a1 = start + (i / n) * len, a2 = start + ((i + 1) / n) * len;
        seg(c.x + Math.cos(a1) * c.r, c.y || 0, c.z + Math.sin(a1) * c.r, c.x + Math.cos(a2) * c.r, c.y || 0, c.z + Math.sin(a2) * c.r);
      }
    }
    for (const s of spec.segments || []) seg(s.x1, s.y1 || 0, s.z1, s.x2, s.y2 || 0, s.z2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    return geo;
  }

  const TONES = { top: 0xffe9a8, side: 0xd8a83c, shade: 0x8a6420 };

  function createVisualDetailLayer(opts) {
    opts = opts || {};
    const THREE = opts.THREE, scene = opts.scene;
    const Splats = opts.Splats, SplatFx = opts.SplatFx, AttackFx = opts.AttackFx;
    if (!THREE || !scene || !Splats || !SplatFx) throw new Error('WorldVisualDetail: THREE, scene, Splats, SplatFx required');
    const tier = opts.tier || 'desktop';
    const budget = detailBudget(tier);
    const fx = SplatFx.createFx(budget.fxCap);
    const fxMesh = Splats.buildSplatMesh(THREE, fx.cloud, { tier, renderOrder: 48 });
    scene.add(fxMesh.mesh);
    const bursts = [];
    const assets = [];
    let spawned = 0;

    function buildTrim(radius, colorHex) {
      const spec = sliceStackTrimSpec({ segments: budget.trimSegments, radius });
      const total = spec.reduce((s, l) => s + l.count, 0);
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const mesh = new THREE.InstancedMesh(geo, mat, total);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      const base = new THREE.Color(colorHex);
      let idx = 0;
      for (const l of spec) {
        const tone = new THREE.Color(TONES[l.tone]).lerp(base, 0.35);
        for (let i = 0; i < l.count; i++) {
          const a = (i / l.count) * Math.PI * 2;
          e.set(0, -a, 0); q.setFromEuler(e);
          v.set(Math.cos(a) * l.radius, l.y, Math.sin(a) * l.radius);
          sc.set(l.slab[0], l.slab[1], l.slab[2]);
          m.compose(v, q, sc);
          mesh.setMatrixAt(idx, m);
          mesh.setColorAt(idx, tone);
          idx++;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.renderOrder = 47;
      return mesh;
    }

    function spawnBurst(pos, element, kill, o) {
      o = o || {};
      const scale = o.scale || 1;
      const elKey = AttackFx ? AttackFx.elementFor(element) : (element || 'blade');
      const el = AttackFx ? AttackFx.ELEMENTS[elKey] : { color: 0xffffff, glow: 0xffe9a8 };
      if (kill) fx.spawnDetailKillBurst(pos, elKey, { scale });
      else fx.spawnDetailBurst(pos, elKey, { count: budget.burstCount, motes: budget.motes, scale });
      const group = new THREE.Group();
      group.position.set(pos[0], pos[1] - 0.55 * scale, pos[2]);
      let line = null;
      if (AttackFx) {
        const spec = AttackFx.sacredPatternSpec(elKey);
        const geo = patternLineGeometry(THREE, spec, (kill ? 1.5 : 1.05) * scale);
        const mat = new THREE.LineBasicMaterial({ color: el.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        line = new THREE.LineSegments(geo, mat);
        line.renderOrder = 49;
        line.frustumCulled = false;
        group.add(line);
      }
      const trim = buildTrim((kill ? 1.35 : 0.95) * scale, el.color);
      group.add(trim);
      scene.add(group);
      bursts.push({ group, line, trim, t: 0, life: kill ? 0.85 : 0.65, scale });
      spawned++;
      return spawned;
    }

    function addAsset(pos, o) {
      o = o || {};
      const cloud = makeDetailAssetCloud(Splats, { tier, seed: o.seed, spires: o.spires });
      const built = Splats.buildSplatMesh(THREE, cloud, { tier, renderOrder: 12 });
      const aScale = o.scale || 1;
      built.mesh.scale.setScalar(aScale);
      built.mesh.position.set(pos[0], pos[1], pos[2]);
      scene.add(built.mesh);
      const trim = buildTrim(1.7 * aScale, 0xd8a83c);
      trim.material.opacity = 0.55;
      trim.position.set(pos[0], pos[1] - 0.66 * aScale, pos[2]);
      scene.add(trim);
      const handle = { built, trim, spin: o.spin === undefined ? 0.05 : o.spin };
      assets.push(handle);
      return handle;
    }

    function update(dt, camera, size) {
      dt = Math.max(0, +dt || 0);
      fx.update(dt);
      if (camera) fxMesh.updateSort(camera, size);
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.t += dt;
        const t01 = Math.min(1, b.t / b.life);
        const pop = 1 + Math.sin(Math.min(1, t01 * 1.6) * Math.PI * 0.5) * 0.22;
        b.group.scale.setScalar(pop);
        b.group.rotation.y += dt * 1.6;
        const fade = t01 < 0.18 ? t01 / 0.18 : 1 - (t01 - 0.18) / 0.82;
        if (b.line) b.line.material.opacity = Math.max(0, fade) * 0.95;
        b.trim.material.opacity = Math.max(0, fade) * 0.8;
        if (t01 >= 1) {
          scene.remove(b.group);
          if (b.line) { b.line.geometry.dispose(); b.line.material.dispose(); }
          b.trim.geometry.dispose(); b.trim.material.dispose();
          bursts.splice(i, 1);
        }
      }
      for (const a of assets) {
        if (a.spin) a.built.mesh.rotation.y += dt * a.spin;
        if (camera) a.built.updateSort(camera, size);
      }
    }

    function stats() {
      return { spawned, bursts: bursts.length, fxAlive: fx.aliveCount(), fxDraw: fxMesh.stats().draw, assets: assets.length, tier };
    }

    function dispose() {
      scene.remove(fxMesh.mesh);
      for (const b of bursts) scene.remove(b.group);
      bursts.length = 0;
      for (const a of assets) { scene.remove(a.built.mesh); scene.remove(a.trim); }
      assets.length = 0;
    }

    return { spawnHit: (pos, el, o) => spawnBurst(pos, el, false, o), spawnKill: (pos, el, o) => spawnBurst(pos, el, true, o), addAsset, update, stats, dispose, fx };
  }

  return { BUDGETS, detailBudget, makeDetailAssetCloud, assetStats, sliceStackTrimSpec, patternLineGeometry, quatAlignY, createVisualDetailLayer };
});
