// market-3d-priced.test.js — the 3D catalog market is operative with priced models.
// Covers the 2026-11-24 market-3d fix (ledger item "market-3d priced operative"):
//   (a) GET /api/market-3d/models lists all 8 forge archetypes with a real price
//       (catalog default 500 Sparks per docs/MASTER-3D-MARKETPLACE.md — the old
//       code read repo-root data/operatives.json, which never existed, so every
//       price was null and no purchase could ever settle);
//   (b) a matching operative's monetizePrice overrides the default;
//   (c) POST /api/market-3d/purchase is session-only (the old body-user fallback
//       let any anonymous caller spend any user's balance — 2026-11-21 census);
//   (d) a signed-in purchase settles exactly: 500 charged, 5% fee, seller net.
//   (e) POST /purchase accepts `modelId` (the id GET /models returns) as
//       well as `arch`/`model`, and an empty body 400s 'arch required'.
// Fixture: real router + real paybox-settle against the REAL ledger, with the
// ledger + receipts snapshotted (byte backup) before and restored after — the
// same pattern as the sev5-band suites. No network, no real provider keys.
// Run: node --test backend/tests/market-3d-priced.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const jwt = require('jsonwebtoken');

const SECRET = 'test-only-jwt-secret-2026-11-24';
const REPO = path.join(__dirname, '..');
const DATA = path.join(REPO, 'data');
const LEDGER = path.join(DATA, 'x402-ledger.json');
const RECEIPTS = path.join(DATA, 'paybox-receipts.json');
const SCRATCH = path.join('/home/hatch/workspace/scratch', 'market-3d-2026-11-24');
const STAMP = Date.now().toString(36);
const BUYER_A = 'm3d-buyer-a-' + STAMP;
const BUYER_B = 'm3d-buyer-b-' + STAMP;
const POOR = 'guest:m3d-poor-' + STAMP;

function md5(p) { return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex'); }
function readLedger() { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')); }
function bearer(uid) { return 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }); }

let server = null;
let port = 0;
let preLedgerMd5 = '';
let preReceiptsMd5 = '';

async function startServer(extraEnv = {}) {
  await stopServer();
  server = spawn(process.execPath, [path.join(__dirname, 'market-3d-priced-server.js')], {
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: SECRET, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture server did not print READY: ' + out)), 15000);
    server.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/READY (\d+)/);
      if (m) { clearTimeout(to); port = Number(m[1]); resolve(); }
    });
    server.on('error', reject);
  });
}
async function stopServer() {
  if (!server) return;
  const s = server; server = null;
  s.kill('SIGKILL');
  await new Promise((r) => { s.on('close', r); setTimeout(r, 2000); });
}

async function call(method, p, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* non-JSON body */ }
  return { status: res.status, body: parsed, text };
}

before(async () => {
  fs.mkdirSync(SCRATCH, { recursive: true });
  // Snapshot + byte-backup the two files settle() writes.
  preLedgerMd5 = md5(LEDGER);
  preReceiptsMd5 = md5(RECEIPTS);
  fs.copyFileSync(LEDGER, path.join(SCRATCH, 'x402-ledger.json.bak'));
  fs.copyFileSync(RECEIPTS, path.join(SCRATCH, 'paybox-receipts.json.bak'));
  // Seed two buyers with 1000 each. Fresh ids, so no idempotent replay
  // from any earlier run can collide.
  const db = readLedger();
  db.balances[BUYER_A] = 1000;
  db.balances[BUYER_B] = 1000;
  fs.writeFileSync(LEDGER, JSON.stringify(db, null, 2));
  await startServer();
});

after(async () => {
  await stopServer();
  // Restore byte-identical, whatever the tests did.
  fs.copyFileSync(path.join(SCRATCH, 'x402-ledger.json.bak'), LEDGER);
  fs.copyFileSync(path.join(SCRATCH, 'paybox-receipts.json.bak'), RECEIPTS);
  assert.equal(md5(LEDGER), preLedgerMd5, 'ledger restored byte-identical');
  assert.equal(md5(RECEIPTS), preReceiptsMd5, 'receipts restored byte-identical');
});

