'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveAgentMemoryActor } = require('../lib/agent-memory-actor-binding');

test('anonymous memory access is refused 401', () => {
  const r = resolveAgentMemoryActor({});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel is refused 401', () => {
  const r = resolveAgentMemoryActor({ userId: 'local', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('unverified real-looking userId is refused 401', () => {
  const r = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    const r = resolveAgentMemoryActor({ userId: id, isAuthenticated: true });
    assert.equal(r.ok, false, id);
    assert.equal(r.status, 401, id);
  }
});

test('anonymous naming a victim is refused 401, never bound to the victim', () => {
  const r = resolveAgentMemoryActor({ userId: 'local', isAuthenticated: false, query: { user: 'victim' } });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('verified session binds to its own memory', () => {
  const r = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('tokenVerified session binds even without isAuthenticated flag', () => {
  const r = resolveAgentMemoryActor({ userId: 'alice', tokenVerified: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('signed-in naming a foreign user is refused 403', () => {
  const byQuery = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: true, query: { userId: 'bob' } });
  assert.equal(byQuery.ok, false);
  assert.equal(byQuery.status, 403);
  const byBody = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: true, body: { user: 'bob' } });
  assert.equal(byBody.ok, false);
  assert.equal(byBody.status, 403);
});

test('signed-in naming itself or local sentinel stays bound to the session', () => {
  const self = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: true, query: { user: 'alice' } });
  assert.equal(self.ok, true);
  assert.equal(self.userId, 'alice');
  const sentinel = resolveAgentMemoryActor({ userId: 'alice', isAuthenticated: true, body: { userId: 'local' } });
  assert.equal(sentinel.ok, true);
  assert.equal(sentinel.userId, 'alice');
});
