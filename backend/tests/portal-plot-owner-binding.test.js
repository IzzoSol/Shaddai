'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePlotActor } = require('../lib/portal-plot-owner-binding');

test('anonymous local sentinel is refused 401', () => {
  const r = resolvePlotActor({ userId: 'local', isAuthenticated: false }, 'victim-user');
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('missing identity is refused 401', () => {
  const r = resolvePlotActor({}, undefined);
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('unverified real-looking userId is refused 401', () => {
  const r = resolvePlotActor({ userId: 'alice', isAuthenticated: false }, 'alice');
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    const r = resolvePlotActor({ userId: id, isAuthenticated: true }, id);
    assert.equal(r.ok, false, id);
    assert.equal(r.status, 401, id);
  }
});

test('verified session with no named owner binds to itself', () => {
  const r = resolvePlotActor({ userId: 'alice', isAuthenticated: true }, undefined);
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('verified session naming itself binds', () => {
  const r = resolvePlotActor({ userId: 'alice', isAuthenticated: true }, 'alice');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('verified session naming a foreign owner is refused 403', () => {
  const r = resolvePlotActor({ userId: 'alice', isAuthenticated: true }, 'victim-user');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('tokenVerified session binds', () => {
  const r = resolvePlotActor({ userId: 'bob', tokenVerified: true }, 'bob');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'bob');
});
