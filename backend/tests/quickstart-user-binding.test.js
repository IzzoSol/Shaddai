'use strict';
// Quickstart runner identity binding pin (G1(iii), 2026-11-26).
// POST /api/quickstart/run spends LLM tokens and writes public site
// files, so the acting account must be the VERIFIED session identity
// (verifyFirebaseToken tokenVerified / isAuthenticated) — never the
// shared 'local' anonymous sentinel the dev fallback leaves behind,
// and never a guest identity. Anonymous -> 401.
const { describe, test } = require('node:test');
const { expect } = require('../jest-shim.cjs');
const { resolveQuickstartUser } = require('../lib/quickstart-user-binding');

describe('resolveQuickstartUser', () => {
  test('verified token identity passes', () => {
    const r = resolveQuickstartUser({ userId: 'alice', tokenVerified: true });
    expect(r.ok).toBe(true);
    expect(r.userId).toBe('alice');
  });

  test('authenticated session identity passes', () => {
    const r = resolveQuickstartUser({ userId: 'bob', isAuthenticated: true });
    expect(r.ok).toBe(true);
    expect(r.userId).toBe('bob');
  });

  test('anonymous local sentinel is 401', () => {
    const r = resolveQuickstartUser({ userId: 'local' });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  test('unverified named identity is 401', () => {
    const r = resolveQuickstartUser({ userId: 'mallory' });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  test('guest identity is 401 even when flagged authenticated', () => {
    const r = resolveQuickstartUser({ userId: 'guest:abc', isAuthenticated: true });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
  });

  test('missing request identity is 401', () => {
    expect(resolveQuickstartUser(null).status).toBe(401);
    expect(resolveQuickstartUser({}).status).toBe(401);
  });
});
