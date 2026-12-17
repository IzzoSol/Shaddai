'use strict';
// tools/tests/world-character-loadouts.test.cjs — melee + projectile + moveset for all 15.
// Run: node tools/tests/world-character-loadouts.test.cjs < /dev/null
const path = require('path'), fs = require('fs'), assert = require('assert');
const T = require('./_three.cjs');
global.window = {};
require(path.join(__dirname, '..', '..', 'public', 'world-weapon-customization.js'));
require(path.join(__dirname, '..', '..', 'public', 'world-weapons.js'));
require(path.join(__dirname, '..', '..', 'public', 'world-character-loadouts.js'));

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 4).join('\n       ')); } };
const IDS = ['shaddai', 'zerox', 'oracle', 'nexus', 'turtle', 'quill', 'pikadon', 'vanguard', 'ghost', 'artisan', 'oracle-forge', 'street-deity', 'gaia-link', 'psionic', 'harvester'];
const tris = (g) => { let n = 0; g.traverse(o => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); }); return n; };
const settleLo = (lo) => { for (let i = 0; i < 20; i++) lo.update(1 / 60, 'idle'); };   // refill-11: draw/sheathe travel 0.24 s; settle both slots before asserting placement
function forbiddenKeys(v, trail, out) {
  trail = trail || ''; out = out || [];
  if (!v || typeof v !== 'object') return out;
  Object.keys(v).forEach(k => {
    if (/damage|hitpoints|cooldown|price|sparks|cost/i.test(k)) out.push(trail + k);
    forbiddenKeys(v[k], trail + k + '.', out);
  });
  return out;
}
function fakeRig(withHammerSocket) {
  const root = new T.Object3D(); root.name = 'root';
  const bone = (name, x, y, z, parent) => { const b = new T.Bone(); b.name = name; b.position.set(x, y, z); (parent || root).add(b); return b; };
  const hips = bone('Hips', 0, 1, 0);
  const spine = bone('Spine', 0, 0.25, 0, hips);
  bone('Chest', 0, 0.25, 0, spine);
  const rFore = bone('RightForeArm', -0.35, 1.35, 0); bone('RightHand', -0.25, 0, 0, rFore);
  const lFore = bone('LeftForeArm', 0.35, 1.35, 0); const lHand = bone('LeftHand', 0.25, 0, 0, lFore);
  if (withHammerSocket) { const s = new T.Object3D(); s.name = 'hammer-socket'; lHand.add(s); }
  const lf = bone('LeftFoot', 0.15, 0, 0); bone('LeftToeBase', 0, 0, 0.2, lf);
  const rf = bone('RightFoot', -0.15, 0, 0); bone('RightToeBase', 0, 0, 0.2, rf);
  root.updateMatrixWorld(true);
  return root;
}

test('canonical roster: exactly the 15 realm characters', () => {
  assert.deepStrictEqual(window.CHARACTER_LOADOUT_IDS.slice().sort(), IDS.slice().sort());
  assert.strictEqual(window.CHARACTER_LOADOUT_IDS.length, 15);
  assert.strictEqual(window.characterLoadoutFor('nobody'), null);
});

test('every character has distinct melee + projectile specs and a named moveset', () => {
  IDS.forEach(id => {
    const l = window.characterLoadoutFor(id);
    assert(l && l.melee && l.projectile, id + ' loadout');
    assert(l.melee.id && l.projectile.id && l.melee.id !== l.projectile.id, id + ' distinct weapon ids');
    assert(l.melee.name && l.projectile.name && l.melee.name !== l.projectile.name, id + ' distinct weapon names');
    assert(['left', 'right'].includes(l.melee.hand) && ['left', 'right'].includes(l.projectile.hand), id + ' hands');
    assert(l.moves.length >= 5, id + ' moves >= 5');
    const slots = new Set(l.moves.map(m => m.slot));
    ['melee', 'projectile', 'mobility', 'guard'].forEach(s => assert(slots.has(s), id + ' missing slot ' + s));
    const ids = new Set();
    l.moves.forEach(m => {
      assert(m.id && m.name && m.pose && m.weaponState, id + ' move fields ' + JSON.stringify(m));
      assert(!ids.has(m.id), id + ' duplicate move ' + m.id); ids.add(m.id);
      assert(window.CHARACTER_LOADOUT_CLIPS.includes(m.clip), id + ' clip exists on GLBs: ' + m.clip);
      assert.strictEqual(m.numbers, 'PROPOSAL', id + ' move numbers stay PROPOSAL');
    });
    assert.deepStrictEqual(forbiddenKeys(l), [], id + ' no combat/economy numbers in spec');
  });
});

test('animation deep pass: every move reads on the weapon hand with phase reads', () => {
  const audit = window.characterAnimationAudit();
  assert.strictEqual(audit.characters, 15, 'audit characters');
  assert.strictEqual(audit.moves, 75, 'audit moves');
  assert.strictEqual(audit.phaseReads, 75, 'every move has windup/strike/recover reads');
  assert.deepStrictEqual(audit.handMismatches, [], 'no quiet-hand strikes');
  assert.deepStrictEqual(audit.legCasts, [], 'no leg-clip projectile casts');
  assert.strictEqual(audit.pikadonClean, true, 'PIKADON stays clean');
  IDS.forEach(id => {
    window.characterMovesetFor(id).forEach(m => {
      assert(m.animation && m.animation.handMatch === true, id + ' hand match ' + m.id);
      assert(m.animation.phases.windup.weaponState && m.animation.phases.strike.weaponState && m.animation.phases.recover.weaponState, id + ' phase states ' + m.id);
      assert(m.animation.transition.fadeIn === 'capped-before-first-contact', id + ' transition ' + m.id);
      if (m.slot === 'projectile') assert(!['attack2', 'kick'].includes(m.clip), id + ' projectile uses a hand read ' + m.id);
    });
  });
  assert.deepStrictEqual(window.characterMovesetFor('pikadon').map(m => m.clip), ['heavy', 'heavy', 'combo', 'roll', 'block'], 'PIKADON hammer reads stay on the clean heavy profile');
  assert(window.characterMoveAnimationFor('pikadon', 'judgment-slam').poseGuard.includes('single-baked-hammer'), 'PIKADON single hammer guard');
});

test('council signatures follow Israel rulings', () => {
  assert.strictEqual(window.characterLoadoutFor('zerox').melee.agent, 'zerox');
  assert.strictEqual(window.characterLoadoutFor('oracle').projectile.agent, 'oracle');
  assert.strictEqual(window.characterLoadoutFor('nexus').projectile.agent, 'nexus');
  assert.strictEqual(window.characterLoadoutFor('turtle').melee.agent, 'turtle');
  assert.strictEqual(window.characterLoadoutFor('quill').melee.agent, 'quill');
  assert.strictEqual(window.characterLoadoutFor('quill').projectile.agent, 'quill');
  assert.strictEqual(window.characterLoadoutFor('quill').projectile.sharedWithMelee, true);
  assert.strictEqual(window.characterLoadoutFor('shaddai').melee.agent, 'shaddai');
  assert.strictEqual(window.characterLoadoutFor('shaddai').projectile.agent, 'shaddai');
  assert.strictEqual(window.characterLoadoutFor('shaddai').projectile.sharedWithMelee, true);
  const quill = window.buildCharacterLoadout({ THREE: T, character: 'quill' });
  assert.strictEqual(quill.sharedWeapon, true);
  assert(quill.melee.book && quill.melee.inkGlyph, 'QUILL builds on the floating book + feather set');
  const shaddai = window.buildCharacterLoadout({ THREE: T, character: 'shaddai' });
  assert.strictEqual(shaddai.sharedWeapon, true);
  assert(shaddai.melee.energy && shaddai.melee.energyMoves.length === 3, 'SHADDAI builds on energy blast/shockwave/burst set');
  assert.strictEqual(window.characterLoadoutFor('pikadon').melee.bakedGuard, true);
});

