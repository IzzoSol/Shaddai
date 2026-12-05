// node tools/tests/world-navi-markets-input.test.cjs — Navi MARKETS paper-trade input normalization (2026-12-04).
// The in-game Navi propose form is free text. Its blank-field defaults and natural typing
// ("Solana", "sol", " zerox ") must reach the same Agent Markets paper path the dashboard
// selects use, and a proposal must never label one asset while quoting another.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const pub = path.join(__dirname, '..', '..', 'public');
const amSrc = fs.readFileSync(path.join(pub, 'js', 'agent-markets.js'), 'utf8');
const naviSrc = fs.readFileSync(path.join(pub, 'world-navi.js'), 'utf8');

function loadAM() {
  const store = {};
  const calls = [];
  const ctx = {
    console,
    setTimeout: () => 0,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; }
    },
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => ({ id: 'amxStyle' }),
      createElement: () => ({ style: {}, appendChild: () => {} }),
      head: { appendChild: () => {} }
    },
    fetch: url => {
      calls.push(String(url));
      if (String(url).includes('quote-api.jup.ag')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ outAmount: '500000000' }) });
      if (String(url).includes('api.coingecko.com')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ ethereum: { usd: 3000 } }) });
      if (String(url).includes('api.dexscreener.com')) return Promise.resolve({ ok: true, json: () => Promise.resolve({ pairs: [{ priceUsd: '2' }] }) });
      return Promise.reject(new Error('unexpected fetch ' + url));
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(amSrc, ctx, { filename: 'agent-markets.js' });
  return { AM: ctx.window.shdAgentMarkets, calls, store };
}

let pass = 0; const tests = []; const t = (n, fn) => tests.push([n, fn]);

t('Navi free-text defaults normalize to the dashboard paper path', async () => {
  const { AM } = loadAM(); const s = AM.state();
  const res = await AM.proposeSwap(s, ' zerox ', ' Solana ', ' sol ', 100);
  assert(res.proposal, 'expected a proposal, got ' + JSON.stringify(res));
  assert.strictEqual(res.proposal.agent, 'ZEROX');
  assert.strictEqual(res.proposal.venue, 'solana');
  assert.strictEqual(res.proposal.pair, 'SOL');
  assert.strictEqual(res.proposal.qty, 0.5);
  assert.strictEqual(res.proposal.price, 200);
  assert.strictEqual(res.proposal.status, 'pending-paybox');
});

t('venue/pair mismatch refuses before quoting a different asset', async () => {
  const { AM, calls } = loadAM(); const s = AM.state();
  const res = await AM.proposeSwap(s, 'ZEROX', 'evm', 'SOL', 100);
  assert(res.refused && /SOL is not quoted on evm/.test(res.refused), 'expected pair refusal, got ' + JSON.stringify(res));
  assert.strictEqual((s.proposals || []).length, 0, 'mismatch must not create a proposal');
  assert.strictEqual(s.receipts[0].kind, 'REFUSED');
  assert.strictEqual(calls.length, 0, 'mismatch must refuse before any quote fetch');
});

t('Solana rejects a non-Solana pair with the pair reason, not quote-unknown', async () => {
  const { AM } = loadAM(); const s = AM.state();
  const res = await AM.proposeSwap(s, 'ZEROX', 'solana', 'ETH', 100);
  assert(res.refused && /ETH is not quoted on solana/.test(res.refused), 'expected pair refusal, got ' + JSON.stringify(res));
  assert.strictEqual((s.proposals || []).length, 0);
});

t('Elysium/TROY text normalizes and quotes TROY', async () => {
  const { AM } = loadAM(); const s = AM.state();
  const res = await AM.proposeSwap(s, 'Grok', ' Elysium ', ' troy ', 100);
  assert(res.proposal, 'expected a proposal, got ' + JSON.stringify(res));
  assert.strictEqual(res.proposal.agent, 'Grok');
  assert.strictEqual(res.proposal.venue, 'elysium');
  assert.strictEqual(res.proposal.pair, 'TROY');
  assert.strictEqual(res.proposal.qty, 50);
  assert.strictEqual(res.proposal.price, 2);
});

t('unknown agent still fails closed', async () => {
  const { AM } = loadAM(); const s = AM.state();
  const res = await AM.proposeSwap(s, 'Nobody', 'solana', 'SOL', 100);
  assert(res.refused && /no mandate for Nobody/.test(res.refused), 'expected mandate refusal, got ' + JSON.stringify(res));
  assert.strictEqual((s.proposals || []).length, 0);
});

t('Navi blank venue default is the canonical venue id', () => {
  assert(naviSrc.includes("v.venue || 'solana'"), 'Navi must pass the canonical solana venue id');
  assert(!naviSrc.includes("v.venue || 'Solana'"), 'Navi must not pass the display label as the venue id');
});

(async () => {
  for (const [n, fn] of tests) {
    try { await fn(); pass++; console.log('  ok ', n); }
    catch (e) { console.log('  FAIL', n, '\n      ', e.message); process.exitCode = 1; }
  }
  console.log(`world-navi-markets-input: ${pass} passed, ${tests.length - pass} failed`);
})();
