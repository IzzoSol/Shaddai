// node tools/tests/world-survival-gear.test.cjs — survival gear (2026-11-30)
const assert = require('assert');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

function freshEnv(failSave) {
  const store = {};
  global.localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { if (failSave && k === 'shd_survival_gear_v1') throw new Error('quota'); store[k] = v; }
  };
  const inv = {}, perks = {};
  global.ShdInv = { get: id => inv[id] || 0, add: (id, n) => { inv[id] = (inv[id] || 0) + n; }, perk: k => perks[k] || 0, setPerk: (k, v) => { perks[k] = v; } };
  global.WorldGear = { _owned: {}, _eq: {}, owned() { return Object.keys(this._owned).map(id => ({ id })); }, equip(id) { this._eq[id === 'ember-boots' ? 'boots' : 'shield'] = id; return { ok: true }; }, unequip(slot) { delete this._eq[slot]; return { ok: true }; }, lavaResist() { return this._eq.boots === 'ember-boots' ? 0.65 : 0; } };
  global.WorldGadgets = { _has: {}, has(id) { return !!this._has[id]; }, use(id) { return { ok: true, msg: id + ' used' }; } };
  delete require.cache[require.resolve('../../public/world-realm-hazards.js')];
  require('../../public/world-realm-hazards.js');
  delete require.cache[require.resolve('../../public/world-clothing-fit.js')];
  require('../../public/world-clothing-fit.js');
  delete require.cache[require.resolve('../../public/world-survival-gear.js')];
  require('../../public/world-survival-gear.js');
  return { SG: global.WorldSurvivalGear, inv, perks };
}

t('catalog: full set present, no prices invented anywhere', () => {
  const { SG } = freshEnv();
  const ids = SG.CATALOG.map(c => c.id);
  ['buckler', 'tower', 'aegis', 'dressing-spray', 'cell-regen', 'tl-nano-patch', 'dive-mask', 'dive-tank', 'poison-mask', 'ice-jacket', 'ice-boots', 'ember-boots'].forEach(id => assert.ok(ids.includes(id), id));
  SG.CATALOG.forEach(c => { assert.strictEqual(c.price, undefined, c.id + ' must not invent a price'); assert.ok(c.protects && c.where, c.id + ' plain read'); });
});

t('new numeric sizes are PROPOSAL-labelled; existing values untouched', () => {
  const { SG } = freshEnv();
  const tank = SG.CATALOG.find(c => c.id === 'dive-tank');
  assert.ok(tank.proposal && tank.proposal.tankAirSec > 0, 'tank air is a labelled proposal');
  assert.strictEqual(SG.BREATH_SEC, 25, 'existing breath 25s unchanged');
  assert.strictEqual(SG.CATALOG.find(c => c.id === 'ember-boots').proposal, undefined, 'ember boots keep Armory tuning');
});

t('nano patch heal stays undefined and refuses plainly', () => {
  const { SG } = freshEnv();
  assert.strictEqual(SG.state().nanoHeal, null);
  const r = SG.useHealthPack('tl-nano-patch', {});
  assert.strictEqual(r.ok, false); assert.ok(/not set/.test(r.msg));
});

t('defined health packs delegate to the existing gadget values', () => {
  const { SG } = freshEnv();
  assert.strictEqual(SG.useHealthPack('dressing-spray', {}).ok, true);
  assert.strictEqual(SG.useHealthPack('cell-regen', {}).ok, true);
});

t('equip is grant-gated and transactional with rollback on save failure', () => {
  const { SG } = freshEnv();
  assert.strictEqual(SG.equip('dive-tank').ok, false, 'not owned yet');
  assert.strictEqual(SG.grant('dive-tank').ok, true);
  assert.strictEqual(SG.equip('dive-tank').ok, true);
  assert.strictEqual(SG.equipped().tank, 'dive-tank');
  const bad = freshEnv(true);
  bad.SG.grant('poison-mask');
  const r = bad.SG.equip('poison-mask');
  assert.strictEqual(r.ok, false); assert.strictEqual(bad.SG.equipped().mask, undefined, 'rolled back');
});

t('protection reads run through the real hazard rules', () => {
  const { SG } = freshEnv();
  SG.grant('poison-mask'); SG.equip('poison-mask');
  const g = SG.gearForHazards();
  assert.strictEqual(g.masks.gas, 10, 'proposal mask-gas level');
  const read = SG.protectionRead('castle-gas');
  assert.ok(/blocks \d+%/.test(read), read);
  const bare = freshEnv().SG.protectionRead('castle-gas');
  assert.ok(/Need gas mask level 10/.test(bare), bare);
});

t('air system: breath first, then tank only with mask+tank worn, surface refills', () => {
  const { SG } = freshEnv();
  let st = { breath: 0.01, tank: 1 };
  let r = SG.breathStep(st, 1, { underwater: true });
  assert.strictEqual(r.drowning, true, 'no gear = drowning when breath ends');
  SG.grant('dive-mask'); SG.grant('dive-tank'); SG.equip('dive-mask'); SG.equip('dive-tank');
  st = { breath: 0, tank: 1 };
  r = SG.breathStep(st, 9, { underwater: true });
  assert.strictEqual(r.onTank, true); assert.ok(Math.abs(r.tank - 0.9) < 1e-9, '90s proposal tank drains 9s -> 0.9');
  r = SG.breathStep({ breath: 0, tank: 0 }, 1, { underwater: true });
  assert.strictEqual(r.drowning, true, 'empty tank drowns');
  r = SG.breathStep({ breath: 0.5, tank: 0.5 }, 1, { underwater: false });
  assert.ok(r.breath > 0.5 && r.tank > 0.5, 'surface refills');
});

