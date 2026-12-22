/* world-lava-tunnel-detail.js — additive lava + underground-tunnel DETAIL layer (opt-in, default OFF).
 *
 * Grounding (searched 2026-12-20, local staged files + GitHub search_code on IzzoSol/Shaddai):
 * existing grounded modules are public/world-volcano.js (Emberfall, window.buildWorldVolcano),
 * public/world-void-castle.js / world-void-dungeon.js / world-void-realm.js, the hoverpark entry
 * tunnel lining (park-tunnel-light / park-tunnel-wash-l/r in world-hoverpark-k40.js), and the Reef
 * tunnel-line cutscene. No dedicated lava-tunnel / underground-tunnel detail module was found, so
 * this is a NEW additive file: it replaces, moves, and edits nothing. It adds no colliders, no
 * height/ground changes, and no shell — drop it inside an existing tunnel / Emberfall / void
 * undercroft and it only dresses the space.
 *
 * Palette (ONLY these four, by directive): obsidian #0B1020, cyan #00D4FF, gold #D4AF37,
 * magenta #FF2E9E. Lava = gold/magenta emissive; tunnel structure = obsidian, guide lights = cyan.
 *
 * Integration (classic script, same pattern as world-volcano.js):
 *   <script src="/world-lava-tunnel-detail.js"></script>
 *   var lt = window.buildWorldLavaTunnelDetail({ THREE, scene, enabled: true,
 *     anchor: { x: 0, y: 0, z: 0 }, yaw: 0, length: 120, width: 14, height: 9, quality: 'MEDIUM' });
 *   // per frame (optional): lt.update(elapsedSeconds);
 * Opt-in: builds only when opts.enabled === true or the URL carries ?lavatunnel=1; otherwise
 * returns null and touches nothing. Local space: tunnel runs along +Z from the anchor, floor y=0,
 * centreline x=0. Everything repeatable is one InstancedMesh per part (8 draw calls + 1 Points).
 */
