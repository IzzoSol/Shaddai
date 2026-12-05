'use strict';
/* Onboarding wizard slice 2 (SIM) — core state-machine suite.
   Run: node --test backend/tests/onboarding-wizard.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../public/onboarding-wizard-core.js');

const FAKE_KEY = 'gsk_' + 'x'.repeat(40);

function walkTo(state, stepId) {
  while (core.STEPS[state.step].id !== stepId) {
    const r = core.next(state);
    assert.equal(r.ok, true, 'advance to ' + stepId + ' blocked: ' + r.reason);
  }
  return state;
}

test('steps run signin -> lane -> model -> agent -> skills -> workflow -> receipt', () => {
  assert.deepEqual(core.STEPS.map(s => s.id),
    ['signin', 'lane', 'model', 'agent', 'skills', 'workflow', 'receipt']);
});

test('signin gate blocks signed-out, allows guest and signed-in', () => {
  const s = core.createState();
  assert.deepEqual(core.next(s), { ok: false, reason: 'sign_in_required', state: s });
  s.auth = 'guest';
  assert.equal(core.next(s).ok, true);
  const s2 = core.createState({ auth: 'signed-in' });
  assert.equal(core.next(s2).ok, true);
});

test('byok lane requires a format-valid key; key material is never stored', () => {
  const s = walkTo(core.createState({ auth: 'signed-in' }), 'lane');
  core.chooseLane(s, 'byok', 'groq');
  assert.equal(core.next(s).reason, 'key_required');
  assert.equal(core.presentKey(s, 'groq', 'not-a-key').ok, false);
  assert.equal(core.presentKey(s, 'groq', FAKE_KEY).ok, true);
  assert.equal(s.keyPresent, true);
  assert.equal(core.next(s).ok, true);
  assert.ok(!JSON.stringify(s).includes(FAKE_KEY), 'state must not contain key material');
  assert.ok(!JSON.stringify(core.persistable(s, '2026-11-27T00:00:00Z')).includes(FAKE_KEY),
    'receipt must not contain key material');
});

test('key validation rejects spaces, short keys, bad prefixes, unknown providers', () => {
  assert.equal(core.validateKey('groq', '').error, 'empty');
  assert.equal(core.validateKey('groq', 'gsk_has space in it padding').error, 'contains_space');
  assert.equal(core.validateKey('groq', 'gsk_short').error, 'too_short');
  assert.equal(core.validateKey('openrouter', FAKE_KEY).error, 'bad_prefix');
  assert.equal(core.validateKey('nope', FAKE_KEY).error, 'unknown_provider');
  assert.equal(core.validateKey('ollama', '').keyless, true);
});

test('skip-to-free is recorded honestly and lands on the house model', () => {
  const s = walkTo(core.createState({ auth: 'guest' }), 'lane');
  core.skipLaneToFree(s);
  assert.equal(s.lane, 'free');
  assert.equal(s.laneSkipped, true);
  assert.equal(s.model, 'house-free');
  assert.equal(core.next(s).ok, true);
});

test('models are filtered by lane and provider; foreign model is gated out', () => {
  const s = walkTo(core.createState({ auth: 'signed-in' }), 'lane');
  core.presentKey(s, 'groq', FAKE_KEY);
  core.next(s);
  assert.deepEqual(core.modelsFor(s).map(m => m.id), ['llama-3.3-70b', 'llama-3.1-8b']);
  s.model = 'gemini-flash';
  assert.equal(core.next(s).reason, 'model_not_in_lane');
  s.model = 'llama-3.1-8b';
  assert.equal(core.next(s).ok, true);
});

test('agent step requires a mode; import and forge require a name', () => {
  const s = walkTo(core.createState({ auth: 'guest' }), 'lane');
  core.skipLaneToFree(s); core.next(s); core.next(s);
  assert.equal(core.STEPS[s.step].id, 'agent');
  assert.equal(core.next(s).reason, 'agent_required');
  s.agentMode = 'forge';
  assert.equal(core.next(s).reason, 'forge_name_required');
  s.agentName = 'Scout';
  assert.equal(core.next(s).ok, true);
});

test('skills and workflow steps require a pick or an explicit skip', () => {
  const s = walkTo(core.createState({ auth: 'guest' }), 'lane');
  core.skipLaneToFree(s); core.next(s); core.next(s);
  s.agentMode = 'council'; core.next(s);
  assert.equal(core.next(s).reason, 'skills_required');
  core.skipSkills(s); assert.equal(core.next(s).ok, true);
  assert.equal(core.next(s).reason, 'workflow_required');
  core.skipWorkflow(s); assert.equal(core.next(s).ok, true);
  assert.equal(core.STEPS[s.step].id, 'receipt');
});

test('SIM workflow run is labelled and summarises lane, model, skills', () => {
  const s = core.createState({ auth: 'signed-in', lane: 'free', model: 'house-free', skills: ['research'], workflow: 'research-memo' });
  const r = core.runWorkflowSim(s);
  assert.equal(r.ok, true);
  assert.equal(r.run.label, 'SIM');
  assert.ok(r.run.lines.some(l => l.includes('no live model was called')));
  assert.equal(core.runWorkflowSim(core.createState()).ok, false);
});

test('receipt is SIM-labelled, checksummed, and stable for identical input', () => {
  const s = core.createState({ auth: 'guest', lane: 'free', laneSkipped: true, model: 'house-free', agentMode: 'council', lead: 'NEXUS' });
  const a = core.buildReceipt(s, '2026-11-27T01:00:00Z');
  const b = core.buildReceipt(s, '2026-11-27T01:00:00Z');
  assert.equal(a.label, 'SIM');
  assert.equal(a.checksum, b.checksum);
  assert.match(a.checksum, /^[0-9a-f]{8}$/);
  s.lead = 'QUILL';
  assert.notEqual(core.buildReceipt(s, '2026-11-27T01:00:00Z').checksum, a.checksum);
});

test('catalogs are consistent: models, workflow agents and skills resolve', () => {
  const laneIds = new Set(core.LANES.map(l => l.id));
  const providerIds = new Set(core.PROVIDERS.map(p => p.id));
  const skillIds = new Set(core.SKILL_PACKS.map(p => p.id));
  for (const m of core.MODELS) {
    assert.ok(laneIds.has(m.lane), m.id + ' lane');
    assert.ok(m.provider === null || providerIds.has(m.provider), m.id + ' provider');
  }
  for (const w of core.WORKFLOWS) {
    assert.ok(core.COUNCIL.includes(w.agent), w.id + ' agent');
    for (const sk of w.skills) assert.ok(skillIds.has(sk), w.id + ' skill ' + sk);
  }
  assert.equal(core.COUNCIL.length, 7);
});

test('full happy path reaches the receipt with every choice recorded', () => {
  const s = core.createState({ auth: 'signed-in', displayName: 'Izzo' });
  core.next(s);
  core.presentKey(s, 'openrouter', 'sk-or-' + 'y'.repeat(40));
  core.next(s); core.next(s);
  s.agentMode = 'import'; s.agentName = 'Field Bot'; s.agentSource = 'Muse bot';
  core.next(s);
  s.skills = ['research', 'writing'];
  core.next(s);
  s.workflow = 'morning-brief';
  core.runWorkflowSim(s);
  core.next(s);
  const r = core.buildReceipt(s, '2026-11-27T02:00:00Z');
  assert.equal(r.provider, 'openrouter');
  assert.equal(r.model, 'or-free-auto');
  assert.equal(r.agent.mode, 'import');
  assert.equal(r.workflowRun, 'sim-done');
  assert.equal(r.keyPresent, true);
});

test('SIM vault bridge records presence only; value absent from state, receipt, storage snapshot', () => {
  const s = walkTo(core.createState({ auth: 'signed-in' }), 'lane');
  const r = core.simVaultBridge(s, 'groq', FAKE_KEY, '2026-11-27T03:00:00Z');
  assert.equal(r.ok, true);
  assert.deepEqual(s.vault, {
    provider: 'groq', formatValid: true, recordedAt: '2026-11-27T03:00:00Z',
    via: 'sim-vault-bridge', valueStored: false
  });
  assert.equal(s.keyPresent, true);
  assert.equal(core.next(s).ok, true);
  const receipt = core.buildReceipt(s, '2026-11-27T03:01:00Z');
  assert.deepEqual(receipt.vault, s.vault);
  const snapshot = JSON.stringify(s) + JSON.stringify(receipt) +
    JSON.stringify(core.persistable(s, '2026-11-27T03:01:00Z')) + JSON.stringify(s.vault);
  assert.ok(!snapshot.includes(FAKE_KEY), 'key value must appear nowhere in state/receipt/storage');
  assert.ok(!snapshot.includes('x'.repeat(40)), 'no key substring may survive the bridge');
});

test('SIM vault bridge: invalid format writes no presence record and the gate blocks', () => {
  const s = walkTo(core.createState({ auth: 'signed-in' }), 'lane');
  core.chooseLane(s, 'byok', 'openrouter');
  const r = core.simVaultBridge(s, 'openrouter', FAKE_KEY, '2026-11-27T03:00:00Z');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'bad_prefix');
  assert.equal(s.vault, null);
  assert.equal(s.keyPresent, false);
  assert.equal(core.next(s).reason, 'key_required');
  assert.equal(core.buildReceipt(s, '2026-11-27T03:01:00Z').vault, null);
});

test('skip after a bridged key clears the presence record and is recorded honestly', () => {
  const s = walkTo(core.createState({ auth: 'guest' }), 'lane');
  core.simVaultBridge(s, 'groq', FAKE_KEY, '2026-11-27T03:00:00Z');
  core.skipLaneToFree(s);
  assert.equal(s.vault, null);
  assert.equal(s.keyPresent, false);
  const r = core.buildReceipt(s, '2026-11-27T03:01:00Z');
  assert.equal(r.laneSkipped, true);
  assert.equal(r.vault, null);
  assert.equal(r.keyPresent, false);
  assert.ok(!JSON.stringify(r).includes(FAKE_KEY));
});

test('switching provider clears stale vault presence until the new key is bridged', () => {
  const s = walkTo(core.createState({ auth: 'signed-in' }), 'lane');
  core.simVaultBridge(s, 'groq', FAKE_KEY, '2026-11-27T03:00:00Z');
  core.chooseLane(s, 'byok', 'gemini');
  assert.equal(s.vault, null);
  assert.equal(s.keyPresent, false);
  assert.equal(core.next(s).reason, 'key_required');
  core.simVaultBridge(s, 'gemini', 'g'.repeat(30), '2026-11-27T03:02:00Z');
  assert.equal(s.vault.provider, 'gemini');
  assert.equal(core.next(s).ok, true);
});

const PASTE_SECRET = 'sk-or-' + 'z'.repeat(40);

function walkToAgent() {
  const s = walkTo(core.createState({ auth: 'guest' }), 'lane');
  core.skipLaneToFree(s); core.next(s); core.next(s);
  assert.equal(core.STEPS[s.step].id, 'agent');
  return s;
}

test('import preview: clean paste parses into a draft card labelled paste-SIM', () => {
  const s = walkToAgent();
  const r = core.previewImportPaste(s, [
    'Name: Field Bot',
    'Role: Research helper who digs up sources',
    'Instructions: Compare sources, cite them, and draft a memo',
    'Skills: research, writing'
  ].join('\n'), '2026-11-27T04:00:00Z');
  assert.equal(r.ok, true);
  assert.equal(s.agentMode, 'import');
  assert.equal(s.agentName, 'Field Bot');
  assert.equal(s.agentSource, 'paste-SIM');
  assert.equal(s.importPreview.source, 'paste-SIM');
  assert.equal(s.importPreview.label, 'SIM');
  assert.equal(s.importPreview.stripped, false);
  assert.match(s.importPreview.roleSummary, /Research helper/);
  assert.ok(s.importPreview.skillsSuggested.includes('research'));
  assert.ok(s.importPreview.skillsSuggested.includes('writing'));
  assert.equal(core.next(s).ok, true);
  const receipt = core.buildReceipt(s, '2026-11-27T04:01:00Z');
  assert.equal(receipt.agent.source, 'paste-SIM');
  assert.deepEqual(receipt.agent.importPreview.skillsSuggested, s.importPreview.skillsSuggested);
  assert.equal(receipt.agent.importPreview.name, 'Field Bot');
  assert.equal(receipt.agent.importPreview.stripped, false);
});

test('import preview: key-like strings are stripped with notice; values absent from state and receipt', () => {
  const s = walkToAgent();
  const r = core.previewImportPaste(s, [
    'Name: Field Bot',
    'Role: Research helper',
    'Instructions: Use api_key=' + PASTE_SECRET + ' and backup ' + FAKE_KEY + ' to dig up sources'
  ].join('\n'), '2026-11-27T04:00:00Z');
  assert.equal(r.ok, true);
  assert.equal(s.importPreview.stripped, true);
  assert.ok(s.importPreview.strippedCount >= 2);
  assert.match(s.importPreview.notice, /removed/);
  assert.match(s.importNotice, /never stored/);
  const snapshot = JSON.stringify(s) + JSON.stringify(core.buildReceipt(s, '2026-11-27T04:01:00Z')) +
    JSON.stringify(core.persistable(s, '2026-11-27T04:01:00Z'));
  assert.ok(!snapshot.includes(PASTE_SECRET), 'pasted secret must appear nowhere');
  assert.ok(!snapshot.includes(FAKE_KEY), 'pasted key must appear nowhere');
  assert.ok(!snapshot.includes('z'.repeat(40)), 'no secret substring may survive stripping');
  assert.ok(!snapshot.includes('x'.repeat(40)), 'no key substring may survive stripping');
  assert.equal(core.buildReceipt(s, '2026-11-27T04:01:00Z').agent.importPreview.stripped, true);
});

test('import preview: empty paste and credentials-only paste are refused and the gate blocks', () => {
  const s = walkToAgent();
  core.chooseAgentMode(s, 'import');
  const empty = core.previewImportPaste(s, '   \n  ', '2026-11-27T04:00:00Z');
  assert.equal(empty.ok, false);
  assert.equal(empty.error, 'empty_paste');
  assert.equal(s.importPreview, null);
  assert.equal(core.next(s).reason, 'import_preview_required');
  const credsOnly = core.previewImportPaste(s, FAKE_KEY, '2026-11-27T04:00:00Z');
  assert.equal(credsOnly.ok, false);
  assert.equal(credsOnly.error, 'credentials_only');
  assert.match(s.importNotice, /refused/);
  assert.equal(s.importPreview, null);
  assert.equal(core.next(s).reason, 'import_preview_required');
  assert.ok(!JSON.stringify(s).includes(FAKE_KEY));
});

test('forge path still works after an import preview, and the receipt carries no preview', () => {
  const s = walkToAgent();
  core.previewImportPaste(s, 'Name: Field Bot\nRole: Research helper', '2026-11-27T04:00:00Z');
  assert.ok(s.importPreview);
  core.chooseAgentMode(s, 'forge');
  assert.equal(s.importPreview, null);
  s.agentName = 'Scout';
  assert.equal(core.next(s).ok, true);
  const receipt = core.buildReceipt(s, '2026-11-27T04:01:00Z');
  assert.equal(receipt.agent.mode, 'forge');
  assert.equal(receipt.agent.importPreview, null);
  assert.equal(receipt.agent.source, '');
});
