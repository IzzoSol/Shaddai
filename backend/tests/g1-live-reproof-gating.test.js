/* G1 LIVE-REPROOF FIX — gate the 2 routes the 2026-11-21 SEV-12 live probe
 * proved take unauthenticated persistent writes, re-proven STILL OPEN live
 * 2026-11-24 ~13:15–13:20 EST in deployed posture (NODE_ENV=production,
 * REQUIRE_AUTH=false, port 8977) before this fix:
 *   1 POST /api/pay/nl — anon {"command":"buy coffee"} -> 200, persisted
 *     pay_nl_1795544358329 (0.012 SOL, Coffee, pending) to
 *     backend/data/solana_payments.json. No auth middleware at all.
 *   2 POST /api/eco/subagents/spawn — anon {} -> 200, persisted
 *     sub-mwv0mi8zh7xj / sub-mwv0qcymzyvp to shaddai-mcp/data/
 *     eco-subagents.json + an eco-audit.log line. softAuth only; the
 *     owned() check passes anon 'local' acting as parent 'local'.
 *     (The _requireSignedIn comment in eco-routes.js claimed a spawn fix
 *     existed — stale; this IS the fix.)
 * Fixes (uncommitted, local only):
 *   1 api-proxy-routes.js: _requireSignedIn middleware on POST /pay/nl.
 *     OWNER STAMP 2026-11-24 (this run): the payment record now carries
 *     owner + userId = the verified session uid; body-supplied owner is
 *     ignored. Without it the creator could not see their own NL payment
 *     in GET /api/pay/list (which filters on p.owner/p.userId/p.from).
 *     Dashboard caller: public/index.html:42964 uses /api/pay/nl for the
 *     NL-pay flow; it must send the signed-in session (same Bearer <redacted>
 *     the other gated pay routes use) — anon NL-pay now 401s by design.
 *   2 eco-routes.js: _requireSignedIn inside the spawn handler (same
 *     predicate + placement as ledger/pay in the same file). Signed-in
 *     dashboard eco flows keep working (EcoUI attaches the Bearer <redacted>).
 *   3 POST /api/pay/create — PAY/CREATE OWNER STAMP 2026-11-24 (this run):
 *     the follow-up the pay/nl run logged. Same hole: no auth at all,
 *     ownerless records; only the merchant-wallet 503 stood in the way,
 *     and that falls away the moment SHADDAI_MERCHANT_WALLET is set.
 *     Now _requireSignedIn + owner/userId = session uid, same pattern as
 *     pay/nl. The fixture child gets a throwaway merchant wallet (fresh
 *     keypair per run, never a real address) so the signed-in path can
 *     reach encodeURL; anon still 401s before the 503 check.
 *   4 GET /api/pay/status/:reference — PAY/STATUS OWNER GATE 2026-11-24
 *     (this run): the follow-up the pay/create run logged. Was unauthenticated:
 *     anyone holding a reference could flip the stored record to 'paid' (the
 *     flip only needs a real on-chain tx carrying that reference — a dust
 *     self-payment by the holder would do it, and bazaar then grants ownership
 *     without the merchant being paid). Now _requireSignedIn + the caller must
 *     own the record (same owner/userId/from predicate as /pay/list); unknown
 *     refs and other owners' records both 404 uniformly. The ownership check
 *     runs before any RPC call. Dashboard poller needs no change (AUTH SHIM);
 *     bazaar-routes.js forwards the buyer's Authorization header on its
 *     server-side /api/pay/create + /api/pay/status fetches so SOL purchases
 *     keep working (creation would otherwise 401 since the pay/create gate).
 *
 *   node --test backend/tests/g1-live-reproof-gating.test.js < /dev/null
 * Reuses the g1-valid-payload-gating-server.js fixture (same routers,
 * NODE_ENV=test child process). Signed-in = x-user-id header (fixture runs
 * NODE_ENV=test, where softAuth honours that header; production ignores it
 * and requires a verified Bearer <redacted>).
 * SAFETY: restores backend/data/solana_payments.json,
 * shaddai-mcp/data/eco-subagents.json + backend/data/eco-audit.log to exact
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
  [DATA, 'solana_payments.json'],
  [DATA, 'eco-audit.log'],
  [MCP_DATA, 'eco-subagents.json'],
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
// Throwaway merchant wallet for the fixture child only: a fresh keypair per
// run, so signed-in /api/pay/create can reach encodeURL. Never a real address;
// the child process dies with the suite and nothing is deployed.
const { Keypair } = require('@solana/web3.js');
const PROBE_MERCHANT = Keypair.generate().publicKey.toBase58();

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'g1-valid-payload-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '', SHADDAI_MERCHANT_WALLET: PROBE_MERCHANT },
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

test('pay/nl anon -> 401, solana_payments.json untouched', async () => {
  const before = readStore(DATA, 'solana_payments.json');
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'solana_payments.json'), before);
});

test('pay/nl signed-in -> 200, pending payment persisted', async () => {
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.payment.status, 'pending');
  assert.equal(r.body.payment.amount, 0.012);
  const list = readStore(DATA, 'solana_payments.json');
  const entry = (list || []).find((p) => p && p.id === r.body.payment.id);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.source, 'nl');
  assert.equal(entry.command, 'buy coffee');
});

test('pay/nl owner stamp -> record carries session uid, visible to creator only', async () => {
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.payment.owner, UID);
  assert.equal(r.body.payment.userId, UID);
  const list = readStore(DATA, 'solana_payments.json');
  const entry = (list || []).find((p) => p && p.id === r.body.payment.id);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.owner, UID, 'persisted owner must be the session uid');
  assert.equal(entry.userId, UID, 'persisted userId must be the session uid');
  const mine = await call('GET', '/api/pay/list', null, UID);
  assert.equal(mine.status, 200);
  assert.ok((mine.body.payments || []).some((p) => p.id === r.body.payment.id),
    'creator must see their own NL payment in /pay/list');
  const theirs = await call('GET', '/api/pay/list', null, VICTIM);
  assert.equal(theirs.status, 200);
  assert.ok(!(theirs.body.payments || []).some((p) => p.id === r.body.payment.id),
    'another user must not see the payment in /pay/list');
});

test('pay/nl body-supplied owner is ignored -> record stays under session uid', async () => {
  const r = await call('POST', '/api/pay/nl',
    { command: 'buy coffee', owner: VICTIM, userId: VICTIM, from: VICTIM }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.payment.owner, UID);
  const list = readStore(DATA, 'solana_payments.json');
  const entry = (list || []).find((p) => p && p.id === r.body.payment.id);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.owner, UID, 'body owner must not override the session uid');
  assert.equal(entry.userId, UID);
  assert.notEqual(entry.from, VICTIM, 'body from must not be stamped');
});

test('pay/create anon -> 401, solana_payments.json untouched', async () => {
  const before = readStore(DATA, 'solana_payments.json');
  const r = await call('POST', '/api/pay/create', { item: 'BOGUS-PROBE-Item', amount: 0.001 });
  assert.equal(r.status, 401);
  assert.deepEqual(readStore(DATA, 'solana_payments.json'), before);
});

test('pay/create signed-in -> 200, owner stamp, visible to creator only', async () => {
  const r = await call('POST', '/api/pay/create', { item: 'BOGUS-PROBE-Item', amount: 0.001 }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.payment.status, 'pending');
  assert.equal(r.body.payment.item, 'BOGUS-PROBE-Item');
  assert.equal(r.body.payment.owner, UID);
  assert.equal(r.body.payment.userId, UID);
  assert.equal(r.body.payment.recipient, PROBE_MERCHANT);
  const list = readStore(DATA, 'solana_payments.json');
  const entry = (list || []).find((p) => p && p.id === r.body.payment.id);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.owner, UID, 'persisted owner must be the session uid');
  assert.equal(entry.userId, UID, 'persisted userId must be the session uid');
  const mine = await call('GET', '/api/pay/list', null, UID);
  assert.equal(mine.status, 200);
  assert.ok((mine.body.payments || []).some((p) => p.id === r.body.payment.id),
    'creator must see their own pay/create payment in /pay/list');
  const theirs = await call('GET', '/api/pay/list', null, VICTIM);
  assert.equal(theirs.status, 200);
  assert.ok(!(theirs.body.payments || []).some((p) => p.id === r.body.payment.id),
    'another user must not see the payment in /pay/list');
});

test('pay/create body-supplied owner is ignored -> record stays under session uid', async () => {
  const r = await call('POST', '/api/pay/create',
    { item: 'BOGUS-PROBE-Item', amount: 0.001, owner: VICTIM, userId: VICTIM, from: VICTIM }, UID);
  assert.equal(r.status, 200);
  assert.equal(r.body.payment.owner, UID);
  const list = readStore(DATA, 'solana_payments.json');
  const entry = (list || []).find((p) => p && p.id === r.body.payment.id);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.owner, UID, 'body owner must not override the session uid');
  assert.equal(entry.userId, UID);
  assert.notEqual(entry.from, VICTIM, 'body from must not be stamped');
});

test('pay/status anon -> 401, solana_payments.json untouched', async () => {
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' }, UID);
  assert.equal(r.status, 200);
  const ref = r.body.payment.reference;
  const before = readStore(DATA, 'solana_payments.json');
  const anon = await call('GET', '/api/pay/status/' + ref);
  assert.equal(anon.status, 401);
  assert.deepEqual(readStore(DATA, 'solana_payments.json'), before);
  const entry = (readStore(DATA, 'solana_payments.json') || []).find((p) => p && p.reference === ref);
  assert.ok(entry, 'probe payment must exist on disk');
  assert.equal(entry.status, 'pending', 'anon status probe must not flip the record');
});

test('pay/status signed-in non-owner -> 404 (uniform, no leak), file untouched', async () => {
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' }, UID);
  assert.equal(r.status, 200);
  const ref = r.body.payment.reference;
  const before = readStore(DATA, 'solana_payments.json');
  const victim = await call('GET', '/api/pay/status/' + ref, null, VICTIM);
  assert.equal(victim.status, 404);
  assert.equal(victim.body.error, 'payment not found');
  assert.deepEqual(readStore(DATA, 'solana_payments.json'), before);
});

test('pay/status unknown reference signed-in -> 404, same message as not-yours', async () => {
  const fresh = Keypair.generate().publicKey.toBase58();
  const r = await call('GET', '/api/pay/status/' + fresh, null, UID);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'payment not found');
});

test('pay/status owner -> 200 pending, no flip without a real on-chain tx', async () => {
  const r = await call('POST', '/api/pay/nl', { command: 'buy coffee' }, UID);
  assert.equal(r.status, 200);
  const ref = r.body.payment.reference;
  const before = readStore(DATA, 'solana_payments.json');
  const mine = await call('GET', '/api/pay/status/' + ref, null, UID);
  assert.equal(mine.status, 200);
  assert.equal(mine.body.status, 'pending', 'fresh reference has no on-chain tx — must stay pending');
  assert.deepEqual(readStore(DATA, 'solana_payments.json'), before);
});

test('subagents/spawn anon -> 401, eco-subagents.json still absent', async () => {
  const r = await call('POST', '/api/eco/subagents/spawn', {});
  assert.equal(r.status, 401);
  assert.equal(fs.existsSync(path.join(MCP_DATA, 'eco-subagents.json')), false);
});

test('subagents/spawn signed-in -> 200, record under session uid as parent', async () => {
  const r = await call('POST', '/api/eco/subagents/spawn', {}, UID);
  assert.equal(r.status, 200);
  assert.ok(r.body.sub && r.body.sub.id, 'sub must be returned');
  const store = readStore(MCP_DATA, 'eco-subagents.json');
  const rec = store && store.subs && store.subs[r.body.sub.id];
  assert.ok(rec, 'probe sub must exist on disk');
  assert.equal(rec.parent_id, UID, 'parent must be the session uid');
});

test('subagents/spawn signed-in as victim parent -> 403, nothing persisted', async () => {
  const before = readStore(MCP_DATA, 'eco-subagents.json');
  const r = await call('POST', '/api/eco/subagents/spawn', { parent_id: VICTIM }, UID);
  assert.equal(r.status, 403);
  assert.deepEqual(readStore(MCP_DATA, 'eco-subagents.json'), before);
});
