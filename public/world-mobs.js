/* world-mobs.js — WILDERNESS MOBS with CAMPS, loot and a RESPAWN TIMER (owner 2026-10-01: "mobs in the wilderness that we can defeat, and a timer for them to come back").
 *
 *   var mobs = window.buildWorldMobs({ THREE, scene, heightAt, terrainMeta?, getPlayer(): {pos, alive}, nightFactor(): 0..1,
 *                                      onHitPlayer(dmg, kind, info), onKill({type, name, sparks, x, z, night}), isWater?(x,z) })
 *   mobs.update(dt)                           every frame
 *   mobs.meleeHit(pos, fwd, reach, dmg) -> n  left-click melee (cone in front of the player)
 *   mobs.boltHit(pos, fwd, range, dmg)  -> n  Q projectile (long thin cone)
 *   mobs.beamHit(pos, fwd, range, dmg)  -> n  NEXUS laser beam (3D hitscan vs body sphere, nearest only)
 *   mobs.camps() / mobs.nearestCamp(pos) / mobs.stats() / mobs.on('kill'|'respawn'|'aggro', fn)
 *
 * 8 camps in the wilderness belt between The Grid and the realms (never on water), each with 4 themed mobs: MUMMIES (desert), IMPS (forge), WRAITHS (arctic), STALKERS (dark forest).
 * Mobs wander near their camp, aggro at ~40 m, chase, telegraph (0.5 s) then strike, leash back and heal when you leave. Night: +30% aggro range, +30% damage, +50% loot.
 * Death -> falls, drops Sparks (closed loop; the host credits them), and RESPAWNS at the camp after RESPAWN_S (shown on the camp status HUD). Only camps near the player are simulated/visible.
 * Hit detection is analytic (no physics). Nothing allocates per frame after build. Units: world units, U = 7/1.8 per metre.
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;
  /* ATTACK CYCLE (pass11): every type carries explicit windup/strike/recover seconds as data.
     Windup values are the pre-pass11 effective values (TUNE default 0.6 where a type had none).
     HIT FRAMES (lane02, 2026-11-29): every type also carries contactAt — the fraction into its
     strike where the weapon visually arrives. Melee damage and ranged launches now land on that
     contact frame (ranged damage still lands on projectile arrival), with a short contact hold
     so the blow reads at the moment it connects. Damage values, windups, cooldowns unchanged. */
  var TYPES = {
    mummy:   { name: 'Dune Mummy',    hp: 40, dmg: 5,  speed: 4.2, loot: [9, 14],  scale: 1.0, eye: 0x7dff9a, tint: 0xd8c9a0, windup: 0.6, strike: 0.2, recover: 0.35, contactAt: 0.6 },
    imp:     { name: 'Ember Imp',     hp: 26, dmg: 4,  speed: 7.2, loot: [8, 12],  scale: 0.7, eye: 0xffd24a, tint: 0xd4502a, windup: 0.6, strike: 0.14, recover: 0.25, contactAt: 0.55 },
    wraith:  { name: 'Frost Wraith',  hp: 56, dmg: 7,  speed: 3.6, loot: [14, 20], scale: 1.25, eye: 0x9ff3ff, tint: 0xa9dcff, windup: 0.7, strike: 0.16, recover: 0.35, contactAt: 0.6 },   // lane8-refill: paler frost tint (read grey/robotic in frame audit)
    stalker: { name: 'Forest Stalker', hp: 72, dmg: 9, speed: 6.0, loot: [18, 26], scale: 1.1, eye: 0xff5a6e, tint: 0x2a3a30, windup: 0.6, strike: 0.2, recover: 0.4, contactAt: 0.5 },
    /* ROSTER EXPANSION (owner 2026-10-01 "more enemies, different types"): */
    wolf:     { name: 'Ash Wolf',      hp: 34, dmg: 6,  speed: 8.4, loot: [10, 15], scale: 0.85, eye: 0xffb24a, tint: 0x7d7f86, pack: true, scent: true, windup: 0.6, strike: 0.16, recover: 0.3, contactAt: 0.55 },                 // fast pack hunter; ignores you (mostly) while Scent-Away is active
    golem:    { name: 'Stone Golem',   hp: 150, dmg: 16, speed: 2.4, loot: [30, 44], scale: 1.9, eye: 0xff8a3a, tint: 0x6f6a62, windup: 1.1, strike: 0.22, recover: 0.55, contactAt: 0.7, kb: 7 },                     // slow, huge telegraph, big knockback
    spitter:  { name: 'Venom Spitter', hp: 30, dmg: 5,  speed: 4.6, loot: [11, 16], scale: 0.9, eye: 0xb6ff3a, tint: 0x3d6b2a, ranged: 22, windup: 0.8, strike: 0.16, recover: 0.35, contactAt: 0.6 },                   // keeps its distance and spits (0.8 s tell)
    scorpion: { name: 'Rift Scorpion', hp: 58, dmg: 9,  speed: 5.4, loot: [16, 22], scale: 0.95, eye: 0xff3a3a, tint: 0x5a2f55, windup: 0.45, strike: 0.14, recover: 0.3, contactAt: 0.65 },
    /* CITADEL GUARD (owner 2026-10-23: skeletons in front of the castle that come after you only if you get really, really close): aggro 10 m, leash 35 m */
    skeleton: { name: 'Citadel Skeleton', hp: 64, dmg: 8,  speed: 5.0, loot: [12, 18], scale: 1.05, eye: 0x9a6bff, tint: 0xe8e2d2, aggroM: 10, leashM: 35, windup: 0.5, strike: 0.16, recover: 0.32, contactAt: 0.6, skull: { rangeM: 16, cd: 4.5 } },   // low, quick sting + skull throw at range (owner 2026-12-02; cd/range PROPOSAL, dmg = tp.dmg)
    /* TIER A ROSTER KINDS (owner 2026-11-28 pass4): combat.js roster identities as variants of the 3D body
       plans above. Stats follow the measured overlap scaling (pass2 G1): dmg parity with the roster,
       hp ~x1.4, ground speed ~x3.5 (tiles->m/s), hover/golem speed ~x1.4 like wraith/golem. */
    direwolf:     { name: 'Dire Wolf',     hp: 126, dmg: 16, speed: 9.1, loot: [28, 40], scale: 1.3,  eye: 0xff4a4a, tint: 0x3b3f4a, pack: true, scent: true, windup: 0.8, strike: 0.2, recover: 0.4, contactAt: 0.6, kb: 5 },   // boss-scale wolf (GLB body, darkened)
    lavahound:    { name: 'Lava Hound',    hp: 62,  dmg: 12, speed: 8.8, loot: [16, 24], scale: 0.95, eye: 0xfff2a0, tint: 0xd44a22, pack: true, windup: 0.6, strike: 0.16, recover: 0.3, contactAt: 0.55 },                        // ember-cracked wolf body
    coyote:       { name: 'Coyote',        hp: 34,  dmg: 6,  speed: 8.8, loot: [9, 14],  scale: 0.8,  eye: 0xffe08a, tint: 0xb98a5e, pack: true, scent: true, windup: 0.6, strike: 0.14, recover: 0.28, contactAt: 0.5 },                            // lean wolf body, big ears
    boar:         { name: 'Boar',          hp: 48,  dmg: 8,  speed: 6.6, loot: [12, 18], scale: 1.0,  eye: 0xffbf6a, tint: 0x7a5a44, windup: 0.7, strike: 0.2, recover: 0.38, contactAt: 0.55, kb: 4 },                                  // tusked quad body, charge knockback
    bonehound:    { name: 'Bonehound',     hp: 48,  dmg: 9,  speed: 9.8, loot: [14, 20], scale: 0.9,  eye: 0xff4444, tint: 0x2a2230, pack: true, scent: true, windup: 0.5, strike: 0.14, recover: 0.28, contactAt: 0.5 },                // wolf body, bone ribs
    shade:        { name: 'Shade',         hp: 34,  dmg: 7,  speed: 3.2, loot: [12, 18], scale: 1.05, eye: 0xcc44ff, tint: 0x241a38, hover: true, opacity: 0.8, ranged: 16, windup: 0.6, strike: 0.14, recover: 0.3, contactAt: 0.55 },   // small fast wraith body
    shadow_wraith:{ name: 'Shadow Wraith', hp: 84,  dmg: 14, speed: 3.4, loot: [24, 34], scale: 1.45, eye: 0xdd00ff, tint: 0x160a20, hover: true, opacity: 0.85, ranged: 22, windup: 0.9, strike: 0.18, recover: 0.4, contactAt: 0.65 },  // wraith boss body
    magmagolem:   { name: 'Magma Golem',   hp: 210, dmg: 22, speed: 1.8, loot: [36, 52], scale: 2.1,  eye: 0xffcf3a, tint: 0x803020, windup: 1.2, strike: 0.24, recover: 0.6, contactAt: 0.7, kb: 8 },                                  // golem body, lava cracks
    gate_guardian:{ name: 'Gate Guardian', hp: 224, dmg: 28, speed: 2.0, loot: [40, 58], scale: 2.2,  eye: 0xff2266, tint: 0x241030, windup: 1.3, strike: 0.26, recover: 0.65, contactAt: 0.72, kb: 9, aggroM: 14, leashM: 45 },          // golem boss body at the citadel gate
    mugger:       { name: 'Mugger',        hp: 28,  dmg: 5,  speed: 7.7, loot: [8, 13],  scale: 1.0,  eye: 0xc0c8d0, tint: 0x2b2f38, windup: 0.45, strike: 0.12, recover: 0.24, contactAt: 0.5, aggroM: 25 },                           // hooded humanoid, shiv
    cultist:      { name: 'Cultist',       hp: 64,  dmg: 13, speed: 7.0, loot: [16, 24], scale: 1.08, eye: 0xff0044, tint: 0x1a0f24, ranged: 18, windup: 0.8, strike: 0.16, recover: 0.35, contactAt: 0.6 },                              // robed humanoid, ritual bolt
    /* TIER B ROSTER KINDS (owner 2026-11-28 pass8): the 3 roster kinds needing new body plans.
       Same scaling as Tier A: dmg parity, hp ~x1.4, crab ground speed ~x3.5, gull/drone hover speed ~x1.4.
       Roster MOTION: crab ground + scuttle sway; gull hover lift 7; drone hover lift 8. */
    crab:         { name: 'Crab',          hp: 25,  dmg: 5,  speed: 4.9, loot: [9, 14],  scale: 0.9,  eye: 0x101418, tint: 0xd84a32, windup: 0.5, strike: 0.16, recover: 0.3, contactAt: 0.35, kb: 2 },               // wide shell + claws, sideways scuttle
    gull:         { name: 'Gull',          hp: 14,  dmg: 3,  speed: 3.9, loot: [7, 11],  scale: 0.85, eye: 0x222831, tint: 0xe9edf2, hover: true, windup: 0.55, strike: 0.18, recover: 0.32, contactAt: 0.5 },          // flapping hover body, swoop peck
    drone:        { name: 'Rogue Drone',   hp: 22,  dmg: 4,  speed: 4.2, loot: [10, 15], scale: 0.9,  eye: 0x00e0ff, tint: 0x39424f, hover: true, ranged: 18, windup: 0.7, strike: 0.14, recover: 0.3, contactAt: 0.45 } // rotor hover body, zap bolt
  };
  var ORDER = ['mummy', 'imp', 'wraith', 'stalker'], ORDER_ALL = ORDER.concat(['wolf', 'golem', 'spitter', 'scorpion']);
  var TUNE = { campsN: 8, perCamp: 4, ringExtraM: 420, ring2N: 8, ring2ExtraM: 1400, ring2PerCamp: 5, aggroM: 40, leashM: 95, reachM: 2.6, windup: 0.6, cd: 1.9, maxAttackers: 2, respawnS: 90, simM: 260, showM: 520, wanderM: 11 };
  /* PERCEPTION (lane C 2026-12-16): unaware -> suspicious -> aggro, by distance + facing + line-of-sight.
     Pure step so tests can prove it. facingCos = cos(angle between mob facing and direction to target):
     front fills fastest, behind slowest (hearing/smell still work at close range). los=false (host hook
     o.lineOfSight; no occluder set exists yet, default true) decays instead of filling. scentK<1 is the
     Scent-Away detection multiplier on top of the existing aggro-radius shrink. Point-blank (<18% of
     radius) fills in ~0.3 s so close combat feel is unchanged; the far edge takes seconds, giving the
     player a readable suspicious window to back off. */
  function perceptionStep(cur, dt, o2) {
    var v = Math.max(0, Math.min(1, +cur || 0)), d = +o2.d, r = Math.max(0.001, +o2.radius || 0.001);
    if (!isFinite(d) || !(dt > 0)) return { value: v, state: v >= 1 ? 'aggro' : v >= 0.35 ? 'suspicious' : 'unaware' };
    if (o2.los === false || d > r * 1.15) v = Math.max(0, v - dt * (d > r * 1.15 ? 0.45 : 0.25));
    else {
      var close = Math.max(0, Math.min(1, 1 - d / r));
      var fc = isFinite(o2.facingCos) ? o2.facingCos : 1;
      var facingK = fc > 0.5 ? 1 : fc > -0.2 ? 0.55 : 0.25;
      var rate = (0.25 + 1.6 * close * close) * facingK * (o2.scentK == null ? 1 : Math.max(0, Math.min(1, o2.scentK)));
      if (d < r * 0.18) rate = Math.max(rate, 3);
      v = Math.min(1, v + rate * dt);
    }
    return { value: v, state: v >= 1 ? 'aggro' : v >= 0.35 ? 'suspicious' : 'unaware' };
  }

  /* SKELETON VARIATION (owner 2026-12-03): castle/dungeon enemies are skeletons only, throwing
     bones and skulls. Each skeleton rolls a level (1-5, weighted low) and imperfect proportions —
     higher level = tougher, bigger, a touch faster; throw cooldown varies per skeleton and per
     throw so volleys never land in perfect sync. PROPOSAL tuning bands (new numbers, skeleton only):
     hp x0.80-1.67 by level, size x0.88-1.20, speed x0.90-1.27, throw cd x0.77-1.62 of tp.skull.cd. */
  function skelRoll() {
    var r = Math.random(), lvl = r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.85 ? 3 : r < 0.95 ? 4 : 5;
    return { level: lvl,
      hpK: 0.8 + (lvl - 1) * 0.18 + Math.random() * 0.15,
      scaleK: 0.88 + (lvl - 1) * 0.05 + Math.random() * 0.12,
      speedK: 0.9 + Math.random() * 0.25 + (lvl - 1) * 0.03,
      cdK: 0.85 + Math.random() * 0.5,
      hunch: (Math.random() - 0.5) * 0.1, headK: 0.96 + Math.random() * 0.1,
      limbK: 0.97 + Math.random() * 0.06, widthK: 0.96 + Math.random() * 0.08, heightK: 0.97 + Math.random() * 0.07 };   // proportions stay subtle (owner 2026-12-03: one skeleton, variation never reads as a different creature)
  }
  function applySkelVariant(mob, g, hpBase) {
    var v = skelRoll();
    mob.level = v.level; mob.speedK = v.speedK; mob.cdK = v.cdK; mob.hunch = v.hunch;
    mob.headK = v.headK; mob.limbK = v.limbK; mob.widthK = v.widthK; mob.heightK = v.heightK; mob.scaleK = v.scaleK;
    mob.hp = mob.max = Math.max(1, Math.round(hpBase * v.hpK));
    mob.skullCd = Math.random() * 2;   // stagger first throws so a guard line never volleys in sync
    g.scale.setScalar(g.scale.x * v.scaleK);
    var pr = g.userData.parts || {};
    if (pr.head) pr.head.scale.setScalar(v.headK);
    ['arm0', 'arm1', 'leg0', 'leg1'].forEach(function (pn) { if (pr[pn]) pr[pn].scale.y = v.limbK; });
  }
  /* ITEM DROPS (owner 2026-11-28): consumable sheet gear drops from defeats; permanent sheet gear comes from missions/camp finds. */
  var DROPS = { mummy: 'dressing-spray', imp: 'emp', wraith: 'cryostasis', stalker: 'bug', wolf: 'scent', golem: 'holowall', spitter: 'dressing-spray', scorpion: 'emp', skeleton: 'dressing-spray',
    direwolf: 'scent', lavahound: 'emp', coyote: 'scent', boar: 'dressing-spray', bonehound: 'bug', shade: 'cryostasis', shadow_wraith: 'cryostasis', magmagolem: 'holowall', gate_guardian: 'holowall', mugger: 'emp', cultist: 'bug',
    crab: 'dressing-spray', gull: 'scent', drone: 'emp' };   // existing gadget ids only
  /* WEAPON IDENTITY (owner 2026-11-28): every mob type fights with a visible weapon/attack identity.
     Melee identities land through the existing strike path; ranged identities (spitter venom, wraith void bolt)
     launch a visible projectile and damage on arrival. Golem is the boss-tier threat (boss nameplate). */
  var WEAPONS = { mummy: 'grab-claws', imp: 'fire-claws', wraith: 'void-bolt', stalker: 'pounce-claws', wolf: 'bite', golem: 'rock-fists', spitter: 'venom-spit', scorpion: 'stinger', skeleton: 'sword-shield',
    direwolf: 'dire-bite', lavahound: 'ember-bite', coyote: 'bite', boar: 'tusk-charge', bonehound: 'bone-bite', shade: 'shade-bolt', shadow_wraith: 'void-bolt', magmagolem: 'magma-fists', gate_guardian: 'gate-fists', mugger: 'shiv', cultist: 'ritual-bolt',
    crab: 'claw-snap', gull: 'swoop-peck', drone: 'zap-bolt' };
  TYPES.wraith.ranged = 20; TYPES.wraith.hover = true; TYPES.wraith.opacity = 0.6;   // void bolt at range instead of a plain melee touch (windup 0.7 in the TYPES literal); lane8-refill: 0.72->0.6 so the body reads frost-ghost translucent, not solid grey
  var BOSS = { golem: true, direwolf: true, shadow_wraith: true, magmagolem: true, gate_guardian: true };   // roster boss flags (direwolf/magmagolem/gate_guardian) + shadow_wraith wraith-boss tier
  var CAMP_PICKUPS = ['dressing-spray', 'bug', 'alarm-sensor', 'cryostasis', 'emp', 'rope', 'cell-regen', 'holowall'];

  root.buildWorldMobs = function (o) {
    var THREE = o.THREE, scene = o.scene, hAt = o.heightAt, T = o.terrainMeta || {}, GRID = T.grid_r_m || 1600, WL = (T.water_level_m != null ? T.water_level_m : 0);
    var group = new THREE.Group(); group.name = 'world-mobs'; scene.add(group);
    var listeners = {}, camps = [], pickups = [], decoy = null, st = { kills: 0, spawned: 0, hits: 0, pickups: 0 };
    /* ONE SKELETON (owner 2026-12-03): when the host supplies characterModel, a skeleton never
       shows the procedural body — it stays hidden until the rigged swap lands, and skeletons
       spawned after the load wire immediately. Two skeleton looks on screen is a defect. */
    var charWire = null;
    function hideProceduralBody(m) { var pr = m.g.userData.parts; if (pr && pr.inner) pr.inner.children.forEach(function (ch) { if (ch !== pr.tele) ch.visible = false; }); m.awaitRig = true; }
    function maybeWireChar(m) { if (m.kind !== 'skeleton' || !o.characterModel) return; if (charWire) charWire(m); else hideProceduralBody(m); }
    function emit(e, a) { (listeners[e] || []).forEach(function (f) { try { f(a); } catch (x) { } }); }
    function wet(x, z) { return (hAt(x, z) < (WL + 0.8) * U) || (o.isWater && o.isWater(x, z)); }

    // ---- shared geometry / materials (tiny, flat-shaded; no lights) ----
    var stripeTex = (function () { if (typeof document === 'undefined') return null; var c = document.createElement('canvas'); c.width = 64; c.height = 128; var x = c.getContext('2d'); x.fillStyle = '#d9c9a0'; x.fillRect(0, 0, 64, 128);
      for (var i = 0; i < 18; i++) { x.fillStyle = i % 2 ? 'rgba(120,98,60,.55)' : 'rgba(250,240,210,.4)'; x.save(); x.translate(0, i * 7); x.rotate(0.18); x.fillRect(-20, 0, 120, 4); x.restore(); }
      var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
    var sacredTeleTexSet = (function () {
      try {
        if (typeof document === 'undefined' || !THREE.CanvasTexture) return null;
        var cx = 128, cy = 128;
        function circle(x, px, py, r, w, a) { x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.lineWidth = w; x.strokeStyle = 'rgba(255,255,255,' + a + ')'; x.stroke(); }
        function arc(x, px, py, r, a0, a1, w, a) { x.beginPath(); x.arc(px, py, r, a0, a1); x.lineWidth = w; x.strokeStyle = 'rgba(255,255,255,' + a + ')'; x.stroke(); }
        function poly(x, n, r, step, w, a, rot) { x.beginPath(); for (var i = 0; i <= n; i++) { var j = (i * step) % n, ang = (rot || -Math.PI / 2) + (j / n) * Math.PI * 2, px = cx + Math.cos(ang) * r, py = cy + Math.sin(ang) * r; if (i === 0) x.moveTo(px, py); else x.lineTo(px, py); } x.lineWidth = w; x.strokeStyle = 'rgba(255,255,255,' + a + ')'; x.stroke(); }
        function node(x, px, py, r, a) { x.fillStyle = 'rgba(255,255,255,' + a + ')'; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); if (x.fill) x.fill(); }
        function base(x, fillA) {
          x.fillStyle = 'rgba(255,255,255,' + fillA + ')'; x.beginPath(); x.arc(cx, cy, 122, 0, Math.PI * 2); if (x.fill) x.fill();
          circle(x, cx, cy, 120, 14, 1); circle(x, cx, cy, 94, 8, 0.9); circle(x, cx, cy, 60, 7, 0.82); circle(x, cx, cy, 31, 6, 0.94);
          circle(x, cx, cy, 42, 6, 0.8);
          for (var i = 0; i < 6; i++) { var a = (i / 6) * Math.PI * 2; circle(x, cx + Math.cos(a) * 42, cy + Math.sin(a) * 42, 42, 4.4, 0.68); }
          poly(x, 6, 88, 2, 6, 0.9); poly(x, 8, 104, 3, 4.4, 0.7); node(x, cx, cy, 8, 0.98);
        }
        function make(draw) {
          var c = document.createElement('canvas'); c.width = 256; c.height = 256;
          var x = c.getContext && c.getContext('2d');
          if (!x || !x.arc || !x.beginPath || !x.moveTo || !x.lineTo || !x.stroke) return null;
          draw(x); var t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
        }
        var circleTex = make(function (x) { base(x, 0.14); circle(x, cx, cy, 108, 4, 0.55); });
        var arcTex = make(function (x) {
          base(x, 0.07);
          var a0 = Math.PI / 2 - 0.62, a1 = Math.PI / 2 + 0.62;
          x.fillStyle = 'rgba(255,255,255,0.20)'; x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, 122, a0, a1); if (x.closePath) x.closePath(); if (x.fill) x.fill();
          arc(x, cx, cy, 122, a0, a1, 13, 1); arc(x, cx, cy, 94, a0, a1, 8, 0.92); arc(x, cx, cy, 64, a0, a1, 7, 0.84);
          x.lineWidth = 7; x.strokeStyle = 'rgba(255,255,255,0.92)'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a0) * 122, cy + Math.sin(a0) * 122); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a1) * 122, cy + Math.sin(a1) * 122); x.stroke();
          node(x, cx, cy + 104, 8, 0.98); node(x, cx - 42, cy + 78, 5, 0.9); node(x, cx + 42, cy + 78, 5, 0.9);
        });
        var lineTex = make(function (x) {
          x.fillStyle = 'rgba(255,255,255,0.22)'; if (x.fillRect) x.fillRect(94, 92, 68, 160);
          x.lineWidth = 9; x.strokeStyle = 'rgba(255,255,255,0.97)'; x.beginPath(); x.moveTo(94, 92); x.lineTo(94, 252); x.moveTo(162, 92); x.lineTo(162, 252); x.stroke();
          circle(x, 128, 128, 36, 7, 0.95); circle(x, 128, 128, 20, 5, 0.9); circle(x, 128, 180, 29, 6, 0.94); circle(x, 128, 224, 21, 5, 0.97);
          x.lineWidth = 7; x.beginPath(); x.moveTo(106, 156); x.lineTo(128, 176); x.lineTo(150, 156); x.moveTo(108, 202); x.lineTo(128, 220); x.lineTo(148, 202); x.stroke(); node(x, 128, 248, 8, 1); node(x, 128, 128, 7, 1);
        });
        if (!circleTex) return null;
        return { circle: circleTex, arc: arcTex || circleTex, line: lineTex || circleTex };
      } catch (e) { return null; }
    })();
    var sacredTeleTex = sacredTeleTexSet && sacredTeleTexSet.circle;
    function combatProfileFor(kind) {
      var tp = TYPES[kind] || {};
      if (tp.ranged) return { shape: 'line', move: 'strafe', roll: 0.05, twist: -0.08, lean: 0.04 };
      if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') return { shape: 'circle', move: 'advance', roll: 0.03, twist: 0.05, lean: 0.02 };
      if (kind === 'boar') return { shape: 'circle', move: 'backstep', roll: -0.05, twist: 0.04, lean: 0.03 };
      if (kind === 'skeleton') return { shape: 'arc', move: 'circle', roll: 0.08, twist: -0.14, lean: 0.06 };
      if (kind === 'stalker') return { shape: 'arc', move: 'circle', roll: -0.12, twist: 0.1, lean: 0.07 };
      if (kind === 'mugger' || kind === 'scorpion' || kind === 'crab') return { shape: 'arc', move: kind === 'crab' ? 'strafe' : 'circle', roll: 0.08, twist: 0.1, lean: 0.05 };
      if (tp.pack) return { shape: 'arc', move: 'circle', roll: -0.07, twist: 0.12, lean: 0.05 };
      if (tp.hover) return { shape: 'line', move: 'strafe', roll: 0.1, twist: -0.06, lean: 0.03 };
      return { shape: 'circle', move: 'circle', roll: 0.05, twist: 0.06, lean: 0.03 };
    }
    function animCoverageFor(kind) {
      var tp = TYPES[kind] || {};
      return {
        kind: kind,
        weapon: WEAPONS[kind] || null,
        attack: 'windup-strike-recover',
        hit: 'eased-recoil',
        death: 'fall-settle',
        block: kind === 'skeleton' ? 'shield-guard' : kind === 'gate_guardian' ? 'gate-guard' : 'none',
        ranged: !!tp.ranged,
        timing: tp.windup != null || tp.strike != null || tp.recover != null ? 'explicit' : 'default'
      };
    }
    function contactPulseFor(sp, ca, contactHold) {
      if (!(sp >= 0)) return 0;
      if (sp < ca) return Math.max(0, 1 - (ca - sp) / 0.25);
      if (contactHold > 0) return 1;
      var tail = Math.max(0.25, 1 - ca);
      return Math.max(0.35, 1 - ((sp - ca) / tail) * 0.65);
    }
    function reactionFor(mob) {   // attacks/reactions 2026-12-05: host consumption of WorldCombatMoves.reactionReadFor — pose drives only, decided after hit() already applied damage; absent module keeps the legacy recoil
      var cm = root.WorldCombatMoves;
      if (!cm || !cm.reactionReadFor || !mob) return null;
      if (mob.dead) return mob.reactKilled ? cm.reactionReadFor({ applied: true, killed: true }, Math.min(1, Math.max(0, (mob.deadT || 0) / 0.7))) : null;
      if (!(mob.reactDur > 0) || !(mob.reactT < mob.reactDur)) return null;
      return cm.reactionReadFor({ applied: true, killed: false }, mob.reactT / mob.reactDur);
    }
    function telegraphStyleFor(mob) {
      var phase = mob && mob.phase, wp = mob && mob.state === 'windup' ? 1 - Math.max(0, mob.windup) / (mob.windupMax || 0.6) : 0;
      var sp = mob && mob.lunge > 0 ? 1 - Math.max(0, mob.lunge) / (mob.lungeMax || 0.18) : 0;
      var rp = mob && mob.lunge <= 0 && mob.recover > 0 ? 1 - Math.max(0, mob.recover) / (mob.recoverMax || 0.25) : 0;
      var ca = mob && mob.contactAt != null ? mob.contactAt : 0.6, uS = sp <= 0 ? 0 : Math.min(1, sp / ca);
      var eR = (rp < 0.5 ? 4 * rp * rp * rp : 1 - Math.pow(-2 * rp + 2, 3) / 2) + 0.08 * Math.sin(rp * Math.PI);
      var cPulse = phase === 'strike' ? contactPulseFor(sp, ca, mob && mob.contactHold) : 0;   // attacks/movesets 2026-12-03: crossed contact stays readable when a coarse frame steps past contactAt; timing unchanged
      var prof = combatProfileFor(mob && mob.kind), shape = prof.shape;
      if (mob && mob.dead) return { visible: false, phase: 'idle', pattern: 'sacred-geometry', shape: shape, color: 0xff3b3b, scale: 1.05, scaleX: 1.05, scaleZ: 1.05, opacity: 0, haloOpacity: 0, build: 0, cue: 0 };   // attacks/telegraphs 2026-12-05: a dead mob has no attack to telegraph — the style read invisible even if phase/timers were mid-swing at the kill
      var typeScale = (TYPES[mob && mob.kind] || {}).scale || 1, sizeK = 1 / (0.72 + 0.28 * typeScale);   // inner already carries type scale; compensate so boss telegraphs grow without swallowing the camp
      function shaped(scale, opacity, build, color, cue) {
        scale *= sizeK;
        var sx = shape === 'line' ? scale * 0.52 : shape === 'arc' ? scale * 1.08 : scale;
        var sz = shape === 'line' ? scale * 1.55 : shape === 'arc' ? scale * 1.18 : scale;
        return { visible: true, phase: phase, pattern: 'sacred-geometry', shape: shape, color: color, scale: scale, scaleX: sx, scaleZ: sz, opacity: opacity, haloOpacity: opacity * 0.38, build: build, cue: cue || 0 };
      }
      /* enemies-improve 2026-11-30: late-windup contact cue — past 70% build the halo converges onto
         the boundary ring so the strike frame reads at fight distance. Presentation only: the cue is
         derived from the existing windup progress; no timing/damage fields change. */
      if (phase === 'windup') return shaped(0.85 + wp * 1.05, Math.min(0.98, (0.52 + wp * 0.46) * Math.min(1, 0.3 + wp * 5)), wp, (mob && mob.atkKind === 'skull') ? 0x9a6bff : 0xff3b3b, wp >= 0.7 ? (wp - 0.7) / 0.3 : 0);   // art pass: skull windup telegraphs violet, distinct from melee red
      if (phase === 'strike') { var st = shaped(2.05 + (cPulse * 0.35 - 0.2) * uS * uS * uS, 0.96 + cPulse * 0.04, 1, 0xffd24a, 1); st.contactPulse = cPulse; return st; }
      if (phase === 'recover') return shaped(1.9 + (0.12 - rp * 0.45) * eR, 0.96 - 0.68 * eR, 1 - rp, 0xff8a3a, 0);
      return { visible: false, phase: phase || 'idle', pattern: 'sacred-geometry', shape: shape, color: 0xff3b3b, scale: 1.05, scaleX: 1.05, scaleZ: 1.05, opacity: 0, haloOpacity: 0, build: 0, cue: 0 };
    }
    var G = { body: new THREE.CapsuleGeometry(0.42, 1.0, 4, 10), head: new THREE.SphereGeometry(0.34, 10, 8), arm: new THREE.CapsuleGeometry(0.13, 0.7, 3, 6), eye: new THREE.SphereGeometry(0.07, 6, 5),
      horn: new THREE.ConeGeometry(0.1, 0.34, 6), cone: new THREE.ConeGeometry(0.6, 2.2, 10, 1, true), quad: new THREE.CapsuleGeometry(0.4, 1.3, 4, 8), ring: new THREE.RingGeometry(0.9, 1.1, 24), telePlane: new THREE.PlaneGeometry(3.6, 3.6), bar: new THREE.PlaneGeometry(1, 0.1) };
    G.leg = new THREE.CapsuleGeometry(0.13, 0.7, 3, 6); G.leg.translate(0, -0.48, 0);   // hip-pivot leg: origin at the hip, foot at -0.96
    var M = {}; Object.keys(TYPES).forEach(function (k) { var tp = TYPES[k]; M[k] = { skin: new THREE.MeshLambertMaterial(k === 'mummy' && stripeTex ? { map: stripeTex } : { color: tp.tint, transparent: (tp.opacity != null && tp.opacity < 1), opacity: tp.opacity != null ? tp.opacity : 1 }), eye: new THREE.MeshBasicMaterial({ color: tp.eye }) }; });   // all TYPES incl. skeleton (ORDER_ALL missed it: building the citadel guard threw and killed the whole mob build)
    var barBg = new THREE.MeshBasicMaterial({ color: 0x120a0a, depthTest: false, transparent: true, opacity: 0.8 }), barFg = new THREE.MeshBasicMaterial({ color: 0xff4a4a, depthTest: false });
    // shared detail kit (weapons/armor/details past the basic capsule look)
    var boneMat = new THREE.MeshLambertMaterial({ color: 0xe8e2d2 }), steelMat = new THREE.MeshLambertMaterial({ color: 0x9aa4ae }), darkMat = new THREE.MeshLambertMaterial({ color: 0x23262c }),
      goldMat = new THREE.MeshLambertMaterial({ color: 0xc9a24a }), rockMat = new THREE.MeshLambertMaterial({ color: 0x55504a }), woodMat = new THREE.MeshLambertMaterial({ color: 0x4a3826 }),
      venomMat = new THREE.MeshBasicMaterial({ color: 0x9dff3a }), fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a3a }), voidMat = new THREE.MeshBasicMaterial({ color: 0xb05cff }),
      creamMat = new THREE.MeshLambertMaterial({ color: 0xe8d8b0 }), greyMat = new THREE.MeshLambertMaterial({ color: 0x8a94a2 }), orangeMat = new THREE.MeshLambertMaterial({ color: 0xe8890c }), cyanMat = new THREE.MeshBasicMaterial({ color: 0x00e0ff });   // Tier B detail kit (crab underside, gull wings/beak, drone eye)
    var FLASH_WHITE = new THREE.Color(0xffffff), skullMarkMat = new THREE.MeshBasicMaterial({ color: 0x9a6bff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });   // art pass: rigged-body hit flash + skull landing marker
    var DG = { box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(0.5, 10, 8), cone: new THREE.ConeGeometry(0.5, 1, 7), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8), torus: new THREE.TorusGeometry(0.5, 0.08, 5, 14) };
    function dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = new THREE.Mesh(geo, mat); mm.position.set(x, y, z); mm.scale.set(sx || 1, sy || 1, sz || 1); mm.rotation.set(rx || 0, ry || 0, rz || 0); return mm; }
    // blob contact shadow: grounds every mob on the terrain (no shadow-map dependency); wraiths keep theirs on the ground while hovering
    // visual-anchor pass 2026-12-05: soft radial falloff texture replaces the hard-edged flat disc
    var shadowGeo = new THREE.CircleGeometry(0.95, 20); shadowGeo.rotateX(-Math.PI / 2);
    var shadowTex = (function () {
      var size = 64, data = new Uint8Array(size * size * 4);
      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
        var dx = (x / (size - 1)) * 2 - 1, dy = (y / (size - 1)) * 2 - 1;
        var d = Math.min(1, Math.hypot(dx, dy)), o = (y * size + x) * 4;
        data[o] = data[o + 1] = data[o + 2] = 0; data[o + 3] = Math.round(Math.pow(1 - d, 1.8) * 255);
      }
      var tex = new THREE.DataTexture(data, size, size); tex.needsUpdate = true; return tex;
    })();
    var shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, map: shadowTex, transparent: true, opacity: 0.42, depthWrite: false });
    var ringMat = new THREE.MeshBasicMaterial({ color: 0xe8c45c, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    var pickupGeo = new THREE.OctahedronGeometry(0.55, 0), pickupRingGeo = new THREE.RingGeometry(0.65, 0.85, 20);
    var pickupMat = new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.9, depthWrite: false });
    var pickupRingMat = new THREE.MeshBasicMaterial({ color: 0xe8c45c, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });

    /* PASS 15 detail layer (2026-11-28): distinct silhouettes + surface detail per type, plainest first.
       Shared DG geos + existing kit mats only — no new geometry/material allocations; every added mesh
       is recorded in parts.detail15 so the census can count the delta. Static dressing only: nothing here
       touches phase animation, weapon groups, timings, or balance. */
    function buildDetail15(kind, inner, parts, m) {
      var det = parts.detail15 = [];
      function D(parent, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); parent.add(mm); det.push(mm); return mm; }
      function I(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { return D(inner, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); }
      if (kind === 'mugger') {
        I(DG.torus, darkMat, 0, 2.18, 0.02, 0.62, 0.62, 0.62, 0.5, 0, 0);   // hood rim framing the face
        I(DG.box, darkMat, 0, 1.92, 0.3, 0.44, 0.14, 0.1);   // face mask band under the eyes
        [-1, 1].forEach(function (s) { I(DG.sph, darkMat, s * 0.52, 1.62, 0.02, 0.26, 0.18, 0.26); });   // shoulder pads
        I(DG.box, woodMat, 0, 1.32, 0.4, 0.14, 0.72, 0.06, 0, 0, 0.55);   // diagonal chest strap
        I(DG.torus, woodMat, 0, 0.98, 0, 0.86, 0.86, 0.86, Math.PI / 2, 0, 0);   // belt ring
        I(DG.box, goldMat, 0.14, 0.98, 0.42, 0.12, 0.1, 0.05);   // belt buckle
        I(DG.sph, woodMat, -0.3, 1.15, -0.42, 0.3, 0.36, 0.22);   // loot sack on the back
        [-1, 1].forEach(function (s) { I(DG.sph, darkMat, s * 0.27, 0.5, 0.14, 0.16, 0.14, 0.1); });   // knee pads (lane8-refill12: reseated on the widened stance)
        if (parts.sword) { D(parts.sword, DG.cone, steelMat, 0, -0.62, 0, 0.07, 0.18, 0.02, Math.PI, 0, 0); D(parts.sword, DG.box, goldMat, 0, -0.08, 0, 0.18, 0.04, 0.04); }   // shiv tip + guard: weapon reads at play distance
      } else if (kind === 'cultist') {
        I(DG.torus, goldMat, 0, 2.3, 0.02, 0.56, 0.56, 0.56, 0.45, 0, 0);   // gold hood trim
        [-1, 1].forEach(function (s) { I(DG.cone, darkMat, s * 0.5, 1.68, 0, 0.3, 0.34, 0.3, 0, 0, s * 0.35); });   // pointed shoulder mantle
        I(DG.sph, voidMat, 0, 1.28, 0.44, 0.12, 0.16, 0.06);   // sigil pendant under the ring
        I(DG.box, woodMat, -0.42, 1.02, 0.3, 0.2, 0.26, 0.08, 0, 0.3, 0);   // ritual book at the hip
        [-1, 1].forEach(function (s) { I(DG.torus, goldMat, s * 0.27, 0.42, 0, 0.52, 0.52, 0.52, Math.PI / 2, 0, 0); });   // robe hem trims split per leg (lane8-refill12: single hem ring bridged the robe gap, frame 49)
        [-1, 1].forEach(function (s) { I(DG.cone, darkMat, s * 0.3, 0.3, 0.1, 0.16, 0.4, 0.16, Math.PI, 0, s * 0.2); });   // tattered robe points
        if (parts.arm0) D(parts.arm0, DG.torus, goldMat, 0, -0.42, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0);   // sleeve cuff
        if (parts.arm1) D(parts.arm1, DG.torus, goldMat, 0, -0.42, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0);
        if (parts.sword) D(parts.sword, DG.cone, steelMat, 0, -0.6, 0, 0.07, 0.16, 0.02, Math.PI, 0, 0);   // dagger tip
      } else if (kind === 'mummy') {
        I(DG.torus, boneMat, 0, 2.14, 0.02, 0.6, 0.6, 0.6, 0.35, 0, 0);   // head wrap band
        I(DG.torus, boneMat, 0, 1.94, 0.05, 0.58, 0.58, 0.58, -0.3, 0, 0);   // jaw wrap band
        I(DG.box, boneMat, 0.3, 1.62, 0.36, 0.1, 0.5, 0.04, 0.15, 0, 0.3);   // loose hanging wrap strip
        I(DG.box, boneMat, -0.34, 0.78, 0.34, 0.1, 0.44, 0.04, -0.1, 0, -0.35);   // trailing wrap strip at the hip
        [-1, 1].forEach(function (s) { I(DG.sph, boneMat, s * 0.5, 1.66, 0.02, 0.24, 0.18, 0.24); });   // wrapped shoulders
        [-1, 1].forEach(function (s) { I(DG.box, goldMat, s * 0.2, 1.52, 0.4, 0.22, 0.08, 0.05, 0, 0, s * 0.4); });   // scarab wing plates flanking the chest gem
        if (parts.arm0) D(parts.arm0, DG.torus, goldMat, 0, -0.3, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0);   // gold armlet
        if (parts.arm1) D(parts.arm1, DG.torus, boneMat, 0, -0.34, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0);   // arm wrap band
      } else if (kind === 'skeleton') {
        [-0.13, 0.13].forEach(function (x) { I(DG.sph, darkMat, x, 2.06, 0.26, 0.13, 0.13, 0.08); });   // dark eye sockets behind the glow eyes
        for (var th = -1; th <= 1; th++) I(DG.box, boneMat, th * 0.09, 1.8, 0.28, 0.05, 0.09, 0.04);   // teeth row on the jaw
        I(DG.cyl, boneMat, 0, 1.68, -0.02, 0.1, 0.16, 0.1);   // neck vertebra
        I(DG.torus, boneMat, 0, 1.02, 0.02, 0.8, 0.8, 0.5, 0.3, 0, 0);   // fourth rib / pelvis ring
        [-1, 1].forEach(function (s) { I(DG.sph, boneMat, s * 0.2, 0.5, 0.1, 0.13, 0.13, 0.13); });   // knee joints
        if (parts.sword) { D(parts.sword, DG.box, darkMat, 0, -0.55, 0.02, 0.04, 0.9, 0.01); D(parts.sword, DG.sph, goldMat, 0, 0.26, 0, 0.09, 0.09, 0.09); }   // blade fuller + pommel
        if (parts.arm1) { D(parts.arm1, DG.torus, goldMat, 0, -0.45, 0.19, 0.62, 0.62, 0.62); D(parts.arm1, DG.box, steelMat, 0, -0.45, 0.18, 0.08, 0.7, 0.03); }   // shield rim + spine brace
      } else if (kind === 'imp') {
        [-1, 1].forEach(function (s) { I(DG.cone, m.skin, s * 0.36, 2.1, -0.02, 0.1, 0.3, 0.06, 0, 0, s * -1.2); });   // pointed ears
        I(DG.box, creamMat, 0, 1.02, 0.36, 0.46, 0.58, 0.12, 0.08, 0, 0);   // pale belly plate
        I(DG.box, fireMat, 0.02, 1.1, 0.43, 0.05, 0.24, 0.02, 0, 0, 0.25);   // ember crack on the belly
        for (var bs = 0; bs < 3; bs++) I(DG.cone, darkMat, 0, 1.7 - bs * 0.3, -0.42, 0.09, 0.24, 0.09, -0.4, 0, 0);   // back spikes
        [-1, 1].forEach(function (s) { I(DG.box, darkMat, s * 0.55, 1.78, -0.32, 0.06, 0.5, 0.03, 0.5, 0, s * 0.7); });   // wing finger struts
        I(DG.cone, fireMat, 0, 0.32, -0.82, 0.1, 0.24, 0.06, 2.4, 0, 0);   // tail spade tip
        [-1, 1].forEach(function (s) { I(DG.cone, boneMat, s * 0.2, 0.06, 0.16, 0.05, 0.14, 0.05, Math.PI / 2.2, 0, 0); });   // toe claws
      } else if (kind === 'shade' || kind === 'shadow_wraith' || kind === 'wraith') {
        [-1, 1].forEach(function (s) { I(DG.cone, m.skin, s * 0.42, 2.3, -0.1, 0.16, 0.5, 0.16, Math.PI, 0, s * 0.3); });   // shoulder wisps
        I(DG.torus, voidMat, 0, 2.62, 0.12, 0.34, 0.34, 0.34, 0.3, 0, 0);   // throat sigil ring
        [-1, 1].forEach(function (s) { I(DG.cone, voidMat, s * 0.55, 1.72, 0.3, 0.07, 0.26, 0.07, Math.PI, 0, 0); });   // claw fingers under the arms
      } else if (kind === 'wolf' || kind === 'direwolf' || kind === 'lavahound' || kind === 'coyote' || kind === 'bonehound') {
        var ruffMat = kind === 'lavahound' ? fireMat : kind === 'bonehound' ? boneMat : darkMat;
        [-1, 1].forEach(function (s) { I(DG.cone, ruffMat, s * 0.3, 1.15, 0.55, 0.14, 0.36, 0.14, 0.4, 0, s * 0.5); });   // cheek ruff tufts
        I(DG.cone, ruffMat, 0, 1.3, 0.45, 0.16, 0.3, 0.16, -0.3, 0, 0);   // neck ruff spike
        [-0.32, 0.32].forEach(function (x) { I(DG.cone, boneMat, x, 0.08, 0.72, 0.05, 0.14, 0.05, Math.PI / 2.2, 0, 0); });   // front paw claws
        I(DG.box, darkMat, 0, 1.02, 1.52, 0.16, 0.1, 0.08);   // nose
        if (kind === 'bonehound') for (var vb = 0; vb < 3; vb++) I(DG.sph, boneMat, 0, 1.28, 0.3 - vb * 0.35, 0.12, 0.12, 0.12);   // spine vertebrae
        if (kind === 'lavahound') I(DG.cone, fireMat, 0, 1.38, -0.1, 0.1, 0.26, 0.1, -0.3, 0, 0);   // ember spine spike
      } else if (kind === 'boar') {
        [-1, 1].forEach(function (s) { I(DG.sph, darkMat, s * 0.34, 0.95, 1.05, 0.18, 0.22, 0.14); });   // cheek plates
        I(DG.box, darkMat, 0, 1.18, 0.9, 0.4, 0.12, 0.3);   // brow plate
        [-0.32, 0.32].forEach(function (x) { I(DG.box, darkMat, x, 0.06, 0.66, 0.14, 0.08, 0.18); });   // front hooves
      } else if (kind === 'stalker') {
        [-1, 1].forEach(function (s) { I(DG.cone, darkMat, s * 0.2, 1.45, 0.85, 0.09, 0.26, 0.09, -0.2, 0, s * -0.3); });   // ear tufts
        I(DG.box, m.skin, 0, 0.88, 1.28, 0.3, 0.16, 0.3);   // jaw block
        [-0.07, 0.07].forEach(function (x) { I(DG.cone, boneMat, x, 0.78, 1.42, 0.045, 0.14, 0.045, Math.PI, 0, 0); });   // fangs
        I(DG.cone, darkMat, 0, 0.85, -1.62, 0.1, 0.3, 0.1, 2.2, 0, 0);   // tail tuft
      } else if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') {
        var crysMat = kind === 'golem' ? fireMat : kind === 'magmagolem' ? fireMat : voidMat;
        [-1, 1].forEach(function (s) { I(DG.box, rockMat, s * 0.34, 0.55, 0.3, 0.24, 0.3, 0.12); });   // knee plates (lane8-refill12: reseated on the widened golem stance)
        [-1, 1].forEach(function (s) { I(DG.cone, crysMat, s * 0.35, 1.95, -0.3, 0.11, 0.34, 0.11, -0.35, 0, s * 0.2); });   // back crystals
        I(DG.box, rockMat, 0, 0.95, 0.4, 0.5, 0.14, 0.1);   // waist plate
        if (parts.arm0) D(parts.arm0, DG.torus, rockMat, 0, -0.4, 0, 0.34, 0.34, 0.34, Math.PI / 2, 0, 0);   // forearm band
        if (parts.arm1) D(parts.arm1, DG.torus, rockMat, 0, -0.4, 0, 0.34, 0.34, 0.34, Math.PI / 2, 0, 0);
      } else if (kind === 'spitter') {
        for (var sk2 = 0; sk2 < 3; sk2++) I(DG.cone, darkMat, 0, 1.72 - sk2 * 0.26, -0.42, 0.09, 0.22, 0.09, -0.4, 0, 0);   // back spikes
        I(DG.sph, venomMat, 0, 1.15, 0.38, 0.3, 0.36, 0.16);   // throat venom gland
        [-1, 1].forEach(function (s) { I(DG.cone, m.skin, s * 0.3, 2.12, 0.05, 0.08, 0.24, 0.08, -0.2, 0, s * -0.3); });   // head horns
      } else if (kind === 'scorpion') {
        for (var bp = 0; bp < 3; bp++) I(DG.box, darkMat, 0, 0.82, 0.45 - bp * 0.4, 0.7 - bp * 0.08, 0.08, 0.3);   // back armor plates
        [-1, 1].forEach(function (s) { I(DG.cyl, m.skin, s * 0.55, 0.3, 0.3, 0.07, 0.5, 0.07, 0, 0, s * 0.8); });   // front leg segments
        [-0.1, 0.1].forEach(function (x) { I(DG.cone, boneMat, x, 0.5, 1.35, 0.04, 0.14, 0.04, Math.PI / 2, 0, 0); });   // mouth fangs
      } else if (kind === 'crab') {
        [-1, 1].forEach(function (s) { I(DG.sph, creamMat, s * 0.5, 0.62, 0.72, 0.12, 0.1, 0.08); });   // mouth-corner plates
        I(DG.cone, darkMat, 0, 0.95, 0.1, 0.1, 0.2, 0.1, -0.3, 0, 0);   // crown spike
      } else if (kind === 'gull') {
        I(DG.cone, greyMat, 0, 1.86, 0.55, 0.09, 0.22, 0.09, -0.3, 0, 0);   // head crest feather
        I(DG.box, darkMat, 0, 1.2, -0.9, 0.3, 0.04, 0.08);   // tail bar
      } else if (kind === 'drone') {
        [-1, 1].forEach(function (s) { I(DG.sph, cyanMat, s * 0.62, 1.05, -0.3, 0.07, 0.07, 0.07); });   // rear status lights
        I(DG.box, steelMat, 0, 1.85, -0.25, 0.3, 0.06, 0.2);   // top access panel
      }
    }

    /* DETAIL R2 (2026-11-28): layered slice-stack dressing on top of pass15 — thin stacked slices
       (wrap bands, fur ridges, shell plates, robe layers) built in our own code from the shared DG
       geos + kit mats only, so the geo/mat census is unchanged. Static dressing only: no phase
       animation, timing, balance, or weapon-group changes. Recorded in parts.detailR2. */
    function buildDetailR2(kind, inner, parts, m) {
      var det = parts.detailR2 = [];
      function D(parent, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); parent.add(mm); det.push(mm); return mm; }
      function I(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { return D(inner, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); }
      // slice stack: n thin boxes rising from (x,y,z), each shrinking by `shrink` — the layered read
      function stack(mat, x, y, z, n, w, h, d, dy, shrink, rx, rz) { for (var i = 0; i < n; i++) { var k = 1 - i * (shrink || 0.08); I(DG.box, mat, x, y + i * dy, z, w * k, h, d * k, rx || 0, 0, rz || 0); } }
      if (kind === 'mummy') {
        stack(boneMat, 0, 0.72, 0.3, 5, 0.66, 0.07, 0.2, 0.19, 0.05, 0, 0.06);   // torso wrap slices
        stack(boneMat, 0, 2.02, 0.16, 3, 0.44, 0.06, 0.3, 0.11, 0.1);   // head wrap slices
        stack(goldMat, 0, 1.66, 0.34, 2, 0.4, 0.05, 0.08, 0.09, 0.12);   // gold collar slices
        [parts.leg0, parts.leg1].forEach(function (l) { if (!l) return; D(l, DG.torus, boneMat, 0, -0.41, 0.05, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0); D(l, DG.torus, boneMat, 0, -0.58, 0.05, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0); });   // leg wrap rings (lane8-refill6: parented to the legs so they ride the swing and the widened stance — static rings sat inside the skirt stack)
      } else if (kind === 'imp') {
        [-1, 1].forEach(function (s) { for (var wl = 0; wl < 3; wl++) I(DG.cone, darkMat, s * (0.5 + wl * 0.1), 1.7 + wl * 0.12, -0.34 - wl * 0.05, 0.42 - wl * 0.08, 0.8 - wl * 0.14, 0.05, 0.5, 0, s * 0.7); });   // layered wing membranes
        [-1, 1].forEach(function (s) { I(DG.torus, darkMat, s * 0.2, 2.3, 0, 0.16, 0.16, 0.16, Math.PI / 2, 0, s * 0.35); I(DG.torus, darkMat, s * 0.23, 2.4, 0, 0.13, 0.13, 0.13, Math.PI / 2, 0, s * 0.35); });   // horn ridge rings
        I(DG.torus, m.skin, 0, 0.62, -0.62, 0.14, 0.14, 0.14, 0.4, 0, 0); I(DG.torus, m.skin, 0, 0.5, -0.72, 0.12, 0.12, 0.12, 0.4, 0, 0);   // tail slice rings
        stack(creamMat, 0, 0.8, 0.38, 3, 0.4, 0.05, 0.08, 0.16, 0.1);   // belly slice lines
      } else if (kind === 'wraith' || kind === 'shade' || kind === 'shadow_wraith') {
        for (var sk3 = 0; sk3 < 4; sk3++) I(DG.cone, m.skin, 0, 0.95 - sk3 * 0.22, 0, 0.62 - sk3 * 0.07, 0.3, 0.62 - sk3 * 0.07, Math.PI, 0, 0);   // layered skirt slices
        [-1, 1].forEach(function (s) { I(DG.cone, m.skin, s * 0.45, 2.15, -0.08, 0.18, 0.4, 0.18, Math.PI, 0, s * 0.25); I(DG.cone, voidMat, s * 0.5, 1.95, -0.05, 0.1, 0.3, 0.1, Math.PI, 0, s * 0.2); });   // shoulder slice layers
        if (kind === 'shadow_wraith') stack(voidMat, 0, 3.3, 0.02, 3, 0.5, 0.05, 0.14, 0.1, 0.15);   // crown slice stack
        if (kind === 'wraith') I(DG.torus, voidMat, 0, 2.95, 0.1, 0.4, 0.4, 0.4, 0.25, 0, 0);   // hood sigil ring
      } else if (kind === 'stalker') {
        stack(darkMat, 0, 1.32, 0.35, 5, 0.3, 0.06, 0.16, 0.02, 0.04, 0, 0);   // back fur ridge slices (stepped along the spine below)
        for (var fr = 0; fr < 4; fr++) I(DG.box, darkMat, 0, 1.3 - fr * 0.04, 0.2 - fr * 0.32, 0.28 - fr * 0.03, 0.06, 0.14, -0.2, 0, 0);   // spine fur slices
        stack(m.skin, 0, 0.72, 0.95, 3, 0.34, 0.05, 0.12, 0.13, 0.12);   // chest ruff slices
        I(DG.torus, darkMat, 0, 0.95, -1.3, 0.13, 0.13, 0.13, 0.5, 0, 0); I(DG.torus, darkMat, 0, 0.85, -1.45, 0.11, 0.11, 0.11, 0.5, 0, 0);   // tail slice rings
      } else if (kind === 'wolf' || kind === 'direwolf' || kind === 'lavahound' || kind === 'coyote' || kind === 'bonehound') {
        var furMat = kind === 'lavahound' ? darkMat : kind === 'bonehound' ? boneMat : darkMat;
        for (var fs = 0; fs < 5; fs++) I(DG.box, furMat, 0, 1.26 - fs * 0.03, 0.55 - fs * 0.3, 0.34 - fs * 0.03, 0.06, 0.16, -0.15, 0, 0);   // spine fur slice stack
        stack(furMat, 0, 0.78, 0.85, 3, 0.36, 0.05, 0.14, 0.14, 0.12);   // chest ruff slices
        [-1, 1].forEach(function (s) { I(DG.box, furMat, s * 0.3, 0.55, 0.6, 0.08, 0.3, 0.2, 0, 0, s * 0.15); });   // foreleg fur slices
        if (kind === 'lavahound') for (var es = 0; es < 3; es++) I(DG.box, fireMat, 0, 1.2 - es * 0.05, 0.3 - es * 0.35, 0.07, 0.04, 0.3, 0, 0, 0.2);   // ember seam slices
        if (kind === 'bonehound') for (var bs2 = 0; bs2 < 3; bs2++) I(DG.torus, boneMat, 0, 0.9, 0.62 - bs2 * 0.3, 0.8, 0.8, 0.46, 0, 0, 0);   // extra rib slice rings
        if (kind === 'direwolf') stack(darkMat, 0, 1.18, 0.5, 4, 0.56, 0.06, 0.5, 0.09, 0.1);   // mane slice layers
        if (kind === 'coyote') [-1, 1].forEach(function (s) { I(DG.cone, creamMat, s * 0.16, 1.42, 0.97, 0.07, 0.2, 0.05, 0, 0, s * -0.15); });   // inner-ear slices
      } else if (kind === 'boar') {
        for (var bl = 0; bl < 4; bl++) I(DG.box, darkMat, 0, 1.28 - bl * 0.03, 0.5 - bl * 0.3, 0.3 - bl * 0.03, 0.06, 0.15, -0.2, 0, 0);   // bristle slice layers
        [-1, 1].forEach(function (s) { I(DG.torus, boneMat, s * 0.2, 0.9, 1.42, 0.1, 0.1, 0.1, 0.5, 0, s * 0.3); });   // tusk base bands
        stack(darkMat, 0, 0.95, 0.55, 3, 0.6, 0.05, 0.3, 0.12, 0.08);   // shoulder slice plates
      } else if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') {
        var seamMat = kind === 'gate_guardian' ? voidMat : fireMat;
        stack(rockMat, 0, 0.85, 0.4, 4, 0.72, 0.07, 0.1, 0.2, 0.06);   // chest slice plates
        [-1, 1].forEach(function (s) { for (var sl = 0; sl < 3; sl++) I(DG.box, rockMat, s * 0.62, 1.9 - sl * 0.13, 0, 0.42 - sl * 0.06, 0.08, 0.46, 0, 0, s * 0.12); });   // shoulder slice stacks
        for (var sm = 0; sm < 3; sm++) I(DG.box, seamMat, -0.15 + sm * 0.16, 1.15, 0.46, 0.05, 0.4, 0.02, 0, 0, 0.25 - sm * 0.2);   // glowing seam slices
        if (kind === 'gate_guardian') stack(rockMat, 0, 2.3, 0.12, 3, 0.5, 0.06, 0.2, 0.11, 0.14);   // crown slice stack
        if (kind === 'magmagolem') I(DG.torus, fireMat, 0, 1.32, 0.46, 0.2, 0.2, 0.2);   // molten core ring
      } else if (kind === 'spitter') {
        for (var sr = 0; sr < 3; sr++) I(DG.torus, venomMat, 0, 1.3 + sr * 0.18, 0.34, 0.3 - sr * 0.04, 0.3 - sr * 0.04, 0.3 - sr * 0.04, 0.5, 0, 0);   // throat sac slice rings
        stack(m.skin, 0, 1.0, -0.35, 3, 0.5, 0.06, 0.3, 0.18, 0.1);   // back plate slices
        [-1, 1].forEach(function (s) { I(DG.sph, venomMat, s * 0.42, 1.6, 0.1, 0.1, 0.12, 0.1); });   // cheek glands
      } else if (kind === 'scorpion') {
        stack(m.skin, 0, 0.62, 0.3, 4, 0.95, 0.06, 0.55, 0.11, 0.09);   // shell slice stack
        [-1, 1].forEach(function (s) { I(DG.box, darkMat, s * 0.55, 0.62, 1.05, 0.24, 0.06, 0.3); I(DG.box, darkMat, s * 0.55, 0.72, 1.0, 0.2, 0.05, 0.24); });   // claw slice ridges
        I(DG.torus, m.skin, 0, 1.1, -1.02, 0.22, 0.22, 0.22, 0.4, 0, 0); I(DG.torus, m.skin, 0, 1.42, -1.08, 0.18, 0.18, 0.18, 0.4, 0, 0);   // tail segment slices
      } else if (kind === 'skeleton') {
        for (var rs = 0; rs < 3; rs++) I(DG.torus, boneMat, 0, 1.62 - rs * 0.2, 0.04, 0.94 - rs * 0.05, 0.94 - rs * 0.05, 0.56, 0.3, 0, 0);   // rib slice stack
        stack(voidMat, 0, 2.42, -0.06, 3, 0.16, 0.05, 0.2, 0.1, 0.1, -0.3, 0);   // plume crest slices
        if (parts.arm1) { D(parts.arm1, DG.torus, steelMat, 0, -0.45, 0.22, 0.4, 0.4, 0.4); D(parts.arm1, DG.torus, goldMat, 0, -0.45, 0.24, 0.22, 0.22, 0.22); }   // shield slice rings
        [-1, 1].forEach(function (s) { I(DG.torus, boneMat, s * 0.27, 0.72, 0.06, 0.24, 0.24, 0.24, Math.PI / 2, 0, 0); });   // shin bone rings (lane8: seated on the widened leg stance)
      } else if (kind === 'mugger') {
        stack(darkMat, 0, 2.18, -0.04, 3, 0.5, 0.06, 0.44, 0.1, 0.12, 0.15, 0);   // hood slice layers
        stack(woodMat, 0, 1.12, 0.42, 3, 0.12, 0.05, 0.05, 0.14, 0.06, 0, 0.5);   // strap slices
        [-1, 1].forEach(function (s) { I(DG.box, darkMat, s * 0.2, 0.14, 0.12, 0.16, 0.12, 0.24); });   // boot slices
        I(DG.box, steelMat, -0.3, 1.02, 0.44, 0.1, 0.14, 0.04);   // belt knife sheath
      } else if (kind === 'cultist') {
        stack(m.skin, 0, 0.28, 0, 4, 0.62, 0.07, 0.62, 0.16, 0.1);   // robe slice stack
        stack(darkMat, 0, 2.3, -0.03, 3, 0.44, 0.06, 0.4, 0.11, 0.12, 0.12, 0);   // hood slice layers
        stack(voidMat, 0, 1.3, 0.42, 3, 0.24, 0.04, 0.05, 0.1, 0.14);   // sigil slice stack
        [-1, 1].forEach(function (s) { I(DG.box, goldMat, s * 0.34, 0.62, 0.3, 0.06, 0.3, 0.04, 0, 0, s * 0.2); });   // robe gold trim slices
      } else if (kind === 'crab') {
        stack(m.skin, 0, 0.72, 0.05, 4, 1.5, 0.06, 0.8, 0.09, 0.08);   // shell slice stack
        [-1, 1].forEach(function (s) { I(DG.box, darkMat, s * 0.88, 0.95, 0.85, 0.2, 0.05, 0.26); I(DG.box, darkMat, s * 0.9, 1.05, 0.82, 0.16, 0.04, 0.2); });   // claw slice ridges
        [-1, 1].forEach(function (s) { I(DG.torus, darkMat, s * 0.95, 0.45, 0.1, 0.14, 0.14, 0.14, 0, 0, s * 0.6); });   // leg slice bands
      } else if (kind === 'gull') {
        [-1, 1].forEach(function (s) { for (var wf = 0; wf < 4; wf++) I(DG.box, greyMat, s * (0.55 + wf * 0.24), 1.42 + wf * 0.015, -0.12 - wf * 0.09, 0.3, 0.03, 0.4 - wf * 0.04, 0, s * -0.22, 0); });   // wing feather slices
        stack(greyMat, 0, 0.95, 0.5, 3, 0.4, 0.04, 0.3, 0.11, 0.1);   // chest feather slices
        for (var tf = -1; tf <= 1; tf++) I(DG.box, greyMat, tf * 0.12, 1.22, -0.85, 0.1, 0.03, 0.26, 0.25, tf * 0.25, 0);   // tail slice fan
      } else if (kind === 'drone') {
        stack(darkMat, 0, 1.05, 0.05, 3, 0.66, 0.06, 0.56, 0.14, 0.08);   // chassis slice stack
        [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) { I(DG.torus, darkMat, p[0] * 0.78, 1.74, p[1] * 0.78, 0.6, 0.6, 0.6, Math.PI / 2, 0, 0); });   // rotor guard slice rings
        for (var vs = 0; vs < 3; vs++) I(DG.box, steelMat, -0.16 + vs * 0.16, 1.12, 0.42, 0.08, 0.1, 0.03);   // front vent slices
        I(DG.box, cyanMat, 0, 1.5, -0.45, 0.2, 0.05, 0.04);   // rear light bar
      }
    }

    /* DETAIL R3 (2026-11-28): silhouette-first major visual pass. R2 added surface slices; R3 adds
       the large readable forms those slices sit on — skeletal negative space, monumental golem
       architecture, layered manes/armor, broad wings/claws/crowns, and per-kind material accents.
       Built only from the shared DG geos + existing kit mats, so the geo/mat census is unchanged.
       Static dressing only: no TYPES, timing, balance, spawn, drop, lock-on, telegraph, or update /
       animation-envelope code is touched. Limb/head dressing is parented to the existing animated
       parts so it follows the established motion without changing that motion. */
    function buildDetailR3(kind, inner, parts, m) {
      var det = parts.detailR3 = [];
      function D(parent, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); parent.add(mm); det.push(mm); return mm; }
      function I(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { return D(inner, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); }
      function pair(fn) { [-1, 1].forEach(fn); }
      function stack(mat, x, y, z, n, w, h, d, dy, dz, shrink, rx, ry, rz) {
        for (var i = 0; i < n; i++) { var k = 1 - i * (shrink || 0); I(DG.box, mat, x, y + i * dy, z + i * (dz || 0), w * k, h, d * k, rx || 0, ry || 0, rz || 0); }
      }
      function limbBands(mat, accent, y0) {
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; D(a, DG.torus, mat, 0, y0 || -0.24, 0, 0.34, 0.34, 0.34, Math.PI / 2, 0, 0); D(a, DG.box, accent || mat, 0, (y0 || -0.24) - 0.24, 0.1, 0.22, 0.16, 0.08); });
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l) { if (!l) return; D(l, DG.torus, mat, 0, -0.34, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0); D(l, DG.torus, accent || mat, 0, -0.66, 0, 0.27, 0.27, 0.27, Math.PI / 2, 0, 0); });
      }
      function humanoidShell(shoulderMat, chestMat, accentMat, skirtMat) {
        pair(function (s) {
          I(DG.sph, shoulderMat, s * 0.64, 1.74, 0, 0.46, 0.32, 0.4);
          I(DG.box, shoulderMat, s * 0.68, 1.9, -0.02, 0.42, 0.1, 0.44, 0, 0, s * 0.14);
          I(DG.cone, accentMat, s * 0.72, 2.02, -0.08, 0.12, 0.3, 0.12, -0.25, 0, s * 0.25);
          I(DG.box, chestMat, s * 0.34, 1.18, 0.34, 0.3, 0.62, 0.1, 0.08, s * -0.12, s * 0.08);
        });
        stack(chestMat, 0, 0.82, 0.36, 5, 0.74, 0.075, 0.12, 0.17, 0, 0.045, 0, 0, 0);
        if (kind === 'mummy' || kind === 'imp' || kind === 'spitter' || kind === 'mugger' || kind === 'cultist') { [parts.leg0, parts.leg1].forEach(function (l, li) { if (!l) return; var s = li ? 1 : -1; for (var wp = 0; wp < 4; wp++) D(l, DG.box, skirtMat || chestMat, s * 0.02, -0.16 - wp * 0.16, 0.08, 0.36 - wp * 0.02, 0.1, 0.46, -0.05, 0, s * (wp % 2 ? -0.08 : 0.08)); }); }   // lane8-refill6: mummy two-panel leg read — wrap panels parented to each leg replace the static banded skirt stack (frame 27: stack ended in one foot nub, two legs never read); panels swing apart with the gait and keep a centre gap on the widened stance. lane8-refill11: imp/spitter get the same leg-parented panels (frames 39/40: static skirt stack + single foot nub, two legs never read at close range). lane8-refill12: mugger/cultist get the same panels (frames 50b/49: static stack/robe column + single foot mass, two legs never read at close range)
        else { stack(skirtMat || chestMat, -0.26, 0.38, 0.08, 4, 0.4, 0.08, 0.52, 0.14, 0, -0.05, 0, 0, 0.06); stack(skirtMat || chestMat, 0.26, 0.38, 0.08, 4, 0.4, 0.08, 0.52, 0.14, 0, -0.05, 0, 0, -0.06); }   // lane8: two skirt panels with a centre gap — the single stack merged both legs into one spike at fight distance
        stack(shoulderMat, 0, 0.72, -0.38, 4, 0.72, 0.08, 0.12, 0.2, 0, 0.06, 0, 0, 0);
        I(DG.box, accentMat, 0, 1.34, 0.44, 0.12, 0.5, 0.05, 0, 0, 0.18);
        limbBands(shoulderMat, accentMat, -0.22);
      }
      function golemShell(coreMat, crownKind) {
        if (parts.body) parts.body.scale.set(1.3, 0.72, 1.14);   // lane8-refill12: capsule core ends at the pelvis (frames 45-47: full-height capsule swallowed both legs into one column ending in a single foot; shortened core + widened stance below let the leg pillars read)
        if (parts.head) parts.head.scale.setScalar(1.08);
        pair(function (s) {
          for (var i = 0; i < 4; i++) I(DG.box, rockMat, s * (0.78 + i * 0.035), 1.66 + i * 0.13, -0.02, 0.58 - i * 0.07, 0.11, 0.58 - i * 0.04, 0, s * i * 0.08, s * (0.1 + i * 0.05));
          I(DG.sph, rockMat, s * 0.82, 1.58, 0.08, 0.5, 0.42, 0.48);
          I(DG.cone, coreMat, s * 0.86, 2.12, -0.24, 0.14, 0.42, 0.14, -0.35, 0, s * 0.3);
          I(DG.box, darkMat, s * 0.42, 0.72, 0.34, 0.28, 0.36, 0.12, 0.1, s * -0.1, s * 0.08);
        });
        stack(rockMat, 0, 0.78, 0.42, 5, 0.9, 0.09, 0.14, 0.18, 0, 0.05, 0, 0, 0);
        stack(darkMat, 0, 0.62, -0.42, 4, 0.86, 0.09, 0.14, 0.2, 0, 0.05, 0, 0, 0);
        I(DG.sph, coreMat, 0, 1.28, 0.52, 0.2, 0.26, 0.08);
        I(DG.torus, coreMat, 0, 1.28, 0.5, 0.31, 0.31, 0.31, 0, 0, 0);
        I(DG.sph, darkMat, 0, 1.28, 0.56, 0.11, 0.15, 0.04);
        for (var sm = 0; sm < 5; sm++) I(DG.box, coreMat, -0.28 + sm * 0.14, 1.02 + (sm % 2) * 0.18, 0.51, 0.045, 0.34, 0.025, 0, 0, 0.35 - sm * 0.16);
        for (var bc = -2; bc <= 2; bc++) I(DG.cone, coreMat, bc * 0.18, 1.92 + Math.abs(bc) * -0.04, -0.42, 0.11, 0.36 - Math.abs(bc) * 0.04, 0.11, -0.4, 0, bc * 0.08);
        [parts.arm0, parts.arm1].forEach(function (a, ai) { if (!a) return; var s = ai ? 1 : -1; D(a, DG.box, rockMat, s * 0.08, -0.24, 0.08, 0.34, 0.2, 0.3, 0, 0, s * 0.12); D(a, DG.box, darkMat, 0, -0.48, 0.12, 0.38, 0.18, 0.3); for (var kn = -1; kn <= 1; kn++) D(a, DG.box, rockMat, kn * 0.13, -0.68, 0.12, 0.11, 0.16, 0.18); });
        [parts.leg0, parts.leg1].forEach(function (l, li) { if (!l) return; var s = li ? 1 : -1; D(l, DG.box, rockMat, s * 0.05, -0.34, 0.1, 0.3, 0.28, 0.24); D(l, DG.box, darkMat, 0, -0.68, 0.12, 0.32, 0.2, 0.26); });
        I(DG.box, rockMat, 0, 2.24, 0.24, 0.62, 0.13, 0.22);
        I(DG.box, darkMat, 0, 1.86, 0.3, 0.42, 0.12, 0.16);
        if (crownKind === 'gate') {
          pair(function (s) { I(DG.box, rockMat, s * 0.34, 2.52, 0.08, 0.16, 0.52, 0.22); I(DG.cone, voidMat, s * 0.34, 2.86, 0.08, 0.1, 0.24, 0.1); });
          I(DG.box, goldMat, 0, 2.78, 0.08, 0.84, 0.12, 0.24);
          for (var bar = -2; bar <= 2; bar++) I(DG.box, goldMat, bar * 0.13, 1.22, 0.56, 0.035, 0.62, 0.025);
        } else if (crownKind === 'magma') {
          pair(function (s) { I(DG.cone, rockMat, s * 0.3, 2.48, 0.02, 0.13, 0.42, 0.13, 0, 0, s * -0.28); I(DG.cone, fireMat, s * 0.58, 2.18, -0.2, 0.1, 0.3, 0.1, -0.3, 0, s * 0.25); });
          I(DG.torus, fireMat, 0, 2.42, 0.12, 0.34, 0.34, 0.34, 0.25, 0, 0);
        } else {
          for (var cr = -1; cr <= 1; cr++) I(DG.cone, rockMat, cr * 0.2, 2.44, 0.02, 0.11, 0.32, 0.11, -0.15, 0, cr * 0.12);
          pair(function (s) { I(DG.box, darkMat, s * 0.48, 1.42, 0.42, 0.22, 0.18, 0.06, 0, s * -0.2, s * 0.2); });
        }
      }
      function quadShell(furMat, accentMat, maneMat, bodyScale) {
        if (parts.body && bodyScale) parts.body.scale.set(bodyScale[0], bodyScale[1], bodyScale[2]);
        pair(function (s) {
          I(DG.sph, furMat, s * 0.36, 0.98, 0.48, 0.42, 0.42, 0.5);
          I(DG.sph, furMat, s * 0.38, 0.96, -0.58, 0.46, 0.44, 0.54);
          for (var i = 0; i < 5; i++) I(DG.box, furMat, s * 0.44, 1.08 - i * 0.035, 0.58 - i * 0.27, 0.09, 0.34 - i * 0.02, 0.18, -0.12, s * 0.08, s * 0.12);
          I(DG.cone, maneMat, s * 0.3, 1.22, 0.78, 0.18, 0.42, 0.18, 0.35, 0, s * 0.45);
        });
        for (var sp = 0; sp < 7; sp++) I(DG.box, maneMat, 0, 1.3 - sp * 0.018, 0.68 - sp * 0.22, 0.34 - sp * 0.018, 0.07, 0.16, -0.18, 0, 0);
        I(DG.cyl, furMat, 0, 0.86, 0.6, 0.36, 0.55, 0.36, 1.15, 0, 0);
        I(DG.cone, maneMat, 0, 0.88, 0.52, 0.52, 0.5, 0.52, -1.2, 0, 0);
        stack(maneMat, 0, 0.72, 0.92, 4, 0.52, 0.06, 0.18, 0.14, 0, 0.09, 0, 0, 0);
        for (var tp = 0; tp < 4; tp++) I(DG.cone, maneMat, 0, 1.02 + tp * 0.05, -1.22 - tp * 0.14, 0.18 - tp * 0.02, 0.34, 0.18 - tp * 0.02, 2.15, 0, 0);
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l, li) { if (!l) return; var s = li % 2 ? 1 : -1; D(l, DG.box, furMat, s * 0.05, -0.3, 0.05, 0.2, 0.3, 0.22); D(l, DG.torus, accentMat, 0, -0.62, 0, 0.26, 0.26, 0.26, Math.PI / 2, 0, 0); D(l, DG.cone, boneMat, 0, -0.94, 0.14, 0.07, 0.18, 0.07, Math.PI / 2.2, 0, 0); });
        if (parts.head) {
          D(parts.head, DG.box, furMat, 0, -0.08, 0.42, 0.58, 0.42, 0.66);
          D(parts.head, DG.box, darkMat, 0, -0.3, 0.5, 0.46, 0.18, 0.54);
          D(parts.head, DG.box, accentMat, 0, 0.24, 0.3, 0.58, 0.1, 0.3);
          D(parts.head, DG.box, darkMat, 0, -0.02, 0.82, 0.24, 0.14, 0.08);
          pair(function (s) { D(parts.head, DG.cone, maneMat, s * 0.25, 0.42, -0.04, 0.18, 0.52, 0.18, -0.12, 0, s * -0.18); D(parts.head, DG.cone, maneMat, s * 0.34, -0.08, 0.18, 0.14, 0.34, 0.14, 0.25, 0, s * 0.42); D(parts.head, DG.cone, boneMat, s * 0.17, -0.36, 0.68, 0.07, 0.28, 0.07, Math.PI, 0, 0); });
        }
      }
      function hoverShell(cloakMat, accentMat, boss, smooth) {
        pair(function (s) {
          I(DG.box, cloakMat, s * 0.58, 2.28, -0.05, 0.42, 0.5, 0.34, 0.15, s * -0.15, s * 0.3);
          I(DG.cone, accentMat, s * 0.68, 2.02, 0.08, 0.11, 0.42, 0.11, Math.PI, 0, s * 0.2);
          var sideN = smooth ? 7 : 4, sideStep = smooth ? 0.04 : 0.08, sideY = smooth ? 0.1 : 0.2, sideZ = smooth ? 0.015 : 0.03, sideR = smooth ? 0.0125 : 0.025, sideH = smooth ? 0.34 : 0.42, sideRot = smooth ? 0.04 : 0.08;
          for (var i = 0; i < sideN; i++) I(DG.cone, cloakMat, s * (0.34 + i * sideStep), 0.86 - i * sideY, -0.05 - i * sideZ, 0.24 - i * sideR, sideH, 0.24 - i * sideR, Math.PI, 0, s * (0.18 + i * sideRot));
        });
        var tailN = smooth ? 9 : 5, tailY = smooth ? 0.1 : 0.2, tailR = smooth ? 0.0275 : 0.055, tailH = smooth ? 0.3 : 0.34;
        for (var i2 = 0; i2 < tailN; i2++) I(DG.cone, cloakMat, 0, 1.08 - i2 * tailY, 0, 0.72 - i2 * tailR, tailH, 0.72 - i2 * tailR, Math.PI, 0, 0);   // lane8-refill7: wraith taper keeps the same endpoints with finer overlapping cones; the coarse stack read as mechanical ledges at close range
        I(DG.torus, accentMat, 0, 2.58, 0.18, boss ? 0.52 : 0.4, boss ? 0.52 : 0.4, boss ? 0.52 : 0.4, 0.25, 0, 0);
        for (var sh = -2; sh <= 2; sh++) I(DG.cone, accentMat, sh * 0.2, 3.18 + (boss ? 0.08 : 0), 0.02, 0.09, boss ? 0.42 : 0.28, 0.09, -0.12, 0, sh * 0.1);
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; D(a, DG.torus, accentMat, 0, -0.28, 0, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0); for (var c = -1; c <= 1; c++) D(a, DG.cone, accentMat, c * 0.07, -0.58, 0.08, 0.05, 0.24, 0.05, Math.PI, 0, 0); });
        for (var orb = -1; orb <= 1; orb++) I(DG.cone, accentMat, orb * 0.42, 1.72 + Math.abs(orb) * 0.12, 0.42, 0.07, 0.24, 0.07, Math.PI, 0, orb * 0.2);
      }

      if (kind === 'skeleton') {
        if (parts.body) parts.body.scale.set(0.4, 0.96, 0.4);
        if (parts.head) parts.head.scale.set(1.08, 1.32, 1.12);
        I(DG.box, darkMat, 0, 1.28, 0.0, 0.3, 0.78, 0.12);   // slim spine shadow only — the ribcage stays open (2026-11-29 skeleton fix)
        I(DG.cyl, boneMat, 0, 1.3, 0.34, 0.1, 0.78, 0.1);
        for (var rib = 0; rib < 5; rib++) I(DG.torus, boneMat, 0, 1.64 - rib * 0.16, 0.05, 0.92 - rib * 0.045, 0.92 - rib * 0.045, 0.5, 0.28, 0, 0);
        for (var frib = 0; frib < 5; frib++) { I(DG.box, boneMat, 0, 1.6 - frib * 0.16, 0.4, 0.62 - frib * 0.035, 0.055, 0.045); pair(function (s) { I(DG.box, boneMat, s * 0.3, 1.57 - frib * 0.16, 0.36, 0.2, 0.05, 0.04, 0, s * -0.2, s * 0.32); }); }
        pair(function (s) {
          I(DG.box, boneMat, s * 0.3, 1.72, 0.3, 0.42, 0.07, 0.08, 0, s * -0.18, s * 0.28);
          I(DG.sph, boneMat, s * 0.24, 0.88, 0.08, 0.2, 0.2, 0.2);
          I(DG.box, steelMat, s * 0.64, 1.78, 0, 0.42, 0.18, 0.4, 0, 0, s * 0.16);
          I(DG.box, goldMat, s * 0.68, 1.92, 0, 0.36, 0.07, 0.36, 0, 0, s * 0.16);
          I(DG.cone, steelMat, s * 0.72, 2.04, -0.08, 0.1, 0.28, 0.1, -0.2, 0, s * 0.3);
          I(DG.sph, darkMat, s * 0.14, 2.06, 0.34, 0.17, 0.2, 0.08);
          I(DG.box, boneMat, s * 0.2, 1.9, 0.3, 0.16, 0.18, 0.1);
        });
        I(DG.torus, boneMat, 0, 0.92, 0.02, 0.78, 0.78, 0.46, 0.25, 0, 0);
        I(DG.box, boneMat, 0, 1.82, 0.34, 0.34, 0.14, 0.12);
        for (var tooth = -2; tooth <= 2; tooth++) I(DG.box, boneMat, tooth * 0.07, 1.74, 0.4, 0.045, 0.12, 0.04);
        I(DG.box, darkMat, 0, 1.98, 0.42, 0.08, 0.14, 0.04);
        for (var plume = 0; plume < 4; plume++) I(DG.cone, voidMat, 0, 2.48 + plume * 0.07, -0.08 - plume * 0.04, 0.16 - plume * 0.02, 0.42, 0.16 - plume * 0.02, -0.42, 0, 0);
        stack(darkMat, 0, 0.42, 0.3, 4, 0.34, 0.07, 0.06, 0.15, 0, 0.08, 0, 0, 0);   // pelvis shadow slices (was void-purple: read as floating pink planks, 2026-11-29)
        stack(darkMat, 0, 0.5, -0.34, 4, 0.62, 0.08, 0.08, 0.18, 0, 0.06, 0, 0, 0);
        limbBands(boneMat, steelMat, -0.2);
        if (parts.arm1) { D(parts.arm1, DG.torus, goldMat, 0, -0.45, 0.28, 0.72, 0.72, 0.72); D(parts.arm1, DG.cone, steelMat, 0, -0.45, 0.36, 0.14, 0.28, 0.14, Math.PI / 2, 0, 0); D(parts.arm1, DG.box, goldMat, 0, -0.45, 0.3, 0.09, 0.72, 0.035); D(parts.arm1, DG.box, goldMat, 0, -0.45, 0.3, 0.62, 0.09, 0.035); D(parts.arm1, DG.box, darkMat, 0, -0.82, 0.29, 0.66, 0.06, 0.03); D(parts.arm1, DG.box, darkMat, 0, -0.08, 0.29, 0.66, 0.06, 0.03); }
        if (parts.sword) { D(parts.sword, DG.box, goldMat, 0, -0.04, 0.02, 0.46, 0.05, 0.06); D(parts.sword, DG.box, steelMat, 0, -0.72, 0.02, 0.035, 0.72, 0.012); }
      } else if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') {
        golemShell(kind === 'gate_guardian' ? voidMat : fireMat, kind === 'gate_guardian' ? 'gate' : kind === 'magmagolem' ? 'magma' : 'stone');
      } else if (kind === 'mummy') {
        humanoidShell(boneMat, boneMat, goldMat, boneMat);
        I(DG.torus, goldMat, 0, 2.12, 0.08, 0.62, 0.62, 0.62, 0.2, 0, 0);
        I(DG.box, darkMat, 0, 2.04, 0.36, 0.42, 0.12, 0.06);
        for (var wrap = 0; wrap < 7; wrap++) I(DG.box, boneMat, 0, 1.62 - wrap * 0.15, 0.43, 0.68, 0.07, 0.05, 0, 0, wrap % 2 ? 0.22 : -0.22);
        pair(function (s) { I(DG.box, boneMat, s * 0.58, 0.92, -0.18, 0.1, 0.72, 0.05, 0.15, 0, s * 0.22); I(DG.box, goldMat, s * 0.24, 1.52, 0.48, 0.24, 0.07, 0.05, 0, 0, s * 0.45); });
        I(DG.sph, goldMat, 0, 1.5, 0.5, 0.2, 0.26, 0.08);
      } else if (kind === 'imp') {
        humanoidShell(darkMat, creamMat, fireMat, darkMat);
        pair(function (s) {
          for (var wf = 0; wf < 4; wf++) I(DG.cone, darkMat, s * (0.62 + wf * 0.2), 1.92 - wf * 0.07, -0.36 - wf * 0.04, 0.48 - wf * 0.05, 1.05 - wf * 0.12, 0.06, 0.55, s * -0.12, s * 0.78);
          for (var strut = 0; strut < 3; strut++) I(DG.cyl, boneMat, s * (0.68 + strut * 0.2), 1.86 - strut * 0.05, -0.3, 0.045, 0.72, 0.045, 0.35, 0, s * 0.72);
          I(DG.cone, m.eye, s * 0.24, 2.48, 0, 0.13, 0.48, 0.13, 0, 0, s * -0.42);
          I(DG.cone, boneMat, s * 0.2, 0.08, 0.22, 0.06, 0.2, 0.06, Math.PI / 2.2, 0, 0);
        });
        for (var spike = 0; spike < 4; spike++) I(DG.cone, darkMat, 0, 1.78 - spike * 0.24, -0.44, 0.11, 0.3, 0.11, -0.4, 0, 0);
        for (var tail = 0; tail < 4; tail++) I(DG.sph, m.skin, 0, 0.58 - tail * 0.08, -0.62 - tail * 0.14, 0.16 - tail * 0.02, 0.16 - tail * 0.02, 0.16 - tail * 0.02);
        I(DG.cone, fireMat, 0, 0.28, -1.28, 0.12, 0.3, 0.08, 2.35, 0, 0);
        for (var crack = 0; crack < 3; crack++) I(DG.box, fireMat, -0.12 + crack * 0.12, 1.18, 0.5, 0.04, 0.3, 0.025, 0, 0, 0.3 - crack * 0.25);
      } else if (kind === 'mugger') {
        humanoidShell(darkMat, darkMat, goldMat, darkMat);
        I(DG.cone, darkMat, 0, 2.34, -0.04, 0.58, 0.68, 0.58, 0.18, 0, 0);
        I(DG.box, darkMat, 0, 1.94, 0.36, 0.46, 0.16, 0.08);
        pair(function (s) { I(DG.box, darkMat, s * 0.58, 1.48, -0.28, 0.34, 0.62, 0.08, 0.18, s * -0.12, s * 0.18); I(DG.box, woodMat, s * 0.34, 1.02, 0.42, 0.18, 0.22, 0.08); });
        I(DG.sph, woodMat, -0.34, 1.18, -0.48, 0.36, 0.44, 0.26);
        I(DG.box, steelMat, 0.3, 1.04, 0.46, 0.1, 0.18, 0.05);
      } else if (kind === 'cultist') {
        humanoidShell(darkMat, m.skin, goldMat, m.skin);
        I(DG.cone, darkMat, 0, 2.58, -0.04, 0.48, 0.92, 0.48, 0.14, 0, 0);
        for (var crown = -2; crown <= 2; crown++) I(DG.cone, goldMat, crown * 0.13, 2.98, 0.02, 0.06, 0.26, 0.06, -0.1, 0, crown * 0.08);
        pair(function (s) { for (var robe = 0; robe < 3; robe++) I(DG.box, m.skin, s * 0.27, 0.3 + robe * 0.22, 0, 0.4 - robe * 0.03, 0.075, 0.66 - robe * 0.04, 0, robe * 0.04, 0); });   // lane8-refill12: robe stack split per leg (frame 49: centred robe column bridged both legs to a flat plinth base; same 6 boxes, centre gap kept)
        for (var shard = -2; shard <= 2; shard++) I(DG.cone, voidMat, shard * 0.18, 1.46 + Math.abs(shard) * 0.05, 0.5, 0.06, 0.22, 0.06, Math.PI, 0, shard * 0.12);
        I(DG.box, woodMat, -0.48, 1.02, 0.34, 0.24, 0.32, 0.1, 0, 0.3, 0);
        I(DG.box, goldMat, -0.48, 1.02, 0.41, 0.16, 0.2, 0.03, 0, 0.3, 0);
      } else if (kind === 'spitter') {
        humanoidShell(m.skin, m.skin, venomMat, darkMat);
        for (var sac = 0; sac < 3; sac++) I(DG.sph, venomMat, 0, 1.62 - sac * 0.22, -0.42 - sac * 0.04, 0.48 - sac * 0.06, 0.42 - sac * 0.04, 0.3);
        for (var fin = 0; fin < 5; fin++) I(DG.cone, darkMat, 0, 1.86 - fin * 0.2, -0.46, 0.11, 0.3, 0.11, -0.42, 0, 0);
        pair(function (s) { I(DG.sph, venomMat, s * 0.36, 1.82, 0.24, 0.2, 0.24, 0.16); I(DG.cone, venomMat, s * 0.18, 1.62, 0.42, 0.05, 0.22, 0.05, Math.PI, 0, 0); I(DG.cone, m.skin, s * 0.3, 2.22, 0.02, 0.09, 0.32, 0.09, -0.18, 0, s * -0.32); });
        for (var ring = 0; ring < 3; ring++) I(DG.torus, venomMat, 0, 1.28 + ring * 0.16, 0.42, 0.36 - ring * 0.04, 0.36 - ring * 0.04, 0.36 - ring * 0.04, 0.5, 0, 0);
      } else if (kind === 'wolf' || kind === 'direwolf' || kind === 'lavahound' || kind === 'coyote' || kind === 'bonehound' || kind === 'boar' || kind === 'stalker') {
        var furMat = kind === 'lavahound' ? darkMat : kind === 'bonehound' ? darkMat : kind === 'coyote' ? m.skin : kind === 'boar' ? m.skin : darkMat;
        var maneMat = kind === 'lavahound' ? fireMat : kind === 'bonehound' ? boneMat : kind === 'coyote' ? creamMat : darkMat;
        var accentMat = kind === 'lavahound' ? fireMat : kind === 'bonehound' ? boneMat : kind === 'boar' ? boneMat : kind === 'coyote' ? creamMat : kind === 'direwolf' ? creamMat : kind === 'wolf' ? greyMat : darkMat;
        var bs = kind === 'direwolf' ? [1.16, 1.06, 1.06] : kind === 'boar' ? [1.22, 1.08, 1.06] : kind === 'coyote' ? [0.9, 0.94, 1.04] : kind === 'bonehound' ? [0.96, 0.97, 1.03] : kind === 'stalker' ? [1.05, 0.98, 1.08] : [1.03, 1.01, 1.03];
        quadShell(furMat, accentMat, maneMat, bs);
        if (kind === 'direwolf') {
          for (var mane = 0; mane < 5; mane++) I(DG.box, darkMat, 0, 1.22 - mane * 0.03, 0.72 - mane * 0.12, 0.72 - mane * 0.06, 0.08, 0.28, -0.15, 0, 0);
          pair(function (s) { I(DG.box, creamMat, s * 0.46, 1.02, 0.2, 0.05, 0.34, 0.22, 0, s * 0.1, s * 0.2); });
        } else if (kind === 'lavahound') {
          for (var seam = 0; seam < 5; seam++) I(DG.box, fireMat, 0, 1.24 - seam * 0.025, 0.5 - seam * 0.28, 0.07, 0.045, 0.34, 0, 0, 0.22);
          pair(function (s) { for (var plate = 0; plate < 3; plate++) I(DG.box, darkMat, s * 0.48, 1.02 - plate * 0.05, 0.35 - plate * 0.34, 0.08, 0.3, 0.22, 0, s * 0.08, s * 0.12); });
          I(DG.sph, fireMat, 0, 1.18, -1.58, 0.18, 0.18, 0.18);
        } else if (kind === 'bonehound') {
          for (var rib2 = 0; rib2 < 5; rib2++) I(DG.torus, boneMat, 0, 0.92, 0.58 - rib2 * 0.27, 0.92 - rib2 * 0.035, 0.92 - rib2 * 0.035, 0.52, 0, 0, 0);
          for (var vert = 0; vert < 6; vert++) I(DG.sph, boneMat, 0, 1.34, 0.58 - vert * 0.24, 0.14, 0.14, 0.14);
          if (parts.head) { D(parts.head, DG.box, boneMat, 0, 0.28, 0.18, 0.58, 0.16, 0.5); pair(function (s) { D(parts.head, DG.sph, darkMat, s * 0.18, 0.08, 0.48, 0.16, 0.18, 0.08); }); }
        } else if (kind === 'coyote') {
          if (parts.head) pair(function (s) { D(parts.head, DG.cone, creamMat, s * 0.24, 0.48, -0.02, 0.13, 0.52, 0.13, -0.08, 0, s * -0.14); });
          for (var tail2 = 0; tail2 < 3; tail2++) I(DG.cone, creamMat, 0, 0.92 + tail2 * 0.04, -1.42 - tail2 * 0.12, 0.14, 0.28, 0.14, 2.15, 0, 0);
        } else if (kind === 'boar') {
          I(DG.sph, m.skin, 0, 1.22, 0.42, 0.72, 0.5, 0.62);
          for (var bristle = 0; bristle < 7; bristle++) I(DG.cone, darkMat, 0, 1.42 - bristle * 0.025, 0.62 - bristle * 0.2, 0.13, 0.38, 0.13, -0.28, 0, 0);
          pair(function (s) { I(DG.box, darkMat, s * 0.42, 0.98, 0.92, 0.2, 0.3, 0.2); if (parts.head) { D(parts.head, DG.cone, boneMat, s * 0.24, -0.22, 0.68, 0.09, 0.42, 0.09, -0.45, 0, s * 0.35); D(parts.head, DG.box, darkMat, s * 0.3, 0.08, 0.36, 0.18, 0.22, 0.24); D(parts.head, DG.box, darkMat, s * 0.1, -0.08, 0.88, 0.07, 0.12, 0.04); D(parts.head, DG.cone, darkMat, s * 0.16, 0.42, 0.12, 0.09, 0.3, 0.09, -0.2, 0, s * -0.15); } });
          if (parts.head) D(parts.head, DG.cyl, m.skin, 0, -0.08, 0.74, 0.52, 0.24, 0.52, Math.PI / 2, 0, 0);
        } else if (kind === 'stalker') {
          pair(function (s) { I(DG.box, darkMat, s * 0.34, 1.24, 0.42, 0.12, 0.42, 0.34, -0.2, s * 0.12, s * 0.18); });
          for (var tail3 = 0; tail3 < 4; tail3++) I(DG.sph, darkMat, 0, 0.98 + tail3 * 0.05, -1.28 - tail3 * 0.16, 0.16 - tail3 * 0.015, 0.16 - tail3 * 0.015, 0.16 - tail3 * 0.015);
          I(DG.cone, darkMat, 0, 1.24, -1.98, 0.14, 0.34, 0.14, 2.2, 0, 0);
        } else {
          pair(function (s) { I(DG.box, greyMat, s * 0.46, 1.02, 0.18, 0.06, 0.3, 0.24, 0, s * 0.08, s * 0.16); });
        }
      } else if (kind === 'scorpion') {
        if (parts.body) parts.body.scale.set(1.08, 1.02, 1.05);
        stack(m.skin, 0, 0.58, 0.28, 5, 1.08, 0.075, 0.72, 0.1, -0.08, 0.07, 0, 0, 0);
        pair(function (s) {
          I(DG.sph, m.skin, s * 0.62, 0.62, 1.02, 0.42, 0.38, 0.46);
          I(DG.cone, boneMat, s * 0.68, 0.72, 1.38, 0.13, 0.42, 0.13, Math.PI / 2.15, 0, s * -0.18);
          I(DG.cone, darkMat, s * 0.48, 0.82, 1.3, 0.1, 0.32, 0.1, Math.PI / 2.15, 0, s * 0.22);
          for (var leg = 0; leg < 3; leg++) I(DG.cyl, darkMat, s * (0.52 + leg * 0.08), 0.34, 0.38 - leg * 0.34, 0.08, 0.58, 0.08, 0, 0, s * (0.72 + leg * 0.08));
          I(DG.cone, darkMat, s * 0.42, 0.88, -0.5, 0.1, 0.3, 0.1, -0.45, 0, s * 0.25);
        });
        for (var eye = -1; eye <= 1; eye++) I(DG.sph, m.eye, eye * 0.13, 0.72, 0.82, 0.09, 0.09, 0.09);
        if (parts.tailSeg) {
          for (var seg = 0; seg < 4; seg++) D(parts.tailSeg, DG.sph, m.skin, 0, 0.88 + seg * 0.22, -0.92 - seg * 0.08, 0.34 - seg * 0.035, 0.34 - seg * 0.035, 0.34 - seg * 0.035);
          D(parts.tailSeg, DG.cone, venomMat, 0, 1.82, -1.12, 0.15, 0.52, 0.15, 0.45, 0, 0);
          D(parts.tailSeg, DG.torus, darkMat, 0, 1.28, -1.06, 0.3, 0.3, 0.3, 0.4, 0, 0);
        }
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l) { if (l) { D(l, DG.torus, darkMat, 0, -0.36, 0, 0.28, 0.28, 0.28, Math.PI / 2, 0, 0); D(l, DG.cone, boneMat, 0, -0.92, 0.12, 0.06, 0.16, 0.06, Math.PI / 2.2, 0, 0); } });
      } else if (kind === 'wraith' || kind === 'shade' || kind === 'shadow_wraith') {
        hoverShell(m.skin, kind === 'wraith' ? cyanMat : voidMat, kind === 'shadow_wraith', true);   // lane8-refill8: shade/shadow_wraith get the wraith taper smoothing (frames 35/36: coarse stacked ledges at close range, same defect REFILL-7 fixed on the wraith)
        if (kind === 'wraith') pair(function (s) { I(DG.cone, cyanMat, s * 0.34, 3.22, 0.02, 0.1, 0.44, 0.1, -0.12, 0, s * 0.22); });
        if (kind === 'shade') pair(function (s) { I(DG.cone, m.skin, s * 0.52, 1.42, -0.22, 0.16, 0.52, 0.16, Math.PI, 0, s * 0.3); });
        if (kind === 'shadow_wraith') { I(DG.sph, voidMat, 0, 2.18, 0.42, 0.3, 0.38, 0.12); I(DG.torus, voidMat, 0, 2.18, 0.42, 0.46, 0.46, 0.46, 0.2, 0, 0); }
      } else if (kind === 'crab') {
        stack(m.skin, 0, 0.66, 0.02, 5, 1.72, 0.075, 0.92, 0.09, -0.03, 0.075, 0, 0, 0);
        pair(function (s) {
          for (var spike2 = 0; spike2 < 3; spike2++) I(DG.cone, darkMat, s * (0.58 + spike2 * 0.18), 0.82, -0.38 + spike2 * 0.24, 0.1, 0.28, 0.1, -0.35, 0, s * 0.28);
          I(DG.box, darkMat, s * 0.34, 0.94, 0.58, 0.28, 0.1, 0.18, 0, s * -0.12, s * 0.1);
        });
        I(DG.box, creamMat, 0, 0.52, 0.68, 0.92, 0.18, 0.18);
        [parts.claw0, parts.claw1].forEach(function (cl, ci) { if (!cl) return; var s = ci ? 1 : -1; D(cl, DG.box, darkMat, s * 0.16, 0.34, 0.32, 0.34, 0.1, 0.34); D(cl, DG.cone, creamMat, s * 0.28, 0.62, 0.38, 0.11, 0.34, 0.1, 0.3, 0, s * -0.2); D(cl, DG.torus, darkMat, s * 0.16, 0.3, 0.3, 0.3, 0.3, 0.3, 0.4, 0, 0); });
        (parts.clegs || []).forEach(function (l) { D(l, DG.torus, darkMat, 0.34, -0.18, 0, 0.22, 0.22, 0.22, 0, 0, 0.5); D(l, DG.cone, boneMat, 0.58, -0.5, 0, 0.06, 0.16, 0.06, 0, 0, 1.2); });
      } else if (kind === 'gull') {
        [parts.wing0, parts.wing1].forEach(function (wg, wi) { if (!wg) return; var s = wi ? 1 : -1; for (var f = 0; f < 5; f++) D(wg, DG.box, f > 2 ? darkMat : greyMat, s * (0.55 + f * 0.24), 0.035 + f * 0.012, -0.1 - f * 0.08, 0.34, 0.035, 0.46 - f * 0.035, 0, s * -0.24, 0); D(wg, DG.box, darkMat, s * 1.42, 0.04, -0.48, 0.42, 0.04, 0.3, 0, s * -0.5, 0); });
        stack(greyMat, 0, 0.92, 0.48, 4, 0.5, 0.045, 0.34, 0.1, 0, 0.08, 0, 0, 0);
        for (var tf = -2; tf <= 2; tf++) I(DG.box, greyMat, tf * 0.11, 1.2, -0.88, 0.1, 0.035, 0.32, 0.25, tf * 0.22, 0);
        if (parts.head) { D(parts.head, DG.cone, greyMat, 0, 0.34, -0.04, 0.12, 0.3, 0.12, -0.25, 0, 0); pair(function (s) { D(parts.head, DG.box, darkMat, s * 0.2, 0.08, 0.28, 0.12, 0.06, 0.18); }); }
        pair(function (s) { I(DG.box, orangeMat, s * 0.16, 0.34, 0.2, 0.18, 0.04, 0.26); });
      } else if (kind === 'drone') {
        stack(darkMat, 0, 1.02, 0.02, 4, 0.82, 0.075, 0.68, 0.15, 0, 0.07, 0, 0, 0);
        pair(function (s) {
          I(DG.box, steelMat, s * 0.62, 1.3, 0.05, 0.22, 0.34, 0.48);
          I(DG.box, orangeMat, s * 0.74, 1.3, 0.2, 0.05, 0.18, 0.3);
          I(DG.cone, steelMat, s * 0.34, 1.86, -0.18, 0.06, 0.34, 0.06, -0.2, 0, s * -0.2);
          I(DG.sph, cyanMat, s * 0.38, 2.02, -0.22, 0.07, 0.07, 0.07);
        });
        I(DG.torus, steelMat, 0, 1.32, 0.46, 0.5, 0.5, 0.5);
        I(DG.box, darkMat, 0, 0.82, 0.12, 0.34, 0.16, 0.34);
        I(DG.cone, cyanMat, 0, 0.68, 0.14, 0.1, 0.24, 0.1, Math.PI, 0, 0);
        [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) {
          I(DG.box, steelMat, p[0] * 0.78, 1.74, p[1] * 0.78, 0.62, 0.035, 0.07, 0, p[0] * p[1] * 0.5, 0);
          I(DG.box, steelMat, p[0] * 0.78, 1.74, p[1] * 0.78, 0.07, 0.035, 0.62, 0, p[0] * p[1] * 0.5, 0);
          I(DG.sph, cyanMat, p[0] * 0.78, 1.58, p[1] * 0.78, 0.08, 0.08, 0.08);
        });
      }
    }

    /* DETAIL R4 (2026-11-29): play-distance readability layer. R3 frames read well close up, but
       quadrupeds went dark-on-dark at camp distance and thin legs vanished. R4 adds contrast
       architecture only — light chest/belly masses, accent back-rim slices, thicker upper-leg
       masses parented to the animated leg parts, larger tail plumes, and per-kind emblem/rim
       accents for the other body plans. Shared DG geos + kit mats only (census unchanged).
       Static dressing: no TYPES, timing, balance, spawn, or animation-envelope changes.
       Recorded in parts.detailR4. */
    function buildDetailR4(kind, inner, parts, m) {
      var det = parts.detailR4 = [];
      function D(parent, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); parent.add(mm); det.push(mm); return mm; }
      function I(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { return D(inner, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); }
      function pair(fn) { [-1, 1].forEach(fn); }
      var QUAD4 = { wolf: 1, direwolf: 1, lavahound: 1, coyote: 1, bonehound: 1, boar: 1, stalker: 1 };
      if (QUAD4[kind]) {
        var bellyMat = kind === 'bonehound' ? boneMat : kind === 'lavahound' ? fireMat : kind === 'boar' ? creamMat : kind === 'coyote' ? creamMat : greyMat;
        var rimMat = kind === 'lavahound' ? fireMat : kind === 'bonehound' ? boneMat : kind === 'direwolf' ? creamMat : kind === 'stalker' ? voidMat : bellyMat;
        I(DG.box, bellyMat, 0, 0.62, 0.55, 0.52, 0.3, 0.7, 0.12, 0, 0);   // light chest/belly mass: the quad reads against dark ground
        I(DG.box, bellyMat, 0, 0.7, 0.92, 0.44, 0.36, 0.34, 0.2, 0, 0);   // chest bib under the neck
        for (var rm = 0; rm < 5; rm++) I(DG.box, rimMat, 0, 1.44 - rm * 0.02, 0.55 - rm * 0.26, 0.5 - rm * 0.03, 0.09, 0.17, -0.18, 0, 0);   // accent back-rim slices (lane8: raised/widened — stalkers read dark-on-dark from behind at camp distance)
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l, li) { if (!l) return; var s = li % 2 ? 1 : -1; D(l, DG.box, m.skin, s * 0.04, -0.22, 0.03, 0.26, 0.36, 0.3); D(l, DG.box, bellyMat, s * 0.1, -0.5, 0.06, 0.1, 0.3, 0.16); });   // thicker upper-leg masses + light shin stripe
        for (var tp4 = 0; tp4 < 3; tp4++) I(DG.cone, rimMat, 0, 1.06 + tp4 * 0.06, -1.3 - tp4 * 0.16, 0.2 - tp4 * 0.03, 0.4, 0.2 - tp4 * 0.03, 2.15, 0, 0);   // larger tail plume
        pair(function (s) { I(DG.cone, bellyMat, s * 0.17, 1.4, 0.97, 0.09, 0.26, 0.06, -0.1, 0, s * -0.15); });   // ear inner accents
        if (parts.head) D(parts.head, DG.box, bellyMat, 0, 0.3, 0.28, 0.5, 0.09, 0.34);   // muzzle-top contrast plate
        if (kind === 'boar') I(DG.box, creamMat, 0, 1.05, 1.05, 0.6, 0.34, 0.3, 0.15, 0, 0);   // pale shoulder saddle
        if (kind === 'direwolf') pair(function (s) { I(DG.box, creamMat, s * 0.48, 1.1, 0.3, 0.06, 0.4, 0.3, 0, s * 0.1, s * 0.15); });   // boss flank stripes
      } else if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') {
        var acc = kind === 'gate_guardian' ? voidMat : fireMat;
        pair(function (s) { for (var i = 0; i < 3; i++) I(DG.box, acc, s * (0.82 + i * 0.03), 1.86 + i * 0.13, 0.12, 0.4 - i * 0.06, 0.06, 0.3, 0, 0, s * (0.1 + i * 0.05)); });   // glowing shoulder rim slices
        I(DG.torus, acc, 0, 1.28, 0.54, 0.42, 0.42, 0.42, 0, 0, 0);   // outer core ring
        I(DG.box, acc, 0, 2.3, 0.3, 0.5, 0.07, 0.1);   // brow accent line
        [parts.arm0, parts.arm1].forEach(function (a) { if (a) D(a, DG.torus, acc, 0, -0.56, 0.05, 0.3, 0.3, 0.3, Math.PI / 2, 0, 0); });   // fist accent rings
        pair(function (s) { I(DG.box, acc, s * 0.42, 0.52, 0.4, 0.2, 0.08, 0.06); });   // shin accent lines
      } else if (kind === 'wraith' || kind === 'shade' || kind === 'shadow_wraith') {
        var acc2 = kind === 'wraith' ? cyanMat : voidMat;
        var csN = 7, csY = 0.1, csR = 0.02, csH = 0.22;
        for (var cs = 0; cs < csN; cs++) I(DG.cone, acc2, 0, 1.0 - cs * csY, 0.18, 0.3 - cs * csR, csH, 0.08, Math.PI, 0, 0);   // glowing cloak front slices; finer steps between the same endpoints (lane8-refill8: extended from wraith to shade/shadow_wraith)
        pair(function (s) { I(DG.cone, acc2, s * 0.6, 2.44, -0.05, 0.1, 0.4, 0.1, -0.15, 0, s * 0.3); });   // crown side accents
        I(DG.sph, acc2, 0, 2.2, 0.44, 0.14, 0.2, 0.06);   // chest sigil gem
        pair(function (s) { I(DG.torus, acc2, s * 0.52, 1.9, 0.2, 0.18, 0.18, 0.18, 0.4, 0, 0); });   // wrist sigil rings
        pair(function (s) { I(DG.cone, acc2, s * 0.44, 2.52, 0.14, 0.09, 0.32, 0.09, -0.1, 0, s * 0.2); });   // hood rim accents
      } else if (kind === 'crab') {
        for (var sh4 = 0; sh4 < 4; sh4++) I(DG.box, creamMat, 0, 0.86 + sh4 * 0.07, 0.15 - sh4 * 0.1, 1.3 - sh4 * 0.18, 0.05, 0.3, 0, 0, 0);   // pale shell rim slices
        [parts.claw0, parts.claw1].forEach(function (cl, ci) { if (!cl) return; var s = ci ? 1 : -1; D(cl, DG.cone, creamMat, s * 0.3, 0.78, 0.36, 0.09, 0.3, 0.08, 0.3, 0, s * -0.2); D(cl, DG.box, creamMat, s * 0.16, 0.52, 0.34, 0.3, 0.06, 0.26); });   // claw tip accents
        pair(function (s) { I(DG.torus, darkMat, s * 0.22, 0.98, 0.52, 0.12, 0.12, 0.12, 0.3, 0, 0); });   // eye stalk bands
      } else if (kind === 'gull') {
        [parts.wing0, parts.wing1].forEach(function (wg, wi) { if (!wg) return; var s = wi ? 1 : -1; D(wg, DG.box, creamMat, s * 0.8, 0.06, -0.2, 0.7, 0.03, 0.3, 0, s * -0.3, 0); D(wg, DG.box, orangeMat, s * 1.3, 0.05, -0.42, 0.3, 0.035, 0.2, 0, s * -0.5, 0); });   // wing leading-edge + tip accents
        I(DG.box, creamMat, 0, 1.0, 0.55, 0.42, 0.3, 0.3, 0.15, 0, 0);   // bright chest bib
        I(DG.box, orangeMat, 0, 1.24, -0.95, 0.34, 0.04, 0.14, 0.25, 0, 0);   // tail accent bar
        pair(function (s) { I(DG.sph, orangeMat, s * 0.16, 0.42, 0.18, 0.1, 0.08, 0.14); });   // foot accents
        if (parts.head) D(parts.head, DG.cone, orangeMat, 0, 0.4, -0.06, 0.08, 0.24, 0.08, -0.25, 0, 0);   // crest accent
        if (parts.beak) D(parts.beak, DG.torus, darkMat, 0, 0.02, 0.08, 0.14, 0.14, 0.14, Math.PI / 2, 0, 0);   // beak band
      } else if (kind === 'drone') {
        for (var ch4 = 0; ch4 < 3; ch4++) I(DG.box, cyanMat, 0, 1.06 + ch4 * 0.14, 0.38, 0.5 - ch4 * 0.08, 0.04, 0.05);   // front chassis light slices
        I(DG.torus, cyanMat, 0, 1.32, 0.48, 0.56, 0.56, 0.56, 0, 0, 0);   // outer eye ring
        [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) { I(DG.sph, orangeMat, p[0] * 0.78, 1.8, p[1] * 0.78, 0.07, 0.07, 0.07); });   // rotor hub accents
        pair(function (s) { I(DG.box, steelMat, s * 0.66, 1.1, -0.3, 0.06, 0.3, 0.2); });   // side fin plates
      } else if (kind === 'scorpion') {
        for (var sc4 = 0; sc4 < 4; sc4++) I(DG.box, creamMat, 0, 0.78 + sc4 * 0.06, 0.35 - sc4 * 0.12, 0.8 - sc4 * 0.1, 0.05, 0.24, 0, 0, 0);   // pale shell rim slices
        pair(function (s) { I(DG.cone, creamMat, s * 0.66, 0.86, 1.36, 0.08, 0.3, 0.08, Math.PI / 2.15, 0, s * -0.18); });   // claw tip accents
        if (parts.tailSeg) D(parts.tailSeg, DG.torus, venomMat, 0, 1.56, -1.1, 0.24, 0.24, 0.24, 0.4, 0, 0);   // stinger base glow ring
        pair(function (s) { I(DG.box, creamMat, s * 0.3, 0.6, 0.95, 0.16, 0.08, 0.2); });   // jaw plates
        pair(function (s) { I(DG.cone, creamMat, s * 0.44, 0.98, -0.52, 0.08, 0.26, 0.08, -0.45, 0, s * 0.25); });   // rear shell accent spikes
      } else {   // humanoid plans: mummy, imp, spitter, mugger, cultist, skeleton
        var acc3 = kind === 'spitter' ? venomMat : kind === 'imp' ? fireMat : kind === 'cultist' ? voidMat : goldMat;
        I(DG.sph, acc3, 0, 1.42, 0.5, 0.16, 0.22, 0.07);   // chest emblem gem
        I(DG.torus, acc3, 0, 1.42, 0.48, 0.26, 0.26, 0.26, 0, 0, 0);   // emblem ring
        pair(function (s) { for (var i = 0; i < 3; i++) I(DG.box, acc3, s * (0.66 + i * 0.03), 1.86 + i * 0.1, 0.05, 0.34 - i * 0.05, 0.05, 0.3, 0, 0, s * (0.12 + i * 0.05)); });   // shoulder rim slices
        if (kind === 'mummy' || kind === 'imp' || kind === 'spitter' || kind === 'mugger' || kind === 'cultist') pair(function (s) { I(DG.box, acc3, s * 0.27, 0.62, 0.36, 0.3, 0.06, 0.08); });   // lane8-refill6: split hem accent seated on each leg panel (the single hem bar bridged the centre gap); lane8-refill11: imp/spitter split too (frames 39/40); lane8-refill12: mugger/cultist split too (frames 50b/49)
        else I(DG.box, acc3, 0, 0.62, 0.36, 0.6, 0.06, 0.08);   // hem accent line
        I(DG.box, darkMat, 0, 1.2, -0.42, 0.56, 0.7, 0.08);   // back plate (reads from behind)
        pair(function (s) { I(DG.box, acc3, s * ((kind === 'mummy' || kind === 'imp' || kind === 'spitter' || kind === 'mugger' || kind === 'cultist') ? 0.27 : 0.2), 0.24, 0.16, 0.16, 0.06, 0.2); });   // shin accent lines (lane8-refill6: mummy reseated on the widened stance; lane8-refill11: imp/spitter reseated; lane8-refill12: mugger/cultist reseated)
        if (kind === 'skeleton') I(DG.box, goldMat, 0, 2.2, 0.3, 0.4, 0.06, 0.08);   // brow band
      }
    }

    /* DETAIL R5 (2026-11-29, enemy bodies quality round): sculptural body-mass layer.
       Israel: "Enemy characters and bodies are not good." R3/R4 slice accents sat on capsule
       bodies with box heads, so at fight distance the roster read as stacked blocks. R5 adds
       real body mass only — ellipsoidal chest/rump/pelvis masses, tapered limb volumes
       parented to the existing animated arm/leg parts, skull + muzzle masses on the animated
       head parts, segmented tails, and rounded shell/cloak volumes — all from the shared DG
       geos + kit mats (census unchanged). Static dressing: no TYPES, timing, balance, spawn,
       drop, lock-on, telegraph, or animation-envelope changes. Recorded in parts.detailR5. */
    function buildDetailR5(kind, inner, parts, m) {
      var det = parts.detailR5 = [];
      function D(parent, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); parent.add(mm); det.push(mm); return mm; }
      function I(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { return D(inner, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); }
      function pair(fn) { [-1, 1].forEach(fn); }
      function ell(mat, x, y, z, sx, sy, sz, rx, ry, rz) { return I(DG.sph, mat, x, y, z, sx, sy, sz, rx, ry, rz); }   // ellipsoid body mass (DG.sph r=0.5, scale = full size)
      function limbMasses(mat, upper, lower) {
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; D(a, DG.sph, mat, 0, 0.22, 0, upper, upper * 1.5, upper); D(a, DG.cyl, mat, 0, -0.28, 0, lower, 0.55, lower); D(a, DG.sph, mat, 0, -0.58, 0, lower * 0.9, lower * 0.9, lower * 0.9); });
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l) { if (!l) return; D(l, DG.sph, mat, 0, -0.26, 0.02, upper, upper * 1.6, upper * 1.1); D(l, DG.cyl, mat, 0, -0.66, 0.02, lower, 0.5, lower); });
      }
      var QUAD5 = { wolf: 1, direwolf: 1, lavahound: 1, coyote: 1, bonehound: 1, boar: 1, stalker: 1 };
      if (QUAD5[kind]) {
        var coat = kind === 'bonehound' ? darkMat : kind === 'lavahound' ? darkMat : kind === 'coyote' ? m.skin : kind === 'boar' ? m.skin : kind === 'wolf' ? m.skin : darkMat;   // lane8-refill: wolf coat in its grey skin (darkMat coat read as a black mass, weakest body in frame audit)
        var light = kind === 'bonehound' ? boneMat : kind === 'lavahound' ? fireMat : kind === 'boar' ? creamMat : kind === 'coyote' ? creamMat : kind === 'wolf' ? creamMat : greyMat;
        var bulk = kind === 'direwolf' ? 1.14 : kind === 'boar' ? 1.18 : kind === 'coyote' ? 0.88 : kind === 'bonehound' ? 0.94 : 1.0;
        ell(coat, 0, 0.94, 0.34, 0.92 * bulk, 0.86 * bulk, 1.15);          // chest mass
        ell(coat, 0, 0.92, -0.52, 0.98 * bulk, 0.9 * bulk, 1.05);          // rump mass
        ell(light, 0, 0.68, 0.1, 0.72 * bulk, 0.52, 1.5);                  // belly mass (reads against ground)
        ell(coat, 0, 1.14, 0.78, 0.62 * bulk, 0.58, 0.62, 0.5, 0, 0);      // neck wedge into the head
        pair(function (s) { ell(coat, s * 0.4 * bulk, 0.98, 0.52, 0.42, 0.52, 0.6); ell(coat, s * 0.42 * bulk, 0.96, -0.62, 0.46, 0.56, 0.62); });   // shoulder + hip muscle masses
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l, li) { if (!l) return; D(l, DG.sph, coat, 0, -0.24, 0.03, 0.34 * bulk, 0.52, 0.4); D(l, DG.cyl, coat, 0, -0.64, 0.03, 0.2, 0.5, 0.2); D(l, DG.sph, light, 0, -0.92, 0.08, 0.2, 0.14, 0.26); });   // tapered legs + paws
        for (var ts = 0; ts < 3; ts++) ell(coat, 0, 1.0 + ts * 0.05, -1.18 - ts * 0.18, 0.3 - ts * 0.05, 0.3 - ts * 0.05, 0.36);   // segmented tail mass
        if (parts.head) {
          D(parts.head, DG.sph, coat, 0, 0.04, 0.3, 0.74 * bulk, 0.64, 0.82);                 // skull mass enveloping the old box head
          D(parts.head, DG.cyl, coat, 0, -0.12, 0.74, 0.4, 0.55, 0.34, Math.PI / 2.15, 0, 0); // tapered muzzle
          D(parts.head, DG.sph, darkMat, 0, -0.1, 1.02, 0.22, 0.16, 0.14);                     // nose
          D(parts.head, DG.sph, light, 0, -0.32, 0.62, 0.4, 0.2, 0.5);                         // jaw mass
          pair(function (s) { D(parts.head, DG.sph, coat, s * 0.34, -0.04, 0.26, 0.28, 0.34, 0.36); });   // cheek masses
        }
        if (kind === 'boar') { ell(m.skin, 0, 1.24, 0.5, 0.8, 0.5, 0.7); if (parts.head) D(parts.head, DG.cyl, creamMat, 0, -0.1, 0.82, 0.34, 0.14, 0.34, Math.PI / 2, 0, 0); }   // shoulder hump + snout disc mass
        if (kind === 'bonehound') { for (var vb = 0; vb < 5; vb++) ell(boneMat, 0, 1.3, 0.55 - vb * 0.26, 0.16, 0.16, 0.16); if (parts.head) D(parts.head, DG.sph, boneMat, 0, 0.1, 0.2, 0.6, 0.5, 0.6); }   // spine vertebrae + skull cap
        if (kind === 'lavahound') { pair(function (s) { ell(darkMat, s * 0.44, 1.12, 0.3, 0.3, 0.34, 0.44); ell(darkMat, s * 0.46, 1.08, -0.5, 0.32, 0.36, 0.46); }); ell(fireMat, 0, 0.72, 0.45, 0.4, 0.3, 0.5); }   // obsidian shoulder/hip rock + ember chest
        if (kind === 'direwolf') { ell(darkMat, 0, 1.16, 0.72, 0.78, 0.62, 0.7, 0.4, 0, 0); }   // boss mane mass
        if (kind === 'wolf') {   // lane8-refill: procedural wolf read — upright ears, dark saddle stripe over the grey coat, pale chest ruff, bushy tail with pale tip
          pair(function (s) { I(DG.cone, coat, s * 0.17, 1.52, 0.95, 0.13, 0.42, 0.1, -0.08, 0, s * -0.12); I(DG.cone, light, s * 0.17, 1.5, 1.0, 0.07, 0.28, 0.05, -0.08, 0, s * -0.12); });
          I(DG.box, darkMat, 0, 1.34, -0.08, 0.3, 0.09, 1.25, -0.04, 0, 0);   // saddle stripe
          ell(light, 0, 0.78, 0.82, 0.56, 0.5, 0.42);                        // chest ruff mass
          for (var wt = 0; wt < 3; wt++) ell(wt === 2 ? light : coat, 0, 1.02 + wt * 0.07, -1.32 - wt * 0.2, 0.34 - wt * 0.04, 0.34 - wt * 0.04, 0.4);   // bushy tail, pale tip
        }
        if (kind === 'stalker') { ell(darkMat, 0, 1.18, 0.55, 0.7, 0.5, 0.6, 0.4, 0, 0); pair(function (s) { ell(greyMat, s * 0.42, 0.92, -0.05, 0.22, 0.52, 1.15); for (var fa = 0; fa < 3; fa++) I(DG.box, greyMat, s * 0.48, 1.04 - fa * 0.14, 0.3 - fa * 0.28, 0.07, 0.09, 0.34, -0.15, s * 0.1, s * 0.12); }); }   // stalker shoulder hump + flank accent (lane8-refill6: frame 28 torsos read as flat near-black blocks — lifted grey flank mass + accent slices give the side depth; flank stays inside the shoulder/hip width so the silhouette is unchanged)
      } else if (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') {
        var core = kind === 'gate_guardian' ? voidMat : fireMat;
        ell(rockMat, 0, 1.22, 0, 1.25, 1.15, 1.0);                          // torso rock mass
        ell(rockMat, 0, 0.72, 0.02, 1.05, 0.7, 0.9);                        // pelvis rock mass
        pair(function (s) { ell(rockMat, s * 0.82, 1.66, 0.02, 0.62, 0.56, 0.6); ell(darkMat, s * 0.86, 1.5, 0.14, 0.44, 0.4, 0.42); });   // shoulder boulders
        ell(rockMat, 0, 2.06, 0.08, 0.62, 0.5, 0.56);                       // head rock mass
        ell(core, 0, 1.3, 0.5, 0.3, 0.38, 0.14);                            // core mass
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; D(a, DG.sph, rockMat, 0, 0.2, 0, 0.44, 0.6, 0.44); D(a, DG.cyl, rockMat, 0, -0.3, 0, 0.36, 0.55, 0.36); D(a, DG.sph, rockMat, 0, -0.62, 0.02, 0.52, 0.5, 0.52); });   // arm + fist boulders
        [parts.leg0, parts.leg1].forEach(function (l, li) { if (!l) return; l.position.x = li ? 0.34 : -0.34; D(l, DG.sph, rockMat, 0, -0.28, 0.02, 0.42, 0.6, 0.44); D(l, DG.cyl, darkMat, 0, -0.68, 0.02, 0.3, 0.5, 0.3); });   // leg rock masses on a widened stance (lane8-refill12: ±0.2 legs merged inside the capsule column, frames 45-47; ±0.34 pillars keep a centre gap below the pelvis)
      } else if (kind === 'wraith' || kind === 'shade' || kind === 'shadow_wraith') {
        var acc5 = kind === 'wraith' ? cyanMat : voidMat;
        ell(m.skin, 0, 2.2, 0, 0.85, 0.95, 0.7);                            // torso mass inside the cloak cone
        ell(m.skin, 0, 1.55, 0, 0.95, 0.8, 0.78);                           // cloak mid mass
        I(DG.cyl, m.skin, 0, 1.0, 0, 0.72, 0.7, 0.72);                      // cloak fall volume
        I(DG.cyl, m.skin, 0, 0.55, 0, 0.5, 0.55, 0.5);
        ell(m.skin, 0, 2.86, 0.02, 0.62, 0.66, 0.6);                        // hood mass around the head
        ell(kind === 'wraith' ? cyanMat : darkMat, 0, 2.78, 0.3, 0.34, 0.4, 0.16);   // face mass (lane8-refill: wraith gets a smaller frost-glow face — the big black oval read as a robot visor)
        if (kind === 'wraith') { for (var wf = -1; wf <= 1; wf++) I(DG.cone, m.skin, wf * 0.26, 0.18, -0.05, 0.2, 0.62, 0.2, Math.PI, 0, wf * 0.22); pair(function (s) { I(DG.cone, cyanMat, s * 0.56, 2.52, -0.02, 0.09, 0.4, 0.09, -0.15, 0, s * 0.3); }); }   // trailing frost wisps + shoulder frost shards: ghost silhouette, not stacked segments
        pair(function (s) { ell(m.skin, s * 0.52, 2.3, 0.02, 0.34, 0.4, 0.34); });   // shoulder masses
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; D(a, DG.cyl, m.skin, 0, -0.2, 0, 0.26, 0.55, 0.26); D(a, DG.sph, acc5, 0, -0.52, 0.04, 0.16, 0.2, 0.16); });   // sleeve volumes + claw glow
        ell(acc5, 0, 2.24, 0.4, 0.2, 0.28, 0.1);                            // chest sigil mass
      } else if (kind === 'scorpion') {
        ell(m.skin, 0, 0.62, 0.05, 1.35, 0.62, 1.5);                        // carapace mass
        ell(m.skin, 0, 0.72, 0.55, 1.0, 0.5, 0.8);                          // front shell mass
        ell(darkMat, 0, 0.5, 0.72, 0.7, 0.3, 0.4);                          // mouth mass
        pair(function (s) { ell(m.skin, s * 0.6, 0.6, 1.0, 0.5, 0.44, 0.55); ell(m.skin, s * 0.66, 0.66, 1.34, 0.34, 0.34, 0.4); });   // claw palm masses
        if (parts.tailSeg) { for (var sg5 = 0; sg5 < 3; sg5++) D(parts.tailSeg, DG.sph, m.skin, 0, 1.05 + sg5 * 0.24, -1.0 - sg5 * 0.06, 0.36 - sg5 * 0.04, 0.36 - sg5 * 0.04, 0.36 - sg5 * 0.04); D(parts.tailSeg, DG.cone, venomMat, 0, 1.86, -1.14, 0.16, 0.5, 0.16, 0.45, 0, 0); }   // tail segment masses + stinger
        [parts.leg0, parts.leg1, parts.leg2, parts.leg3].forEach(function (l) { if (l) { D(l, DG.cyl, darkMat, 0, -0.3, 0, 0.18, 0.5, 0.18); } });
      } else if (kind === 'crab') {
        ell(m.skin, 0, 0.6, 0, 1.9, 0.62, 1.25);                            // shell mass
        ell(m.skin, 0, 0.78, 0.1, 1.5, 0.42, 0.95);                         // shell crown mass
        ell(creamMat, 0, 0.44, 0.55, 1.1, 0.3, 0.5);                        // underside mass
        [parts.claw0, parts.claw1].forEach(function (cl, ci) { if (!cl) return; var s = ci ? 1 : -1; D(cl, DG.sph, m.skin, s * 0.16, 0.3, 0.3, 0.44, 0.5, 0.4); D(cl, DG.cyl, m.skin, s * 0.08, 0.1, 0.14, 0.2, 0.4, 0.2, 1.1, 0, s * -0.4); });   // claw palm + arm masses
        (parts.clegs || []).forEach(function (l) { D(l, DG.cyl, m.skin, 0.3, -0.14, 0, 0.14, 0.55, 0.14, 0, 0, 0.9); D(l, DG.cyl, darkMat, 0.52, -0.36, 0, 0.11, 0.45, 0.11, 0, 0, 0.35); });   // two-segment leg volumes
      } else if (kind === 'gull') {
        ell(m.skin, 0, 1.18, 0.05, 0.85, 0.75, 1.5);                        // body mass
        ell(greyMat, 0, 1.3, -0.15, 0.8, 0.55, 1.2);                        // back mass
        ell(creamMat, 0, 1.02, 0.42, 0.62, 0.5, 0.7);                       // chest mass
        if (parts.head) { D(parts.head, DG.sph, m.skin, 0, 0, 0.06, 0.52, 0.48, 0.56); D(parts.head, DG.sph, creamMat, 0, -0.12, 0.2, 0.4, 0.3, 0.34); }   // head + throat masses
        [parts.wing0, parts.wing1].forEach(function (wg, wi) { if (!wg) return; var s = wi ? 1 : -1; D(wg, DG.sph, greyMat, s * 0.5, 0, -0.08, 0.9, 0.16, 0.6); D(wg, DG.sph, greyMat, s * 1.05, 0.02, -0.26, 0.6, 0.12, 0.42); });   // wing volume masses
        ell(greyMat, 0, 1.22, -0.78, 0.5, 0.16, 0.42, 0.25, 0, 0);          // tail mass
      } else if (kind === 'drone') {
        ell(m.skin, 0, 1.3, 0, 1.15, 0.8, 1.0);                             // chassis mass
        ell(darkMat, 0, 1.58, -0.05, 0.7, 0.4, 0.7);                        // top housing mass
        ell(steelMat, 0, 1.02, 0.08, 0.6, 0.3, 0.6);                        // belly mass
        pair(function (s) { ell(steelMat, s * 0.62, 1.3, 0.05, 0.3, 0.44, 0.55); });   // side pod masses
        ell(cyanMat, 0, 1.32, 0.46, 0.34, 0.34, 0.16);                      // eye mass
        [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) { ell(darkMat, p[0] * 0.78, 1.66, p[1] * 0.78, 0.2, 0.14, 0.2); });   // rotor hub masses
      } else if (kind === 'skeleton') {
        // Skeleton fix (2026-11-29, Israel: "Citadel skeleton looks like a pill"): no solid
        // chest/pelvis/abdomen masses and no capsule core — an open ribcage over a spine,
        // separate hip bones, and thin limb bones with joint knobs. Timing/stats untouched.
        if (parts.body) parts.body.visible = false;                          // kill the capsule core
        I(DG.cyl, boneMat, 0, 1.32, 0.3, 0.09, 0.72, 0.09);                  // sternum
        for (var vb = 0; vb < 5; vb++) I(DG.sph, boneMat, 0, 1.62 - vb * 0.17, -0.08, 0.13, 0.13, 0.13);   // spine vertebrae
        pair(function (s) {
          I(DG.box, boneMat, s * 0.3, 1.7, 0.28, 0.44, 0.07, 0.08, 0, s * -0.15, s * 0.3);   // clavicles
          ell(boneMat, s * 0.26, 0.9, 0.05, 0.3, 0.34, 0.26, 0, 0, s * -0.25);               // hip bones
          ell(boneMat, s * 0.54, 1.62, 0.02, 0.2, 0.2, 0.2);                                 // shoulder joints
        });
        I(DG.box, boneMat, 0, 0.92, -0.05, 0.2, 0.24, 0.16);                 // sacrum
        [parts.leg0, parts.leg1].forEach(function (l, li) { if (l) { l.scale.set(0.6, 1, 0.6); l.position.x = li ? 0.27 : -0.27; } });   // thin leg bones, widened stance (lane8: ±0.2 merged into one spike from the front)
        [parts.arm0, parts.arm1].forEach(function (a) { if (!a) return; a.scale.set(0.66, 1, 0.66); D(a, DG.sph, boneMat, 0, -0.3, 0, 0.16, 0.16, 0.16); D(a, DG.sph, boneMat, 0, -0.58, 0, 0.15, 0.15, 0.15); });   // thin arms + elbow/wrist knobs
        if (parts.sword) parts.sword.scale.set(1.52, 1, 1.52);               // counter-scale: sword keeps its size on the thinned arm
        if (parts.arm1) parts.arm1.children.forEach(function (c) { if (c.isMesh) c.scale.x *= 1.52, c.scale.z *= 1.52; });   // shield keeps its size
        [parts.leg0, parts.leg1].forEach(function (l) { if (!l) return; D(l, DG.sph, boneMat, 0, -0.5, 0.03, 0.17, 0.17, 0.17); D(l, DG.sph, boneMat, 0, -0.92, 0.05, 0.14, 0.12, 0.2); });   // knee + ankle knobs
        if (parts.head) { D(parts.head, DG.sph, boneMat, 0, 0.04, 0.04, 0.56, 0.6, 0.54); D(parts.head, DG.sph, boneMat, 0, -0.24, 0.16, 0.4, 0.26, 0.34); pair(function (s) { D(parts.head, DG.box, boneMat, s * 0.2, -0.08, 0.24, 0.14, 0.1, 0.1); }); }   // skull + jaw + cheekbones
      } else {   // humanoid plans: mummy, imp, spitter, mugger, cultist
        var cloth = kind === 'mummy' ? boneMat : m.skin;
        ell(cloth, 0, 1.32, 0.02, 0.88, 0.85, 0.62);                        // chest mass
        ell(cloth, 0, 0.92, 0.02, 0.78, 0.6, 0.56);                         // pelvis mass
        I(DG.cyl, cloth, 0, 1.08, 0.02, 0.62, 0.5, 0.5);                    // abdomen volume
        pair(function (s) { ell(cloth, s * 0.56, 1.62, 0.05, 0.4, 0.36, 0.38); });   // shoulder masses
        limbMasses(cloth, 0.3, 0.22);                                        // arm + leg volumes on the animated parts
        if (parts.head) { D(parts.head, DG.sph, cloth, 0, 0.02, 0.05, 0.6, 0.62, 0.58); D(parts.head, DG.sph, cloth, 0, -0.24, 0.16, 0.42, 0.28, 0.36); }   // skull + jaw masses
        if (kind === 'cultist') { pair(function (s) { I(DG.cyl, m.skin, s * 0.27, 0.55, 0, 0.38, 0.9, 0.6); }); ell(darkMat, 0, 2.3, 0, 0.56, 0.7, 0.52); }   // robe volumes split per leg + hood mass (lane8-refill12: single robe cylinder bridged both legs, frame 49)
        if (kind === 'mugger') { ell(darkMat, 0, 2.16, 0, 0.56, 0.6, 0.52); ell(darkMat, 0, 1.3, -0.3, 0.7, 0.8, 0.3); }   // hood + backpack masses
        if (kind === 'imp') { pair(function (s) { ell(darkMat, s * 0.72, 1.8, -0.34, 0.5, 0.7, 0.14, 0.4, s * -0.15, s * 0.5); }); ell(fireMat, 0, 1.3, 0.36, 0.3, 0.36, 0.12); }   // wing membranes + ember chest
        if (kind === 'spitter') { ell(venomMat, 0, 1.5, -0.36, 0.55, 0.65, 0.4); ell(m.skin, 0, 1.86, 0.14, 0.6, 0.5, 0.55); }   // venom sac + throat masses
        if (kind === 'mummy') { ell(goldMat, 0, 1.48, 0.42, 0.3, 0.36, 0.12); [parts.leg0, parts.leg1].forEach(function (l, li) { if (l) l.position.x = li ? 0.27 : -0.27; }); }   // chest medallion mass + widened stance (lane8-refill6: ±0.2 legs merged under the skirt stack; ±0.27 matches the skeleton leg read, panels/rings ride the legs)
        if (kind === 'imp' || kind === 'spitter' || kind === 'mugger' || kind === 'cultist') { [parts.leg0, parts.leg1].forEach(function (l, li) { if (l) l.position.x = li ? 0.27 : -0.27; }); }   // lane8-refill11: widened stance so the leg-parented panels keep a centre gap (frames 39/40: ±0.2 legs merged under the static skirt stack); lane8-refill12: mugger/cultist widened too (frames 50b/49)
      }
    }

    /* GLB DETAIL R4 (2026-11-29) + BONE TRACKING (lane 01R3): the wolf/direwolf GLB swap hides
       the procedural inner, which also hid every R2/R3 detail layer on the shipped body. This
       adornment survives the swap: collar, mane slice stack, back-rim slices, tail plume, shin
       bands; direwolf adds crown spikes + chest plate + flank stripes. Each part is authored in
       holder space (ground y=0, back ~1.05, +z forward after the host rotY), then attached to
       its rig bone (head/neck/chest/spine/tail/legs) with Object3D.attach so the bind placement
       is preserved exactly and the part follows idle/walk/run/lunge articulation. A missing
       bone falls back cleanly to holder (root) parenting — the pre-01R3 behaviour. The wolf
       GLB rig is German-named (Kopf/Hals/Brust/Bauch/Becken/Schwanz, Unterarm/Unterschenkel);
       English aliases cover a re-exported rig. Shared DG geos + kit mats only. */
    function buildGlbDetailR4(kind, holder, parts, clone) {
      var det = parts.glbDetail = [];
      var bones = {};
      // GLTFLoader sanitizes node names (dots stripped: 'Bauch.001' -> 'Bauch001'); index both forms
      if (clone) clone.traverse(function (nd) { if (nd.isBone && nd.name && !bones[nd.name]) { bones[nd.name] = nd; var flat = nd.name.replace(/\./g, ''); if (!bones[flat]) bones[flat] = nd; } });
      var SLOTS = {
        head: ['Kopf', 'Kopf.002', 'head', 'Head'],   // Kopf is the skull joint the bite thrust rotates (lane02r glbBones.head); Kopf.002 is its parent and lags the thrust (01R5 frame-verified)
        neck: ['Hals', 'neck', 'Neck'],
        chest: ['Brust', 'chest', 'Chest'],
        chestFront: ['Bauch.003', 'Brust', 'chest', 'Chest'],   // chest-front skin rides Bauch.003 (Brust's front child); Brust alone swings the plate off the chest in the lunge (01R5)
        spineMid: ['Bauch.001', 'Bauch', 'spine', 'Spine'],
        spineBack: ['Bauch', 'Becken', 'pelvis', 'Hips'],
        pelvis: ['Becken', 'Becken.002', 'pelvis', 'Hips'],
        tail: ['Schwanz', 'tail', 'Tail'],
        tailMid: ['Schwanz.001', 'Schwanz.002', 'tailMid'],
        tailTip: ['Schwanz.002', 'Schwanz.003', 'Schwanz.001', 'tailTip'],
        tailEnd: ['Schwanz.003', 'Schwanz.002', 'tailEnd'],   // measurement only (tail segment midpoints), no part slot
        legFL: ['Unterarm_L', 'frontLegL', 'legFL'],
        legFR: ['Unterarm_R', 'frontLegR', 'legFR'],
        legHL: ['Unterschenkel_L', 'hindLegL', 'legHL'],
        legHR: ['Unterschenkel_R', 'hindLegR', 'legHR']
      };
      function boneFor(slot) { var c = SLOTS[slot] || []; for (var i = 0; i < c.length; i++) { var b = bones[c[i]] || bones[c[i].replace(/\./g, '')]; if (b) return b; } return null; }
      function D(slot, geo, mat, x, y, z, sx, sy, sz, rx, ry, rz) { var mm = dmesh(geo, mat, x, y, z, sx, sy, sz, rx, ry, rz); mm.userData.glbSlot = slot; holder.add(mm); det.push(mm); return mm; }
      // bone-seated placement (01R5): parts whose authored holder coords sat off the skin
      // (collar at the jaw, crown over the muzzle, chest plate ahead of the chest, flank
      // stripes outside the body, tail cones oversized/wrong-axis) are seated relative to
      // their bone origins measured at build; attach() then preserves that contact in motion.
      if (clone) clone.updateWorldMatrix(true, true);   // bones live in the clone subtree (sibling of holder): refresh before measuring origins
      holder.updateWorldMatrix(true, true);
      var boneLocal = function (slot) { var b = boneFor(slot); if (!b) return null; var v = new THREE.Vector3(); b.getWorldPosition(v); return holder.worldToLocal(v); };
      var boss = kind === 'direwolf';
      var acc = boss ? fireMat : goldMat;
      var neckP = boneLocal('neck');
      if (neckP) { D('neck', DG.torus, acc, neckP.x, neckP.y + 0.09, neckP.z + 0.07, 0.34, 0.34, 0.34, 0.5, 0, 0); D('neck', DG.sph, acc, neckP.x, neckP.y - 0.09, neckP.z + 0.16, 0.08, 0.12, 0.04); }
      else { D('neck', DG.torus, acc, 0, 0.88, 0.4, 0.34, 0.34, 0.34, 0.5, 0, 0); D('neck', DG.sph, acc, 0, 0.7, 0.49, 0.08, 0.12, 0.04); }
      // mane + back-rim slices seated on their bones (01R5): authored holder coords left a
      // visible gap above the back once the spine flexed in run/lunge frames.
      var maneSlots = ['neck', 'neck', 'chest', 'chest'];
      for (var i = 0; i < 4; i++) { var mp = boneLocal(maneSlots[i]); if (mp) D(maneSlots[i], DG.box, darkMat, mp.x, mp.y + 0.07, mp.z + 0.04 - i * 0.03, (boss ? 0.5 : 0.4) - i * 0.04, 0.06, 0.14, -0.15, 0, 0); else D(maneSlots[i], DG.box, darkMat, 0, 0.87 - i * 0.03, 0.38 - i * 0.12, (boss ? 0.5 : 0.4) - i * 0.04, 0.06, 0.14, -0.15, 0, 0); }
      var rimSlots = ['chest', 'chest', 'spineMid', 'spineBack', 'pelvis'];
      for (var r = 0; r < 5; r++) { var rp = boneLocal(rimSlots[r]); if (rp) D(rimSlots[r], DG.box, acc, rp.x, rp.y + 0.055, rp.z + (r === 0 ? 0.05 : r === 1 ? -0.04 : 0), 0.26 - r * 0.02, 0.05, 0.16, -0.15, 0, 0); else D(rimSlots[r], DG.box, acc, 0, 0.86 - r * 0.015, 0.12 - r * 0.17, 0.26 - r * 0.02, 0.05, 0.16, -0.15, 0, 0); }
      // tail plume: small cones on each tail segment midpoint, axis along the segment (down/back)
      var tailSlots = ['tail', 'tailMid', 'tailTip'];
      var tailPts = [boneLocal('tail'), boneLocal('tailMid'), boneLocal('tailTip'), boneLocal('tailEnd')];
      for (var t = 0; t < 3; t++) {
        var pa = tailPts[t], pb = tailPts[t + 1];
        if (pa && pb) D(tailSlots[t], DG.cone, darkMat, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2 + 0.015, (pa.z + pb.z) / 2, 0.09 - t * 0.015, 0.2, 0.09 - t * 0.015, -2.5, 0, 0);
        else D(tailSlots[t], DG.cone, darkMat, 0, 0.68 - t * 0.14, -0.6 - t * 0.08, 0.09 - t * 0.015, 0.2, 0.09 - t * 0.015, -2.5, 0, 0);
      }
      var cfP = boneLocal('chestFront');
      if (cfP) D('chestFront', DG.box, creamMat, cfP.x, cfP.y - 0.34, cfP.z + 0.12, 0.26, 0.18, 0.12, 0.15, 0, 0);   // chest bib
      else D('chestFront', DG.box, creamMat, 0, 0.66, 0.37, 0.26, 0.18, 0.12, 0.15, 0, 0);
      // shin bands (01R4): centred on the real GLB leg segments (rig-measured, holder space:
      // forearm elbow->paw midpoint, hind knee->hock midpoint; ring axis aligned to each segment)
      D('legFL', DG.torus, acc, 0.14, 0.16, 0.2, 0.2, 0.2, 0.2, 1.74, 0, 0);
      D('legFR', DG.torus, acc, -0.13, 0.16, 0.2, 0.2, 0.2, 0.2, 1.74, 0, 0);
      D('legHL', DG.torus, acc, 0.14, 0.3, -0.48, 0.2, 0.2, 0.2, -0.98, 0, 0);
      D('legHR', DG.torus, acc, -0.13, 0.3, -0.48, 0.2, 0.2, 0.2, -0.98, 0, 0);
      if (boss) {
        var headP = boneLocal('head');
        for (var c = -1; c <= 1; c++) { if (headP) D('head', DG.cone, acc, headP.x + c * 0.09, headP.y + 0.2, headP.z + 0.03, 0.06, 0.22, 0.06, -0.15, 0, c * 0.12); else D('head', DG.cone, acc, c * 0.09, 1.07, 0.45, 0.06, 0.22, 0.06, -0.15, 0, c * 0.12); }   // crown spikes on the skull
        if (cfP) D('chestFront', DG.box, darkMat, cfP.x, cfP.y - 0.22, cfP.z + 0.16, 0.34, 0.28, 0.08, 0.1, 0, 0);   // boss chest plate
        else D('chestFront', DG.box, darkMat, 0, 0.78, 0.41, 0.34, 0.28, 0.08, 0.1, 0, 0);
        var chestP = boneLocal('chest');
        [-1, 1].forEach(function (s) { if (chestP) D('chest', DG.box, acc, chestP.x + s * 0.19, chestP.y + 0.01, chestP.z + 0.02, 0.04, 0.18, 0.18, 0, s * 0.1, s * 0.15); else D('chest', DG.box, acc, s * 0.19, 0.82, 0.08, 0.04, 0.18, 0.18, 0, s * 0.1, s * 0.15); });   // flank stripes on the ribs
      }
      // R5 body masses on the GLB body (2026-11-29): ellipsoid mane/chest/spine volumes so the
      // shipped wolf reads as a body with mass, not a real wolf wearing orange slice blocks.
      var maneP = boneLocal('neck'); if (maneP) D('neck', DG.sph, darkMat, maneP.x, maneP.y + 0.03, maneP.z - 0.02, boss ? 0.42 : 0.34, boss ? 0.36 : 0.3, 0.42); else D('neck', DG.sph, darkMat, 0, 0.9, 0.3, 0.34, 0.3, 0.42);
      var chestP5 = boneLocal('chest'); if (chestP5) D('chest', DG.sph, darkMat, chestP5.x, chestP5.y + 0.02, chestP5.z, boss ? 0.4 : 0.34, 0.3, 0.44); else D('chest', DG.sph, darkMat, 0, 0.86, 0.08, 0.34, 0.3, 0.44);
      var spineP5 = boneLocal('spineMid'); if (spineP5) D('spineMid', DG.sph, darkMat, spineP5.x, spineP5.y + 0.02, spineP5.z, 0.32, 0.26, 0.4); else D('spineMid', DG.sph, darkMat, 0, 0.84, -0.12, 0.32, 0.26, 0.4);
      var pelvP5 = boneLocal('pelvis'); if (pelvP5) D('pelvis', DG.sph, darkMat, pelvP5.x, pelvP5.y + 0.01, pelvP5.z, 0.34, 0.28, 0.4); else D('pelvis', DG.sph, darkMat, 0, 0.82, -0.32, 0.34, 0.28, 0.4);
      if (cfP) D('chestFront', DG.sph, creamMat, cfP.x, cfP.y - 0.3, cfP.z + 0.1, 0.24, 0.3, 0.16); else D('chestFront', DG.sph, creamMat, 0, 0.64, 0.38, 0.24, 0.3, 0.16);
      // attach to bones at bind pose; absent bone -> stays holder-parented (clean fallback)
      holder.updateWorldMatrix(true, true);
      var tracked = 0, slotBone = {};
      det.forEach(function (mm) {
        var b = boneFor(mm.userData.glbSlot);
        slotBone[mm.userData.glbSlot] = b ? b.name : null;
        if (b) { b.attach(mm); mm.userData.glbBone = b.name; tracked++; } else mm.userData.glbBone = null;
      });
      parts.glbTrack = { tracked: tracked, fallback: det.length - tracked, total: det.length, bones: slotBone };
      return det;
    }

    // per-type weapons, armor and silhouette details (existing shared geos/mats only)
    function buildDetails(kind, inner, parts, m) {
      var W = new THREE.Group(); inner.add(W); parts.weapon = W;
      function clawSet(parent, x, y, z) { for (var i = -1; i <= 1; i++) parent.add(dmesh(DG.cone, boneMat, x + i * 0.07, y, z, 0.05, 0.22, 0.05, Math.PI / 2.3, 0, 0)); }
      if (kind === 'skeleton') {
        // slim ribcage torso + skull jaw + citadel plume; sword in the right hand, shield on the left
        if (parts.body) parts.body.scale.set(0.66, 1, 0.66);
        if (parts.head) parts.head.scale.setScalar(1.18);
        inner.add(dmesh(DG.box, boneMat, 0, 1.78, 0.16, 0.3, 0.12, 0.24));
        inner.add(dmesh(DG.cyl, boneMat, 0, 1.15, -0.05, 0.12, 0.9, 0.12));
        for (var r = 0; r < 3; r++) inner.add(dmesh(DG.torus, boneMat, 0, 1.5 - r * 0.24, 0.02, 1.02 - r * 0.07, 1.02 - r * 0.07, 0.62, 0.3, 0, 0));
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.sph, boneMat, s * 0.52, 1.62, 0, 0.2, 0.16, 0.2)); });
        inner.add(dmesh(DG.cone, voidMat, 0, 2.48, -0.05, 0.18, 0.44, 0.18, -0.4, 0, 0));
        if (parts.arm0) { var sw = new THREE.Group(); sw.position.set(0, -0.5, 0); sw.rotation.x = -0.9;
          sw.add(dmesh(DG.box, steelMat, 0, -0.55, 0, 0.11, 1.1, 0.03)); sw.add(dmesh(DG.cone, steelMat, 0, -1.18, 0, 0.11, 0.22, 0.03, Math.PI, 0, 0)); sw.add(dmesh(DG.box, goldMat, 0, 0.02, 0, 0.36, 0.06, 0.06)); sw.add(dmesh(DG.cyl, woodMat, 0, 0.12, 0, 0.08, 0.2, 0.08));
          parts.arm0.add(sw); parts.sword = sw; }
        if (parts.arm1) { var sh = dmesh(DG.cyl, steelMat, 0, -0.45, 0.14, 0.78, 0.9, 0.07, Math.PI / 2, 0, 0); parts.arm1.add(sh);
          parts.arm1.add(dmesh(DG.sph, goldMat, 0, -0.45, 0.2, 0.2, 0.2, 0.1)); }
        if (parts.arm0) { var skh = new THREE.Group(); skh.position.set(0, -0.62, 0.1); skh.add(dmesh(DG.sph, boneMat, 0, 0, 0, 0.3, 0.34, 0.32)); skh.add(dmesh(DG.box, boneMat, 0, -0.2, 0.04, 0.2, 0.12, 0.22)); [-0.07, 0.07].forEach(function (x) { skh.add(dmesh(DG.sph, voidMat, x, 0.03, 0.15, 0.07, 0.09, 0.05)); }); skh.visible = false; parts.arm0.add(skh); parts.skullHand = skh;
          var bnh = new THREE.Group(); bnh.position.set(0, -0.62, 0.1); bnh.add(dmesh(DG.cyl, boneMat, 0, 0, 0, 0.09, 0.5, 0.09)); [-0.25, 0.25].forEach(function (y) { [-0.07, 0.07].forEach(function (x) { bnh.add(dmesh(DG.sph, boneMat, x, y, 0, 0.13, 0.13, 0.13)); }); }); bnh.visible = false; parts.arm0.add(bnh); parts.boneHand = bnh; }   // skull/bone-throw telegraph props (shown only in throw windup)
      } else if (kind === 'imp') {
        [-1, 1].forEach(function (s) { var wg = dmesh(DG.cone, darkMat, s * 0.55, 1.75, -0.3, 0.5, 0.9, 0.08, 0.5, 0, s * 0.7); inner.add(wg); });
        if (parts.arm0) clawSet(parts.arm0, 0, -0.52, 0.05);
        if (parts.arm1) clawSet(parts.arm1, 0, -0.52, 0.05);
        var fo = dmesh(DG.sph, fireMat, 0, 0.55, 0.75, 0.3, 0.3, 0.3); inner.add(fo); parts.orb = fo;
        inner.add(dmesh(DG.cone, m.skin, 0, 0.55, -0.55, 0.12, 0.6, 0.12, 2.4, 0, 0));
      } else if (kind === 'mummy') {
        for (var b = 0; b < 4; b++) inner.add(dmesh(DG.box, boneMat, 0, 1.55 - b * 0.28, 0.3, 0.62, 0.1, 0.2, 0, 0, (b % 2 ? 0.16 : -0.16)));
        inner.add(dmesh(DG.sph, goldMat, 0, 1.5, 0.42, 0.18, 0.24, 0.08));
        if (parts.arm0) clawSet(parts.arm0, 0, -0.52, 0.05);
        if (parts.arm1) clawSet(parts.arm1, 0, -0.52, 0.05);
      } else if (kind === 'wraith') {
        inner.add(dmesh(DG.cone, m.skin, 0, 3.05, -0.05, 0.55, 0.6, 0.55, 0.25, 0, 0));   // lane8-refill: frost hood in skin (dark cap read robotic)
        for (var c = -1; c <= 1; c++) inner.add(dmesh(DG.cone, cyanMat, c * 0.18, 3.25, 0.05, 0.07, 0.3, 0.07));   // frost crown shards (was void purple, off-palette for a Frost Wraith)
        var vo = dmesh(DG.sph, cyanMat, 0.55, 2.0, 0.55, 0.34, 0.34, 0.34); inner.add(vo); parts.orb = vo;
        inner.add(dmesh(DG.torus, cyanMat, 0.55, 2.0, 0.55, 0.5, 0.5, 0.5, 1.1, 0, 0));
        for (var t2 = -1; t2 <= 1; t2++) inner.add(dmesh(DG.cone, m.skin, t2 * 0.3, 0.45, 0, 0.22, 0.7, 0.22, Math.PI, 0, t2 * 0.2));
      } else if (kind === 'stalker') {
        for (var sp = 0; sp < 4; sp++) inner.add(dmesh(DG.cone, darkMat, 0, 1.3, -0.5 + sp * 0.35, 0.14, 0.4, 0.14, -0.3, 0, 0));
        clawSet(inner, -0.32, 0.12, 0.75); clawSet(inner, 0.32, 0.12, 0.75);
        inner.add(dmesh(DG.cyl, m.skin, 0, 1.0, -1.15, 0.1, 0.8, 0.1, 1.9, 0, 0));
      } else if (kind === 'wolf') {
        inner.add(dmesh(DG.box, m.skin, 0, 0.98, 1.35, 0.34, 0.26, 0.45));
        inner.add(dmesh(DG.box, darkMat, 0, 1.18, -0.1, 0.5, 0.14, 1.1));
        inner.add(dmesh(DG.cyl, m.skin, 0, 1.05, -1.2, 0.12, 0.85, 0.12, 2.0, 0, 0));
        [-0.08, 0.08].forEach(function (x) { inner.add(dmesh(DG.cone, boneMat, x, 0.85, 1.5, 0.05, 0.16, 0.05, Math.PI, 0, 0)); });
      } else if (kind === 'golem') {
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.box, rockMat, s * 0.62, 1.75, 0, 0.45, 0.3, 0.5, 0, 0, s * 0.15)); });
        inner.add(dmesh(DG.box, rockMat, 0, 1.25, 0.32, 0.8, 0.7, 0.18));
        inner.add(dmesh(DG.box, fireMat, 0, 1.3, 0.43, 0.1, 0.5, 0.03, 0, 0, 0.3));
        inner.add(dmesh(DG.box, fireMat, -0.2, 1.05, 0.43, 0.07, 0.34, 0.03, 0, 0, -0.4));
        if (parts.arm0) parts.arm0.add(dmesh(DG.sph, rockMat, 0, -0.58, 0, 0.42, 0.42, 0.42));
        if (parts.arm1) parts.arm1.add(dmesh(DG.sph, rockMat, 0, -0.58, 0, 0.42, 0.42, 0.42));
        inner.add(dmesh(DG.box, rockMat, 0, 2.18, 0.22, 0.55, 0.12, 0.2));
      } else if (kind === 'spitter') {
        var sac = dmesh(DG.sph, venomMat, 0, 1.55, -0.3, 0.5, 0.6, 0.4); inner.add(sac); parts.orb = sac;
        inner.add(dmesh(DG.cone, m.skin, 0, 1.95, 0.4, 0.16, 0.35, 0.16, Math.PI / 2.4, 0, 0));
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.sph, venomMat, s * 0.3, 1.85, 0.18, 0.14, 0.14, 0.14)); });
        if (parts.arm0) clawSet(parts.arm0, 0, -0.52, 0.05);
        if (parts.arm1) clawSet(parts.arm1, 0, -0.52, 0.05);
      } else if (kind === 'scorpion') {
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.sph, m.skin, s * 0.55, 0.55, 1.0, 0.3, 0.26, 0.34)); inner.add(dmesh(DG.cone, boneMat, s * 0.55, 0.55, 1.3, 0.1, 0.3, 0.1, Math.PI / 2, 0, 0)); });
        var seg = new THREE.Group(); inner.add(seg); parts.tailSeg = seg;
        seg.add(dmesh(DG.sph, m.skin, 0, 0.95, -0.95, 0.3, 0.3, 0.3)); seg.add(dmesh(DG.sph, m.skin, 0, 1.3, -1.1, 0.24, 0.24, 0.24));
        seg.add(dmesh(DG.cone, venomMat, 0, 1.62, -1.05, 0.12, 0.42, 0.12, 0.5, 0, 0));
      } else if (kind === 'direwolf' || kind === 'lavahound' || kind === 'coyote' || kind === 'bonehound') {
        // wolf body plan, per-kind identity (direwolf swaps to the darkened GLB body when the host loads it)
        inner.add(dmesh(DG.box, m.skin, 0, 0.98, 1.35, kind === 'coyote' ? 0.26 : 0.36, 0.26, 0.45));
        inner.add(dmesh(DG.cyl, m.skin, 0, 1.05, -1.2, 0.12, 0.85, 0.12, 2.0, 0, 0));
        var fangL = kind === 'direwolf' ? 0.26 : kind === 'bonehound' ? 0.22 : 0.16;
        [-0.08, 0.08].forEach(function (x) { inner.add(dmesh(DG.cone, boneMat, x, 0.85, 1.5, 0.05, fangL, 0.05, Math.PI, 0, 0)); });
        if (kind === 'direwolf') { inner.add(dmesh(DG.box, darkMat, 0, 1.24, 0.35, 0.62, 0.22, 1.3)); inner.add(dmesh(DG.box, darkMat, 0, 1.18, -0.5, 0.5, 0.16, 0.8)); }   // heavy dark mane
        if (kind === 'lavahound') { inner.add(dmesh(DG.box, fireMat, 0, 1.22, 0.2, 0.08, 0.05, 0.7)); inner.add(dmesh(DG.box, fireMat, -0.16, 1.16, -0.35, 0.06, 0.05, 0.45, 0, 0, 0.3)); inner.add(dmesh(DG.sph, fireMat, 0, 1.32, -1.55, 0.14, 0.14, 0.14)); }   // ember cracks + tail ember
        if (kind === 'bonehound') { for (var rb = 0; rb < 3; rb++) inner.add(dmesh(DG.torus, boneMat, 0, 0.92, 0.35 - rb * 0.32, 0.86 - rb * 0.05, 0.86 - rb * 0.05, 0.5, 0, 0, 0)); inner.add(dmesh(DG.box, boneMat, 0, 1.06, 1.05, 0.3, 0.18, 0.5)); }   // exposed bone ribs + skull plate
      } else if (kind === 'boar') {
        inner.add(dmesh(DG.cyl, m.skin, 0, 0.92, 1.42, 0.3, 0.2, 0.3, Math.PI / 2, 0, 0));   // snout disc
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.cone, boneMat, s * 0.2, 0.82, 1.45, 0.06, 0.3, 0.06, -0.5, 0, s * 0.35)); });   // tusks
        for (var br = 0; br < 4; br++) inner.add(dmesh(DG.cone, darkMat, 0, 1.3, 0.55 - br * 0.36, 0.12, 0.34, 0.12, -0.25, 0, 0));   // bristle ridge
        inner.add(dmesh(DG.torus, m.skin, 0, 1.05, -1.05, 0.22, 0.22, 0.22, 0.4, 0, 0));   // curled tail
      } else if (kind === 'shade' || kind === 'shadow_wraith') {
        // wraith body plan: shade is the small fast cut, shadow_wraith the crowned boss cut
        inner.add(dmesh(DG.cone, darkMat, 0, 3.05, -0.05, 0.55, 0.6, 0.55, 0.25, 0, 0));
        if (kind === 'shadow_wraith') for (var c2 = -2; c2 <= 2; c2++) inner.add(dmesh(DG.cone, voidMat, c2 * 0.16, 3.28, 0.05, 0.07, 0.36, 0.07));
        var so = dmesh(DG.sph, voidMat, 0.55, 2.0, 0.55, kind === 'shadow_wraith' ? 0.42 : 0.28, kind === 'shadow_wraith' ? 0.42 : 0.28, kind === 'shadow_wraith' ? 0.42 : 0.28); inner.add(so); parts.orb = so;
        inner.add(dmesh(DG.torus, voidMat, 0.55, 2.0, 0.55, 0.5, 0.5, 0.5, 1.1, 0, 0));
        for (var t3 = -1; t3 <= 1; t3++) inner.add(dmesh(DG.cone, m.skin, t3 * 0.3, 0.45, 0, 0.22, 0.7, 0.22, Math.PI, 0, t3 * 0.2));
      } else if (kind === 'magmagolem' || kind === 'gate_guardian') {
        // golem body plan: magma cracks vs void-cracked gate stone
        var crackMat = kind === 'magmagolem' ? fireMat : voidMat;
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.box, rockMat, s * 0.62, 1.75, 0, 0.48, 0.32, 0.52, 0, 0, s * 0.15)); });
        inner.add(dmesh(DG.box, rockMat, 0, 1.25, 0.32, 0.85, 0.72, 0.18));
        inner.add(dmesh(DG.box, crackMat, 0, 1.32, 0.43, 0.12, 0.55, 0.03, 0, 0, 0.3));
        inner.add(dmesh(DG.box, crackMat, -0.22, 1.05, 0.43, 0.08, 0.38, 0.03, 0, 0, -0.4));
        inner.add(dmesh(DG.box, crackMat, 0.24, 1.5, 0.43, 0.07, 0.3, 0.03, 0, 0, 0.5));
        if (parts.arm0) parts.arm0.add(dmesh(DG.sph, rockMat, 0, -0.58, 0, 0.46, 0.46, 0.46));
        if (parts.arm1) parts.arm1.add(dmesh(DG.sph, rockMat, 0, -0.58, 0, 0.46, 0.46, 0.46));
        inner.add(dmesh(DG.box, rockMat, 0, 2.18, 0.22, 0.58, 0.12, 0.2));
        if (kind === 'gate_guardian') for (var gc = -1; gc <= 1; gc++) inner.add(dmesh(DG.cone, rockMat, gc * 0.2, 2.42, 0.1, 0.09, 0.3, 0.09));   // gate-stone crown spikes
        if (kind === 'magmagolem') inner.add(dmesh(DG.sph, fireMat, 0, 1.32, 0.46, 0.16, 0.2, 0.06));   // molten core
      } else if (kind === 'mugger') {
        inner.add(dmesh(DG.cone, darkMat, 0, 2.28, -0.02, 0.42, 0.5, 0.42, 0.2, 0, 0));   // hood
        inner.add(dmesh(DG.box, darkMat, 0, 1.05, 0.38, 0.3, 0.22, 0.1));   // belt pouch
        if (parts.arm0) { var shiv = new THREE.Group(); shiv.position.set(0, -0.5, 0.05); shiv.rotation.x = -0.9;   // lane02r5: spawn pose matches the attack-cycle guard pose (was -0.7: 0.2 rad pop on the first chase->windup)
          shiv.add(dmesh(DG.box, steelMat, 0, -0.3, 0, 0.07, 0.5, 0.02)); shiv.add(dmesh(DG.cyl, woodMat, 0, -0.02, 0, 0.06, 0.14, 0.06));
          parts.arm0.add(shiv); parts.sword = shiv; }
      } else if (kind === 'cultist') {
        inner.add(dmesh(DG.cone, darkMat, 0, 2.42, -0.02, 0.4, 0.75, 0.4, 0.15, 0, 0));   // tall ritual hood
        inner.add(dmesh(DG.cone, m.skin, 0, 0.5, 0, 0.55, 1.0, 0.55, Math.PI, 0, 0));   // robe skirt
        inner.add(dmesh(DG.torus, voidMat, 0, 1.45, 0.35, 0.3, 0.3, 0.3, 0.4, 0, 0));   // ritual sigil ring
        if (parts.arm0) { var co = dmesh(DG.sph, voidMat, 0, -0.62, 0.08, 0.22, 0.22, 0.22); parts.arm0.add(co); parts.orb = co; }   // ritual orb charges on windup
        if (parts.arm1) { var dag = new THREE.Group(); dag.position.set(0, -0.5, 0.05); dag.rotation.x = -0.9;   // lane02r5: spawn pose matches the attack-cycle guard pose (was -0.7: 0.2 rad pop on the first chase->windup)
          dag.add(dmesh(DG.box, steelMat, 0, -0.3, 0, 0.07, 0.48, 0.02)); dag.add(dmesh(DG.box, goldMat, 0, -0.04, 0, 0.22, 0.05, 0.05));
          parts.arm1.add(dag); parts.sword = dag; }
      } else if (kind === 'crab') {
        // claw-snap weapon: two raised pincers (arm + fixed finger + moving finger); segmented shell + cream mouth plate
        inner.add(dmesh(DG.box, creamMat, 0, 0.42, 0.62, 0.85, 0.3, 0.35));   // cream underside/mouth plate
        inner.add(dmesh(DG.box, m.skin, 0, 0.86, -0.1, 1.1, 0.14, 0.5));   // shell ridge
        parts.shellGrooves = []; parts.shellSpikes = [];
        for (var sg = 0; sg < 3; sg++) { var gv = dmesh(DG.box, darkMat, 0, 0.82 - sg * 0.05, 0.28 - sg * 0.3, 1.55 - sg * 0.22, 0.05, 0.07); inner.add(gv); parts.shellGrooves.push(gv); }   // shell segment grooves
        for (var ss = -2; ss <= 2; ss++) { var spk = dmesh(DG.cone, darkMat, ss * 0.34, 0.78, -0.62, 0.09, 0.22, 0.09, -0.5, 0, 0); inner.add(spk); parts.shellSpikes.push(spk); }   // rear shell spikes
        [-1, 1].forEach(function (s, i) {
          var cl = new THREE.Group(); cl.position.set(s * 0.72, 0.62, 0.55); inner.add(cl); parts['claw' + i] = cl;
          cl.add(dmesh(DG.cyl, m.skin, s * 0.1, 0.08, 0.12, 0.16, 0.4, 0.16, 1.1, 0, s * -0.4));   // claw arm
          cl.add(dmesh(DG.sph, m.skin, s * 0.16, 0.3, 0.3, 0.34, 0.4, 0.3));   // pincer palm
          cl.add(dmesh(DG.cone, m.skin, s * 0.24, 0.55, 0.34, 0.12, 0.34, 0.1, 0.3, 0, s * -0.25));   // fixed finger
          var mf = dmesh(DG.cone, creamMat, s * 0.05, 0.52, 0.34, 0.1, 0.3, 0.09, 0.3, 0, s * 0.35); cl.add(mf); parts['clawFinger' + i] = mf;   // moving finger (opens on windup, snaps shut on strike)
          cl.add(dmesh(DG.cone, boneMat, s * 0.2, 0.44, 0.4, 0.045, 0.12, 0.045, 0.5, 0, s * -0.2));   // pincer tooth
          cl.add(dmesh(DG.cone, boneMat, s * 0.09, 0.42, 0.4, 0.04, 0.1, 0.04, 0.5, 0, s * 0.2));
        });
      } else if (kind === 'gull') {
        // swoop-peck weapon: two-part orange beak (thrusts on strike) + feather-barred grey wings + dangling legs + tail fan
        var bk = new THREE.Group(); bk.position.set(0, 1.52, 0.86); inner.add(bk); parts.beak = bk; parts.beakBaseZ = 0.86;
        bk.add(dmesh(DG.cone, orangeMat, 0, 0.03, 0.16, 0.11, 0.42, 0.11, Math.PI / 2.2, 0, 0));   // upper beak
        bk.add(dmesh(DG.cone, orangeMat, 0, -0.06, 0.12, 0.08, 0.3, 0.08, Math.PI / 2.0, 0, 0));   // lower beak
        inner.add(dmesh(DG.sph, greyMat, 0, 1.02, 0.42, 0.55, 0.4, 0.5));   // grey belly patch
        parts.featherBars = [];
        [-1, 1].forEach(function (s, i) {
          var wg = new THREE.Group(); wg.position.set(s * 0.3, 1.38, 0.05); inner.add(wg); parts['wing' + i] = wg;
          wg.add(dmesh(DG.box, greyMat, s * 0.55, 0, -0.08, 1.15, 0.06, 0.55, 0, s * -0.18, 0));   // wing plane
          wg.add(dmesh(DG.box, greyMat, s * 1.05, 0.02, -0.28, 0.5, 0.05, 0.4, 0, s * -0.45, 0));   // wingtip
          for (var fb = 0; fb < 3; fb++) { var bar = dmesh(DG.box, darkMat, s * (0.35 + fb * 0.32), 0.045, -0.1 - fb * 0.07, 0.07, 0.02, 0.42, 0, s * -0.2, 0); wg.add(bar); parts.featherBars.push(bar); }   // feather bars
          inner.add(dmesh(DG.cyl, orangeMat, s * 0.16, 0.62, 0.1, 0.05, 0.5, 0.05));   // dangling leg
          inner.add(dmesh(DG.box, orangeMat, s * 0.16, 0.36, 0.16, 0.14, 0.04, 0.22));   // webbed foot
        });
        inner.add(dmesh(DG.box, greyMat, 0, 1.2, -0.72, 0.42, 0.05, 0.3, 0.25, 0, 0));   // tail fan
      } else if (kind === 'drone') {
        // zap-bolt weapon: cyan eye orb (charges on windup, flashes on strike) + 4 guarded spinning rotors + vents + antenna
        var eo = dmesh(DG.sph, cyanMat, 0, 1.32, 0.42, 0.3, 0.3, 0.18); inner.add(eo); parts.orb = eo;
        inner.add(dmesh(DG.sph, darkMat, 0, 1.32, 0.52, 0.1, 0.1, 0.06));   // eye pupil
        var er = dmesh(DG.torus, steelMat, 0, 1.32, 0.4, 0.42, 0.42, 0.42); inner.add(er); parts.eyeRing = er;
        parts.vents = [];
        for (var vn = 0; vn < 3; vn++) { var vt = dmesh(DG.box, darkMat, -0.18 + vn * 0.18, 1.75, 0, 0.1, 0.04, 0.4); inner.add(vt); parts.vents.push(vt); }   // top vents
        inner.add(dmesh(DG.sph, cyanMat, 0, 0.9, 0.1, 0.12, 0.1, 0.12));   // underside sensor dome
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.box, orangeMat, s * 0.52, 1.3, 0.2, 0.06, 0.12, 0.3)); });   // side warning stripes
        parts.rotors = []; parts.rotorGuards = [];
        [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (p) {
          inner.add(dmesh(DG.cyl, darkMat, p[0] * 0.5, 1.5, p[1] * 0.5, 0.08, 0.72, 0.08, p[1] * 1.1, 0, p[0] * -1.1));   // rotor arm
          var gd = dmesh(DG.torus, steelMat, p[0] * 0.78, 1.66, p[1] * 0.78, 0.72, 0.72, 0.72, Math.PI / 2, 0, 0); inner.add(gd); parts.rotorGuards.push(gd);   // rotor guard ring
          var rt = new THREE.Group(); rt.position.set(p[0] * 0.78, 1.66, p[1] * 0.78); inner.add(rt);
          rt.add(dmesh(DG.cyl, steelMat, 0, 0, 0, 0.62, 0.03, 0.62));   // rotor disc
          rt.add(dmesh(DG.box, darkMat, 0, 0.02, 0, 0.7, 0.02, 0.09));   // blade bar (spin reads in motion)
          rt.add(dmesh(DG.box, darkMat, 0, 0.02, 0, 0.09, 0.02, 0.7));   // cross blade
          parts.rotors.push(rt);
        });
        inner.add(dmesh(DG.cyl, steelMat, 0.18, 1.95, -0.1, 0.03, 0.5, 0.03));   // antenna
        inner.add(dmesh(DG.sph, cyanMat, 0.18, 2.22, -0.1, 0.06, 0.06, 0.06));
        [-1, 1].forEach(function (s) { inner.add(dmesh(DG.cyl, darkMat, s * 0.3, 0.78, 0.15, 0.07, 0.5, 0.07, 0, 0, s * 0.3)); });   // landing legs
      }
      buildDetail15(kind, inner, parts, m);
      buildDetailR2(kind, inner, parts, m);
      buildDetailR3(kind, inner, parts, m);
      buildDetailR4(kind, inner, parts, m);
      buildDetailR5(kind, inner, parts, m);
      // sacred-geometry telegraph (shown while winding up, builds toward the strike; ring fallback if canvas is unavailable)
      var tele = new THREE.Mesh(sacredTeleTex ? G.telePlane : G.ring, new THREE.MeshBasicMaterial(sacredTeleTex ? { map: sacredTeleTex, color: 0xff3b3b, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false } : { color: 0xff3b3b, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));   // lane8: normal blending — additive washed the sacred pattern to pale pink on bright ground (golem frame audit)
      tele.rotation.x = -Math.PI / 2; tele.position.y = (kind === 'gull' || kind === 'drone') ? 0.06 - 1.2 / TYPES[kind].scale : 0.06;   // Tier B hover bodies: ring sits on the ground danger zone, not at hover height
      tele.visible = false; tele.renderOrder = 2; inner.add(tele); parts.tele = tele; parts.teleBaseY = tele.position.y;
      var teleHalo = new THREE.Mesh(sacredTeleTex ? G.telePlane : G.ring, tele.material);   // shared material/geometry: dimensional echo without breaking the shared-material census
      teleHalo.rotation.x = -Math.PI / 2; teleHalo.position.y = tele.position.y - 0.015; teleHalo.visible = false; teleHalo.renderOrder = 1; inner.add(teleHalo); parts.teleHalo = teleHalo;
      if (parts.orb) parts.orbBase = parts.orb.scale.clone();
    }

    function makePlate(kind) {
      var boss = !!BOSS[kind], W = 320, H = 88;
      var accent = '#' + ('000000' + ((TYPES[kind] && TYPES[kind].eye) || 0x18e6a3).toString(16)).slice(-6);   // per-type accent (eye colour) for the plate glyph
      var cv = null, cx = null, tex = null;
      try { if (typeof document !== 'undefined') { cv = document.createElement('canvas'); cv.width = W; cv.height = H; cx = cv.getContext('2d'); } } catch (e) { }
      var mat;
      if (cx && THREE.CanvasTexture) { tex = new THREE.CanvasTexture(cv); if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace; mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }); }
      else mat = new THREE.SpriteMaterial({ color: 0x30060a, depthTest: false, transparent: true, opacity: 0.9 });
      var baseW = boss ? 1.6 : 1.15, baseH = boss ? 0.44 : 0.32;   // plate sprite is g-local (g scales by tp.scale*U): 3.25 local read as giant overlapping plates in frame audit (owner 2026-12-03)
      var sp = new THREE.Sprite(mat); sp.scale.set(baseW, baseH, 1);
      sp.userData = { cv: cv, cx: cx, tex: tex, kind: kind, boss: boss, accent: accent, W: W, H: H, baseW: baseW, baseH: baseH, hpShown: -1, locked: false, lockedShown: false, compact: false, ghostK: 1, ghostAt: 0, ghostHoldUntil: 0, hitUntil: 0, lastK: 1, drawKey: '', opacity: 1, anchorX: 0, anchorY: 0, deovX: 0, deovY: 0, deovZ: 0 };
      return sp;
    }
    function drawPlate(mob, now) {
      var p = mob.g.userData.parts.plate; if (!p || !p.cx) return;
      now = typeof now === 'number' ? now : (typeof plateClock === 'number' ? plateClock : ((typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000));
      var shownHp = Math.max(0, Math.round(mob.hp));
      var k = Math.max(0, Math.min(1, mob.hp / mob.max));
      if (p.hpShown >= 0 && shownHp < p.hpShown) { p.ghostK = Math.max(p.ghostK == null ? k : p.ghostK, p.lastK == null ? k : p.lastK); p.hitUntil = now + 0.32; p.ghostHoldUntil = now + 0.18; p.ghostAt = now; }
      else if (p.hpShown >= 0 && shownHp > p.hpShown) { p.ghostK = k; p.hitUntil = 0; p.ghostHoldUntil = 0; p.ghostAt = now; }
      if (p.ghostK == null || p.ghostK < k) p.ghostK = k;
      if (p.ghostK > k) { var gdt = now > (p.ghostHoldUntil || 0) ? Math.max(0, now - Math.max(p.ghostAt || now, p.ghostHoldUntil || 0)) : 0; p.ghostK = Math.max(k, p.ghostK - gdt * 0.85); p.ghostAt = now; }
      var flash = now < p.hitUntil ? Math.max(0, Math.min(1, (p.hitUntil - now) / 0.32)) : 0;
      var low = shownHp > 0 && k <= 0.25;
      var flashBucket = flash > 0 ? Math.ceil(flash * 4) : 0;
      var lowBucket = low ? Math.floor(now * 4) % 2 : 0;
      var ghostBucket = Math.round(Math.max(0, p.ghostK - k) * 40);
      var phaseBucket = mob.phase === 'strike' ? 2 : mob.phase === 'windup' || mob.state === 'windup' ? 1 : 0;
      var skullWind = mob.state === 'windup' && mob.atkKind === 'skull';   // art pass: skull windup reads violet on the plate
      var drawKey = [shownHp, p.locked ? 1 : 0, p.compact ? 1 : 0, flashBucket, lowBucket, ghostBucket, phaseBucket, skullWind ? 1 : 0].join('|');
      p.phaseShown = phaseBucket;   // enemies-improve: plate phase read is inspectable (0 idle / 1 windup / 2 strike)
      if (p.drawKey === drawKey) return;
      var cx = p.cx, W = p.W || 320, H = p.H || 96, compact = !!p.compact;
      cx.clearRect ? cx.clearRect(0, 0, W, H) : cx.fillRect(0, 0, 0, 0);
      /* ART PASS (owner 2026-12-02 "more artistic, it looks basic"): holographic glass health window —
         rounded plate, thick glowing emerald rim (state-coloured), diagonal sheen, vine signature with
         one gold leaf, per-type accent glyph, gold hairline, segmented HP with damage ghost, gold
         lock-on brackets. Same canvas/userData contract; path work guarded for the test canvas stub. */
      var accent = p.accent || '#18e6a3';
      var rim = p.locked ? '#ffd24a' : p.boss ? '#e8c45c' : skullWind ? '#b18cff' : phaseBucket === 2 ? '#ffd24a' : phaseBucket === 1 ? '#ffb84a' : low ? (lowBucket ? '#ff7a5c' : '#ff3b30') : flash > 0 ? '#ffb84a' : '#18e6a3';
      var px = 7, py = 7, pw = W - 14, ph = H - 14, prr = 13;
      var glass = 'rgba(4,14,16,0.97)';
      if (cx.createLinearGradient) { var gg = cx.createLinearGradient(0, py, 0, py + ph); gg.addColorStop(0, 'rgba(13,34,32,0.97)'); gg.addColorStop(0.45, 'rgba(5,17,19,0.97)'); gg.addColorStop(1, 'rgba(2,8,10,0.98)'); glass = gg; }
      function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.lineTo(x + w - r, y); cx.quadraticCurveTo(x + w, y, x + w, y + r); cx.lineTo(x + w, y + h - r); cx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); cx.lineTo(x + r, y + h); cx.quadraticCurveTo(x, y + h, x, y + h - r); cx.lineTo(x, y + r); cx.quadraticCurveTo(x, y, x + r, y); cx.closePath(); }
      if (cx.beginPath && cx.quadraticCurveTo && cx.stroke && cx.fill) {
        cx.shadowColor = rim; cx.shadowBlur = 9; cx.strokeStyle = rim; cx.lineWidth = 3; rr(px, py, pw, ph, prr); cx.stroke(); cx.shadowBlur = 0;
        cx.fillStyle = glass; rr(px, py, pw, ph, prr); cx.fill();
        cx.strokeStyle = 'rgba(170,255,230,0.28)'; cx.lineWidth = 1; rr(px + 3, py + 3, pw - 6, ph - 6, prr - 3); cx.stroke();
        if (cx.clip && cx.save && cx.restore) { cx.save(); rr(px, py, pw, ph, prr); cx.clip(); cx.fillStyle = 'rgba(255,255,255,0.06)'; cx.beginPath(); cx.moveTo(px + 64, py); cx.lineTo(px + 156, py); cx.lineTo(px + 94, py + ph); cx.lineTo(px + 12, py + ph); cx.closePath(); cx.fill(); cx.fillStyle = 'rgba(255,255,255,0.10)'; cx.fillRect(px + 10, py + 3, pw - 20, 2); cx.restore(); }
        cx.strokeStyle = 'rgba(24,230,163,0.8)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(px + 9, py + 30); cx.quadraticCurveTo(px + 12, py + 12, px + 30, py + 7); cx.stroke();
        if (cx.ellipse) { cx.fillStyle = '#18e6a3'; [[px + 13, py + 20, -0.7], [px + 20, py + 12, -0.3], [px + 27, py + 8, 0.2]].forEach(function (lf) { cx.beginPath(); cx.ellipse(lf[0], lf[1], 5, 2.4, lf[2], 0, 6.2832); cx.fill(); }); cx.fillStyle = '#e8c45c'; cx.beginPath(); cx.ellipse(px + 35, py + 7, 4.4, 2.2, 0.5, 0, 6.2832); cx.fill(); }
      } else { cx.fillStyle = glass; cx.fillRect(px, py, pw, ph); cx.fillStyle = rim; cx.fillRect(px, py, pw, 2); cx.fillRect(px, py + ph - 2, pw, 2); }
      cx.fillStyle = accent; if (cx.save && cx.translate && cx.rotate) { cx.save(); cx.translate(px + 18, py + 19); cx.rotate(0.7854); cx.fillRect(-4, -4, 8, 8); cx.restore(); } else cx.fillRect(px + 14, py + 15, 8, 8);
      cx.fillStyle = '#e8c45c'; cx.fillRect(px + 30, py + 29, 44, 2);   // the one gold accent: hairline under the name
      if (cx.fillText) {
        cx.shadowColor = 'rgba(0,0,0,0.85)'; cx.shadowBlur = 3; cx.shadowOffsetY = 1;
        cx.fillStyle = '#ffffff'; cx.font = compact ? '800 20px sans-serif' : '800 22px sans-serif'; cx.textAlign = 'left';
        var nmTxt = (p.boss ? '★ ' : '') + TYPES[mob.kind].name; cx.fillText(nmTxt, px + 30, py + 24);
        if (mob.level) { var nmW = cx.measureText ? cx.measureText(nmTxt).width : 190; cx.fillStyle = '#ffd24a'; cx.fillText('Lv' + mob.level, px + 38 + nmW, py + 24); }   // skeleton variation: gold level reads on the plate (owner 2026-12-03)
        if (!compact) { cx.font = '700 16px sans-serif'; cx.fillStyle = low ? '#ffd7d0' : '#c9f7e7'; cx.textAlign = 'right'; cx.fillText(shownHp + ' / ' + mob.max, W - 20, py + 24); }
        cx.shadowBlur = 0; cx.shadowOffsetY = 0;
      }
      var bx = px + 14, by = py + 40, bw = pw - 28, bh = 14;
      cx.fillStyle = 'rgba(0,0,0,0.7)'; cx.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
      var track = '#16040a';
      if (cx.createLinearGradient) { var tg = cx.createLinearGradient(0, by, 0, by + bh); tg.addColorStop(0, '#2a0a12'); tg.addColorStop(0.5, '#14040a'); tg.addColorStop(1, '#060203'); track = tg; }
      cx.fillStyle = track; cx.fillRect(bx, by, bw, bh);
      var hpFill = low ? (lowBucket ? '#ff6a55' : '#ff2d20') : k > 0.5 ? '#e51f2d' : k > 0.25 ? '#e56a1b' : '#ff2a2a';
      if (cx.createLinearGradient) { var hg = cx.createLinearGradient(0, by, 0, by + bh); if (low) { hg.addColorStop(0, lowBucket ? '#ffb08a' : '#ff8a6a'); hg.addColorStop(0.32, lowBucket ? '#ff5a3c' : '#ff2d20'); hg.addColorStop(1, '#6f0b18'); } else if (k > 0.5) { hg.addColorStop(0, '#ff9a7c'); hg.addColorStop(0.28, '#ff5438'); hg.addColorStop(0.62, '#dd1830'); hg.addColorStop(1, '#6f0b18'); } else { hg.addColorStop(0, '#ffc08a'); hg.addColorStop(0.34, '#ff8a3a'); hg.addColorStop(1, '#7a260c'); } hpFill = hg; }
      /* segmented HP: cells sized from max HP so damage reads in chunks at distance; the amber ghost
         trails inside the segment it was lost from. */
      var segN = Math.max(4, Math.min(10, Math.round(mob.max / 16))), segW = bw / segN;
      for (var si = 0; si < segN; si++) {
        var sx = bx + si * segW, s0 = si / segN;
        var gFrac = Math.max(0, Math.min(1, (p.ghostK - s0) * segN)), fFrac = Math.max(0, Math.min(1, (k - s0) * segN));
        if (gFrac > fFrac) { cx.fillStyle = flash > 0 ? 'rgba(255,196,92,0.95)' : 'rgba(255,154,64,0.8)'; cx.fillRect(sx + segW * fFrac, by + 1, Math.max(0, segW * (gFrac - fFrac) - 1), bh - 2); }
        if (fFrac > 0) { cx.fillStyle = hpFill; cx.fillRect(sx + 1, by + 1, Math.max(0, segW * fFrac - 2), bh - 2); cx.fillStyle = 'rgba(255,255,255,0.4)'; cx.fillRect(sx + 1, by + 2, Math.max(0, segW * fFrac - 2), 2); }
        cx.fillStyle = 'rgba(0,0,0,0.5)'; cx.fillRect(sx + segW - 1, by, 1, bh);
      }
      cx.fillStyle = 'rgba(255,255,255,0.16)'; cx.fillRect(bx, by, bw, 1);
      if (k > 0) { cx.fillStyle = '#fff7d6'; cx.fillRect(bx + bw * k - 1, by - 2, 2, bh + 4); }
      /* attack-phase ticks under the HP bar — windup one amber tick (violet for a skull windup), strike
         three gold ticks, so the plate alone reads the attack state at distance. */
      if (phaseBucket > 0) { cx.fillStyle = phaseBucket === 2 ? '#ffd24a' : skullWind ? '#b18cff' : '#ffb84a'; var tickN = phaseBucket === 2 ? 3 : 1; for (var pt = 0; pt < tickN; pt++) cx.fillRect(bx + bw - 14 - pt * 15, by + bh + 4, 10, 5); }
      if (p.locked) { cx.fillStyle = '#ffd24a'; var bl = 13, bt = 3; cx.fillRect(px - 2, py - 2, bl, bt); cx.fillRect(px - 2, py - 2, bt, bl); cx.fillRect(px + pw - bl + 2, py - 2, bl, bt); cx.fillRect(px + pw - 1, py - 2, bt, bl); cx.fillRect(px - 2, py + ph - 1, bl, bt); cx.fillRect(px - 2, py + ph - bl + 2, bt, bl); cx.fillRect(px + pw - bl + 2, py + ph - 1, bl, bt); cx.fillRect(px + pw - 1, py + ph - bl + 2, bt, bl); }   // gold lock-on corner brackets
      if (p.tex) p.tex.needsUpdate = true;
      p.hpShown = shownHp; p.lockedShown = p.locked; p.lastK = k; p.drawKey = drawKey;
    }

    function buildMob(kind) {
      var tp = TYPES[kind], m = M[kind], g = new THREE.Group(), body, parts = {};
      g.userData.kind = kind;
      var inner = new THREE.Group(); g.add(inner); parts.inner = inner;
      var QUAD = { stalker: 1, wolf: 1, scorpion: 1, direwolf: 1, lavahound: 1, coyote: 1, boar: 1, bonehound: 1 };
      if (kind === 'crab') {
        // Tier B crab body plan: wide low shell, stalk eyes, 6 scuttle legs (claws + mouth plate in buildDetails)
        body = new THREE.Mesh(G.head, m.skin); body.scale.set(2.6, 0.85, 1.7); body.position.y = 0.58; inner.add(body); parts.body = body;
        [-0.22, 0.22].forEach(function (x) {
          inner.add(dmesh(DG.cyl, m.skin, x, 0.92, 0.5, 0.07, 0.3, 0.07, 0.3, 0, 0));   // eye stalk
          var eb = new THREE.Mesh(G.eye, boneMat); eb.scale.setScalar(1.5); eb.position.set(x, 1.08, 0.58); inner.add(eb);   // eyeball
          var pu = new THREE.Mesh(G.eye, m.eye); pu.scale.setScalar(0.8); pu.position.set(x, 1.1, 0.66); inner.add(pu);   // pupil
        });
        parts.clegs = [];
        [-1, 1].forEach(function (s) { for (var li = 0; li < 3; li++) {
          var lg = new THREE.Group(); lg.position.set(s * 0.78, 0.5, 0.42 - li * 0.42); inner.add(lg);
          lg.add(dmesh(DG.cyl, m.skin, s * 0.28, -0.08, 0, 0.09, 0.62, 0.09, 0, 0, s * 1.05));   // upper leg angled out
          lg.add(dmesh(DG.cyl, m.skin, s * 0.52, -0.32, 0, 0.07, 0.5, 0.07, 0, 0, s * 0.35));   // lower leg to the ground
          parts.clegs.push(lg);
        } });
      } else if (kind === 'gull') {
        // Tier B gull body plan: white hover body + head (wings/beak/legs in buildDetails); hover motion via tp.hover
        body = new THREE.Mesh(G.head, m.skin); body.scale.set(1.15, 1.0, 1.9); body.position.y = 1.18; inner.add(body); parts.body = body;
        var gh = new THREE.Mesh(G.head, m.skin); gh.scale.setScalar(0.72); gh.position.set(0, 1.58, 0.62); inner.add(gh); parts.head = gh;
        [-0.13, 0.13].forEach(function (x) { var e = new THREE.Mesh(G.eye, m.eye); e.scale.setScalar(0.75); e.position.set(x, 1.66, 0.82); inner.add(e); });
      } else if (kind === 'drone') {
        // Tier B drone body plan: dark hover chassis (cyan eye + rotors in buildDetails); hover motion via tp.hover
        body = new THREE.Mesh(G.head, m.skin); body.scale.set(1.5, 1.05, 1.3); body.position.y = 1.3; inner.add(body); parts.body = body;
        inner.add(dmesh(DG.box, darkMat, 0, 1.62, 0, 0.6, 0.22, 0.6));   // top housing
        inner.add(dmesh(DG.box, steelMat, 0, 0.98, 0.1, 0.5, 0.18, 0.5));   // belly plate
        [-0.3, 0.3].forEach(function (x) { var e = new THREE.Mesh(G.eye, m.eye); e.scale.setScalar(0.6); e.position.set(x, 1.42, 0.42); inner.add(e); });   // side sensor lights
      } else if (QUAD[kind]) {
        body = new THREE.Mesh(G.quad, m.skin); body.rotation.x = Math.PI / 2; body.position.y = 0.85; inner.add(body); parts.body = body;
        var hd = new THREE.Mesh(G.head, m.skin); hd.scale.set(0.9, 0.8, 1.2); hd.position.set(0, 1.05, 1.0); inner.add(hd); parts.head = hd;
        [-0.14, 0.14].forEach(function (x) { var e = new THREE.Mesh(G.eye, m.eye); e.position.set(x, 1.12, 1.32); inner.add(e); });
        [[-0.32, -0.5], [0.32, -0.5], [-0.32, 0.55], [0.32, 0.55]].forEach(function (p, i) { var l = new THREE.Mesh(G.leg, m.skin); l.position.set(p[0], 0.96, p[1]); inner.add(l); parts['leg' + i] = l; });   // feet plant at y=0 (was centre-pivot, sunk 0.08)
        if (kind === 'scorpion') { var tail = new THREE.Mesh(G.arm, m.skin); tail.scale.set(1.2, 1.6, 1.2); tail.position.set(0, 1.25, -0.95); tail.rotation.x = -0.9; inner.add(tail); parts.tail = tail; body.position.y = 0.55; }
        if (kind === 'wolf' || kind === 'direwolf' || kind === 'lavahound' || kind === 'coyote' || kind === 'bonehound') { var earS = kind === 'coyote' ? 1.5 : 1; var ear = [-0.16, 0.16].map(function (x) { var e2 = new THREE.Mesh(G.horn, m.skin); e2.scale.setScalar(earS); e2.position.set(x, 1.38, 0.95); inner.add(e2); return e2; }); parts.ears = ear; }
        if (kind === 'boar') { var bear = [-0.2, 0.2].map(function (x) { var e3 = new THREE.Mesh(G.horn, m.skin); e3.scale.setScalar(0.7); e3.position.set(x, 1.3, 0.9); e3.rotation.z = x > 0 ? -0.4 : 0.4; inner.add(e3); return e3; }); parts.ears = bear; body.scale.set(1.15, 1, 1.05); }
      } else if (tp.hover) {
        body = new THREE.Mesh(G.cone, m.skin); body.rotation.x = Math.PI; body.position.y = 1.5; inner.add(body); parts.body = body;
        var wh = new THREE.Mesh(G.head, m.skin); wh.position.y = 2.75; inner.add(wh); parts.head = wh; [-0.12, 0.12].forEach(function (x) { var e = new THREE.Mesh(G.eye, m.eye); e.position.set(x, 2.8, 0.3); inner.add(e); });
        [-1, 1].forEach(function (s, i) { var a = new THREE.Mesh(G.arm, m.skin); a.position.set(s * 0.55, 2.1, 0.2); a.rotation.z = s * 0.5; inner.add(a); parts['arm' + i] = a; });
      } else {   // mummy / imp: humanoid
        body = new THREE.Mesh(G.body, m.skin); body.position.y = 1.0; inner.add(body); parts.body = body;
        var hd2 = new THREE.Mesh(G.head, m.skin); hd2.position.y = 2.0; inner.add(hd2); parts.head = hd2;
        [-0.13, 0.13].forEach(function (x) { var e = new THREE.Mesh(G.eye, m.eye); e.position.set(x, 2.05, 0.3); inner.add(e); });
        [-1, 1].forEach(function (s, i) { var a = new THREE.Mesh(G.arm, m.skin); a.position.set(s * 0.58, 1.35, 0.25); a.rotation.x = -1.2; inner.add(a); parts['arm' + i] = a; });
        [-1, 1].forEach(function (s, i) { var l = new THREE.Mesh(G.leg, m.skin); l.position.set(s * 0.2, 0.96, 0); inner.add(l); parts['leg' + i] = l; });   // biped legs (body capsule alone floated 0.08)
        if (kind === 'imp') [-1, 1].forEach(function (s) { var hn = new THREE.Mesh(G.horn, m.eye); hn.position.set(s * 0.2, 2.35, 0); hn.rotation.z = -s * 0.35; inner.add(hn); });
      }
      buildDetails(kind, inner, parts, m);
      var blob = new THREE.Mesh(shadowGeo, shadowMat); blob.position.y = 0.03; blob.renderOrder = 1; if (tp.hover) blob.scale.setScalar(0.65); if (kind === 'crab') blob.scale.set(1.4, 1, 1.05); g.add(blob); parts.shadow = blob;
      /* enemies-improve: ground lock ring under the locked target (shared G.ring + goldMat — census
         unchanged) so the lock reads in 3D, not only on the DOM plate; boss kinds carry a slow sacred
         ground ring so boss presence reads at distance. Visual only. */
      var lockRing = new THREE.Mesh(G.ring, goldMat); lockRing.rotation.x = -Math.PI / 2; lockRing.position.y = 0.05; lockRing.scale.setScalar(1.35); lockRing.visible = false; lockRing.renderOrder = 3; g.add(lockRing); parts.lockRing = lockRing;
      if (BOSS[kind]) { var bossRing = new THREE.Mesh(G.ring, goldMat); bossRing.rotation.x = -Math.PI / 2; bossRing.position.y = 0.04; bossRing.scale.setScalar(2.6); bossRing.renderOrder = 1; g.add(bossRing); parts.bossRing = bossRing; }
      g.scale.setScalar(tp.scale * U);   // model authored in metres
      // nameplate: name + HP bar (+ numbers) on a billboard sprite; boss types get a bigger gold frame
      var plate = makePlate(kind); plate.position.y = kind === 'crab' ? 1.5 : (kind === 'gull' || kind === 'drone') ? 2.2 : (tp.hover ? 3.0 : QUAD[kind] ? 1.7 : (kind === 'golem' || kind === 'magmagolem' || kind === 'gate_guardian') ? 2.6 : 2.2);   // anchored just above the head (2.85 floated ~1 m over it at g scale)
      plate.userData.baseY = plate.position.y; plate.userData.baseX = plate.position.x;   // lane8: stagger anchors (clustered plates overlapped and clipped names in frame audit)
      plate.renderOrder = 999; g.add(plate); parts.bar = plate; parts.plate = plate.userData;
      g.userData.parts = parts; return g;
    }

    // ---- camps: even angles around the belt, nudged off water ----
    // two rings: inner belt (8 camps x4) and a tougher outer ring (8 camps x5) so the wilderness keeps pushing back the farther you go
    var RINGS = [{ n: TUNE.campsN, extra: TUNE.ringExtraM, phase: 0.4, per: TUNE.perCamp, off: 0 }, { n: TUNE.ring2N, extra: TUNE.ring2ExtraM, phase: 0.4 + Math.PI / TUNE.ring2N, per: TUNE.ring2PerCamp, off: 2 }];
    var fireGeo = new THREE.ConeGeometry(1.2, 3.4, 7), poleGeo = new THREE.CylinderGeometry(0.15, 0.2, 4, 6), poleMat = new THREE.MeshLambertMaterial({ color: 0x3a2f24 }), fireMats = {};   // pass16: camp markers share geo/mat like mob bodies do (was 2 geos + 2 mats per camp x16)
    var campIdx = 0;
    RINGS.forEach(function (RG) {
      var rm = (GRID + RG.extra) * U;
      for (var ci = 0; ci < RG.n; ci++) {
        var ang = (ci / RG.n) * Math.PI * 2 + RG.phase, cx = 0, cz = 0, ok = false;
        for (var tries = 0; tries < 30 && !ok; tries++) { var rr = rm * (1 + (tries % 10) * 0.04), aa = ang + Math.floor(tries / 10) * 0.12; cx = Math.sin(aa) * rr; cz = -Math.cos(aa) * rr; ok = !wet(cx, cz) && !wet(cx + 60 * U, cz) && !wet(cx, cz + 60 * U); }
        if (!ok) continue;
        var kind = ORDER[(campIdx + RG.off) % ORDER.length];
        if (RG.off && campIdx % 4 === 1) kind = 'direwolf';   // outer ring: two direwolf pack camps (pack leader + wolves below)
        var camp = { id: 'camp' + campIdx, kind: kind, x: cx, z: cz, mobs: [], marker: null, near: false, ring: RG.off ? 2 : 1 }; campIdx++;
        var mk = new THREE.Group(); var ring = new THREE.Mesh(G.ring, ringMat); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(14 * U); ring.position.y = 0.4; mk.add(ring);
        var fire = new THREE.Mesh(fireGeo, fireMats[kind] || (fireMats[kind] = new THREE.MeshBasicMaterial({ color: TYPES[kind].eye, transparent: true, opacity: 0.8 }))); fire.scale.setScalar(U * 0.9); fire.position.y = 1.7 * U * 0.9; mk.add(fire);
        var pole = new THREE.Mesh(poleGeo, poleMat); pole.scale.setScalar(U); pole.position.set(3 * U, 2 * U, 0); mk.add(pole);
        mk.position.set(cx, hAt(cx, cz), cz); group.add(mk); camp.marker = mk; camp.fire = fire; camps.push(camp);
        var comp = ['wolf', 'spitter', 'scorpion', 'golem', 'coyote', 'boar', 'bonehound', 'golem'][(campIdx - 1) % 8]; if (!RG.off && comp === 'golem') comp = 'spitter';   // last mob of every camp is a companion type (golems only in the tougher outer ring; Tier A beasts roam both rings)
        for (var mi = 0; mi < RG.per; mi++) {
          var mkind = kind === 'direwolf' ? (mi === 0 ? 'direwolf' : 'wolf') : (mi === RG.per - 1) ? comp : kind;   // direwolf camp = boss pack leader + wolves
          var a2 = mi / RG.per * 6.283, hx = cx + Math.cos(a2) * 6 * U, hz = cz + Math.sin(a2) * 6 * U, g = buildMob(mkind), tp = TYPES[mkind], hpK = RG.off ? 1.5 : 1;
          var mob = { g: g, kind: mkind, camp: camp, hx: hx, hz: hz, x: hx, z: hz, yaw: a2, hp: Math.round(tp.hp * hpK), max: Math.round(tp.hp * hpK), state: 'idle', t: Math.random() * 6, windup: 0, cd: 0, dead: false, deadT: 0, respawnAt: 0, wx: hx, wz: hz, flash: 0, bob: Math.random() * 6, lunge: 0, recover: 0, phase: 'idle', windupMax: tp.windup || TUNE.windup, lungeMax: tp.strike || 0.18, recoverMax: tp.recover || 0.25 };
          if (mkind === 'skeleton') applySkelVariant(mob, g, tp.hp * hpK);
          maybeWireChar(mob);
          g.position.set(hx, hAt(hx, hz), hz); g.visible = false; group.add(g); camp.mobs.push(mob); st.spawned++; setBar(mob);
        }
      }
    });
    // EXTRA CAMPS from the host (e.g. the citadel guard): o.extraCamps = [{ id, kind, x, z (world units), n, spread_m, key? }] - no camp fire, guards stand in a line
    // key (owner 2026-11-28): a realm camp's key gadget id — a kill here drops the realm key until it is owned.
    function groundYFor(mob, x, z) { return (mob && mob.groundY != null && isFinite(mob.groundY)) ? mob.groundY : hAt(x, z); }   /* castle-deep lane: interior guard camps stand on fixed castle floors, not terrain */
    function addExtraCamp(ec) {
      var camp = { id: ec.id || ('xcamp' + campIdx++), kind: ec.kind, x: ec.x, z: ec.z, mobs: [], marker: new THREE.Group(), fire: new THREE.Object3D(), near: false, ring: 3, keyId: ec.key || null, keyOut: false, groundY: (ec.y != null && isFinite(ec.y)) ? ec.y : null,
        /* purple-encounters 2026-12-06: interior camps may carry room bounds
         * (guards defend their room, never chase through walls) and noSparks
         * (dungeon rewards are items/XP only — the kill roll mints nothing). */
        bounds: (ec.bounds && isFinite(ec.bounds.x0) && isFinite(ec.bounds.x1) && isFinite(ec.bounds.z0) && isFinite(ec.bounds.z1)) ? ec.bounds : null,
        noSparks: !!ec.noSparks }; camps.push(camp);
      for (var mi = 0; mi < (ec.n || 4); mi++) {
        var off = (mi - ((ec.n || 4) - 1) / 2) * (ec.spread_m || 8) * U, hx = ec.x + off, hz = ec.z, g = buildMob(ec.kind), tp = TYPES[ec.kind];
        if (camp.bounds) { hx = Math.max(camp.bounds.x0, Math.min(camp.bounds.x1, hx)); hz = Math.max(camp.bounds.z0, Math.min(camp.bounds.z1, hz)); }   // purple-encounters: guard line spawns inside its room
        var mob = { g: g, kind: ec.kind, camp: camp, hx: hx, hz: hz, x: hx, z: hz, yaw: Math.PI, hp: tp.hp, max: tp.hp, state: 'idle', t: Math.random() * 6, windup: 0, cd: 0, dead: false, deadT: 0, respawnAt: 0, wx: hx, wz: hz, flash: 0, bob: Math.random() * 6, lunge: 0, recover: 0, phase: 'idle', windupMax: tp.windup || TUNE.windup, lungeMax: tp.strike || 0.18, recoverMax: tp.recover || 0.25, guard: true, groundY: camp.groundY };
        if (ec.kind === 'skeleton') applySkelVariant(mob, g, tp.hp);
        maybeWireChar(mob);
        g.position.set(hx, groundYFor(mob, hx, hz), hz); g.visible = false; group.add(g); camp.mobs.push(mob); st.spawned++; setBar(mob);
      }
      return camp;
    }
    (o.extraCamps || []).forEach(addExtraCamp);

    function spawnPickup(item, x, z, opts) {
      if (!item) return null; opts = opts || {};
      var g = new THREE.Group(); g.name = 'item-pickup'; g.userData.item = item;
      var core = new THREE.Mesh(pickupGeo, pickupMat); core.scale.setScalar(U); g.add(core);
      var ring = new THREE.Mesh(pickupRingGeo, pickupRingMat); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(U); ring.position.y = -0.7 * U; g.add(ring);
      var beam = new THREE.Mesh(DG.cyl, pickupRingMat); beam.name = 'drop-beam'; beam.scale.set(0.16 * U, 2.2 * U, 0.16 * U); beam.position.y = 1.1 * U; beam.renderOrder = 3; g.add(beam);   // enemies-improve: light column so a drop reads at distance (shared geo/mat, visual only)
      try {   // floating item label so dropped loot reads as loot, not a random gem
        if (typeof document !== 'undefined') {
          var nm = opts.label || item; var cat = !opts.label && root.WorldGadgets && root.WorldGadgets.CATALOG; if (cat) for (var ci2 = 0; ci2 < cat.length; ci2++) if (cat[ci2].id === item) nm = cat[ci2].name;   // lane03R: opts.label names non-gadget drops (dragon shards)
          var cv2 = document.createElement('canvas'); cv2.width = 256; cv2.height = 56; var cx2 = cv2.getContext('2d');
          if (cx2 && cx2.fillText) { cx2.fillStyle = 'rgba(4,10,8,0.75)'; cx2.fillRect(28, 8, 200, 40); cx2.strokeStyle = '#00ff9c'; cx2.strokeRect && cx2.strokeRect(28, 8, 200, 40); cx2.fillStyle = '#c8ffe8'; cx2.font = '700 24px sans-serif'; cx2.textAlign = 'center'; cx2.fillText(nm, 128, 36);
            var lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv2), depthTest: false, transparent: true })); lab.scale.set(2.2 * U, 0.48 * U, 1); lab.position.y = 0.9 * U; lab.renderOrder = 999; g.add(lab); }
        }
      } catch (e) { }
      var y = ((opts.y != null && isFinite(opts.y)) ? opts.y : hAt(x, z)) + 1.2 * U; g.position.set(x, y, z); g.visible = false; group.add(g);   /* castle-deep lane: interior drops sit on castle floors */
      var p = { item: item, x: x, z: z, y: y, g: g, core: core, ring: ring, beam: beam, state: 'idle', t: Math.random() * 6.28, source: opts.source || 'world', kind: opts.kind || '', onGrant: typeof opts.onGrant === 'function' ? opts.onGrant : null };   // lane03R: onGrant lets a non-gadget drop (dragon shard) own its grant
      pickups.push(p); return p;
    }
    camps.forEach(function (c, i) { spawnPickup(c.ring === 3 ? 'holowall' : CAMP_PICKUPS[i % CAMP_PICKUPS.length], c.x + 3 * U, c.z + 2 * U, { source: 'camp', kind: c.kind }); });
    /* SPARKS FLOATER (lane03): Sparks loot was credited invisibly (host onKill only), so the defeat
       outcome showed the item drop but never the Sparks. Display only — shows the existing loot roll
       at the defeat site; the credit path (emit('kill') -> host) is unchanged, no value invented. */
    var floaters = [];
    function spawnSparksFloater(n, x, z) {
      try {
        if (typeof document === 'undefined' || !(n > 0)) return;
        var cv = document.createElement('canvas'); cv.width = 256; cv.height = 56; var cx = cv.getContext && cv.getContext('2d');
        if (cx && cx.fillText) { cx.fillStyle = 'rgba(12,8,2,0.75)'; cx.fillRect(28, 8, 200, 40); cx.strokeStyle = '#e8c45c'; if (cx.strokeRect) cx.strokeRect(28, 8, 200, 40); cx.fillStyle = '#ffe9a8'; cx.font = '700 24px sans-serif'; cx.textAlign = 'center'; cx.fillText('+' + n + ' Sparks', 128, 36); }
        var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
        spr.scale.set(2.2 * U, 0.48 * U, 1); spr.position.set(x, hAt(x, z) + 2.6 * U, z); spr.renderOrder = 999; spr.name = 'sparks-floater';
        group.add(spr); floaters.push({ s: spr, t: 0 });
      } catch (e) { }
    }
    function updateFloaters(dt) {
      for (var i = floaters.length - 1; i >= 0; i--) { var f = floaters[i]; f.t += dt; f.s.position.y += dt * 1.1 * U; f.s.material.opacity = Math.max(0, 1 - f.t / 1.6); if (f.t >= 1.6) { group.remove(f.s); floaters.splice(i, 1); } }
    }
    // ranged projectiles (venom spit / void bolt): visible travel, damage lands on arrival if the player is still near the aim point
    var projectiles = [], projGeo = new THREE.SphereGeometry(0.32, 8, 6);
    var projMats = { spitter: new THREE.MeshBasicMaterial({ color: 0x9dff3a }), wraith: new THREE.MeshBasicMaterial({ color: 0xb05cff }), shade: new THREE.MeshBasicMaterial({ color: 0xcc44ff }), shadow_wraith: new THREE.MeshBasicMaterial({ color: 0xdd00ff }), cultist: new THREE.MeshBasicMaterial({ color: 0xff0044 }), drone: new THREE.MeshBasicMaterial({ color: 0x00e0ff }) };
    /* SKULL THROW (owner 2026-12-02): pooled skull projectiles — telegraphed windup (skull in hand),
       arcing travel with spin, damage on arrival inside the same 4 m read as other ranged attacks.
       Cooldown/range are PROPOSAL tuning for the new attack only; damage reuses the type's dmg. */
    var skullPool = [];
    /* ART PASS: skull trail ghosts + landing impact rings (pooled, visual only) so the throw reads
       through its arc and the landing moment lands. */
    var trailPool = [], impactPool = [];
    function spawnTrail(x, y, z) { var g2 = null; for (var i = 0; i < trailPool.length; i++) if (!trailPool[i].visible) { g2 = trailPool[i]; break; } if (!g2) { if (trailPool.length >= 10) return; g2 = new THREE.Mesh(projGeo, new THREE.MeshBasicMaterial({ color: 0xcdb8ff, transparent: true, opacity: 0.5, depthWrite: false })); group.add(g2); trailPool.push(g2); } g2.position.set(x, y, z); g2.scale.setScalar(U * 0.55); g2.visible = true; g2.userData.t = 0; }
    function spawnImpact(x, y, z) { var g2 = null; for (var i = 0; i < impactPool.length; i++) if (!impactPool[i].visible) { g2 = impactPool[i]; break; } if (!g2) { if (impactPool.length >= 4) return; g2 = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: 0x9a6bff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })); g2.rotation.x = -Math.PI / 2; g2.renderOrder = 2; group.add(g2); impactPool.push(g2); } g2.position.set(x, y, z); g2.scale.setScalar(U * 0.5); g2.visible = true; g2.userData.t = 0; }
    function updateSkullFx(dt) { trailPool.forEach(function (g2) { if (!g2.visible) return; g2.userData.t += dt; var k = g2.userData.t / 0.3; if (k >= 1) { g2.visible = false; return; } g2.material.opacity = 0.5 * (1 - k); g2.scale.setScalar(U * 0.55 * (1 - k * 0.6)); }); impactPool.forEach(function (g2) { if (!g2.visible) return; g2.userData.t += dt; var k = g2.userData.t / 0.4; if (k >= 1) { g2.visible = false; return; } g2.material.opacity = 0.85 * (1 - k); g2.scale.setScalar(U * (0.5 + k * 3.2)); }); }
    function buildSkull() {
      var g = new THREE.Group();
      var cr = new THREE.Mesh(projGeo, boneMat); cr.scale.set(1.15, 1.3, 1.25); g.add(cr);
      var jaw = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.4), boneMat); jaw.position.set(0, -0.34, 0.12); g.add(jaw);
      [-0.16, 0.16].forEach(function (x) { var e = new THREE.Mesh(projGeo, voidMat); e.scale.setScalar(0.42); e.position.set(x, 0.08, 0.3); g.add(e); });
      g.visible = false; group.add(g); return g;
    }
    function buildBone() {   // bones and skulls (owner 2026-12-03): knobby bone projectile, pooled like skulls
      var g = new THREE.Group();
      var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.62, 6), boneMat); g.add(shaft);
      [-0.31, 0.31].forEach(function (y) { [-0.09, 0.09].forEach(function (x) { var k = new THREE.Mesh(projGeo, boneMat); k.scale.setScalar(0.5); k.position.set(x, y, 0); g.add(k); }); });
      g.userData.bone = true; g.visible = false; group.add(g); return g;
    }
    function launchSkull(mob, P, dmg) {
      var bone = !!mob.throwBone, mesh = null;
      for (var i = 0; i < skullPool.length; i++) if (!skullPool[i].visible && !!skullPool[i].userData.bone === bone) { mesh = skullPool[i]; break; }
      if (!mesh) { if (skullPool.length >= 10) return; mesh = bone ? buildBone() : buildSkull(); skullPool.push(mesh); }
      var sy = groundYFor(mob, mob.x, mob.z) + 2.1 * TYPES[mob.kind].scale * (mob.scaleK || 1) * U;
      mesh.position.set(mob.x, sy, mob.z); mesh.visible = true; mesh.scale.setScalar(U);
      var d = dist2d(P.x - mob.x, P.z - mob.z) / U;
      projectiles.push({ mesh: mesh, skull: true, bone: bone, sx: mob.x, sy: sy, sz: mob.z, tx: P.x, tz: P.z, ty: (P.y != null ? P.y : hAt(P.x, P.z)) + 1.2 * U, t: 0, dur: Math.max(0.3, d / 34), dmg: dmg, kind: mob.kind });
      emit('shot', { kind: mob.kind, weapon: bone ? 'bone-throw' : 'skull-throw', from: { x: mob.x, z: mob.z }, to: { x: P.x, z: P.z } });
    }
    function launchProjectile(mob, P, dmg) {
      var mesh = new THREE.Mesh(projGeo, projMats[mob.kind] || projMats.spitter); mesh.scale.setScalar(U); mesh.renderOrder = 3;
      var sy = groundYFor(mob, mob.x, mob.z) + 1.9 * TYPES[mob.kind].scale * U;
      mesh.position.set(mob.x, sy, mob.z); group.add(mesh);
      var d = dist2d(P.x - mob.x, P.z - mob.z) / U;
      projectiles.push({ mesh: mesh, sx: mob.x, sy: sy, sz: mob.z, tx: P.x, tz: P.z, ty: (P.y != null ? P.y : hAt(P.x, P.z)) + 1.2 * U, t: 0, dur: Math.max(0.18, d / 55), dmg: dmg, kind: mob.kind });
      emit('shot', { kind: mob.kind, weapon: WEAPONS[mob.kind], from: { x: mob.x, z: mob.z }, to: { x: P.x, z: P.z } });
    }
    function updateProjectiles(P, alive, dt) {
      for (var i = projectiles.length - 1; i >= 0; i--) {
        var pr = projectiles[i]; pr.t += dt / pr.dur; var k = Math.min(1, pr.t);
        pr.mesh.position.set(pr.sx + (pr.tx - pr.sx) * k, pr.sy + (pr.ty - pr.sy) * k + Math.sin(k * Math.PI) * (pr.skull ? 2.0 : 0.8) * U, pr.sz + (pr.tz - pr.sz) * k);
        if (pr.skull) { pr.mesh.rotation.x += dt * 9; pr.mesh.rotation.z += dt * 5; pr.trailT = (pr.trailT || 0) + dt; if (pr.trailT > 0.035) { pr.trailT = 0; spawnTrail(pr.mesh.position.x, pr.mesh.position.y, pr.mesh.position.z); } } else pr.mesh.scale.setScalar(U * (1 + Math.sin(k * 20) * 0.15));
        if (k >= 1) {
          if (pr.skull) { pr.mesh.visible = false; spawnImpact(pr.tx, pr.ty - 1.12 * U, pr.tz); } else group.remove(pr.mesh); projectiles.splice(i, 1);
          if (alive && dist2d(P.x - pr.tx, P.z - pr.tz) / U <= 4 && o.onHitPlayer) o.onHitPlayer(pr.dmg, 'mob-ranged', { mob: pr.kind, weapon: pr.skull ? (pr.bone ? 'bone-throw' : 'skull-throw') : WEAPONS[pr.kind], knockback: { x: 0, z: 0 } });
          emit('shotland', { kind: pr.kind, hit: !!(alive && dist2d(P.x - pr.tx, P.z - pr.tz) / U <= 4) });
        }
      }
      updateSkullFx(dt);
    }
    function grantPickup(p) {
      /* Ownership must actually land before the pickup is consumed. The old path consumed the pickup and
         counted it even when the grant failed (carry-max / already-owned / no inventory), which is how a
         pickup could report granted 0 with nothing owned. grant() already mirrors into ShdInv on success,
         so there is no second ShdInv.add fallback (that only desynced the two stores). */
      var ok = false, msg = p.item, reason = '', receipt = null;
      try {
        if (p.onGrant) { var r0 = p.onGrant(); ok = r0 === true || !!(r0 && r0.ok); msg = (r0 && r0.msg) || msg; receipt = r0 && r0.receipt || null; if (!ok) reason = msg; }   // lane03R: custom-owned drop (dragon shard) grants through its owner, same consume-on-success rule
        else if (root.WorldGadgets && root.WorldGadgets.grant) { var r = root.WorldGadgets.grant(p.item, 1); ok = !!(r && r.ok); msg = (r && r.msg) || msg; receipt = r && r.receipt || null; if (!ok) reason = msg; }
        else if (root.ShdInv && root.ShdInv.add) { var before = root.ShdInv.get ? (+root.ShdInv.get(p.item) || 0) : null; root.ShdInv.add(p.item, 1); ok = (before === null || (+root.ShdInv.get(p.item) || 0) > before) && (!root.ShdInv.saveOk || root.ShdInv.saveOk()); receipt = root.ShdInv.lastReceipt ? root.ShdInv.lastReceipt() : null; if (!ok) reason = 'Inventory storage failed'; }
        else reason = 'No inventory';
      } catch (e) { reason = 'Grant failed'; }
      if (ok) {
        st.pickups++;
        var storedN = (root.ShdInv && root.ShdInv.get) ? (+root.ShdInv.get(p.item) || 0) : 0;   // plain flow read: pickup -> stored, with the bag count
        var storedMsg = 'Picked up ' + msg + ' — stored in your bag' + (storedN > 0 ? ' (x' + storedN + ')' : '');
        emit('pickup', { item: p.item, x: p.x, z: p.z, source: p.source, kind: p.kind, ok: true, msg: storedMsg, receipt: receipt });
        try { if (root.WorldQuests && root.WorldQuests.noteMission) root.WorldQuests.noteMission('pickup', { item: p.item, source: p.source, kind: p.kind }); } catch (e) { }
        try { if (root.Navi && root.Navi.toast) root.Navi.toast(storedMsg); } catch (e) { }
      } else {
        emit('pickup', { item: p.item, x: p.x, z: p.z, source: p.source, kind: p.kind, ok: false, reason: reason, msg: (reason || 'Cannot carry that') + ' — loot stays here' });
        try { if (root.Navi && root.Navi.toast) root.Navi.toast((reason || 'Cannot carry that') + ' — loot stays here'); } catch (e) { }
      }
      return ok;
    }
    function updatePickups(P, alive, dt, now) {
      for (var i = pickups.length - 1; i >= 0; i--) {
        var p = pickups[i], d = dist2d(P.x - p.x, P.z - p.z) / U;
        p.g.visible = d < TUNE.showM;
        if (p.state === 'idle') {
          p.t += dt * 3; p.g.position.y = p.y + Math.sin(p.t) * 0.25 * U; p.core.rotation.y += dt * 2.4; p.ring.rotation.z += dt * 1.2; p.core.scale.setScalar(U * (1 + Math.sin(p.t * 2) * 0.18)); if (p.beam) { var bw2 = 0.16 * U * (1 + 0.3 * Math.sin(p.t * 2)); p.beam.scale.x = bw2; p.beam.scale.z = bw2; }   // lane03: pulse so the drop reads at distance
          if (alive && d <= 2.2 && !(p.retryAt && now < p.retryAt)) { p.state = 'collect'; p.ct = 0; p.sx = p.g.position.x; p.sy = p.g.position.y; p.sz = p.g.position.z; emit('pickupStart', { item: p.item, x: p.x, z: p.z, source: p.source, kind: p.kind }); }   // animations polish: host bend/reach starts with the collect flight; grant still lands at flight end
        } else {
          p.ct += dt / 0.35; var k = Math.min(1, p.ct), e = 1 - (1 - k) * (1 - k);
          p.g.position.set(p.sx + (P.x - p.sx) * e, p.sy + ((P.y || p.sy) + 1.4 * U - p.sy) * e, p.sz + (P.z - p.sz) * e);
          p.g.scale.setScalar(Math.max(0.05, 1 - k * 0.9)); p.core.rotation.y += dt * 12;
          if (k >= 1) {
            if (grantPickup(p)) { group.remove(p.g); pickups.splice(i, 1); }
            else { p.state = 'idle'; p.retryAt = now + 2; p.g.scale.setScalar(1); p.g.position.set(p.x, p.y, p.z); }   // grant failed (e.g. carry max): the loot stays in the world
          }
        }
      }
    }
    function pullPickups(P, rangeM) { var n = 0; pickups.forEach(function (p) { if (p.state === 'idle' && dist2d(P.x - p.x, P.z - p.z) / U <= (rangeM || 18)) { p.state = 'collect'; p.ct = 0; p.sx = p.g.position.x; p.sy = p.g.position.y; p.sz = p.g.position.z; n++; } }); return n; }
    function freezeNearest(P, rangeM, sec) {
      // 2026-12-03 finite guards: Infinity sec froze forever, Infinity range
      // froze at any distance; invalid inputs keep the old defaults (24 m / 4 s).
      // 2026-12-06: huge-finite/coercive values take the same defaults — caps
      // sit above every real caller (32 m / 4 s), so valid freezes are unchanged.
      if (!P || typeof P.x !== 'number' || !isFinite(P.x) || typeof P.z !== 'number' || !isFinite(P.z)) return false;
      var range = typeof rangeM === 'number' && isFinite(rangeM) && rangeM > 0 && rangeM <= 64 ? rangeM : 24;
      var secs = typeof sec === 'number' && isFinite(sec) && sec > 0 && sec <= 10 ? sec : 4;
      var best = null, bd = Infinity, now = nowS();
      camps.forEach(function (c) { c.mobs.forEach(function (m) { if (m.dead) return; var d = dist2d(m.x - P.x, m.z - P.z) / U; if (d < bd) { bd = d; best = m; } }); });
      if (!best || bd > range) return false;
      best.frozenUntil = now + secs; best.state = 'chase'; emit('freeze', { type: best.kind, x: best.x, z: best.z }); return true;
    }
    function setDecoy(d, sec) { decoy = d ? { x: d.x, z: d.z, until: nowS() + (sec || 12) } : null; return decoy; }
    function night() { return o.nightFactor ? o.nightFactor() : 0; }
    var lockedKey = null, plateClock = 0;
    function mobKey(m) { return m.key || (m.key = m.hx + ',' + m.hz); }   // pass16: home never moves, so cache the id string instead of allocating it 2x/sim-mob/frame + 1x/mob/targets() call
    function setBar(mob) { drawPlate(mob); }
    function plateVisible(mob, d) {
      if (mob.dead || mobKey(mob) === lockedKey) return false;   // locked target: the lock-on DOM plate replaces the sprite plate (no double plate)
      var boss = !!BOSS[mob.kind];
      if (d >= (boss ? 90 : 70)) return false;
      if (!(mob.hp < mob.max || mob.state === 'chase' || mob.state === 'windup' || mob.flash > 0)) return false;
      if (!boss && d > 58 && !(mob.hp < mob.max * 0.5 || mob.state === 'windup')) return false;   // distant non-target clutter cut
      return true;
    }
    function updatePlateVisual(mob, d, now) {
      var pr = mob.g.userData.parts; if (!pr.bar || !pr.plate) return;
      var p = pr.plate, isLocked = mobKey(mob) === lockedKey;
      if (p.locked !== isLocked) { p.locked = isLocked; p.drawKey = ''; }
      if (pr.lockRing) { pr.lockRing.visible = isLocked && !mob.dead; if (pr.lockRing.visible) { pr.lockRing.rotation.z = (now * 1.4) % 6.2832; pr.lockRing.scale.setScalar(1.35 + 0.08 * Math.sin(now * 6)); } }
      if (pr.bossRing) pr.bossRing.rotation.z = (now * 0.5) % 6.2832;
      var visible = plateVisible(mob, d); pr.bar.visible = visible; if (!visible) { p.deovX = 0; p.deovY = 0; p.deovZ = 0; return; }
      var compact = !p.boss && !isLocked && d > 38;
      if (p.compact !== compact) { p.compact = compact; p.drawKey = ''; }
      var distK = d <= 18 ? 1 : d >= 55 ? 1.28 : 1 + (d - 18) / 37 * 0.28;
      var popK = (mob.state === 'windup' ? 1.06 : 1) * (now < p.hitUntil ? 1.07 : 1) * (isLocked ? 1.12 : 1);
      pr.bar.scale.set((p.baseW || 2.95) * distK * popK, (p.baseH || 0.885) * distK * popK, 1);
      var stagI = mob.camp && mob.camp.mobs ? mob.camp.mobs.indexOf(mob) : 0, stagTier = stagI % 3, stagRow = Math.floor(stagI / 3) % 2; p.anchorY = (p.baseY != null ? p.baseY : pr.bar.position.y) + (isLocked || p.boss ? 0 : stagTier * 0.2);   // lane8: vertical stagger so clustered camp plates stop clipping each other's names (presentation only)
      var stagLat = (isLocked || p.boss) ? 0 : (stagTier - 1) * 1.0 + stagRow * 0.85; if (stagLat > 1.25) stagLat = 1.25; if (stagLat < -1.25) stagLat = -1.25; p.anchorX = (p.baseX != null ? p.baseX : 0) + stagLat;   // lane8-refill: horizontal separation too — same-tier neighbours (camp slots 0/3, 1/4) shared a height and still overlapped sideways; local x is screen-horizontal since the mob faces the player
      pr.bar.position.set(p.anchorX + (p.deovX || 0), p.anchorY + (p.deovY || 0), p.deovZ || 0);   // lane8-refill3: stagger is the anchor; deoverlapPlates() adds a screen-space offset on top when plates still collide on screen (converged chase)
      var opacity = p.boss || isLocked ? 1 : d > 55 ? 0.72 : d > 38 ? 0.86 : 1;
      if (pr.bar.material && Math.abs((p.opacity == null ? 1 : p.opacity) - opacity) > 0.01) { pr.bar.material.opacity = opacity; p.opacity = opacity; }
      drawPlate(mob, now);
    }
    /* lane8-refill3: screen-space plate de-overlap. The camp-slot stagger (lane8/refill) separates
       plates in mob-local space, but a converged chase still projects neighbours onto the same
       screen rect (host frame 23: middle plate clipped). This pass projects each visible plate's
       stagger anchor through the host camera, resolves rect overlaps in screen space (boss plates
       immovable, windup/strike plates next, nearer plates before farther), and eases a capped
       local offset onto the plate. Presentation only — no timing/damage/balance data touched.
       Without a camera (unit tests, camera-less hosts) it is a no-op and the stagger stands. */
    var _deovPool = []; for (var _dpi = 0; _dpi < 64; _dpi++) _deovPool.push({ mob: null, p: null, cx: 0, cy: 0, hw: 0, hh: 0, dist: 0, pri: 2, boss: false, shX: 0, shY: 0, kX: 1, kY: 1, yaw: 0, s: 1 });
    var _deovV = new THREE.Vector3(), _deovV2 = new THREE.Vector3(), _deovR = new THREE.Vector3(), _deovU2 = new THREE.Vector3(), _deovF = new THREE.Vector3();
    function deoverlapPlates() {
      var cam = o.camera; if (!cam || !cam.projectionMatrix || !cam.matrixWorld || !cam.position) return;
      if (cam.updateMatrixWorld) cam.updateMatrixWorld();
      var e = cam.matrixWorld.elements; if (!e) return;
      _deovR.set(e[0], e[1], e[2]); _deovU2.set(e[4], e[5], e[6]); _deovF.set(-e[8], -e[9], -e[10]);
      var cp = cam.position, n = 0;
      for (var ci = 0; ci < camps.length && n < _deovPool.length; ci++) {
        var mobs2 = camps[ci].mobs;
        for (var mi = 0; mi < mobs2.length && n < _deovPool.length; mi++) {
          var mob = mobs2[mi]; if (mob.dead || !mob.g.visible) continue;
          var pr = mob.g.userData.parts; if (!pr.bar || !pr.bar.visible || !pr.plate) continue;
          var p = pr.plate, g = mob.g, s = g.scale.x || 1, yaw = g.rotation.y, c = Math.cos(yaw), sn = Math.sin(yaw);
          var lx = (p.anchorX || 0) * s, ly = (p.anchorY || 0) * s;
          var wx = g.position.x + lx * c, wy = g.position.y + ly, wz = g.position.z - lx * sn;
          _deovV.set(wx - cp.x, wy - cp.y, wz - cp.z); var dist = _deovV.length(); if (dist < 1e-3 || _deovV.dot(_deovF) <= 0) continue;
          _deovV.set(wx, wy, wz).project(cam); if (_deovV.z > 1 || _deovV.z < -1 || Math.abs(_deovV.x) > 1.4 || Math.abs(_deovV.y) > 1.4) continue;
          var wW = pr.bar.scale.x * s, wH = pr.bar.scale.y * s; if (!(wW > 0) || !(wH > 0)) continue;
          _deovV2.set(wx + _deovR.x * wW * 0.5, wy + _deovR.y * wW * 0.5, wz + _deovR.z * wW * 0.5).project(cam);
          var hw = Math.abs(_deovV2.x - _deovV.x);
          _deovV2.set(wx + _deovU2.x * wH * 0.5, wy + _deovU2.y * wH * 0.5, wz + _deovU2.z * wH * 0.5).project(cam);
          var hh = Math.abs(_deovV2.y - _deovV.y);
          if (!(hw > 0) || !(hh > 0)) continue;
          var en = _deovPool[n++]; en.mob = mob; en.p = p; en.cx = _deovV.x; en.cy = _deovV.y; en.hw = hw; en.hh = hh; en.dist = dist;
          en.boss = !!p.boss; en.pri = en.boss ? 0 : (mob.phase === 'windup' || mob.phase === 'strike' || mob.state === 'windup') ? 1 : 2;
          en.shX = 0; en.shY = 0; en.kX = hw / (wW * 0.5); en.kY = hh / (wH * 0.5); en.yaw = yaw; en.s = s;
        }
      }
      if (n < 2) return;
      for (var si = 1; si < n; si++) { var cur = _deovPool[si], sj = si - 1; while (sj >= 0 && (_deovPool[sj].pri > cur.pri || (_deovPool[sj].pri === cur.pri && _deovPool[sj].dist > cur.dist))) { _deovPool[sj + 1] = _deovPool[sj]; sj--; } _deovPool[sj + 1] = cur; }
      var pad = 0.004;
      for (var pi2 = 0; pi2 < n; pi2++) { _deovPool[pi2].cx0 = _deovPool[pi2].cx; _deovPool[pi2].cy0 = _deovPool[pi2].cy; }
      /* Placed-stack sweep: higher-priority plates are placed first and never move again; each later
         plate tries a full up-stack and a full down-stack past the placed plates it overlaps and
         takes the smaller displacement that fits the offset cap (sideways only if neither vertical
         stack fits). Candidate stacks cannot oscillate the way pairwise push-apart does when a
         plate sits between two neighbours. */
      for (var bi = 0; bi < n; bi++) {
        var b = _deovPool[bi]; if (b.boss) continue;
        var capY = 2.2 * U * b.kY, capX = 1.4 * U * b.kX;
        var upCy = b.cy0, dnCy = b.cy0, guard, hit;
        for (guard = 0; guard < 12; guard++) { hit = null; for (var ai = 0; ai < bi; ai++) { var a = _deovPool[ai]; if (Math.abs(b.cx0 - a.cx) < a.hw + b.hw && Math.abs(upCy - a.cy) < a.hh + b.hh) { hit = a; break; } } if (!hit) break; upCy = hit.cy + hit.hh + b.hh + pad; }
        for (guard = 0; guard < 12; guard++) { hit = null; for (var aj = 0; aj < bi; aj++) { var a2 = _deovPool[aj]; if (Math.abs(b.cx0 - a2.cx) < a2.hw + b.hw && Math.abs(dnCy - a2.cy) < a2.hh + b.hh) { hit = a2; break; } } if (!hit) break; dnCy = hit.cy - hit.hh - b.hh - pad; }
        var upD = upCy - b.cy0, dnD = b.cy0 - dnCy, upOk = upD <= capY, dnOk = dnD <= capY;
        if (upOk && (!dnOk || upD <= dnD)) { b.cy = upCy; b.shY = upD; }
        else if (dnOk) { b.cy = dnCy; b.shY = -dnD; }
        else {
          var sideCx = b.cx0, dirX = 1;
          for (guard = 0; guard < 12; guard++) { hit = null; for (var ak = 0; ak < bi; ak++) { var a3 = _deovPool[ak]; if (Math.abs(sideCx - a3.cx) < a3.hw + b.hw && Math.abs(b.cy0 - a3.cy) < a3.hh + b.hh) { hit = a3; break; } } if (!hit) break; if (guard === 0) dirX = b.cx0 >= hit.cx ? 1 : -1; sideCx = hit.cx + dirX * (hit.hw + b.hw + pad); }
          if (Math.abs(sideCx - b.cx0) <= capX) { b.cx = sideCx; b.shX = sideCx - b.cx0; }
          else { b.cy = b.cy0 + capY; b.shY = capY; }   // cap binds in every direction: best-effort up-stack at the cap
        }
      }
      for (var k = 0; k < n; k++) {
        var en2 = _deovPool[k], p2 = en2.p;
        var wdx = (_deovR.x * (en2.shX / en2.kX) + _deovU2.x * (en2.shY / en2.kY)), wdy = (_deovR.y * (en2.shX / en2.kX) + _deovU2.y * (en2.shY / en2.kY)), wdz = (_deovR.z * (en2.shX / en2.kX) + _deovU2.z * (en2.shY / en2.kY));
        var c2 = Math.cos(en2.yaw), s2 = Math.sin(en2.yaw);
        var tX = (wdx * c2 - wdz * s2) / en2.s, tY = wdy / en2.s, tZ = (wdx * s2 + wdz * c2) / en2.s;
        p2.deovX = (p2.deovX || 0) + (tX - (p2.deovX || 0)) * 0.45;
        p2.deovY = (p2.deovY || 0) + (tY - (p2.deovY || 0)) * 0.45;
        p2.deovZ = (p2.deovZ || 0) + (tZ - (p2.deovZ || 0)) * 0.45;
        var bar2 = en2.mob.g.userData.parts.bar;
        bar2.position.set((p2.anchorX || 0) + p2.deovX, (p2.anchorY || 0) + p2.deovY, p2.deovZ);
      }
    }
    var tmpA = 0;
    var _teleQ = new THREE.Quaternion(), _teleQ2 = new THREE.Quaternion(), _teleN = new THREE.Vector3(), _teleUp = new THREE.Vector3(0, 1, 0), _teleX = new THREE.Vector3(1, 0, 0), _teleZ = new THREE.Vector3(0, 0, 1);
    function setTeleTilt(m, spin, mesh) {   // lane8-refill2: lay the sacred telegraph on the local terrain slope (flat plane sliced through host slopes — arctic frame audit); presentation only, shape/timing untouched
      var gx = 0, gz = 0;
      if (m.groundY == null && hAt) {
        var d = 1.5 * U;
        gx = (hAt(m.x + d, m.z) - hAt(m.x - d, m.z)) / (2 * d);
        gz = (hAt(m.x, m.z + d) - hAt(m.x, m.z - d)) / (2 * d);
        var gl = dist2d(gx, gz), maxG = Math.tan(0.6);
        if (gl > maxG) { gx *= maxG / gl; gz *= maxG / gl; }
      }
      var nx = -gx, nz = -gz, yaw = (m.g && m.g.rotation) ? m.g.rotation.y : (m.yaw || 0), c = Math.cos(yaw), s = Math.sin(yaw);
      _teleN.set(nx * c - nz * s, 1, nx * s + nz * c).normalize();
      _teleQ.setFromUnitVectors(_teleUp, _teleN);
      _teleQ2.setFromAxisAngle(_teleX, -Math.PI / 2); _teleQ.multiply(_teleQ2);
      _teleQ2.setFromAxisAngle(_teleZ, spin); _teleQ.multiply(_teleQ2);
      mesh.quaternion.copy(_teleQ);
    }
    // fluid yaw (2026-12-06): mobs used to snap m.yaw = atan2(...) in one frame when the
    // target strafed; turn toward the desired yaw on the shortest path with an eased,
    // capped rate instead. Windup tracks faster so strikes still land on the player.
    function turnToward(m, desired, dt, rate) {
      var d = desired - m.yaw;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      if (!(dt > 0)) return;
      var want = d * 10; if (want > rate) want = rate; else if (want < -rate) want = -rate;
      var cur = m.turnVel || 0;
      cur += (want - cur) * (1 - Math.exp(-dt / 0.05));
      var stepA = cur * dt;
      if ((d > 0 && stepA > d) || (d < 0 && stepA < d)) { stepA = d; cur = d / dt; }
      m.yaw += stepA; m.turnVel = cur;
      if (d > -0.002 && d < 0.002) { m.yaw = desired; m.turnVel = 0; }
    }
    function dist2d(ax, az) { return Math.sqrt(ax * ax + az * az); }   // hot path: hypot measured 6.2x this (2026-12-06 bench)
    function update(dt) {
      dt = +dt; if (!isFinite(dt) || !(dt > 0)) dt = 0;   // attacks/movesets 2026-12-04: NaN dt poisoned cd/bob/windup/positions forever, Infinity forced strikes and teleports, negative dt rewound timers — a bad frame now freezes time-dependent state (dt=0, the devkit frozen frame); valid dt untouched. Also guards updatePickups/updateFloaters/updateProjectiles below.
      var pl = o.getPlayer ? o.getPlayer() : null; if (!pl || !pl.pos) return; var P = pl.pos, alive = pl.alive !== false, nt = night(), now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; if (dt > 0) plateClock += dt;
      for (var ci = 0; ci < camps.length; ci++) {
        var camp = camps[ci], dc = dist2d(P.x - camp.x, P.z - camp.z) / U, vis = dc < TUNE.showM, sim = dc < TUNE.simM;
        /* purple-encounters 2026-12-06: interior camps (fixed groundY) only
         * simulate/aggro on their own level — a player standing on the plinth
         * 14 m above the dungeon floor must not wake the guards through the
         * ceiling. Non-finite P.y keeps the legacy 2D read (harness compat). */
        if (camp.groundY != null && isFinite(P.y) && Math.abs(P.y - camp.groundY) > 6 * U) { sim = false; vis = false; }
        camp.near = sim; camp.marker.visible = vis; camp.fire.scale.y = U * (0.8 + 0.25 * Math.sin(now * 8 + ci));
        for (var mi = 0; mi < camp.mobs.length; mi++) {
          var m = camp.mobs[mi], tp = TYPES[m.kind], g = m.g, spd = tp.speed * (m.speedK || 1);   // skeleton variation: per-skeleton speed roll (owner 2026-12-03)
          if (m.dead) {   // respawn timer runs in real time even when you are far away
            if (m.actDeath && m.mixer) { if (!m.deathPlayed) { m.deathPlayed = true; if (m.actCur) m.actCur.fadeOut(0.1); m.actDeath.reset(); m.actDeath.setLoop(THREE.LoopOnce, 1); m.actDeath.clampWhenFinished = true; m.actDeath.fadeIn(0.1).play(); m.actCur = m.actDeath; } m.mixer.update(dt); }
            if (m.deadT < 0.7) { m.deadT += dt; var foldR = reactionFor(m); g.userData.parts.inner.rotation.x = foldR ? 1.4 * foldR.foldK : Math.min(1.4, m.deadT * 2.4); if (foldR) g.userData.parts.inner.rotation.y = 0.5 * foldR.twistK; }   // attacks/reactions 2026-12-05: kill fold eases the fall with the reaction twist; legacy linear fall stands without the moves module
            /* lane03R5: the corpse must finish settling on the ground. The old settle ran only inside the
               0.7 s fall window at 0.4 m/s, so hover kinds (wraith/shade/shadow_wraith/gull/drone, lift
               ~1.2 m) froze mid-air as floating corpses. Settle at 2 m/s until ground height, however
               long that takes, and bring the contact shadow back up with the body. */
            var gy = groundYFor(m, m.x, m.z); if (g.position.y > gy) { g.position.y = Math.max(gy, g.position.y - dt * 2.0 * U); if (g.userData.parts.shadow && tp.hover) g.userData.parts.shadow.position.y = 0.03 - ((g.position.y - gy) / U) / tp.scale; }
            g.visible = vis; if (g.userData.parts.bar) g.userData.parts.bar.visible = false; if (g.userData.parts.lockRing) g.userData.parts.lockRing.visible = false;   // lane03: the fallen body stays readable in place until respawn (was hidden at 0.7 s, so the defeat outcome vanished before the drop could be read)
            var dp = g.userData.parts; if (dp.tele) dp.tele.visible = false; if (dp.teleHalo) dp.teleHalo.visible = false; if (dp.skullHand) dp.skullHand.visible = false; if (dp.boneHand) dp.boneHand.visible = false; if (m.skullMark) m.skullMark.visible = false;   // attacks/telegraphs 2026-12-05: attack presentation never rides the corpse — the fall rotation stood the telegraph plane vertical as a red dome, and the skull landing marker outlived its thrower
            if (now >= m.respawnAt) { m.dead = false; m.deathPlayed = false; m.hp = m.max; m.x = m.hx; m.z = m.hz; m.state = 'idle'; m.percept = 0; m.perceptState = 'unaware'; m.deadT = 0; m.reactT = 0; m.reactDur = 0; m.reactKilled = false; g.userData.parts.inner.rotation.x = 0; setBar(m); g.visible = vis; emit('respawn', { type: m.kind, camp: camp.id }); }
            continue;
          }
          g.visible = vis; if (!sim) continue;
          if (m.frozenUntil && now < m.frozenUntil) { g.position.set(m.x, groundYFor(m, m.x, m.z) + (tp.hover ? (1.2 + Math.sin(m.bob * 0.5) * 0.4) * U : 0), m.z); g.rotation.y = m.yaw; if (g.userData.parts.shadow && tp.hover) g.userData.parts.shadow.position.y = 0.03 - (1.2 + Math.sin(m.bob * 0.5) * 0.4) / tp.scale; g.userData.parts.inner.scale.setScalar(1); updatePlateVisual(m, dist2d(P.x - m.x, P.z - m.z) / U, plateClock); continue; }
          var tx = P.x, tz = P.z;
          if (decoy && now < decoy.until && dist2d(decoy.x - m.x, decoy.z - m.z) / U < (tp.aggroM || TUNE.aggroM) * 1.2) { tx = decoy.x; tz = decoy.z; }
          var dx = tx - m.x, dz = tz - m.z, d = dist2d(dx, dz) / U, aggro = (tp.aggroM || TUNE.aggroM) * (1 + 0.3 * nt) * (tp.pack ? 1.35 : 1) * (tp.scent && now < scentUntil ? 0.12 : 1) * (safeFn && safeFn(P.x, P.z) ? (tp.pack ? 0.1 : 0.6) : 1), home = dist2d(m.x - m.hx, m.z - m.hz) / U, dmgK = 1 + 0.3 * nt;
          m.cd -= dt; m.skullCd = (m.skullCd || 0) - dt; m.flash -= dt; if (m.guardT > 0) m.guardT -= dt; if (m.reactDur > 0 && m.reactT < m.reactDur) m.reactT += dt; m.bob += dt * (m.state === 'chase' ? 4.5 + spd * 0.85 : m.state === 'return' ? 3.5 + spd * 0.6 : 3);   // rigging r2: gait cadence scales with mob speed (was fixed 9/3 — fast kinds slid, slow kinds churned)
          if (m.state === 'idle') { m.t -= dt; if (m.t <= 0) { m.t = 2 + Math.random() * 4; var wa = Math.random() * 6.28, wr = Math.random() * TUNE.wanderM * U; m.wx = m.hx + Math.cos(wa) * wr; m.wz = m.hz + Math.sin(wa) * wr; }
            var ex = m.wx - m.x, ez = m.wz - m.z, ed = dist2d(ex, ez); if (ed > 0.5 * U && m.perceptState !== 'suspicious') { m.x += ex / ed * spd * 0.35 * U * dt; m.z += ez / ed * spd * 0.35 * U * dt; turnToward(m, Math.atan2(ex, ez), dt, 5); }
            { var _fc = d > 0.001 ? (Math.sin(m.yaw) * dx + Math.cos(m.yaw) * dz) / (d * U) : 1;
              var _los = o.lineOfSight ? !!o.lineOfSight(m.x, m.z, tx, tz) : true;
              var _ps = perceptionStep(m.percept || 0, dt, { d: alive ? d : 1e9, radius: aggro, facingCos: _fc, los: _los, scentK: (tp.scent && now < scentUntil) ? 0.35 : 1 });
              var _was = m.perceptState; m.percept = _ps.value; m.perceptState = _ps.state;
              if (_ps.state === 'suspicious') { turnToward(m, Math.atan2(dx, dz), dt, 4); if (_was !== 'suspicious') emit('suspicious', { type: m.kind, x: m.x, z: m.z }); }
              if (alive && _ps.state === 'aggro') { m.state = 'chase'; emit('aggro', { type: m.kind }); if (tp.pack) camp.mobs.forEach(function (q) { if (q.kind === m.kind && q.state === 'idle' && !q.dead) { q.state = 'chase'; q.percept = 1; q.perceptState = 'aggro'; } }); } } }
          else if (m.state === 'chase') {
            var pf = m.lunge > 0 ? 0 : m.recover > 0 ? 0.35 : 1;   // attack-cycle planting: feet plant through the strike, recovery advances at 35% (damage/cooldown unchanged)
            var profM = combatProfileFor(m.kind), dU = Math.max(d * U, 1e-6), fwdX = dx / dU, fwdZ = dz / dU, sideX = -fwdZ, sideZ = fwdX;
            var campIdx = mi, orbitDir = ((m.atkN || 0) + campIdx) % 2 ? -1 : 1;
            var betweenAttacks = m.cd > 0 && m.lunge <= 0 && m.recover <= 0;
            if (!alive || d > (tp.leashM || TUNE.leashM) || home > (tp.leashM || TUNE.leashM)) { m.state = 'return'; }
            else if (tp.ranged) { var wr2 = tp.ranged; if (d > wr2) { m.x += fwdX * spd * pf * U * dt; m.z += fwdZ * spd * pf * U * dt; } else if (d < wr2 * 0.6) { m.x -= fwdX * spd * pf * U * dt; m.z -= fwdZ * spd * pf * U * dt; } else if (betweenAttacks) { m.x += sideX * orbitDir * spd * 0.34 * U * dt; m.z += sideZ * orbitDir * spd * 0.34 * U * dt; } turnToward(m, Math.atan2(dx, dz), dt, 7);
              if (d <= wr2 * 1.15 && m.cd <= 0) { var busy2 = 0; for (var q2 = 0; q2 < camp.mobs.length; q2++) if (camp.mobs[q2].state === 'windup') busy2++; if (busy2 < TUNE.maxAttackers) { m.state = 'windup'; m.windup = m.windupMax = tp.windup || TUNE.windup; m.atkN = (m.atkN || 0) + 1; } } }   // lane02r6: atkN counts at windup entry so the lead arm picked for the windup is the one that strikes (was incremented at strike start: lead/trail swapped roles at the seam, a 0.2 rad pop on alternate attacks)
            else if (tp.skull && m.skullCd <= 0 && m.lunge <= 0 && m.recover <= 0 && d <= tp.skull.rangeM && d > TUNE.reachM + 0.5) { var busyS = 0; for (var qs = 0; qs < camp.mobs.length; qs++) if (camp.mobs[qs].state === 'windup') busyS++; if (busyS < TUNE.maxAttackers) { m.state = 'windup'; m.windup = m.windupMax = tp.windup || TUNE.windup; m.atkN = (m.atkN || 0) + 1; m.atkKind = 'skull'; m.throwN = (m.throwN || 0) + 1; m.throwBone = (m.throwN % 2 === 0); turnToward(m, Math.atan2(dx, dz), dt, 12); } else { m.x += fwdX * spd * pf * U * dt; m.z += fwdZ * spd * pf * U * dt; turnToward(m, Math.atan2(dx, dz), dt, 7); } }   // bones and skulls alternate per throw (owner 2026-12-03)
            else if (d > TUNE.reachM) { var mx = fwdX, mz = fwdZ; if (betweenAttacks && d < TUNE.reachM * 3.4 && profM.move !== 'advance') { mx += sideX * 0.38 * orbitDir; mz += sideZ * 0.38 * orbitDir; var ml = dist2d(mx, mz) || 1; mx /= ml; mz /= ml; } m.x += mx * spd * pf * U * dt; m.z += mz * spd * pf * U * dt; turnToward(m, Math.atan2(dx, dz), dt, 7); }
            else if (betweenAttacks) { var rvx = 0, rvz = 0; if (profM.move === 'backstep') { if (d < TUNE.reachM * 0.9) { rvx = -fwdX; rvz = -fwdZ; } else { rvx = sideX * 0.35 * orbitDir; rvz = sideZ * 0.35 * orbitDir; } } else if (profM.move === 'advance') { if (d > TUNE.reachM * 0.72) { rvx = fwdX * 0.35; rvz = fwdZ * 0.35; } } else { rvx = sideX * orbitDir; rvz = sideZ * orbitDir; } m.x += rvx * spd * 0.42 * U * dt; m.z += rvz * spd * 0.42 * U * dt; turnToward(m, Math.atan2(dx, dz), dt, 7); }
            else if (m.cd <= 0) { var busy = 0; for (var q = 0; q < camp.mobs.length; q++) if (camp.mobs[q].state === 'windup') busy++; if (busy < TUNE.maxAttackers) { m.state = 'windup'; m.windup = m.windupMax = tp.windup || TUNE.windup; m.atkN = (m.atkN || 0) + 1; m.atkKind = null; } } }   // lane02r6: atkN at windup entry (see ranged branch above)
          else if (m.state === 'windup') { m.windup -= dt; turnToward(m, Math.atan2(dx, dz), dt, 12); g.userData.parts.inner.position.y = -0.07 * (m.charRig ? 0.5 : 1) * (1 - Math.max(0, m.windup) / (m.windupMax || 0.6));   // rigging r2: anticipation crouch through windup (was 40 Hz jitter); halved on rigged bodies — the Fight clip already crouches, stacking both read as jank
            if (m.windup <= 0) { m.lunge = m.lungeMax = tp.strike || 0.18; m.recover = m.recoverMax = tp.recover || 0.25; m.phase = 'strike'; m.cd = TUNE.cd; m.state = 'chase';   // strike starts; the hit lands on the contact frame below, not here (lane02r6: crouch no longer resets to 0 here — it releases through the strike below; atkN now counts at windup entry)
              m.contactAt = tp.contactAt != null ? tp.contactAt : 0.6; m.contactDone = false; m.contactHold = 0; m.pendingDmg = Math.round(tp.dmg * dmgK); } }   // snapshot damage at strike start; applied at contact if the blow still connects
          else if (m.state === 'return') { var rx = m.hx - m.x, rz = m.hz - m.z, rd = dist2d(rx, rz); if (rd < 1.5 * U) { m.state = 'idle'; m.hp = m.max; setBar(m); } else { m.x += rx / rd * spd * 1.4 * U * dt; m.z += rz / rd * spd * 1.4 * U * dt; turnToward(m, Math.atan2(rx, rz), dt, 7); m.hp = Math.min(m.max, m.hp + dt * 12); setBar(m); } if (alive && d < aggro * 0.6 && home < TUNE.leashM * 0.5) m.state = 'chase'; }
          /* purple-encounters 2026-12-06: bounded interior guards stay in
           * their room — movement clamps to the camp bounds after every
           * state step, so chase/wander/return can never cross a wall. */
          if (camp.bounds) { m.x = Math.max(camp.bounds.x0, Math.min(camp.bounds.x1, m.x)); m.z = Math.max(camp.bounds.z0, Math.min(camp.bounds.z1, m.z)); }
          g.position.set(m.x, groundYFor(m, m.x, m.z) + (tp.hover ? (1.2 + Math.sin(m.bob * 0.5) * 0.4) * U : 0), m.z); var rpC = m.recover > 0 ? 1 - Math.max(0, m.recover) / (m.recoverMax || 0.25) : 0, eRC = (rpC < 0.5 ? 4 * rpC * rpC * rpC : 1 - Math.pow(-2 * rpC + 2, 3) / 2) + 0.08 * Math.sin(rpC * Math.PI), crabSq = m.kind !== 'crab' ? 0 : m.state === 'windup' ? 1 - Math.pow(Math.max(0, m.windup) / (m.windupMax || 0.6), 3) : m.lunge > 0 ? 1 : m.recover > 0 ? 1 - eRC : 0; g.rotation.y = m.yaw + (m.kind === 'crab' ? (Math.PI / 2) * (1 - crabSq) : 0);   // crab scuttle: body sideways to travel, squares up to the player through windup+strike+recover (lane02r5: square-up/turn-back eased over windup/recover, was an instant 90-degree snap at both seams)
          var pr = g.userData.parts; if (pr.shadow && tp.hover) pr.shadow.position.y = 0.03 - (1.2 + Math.sin(m.bob * 0.5) * 0.4) / tp.scale;   // blob stays on the ground while the wraith hovers
          if (pr.arm0) { var swA = m.state === 'windup' ? 0.7 - 0.55 * (1 - Math.pow(Math.max(0, m.windup) / (m.windupMax || 0.6), 3)) : m.lunge > 0 ? 0.15 + 0.55 * Math.pow(Math.min(1, (1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18)) / (m.contactAt != null ? m.contactAt : 0.6)), 3) : (m.recover > 0 || m.state === 'chase') ? 0.7 : 0.15, sw = Math.sin(m.bob) * swA; pr.arm0.rotation.x = -1.2 + sw; pr.arm1.rotation.x = -1.2 - sw; }
          if (pr.skullHand) pr.skullHand.visible = (m.state === 'windup' && m.atkKind === 'skull' && !m.throwBone);   // throw telegraph: skull or bone raised in hand through the windup
          if (pr.boneHand) pr.boneHand.visible = (m.state === 'windup' && m.atkKind === 'skull' && !!m.throwBone);   // lane02r5: swing amplitude eases 0.7->0.15 over windup and back by the contact frame (was an instant amplitude switch popping the un-overridden arm at chase->windup)
          if (m.atkKind === 'skull' && m.state === 'windup') { if (!m.skullMark) { m.skullMark = new THREE.Mesh(G.ring, skullMarkMat); m.skullMark.rotation.x = -Math.PI / 2; m.skullMark.renderOrder = 2; group.add(m.skullMark); } var mkK = 1 - Math.max(0, m.windup) / (m.windupMax || 0.6); m.skullMark.visible = true; m.skullMark.position.set(P.x, groundYFor(m, P.x, P.z) + 0.07, P.z); m.skullMark.scale.setScalar((2.6 - mkK * 1.1) * U); } else if (m.skullMark) m.skullMark.visible = false;   // art pass: violet landing marker converges on the aim point through the skull windup
          // leg gait: diagonal pairs on quadrupeds, counter-swing on bipeds (legs were static)
          if (pr.leg0) { var wpL = m.state === 'windup' ? 1 - Math.max(0, m.windup) / (m.windupMax || 0.6) : 0, spL = m.lunge > 0 ? 1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18) : 0, rpL = (m.lunge <= 0 && m.recover > 0) ? 1 - Math.max(0, m.recover) / (m.recoverMax || 0.25) : 0, eWL = 1 - Math.pow(1 - wpL, 3), uSL = spL <= 0 ? 0 : Math.min(1, spL / (m.contactAt != null ? m.contactAt : 0.6)), eRL = (rpL < 0.5 ? 4 * rpL * rpL * rpL : 1 - Math.pow(-2 * rpL + 2, 3) / 2) + 0.08 * Math.sin(rpL * Math.PI), ga = m.state === 'windup' ? 0.55 - 0.4 * eWL : m.lunge > 0 ? 0.15 - 0.04 * uSL * uSL * uSL : m.recover > 0 ? 0.11 + 0.44 * eRL : m.state === 'chase' ? 0.55 : m.state === 'return' ? 0.45 : 0.15, gs = Math.sin(m.bob) * ga;   // planted feet read through strike/recovery (lane02r5: gait amplitude eases between phase values, was instant 0.55<->0.15 / 0.275->0.55 switches popping legs at chase->windup and recover->chase)
            if (pr.leg2) { pr.leg0.rotation.x = gs; pr.leg3.rotation.x = gs; pr.leg1.rotation.x = -gs; pr.leg2.rotation.x = -gs; }
            else { pr.leg0.rotation.x = -gs * 0.85; pr.leg1.rotation.x = gs * 0.85; } }
          if (tp.hover) pr.inner.rotation.z = Math.sin(m.bob * 0.5) * 0.06;   // hover sway
          if (pr.tail) pr.tail.rotation.y = Math.sin(m.bob * 0.7) * 0.18;   // scorpion tail sway
          var rk = m.flash > 0 ? Math.min(1, m.flash / 0.1) : 0, rke = rk * rk * (3 - 2 * rk);   // rigging r2: eased hit-recoil envelope (was a binary snap)
          var react = reactionFor(m);   // attacks/reactions 2026-12-05: reaction drives replace the recoil lean when the moves module is present; flash envelope still owns the material flash
          pr.inner.rotation.x = (m.hunch || 0) - (react ? 0.175 * react.leanK : 0.14 * rke);   // skeleton variation: per-skeleton hunch + hit recoil (death fall owns rotation.x while dead)
          if (m.charMats) { var fw2 = rke * 0.9; m.charMats.forEach(function (cm) { if (cm.emissive && cm.userData.baseEmissive) cm.emissive.copy(cm.userData.baseEmissive).lerp(FLASH_WHITE, fw2); }); }   // art pass: rigged bodies flash on hit, same eased envelope as the recoil
          if (m.lunge > 0) {
            if (m.contactHold > 0) m.contactHold -= dt; else m.lunge -= dt;   // contact hold: the pose dwells on the connecting frame before follow-through
            var lm = m.lungeMax || 0.18, lsp = Math.min(1, Math.max(0, (lm - m.lunge) / lm));   // lane02r7: clamp strike progress at 1 — the decrement overshoot (lsp>1) drove the lunge profile negative for one frame at strike->recover, then it snapped back to 0 (dip up to 0.035 at 240 Hz / 0.144 at 60 Hz); contact frame and timings unchanged
            var caL = m.contactAt != null ? m.contactAt : 0.6;
            var lProf = lsp < caL ? Math.sin((lsp / caL) * Math.PI / 2) : Math.cos(((lsp - caL) / (1 - caL)) * Math.PI / 2);   // lane02r: lunge depth peaks ON the contact frame (was sin peak at 0.5, already receding for late-contact kinds)
            pr.inner.position.z = lProf * ((m.atkN || 1) % 2 ? 0.3 : 0.42) * (m.charRig ? 0.35 : 1);   // strike lunge (depth alternates per attack, r3); rigged bodies: the Fight clip owns the lunge, inner translation only accents it (full stack slid the feet)
            if (!m.contactDone && lsp >= (m.contactAt != null ? m.contactAt : 0.6)) {   // HIT FRAME: damage/launch land when the weapon arrives
              m.contactDone = true;
              var applied = false;
              if (m.atkKind === 'skull') { if (alive) { launchSkull(m, P, m.pendingDmg); m.skullCd = tp.skull.cd * (m.cdK || 1) * (0.9 + Math.random() * 0.2); applied = true; } m.atkKind = null; }   // real throw cooldown, varied per skeleton + per throw — never perfectly timed (owner 2026-12-03)
              else if (tp.ranged) { if (alive) { launchProjectile(m, P, m.pendingDmg); applied = true; } }
              else if (alive && dist2d(P.x - m.x, P.z - m.z) / U < TUNE.reachM + 1.4 && o.onHitPlayer) { o.onHitPlayer(m.pendingDmg, 'mob', { mob: m.kind, weapon: WEAPONS[m.kind], knockback: { x: dx / (d * U + 1e-6) * (tp.kb || 3), z: dz / (d * U + 1e-6) * (tp.kb || 3) } }); applied = true; }
              if (!applied && tp.skull) m.skullCd = Math.max(m.skullCd || 0, 1.5);   // skull-throw: a dodged melee whiff opens a real dodge window before the first skull (PROPOSAL delay, new attack only)
              if (applied && !tp.ranged) m.contactHold = 0.025 + Math.min(0.035, (tp.scale || 1) * 0.015);   // heavier bodies dwell longer on contact (derived from existing scale)
              emit('hitframe', { kind: m.kind, weapon: WEAPONS[m.kind], contactAt: m.contactAt, applied: applied, ranged: !!tp.ranged });
            }
          } else { pr.inner.position.z = 0; if (m.recover > 0) m.recover -= dt; }   // then recovery
          m.phase = m.state === 'windup' ? 'windup' : m.lunge > 0 ? 'strike' : m.recover > 0 ? 'recover' : m.state;   // measurable attack phase (windup -> strike -> recover)
          if (m.mixer) {
            var strikeMode = (m.lunge > 0 || m.recover > 0) && m.strikeFrac && m.actRun && m.actIdle && m.actRun !== m.actIdle;
            if (strikeMode) {   // lane01R6: strike rides the run-clip lunge stride, scrubbed so its head-extension peak lands ON the lane02 contact frame (was: idle clip through the whole attack cycle, articulation only from the inner lunge translation)
              if (!m.strikeClip) { m.strikeClip = true; m.actRun.reset(); m.actRun.enabled = true; m.actRun.paused = true; m.actRun.play(); m.actIdle.enabled = true; m.actIdle.play(); if (m.actWalk && m.actWalk !== m.actIdle && m.actWalk !== m.actRun && m.actWalk.setEffectiveWeight) m.actWalk.setEffectiveWeight(0); }   // reset+enabled: the chase->windup fadeOut leaves actRun disabled (effective weight 0) until re-enabled
              var sf = m.strikeFrac, sca = m.contactAt != null ? m.contactAt : 0.6;
              var ssp = m.lunge > 0 ? 1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18) : 1, srp = (m.lunge <= 0 && m.recover > 0) ? 1 - Math.max(0, m.recover) / (m.recoverMax || 0.25) : 0;
              var su = ssp <= 0 ? 0 : Math.min(1, ssp / sca);
              var sfrac = m.lunge > 0 ? (ssp < sca ? sf.f0 + (sf.fp - sf.f0) * su * su * su : sf.fp + (sf.f1 - sf.fp) * Math.min(1, (ssp - sca) / (1 - sca))) : sf.f1 + (sf.f2 - sf.f1) * srp;
              m.actRun.time = ((sfrac % 1) + 1) % 1 * sf.dur;   // contact hold freezes lunge -> ssp frozen -> stride dwells on the extension peak with the pose
              var swgt = m.lunge > 0 ? Math.min(1, su / 0.3) : Math.max(0, 1 - srp);
              if (m.actRun.setEffectiveWeight) m.actRun.setEffectiveWeight(swgt);
              if (m.actIdle.setEffectiveWeight) m.actIdle.setEffectiveWeight(1 - swgt);
              m.actCur = m.actRun;
            } else {
              if (m.strikeClip) { m.strikeClip = false; m.actRun.paused = false; if (m.actRun.setEffectiveWeight) m.actRun.setEffectiveWeight(0); if (m.actIdle.setEffectiveWeight) m.actIdle.setEffectiveWeight(1); m.actCur = m.actIdle; }
              var act = (m.lunge > 0 || m.recover > 0 || m.state === 'windup') ? m.actIdle : m.state === 'chase' ? m.actRun : m.state === 'return' ? m.actWalk : m.actIdle;
              if (m.actFight) {   // rigged character enemies: Fight clip owns the attack cycle, OverhandThrow owns the skull windup, Hit_Knockback owns the flash
                if (m.flash > 0.02 && m.actHit) act = m.actHit;
                else if (m.state === 'windup' && m.atkKind === 'skull' && m.actThrow) act = m.actThrow;
                else if (m.state === 'windup' || m.lunge > 0 || m.recover > 0) act = m.actFight;
              }
              if (act && (act === m.actRun || act === m.actWalk)) act.timeScale = (m.speedK || 1) * (m.state === 'return' ? 1.4 : 1);   // stride rate follows ground speed (fixed-rate clips slid the feet)
              if (act && m.actCur !== act) { if (m.actCur) m.actCur.fadeOut(0.15); act.reset().fadeIn(0.15).play(); if (act === m.actFight && act.getClip) { act.timeScale = 0.9 + ((m.speedK || 1) - 0.9) * 0.5; } m.actCur = act; }   // skeleton variation: Fight tempo follows the speed roll (feel only; the mid-clip time jump read as a pose pop — removed, owner 2026-12-03)
            }
            if (m.actJaw) {   // lane02r3: jaw clip scrubbed per phase — gape builds in windup, jaw shuts ON the contact frame, face settles through recovery (weight fades back to idle)
              var jwp = m.state === 'windup' ? 1 - Math.max(0, m.windup) / (m.windupMax || 0.6) : 0, jsp = m.lunge > 0 ? 1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18) : 0, jrp = (m.lunge <= 0 && m.recover > 0) ? 1 - Math.max(0, m.recover) / (m.recoverMax || 0.25) : 0;
              var jca = m.contactAt != null ? m.contactAt : 0.6, ju = jsp <= 0 ? 0 : Math.min(1, jsp / jca), jsettle = Math.min(m.jawDur, m.jawShutT + 0.15), jt3 = 0, jw = 0;
              if (m.phase === 'windup') { jt3 = m.jawOpenT * (1 - Math.pow(1 - jwp, 3)); jw = Math.min(1, jwp * 2.5); }
              else if (m.phase === 'strike') { jt3 = m.jawOpenT + ju * ju * ju * (m.jawShutT - m.jawOpenT) + (jsp > jca ? (jsp - jca) / (1 - jca) * (jsettle - m.jawShutT) : 0); jw = 1; }   // ease-in like eS: jaw stays open, snaps shut on the contact frame
              else if (m.phase === 'recover') { jt3 = jsettle + jrp * (m.jawDur - jsettle); jw = 1 - jrp; }
              m.actJaw.time = Math.max(0, Math.min(m.jawDur, jt3)); if (m.actJaw.setEffectiveWeight) m.actJaw.setEffectiveWeight(jw);
            }
            m.mixer.update(dt); }   // lane01R6: windup plants on idle; strike+recover scrub the run-clip lunge stride (extension peak on the contact frame), jaw layer + additive bite bones compose on top
          pr.inner.scale.setScalar(1 + 0.1 * rke - (react ? 0.05 * react.dipK : 0));   // attacks/reactions 2026-12-05: reaction dip settles the body under the flash pop
          updatePlateVisual(m, d, plateClock);
          // weapon/telegraph animation (pass11): every type runs a readable windup -> strike -> recover cycle,
          // synced to the contact frame inside the strike. Anticipation eases out into the held pose, the strike
          // accelerates (ease-in), recovery settles back (ease-out). Ring: red grow (windup) -> gold flash
          // (strike) -> amber fade (recover, the vulnerable window).
          var wp = m.state === 'windup' ? 1 - Math.max(0, m.windup) / (m.windupMax || 0.6) : 0;
          var sp = m.lunge > 0 ? 1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18) : 0;
          var rp = (m.lunge <= 0 && m.recover > 0) ? 1 - Math.max(0, m.recover) / (m.recoverMax || 0.25) : 0;
          var caS = m.contactAt != null ? m.contactAt : 0.6, uS = sp <= 0 ? 0 : Math.min(1, sp / caS);
          var eW = 1 - Math.pow(1 - wp, 3), eS = uS * uS * uS + (sp > caS ? 0.06 * Math.sin((sp - caS) / (1 - caS) * Math.PI) : 0), eR = (rp < 0.5 ? 4 * rp * rp * rp : 1 - Math.pow(-2 * rp + 2, 3) / 2) + 0.08 * Math.sin(rp * Math.PI);   // lane02r: strike ease-in now reaches full extension (eS=1) ON the contact frame, then a small follow-through overshoot (was sp^3: weapon only ~25% travelled when damage landed)
          var cPulse = m.phase === 'strike' ? contactPulseFor(sp, m.contactAt != null ? m.contactAt : 0.6, m.contactHold) : 0;   // peaks on the contact frame and survives coarse strike steps (2026-12-03)
          if (m.phase === 'strike') pr.inner.position.y = -0.07 * (m.charRig ? 0.5 : 1) * (1 - uS * uS * uS);   // lane02r6: anticipation crouch releases through the strike, fully released on the contact frame (was reset to 0 at strike start: 0.07 pop; stalker/gull overwrite inner.y below)
          if (pr.tele) {
            var teleStyle = telegraphStyleFor(m);
            pr.tele.visible = teleStyle.visible;
            if (pr.teleHalo) pr.teleHalo.visible = teleStyle.visible;
            if (teleStyle.visible) {
              if (sacredTeleTexSet && pr.tele.material.map !== sacredTeleTexSet[teleStyle.shape]) { pr.tele.material.map = sacredTeleTexSet[teleStyle.shape]; pr.tele.material.needsUpdate = true; }
              pr.tele.material.color.setHex(teleStyle.color); pr.tele.scale.set(teleStyle.scaleX, teleStyle.scaleZ, 1); pr.tele.material.opacity = teleStyle.opacity; pr.tele.position.y = (pr.teleBaseY != null ? pr.teleBaseY : 0.06) + 0.012 * teleStyle.build;
              var teleSpin = (m.bob * (0.35 + 0.85 * (teleStyle.cue || 0))) % 6.2832;   // sacred ring turns faster as the contact cue builds (visual only)
              setTeleTilt(m, teleSpin, pr.tele);
              if (pr.teleHalo) { var haloK = 1.18 - 0.18 * (teleStyle.cue || 0); pr.teleHalo.scale.set(teleStyle.scaleX * haloK, teleStyle.scaleZ * haloK, 1); setTeleTilt(m, -teleSpin * 0.6, pr.teleHalo); }
            }
          }
          if (pr.orb && pr.orbBase) { var pulse = 1 + Math.sin(m.bob * 0.8) * 0.08, os = m.phase === 'windup' ? 1 + eW * 0.55 + (pulse - 1) * (1 - eW) : m.phase === 'strike' ? (sp < caS ? 1.55 + 0.35 * uS : 1.9 - 0.8 * ((sp - caS) / (1 - caS))) : m.phase === 'recover' ? 1.1 - 0.1 * eR + (pulse - 1) * eR : pulse; pr.orb.scale.set(pr.orbBase.x * os, pr.orbBase.y * os, pr.orbBase.z * os); }
          if (pr.orbRig) { var os2 = m.phase === 'windup' ? 1 + eW * 0.9 : m.phase === 'strike' ? 1.9 - 0.7 * (sp > caS ? (sp - caS) / (1 - caS) : 0) : 1 + Math.sin(m.bob * 0.8) * 0.1; pr.orbRig.scale.setScalar(Math.max(0.6, os2)); }   // art pass: rigged cultist orb charges on windup, flashes on the launch frame   // lane02r: orb flash peaks (1.9) ON the launch/contact frame (was peak at strike start, already faded at launch); lane02r5: windup/recover blend to/from the chase pulse (was a +-0.08 pop at both seams)
          if (pr.arm0 && (m.phase === 'windup' || m.phase === 'strike' || m.phase === 'recover')) {
            var golemFam = m.kind === 'golem' || m.kind === 'magmagolem' || m.kind === 'gate_guardian';
            var raise = golemFam ? 1.05 : 0.8;
            var swC = Math.sin(m.bob) * 0.7, armX = m.phase === 'windup' ? -1.2 - raise * eW + swC * (1 - eW) : m.phase === 'strike' ? (-1.2 - raise) + (raise + 0.85) * eS : -0.35 - 0.85 * eR + swC * eR, armX1 = m.phase === 'windup' ? -1.2 - raise * eW - swC * (1 - eW) : m.phase === 'strike' ? (-1.2 - raise) + (raise + 0.85) * eS : -0.35 - 0.85 * eR - swC * eR;   // raise -> swing/slam down to -0.35 -> return to guard (lane02r5: windup/recover blend to/from the chase gait swing, was a +-0.7 rad pop at chase->windup and recover->chase)
            pr.arm0.rotation.x = armX;
            pr.inner.rotation.x += m.phase === 'windup' ? -0.05 * eW : m.phase === 'strike' ? -0.05 + (0.05 + 0.08 * Math.sin(sp * Math.PI)) * uS * uS * uS : 0;   // kinetic chain: torso leads the arm into the strike instead of moving as one block (lane02r6: strike eases from the windup-end lean to the strike curve by contact, was a 0.05 pop at strike start)
            if (golemFam && pr.arm1) pr.arm1.rotation.x = armX1;   // two-fist slam
            else if (pr.arm1 && (m.kind === 'mummy' || m.kind === 'imp' || m.kind === 'spitter')) { var lead = (m.atkN || 1) % 2 ? pr.arm1 : pr.arm0, trail = lead === pr.arm1 ? pr.arm0 : pr.arm1, leadSw = lead === pr.arm0 ? swC : -swC; lead.rotation.x = m.phase === 'windup' ? -1.2 - 0.6 * eW + leadSw * (1 - eW) : m.phase === 'strike' ? -1.8 + 1.25 * eS : -0.55 - 0.65 * eR + leadSw * eR; trail.rotation.x = trail === pr.arm0 ? armX : armX1; }   // paired claw swipe, lead arm alternates per attack (r3)
            else if (pr.arm1 && m.kind === 'skeleton') pr.arm1.rotation.x = m.phase === 'windup' ? -1.2 - 0.35 * eW - swC * (1 - eW) : m.phase === 'strike' ? -1.55 + 0.55 * eS : -1.0 - 0.2 * eR - swC * eR;   // shield guard through the sword swing (lane02r5: eased between the same guard poses, was instant snaps at every phase seam)
            if (m.guardT > 0 && pr.arm1 && (m.kind === 'skeleton' || m.kind === 'gate_guardian')) { var gk = Math.min(1, m.guardT / 0.3); pr.arm1.rotation.x -= 0.35 * gk; pr.inner.rotation.z += 0.06 * gk; }
            if (pr.sword) pr.sword.rotation.x = m.phase === 'windup' ? -0.9 - 0.45 * eW : m.phase === 'strike' ? -1.35 + 1.15 * eS : -0.2 - 0.7 * eR;   // blade cocks back, cuts through, returns
          }
          if (pr.head && (m.kind === 'wolf' || m.kind === 'direwolf' || m.kind === 'lavahound' || m.kind === 'coyote' || m.kind === 'bonehound') && (m.phase === 'windup' || m.phase === 'strike' || m.phase === 'recover')) {
            pr.head.rotation.x = m.phase === 'windup' ? -0.35 * eW : m.phase === 'strike' ? -0.35 + 0.85 * eS : 0.5 * (1 - eR);   // head pulls back -> bite thrusts down -> settles
            pr.inner.rotation.x += m.phase === 'windup' ? -0.06 * eW : m.phase === 'strike' ? -0.06 + (0.06 + 0.1 * Math.sin(sp * Math.PI)) * uS * uS * uS : 0;   // lane02r6: eases from the windup-end lean by contact (was a 0.06 pop)
          }
          if (m.glbBody && (m.phase === 'windup' || m.phase === 'strike' || m.phase === 'recover')) {   // GLB wolf/direwolf bite read: body pitch + contact punch + neck/head bone thrust + jaw clip (lane02r3; bone-offset jaw only as clip fallback)
            var gProf = sp < caS ? Math.sin(uS * Math.PI / 2) : Math.cos(((sp - caS) / (1 - caS)) * Math.PI / 2);   // pitch peaks on the contact frame
            pr.inner.rotation.x += m.phase === 'windup' ? -0.07 * eW : m.phase === 'strike' ? -0.07 + (0.07 + 0.22 * gProf) * uS * uS * uS : 0;   // lane02r6: eases from the windup-end lean by contact (was a 0.07 pop; contact pitch 0.22 unchanged)
            if (m.phase === 'strike') pr.inner.scale.setScalar(1 + 0.1 * rke + 0.05 * cPulse);
            if (m.glbBones) {   // additive bone bite after mixer.update: neck/head pull back + jaw opens in windup, thrust down + jaw snaps shut on the contact frame (axes verified in lane02r bone probe: negative X pitches down/opens). Quaternion premultiply, not Euler += (mixer writes quaternion components; Euler += accumulates stale angles)
              var gb = m.glbBones, qx = function (bone, a) { if (bone && a) { tmpQ.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2)); bone.quaternion.premultiply(tmpQ); } };
              if (m.phase === 'windup') { qx(gb.neck, 0.18 * eW); qx(gb.head, 0.15 * eW); if (!m.actJaw) qx(gb.jaw, -0.4 * eW); }   // lane02r3: jaw clip owns the jaw when wired; bone offset is the fallback
              else if (m.phase === 'strike') { qx(gb.neck, 0.18 - 0.5 * eS); qx(gb.head, 0.15 - 0.45 * eS); if (!m.actJaw) qx(gb.jaw, -0.4 + 0.4 * eS); }
              else { qx(gb.neck, -0.32 * (1 - eR)); qx(gb.head, -0.3 * (1 - eR)); }
            }
          }
          if (m.kind === 'boar' && pr.head && (m.phase === 'windup' || m.phase === 'strike' || m.phase === 'recover')) {
            pr.head.rotation.x = m.phase === 'windup' ? 0.3 * eW : m.phase === 'strike' ? 0.3 - 0.55 * eS : -0.25 + 0.25 * eR;   // head drops -> tusks thrust up -> settles
            pr.head.rotation.z = m.phase === 'recover' ? Math.sin(rp * 20) * 0.08 * (1 - rp) : 0;
          }
          if (m.kind === 'stalker' && (m.phase === 'windup' || m.phase === 'strike' || m.phase === 'recover')) {
            pr.inner.position.y = m.phase === 'windup' ? -0.22 * eW : m.phase === 'strike' ? -0.22 + Math.sin(sp * Math.PI) * 0.35 : -0.22 * (1 - eR);   // crouch -> pounce arc -> landing settle
            pr.inner.rotation.x += m.phase === 'strike' ? 0.2 * Math.sin(sp * Math.PI) : 0;
          }
          if (pr.tailSeg) pr.tailSeg.rotation.x = m.phase === 'windup' ? Math.sin(m.bob * 0.7) * 0.12 * (1 - eW) - 0.55 * eW : m.phase === 'strike' ? -0.55 + 1.05 * eS : m.phase === 'recover' ? 0.5 * (1 - eR) + Math.sin(m.bob * 0.7) * 0.12 * eR : Math.sin(m.bob * 0.7) * 0.12;   // stinger curls back -> thrusts over -> recurls (lane02r5: windup blends from the chase sway, was a 0.12 rad pop at chase->windup)
          // Tier B attack cycle (windup -> strike -> recover, synced to the contact frame):
          // crab claws raise+open, snap shut on strike, reopen in recovery; gull dips+pulls beak back, thrusts on strike, rises in recovery; drone eye charges, flashes+recoils on strike, dims in recovery
          var wpB = m.state === 'windup' ? (1 - Math.max(0, m.windup) / (m.windupMax || 0.6)) : 0;
          var spB = m.lunge > 0 ? (1 - Math.max(0, m.lunge) / (m.lungeMax || 0.18)) : 0;
          var rpB = (m.lunge <= 0 && m.recover > 0) ? (1 - Math.max(0, m.recover) / (m.recoverMax || 0.25)) : 0;
          if (pr.clegs) { var ca = m.phase === 'windup' ? 0.3 - 0.2 * eW : m.phase === 'strike' ? 0.1 + 0.2 * uS * uS * uS : (m.phase === 'recover' || m.state === 'chase' || m.state === 'return') ? 0.3 : 0.1; for (var ci3 = 0; ci3 < pr.clegs.length; ci3++) pr.clegs[ci3].rotation.z = Math.sin(m.bob * 1.7 + ci3 * 1.1) * ca; }   // lane02r5: scuttle amplitude eases 0.3->0.1 over windup and back by contact (was instant switches popping legs at chase->windup and windup->strike)
          if (pr.claw0) {
            var snap = m.phase === 'strike' ? Math.min(1, spB / caS) : m.phase === 'recover' ? 1 - rpB : 0;   // lane02r4: fingers reach full shut ON the contact frame (was spB*3: saturated at sp 1/3, one 240 Hz step before contactAt 0.35), reopen through recovery
            pr.claw0.rotation.x = pr.claw1.rotation.x = m.phase === 'windup' ? Math.sin(m.bob * 0.7) * 0.08 * (1 - eW) - 0.55 * eW : m.phase === 'strike' ? -0.55 + eS * 0.85 : m.phase === 'recover' ? 0.3 * (1 - eR) + Math.sin(m.bob * 0.7) * 0.08 * eR : Math.sin(m.bob * 0.7) * 0.08;   // same eased cycle as the arm kinds (lane02r5: windup/recover blend to/from the chase sway, was a +-0.08 rad pop at both seams)
            if (pr.clawFinger0) { var fz = m.phase === 'strike' ? -0.65 + snap * 0.9 : -0.35 - (m.phase === 'windup' ? wpB * 0.3 : 0) + snap * 0.6; pr.clawFinger0.rotation.z = fz; pr.clawFinger1.rotation.z = -fz; }   // lane02r4: strike closes from the windup-open pose (-0.65) to shut (+0.25) ON the contact frame (was -0.35+snap*0.6: 0.34 rad pop at strike start, ~38% of the snap instantaneous)
          }
          if (pr.wing0) {
            var flap = Math.sin(m.bob * 2.0) * (m.phase === 'windup' ? 0.5 + 0.35 * eW : m.phase === 'strike' ? 0.85 - 0.6 * uS * uS * uS : m.phase === 'recover' ? 0.25 + 0.25 * eR : 0.5);   // lane02r5: flap amplitude eases between phase values (was instant 0.5<->0.85<->0.25 switches popping wings at chase->windup, windup->strike, strike->recover)
            pr.wing0.rotation.z = flap; pr.wing1.rotation.z = -flap;
            var sweep = m.phase === 'strike' ? Math.sin(spB * Math.PI) * 0.45 : 0; pr.wing0.rotation.y = sweep; pr.wing1.rotation.y = -sweep;   // wings sweep back through the swoop
            if (m.phase === 'windup') pr.inner.position.y = -wpB * 0.4;
            else if (m.phase === 'strike') pr.inner.position.y = -0.4 - Math.sin(spB * Math.PI) * 0.3;
            else if (m.phase === 'recover') pr.inner.position.y = -0.4 * (1 - rpB);
            if (pr.beak) { pr.beak.position.z = pr.beakBaseZ + (m.phase === 'windup' ? -wpB * 0.08 : m.phase === 'strike' ? -0.08 + (Math.sin(spB * Math.PI) * 0.2 + 0.08) * uS * uS * uS : 0); pr.beak.rotation.x = m.phase === 'strike' ? Math.sin(spB * Math.PI) * 0.35 : 0; }   // lane02r6: beak thrust eases from the pulled-back windup pose by contact (was a 0.08 pop at strike start)
            if (pr.head) pr.head.rotation.x = m.phase === 'windup' ? -wpB * 0.2 : m.phase === 'strike' ? -0.2 + (Math.sin(spB * Math.PI) * 0.3 + 0.2) * uS * uS * uS + (spB > caS ? 0.1 * Math.pow((spB - caS) / (1 - caS), 3) : 0) : m.phase === 'recover' ? 0.1 * (1 - rpB) : 0;   // lane02r6: head eases from the dipped windup pose by contact (was a 0.2 pop); post-contact ramp lands on the recover pose (was a 0.1 strike->recover pop)
          }
          if (pr.rotors) {
            var rspd = m.phase === 'windup' ? 45 : m.phase === 'strike' ? 60 : m.phase === 'recover' ? 20 : 30;
            for (var ri = 0; ri < pr.rotors.length; ri++) pr.rotors[ri].rotation.y += dt * rspd;
            if (m.phase === 'strike') pr.inner.position.z = spB <= caS ? 0 : -Math.sin(((spB - caS) / (1 - caS)) * Math.PI) * 0.18;   // lane02r4: zap recoil kicks AFTER the launch frame (was sin(spB*pi): 98.6% recoiled before the bolt spawned; overrides the forward lunge)
            if (pr.orb && pr.orbBase && m.phase === 'strike') { var fs = spB < caS ? 1.55 + 0.25 * Math.min(1, spB / caS) : 1.8 - 0.7 * ((spB - caS) / (1 - caS)); pr.orb.scale.set(pr.orbBase.x * fs, pr.orbBase.y * fs, pr.orbBase.z * fs); }   // lane02r: eye flash peaks on the launch frame; lane02r4: charge branch starts at the windup-end 1.55 (was 1.3: eye popped down 0.25 at strike start)
            else if (pr.orb && pr.orbBase && m.phase === 'recover') { var ds = 1.1 - rpB * 0.25 + ((1 + Math.sin(m.bob * 0.8) * 0.08) - 0.85) * Math.pow(rpB, 4); pr.orb.scale.set(pr.orbBase.x * ds, pr.orbBase.y * ds, pr.orbBase.z * ds); }   // lane02r4: dims from the strike-end 1.1 (was 1-rpB*0.15: 0.1 pop at the strike/recover seam); lane02r5: settles to the chase pulse instead of ending at 0.85 (was a +0.07..+0.23 pop at recover->chase)
          }
          var profP = combatProfileFor(m.kind), poseK = m.phase === 'windup' ? eW : m.phase === 'strike' ? (sp > caS ? 1 - 0.25 * ((sp - caS) / (1 - caS)) : 1) : m.phase === 'recover' ? 1 - eR : 0;
          pr.inner.rotation.z = (tp.hover ? Math.sin(m.bob * 0.5) * 0.06 : 0) + profP.roll * poseK;
          pr.inner.rotation.y = profP.twist * poseK;
          pr.inner.position.x = profP.lean * poseK * ((m.atkN || 0) % 2 ? -1 : 1);
          if (react) { pr.inner.rotation.y += 0.5 * react.twistK; pr.inner.rotation.z += 0.08 * react.sideK; pr.inner.position.x += 0.10 * react.sideK; }   // attacks/reactions 2026-12-05: twist/slip compose after the attack profile so neither overwrites the other
        }
      }
      updatePickups(P, alive, dt, now); updateFloaters(dt);
      updateProjectiles(P, alive, dt);
      deoverlapPlates();   // lane8-refill3: screen-space plate de-overlap (presentation only)
    }
    var tmpQ = new THREE.Quaternion(), scentUntil = 0, safeFn = null;
    function nowS() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; }

    function hit(mob, dmg) {
      dmg = +dmg; if (!isFinite(dmg) || !(dmg > 0)) return false;   // attacks/movesets 2026-12-03: non-finite/non-positive damage fails closed (NaN poisoned hp forever, Infinity reported -Infinity hp)
      if (mob.dead) return false; mob.hp -= dmg; mob.flash = 0.1; mob.reactT = 0; mob.reactDur = 0.1; mob.reactKilled = mob.hp <= 0; if (mob.kind === 'skeleton' || mob.kind === 'gate_guardian') mob.guardT = 0.3; st.hits++; setBar(mob); emit('hit', { type: mob.kind, name: TYPES[mob.kind].name, dmg: dmg, x: mob.x, y: groundYFor(mob, mob.x, mob.z) + 2.4 * TYPES[mob.kind].scale * U, z: mob.z, killed: mob.hp <= 0, hp: Math.max(0, mob.hp), max: mob.max }); if (mob.state === 'idle' || mob.state === 'return') mob.state = 'chase';   // attacks/reactions 2026-12-05: reaction window shares the existing 0.1 s flash window; damage/state decisions unchanged
      if (mob.hp <= 0) { var tp = TYPES[mob.kind], nt = night(), loot = Math.round((tp.loot[0] + Math.random() * (tp.loot[1] - tp.loot[0])) * (1 + 0.5 * nt));
        /* purple-encounters 2026-12-06: noSparks camps (Deep Void dungeon)
         * reward items/XP only — the kill roll mints no Sparks, so the host
         * credit and the floater both read zero; the item drop below stands. */
        if (mob.camp && mob.camp.noSparks) loot = 0;
        mob.dead = true; mob.deadT = 0; mob.state = 'idle'; mob.phase = 'idle'; mob.atkKind = null; mob.windup = 0; mob.lunge = 0; mob.recover = 0; mob.contactHold = 0; var kp = mob.g && mob.g.userData.parts; if (kp) { if (kp.tele) kp.tele.visible = false; if (kp.teleHalo) kp.teleHalo.visible = false; if (kp.skullHand) kp.skullHand.visible = false; if (kp.boneHand) kp.boneHand.visible = false; } if (mob.skullMark) mob.skullMark.visible = false;   // attacks/telegraphs 2026-12-05: the kill frame ends the attack — timers/phase clear and telegraph/marker/props hide now, not whenever the dead branch next runs
        mob.respawnAt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000 + TUNE.respawnS * (1 - 0.25 * nt); st.kills++;
        /* hx/hz = stable home id, matches the WorldLockOn target id */
        var drop = DROPS[mob.kind] || null; if (drop) spawnPickup(drop, mob.x, mob.z, { source: 'mob', kind: mob.kind, y: mob.groundY });
        spawnSparksFloater(loot, mob.x, mob.z);   // lane03: show the Sparks outcome at the defeat site (display only)
        /* REALM KEY (owner 2026-11-28): a kill in a realm-key camp drops that realm's key through the
           same pickup/grant path as all loot — once, and only while the key is not already owned. */
        var keyDrop = null, kc = mob.camp;
        if (kc && kc.keyId && !kc.keyOut && !(root.WorldGadgets && root.WorldGadgets.has && root.WorldGadgets.has(kc.keyId))) {
          if (spawnPickup(kc.keyId, mob.x, mob.z, { source: 'realm-key', kind: mob.kind })) { keyDrop = kc.keyId; kc.keyOut = true; }
        }
        var info = { type: mob.kind, name: tp.name, sparks: loot, x: mob.x, z: mob.z, hx: mob.hx, hz: mob.hz, night: nt > 0.5, camp: mob.camp.id, drop: drop, keyDrop: keyDrop }; emit('kill', info); if (o.onKill) o.onKill(info); }
      return true;
    }
    function cone(pos, fwd, reach, dmg, cosMin) { if (!pos || !fwd || !isFinite(pos.x) || !isFinite(pos.z) || !isFinite(fwd.x) || !isFinite(fwd.z)) return 0; reach = isFinite(reach) && reach > 0 ? reach : 5 * U; var n = 0, fl = dist2d(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl;   // attacks/movesets 2026-12-03: NaN pos/fwd hit the whole camp (NaN comparisons fail open); non-finite reach keeps the default like freezeNearest
      camps.forEach(function (c) { if (!c.near) return; c.mobs.forEach(function (m) { if (m.dead) return; var dx = m.x - pos.x, dz = m.z - pos.z, d = dist2d(dx, dz); if (!(d <= reach + 1.2 * U)) return; var dot = (dx * fx + dz * fz) / (d || 1); if (!(dot >= cosMin) && d > 1.4 * U) return; if (hit(m, dmg)) n++; }); }); return n; }
    function meleeHit(pos, fwd, reach, dmg) { return cone(pos, fwd, reach || 5 * U, dmg || 12, 0.25); }
    function boltHit(pos, fwd, range, dmg) { if (!pos || !fwd || !isFinite(pos.x) || !isFinite(pos.z) || !isFinite(fwd.x) || !isFinite(fwd.z)) return 0; var best = null, bd = 1e9, fl = dist2d(fwd.x, fwd.z) || 1, fx = fwd.x / fl, fz = fwd.z / fl; range = isFinite(range) && range > 0 ? range : 32 * U;
      camps.forEach(function (c) { if (!c.near) return; c.mobs.forEach(function (m) { if (m.dead) return; var dx = m.x - pos.x, dz = m.z - pos.z, d = dist2d(dx, dz), along = dx * fx + dz * fz; if (along < 0 || d > range) return; var perp = Math.abs(dx * fz - dz * fx); if (perp < 2.2 * U && along < bd) { bd = along; best = m; } }); }); if (best && hit(best, dmg || 14)) return 1; return 0; }
    /* lane05r: NEXUS laser beam — its own hitscan test (was resolving through the melee cone). 3D segment-vs-body-sphere:
       centre = mob body centre (1.1*scale m up), radius 1.6*scale m, nearest along the ray wins, single target.
       fwd may carry y (camera direction); a flat 2D fwd still works (vertical offset stays inside the sphere). */
    function beamHit(pos, fwd, range, dmg, out) { if (!pos || !fwd || !isFinite(pos.x) || !isFinite(pos.z) || !isFinite(fwd.x) || !isFinite(fwd.z) || (pos.y != null && !isFinite(pos.y)) || (fwd.y != null && !isFinite(fwd.y))) return 0; var best = null, bd = 1e9, be = 0, fy0 = fwd.y || 0, fl = Math.sqrt(fwd.x * fwd.x + fy0 * fy0 + fwd.z * fwd.z) || 1, fx = fwd.x / fl, fy = fy0 / fl, fz = fwd.z / fl; range = isFinite(range) && range > 0 ? range : 32 * U;   // attacks/movesets 2026-12-03: non-finite ray/range fails closed (Infinity range hit at 500 m)
      camps.forEach(function (c) { if (!c.near) return; c.mobs.forEach(function (m) { if (m.dead) return; var sc = TYPES[m.kind].scale, dx = m.x - pos.x, dy = (m.g.position.y + 1.1 * sc * U) - (pos.y || 0), dz = m.z - pos.z, along = dx * fx + dy * fy + dz * fz; if (along < 0 || along > range) return; var px = dx - fx * along, py = dy - fy * along, pz = dz - fz * along, rr = 1.6 * U * sc, p2 = px * px + py * py + pz * pz; if (p2 < rr * rr && along < bd) { bd = along; best = m; be = along - Math.sqrt(rr * rr - p2); } }); }); if (best && out) out.entry = Math.max(0, be); if (best && hit(best, dmg || 14)) return 1; return 0; }
    function nearestCamp(pos) { var b = null, bd = 1e12; camps.forEach(function (c) { var d = dist2d(pos.x - c.x, pos.z - c.z); if (d < bd) { bd = d; b = c; } }); if (!b) return null; var nowS = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000, alive = 0, next = 1e9;
      b.mobs.forEach(function (m) { if (!m.dead) alive++; else next = Math.min(next, m.respawnAt - nowS); }); return { id: b.id, kind: b.kind, name: TYPES[b.kind].name, distM: Math.round(bd / U), alive: alive, total: b.mobs.length, respawnIn: alive < b.mobs.length ? Math.max(0, Math.round(next)) : null, x: b.x, z: b.z }; }
    function blips(P, rU) { var out = []; camps.forEach(function (c) { if (!c.near) return; c.mobs.forEach(function (m) { if (m.dead) return; if (dist2d(m.x - P.x, m.z - P.z) <= rU * 1.6) out.push({ x: m.x, z: m.z, kind: 'enemy', type: m.kind, hp: m.hp, max: m.max, state: m.state }); }); }); return out; }
    /* WOLF GLB (owner asset, 59 joints, idle/walk/run clips + jaw clip wired lane02r3): wired only when the host passes a loader +
       skinned-clone helper; the improved procedural wolf stays as the fallback until the model lands. */
    if (o.wolfModel && o.wolfModel.loader && o.wolfModel.cloneSkinned) {
      try {
        o.wolfModel.loader.load(o.wolfModel.url || '/assets/creatures/wolf.glb', function (gltf) {
          var clips = {}; (gltf.animations || []).forEach(function (a) { clips[a.name] = a; });
          /* lane02r3: wire the GLB 'jaw' clip (0.875 s face/bite performance: jaw gapes ~36 deg
             then closes, ears/mouth/brows move; head/neck/body tracks are static and its pose
             matches idle except the tail — audit in lane-02r3 jaw-audit.json). Masked to the
             moving face bones only so idle keeps the body; scrubbed per attack phase in
             update() so the jaw is fully shut ON the contact frame. The bone-offset jaw below
             stays as the fallback when the clip is unavailable. */
          var jawClip = null, jawOpenT = 0, jawShutT = 0;
          try {
            if (clips.jaw && typeof THREE.AnimationClip === 'function') {
              var JAWB = { Unterkiefer: 1, Mauloben: 1, Maulunten: 1, MundW_L: 1, MundW_R: 1, Ohr_L: 1, Ohr_R: 1, Hals_fett: 1, Braun_O_L: 1, Braun_O_R: 1, aug_lied_O_L: 1, aug_lied_O_R: 1, aug_lied_U_L: 1, aug_lied_U_R: 1 };
              var jtracks = (clips.jaw.tracks || []).filter(function (tr) { return !!JAWB[String(tr.name || '').split('.')[0]]; });
              if (jtracks.length) {
                var jtq = jtracks.filter(function (tr) { return tr.name === 'Unterkiefer.quaternion'; })[0];
                jawShutT = clips.jaw.duration;
                if (jtq && jtq.values && jtq.values.length >= 8) {   // gape peak + shut time read from the jaw track itself
                  var q0 = new THREE.Quaternion(jtq.values[0], jtq.values[1], jtq.values[2], jtq.values[3]), qq = new THREE.Quaternion(), best = -1, bi = 0;
                  for (var ji = 0; ji < jtq.times.length; ji++) { qq.set(jtq.values[ji * 4], jtq.values[ji * 4 + 1], jtq.values[ji * 4 + 2], jtq.values[ji * 4 + 3]); var ja = q0.angleTo(qq); if (ja > best) { best = ja; bi = ji; } }
                  jawOpenT = jtq.times[bi];
                  for (var jk = bi + 1; jk < jtq.times.length; jk++) { qq.set(jtq.values[jk * 4], jtq.values[jk * 4 + 1], jtq.values[jk * 4 + 2], jtq.values[jk * 4 + 3]); if (q0.angleTo(qq) < 0.02) { jawShutT = jtq.times[jk]; break; } }
                }
                // additive layer over idle (normal blending would average the jaw pose with idle
                // and halve the gape); tracks cloned first so the source clip stays untouched
                jawClip = new THREE.AnimationClip('jaw-bite', clips.jaw.duration, jtracks.map(function (tr) { return tr.clone ? tr.clone() : tr; }));
                if (THREE.AnimationUtils && THREE.AnimationUtils.makeClipAdditive) THREE.AnimationUtils.makeClipAdditive(jawClip, 0);
              }
            }
          } catch (e) { jawClip = null; }
          var strikeFrac = null;   // lane01R6: run-clip lunge stride landmarks read from the clip itself (FK sample: head-forward extension peak + gathered pose before it), so the strike scrub can put the peak on the contact frame for any GLB revision
          try {
            if (clips.run && clips.idle && typeof THREE.AnimationMixer === 'function') {
              var sRoot = o.wolfModel.cloneSkinned(gltf.scene), sBones = {};
              sRoot.traverse(function (nd) { if (nd.isBone && nd.name) { if (!sBones[nd.name]) sBones[nd.name] = nd; var sfl = nd.name.replace(/\./g, ''); if (!sBones[sfl]) sBones[sfl] = nd; } });
              var sHead = sBones.Kopf002 || sBones.Kopf, sPel = sBones.Becken;
              if (sHead && sPel) {
                var sMix = new THREE.AnimationMixer(sRoot), sAct = sMix.clipAction(clips.run); sAct.play();
                var sv = new THREE.Vector3(), sw = new THREE.Vector3();
                sRoot.updateWorldMatrix(true, true); sHead.getWorldPosition(sv); sPel.getWorldPosition(sw);
                var sFwd = Math.sign(sv.z - sw.z) || 1, sN = 48, sVals = [];
                for (var si = 0; si <= sN; si++) { sMix.setTime(clips.run.duration * si / sN); sRoot.updateWorldMatrix(true, true); sHead.getWorldPosition(sv); sPel.getWorldPosition(sw); sVals.push(sFwd * (sv.z - sw.z)); }
                var sPk = 0; for (var sj = 1; sj <= sN; sj++) if (sVals[sj] > sVals[sPk]) sPk = sj;
                var sExt = sVals.concat(sVals.slice(1)), sP2 = sPk + sN, sMn = sP2, sWin = Math.round(0.65 * sN);
                for (var sk = sP2 - sWin; sk <= sP2; sk++) if (sExt[sk] < sExt[sMn]) sMn = sk;
                if (sExt[sP2] - sExt[sMn] > 0.02) { var sFp = sPk / sN, sF0 = (sMn - sN) / sN; strikeFrac = { f0: sF0, fp: sFp, f1: sFp + 0.29, f2: sF0 + 1, dur: clips.run.duration, span: sExt[sP2] - sExt[sMn] }; }
              }
            }
          } catch (e) { strikeFrac = null; }
          camps.forEach(function (c) { c.mobs.forEach(function (m) {
            if (m.kind !== 'wolf' && m.kind !== 'direwolf') return;   // GLB body: wolf + boss-scale direwolf (other wolf-family kinds keep their procedural identity details)
            try {
              var clone = o.wolfModel.cloneSkinned(gltf.scene);
              if (m.kind === 'direwolf') clone.traverse(function (nd) { if (nd.material && nd.material.color) { nd.material = nd.material.clone(); nd.material.color.multiplyScalar(0.5); } });   // darkened boss coat, per-mob material clone
              var holder = new THREE.Group(); holder.add(clone); m.g.userData.parts.inner.add(holder);
              // measure the RENDERED height from bone world positions (skinned geometry bounds lie for this GLB)
              holder.updateWorldMatrix(true, true);
              var bv = new THREE.Vector3(), minY = Infinity, maxY = -Infinity;
              clone.traverse(function (nd) { if (nd.isBone) { nd.getWorldPosition(bv); holder.worldToLocal(bv); if (bv.y < minY) minY = bv.y; if (bv.y > maxY) maxY = bv.y; } });
              var bh = (maxY - minY) || 1, sc = 1.05 / bh;   // ~1.05 m at the shoulder line (bones span feet-to-back, head adds a little)
              clone.scale.setScalar(sc); clone.position.y = -minY * sc;
              clone.rotation.y = o.wolfModel.rotY || 0;
              var glbDet = new THREE.Group(); glbDet.name = 'glb-detail-r4'; glbDet.rotation.y = o.wolfModel.rotY || 0; holder.add(glbDet);   // R4 adornment rides the holder so the swap cannot hide it; bone-tracked parts attach out of it (01R3)
              buildGlbDetailR4(m.kind, glbDet, m.g.userData.parts, clone);
              m.g.userData.parts.inner.children.forEach(function (ch) { if (ch !== holder && ch !== m.g.userData.parts.tele) ch.visible = false; });
              m.glbBones = {}; clone.traverse(function (nd) { if (nd.isBone) { if (nd.name === 'Hals') m.glbBones.neck = nd; else if (nd.name === 'Kopf') m.glbBones.head = nd; else if (nd.name === 'Unterkiefer') m.glbBones.jaw = nd; } });   // lane02r: bite bones (neck/head/jaw) for the additive attack read
              m.mixer = new THREE.AnimationMixer(clone);
              m.actIdle = clips.idle ? m.mixer.clipAction(clips.idle) : null;
              m.actWalk = clips.walk ? m.mixer.clipAction(clips.walk) : m.actIdle;
              m.actRun = clips.run ? m.mixer.clipAction(clips.run) : m.actWalk;
              m.actJaw = jawClip ? m.mixer.clipAction(jawClip) : null;   // lane02r3: masked jaw clip layer, scrubbed in update()
              if (m.actJaw) { if (THREE.AdditiveAnimationBlendMode != null) m.actJaw.blendMode = THREE.AdditiveAnimationBlendMode; m.actJaw.play(); m.actJaw.paused = true; if (m.actJaw.setEffectiveWeight) m.actJaw.setEffectiveWeight(0); m.jawOpenT = jawOpenT; m.jawShutT = jawShutT; m.jawDur = jawClip.duration; }
              m.strikeFrac = strikeFrac; m.strikeClip = false;   // lane01R6: lunge-stride landmarks (null = no usable run clip, strike keeps the idle base)
              if (m.actIdle) { m.actIdle.play(); m.actCur = m.actIdle; }
              m.glbBody = true;
            } catch (e) { }
          }); });
        }, undefined, function () { });
      } catch (e) { }
    }
    /* RIGGED CHARACTER ENEMIES (owner 2026-12-02, commit 33eef87 character.glb): skeleton/cultist/mugger
       swap to the 24-joint rigged character when the host passes characterModel. Fight clip owns melee,
       OverhandThrow the skull windup; idle/walk/run/hit/death come from the shared agent-clips library
       (same joint names). Procedural body stays as the fallback until the model lands. */
    if (o.characterModel && o.characterModel.loader && o.characterModel.cloneSkinned) {
      try {
        o.characterModel.loader.load(o.characterModel.url || '/assets/enemies/character.glb', function (gltf) {
          var fightClip = null; (gltf.animations || []).forEach(function (a) { if (a.name === 'Fight') fightClip = a; });
          /* VARIANT SLOT (owner 2026-12-03): additional GLB skeletons drop in via
             characterModel.variants = [url, ...] — same rig/clips contract, assigned round-robin
             per camp slot. One shared GLB + shared source materials keep the weight light. */
          var charGltfs = [gltf];
          (o.characterModel.variants || []).forEach(function (vu) { try { o.characterModel.loader.load(vu, function (g2) { charGltfs.push(g2); }, undefined, function () { }); } catch (e) { } });
          function wireChar(libClips, srcBind) {
            /* CLIP RETARGET (2026-12-02 visibility fix): the shared agent-clips library is authored on
               a centimetre rig whose bones carry rest rotations (leg bones point +Y through a ~180°
               bind rotation) while character.glb binds in metres with identity bone rotations (legs
               point -Y). Applying library clips raw (1) lifted every simmed body ~500 world units
               into the sky via the Hips translation (~105 cm vs ~1.0 m bind — HP bars + skulls
               rendered, bodies invisible; un-simmed bind poses stayed grounded), and (2) folded the
               legs upward. Retarget per clip: rescale the Hips translation track onto this rig's
               bind Hips height, and premultiply each bone's quaternion track by the rest-pose
               correction qTargetBind * qSourceBind^-1 so clip poses land on this skeleton. */
            var retargetCache = {};
            function retargetClip(clip, tgtBind, bindHipsY, nativeRig) {
              if (!clip) return clip;
              if (retargetCache[clip.name]) return retargetCache[clip.name];
              var out = clip;
              try {
                var hipsK = 1;
                (clip.tracks || []).forEach(function (t) { if (/Hips\.position$/.test(t.name) && t.values && t.values.length >= 3 && t.values[1] > 0 && bindHipsY > 0) hipsK = bindHipsY / t.values[1]; });
                var tracks = (clip.tracks || []).map(function (t) {
                  var boneName = String(t.name || '').split('.')[0];
                  if (/Hips\.position$/.test(t.name) && Math.abs(hipsK - 1) > 0.02) {
                    var vals = new Float32Array(t.values.length);
                    for (var vi = 0; vi < t.values.length; vi++) vals[vi] = t.values[vi] * hipsK;
                    return new THREE.VectorKeyframeTrack(t.name, t.times, vals);
                  }
                  if (!nativeRig && /\.quaternion$/.test(t.name) && srcBind && srcBind[boneName] && tgtBind && tgtBind[boneName]) {
                    var corr = tgtBind[boneName].clone().multiply(srcBind[boneName].clone().invert());
                    if (Math.abs(corr.w) < 0.9999) {
                      var qv = new Float32Array(t.values.length), q = new THREE.Quaternion();
                      for (var qi = 0; qi + 3 < t.values.length; qi += 4) { q.set(t.values[qi], t.values[qi + 1], t.values[qi + 2], t.values[qi + 3]); var r = corr.clone().multiply(q); qv[qi] = r.x; qv[qi + 1] = r.y; qv[qi + 2] = r.z; qv[qi + 3] = r.w; }
                      return new THREE.QuaternionKeyframeTrack(t.name, t.times, qv);
                    }
                  }
                  return t;
                });
                out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
              } catch (e) { out = clip; }
              retargetCache[clip.name] = out; return out;
            }
            function wireOne(m) {
              if (m.kind !== 'skeleton' || m.charRig) return;   // owner 2026-12-03: castle/dungeon rigged enemies are skeletons only — cultist/mugger keep procedural bodies, no orb/shiv rig dressing
              try {
                var vIdx = m.camp && m.camp.mobs ? m.camp.mobs.indexOf(m) : 0, srcGltf = charGltfs[vIdx % charGltfs.length];
                var vFight = fightClip; (srcGltf.animations || []).forEach(function (a) { if (a.name === 'Fight') vFight = a; });
                var clone = o.characterModel.cloneSkinned(srcGltf.scene);
                clone.traverse(function (nd) { if (nd.isSkinnedMesh) { nd.frustumCulled = false; nd.castShadow = true; } });   // skinned bounds go stale under animation — never cull the body (host precedent)
                var holder = new THREE.Group(); holder.add(clone); m.g.userData.parts.inner.add(holder);
                holder.updateWorldMatrix(true, true);
                var bv = new THREE.Vector3(), minY = Infinity, maxY = -Infinity;
                clone.traverse(function (nd) { if (nd.isBone) { nd.getWorldPosition(bv); holder.worldToLocal(bv); if (bv.y < minY) minY = bv.y; if (bv.y > maxY) maxY = bv.y; } });
                var bh = (maxY - minY) || 1, sc = 1.85 / bh;
                clone.scale.set(sc * (m.widthK || 1), sc * (m.heightK || 1), sc * (m.widthK || 1)); clone.position.y = -minY * sc * (m.heightK || 1);   // skeleton variation: imperfect proportions per skeleton (owner 2026-12-03)
                clone.rotation.y = o.characterModel.rotY || 0;
                holder.rotation.x = m.hunch || 0;
                /* ART PASS (owner 2026-12-02): bone-bright skeleton with violet core + pauldrons and
                   accent eye glow. Materials cloned per mob and kept in m.charMats for the hit flash. */
                m.charMats = [];
                var tint = [2.3, 2.05, 1.6];
                clone.traverse(function (nd) { if (nd.material && nd.material.color && !Array.isArray(nd.material)) { nd.material = nd.material.clone(); nd.material.color.setRGB(tint[0], tint[1], tint[2]); if (nd.material.emissive) { nd.material.emissive.setHex(0x171208); nd.material.userData.baseEmissive = nd.material.emissive.clone(); } m.charMats.push(nd.material); } });   // bone treatment strong enough to read bone-bright in torchlight too, same everywhere (owner 2026-12-03)
                var bones = {}; clone.traverse(function (nd) { if (nd.isBone) bones[nd.name] = nd; });
                var accentMat = new THREE.MeshBasicMaterial({ color: TYPES[m.kind].eye });
                function boneAdd(bn, mesh, x, y, z) { var b = bones[bn]; if (b) { mesh.position.set(x, y, z); b.add(mesh); } return mesh; }
                [-0.04, 0.04].forEach(function (ex) { boneAdd('Head', new THREE.Mesh(new THREE.SphereGeometry(0.017, 6, 5), accentMat), ex, 0.03, 0.105); });   // eye glow: type colour reads at distance
                ['LeftShoulder', 'RightShoulder'].forEach(function (bn) { var pd = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), boneMat); pd.scale.set(1, 0.62, 1); boneAdd(bn, pd, 0, 0.03, 0); });
                boneAdd('Spine', new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), accentMat), 0, 0.04, 0.13);   // violet chest core
                if (bones.Head && m.headK) bones.Head.scale.setScalar(m.headK);   // skeleton variation: head size differs per skeleton
                m.g.userData.parts.inner.children.forEach(function (ch) { if (ch !== holder && ch !== m.g.userData.parts.tele) ch.visible = false; });
                // skull telegraph rides the real right hand bone on the rigged body
                var hand = null; clone.traverse(function (nd) { if (nd.isBone && nd.name === 'RightHand') hand = nd; });
                if (hand) { var skh2 = new THREE.Group(); var cr2 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), boneMat); cr2.scale.set(1.15, 1.3, 1.25); skh2.add(cr2); var jw2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.14), boneMat); jw2.position.set(0, -0.12, 0.04); skh2.add(jw2); skh2.visible = false; hand.add(skh2); m.g.userData.parts.skullHand = skh2;
                  var bnh2 = new THREE.Group(); var sh2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), boneMat); bnh2.add(sh2); [-0.15, 0.15].forEach(function (y) { [-0.035, 0.035].forEach(function (x) { var k2 = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), boneMat); k2.position.set(x, y, 0); bnh2.add(k2); }); }); bnh2.visible = false; hand.add(bnh2); m.g.userData.parts.boneHand = bnh2; }
                m.mixer = new THREE.AnimationMixer(clone);
                var hipsBone = null, tgtBind = {}; clone.traverse(function (nd) { if (nd.isBone) { tgtBind[nd.name] = nd.quaternion.clone(); if (!hipsBone && nd.name === 'Hips') hipsBone = nd; } });
                var bindHipsY = hipsBone ? hipsBone.position.y : 1;
                var rt = function (clip) { return retargetClip(clip, tgtBind, bindHipsY, false); };
                var rtNative = function (clip) { return retargetClip(clip, tgtBind, bindHipsY, true); };   // Fight ships with character.glb (native rig): hips-unit rescale only, no rest-pose correction
                var idleName = m.kind === 'skeleton' ? 'Idle_Shield_Loop' : 'Idle_No_Loop';
                m.actIdle = libClips[idleName] ? m.mixer.clipAction(rt(libClips[idleName])) : (vFight ? m.mixer.clipAction(rtNative(vFight)) : null);
                m.actWalk = libClips.Walking ? m.mixer.clipAction(rt(libClips.Walking)) : m.actIdle;
                m.actRun = libClips.Running ? m.mixer.clipAction(rt(libClips.Running)) : m.actWalk;
                m.actFight = vFight ? m.mixer.clipAction(rtNative(vFight)) : null;
                m.actThrow = libClips.OverhandThrow ? m.mixer.clipAction(rt(libClips.OverhandThrow)) : null;
                m.actHit = libClips.Hit_Knockback ? m.mixer.clipAction(rt(libClips.Hit_Knockback)) : null;
                m.actDeath = libClips.Lie_Down ? m.mixer.clipAction(rt(libClips.Lie_Down)) : null;
                m.strikeFrac = null; m.strikeClip = false; m.glbBody = true; m.charRig = true; m.awaitRig = false;
                if (m.actIdle) { m.actIdle.play(); m.actCur = m.actIdle; }
              } catch (e) { }
            }
            charWire = wireOne;
            camps.forEach(function (c) { c.mobs.forEach(wireOne); });
          }
          if (o.characterModel.clipsUrl) o.characterModel.loader.load(o.characterModel.clipsUrl, function (cg) { var lc = {}, sb = {}; (cg.animations || []).forEach(function (a) { lc[a.name] = a; }); if (cg.scene) cg.scene.traverse(function (nd) { if (nd.name && nd.quaternion) sb[nd.name] = nd.quaternion.clone(); }); wireChar(lc, sb); }, undefined, function () { wireChar({}); });   // clips GLB has no skin: joint nodes load as plain Object3Ds, not Bones
          else wireChar({});
        }, undefined, function () { camps.forEach(function (c) { c.mobs.forEach(function (m) { if (m.awaitRig) { m.awaitRig = false; var pr = m.g.userData.parts; if (pr && pr.inner) pr.inner.children.forEach(function (ch) { ch.visible = true; }); } }); }); });   // character model failed to load: procedural fallback returns (never an invisible enemy)
      } catch (e) { }
    }
    return { perceptionStep: perceptionStep, setSafeFn: function (f) { safeFn = f; }, blips: blips, setScentless: function (sec) { scentUntil = nowS() + Math.max(0, sec || 0); return scentUntil; }, isScentless: function () { return nowS() < scentUntil; }, TYPES: TYPES, DROPS: DROPS, WEAPONS: WEAPONS, weaponFor: function (kind) { return WEAPONS[kind] || null; }, attackTimingFor: function (kind) { var t = TYPES[kind]; if (!t) return null; var w = t.windup || TUNE.windup, s = t.strike || 0.18, r = t.recover || 0.25, ca = t.contactAt != null ? t.contactAt : 0.6, ct = w + s * ca; return { windup: w, strike: s, recover: r, contactAt: ca, contactTime: ct, total: w + s + r, hitFrame60: Math.round(ct * 60) }; }, telegraphStyleFor: telegraphStyleFor, combatProfileFor: combatProfileFor, animCoverageFor: animCoverageFor, isBoss: function (kind) { return !!BOSS[kind]; }, dropFor: function (kind) { return DROPS[kind] || null; }, addExtraCamp: addExtraCamp, spawnPickup: spawnPickup, pickups: function () { return pickups.map(function (p) { return { item: p.item, x: p.x, z: p.z, state: p.state, source: p.source, kind: p.kind }; }); }, pullPickups: pullPickups, freezeNearest: freezeNearest, setDecoy: setDecoy, update: update, meleeHit: meleeHit, boltHit: boltHit, beamHit: beamHit, camps: function () { return camps.map(function (c) { return { id: c.id, kind: c.kind, x: c.x, z: c.z, key: c.keyId || null }; }); }, nearestCamp: nearestCamp, stats: function () { return { camps: camps.length, mobs: st.spawned, kills: st.kills, hits: st.hits, pickups: st.pickups, activePickups: pickups.length, floaters: floaters.length }; },
      // lock-on feed (world units; host converts): stable id = home position, head-height aim point, boss flag
      targets: function () { var out = []; camps.forEach(function (c) { c.mobs.forEach(function (m) { out.push({ id: mobKey(m), kind: m.kind, name: TYPES[m.kind].name, level: m.level || null, x: m.x, y: m.g.position.y + 1.9 * TYPES[m.kind].scale * (m.scaleK || 1) * U, z: m.z, hp: m.hp, maxHp: m.max, alive: !m.dead, boss: !!BOSS[m.kind], weapon: WEAPONS[m.kind] }); }); }); return out; },
      setLocked: function (id) { lockedKey = id || null; }, lockedId: function () { return lockedKey; }, _grantPickup: grantPickup, _projectiles: function () { return projectiles.length; },
      on: function (e, f) { (listeners[e] = listeners[e] || []).push(f); }, TYPES: TYPES, TUNE: TUNE, group: group,
      // test hooks
      _mobs: function () { var a = []; camps.forEach(function (c) { c.mobs.forEach(function (m) { a.push(m); }); }); return a; }, _hit: hit, dispose: function () { scene.remove(group); } };
  };
})(typeof window !== 'undefined' ? window : globalThis);
