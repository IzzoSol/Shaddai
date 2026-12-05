'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { resolveOfficeRoomActor } = require('../lib/office-room-owner-binding');

// Operative rooms (backend/rooms/rooms-routes.js) bind through the same
// verified-session actor as offices/agent-rooms/world saves. These tests
// pin the actor matrix the rooms routes rely on, plus source pins that the
// routes actually bind before any store write or image-gen spend. The
// route file itself is not required here (it needs express); behavior was
// proven by the isolated route pin recorded in the receipt.

test('rooms actor: anonymous local sentinel is refused 401', () => {
  const r = resolveOfficeRoomActor({ userId: 'local', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('rooms actor: guest identities are refused 401', () => {
  for (const id of ['guest', 'guest-7', 'guest:7', 'anon']) {
    const r = resolveOfficeRoomActor({ userId: id, isAuthenticated: true });
    assert.equal(r.ok, false, id);
    assert.equal(r.status, 401, id);
  }
});

test('rooms actor: unverified named userId is refused 401', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('rooms actor: verified session binds to itself', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('rooms actor: verified session naming itself is allowed', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: true }, 'alice');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('rooms actor: verified session naming a foreign owner is refused 403', () => {
  const r = resolveOfficeRoomActor({ userId: 'alice', isAuthenticated: true }, 'victim');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

const SRC = fs.readFileSync(path.join(__dirname, '..', 'rooms', 'rooms-routes.js'), 'utf8');

test('source: rooms routes bind via resolveOfficeRoomActor', () => {
  assert.match(SRC, /require\('\.\.\/lib\/office-room-owner-binding'\)/);
  assert.match(SRC, /resolveOfficeRoomActor\(req, body\.owner\)/);
  assert.match(SRC, /resolveOfficeRoomActor\(req, req\.body && req\.body\.owner\)/);
});

test('source: the sentinel-trusting resolveUserId is gone', () => {
  assert.doesNotMatch(SRC, /function resolveUserId/);
  assert.doesNotMatch(SRC, /resolveUserId\(req/);
  assert.doesNotMatch(SRC, /\|\| 'anon'/);
});

test('source: scene binds before any image-gen spend', () => {
  const sceneAt = SRC.indexOf("router.post('/scene'");
  const bindAt = SRC.indexOf('resolveOfficeRoomActor(req, req.body && req.body.owner)', sceneAt);
  const spendAt = SRC.indexOf('hf.keys()', sceneAt);
  assert.ok(sceneAt >= 0 && bindAt > sceneAt && spendAt > bindAt);
});

test('source: room GET carries softAuth and visitor reads do not persist', () => {
  assert.match(SRC, /router\.get\('\/:owner', softAuth,/);
  assert.match(SRC, /room not found/);
  // ensureRoom (the persisting default-creator) runs only on the owner path.
  const getAt = SRC.indexOf("router.get('/:owner'");
  const ensureAt = SRC.indexOf('ensureRoom(owner)', getAt);
  const ownerGateAt = SRC.indexOf('actor.userId === owner', getAt);
  assert.ok(getAt >= 0 && ownerGateAt > getAt && ensureAt > ownerGateAt);
});

test('source: visitor showcase strips bought/earned lists', () => {
  assert.match(SRC, /delete view\.files;/);
  assert.match(SRC, /delete view\.collectables;/);
  assert.match(SRC, /delete view\.items;/);
  assert.match(SRC, /showcaseView\(existing\)/);
});
