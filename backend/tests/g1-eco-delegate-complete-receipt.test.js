/* G1 ECO DELEGATE/COMPLETE/RECEIPT GATING — STAGED 2026-11-24, NOT YET RUN.
 * Staged by the away-work-loop run ~13:50 EST: home writes were blocked by
 * an EDQUOT quota flap (41G free on paper), so this suite could NOT be
 * copied into backend/tests/ or run against the gate this run. The fix it
 * covers lives in apply-fix.py (same staging dir). Next lane: copy this
 * file to backend/tests/, run apply-fix.py, then:
 *   node --test backend/tests/g1-eco-delegate-complete-receipt.test.js
 *   TMPDIR=$HOME/tmp npm test   (expect 786 + 11 = 797)
 *   + live re-proof in production posture (see README.md).
 *
 * What the three routes did pre-fix (code-read + handler analysis; the
 * LIVE anon-write proof is still owed — the EDQUOT flap blocked every
 * persist this run, so no live probe could prove or disprove a write):
 *   1 POST /api/eco/ledger/receipt — softAuth + owned() only. owned()
 *     passes when req.userId is the anon 'local' bucket, so ANY anon caller
 *     could log a receipt as any caller/instance (ledger.logReceipt
 *     persists to shaddai-mcp/data/eco-ledger.json + audit). The comment
 *     above ledger/pay claiming the receipt route was "already signed-in
 *     only" was STALE — same class as the spawn comment fixed 2026-11-24.
 *   2 POST /api/eco/subagents/delegate — softAuth only, no _requireSignedIn,
 *     no ownership check. Anon could delegate work to ANY existing sub:
 *     sub -> 'working', work item queued + persisted to
 *     shaddai-mcp/data/eco-subagents.json, earnings attributable to the
 *     victim sub. Needs an existing sub_id to write (none exists on disk
 *     today — shaddai-mcp/data/ has no eco-subagents.json).
 *   3 POST /api/eco/subagents/complete — NO auth middleware at all, not
 *     even softAuth. Anon could complete ANY queued work item:
 *     subagents.complete persists (status done, calls_done + earned_usd
 *     credited to the sub). Needs an existing queued work item to write.
 * Fixes (apply-fix.py): _requireSignedIn on all three; receipt forces
 * caller = session uid (body caller ignored); delegate/complete check
 * ownership via new lib lookups getSub/getWork (404, same message for
 * missing vs not-yours, no ownership oracle); audit lines added to
 * delegate/complete. No dashboard caller exists for any of the three
 * (grep clean 2026-11-24); the in-process scheduler calls
 * subagents.complete directly, not over HTTP.
 * Reuses the g1-valid-payload-gating-server.js fixture (same routers,
 * NODE_ENV=test child process). Signed-in = x-user-id header.
 * SAFETY: restores shaddai-mcp/data/eco-subagents.json,
 * shaddai-mcp/data/eco-ledger.json + backend/data/eco-audit.log to exact
 * pre-run bytes (or absence) and asserts md5s match. All probe values are
 * BOGUS-PROBE-* — never real. */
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

let base, child;
let ownerSubId = null;
let workId = null;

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

// --- receipt ---

test('ledger/receipt anon -> 401, eco-ledger.json untouched', async () => {
  const before = readStore(MCP_DATA, 'eco-ledger.json');
  const r = await call('POST', '/api/eco/ledger/receipt', { caller: VICTIM, instance_id: 'g1-probe-instance', amount_usdc: 1.23 });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(MCP_DATA, 'eco-ledger.json'), before);
});