(function (root) {
  'use strict';

  var PALETTE = Object.freeze({
    obsidian: 0x0B1020,
    cyan: 0x00D4FF,
    gold: 0xD4AF37,
    magenta: 0xFF2E9E
  });

  var QUALITY = { POTATO: 0.35, LOW: 0.6, MEDIUM: 1, HIGH: 1.4, ULTRA: 1.8 };

  function num(v, dflt, lo, hi) {
    var n = (typeof v === 'number' && isFinite(v)) ? v : dflt;
    return Math.min(hi, Math.max(lo, n));
  }
  function rng(seed) { // mulberry32 — deterministic so a tunnel dresses identically every load
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 2654435769) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Pure layout plan (no THREE, no DOM) — the testable core.
   * Returns plain arrays of {x,y,z,ry,sx,sy,sz} placements in tunnel-local metres. */
  function planLayout(opts) {
    opts = opts || {};
    var length = num(opts.length, 120, 12, 600);
    var width = num(opts.width, 14, 6, 40);
    var height = num(opts.height, 9, 4, 24);
    var q = QUALITY[String(opts.quality || 'MEDIUM').toUpperCase()] || 1;
    var rand = rng(Math.floor(num(opts.seed, 7, 0, 1000000000)));
    var half = width / 2;
    var plan = { length: length, width: width, height: height, quality: q,
      lavaGold: [], lavaMagenta: [], cracks: [], embers: [], ribs: [], keystones: [],
      stalactites: [], guideLights: [], sleepers: [] };

    // Lava flow ribbons: two meandering channels hugging the walls, segmented so the
    // emissive pulse can read as flow; gold/magenta alternate segment by segment.
    var seg = 3;
    for (var z = seg / 2; z < length; z += seg) {
      for (var side = -1; side <= 1; side += 2) {
        var meander = Math.sin(z * 0.11 + side * 1.7) * 0.55;
        var item = { x: side * (half - 1.7) + meander, y: 0.06, z: z,
          ry: Math.cos(z * 0.11 + side * 1.7) * 0.16, sx: 1.5, sy: 0.12, sz: seg + 0.25 };
        ((Math.floor(z / seg) + (side > 0 ? 1 : 0)) % 2 === 0 ? plan.lavaGold : plan.lavaMagenta).push(item);
      }
    }
    // Lava cracks: short emissive fissures wandering in from the channels toward the rails,
    // never crossing the centreline walkway (|x| >= 2.2).
    var nCracks = Math.min(220, Math.round(length * 0.9 * q));
    for (var i = 0; i < nCracks; i++) {
      var cs = rand() < 0.5 ? -1 : 1;
      plan.cracks.push({ x: cs * (2.2 + rand() * (half - 2.6)), y: 0.05, z: rand() * length,
        ry: rand() * Math.PI, sx: 0.14, sy: 0.08, sz: 0.8 + rand() * 1.8,
        gold: rand() < 0.6 });
    }
    // Ember particles: seeded over the lava channels, rising in update().
    var nEmbers = Math.min(480, Math.round(length * 2.2 * q));
    for (var e = 0; e < nEmbers; e++) {
      var es = rand() < 0.5 ? -1 : 1;
      plan.embers.push({ x: es * (half - 1.7) + (rand() - 0.5) * 1.6,
        y: rand() * height * 0.75, z: rand() * length,
        speed: 0.25 + rand() * 0.7, sway: rand() * Math.PI * 2, gold: rand() < 0.65 });
    }
    // Tunnel arch ribs + cyan crown keystones, evenly spaced.
    for (var rz = 4; rz < length; rz += 8) {
      plan.ribs.push({ x: 0, y: 0, z: rz, ry: 0, sx: half, sy: height, sz: 0.45 });
      plan.keystones.push({ x: 0, y: height + 0.1, z: rz, ry: 0, sx: 0.7, sy: 0.5, sz: 0.6 });
    }
    // Stalactites: obsidian cones hanging from the arch curve, kept off the centreline
    // so they never clip the guide-light sightline or a rider's headroom at x=0.
    var nStal = Math.min(420, Math.round(length * 1.6 * q));
    for (var s = 0; s < nStal; s++) {
      var sx2 = (1.4 + rand() * (half - 1.6)) * (rand() < 0.5 ? -1 : 1);
      var archY = height * Math.sqrt(Math.max(0, 1 - (sx2 / half) * (sx2 / half)));
      var len = 0.7 + rand() * 1.9;
      plan.stalactites.push({ x: sx2, y: archY - len / 2, z: rand() * length, ry: rand() * Math.PI,
        sx: 0.22 + rand() * 0.3, sy: len, sz: 0.22 + rand() * 0.3 });
    }
    // Cyan guide lights: paired wall strips at handrail height, every 6 m.
    for (var gz = 3; gz < length; gz += 6) {
      plan.guideLights.push({ x: -(half - 0.25), y: 2.4, z: gz, ry: 0, sx: 0.16, sy: 0.22, sz: 2.6 });
      plan.guideLights.push({ x: half - 0.25, y: 2.4, z: gz, ry: 0, sx: 0.16, sy: 0.22, sz: 2.6 });
    }
    // Rail sleepers down the centreline (rails themselves are two long gold bars in build()).
    for (var tz = 1; tz < length; tz += 2) {
      plan.sleepers.push({ x: 0, y: 0.09, z: tz, ry: 0, sx: 3.4, sy: 0.18, sz: 0.55 });
    }
    return plan;
  }

  function optedIn(opts) {
    if (opts && opts.enabled === true) return true;
    try {
      var search = (opts && typeof opts.search === 'string') ? opts.search
        : (typeof location !== 'undefined' ? location.search : '');
      return /[?&]lavatunnel=1\b/.test(search || '');
    } catch (_) { return false; }
  }

  function buildWorldLavaTunnelDetail(opts) {
    opts = opts || {};
    if (!optedIn(opts)) return null;                       // opt-in only: default OFF, touches nothing
    var THREE = opts.THREE;
    if (!THREE || !opts.scene || !opts.scene.add) return null;
    var plan = planLayout(opts);
    var anchor = opts.anchor || {};
    var group = new THREE.Group();
    group.name = 'world-lava-tunnel-detail';
    group.position.set(num(anchor.x, 0, -1e7, 1e7), num(anchor.y, 0, -1e5, 1e5), num(anchor.z, 0, -1e7, 1e7));
    group.rotation.y = num(opts.yaw, 0, -Math.PI * 4, Math.PI * 4);

    var matObsidian = new THREE.MeshStandardMaterial({ color: PALETTE.obsidian, roughness: 0.85, metalness: 0.25,
      emissive: PALETTE.obsidian, emissiveIntensity: 0.55 });
    var matGold = new THREE.MeshBasicMaterial({ color: PALETTE.gold });
    var matMagenta = new THREE.MeshBasicMaterial({ color: PALETTE.magenta });
    var matCyan = new THREE.MeshBasicMaterial({ color: PALETTE.cyan });
    var matRail = new THREE.MeshStandardMaterial({ color: PALETTE.gold, roughness: 0.35, metalness: 0.8,
      emissive: PALETTE.gold, emissiveIntensity: 0.18 });

    var unitBox = new THREE.BoxGeometry(1, 1, 1);
    var m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e3 = new THREE.Euler(),
        v3 = new THREE.Vector3(), s3 = new THREE.Vector3();

    function instanced(name, geo, mat, items, flipY) {
      if (!items.length) return null;
      var mesh = new THREE.InstancedMesh(geo, mat, items.length);
      mesh.name = name;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        e3.set(flipY ? Math.PI : 0, it.ry || 0, 0); q4.setFromEuler(e3);
        v3.set(it.x, it.y, it.z); s3.set(it.sx, it.sy, it.sz);
        m4.compose(v3, q4, s3); mesh.setMatrixAt(i, m4);
      }
      if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false; // one instanced draw spanning the tunnel; per-instance culling is not a thing
      group.add(mesh);
      return mesh;
    }

    instanced('lava-tunnel-lava-gold', unitBox, matGold, plan.lavaGold);
    instanced('lava-tunnel-lava-magenta', unitBox, matMagenta, plan.lavaMagenta);
    instanced('lava-tunnel-cracks-gold', unitBox, matGold, plan.cracks.filter(function (c) { return c.gold; }));
    instanced('lava-tunnel-cracks-magenta', unitBox, matMagenta, plan.cracks.filter(function (c) { return !c.gold; }));
    // Arch rib: half-torus (arc PI) in the XY plane, scaled to tunnel width/height, thickness via z scale.
    instanced('lava-tunnel-arch-ribs', new THREE.TorusGeometry(1, 0.045, 6, 24, Math.PI), matObsidian, plan.ribs);
    instanced('lava-tunnel-keystones', unitBox, matCyan, plan.keystones);
    instanced('lava-tunnel-stalactites', new THREE.ConeGeometry(1, 1, 7), matObsidian, plan.stalactites, true);
    instanced('lava-tunnel-guide-lights', unitBox, matCyan, plan.guideLights);
    instanced('lava-tunnel-sleepers', unitBox, matObsidian, plan.sleepers);

    // Twin gold rails over the sleepers (two plain meshes, full length).
    [-1.05, 1.05].forEach(function (rx) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, plan.length), matRail);
      rail.name = rx < 0 ? 'lava-tunnel-rail-l' : 'lava-tunnel-rail-r';
      rail.position.set(rx, 0.26, plan.length / 2);
      group.add(rail);
    });

    // Ember particles: one Points cloud, gold/magenta vertex colours, rises + wraps in update().
    var emberGeo = new THREE.BufferGeometry();
    var pos = new Float32Array(plan.embers.length * 3);
    var col = new Float32Array(plan.embers.length * 3);
    var cGold = new THREE.Color(PALETTE.gold), cMag = new THREE.Color(PALETTE.magenta);
    plan.embers.forEach(function (em, i) {
      pos[i * 3] = em.x; pos[i * 3 + 1] = em.y; pos[i * 3 + 2] = em.z;
      var c = em.gold ? cGold : cMag;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    });
    emberGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    emberGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
      size: 0.14, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    embers.name = 'lava-tunnel-embers';
    embers.frustumCulled = false;
    group.add(embers);

    opts.scene.add(group);

    var stats = { lavaGold: plan.lavaGold.length, lavaMagenta: plan.lavaMagenta.length,
      cracks: plan.cracks.length, embers: plan.embers.length, ribs: plan.ribs.length,
      stalactites: plan.stalactites.length, guideLights: plan.guideLights.length,
      sleepers: plan.sleepers.length, draws: group.children.length };

    var lastT = null;
    function update(t) {
      var now = (typeof t === 'number' && isFinite(t)) ? t : 0;
      var dt = lastT == null ? 0 : Math.min(0.1, Math.max(0, now - lastT));
      lastT = now;
      // Lava breathes gold <-> magenta out of phase; cyan guides hold a steady chase pulse.
      var pulse = 0.82 + 0.18 * Math.sin(now * 2.1);
      matGold.color.setHex(PALETTE.gold).multiplyScalar(pulse);
      matMagenta.color.setHex(PALETTE.magenta).multiplyScalar(1.64 - pulse);
      matCyan.color.setHex(PALETTE.cyan).multiplyScalar(0.85 + 0.15 * Math.sin(now * 3.4));
      if (dt > 0) {
        var ceil = plan.height * 0.85;
        for (var i = 0; i < plan.embers.length; i++) {
          var em = plan.embers[i];
          em.y += em.speed * dt;
          if (em.y > ceil) em.y = 0.15; // wrap back to the lava surface
          pos[i * 3] = em.x + Math.sin(now * 1.3 + em.sway) * 0.18;
          pos[i * 3 + 1] = em.y;
        }
        emberGeo.attributes.position.needsUpdate = true;
      }
      return stats;
    }

    function dispose() {
      if (group.parent && group.parent.remove) group.parent.remove(group);
      group.traverse(function (o) {
        if (o.geometry && o.geometry !== unitBox && o.geometry.dispose) o.geometry.dispose();
        if (o.material && o.material.dispose) o.material.dispose();
      });
      if (unitBox.dispose) unitBox.dispose();
    }

    return { group: group, plan: plan, stats: stats, update: update, dispose: dispose, palette: PALETTE };
  }

  buildWorldLavaTunnelDetail.planLayout = planLayout;
  buildWorldLavaTunnelDetail.palette = PALETTE;
  buildWorldLavaTunnelDetail.optedIn = optedIn;

  root.buildWorldLavaTunnelDetail = buildWorldLavaTunnelDetail;
  if (typeof module !== 'undefined' && module.exports) module.exports = buildWorldLavaTunnelDetail;
})(typeof window !== 'undefined' ? window : globalThis);
