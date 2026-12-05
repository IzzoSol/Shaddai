'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveMuseumCreator,
  resolveMuseumMintActor,
  resolveMuseumMintOwner,
} = require('../lib/museum-binding');

const alice = { userId: 'alice', isAuthenticated: true };

test('anonymous gallery upload is refused 401', () => {
  const r = resolveMuseumCreator({}, 'victim');
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel and guest identities are refused 401', () => {
  for (const req of [
    { userId: 'local', isAuthenticated: false },
    { userId: 'guest', isAuthenticated: true },
    { userId: 'guest-42', tokenVerified: true },
    { userId: 'alice', isAuthenticated: false },
  ]) {
    const r = resolveMuseumCreator(req, '');
    assert.equal(r.ok, false, JSON.stringify(req));
    assert.equal(r.status, 401, JSON.stringify(req));
  }
});

test('verified session uploads as itself', () => {
  const r = resolveMuseumCreator(alice, '');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('signed-in naming a foreign creator is refused 403', () => {
  const r = resolveMuseumCreator(alice, 'bob');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('signed-in naming itself or a guest placeholder stays bound to the session', () => {
  for (const named of ['alice', 'guest', 'local']) {
    const r = resolveMuseumCreator(alice, named);
    assert.equal(r.ok, true, named);
    assert.equal(r.userId, 'alice', named);
  }
});

test('anonymous mint is refused 401 even with a caller-asserted pro tier', () => {
  const r = resolveMuseumMintActor({ body: { tier: 'pro' } }, { tier: 'pro' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('free session mint is refused 402; a caller-asserted tier never counts', () => {
  const r = resolveMuseumMintActor({ ...alice, body: { tier: 'pro' } }, { tier: 'free' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 402);
  assert.equal(r.gated, true);
});

test('builder session mint is refused 402', () => {
  const r = resolveMuseumMintActor(alice, { tier: 'builder' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 402);
});

test('pro, alpha, and elite server tiers may mint at their own tier', () => {
  for (const tier of ['pro', 'alpha', 'elite']) {
    const r = resolveMuseumMintActor(alice, { tier });
    assert.equal(r.ok, true, tier);
    assert.equal(r.tier, tier, tier);
  }
});

test('founder mints at pro', () => {
  const r = resolveMuseumMintActor(alice, { tier: 'pro', founder: true });
  assert.equal(r.ok, true);
  assert.equal(r.tier, 'pro');
});

test('entitlement lookup failure fails closed to 402', () => {
  const r = resolveMuseumMintActor(alice, () => { throw new Error('billing down'); });
  assert.equal(r.ok, false);
  assert.equal(r.status, 402);
});

test('entitlement function resolves per user', () => {
  const r = resolveMuseumMintActor(alice, (uid) => ({ tier: uid === 'alice' ? 'pro' : 'free' }));
  assert.equal(r.ok, true);
  assert.equal(r.tier, 'pro');
});

test('creator mints their own item', () => {
  const actor = resolveMuseumMintActor(alice, { tier: 'pro' });
  const r = resolveMuseumMintOwner(actor, { id: 'x', creator: 'alice' });
  assert.equal(r.ok, true);
  assert.equal(r.tier, 'pro');
});

test('minting a foreign item is refused 403', () => {
  const actor = resolveMuseumMintActor(alice, { tier: 'pro' });
  const r = resolveMuseumMintOwner(actor, { id: 'x', creator: 'bob' });
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('legacy guest-created items fail closed 403', () => {
  const actor = resolveMuseumMintActor(alice, { tier: 'pro' });
  for (const creator of ['guest', 'local', '']) {
    const r = resolveMuseumMintOwner(actor, { id: 'x', creator });
    assert.equal(r.ok, false, creator);
    assert.equal(r.status, 403, creator);
  }
});

test('minting a missing item is 404', () => {
  const actor = resolveMuseumMintActor(alice, { tier: 'pro' });
  const r = resolveMuseumMintOwner(actor, null);
  assert.equal(r.ok, false);
  assert.equal(r.status, 404);
});
