'use strict';
/**
 * Security report binding pins (G1(iii), 2026-11-27).
 * /api/security/report stored caller-named reporters and evicted
 * oldest pending reports at its 500 cap. Reporter is now stamped
 * from the verified session (guests labelled 'guest') and pending
 * reports are never evicted. Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  verifiedReporterId,
  resolveSecurityReporter,
  countPending,
  admitSecurityReport,
} = require('../lib/security-report-binding');

const pending = (id) => ({ id, status: 'pending' });
const resolved = (id) => ({ id, status: 'blocked' });

test('verified session stamps its own reporter id', () => {
  assert.deepEqual(resolveSecurityReporter({ userId: 'u-alice', tokenVerified: true }), { by: 'u-alice', verified: true });
  assert.deepEqual(resolveSecurityReporter({ userId: 'u-bob', isAuthenticated: true }), { by: 'u-bob', verified: true });
});

test('anonymous, local and guest callers stamp guest, never a named identity', () => {
  assert.deepEqual(resolveSecurityReporter({}), { by: 'guest', verified: false });
  assert.deepEqual(resolveSecurityReporter(null), { by: 'guest', verified: false });
  assert.deepEqual(resolveSecurityReporter({ userId: 'u-alice' }), { by: 'guest', verified: false });
  assert.deepEqual(resolveSecurityReporter({ userId: 'local', tokenVerified: true }), { by: 'guest', verified: false });
  assert.deepEqual(resolveSecurityReporter({ userId: 'guest:abc', isAuthenticated: true }), { by: 'guest', verified: false });
  assert.equal(verifiedReporterId({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
});

test('pending at cap refuses admission without evicting', () => {
  const queue = [pending('first'), pending('second')];
  const out = admitSecurityReport(queue, pending('new'), 2);
  assert.equal(out.ok, false);
  assert.equal(out.status, 503);
  assert.equal(queue.length, 2);
  assert.equal(queue[0].id, 'first');
});

test('admission trims only resolved items, oldest first', () => {
  const queue = [resolved('r-old'), pending('p1'), resolved('r-new')];
  const out = admitSecurityReport(queue, pending('p2'), 3);
  assert.equal(out.ok, true);
  assert.deepEqual(out.queue.map((i) => i.id), ['p1', 'r-new', 'p2']);
});

test('items without a resolved status count as pending (fail closed)', () => {
  assert.equal(countPending([{ id: 'x' }, pending('p'), resolved('r'), { id: 'y', status: 'allowed' }]), 2);
  assert.equal(countPending(null), 0);
  const out = admitSecurityReport([{ id: 'legacy' }], pending('new'), 1);
  assert.equal(out.ok, false);
});
