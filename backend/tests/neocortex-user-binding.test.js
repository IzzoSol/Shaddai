'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveNeocortexUser } = require('../lib/neocortex-user-binding');

test('anonymous neocortex access is refused 401', () => {
  const r = resolveNeocortexUser({}, 'alice');
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel and unverified ids are refused 401', () => {
  assert.equal(resolveNeocortexUser({ userId: 'local', isAuthenticated: false }).status, 401);
  assert.equal(resolveNeocortexUser({ userId: 'alice', isAuthenticated: false }).status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    assert.equal(resolveNeocortexUser({ userId: id, isAuthenticated: true }).status, 401, id);
  }
});

test('verified session resolves when no user is named', () => {
  const r = resolveNeocortexUser({ userId: 'alice', isAuthenticated: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('verified session may repeat its own user id', () => {
  const r = resolveNeocortexUser({ userId: 'alice', tokenVerified: true }, 'alice');
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('naming a foreign user is refused 403', () => {
  const r = resolveNeocortexUser({ userId: 'alice', isAuthenticated: true }, 'bob');
  assert.equal(r.ok, false);
  assert.equal(r.status, 403);
});

test('routes bind every neocortex surface to the session user', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'neocortex-routes.js'), 'utf8');
  assert.match(source, /router\.use\(softAuth\)/);
  assert.equal((source.match(/const user = boundUser\(req, res,/g) || []).length, 4);
  assert.doesNotMatch(source, /const \{ agent, user \} = req\.query/);
  assert.doesNotMatch(source, /const \{ agent, user, type, content, role, tags \} = req\.body/);
});
