'use strict';
/**
 * Leaderboard owner binding pins (G1(iii), 2026-11-26).
 * POST /api/leaderboard/:game wrote caller-named entries with no
 * session binding and no rate limit, so anyone could forge top
 * scores under any display name and flood a board. Entries now
 * stamp ownerId from the verified session (guest tier preserved:
 * games stay guest-playable, guest entries are labelled
 * verified:false), ownerId never leaves the server, and posts are
 * rate-limited. Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { stampScoreOwner, publicEntry } = require('../lib/leaderboard-owner-binding');

test('verified session stamps its uid as score owner', () => {
  assert.equal(stampScoreOwner({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
  assert.equal(stampScoreOwner({ userId: 'u-bob', isAuthenticated: true }), 'u-bob');
});

test('unverified, local and guest identities never stamp an owner', () => {
  assert.equal(stampScoreOwner({ userId: 'u-alice' }), null);
  assert.equal(stampScoreOwner({ userId: 'local', tokenVerified: true }), null);
  assert.equal(stampScoreOwner({ userId: 'guest', isAuthenticated: true }), null);
  assert.equal(stampScoreOwner({ userId: 'guest:abc', isAuthenticated: true }), null);
  assert.equal(stampScoreOwner({}), null);
  assert.equal(stampScoreOwner(null), null);
});

test('publicEntry strips ownerId and labels verified entries', () => {
  const pub = publicEntry({ name: 'Izzo', score: 42, at: 123, ownerId: 'u-alice' });
  assert.deepEqual(pub, { name: 'Izzo', score: 42, at: 123, verified: true });
  assert.equal('ownerId' in pub, false);
});

test('publicEntry labels guest and legacy entries unverified', () => {
  assert.deepEqual(publicEntry({ name: 'operative', score: 7, at: 9, ownerId: null }),
    { name: 'operative', score: 7, at: 9, verified: false });
  assert.deepEqual(publicEntry({ name: 'operative', score: 7, at: 9 }),
    { name: 'operative', score: 7, at: 9, verified: false });
});
