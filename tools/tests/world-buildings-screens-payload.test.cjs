'use strict';
/**
 * tools/tests/world-buildings-screens-payload.test.cjs — lounge screen
 * payload seams for public/world-buildings.js (2026-12-06 buildings slice):
 * malformed feed payloads must fail closed on the building lounge screens —
 * a null news/trending/CVE row must not throw inside update() (world-main
 * calls worldBuildings.update(t) unguarded, so a screen throw aborts the
 * rest of the frame), a bad Fear & Greed score must read as no data instead
 * of a fake 0/100 gauge, and bad chart candles/price/symbol/change must not
 * throw or paint NaN geometry / 300-digit claims. Valid payloads keep the
 * exact old rendering.
 * Run: node tools/tests/world-buildings-screens-payload.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(e));
function recorder() {
  const rec = { texts: [], coords: [] };
  const ctx = new Proxy(rec, {
    get(t, p) {
      if (p === '_rec') return rec;
      if (p in t) return t[p];
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (p === 'fillText') return (txt) => { rec.texts.push(String(txt)); };
      if (p === 'lineTo' || p === 'moveTo') return (x, y) => { rec.coords.push([x, y]); };
      if (p === 'arc') return (x, y) => { rec.coords.push([x, y]); };
      return () => {};
    },
    set(t, p, v) { t[p] = v; return true; },
  });
  return ctx;
}
const el = () => {
  const ctx = recorder();
  return { style: {}, width: 512, height: 320, appendChild() {}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [], getContext: () => ctx };
};
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
global.Image = class { constructor() { setTimeout(() => { if (this.onerror) this.onerror(); }, 0); } };
const payloads = {};
let fetchCount = 0;
global.fetch = (url, opts) => {
  fetchCount++;
  let body = {};
  if (typeof url === 'string' && url.indexOf('/api/markets/ohlc') === 0) {
    const sym = url.split('symbol=')[1];
    body = (payloads.coins && payloads.coins[sym]) || {};
  } else if (url === '/api/news/crypto') body = payloads.news || {};
  else if (url === '/api/tools/run') {
    const tool = JSON.parse(opts.body).tool;
    body = payloads[tool] || {};
  }
  return Promise.resolve({ ok: true, json: async () => body });
};
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-buildings.js'));

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const settle = () => new Promise((r) => setTimeout(r, 15));
let clock = 1000;
const nextT = () => (clock += 100);

(async () => {
  const scene = new THREE.Scene();
  const B = global.buildWorldBuildings(THREE, scene, global.WORLD_LAYOUT, () => 23.34, null, null);
  await B.whenReady;
  const S = global.__nexusScreens;
  assert.ok(S && S.lounges.length > 0, 'screen state not exposed');
  const screen = (kind, coin, mode) => {
    for (const lg of S.lounges) for (const s of lg.screens)
      if (s.kind === kind && (coin === undefined || s.coin === coin) && (mode === undefined || s.mode === mode)) return s;
    return null;
  };
  const clear = (s) => { s.ctx._rec.texts.length = 0; s.ctx._rec.coords.length = 0; };
  const texts = (s) => s.ctx._rec.texts;
  const hasText = (s, want) => texts(s).some((t) => t.indexOf(want) >= 0);

  // ── valid payloads keep the exact old rendering ────────────────────────
  payloads.coins = { bitcoin: { ok: true, symbol: 'BTC', price: 100000, change24h: 2.5, candles: [{ c: 99000 }, { c: 99500 }, { c: 100000 }] },
                     ethereum: { ok: true, symbol: 'ETH', price: 3000, change24h: -1.25, candles: [{ c: 3100 }, { c: 3000 }] },
                     solana: { ok: true, symbol: 'SOL', price: 150.5, change24h: 0, candles: [{ c: 140 }, { c: 150.5 }] } };
  const chart = screen('chart', 'bitcoin'); clear(chart);
  S.fetchCat('coins', nextT()); await settle();
  test('valid chart draws symbol, price and change', () => {
    assert.ok(hasText(chart, 'BTC'), JSON.stringify(texts(chart)));
    assert.ok(hasText(chart, '$100,000'), JSON.stringify(texts(chart)));
    assert.ok(hasText(chart, '▲ +2.50%'), JSON.stringify(texts(chart)));
    assert.ok(chart.ctx._rec.coords.every(([x, y]) => isFinite(x) && isFinite(y)), 'valid chart coords must be finite');
  });

  payloads.get_fear_greed = { ok: true, result: { today: { score: '42', label: 'Fear' } } };
  const fear = screen('fear'); clear(fear);
  S.fetchCat('fear', nextT()); await settle();
  test('valid fear gauge draws score and label', () => {
    assert.ok(texts(fear).includes('42'), JSON.stringify(texts(fear)));
    assert.ok(texts(fear).includes('FEAR'), JSON.stringify(texts(fear)));
  });

  payloads.news = { ok: true, source: 'TESTWIRE', news: [{ title: 'Real headline' }] };
  const newsLg = S.lounges.find((l) => l.screens.some((s) => s.kind === 'news'));
  const news = newsLg.screens.find((s) => s.kind === 'news');
  global._playerPos = { x: newsLg.pos.x, y: 23.34, z: newsLg.pos.z };
  clear(news);
  S.fetchCat('news', nextT()); await settle();
  S.tick(nextT());
  test('valid news ticker draws the headline', () => assert.ok(hasText(news, 'Real headline'), JSON.stringify(texts(news))));

  payloads.get_trending = { ok: true, result: [{ name: 'Bitcoin', symbol: 'btc' }] };
  const trend = screen('trending'); clear(trend);
  S.fetchCat('trending', nextT()); await settle();
  test('valid trending draws name and symbol', () => {
    assert.ok(hasText(trend, 'Bitcoin'), JSON.stringify(texts(trend)));
    assert.ok(hasText(trend, 'BTC'), JSON.stringify(texts(trend)));
  });

  payloads.cve_lookup = { ok: true, result: { query: 'openssl', count: 1, cves: [{ cve: 'CVE-2026-1', cvss: 9.8, severity: 'critical' }] } };
  const cveBoard = screen('cve', undefined, 'board'); clear(cveBoard);
  S.fetchCat('cve', nextT()); await settle();
  test('valid CVE board draws the CVE id', () => assert.ok(hasText(cveBoard, 'CVE-2026-1'), JSON.stringify(texts(cveBoard))));

  // ── malformed payloads fail closed ─────────────────────────────────────
  payloads.news = { ok: true, source: 'TESTWIRE', news: [null, 'junk', { title: 'Second headline' }] };
  clear(news);
  const uh0 = unhandled.length;
  S.fetchCat('news', nextT()); await settle();
  let tickThrew = null;
  try { S.tick(nextT()); } catch (e) { tickThrew = e; }
  test('null news row: no throw, valid headline still draws', () => {
    assert.strictEqual(tickThrew, null, 'tick threw: ' + (tickThrew && tickThrew.message));
    assert.strictEqual(unhandled.length, uh0, 'fetch redraw rejected: ' + (unhandled[uh0] && unhandled[uh0].message));
    assert.ok(hasText(news, 'Second headline'), JSON.stringify(texts(news)));
  });
  test('buildings update survives poisoned news data', () => {
    B.update(nextT()); // must not throw
  });

  payloads.get_trending = { ok: true, result: [null, { name: 'Ethereum', symbol: 'eth' }] };
  clear(trend);
  const uh1 = unhandled.length;
  S.fetchCat('trending', nextT()); await settle();
  test('null trending row: no throw, valid row draws', () => {
    assert.strictEqual(unhandled.length, uh1, 'redraw rejected: ' + (unhandled[uh1] && unhandled[uh1].message));
    assert.ok(hasText(trend, 'Ethereum'), JSON.stringify(texts(trend)));
  });

  payloads.cve_lookup = { ok: true, result: { query: 'openssl', count: 2, cves: [null, { cve: 'CVE-2026-2', cvss: 7.5, severity: 'high' }] } };
  clear(cveBoard);
  const cveScroll = screen('cve', undefined, 'scroll'); clear(cveScroll);
  const uh2 = unhandled.length;
  S.fetchCat('cve', nextT()); await settle();
  const cveLg = S.lounges.find((l) => l.screens.some((s) => s.kind === 'cve'));
  global._playerPos = { x: cveLg.pos.x, y: 23.34, z: cveLg.pos.z };
  let cveThrew = null;
  try { S.tick(nextT()); } catch (e) { cveThrew = e; }
  test('null CVE row: no throw on board or scroll, valid row draws', () => {
    assert.strictEqual(cveThrew, null, 'tick threw: ' + (cveThrew && cveThrew.message));
    assert.strictEqual(unhandled.length, uh2, 'redraw rejected: ' + (unhandled[uh2] && unhandled[uh2].message));
    assert.ok(hasText(cveBoard, 'CVE-2026-2'), JSON.stringify(texts(cveBoard)));
  });

  payloads.get_fear_greed = { ok: true, result: { today: { score: 'abc', label: 'Fear' } } };
  clear(fear);
  S.fetchCat('fear', nextT()); await settle();
  test('non-numeric fear score reads as no data, never a fake 0', () => {
    assert.ok(!texts(fear).includes('0'), 'fake 0 gauge drawn: ' + JSON.stringify(texts(fear)));
    assert.ok(hasText(fear, 'offline') || texts(fear).includes('42'), 'expected offline placeholder or last-good 42: ' + JSON.stringify(texts(fear)));
  });

  payloads.get_fear_greed = { ok: true, result: { today: { score: 9999, label: 'Greed' } } };
  clear(fear);
  S.fetchCat('fear', nextT()); await settle();
  test('out-of-range fear score is not clamped into a fake 100', () => {
    assert.ok(!texts(fear).includes('100'), 'fake 100 gauge drawn: ' + JSON.stringify(texts(fear)));
  });

  payloads.get_fear_greed = { ok: true, result: { today: { score: 55, label: 42 } } };
  clear(fear);
  const uh3 = unhandled.length;
  S.fetchCat('fear', nextT()); await settle();
  test('non-string fear label does not throw, score draws', () => {
    assert.strictEqual(unhandled.length, uh3, 'redraw rejected: ' + (unhandled[uh3] && unhandled[uh3].message));
    assert.ok(texts(fear).includes('55'), JSON.stringify(texts(fear)));
  });

  payloads.coins.bitcoin = { ok: true, symbol: 'BTC', price: null, change24h: 1.5, candles: [{ c: 100 }, { c: 110 }] };
  clear(chart);
  const uh4 = unhandled.length;
  S.fetchCat('coins', nextT()); await settle();
  test('null chart price does not throw, last close is shown', () => {
    assert.strictEqual(unhandled.length, uh4, 'redraw rejected: ' + (unhandled[uh4] && unhandled[uh4].message));
    assert.ok(hasText(chart, '$110.00'), JSON.stringify(texts(chart)));
  });

  payloads.coins.bitcoin = { ok: true, symbol: 42, price: 120, change24h: 1e308, candles: [null, { c: 'x' }, { c: 100 }, { c: 120 }] };
  clear(chart);
  const uh5 = unhandled.length;
  S.fetchCat('coins', nextT()); await settle();
  test('bad candle rows, symbol and huge change fail closed', () => {
    assert.strictEqual(unhandled.length, uh5, 'redraw rejected: ' + (unhandled[uh5] && unhandled[uh5].message));
    assert.ok(hasText(chart, 'BITCOIN'), 'symbol fallback missing: ' + JSON.stringify(texts(chart)));
    assert.ok(hasText(chart, '24h —'), 'huge change must read unknown: ' + JSON.stringify(texts(chart)));
    assert.ok(!texts(chart).some((t) => t.length > 40), 'oversized claim text: ' + JSON.stringify(texts(chart)));
    assert.ok(chart.ctx._rec.coords.every(([x, y]) => isFinite(x) && isFinite(y)), 'chart coords must stay finite');
  });

  payloads.coins.bitcoin = { ok: true, symbol: 'BTC', price: 100, change24h: 0, candles: [{ c: 100 }] };
  clear(chart);
  S.fetchCat('coins', nextT()); await settle();
  test('single-candle chart is rejected at ingestion, no NaN geometry', () => {
    assert.strictEqual(S.data.coinErr.bitcoin, true, 'single-candle payload must set the error flag');
    assert.ok(chart.ctx._rec.coords.every(([x, y]) => isFinite(x) && isFinite(y)), 'NaN chart geometry: ' + JSON.stringify(chart.ctx._rec.coords));
  });

  test('prototype-named fetch category fires nothing and does not throw', () => {
    const fc = fetchCount;
    S.fetchCat('constructor', nextT());
    assert.strictEqual(fetchCount, fc, 'prototype category must not fetch');
  });

  console.log(`world-buildings-screens-payload: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('TEST ERROR', e); process.exit(2); });
