'use strict';
// Run: node --test backend/tests/security/safe-errors.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { safeErrors, scrub } = require('../../lib/security/safe-errors');

test('5xx bodies lose exception text, keep other fields, get an id', () => {
  const logs = [];
  const out = scrub({ ok: false, error: 'ENOENT /home/x/secret.json', detail: 'stack', items: [] }, 500, (...a) => logs.push(a));
  assert.equal(out.error, 'internal_error');
  assert.equal(out.detail, undefined);
  assert.equal(out.ok, false);
  assert.deepEqual(out.items, []);
  assert.match(out.errorId, /^[0-9a-f]{12}$/);
  assert.ok(String(logs[0][2]).includes('secret.json'));
});

test('middleware only touches >= 500 and only when enabled', () => {
  const mk = (status) => { const res = { statusCode: status, json: (b) => b }; safeErrors({ enabled: true, log: () => {} })({}, res, () => {}); return res; };
  assert.deepEqual(mk(400).json({ error: 'bad tier' }), { error: 'bad tier' });
  assert.equal(mk(502).json({ error: 'x' }).error, 'upstream_error');
  const res = { statusCode: 500, json: (b) => b }; safeErrors({ enabled: false })({}, res, () => {});
  assert.deepEqual(res.json({ error: 'raw' }), { error: 'raw' });
});
