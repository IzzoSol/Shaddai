'use strict';
/* Realm-side Atheneum learning reads (2026-11-30 rotation): the Library journey
 * enter → pick skill → four parts → completion receipt → teach agent in exam,
 * exercised through WorldAcademy.render/actions with a stubbed request seam.
 * No Sparks number is asserted beyond the stub's server-served price_sparks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const Layout = require('./athenaeum-layout.js');
const WA = require('./world-academy-client.js');

const SKILLS = [
  { id: 'clear-writing', name: 'Clear Writing', track: 'writing', tier: 'spark', price_sparks: 5, summary: 'Write so people understand you the first time.', requires: [], teacher: { id: 'QUILL' } },
  { id: 'deep-research', name: 'Deep Research', track: 'research', tier: 'adept', price_sparks: 12, summary: 'Follow a claim back to its source.', requires: ['clear-writing'], teacher: { id: 'ORACLE' } },
];
const PARTS = [
  { n: 0, key: 'prompt_template', title: 'The Method', content: 'Say the point first.' },
  { n: 1, key: 'tool_strategy', title: 'Tool Strategy', content: ['Draft', 'Cut'] },
  { n: 2, key: 'examples', title: 'Worked Example', content: [{ before: 'wordy', after: 'plain' }] },
  { n: 3, key: 'checklist', title: 'Final Checklist', content: 'Read it aloud.' },
];
const AGENTS = [{ id: 'a1', codename: 'Test Agent', skills: [] }];

function makeClient(scenario) {
  const calls = [];
  const request = (method, p, body) => {
    calls.push(method + ' ' + p);
    if (method === 'GET' && p === '/skills') return { status: 200, json: { success: true, skills: SKILLS } };
    if (method === 'GET' && p === '/faculty') return { status: 200, json: { success: true, faculty: [{ agent: 'QUILL', room: 'scriptorium', subjects: ['writing'] }] } };
    if (method === 'GET' && p === '/classes') return { status: 200, json: { success: true, classes: [] } };
    if (method === 'GET' && p === '/athenaeum/progress') return scenario.progress;
    if (method === 'GET' && p === '/athenaeum/classes/clear-writing') return { status: 200, json: { success: true, class: SKILLS[0], parts: PARTS } };
    if (method === 'GET' && p === '/athenaeum/classes/deep-research') return { status: 200, json: { success: true, class: SKILLS[1], parts: [{ n: 0, key: 'prompt_template', title: 'The Question', content: 'Name the claim.' }, { n: 1, key: 'tool_strategy', title: 'Source Trail', content: 'Follow it back.' }, { n: 2, key: 'examples', title: 'Worked Example', content: 'One claim, traced.' }, { n: 3, key: 'checklist', title: 'Final Checklist', content: 'Date every number.' }] } };
    if (method === 'POST' && p === '/athenaeum/progress') return scenario.mark(body);
    if (method === 'POST' && p === '/agents/a1/learn') return scenario.learn;
    if (method === 'GET' && p.startsWith('/../achievements/')) return { status: 200, json: { unlocked: [{ id: 'first_lesson' }] } };
    return { status: 404, json: { success: false, error: 'not found' } };
  };
  return { A: WA.create({ request, getAgents: () => AGENTS }), calls };
}
const GUEST = { progress: { status: 401, json: { success: false, error: 'sign in required' } }, mark: () => ({ status: 401, json: {} }), learn: { status: 200, json: {} } };
const SIGNED = {
  progress: { status: 200, json: { success: true, progress: { 'clear-writing': { parts: [true, true, false, false] } } } },
  mark: () => ({ status: 200, json: { success: true, progress: { 'clear-writing': { parts: [true, true, true, false] } }, completion: { skillId: 'clear-writing', complete: false, partsComplete: false, blockedBy: [], receipt: null } } }),
  learn: { status: 200, json: { success: true, passed: true, installed: true, baseline: 0.4, exam: 0.8, lift: 0.4, receiptId: 'exam-1' } },
};
const DIR = { kind: 'directory', label: 'Skill Directory', room: 'arcade-concourse' };
const LIB = { kind: 'lectern', label: 'Library Lectern', room: 'scriptorium', agent: 'QUILL', wing: 'library' };
const POD = { kind: 'pods', label: 'Exam Pod 1', room: 'arcade-concourse', pod: 1 };

test('layout: QUILL Library is the Atheneum seat, room id unchanged', () => {
  const C = Layout.build();
  const lib = C.wings.find((w) => w.id === 'library');
  assert.equal(lib.label, 'Library');
  assert.equal(lib.room, 'scriptorium');
  assert.equal(lib.agent, 'QUILL');
  const lec = C.stations.find((s) => s.id === 'lectern-library');
  assert.ok(lec && lec.kind === 'lectern' && lec.agent === 'QUILL' && lec.wing === 'library');
  assert.equal(lec.label, 'Library Lectern');
  assert.ok(C.stations.find((s) => s.id === 'press-library'));
});

test('plainTuition: server price only, no invented numbers', () => {
  assert.ok(WA.plainTuition({ price_sparks: 7 }).includes('7 Sparks'));
  assert.ok(/tuition/i.test(WA.plainTuition({ price_sparks: 7 })));
  assert.ok(!/\d+ Sparks/.test(WA.plainTuition({ price_sparks: 0 })));
  assert.ok(!/\d+ Sparks/.test(WA.plainTuition({})));
});

test('directory: journey, plain tuition, prerequisite names (not ids)', async () => {
  const { A } = makeClient(SIGNED);
  const html = await A.render(DIR);
  for (const phrase of ['Pick a skill', 'Finish the parts', 'Get the receipt', 'Run the exam to install it']) assert.ok(html.includes(phrase), phrase);
  assert.ok(html.includes('5 Sparks'));
  assert.ok(html.includes('12 Sparks'));
  assert.ok(html.includes('Needs first:</b> Clear Writing'));
  assert.ok(html.includes('locked for your agent'));
  assert.ok(!html.includes('requires clear-writing'));
  assert.ok(html.includes('Your parts: 2 / 4'));
  assert.ok(html.includes('Open the parts'));
  assert.ok(html.includes('Tuition is charged when it runs'));
});

test('directory guest: reads free, sign-in note, no receipt claim', async () => {
  const { A } = makeClient(GUEST);
  const html = await A.render(DIR);
  assert.ok(html.includes('You can read as a guest. Sign in when you want progress and receipts to save.'));
  assert.ok(html.includes('Open the parts'));
  assert.ok(!html.includes('receipt ready'));
  assert.ok(!html.includes('Done — you have the receipt'));
});

test('library lectern: names the Atheneum seat and the exam step', async () => {
  const { A } = makeClient(SIGNED);
  const html = await A.render(LIB);
  assert.ok(html.includes("QUILL's Library — the Atheneum seat."));
  assert.ok(html.includes('teach your agent in the exam'));
  assert.ok(!html.includes('connect it to your agent in Forge'), 'no Forge-attach overpromise (M1)');
  assert.ok(html.includes('Clear Writing'));
  assert.ok(!html.includes('Deep Research'), 'only QUILL-taught skills at the Library lectern');
});

test('parts: four titled parts render; finish buttons only when signed in', async () => {
  const signed = makeClient(SIGNED).A;
  await signed.render(DIR); // loads ath progress
  const detail = await signed.athApi('GET', '/classes/clear-writing');
  assert.equal(detail.status, 200);
  // partsHTML is internal; exercise it through the mark flow state instead:
  const marked = await signed.actions.markPart('clear-writing', 2, true);
  assert.ok(marked.includes('Saved. Your parts: 3 / 4.'));
  const guest = makeClient(GUEST).A;
  const g = await guest.actions.markPart('clear-writing', 0, true);
  assert.ok(g.includes('Guests can read every part. Sign in to save progress and get the receipt.'));
});

test('receipt: completion returns receipt id + exam next step', async () => {
  const done = { 'clear-writing': { parts: [true, true, true, true], completed: true, receipt: { id: 'ath_abc123', completedAt: '2026-11-30T00:00:00.000Z' } } };
  let progress = { 'clear-writing': { parts: [true, true, true, false] } };
  const scenario = {
    get progress() { return { status: 200, json: { success: true, progress } }; },
    mark: () => { progress = done; return { status: 200, json: { success: true, progress: done, completion: { skillId: 'clear-writing', complete: true, partsComplete: true, blockedBy: [], receipt: { id: 'ath_abc123', completedAt: '2026-11-30T00:00:00.000Z' } } } }; },
    learn: SIGNED.learn,
  };
  const { A } = makeClient(scenario);
  await A.render(DIR);
  const html = await A.actions.markPart('clear-writing', 3, true);
  assert.ok(html.includes('Done — you have the receipt.'));
  assert.ok(html.includes('ath_abc123'));
  assert.ok(html.includes('teach it to your agent — run the exam here'));
  assert.ok(!html.includes('connect it to your agent in Forge'), 'no Forge-attach overpromise (M1)');
  const after = await A.render(DIR);
  assert.ok(after.includes('receipt ready'));
  assert.ok(after.includes('ath_abc123'));
});

test('blocked completion: names the first skill, claims no receipt', async () => {
  const scenario = {
    progress: { status: 200, json: { success: true, progress: { 'deep-research': { parts: [true, true, true, true], completionBlockedBy: ['clear-writing'] } } } },
    mark: () => ({ status: 200, json: { success: true, progress: { 'deep-research': { parts: [true, true, true, true], completionBlockedBy: ['clear-writing'] } }, completion: { skillId: 'deep-research', complete: false, partsComplete: true, blockedBy: ['clear-writing'], receipt: null } } }),
    learn: SIGNED.learn,
  };
  const { A } = makeClient(scenario);
  const dir = await A.render(DIR);
  assert.ok(dir.includes('needs first skill'));
  assert.ok(dir.includes('finish Clear Writing first, then this receipt appears.'));
  const html = await A.actions.markPart('deep-research', 3, true);
  assert.ok(html.includes('Almost done — one skill comes first.'));
  assert.ok(html.includes('Clear Writing'));
  assert.ok(!html.includes('you have the receipt'));
});

test('M3: blocked-by name resolves without any prior panel render', async () => {
  const scenario = {
    progress: { status: 200, json: { success: true, progress: { 'deep-research': { parts: [true, true, true, true], completionBlockedBy: ['clear-writing'] } } } },
    mark: () => ({ status: 200, json: { success: true, progress: { 'deep-research': { parts: [true, true, true, true], completionBlockedBy: ['clear-writing'] } }, completion: { skillId: 'deep-research', complete: false, partsComplete: true, blockedBy: ['clear-writing'], receipt: null } } }),
    learn: SIGNED.learn,
  };
  const { A, calls } = makeClient(scenario);
  assert.deepEqual(A.state.names, {}, 'no render has run, so no name map exists yet');
  const html = await A.actions.markPart('deep-research', 3, true);
  assert.ok(html.includes('Finish Clear Writing first'), 'action path loads names itself (M3)');
  assert.ok(!html.includes('Finish clear-writing first'), 'raw id must not stand in for the name');
  assert.ok(calls.includes('GET /skills'), 'name map was loaded in the action path');
});

test('M4: skill rows take part titles from the parts endpoint, per skill', async () => {
  const { A, calls } = makeClient(SIGNED);
  const html = await A.render(DIR);
  assert.ok(html.includes('Work:</b> 4 short parts — The Method, Tool Strategy, Worked Example, Final Checklist.'), 'clear-writing row shows its endpoint titles');
  assert.ok(html.includes('Work:</b> 4 short parts — The Question, Source Trail, Worked Example, Final Checklist.'), 'deep-research row shows its own endpoint titles, not another skill\'s');
  assert.ok(calls.includes('GET /athenaeum/classes/clear-writing'));
  assert.ok(calls.includes('GET /athenaeum/classes/deep-research'));
  const src = fs.readFileSync(path.join(__dirname, 'world-academy-client.js'), 'utf8');
  assert.ok(!src.includes('The Method'), 'no part title is hardcoded in the client (M4)');
  assert.ok(!src.includes('4 short parts —'), 'no part count/titles line is hardcoded in the client (M4)');
});

test('M4 cache: second render pays no parts GETs; failed load stays title-free (Loop 5)', async () => {
  const { A, calls } = makeClient(SIGNED);
  await A.render(DIR);
  const first = calls.filter((c) => c.startsWith('GET /athenaeum/classes/')).length;
  assert.equal(first, 2, 'first render loads titles once per rendered skill');
  const html2 = await A.render(DIR);
  const second = calls.filter((c) => c.startsWith('GET /athenaeum/classes/')).length;
  assert.equal(second, first, 'cached titles: second render adds zero parts GETs');
  assert.ok(html2.includes('Work:</b> 4 short parts — The Method'), 'cached titles still render');
  const failRequest = (m, p) => (p === '/skills' ? { status: 200, json: { success: true, skills: SKILLS } } : p === '/athenaeum/progress' ? GUEST.progress : { status: 500, json: { success: false, error: 'boom' } });
  const failHtml = await WA.create({ request: failRequest, getAgents: () => AGENTS }).render(DIR);
  assert.ok(failHtml.includes('Work:</b> short parts — open the parts to read them.'), 'failed parts load renders the title-free line');
  assert.ok(!failHtml.includes('The Method') && !failHtml.includes('The Question'), 'no titles invented on failure');
});

test('M4 seed: part_titles on /skills rows retire the parts GETs (Loop 7 follow-on)', async () => {
  const seededSkills = SKILLS.map((s) => Object.assign({}, s, { part_titles: ['Seed One', 'Seed Two'] }));
  const calls = [];
  const request = (m, p) => { calls.push(m + ' ' + p); if (p === '/skills') return { status: 200, json: { success: true, skills: seededSkills } }; if (p === '/athenaeum/progress') return GUEST.progress; return { status: 404, json: {} }; };
  const html = await WA.create({ request, getAgents: () => AGENTS }).render(DIR);
  assert.equal(calls.filter((c) => c.startsWith('GET /athenaeum/classes/')).length, 0, 'seeded titles: no parts GETs');
  assert.ok(html.includes('Work:</b> 2 short parts — Seed One, Seed Two.'), 'rows show the seeded endpoint titles');
});

test('pods: locked skill is disabled and names what it needs first', async () => {
  const { A } = makeClient(SIGNED);
  const html = await A.render(POD);
  assert.ok(html.includes('Deep Research (needs Clear Writing first)'));
  assert.ok(html.includes('disabled'));
  assert.ok(html.includes('Clear Writing · 5 Sparks'));
  assert.ok(html.includes('Tuition is charged when the exam runs'));
});

test('learn pass: install read carries the honest next step; no fake install on fail', async () => {
  const pass = makeClient(SIGNED).A;
  const okHtml = await pass.actions.learn('a1', 'clear-writing');
  assert.ok(okHtml.includes('skill installed on your agent'));
  assert.ok(okHtml.includes('Teach it another skill here'));
  assert.ok(!okHtml.includes('pick or swap connected skills in Forge'), 'no Forge-swap overpromise (M1)');
  const failScenario = { progress: SIGNED.progress, mark: SIGNED.mark, learn: { status: 200, json: { success: true, passed: false, installed: false, baseline: 0.5, exam: 0.5, lift: 0 } } };
  const failHtml = await makeClient(failScenario).A.actions.learn('a1', 'clear-writing');
  assert.ok(failHtml.includes('no install — a skill installs only on a real score lift'));
  assert.ok(!failHtml.includes('skill installed'));
});

test('trophy: medal tiles carry no emoji', async () => {
  const { A } = makeClient(SIGNED);
  const html = await A.render({ kind: 'trophy', label: 'Trophy Gallery', room: 'arcade-concourse' });
  assert.ok(html.includes('First Lesson'));
  assert.ok(html.includes('ac-medal-tile'));
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), 'no emoji in trophy read');
});

test('escaping: skill names cannot inject markup', async () => {
  const evil = [{ id: 'evil', name: '<b>pwn</b>', track: 'writing', tier: 'spark', price_sparks: 1, summary: '<script>x</script>', requires: [], teacher: { id: 'QUILL' } }];
  const request = (m, p) => (p === '/skills' ? { status: 200, json: { success: true, skills: evil } } : p === '/athenaeum/progress' ? GUEST.progress : { status: 404, json: {} });
  const A = WA.create({ request, getAgents: () => AGENTS });
  const html = await A.render(DIR);
  assert.ok(!html.includes('<b>pwn</b>'));
  assert.ok(html.includes('&lt;b&gt;pwn&lt;/b&gt;'));
  assert.ok(!html.includes('<script>x</script>'));
});

test('window standard: emerald rim, gold accent, 44px targets in panel style', () => {
  const src = fs.readFileSync(path.join(__dirname, 'world-academy-client.js'), 'utf8');
  assert.ok(src.includes('border:3px solid rgba(0,229,160,.78)'));
  assert.ok(src.includes('rgba(255,212,94,.55)'), 'one gold accent rule');
  assert.ok(src.includes('min-height:44px'));
  assert.ok(src.includes('#acPanel::after'), 'vine signature');
});
