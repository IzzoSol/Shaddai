'use strict';
/**
 * payment-hardening.test.js — plain node test runner (no framework).
 * Run:  node payment-hardening.test.js
 *
 * PIKADON audit (2026-09-27) focused tests for the fixed payment gaps:
 *   (A) unauthenticated requests no longer fall back to a shared dev user id
 *       (body.userId) in production — money-moving routes require a verified
 *       session identity (home, race, economy /catalog/purchase, hire,
 *       skill-market /buy) and refuse (401) otherwise.
 *   (C) bazaar/stall purchase derives the buyer from auth and the seller
 *       from the listing record, never from the request body.
 *   (D) hire, bazaar buy/purchase and skill-market buy accept an
 *       Idempotency-Key (header or body.idempotencyKey) and dedupe on it,
 *       so a client retry cannot double-charge / double-record a purchase.
 *
 * Uses the DEV file store (no DATABASE_URL) with throwaway temp files, and
 * backs up + restores any real backend/data/*.json this touches.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

delete process.env.DATABASE_URL;

const { EconomyService, DevFileStore } = require('./economy-service');
const { HomeService } = require('./home-service');
const { RaceService } = require('./race-service');
const { resolveMoneyUserId } = require('./auth-guard');

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  const savedNodeEnv = process.env.NODE_ENV;
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err && err.stack ? err.stack.split('\n').slice(0, 6).join('\n        ') : err}`);
  } finally {
    process.env.NODE_ENV = savedNodeEnv;
  }
}

// Drive an express Router without any network: fake req/res. Accepts extra
// req fields (userId, isAuthenticated, user) to simulate softAuth's output.
function callRoute(router, method, url, body, headers, extra) {
  return new Promise((resolve, reject) => {
    const hdrs = Object.assign({ 'x-forwarded-for': `t-${Math.random()}` }, headers || {});
    const req = Object.assign(
      {
        method, url, body: body || {}, headers: hdrs, query: {},
        // body-parser's json()/urlencoded() middleware (used per-route in
        // bazaar-routes.js / hire-routes.js) short-circuits to next() when
        // req._body is already truthy, instead of reading a real stream —
        // this fake req has no socket to read from, so pre-set it.
        _body: true,
        get(h) { return hdrs[String(h).toLowerCase()]; }
      },
      extra || {}
    );
    const q = url.indexOf('?');
    if (q >= 0) for (const [k, v] of new URLSearchParams(url.slice(q + 1))) req.query[k] = v;
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); return this; },
      setHeader() {}, getHeader() {}
    };
    router.handle(req, res, (err) => (err ? reject(err) : resolve({ status: 404, body: null })));
  });
}

function backup(file) {
  const existed = fs.existsSync(file);
  const content = existed ? fs.readFileSync(file, 'utf8') : null;
  return () => {
    if (existed) fs.writeFileSync(file, content);
    else { try { fs.unlinkSync(file); } catch (e) {} }
  };
}

(async () => {
  console.log('payment-hardening tests (PIKADON audit gaps A/C/D)\n');

  // ── (A) resolveMoneyUserId — the shared resolver every money-moving route uses ──

  await test('resolveMoneyUserId: production + unauthenticated -> null (never body/query, never "local")', async () => {
    process.env.NODE_ENV = 'production';
    const req = { userId: 'local', isAuthenticated: false };
    assert.strictEqual(resolveMoneyUserId(req, 'attacker-supplied-id'), null);
  });

  await test('resolveMoneyUserId: production + no softAuth output at all -> null', async () => {
    process.env.NODE_ENV = 'production';
    const req = {};
    assert.strictEqual(resolveMoneyUserId(req, 'attacker-supplied-id'), null);
  });

  await test('resolveMoneyUserId: production + verified req.userId (isAuthenticated) -> that id, ignores body', async () => {
    process.env.NODE_ENV = 'production';
    const req = { userId: 'u1', isAuthenticated: true };
    assert.strictEqual(resolveMoneyUserId(req, 'attacker-supplied-id'), 'u1');
  });

  await test('resolveMoneyUserId: production + req.user.id set -> that id (highest priority)', async () => {
    process.env.NODE_ENV = 'production';
    const req = { user: { id: 'u2' }, userId: 'someone-else', isAuthenticated: true };
    assert.strictEqual(resolveMoneyUserId(req, 'attacker-supplied-id'), 'u2');
  });

  await test('resolveMoneyUserId: non-production keeps the dev fallback (softAuth "local" and body/query)', async () => {
    delete process.env.NODE_ENV;
    const reqLocal = { userId: 'local', isAuthenticated: false };
    assert.strictEqual(resolveMoneyUserId(reqLocal, undefined), 'local');
    const reqNoSoftAuth = {};
    assert.strictEqual(resolveMoneyUserId(reqNoSoftAuth, 'dev-user'), 'dev-user');
  });

  // ── (A) home-routes / race-routes — production requires a verified identity ──

  await test('home-routes /inhabit: production + unauthenticated body.userId is refused (401), never charges "local"', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.grant('attacker', 999, 'seed', 'seed1');
    const svc = new HomeService({ economy });
    const router = require('./home-routes')(svc);
    // No req.userId/isAuthenticated at all (softAuth not run) — body tries to
    // impersonate 'attacker', who has a real balance.
    const r = await callRoute(router, 'POST', '/inhabit', { userId: 'attacker', homeId: 'home.a' }, {}, {});
    assert.strictEqual(r.status, 401);
    assert.strictEqual(r.body.code, 'UNAUTHENTICATED');
    assert.strictEqual(await economy.getBalance('attacker'), 999, 'attacker must not be charged');
  });

  await test('home-routes /inhabit: production + softAuth "local" (unauthenticated) is refused too', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.grant('local', 999, 'seed', 'seed2');
    const svc = new HomeService({ economy });
    const router = require('./home-routes')(svc);
    const r = await callRoute(router, 'POST', '/inhabit', { homeId: 'home.a' }, {}, { userId: 'local', isAuthenticated: false });
    assert.strictEqual(r.status, 401);
    assert.strictEqual(await economy.getBalance('local'), 999, 'shared local account must not be charged');
  });

  await test('home-routes /inhabit: production + verified session charges the RIGHT user, ignores body userId', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.grant('u1', 20, 'seed', 'seed3');
    await economy.grant('attacker', 20, 'seed', 'seed4');
    const svc = new HomeService({ economy });
    const router = require('./home-routes')(svc);
    const r = await callRoute(
      router, 'POST', '/inhabit', { userId: 'attacker', homeId: 'home.a' }, {},
      { userId: 'u1', isAuthenticated: true }
    );
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.userId, 'u1');
    assert.strictEqual(await economy.getBalance('u1'), 15, 'the verified session should be charged');
    assert.strictEqual(await economy.getBalance('attacker'), 20, 'body.userId must never be charged');
  });

  await test('race-routes /heats/:id/enter: production + unauthenticated is refused (401), pool/pits unchanged', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.grant('attacker', 999, 'seed', 'seed5');
    const svc = new RaceService({ economy });
    const router = require('./race-routes')(svc);
    await svc.openHeat({ heatId: 'rh1', entryFee: 5 });
    const r = await callRoute(router, 'POST', '/heats/rh1/enter', { userId: 'attacker' }, {}, {});
    assert.strictEqual(r.status, 401);
    assert.strictEqual(await economy.getBalance('attacker'), 999);
    const heat = await svc.getHeat('rh1');
    assert.strictEqual(heat.entrants.length, 0);
  });

  await test('race-routes /heats/:id/enter: production + verified session enters as the RIGHT user', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.grant('u1', 20, 'seed', 'seed6');
    const svc = new RaceService({ economy });
    const router = require('./race-routes')(svc);
    await svc.openHeat({ heatId: 'rh2', entryFee: 5 });
    const r = await callRoute(
      router, 'POST', '/heats/rh2/enter', { userId: 'someone-else' }, {},
      { userId: 'u1', isAuthenticated: true }
    );
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.userId, 'u1');
    assert.strictEqual(await economy.getBalance('u1'), 15);
  });

  // ── (A) economy-routes /catalog/purchase — production requires a verified identity ──

  await test('economy-routes /catalog/purchase: production + unauthenticated is refused (401)', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.store.upsertCatalogItem({ id: 'item1', name: 'Test Item', kind: 'decor', sparks_price: 10, active: true });
    await economy.grant('attacker', 999, 'seed', 'seed7');
    const router = require('./economy-routes')(economy);
    const r = await callRoute(router, 'POST', '/catalog/purchase', { userId: 'attacker', catalogId: 'item1', idempotencyKey: 'k1' }, {}, {});
    assert.strictEqual(r.status, 401);
    assert.strictEqual(await economy.getBalance('attacker'), 999);
  });

  await test('economy-routes /catalog/purchase: production + verified session buys for the RIGHT user', async () => {
    process.env.NODE_ENV = 'production';
    const economy = new EconomyService({ store: new DevFileStore(tmpFile()) });
    await economy.store.upsertCatalogItem({ id: 'item1', name: 'Test Item', kind: 'decor', sparks_price: 10, active: true });
    await economy.grant('u1', 20, 'seed', 'seed8');
    const router = require('./economy-routes')(economy);
    const r = await callRoute(
      router, 'POST', '/catalog/purchase', { userId: 'someone-else', catalogId: 'item1', idempotencyKey: 'k2' }, {},
      { userId: 'u1', isAuthenticated: true }
    );
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.userId, 'u1');
    assert.strictEqual(await economy.getBalance('u1'), 10);
  });

  // ── (C)+(D) bazaar-routes: buyer from auth, seller from listing, idempotent ──

  await test('bazaar-routes /buy: buyer comes from auth (not body), seller from the listing, Idempotency-Key dedupes', async () => {
    const restoreBazaar = backup(path.join(__dirname, 'data', 'bazaar.json'));
    try {
      const db = { listings: [{ id: 'bz_test1', seller: 'realseller', name: 'Widget', kind: 'item', price: 5, status: 'live', at: Date.now() }], orders: [] };
      fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      fs.writeFileSync(path.join(__dirname, 'data', 'bazaar.json'), JSON.stringify(db, null, 2));

      const x402mod = require('./x402-routes');
      const calls = [];
      const savedCharge = x402mod.chargeCredits;
      x402mod.chargeCredits = async (args) => {
        calls.push(args);
        if (calls.length > 1 && calls[0].nonce && args.nonce === calls[0].nonce) {
          return { status: 409, body: { ok: false, error: 'replay detected' } };
        }
        return { status: 200, body: { ok: true, charged: args.amount, fee: 0, balance: 100, tx: {} } };
      };
      try {
        const bazaarRouter = require('./bazaar-routes');
        const r1 = await callRoute(
          bazaarRouter, 'POST', '/api/bazaar/buy',
          { id: 'bz_test1', buyer: 'attacker', seller: 'attacker-controlled', idempotencyKey: 'idem-1' }, {},
          { userId: 'realbuyer', isAuthenticated: true }
        );
        assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
        assert.strictEqual(calls[0].user, 'realbuyer', 'buyer must come from auth, not body.buyer');
        assert.strictEqual(calls[0].payee, 'realseller', 'seller must come from the listing record, not the body');
        assert.strictEqual(calls[0].nonce, 'idem-1');

        // Retry with the same Idempotency-Key: our fake ledger simulates the
        // replay-detected 409 x402-security already returns for a repeated nonce.
        const dbFresh = { listings: [{ id: 'bz_test1', seller: 'realseller', name: 'Widget', kind: 'item', price: 5, status: 'live', at: Date.now() }], orders: [] };
        fs.writeFileSync(path.join(__dirname, 'data', 'bazaar.json'), JSON.stringify(dbFresh, null, 2));
        const r2 = await callRoute(
          bazaarRouter, 'POST', '/api/bazaar/buy',
          { id: 'bz_test1', idempotencyKey: 'idem-1' }, {},
          { userId: 'realbuyer', isAuthenticated: true }
        );
        assert.strictEqual(r2.status, 409);
        assert.strictEqual(r2.body.code, 'REPLAY');
      } finally {
        x402mod.chargeCredits = savedCharge;
      }
    } finally {
      restoreBazaar();
    }
  });

  await test('bazaar-routes /buy: production + unauthenticated buyer is refused (401)', async () => {
    process.env.NODE_ENV = 'production';
    const restoreBazaar = backup(path.join(__dirname, 'data', 'bazaar.json'));
    try {
      const db = { listings: [{ id: 'bz_test2', seller: 'realseller', name: 'Widget', kind: 'item', price: 5, status: 'live', at: Date.now() }], orders: [] };
      fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      fs.writeFileSync(path.join(__dirname, 'data', 'bazaar.json'), JSON.stringify(db, null, 2));
      const bazaarRouter = require('./bazaar-routes');
      const r = await callRoute(bazaarRouter, 'POST', '/api/bazaar/buy', { id: 'bz_test2', buyer: 'attacker' }, {}, {});
      assert.strictEqual(r.status, 401);
    } finally {
      restoreBazaar();
    }
  });

  // ── (D) hire-routes: Idempotency-Key forwarded as the charge's nonce ──

  await test('hire-routes /api/hire/:agent: forwards Idempotency-Key as the charge nonce; auth required in production', async () => {
    const x402mod = require('./x402-routes');
    const savedCharge = x402mod.chargeCredits;
    const calls = [];
    x402mod.chargeCredits = async (args) => { calls.push(args); return { status: 200, body: { ok: true, charged: args.amount, balance: 100 } }; };
    let ae;
    try { ae = require('./agent-engine'); } catch (e) { ae = null; }
    const savedCreateTask = ae && ae.createTask;
    const savedRunLoop = ae && ae.runAgentLoop;
    if (ae) {
      ae.createTask = () => ({ id: 'fake-task-1' });
      ae.runAgentLoop = async () => {};
    }
    let neo;
    try { neo = require('./lib/neocortex'); } catch (e) { neo = null; }
    const savedIncrementBond = neo && neo.incrementBond;
    const savedAddMemory = neo && neo.addMemory;
    if (neo) { neo.incrementBond = () => {}; neo.addMemory = () => {}; } // avoid writing backend/data/neocortex.json
    try {
      // hire-routes.js applies softAuth itself (unlike home/race-routes, which
      // expect it applied at the mount) — so simulate a verified session the
      // way softAuth actually recognizes one off-prod: the x-user-id header.
      const hireRouter = require('./hire-routes');
      const r = await callRoute(
        hireRouter, 'POST', '/api/hire/NEXUS',
        { task: 'do a thing', idempotencyKey: 'hire-idem-1' },
        { 'idempotency-key': 'hire-idem-1', 'x-user-id': 'u1' }
      );
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(calls[0].user, 'u1');
      assert.strictEqual(calls[0].nonce, 'hire-idem-1');

      process.env.NODE_ENV = 'production';
      const r2 = await callRoute(hireRouter, 'POST', '/api/hire/NEXUS', { task: 'x', user: 'attacker' }, {}, {});
      assert.strictEqual(r2.status, 401);
    } finally {
      x402mod.chargeCredits = savedCharge;
      if (ae) { ae.createTask = savedCreateTask; ae.runAgentLoop = savedRunLoop; }
      if (neo) { neo.incrementBond = savedIncrementBond; neo.addMemory = savedAddMemory; }
    }
  });

  // ── (A)+(D) skill-market-routes /listings/:id/buy: auth + idempotent dedupe ──

  await test('skill-market-routes /listings/:id/buy: auth required in production; Idempotency-Key dedupes the purchase record', async () => {
    const listingsFile = path.join(__dirname, 'data', 'skill-market.json');
    const purchasesFile = path.join(__dirname, 'data', 'skill-market-purchases.json');
    const restoreListings = backup(listingsFile);
    const restorePurchases = backup(purchasesFile);
    try {
      fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
      fs.writeFileSync(listingsFile, JSON.stringify([{ id: 'lst_test1', owner: 'seller1', type: 'skill', name: 'Test Skill', price: 5, payload: { hi: true }, sales: 0 }], null, 2));
      fs.writeFileSync(purchasesFile, '[]');

      const skillMarketRouter = require('./skill-market-routes');

      process.env.NODE_ENV = 'production';
      const rUnauth = await callRoute(skillMarketRouter, 'POST', '/listings/lst_test1/buy', { buyer: 'attacker' }, {}, {});
      assert.strictEqual(rUnauth.status, 401);

      const r1 = await callRoute(
        skillMarketRouter, 'POST', '/listings/lst_test1/buy', { buyer: 'someone-else', idempotencyKey: 'sk-idem-1' }, {},
        { userId: 'realbuyer', isAuthenticated: true }
      );
      assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
      assert.strictEqual(r1.body.purchase.buyer, 'realbuyer', 'buyer must come from auth, not body.buyer');

      const r2 = await callRoute(
        skillMarketRouter, 'POST', '/listings/lst_test1/buy', { idempotencyKey: 'sk-idem-1' }, {},
        { userId: 'realbuyer', isAuthenticated: true }
      );
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r2.body.replayed, true);
      assert.strictEqual(r2.body.purchase.id, r1.body.purchase.id, 'retry must return the SAME purchase, not a new one');

      const purchasesAfter = JSON.parse(fs.readFileSync(purchasesFile, 'utf8'));
      assert.strictEqual(purchasesAfter.length, 1, 'the idempotent retry must not create a second purchase row');
    } finally {
      restoreListings();
      restorePurchases();
    }
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log('\nFailures:');
    for (const f of failures) console.log(`  - ${f.name}: ${f.err && f.err.message}`);
    process.exit(1);
  }
  process.exit(0);
})();

function tmpFile() {
  return path.join(os.tmpdir(), `payment-hardening-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
}
