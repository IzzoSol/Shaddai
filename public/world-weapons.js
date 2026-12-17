/* world-weapons.js — the 7 agent weapons, built in code (no textures, no downloads, $0). Metres.
 *   const w = window.buildAgentWeapon({ THREE, agent: 'zerox', palette? });
 *     w.group        THREE.Group, the whole weapon (weapon space: +Y = blade/tip, -Z = edge/strike side, +Z = back of hand)
 *     w.grip         Object3D at the fist point inside the handle (identity rotation = weapon space)
 *     w.sheathe      back-socket offset {mode:'back'|'hand'|'hide', pos:[right,up,fwd] m from the chest bone, dir, face}
 *     w.emissiveMats MeshStandardMaterials with emissive → hand to _v4Sky.addEmissive (the ramp owns emissiveIntensity;
 *                    update() only scales the emissive COLOUR, so the two never fight)
 *     w.update(dt, state)  state = 'idle' | 'drawn' | 'attack' | 'charge' — glow, arcs, beam, chain, trail. Allocation-free.
 *     w.handleBox    Box3 of the handle in weapon space;  w.frame 'blade' (tip along thumb side) | 'arm' (along the forearm)
 *     extras: w.beam (NEXUS), w.chain (TURTLE verlet), w.trail + w.book + w.bookEnergy (QUILL), w.smash (PIKADON), w.energy (SHADDAI), w.arcs (ZEROX/TURTLE line pool)
 *   window.attachWeapon(w, skeletonRoot, { hand:'right', forward?, unitsPerMetre?, socket?, sheathed? })
 *     Finds the hand bone (Meshy/Mixamo 'RightHand', 'mixamorig:RightHand', UAL2 'hand_r', Blender 'hand.R', Biped
 *     'Bip01 R Hand', else a named socket). Call at REST pose, right after load (like ual-retarget.js attachUAL).
 *   window.drawWeapon(w) / window.sheatheWeapon(w)  move the weapon between the hand mount and the back socket.
 *   window.findHandBone(root, side, socket?) / window.WEAPON_AGENTS
 */
