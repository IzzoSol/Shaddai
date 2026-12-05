// node backend/lib/agent-forge-hardening.test.js
// Top-tier Forge hardening (2026-11-30): server-side validation of every
// field, typed errors, idempotent double-submit, per-owner name uniqueness,
// atomic failure (no partial agent), server-side quote + receipt, audit
// trail, and route status mapping. Hermetic: forge data dir is a temp dir.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-forge-hard-'));
process.env.SHADDAI_FORGE_DATA_DIR = TMP;
process.env.SHADDAI_OPERATIVES_FILE = path.join(TMP, 'ops.json');
const forge = require('./agent-forge');

let pass = 0; const tests = [];
const t = (name, fn) => tests.push([name, fn]);
const base = { name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], owner: 'u1', body: 'glow-orb', tags: ['markets'] };

t('validate rejects unknown traits instead of silently dropping them', () => {
  assert(forge.validate({ ...base, traits: ['precise', 'telepathic'] }).some((e) => /unknown trait: telepathic/.test(e)));
  assert.strictEqual(forge.validate({ ...base, traits: ['precise'] }).length, 0);
});

t('validate bounds sentence, persona and wallet caps in plain words', () => {
  assert(forge.validate({ ...base, sentence: 'x'.repeat(281) }).some((e) => /sentence must be 280/.test(e)));
  assert(forge.validate({ ...base, personaMode: 'custom', persona: 'x'.repeat(8001) }).some((e) => /persona must be 8000/.test(e)));
  assert(forge.validate({ ...base, wallet: { budget_daily: -1 } }).some((e) => /budget_daily must be a number of 0 or more/.test(e)));
  assert(forge.validate({ ...base, wallet: { budget_per_tx: 'lots' } }).some((e) => /budget_per_tx/.test(e)));
  assert.strictEqual(forge.validate({ ...base, wallet: { budget_daily: 0.05 } }).length, 0);
});

t('validate rejects malformed idempotency keys', () => {
  assert(forge.validate({ ...base, idempotencyKey: 'short' }).some((e) => /idempotencyKey/.test(e)));
  assert(forge.validate({ ...base, idempotencyKey: 'bad key!' }).some((e) => /idempotencyKey/.test(e)));
  assert.strictEqual(forge.validate({ ...base, idempotencyKey: 'forge-abc12345' }).length, 0);
});

t('quote is server-side, fixed, and matches the UI table', () => {
  const q = forge.quoteForge({ kits: ['trade'] });
  assert.strictEqual(q.forgeSparks, 0);
  assert.strictEqual(q.draftSparks, 0);
  assert.strictEqual(q.byokSparks, 0);
  assert.strictEqual(q.sparkValueUsd, 1);
  assert.strictEqual(q.needsWallet, true);
  assert.strictEqual(forge.quoteForge({ kits: ['research'] }).needsWallet, false);
});

t('forge succeeds with a receipt carrying exact skills, body and 0-Spark quote', () => {
  const r = forge.forgeAgent({ ...base, idempotencyKey: 'forge-key-atlas-1' });
  assert(r.ok, JSON.stringify(r));
  assert.strictEqual(r.receipt.agentId, r.agent.id);
  assert.deepStrictEqual(r.receipt.skills, ['research']);
  assert.strictEqual(r.receipt.body, 'glow-orb');
  assert.strictEqual(r.receipt.chargedSparks, 0);
  assert.strictEqual(r.receipt.quote.sparkValueUsd, 1);
  assert.strictEqual(r.receipt.deduped, false);
  assert.strictEqual(r.receipt.auditLogged, true);
});

t('double-submit with the same idempotency key creates one agent, not two', () => {
  const again = forge.forgeAgent({ ...base, idempotencyKey: 'forge-key-atlas-1' });
  assert(again.ok && again.deduped === true);
  assert.strictEqual(again.receipt.deduped, true);
  assert.strictEqual(forge.listByOwner('u1').filter((a) => a.name === 'Atlas').length, 1);
});

t('same name with a new key is a typed name_taken refusal', () => {
  const r = forge.forgeAgent({ ...base, idempotencyKey: 'forge-key-atlas-2' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'name_taken');
  assert(/already have an agent named "Atlas"/.test(r.error));
  assert.strictEqual(forge.listByOwner('u1').filter((a) => a.name === 'Atlas').length, 1);
});

t('another owner may still use the same name', () => {
  const r = forge.forgeAgent({ ...base, owner: 'u2' });
  assert(r.ok, JSON.stringify(r));
});

t('validation failures are typed and create nothing', () => {
  const before = forge.listByOwner('u1').length;
  const r = forge.forgeAgent({ ...base, name: 'Bad Name!', skills: ['research'] });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'validation');
  assert.strictEqual(forge.listByOwner('u1').length, before);
});

t('unknown skills are rejected typed, never silently dropped', () => {
  // Kit membership is static, so validate() refuses it first (typed
  // validation with the skill named); catalogue availability is the
  // invalid_skills layer in resolveSelectedSkills.
  const r = forge.forgeAgent({ ...base, name: 'Nova', skills: ['crypto-trading'] });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'validation');
  assert(r.details.some((d) => /skill not in the selected kits: crypto-trading/.test(d)));
  assert(!forge.listByOwner('u1').some((a) => a.name === 'Nova'));
});

