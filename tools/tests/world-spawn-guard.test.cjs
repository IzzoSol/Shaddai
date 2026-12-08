/* world-spawn-guard.test.cjs — P0 (2026-12-08): "_spawnBusy is not defined" guard.
 * Extracts the [SPAWN-GUARD-BEGIN]..[SPAWN-GUARD-END] block from public/world-main.js
 * and evals it in a vm sandbox with a fake window/console. No THREE, no browser.
 * Run: node tools/tests/world-spawn-guard.test.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');
const begin = src.indexOf('// [SPAWN-GUARD-BEGIN]');
const endMark = '// [SPAWN-GUARD-END]';
const end = src.indexOf(endMark);
assert(begin !== -1 && end > begin, 'spawn-guard block markers not found in public/world-main.js');
const block = src.slice(begin, end + endMark.length);

// Fresh sandbox per test so the once-per-session log flag starts clean each time.
function freshGuard() {
  const warns = [];
  const sandbox = {
    window: {},
    console: { warn: function () { warns.push(Array.prototype.join.call(arguments, ' ')); } },
  };
  vm.createContext(sandbox);
  vm.runInContext(block + '\n;this.__guard = _spawnGuard; this.__busy = function(){ return _spawnBusy; };', sandbox);
  return { guard: sandbox.__guard, busy: sandbox.__busy, window: sandbox.window, warns };
}

let pass = 0, fail = 0;
function test(name, fn) {
  const t0 = Date.now();
  try { const info = fn(); pass++; console.log('  ok  ' + name + (info ? '  — ' + info : '') + '  (' + (Date.now() - t0) + ' ms)'); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)); }
}

console.log('world-spawn-guard tests');

test('normal call runs and returns fn result, flag set during and clear after', () => {
  const g = freshGuard();
  let during = null, duringWin = null;
  const r = g.guard(() => { during = g.busy(); duringWin = g.window.__spawnBusy; return 42; });
  assert.strictEqual(r, 42);
  assert.strictEqual(during, true);
  assert.strictEqual(duringWin, true);
  assert.strictEqual(g.busy(), false);
  assert.strictEqual(g.window.__spawnBusy, false);
  assert.strictEqual(g.warns.length, 0);
});

test('nested/re-entrant call is refused (returns false, inner fn never runs)', () => {
  const g = freshGuard();
  let innerRan = 0, innerResult = 'unset';
  const outer = g.guard(() => {
    innerResult = g.guard(() => { innerRan++; return 'inner'; });
    // second nested attempt too — still refused
    assert.strictEqual(g.guard(() => { innerRan++; }), false);
    return 'outer';
  });
  assert.strictEqual(outer, 'outer');
  assert.strictEqual(innerResult, false);
  assert.strictEqual(innerRan, 0);
  assert.strictEqual(g.busy(), false);
  assert.strictEqual(g.window.__spawnBusy, false);
});

test('flag resets after fn throws, error swallowed (returns false, no throw)', () => {
  const g = freshGuard();
  const r = g.guard(() => { throw new Error('_spawnBusy is not defined'); });
  assert.strictEqual(r, false);
  assert.strictEqual(g.busy(), false);
  assert.strictEqual(g.window.__spawnBusy, false);
  // guard is usable again after the exception
  assert.strictEqual(g.guard(() => 'recovered'), 'recovered');
  assert.strictEqual(g.busy(), false);
});

test('error logged once across repeats', () => {
  const g = freshGuard();
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(g.guard(() => { throw new Error('boom ' + i); }), false);
  }
  assert.strictEqual(g.warns.length, 1, 'expected exactly 1 warn, got ' + g.warns.length);
  assert(/spawn-guard/.test(g.warns[0]));
});

test('re-entry refusal logged once across repeats', () => {
  const g = freshGuard();
  g.guard(() => { g.guard(() => {}); g.guard(() => {}); g.guard(() => {}); });
  assert.strictEqual(g.warns.length, 1, 'expected exactly 1 warn, got ' + g.warns.length);
});

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
