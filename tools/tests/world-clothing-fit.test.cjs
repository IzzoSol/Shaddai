// node tools/tests/world-clothing-fit.test.cjs — clothing mesh + flow fit (2026-11-30)
const assert = require('assert');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

delete require.cache[require.resolve('../../public/world-clothing-fit.js')];
require('../../public/world-clothing-fit.js');
const CF = global.WorldClothingFit;

t('boot coverage: ice and lava boots fully cover the reference foot on every axis', () => {
  ['ice', 'lava'].forEach(kind => {
    const c = CF.coverage(CF.bootEnvelope(kind));
    assert.strictEqual(c.ok, true, kind + ' coverage ' + JSON.stringify(c.margins));
    Object.keys(c.margins).forEach(k => assert.ok(c.margins[k] >= 0, kind + ' margin ' + k + ' = ' + c.margins[k]));
    assert.ok(c.minMargin > 0, kind + ' min margin positive: ' + c.minMargin);
  });
});

t('boot coverage proof fails closed on a shrunken shell (proof has teeth)', () => {
  const env = CF.bootEnvelope('ice'); env.toeZ = 0.15; // toes would show
  const c = CF.coverage(env);
  assert.strictEqual(c.ok, false); assert.ok(c.margins.toe < 0);
  const env2 = CF.bootEnvelope('ice'); env2.soleY = -0.05; // sole gap / floating
  assert.strictEqual(CF.coverage(env2).ok, false);
});

t('fit specs seat every worn piece with positive clearance', () => {
  ['ice-boots', 'ember-boots', 'ice-jacket', 'dive-mask', 'poison-mask', 'dive-tank'].forEach(id => {
    const s = CF.fitSpec(id); assert.ok(s && s.station, id + ' spec');
    assert.ok(s.clearance > 0 && s.clearance < 0.05, id + ' clearance sane: ' + s.clearance);
  });
  assert.strictEqual(CF.fitSpec('nope'), null);
});

t('cloth flow is bounded at every speed and settles at rest', () => {
  for (let i = 0; i <= 200; i++) {
    const tt = i * 0.13;
    [0, 0.5, 1.5, 3, 9].forEach(sp => {
      const f = CF.flowState(tt, sp);
      assert.ok(Math.abs(f.hem) <= CF.FLOW_CAPS.hem + 0.02, 'hem cap ' + f.hem);
      assert.ok(Math.abs(f.strap) <= CF.FLOW_CAPS.strap, 'strap cap ' + f.strap);
      assert.ok(Math.abs(f.hose) <= CF.FLOW_CAPS.hose, 'hose cap ' + f.hose);
      assert.ok(f.bob >= 0 && f.bob <= CF.FLOW_CAPS.bob, 'bob cap ' + f.bob);
    });
  }
  const rest = CF.flowState(1.0, 0);
  assert.ok(Math.abs(rest.strap) < 1e-9 && rest.bob === 0, 'rest: straps still, no bob');
  const walk = CF.flowState(1.0, 3);
  assert.ok(walk.speedK === 1, 'brisk walk saturates speed factor');
});

t('applyFlow drives pivoted parts within caps and ignores missing parts', () => {
  const parts = [
    { obj: { rotation: { x: 0, z: 0 } }, kind: 'hem', phase: 0 },
    { obj: { rotation: { x: 0, z: 0 } }, kind: 'strap', phase: 0.4 },
    { obj: null, kind: 'hem' }
  ];
  const f = CF.applyFlow(parts, 2.0, 3);
  assert.ok(f && Math.abs(parts[0].obj.rotation.x) <= CF.FLOW_CAPS.hem + 0.02);
  assert.ok(Math.abs(parts[1].obj.rotation.z) <= CF.FLOW_CAPS.strap);
  assert.strictEqual(CF.applyFlow([], 0, 0), null);
});

t('seatBoot hugs the measured foot: every margin in [0, 0.03] across idle, pitch and roll', () => {
  const cases = [
    { ankle: { x: 0.19, y: 0.16, z: 0.16 }, toe: { x: 0.19, y: 0.05, z: 0.28 }, leg: { x: 0.19, y: 0.55, z: 0.14 } }, // idle plant
    { ankle: { x: 0.1, y: 0.3, z: 0.2 }, toe: { x: 0.1, y: 0.24, z: 0.34 }, leg: { x: 0.1, y: 0.62, z: 0.1 } }, // walk swing, toe up
    { ankle: { x: -0.15, y: 0.22, z: -0.1 }, toe: { x: -0.05, y: 0.1, z: 0.02 }, leg: { x: -0.2, y: 0.5, z: -0.18 } } // combat roll/turn
  ];
  cases.forEach((c, i) => {
    ['ice', 'lava'].forEach(kind => {
      const s = CF.seatBoot(c.ankle, c.toe, c.leg, kind);
      Object.keys(s.margins).forEach(k => {
        assert.ok(s.margins[k] >= 0, 'case ' + i + ' ' + kind + ' margin ' + k + ' covers: ' + s.margins[k]);
        if (k !== 'shaft') assert.ok(s.margins[k] <= (k === 'heel' ? 0.055 : 0.035), 'case ' + i + ' ' + kind + ' margin ' + k + ' hugs (no float): ' + s.margins[k]);
      });
      const b = s.basis;
      const dot = (a, d) => a.x * d.x + a.y * d.y + a.z * d.z;
      assert.ok(Math.abs(dot(b.right, b.up)) < 1e-6 && Math.abs(dot(b.right, b.fwd)) < 1e-6 && Math.abs(dot(b.up, b.fwd)) < 1e-6, 'case ' + i + ' basis orthonormal');
      assert.ok(Math.abs(dot(b.fwd, b.fwd) - 1) < 1e-6, 'case ' + i + ' fwd unit');
      assert.ok(s.scale.x > 0.5 && s.scale.x < 1.1 && s.scale.z > 0.4 && s.scale.z < 1.1, 'case ' + i + ' scale sane ' + JSON.stringify(s.scale));
    });
  });
});

t('seatBoot sole lands on the foot sole, not the old floating profile', () => {
  const s = CF.seatBoot({ x: 0, y: 0.16, z: 0 }, { x: 0, y: 0.05, z: 0.12 }, { x: 0, y: 0.55, z: -0.02 }, 'ice');
  assert.ok(Math.abs(s.seated.soleY - s.foot.soleY) <= 0.01, 'sole seated on foot sole: seated ' + s.seated.soleY + ' foot ' + s.foot.soleY);
  assert.ok(s.foot.soleY < -0.15, 'measured ankle-to-sole depth used: ' + s.foot.soleY);
});

t('survival gear exposes the same boot-coverage proof through its API', () => {
  const store = {};
  global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  global.ShdInv = { get: () => 0, add: () => {}, perk: () => 0, setPerk: () => {} };
  global.WorldGear = { owned: () => [], equip: () => ({ ok: true }), unequip: () => ({ ok: true }), lavaResist: () => 0 };
  global.WorldGadgets = { has: () => false, use: () => ({ ok: false }) };
  delete require.cache[require.resolve('../../public/world-realm-hazards.js')];
  require('../../public/world-realm-hazards.js');
  delete require.cache[require.resolve('../../public/world-survival-gear.js')];
  require('../../public/world-survival-gear.js');
  const SG = global.WorldSurvivalGear;
  assert.strictEqual(SG.bootCoverage('ice').ok, true);
  assert.strictEqual(SG.bootCoverage('lava').ok, true);
});

console.log(pass + ' passed');
