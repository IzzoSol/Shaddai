'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
process.env.SHADDAI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-billing-note-'));
const test = require('node:test'); const assert = require('node:assert');
const b = require('./billing-service');
test('addTransaction notes escrow once per bid on retry', () => {
  const tx = { type: 'task_escrow', userId: 'u1', amount: 3, taskId: 't1', bidId: 'b1', status: 'pending' };
  const first = b.addTransaction(tx); const second = b.addTransaction(tx);
  assert.equal(second.id, first.id);
  assert.equal(b.getTransactionHistory('u1', 50).filter(e => e.type === 'task_escrow').length, 1);
});
test('different bids note separately; earnings keyed by agent', () => {
  b.addTransaction({ type: 'task_escrow', userId: 'u1', amount: 2, taskId: 't1', bidId: 'b2', status: 'pending' });
  b.addTransaction({ type: 'task_earnings', agentId: 'a1', taskId: 't1', amount: 1.8, status: 'pending' });
  assert.equal(b.getTransactionHistory('u1', 50).filter(e => e.type === 'task_escrow').length, 2);
  assert.equal(b.getTransactionHistory('a1', 50).length, 1);
});
test('note moves no balance; invalid notes throw', () => {
  assert.equal(b.getUser('u1').creditsRemaining, 0);
  assert.throws(() => b.addTransaction({ userId: 'u1' }));
  assert.throws(() => b.addTransaction({ type: 'x' }));
});
test('tier gate: free blocked, paid uncapped by default, unknown reads free', () => {
  assert.equal(b.getTier('free').maxTaskCost, 0);
  assert.ok(b.getTier('pro').maxTaskCost > 0);
  assert.equal(b.getUser('nobody').tier, 'free');
  assert.equal(b.getTier('bogus').name, 'free');
});
