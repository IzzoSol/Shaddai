'use strict';
/* Atheneum realm↔backend contract verification (2026-11-30, Loop 2; M1 wording fix Loop 3).
 * Boots the REAL school + athenaeum routers on a temp academy and drives the
 * REAL realm client (world-academy-client.js) through guest + signed-in
 * journeys. Every realm read is checked against a real backend field/route.
 * Forge seam facts stay pinned; the realm next-step now points at the exam
 * path (Loop 3 M1 fix — no Forge attach is claimed). */
delete process.env.DATABASE_URL;
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const WA = require('./world-academy-client.js');
const { createAcademy } = require('../backend/lib/academy/academy-core');
const { tmpDir, sampleSkill, sampleBenchmark, sampleRubric } = require('../backend/lib/academy/testkit');
const { EconomyService } = require('../backend/economy-service');
const { createSchoolRouter } = require('../backend/academy-school-routes');
const { createAthenaeumRouter, createProgressStore, PARTS } = require('../backend/athenaeum-routes');

const BASE = sampleSkill({ id: 'clear-writing', name: 'Clear Writing', track: 'writing', tier: 'spark', price_sparks: 5, teacher: { type: 'house', id: 'QUILL' }, summary: 'Write so people understand you the first time.', requires: [] });
const ADV = sampleSkill({ id: 'deep-research', name: 'Deep Research', track: 'research', tier: 'adept', price_sparks: 12, teacher: { type: 'house', id: 'ORACLE' }, summary: 'Follow a claim back to its source.', requires: ['clear-writing'], benchmark: { id: 'tool-hygiene-bench', version: '1.0.0' } });