test('archetypes stay PROPOSAL with gating unchanged', () => {
  IDS.slice(7).forEach(id => {
    const spec = window.characterLoadoutFor(id);
    assert.strictEqual(spec.proposal, true, id + ' proposal spec');
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    assert.strictEqual(l.proposal, true, id + ' proposal loadout');
    assert.strictEqual(l.unlocked, false, id + ' locked');
    [l.melee, l.projectile].forEach(w => {
      if (w.proposal != null) assert.strictEqual(w.proposal, true, id + ' weapon proposal ' + w.loadoutId);
      if (w.unlocked != null) assert.strictEqual(w.unlocked, false, id + ' weapon locked ' + w.loadoutId);
    });
  });
});

test('all 15 loadouts build detailed weapons with grips inside handles', () => {
  IDS.forEach(id => {
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    [l.melee, l.projectile].forEach(w => {
      assert(w.group && w.group.isGroup && w.grip && typeof w.update === 'function', id + ' weapon shape ' + w.loadoutId);
      assert(w.handleBox && !w.handleBox.isEmpty() && w.handleBox.containsPoint(w.grip.position), id + ' grip inside handle ' + w.loadoutId);
      assert(w.detailSpec && Array.isArray(w.detailSpec.features) && w.detailSpec.features.length >= 3, id + ' detail features ' + w.loadoutId);
      const n = tris(w.group);
      assert(n > 60 && n < 3000, id + ' triangle budget ' + w.loadoutId + ' ' + n);
      w.update(0.016, 'charge'); w.update(0.016, 'attack'); w.update(0.016, 'drawn');
    });
  });
});

test('counterpart projectile weapons carry a visible projectile read', () => {
  IDS.forEach(id => {
    const spec = window.characterLoadoutFor(id);
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    if (spec.projectile.source === 'counterpart') {
      assert(l.projectile.projectile && l.projectile.projectile.isGroup, id + ' projectile read');
      l.projectile.update(0.016, 'attack');
      assert.strictEqual(l.projectile.projectile.visible, true, id + ' projectile visible on attack');
    }
    if (spec.melee.source === 'counterpart') assert(l.melee.detailSpec.features.length >= 5, id + ' melee counterpart detail');
  });
});

test('counterpart detail parity (2026-12-01 refill-9): edge strips, rivets/gems, palette emissive accents', () => {
  const glowHex = { zerox: 0x19f0ff, oracle: 0xb05cff, nexus: 0x34e5b0, turtle: 0x1fd6c4, pikadon: 0xff5a6e, vanguard: 0xffc94d, ghost: 0x9be7ff, artisan: 0xff8c3a, 'oracle-forge': 0xc99aff, 'street-deity': 0xff4fd8, 'gaia-link': 0x6dff8a, psionic: 0xff6bd5, harvester: 0xffd24d };
  let counterparts = 0;
  IDS.forEach(id => {
    const spec = window.characterLoadoutFor(id);
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    ['melee', 'projectile'].forEach(slot => {
      if (spec[slot].source !== 'counterpart') return;
      counterparts++;
      const w = l[slot];
      assert.strictEqual(w.detailSpec.detailPass, '2026-12-01', id + ' counterpart detail pass ' + w.loadoutId);
      assert(w.detailSpec.features.length >= 9, id + ' counterpart features ' + w.loadoutId + ' ' + w.detailSpec.features.length);
      assert(w.detailSpec.features.some(f => /edge strip/.test(f)), id + ' edge strips named ' + w.loadoutId);
      assert(w.detailSpec.features.some(f => /rivet|gem/.test(f)), id + ' rivets/gems named ' + w.loadoutId);
      let meshes = 0, emissiveMeshes = 0;
      const em = new Set(w.emissiveMats || []);
      w.group.traverse(o => { if (o.isMesh) { meshes++; if (em.has(o.material)) emissiveMeshes++; } });
      assert(meshes >= 30, id + ' counterpart mesh detail ' + w.loadoutId + ' ' + meshes);
      assert(emissiveMeshes >= 15, id + ' counterpart emissive accents ' + w.loadoutId + ' ' + emissiveMeshes);
      const n = tris(w.group);
      assert(n >= 1200 && n < 3000, id + ' counterpart tri parity ' + w.loadoutId + ' ' + n);
      assert.strictEqual(w.emissiveMats[0].userData.emissiveBase.getHex(), glowHex[id], id + ' accents use own palette glow ' + w.loadoutId);
      w.group.updateMatrixWorld(true);
      const size = new T.Box3().setFromObject(w.group).getSize(new T.Vector3());
      assert(size.y <= 0.7, id + ' counterpart height unchanged ' + w.loadoutId + ' ' + size.y.toFixed(3));
      assert(w.handleBox.containsPoint(w.grip.position), id + ' grip still inside handle ' + w.loadoutId);
    });
  });
  assert.strictEqual(counterparts, 13, '8 archetype + 5 council counterparts');
});

test('sheathe presentation + signature parity (2026-12-01 refill-10): separated back mounts, hand-only carry pitch, signature detail', () => {
  let pairs = 0;
  IDS.forEach(id => {
    const spec = window.characterLoadoutFor(id);
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    if (l.sharedWeapon) return;
    pairs++;
    const a = l.melee.sheathe, b = l.projectile.sheathe;
    assert.strictEqual(a.mode, 'back', id + ' melee back mount');
    assert.strictEqual(b.mode, 'back', id + ' projectile back mount');
    const d = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
    assert(d >= 0.16, id + ' sheathe mounts separated ' + d.toFixed(3));
    const sigSlot = spec.melee.source === 'counterpart' ? 'projectile' : 'melee';
    const ctrSlot = sigSlot === 'melee' ? 'projectile' : 'melee';
    const sig = l[sigSlot], ctr = l[ctrSlot];
    assert(sig.detailSpec.features.length >= 8, id + ' signature features ' + sig.loadoutId + ' ' + sig.detailSpec.features.length);
    const st = tris(sig.group), ct = tris(ctr.group);
    assert(st >= 1200, id + ' signature tri floor ' + sig.loadoutId + ' ' + st);
    assert(st >= 0.6 * ct, id + ' signature tri parity vs counterpart ' + st + ' vs ' + ct);
    assert(sig.handleBox.containsPoint(sig.grip.position), id + ' signature grip inside handle ' + sig.loadoutId);
  });
  assert.strictEqual(pairs, 13, '13 paired characters');
  // scythe carry pitch is hand-only: sheathed rotation rides the mount basis
  const hv = window.autoEquipArchetypeLoadout({ THREE: T, code: 'FORGE-HARVESTER', body: fakeRig(false), sheathed: true });
  assert(hv && hv.melee.gripRot, 'harvester scythe carries gripRot');
  assert.strictEqual(hv.melee.group.rotation.x, 0, 'sheathed scythe rotation neutral');
  assert.strictEqual(window.drawWeapon(hv.hostWeapon), true, 'harvester facade draw');
  settleLo(hv);
  assert.strictEqual(hv.melee.group.rotation.x, hv.melee.gripRot[0], 'drawn scythe restores carry pitch');
  assert.strictEqual(window.sheatheWeapon(hv.hostWeapon), true, 'harvester facade sheathe');
  settleLo(hv);
  assert.strictEqual(hv.melee.group.rotation.x, 0, 're-sheathed scythe rotation neutral');
});

