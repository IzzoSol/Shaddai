/* world-castle-deep.js — CASTLE DEEP WATER + SERPENT BOSS (Israel 2026-11-30:
 * "We need under the castle to be water when you go deep enough and this is
 * something you have to fight" + "Castle is huge let's make it bigger" +
 * "And more dangerous" + "With like 5 people you can defeat the castle if you
 * have all the keys but without them it's extremely difficult").
 *
 * The flooded deep geometry, stairs and the five new key doors live in
 * world-interiors.js (castleKeep) so the room owns its floors. This module owns:
 *   - the shared layout/door/route tables (single source for tests + host),
 *   - the serpent boss core (fightable; built on the dragonfish tune),
 *   - the serpent visuals (one continuous tapered tube body with a dorsal
 *     fin membrane, side fins, antlered head with a working jaw),
 *   - the castle guard camp definitions (existing mob types/stats only).
 *
 * Difficulty law (Israel): a ~5-player party holding ALL 9 realm keys is the
 * intended clear path — keys open the secret doors/shortcuts and the deep
 * route. Without the keys the castle stays extremely difficult: locked
 * routes, full guard presence, the long flooded maintenance route, no
 * shortcuts. No new damage numbers: guards use world-mobs TYPES stats, the
 * serpent uses the dragonfish tune (dmg 12 / kb 6, inside the mob range).
 * Boss HP 600 borrows the realm-dragon tune (world-dragons TUNE.hp) and is
 * PROPOSAL until Israel rules on boss tuning.
 *
 *   var cd = window.buildWorldCastleDeep({ THREE, getPlayer, isCastleInside,
 *     onHitPlayer, isDefeated, setDefeated, onDefeat, onEvent })
 *   cd.update(dt) · cd.targets() · cd.meleeHit/boltHit/beamHit · cd.state()
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;

  /* ── layout (castle-interior local units; origin = castle room origin) ── */
  var LAYOUT = {
    cryptY: -16, deepLandingY: -32, deepFloorY: -44, waterY: -34,
    arena: { x0: -70, x1: 70, z0: -120, z1: -56 },
    shore: { x0: -70, x1: 70, z0: -56, z1: -50 },
    channel: { x0: -24, x1: -18, z0: -50, z1: -30 },
    breach: { x0: -40, x1: -34, z0: -56, z1: -50 },
    serpentHome: { x: 0, z: -88 }
  };

  var KEY_NAMES = { 'key-void': 'Deep Void Key', 'key-desert': 'Sand Sea Key', 'key-volcano': 'Emberfall Key', 'key-forest': 'Quill Forest Key', 'key-suburb': 'Suburbs Key', 'key-meadow': 'Meadowfields Key', 'key-ocean': 'Crystal Sea Key', 'key-darkforest': 'Darkforest Key', 'key-arctic': 'Arctic Vault Key' };

  /* Every realm key gates something in the bigger castle. The first two doors
   * predate this lane (2026-11-28 secret-doors lane); the other five give the
   * five previously-ungated keys their doors. */
  var DOORS = [
    { id: 'boss-vault', keys: ['key-darkforest', 'key-void', 'key-volcano'], gates: 'boss-vault annex + deep stair to the flooded deep (short deep route)' },
    { id: 'tunnel-shortcut', keys: ['key-forest'], gates: 'hall <-> under-hall tunnel shortcut stair' },
    { id: 'sand-sluice', keys: ['key-desert'], gates: 'west hall corridor stair straight down to the west ossuary (bypasses the hall guard posts)' },
    { id: 'service-corridor', keys: ['key-suburb'], gates: 'east hall corridor stair straight down to the east crypt (bypasses the crypt stairs)' },
    { id: 'meadow-drain', keys: ['key-meadow'], gates: 'west ossuary drain stair to the deep landing (bypasses the tunnel guards)' },
    { id: 'arctic-sluice', keys: ['key-arctic'], gates: 'east crypt sluice stair to the deep landing (bypasses the flooded maintenance channel)' },
    { id: 'ocean-portcullis', keys: ['key-ocean'], gates: 'flooded channel portcullis straight into the serpent arena (bypasses the west breach swim)' }
  ];

  /* Guard presence (existing world-mobs TYPES only — stats stay in world-mobs).
   * Interior camps sit on flat floors (y = floor height); the host adds them
   * through mobs.addExtraCamp once the castle room origin exists. */
  var INTERIOR_CAMPS = [
    { id: 'castle-hall-guard', kind: 'skeleton', lx: 0, lz: 16, y: 0, n: 4, spread_m: 6 },
    { id: 'castle-throne-guard', kind: 'gate_guardian', lx: 0, lz: -22, y: 0, n: 1, spread_m: 9 },
    { id: 'castle-east-crypt', kind: 'skeleton', lx: 28, lz: -20, y: -16, n: 3, spread_m: 7 },
    { id: 'castle-west-ossuary', kind: 'skeleton', lx: -28, lz: -20, y: -16, n: 3, spread_m: 7 },
    { id: 'castle-tunnel', kind: 'cultist', lx: 0, lz: -12, y: -16, n: 2, spread_m: 10 },
    { id: 'castle-deep-landing', kind: 'shadow_wraith', lx: 6, lz: -52, y: -32, n: 1, spread_m: 9 },
    { id: 'castle-breach', kind: 'stalker', lx: -30, lz: -52, y: -32, n: 2, spread_m: 8 }
  ];

  /* Route difficulty model: difficulty comes from access, guard counts and
   * route length — never from invented stats. Guard counts below are the
   * INTERIOR_CAMPS + host bailey camps a route must pass. */
  var ROUTES = {
    keyed: { name: 'All-keys clear path (~5 players)', doors: ['sand-sluice', 'service-corridor', 'tunnel-shortcut', 'boss-vault', 'arctic-sluice', 'meadow-drain', 'ocean-portcullis'], guardCampsPassed: ['castle-deep-landing'], note: 'keys open every shortcut; the party drops straight to the deep landing and the arena gate' },
    unkeyed: { name: 'No-keys assault (extremely difficult)', doors: [], guardCampsPassed: ['castle-hall-guard', 'castle-throne-guard', 'castle-east-crypt', 'castle-west-ossuary', 'castle-tunnel', 'castle-deep-landing', 'castle-breach'], note: 'locked routes, full guard presence, long flooded maintenance channel and the west breach swim — no shortcuts' }
  };
  function routeGuardCount(route, camps) {
    camps = camps || INTERIOR_CAMPS;
    var byId = {}; camps.forEach(function (c) { byId[c.id] = c; });
    return route.guardCampsPassed.reduce(function (n, id) { return n + ((byId[id] && byId[id].n) || 0); }, 0);
  }

  /* ── serpent boss core ──
   * Built on the dragonfish tune (world-dragonfish.js): telegraph 2.8 s,
   * circle 3.6 s, lunge 0.55 s, bite radius 2.6 m, dmg 12, knockback 6.
   * Unlike the ocean hazard this one is FIGHTABLE: it takes damage, carries a
   * health plate, is lock-on targetable, and defeat is defeat-once (dragon
   * doctrine: once defeated it never attacks that player again).
   * HP 600 = world-dragons TUNE.hp (realm-dragon scale) — PROPOSAL. */
  var SERPENT_TUNE = {
    hp: 600,               // PROPOSAL: realm-dragon tune value, Israel to rule
    dmg: 12, knockback: 6, // dragonfish tune (inside world-mobs range 4..16)
    telegraphS: 2.8, circleS: 3.6, lungeS: 0.55, retreatS: 2.5, coilS: 3.2,
    orbitRM: 11, circleRM: 8.5, biteRM: 2.6, lungeMps: 16, engageDelayS: 1.0,
    dropKind: 'gate_guardian'   // drops read the existing mob table row (holowall + Sparks loot range)
  };

  /* Presentation-only surfacing (visual pass 2026-11-30): the core swims below
   * the waterline, so the builder adds this lift so the head and coil arches
   * break the surface during the fight. No tune/mechanics change: lift is
   * render-only and never feeds damage, hit tests, or timing.
   * segIndex -1 = head; 0..25 = body segments head→tail. */
  function surfaceLift(mode, t, segIndex) {
    var headLift = mode === 'lunge' ? 6.5 : mode === 'circle' ? 5.5 : mode === 'telegraph' ? 4.5 : mode === 'retreat' ? Math.max(0, 4.5 - t * 2.2) : 2.2;
    if (segIndex < 0) return headLift;
    var falloff = Math.max(0.25, 1 - segIndex * 0.045);
    var arch = Math.max(0, Math.sin(segIndex * 0.55 + t * 2)) * 1.8;
    return headLift * falloff + arch;
  }
  /* Telegraph read at the surface: 0→1 across telegraph+circle so the builder
   * can converge an inner warning ring as the lunge approaches. */
  function telegraphProgress(mode, t) {
    if (mode === 'telegraph') return Math.min(0.5, t / SERPENT_TUNE.telegraphS * 0.5);
    if (mode === 'circle') return 0.5 + Math.min(0.5, t / SERPENT_TUNE.circleS * 0.5);
    if (mode === 'lunge') return 1;
    return 0;
  }

  function createSerpentCore(o) {
    o = o || {};
    var T = {}; for (var k in SERPENT_TUNE) T[k] = SERPENT_TUNE[k]; if (o.tune) for (var k2 in o.tune) T[k2] = o.tune[k2];
    var onHit = o.onHitPlayer || function () {};
    var onEvent = o.onEvent || function () {};
    var listeners = {};
    function emit(e, a) { (listeners[e] || []).forEach(function (f) { try { f(a); } catch (x) { } }); try { onEvent(e, a); } catch (x) { } }
    var st = {
      mode: 'coil', t: 0, engageT: 0, orbit: 0,
      x: LAYOUT.serpentHome.x, y: LAYOUT.waterY - 4, z: LAYOUT.serpentHome.z, heading: 0,
      hp: T.hp, hpMax: T.hp, defeated: !!(o.isDefeated && o.isDefeated()), struck: false,
      tx: 0, tz: 0, telegraphAt: null, flash: 0, engaged: false
    };
    if (st.defeated) st.hp = 0;
    function inArena(p) {
      if (!p || !p.pos || p.alive === false) return false;
      var A = LAYOUT.arena, S = LAYOUT.shore;
      var inA = p.pos.x >= A.x0 && p.pos.x <= A.x1 && p.pos.z >= A.z0 && p.pos.z <= A.z1;
      var inS = p.pos.x >= S.x0 && p.pos.x <= S.x1 && p.pos.z >= S.z0 && p.pos.z <= S.z1;
      return inA || inS;
    }
    function setMode(m, p) {
      st.mode = m; st.t = 0;
      if (m === 'telegraph') { st.telegraphAt = st.now || 0; emit('telegraph', { x: st.x, z: st.z }); }
      if (m === 'lunge' && p) { st.tx = p.pos.x; st.tz = p.pos.z; st.struck = false; emit('lunge', { x: st.tx, z: st.tz }); }
      if (m === 'retreat') emit('retreat', {});
    }
    function step(dt, p, now) {
      dt = Math.min(0.1, Math.max(0, dt || 0));
      st.now = now != null ? now : (st.now || 0) + dt;
      st.flash = Math.max(0, st.flash - dt);
      if (st.defeated) { st.mode = 'defeated'; return st; }
      st.t += dt;
      var here = inArena(p);
      st.engaged = here;
      if (!here) { if (st.mode !== 'coil') setMode('coil', p); st.engageT = 0; }
      if (st.mode === 'coil') {
        st.orbit += 0.35 * dt;
        var cx = LAYOUT.serpentHome.x + Math.cos(st.orbit) * 16, cz = LAYOUT.serpentHome.z + Math.sin(st.orbit) * 16;
        st.heading = Math.atan2(cx - st.x, cz - st.z);
        st.x += (cx - st.x) * Math.min(1, dt * 1.6); st.z += (cz - st.z) * Math.min(1, dt * 1.6);
        st.y = LAYOUT.waterY - 4;
        if (here) { st.engageT += dt; if (st.engageT >= T.engageDelayS) setMode('telegraph', p); }
        return st;
      }
      if (st.mode === 'telegraph' || st.mode === 'circle') {
        var R = (st.mode === 'telegraph' ? T.orbitRM : T.circleRM) * U;
        st.orbit += (st.mode === 'telegraph' ? 0.55 : 0.85) * dt;
        var gx = p.pos.x + Math.cos(st.orbit) * R, gz = p.pos.z + Math.sin(st.orbit) * R;
        gx = Math.max(LAYOUT.arena.x0 + 4, Math.min(LAYOUT.arena.x1 - 4, gx));
        gz = Math.max(LAYOUT.arena.z0 + 4, Math.min(LAYOUT.arena.z1 - 2, gz));
        st.heading = Math.atan2(gx - st.x, gz - st.z);
        st.x += (gx - st.x) * Math.min(1, dt * 3); st.z += (gz - st.z) * Math.min(1, dt * 3);
        st.y = LAYOUT.waterY - 0.9 * U;
        if (st.mode === 'telegraph' && st.t >= T.telegraphS) setMode('circle', p);
        else if (st.mode === 'circle' && st.t >= T.circleS) setMode('lunge', p);
      } else if (st.mode === 'lunge') {
        var dx = st.tx - st.x, dz = st.tz - st.z, d = Math.hypot(dx, dz) || 1;
        st.heading = Math.atan2(dx, dz);
        var stepLen = Math.min(d, T.lungeMps * U * dt);
        st.x += dx / d * stepLen; st.z += dz / d * stepLen;
        st.y = LAYOUT.waterY - 0.35 * U;
        var pd = Math.hypot(p.pos.x - st.x, p.pos.z - st.z) / U;
        var fair = st.telegraphAt != null && (st.now - st.telegraphAt) >= T.telegraphS + T.circleS - 1e-9;
        if (!st.struck && here && fair && pd <= T.biteRM) {
          st.struck = true;
          var kx = p.pos.x - st.x, kz = p.pos.z - st.z, kd = Math.hypot(kx, kz) || 1;
          onHit(T.dmg, 'castle-serpent', { knockback: { x: kx / kd * T.knockback, z: kz / kd * T.knockback }, from: { x: st.x, y: st.y, z: st.z } });
          emit('hit', { dmg: T.dmg });
        }
        if (st.t >= T.lungeS || d <= stepLen + 0.01) setMode('retreat', p);
      } else if (st.mode === 'retreat') {
        st.y -= dt * 3 * U;
        st.x += Math.sin(st.heading) * 6 * U * dt; st.z += Math.cos(st.heading) * 6 * U * dt;
        if (st.t >= T.retreatS) { st.engageT = 0; setMode('coil', p); }
      }
      return st;
    }
    function damage(amount) {
      if (st.defeated || !isFinite(amount) || !(amount > 0)) return false;   // attacks/movesets 2026-12-03: Infinity damage fails closed
      st.hp = Math.max(0, st.hp - amount); st.flash = 0.12;
      emit('hurt', { dmg: amount, hp: st.hp, hpMax: st.hpMax });
      if (st.hp <= 0) {
        st.defeated = true; st.mode = 'defeated';
        if (o.setDefeated) { try { o.setDefeated(); } catch (e) { } }
        emit('defeated', { id: 'castle-serpent', name: 'Castle Serpent', dropKind: T.dropKind, x: st.x, z: st.z });
      } else if (st.mode === 'coil') { st.engageT = T.engageDelayS; setMode('telegraph', null); }
      return true;
    }
    function hitTest(pos, fwd, reach, isBeam, range) {
      if (st.defeated || !pos || !fwd) return false;
      var fl = Math.hypot(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl;
      var dx = st.x - pos.x, dz = st.z - pos.z, d = Math.hypot(dx, dz);
      var bodyR = 7;   // head sphere (local units)
      if (isBeam) {
        var along = dx * fx + dz * fz; if (!(along >= 0) || along > (isFinite(range) && range > 0 ? range : 32 * U)) return false;   // attacks/movesets 2026-12-03: Infinity range keeps the default
        var perp = Math.abs(dx * fz - dz * fx); return perp <= bodyR + 2;
      }
      if (!(d <= (isFinite(reach) && reach > 0 ? reach : 5 * U) + bodyR)) return false;
      return (dx * fx + dz * fz) / (d || 1) > 0.25;
    }
    return {
      step: step, damage: damage, hitTest: hitTest,
      on: function (e, f) { (listeners[e] = listeners[e] || []).push(f); },
      state: function () { return { mode: st.mode, t: st.t, x: st.x, y: st.y, z: st.z, heading: st.heading, hp: st.hp, hpMax: st.hpMax, defeated: st.defeated, engaged: st.engaged, flash: st.flash }; },
      targets: function () { return [{ id: 'castle-serpent', kind: 'castle_serpent', name: 'Castle Serpent', x: st.x, y: st.y + 2 * U, z: st.z, hp: st.hp, maxHp: st.hpMax, alive: !st.defeated, boss: true }]; },
      tune: T
    };
  }

  /* ── THREE builder ── */
  function buildWorldCastleDeep(o) {
    o = o || {};
    var THREE = o.THREE; if (!THREE) return null;
    var core = createSerpentCore(o);
    var group = null, parts = null, plate = null, plateCtx = null, plateTex = null, lastHp = -1;
    var trail = [];   // head path history for the coiling body
    for (var ti = 0; ti < 90; ti++) trail.push({ x: LAYOUT.serpentHome.x, y: LAYOUT.waterY - 4, z: LAYOUT.serpentHome.z });

    function scaleTex() {
      try {
        if (typeof document === 'undefined') return null;
        var c = document.createElement('canvas'); c.width = 128; c.height = 128;
        var g = c.getContext('2d'); g.fillStyle = '#0b1d29'; g.fillRect(0, 0, 128, 128);
        for (var r = 0; r < 8; r++) for (var i = 0; i < 8; i++) {
          var x = i * 16 + (r % 2) * 8, y = r * 16;
          g.fillStyle = (i + r) % 3 ? '#12333d' : '#07131f';
          g.beginPath(); g.arc(x, y + 8, 9, 0, Math.PI); g.fill();
          g.strokeStyle = 'rgba(80,230,205,0.18)'; g.stroke();
        }
        var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1);
        return t;
      } catch (e) { return null; }
    }
    /* Body radius profile head→tail (presentation only). */
    function radiusAt(s) { return (2.95 * (1 - s * 0.86) + 0.22) * (1 + 0.1 * Math.sin(Math.PI * Math.min(1, s * 1.25))); }
    function buildSerpent() {
      var g = new THREE.Group(); g.name = 'castle-serpent';
      var tex = scaleTex();
      /* Fit-check correction (2026-11-30): palette matched to Israel's
       * dragon-fish reference — dark coiled serpent, magenta eyes, teal
       * diamond marking — instead of the brighter teal/red pass. */
      var skin = new THREE.MeshStandardMaterial({ color: 0x122b36, roughness: 0.48, metalness: 0.18, emissive: 0x06272b, emissiveIntensity: 0.55, map: tex || undefined });
      var belly = new THREE.MeshStandardMaterial({ color: 0x1d3a4a, roughness: 0.65, metalness: 0.08 });
      var finM = new THREE.MeshStandardMaterial({ color: 0x14324a, roughness: 0.5, metalness: 0.15, emissive: 0x0a2a3a, emissiveIntensity: 0.6, side: THREE.DoubleSide });
      var bone = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.7, metalness: 0.05 });
      var eyeM = new THREE.MeshBasicMaterial({ color: 0xff4ad8 });
      /* Continuous body (body pass 2026-11-30): one tapered tube skinned along
       * the swim spine — replaces the old segment spheres. Vertex colours
       * carry belly contrast + teal diamond dorsal markings; the scale canvas
       * rides as a bump map. Dorsal fin is a membrane ribbon (not cones);
       * side fins + tail fan flap on the presentation clock. Render-only. */
      var RINGS = 44, RADIAL = 14;
      var bodyGeo = new THREE.BufferGeometry();
      var bPos = new Float32Array(RINGS * RADIAL * 3), bCol = new Float32Array(RINGS * RADIAL * 3), bUv = new Float32Array(RINGS * RADIAL * 2);
      var cTop = [0.06, 0.17, 0.21], cSide = [0.03, 0.09, 0.14], cBelly = [0.11, 0.23, 0.28], cDia = [0.18, 0.95, 0.80], cStripe = [0.08, 0.38, 0.38];
      /* finish pass: smooth belly→side→top blends (no hard band steps),
       * belly scute shading, soft-edged dorsal diamonds */
      function smooth01(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
      function mixc(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
      for (var bi = 0; bi < RINGS; bi++) {
        var bs = bi / (RINGS - 1);
        for (var bj = 0; bj < RADIAL; bj++) {
          var ba = bj / RADIAL * Math.PI * 2, sn = Math.sin(ba), cs = Math.cos(ba);
          var col = mixc(cSide, cTop, smooth01((sn - 0.1) / 0.6));
          col = mixc(col, cBelly, smooth01((-sn - 0.05) / 0.55));
          var stripeF = Math.exp(-Math.pow(sn / 0.14, 2)) * 0.75;
          col = mixc(col, cStripe, stripeF);
          var scute = (bs * 38) % 1;
          if (sn < -0.25 && scute < 0.18) col = mixc(col, [0.05, 0.10, 0.12], 0.45);
          var diaF = (bs * 16) % 1;
          var diaEdge = smooth01((diaF - 0.36) / 0.08) * smooth01((0.66 - diaF) / 0.08) * smooth01((0.50 - Math.abs(cs)) / 0.12) * smooth01((sn - 0.38) / 0.15);
          if (diaEdge > 0) col = mixc(col, cDia, diaEdge);
          var bk = (bi * RADIAL + bj) * 3;
          bCol[bk] = col[0]; bCol[bk + 1] = col[1]; bCol[bk + 2] = col[2];
          var bu = (bi * RADIAL + bj) * 2;
          bUv[bu] = bj / RADIAL * 3; bUv[bu + 1] = bs * 26;
        }
      }
      var bIdx = [];
      for (var qi = 0; qi < RINGS - 1; qi++) for (var qj = 0; qj < RADIAL; qj++) {
        var a0 = qi * RADIAL + qj, a1 = qi * RADIAL + (qj + 1) % RADIAL, a2 = (qi + 1) * RADIAL + qj, a3 = (qi + 1) * RADIAL + (qj + 1) % RADIAL;
        bIdx.push(a0, a2, a1, a1, a2, a3);
      }
      bodyGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
      bodyGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
      bodyGeo.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
      bodyGeo.setIndex(bIdx);
      /* Loop 3 night read: emissive floor raised so the dark body keeps
       * its silhouette under aurora-main light (palette unchanged) */
      var bodySkin = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.18, emissive: 0x06272b, emissiveIntensity: 0.6, vertexColors: true, bumpMap: tex || undefined, bumpScale: 1.15 });
      var bodyMesh = new THREE.Mesh(bodyGeo, bodySkin); bodyMesh.name = 'castle-serpent-body'; bodyMesh.frustumCulled = false; g.add(bodyMesh);
      /* dorsal fin membrane: base -> mid -> tip ribbon along the spine */
      var finGeo = new THREE.BufferGeometry();
      var fPos = new Float32Array(RINGS * 3 * 3), fCol = new Float32Array(RINGS * 3 * 3);
      var finCols = [[0.03, 0.10, 0.16], [0.06, 0.22, 0.30], [0.12, 0.42, 0.48]];
      for (var fi = 0; fi < RINGS; fi++) for (var fj = 0; fj < 3; fj++) {
        var fk = (fi * 3 + fj) * 3;
        var ray = (fi % 3 === 0) ? 0.55 : 1;   // fin-ray striping (finish pass)
        fCol[fk] = finCols[fj][0] * ray; fCol[fk + 1] = finCols[fj][1] * ray; fCol[fk + 2] = finCols[fj][2] * ray;
      }
      var fIdx = [];
      for (var gi = 0; gi < RINGS - 1; gi++) for (var gj = 0; gj < 2; gj++) {
        var g0 = gi * 3 + gj, g1 = gi * 3 + gj + 1, g2 = (gi + 1) * 3 + gj, g3 = (gi + 1) * 3 + gj + 1;
        fIdx.push(g0, g2, g1, g1, g2, g3);
      }
      finGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
      finGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
      finGeo.setIndex(fIdx);
      var finMesh = new THREE.Mesh(finGeo, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1, emissive: 0x0a2a3a, emissiveIntensity: 0.65, vertexColors: true, side: THREE.DoubleSide }));
      finMesh.name = 'castle-serpent-dorsal-fin'; finMesh.frustumCulled = false; g.add(finMesh);
      /* side fins (pectoral + pelvic pairs) and the tail fan */
      function makeFin(rad, name, vertical) {
        var fg = new THREE.CircleGeometry(rad, 9, -0.55, 1.35);
        if (!vertical) fg.rotateX(-Math.PI / 2);
        var fm = new THREE.Mesh(fg, finM); fm.name = name; fm.frustumCulled = false;
        var holder = new THREE.Group(); holder.add(fm); g.add(holder);
        return holder;
      }
      var finPL = makeFin(3.1, 'castle-serpent-fin-pectoral-l', false), finPR = makeFin(3.1, 'castle-serpent-fin-pectoral-r', false);
      var finVL = makeFin(2.2, 'castle-serpent-fin-pelvic-l', false), finVR = makeFin(2.2, 'castle-serpent-fin-pelvic-r', false);
      var tailFin = makeFin(2.9, 'castle-serpent-tail-fin', true);
      /* antlered dragon head (fit-checked to the dragon-fish reference:
       * dark serpent, magenta eyes, teal diamond, horns/whiskers/crest).
       * Finish pass: head scaled to read against the neck (it read smaller
       * than the body tube), bigger teeth/fangs, tongue, pupils, cheek fins */
      var head = new THREE.Group(); head.name = 'castle-serpent-head'; head.scale.setScalar(1.22);
      var skull = new THREE.Mesh(new THREE.SphereGeometry(2.5, 14, 10), skin); skull.scale.set(0.9, 0.8, 1.25); head.add(skull);
      /* Loop 2 snout reshape (slice-stack technique rebuilt as a ring stack
       * along the head's forward axis): the old box snout + box ridge read
       * boxy at close range. Each ring carries half-width, half-height and
       * centre height, so the muzzle tapers to a rounded nose, the underside
       * flattens toward the mouth line, and a centre-top ridge flows from
       * the brow into the nose. Presentation only — tune untouched. */
      function muzzleGeo(rings, radial) {
        var pos = [], idx = [], R = rings.length;
        for (var ri = 0; ri < R; ri++) {
          var rg = rings[ri];
          for (var rj = 0; rj < radial; rj++) {
            var ra = rj / radial * Math.PI * 2, ca2 = Math.cos(ra), sa2 = Math.sin(ra);
            var yy = sa2 * rg.h;
            if (sa2 > 0) yy += (rg.ridge || 0) * sa2 * sa2 * (1 - Math.abs(ca2));   // nose ridge: centre-top only
            if (sa2 < 0) yy *= 0.82;                                                  // flatter mouth underside
            pos.push(ca2 * rg.w, rg.y + yy, rg.z);
          }
        }
        for (var qi2 = 0; qi2 < R - 1; qi2++) for (var qj2 = 0; qj2 < radial; qj2++) {
          var a0 = qi2 * radial + qj2, a1 = qi2 * radial + (qj2 + 1) % radial, a2 = (qi2 + 1) * radial + qj2, a3 = (qi2 + 1) * radial + (qj2 + 1) % radial;
          idx.push(a0, a2, a1, a1, a2, a3);
        }
        var tip = pos.length / 3;                                                     // rounded nose cap
        var last = rings[R - 1];
        pos.push(0, last.y, last.z + last.h * 0.9);
        for (var tj2 = 0; tj2 < radial; tj2++) idx.push((R - 1) * radial + tj2, tip, (R - 1) * radial + (tj2 + 1) % radial);
        var geo2 = new THREE.BufferGeometry();
        geo2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo2.setIndex(idx); geo2.computeVertexNormals();
        return geo2;
      }
      var snout = new THREE.Mesh(muzzleGeo([
        { z: 0.7, w: 1.52, h: 1.0, y: 0.02, ridge: 0.04 },
        { z: 1.7, w: 1.36, h: 0.88, y: -0.04, ridge: 0.3 },
        { z: 2.7, w: 1.16, h: 0.74, y: -0.11, ridge: 0.24 },
        { z: 3.6, w: 0.98, h: 0.6, y: -0.17, ridge: 0.15 },
        { z: 4.3, w: 0.76, h: 0.46, y: -0.21, ridge: 0.08 },
        { z: 4.75, w: 0.46, h: 0.32, y: -0.23, ridge: 0.03 }
      ], 16), skin);
      snout.name = 'castle-serpent-snout'; head.add(snout);
      var jaw = new THREE.Group(); jaw.name = 'castle-serpent-jaw'; jaw.position.set(0, -0.85, 0.7); head.add(jaw);
      var jawMesh = new THREE.Mesh(muzzleGeo([
        { z: 0.1, w: 0.98, h: 0.3, y: -0.3 },
        { z: 1.2, w: 0.9, h: 0.27, y: -0.31 },
        { z: 2.3, w: 0.78, h: 0.23, y: -0.3 },
        { z: 3.2, w: 0.62, h: 0.19, y: -0.26 },
        { z: 3.75, w: 0.4, h: 0.14, y: -0.2 }
      ], 12), belly);
      jawMesh.name = 'castle-serpent-jaw-mesh'; jaw.add(jawMesh);
      var tongue = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 1.9), new THREE.MeshStandardMaterial({ color: 0xb03050, roughness: 0.5, emissive: 0x30060f, emissiveIntensity: 0.5 }));
      tongue.name = 'castle-serpent-tongue'; tongue.position.set(0, -0.02, 2.5); jaw.add(tongue);
      [-1, 1].forEach(function (s) {
        for (var tj = 0; tj < 4; tj++) {
          var lt = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.68, 5), bone);
          lt.position.set(s * (0.8 - tj * 0.08), 0.08, 1.2 + tj * 0.62); jaw.add(lt);
        }
      });
      var eyeHalos = [];
      [-1, 1].forEach(function (s) {
        var eye = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 6), eyeM); eye.position.set(s * 1.35, 0.55, 1.6); head.add(eye);
        var pupil = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), new THREE.MeshBasicMaterial({ color: 0x14031a })); pupil.position.set(s * 1.58, 0.58, 1.92); head.add(pupil);
        var halo = new THREE.Mesh(new THREE.SphereGeometry(0.66, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4ad8, transparent: true, opacity: 0.3 })); halo.position.copy(eye.position); head.add(halo); eyeHalos.push(halo);
        var cheekFin = new THREE.Mesh(new THREE.CircleGeometry(1.15, 8, -0.5, 1.25), finM); cheekFin.name = 'castle-serpent-cheek-fin-' + (s < 0 ? 'l' : 'r');
        cheekFin.position.set(s * 1.85, 0.05, -0.55); cheekFin.rotation.y = s * 1.15; cheekFin.rotation.z = s * 0.35; head.add(cheekFin);
        /* brow ridge flows forward-down into the muzzle side (Loop 2):
         * an elongated tapered form, not a box slab */
        var brow = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), skin); brow.name = 'castle-serpent-brow-' + (s < 0 ? 'l' : 'r');
        brow.scale.set(0.3, 0.17, 1.25); brow.position.set(s * 1.18, 0.95, 2.1); brow.rotation.x = 0.32; brow.rotation.y = -s * 0.22; brow.rotation.z = -s * 0.18; head.add(brow);
        var horn = new THREE.Mesh(new THREE.ConeGeometry(0.34, 2.4, 6), bone); horn.position.set(s * 1.55, 1.5, 0.2); horn.rotation.x = 1.15; horn.rotation.z = -s * 0.3; head.add(horn);
        var nostril = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 5), new THREE.MeshBasicMaterial({ color: 0x06231e })); nostril.position.set(s * 0.4, 0.24, 4.5); head.add(nostril);
        /* branching antler */
        var ant = new THREE.Group(); ant.position.set(s * 1.1, 1.7, -0.6); ant.rotation.z = -s * 0.45; ant.rotation.x = 0.5;
        var main = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 4.6, 6), bone); main.position.y = 2.3; ant.add(main);
        [[1.4, 0.7], [2.6, -0.7], [3.7, 0.6]].forEach(function (b) {
          var br = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 1.7, 5), bone);
          br.position.set(s * 0.55, b[0], 0); br.rotation.z = s * b[1]; ant.add(br);
        });
        head.add(ant);
        /* whisker */
        var wh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.02, 4.2, 4), bone);
        wh.position.set(s * 1.7, -0.5, 3.4); wh.rotation.set(1.2, 0, s * 0.9); head.add(wh);
        /* upper teeth row + front fang (finish pass: sized to read at range;
         * Loop 2: the row follows the muzzle taper inward) */
        for (var ut = 0; ut < 5; ut++) {
          var tooth = new THREE.Mesh(new THREE.ConeGeometry(0.16, ut === 4 ? 1.15 : 0.75, 5), bone);
          tooth.position.set(s * (1.04 - ut * 0.1), -0.98 + ut * 0.045, 1.9 + ut * 0.55); tooth.rotation.x = Math.PI; head.add(tooth);
        }
      });
      var crest = new THREE.Mesh(new THREE.CircleGeometry(1.9, 9, -0.4, 1.5), finM); crest.name = 'castle-serpent-crest';
      crest.position.set(0, 1.5, -0.8); crest.rotation.y = Math.PI / 2; crest.rotation.x = -0.25; head.add(crest);
      var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: 0x2affd0 })); gem.name = 'castle-serpent-teal-diamond'; gem.scale.set(1, 1.35, 0.55); gem.position.set(0, 1.2, 2.2); head.add(gem);
      /* skull crest spikes running into the dorsal fin (finish pass) */
      [0.4, -0.5, -1.3].forEach(function (cz, ci) {
        var spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95 - ci * 0.18, 5), finM);
        spike.position.set(0, 1.95 - ci * 0.12, cz); spike.rotation.x = -0.35; head.add(spike);
      });
      g.add(head);
      /* telegraph: shadow disc + warning ring on the water */
      var shadow = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = LAYOUT.waterY + 0.15; shadow.visible = false; g.add(shadow);
      var ring = new THREE.Mesh(new THREE.RingGeometry(8.4, 9.2, 36), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = LAYOUT.waterY + 0.2; ring.visible = false; g.add(ring);
      /* inner converging ring: shrinks onto the strike read as the telegraph completes */
      var ringIn = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.2, 36), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
      ringIn.rotation.x = -Math.PI / 2; ringIn.position.y = LAYOUT.waterY + 0.25; ringIn.visible = false; g.add(ringIn);
      /* reflected telegraph light under the surface (presentation only): wider,
         softer copies so the warning rings read as light on living water */
      var ringRef = new THREE.Mesh(new THREE.RingGeometry(8.4, 9.2, 36), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      ringRef.rotation.x = -Math.PI / 2; ringRef.position.y = LAYOUT.waterY - 0.22; ringRef.visible = false; ringRef.name = 'castle-serpent-ring-reflection'; g.add(ringRef);
      var ringInRef = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.2, 36), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      ringInRef.rotation.x = -Math.PI / 2; ringInRef.position.y = LAYOUT.waterY - 0.18; ringInRef.visible = false; ringInRef.name = 'castle-serpent-ring-in-reflection'; g.add(ringInRef);
      /* finish pass: tick marks on the warning ring so the telegraph reads
       * as a measured strike marker, plus a waterline wake at the head */
      for (var tk = 0; tk < 12; tk++) {
        var tick = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.95, 0.1), ring.material);
        var ta = tk / 12 * Math.PI * 2;
        tick.position.set(Math.cos(ta) * 8.8, Math.sin(ta) * 8.8, 0); tick.rotation.z = ta + Math.PI / 2; ring.add(tick);
      }
      var wake = new THREE.Mesh(new THREE.RingGeometry(2.7, 3.5, 26), new THREE.MeshBasicMaterial({ color: 0xbdf5ea, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
      wake.rotation.x = -Math.PI / 2; wake.position.y = LAYOUT.waterY + 0.14; wake.visible = false; wake.name = 'castle-serpent-wake'; g.add(wake);
      /* health plate (boss) */
      try {
        if (typeof document !== 'undefined') {
          var cv = document.createElement('canvas'); cv.width = 320; cv.height = 72; plateCtx = cv.getContext('2d');
          plateTex = new THREE.CanvasTexture(cv);
          plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: plateTex, depthTest: false, transparent: true }));
          plate.scale.set(9, 2.1, 1); plate.renderOrder = 999; plate.visible = false; g.add(plate);
        }
      } catch (e) { plate = null; }
      return { group: g, bodyMesh: bodyMesh, bodyGeo: bodyGeo, bodySkin: bodySkin, finMesh: finMesh, finGeo: finGeo, finPL: finPL, finPR: finPR, finVL: finVL, finVR: finVR, tailFin: tailFin, head: head, jaw: jaw, shadow: shadow, ring: ring, ringIn: ringIn, ringRef: ringRef, ringInRef: ringInRef, skin: skin, wake: wake, eyeHalos: eyeHalos };
    }
    /* Skin the tube + membrane along the swim spine each frame. The lateral
     * wave travels head→tail; surfacing still comes from surfaceLift, so the
     * coil arches breach exactly as before. Presentation only. */
    var presClock = 0, _spine = [];
    function placeFin(holder, c, sign, phase) {
      var r = radiusAt(c.s);
      holder.position.set(c.x + c.sx * sign * r * 0.85, c.y - r * 0.15, c.z + c.sz * sign * r * 0.85);
      var xA = new THREE.Vector3(c.sx * sign, 0, c.sz * sign);
      var yA = new THREE.Vector3(c.ux, c.uy, c.uz);
      var zA = new THREE.Vector3().crossVectors(xA, yA).normalize();
      yA = new THREE.Vector3().crossVectors(zA, xA).normalize();
      holder.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
      holder.rotateZ(Math.sin(presClock * 3.2 + phase) * 0.38 * sign);
    }
    function updateBody(st) {
      var RINGS = 44, RADIAL = 14, i, c;
      for (i = 0; i < RINGS; i++) {
        var s = i / (RINGS - 1);
        var tp = trail[Math.min(trail.length - 1, 2 + Math.round(s * 74))];
        _spine[i] = { x: tp.x, y: tp.y + 1.05 + surfaceLift(st.mode, st.t, s * 25), z: tp.z, s: s };
      }
      /* finish pass: blend the first spine rings toward the head so the
       * neck meets the skull instead of trailing behind it */
      var headY = st.y + 1.2 + surfaceLift(st.mode, st.t, -1);
      [[0, 0.55], [1, 0.25]].forEach(function (bl) {
        var c0 = _spine[bl[0]];
        c0.x += (st.x - c0.x) * bl[1]; c0.y += (headY - c0.y) * bl[1]; c0.z += (st.z - c0.z) * bl[1];
      });
      for (i = 0; i < RINGS; i++) {
        var p0 = _spine[Math.max(0, i - 1)], p1 = _spine[Math.min(RINGS - 1, i + 1)];
        var tx = p1.x - p0.x, ty = p1.y - p0.y, tz = p1.z - p0.z;
        var tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        var sx = -tz, sz = tx, sl = Math.hypot(sx, sz);
        if (sl < 1e-4) { sx = 1; sz = 0; sl = 1; } sx /= sl; sz /= sl;
        c = _spine[i];
        var off = Math.sin(presClock * 5.5 - c.s * 10) * (0.25 + 1.9 * c.s * c.s);
        c.x += sx * off; c.z += sz * off;
        c.tx = tx; c.ty = ty; c.tz = tz; c.sx = sx; c.sz = sz;
        c.ux = -sz * ty; c.uy = sz * tx - sx * tz; c.uz = sx * ty;
        var ul = Math.hypot(c.ux, c.uy, c.uz) || 1; c.ux /= ul; c.uy /= ul; c.uz /= ul;
      }
      var bp = parts.bodyGeo.attributes.position.array, fp = parts.finGeo.attributes.position.array;
      for (i = 0; i < RINGS; i++) {
        c = _spine[i];
        var r = radiusAt(c.s);
        /* cross-section stack (slice-stack technique rebuilt as ring
         * skinning): each slice's shape function sets radius + ellipticity
         * — rounder at the neck, taller mid-body, flattening to the tail */
        var ellip = 0.86 + 0.14 * Math.sin(Math.PI * Math.min(1, c.s * 1.15));
        for (var j = 0; j < RADIAL; j++) {
          var a = j / RADIAL * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a) * ellip;
          var k = (i * RADIAL + j) * 3;
          bp[k] = c.x + (c.sx * ca + c.ux * sa) * r;
          bp[k + 1] = c.y + c.uy * sa * r;
          bp[k + 2] = c.z + (c.sz * ca + c.uz * sa) * r;
        }
        /* attack-window flare (rigkit phase-window technique): the dorsal
         * membrane rises through windup and peaks at the strike window —
         * presentation only, timing/damage untouched */
        var flare = st.mode === 'lunge' ? 1.3 : st.mode === 'circle' ? 1.18 : st.mode === 'telegraph' ? 1.08 : 1;
        var fh = (c.s < 0.06 ? 0 : (0.5 + 2.5 * Math.sin(Math.PI * Math.pow(c.s, 0.75))) * (c.s > 0.93 ? (1 - c.s) / 0.07 : 1)) * flare;
        var sway = Math.sin(presClock * 5.5 - c.s * 10 + 0.7) * 0.22;
        var bx = c.x + c.ux * r * 0.92, by = c.y + c.uy * r * 0.92, bz = c.z + c.uz * r * 0.92;
        var tipx = bx + c.ux * fh - c.tx * fh * 0.3 + c.sx * sway * fh * 0.3;
        var tipy = by + c.uy * fh - c.ty * fh * 0.3;
        var tipz = bz + c.uz * fh - c.tz * fh * 0.3 + c.sz * sway * fh * 0.3;
        var fk0 = i * 9;
        fp[fk0] = bx; fp[fk0 + 1] = by; fp[fk0 + 2] = bz;
        fp[fk0 + 3] = (bx + tipx) / 2 + c.sx * sway * fh * 0.12; fp[fk0 + 4] = (by + tipy) / 2; fp[fk0 + 5] = (bz + tipz) / 2 + c.sz * sway * fh * 0.12;
        fp[fk0 + 6] = tipx; fp[fk0 + 7] = tipy; fp[fk0 + 8] = tipz;
      }
      parts.bodyGeo.attributes.position.needsUpdate = true;
      parts.bodyGeo.computeVertexNormals();
      parts.finGeo.attributes.position.needsUpdate = true;
      parts.finGeo.computeVertexNormals();
      placeFin(parts.finPL, _spine[5], 1, 0); placeFin(parts.finPR, _spine[5], -1, 0);
      placeFin(parts.finVL, _spine[24], 1, 1.6); placeFin(parts.finVR, _spine[24], -1, 1.6);
      var tc = _spine[RINGS - 1];
      parts.tailFin.position.set(tc.x, tc.y, tc.z);
      parts.tailFin.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
        new THREE.Vector3(-tc.tx, -tc.ty, -tc.tz), new THREE.Vector3(tc.ux, tc.uy, tc.uz), new THREE.Vector3(tc.sx, 0, tc.sz)));
      parts.tailFin.rotateY(Math.sin(presClock * 5.5 - 10) * 0.35);
    }
    function drawPlate(st) {
      if (!plateCtx || st.hp === lastHp) return; lastHp = st.hp;
      var g = plateCtx; g.clearRect(0, 0, 320, 72);
      g.fillStyle = 'rgba(6,10,14,0.82)'; g.fillRect(10, 8, 300, 56);
      g.strokeStyle = '#e8c45c'; g.lineWidth = 3; g.strokeRect(10, 8, 300, 56);
      g.fillStyle = '#ffe9a8'; g.font = '700 22px sans-serif'; g.textAlign = 'center';
      g.fillText('CASTLE SERPENT', 160, 32);
      g.fillStyle = '#2a0d0d'; g.fillRect(24, 42, 272, 14);
      g.fillStyle = '#ff4a4a'; g.fillRect(24, 42, 272 * Math.max(0, st.hp / st.hpMax), 14);
      g.fillStyle = '#ffffff'; g.font = '700 13px sans-serif';
      g.fillText(Math.max(0, Math.round(st.hp)) + ' / ' + st.hpMax, 160, 54);
      if (plateTex) plateTex.needsUpdate = true;
    }
    function attach() {
      var host = (typeof window !== 'undefined' && window.__castleDeepGroup) || null;
      if (!host) return false;
      if (group === host && parts) return true;
      parts = buildSerpent(); group = host; group.add(parts.group);
      return true;
    }
    function localPlayer() {
      var p = o.getPlayer ? o.getPlayer() : null;
      if (!p || !p.pos) return null;
      var org = (typeof window !== 'undefined' && window.__castleInteriorOrigin) || { x: 0, z: 0 };
      return { pos: { x: p.pos.x - org.x, y: p.pos.y, z: p.pos.z - org.z }, alive: p.alive, swimming: p.swimming };
    }
    function toWorld(t) {
      var org = (typeof window !== 'undefined' && window.__castleInteriorOrigin) || { x: 0, z: 0 };
      return { id: t.id, kind: t.kind, name: t.name, x: t.x + org.x, y: t.y, z: t.z + org.z, hp: t.hp, maxHp: t.maxHp, alive: t.alive, boss: t.boss };
    }
    function hitWorld(pos, fwd, reach, dmg, isBeam, range, out) {
      var org = (typeof window !== 'undefined' && window.__castleInteriorOrigin) || { x: 0, z: 0 };
      var lp = { x: pos.x - org.x, y: pos.y, z: pos.z - org.z };
      if (!core.hitTest(lp, fwd, reach, isBeam, range)) return 0;
      if (out) out.entry = Math.max(0, Math.hypot(core.state().x - lp.x, core.state().z - lp.z) - 7);
      return core.damage(dmg) ? 1 : 0;
    }
    var api = {
      core: core, layout: LAYOUT, doors: DOORS, camps: INTERIOR_CAMPS, routes: ROUTES,
      state: function () { return core.state(); },
      targets: function () { return core.targets().map(toWorld); },
      meleeHit: function (pos, fwd, reach, dmg) { return hitWorld(pos, fwd, reach, dmg, false); },
      boltHit: function (pos, fwd, range, dmg) { return hitWorld(pos, fwd, range, dmg, true, range); },
      beamHit: function (pos, fwd, range, dmg, out) { return hitWorld(pos, fwd, range, dmg, true, range, out); },
      update: function (dt) {
        if (!attach()) return;
        var inside = o.isCastleInside ? o.isCastleInside() : false;
        parts.group.visible = !!inside;
        if (!inside) return;
        var p = localPlayer();
        var st = core.step(dt, p);
        trail.pop(); trail.unshift({ x: st.x, y: st.y, z: st.z });
        presClock += dt;
        updateBody(st);
        parts.head.position.set(st.x, st.y + 1.2 + surfaceLift(st.mode, st.t, -1), st.z);
        parts.head.rotation.y = st.heading;
        parts.head.rotation.x = Math.max(-0.3, Math.min(0.3, (parts.head.position.y - _spine[2].y) * 0.05));
        parts.head.visible = !st.defeated;
        var jawT = st.mode === 'lunge' ? 0.55 : st.mode === 'circle' ? 0.22 : st.mode === 'telegraph' ? 0.16 + Math.sin(presClock * 7) * 0.04 : st.mode === 'retreat' ? 0.3 : 0.05;
        parts.jaw.rotation.x += (jawT - parts.jaw.rotation.x) * Math.min(1, dt * 8);
        parts.skin.emissiveIntensity = st.flash > 0 ? 1.6 : 0.6;
        parts.bodySkin.emissiveIntensity = st.flash > 0 ? 1.6 : 0.6;
        /* finish pass: eye halo pulse + head waterline wake while surfaced */
        if (parts.eyeHalos) parts.eyeHalos.forEach(function (h) { h.scale.setScalar(1 + Math.sin(presClock * 4) * 0.15); });
        if (parts.wake) {
          var surfaced = !st.defeated && (st.mode === 'telegraph' || st.mode === 'circle' || st.mode === 'lunge');
          parts.wake.visible = surfaced;
          if (surfaced) {
            parts.wake.position.x = st.x; parts.wake.position.z = st.z;
            var wp = 1 + Math.sin(presClock * 3.4) * 0.12 + (st.mode === 'lunge' ? 0.35 : 0);
            parts.wake.scale.setScalar(wp);
            parts.wake.material.opacity = st.mode === 'lunge' ? 0.55 : 0.38;
          }
        }
        var tele = st.mode === 'telegraph' || st.mode === 'circle' || st.mode === 'lunge';
        parts.shadow.visible = tele; parts.ring.visible = tele; parts.ringIn.visible = tele;
        parts.ringRef.visible = tele; parts.ringInRef.visible = tele;
        if (tele) {
          parts.shadow.position.x = st.x; parts.shadow.position.z = st.z;
          parts.ring.position.x = st.x; parts.ring.position.z = st.z;
          parts.ringIn.position.x = st.x; parts.ringIn.position.z = st.z;
          parts.ringRef.position.x = st.x; parts.ringRef.position.z = st.z;
          parts.ringInRef.position.x = st.x; parts.ringInRef.position.z = st.z;
          var pulse = st.mode === 'lunge' ? 1.25 : 1 + Math.sin(st.t * 6) * 0.08;
          parts.ring.scale.setScalar(pulse);
          parts.ringIn.scale.setScalar(1.7 - telegraphProgress(st.mode, st.t) * 0.7);
          parts.ringRef.scale.setScalar(pulse * 1.08);
          parts.ringInRef.scale.setScalar((1.7 - telegraphProgress(st.mode, st.t) * 0.7) * 1.08);
        }
        if (plate) {
          plate.visible = !st.defeated && (st.engaged || st.hp < st.hpMax);
          plate.position.set(st.x, LAYOUT.waterY + 10, st.z);
          drawPlate(st);
        }
        if (st.defeated) parts.group.visible = false;
      },
      stats: function () { var s = core.state(); return { mode: s.mode, hp: s.hp, hpMax: s.hpMax, defeated: s.defeated, doors: DOORS.length, camps: INTERIOR_CAMPS.length }; }
    };
    core.on('defeated', function (e) { if (o.onDefeat) { try { o.onDefeat(e); } catch (x) { } } });
    return api;
  }

  var EXPORTS = { LAYOUT: LAYOUT, DOORS: DOORS, KEY_NAMES: KEY_NAMES, INTERIOR_CAMPS: INTERIOR_CAMPS, ROUTES: ROUTES, routeGuardCount: routeGuardCount, SERPENT_TUNE: SERPENT_TUNE, surfaceLift: surfaceLift, telegraphProgress: telegraphProgress, createSerpentCore: createSerpentCore, buildWorldCastleDeep: buildWorldCastleDeep };
  if (typeof module !== 'undefined' && module.exports) module.exports = EXPORTS;
  root.WorldCastleDeep = EXPORTS;
  if (typeof window !== 'undefined') window.buildWorldCastleDeep = buildWorldCastleDeep;
})(typeof globalThis !== 'undefined' ? globalThis : this);
