'use strict';
// Regression guards for the 2026-12 security sweep fixes that live in modules
// too heavy to boot in a unit test (api-proxy-routes, server-production,
// agent-engine): these assert the fix is present in the source, plus direct
// behaviour checks for the vault, paybox settle and demo-limit.
// Run: node --test backend/tests/security/hardening.test.js
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const B = path.join(__dirname, '..', '..');
const R = path.join(B, '..');
const src = (f) => fs.readFileSync(path.join(B, f), 'utf8');

test('C2: run_js is not a default agent tool and js-eval is not a skill recipe', () => {
  const ae = src('agent-engine.js');
  const base = ae.slice(ae.indexOf('BASE_TOOLS'), ae.indexOf(']', ae.indexOf('BASE_TOOLS')));
  assert.ok(!/run_js/.test(base), 'run_js must not be in BASE_TOOLS');
  assert.ok(!/['"]js-eval['"]\s*:/.test(src('skill-index.js')));
  const ap = src('api-proxy-routes.js');
  assert.match(ap, /CODE_TOOLS/);
  assert.match(ap, /codeExecutionEnabled\(\)/);
});

test('MCP and pay-guard admin routes require the admin token (spawn RCE closed)', () => {
  const ap = src('api-proxy-routes.js');
  for (const r of ["'/mcp/servers/add'", "'/mcp/connect'", "'/mcp/call'", "'/mcp/disconnect'", "'/mcp/tools'", "'/mcp/servers'", "'/pay/approve'", "'/pay/ledger'", "'/pay/pending'"]) {
    const re = new RegExp('router\\.(get|post)\\(' + r.replace(/[/]/g, '\\/') + ',\\s*requireAdmin\\b');
    assert.match(ap, re, r + ' must be admin-only');
  }
});

test('C6/H7: proxy-image and scrape go through the SSRF-safe fetch', () => {
  const ap = src('api-proxy-routes.js');
  const pi = ap.slice(ap.indexOf("'/proxy-image'"), ap.indexOf("'/proxy-image'") + 3000);
  assert.match(pi, /safeFetch/); assert.match(pi, /allowContentTypes/); assert.match(pi, /nosniff/);
  const sc = ap.slice(ap.indexOf("'/scrape'"), ap.indexOf("'/scrape'") + 3000);
  assert.match(sc, /assertPublicUrl|safeFetch/);
});

test('C8/C9/H4: signal-drop, paid skills and header reads use the verified session', () => {
  const sp = src('server-production.js');
  const sd = sp.slice(sp.indexOf("'/api/city/signal-drop'"), sp.indexOf("'/api/city/signal-drop'") + 1500);
  assert.match(sd, /requireUser/); assert.match(sd, /idempotency/i);
  assert.match(sp, /app\.use\(require\('\.\/auth-guard'\)\.identityContext\)/);
  assert.match(sp, /originGuard/);
  assert.match(sp, /boot-check'\)\.enforce\(\)/);
  assert.ok(!/onrender\\\.com\$\/i\.test\(origin\)/.test(sp), 'no *.onrender.com CORS wildcard');
  const ap = src('api-proxy-routes.js');
  assert.ok(!/req\.headers\['x-user-id'\]/.test(ap), 'api-proxy-routes no longer reads x-user-id');
});

test('M9: ElevenLabs voice_id is validated before it reaches the upstream path', () => {
  assert.match(src('api-proxy-routes.js'), /\^\[A-Za-z0-9\]\{10,40\}\$/);
});

test('C9: paybox settle refuses anonymous / guest buyers', async () => {
  const ps = require('../../lib/paybox-settle');
  for (const user of ['', 'local', 'guest:abc']) {
    const r = await ps.settle({ user, itemId: 'x', sellerAgent: 'a', amountCredits: 1, reason: 't' }).catch((e) => ({ error: e }));
    assert.ok(r.error || r.ok === false || r.status === 401 || r.code === 'AUTH_REQUIRED', 'buyer ' + JSON.stringify(user) + ' must be refused');
  }
});

test('demo-limit: BYOK exemption only via a verified key (no header heuristics)', () => {
  const dl = require('../../demo-limit');
  assert.equal(dl.hasBYOK({ headers: { 'x-api-key': 'sk-anything', 'x-byok': '1' }, body: { apiKey: 'x' } }), false);
  assert.equal(dl.hasBYOK({ byok: true, headers: {} }), true);
});

test('vault: custom APIs cannot target private hosts', async () => {
  const v = require('../../lib/api-vault');
  await assert.rejects(() => v.registerCustom({ user: 'alice1', name: 'x', baseUrl: 'http://169.254.169.254/', services: [{ name: 's', path: '/a' }] }));
  await assert.rejects(() => v.registerCustom({ user: 'alice1', name: 'x', baseUrl: 'http://127.0.0.1:3000/', services: [{ name: 's', path: '/a' }] }));
});

test('render.yaml declares the required secrets as sync:false and auth on', () => {
  const y = fs.readFileSync(path.join(R, 'render.yaml'), 'utf8');
  for (const k of ['SHADDAI_ADMIN_ID', 'ADMIN_TOKEN', 'JWT_SECRET', 'KEY_STORE_SECRET', 'ARENA_SECRET']) {
    assert.match(y, new RegExp('key: ' + k + '\\s*\\n\\s*sync: false'), k);
  }
  assert.match(y, /key: REQUIRE_AUTH\s*\n\s*value: "true"/);
  assert.ok(!/FORCE REDEPLOY/.test(y));
});

test('arena secret is no longer tracked by git and is required in production', () => {
  let tracked = '';
  try { tracked = execFileSync('git', ['ls-files', 'backend/data/arena-secret.txt'], { cwd: R }).toString().trim(); } catch (_) {}
  assert.equal(tracked, '');
  assert.match(fs.readFileSync(path.join(R, '.gitignore'), 'utf8'), /backend\/data\/arena-secret\.txt/);
  assert.match(src('arena-routes.js'), /ARENA_SECRET is required in production/);
});
