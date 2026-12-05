'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveGridironActor,
  sanitizeCharacterId,
  planGridironSave,
  planGridironLoad,
} = require('../lib/gridiron-save-binding');

const alice = { ok: true, userId: 'alice' };

test('anonymous save actor is refused 401', () => {
  const r = resolveGridironActor({});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel and unverified ids are refused 401', () => {
  assert.equal(resolveGridironActor({ userId: 'local', isAuthenticated: false }).status, 401);
  assert.equal(resolveGridironActor({ userId: 'alice', isAuthenticated: false }).status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    assert.equal(resolveGridironActor({ userId: id, isAuthenticated: true }).status, 401, id);
  }
});

test('verified session resolves as actor', () => {
  const r = resolveGridironActor({ userId: 'alice', tokenVerified: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('character ids reject traversal and separators', () => {
  for (const bad of ['../../secret', '..\\secret', 'a/b', 'a b', '', 'x'.repeat(65), null, undefined]) {
    assert.equal(sanitizeCharacterId(bad), '', String(bad));
  }
  assert.equal(sanitizeCharacterId('char_1783966426258'), 'char_1783966426258');
  assert.equal(sanitizeCharacterId('victim-pin'), 'victim-pin');
});

test('new save stamps the session owner and drops caller owner fields', () => {
  const r = planGridironSave(alice, { id: 'c1', name: 'A', owner: 'alice' }, null);
  assert.equal(r.ok, true);
  assert.equal(r.record.ownerId, 'alice');
  assert.equal('owner' in r.record, false);
});

test('naming a foreign owner is refused 403', () => {
  assert.equal(planGridironSave(alice, { id: 'c1', ownerId: 'bob' }, null).status, 403);
  assert.equal(planGridironSave(alice, { id: 'c1', owner: 'bob' }, null).status, 403);
});

test('overwriting a foreign or legacy ownerless save fails closed 403', () => {
  assert.equal(planGridironSave(alice, { id: 'c1' }, { id: 'c1', ownerId: 'bob' }).status, 403);
  assert.equal(planGridironSave(alice, { id: 'c1' }, { id: 'c1' }).status, 403);
});

test('owner can overwrite own save', () => {
  const r = planGridironSave(alice, { id: 'c1', gold: 5 }, { id: 'c1', ownerId: 'alice', gold: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.record.gold, 5);
});

test('load is owner-only with uniform 404 and strips ownerId', () => {
  assert.equal(planGridironLoad(alice, null).status, 404);
  assert.equal(planGridironLoad(alice, { id: 'c1', ownerId: 'bob' }).status, 404);
  assert.equal(planGridironLoad(alice, { id: 'c1' }).status, 404);
  const r = planGridironLoad(alice, { id: 'c1', ownerId: 'alice', name: 'A' });
  assert.equal(r.ok, true);
  assert.equal(r.character.name, 'A');
  assert.equal('ownerId' in r.character, false);
});
