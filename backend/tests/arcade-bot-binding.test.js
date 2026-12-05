'use strict';
/**
 * Arcade bot + challenge ownership pins (G1(iii), 2026-11-26).
 * Imports/challenges were persistent writes with no owner: anyone could
 * import a bot, challenge from any bot, and accept/decline any challenge.
 * Imports now stamp the verified owner, challenges bind to bot owners
 * (council = public house bots), and public views strip owner ids.
 * Pure module — no express needed.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  bindBotImport,
  publicArcadeBot,
  bindChallengeCreate,
  bindChallengeAction,
  publicChallenge,
} = require('../lib/arcade-bot-binding');

const alice = { userId: 'alice', tokenVerified: true };
const bob = { userId: 'bob', isAuthenticated: true };
const anon = { userId: 'local' };
const aliceBot = { id: 'ALICE-BOT', name: 'Alice Bot', source: 'muse', persona: 'a', ownerId: 'alice', label: 'L', createdAt: 1 };
const bobBot = { id: 'BOB-BOT', name: 'Bob Bot', source: 'grok', persona: 'b', ownerId: 'bob', label: 'L', createdAt: 2 };
const legacyBot = { id: 'OLD-BOT', name: 'Old Bot', source: 'custom', persona: 'old', label: 'L', createdAt: 3 };
const council = { id: 'NEXUS', name: 'NEXUS', source: 'council', persona: 'c' };

test('bot import requires a verified session and stamps its owner', () => {
  assert.deepEqual(bindBotImport(alice, { name: 'A' }), { ok: true, ownerId: 'alice' });
  assert.equal(bindBotImport(anon, {}).status, 401);
  assert.equal(bindBotImport({ userId: 'guest:1', isAuthenticated: true }, {}).status, 401);
  assert.equal(bindBotImport({ userId: 'alice' }, {}).status, 401);
});

test('bot import rejects naming another owner', () => {
  assert.equal(bindBotImport(alice, { ownerId: 'bob' }).status, 403);
  assert.equal(bindBotImport(alice, { userId: 'bob' }).status, 403);
  assert.deepEqual(bindBotImport(alice, { ownerId: 'alice' }), { ok: true, ownerId: 'alice' });
});

test('publicArcadeBot strips ownerId and marks only the owner mine', () => {
  const mine = publicArcadeBot(aliceBot, alice);
  assert.equal('ownerId' in mine, false);
  assert.equal(mine.mine, true);
  assert.equal(publicArcadeBot(aliceBot, bob).mine, false);
  assert.equal(publicArcadeBot(aliceBot, anon).mine, false);
  assert.equal(publicArcadeBot(council, alice).mine, false);
});

test('challenge create binds the from bot to its owner', () => {
  assert.equal(bindChallengeCreate(anon, aliceBot, bobBot).status, 401);
  assert.equal(bindChallengeCreate(alice, bobBot, aliceBot).status, 403);
  assert.deepEqual(bindChallengeCreate(alice, aliceBot, bobBot), { ok: true, challengerId: 'alice' });
  assert.deepEqual(bindChallengeCreate(alice, aliceBot, council), { ok: true, challengerId: 'alice' });
});

test('council from-bots are house bots, not a way to challenge strangers', () => {
  assert.deepEqual(bindChallengeCreate(alice, council, aliceBot), { ok: true, challengerId: 'alice' });
  assert.deepEqual(bindChallengeCreate(alice, council, council), { ok: true, challengerId: 'alice' });
  assert.equal(bindChallengeCreate(alice, council, bobBot).status, 403);
});

test('challenge create fails closed for legacy ownerless bots', () => {
  assert.equal(bindChallengeCreate(alice, legacyBot, council).status, 403);
  assert.equal(bindChallengeCreate(alice, aliceBot, legacyBot).status, 403);
});

test('only the challenged bot owner can respond', () => {
  const ch = { id: 'CH-1', from: 'ALICE-BOT', to: 'BOB-BOT', game: 'football', status: 'pending', challengerId: 'alice' };
  assert.equal(bindChallengeAction(anon, ch, bobBot).status, 401);
  assert.equal(bindChallengeAction(alice, ch, bobBot).status, 403);
  assert.deepEqual(bindChallengeAction(bob, ch, bobBot), { ok: true, uid: 'bob' });
});

test('council challenges are run only by their recorded challenger', () => {
  const ch = { id: 'CH-2', from: 'ALICE-BOT', to: 'NEXUS', game: 'soccer', status: 'pending', challengerId: 'alice' };
  assert.deepEqual(bindChallengeAction(alice, ch, council), { ok: true, uid: 'alice' });
  assert.equal(bindChallengeAction(bob, ch, council).status, 403);
  const legacy = { ...ch, challengerId: null };
  assert.equal(bindChallengeAction(alice, legacy, council).status, 403);
});

test('publicChallenge strips challengerId and exposes canAct only when actionable', () => {
  const ch = { id: 'CH-1', from: 'ALICE-BOT', to: 'BOB-BOT', game: 'football', status: 'pending', result: null, challengerId: 'alice', createdAt: 5, updatedAt: 6 };
  const forBob = publicChallenge(ch, bob, bobBot);
  assert.equal('challengerId' in forBob, false);
  assert.equal(forBob.canAct, true);
  assert.equal(publicChallenge(ch, alice, bobBot).canAct, false);
  assert.equal(publicChallenge({ ...ch, status: 'done' }, bob, bobBot).canAct, false);
});
