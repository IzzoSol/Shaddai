'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveAinlRunActor } = require('../lib/ainl-run-binding');

test('anonymous run is refused 401', () => {
  const r = resolveAinlRunActor({});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel is refused 401', () => {
  const r = resolveAinlRunActor({ userId: 'local', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('unverified real-looking userId is refused 401', () => {
  const r = resolveAinlRunActor({ userId: 'alice', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    const r = resolveAinlRunActor({ userId: id, isAuthenticated: true });
    assert.equal(r.ok, false, id);
    assert.equal(r.status, 401, id);
  }
});

test('verified session binds to itself', () => {
  const r = resolveAinlRunActor({ userId: 'alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('token-verified session binds to itself', () => {
  const r = resolveAinlRunActor({ userId: 'alice', tokenVerified: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});
