'use strict';
// Production boot assertion (Release Gate G1, golden-path spec item 5):
// production must prove its auth posture before paid/vault routes serve.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  evaluateProductionPosture,
  prodGateDecision,
  isPaidVaultPath,
  makeProdGate,
} = require('../lib/prod-boot-assertion');

const GOOD = {
  NODE_ENV: 'production',
  REQUIRE_AUTH: 'true',
  JWT_SECRET: 'x'.repeat(32),
  FIREBASE_SERVICE_ACCOUNT: '{"type":"service_account"}',
  ADMIN_TOKEN: 'tok',
};
const RENDER_POSTURE = { NODE_ENV: 'production', REQUIRE_AUTH: 'false' };

test('dev posture is inert: not production, ok, vault allowed', () => {
  const p = evaluateProductionPosture({}, '20.0.0');
  assert.equal(p.production, false);
  assert.equal(p.ok, true);
  assert.equal(prodGateDecision({}, '20.0.0', '/api/vault/key').allow, true);
});

test('render posture (prod + REQUIRE_AUTH=false) is incomplete, names only', () => {
  const p = evaluateProductionPosture(RENDER_POSTURE, '20.0.0');
  assert.equal(p.production, true);
  assert.equal(p.ok, false);
  assert.ok(p.missing.includes('REQUIRE_AUTH'));
  assert.ok(p.missing.includes('JWT_SECRET'));
  assert.ok(p.missing.includes('FIREBASE_SERVICE_ACCOUNT'));
  assert.ok(p.missing.includes('ADMIN_TOKEN'));
  for (const name of p.missing) assert.match(name, /^[A-Z_]+$/);
  const sentinel = evaluateProductionPosture({ NODE_ENV: 'production', REQUIRE_AUTH: 'sentinel-no' }, '20.0.0');
  assert.ok(!JSON.stringify(sentinel).includes('sentinel-no'));
});

test('complete posture passes', () => {
  const p = evaluateProductionPosture(GOOD, '20.0.0');
  assert.equal(p.ok, true);
  assert.deepEqual(p.missing, []);
  assert.equal(prodGateDecision(GOOD, '20.0.0', '/api/vault/key').allow, true);
});

test('weak or placeholder JWT_SECRET does not count', () => {
  for (const weak of ['short', 'change-me-please-change-me', 'secret-key-secret-key-1']) {
    const p = evaluateProductionPosture({ ...GOOD, JWT_SECRET: weak }, '20.0.0');
    assert.equal(p.ok, false);
    assert.ok(p.missing.includes('JWT_SECRET'));
  }
});

test('malformed Firebase JSON does not count; GOOGLE_APPLICATION_CREDENTIALS does', () => {
  const bad = evaluateProductionPosture({ ...GOOD, FIREBASE_SERVICE_ACCOUNT: 'not-json' }, '20.0.0');
  assert.ok(bad.missing.includes('FIREBASE_SERVICE_ACCOUNT'));
  const alt = evaluateProductionPosture(
    { ...GOOD, FIREBASE_SERVICE_ACCOUNT: '', GOOGLE_APPLICATION_CREDENTIALS: '/etc/creds.json' },
    '20.0.0',
  );
  assert.equal(alt.ok, true);
});

test('RENDER platform signal without NODE_ENV=production is flagged', () => {
  const p = evaluateProductionPosture({ RENDER: 'true', REQUIRE_AUTH: 'true' }, '20.0.0');
  assert.equal(p.production, true);
  assert.ok(p.missing.includes('NODE_ENV'));
});

test('Node below the engines floor (20) is flagged', () => {
  const p = evaluateProductionPosture(GOOD, '18.19.0');
  assert.equal(p.ok, false);
  assert.ok(p.missing.includes('NODE_VERSION'));
});

test('bad posture refuses paid/vault paths with 503, health and public still serve', () => {
  for (const p of ['/api/vault/key', '/api/keys/set', '/api/billing/subscribe', '/api/llm/chat', '/api/stripe/checkout']) {
    const d = prodGateDecision(RENDER_POSTURE, '20.0.0', p);
    assert.equal(d.allow, false, p);
    assert.equal(d.status, 503, p);
  }
  assert.equal(prodGateDecision(RENDER_POSTURE, '20.0.0', '/api/model/health').allow, true);
  assert.equal(prodGateDecision(RENDER_POSTURE, '20.0.0', '/api/news').allow, true);
});

test('signature-verified webhooks are exempt under bad posture', () => {
  assert.equal(isPaidVaultPath('/api/stripe/webhook'), false);
  assert.equal(isPaidVaultPath('/api/sub-billing/webhook'), false);
  assert.equal(prodGateDecision(RENDER_POSTURE, '20.0.0', '/api/stripe/webhook').allow, true);
});

test('prefix matching is path-boundary anchored (no lookalike capture)', () => {
  assert.equal(isPaidVaultPath('/api/vault'), true);
  assert.equal(isPaidVaultPath('/api/vault/key'), true);
  assert.equal(isPaidVaultPath('/api/vaults'), false);
  assert.equal(isPaidVaultPath('/api/market-3d/buy'), true);
  assert.equal(isPaidVaultPath('/api/vault/key?x=1'), true);
});

test('middleware: 503 JSON with missing names under bad posture, next() otherwise', () => {
  const gate = makeProdGate(RENDER_POSTURE, '20.0.0');
  let status = null; let body = null; let nexted = false;
  gate(
    { originalUrl: '/api/vault/key' },
    { status(s) { status = s; return this; }, json(b) { body = b; return this; } },
    () => { nexted = true; },
  );
  assert.equal(status, 503);
  assert.equal(nexted, false);
  assert.ok(body.missing.includes('REQUIRE_AUTH'));
  let nexted2 = false;
  gate({ originalUrl: '/api/model/health' }, { status() { return this; }, json() { return this; } }, () => { nexted2 = true; });
  assert.equal(nexted2, true);
});

test('server-production mounts the gate before /api/vault', () => {
  const srv = fs.readFileSync(path.join(__dirname, '..', 'server-production.js'), 'utf8');
  const gateIdx = srv.indexOf('makeProdGate');
  const vaultIdx = srv.indexOf("app.use('/api/vault'");
  assert.ok(gateIdx > -1, 'gate mounted');
  assert.ok(vaultIdx > -1, 'vault mounted');
  assert.ok(gateIdx < vaultIdx, 'gate before vault');
});
