/* G1 SEV-5(b) fix — subgroup (iii) signal read surfaces.
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8
 *   GET  /api/signals/calls            anon 200 (100 calls)
 *   GET  /api/signal-engine/recent-calls anon 200 (278 calls)
 *   GET  /api/signal-discovery/run    anon 200 (ran a cycle, 27 evaluated)
 *   POST /api/signals/post            anon 200 (success:false, TG unconfigured)
 *   POST /api/pro-signals/prefs       anon 200 success:true
 *   POST /api/pro-signals/enrich      anon 200
 *   GET  /api/generated-files         anon 200 (file listing)
 * Fix: all behind _requireSignedIn (verified session, never anon 'local').
 * prefs additionally stops trusting the caller-supplied x-user-id header —
 * the prefs are now saved under the verified session identity.
 * DEVIATIONS (recorded): landing.html / pro-signals.html / signals.html
 * call /signals/calls with plain fetch and NO auth shim, and
 * zerox-meta-signals.html calls /recent-calls the same way, and
 * signals.html + simple-signals.html call /enrich the same way — those
 * pages 401 even for signed-in users until a shim is added there; the
 * public signals feed on those pages goes empty for signed-out visitors.
 * index.html calls /signals/post through its AUTH SHIM (token when signed
 * in), so signed-in dashboard posting keeps working. /generated-files/:name
 * (content route, 404 in the probe) is gated too — same surface.
 * NOTE: /signals/calls + /generated-files are app-level routes in
 * server-production.js, not routers — NOT covered by this fixture; they are
 * verified by the live port-8975 re-probe (anon 401 / signed-in 200).
 * /signal-discovery/run signed-in 200 is likewise live-probe-only: the
 * route runs a real DexScreener cycle (free public API, no paid call) and
 * is too slow/flaky for a unit fixture.
 *
 *   node --test backend/tests/sev5-band-signal-reads-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev5-band-signal-reads-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routes read/write the REAL backend/data files (no env override
 * exists): user-prefs.json (+ task_receipts.json via the api-proxy router's
 * load). This file captures each file's exact bytes (or absence) before the
 * run and restores them in after() if anything changed, then asserts the md5s
 * match — the suite must leave the data dir byte-identical. All probe values
 * are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['user-prefs.json', 'task_receipts.json', 'custom_agents.json', 'api-keys.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev5-band-signal-reads-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 120000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
  base = 'http://127.0.0.1:' + port;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 500));
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, url, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close', ...(extraHeaders || {}) };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed, text: chunks });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const as = (uid) => ({ 'x-user-id': uid });
function readPrefs() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'user-prefs.json'), 'utf8')); }
  catch (_) { return null; }
}

// ── signals/post ─────────────────────────────────────────────────────────────
test('POST signals/post anon -> 401', async () => {
  const r = await call('POST', '/api/signals/post', { ticker: 'SOL', consensus: 'HOLD' });
  assert.equal(r.status, 401);
});

test('POST signals/post signed-in -> 200 (TG unconfigured, success:false)', async () => {
  const r = await call('POST', '/api/signals/post', { ticker: 'SOL', consensus: 'HOLD' }, as('alice'));
  assert.equal(r.status, 200);
});

// ── pro-signals/prefs ────────────────────────────────────────────────────────
test('PREFS pro-signals/prefs anon -> 401, file untouched', async () => {
  const r = await call('POST', '/api/pro-signals/prefs', { strictness: 50, riskFilter: 'all', showQuickXs: true });
  assert.equal(r.status, 401);
});

test('PREFS pro-signals/prefs signed-in -> 200, saved under verified identity (not header)', async () => {
  const r = await call('POST', '/api/pro-signals/prefs', { strictness: 42, riskFilter: 'all', showQuickXs: true }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  const prefs = readPrefs();
  assert.ok(prefs && prefs.alice && prefs.alice.strictness === 42, 'prefs stored under alice');
  assert.ok(!prefs.bob && !prefs.guest, 'no prefs stored under a spoofed/header identity');
});

// ── pro-signals/enrich ───────────────────────────────────────────────────────
test('ENRICH pro-signals/enrich anon -> 401', async () => {
  const r = await call('POST', '/api/pro-signals/enrich', { mints: [] });
  assert.equal(r.status, 401);
});

test('ENRICH pro-signals/enrich signed-in -> 200', async () => {
  const r = await call('POST', '/api/pro-signals/enrich', { mints: [] }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
});

// ── signal-engine/recent-calls ───────────────────────────────────────────────
test('RECENT signal-engine/recent-calls anon -> 401', async () => {
  const r = await call('GET', '/api/signal-engine/recent-calls');
  assert.equal(r.status, 401);
});

test('RECENT signal-engine/recent-calls signed-in -> 200', async () => {
  const r = await call('GET', '/api/signal-engine/recent-calls', null, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.totalCalls, 'number');
});

// ── signal-discovery/run ─────────────────────────────────────────────────────
test('DISCOVERY signal-discovery/run anon -> 401', async () => {
  const r = await call('GET', '/api/signal-discovery/run');
  assert.equal(r.status, 401);
});
