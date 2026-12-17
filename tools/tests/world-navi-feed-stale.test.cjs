// node tools/tests/world-navi-feed-stale.test.cjs — Navi MARKETS feed staleness honesty (2026-12-04):
// last-good feed/signal data may stay on screen while a refresh fails, but it must read STALE,
// never "Feed live" / LIVE CALLS. A server ok:false answer stays authoritative (clears signals).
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
  await t('feeds: fresh success reads ready and not stale, okAt is the success time', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: [{ symbol: 'SOL', price: 200, change24h: 1 }] }) }), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.state, 'ready');
    assert.strictEqual(s.stale, false, 'fresh read must not be stale');
    assert.strictEqual(s.okAt, 1000000, 'okAt records the successful read');
    assert.strictEqual(s.data[0].symbol, 'SOL');
  });
  await t('feeds: failed refresh keeps last-good data but marks it stale, okAt unchanged', async () => {
    const nowRef = { now: 1000000 };
    let failFetch = false;
    const F = loadFeeds(() => failFetch ? Promise.reject(new Error('down')) : Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: [{ symbol: 'SOL', price: 200, change24h: 1 }] }) }), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.state, 'ready');
    failFetch = true; nowRef.now += 61000; // past the 60 s tickers ttl
    F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.data[0].symbol, 'SOL', 'last-good data stays available');
    assert.strictEqual(s.stale, true, 'failed refresh must mark the kept data stale');
    assert.strictEqual(s.okAt, 1000000, 'a failed attempt must not move the last-success time');
  });
  await t('feeds: recovery clears stale and moves okAt', async () => {
    const nowRef = { now: 1000000 };
    let failFetch = false;
    const F = loadFeeds(() => failFetch ? Promise.reject(new Error('down')) : Promise.resolve({ ok: true, json: async () => ({ ok: true, tickers: [{ symbol: 'SOL', price: 201, change24h: 2 }] }) }), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    failFetch = true; nowRef.now += 61000; F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.stale, true);
    failFetch = false; nowRef.now += 61000; F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.stale, false, 'successful refresh clears stale');
    assert.strictEqual(s.okAt, 1122000);
    assert.strictEqual(s.data[0].price, 201);
  });
  await t('feeds: failure with no prior success reads offline, never stale-ready', async () => {
    const nowRef = { now: 1000000 };
    const F = loadFeeds(() => Promise.reject(new Error('down')), nowRef);
    const s = F.get('tickers'); await tick(); await tick();
    assert.strictEqual(s.state, 'offline');
    assert.strictEqual(s.data, null);
    assert.strictEqual(s.stale, false);
    assert.strictEqual(s.okAt, 0);
  });
  await t('navi: feed word reads stale, not live, on a stale ready feed', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.feed === 'function', 'mkFmt.feed helper exported');
    assert.strictEqual(N.mkFmt.feed({ state: 'ready', stale: false }), 'Feed live');
    assert.strictEqual(N.mkFmt.feed({ state: 'ready', stale: true }), 'Feed stale');
    assert.strictEqual(N.mkFmt.feed({ state: 'offline', stale: false }), 'Feed offline');
    assert.strictEqual(N.mkFmt.feed({ state: 'loading', stale: false }), 'Feed loading');
    assert.strictEqual(N.mkFmt.feed(null), 'Feed loading');
  });
  await t('navi: signal word reads STALE over LIVE when the last refresh failed', async () => {
    const N = loadNavi();
    assert(N.mkFmt && typeof N.mkFmt.sigWord === 'function', 'mkFmt.sigWord helper exported');
    assert.strictEqual(N.mkFmt.sigWord({ live: true }, false), 'LIVE');
    assert.strictEqual(N.mkFmt.sigWord({ live: false }, false), 'FREE PREVIEW');
    assert.strictEqual(N.mkFmt.sigWord({ live: true }, true), 'STALE');
    assert.strictEqual(N.mkFmt.sigWord({ live: false }, true), 'STALE');
    assert.strictEqual(N.mkFmt.sigWord(null, true), null);
  });
  await t('navi: markets status and signal surfaces use the stale words', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(src.includes('feedWordOf(T)'), 'markets status must derive its feed word from the stale-aware helper');
    assert(src.includes('sigWord(d, SIG.stale)'), 'signals title must use the stale-aware word');
    assert(src.includes('STALE — LAST GOOD READ'), 'signals detail must label kept calls as the last good read');
    assert(!src.includes("T.state === 'ready' ? 'Feed live'"), 'the old always-live feed word must be gone');
  });
  await t('navi: signal refresh failure keeps last-good calls marked stale; server ok:false still clears', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(src.includes('SIG.stale = !!SIG.data'), 'transport failure keeps last-good data flagged stale');
    assert(src.includes('SIG.data = j && j.ok ? sigClean(j) : null'), 'a server ok:false answer stays authoritative and clears (ok payloads are shape-cleaned first)');
    assert(src.includes("SIG.state === 'error' && Date.now() - SIG.at < 15000"), 'failed signal refresh is paced, not retried on every render');
  });
  console.log(`world-navi-feed-stale: ${pass} passed, ${fail} failed`);
})();
