'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { loadSsrfGuard } = require('../lib/ssrf-guard-loader');

test('loader throw fails closed: checks reject instead of allowing the URL', async () => {
  const guard = loadSsrfGuard(() => { throw new Error('module missing'); });
  await assert.rejects(() => guard.assertPublicUrl('http://169.254.169.254/latest/meta-data'), /SSRF guard unavailable/);
  await assert.rejects(() => guard.assertPublicHost('127.0.0.1'), /SSRF guard unavailable/);
});

test('invalid guard shape fails closed', async () => {
  for (const bad of [null, undefined, {}, { assertPublicUrl: 'nope' }]) {
    const guard = loadSsrfGuard(() => bad);
    await assert.rejects(() => guard.assertPublicUrl('https://example.com/'), /SSRF guard unavailable/);
  }
});

test('valid guard passes through unchanged', async () => {
  const stub = { assertPublicUrl: async (u) => 'ok:' + u };
  const guard = loadSsrfGuard(() => stub);
  assert.equal(await guard.assertPublicUrl('https://example.com/'), 'ok:https://example.com/');
});

test('real guard blocks loopback and cloud-metadata literals, allows a public IP literal', async () => {
  const guard = loadSsrfGuard();
  await assert.rejects(() => guard.assertPublicUrl('http://127.0.0.1:9/pin'), /blocked/);
  await assert.rejects(() => guard.assertPublicUrl('http://169.254.169.254/latest/meta-data'), /blocked/);
  await assert.rejects(() => guard.assertPublicUrl('http://10.0.0.5/'), /blocked/);
  assert.equal(await guard.assertPublicUrl('http://93.184.216.34/'), 'http://93.184.216.34/');
});

test('agent-engine loads the guard fail-closed (no allow-all fallback remains)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'agent-engine.js'), 'utf8');
  assert.ok(!src.includes('assertPublicUrl: async (u) => u'), 'allow-all SSRF fallback must not remain');
  assert.match(src, /require\('\.\/lib\/ssrf-guard-loader'\)\.loadSsrfGuard\(\)/, 'agent-engine must load via the fail-closed loader');
});