test('customization seams: ice freeze exactly 1s, projectile tradeoffs, cosmetic colour', () => {
  IDS.forEach(id => {
    const l = window.buildCharacterLoadout({ THREE: T, character: id, customization: { style: 'ice', length: 'long', projectile: 'big', color: '#7de8ff' } });
    [l.melee, l.projectile].forEach(w => {
      assert.strictEqual(w.freezeSeconds, 1, id + ' freeze 1s ' + w.loadoutId);
      assert.strictEqual(w.customProjectileSize, 1.5, id + ' big projectile size ' + w.loadoutId);
      assert.strictEqual(w.customProjectileSpeed, 0.7, id + ' big projectile slower ' + w.loadoutId);
    });
  });
  const a = window.WorldWeaponCustomization.stats({ style: 'plasma', length: 'standard', projectile: 'standard', color: '#19f0ff' });
  const b = window.WorldWeaponCustomization.stats({ style: 'plasma', length: 'standard', projectile: 'standard', color: '#ff6bd5' });
  assert.strictEqual(a.powerIndex, b.powerIndex, 'colour never changes power');
  const fire = window.WorldWeaponCustomization.stats({ style: 'fire' });
  assert(fire.status && fire.status.type === 'burn' && fire.freezeSeconds === 0, 'fire is a burn read');
});

test('customization fallback without the stats module fails closed (2026-12-05)', () => {
  const saved = window.WorldWeaponCustomization;
  delete window.WorldWeaponCustomization;
  try {
    const l = window.buildCharacterLoadout({ THREE: T, character: 'zerox', customization: { style: 'ice', length: 'long', projectile: 'big', color: '#7de8ff' } });
    [l.melee, l.projectile].forEach(w => {
      assert.strictEqual(w.freezeSeconds, 1, 'fallback ice freeze ' + w.loadoutId);
      assert(Number.isFinite(w.projectileSize) && w.projectileSize > 0, 'fallback projectile size finite ' + w.loadoutId);
      assert(Number.isFinite(w.projectileSpeed) && w.projectileSpeed > 0, 'fallback projectile speed finite ' + w.loadoutId);
      w.update(0.016, 'attack');
      w.group.traverse(o => { if (o.scale) assert(Number.isFinite(o.scale.x + o.scale.y + o.scale.z), 'finite scale ' + w.loadoutId + ' ' + o.name); });
    });
  } finally { window.WorldWeaponCustomization = saved; }
});

test('attach + mode switching works on a rig; PIKADON baked hammer is not duplicated', () => {
  const zerox = window.buildCharacterLoadout({ THREE: T, character: 'zerox' });
  const att = window.attachCharacterLoadout(zerox, fakeRig(false), { mode: 'melee' });
  assert(att && att.melee && att.projectile, 'zerox attachments');
  assert.strictEqual(zerox.melee.group.parent, att.melee.handMount, 'melee drawn to hand');
  assert.strictEqual(zerox.projectile.group.parent, att.projectile.backMount, 'projectile sheathed to back');
  window.setCharacterLoadoutMode(zerox, 'projectile');
  settleLo(zerox);
  assert.strictEqual(zerox.projectile.group.parent, att.projectile.handMount, 'projectile drawn to hand');
  assert.strictEqual(zerox.melee.group.parent, att.melee.backMount, 'melee sheathed to back');
  const move = window.playCharacterMove(zerox, 'bolt-snap');
  assert(move && move.clip === 'attack1' && zerox.mode === 'projectile', 'move selects projectile mode');

  const pikadon = window.buildCharacterLoadout({ THREE: T, character: 'pikadon' });
  const patt = window.attachCharacterLoadout(pikadon, fakeRig(true), { mode: 'projectile' });
  assert.strictEqual(pikadon.bakedMelee, true, 'baked hammer guard recognised');
  assert.strictEqual(pikadon.meleeAttached, true, 'baked hammer counts as melee present');
  assert.strictEqual(pikadon.melee.group.parent, null, 'procedural hammer not attached over baked hammer');
  assert(patt.projectile && pikadon.projectile.group.parent === patt.projectile.handMount, 'projectile caster attaches');
});

test('council host auto-equip: pair attached sheathed, signature slot active, facade drives the host seam', () => {
  assert.deepStrictEqual(window.CHARACTER_COUNCIL_IDS.slice().sort(), IDS.slice(0, 7).sort(), 'council roster');
  const sigSlot = { shaddai: 'melee', zerox: 'melee', oracle: 'projectile', nexus: 'projectile', turtle: 'melee', quill: 'melee', pikadon: 'melee' };
  IDS.slice(0, 7).forEach(id => {
    assert.strictEqual(window.councilSignatureSlotFor(id), sigSlot[id], id + ' signature slot');
    const lo = window.autoEquipCouncilLoadout({ THREE: T, code: id.toUpperCase(), body: fakeRig(id === 'pikadon'), sheathed: true });
    assert(lo && lo.hostWeapon && lo.hostWeapon.isLoadoutHostWeapon, id + ' council auto-equip returns host weapon');
    assert.strictEqual(lo.mode, sigSlot[id], id + ' signature slot active');
    assert.strictEqual(lo.signatureSlot, sigSlot[id], id + ' signature slot recorded');
    assert.strictEqual(lo.meleeAttached, true, id + ' melee attached');
    assert.strictEqual(lo.projectileAttached, true, id + ' projectile attached');
    assert.strictEqual(lo.hostWeapon.drawn, false, id + ' rest sheathed');
    assert.strictEqual(lo.proposal, false, id + ' council not proposal');
    assert.strictEqual(lo.unlocked, true, id + ' council unlocked');
    // host draw/sheathe through the facade moves the ACTIVE slot weapon hand<->back
    if (id !== 'pikadon' && id !== 'shaddai') {
      const active = sigSlot[id] === 'projectile' ? lo.projectile : lo.melee;
      const att = sigSlot[id] === 'projectile' ? lo.attachments.projectile : lo.attachments.melee;
      assert.strictEqual(window.drawWeapon(lo.hostWeapon), true, id + ' facade draw');
      settleLo(lo);
      assert.strictEqual(active.group.parent, att.handMount, id + ' signature drawn to hand');
      assert.strictEqual(window.sheatheWeapon(lo.hostWeapon), true, id + ' facade sheathe');
      settleLo(lo);
      assert.strictEqual(active.group.parent, att.backMount, id + ' signature sheathed to back');
    }
    lo.hostWeapon.update(0.016, 'attack');
    assert.strictEqual(lo.hostWeapon.state, 'attack', id + ' facade update drives active slot');
  });
  // counterpart draws when its mode is selected (ZEROX caster, left hand)
  const zx = window.autoEquipCouncilLoadout({ THREE: T, code: 'ZEROX', body: fakeRig(false), sheathed: true });
  zx.hostWeapon.setMode('projectile');
  settleLo(zx);
  assert.strictEqual(zx.projectile.group.parent, zx.attachments.projectile.handMount, 'zerox caster drawn to hand');
  assert.strictEqual(zx.melee.group.parent, zx.attachments.melee.backMount, 'zerox blade sheathed to back');
  assert.strictEqual(zx.hostWeapon.drawn, true, 'facade drawn follows projectile slot');
  zx.hostWeapon.setMode('melee');
  settleLo(zx);
  assert.strictEqual(zx.melee.group.parent, zx.attachments.melee.handMount, 'zerox blade back to hand');
  // namespaces never merge; council equip fails closed off-roster
  assert.strictEqual(window.autoEquipCouncilLoadout({ THREE: T, code: 'FORGE-ORACLE', body: fakeRig(false) }), null, 'archetype code rejected by council equip');
  assert.strictEqual(window.autoEquipCouncilLoadout({ THREE: T, code: 'vanguard', body: fakeRig(false) }), null, 'archetype id rejected by council equip');
  assert.strictEqual(window.autoEquipCouncilLoadout({ THREE: T, code: 'nobody', body: fakeRig(false) }), null, 'unknown code fails closed');
  assert.strictEqual(window.autoEquipArchetypeLoadout({ THREE: T, code: 'ZEROX', body: fakeRig(false) }), null, 'council code rejected by archetype equip');
});

