'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { shouldRecordSettlement } = require('../routes/zerox-paid');

// Stub lib/x402 BEFORE pikadon-gate's premiumGate runs (it requires lazily).
const x402Path = require.resolve(path.join(__dirname, '..', 'lib', 'x402.js'));
require.cache[x402Path] = {
  id: x402Path, filename: x402Path, loaded: true,
  exports: {
    X402_VERSION: 'v2',
    paymentRequirements: (key) => ({ resource: key }),
    verifyPayment: async (header) => header === 'valid-payment',
  },
};
const { premiumGate } = require('../lib/pikadon-gate');

function fakeRes() {
  return {
    statusCode: 200, body: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    get() { return 'test.local'; },
  };
}
function fakeReq(headers = {}) {
  return { headers, protocol: 'http', originalUrl: '/api/zerox/task', get() { return 'test.local'; } };
}

test('settlement recorded only on verified payment mark', () => {
  assert.equal(shouldRecordSettlement({ x402Settled: true }), true);
  assert.equal(shouldRecordSettlement({}), false);
  assert.equal(shouldRecordSettlement({ x402Settled: false }), false);
  assert.equal(shouldRecordSettlement(null), false);
  assert.equal(shouldRecordSettlement(undefined), false);
});

test('free-funnel call (X402 disabled) passes but earns no settlement mark', async () => {
  delete process.env.X402_ENABLED;
  const req = fakeReq();
  let nexted = false;
  await premiumGate('agent.hire')(req, fakeRes(), () => { nexted = true; });
  assert.equal(nexted, true);
  assert.equal(shouldRecordSettlement(req), false);
});

test('verified payment marks the request settled', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'valid-payment' });
  let nexted = false;
  await premiumGate('agent.hire')(req, fakeRes(), () => { nexted = true; });
  assert.equal(nexted, true);
  assert.equal(req.x402Settled, true);
  assert.equal(req.x402PriceKey, 'agent.hire');
  assert.equal(shouldRecordSettlement(req), true);
  delete process.env.X402_ENABLED;
});

test('invalid payment is refused 402 and earns no settlement mark', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'forged' });
  const res = fakeRes();
  let nexted = false;
  await premiumGate('agent.hire')(req, res, () => { nexted = true; });
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 402);
  assert.equal(shouldRecordSettlement(req), false);
  delete process.env.X402_ENABLED;
});

test('missing payment header is refused 402 when X402 enabled', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq();
  const res = fakeRes();
  let nexted = false;
  await premiumGate('agent.hire')(req, res, () => { nexted = true; });
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 402);
  delete process.env.X402_ENABLED;
});
