'use strict';
// tools/tests/onboarding-wizard.test.cjs — onboarding guard (Izzo, 2026-12-16).
// Simple 3-step wizard: forge agent -> optional PayBox wallet -> continue.
// ALL seven council agents are granted; there is NO choose/pick-your-agent
// step, PayBox never gates, Continue never gates. Run:
//   node tools/tests/onboarding-wizard.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const core = require(path.join(ROOT, 'public/onboarding-wizard-core.js'));
const ui = read('public/onboarding-wizard.js');
const enter = read('public/enter.html');

test('exactly 3 steps: forge -> paybox (optional) -> continue, no agent-pick step', () => {
  assert.deepStrictEqual(core.STEPS.map((s) => s.id), ['forge', 'paybox', 'continue']);
  assert.ok(/only if you want/i.test(core.STEPS[1].title), 'PayBox step labelled optional');
  assert.ok(/all seven agents are yours/i.test(core.STEPS[2].title), 'all-seven copy');
  for (const s of core.STEPS) assert.ok(!/choose|pick/i.test(s.title + s.rail), 'no pick wording: ' + s.id);
});

test('council is exactly the seven, granted by default', () => {
  assert.deepStrictEqual(core.COUNCIL, ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON']);
  const st = core.createState();
  assert.deepStrictEqual(st.agentsGranted, core.COUNCIL);
});

test('forge step requires only a name; advancing grants all seven', () => {
  const st = core.createState();
  assert.strictEqual(core.canAdvance(st).ok, false, 'nameless forge blocked');
  st.agentName = 'Nova';
  st.agentsGranted = ['ZEROX']; // even a tampered grant is restored to all seven
  assert.strictEqual(core.next(st).ok, true);
  assert.strictEqual(st.step, 1);
  assert.deepStrictEqual(st.agentsGranted, core.COUNCIL);
});

test('PayBox is skippable and Continue never gates', () => {
  const st = core.createState({ agentName: 'Nova' });
  core.next(st); // -> paybox
  assert.strictEqual(core.canAdvance(st).ok, true, 'undecided PayBox does not gate');
  core.skipPaybox(st);
  assert.strictEqual(st.paybox, 'skipped');
  assert.strictEqual(core.next(st).ok, true, 'skipped PayBox advances');
  assert.strictEqual(st.step, 2);
  assert.strictEqual(core.canAdvance(st).ok, true, 'continue never gates');
  const st2 = core.createState({ agentName: 'Nova' });
  core.next(st2); core.setPaybox(st2, 'add');
  assert.strictEqual(core.next(st2).ok, true, 'added PayBox also advances');
});

test('receipt carries all seven + paybox choice, no key material', () => {
  const st = core.createState({ agentName: 'Nova' });
  core.next(st); core.skipPaybox(st); core.next(st);
  const r = core.buildReceipt(st, '2026-12-16T20:48:00.000Z');
  assert.deepStrictEqual(r.agentsGranted, core.COUNCIL);
  assert.strictEqual(r.paybox, 'skipped');
  assert.ok(r.checksum, 'checksum present');
  assert.ok(!/gsk_|sk-or-|api[_-]?key/i.test(JSON.stringify(r)), 'no key material in receipt');
});

test('wizard UI + waitlist surface: skippable waitlist, no choose-agent copy', () => {
  assert.ok(!/choose your agent|pick your agent/i.test(ui), 'UI has no agent-pick copy');
  assert.ok(enter.includes('id="wlSkip"') && enter.includes('href="/dashboard"'), 'waitlist Skip -> /dashboard');
  assert.ok(enter.includes('/api/subscribe'), 'waitlist posts to real subscribe endpoint');
});

console.log('\nonboarding-wizard: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