t('wallet collision refuses before writes: no persona, no registry entry', () => {
  const ok = forge.forgeAgent({ name: 'Trader', role: 'Trader', kits: ['trade'], skills: ['market-pulse'], owner: 'u1' });
  assert(ok.ok, JSON.stringify(ok));
  const personasBefore = fs.readdirSync(path.join(TMP, 'agents', 'custom')).length;
  const r = forge.forgeAgent({ name: 'trader', role: 'Trader', kits: ['trade'], skills: ['market-pulse'], owner: 'u3' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'name_taken');
  assert.strictEqual(fs.readdirSync(path.join(TMP, 'agents', 'custom')).length, personasBefore);
  assert.strictEqual(forge.listByOwner('u3').length, 0);
});

t('audit trail records created, deduped and rejected outcomes with cost', () => {
  const lines = fs.readFileSync(path.join(TMP, 'forge-events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const types = lines.map((l) => l.type);
  assert(types.includes('forge.created') && types.includes('forge.deduped') && types.includes('forge.rejected'));
  const created = lines.find((l) => l.type === 'forge.created');
  assert.deepStrictEqual(created.skills, ['research']);
  assert.strictEqual(created.chargedSparks, 0);
  assert(!JSON.stringify(lines).includes('persona'), 'audit never logs persona text');
});

/* ── routes: status mapping, receipt, malformed JSON ───────────────────── */
function stub(file, exp) { const k = require.resolve(file); require.cache[k] = { id: k, filename: k, loaded: true, exports: exp }; }
stub(path.join(__dirname, '..', 'auth-guard.js'), { softAuth: (req, _res, next) => { const u = req.headers['x-test-user']; req.userId = u || 'local'; req.isAuthenticated = !!u; next(); } });
const express = require('express');
const app = express();
app.use('/api/agent-forge', require('./agent-forge-routes'));
let baseUrl, server;
async function call(method, p, body, user, raw) {
  const h = { 'Content-Type': 'application/json' }; if (user) h['x-test-user'] = user;
  const r = await fetch(baseUrl + p, { method, headers: h, body: raw !== undefined ? raw : (body ? JSON.stringify(body) : undefined) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

t('route returns receipt + quote and dedupes a retried POST', async () => {
  const body = { name: 'RouteBot', role: 'Helper', kits: ['research'], skills: ['research'], idempotencyKey: 'route-key-0001' };
  const first = await call('POST', '/api/agent-forge', body, 'ru1');
  assert.strictEqual(first.status, 200, JSON.stringify(first.json));
  assert.strictEqual(first.json.receipt.chargedSparks, 0);
  assert.deepStrictEqual(first.json.receipt.skills, ['research']);
  const retry = await call('POST', '/api/agent-forge', body, 'ru1');
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(retry.json.deduped, true);
  assert.strictEqual(retry.json.agent.id, first.json.agent.id);
});

t('route maps name_taken to 409 and validation to 400', async () => {
  const taken = await call('POST', '/api/agent-forge', { name: 'RouteBot', role: 'Helper', kits: ['research'], skills: ['research'], idempotencyKey: 'route-key-0002' }, 'ru1');
  assert.strictEqual(taken.status, 409);
  assert.strictEqual(taken.json.code, 'name_taken');
  const bad = await call('POST', '/api/agent-forge', { name: 'X', kits: ['research'], skills: ['research'] }, 'ru1');
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.code, 'validation');
});

t('route answers malformed JSON with a plain typed error', async () => {
  const r = await call('POST', '/api/agent-forge', null, 'ru1', '{not json');
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.json.code, 'validation');
  assert(/not valid/.test(r.json.error));
});

t('route hands skill learning to the Atheneum/Bazaar and lists the PayBox wallet', async () => {
  const r = await call('POST', '/api/agent-forge', { name: 'HandoffBot', role: 'Helper', kits: ['research'], skills: ['research'], idempotencyKey: 'route-key-handoff-1' }, 'ru2');
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.next.learn.atheneumSkills, '/api/school/skills');
  assert.strictEqual(r.json.next.learn.atheneumProgress, '/api/school/progress');
  assert.strictEqual(r.json.next.learn.skillsMarket, '/api/skills/market');
  assert(/Atheneum/.test(r.json.next.learn.note) && /Bazaar/.test(r.json.next.learn.note));
  assert.strictEqual(r.json.agent.payboxCodename, 'HANDOFFBOT');
  assert(/\/api\/paybox\/agent-wallets\?agents=HANDOFFBOT/.test(r.json.next.paybox));
  assert.deepStrictEqual(r.json.receipt.skills, ['research']);
});

t('kits response carries the server-side quote', async () => {
  const r = await call('GET', '/api/agent-forge/kits', null, 'ru1');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.quote.forgeSparks, 0);
  assert.strictEqual(r.json.quote.sparkValueUsd, 1);
});

(async () => {
  server = app.listen(0); baseUrl = 'http://127.0.0.1:' + server.address().port;
  for (const [name, fn] of tests) { try { await fn(); pass++; console.log('  ok ', name); } catch (e) { console.log('  FAIL', name, '\n      ', e.message); process.exitCode = 1; } }
  server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`agent-forge-hardening: ${pass} passed, ${tests.length - pass} failed`);
})();
