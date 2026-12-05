'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ath = fs.readFileSync(path.join(__dirname, 'shd-athenaeum.js'), 'utf8');
const shop = fs.readFileSync(path.join(__dirname, 'shop.html'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

test('Atheneum easy path is plain and complete', () => {
  for (const phrase of ['Pick a skill', 'See the parts', 'Finish the parts', 'Get the receipt', 'Connect it to your agent', 'You get:', 'Where it lives:', 'Cost:', 'Result:', 'Details']) {
    assert.ok(ath.includes(phrase), phrase);
  }
  assert.ok(index.includes('Learn a skill in plain steps'));
});

test('Marketplace easy path shows exact price, receipt, refund, split, and PIKADON gate', () => {
  for (const phrase of ['Find a skill', 'See the exact price', 'Buy or run it', 'Get the receipt', 'Nothing is charged until you confirm', 'Failed paid runs refund to net 0', 'creator keeps 95%', 'PIKADON checks it first', 'Publish skill']) {
    assert.ok(shop.includes(phrase), phrase);
  }
  assert.ok(shop.includes('/api/bazaar/list-item'));
  assert.ok(shop.includes('expectedPriceCredits'));
});

test('Easy UI surfaces do not invent ratings or rarity prices', () => {
  assert.equal(shop.includes('stars:'), false);
  assert.equal(shop.includes('revs:'), false);
  assert.equal(ath.includes('rating'), false);
});
