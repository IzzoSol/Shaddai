'use strict';
/**
 * Academy tab binding pins (G1(iii), 2026-11-27).
 * /api/academy spend/close acted on any tabId presented; tabs opened
 * by a verified session now bind to that session, guest sandbox tabs
 * stay bearer-playable (session-bound tabs require their session),
 * and ownerless non-sandbox tabs fail closed. Pure module.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  verifiedUserId,
  resolveTabOwner,
  authorizeTabUse,
  publicTabView,
} = require('../lib/academy-tab-binding');

const ALICE = { userId: 'u-alice', tokenVerified: true };
const BOB = { userId: 'u-bob', isAuthenticated: true };

test('verifiedUserId returns the uid only for a verified usable identity', () => {
  assert.equal(verifiedUserId(ALICE), 'u-alice');
  assert.equal(verifiedUserId({ userId: 'u-alice' }), '');
  assert.equal(verifiedUserId({ userId: 'local', tokenVerified: true }), '');
  assert.equal(verifiedUserId({ userId: 'guest', isAuthenticated: true }), '');
  assert.equal(verifiedUserId({ userId: 'guest:abc', isAuthenticated: true }), '');
  assert.equal(verifiedUserId({ userId: 'guest-42', isAuthenticated: true }), '');
  assert.equal(verifiedUserId(null), '');
});

test('resolveTabOwner stamps the verified session and never reads the body', () => {
  assert.deepEqual(resolveTabOwner({ ...ALICE, body: { ownerId: 'victim' } }), { ownerId: 'u-alice', ownerVerified: true });
  assert.deepEqual(resolveTabOwner({ body: { ownerId: 'victim' } }), { ownerId: null, ownerVerified: false });
  assert.deepEqual(resolveTabOwner(null), { ownerId: null, ownerVerified: false });
});

test('owned tab: owner passes, anonymous 401, foreign 403', () => {
  const tab = { tabId: 'tab_1', ownerId: 'u-alice', sandbox: true, sessionId: 'alice-session' };
  assert.equal(authorizeTabUse(ALICE, tab, {}).ok, true);
  assert.equal(authorizeTabUse({}, tab, {}).status, 401);
  assert.equal(authorizeTabUse({ userId: 'u-alice' }, tab, {}).status, 401);
  assert.equal(authorizeTabUse(BOB, tab, {}).status, 403);
});

test('guest sandbox tab without a session stays bearer-playable', () => {
  const tab = { tabId: 'tab_2', ownerId: null, sandbox: true, sessionId: null };
  assert.equal(authorizeTabUse({}, tab, {}).ok, true);
  assert.equal(authorizeTabUse(null, tab, null).ok, true);
});

test('session-bound guest tab requires its exact sessionId', () => {
  const tab = { tabId: 'tab_3', ownerId: null, sandbox: true, sessionId: 'g1' };
  assert.equal(authorizeTabUse({}, tab, { sessionId: 'g1' }).ok, true);
  assert.equal(authorizeTabUse({}, tab, { sessionId: 'g2' }).status, 403);
  assert.equal(authorizeTabUse({}, tab, {}).status, 403);
});

test('ownerless non-sandbox tab fails closed; owned non-sandbox tab works for its owner', () => {
  assert.equal(authorizeTabUse({}, { tabId: 'tab_4', ownerId: null, sandbox: false }, {}).status, 403);
  assert.equal(authorizeTabUse(ALICE, { tabId: 'tab_5', ownerId: 'u-alice', sandbox: false }, {}).ok, true);
});

test('legacy tab without owner fields follows the guest sandbox law', () => {
  assert.equal(authorizeTabUse({}, { tabId: 'tab_6', sandbox: true }, {}).ok, true);
  assert.equal(authorizeTabUse({}, { tabId: 'tab_7' }, {}).ok, true);
});

test('unknown tab is refused 404 and public view strips the owner id', () => {
  assert.equal(authorizeTabUse(ALICE, null, {}).status, 404);
  const view = publicTabView({ tabId: 'tab_8', ownerId: 'u-alice', sandbox: true });
  assert.equal(view.tabId, 'tab_8');
  assert.equal(view.ownerVerified, true);
  assert.equal(view.ownerId, undefined);
  assert.equal(publicTabView({ tabId: 'tab_9', ownerId: null }).ownerVerified, false);
  assert.equal(publicTabView(null), null);
});
