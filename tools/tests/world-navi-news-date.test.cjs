// node tools/tests/world-navi-news-date.test.cjs — Navi NEWS date-type honesty (2026-12-06):
// a news row's `date` reaches Navi unvalidated (the feed pick checks `title` only, and the
// backend news route passes `pubDate` through), so a non-string date breaks the surface:
//   (1) M.news() list does (n.date || '').slice(0, 16) — a numeric/boolean/object date throws
//       TypeError inside view(), and render() has no guard, so the whole NEWS module bricks Navi;
//   (2) newsAge() Date.parse()s the value, so Date.parse(123) reads year 123 and prints a
//       bogus "~695397 d ago" age (a string '123' does the same);
//   (3) M.news() detail esc()s the raw date, so an object date prints "[object Object]".
// Fix: one string-only seam (newsDate) at every date read, and newsAge refuses non-string and
// pre-2000 dates. Valid string dates render bit-identically.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

function el() {
  const e = { style: {}, dataset: {}, children: [], _q: {}, innerHTML: '', textContent: '', value: '',
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, addEventListener() {}, closest: () => null, remove() {},
    appendChild(c) { this.children.push(c); },
    querySelector(sel) { return this._q[sel] || (this._q[sel] = el()); },
    querySelectorAll: () => [] };
  return e;
}
function loadNavi(newsData) {
  const store = {};
  const body = el();
  const ctx = { console, setTimeout: () => 0, setInterval: () => 0, clearTimeout: () => {}, clearInterval: () => {}, addEventListener: () => {}, requestAnimationFrame: () => 0, fetch: () => Promise.reject(new Error('offline')) };
  ctx.window = ctx;
  ctx.WorldFeeds = { get: (k) => (k === 'news' ? { state: 'ready', data: newsData, stale: false } : { state: 'offline', data: null }), on: () => {} };
  ctx.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  ctx.location = { search: '' };
  ctx.document = { body, head: el(), createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, pointerLockElement: null };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-navi.js', 'utf8'), ctx);
  const root = body.children.filter((c) => c._q && c._q['#nvL'])[0] || body.children[0];
  return { Navi: ctx.Navi, root, body };
}
function openNews(Navi, root) {
  Navi.open();
  Navi.setModule('news');
  return { left: root.querySelector('#nvL').innerHTML, right: root.querySelector('#nvR').innerHTML, elL: root.querySelector('#nvL'), elR: root.querySelector('#nvR') };
}
function clickRow(view, id) {
  view.elL.onclick({ target: { closest: () => ({ dataset: { id } }) } });
}

(async () => {
  const good = { title: 'Bitcoin rallies', link: 'https://example.invalid/btc', date: '2026-12-05T10:00:00Z' };

  await t('news: a numeric-date row renders instead of throwing the NEWS module', async () => {
    const { Navi, root } = loadNavi([{ title: 'Bitcoin rallies', date: 123 }]);
    const view = openNews(Navi, root); // base throws TypeError: 123.slice is not a function
    assert(view.left.includes('Bitcoin rallies'), 'title still shows, got ' + view.left);
    assert(view.left.includes('Cointelegraph'), 'source still shows');
    assert(!view.left.includes('123'), 'no raw numeric date in the list, got ' + view.left);
  });
  await t('news: boolean/object dates render with no date and no [object Object]', async () => {
    const { Navi, root } = loadNavi([{ title: 'A', date: true }, { title: 'B', date: { x: 1 } }, { title: 'C' }]);
    const view = openNews(Navi, root);
    assert(view.left.includes('A') && view.left.includes('B') && view.left.includes('C'), 'all titled rows render, got ' + view.left);
    assert(!view.left.includes('[object Object]'), 'no object coercion in the list, got ' + view.left);
    clickRow(view, 'nw1');
    const right = root.querySelector('#nvR').innerHTML;
    assert(!right.includes('[object Object]'), 'no object coercion in the detail, got ' + right);
    assert(right.includes('Source: Cointelegraph'), 'detail still shows its source, got ' + right);
  });
  await t('news: valid string-date rows render their date prefix bit-identically', async () => {
    const { Navi, root } = loadNavi([good]);
    const view = openNews(Navi, root);
    assert(view.left.includes('2026-12-05T10:00 · Cointelegraph'), 'list date prefix unchanged, got ' + view.left);
    clickRow(view, 'nw0');
    const right = root.querySelector('#nvR').innerHTML;
    assert(right.includes('2026-12-05T10:00:00Z'), 'detail shows the full date string, got ' + right);
  });
  await t('newsAge: numeric and year-only dates read age unknown, never a bogus age', async () => {
    const { Navi } = loadNavi([good]);
    const F = Navi.mkFmt;
    assert.strictEqual(F.newsAge(123), 'age unknown', 'numeric 123 must not read year 123');
    assert.strictEqual(F.newsAge('123'), 'age unknown', 'string year-only must not read year 123');
    assert.strictEqual(F.newsAge(0), 'age unknown', 'numeric 0 must not read year 1970');
    assert.strictEqual(F.newsAge(true), 'age unknown');
    assert.strictEqual(F.newsAge({}), 'age unknown');
    assert.strictEqual(F.newsAge([]), 'age unknown');
    assert.strictEqual(F.newsAge('1999-12-31'), 'age unknown', 'pre-2000 dates are not real Cointelegraph reads');
  });
  await t('newsAge: valid string dates unchanged', async () => {
    const { Navi } = loadNavi([good]);
    const F = Navi.mkFmt;
    assert.strictEqual(F.newsAge(new Date(Date.now() - 5 * 60000 + 1000).toISOString()), '5 min ago');
    assert.strictEqual(F.newsAge(''), 'age unknown');
    assert.strictEqual(F.newsAge('not a date'), 'age unknown');
    assert.strictEqual(F.newsAge(new Date(Date.now() + 10 * 60000).toISOString()), 'age unknown', 'future dates stay unknown');
    const old = F.newsAge('2020-01-01T00:00:00Z');
    assert(/d ago$/.test(old), 'a real old date still ages, got ' + old);
  });
  await t('newsDate seam: string dates pass through, anything else reads empty', async () => {
    const { Navi } = loadNavi([good]);
    const F = Navi.mkFmt;
    assert(F && typeof F.newsDate === 'function', 'newsDate must be exported on mkFmt');
    assert.strictEqual(F.newsDate('2026-12-05T10:00:00Z'), '2026-12-05T10:00:00Z');
    assert.strictEqual(F.newsDate(''), '');
    [123, 0, true, null, undefined, {}, [], ['2026']].forEach((v) => assert.strictEqual(F.newsDate(v), '', 'newsDate ' + JSON.stringify(v)));
  });
  await t('news: every date read routes through the string-only seam', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(!src.includes("(n.date || '').slice(0, 16)"), 'M.news list must not slice a possibly non-string date');
    assert(!src.includes("esc(n.date || '')"), 'M.news detail must not print a possibly non-string date');
    assert(src.includes('newsDate(n.date)'), 'M.news list/detail must read the date through newsDate');
    assert(/function newsAge\(ds\) \{\s*if \(typeof ds !== 'string'\) return 'age unknown';/.test(src), 'newsAge must refuse non-string dates first');
  });

  console.log(`world-navi-news-date: ${pass} passed, ${fail} failed`);
})();
