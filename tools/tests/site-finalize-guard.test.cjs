'use strict';
// tools/tests/site-finalize-guard.test.cjs — site-wide finalize guard
// (Izzo, 2026-12-16): every user-facing page's internal links resolve,
// no choose-your-agent step, no access-code gate, no stale g81x host,
// no wallet addresses baked into pages (public token/program mints are
// allowlisted exactly — any new base58 address-length string fails).
// Harness/diag pages (_*, __*) excluded. Static guard only; live proof
// is on r383 after the push lane ships.
// Run: node tools/tests/site-finalize-guard.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const pages = fs.readdirSync(PUB).filter((f) => f.endsWith('.html') && !f.startsWith('_'));
const htmlOf = new Map(pages.map((p) => [p, fs.readFileSync(path.join(PUB, p), 'utf8')]));
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

test('user-facing pages present (' + pages.length + ')', () => {
  assert.ok(pages.length >= 150, 'only ' + pages.length + ' pages');
  for (const p of ['index.html', 'enter.html', 'pro-signals.html', 'arcade.html'])
    assert.ok(pages.includes(p), p + ' missing');
  const server = fs.readFileSync(path.join(ROOT, 'backend/server-production.js'), 'utf8');
  assert.ok(server.includes("'/dashboard'"), '/dashboard route missing');
});

test('every internal link resolves to a file or a backend route', () => {
  const backend = fs.readdirSync(path.join(ROOT, 'backend'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(ROOT, 'backend', f), 'utf8')).join('\n');
  let checked = 0; const dead = [];
  for (const [p, html] of htmlOf) {
    for (const m of html.matchAll(/href="(\/[^"#?]*|\.\/[^"#?]*|[a-zA-Z0-9_-]+\.html)"/g)) {
      let t = m[1]; if (t.startsWith('./')) t = t.slice(2);
      if (t === '/' || t === '' || t.includes('${')) continue;
      checked++;
      const rel = t.replace(/^\//, '');
      if (fs.existsSync(path.join(PUB, rel))) continue;
      if (fs.existsSync(path.join(PUB, rel + '.html'))) continue;
      if (backend.includes("'" + t + "'") || backend.includes('"' + t + '"')) continue;
      dead.push(p + ' -> ' + t);
    }
  }
  assert.ok(checked >= 400, 'only ' + checked + ' links checked');
  assert.deepStrictEqual([...new Set(dead)], [], 'dead links: ' + [...new Set(dead)].join(', '));
});

test('no choose/pick-your-agent step anywhere user-facing', () => {
  for (const [p, html] of htmlOf)
    assert.ok(!/choose your agent|pick your agent/i.test(html), p);
});

test('no access-code gate (open copy is fine)', () => {
  for (const [p, html] of htmlOf)
    assert.ok(!/enter (the |your )?access code|access[- ]code (required|gate)|id="[^"]*access[-_]?code/i.test(html), p);
});

test('no stale g81x host; only r383 + clipper Render hosts named', () => {
  const HOSTS = new Set(['shaddai-r383.onrender.com', 'shaddai-clipper.onrender.com']);
  for (const [p, html] of htmlOf) {
    assert.ok(!/shaddai-g81x/.test(html), p + ' names g81x');
    for (const m of html.matchAll(/shaddai-[a-z0-9-]+\.onrender\.com/g))
      assert.ok(HOSTS.has(m[0]), p + ' names ' + m[0]);
  }
});

test('no wallet addresses baked in: base58 set is exactly the public mints', () => {
  const ALLOW = new Set([
    'So11111111111111111111111111111111111111112', // wSOL mint
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4XtEU2mVXhabA', // USDC (placeholder form)
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC mint
    'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT mint
    'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', // mSOL mint
    'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', // JitoSOL mint
    'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', // Memo program
    'DJafFPLc9KLCcXLDcpSJsMKYsL6o1iEkfY7Y2ZfLZnJM', // cgToken default mint
    '9n4nbM75f5Ui33ZbPYXn59EwSgE8CGsHtAeTH5YFeJ9E', // known-token list
    '2FPyTwcZLUgjTrfw61aTDnfUCiGfrHJXD8x6gEkp5Nfh', // known-token list
    '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj', // known-token list
  ]);
  const found = new Set();
  for (const [p, html] of htmlOf) {
    assert.ok(!/0x[0-9a-fA-F]{40}/.test(html), p + ' has an EVM address');
    for (const m of html.matchAll(/\b[1-9A-HJ-NP-Za-km-z]{43,44}\b/g)) found.add(m[0]);
  }
  assert.deepStrictEqual([...found].sort(), [...ALLOW].sort(),
    'base58 set drifted — new baked address? ' + [...found].filter((a) => !ALLOW.has(a)).join(', '));
});

console.log('\nsite-finalize-guard: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
