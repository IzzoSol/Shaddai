'use strict';
/**
 * Results Inbox surface polish (2026-11-27, SIM/local).
 * Pins: server-derived receipt chips (counts/ids only, never owner),
 * owner-bound read count, honest read/delete surface states in
 * public/results-inbox.js (401 sign-in, load error != empty inbox,
 * two-step delete, 404/500 notices), and the DASHFIX #5 button mount.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { receiptChips, visibleResults } = require('../lib/results-owner-binding');

const INBOX = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'results-inbox.js'), 'utf8');
const ROUTES = fs.readFileSync(path.join(__dirname, '..', 'results-routes.js'), 'utf8');
const alice = { ok: true, userId: 'alice' };

test('receipt chips carry counts and ids only', () => {
  const chips = receiptChips({
    ownerId: 'alice', workflowId: 'wf-9', at: 1700000000000,
    agents: ['ORACLE', 'QUILL'], steps: [{}, {}, {}],
  });
  assert.equal(chips.ownerBound, true);
  assert.equal(chips.workflowId, 'wf-9');
  assert.equal(chips.steps, 3);
  assert.equal(chips.agents, 2);
  assert.equal(chips.savedAt, 1700000000000);
  assert.equal(JSON.stringify(chips).includes('alice'), false);
});

test('receipt chips tolerate missing fields', () => {
  const chips = receiptChips({});
  assert.equal(chips.savedAt, null);
  assert.equal(chips.workflowId, '');
  assert.equal(chips.steps, 0);
  assert.equal(chips.agents, 0);
});

test('visible results attach receipt chips without owner fields', () => {
  const out = visibleResults(alice, [
    { id: 'a1', ownerId: 'alice', workflowId: 'wf-1', at: 5, agents: ['ZEROX'], steps: [{}] },
    { id: 'b1', ownerId: 'bob', workflowId: 'wf-2', at: 6, agents: [], steps: [] },
    { id: 'legacy', workflowId: 'wf-3', at: 7 },
  ]);
  assert.deepEqual(out.map((r) => r.id), ['a1']);
  assert.equal(out[0].receipt.ownerBound, true);
  assert.equal(out[0].receipt.steps, 1);
  assert.equal('ownerId' in out[0], false);
});

test('GET route reports an owner-bound count', () => {
  assert.match(ROUTES, /count: results\.length/);
});

test('surface renders receipt chips and an owner-bound status line', () => {
  assert.match(INBOX, /shdR-chip shdR-chip-owner/);
  assert.match(INBOX, /Owner-bound/);
  assert.match(INBOX, /saved results'\) \+ ' · owner-bound'|saved result/);
  assert.match(INBOX, /r\.receipt/);
});

test('surface keeps 401 as a sign-in state', () => {
  assert.match(INBOX, /r\.status === 401/);
  assert.match(INBOX, /Sign in to see your saved results/);
});

test('surface treats a failed read as an error, never an empty inbox', () => {
  assert.match(INBOX, /x\.d\.ok === false/);
  assert.match(INBOX, /shdR-empty shdR-error/);
  assert.match(INBOX, /Could not load results\. Your saved results were not changed/);
  assert.doesNotMatch(INBOX, /renderList\(d && d\.results \? d\.results : \[\]\)/);
});

test('surface delete is two-step and reports 404/500 honestly', () => {
  assert.match(INBOX, /armedDeleteId/);
  assert.match(INBOX, /Delete\?/);
  assert.match(INBOX, /r\.status === 404/);
  assert.match(INBOX, /That result is already gone/);
  assert.match(INBOX, /Delete failed — result kept/);
  assert.doesNotMatch(INBOX, /\.then\(function\(\)\{ refresh\(\); \}\)/);
});

test('surface cards are keyboard-toggleable with aria-expanded', () => {
  assert.match(INBOX, /aria-expanded="false"/);
  assert.match(INBOX, /setAttribute\('aria-expanded'/);
  assert.match(INBOX, /aria-label="Delete result"/);
});

test('surface button mount appends to the Task Receipts card head (DASHFIX #5)', () => {
  assert.match(INBOX, /getElementById\('receiptCountBadge'\)/);
  assert.match(INBOX, /bar\.appendChild\(btn\)/);
  assert.doesNotMatch(INBOX, /querySelector\('#shaddaiHome \.hh-bar'\)/);
});
