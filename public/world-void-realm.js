/* world-void-realm.js — DEEP VOID surface realm dressing + encounters (2026-12-06).
 *
 * Lane L redo: the purple realm is anchored to the real Deep Void pit,
 * overlook, causeway gate and void castle from terrain metadata when the
 * host provides it. Dressing is composed around that set piece — rim crystal
 * formations, mineral veins, beacon sentinels, overlook/gate flanks and the
 * castle apron — instead of sparse scatter across the whole biome record.
 * No particles, no new balance: camps register through the host's
 * addExtraCamp seam exactly like the void dungeon guards.
 *
 *   buildWorldVoidRealm({ THREE, scene, heightAt, layout?, terrainMeta? })
 *     → { group, update(t, dt), camps, stats(), dispose() }
 *   camps : [{ id, kind, x, z, n, spread_m }] in layout/game units.
 */
(function (root) {
  'use strict';

  var PAL = { violet: 0x7a3dff, magenta: 0xff2bd6, deep: 0x2a0f55, obsidian: 0x141029, crystal: 0x9b59f5, tip: 0xd9b3ff, cyan: 0x3dfff0, ember: 0xff4a1a };
  var DEF_CENTER = [0, -1340], DEF_RADIUS = 460;
  var U = 7 / 1.8; // dressing sizes are authored in metres; layout/heightAt run game units

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  // deterministic seeded rng (mulberry32) — same realm every load
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function voidRecord(layout) {
    var list = layout && layout.biomes;
    if (Array.isArray(list)) for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === 'void' && Array.isArray(list[i].center)) return list[i];
    return null;
  }

  /* Encounter anchors on the rim routes (fractions of the biome radius).
     Kinds are existing world-mobs TYPES; counts stay at dungeon-guard scale. */
  function campsFor(cx, cz, r) {
    return [
      { id: 'void-rim-shades', kind: 'shade', x: cx + r * 0.78, z: cz + r * 0.30, n: 3, spread_m: 7 },
      { id: 'void-overlook-wraith', kind: 'shadow_wraith', x: cx + r * 0.10, z: cz + r * 0.88, n: 1, spread_m: 6 },
      { id: 'void-west-cult', kind: 'cultist', x: cx - r * 0.80, z: cz + r * 0.22, n: 3, spread_m: 8 }
    ];
  }

  function campsForAnchor(A) {
    return [
      { id: 'void-rim-shades', kind: 'shade', x: A.pit[0] + A.pitR * 1.24, z: A.pit[1] + A.pitR * 0.20, n: 3, spread_m: 7 },
      { id: 'void-overlook-wraith', kind: 'shadow_wraith', x: A.overlook[0] + A.pitR * 0.24, z: A.overlook[1] + A.pitR * 0.12, n: 1, spread_m: 6 },
      { id: 'void-west-cult', kind: 'cultist', x: A.pit[0] - A.pitR * 1.26, z: A.pit[1] + A.pitR * 0.06, n: 3, spread_m: 8 }
    ];
  }

  function anchorFor(o, rec) {
    var meta = o.terrainMeta || (o.layout && o.layout.terrainMeta) || null;
    var V = meta && meta.features && meta.features.void;
    var UU = meta && fin(meta.units_per_m) && meta.units_per_m > 0 ? meta.units_per_m : U;
    if (V && Array.isArray(V.pit_centre_m) && fin(V.pit_centre_m[0]) && fin(V.pit_centre_m[1])) {
      var pitM = [V.pit_centre_m[0], V.pit_centre_m[1]];
      var pitR_m = fin(V.pit_r_m) && V.pit_r_m > 0 ? V.pit_r_m : 165;
      var ovlM = Array.isArray(V.overlook_m) && fin(V.overlook_m[0]) && fin(V.overlook_m[1]) ? V.overlook_m : [pitM[0], pitM[1] - 187];
      var dirY = pitM[1] >= ovlM[1] ? 1 : -1;
      var castleM = [pitM[0], pitM[1] + dirY * (pitR_m + 15)];
      var gateM = [castleM[0], castleM[1] - dirY * 37];
      return {
        mode: 'terrain-void', unitsPerM: UU,
        pit: [pitM[0] * UU, -pitM[1] * UU], pitR: pitR_m * UU,
        overlook: [ovlM[0] * UU, -ovlM[1] * UU],
        castle: [castleM[0] * UU, -castleM[1] * UU],
        gate: [gateM[0] * UU, -gateM[1] * UU],
        center: [pitM[0] * UU, -pitM[1] * UU], radius: pitR_m * UU * 1.92
      };
    }
    var cx = rec ? rec.center[0] : DEF_CENTER[0], cz = rec ? rec.center[1] : DEF_CENTER[1];
    var R = rec && fin(rec.radius) && rec.radius > 0 ? rec.radius : DEF_RADIUS;
    if (!fin(cx) || !fin(cz)) { cx = DEF_CENTER[0]; cz = DEF_CENTER[1]; }
    return {
      mode: 'layout-fallback', unitsPerM: U,
      pit: [cx, cz], pitR: R * 0.36,
      overlook: [cx, cz + R * 0.72],
      castle: [cx, cz - R * 0.62],
      gate: [cx, cz - R * 0.48],
      center: [cx, cz], radius: R
    };
  }

  function radialTexture(THREE, rgb, peak) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    try {
      var cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      var g = cv.getContext('2d'); if (!g) return null;
      var grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      grad.addColorStop(0, 'rgba(' + rgb + ',' + peak + ')');
      grad.addColorStop(0.42, 'rgba(' + rgb + ',' + (peak * 0.42) + ')');
      grad.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    } catch (e) { return null; }
  }

  function build(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene, heightAt = o.heightAt;
    if (!THREE || !scene || typeof heightAt !== 'function') return null;
    var rec = voidRecord(o.layout);
    var A = anchorFor(o, rec);
    var cx = A.center[0], cz = A.center[1], R = A.radius;
    var UU = A.unitsPerM || U;

    var group = new THREE.Group(); group.name = 'void-realm';
    var counts = { crystals: 0, clusters: 0, rocks: 0, beacons: 0, markers: 0, pools: 0, shadows: 0, veins: 0, chips: 0, silhouettes: 0, rejected: 0 };
    var rand = rng(0x701d1ace);

    function groundY(x, z) { var y = heightAt(x, z); return fin(y) ? y : null; }
    /* Seating samples the local footprint and buries the base at the low
       sample, so rim dressing sits on real slopes instead of floating at a
       centre sample. Cliff-steep footprints still reject. */
    function seatInfo(x, z, embed) {
      var y = groundY(x, z); if (y === null) return null;
      var e = 6, min = y, max = y, pts = [[e, 0], [-e, 0], [0, e], [0, -e]];
      for (var i = 0; i < pts.length; i++) {
        var yy = groundY(x + pts[i][0], z + pts[i][1]);
        if (yy === null) return null;
        if (yy < min) min = yy; if (yy > max) max = yy;
      }
      if (max - min > 92) return null;
      return { y: min - (embed || 0), center: y, slope: max - min };
    }
    function seat(x, z, embed) { var s = seatInfo(x, z, embed); return s ? s.y : null; }
    function nearCastleFootprint(x, z, padM) {
      var pad = (46 + (padM || 0)) * UU;
      return Math.abs(x - A.castle[0]) < pad && Math.abs(z - A.castle[1]) < pad;
    }
    function nearCauseway(x, z, padM) {
      // keep dressing off the bridge deck: distance to the overlook→gate line
      var ax = A.overlook[0], az = A.overlook[1], bx = A.gate[0], bz = A.gate[1];
      var dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
      var t = clamp(((x - ax) * dx + (z - az) * dz) / len2, 0, 1);
      var px = ax + dx * t, pz = az + dz * t;
      return Math.hypot(x - px, z - pz) < (padM || 10) * UU;
    }

    var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), axis = new THREE.Vector3(), base = new THREE.Vector3();
    var col = new THREE.Color();

    /* Soft contact shadows + light pools share radial falloff textures so
       grounded reads do not end in hard disc edges. */
    var shadowTex = radialTexture(THREE, '0,0,0', 0.62);
    var violetTex = radialTexture(THREE, '154,92,255', 0.9);
    var magentaTex = radialTexture(THREE, '255,43,214', 0.9);
    var shadowGeo = new THREE.CircleGeometry(1, 20);
    var shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: shadowTex ? 0.72 : 0.36, depthWrite: false });
    if (shadowTex) shadowMat.map = shadowTex;
    var shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, 720);
    var shadowN = 0;
    function addShadow(x, y, z, r) {
      if (shadowN >= 720) return;
      eul.set(-Math.PI / 2, 0, 0); q.setFromEuler(eul);
      v3.set(x, y + 0.22 * UU, z); s3.set(r, r, r); m4.compose(v3, q, s3);
      shadows.setMatrixAt(shadowN++, m4);
    }

    /* ── crystal formations: faceted prism + cap + inner core + bright tip.
       Hero formations mark the overlook, rim cardinals and castle apron;
       smaller clusters fill the rim band. Instanced throughout. ── */
    var bodyGeo = new THREE.CylinderGeometry(0.22, 0.5, 3.0, 6, 1, false);
    var capGeo = new THREE.ConeGeometry(0.23, 0.72, 6);
    var coreGeo = new THREE.CylinderGeometry(0.12, 0.3, 2.8, 6, 1, false);
    var tipGeo = new THREE.ConeGeometry(0.1, 0.35, 6);
    var shardMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: PAL.violet, emissiveIntensity: 0.2, roughness: 0.11, metalness: 0.04, clearcoat: 0.75, clearcoatRoughness: 0.16, transparent: true, opacity: 0.6, flatShading: true, envMapIntensity: 1.6 });
    var coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    var tipMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    var collarGeo = new THREE.CylinderGeometry(1.28, 1.82, 0.58, 7);
    var collarMat = new THREE.MeshStandardMaterial({ color: PAL.obsidian, emissive: PAL.deep, emissiveIntensity: 0.55, roughness: 0.82, metalness: 0.18, flatShading: true });
    var runeGeo = new THREE.TorusGeometry(1.42, 0.055, 6, 28);
    var runeMat = new THREE.MeshBasicMaterial({ color: PAL.violet, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
    var SHARDS = 640;
    var shards = new THREE.InstancedMesh(bodyGeo, shardMat, SHARDS);
    var caps = new THREE.InstancedMesh(capGeo, shardMat, SHARDS);
    var cores = new THREE.InstancedMesh(coreGeo, coreMat, SHARDS);
    var tips = new THREE.InstancedMesh(tipGeo, tipMat, SHARDS);
    var collars = new THREE.InstancedMesh(collarGeo, collarMat, 180);
    var runes = new THREE.InstancedMesh(runeGeo, runeMat, 180);
    var placed = 0, collarN = 0;
    var CRYSTAL_TONES = [0x6d28d9, 0x7a3dff, PAL.crystal, 0x5b21b6, 0xa855f7, 0x7c5cff];

    function addShard(x, y, z, s, tilt, yaw) {
      if (placed >= SHARDS) return false;
      eul.set(Math.cos(yaw) * tilt, yaw, Math.sin(yaw) * tilt); q.setFromEuler(eul);
      axis.set(0, 1, 0).applyQuaternion(q);
      base.set(x, y, z);
      v3.copy(base).addScaledVector(axis, 1.5 * s); s3.set(s * 0.55, s, s * 0.55); m4.compose(v3, q, s3); shards.setMatrixAt(placed, m4);
      v3.copy(base).addScaledVector(axis, 3.36 * s); s3.set(s * 0.55, s, s * 0.55); m4.compose(v3, q, s3); caps.setMatrixAt(placed, m4);
      v3.copy(base).addScaledVector(axis, 1.45 * s); s3.set(s * 0.42, s * 0.98, s * 0.42); m4.compose(v3, q, s3); cores.setMatrixAt(placed, m4);
      v3.copy(base).addScaledVector(axis, 3.82 * s); s3.set(s * 0.5, s * 0.95, s * 0.5); m4.compose(v3, q, s3); tips.setMatrixAt(placed, m4);
      col.setHex(CRYSTAL_TONES[Math.floor(rand() * CRYSTAL_TONES.length)]).offsetHSL((rand() - 0.5) * 0.035, 0, (rand() - 0.5) * 0.08);
      shards.setColorAt(placed, col); caps.setColorAt(placed, col);
      col.setHex(0xffd7ff).lerp(new THREE.Color(PAL.magenta), 0.25 + rand() * 0.3).multiplyScalar(1.25 + rand() * 0.5);
      cores.setColorAt(placed, col);
      col.setHex(PAL.tip).lerp(new THREE.Color(PAL.cyan), 0.2 + rand() * 0.25).multiplyScalar(0.95 + rand() * 0.3);
      tips.setColorAt(placed, col);
      placed++;
      return true;
    }

    function addCluster(hx, hz, heroS, members, hero) {
      var info = seatInfo(hx, hz, 0.5 * UU);
      if (!info) { counts.rejected++; return false; }
      var hy = info.y;
      var yaw0 = rand() * Math.PI * 2;
      for (var i = 0; i < members && placed < SHARDS; i++) {
        var off = i === 0 ? 0 : (0.75 + rand() * (hero ? 2.5 : 1.6)) * UU;
        var oa = yaw0 + i * 2.399 + rand() * 0.5;
        var x = hx + Math.cos(oa) * off, z = hz + Math.sin(oa) * off;
        var si = i === 0 ? info : seatInfo(x, z, 0.45 * UU);
        if (!si) continue;
        var s = i === 0 ? heroS : heroS * (0.32 + rand() * 0.42);
        addShard(x, si.y, z, s, (rand() - 0.5) * (hero ? 0.34 : 0.5), rand() * Math.PI * 2);
      }
      if (collarN < 180) {
        eul.set(0, rand() * Math.PI, 0); q.setFromEuler(eul);
        v3.set(hx, hy + 0.28 * UU, hz); s3.set(heroS * 0.58, UU, heroS * 0.58); m4.compose(v3, q, s3); collars.setMatrixAt(collarN, m4);
        eul.set(-Math.PI / 2, 0, 0); q.setFromEuler(eul);
        v3.set(hx, hy + 0.42 * UU, hz); s3.set(heroS * 0.72, heroS * 0.72, heroS * 0.72); m4.compose(v3, q, s3); runes.setMatrixAt(collarN, m4);
        collarN++;
        addShadow(hx, hy, hz, heroS * 1.35);
      }
      return true;
    }

    // Hero formations: overlook flanks, rim cardinals, castle apron corners.
    var heroSpots = [
      [A.overlook[0] - 24 * UU, A.overlook[1] + 8 * UU], [A.overlook[0] + 24 * UU, A.overlook[1] + 8 * UU],
      [A.pit[0] - A.pitR * 1.18, A.pit[1] + A.pitR * 0.28], [A.pit[0] + A.pitR * 1.18, A.pit[1] + A.pitR * 0.28],
      [A.pit[0] - A.pitR * 1.05, A.pit[1] - A.pitR * 0.72], [A.pit[0] + A.pitR * 1.05, A.pit[1] - A.pitR * 0.72],
      [A.castle[0] - 58 * UU, A.castle[1] + 34 * UU], [A.castle[0] + 58 * UU, A.castle[1] + 34 * UU],
      [A.castle[0] - 62 * UU, A.castle[1] - 28 * UU], [A.castle[0] + 62 * UU, A.castle[1] - 28 * UU],
      [A.gate[0] - 20 * UU, A.gate[1] + 18 * UU], [A.gate[0] + 20 * UU, A.gate[1] + 18 * UU]
    ];
    heroSpots.forEach(function (p) {
      if (nearCastleFootprint(p[0], p[1], 4) || nearCauseway(p[0], p[1], 9)) return;
      addCluster(p[0], p[1], (2.3 + rand() * 1.1) * UU, 6 + Math.floor(rand() * 3), true);
    });

    // Rim-band clusters: dense on the lip, sparser outward; never on the deck.
    var guard = 0;
    while (placed < 520 && guard < 520 * 60) {
      guard++;
      var ang = rand() * Math.PI * 2;
      var band = rand();
      var rr = A.pitR * (band < 0.62 ? 1.02 + rand() * 0.34 : 1.36 + rand() * 0.62);
      var hx = A.pit[0] + Math.cos(ang) * rr, hz = A.pit[1] + Math.sin(ang) * rr;
      if (nearCastleFootprint(hx, hz, 5) || nearCauseway(hx, hz, 10)) { counts.rejected++; continue; }
      addCluster(hx, hz, (1.25 + rand() * 1.5) * UU, 2 + Math.floor(rand() * 3), false);
    }
    // Castle-apron clusters outside the plinth footprint.
    guard = 0;
    while (placed < 580 && guard < 4000) {
      guard++;
      var aa = rand() * Math.PI * 2, ar = (54 + rand() * 34) * UU;
      var ax = A.castle[0] + Math.cos(aa) * ar, az = A.castle[1] + Math.sin(aa) * ar;
      if (nearCastleFootprint(ax, az, 5) || nearCauseway(ax, az, 11)) { counts.rejected++; continue; }
      addCluster(ax, az, (0.95 + rand() * 1.1) * UU, 2 + Math.floor(rand() * 3), false);
    }
    // Distant rim silhouettes for skyline depth.
    for (var sil = 0; sil < 16 && placed < SHARDS; sil++) {
      var sa = (sil / 16) * Math.PI * 2 + 0.17;
      var sx = A.pit[0] + Math.cos(sa) * A.pitR * (1.78 + (sil % 3) * 0.14);
      var sz = A.pit[1] + Math.sin(sa) * A.pitR * (1.78 + (sil % 3) * 0.14);
      var sinfo = seatInfo(sx, sz, 0.8 * UU);
      if (!sinfo) { counts.rejected++; continue; }
      if (addShard(sx, sinfo.y, sz, (3.0 + (sil % 4) * 0.5) * UU, (rand() - 0.5) * 0.22, sa)) counts.silhouettes++;
    }
    shards.count = placed; caps.count = placed; cores.count = placed; tips.count = placed;
    collars.count = collarN; runes.count = collarN;
    counts.crystals = placed; counts.clusters = collarN;
    [shards, caps, cores, tips, collars, runes].forEach(function (m) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; group.add(m); });

    /* ── mineral chips + voidrock: close-ground detail so the rim reads
       worked at foot level, not bare terrain with crystals on it ── */
    var chipGeo = new THREE.TetrahedronGeometry(0.55, 0);
    var chipMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: PAL.violet, emissiveIntensity: 0.16, roughness: 0.6, metalness: 0.04, flatShading: true });
    var CHIPS = 300;
    var chips = new THREE.InstancedMesh(chipGeo, chipMat, CHIPS);
    var chipN = 0; guard = 0;
    while (chipN < CHIPS && guard < CHIPS * 40) {
      guard++;
      var ca = rand() * Math.PI * 2, cr = A.pitR * (0.94 + rand() * 0.85);
      var chx = A.pit[0] + Math.cos(ca) * cr, chz = A.pit[1] + Math.sin(ca) * cr;
      if (nearCastleFootprint(chx, chz, 3) || nearCauseway(chx, chz, 8)) { counts.rejected++; continue; }
      var chy = seat(chx, chz, 0.1 * UU); if (chy === null) { counts.rejected++; continue; }
      var cs = (0.25 + rand() * 0.6) * UU;
      eul.set(rand() * 0.8, rand() * Math.PI * 2, rand() * 0.8); q.setFromEuler(eul);
      v3.set(chx, chy + 0.22 * cs, chz); s3.set(cs, cs * (0.55 + rand() * 0.5), cs); m4.compose(v3, q, s3); chips.setMatrixAt(chipN, m4);
      col.setHex(CRYSTAL_TONES[Math.floor(rand() * CRYSTAL_TONES.length)]).offsetHSL(0, 0, (rand() - 0.5) * 0.12); chips.setColorAt(chipN, col);
      chipN++;
    }
    chips.count = chipN; counts.chips = chipN; chips.instanceMatrix.needsUpdate = true; if (chips.instanceColor) chips.instanceColor.needsUpdate = true; group.add(chips);

    var rockGeo = new THREE.DodecahedronGeometry(1.55, 0);
    var rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: PAL.violet, emissiveIntensity: 0.07, roughness: 0.95, metalness: 0.03, flatShading: true });
    var ROCKS = 140;
    var rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
    var rp = 0; guard = 0;
    while (rp < ROCKS && guard < ROCKS * 40) {
      guard++;
      var ra = rand() * Math.PI * 2, r2 = A.pitR * (0.9 + rand() * 1.05);
      var rx = A.pit[0] + Math.cos(ra) * r2, rz = A.pit[1] + Math.sin(ra) * r2;
      if (nearCastleFootprint(rx, rz, 4) || nearCauseway(rx, rz, 9)) { counts.rejected++; continue; }
      var ry = seat(rx, rz, 0.35 * UU); if (ry === null) { counts.rejected++; continue; }
      var rs = (0.4 + rand() * 1.1) * UU;
      eul.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6); q.setFromEuler(eul);
      v3.set(rx, ry + 0.3 * rs, rz); s3.set(rs, rs * (0.42 + rand() * 0.3), rs); m4.compose(v3, q, s3); rocks.setMatrixAt(rp, m4);
      col.setHex(PAL.obsidian).offsetHSL((rand() - 0.5) * 0.02, 0, rand() * 0.07); rocks.setColorAt(rp, col);
      addShadow(rx, ry, rz, rs * 1.55);
      rp++;
    }
    rocks.count = rp; counts.rocks = rp; rocks.instanceMatrix.needsUpdate = true; if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true; group.add(rocks);

    /* ── mineral veins: seated emissive segments radiating from the lip and
       threading the castle apron — ground treatment with direction ── */
    var veinGeo = new THREE.BoxGeometry(1, 0.16, 1);
    var veinMat = new THREE.MeshBasicMaterial({ color: PAL.violet, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    var VEINS = 180;
    var veins = new THREE.InstancedMesh(veinGeo, veinMat, VEINS);
    var veinN = 0;
    function addVeinRun(sx, sz, ang, segs, segLen) {
      var x = sx, z = sz, a = ang;
      for (var i = 0; i < segs && veinN < VEINS; i++) {
        var nx = x + Math.cos(a) * segLen, nz = z + Math.sin(a) * segLen;
        var mx = (x + nx) / 2, mz = (z + nz) / 2;
        if (!nearCastleFootprint(mx, mz, 2) && !nearCauseway(mx, mz, 8)) {
          var my = seat(mx, mz, 0.02 * UU);
          if (my !== null) {
            eul.set(0, Math.atan2(nx - x, nz - z), 0); q.setFromEuler(eul);
            v3.set(mx, my + 0.3 * UU, mz); s3.set((0.7 + rand() * 0.9) * UU, UU, segLen); m4.compose(v3, q, s3);
            veins.setMatrixAt(veinN++, m4);
          } else counts.rejected++;
        }
        x = nx; z = nz; a += (rand() - 0.5) * 0.55;
      }
    }
    for (var vi = 0; vi < 20; vi++) {
      var va = (vi / 20) * Math.PI * 2 + rand() * 0.2;
      addVeinRun(A.pit[0] + Math.cos(va) * A.pitR * 0.98, A.pit[1] + Math.sin(va) * A.pitR * 0.98, va, 5, (7 + rand() * 5) * UU);
    }
    for (var vj = 0; vj < 10; vj++) {
      var vb = (vj / 10) * Math.PI * 2 + 0.3;
      addVeinRun(A.castle[0] + Math.cos(vb) * 54 * UU, A.castle[1] + Math.sin(vb) * 54 * UU, vb, 4, (6 + rand() * 4) * UU);
    }
    veins.count = veinN; counts.veins = veinN; veins.instanceMatrix.needsUpdate = true; group.add(veins);

    /* ── rim beacons: banded obsidian posts, crystal finials, soft ground
       falloff and a faint light shaft so the light reads as light ── */
    var postGeo = new THREE.CylinderGeometry(0.3, 0.64, 4.4, 6);
    var postMat = new THREE.MeshStandardMaterial({ color: PAL.obsidian, emissive: PAL.deep, emissiveIntensity: 0.35, roughness: 0.78, metalness: 0.22, flatShading: true });
    var bandGeo = new THREE.TorusGeometry(0.46, 0.055, 6, 18);
    var bandMat = new THREE.MeshBasicMaterial({ color: PAL.cyan, toneMapped: false });
    var orbGeo = new THREE.OctahedronGeometry(0.62, 0);
    var orbMat = new THREE.MeshBasicMaterial({ color: PAL.magenta, toneMapped: false });
    var glowGeo = new THREE.CircleGeometry(3.6, 24);
    var glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: magentaTex ? 0.55 : 0.16, depthWrite: false, toneMapped: false });
    if (magentaTex) glowMat.map = magentaTex;
    var shaftGeo = new THREE.ConeGeometry(2.5, 7.5, 20, 1, true);
    var shaftMat = new THREE.MeshBasicMaterial({ color: PAL.magenta, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    var BEACONS = 20;
    var posts = new THREE.InstancedMesh(postGeo, postMat, BEACONS);
    var bands = new THREE.InstancedMesh(bandGeo, bandMat, BEACONS * 2);
    var orbs = new THREE.InstancedMesh(orbGeo, orbMat, BEACONS);
    var glows = new THREE.InstancedMesh(glowGeo, glowMat, BEACONS);
    var shafts = new THREE.InstancedMesh(shaftGeo, shaftMat, BEACONS);
    var bp = 0, bandN = 0;
    for (var bi = 0; bi < BEACONS; bi++) {
      var ba = (bi / BEACONS) * Math.PI * 2 + 0.2;
      var bx = A.pit[0] + Math.cos(ba) * A.pitR * 1.16, bz = A.pit[1] + Math.sin(ba) * A.pitR * 1.16;
      if (nearCastleFootprint(bx, bz, 4) || nearCauseway(bx, bz, 9)) { counts.rejected++; continue; }
      var by = seat(bx, bz, 0.3 * UU); if (by === null) { counts.rejected++; continue; }
      var bh = 0.92 + (bi % 3) * 0.14;
      eul.set(0, ba, 0); q.setFromEuler(eul);
      v3.set(bx, by + 2.2 * UU * bh, bz); s3.set(UU, UU * bh, UU); m4.compose(v3, q, s3); posts.setMatrixAt(bp, m4);
      eul.set(-Math.PI / 2, 0, 0); q.setFromEuler(eul);
      [1.1, 3.15].forEach(function (hh) {
        v3.set(bx, by + hh * UU * bh, bz); s3.set(UU, UU, UU); m4.compose(v3, q, s3); bands.setMatrixAt(bandN++, m4);
      });
      eul.set(0, ba, 0); q.setFromEuler(eul);
      v3.set(bx, by + (4.4 * bh + 0.55) * UU, bz); s3.set(UU, UU * 1.45, UU); m4.compose(v3, q, s3); orbs.setMatrixAt(bp, m4);
      v3.set(bx, by + (4.4 * bh - 2.6) * UU, bz); s3.set(UU, UU, UU); m4.compose(v3, q, s3); shafts.setMatrixAt(bp, m4);
      eul.set(-Math.PI / 2, 0, 0); q.setFromEuler(eul);
      v3.set(bx, by + 0.34 * UU, bz); s3.set(UU, UU, UU); m4.compose(v3, q, s3); glows.setMatrixAt(bp, m4);
      addShadow(bx, by, bz, 1.7 * UU);
      bp++;
    }
    posts.count = bp; bands.count = bandN; orbs.count = bp; glows.count = bp; shafts.count = bp; counts.beacons = bp;
    [posts, bands, orbs, glows, shafts].forEach(function (m) { m.instanceMatrix.needsUpdate = true; group.add(m); });

    /* ── approach sentinels: paired standing stones on the south rim route
       to the overlook, growing toward it, plus gate-flank sentinels outside
       the plinth. The causeway itself stays clear. ── */
    var markGeo = new THREE.CylinderGeometry(0.42, 0.9, 2.4, 5);
    var markMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: PAL.violet, emissiveIntensity: 0.2, roughness: 0.82, metalness: 0.12, flatShading: true });
    var markTipGeo = new THREE.OctahedronGeometry(0.34, 0);
    var MARKS = 14;
    var marks = new THREE.InstancedMesh(markGeo, markMat, MARKS * 2 + 4);
    var markTips = new THREE.InstancedMesh(markTipGeo, orbMat, MARKS * 2 + 4);
    var mp = 0;
    function addSentinel(x, z, hScale, yaw) {
      if (mp >= MARKS * 2 + 4) return;
      var y = seat(x, z, 0.35 * UU); if (y === null) { counts.rejected++; return; }
      eul.set((rand() - 0.5) * 0.07, yaw, (rand() - 0.5) * 0.07); q.setFromEuler(eul);
      v3.set(x, y + 0.85 * UU * hScale, z); s3.set(UU, UU * hScale, UU); m4.compose(v3, q, s3); marks.setMatrixAt(mp, m4);
      col.setHex(0x2a2145).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.07); marks.setColorAt(mp, col);
      v3.set(x, y + (2.4 * hScale + 0.22) * UU, z); s3.set(UU * 0.55, UU * 0.85, UU * 0.55); m4.compose(v3, q, s3); markTips.setMatrixAt(mp, m4);
      addShadow(x, y, z, 2.2 * UU);
      mp++;
    }
    for (var mi = 0; mi < MARKS; mi++) {
      var t = mi / (MARKS - 1);
      var ang2 = Math.PI / 2 + (t - 0.5) * 2.15; // south rim arc (game +z is south)
      var mx2 = A.pit[0] + Math.cos(ang2) * A.pitR * 1.22, mz2 = A.pit[1] + Math.sin(ang2) * A.pitR * 1.22;
      var mh = 0.85 + (1 - Math.abs(t - 0.5) * 2) * 0.55; // tallest near the overlook centre
      var tx2 = -Math.sin(ang2), tz2 = Math.cos(ang2);
      [-1, 1].forEach(function (side) {
        var sx2 = mx2 + tx2 * side * 3.1 * UU, sz2 = mz2 + tz2 * side * 3.1 * UU;
        if (nearCauseway(sx2, sz2, 9)) return;
        addSentinel(sx2, sz2, mh, ang2 + side * 0.12);
      });
    }
    [-1, 1].forEach(function (side) {
      addSentinel(A.gate[0] + side * 17 * UU, A.gate[1] + 20 * UU, 1.5, side * 0.2);
      addSentinel(A.castle[0] + side * 56 * UU, A.castle[1] + 40 * UU, 1.25, side * 0.35);
    });
    marks.count = mp; markTips.count = mp; counts.markers = mp;
    marks.instanceMatrix.needsUpdate = true; markTips.instanceMatrix.needsUpdate = true;
    if (marks.instanceColor) marks.instanceColor.needsUpdate = true;
    group.add(marks); group.add(markTips);

    /* ── glow pools: radial-falloff light on the rim floor, layered core +
       halo, irregular ellipses (no hard-edged discs, no particles) ── */
    var poolGeo = new THREE.CircleGeometry(9, 28);
    var poolMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: violetTex ? 0.62 : 0.3, depthWrite: false, toneMapped: false });
    if (violetTex) poolMat.map = violetTex;
    var haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: magentaTex ? 0.34 : 0.12, depthWrite: false, toneMapped: false });
    if (magentaTex) haloMat.map = magentaTex;
    var POOLS = 10;
    var pools = new THREE.InstancedMesh(poolGeo, poolMat, POOLS);
    var halos = new THREE.InstancedMesh(poolGeo, haloMat, POOLS);
    var pp = 0; guard = 0;
    while (pp < POOLS && guard < POOLS * 40) {
      guard++;
      var pa = rand() * Math.PI * 2, pr = A.pitR * (0.82 + rand() * 0.42);
      var px = A.pit[0] + Math.cos(pa) * pr, pz = A.pit[1] + Math.sin(pa) * pr;
      if (nearCastleFootprint(px, pz, 3) || nearCauseway(px, pz, 8)) { counts.rejected++; continue; }
      var py = seat(px, pz, 0.02 * UU); if (py === null) { counts.rejected++; continue; }
      var ps = (0.7 + rand() * 1.25) * UU, squash = 0.62 + rand() * 0.5, rot = rand() * Math.PI;
      eul.set(-Math.PI / 2, 0, rot); q.setFromEuler(eul);
      v3.set(px, py + 0.36 * UU, pz); s3.set(ps * 1.9, ps * 1.9 * squash, ps); m4.compose(v3, q, s3); halos.setMatrixAt(pp, m4);
      v3.set(px, py + 0.44 * UU, pz); s3.set(ps, ps * squash, ps); m4.compose(v3, q, s3); pools.setMatrixAt(pp, m4);
      pp++;
    }
    pools.count = pp; halos.count = pp; counts.pools = pp;
    pools.instanceMatrix.needsUpdate = true; halos.instanceMatrix.needsUpdate = true;
    group.add(halos); group.add(pools);
    shadows.count = shadowN; counts.shadows = shadowN; shadows.instanceMatrix.needsUpdate = true;
    group.add(shadows);

    scene.add(group);
    var camps = A.mode === 'terrain-void' ? campsForAnchor(A) : campsFor(cx, cz, R);
    var clock = 0;
    var orbBase = new THREE.Color(PAL.magenta);
    function update(t, dt) {
      if (!fin(dt) || dt < 0) return; // bad dt reads as the frozen frame
      clock += Math.min(dt, 0.25);
      orbMat.color.copy(orbBase).multiplyScalar(0.88 + 0.28 * Math.sin(clock * 1.7));
      glowMat.opacity = (magentaTex ? 0.5 : 0.13) + 0.06 * Math.sin(clock * 1.7);
      shaftMat.opacity = 0.06 + 0.025 * Math.sin(clock * 1.7 + 0.6);
      poolMat.opacity = (violetTex ? 0.56 : 0.26) + 0.08 * Math.sin(clock * 0.9);
      haloMat.opacity = (magentaTex ? 0.3 : 0.1) + 0.05 * Math.sin(clock * 0.9 + 0.8);
      veinMat.opacity = 0.44 + 0.1 * Math.sin(clock * 0.7 + 1.3);
      runeMat.opacity = 0.54 + 0.12 * Math.sin(clock * 0.8);
      shardMat.emissiveIntensity = 0.4 + 0.09 * Math.sin(clock * 0.7);
    }
    function stats() {
      return {
        center: [cx, cz], radius: R, anchorMode: A.mode,
        pit: A.pit, pitR: A.pitR, overlook: A.overlook, castle: A.castle, gate: A.gate,
        crystals: counts.crystals, clusters: counts.clusters, rocks: counts.rocks, beacons: counts.beacons,
        markers: counts.markers, pools: counts.pools, shadows: counts.shadows, veins: counts.veins,
        chips: counts.chips, silhouettes: counts.silhouettes, rejected: counts.rejected, camps: camps.length
      };
    }
    function dispose() {
      if (group.parent) group.parent.remove(group);
      group.traverse(function (m) {
        if (m.geometry && m.geometry.dispose) m.geometry.dispose();
        if (m.material && m.material.dispose) m.material.dispose();
      });
      [shadowTex, violetTex, magentaTex].forEach(function (t) { if (t && t.dispose) t.dispose(); });
    }
    return { group: group, update: update, camps: camps, stats: stats, dispose: dispose, _campsFor: campsFor, _voidRecord: voidRecord, _anchorFor: anchorFor };
  }

  root.buildWorldVoidRealm = build;
  root.WorldVoidRealm = { build: build, campsFor: campsFor, voidRecord: voidRecord, anchorFor: anchorFor };
})(typeof window !== 'undefined' ? window : globalThis);
