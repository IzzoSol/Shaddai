'use strict';
// tools/tests/world-weapons.test.cjs — public/world-weapons.js against real three.js. Run: node tools/tests/world-weapons.test.cjs < /dev/null
const path = require('path'), fs = require('fs'), assert = require('assert'), v8 = require('v8'), vm = require('vm');
v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc');
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
global.window = {}; require(path.join(__dirname, '..', '..', 'public', 'world-weapon-customization.js')); require(path.join(__dirname, '..', '..', 'public', 'world-attack-fx.js')); require(path.join(__dirname, '..', '..', 'public', 'world-weapons.js'));
let pass = 0, fail = 0; const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); } };
const AG = window.WEAPON_AGENTS, W = {};
// THREE behind a proxy so update() touching THREE.* at all (i.e. constructing anything) is caught
let watching = false, touched = [];
const TP = new Proxy(T, { get(t, k) { if (watching) touched.push(String(k)); return t[k]; } });
const tris = (g) => { let n = 0; g.traverse(o => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); }); return n; };
const settleMount = (w) => { for (let i = 0; i < 20; i++) window.stepWeaponMountTransition(w, 1 / 60); };   // refill-11: draw/sheathe travel 0.24 s; settle to the mount before asserting placement

test('all 7 agents build', () => {
  assert.deepStrictEqual(AG, ['zerox', 'nexus', 'pikadon', 'oracle', 'turtle', 'quill', 'shaddai']);
  AG.forEach(a => { const w = W[a] = window.buildAgentWeapon({ THREE: TP, agent: a }); assert(w.group.isGroup && w.grip.isObject3D && typeof w.update === 'function', a); });
  assert.throws(() => window.buildAgentWeapon({ THREE: T, agent: 'nobody' }));
});
test('triangle budget < 3k each', () => AG.forEach(a => { const n = tris(W[a].group); assert(n < 3000 && n > 60, a + ' ' + n); console.log('       ' + a + ': ' + n + ' tris'); }));
test('no textures anywhere (procedural materials only)', () => AG.forEach(a => W[a].group.traverse(o => { if (o.material) ['map', 'normalMap', 'emissiveMap', 'roughnessMap'].forEach(k => assert(!o.material[k], a + ' ' + k)); })));
test('grip point sits inside the handle', () => AG.forEach(a => {
  const w = W[a]; assert(w.handleBox && !w.handleBox.isEmpty(), a + ' handleBox');
  assert(w.handleBox.containsPoint(w.grip.position), a + ' grip ' + w.grip.position.toArray() + ' not in ' + w.handleBox.min.toArray() + '..' + w.handleBox.max.toArray());
}));
test('proposal weapons: fist at origin, working head at the far +Y end, short butt (rigging fix 2026-11-29)', () => {
  const archs = window.PROPOSAL_ARCHETYPES; assert.strictEqual(archs.length, 8, 'eight archetype proposals');
  archs.forEach(a => {
    const w = window.buildProposalWeapon({ THREE: T, archetype: a });
    assert(w.handleBox && w.handleBox.containsPoint(w.grip.position), a + ' grip inside handle');
    assert(Math.abs(w.grip.position.y) < 1e-9, a + ' grip at origin, got ' + w.grip.position.y);
    const bb = new T.Box3().setFromObject(w.group);
    assert(bb.max.y >= 0.3, a + ' working head reaches +Y ' + bb.max.y.toFixed(2));
    assert(bb.min.y >= -0.3, a + ' butt stays short ' + bb.min.y.toFixed(2));
    assert(bb.max.y > -bb.min.y * 1.8, a + ' head dominates the butt (' + bb.max.y.toFixed(2) + ' vs ' + bb.min.y.toFixed(2) + ')');
  });
  const sc = window.buildProposalWeapon({ THREE: T, archetype: 'harvester' });
  const sb = new T.Box3().setFromObject(sc.group);
  assert(sb.max.y > 0.95 && sb.min.x < -0.5, 'scythe blade arcs from the haft top: maxY ' + sb.max.y.toFixed(2) + ' minX ' + sb.min.x.toFixed(2));
});
test('sizes are plausible metres', () => {
  const len = a => { const b = new T.Box3().setFromObject(W[a].group); return b.max.y - b.min.y; };
  assert(len('zerox') > 0.9 && len('zerox') < 1.1, 'katana ' + len('zerox'));
  assert(len('oracle') > 1.4 && len('oracle') < 1.7, 'staff ' + len('oracle'));
  assert(len('pikadon') > 0.9 && len('pikadon') < 1.3, 'hammer ' + len('pikadon'));
});
test('emissive mats exposed (MeshStandard + emissive), glow reacts to state', () => AG.forEach(a => {
  const w = W[a]; assert(w.emissiveMats.length >= 1, a);
  w.emissiveMats.forEach(m => assert(m.isMeshStandardMaterial && m.emissive.getHex() !== 0 && m.emissiveIntensity > 0, a));
  for (let i = 0; i < 60; i++) w.update(1 / 60, 'idle'); const lo = w.emissiveMats[0].emissive.r + w.emissiveMats[0].emissive.g + w.emissiveMats[0].emissive.b;
  for (let i = 0; i < 60; i++) w.update(1 / 60, 'attack'); const hi = w.emissiveMats[0].emissive.r + w.emissiveMats[0].emissive.g + w.emissiveMats[0].emissive.b;
  assert(hi > lo * 2, a + ' ' + lo + ' → ' + hi);
  const ei = w.emissiveMats.map(m => m.emissiveIntensity); w.update(0.016, 'charge'); assert.deepStrictEqual(w.emissiveMats.map(m => m.emissiveIntensity), ei, 'update must not fight the day/night ramp');
}));
test('ZEROX arcs: pooled lines, visible when attacking, none when idle', () => {
  const w = W.zerox; assert(w.arcs.pool.length >= 5);
  for (let i = 0; i < 30; i++) w.update(1 / 60, 'attack'); assert(w.arcs.pool.some(a => a.line.visible));
  for (let i = 0; i < 60; i++) w.update(1 / 60, 'idle'); assert(w.arcs.pool.every(a => !a.line.visible));
  const bb = new T.Box3(); w.arcs.pool.forEach(a => { for (let k = 0; k < a.arr.length; k += 3) if (a.arr[k + 1]) bb.expandByPoint(new T.Vector3(a.arr[k], a.arr[k + 1], a.arr[k + 2])); });
  assert(bb.min.y >= 0.1 && bb.max.y <= 0.83 && Math.abs(bb.min.x) < 0.05, 'arcs hug the blade');
});
test('ORACLE twisted orb staff (2026-11-30): gnarled shaft, clawed crown, pulsing orb, sacred rings', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'oracle' });
  const prof = window.attackProfileFor('oracle');
  assert.strictEqual(prof.weapon, 'twisted orb staff', 'agent ORACLE staff identity');
  assert.strictEqual(prof.clip, 'combo', 'existing combo clip kept');
  assert.strictEqual(prof.limb, 'right', 'existing right-hand rig kept');
  assert(w.staffSpec && w.staffSpec.agent === 'oracle' && w.staffSpec.twistedShaft === true && w.staffSpec.claws === 5, 'twisted shaft + 5-claw crown spec');
  assert(w.staffSpec.burls === 6 && w.staffSpec.diamondInlays === 5 && w.staffSpec.rings === 4 && w.staffSpec.spikeRings === 2, 'deep detail spec: burls, diamond inlays, 4 rings, 2 spike rings');
  assert(w.handleBox.containsPoint(w.grip.position), 'fist at grip origin inside handle');
  assert(w.orb && w.orbCore && w.castRings.length === 4 && w.orbSpikes, 'orb + core + 4 sacred rings + spikes');
  assert.strictEqual(w.orbStyle, 'violet'); assert.strictEqual(w.castPattern, 'torus-ring-stack');
  assert(w.arcs.pool.length >= 5, 'violet energy arc pool');
  for (let i = 0; i < 30; i++) w.update(1 / 60, 'attack');
  assert(w.arcs.pool.some(a => a.line.visible), 'arcs crackle on attack');
  for (let i = 0; i < 90; i++) w.update(1 / 60, 'idle');
  assert(w.arcs.pool.every(a => !a.line.visible), 'arcs settle when idle');
  assert(tris(w.group) < 3000, 'oracle tris ' + tris(w.group));
});
test('ORACLE orb customization (2026-11-30): styles, ice freeze 1s, projectile tradeoffs, cosmetic colour', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'oracle' });
  let s = w.projectileSpec();
  assert(s.style === 'violet' && s.size === 1 && s.speed === 1 && s.freezeSeconds === 0 && s.color === '#b05cff', 'violet default ' + JSON.stringify(s));
  s = w.setOrbStyle('fire');
  assert(s.style === 'fire' && s.status.type === 'burn' && s.freezeSeconds === 0 && s.color === '#ff5a1a', 'fire style ' + JSON.stringify(s));
  assert(w.emissiveMats.some(m => m.userData.emissiveBase.getHex() === 0xff5a1a), 'fire recolours orb');
  s = w.setCustomization({ style: 'ice', projectile: 'big' });
  assert(s.style === 'ice' && s.freezeSeconds === 1 && s.status.seconds === 1, 'ice freeze exactly 1s ' + JSON.stringify(s));
  assert(s.size === 1.5 && s.speed === 0.7, 'big bolt slower ' + JSON.stringify(s));
  s = w.setCustomization({ projectile: 'small' });
  assert(s.size === 0.7 && s.speed === 1.35 && s.freezeSeconds === 1, 'small bolt faster, freeze kept ' + JSON.stringify(s));
  const before = w.projectileSpec();
  s = w.setCustomization({ color: '#ff00ff' });
  assert(s.color === '#ff00ff' && s.size === before.size && s.speed === before.speed && s.freezeSeconds === 1, 'colour cosmetic only ' + JSON.stringify(s));
  s = w.setOrbStyle('plasma');
  assert(s.style === 'plasma' && s.pattern === 'vesica-spiral' && s.status.type === 'plasma' && s.freezeSeconds === 0, 'plasma style ' + JSON.stringify(s));
  // coordination: generic customization apply syncs into the staff on next update
  window.WorldWeaponCustomization.applyToWeapon(w, { style: 'ice', projectile: 'standard', color: '#7de8ff' });
  w.update(1 / 60, 'drawn');
  assert.strictEqual(w.projectileSpec().freezeSeconds, 1, 'generic ice apply syncs freeze 1s');
  assert.strictEqual(w.orbStyle, 'ice', 'generic apply syncs orb style');
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(w.projectileSpec())), 'staff spec carries no combat numbers or prices');
  // agent ORACLE stays distinct from the Forge archetype proposal
  assert.strictEqual(window.proposalNameFor('oracle-arch'), 'star orb staff', 'archetype proposal name separate');
  const arch = window.buildProposalWeapon({ THREE: T, archetype: 'oracle-arch' });
  assert(!arch.setCustomization && !arch.projectileSpec, 'archetype proposal untouched by agent staff customization');
});
test('ZEROX cyan energy blade (2026-11-30): ignite/extinguish, trail, styles + honest tradeoffs', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const prof = window.attackProfileFor('zerox');
  assert.strictEqual(prof.weapon, 'cyan energy blade');
  assert.strictEqual(prof.clip, 'heavy', 'existing heavy clip kept');
  assert.strictEqual(prof.limb, 'right', 'existing right-hand rig kept');
  assert(w.blade && w.blade.isGroup && w.trail && w.emitterGlow, 'blade group + trail + emitter exposed');
  assert(w.blade.visible && Math.abs(w.blade.scale.y - 1) < 1e-9, 'blade lit at standard length');
  assert(w.emissiveMats[0].userData.emissiveBase.getHex() === 0x19f0ff, 'default cyan core edge');
  // extinguish on sheathe state, ignite again on draw state
  w.drawn = false; for (let i = 0; i < 90; i++) w.update(1 / 60, 'idle');
  assert(w.bladeIgnite < 0.05 && !w.blade.visible, 'blade extinguishes when sheathed/idle');
  w.drawn = true; for (let i = 0; i < 90; i++) w.update(1 / 60, 'drawn');
  assert(w.bladeIgnite > 0.98 && w.blade.visible, 'blade ignites when drawn');
  // swing trail appears on attack and fades after
  for (let i = 0; i < 24; i++) { w.group.rotation.z = i * 0.12; w.update(1 / 60, 'attack'); }
  assert(w.trail.visible, 'energy trail visible mid-swing');
  for (let i = 0; i < 240; i++) w.update(1 / 60, 'idle');
  assert(!w.trail.visible, 'energy trail fades after the swing');
  w.group.rotation.set(0, 0, 0);
  // elemental styles: ice freezes exactly 1 second; fire/plasma carry no freeze
  w.setBladeStyle('ice'); assert.strictEqual(w.bladeFreezeSeconds, 1, 'ice freeze = 1s'); assert.strictEqual(w.freezeSeconds, 1);
  w.setBladeStyle('fire'); assert.strictEqual(w.bladeFreezeSeconds, 0, 'fire no freeze');
  assert(w.emissiveMats[0].userData.emissiveBase.r > w.emissiveMats[0].userData.emissiveBase.g, 'fire style reads ember');
  w.setBladeStyle('plasma'); assert.strictEqual(w.bladeStyle, 'plasma'); assert.strictEqual(w.bladeFreezeSeconds, 0);
  // length tradeoff: longer = faster swing read, slower reset, narrower arc (customization stats mirror)
  w.setBladeLength('long');
  assert(Math.abs(w.bladeLengthFactor - 1.2) < 1e-9 && w.swingReadFactor > 1, 'long blade faster read ' + w.swingReadFactor);
  assert(w.bladeRecoveryMul > 1 && w.bladeArcWidth < 1, 'long blade pays reset/arc cost');
  assert(Math.abs(w.blade.scale.y - 1.2) < 1e-6, 'long blade visibly longer');
  const longRead = w.swingReadFactor;
  w.setBladeLength('short'); assert(w.swingReadFactor < longRead && w.swingReadFactor < 1, 'short blade slower read');
  // size tradeoff: bigger blade reads slower at the same length
  w.setBladeLength('standard'); const stdRead = w.swingReadFactor;
  w.setBladeSize(1.4); assert(w.swingReadFactor < stdRead, 'bigger blade slower read ' + w.swingReadFactor);
  w.setBladeSize(1);
  // colour customization recolours the blade and glow
  w.setBladeColor('#ff00ff');
  assert.strictEqual(w.emissiveMats[0].userData.emissiveBase.getHex(), 0xff00ff, 'custom colour on blade');
  assert(w.glowMats.some(m => m.color.getHex() === 0xff00ff), 'custom colour on glow falloff');
  const c = w.customizeBlade({ style: 'ice', length: 'long', size: 1.2, color: '#7de8ff', projectile: 'big' });
  assert(c.style === 'ice' && c.freezeSeconds === 1 && c.lengthFactor === 1.2 && c.projectileSpeed < 1, 'customize bundle ' + JSON.stringify(c));
  assert(!/"(damage|dmg|hp|health)"/i.test(JSON.stringify(c)), 'weapon descriptor carries no combat numbers');
  assert(tris(w.group) < 3000, 'zerox tris ' + tris(w.group));
});
test('NEXUS beam: hidden idle/charge, shown on attack, length settable', () => {
  const w = W.nexus; w.update(0.016, 'charge'); assert(!w.beam.visible); w.beamLength = 20; w.update(0.016, 'attack'); assert(w.beam.visible && w.beam.scale.y === 20); w.update(0.016, 'drawn'); assert(!w.beam.visible);
});
test('NEXUS laser gun (owner 2026-11-28): hand-held gun identity, muzzle + impact glow ride the beam', () => {
  const w = W.nexus;
  assert.strictEqual(window.attackProfileFor('nexus').weapon, 'laser gun');
  assert(w.muzzle && w.muzzle.isObject3D, 'muzzle point exposed');
  assert(w.handleBox.containsPoint(w.grip.position), 'grip inside the gun handle');
  w.beamLength = 12; w.update(0.016, 'attack');
  assert(w.impact.visible, 'impact glow on attack');
  assert(Math.abs(w.impact.position.y - (0.32 + 12)) < 1e-6, 'impact at beam end ' + w.impact.position.y);
  w.update(0.016, 'idle'); assert(!w.impact.visible && !w.beam.visible, 'beam + impact off when idle');
  const bb = new T.Box3(); w.group.traverse(o => { if (o.isMesh && o !== w.impact && o.parent !== w.beam) bb.expandByObject(o); });
  const gl = bb.max.y - bb.min.y;
  assert(gl > 0.35 && gl < 0.6, 'gun length plausible ' + gl.toFixed(2));
});
test('NEXUS laser gun identity (2026-11-30): coils, emitter, charge read, sacred beam rings, aim/fire pose', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  const prof = window.attackProfileFor('nexus');
  assert.strictEqual(prof.weapon, 'laser gun'); assert.strictEqual(prof.pose, 'aim-fire'); assert.strictEqual(prof.limb, 'right'); assert.strictEqual(prof.clip, 'aimfire', 'aim-fire pose realized by the Aim_Fire clip (2026-12-01)');
  const spec = w.gunSpec();
  assert(spec.receiver && spec.coils >= 3 && spec.emitter && spec.chargeRead, 'gun spec ' + JSON.stringify(spec));
  assert.strictEqual(spec.beamPattern, 'sacred-ring-stack');
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(spec)), 'gun spec carries no combat numbers');
  for (let i = 0; i < 60; i++) w.update(1 / 60, 'charge');
  assert(w.aiming && w.chargeLevel > 0.9 && w.chargeRings.every(r => r.visible), 'aim pose charges the rings');
  assert(!w.beam.visible, 'no beam while aiming/charging');
  w.update(1 / 60, 'attack');
  assert(w.firing && w.beam.visible && w.beamRings.every(r => r.visible) && w.impactRing.visible, 'fire pose shows sacred beam rings');
  assert(w.recoil > 0, 'recoil pose on fire');
  const s = window.WorldWeaponCustomization.applyToWeapon(w, { style: 'ice', projectile: 'big', color: '#7de8ff' });
  assert.strictEqual(s.freezeSeconds, 1); assert.strictEqual(w.gunSpec().freezeSeconds, 1); assert.strictEqual(w.gunSpec().style, 'ice');
  assert(w.gunSpec().projectileSize > 1 && w.gunSpec().projectileSpeed < 1, 'bigger beam read travels slower');
});
test('lane05r6: setBeamAim ends beam + impact on the aimed surface; a miss hides impact; clear restores legacy', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  w.group.position.set(10, 5, -3); w.group.rotation.set(0.4, -0.7, 0.2); w.group.scale.setScalar(7 / 1.8); w.group.updateMatrixWorld(true);
  const pt = new T.Vector3(10 + 20 * (7 / 1.8), 5 + 4 * (7 / 1.8), -3);   // 20 m ahead, 4 m up (pitched case)
  w.setBeamAim(pt, true); w.update(0.016, 'attack');
  assert(w.beam.visible && w.impact.visible, 'beam + impact on aimed hit');
  const iw = w.impact.getWorldPosition(new T.Vector3());
  assert(iw.distanceTo(pt) < 1e-3, 'impact on the surface point: ' + iw.distanceTo(pt));
  const endW = w.beam.localToWorld(new T.Vector3(0, 1, 0));   // cylinder geometry spans 0..1 in beam space
  assert(endW.distanceTo(pt) < 1e-3, 'beam end on the surface point: ' + endW.distanceTo(pt));
  const mz = w.muzzle.getWorldPosition(new T.Vector3());
  assert(mz.distanceTo(iw) > 19 * (7 / 1.8), 'beam spans muzzle to surface, not the fixed 12 m');
  w.setBeamAim(pt, false); w.update(0.016, 'attack');
  assert(w.beam.visible && !w.impact.visible, 'miss: beam shown, no impact glow');
  w.clearBeamAim(); w.beamLength = 12; w.update(0.016, 'attack');
  assert(w.impact.visible && Math.abs(w.impact.position.y - 12.32) < 1e-6 && w.beam.quaternion.w === 1, 'legacy fixed-length read restored');
  w.group.position.set(0, 0, 0); w.group.rotation.set(0, 0, 0); w.group.scale.setScalar(1);
});
test('NEXUS beam finite guard (2026-12-03): invalid aim or beamLength falls back to the legacy beam, never NaNs', () => {
  const finiteBeam = (w, label) => {
    assert(w.beam.visible, label + ': beam shown');
    assert(Number.isFinite(w.beam.scale.x + w.beam.scale.y + w.beam.scale.z), label + ': beam scale finite ' + w.beam.scale.toArray());
    assert(Number.isFinite(w.impact.position.x + w.impact.position.y + w.impact.position.z), label + ': impact finite ' + w.impact.position.toArray());
    w.beamRings.forEach((r, i) => assert(Number.isFinite(r.scale.x + r.scale.y + r.scale.z), label + ': ring ' + i + ' finite'));
    assert(Number.isFinite(w.impactRing.scale.x + w.impactRing.scale.y + w.impactRing.scale.z), label + ': impact ring finite');
  };
  const w = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  // invalid aim points: no throw, legacy fixed-length beam (12 m, impact at 12.32), quaternion identity
  [null, undefined, {}, { x: NaN, y: 0, z: 0 }, { x: Infinity, y: 0, z: 0 }, { x: 1e308, y: 0, z: 0 }].forEach((p, i) => {
    w.setBeamAim(p, true); w.update(0.016, 'attack'); finiteBeam(w, 'invalid aim ' + i);
    assert(w.impact.visible && Math.abs(w.impact.position.y - 12.32) < 1e-6 && w.beam.quaternion.w === 1, 'invalid aim ' + i + ' uses legacy read, impact y ' + w.impact.position.y);
  });
  // a valid aim after invalid ones still ends on the surface (guard must not latch)
  w.setBeamAim(new T.Vector3(0, 20, 0), true); w.update(0.016, 'attack'); finiteBeam(w, 'valid aim after invalid');
  assert(Math.abs(w.impact.position.y - 20) < 1e-6, 'valid aim impact on surface ' + w.impact.position.y);
  // singular group transform (scale 0) must not poison the aim conversion
  const w0 = window.buildAgentWeapon({ THREE: T, agent: 'nexus' }); w0.group.scale.setScalar(0);
  w0.setBeamAim(new T.Vector3(0, 20, 0), true); w0.update(0.016, 'attack'); finiteBeam(w0, 'scale-0 aim');
  // invalid beamLength assignments normalize to the 12 m default; valid ones are untouched
  w.clearBeamAim();
  [NaN, Infinity, -Infinity, -5, 0, undefined, 'abc'].forEach((v, i) => {
    w.beamLength = v; w.update(0.016, 'attack'); finiteBeam(w, 'beamLength ' + i);
    assert.strictEqual(w.beamLength, 12, 'beamLength ' + i + ' normalized to 12, got ' + w.beamLength);
    assert(Math.abs(w.impact.position.y - 12.32) < 1e-6, 'beamLength ' + i + ' impact at default end');
  });
  w.beamLength = 20; w.update(0.016, 'attack'); assert.strictEqual(w.beam.scale.y, 20, 'valid beamLength 20 kept');
  // corrupted projectileSize cannot NaN the beam width
  w.projectileSize = -1; w.update(0.016, 'attack'); finiteBeam(w, 'projectileSize -1');
  w.projectileSize = Infinity; w.update(0.016, 'attack'); finiteBeam(w, 'projectileSize Infinity');
});
test('weapons projectile finite guard (2026-12-04): bad size/speed read as the standard bolt, never NaN a scale or phase', () => {
  const fin = (v) => Number.isFinite(v);
  // QUILL page beam + bolts: sqrt(-1) NaNed the beam, Infinity speed NaNed bolt phases
  [-1, Infinity, NaN, 0, 'abc'].forEach((v, i) => {
    const w = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
    w.projectileSize = v; w.update(0.016, 'attack');
    assert(fin(w.bookEnergy.beam.scale.x) && Math.abs(w.bookEnergy.beam.scale.x - 1) < 1e-9, 'quill size ' + i + ' beam at standard read, got ' + w.bookEnergy.beam.scale.x);
    w.bookEnergy.bolts.forEach((b, bi) => assert(fin(b.scale.x) && b.scale.x > 0, 'quill size ' + i + ' bolt ' + bi + ' positive finite, got ' + b.scale.x));
    assert.strictEqual(w.bookSpec().projectileSize, 1, 'quill size ' + i + ' spec cleaned');
    assert.strictEqual(w.bookEnergySpec().projectileSize, 1, 'quill size ' + i + ' energy spec cleaned');
  });
  const qs = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
  qs.projectileSpeed = Infinity; qs.update(0.016, 'attack'); qs.update(0.016, 'attack');
  qs.bookEnergy.bolts.forEach((b, bi) => assert(fin(b.position.x + b.position.y + b.position.z), 'quill speed Infinity bolt ' + bi + ' position finite ' + b.position.toArray()));
  assert.strictEqual(qs.bookSpec().projectileSpeed, 1, 'quill speed Infinity spec cleaned');
  // SHADDAI blast: sqrt(-1) NaNed the blast scale
  const s = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' });
  s.projectileSize = -1; s.update(0.016, 'attack');
  assert(fin(s.energy.blast.scale.x) && Math.abs(s.energy.blast.scale.x - 1) < 1e-9, 'shaddai size -1 blast at standard read, got ' + s.energy.blast.scale.x);
  assert.strictEqual(s.energySpec().projectileSize, 1, 'shaddai spec cleaned');
  // spec reports clean everywhere, incl. a tampered ORACLE stored spec
  const n = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  n.projectileSize = -1; n.projectileSpeed = Infinity;
  assert.strictEqual(n.gunSpec().projectileSize, 1, 'nexus spec size cleaned'); assert.strictEqual(n.gunSpec().projectileSpeed, 1, 'nexus spec speed cleaned');
  const z = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  z.projectileSize = NaN; z.projectileSpeed = -2;
  assert.strictEqual(z.bladeCustomization().projectileSize, 1, 'zerox spec size cleaned'); assert.strictEqual(z.bladeCustomization().projectileSpeed, 1, 'zerox spec speed cleaned');
  const o = window.buildAgentWeapon({ THREE: T, agent: 'oracle' });
  o.customStats = { projectileSize: Infinity, projectileSpeed: -2 };
  assert.strictEqual(o.projectileSpec().size, 1, 'oracle tampered size cleaned'); assert.strictEqual(o.projectileSpec().speed, 1, 'oracle tampered speed cleaned');
  // valid table values pass through bit-identical
  const qv = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
  qv.projectileSize = 1.5; qv.projectileSpeed = 0.7; qv.update(0.016, 'attack');
  assert(Math.abs(qv.bookEnergy.beam.scale.x - Math.sqrt(1.5)) < 1e-9, 'quill valid size kept ' + qv.bookEnergy.beam.scale.x);
  assert.strictEqual(qv.bookSpec().projectileSize, 1.5, 'quill valid spec size kept'); assert.strictEqual(qv.bookSpec().projectileSpeed, 0.7, 'quill valid spec speed kept');
  const sv = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' });
  sv.projectileSize = 1.5; sv.update(0.016, 'attack');
  assert(Math.abs(sv.energy.blast.scale.x - Math.sqrt(1.5)) < 1e-9, 'shaddai valid size kept ' + sv.energy.blast.scale.x);
});
test('QUILL book and quill feather (2026-11-30): floating book, turning pages, cast glyph, ink seam', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
  const prof = window.attackProfileFor('quill');
  assert.strictEqual(prof.weapon, 'book and quill feather'); assert.strictEqual(prof.pose, 'cast'); assert.strictEqual(prof.limb, 'right');
  assert(w.book && w.book.isGroup && w.bookPages.length === 3 && w.inkGlyph, 'book + pages + glyph built');
  assert(w.handleBox.containsPoint(w.grip.position), 'feather grip stays inside the handle');
  const spec = w.bookSpec();
  assert(spec.book && spec.feather && spec.floating && spec.pages === 3, 'book spec ' + JSON.stringify(spec));
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(spec)), 'book spec carries no combat numbers');
  const p0 = w.bookPages[0].rotation.y;
  for (let i = 0; i < 20; i++) w.update(1 / 60, 'charge');
  assert(w.inkGlyph.visible, 'cast glyph gathers in charge');
  assert(Math.abs(w.bookPages[0].rotation.y - p0) > 0.01, 'pages turn while casting');
  w._drawnChanged(false); assert.strictEqual(w.book.visible, false, 'book hides when sheathed');
  w._drawnChanged(true); assert.strictEqual(w.book.visible, true, 'book returns when drawn');
  const s = window.WorldWeaponCustomization.applyToWeapon(w, { style: 'ice', color: '#7de8ff' });
  assert.strictEqual(s.freezeSeconds, 1); assert.strictEqual(w.bookSpec().freezeSeconds, 1); assert.strictEqual(w.bookSpec().style, 'ice');
});
test('QUILL book energy (2026-11-30): pages emit, feather directs beam/bolts/glyph burst', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
  const spec = w.bookEnergySpec();
  assert.strictEqual(spec.origin, 'book-pages'); assert.strictEqual(spec.director, 'quill-feather');
  assert.deepStrictEqual(spec.attacks, ['page-beam', 'page-bolts', 'glyph-burst']);
  assert.strictEqual(spec.pattern, 'sacred-page-ring');
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(spec)), 'book energy spec carries no combat numbers');
  assert(w.bookEnergy && w.bookEnergy.emitters.length === 2 && w.bookEnergy.streams.length === 3 && w.bookEnergy.bolts.length === 3 && w.bookEnergy.burstRings.length === 3, 'page emitters + streams + bolts + burst rings built');
  const y0 = w.book.position.y;
  for (let i = 0; i < 45; i++) w.update(1 / 60, 'charge');
  assert(Math.abs(w.book.position.y - y0) > 0.001, 'book floats with hover bob');
  assert(w.bookEnergy.group.visible && w.bookEnergy.core.visible && w.bookEnergy.streams.every(s => s.a.visible && s.b.visible), 'charge gathers page streams to the feather');
  assert(!w.bookEnergy.beam.visible && w.bookEnergy.bolts.every(b => !b.visible), 'beam and bolts wait for attack');
  w.update(1 / 60, 'attack');
  assert(w.bookEnergy.beam.visible && w.bookEnergy.bolts.every(b => b.visible) && w.bookEnergy.burstRings.every(r => r.visible), 'attack releases beam, bolts and glyph burst');
  const boltY = w.bookEnergy.bolts[0].position.y;
  for (let i = 0; i < 12; i++) w.update(1 / 60, 'attack');
  assert(Math.abs(w.bookEnergy.bolts[0].position.y - boltY) > 0.01, 'bolts travel along the feather cast line');
  w._drawnChanged(false);
  assert(!w.bookEnergy.group.visible && !w.bookEnergy.beam.visible && w.bookEnergy.bolts.every(b => !b.visible), 'sheathe hides book energy');
  w._drawnChanged(true);
  const s = window.WorldWeaponCustomization.applyToWeapon(w, { style: 'ice', projectile: 'big', color: '#7de8ff' });
  assert.strictEqual(s.freezeSeconds, 1); assert.strictEqual(w.bookEnergySpec().freezeSeconds, 1); assert.strictEqual(w.bookEnergySpec().projectileSize, 1.5); assert.strictEqual(w.bookEnergySpec().projectileSpeed, 0.7);
  assert(tris(w.group) < 3000, 'quill tris ' + tris(w.group));
});
test('QUILL book draw merge (2026-12-03): static book detail merged per material, detail tris kept', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'quill' });
  const countMeshes = (root) => { let n = 0; root.traverse(o => { if (o.isMesh) n++; }); return n; };
  const visibleMeshes = (root) => { let n = 0; root.traverse(o => { if (o.isMesh) { let p = o, vis = true; while (p) { if (p.visible === false) { vis = false; break; } p = p.parent; } if (vis) n++; } }); return n; };
  assert(countMeshes(w.group) <= 42, 'quill meshes ' + countMeshes(w.group) + ' (static book detail must merge per material, was 61)');
  assert(countMeshes(w.inkGlyph) <= 3, 'glyph meshes ' + countMeshes(w.inkGlyph) + ' (spokes must merge, was 7)');
  w.update(1 / 60, 'drawn'); assert(visibleMeshes(w.group) <= 24, 'drawn visible meshes ' + visibleMeshes(w.group) + ' (was 38)');
  w.update(1 / 60, 'attack'); assert(visibleMeshes(w.group) <= 42, 'attack visible meshes ' + visibleMeshes(w.group) + ' (was 61)');
  const t = tris(w.group); assert(t > 2700 && t < 3000, 'detail tris kept after merge ' + t);
  w.setInkStyle('ice');
  const cols = new Set(); w.inkGlyph.traverse(o => { if (o.isMesh) cols.add(o.material.color.getHex()); });
  assert(cols.has(0x7de8ff) && cols.has(0xe8c45c), 'glyph still alternates ice/gold ' + [...cols].map(c => c.toString(16)).join(','));
});
test('PIKADON hammer smash (2026-11-30): impact rings + ground-wave spec, ice seam', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'pikadon' });
  const prof = window.attackProfileFor('pikadon');
  assert.strictEqual(prof.pose, 'hammer-smash'); assert.strictEqual(prof.clip, 'heavy'); assert.strictEqual(prof.limb, 'left');
  const spec = w.smashSpec();
  assert.strictEqual(spec.move, 'hammer-smash'); assert.strictEqual(spec.groundWaves, 3); assert.strictEqual(spec.crackReads, true); assert.strictEqual(spec.dust, true);
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(spec)), 'smash spec carries no combat numbers');
  assert(w.smash && w.smash.impactRings.length === 3 && w.smash.impactSparks.length === 6, 'smash impact FX built');
  for (let i = 0; i < 20; i++) w.update(1 / 60, 'charge');
  assert(w.smash.impactCore.visible && w.smash.impactRings.every(r => r.visible), 'charge gathers at the hammer face');
  w.update(1 / 60, 'attack');
  assert(w.smash.impactRings.every(r => r.visible), 'attack bursts impact rings');
  const ringScale = w.smash.impactRings[0].scale.x;
  for (let i = 0; i < 10; i++) w.update(1 / 60, 'attack');
  assert(w.smash.impactRings[0].scale.x > ringScale, 'impact rings expand on smash');
  const s = window.WorldWeaponCustomization.applyToWeapon(w, { style: 'ice', color: '#7de8ff' });
  assert.strictEqual(s.freezeSeconds, 1); assert.strictEqual(w.smashSpec().freezeSeconds, 1); assert.strictEqual(w.smashSpec().style, 'ice');
  assert(tris(w.group) < 3000, 'pikadon tris ' + tris(w.group));
});
test('SHADDAI energy signature (2026-11-30): blasts, shockwaves, elemental reads, no physical weapon', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' });
  const prof = window.attackProfileFor('shaddai');
  assert.strictEqual(prof.weapon, 'energy blasts and shockwaves'); assert.strictEqual(prof.pose, 'energy-cast'); assert.strictEqual(prof.limb, 'left');
  const spec = w.energySpec();
  assert.strictEqual(spec.physicalWeapon, false);
  assert.deepStrictEqual(spec.moves, ['palm-blast', 'shockwave', 'elemental-burst']);
  assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify(spec)), 'energy spec carries no combat numbers');
  w.setEnergyMove('palm-blast'); w.update(1 / 60, 'attack');
  assert(w.energy.blast.visible, 'palm blast fires on attack');
  w.setEnergyMove('shockwave'); w.update(1 / 60, 'attack');
  assert(w.energy.shockRings.every(r => r.visible) && !w.energy.blast.visible, 'shockwave rings expand instead of the blast cone');
  w.setEnergyMove('elemental-burst'); for (let i = 0; i < 30; i++) w.update(1 / 60, 'attack');
  assert(w.arcs.pool.some(a => a.line.visible), 'elemental burst arcs live');
  assert.strictEqual(w.setEnergyStyle('ice').freezeSeconds, 1, 'ice read freezes exactly 1s');
  assert.strictEqual(w.setEnergyStyle('lightning').style, 'lightning');
  assert.strictEqual(w.setEnergyStyle('fire').style, 'fire');
  const s = window.WorldWeaponCustomization.applyToWeapon(w, { style: 'plasma', color: '#19f0ff' });
  assert.strictEqual(s.freezeSeconds, 0); assert.strictEqual(w.energySpec().style, 'lightning', 'plasma customization reads as lightning energy');
});
test('QUILL ink trail appears on attack and fades after', () => {
  const w = W.quill; for (let i = 0; i < 20; i++) { w.group.rotation.z = i * 0.1; w.update(1 / 60, 'attack'); } assert(w.trail.visible);
  for (let i = 0; i < 200; i++) w.update(1 / 60, 'idle'); assert(!w.trail.visible); w.group.rotation.set(0, 0, 0);
});
test('TURTLE flail verlet stays bounded under abuse', () => {
  const w = W.turtle, c = w.chain, st = ['idle', 'drawn', 'attack', 'charge'];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let f = 0; f < 4000; f++) {
    if (f % 7 === 0) { w.group.position.set((rnd() - 0.5) * 40, (rnd() - 0.5) * 40, (rnd() - 0.5) * 40); w.group.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); }
    if (f === 2000) w.group.scale.setScalar(7 / 1.8);
    const dt = f % 97 === 0 ? 5 : f % 53 === 0 ? -1 : f % 31 === 0 ? NaN : rnd() * 0.05;
    w.update(dt, st[(f >> 6) % 4]);
    for (let i = 0; i < c.count; i++) {
      const x = c.points[i * 3] - c.anchor.x, y = c.points[i * 3 + 1] - c.anchor.y, z = c.points[i * 3 + 2] - c.anchor.z, d = Math.hypot(x, y, z);
      assert(Number.isFinite(d) && d <= i * c.linkLength * c.scale * 1.001 + 1e-4, 'frame ' + f + ' pt ' + i + ' d=' + d);
    }
  }
  w.group.position.set(0, 0, 0); w.group.rotation.set(0, 0, 0); w.group.scale.setScalar(1);
  for (let i = 0; i < 600; i++) w.update(1 / 60, 'idle');
  const tip = c.points[(c.count - 1) * 3 + 1] - c.anchor.y; assert(tip < -c.length * 0.9, 'hangs under gravity ' + tip);
});
test('TURTLE plasma weapon (2026-11-30): plasma flail + shape forms + styles, presentation only', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'turtle' });
  assert.strictEqual(window.attackProfileFor('turtle').weapon, 'plasma shape flail');
  assert.deepStrictEqual(w.plasmaForms.map(f => f.id), ['flail', 'blade', 'shield', 'whip']);
  assert(w.plasmaForms.every(f => f.proposal === true && !('price' in f) && !('sparks' in f)), 'shape gating/pricing stays PROPOSAL, no Sparks invented');
  assert.strictEqual(w.plasmaForm, 'flail');
  const vis = () => { const o = {}; w.group.traverse(x => { if (x.isInstancedMesh) o.links = x.visible; }); return o; };
  ['blade', 'shield', 'whip', 'flail'].forEach(f => {
    w.setPlasmaForm(f);
    for (let i = 0; i < 24; i++) w.update(1 / 60, 'drawn');
    assert.strictEqual(w.plasmaForm, f, 'form ' + f);
    let ballVis = false, bladeVis = false, shieldVis = false, whipVis = false;
    w.group.traverse(x => {
      if (x.isMesh && x.geometry && x.geometry.type === 'IcosahedronGeometry' && x.parent && x.parent !== w.group) ballVis = ballVis || x.parent.visible;
    });
    assert.strictEqual(vis().links, f === 'flail' || f === 'whip', f + ' chain visibility');
    assert.strictEqual(ballVis, f === 'flail', f + ' ball visibility');
  });
  assert.strictEqual(w.setPlasmaForm('bogus'), 'flail', 'unknown form ignored');
  // styles: fire/ice/plasma; ice freezes 1 second (Israel 2026-11-30)
  w.setPlasmaStyle('ice'); assert.strictEqual(w.plasmaFreezeSeconds, 1, 'ice freeze = 1s');
  w.setPlasmaStyle('fire'); assert.strictEqual(w.plasmaFreezeSeconds, 0, 'fire no freeze');
  assert(w.emissiveMats.some(m => m.emissive.r > 0.5), 'fire style recolours plasma');
  w.setPlasmaStyle('plasma');
  // size/speed tradeoff: bigger = slower
  w.setPlasmaSize(1.6); assert(w.plasmaSpeedFactor < 1, 'bigger slower ' + w.plasmaSpeedFactor);
  w.setPlasmaSize(0.7); assert(w.plasmaSpeedFactor > 1, 'smaller faster ' + w.plasmaSpeedFactor);
  w.setPlasmaSize(1);
  // colour customization
  w.setPlasmaColor('#ff00ff'); assert(w.emissiveMats.some(m => m.emissive.r > 0.5 && m.emissive.b > 0.5), 'custom colour applied');
  const c = w.customizePlasma({ form: 'blade', style: 'ice', size: 1.2 });
  assert(c.form === 'blade' && c.style === 'ice' && c.freezeSeconds === 1 && c.speedFactor < 1, 'customize bundle ' + JSON.stringify(c));
  assert(tris(w.group) < 3000, 'turtle tris ' + tris(w.group));
});
test('update() allocates nothing (no THREE access, flat heap)', () => {
  const states = ['idle', 'drawn', 'attack', 'charge'];
  const run = (n) => { for (let i = 0; i < n; i++) for (const a of AG) { W[a].group.rotation.y = i * 0.01; W[a].update(1 / 60, states[(i >> 5) & 3]); } };
  run(3000); touched = []; watching = true; run(200); watching = false;
  assert.strictEqual(touched.length, 0, 'update touched THREE.' + touched.slice(0, 5).join(', THREE.'));
  gc(); gc(); const h0 = process.memoryUsage().heapUsed; run(20000); gc(); gc(); const dh = process.memoryUsage().heapUsed - h0;
  console.log('       heap delta over 140k updates: ' + (dh / 1024).toFixed(1) + ' KB');
  assert(dh < 256 * 1024, 'heap grew ' + dh);
});

