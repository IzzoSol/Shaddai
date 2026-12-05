'use strict';
/**
 * Football lab binding pins (G1(iii), 2026-11-26).
 * /api/football/lab persisted anonymous summaries into the shared
 * 500-entry store at up to 2,000 runs per request. Persistence and
 * the full run cap now require a verified session; the lab itself
 * stays guest-playable. Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  shouldPersistFootballLab,
  labRunsCapFor,
  verifiedUserId,
} = require('../lib/football-lab-binding');

test('verified session persists by default and on explicit persist:true', () => {
  assert.equal(shouldPersistFootballLab({ userId: 'u-alice', tokenVerified: true }, undefined), true);
  assert.equal(shouldPersistFootballLab({ userId: 'u-bob', isAuthenticated: true }, true), true);
});

test('verified session honours persist:false', () => {
  assert.equal(shouldPersistFootballLab({ userId: 'u-alice', tokenVerified: true }, false), false);
});

test('anonymous, local and guest callers never persist', () => {
  assert.equal(shouldPersistFootballLab({ userId: 'u-alice' }, true), false);
  assert.equal(shouldPersistFootballLab({ userId: 'local', tokenVerified: true }, true), false);
  assert.equal(shouldPersistFootballLab({ userId: 'guest', isAuthenticated: true }, true), false);
  assert.equal(shouldPersistFootballLab({ userId: 'guest:abc', isAuthenticated: true }, true), false);
  assert.equal(shouldPersistFootballLab({ userId: 'guest-42', isAuthenticated: true }, true), false);
  assert.equal(shouldPersistFootballLab({}, true), false);
  assert.equal(shouldPersistFootballLab(null, true), false);
});

test('verified sessions keep the 2000-run cap per loadout', () => {
  const req = { userId: 'u-alice', tokenVerified: true };
  assert.equal(labRunsCapFor(req), 2000);
  assert.equal(labRunsCapFor(req, 2), 2000);
});

test('guests share a 200-match total budget across loadouts', () => {
  assert.equal(labRunsCapFor({}), 200);
  assert.equal(labRunsCapFor({}, 2), 100);
  assert.equal(labRunsCapFor({ userId: 'local', tokenVerified: true }, 2), 100);
  assert.equal(labRunsCapFor(null), 200);
});

test('verifiedUserId returns the uid only for a verified usable identity', () => {
  assert.equal(verifiedUserId({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
  assert.equal(verifiedUserId({ userId: 'u-alice' }), '');
  assert.equal(verifiedUserId(null), '');
});
