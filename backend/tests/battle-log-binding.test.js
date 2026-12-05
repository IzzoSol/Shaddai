'use strict';
/**
 * Battle log binding pins (G1(iii), 2026-11-26).
 * /api/battle/simulate recorded anonymous matches into the store
 * behind GET /leaderboard. Recording now requires a verified
 * session; the simulation itself stays guest-playable.
 * Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { shouldRecordBattle, verifiedUserId } = require('../lib/battle-log-binding');

test('verified session records by default and on explicit log:true', () => {
  assert.equal(shouldRecordBattle({ userId: 'u-alice', tokenVerified: true }, undefined), true);
  assert.equal(shouldRecordBattle({ userId: 'u-bob', isAuthenticated: true }, true), true);
});

test('verified session honours log:false', () => {
  assert.equal(shouldRecordBattle({ userId: 'u-alice', tokenVerified: true }, false), false);
});

test('anonymous, local and guest callers never record', () => {
  assert.equal(shouldRecordBattle({ userId: 'u-alice' }, true), false);
  assert.equal(shouldRecordBattle({ userId: 'local', tokenVerified: true }, true), false);
  assert.equal(shouldRecordBattle({ userId: 'guest', isAuthenticated: true }, true), false);
  assert.equal(shouldRecordBattle({ userId: 'guest:abc', isAuthenticated: true }, true), false);
  assert.equal(shouldRecordBattle({ userId: 'guest-42', isAuthenticated: true }, true), false);
  assert.equal(shouldRecordBattle({}, true), false);
  assert.equal(shouldRecordBattle(null, true), false);
});

test('verifiedUserId returns the uid only for a verified usable identity', () => {
  assert.equal(verifiedUserId({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
  assert.equal(verifiedUserId({ userId: 'u-alice' }), '');
  assert.equal(verifiedUserId(null), '');
});
