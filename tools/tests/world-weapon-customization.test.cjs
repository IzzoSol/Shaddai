'use strict';
// tools/tests/world-weapon-customization.test.cjs — public/world-weapon-customization.js.
// Run: node tools/tests/world-weapon-customization.test.cjs < /dev/null
const path = require('path'), assert = require('assert');
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
global.window = {};
require(path.join(__dirname, '..', '..', 'public', 'world-weapon-customization.js'));
require(path.join(__dirname, '..', '..', 'public', 'world-weapons.js'));
const C = window.WorldWeaponCustomization;
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); } };
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('styles: base, fire, ice, plasma all present', () => {
  assert.deepStrictEqual(Object.keys(C.STYLES).sort(), ['base', 'fire', 'ice', 'plasma']);
});

test('ice freezes for exactly 1 second (Israel)', () => {
  assert.strictEqual(C.STYLES.ice.status.seconds, 1);
  assert.strictEqual(C.stats({ style: 'ice' }).freezeSeconds, 1);
  assert.strictEqual(C.stats({ style: 'fire' }).freezeSeconds, 0);
});

test('fire leaves a burn read; no damage numbers anywhere in the system', () => {
  const s = C.stats({ style: 'fire' });
  assert.strictEqual(s.status.type, 'burn');
  assert(s.status.seconds > 0 && s.status.ticks > 0);
  const blob = JSON.stringify({ styles: C.STYLES, lengths: C.LENGTHS, projectiles: C.PROJECTILES, sample: C.stats({ style: 'plasma', length: 'long', projectile: 'big' }) });
  assert(!/"(damage|dmg|hp|health)"/i.test(blob), 'combat core owns damage numbers');
});

test('every non-base style pairs its gain with a cost', () => {
  ['fire', 'ice', 'plasma'].forEach(k => {
    const st = C.STYLES[k];
    assert(st.recoveryMul > 1 || st.chargeMul > 1, k + ' has no cost');
    assert(st.gain && st.cost && st.gain !== st.cost, k + ' plain gain/cost words');
  });
  assert.strictEqual(C.STYLES.base.recoveryMul, 1);
  assert.strictEqual(C.STYLES.base.chargeMul, 1);
});

test('longer blade: farther reach, faster tip, slower reset, narrower arc', () => {
  const sh = C.stats({ length: 'short' }), sd = C.stats({ length: 'standard' }), lo = C.stats({ length: 'long' });
  assert(lo.reach > sd.reach && sd.reach > sh.reach);
  assert(lo.tipSpeed > sd.tipSpeed && sd.tipSpeed > sh.tipSpeed, 'longer = faster tip');
  assert(lo.recoveryMul > sd.recoveryMul && sd.recoveryMul > sh.recoveryMul, 'longer = slower reset');
  assert(lo.arcWidth < sd.arcWidth && sd.arcWidth < sh.arcWidth, 'longer = narrower arc');
});

test('plasma bolts: bigger is slower, smaller is faster, size x speed bounded', () => {
  const sm = C.stats({ style: 'plasma', projectile: 'small' }), sd = C.stats({ style: 'plasma', projectile: 'standard' }), bg = C.stats({ style: 'plasma', projectile: 'big' });
  assert(bg.projectileSize > sd.projectileSize && sd.projectileSize > sm.projectileSize);
  assert(bg.projectileSpeed < sd.projectileSpeed && sd.projectileSpeed < sm.projectileSpeed, 'bigger = slower');
  [sm, sd, bg].forEach(s => assert(s.projectileSize * s.projectileSpeed <= 1.1, 'product ' + (s.projectileSize * s.projectileSpeed)));
});

test('power budget: every style x length x projectile combo stays inside the cap', () => {
  let max = 0, min = Infinity;
  Object.keys(C.STYLES).forEach(style => Object.keys(C.LENGTHS).forEach(length => Object.keys(C.PROJECTILES).forEach(projectile => {
    const s = C.stats({ style, length, projectile });
    max = Math.max(max, s.powerIndex); min = Math.min(min, s.powerIndex);
    assert(s.powerIndex <= C.POWER_CAP, style + '/' + length + '/' + projectile + ' power ' + s.powerIndex);
    assert(s.powerIndex >= 0.8, style + '/' + length + '/' + projectile + ' too weak ' + s.powerIndex);
  })));
  console.log('       powerIndex range ' + min.toFixed(3) + '..' + max.toFixed(3) + ' (cap ' + C.POWER_CAP + ')');
});

