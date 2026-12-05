'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createProgressStore, PARTS } = require('./athenaeum-routes');
const market = require('./lib/marketplace-security');
const paybox = require('./lib/paybox-settle');

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atheneum-progress-'));
  return createProgressStore(path.join(dir, 'progress.json'));
}

test('Atheneum completion receipt waits for prerequisites and is idempotent', () => {
  const store = tempStore();
  const base = { id: 'base-skill', version: '1.0.0', hash: 'basehash', requires: [] };
  const advanced = { id: 'advanced-skill', version: '1.0.0', hash: 'advhash', requires: ['base-skill'] };

  let progress = {};
  for (let i = 0; i < PARTS.length; i++) progress = store.setPart('alice', advanced, i, true);
  assert.equal(progress['advanced-skill'].completed, false);
  assert.deepEqual(progress['advanced-skill'].completionBlockedBy, ['base-skill']);
  assert.equal(progress['advanced-skill'].receipt, undefined);

  for (let i = 0; i < PARTS.length; i++) progress = store.setPart('alice', base, i, true);
  assert.equal(progress['base-skill'].completed, true);
  assert.ok(progress['base-skill'].receipt.id.startsWith('ath_'));

  progress = store.setPart('alice', advanced, 0, true);
  assert.equal(progress['advanced-skill'].completed, true);
  const receiptId = progress['advanced-skill'].receipt.id;
  progress = store.setPart('alice', advanced, 0, true);
  assert.equal(progress['advanced-skill'].receipt.id, receiptId);

  progress = store.setPart('alice', advanced, 0, false);
  assert.equal(progress['advanced-skill'].completed, false);
  assert.equal(progress['advanced-skill'].receipt, undefined);
});

test('Bazaar PIKADON audit requires and binds exact skillId for skill listings', () => {
  const missing = market.auditListing({ id: 'bz_1', seller: 'alice', name: 'Skill', kind: 'skill', price: 10, status: 'live', at: 1 });
  assert.equal(missing.ok, false);
  assert.ok(missing.blockers.includes('MISSING_SKILL_ID'));

  const sealed = market.sealListing({ id: 'bz_2', seller: 'alice', name: 'Tool Protocol', kind: 'skill', skillId: 'tool-protocol', price: 10, status: 'live', at: 1 });
  assert.equal(sealed.pikadonAudit.verdict, 'PASS');
  assert.equal(market.verifyListing(sealed).ok, true);

  const changed = Object.assign({}, sealed, { skillId: 'secrets-hygiene' });
  assert.equal(market.verifyListing(changed).ok, false);
  assert.ok(market.verifyListing(changed).blockers.includes('LISTING_HASH_MISMATCH'));
});

test('PayBox skill pricing is exact-record only', () => {
  assert.equal(paybox.resolveSkill({ id: 'recipe-only', agent: 'NEXUS' }), null);
  assert.equal(paybox.resolveSkill({ id: 'tuition-only', agent: 'NEXUS', price_sparks: 20 }), null);
  const priced = paybox.resolveSkill({ id: 'priced-skill', agent: 'nexus', price_credits: 12, tier: 'spark' });
  assert.equal(priced.priceCredits, 12);
  assert.equal(priced.sellerAgent, 'NEXUS');
  assert.equal(priced.priceSource, 'skill_record');
});

test('Skills market catalog labels unpriced learnable skills and receipt run counts', () => {
  const router = require('./skills-market-routes');
  const catalog = router._buildCatalog('tool protocol');
  const academy = catalog.find((s) => s.id === 'tool-protocol');
  assert.ok(academy, 'academy skill present');
  assert.equal(academy.learnable, true);
  assert.equal(academy.price_sparks, 20);
  assert.equal(academy.price_credits, null);
  assert.equal(academy.sellable, false);
  assert.equal(academy.run_count_source, 'paybox_receipts');

  const recipe = router._findCatalogItem('sol-token-deep-dive');
  assert.ok(recipe, 'recipe skill present');
  assert.equal(recipe.price_credits, null);
  assert.equal(recipe.sellable, false);
  assert.equal(recipe.run_count_source, 'paybox_receipts');
});

test('Forged agent skill gate allows exact connected skills only', async () => {
  const ae = require('./agent-engine');
  const recipeId = ae.skillIndex.listRecipes()[0].id;
  assert.equal(ae._skillGateBlock('run_skill', { skill: recipeId }, [recipeId]), null);
  assert.match(ae._skillGateBlock('run_skill', { skill: 'not-connected-skill' }, [recipeId]), /not connected/);
  assert.match(ae._skillGateBlock('run_skill', { skill: recipeId + ' please' }, [recipeId]), /not connected/);

  const results = await ae._extractAndRunTools('[TOOL:run_skill:{"skill":"not-connected-skill"}]', 'SHADDAI', null, [recipeId]);
  assert.equal(results.length, 1);
  assert.match(results[0].result, /not connected/);
});
