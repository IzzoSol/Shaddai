/* G1 CUSTOM-SKILLS OWNER STAMP (2026-11-24): closes the shared-bucket
 * residual left by the same-shape follow-up lane — custom skills had no
 * owner stamp, so any signed-in user could overwrite anyone else's skill
 * by name, list everyone's skills, and read any skill's content by name.
 * This suite proves the owner stamp:
 *   POST stamps owner = session uid only (body owner ignored); replace by
 *   same name is owner-only (other user -> 403, no write); ownerless
 *   legacy is adopted by the first signer to re-save it.
 *   GET list hides other users' owned skills (anon sees ownerless only).
 *   GET /skills/content/:name 404s another user's owned custom skill.
 *   DELETE is owner-or-admin (anon 401, non-owner 403, ownerless legacy
 *   admin-only, master-admin header works without a user JWT).
 *
 *   node --test backend/tests/g1-custom-skills-owner.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points api-proxy's skill files at scratch, so the real
 * custom_skills.json / skill_assignments.json are never touched.
 * ADMIN_TOKEN is a fixed test-only value, set before the router loads.
 * All probe ids carry the 2026-11-24-g1owner tag — never a real user. */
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
const SCRATCH = '/home/hatch/workspace/scratch/g1-custom-skills-owner-2026-11-24';
const SECRET = process.env.JWT_SECRET;
const ADMIN = process.env.ADMIN_TOKEN;

const UID = 'owner-2026-11-24-g1owner';
const VICTIM = 'victim-2026-11-24-g1owner';
const TAG = '2026-11-24-g1owner';

// Skill files go to scratch via the env override (read at require time).
fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
const SKILLS_FILE = path.join(process.env.SHADDAI_DATA_DIR, 'custom_skills.json');
// Seed two ownerless legacy skills BEFORE the router loads them.
fs.writeFileSync(SKILLS_FILE, JSON.stringify([
  { id: 'legacy-' + TAG, name: 'legacy-skill-' + TAG, type: 'custom', content: 'legacy content ' + TAG },
  { id: 'legacy2-' + TAG, name: 'legacy2-skill-' + TAG, type: 'custom', content: 'legacy2 content ' + TAG },
], null, 2));

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function adminHeader() {
  return { 'x-shaddai-admin': ADMIN };
}
function readSkills() {
  try { return JSON.parse(fs.readFileSync(SKILLS_FILE, 'utf8')); } catch (_) { return []; }
}
function skillByName(name) {
  return readSkills().find((s) => s.name === name);
}

test('create: owner stamped from session, body owner ignored', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID))
    .send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG, type: 'custom', content: 'mine', owner: VICTIM, v: 1 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.skill.owner, UID);
  assert.equal(skillByName('sk-' + TAG).owner, UID);
  assert.equal(skillByName('sk-' + TAG).v, 1);
});

test('list: anon sees ownerless legacy only, not my owned skill', async () => {
  const r = await request(app).get('/api/shaddai/skills/custom');
  assert.equal(r.status, 200);
  const names = r.body.skills.map((s) => s.name);
  assert.ok(names.includes('legacy-skill-' + TAG));
  assert.ok(names.includes('legacy2-skill-' + TAG));
  assert.ok(!names.includes('sk-' + TAG));
});

test('list: owner sees own + legacy; victim sees legacy only', async () => {
  const mine = await request(app).get('/api/shaddai/skills/custom').set(auth(UID));
  assert.equal(mine.status, 200);
  assert.ok(mine.body.skills.map((s) => s.name).includes('sk-' + TAG));
  const theirs = await request(app).get('/api/shaddai/skills/custom').set(auth(VICTIM));
  assert.equal(theirs.status, 200);
  const names = theirs.body.skills.map((s) => s.name);
  assert.ok(!names.includes('sk-' + TAG));
  assert.ok(names.includes('legacy-skill-' + TAG));
});

test('content: anon gets no custom content for my owned skill, but legacy reads fine', async () => {
  // NOTE: the route never 404s — its skill-index fallback fuzzy-matches ANY
  // name to some catalog recipe (pre-existing: even a nonsense name 200s).
  // The ownership guarantee is therefore about SOURCE, not status: a
  // non-owner must never receive source 'custom' with the skill's content.
  const mine = await request(app).get('/api/skills/content/' + encodeURIComponent('sk-' + TAG));
  assert.equal(mine.status, 200);
  assert.notEqual(mine.body.source, 'custom');
  assert.doesNotMatch(mine.body.content || '', /mine/);
  const legacy = await request(app).get('/api/skills/content/' + encodeURIComponent('legacy2-skill-' + TAG));
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.source, 'custom');
  assert.match(legacy.body.content, /legacy2 content/);
});