test('council facade forwards signature seams: SHADDAI energy, ORACLE staff spec, NEXUS beam, QUILL book, customization', () => {
  const sh = window.autoEquipCouncilLoadout({ THREE: T, code: 'SHADDAI', body: fakeRig(false), sheathed: true });
  assert.strictEqual(sh.sharedWeapon, true, 'shaddai shared energy weapon');
  assert.strictEqual(sh.hostWeapon.energySpec().physicalWeapon, false, 'SHADDAI stays energy-only through the facade');
  assert.strictEqual(sh.hostWeapon.energySpec().weapon, 'energy', 'shaddai energy spec rides through');
  assert.strictEqual(sh.melee.group.visible, false, 'sheathed shaddai energy hides');
  window.drawWeapon(sh.hostWeapon);
  assert.strictEqual(sh.melee.group.visible, true, 'drawn shaddai energy shows');

  const or = window.autoEquipCouncilLoadout({ THREE: T, code: 'ORACLE', body: fakeRig(false), sheathed: true });
  assert(or.hostWeapon.projectileSpec() && typeof or.hostWeapon.projectileSpec().freezeSeconds === 'number', 'oracle staff spec forwards through facade');
  assert.strictEqual(or.melee.group.parent, or.attachments.melee.backMount, 'oracle mace counterpart carried sheathed');

  const nx = window.autoEquipCouncilLoadout({ THREE: T, code: 'NEXUS', body: fakeRig(false), sheathed: true });
  nx.hostWeapon.setBeamAim({ x: 1, y: 2, z: 3 }, true);
  nx.hostWeapon.clearBeamAim();
  assert.strictEqual(nx.projectile.beamLength, 12, 'nexus beam weapon is the projectile slot');
  assert.strictEqual(nx.melee.group.parent, nx.attachments.melee.backMount, 'nexus baton counterpart carried sheathed');

  const q = window.autoEquipCouncilLoadout({ THREE: T, code: 'QUILL', body: fakeRig(false), sheathed: true });
  assert.strictEqual(q.melee.book.visible, false, 'sheathed quill book hidden');
  window.drawWeapon(q.hostWeapon);
  settleLo(q);
  assert.strictEqual(q.melee.book.visible, true, 'facade draw fires quill _drawnChanged (book shows)');
  window.sheatheWeapon(q.hostWeapon);
  settleLo(q);
  assert.strictEqual(q.melee.book.visible, false, 'facade sheathe hides quill book');

  const pk = window.autoEquipCouncilLoadout({ THREE: T, code: 'PIKADON', body: fakeRig(true), sheathed: true });
  assert.strictEqual(pk.bakedMelee, true, 'pikadon baked hammer guard intact');
  assert.strictEqual(pk.melee.group.parent, null, 'no procedural hammer over the baked hammer');
  assert.strictEqual(pk.projectile.group.parent, pk.attachments.projectile.backMount, 'pikadon caster carried sheathed');
  pk.hostWeapon.setMode('projectile');
  settleLo(pk);
  assert.strictEqual(pk.projectile.group.parent, pk.attachments.projectile.handMount, 'pikadon caster draws on projectile mode');
  assert.strictEqual(pk.melee.group.parent, null, 'baked hammer still the only hammer');

  const zx = window.autoEquipCouncilLoadout({ THREE: T, code: 'ZEROX', body: fakeRig(false), sheathed: true });
  window.WorldWeaponCustomization.applyToWeapon(zx.hostWeapon, { style: 'ice', length: 'long', projectile: 'big', color: '#7de8ff' });
  assert.strictEqual(zx.melee.freezeSeconds, 1, 'customization reaches melee slot (ice 1s)');
  assert.strictEqual(zx.projectile.freezeSeconds, 1, 'customization reaches projectile slot (ice 1s)');
  const st = window.WorldWeaponCustomization.statusOnHit(zx.hostWeapon);
  assert(st && st.type === 'freeze' && st.freezeSeconds === 1, 'statusOnHit reads facade stats');
});

