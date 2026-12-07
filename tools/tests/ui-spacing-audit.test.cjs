'use strict';
/* tools/tests/ui-spacing-audit.test.cjs — dashboard spacing/readability audit.
   Run: node tools/tests/ui-spacing-audit.test.cjs
   The live audit is tools/ui-spacing-audit.cjs; this test pins the CSS
   contract it measures so a later 40px/small-type regression fails fast. */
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

test('audit section present and 44px floor wins over the legacy 40px floor', () => {
  assert.ok(css.includes('UI audit/improve refill (2026-12-06)'), 'audit section');
  assert.ok(css.includes('#agentsView button, #agentsView summary'), 'agents override');
  assert.ok(css.includes('min-height: 44px !important'), '44px floor');
});

test('control type floor: Bot Ops, brain pickers, deploy, tabs, display chips', () => {
  for (const sel of ['.bo-tab', '.bo-btn', '.bp-btn', '.e5-deploy', '.e5-toolsbtn', '.dsp-chip', '.sh-alt-btn']) {
    assert.ok(css.includes(sel), sel);
  }
  assert.ok(css.includes('font-size: 12.5px !important'), '12.5px control floor');
});

test('readable supporting text: chips, table, skin descriptions, active tab', () => {
  assert.ok(css.includes('.op-chip, .op-tool, .agent-api-badge, .skill-chip'), 'chip floor');
  assert.ok(css.includes('.data-table { font-size: 12px !important'), 'table floor');
  assert.ok(css.includes('#settingsView .skin-opt .sk-desc { font-size: 11.5px !important'), 'skin desc floor');
  assert.ok(css.includes('#settingsView #setTabs .setTab.on small'), 'active tab subtitle');
  assert.ok(css.includes('rgba(3, 24, 14, .84)'), 'active tab subtitle contrast');
});

test('spacing: sidebar rows and action groups are not flush', () => {
  assert.ok(css.includes('#sbNav .sb-list { gap: 8px !important; }'), 'sidebar gap');
  assert.ok(css.includes('#agentsView .data-table td:last-child { gap: 8px !important; }'), 'table action gap');
});

test('mobile: agent table becomes labelled cards, Bot Ops fields stack', () => {
  assert.ok(css.includes('@media (max-width: 760px)'), 'mobile breakpoint');
  assert.ok(css.includes('#agentsView .data-table td:nth-child(1)::before { content: "Agent"; }'), 'agent label');
  assert.ok(css.includes('#agentsView .tbl-scroll > table { min-width: 0 !important;'), 'scroll wrapper override');
  assert.ok(css.includes('#boBot, #boTaskText, #boPr { grid-column: 1 / -1 !important;'), 'bot ops stack');
});

test('six top-button variants stay unselected', () => {
  // Theme files live on the realm branch, not on main yet. When they are
  // absent there is no variant to lock and no winner to persist, so the
  // test passes vacuously; when present, it pins all six unselected.
  const themesPath = path.join(ROOT, 'public/css/sh-themes.css');
  const jsPath = path.join(ROOT, 'public/js/sh-themes.js');
  if (!fs.existsSync(themesPath) || !fs.existsSync(jsPath)) return;
  const themes = fs.readFileSync(themesPath, 'utf8');
  for (const v of ['s1', 's2', 's3', 'n1', 'n2', 'n3']) {
    assert.ok(themes.includes('data-sh-top-variant="' + v + '"'), 'variant ' + v);
  }
  const js = fs.readFileSync(jsPath, 'utf8');
  assert.ok(!js.includes("setItem('shaddai.topVariant'"), 'no persisted winner');
});

console.log(`ui-spacing-audit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
