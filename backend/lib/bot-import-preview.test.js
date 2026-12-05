// node backend/lib/bot-import-preview.test.js
const assert = require('assert');
const { buildImportPreview, buildImportReceipt, buildImportGains, containsKeyLooking, normalizeImportSource, resolveImportSource, VALID_SOURCES, OFFICE_URL, BYOK_DOOR, GAIN_DOORS, NEVER_TRANSFERS } = require('./bot-import-preview');
let pass = 0; const tests = []; const t = (name, fn) => tests.push([name, fn]);
const safeTools = new Set(['search_web', 'fetch_price', 'calculate']);
const engineTools = new Set(['search_web', 'calculate']);

t('Muse is a first-class import source', () => {
  assert.strictEqual(normalizeImportSource('muse'), 'muse');
  const p = buildImportPreview({ source: 'muse', name: 'Helper', persona: 'Help plainly.', tools: ['search_web'], safeTools, engineTools });
  assert.strictEqual(p.sourceLabel, 'Muse');
  assert(p.plain.some((line) => line.includes('You bring: your Muse bot')));
});

t('source enum is unified: claude + mcp valid, unknown rejected with valid list', () => {
  assert.deepStrictEqual(VALID_SOURCES, ['grok', 'muse', 'claude', 'openai', 'mcp', 'custom']);
  assert.strictEqual(resolveImportSource('Claude').source, 'claude');
  assert.strictEqual(resolveImportSource('mcp').ok, true);
  const bad = resolveImportSource('gemini');
  assert.strictEqual(bad.ok, false);
  assert.deepStrictEqual(bad.valid_sources, VALID_SOURCES);
  assert.strictEqual(resolveImportSource(undefined).source, 'custom');
  const p = buildImportPreview({ source: 'gemini', name: 'X', persona: 'p', tools: [], safeTools, engineTools });
  assert.strictEqual(p.ok, false);
});

t('granted and dropped tools carry plain reasons', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: ['search_web', 'trade_live', 'fetch_price', 'search_web'], safeTools, engineTools });
  assert.deepStrictEqual(p.tools.granted.map((x) => x.name), ['search_web']);
  assert(p.tools.dropped.some((x) => x.name === 'trade_live' && /safe import list/.test(x.reason)));
  assert(p.tools.dropped.some((x) => x.name === 'fetch_price' && /does not have that tool ready/.test(x.reason)));
  assert(p.tools.dropped.some((x) => x.name === 'search_web' && /Duplicate/.test(x.reason)));
  assert.deepStrictEqual(p.counts, { asked: 4, granted: 1, dropped: 3 });
});

t('non-string tool entries drop with a reason, never crash', () => {
  const p = buildImportPreview({ source: 'custom', name: 'Bot', persona: 'p', tools: [42, null, 'calculate'], safeTools, engineTools });
  assert.deepStrictEqual(p.tools.granted.map((x) => x.name), ['calculate']);
  assert.strictEqual(p.tools.dropped.length, 2);
  assert(p.tools.dropped.every((x) => /Not a tool name/.test(x.reason)));
});

t('granted tools cap at 20 with an over-limit reason', () => {
  const many = Array.from({ length: 25 }, (_, i) => 'tool_' + i);
  const p = buildImportPreview({ source: 'custom', name: 'Bot', persona: 'p', tools: many, safeTools: new Set(many), engineTools: new Set(many) });
  assert.strictEqual(p.tools.granted.length, 20);
  assert.strictEqual(p.tools.dropped.length, 5);
  assert(p.tools.dropped.every((x) => /Over the 20-tool/.test(x.reason)));
});

t('preview says draft, office value, and BYOK reconnect in plain words', () => {
  const p = buildImportPreview({ source: 'custom', name: 'Desk Bot', persona: '', tools: [], safeTools, engineTools });
  assert.strictEqual(p.status, 'draft');
  assert.strictEqual(p.previewOnly, true);
  assert.strictEqual(p.registered, false);
  assert(p.plain.some((line) => line.includes('office seat')));
  assert(p.plain.some((line) => line.includes('Keys do not move')));
  assert(p.warnings.some((line) => line.includes('No instructions pasted')));
  assert(p.bring.length >= 3 && p.shaddaiAdds.length >= 3);
});

t('office landing uses ?view=office, never the dead #office hash', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: [], safeTools, engineTools });
  assert.strictEqual(p.lives.office, '/dashboard?view=office');
  assert.strictEqual(OFFICE_URL, '/dashboard?view=office');
  const r = buildImportReceipt({ preview: p, bot: { id: 'b1', name: 'Scout' }, usableTools: [], operative: null, keyIgnored: false });
  assert.strictEqual(r.office, '/dashboard?view=office');
});

t('BYOK reconnect points at the per-user vault door, keys never transfer', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: [], safeTools, engineTools, keyProvided: true });
  assert.strictEqual(p.byok.keyTransfers, false);
  assert.strictEqual(p.byok.keyProvidedIgnored, true);
  assert.strictEqual(p.byok.reconnectDoor, 'POST /api/vault/key');
  assert.strictEqual(BYOK_DOOR, 'POST /api/vault/key');
  assert(p.warnings.some((w) => /Keys do not transfer/.test(w)));
  assert(!JSON.stringify(p).includes('/api/keys/set'));
});

