'use strict';
// tools/tests/dashboard-tabs-finalize.test.cjs — dashboard tab/button
// finalize guard (Izzo, 2026-12-16): every static tab target in
// public/index.html (data-view / showView('...')) resolves to a real
// view element, directly or through showView's alias map, and every
// alias target exists. No dead tabs. Static guard only; live proof is
// on r383 after the push lane ships.
// Run: node tools/tests/dashboard-tabs-finalize.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const views = new Set([...html.matchAll(/id="([A-Za-z0-9_-]*[Vv]iew)"/g)].map((m) => m[1]));
const aliases = {};
for (const m of html.matchAll(/'?([a-z][a-zA-Z0-9]*)'?\s*:\s*'([a-z][a-zA-Z0-9]*)'/g)) {
  if (views.has(m[2] + 'View') && !views.has(m[1] + 'View')) aliases[m[1]] = m[2];
}
const targets = new Set([
  ...[...html.matchAll(/data-view="([a-zA-Z][a-zA-Z0-9_-]*)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/showView\('([a-zA-Z][a-zA-Z0-9_-]*)'\)/g)].map((m) => m[1]),
]);

test('dashboard views and tab targets present', () => {
  assert.ok(views.size >= 50, 'only ' + views.size + ' views');
  assert.ok(targets.size >= 40, 'only ' + targets.size + ' tab targets');
});

test('every tab target resolves to a view or a live alias', () => {
  const dead = [...targets].filter((t) => !views.has(t + 'View') && !views.has(t) && !(aliases[t] && views.has(aliases[t] + 'View')));
  assert.deepStrictEqual(dead, [], 'dead tab targets: ' + dead.join(', '));
});

test('known aliases stay wired (dashboard/markets/tools)', () => {
  for (const [from, to] of [['dashboard', null], ['markets', 'pipeline'], ['tools', 'automation']]) {
    assert.ok(aliases[from], from + ' alias missing');
    if (to) assert.strictEqual(aliases[from], to, from + ' alias drifted');
    assert.ok(views.has(aliases[from] + 'View'), aliases[from] + 'View missing');
  }
});

test('no choose-your-agent or access-code gate in dashboard', () => {
  assert.ok(!/choose your agent|pick your agent/i.test(html), 'agent-pick copy present');
  assert.ok(!/ACCESS CODE/i.test(html.replace(/no access code/gi, '')), 'access-code gate present');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
