/* G1 ECO-SUBAGENTS GATING — gate the 3 routes the 2026-11-24 live probe
 * proved take unauthenticated persistent writes, live-proven OPEN
 * 2026-11-24 ~14:54-14:55 EST in deployed posture (NODE_ENV=production,
 * REQUIRE_AUTH=false, port 8981) before this fix:
 *   1 POST /api/eco/subagents/delegate — anon {"sub_id":"<victim sub>",
 *     "tasks":["g1-probe-task"],"est_usd":1.00} -> 200, persisted work
 *     wk-65d3776bdb09 to shaddai-mcp/data/eco-subagents.json and flipped
 *     the victim sub to 'working'. softAuth only, no owner check.
 *   2 POST /api/eco/subagents/complete — NO auth middleware at all.
 *     anon {"work_id":"wk-65d3776bdb09"} -> 200, marked the victim's work
 *     done with forged results and credited the victim sub calls_done
 *     0->1, earned_usd 0->1.
 *   3 POST /api/eco/ledger/receipt — anon {"caller":"victim-uid-g1probe",
 *     "amount_usdc":0.01} -> 200, persisted receipt RXmwv45ufsv91n to
 *     shaddai-mcp/data/eco-ledger.json + an eco-audit.log line as
 *     user=local. softAuth + owned() did NOT stop it: owned() only fires
 *     when req.userId is a real uid, and anon 'local' passes it. (The
 *     comment above ledger/pay claiming this route was "signed-in only"
 *     was wrong.)
 * Fixes (uncommitted, local only):
 *   1 eco-routes.js: _requireSignedIn + sub-parent owner check on
 *     delegate; _requireSignedIn + work-parent owner check on complete
 *     (complete also gains softAuth, which it lacked entirely); audit
 *     lines for both, matching spawn/receipt.
 *   2 eco-routes.js: _requireSignedIn on ledger/receipt + caller forced
 *     to the verified session uid (never the body), mirroring ledger/pay.
 *   3 shaddai-mcp/lib/eco-subagents.js: getSub/getWork read-only lookups
 *     for the owner checks (additive exports, no behaviour change).
 * No dashboard caller exists for any of the three routes (grep clean);
 * the scheduler/workflow runner call the lib in-process, not these routes.
 *
 *   node --test backend/tests/g1-eco-subagents-gating.test.js < /dev/null
 * Reuses the g1-valid-payload-gating-server.js fixture (same routers,
 * NODE_ENV=test child process). Signed-in = x-user-id header (fixture runs
 * NODE_ENV=test, where softAuth honours that header; production ignores it
 * and requires a verified Bearer token).
 * SAFETY: restores shaddai-mcp/data/eco-subagents.json,
 * shaddai-mcp/data/eco-ledger.json + backend/data/eco-audit.log to exact
 * pre-run bytes (or absence) and asserts md5s match. All probe values are
 * BOGUS-PROBE-* — never real.
 * SEMANTICS UPDATE 2026-11-24 (option (b), anti-oracle alignment): the
 * delegate/complete not-found and not-yours responses were aligned to the
 * staged design — uniform 404 with the same message for missing vs
 * not-yours — superseding this suite's original 403 (not-yours) / 400
 * (bogus id) expectations, which encoded the first applied fix's distinct
 * codes and leaked sub/work existence + ownership to signed-in callers.
 * The four affected expectations below now assert 404. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const MCP_DATA = path.join(__dirname, '..', '..', 'shaddai-mcp', 'data');
const FILES = [
  [DATA, 'eco-audit.log'],
  [MCP_DATA, 'eco-subagents.json'],
  [MCP_DATA, 'eco-ledger.json'],
];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = new Map();
for (const [dir, f] of FILES) {
  const p = path.join(dir, f);
  ORIG.set(p, fs.existsSync(p) ? fs.readFileSync(p) : null);
}
const ORIG_MD5 = new Map();
for (const [p, b] of ORIG) ORIG_MD5.set(p, b ? md5(b) : null);

const UID = 'g1-probe-user';
const VICTIM = 'g1-probe-victim';
const OTHER = 'g1-probe-other';

let base, child;
let victimSubId, victimWorkId;
test.before(async () => {
  child = fork(path.join(__dirname, 'g1-valid-payload-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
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
  // Seed a victim sub owned by VICTIM via the lib (same code the server
  // uses); the fixture child reads the same files from disk per request.
  const subagents = require(path.join(__dirname, '..', '..', 'shaddai-mcp', 'lib', 'eco-subagents'));
  const sub = subagents.spawnSubAgent({ parent_id: VICTIM, role: 'runner', name: 'g1-victim-runner' });
  assert.ok(sub && sub.id && !sub.error, 'victim sub seed must succeed, got ' + JSON.stringify(sub));
  victimSubId = sub.id;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  for (const [p, orig] of ORIG) {
    if (orig === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(orig)) fs.writeFileSync(p, orig);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5.get(p), p + ' must be byte-identical after the run');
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
function readStore(dir, f) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
  catch (_) { return null; }
}
function storeBytes(dir, f) {
  try { return fs.readFileSync(path.join(dir, f)); } catch (_) { return null; }
}

test('delegate anon -> 401, eco-subagents.json untouched', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: victimSubId, tasks: ['g1-probe-task'], est_usd: 1.00 });
  assert.equal(r.status, 401);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('delegate signed-in as victim parent -> 200, work queued on own sub', async () => {
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: victimSubId, tasks: ['g1-probe-task'], est_usd: 1.00 }, VICTIM);
  assert.equal(r.status, 200);
  assert.ok(r.body.id, 'work id must be returned');
  victimWorkId = r.body.id;
  assert.equal(r.body.sub_id, victimSubId);
  assert.equal(r.body.parent_id, VICTIM);
  assert.equal(r.body.status, 'queued');
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const sub = store && store.subs && store.subs[victimSubId];
  assert.ok(sub, 'victim sub must exist on disk');
  assert.equal(sub.status, 'working');
  assert.ok((store.work || []).some((w) => w.id === victimWorkId), 'work item must be persisted');
});

test('delegate signed-in as other user -> 404, store untouched', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: victimSubId, tasks: ['g1-probe-task-2'] }, OTHER);
  assert.equal(r.status, 404);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('delegate signed-in bogus sub -> 404, no write', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: 'sub-does-not-exist-xyz', tasks: ['x'] }, VICTIM);
  assert.equal(r.status, 404);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('complete anon -> 401, eco-subagents.json untouched', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: victimWorkId, results: { note: 'g1-probe' } });
  assert.equal(r.status, 401);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('complete signed-in as other user -> 404, store untouched', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: victimWorkId, results: { note: 'g1-probe' } }, OTHER);
  assert.equal(r.status, 404);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('complete signed-in as owner -> 200, work done, sub credited', async () => {
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: victimWorkId, results: { note: 'g1-probe-complete' } }, VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'done');
  assert.equal(r.body.results.note, 'g1-probe-complete');
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const sub = store && store.subs && store.subs[victimSubId];
  assert.equal(sub.calls_done, 1);
  assert.equal(sub.earned_usd, 1);
  assert.equal(sub.status, 'idle');
  const w = (store.work || []).find((x) => x.id === victimWorkId);
  assert.equal(w.status, 'done');
  assert.ok(w.completed_at, 'completed_at must be set');
});

test('complete signed-in bogus work -> 404, no write', async () => {
  const before = storeBytes(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: 'wk-does-not-exist-xyz', results: {} }, VICTIM);
  assert.equal(r.status, 404);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-subagents.json'), before);
});

test('ledger/receipt anon -> 401, eco-ledger.json untouched', async () => {
  const before = storeBytes(MCP_DATA, 'eco-ledger.json');
  const r = await call('POST', '/api/eco/ledger/receipt', { caller: VICTIM, instance_id: 'victim-instance', tool: 'call', amount_usdc: 0.01, note: 'g1-probe-receipt' });
  assert.equal(r.status, 401);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-ledger.json'), before);
});

test('ledger/receipt signed-in -> 200, caller forced to session uid', async () => {
  const r = await call('POST', '/api/eco/ledger/receipt', { caller: VICTIM, instance_id: 'own-instance', tool: 'call', amount_usdc: 0.01, note: 'g1-probe-receipt' }, UID);
  assert.equal(r.status, 200);
  assert.ok(r.body.receipt && r.body.receipt.id, 'receipt must be returned');
  assert.equal(r.body.receipt.caller, UID, 'caller must be the session uid, never the body');
  assert.equal(r.body.receipt.amount_usdc, 0.01);
  const ledger = readStore(MCP_DATA, 'eco-ledger.json');
  const rec = (ledger && ledger.receipts || []).find((x) => x.id === r.body.receipt.id);
  assert.ok(rec, 'receipt must be persisted');
  assert.equal(rec.caller, UID);
});

test('ledger/receipt signed-in over cap -> 400, no write', async () => {
  const before = storeBytes(MCP_DATA, 'eco-ledger.json');
  const r = await call('POST', '/api/eco/ledger/receipt', { caller: UID, amount_usdc: 99999 }, UID);
  assert.equal(r.status, 400);
  assert.deepEqual(storeBytes(MCP_DATA, 'eco-ledger.json'), before);
});