// ── bones: real Meshy v6 rigs, parsed from the GLB JSON chunk (no loader, no browser) ─────────────────
function rigFromGlb(file, rootScale) {
  const b = fs.readFileSync(file), j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
  const joints = new Set(); (j.skins || []).forEach(s => s.joints.forEach(i => joints.add(i)));
  const objs = j.nodes.map((n, i) => { const o = joints.has(i) ? new T.Bone() : new T.Object3D(); o.name = n.name;
    if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); return o; });
  j.nodes.forEach((n, i) => (n.children || []).forEach(c => objs[i].add(objs[c])));
  const root = new T.Group(); j.scenes[0].nodes.forEach(i => root.add(objs[i])); root.scale.setScalar(rootScale || 1); root.updateMatrixWorld(true);
  return { root, names: j.nodes.filter((n, i) => joints.has(i)).map(n => n.name) };
}
const RIGS = ['zerox', 'nexus'].map(a => path.join(__dirname, '..', '..', 'fal-assets', 'characters', a, a + '-rigged.glb'));
test('real Meshy v6 bone names: RightHand/LeftHand found, grip lands on the hand, blade points forward', () => {
  RIGS.forEach(f => {
    const { root, names } = rigFromGlb(f); console.log('       ' + path.basename(f) + ': ' + names.join(' '));
    assert(names.includes('RightHand'));
    assert.strictEqual(window.findHandBone(root, 'right').name, 'RightHand'); assert.strictEqual(window.findHandBone(root, 'left').name, 'LeftHand');
    const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox' }), att = window.attachWeapon(w, root, { hand: 'right' });
    assert(att && att.hand.name === 'RightHand' && att.chest.name === 'Spine', 'chest ' + (att && att.chest && att.chest.name));
    root.updateMatrixWorld(true);
    const g = w.grip.getWorldPosition(new T.Vector3()), h = att.hand.getWorldPosition(new T.Vector3()), d = g.distanceTo(h);
    assert(d > 0.05 && d < 0.13, 'grip ' + d.toFixed(3) + ' m from wrist');
    const tip = w.group.localToWorld(new T.Vector3(0, 0.8, 0)).sub(g).normalize();
    assert(tip.dot(att.forward) > 0.9, 'blade forward ' + tip.dot(att.forward));
    const bb = new T.Box3().setFromObject(w.group); assert(bb.max.y - bb.min.y < 1.2 && bb.getSize(new T.Vector3()).length() > 0.9, 'metre scale on a cm-armature');
    window.sheatheWeapon(w); settleMount(w); root.updateMatrixWorld(true);
    const sg = w.grip.getWorldPosition(new T.Vector3()), ch = att.chest.getWorldPosition(new T.Vector3());
    assert(w.group.parent === att.backMount && sg.distanceTo(ch) < 0.35 && sg.clone().sub(ch).dot(att.forward) < -0.05, 'sheathed on the back');
    window.drawWeapon(w); settleMount(w); assert(w.group.parent === att.handMount && w.drawn);
  });
});
test('host-scaled body (U = 7/1.8 units/m): weapon scales with it; NEXUS laser gun points forward from the fist', () => {
  const U = 7 / 1.8, { root } = rigFromGlb(RIGS[1], U), w = window.buildAgentWeapon({ THREE: T, agent: 'nexus' }), att = window.attachWeapon(w, root, {});
  root.updateMatrixWorld(true);
  const bar = w.group.localToWorld(new T.Vector3(0, 0.32, 0)).sub(w.group.localToWorld(new T.Vector3())).normalize();
  assert(bar.dot(att.forward) > 0.9, 'laser-gun barrel forward ' + bar.dot(att.forward));
  const len = w.group.localToWorld(new T.Vector3(0, 1, 0)).distanceTo(w.group.localToWorld(new T.Vector3())); assert(Math.abs(len - U) < 1e-3, 'scale ' + len);
  window.sheatheWeapon(w); settleMount(w); assert(w.group.parent === att.backMount, 'laser gun holsters on the back');
  const s = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' }); window.attachWeapon(s, root, { hand: 'left', sheathed: true });
  assert(!s.group.visible && s._att.hand.name === 'LeftHand'); window.drawWeapon(s); assert(s.group.visible);
});
test('Mixamo, UAL2, Blender, Biped naming + named-socket fallback', () => {
  const mk = (names) => { const r = new T.Group(); let p = r; names.forEach(n => { const b = new T.Bone(); b.name = n; b.position.set(0, 0.1, 0); p.add(b); p = b; }); return r; };
  assert.strictEqual(window.findHandBone(mk(['mixamorig:Hips', 'mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand', 'mixamorig:RightHandIndex1']), 'right').name, 'mixamorig:RightHand');
  assert.strictEqual(window.findHandBone(mk(['mixamorig1_Hips', 'mixamorig1_LeftHand']), 'left').name, 'mixamorig1_LeftHand');
  assert.strictEqual(window.findHandBone(mk(['pelvis', 'spine_01', 'spine_03', 'upperarm_r', 'lowerarm_r', 'hand_r', 'index_01_r']), 'right').name, 'hand_r');
  assert.strictEqual(window.findHandBone(mk(['pelvis', 'upperarm_l', 'lowerarm_l', 'hand_l']), 'left').name, 'hand_l');
  assert.strictEqual(window.findHandBone(mk(['root', 'hand.R', 'hand.L']), 'right').name, 'hand.R');
  assert.strictEqual(window.findHandBone(mk(['Bip01', 'Bip01 R Hand']), 'right').name, 'Bip01 R Hand');
  const sock = new T.Group(); const o = new T.Object3D(); o.name = 'socket_hand_r'; sock.add(o); assert.strictEqual(window.findHandBone(sock, 'right'), o);
  const custom = new T.Group(); const c = new T.Object3D(); c.name = 'GunMount'; custom.add(c); assert.strictEqual(window.findHandBone(custom, 'right', 'GunMount'), c);
  assert.strictEqual(window.findHandBone(mk(['Hips', 'Spine', 'Head']), 'right'), null);
  const w = window.buildAgentWeapon({ THREE: T, agent: 'oracle' }); assert.strictEqual(window.attachWeapon(w, mk(['Hips', 'Head'])), null);
  const w2 = window.buildAgentWeapon({ THREE: T, agent: 'pikadon' }), att = window.attachWeapon(w2, mk(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'upperarm_r', 'lowerarm_r', 'hand_r']));
  assert(att && att.hand.name === 'hand_r' && att.chest.name === 'spine_03');
});
test('attach finite guards (2026-12-03): bad scale/forward fail closed or fall back, never NaN mounts', () => {
  const mkRig = (scale) => {
    const root = new T.Group(); const mk = (name, x, y, z) => { const b = new T.Bone(); b.name = name; b.position.set(x, y, z); return b; };
    const hips = mk('Hips', 0, 1, 0), spine = mk('Spine', 0, 0.2, 0), arm = mk('RightArm', 0.2, 0.2, 0), fore = mk('RightForeArm', 0.25, 0, 0), hand = mk('RightHand', 0.25, 0, 0);
    root.add(hips); hips.add(spine); spine.add(arm); arm.add(fore); fore.add(hand); root.scale.setScalar(scale); root.updateMatrixWorld(true); return root;
  };
  const finiteMount = (att) => att && att.handMount.scale.toArray().every(isFinite) && att.handMount.quaternion.toArray().every(isFinite) && att.handMount.position.toArray().every(isFinite);
  const w1 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert(finiteMount(window.attachWeapon(w1, mkRig(1), { hand: 'right', unitsPerMetre: NaN })), 'NaN unitsPerMetre falls back to root scale');
  const w2 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert(finiteMount(window.attachWeapon(w2, mkRig(1), { hand: 'right', forward: new T.Vector3(NaN, 0, 0) })), 'NaN forward falls back to derived facing');
  const w3 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert.strictEqual(window.attachWeapon(w3, mkRig(0), { hand: 'right' }), null, 'zero-scale skeleton cannot host a weapon');
  const w4 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert.strictEqual(window.attachWeapon(w4, mkRig(NaN), { hand: 'right' }), null, 'NaN-scale skeleton cannot host a weapon');
  const w5 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert(finiteMount(window.attachWeapon(w5, mkRig(2), { hand: 'right' })), 'valid scaled rig still attaches');
});
test('hide mount travel stays in the palm (2026-12-04): a moving hand cannot arc SHADDAI energy out of the fist', () => {
  const root = new T.Group(); const mk = (name, x, y, z) => { const b = new T.Bone(); b.name = name; b.position.set(x, y, z); return b; };
  const hips = mk('Hips', 0, 1, 0), spine = mk('Spine', 0, 0.2, 0), arm = mk('RightArm', 0.2, 0.2, 0), fore = mk('RightForeArm', 0.25, 0, 0), hand = mk('RightHand', 0.25, 0, 0);
  root.add(hips); hips.add(spine); spine.add(arm); arm.add(fore); fore.add(hand); root.updateMatrixWorld(true);
  const w = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' });
  const att = window.attachWeapon(w, root, { hand: 'right', sheathed: true });
  assert(att && w.sheathe.mode === 'hide' && !w.group.visible, 'hide weapon starts seated invisible in the palm');
  window.drawWeapon(w);
  const fromPos = w.grip.getWorldPosition(new T.Vector3());
  arm.rotation.z = 0.6; root.updateMatrixWorld(true);   // the clip hand moves during the 0.24 s travel
  const toPos = att.handMount.getWorldPosition(new T.Vector3());
  assert(fromPos.distanceTo(toPos) > 0.05, 'setup: hand actually moved ' + fromPos.distanceTo(toPos).toFixed(3));
  window.stepWeaponMountTransition(w, 0.06);
  const gripW = w.grip.getWorldPosition(new T.Vector3());
  const segDist = new T.Line3(fromPos, toPos).closestPointToPoint(gripW, true, new T.Vector3()).distanceTo(gripW);
  assert(segDist < 0.005, 'hide grip rides the palm segment, off-segment by ' + segDist.toFixed(4));
  assert(window.mountTransitionState(w) && w.group.visible, 'travel still active and visible mid-draw');
  settleMount(w); assert(w.group.parent === att.handMount && w.drawn && w.group.visible, 'hide weapon lands drawn in the hand');
});
test('hit-stop wiring (2026-12-06): weapon fx clock dips on contact, mount/rigging dt untouched, fails open', () => {
  const ctrl = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const hs = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  assert.strictEqual(window.weaponHitStopState(hs), null, 'hit-stop armed before contact');
  hs.hitStop('kill');
  assert(window.weaponHitStopState(hs) && window.weaponHitStopState(hs).outcome === 'kill', 'hit-stop not armed');
  for (let i = 0; i < 6; i++) { ctrl.update(0.01, 'drawn'); hs.update(0.01, 'drawn'); }
  assert(hs.gain < ctrl.gain - 0.03, 'fx clock did not dip: hs gain ' + hs.gain.toFixed(3) + ' vs ctrl ' + ctrl.gain.toFixed(3));
  for (let i = 0; i < 30; i++) hs.update(0.01, 'drawn');
  assert.strictEqual(window.weaponHitStopState(hs), null, 'hit-stop did not expire');
  assert(hs.gain > 0.95, 'fx clock did not recover: gain ' + hs.gain.toFixed(3));
  const bare = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const keep = window.WorldAttackFx; window.WorldAttackFx = null;
  bare.hitStop('hit'); bare.update(0.01, 'drawn');
  assert.strictEqual(window.weaponHitStopState(bare), null, 'missing fx module did not fail open');
  window.WorldAttackFx = keep;
  return 'kill dip recovered to gain ' + hs.gain.toFixed(2) + ', fail-open without fx module';
});
test('palette override recolours the glow', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox', palette: { glow: 0xff0000 } }); w.update(0.5, 'drawn');
  const e = w.emissiveMats.find(m => m.emissive.r > 0); assert(e.emissive.r > 0 && e.emissive.g === 0 && e.emissive.b === 0);
});
test('attack profiles (pass11): every agent has a weapon identity + a baked clip that reads with it; phases map to weapon states', () => {
  const BAKED = ['attack1', 'attack2', 'heavy', 'kick', 'combo', 'aimfire'];
  AG.forEach(a => { const p = window.attackProfileFor(a); assert(p && p.weapon && BAKED.includes(p.clip), a + ' profile ' + JSON.stringify(p)); });
  assert.strictEqual(window.attackProfileFor('nobody'), null);
  assert.strictEqual(window.weaponStateForPhase('windup'), 'charge');
  assert.strictEqual(window.weaponStateForPhase('strike'), 'attack');
  assert.strictEqual(window.weaponStateForPhase('recover'), 'drawn');
  assert.strictEqual(window.weaponStateForPhase('bogus'), 'idle');
});
test('phase-driven weapon FX (pass11): NEXUS beam only in strike, ORACLE orb charges in windup', () => {
  const nx = W.nexus;
  nx.update(0.016, window.weaponStateForPhase('windup')); assert(!nx.beam.visible, 'no beam in windup');
  nx.update(0.016, window.weaponStateForPhase('strike')); assert(nx.beam.visible, 'beam in strike');
  nx.update(0.016, window.weaponStateForPhase('recover')); assert(!nx.beam.visible, 'beam off in recovery');
  const orc = W.oracle;
  for (let i = 0; i < 60; i++) orc.update(1 / 60, window.weaponStateForPhase('windup'));
  assert(orc.orb.scale.x > 1.1, 'oracle orb charged during windup: ' + orc.orb.scale.x.toFixed(2));
  for (let i = 0; i < 60; i++) orc.update(1 / 60, window.weaponStateForPhase('recover'));
  assert(Math.abs(orc.orb.scale.x - 1) < 0.05, 'oracle orb settles in recovery: ' + orc.orb.scale.x.toFixed(2));
});
test('combat r3 arsenal: 15 second proposals, fist at origin, head at far +Y, labelled proposals', () => {
  assert.strictEqual(window.ARSENAL_IDS.length, 15);
  window.ARSENAL_IDS.forEach(id => {
    const w = window.buildArsenalWeapon({ THREE: T, id });
    assert.strictEqual(w.proposal, true, id);
    assert.strictEqual(w.unlocked, false, id);
    assert(w.handleBox && w.handleBox.containsPoint(w.grip.position), id + ' grip inside handle');
    assert(Math.abs(w.grip.position.y) < 1e-9, id + ' grip at origin');
    const bb = new T.Box3().setFromObject(w.group);
    assert(bb.max.y >= 0.3, id + ' head reaches +Y ' + bb.max.y.toFixed(2));
    assert(bb.min.y >= -0.3, id + ' butt short ' + bb.min.y.toFixed(2));
    assert(tris(w.group) < 3000, id + ' tris ' + tris(w.group));
  });
});
test('combat r3 shields: grip inside handle, face forward +Y, block flash state', () => {
  assert.deepStrictEqual(window.SHIELD_KINDS, ['buckler', 'tower', 'aegis']);
  window.SHIELD_KINDS.forEach(kind => {
    const sh = window.buildShield({ THREE: T, kind });
    assert(sh.handleBox && sh.handleBox.containsPoint(sh.grip.position), kind + ' grip inside handle');
    const bb = new T.Box3().setFromObject(sh.group);
    assert(bb.max.y > 0.02 && bb.min.y < -0.02, kind + ' face/handle straddle grip ' + bb.min.y.toFixed(3) + '..' + bb.max.y.toFixed(3));
    assert(bb.max.z - bb.min.z > 0.2, kind + ' shield height ' + (bb.max.z - bb.min.z).toFixed(2));
    sh.update(0.016, 'block'); assert(sh.flash.visible && sh.flash.material.opacity > 0, kind + ' block flash');
    for (let i = 0; i < 40; i++) sh.update(1 / 60, 'idle');
    assert(!sh.flash.visible, kind + ' flash settles');
  });
});
test('combat r3 shield rigging: attachShield lands on the left hand', () => {
  const { root } = rigFromGlb(RIGS[0]);
  const sh = window.buildShield({ THREE: T, kind: 'tower' });
  const att = window.attachShield(sh, root, {});
  assert(att && att.hand.name === 'LeftHand', 'shield on LeftHand');
  root.updateMatrixWorld(true);
  const g = sh.grip.getWorldPosition(new T.Vector3()), h = att.hand.getWorldPosition(new T.Vector3());
  assert(g.distanceTo(h) > 0.05 && g.distanceTo(h) < 0.13, 'shield grip at fist ' + g.distanceTo(h).toFixed(3));
  const face = sh.group.localToWorld(new T.Vector3(0, 1, 0)).sub(g).normalize();
  assert(face.dot(att.forward) > 0.9, 'shield face forward ' + face.dot(att.forward).toFixed(3));
});
test('all-weapons detail pass (2026-11-30): every council/proposal/arsenal/shield carries named detail', () => {
  AG.forEach(a => {
    const w = window.buildAgentWeapon({ THREE: T, agent: a });
    assert(w.detailSpec && (w.detailSpec.detailPass === '2026-11-30' || w.detailSpec.detailPass === '2026-12-01') && w.detailSpec.features.length >= 4, a + ' detailSpec');
    assert(tris(w.group) > 900 && tris(w.group) < 3000, a + ' detail tris ' + tris(w.group));
  });
  window.PROPOSAL_ARCHETYPES.forEach(a => {
    const w = window.buildProposalWeapon({ THREE: T, archetype: a });
    assert.strictEqual(w.proposal, true, a + ' remains proposal');
    assert(w.detailSpec && w.detailSpec.features.length >= 4, a + ' detailSpec');
    assert(tris(w.group) > 900 && tris(w.group) < 3000, a + ' detail tris ' + tris(w.group));
  });
  window.ARSENAL_IDS.forEach(id => {
    const w = window.buildArsenalWeapon({ THREE: T, id });
    assert.strictEqual(w.proposal, true, id + ' remains proposal');
    assert.strictEqual(w.unlocked, false, id + ' unlock unchanged');
    assert(w.detailSpec && w.detailSpec.features.length >= 4, id + ' detailSpec');
    assert(tris(w.group) > 1000 && tris(w.group) < 3000, id + ' detail tris ' + tris(w.group));
  });
  window.SHIELD_KINDS.forEach(kind => {
    const sh = window.buildShield({ THREE: T, kind });
    assert(sh.detailSpec && sh.detailSpec.features.length >= 5, kind + ' detailSpec');
    assert(tris(sh.group) > 900 && tris(sh.group) < 3000, kind + ' detail tris ' + tris(sh.group));
  });
});
test('all-weapons customization seams (2026-11-30): ice freeze 1s descriptor, no combat numbers or prices', () => {
  const C = window.WorldWeaponCustomization;
  const samples = [
    window.buildAgentWeapon({ THREE: T, agent: 'nexus' }),
    window.buildAgentWeapon({ THREE: T, agent: 'pikadon' }),
    window.buildAgentWeapon({ THREE: T, agent: 'quill' }),
    window.buildAgentWeapon({ THREE: T, agent: 'shaddai' }),
    window.buildProposalWeapon({ THREE: T, archetype: 'vanguard' }),
    window.buildArsenalWeapon({ THREE: T, id: 'nexus-prism-lance' }),
    window.buildShield({ THREE: T, kind: 'aegis' })
  ];
  samples.forEach(w => {
    const s = C.applyToWeapon(w, { style: 'ice', length: 'long', projectile: 'big', color: '#7de8ff' });
    assert.strictEqual(s.freezeSeconds, 1, w.agent + ' stats freeze');
    assert.strictEqual(w.freezeSeconds, 1, w.agent + ' seam freeze');
    assert.strictEqual(w.customStyle, 'ice', w.agent + ' seam style');
    assert.strictEqual(w.customProjectileSize, 1.5, w.agent + ' big projectile descriptor');
    assert.strictEqual(w.customProjectileSpeed, 0.7, w.agent + ' big projectile slower descriptor');
    assert(!/"(damage|dmg|hp|health|sparks|price)"/i.test(JSON.stringify({ detail: w.detailSpec, custom: w.customization, status: w.customStatus })), w.agent + ' carries no combat numbers or prices');
  });
});
test('customization visual seams fail closed on bad stats/colour (2026-12-05)', () => {
  const badStats = { freezeSeconds: Infinity, reach: NaN, projectileSize: undefined, projectileSpeed: -1, recoveryMul: NaN, arcWidth: 0 };
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  zx.applyCustomizationVisual({ style: 'ice', color: 'not-a-colour' }, badStats);
  const bc = zx.bladeCustomization();
  assert.strictEqual(bc.freezeSeconds, 1, 'ice freeze survives bad stats ' + JSON.stringify(bc));
  assert(Number.isFinite(bc.recoveryMul) && bc.recoveryMul > 0 && Number.isFinite(bc.arcWidth) && bc.arcWidth > 0, 'blade tradeoffs finite ' + JSON.stringify(bc));
  assert.strictEqual(bc.projectileSize, 1, 'bad projectile size reads standard');
  assert.strictEqual(bc.projectileSpeed, 1, 'bad projectile speed reads standard');
  const nx = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  nx.applyCustomizationVisual({ style: 'fire' }, badStats);   // missing colour must not throw
  assert.strictEqual(nx.gunSpec().freezeSeconds, 0, 'fire bad stats freeze refused');
  nx.update(0.016, 'attack');
  assert(Number.isFinite(nx.beam.scale.x + nx.beam.scale.y + nx.beam.scale.z), 'beam finite after bad stats');
  const pk = window.buildAgentWeapon({ THREE: T, agent: 'pikadon' });
  pk.applyCustomizationVisual({ style: 'ice', color: '#zzzzzz' }, badStats);
  assert.strictEqual(pk.smashSpec().freezeSeconds, 1, 'hammer ice freeze survives bad stats');
});
test('weapon clocks self-heal on poisoned time/chargeT; negative unitsPerMetre refused (2026-12-05)', () => {
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  zx.chargeT = NaN; zx.update(0.016, 'charge');
  assert(Number.isFinite(zx.chargeT) && zx.chargeT > 0, 'chargeT heals ' + zx.chargeT);
  let nan = 0; zx.group.traverse(o => { if (o.scale && !Number.isFinite(o.scale.x + o.scale.y + o.scale.z)) nan++; });
  assert.strictEqual(nan, 0, 'no NaN scales after heal');
  zx.time = Infinity; zx.update(0.016, 'attack');
  assert(Number.isFinite(zx.time), 'time heals ' + zx.time);
  zx.time = 5; zx.chargeT = 0.5; zx.update(0.016, 'charge');
  assert(Math.abs(zx.time - 5.016) < 1e-9 && Math.abs(zx.chargeT - 0.516) < 1e-9, 'valid clocks bit-identical');
  const root = new T.Group(); const chest = new T.Bone(); chest.name = 'chest'; root.add(chest);
  const arm = new T.Bone(); arm.name = 'upperarm_r'; chest.add(arm);
  const fore = new T.Bone(); fore.name = 'forearm_r'; arm.add(fore);
  const hand = new T.Bone(); hand.name = 'hand_r'; fore.add(hand);
  const w2 = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  window.attachWeapon(w2, root, { hand: 'right', unitsPerMetre: -100 });
  assert(w2._att && w2._att.unitsPerMetre > 0, 'negative unitsPerMetre falls back to root scale, got ' + (w2._att && w2._att.unitsPerMetre));
});
test('weapon glow/mount state self-heals on poisoned gain/flicker/dt/transition (2026-12-05)', () => {
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const emSum = () => zx.emissiveMats.reduce((s, m) => s + m.emissive.r + m.emissive.g + m.emissive.b, 0);
  zx.gain = NaN; zx.update(0.016, 'attack');
  assert(Number.isFinite(zx.gain) && Number.isFinite(emSum()), 'NaN gain heals, emissive finite: gain ' + zx.gain + ' em ' + emSum());
  zx.gain = Infinity; zx.update(0.016, 'attack');
  assert(Number.isFinite(emSum()) && emSum() < 20, 'Infinity gain cannot blow emissive: ' + emSum());
  zx.gain = 1e308; zx.update(0.016, 'attack');
  assert(Number.isFinite(emSum()) && emSum() < 20, 'huge finite gain cannot blow emissive: ' + emSum());
  zx.flicker = NaN; zx.gain = 1; zx.update(0.016, 'drawn');
  assert(Number.isFinite(emSum()), 'NaN flicker heals: ' + emSum());
  zx.glowMats.forEach(m => assert(Number.isFinite(m.opacity), 'glow opacity finite'));
  zx.time = 2; zx.update('0.05', 'drawn');
  assert.strictEqual(typeof zx.time, 'number', 'string dt never concatenates into the clock: ' + typeof zx.time);
  assert(Math.abs(zx.time - 2.05) < 1e-9, 'numeric-string dt advances numerically: ' + zx.time);
  zx.update('abc', 'drawn'); assert(Math.abs(zx.time - 2.05) < 1e-9, 'bad dt reads as the frozen frame');
  zx.gain = 0.35; zx.flicker = 1; zx.update(0.016, 'idle');
  assert(Math.abs(zx.gain - 0.35) < 1e-12, 'valid gain path bit-identical (idle target 0.35): ' + zx.gain);
  const sh = window.buildShield({ THREE: T, kind: 'buckler' });
  sh.blockT = NaN; sh.update(0.016, 'idle');
  assert.strictEqual(sh.state, 'idle', 'NaN blockT reads idle');
  assert(Number.isFinite(sh.flash.scale.x) && Number.isFinite(sh.flash.material.opacity), 'shield flash finite after NaN blockT');
  const { root } = rigFromGlb(RIGS[0]);
  const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox' }), att = window.attachWeapon(w, root, { hand: 'right' });
  window.sheatheWeapon(w);
  const tr = w.group.userData._mountTransition; assert(tr, 'transition armed');
  tr.t = NaN; tr.dur = NaN; tr.fromGripFrac = NaN; tr.fromScale = NaN;
  window.stepWeaponMountTransition(w, 1 / 60);
  assert(Number.isFinite(w.group.position.x + w.group.position.y + w.group.position.z), 'poisoned transition never NaNs the weapon position');
  settleMount(w); root.updateMatrixWorld(true);
  assert(w.group.parent === att.backMount, 'poisoned transition still lands sheathed on the back');
});
test('weapon clocks stay bounded on huge finite time/chargeT (2026-12-06)', () => {
  const finiteTransforms = (w, label) => {
    let bad = 0;
    w.group.traverse(o => {
      const vals = [];
      if (o.position) vals.push(o.position.x, o.position.y, o.position.z);
      if (o.scale) vals.push(o.scale.x, o.scale.y, o.scale.z);
      if (o.rotation) vals.push(o.rotation.x, o.rotation.y, o.rotation.z);
      if (o.quaternion) vals.push(o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w);
      if (vals.some(v => !Number.isFinite(v))) bad++;
    });
    assert.strictEqual(bad, 0, label + ' non-finite transforms ' + bad);
  };
  AG.forEach(a => {
    const w = window.buildAgentWeapon({ THREE: T, agent: a });
    w.time = 1e308; w.chargeT = 1e308; w.update(0.016, 'charge');
    assert(w.time >= 0 && w.time < Math.PI * 40, a + ' time bounded ' + w.time);
    assert(w.chargeT <= 1.5, a + ' chargeT capped ' + w.chargeT);
    finiteTransforms(w, a + ' charge');
    w.time = 1e308; w.update(0.016, 'attack');
    finiteTransforms(w, a + ' attack');
  });
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  zx.time = 5; zx.chargeT = 0.5; zx.update(0.016, 'charge');
  assert(Math.abs(zx.time - 5.016) < 1e-9 && Math.abs(zx.chargeT - 0.516) < 1e-9, 'valid clocks bit-identical');
  const sh = window.buildShield({ THREE: T, kind: 'buckler' });
  sh.blockT = 1e308; sh.update(0.016, 'idle');
  assert.strictEqual(sh.state, 'idle', 'huge finite blockT reads idle');
  assert(Number.isFinite(sh.flash.scale.x) && Number.isFinite(sh.flash.material.opacity) && Number.isFinite(sh.group.position.z), 'shield flash finite after huge blockT');
});
test('prototype-named ids fail closed in builders/styles/lookups (2026-12-06)', () => {
  // Inherited Object members are not table entries: 'constructor' built a
  // geometry-less proposal/shield, threw the wrong error for agents, and
  // returned functions from the profile/phase/name lookups.
  ['constructor', 'toString', '__proto__'].forEach(id => {
    assert.throws(() => window.buildAgentWeapon({ THREE: T, agent: id }), /unknown agent/, id + ' agent refused');
    assert.throws(() => window.buildProposalWeapon({ THREE: T, archetype: id }), /unknown archetype/, id + ' archetype refused');
    assert.throws(() => window.buildArsenalWeapon({ THREE: T, id }), /unknown id/, id + ' arsenal refused');
    assert.throws(() => window.buildShield({ THREE: T, kind: id }), /unknown kind/, id + ' shield refused');
    assert.strictEqual(window.attackProfileFor(id), null, id + ' profile null');
    assert.strictEqual(window.weaponStateForPhase(id), 'idle', id + ' phase idle');
    assert.strictEqual(window.proposalNameFor(id), null, id + ' proposal name null');
    assert.strictEqual(window.arsenalNameFor(id), null, id + ' arsenal name null');
  });
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  zx.setBladeStyle('constructor');
  assert.strictEqual(zx.bladeStyle, 'plasma', 'zerox style fallback plasma, got ' + zx.bladeStyle);
  assert.strictEqual(zx.bladeFreezeSeconds, 0, 'zerox fallback freeze 0');
  zx.setBladeStyle('ice');
  assert.strictEqual(zx.bladeStyle, 'ice', 'valid zerox style unchanged');
  assert.strictEqual(zx.bladeFreezeSeconds, 1, 'valid zerox freeze unchanged');
  const orc = window.buildAgentWeapon({ THREE: T, agent: 'oracle' });
  const os = orc.setCustomization({ style: 'constructor', projectile: 'constructor' });
  assert.strictEqual(os.style, 'violet', 'oracle style kept, got ' + os.style);
  assert.strictEqual(os.projectile, 'standard', 'oracle projectile kept, got ' + os.projectile);
  assert.strictEqual(os.freezeSeconds, 0, 'oracle fallback freeze 0');
  const tu = window.buildAgentWeapon({ THREE: T, agent: 'turtle' });
  assert.strictEqual(tu.setPlasmaStyle('constructor'), 'plasma', 'turtle style fallback plasma');
  assert.strictEqual(tu.plasmaStyle, 'plasma', 'turtle style stored plasma');
  assert.strictEqual(tu.setPlasmaStyle('ice'), 'ice', 'valid turtle style unchanged');
  assert.strictEqual(tu.plasmaFreezeSeconds, 1, 'valid turtle freeze unchanged');
  // valid lookups bit-identical
  assert.strictEqual(window.attackProfileFor('zerox').weapon, 'cyan energy blade', 'valid profile unchanged');
  assert.strictEqual(window.weaponStateForPhase('strike'), 'attack', 'valid phase unchanged');
  assert.strictEqual(window.arsenalNameFor('zerox-storm-tanto'), 'storm tanto', 'valid arsenal name unchanged');
});

