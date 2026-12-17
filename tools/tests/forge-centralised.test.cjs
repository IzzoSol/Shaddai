'use strict';
// tools/tests/forge-centralised.test.cjs — one Forge guard (Izzo, 2026-12-16).
// The cinematic glow-bot Forge (forge-demo.html) is THE Forge; the amber Forge
// (old forge.html) is retired to a redirect, and its add-skills catalogue plus
// the job kits live in the glow Forge's Skills step. Run:
//   node tools/tests/forge-centralised.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const glow = read('public/forge-demo.html');
const amber = read('public/forge.html');
const index = read('public/index.html');
const shdForge = read('public/shd-forge.js');

test('amber forge.html is a redirect stub into the glow Forge, no amber surface left', () => {
  assert.ok(amber.includes("location.replace('/forge-demo.html'"), 'JS redirect');
  assert.ok(amber.includes('url=/forge-demo.html'), 'meta refresh fallback');
  assert.ok(!amber.includes('--gold:#f0b429') && !amber.includes('skillSearch'), 'amber UI gone');
  assert.ok(amber.length < 3000, 'stub only, got ' + amber.length + ' bytes');
});

test('glow Forge Skills step wires the amber catalogue + kits + bridge (real endpoints)', () => {
  for (const ep of ['/api/skills/catalog', '/api/agent-forge/kits', '/api/bridge/skills', '/api/bridge/library', '/api/operatives']) {
    assert.ok(glow.includes(ep), ep);
  }
  assert.ok(glow.includes("x.kind==='tool'||x.executable"), 'only runnable tools bound');
  assert.ok(glow.includes('data-skf'), 'kind filters');
  assert.ok(glow.includes('sk-detail'), 'skill detail pane');
  assert.ok(glow.includes('Coming Soon'), 'honest unavailable state');
  assert.ok(glow.includes('tools:Object.keys(S.skills)'), 'picks saved on the operative');
});

test('glow bodies stay free/standard, full 3D body premium', () => {
  assert.ok(glow.includes('Glow bodies · free'));
  assert.ok(glow.includes('Full 3D body · premium'));
});

test('dashboard has one Forge entry: no 2D tab/panel, legacy 2d opens glow', () => {
  assert.ok(!index.includes('forgeFrame2d'), 'no amber iframe');
  assert.ok(!index.includes('data-forge-tab="2d"'), 'no 2D tab');
  assert.ok(index.includes("'2d': 'forge3dPanel'"), 'legacy tab id maps to glow panel');
  assert.ok(index.includes("market: 'forgeMarketPanel', agent: 'forgeAgentPanel', world: 'forgeWorldPanel' };"), 'panel map intact, not comment-swallowed');
  assert.ok(index.includes('data-src="/forge-demo.html"'), 'glow Forge embedded');
});

test('shd-forge menus offer no second Forge', () => {
  assert.ok(!shdForge.includes("'2D Forge'"), 'no 2D Forge menu item');
  assert.ok(shdForge.includes("'2d': ['/forge-demo.html'"), 'legacy openApp(2d) lands in glow');
});

test('no top-level page links to the retired amber page', () => {
  for (const f of ['public/nav.js', 'public/landing.html', 'public/codex.html', 'public/agent-forge.html', 'public/office-body.html']) {
    assert.ok(!read(f).includes('href="/forge.html"'), f);
  }
});

console.log(`\nforge-centralised: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
