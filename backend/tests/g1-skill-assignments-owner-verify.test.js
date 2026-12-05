/* G1 SKILL-ASSIGNMENTS OWNER STAMP — PARENT VERIFICATION (2026-11-24).
 * Independently written against the sibling fix lane (which landed
 * backend/tests/g1-skill-assignments-owner.test.js, 11 tests, at ~11:47 EST).
 * Different uids, tag, JWT secret, scratch dir, and posture: this suite
 * adds bogus-Bearer 401s, buy body-buyer ignored, agent case-insensitivity,
 * victim POST response hiding the owner's skill, empty-agent omission from
 * GET, and 400 regressions (missing skillId / agent, no write).
 *
 *   node --test backend/tests/g1-skill-assignments-owner-verify.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points api-proxy's skill files at scratch, so the real
 * skill_assignments.json is never touched.
 * All probe ids carry the 2026-11-24-g1assignV tag — never a real user. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'g1assign-verify-secret-2026-11-24';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const SCRATCH = '/home/hatch/workspace/scratch/g1-skill-assignments-owner-verify-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'alice-2026-11-24-g1assignV';
const VICTIM = 'bob-2026-11-24-g1assignV';
const TAG = '2026-11-24-g1assignV';

fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
const ASSIGN_FILE = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
// Seed ownerless legacy assignments BEFORE the router loads them.
fs.writeFileSync(ASSIGN_FILE, JSON.stringify({
  shaddai: ['legacy-' + TAG],
  oracle: ['legacy-' + TAG],
}, null, 2));

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
function entryIds(list) {
  return (list || []).map((e) => (typeof e === 'string' ? e : e.skillId));
}
function entriesFor(skillId) {
  const a = readJSON(ASSIGN_FILE, {});
  return Object.values(a).flat().filter((e) => (typeof e === 'string' ? e : e.skillId) === skillId);
}

// ── POST assign ──
test('verify: assign stamps owner = session uid (mixed-case agent key)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'vk-' + TAG, agent: 'ShAdDaI' });
  assert.equal(r.status, 200);
  assert.ok(r.body.assignments.includes('vk-' + TAG));
  const a = readJSON(ASSIGN_FILE, {});
  assert.ok(a.shaddai, 'agent key lower-cased to shaddai');
  assert.ok(!a.ShAdDaI, 'no mixed-case agent key created');
  const entry = (a.shaddai || []).find((e) => typeof e === 'object' && e.skillId === 'vk-' + TAG);
  assert.ok(entry);
  assert.equal(entry.owner, UID);
});

test('verify: bogus Bearer 401 on assign, no write', async () => {
  const before = fs.readFileSync(ASSIGN_FILE, 'utf8');
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set({ Authorization: 'Bearer not-a-real-token' })
    .send({ skillId: 'vk-bogus-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(ASSIGN_FILE, 'utf8'), before);
});

test('verify: 400 regressions — missing skillId / missing agent, no write', async () => {
  const before = fs.readFileSync(ASSIGN_FILE, 'utf8');
  const r1 = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ agent: 'SHADDAI' });
  const r2 = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'vk-nogent-' + TAG });
  assert.equal(r1.status, 400);
  assert.equal(r2.status, 400);
  assert.equal(fs.readFileSync(ASSIGN_FILE, 'utf8'), before);
});

test('verify: victim POST response hides the owner skill', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(VICTIM)).send({ skillId: 'vk-victim-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  assert.ok(r.body.assignments.includes('vk-victim-' + TAG));
  assert.ok(!r.body.assignments.includes('vk-' + TAG), 'owner skill must not leak into victim response');
  assert.ok(r.body.assignments.includes('legacy-' + TAG), 'legacy still visible');
});

// ── GET per-caller ──
test('verify: GET omits agents with no visible entries', async () => {
  // oracle holds only legacy (visible to all); shaddai holds UID + victim skills.
  const r = await request(app).get('/api/shaddai/skills/assignments').set(auth(VICTIM));
  assert.equal(r.status, 200);
  assert.ok(entryIds(r.body.assignments.oracle).includes('legacy-' + TAG));
  assert.ok(entryIds(r.body.assignments.shaddai).includes('vk-victim-' + TAG));
  assert.ok(!entryIds(r.body.assignments.shaddai).includes('vk-' + TAG));
  // An agent whose entries are ALL another user's must be absent entirely.
  const r2 = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'vk-solo-' + TAG, agent: 'TURTLE' });
  assert.equal(r2.status, 200);
  const rV = await request(app).get('/api/shaddai/skills/assignments').set(auth(VICTIM));
  assert.ok(!('turtle' in (rV.body.assignments || {})), 'turtle agent omitted for victim');
  const rU = await request(app).get('/api/shaddai/skills/assignments').set(auth(UID));
  assert.ok(entryIds(rU.body.assignments.turtle).includes('vk-solo-' + TAG));
});

// ── buy leg ──
test('verify: buy ignores body buyer, stamps session uid', async () => {
  const r = await request(app).post('/api/marketplace/skills/buy')
    .set(auth(UID)).send({ skillId: 'vk-buy-' + TAG, agent: 'ORACLE', buyer: VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.buyer, UID);
  const entry = entriesFor('vk-buy-' + TAG)[0];
  assert.ok(entry && typeof entry === 'object');
  assert.equal(entry.owner, UID);
});

test('verify: buy bogus Bearer 401, no write', async () => {
  const before = fs.readFileSync(ASSIGN_FILE, 'utf8');
  const r = await request(app).post('/api/marketplace/skills/buy')
    .set({ Authorization: 'Bearer not-a-real-token' })
    .send({ skillId: 'vk-buy-bogus-' + TAG, agent: 'ORACLE' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(ASSIGN_FILE, 'utf8'), before);
});

test('verify: legacy adoption is per-agent (sibling posture, different ids)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'legacy-' + TAG, agent: 'ORACLE' });
  assert.equal(r.status, 200);
  const a = readJSON(ASSIGN_FILE, {});
  const mine = (a.oracle || []).filter((e) => (typeof e === 'string' ? e : e.skillId) === 'legacy-' + TAG);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].owner, UID);
  // The shaddai copy of the same legacy id is untouched.
  assert.ok((a.shaddai || []).some((e) => typeof e === 'string' && e === 'legacy-' + TAG));
});
