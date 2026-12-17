// node tools/tests/world-navi-markets-finite.test.cjs — Navi MARKETS + Agent Markets paper money path (2026-12-04):
// bad numbers fail closed. A NaN/negative paper amount must never pass the mandate gate, poison or inflate
// paper cash, or render as a sourced price/change/signal. Valid paths stay bit-identical.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

function fetchStub(url, opts) {
  const u = String(url);
  if (u.indexOf('api.coingecko.com') >= 0) return Promise.resolve({ ok: true, json: async () => ({ ethereum: { usd: 3000 } }) });
  if (u.indexOf('api.hyperliquid.xyz') >= 0) {
    if (opts && String(opts.body || '').indexOf('xyz') >= 0) return Promise.reject(new Error('no xyz dex in stub'));
    return Promise.resolve({ ok: true, json: async () => ([{ universe: [{ name: 'BTC', maxLeverage: 50 }] }, [{ markPx: '100', prevDayPx: '90', funding: '0.0001', openInterest: '10', dayNtlVlm: '1000' }]]) });
  }
  return Promise.reject(new Error('offline stub: ' + u));
}
function loadAM() {
  const store = {};
  const ctx = { console, setTimeout, clearTimeout, fetch: fetchStub };
  ctx.window = ctx;
  ctx.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  ctx.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => ({}), createElement: () => ({ style: {}, appendChild() {} }), head: { appendChild() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/js/agent-markets.js', 'utf8'), ctx);
  return ctx.shdAgentMarkets;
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
  await t('AM valid paper propose + PayBox approve fills and debits cash exactly', async () => {
    const AM = loadAM(); const s = AM.state(); assert.strictEqual(s.cash, 10000);
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 100);
    assert(r.proposal && r.proposal.status === 'pending-paybox', 'proposal pending');
    assert.strictEqual(r.proposal.price, 3000); assert(Math.abs(r.proposal.qty - 100 / 3000) < 1e-12);
    const d = AM.decideProposal(s, r.proposal.id, true);
    assert(d.filled, 'filled'); assert.strictEqual(s.cash, 9900);
  });
  await t('AM NaN paper amount is refused, never proposed', async () => {
    const AM = loadAM(); const s = AM.state(); const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', NaN);
    assert(r.refused, 'refused'); assert.strictEqual(s.proposals.length, 0); assert.strictEqual(s.cash, 10000);
  });
  await t('AM negative paper amount is refused (no cash from thin air)', async () => {
    const AM = loadAM(); const s = AM.state(); const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', -100);
    assert(r.refused, 'refused'); assert.strictEqual(s.proposals.length, 0); assert.strictEqual(s.cash, 10000);
  });
  await t('AM zero and Infinity paper amounts are refused', async () => {
    const AM = loadAM(); const s = AM.state();
    assert((await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 0)).refused, 'zero refused');
    assert((await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', Infinity)).refused, 'Infinity refused');
    assert.strictEqual(s.proposals.length, 0); assert.strictEqual(s.cash, 10000);
  });
  await t('AM mandate with non-finite max size refuses instead of going unlimited', async () => {
    const AM = loadAM(); const s = AM.state(); s.mandates.ZEROX.maxSizeUsd = NaN;
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 100);
    assert(r.refused, 'refused'); assert.strictEqual(s.proposals.length, 0);
  });
  await t('AM approving a NaN-amount proposal refuses and leaves cash + status untouched', async () => {
    const AM = loadAM(); const s = AM.state(); s.proposals = [{ id: 'P1', agent: 'ZEROX', venue: 'evm', pair: 'ETH', usd: NaN, qty: 1, price: 3000, status: 'pending-paybox' }];
    const d = AM.decideProposal(s, 'P1', true);
    assert(d.refused, 'refused'); assert.strictEqual(s.cash, 10000); assert.strictEqual(s.proposals[0].status, 'pending-paybox');
  });
  await t('AM approving a negative-amount proposal refuses (cash cannot increase)', async () => {
    const AM = loadAM(); const s = AM.state(); s.proposals = [{ id: 'P2', agent: 'ZEROX', venue: 'evm', pair: 'ETH', usd: -50, qty: 1, price: 3000, status: 'pending-paybox' }];
    const d = AM.decideProposal(s, 'P2', true);
    assert(d.refused, 'refused'); assert.strictEqual(s.cash, 10000); assert.strictEqual(s.proposals[0].status, 'pending-paybox');
  });
  await t('AM perp: valid open/close math unchanged', async () => {
    const AM = loadAM(); const s = AM.state(); await AM.refresh();
    const o = AM.openPerp(s, 'ZEROX', 'BTC', 'long', 100, 2);
    assert(o.pos, 'opened'); assert.strictEqual(s.cash, 9950); assert.strictEqual(o.pos.margin, 50);
    const c = AM.closePerp(s, o.pos.id);
    assert.strictEqual(c.pnl, 0); assert.strictEqual(s.cash, 10000);
  });
  await t('AM perp: NaN size and negative leverage are refused, cash untouched', async () => {
    const AM = loadAM(); const s = AM.state(); await AM.refresh();
    assert(AM.openPerp(s, 'ZEROX', 'BTC', 'long', NaN, 2).refused, 'NaN size refused');
    assert(AM.openPerp(s, 'ZEROX', 'BTC', 'long', 100, -2).refused, 'negative lev refused');
    assert(AM.openPerp(s, 'ZEROX', 'BTC', 'long', -100, 2).refused, 'negative size refused');
    assert.strictEqual(s.cash, 10000); assert.strictEqual(s.positions.length, 0);
  });
  await t('AM perp close with a tampered zero entry refuses, position + cash untouched', async () => {
    const AM = loadAM(); const s = AM.state(); await AM.refresh();
    s.positions = [{ id: 'X1', agent: 'ZEROX', market: 'BTC', side: 'long', sizeUsd: 100, lev: 2, entry: 0, margin: 50 }];
    const c = AM.closePerp(s, 'X1');
    assert(c.refused, 'refused'); assert.strictEqual(s.cash, 10000); assert.strictEqual(s.positions.length, 1);
  });

  const Navi = loadNavi(); const F = Navi && Navi.mkFmt;
  await t('Navi markets format seam is exported', async () => { assert(F && typeof F.fmt === 'function' && typeof F.change === 'function' && typeof F.money === 'function', 'mkFmt present'); });
  await t('Navi price format: valid prices unchanged', async () => {
    assert.strictEqual(F.fmt(0.5), '$0.5000'); assert.strictEqual(F.fmt(123.456), '$123.5'); assert.strictEqual(F.fmt(null), '-');
    assert.strictEqual(F.fmt(2500), '$' + Math.round(2500).toLocaleString());
  });
  await t('Navi price format: NaN/Infinity/negative/garbage read as unknown, never $NaN', async () => {
    assert.strictEqual(F.fmt(NaN), '-'); assert.strictEqual(F.fmt(Infinity), '-'); assert.strictEqual(F.fmt(-5), '-'); assert.strictEqual(F.fmt('abc'), '-');
  });
  await t('Navi 24h change: valid up/down unchanged', async () => {
    const eq = (r, s, tag) => { assert.strictEqual(r.s, s); assert.strictEqual(r.tag, tag); };
    eq(F.change(2.5), '+2.5% 24h', 'UP'); eq(F.change(-1), '-1% 24h', 'DOWN'); eq(F.change(0), '+0% 24h', 'UP');
  });
  await t('Navi 24h change: bad numbers read unknown with no UP/DOWN claim', async () => {
    [NaN, undefined, Infinity, 'abc'].forEach(v => { const r = F.change(v); assert.strictEqual(r.s, '24h change unknown', 's for ' + v); assert(r.tag !== 'UP' && r.tag !== 'DOWN', 'no direction claim for ' + v); });
  });
  await t('Navi paper money: valid unchanged, non-finite reads unknown', async () => {
    assert.strictEqual(F.money(12.3), '$12.30'); assert.strictEqual(F.money(10000), '$10000.00');
    assert.strictEqual(F.money(Infinity), 'unknown'); assert.strictEqual(F.money(NaN), 'unknown');
  });
  await t('Navi sentiment: only a real sourced value displays', async () => {
    assert.strictEqual(F.fng({ data: { value: '63' } }), '63');
    assert.strictEqual(F.fng({ data: { value: '' } }), null); assert.strictEqual(F.fng({ data: {} }), null);
    assert.strictEqual(F.fng({ data: null }), null); assert.strictEqual(F.fng({ data: { value: 'abc' } }), null);
  });
  await t('Navi signals: age/peak render only from finite numbers', async () => {
    assert.strictEqual(F.age({ ageMin: 5 }), '5 min ago'); assert.strictEqual(F.age({}), 'age unknown');
    assert.strictEqual(F.age({ ageMin: NaN }), 'age unknown'); assert.strictEqual(F.age({ ageMin: -3 }), 'age unknown');
    assert.strictEqual(F.peak({ peakMult: 2.34 }), 'peak x2.3'); assert.strictEqual(F.peak({ peakMult: NaN }), null); assert.strictEqual(F.peak({}), null);
  });
  // 2026-12-06 bounded/coercive seam: +coercion turned null/''/[]/true into $0.00/$1.00 and "+% 24h" UP
  // claims, and huge finite values overflowed peak rounding to xInfinity and expanded prices into
  // 300-digit strings. Real callers send numbers (FNG value is the one real string caller).
  await t('Navi price format: coercive and huge finite prices read unknown, valid boundary unchanged', async () => {
    [[], '', true, '5', 1e308, 1e10].forEach(v => assert.strictEqual(F.fmt(v), '-', 'fmt ' + JSON.stringify(v)));
    assert.strictEqual(F.fmt(1e9), '$' + Math.round(1e9).toLocaleString());
  });
  await t('Navi 24h change: coercive/impossible changes read unknown, -100 boundary unchanged', async () => {
    [[], '', true, '5', 1e308, -101].forEach(v => { const r = F.change(v); assert.strictEqual(r.s, '24h change unknown', 's for ' + JSON.stringify(v)); assert(r.tag !== 'UP' && r.tag !== 'DOWN', 'no direction claim for ' + JSON.stringify(v)); });
    const b = F.change(-100); assert.strictEqual(b.s, '-100% 24h'); assert.strictEqual(b.tag, 'DOWN');
  });
  await t('Navi paper money: null/coercive/huge amounts read unknown, never $0.00', async () => {
    [null, '', [], true, '12.3', 1e308].forEach(v => assert.strictEqual(F.money(v), 'unknown', 'money ' + JSON.stringify(v)));
    assert.strictEqual(F.money(-5), '$-5.00');
  });
  await t('Navi sentiment: only a sourced 0..100 value displays', async () => {
    assert.strictEqual(F.fng({ data: { value: true } }), null);
    assert.strictEqual(F.fng({ data: { value: '9999' } }), null); assert.strictEqual(F.fng({ data: { value: '-5' } }), null);
    assert.strictEqual(F.fng({ data: { value: 1e308 } }), null);
    assert.strictEqual(F.fng({ data: { value: ' 63 ' } }), '63'); assert.strictEqual(F.fng({ data: { value: 100 } }), '100'); assert.strictEqual(F.fng({ data: { value: 0 } }), '0');
  });
  await t('Navi signals: coercive/huge age and peak fail closed, real values unchanged', async () => {
    [true, [], '5', 1e308, 525601].forEach(v => assert.strictEqual(F.age({ ageMin: v }), 'age unknown', 'age ' + JSON.stringify(v)));
    assert.strictEqual(F.age({ ageMin: 525600 }), '525600 min ago'); assert.strictEqual(F.age({ ageMin: 5.5 }), '5.5 min ago');
    [1e308, true, [], '2.34', -2].forEach(v => assert.strictEqual(F.peak({ peakMult: v }), null, 'peak ' + JSON.stringify(v)));
    assert.strictEqual(F.peak({ peakMult: 63.11 }), 'peak x63.1'); assert.strictEqual(F.peak({ peakMult: 1e6 }), 'peak x1000000');
  });
  await t('Navi news match: prototype-named symbols match only their own word', async () => {
    assert.strictEqual(F.newsMatch('Function object { e } rises', 'constructor'), false);
    assert.strictEqual(F.newsMatch('Constructor coin rises', 'constructor'), true);
    assert.strictEqual(F.newsMatch('Bitcoin rallies', 'BTC'), true);
    assert.strictEqual(F.newsMatch('Consolidation talk', 'SOL'), false);
  });
  await t('Navi signals detail routes peak through the bounded seam, trending rank is strict', async () => {
    const src = fs.readFileSync('public/world-navi.js', 'utf8');
    assert(!src.includes("' · peak x' + c.peakMult"), 'delayed detail must not print the raw peak multiple');
    assert(!src.includes("'x' + c.peakMult"), 'live detail must not print the raw peak multiple');
    assert(src.includes('mkNum(c.rank)'), 'trending rank must read through the strict number seam');
  });

  console.log(pass + ' passed, ' + fail + ' failed');
})();