test('colour is cosmetic only: stats identical across colours', () => {
  const a = C.stats({ style: 'ice', length: 'long', projectile: 'big', color: '#19f0ff' });
  const b = C.stats({ style: 'ice', length: 'long', projectile: 'big', color: '#ff7a1a' });
  ['reach', 'tipSpeed', 'arcWidth', 'recoveryMul', 'chargeMul', 'projectileSize', 'projectileSpeed', 'freezeSeconds', 'powerIndex'].forEach(k => assert(near(a[k], b[k]), k));
  assert.strictEqual(a.color, '#19f0ff'); assert.strictEqual(b.color, '#ff7a1a');
});

test('normalize: invalid style/length/colour fall back safely', () => {
  const c = C.normalize({ style: 'lava', length: 'huge', projectile: 'mega', color: 'red' });
  assert.deepStrictEqual([c.style, c.length, c.projectile], ['base', 'standard', 'standard']);
  assert(/^#[0-9a-f]{6}$/.test(c.color));
  assert.strictEqual(C.normalize({ color: '#ABCDEF' }).color, '#abcdef');
});

test('describe: plain words name the gain and the cost before applying', () => {
  const ice = C.describe({ style: 'ice', length: 'long' }).join(' ');
  assert(/freeze the target for 1 second/.test(ice) && /15% longer to reset/.test(ice) && /resets slower/.test(ice));
  const plasma = C.describe({ style: 'plasma', projectile: 'big' }).join(' ');
  assert(/fire plasma bolts/.test(plasma) && /travel slower/.test(plasma) && /20% longer to charge/.test(plasma));
  assert(/Colour is looks only/.test(C.describe({}).join(' ')));
  assert(/not set yet/.test(C.describe({}).join(' ')), 'pricing stays proposal');
});

test('applyToWeapon recolours a real ZEROX blade and stores the spec', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  const s = C.applyToWeapon(w, { style: 'ice', length: 'long', color: '#ff7a1a' });
  assert.strictEqual(s.freezeSeconds, 1);
  assert.strictEqual(w.customization.color, '#ff7a1a');
  const e = w.emissiveMats[0];
  assert.strictEqual(e.userData.emissiveBase.getHex(), 0xff7a1a, 'emissive base recoloured');
  w.update(0.5, 'attack');
  assert(e.emissive.r > 0 && e.emissive.g > 0 && e.emissive.b < e.emissive.r, 'ember read after update');
  assert(w.glowMats.every(m => m.color.getHex() === 0xff7a1a), 'glow mats recoloured');
  assert.strictEqual(w.bladeLengthFactor, 1.2, 'ZEROX blade mirrors long length visually');
  assert.strictEqual(w.bladeFreezeSeconds, 1, 'ZEROX blade carries the ice freeze descriptor');
  assert(w.swingReadFactor > 1 && w.bladeRecoveryMul > 1, 'long blade faster read with reset cost');
});

test('signature seams: ZEROX blade, NEXUS laser gun, TURTLE plasma forms, ORACLE staff, QUILL book, SHADDAI energy', () => {
  assert.strictEqual(C.signatureFor('zerox').weapon, 'blade');
  assert.strictEqual(C.signatureFor('nexus').weapon, 'laser gun');
  assert.deepStrictEqual(C.signatureFor('turtle').forms, ['flail', 'blade', 'shield', 'whip']);
  assert.strictEqual(C.signatureFor('oracle').weapon, 'staff');
  assert.strictEqual(C.signatureFor('quill').weapon, 'book and quill feather');
  assert.deepStrictEqual(C.signatureFor('shaddai').forms, ['palm-blast', 'shockwave', 'elemental-burst']);
  assert.strictEqual(C.signatureFor('nobody'), null);
  ['zerox', 'nexus', 'turtle', 'oracle', 'quill', 'shaddai'].forEach(a => {
    const w = window.buildAgentWeapon({ THREE: T, agent: a });
    const s = C.applyToWeapon(w, { style: 'plasma', color: C.signatureFor(a).defaultColor });
    assert(s && w.customization.style === 'plasma', a);
    w.update(0.016, 'attack');
  });
});

