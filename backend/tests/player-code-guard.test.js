'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWindowLimiter, createFailedAttemptLimiter, ipKey } = require('../lib/player-code-guard');

test('attempts under the cap are allowed with a remaining count', () => {
  const lim = createFailedAttemptLimiter({ max: 3, windowMs: 60000, now: () => 1000 });
  assert.deepEqual(lim.check('1.2.3.4'), { ok: true, remaining: 3 });
  lim.recordFail('1.2.3.4');
  assert.deepEqual(lim.check('1.2.3.4'), { ok: true, remaining: 2 });
});

test('reaching the cap blocks with a retry delay', () => {
  const lim = createFailedAttemptLimiter({ max: 3, windowMs: 60000, now: () => 1000 });
  lim.recordFail('1.2.3.4'); lim.recordFail('1.2.3.4'); lim.recordFail('1.2.3.4');
  const r = lim.check('1.2.3.4');
  assert.equal(r.ok, false);
  assert.equal(r.retryAfterMs, 60000);
});

test('limits are per-IP: one blocked IP does not block another', () => {
  const lim = createFailedAttemptLimiter({ max: 2, windowMs: 60000, now: () => 1000 });
  lim.recordFail('1.1.1.1'); lim.recordFail('1.1.1.1');
  assert.equal(lim.check('1.1.1.1').ok, false);
  assert.equal(lim.check('2.2.2.2').ok, true);
});

test('a successful redeem clears the failure window', () => {
  const lim = createFailedAttemptLimiter({ max: 2, windowMs: 60000, now: () => 1000 });
  lim.recordFail('1.1.1.1'); lim.recordFail('1.1.1.1');
  assert.equal(lim.check('1.1.1.1').ok, false);
  lim.recordSuccess('1.1.1.1');
  assert.deepEqual(lim.check('1.1.1.1'), { ok: true, remaining: 2 });
});

test('failures age out of the sliding window', () => {
  let t = 1000;
  const lim = createFailedAttemptLimiter({ max: 2, windowMs: 60000, now: () => t });
  lim.recordFail('1.1.1.1'); lim.recordFail('1.1.1.1');
  assert.equal(lim.check('1.1.1.1').ok, false);
  t = 1000 + 60001;
  assert.equal(lim.check('1.1.1.1').ok, true);
});

test('window limiter counts every recorded use (issuance cap)', () => {
  const lim = createWindowLimiter({ max: 2, windowMs: 3600000, now: () => 5000 });
  assert.equal(lim.check('9.9.9.9').ok, true);
  lim.record('9.9.9.9'); lim.record('9.9.9.9');
  assert.equal(lim.check('9.9.9.9').ok, false);
});

test('key table stays bounded under key churn', () => {
  const lim = createWindowLimiter({ max: 5, windowMs: 60000, maxKeys: 3, now: () => 1000 });
  for (let i = 0; i < 10; i++) lim.record('10.0.0.' + i);
  assert.ok(lim.size() <= 3);
});

test('ipKey prefers req.ip and never reads forwarded headers', () => {
  assert.equal(ipKey({ ip: '5.5.5.5', headers: { 'x-forwarded-for': '6.6.6.6' } }), '5.5.5.5');
  assert.equal(ipKey({ socket: { remoteAddress: '7.7.7.7' } }), '7.7.7.7');
  assert.equal(ipKey({}), 'unknown');
  assert.equal(ipKey(null), 'unknown');
});