test('archetype attack profiles: derived from loadout moves, onset-preserving, PROPOSAL kept', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'assets', 'anim', 'agent-clips.json'), 'utf8'));
  const LIB = { attack1: 'Left_Jab_from_Guard', combo: 'Double_Combo_Attack', heavy: 'Sword_Heavy_Combo' };
  const onset = clip => { const m = meta.clips.find(c => c.name === LIB[clip]); return +(m.hitTimes[0] - Math.min(0.16, m.hitTimes[0] * 0.5)).toFixed(3); };
  assert.strictEqual(onset('heavy'), 0.507, 'heavy strike onset');
  assert.strictEqual(onset('combo'), onset('heavy'), 'combo onset equals heavy (NPC damage timing preserved)');
  const want = {
    vanguard: { slot: 'melee', limb: 'right' }, ghost: { slot: 'melee', limb: 'right' },
    artisan: { slot: 'melee', limb: 'right' }, 'oracle-forge': { slot: 'projectile', limb: 'right' },
    'street-deity': { slot: 'melee', limb: 'right' }, 'gaia-link': { slot: 'melee', limb: 'right' },
    psionic: { slot: 'melee', limb: 'right' }, harvester: { slot: 'melee', limb: 'right' }
  };
  IDS.slice(7).forEach(id => {
    const code = id === 'oracle-forge' ? 'FORGE-ORACLE' : 'FORGE-' + id.toUpperCase();
    const p = window.archetypeAttackProfileFor(code);
    assert(p, id + ' profile resolves from host code ' + code);
    assert.deepStrictEqual(window.archetypeAttackProfileFor(id), p, id + ' profile resolves from loadout id too');
    assert.strictEqual(p.slot, want[id].slot, id + ' signature slot');
    assert.strictEqual(p.limb, want[id].limb, id + ' limb');
    assert.strictEqual(p.clip, 'combo', id + ' signature clip is the first swing-read move');
    assert.strictEqual(onset(p.clip), onset('heavy'), id + ' onset preserved vs heavy fallback');
    assert.strictEqual(p.weapon, window.characterLoadoutFor(id)[p.slot].name, id + ' weapon from loadout slot');
    assert.strictEqual(p.proposal, true, id + ' profile stays PROPOSAL');
    assert.strictEqual(p.unlocked, false, id + ' profile stays locked');
    assert.strictEqual(window.archetypeSignatureSlotFor(id), p.slot, id + ' signature slot helper');
    // auto-equip rests on the signature slot, both slots sheathed, facade draws the signature weapon
    const lo = window.autoEquipArchetypeLoadout({ THREE: T, code, body: fakeRig(false), sheathed: true });
    assert(lo && lo.hostWeapon, id + ' auto-equip');
    assert.strictEqual(lo.mode, p.slot, id + ' signature slot active');
    assert.strictEqual(lo.signatureSlot, p.slot, id + ' signature slot recorded');
    assert.strictEqual(lo.hostWeapon.drawn, false, id + ' rest sheathed');
    const sigW = p.slot === 'projectile' ? lo.projectile : lo.melee;
    const sigAtt = p.slot === 'projectile' ? lo.attachments.projectile : lo.attachments.melee;
    assert.strictEqual(sigW.group.parent, sigAtt.backMount, id + ' signature weapon sheathed to back at rest');
    assert.strictEqual(window.drawWeapon(lo.hostWeapon), true, id + ' facade draw');
    settleLo(lo);
    assert.strictEqual(sigW.group.parent, sigAtt.handMount, id + ' signature weapon drawn to hand');
    lo.hostWeapon.update(0.016, 'attack');
    assert.strictEqual(lo.hostWeapon.state, 'attack', id + ' facade attack state');
    assert.strictEqual(window.sheatheWeapon(lo.hostWeapon), true, id + ' facade sheathe');
    settleLo(lo);
    assert.strictEqual(sigW.group.parent, sigAtt.backMount, id + ' signature weapon back to back socket');
  });
  // namespaces never merge: council/unknown codes have no archetype profile
  assert.strictEqual(window.archetypeAttackProfileFor('ZEROX'), null, 'council code rejected');
  assert.strictEqual(window.archetypeAttackProfileFor('oracle'), null, 'council ORACLE is not the archetype');
  assert.strictEqual(window.archetypeAttackProfileFor('nobody'), null, 'unknown fails closed');
  assert.strictEqual(window.archetypeSignatureSlotFor('zerox'), null, 'council has no archetype slot');
});

test('draw/sheathe transitions travel without teleport; gripRot interpolates (2026-12-01 refill-11)', () => {
  // every character with a carried signature weapon: grip world steps stay bounded
  // frame-to-frame (a teleport would jump the full back->hand distance in one step),
  // the travel completes inside the earliest strike onset, and it lands exact.
  const stepSeq = (lo, w) => {
    const pts = [w.grip.getWorldPosition(new T.Vector3())];
    for (let i = 0; i < 20; i++) { lo.update(1 / 60, 'idle'); pts.push(w.grip.getWorldPosition(new T.Vector3())); }
    let maxStep = 0; for (let i = 1; i < pts.length; i++) maxStep = Math.max(maxStep, pts[i].distanceTo(pts[i - 1]));
    return { maxStep, travel: pts[0].distanceTo(pts[pts.length - 1]) };
  };
  IDS.forEach(id => {
    if (id === 'pikadon') return;   // baked hammer rides the fist permanently; its caster is covered below
    const code = id === 'oracle-forge' ? 'FORGE-ORACLE' : (IDS.slice(0, 7).includes(id) ? id.toUpperCase() : 'FORGE-' + id.toUpperCase());
    const lo = IDS.slice(0, 7).includes(id)
      ? window.autoEquipCouncilLoadout({ THREE: T, code, body: fakeRig(false), sheathed: true })
      : window.autoEquipArchetypeLoadout({ THREE: T, code, body: fakeRig(false), sheathed: true });
    assert(lo && lo.hostWeapon, id + ' equip for transition');
    const sigW = lo.mode === 'projectile' ? lo.projectile : lo.melee;
    const sigAtt = lo.mode === 'projectile' ? lo.attachments.projectile : lo.attachments.melee;
    assert.strictEqual(window.drawWeapon(lo.hostWeapon), true, id + ' draw starts');
    const st0 = window.mountTransitionState(sigW);
    assert(st0 && st0.dur < 0.507, id + ' travel completes before strike onset, dur ' + (st0 && st0.dur));
    const dSeq = stepSeq(lo, sigW);
    assert.strictEqual(sigW.group.parent, sigAtt.handMount, id + ' draw lands on hand mount');
    assert(window.measureLoadoutGrips(lo)[lo.mode].fistToGripM < 0.001, id + ' draw lands grip exact on fist: ' + window.measureLoadoutGrips(lo)[lo.mode].fistToGripM);
    assert.strictEqual(window.mountTransitionState(sigW), null, id + ' draw transition cleared');
    if (sigW.sheathe.mode === 'back') assert(dSeq.travel > 0.2 && dSeq.maxStep < dSeq.travel * 0.3, id + ' draw steps bounded (teleport ratio would be 1.0): travel ' + dSeq.travel.toFixed(3) + ' maxStep ' + dSeq.maxStep.toFixed(3));
    assert.strictEqual(window.sheatheWeapon(lo.hostWeapon), true, id + ' sheathe starts');
    const sSeq = stepSeq(lo, sigW);
    if (sigW.sheathe.mode === 'back') {
      assert.strictEqual(sigW.group.parent, sigAtt.backMount, id + ' sheathe lands on back mount');
      assert(sSeq.maxStep < sSeq.travel * 0.3, id + ' sheathe steps bounded: travel ' + sSeq.travel.toFixed(3) + ' maxStep ' + sSeq.maxStep.toFixed(3));
    } else {
      assert.strictEqual(sigW.group.visible, false, id + ' hide sheathe ends hidden');
    }
  });
  // PIKADON caster counterpart travels on mode switch; baked hammer stays put
  const pk = window.autoEquipCouncilLoadout({ THREE: T, code: 'PIKADON', body: fakeRig(true), sheathed: true });
  pk.hostWeapon.setMode('projectile');
  const pkSeq = stepSeq(pk, pk.projectile);
  assert.strictEqual(pk.projectile.group.parent, pk.attachments.projectile.handMount, 'pikadon caster lands on hand mount');
  assert(pkSeq.maxStep < pkSeq.travel * 0.3, 'pikadon caster steps bounded: travel ' + pkSeq.travel.toFixed(3) + ' maxStep ' + pkSeq.maxStep.toFixed(3));
  // gripRot restore is progressive: mid-draw the scythe carries a partial pitch,
  // neither snapped to full nor still neutral, and lands exact at completion
  const hv = window.autoEquipArchetypeLoadout({ THREE: T, code: 'FORGE-HARVESTER', body: fakeRig(false), sheathed: true });
  window.drawWeapon(hv.hostWeapon);
  for (let i = 0; i < 7; i++) hv.update(1 / 60, 'idle');
  const mid = window.mountTransitionState(hv.melee);
  assert(mid && mid.gripFrac > 0.2 && mid.gripFrac < 0.8, 'mid-draw gripFrac partial: ' + (mid && mid.gripFrac));
  const basisQ = hv.melee._att.backMount.getWorldQuaternion(new T.Quaternion()).slerp(hv.melee._att.handMount.getWorldQuaternion(new T.Quaternion()), mid.eased);
  const rel = basisQ.invert().multiply(hv.melee.group.getWorldQuaternion(new T.Quaternion()));
  const relE = new T.Euler().setFromQuaternion(rel);
  assert(Math.abs(relE.x - hv.melee.gripRot[0] * mid.gripFrac) < 0.05, 'mid-draw pitch tracks gripRot*gripFrac: ' + relE.x.toFixed(3) + ' vs ' + (hv.melee.gripRot[0] * mid.gripFrac).toFixed(3));
  settleLo(hv);
  assert.strictEqual(hv.melee.group.rotation.x, hv.melee.gripRot[0], 'draw lands gripRot exact');
  window.sheatheWeapon(hv.hostWeapon);
  for (let i = 0; i < 7; i++) hv.update(1 / 60, 'idle');
  const midS = window.mountTransitionState(hv.melee);
  assert(midS && midS.gripFrac > 0.2 && midS.gripFrac < 0.8, 'mid-sheathe gripFrac partial: ' + (midS && midS.gripFrac));
  settleLo(hv);
  assert.strictEqual(hv.melee.group.rotation.x, 0, 'sheathe lands pitch neutral');
});

