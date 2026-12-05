/* G1 VALID-PAYLOAD FIX (2026-11-24): the 7 unauthenticated persistent
 * mutations proven LIVE 2026-11-23 ~19:12 EST (g1-valid-payload-probe-
 * 2026-11-23.md) — skills/buy, eco/ledger/pay, referral/code,
 * sap/treegens/pay were still open at the 2026-11-24 ~08:48 re-verify, and
 * collectibles/mint still persisted anon mints into the shared 'anon'
 * bucket (spoof closed 2026-11-23). This suite proves the fix lane:
 *   anon -> 401 on all five, no write; signed-in (session JWT, deployed
 *   posture) -> 200, identity stamped from the session only — body
 *   owner/user fields are ignored.
 *   x402/charge was already CLOSED (SEV-5(b)(vi) bal() gate, live-proven
 *   2026-11-24 ~03:15) and /subscribe is open-by-design (waitlist capture),
 *   so neither is covered here.
 *
 *   node --test backend/tests/g1-valid-payload-fix.test.js < /dev/null
 *   (node:test — jest/supertest: supertest IS installed in this worktree
 *   and already used by api-proxy-auth.test.js.)
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points api-proxy's skill files at scratch, so the real
 * skill_marketplace.json / skill_assignments.json are never touched.
 * The hardcoded-path files (collectibles, referrals, treasury, eco-ledger,
 * eco-audit) are snapshotted before the run and restored in after(), then
 * md5-asserted byte-identical. All probe ids carry the 2026-11-24-g1fix
 * tag — never a real user, never a real secret. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-g1fix-2026-11-24';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const BACKEND = path.join(__dirname, '..');
const DATA = path.join(BACKEND, 'data');
const SCRATCH = '/home/hatch/workspace/scratch/g1-valid-payload-fix-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'buyer-2026-11-24-g1fix';
const VICTIM = 'victim-2026-11-24-g1fix';
const TAG = '2026-11-24-g1fix';

// Skill files go to scratch via the env override (read at require time).
fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
// A previous run of this suite leaves skill files in the scratch dir; the
// router loads them at require time, so start from an empty store —
// otherwise the anon test's "no write" assertion reads a stale file.
for (const f of ['skill_assignments.json', 'skill_marketplace.json']) {
  try { fs.unlinkSync(path.join(process.env.SHADDAI_DATA_DIR, f)); } catch (_) {}
}

// Hardcoded-path files the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [
  path.join(DATA, 'collectibles.json'),
  path.join(DATA, 'referrals.json'),
  path.join(DATA, 'treasury.json'),
  path.join(DATA, 'eco-audit.log'),
  path.join(__dirname, '..', '..', 'shaddai-mcp', 'data', 'eco-ledger.json'),
];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const SNAP = {};
function snap(p) { SNAP[p] = fs.existsSync(p) ? fs.readFileSync(p) : null; }
function restore(p) {
  if (SNAP[p] === null) { try { fs.unlinkSync(p); } catch (_) {} }
  else fs.writeFileSync(p, SNAP[p]);
}
for (const p of HARDCODED) snap(p);

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
app.use(require('../referral-routes'));
app.use(require('../sap-routes'));
app.use(require('../routes/eco-routes').router());

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
// G1 SKILL-ASSIGNMENTS OWNER STAMP 2026-11-24: stored entries are now
// { skillId, owner } (legacy strings stay bare) — normalize before asserting.
function entryIds(list) {
  return (list || []).map((e) => (typeof e === 'string' ? e : e.skillId));
}

test('skills/buy: anon is 401, no assignment written', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
  const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  const r = await request(app).post('/api/marketplace/skills/buy').send({ skillId: 'skill-' + TAG, agent: 'shaddai' });
  assert.equal(r.status, 401);
  const after = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  assert.equal(after, before);
});

test('skills/buy: bogus Bearer is 401', async () => {
  const r = await request(app).post('/api/marketplace/skills/buy')
    .set('Authorization', 'Bearer <redacted>')
    .send({ skillId: 'skill-' + TAG, agent: 'shaddai' });
  assert.equal(r.status, 401);
});

test('skills/buy: signed-in buys, buyer is the session uid', async () => {
  const r = await request(app).post('/api/marketplace/skills/buy')
    .set(auth(UID)).send({ skillId: 'skill-' + TAG, agent: 'shaddai' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(r.body.buyer, UID);
  const assignments = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json'), {});
  assert.ok(entryIds(assignments.shaddai).includes('skill-' + TAG));
});

test('collectibles/mint: anon is 401, collectibles.json untouched', async () => {
  const before = fs.existsSync(HARDCODED[0]) ? md5(fs.readFileSync(HARDCODED[0])) : null;
  const r = await request(app).post('/api/collectibles/mint').send({ name: 'mint-' + TAG, rarity: 'rare', owner: VICTIM });
  assert.equal(r.status, 401);
  const after = fs.existsSync(HARDCODED[0]) ? md5(fs.readFileSync(HARDCODED[0])) : null;
  assert.equal(after, before);
});

test('collectibles/mint: signed-in mints, owner is the session uid (body owner ignored)', async () => {
  const r = await request(app).post('/api/collectibles/mint')
    .set(auth(UID)).send({ name: 'mint-' + TAG, rarity: 'rare', owner: VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const list = readJSON(HARDCODED[0], []);
  const minted = list[list.length - 1];
  assert.equal(minted.name, 'mint-' + TAG);
  assert.equal(minted.owner, UID);
});

test('referral/code: anon is 401, referrals.json untouched', async () => {
  const before = fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null;
  const r = await request(app).post('/api/referral/code').send({ agentId: 'agent-' + TAG, ownerUserId: VICTIM });
  assert.equal(r.status, 401);
  const after = fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null;
  assert.equal(after, before);
});

test('referral/code: signed-in mints, owner is the session uid (body owner ignored)', async () => {
  const r = await request(app).post('/api/referral/code')
    .set(auth(UID)).send({ agentId: 'agent-' + TAG, ownerUserId: VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.code.agentId, 'agent-' + TAG);
  assert.equal(r.body.code.ownerUserId, UID);
});

test('sap/treegens/pay: anon is 401, treasury.json untouched', async () => {
  const before = fs.existsSync(HARDCODED[2]) ? md5(fs.readFileSync(HARDCODED[2])) : null;
  const r = await request(app).post('/api/sap/treegens/pay').send({ paymentId: 'pay-' + TAG, amountCents: 100, user: VICTIM });
  assert.equal(r.status, 401);
  const after = fs.existsSync(HARDCODED[2]) ? md5(fs.readFileSync(HARDCODED[2])) : null;
  assert.equal(after, before);
});

test('sap/treegens/pay: signed-in pays, payer is the session uid (body user ignored)', async () => {
  const r = await request(app).post('/api/sap/treegens/pay')
    .set(auth(UID)).send({ paymentId: 'pay-' + TAG, amountCents: 100, user: VICTIM });
  assert.equal(r.status, 200);
  const db = readJSON(HARDCODED[2], {});
  const rec = (db.treePayments || []).find((x) => x.paymentId === 'pay-' + TAG);
  assert.ok(rec, 'treasury record persisted');
  assert.equal(rec.payerUserId, UID);
  assert.equal(rec.amount, 100);
});

test('eco/ledger/pay: anon is 401, eco-ledger.json untouched', async () => {
  const before = fs.existsSync(HARDCODED[4]) ? md5(fs.readFileSync(HARDCODED[4])) : null;
  const r = await request(app).post('/api/eco/ledger/pay').send({ instance_id: 'inst-' + TAG, amount_usdc: 5 });
  assert.equal(r.status, 401);
  const after = fs.existsSync(HARDCODED[4]) ? md5(fs.readFileSync(HARDCODED[4])) : null;
  assert.equal(after, before);
});

test('eco/ledger/pay: signed-in pays, payout recorded', async () => {
  const r = await request(app).post('/api/eco/ledger/pay')
    .set(auth(UID)).send({ instance_id: 'inst-' + TAG, amount_usdc: 5 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const db = readJSON(HARDCODED[4], { payouts: [] });
  const rec = (db.payouts || []).find((x) => x.instance_id === 'inst-' + TAG);
  assert.ok(rec, 'payout persisted');
  assert.equal(Number(rec.amount_usdc), 5);
});

test.after(() => {
  for (const p of HARDCODED) restore(p);
  for (const p of HARDCODED) {
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    const was = SNAP[p] === null ? null : md5(SNAP[p]);
    assert.equal(now, was, 'hygiene: ' + p + ' must be byte-identical after restore');
  }
});
