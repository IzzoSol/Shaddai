'use strict';
/* tools/tests/design-tokens.test.cjs — design-token contract for public/sh-ui.css.
   Run: node tools/tests/design-tokens.test.cjs
   Pins the Phase 1 token values (spacing, radius, dock, tap target) and
   asserts the file is tokens ONLY: a single :root block, no component
   selectors, no @media, no @import. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const css = fs.readFileSync(path.join(ROOT, 'public/sh-ui.css'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); }
}

function rootBlock() {
  const m = css.match(/:root\s*\{([\s\S]*?)\}/);
  assert.ok(m, ':root block present');
  return m[1];
}

function tokenValue(block, name) {
  const m = block.match(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:\\s*([^;]+);'));
  assert.ok(m, name + ' defined');
  return m[1].trim();
}

test('spacing scale: 4/8/12/16/24/32', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--space-4'), '4px');
  assert.strictEqual(tokenValue(block, '--space-8'), '8px');
  assert.strictEqual(tokenValue(block, '--space-12'), '12px');
  assert.strictEqual(tokenValue(block, '--space-16'), '16px');
  assert.strictEqual(tokenValue(block, '--space-24'), '24px');
  assert.strictEqual(tokenValue(block, '--space-32'), '32px');
});

test('radius scale: 8/12/999', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--radius-sm'), '8px');
  assert.strictEqual(tokenValue(block, '--radius-md'), '12px');
  assert.strictEqual(tokenValue(block, '--radius-full'), '999px');
});

test('dock: height 72px, z-index 40', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--dock-h'), '72px');
  assert.strictEqual(tokenValue(block, '--z-dock'), '40');
});

test('minimum tap target: 44px', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--tap-target-min'), '44px');
});

test('exactly 12 tokens, no extras', () => {
  const block = rootBlock();
  const tokens = block.match(/--[a-z0-9-]+(?=\s*:)/g) || [];
  assert.strictEqual(tokens.length, 12, 'token count is 12, got ' + tokens.length + ': ' + tokens.join(', '));
});

test('tokens only: single :root rule, no component styles', () => {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.strictEqual((stripped.match(/:root/g) || []).length, 1, 'one :root');
  assert.strictEqual((stripped.match(/\{/g) || []).length, 1, 'one rule block');
  assert.ok(!stripped.includes('@media'), 'no @media');
  assert.ok(!stripped.includes('@import'), 'no @import');
  assert.ok(!stripped.includes('!important'), 'no !important');
  assert.ok(!/\.[a-zA-Z][\w-]*\s*\{/.test(stripped), 'no class selectors');
  assert.ok(!/#[a-zA-Z][\w-]*\s*\{/.test(stripped), 'no id selectors');
});

console.log(`design-tokens: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