test('serialize round-trips; tampered saves fall back', () => {
  const c = { style: 'fire', length: 'short', projectile: 'small', color: '#e8c45c', form: 'whip' };
  assert.deepStrictEqual(C.deserialize(C.serialize(c)), C.normalize(c));
  assert.strictEqual(C.deserialize('{"style":"lava"}').style, 'base');
  assert.strictEqual(C.deserialize('not json').style, 'base');
});

test('status seam: statusOnHit reads weapon spec; plain style has no status', () => {
  const w = window.buildAgentWeapon({ THREE: T, agent: 'zerox' });
  C.applyToWeapon(w, { style: 'ice', length: 'long', color: '#7de8ff' });
  const spec = C.statusOnHit(w);
  assert.strictEqual(spec.type, 'freeze');
  assert.strictEqual(spec.freezeSeconds, 1);
  assert.strictEqual(spec.seconds, 1);
  assert.strictEqual(C.statusOnHit({ style: 'base' }), null);
  assert.strictEqual(C.statusOnHit(null), null);
  assert.strictEqual(C.statusOnHit({ style: 'fire' }).type, 'burn');
});

test('status seam: ice applies freeze for exactly 1s through freezeNearest', () => {
  let got = null;
  const seams = { freezeNearest: (P, rangeM, sec) => { got = { P, rangeM, sec }; return true; } };
  const r = C.applyStatusOnHit(seams, { x: 1, y: 0, z: 2 }, 6, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(r.applied, true);
  assert.strictEqual(r.via, 'freezeNearest');
  assert.strictEqual(got.sec, 1, 'exactly 1 second, never the mobs default');
  assert.strictEqual(got.rangeM, 6);
});

test('status seam: burn is read-only (no damage number), missing seam fails closed', () => {
  const burn = C.applyStatusOnHit({}, { x: 0, y: 0, z: 0 }, 6, C.statusOnHit({ style: 'fire' }));
  assert.strictEqual(burn.type, 'burn');
  assert.strictEqual(burn.applied, false);
  assert.strictEqual(burn.via, 'read-only');
  assert(!('damage' in burn) && !('dmg' in burn), 'combat core owns damage');
  const missing = C.applyStatusOnHit({}, { x: 0, y: 0, z: 0 }, 6, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(missing.applied, false);
  assert.strictEqual(missing.via, 'freezeNearest-missing');
  assert.strictEqual(C.applyStatusOnHit({}, null, 6, null).applied, false);
});

test('status seam: non-finite freeze seconds or range fail closed (2026-12-03)', () => {
  let calls = 0;
  const seams = { freezeNearest: () => { calls++; return true; } };
  const inf = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, 6, { type: 'freeze', freezeSeconds: Infinity, seconds: 1 });
  assert.strictEqual(inf.applied, false, 'infinite freeze never reaches the seam');
  const nanRange = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, NaN, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(nanRange.applied, false, 'NaN range never reaches the seam');
  assert.strictEqual(calls, 0, 'seam untouched by invalid specs');
  const tampered = C.statusOnHit({ customStats: { status: { type: 'freeze', seconds: Infinity, read: 'x' }, freezeSeconds: Infinity } });
  assert(isFinite(tampered.seconds) && isFinite(tampered.freezeSeconds), 'tampered stats sanitized to finite');
  const ok = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, 6, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(ok.applied, true, 'valid ice still applies');
  assert.strictEqual(calls, 1);
});

test('status seam: huge-finite and coercive status values stay bounded (2026-12-06)', () => {
  let calls = 0, got = null;
  const seams = { freezeNearest: (P, rangeM, sec) => { calls++; got = { P, rangeM, sec }; return true; } };
  const huge = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, 6, { type: 'freeze', freezeSeconds: 1e308, seconds: 1 });
  assert.strictEqual(huge.applied, false, 'huge-finite freeze never reaches the seam');
  assert.strictEqual(huge.via, 'invalid-seconds');
  const hugeRange = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, 1e308, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(hugeRange.applied, false, 'huge-finite range never reaches the seam');
  assert.strictEqual(hugeRange.via, 'invalid-range');
  const coercive = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, '6', { type: 'freeze', freezeSeconds: '1', seconds: 1 });
  assert.strictEqual(coercive.applied, false, 'string seconds/range never reach the seam');
  const badOrigin = C.applyStatusOnHit(seams, { x: NaN, y: 0, z: 0 }, 6, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(badOrigin.applied, false, 'NaN origin never reaches the seam');
  assert.strictEqual(calls, 0, 'seam untouched by bounded-out specs');
  const tamperedIce = C.statusOnHit({ customStats: { style: 'ice', status: { type: 'freeze', seconds: 1e308, ticks: 1e308, read: 7 }, freezeSeconds: 1e308 } });
  assert.strictEqual(tamperedIce.seconds, 1, 'ice status heals to the canonical 1s');
  assert.strictEqual(tamperedIce.freezeSeconds, 1, 'ice freeze heals to the canonical 1s');
  assert.strictEqual(tamperedIce.ticks, 0, 'ice ticks canonical');
  assert.strictEqual(tamperedIce.read, 'frozen solid', 'ice read canonical');
  const styleless = C.statusOnHit({ customStats: { status: { type: 'freeze', seconds: 1e308, read: 'x' }, freezeSeconds: 1e308 } });
  assert.strictEqual(styleless.seconds, 0, 'styleless huge status seconds refused');
  assert.strictEqual(styleless.freezeSeconds, 0, 'styleless huge freeze seconds refused');
  const burn = C.statusOnHit({ customStats: { status: { type: 'burn', seconds: 1e308, ticks: 1e308, read: 9 }, freezeSeconds: 1e308 } });
  assert.strictEqual(burn.seconds, 0, 'huge burn seconds refused');
  assert.strictEqual(burn.ticks, 0, 'huge burn ticks refused');
  assert.strictEqual(burn.freezeSeconds, 0, 'burn carries no freeze');
  assert.strictEqual(burn.read, '', 'non-string read dropped');
  const ok = C.applyStatusOnHit(seams, { x: 0, y: 0, z: 0 }, 32, C.statusOnHit({ style: 'ice' }));
  assert.strictEqual(ok.applied, true, 'valid ice still applies at the real 32 m host range');
  assert.strictEqual(got.sec, 1, 'valid ice still exactly 1s');
  assert.strictEqual(got.rangeM, 32, 'valid range unchanged');
  assert.strictEqual(calls, 1);
});

