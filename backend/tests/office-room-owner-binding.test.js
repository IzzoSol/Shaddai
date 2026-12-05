'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveOfficeRoomActor,
  resolveRoomEditActor,
  resolveWorldSaveActor,
} = require('../lib/office-room-owner-binding');

test('anonymous local sentinel is refused 401', () => {
  const r = resolveOfficeRoomActor({ userId: 'local', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('missing identity is refused 401', () => {
  const r = resolveOfficeRoomActor({});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('unverified real-looking userId is refused 401', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    const r = resolveOfficeRoomActor({ userId: id, isAuthenticated: true });
    assert.equal(r.ok, false, id);
    assert.equal(r.status, 401, id);
  }
});

test('verified session binds to itself', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('tokenVerified session binds', () => {
  const r = resolveOfficeRoomActor({ userId: 'bob', tokenVerified: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'bob');
});

test('verified session naming a foreign owner is refused 403', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: true }, 'victim-user');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('room edit: anonymous is refused 401 before ownership', () => {
  const r = resolveRoomEditActor({ userId: 'local', isAuthenticated: false }, { owner: 'local' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('room edit: ownerless legacy record fails closed 403', () => {
  const r = resolveRoomEditActor({ userId: 'alice', isAuthenticated: true }, { owner: null });
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('room edit: sentinel-owned legacy record fails closed 403', () => {
  const r = resolveRoomEditActor({ userId: 'alice', isAuthenticated: true }, { owner: 'local' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('room edit: foreign owner is refused 403', () => {
  const r = resolveRoomEditActor({ userId: 'alice', isAuthenticated: true }, { owner: 'bob' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('room edit: verified owner binds', () => {
  const r = resolveRoomEditActor({ userId: 'alice', isAuthenticated: true }, { owner: 'alice' });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('world save: guest session is refused 401', () => {
  const r = resolveWorldSaveActor({ userId: 'guest:42', isAuthenticated: true });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('world save: verified session yields a path-safe uid', () => {
  const r = resolveWorldSaveActor({ userId: 'alice@example.com', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.uid, 'alice@example.com');
});

test('world save: traversal characters never survive into the uid', () => {
  const r = resolveWorldSaveActor({ userId: '../alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.uid.includes('/'), false);
});