test('hand reach: weapon hand reaches for the grip on draw/sheathe, clip pose restored (2026-12-01 refill-12)', () => {
  // Rig with real arm bones (Arm -> ForeArm -> Hand) so the two-bone reach IK can
  // engage; each step first restores the arm bones to the clip pose, mirroring the
  // realm host order (mixer/animator update, then weapon update).
  const reachRig = () => {
    const root = new T.Object3D(); root.name = 'root';
    const bone = (name, x, y, z, parent) => { const b = new T.Bone(); b.name = name; b.position.set(x, y, z); (parent || root).add(b); return b; };
    const hips = bone('Hips', 0, 1, 0);
    const spine = bone('Spine', 0, 0.25, 0, hips);
    const chest = bone('Chest', 0, 0.25, 0, spine);
    const armBones = [];
    [['Right', -1], ['Left', 1]].forEach(([side, sx]) => {
      const sh = bone(side + 'Shoulder', sx * 0.08, 0.06, 0, chest);
      const arm = bone(side + 'Arm', sx * 0.16, 0, 0, sh);
      const fore = bone(side + 'ForeArm', sx * 0.26, 0, 0, arm);
      const hand = bone(side + 'Hand', sx * 0.25, 0, 0, fore);
      armBones.push(sh, arm, fore, hand);
    });
    const lf = bone('LeftFoot', 0.15, 0, 0); bone('LeftToeBase', 0, 0, 0.2, lf);
    const rf = bone('RightFoot', -0.15, 0, 0); bone('RightToeBase', 0, 0, 0.2, rf);
    root.updateMatrixWorld(true);
    const clipPose = armBones.map(b => b.quaternion.clone());
    const resetClip = () => { armBones.forEach((b, i) => b.quaternion.copy(clipPose[i])); root.updateMatrixWorld(true); };
    return { root, resetClip };
  };
  const stepReach = (lo, rig, w, att) => {
    const fist0 = att.handMount.getWorldPosition(new T.Vector3());
    const back0 = att.backMount ? att.backMount.getWorldPosition(new T.Vector3()) : null;
    let minHandToBack = Infinity, minHandToGrip = Infinity, maxReachW = 0, maxFistStep = 0, prevFist = fist0.clone();
    for (let i = 0; i < 26; i++) {   // 0.24 s travel + 0.12 s sheathe hand-return tail, with margin
      rig.resetClip(); lo.update(1 / 60, 'idle'); rig.root.updateMatrixWorld(true);
      const fist = att.handMount.getWorldPosition(new T.Vector3());
      const grip = w.grip.getWorldPosition(new T.Vector3());
      const st = window.mountTransitionState(w);
      if (st) maxReachW = Math.max(maxReachW, st.reachW || 0);
      if (back0) minHandToBack = Math.min(minHandToBack, fist.distanceTo(att.backMount.getWorldPosition(new T.Vector3())));
      minHandToGrip = Math.min(minHandToGrip, fist.distanceTo(grip));
      maxFistStep = Math.max(maxFistStep, fist.distanceTo(prevFist)); prevFist = fist;
    }
    rig.resetClip(); lo.update(1 / 60, 'idle'); rig.root.updateMatrixWorld(true);
    return { fist0, startHandToBack: back0 ? fist0.distanceTo(back0) : null, minHandToBack, minHandToGrip, maxReachW, maxFistStep, endFist: att.handMount.getWorldPosition(new T.Vector3()) };
  };
  IDS.forEach(id => {
    if (id === 'pikadon') return;   // caster covered below; baked hammer never travels
    const code = id === 'oracle-forge' ? 'FORGE-ORACLE' : (IDS.slice(0, 7).includes(id) ? id.toUpperCase() : 'FORGE-' + id.toUpperCase());
    const rig = reachRig();
    const lo = IDS.slice(0, 7).includes(id)
      ? window.autoEquipCouncilLoadout({ THREE: T, code, body: rig.root, sheathed: true })
      : window.autoEquipArchetypeLoadout({ THREE: T, code, body: rig.root, sheathed: true });
    assert(lo && lo.hostWeapon, id + ' equip for reach');
    const sigW = lo.mode === 'projectile' ? lo.projectile : lo.melee;
    const sigAtt = lo.mode === 'projectile' ? lo.attachments.projectile : lo.attachments.melee;
    for (let i = 0; i < 20; i++) { rig.resetClip(); lo.update(1 / 60, 'idle'); }
    const clipFist = sigAtt.handMount.getWorldPosition(new T.Vector3());
    assert.strictEqual(window.drawWeapon(lo.hostWeapon), true, id + ' reach draw starts');
    const d = stepReach(lo, rig, sigW, sigAtt);
    assert.strictEqual(sigW.group.parent, sigAtt.handMount, id + ' reach draw lands on hand mount');
    assert(window.measureLoadoutGrips(lo)[lo.mode].fistToGripM < 0.001, id + ' reach draw lands grip exact');
    assert(d.endFist.distanceTo(clipFist) < 0.01, id + ' hand returns to clip fist after draw: ' + d.endFist.distanceTo(clipFist).toFixed(3));
    if (sigW.sheathe.mode === 'back') {
      assert(d.maxReachW > 0.9, id + ' draw reach engages: maxReachW ' + d.maxReachW.toFixed(2));
      assert(d.startHandToBack - d.minHandToBack > 0.12, id + ' hand moves toward the back mount on draw: ' + (d.startHandToBack - d.minHandToBack).toFixed(3) + ' m');
      assert(d.minHandToGrip < 0.06, id + ' hand meets the grip mid-draw: minHandToGrip ' + d.minHandToGrip.toFixed(3));
      assert(d.maxFistStep < 0.12, id + ' draw hand steps bounded (no snap): ' + d.maxFistStep.toFixed(3));
    } else {
      assert.strictEqual(d.maxReachW, 0, id + ' hide weapon keeps palm behaviour (no reach)');
      assert(sigW.group.visible && sigW.group.scale.x === 1, id + ' hide draw still scales in');
    }
    assert.strictEqual(window.sheatheWeapon(lo.hostWeapon), true, id + ' reach sheathe starts');
    const s = stepReach(lo, rig, sigW, sigAtt);
    if (sigW.sheathe.mode === 'back') {
      assert.strictEqual(sigW.group.parent, sigAtt.backMount, id + ' reach sheathe lands on back mount');
      assert(s.maxReachW > 0.9, id + ' sheathe reach engages: maxReachW ' + s.maxReachW.toFixed(2));
      assert(s.minHandToBack < s.startHandToBack * 0.45, id + ' hand carries the grip toward the back on sheathe: min ' + s.minHandToBack.toFixed(3) + ' vs start ' + s.startHandToBack.toFixed(3));
      assert(s.maxFistStep < 0.12, id + ' sheathe hand steps bounded (no snap): ' + s.maxFistStep.toFixed(3));
      assert(s.endFist.distanceTo(clipFist) < 0.01, id + ' hand returns to clip fist after sheathe: ' + s.endFist.distanceTo(clipFist).toFixed(3));
    } else {
      assert.strictEqual(sigW.group.visible, false, id + ' hide sheathe still ends hidden');
    }
  });
  // PIKADON caster counterpart reaches on mode switch; baked hammer untouched
  const pkRig = reachRig();
  const pkRoot = pkRig.root;
  pkRoot.traverse(o => { if (o.name === 'LeftHand') { const sk = new T.Object3D(); sk.name = 'hammer-socket'; o.add(sk); } });
  const pk = window.autoEquipCouncilLoadout({ THREE: T, code: 'PIKADON', body: pkRoot, sheathed: true });
  for (let i = 0; i < 20; i++) { pkRig.resetClip(); pk.update(1 / 60, 'idle'); }
  pk.hostWeapon.setMode('projectile');
  const pkSeq = stepReach(pk, pkRig, pk.projectile, pk.attachments.projectile);
  assert.strictEqual(pk.projectile.group.parent, pk.attachments.projectile.handMount, 'pikadon caster reach lands on hand mount');
  assert(pkSeq.maxReachW > 0.9 && pkSeq.minHandToGrip < 0.06, 'pikadon caster hand reaches: maxReachW ' + pkSeq.maxReachW.toFixed(2) + ' minHandToGrip ' + pkSeq.minHandToGrip.toFixed(3));
  // QUILL book still scales with the travel while the hand reaches (refill-11 behaviour kept)
  const qRig = reachRig();
  const q = window.autoEquipCouncilLoadout({ THREE: T, code: 'QUILL', body: qRig.root, sheathed: true });
  for (let i = 0; i < 20; i++) { qRig.resetClip(); q.update(1 / 60, 'idle'); }
  window.drawWeapon(q.hostWeapon);
  for (let i = 0; i < 7; i++) { qRig.resetClip(); q.update(1 / 60, 'idle'); }
  const qMid = window.mountTransitionState(q.melee);
  assert(qMid && qMid.reachW > 0.5, 'quill reach engaged mid-draw: ' + (qMid && qMid.reachW));
  assert(q.melee.book && q.melee.book.scale.x > 0.05 && q.melee.book.scale.x < 0.95, 'quill book scales mid-draw: ' + (q.melee.book && q.melee.book.scale.x));
  for (let i = 0; i < 20; i++) { qRig.resetClip(); q.update(1 / 60, 'idle'); }
  assert.strictEqual(q.melee.book.scale.x, 1, 'quill book lands full scale');
  // mid-travel reversal: hand stays continuous (no snap) and lands exact
  const rRig = reachRig();
  const rv = window.autoEquipCouncilLoadout({ THREE: T, code: 'ZEROX', body: rRig.root, sheathed: true });
  for (let i = 0; i < 20; i++) { rRig.resetClip(); rv.update(1 / 60, 'idle'); }
  window.drawWeapon(rv.hostWeapon);
  for (let i = 0; i < 6; i++) { rRig.resetClip(); rv.update(1 / 60, 'idle'); }
  window.sheatheWeapon(rv.hostWeapon);
  const rvSeq = stepReach(rv, rRig, rv.melee, rv.attachments.melee);
  assert.strictEqual(rv.melee.group.parent, rv.attachments.melee.backMount, 'reversal lands on back mount');
  assert(rvSeq.maxFistStep < 0.12, 'reversal hand steps bounded: ' + rvSeq.maxFistStep.toFixed(3));
  // return-tail re-attack (refill-13): draw via the host facade while the sheathe
  // hand-return tail is still running (0.24-0.38 s window). The new travel must
  // morph from the return weight, not collapse to the clip fist in one frame.
  const tRig = reachRig();
  const tv = window.autoEquipCouncilLoadout({ THREE: T, code: 'ZEROX', body: tRig.root, sheathed: true });
  for (let i = 0; i < 20; i++) { tRig.resetClip(); tv.update(1 / 60, 'idle'); }
  window.drawWeapon(tv.hostWeapon);
  for (let i = 0; i < 20; i++) { tRig.resetClip(); tv.update(1 / 60, 'idle'); }
  window.sheatheWeapon(tv.hostWeapon);
  for (let i = 0; i < 18; i++) { tRig.resetClip(); tv.update(1 / 60, 'idle'); }   // travel seats ~f15; f18 is inside the return tail
  const tail = window.handReachState(tv.melee);
  assert(tail && tail.phase === 'return' && tail.reachW > 0.2, 'return tail running at re-attack: ' + JSON.stringify(tail));
  const fistPre = tv.attachments.melee.handMount.getWorldPosition(new T.Vector3());
  window.drawWeapon(tv.hostWeapon);
  const fistTrig = tv.attachments.melee.handMount.getWorldPosition(new T.Vector3());
  assert(fistTrig.distanceTo(fistPre) < 0.12, 're-attack trigger instant does not jump the hand: ' + fistTrig.distanceTo(fistPre).toFixed(3));
  let maxTailStep = 0, prevTailFist = fistPre.clone(), reachAfter1 = null;
  for (let i = 0; i < 26; i++) {
    tRig.resetClip(); tv.update(1 / 60, 'idle'); tRig.root.updateMatrixWorld(true);
    const fist = tv.attachments.melee.handMount.getWorldPosition(new T.Vector3());
    maxTailStep = Math.max(maxTailStep, fist.distanceTo(prevTailFist)); prevTailFist = fist;
    if (i === 0) { const st = window.mountTransitionState(tv.melee); reachAfter1 = st ? st.reachW : null; }
  }
  assert(reachAfter1 != null && reachAfter1 > 0.2, 're-attack morphs from return weight (reachW after 1 frame): ' + reachAfter1);
  assert(maxTailStep < 0.12, 'return-tail re-attack hand steps bounded: ' + maxTailStep.toFixed(3));
  assert.strictEqual(tv.melee.group.parent, tv.attachments.melee.handMount, 'return-tail re-attack lands on hand mount');
  assert(window.measureLoadoutGrips(tv)[tv.mode].fistToGripM < 0.001, 'return-tail re-attack lands grip exact');
});