test('ledger/receipt signed-in -> 200, caller forced to session uid', async () => {
  const r = await call('POST', '/api/eco/ledger/receipt', { caller: VICTIM, instance_id: 'g1-probe-instance', amount_usdc: 1.23, note: 'g1-probe' }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.receipt.caller, UID, 'body caller must be ignored; session uid is stamped');
  assert.equal(r.body.receipt.instance_id, 'g1-probe-instance');
  assert.equal(r.body.receipt.amount_usdc, 1.23);
  const store = readStore(MCP_DATA, 'eco-ledger.json');
  const rec = (store && store.receipts || []).find((x) => x && x.id === r.body.receipt.id);
  assert.ok(rec, 'probe receipt must exist on disk');
  assert.equal(rec.caller, UID);
});

test('ledger/receipt signed-in over cap -> 400', async () => {
  const before = readStore(MCP_DATA, 'eco-ledger.json');
  const r = await call('POST', '/api/eco/ledger/receipt', { amount_usdc: 2501 }, UID);
  assert.equal(r.status, 400);
  assert.deepEqual(readStore(MCP_DATA, 'eco-ledger.json'), before);
});

// --- delegate ---

test('setup: spawn owner sub signed-in', async () => {
  const r = await call('POST', '/api/eco/subagents/spawn', { role: 'runner' }, UID);
  assert.equal(r.status, 200);
  assert.ok(r.body.sub && r.body.sub.id, 'sub must be returned');
  assert.equal(r.body.sub.parent_id, UID);
  ownerSubId = r.body.sub.id;
});

test('subagents/delegate anon -> 401, eco-subagents.json untouched', async () => {
  const before = readStore(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: ownerSubId, tasks: ['g1 probe task'] });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(MCP_DATA, 'eco-subagents.json'), before);
});

test('subagents/delegate signed-in owner -> 200, work queued', async () => {
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: ownerSubId, tasks: ['g1 probe task'], est_usd: 1.5 }, UID);
  assert.equal(r.status, 200);
  assert.ok(r.body.id, 'work item id must be returned');
  assert.equal(r.body.status, 'queued');
  assert.equal(r.body.parent_id, UID);
  workId = r.body.id;
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const w = (store && store.work || []).find((x) => x && x.id === workId);
  assert.ok(w, 'probe work item must exist on disk');
  assert.equal(store.subs[ownerSubId].status, 'working');
});

test('subagents/delegate signed-in non-owner -> 404, nothing queued', async () => {
  const before = readStore(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: ownerSubId, tasks: ['g1 victim task'] }, VICTIM);
  assert.equal(r.status, 404);
  assert.deepEqual(readStore(MCP_DATA, 'eco-subagents.json'), before);
});

test('subagents/delegate signed-in bogus sub -> 404', async () => {
  const r = await call('POST', '/api/eco/subagents/delegate', { sub_id: 'sub-does-not-exist', tasks: ['x'] }, UID);
  assert.equal(r.status, 404);
});

// --- complete ---

test('subagents/complete anon -> 401, work still queued', async () => {
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: workId, results: { g1: 'probe' } });
  assert.equal(r.status, 401);
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const w = (store && store.work || []).find((x) => x && x.id === workId);
  assert.equal(w.status, 'queued');
});

test('subagents/complete signed-in non-owner -> 404, work still queued', async () => {
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: workId, results: { g1: 'probe' } }, VICTIM);
  assert.equal(r.status, 404);
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const w = (store && store.work || []).find((x) => x && x.id === workId);
  assert.equal(w.status, 'queued');
});

test('subagents/complete signed-in owner -> 200, work done + sub credited', async () => {
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: workId, results: { g1: 'probe' } }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'done');
  assert.deepEqual(r.body.results, { g1: 'probe' });
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const w = (store && store.work || []).find((x) => x && x.id === workId);
  assert.equal(w.status, 'done');
  assert.equal(store.subs[ownerSubId].calls_done, 1);
  assert.equal(store.subs[ownerSubId].earned_usd, 1.5);
  assert.equal(store.subs[ownerSubId].status, 'idle');
});

test('subagents/complete again owner -> 400 already done', async () => {
  const r = await call('POST', '/api/eco/subagents/complete', { work_id: workId, results: {} }, UID);
  assert.equal(r.status, 400);
});
