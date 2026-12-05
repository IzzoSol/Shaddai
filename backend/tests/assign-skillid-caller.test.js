/* ASSIGN skillId CALLER FIX (2026-11-24, away-work-loop).
 * Closes the pre-existing dashboard mismatch documented by
 * g1-sameshape-followup-verify.test.js:154 — assignSkillFromMarket in
 * public/index.html sent { skillName } to POST /api/shaddai/skills/assign,
 * but the handler requires skillId, so every dashboard Assign click 400d
 * (and the UI then lied with "Skill assigned locally").
 * Fix: renderSkillMarket passes the catalog id (s.id || name) first and the
 * display name second; assignSkillFromMarket(skillId, skillName, agent)
 * now sends { skillId, agent }. Handler untouched.
 *
 *   node --test backend/tests/assign-skillid-caller.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production (deployed posture: raw x-user-id ignored);
 * REQUIRE_AUTH unset; JWT_SECRET is a fixed test-only value.
 * SHADDAI_DATA_DIR points the skill stores at scratch; no hardcoded-path
 * files are touched. All probe ids carry the 2026-11-24-assignfix tag. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-assignfix-2026-11-24';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const BACKEND = path.join(__dirname, '..');
const SCRATCH = '/home/hatch/workspace/scratch/assign-skillid-fix-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'owner-2026-11-24-assignfix';
const TAG = '2026-11-24-assignfix';
const SKILL_ID = 'sk-' + TAG;

fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
for (const f of ['skill_assignments.json']) {
  try { fs.unlinkSync(path.join(process.env.SHADDAI_DATA_DIR, f)); } catch (_) {}
}

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));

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

// ── caller source (the actual fix) ──
test('caller: assignSkillFromMarket sends skillId, not skillName', () => {
  const html = fs.readFileSync(path.join(BACKEND, '..', 'public', 'index.html'), 'utf8');
  const fnStart = html.indexOf('async function assignSkillFromMarket(');
  assert.ok(fnStart > -1, 'assignSkillFromMarket defined');
  const fn = html.slice(fnStart, html.indexOf('// Auto-render skills tab', fnStart));
  assert.match(fn, /async function assignSkillFromMarket\(skillId, skillName, agent\)/);
  assert.match(fn, /JSON\.stringify\(\{ skillId, agent:/);
  assert.doesNotMatch(fn, /JSON\.stringify\(\{ skillName,/);
});

test('caller: both market call sites pass the catalog id first', () => {
  const html = fs.readFileSync(path.join(BACKEND, '..', 'public', 'index.html'), 'utf8');
  const sites = html.match(/assignSkillFromMarket\('\$\{id\.replace/g) || [];
  assert.equal(sites.length, 2, 'card div + Assign button both pass id first');
  assert.match(html, /const id = s\.id \|\| name;/);
});

// ── handler contract, from the caller's point of view ──
test('assign: OLD caller payload { skillName } still 400 (the bug, as sent)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillName: SKILL_ID, agent: 'SHADDAI' });
  assert.equal(r.status, 400);
});

test('assign: NEW caller payload { skillId } 200 + persisted under agent key', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: SKILL_ID, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.ok((r.body.assignments || []).includes(SKILL_ID));
  const a = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json'), {});
  assert.ok(entryIds(a.shaddai).includes(SKILL_ID));
});

test('assign: re-assign same skillId is idempotent (no duplicate)', async () => {
  const r = await request(app).post('/api/shaddai/skills/assign')
    .set(auth(UID)).send({ skillId: SKILL_ID, agent: 'SHADDAI' });
  assert.equal(r.status, 200);
  const a = readJSON(path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json'), {});
  assert.equal(entryIds(a.shaddai).filter((x) => x === SKILL_ID).length, 1);
});

test('assign: anon with the new payload 401, no write', async () => {
  const f = path.join(process.env.SHADDAI_DATA_DIR, 'skill_assignments.json');
  const before = fs.readFileSync(f, 'utf8');
  const r = await request(app).post('/api/shaddai/skills/assign')
    .send({ skillId: 'sk-anon-' + TAG, agent: 'SHADDAI' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(f, 'utf8'), before);
});
