#!/usr/bin/env node
/* Trading → PayBox gate suite — honest gate, 60s stale-quote refusal,
 * mandate cap, paper-first, receipt. Date: 2026-12-08.
 * No network, no sign-in, no live order. */
'use strict';
const fs = require('fs');
const path = require('path');
const gate = require(path.join(__dirname, '..', '..', 'public', 'js', 'sh-trading-paybox-gate.js'));

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const NOW = Date.parse('2026-12-08T19:42:49Z');
const fresh = { symbol: 'BTC', price: 47613, source: 'CoinGecko snapshot', fetchedAt: '2026-12-08T19:42:20Z' }; // 29s old
const mandate = { maxSizeUsd: 500, killSwitch: false };
const base = { agent: 'ZEROX', side: 'long', amountUsd: 100, quote: fresh, mandate, connection: { connected: false, canSign: false }, now: NOW };

const ok = gate.evaluate(base);
check('fresh sourced quote inside mandate: paper allowed', ok.paper.allowed === true && ok.paper.label === 'PAPER · SIM');
check('not-connected live gate disabled + labelled', ok.live.enabled === false && ok.live.label === 'LIVE · PAYBOX NOT CONNECTED');
check('quote age computed from timestamp', Math.abs(ok.quote.ageSec - 29) < 0.001 && ok.quote.maxAgeSec === 60);

const stale = gate.evaluate({ ...base, quote: { ...fresh, fetchedAt: '2026-12-08T19:41:48Z' } }); // 61s old
check('quote older than 60s refused (ZEROX rule)', stale.paper.allowed === false && /stale quote refused/.test(stale.paper.refusals.join(' ')));
const edge = gate.evaluate({ ...base, quote: { ...fresh, fetchedAt: '2026-12-08T19:41:49Z' } }); // exactly 60s
check('quote exactly 60s old still allowed', edge.paper.allowed === true);
const future = gate.evaluate({ ...base, quote: { ...fresh, fetchedAt: '2026-12-08T19:44:49Z' } });
check('future-dated quote fails closed', future.paper.allowed === false && /future/.test(future.paper.refusals.join(' ')));
check('unsourced quote fails closed', gate.evaluate({ ...base, quote: { ...fresh, source: '' } }).paper.allowed === false);
check('undated quote fails closed', gate.evaluate({ ...base, quote: { ...fresh, fetchedAt: '' } }).paper.allowed === false);
check('unknown price fails closed', gate.evaluate({ ...base, quote: { ...fresh, price: null } }).paper.allowed === false);

check('mandate cap refusal over $500', gate.evaluate({ ...base, amountUsd: 501 }).paper.allowed === false);
check('amount at mandate cap allowed', gate.evaluate({ ...base, amountUsd: 500 }).paper.allowed === true);
check('kill-switch refusal', gate.evaluate({ ...base, mandate: { maxSizeUsd: 500, killSwitch: true } }).paper.allowed === false);
check('unknown mandate fails closed', gate.evaluate({ ...base, mandate: null }).paper.allowed === false);
check('unsupported side fails closed', gate.evaluate({ ...base, side: 'buy' }).paper.allowed === false);
check('short side allowed on paper', gate.evaluate({ ...base, side: 'short' }).paper.allowed === true);

check('connected but cannot sign: live still disabled', gate.liveGate({ connected: true, canSign: false }).enabled === false);
const gated = gate.liveGate({ connected: true, canSign: true });
check('connected + canSign still gated in this slice (no fake live)', gated.enabled === false && gated.label === 'LIVE · GATED');
check('missing connection reads NOT CONNECTED', gate.liveGate(null).label === 'LIVE · PAYBOX NOT CONNECTED');

const r1 = gate.receipt(ok, base);
check('paper receipt is explicit SIM / live not executed', r1.kind === 'PAPER-ALLOWED · SIM' && /live not executed/.test(r1.detail));
check('receipt carries quote source + timestamp + age', r1.quoteSource === 'CoinGecko snapshot' && r1.quoteAt === fresh.fetchedAt && Math.abs(r1.quoteAgeSec - 29) < 0.001);
const r2 = gate.receipt(stale, { ...base, quote: { ...fresh, fetchedAt: '2026-12-08T19:41:48Z' } }, r1.hash);
check('refusal receipt chains to previous hash', r2.kind === 'REFUSED' && r2.prev === r1.hash && !!r2.hash && r2.hash !== r1.hash);

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'sh-trading-paybox-gate.js'), 'utf8');
check('surface labels PAPER · SIM and NOT CONNECTED', src.includes('PAPER · SIM') && src.includes('PAYBOX NOT CONNECTED'));
check('live button rendered disabled', src.includes('data-shpg-live disabled'));
check('no live-order / sign-in call in gate module', !/fetch\(|XMLHttpRequest|signIn|placeOrder/.test(src));

console.log(passed + ' checks passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
