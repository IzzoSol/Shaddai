'use strict';
/* tools/tests/design-tokens.test.cjs — design-token contract for public/sh-ui.css.
   Run: node tools/tests/design-tokens.test.cjs
   Pins the Phase 1 token values (spacing, radius, dock, tap target — as
   introduced in PR #19) plus the type / motion / color tokens from the
   2026-12-07 spec, and asserts the file is tokens ONLY: a single top-level
   :root block plus exactly one @media (prefers-reduced-motion: reduce)
   block that redefines only the three motion durations to 0ms. No component
   selectors, no @import, no !important, no CDN/font hotlink.
   Also proves WCAG AA 4.5:1 contrast for every text/background pair. */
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

/* --- Phase 1 tokens (PR #19, kept verbatim) --- */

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

/* --- Type tokens (spec 2026-12-07) --- */

test('font family: Inter first, system fallbacks, no hotlink', () => {
  const block = rootBlock();
  const v = tokenValue(block, '--font-sans');
  assert.ok(/^'Inter',/.test(v), '--font-sans starts with Inter, got: ' + v);
  assert.ok(v.includes('system-ui'), 'system-ui fallback present');
  assert.ok(!/https?:\/\//.test(v), 'no URL in font stack');
  assert.ok(!css.includes('@font-face'), 'no @font-face (vendoring is a follow-up)');
});

test('type sizes: 12/14/16/20/24/32', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--text-xs'), '12px');
  assert.strictEqual(tokenValue(block, '--text-sm'), '14px');
  assert.strictEqual(tokenValue(block, '--text-base'), '16px');
  assert.strictEqual(tokenValue(block, '--text-lg'), '20px');
  assert.strictEqual(tokenValue(block, '--text-xl'), '24px');
  assert.strictEqual(tokenValue(block, '--text-2xl'), '32px');
});

test('type weights: 400/600/700', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--font-regular'), '400');
  assert.strictEqual(tokenValue(block, '--font-semibold'), '600');
  assert.strictEqual(tokenValue(block, '--font-bold'), '700');
});

test('line heights: body 1.5, headings 1.2', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--leading-body'), '1.5');
  assert.strictEqual(tokenValue(block, '--leading-heading'), '1.2');
});

/* --- Motion tokens (spec 2026-12-07) --- */

test('motion durations: 120/200/320ms, standard easing', () => {
  const block = rootBlock();
  assert.strictEqual(tokenValue(block, '--motion-fast'), '120ms');
  assert.strictEqual(tokenValue(block, '--motion-base'), '200ms');
  assert.strictEqual(tokenValue(block, '--motion-slow'), '320ms');
  assert.strictEqual(tokenValue(block, '--ease-standard'), 'cubic-bezier(0.2, 0, 0, 1)');
});

test('reduced motion: durations collapse to 0ms', () => {
  const m = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\}\s*\}/);
  assert.ok(m, '@media (prefers-reduced-motion: reduce) block present');
  const inner = m[1];
  assert.ok(/:root\s*\{/.test(inner), ':root inside reduced-motion block');
  assert.strictEqual(tokenValue(inner, '--motion-fast'), '0ms');
  assert.strictEqual(tokenValue(inner, '--motion-base'), '0ms');
  assert.strictEqual(tokenValue(inner, '--motion-slow'), '0ms');
  const tokens = inner.match(/--[a-z0-9-]+(?=\s*:)/g) || [];
  assert.strictEqual(tokens.length, 3, 'reduced-motion block redefines only the 3 durations, got: ' + tokens.join(', '));
});

/* --- Color tokens (spec 2026-12-07) --- */

test('color tokens present', () => {
  const block = rootBlock();
  for (const name of ['--bg', '--surface', '--surface-2', '--text', '--text-muted', '--accent', '--danger']) {
    const v = tokenValue(block, name);
    assert.ok(/^#[0-9a-f]{6}$/.test(v), name + ' is a 6-digit hex color, got: ' + v);
  }
});

/* WCAG 2.x relative luminance + contrast ratio (sRGB). */
function luminance(hex) {
  const rgb = hex.slice(1).match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('contrast: every text/background pair >= 4.5:1 (WCAG AA)', () => {
  const block = rootBlock();
  const v = (n) => tokenValue(block, n);
  const pairs = [
    ['--text', '--bg'], ['--text', '--surface'], ['--text', '--surface-2'],
    ['--text-muted', '--bg'], ['--text-muted', '--surface'], ['--text-muted', '--surface-2'],
    ['--accent', '--bg'], ['--accent', '--surface'],
    ['--danger', '--bg'], ['--danger', '--surface'],
  ];
  for (const [fg, bg] of pairs) {
    const r = contrast(v(fg), v(bg));
    assert.ok(r >= 4.5, fg + ' on ' + bg + ' is ' + r.toFixed(2) + ':1, below 4.5:1');
    console.log('    ' + fg + ' on ' + bg + ': ' + r.toFixed(2) + ':1');
  }
});

/* --- Shape --- */

test('exactly 35 tokens in top-level :root, no extras', () => {
  const block = rootBlock();
  const tokens = block.match(/--[a-z0-9-]+(?=\s*:)/g) || [];
  assert.strictEqual(tokens.length, 35, 'token count is 35, got ' + tokens.length + ': ' + tokens.join(', '));
});

test('tokens only: one top-level :root + one reduced-motion block, no component styles', () => {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.strictEqual((stripped.match(/:root/g) || []).length, 2, 'two :root (top-level + reduced-motion)');
  assert.strictEqual((stripped.match(/@media/g) || []).length, 1, 'one @media');
  assert.ok(stripped.includes('@media (prefers-reduced-motion: reduce)'), 'the @media is the reduced-motion one');
  assert.ok(!stripped.includes('@import'), 'no @import');
  assert.ok(!stripped.includes('!important'), 'no !important');
  assert.ok(!stripped.includes('url('), 'no url() — no CDN hotlink');
  assert.ok(!/\.[a-zA-Z][\w-]*\s*\{/.test(stripped), 'no class selectors');
  assert.ok(!/#[a-zA-Z][\w-]*\s*\{/.test(stripped), 'no id selectors');
});

console.log(`design-tokens: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
