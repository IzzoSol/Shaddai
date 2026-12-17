'use strict';
// tools/tests/landing-waitlist-finalize.test.cjs — landing + achievement
// finalize guard (Izzo, 2026-12-16): skippable waitlist is an offer, never
// a gate; no access code; all seven agents, no choose-your-agent step;
// achievement unlock animation actually listened for and rendered.
// Static guard only — live proof is on r383 after the push lane ships.
// Run: node tools/tests/landing-waitlist-finalize.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const enter = read('public/enter.html');
const index = read('public/index.html');
const ach = read('public/achievements-unlock.js');

test('waitlist is skippable: Skip link straight to /dashboard, guest flag set', () => {
  assert.ok(enter.includes('<a class="wl-skip" id="wlSkip" href="/dashboard">'), 'wlSkip anchor');
  assert.ok(enter.includes("window.SHD_GUEST_IN()"), 'guest entry on skip');
  assert.ok(enter.includes('the site is open either way'), 'open-either-way copy');
});

test('waitlist posts to the real subscribe API with honest states', () => {
  assert.ok(enter.includes("fetch('/api/subscribe'"), 'subscribe POST');
  assert.ok(enter.includes("source: 'landing-waitlist'"), 'source tag');
  assert.ok(enter.includes('Enter a valid email — or skip straight in below.'), 'invalid-email state');
  assert.ok(enter.includes('Couldn’t reach the waitlist — try again, or skip straight in.'), 'offline state');
  assert.ok(!/on the waitlist[^<]*must wait/i.test(enter), 'no forced-wait copy');
});

test('no access-code gate and no choose-your-agent step on landing', () => {
  assert.ok(!/ACCESS CODE/i.test(enter), 'ACCESS CODE copy present');
  assert.ok(!/choose your agent|pick your agent/i.test(enter), 'agent-pick copy present');
  assert.ok(enter.includes('SEVEN AGENTS · ONE COUNCIL'), 'seven-agents copy');
});

test('dashboard entry link present above the waitlist', () => {
  const dash = enter.indexOf('<a class="simplebtn" href="/dashboard">');
  const wl = enter.indexOf('<section class="waitlist"');
  assert.ok(dash !== -1 && wl !== -1 && dash < wl, 'dashboard link before waitlist');
});

test('achievement unlock: dispatched AND listened for, animated toast', () => {
  assert.ok(ach.includes("new CustomEvent('shd:achievement-unlocked'"), 'dispatch');
  assert.ok(ach.includes("window.addEventListener('shd:achievement-unlocked'"), 'listener (was missing 2026-12-16)');
  assert.ok(ach.includes('@keyframes shd-ach-in') && ach.includes('@keyframes shd-ach-out'), 'in/out keyframes');
  assert.ok(ach.includes('prefers-reduced-motion:reduce'), 'reduced-motion honoured');
});

test('achievement wiring loaded by dashboard; reportable actions only', () => {
  assert.ok(index.includes('<script defer src="/achievements-unlock.js"></script>'), 'script tag in index');
  assert.ok(ach.includes("fetch('/api/collectables/unlock'"), 'unlock POST');
  assert.ok(!/founder|elite|genesis/.test(ach.split('REPORTABLE')[1].split('}')[0]), 'admin-grant actions not client-reportable');
  assert.ok(ach.includes('never minted Sparks'), 'no Sparks minting from achievements');
});

console.log('\nlanding-waitlist-finalize: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
