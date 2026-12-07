/* world-character-loadouts.js — melee + projectile + moveset for all 15 realm characters.
 *
 * Israel, 2026-11-30: "each agent and character gets a melee one and a projectile
 * one plus a moveset." This module builds on world-weapons.js instead of replacing
 * it: council signatures and archetype proposal weapons stay where they already
 * live, and this file adds the missing counterpart weapon plus named moves that
 * point at baked clips already present on the 15 GLBs.
 *
 * Presentation only. Moves carry names, poses, clip keys and weapon states; they
 * carry no combat numbers. Archetype loadouts stay PROPOSAL and unlocked:false.
 */
(function (root) {
  'use strict';

  var CLIPS = ['attack1', 'attack2', 'heavy', 'kick', 'combo', 'block', 'roll'];

  // Animation read map (2026-11-30 deep pass): clip keys keep their host timing; this map only
  // records which limb the baked/library clip visibly drives so a weapon is never asked to
  // strike from the quiet hand. attack1 is the left jab; heavy/combo are swing reads;
  // attack2/kick are leg reads and are not used for hand casts.
  var CLIP_READS = {
    attack1: { library: 'Left_Jab_from_Guard', limb: 'left', kind: 'hand-snap' },
    attack2: { library: 'Lunge_Spin_Kick', limb: 'legs', kind: 'leg-strike' },
    heavy: { library: 'Sword_Heavy_Combo', limb: 'swing', kind: 'hand-swing' },
    kick: { library: 'Large_step_then_high_kick', limb: 'legs', kind: 'leg-strike' },
    combo: { library: 'Double_Combo_Attack', limb: 'swing', kind: 'hand-swing' },
    block: { library: 'Sword_Block', limb: 'guard', kind: 'guard' },
    roll: { library: 'Roll', limb: 'body', kind: 'mobility' }
  };

  // 2026-12-06: table lookups must read own entries only — 'constructor' and
  // friends are inherited Object members, and a truthiness lookup kept them:
  // characterLoadoutFor threw a JSON SyntaxError and the host-code resolver
  // returned 'constructor' as a real character id. Valid ids are own keys
  // and pass through bit-identically.
  function own(table, key) { return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined; }
  // 2026-12-06: the counterpart seam caps tampered status numbers — mirrors the
  // world-weapons.js cleanStatusBlock bound (10 s / 100 ticks; real maxima 2 s,
  // 1 s ice, 4 ticks). A 1e308 freeze/status rode the seam into w.freezeSeconds
  // and the spec. Valid stats pass through bit-identically, keys included.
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
  function move(id, name, slot, clip, pose, weaponState) {
    return { id: id, name: name, slot: slot, clip: clip, pose: pose, weaponState: weaponState, numbers: 'PROPOSAL' };
  }
  function weapon(id, name, source, hand, extra) {
    var w = { id: id, name: name, source: source, hand: hand };
    if (extra) for (var k in extra) w[k] = extra[k];
    return w;
  }

  var PALETTES = {
    shaddai: { glow: 0x3dff6e, glow2: 0xe8c45c, steel: 0xd8e2d2, dark: 0x10251a, wrap: 0x24402e },
    zerox: { glow: 0x19f0ff, glow2: 0xbffcff, steel: 0xaab6c2, dark: 0x10202c, wrap: 0x1c2b3a },
    oracle: { glow: 0xb05cff, glow2: 0xf3e8ff, steel: 0xb9a7d8, dark: 0x241238, wrap: 0x3c2560 },
    nexus: { glow: 0x34e5b0, glow2: 0xd8fff2, steel: 0x9fb4c4, dark: 0x12241f, wrap: 0x1f3a32 },
    turtle: { glow: 0x1fd6c4, glow2: 0xd8fff8, steel: 0x8fb8ad, dark: 0x12302b, wrap: 0x24473f },
    quill: { glow: 0xb98cff, glow2: 0xfff3c4, steel: 0xc9b8a8, dark: 0x2a1c34, wrap: 0x4a3421 },
    pikadon: { glow: 0xff5a6e, glow2: 0xffd24a, steel: 0xb8bcc4, dark: 0x2b1418, wrap: 0x4a2424 },
    vanguard: { glow: 0xffc94d, glow2: 0xfff3c4, steel: 0xaab3bd, dark: 0x2a2f36, wrap: 0x4a3421 },
    ghost: { glow: 0x9be7ff, glow2: 0xe6fbff, steel: 0x9fb4c4, dark: 0x10151c, wrap: 0x1c2733 },
    artisan: { glow: 0xff8c3a, glow2: 0xffd9a0, steel: 0x8f9299, dark: 0x241a12, wrap: 0x3d2c1c },
    'oracle-forge': { glow: 0xc99aff, glow2: 0xf3e8ff, steel: 0xb9a7d8, dark: 0x251438, wrap: 0x3c2560 },
    'street-deity': { glow: 0xff4fd8, glow2: 0xffd6f6, steel: 0x9aa1a9, dark: 0x17121c, wrap: 0x2b2033 },
    'gaia-link': { glow: 0x6dff8a, glow2: 0xe2ffd9, steel: 0x7f9a72, dark: 0x1c2b16, wrap: 0x33491f },
    psionic: { glow: 0xff6bd5, glow2: 0xffe0f7, steel: 0xb9c4d8, dark: 0x1c1226, wrap: 0x2e1f45 },
    harvester: { glow: 0xffd24d, glow2: 0xfff6cf, steel: 0xa8a29a, dark: 0x211a10, wrap: 0x40331d }
  };

  var LOADOUTS = {
    shaddai: {
      name: 'SHADDAI', kind: 'council', proposal: false,
      melee: weapon('shaddai-dawn-sigil-fist', 'Dawn Sigil Fist', 'agent', 'left', { agent: 'shaddai' }),
      projectile: weapon('shaddai-energy-blast', 'Palm Blast / Elemental Burst', 'agent', 'left', { agent: 'shaddai', sharedWithMelee: true }),
      moves: [
        move('dawn-jab', 'Dawn Jab', 'melee', 'attack1', 'left palm drives the sigil forward', 'attack'),
        move('sigil-shockwave', 'Sigil Shockwave', 'melee', 'heavy', 'both rings flare on a heavy palm arc', 'attack'),
        move('elemental-orbit-blast', 'Elemental Orbit Blast', 'projectile', 'combo', 'orbit nodes gather, then the blast leaves the ring', 'attack'),
        move('rising-dawn-step', 'Rising Dawn Step', 'mobility', 'roll', 'low roll into a rising guard', 'drawn'),
        move('aegis-ring-turn', 'Aegis Ring Turn', 'guard', 'block', 'rings turn edge-on as a guard', 'charge')
      ]
    },
    zerox: {
      name: 'ZEROX', kind: 'council', proposal: false,
      melee: weapon('zerox-cyan-energy-blade', 'Cyan Energy Blade', 'agent', 'right', { agent: 'zerox' }),
      projectile: weapon('zerox-cyan-bolt-caster', 'Cyan Bolt Caster', 'counterpart', 'left', { builder: 'caster' }),
      moves: [
        move('cyan-crosscut', 'Cyan Crosscut', 'melee', 'combo', 'blade crosses the body in a bright arc', 'attack'),
        move('storm-heavy-arc', 'Storm Heavy Arc', 'melee', 'heavy', 'wide overhead energy arc', 'attack'),
        move('bolt-snap', 'Bolt Snap', 'projectile', 'attack1', 'caster snaps forward and releases a bolt', 'attack'),
        move('phase-roll-cut', 'Phase Roll Cut', 'mobility', 'roll', 'roll through, blade low on exit', 'drawn'),
        move('guard-spark', 'Guard Spark', 'guard', 'block', 'blade held across the guard line', 'charge')
      ]
    },
    oracle: {
      name: 'ORACLE', kind: 'council', proposal: false,
      melee: weapon('oracle-astral-crown-mace', 'Astral Crown Mace', 'counterpart', 'left', { builder: 'mace' }),
      projectile: weapon('oracle-twisted-orb-staff', 'Twisted Orb Staff', 'agent', 'right', { agent: 'oracle' }),
      moves: [
        move('crown-tap', 'Crown Tap', 'melee', 'attack1', 'short crown strike from guard', 'attack'),
        move('starfall-crown', 'Starfall Crown', 'melee', 'heavy', 'crown falls in a heavy overhead arc', 'attack'),
        move('comet-orb-cast', 'Comet Orb Cast', 'projectile', 'combo', 'staff orb gathers and casts forward', 'attack'),
        move('orbit-step', 'Orbit Step', 'mobility', 'roll', 'roll under the orbiting rings', 'drawn'),
        move('sacred-ring-guard', 'Sacred Ring Guard', 'guard', 'block', 'staff rings face outward as a guard', 'charge')
      ]
    },
    nexus: {
      name: 'NEXUS', kind: 'council', proposal: false,
      melee: weapon('nexus-prism-baton', 'Prism Baton', 'counterpart', 'left', { builder: 'baton' }),
      projectile: weapon('nexus-laser-gun', 'Laser Gun', 'agent', 'right', { agent: 'nexus' }),
      moves: [
        move('prism-jab', 'Prism Jab', 'melee', 'attack1', 'baton jabs from a tight guard', 'attack'),
        move('baton-breaker', 'Baton Breaker', 'melee', 'heavy', 'heavy baton arc with prism flare', 'attack'),
        move('laser-lance-shot', 'Laser Lance Shot', 'projectile', 'heavy', 'gun levels and fires a clean beam', 'attack'),
        move('servo-roll', 'Servo Roll', 'mobility', 'roll', 'compact roll into firing stance', 'drawn'),
        move('hardlight-guard', 'Hardlight Guard', 'guard', 'block', 'baton and gun brace across the body', 'charge')
      ]
    },
    turtle: {
      name: 'TURTLE', kind: 'council', proposal: false,
      melee: weapon('turtle-plasma-shape-flail', 'Plasma Shape Flail', 'agent', 'right', { agent: 'turtle' }),
      projectile: weapon('turtle-plasma-tide-disc', 'Plasma Tide Disc', 'counterpart', 'left', { builder: 'disc' }),
      moves: [
        move('plasma-lash', 'Plasma Lash', 'melee', 'combo', 'flail lashes in a flowing combo', 'attack'),
        move('tide-hammer-form', 'Tide Hammer Form', 'melee', 'heavy', 'plasma gathers into a heavy form', 'attack'),
        move('plasma-orb-cast', 'Plasma Orb Cast', 'projectile', 'attack1', 'disc releases a plasma orb', 'attack'),
        move('shell-roll', 'Shell Roll', 'mobility', 'roll', 'low shell roll into guard', 'drawn'),
        move('plasma-shield-form', 'Plasma Shield Form', 'guard', 'block', 'plasma opens as a shield form', 'charge')
      ]
    },
    quill: {
      name: 'QUILL', kind: 'council', proposal: false,
      melee: weapon('quill-feather-blade', 'Quill Feather Blade', 'agent', 'right', { agent: 'quill' }),
      projectile: weapon('quill-living-book-cast', 'Living Book Ink Cast', 'agent', 'right', { agent: 'quill', sharedWithMelee: true }),
      moves: [
        move('feather-slash', 'Feather Slash', 'melee', 'combo', 'feather cuts with an ink trail', 'attack'),
        move('ink-heavy-stroke', 'Ink Heavy Stroke', 'melee', 'heavy', 'broad ink stroke across the guard', 'attack'),
        move('pagebolt-volley', 'Pagebolt Volley', 'projectile', 'combo', 'book opens and pages launch as glyphs', 'attack'),
        move('scholar-roll', 'Scholar Roll', 'mobility', 'roll', 'roll with book held close', 'drawn'),
        move('book-guard', 'Book Guard', 'guard', 'block', 'book faces outward as a guard', 'charge')
      ]
    },
    pikadon: {
      name: 'PIKADON', kind: 'council', proposal: false,
      melee: weapon('pikadon-warhammer', 'Warhammer', 'agent', 'left', { agent: 'pikadon', bakedGuard: true }),
      projectile: weapon('pikadon-aegis-spark-caster', 'Aegis Spark Caster', 'counterpart', 'right', { builder: 'caster' }),
      moves: [
        move('aegis-hammer-swing', 'Aegis Hammer Swing', 'melee', 'heavy', 'hammer swings from the baked socket', 'attack'),
        move('judgment-slam', 'Judgment Slam', 'melee', 'heavy', 'heavy overhead hammer slam', 'attack'),
        move('spark-bolt', 'Spark Bolt', 'projectile', 'combo', 'caster snaps a spark bolt forward', 'attack'),
        move('aegis-roll', 'Aegis Roll', 'mobility', 'roll', 'armoured roll into hammer guard', 'drawn'),
        move('hammer-guard', 'Hammer Guard', 'guard', 'block', 'hammer haft braces the guard', 'charge')
      ]
    },
    vanguard: {
      name: 'Vanguard', kind: 'archetype', proposal: true,
      melee: weapon('vanguard-aegis-short-sword', 'Aegis Short Sword', 'proposal', 'right', { archetype: 'vanguard' }),
      projectile: weapon('vanguard-oath-bolt-crossbow', 'Oath Bolt Crossbow', 'counterpart', 'left', { builder: 'crossbow' }),
      moves: [
        move('oath-cut', 'Oath Cut', 'melee', 'combo', 'short sword cuts from guard', 'attack'),
        move('aegis-heavy', 'Aegis Heavy', 'melee', 'heavy', 'heavy sword arc behind the aegis read', 'attack'),
        move('oath-bolt', 'Oath Bolt', 'projectile', 'attack1', 'crossbow levels and releases a bolt', 'attack'),
        move('vanguard-roll', 'Vanguard Roll', 'mobility', 'roll', 'roll into a front-line guard', 'drawn'),
        move('tower-guard', 'Tower Guard', 'guard', 'block', 'sword held high as a tower guard', 'charge')
      ]
    },
    ghost: {
      name: 'Ghost', kind: 'archetype', proposal: true,
      melee: weapon('ghost-phase-dagger', 'Phase Dagger', 'proposal', 'right', { archetype: 'ghost' }),
      projectile: weapon('ghost-veil-kunai-fan', 'Veil Kunai Fan', 'counterpart', 'left', { builder: 'kunai' }),
      moves: [
        move('phase-nick', 'Phase Nick', 'melee', 'combo', 'dagger flickers in and out', 'attack'),
        move('veil-heavy', 'Veil Heavy', 'melee', 'heavy', 'heavy phase arc through the veil', 'attack'),
        move('kunai-phase-throw', 'Kunai Phase Throw', 'projectile', 'attack1', 'kunai fan releases a phase throw', 'attack'),
        move('ghost-roll', 'Ghost Roll', 'mobility', 'roll', 'low roll with dagger hidden', 'drawn'),
        move('veil-guard', 'Veil Guard', 'guard', 'block', 'dagger and fan cross as a veil', 'charge')
      ]
    },
    artisan: {
      name: 'Artisan', kind: 'archetype', proposal: true,
      melee: weapon('artisan-forge-maul-wrench', 'Forge Maul-Wrench', 'proposal', 'right', { archetype: 'artisan' }),
      projectile: weapon('artisan-rivet-driver', 'Rivet Driver', 'counterpart', 'left', { builder: 'rivet' }),
      moves: [
        move('wrench-tap', 'Wrench Tap', 'melee', 'combo', 'quick wrench tap from guard', 'attack'),
        move('forge-maul-slam', 'Forge Maul Slam', 'melee', 'heavy', 'maul falls like a forge hammer', 'attack'),
        move('rivet-burst', 'Rivet Burst', 'projectile', 'attack1', 'driver braces and fires rivets', 'attack'),
        move('work-roll', 'Work Roll', 'mobility', 'roll', 'roll clear with tools tucked in', 'drawn'),
        move('forge-guard', 'Forge Guard', 'guard', 'block', 'maul haft braces the guard', 'charge')
      ]
    },
    'oracle-forge': {
      name: 'Oracle', kind: 'archetype', proposal: true,
      melee: weapon('oracle-forge-eclipse-crown-mace', 'Eclipse Crown Mace', 'counterpart', 'left', { builder: 'mace' }),
      projectile: weapon('oracle-forge-star-orb-staff', 'Star Orb Staff', 'proposal', 'right', { archetype: 'oracle-arch' }),
      moves: [
        move('eclipse-tap', 'Eclipse Tap', 'melee', 'attack1', 'crown taps from a star guard', 'attack'),
        move('eclipse-crown-heavy', 'Eclipse Crown Heavy', 'melee', 'heavy', 'crown falls in an eclipse arc', 'attack'),
        move('star-orb-cast', 'Star Orb Cast', 'projectile', 'combo', 'staff orb casts a star bolt', 'attack'),
        move('orbit-roll', 'Orbit Roll', 'mobility', 'roll', 'roll beneath the star rings', 'drawn'),
        move('eclipse-guard', 'Eclipse Guard', 'guard', 'block', 'staff and crown close the guard', 'charge')
      ]
    },
    'street-deity': {
      name: 'Street-Deity', kind: 'archetype', proposal: true,
      melee: weapon('street-deity-neon-chain-baton', 'Neon Chain Baton', 'proposal', 'right', { archetype: 'street-deity' }),
      projectile: weapon('street-deity-halo-chakram', 'Halo Chakram', 'counterpart', 'left', { builder: 'chakram' }),
      moves: [
        move('neon-chain-snap', 'Neon Chain Snap', 'melee', 'combo', 'chain baton snaps in a neon arc', 'attack'),
        move('halo-heavy', 'Halo Heavy', 'melee', 'heavy', 'heavy baton arc with halo flare', 'attack'),
        move('chakram-throw', 'Chakram Throw', 'projectile', 'attack1', 'halo chakram leaves the hand', 'attack'),
        move('street-roll', 'Street Roll', 'mobility', 'roll', 'low street roll into stance', 'drawn'),
        move('halo-guard', 'Halo Guard', 'guard', 'block', 'chakram ring faces the guard', 'charge')
      ]
    },
    'gaia-link': {
      name: 'Gaia-Link', kind: 'archetype', proposal: true,
      melee: weapon('gaia-link-thorn-staff', 'Thorn Staff', 'proposal', 'right', { archetype: 'gaia-link' }),
      projectile: weapon('gaia-link-seed-pod-caster', 'Seed Pod Caster', 'counterpart', 'left', { builder: 'seed' }),
      moves: [
        move('thorn-tap', 'Thorn Tap', 'melee', 'combo', 'thorn staff taps from guard', 'attack'),
        move('root-heavy', 'Root Heavy', 'melee', 'heavy', 'staff roots into a heavy arc', 'attack'),
        move('seed-pod-cast', 'Seed Pod Cast', 'projectile', 'attack1', 'seed pod opens and casts forward', 'attack'),
        move('grove-roll', 'Grove Roll', 'mobility', 'roll', 'roll low through the grove line', 'drawn'),
        move('thorn-guard', 'Thorn Guard', 'guard', 'block', 'thorns face outward as a guard', 'charge')
      ]
    },
    psionic: {
      name: 'Psionic', kind: 'archetype', proposal: true,
      melee: weapon('psionic-psi-blade', 'Psi Blade', 'proposal', 'right', { archetype: 'psionic' }),
      projectile: weapon('psionic-mind-shard-fan', 'Mind Shard Fan', 'counterpart', 'left', { builder: 'mind-fan' }),
      moves: [
        move('psi-nick', 'Psi Nick', 'melee', 'combo', 'psi blade flickers from guard', 'attack'),
        move('mind-heavy', 'Mind Heavy', 'melee', 'heavy', 'heavy psi arc with shard flare', 'attack'),
        move('shard-fan-cast', 'Shard Fan Cast', 'projectile', 'attack1', 'fan opens and shards launch', 'attack'),
        move('psi-roll', 'Psi Roll', 'mobility', 'roll', 'roll with shards orbiting close', 'drawn'),
        move('mind-guard', 'Mind Guard', 'guard', 'block', 'shards form a mind guard', 'charge')
      ]
    },
    harvester: {
      name: 'Harvester', kind: 'archetype', proposal: true,
      melee: weapon('harvester-scythe', 'Harvest Scythe', 'proposal', 'right', { archetype: 'harvester' }),
      projectile: weapon('harvester-seed-pod-launcher', 'Seed Pod Launcher', 'counterpart', 'left', { builder: 'seed' }),
      moves: [
        move('scythe-tap', 'Scythe Tap', 'melee', 'combo', 'scythe haft taps from guard', 'attack'),
        move('harvest-heavy', 'Harvest Heavy', 'melee', 'heavy', 'wide harvest arc', 'attack'),
        move('seed-pod-throw', 'Seed Pod Throw', 'projectile', 'attack1', 'seed pod launches forward', 'attack'),
        move('field-roll', 'Field Roll', 'mobility', 'roll', 'roll low across the field line', 'drawn'),
        move('harvest-guard', 'Harvest Guard', 'guard', 'block', 'scythe haft braces the guard', 'charge')
      ]
    }
  };

  var CHARACTER_IDS = Object.keys(LOADOUTS);

  function weaponHandForMove(spec, m) {
    if (!spec || !m) return null;
    if (m.slot === 'projectile') return spec.projectile.hand;
    return spec.melee.hand;
  }
  function phaseReadsForMove(m) {
    if (m.slot === 'guard') return {
      windup: { weaponState: 'charge', read: 'guard rises on the weapon hand' },
      strike: { weaponState: 'charge', read: 'guard holds the line without dropping the hand' },
      recover: { weaponState: 'drawn', read: 'guard settles back to ready' }
    };
    if (m.slot === 'mobility') return {
      windup: { weaponState: 'drawn', read: 'body coils with the weapon kept close' },
      strike: { weaponState: 'drawn', read: 'roll carries the weapon through the line' },
      recover: { weaponState: 'drawn', read: 'feet plant and the guard returns clean' }
    };
    return {
      windup: { weaponState: 'charge', read: 'weapon gathers on the driving hand' },
      strike: { weaponState: 'attack', read: 'weapon follows the hand through contact' },
      recover: { weaponState: 'drawn', read: 'weapon settles back to guard' }
    };
  }
  function animationProfileForMove(spec, m) {
    var read = CLIP_READS[m.clip] || { library: m.clip, limb: 'body', kind: 'mobility' };
    var hand = weaponHandForMove(spec, m);
    var handMatch = true;
    if (m.slot === 'melee' || m.slot === 'projectile') {
      handMatch = read.limb === 'swing' || read.limb === hand;
    }
    var legCast = m.slot === 'projectile' && read.kind === 'leg-strike';
    var poseGuard = ['weapon-follows-hand', 'no-quiet-hand-strike', 'feet-plant-on-recover'];
    if (m.slot === 'projectile') poseGuard.push('release-on-strike-read');
    if (m.slot === 'guard') poseGuard.push('guard-hand-stays-up');
    if (spec && spec.melee && spec.melee.bakedGuard) poseGuard.push('single-baked-hammer', 'left-grip-clean', 'no-double-hammer');
    return {
      clip: m.clip, libraryClip: read.library, limb: read.limb, kind: read.kind,
      hand: hand, handMatch: handMatch && !legCast, legCast: legCast,
      phases: phaseReadsForMove(m),
      transition: { fadeIn: 'capped-before-first-contact', fadeOut: 'recovery-tail', pose: 'priority-poses-preserved' },
      poseGuard: poseGuard, visualOnly: true
    };
  }
  function enrichMoves(spec, moves) {
    (moves || []).forEach(function (m) { m.animation = animationProfileForMove(spec, m); });
    return moves;
  }
  function cloneLoadout(id) {
    var l = own(LOADOUTS, id); if (!l) return null;
    var out = JSON.parse(JSON.stringify(l));
    enrichMoves(l, out.moves);
    return out;
  }
  function characterLoadoutFor(id) { return cloneLoadout(String(id || '').toLowerCase()); }
  function characterMovesetFor(id) {
    var l = characterLoadoutFor(id); return l ? l.moves : null;
  }
  function characterMoveFor(id, moveId) {
    var moves = characterMovesetFor(id) || [];
    for (var i = 0; i < moves.length; i++) if (moves[i].id === moveId) return moves[i];
    return null;
  }
  function characterMoveAnimationFor(id, moveId) {
    var m = characterMoveFor(id, moveId);
    return m ? m.animation : null;
  }
  function characterAnimationAudit() {
    var moves = 0, phaseReads = 0, handMismatches = [], legCasts = [], pikadonClean = true;
    CHARACTER_IDS.forEach(function (id) {
      var spec = LOADOUTS[id];
      spec.moves.forEach(function (m) {
        moves++;
        var a = animationProfileForMove(spec, m);
        if (a.phases && a.phases.windup && a.phases.strike && a.phases.recover) phaseReads++;
        if (!a.handMatch) handMismatches.push(id + ':' + m.id);
        if (a.legCast) legCasts.push(id + ':' + m.id);
        if (id === 'pikadon' && (m.slot === 'melee' && m.clip !== 'heavy')) pikadonClean = false;
      });
    });
    return {
      characters: CHARACTER_IDS.length, moves: moves, phaseReads: phaseReads,
      handMismatches: handMismatches, legCasts: legCasts,
      pikadonClean: pikadonClean && handMismatches.indexOf('pikadon:aegis-hammer-swing') < 0,
      visualOnly: true
    };
  }

  function mat(THREE, color, opts) {
    opts = opts || {};
    var m = new THREE.MeshStandardMaterial({
      color: color, metalness: opts.metal || 0, roughness: opts.rough == null ? 0.45 : opts.rough,
      flatShading: true, emissive: opts.emissive || 0x000000, emissiveIntensity: opts.ei || 0
    });
    if (opts.emissive) m.userData.emissiveBase = new THREE.Color(opts.emissive);
    return m;
  }
  function glowMat(THREE, color, opacity) {
    var m = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    m.userData.opacityBase = opacity;
    return m;
  }
  function mesh(parent, THREE, geo, material, x, y, z, rx, ry, rz, sx, sy, sz) {
    var m = new THREE.Mesh(geo, material);
    m.position.set(x || 0, y || 0, z || 0);
    m.rotation.set(rx || 0, ry || 0, rz || 0);
    m.scale.set(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz);
    parent.add(m);
    return m;
  }
  // Counterpart detail parity (2026-12-01 refill-9): thin edge strips and flattened
  // rivet/gem octahedra in the weapon's own palette mats, seated on existing faces so
  // bboxes, grips, sheathe mounts and FP scales are unchanged.
  function strip(parent, THREE, material, w, h, d, x, y, z, rz) {
    return mesh(parent, THREE, new THREE.BoxGeometry(w, h, d), material, x, y, z, 0, 0, rz || 0);
  }
  function rivet(parent, THREE, material, x, y, z, s) {
    return mesh(parent, THREE, new THREE.OctahedronGeometry(s || 0.006, 0), material, x, y, z, 0, 0, 0, 1, 1, 0.45);
  }
  function handle(THREE, parent, P, mats, length) {
    var T = THREE;
    mesh(parent, T, new T.CylinderGeometry(0.017, 0.019, length, 10), mats.wrap, 0, 0, 0);
    [-0.055, -0.018, 0.018, 0.055].forEach(function (y) {
      mesh(parent, T, new T.TorusGeometry(0.019, 0.003, 4, 14), mats.steel, 0, y, 0, Math.PI / 2, 0, 0);
    });
    mesh(parent, T, new T.CylinderGeometry(0.022, 0.02, 0.018, 12), mats.steel, 0, length / 2 + 0.008, 0);
    mesh(parent, T, new T.OctahedronGeometry(0.011, 0), mats.glow, 0, -length / 2 - 0.012, 0, 0, 0, 0, 1, 1.4, 1);
    mesh(parent, T, new T.BoxGeometry(0.052, 0.008, 0.052), mats.dark, 0, length / 2 + 0.022, 0);
    [-0.036, 0.036].forEach(function (y) { mesh(parent, T, new T.TorusGeometry(0.0195, 0.002, 3, 12), mats.glow, 0, y, 0, Math.PI / 2, 0, 0); });
    strip(parent, T, mats.glow, 0.004, length * 0.66, 0.003, 0, 0, -0.019);
    [-1, 1].forEach(function (sx) { rivet(parent, T, mats.gold, sx * 0.018, length / 2 + 0.022, -0.026, 0.005); });
  }
  function projectileRead(THREE, parent, P, mats, kind, y) {
    var T = THREE, g = new T.Group(); g.name = 'projectile_read'; g.position.set(0, y, 0); parent.add(g);
    var core = mesh(g, T, new T.OctahedronGeometry(0.028, 0), mats.glow, 0, 0, 0, 0, 0, 0, 1, 1.8, 1);
    var shell = mesh(g, T, new T.SphereGeometry(0.045, 12, 8), mats.glowShell, 0, 0, 0);
    var ring1 = mesh(g, T, new T.TorusGeometry(0.055, 0.004, 4, 22), mats.glow, 0, 0, 0, Math.PI / 2, 0, 0);
    var ring2 = mesh(g, T, new T.TorusGeometry(0.07, 0.003, 4, 24), mats.gold, 0, 0, 0, 0.5, 0.3, 0);
    var trail = mesh(g, T, new T.ConeGeometry(0.025, 0.16, 8), mats.glowShell, 0, -0.11, 0, Math.PI, 0, 0);
    if (kind === 'page') {
      core.visible = false; shell.visible = false;
      mesh(g, T, new T.BoxGeometry(0.07, 0.1, 0.004), mats.paper, 0, 0, 0, 0.2, 0.1, 0.15);
      mesh(g, T, new T.BoxGeometry(0.045, 0.006, 0.006), mats.glow, 0, 0.018, -0.004);
      mesh(g, T, new T.BoxGeometry(0.034, 0.006, 0.006), mats.glow, 0, -0.012, -0.004);
    } else if (kind === 'bolt') {
      mesh(g, T, new T.ConeGeometry(0.018, 0.07, 6), mats.steel, 0, 0.07, 0);
      mesh(g, T, new T.CylinderGeometry(0.006, 0.006, 0.12, 6), mats.glow, 0, -0.02, 0);
    } else if (kind === 'seed') {
      mesh(g, T, new T.SphereGeometry(0.032, 10, 8), mats.glow, 0, 0, 0, 0, 0, 0, 1, 1.25, 1);
      mesh(g, T, new T.ConeGeometry(0.012, 0.05, 5), mats.gold, 0, 0.045, 0);
    } else if (kind === 'shard') {
      mesh(g, T, new T.ConeGeometry(0.02, 0.11, 4), mats.glow, 0, 0.03, 0, 0, Math.PI / 4, 0, 1, 1, 0.45);
    }
    return { group: g, core: core, shell: shell, rings: [ring1, ring2], trail: trail, baseY: y };
  }

  function buildCounterpart(THREE, characterId, spec, slot) {
    var T = THREE, P = PALETTES[characterId] || PALETTES.zerox;
    var group = new T.Group(); group.name = 'loadout_' + spec.id;
    var grip = new T.Object3D(); grip.name = 'grip'; group.add(grip);
    var mats = {
      steel: mat(T, P.steel, { metal: 0.85, rough: 0.32 }),
      dark: mat(T, P.dark, { metal: 0.35, rough: 0.55 }),
      wrap: mat(T, P.wrap, { metal: 0.05, rough: 0.85 }),
      glow: mat(T, P.glow2, { metal: 0.1, rough: 0.22, emissive: P.glow, ei: 1.8 }),
      gold: mat(T, P.glow2, { metal: 0.7, rough: 0.28, emissive: P.glow, ei: 0.8 }),
      paper: mat(T, 0xf3e8c8, { metal: 0, rough: 0.8 }),
      glowShell: glowMat(T, P.glow, 0.32)
    };
    var emissiveMats = [mats.glow, mats.gold], glowMats = [mats.glowShell];
    var refs = { rings: [], pages: [], projectile: null, head: null, muzzle: null };
    var features = [];

    if (spec.builder === 'baton' || spec.builder === 'mace') {
      var isMace = spec.builder === 'mace';
      features = isMace ? ['wrapped grip rings', 'glow grip conduit', 'star crown head', 'orbit ring', 'counter orbit ring', 'faceted core', 'crown core gem', 'guard collar', 'shaft edge strips', 'collar rivets'] : ['wrapped grip rings', 'glow grip conduit', 'prism head', 'prism base gem', 'side rails', 'rail rivets', 'emitter collar', 'faceted core', 'shaft edge strips'];
      handle(T, group, P, mats, 0.16);
      var head = new T.Group(); head.position.set(0, 0.1, 0); group.add(head); refs.head = head;
      mesh(head, T, new T.CylinderGeometry(0.016, 0.02, 0.3, 10), mats.dark, 0, 0.15, 0);
      mesh(head, T, new T.TorusGeometry(0.026, 0.004, 4, 16), mats.glow, 0, 0.08, 0, Math.PI / 2, 0, 0);
      mesh(head, T, new T.TorusGeometry(0.026, 0.004, 4, 16), mats.steel, 0, 0.24, 0, Math.PI / 2, 0, 0);
      strip(head, T, mats.glow, 0.004, 0.24, 0.003, -0.008, 0.15, -0.017);
      strip(head, T, mats.glow, 0.004, 0.24, 0.003, 0.008, 0.15, -0.017);
      mesh(head, T, new T.TorusGeometry(0.024, 0.003, 4, 14), mats.glow, 0, 0.16, 0, Math.PI / 2, 0, 0);
      [Math.PI / 4, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75].forEach(function (a) { rivet(head, T, mats.gold, Math.cos(a) * 0.027, 0.08, Math.sin(a) * 0.027, 0.005); });
      if (isMace) {
        mesh(head, T, new T.SphereGeometry(0.045, 12, 8), mats.glow, 0, 0.36, 0);
        var orbitRing = mesh(head, T, new T.TorusGeometry(0.075, 0.005, 4, 24), mats.gold, 0, 0.36, 0, 0.6, 0.3, 0);
        mesh(head, T, new T.TorusGeometry(0.06, 0.003, 4, 20), mats.glow, 0, 0.36, 0, -0.5, -0.25, 0);
        rivet(head, T, mats.glow, 0, 0.36, -0.046, 0.014);
        for (var ri = 0; ri < 6; ri++) { var ra = ri * Math.PI / 3 + Math.PI / 6; rivet(head, T, mats.gold, Math.cos(ra) * 0.052, 0.36 + Math.sin(ra) * 0.052, -0.01, 0.006); }
        for (var mi = 0; mi < 6; mi++) {
          var ma = mi * Math.PI / 3;
          mesh(head, T, new T.ConeGeometry(0.009, 0.045, 4), mats.steel, Math.cos(ma) * 0.062, 0.36 + Math.sin(ma) * 0.062, 0, 0, 0, ma - Math.PI / 2);
        }
        refs.rings = [orbitRing];
      } else {
        mesh(head, T, new T.OctahedronGeometry(0.035, 0), mats.glow, 0, 0.36, 0, 0, 0, 0, 1, 2.1, 1);
        [-1, 1].forEach(function (sx) {
          mesh(head, T, new T.BoxGeometry(0.006, 0.2, 0.018), mats.steel, sx * 0.032, 0.22, 0, 0, 0, sx * 0.12);
          strip(head, T, mats.glow, 0.003, 0.18, 0.003, sx * 0.032, 0.22, -0.011, sx * 0.12);
          rivet(head, T, mats.gold, sx * 0.038, 0.315, -0.008, 0.005);
          rivet(head, T, mats.gold, sx * 0.026, 0.125, -0.008, 0.005);
        });
        mesh(head, T, new T.BoxGeometry(0.008, 0.16, 0.008), mats.glow, 0, 0.22, -0.02);
        rivet(head, T, mats.glow, 0, 0.3, -0.02, 0.009);
      }
    } else if (spec.builder === 'disc' || spec.builder === 'chakram') {
      features = ['ring disc body', 'segmented rim teeth', 'rim edge strips', 'rim rivet gems', 'central plasma core', 'core gem', 'grip strap', 'strap rivets', 'visible projectile orb'];
      var disc = new T.Group(); disc.position.set(0, 0.18, 0); group.add(disc); refs.head = disc;
      mesh(disc, T, new T.TorusGeometry(0.13, 0.014, 8, 32), mats.glow);
      mesh(disc, T, new T.TorusGeometry(0.085, 0.006, 6, 24), mats.steel, 0, 0, -0.008);
      mesh(disc, T, new T.SphereGeometry(0.04, 12, 8), mats.glow, 0, 0, 0);
      for (var di = 0; di < 12; di++) {
        var da = di * Math.PI / 6;
        mesh(disc, T, new T.ConeGeometry(0.009, 0.032, 4), mats.steel, Math.cos(da) * 0.145, Math.sin(da) * 0.145, 0, 0, 0, da - Math.PI / 2);
      }
      mesh(disc, T, new T.TorusGeometry(0.13, 0.004, 4, 28), mats.glow, 0, 0, -0.014);
      mesh(disc, T, new T.TorusGeometry(0.085, 0.0025, 4, 22), mats.glow, 0, 0, -0.013);
      for (var gi = 0; gi < 6; gi++) { var ga = gi * Math.PI / 3 + Math.PI / 6; rivet(disc, T, mats.gold, Math.cos(ga) * 0.13, Math.sin(ga) * 0.13, -0.016, 0.007); }
      rivet(disc, T, mats.glow, 0, 0, -0.04, 0.016);
      mesh(group, T, new T.BoxGeometry(0.12, 0.025, 0.035), mats.wrap, 0, 0, 0);
      mesh(group, T, new T.BoxGeometry(0.025, 0.12, 0.025), mats.dark, 0, 0.07, 0);
      strip(group, T, mats.glow, 0.004, 0.1, 0.003, 0, 0.07, -0.014);
      [-1, 1].forEach(function (sx) { rivet(group, T, mats.gold, sx * 0.04, 0, -0.018, 0.005); });
      refs.rings = [disc]; refs.projectile = projectileRead(T, group, P, mats, 'orb', 0.38);
    } else if (spec.builder === 'crossbow' || spec.builder === 'rivet' || spec.builder === 'kunai' || spec.builder === 'mind-fan' || spec.builder === 'seed') {
      var kind = spec.builder;
      features = ['wrapped grip', 'glow grip conduit', 'detailed receiver', 'receiver edge strips', 'corner rivets', 'side rails and vents', 'side charge pips', 'glowing core', 'visible projectile'];
      handle(T, group, P, mats, 0.14);
      var body = new T.Group(); body.position.set(0, 0.12, 0); group.add(body); refs.head = body;
      mesh(body, T, new T.BoxGeometry(0.07, 0.18, 0.1), mats.dark, 0, 0.08, 0);
      mesh(body, T, new T.BoxGeometry(0.09, 0.025, 0.12), mats.steel, 0, 0.18, 0);
      mesh(body, T, new T.BoxGeometry(0.042, 0.1, 0.004), mats.steel, 0, 0.08, -0.051);
      mesh(body, T, new T.OctahedronGeometry(0.02, 0), mats.glow, 0, 0.08, -0.055, 0, 0, 0, 1, 1.5, 0.6);
      strip(body, T, mats.glow, 0.005, 0.15, 0.003, -0.028, 0.08, -0.052);
      strip(body, T, mats.glow, 0.005, 0.15, 0.003, 0.028, 0.08, -0.052);
      strip(body, T, mats.glow, 0.05, 0.004, 0.003, 0, 0.155, -0.052);
      [-1, 1].forEach(function (sx) {
        mesh(body, T, new T.BoxGeometry(0.008, 0.16, 0.02), mats.steel, sx * 0.045, 0.1, 0, 0, 0, sx * 0.08);
        mesh(body, T, new T.BoxGeometry(0.004, 0.05, 0.006), mats.glow, sx * 0.052, 0.06, -0.03);
        [0.02, 0.14].forEach(function (ry) { rivet(body, T, mats.gold, sx * 0.028, ry, -0.053, 0.005); });
        [0.04, 0.08, 0.12].forEach(function (py) { mesh(body, T, new T.BoxGeometry(0.003, 0.012, 0.02), mats.glow, sx * 0.036, py, -0.02); });
      });
      if (kind === 'crossbow') {
        features.push('limb edge strips', 'limb rivets');
        mesh(body, T, new T.BoxGeometry(0.3, 0.018, 0.025), mats.steel, 0, 0.22, 0);
        mesh(body, T, new T.CylinderGeometry(0.004, 0.004, 0.28, 6), mats.glow, 0, 0.22, -0.02, 0, 0, Math.PI / 2);
        strip(body, T, mats.glow, 0.28, 0.004, 0.003, 0, 0.213, -0.014);
        strip(body, T, mats.steel, 0.28, 0.003, 0.003, 0, 0.228, -0.014);
        [-1, 1].forEach(function (sx) {
          rivet(body, T, mats.gold, sx * 0.14, 0.22, -0.014, 0.006);
          mesh(body, T, new T.BoxGeometry(0.012, 0.024, 0.03), mats.dark, sx * 0.144, 0.22, 0);
        });
        rivet(body, T, mats.glow, 0, 0.22, -0.016, 0.008);
        refs.projectile = projectileRead(T, group, P, mats, 'bolt', 0.42);
      } else if (kind === 'rivet') {
        features.push('barrel rings', 'muzzle rivets');
        mesh(body, T, new T.CylinderGeometry(0.016, 0.016, 0.2, 8), mats.glow, 0, 0.26, 0);
        mesh(body, T, new T.BoxGeometry(0.055, 0.04, 0.055), mats.steel, 0, 0.38, 0);
        [0.2, 0.26, 0.32].forEach(function (ry) { mesh(body, T, new T.TorusGeometry(0.019, 0.003, 4, 12), mats.steel, 0, ry, 0, Math.PI / 2, 0, 0); });
        strip(body, T, mats.glow, 0.004, 0.16, 0.003, 0, 0.26, -0.017);
        [-1, 1].forEach(function (sx) { rivet(body, T, mats.gold, sx * 0.018, 0.38, -0.028, 0.005); });
        refs.projectile = projectileRead(T, group, P, mats, 'bolt', 0.48);
      } else if (kind === 'kunai') {
        features.push('blade edge strips', 'ring gems');
        [-0.06, 0, 0.06].forEach(function (x, idx) {
          mesh(body, T, new T.ConeGeometry(0.014, 0.12, 4), mats.glow, x, 0.24, 0, 0, Math.PI / 4, (idx - 1) * 0.18, 1, 1, 0.45);
          mesh(body, T, new T.TorusGeometry(0.014, 0.003, 4, 12), mats.steel, x, 0.16, 0);
          strip(body, T, mats.steel, 0.003, 0.09, 0.002, x, 0.24, -0.008, (idx - 1) * 0.18);
          rivet(body, T, mats.gold, x, 0.16, -0.004, 0.005);
        });
        refs.projectile = projectileRead(T, group, P, mats, 'shard', 0.42);
      } else if (kind === 'mind-fan') {
        features.push('fan edge strips', 'arc rivets', 'pivot gem');
        for (var fi = -2; fi <= 2; fi++) {
          mesh(body, T, new T.BoxGeometry(0.012, 0.22, 0.005), mats.glow, fi * 0.035, 0.24, -0.01, 0, 0, fi * 0.18);
          rivet(body, T, mats.gold, fi * 0.035 - Math.sin(fi * 0.18) * 0.11, 0.24 + Math.cos(fi * 0.18) * 0.11, -0.014, 0.005);
          if (fi === -2 || fi === 2) strip(body, T, mats.steel, 0.003, 0.2, 0.002, fi * 0.035, 0.24, -0.014, fi * 0.18);
        }
        mesh(body, T, new T.TorusGeometry(0.09, 0.004, 4, 20, Math.PI), mats.gold, 0, 0.24, -0.012, 0, 0, Math.PI / 2);
        rivet(body, T, mats.glow, 0, 0.14, -0.014, 0.009);
        refs.projectile = projectileRead(T, group, P, mats, 'shard', 0.46);
      } else {
        features.push('pod segment strips', 'seed gems');
        mesh(body, T, new T.SphereGeometry(0.045, 12, 8), mats.glow, 0, 0.24, 0, 0, 0, 0, 1, 1.25, 1);
        mesh(body, T, new T.ConeGeometry(0.014, 0.06, 5), mats.gold, 0, 0.3, 0);
        [-1, 1].forEach(function (sx) { mesh(body, T, new T.ConeGeometry(0.01, 0.07, 5), mats.steel, sx * 0.055, 0.22, 0, 0, 0, sx * -0.7); });
        mesh(body, T, new T.TorusGeometry(0.046, 0.003, 4, 16), mats.gold, 0, 0.24, 0, Math.PI / 2, 0, 0);
        mesh(body, T, new T.TorusGeometry(0.04, 0.0025, 4, 14), mats.glow, 0, 0.27, 0, Math.PI / 2, 0, 0);
        strip(body, T, mats.glow, 0.004, 0.07, 0.003, 0, 0.24, -0.045);
        [-0.02, 0.02].forEach(function (gx) { rivet(body, T, mats.gold, gx, 0.22, -0.04, 0.005); });
        rivet(body, T, mats.glow, 0, 0.26, -0.043, 0.007);
        refs.projectile = projectileRead(T, group, P, mats, 'seed', 0.44);
      }
      refs.muzzle = body;
    } else {
      features = ['wrapped grip', 'glow grip conduit', 'receiver body', 'receiver edge strips', 'corner rivets', 'receiver gem', 'twin rails', 'charge pips', 'barrel coil rings', 'muzzle petals', 'visible bolt'];
      handle(T, group, P, mats, 0.14);
      var caster = new T.Group(); caster.position.set(0, 0.1, 0); group.add(caster); refs.head = caster; refs.muzzle = caster;
      mesh(caster, T, new T.BoxGeometry(0.065, 0.2, 0.09), mats.dark, 0, 0.1, 0);
      mesh(caster, T, new T.BoxGeometry(0.085, 0.025, 0.11), mats.steel, 0, 0.2, 0);
      mesh(caster, T, new T.BoxGeometry(0.04, 0.11, 0.004), mats.steel, 0, 0.1, -0.046);
      mesh(caster, T, new T.CylinderGeometry(0.014, 0.018, 0.12, 8), mats.glow, 0, 0.25, 0);
      strip(caster, T, mats.glow, 0.005, 0.17, 0.003, -0.026, 0.1, -0.047);
      strip(caster, T, mats.glow, 0.005, 0.17, 0.003, 0.026, 0.1, -0.047);
      rivet(caster, T, mats.glow, 0, 0.1, -0.05, 0.013);
      [-1, 1].forEach(function (sx) {
        mesh(caster, T, new T.BoxGeometry(0.007, 0.18, 0.02), mats.steel, sx * 0.042, 0.12, 0, 0, 0, sx * 0.1);
        mesh(caster, T, new T.BoxGeometry(0.004, 0.06, 0.006), mats.glow, sx * 0.05, 0.08, -0.035);
        mesh(caster, T, new T.ConeGeometry(0.009, 0.045, 4), mats.gold, sx * 0.025, 0.3, 0, 0, 0, sx * -0.45);
        [0.03, 0.17].forEach(function (ry) { rivet(caster, T, mats.gold, sx * 0.026, ry, -0.048, 0.005); });
        [0.05, 0.09, 0.13].forEach(function (py) { mesh(caster, T, new T.BoxGeometry(0.003, 0.012, 0.02), mats.glow, sx * 0.034, py, -0.02); });
      });
      mesh(caster, T, new T.TorusGeometry(0.026, 0.004, 4, 16), mats.glow, 0, 0.18, 0, Math.PI / 2, 0, 0);
      [0.22, 0.28].forEach(function (ry) { mesh(caster, T, new T.TorusGeometry(0.02, 0.003, 4, 12), mats.steel, 0, ry, 0, Math.PI / 2, 0, 0); });
      strip(caster, T, mats.glow, 0.004, 0.1, 0.003, 0, 0.25, -0.017);
      refs.projectile = projectileRead(T, group, P, mats, 'bolt', 0.42);
    }

    var w = {
      agent: 'loadout-' + characterId + '-' + slot, characterId: characterId, loadoutSlot: slot, loadoutId: spec.id,
      proposal: !!LOADOUTS[characterId].proposal, unlocked: !LOADOUTS[characterId].proposal,
      group: group, grip: grip, frame: 'blade',
      // 2026-12-01 refill-10: counterpart rides the LEFT back, clear of the signature's
      // right-side mount — the shared right mount put both weapons in one space at rest.
      sheathe: { mode: spec.builder === 'sigil-array' ? 'hide' : 'back', pos: [-0.15, 0.10, -0.23], dir: [0.35, -1, 0], face: [0, 0, -1] },
      emissiveMats: emissiveMats, glowMats: glowMats,
      state: 'idle', gain: 0.35, time: 0, chargeT: 0, flicker: 1, drawn: true,
      handleBox: new T.Box3().setFromCenterAndSize(new T.Vector3(0, 0, 0), new T.Vector3(0.09, 0.16, 0.09)),
      detailSpec: { family: spec.id, features: features.slice(), detailPass: '2026-12-01' },
      customStyle: 'base', freezeSeconds: 0, customStatus: null, customReach: 1,
      customProjectileSize: 1, customProjectileSpeed: 1, projectileSize: 1, projectileSpeed: 1,
      projectile: refs.projectile ? refs.projectile.group : null
    };
    w.applyCustomizationVisual = function (c, s) {
      if (!c || !s) return { family: spec.id, style: w.customStyle, freezeSeconds: w.freezeSeconds || 0 };
      // 2026-12-05: fail closed on bad stats — the no-stats-module fallback
      // passes the customization as stats, which used to NaN the scales and
      // drop the ice freeze. Valid stats pass through bit-identically.
      // 2026-12-06: huge-finite numbers cap too — 1e308 freeze/reach/projectile
      // passed the finite gates and scaled a head/bolt to 1e308. Caps sit at 10
      // (real maxima: reach 1.2, projectile 1.5/1.35, freeze 1 s).
      var fzN = +s.freezeSeconds, reachN = +s.reach, psizeN = +s.projectileSize, pspeedN = +s.projectileSpeed;
      var fz = isFinite(fzN) && fzN >= 0 ? Math.min(fzN, 10) : (c.style === 'ice' ? 1 : 0);
      var reach = isFinite(reachN) && reachN > 0 ? Math.min(reachN, 10) : 1;
      var psize = isFinite(psizeN) && psizeN > 0 ? Math.min(psizeN, 10) : 1;
      var pspeed = isFinite(pspeedN) && pspeedN > 0 ? Math.min(pspeedN, 10) : 1;
      w.customStyle = c.style; w.freezeSeconds = fz;
      w.customStatus = cleanStatusBlock(s.status, c.style);
      w.customReach = reach; w.customProjectileSize = psize; w.customProjectileSpeed = pspeed;
      w.projectileSize = psize; w.projectileSpeed = pspeed;
      if (refs.projectile) refs.projectile.group.scale.setScalar(psize);
      if (refs.head && slot === 'melee') refs.head.scale.y = reach;
      return { family: spec.id, style: c.style, freezeSeconds: fz, reach: reach, projectileSize: psize, projectileSpeed: pspeed };
    };
    w.setProjectileVisible = function (visible) { if (refs.projectile) refs.projectile.group.visible = !!visible; };
    w.update = function (dt, state) {
      dt = +dt; if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;   // 2026-12-06: strict numeric dt + bounded clocks, matching world-weapons update entries
      if (state !== 'drawn' && state !== 'attack' && state !== 'charge') state = 'idle';
      w.state = state;
      var wt = +w.time; if (!isFinite(wt) || wt < 0 || wt > 1e6) wt = 0; wt += dt; if (wt >= Math.PI * 40) wt %= Math.PI * 40; w.time = wt;
      var ct = +w.chargeT; if (state !== 'charge') ct = 0; else { if (!isFinite(ct) || ct < 0) ct = 0; ct += dt; if (ct > 1.5) ct = 1.5; } w.chargeT = ct;
      var tgt = state === 'attack' ? 1.7 : state === 'charge' ? 1.1 + Math.min(w.chargeT, 1.5) * 0.8 : state === 'drawn' ? 1 : 0.35;
      if (!isFinite(w.gain) || w.gain < 0 || w.gain > 2) w.gain = 0.35;
      w.gain += (tgt - w.gain) * (1 - Math.exp(-dt * 10));
      if (!isFinite(w.flicker)) w.flicker = 1; var gn = w.gain * w.flicker; if (!isFinite(gn)) gn = 0.35;
      emissiveMats.forEach(function (m) { if (m.userData.emissiveBase) m.emissive.copy(m.userData.emissiveBase).multiplyScalar(gn); });
      glowMats.forEach(function (m) { m.opacity = Math.min(1, m.userData.opacityBase * gn); });
      refs.rings.forEach(function (r, idx) { if (r) r.rotation.z += dt * (state === 'attack' ? 5 : state === 'charge' ? 3 : 0.8) * (idx % 2 ? -1 : 1); });
      refs.pages.forEach(function (p, idx) { p.rotation.z = Math.sin(w.time * 3 + idx) * 0.06; });
      if (refs.projectile) {
        var p = refs.projectile;
        p.group.visible = state !== 'idle' || w.gain > 0.4;
        p.group.position.y = p.baseY + (state === 'attack' ? 0.12 : state === 'charge' ? Math.sin(w.time * 10) * 0.012 : Math.sin(w.time * 2) * 0.006);
        p.group.rotation.y += dt * (state === 'attack' ? 8 : 2);
        p.rings.forEach(function (r, idx) { r.rotation.z += dt * (idx ? -4 : 4); });
        var ps = +w.projectileSize; if (!isFinite(ps) || ps <= 0) ps = 1; else if (ps > 10) ps = 10;   // 2026-12-06: huge-finite size caps with the seam (real max 1.5)
        var sc = (state === 'charge' ? 1 + Math.min(w.chargeT, 1.5) * 0.18 : state === 'attack' ? 1.12 : 1) * ps;
        p.group.scale.setScalar(sc);
      }
    };
    w.update(0, 'idle');
    return w;
  }

  function buildFromSpec(THREE, characterId, spec, slot) {
    var w = null;
    if (spec.source === 'agent') {
      if (!root.buildAgentWeapon) throw new Error('buildCharacterLoadout: world-weapons.js not loaded');
      w = root.buildAgentWeapon({ THREE: THREE, agent: spec.agent });
    } else if (spec.source === 'proposal') {
      if (!root.buildProposalWeapon) throw new Error('buildCharacterLoadout: world-weapons.js not loaded');
      w = root.buildProposalWeapon({ THREE: THREE, archetype: spec.archetype });
    } else {
      w = buildCounterpart(THREE, characterId, spec, slot);
    }
    w.characterId = characterId; w.loadoutSlot = slot; w.loadoutId = spec.id; w.loadoutName = spec.name;
    return w;
  }

  function applyCustomization(loadout, customization) {
    if (!customization) return null;
    var out = {}, seen = [];
    ['melee', 'projectile'].forEach(function (slot) {
      var w = loadout[slot]; if (!w) return;
      if (seen.indexOf(w) >= 0) { out[slot] = out.melee; return; }
      seen.push(w);
      if (root.WorldWeaponCustomization && root.WorldWeaponCustomization.applyToWeapon) out[slot] = root.WorldWeaponCustomization.applyToWeapon(w, customization);
      else if (w.applyCustomizationVisual) out[slot] = w.applyCustomizationVisual(customization, customization);
    });
    loadout.customization = customization;
    return out;
  }

  function buildCharacterLoadout(opts) {
    opts = opts || {};
    var id = String(opts.character || opts.id || '').toLowerCase();
    var spec = own(LOADOUTS, id);
    if (!spec) throw new Error('buildCharacterLoadout: unknown character ' + (opts.character || opts.id));
    if (!opts.THREE) throw new Error('buildCharacterLoadout: THREE required');
    var loadout = {
      characterId: id, name: spec.name, kind: spec.kind, proposal: !!spec.proposal,
      unlocked: !spec.proposal, mode: opts.mode || 'melee', moves: JSON.parse(JSON.stringify(spec.moves)),
      specs: { melee: JSON.parse(JSON.stringify(spec.melee)), projectile: JSON.parse(JSON.stringify(spec.projectile)) }
    };
    enrichMoves(spec, loadout.moves);
    loadout.melee = buildFromSpec(opts.THREE, id, spec.melee, 'melee');
    loadout.sharedWeapon = !!spec.projectile.sharedWithMelee;
    loadout.projectile = loadout.sharedWeapon ? loadout.melee : buildFromSpec(opts.THREE, id, spec.projectile, 'projectile');
    if (opts.customization) applyCustomization(loadout, opts.customization);
    loadout.setMode = function (mode) { return setCharacterLoadoutMode(loadout, mode); };
    loadout.update = function (dt, state) { return updateCharacterLoadout(loadout, dt, state); };
    loadout.moveFor = function (moveId) { return characterMoveFor(id, moveId); };
    return loadout;
  }

  function draw(w) { return w && root.drawWeapon ? root.drawWeapon(w) : false; }
  function sheathe(w) { return w && root.sheatheWeapon ? root.sheatheWeapon(w) : false; }
  function place(w, drawn) { return w && root.placeWeapon ? root.placeWeapon(w, drawn) : (drawn ? draw(w) : sheathe(w)); }

  function setCharacterLoadoutMode(loadout, mode, instant) {
    if (!loadout) return false;
    if (mode !== 'melee' && mode !== 'projectile' && mode !== 'both') mode = 'melee';
    loadout.mode = mode;
    var d = instant ? function (w) { return place(w, true); } : draw;
    var s = instant ? function (w) { return place(w, false); } : sheathe;
    if (loadout.sharedWeapon) { d(loadout.melee); return true; }
    if (mode === 'both') { d(loadout.melee); d(loadout.projectile); }
    else if (mode === 'projectile') { d(loadout.projectile); if (!loadout.bakedMelee) s(loadout.melee); }
    else { d(loadout.melee); s(loadout.projectile); }
    return true;
  }

  function attachCharacterLoadout(loadout, body, opts) {
    opts = opts || {};
    if (!loadout || !body || !root.attachWeapon) return null;
    var meleeAtt = root.attachWeapon(loadout.melee, body, { hand: loadout.specs.melee.hand, sheathed: false });
    loadout.bakedMelee = !!(loadout.melee && loadout.melee._skippedBakedHammer);
    if (loadout.bakedMelee) loadout.melee.drawn = false;   // skipped procedural hammer is in no hand; the baked hammer is the melee read
    loadout.meleeAttached = !!meleeAtt || loadout.bakedMelee;
    var projAtt = loadout.sharedWeapon ? meleeAtt : root.attachWeapon(loadout.projectile, body, { hand: loadout.specs.projectile.hand, sheathed: false });
    loadout.projectileAttached = loadout.sharedWeapon ? loadout.meleeAttached : !!projAtt;
    loadout.attachments = { melee: meleeAtt, projectile: projAtt };
    setCharacterLoadoutMode(loadout, opts.mode || loadout.mode || 'melee', true);   // equip placement is instant; later mode switches travel
    return loadout.attachments;
  }

  function updateCharacterLoadout(loadout, dt, state) {
    if (!loadout) return false;
    state = state || 'drawn';
    if (loadout.sharedWeapon) {
      if (loadout.melee && loadout.melee.update) loadout.melee.update(dt, state);
      return true;
    }
    if (loadout.melee && loadout.melee.update) loadout.melee.update(dt, loadout.mode === 'projectile' ? 'idle' : state);
    if (loadout.projectile && loadout.projectile.update) loadout.projectile.update(dt, loadout.mode === 'melee' ? 'idle' : state);
    return true;
  }

  function playCharacterMove(loadout, moveId) {
    if (!loadout) return null;
    var m = characterMoveFor(loadout.characterId, moveId); if (!m) return null;
    if (m.slot === 'projectile') setCharacterLoadoutMode(loadout, 'projectile');
    else if (m.slot === 'melee') setCharacterLoadoutMode(loadout, 'melee');
    updateCharacterLoadout(loadout, 0.016, m.weaponState);
    loadout.currentMove = m;
    loadout.currentAnimation = m.animation || characterMoveAnimationFor(loadout.characterId, moveId);
    return m;
  }

  // ── archetype host auto-equip (2026-12-01) ──────────────────────────────────────
  // Host bodies arrive under host codes, not loadout ids: council keep their
  // codenames (SHADDAI, ORACLE, ...), Forge archetypes arrive as FORGE-<ID>
  // (world-operatives.js) or roster ids forge-<id> (character-roster gate).
  // The namespaces never merge: FORGE-ORACLE is the archetype 'oracle-forge',
  // never the council ORACLE. Unknown codes fail closed (null).
  var ARCHETYPE_IDS = CHARACTER_IDS.filter(function (id) { return LOADOUTS[id].kind === 'archetype'; });
  function loadoutIdForHostCode(code) {
    var c = String(code == null ? '' : code).trim().toLowerCase();
    if (!c) return null;
    if (c.indexOf('forge-') === 0) {
      var rest = c.slice(6);
      if (rest === 'oracle') return 'oracle-forge';
      return (own(LOADOUTS, rest) && LOADOUTS[rest].kind === 'archetype') ? rest : null;
    }
    if (c === 'oracle-arch') return 'oracle-forge';   // proposal-builder alias for the same archetype
    return own(LOADOUTS, c) ? c : null;
  }
  // Host facade: the host weapon seam (world-main _pGun / entry._weapon) drives a
  // single weapon-shaped object — drawn flag, update(dt, state), and draw/sheathe
  // through attachWeapon's mounts. This facade presents the loadout's ACTIVE slot
  // weapon through that shape while update() drives both slots per mode. It is
  // presentation wiring only: proposal/unlocked ride through unchanged.
  // Council wiring (2026-12-01) also forwards the signature seams the host reads
  // off the single weapon — beam aim (NEXUS), projectileSpec (ORACLE staff),
  // energySpec/setEnergyMove (SHADDAI, physicalWeapon:false rides through
  // untouched), _drawnChanged (QUILL book / ZEROX trail), and the customization
  // surface (applyToWeapon recolors + statusOnHit reads) — so swapping the
  // single signature for the loadout pair changes no host behaviour.
  function hostWeaponForLoadout(loadout) {
    if (!loadout || !loadout.melee) return null;
    function active() {
      return (loadout.mode === 'projectile' && !loadout.sharedWeapon) ? loadout.projectile : loadout.melee;
    }
    function slotWeapons() {
      return loadout.sharedWeapon ? [loadout.melee] : [loadout.melee, loadout.projectile];
    }
    function withSeam(name) {
      var ws = slotWeapons();
      for (var i = 0; i < ws.length; i++) if (ws[i] && typeof ws[i][name] === 'function') return ws[i];
      return null;
    }
    var facade = {
      agent: 'loadout-' + loadout.characterId, characterId: loadout.characterId,
      proposal: !!loadout.proposal, unlocked: !!loadout.unlocked,
      isLoadoutHostWeapon: true, loadout: loadout, state: 'idle'
    };
    ['group', 'grip', 'frame', 'sheathe', '_att', 'gripRot'].forEach(function (k) {
      Object.defineProperty(facade, k, { get: function () { return active()[k]; } });
    });
    Object.defineProperty(facade, 'drawn', {
      get: function () { return !!active().drawn; },
      set: function (v) { active().drawn = !!v; }
    });
    // Mount-transition seams read/write _reachReturn on the weapon they are
    // handed (startMountTransition captures the sheathe return-tail weight for
    // the re-attack morph; placeWeapon clears it). Delegate to the active slot
    // like drawn, or a facade draw inside the 0.24-0.38 s return window loses
    // the morph weight and the hand snaps to the clip fist (refill-13).
    Object.defineProperty(facade, '_reachReturn', {
      get: function () { return active()._reachReturn; },
      set: function (v) { active()._reachReturn = v; }
    });
    // Customization surface: applyToWeapon recolors emissiveMats/glowMats, stores
    // customization/customStats, then calls applyCustomizationVisual. The facade
    // presents both slots' materials and mirrors the stored spec onto both slot
    // weapons so statusOnHit(facade) reads the same stats the single weapon did.
    ['emissiveMats', 'glowMats'].forEach(function (k) {
      Object.defineProperty(facade, k, {
        get: function () {
          var out = [];
          slotWeapons().forEach(function (w) { (w[k] || []).forEach(function (m) { if (out.indexOf(m) < 0) out.push(m); }); });
          return out;
        }
      });
    });
    ['customization', 'customStats'].forEach(function (k) {
      Object.defineProperty(facade, k, {
        get: function () { return active()[k]; },
        set: function (v) { slotWeapons().forEach(function (w) { w[k] = v; }); if (k === 'customization') loadout.customization = v; }
      });
    });
    Object.defineProperty(facade, 'freezeSeconds', { get: function () { return active().freezeSeconds || 0; } });
    facade.applyCustomizationVisual = function (c, s) {
      var out = null;
      slotWeapons().forEach(function (w) { if (w.applyCustomizationVisual) out = w.applyCustomizationVisual(c, s) || out; });
      return out;
    };
    facade._drawnChanged = function (drawn) { var a = active(); if (a && a._drawnChanged) a._drawnChanged(drawn); };
    facade.setBeamAim = function (p, hit) { var t = withSeam('setBeamAim'); if (t) t.setBeamAim(p, hit); };
    facade.clearBeamAim = function () { var t = withSeam('clearBeamAim'); if (t) t.clearBeamAim(); };
    Object.defineProperty(facade, 'beamLength', {
      get: function () { var t = withSeam('setBeamAim'); return t ? t.beamLength : undefined; },
      set: function (v) { var t = withSeam('setBeamAim'); if (t) t.beamLength = v; }
    });
    facade.projectileSpec = function () { var t = withSeam('projectileSpec'); return t ? t.projectileSpec() : null; };
    facade.energySpec = function () { var t = withSeam('energySpec'); return t ? t.energySpec() : null; };
    facade.setEnergyMove = function (id) { var t = withSeam('setEnergyMove'); return t ? t.setEnergyMove(id) : null; };
    facade.update = function (dt, state) { updateCharacterLoadout(loadout, dt, state); facade.state = active().state; };
    facade.setMode = function (mode) { return setCharacterLoadoutMode(loadout, mode); };
    facade.playMove = function (moveId) { return playCharacterMove(loadout, moveId); };
    return facade;
  }
  // Council signature slot: the slot whose weapon is the council signature
  // (source 'agent'). Shared weapons (SHADDAI energy, QUILL book) present as
  // melee — one weapon serves both slots. Host ticks draw the ACTIVE slot, so
  // council auto-equip defaults to this slot and the signature presentation the
  // host already drives (draw on attack clip, phase states, beam/spec seams)
  // is unchanged; the counterpart rides sheathed until its mode is selected.
  var COUNCIL_IDS = CHARACTER_IDS.filter(function (id) { return LOADOUTS[id].kind === 'council'; });
  function councilSignatureSlotFor(id) {
    var spec = own(LOADOUTS, String(id || '').toLowerCase());
    if (!spec || spec.kind !== 'council') return null;
    if (spec.projectile.sharedWithMelee) return 'melee';
    return spec.melee.source === 'agent' ? 'melee' : 'projectile';
  }
  function detachLoadoutGroups(loadout) {
    [loadout.melee, loadout.projectile].forEach(function (w) {
      if (w && w.group && w.group.parent) w.group.parent.remove(w.group);
    });
  }
  // Council auto-equip (2026-12-01): mirror of the archetype path for council
  // bodies — build + attach the melee+projectile pair through the same
  // attachWeapon seam, rest sheathed, facade on the host weapon seam. Council
  // only; archetype/unknown codes return null so the host falls back to its
  // existing paths. Signatures are the same buildAgentWeapon builds (agent
  // slots), SHADDAI stays the shared energy weapon, and the PIKADON
  // baked-hammer guard inside attachWeapon keeps the procedural hammer off
  // the baked body (meleeAttached counts the baked hammer as present). On a
  // partial attach the built groups are detached again so the host's
  // single-signature fallback never double-carries. Presentation wiring only.
  function autoEquipCouncilLoadout(opts) {
    opts = opts || {};
    var id = loadoutIdForHostCode(opts.code || opts.character || opts.id);
    if (!id || LOADOUTS[id].kind !== 'council') return null;
    if (!opts.THREE || !opts.body) return null;
    var mode = opts.mode || councilSignatureSlotFor(id);
    var loadout = buildCharacterLoadout({ THREE: opts.THREE, character: id, mode: mode, customization: opts.customization });
    var att = attachCharacterLoadout(loadout, opts.body, { mode: mode });
    if (!att || !loadout.meleeAttached || !loadout.projectileAttached) { detachLoadoutGroups(loadout); return null; }
    if (opts.sheathed && root.sheatheWeapon) {
      var rest = (mode === 'projectile' && !loadout.sharedWeapon) ? loadout.projectile : loadout.melee;
      place(rest, false);   // host rest pose: both slots carried sheathed until a swing draws the active one
    }
    loadout.hostWeapon = hostWeaponForLoadout(loadout);
    loadout.autoEquipped = true;
    loadout.hostCode = String(opts.code || id);
    loadout.signatureSlot = councilSignatureSlotFor(id);
    return loadout;
  }
  // Archetype signature slot (2026-12-01): the slot whose weapon is the
  // archetype's PROPOSAL candidate (source 'proposal') — melee for seven,
  // projectile for oracle-forge (star orb staff, mirroring council ORACLE).
  // The host ticks draw the ACTIVE slot, so archetype auto-equip defaults to
  // this slot exactly as council auto-equip defaults to its signature slot.
  function archetypeSignatureSlotFor(id) {
    var spec = own(LOADOUTS, String(id || '').toLowerCase());
    if (!spec || spec.kind !== 'archetype') return null;
    return spec.projectile.source === 'proposal' ? 'projectile' : 'melee';
  }
  // Archetype attack profile (2026-12-01): the archetype mirror of the council
  // ATTACK_PROFILES seam (world-weapons attackProfileFor covers council only).
  // Derived mechanically from the loadout above — signature slot, its first
  // swing-read move (combo/heavy), that slot's hand and weapon name — so the
  // profile can never drift from the moveset. Timing: combo and heavy share
  // the library meta first hit (0.667 s) and strike onset (0.507 s), the same
  // onset the host's heavy fallback already produced, so wiring the profile
  // moves no strike timing; damage/cooldown stay host constants (none exist
  // in this module). attack1 (onset 0.307 s) is never selected here. The
  // profile carries proposal:true / unlocked:false — mechanics only, the
  // loadout unlock ruling stays Israel's.
  function archetypeAttackProfileFor(code) {
    var id = loadoutIdForHostCode(code);
    if (!id || LOADOUTS[id].kind !== 'archetype') return null;
    var spec = LOADOUTS[id], slot = archetypeSignatureSlotFor(id), move = null;
    for (var i = 0; i < spec.moves.length; i++) {
      var m = spec.moves[i];
      if (m.slot === slot && (m.clip === 'combo' || m.clip === 'heavy')) { move = m; break; }
    }
    if (!move) return null;
    return {
      weapon: spec[slot].name, clip: move.clip, limb: spec[slot].hand,
      slot: slot, move: move.id, characterId: id, proposal: true, unlocked: false
    };
  }
  // Auto-equip: build + attach an archetype's loadout to an active body through
  // the same attachWeapon seam the council signatures use, so grips land
  // fist-at-grip on the real hand bones. Archetypes only — council bodies keep
  // their signature path, unknown codes return null. The loadout stays
  // PROPOSAL with unlocked:false; this wires carrying, not unlocking, and
  // touches no damage, timing, or balance numbers (none exist in this module).
  function autoEquipArchetypeLoadout(opts) {
    opts = opts || {};
    var id = loadoutIdForHostCode(opts.code || opts.character || opts.id);
    if (!id || LOADOUTS[id].kind !== 'archetype') return null;
    if (!opts.THREE || !opts.body) return null;
    var mode = opts.mode || archetypeSignatureSlotFor(id);
    var loadout = buildCharacterLoadout({ THREE: opts.THREE, character: id, mode: mode, customization: opts.customization });
    var att = attachCharacterLoadout(loadout, opts.body, { mode: mode });
    if (!att || !loadout.meleeAttached || !loadout.projectileAttached) { detachLoadoutGroups(loadout); return null; }
    if (opts.sheathed && root.sheatheWeapon) {
      var rest = (mode === 'projectile' && !loadout.sharedWeapon) ? loadout.projectile : loadout.melee;
      place(rest, false);   // host rest pose: both slots carried sheathed until a swing draws the active one
    }
    loadout.hostWeapon = hostWeaponForLoadout(loadout);
    loadout.autoEquipped = true;
    loadout.hostCode = String(opts.code || id);
    loadout.signatureSlot = archetypeSignatureSlotFor(id);
    return loadout;
  }
  // Grip evidence: after attach + draw, the hand mount sits at the fist centre
  // (attachWeapon: wrist + 8.5 cm along the forearm axis, 2 cm under the back of
  // the hand) and the weapon grip rides the mount origin. fistToGripM is the
  // mount-to-grip distance in metres; wristToGripM is the raw wrist-bone-to-grip
  // distance. Measure drawn — a sheathed grip sits on the back socket by design.
  function measureWeaponGrip(w) {
    if (!w || !w._att || !w._att.handMount || !w._att.hand) return null;
    var V = w.grip.position.constructor;
    w.group.updateWorldMatrix(true, true);
    var gripW = new V().setFromMatrixPosition(w.grip.matrixWorld);
    var mountW = new V().setFromMatrixPosition(w._att.handMount.matrixWorld);
    var handW = new V().setFromMatrixPosition(w._att.hand.matrixWorld);
    var s = w._att.unitsPerMetre || 1;
    return { fistToGripM: mountW.distanceTo(gripW) / s, wristToGripM: handW.distanceTo(gripW) / s, unitsPerMetre: s, drawn: !!w.drawn };
  }
  function measureLoadoutGrips(loadout) {
    if (!loadout) return null;
    return { melee: measureWeaponGrip(loadout.melee), projectile: loadout.sharedWeapon ? measureWeaponGrip(loadout.melee) : measureWeaponGrip(loadout.projectile) };
  }

  root.CHARACTER_LOADOUT_IDS = CHARACTER_IDS.slice();
  root.CHARACTER_ARCHETYPE_IDS = ARCHETYPE_IDS.slice();
  root.CHARACTER_COUNCIL_IDS = COUNCIL_IDS.slice();
  root.loadoutIdForHostCode = loadoutIdForHostCode;
  root.councilSignatureSlotFor = councilSignatureSlotFor;
  root.archetypeSignatureSlotFor = archetypeSignatureSlotFor;
  root.archetypeAttackProfileFor = archetypeAttackProfileFor;
  root.hostWeaponForLoadout = hostWeaponForLoadout;
  root.autoEquipArchetypeLoadout = autoEquipArchetypeLoadout;
  root.autoEquipCouncilLoadout = autoEquipCouncilLoadout;
  root.measureLoadoutGrips = measureLoadoutGrips;
  root.CHARACTER_LOADOUT_CLIPS = CLIPS.slice();
  root.CHARACTER_LOADOUTS = LOADOUTS;
  root.characterLoadoutFor = characterLoadoutFor;
  root.characterMovesetFor = characterMovesetFor;
  root.characterMoveFor = characterMoveFor;
  root.characterMoveAnimationFor = characterMoveAnimationFor;
  root.characterAnimationAudit = characterAnimationAudit;
  root.CHARACTER_CLIP_READS = CLIP_READS;
  root.buildCharacterLoadout = buildCharacterLoadout;
  root.attachCharacterLoadout = attachCharacterLoadout;
  root.setCharacterLoadoutMode = setCharacterLoadoutMode;
  root.updateCharacterLoadout = updateCharacterLoadout;
  root.playCharacterMove = playCharacterMove;
  root.applyCharacterLoadoutCustomization = applyCustomization;
})(typeof window !== 'undefined' ? window : globalThis);
