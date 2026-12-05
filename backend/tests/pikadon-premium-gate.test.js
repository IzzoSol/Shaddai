'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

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
const validX402 = {
  X402_VERSION: 'v2',
  paymentRequirements: (key) => ({ resource: key }),
  verifyPayment: async (header) => header === 'valid-payment',
};
async function run(gate, req) {
  const res = fakeRes();
  let nexted = false;
  await gate(req, res, () => { nexted = true; });
  return { res, nexted };
}

test('free-funnel (X402 disabled) passes and never consults the loader', async () => {
  delete process.env.X402_ENABLED;
  let loaderCalls = 0;
  const req = fakeReq();
  const { nexted } = await run(premiumGate('agent.hire', { loadX402: () => { loaderCalls += 1; throw new Error('must not load'); } }), req);
  assert.equal(nexted, true);
  assert.equal(loaderCalls, 0);
  assert.equal(req.x402Settled, undefined);
});

test('payments ON + loader throws fails closed 503, no next, no settlement', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'valid-payment' });
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => { throw new Error('lib missing'); } }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 503);
  assert.equal(req.x402Settled, undefined);
  delete process.env.X402_ENABLED;
});

test('payments ON + invalid lib shape fails closed 503', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq();
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => ({}) }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 503);
  delete process.env.X402_ENABLED;
});

test('payments ON + requirements builder throws fails closed 503', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'valid-payment' });
  const bad = { ...validX402, paymentRequirements: () => { throw new Error('bad config'); } };
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => bad }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 503);
  assert.equal(req.x402Settled, undefined);
  delete process.env.X402_ENABLED;
});

test('payments ON + valid lib, missing header is 402', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq();
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => validX402 }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 402);
  delete process.env.X402_ENABLED;
});

test('payments ON + valid lib, invalid payment is 402 with no settlement mark', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'forged' });
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => validX402 }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 402);
  assert.equal(req.x402Settled, undefined);
  delete process.env.X402_ENABLED;
});

test('payments ON + verifyPayment rejects is 402, never a pass', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'valid-payment' });
  const bad = { ...validX402, verifyPayment: async () => { throw new Error('facilitator down'); } };
  const { res, nexted } = await run(premiumGate('agent.hire', { loadX402: () => bad }), req);
  assert.equal(nexted, false);
  assert.equal(res.statusCode, 402);
  assert.equal(req.x402Settled, undefined);
  delete process.env.X402_ENABLED;
});

test('payments ON + verified payment passes and marks settlement', async () => {
  process.env.X402_ENABLED = 'true';
  const req = fakeReq({ 'x-payment': 'valid-payment' });
  const { nexted } = await run(premiumGate('agent.hire', { loadX402: () => validX402 }), req);
  assert.equal(nexted, true);
  assert.equal(req.x402Settled, true);
  assert.equal(req.x402PriceKey, 'agent.hire');
  delete process.env.X402_ENABLED;
});
