/* world-spawn-guard.test.cjs — P0 (2026-12-08): "_spawnBusy is not defined" guard.
 * Extracts the [SPAWN-GUARD-BEGIN]..[SPAWN-GUARD-END] block from public/world-main.js
 * and the errBox inline script from public/SHADDAI-WORLD-3D.html, evals each in a vm
 * sandbox with a fake window/document/console. No THREE, no browser.
 * Izzo 2026-12-08: guard flag is INTERNAL only (no window flag for the guard at all,
 * window.__spawnBusy left alone for ?room=/?goto=), swallowed errors counted
 * (window.__spawnGuardErrors/__spawnGuardLastError) + small quiet corner notice in
 * prod instead of the red banner, suppression narrowed to the exact spawn-busy error.
 * Run: node tools/tests/world-spawn-guard.test.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(root, 'public', 'world-main.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'SHADDAI-WORLD-3D.html'), 'utf8');
const begin = src.indexOf('// [SPAWN-GUARD-BEGIN]');
const endMark = '// [SPAWN-GUARD-END]';
const end = src.indexOf(endMark);
assert(begin !== -1 && end > begin, 'spawn-guard block markers not found in public/world-main.js');
const block = src.slice(begin, end + endMark.length);

// Minimal fake DOM: element registry by id, createElement, body.appendChild.
function fakeDocument() {
  const byId = Object.create(null);
  function makeEl(tag) {
    return {
      tagName: String(tag || 'div').toUpperCase(), id: '', style: {}, textContent: '',
      children: [],
      setAttribute(k, v) { if (k === 'id') this.id = v; },
      appendChild(c) { this.children.push(c); if (c.id) byId[c.id] = c; return c; },
    };
  }
  const body = makeEl('body');
  return {
    body, _byId: byId,
    createElement: makeEl,
    getElementById(id) { return byId[id] || null; },
    _register(el) { byId[el.id] = el; return el; },
  };
}

// Fresh sandbox per test so the once-per-session log flag starts clean each time.
function freshGuard(search) {
  const warns = [];
  const document = fakeDocument();
  const sandbox = {
    window: {}, document,
    location: { search: search || '' },
    console: { warn: function () { warns.push(Array.prototype.join.call(arguments, ' ')); } },
  };
  sandbox.window.document = document;
  vm.createContext(sandbox);
  vm.runInContext(block + '\n;this.__guard = _spawnGuard; this.__busy = function(){ return _spawnBusy; };', sandbox);
  return { guard: sandbox.__guard, busy: sandbox.__busy, window: sandbox.window, document, warns };
}

function assertNoGuardWindowFlag(g) {
  assert(!('__spawnGuardBusy' in g.window), 'guard must not write any window guard flag (__spawnGuardBusy present)');
}

let pass = 0, fail = 0;
function test(name, fn) {
  const t0 = Date.now();
  try { const info = fn(); pass++; console.log('  ok  ' + name + (info ? '  — ' + info : '') + '  (' + (Date.now() - t0) + ' ms)'); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)); }
}

console.log('world-spawn-guard tests');

test('normal call runs and returns fn result, internal flag set during and clear after, no window guard flag', () => {
  const g = freshGuard();
  let during = null;
  const r = g.guard(() => { during = g.busy(); assertNoGuardWindowFlag(g); return 42; });
  assert.strictEqual(r, 42);
  assert.strictEqual(during, true);
  assert.strictEqual(g.busy(), false);
  assertNoGuardWindowFlag(g);
  assert.strictEqual(g.window.__spawnBusy, undefined, 'guard must never write window.__spawnBusy');
  assert.strictEqual(g.window.__spawnGuardErrors, 0);
  assert.strictEqual(g.document.getElementById('spawnQuietNotice'), null, 'no notice on success');
  assert.strictEqual(g.warns.length, 0);
});

test('nested/re-entrant call is refused (returns false, inner fn never runs)', () => {
  const g = freshGuard();
  let innerRan = 0, innerResult = 'unset';
  const outer = g.guard(() => {
    innerResult = g.guard(() => { innerRan++; return 'inner'; });
    assert.strictEqual(g.guard(() => { innerRan++; }), false);
    return 'outer';
  });
  assert.strictEqual(outer, 'outer');
  assert.strictEqual(innerResult, false);
  assert.strictEqual(innerRan, 0);
  assert.strictEqual(g.busy(), false);
  assertNoGuardWindowFlag(g);
  assert.strictEqual(g.window.__spawnBusy, undefined, 'guard must never write window.__spawnBusy');
});

test('flag resets after fn throws, error swallowed + counted + quiet notice shown in prod', () => {
  const g = freshGuard('');
  const r = g.guard(() => { throw new Error('_spawnBusy is not defined'); });
  assert.strictEqual(r, false);
  assert.strictEqual(g.busy(), false);
  assertNoGuardWindowFlag(g);
  assert.strictEqual(g.window.__spawnBusy, undefined, 'guard must never write window.__spawnBusy');
  assert.strictEqual(g.window.__spawnGuardErrors, 1);
  assert.strictEqual(g.window.__spawnGuardLastError, '_spawnBusy is not defined');
  const notice = g.document.getElementById('spawnQuietNotice');
  assert(notice, 'quiet notice element must exist in prod');
  assert.strictEqual(notice.style.display, 'block');
  assert(/Spawn hiccup/.test(notice.textContent) && /×1/.test(notice.textContent), 'notice shows count: ' + notice.textContent);
  assert(!/_spawnBusy is not defined/.test(notice.textContent), 'prod notice must not dump detail (that is ?debug)');
  assert.strictEqual(g.guard(() => 'recovered'), 'recovered');
  assert.strictEqual(g.busy(), false);
});

test('error logged once across repeats, count increments every time, notice updates', () => {
  const g = freshGuard('');
  for (let i = 0; i < 5; i++) {
    assert.strictEqual(g.guard(() => { throw new Error('boom ' + i); }), false);
    assert.strictEqual(g.window.__spawnGuardErrors, i + 1);
  }
  assert.strictEqual(g.warns.length, 1, 'expected exactly 1 warn, got ' + g.warns.length);
  assert(/spawn-guard/.test(g.warns[0]));
  assert.strictEqual(g.window.__spawnGuardLastError, 'boom 4');
  const notice = g.document.getElementById('spawnQuietNotice');
  assert(notice && /×5/.test(notice.textContent), 'notice count updates: ' + (notice && notice.textContent));
  // single reused element, not one per error
  assert.strictEqual(g.document.body.children.filter(c => c.id === 'spawnQuietNotice').length, 1);
});

test('quiet notice shows detail only with ?debug', () => {
  const g = freshGuard('?debug');
  g.guard(() => { throw new Error('debug detail here'); });
  const notice = g.document.getElementById('spawnQuietNotice');
  assert(notice && /debug detail here/.test(notice.textContent), 'debug notice carries detail: ' + (notice && notice.textContent));
});

test('re-entry refusal logged once across repeats', () => {
  const g = freshGuard();
  g.guard(() => { g.guard(() => {}); g.guard(() => {}); g.guard(() => {}); });
  assert.strictEqual(g.warns.length, 1, 'expected exactly 1 warn, got ' + g.warns.length);
});

test('window.__spawnBusy keeps the isAnimating() value after a guarded update', () => {
  const g = freshGuard();
  for (const animating of [true, false]) {
    g.window.__spawnBusy = animating;
    let duringSpawnBusy = null;
    const r = g.guard(() => { duringSpawnBusy = g.window.__spawnBusy; assertNoGuardWindowFlag(g); return 'updated'; });
    assert.strictEqual(r, 'updated');
    assert.strictEqual(duringSpawnBusy, animating, '__spawnBusy changed during guarded update');
    assert.strictEqual(g.window.__spawnBusy, animating, '__spawnBusy changed after guarded update');
    assert.strictEqual(g.guard(() => { throw new Error('update failed'); }), false);
    assert.strictEqual(g.window.__spawnBusy, animating, '__spawnBusy changed after throwing guarded update');
    assertNoGuardWindowFlag(g);
  }
  return '__spawnBusy preserved for isAnimating true and false';
});

test('source carries no window guard flag at all', () => {
  assert(!/__spawnGuardBusy/.test(src), 'public/world-main.js must not reference __spawnGuardBusy');
  assert(!/__spawnGuardBusy/.test(html), 'public/SHADDAI-WORLD-3D.html must not reference __spawnGuardBusy');
});

// --- errBox inline script harness (prod banner suppression + quiet notice) ---
function freshErrBox(search) {
  const errBoxAt = html.indexOf('id="errBox"');
  const scriptAt = html.indexOf('<script>', errBoxAt);
  const scriptEnd = html.indexOf('</script>', scriptAt);
  assert(errBoxAt !== -1 && scriptAt !== -1 && scriptEnd > scriptAt, 'errBox inline script not found');
  const code = html.slice(scriptAt + '<script>'.length, scriptEnd);
  const document = fakeDocument();
  const errBox = document._register(Object.assign(document.createElement('div'), { id: 'errBox' }));
  errBox.style.display = 'none';
  const errMsg = document._register(Object.assign(document.createElement('span'), { id: 'errMsg' }));
  const warns = [], listeners = {};
  const sandbox = {
    window: { addEventListener: (n, fn) => { listeners[n] = fn; } },
    document, location: { search: search || '' },
    console: { warn: function () { warns.push(Array.prototype.join.call(arguments, ' ')); } },
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { window: sandbox.window, document, errBox, errMsg, warns, report: sandbox.window.__reportErr };
}

test('HTML prod: exact spawn-busy error -> no red banner, counted, quiet notice shown', () => {
  const h = freshErrBox('');
  h.report('JS: _spawnBusy is not defined  @world-main.js:123');
  h.report('[spawn-guard] spawn update failed (suppressed): x');
  assert.strictEqual(h.errBox.style.display, 'none', 'red banner must stay hidden in prod');
  assert.strictEqual(h.window.__spawnGuardErrors, 2);
  assert(/spawn-guard/.test(h.window.__spawnGuardLastError));
  const notice = h.document.getElementById('spawnQuietNotice');
  assert(notice && notice.style.display === 'block' && /×2/.test(notice.textContent),
    'quiet notice shown with count: ' + (notice && notice.textContent));
  assert(!('__spawnGuardBusy' in h.window));
});

test('HTML prod: near-miss errors are NOT suppressed (exact-regex only)', () => {
  const h = freshErrBox('');
  for (const msg of ['JS: _spawnBusy is busy', 'spawn-guard failed', 'JS: _spawnAnimating is not defined', 'JS: something else broke']) {
    h.errBox.style.display = 'none';
    h.report(msg);
    assert.strictEqual(h.errBox.style.display, 'block', 'near-miss must show red banner: ' + msg);
  }
  assert.strictEqual(h.window.__spawnGuardErrors, undefined, 'near-misses must not bump spawn count');
});

test('HTML ?debug: exact spawn-busy error shows the banner with detail', () => {
  const h = freshErrBox('?debug');
  h.report('JS: _spawnBusy is not defined  @world-main.js:123');
  assert.strictEqual(h.errBox.style.display, 'block');
});

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
