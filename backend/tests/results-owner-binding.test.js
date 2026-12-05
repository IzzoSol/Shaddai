'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveResultsActor,
  planResultsCreate,
  visibleResults,
  applyOwnerCap,
  planResultsDelete,
} = require('../lib/results-owner-binding');

const alice = { ok: true, userId: 'alice' };
const records = [
  { id: 'a2', ownerId: 'alice', title: 'A2', output: 'alice-2' },
  { id: 'b1', ownerId: 'bob', title: 'B1', output: 'bob-secret' },
  { id: 'legacy', title: 'Legacy', output: 'legacy-output' },
  { id: 'a1', ownerId: 'alice', title: 'A1', output: 'alice-1' },
];

test('anonymous results actor is refused 401', () => {
  const r = resolveResultsActor({});
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
});

test('local sentinel and unverified ids are refused 401', () => {
  assert.equal(resolveResultsActor({ userId: 'local', isAuthenticated: false }).status, 401);
  assert.equal(resolveResultsActor({ userId: 'alice', isAuthenticated: false }).status, 401);
});

test('guest identities are refused 401 even when flagged authenticated', () => {
  for (const id of ['guest', 'guest-42', 'guest:42', 'anon']) {
    assert.equal(resolveResultsActor({ userId: id, isAuthenticated: true }).status, 401, id);
  }
});

test('verified session resolves as actor', () => {
  const r = resolveResultsActor({ userId: 'alice', tokenVerified: true });
  assert.equal(r.ok, true);
  assert.equal(r.userId, 'alice');
});

test('create stamps the session owner and drops caller owner fields', () => {
  const r = planResultsCreate(alice, { owner: 'alice', userId: 'alice' }, { id: 'x', output: 'done' });
  assert.equal(r.ok, true);
  assert.equal(r.record.ownerId, 'alice');
  assert.equal('owner' in r.record, false);
  assert.equal('userId' in r.record, false);
});

test('naming a foreign owner is refused 403', () => {
  for (const body of [{ ownerId: 'bob' }, { owner: 'bob' }, { userId: 'bob' }, { uid: 'bob' }]) {
    assert.equal(planResultsCreate(alice, body, { id: 'x' }).status, 403, JSON.stringify(body));
  }
});

test('reads return only own results and strip owner fields', () => {
  const out = visibleResults(alice, records);
  assert.deepEqual(out.map((r) => r.id), ['a2', 'a1']);
  assert.equal(out.some((r) => 'ownerId' in r), false);
});

test('read limit applies after owner filtering', () => {
  assert.deepEqual(visibleResults(alice, records, 1).map((r) => r.id), ['a2']);
  assert.deepEqual(visibleResults(alice, records, 'nope').map((r) => r.id), ['a2', 'a1']);
});

test('owner cap trims only the writer oldest records', () => {
  const many = [
    { id: 'a3', ownerId: 'alice' },
    { id: 'b1', ownerId: 'bob' },
    { id: 'a2', ownerId: 'alice' },
    { id: 'legacy' },
    { id: 'a1', ownerId: 'alice' },
  ];
  assert.deepEqual(applyOwnerCap(alice, many, 2).map((r) => r.id), ['a3', 'b1', 'a2', 'legacy']);
});

test('delete is owner-only with uniform 404 for foreign, missing, and legacy', () => {
  assert.equal(planResultsDelete(alice, records, 'b1').status, 404);
  assert.equal(planResultsDelete(alice, records, 'missing').status, 404);
  assert.equal(planResultsDelete(alice, records, 'legacy').status, 404);
});

test('owner can delete own result', () => {
  const r = planResultsDelete(alice, records, 'a1');
  assert.equal(r.ok, true);
  assert.equal(r.removed, 1);
  assert.deepEqual(r.records.map((x) => x.id), ['a2', 'b1', 'legacy']);
});