test('counterpart update entry heals poisoned clocks/gain/dt (2026-12-06)', () => {
  let checked = 0;
  IDS.forEach(id => {
    const spec = window.characterLoadoutFor(id);
    const l = window.buildCharacterLoadout({ THREE: T, character: id });
    ['melee', 'projectile'].forEach(slot => {
      if (spec[slot].source !== 'counterpart') return;
      checked++;
      const w = l[slot];
      w.time = 1e308; w.chargeT = 1e308; w.gain = NaN; w.flicker = NaN; w.projectileSize = NaN;
      w.update('0.05', 'charge');
      assert.strictEqual(typeof w.time, 'number', id + ' ' + slot + ' string dt never concatenates into the clock');
      assert(w.time >= 0 && w.time < Math.PI * 40, id + ' ' + slot + ' time bounded ' + w.time);
      assert(w.chargeT <= 1.5, id + ' ' + slot + ' chargeT capped ' + w.chargeT);
      assert(Number.isFinite(w.gain), id + ' ' + slot + ' gain heals ' + w.gain);
      w.emissiveMats.forEach(m => assert(Number.isFinite(m.emissive.r + m.emissive.g + m.emissive.b), id + ' ' + slot + ' emissive finite'));
      w.glowMats.forEach(m => assert(Number.isFinite(m.opacity), id + ' ' + slot + ' glow opacity finite'));
      let bad = 0;
      w.group.traverse(o => {
        const vals = [];
        if (o.position) vals.push(o.position.x, o.position.y, o.position.z);
        if (o.scale) vals.push(o.scale.x, o.scale.y, o.scale.z);
        if (o.rotation) vals.push(o.rotation.x, o.rotation.y, o.rotation.z);
        if (o.quaternion) vals.push(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w);
        if (vals.some(v => !Number.isFinite(v))) bad++;
      });
      assert.strictEqual(bad, 0, id + ' ' + slot + ' non-finite transforms ' + bad);
      w.time = 2; w.update('0.05', 'drawn');
      assert(Math.abs(w.time - 2.05) < 1e-9, id + ' ' + slot + ' numeric-string dt advances numerically ' + w.time);
      w.update('abc', 'drawn');
      assert(Math.abs(w.time - 2.05) < 1e-9, id + ' ' + slot + ' bad dt reads as the frozen frame');
    });
  });
  assert.strictEqual(checked, 13, 'all counterpart update entries checked');
});

