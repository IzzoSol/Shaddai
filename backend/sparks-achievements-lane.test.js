'use strict';
/* SPARKS + ACHIEVEMENTS lane (2026-12-16).
 * Proves: 1 Spark = $1 packs, 0.1 Spark/use representable, Bought/Earned
 * pockets (Earned only from real-payment-backed settlements, payout
 * eligibility = Earned only, gameplay faucets never Earned), plans
 * $9/$19/$49 from the one tiers table, and that a real achievement unlock
 * actually fires the animated toast (event dispatched AND listened to).
 * Run: node --test backend/sparks-achievements-lane.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

delete process.env.DATABASE_URL;
const { EconomyService, DevFileStore, classifyReason, sparksToUnits } = require('./economy-service');
const tiers = require('./lib/tiers');

function freshSvc() {
  const tmp = path.join(os.tmpdir(), `sparks-lane-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const svc = new EconomyService({ store: new DevFileStore(tmp) });
  test.after(() => { try { fs.unlinkSync(tmp); } catch (_) {} try { fs.unlinkSync(tmp + '.tmp'); } catch (_) {} });
  return svc;
}

test('plans are $9/$19/$49 from the one tiers table; Sparks packs are 1 per $1', () => {
  const paid = tiers.TIERS.filter((t) => t.price > 0).map((t) => t.price);
  assert.deepEqual(paid, [9, 19, 49]);
  for (const pack of tiers.CREDIT_PACKS) assert.equal(pack.sparks, pack.usd); // 1 Spark = $1
  assert.equal(sparksToUnits(0.1), 10); // 0.1 Sparks/use = 10 ledger units, no floats
});

test('classifyReason: bought/earned/other, faucets are never earned', () => {
  assert.equal(classifyReason('stripe_topup:credits_25'), 'bought');
  assert.equal(classifyReason('paybox_topup'), 'bought');
  assert.equal(classifyReason('bazaar sale: Cool Hat'), 'earned');
  assert.equal(classifyReason('world-ticket-sale'), 'earned');
  assert.equal(classifyReason('academy.teacher:skill1'), 'earned');
  // Gameplay faucets + free grants: NEVER earned (Izzo lock).
  for (const r of ['earn:mob-kill', 'earn:quest', 'earn:arena', 'signup-grant',
    'daily_game_play', 'hall:daily', 'arcade:starter', 'admin_grant', 'whatever-new']) {
    assert.equal(classifyReason(r), 'other', r);
  }
});

test('wallet(): two pockets, spends drain other->bought->earned, payout = Earned only', async () => {
  const svc = freshSvc();
  const u = 'lane-user';
  await svc.grantSparks(u, 25, 'stripe_topup:credits_25', 'k-bought');   // bought 25
  await svc.grantSparks(u, 10, 'bazaar sale: Hat', 'k-earned');          // earned 10
  await svc.grantSparks(u, 100, 'signup-grant', 'k-signup');             // other 100
  await svc.grantSparks(u, 87, 'earn:mob-kill', 'k-faucet');             // other +87
  let w = await svc.wallet(u);
  assert.equal(w.balance_sparks, 222);
  assert.equal(w.bought_sparks, 25);
  assert.equal(w.earned_sparks, 10);
  assert.equal(w.other_sparks, 187);
  assert.equal(w.payout_eligible_sparks, 10);
  assert.equal(w.usd_per_spark, 1);
  // Spend 200: drains other (187) then bought (13); Earned untouched.
  await svc.spendSparks(u, 200, 'purchase:thing', 'k-spend1');
  w = await svc.wallet(u);
  assert.equal(w.other_sparks, 0);
  assert.equal(w.bought_sparks, 12);
  assert.equal(w.earned_sparks, 10);
  assert.equal(w.payout_eligible_units, 1000);
  // No payout/withdraw exists to call (PROPOSAL, closed-loop).
  assert.equal(typeof svc.payout, 'undefined');
  assert.equal(typeof svc.withdraw, 'undefined');
});

test('economy route /wallet target exists on the service (was a 500: svc.wallet missing)', () => {
  const svc = freshSvc();
  assert.equal(typeof svc.wallet, 'function');
  const routes = fs.readFileSync(path.join(__dirname, 'economy-routes.js'), 'utf8');
  assert.ok(routes.includes('svc.wallet(userId)'));
});

/* ── Achievement animation trigger ───────────────────────────────────────
   Load public/achievements-unlock.js in a stubbed browser, simulate the
   server returning a newly unlocked card for a real action, and prove the
   animated toast element is created (the listener half of the wiring). */
