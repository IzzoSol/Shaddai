'use strict';
// G1(iii) realm chat identity binding (2026-11-26): POST /api/chat/:channel
// stored a caller-named display name with no session, so anyone could post
// as anyone. Guests still post (by design) but are stamped verified:false;
// a verified session is stamped verified:true and its profile displayName
// wins over the caller-named one. No uid rides on the public message.
const { test } = require('node:test');
const assert = require('node:assert');
const { resolveChatActor } = require('../lib/chat-actor-binding');

const lookup = (uid) => (uid === 'alice' ? 'Alice Real' : '');

test('anon (local sentinel) posts unverified under chosen name', () => {
  const a = resolveChatActor({ userId: 'local' }, 'Israel', lookup);
  assert.deepStrictEqual(a, { verified: false, name: 'Israel' });
});

test('no session fields at all -> unverified', () => {
  const a = resolveChatActor({}, 'Guest Name', lookup);
  assert.strictEqual(a.verified, false);
  assert.strictEqual(a.name, 'Guest Name');
});

test('guest identities never verify, even with session flags', () => {
  for (const id of ['guest', 'guest:abc', 'guest-abc', 'anon']) {
    const a = resolveChatActor({ userId: id, tokenVerified: true, isAuthenticated: true }, 'X', lookup);
    assert.strictEqual(a.verified, false, id);
  }
});

test('verified session without profile keeps chosen name, marked verified', () => {
  const a = resolveChatActor({ userId: 'bob', tokenVerified: true }, 'Bobby', lookup);
  assert.deepStrictEqual(a, { verified: true, name: 'Bobby' });
});

test('verified session profile displayName overrides caller-named name', () => {
  const a = resolveChatActor({ userId: 'alice', isAuthenticated: true }, 'Israel', lookup);
  assert.deepStrictEqual(a, { verified: true, name: 'Alice Real' });
});

test('profile name is sanitized to the chat name cap', () => {
  const long = () => '  ' + 'A'.repeat(40) + '  ';
  const a = resolveChatActor({ userId: 'alice', tokenVerified: true }, 'x', long);
  assert.strictEqual(a.name.length, 24);
});

test('lookup failure falls back to chosen name, still verified', () => {
  const boom = () => { throw new Error('store down'); };
  const a = resolveChatActor({ userId: 'alice', tokenVerified: true }, 'Chosen', boom);
  assert.deepStrictEqual(a, { verified: true, name: 'Chosen' });
});

test('unverified flag with a real-looking id does not verify', () => {
  const a = resolveChatActor({ userId: 'alice' }, 'Alice', lookup);
  assert.strictEqual(a.verified, false);
});