test('GET /models: all 8 archetypes priced at the 500 catalog default', async () => {
  const r = await call('GET', '/api/market-3d/models');
  assert.equal(r.status, 200, 'models must be 200, got ' + r.status + ' ' + r.text);
  assert.equal(r.body.ok, true);
  const items = r.body.archetypes;
  assert.equal(items.length, 8, 'manifest carries 8 archetypes, got ' + items.length);
  const ids = items.map((i) => i.id).sort();
  assert.deepEqual(ids, ['artisan', 'gaia-link', 'ghost', 'harvester', 'oracle', 'psionic', 'street-deity', 'vanguard']);
  for (const it of items) {
    assert.equal(it.price, 500, it.id + ' must price at the 500 default, got ' + it.price);
    assert.ok(it.glb && it.glb.endsWith('.glb'), it.id + ' carries a glb path');
    assert.ok(it.thumb, it.id + ' carries a thumb');
    // Dashboard buy UI (2026-11-24): the glb/thumb URLs must resolve from
    // the site root — the old getPathSafe returned '/'+basename, which 404s.
    assert.ok(it.glb.startsWith('/assets/forge-models/'), it.id + ' glb must resolve, got ' + it.glb);
    assert.ok(it.thumb.startsWith('/assets/forge-models/'), it.id + ' thumb must resolve, got ' + it.thumb);
  }
});

test('POST /purchase: anon 401, and body-user spoof 401 with buyer untouched', async () => {
  const anon = await call('POST', '/api/market-3d/purchase', { arch: 'vanguard' });
  assert.equal(anon.status, 401, 'anon purchase must be 401, got ' + anon.status);
  const spoof = await call('POST', '/api/market-3d/purchase', { arch: 'vanguard', user: BUYER_A });
  assert.equal(spoof.status, 401, 'body-user spoof must be 401, got ' + spoof.status + ' ' + spoof.text);
  assert.equal(readLedger().balances[BUYER_A], 1000, 'spoof must not touch the named buyer balance');
});

test('POST /purchase: signed-in but unfunded (fresh guest, auto 100) 402', async () => {
  const r = await call('POST', '/api/market-3d/purchase', { arch: 'vanguard' }, { Authorization: bearer(POOR) });
  assert.equal(r.status, 402, 'underfunded purchase must be 402, got ' + r.status + ' ' + r.text);
  assert.equal(r.body.error, 'INSUFFICIENT_CREDITS');
  // The 402 path throws before writeLedger, so the failed attempt persists
  // nothing — no auto-funded entry is left behind for the fresh guest.
  assert.equal(readLedger().balances[POOR], undefined, 'failed purchase must not create a ledger entry');
});

test('POST /purchase: signed-in buyer settles exactly (500 / fee 25 / net 475)', async () => {
  const r = await call('POST', '/api/market-3d/purchase', { arch: 'vanguard' }, { Authorization: bearer(BUYER_A) });
  assert.equal(r.status, 200, 'funded purchase must be 200, got ' + r.status + ' ' + r.text);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.charged, 500);
  assert.equal(r.body.fee, 25);
  assert.equal(r.body.net, 475);
  assert.ok(r.body.txId, 'receipt txId returned');
  const db = readLedger();
  assert.equal(db.balances[BUYER_A], 500, 'buyer 1000 -> 500');
  // Seller VANGUARD is a new id: auto-funded 100 demo credits, then +475 net.
  assert.equal(db.balances.VANGUARD, 575, 'seller 100 auto-fund + 475 net = 575');
  const receipts = JSON.parse(fs.readFileSync(RECEIPTS, 'utf8'));
  const mine = receipts.find((x) => x.user === BUYER_A && x.itemId === '3d:vanguard');
  assert.ok(mine, 'paybox receipt persisted for the purchase');
  assert.equal(mine.amount, 500);
  assert.equal(mine.txId, r.body.txId);
});