test('content: owner reads own custom content, victim gets no custom content', async () => {
  const mine = await request(app).get('/api/skills/content/' + encodeURIComponent('sk-' + TAG)).set(auth(UID));
  assert.equal(mine.status, 200);
  assert.equal(mine.body.source, 'custom');
  assert.match(mine.body.content, /mine/);
  const theirs = await request(app).get('/api/skills/content/' + encodeURIComponent('sk-' + TAG)).set(auth(VICTIM));
  assert.equal(theirs.status, 200);
  assert.notEqual(theirs.body.source, 'custom');
  assert.doesNotMatch(theirs.body.content || '', /mine/);
});

test('replace: victim 403, no write', async () => {
  const before = fs.readFileSync(SKILLS_FILE, 'utf8');
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(VICTIM))
    .send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG, type: 'custom', v: 99 } });
  assert.equal(r.status, 403);
  assert.equal(fs.readFileSync(SKILLS_FILE, 'utf8'), before);
  assert.equal(skillByName('sk-' + TAG).v, 1);
});

test('replace: owner re-save works, owner preserved', async () => {
  const r = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID))
    .send({ skill: { id: 'c-' + TAG, name: 'sk-' + TAG, type: 'custom', v: 2 } });
  assert.equal(r.status, 200);
  assert.equal(skillByName('sk-' + TAG).v, 2);
  assert.equal(skillByName('sk-' + TAG).owner, UID);
});

test('legacy adopt: owner re-save stamps owner; then victim 403', async () => {
  const r1 = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(UID))
    .send({ skill: { id: 'legacy-' + TAG, name: 'legacy-skill-' + TAG, type: 'custom', v: 1 } });
  assert.equal(r1.status, 200);
  assert.equal(skillByName('legacy-skill-' + TAG).owner, UID);
  const r2 = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(VICTIM))
    .send({ skill: { id: 'legacy-' + TAG, name: 'legacy-skill-' + TAG, type: 'custom', v: 2 } });
  assert.equal(r2.status, 403);
  assert.equal(skillByName('legacy-skill-' + TAG).v, 1);
  // Adopted legacy is now hidden from anon list + anon gets no custom content.
  const list = await request(app).get('/api/shaddai/skills/custom');
  assert.ok(!list.body.skills.map((s) => s.name).includes('legacy-skill-' + TAG));
  const content = await request(app).get('/api/skills/content/' + encodeURIComponent('legacy-skill-' + TAG));
  assert.equal(content.status, 200);
  assert.notEqual(content.body.source, 'custom');
  assert.doesNotMatch(content.body.content || '', /legacy content/);
});

test('delete: anon 401, victim 403, owner 200', async () => {
  const anon = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('sk-' + TAG));
  assert.equal(anon.status, 401);
  const victim = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('sk-' + TAG)).set(auth(VICTIM));
  assert.equal(victim.status, 403);
  assert.ok(skillByName('sk-' + TAG));
  const owner = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('sk-' + TAG)).set(auth(UID));
  assert.equal(owner.status, 200);
  assert.equal(owner.body.removed, 1);
  assert.equal(skillByName('sk-' + TAG), undefined);
});

test('delete: ownerless legacy is admin-only; admin header deletes it', async () => {
  const victim = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('legacy2-skill-' + TAG)).set(auth(VICTIM));
  assert.equal(victim.status, 403);
  assert.ok(skillByName('legacy2-skill-' + TAG));
  // Master-admin header alone (no user JWT) still deletes — old admin path.
  const admin = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('legacy2-skill-' + TAG)).set(adminHeader());
  assert.equal(admin.status, 200);
  assert.equal(admin.body.removed, 1);
  assert.equal(skillByName('legacy2-skill-' + TAG), undefined);
});

test('delete: admin header deletes another user\'s owned skill', async () => {
  // Re-create a victim-owned skill via the victim, then admin removes it.
  const created = await request(app).post('/api/shaddai/skills/custom')
    .set(auth(VICTIM))
    .send({ skill: { id: 'c2-' + TAG, name: 'sk2-' + TAG, type: 'custom' } });
  assert.equal(created.status, 200);
  assert.equal(skillByName('sk2-' + TAG).owner, VICTIM);
  const admin = await request(app).delete('/api/shaddai/skills/custom/' + encodeURIComponent('sk2-' + TAG)).set(adminHeader());
  assert.equal(admin.status, 200);
  assert.equal(admin.body.removed, 1);
});

test('hygiene: scratch store holds the probe skills, real store untouched by this suite', async () => {
  // This suite never opens the real files: SHADDAI_DATA_DIR redirects the
  // router at require time (same pattern as g1-sameshape-followup). The
  // runner verifies the real md5s outside the suite (see receipt).
  const skills = readSkills();
  assert.ok(skills.some((s) => s.name === 'legacy-skill-' + TAG));
  assert.ok(!skills.some((s) => s.name === 'sk-' + TAG));
});
