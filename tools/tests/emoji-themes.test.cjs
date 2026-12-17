'use strict';
/* tools/tests/emoji-themes.test.cjs — organized themes + reference set.
   Run: node tools/tests/emoji-themes.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const ref = require(path.join(ROOT, 'public/js/sh-emoji-reference-set.js'));
const themes = require(path.join(ROOT, 'public/js/sh-themes.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); }
}

test('reference scope is the 59 top/main destinations', () => {
  assert.strictEqual(ref.SCOPE.length, 59);
  assert.strictEqual(new Set(ref.SCOPE).size, 59);
});

test('reference + neon assets exist for every destination (59 + 59)', () => {
  for (const v of ['R', 'N']) {
    for (const d of ref.SCOPE) {
      const a = ref.assetFor(v, d);
      assert.ok(a && fs.existsSync(path.join(ROOT, 'public', a)), v + ' ' + d);
    }
  }
});

test('themes map to style + matching emoji set', () => {
  assert.deepStrictEqual(
    Object.fromEntries(Object.entries(themes.THEMES).map(([k, v]) => [k, [v.style, v.set]])),
    { classic: ['classic', 'C'], shaddai: ['neon2', 'B'], neon: ['neon', 'N'] });
});

test('theme + reference JS never touch the left sidebar', () => {
  for (const f of ['public/js/sh-themes.js', 'public/js/sh-emoji-reference-set.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!src.includes('#sbNav'), f);
  }
  const src = fs.readFileSync(path.join(ROOT, 'public/js/sh-emoji-reference-set.js'), 'utf8');
  assert.ok(src.includes('#dashLauncher') && src.includes('#mainNav') && src.includes('#topBar'));
});

test('picker exposes the three themes and the Shaddai alternate', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  for (const t of ['classic', 'shaddai', 'neon']) assert.ok(html.includes('data-sh-theme-opt="' + t + '"'), t);
  assert.ok(html.includes('data-sh-shaddai-alt="R"'));
});

test('background-off: B/R/C/N assets are RGBA clean cuts, Shaddai default', () => {
  const sets = require(path.join(ROOT, 'public/js/sh-emoji-sets-proposal.js'));
  const pngColorType = p => fs.readFileSync(path.join(ROOT, 'public', p))[25];
  for (const d of sets.SCOPE) {
    const b = sets.assetFor('B', d);
    assert.ok(b.includes('set-b-clean'), 'B clean ' + d);
    const c = sets.assetFor('C', d);
    assert.ok(c.includes('set-c-clean'), 'C clean ' + d);
    const r = ref.assetFor('R', d);
    assert.ok(r.includes('icons-clean'), 'R clean ' + d);
    const n = ref.assetFor('N', d);
    assert.ok(n.includes('emoji-neon-futuristic-v2'), 'N v2 ' + d);
    for (const a of [b, c, r, n]) {
      assert.ok(fs.existsSync(path.join(ROOT, 'public', a)), 'asset ' + a);
      assert.strictEqual(pngColorType(a), 6, 'RGBA ' + a);
    }
  }
  const src = fs.readFileSync(path.join(ROOT, 'public/js/sh-themes.js'), 'utf8');
  assert.ok(src.includes("return THEMES[v] ? v : 'shaddai'"), 'default theme is shaddai');
});

test('top buttons: 44px targets + six selectable variants, no winner locked', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public/css/sh-themes.css'), 'utf8');
  assert.ok(css.includes('min-height:44px'), '44px targets');
  assert.ok(css.includes('object-fit:contain'), 'background-off contain');
  for (const v of ['s1', 's2', 's3', 'n1', 'n2', 'n3']) {
    assert.ok(css.includes('data-sh-top-variant="' + v + '"'), 'variant ' + v);
    assert.ok(themes.TOP_VARIANTS[v], 'variant name ' + v);
  }
  const src = fs.readFileSync(path.join(ROOT, 'public/js/sh-themes.js'), 'utf8');
  assert.ok(!src.includes("setItem('shaddai.topVariant'"), 'no persisted winner');
});

console.log(`emoji-themes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
