/* G1 SKILL-ASSIGNMENTS OWNER STAMP (2026-11-24): closes the per-user
 * residual left by the same-shape follow-up lane — skill assignments were
 * a shared bucket keyed by agent name, so any signed-in user could see
 * anyone else's assignments for the same agent, and neither writer
 * (POST /shaddai/skills/assign nor POST /marketplace/skills/buy) stamped
 * an owner (the buy handler's comment even claimed the session identity
 * was stamped; the stored entry was a bare skillId string).
 * This suite proves the owner stamp:
 *   POST stamps owner = session uid only (body owner ignored); two users
 *   may each own the same skill on the same agent (idempotency is per
 *   (skillId, owner)); ownerless legacy is adopted by the first signer to
 *   re-save the same skillId; re-assign by the same owner is idempotent.
 *   GET list is per-caller (anon sees legacy only; signed-in sees own +
 *   legacy; master-admin sees all). Response shape stays plain strings.
 *   The buy leg stamps owner too.
 *
 *   node --test backend/tests/g1-skill-assignments-owner.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points api-proxy's skill files at scratch, so the real
 * skill_assignments.json is never touched.
 * ADMIN_TOKEN is a fixed test-only value, set before the router loads.
 * All probe ids carry the 2026-11-24-g1assign tag — never a real user. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-jwt-secret-2026-11-24-g1owner';
process.env.ADMIN_TOKEN = 'test-only-admin-token-2026-11-24-g1owner';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const BACKEND = path.join(__dirname, '..');
const SCRATCH = '/home/hatch/workspace/scratch/g1-skill-assignments-owner-2026-11-24';
const SECRET = process.env.JWT_SECRET;
const ADMIN = process.env.ADMIN_TOKEN;

const UID = 'owner-2026-11-24-g1assign';
const VICTIM = 'victim-2026-11-24-g1assign';
const TAG = '2026-11-24-g1assign';

// Assignments go to scratch via the env override (read at require time).
fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
const ASSIGN_FILE = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
// Seed ownerless legacy assignments BEFORE the router loads them.
fs.writeFileSync(ASSIGN_FILE, JSON.stringify({
  shaddai: ['legacy-' + TAG],
  nexus: ['legacy-' + TAG, 'shared-' + TAG],
}, null, 2));

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function adminHeader() {
  return { 'x-shaddai-admin': ADMIN };
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
// Stored entries are strings (legacy) or { skillId, owner } — normalize to ids.
function entryIds(list) {
  return (list || []).map((e) => (typeof e === 'string' ? e : e.skillId));
}
function entriesFor(skillId) {
  const a = readJSON(ASSIGN_FILE, {});
  return Object.values(a).flat().filter((e) => (typeof e === 'string' ? e : e.skillId) === skillId);
}

// ── POST stamps owner ──
test('assign: POST stamps owner = session uid, response stays plain strings', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.ok(Array.isArray(r.body.assignments));
  assert.ok(r.body.assignments.every((x) => typeof x === 'string'), 'response assignments are plain strings');
  assert.ok(r.body.assignments.includes('sk-' + TAG));
  assert.ok(r.body.assignments.includes('legacy-' + TAG), 'legacy still visible to the assigner');
  const a = readJSON(ASSIGN_FILE, {});
  const entry = (a.shaddai || []).find((e) => typeof e === 'object' && e.skillId === 'sk-' + TAG);
  assert.ok(entry, 'stored entry is an object');
  assert.equal(entry.owner, UID);
});

test('assign: body owner is ignored, never trusted', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'sk-body-' + TAG, agent: 'SHADDAI', owner: VICTIM });
  assert.equal(r.status, 200);
  const entry = entriesFor('sk-body-' + TAG)[0];
  assert.ok(entry && typeof entry === 'object');
  assert.equal(entry.owner, UID);
});

test('assign: two users may each own the same skill on the same agent', async () => {
  const r1 = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'sk-shared-' + TAG, agent: 'NEXUS' });
  const r2 = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(VICTIM)).send({ skillId: 'sk-shared-' + TAG, agent: 'NEXUS' });
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const owners = entriesFor('sk-shared-' + TAG).map((e) => e.owner).sort();
  assert.deepEqual(owners, [UID, VICTIM].sort());
  // Each caller sees it in their own response (their own entry).
  assert.ok(r1.body.assignments.includes('sk-shared-' + TAG));
  assert.ok(r2.body.assignments.includes('sk-shared-' + TAG));
});

test('assign: re-assign by the same owner is idempotent (no duplicate)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'sk-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  const mine = entriesFor('sk-' + TAG).filter((e) => e.owner === UID);
  assert.equal(mine.length, 1);
});

test('assign: ownerless legacy is adopted by the first signer to re-save it', async () => {
  const a0 = readJSON(ASSIGN_FILE, {});
  assert.ok((a0.shaddai || []).some((e) => typeof e === 'string' && e === 'legacy-' + TAG), 'legacy starts as a bare string');
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: 'legacy-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  const a = readJSON(ASSIGN_FILE, {});
  const mine = (a.shaddai || []).filter((e) => (typeof e === 'string' ? e : e.skillId) === 'legacy-' + TAG);
  assert.equal(mine.length, 1, 'adoption replaces, never duplicates');
  assert.equal(mine[0].owner, UID);
  assert.equal(mine[0].skillId, 'legacy-' + TAG);
  // The OTHER agent's copy of the same legacy id is untouched (per-agent adoption).
  assert.ok((a.nexus || []).some((e) => typeof e === 'string' && e === 'legacy-' + TAG));
});

test('assign: anon 401, no write', async () => {
  const before = fs.readFileSync(ASSIGN_FILE, 'utf8');
  const r = await request(app).post('/api/shaddai/skills/assign')
    .send({ skillId: 'sk-anon-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(ASSIGN_FILE, 'utf8'), before);
});

// ── GET is per-caller ──
test('assignments GET: anon sees ownerless legacy only', async () => {
  const r = await request(app).get('/api/shaddai/skills/assignments');
  assert.equal(r.status, 200);
  assert.ok(entryIds(r.body.assignments.nexus).includes('legacy-' + TAG));
  assert.ok(entryIds(r.body.assignments.nexus).includes('shared-' + TAG), 'unadopted legacy stays visible');
  assert.ok(!entryIds(r.body.assignments.shaddai).includes('sk-' + TAG), 'owned skill hidden from anon');
  assert.ok(!entryIds(r.body.assignments.nexus).includes('sk-shared-' + TAG), 'owned skill hidden from anon');
});

test('assignments GET: signed-in sees own + legacy, hides the other user', async () => {
  const r = await request(app).get('/api/shaddai/skills/assignments').set(auth(UID));
  assert.equal(r.status, 200);
  assert.ok(entryIds(r.body.assignments.shaddai).includes('sk-' + TAG), 'own skill visible');
  assert.ok(entryIds(r.body.assignments.shaddai).includes('legacy-' + TAG), 'adopted legacy visible to owner');
  assert.ok(entryIds(r.body.assignments.nexus).includes('legacy-' + TAG));
  assert.ok(entryIds(r.body.assignments.nexus).includes('sk-shared-' + TAG), 'own entry of the shared skill visible');
  const rV = await request(app).get('/api/shaddai/skills/assignments').set(auth(VICTIM));
  assert.ok(entryIds(rV.body.assignments.nexus).includes('sk-shared-' + TAG), 'victim sees their own entry');
  assert.ok(!entryIds(rV.body.assignments.shaddai).includes('sk-' + TAG), 'victim must not see UID skill');
  assert.ok(!entryIds(rV.body.assignments.shaddai).includes('legacy-' + TAG), 'victim must not see UID-adopted legacy');
});

test('assignments GET: master-admin header sees all', async () => {
  const r = await request(app).get('/api/shaddai/skills/assignments').set(adminHeader());
  assert.equal(r.status, 200);
  assert.ok(entryIds(r.body.assignments.shaddai).includes('sk-' + TAG));
  assert.ok(entryIds(r.body.assignments.shaddai).includes('sk-body-' + TAG));
  assert.ok(entryIds(r.body.assignments.nexus).includes('sk-shared-' + TAG));
  assert.ok(entryIds(r.body.assignments.nexus).includes('legacy-' + TAG));
});

// ── buy leg ──
test('buy: assignment leg stamps owner = session uid', async () => {
  const r = await request(app).post('/api/marketplace/skills/buy')
    .set(auth(UID)).send({ skillId: 'sk-buy-' + TAG, agent: 'ORACLE' });
  assert.equal(r.status, 200);
  assert.equal(r.body.buyer, UID);
  const entry = entriesFor('sk-buy-' + TAG)[0];
  assert.ok(entry && typeof entry === 'object');
  assert.equal(entry.owner, UID);
  // The buyer sees it via GET; another user does not.
  const mine = await request(app).get('/api/shaddai/skills/assignments').set(auth(UID));
  assert.ok(entryIds(mine.body.assignments.oracle).includes('sk-buy-' + TAG));
  const theirs = await request(app).get('/api/shaddai/skills/assignments').set(auth(VICTIM));
  assert.ok(!entryIds(theirs.body.assignments.oracle || []).includes('sk-buy-' + TAG));
});

test('buy: anon 401, no write', async () => {
  const before = fs.readFileSync(ASSIGN_FILE, 'utf8');
  const r = await request(app).post('/api/marketplace/skills/buy')
    .send({ skillId: 'sk-buy-anon-' + TAG, agent: 'ORACLE' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(ASSIGN_FILE, 'utf8'), before);
});
