'use strict';
/**
 * Preview LLM binding pins (G1(iii), 2026-11-26).
 * /api/coin-launch/preview + /api/thread-pack/preview fired server
 * callLLM calls for anonymous callers. Server LLM spend now
 * requires a verified session; the no-signup preview itself stays
 * available on the template engine. Pure module — no express.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { llmAllowedForPreview, verifiedUserId } = require('../lib/preview-llm-binding');

test('verified session may spend server LLM calls on previews', () => {
  assert.equal(llmAllowedForPreview({ userId: 'u-alice', tokenVerified: true }), true);
  assert.equal(llmAllowedForPreview({ userId: 'u-bob', isAuthenticated: true }), true);
});

test('anonymous, local and guest callers stay on templates', () => {
  assert.equal(llmAllowedForPreview({ userId: 'u-alice' }), false);
  assert.equal(llmAllowedForPreview({ userId: 'local', tokenVerified: true }), false);
  assert.equal(llmAllowedForPreview({ userId: 'local', isAuthenticated: false }), false);
  assert.equal(llmAllowedForPreview({ userId: 'anon', isAuthenticated: true }), false);
  assert.equal(llmAllowedForPreview({ userId: 'guest', isAuthenticated: true }), false);
  assert.equal(llmAllowedForPreview({ userId: 'guest:abc', isAuthenticated: true }), false);
  assert.equal(llmAllowedForPreview({ userId: 'guest-42', isAuthenticated: true }), false);
  assert.equal(llmAllowedForPreview({}), false);
  assert.equal(llmAllowedForPreview(null), false);
});

test('verifiedUserId returns the uid only for a verified usable identity', () => {
  assert.equal(verifiedUserId({ userId: 'u-alice', tokenVerified: true }), 'u-alice');
  assert.equal(verifiedUserId({ userId: 'u-alice' }), '');
  assert.equal(verifiedUserId(null), '');
});