test('customization seam caps huge-finite freeze/status/projectile (2026-12-06)', () => {
  // A tampered stats object with 1e308 freeze/status/projectile rode the wrapper
  // into every spec and w.freezeSeconds (freezeNearest caps the effect at 4 s,
  // but the spec lied); the counterpart head/bolt scaled to 1e308.
  const bad = { style: 'ice', freezeSeconds: 1e308, recoveryMul: NaN, arcWidth: 'x', projectileSize: 1e308, projectileSpeed: 1e308, reach: 1e308, status: { type: 'freeze', seconds: 1e308, ticks: 1e6, read: 'frozen' } };
  AG.forEach(a => {
    const w = window.buildAgentWeapon({ THREE: T, agent: a });
    w.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, bad);
    assert.strictEqual(w.freezeSeconds, 10, a + ' freeze capped at 10, got ' + w.freezeSeconds);
    assert.deepStrictEqual(w.customStatus, { type: 'freeze', seconds: 1, read: 'frozen', ticks: 0 }, a + ' status healed ' + JSON.stringify(w.customStatus));
    assert(w.customProjectileSize === 10, a + ' projectile size capped at 10, got ' + w.customProjectileSize);
    assert(w.customProjectileSpeed === 10, a + ' projectile speed capped at 10, got ' + w.customProjectileSpeed);
    assert(w.customReach === 10, a + ' reach capped at 10, got ' + w.customReach);
  });
  // spec reads report the capped values, never 1e308
  const zx = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  zx.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, bad);
  const bc = zx.bladeCustomization();
  assert.strictEqual(bc.freezeSeconds, 10, 'blade spec freeze capped');
  assert.strictEqual(bc.projectileSize, 10, 'blade spec size capped');
  assert.strictEqual(bc.projectileSpeed, 10, 'blade spec speed capped');
  assert.strictEqual(bc.status.seconds, 1, 'blade status seconds healed');
  assert.strictEqual(bc.recoveryMul, 1, 'blade recovery healed');
  assert.strictEqual(bc.arcWidth, 1, 'blade arc healed');
  const nx = window.buildAgentWeapon({ THREE: T, agent: 'nexus' });
  nx.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, bad);
  assert.strictEqual(nx.gunSpec().freezeSeconds, 10, 'gun spec freeze capped');
  assert.strictEqual(nx.gunSpec().projectileSize, 10, 'gun spec size capped');
  // valid paths bit-identical: real ice stats through the normal entry
  const wz = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const ok = window.WorldWeaponCustomization.applyToWeapon(wz, { style: 'ice', length: 'long', projectile: 'big', color: '#7de8ff' });
  assert.strictEqual(ok.freezeSeconds, 1, 'valid ice freeze unchanged');
  assert.strictEqual(ok.projectileSize, 1.5, 'valid big bolt size unchanged');
  assert.strictEqual(ok.projectileSpeed, 0.7, 'valid big bolt speed unchanged');
  assert.strictEqual(ok.reach, 1.2, 'valid long reach unchanged');
  assert.deepStrictEqual(ok.status, { type: 'freeze', seconds: 1, ticks: 0, read: 'frozen solid' }, 'valid ice status unchanged');
  assert.strictEqual(wz.freezeSeconds, 1, 'valid weapon freeze unchanged');
  assert.strictEqual(wz.customProjectileSize, 1.5, 'valid weapon size unchanged');
});

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
