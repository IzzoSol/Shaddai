'use strict';
// tools/tests/pro-signals-finalize.test.cjs — Pro Signals finalize guard
// (Izzo, 2026-12-16): UI-library look, gates off, wallets out, same-origin
// APIs, honest Coming-Soon states instead of invented data, public PnL
// surfaces hidden. Static guard only — live API proof is on r383 after the
// push lane ships. Run: node tools/tests/pro-signals-finalize.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const html = read('public/pro-signals.html');

test('UI library linked and present on disk', () => {
  assert.ok(html.includes('<link rel="stylesheet" href="/sh-ui/sh-ui.css">'), 'sh-ui.css link');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/sh-ui/sh-ui.css')), 'sh-ui.css exists');
});

test('no access-code gate', () => {
  assert.ok(!/ACCESS CODE/i.test(html), 'ACCESS CODE copy present');
  assert.ok(html.includes('/* gate removed */'), 'gate-removed marker');
});

test('same-origin API base; r383 only as file fallback, no g81x host', () => {
  assert.ok(html.includes("const BASE = /^https?:$/.test(location.protocol) ? '' : CLOUD;"), 'same-origin BASE');
  assert.ok(html.includes("const CLOUD = 'https://shaddai-r383.onrender.com';"), 'r383 fallback');
  assert.ok(!/shaddai-g81x/.test(html), 'g81x host reference');
});

test('no wallet addresses baked into the page', () => {
  assert.ok(!/0x[0-9a-fA-F]{40}/.test(html), 'EVM address present');
  assert.ok(!/[1-9A-HJ-NP-Za-km-z]{32,44}/.test(html), 'base58 address-length string present');
});

test('unwired feeds are honest Coming Soon, not invented numbers', () => {
  assert.ok(html.includes('No live sentiment feed is wired here yet'), 'sentiment honest state');
  assert.ok(html.includes('Embedded DEX chart image — <b>Coming Soon</b>'), 'DEX honest state');
});

test('public PnL pill / save / share stay hidden', () => {
  assert.ok(/<div class="tb-pill" hidden id="tbpgl"/.test(html), 'PNL pill not hidden');
  assert.ok(/<button class="mwb" hidden onclick="savePnl\(\)"/.test(html), 'save-to-gallery not hidden');
  assert.ok(/<button class="mwb" hidden onclick="sharePnl\(\)"/.test(html), 'share-on-X not hidden');
});

test('Ask ZEROX PayBox is honest: own PayBox, no custody claim', () => {
  assert.ok(html.includes("fetch(BASE+'/api/paybox/tip-link?agent=ZEROX&amount_usd=1'"), 'tip-link call');
  assert.ok(html.includes('Shaddai never holds your funds'), 'no-custody copy');
  assert.ok(html.includes('PayBox checkout link unavailable right now'), 'honest unavailable state');
});

console.log('\npro-signals-finalize: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
