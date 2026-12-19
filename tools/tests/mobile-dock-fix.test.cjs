'use strict';
/* tools/tests/mobile-dock-fix.test.cjs — mobile dock fix CSS contract.
   Run: node tools/tests/mobile-dock-fix.test.cjs
   Pins the dock fix in public/shd-tidy.css (the stylesheet already linked
   from public/index.html on main) so a later 36px / flat-72px / literal
   z-index regression fails fast. Re-applies the dock-relevant part of the
   da1538cd spacing-audit contract (44px floor) to the dock buttons, which
   that audit left at 36px. No public/index.html edit is needed or used. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const css = fs.readFileSync(path.join(ROOT, 'public/shd-tidy.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); }
}

test('dock tokens defined: --dock-h 72px and --sh-z-dock 9000', () => {
  assert.ok(css.includes('--dock-h:72px'), '--dock-h token');
  assert.ok(css.includes('--sh-z-dock:9000'), '--sh-z-dock token');
});

test('main scroll area reserves dock height + safe-area inset', () => {
  const pad = 'padding-bottom:calc(var(--dock-h, 72px) + env(safe-area-inset-bottom, 0px))!important';
  assert.ok(css.includes(pad), 'calc padding rule');
  assert.ok(css.includes('body.navpos-bottom #mainArea{padding-bottom:calc(var(--dock-h, 72px) + env(safe-area-inset-bottom, 0px))!important}'),
    'navpos-bottom carries the same reserve (was 56px)');
  assert.ok(!css.includes('#mainArea{padding-bottom:72px!important}'), 'flat 72px reserve is gone');
  assert.ok(!css.includes('padding-bottom:56px'), 'flat 56px navpos-bottom reserve is gone');
});

test('dock tap targets are 44px (da1538cd 44px floor, dock was 36px)', () => {
  assert.ok(css.includes('#popChatBtn,#shopFab{'), 'dock rule present');
  assert.ok(css.includes('height:44px!important;min-height:44px!important'), '44px dock height');
  assert.ok(!css.includes('height:36px!important;min-height:0!important'), '36px dock height is gone');
});

test('dock z-index comes from the token, not a literal', () => {
  assert.ok(css.includes('z-index:var(--sh-z-dock)'), 'token z-index');
});

test('fix lives in the linked stylesheet; index.html untouched by it', () => {
  assert.ok(!html.includes('--dock-h'), 'no --dock-h in index.html');
  assert.ok(!html.includes('--sh-z-dock'), 'no --sh-z-dock in index.html');
  assert.ok(html.includes('/shd-tidy.css?v='), 'shd-tidy.css stays linked from index.html');
});

console.log(`mobile-dock-fix: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
