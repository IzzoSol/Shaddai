'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePortalRegistrationActor,
  publicPortalView,
} = require('../lib/federation-portal-binding');

const alice = { userId: 'alice', isAuthenticated: true };

test('anonymous portal registration is refused 401', () => {
  const r = resolvePortalRegistrationActor({}, 'victim');
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel, guest, and unverified identities are refused 401', () => {
  for (const req of [
    { userId: 'local', isAuthenticated: false },
    { userId: 'guest', isAuthenticated: true },
    { userId: 'guest-42', tokenVerified: true },
    { userId: 'guest:42', tokenVerified: true },
    { userId: 'alice', isAuthenticated: false },
  ]) {
    const r = resolvePortalRegistrationActor(req, '');
    assert.equal(r.ok, false, JSON.stringify(req));
    assert.equal(r.status, 401, JSON.stringify(req));
  }
});

test('verified session registers as itself', () => {
  const r = resolvePortalRegistrationActor(alice, '');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
  assert.equal(r.operator, 'alice');
});

test('profile displayName wins as the public operator label', () => {
  const r = resolvePortalRegistrationActor(alice, '', () => 'Alice A.');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
  assert.equal(r.operator, 'Alice A.');
});

test('signed-in naming a foreign owner is refused 403', () => {
  const r = resolvePortalRegistrationActor(alice, 'bob');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('signed-in naming itself, its profile name, or a placeholder stays bound to the session', () => {
  for (const named of ['alice', 'Alice A.', 'a SHADDAI user', 'guest', 'local']) {
    const r = resolvePortalRegistrationActor(alice, named, () => 'Alice A.');
    assert.equal(r.ok, true, named);
    assert.equal(r.userId, 'alice', named);
    assert.equal(r.operator, 'Alice A.', named);
  }
});

test('profile lookup failure falls back to the session id, never a caller name', () => {
  const r = resolvePortalRegistrationActor(alice, '', () => { throw new Error('profiles down'); });
  assert.equal(r.ok, true);
  assert.equal(r.operator, 'alice');
});

test('public portal view strips ownerId without mutating the stored record', () => {
  const stored = { id: 'p1', name: 'Portal', operator: 'Alice A.', ownerId: 'alice', url: 'https://example.com' };
  const view = publicPortalView(stored);
  assert.equal(view.ownerId, undefined);
  assert.equal(view.operator, 'Alice A.');
  assert.equal(view.url, 'https://example.com');
  assert.equal(stored.ownerId, 'alice');
});
