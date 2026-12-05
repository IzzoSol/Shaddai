/* G1 SAME-SHAPE FOLLOW-UP (2026-11-24): the 4 routes the 7-route fix lane
 * found in the same files but left ungated — POST /api/shaddai/skills/custom,
 * POST /api/shaddai/skills/assign, POST /api/collectibles/list and POST
 * /api/collectibles/trade. All four persisted anonymously before this fix:
 * custom skills / assignments into the shared stores, any collectible listed
 * at any price by anyone, trades executed as the shared 'anon' bucket.
 * This suite proves the fix:
 *   anon -> 401 on all four, no write; signed-in non-owner -> 403 on list;
 *   signed-in -> 200 with identity from the session only (trade buyer is the
 *   session uid even when the body names a victim; list stamps nothing new).
 *   Unowned legacy items stay listable by a signed-in user.
 *
 *   node --test backend/tests/g1-sameshape-followup.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points api-proxy's skill files at scratch, so the real
 * custom_skills.json / skill_assignments.json are never touched.
 * The hardcoded-path files (collectibles, collectible-trades) are snapshotted
 * before the run and restored in after(), then md5-asserted byte-identical.
 * All probe ids carry the 2026-11-24-g1follow tag — never a real user. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-g1followup-secret';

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
const SCRATCH = '/home/hatch/workspace/scratch/g1-sameshape-followup-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'owner-2026-11-24-g1follow';
const VICTIM = 'victim-2026-11-24-g1follow';
const TAG = '2026-11-24-g1follow';

// Skill files go to scratch via the env override (read at require time).
fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
// A previous run of this suite leaves skill files in the scratch dir; the
// router loads them at require time, so start from an empty store.
for (const f of ['custom_skills.json', 'skill_assignments.json']) {
  try { fs.unlinkSync(path.join(process.env.SHADDAI_DATA_DIR, f)); } catch (_) {}
}

// Hardcoded-path files the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [
  path.join(DATA, 'collectibles.json'),
  path.join(DATA, 'collectible-trades.json'),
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

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
function writeJSON(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 2)); }
// G1 SKILL-ASSIGNMENTS OWNER STAMP 2026-11-24: stored entries are now
// { skillId, owner } (legacy strings stay bare) — normalize before asserting.
function entryIds(list) {
  return (list || []).map((e) => (typeof e === 'string' ? e : e.skillId));
}

// Seed collectibles fixtures (ids 900001–900004) — written AFTER the snapshot,
// so after() restores the real file byte-identical.
test('seed: collectibles fixtures (owned / victim / unowned / listed)', () => {
  const list = readJSON(HARDCODED[0], []);
  const kept = list.filter((c) => ![900001, 900002, 900003, 900004].includes(Number(c.id)));
  kept.push(
    { id: 900001, name: 'seed-own-' + TAG, rarity: 'rare', owner: UID },
    { id: 900002, name: 'seed-victim-' + TAG, rarity: 'rare', owner: VICTIM },
    { id: 900003, name: 'seed-unowned-' + TAG, rarity: 'rare' },
    { id: 900004, name: 'seed-trade-' + TAG, rarity: 'rare', owner: VICTIM, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
  );
  writeJSON(HARDCODED[0], kept);
  const after = readJSON(HARDCODED[0], []);
  assert.equal(after.filter((c) => [900001, 900002, 900003, 900004].includes(Number(c.id))).length, 4);
});

test('skills/custom: anon is 401, no skill written', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'custom_skills.json');
  const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  const r = await request(app).post('/api/shaddai/skills/custom')
    .send({ skill: { id: 'custom-' + TAG, name: 'skill-' + TAG } });
  assert.equal(r.status, 401);
  const after = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  assert.equal(after, before);
});

test('skills/custom: bogus Bearer is 401', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set('Authorization', 'Bearer not-a-real-token')
    .send({ skill: { id: 'custom-' + TAG, name: 'skill-' + TAG } });
  assert.equal(r.status, 401);
});

test('skills/custom: signed-in saves, skill persisted', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID)).send({ skill: { id: 'custom-' + TAG, name: 'skill-' + TAG, type: 'custom' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  const skills = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'custom_skills.json'), []);
  assert.ok(skills.some((s) => s.name === 'skill-' + TAG), 'skill persisted to scratch store');
});

test('skills/assign: anon is 401, no assignment written', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
  const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  const r = await request(app).post('/api/shaddai/skills/assign')
    .send({ skillId: 'skill-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
  const after = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  assert.equal(after, before);
});

test('skills/assign: signed-in assigns, assignment persisted', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'skill-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  const assignments = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json'), {});
  assert.ok(entryIds(assignments.shaddai).includes('skill-' + TAG));
});

test('collectibles/list: anon is 401, collectibles.json untouched', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const r = await request(app).post('/api/collectibles/list')
    .send({ id: 900001, priceCredits: 10 });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
});

test('collectibles/list: signed-in non-owner is 403, no listing set', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 900002, priceCredits: 10 });
  assert.equal(r.status, 403);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 900002);
  assert.equal(item.listing, undefined);
});

test('collectibles/list: signed-in owner lists, listing set', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 900001, priceCredits: 77 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 900001);
  assert.equal(item.listing.priceCredits, 77);
});

test('collectibles/list: signed-in user lists unowned legacy item', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 900003, priceCredits: 5 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 900003);
  assert.equal(item.listing.priceCredits, 5);
});

test('collectibles/trade: anon is 401, no trade, ownership unchanged', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const beforeTrades = fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null;
  const r = await request(app).post('/api/collectibles/trade')
    .send({ collectible_id: 900004, buyer_credits: 50 });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
  const afterTrades = fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null;
  assert.equal(afterTrades, beforeTrades);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 900004);
  assert.equal(item.owner, VICTIM);
});

test('collectibles/trade: signed-in buys, buyer is the session uid (body buyer ignored)', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(UID)).send({ collectible_id: 900004, buyer: VICTIM, buyer_credits: 50 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 900004);
  assert.equal(item.owner, UID);
  assert.equal(item.listing, undefined);
  const trades = readJSON(HARDCODED[1], []);
  const rec = trades.find((t) => Number(t.collectibleId) === 900004);
  assert.ok(rec, 'trade record persisted');
  assert.equal(rec.buyer, UID);
  assert.equal(rec.seller, VICTIM);
});

test.after(() => {
  for (const p of HARDCODED) restore(p);
  for (const p of HARDCODED) {
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    const was = SNAP[p] === null ? null : md5(SNAP[p]);
    assert.equal(now, was, 'hygiene: ' + p + ' must be byte-identical after restore');
  }
});
