// node tools/tests/world-navi-horizontal.test.cjs — Navi horizontal swivel + CLASSIC toggle (2026-11-28, owner ref BD87B36C5...015).
// Checks: horizontal is the default mode, classic restores the previous vertical-tilt mapping, motion defaults on in
// horizontal and off in classic (unless Settings enabled it), the CLASSIC button exists and flips modes, Settings row
// + buttons wired, API exported, horizontal CSS scoped to data-swv + HOLO ARC style only.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-navi.js'), 'utf8');
let pass = 0; const tests = []; const t = (n, fn) => tests.push([n, fn]);

// pull getSwivel/setSwivel + swivel-mode functions out and run them against a fake localStorage/root
const a = src.indexOf('  function getSwivel()'), b = src.indexOf('  var root,', a);
function load(stored) {
  const store = Object.assign({}, stored || {}), events = [], attrs = {}, removed = [];
  const btn = { textContent: '', title: '' };
  const ctx = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    root: { setAttribute: (k, v) => { attrs[k] = v; }, style: { removeProperty: p => removed.push(p) }, querySelector: s => (s === '#nvSwvBtn' ? btn : null) },
    emit: e => events.push(e)
  };
  vm.createContext(ctx); vm.runInContext(src.slice(a, b).replace(/^  var /gm, 'var '), ctx);
  return { ctx, store, events, attrs, removed, btn };
}

t('horizontal is the default mode; junk falls back to horizontal', () => {
  assert.strictEqual(load().ctx.getSwvMode(), 'horizontal');
  assert.strictEqual(load({ shd_navi_swivel_mode: 'classic' }).ctx.getSwvMode(), 'classic');
  assert.strictEqual(load({ shd_navi_swivel_mode: 'evil' }).ctx.getSwvMode(), 'horizontal');
});
t('motion defaults ON in horizontal, OFF in classic, Settings choice wins', () => {
  assert.strictEqual(load().ctx.swivelOn(), true);
  assert.strictEqual(load({ shd_navi_swivel: '0' }).ctx.swivelOn(), false);
  assert.strictEqual(load({ shd_navi_swivel_mode: 'classic' }).ctx.swivelOn(), false);
  assert.strictEqual(load({ shd_navi_swivel_mode: 'classic', shd_navi_swivel: '1' }).ctx.swivelOn(), true);
});
t('setSwvMode saves, sets data-swv, relabels the button, emits', () => {
  const { ctx, store, events, attrs, btn } = load();
  assert.strictEqual(ctx.setSwvMode('classic'), true);
  assert.strictEqual(store.shd_navi_swivel_mode, 'classic'); assert.strictEqual(attrs['data-swv'], 'classic');
  assert.strictEqual(btn.textContent, 'HORIZONTAL'); assert.deepStrictEqual(events, ['swivelmode']);
  ctx.setSwvMode('horizontal'); assert.strictEqual(btn.textContent, 'CLASSIC');
});
t('switching to classic with motion off clears the swivel vars', () => {
  const { ctx, removed } = load();
  ctx.setSwvMode('classic');
  assert.deepStrictEqual(removed.sort(), ['--nvSw', '--nvTilt']);
});
t('horizontal CSS is scoped to data-swv=horizontal + HOLO ARC; classic pose untouched', () => {
  assert(src.includes('#navi[data-swv=horizontal][data-style=holo] .orbwrap'));
  assert(src.includes('rotateX(4deg) rotateY(var(--nvSw,0deg))'));
  assert(src.includes('#navi .orbwrap{transform:translate(-50%,-50%) rotateX(var(--nvTilt,14deg)) rotateY(var(--nvSw,0deg))'));   // classic base pose unchanged
  assert(src.includes('#navi .swvbtn{left:2.2%;right:auto}'));
});
t('pointer mapping: horizontal = wide yaw + near-flat tilt; classic = previous mapping', () => {
  assert(/getSwvMode\(\) === 'horizontal'\) \{ sw = \(\(e\.clientX \/ innerWidth\) - 0\.5\) \* 26; tl = 4 -/.test(src));
  assert(/else \{ sw = \(\(e\.clientX \/ innerWidth\) - 0\.5\) \* 18; tl = 14 -/.test(src));
  assert(/if \(!swivelOn\(\)\) return;/.test(src));
});
t('CLASSIC button in the shell; Settings row + buttons; API exported', () => {
  assert(/id="nvSwvBtn"[^>]*>CLASSIC</.test(src));
  assert(/querySelector\('#nvSwvBtn'\)\.onclick = function \(\) \{ setSwvMode\(getSwvMode\(\) === 'horizontal' \? 'classic' : 'horizontal'\); \}/.test(src));
  assert(/data-a="swvmode"/.test(src) && /a === 'swvmode'/.test(src));
  assert(/swivelMode: getSwvMode, setSwivelMode: setSwvMode/.test(src));
  assert(/root\.setAttribute\('data-swv', getSwvMode\(\)\)/.test(src));
});

(async () => { for (const [n, fn] of tests) { try { await fn(); pass++; console.log('  ok ', n); } catch (e) { console.log('  FAIL', n, '\n      ', e.message); process.exitCode = 1; } }
  console.log(`world-navi-horizontal: ${pass} passed, ${tests.length - pass} failed`); })();