(function () {
  'use strict';
  var AGENTS = ['zerox', 'nexus', 'pikadon', 'oracle', 'turtle', 'quill', 'shaddai'];
  var PALETTES = {
    zerox:   { glow: 0x19f0ff, glow2: 0xbffcff, steel: 0x8b9197, dark: 0x0e0f11, wrap: 0x2b2e33 },
    nexus:   { glow: 0x19e6d0, glow2: 0xff7a1a, steel: 0x77808a, dark: 0x1a1f25, wrap: 0x2c333b },
    pikadon: { glow: 0xff3b1f, glow2: 0xffa040, steel: 0x9aa1a9, dark: 0x5c0e12, wrap: 0x2c0d10 },
    oracle:  { glow: 0xb05cff, glow2: 0xeed8ff, steel: 0xb9a7d8, dark: 0x251438, wrap: 0x3c2560 },
    turtle:  { glow: 0x3dff6e, glow2: 0xc8ffd6, steel: 0x7f888e, dark: 0x16241b, wrap: 0x22382a },
    quill:   { glow: 0x3f7bff, glow2: 0xe8c45c, steel: 0xe8c45c, dark: 0x12162e, wrap: 0x1e2750 },
    shaddai: { glow: 0x00ff9c, glow2: 0xe8c45c, steel: 0xe8c45c, dark: 0x06080b, wrap: 0x0d1a14 }
  };
  var SHEATHE = {   // pos: [right, up, forward] metres from the chest bone; dir = where +Y (tip) points; face = where +Z points
    // 2026-12-01 refill-10 sheathe audit: mounts moved 2-3 cm farther off the back and
    // long weapons raised so tips/butts clear the run leg swing (capsule-screened + framed).
    zerox:   { mode: 'back', pos: [0.13, 0.14, -0.18], dir: [-0.45, -1, 0], face: [0, 0, -1] },
    nexus:   { mode: 'back', pos: [0.16, 0, -0.20], dir: [-0.25, -1, 0], face: [0, 0, -1] },   // laser gun holsters on the back, barrel down
    pikadon: { mode: 'back', pos: [0.04, -0.12, -0.18], dir: [-0.35, 1, 0], face: [0, 0, -1] },
    oracle:  { mode: 'back', pos: [0.02, 0.02, -0.20], dir: [0.34, 1, 0], face: [0, 0, -1] },
    turtle:  { mode: 'back', pos: [0.34, -0.28, -0.14], dir: [0.2, -1, 0.05], face: [1, 0, 0] },
    quill:   { mode: 'back', pos: [-0.14, 0.16, -0.20], dir: [0.5, -1, 0], face: [0, 0, -1] },
    shaddai: { mode: 'hide' }             // hand effect, nothing to carry
  };

  // ── attack profiles (pass11): each agent's weapon identity + the baked attack clip that reads with it ──
  // Baked clip keys are the council set (attack1 Left_Jab_from_Guard, attack2 Lunge_Spin_Kick, heavy
  // Sword_Heavy_Combo, kick Large_step_then_high_kick, combo Double_Combo_Attack). Measured dominant limb
  // (pass11 clip analysis): attack1 is a LEFT jab (LH peak 5.7 m/s, RH 1.3), so right-hand weapons read
  // with heavy/combo (RH-dominant swings); SHADDAI's sacred palm rings read with the jab. Phase -> weapon state:
  // windup charges, strike attacks, recovery returns to drawn (world-anim attackPhase drives the timing).
  var ATTACK_PROFILES = {
    zerox:   { weapon: 'cyan energy blade', clip: 'heavy',   limb: 'right' },
    nexus:   { weapon: 'laser gun', clip: 'aimfire', limb: 'right', pose: 'aim-fire' },
    pikadon: { weapon: 'sacred warhammer (baked LeftHand socket; procedural hammer skipped by the guard)', clip: 'heavy', limb: 'left', pose: 'hammer-smash' },
    oracle:  { weapon: 'twisted orb staff', clip: 'combo',   limb: 'right' },
    turtle:  { weapon: 'plasma shape flail', clip: 'combo', limb: 'right' },
    quill:   { weapon: 'book and quill feather', clip: 'heavy',  limb: 'right', pose: 'cast' },
    shaddai: { weapon: 'energy blasts and shockwaves', clip: 'attack1', limb: 'left', pose: 'energy-cast' }
  };
  var PHASE_STATES = { windup: 'charge', strike: 'attack', recover: 'drawn', idle: 'idle' };
  // 2026-12-04 projectile finite guard: a host-assigned or tampered size/speed
  // reads as the standard bolt (1) at every visual + spec seam, never NaNs a
  // scale or a bolt phase; valid table values (0.7/1/1.5, 0.7/1/1.35) pass through.
  // 2026-12-06: huge-finite sizes also cap — 1e308 passed the finite gate and
  // scaled a bolt/beam to 1e308. Cap 10 sits far above the real max (1.5).
  function projClean(v) { var n = +v; return isFinite(n) && n > 0 ? Math.min(n, 10) : 1; }
  // 2026-12-06: table lookups must read own entries only — 'constructor' and
  // friends are inherited Object members, and a truthiness lookup kept them:
  // geometry-less proposal/shield builds, functions returned from the
  // profile/phase/name seams, undefined style ids. Valid ids are own keys
  // and pass through bit-identically.
  function own(table, key) { return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined; }
  // 2026-12-06: huge finite clocks overflowed phase products (sin(time*30),
  // chargeT*20) into NaN scales/rotations. Weapon phase frequencies are
  // multiples of 0.05, so a 40π wrap preserves every phase read; charge
  // visuals saturate at 1.5 s, so chargeT caps there. Valid short clocks
  // stay bit-identical.
  var WEAPON_TIME_PERIOD = Math.PI * 40;
  function weaponTime(t, dt) {
    t = +t;
    if (!isFinite(t) || t < 0 || t > 1e6) t = 0;
    t += dt;
    if (t >= WEAPON_TIME_PERIOD) t %= WEAPON_TIME_PERIOD;
    return t;
  }
  function weaponChargeT(t, dt, charging) {
    if (!charging) return 0;
    t = +t;
    if (!isFinite(t) || t < 0) t = 0;
    t += dt;
    return t > 1.5 ? 1.5 : t;
  }

  // ── shared kit ──────────────────────────────────────────────────────────────────────────────────
  function kit(THREE, P) {
    var emissive = [], glows = [];
    var K = {
      THREE: THREE, P: P, emissive: emissive, glows: glows,
      std: function (color, o) {
        o = o || {};
        var m = new THREE.MeshStandardMaterial({ color: color, metalness: o.metal != null ? o.metal : 0.3, roughness: o.rough != null ? o.rough : 0.55, flatShading: !!o.flat });
        if (o.emissive != null) { m.emissive.setHex(o.emissive); m.emissiveIntensity = o.ei || 1; m.userData.emissiveBase = m.emissive.clone(); emissive.push(m); }
        return m;
      },
      glow: function (color, opacity) {
        var m = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, blending: THREE.AdditiveBlending, depthWrite: false });
        m.userData.opacityBase = opacity; glows.push(m); return m;
      },
      // parts merged per material → few draw calls. add(mat, geo, x,y,z, rx,ry,rz, sx,sy,sz, isHandle)
      parts: function () {
        var list = [], hb = new THREE.Box3(), tmp = new THREE.Box3(), e = new THREE.Euler(), q = new THREE.Quaternion(), mtx = new THREE.Matrix4();
        return {
          handleBox: hb,
          add: function (mat, geo, x, y, z, rx, ry, rz, sx, sy, sz, isHandle) {
            e.set(rx || 0, ry || 0, rz || 0); q.setFromEuler(e);
            mtx.compose(new THREE.Vector3(x || 0, y || 0, z || 0), q, new THREE.Vector3(sx || 1, sy || 1, sz || 1));
            var g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(mtx);
            if (isHandle) { g.computeBoundingBox(); tmp.copy(g.boundingBox); hb.union(tmp); }
            list.push({ mat: mat, geo: g }); return g;
          },
          build: function (parent) {
            var mats = [];
            list.forEach(function (it) { if (mats.indexOf(it.mat) < 0) mats.push(it.mat); });
            return mats.map(function (mat) {
              var geos = list.filter(function (it) { return it.mat === mat; }).map(function (it) { return it.geo; });
              var n = 0; geos.forEach(function (g) { n += g.attributes.position.count; });
              var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), o = 0;
              geos.forEach(function (g) {
                if (!g.attributes.normal) g.computeVertexNormals();
                pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.count * 3;
              });
              var bg = new THREE.BufferGeometry();
              bg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
              bg.computeBoundingSphere();
              var mesh = new THREE.Mesh(bg, mat); parent.add(mesh); return mesh;
            });
          }
        };
      },
      // loft closed rings (arrays of [x,y,z]) into an indexed skin (+ end caps as fans)
      loft: function (rings, caps) {
        var n = rings[0].length, pos = [], idx = [];
        rings.forEach(function (r) { r.forEach(function (p) { pos.push(p[0], p[1], p[2]); }); });
        for (var i = 0; i < rings.length - 1; i++) for (var j = 0; j < n; j++) {
          var a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n;
          idx.push(a, c, b, b, c, d);
        }
        if (caps) {
          var last = (rings.length - 1) * n;
          for (var k = 1; k < n - 1; k++) { idx.push(0, k, k + 1); idx.push(last, last + k + 1, last + k); }
        }
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
        g = g.toNonIndexed(); g.computeVertexNormals(); return g;
      },
      // pooled jittered lightning line strips
      arcs: function (parent, count, pts, color) {
        var mat = new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
        var pool = [];
        for (var i = 0; i < count; i++) {
          var arr = new Float32Array(pts * 3), g = new THREE.BufferGeometry(), at = new THREE.BufferAttribute(arr, 3);
          at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', at);
          var line = new THREE.Line(g, mat); line.visible = false; line.frustumCulled = false; parent.add(line);
          pool.push({ line: line, arr: arr, attr: at, life: 0, rejit: 0, a: 0, b: 0, c: 0 });
        }
        return { mat: mat, pool: pool, pts: pts, acc: 0 };
      }
    };
    return K;
  }

  // drive a pool: rate = spawns/s, fill(arc) writes arc.arr from arc.a/b/c seeds (called on spawn + re-jitter)
  function runArcs(A, dt, rate, fill, seed) {
    A.acc += dt * rate;
    if (rate <= 0) A.acc = 0;   // lane06r8: idle spends no leftover spawn credit — existing arcs finish, none spawn
    var pool = A.pool;
    for (var i = 0; i < pool.length; i++) {
      var a = pool[i];
      if (a.life <= 0 && A.acc >= 1) { A.acc -= 1; a.life = 0.06 + Math.random() * 0.12; seed(a); a.rejit = 0; }
      if (a.life > 0) {
        a.life -= dt; a.rejit -= dt;
        if (a.rejit <= 0) { fill(a); a.attr.needsUpdate = true; a.rejit = 0.035; }
        a.line.visible = a.life > 0;
      } else if (a.line.visible) a.line.visible = false;
    }
    if (A.acc > 2) A.acc = 2;
  }

  // ── all-weapons detail pass (2026-11-30) ────────────────────────────────────────────────────────
  // Presentation/rigging only: detailSpec names the built detail so tests and receipts can
  // prove every weapon was upgraded; customization descriptors carry style/freeze/size reads
  // for the host while damage, timing and prices stay outside this file.
  function detailSpec(w, family, features, pass) {
    w.detailSpec = { family: family, features: features.slice(), detailPass: pass || '2026-11-30' };
    return w.detailSpec;
  }
  // 2026-12-05: the visual seam fails closed on bad stats/colour — a caller
  // that hands it a customization where stats belong (the loadout fallback
  // when the stats module is absent) or tampered numbers must not NaN scales,
  // throw on a missing colour, or lose the ice freeze. Valid stats and
  // colours pass through bit-identically.
  // 2026-12-06: the customization seam caps tampered status numbers — a
  // 1e308 freeze/status rode the wrapper into every spec and w.freezeSeconds
  // (freezeNearest caps the effect at 4 s, but the spec lied). Caps match the
  // customization module's STATUS_SECONDS_MAX/TICKS_MAX (10 s / 100 ticks);
  // real maxima are 2 s (fire burn), 1 s (ice), 4 ticks. Valid stats pass
  // through bit-identically, keys included.
  function cleanStatusBlock(st, style) {
    if (st === undefined) return style === 'ice' ? { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' } : null;
    if (st === null) return null;
    if (typeof st !== 'object' || typeof st.type !== 'string' || !st.type) return style === 'ice' ? { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' } : null;
    var secs = +st.seconds;
    if (!isFinite(secs) || secs < 0 || secs > 10) secs = (st.type === 'freeze' && style === 'ice') ? 1 : 0;
    var out = { type: st.type, seconds: secs, read: typeof st.read === 'string' ? st.read : '' };
    if (Object.prototype.hasOwnProperty.call(st, 'ticks')) {
      var tk = +st.ticks;
      out.ticks = (!isFinite(tk) || Math.floor(tk) !== tk || tk < 0 || tk > 100) ? 0 : tk;
    }
    return out;
  }
  function statPos(v, fallback) { var n = +v; return isFinite(n) && n > 0 ? Math.min(n, 10) : fallback; }
  function cleanCustomPair(c, s) {
    var cc = c;
    if (!(typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color))) {
      cc = {}; for (var k in c) cc[k] = c[k];
      cc.color = (typeof c.color === 'number' && isFinite(c.color)) ? '#' + ('000000' + (c.color & 0xffffff).toString(16)).slice(-6) : '#19f0ff';
    }
    var fzN = +s.freezeSeconds;
    var cs = {
      freezeSeconds: isFinite(fzN) && fzN >= 0 ? Math.min(fzN, 10) : (c.style === 'ice' ? 1 : 0),
      status: cleanStatusBlock(s.status, c.style),
      reach: statPos(s.reach, 1),
      projectileSize: projClean(s.projectileSize),
      projectileSpeed: projClean(s.projectileSpeed),
      recoveryMul: statPos(s.recoveryMul, 1),
      arcWidth: statPos(s.arcWidth, 1)
    };
    return { c: cc, s: cs };
  }
  function attachCustomizationSeam(w, family) {
    var original = w.applyCustomizationVisual || null;
    w.customStyle = w.customStyle || 'base';
    w.freezeSeconds = w.freezeSeconds || 0;
    w.customStatus = w.customStatus || null;
    w.customReach = w.customReach || 1;
    w.customProjectileSize = w.customProjectileSize || 1;
    w.customProjectileSpeed = w.customProjectileSpeed || 1;
    w.applyCustomizationVisual = function (c, s) {
      if (!c || !s) return { family: family, style: w.customStyle, freezeSeconds: w.freezeSeconds || 0 };
      var pair = cleanCustomPair(c, s); c = pair.c; s = pair.s;
      var out = original ? original(c, s) : null;
      if (!original) {
        if (w.setCustomization) w.setCustomization(c);
        else if (w.setPlasmaStyle) { w.setPlasmaStyle(c.style === 'base' ? 'plasma' : c.style); if (w.setPlasmaColor) w.setPlasmaColor(c.color); }
      }
      w.customStyle = c.style;
      w.freezeSeconds = s.freezeSeconds;
      w.customStatus = s.status;
      w.customReach = s.reach;
      w.customProjectileSize = s.projectileSize;
      w.customProjectileSpeed = s.projectileSpeed;
      if (w.projectileSize != null) w.projectileSize = s.projectileSize;
      if (w.projectileSpeed != null) w.projectileSpeed = s.projectileSpeed;
      return out || { family: family, style: c.style, freezeSeconds: s.freezeSeconds, reach: s.reach, projectileSize: s.projectileSize, projectileSpeed: s.projectileSpeed };
    };
    return w;
  }
  var DEFAULT_DETAIL_FEATURES = {
    zerox: ['layered emitter hilt', 'diamond wrap scales', 'pommel crystal', 'grip rings', 'glowing emitter rings', 'emitter fins and vents', '7-point energy blade section', 'segmented energy bands', 'blade core channel', 'swing trail ribbon'],
    oracle: ['twisted lofted shaft', 'burl knots', 'sacred diamond inlays', '5-claw crown', 'crown collar', 'pulsing orb core', 'sacred ring stack', 'orb spike rings', 'butt ferrule', 'pommel gem'],
    turtle: ['segmented grip rings', 'spiral plasma conduit', 'guard collar gems', 'claw pommel', 'chain link segments', 'chain glow line', 'spiked plasma ball', 'four plasma forms', 'form morph shell']
  };

  // ── ZEROX: cyan energy blade (Israel reference 2026-11-30) ──────────────────────────────────────
  // Sleek straight energy blade: bright near-white core, clean cyan edge, layered glow falloff,
  // dark emitter hilt. Ignites on draw and extinguishes on sheathe. Presentation + rigging only:
  // the heavy clip, hit frames, damage and timing stay with the existing host/combat core.
  // Styles mirror world-weapon-customization.js: fire/ice/plasma, ice freezeSeconds = 1,
  // longer blade = faster tip/swing read with slower reset + narrower arc, bigger = slower read.
  var BL0 = 0.115, BL = 0.70;                           // emitter mouth / blade length
  function bladeW(t) { return 0.046 * (1 - 0.18 * t); }
  var ZEROX_BLADE_STYLES = {
    base:   { id: 'base',   name: 'Cyan energy', glow: 0x19f0ff, glow2: 0xbffcff, core: 0xeaffff, freezeSeconds: 0, status: null },
    plasma: { id: 'plasma', name: 'Plasma',      glow: 0x19f0ff, glow2: 0xd8fbff, core: 0xffffff, freezeSeconds: 0, status: { type: 'plasma', seconds: 0, read: 'energy bolts' } },
    fire:   { id: 'fire',   name: 'Fire',        glow: 0xff7a1a, glow2: 0xffd9a0, core: 0xfff3d6, freezeSeconds: 0, status: { type: 'burn', seconds: 2, ticks: 4, read: 'ember ticks' } },
    ice:    { id: 'ice',    name: 'Ice',         glow: 0x7de8ff, glow2: 0xeafcff, core: 0xffffff, freezeSeconds: 1, status: { type: 'freeze', seconds: 1, read: 'frozen solid' } }
  };
  var ZEROX_BLADE_LENGTHS = { short: 0.85, standard: 1, long: 1.2 };
  var ZEROX_PROJECTILES = { small: { size: 0.7, speed: 1.35 }, standard: { size: 1, speed: 1 }, big: { size: 1.5, speed: 0.7 } };
  function buildZerox(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var steel = K.std(0x20262e, { metal: 0.85, rough: 0.32, flat: true }), core = K.std(P.dark, { metal: 0.1, rough: 0.95 }),
      wrap = K.std(P.wrap, { metal: 0.05, rough: 0.85, flat: true }),
      bladeM = K.std(0x9ffcff, { metal: 0.1, rough: 0.2, emissive: P.glow, ei: 2.0, flat: true }),
      edgeM = K.std(0xf4feff, { metal: 0, rough: 0.15, emissive: P.glow2, ei: 2.4, flat: true }),
      coreM = K.std(0xffffff, { metal: 0, rough: 0.1, emissive: P.glow2, ei: 2.8, flat: true }),
      emitterM = K.std(0x0b2b33, { metal: 0.3, rough: 0.35, emissive: P.glow, ei: 1.8, flat: true });
    // dark hilt: oval core + diamond wrap scales (rows offset half a cell, gaps show the dark core)
    var HL = 0.25, H0 = -0.195, R = 0.0155;
    parts.add(core, new T.CylinderGeometry(R, R * 1.05, HL, 10, 1), 0, H0 + HL / 2, 0, 0, 0, 0, 0.82, 1, 1, true);
    var rows = 9, cols = 8, dy = HL / rows, da = Math.PI * 2 / cols, dpos = [];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var a0 = (c + (r % 2) * 0.5) * da, y = H0 + (r + 0.5) * dy, hw = da * 0.43, hh = dy * 0.47;
      var pt = function (ang, yy, rr) { return [Math.cos(ang) * rr * 0.82, yy, Math.sin(ang) * rr]; };
      var L = pt(a0 - hw, y, R + 0.001), Rr = pt(a0 + hw, y, R + 0.001), U = pt(a0, y + hh, R + 0.001), D = pt(a0, y - hh, R + 0.001), C = pt(a0, y, R + 0.0038);
      [[L, C, U], [U, C, Rr], [Rr, C, D], [D, C, L]].forEach(function (tri) { tri.forEach(function (p) { dpos.push(p[0], p[1], p[2]); }); });
    }
    var dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(dpos, 3)); dg.computeVertexNormals();
    parts.add(wrap, dg, 0, 0, 0, 0, 0, 0, 1, 1, 1, true);
    parts.add(steel, new T.CylinderGeometry(0.0165, 0.0165, 0.022, 10, 1), 0, H0 - 0.009, 0, 0, 0, 0, 0.84, 1, 1);   // pommel
    parts.add(emitterM, new T.OctahedronGeometry(0.009, 0), 0, H0 - 0.024, 0, 0, 0, 0, 1, 1.35, 1);                  // pommel crystal
    parts.add(steel, new T.CylinderGeometry(0.017, 0.016, 0.018, 10, 1), 0, H0 + HL + 0.008, 0, 0, 0, 0, 0.84, 1, 1); // collar
    [-0.155, -0.03, 0.04].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.0165, 0.0022, 4, 14), 0, ry, 0, Math.PI / 2, 0, 0, 0.84, 1, 1); }); // grip rings
    // emitter: layered dark mouth, steel steps, glowing rings, angled fins and side vents
    parts.add(steel, new T.CylinderGeometry(0.024, 0.02, 0.014, 12, 1), 0, 0.058, 0);
    parts.add(core, new T.CylinderGeometry(0.02, 0.017, 0.05, 12, 1), 0, 0.086, 0);
    parts.add(steel, new T.CylinderGeometry(0.022, 0.019, 0.01, 12, 1), 0, 0.104, 0);
    parts.add(emitterM, new T.TorusGeometry(0.021, 0.0035, 5, 18), 0, 0.096, 0, Math.PI / 2, 0, 0);
    parts.add(emitterM, new T.TorusGeometry(0.017, 0.0025, 5, 18), 0, 0.112, 0, Math.PI / 2, 0, 0);
    parts.add(steel, new T.BoxGeometry(0.007, 0.062, 0.02), 0.028, 0.088, 0, 0, 0, -0.22);
    parts.add(steel, new T.BoxGeometry(0.007, 0.062, 0.02), -0.028, 0.088, 0, 0, 0, 0.22);
    parts.add(emitterM, new T.BoxGeometry(0.004, 0.018, 0.006), 0.02, 0.082, -0.012);
    parts.add(emitterM, new T.BoxGeometry(0.004, 0.018, 0.006), -0.02, 0.082, -0.012);
    parts.add(emitterM, new T.BoxGeometry(0.004, 0.012, 0.006), 0.02, 0.082, 0.012);
    parts.add(emitterM, new T.BoxGeometry(0.004, 0.012, 0.006), -0.02, 0.082, 0.012);
    parts.build(g);
    // blade group anchored at the emitter mouth so ignite/length scale grows from the hilt
    var bladeGroup = new T.Group(); bladeGroup.position.set(0, BL0, 0); g.add(bladeGroup);
    var bparts = K.parts();
    var N = 24, rings = [];
    for (var i = 0; i <= N; i++) {
      var t = i / N, yb = t * BL, wv = bladeW(t), th = 0.010 * (1 - 0.35 * t);
      var tk = Math.max(0, (t - 0.88) / 0.12), zs = wv / 2, ze = -wv / 2 + tk * tk * wv * 0.96;
      var zr = zs - (zs - ze) * 0.30, zf = zs - (zs - ze) * 0.62;   // ridge + fuller steps: a detailed 7-point section
      if (i === N) th = 0.0008;
      rings.push([[-th / 2, yb, zs], [-th * 0.58, yb, zr], [-th * 0.34, yb, zf], [0, yb, ze], [th * 0.34, yb, zf], [th * 0.58, yb, zr], [th / 2, yb, zs]]);
    }
    var bg = K.loft(rings, true);
    bparts.add(bladeM, bg);
    // longitudinal energy channels: white core, clean edge, spine line and twin side rails
    bparts.add(coreM, new T.BoxGeometry(0.010, BL * 0.92, 0.0035), 0, BL * 0.46, -0.001);
    bparts.add(coreM, new T.ConeGeometry(0.006, 0.09, 4, 1), 0, BL - 0.035, -0.004, 0, Math.PI / 4, 0, 1, 1, 0.45);
    bparts.add(edgeM, new T.BoxGeometry(0.004, BL * 0.94, 0.004), 0, BL * 0.47, -0.0205);
    bparts.add(bladeM, new T.BoxGeometry(0.003, BL * 0.9, 0.003), 0, BL * 0.45, 0.0205);
    bparts.add(edgeM, new T.BoxGeometry(0.003, BL * 0.9, 0.006), 0.007, BL * 0.45, -0.006);
    bparts.add(edgeM, new T.BoxGeometry(0.003, BL * 0.9, 0.006), -0.007, BL * 0.45, -0.006);
    // segmented energy bands across the blade, denser near the emitter
    [0.10, 0.22, 0.35, 0.48, 0.60].forEach(function (by, bi) {
      bparts.add(edgeM, new T.BoxGeometry(0.014 - bi * 0.001, 0.005, 0.05 - bi * 0.002), 0, by, -0.001);
      bparts.add(coreM, new T.BoxGeometry(0.005, 0.007, 0.008), 0, by, -0.019);
    });
    var bladeMeshes = bparts.build(bladeGroup);
    var shellMats = [];
    var shell1 = new T.Mesh(bg.clone(), K.glow(P.glow, 0.26)); shell1.scale.set(2.6, 1.01, 1.3); bladeGroup.add(shell1); shellMats.push(shell1.material);
    var shell2 = new T.Mesh(bg.clone(), K.glow(P.glow, 0.11)); shell2.scale.set(4.4, 1.02, 1.8); bladeGroup.add(shell2); shellMats.push(shell2.material);
    var coreHalo = new T.Mesh(new T.BoxGeometry(0.03, BL * 0.94, 0.014), K.glow(P.glow, 0.20)); coreHalo.position.set(0, BL * 0.47, -0.002); bladeGroup.add(coreHalo); shellMats.push(coreHalo.material);
    var emitterGlow = new T.Mesh(new T.SphereGeometry(0.035, 10, 8), K.glow(P.glow, 0.5)); emitterGlow.position.set(0, BL0, 0); g.add(emitterGlow);
    w.blade = bladeGroup; w.bladeMeshes = bladeMeshes; w.emitterGlow = emitterGlow;
    w.handleBox = parts.handleBox; w.grip.position.set(0, -0.03, 0);
    var A = K.arcs(g, 9, 11, P.glow2); w.arcs = A;
    // swing trail ribbon (same preallocated language as QUILL's ink trail, cyan energy colours)
    var TN = 18, tw = new Float32Array(TN * 6), tpos = new Float32Array(TN * 6), tcol = new Float32Array(TN * 6), tidx = [];
    var cGlow = new T.Color(P.glow), cEdge = new T.Color(P.glow2), cTmp = new T.Color(), cWhite = new T.Color(0xffffff);
    function writeTrailColors() {
      for (var ci = 0; ci < TN; ci++) {
        var f = 1 - ci / (TN - 1), o0 = ci * 6, o1 = o0 + 3;
        tcol[o0] = cGlow.r * f; tcol[o0 + 1] = cGlow.g * f; tcol[o0 + 2] = cGlow.b * f;
        tcol[o1] = cEdge.r * f; tcol[o1 + 1] = cEdge.g * f; tcol[o1 + 2] = cEdge.b * f;
      }
    }
    writeTrailColors();
    for (var ti = 0; ti < TN - 1; ti++) { var ta = ti * 2; tidx.push(ta, ta + 1, ta + 2, ta + 1, ta + 3, ta + 2); }
    var tg = new T.BufferGeometry(), tattr = new T.BufferAttribute(tpos, 3), cattr = new T.BufferAttribute(tcol, 3);
    tattr.setUsage(T.DynamicDrawUsage); cattr.setUsage(T.DynamicDrawUsage);
    tg.setAttribute('position', tattr); tg.setAttribute('color', cattr); tg.setIndex(tidx);
    var tmat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    var trail = new T.Mesh(tg, tmat); trail.frustumCulled = false; trail.visible = false; g.add(trail);
    var tipL = new T.Vector3(0, BL0 + BL, -0.01), midL = new T.Vector3(0, BL0 + BL * 0.45, -0.01), tv = new T.Vector3(), tinv = new T.Matrix4(), tInited = false, tGain = 0;
    w.trail = trail;
    // customization state (presentation tradeoffs; combat numbers stay with the host/combat core)
    var ignite = 1, lengthFactor = 1, sizeFactor = 1, swingReadFactor = 1;
    w.bladeStyles = ZEROX_BLADE_STYLES; w.bladeStyle = 'plasma'; w.bladeColor = P.glow;
    w.bladeFreezeSeconds = 0; w.freezeSeconds = 0; w.bladeStatus = ZEROX_BLADE_STYLES.plasma.status;
    w.bladeLengthFactor = 1; w.bladeSizeFactor = 1; w.swingReadFactor = 1;
    w.bladeRecoveryMul = 1; w.bladeArcWidth = 1; w.projectileSize = 1; w.projectileSpeed = 1;
    w.bladeIgnite = 1; w.bladeLit = true;
    function applyBladeScale() {
      bladeGroup.visible = ignite > 0.02;
      bladeGroup.scale.set(sizeFactor, Math.max(0.001, ignite * lengthFactor), sizeFactor);
      tipL.set(0, BL0 + BL * lengthFactor, -0.01); midL.set(0, BL0 + BL * lengthFactor * 0.45, -0.01);
    }
    function refreshTradeoff() {
      swingReadFactor = Math.max(0.55, Math.min(1.35, lengthFactor / sizeFactor));
      w.bladeLengthFactor = lengthFactor; w.bladeSizeFactor = sizeFactor; w.swingReadFactor = swingReadFactor;
      w.bladeRecoveryMul = 1 + (lengthFactor - 1) * 0.5; w.bladeArcWidth = 1 / lengthFactor;
      applyBladeScale();
    }
    function setMatBase(m, hex) { m.emissive.setHex(hex); if (m.userData && m.userData.emissiveBase) m.userData.emissiveBase.setHex(hex); }
    function applyBladeColor(hex, edgeHex, coreHex) {
      w.bladeColor = hex;
      setMatBase(bladeM, hex); setMatBase(emitterM, hex); setMatBase(edgeM, edgeHex); setMatBase(coreM, coreHex);
      bladeM.color.setHex(hex); emitterM.color.setHex(hex);
      for (var si = 0; si < shellMats.length; si++) shellMats[si].color.setHex(hex);
      emitterGlow.material.color.setHex(hex); A.mat.color.setHex(edgeHex);
      cGlow.setHex(hex); cEdge.setHex(edgeHex); writeTrailColors(); cattr.needsUpdate = true;
    }
    function parseBladeColor(hex) {
      var c = (typeof hex === 'number') ? hex : parseInt(String(hex || '').replace('#', ''), 16);
      return isFinite(c) ? c : w.bladeColor;
    }
    w.setBladeColor = function (hex) {
      var c = parseBladeColor(hex);
      var edgeHex = cTmp.setHex(c).lerp(cWhite, 0.68).getHex();
      var coreHex = cTmp.setHex(c).lerp(cWhite, 0.86).getHex();
      applyBladeColor(c, edgeHex, coreHex);
      return c;
    };
    w.setBladeStyle = function (id) {
      var st = own(ZEROX_BLADE_STYLES, String(id || '').toLowerCase()) || ZEROX_BLADE_STYLES.plasma;
      w.bladeStyle = st.id; w.bladeFreezeSeconds = st.freezeSeconds; w.freezeSeconds = st.freezeSeconds; w.bladeStatus = st.status;
      applyBladeColor(st.glow, st.glow2, st.core);
      return st.id;
    };
    w.setBladeLength = function (v) {
      var f = (typeof v === 'string') ? ZEROX_BLADE_LENGTHS[v.toLowerCase()] : +v;
      if (!isFinite(f)) f = 1;
      lengthFactor = Math.max(0.85, Math.min(1.2, f)); refreshTradeoff();
      return lengthFactor;
    };
    w.setBladeSize = function (v) {
      var f = +v; if (!isFinite(f)) f = 1;
      sizeFactor = Math.max(0.8, Math.min(1.4, f)); refreshTradeoff();
      return sizeFactor;
    };
    w.bladeCustomization = function () {
      return { style: w.bladeStyle, color: w.bladeColor, lengthFactor: lengthFactor, sizeFactor: sizeFactor, swingReadFactor: swingReadFactor, recoveryMul: w.bladeRecoveryMul, arcWidth: w.bladeArcWidth, freezeSeconds: w.bladeFreezeSeconds, status: w.bladeStatus, projectileSize: projClean(w.projectileSize), projectileSpeed: projClean(w.projectileSpeed) };
    };
    w.customizeBlade = function (o) {
      o = o || {};
      if (o.style) w.setBladeStyle(o.style);
      if (o.color != null) w.setBladeColor(o.color);
      if (o.length != null) w.setBladeLength(o.length);
      if (o.size != null) w.setBladeSize(o.size);
      if (o.projectile != null) { var pj = own(ZEROX_PROJECTILES, String(o.projectile).toLowerCase()) || ZEROX_PROJECTILES.standard; w.projectileSize = pj.size; w.projectileSpeed = pj.speed; }
      return w.bladeCustomization();
    };
    // seam for world-weapon-customization.js applyToWeapon: stats stay the source of truth there;
    // this only mirrors them into the blade's visible length/read and status descriptor.
    w.applyCustomizationVisual = function (c, s) {
      if (!c || !s) return w.bladeCustomization();
      w.bladeStyle = c.style; w.bladeFreezeSeconds = s.freezeSeconds; w.freezeSeconds = s.freezeSeconds; w.bladeStatus = s.status;
      w.projectileSize = s.projectileSize; w.projectileSpeed = s.projectileSpeed;
      w.setBladeLength(s.reach);
      w.bladeRecoveryMul = s.recoveryMul; w.bladeArcWidth = s.arcWidth;
      w.setBladeColor(parseInt(String(c.color || '#19f0ff').replace('#', ''), 16));
      return w.bladeCustomization();
    };
    w._drawnChanged = function (drawn) { if (!drawn) { tGain = 0; trail.visible = false; } };
    refreshTradeoff();
    var fill = function (a) {   // a.a = start t, a.b = span t, a.c = side
      var arr = a.arr, n = A.pts;
      for (var k = 0; k < n; k++) {
        var tt = a.a + a.b * k / (n - 1), wv = bladeW(tt) * sizeFactor, end = (k === 0 || k === n - 1);
        arr[k * 3] = (Math.random() - 0.5) * (end ? 0.006 : 0.02);
        arr[k * 3 + 1] = BL0 + tt * BL * lengthFactor;
        arr[k * 3 + 2] = a.c * wv * 0.5 + (end ? 0 : (Math.random() - 0.5) * 0.04);
      }
    };
    var seed = function (a) { a.b = 0.12 + Math.random() * 0.3; a.a = Math.random() * (0.97 - a.b); a.c = Math.random() * 2 - 1; };
    w._fx = function (dt, st) {
      var target = (w.drawn || st === 'drawn' || st === 'attack' || st === 'charge') ? 1 : 0;
      ignite += (target - ignite) * (1 - Math.exp(-dt * 18));
      if (Math.abs(target - ignite) < 0.001) ignite = target;
      w.bladeIgnite = ignite; w.bladeLit = ignite > 0.98; applyBladeScale();
      var lit = ignite > 0.5;
      var rate = !lit ? 0 : st === 'attack' ? 34 * swingReadFactor : st === 'charge' ? (24 + w.chargeT * 20) * swingReadFactor : st === 'drawn' ? 6 : 0;
      runArcs(A, dt, rate, fill, seed);
      w.flicker = 0.94 + Math.random() * (st === 'idle' ? 0.02 : 0.12);
      emitterGlow.scale.setScalar(0.8 + ignite * 0.5 + (st === 'charge' ? Math.min(w.chargeT, 1.5) * 0.25 : 0));
      // trail: world-space tip/mid samples rewritten into weapon space (preallocated, no THREE access)
      g.updateWorldMatrix(true, false);
      var mw = g.matrixWorld, emit = lit && (st === 'attack' || st === 'charge');
      tGain += ((emit ? 1 : 0) - tGain) * (1 - Math.exp(-dt * (emit ? 15 : 4.5) * swingReadFactor));
      tw.copyWithin(6, 0, (TN - 1) * 6);
      tv.copy(tipL).applyMatrix4(mw); tw[0] = tv.x; tw[1] = tv.y; tw[2] = tv.z;
      tv.copy(midL).applyMatrix4(mw); tw[3] = tv.x; tw[4] = tv.y; tw[5] = tv.z;
      if (!tInited || !emit) { for (var k = 6; k < TN * 6; k++) tw[k] = tw[k % 6] * (emit ? 0 : 0.35) + tw[k] * (emit ? 1 : 0.65); tInited = true; }
      trail.visible = tGain > 0.01; tmat.opacity = 0.8 * tGain;
      if (!trail.visible) return;
      tinv.copy(mw).invert();
      for (var p = 0; p < TN * 2; p++) { tv.fromArray(tw, p * 3).applyMatrix4(tinv); tpos[p * 3] = tv.x; tpos[p * 3 + 1] = tv.y; tpos[p * 3 + 2] = tv.z; }
      tattr.needsUpdate = true;
    };
  }

  // ── NEXUS: handheld laser gun (frame 'blade': grip in the fist, barrel along +Y = forward) ─────────
  // Owner 2026-11-28: "I want nexus to have a laser gun" — replaces the wrist cannon with a proper
  // hand-held gun: grip + trigger guard at the fist, receiver, barrel, muzzle lens; the beam fires
  // from the muzzle on the strike frame with an impact glow at the beam's end. Damage unchanged.
  function buildNexus(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var gun = new T.Group(); gun.name = 'nexus_laser_gun'; g.add(gun); w.gun = gun;
    var shellM = K.std(P.dark, { metal: 0.6, rough: 0.4, flat: true }), steel = K.std(P.steel, { metal: 0.85, rough: 0.3, flat: true }),
      teal = K.std(0x0d4a44, { emissive: P.glow, ei: 1.5 }), orange = K.std(0x4a2008, { emissive: P.glow2, ei: 1.6 });
    // grip: angled handle BELOW the receiver (weapon -Z; rigging r3 grip audit: the old handle ran
    // along the barrel axis, so the fist draped over the receiver instead of wrapping a pistol grip)
    parts.add(shellM, new T.BoxGeometry(0.032, 0.042, 0.11), 0, -0.01, -0.05, 0.32, 0, 0, 1, 1, 1, true);
    parts.add(steel, new T.BoxGeometry(0.036, 0.046, 0.014), 0, 0.008, -0.104, 0.32, 0, 0);                       // grip base plate
    parts.add(steel, new T.TorusGeometry(0.02, 0.004, 4, 10), 0, 0.018, -0.032, 0, Math.PI / 2, 0);               // trigger guard
    parts.add(orange, new T.BoxGeometry(0.006, 0.006, 0.02), 0, 0.012, -0.038);                                   // trigger
    // receiver + top rail + sight
    parts.add(shellM, new T.BoxGeometry(0.052, 0.2, 0.07), 0, 0.06, 0);                                           // receiver
    parts.add(steel, new T.BoxGeometry(0.03, 0.17, 0.014), 0, 0.065, 0.042);                                      // top rail plate
    parts.add(steel, new T.BoxGeometry(0.006, 0.03, 0.03), 0, 0.14, 0.055);                                       // front sight post
    parts.add(teal, new T.BoxGeometry(0.008, 0.008, 0.008), 0, 0.155, 0.055);                                     // sight dot
    parts.add(steel, new T.BoxGeometry(0.04, 0.03, 0.05), 0, -0.035, 0);                                          // receiver underside / mag well
    parts.add(teal, new T.BoxGeometry(0.034, 0.07, 0.05), 0, -0.085, -0.004);                                     // power cell (glows)
    for (var i = 0; i < 3; i++) {
      parts.add(orange, new T.BoxGeometry(0.006, 0.016, 0.026), 0.028, 0.0 + i * 0.04, 0);
      parts.add(orange, new T.BoxGeometry(0.006, 0.016, 0.026), -0.028, 0.0 + i * 0.04, 0);
    }
    [-1, 1].forEach(function (sx) {                                                                                  // side armour fins
      parts.add(shellM, new T.BoxGeometry(0.01, 0.13, 0.04), sx * 0.032, 0.05, -0.012, 0, 0, sx * 0.06);
      parts.add(teal, new T.BoxGeometry(0.004, 0.09, 0.005), sx * 0.038, 0.05, -0.028, 0, 0, sx * 0.06);
    });
    // barrel + muzzle
    parts.add(steel, new T.CylinderGeometry(0.026, 0.032, 0.05, 10, 1), 0, 0.185, 0.004);                        // barrel shroud
    parts.add(steel, new T.CylinderGeometry(0.02, 0.023, 0.11, 10, 1), 0, 0.26, 0.004);                          // barrel
    parts.add(orange, new T.TorusGeometry(0.024, 0.005, 4, 14), 0, 0.315, 0.004, Math.PI / 2, 0, 0);             // muzzle ring
    parts.add(teal, new T.CylinderGeometry(0.015, 0.015, 0.006, 10, 1), 0, 0.316, 0.004);                         // lens
    parts.add(teal, new T.BoxGeometry(0.005, 0.07, 0.005), 0.022, 0.25, 0.004);
    parts.add(teal, new T.BoxGeometry(0.005, 0.07, 0.005), -0.022, 0.25, 0.004);
    parts.add(shellM, new T.BoxGeometry(0.04, 0.07, 0.05), 0, -0.085, 0.005, -0.2, 0, 0);                          // stock stub
    // detail pass: receiver bevel plates, cooling vents, charge pips, barrel rings, muzzle petals
    [-1, 1].forEach(function (sx) {
      parts.add(steel, new T.BoxGeometry(0.006, 0.15, 0.012), sx * 0.029, 0.055, 0.032, 0, 0, sx * 0.04);
      parts.add(shellM, new T.BoxGeometry(0.008, 0.11, 0.018), sx * 0.031, 0.045, -0.018, 0, 0, sx * -0.05);
      for (var vi = 0; vi < 4; vi++) parts.add(steel, new T.BoxGeometry(0.004, 0.012, 0.03), sx * 0.034, 0.005 + vi * 0.032, 0.018);
      parts.add(teal, new T.BoxGeometry(0.004, 0.13, 0.004), sx * 0.037, 0.055, -0.004);
    });
    for (var pi = 0; pi < 5; pi++) parts.add(pi < 3 ? teal : orange, new T.BoxGeometry(0.007, 0.014, 0.004), -0.016 + pi * 0.008, -0.025, 0.037);
    parts.add(steel, new T.TorusGeometry(0.023, 0.004, 4, 14), 0, 0.225, 0.004, Math.PI / 2, 0, 0);
    parts.add(steel, new T.TorusGeometry(0.021, 0.0035, 4, 14), 0, 0.275, 0.004, Math.PI / 2, 0, 0);
    parts.add(teal, new T.TorusGeometry(0.017, 0.0025, 4, 14), 0, 0.3, 0.004, Math.PI / 2, 0, 0);
    for (var mi = 0; mi < 6; mi++) { var ma = mi * Math.PI / 3; parts.add(steel, new T.BoxGeometry(0.006, 0.018, 0.01), Math.cos(ma) * 0.024, 0.322, 0.004 + Math.sin(ma) * 0.024, 0, -ma, 0.25); }
    [-0.075, -0.045, -0.015].forEach(function (gz) { parts.add(steel, new T.BoxGeometry(0.037, 0.008, 0.006), 0, -0.006, gz, 0.32, 0, 0); });
    parts.add(orange, new T.OctahedronGeometry(0.009, 0), 0, -0.11, -0.01, 0, 0, 0, 1, 1.4, 1);
    // signature identity pass: explicit coil stack + emitter prongs around the barrel
    var coilPts = []; for (var ci = 0; ci <= 24; ci++) { var ca = ci * 0.85; coilPts.push(new T.Vector3(Math.cos(ca) * 0.027, 0.2 + ci * 0.0042, 0.004 + Math.sin(ca) * 0.027)); }
    parts.add(teal, new T.TubeGeometry(new T.CatmullRomCurve3(coilPts), 24, 0.0024, 3, false));
    [0.205, 0.245, 0.285].forEach(function (cy) { parts.add(orange, new T.TorusGeometry(0.028, 0.0032, 4, 14), 0, cy, 0.004, Math.PI / 2, 0, 0); });
    for (var ei = 0; ei < 4; ei++) { var ea = ei * Math.PI / 2 + Math.PI / 4; parts.add(steel, new T.ConeGeometry(0.006, 0.032, 4, 1), Math.cos(ea) * 0.021, 0.328, 0.004 + Math.sin(ea) * 0.021, Math.sin(ea) * 0.35, 0, -Math.cos(ea) * 0.35); }
    parts.build(gun);
    detailSpec(w, 'nexus-laser-gun', ['bevelled receiver plates', 'cooling vents', 'charge indicator pips', 'helical barrel coils', 'emitter prongs', 'dynamic charge rings', 'sacred beam rings', 'aim/fire recoil pose']);
    w.projectileSize = 1; w.projectileSpeed = 1;
    var muzzle = new T.Mesh(new T.SphereGeometry(0.026, 8, 6), K.glow(P.glow, 0.5)); muzzle.position.set(0, 0.325, 0.004); gun.add(muzzle);
    var muzzlePt = new T.Object3D(); muzzlePt.position.set(0, 0.325, 0.004); gun.add(muzzlePt); w.muzzle = muzzlePt;
    var beam = new T.Group(); beam.position.set(0, 0.32, 0.004); beam.visible = false; g.add(beam);
    var cg = new T.CylinderGeometry(0.014, 0.014, 1, 8, 1, true); cg.translate(0, 0.5, 0);
    var sg = new T.CylinderGeometry(0.04, 0.04, 1, 8, 1, true); sg.translate(0, 0.5, 0);
    var beamCore = new T.Mesh(cg, K.glow(0xe8fffb, 0.95)), beamShell = new T.Mesh(sg, K.glow(P.glow, 0.35));
    beamCore.frustumCulled = beamShell.frustumCulled = false; beam.add(beamCore); beam.add(beamShell);
    var impact = new T.Mesh(new T.SphereGeometry(0.09, 10, 8), K.glow(P.glow2, 0.85)); impact.frustumCulled = false; impact.visible = false; g.add(impact);
    w.beam = beam; w.impact = impact; w.beamLength = 12;
    // lane05r6: visual endpoint parity — the host aims the beam at the hit-geometry entry point
    // (world space) each shot; beam + impact then end on the struck surface, and a miss extends
    // to full range with no impact glow. No aim set (NPC agents, legacy) = fixed beamLength read.
    var aimPt = new T.Vector3(), aimDir = new T.Vector3(), upV = new T.Vector3(0, 1, 0), aimSet = false, aimHit = false;
    w.setBeamAim = function (p, hit) {
      var px = p ? +p.x : NaN, py = p ? +p.y : NaN, pz = p ? +p.z : NaN;
      if (!isFinite(px) || !isFinite(py) || !isFinite(pz)) { w.clearBeamAim(); return; }   // finite guard (2026-12-03): a bad aim point falls back to the legacy beam, never NaNs it
      g.updateWorldMatrix(true, false); aimPt.set(px, py, pz); g.worldToLocal(aimPt);
      var adx = aimPt.x - beam.position.x, ady = aimPt.y - beam.position.y, adz = aimPt.z - beam.position.z;
      if (!isFinite(aimPt.x) || !isFinite(aimPt.y) || !isFinite(aimPt.z) || !isFinite(Math.sqrt(adx * adx + ady * ady + adz * adz))) { w.clearBeamAim(); return; }   // singular group transform / overflowing distance
      aimSet = true; aimHit = !!hit;
    };
    w.clearBeamAim = function () { aimSet = false; beam.quaternion.identity(); };
    // dynamic charge read + sacred-geometry beam dressing (preallocated; update stays allocation-free)
    var chargeRings = [], beamRings = [], ringQ = new T.Quaternion(), ringDir = new T.Vector3(0, 1, 0);
    [0.205, 0.245, 0.285].forEach(function (ry) { var cr = new T.Mesh(new T.TorusGeometry(0.034, 0.004, 4, 14), K.glow(P.glow, 0.65)); cr.position.set(0, ry, 0.004); cr.rotation.x = Math.PI / 2; cr.visible = false; gun.add(cr); chargeRings.push(cr); });
    for (var bri = 0; bri < 4; bri++) { var brg = new T.TorusGeometry(0.07 + bri * 0.012, 0.006, 4, 12); brg.rotateX(Math.PI / 2); var br = new T.Mesh(brg, K.glow(bri % 2 ? P.glow2 : P.glow, 0.55)); br.frustumCulled = false; br.visible = false; beam.add(br); beamRings.push(br); }
    var irg = new T.TorusGeometry(0.16, 0.008, 4, 16); irg.rotateX(Math.PI / 2); var impactRing = new T.Mesh(irg, K.glow(P.glow2, 0.7)); impactRing.frustumCulled = false; impactRing.visible = false; beam.add(impactRing);
    w.chargeRings = chargeRings; w.beamRings = beamRings; w.impactRing = impactRing;
    w.chargeLevel = 0; w.aiming = false; w.firing = false; w.recoil = 0; w.gunStyle = 'plasma'; w.freezeSeconds = 0;
    w.poseSpec = { aim: 'charge', fire: 'attack', recoil: 'presentation-only' };
    w.gunSpec = function () { return { weapon: 'laser gun', receiver: true, coils: 4, emitter: true, chargeRead: true, beamPattern: 'sacred-ring-stack', style: w.gunStyle, freezeSeconds: w.freezeSeconds || 0, projectileSize: projClean(w.projectileSize), projectileSpeed: projClean(w.projectileSpeed) }; };
    function lighten(hex, f) { var r = (hex >> 16) & 255, gg = (hex >> 8) & 255, b = hex & 255; r += (255 - r) * f; gg += (255 - gg) * f; b += (255 - b) * f; return ((r | 0) << 16) | ((gg | 0) << 8) | (b | 0); }
    w.setGunStyle = function (style, colorHex) {
      var primary = colorHex != null ? colorHex : (style === 'fire' ? 0xff7a1a : style === 'ice' ? 0x7de8ff : style === 'base' ? P.glow : 0x19e6d0);
      var secondary = style === 'fire' ? 0xffd24a : style === 'ice' ? 0xe8fbff : P.glow2;
      w.gunStyle = style; w.freezeSeconds = style === 'ice' ? 1 : 0;
      teal.userData.emissiveBase.setHex(primary); orange.userData.emissiveBase.setHex(secondary);
      beamShell.material.color.setHex(primary); beamCore.material.color.setHex(lighten(primary, 0.75)); impact.material.color.setHex(secondary); impactRing.material.color.setHex(secondary);
      chargeRings.forEach(function (cr) { cr.material.color.setHex(primary); });
      beamRings.forEach(function (br, i) { br.material.color.setHex(i % 2 ? secondary : primary); });
      return w.gunSpec();
    };
    w.applyCustomizationVisual = function (c, s) { w.projectileSize = s.projectileSize; w.projectileSpeed = s.projectileSpeed; w.setGunStyle(c.style, parseInt(c.color.slice(1), 16)); };
    w.setGunStyle('plasma', P.glow);
    w.handleBox = parts.handleBox; w.grip.position.set(0, -0.01, -0.055);
    var prevState = 'idle';
    w._fx = function (dt, st) {
      var firing = st === 'attack';
      w.aiming = st === 'charge'; w.firing = firing;
      w.chargeLevel = st === 'charge' ? Math.min(1, w.chargeT / 0.75) : firing ? 1 : 0;
      chargeRings[0].visible = w.chargeLevel > 0.05 || firing;
      chargeRings[1].visible = w.chargeLevel > 0.38 || firing;
      chargeRings[2].visible = w.chargeLevel > 0.72 || firing;
      if (firing && prevState !== 'attack') w.recoil = 1; else w.recoil = Math.max(0, w.recoil - dt * 7);
      gun.position.y = -0.018 * w.recoil; gun.rotation.x = 0.055 * w.recoil;
      beam.visible = firing; impact.visible = firing && (!aimSet || aimHit); impactRing.visible = impact.visible;
      if (firing) {
        var ps = +w.projectileSize; if (!isFinite(ps) || ps <= 0) ps = 1; else if (ps > 10) ps = 10;   // 2026-12-06: huge-finite size caps with the seam (real max 1.5)
        var bl0 = +w.beamLength; if (!isFinite(bl0) || bl0 <= 0) { bl0 = 12; w.beamLength = 12; }   // finite guard (2026-12-03): host-assigned length normalized, valid lengths untouched
        var j = (0.85 + Math.random() * 0.3) * Math.sqrt(ps), blen = bl0;
        ringDir.set(0, 1, 0);
        if (aimSet) {
          aimDir.copy(aimPt).sub(beam.position); var alen = aimDir.length();
          if (alen > 1e-6) { aimDir.multiplyScalar(1 / alen); beam.quaternion.setFromUnitVectors(upV, aimDir); ringDir.copy(aimDir); }
          beam.scale.set(j, alen, j); impact.position.copy(aimPt); blen = alen;
        } else {
          beam.scale.set(j, bl0, j);
          impact.position.set(0, 0.32 + bl0, 0.004);
        }
        for (var ri = 0; ri < beamRings.length; ri++) {
          var rr = beamRings[ri], frac = 0.18 + ri * 0.2, rs = (0.75 + ri * 0.16) * Math.sqrt(ps);
          rr.visible = true;
          rr.position.set(0, frac, 0);
          rr.rotation.y = w.time * (2 + ri) + ri * 0.7;
          rr.scale.set(rs / j, 1 / Math.max(blen, 0.001), rs / j);
        }
        impactRing.position.set(0, 1, 0); impactRing.rotation.y = -w.time * 3;
        var is2 = 0.85 + Math.random() * 0.35;
        impactRing.scale.set(is2 / j, 1 / Math.max(blen, 0.001), is2 / j);
        impact.scale.setScalar(0.8 + Math.random() * 0.5);
      } else {
        for (var rj = 0; rj < beamRings.length; rj++) beamRings[rj].visible = false;
      }
      var ms = st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.9 + Math.random() * 0.15 : firing ? 1.5 : 0.7;
      muzzle.scale.setScalar(ms);
      prevState = st;
    };
  }

  // ── PIKADON: sacred warhammer ──────────────────────────────────────────────────────────────────────
  var SACRED_MARKS = [   // strokes [y1,z1,y2,z2] in a unit box, 3 sacred-geometry marks per side (never rune glyphs)
    [[-0.9, -0.55, 0.9, -0.55], [0.9, -0.55, 0, 0.8], [0, 0.8, -0.9, -0.55]],                                            // triangle
    [[-0.9, -0.45, 0.9, -0.45], [0.9, -0.45, 0, 0.75], [0, 0.75, -0.9, -0.45], [-0.9, 0.45, 0.9, 0.45], [0.9, 0.45, 0, -0.75], [0, -0.75, -0.9, 0.45]],  // hexagram (two triangles)
    [[-0.5, -0.8, 0.5, -0.8], [0.5, -0.8, 0.95, 0], [0.95, 0, 0.5, 0.8], [0.5, 0.8, -0.5, 0.8], [-0.5, 0.8, -0.95, 0], [-0.95, 0, -0.5, -0.8]]         // hexagon
  ];
  function buildPikadon(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var steel = K.std(P.steel, { metal: 0.9, rough: 0.35, flat: true }), dsteel = K.std(0x3a3e44, { metal: 0.8, rough: 0.45, flat: true }),
      red = K.std(P.dark, { metal: 0.55, rough: 0.45, flat: true }), leather = K.std(P.wrap, { metal: 0.05, rough: 0.9 }),
      mark = K.std(0x3a0806, { emissive: P.glow, ei: 1.8 });
    parts.add(dsteel, new T.CylinderGeometry(0.018, 0.021, 0.96, 8, 1), 0, 0.1, 0);                                 // shaft
    parts.add(leather, new T.CylinderGeometry(0.0235, 0.0235, 0.3, 8, 1), 0, -0.13, 0, 0, 0, 0, 1, 1, 1, true);    // grip wrap
    [0.025, -0.13, -0.285].forEach(function (y) { parts.add(steel, new T.CylinderGeometry(0.027, 0.027, 0.014, 8, 1), 0, y, 0); });
    parts.add(steel, new T.OctahedronGeometry(0.03, 0), 0, -0.4, 0, 0, 0, 0, 1, 1.4, 1);                          // pommel
    parts.add(mark, new T.TorusGeometry(0.028, 0.005, 4, 12), 0, 0.5, 0, Math.PI / 2, 0, 0);                        // mark collar
    var HY = 0.63;
    parts.add(red, new T.BoxGeometry(0.13, 0.13, 0.22), 0, HY, 0);                                                   // head block
    parts.add(steel, new T.BoxGeometry(0.142, 0.142, 0.022), 0, HY, 0.075);                                          // bands
    parts.add(steel, new T.BoxGeometry(0.142, 0.142, 0.022), 0, HY, -0.075);
    parts.add(steel, new T.CylinderGeometry(0.078, 0.07, 0.05, 8, 1), 0, HY, -0.135, Math.PI / 2, 0, Math.PI / 8);   // striking face (edge side)
    parts.add(steel, new T.CylinderGeometry(0.07, 0.078, 0.05, 8, 1), 0, HY, 0.135, Math.PI / 2, 0, Math.PI / 8);
    parts.add(dsteel, new T.CylinderGeometry(0.05, 0.05, 0.012, 8, 1), 0, HY, -0.165, Math.PI / 2, 0, Math.PI / 8);
    parts.add(dsteel, new T.CylinderGeometry(0.05, 0.05, 0.012, 8, 1), 0, HY, 0.165, Math.PI / 2, 0, Math.PI / 8);
    parts.add(steel, new T.ConeGeometry(0.022, 0.08, 6, 1), 0, HY + 0.105, 0);                                       // top spike
    // sacred marks on both ±X faces
    [-1, 1].forEach(function (sx) {
      for (var gi = 0; gi < SACRED_MARKS.length; gi++) SACRED_MARKS[gi].forEach(function (s) {
        var S = 0.028, zc = (gi - 1) * 0.052, y1 = HY + s[0] * S, z1 = zc + s[1] * S * 0.7, y2 = HY + s[2] * S, z2 = zc + s[3] * S * 0.7;
        var len = Math.hypot(y2 - y1, z2 - z1);
        parts.add(mark, new T.BoxGeometry(0.004, len + 0.005, 0.0055), sx * 0.066, (y1 + y2) / 2, (z1 + z2) / 2, -Math.atan2(z2 - z1, y2 - y1), 0, 0);
      });
    });
    // detail pass: shaft spiral, collar stack, bevelled head plates, face rings, sacred inlays
    var helix = []; for (var hi = 0; hi <= 30; hi++) { var ha = hi * 0.72; helix.push(new T.Vector3(Math.cos(ha) * 0.024, -0.26 + hi * 0.018, Math.sin(ha) * 0.024)); }
    parts.add(mark, new T.TubeGeometry(new T.CatmullRomCurve3(helix), 30, 0.0022, 3, false));
    [0.08, 0.22, 0.36].forEach(function (cy) { parts.add(steel, new T.TorusGeometry(0.024, 0.004, 4, 12), 0, cy, 0, Math.PI / 2, 0, 0); });
    [-1, 1].forEach(function (sz) {
      parts.add(dsteel, new T.TorusGeometry(0.052, 0.005, 4, 16), 0, HY, sz * 0.166, 0, 0, 0);
      parts.add(mark, new T.TorusGeometry(0.034, 0.0035, 4, 14), 0, HY, sz * 0.17, 0, 0, 0);
      parts.add(steel, new T.OctahedronGeometry(0.016, 0), 0, HY, sz * 0.172, 0, 0, Math.PI / 4, 1, 1, 0.35);
    });
    [-0.052, 0.052].forEach(function (px) { [-0.052, 0.052].forEach(function (py) { parts.add(steel, new T.OctahedronGeometry(0.011, 0), px, HY + py, -0.112, 0, 0, 0, 1, 1, 0.5); parts.add(steel, new T.OctahedronGeometry(0.011, 0), px, HY + py, 0.112, 0, 0, 0, 1, 1, 0.5); }); });
    parts.add(red, new T.BoxGeometry(0.1, 0.018, 0.16), 0, HY + 0.072, 0);
    parts.add(red, new T.BoxGeometry(0.1, 0.018, 0.16), 0, HY - 0.072, 0);
    parts.add(mark, new T.OctahedronGeometry(0.014, 0), 0, -0.43, 0, 0, 0, 0, 1, 1.5, 1);
    parts.build(g);
    // Hammer-smash presentation: sacred impact rings burst from the striking face on the
    // existing strike state. The realm host pairs this with world-attack-fx ground waves
    // (rings + crack reads + dust) because the shipped body uses its baked hammer.
    var smash = new T.Group(); smash.name = 'pikadon_hammer_smash'; smash.position.set(0, HY, -0.19); g.add(smash);
    var smashMats = [];
    function smashMat(color, opacity) { var m = K.glow(color, opacity); smashMats.push(m); return m; }
    var impactRings = [];
    for (var sri = 0; sri < 3; sri++) {
      var sring = new T.Mesh(new T.TorusGeometry(0.075 + sri * 0.035, 0.004, 4, 20), smashMat(sri % 2 ? P.glow2 : P.glow, 0.72));
      sring.position.z = -sri * 0.018; sring.visible = false; sring.frustumCulled = false; smash.add(sring); impactRings.push(sring);
    }
    var impactCore = new T.Mesh(new T.OctahedronGeometry(0.026, 0), smashMat(P.glow2, 0.9));
    impactCore.position.z = -0.012; impactCore.visible = false; impactCore.frustumCulled = false; smash.add(impactCore);
    var impactSparks = [];
    for (var ssi = 0; ssi < 6; ssi++) {
      var spark = new T.Mesh(new T.OctahedronGeometry(0.009, 0), smashMat(ssi % 2 ? P.glow2 : P.glow, 0.8));
      var sa = ssi * Math.PI / 3; spark.position.set(Math.cos(sa) * 0.075, Math.sin(sa) * 0.075, -0.03); spark.visible = false; spark.frustumCulled = false; smash.add(spark); impactSparks.push(spark);
    }
    w.smash = { group: smash, impactRings: impactRings, impactCore: impactCore, impactSparks: impactSparks };
    w.smashStyle = 'base'; w.freezeSeconds = 0; w.smashT = 0;
    w.smashSpec = function () { return { weapon: 'sacred warhammer', move: 'hammer-smash', groundWaves: 3, crackReads: true, dust: true, pattern: 'sacred-impact-rings', style: w.smashStyle, freezeSeconds: w.freezeSeconds || 0 }; };
    w.setSmashStyle = function (style, colorHex) {
      var primary = colorHex != null ? colorHex : (style === 'ice' ? 0x7de8ff : style === 'plasma' ? 0x19f0ff : P.glow);
      var secondary = style === 'ice' ? 0xeafcff : style === 'plasma' ? 0xbffcff : P.glow2;
      w.smashStyle = style; w.freezeSeconds = style === 'ice' ? 1 : 0;
      mark.userData.emissiveBase.setHex(primary);
      smashMats.forEach(function (m, i) { m.color.setHex(i % 2 ? secondary : primary); });
      return w.smashSpec();
    };
    w.applyCustomizationVisual = function (c, s) { w.projectileSize = s.projectileSize; w.projectileSpeed = s.projectileSpeed; w.setSmashStyle(c.style, parseInt(c.color.slice(1), 16)); };
    detailSpec(w, 'pikadon-warhammer', ['shaft spiral conduit', 'collar stack', 'bevelled head plates', 'concentric face rings', 'sacred diamond inlays', 'corner rivets', 'hammer-smash impact rings', 'ground-wave smash spec']);
    w.handleBox = parts.handleBox; w.grip.position.set(0, -0.16, 0);
    var smashPrev = 'idle';
    w._fx = function (dt, st) {
      w.flicker = 0.85 + 0.15 * Math.sin(w.time * (st === 'charge' ? 14 : 3));
      if (st === 'attack' && smashPrev !== 'attack') w.smashT = 0; else if (st === 'attack') w.smashT += dt; else w.smashT = 0;
      var gathering = st === 'charge', smashing = st === 'attack';
      impactCore.visible = gathering || smashing;
      impactCore.scale.setScalar(gathering ? 0.75 + Math.min(w.chargeT, 1) * 0.45 : 1.25);
      impactCore.rotation.z += dt * (smashing ? 8 : 3);
      for (var ri = 0; ri < impactRings.length; ri++) {
        var ring = impactRings[ri];
        ring.visible = gathering || smashing;
        if (gathering) ring.scale.setScalar(0.55 + Math.min(w.chargeT, 1) * 0.2 + ri * 0.08);
        else if (smashing) { var ph = Math.min(1, w.smashT * 3.2 - ri * 0.16); ring.scale.setScalar(ph <= 0 ? 0.35 : 0.45 + ph * 1.9); }
        ring.rotation.z += dt * (smashing ? 5 + ri : 2);
      }
      for (var si = 0; si < impactSparks.length; si++) {
        var sp = impactSparks[si], ang = si * Math.PI / 3 + w.time * (smashing ? 2.5 : 0.8), rad = smashing ? 0.09 + Math.min(w.smashT * 2.2, 1) * 0.08 : 0.065;
        sp.visible = gathering || smashing;
        sp.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, -0.03 - (smashing ? Math.min(w.smashT, 0.3) * 0.08 : 0));
        sp.rotation.z += dt * 6;
      }
      smashPrev = st;
    };
  }

  // ── ORACLE (agent): twisted orb staff ───────────────────────────────────────────────────────────
  // Reference pass 2026-11-30: gnarled twisted shaft, clawed crown, glowing orb with a
  // pulsing core and violet energy arcs. This is the council agent ORACLE's staff; the
  // Forge archetype's separate "star orb staff" proposal below is not this weapon.
  // Customization coordinates with world-weapon-customization.js: orb styles
  // violet/fire/ice/plasma, projectile size<->speed tradeoffs, cosmetic colour.
  // Ice carries freezeSeconds = 1 (Israel). Damage and hit timing stay with the host.
  var ORACLE_ORB_STYLES = {
    violet: { id: 'violet', name: 'Violet', element: 'void', pattern: 'torus-ring-stack', color: '#b05cff', glow: 0xb05cff, freezeSeconds: 0, status: null },
    fire: { id: 'fire', name: 'Fire', element: 'fire', pattern: 'radiant-star', color: '#ff5a1a', glow: 0xff5a1a, freezeSeconds: 0, status: { type: 'burn', seconds: 2, ticks: 4, read: 'ember ticks' } },
    ice: { id: 'ice', name: 'Ice', element: 'ice', pattern: 'metatron-lattice', color: '#7de8ff', glow: 0x7de8ff, freezeSeconds: 1, status: { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' } },
    plasma: { id: 'plasma', name: 'Plasma', element: 'storm', pattern: 'vesica-spiral', color: '#d24dff', glow: 0xd24dff, freezeSeconds: 0, status: { type: 'plasma', seconds: 0, ticks: 0, read: 'energy bolts' } }
  };
  var ORACLE_PROJECTILES = {
    small: { id: 'small', size: 0.7, speed: 1.35 },
    standard: { id: 'standard', size: 1, speed: 1 },
    big: { id: 'big', size: 1.5, speed: 0.7 }
  };
  function oracleValidHex(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v); }
  function oracleHexInt(v, fallback) { return oracleValidHex(v) ? parseInt(v.slice(1), 16) : fallback; }
  function oracleLighten(hex, k) {
    var r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    r = Math.round(r + (255 - r) * k); g = Math.round(g + (255 - g) * k); b = Math.round(b + (255 - b) * k);
    return (r << 16) | (g << 8) | b;
  }
  function buildOracle(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var shaft = K.std(P.dark, { metal: 0.5, rough: 0.48, flat: true }), silver = K.std(P.steel, { metal: 0.9, rough: 0.3, flat: true }),
      wrap = K.std(P.wrap, { metal: 0.1, rough: 0.85 }), inlay = K.std(0x2a0c46, { emissive: P.glow, ei: 1.6 }),
      orbM = K.std(0x8a3ffc, { metal: 0, rough: 0.2, emissive: P.glow, ei: 1.7 }),
      coreM = K.std(0xf6e8ff, { metal: 0, rough: 0.15, emissive: P.glow2, ei: 2.6 });
    orbM.transparent = true; orbM.opacity = 0.88; orbM.depthWrite = false;   // pulsing core reads through the orb shell
    // gnarled twisted shaft: lofted rings on a slight S-curve, cross-section rotating
    // and breathing as it climbs so the staff reads grown/twisted, not turned on a lathe.
    var rings = [], SEG = 8;
    for (var ri = 0; ri <= 15; ri++) {
      var t = ri / 15, y = -0.62 + t * 1.4;
      var cx = Math.sin(t * 5.2) * 0.008 * (0.4 + t), cz = Math.cos(t * 4.1) * 0.006 * t;
      var rad = 0.015 + 0.006 * Math.sin(t * Math.PI) + (t > 0.82 ? (t - 0.82) * 0.05 : 0), ring = [];
      for (var si = 0; si < SEG; si++) {
        var a = (si / SEG) * Math.PI * 2 + t * 2.4, rr = rad * (1 + 0.22 * Math.sin(si * 3 + t * 9));
        ring.push([cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr]);
      }
      rings.push(ring);
    }
    parts.add(shaft, K.loft(rings, true));
    // fist grip: wrapped handle centred on the grip origin (fist-at-grip standard)
    parts.add(wrap, new T.CylinderGeometry(0.021, 0.021, 0.22, 8, 1), 0, 0, 0, 0, 0, 0, 1, 1, 1, true);
    [-0.07, 0, 0.07].forEach(function (gy) { parts.add(inlay, new T.TorusGeometry(0.0215, 0.0028, 4, 12), 0, gy, 0, Math.PI / 2, 0, 0); });
    parts.add(silver, new T.CylinderGeometry(0.023, 0.023, 0.012, 8, 1), 0, 0.115, 0);
    parts.add(silver, new T.CylinderGeometry(0.023, 0.023, 0.012, 8, 1), 0, -0.115, 0);
    parts.add(silver, new T.ConeGeometry(0.017, 0.07, 8, 1), 0, -0.585, 0, Math.PI, 0, 0);                       // ferrule
    parts.add(inlay, new T.OctahedronGeometry(0.012, 0), 0, -0.628, 0, 0, 0, 0, 1, 1.5, 1);                       // pommel gem
    var gripHelix = []; for (var gi = 0; gi <= 18; gi++) { var ga = gi * 1.15; gripHelix.push(new T.Vector3(Math.cos(ga) * 0.0225, -0.09 + gi * 0.01, Math.sin(ga) * 0.0225)); }
    parts.add(silver, new T.TubeGeometry(new T.CatmullRomCurve3(gripHelix), 18, 0.0018, 3, false));              // grip spiral wire
    // two root strands spiralling up the shaft (one dark, one violet-lit)
    [0, 1].forEach(function (s) {
      var pts = [];
      for (var i = 0; i <= 20; i++) {
        var tt = i / 20, yy = 0.12 + tt * 0.64, aa = yy * 7 + s * Math.PI;
        var ccx = Math.sin((yy + 0.62) / 1.4 * 5.2) * 0.008, ccz = Math.cos((yy + 0.62) / 1.4 * 4.1) * 0.006;
        pts.push(new T.Vector3(ccx + Math.cos(aa) * 0.019, yy, ccz + Math.sin(aa) * 0.019));
      }
      parts.add(s ? inlay : shaft, new T.TubeGeometry(new T.CatmullRomCurve3(pts), 24, s ? 0.003 : 0.0042, 3, false));
    });
    // sculpted shaft detail: burl knots + sacred diamond inlays seated on the twist
    [[0.2, 0.4], [0.32, 2.5], [0.44, 4.4], [0.56, 1.2], [0.68, 3.3], [0.78, 5.2]].forEach(function (b) {
      parts.add(shaft, new T.OctahedronGeometry(0.009, 0), Math.cos(b[1]) * 0.019, b[0], Math.sin(b[1]) * 0.019, 0, b[1], 0, 1, 1.6, 1);
    });
    [[0.26, 1.4], [0.38, 3.6], [0.5, 5.6], [0.62, 2.1], [0.72, 4.9]].forEach(function (d) {
      parts.add(inlay, new T.OctahedronGeometry(0.006, 0), Math.cos(d[1]) * 0.021, d[0], Math.sin(d[1]) * 0.021, 0, d[1], 0, 1, 1.8, 0.55);
    });
    // clawed crown: five curved claws rise from the collar and close over the orb
    parts.add(silver, new T.TorusGeometry(0.03, 0.008, 5, 14), 0, 0.75, 0, Math.PI / 2, 0, 0);                  // crown collar
    for (var p = 0; p < 5; p++) {
      var ang = p * Math.PI * 2 / 5, cs = Math.cos(ang), sn = Math.sin(ang);
      var cpts = [[0.018, 0.745], [0.062, 0.815], [0.082, 0.895], [0.062, 0.975], [0.03, 1.015]].map(function (q) { return new T.Vector3(cs * q[0], q[1], sn * q[0]); });
      parts.add(silver, new T.TubeGeometry(new T.CatmullRomCurve3(cpts), 8, 0.0062, 4, false));
      parts.add(silver, new T.OctahedronGeometry(0.009, 0), cs * 0.024, 0.752, sn * 0.024, 0, ang, 0, 1, 1.4, 1);   // claw root knot
      parts.add(inlay, new T.OctahedronGeometry(0.0085, 0), cs * 0.03, 1.018, sn * 0.03);
    }
    parts.build(g);
    // orb: shell + pulsing core + glow + sacred-geometry ring stack + energy spikes
    var orbG = new T.Group(); orbG.position.set(0, 0.905, 0); g.add(orbG);
    orbG.add(new T.Mesh(new T.SphereGeometry(0.056, 14, 10), orbM));
    var orbCore = new T.Mesh(new T.SphereGeometry(0.032, 10, 8), coreM); orbG.add(orbCore);
    var glowShell = new T.Mesh(new T.SphereGeometry(0.088, 10, 7), K.glow(P.glow, 0.25)); orbG.add(glowShell);
    var ringA = new T.Mesh(new T.TorusGeometry(0.086, 0.0032, 4, 16), inlay); ringA.rotation.x = 1.2; orbG.add(ringA);
    var ringB = new T.Mesh(new T.TorusGeometry(0.096, 0.0026, 4, 16), inlay); ringB.rotation.set(0.35, 0, 0.7); orbG.add(ringB);
    var ringC = new T.Mesh(new T.TorusGeometry(0.074, 0.0024, 4, 16), coreM); ringC.rotation.set(1.85, 0.5, 0); orbG.add(ringC);
    var ringD = new T.Mesh(new T.TorusGeometry(0.052, 0.002, 4, 16), coreM); ringD.rotation.set(0.6, 0.4, 0); orbG.add(ringD);   // inner swirl ring around the core
    var spikeG = new T.Group(); orbG.add(spikeG);
    var spikeParts = K.parts();
    for (var sp = 0; sp < 8; sp++) {
      var sa = sp * Math.PI / 4;
      spikeParts.add(coreM, new T.ConeGeometry(0.006, 0.045, 4, 1), Math.cos(sa) * 0.078, Math.sin(sa) * 0.078, 0, 0, 0, sa - Math.PI / 2);
      var cg = new T.ConeGeometry(0.005, 0.038, 4, 1); cg.rotateX(Math.PI / 2); cg.rotateY(Math.PI / 2 - sa);   // second spike ring in the XZ plane
      spikeParts.add(coreM, cg, Math.cos(sa) * 0.078, 0, Math.sin(sa) * 0.078);
    }
    spikeParts.build(spikeG);
    var A = K.arcs(orbG, 6, 7, P.glow2); w.arcs = A;
    var afill = function (a) {   // a.a = angle, a.b = reach, a.c = tilt — jittered arcs off the orb surface
      var arr = a.arr, n = A.pts, ca = Math.cos(a.a), sa2 = Math.sin(a.a);
      for (var k = 0; k < n; k++) {
        var f = k / (n - 1), r = 0.045 + f * (0.045 + a.b * 0.05), end = (k === 0 || k === n - 1);
        var j = end ? 0 : (Math.random() - 0.5) * 0.02;
        arr[k * 3] = ca * r - sa2 * j;
        arr[k * 3 + 1] = sa2 * r + ca * j + a.c * f * 0.03;
        arr[k * 3 + 2] = (end ? 0 : (Math.random() - 0.5) * 0.02);
      }
    };
    var aseed = function (a) { a.a = Math.random() * Math.PI * 2; a.b = Math.random(); a.c = Math.random() * 2 - 1; };
    w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0); w.orb = orbG; w.orbCore = orbCore;
    w.castRings = [ringA, ringB, ringC, ringD]; w.orbSpikes = spikeG;
    w.staffSpec = { agent: 'oracle', twistedShaft: true, claws: 5, burls: 6, diamondInlays: 5, rings: 4, spikeRings: 2, orbY: 0.905, castPattern: 'torus-ring-stack' };
    var styleState = { style: 'violet', projectile: 'standard', color: '#b05cff' };
    function applyOrbStyle() {
      var st = ORACLE_ORB_STYLES[styleState.style];
      var main = oracleHexInt(styleState.color, st.glow), bright = oracleLighten(main, 0.38);
      inlay.userData.emissiveBase.setHex(main); inlay.emissive.setHex(main);
      orbM.userData.emissiveBase.setHex(main); orbM.emissive.setHex(main);
      coreM.userData.emissiveBase.setHex(bright); coreM.emissive.setHex(bright);
      glowShell.material.color.setHex(main); A.mat.color.setHex(bright);
      w.orbStyle = st.id; w.castPattern = st.pattern;
    }
    w.projectileSpec = function () {
      var st = ORACLE_ORB_STYLES[styleState.style], pj = ORACLE_PROJECTILES[styleState.projectile], gs = w.customStats || null;
      return {
        style: st.id, element: st.element, pattern: st.pattern, projectile: styleState.projectile,
        size: projClean(gs ? gs.projectileSize : pj.size), speed: projClean(gs ? gs.projectileSpeed : pj.speed),
        freezeSeconds: st.freezeSeconds,
        status: st.status ? { type: st.status.type, seconds: st.status.seconds, ticks: st.status.ticks || 0, read: st.status.read } : null,
        color: styleState.color, colorInt: oracleHexInt(styleState.color, st.glow)
      };
    };
    w.setCustomization = function (input) {
      input = input || {};
      var style = own(ORACLE_ORB_STYLES, input.style) ? input.style : (input.style === 'base' ? 'violet' : styleState.style);
      var projectile = own(ORACLE_PROJECTILES, input.projectile) ? input.projectile : styleState.projectile;
      var color = oracleValidHex(input.color) ? input.color.toLowerCase() : (input.style ? ORACLE_ORB_STYLES[style].color : styleState.color);
      styleState = { style: style, projectile: projectile, color: color };
      var C = (typeof window !== 'undefined' && window.WorldWeaponCustomization) || null;
      if (C && C.stats) w.customStats = C.stats({ style: style === 'violet' ? 'base' : style, projectile: projectile, color: color, form: 'staff' });
      w.customization = { style: style, projectile: projectile, color: color, form: 'staff' };
      applyOrbStyle();
      return w.projectileSpec();
    };
    w.setOrbStyle = function (style, color) { return w.setCustomization({ style: style, color: color }); };
    w.setCustomization({ style: 'violet', projectile: 'standard', color: '#b05cff' });
    w._fx = function (dt, st) {
      if (w.customization && w.customization.style && w.customization.style !== styleState.style) w.setCustomization(w.customization);
      orbG.position.y = 0.905 + Math.sin(w.time * 2.1) * 0.012;
      var spin = st === 'charge' ? 6 : st === 'attack' ? 4.5 : 1;
      ringA.rotation.z += dt * spin;
      ringA.rotation.x = 1.2 + Math.sin(w.time * 0.7) * 0.3;
      ringB.rotation.y -= dt * spin * 0.7;
      ringC.rotation.x = 1.85 + Math.sin(w.time * 0.9) * 0.25;
      ringD.rotation.y += dt * spin * 1.3; ringD.rotation.x = 0.6 + Math.sin(w.time * 1.1) * 0.3;
      var ringScale = st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.18 : st === 'attack' ? 1.18 : 1;
      ringA.scale.setScalar(ringScale); ringB.scale.setScalar(ringScale); ringC.scale.setScalar(ringScale); ringD.scale.setScalar(ringScale);
      orbG.scale.setScalar(st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.28 : st === 'attack' ? 1.16 + Math.sin(w.time * 30) * 0.02 : st === 'drawn' ? 1 + Math.sin(w.time * 2.1) * 0.02 : 1 + Math.sin(w.time * 1.4) * 0.012);
      orbCore.scale.setScalar(st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.35 : st === 'attack' ? 1.25 : 1 + Math.sin(w.time * 3.2) * 0.05);
      spikeG.scale.setScalar(st === 'charge' ? 1.25 : st === 'attack' ? 1.4 : st === 'drawn' ? 1 : 0.85);
      runArcs(A, dt, st === 'attack' ? 36 : st === 'charge' ? 26 + w.chargeT * 16 : st === 'drawn' ? 5 : 0, afill, aseed);
    };
  }

  // ── TURTLE: plasma shape flail, instanced plasma chain + verlet (2026-11-30) ──────────────────────
  // Israel: chain flail with spiked ball, "make it like plasma and can switch into different
  // shapes (upgrades)" + weapon customization (fire/ice/plasma styles, bigger = slower, colour
  // choice; ice freezes for 1 second). Presentation + rigging only: hit frames, damage and
  // timing stay with the existing clips/combat core. Shape gating/pricing = PROPOSAL.
  var TURTLE_PLASMA_FORMS = [
    { id: 'flail', name: 'Plasma flail', tier: 0, proposal: true },
    { id: 'blade', name: 'Plasma blade', tier: 1, proposal: true },
    { id: 'shield', name: 'Plasma shield disc', tier: 2, proposal: true },
    { id: 'whip', name: 'Plasma whip', tier: 3, proposal: true }
  ];
  var TURTLE_PLASMA_STYLES = {
    plasma: { id: 'plasma', name: 'Plasma', glow: 0x3dff6e, glow2: 0xc8ffd6, core: 0x1f5a30, freezeSeconds: 0 },
    fire: { id: 'fire', name: 'Fire', glow: 0xff7a1a, glow2: 0xffd9a0, core: 0x5a2408, freezeSeconds: 0 },
    ice: { id: 'ice', name: 'Ice', glow: 0x7de8ff, glow2: 0xeafcff, core: 0x1c4a5a, freezeSeconds: 1 }
  };
  function buildTurtle(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var steel = K.std(P.steel, { metal: 0.9, rough: 0.35, flat: true }), wrap = K.std(P.wrap, { metal: 0.1, rough: 0.85 }),
      green = K.std(0x0f3d1c, { emissive: P.glow, ei: 1.4 }), ballM = K.std(0x1f5a30, { metal: 0.4, rough: 0.35, emissive: P.glow, ei: 1.2, flat: true }),
      plasmaM = K.std(0x1f5a30, { metal: 0.1, rough: 0.3, emissive: P.glow, ei: 1.7, flat: true }),
      plasmaBright = K.std(0xd8ffe2, { metal: 0, rough: 0.2, emissive: P.glow2, ei: 2.0, flat: true });
    parts.add(wrap, new T.CylinderGeometry(0.02, 0.023, 0.3, 8, 1), 0, 0, 0, 0, 0, 0, 1, 1, 1, true);
    parts.add(green, new T.BoxGeometry(0.004, 0.22, 0.004), 0.021, 0, 0);
    parts.add(green, new T.BoxGeometry(0.004, 0.22, 0.004), -0.021, 0, 0);
    parts.add(steel, new T.CylinderGeometry(0.027, 0.02, 0.03, 8, 1), 0, 0.16, 0);
    parts.add(steel, new T.TorusGeometry(0.012, 0.004, 4, 8), 0, 0.185, 0);
    parts.add(steel, new T.OctahedronGeometry(0.028, 0), 0, -0.168, 0, 0, 0, 0, 1, 0.9, 1);
    // detail pass (2026-11-30, Israel: weapons must not look basic): segmented grip rings,
    // spiral plasma conduit, guard collar with gems, claw pommel.
    [-0.08, 0, 0.08].forEach(function (y) { parts.add(steel, new T.TorusGeometry(0.0235, 0.0045, 3, 10), 0, y, 0, Math.PI / 2, 0, 0); });
    var hel = []; for (var hi = 0; hi <= 28; hi++) { var ha = hi * 0.85; hel.push(new T.Vector3(Math.cos(ha) * 0.0235, -0.13 + hi * 0.0095, Math.sin(ha) * 0.0235)); }
    parts.add(plasmaBright, new T.TubeGeometry(new T.CatmullRomCurve3(hel), 28, 0.0022, 3, false));
    parts.add(plasmaM, new T.TorusGeometry(0.032, 0.007, 4, 12), 0, 0.145, 0, Math.PI / 2, 0, 0);
    for (var gi = 0; gi < 4; gi++) { var ga = gi * Math.PI / 2; parts.add(plasmaBright, new T.OctahedronGeometry(0.009, 0), Math.cos(ga) * 0.034, 0.145, Math.sin(ga) * 0.034); }
    for (var ci = 0; ci < 3; ci++) { var ca = ci * Math.PI * 2 / 3; parts.add(steel, new T.ConeGeometry(0.008, 0.035, 4, 1), Math.cos(ca) * 0.016, -0.185, Math.sin(ca) * 0.016, Math.PI, 0, 0); }
    parts.build(g);
    var NL = 10, LINK = 0.045, ANCHOR_Y = 0.19;
    var lg = new T.TorusGeometry(0.019, 0.005, 3, 7); lg.scale(0.75, 1.35, 1);
    var links = new T.InstancedMesh(lg, plasmaM, NL); links.frustumCulled = false; g.add(links);
    var ball = new T.Group(); g.add(ball);
    ball.add(new T.Mesh(new T.IcosahedronGeometry(0.068, 1), ballM));
    ball.add(new T.Mesh(new T.SphereGeometry(0.038, 10, 7), plasmaBright));
    var ballRing = new T.Mesh(new T.TorusGeometry(0.082, 0.006, 4, 16), plasmaM); ballRing.rotation.x = 1.1; ball.add(ballRing);
    var ballRing2 = new T.Mesh(new T.TorusGeometry(0.09, 0.004, 3, 16), plasmaBright); ballRing2.rotation.y = 0.7; ball.add(ballRing2);
    var sp = K.parts(), ico = new T.IcosahedronGeometry(1, 0), ip = ico.attributes.position, seen = [];
    for (var i = 0; i < ip.count; i++) {
      var v = new T.Vector3().fromBufferAttribute(ip, i), key = v.toArray().map(function (x) { return x.toFixed(3); }).join();
      if (seen.indexOf(key) >= 0) continue; seen.push(key);
      var q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v), e = new T.Euler().setFromQuaternion(q);
      sp.add(plasmaBright, new T.ConeGeometry(0.017, 0.055, 4, 1), v.x * 0.085, v.y * 0.085, v.z * 0.085, e.x, e.y, e.z);
    }
    sp.build(ball);
    ball.add(new T.Mesh(new T.IcosahedronGeometry(0.1, 1), K.glow(P.glow, 0.22)));
    // ── plasma shape forms (upgrade shapes; gating/pricing PROPOSAL) ──
    var bladeG = new T.Group(); bladeG.visible = false; g.add(bladeG);
    var bp = K.parts();
    // tapered plasma blade: lofted 5-point section with a bright fuller and edge
    var bRings = [];
    for (var bi = 0; bi <= 10; bi++) {
      var bt = bi / 10, by = 0.2 + bt * 0.52, bw = 0.05 * (1 - 0.35 * bt), bth = 0.011 * (1 - 0.5 * bt);
      var bk = Math.max(0, (bt - 0.85) / 0.15), bzs = bw / 2, bze = -bw / 2 + bk * bk * bw * 0.95, bzr = bzs - (bzs - bze) * 0.3;
      if (bi === 10) bth = 0.0008;
      bRings.push([[-bth / 2, by, bzs], [-bth * 0.55, by, bzr], [0, by, bze], [bth * 0.55, by, bzr], [bth / 2, by, bzs]]);
    }
    bp.add(plasmaM, K.loft(bRings, true));
    bp.add(plasmaBright, new T.BoxGeometry(0.006, 0.46, 0.004), 0, 0.44, -0.002);
    bp.add(plasmaBright, new T.BoxGeometry(0.11, 0.014, 0.03), 0, 0.195, 0);
    bp.add(plasmaM, new T.ConeGeometry(0.012, 0.05, 4, 1), 0.06, 0.2, 0, 0, 0, -0.7);
    bp.add(plasmaM, new T.ConeGeometry(0.012, 0.05, 4, 1), -0.06, 0.2, 0, 0, 0, 0.7);
    bp.build(bladeG);
    var bladeShell = new T.Mesh(new T.BoxGeometry(0.075, 0.56, 0.032), K.glow(P.glow, 0.2)); bladeShell.position.set(0, 0.46, 0); bladeG.add(bladeShell);
    var shieldG = new T.Group(); shieldG.visible = false; shieldG.position.set(0, 0.46, -0.03); g.add(shieldG);
    var shp = K.parts();
    shp.add(plasmaM, new T.TorusGeometry(0.19, 0.016, 4, 20), 0, 0, 0);
    shp.add(plasmaBright, new T.TorusGeometry(0.145, 0.006, 3, 18), 0, 0, -0.004);
    shp.add(plasmaBright, new T.TorusGeometry(0.1, 0.008, 3, 16), 0, 0, -0.004);
    shp.add(plasmaBright, new T.OctahedronGeometry(0.045, 0), 0, 0, -0.012);
    shp.add(plasmaM, new T.SphereGeometry(0.02, 10, 8), 0, 0, -0.02);
    for (var si = 0; si < 8; si++) { var sa = si * Math.PI / 4; shp.add(plasmaM, new T.BoxGeometry(0.014, 0.17, 0.008), Math.cos(sa) * 0.095, Math.sin(sa) * 0.095, -0.002, 0, 0, sa - Math.PI / 2); }
    for (var ti = 0; ti < 12; ti++) { var ta = ti * Math.PI / 6; shp.add(plasmaBright, new T.ConeGeometry(0.011, 0.035, 4, 1), Math.cos(ta) * 0.2, Math.sin(ta) * 0.2, 0, 0, 0, ta - Math.PI / 2); }
    shp.build(shieldG);
    var shieldShell = new T.Mesh(new T.CircleGeometry(0.19, 24), K.glow(P.glow, 0.16)); shieldShell.position.z = -0.006; shieldG.add(shieldShell);
    var shieldRing = new T.Mesh(new T.TorusGeometry(0.122, 0.004, 3, 20), plasmaBright); shieldRing.position.z = -0.008; shieldG.add(shieldRing);
    var chainLineArr = new Float32Array((NL + 1) * 3), chainLineGeo = new T.BufferGeometry(), chainLineAttr = new T.BufferAttribute(chainLineArr, 3);
    chainLineAttr.setUsage(T.DynamicDrawUsage); chainLineGeo.setAttribute('position', chainLineAttr);
    var chainLine = new T.Line(chainLineGeo, new T.LineBasicMaterial({ color: P.glow2, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }));
    chainLine.frustumCulled = false; g.add(chainLine);
    var whipTip = new T.Mesh(new T.ConeGeometry(0.035, 0.16, 6, 1), plasmaBright); whipTip.visible = false; whipTip.frustumCulled = false; g.add(whipTip);
    var flare = new T.Mesh(new T.SphereGeometry(0.16, 10, 8), K.glow(P.glow2, 0.55)); flare.position.set(0, ANCHOR_Y, 0); flare.visible = false; flare.frustumCulled = false; g.add(flare);
    var formGroups = { blade: bladeG, shield: shieldG };
    var plasmaForm = 'flail', plasmaFrom = 'flail', morphT = 1;
    function applyPlasmaForm(f) {
      links.visible = (f === 'flail' || f === 'whip');
      chainLine.visible = links.visible;
      ball.visible = (f === 'flail');
      whipTip.visible = (f === 'whip');
      bladeG.visible = (f === 'blade');
      shieldG.visible = (f === 'shield');
    }
    w.plasmaForms = TURTLE_PLASMA_FORMS;
    w.plasmaStyles = TURTLE_PLASMA_STYLES;
    w.plasmaForm = 'flail';
    w.plasmaStyle = 'plasma';
    w.plasmaSize = 1;
    w.plasmaSpeedFactor = 1;
    w.plasmaFreezeSeconds = 0;
    w.setPlasmaForm = function (f) {
      f = String(f || '').toLowerCase();
      var ok = false; for (var i = 0; i < TURTLE_PLASMA_FORMS.length; i++) if (TURTLE_PLASMA_FORMS[i].id === f) ok = true;
      if (!ok || f === plasmaForm) return w.plasmaForm;
      plasmaFrom = plasmaForm; plasmaForm = f; w.plasmaForm = f; morphT = 0;
      return w.plasmaForm;
    };
    w.cyclePlasmaForm = function () {
      var i = 0; for (var k = 0; k < TURTLE_PLASMA_FORMS.length; k++) if (TURTLE_PLASMA_FORMS[k].id === plasmaForm) i = k;
      return w.setPlasmaForm(TURTLE_PLASMA_FORMS[(i + 1) % TURTLE_PLASMA_FORMS.length].id);
    };
    var styleMats = [plasmaM, plasmaBright, ballM, green];
    w.setPlasmaStyle = function (id) {
      var st = own(TURTLE_PLASMA_STYLES, String(id || '').toLowerCase()) || TURTLE_PLASMA_STYLES.plasma;
      w.plasmaStyle = st.id; w.plasmaFreezeSeconds = st.freezeSeconds;
      plasmaM.emissive.setHex(st.glow); plasmaM.userData.emissiveBase.setHex(st.glow); plasmaM.color.setHex(st.core);
      plasmaBright.emissive.setHex(st.glow2); plasmaBright.userData.emissiveBase.setHex(st.glow2);
      ballM.emissive.setHex(st.glow); ballM.userData.emissiveBase.setHex(st.glow); ballM.color.setHex(st.core);
      green.emissive.setHex(st.glow); green.userData.emissiveBase.setHex(st.glow);
      return st.id;
    };
    w.setPlasmaColor = function (hex) {
      var c = (typeof hex === 'number') ? hex : parseInt(String(hex || '').replace('#', ''), 16);
      if (!isFinite(c)) return w.plasmaStyle;
      plasmaM.emissive.setHex(c); plasmaM.userData.emissiveBase.setHex(c);
      ballM.emissive.setHex(c); ballM.userData.emissiveBase.setHex(c);
      green.emissive.setHex(c); green.userData.emissiveBase.setHex(c);
      return c;
    };
    w.setPlasmaSize = function (s) {
      s = Math.max(0.7, Math.min(1.6, +s || 1));
      w.plasmaSize = s; w.plasmaSpeedFactor = Math.max(0.55, Math.min(1.25, 1 / s));
      ball.scale.setScalar(s); bladeG.scale.set(s, s, s); shieldG.scale.set(s, s, s); whipTip.scale.setScalar(s);
      return s;
    };
    w.customizePlasma = function (o) {
      o = o || {};
      if (o.form) w.setPlasmaForm(o.form);
      if (o.style) w.setPlasmaStyle(o.style);
      if (o.color != null) w.setPlasmaColor(o.color);
      if (o.size != null) w.setPlasmaSize(o.size);
      return { form: w.plasmaForm, style: w.plasmaStyle, size: w.plasmaSize, speedFactor: w.plasmaSpeedFactor, freezeSeconds: w.plasmaFreezeSeconds };
    };
    var A = K.arcs(ball, 5, 6, P.glow2); w.arcs = A;
    var afill = function (a) {
      var arr = a.arr, n = A.pts;
      for (var k = 0; k < n; k++) {
        var f = k / (n - 1), r = 0.075 + f * 0.07, th = a.a + (Math.random() - 0.5) * 0.35 + f * a.c, ph = a.b + (Math.random() - 0.5) * 0.35;
        arr[k * 3] = Math.cos(th) * Math.sin(ph) * r; arr[k * 3 + 1] = Math.cos(ph) * r; arr[k * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
      }
    };
    var aseed = function (a) { a.a = Math.random() * 6.283; a.b = Math.random() * 3.1416; a.c = (Math.random() - 0.5) * 1.2; };
    // verlet state (world space)
    var n = NL + 1, cur = new Float32Array(n * 3), prev = new Float32Array(n * 3), inited = false;
    var anchorL = new T.Vector3(0, ANCHOR_Y, 0), anchorW = new T.Vector3(), ax = new T.Vector3(), va = new T.Vector3(), vb = new T.Vector3(),
      vm = new T.Vector3(), vd = new T.Vector3(), up = new T.Vector3(0, 1, 0), q1 = new T.Quaternion(), twist = new T.Quaternion().setFromAxisAngle(up, Math.PI / 2),
      one = new T.Vector3(1, 1, 1), m4 = new T.Matrix4(), inv = new T.Matrix4();
    var chain = { points: cur, count: n, linkLength: LINK, length: LINK * NL, anchor: anchorW, scale: 1 };
    w.chain = chain; w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    function reset(s) { for (var i = 0; i < n; i++) { cur[i * 3] = prev[i * 3] = anchorW.x; cur[i * 3 + 1] = prev[i * 3 + 1] = anchorW.y - i * LINK * s; cur[i * 3 + 2] = prev[i * 3 + 2] = anchorW.z; } }
    w._fx = function (dt, st) {
      g.updateWorldMatrix(true, false);
      var mw = g.matrixWorld, s = ax.setFromMatrixColumn(mw, 0).length() || 1;
      anchorW.copy(anchorL).applyMatrix4(mw); chain.scale = s;
      if (!inited) { reset(s); inited = true; }
      ax.setFromMatrixColumn(mw, 1).normalize();                         // handle axis (world)
      var L = LINK * s, h = dt / 2, grav = -9.8 * s, swirl = (st === 'attack' ? 55 : st === 'charge' ? 80 : 0) * w.plasmaSpeedFactor;
      for (var sub = 0; sub < 2; sub++) {
        for (var i = 1; i < n; i++) {
          var o = i * 3, x = cur[o], y = cur[o + 1], z = cur[o + 2];
          var fx = 0, fy = grav, fz = 0;
          if (swirl && i === n - 1) {                                        // tangential drive around the handle axis
            va.set(x - anchorW.x, y - anchorW.y, z - anchorW.z); vb.crossVectors(ax, va);
            var bl = vb.length(); if (bl > 1e-6) { fx += vb.x / bl * swirl * s; fy += vb.y / bl * swirl * s; fz += vb.z / bl * swirl * s; }
            if (st === 'charge') { vm.copy(va).addScaledVector(ax, -va.dot(ax)); var ml = vm.length(); if (ml > 1e-6) { fx += vm.x / ml * 30 * s; fy += vm.y / ml * 30 * s; fz += vm.z / ml * 30 * s; } }
          }
          var dmp = 0.985;
          cur[o] = x + (x - prev[o]) * dmp + fx * h * h; cur[o + 1] = y + (y - prev[o + 1]) * dmp + fy * h * h; cur[o + 2] = z + (z - prev[o + 2]) * dmp + fz * h * h;
          prev[o] = x; prev[o + 1] = y; prev[o + 2] = z;
        }
        cur[0] = prev[0] = anchorW.x; cur[1] = prev[1] = anchorW.y; cur[2] = prev[2] = anchorW.z;
        for (var it = 0; it < 6; it++) for (var j = 0; j < n - 1; j++) {
          var a3 = j * 3, b3 = a3 + 3, dx = cur[b3] - cur[a3], dy = cur[b3 + 1] - cur[a3 + 1], dz = cur[b3 + 2] - cur[a3 + 2];
          var d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, diff = (d - L) / d;
          var wa = j === 0 ? 0 : (j + 1 === n - 1 ? 0.7 : 0.5), wb = j === 0 ? 1 : 1 - wa;
          cur[a3] += dx * diff * wa; cur[a3 + 1] += dy * diff * wa; cur[a3 + 2] += dz * diff * wa;
          cur[b3] -= dx * diff * wb; cur[b3 + 1] -= dy * diff * wb; cur[b3 + 2] -= dz * diff * wb;
        }
      }
      // hard bound: each point within i links of the anchor, finite; otherwise re-hang
      for (var k = 1; k < n; k++) {
        var ok = k * 3, ex = cur[ok] - anchorW.x, ey = cur[ok + 1] - anchorW.y, ez = cur[ok + 2] - anchorW.z, dd = Math.sqrt(ex * ex + ey * ey + ez * ez), mx = k * L;
        if (!(dd === dd) || !isFinite(dd)) { reset(s); break; }
        if (dd > mx) { var f = mx / dd; cur[ok] = anchorW.x + ex * f; cur[ok + 1] = anchorW.y + ey * f; cur[ok + 2] = anchorW.z + ez * f; }
      }
      // write instances (weapon space)
      inv.copy(mw).invert();
      va.fromArray(cur, 0).applyMatrix4(inv); chainLineArr[0] = va.x; chainLineArr[1] = va.y; chainLineArr[2] = va.z;
      for (var li = 0; li < NL; li++) {
        va.fromArray(cur, li * 3).applyMatrix4(inv); vb.fromArray(cur, li * 3 + 3).applyMatrix4(inv);
        chainLineArr[li * 3 + 3] = vb.x; chainLineArr[li * 3 + 4] = vb.y; chainLineArr[li * 3 + 5] = vb.z;
        vm.addVectors(va, vb).multiplyScalar(0.5); vd.subVectors(vb, va);
        if (vd.lengthSq() < 1e-12) vd.set(0, -1, 0); vd.normalize();
        q1.setFromUnitVectors(up, vd); if (li & 1) q1.multiply(twist);
        m4.compose(vm, q1, one); links.setMatrixAt(li, m4);
      }
      links.instanceMatrix.needsUpdate = true; chainLineAttr.needsUpdate = true;
      shieldRing.rotation.z += dt * (st === 'attack' ? 5 : 1.5);
      ballRing.rotation.z += dt * 2.2; ballRing2.rotation.x += dt * 1.7;
      ball.position.copy(vb).addScaledVector(vd, 0.06);
      ball.quaternion.copy(q1);
      whipTip.position.copy(ball.position); whipTip.quaternion.copy(q1);
      if (morphT < 1) {
        morphT = Math.min(1, morphT + dt / 0.28);
        applyPlasmaForm(morphT < 0.5 ? plasmaFrom : plasmaForm);
        flare.visible = true;
        var fs = 0.6 + Math.sin(morphT * Math.PI) * 1.6;
        flare.scale.set(fs, fs, fs);
        if (morphT >= 1) flare.visible = false;
      } else applyPlasmaForm(plasmaForm);
      runArcs(A, dt, st === 'attack' ? 26 : st === 'charge' ? 36 : st === 'drawn' ? 3 : 0.5, afill, aseed);
    };
  }

  // ── QUILL: floating book + quill feather + ink trail ribbon ──────────────────────────────────────
  function buildQuill(K, w) {
    var T = K.THREE, P = K.P, g = w.group, parts = K.parts();
    var ink = K.std(P.wrap, { metal: 0.5, rough: 0.35 }), gold = K.std(P.glow2, { metal: 0.95, rough: 0.25, flat: true }),
      vane = K.std(0x1a2350, { metal: 0.6, rough: 0.3, emissive: P.glow, ei: 0.8, flat: true }),
      rach = K.std(0xf6e2a8, { metal: 0.4, rough: 0.3, emissive: P.glow2, ei: 1.3 });
    parts.add(ink, new T.CylinderGeometry(0.016, 0.013, 0.22, 10, 1), 0, -0.06, 0, 0, 0, 0, 1, 1, 1, true);          // pen barrel
    [-0.16, -0.03, 0.045].forEach(function (y) { parts.add(gold, new T.CylinderGeometry(0.0175, 0.0175, 0.01, 10, 1), 0, y, 0); });
    parts.add(gold, new T.ConeGeometry(0.014, 0.04, 10, 1), 0, -0.19, 0, Math.PI, 0, 0);                              // pommel nib
    parts.add(gold, new T.BoxGeometry(0.018, 0.016, 0.1), 0, 0.06, 0);                                               // guard
    parts.add(gold, new T.ConeGeometry(0.01, 0.04, 6, 1), 0, 0.058, 0.066, Math.PI / 2 + 0.5, 0, 0);
    parts.add(gold, new T.ConeGeometry(0.01, 0.04, 6, 1), 0, 0.058, -0.066, -Math.PI / 2 - 0.5, 0, 0);
    // feather vane: leading edge (-Z) nearly straight, trailing edge (+Z) broad with barb notches
    var S = [[0, 0], [-0.017, 0.02], [-0.025, 0.15], [-0.027, 0.3], [-0.023, 0.45], [-0.013, 0.56], [0, 0.625],
      [0.02, 0.555], [0.029, 0.49], [0.02, 0.475], [0.037, 0.4], [0.041, 0.31], [0.029, 0.295], [0.042, 0.2], [0.038, 0.105], [0.027, 0.095], [0.029, 0.04], [0.012, 0.0]];
    var shape = new T.Shape(S.map(function (p) { return new T.Vector2(p[0], p[1]); }));
    var vg = new T.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: false }); vg.translate(0, 0, -0.003); vg.rotateY(-Math.PI / 2);
    parts.add(vane, vg, 0, 0.07, 0);
    parts.add(rach, new T.CylinderGeometry(0.0045, 0.002, 0.6, 5, 1), 0, 0.37, 0.002);
    // detail pass: layered barbs, rachis nodes, ink reservoir, filigree guard wings
    for (var bi = 0; bi < 11; bi++) {
      var bt = bi / 10, by = 0.12 + bt * 0.5, bl = 0.045 - bt * 0.018;
      parts.add(vane, new T.BoxGeometry(0.003, bl, 0.008), 0.004, by, 0.018 + bt * 0.008, 0, 0, -0.55 - bt * 0.25);
      parts.add(rach, new T.BoxGeometry(0.0025, bl * 0.72, 0.005), -0.004, by + 0.012, -0.014 - bt * 0.004, 0, 0, 0.45 + bt * 0.2);
      parts.add(gold, new T.OctahedronGeometry(0.005, 0), 0, by, 0.003, 0, 0, 0, 1, 1.6, 0.6);
    }
    parts.add(gold, new T.TorusGeometry(0.02, 0.004, 4, 12), 0, 0.055, 0, Math.PI / 2, 0, 0);
    parts.add(rach, new T.OctahedronGeometry(0.013, 0), 0, -0.005, 0.018, 0, 0, 0, 1, 1.7, 0.7);
    parts.add(vane, new T.BoxGeometry(0.004, 0.05, 0.012), 0, -0.005, -0.018);
    [-1, 1].forEach(function (sz) {
      parts.add(gold, new T.BoxGeometry(0.012, 0.008, 0.055), 0, 0.068, sz * 0.045, sz * 0.35, 0, 0);
      parts.add(rach, new T.ConeGeometry(0.006, 0.028, 5, 1), 0, 0.075, sz * 0.078, sz * (Math.PI / 2 + 0.35), 0, 0);
    });
    parts.build(g);
    // signature identity pass: a detailed floating book rides beside the feather; the feather writes/casts.
    var book = new T.Group(); book.name = 'quill_book'; book.position.set(-0.24, 0.1, 0.14); book.rotation.set(0.1, Math.PI - 0.3, 0.05); g.add(book);   // pages face the strike side (-Z): front reads showed the blank back cover (2026-12-01 frame)
    var coverMat = K.std(P.dark, { metal: 0.35, rough: 0.5, emissive: P.glow, ei: 0.35, flat: true });
    var pageMat = K.std(0xf3e7c8, { metal: 0.05, rough: 0.8, emissive: P.glow2, ei: 0.25, flat: true });
    var lineMat = K.std(P.glow2, { metal: 0.7, rough: 0.3, emissive: 0x6b5010, ei: 0.8, flat: true });
    var pagePivots = [], bookSides = [];
    [-1, 1].forEach(function (sx) {
      var side = new T.Group(); side.rotation.y = sx * 0.24; book.add(side); bookSides.push(side);
      var sp = K.parts();   // draw merge (2026-12-03): static side detail merged per material (12 meshes -> 4), same geometry
      sp.add(coverMat, new T.BoxGeometry(0.17, 0.24, 0.012), sx * 0.085, 0, 0);
      sp.add(pageMat, new T.BoxGeometry(0.155, 0.225, 0.006), sx * 0.082, 0, 0.009);
      for (var li = 0; li < 5; li++) sp.add(lineMat, new T.BoxGeometry(0.11 - (li % 2) * 0.025, 0.004, 0.002), sx * 0.082, 0.075 - li * 0.032, 0.014);
      sp.add(lineMat, new T.TorusGeometry(0.032, 0.0025, 4, 18), sx * 0.082, -0.055, 0.015);
      [[-0.07, 0.105], [0.07, 0.105], [-0.07, -0.105], [0.07, -0.105]].forEach(function (cp) { sp.add(gold, new T.BoxGeometry(0.018, 0.018, 0.004), sx * 0.085 + cp[0], cp[1], 0.008); });
      sp.build(side);
    });
    var bp = K.parts();   // draw merge (2026-12-03): spine + back ring share gold, merged to one mesh
    bp.add(gold, new T.BoxGeometry(0.018, 0.25, 0.02), 0, 0, -0.002);
    bp.add(gold, new T.TorusGeometry(0.055, 0.004, 4, 22), 0, 0, -0.012);
    bp.build(book);
    var ribbon = new T.Mesh(new T.BoxGeometry(0.018, 0.12, 0.003), vane); ribbon.position.set(0.02, -0.17, 0.012); ribbon.rotation.z = 0.12; book.add(ribbon);
    for (var ppi = 0; ppi < 3; ppi++) {
      var pivot = new T.Group(); pivot.position.set(0, 0, 0.016 + ppi * 0.0015); book.add(pivot);
      var pg = new T.PlaneGeometry(0.15, 0.215); pg.translate(ppi === 1 ? -0.075 : 0.075, 0, 0);
      var pm = new T.Mesh(pg, pageMat); pm.material = pageMat; pivot.add(pm); pagePivots.push(pivot);
    }
    pageMat.side = T.DoubleSide;
    var glyph = new T.Group(); glyph.position.set(0, 0, 0.04); glyph.visible = false; book.add(glyph);
    var glyphMats = [];
    var gring = new T.Mesh(new T.TorusGeometry(0.075, 0.004, 4, 24), K.glow(P.glow, 0.75)); glyph.add(gring); glyphMats.push(gring.material);
    var spokeMatA = K.glow(P.glow2, 0.6), spokeMatB = K.glow(P.glow2, 0.6); glyphMats.push(spokeMatA, spokeMatB);   // draw merge (2026-12-03): alternating spokes share 2 materials so setInkStyle alternation is unchanged
    var gp = K.parts();
    for (var gi = 0; gi < 6; gi++) { var ga = gi * Math.PI / 3; gp.add(gi % 2 ? spokeMatB : spokeMatA, new T.BoxGeometry(0.005, 0.13, 0.004), 0, 0, 0, 0, 0, ga); }
    gp.build(glyph);
    // Book-origin energy: the pages gather and emit the attack; the feather tip directs it.
    // Streams run page -> feather tip, then the beam/bolts leave along the feather's cast line.
    var energyMats = [];
    function energyMat(color, opacity) { var m = K.glow(color, opacity); energyMats.push(m); return m; }
    var bookEnergy = new T.Group(); bookEnergy.name = 'quill_book_energy'; book.add(bookEnergy);
    var pageCore = new T.Mesh(new T.OctahedronGeometry(0.027, 0), energyMat(P.glow2, 0.92));
    pageCore.position.set(0, -0.01, 0.055); pageCore.frustumCulled = false; bookEnergy.add(pageCore);
    var pageEmitters = [];
    [-1, 1].forEach(function (sx) {
      var emitter = new T.Mesh(new T.OctahedronGeometry(0.014, 0), energyMat(P.glow, 0.9));
      emitter.position.set(sx * 0.082, -0.01, 0.04); emitter.frustumCulled = false; bookEnergy.add(emitter); pageEmitters.push(emitter);
    });
    var burstRings = [];
    for (var bri = 0; bri < 3; bri++) {
      var bring = new T.Mesh(new T.TorusGeometry(0.055 + bri * 0.02, 0.0028, 4, 24), energyMat(bri % 2 ? P.glow2 : P.glow, 0.62));
      bring.position.set(0, -0.01, 0.048 + bri * 0.008); bring.visible = false; bring.frustumCulled = false; bookEnergy.add(bring); burstRings.push(bring);
    }
    var streamGroup = new T.Group(); streamGroup.name = 'quill_page_streams'; g.add(streamGroup);
    var streamGeo = new T.CylinderGeometry(0.0025, 0.0045, 1, 5, 1, true); streamGeo.translate(0, 0.5, 0);
    var streams = [];
    for (var sti = 0; sti < 3; sti++) {
      var segA = new T.Mesh(streamGeo, energyMat(sti === 1 ? P.glow2 : P.glow, 0.62));
      var segB = new T.Mesh(streamGeo, energyMat(sti === 1 ? P.glow : P.glow2, 0.62));
      segA.visible = segB.visible = false; segA.frustumCulled = segB.frustumCulled = false; streamGroup.add(segA); streamGroup.add(segB);
      streams.push({ a: segA, b: segB, side: sti - 1 });
    }
    var beamGroup = new T.Group(); beamGroup.name = 'quill_page_beam'; beamGroup.position.set(0, 0.69, 0); beamGroup.visible = false; g.add(beamGroup);
    var beamShellGeo = new T.CylinderGeometry(0.012, 0.034, 0.68, 8, 1, true); beamShellGeo.translate(0, 0.34, 0);
    var beamCoreGeo = new T.CylinderGeometry(0.005, 0.015, 0.68, 6, 1, true); beamCoreGeo.translate(0, 0.34, 0);
    var beamShell = new T.Mesh(beamShellGeo, energyMat(P.glow, 0.34)); var beamCore = new T.Mesh(beamCoreGeo, energyMat(0xeaf4ff, 0.88));
    beamShell.frustumCulled = beamCore.frustumCulled = false; beamGroup.add(beamShell); beamGroup.add(beamCore);
    var bolts = [];
    for (var boi = 0; boi < 3; boi++) {
      var bolt = new T.Mesh(new T.OctahedronGeometry(0.015, 0), energyMat(boi % 2 ? P.glow2 : P.glow, 0.92));
      bolt.visible = false; bolt.frustumCulled = false; g.add(bolt); bolts.push(bolt);
    }
    var directorRing = new T.Mesh(new T.TorusGeometry(0.036, 0.003, 4, 18), energyMat(P.glow2, 0.8));
    directorRing.position.set(0, 0.69, 0); directorRing.rotation.x = Math.PI / 2; directorRing.visible = false; directorRing.frustumCulled = false; g.add(directorRing);
    w.book = book; w.bookPages = pagePivots; w.inkGlyph = glyph; w.inkStyle = 'plasma'; w.freezeSeconds = 0; w.bookAttackT = 0;
    w.bookEnergy = { group: bookEnergy, core: pageCore, emitters: pageEmitters, streams: streams, beam: beamGroup, bolts: bolts, burstRings: burstRings, directorRing: directorRing };
    w.castPoseSpec = { charge: 'book floats open, pages gather energy, feather poised', attack: 'feather directs page beam, bolts and glyph burst' };
    w.bookEnergySpec = function () { return { origin: 'book-pages', director: 'quill-feather', attacks: ['page-beam', 'page-bolts', 'glyph-burst'], pattern: 'sacred-page-ring', style: w.inkStyle, freezeSeconds: w.freezeSeconds || 0, projectileSize: projClean(w.projectileSize), projectileSpeed: projClean(w.projectileSpeed) }; };
    w.bookSpec = function () { return { weapon: 'book and quill feather', book: true, pages: 3, feather: true, floating: true, energyOrigin: 'book-pages', director: 'quill-feather', attacks: ['page-beam', 'page-bolts', 'glyph-burst'], style: w.inkStyle, freezeSeconds: w.freezeSeconds || 0, projectileSize: projClean(w.projectileSize), projectileSpeed: projClean(w.projectileSpeed) }; };
    w.setInkStyle = function (style, colorHex) {
      var primary = colorHex != null ? colorHex : (style === 'fire' ? 0xff7a1a : style === 'ice' ? 0x7de8ff : P.glow);
      w.inkStyle = style; w.freezeSeconds = style === 'ice' ? 1 : 0;
      vane.userData.emissiveBase.setHex(primary); rach.userData.emissiveBase.setHex(P.glow2); pageMat.userData.emissiveBase.setHex(P.glow2);
      glyphMats.forEach(function (m, i) { m.color.setHex(i % 2 ? P.glow2 : primary); });
      energyMats.forEach(function (m, i) { m.color.setHex(i % 3 === 1 ? P.glow2 : primary); });
      return w.bookSpec();
    };
    w.applyCustomizationVisual = function (c, s) { w.projectileSize = s.projectileSize; w.projectileSpeed = s.projectileSpeed; w.setInkStyle(c.style, parseInt(c.color.slice(1), 16)); if (w.trail) w.trail.material.color.setHex(parseInt(c.color.slice(1), 16)); };
    w._drawnChanged = function (drawn) {
      book.visible = drawn;
      if (!drawn) {
        glyph.visible = false; bookEnergy.visible = false; streamGroup.visible = false; beamGroup.visible = false; directorRing.visible = false;
        bolts.forEach(function (b) { b.visible = false; });
      }
    };
    detailSpec(w, 'book-and-quill-feather', ['floating detailed book', 'animated turning pages', 'sacred page rings', 'layered feather barbs', 'ink reservoir gem', 'ink glyph burst', 'ink trail ribbon', 'page-origin energy streams', 'feather-directed beam and bolts', 'glyph burst rings']);
    var shell = new T.Mesh(vg, K.glow(P.glow, 0.22)); shell.position.y = 0.07 - 0.62 * 0.02; shell.scale.set(2.2, 1.04, 1.18); g.add(shell);
    // ink trail: N samples of (tip, mid) in world space, shifted each frame; ribbon verts rewritten in weapon space
    var N = 20, tw = new Float32Array(N * 6), tpos = new Float32Array(N * 6), tcol = new Float32Array(N * 6), idx = [];
    var c1 = new T.Color(P.glow), c2 = new T.Color(0x6a2cff);
    for (var i = 0; i < N; i++) {
      var f = 1 - i / (N - 1);
      for (var s2 = 0; s2 < 2; s2++) { var cc = s2 ? c2 : c1, o = i * 6 + s2 * 3; tcol[o] = cc.r * f; tcol[o + 1] = cc.g * f; tcol[o + 2] = cc.b * f; }
      if (i < N - 1) { var a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    var tg = new T.BufferGeometry(), tattr = new T.BufferAttribute(tpos, 3); tattr.setUsage(T.DynamicDrawUsage);
    tg.setAttribute('position', tattr); tg.setAttribute('color', new T.BufferAttribute(tcol, 3)); tg.setIndex(idx);
    var tmat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    var trail = new T.Mesh(tg, tmat); trail.frustumCulled = false; trail.visible = false; g.add(trail);
    var tipL = new T.Vector3(0, 0.69, 0), midL = new T.Vector3(0, 0.32, 0), v = new T.Vector3(), inv = new T.Matrix4(), inited = false, tGain = 0;
    var eStart = new T.Vector3(), eMid = new T.Vector3(), eDir = new T.Vector3(), eUp = new T.Vector3(0, 1, 0), eQ = new T.Quaternion(), qPrev = 'idle';
    // Chest-anchored book float (2026-11-30, Israel: fix the book holding): the book used
    // to ride rigidly on the hand mount, so the cast clip swung it into her torso. When
    // attached, the book now floats beside her left shoulder in body space; the feather
    // stays in the fist and the streams still run page -> feather tip in weapon space.
    var bChestPos = new T.Vector3(), bFwd = new T.Vector3(), bRight = new T.Vector3(), bWorldPos = new T.Vector3(),
      bX = new T.Vector3(), bY = new T.Vector3(), bZ = new T.Vector3(), bM = new T.Matrix4(),
      bWorldQ = new T.Quaternion(), bGQ = new T.Quaternion(), bLocalFwd = null;
    w.bookFloatSpec = function () { return { anchor: w._bookAnchor || 'hand', side: 'left', grip: 'right-hand' }; };
    function setStreamSegment(mesh, from, to) {
      eDir.copy(to).sub(from);
      var len = Math.max(eDir.length(), 0.001);
      mesh.position.copy(from);
      mesh.quaternion.copy(eQ.setFromUnitVectors(eUp, eDir.multiplyScalar(1 / len)));
      mesh.scale.set(1, len, 1);
    }
    w.trail = trail; w.handleBox = parts.handleBox; w.grip.position.set(0, -0.07, 0);
    w._fx = function (dt, st) {
      var casting = st === 'attack' || st === 'charge';
      if (st === 'attack' && qPrev !== 'attack') w.bookAttackT = 0; else if (st === 'attack') w.bookAttackT += dt; else w.bookAttackT = 0;
      if (w._att && w._att.chest) {
        w._bookAnchor = 'chest';
        var chest = w._att.chest;
        chest.getWorldPosition(bChestPos);
        if (!bLocalFwd) { chest.getWorldQuaternion(bGQ); bLocalFwd = (w._att.forward ? w._att.forward.clone() : new T.Vector3(0, 0, 1)).applyQuaternion(bGQ.invert()); }
        chest.getWorldQuaternion(bGQ);
        bFwd.copy(bLocalFwd).applyQuaternion(bGQ); bFwd.y = 0;
        if (bFwd.lengthSq() < 1e-8) bFwd.set(0, 0, 1); bFwd.normalize();
        bRight.crossVectors(bFwd, eUp).normalize();
        var bob = Math.sin(w.time * 2.1) * 0.012;
        bWorldPos.copy(bChestPos).addScaledVector(bRight, -0.44).addScaledVector(bFwd, 0.14);
        bWorldPos.y += 0.03 + bob + (st === 'attack' ? 0.02 : 0);
        bY.copy(eUp); bZ.copy(bFwd).multiplyScalar(-1); bX.crossVectors(bY, bZ).normalize(); bZ.crossVectors(bX, bY).normalize();   // pages face her, cover out
        bWorldQ.setFromRotationMatrix(bM.makeBasis(bX, bY, bZ));
        g.updateWorldMatrix(true, false);
        book.position.copy(g.worldToLocal(bWorldPos));
        g.getWorldQuaternion(bGQ);
        book.quaternion.copy(bGQ.invert()).multiply(bWorldQ);
      } else {
        w._bookAnchor = 'hand';
        book.position.x = -0.24 + Math.sin(w.time * 1.35) * 0.007;
        book.position.y = 0.1 + Math.sin(w.time * 2.1) * 0.01;
        book.position.z = 0.14 + Math.cos(w.time * 1.1) * 0.006;
        book.rotation.y = -0.3 + (st === 'attack' ? 0.14 : st === 'charge' ? -0.05 : Math.sin(w.time * 1.2) * 0.025);
        book.rotation.z = 0.05 + Math.sin(w.time * 1.7) * 0.03 + (st === 'attack' ? -0.05 : 0);
        book.rotation.x = 0.1 + (st === 'charge' ? -0.08 : st === 'attack' ? 0.1 : 0);
      }
      var open = st === 'charge' ? 0.34 + Math.min(w.chargeT, 1) * 0.08 : st === 'attack' ? 0.43 : 0.24;
      bookSides[0].rotation.y = -open; bookSides[1].rotation.y = open;
      pagePivots[0].rotation.y = -0.18 + (casting ? Math.sin(w.time * 5) * 0.32 : Math.sin(w.time * 1.5) * 0.05);
      pagePivots[1].rotation.y = 0.22 + (casting ? Math.sin(w.time * 5 + 1.4) * 0.3 : Math.sin(w.time * 1.5 + 1) * 0.05);
      pagePivots[2].rotation.y = -0.05 + (casting ? Math.sin(w.time * 4 + 2.2) * 0.24 : 0);
      glyph.visible = casting && book.visible;
      glyph.rotation.z += dt * (st === 'attack' ? 5 : 2);
      glyph.scale.setScalar(st === 'attack' ? 1.15 + Math.sin(w.time * 16) * 0.08 : 0.85 + Math.min(w.chargeT, 1) * 0.25);
      var energyOn = book.visible && (casting || st === 'drawn');
      bookEnergy.visible = energyOn;
      pageCore.visible = energyOn;
      pageCore.scale.setScalar(st === 'charge' ? 0.8 + Math.min(w.chargeT, 1) * 0.7 : st === 'attack' ? 1.35 + Math.sin(w.time * 18) * 0.12 : 0.65 + Math.sin(w.time * 3) * 0.08);
      pageCore.rotation.y += dt * (casting ? 5 : 1.5);
      for (var pei = 0; pei < pageEmitters.length; pei++) {
        var emitter = pageEmitters[pei];
        emitter.visible = energyOn;
        emitter.scale.setScalar(st === 'charge' ? 0.85 + Math.min(w.chargeT, 1) * 0.55 : st === 'attack' ? 1.25 : 0.75);
        emitter.rotation.y += dt * (3 + pei);
      }
      for (var bri2 = 0; bri2 < burstRings.length; bri2++) {
        var bring2 = burstRings[bri2];
        bring2.visible = st === 'attack' && book.visible;
        if (bring2.visible) {
          var bph = (w.bookAttackT * 2.6 + bri2 * 0.3) % 1;
          bring2.scale.setScalar(0.5 + bph * 1.05);
          bring2.rotation.z += dt * (4 + bri2 * 1.5);
        }
      }
      streamGroup.visible = casting && book.visible;
      for (var sti2 = 0; sti2 < streams.length; sti2++) {
        var stream = streams[sti2];
        if (streamGroup.visible) {
          eStart.set(stream.side * 0.082, -0.01, 0.05).applyQuaternion(book.quaternion).add(book.position);
          eMid.copy(eStart).lerp(tipL, 0.55);
          eMid.x += Math.sin(w.time * 7 + sti2 * 2.1) * 0.012;
          eMid.z += 0.025 + Math.cos(w.time * 6 + sti2) * 0.008;
          setStreamSegment(stream.a, eStart, eMid);
          setStreamSegment(stream.b, eMid, tipL);
          stream.a.visible = stream.b.visible = true;
        } else stream.a.visible = stream.b.visible = false;
      }
      directorRing.visible = casting && book.visible;
      directorRing.scale.setScalar(st === 'charge' ? 0.8 + Math.min(w.chargeT, 1) * 0.35 : 1.2);
      directorRing.rotation.z += dt * (st === 'attack' ? 7 : 3);
      beamGroup.visible = st === 'attack' && book.visible;
      var qps = projClean(w.projectileSize), qpv = projClean(w.projectileSpeed);
      if (beamGroup.visible) {
        var bs = Math.sqrt(qps);
        beamGroup.scale.set(bs, 1, bs);
        beamGroup.rotation.y += dt * 5;
      }
      for (var boi2 = 0; boi2 < bolts.length; boi2++) {
        var bolt2 = bolts[boi2];
        bolt2.visible = st === 'attack' && book.visible;
        if (bolt2.visible) {
          var boph = (w.bookAttackT * qpv * 1.9 + boi2 / 3) % 1;
          bolt2.position.set(Math.sin(boph * 9 + boi2 * 2.1) * 0.025 * (1 - boph), 0.72 + boph * 0.74, Math.cos(boph * 8 + boi2) * 0.02 * (1 - boph));
          bolt2.scale.setScalar(qps * (1 - boph * 0.25));
          bolt2.rotation.y += dt * 8; bolt2.rotation.z += dt * 5;
        }
      }
      qPrev = st;
      g.updateWorldMatrix(true, false);
      var mw = g.matrixWorld, emit = casting;
      tGain += ((emit ? 1 : 0) - tGain) * (1 - Math.exp(-dt * (emit ? 14 : 4)));
      tw.copyWithin(6, 0, (N - 1) * 6);
      v.copy(tipL).applyMatrix4(mw); tw[0] = v.x; tw[1] = v.y; tw[2] = v.z;
      v.copy(midL).applyMatrix4(mw); tw[3] = v.x; tw[4] = v.y; tw[5] = v.z;
      if (!inited || !emit) { for (var k = 6; k < N * 6; k++) tw[k] = tw[k % 6] * (emit ? 0 : 0.35) + tw[k] * (emit ? 1 : 0.65); inited = true; }
      trail.visible = tGain > 0.01; tmat.opacity = 0.85 * tGain;
      if (!trail.visible) return;
      inv.copy(mw).invert();
      for (var p = 0; p < N * 2; p++) { v.fromArray(tw, p * 3).applyMatrix4(inv); tpos[p * 3] = v.x; tpos[p * 3 + 1] = v.y; tpos[p * 3 + 2] = v.z; }
      tattr.needsUpdate = true;
    };
  }

  // ── SHADDAI: energy itself — blasts, shockwaves and elemental bursts from the sacred palm rings ──────────
  function buildShaddai(K, w) {
    var T = K.THREE, P = K.P, g = w.group;
    var em = K.std(0x023b24, { emissive: P.glow, ei: 2.0 }), gold = K.std(P.glow2, { metal: 0.9, rough: 0.25, emissive: 0x6b5010, ei: 1.0, flat: true });
    var core = new T.Mesh(new T.SphereGeometry(0.028, 10, 8), em); g.add(core);
    var halo = new T.Mesh(new T.CircleGeometry(0.075, 20), K.glow(P.glow, 0.45)); halo.position.z = -0.03; g.add(halo);
    var ring = new T.Group(); ring.position.z = -0.13; g.add(ring);
    var parts = K.parts();
    parts.add(em, new T.TorusGeometry(0.11, 0.005, 4, 40));
    parts.add(gold, new T.TorusGeometry(0.088, 0.003, 3, 32));
    for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; parts.add(gold, new T.BoxGeometry(0.008, 0.024, 0.006), Math.cos(a) * 0.123, Math.sin(a) * 0.123, 0, 0, 0, a - Math.PI / 2); }
    var sp = [];                                                   // the S: two opposed half-circles
    for (var k = 0; k <= 16; k++) { var t = k / 16, an = Math.PI * 0.15 + t * Math.PI * 1.25; sp.push(new T.Vector3(Math.cos(an) * 0.034, 0.034 + Math.sin(an) * 0.034, 0)); }
    for (var m = 1; m <= 16; m++) { var t2 = m / 16, an2 = Math.PI * 0.4 - t2 * Math.PI * 1.25; sp.push(new T.Vector3(Math.cos(an2) * 0.034, -0.034 + Math.sin(an2) * 0.034, 0)); }
    parts.add(em, new T.TubeGeometry(new T.CatmullRomCurve3(sp), 40, 0.006, 4, false));
    parts.build(ring);
    var ringGlow = new T.Mesh(new T.RingGeometry(0.09, 0.13, 32), K.glow(P.glow, 0.2)); ring.add(ringGlow);
    // detail pass: counter-rotating sacred ring, orbit nodes, faceted palm core
    var ring2 = new T.Group(); ring2.position.z = -0.145; g.add(ring2);
    var parts2 = K.parts();
    parts2.add(gold, new T.TorusGeometry(0.145, 0.0035, 4, 40));
    parts2.add(em, new T.TorusGeometry(0.062, 0.003, 4, 28));
    for (var oi = 0; oi < 12; oi++) { var oa = oi * Math.PI / 6; parts2.add(oi % 3 ? gold : em, new T.OctahedronGeometry(0.008, 0), Math.cos(oa) * 0.145, Math.sin(oa) * 0.145, 0, 0, 0, oa, 1, 1.5, 0.6); }
    for (var si2 = 0; si2 < 4; si2++) { var sa2 = si2 * Math.PI / 2 + Math.PI / 4; parts2.add(em, new T.BoxGeometry(0.006, 0.052, 0.004), Math.cos(sa2) * 0.104, Math.sin(sa2) * 0.104, 0, 0, 0, sa2 - Math.PI / 2); }
    parts2.build(ring2);
    var coreFacet = new T.Mesh(new T.OctahedronGeometry(0.02, 0), gold); coreFacet.position.z = -0.012; g.add(coreFacet);
    // energy moves: palm blast cone, expanding shockwave rings, elemental arc burst (no physical weapon)
    var blast = new T.Group(); blast.position.set(0, 0, -0.16); blast.visible = false; g.add(blast);
    var blastShellGeo = new T.CylinderGeometry(0.018, 0.17, 0.72, 12, 1, true); blastShellGeo.rotateX(Math.PI / 2); blastShellGeo.translate(0, 0, -0.36);
    var blastCoreGeo = new T.CylinderGeometry(0.008, 0.07, 0.72, 8, 1, true); blastCoreGeo.rotateX(Math.PI / 2); blastCoreGeo.translate(0, 0, -0.36);
    var blastShell = new T.Mesh(blastShellGeo, K.glow(P.glow, 0.32)); var blastCore = new T.Mesh(blastCoreGeo, K.glow(0xeafff4, 0.85));
    blastShell.frustumCulled = blastCore.frustumCulled = false; blast.add(blastShell); blast.add(blastCore);
    var shockRings = [];
    for (var shi = 0; shi < 3; shi++) { var shr = new T.Mesh(new T.TorusGeometry(0.13, 0.006, 4, 24), K.glow(shi % 2 ? P.glow2 : P.glow, 0.65)); shr.position.set(0, 0, -0.18); shr.visible = false; shr.frustumCulled = false; g.add(shr); shockRings.push(shr); }
    var A = K.arcs(g, 6, 7, P.glow2); w.arcs = A;
    var eSeed = function (a) { a.a = Math.random() * Math.PI * 2; a.b = 0.12 + Math.random() * 0.2; a.c = Math.random() * 2 - 1; };
    var eFill = function (a) {
      var arr = a.arr, n = A.pts;
      for (var k = 0; k < n; k++) { var tt = k / (n - 1), ang = a.a + tt * 1.8, rad = a.b + tt * 0.16; arr[k * 3] = Math.cos(ang) * rad + (Math.random() - 0.5) * 0.03; arr[k * 3 + 1] = Math.sin(ang) * rad + (Math.random() - 0.5) * 0.03; arr[k * 3 + 2] = -0.16 - tt * 0.22 + a.c * 0.02; }
    };
    w.energy = { blast: blast, shockRings: shockRings, arcs: A };
    w.energyMoves = [{ id: 'palm-blast', name: 'Palm Blast' }, { id: 'shockwave', name: 'Shockwave' }, { id: 'elemental-burst', name: 'Elemental Burst' }];
    w.energyMove = 'palm-blast'; w.energyStyle = 'emerald'; w.freezeSeconds = 0; w.attackT = 0;
    w.castPoseSpec = { charge: 'sacred rings gather energy', attack: 'palm thrust releases blast or shockwave' };
    w.setEnergyMove = function (id) { var ok = w.energyMoves.some(function (m) { return m.id === id; }); if (ok) w.energyMove = id; return w.energyMove; };
    w.energySpec = function () { return { weapon: 'energy', physicalWeapon: false, move: w.energyMove, moves: w.energyMoves.map(function (m) { return m.id; }), style: w.energyStyle, pattern: 'sacred-ring-stack', freezeSeconds: w.freezeSeconds || 0, projectileSize: projClean(w.projectileSize), projectileSpeed: projClean(w.projectileSpeed) }; };
    w.setEnergyStyle = function (style, colorHex) {
      var primary = colorHex != null ? colorHex : (style === 'fire' ? 0xff7a1a : style === 'ice' ? 0x7de8ff : style === 'lightning' || style === 'plasma' ? 0x19f0ff : P.glow);
      var secondary = style === 'fire' ? 0xffd24a : style === 'ice' ? 0xe8fbff : style === 'lightning' || style === 'plasma' ? 0xbffcff : P.glow2;
      w.energyStyle = style === 'plasma' ? 'lightning' : style; w.freezeSeconds = style === 'ice' ? 1 : 0;
      em.userData.emissiveBase.setHex(primary); gold.userData.emissiveBase.setHex(secondary);
      blastShell.material.color.setHex(primary); blastCore.material.color.setHex(0xeafff4); A.mat.color.setHex(secondary);
      shockRings.forEach(function (shr, i) { shr.material.color.setHex(i % 2 ? secondary : primary); });
      return w.energySpec();
    };
    w.applyCustomizationVisual = function (c, s) { w.projectileSize = s.projectileSize; w.projectileSpeed = s.projectileSpeed; w.setEnergyStyle(c.style === 'base' ? 'emerald' : c.style, parseInt(c.color.slice(1), 16)); };
    w.handleBox = new T.Box3().setFromCenterAndSize(new T.Vector3(), new T.Vector3(0.056, 0.056, 0.056));
    w.grip.position.set(0, 0, 0); w.palmRing = ring; w.palmRings = [ring, ring2];
    detailSpec(w, 'shaddai-energy', ['counter-rotating sacred ring', '12 orbit nodes', 'faceted palm core', 'palm blast cone', 'expanding shockwave rings', 'elemental arc burst', 'fire ice lightning reads']);
    var ePrev = 'idle';
    w._fx = function (dt, st) {
      if (st === 'attack' && ePrev !== 'attack') w.attackT = 0; else if (st === 'attack') w.attackT += dt; else w.attackT = 0;
      ring.rotation.z += dt * (st === 'attack' ? 9 : st === 'charge' ? 5 + w.chargeT * 3 : st === 'drawn' ? 1.2 : 0.4);
      ring2.rotation.z -= dt * (st === 'attack' ? 6 : st === 'charge' ? 3.5 + w.chargeT * 2 : st === 'drawn' ? 0.8 : 0.25);
      ring2.scale.setScalar(st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.22 : st === 'attack' ? 1.1 : 1);
      coreFacet.rotation.y += dt * (st === 'attack' ? 8 : 2);
      ring2.visible = st !== 'idle' || w.gain > 0.4;
      var sc = st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.35 + Math.sin(w.time * 18) * 0.03 : st === 'attack' ? 1.15 : 1;
      ring.scale.setScalar(sc); halo.scale.setScalar(0.8 + w.gain * 0.35);
      ring.visible = st !== 'idle' || w.gain > 0.4;
      var thrust = st === 'attack' ? Math.min(1, w.attackT * 8) : 0;
      ring.position.z = -0.13 - thrust * 0.07; ring2.position.z = -0.145 - thrust * 0.07;
      core.scale.setScalar(st === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.7 : st === 'attack' ? 1.5 : 1);
      blast.visible = st === 'attack' && w.energyMove !== 'shockwave';
      blast.scale.setScalar((w.energyMove === 'elemental-burst' ? 0.75 : 1) * Math.sqrt(projClean(w.projectileSize)));
      blast.position.z = -0.16 - thrust * 0.05;
      for (var si = 0; si < shockRings.length; si++) {
        var sr = shockRings[si], ph = st === 'attack' ? (w.attackT * 2.2 + si * 0.33) % 1 : 0;
        sr.visible = st === 'attack' && w.energyMove !== 'palm-blast';
        sr.scale.setScalar(0.5 + ph * 2.1);
        sr.position.z = -0.18 - ph * 0.12;
        sr.rotation.z += dt * (2 + si);
      }
      runArcs(A, dt, st === 'attack' ? (w.energyMove === 'elemental-burst' ? 42 : 18) : st === 'charge' ? 16 + w.chargeT * 12 : 0, eFill, eSeed);
      ePrev = st;
    };
  }

  // ── FORGE ARCHETYPE WEAPON PROPOSALS (2026-11-29) ────────────────────────────────────────────
  // PROPOSAL ONLY: candidate signature weapons for the 8 Forge archetypes, built for Israel's
  // ruling. Deliberately NOT in AGENTS/BUILDERS — nothing here is locked, equipped, or sold.
  // buildProposalWeapon returns the same weapon object shape as buildAgentWeapon so the host
  // can attach/swing-verify candidates in harness. Weapon space: +Y tip, -Z edge, grip at origin.
  var PROPOSAL_PALETTES = {
    vanguard:      { glow: 0xffc94d, glow2: 0xfff3c4, steel: 0xaab3bd, dark: 0x2a2f36, wrap: 0x4a3421 },
    ghost:         { glow: 0x9be7ff, glow2: 0xe6fbff, steel: 0x9fb4c4, dark: 0x10151c, wrap: 0x1c2733 },
    artisan:       { glow: 0xff8c3a, glow2: 0xffd9a0, steel: 0x8f9299, dark: 0x241a12, wrap: 0x3d2c1c },
    'oracle-arch': { glow: 0xc99aff, glow2: 0xf3e8ff, steel: 0xb9a7d8, dark: 0x251438, wrap: 0x3c2560 },
    'street-deity':{ glow: 0xff4fd8, glow2: 0xffd6f6, steel: 0x9aa1a9, dark: 0x17121c, wrap: 0x2b2033 },
    'gaia-link':   { glow: 0x6dff8a, glow2: 0xe2ffd9, steel: 0x7f9a72, dark: 0x1c2b16, wrap: 0x33491f },
    psionic:       { glow: 0xff6bd5, glow2: 0xffe0f7, steel: 0xb9c4d8, dark: 0x1c1226, wrap: 0x2e1f45 },
    harvester:     { glow: 0xffd24d, glow2: 0xfff6cf, steel: 0xa8a29a, dark: 0x211a10, wrap: 0x40331d }
  };
  // Rigging fix (2026-11-29, Israel: "fix the weapon rigging"): the fist sits at the grip
  // ORIGIN, the working head lives at the far +Y end, and only a short butt trails below
  // the hand. The first pass ran the whole shaft below the origin with the head near the
  // fist, so staffs/scythe read butt-first in the swing (orb/thorn/blade at the hand).
  function proposalHandle(K, parts, below, above) {
    var T = K.THREE, P = K.P;
    var wrap = K.std(P.wrap, { metal: 0.05, rough: 0.85, flat: true });
    var dark = K.std(P.dark, { metal: 0.2, rough: 0.8, flat: true });
    var steel = K.std(P.steel, { metal: 0.85, rough: 0.32, flat: true });
    var glow = K.std(P.glow2 || 0xffffff, { metal: 0.15, rough: 0.25, emissive: P.glow, ei: 1.35, flat: true });
    var len = below + above;
    parts.add(wrap, new T.CylinderGeometry(0.02, 0.022, len, 12), 0, (above - below) / 2, 0, 0, 0, 0, 1, 1, 1, true);
    parts.add(dark, new T.SphereGeometry(0.02, 10, 8), 0, -below + 0.01, 0);
    // detail pass: collars, grip rings, spiral conduit, ferrule and pommel gem stay inside the
    // existing grip/butt bounds so the fist-at-origin rigging contract is unchanged.
    parts.add(steel, new T.TorusGeometry(0.023, 0.004, 4, 14), 0, -below + 0.025, 0, Math.PI / 2, 0, 0);
    parts.add(steel, new T.TorusGeometry(0.0235, 0.004, 4, 14), 0, 0, 0, Math.PI / 2, 0, 0);
    if (above > 0.12) parts.add(steel, new T.TorusGeometry(0.022, 0.0035, 4, 14), 0, above - 0.025, 0, Math.PI / 2, 0, 0);
    [-0.055, 0.055].forEach(function (gy) { if (gy > -below + 0.02 && gy < above - 0.01) parts.add(glow, new T.TorusGeometry(0.0215, 0.0022, 3, 12), 0, gy, 0, Math.PI / 2, 0, 0); });
    var helix = [], h0 = Math.max(-below + 0.03, -0.11), h1 = Math.min(above - 0.015, 0.1);
    if (h1 > h0 + 0.04) {
      for (var hi = 0; hi <= 20; hi++) { var ht = hi / 20, ha = ht * Math.PI * 5; helix.push(new T.Vector3(Math.cos(ha) * 0.0225, h0 + ht * (h1 - h0), Math.sin(ha) * 0.0225)); }
      parts.add(glow, new T.TubeGeometry(new T.CatmullRomCurve3(helix), 20, 0.0018, 3, false));
    }
    if (above > 0.35) parts.add(steel, new T.CylinderGeometry(0.026, 0.02, 0.035, 10, 1), 0, above - 0.018, 0);
    parts.add(glow, new T.OctahedronGeometry(0.011, 0), 0, -below + 0.004, 0, 0, 0, 0, 1, 1.45, 1);
    return { wrap: wrap, dark: dark, steel: steel, glow: glow };
  }
  function detailBlade(K, parts, mat, edgeMat, y0, len, width, curve) {
    var T = K.THREE, rings = [], N = 12;
    for (var i = 0; i <= N; i++) {
      var t = i / N, y = y0 + t * len, w = width * (1 - 0.28 * t), th = 0.011 * (1 - 0.45 * t);
      var zc = (curve || 0) * t * t, tk = Math.max(0, (t - 0.86) / 0.14), zs = w / 2 + zc, ze = -w / 2 + zc + tk * tk * w * 0.94;
      var zr = zs - (zs - ze) * 0.3, zf = zs - (zs - ze) * 0.62;
      if (i === N) th = 0.0008;
      rings.push([[-th / 2, y, zs], [-th * 0.56, y, zr], [-th * 0.32, y, zf], [0, y, ze], [th * 0.32, y, zf], [th * 0.56, y, zr], [th / 2, y, zs]]);
    }
    parts.add(mat, K.loft(rings, true));
    parts.add(edgeMat, new T.BoxGeometry(0.0035, len * 0.88, 0.0035), 0, y0 + len * 0.45, -width * 0.34 + (curve || 0) * 0.45);
    parts.add(edgeMat, new T.BoxGeometry(0.005, len * 0.8, 0.0025), 0, y0 + len * 0.42, width * 0.08 + (curve || 0) * 0.4);
  }
  function buildVanguardProposal(K, w) { // aegis short sword: broad blade, tower guard
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.13, 0.03);
    var steel = K.std(P.steel, { metal: 0.85, rough: 0.32, flat: true }), gold = K.std(P.glow, { metal: 0.7, rough: 0.3, emissive: 0x6b5010, ei: 0.9, flat: true });
    parts.add(gold, new T.BoxGeometry(0.17, 0.022, 0.052), 0, 0.04, 0);
    [-1, 1].forEach(function (sx) {
      parts.add(gold, new T.BoxGeometry(0.018, 0.055, 0.04), sx * 0.082, 0.055, 0, 0, 0, sx * -0.25);
      parts.add(steel, new T.OctahedronGeometry(0.012, 0), sx * 0.09, 0.075, 0, 0, 0, 0, 1, 1.5, 0.6);
    });
    parts.add(gold, new T.OctahedronGeometry(0.02, 0), 0, 0.045, -0.028, 0, 0, Math.PI / 4, 1, 1, 0.45);
    detailBlade(K, parts, steel, gold, 0.055, 0.52, 0.062, 0);
    [0.16, 0.3, 0.44].forEach(function (ry) { parts.add(gold, new T.BoxGeometry(0.018, 0.006, 0.006), 0, ry, -0.026); });
    [0.08, 0.13].forEach(function (ry) { parts.add(gold, new T.TorusGeometry(0.032, 0.0035, 5, 18), 0, ry, 0, Math.PI / 2, 0, 0); });
    [-1, 1].forEach(function (sx) { [-0.024, 0.024].forEach(function (gz) { parts.add(steel, new T.OctahedronGeometry(0.006, 0), sx * 0.055, 0.04, gz, 0, 0, 0, 1, 1, 0.5); }); });
    parts.add(gold, new T.OctahedronGeometry(0.008, 0), 0, 0.52, -0.012, 0, 0, 0, 1, 1.4, 0.5);
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'vanguard-aegis-short-sword', ['tower guard wings', 'lofted broad blade', 'gold fuller channel', 'guard boss gem', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'blade-base rings', 'guard face rivets', 'tip gem'], '2026-12-01');
  }
  function buildGhostProposal(K, w) { // phase dagger: short curved blade
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.11, 0.02);
    var blade = K.std(0xd8f6ff, { metal: 0.2, rough: 0.22, emissive: P.glow, ei: 1.5, flat: true }), dark = K.std(P.dark, { metal: 0.35, rough: 0.55, flat: true }), bright = K.std(0xffffff, { metal: 0, rough: 0.15, emissive: P.glow2, ei: 2.0, flat: true });
    parts.add(dark, new T.BoxGeometry(0.095, 0.016, 0.032), 0, 0.03, 0);
    [-1, 1].forEach(function (sx) { parts.add(dark, new T.ConeGeometry(0.009, 0.045, 4, 1), sx * 0.052, 0.04, 0, 0, 0, sx * -1.1); });
    detailBlade(K, parts, blade, bright, 0.04, 0.3, 0.038, -0.055);
    parts.add(bright, new T.TorusGeometry(0.018, 0.003, 4, 12), 0, 0.045, -0.01, Math.PI / 2, 0, 0);
    parts.add(bright, new T.OctahedronGeometry(0.009, 0), 0, 0.2, -0.032, 0, 0, 0, 1, 1.6, 0.5);
    [0.08, 0.14].forEach(function (ry) { parts.add(bright, new T.TorusGeometry(0.02, 0.003, 5, 18), 0, ry, -0.008, Math.PI / 2, 0, 0); });
    [0.12, 0.2, 0.28].forEach(function (py) { parts.add(bright, new T.OctahedronGeometry(0.006, 0), 0, py, -0.026 - py * 0.06, 0, 0, 0, 1, 1.3, 0.5); });
    [-1, 1].forEach(function (sx) { parts.add(bright, new T.OctahedronGeometry(0.005, 0), sx * 0.03, 0.03, -0.018, 0, 0, 0, 1, 1, 0.5); });
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'ghost-phase-dagger', ['curved lofted blade', 'phase edge channel', 'guard fins', 'emitter ring', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'phase blade rings', 'edge pips', 'guard rivets'], '2026-12-01');
  }
  function buildArtisanProposal(K, w) { // forge maul-wrench: head at the far end of the haft
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.16, 0.3);
    var steel = K.std(P.steel, { metal: 0.82, rough: 0.36, flat: true }), dark = K.std(P.dark, { metal: 0.45, rough: 0.5, flat: true }), hot = K.std(P.glow, { metal: 0.3, rough: 0.35, emissive: 0x8a3c08, ei: 1.35, flat: true });
    parts.add(steel, new T.BoxGeometry(0.105, 0.105, 0.17), 0, 0.36, 0);
    parts.add(dark, new T.BoxGeometry(0.115, 0.035, 0.12), 0, 0.405, 0);
    parts.add(dark, new T.BoxGeometry(0.115, 0.035, 0.12), 0, 0.315, 0);
    parts.add(hot, new T.BoxGeometry(0.11, 0.038, 0.055), 0, 0.36, -0.092);
    parts.add(hot, new T.TorusGeometry(0.038, 0.005, 4, 14), 0, 0.36, -0.122, 0, 0, 0);
    parts.add(steel, new T.BoxGeometry(0.06, 0.085, 0.02), 0, 0.445, 0.075, 0.4, 0, 0);
    parts.add(steel, new T.BoxGeometry(0.025, 0.07, 0.02), 0.035, 0.43, 0.085, 0.4, 0, -0.25);
    parts.add(steel, new T.BoxGeometry(0.025, 0.07, 0.02), -0.035, 0.43, 0.085, 0.4, 0, 0.25);
    [-0.04, 0.04].forEach(function (px) { [-0.035, 0.035].forEach(function (py) { parts.add(hot, new T.OctahedronGeometry(0.009, 0), px, 0.36 + py, -0.088, 0, 0, 0, 1, 1, 0.5); }); });
    [0.16, 0.24].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.026, 0.0035, 5, 18), 0, ry, 0, Math.PI / 2, 0, 0); });
    [-1, 1].forEach(function (sx) { parts.add(hot, new T.BoxGeometry(0.004, 0.08, 0.1), sx * 0.054, 0.36, 0); parts.add(steel, new T.OctahedronGeometry(0.007, 0), sx * 0.035, 0.46, 0.085, 0, 0, 0, 1, 1, 0.5); });
    parts.add(steel, new T.TorusGeometry(0.024, 0.003, 4, 14), 0, 0.06, 0, Math.PI / 2, 0, 0);
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'artisan-forge-maul-wrench', ['bevelled maul plates', 'hot striking face', 'wrench jaw prongs', 'forge rivets', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'haft bands', 'head side strips', 'jaw rivets'], '2026-12-01');
  }
  function buildOracleArchProposal(K, w) { // star orb staff: orb at the far end
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.25, 0.78);
    var steel = K.std(P.steel, { metal: 0.75, rough: 0.3, flat: true }), orb = K.std(0xe9ddff, { metal: 0.1, rough: 0.18, emissive: P.glow, ei: 1.8 }), bright = K.std(0xffffff, { metal: 0, rough: 0.15, emissive: P.glow2, ei: 2.2, flat: true });
    [0.3, 0.48, 0.66].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.024, 0.0035, 4, 14), 0, ry, 0, Math.PI / 2, 0, 0); });
    parts.add(steel, new T.TorusGeometry(0.06, 0.008, 5, 22), 0, 0.86, 0);
    parts.add(steel, new T.TorusGeometry(0.075, 0.005, 5, 22), 0, 0.86, 0, 0.7, 0.3, 0);
    parts.add(orb, new T.SphereGeometry(0.043, 14, 10), 0, 0.86, 0);
    parts.add(bright, new T.OctahedronGeometry(0.026, 0), 0, 0.86, 0, 0, 0, Math.PI / 4, 1, 1.35, 1);
    for (var si = 0; si < 8; si++) { var sa = si * Math.PI / 4; parts.add(bright, new T.ConeGeometry(0.008, 0.045, 4, 1), Math.cos(sa) * 0.068, 0.86 + Math.sin(sa) * 0.068, 0, 0, 0, sa - Math.PI / 2); }
    for (var pi = 0; pi < 4; pi++) { var pa = pi * Math.PI / 2 + Math.PI / 4; parts.add(steel, new T.ConeGeometry(0.009, 0.07, 4, 1), Math.cos(pa) * 0.035, 0.79, Math.sin(pa) * 0.035, Math.sin(pa) * 0.35, 0, -Math.cos(pa) * 0.35); }
    parts.add(steel, new T.TorusGeometry(0.024, 0.0035, 5, 18), 0, 0.12, 0, Math.PI / 2, 0, 0);
    [0.39, 0.57, 0.75].forEach(function (py) { parts.add(bright, new T.OctahedronGeometry(0.008, 0), 0, py, -0.024, 0, 0, 0, 1, 1.3, 0.5); });
    [[0.06, 0.86], [-0.06, 0.86], [0, 0.92], [0, 0.8]].forEach(function (gp) { parts.add(bright, new T.OctahedronGeometry(0.009, 0), gp[0], gp[1], 0); });
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'oracle-arch-star-orb-staff', ['shaft collar rings', 'dual orbit rings', 'star spike crown', 'faceted orb core', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'shaft base ring', 'shaft glow pips', 'orbit ring gems'], '2026-12-01');
  }
  function buildStreetDeityProposal(K, w) { // neon chain baton: chain + baton at the far end
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.14, 0.04);
    var steel = K.std(P.steel, { metal: 0.82, rough: 0.32, flat: true }), neon = K.std(P.glow, { metal: 0.2, rough: 0.25, emissive: 0x8a1166, ei: 1.7, flat: true }), bright = K.std(0xffffff, { metal: 0, rough: 0.18, emissive: P.glow2, ei: 2.0, flat: true });
    for (var i = 0; i < 5; i++) {
      parts.add(steel, new T.TorusGeometry(0.022, 0.006, 5, 12), 0, 0.07 + i * 0.04, 0, i % 2 ? Math.PI / 2 : 0, 0, 0);
      parts.add(neon, new T.OctahedronGeometry(0.007, 0), 0, 0.07 + i * 0.04, 0);
    }
    parts.add(steel, new T.CylinderGeometry(0.026, 0.02, 0.03, 10, 1), 0, 0.285, 0);
    parts.add(neon, new T.CylinderGeometry(0.02, 0.024, 0.22, 12), 0, 0.39, 0);
    [0.315, 0.39, 0.465].forEach(function (ry) { parts.add(bright, new T.TorusGeometry(0.024, 0.0035, 4, 14), 0, ry, 0, Math.PI / 2, 0, 0); });
    parts.add(bright, new T.BoxGeometry(0.004, 0.18, 0.004), 0.022, 0.39, 0);
    parts.add(bright, new T.BoxGeometry(0.004, 0.18, 0.004), -0.022, 0.39, 0);
    parts.add(steel, new T.ConeGeometry(0.018, 0.045, 6, 1), 0, 0.52, 0);
    parts.add(steel, new T.CylinderGeometry(0.03, 0.03, 0.008, 12, 1), 0, 0.055, 0);
    parts.add(bright, new T.TorusGeometry(0.026, 0.0035, 5, 18), 0, 0.5, 0, Math.PI / 2, 0, 0);
    [[0.024, 0.35], [-0.024, 0.43]].forEach(function (pp) { parts.add(bright, new T.OctahedronGeometry(0.007, 0), pp[0], pp[1], 0); });
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'street-deity-neon-chain-baton', ['beaded chain links', 'segmented neon baton', 'bright conduit rails', 'steel end spike', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'guard disc', 'baton end ring', 'conduit pips'], '2026-12-01');
  }
  function buildGaiaProposal(K, w) { // thorn staff: thorn + leaves at the far end
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.25, 0.82);
    var wood = K.std(0x5d4630, { metal: 0.05, rough: 0.9, flat: true }), leaf = K.std(P.glow, { metal: 0.05, rough: 0.55, emissive: 0x1d5c2a, ei: 1.0, flat: true }), seed = K.std(0xeaffd8, { metal: 0, rough: 0.25, emissive: P.glow2, ei: 1.7, flat: true });
    var rootPts = []; for (var ri = 0; ri <= 22; ri++) { var ra = ri * 0.8; rootPts.push(new T.Vector3(Math.cos(ra) * 0.024, 0.18 + ri * 0.026, Math.sin(ra) * 0.024)); }
    parts.add(wood, new T.TubeGeometry(new T.CatmullRomCurve3(rootPts), 22, 0.004, 3, false));
    [0.32, 0.52, 0.72].forEach(function (ry, i) { parts.add(wood, new T.ConeGeometry(0.012, 0.07, 5, 1), (i % 2 ? -1 : 1) * 0.026, ry, 0, 0, 0, (i % 2 ? 1 : -1) * 0.8); });
    parts.add(wood, new T.ConeGeometry(0.023, 0.17, 7), 0, 0.9, 0);
    parts.add(seed, new T.OctahedronGeometry(0.018, 0), 0, 0.83, -0.018, 0, 0, 0, 1, 1.5, 0.7);
    [[0.05, 0.85, -0.75], [-0.045, 0.8, 0.85], [0.035, 0.75, -1.0], [-0.03, 0.7, 1.05]].forEach(function (lf) { parts.add(leaf, new T.ConeGeometry(0.036, 0.13, 4), lf[0], lf[1], 0, 0, 0, lf[2], 1, 1, 0.28); });
    parts.add(wood, new T.TorusGeometry(0.026, 0.0035, 5, 18), 0, 0.16, 0, Math.PI / 2, 0, 0);
    parts.add(wood, new T.TorusGeometry(0.024, 0.003, 4, 14), 0, 0.66, 0, Math.PI / 2, 0, 0);
    [0.42, 0.62].forEach(function (py) { parts.add(seed, new T.OctahedronGeometry(0.008, 0), 0, py, -0.024, 0, 0, 0, 1, 1.3, 0.5); });
    [0.32, 0.52, 0.72].forEach(function (ry, i) { parts.add(leaf, new T.OctahedronGeometry(0.007, 0), (i % 2 ? -1 : 1) * 0.02, ry, -0.018, 0, 0, 0, 1, 1, 0.5); });
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'gaia-link-thorn-staff', ['root spiral', 'shaft thorns', 'leaf cluster', 'seed gem', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'root collar rings', 'shaft seed pips', 'thorn base gems'], '2026-12-01');
  }
  function buildPsionicProposal(K, w) { // psi blade: hilt + energy blade
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.12, 0.02);
    var dark = K.std(P.dark, { metal: 0.45, rough: 0.45, flat: true }), psi = K.std(0xffd7f4, { metal: 0.1, rough: 0.18, emissive: P.glow, ei: 2.0, flat: true }), bright = K.std(0xffffff, { metal: 0, rough: 0.12, emissive: P.glow2, ei: 2.4, flat: true });
    parts.add(dark, new T.BoxGeometry(0.075, 0.02, 0.032), 0, 0.03, 0);
    [-1, 1].forEach(function (sx) { parts.add(dark, new T.ConeGeometry(0.009, 0.05, 4, 1), sx * 0.045, 0.055, 0, 0, 0, sx * -0.7); });
    parts.add(bright, new T.TorusGeometry(0.02, 0.0035, 4, 14), 0, 0.05, 0, Math.PI / 2, 0, 0);
    detailBlade(K, parts, psi, bright, 0.045, 0.62, 0.042, 0);
    [0.18, 0.32, 0.46].forEach(function (ry) { parts.add(bright, new T.BoxGeometry(0.014, 0.005, 0.006), 0, ry, -0.016); });
    [0.07, 0.11].forEach(function (ry) { parts.add(bright, new T.TorusGeometry(0.024, 0.0035, 5, 18), 0, ry, 0, Math.PI / 2, 0, 0); });
    parts.add(bright, new T.BoxGeometry(0.003, 0.5, 0.003), 0, 0.35, -0.014);
    [-1, 1].forEach(function (sx) { parts.add(bright, new T.OctahedronGeometry(0.006, 0), sx * 0.03, 0.03, -0.018, 0, 0, 0, 1, 1, 0.5); });
    parts.build(w.group);
    var shell = new T.Mesh(new T.BoxGeometry(0.055, 0.62, 0.026), K.glow(P.glow, 0.16)); shell.position.set(0, 0.35, 0); w.group.add(shell);
    w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'psionic-psi-blade', ['emitter prongs', 'lofted psi blade', 'energy bands', 'glow shell', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'emitter rings', 'blade core strip', 'hilt rivets'], '2026-12-01');
  }
  function buildHarvesterProposal(K, w) { // harvest scythe: blade arcs from the TOP of the haft
    var T = K.THREE, P = K.P, parts = K.parts(); proposalHandle(K, parts, 0.28, 0.98);
    var steel = K.std(P.steel, { metal: 0.86, rough: 0.3, flat: true }), gold = K.std(P.glow, { metal: 0.7, rough: 0.3, emissive: 0x6b5010, ei: 0.85, flat: true }), bright = K.std(0xffffff, { metal: 0.2, rough: 0.2, emissive: P.glow2, ei: 1.4, flat: true });
    parts.add(gold, new T.BoxGeometry(0.075, 0.05, 0.075), 0, 0.98, 0);
    parts.add(gold, new T.TorusGeometry(0.032, 0.005, 4, 14), 0, 0.98, -0.04, 0, 0, 0);
    // curved blade in tapered segments sweeping sideways (-X) from the haft top, edge on -Z;
    // the gripRot carry pitch below keeps the blade sweeping at body height, never ground-scraping.
    // Segments chain joint-to-joint with overlap past each joint so the blade reads as one
    // continuous sweep at any angle (the old free-floating segment centres left wedge gaps
    // that showed disjoint at the first-person angle).
    var joints = [[0, 1.0], [-0.22, 1.005], [-0.42, 0.96], [-0.575, 0.875]];
    var segH = [0.055, 0.05, 0.045];
    for (var si = 0; si < 3; si++) {
      var j0 = joints[si], j1 = joints[si + 1];
      var dx = j1[0] - j0[0], dy = j1[1] - j0[1], len = Math.hypot(dx, dy), rz = Math.atan2(dy, dx);
      var mx = (j0[0] + j1[0]) / 2, my = (j0[1] + j1[1]) / 2, h = segH[si];
      parts.add(steel, new T.BoxGeometry(len + 0.04, h, 0.012), mx, my, -0.02, 0, 0, rz);
      parts.add(bright, new T.BoxGeometry(len + 0.02, 0.006, 0.004), mx + Math.sin(rz) * h * 0.32, my - Math.cos(rz) * h * 0.32, -0.028, 0, 0, rz);
      parts.add(gold, new T.OctahedronGeometry(0.009, 0), j1[0], j1[1] + 0.012, -0.028, 0, 0, rz, 1, 1, 0.5);
    }
    var tdx = joints[3][0] - joints[2][0], tdy = joints[3][1] - joints[2][1], tlen = Math.hypot(tdx, tdy);
    parts.add(steel, new T.ConeGeometry(0.02, 0.12, 4), joints[3][0] + tdx / tlen * 0.03, joints[3][1] + tdy / tlen * 0.03, -0.02, 0, Math.PI / 4, Math.atan2(-tdx, tdy), 1, 1, 0.4);
    parts.add(gold, new T.ConeGeometry(0.016, 0.07, 5, 1), 0.045, 0.94, 0, 0, 0, -0.8);
    [0.35, 0.65].forEach(function (ry) { parts.add(gold, new T.TorusGeometry(0.026, 0.0035, 5, 18), 0, ry, 0, Math.PI / 2, 0, 0); });
    [-1, 1].forEach(function (sx) { parts.add(gold, new T.OctahedronGeometry(0.008, 0), sx * 0.03, 0.98, -0.04, 0, 0, 0, 1, 1, 0.5); });
    parts.add(bright, new T.OctahedronGeometry(0.009, 0), 0.045, 0.9, 0, 0, 0, 0, 1, 1.3, 0.6);
    parts.build(w.group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0); w.gripRot = [-1.15, 0, 0];
    detailSpec(w, 'harvester-scythe', ['tapered blade segments', 'bright cutting edge', 'gold blade rivets', 'counterweight spike', 'collared grip rings', 'spiral grip conduit', 'pommel gem', 'haft bands', 'collar rivets', 'counterweight gem'], '2026-12-01');
  }
  var PROPOSAL_BUILDERS = {
    vanguard: buildVanguardProposal, ghost: buildGhostProposal, artisan: buildArtisanProposal,
    'oracle-arch': buildOracleArchProposal, 'street-deity': buildStreetDeityProposal,
    'gaia-link': buildGaiaProposal, psionic: buildPsionicProposal, harvester: buildHarvesterProposal
  };
  var PROPOSAL_NAMES = {
    vanguard: 'aegis short sword', ghost: 'phase dagger', artisan: 'forge maul-wrench',
    'oracle-arch': 'star orb staff', 'street-deity': 'neon chain baton', 'gaia-link': 'thorn staff',
    psionic: 'psi blade', harvester: 'harvest scythe'
  };
  // 2026-12-01 refill-10 sheathe audit: per-archetype back mounts. Staffs ride tip-up
  // (tip-down put the thorn/orb at calf height in the run leg swing); the maul sits
  // farther off the back for its deep head; the scythe keeps tip-down with the carry
  // pitch now hand-only (sheatheWeapon clears gripRot).
  var PROPOSAL_SHEATHE = {
    vanguard: { pos: [0.12, 0.12, -0.19], dir: [-0.4, -1, 0] },
    ghost: { pos: [0.12, 0.12, -0.19], dir: [-0.4, -1, 0] },
    artisan: { pos: [0.12, 0.14, -0.28], dir: [-0.4, -1, 0] },
    'oracle-arch': { pos: [0.10, -0.02, -0.20], dir: [-0.28, 1, 0] },
    'street-deity': { pos: [0.12, 0.12, -0.19], dir: [-0.4, -1, 0] },
    'gaia-link': { pos: [0.10, -0.02, -0.20], dir: [-0.28, 1, 0] },
    psionic: { pos: [0.12, 0.12, -0.19], dir: [-0.4, -1, 0] },
    harvester: { pos: [0.10, 0.16, -0.20], dir: [-0.7, -1, 0] }
  };
  window.PROPOSAL_ARCHETYPES = Object.keys(PROPOSAL_BUILDERS);
  window.proposalNameFor = function (a) { return own(PROPOSAL_NAMES, String(a || '').toLowerCase()) || null; };
  window.buildProposalWeapon = function (opts) {
    var THREE = opts.THREE, arch = String(opts.archetype || '').toLowerCase();
    if (!own(PROPOSAL_BUILDERS, arch)) throw new Error('buildProposalWeapon: unknown archetype ' + opts.archetype);
    var K = kit(THREE, PROPOSAL_PALETTES[arch]);
    var group = new THREE.Group(); group.name = 'proposal_weapon_' + arch;
    var grip = new THREE.Object3D(); grip.name = 'grip'; group.add(grip);
    var w = {
      agent: 'proposal-' + arch, proposal: true, archetype: arch, group: group, grip: grip,
      sheathe: { mode: 'back', pos: PROPOSAL_SHEATHE[arch].pos, dir: PROPOSAL_SHEATHE[arch].dir, face: [0, 0, -1] },
      emissiveMats: K.emissive, glowMats: K.glows, frame: 'blade',
      state: 'idle', gain: 0.35, time: 0, chargeT: 0, flicker: 1, drawn: true, handleBox: null
    };
    PROPOSAL_BUILDERS[arch](K, w);
    attachCustomizationSeam(w, 'proposal-' + arch);
    var em = K.emissive, gl = K.glows;
    w.hitStop = function (outcome) { w._hitStop = { outcome: outcome || 'hit', t: 0 }; return w._hitStop; };
    w.update = function (dt, state) {
      dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
      dt = hitStopDt(w, dt);   // 2026-12-06: contact dip scales the weapon fx clock only (mount/IK keep real dt in the wrapper)
      if (state !== 'drawn' && state !== 'attack' && state !== 'charge') state = 'idle';
      w.state = state; w.time = weaponTime(w.time, dt); w.chargeT = weaponChargeT(w.chargeT, dt, state === 'charge');
      var tgt = state === 'attack' ? 1.7 : state === 'charge' ? 1.1 + Math.min(w.chargeT, 1.5) * 0.8 : state === 'drawn' ? 1 : 0.35;
      if (!isFinite(w.gain) || w.gain < 0 || w.gain > 2) w.gain = 0.35;   // 2026-12-05: poisoned gain NaNed/blow out every emissive forever; organic gain stays in [0.35, 1.7]
      w.gain += (tgt - w.gain) * (1 - Math.exp(-dt * 10));
      if (!isFinite(w.flicker)) w.flicker = 1; var gn = w.gain * w.flicker; if (!isFinite(gn)) gn = 0.35;   // 2026-12-05: NaN flicker NaNed emissive + glow opacity
      for (var i = 0; i < em.length; i++) em[i].emissive.copy(em[i].userData.emissiveBase).multiplyScalar(gn);
      for (var j = 0; j < gl.length; j++) gl[j].opacity = Math.min(1, gl[j].userData.opacityBase * gn);
    };
    w.update(0, 'idle');
    return w;
  };

  // ── combat r3 arsenal: second original proposal per agent/archetype family ─────────────────────
  // PROPOSAL only until Israel rules: builders exist for grip/look proof, nothing auto-equips them.
  var ARSENAL = {
    'zerox-storm-tanto': { family: 'zerox', name: 'storm tanto', kind: 'blade' },
    'nexus-prism-lance': { family: 'nexus', name: 'prism lance', kind: 'lance' },
    'pikadon-aegis-maul': { family: 'pikadon', name: 'aegis maul', kind: 'maul' },
    'oracle-comet-wand': { family: 'oracle', name: 'comet wand', kind: 'wand' },
    'turtle-tide-trident': { family: 'turtle', name: 'tide trident', kind: 'trident' },
    'quill-ink-spear': { family: 'quill', name: 'ink spear', kind: 'spear' },
    'shaddai-dawn-scepter': { family: 'shaddai', name: 'dawn scepter', kind: 'scepter' },
    'shaddai-paladin-hammer': { family: 'shaddai', name: 'paladin hammer', kind: 'hammer' },
    'vanguard-oath-halberd': { family: 'vanguard', name: 'oath halberd', kind: 'halberd' },
    'ghost-veil-sickle': { family: 'ghost', name: 'veil sickle', kind: 'sickle' },
    'artisan-rivet-driver': { family: 'artisan', name: 'rivet driver', kind: 'driver' },
    'oracle-arch-eclipse-bowstaff': { family: 'oracle-arch', name: 'eclipse bowstaff', kind: 'bowstaff' },
    'street-deity-halo-chakram': { family: 'street-deity', name: 'halo chakram', kind: 'chakram' },
    'gaia-link-root-antler': { family: 'gaia-link', name: 'root antler staff', kind: 'antler' },
    'psionic-mind-fan': { family: 'psionic', name: 'mind fan', kind: 'fan' },
    'harvester-seed-flail': { family: 'harvester', name: 'seed flail', kind: 'flail' }
  };
  function arsenalPalette(family) { return PALETTES[family] || PROPOSAL_PALETTES[family] || PALETTES.zerox; }
  function addArsenalDetail(K, parts, kind, steel, glow, dark) {
    var T = K.THREE;
    // shared detail language: collar rings, rivets and a glow channel on every arsenal head
    parts.add(steel, new T.TorusGeometry(0.026, 0.004, 4, 14), 0, 0.09, 0, Math.PI / 2, 0, 0);
    parts.add(glow, new T.OctahedronGeometry(0.01, 0), 0, 0.12, -0.02, 0, 0, 0, 1, 1.5, 0.6);
    if (kind === 'blade') {
      detailBlade(K, parts, steel, glow, 0.05, 0.4, 0.04, -0.02);
      [-1, 1].forEach(function (sx) { parts.add(dark, new T.ConeGeometry(0.009, 0.05, 4, 1), sx * 0.045, 0.06, 0, 0, 0, sx * -0.8); });
    } else if (kind === 'lance') {
      parts.add(glow, new T.OctahedronGeometry(0.035, 0), 0, 0.62, 0, 0, 0, 0, 1, 2.2, 1);
      [0.34, 0.5, 0.72].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.028, 0.004, 4, 14), 0, ry, 0, Math.PI / 2, 0, 0); });
      [-1, 1].forEach(function (sx) { parts.add(steel, new T.BoxGeometry(0.008, 0.16, 0.03), sx * 0.035, 0.28, 0, 0, 0, sx * 0.18); });
    } else if (kind === 'maul') {
      [-1, 1].forEach(function (sz) { parts.add(dark, new T.TorusGeometry(0.045, 0.005, 4, 14), 0, 0.42, sz * 0.105, 0, 0, 0); });
      [-0.055, 0.055].forEach(function (px) { parts.add(glow, new T.OctahedronGeometry(0.011, 0), px, 0.42, -0.112, 0, 0, 0, 1, 1, 0.5); });
    } else if (kind === 'hammer') {
      // paladin hammer haft dressing: collar bands, sacred inlay strips, lantern gem
      [0.2, 0.3].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.0235, 0.0038, 4, 14), 0, ry, 0, Math.PI / 2, 0, 0); });
      [-1, 1].forEach(function (sx) { parts.add(glow, new T.BoxGeometry(0.004, 0.09, 0.004), sx * 0.02, 0.25, 0, 0, 0, 0); });
      parts.add(glow, new T.OctahedronGeometry(0.011, 0), 0, 0.32, 0.021, 0, 0, 0, 1, 1.45, 1);
      parts.add(steel, new T.TorusGeometry(0.0235, 0.004, 4, 14), 0, -0.1, 0, Math.PI / 2, 0, 0);
    } else if (kind === 'wand') {
      parts.add(glow, new T.TorusGeometry(0.095, 0.005, 4, 20), 0, 0.52, 0, 1.1, 0.2, 0);
      for (var wi = 0; wi < 6; wi++) { var wa = wi * Math.PI / 3; parts.add(glow, new T.ConeGeometry(0.007, 0.04, 4, 1), Math.cos(wa) * 0.07, 0.52 + Math.sin(wa) * 0.07, 0, 0, 0, wa - Math.PI / 2); }
    } else if (kind === 'trident') {
      [-0.07, 0, 0.07].forEach(function (x) { parts.add(steel, new T.ConeGeometry(0.009, 0.05, 4, 1), x + (x ? Math.sign(x) * 0.018 : 0.018), 0.76, 0, 0, 0, x ? Math.sign(x) * -0.7 : -0.7); });
      parts.add(glow, new T.TorusGeometry(0.04, 0.004, 4, 14), 0, 0.56, -0.018, 0, 0, 0);
    } else if (kind === 'spear') {
      detailBlade(K, parts, steel, glow, 0.38, 0.42, 0.055, 0);
      [-1, 1].forEach(function (sx) { parts.add(dark, new T.ConeGeometry(0.009, 0.05, 4, 1), sx * 0.045, 0.38, 0, 0, 0, sx * -0.7); });
    } else if (kind === 'scepter') {
      parts.add(glow, new T.TorusGeometry(0.062, 0.005, 4, 20), 0, 0.62, -0.01, 0.4, 0.2, 0);
      for (var si = 0; si < 8; si++) { var sa = si * Math.PI / 4; parts.add(steel, new T.OctahedronGeometry(0.008, 0), Math.cos(sa) * 0.09, 0.62 + Math.sin(sa) * 0.09, -0.012); }
    } else if (kind === 'halberd') {
      parts.add(glow, new T.BoxGeometry(0.14, 0.006, 0.004), -0.08, 0.79, -0.02, 0, 0, -0.25);
      parts.add(steel, new T.ConeGeometry(0.012, 0.07, 4, 1), 0.045, 0.82, 0, 0, 0, -0.9);
      [-0.12, -0.05].forEach(function (px) { parts.add(glow, new T.OctahedronGeometry(0.009, 0), px, 0.86, -0.02, 0, 0, 0, 1, 1, 0.5); });
    } else if (kind === 'sickle') {
      parts.add(glow, new T.TorusGeometry(0.095, 0.005, 4, 18, Math.PI * 1.05), 0.04, 0.34, -0.012, 0, 0, -0.5);
      parts.add(steel, new T.ConeGeometry(0.01, 0.05, 4, 1), -0.055, 0.42, 0, 0, 0, 0.8);
    } else if (kind === 'driver') {
      [0.3, 0.38, 0.46].forEach(function (ry) { parts.add(steel, new T.TorusGeometry(0.02, 0.0035, 4, 12), 0, ry, 0, Math.PI / 2, 0, 0); });
      [-1, 1].forEach(function (sx) { parts.add(glow, new T.BoxGeometry(0.004, 0.12, 0.004), sx * 0.033, 0.18, 0.02); });
    } else if (kind === 'bowstaff') {
      [-1, 1].forEach(function (sx) { parts.add(steel, new T.ConeGeometry(0.009, 0.06, 4, 1), sx * 0.15, 0.72, 0, 0, 0, sx * -0.5); });
      parts.add(glow, new T.OctahedronGeometry(0.016, 0), 0, 0.66, -0.02, 0, 0, 0, 1, 1.5, 0.6);
    } else if (kind === 'chakram') {
      for (var ci = 0; ci < 12; ci++) { var ca = ci * Math.PI / 6; parts.add(glow, new T.ConeGeometry(0.009, 0.032, 4, 1), Math.cos(ca) * 0.165, 0.3 + Math.sin(ca) * 0.165, 0, 0, 0, ca - Math.PI / 2); }
      parts.add(steel, new T.TorusGeometry(0.07, 0.005, 4, 18), 0, 0.3, -0.008);
    } else if (kind === 'antler') {
      [-1, 1].forEach(function (sx) {
        parts.add(glow, new T.ConeGeometry(0.011, 0.12, 4, 1), sx * 0.09, 0.88, 0, 0, 0, sx * -0.65);
        parts.add(glow, new T.ConeGeometry(0.009, 0.09, 4, 1), sx * 0.035, 0.9, 0, 0, 0, sx * -0.25);
      });
    } else if (kind === 'fan') {
      for (var fi = -2; fi <= 2; fi++) parts.add(steel, new T.BoxGeometry(0.008, 0.26, 0.003), fi * 0.038, 0.34, -0.006, 0, 0, fi * 0.18);
      parts.add(glow, new T.TorusGeometry(0.09, 0.004, 4, 18, Math.PI), 0, 0.34, -0.01, 0, 0, Math.PI / 2);
    } else {
      parts.add(glow, new T.TorusGeometry(0.07, 0.005, 4, 16), 0, 0.4, 0, 1.1, 0, 0);
      for (var li = 0; li < 6; li++) { var la = li * Math.PI / 3; parts.add(glow, new T.ConeGeometry(0.008, 0.04, 4, 1), Math.cos(la) * 0.055, 0.4 + Math.sin(la) * 0.055, 0, 0, 0, la - Math.PI / 2); }
    }
  }
  function buildArsenalHead(K, parts, kind) {
    var T = K.THREE, P = K.P;
    var steel = K.std(P.steel, { metal: 0.85, rough: 0.32, flat: true });
    var glow = K.std(P.glow2 || 0xffffff, { metal: 0.15, rough: 0.25, emissive: P.glow, ei: 1.5, flat: true });
    var dark = K.std(P.dark, { metal: 0.35, rough: 0.55, flat: true });
    if (kind === 'blade') { parts.add(dark, new T.TorusGeometry(0.045, 0.008, 6, 18), 0, 0.035, 0, Math.PI / 2, 0, 0); parts.add(glow, new T.BoxGeometry(0.034, 0.34, 0.008), 0, 0.22, -0.006, 0.08, 0, 0); parts.add(glow, new T.ConeGeometry(0.017, 0.09, 4), 0, 0.43, -0.02, 0.18, Math.PI / 4, 0, 1, 1, 0.45); }
    else if (kind === 'lance') { parts.add(dark, new T.BoxGeometry(0.055, 0.22, 0.07), 0, 0.16, 0); parts.add(glow, new T.CylinderGeometry(0.012, 0.02, 0.62, 8), 0, 0.58, 0); parts.add(glow, new T.ConeGeometry(0.035, 0.16, 6), 0, 0.96, 0); parts.add(steel, new T.TorusGeometry(0.045, 0.006, 6, 18), 0, 0.78, 0, Math.PI / 2, 0, 0); }
    else if (kind === 'maul') { parts.add(steel, new T.BoxGeometry(0.16, 0.13, 0.2), 0, 0.42, 0); parts.add(glow, new T.BoxGeometry(0.17, 0.035, 0.06), 0, 0.42, -0.11); parts.add(dark, new T.BoxGeometry(0.05, 0.2, 0.03), 0, 0.55, 0.08, 0.25, 0, 0); }
    else if (kind === 'hammer') {
      // SHADDAI paladin hammer (2026-12-07, Shaddai original — clean-room, no copied model):
      // bevelled twin-face head in Shaddai emerald + gold, sacred-geometry inlays on both
      // ±X faces, dove-wing chevrons, top spike. Head centre HY = 0.42, same station as
      // the maul, so the fist-at-origin rigging contract is unchanged.
      var HY = 0.42;
      parts.add(steel, new T.BoxGeometry(0.15, 0.14, 0.2), 0, HY, 0);                                            // head block
      parts.add(steel, new T.BoxGeometry(0.16, 0.02, 0.21), 0, HY + 0.075, 0);                                  // bevel plates
      parts.add(steel, new T.BoxGeometry(0.16, 0.02, 0.21), 0, HY - 0.075, 0);
      parts.add(steel, new T.CylinderGeometry(0.075, 0.068, 0.05, 8, 1), 0, HY, -0.125, Math.PI / 2, 0, Math.PI / 8); // striking faces
      parts.add(steel, new T.CylinderGeometry(0.068, 0.075, 0.05, 8, 1), 0, HY, 0.125, Math.PI / 2, 0, Math.PI / 8);
      [-1, 1].forEach(function (sz) {
        parts.add(glow, new T.TorusGeometry(0.05, 0.005, 4, 16), 0, HY, sz * 0.152, 0, 0, 0);                   // face rings
        parts.add(glow, new T.OctahedronGeometry(0.016, 0), 0, HY, sz * 0.155, 0, 0, 0, 1, 1, 0.5);            // face gems
      });
      parts.add(steel, new T.ConeGeometry(0.02, 0.09, 6, 1), 0, HY + 0.115, 0);                                 // top spike
      parts.add(steel, new T.TorusGeometry(0.024, 0.004, 4, 12), 0, HY + 0.07, 0, Math.PI / 2, 0, 0);           // spike collar
      [-1, 1].forEach(function (sx) {                                                                            // sacred marks, both faces
        for (var gi = 0; gi < SACRED_MARKS.length; gi++) SACRED_MARKS[gi].forEach(function (s) {
          var S = 0.028, zc = (gi - 1) * 0.052, y1 = HY + s[0] * S, z1 = zc + s[1] * S * 0.7, y2 = HY + s[2] * S, z2 = zc + s[3] * S * 0.7;
          var len = Math.hypot(y2 - y1, z2 - z1);
          parts.add(glow, new T.BoxGeometry(0.004, len + 0.005, 0.0055), sx * 0.076, (y1 + y2) / 2, (z1 + z2) / 2, -Math.atan2(z2 - z1, y2 - y1), 0, 0);
        });
        [-0.04, 0.04].forEach(function (wz) { parts.add(steel, new T.BoxGeometry(0.006, 0.05, 0.016), sx * 0.078, HY, wz, wz > 0 ? 0.5 : -0.5, 0, 0); }); // dove-wing chevrons
      });
      [-0.062, 0.062].forEach(function (px) { [-0.062, 0.062].forEach(function (py) { parts.add(steel, new T.OctahedronGeometry(0.01, 0), px, HY + py, -0.102, 0, 0, 0, 1, 1, 0.5); parts.add(steel, new T.OctahedronGeometry(0.01, 0), px, HY + py, 0.102, 0, 0, 0, 1, 1, 0.5); }); }); // corner rivets
    }
    else if (kind === 'wand') { parts.add(glow, new T.SphereGeometry(0.05, 12, 10), 0, 0.52, 0); parts.add(steel, new T.TorusGeometry(0.075, 0.007, 6, 20), 0, 0.52, 0, 0.5, 0.3, 0); parts.add(glow, new T.ConeGeometry(0.025, 0.18, 5), 0, 0.38, 0.05, Math.PI, 0, 0); }
    else if (kind === 'trident') { [-0.07, 0, 0.07].forEach(function (x, i) { parts.add(glow, new T.CylinderGeometry(0.008, 0.012, i === 1 ? 0.34 : 0.26, 6), x, i === 1 ? 0.72 : 0.68, 0); parts.add(glow, new T.ConeGeometry(0.018, 0.07, 5), x, i === 1 ? 0.92 : 0.84, 0); }); parts.add(steel, new T.BoxGeometry(0.18, 0.025, 0.03), 0, 0.56, 0); }
    else if (kind === 'spear') { parts.add(glow, new T.ConeGeometry(0.045, 0.24, 4), 0, 0.72, 0, 0, Math.PI / 4, 0, 1, 1, 0.35); parts.add(steel, new T.BoxGeometry(0.02, 0.3, 0.02), 0, 0.48, 0); parts.add(dark, new T.BoxGeometry(0.12, 0.02, 0.035), 0, 0.36, 0); }
    else if (kind === 'scepter') { parts.add(glow, new T.TorusGeometry(0.09, 0.012, 8, 24), 0, 0.62, 0); parts.add(glow, new T.SphereGeometry(0.045, 12, 10), 0, 0.62, 0); for (var i = 0; i < 6; i++) { var a = i / 6 * Math.PI * 2; parts.add(glow, new T.BoxGeometry(0.012, 0.09, 0.012), Math.sin(a) * 0.11, 0.62 + Math.cos(a) * 0.11, 0, 0, 0, -a); } }
    else if (kind === 'halberd') { parts.add(glow, new T.ConeGeometry(0.025, 0.18, 5), 0, 0.98, 0); parts.add(steel, new T.BoxGeometry(0.16, 0.12, 0.012), -0.08, 0.84, -0.01, 0, 0, -0.25); parts.add(steel, new T.BoxGeometry(0.03, 0.22, 0.03), 0, 0.78, 0); }
    else if (kind === 'sickle') { parts.add(glow, new T.TorusGeometry(0.11, 0.012, 6, 18, Math.PI * 1.15), 0.04, 0.34, 0, 0, 0, -0.5); parts.add(steel, new T.BoxGeometry(0.025, 0.16, 0.025), 0, 0.18, 0); }
    else if (kind === 'driver') { parts.add(dark, new T.BoxGeometry(0.06, 0.24, 0.09), 0, 0.16, 0); parts.add(glow, new T.CylinderGeometry(0.014, 0.014, 0.2, 8), 0, 0.37, 0); parts.add(steel, new T.BoxGeometry(0.05, 0.04, 0.05), 0, 0.49, 0); }
    else if (kind === 'bowstaff') { parts.add(glow, new T.SphereGeometry(0.042, 12, 10), 0, 0.66, 0); parts.add(steel, new T.TorusGeometry(0.16, 0.009, 6, 20, Math.PI), 0, 0.58, 0, 0, 0, Math.PI / 2); parts.add(glow, new T.BoxGeometry(0.006, 0.3, 0.006), 0, 0.58, 0); }
    else if (kind === 'chakram') { parts.add(glow, new T.TorusGeometry(0.16, 0.014, 8, 28), 0, 0.3, 0); parts.add(steel, new T.BoxGeometry(0.025, 0.2, 0.025), 0, 0.18, 0); }
    else if (kind === 'antler') { parts.add(glow, new T.ConeGeometry(0.02, 0.2, 5), -0.06, 0.82, 0, 0, 0, 0.45); parts.add(glow, new T.ConeGeometry(0.02, 0.2, 5), 0.06, 0.82, 0, 0, 0, -0.45); parts.add(glow, new T.SphereGeometry(0.035, 10, 8), 0, 0.78, 0); }
    else if (kind === 'fan') { for (var f = -2; f <= 2; f++) parts.add(glow, new T.BoxGeometry(0.018, 0.3, 0.006), f * 0.035, 0.34, 0, 0, 0, f * 0.18); parts.add(dark, new T.BoxGeometry(0.1, 0.025, 0.03), 0, 0.18, 0); }
    else { for (var c = 0; c < 4; c++) parts.add(steel, new T.TorusGeometry(0.022, 0.006, 5, 10), 0, 0.14 + c * 0.045, 0, c % 2 ? Math.PI / 2 : 0, 0, 0); parts.add(glow, new T.SphereGeometry(0.055, 10, 8), 0, 0.4, 0); parts.add(glow, new T.ConeGeometry(0.02, 0.08, 5), 0, 0.49, 0); }
    addArsenalDetail(K, parts, kind, steel, glow, dark);
  }
  // ── paladin hammer swing effects (Shaddai original, 2026-12-07) ──────────────────────────────────
  // Sacred impact rings burst from the striking face on the existing strike state, in the
  // Shaddai emerald + gold palette — the same smash language as the PIKADON warhammer,
  // rebuilt for the paladin hammer's own head station (HY 0.42). The realm host pairs this
  // with world-attack-fx ground waves, as it does for the warhammer.
  var PALADIN_SMASH_STYLES = { base: 1, fire: 1, ice: 1, plasma: 1 };
  function buildPaladinHammerFx(K, w) {
    var T = K.THREE, P = K.P, g = w.group;
    var HY = 0.42;
    var smash = new T.Group(); smash.name = 'paladin_hammer_smash'; smash.position.set(0, HY, -0.19); g.add(smash);
    var smashMats = [];
    function smashMat(color, opacity) { var m = K.glow(color, opacity); smashMats.push(m); return m; }
    var impactRings = [];
    for (var sri = 0; sri < 3; sri++) {
      var sring = new T.Mesh(new T.TorusGeometry(0.075 + sri * 0.035, 0.004, 4, 20), smashMat(sri % 2 ? P.glow2 : P.glow, 0.72));
      sring.position.z = -sri * 0.018; sring.visible = false; sring.frustumCulled = false; smash.add(sring); impactRings.push(sring);
    }
    var impactCore = new T.Mesh(new T.OctahedronGeometry(0.026, 0), smashMat(P.glow2, 0.9));
    impactCore.position.z = -0.012; impactCore.visible = false; impactCore.frustumCulled = false; smash.add(impactCore);
    var impactSparks = [];
    for (var ssi = 0; ssi < 6; ssi++) {
      var spark = new T.Mesh(new T.OctahedronGeometry(0.009, 0), smashMat(ssi % 2 ? P.glow2 : P.glow, 0.8));
      var sa = ssi * Math.PI / 3; spark.position.set(Math.cos(sa) * 0.075, Math.sin(sa) * 0.075, -0.03); spark.visible = false; spark.frustumCulled = false; smash.add(spark); impactSparks.push(spark);
    }
    w.smash = { group: smash, impactRings: impactRings, impactCore: impactCore, impactSparks: impactSparks };
    w.smashStyle = 'base'; w.freezeSeconds = 0; w.smashT = 0;
    w.smashSpec = function () { return { weapon: 'paladin hammer', move: 'hammer-smash', groundWaves: 3, crackReads: true, dust: true, pattern: 'sacred-impact-rings', style: w.smashStyle, freezeSeconds: w.freezeSeconds || 0 }; };
    w.setSmashStyle = function (style, colorHex) {
      if (!own(PALADIN_SMASH_STYLES, style)) return w.smashSpec();   // unknown style keeps the current read
      var primary = colorHex != null ? colorHex : (style === 'ice' ? 0x7de8ff : style === 'plasma' ? 0x19f0ff : style === 'fire' ? 0xff7a1a : P.glow);
      var secondary = style === 'ice' ? 0xeafcff : style === 'plasma' ? 0xbffcff : style === 'fire' ? 0xffd9a0 : P.glow2;
      w.smashStyle = style; w.freezeSeconds = style === 'ice' ? 1 : 0;
      w.emissiveMats.forEach(function (m) { if (m.userData.emissiveBase) m.userData.emissiveBase.setHex(primary); });
      smashMats.forEach(function (m, i) { m.color.setHex(i % 2 ? secondary : primary); });
      return w.smashSpec();
    };
    var smashPrev = 'idle';
    w._fx = function (dt, st) {
      w.flicker = 0.85 + 0.15 * Math.sin(w.time * (st === 'charge' ? 14 : 3));
      if (st === 'attack' && smashPrev !== 'attack') w.smashT = 0; else if (st === 'attack') w.smashT += dt; else w.smashT = 0;
      var gathering = st === 'charge', smashing = st === 'attack';
      impactCore.visible = gathering || smashing;
      impactCore.scale.setScalar(gathering ? 0.75 + Math.min(w.chargeT, 1) * 0.45 : 1.25);
      impactCore.rotation.z += dt * (smashing ? 8 : 3);
      for (var ri = 0; ri < impactRings.length; ri++) {
        var ring = impactRings[ri];
        ring.visible = gathering || smashing;
        if (gathering) ring.scale.setScalar(0.55 + Math.min(w.chargeT, 1) * 0.2 + ri * 0.08);
        else if (smashing) { var ph = Math.min(1, w.smashT * 3.2 - ri * 0.16); ring.scale.setScalar(ph <= 0 ? 0.35 : 0.45 + ph * 1.9); }
        ring.rotation.z += dt * (smashing ? 5 + ri : 2);
      }
      for (var si = 0; si < impactSparks.length; si++) {
        var sp = impactSparks[si], ang = si * Math.PI / 3 + w.time * (smashing ? 2.5 : 0.8), rad = smashing ? 0.09 + Math.min(w.smashT * 2.2, 1) * 0.08 : 0.065;
        sp.visible = gathering || smashing;
        sp.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad, -0.03 - (smashing ? Math.min(w.smashT, 0.3) * 0.08 : 0));
        sp.rotation.z += dt * 6;
      }
      smashPrev = st;
    };
    detailSpec(w, 'shaddai-paladin-hammer', ['bevelled twin-face head', 'concentric face rings', 'face gems', 'top spike + collar', 'sacred-geometry inlays', 'dove-wing chevrons', 'corner rivets', 'haft collar bands', 'sacred inlay strips', 'lantern gem', 'gold pommel collar', 'hammer-smash impact rings', 'ground-wave smash spec']);
  }
  window.ARSENAL_IDS = Object.keys(ARSENAL);
  window.arsenalNameFor = function (id) { var a = own(ARSENAL, String(id || '').toLowerCase()); return a ? a.name : null; };
  window.buildArsenalWeapon = function (opts) {
    var THREE = opts.THREE, id = String(opts.id || '').toLowerCase(), spec = own(ARSENAL, id);
    if (!spec) throw new Error('buildArsenalWeapon: unknown id ' + opts.id);
    var K = kit(THREE, arsenalPalette(spec.family));
    var group = new THREE.Group(); group.name = 'arsenal_weapon_' + id;
    var grip = new THREE.Object3D(); grip.name = 'grip'; group.add(grip);
    var w = { agent: 'arsenal-' + id, proposal: true, unlocked: false, family: spec.family, arsenalId: id, group: group, grip: grip, sheathe: { mode: 'back', pos: [0.12, 0.1, -0.16], dir: [-0.4, -1, 0], face: [0, 0, -1] }, emissiveMats: K.emissive, glowMats: K.glows, frame: 'blade', state: 'idle', gain: 0.35, time: 0, chargeT: 0, flicker: 1, drawn: true, handleBox: null };
    var parts = K.parts(); proposalHandle(K, parts, 0.14, spec.kind === 'blade' || spec.kind === 'sickle' || spec.kind === 'chakram' || spec.kind === 'fan' ? 0.08 : 0.55);
    buildArsenalHead(K, parts, spec.kind);
    parts.build(group); w.handleBox = parts.handleBox; w.grip.position.set(0, 0, 0);
    detailSpec(w, 'arsenal-' + spec.kind, ['detailed proposal grip', 'collar rings', 'glow channel', 'kind-specific head detail']);
    if (spec.kind === 'hammer') buildPaladinHammerFx(K, w);   // paladin hammer: smash fx + full detail spec
    attachCustomizationSeam(w, 'arsenal-' + id);
    var em = K.emissive, gl = K.glows;
    w.hitStop = function (outcome) { w._hitStop = { outcome: outcome || 'hit', t: 0 }; return w._hitStop; };
    w.update = function (dt, state) {
      dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
      dt = hitStopDt(w, dt);
      if (state !== 'drawn' && state !== 'attack' && state !== 'charge') state = 'idle';
      w.state = state; w.time = weaponTime(w.time, dt); w.chargeT = weaponChargeT(w.chargeT, dt, state === 'charge');
      var tgt = state === 'attack' ? 1.7 : state === 'charge' ? 1.1 + Math.min(w.chargeT, 1.5) * 0.8 : state === 'drawn' ? 1 : 0.35;
      if (!isFinite(w.gain) || w.gain < 0 || w.gain > 2) w.gain = 0.35;   // 2026-12-05: poisoned gain NaNed/blow out every emissive forever; organic gain stays in [0.35, 1.7]
      w.gain += (tgt - w.gain) * (1 - Math.exp(-dt * 10));
      if (w._fx) w._fx(dt, state);   // 2026-12-07: paladin hammer smash fx; no-op for the other 15 arsenal weapons
      if (!isFinite(w.flicker)) w.flicker = 1; var gn = w.gain * w.flicker; if (!isFinite(gn)) gn = 0.35;   // 2026-12-05: NaN flicker NaNed emissive + glow opacity
      for (var i = 0; i < em.length; i++) em[i].emissive.copy(em[i].userData.emissiveBase).multiplyScalar(gn);
      for (var j = 0; j < gl.length; j++) gl[j].opacity = Math.min(1, gl[j].userData.opacityBase * gn);
    };
    w.update(0, 'idle');
    return w;
  };

  // ── shields: grip at origin, face normal +Y, height +Z (attachWeapon blade frame: +Y forward, +Z up) ──
  var SHIELD_KINDS = { buckler: 'Buckler', tower: 'Tower Shield', aegis: 'Aegis Barrier' };
  window.SHIELD_KINDS = Object.keys(SHIELD_KINDS);
  window.buildShield = function (opts) {
    var THREE = opts.THREE, kind = String(opts.kind || 'buckler').toLowerCase();
    if (!own(SHIELD_KINDS, kind)) throw new Error('buildShield: unknown kind ' + opts.kind);
    var P = opts.palette || { glow: 0x27e0ff, glow2: 0xffd24a, steel: 0xaab6c2, dark: 0x1a2430, wrap: 0x2b2e33 };
    var K = kit(THREE, P), T = THREE;
    var group = new THREE.Group(); group.name = 'shield_' + kind;
    var grip = new THREE.Object3D(); grip.name = 'grip'; group.add(grip);
    var parts = K.parts();
    var steel = K.std(P.steel, { metal: 0.82, rough: 0.34, flat: true });
    var dark = K.std(P.dark, { metal: 0.3, rough: 0.6, flat: true });
    var gold = K.std(P.glow2, { metal: 0.65, rough: 0.3, emissive: 0x6b5010, ei: 0.7, flat: true });
    var faceGlow = K.std(0xeafcff, { metal: 0.1, rough: 0.25, emissive: P.glow, ei: 1.3, flat: true });
    parts.add(dark, new T.BoxGeometry(0.16, 0.05, 0.035), 0, -0.018, 0, 0, 0, 0, 1, 1, 1, true); // grip bar behind the face; fist origin sits inside it
    parts.add(dark, new T.BoxGeometry(0.035, 0.05, 0.16), 0, -0.018, 0, 0, 0, 0, 1, 1, 1, true);
    if (kind === 'buckler') {
      parts.add(steel, new T.CylinderGeometry(0.21, 0.21, 0.025, 24), 0, 0.01, 0);
      parts.add(gold, new T.TorusGeometry(0.21, 0.012, 8, 28), 0, 0.025, 0, Math.PI / 2, 0, 0);
      parts.add(faceGlow, new T.SphereGeometry(0.055, 12, 8), 0, 0.035, 0);
      parts.add(gold, new T.TorusGeometry(0.11, 0.006, 6, 22), 0, 0.028, 0, Math.PI / 2, 0, 0);
    } else if (kind === 'tower') {
      parts.add(steel, new T.BoxGeometry(0.34, 0.03, 0.62), 0, 0.01, 0);
      parts.add(gold, new T.BoxGeometry(0.36, 0.012, 0.04), 0, 0.03, 0.29);
      parts.add(gold, new T.BoxGeometry(0.36, 0.012, 0.04), 0, 0.03, -0.29);
      parts.add(faceGlow, new T.BoxGeometry(0.05, 0.012, 0.44), 0, 0.032, 0);
      parts.add(faceGlow, new T.BoxGeometry(0.2, 0.012, 0.05), 0, 0.032, 0);
    } else {
      parts.add(faceGlow, new T.CylinderGeometry(0.27, 0.27, 0.012, 28), 0, 0.01, 0);
      parts.add(gold, new T.TorusGeometry(0.27, 0.01, 8, 30), 0, 0.02, 0, Math.PI / 2, 0, 0);
      parts.add(gold, new T.TorusGeometry(0.16, 0.006, 6, 24), 0, 0.022, 0, Math.PI / 2, 0, 0);
      parts.add(faceGlow, new T.SphereGeometry(0.045, 12, 8), 0, 0.03, 0);
    }
    // detail pass: wrapped grip, forearm strap, rivets and kind-specific face structure
    [-0.055, 0, 0.055].forEach(function (gx) { parts.add(gold, new T.TorusGeometry(0.021, 0.0035, 4, 12), gx, -0.018, 0, 0, Math.PI / 2, 0); });
    parts.add(dark, new T.BoxGeometry(0.2, 0.018, 0.035), 0, -0.045, 0);
    parts.add(gold, new T.OctahedronGeometry(0.014, 0), 0, 0.038, 0, 0, 0, Math.PI / 4, 1, 0.45, 1);
    if (kind === 'buckler') {
      for (var bi = 0; bi < 8; bi++) { var ba = bi * Math.PI / 4; parts.add(steel, new T.BoxGeometry(0.014, 0.008, 0.15), Math.cos(ba) * 0.105, 0.028, Math.sin(ba) * 0.105, 0, -ba, 0); parts.add(gold, new T.OctahedronGeometry(0.009, 0), Math.cos(ba) * 0.19, 0.032, Math.sin(ba) * 0.19, 0, 0, 0, 1, 0.45, 1); }
      parts.add(faceGlow, new T.TorusGeometry(0.075, 0.004, 4, 20), 0, 0.032, 0, Math.PI / 2, 0, 0);
    } else if (kind === 'tower') {
      [-0.13, 0, 0.13].forEach(function (rx) { parts.add(dark, new T.BoxGeometry(0.018, 0.01, 0.52), rx, 0.028, 0); });
      [-0.22, -0.08, 0.08, 0.22].forEach(function (rz) { parts.add(gold, new T.OctahedronGeometry(0.01, 0), -0.145, 0.034, rz, 0, 0, 0, 1, 0.45, 1); parts.add(gold, new T.OctahedronGeometry(0.01, 0), 0.145, 0.034, rz, 0, 0, 0, 1, 0.45, 1); });
      parts.add(gold, new T.BoxGeometry(0.05, 0.012, 0.05), 0, 0.036, 0, 0, Math.PI / 4, 0);
    } else {
      for (var ai = 0; ai < 12; ai++) { var aa = ai * Math.PI / 6; parts.add(gold, new T.ConeGeometry(0.009, 0.032, 4, 1), Math.cos(aa) * 0.275, 0.026, Math.sin(aa) * 0.275, 0, -aa, Math.PI / 2); parts.add(faceGlow, new T.BoxGeometry(0.01, 0.006, 0.19), Math.cos(aa) * 0.12, 0.026, Math.sin(aa) * 0.12, 0, -aa, 0); }
      parts.add(faceGlow, new T.TorusGeometry(0.21, 0.004, 4, 26), 0, 0.028, 0, Math.PI / 2, 0, 0);
    }
    parts.build(group);
    var flash = new THREE.Mesh(new THREE.TorusGeometry(kind === 'tower' ? 0.24 : 0.24, 0.012, 8, 28), K.glow(P.glow, 0.0));
    flash.position.set(0, 0.045, 0); flash.rotation.x = Math.PI / 2; flash.visible = false; group.add(flash);
    var sh = { agent: 'shield', shieldKind: kind, group: group, grip: grip, handleBox: parts.handleBox, emissiveMats: K.emissive, glowMats: K.glows, sheathe: { mode: 'hide' }, frame: 'blade', state: 'idle', drawn: true, flash: flash, blockT: 0 };
    detailSpec(sh, 'shield-' + kind, ['wrapped grip rings', 'forearm strap', 'face rivets', 'kind-specific face structure', 'block flash ring']);
    attachCustomizationSeam(sh, 'shield-' + kind);
    sh.update = function (dt, state) {
      dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
      if (!isFinite(sh.blockT) || sh.blockT < 0 || sh.blockT > 0.32) sh.blockT = 0;   // 2026-12-05/06: poisoned blockT reads idle, never a NaN/infinite flash
      if (state === 'block' || state === 'parry') sh.blockT = state === 'parry' ? 0.32 : 0.24;
      else if (sh.blockT > 0) sh.blockT = Math.max(0, sh.blockT - dt);
      sh.state = sh.blockT > 0 ? (state === 'parry' ? 'parry' : 'block') : 'idle';
      var k = sh.blockT > 0 ? sh.blockT / 0.32 : 0;
      flash.visible = k > 0;
      flash.scale.setScalar(1 + (1 - k) * 0.45);
      flash.material.opacity = 0.85 * k;
      group.position.z = k * 0.03;
    };
    sh.update(0, 'idle');
    return sh;
  };
  window.attachShield = function (shield, root, opts) {
    opts = opts || {}; opts.hand = opts.hand || 'left';
    return window.attachWeapon(shield, root, opts);
  };

  var BUILDERS = { zerox: buildZerox, nexus: buildNexus, pikadon: buildPikadon, oracle: buildOracle, turtle: buildTurtle, quill: buildQuill, shaddai: buildShaddai };

  window.WEAPON_AGENTS = AGENTS.slice();
  window.attackProfileFor = function (agent) { return own(ATTACK_PROFILES, String(agent || '').toLowerCase()) || null; };
  // Plaza-agent combat pick (r3): the nearest ENGAGED mob for an agent at pos — alive, within rangeU,
  // and either already hurt (someone is fighting it) or close enough to be a threat (<= closeU).
  // Pure decision over world-mobs targets() rows; the host tick owns facing/cooldown/damage.
  window.agentCombatPick = function (pos, targets, rangeU, closeU) {
    if (!pos || !targets) return null;
    if (!isFinite(rangeU) || !(rangeU > 0)) return null;   // 2026-12-03: a bad range fails closed, never bypasses the gate
    var close = isFinite(closeU) && closeU > 0 ? closeU : 0;
    var best = null, bd = Infinity;
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i]; if (!t || !t.alive) continue;
      var dx = t.x - pos.x, dz = t.z - pos.z, d = Math.sqrt(dx * dx + dz * dz);
      if (!isFinite(d) || d > rangeU) continue;
      if (!(t.hp < t.maxHp || d <= close)) continue;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  };
  window.weaponStateForPhase = function (phase) { return own(PHASE_STATES, phase) || 'idle'; };
  window.buildAgentWeapon = function (opts) {
    var THREE = opts.THREE, agent = String(opts.agent || '').toLowerCase();
    if (!own(BUILDERS, agent)) throw new Error('buildAgentWeapon: unknown agent ' + opts.agent);
    var P = {}, base = PALETTES[agent], k; for (k in base) P[k] = base[k];
    if (opts.palette) for (k in opts.palette) P[k] = opts.palette[k];
    var K = kit(THREE, P);
    var group = new THREE.Group(); group.name = 'weapon_' + agent;
    var grip = new THREE.Object3D(); grip.name = 'grip'; group.add(grip);
    var sh = SHEATHE[agent];
    var w = {
      agent: agent, group: group, grip: grip, sheathe: { mode: sh.mode, pos: sh.pos, dir: sh.dir, face: sh.face },
      emissiveMats: K.emissive, glowMats: K.glows, frame: 'blade',
      state: 'idle', gain: 0.35, time: 0, chargeT: 0, flicker: 1, drawn: true, handleBox: null
    };
    BUILDERS[agent](K, w);
    if (!w.detailSpec) detailSpec(w, agent, DEFAULT_DETAIL_FEATURES[agent] || ['detailed signature weapon'], '2026-12-01');
    attachCustomizationSeam(w, agent);
    var em = K.emissive, gl = K.glows;
    w.hitStop = function (outcome) { w._hitStop = { outcome: outcome || 'hit', t: 0 }; return w._hitStop; };
    w.update = function (dt, state) {
      dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
      dt = hitStopDt(w, dt);
      if (state !== 'drawn' && state !== 'attack' && state !== 'charge') state = 'idle';
      w.state = state; w.time = weaponTime(w.time, dt); w.chargeT = weaponChargeT(w.chargeT, dt, state === 'charge');
      var tgt = state === 'attack' ? 1.7 : state === 'charge' ? 1.1 + Math.min(w.chargeT, 1.5) * 0.8 : state === 'drawn' ? 1 : 0.35;
      if (!isFinite(w.gain) || w.gain < 0 || w.gain > 2) w.gain = 0.35;   // 2026-12-05: poisoned gain NaNed/blow out every emissive forever; organic gain stays in [0.35, 1.7]
      w.gain += (tgt - w.gain) * (1 - Math.exp(-dt * 10));
      if (w._fx) w._fx(dt, state);
      if (!isFinite(w.flicker)) w.flicker = 1; var gn = w.gain * w.flicker; if (!isFinite(gn)) gn = 0.35;   // 2026-12-05: NaN flicker NaNed emissive + glow opacity
      for (var i = 0; i < em.length; i++) em[i].emissive.copy(em[i].userData.emissiveBase).multiplyScalar(gn);
      for (var j = 0; j < gl.length; j++) gl[j].opacity = Math.min(1, gl[j].userData.opacityBase * gn);
    };
    w.update(0, 'idle');
    return w;
  };

  // ── rig attachment ──────────────────────────────────────────────────────────────────────────────
  function norm(n) { return String(n || '').toLowerCase().replace(/^mixamorig\d*[:_]?/, '').replace(/[^a-z0-9]/g, ''); }
  var HAND = {
    right: ['righthand', 'handr', 'rhand', 'handright', 'bip01rhand', 'bipedrhand', 'rwrist', 'wristr'],
    left: ['lefthand', 'handl', 'lhand', 'handleft', 'bip01lhand', 'bipedlhand', 'lwrist', 'wristl']
  };
  var SOCKET = { right: ['sockethandr', 'handrsocket', 'weaponr', 'socketr', 'righthandsocket', 'weaponsocketr', 'handslotr'], left: ['sockethandl', 'handlsocket', 'weaponl', 'socketl', 'lefthandsocket', 'weaponsocketl', 'handslotl'] };
  function allNodes(root) { var a = []; root.traverse(function (o) { a.push(o); }); return a; }
  function findHandBone(root, side, socket) {
    side = side === 'left' ? 'left' : 'right';
    var nodes = allNodes(root), i, nn;
    if (socket) for (i = 0; i < nodes.length; i++) if (nodes[i].name === socket || norm(nodes[i].name) === norm(socket)) return nodes[i];
    var bones = nodes.filter(function (o) { return o.isBone; }), pools = [bones, nodes];
    for (var p = 0; p < 2; p++) for (i = 0; i < pools[p].length; i++) { nn = norm(pools[p][i].name); if (HAND[side].indexOf(nn) >= 0) return pools[p][i]; }
    for (i = 0; i < nodes.length; i++) if (SOCKET[side].indexOf(norm(nodes[i].name)) >= 0) return nodes[i];
    var s1 = side === 'right' ? 'r' : 'l', long = side;
    for (i = 0; i < nodes.length; i++) {   // loose: contains 'hand' + a side marker, no fingers
      nn = norm(nodes[i].name);
      if (nn.indexOf('hand') < 0 || /thumb|index|middle|ring|pinky|finger|end|ik|pole/.test(nn)) continue;
      if (nn.indexOf(long) >= 0 || nn.charAt(nn.length - 1) === s1 || nn.charAt(0) === s1) return nodes[i];
    }
    return null;
  }
  function depth(o) { var d = 0; while (o.parent) { d++; o = o.parent; } return d; }
  function findChest(root) {
    var best = null, bd = -1;
    root.traverse(function (o) { var n = norm(o.name); if (/^(spine\d*|chest|upperchest|spine0\d)$/.test(n)) { var d = depth(o); if (d > bd) { bd = d; best = o; } } });
    return best;
  }
  window.findHandBone = findHandBone;

  // PIKADON double-hammer guard: the shipped PIKADON body carries a BAKED hammer on a
  // LeftHand 'hammer-socket' node. The procedural weapon below is a RightHand hammer, so
  // attaching it to that body would give him two hammers. When the baked socket is present,
  // attachWeapon skips the procedural hammer (returns null, w._skippedBakedHammer = true).
  function hasBakedHammerSocket(root) {
    var found = false;
    root.traverse(function (o) { if (!found && norm(o.name).indexOf('hammersocket') >= 0) found = true; });
    return found;
  }
  window.hasBakedHammerSocket = hasBakedHammerSocket;

  // Baked-hammer grip alignment (2026-11-30, Israel: "Hammer is held off"): the shipped
  // PIKADON hammer is a rigid mesh on the LeftHand socket with its geometry origin at the
  // shaft middle, so the fist sat mid-shaft and ~7 cm off the shaft axis. Correct the
  // presentation seam only: translate the hammer node inside its socket so the grip
  // segment (near the butt, opposite the head) sits at the fist centre. Both nodes are
  // rigid to the LeftHand bone, so the alignment holds in idle/walk/heavy.
  function alignBakedHammer(w, root) {
    var V = w.grip.position.constructor;
    var socket = null, hammer = null;
    root.traverse(function (o) { var n = norm(o.name); if (n.indexOf('hammersocket') >= 0) socket = o; if (n.indexOf('runehammer') >= 0) hammer = o; });
    if (!socket || !hammer || !hammer.geometry || hammer.userData._gripAligned) return false;
    var hand = findHandBone(root, 'left'); if (!hand) return false;
    root.updateMatrixWorld(true);
    var hp = new V().setFromMatrixPosition(hand.matrixWorld);
    var fore = (hand.parent && hand.parent.isBone) ? hand.parent : null;
    var A = fore ? hp.clone().sub(new V().setFromMatrixPosition(fore.matrixWorld)) : new V(1, 0, 0);
    if (A.lengthSq() < 1e-10) A.set(1, 0, 0); A.normalize();
    var s = root.getWorldScale(new V()).x;
    var fistW = hp.clone().addScaledVector(A, 0.085 * s);
    var geo = hammer.geometry; if (!geo.boundingBox) geo.computeBoundingBox();
    var bb = geo.boundingBox;
    var gripLocal = new V(bb.min.x + (bb.max.x - bb.min.x) * 0.21, 0, 0);   // grip segment near the butt; head is the +X end
    var socketLocalFist = socket.worldToLocal(fistW.clone());
    var gripInSocket = gripLocal.clone().multiply(hammer.scale).applyQuaternion(hammer.quaternion);
    hammer.position.copy(socketLocalFist).sub(gripInSocket);
    hammer.userData._gripAligned = true;
    hammer.updateMatrixWorld(true);
    w._bakedHammerAligned = true;
    return true;
  }
  window.alignBakedHammer = alignBakedHammer;

  window.attachWeapon = function (w, root, opts) {
    opts = opts || {};
    if (w.agent === 'pikadon' && hasBakedHammerSocket(root)) { alignBakedHammer(w, root); w._skippedBakedHammer = true; return null; }
    var V = w.grip.position.constructor,  // THREE classes reached through the weapon's own objects
      Q = w.group.quaternion.constructor, M4 = w.group.matrix.constructor, O3 = w.grip.constructor;
    var side = opts.hand === 'left' ? 'left' : 'right';
    var hand = findHandBone(root, side, opts.socket); if (!hand) return null;
    root.updateMatrixWorld(true);
    var all = allNodes(root), byName = function (list) { for (var i = 0; i < all.length; i++) if (list.indexOf(norm(all[i].name)) >= 0) return all[i]; return null; };
    var p = function (o) { return new V().setFromMatrixPosition(o.matrixWorld); };
    var fore = (hand.parent && hand.parent.isBone) ? hand.parent : byName(side === 'right' ? ['rightforearm', 'lowerarmr', 'forearmr'] : ['leftforearm', 'lowerarml', 'forearml']);
    var hp = p(hand), A = fore ? hp.clone().sub(p(fore)) : new V(side === 'right' ? -1 : 1, 0, 0);
    // 2026-12-03 finite guards: NaN lengthSq comparisons are false, so every
    // degenerate check uses !(x >= eps) to catch NaN alongside zero.
    if (!(A.lengthSq() >= 1e-10)) A.set(side === 'right' ? -1 : 1, 0, 0); A.normalize();
    var U = new V(0, 1, 0), F = opts.forward ? opts.forward.clone() : null;
    if (F && !(isFinite(F.x) && isFinite(F.y) && isFinite(F.z))) F = null;   // bad forward = derive it
    if (!F) {
      var lf = byName(['leftfoot', 'footl']), lt = byName(['lefttoebase', 'balll', 'toel', 'lefttoe']), rf = byName(['rightfoot', 'footr']), rt = byName(['righttoebase', 'ballr', 'toer', 'righttoe']);
      F = new V(); if (lf && lt) F.add(p(lt).sub(p(lf))); if (rf && rt) F.add(p(rt).sub(p(rf)));
      if (!(F.lengthSq() >= 1e-10)) F.set(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new Q()));
    }
    F.y = 0; if (!(F.lengthSq() >= 1e-10)) F.set(0, 0, 1); F.normalize();
    var R = new V().crossVectors(F, U).normalize();                       // character's right
    var rootS = root.getWorldScale(new V()).x;
    var s = opts.unitsPerMetre != null && isFinite(opts.unitsPerMetre) && opts.unitsPerMetre > 0 ? opts.unitsPerMetre : rootS;
    // A zero/NaN-scale skeleton has a singular hand matrix: no mount can seat
    // on it, so fail closed (hosts already treat null as "no weapon").
    if (!isFinite(s) || !(s > 0) || !(isFinite(hp.x) && isFinite(hp.y) && isFinite(hp.z))) return null;
    if (!(Math.abs(new M4().copy(hand.matrixWorld).determinant()) > 1e-12)) return null;
    function basis(Y, Zhint) {
      Y = Y.clone().normalize(); var Z = Zhint.clone().addScaledVector(Y, -Zhint.dot(Y));
      if (Z.lengthSq() < 1e-8) Z = new V().crossVectors(Y, R); Z.normalize();
      var X = new V().crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y).normalize();
      return new Q().setFromRotationMatrix(new M4().makeBasis(X, Y, Z));
    }
    function mountOn(parent, posW, quatW) {
      var m = new O3(); m.name = 'weaponMount_' + w.agent;
      var wm = new M4().compose(posW, quatW, new V(s, s, s)), lm = new M4().copy(parent.matrixWorld).invert().multiply(wm);
      lm.decompose(m.position, m.quaternion, m.scale); parent.add(m); m.updateMatrixWorld(true); return m;
    }
    // hand mount: fist centre ≈ 8.5 cm past the wrist, 2 cm under the back of the hand
    var Yh = w.frame === 'arm' ? A : F.clone().addScaledVector(A, -F.dot(A));
    if (Yh.lengthSq() < 1e-8) Yh = F.clone();
    var qh = basis(Yh, U), zAx = new V(0, 0, 1).applyQuaternion(qh);
    var gripW = hp.clone().addScaledVector(A, 0.085 * s).addScaledVector(zAx, -0.02 * s);
    var handMount = mountOn(hand, gripW, qh);
    var backMount = null, chest = null;
    if (w.sheathe.mode === 'back') {
      chest = findChest(root) || root;
      var toW = function (a) { return new V().addScaledVector(R, a[0]).addScaledVector(U, a[1]).addScaledVector(F, a[2]); };
      backMount = mountOn(chest, p(chest).add(toW(w.sheathe.pos).multiplyScalar(s)), basis(toW(w.sheathe.dir), toW(w.sheathe.face)));
    }
    w.group.position.copy(w.grip.position).negate(); w.group.quaternion.identity();
    if (w.gripRot) w.group.rotation.set(w.gripRot[0], w.gripRot[1], w.gripRot[2]);   // per-weapon carry pitch (scythe blade rides up through the swing)
    w.group.scale.set(1, 1, 1);
    w._att = { hand: hand, forearm: fore, arm: (fore && fore.parent && fore.parent.isBone) ? fore.parent : null, chest: chest, handMount: handMount, backMount: backMount, forward: F, unitsPerMetre: s, root: root, side: side };
    wrapMountTransition(w);
    placeWeapon(w, !opts.sheathed);   // initial placement is instant; draw/sheathe after attach travel (below)
    return w._att;
  };
  // ── draw/sheathe mount transitions (2026-12-01 refill-11) ─────────────────────────────
  // drawWeapon/sheatheWeapon used to reparent instantly (a teleport between the back
  // socket and the fist). They now travel: the grip point follows an eased arc around
  // the torso from the current mount to the target mount over MOUNT_TRANSITION_DUR,
  // stepped from the weapon's own update() so every host path (player, NPC, loadout
  // facade) animates without host changes. The carry pitch (gripRot) interpolates with
  // the travel — restored progressively on draw, released progressively on sheathe —
  // and lands exact at completion. 0.24 s completes well before the earliest strike
  // onset (0.507 s), so no hit timing, damage, or phase number moves. 'hide' weapons
  // (SHADDAI energy) scale in/out of the palm instead of popping. Initial placement
  // at attach stays instant (placeWeapon).
  // Hand reach (2026-12-01 refill-12): the travel alone read as the weapon flying to
  // a resting hand. A procedural two-bone IK layered on the clip pose now reaches
  // the weapon hand toward the travelling grip — out to meet it on draw, carrying
  // it toward the back then releasing on sheathe — and returns the hand to the
  // authored clip pose by landing, so strike poses and hit timing are untouched.
  // The IK runs inside the weapon's update(), which every host calls after its
  // mixer/animator update, so the clip pose is re-authored each frame and the
  // reach never accumulates. 'hide' weapons keep their palm scale behaviour.
  var MOUNT_TRANSITION_DUR = 0.24;
  function reachSmooth(x) { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }
  function reachProfile(u, drawn) {
    // draw: reach out over the first 65% of the travel, meet the grip, carry it in
    // (at u=1 the grip is the clip fist itself, so the hand ends on the clip pose).
    // sheathe: hold the grip while it travels toward the back and release late;
    // the profile still holds ~0.48 at landing, and a short hand-return tail
    // (REACH_RETURN_DUR, stepped after the weapon seats) brings the hand back to
    // the clip pose without a snap. The weapon itself seats at 0.24 s as before.
    // Ramp widths keep peak hand steps bounded (node reach test: < 0.12 m/frame).
    if (drawn) return reachSmooth(u / 0.65);
    return reachSmooth(u / 0.2) * (1 - reachSmooth((u - 0.6) / 0.9));
  }
  function alignBoneWorld(bone, fromDir, toDir, V, Q) {
    var from = fromDir.clone(), to = toDir.clone();
    if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return false;
    from.normalize(); to.normalize();
    var qAlign = new Q().setFromUnitVectors(from, to);
    var qWorld = bone.getWorldQuaternion(new Q()); qWorld.premultiply(qAlign);
    if (bone.parent) { var qP = bone.parent.getWorldQuaternion(new Q()); qP.invert(); bone.quaternion.copy(qP).multiply(qWorld); }
    else bone.quaternion.copy(qWorld);
    bone.updateWorldMatrix(true, false);
    return true;
  }
  // Two-bone arm IK in world space: preserves segment lengths and the hand's
  // authored LOCAL rotation (the clip's hand-to-forearm relation), elbow pole
  // from the clip pose's own elbow so the bend stays on the authored side.
  // Local preservation matters: clips without a hand track leave the hand
  // riding the forearm, and a world-orientation preserve would freeze the
  // fist frame against the strike pose (measured 0.029 m fist offset at
  // strike onset, refill-12 harness). Callers iterate the fist-offset
  // correction so the fist still meets the grip. Self-contained (THREE
  // classes reached through the weapon's objects) so node tests exercise
  // the same code path as the realm.
  function solveArmIK(arm, fore, hand, target, V, Q) {
    arm.updateWorldMatrix(true, false); fore.updateWorldMatrix(true, false); hand.updateWorldMatrix(true, false);
    var R = new V().setFromMatrixPosition(arm.matrixWorld), M = new V().setFromMatrixPosition(fore.matrixWorld), E = new V().setFromMatrixPosition(hand.matrixWorld);
    var a = R.distanceTo(M), b = M.distanceTo(E);
    if (!(a > 1e-6) || !(b > 1e-6)) return false;
    var T = target.clone(), axis = T.clone().sub(R), d = axis.length();
    if (!(d > 1e-6)) return false;
    var maxD = a + b - 1e-4, minD = Math.abs(a - b) + 1e-4;
    if (d > maxD) { axis.multiplyScalar(maxD / d); T.copy(R).add(axis); d = maxD; }
    else if (d < minD) { axis.multiplyScalar(minD / d); T.copy(R).add(axis); d = minD; }
    axis.normalize();
    var poleDir = M.clone().sub(R); poleDir.addScaledVector(axis, -poleDir.dot(axis));
    if (poleDir.lengthSq() < 1e-10) { poleDir.set(0, -1, 0); poleDir.addScaledVector(axis, -poleDir.dot(axis)); }
    if (poleDir.lengthSq() < 1e-10) { poleDir.set(0, 0, 1); poleDir.addScaledVector(axis, -poleDir.dot(axis)); if (poleDir.lengthSq() < 1e-10) return false; }
    poleDir.normalize();
    var x = (a * a - b * b + d * d) / (2 * d), h2 = a * a - x * x, h = h2 > 0 ? Math.sqrt(h2) : 0;
    var midNew = R.clone().addScaledVector(axis, x).addScaledVector(poleDir, h);
    var handLocalQ = hand.quaternion.clone();   // authored hand-to-forearm rotation; restored after the solve
    if (!alignBoneWorld(arm, M.clone().sub(R), midNew.clone().sub(R), V, Q)) return false;
    arm.updateWorldMatrix(true, true);
    M.setFromMatrixPosition(fore.matrixWorld); E.setFromMatrixPosition(hand.matrixWorld);
    if (!alignBoneWorld(fore, E.clone().sub(M), T.clone().sub(M), V, Q)) return false;
    fore.updateWorldMatrix(true, true);
    hand.quaternion.copy(handLocalQ);
    hand.updateWorldMatrix(true, false);
    return true;
  }
  var REACH_RETURN_DUR = 0.14;   // sheathe hand-return tail after the weapon seats (0.24 + 0.14 = 0.38 s < 0.507 s strike onset)
  function applyHandReach(w, tr, u, pos, fromPos, toPos, dt) {
    var att = w._att; tr.reachW = 0; tr.handToGrip = null;
    if (w.sheathe.mode === 'hide' || !att.arm || !att.forearm || !att.hand || !att.handMount) return false;
    var s = att.unitsPerMetre || 1;
    if (fromPos.distanceTo(toPos) < 0.05 * s) return false;   // same-mount travel: nothing to reach for
    // Reversal continuity: morph from the reach weight captured at travel start
    // into this direction's profile, so a mid-travel reversal never snaps the hand.
    var morph = reachSmooth(u / (tr.drawn ? 0.6 : 0.35));
    var wgt = (tr.fromReachW || 0) * (1 - morph) + reachProfile(u, tr.drawn) * morph;
    tr.reachW = wgt;
    if (wgt < 0.001) return false;
    var V = w.group.position.constructor, Q = w.group.quaternion.constructor;
    att.handMount.updateWorldMatrix(true, false); att.hand.updateWorldMatrix(true, false);
    var clipFist = new V().setFromMatrixPosition(att.handMount.matrixWorld);   // authored clip fist (hosts update the mixer before the weapon)
    if (!(dt > 0)) {
      // Travel-start step (dt=0): no time has elapsed, so the hand must not
      // move. The fist read here still carries the previous frame's IK (the
      // sheathe return tail or a prior travel); lerping it toward the grip
      // would double-count the morph and jump the hand (refill-13: 0.17 m).
      // Seed the rate limiter with the current fist instead, so the first
      // stepped frame moves the target at bounded speed.
      var chest0 = att.chest || att.root; chest0.updateWorldMatrix(true, false);
      var cp0 = new V().setFromMatrixPosition(chest0.matrixWorld), cq0 = chest0.getWorldQuaternion(new Q());
      tr.prevReachLocal = clipFist.clone().sub(cp0).applyQuaternion(cq0.clone().invert()).divideScalar(s);
      tr.handToGrip = clipFist.distanceTo(pos);
      return false;
    }
    var desiredFist = clipFist.clone().lerp(pos, wgt);
    // Rate-limit the fist target in chest space (5.5 m/s): the longest cross-body
    // reaches (QUILL) otherwise peak above the bounded-step bar; the cap only
    // shaves the peak, the hand still meets the grip and lands exact.
    var chest = att.chest || att.root;
    chest.updateWorldMatrix(true, false);
    var chestPos = new V().setFromMatrixPosition(chest.matrixWorld), chestQ = chest.getWorldQuaternion(new Q());
    var localDesired = desiredFist.clone().sub(chestPos).applyQuaternion(chestQ.clone().invert()).divideScalar(s);
    if (tr.prevReachLocal && dt > 0) {
      var delta = localDesired.clone().sub(tr.prevReachLocal), maxStep = 5.5 * dt;
      if (delta.length() > maxStep) localDesired.copy(tr.prevReachLocal).addScaledVector(delta.normalize(), maxStep);
    }
    tr.prevReachLocal = localDesired;
    desiredFist = localDesired.clone().multiplyScalar(s).applyQuaternion(chestQ).add(chestPos);
    // The IK preserves the hand's local rotation, so the fist offset rotates
    // with the forearm; iterate the offset correction so the fist itself
    // (not just the wrist) meets the desired point.
    for (var it = 0; it < 3; it++) {
      att.handMount.updateWorldMatrix(true, false); att.hand.updateWorldMatrix(true, false);
      var fistNow = new V().setFromMatrixPosition(att.handMount.matrixWorld);
      var handNow = new V().setFromMatrixPosition(att.hand.matrixWorld);
      var target = desiredFist.clone().sub(fistNow.clone().sub(handNow));
      if (!solveArmIK(att.arm, att.forearm, att.hand, target, V, Q)) return false;
    }
    att.handMount.updateWorldMatrix(true, false);
    tr.handToGrip = new V().setFromMatrixPosition(att.handMount.matrixWorld).distanceTo(pos);
    return true;
  }
  function gripQuatOf(w, frac) {
    var Q = w.group.quaternion.constructor, E = w.group.rotation.constructor;
    if (!w.gripRot || !frac) return new Q();
    return new Q().setFromEuler(new E(w.gripRot[0] * frac, w.gripRot[1] * frac, w.gripRot[2] * frac));
  }
  function mountFor(w, drawn) {
    if (drawn) return w._att.handMount;
    return (w.sheathe.mode === 'back' && w._att.backMount) ? w._att.backMount : w._att.handMount;
  }
  function placeWeapon(w, drawn) {
    if (!w._att) return false;
    var m = w.sheathe.mode;
    w.group.userData._mountTransition = null;
    w._reachReturn = null;   // instant placement carries no hand reach (a landing re-arms the return tail below)
    mountFor(w, drawn).add(w.group);
    w.group.position.copy(w.grip.position).negate(); w.group.scale.set(1, 1, 1);
    if (drawn && w.gripRot) w.group.rotation.set(w.gripRot[0], w.gripRot[1], w.gripRot[2]); else w.group.rotation.set(0, 0, 0);   // exact landing orientation: carry pitch in the fist, mount basis on the back
    w.group.visible = drawn || m !== 'hide';
    w.drawn = drawn;
    var bk = w.book || w.group.getObjectByName('quill_book'); if (bk) bk.scale.setScalar(1);
    if (w._drawnChanged) w._drawnChanged(drawn);
    return true;
  }
  function startMountTransition(w, drawn) {
    if (!w._att || !w.group) return false;
    var g = w.group, tr = g.userData._mountTransition;
    if (tr && tr.drawn === drawn) return true;                       // already travelling there — host per-frame calls stay idempotent
    if (!tr && w.drawn === drawn && g.parent === mountFor(w, drawn)) return true;   // already home
    var V = g.position.constructor, Q = g.quaternion.constructor, M4 = g.matrix.constructor;
    var att = w._att, chest = att.chest || att.root;
    chest.updateWorldMatrix(true, false); g.updateWorldMatrix(true, false);
    var chestPos = new V().setFromMatrixPosition(chest.matrixWorld), chestQ = chest.getWorldQuaternion(new Q());
    var gripW = w.grip.getWorldPosition(new V());
    var basisQ = g.getWorldQuaternion(new Q()).multiply(gripQuatOf(w, currentGripFrac(w)).invert());
    var s = att.unitsPerMetre || 1;
    var top = att.root; while (top.parent) top = top.parent;
    var hide = w.sheathe.mode === 'hide';
    g.userData._mountTransition = {
      drawn: drawn, t: 0, dur: MOUNT_TRANSITION_DUR,
      fromLocalPos: gripW.clone().sub(chestPos).applyQuaternion(chestQ.clone().invert()).divideScalar(s),
      fromLocalQ: chestQ.clone().invert().multiply(basisQ),
      fromGripFrac: currentGripFrac(w),
      fromReachW: tr ? (tr.reachW || 0) : (w._reachReturn ? (w._reachReturn.wgt || 0) : 0),
      fromScale: hide ? (drawn ? 0.05 : 1) : 1,
      carrier: top
    };
    w._reachReturn = null;   // the new travel owns the hand from here (its weight was captured above)
    if (hide && drawn) g.visible = true;
    w.drawn = drawn;   // host guards read the target state; the travel itself is presentation-only
    stepMountTransition(w, 0);
    return true;
  }
  function currentGripFrac(w) {
    var tr = w.group && w.group.userData._mountTransition;
    if (tr) return tr.gripFrac != null ? tr.gripFrac : (tr.drawn ? 1 : 0);
    return w.drawn ? 1 : 0;
  }
  function stepMountTransition(w, dt) {
    var g = w.group, tr = g && g.userData._mountTransition;
    if (!tr || !w._att) return false;
    dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
    if (!isFinite(tr.t) || tr.t < 0) tr.t = 0; if (!isFinite(tr.dur) || tr.dur <= 0) { tr.t = 1; tr.dur = 1; }   // 2026-12-05: poisoned transition lands seated instead of NaN-vanishing the weapon
    if (!isFinite(tr.fromGripFrac)) tr.fromGripFrac = tr.drawn ? 0 : 1; if (!isFinite(tr.fromScale) || tr.fromScale <= 0) tr.fromScale = 1;
    tr.t = Math.min(tr.dur, tr.t + dt);
    var u = tr.t / tr.dur, e = u * u * (3 - 2 * u);   // smoothstep
    var V = g.position.constructor, Q = g.quaternion.constructor, M4 = g.matrix.constructor;
    var att = w._att, chest = att.chest || att.root, s = att.unitsPerMetre || 1;
    chest.updateWorldMatrix(true, false);
    var chestPos = new V().setFromMatrixPosition(chest.matrixWorld), chestQ = chest.getWorldQuaternion(new Q());
    var fromPos = tr.fromLocalPos.clone().multiplyScalar(s).applyQuaternion(chestQ).add(chestPos);
    var fromQ = chestQ.clone().multiply(tr.fromLocalQ);
    var target = mountFor(w, tr.drawn); target.updateWorldMatrix(true, false);
    var toPos = new V().setFromMatrixPosition(target.matrixWorld), toQ = target.getWorldQuaternion(new Q());
    // quadratic arc: control point pushed out from the torso axis so the travel
    // rounds the body instead of cutting through it
    var mid = fromPos.clone().add(toPos).multiplyScalar(0.5);
    var out = mid.clone().sub(chestPos); out.y = 0;
    if (out.lengthSq() < 1e-6) { var R = new V().crossVectors(att.forward || new V(0, 0, 1), new V(0, 1, 0)); out.copy(R).multiplyScalar(att.side === 'left' ? -1 : 1); }
    out.normalize();
    var ctrl = mid.clone().addScaledVector(out, 0.16 * s); ctrl.y += 0.04 * s;
    var hOff = ctrl.clone().sub(chestPos); hOff.y = 0;
    if (hOff.length() < 0.34 * s) ctrl.addScaledVector(out, 0.34 * s - hOff.length());
    var hide = w.sheathe.mode === 'hide';   // 2026-12-04: read before choosing the path — var hoisting left it undefined here, so a moving-hand hide travel arced out of the palm
    var pos;
    if (hide || fromPos.distanceTo(toPos) < 1e-4) pos = fromPos.clone().lerp(toPos, e);   // same-mount travels (hide/hand) stay in the palm
    else { var a = fromPos.clone().lerp(ctrl, e), b = ctrl.clone().lerp(toPos, e); pos = a.lerp(b, e); }
    var basisQ = fromQ.clone().slerp(toQ, e);
    applyHandReach(w, tr, u, pos, fromPos, toPos, dt);   // refill-12: hand reaches for the travelling grip (clip pose restored by landing)
    var gripFrac = tr.fromGripFrac + ((tr.drawn ? 1 : 0) - tr.fromGripFrac) * e;
    tr.gripFrac = gripFrac; tr.eased = e;
    var scaleF = hide ? tr.fromScale + ((tr.drawn ? 1 : 0.05) - tr.fromScale) * e : 1;
    var worldM = new M4().compose(pos, basisQ, new V(s * scaleF, s * scaleF, s * scaleF))
      .multiply(new M4().compose(w.grip.position.clone().negate(), gripQuatOf(w, gripFrac), new V(1, 1, 1)));
    var carrier = tr.carrier;
    if (g.parent !== carrier) carrier.add(g);
    carrier.updateWorldMatrix(true, false);
    new M4().copy(carrier.matrixWorld).invert().multiply(worldM).decompose(g.position, g.quaternion, g.scale);
    g.visible = true;
    var book = w.book || g.getObjectByName('quill_book');
    if (book) { var bs = tr.drawn ? e : 1 - e; book.visible = bs > 0.03; book.scale.setScalar(Math.max(bs, 0.001)); }   // QUILL book grows/shrinks with the travel instead of popping
    g.updateWorldMatrix(true, true);
    if (u >= 1) {
      var reachAtLanding = tr.reachW || 0, landedDrawn = tr.drawn;
      placeWeapon(w, landedDrawn);
      // Sheathe: the weapon is seated but the hand is still partway toward the
      // back; arm the return tail so it settles onto the clip pose smoothly.
      if (!landedDrawn && reachAtLanding > 0.02 && w._att.arm && w._att.backMount) w._reachReturn = { t: 0, dur: REACH_RETURN_DUR, fromW: reachAtLanding, wgt: reachAtLanding, fresh: true };
    }
    return true;
  }
  function stepHandReturn(w, dt) {
    var rr = w._reachReturn, att = w._att;
    if (!rr || !att || !att.arm || !att.forearm || !att.hand || !att.handMount || !att.backMount) { if (rr) w._reachReturn = null; return false; }
    if (rr.fresh) { rr.fresh = false; return false; }   // landing frame: handMount still carries the travel IK pose, not the clip fist — start next frame on the mixer's fresh pose
    dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-05: strict numeric dt — a string dt concatenated into the clock instead of advancing it
    if (!isFinite(rr.t) || rr.t < 0) rr.t = 0; if (!isFinite(rr.dur) || rr.dur <= 0 || !isFinite(rr.fromW)) { w._reachReturn = null; return false; }   // 2026-12-05: poisoned return tail cancels instead of IK-ing toward NaN
    rr.t = Math.min(rr.dur, rr.t + dt);
    var wgt = rr.fromW * (1 - reachSmooth(rr.t / rr.dur)); rr.wgt = wgt;
    if (wgt < 0.001) { w._reachReturn = null; return false; }
    var V = w.group.position.constructor, Q = w.group.quaternion.constructor;
    att.handMount.updateWorldMatrix(true, false); att.hand.updateWorldMatrix(true, false); att.backMount.updateWorldMatrix(true, false);
    var clipFist = new V().setFromMatrixPosition(att.handMount.matrixWorld);
    var backPos = new V().setFromMatrixPosition(att.backMount.matrixWorld);
    var desiredFist = clipFist.clone().lerp(backPos, wgt);
    for (var it = 0; it < 3; it++) {
      att.handMount.updateWorldMatrix(true, false); att.hand.updateWorldMatrix(true, false);
      var fistNow = new V().setFromMatrixPosition(att.handMount.matrixWorld);
      var handNow = new V().setFromMatrixPosition(att.hand.matrixWorld);
      if (!solveArmIK(att.arm, att.forearm, att.hand, desiredFist.clone().sub(fistNow.clone().sub(handNow)), V, Q)) return false;
    }
    return true;
  }
  // hit-stop presentation wiring (2026-12-06 weapons polish): the attack-fx envelope existed
  // with no weapon-side consumer. w.hitStop(outcome) arms it; the wrapped update scales only
  // the weapon's visual fx dt (trail/arcs/glow) while mount travel and hand-return IK keep
  // real dt, so rigging timing is untouched. Fails open to scale 1 without WorldAttackFx.
  function hitStopDt(w, dt) {
    var hs = w && w._hitStop;
    dt = +dt; if (!(dt > 0)) return 0;
    if (!hs) return dt;
    var fx = (typeof window !== 'undefined' && window.WorldAttackFx) || null;
    var scale = fx && fx.hitStopScaleAt ? fx.hitStopScaleAt(hs.outcome, hs.t) : 1;
    if (!isFinite(scale) || scale < 0 || scale > 1) scale = 1;
    hs.t += dt;
    var dur = fx && fx.hitStopFor ? fx.hitStopFor(hs.outcome).seconds : 0;
    if (!(dur > 0) || hs.t >= dur) w._hitStop = null;
    return dt * scale;
  }
  function wrapMountTransition(w) {
    if (w._mountWrapped || typeof w.update !== 'function') return;
    var orig = w.update;
    w.update = function (dt, state) { stepMountTransition(w, dt); stepHandReturn(w, dt); return orig(dt, state); };
    w._mountWrapped = true;
  }
  window.weaponHitStopState = function (w) {
    var hs = w && w._hitStop;
    return hs ? { outcome: hs.outcome, t: hs.t } : null;
  };
  window.stepWeaponMountTransition = function (w, dt) { return stepMountTransition(w, dt); };
  window.handReachState = function (w) {
    var tr = w && w.group && w.group.userData._mountTransition;
    if (tr) return { phase: 'travel', reachW: tr.reachW || 0, handToGrip: tr.handToGrip != null ? tr.handToGrip : null };
    if (w && w._reachReturn) return { phase: 'return', reachW: w._reachReturn.wgt || 0, handToGrip: null };
    return null;
  };
  window.mountTransitionState = function (w) {
    var tr = w && w.group && w.group.userData._mountTransition;
    if (!tr) return null;
    return { drawn: tr.drawn, t: tr.t, dur: tr.dur, eased: tr.eased || 0, gripFrac: tr.gripFrac != null ? tr.gripFrac : (tr.drawn ? 1 : 0), reachW: tr.reachW || 0, handToGrip: tr.handToGrip != null ? tr.handToGrip : null };
  };
  window.placeWeapon = function (w, drawn) { return placeWeapon(w, !!drawn); };   // instant placement for equip/spawn seams; in-play draw/sheathe travel
  window.drawWeapon = function (w) { return startMountTransition(w, true); };
  window.sheatheWeapon = function (w) { return startMountTransition(w, false); };
})();