t('shields and lava boots equip through the Armory seam', () => {
  const { SG } = freshEnv();
  global.WorldGear._owned = { buckler: 1, 'ember-boots': 1 };
  assert.strictEqual(SG.equip('buckler').ok, true);
  assert.strictEqual(SG.equip('ember-boots').ok, true);
  assert.strictEqual(SG.gearForHazards().resist.fire, 0.65, 'existing Armory resist');
  assert.strictEqual(SG.unequip('boots').ok, true);
  assert.strictEqual(SG.gearForHazards().resist.fire, 0);
});

t('detail pass: worn visuals are deep, fitted, flowing, and boots fully cover feet', () => {
  const THREE = require('../ual/node_modules/three/build/three.cjs');
  const { SG } = freshEnv();
  global.WorldGear._owned = { tower: 1, 'ember-boots': 1 };
  ['dive-mask', 'dive-tank', 'ice-jacket', 'ice-boots', 'poison-mask'].forEach(id => { SG.grant(id); SG.equip(id); });
  SG.equip('tower');
  const av = new THREE.Group();
  const bone = (name, x, y, z, parent) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); (parent || av).add(b); return b; };
  bone('Hips', 0, 0.95, 0); bone('Spine02', 0, 1.32, 0); bone('Head', 0, 1.58, 0);
  bone('LeftArm', 0.24, 1.42, 0); bone('LeftForeArm', 0.42, 1.2, 0.02); bone('LeftHand', 0.5, 0.98, 0.04);
  bone('RightArm', -0.24, 1.42, 0); bone('RightForeArm', -0.42, 1.2, 0.02); bone('RightHand', -0.5, 0.98, 0.04);
  const lf = bone('LeftFoot', 0.12, 0.12, 0); bone('LeftToeBase', 0, -0.06, 0.14, lf);
  const rf = bone('RightFoot', -0.12, 0.12, 0); bone('RightToeBase', 0, -0.06, 0.14, rf);
  const scene = new THREE.Scene();
  const built = SG.build({ THREE, scene, height: 1.8, getAvatar: () => av });
  built.update(0.016);
  const d = built.detailSpec;
  assert.strictEqual(d.detailPass, '2026-11-30-r2');
  assert.ok(d.counts.diveMask.meshes >= 28, 'dive mask detail ' + d.counts.diveMask.meshes);
  assert.ok(d.counts.tank.meshes >= 32, 'tank detail ' + d.counts.tank.meshes);
  assert.ok(d.counts.poison.meshes >= 24, 'poison detail ' + d.counts.poison.meshes);
  assert.ok(d.counts.jacket.meshes >= 32, 'jacket detail ' + d.counts.jacket.meshes);
  assert.ok(d.counts.iceBoots.meshes >= 20 && d.counts.lavaBoots.meshes >= 20, 'boot detail');
  assert.ok(d.counts.tower.meshes >= 14, 'shield detail ' + d.counts.tower.meshes);
  assert.strictEqual(d.bootCoverage.proof.ice.ok, true, JSON.stringify(d.bootCoverage.proof.ice.margins));
  assert.strictEqual(d.bootCoverage.proof.lava.ok, true, JSON.stringify(d.bootCoverage.proof.lava.margins));
  assert.ok(d.bootCoverage.ice.toeZ >= 0.28 && d.bootCoverage.ice.soleY <= -0.11 && d.bootCoverage.ice.width >= 0.17 && d.bootCoverage.ice.shaftTopY >= 0.11, 'boot envelope covers foot');
  assert.ok(d.clothing.flowParts >= 8 && d.clothing.bubbles >= 12, 'flow + bubbles registered');
  assert.strictEqual(built.state().sleevesFollowArms, true, 'sleeves follow arm bones');
  const boot = scene.getObjectByName('ice-boot-left');
  assert.ok(boot && boot.visible, 'left ice boot visible');
  const seatMargins = built.state().bootSeats && built.state().bootSeats['ice-boot-left'];
  assert.ok(seatMargins && seatMargins.sole >= 0 && seatMargins.sole <= 0.03, 'boot sole seated on the foot sole, no float: ' + JSON.stringify(seatMargins));
  assert.ok(boot.position.y < 0.135, 'boot origin seated at the ankle, sole margin carries the proof: ' + boot.position.y);
  assert.ok(boot.position.z + d.bootCoverage.ice.toeZ > 0.14, 'boot toe covers past toe bone');
  const jacket = scene.getObjectByName('ice-jacket-detail');
  assert.ok(jacket.position.y > 1.2 && jacket.position.y + 0.06 < 1.5, 'jacket seated on the chest, collar below the chin: ' + jacket.position.y);
});

console.log(pass + ' passed');
