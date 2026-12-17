// node tools/tests/world-navi-news-honesty.test.cjs — Navi market-feed staleness honesty end to end (2026-12-05):
// a server cache fallback must read STALE (never fresh), stale news must never read LIVE,
// symbol-tied headlines match on ticker/coin-name words (not substrings), and a bad or
// future headline date reads "age unknown" instead of a fake age.
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'express')) && !fs.existsSync(path.join(ROOT, 'backend', 'node_modules', 'express'))) { console.log('SKIP: express missing (no node_modules in checkout; run npm ci) — 0 tests run'); process.exit(0); }
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const tick = () => new Promise(r => setImmediate(r));

// ── backend: real router over HTTP, upstream stubbed, clock controlled ──
const T0 = 1700000000000;
let nowMs = T0, upstreamDown = false;
const realNow = Date.now;
Date.now = () => nowMs;
const okJson = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const RSS = '<rss><channel><item><title>Bitcoin rallies</title><link>https://example.invalid/btc</link><pubDate>Wed, 05 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>';
global.fetch = async (url) => {
  const u = String(url);
  if (upstreamDown) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
  if (u.includes('/coins/markets')) return okJson([{ symbol: 'btc', name: 'Bitcoin', current_price: 100, price_change_percentage_24h: 1, market_cap: 1, image: '' }]);
  if (u.includes('/search/trending')) return okJson({ coins: [{ item: { symbol: 'sol', name: 'Solana', market_cap_rank: 5 } }] });
  if (u.includes('cointelegraph.com/rss')) return { ok: true, status: 200, text: async () => RSS, json: async () => ({}) };
  throw new Error('unexpected fetch ' + u);
};
const express = require(fs.existsSync(path.join(ROOT, 'node_modules', 'express')) ? path.join(ROOT, 'node_modules', 'express') : path.join(ROOT, 'backend', 'node_modules', 'express'));
const app = express(); app.use(require(path.join(ROOT, 'backend', 'markets-routes.js')));
const get = (base, p) => new Promise((resolve, reject) => { require('http').get(base + p, (res) => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject); });

function loadFeeds(fetchImpl, nowRef) {
  const ctx = { console, setInterval: () => 0, clearInterval: () => {}, fetch: fetchImpl };
  ctx.window = ctx;
  ctx.Date = { now: () => nowRef.now };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-live-feeds.js'), 'utf8'), ctx);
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
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-navi.js'), 'utf8'), ctx);
  return ctx.Navi;
}

