// agent-market-prep: paper-only screening, PayBox gate, secret refusal (2026-11-30)
const { test } = require('node:test');
const assert = require('node:assert');
const { agentMarketPrep } = require('./agent-market-prep');

test('paper screen ranks supplied history and places no orders', () => {
  const out = agentMarketPrep({ items: [
    { id: 'a', name: 'Alpha', history: [100, 110, 121], volume: 5000 },
    { id: 'b', name: 'Beta', history: [100, 90, 81], volume: 100 }
  ] });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.label, 'PAPER');
  assert.strictEqual(out.candidates[0].name, 'Alpha');
  assert.strictEqual(out.execution.ordersPlaced, 0);
  assert.match(out.candidates[0].label, /not a forecast/);
});

test('spend without PayBox approval is blocked with cost hidden until quoted', () => {
  const out = agentMarketPrep({ items: [{ id: 'a', name: 'Alpha', history: [1, 2] }], spendSparks: 4 });
  assert.strictEqual(out.execution.blocked, true);
  assert.deepStrictEqual(out.execution.blockers, ['paybox_approval_required']);
  assert.strictEqual(out.execution.costShownBeforeCharge, null);
  const ok = agentMarketPrep({ items: [{ id: 'a', name: 'Alpha', history: [1, 2] }], spendSparks: 4, approval: { approved: true, costSparks: 4 } });
  assert.strictEqual(ok.execution.blocked, false);
  assert.strictEqual(ok.execution.costShownBeforeCharge, 4);
});

test('secret fields are refused', () => {
  const out = agentMarketPrep({ items: [], apiKey: 'nope' });
  assert.strictEqual(out.ok, false);
  assert.strictEqual(out.error, 'secret_field_refused');
});