test('POST /purchase: replay is idempotent, no double charge', async () => {
  const first = await call('POST', '/api/market-3d/purchase', { arch: 'vanguard' }, { Authorization: bearer(BUYER_A) });
  assert.equal(first.status, 200);
  assert.equal(first.body.replayed, true, 'second purchase of the same model must replay');
  assert.equal(readLedger().balances[BUYER_A], 500, 'replay must not charge again');
  // The replay returns the ORIGINAL txId from the previous test's purchase.
  const receipts = JSON.parse(fs.readFileSync(RECEIPTS, 'utf8'));
  const mine = receipts.filter((x) => x.user === BUYER_A && x.itemId === '3d:vanguard');
  assert.equal(mine.length, 1, 'exactly one receipt for buyer+model after replay');
  assert.equal(first.body.txId, mine[0].txId);
});

test('POST /purchase: name match works, unknown model 400s, buyer untouched', async () => {
  const byName = await call('POST', '/api/market-3d/purchase', { arch: 'Ghost' }, { Authorization: bearer(BUYER_B) });
  assert.equal(byName.status, 200, 'purchase by display name must be 200, got ' + byName.status + ' ' + byName.text);
  assert.equal(byName.body.charged, 500);
  assert.equal(readLedger().balances[BUYER_B], 500);
  const bad = await call('POST', '/api/market-3d/purchase', { arch: 'nope' }, { Authorization: bearer(BUYER_B) });
  assert.equal(bad.status, 400, 'unknown model must be 400, got ' + bad.status);
  assert.equal(readLedger().balances[BUYER_B], 500, 'unknown-model attempt must not charge');
});

test('POST /purchase: modelId (the id GET /models returns) buys the same model', async () => {
  // BUYER_B has 500 left after the Ghost-by-name purchase above.
  const r = await call('POST', '/api/market-3d/purchase', { modelId: 'artisan' }, { Authorization: bearer(BUYER_B) });
  assert.equal(r.status, 200, 'purchase by modelId must be 200, got ' + r.status + ' ' + r.text);
  assert.equal(r.body.charged, 500);
  assert.equal(readLedger().balances[BUYER_B], 0, 'buyer 500 -> 0');
  const empty = await call('POST', '/api/market-3d/purchase', {}, { Authorization: bearer(BUYER_B) });
  assert.equal(empty.status, 400, 'empty body must be 400, got ' + empty.status);
  assert.equal(empty.body.error, 'arch required');
  assert.equal(readLedger().balances[BUYER_B], 0, 'empty-body attempt must not charge');
});

test('GET /models: matching operative monetizePrice overrides the default', async () => {
  // Second boot with a seed operatives file: Vanguard priced 750, others default.
  const seed = {
    nextTokenId: 2,
    operatives: {
      op_vanguard: { id: 'op_vanguard', owner: 'anon', codename: 'Vanguard', archetype: 'vanguard', model: 'SHADDAI', monetizePrice: 750 },
      op_traveler: { id: 'op_traveler', owner: 'anon', codename: 'Traveler', archetype: 'pixel', model: 'SHADDAI' },
    },
  };
  const seedFile = path.join(SCRATCH, 'operatives-seed.json');
  fs.writeFileSync(seedFile, JSON.stringify(seed, null, 2));
  await startServer({ SHADDAI_OPERATIVES_FILE: seedFile });
  const r = await call('GET', '/api/market-3d/models');
  assert.equal(r.status, 200);
  const byId = Object.fromEntries(r.body.archetypes.map((i) => [i.id, i.price]));
  assert.equal(byId.vanguard, 750, 'operative monetizePrice 750 must override the default');
  assert.equal(byId.ghost, 500, 'unmatched archetypes keep the 500 default');
  assert.equal(byId.artisan, 500);
});
