/* G1 VALID-PAYLOAD FIX — gate the 5 routes proven live 2026-11-23 19:12 EST
 * (receipt: goals/.../hidden_files/g1-valid-payload-probe-2026-11-23.md)
 * to take unauthenticated persistent writes, re-verified static 2026-11-24
 * ~08:48 (g1-valid-payload-7-routes-reverify-2026-11-24.md). The fix landed
 * in the working tree 2026-11-24 ~09:18 (uncommitted): _requireSignedIn on
 * all five, identity from the verified session only, dashboard callers
 * (affiliate.html, SHADDAI-Collectables.html) attach the shd_token Bearer.
 *   1 POST /api/marketplace/skills/buy  anon assigned any skillId to any
 *     agent key, persisted to skill_assignments.json.
 *   2 POST /api/collectibles/mint       anon minted into the shared 'anon'
 *     bucket (victim-attribution spoof already closed 2026-11-23).
 *   3 POST /api/eco/ledger/pay          anon payout receipts persisted to
 *     eco-ledger.json + audit (sibling receipt route already had softAuth
 *     + owned()).
 *   4 POST /api/referral/code           anon minted codes with a null or
 *     caller-named owner.
 *   5 POST /api/sap/treegens/pay        anon recorded treegens payments +
 *     settlement splits into treasury.json.
 * /subscribe is NOT gated here — public waitlist capture by design
 * (rate-limit/captcha is a product decision, not a gate). x402/charge was
 * already CLOSED by the SEV-5(b)(vi) bal() gate (live-proven 03:15).
 *
 *   node --test backend/tests/g1-valid-payload-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (g1-valid-payload-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routers read/write the REAL data files (no env override
 * exists): backend/data/skill_assignments.json, collectibles.json,
 * referrals.json, treasury.json, eco-audit.log + shaddai-mcp/data/
 * eco-ledger.json. This file captures each file's exact bytes (or absence)
 * before the run and restores them in after() if anything changed, then
 * asserts the md5s match — the suite must leave the data dirs byte-identical.
 * All probe values are BOGUS-PROBE-* — never real. */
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
  [DATA, 'skill_assignments.json'],
  [DATA, 'collectibles.json'],
  [DATA, 'referrals.json'],
  [DATA, 'treasury.json'],
  [DATA, 'eco-audit.log'],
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
// G1 SKILL-ASSIGNMENTS OWNER STAMP 2026-11-24: stored entries are now
// { skillId, owner } (legacy strings stay bare) — normalize before asserting.
function entryIds(list) {
  return (list || []).map((e) => (typeof e === 'string' ? e : e.skillId));
}

test('skills/buy anon -> 401, skill_assignments.json untouched', async () => {
  const before = readStore(DATA, 'skill_assignments.json');
  const r = await call('POST', '/api/marketplace/skills/buy',
    { skillId: 'BOGUS-PROBE-SKILL', agent: 'BOGUS-PROBE-AGENT' });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'skill_assignments.json'), before);
});

test('skills/buy signed-in -> 200, assignment under own agent key, buyer stamped', async () => {
  const r = await call('POST', '/api/marketplace/skills/buy',
    { skillId: 'BOGUS-PROBE-SKILL', agent: 'BOGUS-PROBE-AGENT' }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.buyer, UID);
  const store = readStore(DATA, 'skill_assignments.json');
  // Handler lowercases the agent key.
  assert.ok(store && entryIds(store['bogus-probe-agent']).includes('BOGUS-PROBE-SKILL'));
});

test('collectibles/mint anon -> 401, collectibles.json untouched', async () => {
  const before = readStore(DATA, 'collectibles.json');
  const r = await call('POST', '/api/collectibles/mint',
    { name: 'BOGUS-PROBE-MINT', rarity: 'common', owner: VICTIM }, null);
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'collectibles.json'), before);
});

test('collectibles/mint signed-in -> 200, owner is the session uid, body owner ignored', async () => {
  const r = await call('POST', '/api/collectibles/mint',
    { name: 'BOGUS-PROBE-MINT', rarity: 'common', owner: VICTIM }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.data.collectible.owner, UID);
  const list = readStore(DATA, 'collectibles.json');
  const entry = (list || []).find((c) => c && c.name === 'BOGUS-PROBE-MINT');
  assert.ok(entry, 'probe mint entry must exist on disk');
  assert.equal(entry.owner, UID, 'owner must be the session uid, not the body value');
});

test('eco/ledger/pay anon -> 401, eco-ledger.json untouched', async () => {
  const before = readStore(MCP_DATA, 'eco-ledger.json');
  const r = await call('POST', '/api/eco/ledger/pay',
    { instance_id: 'BOGUS-PROBE-INST', amount_usdc: 0.25 });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(MCP_DATA, 'eco-ledger.json'), before);
});

test('eco/ledger/pay signed-in -> 200, payout persisted under the session', async () => {
  const r = await call('POST', '/api/eco/ledger/pay',
    { instance_id: 'BOGUS-PROBE-INST', amount_usdc: 0.25 }, UID);
  assert.equal(r.status, 200);
  assert.ok(r.body.payout, 'payout must be returned');
  const ledger = readStore(MCP_DATA, 'eco-ledger.json');
  const payout = (ledger.payouts || []).find((p) => p && p.instance_id === 'BOGUS-PROBE-INST');
  assert.ok(payout, 'probe payout must exist on disk');
  assert.equal(payout.amount_usdc, 0.25);
});

test('referral/code anon -> 401, referrals.json untouched', async () => {
  const before = readStore(DATA, 'referrals.json');
  const r = await call('POST', '/api/referral/code',
    { agentId: 'BOGUS-PROBE-AGENT', ownerUserId: VICTIM });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'referrals.json'), before);
});

test('referral/code signed-in -> 200, owner is the session uid, body owner ignored', async () => {
  const r = await call('POST', '/api/referral/code',
    { agentId: 'BOGUS-PROBE-AGENT', ownerUserId: VICTIM }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.code.agentId, 'BOGUS-PROBE-AGENT');
  assert.equal(r.body.code.ownerUserId, UID);
  const db = readStore(DATA, 'referrals.json');
  const rec = db && db.codes && db.codes[r.body.code.code];
  assert.ok(rec, 'probe code must exist on disk');
  assert.equal(rec.ownerUserId, UID, 'owner must be the session uid, not the body value');
});

test('sap/treegens/pay anon -> 401, treasury.json untouched', async () => {
  const before = readStore(DATA, 'treasury.json');
  const r = await call('POST', '/api/sap/treegens/pay',
    { paymentId: 'BOGUS-PROBE-PAY-1', amountCents: 100, user: VICTIM });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'treasury.json'), before);
});

test('sap/treegens/pay signed-in -> 200, payer is the session uid, body user ignored', async () => {
  const r = await call('POST', '/api/sap/treegens/pay',
    { paymentId: 'BOGUS-PROBE-PAY-1', amountCents: 100, user: VICTIM }, UID);
  assert.equal(r.status, 200);
  const treasury = readStore(DATA, 'treasury.json');
  const payments = (treasury && (treasury.payments || treasury.treePayments || treasury.records)) || [];
  const rec = payments.find((p) => p && p.paymentId === 'BOGUS-PROBE-PAY-1');
  assert.ok(rec, 'probe treegens payment must exist on disk');
  assert.equal(rec.payerUserId, UID, 'payer must be the session uid, not the body value');
});
