'use strict';
/* tools/tests/emoji-sets-proposal.test.cjs — emoji/button set proposals.
   Scope: top tabs + topbar buttons + main Dash buttons + phone home
   Simple tiles (59 destinations); left sidebar tabs excluded.
   The Simple-tile inclusion is the 2026-12-07 correction: Izzo
   flagged the Simple tiles' plain unicode on the phone frames, and
   the Simple tiles ARE the dashboard at phone widths, so the set
   apply reaches them. The earlier guard that forbade touching them
   is superseded and retracted — the left-sidebar exclusion stands.
   Run: node tools/tests/emoji-sets-proposal.test.cjs */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const api = require(path.join(ROOT, 'public/js/sh-emoji-sets-proposal.js'));
const { SCOPE, SETS } = api;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok - ' + name); }
  catch (e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); }
}

test('scope is the 59 top/main destinations, sidebar-only sections excluded', () => {
  assert.strictEqual(SCOPE.length, 59);
  assert.ok(!SCOPE.includes('vtuber') && !SCOPE.includes('ai influencer'));
  ['fullscreen', 'account', 'tabs', 'sparks', 'workflow', 'wallet / paybox']
    .forEach(d => assert.ok(SCOPE.includes(d), d));
  assert.strictEqual(new Set(SCOPE).size, 59);
});

for (const id of ['A', 'B', 'C']) {
  test('set ' + id + ' covers exactly the scope, unique per destination', () => {
    const picks = SETS[id].picks;
    assert.deepStrictEqual(Object.keys(picks).sort(), [...SCOPE].sort());
    const vals = Object.values(picks);
    assert.strictEqual(new Set(vals).size, vals.length, 'duplicate emoji in set ' + id);
    vals.forEach(v => assert.ok(v && v.length >= 1));
  });
}

test('sets are real choices: pairwise picks differ on at least 25 destinations', () => {
  for (const [x, y] of [['A', 'B'], ['A', 'C'], ['B', 'C']]) {
    const diff = SCOPE.filter(d => SETS[x].picks[d] !== SETS[y].picks[d]).length;
    assert.ok(diff >= 25, x + ' vs ' + y + ' diff ' + diff);
  }
});

test('apply scope guard: proposal JS never touches the left sidebar, but DOES cover Simple tiles', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/sh-emoji-sets-proposal.js'), 'utf8');
  assert.ok(!src.includes('#sbNav'), 'must not select the left sidebar');
  assert.ok(src.includes('#simpleView .sm-tile[data-sm-tile]'), 'must cover the Simple tiles (2026-12-07 correction: they are the phone dashboard)');
  assert.ok(src.includes('#dashLauncher') && src.includes('#mainNav') && src.includes('#topBar'));
});

test('set A hues are per-button and deterministic', () => {
  const hues = SCOPE.map(d => api.hueFor(d));
  assert.strictEqual(new Set(hues).size, hues.length);
  assert.strictEqual(api.hueFor('workflow'), api.hueFor('workflow'));
});

test('generated art assets: A unicode fallback (art never shipped), B 59, C 59', () => {
  const counts = { A: 0, B: 0, C: 0 };
  for (const id of ['A', 'B', 'C']) {
    for (const d of SCOPE) {
      const a = api.assetFor(id, d);
      if (!a) continue;
      counts[id]++;
      assert.ok(fs.existsSync(path.join(ROOT, 'public', a)), id + ' ' + d + ' ' + a);
    }
  }
  assert.deepStrictEqual(counts, { A: 0, B: 59, C: 59 });
  assert.strictEqual(api.assetFor('A', 'prompt library'), null);
});

console.log(`emoji-sets-proposal: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