test('prototype-named ids fail closed in loadout lookups (2026-12-06)', () => {
  // 'constructor' is an inherited Object member, not a loadout: the truthiness
  // lookup kept it, characterLoadoutFor threw a JSON SyntaxError, and the host
  // code resolver returned it as a real character id.
  ['constructor', 'toString', '__proto__'].forEach(id => {
    assert.strictEqual(window.characterLoadoutFor(id), null, id + ' loadout null');
    assert.strictEqual(window.characterMovesetFor(id), null, id + ' moveset null');
    assert.strictEqual(window.loadoutIdForHostCode(id), null, id + ' host code null');
    assert.strictEqual(window.loadoutIdForHostCode('forge-' + id), null, 'forge-' + id + ' host code null');
    assert.strictEqual(window.councilSignatureSlotFor(id), null, id + ' council slot null');
    assert.strictEqual(window.archetypeSignatureSlotFor(id), null, id + ' archetype slot null');
    assert.throws(() => window.buildCharacterLoadout({ THREE: T, character: id }), /unknown character/, id + ' build refused');
  });
  // valid paths bit-identical
  assert.strictEqual(window.characterLoadoutFor('zerox').name, 'ZEROX', 'valid loadout unchanged');
  assert.strictEqual(window.loadoutIdForHostCode('FORGE-ORACLE'), 'oracle-forge', 'valid host code unchanged');
  assert.strictEqual(window.councilSignatureSlotFor('zerox'), 'melee', 'valid council slot unchanged');
});

test('counterpart seam caps huge-finite freeze/reach/projectile/status (2026-12-06)', () => {
  // The counterpart's own cleaning took 1e308 freeze/reach/projectile straight
  // through: w.freezeSeconds 1e308, head scale.y 1e308, bolt scale 1e308.
  const bad = { style: 'ice', freezeSeconds: 1e308, reach: 1e308, projectileSize: 1e308, projectileSpeed: 1e308, status: { type: 'freeze', seconds: 1e308, ticks: 1e6, read: 'frozen' } };
  const lo = window.buildCharacterLoadout({ THREE: T, character: 'zerox' });
  ['melee', 'projectile'].forEach(slot => {
    const w = lo[slot];
    const out = w.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, bad);
    assert.strictEqual(w.freezeSeconds, 10, slot + ' freeze capped at 10, got ' + w.freezeSeconds);
    assert.strictEqual(w.customReach, 10, slot + ' reach capped at 10, got ' + w.customReach);
    assert.strictEqual(w.customProjectileSize, 10, slot + ' size capped at 10, got ' + w.customProjectileSize);
    assert.strictEqual(w.customProjectileSpeed, 10, slot + ' speed capped at 10, got ' + w.customProjectileSpeed);
    assert.deepStrictEqual(w.customStatus, { type: 'freeze', seconds: 1, read: 'frozen', ticks: 0 }, slot + ' status healed ' + JSON.stringify(w.customStatus));
    assert.strictEqual(out.freezeSeconds, 10, slot + ' reported freeze capped');
    assert.strictEqual(out.projectileSize, 10, slot + ' reported size capped');
  });
  // the counterpart bolt stays a bounded mesh after apply + attack update
  const cp = lo.projectile;
  cp.update(1 / 60, 'attack');
  assert(cp.projectile && Number.isFinite(cp.projectile.scale.x) && cp.projectile.scale.x <= 12, 'bolt scale bounded, got ' + (cp.projectile && cp.projectile.scale.x));
  // valid paths bit-identical: real ice stats through the same seam
  const good = { style: 'ice', freezeSeconds: 1, reach: 1.2, projectileSize: 1.5, projectileSpeed: 0.7, status: { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' } };
  const out2 = lo.projectile.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, good);
  assert.strictEqual(out2.freezeSeconds, 1, 'valid freeze unchanged');
  assert.strictEqual(out2.reach, 1.2, 'valid reach unchanged');
  assert.strictEqual(out2.projectileSize, 1.5, 'valid size unchanged');
  assert.deepStrictEqual(lo.projectile.customStatus, { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' }, 'valid status unchanged');
});

test('host page loads loadouts after weapons', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'SHADDAI-WORLD-3D.html'), 'utf8');
  const wi = html.indexOf('/world-weapons.js');
  const li = html.indexOf('/world-character-loadouts.js');
  assert(wi >= 0 && li > wi, 'loadout script after weapons script');
});

console.log('\nworld-character-loadouts: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
