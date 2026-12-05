'use strict';
/**
 * Deployed smoke pin (Release Gate G3, 2026-11-27).
 *
 * The CI gate proves the code, but nothing proved a deployment:
 * a suspended, misrouted, or half-booted site would only be
 * found by a human opening it. These tests stand up a stub
 * deployment with the real routes' payload shapes and prove
 * the smoke runner passes a healthy deployment, fails exactly
 * the broken journey on an unhealthy one, and that the CLI
 * exit code carries the verdict for deploy scripts.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { runSmokeChecks } = require('./lib/deployed-smoke');

function startStub(opts = {}) {
  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && req.url === '/api/health') {
      if (opts.healthStatus && opts.healthStatus !== 200) return send(opts.healthStatus, { error: 'down' });
      return send(200, { status: 'operational', version: 'stub-1', timestamp: new Date().toISOString() });
    }
    if (req.method === 'GET' && req.url === '/api/agent-forge/kits') {
      return send(200, { ok: true, kits: [{ id: 'kit-1' }] });
    }
    if (req.method === 'GET' && req.url === '/api/agent-forge/traits') {
      return send(200, { ok: true, traits: [{ id: 'trait-1' }] });
    }
    if (req.method === 'POST' && req.url === '/api/agent-forge/import/preview') {
      if (opts.gateStatus && opts.gateStatus !== 401) return send(opts.gateStatus, { ok: true, preview: {} });
      return send(401, { ok: false, error: 'Sign in to forge or import agents.' });
    }
    return send(404, { ok: false, error: 'not found' });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function withStub(opts, fn) {
  const { server, base } = await startStub(opts);
  try { return await fn(base); } finally { server.close(); }
}

test('healthy stub deployment passes every smoke check', async () => {
  await withStub({}, async (base) => {
    const result = await runSmokeChecks(base);
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.checks.length, 4);
    assert.ok(result.checks.every((c) => c.ok));
    assert.deepStrictEqual(result.checks.map((c) => c.name), ['health', 'forge-kits', 'forge-traits', 'import-auth-gate']);
  });
});

test('unhealthy health fails exactly the health check', async () => {
  await withStub({ healthStatus: 500 }, async (base) => {
    const result = await runSmokeChecks(base);
    assert.strictEqual(result.ok, false);
    const byName = Object.fromEntries(result.checks.map((c) => [c.name, c.ok]));
    assert.deepStrictEqual(byName, { health: false, 'forge-kits': true, 'forge-traits': true, 'import-auth-gate': true });
  });
});

test('open import gate fails the auth-gate check', async () => {
  await withStub({ gateStatus: 200 }, async (base) => {
    const result = await runSmokeChecks(base);
    assert.strictEqual(result.ok, false);
    const gate = result.checks.find((c) => c.name === 'import-auth-gate');
    assert.strictEqual(gate.ok, false);
    assert.strictEqual(gate.status, 200);
  });
});

test('invalid base URL fails as a config check, never as a pass', async () => {
  const result = await runSmokeChecks('not a url');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.checks[0].name, 'config');
});

// Async spawn: the stub server lives in this process, so a
// blocking spawn would freeze it and deadlock the CLI child.
function runCli(base) {
  const cli = path.join(__dirname, 'deployed-smoke.js');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli], {
      env: { ...process.env, SMOKE_BASE_URL: base },
    });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; });
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timed out')); }, 15000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout }); });
  });
}

test('CLI exit code carries the verdict', async () => {
  await withStub({}, async (base) => {
    const run = await runCli(base);
    assert.strictEqual(run.status, 0);
    assert.match(run.stdout, /SMOKE PASS 4\/4/);
  });
  await withStub({ healthStatus: 503 }, async (base) => {
    const run = await runCli(base);
    assert.strictEqual(run.status, 1);
    assert.match(run.stdout, /SMOKE FAIL/);
  });
});