test('prototype-named ids fail closed in normalize/stats/signatureFor (2026-12-06)', () => {
  // 'constructor'/'toString'/'__proto__' are inherited Object members, not table
  // entries: a truthiness lookup kept them, stats() then read NaN recovery /
  // Infinity arc / undefined projectile size, and signatureFor threw.
  ['constructor', 'toString', '__proto__', 'hasOwnProperty'].forEach(id => {
    const c = C.normalize({ style: id, length: id, projectile: id });
    assert.deepStrictEqual([c.style, c.length, c.projectile], ['base', 'standard', 'standard'], id + ' falls back');
    const s = C.stats({ style: id, length: id, projectile: id });
    assert.strictEqual(s.recoveryMul, 1, id + ' recovery finite standard, got ' + s.recoveryMul);
    assert.strictEqual(s.chargeMul, 1, id + ' charge finite standard, got ' + s.chargeMul);
    assert.strictEqual(s.reach, 1, id + ' reach standard, got ' + s.reach);
    assert.strictEqual(s.arcWidth, 1, id + ' arc finite standard, got ' + s.arcWidth);
    assert.strictEqual(s.projectileSize, 1, id + ' projectile size standard, got ' + s.projectileSize);
    assert.strictEqual(s.projectileSpeed, 1, id + ' projectile speed standard, got ' + s.projectileSpeed);
    assert(Number.isFinite(s.powerIndex), id + ' power finite, got ' + s.powerIndex);
    assert.strictEqual(C.signatureFor(id), null, id + ' signature null');
  });
  const d = C.deserialize('{"style":"constructor","length":"toString","projectile":"__proto__","color":"#19f0ff"}');
  assert.deepStrictEqual([d.style, d.length, d.projectile], ['base', 'standard', 'standard'], 'tampered save falls back');
  // valid paths bit-identical
  const v = C.stats({ style: 'ice', length: 'long', projectile: 'big' });
  assert.strictEqual(v.recoveryMul, 1.265, 'valid recovery unchanged');
  assert.strictEqual(v.powerIndex, 1.0909090909090908, 'valid power unchanged');
  assert.strictEqual(v.freezeSeconds, 1, 'valid freeze unchanged');
  assert.strictEqual(C.signatureFor('zerox').weapon, 'blade', 'valid signature unchanged');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
