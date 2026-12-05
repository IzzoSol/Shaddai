'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  loadSettlements,
  recordSettlement,
  refundReason,
} = require('../lib/hire-settlement-store');

const dir = fs.mkdtempSync(path.join(__dirname, '.hire-settlement-test-'));
const file = path.join(dir, 'hire-settlements.json');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('missing store file loads as no settlements', () => {
  assert.equal(loadSettlements(file).size, 0);
});

test('recorded settlement survives a restart (reload from disk)', () => {
  const map = loadSettlements(file);
  const rec = recordSettlement(map, file, 'task-1', {
    finalCost: 0, refunded: 10, settledAt: '2026-11-27T03:48:00.000Z',
  });
  assert.equal(rec.persisted, true);
  const reloaded = loadSettlements(file); // simulated process restart
  assert.deepEqual(reloaded.get('task-1'), {
    finalCost: 0, refunded: 10, settledAt: '2026-11-27T03:48:00.000Z',
  });
});

test('recording is first-wins: a task can never settle twice', () => {
  const map = loadSettlements(file);
  const again = recordSettlement(map, file, 'task-1', { finalCost: 99, refunded: 0 });
  assert.equal(again.finalCost, 0);
  assert.equal(again.refunded, 10);
  assert.equal(loadSettlements(file).get('task-1').refunded, 10);
});

test('completed-job settlement persists its final cost', () => {
  const map = loadSettlements(file);
  recordSettlement(map, file, 'task-2', { finalCost: 10.4, refunded: 0 });
  const st = loadSettlements(file).get('task-2');
  assert.equal(st.finalCost, 10.4);
  assert.equal(st.refunded, 0);
  assert.ok(st.settledAt);
});

test('bad task ids and bad amounts record nothing', () => {
  const map = loadSettlements(file);
  assert.equal(recordSettlement(map, file, '', { finalCost: 0, refunded: 1 }), null);
  assert.equal(recordSettlement(map, file, 'task-3', { finalCost: 'x', refunded: 1 }), null);
  assert.equal(loadSettlements(file).has('task-3'), false);
});

test('refund reason carries the task id so the ledger entry is dedupeable', () => {
  assert.equal(refundReason('nexus', 'task-9'), 'hire refund (job failed): NEXUS task task-9');
});

test('hire-routes wires the durable store and the task-id refund reason', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'hire-routes.js'), 'utf8');
  assert.match(src, /hire-settlement-store/);
  assert.match(src, /hire-settlements\.json/);
  assert.match(src, /loadSettlements\(SETTLEMENTS_FILE\)/);
  assert.match(src, /recordSettlement\(settlements, SETTLEMENTS_FILE, t\.id, st\)/);
  assert.match(src, /reason: refundReason\(agent, t\.id\)/);
  assert.doesNotMatch(src, /const settlements = new Map\(\)/);
});
