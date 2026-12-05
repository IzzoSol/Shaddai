/* G1 SAME-SHAPE FOLLOW-UP — PARENT VERIFICATION (2026-11-24, finish-shaddai).
 * Independently written against the sibling fix lane's claim (4 routes gated
 * in backend/api-proxy-routes.js + Bearer on list/trade in
 * public/SHADDAI-Collectables.html). Different posture from the lane's own
 * suite (g1-sameshape-followup.test.js): different ids/tag/secret, plus
 * coverage the lane suite lacks — bogus Bearer on list + trade, 400
 * regressions on all four routes, GET read paths still public, custom
 * replace-path regression, assign skillName-only body -> 400 (documents the
 * pre-existing dashboard mismatch in assignSkillFromMarket), trade
 * underpayment -> 400 (tool behaviour, unchanged).
 *
 *   node --test backend/tests/g1-sameshape-followup-verify.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production (deployed posture: raw x-user-id ignored);
 * REQUIRE_AUTH unset; JWT_SECRET is a fixed test-only value.
 * SHADDAI_DATA_DIR points the skill stores at scratch; the hardcoded-path
 * collectibles files are snapshotted before the run and restored in after(),
 * then md5-asserted byte-identical. All probe ids carry the
 * 2026-11-24-g1verify tag — never a real user. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-g1verify-secret';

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
const SCRATCH = '/home/hatch/workspace/scratch/g1-sameshape-followup-verify-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'owner-2026-11-24-g1verify';
const VICTIM = 'victim-2026-11-24-g1verify';
const TAG = '2026-11-24-g1verify';

fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
for (const f of ['custom_skills.json', 'skill_assignments.json']) {
  try { fs.unlinkSync(path.join(process.env.SHADDAI_DATA_DIR, f)); } catch (_) {}
}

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

// Fixtures: 910001 owned by UID, 910002 owned by VICTIM, 910003 unowned,
// 910004 owned by VICTIM and listed at 40 credits.
test('seed: collectibles fixtures', () => {
  const list = readJSON(HARDCODED[0], []);
  const kept = list.filter((c) => ![910001, 910002, 910003, 910004].includes(Number(c.id)));
  kept.push(
    { id: 910001, name: 'v-own-' + TAG, rarity: 'rare', owner: UID },
    { id: 910002, name: 'v-victim-' + TAG, rarity: 'rare', owner: VICTIM },
    { id: 910003, name: 'v-unowned-' + TAG, rarity: 'rare' },
    { id: 910004, name: 'v-trade-' + TAG, rarity: 'rare', owner: VICTIM, listing: { priceCredits: 40, listedAt: new Date().toISOString() } },
  );
  writeJSON(HARDCODED[0], kept);
  assert.equal(readJSON(HARDCODED[0], []).filter((c) => [910001, 910002, 910003, 910004].includes(Number(c.id))).length, 4);
});

// ── skills/custom ──
test('custom: anon 401, no write', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'custom_skills.json');
  const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  const r = await request(app).post('/api/shaddai/skills/custom')
    .send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG } });
  assert.equal(r.status, 401);
  assert.equal(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null, before);
});

test('custom: bogus Bearer 401', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set('Authorization', 'Bearer nope-not-a-token')
    .send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG } });
  assert.equal(r.status, 401);
});

test('custom: signed-in 400 without skill.name (regression)', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID)).send({ skill: { id: 'c-' + TAG } });
  assert.equal(r.status, 400);
});

test('custom: signed-in saves, then replace by same name works', async () => {
  const r1 = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID)).send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG, type: 'custom', v: 1 } });
  assert.equal(r1.status, 200);
  const r2 = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID)).send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG, type: 'custom', v: 2 } });
  assert.equal(r2.status, 200);
  const skills = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'custom_skills.json'), []);
  const mine = skills.filter((s) => s.name === 'sk-' + TAG);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].v, 2);
});

test('custom: GET list still public (read path untouched)', async () => {
  const r = await request(app).get('/api/shaddai/skills/custom');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.skills));
});

// ── skills/assign ──
test('assign: anon 401, no write', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
  const before = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  const r = await request(app).post('/api/shaddai/skills/assign')
    .send({ skillId: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
  assert.equal(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null, before);
});

test('assign: bogus Bearer 401', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set('Authorization', 'Bearer nope-not-a-token')
    .send({ skillId: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
});

test('assign: signed-in 400 without skillId (regression)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ agent: 'SHADDAI' });
  assert.equal(r.status, 400);
});

test('assign: skillName-only body 400 — handler requires skillId (caller now sends skillId; see assign-skillid-caller.test.js)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillName: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 400);
});

test('assign: signed-in assigns, persisted under agent key', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  const a = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json'), {});
  assert.ok(entryIds(a.shaddai).includes('sk-' + TAG));
});

// ── collectibles/list ──
test('list: anon 401, file untouched', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const r = await request(app).post('/api/collectibles/list')
    .send({ id: 910001, priceCredits: 10 });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
});

test('list: bogus Bearer 401', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set('Authorization', 'Bearer nope-not-a-token')
    .send({ id: 910001, priceCredits: 10 });
  assert.equal(r.status, 401);
});

test('list: signed-in 400 without priceCredits (regression)', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 910001 });
  assert.equal(r.status, 400);
});

test('list: signed-in non-owner 403, no listing set', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 910002, priceCredits: 10 });
  assert.equal(r.status, 403);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
});

test('list: signed-in owner lists at 33', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 910001, priceCredits: 33 });
  assert.equal(r.status, 200);
  assert.equal(readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 910001).listing.priceCredits, 33);
});

test('list: unowned legacy item listable by signed-in user', async () => {
  const r = await request(app).post('/api/collectibles/list')
    .set(auth(UID)).send({ id: 910003, priceCredits: 5 });
  assert.equal(r.status, 200);
  assert.equal(readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 910003).listing.priceCredits, 5);
});

test('listings: GET still public (read path untouched)', async () => {
  const r = await request(app).get('/api/collectibles/listings');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.data));
});

// ── collectibles/trade ──
test('trade: anon 401, ownership + trades file untouched', async () => {
  const before = md5(fs.readFileSync(HARDCODED[0]));
  const beforeT = fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null;
  const r = await request(app).post('/api/collectibles/trade')
    .send({ collectible_id: 910004, buyer_credits: 40 });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(HARDCODED[0])), before);
  assert.equal(fs.existsSync(HARDCODED[1]) ? md5(fs.readFileSync(HARDCODED[1])) : null, beforeT);
  assert.equal(readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 910004).owner, VICTIM);
});

test('trade: bogus Bearer 401', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set('Authorization', 'Bearer nope-not-a-token')
    .send({ collectible_id: 910004, buyer_credits: 40 });
  assert.equal(r.status, 401);
});

test('trade: signed-in 400 without buyer_credits (regression)', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(UID)).send({ collectible_id: 910004 });
  assert.equal(r.status, 400);
});

test('trade: signed-in underpayment 400, ownership unchanged', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(UID)).send({ collectible_id: 910004, buyer_credits: 39 });
  assert.equal(r.status, 400);
  assert.equal(readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 910004).owner, VICTIM);
});

test('trade: signed-in buys, buyer is session uid (body buyer ignored)', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(UID)).send({ collectible_id: 910004, buyer: VICTIM, buyer_credits: 40 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const item = readJSON(HARDCODED[0], []).find((c) => Number(c.id) === 910004);
  assert.equal(item.owner, UID);
  assert.equal(item.listing, undefined);
  const rec = readJSON(HARDCODED[1], []).find((t) => Number(t.collectibleId) === 910004);
  assert.ok(rec, 'trade record persisted');
  assert.equal(rec.buyer, UID);
  assert.equal(rec.seller, VICTIM);
  assert.equal(rec.price, 40);
  assert.equal(rec.platformFee, 4);
});

test.after(() => {
  for (const p of HARDCODED) restore(p);
  for (const p of HARDCODED) {
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    const was = SNAP[p] === null ? null : md5(SNAP[p]);
    assert.equal(now, was, 'hygiene: ' + p + ' must be byte-identical after restore');
  }
});