(async () => {
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;

  await t('backend tickers: fresh read carries stale:false and its cache time', async () => {
    const j = await get(base, '/api/markets/tickers?ids=btc');
    assert.strictEqual(j.ok, true);
    assert.strictEqual(j.stale, false, 'fresh tickers must say stale:false, got ' + j.stale);
    assert.strictEqual(j.cachedAt, T0, 'cachedAt is the fetch time');
    assert.strictEqual(j.tickers[0].symbol, 'BTC');
  });
  await t('backend tickers: upstream down after TTL serves cache as stale, never fresh', async () => {
    upstreamDown = true; nowMs = T0 + 61000;
    const j = await get(base, '/api/markets/tickers?ids=btc');
    assert.strictEqual(j.ok, true, 'cache fallback still answers');
    assert.strictEqual(j.stale, true, 'cache fallback must read stale, got ' + j.stale);
    assert.strictEqual(j.cachedAt, T0, 'cachedAt stays at the original fetch');
    assert.strictEqual(j.tickers[0].symbol, 'BTC', 'last-good tickers preserved');
  });
  await t('backend news: fresh RSS carries stale:false; upstream down after TTL reads stale', async () => {
    upstreamDown = false; nowMs = T0 + 62000;
    const fresh = await get(base, '/api/news/crypto');
    assert.strictEqual(fresh.stale, false, 'fresh news must say stale:false, got ' + fresh.stale);
    assert.strictEqual(fresh.cachedAt, T0 + 62000);
    assert.strictEqual(fresh.news[0].title, 'Bitcoin rallies');
    upstreamDown = true; nowMs = T0 + 62000 + 300001;
    const stale = await get(base, '/api/news/crypto');
    assert.strictEqual(stale.ok, true);
    assert.strictEqual(stale.stale, true, 'cached news fallback must read stale, got ' + stale.stale);
    assert.strictEqual(stale.cachedAt, T0 + 62000, 'cachedAt stays at the RSS fetch');
    assert.strictEqual(stale.news[0].title, 'Bitcoin rallies', 'last-good headlines preserved');
  });
  await t('backend trending: upstream down after TTL serves cache as stale', async () => {
    upstreamDown = false; nowMs = T0 + 363000;
    const fresh = await get(base, '/api/markets/trending');
    assert.strictEqual(fresh.stale, false, 'fresh trending must say stale:false, got ' + fresh.stale);
    upstreamDown = true; nowMs = T0 + 363000 + 300001;
    const stale = await get(base, '/api/markets/trending');
    assert.strictEqual(stale.stale, true, 'cached trending fallback must read stale, got ' + stale.stale);
    assert.strictEqual(stale.cachedAt, T0 + 363000);
  });
  srv.close();
  Date.now = realNow;

  await t('feeds: a server stale answer marks the feed stale with the server cache time', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, stale: true, cachedAt: 900000, news: [{ title: 'Bitcoin rallies', date: '' }] }) }), nowRef);
    const s = F.get('news'); await tick(); await tick();
    assert.strictEqual(s.state, 'ready');
    assert.strictEqual(s.stale, true, 'server-stale data must not read fresh');
    assert.strictEqual(s.okAt, 900000, 'okAt is the server cache time, not the attempt time');
    assert.strictEqual(s.data[0].title, 'Bitcoin rallies');
  });
  await t('feeds: a server fresh answer clears stale and stamps okAt at the read', async () => {
    const nowRef = { now: 1000000 };
    let staleAnswer = true;
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => staleAnswer
      ? { ok: true, stale: true, cachedAt: 900000, news: [{ title: 'Old', date: '' }] }
      : { ok: true, stale: false, cachedAt: 1301000, news: [{ title: 'New', date: '' }] } }), nowRef);
    const s = F.get('news'); await tick(); await tick();
    assert.strictEqual(s.stale, true);
    staleAnswer = false; nowRef.now = 1301000; F.get('news'); await tick(); await tick();
    assert.strictEqual(s.stale, false, 'fresh server answer clears stale');
    assert.strictEqual(s.okAt, 1301000);
    assert.strictEqual(s.data[0].title, 'New');
  });
  await t('feeds: a malformed tickers payload reads as an empty list, never a crash shape', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: { symbol: 'BTC' } }) }), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    assert(Array.isArray(s.data), 'tickers data must stay an array');
    assert.strictEqual(s.data.length, 0);
  });

  await t('navi: news word reads STALE over LIVE on a stale ready feed', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.newsWord === 'function', 'mkFmt.newsWord helper exported');
    assert.strictEqual(N.mkFmt.newsWord({ state: 'ready', stale: false }), 'LIVE');
    assert.strictEqual(N.mkFmt.newsWord({ state: 'ready', stale: true }), 'STALE');
    assert.strictEqual(N.mkFmt.newsWord({ state: 'offline', stale: false }), 'WORLD ONLY (feed offline)');
    assert.strictEqual(N.mkFmt.newsWord({ state: 'loading', stale: false }), 'LOADING');
    assert.strictEqual(N.mkFmt.newsWord(null), 'LOADING');
  });
  await t('navi: headline age fails closed on bad and future dates, valid ages unchanged', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.newsAge === 'function', 'mkFmt.newsAge helper exported');
    assert.strictEqual(N.mkFmt.newsAge('not-a-date'), 'age unknown');
    assert.strictEqual(N.mkFmt.newsAge(''), 'age unknown');
    assert.strictEqual(N.mkFmt.newsAge(new Date(Date.now() + 3600000).toISOString()), 'age unknown', 'a future-dated headline must not read 0 min ago');
    assert.strictEqual(N.mkFmt.newsAge(new Date(Date.now() - 30 * 60000).toISOString()), '30 min ago');
    assert.strictEqual(N.mkFmt.newsAge(new Date(Date.now() - 5 * 3600000).toISOString()), '5 h ago');
  });
  await t('navi: symbol-tied headlines match ticker and coin-name words, not substrings', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.newsMatch === 'function', 'mkFmt.newsMatch helper exported');
    const m = N.mkFmt.newsMatch;
    assert.strictEqual(m('Bitcoin rallies to a record', 'BTC'), true, 'coin name matches its ticker');
    assert.strictEqual(m('BTC ETF inflows rise', 'BTC'), true);
    assert.strictEqual(m('Solana network upgrade ships', 'SOL'), true);
    assert.strictEqual(m('Consolidation continues across markets', 'SOL'), false, 'SOL inside a word must not match');
    assert.strictEqual(m('Canada markets open higher', 'ADA'), false, 'ADA inside Canada must not match');
    assert.strictEqual(m('Cardano upgrade approved', 'ADA'), true);
    assert.strictEqual(m('$ETH breakout watch', 'ETH'), true, 'cashtag matches');
    assert.strictEqual(m('Ethereum staking yields climb', 'ETH'), true);
    assert.strictEqual(m('Weather derivatives volume grows', 'ETH'), false, 'ETHER inside WEATHER must not match');
    assert.strictEqual(m('Avalanche subnet launches', 'AVAX'), true);
    assert.strictEqual(m('', 'BTC'), false);
    assert.strictEqual(m(null, 'BTC'), false);
    assert.strictEqual(m('Bitcoin rallies', ''), false);
    assert.strictEqual(m('Bitcoin rallies', null), false);
  });
  await t('navi: news surfaces use the stale-aware word and note; trending head labels stale', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'public/world-navi.js'), 'utf8');
    assert(src.includes('newsWord(N)'), 'news title must derive from the stale-aware helper');
    assert(!src.includes("N.state === 'ready' ? 'LIVE'"), 'the old always-LIVE news title must be gone');
    assert(src.includes('last good headlines'), 'news detail must label kept headlines as the last good read');
    assert(src.includes("R.stale ? ' · STALE'"), 'trending head must label a stale read');
    assert(src.includes('newsMatch(n.title, sym)'), 'symbol news must use the word matcher');
  });

  console.log(`world-navi-news-honesty: ${pass} passed, ${fail} failed`);
})();
