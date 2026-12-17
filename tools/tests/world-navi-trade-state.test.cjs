// node tools/tests/world-navi-trade-state.test.cjs — Navi Trade persisted-state + proposal execution guards (2026-12-05):
// the shared Agent Markets paper state (Navi Trade, command deck, dashboard) must fail closed on corrupt
// persisted numbers/state: string amounts/caps/cash never coerce into fills, a pending proposal is
// revalidated (numbers + mandate) at PayBox approval, and corrupt receipts/watchlist cannot brick the path.
// Valid persisted state and valid propose -> approve fills stay bit-identical.
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

const KEY = 'shd.agentMarkets.v1';
function fetchStub(url, opts) {
  const u = String(url);
  if (u.indexOf('api.coingecko.com') >= 0) return Promise.resolve({ ok: true, json: async () => ({ ethereum: { usd: 3000 } }) });
  if (u.indexOf('api.hyperliquid.xyz') >= 0) {
    if (opts && String(opts.body || '').indexOf('xyz') >= 0) return Promise.reject(new Error('no xyz dex in stub'));
    return Promise.resolve({ ok: true, json: async () => ([{ universe: [{ name: 'BTC', maxLeverage: 50 }] }, [{ markPx: '100', prevDayPx: '90', funding: '0.0001', openInterest: '10', dayNtlVlm: '1000' }]]) });
  }
  return Promise.reject(new Error('offline stub: ' + u));
}
function loadAM(seedRaw) {
  const store = {};
  if (seedRaw !== undefined) store[KEY] = seedRaw;
  const ctx = { console, setTimeout, clearTimeout, fetch: fetchStub };
  ctx.window = ctx;
  ctx.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  ctx.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => ({}), createElement: () => ({ style: {}, appendChild() {} }), head: { appendChild() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/js/agent-markets.js', 'utf8'), ctx);
  return { AM: ctx.shdAgentMarkets, store };
}
function validState() {
  return {
    cash: 10000, positions: [], receipts: [], proposals: [], swaps: [],
    mandates: { ZEROX: { markets: 'watchlist', venues: 'solana,evm,hyperliquid,elysium', maxSizeUsd: 500, maxLeverage: 3, dailyLossHaltUsd: 100, killSwitch: false } },
    watchlist: ['BTC', 'ETH', 'SOL', 'HYPE', 'xyz:NVDA', 'xyz:TSLA', 'xyz:GOLD'],
    day: { date: '', realized: 0 }, live: { jurisdiction: 'US', agentAddress: '' }
  };
}
const seed = obj => JSON.stringify(obj);
const today = () => new Date().toISOString().slice(0, 10);

(async () => {
  await t('valid persisted state is preserved exactly (cash, caps, receipts, eligibility)', async () => {
    const v = validState();
    v.cash = 4321.5; v.mandates.ZEROX.maxSizeUsd = 250; v.mandates.ZEROX.maxLeverage = 2; v.mandates.ZEROX.dailyLossHaltUsd = 50;
    v.receipts = [{ id: 'RCPT-AM-KEEP', time: '2026-12-05T00:00:00.000Z', kind: 'SWAP', detail: 'kept', mode: 'PAPER', prev: 'genesis', hash: 'abcd1234' }];
    v.live = { jurisdiction: 'OTHER', agentAddress: '0x1234567890abcdef1234567890abcdef12345678', eligible: true };
    const { AM } = loadAM(seed(v)); const s = AM.state();
    assert.strictEqual(s.cash, 4321.5);
    assert.strictEqual(s.mandates.ZEROX.maxSizeUsd, 250); assert.strictEqual(s.mandates.ZEROX.maxLeverage, 2); assert.strictEqual(s.mandates.ZEROX.dailyLossHaltUsd, 50);
    assert.strictEqual(s.receipts.length, 1); assert.strictEqual(s.receipts[0].hash, 'abcd1234');
    assert.strictEqual(s.live.jurisdiction, 'OTHER'); assert.strictEqual(s.live.eligible, true);
    assert.strictEqual(s.watchlist.join(','), v.watchlist.join(','));
  });

  await t('valid propose + PayBox approve still fills and debits exactly', async () => {
    const { AM } = loadAM(seed(validState())); const s = AM.state();
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 100);
    assert(r.proposal && r.proposal.status === 'pending-paybox', 'proposal pending');
    const d = AM.decideProposal(s, r.proposal.id, true);
    assert(d.filled, 'filled'); assert.strictEqual(s.cash, 9900);
    assert.strictEqual(s.swaps.length, 1); assert(Math.abs(s.swaps[0].qty - 100 / 3000) < 1e-12);
  });

  await t('primitive/array persisted state loads as a usable default state', async () => {
    for (const raw of ['42', '[]', '"junk"']) {
      const { AM } = loadAM(raw); const s = AM.state();
      assert(s && typeof s === 'object' && !Array.isArray(s), 'state object for ' + raw);
      assert.strictEqual(s.cash, 10000, 'default cash for ' + raw);
      assert.strictEqual(s.mandates.ZEROX.maxSizeUsd, 500, 'default mandate for ' + raw);
      assert(Array.isArray(s.proposals) && Array.isArray(s.receipts) && Array.isArray(s.watchlist), 'arrays for ' + raw);
    }
  });

  await t('incomplete persisted object: cash reads unknown (no funds granted) and trades refuse without throwing', async () => {
    const { AM } = loadAM('{}'); const s = AM.state();
    assert(Number.isNaN(s.cash), 'missing cash must read unknown, got ' + s.cash);
    assert(Array.isArray(s.positions) && Array.isArray(s.proposals) && Array.isArray(s.receipts) && Array.isArray(s.watchlist), 'state shape usable');
    assert(s.mandates && s.mandates.ZEROX, 'mandates usable');
    await AM.refresh();
    const o = AM.openPerp(s, 'ZEROX', 'BTC', 'long', 100, 2);
    assert(o.refused, 'open refuses on unknown state'); assert.strictEqual(s.positions.length, 0);
  });

  await t('string paper cash cannot inflate on perp close (no string concatenation)', async () => {
    const v = validState(); v.cash = '10000'; v.day = { date: today(), realized: 0 };
    v.positions = [{ id: 'X1', agent: 'ZEROX', market: 'BTC', side: 'long', sizeUsd: 100, lev: 2, entry: 100, margin: 50 }];
    const { AM } = loadAM(seed(v)); const s = AM.state(); await AM.refresh();
    const c = AM.closePerp(s, 'X1');
    assert(c.refused, 'close refuses on string cash, got ' + JSON.stringify(c));
    assert.strictEqual(s.positions.length, 1, 'position untouched');
    assert(Number.isNaN(s.cash), 'cash stays unknown, got ' + JSON.stringify(s.cash));
  });

  await t('string position margin refuses close; numeric cash and position untouched', async () => {
    const v = validState(); v.cash = 9950; v.day = { date: today(), realized: 0 };
    v.positions = [{ id: 'X2', agent: 'ZEROX', market: 'BTC', side: 'long', sizeUsd: 100, lev: 2, entry: 100, margin: '50' }];
    const { AM } = loadAM(seed(v)); const s = AM.state(); await AM.refresh();
    const c = AM.closePerp(s, 'X2');
    assert(c.refused, 'close refuses on string margin, got ' + JSON.stringify(c));
    assert.strictEqual(s.cash, 9950); assert.strictEqual(s.positions.length, 1);
  });

  await t('string mandate cap reads unknown and refuses instead of coercing', async () => {
    const v = validState(); v.mandates.ZEROX.maxSizeUsd = '500';
    const { AM } = loadAM(seed(v)); const s = AM.state();
    assert(Number.isNaN(s.mandates.ZEROX.maxSizeUsd), 'string cap must read unknown, got ' + JSON.stringify(s.mandates.ZEROX.maxSizeUsd));
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 100);
    assert(r.refused, 'propose refuses'); assert.strictEqual(s.proposals.length, 0); assert.strictEqual(s.cash, 10000);
  });

  await t('string proposal amount is refused, never proposed', async () => {
    const { AM } = loadAM(seed(validState())); const s = AM.state();
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', '100');
    assert(r.refused, 'refused'); assert.strictEqual(s.proposals.length, 0); assert.strictEqual(s.cash, 10000);
  });

  await t('approving proposals with bad qty/price numbers refuses; cash + status untouched', async () => {
    const bad = [
      { qty: '0.0333', price: 3000 }, { qty: NaN, price: 3000 }, { qty: 0.0333, price: -5 },
      { qty: Infinity, price: 3000 }, { qty: 999, price: 3000 }
    ];
    for (let i = 0; i < bad.length; i++) {
      const { AM } = loadAM(seed(validState())); const s = AM.state();
      s.proposals = [{ id: 'PB' + i, agent: 'ZEROX', venue: 'evm', pair: 'ETH', usd: 100, qty: bad[i].qty, price: bad[i].price, source: 'test', intent: { blocker: 'x' }, status: 'pending-paybox' }];
      const d = AM.decideProposal(s, 'PB' + i, true);
      assert(d.refused, 'refused for qty=' + bad[i].qty + ' price=' + bad[i].price + ', got ' + JSON.stringify(d));
      assert.strictEqual(s.cash, 10000); assert.strictEqual(s.proposals[0].status, 'pending-paybox'); assert.strictEqual(s.swaps.length, 0);
    }
  });

  await t('PayBox approval rechecks the mandate: kill-switch ON after proposal blocks the fill', async () => {
    const { AM } = loadAM(seed(validState())); const s = AM.state();
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 100);
    assert(r.proposal, 'proposal created');
    s.mandates.ZEROX.killSwitch = true;
    const d = AM.decideProposal(s, r.proposal.id, true);
    assert(d.refused, 'fill blocked by kill-switch, got ' + JSON.stringify(d));
    assert.strictEqual(s.cash, 10000); assert.strictEqual(s.proposals[0].status, 'pending-paybox');
    const rj = AM.decideProposal(s, r.proposal.id, false);
    assert(rj.rejected, 'reject still works under kill-switch');
  });

  await t('PayBox approval refuses a venue/pair mismatch proposal', async () => {
    const { AM } = loadAM(seed(validState())); const s = AM.state();
    s.proposals = [{ id: 'PM', agent: 'ZEROX', venue: 'evm', pair: 'SOL', usd: 100, qty: 0.5, price: 200, source: 'test', intent: { blocker: 'x' }, status: 'pending-paybox' }];
    const d = AM.decideProposal(s, 'PM', true);
    assert(d.refused, 'mismatch refused, got ' + JSON.stringify(d));
    assert.strictEqual(s.cash, 10000); assert.strictEqual(s.swaps.length, 0);
  });

  await t('corrupt receipts/watchlist cannot brick the refusal-receipt path', async () => {
    const v = validState(); v.receipts = 'junk'; v.watchlist = 'BTC';
    const { AM } = loadAM(seed(v)); const s = AM.state();
    assert(Array.isArray(s.receipts), 'receipts cleaned to array');
    assert(Array.isArray(s.watchlist) && s.watchlist.indexOf('BTC') >= 0, 'watchlist cleaned to array');
    const r = await AM.proposeSwap(s, 'ZEROX', 'evm', 'ETH', 0);
    assert(r.refused, 'zero amount refused with receipt');
    assert.strictEqual(s.receipts[0].kind, 'REFUSED'); assert.strictEqual(s.receipts[0].prev, 'genesis');
  });

  await t('persisted eligibility "false" (string) never reads confirmed; bad jurisdiction fails closed to US', async () => {
    const v = validState(); v.live = { jurisdiction: 'XX', agentAddress: 42, eligible: 'false' };
    const { AM } = loadAM(seed(v)); const s = AM.state();
    assert.strictEqual(s.live.eligible, false);
    assert.strictEqual(s.live.jurisdiction, 'US');
    assert.strictEqual(s.live.agentAddress, '');
  });

  console.log(pass + ' passed, ' + fail + ' failed');
})();