async function boot(runner) {
  const economy = new EconomyService({ filePath: path.join(tmpDir(), 'economy.json') });
  await economy.grant('owner1', 200, 'test.seed', 'seed-owner1');
  const opsDb = { op1: { id: 'op1', owner: 'owner1', codename: 'Test Agent', tools: [], skills: [] } };
  const operatives = { get: (id) => (Object.prototype.hasOwnProperty.call(opsDb, id) ? opsDb[id] : null), listByOwner: (o) => Object.values(opsDb).filter((x) => x.owner === o), update: (id, p) => Object.assign(opsDb[id], p) };
  const academy = createAcademy({ dir: tmpDir(), economy, operatives, now: () => 1700000000000, adminIds: ['owner1'], hooks: { passed() {}, failed() {}, homeworkImproved() {}, taught() {}, classCompleted() {} }, judge: async () => ({ scores: { clarity: 3, tools: 3 }, critique: { focus_next: 'composition', what_went_wrong: ['vague'] } }) });
  assert.ok(academy.benchmarks.register(sampleBenchmark()).ok);
  assert.ok(academy.benchmarks.registerRubric(sampleRubric()).ok);
  assert.ok(academy.registry.publish(BASE).ok, 'base publish');
  assert.ok(academy.registry.publish(ADV).ok, 'adv publish');
  const progressFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ath-contract-')), 'progress.json');
  const app = express();
  app.use((req, res, next) => { req.userId = String(req.headers['x-test-uid'] || ''); next(); }); // softAuth stand-in: verified session only
  app.use('/api/school', createSchoolRouter({ academy, operatives, runner, uidOf: (req) => String(req.headers['x-test-uid'] || '') }));
  app.use('/api/athenaeum', createAthenaeumRouter({ academy, store: createProgressStore(progressFile) }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const root = 'http://127.0.0.1:' + server.address().port;
  async function call(method, p, o) {
    o = o || {};
    const headers = { 'content-type': 'application/json' };
    if (o.uid) headers['x-test-uid'] = o.uid;
    const res = await fetch(root + p, { method, headers, body: o.body ? JSON.stringify(o.body) : undefined });
    let json = null; try { json = await res.json(); } catch (_) {}
    return { status: res.status, json };
  }
  // Realm client bridged to the real HTTP surface (school paths bare, athenaeum prefixed).
  function realmClient(uid) {
    const request = (method, p, body) => {
      const full = p.startsWith('/athenaeum') ? '/api' + p : '/api/school' + p;
      return call(method, full, { uid, body });
    };
    return WA.create({ request, getAgents: () => [{ id: 'op1', codename: 'Test Agent', skills: opsDb.op1.skills }] });
  }
  return { academy, opsDb, call, realmClient, progressFile, close: () => { if (server.closeAllConnections) server.closeAllConnections(); server.close(); } };
}
const DIR = { kind: 'directory', label: 'Skill Directory', room: 'arcade-concourse' };
const LIB = { kind: 'lectern', label: 'Library Lectern', room: 'scriptorium', agent: 'QUILL', wing: 'library' };

test('contract: school /skills serves every field the realm rows read, lesson never leaks', async () => {
  const w = await boot();
  const r = await w.call('GET', '/api/school/skills');
  assert.equal(r.status, 200);
  assert.equal(r.json.skills.length, 2);
  for (const s of r.json.skills) {
    for (const k of ['id', 'name', 'track', 'tier', 'summary', 'price_sparks', 'requires']) assert.ok(k in s, k);
    assert.ok(s.teacher && typeof s.teacher.id === 'string', 'teacher.id');
    assert.ok(!('lesson' in s), 'no lesson in public skill');
  }
  const base = r.json.skills.find((s) => s.id === 'clear-writing');
  assert.equal(base.price_sparks, 5);
  assert.equal(WA.plainTuition(base), '5 Sparks (agent tuition)');
  w.close();
});

test('contract: athenaeum class detail parts match backend PARTS and realm part reads', async () => {
  const w = await boot();
  const r = await w.call('GET', '/api/athenaeum/classes/clear-writing');
  assert.equal(r.status, 200);
  assert.equal(r.json.class.parts, PARTS.length);
  assert.equal(r.json.class.price_sparks, 5, 'same registry price as school');
  assert.deepEqual(r.json.class.requires, []);
  assert.equal(r.json.parts.length, 4);
  r.json.parts.forEach((p, i) => {
    assert.equal(p.n, i); assert.equal(p.key, PARTS[i].key); assert.equal(p.title, PARTS[i].title);
    assert.ok('content' in p);
  });
  assert.equal((await w.call('GET', '/api/athenaeum/classes/nope-skill')).status, 404);
  w.close();
});

test('contract: athenaeum catalog cards carry part titles matching PARTS (Loop 5 backend remainder)', async () => {
  const w = await boot();
  const r = await w.call('GET', '/api/athenaeum/catalog');
  assert.equal(r.status, 200);
  assert.equal(r.json.classes.length, 2);
  const titles = PARTS.map((p) => p.title);
  for (const c of r.json.classes) {
    assert.equal(c.parts, PARTS.length, 'count field unchanged for existing consumers');
    assert.deepEqual(c.partTitles, titles, 'catalog titles are the backend PARTS titles, not invented');
    const detail = await w.call('GET', '/api/athenaeum/classes/' + c.id);
    assert.deepEqual(detail.json.parts.map((p) => p.title), c.partTitles, 'catalog titles match the parts endpoint');
    assert.deepEqual(detail.json.class.partTitles, titles, 'class detail card carries the same titles');
  }
  w.close();
});

test('journey guest: 401 progress, parts readable, no fake save', async () => {
  const w = await boot();
  assert.equal((await w.call('GET', '/api/athenaeum/progress')).status, 401);
  assert.equal((await w.call('POST', '/api/athenaeum/progress', { body: { skillId: 'clear-writing', part: 0, done: true } })).status, 401);
  const A = w.realmClient(null);
  const html = await A.render(DIR);
  assert.ok(html.includes('You can read as a guest. Sign in when you want progress and receipts to save.'));
  assert.ok(html.includes('5 Sparks (agent tuition)'));
  assert.ok(!html.includes('receipt ready'));
  const detail = await A.athApi('GET', '/classes/clear-writing');
  assert.equal(detail.status, 200, 'guest reads parts');
  const marked = await A.actions.markPart('clear-writing', 0, true);
  assert.ok(marked.includes('Guests can read every part. Sign in to save progress and get the receipt.'));
  assert.ok(!fs.existsSync(w.progressFile) || !JSON.stringify(JSON.parse(fs.readFileSync(w.progressFile, 'utf8'))).includes('clear-writing'), 'nothing saved for guest');
  w.close();
});

test('journey signed-in: Library → parts → real receipt → exam next-step read', async () => {
  const w = await boot();
  const A = w.realmClient('owner1');
  const lib = await A.render(LIB);
  assert.ok(lib.includes("QUILL's Library — the Atheneum seat."));
  assert.ok(lib.includes('Clear Writing'));
  let last = '';
  for (let i = 0; i < 4; i++) last = await A.actions.markPart('clear-writing', i, true);
  assert.ok(last.includes('Done — you have the receipt.'));
  const m = /Receipt (ath_[0-9a-f]{16})/.exec(last);
  assert.ok(m, 'real backend receipt id rendered: ' + last);
  assert.ok(last.includes('teach it to your agent — run the exam here'), 'next step is the working exam path');
  assert.ok(last.includes('the skill installs only on a real score lift'));
  assert.ok(!last.includes('connect it to your agent in Forge'), 'no Forge-attach overpromise (M1)');
  const prog = await w.call('GET', '/api/athenaeum/progress', { uid: 'owner1' });
  assert.equal(prog.json.progress['clear-writing'].receipt.id, m[1], 'realm receipt id == backend receipt id');
  assert.equal(prog.json.progress['clear-writing'].completed, true);
  const after = await A.render(DIR);
  assert.ok(after.includes('receipt ready'));
  assert.ok(after.includes(m[1]));
  w.close();
});

test('journey blocked: 4/4 with unmet prerequisite names it, no receipt; unblocks after', async () => {
  const w = await boot();
  const A = w.realmClient('owner1');
  await A.render(DIR); // real journey order: panel renders (and loads the skill name map) before any mark
  let last = '';
  for (let i = 0; i < 4; i++) last = await A.actions.markPart('deep-research', i, true);
  assert.ok(last.includes('Almost done — one skill comes first.'));
  assert.ok(last.includes('Clear Writing'), 'blocked-by names the skill, not the id');
  assert.ok(!last.includes('you have the receipt'));
  const prog = await w.call('GET', '/api/athenaeum/progress', { uid: 'owner1' });
  assert.deepEqual(prog.json.progress['deep-research'].completionBlockedBy, ['clear-writing']);
  assert.equal(prog.json.progress['deep-research'].receipt, undefined);
  for (let i = 0; i < 4; i++) await A.actions.markPart('clear-writing', i, true);
  const unblocked = await A.actions.markPart('deep-research', 0, true);
  assert.ok(unblocked.includes('Done — you have the receipt.'), 'receipt appears once prerequisite parts complete');
  w.close();
});

test('contract: progress POST validation matches realm sends (part range, unknown skill)', async () => {
  const w = await boot();
  assert.equal((await w.call('POST', '/api/athenaeum/progress', { uid: 'owner1', body: { skillId: 'clear-writing', part: 4, done: true } })).status, 400);
  assert.equal((await w.call('POST', '/api/athenaeum/progress', { uid: 'owner1', body: { skillId: 'nope-skill', part: 0, done: true } })).status, 404);
  const undo = await w.call('POST', '/api/athenaeum/progress', { uid: 'owner1', body: { skillId: 'clear-writing', part: 0, done: false } });
  assert.equal(undo.status, 200);
  assert.equal(undo.json.completion.partsComplete, false);
  assert.equal(undo.json.completion.receipt, null);
  w.close();
});

test('contract: learn route response carries every field the realm exam read uses', async () => {
  const runner = { learn: async () => ({ ok: true, passed: true, installed: true, pending: false, status: 'graded', baseline: 0.4, exam: 0.8, lift: 0.4, receipt: { receiptId: 'exam-1' }, enrollmentId: 'enr-1' }) };
  const w = await boot(runner);
  const r = await w.call('POST', '/api/school/agents/op1/learn', { uid: 'owner1', body: { skillId: 'clear-writing' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  for (const k of ['passed', 'installed', 'pending', 'baseline', 'exam', 'lift', 'receiptId']) assert.ok(k in r.json, k);
  const A = w.realmClient('owner1');
  const html = await A.actions.learn('op1', 'clear-writing');
  assert.ok(html.includes('skill installed on your agent'));
  assert.ok(html.includes('baseline 40% → exam 80% · lift 40%'), 'scores are 0..1 fractions: ' + html);
  assert.ok(html.includes('Exam receipt exam-1'));
  w.close();
});

test('contract: learn without runner is 503 and realm reads it honestly', async () => {
  const w = await boot(undefined);
  const A = w.realmClient('owner1');
  const html = await A.actions.learn('op1', 'clear-writing');
  assert.ok(html.includes('The agent runner is offline on this server'));
  assert.ok(!html.includes('skill installed'));
  w.close();
});

test('forge seam audit (pinned truth): Forge equips tools; academy install needs an exam receipt', () => {
  const idx = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(idx.includes("j('/api/agent/tools')"), 'Forge skill loadout source is the agent-tools list');
  const install = fs.readFileSync(path.join(__dirname, '../backend/lib/academy/install.js'), 'utf8');
  assert.ok(/receipt\.skillHash !== skill\.hash/.test(install), 'install requires a matching exam receipt');
  const forgeDir = path.join(__dirname, '../backend/forge');
  for (const f of fs.readdirSync(forgeDir)) {
    const src = fs.readFileSync(path.join(forgeDir, f), 'utf8');
    assert.ok(!/athenaeum|ath_/.test(src), 'no athenaeum-receipt consumption in backend/forge/' + f);
  }
  assert.ok(!/athenaeum/.test(install), 'install.js does not consume athenaeum human receipts');
});

test('pinned minor: offline athenaeum read falls back to guest state (status 0 == guest)', async () => {
  const A = WA.create({ request: () => ({ status: 0, json: { success: false, error: 'offline' } }), getAgents: () => [] });
  const html = await A.render(DIR);
  assert.ok(html.includes('The Academy server is offline'), 'skills failure still reads offline');
  assert.equal(A.state.ath.signedIn, false);
});
