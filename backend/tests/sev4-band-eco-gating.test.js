/* G1 SEV-4 band fix — eco subgroup (M2, A10, A12, A13, A16, A17).
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev4-band-probe-receipt-2026-11-22.md
 *   M2  POST /api/eco/paybox/create-intent anon 200 (intent as `local`, $0.25)
 *       -> signed-in only; intent user_id forced from the verified session.
 *   A10 POST /api/directory/register     anon 200 (registered an instance)
 *       -> signed-in only; owner forced from the verified session (the
 *       dashboard sends a client-supplied owner — ignored); re-registering
 *       an id owned by someone else is a 403 (register() overwrites by id).
 *   A12 POST /api/eco/bridge/register    anon 200 (registered a bridge agent)
 *       -> signed-in only; owner forced from the verified session and now
 *       stored on the agent record (shaddai-mcp/lib/eco-bridge.js); same
 *       overwrite guard as A10. Pre-fix records have no owner (legacy).
 *   A13 POST /api/eco/workflows/create  anon 200 (created a workflow)
 *       -> signed-in only; creator forced from the verified session.
 *   A16 POST /api/eco/plots/create      anon 200 (real plot in 'bazaar')
 *       -> signed-in only. Plots are created owner:null/available —
 *       ownership is established by plots/buy, which already checks the
 *       caller's identity (owned()).
 *   A17 POST /api/eco/mastery/create     anon 200 (pack for a bogus instance)
 *       -> signed-in only; creator forced from the verified session and now
 *       stored on the pack record (shaddai-mcp/lib/eco-mastery.js).
 *   Caller census (public/ grep, 2026-11-22): A10 directory.html (EcoUI.jost),
 *   A13 workflows-builder.html (EcoUI.api), A16 plots-marketplace.html
 *   (EcoUI.jost) — all via EcoUI.api, which attaches the Bearer token when
 *   signed in, so signed-in dashboard flows keep working; signed-out
 *   creation 401s. No dashboard caller for M2/A12/A17.
 *
 *   node --test backend/tests/sev4-band-eco-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The router runs in a CHILD process (sev4-band-eco-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the router reads/writes the REAL shaddai-mcp/data files (no env
 * override exists): eco-intents.json, eco-directory.json, eco-bridge.json,
 * eco-workflows.json, eco-plots.json, eco-mastery.json (+ backend/data/
 * eco-audit.log, appended by audit()). This file captures each file's exact
 * bytes (or absence) before the run and restores them in after() if anything
 * changed, then asserts the md5s match — the suite must leave the data dirs
 * byte-identical. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const ECO_DATA = path.join(__dirname, '..', '..', 'shaddai-mcp', 'data');
const BACKEND_DATA = path.join(__dirname, '..', 'data');
const FILES = [
  ['eco-intents.json', ECO_DATA], ['eco-directory.json', ECO_DATA],
  ['eco-bridge.json', ECO_DATA], ['eco-workflows.json', ECO_DATA],
  ['eco-plots.json', ECO_DATA], ['eco-mastery.json', ECO_DATA],
  ['eco-audit.log', BACKEND_DATA],
];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const [f, dir] of FILES) {
  const p = path.join(dir, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const [f] of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev4-band-eco-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '', ECO_OWN_SCHEDULER: 'false' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 60000);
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
  for (const [f, dir] of FILES) {
    const p = path.join(dir, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, url, body, uid) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function readEco(f) {
  try { return JSON.parse(fs.readFileSync(path.join(ECO_DATA, f), 'utf8')); }
  catch (_) { return null; }
}
function ecoMd5(f) {
  const p = path.join(ECO_DATA, f);
  return fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
}

test('M2 paybox/create-intent anon -> 401, intents file untouched', async () => {
  const r = await call('POST', '/api/eco/paybox/create-intent', { tool: 'zerox_price' });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-intents.json'), ORIG_MD5['eco-intents.json']);
});

test('M2 paybox/create-intent signed-in -> 200, user_id forced to own uid', async () => {
  const r = await call('POST', '/api/eco/paybox/create-intent', { tool: 'zerox_price', userId: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.intent.user_id, 'alice');
});

test('A10 directory/register anon -> 401, directory file untouched', async () => {
  const r = await call('POST', '/api/directory/register', { id: 'sev4-probe-inst', templateId: 'bogus-template', name: 'SEV4 PROBE' });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-directory.json'), ORIG_MD5['eco-directory.json']);
});

test('A10 directory/register signed-in -> 200, owner forced; other-owner re-register -> 403', async () => {
  const r = await call('POST', '/api/directory/register', { id: 'sev4-probe-inst', templateId: 'bogus-template', name: 'SEV4 PROBE', owner: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.instance.owner, 'alice');
  const d = readEco('eco-directory.json') || {};
  assert.equal((d.instances || {})['sev4-probe-inst'].owner, 'alice');
  const bob = await call('POST', '/api/directory/register', { id: 'sev4-probe-inst', templateId: 'bogus-template', name: 'SEV4 PROBE HIJACK' }, 'bob');
  assert.equal(bob.status, 403);
  assert.equal((readEco('eco-directory.json').instances || {})['sev4-probe-inst'].name, 'SEV4 PROBE');
});

test('A12 bridge/register anon -> 401, bridge file untouched', async () => {
  const r = await call('POST', '/api/eco/bridge/register', { id: 'sev4-probe-agent', url: 'https://example.invalid/agent', name: 'SEV4 PROBE' });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-bridge.json'), ORIG_MD5['eco-bridge.json']);
});

test('A12 bridge/register signed-in -> 200, owner stored; other-owner re-register -> 403', async () => {
  const r = await call('POST', '/api/eco/bridge/register', { id: 'sev4-probe-agent', url: 'https://example.invalid/agent', name: 'SEV4 PROBE', owner: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.agent.owner, 'alice');
  const bob = await call('POST', '/api/eco/bridge/register', { id: 'sev4-probe-agent', url: 'https://example.invalid/agent2', name: 'SEV4 PROBE HIJACK' }, 'bob');
  assert.equal(bob.status, 403);
  assert.equal((readEco('eco-bridge.json').agents || {})['sev4-probe-agent'].url, 'https://example.invalid/agent');
});

test('A13 eco/workflows/create anon -> 401, workflows file untouched', async () => {
  const r = await call('POST', '/api/eco/workflows/create', { name: 'SEV4 PROBE', steps: [{ tool: 'bogus-tool', args: {} }] });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-workflows.json'), ORIG_MD5['eco-workflows.json']);
});

test('A13 eco/workflows/create signed-in -> 200, creator forced to own uid', async () => {
  const r = await call('POST', '/api/eco/workflows/create', { name: 'SEV4 PROBE', steps: [{ tool: 'bogus-tool', args: {} }], creator: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.workflow.creator, 'alice');
});

test('A16 eco/plots/create anon -> 401, plots file untouched', async () => {
  const r = await call('POST', '/api/eco/plots/create', { districtId: 'bazaar', name: 'SEV4 PROBE PLOT' });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-plots.json'), ORIG_MD5['eco-plots.json']);
});

test('A16 eco/plots/create signed-in -> 200, plot available (owner null until buy)', async () => {
  const r = await call('POST', '/api/eco/plots/create', { districtId: 'bazaar', name: 'SEV4 PROBE PLOT' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.plot.district, 'bazaar');
  assert.equal(r.body.plot.status, 'available');
  assert.equal(r.body.plot.owner, null);
});

test('A17 eco/mastery/create anon -> 401, mastery file untouched', async () => {
  const r = await call('POST', '/api/eco/mastery/create', { instance_id: 'bogus-instance', name: 'SEV4 PROBE PACK', price_usdc: 5 });
  assert.equal(r.status, 401);
  assert.equal(ecoMd5('eco-mastery.json'), ORIG_MD5['eco-mastery.json']);
});

test('A17 eco/mastery/create signed-in -> 200, creator stored', async () => {
  const r = await call('POST', '/api/eco/mastery/create', { instance_id: 'bogus-instance', name: 'SEV4 PROBE PACK', price_usdc: 5, creator: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.pack.creator, 'alice');
});
