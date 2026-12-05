'use strict';
/**
 * Arcade score binding pins (G1(iii), 2026-11-26).
 * /api/arcade/result + /play recorded caller-asserted scores with no
 * session binding and no rate limit. Entries now stamp ownerId from
 * the verified session (guest tier preserved: games stay
 * guest-playable, guest entries are labelled verified:false),
 * ownerId never leaves the server, and posts are rate-limited.
 * Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { stampArcadeScoreOwner, publicArcadeScore } = require('../lib/arcade-score-binding');

test('verified session stamps its uid as score owner', () => {
  assert.equal(stampArcadeScoreOwner({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
  assert.equal(stampArcadeScoreOwner({ userId: 'u-bob', isAuthenticated: true }), 'u-bob');
});

test('unverified, local and guest identities never stamp an owner', () => {
  assert.equal(stampArcadeScoreOwner({ userId: 'u-alice' }), null);
  assert.equal(stampArcadeScoreOwner({ userId: 'local', tokenVerified: true }), null);
  assert.equal(stampArcadeScoreOwner({ userId: 'guest', isAuthenticated: true }), null);
  assert.equal(stampArcadeScoreOwner({ userId: 'guest:abc', isAuthenticated: true }), null);
  assert.equal(stampArcadeScoreOwner({ userId: 'guest-42', isAuthenticated: true }), null);
  assert.equal(stampArcadeScoreOwner({}), null);
  assert.equal(stampArcadeScoreOwner(null), null);
});

test('publicArcadeScore strips ownerId and labels verified entries', () => {
  const pub = publicArcadeScore({ game: 'basketball', agent: 'NEXUS', score: 120, win: false, ts: 123, ownerId: 'u-alice' });
  assert.deepEqual(pub, { game: 'basketball', agent: 'NEXUS', score: 120, win: false, ts: 123, verified: true });
  assert.equal('ownerId' in pub, false);
});

test('publicArcadeScore labels guest and legacy entries unverified', () => {
  assert.deepEqual(publicArcadeScore({ game: 'football', agent: 'ZEROX', score: 27, win: false, ts: 9, ownerId: null }),
    { game: 'football', agent: 'ZEROX', score: 27, win: false, ts: 9, verified: false });
  assert.deepEqual(publicArcadeScore({ game: 'football', agent: 'ZEROX', score: 27, win: true, ts: 9 }),
    { game: 'football', agent: 'ZEROX', score: 27, win: true, ts: 9, verified: false });
});
