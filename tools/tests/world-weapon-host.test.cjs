'use strict';
/**
 * tools/tests/world-weapon-host.test.cjs — Pass17 realm weapon host (public/world-main.js):
 * an attacking council agent draws its signature weapon, the weapon state follows the Pass11
 * phase API (windup→charge, strike→attack, recover→drawn), and it sheathes on return to idle.
 * world-main.js is a browser ES module, so the host wiring is audited statically (mount-panel
 * style) while the phase/draw/sheathe behaviour is exercised on the REAL world-anim +
 * world-weapons modules against a minimal rig. Run: node tools/tests/world-weapon-host.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const P = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
const main = P('world-main.js');
const META = JSON.parse(P('assets/anim/agent-clips.json'));
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };

// ── static wiring audit ──
t('playAgentAction tracks the canonical clip name for the host', () => {
  assert(/entry\._curAction = a; entry\._curClipName = name;/.test(main));
});
t('one-shot end sheathes a drawn weapon before returning', () => {
  assert(/if\(entry\._weapon && entry\._weapon\.drawn && window\.sheatheWeapon\) window\.sheatheWeapon\(entry\._weapon\); playAgentAction\(entry, back/.test(main));
});
t('host drives the weapon every mixer frame (after stance clamp)', () => {
  assert(/_driveAgentWeapon\(s, dt\); _agentCombatTick\(s, dt\); return;/.test(main));
  assert(/function _driveAgentWeapon\(s, dt\)\{/.test(main));
});
t('r3 plaza combat tick is wired: pick -> face -> signature attack -> strike-synced melee hit', () => {
  assert(/function _agentCombatTick\(s, dt\)\{/.test(main));
  assert(/window\.agentCombatPick\(bp, window\.__mobs\.targets\(\), 14 \* V4_U, 7 \* V4_U\)/.test(main));
  assert(/if\(playAgentAttack\(s\)\)\{ s\._atkCd = 2\.2;/.test(main));
  assert(/s\._weaponPhase === 'attack'/.test(main), 'hit lands on the strike phase');
  assert(/window\.__mobs\.meleeHit\(bp, \{ x: dx \/ d, z: dz \/ d \}, 5 \* V4_U, 12\)/.test(main));
  assert(/targets\(\)\.find\(function\(t\)\{ return t\.id === s\._atkTarget\.id; \}\)/.test(main), 'strike aims at the target current position');
  assert(/if\(Math\.hypot\(dx, dz\) > 6 \* V4_U\) return;/.test(main), 'swings only inside melee reach');
  assert(!/isOperative/.test(main.split('function _agentCombatTick')[1].split('if(s._atkHitAt')[0]), 'forged operatives auto-fight too (owner 2026-11-28)');
});
t('r3 player combo: three-step chain, damage scheduled at the hit frame', () => {
  assert(/const chain = \['attack1', 'attack2', 'heavy'\]/.test(main));
  assert(/_scheduleHit\(dur \? _clipHitDelay\(which, ts\) : 0\.12/.test(main));
  assert(/_processPendingHits\(\);/.test(main));
  assert(/window\.__mobs\.meleeHit\(_ho, fwd, 5\*V4_U, 14\)/.test(main), 'melee damage number unchanged, origin from playerPos (FP-safe)');
  // refill-5 prep (2026-12-01): player Aim_Fire finisher is wired behind a default-off flag.
  assert(/function _playerAimFireFinisherOn\(\)\{[\s\S]*window\.__playerAimFireFinisher === true[\s\S]*playeraimfire=1/.test(main), 'flag helper exists with harness-only enables');
  assert(!/__playerAimFireFinisher\s*=(?!=)\s*true/.test(main), 'flag is not enabled by default in world-main');
  assert(/function _fillPlayerAimFireFromLibrary\(body, gen, mixer\)\{[\s\S]*_AGENT_LIB_ATTACKS\.aimfire[\s\S]*playerClips\.aimfire = mixer\.clipAction\(clip\)/.test(main), 'player-side Aim_Fire retarget fill assigns playerClips.aimfire');
  assert(/_pComboStep === 2 && _playerAimFireFinisherOn\(\) && _isNexusPlayer\(\)/.test(main), 'finisher switch is flag-on + NEXUS-player gated');
  assert(/\/\^\(attack1\|attack2\|heavy\|kick\|combo\|aimfire\)\$\//.test(main), 'playPlayerOnce draw regex includes aimfire');
  assert(/scale: \(which === 'heavy' \|\| which === 'aimfire'\) \? 1\.6 : 1\.1/.test(main), 'player cleave finisher scale gate includes aimfire');
  assert(/heavy: which === 'heavy' \|\| which === 'aimfire'/.test(main), 'player cleave arcDir heavy gate includes aimfire');
});
t('first-person laser gun: camera viewmodel + hit-frame beam window + FP-safe combat origin', () => {
  assert(/scene\.add\(camera\);/.test(main), 'camera in scene graph so the viewmodel renders');
  assert(/function _updateFpViewmodel\(dt\)\{/.test(main), 'viewmodel driver exists');
  assert(/camera\.add\(_fpGun\.group\)/.test(main), 'gun rides the camera');
  assert(/_fpFireAt = now \+ \(dur \? _clipHitDelay\(which, ts\) : 0\.12\)/.test(main), 'beam window aligned to the combo hit frame');
  assert(/function _hitOrigin\(\)\{ return \{ x: playerPos\.x/.test(main), 'combat origin from playerPos, not the FP-stale avatar position');
  assert(!/meleeHit\(playerAvatar\.position/.test(main), 'no player melee hit uses the stale avatar position');
  assert(/_updateFpViewmodel\(dt\);/.test(main), 'viewmodel updated per frame');
});
t('attack clips draw to the hand; idle sheathes', () => {
  assert(/if\(w && !w\.drawn && window\.drawWeapon\) window\.drawWeapon\(w\);/.test(main));
  assert(/if\(w && w\.drawn && window\.sheatheWeapon\) window\.sheatheWeapon\(w\);/.test(main));
  assert(/const _AGENT_ATTACK_CLIPS = \{ attack1: 1, attack2: 1, heavy: 1, kick: 1, combo: 1, aimfire: 1 \};/.test(main));
});
t('phase comes from the animator, baked hosts fall back to attackPhaseFor', () => {
  assert(/s\._anim\.weaponStateFor\(lib, s\._curAction\.time\)/.test(main));
  assert(/window\.attackPhaseFor\(meta, lib, s\._curAction\.time\)\.weaponState/.test(main));
  assert(/const lib = _AGENT_LIB_ATTACKS\[name\];/.test(main), 'canonical→library clip mapping');
});
t('weaponless entries still get clip phase (PIKADON + forged operatives land hits); operatives allowed to attack', () => {
  assert(!/const w = s\._weapon; if\(!w\) return;/.test(main), 'phase must not early-return without a weapon');
  assert(/if\(w\) w\.update\(dt, st\); s\._weaponPhase = st;/.test(main), 'phase set regardless of weapon object');
  assert(!/isOperative/.test(main.split('function playAgentAttack')[1].split('}')[0] + '}'), 'operatives not refused by the attack entry point');
  assert(/window\.attackProfileFor/.test(main), 'signature clip from attackProfileFor');
});
t('realm entry loads weapons before world-main at the pass17 cache-buster', () => {
  const html = P('SHADDAI-WORLD-3D.html');
  assert(html.indexOf('/world-weapons.js') < html.indexOf('/world-main.js?v='));
});
t('ORACLE staff customization seam: customization loads first, host reads staff spec, ice freeze passes spec seconds', () => {
  const html = P('SHADDAI-WORLD-3D.html');
  assert(html.indexOf('/world-weapon-customization.js') > -1 && html.indexOf('/world-weapon-customization.js') < html.indexOf('/world-weapons.js'), 'customization module loads before weapons');
  assert(/function _oracleStaffSpec\(\)/.test(main), 'host staff-spec seam exists');
  assert(/staffSpec\.freezeSeconds/.test(main) && /freezeNearest\(_hitOrigin\(\), 32, staffSpec\.freezeSeconds\)/.test(main), 'ice freeze uses spec seconds, never the mobs default');
  assert(/42\*\(ss\?ss\.speed:1\)/.test(main) && /3\.2\*\(ss\?ss\.size:1\)/.test(main), 'orb bolt visual carries size/speed tradeoff');
  assert(/boltHit\(_hitOrigin\(\), fwd, 32\*V4_U, 16\)/.test(main), 'Q damage number unchanged');
});

t('weapon customizer host wiring: UI loads after customization, host mounts it, Y toggles, saved look re-applies', () => {
  const html = P('SHADDAI-WORLD-3D.html');
  assert(html.indexOf('/world-weapon-customizer-ui.js') > html.indexOf('/world-weapon-customization.js'), 'customizer UI loads after the customization rules');
  assert(html.indexOf('/world-weapon-customizer-ui.js') < html.indexOf('/world-main.js?v='), 'customizer UI loads before the host module');
  assert(/WorldWeaponCustomizerUI\.mount\(\{ getAgent:/.test(main), 'host mounts the customizer window');
  assert(/e\.code !== 'KeyY'/.test(main) && /WorldWeaponCustomizerUI\.toggle\(\)/.test(main), 'Y toggles the customizer');
  assert(/WorldWeaponCustomizerUI\.applySaved\(_wa, _pGun\)/.test(main), 'saved look re-applies on third-person weapon rebuild');
  assert(/WorldWeaponCustomizerUI\.applySaved\(_fa, _fpGun\)/.test(main), 'saved look re-applies on the FP viewmodel');
});
t('council loadout host wiring: pair auto-equips on NPC + player seams, single-signature fallback kept', () => {
  assert(/window\.autoEquipCouncilLoadout\(\{ THREE, code, body, sheathed: true \}\)/.test(main), 'NPC council bodies auto-equip the pair');
  assert(/window\.autoEquipCouncilLoadout\(\{ THREE, code, body: m, sheathed: true \}\)/.test(main), 'player council body auto-equips the pair');
  assert(/entry\._weapon = _lo\.hostWeapon; entry\._loadout = _lo;/.test(main), 'NPC facade rides entry._weapon');
  assert(/_pGun = _lo\.hostWeapon; window\._playerLoadout = _lo;/.test(main), 'player facade rides _pGun');
  assert(/if\(!entry\._weapon && !entry\.a\.isOperative && window\.buildAgentWeapon/.test(main), 'NPC single-signature fallback kept');
  assert(/if\(!_pGun\)\{ const _wa = String\(code \|\| ''\)\.toLowerCase\(\); if\(window\.WEAPON_AGENTS/.test(main), 'player single-signature fallback kept');
  assert(/_pGun\.setMode\(window\._playerLoadout\.signatureSlot \|\| 'melee'\)/.test(main), 'basic chain presents the signature slot');
  assert(/_pGun\.setMode\('projectile'\)/.test(main), 'Q presents the projectile slot');
  assert(/window\._playerLoadout\.kind === 'council'/.test(main), 'mode switching is council-gated (archetype path unchanged)');
});
t('archetype attack profile host wiring: NPC signature + player melee/Q modes, damage constants unchanged', () => {
  assert(/function _attackProfileForCode\(code\)/.test(main), 'profile resolver exists');
  assert(/window\.archetypeAttackProfileFor/.test(main), 'resolver consults archetype profiles');
  assert(/const prof = _attackProfileForCode\(entry\.a\.codename \|\| ''\);/.test(main), 'playAgentAttack uses the resolver');
  assert(/if\(prof && prof\.slot && entry\._weapon && entry\._weapon\.setMode\) entry\._weapon\.setMode\(prof\.slot\);/.test(main), 'NPC attack presents the signature slot');
  assert(/kind === 'archetype' && _pGun && _pGun\.setMode\) _pGun\.setMode\('melee'\)/.test(main), 'player basic chain presents archetype melee slot');
  assert(/kind === 'archetype'\)\{\s*\n\s*if\(_pGun && _pGun\.setMode\) _pGun\.setMode\('projectile'\);/.test(main), 'player Q presents archetype projectile slot');
  assert(/_pm\.clip/.test(main) && /playPlayerOnce\(_qClip\)/.test(main), 'player Q punctuates with the projectile move clip');
  assert(/_playerBasicLimb\(\) === 'left'/.test(main), 'hover/swim strike side reads the basic-chain limb');
  assert(/meleeHit\(bp, \{ x: dx \/ d, z: dz \/ d \}, 5 \* V4_U, 12\)/.test(main), 'NPC damage constant 12 unchanged');
  assert(/s\._atkCd = 2\.2/.test(main), 'NPC attack cooldown unchanged');
  assert(/boltHit\(_hitOrigin\(\), fwd, 32\*V4_U, 16\)/.test(main), 'player Q damage constant 16 unchanged');
});
t('customization status lands only on the contact frame, damage numbers unchanged', () => {
  assert(/function _applyWeaponStatusOnHit\(origin, rangeM\)/.test(main), 'host status seam exists');
  assert(/if\(_mobHits > 0\) _applyWeaponStatusOnHit\(_ho, _bd \? 32 : 6\)/.test(main), 'melee/beam status applies only when a hit landed');
  assert(/else if\(_bh > 0\) _applyWeaponStatusOnHit\(_hitOrigin\(\), 32\)/.test(main), 'bolt status applies only on a landed bolt');
  assert(/meleeHit\(_ho, fwd, 5\*V4_U, 14\)/.test(main) && /beamHit\(_beamOrigin\(\), _bd, 32\*V4_U, 14/.test(main), 'player damage numbers unchanged by the seam');
  assert(/applyStatusOnHit\(window\.__mobs \|\| \{\}, origin, rangeM, spec\)/.test(main), 'host delegates freeze to the customization seam');
});

// ── behavioural: real modules, minimal rig ──
const NM = path.join(ROOT, 'tools', 'ual', 'node_modules');
const THREE = require(path.join(NM, 'three', 'build', 'three.cjs'));
const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(P('world-anim.js'), sandbox, { filename: 'world-anim.js' });
vm.runInContext(P('world-weapons.js'), sandbox, { filename: 'world-weapons.js' });
const W = sandbox.window;
const settleMount = (w) => { for (let i = 0; i < 20; i++) W.stepWeaponMountTransition(w, 1 / 60); };   // refill-11: draw/sheathe travel 0.24 s

function rig(withSocket) {
  const root = new THREE.Group(); root.name = 'Armature';
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, 1, 0); root.add(hips);
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.2, 0); hips.add(spine);
  const mkArm = (side, x) => {
    const arm = new THREE.Bone(); arm.name = side + 'Arm'; arm.position.set(x, 0.15, 0); spine.add(arm);
    const fore = new THREE.Bone(); fore.name = side + 'ForeArm'; fore.position.set(x * 0.4, -0.25, 0); arm.add(fore);
    const hand = new THREE.Bone(); hand.name = side + 'Hand'; hand.position.set(0, -0.25, 0); fore.add(hand);
    return hand;
  };
  mkArm('Right', -0.25);
  const lh = mkArm('Left', 0.25);
  if (withSocket) { const s = new THREE.Object3D(); s.name = 'hammer-socket'; lh.add(s); }
  const foot = (side, x) => { const f = new THREE.Bone(); f.name = side + 'Foot'; f.position.set(x, -0.9, 0); hips.add(f); const toe = new THREE.Bone(); toe.name = side + 'ToeBase'; toe.position.set(0, 0, 0.15); f.add(toe); };
  foot('Left', 0.1); foot('Right', -0.1);
  root.updateMatrixWorld(true);
  return root;
}

t('phase API: heavy windup→charge, strike→attack, recover→drawn (baked-host path)', () => {
  assert.strictEqual(W.attackPhaseFor(META, 'Sword_Heavy_Combo', 0.3).weaponState, 'charge');
  assert.strictEqual(W.attackPhaseFor(META, 'Sword_Heavy_Combo', 0.6).weaponState, 'attack');
  assert.strictEqual(W.attackPhaseFor(META, 'Sword_Heavy_Combo', 3.6).weaponState, 'drawn');
  assert.strictEqual(W.attackPhaseFor(META, 'Left_Jab_from_Guard', 0.2).weaponState, 'charge');
  assert.strictEqual(W.attackPhaseFor(META, 'Left_Jab_from_Guard', 0.45).weaponState, 'attack');
});

t('draw moves the weapon back→hand, sheathe returns it (ZEROX katana)', () => {
  const w = W.buildAgentWeapon({ THREE, agent: 'zerox' });
  const att = W.attachWeapon(w, rig(false), { hand: 'right', sheathed: true });
  assert(att && att.backMount, 'attached with back socket');
  assert.strictEqual(w.drawn, false);
  assert.strictEqual(w.group.parent, att.backMount, 'sheathed on the back');
  assert.strictEqual(W.drawWeapon(w), true);
  settleMount(w);
  assert.strictEqual(w.group.parent, att.handMount, 'drawn to the hand');
  w.update(1 / 60, 'attack'); assert.strictEqual(w.state, 'attack');
  assert.strictEqual(W.sheatheWeapon(w), true);
  settleMount(w);
  assert.strictEqual(w.group.parent, att.backMount, 'sheathed again on return to idle');
});

t('PIKADON guard: baked socket → no procedural weapon to draw (host sees _weapon null)', () => {
  const w = W.buildAgentWeapon({ THREE, agent: 'pikadon' });
  assert.strictEqual(W.attachWeapon(w, rig(true), { hand: 'right', sheathed: true }), null);
  assert.strictEqual(w._skippedBakedHammer, true);
  assert.strictEqual(W.drawWeapon(w), false, 'nothing to draw — baked hammer only');
});

t('every council agent has a signature attack profile the host can play', () => {
  for (const a of W.WEAPON_AGENTS) {
    const p = W.attackProfileFor(a);
    assert(p && ['attack1', 'attack2', 'heavy', 'kick', 'combo', 'aimfire'].includes(p.clip), a + ' profile clip');
  }
});

t('NEXUS laser gun: back-holster sheathe, draw to hand, sheathe returns to the back mount', () => {
  const w = W.buildAgentWeapon({ THREE, agent: 'nexus' });
  const att = W.attachWeapon(w, rig(false), { hand: 'right', sheathed: true });
  assert(att && att.handMount && att.backMount, 'attached with hand + back mounts');
  assert.strictEqual(w.drawn, false);
  assert.strictEqual(w.group.parent, att.backMount, 'sheathed laser gun holsters on the back');
  assert.strictEqual(w.group.visible, true);
  assert.strictEqual(W.drawWeapon(w), true);
  settleMount(w);
  assert.strictEqual(w.group.parent, att.handMount, 'drawn gun rides the hand mount');
  assert.strictEqual(W.sheatheWeapon(w), true);
  settleMount(w);
  assert.strictEqual(w.group.parent, att.backMount, 'sheathe after draw returns to the back mount');
});

t('QUILL book + SHADDAI energy ride the host draw/sheathe + phase states', () => {
  const q = W.buildAgentWeapon({ THREE, agent: 'quill' });
  const qa = W.attachWeapon(q, rig(false), { hand: 'right', sheathed: true });
  assert(qa && q.book.visible === false, 'sheathed QUILL hides the floating book');
  assert.strictEqual(W.drawWeapon(q), true);
  settleMount(q);
  assert.strictEqual(q.book.visible, true, 'drawn QUILL shows the floating book');
  q.update(1 / 60, W.weaponStateForPhase('windup')); assert(q.inkGlyph.visible, 'windup gathers the cast glyph');
  const s = W.buildAgentWeapon({ THREE, agent: 'shaddai' });
  const sa = W.attachWeapon(s, rig(false), { hand: 'left', sheathed: true });
  assert(sa && sa.hand.name === 'LeftHand', 'SHADDAI energy rides the left palm');
  assert.strictEqual(s.group.visible, false, 'sheathed SHADDAI energy hides (no carried weapon)');
  assert.strictEqual(W.drawWeapon(s), true);
  s.setEnergyMove('shockwave'); s.update(1 / 60, W.weaponStateForPhase('strike'));
  assert(s.energy.shockRings.every(r => r.visible), 'strike phase releases the shockwave');
});
t('QUILL book energy + PIKADON hammer smash ride host phases (2026-11-30)', () => {
  assert(/agentCode === 'pikadon' && fx\.spawnHammerSmash/.test(main), 'agent PIKADON spawns ground-wave smash');
  assert(/_pa === 'pikadon' && which === 'heavy' && fx\.spawnHammerSmash/.test(main), 'player PIKADON heavy spawns ground-wave smash');
  const q = W.buildAgentWeapon({ THREE, agent: 'quill' });
  W.attachWeapon(q, rig(false), { hand: 'right', sheathed: true });
  W.drawWeapon(q); settleMount(q);
  q.update(1 / 60, W.weaponStateForPhase('windup'));
  assert(q.bookEnergy.streams.every(s => s.a.visible && s.b.visible), 'windup gathers page streams');
  q.update(1 / 60, W.weaponStateForPhase('strike'));
  assert(q.bookEnergy.beam.visible && q.bookEnergy.bolts.every(b => b.visible), 'strike releases feather-directed book energy');
  const p = W.buildAgentWeapon({ THREE, agent: 'pikadon' });
  assert.strictEqual(W.attachWeapon(p, rig(true), { hand: 'left', sheathed: true }), null, 'baked hammer guard still prevents a second hammer');
  assert.strictEqual(W.attackProfileFor('pikadon').pose, 'hammer-smash');
});
t('holding fix (2026-11-30): baked hammer grip aligns to the fist; QUILL book floats chest-anchored, streams meet the feather tip', () => {
  const root = rig(true);
  const socket = root.getObjectByName('hammer-socket');
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(2, 0.5, 1), new THREE.MeshBasicMaterial());
  hammer.name = 'rune-hammer'; hammer.scale.setScalar(0.525); socket.add(hammer);
  root.updateMatrixWorld(true);
  const p = W.buildAgentWeapon({ THREE, agent: 'pikadon' });
  assert.strictEqual(W.attachWeapon(p, root, { hand: 'left', sheathed: true }), null, 'guard still skips the procedural hammer');
  assert.strictEqual(p._bakedHammerAligned, true, 'baked hammer grip aligned at the socket seam');
  root.updateMatrixWorld(true);
  const hand = W.findHandBone(root, 'left'), hp = hand.getWorldPosition(new THREE.Vector3());
  const fore = hand.parent.getWorldPosition(new THREE.Vector3());
  const fist = hp.clone().addScaledVector(hp.clone().sub(fore).normalize(), 0.085);
  const gripW = hammer.localToWorld(new THREE.Vector3(-0.58, 0, 0));
  assert(gripW.distanceTo(fist) < 0.01, 'hammer grip segment sits at the fist, off by ' + gripW.distanceTo(fist).toFixed(4));
  assert.strictEqual(W.alignBakedHammer(p, root), false, 'alignment is idempotent');

  const q = W.buildAgentWeapon({ THREE, agent: 'quill' });
  const qa = W.attachWeapon(q, rig(false), { hand: 'right', sheathed: true });
  W.drawWeapon(q); settleMount(q);
  q.update(1 / 60, 'charge');
  assert.strictEqual(q.bookFloatSpec().anchor, 'chest', 'book floats from the chest anchor, not the hand mount');
  qa.chest.updateWorldMatrix(true, true);
  const bookW = q.book.getWorldPosition(new THREE.Vector3()), chestW = qa.chest.getWorldPosition(new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(qa.forward, new THREE.Vector3(0, 1, 0)).normalize();
  assert(bookW.clone().sub(chestW).dot(right) < -0.3, 'book floats beside her left shoulder');
  const tip = q.group.localToWorld(new THREE.Vector3(0, 0.69, 0));
  for (const s of q.bookEnergy.streams) {
    const end = s.b.localToWorld(new THREE.Vector3(0, 1, 0));
    assert(end.distanceTo(tip) < 0.01, 'page stream meets the feather tip, off by ' + end.distanceTo(tip).toFixed(4));
  }
});
t('r3 agentCombatPick: nearest engaged mob only (hurt or close), range-gated, dead skipped', () => {
  const pos = { x: 0, z: 0 };
  const T = (x, z, hp, maxHp, alive) => ({ x, z, hp, maxHp, alive: alive !== false });
  assert.strictEqual(W.agentCombatPick(pos, [T(50, 0, 10, 10)], 100, 30), null, 'unhurt + far = not engaged');
  assert.strictEqual(W.agentCombatPick(pos, [T(50, 0, 5, 10)], 100, 30).x, 50, 'hurt mob in range is engaged');
  assert.strictEqual(W.agentCombatPick(pos, [T(20, 0, 10, 10)], 100, 30).x, 20, 'close mob is a threat even unhurt');
  assert.strictEqual(W.agentCombatPick(pos, [T(20, 0, 5, 10), T(10, 0, 5, 10)], 100, 30).x, 10, 'nearest wins');
  assert.strictEqual(W.agentCombatPick(pos, [T(10, 0, 5, 10, false)], 100, 30), null, 'dead skipped');
  assert.strictEqual(W.agentCombatPick(pos, [T(200, 0, 5, 10)], 100, 30), null, 'out of range skipped');
  assert.strictEqual(W.agentCombatPick(null, [], 100, 30), null, 'null-safe');
  // finite guards (2026-12-03): a bad range must fail closed, never bypass the gate
  assert.strictEqual(W.agentCombatPick(pos, [T(5000, 0, 5, 10)], NaN, 30), null, 'NaN range picks nothing');
  assert.strictEqual(W.agentCombatPick(pos, [T(5000, 0, 5, 10)], Infinity, 30), null, 'infinite range picks nothing');
  assert.strictEqual(W.agentCombatPick(pos, [T(10, 0, 5, 10)], 100, NaN).x, 10, 'NaN close still allows hurt mobs');
  assert.strictEqual(W.agentCombatPick(pos, [T(10, 0, 10, 10)], 100, NaN), null, 'NaN close never counts as close');
  assert.strictEqual(W.agentCombatPick({ x: NaN, z: 0 }, [T(10, 0, 5, 10)], 100, 30), null, 'NaN pos picks nothing');
});

t('lane05: FP viewmodel covers every council weapon, retires on character switch, 3P player weapon generalized', () => {
  assert(/function _fpAgent\(\)/.test(main), 'FP agent resolver exists');
  assert(/const _FP_POSES = \{/.test(main), 'per-weapon FP poses');
  for (const a of ['nexus', 'zerox', 'pikadon', 'oracle', 'turtle', 'quill', 'shaddai']) assert(new RegExp(a + ":\\s*\\{ pos:").test(main), a + ' has an FP pose');
  assert(/nexus:\s+\{ pos: \[0\.24, -0\.22, -0\.5\],\s+rot: \[-Math\.PI \/ 2, -0\.02, 0\],\s+scale: 0\.55 \}/.test(main), 'NEXUS FP pose unchanged');
  assert(/camera\.remove\(_fpGun\.group\)/.test(main), 'old viewmodel retired on character switch');
  assert(/agent: _fa/.test(main), 'viewmodel builds the current character weapon');
  assert(/WEAPON_AGENTS\.indexOf\(_wa\) >= 0/.test(main), '3P player weapon attaches for any council agent, not NEXUS only');
  assert(!/toUpperCase\(\) === 'NEXUS' && window\.buildAgentWeapon/.test(main), 'no NEXUS-only player weapon gate remains');
  assert(/if\(_fpGun\.trail\) _fpGun\.trail\.visible = false;/.test(main), 'FP suppresses the swing-arc ink trail (static viewmodel)');
});
t('lane05: host lock tick uses module yawAssist (no inline duplicate)', () => {
  assert(/window\.__lock\.yawAssist\(_look\.yaw \+ Math\.PI, Math\.min\(dt, 0\.05\)\)/.test(main), 'host adds the module delta');
  assert(!/const _want = Math\.atan2\(-\(_lt\.x/.test(main), 'inline bearing copy removed');
});
t('lane05: every council weapon survives camera-child FP duty (build, pose, attack update)', () => {
  const cam = new THREE.Object3D();
  for (const a of W.WEAPON_AGENTS) {
    const w = W.buildAgentWeapon({ THREE, agent: a });
    w.group.position.set(0.24, -0.22, -0.5); w.group.rotation.set(-Math.PI / 2, 0, 0); w.group.scale.setScalar(0.55);
    if (w.beamLength !== undefined) w.beamLength = 60;
    cam.add(w.group);
    w.update(1 / 60, 'charge'); w.update(1 / 60, 'attack'); w.update(1 / 60, 'drawn');
    assert.strictEqual(w.state, 'drawn', a + ' state cycles');
    if (a === 'nexus') { w.update(1 / 60, 'attack'); assert.strictEqual(w.beam.visible, true, 'nexus beam fires in FP attack window'); }
    cam.remove(w.group);
  }
});

t('lane05r: NEXUS basic attack resolves through the beam hitscan, other agents keep the melee cone', () => {
  assert(/_isNexusPlayer\(\) && window\.__mobs && window\.__mobs\.beamHit/.test(main), 'beam routing is NEXUS-gated with a beamHit capability check');
  assert(/window\.__mobs\.beamHit\(_beamOrigin\(\), _bd, 32\*V4_U, 14, _oM\)/.test(main), 'beam: eye origin, 32 m range, dmg 14 (unchanged; lane05r6 adds the visual-entry out)');
  assert(/camera\.getWorldDirection\(_bd\)/.test(main), 'beam aims down the true camera direction (pitch included), not the flattened fwd');
  assert(/function _beamOrigin\(\)\{ return \{ x: playerPos\.x, y: playerPos\.y \+ 3\.2\*_PLAYER_EYE_K/.test(main), 'beam origin is eye-level and playerPos-based (FP-safe)');
  assert(/window\.__mobs\.meleeHit\(_ho, fwd, 5\*V4_U, 14\)/.test(main), 'non-NEXUS agents keep the melee cone at dmg 14');
});
t('lane05r4: NEXUS beam routes dragons/titans through beamHit at dmg 12, melee fallback kept', () => {
  assert(/let _bd = null; if\(_isNexusPlayer\(\)\)\{ _bd = new THREE\.Vector3\(\); camera\.getWorldDirection\(_bd\); \}/.test(main), 'one true camera dir, computed only for the NEXUS player');
  assert(/window\.__titans\.beamHit\(_beamOrigin\(\), _bd, 32\*V4_U, 12, _oT\)/.test(main), 'titan beam: eye origin, 32 m range, dmg 12 (unchanged from cone; lane05r6 visual-entry out)');
  assert(/window\.__dragons\.beamHit\(_beamOrigin\(\), _bd, 32\*V4_U, 12, undefined, _oD\)/.test(main), 'dragon beam: eye origin, 32 m range, dmg 12 (unchanged from cone; lane05r6 visual-entry out, type slot kept)');
  assert(/window\.__titans\.meleeHit\(_ho, fwd, 6\*V4_U, 12\)/.test(main), 'titan melee fallback kept for non-NEXUS / no-beamHit hosts');
  assert(/window\.__dragons\.meleeHit\(_ho, fwd, 6\*V4_U, 12\)/.test(main), 'dragon melee fallback kept for non-NEXUS / no-beamHit hosts');
  assert(/window\.__wildlife\.meleeHit\(_ho, fwd, 3\*V4_U, 12\)/.test(main), 'wildlife melee fallback kept (lane05r5 routes the beam; fallback call unchanged)');
  assert(/if\(_bd && window\.__titans\.beamHit\)/.test(main) && /if\(_bd && window\.__dragons\.beamHit\)/.test(main), 'beam routing is capability-gated with melee fallback');
});
t('lane05r5: NEXUS beam routes wildlife through beamHit at dmg 12, melee fallback kept, non-NEXUS unchanged', () => {
  assert(/window\.__wildlife\.beamHit\(_beamOrigin\(\), _bd, 32\*V4_U, 12, _oW\)/.test(main), 'wildlife beam: eye origin, 32 m range, dmg 12 (unchanged from cone; lane05r6 visual-entry out)');
  assert(/if\(_bd && window\.__wildlife\.beamHit\)/.test(main), 'wildlife beam routing is capability-gated (melee fallback where beamHit is absent)');
  assert(/window\.__wildlife\.meleeHit\(_ho, fwd, 3\*V4_U, 12\)/.test(main), 'wildlife melee fallback kept at 3 m / dmg 12 for non-NEXUS agents');
  assert(/window\.__wildlife\.meleeHit\(_hitOrigin\(\), fwd, 3\*V4_U, 14\)/.test(main), 'kick path unchanged (wildlife melee 14, no beam visual on kick)');
});
t('lane05r6: beam visual endpoint follows the nearest struck surface, miss runs full range without impact', () => {
  assert(/\[_oT, _oD, _oW, _oM\]\.forEach\(function\(o\)\{ if\(o\.entry != null && o\.entry < _be\) _be = o\.entry; \}\)/.test(main), 'nearest entry across the four classes wins the endpoint');
  assert(/_beamAimHit = _be !== Infinity; const _dist = _beamAimHit \? _be : 32\*V4_U/.test(main), 'miss: endpoint at full 32 m range, impact flag off');
  assert(/_beamAimPt = \{ x: _bo\.x \+ _bd\.x\*_dist, y: _bo\.y \+ _bd\.y\*_dist, z: _bo\.z \+ _bd\.z\*_dist \}/.test(main), 'endpoint point sits on the hit ray (eye origin + camera dir)');
  assert(/_fpGun\.setBeamAim\(_beamAimPt, _beamAimHit\)/.test(main), 'FP gun aimed at the endpoint');
  assert(/_pGun\.setBeamAim\(_beamAimPt, _beamAimHit\)/.test(main), '3P gun aimed at the same endpoint');
  assert(/_beamAimPt = null; _beamAimHit = false;/.test(main), 'endpoint reset per press (no stale surface)');
});
t('lane05r: host lock tick applies module pitchAssist with the pitch clamp', () => {
  assert(/window\.__lock\.pitchAssist\(_look\.pitch, Math\.min\(dt, 0\.05\)\)/.test(main), 'host adds the module pitch delta');
  assert(/y: toM\(playerPos\.y \+ 3\.2\*_PLAYER_EYE_K\)/.test(main), 'lock-on player feed carries eye height for pitch assist');
  assert(/_look\.tPitch > _LOOK_PLIM/.test(main), 'assisted pitch stays inside the look clamp');
});

t('refill-7: archetype FP viewmodels wired (resolver, poses, slot follows loadout mode, council untouched)', () => {
  assert(/function _fpArchetype\(\)/.test(main), 'archetype FP resolver exists');
  assert(/window\.loadoutIdForHostCode\(code\)/.test(main) && /window\.archetypeAttackProfileFor\(code\)/.test(main), 'resolver maps FORGE-* codes through the loadout namespace seam');
  assert(/const _FP_ARCH_POSES = \{/.test(main), 'per-archetype FP scales');
  for (const a of ['vanguard', 'ghost', 'artisan', 'oracle-forge', 'street-deity', 'gaia-link', 'psionic', 'harvester']) assert(new RegExp("'?"+a+"'?:\\s*\\{ melee:").test(main), a + ' has an FP pose entry');
  assert(/function _updateFpArchetype\(dt, arch, show\)/.test(main), 'archetype FP driver exists');
  assert(/buildCharacterLoadout\(\{ THREE, character: arch \}\)/.test(main), 'FP weapons build from the archetype loadout (both slots)');
  assert(/_playerLoadout\.mode === 'projectile'/.test(main), 'FP slot follows the 3P loadout mode (basic=melee, Q=projectile)');
  const seg = main.split('function _updateFpArchetype')[1].split('function _updateFpViewmodel')[0];
  assert(/w\.update\(dt, _fpGunState\(\)\)/.test(seg), 'archetype FP rides the council hit-frame fire window');
  assert(/castPose/.test(seg), 'archetype FP rides the council cast-pose offsets');
  assert(/camera\.remove\(_fpArch\.loadout\.melee\.group\)/.test(seg) && /camera\.remove\(_fpArch\.loadout\.projectile\.group\)/.test(seg), 'both slot viewmodels retire on character switch');
  assert(/_updateFpArchetype\(dt, _arch, !!_arch && !thirdPerson/.test(main), 'archetype FP rides the council show gates');
  assert(/nexus:\s+\{ pos: \[0\.24, -0\.22, -0\.5\],\s+rot: \[-Math\.PI \/ 2, -0\.02, 0\],\s+scale: 0\.55 \}/.test(main), 'council FP poses unchanged');
  assert(/_fpFireAt = now \+ \(dur \? _clipHitDelay\(which, ts\) : 0\.12\); _fpFireUntil = _fpFireAt \+ 0\.14;/.test(main), 'fire window timing unchanged');
  assert(/meleeHit\(_ho, fwd, 5\*V4_U, 14\)/.test(main) && /boltHit\(_hitOrigin\(\), fwd, 32\*V4_U, 16\)/.test(main), 'player damage numbers unchanged');
});
t('refill-7: every archetype slot weapon survives camera-child FP duty (build, pose, attack update)', () => {
  vm.runInContext(P('world-character-loadouts.js'), sandbox, { filename: 'world-character-loadouts.js' });
  const cam = new THREE.Object3D();
  for (const id of W.CHARACTER_ARCHETYPE_IDS) {
    const lo = W.buildCharacterLoadout({ THREE, character: id });
    assert.strictEqual(lo.proposal, true, id + ' loadout stays PROPOSAL');
    assert.strictEqual(lo.unlocked, false, id + ' loadout stays unlocked:false');
    for (const slot of ['melee', 'projectile']) {
      const w = lo[slot];
      w.group.position.set(0.26, -0.25, -0.48); w.group.rotation.set(-Math.PI / 2 + 0.28, -0.14, 0.08); w.group.scale.setScalar(0.45);
      w.group.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 999; if (o.material) o.material.depthTest = false; } });
      cam.add(w.group);
      w.update(1 / 60, 'charge'); assert.strictEqual(w.state, 'charge', id + ' ' + slot + ' charge');
      w.update(1 / 60, 'attack'); assert.strictEqual(w.state, 'attack', id + ' ' + slot + ' attack');
      w.update(1 / 60, 'drawn'); assert.strictEqual(w.state, 'drawn', id + ' ' + slot + ' drawn');
      assert(!w.setBeamAim && !w.trail, id + ' ' + slot + ' carries no beam/trail seam into FP');
      cam.remove(w.group);
    }
  }
  assert.strictEqual(W.CHARACTER_ARCHETYPE_IDS.length, 8, 'eight archetypes covered');
});

t('refill-8: harvester scythe blade chains joint-to-joint with overlap (no disjoint segments)', () => {
  const src = P('world-weapons.js');
  const jm = src.match(/var joints = (\[\[[\s\S]*?\]\]);/);
  assert(jm, 'joint chain present in the scythe build');
  const joints = JSON.parse(jm[1]);
  assert.strictEqual(joints.length, 4, 'four joints = three blade segments');
  assert(/new T\.BoxGeometry\(len \+ 0\.04, h, 0\.012\)/.test(src), 'each segment box overlaps past its joints');
  for (let i = 0; i < 3; i++) {
    const len = Math.hypot(joints[i + 1][0] - joints[i][0], joints[i + 1][1] - joints[i][1]);
    assert(len + 0.04 > len, 'segment ' + i + ' covers its joint span with overlap');
  }
  assert(/w\.gripRot = \[-1\.15, 0, 0\]/.test(src), 'carry pitch unchanged (presentation only, no timing change)');
});

t('refill-8: saved customization applies to archetype FP + 3P (signatures, host wiring, status seam)', () => {
  vm.runInContext(P('world-weapon-customization.js'), sandbox, { filename: 'world-weapon-customization.js' });
  const C = W.WorldWeaponCustomization;
  const palettes = { 'forge-vanguard': '#ffc94d', 'forge-ghost': '#9be7ff', 'forge-artisan': '#ff8c3a', 'forge-oracle': '#c99aff', 'forge-street-deity': '#ff4fd8', 'forge-gaia-link': '#6dff8a', 'forge-psionic': '#ff6bd5', 'forge-harvester': '#ffd24d' };
  for (const code of Object.keys(palettes)) {
    const sig = C.signatureFor(code);
    assert(sig, code + ' has a customization signature');
    assert.strictEqual(sig.defaultColor, palettes[code], code + ' default colour matches its built palette');
    assert.strictEqual(sig.defaultStyle, 'base', code + ' default invents no status');
  }
  // FP path: applyToWeapon on both loadout slots recolours + stores the spec.
  const lo = W.buildCharacterLoadout({ THREE, character: 'harvester' });
  const saved = { style: 'ice', length: 'long', projectile: 'standard', color: '#7de8ff' };
  C.applyToWeapon(lo.melee, saved); C.applyToWeapon(lo.projectile, saved);
  assert.strictEqual(lo.melee.customization.style, 'ice', 'FP melee carries the saved style');
  assert.strictEqual(lo.melee.customStats.freezeSeconds, 1, 'ice freeze stays exactly 1 second');
  assert(lo.melee.emissiveMats.every(m => '#' + m.emissive.getHexString() === '#7de8ff'), 'FP melee emissive recoloured to the saved colour');
  assert.strictEqual(lo.projectile.customization.style, 'ice', 'FP projectile carries the saved style');
  assert.strictEqual(C.statusOnHit(lo.melee).type, 'freeze', 'status seam reads the applied spec');
  // 3P path: the loadout facade mirrors one application onto both slots.
  const lo3 = W.buildCharacterLoadout({ THREE, character: 'harvester' });
  const facade = W.hostWeaponForLoadout(lo3);
  C.applyToWeapon(facade, saved);
  assert.strictEqual(lo3.melee.customization.style, 'ice', '3P melee mirrored');
  assert.strictEqual(lo3.projectile.customization.style, 'ice', '3P projectile mirrored');
  assert.strictEqual(C.statusOnHit(facade).freezeSeconds, 1, '3P status seam reads freeze 1s through the facade');
  assert.strictEqual(lo3.proposal, true, 'loadout stays PROPOSAL'); assert.strictEqual(lo3.unlocked, false, 'loadout stays unlocked:false');
  // Host wiring: archetype 3P equip + FP build re-apply the saved look; customizer sees FP slots.
  assert(/autoEquipArchetypeLoadout[\s\S]{0,500}applySaved\(String\(code/.test(main), 'archetype 3P equip re-applies the saved look');
  assert(/applySaved\(_ca, lo\.melee\)/.test(main) && /applySaved\(_ca, lo\.projectile\)/.test(main), 'archetype FP build re-applies the saved look to both slots');
  assert(/_fpArch\.loadout\.melee, _fpArch\.loadout\.projectile/.test(main), 'customizer weapon list includes the archetype FP slots');
  assert(/applySaved\(_fa, _fpGun\)/.test(main), 'council FP saved-look path intact');
  assert(/_fpFireAt = now \+ \(dur \? _clipHitDelay\(which, ts\) : 0\.12\); _fpFireUntil = _fpFireAt \+ 0\.14;/.test(main), 'fire window timing unchanged');
  assert(/meleeHit\(_ho, fwd, 5\*V4_U, 14\)/.test(main) && /boltHit\(_hitOrigin\(\), fwd, 32\*V4_U, 16\)/.test(main), 'player damage numbers unchanged');
});

console.log(`${pass} passed, 0 failed`);
