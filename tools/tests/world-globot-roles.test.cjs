// node tools/tests/world-globot-roles.test.cjs — Globot role abilities (2026-11-30)
const assert = require('assert'), store = {};
global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
require('../../public/world-shops.js');
require('../../public/world-gear.js');
require('../../public/world-globot-roles.js');
const R = global.WorldGlobotRoles;
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

t('tiers match the locked founder lineup (forge-core progression)', () => {
  assert.strictEqual(R.tierOf('nebula-prime'), 'wheeled'); assert.strictEqual(R.tierOf('nebula-wheel'), 'wheeled'); assert.strictEqual(R.tierOf('auditor'), 'wheeled');
  assert.strictEqual(R.tierOf('salvage'), 'walking'); assert.strictEqual(R.tierOf('courier'), 'walking');
  assert.strictEqual(R.tierOf('high-roller'), 'endgame'); assert.strictEqual(R.nameOf('courier'), 'STRIDE'); assert.strictEqual(R.nameOf('auditor'), 'LEDGER');
});

t('wheeled bots: plots, trade-prep, data, fetch — not forge or fight', () => {
  ['plot-manage', 'trade-prep', 'data-report', 'fetch-items'].forEach(r => assert.strictEqual(R.canDo('auditor', r).ok, true, r));
  assert.strictEqual(R.canDo('auditor', 'forge-items').ok, false);
  assert.strictEqual(R.canDo('nebula-wheel', 'fight-companion').ok, false);
});

t('walking bots: every wheeled role plus forge and fight', () => {
  R.WALKING_ROLES.forEach(r => assert.strictEqual(R.canDo('courier', r).ok, true, r));
  assert.strictEqual(R.rolesFor('salvage').length, 6);
});

t('VAULT is locked: no roles until the endgame unlock', () => {
  assert.deepStrictEqual(R.rolesFor('high-roller'), []);
  assert.strictEqual(R.canDo('high-roller', 'fetch-items').ok, false);
  assert.strictEqual(R.canDo('nobody', 'fetch-items').ok, false);
  assert.strictEqual(R.canDo('courier', 'teleport').ok, false);
});

t('fetchPlan prices come from the existing catalog and gate on approval + cap', () => {
  const price = global.WorldShops.priceOf('dressing-spray') || global.WorldGear.CATALOG.find(c => c.id === 'buckler').price;
  const item = global.WorldShops.priceOf('dressing-spray') ? 'dressing-spray' : 'buckler';
  const noAppr = R.fetchPlan('auditor', item, { capSparks: 10000, spentSparks: 0, approval: null });
  assert.strictEqual(noAppr.ok, true); assert.strictEqual(noAppr.priceSparks, price); assert.strictEqual(noAppr.executable, false); assert(noAppr.blockers.includes('approval_required'));
  const ok = R.fetchPlan('auditor', item, { capSparks: 10000, spentSparks: 0, approval: { approved: true, maxSparks: price } });
  assert.strictEqual(ok.executable, true); assert.strictEqual(ok.costShownBeforeCharge, price);
  const overCap = R.fetchPlan('auditor', item, { capSparks: price - 1, spentSparks: 0, approval: { approved: true, maxSparks: price } });
  assert.strictEqual(overCap.executable, false); assert(overCap.blockers.includes('budget_cap_reached'));
  assert.strictEqual(R.fetchPlan('auditor', 'not-a-real-item', {}).ok, false);
  assert.strictEqual(R.fetchPlan('high-roller', item, {}).ok, false);
});

t('forgePlan uses Armory upgrade costs; wheeled bots and cosmetics refused', () => {
  const buckler = global.WorldGear.CATALOG.find(c => c.id === 'buckler');
  const p = R.forgePlan('courier', 'buckler', 1);
  assert.strictEqual(p.ok, true); assert.strictEqual(p.costSparks, buckler.up[0]); assert.strictEqual(p.toLevel, 2);
  assert.strictEqual(R.forgePlan('auditor', 'buckler', 1).ok, false);
  assert.strictEqual(R.forgePlan('courier', 'halo', 1).ok, false, 'cosmetics do not upgrade');
  assert.strictEqual(R.forgePlan('courier', 'buckler', 0).ok, false, 'must be owned');
  assert.strictEqual(R.forgePlan('courier', 'buckler', global.WorldGear.MAXL).ok, false, 'max level');
});

t('companion strikes the lock-on target on cadence, receipts each strike, sets no damage', () => {
  const receipts = []; let hp = 30;
  const c = R.createCompanion({ botId: 'courier', cadenceS: 1.6, target: () => ({ id: 'mob-1', name: 'Gate Guardian' }), strike: () => { hp -= 10; return { ok: true, hpAfter: hp, defeated: hp <= 0 }; }, onReceipt: r => receipts.push(r) });
  assert.strictEqual(c.ok, true);
  assert(c.step(0)); assert.strictEqual(c.step(0.5), null, 'cadence holds');
  assert(c.step(1.6)); assert(c.step(3.2));
  assert.strictEqual(receipts.length, 3); assert.strictEqual(receipts[2].detail.defeated, true);
  assert.strictEqual(receipts[0].detail.target, 'mob-1');
  const idle = R.createCompanion({ botId: 'courier', target: () => null, strike: () => ({ ok: true }) });
  assert.strictEqual(idle.step(0), null, 'no target, no strike');
});

t('wheeled companion is refused with a receipted block', () => {
  const c = R.createCompanion({ botId: 'nebula-prime', target: () => ({ id: 'x' }), strike: () => ({ ok: true }) });
  assert.strictEqual(c.ok, false);
  const r = c.step(0); assert.strictEqual(r.status, 'blocked'); assert.strictEqual(c.strikes(), 0);
});

console.log('\nworld-globot-roles: ' + pass + ' passed');
