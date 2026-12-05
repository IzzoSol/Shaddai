// world-splat-fx.js — layered combat bursts built on the splat core (original).
// Detail model: every burst is built from four cooperating layers — a hot
// core, a soft volumetric shell, anisotropic streak splats stretched along
// their velocity, and sacred-geometry trace splats sampled from star/seed/
// golden-ring patterns — each with its own motion, growth and fade, plus a
// per-element motion profile (rise, swirl, drag). Pure simulation parts run
// under Node for tests; rendering uses WorldSplats.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./world-splats.js'));
  else root.WorldSplatFx = factory(root.WorldSplats);
})(typeof self !== 'undefined' ? self : this, function (Splats) {
  'use strict';
  // Element palettes match the realm attack-fx element set.
  const PALETTES = {
    fire:   [[1, 0.45, 0.1], [1, 0.75, 0.25], [0.85, 0.2, 0.05]],
    ice:    [[0.55, 0.85, 1], [0.8, 0.95, 1], [0.35, 0.6, 0.95]],
    wind:   [[0.6, 1, 0.85], [0.85, 1, 0.95], [0.4, 0.9, 0.7]],
    nature: [[0.45, 0.95, 0.4], [0.75, 1, 0.55], [0.25, 0.7, 0.3]],
    sun:    [[1, 0.85, 0.3], [1, 0.95, 0.6], [0.95, 0.65, 0.15]],
    void:   [[0.65, 0.4, 1], [0.85, 0.6, 1], [0.4, 0.2, 0.8]],
    water:  [[0.3, 0.65, 1], [0.55, 0.85, 1], [0.15, 0.45, 0.9]],
    blade:  [[0.9, 0.95, 1], [0.7, 0.85, 1], [0.55, 0.65, 0.85]],
  };
  const GOLD = [1, 0.8, 0.35];
  const WHITE = [1, 0.98, 0.92];
  // Layer ids: 0 core, 1 shell, 2 streak, 3 geometry, 4 mote.
  const LAYER = { CORE: 0, SHELL: 1, STREAK: 2, GEOMETRY: 3, MOTE: 4 };
  // Per-element motion: rise (m/s^2 lift), swirl (tangential strength around
  // the burst centre), drag (1/s velocity decay). Visual only.
  const PROFILES = {
    fire:   { rise: 1.5, swirl: 0.5, drag: 1.6 },
    ice:    { rise: -0.4, swirl: 0.15, drag: 1.1 },
    wind:   { rise: 0.7, swirl: 2.2, drag: 1.3 },
    nature: { rise: 0.9, swirl: 0.8, drag: 1.8 },
    sun:    { rise: 1.1, swirl: 0.4, drag: 1.4 },
    void:   { rise: 0.2, swirl: -1.6, drag: 1.2 },
    water:  { rise: -1.2, swirl: 0.3, drag: 1.0 },
    blade:  { rise: 0.1, swirl: 0.2, drag: 0.7 },
  };
  const PHI = (1 + Math.sqrt(5)) / 2;

  // Quaternion rotating +X onto the given direction (for streak anisotropy).
  function quatAlignX(vx, vy, vz) {
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-6) return [0, 0, 0, 1];
    const x = vx / len, y = vy / len, z = vz / len;
    const d = x; // dot with (1,0,0)
    if (d < -0.9999) return [0, 1, 0, 0];
    // axis = cross((1,0,0), dir) = (0,-z,y); w = 1+d
    let qx = 0, qy = -z, qz = y, qw = 1 + d;
    const n = Math.hypot(qx, qy, qz, qw) || 1;
    return [qx / n, qy / n, qz / n, qw / n];
  }

  // Sacred-geometry trace sampler: returns points on star polygons, golden
  // rings and seed-of-life circles (unit radius, XZ plane, y up), each with
  // a tangent direction so trace splats can stretch along the figure.
  function sampleSacredGeometry(element, radius) {
    const pts = [];
    const R = radius || 1;
    const push = (x, z, tx, tz, gold) => pts.push({ x: x * R, z: z * R, tx, tz, gold: !!gold });
    const ring = (r, n, goldEvery) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        push(Math.cos(a) * r, Math.sin(a) * r, -Math.sin(a), Math.cos(a), goldEvery && i % goldEvery === 0);
      }
    };
    const star = (points, step, r, per) => {
      const verts = [];
      for (let v = 0; v < points; v++) { const a = (v / points) * Math.PI * 2 - Math.PI / 2; verts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      for (let v = 0; v < points; v++) {
        const A = verts[v], B = verts[(v + step) % points];
        const tx = B[0] - A[0], tz = B[1] - A[1];
        for (let s = 0; s < per; s++) { const t = s / per; push(A[0] + tx * t, A[1] + tz * t, tx, tz, s === 0); }
      }
    };
    const seed = () => {
      ring(0.5, 14, 7);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5;
        for (let k = 0; k < 8; k++) { const b = (k / 8) * Math.PI * 2; push(cx + Math.cos(b) * 0.5, cz + Math.sin(b) * 0.5, -Math.sin(b), Math.cos(b), k === 0); }
      }
      ring(1, 20, 5);
    };
    switch (element) {
      case 'nature': seed(); ring(1 / (PHI * PHI * PHI), 10, 5); break;
      case 'wind': case 'water': seed(); ring(1 / PHI, 16, 4); break;
      case 'fire': star(8, 3, 0.74, 4); ring(1, 20, 5); ring(1 / PHI, 14, 7); break;
      case 'ice': star(6, 2, 0.86, 4); star(6, 2, 0.42, 3); ring(1, 20, 5); break;
      case 'void': ring(1, 20, 5); ring(0.78, 16, 4); ring(0.56, 12, 3); ring(0.34, 10, 5); break;
      case 'sun': star(6, 2, 0.74, 5); ring(1, 20, 5); ring(1 / PHI, 14, 7); ring(0.18, 8, 4); break;
      default: star(8, 3, 0.78, 4); ring(1, 20, 5); ring(1 / PHI, 14, 7); break; // blade
    }
    return pts;
  }

  function createFx(maxSplats) {
    const cap = maxSplats || 4000;
    const cloud = Splats.makeCloud(cap);
    const vel = new Float32Array(cap * 3);
    const centre = new Float32Array(cap * 3);
    const life = new Float32Array(cap);     // remaining
    const life0 = new Float32Array(cap);    // initial
    const baseScale = new Float32Array(cap * 3);
    const baseAlpha = new Float32Array(cap);
    const layer = new Uint8Array(cap);
    const rise = new Float32Array(cap), swirl = new Float32Array(cap), dragK = new Float32Array(cap);
    let cursor = 0, alive = 0;
    let seed = 1234567;
    const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

    function spawnOne(o) {
      const i = cursor; cursor = (cursor + 1) % cap;
      if (life[i] <= 0) alive++;
      cloud.positions.set([o.x, o.y, o.z], i * 3);
      vel.set([o.vx || 0, o.vy || 0, o.vz || 0], i * 3);
      centre.set([o.cx !== undefined ? o.cx : o.x, o.cy !== undefined ? o.cy : o.y, o.cz !== undefined ? o.cz : o.z], i * 3);
      const sv = o.scaleVec || [o.scale, o.scale, o.scale];
      cloud.scales.set(sv, i * 3);
      baseScale.set(sv, i * 3);
      cloud.rotations.set(o.quat || [0, 0, 0, 1], i * 4);
      cloud.colors.set([o.rgb[0], o.rgb[1], o.rgb[2], o.alpha], i * 4);
      baseAlpha[i] = o.alpha;
      layer[i] = o.layer || 0;
      const prof = PROFILES[o.element] || PROFILES.blade;
      rise[i] = prof.rise; swirl[i] = prof.swirl; dragK[i] = prof.drag;
      life[i] = o.lifeSec; life0[i] = o.lifeSec;
    }

    // Layered impact burst: core flash + volumetric shell + velocity streaks.
    function spawnHitBurst(pos, element, opts) {
      opts = opts || {};
      const pal = PALETTES[element] || PALETTES.blade;
      const n = opts.count || 26;
      const speed = opts.speed || 1.6;
      const sizeMul = opts.sizeMul || 1;
      const nCore = Math.max(2, Math.round(n * 0.3));
      const nShell = Math.max(2, Math.round(n * 0.4));
      for (let k = 0; k < n; k++) {
        const th = rand() * Math.PI * 2, ph = Math.acos(2 * rand() - 1);
        const dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
        if (k < nCore) {
          const sp = speed * (0.15 + rand() * 0.3);
          spawnOne({ x: pos[0], y: pos[1], z: pos[2], vx: dx * sp, vy: dy * sp * 0.6 + 0.2, vz: dz * sp,
            lifeSec: 0.16 + rand() * 0.12, scale: (0.035 + rand() * 0.03) * sizeMul, rgb: k % 3 === 0 ? WHITE : pal[1], alpha: 1, layer: LAYER.CORE, element });
        } else if (k < nCore + nShell) {
          const sp = speed * (0.35 + rand() * 0.7);
          spawnOne({ x: pos[0], y: pos[1], z: pos[2], vx: dx * sp, vy: dy * sp * 0.7 + 0.35, vz: dz * sp,
            lifeSec: 0.4 + rand() * 0.35, scale: (0.09 + rand() * 0.09) * sizeMul, rgb: pal[k % pal.length], alpha: 0.55, layer: LAYER.SHELL, element });
        } else {
          const sp = speed * (1.1 + rand() * 1.3);
          const vx = dx * sp, vy = dy * sp * 0.7 + 0.3, vz = dz * sp;
          const thin = (0.016 + rand() * 0.014) * sizeMul;
          spawnOne({ x: pos[0], y: pos[1], z: pos[2], vx, vy, vz,
            lifeSec: 0.22 + rand() * 0.2, scaleVec: [(0.16 + rand() * 0.14) * sizeMul, thin, thin], quat: quatAlignX(vx, vy, vz),
            rgb: pal[k % pal.length], alpha: 0.95, layer: LAYER.STREAK, element });
        }
      }
      return n;
    }

    // Sacred-geometry ring burst: trace splats stretched along the figure,
    // expanding outward — reads as geometry, not sparks.
    function spawnRingBurst(pos, element, opts) {
      opts = opts || {};
      const pal = PALETTES[element] || PALETTES.sun;
      const points = opts.points || 6;
      const per = opts.perEdge || 5;
      const radius = opts.radius || 0.55;
      let spawned = 0;
      const verts = [];
      for (let v = 0; v < points; v++) {
        const a = (v / points) * Math.PI * 2 - Math.PI / 2;
        verts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
      }
      const step = points % 2 === 0 ? points / 2 - 1 : 2;
      for (let v = 0; v < points; v++) {
        const A = verts[v], B = verts[(v + step) % points];
        const tx = B[0] - A[0], ty = B[1] - A[1];
        for (let s = 0; s < per; s++) {
          const t = s / per;
          const lx = A[0] + tx * t, ly = A[1] + ty * t;
          spawnOne({ x: pos[0] + lx, y: pos[1] + ly, z: pos[2], vx: lx * 1.4, vy: ly * 1.4, vz: 0.15,
            lifeSec: 0.45 + rand() * 0.15, scaleVec: [0.075, 0.02, 0.02], quat: quatAlignX(tx, ty, 0),
            rgb: s === 0 ? GOLD : pal[v % pal.length], alpha: 0.95, layer: LAYER.GEOMETRY, element,
            cx: pos[0], cy: pos[1], cz: pos[2] });
          spawned++;
        }
      }
      return spawned;
    }

    // Full detail burst: layered hit + sampled sacred geometry + rising motes.
    function spawnDetailBurst(pos, element, opts) {
      opts = opts || {};
      const pal = PALETTES[element] || PALETTES.blade;
      const scale = opts.scale || 1;
      let spawned = spawnHitBurst(pos, element, { count: opts.count || 64, speed: (opts.speed || 1.9) * scale, sizeMul: scale });
      const geoPts = sampleSacredGeometry(element, (opts.radius || 0.85) * scale);
      for (const p of geoPts) {
        spawnOne({ x: pos[0] + p.x, y: pos[1] + 0.02, z: pos[2] + p.z,
          vx: p.x * 1.1, vy: 0.25, vz: p.z * 1.1,
          lifeSec: 0.55 + rand() * 0.2, scaleVec: [0.085 * scale, 0.02 * scale, 0.02 * scale], quat: quatAlignX(p.tx, 0, p.tz),
          rgb: p.gold ? GOLD : pal[0], alpha: 0.95, layer: LAYER.GEOMETRY, element,
          cx: pos[0], cy: pos[1], cz: pos[2] });
        spawned++;
      }
      const motes = opts.motes !== undefined ? opts.motes : 14;
      for (let k = 0; k < motes; k++) {
        const a = rand() * Math.PI * 2, r = (0.3 + rand() * 0.9) * scale;
        spawnOne({ x: pos[0] + Math.cos(a) * r, y: pos[1] - 0.3 + rand() * 0.5, z: pos[2] + Math.sin(a) * r,
          vx: 0, vy: 0.5 + rand() * 0.7, vz: 0,
          lifeSec: 0.9 + rand() * 0.7, scale: (0.02 + rand() * 0.02) * scale, rgb: pal[1], alpha: 0.8, layer: LAYER.MOTE, element,
          cx: pos[0], cy: pos[1], cz: pos[2] });
        spawned++;
      }
      return spawned;
    }

    function spawnKillBurst(pos, element) {
      return spawnHitBurst(pos, element, { count: 60, speed: 2.6 }) + spawnRingBurst(pos, element, { points: 6, perEdge: 6, radius: 0.8 });
    }

    function spawnDetailKillBurst(pos, element, opts) {
      opts = opts || {};
      return spawnDetailBurst(pos, element, { count: 110, speed: 2.8, radius: 1.25, motes: 26, scale: opts.scale || 1.25 });
    }

    function update(dt) {
      let stillAlive = 0;
      for (let i = 0; i < cap; i++) {
        if (life[i] <= 0) { cloud.colors[i * 4 + 3] = 0; continue; }
        life[i] -= dt;
        if (life[i] <= 0) { cloud.colors[i * 4 + 3] = 0; continue; }
        stillAlive++;
        const drag = Math.max(0, 1 - dragK[i] * dt);
        let vx = vel[i * 3] * drag, vy = vel[i * 3 + 1] * drag + rise[i] * dt, vz = vel[i * 3 + 2] * drag;
        if (swirl[i] !== 0) {
          const ox = cloud.positions[i * 3] - centre[i * 3], oz = cloud.positions[i * 3 + 2] - centre[i * 3 + 2];
          const d = Math.hypot(ox, oz);
          if (d > 0.05) { vx += (-oz / d) * swirl[i] * dt; vz += (ox / d) * swirl[i] * dt; }
        }
        vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
        cloud.positions[i * 3] += vx * dt;
        cloud.positions[i * 3 + 1] += vy * dt;
        cloud.positions[i * 3 + 2] += vz * dt;
        const t = life[i] / life0[i];       // 1 -> 0
        const age = 1 - t;                  // 0 -> 1
        const bs = i * 3;
        let sx = baseScale[bs], sy = baseScale[bs + 1], sz = baseScale[bs + 2], aMul;
        switch (layer[i]) {
          case LAYER.CORE: { const g = 1 + age * 0.7; sx *= g; sy *= g; sz *= g; aMul = Math.min(1, t * 3); break; }
          case LAYER.SHELL: { const g = 1 + age * 2.1; sx *= g; sy *= g; sz *= g; aMul = Math.sin(Math.min(1, age * 1.15) * Math.PI * 0.5) * Math.min(1, t * 2); break; }
          case LAYER.STREAK: { sx *= 1 + age * 1.4; const thin = 1 - age * 0.45; sy *= thin; sz *= thin; aMul = Math.min(1, t * 2.5); break; }
          case LAYER.GEOMETRY: { sx *= 1 + age * 0.5; aMul = Math.min(1, t * 2.2); break; }
          default: { const g = 1 + age * 0.4; sx *= g; sy *= g; sz *= g; aMul = Math.sin(Math.min(1, age * 1.4) * Math.PI * 0.5) * Math.min(1, t * 1.8); break; }
        }
        cloud.scales.set([sx, sy, sz], bs);
        cloud.colors[i * 4 + 3] = baseAlpha[i] * aMul;
      }
      alive = stillAlive;
      return alive;
    }

    return { cloud, spawnHitBurst, spawnRingBurst, spawnKillBurst, spawnDetailBurst, spawnDetailKillBurst, update, aliveCount: () => alive, PALETTES, LAYER };
  }

  return { createFx, PALETTES, PROFILES, LAYER, sampleSacredGeometry, quatAlignX };
});