function fakeEl(tag) {
  return {
    tag, children: [], style: {}, className: '', id: '', textContent: '',
    setAttribute() {}, appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    remove() { this.removed = true; if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); },
  };
}
test('achievement unlock fires the animated toast with real card art', async () => {
  const listeners = {};
  const body = fakeEl('body'); const head = fakeEl('head');
  const documentStub = {
    body, head, documentElement: fakeEl('html'),
    createElement: (t) => fakeEl(t),
    getElementById: (id) => [...body.children, ...head.children].find((e) => e.id === id) || null,
  };
  const card = { id: 'c1', name: 'First Forge', rarity: 'rare', imageUrl: '/api/collectables/image/c1.png' };
  const windowStub = {
    SHD_AUTH: { token: 'test-token' },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn(ev)); return true; },
  };
  class CustomEventStub { constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; } }
  const sandbox = {
    window: windowStub, document: documentStub, CustomEvent: CustomEventStub,
    localStorage: { getItem: () => null }, console, setTimeout, Promise,
    fetch: async (url, opts) => {
      assert.equal(url, '/api/collectables/unlock');
      assert.equal(JSON.parse(opts.body).action, 'forge_agent');
      return { ok: true, json: async () => ({ ok: true, newlyUnlocked: [card] }) };
    },
  };
  sandbox.window.document = documentStub;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'achievements-unlock.js'), 'utf8'), sandbox);

  assert.equal(typeof windowStub.shdAchievement, 'function');
  assert.ok((listeners['shd:achievement-unlocked'] || []).length >= 1, 'listener registered');
  const d = await windowStub.shdAchievement('forge_agent');
  assert.equal(d.newlyUnlocked.length, 1);
  const toast = body.children.find((e) => e.id === 'shd-ach-toast');
  assert.ok(toast, 'toast element created on unlock');
  assert.equal(toast.className, 'shd-ach-in'); // entrance animation class
  const img = toast.children.find((e) => e.tag === 'img');
  assert.equal(img.src, card.imageUrl); // real card art, not a placeholder
  const texts = JSON.stringify(toast.children, (k, v) => (k === 'parentNode' ? undefined : v));
  assert.ok(texts.includes('Achievement unlocked') && texts.includes('First Forge'));
  // Non-reportable / server-only actions never even call the server.
  assert.equal(await windowStub.shdAchievement('founder'), null);
});

test('recordEvent: a real bounty event unlocks First Contract exactly once', () => {
  process.env.ACHIEVEMENTS_FILE = path.join(os.tmpdir(), `ach-lane-${process.pid}.json`);
  delete require.cache[require.resolve('./achievements')];
  const ach = require('./achievements');
  const subj = 'lane-subject-' + process.pid;
  ach._deleteSubject(subj);
  const r1 = ach.recordEvent(subj, 'bounty_completed', { budget: 10, category: 'code' });
  assert.equal(r1.ok, true);
  assert.ok(r1.newlyUnlocked.some((a) => a.id === 'first_bounty'), JSON.stringify(r1.newlyUnlocked));
  const r2 = ach.recordEvent(subj, 'bounty_completed', { budget: 10, category: 'code' });
  assert.ok(!r2.newlyUnlocked.some((a) => a.id === 'first_bounty'), 'no double unlock');
  ach._deleteSubject(subj);
});
