'use strict';
// tools/tests/world-markets-unknown-change.test.cjs — a missing 24h change reads UNKNOWN, never 0%.
// Backend /api/markets/tickers|ohlc|stocks must return null when the upstream change is absent or
// non-finite (a real 0 stays 0), and every in-realm consumer must render that null as unknown —
// no "+0.00%", no green up-arrow, no crash. Run: node tools/tests/world-markets-unknown-change.test.cjs
const path = require('path'), fs = require('fs'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'express')) && !fs.existsSync(path.join(ROOT, 'backend', 'node_modules', 'express'))) { console.log('SKIP: express missing (no node_modules in checkout; run npm ci) — 0 tests run'); process.exit(0); }
let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

// ── backend: stub upstream fetch, boot the real router ──
const CG_TICKERS = [
  { symbol: 'btc', name: 'Bitcoin', current_price: 59332, price_change_percentage_24h: 1.234, market_cap: 1, image: '' },
  { symbol: 'eth', name: 'Ethereum', current_price: 2100.5, market_cap: 1, image: '' },              // field absent
  { symbol: 'sol', name: 'Solana', current_price: 121.25, price_change_percentage_24h: null, market_cap: 1, image: '' },
  { symbol: 'ada', name: 'Cardano', current_price: 0.5, price_change_percentage_24h: 0, market_cap: 1, image: '' }, // real flat
];
global.fetch = async (url) => {
  const u = String(url);
  const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (u.includes('/coins/markets')) return ok(CG_TICKERS);
  if (u.includes('/coins/bitcoin/ohlc')) return ok([[1, 100, 110, 90, 105], [2, 105, 120, 100, 110]]);
  if (u.includes('/coins/ethereum/ohlc')) return ok([]);
  if (u.includes('finance.yahoo.com')) {
    if (u.includes('SPY')) return ok({ chart: { result: [{ meta: { regularMarketPrice: 690.1, previousClose: 685, marketState: 'REGULAR' }, indicators: { quote: [{ close: [680, 690.1] }] } }] } });
    if (u.includes('QQQ')) return ok({ chart: { result: [{ meta: { regularMarketPrice: 500, marketState: 'REGULAR' }, indicators: { quote: [{ close: [500] }] } }] } }); // no previous close anywhere
    return ok({ chart: { result: [{ meta: null, indicators: { quote: [{ close: [] }] } }] } });
  }
  throw new Error('unexpected fetch ' + u);
};
const express = require(fs.existsSync(path.join(ROOT, 'node_modules', 'express')) ? path.join(ROOT, 'node_modules', 'express') : path.join(ROOT, 'backend', 'node_modules', 'express'));
const app = express(); app.use(require(path.join(ROOT, 'backend', 'markets-routes.js')));

(async () => {
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  // http.get directly — global.fetch is the upstream stub above
  const get = (p) => new Promise((resolve, reject) => { require('http').get(base + p, (res) => { let d = ''; res.on('data', c => d += c); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject); });

  await test('tickers: absent/null 24h change → null, real values rounded, real 0 stays 0', async () => {
    const j = await get('/api/markets/tickers?ids=btc,eth,sol,ada');
    const by = Object.fromEntries(j.tickers.map(t => [t.symbol, t]));
    assert.strictEqual(by.BTC.change24h, 1.23);
    assert.strictEqual(by.ETH.change24h, null, 'absent field must be null, got ' + by.ETH.change24h);
    assert.strictEqual(by.SOL.change24h, null, 'null field must stay null, got ' + by.SOL.change24h);
    assert.strictEqual(by.ADA.change24h, 0, 'a real flat day stays 0');
  });

  await test('ohlc: no candles → change24h null (not a flat 0%); real candles compute as before', async () => {
    const eth = await get('/api/markets/ohlc?symbol=eth');
    assert.strictEqual(eth.change24h, null, 'empty ohlc must be null, got ' + eth.change24h);
    assert.strictEqual(eth.price, null);
    const btc = await get('/api/markets/ohlc?symbol=btc');
    assert.strictEqual(btc.change24h, 10); assert.strictEqual(btc.price, 110);
  });

  await test('stocks: no previous close → changePct null; real pair computes as before', async () => {
    const j = await get('/api/markets/stocks');
    const by = Object.fromEntries(j.data.map(t => [t.symbol, t]));
    assert.strictEqual(by.SPY.changePct, 0.74);
    assert.strictEqual(by.QQQ.changePct, null, 'missing prev close must be null, got ' + by.QQQ.changePct);
    assert.strictEqual(by.QQQ.price, 500);
  });
  srv.close();

  // ── train ticker: null change / null price must not throw or print a fake % ──
  const T = require('./_three.cjs');
  global.window = {}; require(path.join(ROOT, 'public', 'world-train-v2.js'));
  const I = window.__trainV2Internals;
  const okJson = (body) => ({ ok: true, status: 200, json: async () => body });
  await test('train ticker: null change renders price only, null price row dropped, no throw', async () => {
    const ctl = I.createTrainTicker({ now: () => 1000000, fetch: async (url) => {
      if (url.includes('/markets/tickers')) return okJson({ ok: true, tickers: [
        { symbol: 'BTC', price: 59332, change24h: null },
        { symbol: 'ETH', price: null, change24h: 1.5 },
        { symbol: 'SOL', price: 121.25, change24h: -2.5 }] });
      if (url.includes('/markets/stocks')) return okJson({ ok: true, data: [{ symbol: 'SPY', price: 690.1, changePct: null }] });
      return okJson({ ok: true, news: [{ title: 'Headline', date: '' }] });
    } });
    await ctl.refresh(1000000);
    const s = ctl.snapshot(1001000);
    const btc = s.segments.find(x => x.startsWith('BTC'));
    assert(btc && btc.includes('$59,332') && !btc.includes('%'), 'BTC segment must carry no %: ' + btc);
    assert(!s.segments.some(x => x.startsWith('ETH')), 'null-price ETH must be dropped: ' + s.segments.join('|'));
    const sol = s.segments.find(x => x.startsWith('SOL'));
    assert(sol && sol.includes('-2.5%'), 'real change still prints: ' + sol);
    const spy = s.segments.find(x => x.startsWith('SPY'));
    assert(spy && !spy.includes('%'), 'null stock change prints no %: ' + spy);
  });

  // ── canvas/DOM consumers: source pins for the unknown render ──
  const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  await test('city market wall: unknown change draws no arrow/percent', () => {
    const s = src('public/world-city-screens.js');
    assert(!/up = t\.change24h >= 0/.test(s), 'wall still treats null as up');
    assert(/24h —|change unknown/.test(s), 'wall has no unknown-change render');
  });
  await test('building chart screen: unknown change draws no +0.00% up header', () => {
    const s = src('public/world-buildings.js');
    assert(!/\(feed\.change24h \|\| 0\)/.test(s), 'chart still masks unknown as 0');
    assert(/24h —|change unknown/.test(s), 'chart has no unknown-change render');
  });
  await test('markets chart: unknown change reads unknown, not +0.00% up', () => {
    const s = src('public/markets-chart.js');
    assert(!/Number\(j\.change24h\) \|\| 0/.test(s), 'chart still masks unknown as 0');
    assert(/unknown/.test(s), 'chart has no unknown-change render');
  });
  await test('Navi already reads unknown (regression pin)', () => {
    assert(/24h change unknown/.test(src('public/world-navi.js')));
  });

  console.log('\nworld-markets-unknown-change: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})();
