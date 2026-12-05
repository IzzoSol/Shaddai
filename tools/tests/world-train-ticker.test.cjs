'use strict';
// tools/tests/world-train-ticker.test.cjs — train ticker data honesty + corridor doors + surfaces.
// Run: node tools/tests/world-train-ticker.test.cjs
const path = require('path'), assert = require('assert');
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
global.window = {}; require(path.join(__dirname, '..', '..', 'public', 'world-train-v2.js'));
let pass = 0, fail = 0;
const test = (n, f) => { try { const r = f(); if (r && r.then) return r.then(() => { pass++; console.log('  ok  ' + n); }, e => { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); }); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const I = window.__trainV2Internals;
const g = window.buildMaglevTrainV2({ THREE: T }), ud = g.userData;

test('ticker bands on both sides of every car, terminals + corridor doors present', () => {
  let bands = 0, terms = 0, panels = 0;
  g.traverse(o => { if (o.userData && o.userData.tickerBand) bands++; if (o.userData && o.userData.terminal) terms++; if (o.userData && o.userData.corridorDoorIdx != null) panels++; });
  assert.strictEqual(bands, 8); assert.strictEqual(terms, 3); assert.strictEqual(ud.terminals.length, 3);
  assert.strictEqual(ud.corridorDoors.length, 6); assert(panels >= 12);
});

test('seat points unchanged by the seat upgrade (154 seats, 2 pilots)', () => {
  assert.strictEqual(ud.seats.length, 154);
  assert.strictEqual(ud.seats.filter(s => s.pilot).length, 2);
});

test('triangle budget still < 40k with ticker + doors + richer seats', () => {
  let tris = 0; g.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); });
  assert(tris < 40000, tris);
});

test('corridorSolid: closed door blocks centre, open passes, off-doorway unaffected', () => {
  const doors = [{ z: 10, open: 0 }, { z: 20, open: 1 }];
  assert.strictEqual(I.corridorSolid(doors, 0, 10, 0.24), true);
  assert.strictEqual(I.corridorSolid(doors, 0, 20, 0.24), false);
  assert.strictEqual(I.corridorSolid(doors, 1.2, 10, 0.24), false);
  assert.strictEqual(I.corridorSolid(doors, 0, 14, 0.24), false);
  doors[0].open = 0.5; assert.strictEqual(I.corridorSolid(doors, 0, 10, 0.24), true);
});

function okJson(body) { return { ok: true, status: 200, json: async () => body }; }
const GOOD = {
  crypto: { ok: true, tickers: [{ symbol: 'BTC', price: 59332, change24h: 1.2 }, { symbol: 'ETH', price: 2100.5, change24h: -0.4 }, { symbol: 'SOL', price: 121.25, change24h: 3.1 }] },
  stocks: { ok: true, data: [{ symbol: 'SPY', price: 690.1, changePct: 0.3, type: 'stock' }, { symbol: 'NVDA', price: 180.2, changePct: -1.1, type: 'stock' }, { symbol: 'GC=F', price: 2400, changePct: 0.1, type: 'commodity' }] },
  news: { ok: true, source: 'Cointelegraph', news: [{ title: 'Bitcoin holds above support', date: 'Sat, 28 Nov 2026 23:00:00 +0000' }] }
};
function fetchFor(map, counter) {
  return async (url) => { if (counter) counter.n++; if (url.includes('/markets/tickers')) return okJson(map.crypto); if (url.includes('/markets/stocks')) return okJson(map.stocks); if (url.includes('/news/crypto')) return okJson(map.news); throw new Error('unexpected ' + url); };
}

(async () => {
  await test('fresh fetch → LIVE with real segments (BTC, NVDA, headline; commodity filtered)', async () => {
    const t0 = 1000000, ctl = I.createTrainTicker({ fetch: fetchFor(GOOD), now: () => t0 });
    await ctl.refresh(t0);
    const s = ctl.snapshot(t0 + 1000);
    assert.strictEqual(s.state, 'live'); assert.strictEqual(s.sources.crypto.state, 'live');
    assert(s.segments.some(x => x.startsWith('BTC $59,332')), s.segments.join('|'));
    assert(s.segments.some(x => x.startsWith('NVDA $180.20')), s.segments.join('|'));
    assert(s.segments.some(x => x.includes('Bitcoin holds above support')));
    assert(!s.segments.some(x => x.includes('GC=F')));
  });

  await test('failed refresh after success → STALE keeps last real values', async () => {
    const t0 = 2000000; let fail = false;
    const ctl = I.createTrainTicker({ fetch: async (u) => { if (fail) throw new Error('down'); return fetchFor(GOOD)(u); }, now: () => t0 });
    await ctl.refresh(t0); fail = true;
    await ctl.refresh(t0 + 400000);
    const s = ctl.snapshot(t0 + 400000);
    assert.strictEqual(s.state, 'stale'); assert(s.segments.some(x => x.startsWith('BTC ')));
  });

  await test('no data + fetch failure → UNAVAILABLE, no invented numbers', async () => {
    const ctl = I.createTrainTicker({ fetch: async () => { throw new Error('offline'); }, now: () => 3000000 });
    await ctl.refresh(3000000);
    const s = ctl.snapshot(3000000);
    assert.strictEqual(s.state, 'unavailable'); assert.strictEqual(s.segments.length, 0);
    assert(!/\$\d/.test(s.text), s.text);
  });

  await test('429 stops the source for the session (no retry fetch)', async () => {
    const counter = { n: 0 };
    const ctl = I.createTrainTicker({ fetch: async () => { counter.n++; return { ok: false, status: 429, json: async () => ({}) }; }, now: () => 4000000 });
    await ctl.refresh(4000000); const n1 = counter.n;
    await ctl.refresh(4000000 + 3600000);
    assert.strictEqual(counter.n, n1); assert.strictEqual(ctl.snapshot(4000000).sources.crypto.stopped, true);
  });

  await test('settings: category off drops its segments; cycleMode walks all→crypto→stocks→news→off', async () => {
    const t0 = 5000000, ctl = I.createTrainTicker({ fetch: fetchFor(GOOD), now: () => t0 });
    await ctl.refresh(t0);
    ctl.setSettings({ stocks: false });
    assert(!ctl.snapshot(t0).segments.some(x => x.startsWith('NVDA ')));
    ctl.setSettings({ stocks: true });
    assert.strictEqual(ctl.cycleMode(), 'crypto'); assert.strictEqual(ctl.cycleMode(), 'stocks');
    assert.strictEqual(ctl.cycleMode(), 'news'); assert.strictEqual(ctl.cycleMode(), 'off');
    assert.strictEqual(ctl.snapshot(t0).state, 'off');
  });

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