t('persona over the cap blocks import-readiness with a trim warning', () => {
  const p = buildImportPreview({ source: 'claude', name: 'Long', persona: 'x'.repeat(501), tools: [], safeTools, engineTools, personaCap: 500 });
  assert.strictEqual(p.ok, false);
  assert.strictEqual(p.personaOverCap, true);
  assert(p.warnings.some((w) => /import limit is 500/.test(w)));
  const ok = buildImportPreview({ source: 'claude', name: 'Long', persona: 'x'.repeat(500), tools: [], safeTools, engineTools, personaCap: 500 });
  assert.strictEqual(ok.ok, true);
});

t('key-looking paste is detected without storing anything', () => {
  assert.strictEqual(containsKeyLooking('use sk-1234567890abcdef'), true);
  assert.strictEqual(containsKeyLooking('plain instructions'), false);
  const p = buildImportPreview({ source: 'grok', name: 'Bot', persona: 'key is xai-1234567890abcdef', tools: [], safeTools, engineTools });
  assert.strictEqual(p.ok, false);
});

t('receipt separates granted tools from dropped tools', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: ['search_web', 'trade_live'], safeTools, engineTools });
  const r = buildImportReceipt({ preview: p, bot: { id: 'bot1', name: 'Scout' }, usableTools: ['search_web'], operative: { id: 'op1' }, keyIgnored: true });
  assert.deepStrictEqual(r.grantedTools, ['search_web']);
  assert(r.droppedTools.some((x) => x.name === 'trade_live'));
  assert.strictEqual(r.keyIgnored, true);
  assert.strictEqual(r.byok.keyTransfers, false);
  assert(r.plain.some((line) => line.includes('Keys did not transfer')));
});

t('receipt moves granted-but-unregistered tools to dropped with a reason', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: ['search_web', 'calculate'], safeTools, engineTools });
  const r = buildImportReceipt({ preview: p, bot: { id: 'bot1', name: 'Scout' }, usableTools: ['search_web'], operative: null, keyIgnored: false });
  assert.deepStrictEqual(r.grantedTools, ['search_web']);
  assert(r.droppedTools.some((x) => x.name === 'calculate' && /did not register/.test(x.reason)));
  assert.strictEqual(r.operativeLinked, false);
});

t('gains show workflows, Atheneum/Bazaar, prompts, Voice Lab, PayBox, and cost', () => {
  const p = buildImportPreview({ source: 'muse', name: 'Helper', persona: 'Help plainly.', tools: ['search_web'], safeTools, engineTools });
  assert.strictEqual(p.gains.workflows.door, '/dashboard?view=workflows');
  assert.strictEqual(p.gains.skills.atheneumSkills, '/api/school/skills');
  assert.strictEqual(p.gains.skills.skillsMarket, '/api/skills/market');
  assert.strictEqual(p.gains.prompts.door, '/dashboard?view=prompts');
  assert.strictEqual(p.gains.voiceLab.door, '/dashboard?view=voice');
  assert.strictEqual(p.gains.cost.importDraftSparks, 0);
  assert.strictEqual(p.gains.cost.failedPaidCallsNetSparks, 0);
  assert(p.plain.some((line) => /workflows\/N8N/.test(line) && /Atheneum\/Bazaar/.test(line) && /Voice Lab/.test(line)));
  assert.strictEqual(GAIN_DOORS.walletView, '/dashboard?view=wallet');
});

t('tiers stay honest and safety refusals never transfer', () => {
  const g = buildImportGains({ sourceLabel: 'Muse', grantedNames: ['search_web'], dropped: [] });
  assert.strictEqual(g.tiers.settledCap, false);
  assert(/not settled/.test(g.tiers.note));
  assert.deepStrictEqual(NEVER_TRANSFERS, ['trading', 'signing', 'custody', 'moving money']);
  assert(/approval stays in the user PayBox/i.test(g.paybox.note));
  assert(/who it is/.test(g.improvementProof.task) === false);
  assert(/quote cost/.test(g.improvementProof.task) && /receipt/.test(g.improvementProof.task));
});

t('receipt carries gains and next steps for workflows, skills, prompts, voice, PayBox', () => {
  const p = buildImportPreview({ source: 'grok', name: 'Scout', persona: 'Scan.', tools: ['search_web'], safeTools, engineTools });
  const r = buildImportReceipt({ preview: p, bot: { id: 'bot1', name: 'Scout' }, usableTools: ['search_web'], operative: { id: 'op1' }, keyIgnored: false });
  assert(r.gains.shaddaiAdds.some((x) => /Workflows and N8N/.test(x)));
  assert(r.nextSteps.some((x) => /Atheneum/.test(x) && /Bazaar/.test(x)));
  assert(r.nextSteps.some((x) => /Voice Lab/.test(x)));
  assert(r.nextSteps.some((x) => /PayBox/.test(x)));
  assert(r.plain.some((line) => /who it is stayed/.test(line)));
});

for (const [name, fn] of tests) { try { fn(); pass++; console.log('  ok ', name); } catch (e) { console.log('  FAIL', name, '\n      ', e.message); process.exitCode = 1; } }
console.log(`bot-import-preview: ${pass} passed, ${tests.length - pass} failed`);
