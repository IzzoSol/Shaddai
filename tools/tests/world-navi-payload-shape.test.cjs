// node tools/tests/world-navi-payload-shape.test.cjs — Navi MARKETS payload-shape honesty (2026-12-05):
// a malformed-but-ok feed/signals payload must never brick Navi rendering or print "undefined".
// Bad entries are dropped at the feed pick and at the Navi list seam; valid entries render as before.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const tick = () => new Promise(r => setImmediate(r));

function loadFeeds(fetchImpl, nowRef) {
  const ctx = { console, setInterval: () => 0, clearInterval: () => {}, fetch: fetchImpl };
  ctx.window = ctx;
  ctx.Date = { now: () => nowRef.now };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-live-feeds.js', 'utf8'), ctx);
  return ctx.WorldFeeds;
}
function loadNavi() {
  const store = {};
  const el = () => ({ style: {}, dataset: {}, children: [], setAttribute() {}, appendChild() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
  const ctx = { console, setTimeout: () => 0, setInterval: () => 0, clearTimeout: () => {}, clearInterval: () => {}, addEventListener: () => {}, fetch: () => Promise.reject(new Error('offline')) };
  ctx.window = ctx;
  ctx.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  ctx.location = { search: '' };
  ctx.document = { body: null, head: { appendChild() {} }, createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-navi.js', 'utf8'), ctx);
  return ctx.Navi;
}

(async () => {
  await t('feeds: tickers pick drops null/string/symbol-less entries, keeps valid rows bit-identical', async () => {
    const nowRef = { now: 1000000 };
    const good = { symbol: 'SOL', name: 'Solana', price: 200, change24h: 1.5 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: [good, null, 'x', 42, { price: 9 }, { symbol: '' }, ['BTC'], { symbol: 'ETH', price: 3000, change24h: null }] }) }), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.state, 'ready');
    assert.strictEqual(s.data.length, 2, 'only symbol-carrying object rows survive, got ' + JSON.stringify(s.data));
    assert.strictEqual(s.data[0], good, 'valid row passes through unchanged');
    assert.strictEqual(s.data[1].symbol, 'ETH');
  });
  await t('feeds: news pick drops entries without a usable title', async () => {
    const nowRef = { now: 1000000 };
    const good = { title: 'Bitcoin rallies', link: 'https://x', date: '2026-12-05' };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, news: [good, null, { link: 'https://y' }, { title: '' }, { title: 123 }, 'headline'] }) }), nowRef);
    const s = F.get('news'); await tick(); await tick();
    assert.strictEqual(s.data.length, 1, 'only titled object rows survive, got ' + JSON.stringify(s.data));
    assert.strictEqual(s.data[0], good);
  });
  await t('feeds: trending pick drops symbol-less coins', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, data: { coins: [{ item: { symbol: 'btc', name: 'Bitcoin', market_cap_rank: 1 } }, { item: null }, {}, { item: { symbol: '', name: 'Ghost' } }, null] } }) }), nowRef);
    const s = F.get('trending'); await tick(); await tick();
    assert.strictEqual(s.data.length, 1, 'only symbol-carrying coins survive, got ' + JSON.stringify(s.data));
    assert.strictEqual(s.data[0].symbol, 'BTC'); assert.strictEqual(s.data[0].rank, 1);
  });
  await t('feeds: non-array containers still read as empty, never throw', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: { BTC: 1 }, news: 'nope', data: { coins: 'nope' } }) }), nowRef);
    const a = F.get('tickers'), b = F.get('news'), c = F.get('trending'); await tick(); await tick();
    assert(Array.isArray(a.data) && a.data.length === 0); assert(Array.isArray(b.data) && b.data.length === 0); assert(Array.isArray(c.data) && c.data.length === 0);
  });
  await t('navi: feed-list seam returns only object entries for any feed shape', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.list === 'function', 'mkFmt.list helper exported');
    const good = { symbol: 'SOL' };
    const out = N.mkFmt.list({ data: [good, null, 'x', 7, ['BTC']] });
    assert.strictEqual(out.length, 1); assert.strictEqual(out[0], good);
    assert.strictEqual(N.mkFmt.list({ data: { BTC: 1 } }).length, 0);
    assert.strictEqual(N.mkFmt.list({ data: null }).length, 0);
    assert.strictEqual(N.mkFmt.list(null).length, 0);
    assert.strictEqual(N.mkFmt.list({}).length, 0);
  });
  await t('navi: signals seam returns only object calls for any payload shape', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.calls === 'function', 'mkFmt.calls helper exported');
    const good = { symbol: 'ABC', chain: 'solana' };
    const out = N.mkFmt.calls({ calls: [good, null, 'x', ['ABC']] });
    assert.strictEqual(out.length, 1); assert.strictEqual(out[0], good);
    assert.strictEqual(N.mkFmt.calls({ calls: 'nope' }).length, 0);
    assert.strictEqual(N.mkFmt.calls({}).length, 0);
    assert.strictEqual(N.mkFmt.calls(null).length, 0);
  });
  await t('navi: markets/news/signals surfaces route through the shape seams', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(src.includes("feedList(T)"), 'markets prices must read through the list seam');
    assert(src.includes("feedList(R)"), 'markets trending must read through the list seam');
    assert(src.includes("feedList(N)"), 'news surfaces must read through the list seam');
    assert(src.includes("sigCalls(d)"), 'signals surfaces must read through the calls seam');
    assert(!src.includes('d.upgrade.msg'), 'signals detail must not dereference a possibly-missing upgrade object');
    assert(!src.includes('d.upgrade.path'), 'signals detail must not dereference a possibly-missing upgrade path');
    assert(!src.includes('(d.calls || [])'), 'signals detail must not trust the raw calls container');
    assert(!src.includes('d.calls.forEach'), 'signals list must not trust the raw calls container');
  });
  await t('navi: signal load normalizes the payload before it can render', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(/SIG\.data = j && j\.ok \? sigClean\(j\) : null/.test(src), 'an ok payload is cleaned (calls filtered) before storage; ok:false still clears');
  });
  console.log(`world-navi-payload-shape: ${pass} passed, ${fail} failed`);
})();
