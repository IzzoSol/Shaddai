// node backend/lib/agent-forge-skills.test.js
// Hermetic: pure helpers only (validate / resolveSelectedSkills /
// applySkillTierGate / listKits shape). forgeAgent itself writes stores and
// is covered by agent-forge-world-link.test.js with stubs.
'use strict';
const assert = require('assert');
const forge = require('./agent-forge');

let pass = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok ', name); }
  catch (e) { console.log('  FAIL', name, '\n      ', e.message); process.exitCode = 1; }
}

const have = forge.availableSkills();
const base = { name: 'Atlas', role: 'Coin analyst', kits: ['research'] };

t('validate requires a purpose (job title)', () => {
  assert(forge.validate({ name: 'Atlas', kits: ['research'] }).some((e) => /purpose/.test(e)));
  assert.strictEqual(forge.validate(base).length, 0);
});

t('validate rejects skills outside the selected kits', () => {
  const errs = forge.validate({ ...base, skills: ['crypto-trading'] });
  assert(errs.some((e) => /not in the selected kits/.test(e)));
});

t('validate rejects an empty explicit skill selection', () => {
  assert(forge.validate({ ...base, skills: [] }).some((e) => /at least one skill/.test(e)));
});

t('legacy selection (no skills field) grants the full available kit', () => {
  const r = forge.resolveSelectedSkills(['research'], undefined, have);
  assert(r.ok && r.selection === 'kit-default');
  assert.deepStrictEqual(r.skills, forge.JOB_KITS.research.skills.filter((s) => have[s]));
});

t('explicit selection grants exactly the picked skills, kit order', () => {
  const r = forge.resolveSelectedSkills(['research'], ['strategic-planning', 'research'], have);
  assert(r.ok && r.selection === 'custom');
  assert.deepStrictEqual(r.skills, ['research', 'strategic-planning'].filter((s) => have[s]));
});

t('explicit selection outside the kits fails closed', () => {
  const r = forge.resolveSelectedSkills(['research'], ['crypto-trading'], have);
  assert(!r.ok);
});

t('tier mapping is undecided: empty map locks nothing, for any tier', () => {
  assert.strictEqual(Object.keys(forge.FORGE_SKILL_TIERS).length, 0);
  for (const tier of ['free', 'build', 'builder', 'pro', 'bogus', undefined]) {
    const g = forge.applySkillTierGate(['research', 'crypto-trading'], tier);
    assert.deepStrictEqual(g.locked, []);
    assert.strictEqual(g.granted.length, 2);
  }
});

t('tier gate mechanism: fixture mapping locks below-tier skills, names unlock tier', () => {
  const fixture = { 'crypto-trading': 'builder' };
  const free = forge.applySkillTierGate(['research', 'crypto-trading'], 'free', fixture);
  assert.deepStrictEqual(free.granted, ['research']);
  assert.deepStrictEqual(free.locked, [{ skill: 'crypto-trading', minTier: 'builder' }]);
  const paid = forge.applySkillTierGate(['crypto-trading'], 'builder', fixture);
  assert.deepStrictEqual(paid.granted, ['crypto-trading']);
  const pro = forge.applySkillTierGate(['crypto-trading'], 'pro', fixture);
  assert.deepStrictEqual(pro.granted, ['crypto-trading']);
});

t('tier gate fails closed on unknown entitled tier and unknown min tier', () => {
  const fixture = { research: 'builder', editor: 'platinum' };
  const g = forge.applySkillTierGate(['research', 'editor'], 'bogus-tier', fixture);
  assert.strictEqual(g.granted.length, 0);
  assert.strictEqual(g.locked.length, 2);
  assert.strictEqual(forge.resolveTier('bogus-tier'), 'free');
  assert.strictEqual(forge.resolveTier('elite'), 'elite');
  assert.strictEqual(forge.tierRank('elite'), forge.tierRank('pro'));
});

t('listKits exposes per-skill detail, nothing locked while mapping is empty', () => {
  const kits = forge.listKits('free');
  assert.strictEqual(kits.length, Object.keys(forge.JOB_KITS).length);
  for (const k of kits) {
    assert.strictEqual(k.skillDetails.length, k.skills.length);
    for (const s of k.skillDetails) {
      assert.strictEqual(s.locked, false);
      assert.strictEqual(s.minTier, null);
      assert(typeof s.desc === 'string' && s.desc.length > 0);
    }
  }
});

t('persona markdown lists the exact granted skills', () => {
  const md = forge.personaMarkdown({ name: 'Atlas', role: 'Coin analyst', kits: ['research'], skills: ['research'], owner: 'u1' });
  assert(md.includes('Skills granted: research.'));
});

console.log(`agent-forge-skills: ${pass} passed, ${process.exitCode ? 'failures above' : '0 failed'}`);
