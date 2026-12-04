'use strict';
// User worlds: spec sanitising, authz, uploads, moderation, feed, and the paid-join money flow
// (server price, reserve→settle, idempotency, refunds, caps, kill switch, earnings, no payouts).
// Run: node --test backend/tests/security/worlds.test.js
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
process.env.BYOK_VERIFY = 'format';
delete process.env.DATABASE_URL;
delete process.env.ADMIN_TOKEN;
delete process.env.ADMIN_EMAILS;
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { open } = require('../../lib/db');
const { CreditLedger } = require('../../lib/credits/credit-ledger');
const spec = require('../../lib/worlds/spec');
const { createWorldsRouter, staticGuards } = require('../../routes/worlds-routes');
const { EARNINGS_CURRENCY, entryToMicros, split } = require('../../lib/worlds/joins');

const S = 1_000_000;
const OR_KEY = 'sk-or-v1-' + 'a'.repeat(64);

async function boot(extra = {}) {
  const db = open({ file: ':memory:' });
  const ledger = new CreditLedger({ db });
  const earn = new CreditLedger({ db, currency: EARNINGS_CURRENCY });
  const calls = { hosted: 0, byok: 0 };
  const goodWorld = JSON.stringify({ template: 'isles', title: 'Model Isles', props: [{ type: 'tree', x: 3, z: 4, s: 1, color: '#00ff00' }] });
  const llm = extra.llm || {
    hosted: async () => { calls.hosted++; return { content: goodWorld, provider: 'groq', model: 'llama', inputTokens: 400, outputTokens: 600 }; },
    byok: async () => { calls.byok++; return { content: goodWorld, provider: 'openrouter', model: 'x' }; },
  };
  const router = createWorldsRouter({ db, ledger, earnings: earn, llm, demo: null, env: { ...process.env, ...(extra.env || {}) }, hooks: extra.hooks });
  const app = express();
  app.use(staticGuards());
  app.use('/api/worlds', router);
  app.get('/worlds/player.html', (req, res) => res.send('<html></html>'));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, path, { as, body, headers } = {}) => {
    const h = { ...(headers || {}) };
    if (as) h['x-user-id'] = as;
    if (body !== undefined) h['content-type'] = 'application/json';
    const r = await fetch(base + '/api/worlds' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  return { db, ledger, earn, router, server, base, call, calls, close: () => server.close() };
}
async function published(ctx, owner, { entry, title } = {}) {
  const g = await ctx.call('POST', '/generate', { as: owner, body: { prompt: title || 'a quiet meadow', mode: 'quick' } });
  assert.equal(g.status, 201, JSON.stringify(g.body));
  const id = g.body.world.id;
  if (entry !== undefined) { const p = await ctx.call('PATCH', '/' + id, { as: owner, body: { entrySparks: entry } }); assert.equal(p.status, 200, JSON.stringify(p.body)); }
  const pub = await ctx.call('POST', '/' + id + '/publish', { as: owner, body: {} });
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  return id;
}

/* ── spec ─────────────────────────────────────────────────────────────── */
test('spec: untrusted input is rebuilt from an allow-list (no markup, no code, clamped)', () => {
  const s = spec.sanitizeSpec({
    template: 'nope', title: '<img src=x onerror=alert(1)>Hi', evil: '<script>alert(1)</script>', __proto__: { polluted: 1 },
    sky: { top: 'javascript:alert(1)', bottom: '#ABCDEF' },
    props: [{ type: '<script>', x: 1e9, z: -1e9, s: 99, r: 9999, color: 'red', onclick: 'x' }, ...Array.from({ length: 500 }, () => ({ type: 'tree' }))],
    npcs: [{ name: '<b>x</b>', line: 'hello <script>' }],
  });
  assert.equal(s.template, 'meadow');
  assert.ok(!/[<>]/.test(JSON.stringify(s)));
  assert.equal(s.sky.top, spec.TEMPLATES.meadow.sky.top);
  assert.equal(s.sky.bottom, '#abcdef');
  assert.equal(s.props.length, spec.LIMITS.maxProps);
  assert.equal(s.props[0].type, 'rock'); assert.equal(s.props[0].x, 40); assert.equal(s.props[0].s, 4); assert.equal(s.props[0].r, 360); assert.equal(s.props[0].color, '');
  assert.equal(s.evil, undefined); assert.equal(s.props[0].onclick, undefined);
  assert.throws(() => spec.sanitizeSpec('x'), /object/);
  assert.throws(() => spec.sanitizeSpec({ props: [{ type: 'tree', pad: 'x'.repeat(200000) }] }), /too large/);
});
test('spec: quick build is deterministic, valid and under the size cap', () => {
  const a = spec.quickBuild('a neon night market'), b = spec.quickBuild('a neon night market');
  assert.deepEqual(a, b); assert.equal(a.template, 'neon');
  assert.ok(Buffer.byteLength(JSON.stringify(a)) <= spec.LIMITS.maxBytes);
  assert.ok(spec.thumbSvg(a).startsWith('<svg'));
  assert.throws(() => spec.fromModelOutput('no json here', 'x'), /usable/);
});
test('money helpers: entry price is validated in integer micro-Sparks; split never creates or loses a micro', () => {
  assert.equal(entryToMicros(0), 0); assert.equal(entryToMicros('2.5'), 2_500_000); assert.equal(entryToMicros(0.05), 50_000);
  for (const bad of [-1, 'abc', 0.001, 0.049, 26, 1e9, 1.234]) assert.throws(() => entryToMicros(bad), /entry fee|minimum|maximum/, String(bad));
  for (const p of [10_000, 333_333, 1_000_001, 25_000_000]) { const x = split(p, 1000); assert.equal(x.fee + x.creator, p); }
});

/* ── authz, limits, uploads, drafts ───────────────────────────────────── */
test('anonymous users cannot write; drafts are owner-only (404 for others); admin can remove', async (t) => {
  const c = await boot(); t.after(c.close);
  assert.equal((await c.call('POST', '/generate', { body: { prompt: 'x world', mode: 'quick' } })).status, 401);
  const g = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'a snowy pass', mode: 'quick' } });
  assert.equal(g.status, 201); const id = g.body.world.id;
  assert.equal((await c.call('GET', '/' + id)).status, 404, 'anon cannot see a draft');
  assert.equal((await c.call('GET', '/' + id, { as: 'mallory' })).status, 404);
  assert.equal((await c.call('GET', '/' + id, { as: 'alice' })).status, 200);
  for (const [m, p, b] of [['PATCH', '/' + id, { title: 'pwn' }], ['POST', '/' + id + '/publish', {}], ['POST', '/' + id + '/unpublish', {}], ['DELETE', '/' + id], ['POST', '/' + id + '/thumb', { dataBase64: '' }]]) {
    assert.equal((await c.call(m, p, { as: 'mallory', body: b })).status, 404, m + ' ' + p);
  }
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'mallory' })).status, 404);
  assert.equal((await c.call('POST', '/' + id + '/publish', { as: 'alice', body: {} })).status, 200);
  assert.equal((await c.call('DELETE', '/' + id, { as: 'mallory' })).status, 404);
  assert.equal((await c.call('GET', '/w_doesnotexist1')).status, 404);
  assert.equal((await c.call('GET', '/' + encodeURIComponent("w_x'; DROP TABLE worlds;--"))).status, 404);
});
test('guests are refused; handle never exposes an email and is unique', async (t) => {
  const c = await boot(); t.after(c.close);
  assert.equal((await c.call('POST', '/generate', { as: 'guest:abc', body: { prompt: 'x world', mode: 'quick' } })).status, 401);
  const id = await published(c, 'alice@example.com');
  const f = await c.call('GET', '/feed');
  assert.ok(!JSON.stringify(f.body).includes('alice@example.com'));
  assert.match(f.body.items[0].creator.handle, /^@creator-[0-9a-f]{8}$/);
  assert.equal((await c.call('PUT', '/handle', { as: 'alice@example.com', body: { handle: 'Alice_W' } })).status, 200);
  assert.equal((await c.call('PUT', '/handle', { as: 'bob', body: { handle: 'alice_w' } })).status, 409);
  assert.equal((await c.call('PUT', '/handle', { as: 'bob', body: { handle: 'no spaces!' } })).status, 400);
  assert.equal((await c.call('GET', '/feed')).body.items[0].creator.handle, '@Alice_W');
  void id;
});
test('thumbnail upload: magic bytes + size limit; served nosniff with a sandboxing CSP', async (t) => {
  const c = await boot(); t.after(c.close);
  const g = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'x world', mode: 'quick' } }); const id = g.body.world.id;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]).toString('base64');
  assert.equal((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: png } })).body.mime, 'image/png');
  const html = Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.equal((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: html } })).status, 400);
  const svg = Buffer.from('<svg onload=alert(1)></svg>').toString('base64');
  assert.equal((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: svg } })).status, 400);
  assert.ok([400, 413].includes((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: Buffer.alloc(200 * 1024, 1).toString('base64') } })).status));
  assert.equal((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: Buffer.alloc(160 * 1024, 1).toString('base64') } })).status, 400, 'over 150 KB but under the body cap');
  assert.equal((await c.call('POST', '/' + id + '/thumb', { as: 'alice', body: { dataBase64: 'not base64 !!!' } })).status, 400);
  await c.call('POST', '/' + id + '/publish', { as: 'alice', body: {} });
  const r = await fetch(c.base + '/api/worlds/' + id + '/thumb');
  assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
});
test('player page gets a strict sandbox CSP; its modules get CORS (opaque origin)', async (t) => {
  const c = await boot(); t.after(c.close);
  const r = await fetch(c.base + '/worlds/player.html');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /sandbox allow-scripts/); assert.match(csp, /default-src 'none'/); assert.match(csp, /connect-src 'none'/);
  assert.doesNotMatch(csp, /allow-same-origin/); assert.doesNotMatch(csp, /unsafe-inline'?[^;]*script/);
});

/* ── publish limits, likes, reports, moderation, feed ─────────────────── */
test('publish limit, likes, reports auto-hide, admin queue + decisions', async (t) => {
  const c = await boot({ env: { WORLDS_MAX_PUBLISHED_PER_USER: '2', WORLDS_REPORT_AUTOHIDE: '2' } }); t.after(c.close);
  const a = await published(c, 'alice'); await published(c, 'alice');
  const g = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'third', mode: 'quick' } });
  assert.equal((await c.call('POST', '/' + g.body.world.id + '/publish', { as: 'alice', body: {} })).body.code, 'PUBLISH_LIMIT');
  assert.equal((await c.call('POST', '/' + a + '/like', { as: 'bob' })).body.likes, 1);
  assert.equal((await c.call('POST', '/' + a + '/like', { as: 'bob' })).body.likes, 1, 'idempotent');
  assert.equal((await c.call('POST', '/' + a + '/like', { as: 'carol' })).body.likes, 2);
  assert.equal((await c.call('DELETE', '/' + a + '/like', { as: 'bob' })).body.likes, 1);
  assert.equal((await c.call('POST', '/' + a + '/like')).status, 401);
  assert.equal((await c.call('POST', '/' + a + '/report', { as: 'alice', body: { reason: 'spam' } })).status, 400, 'cannot report own world');
  assert.equal((await c.call('POST', '/' + a + '/report', { as: 'bob', body: { reason: 'scam', note: '<b>x</b>' } })).body.hiddenPendingReview, false);
  assert.equal((await c.call('POST', '/' + a + '/report', { as: 'bob', body: { reason: 'scam' } })).body.duplicate, true);
  assert.equal((await c.call('GET', '/feed')).body.total, 2);
  assert.equal((await c.call('POST', '/' + a + '/report', { as: 'carol', body: { reason: 'hate' } })).body.hiddenPendingReview, true);
  assert.equal((await c.call('GET', '/feed')).body.total, 1, 'auto-hidden from the feed');
  assert.equal((await c.call('GET', '/' + a)).status, 404);
  const q = await c.call('GET', '/admin/queue'); assert.equal(q.body.queue[0].world.id, a); assert.equal(q.body.queue[0].reports.length, 2);
  assert.ok(!JSON.stringify(q.body).includes('<b>'));
  assert.equal((await c.call('POST', '/admin/' + a + '/decision', { body: { action: 'approve' } })).status, 200);
  assert.equal((await c.call('GET', '/feed')).body.total, 2, 'approved world is back');
  assert.equal((await c.call('POST', '/admin/' + a + '/decision', { body: { action: 'remove' } })).status, 200);
  assert.equal((await c.call('GET', '/feed')).body.total, 1);
  assert.equal((await c.call('POST', '/admin/' + a + '/decision', { body: { action: 'lol' } })).status, 400);
});
test('feed: newest/trending/top, free/paid filter, search, live count, no draft or spec leakage', async (t) => {
  const c = await boot(); t.after(c.close);
  const w1 = await published(c, 'alice', { title: 'old meadow' });
  const w2 = await published(c, 'bob', { title: 'neon market', entry: 2 });
  await c.call('POST', '/generate', { as: 'carol', body: { prompt: 'secret draft', mode: 'quick' } });
  await c.call('POST', '/' + w1 + '/like', { as: 'x1' }); await c.call('POST', '/' + w1 + '/like', { as: 'x2' });
  let f = await c.call('GET', '/feed?sort=new');
  assert.equal(f.body.total, 2); assert.equal(f.body.items[0].id, w2);
  assert.equal((await c.call('GET', '/feed?sort=top')).body.items[0].id, w1);
  assert.equal((await c.call('GET', '/feed?sort=trending')).body.items.length, 2);
  assert.deepEqual((await c.call('GET', '/feed?entry=paid')).body.items.map((i) => i.id), [w2]);
  assert.deepEqual((await c.call('GET', '/feed?entry=free')).body.items.map((i) => i.id), [w1]);
  assert.deepEqual((await c.call('GET', '/feed?q=NEON')).body.items.map((i) => i.id), [w2]);
  assert.ok(!JSON.stringify(f.body).includes('"props"'), 'feed does not ship the world spec');
  assert.equal(f.body.items.find((i) => i.id === w2).entry.sparks, '2.00');
  // live count comes from member heartbeats
  await c.call('POST', '/' + w1 + '/join', { as: 'x1', body: {} });
  assert.equal((await c.call('POST', '/' + w1 + '/presence', { as: 'x1', body: {} })).body.live, 1);
  assert.equal((await c.call('POST', '/' + w1 + '/presence', { as: 'stranger', body: {} })).status, 403);
  f = await c.call('GET', '/feed'); assert.equal(f.body.items.find((i) => i.id === w1).live, 1);
  assert.equal((await c.call('POST', '/' + w1 + '/presence', { as: 'x1', body: { leave: true } })).body.live, 0);
});

/* ── generation: quote, BYOK, credits ─────────────────────────────────── */
test('generate: quick is free; BYOK costs 0 Sparks and never touches the balance; bad key refused', async (t) => {
  const c = await boot(); t.after(c.close);
  await c.ledger.grant('alice', 5 * S, 'test', 'g1');
  const q = await c.call('POST', '/generate/quote', { as: 'alice', body: { prompt: 'an island town', mode: 'byok' } });
  assert.equal(q.body.modelCostSparks, '0.00');
  const bad = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'an island town', mode: 'byok', byokKey: 'sk-fake' } });
  assert.equal(bad.status, 400); assert.equal(bad.body.code, 'BAD_BYOK'); assert.equal(c.calls.byok + c.calls.hosted, 0, 'no silent fallback to a platform model');
  const ok = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'an island town', mode: 'byok', byokKey: OR_KEY } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body)); assert.equal(c.calls.byok, 1); assert.equal(c.calls.hosted, 0);
  assert.equal(ok.body.world.status, 'draft'); assert.equal(ok.body.spec.template, 'isles');
  assert.ok(!JSON.stringify(ok.body).includes(OR_KEY));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await c.ledger.balance('alice')).balance, 5 * S, 'BYOK debits nothing');
  const rc = await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'ignored key', mode: 'credits', byokKey: OR_KEY } });
  assert.equal(rc.status, 201); assert.equal(c.calls.hosted, 1, 'credits mode ignores a key and uses the hosted model');
});
test('generate with credits: price shown first, cap enforced before the run, charged only on success, receipt written', async (t) => {
  const c = await boot(); t.after(c.close);
  const prompt = 'a crystal cave with glowing pools';
  const q = await c.call('POST', '/generate/quote', { as: 'alice', body: { prompt, mode: 'credits' } });
  assert.equal(q.status, 200); assert.ok(q.body.estimateMicros > 0 && q.body.maxChargeMicros >= 1);
  // no balance → refused before any model call
  const poor = await c.call('POST', '/generate', { as: 'alice', body: { prompt, mode: 'credits' } });
  assert.equal(poor.status, 402); assert.equal(c.calls.hosted, 0);
  await c.ledger.grant('alice', 5 * S, 'test', 'g1');
  // cap below the estimate → 402 before any model call
  const capped = await c.call('POST', '/generate', { as: 'alice', body: { prompt, mode: 'credits', maxSparks: 0.000001 } });
  assert.equal(capped.status, 402); assert.equal(c.calls.hosted, 0);
  const ok = await c.call('POST', '/generate', { as: 'alice', body: { prompt, mode: 'credits' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body)); assert.equal(c.calls.hosted, 1);
  await new Promise((r) => setTimeout(r, 80));
  const bal = await c.ledger.balance('alice');
  assert.ok(bal.balance < 5 * S && bal.balance > 5 * S - q.body.maxChargeMicros - 1, 'charged real usage, never above the hold');
  assert.equal(bal.reserved, 0);
  const runs = await c.ledger.runs('alice'); assert.ok(runs.some((r) => r.status === 'settled' && r.chargedMicros > 0), 'receipt written');
});
test('generate with credits: model failure or unusable output charges nothing', async (t) => {
  let mode = 'throw';
  const c = await boot({ llm: { hosted: async () => { if (mode === 'throw') throw new Error('upstream'); return { content: 'sorry no json', provider: 'groq', model: 'm', inputTokens: 10, outputTokens: 10 }; }, byok: async () => { throw new Error('x'); } } });
  t.after(c.close);
  await c.ledger.grant('alice', 5 * S, 'test', 'g1');
  assert.equal((await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'a world', mode: 'credits' } })).status, 502);
  mode = 'junk';
  assert.equal((await c.call('POST', '/generate', { as: 'alice', body: { prompt: 'a world again', mode: 'credits' } })).status, 422);
  await new Promise((r) => setTimeout(r, 80));
  const bal = await c.ledger.balance('alice'); assert.equal(bal.balance, 5 * S); assert.equal(bal.reserved, 0);
  assert.equal((await c.call('GET', '/mine', { as: 'alice' })).body.items.length, 0, 'no draft saved for a failed run');
});

/* ── joins: free and paid ─────────────────────────────────────────────── */
test('free join: auto-admits, /play needs membership, owner always allowed', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice');
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).body.code, 'NOT_JOINED');
  assert.equal((await c.call('GET', '/' + id + '/play')).status, 401);
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'bob', body: {} })).body.free, true);
  const p = await c.call('GET', '/' + id + '/play', { as: 'bob' });
  assert.equal(p.status, 200); assert.ok(p.body.spec.props.length > 0);
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'alice' })).status, 200);
  assert.equal((await c.call('GET', '/feed', { as: 'bob' })).body.items[0].joined, true);
});
test('paid join: price read from the server, reserve→settle, receipt, creator + platform earnings in the ledger', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice', { entry: 2 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  const quote = await c.call('GET', '/' + id + '/quote', { as: 'bob' });
  assert.equal(quote.body.priceMicros, 2 * S); assert.equal(quote.body.priceSparks, '2.00'); assert.equal(quote.body.feeMicros, 200_000); assert.equal(quote.body.creatorMicros, 1_800_000);
  // a client cannot choose the price; a stale price is refused, not honoured
  const stale = await c.call('POST', '/' + id + '/join', { as: 'bob', body: { expectedMicros: 1 }, headers: { 'idempotency-key': 'key-stale-1' } });
  assert.equal(stale.status, 409); assert.equal(stale.body.code, 'PRICE_CHANGED'); assert.equal((await c.ledger.balance('bob')).balance, 5 * S);
  const noKey = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {} });
  assert.equal(noKey.status, 400); assert.equal(noKey.body.code, 'IDEMPOTENCY_KEY_REQUIRED');
  const j = await c.call('POST', '/' + id + '/join', { as: 'bob', body: { price: 0, priceMicros: 0, entrySparks: 0, expectedMicros: 2 * S }, headers: { 'idempotency-key': 'key-join-0001' } });
  assert.equal(j.status, 200, JSON.stringify(j.body)); assert.equal(j.body.receipt.status, 'settled'); assert.equal(j.body.receipt.chargedSparks, '2.00');
  const bal = await c.ledger.balance('bob'); assert.equal(bal.balance, 3 * S); assert.equal(bal.reserved, 0);
  assert.equal((await c.earn.balance('alice')).balance, 1_800_000, 'creator earning recorded');
  assert.equal((await c.earn.balance('__platform__')).balance, 200_000, 'platform fee recorded');
  assert.equal((await c.ledger.balance('alice')).balance, 0, 'earnings are NOT spendable credits');
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).status, 200);
  // replay: same key, no second charge
  const again = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-join-0001' } });
  assert.equal(again.status, 200); assert.equal((await c.ledger.balance('bob')).balance, 3 * S);
  // already a member with a NEW key: not charged again
  const again2 = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-join-0002' } });
  assert.equal(again2.body.already, true); assert.equal((await c.ledger.balance('bob')).balance, 3 * S);
  const rc = await c.call('GET', '/receipts', { as: 'bob' }); assert.equal(rc.body.receipts[0].status, 'settled');
  const e = await c.call('GET', '/earnings', { as: 'alice' });
  assert.equal(e.body.earnedSparks, '1.80'); assert.equal(e.body.payouts.enabled, false);
  // owner pays nothing to enter their own world
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'alice', body: {}, headers: { 'idempotency-key': 'key-owner-01' } })).body.owner, true);
});
test('paid join: concurrent retries with one key charge exactly once', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice', { entry: 1 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  const rs = await Promise.all(Array.from({ length: 6 }, () => c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'same-key-123' } })));
  assert.ok(rs.some((r) => r.status === 200));
  assert.equal((await c.ledger.balance('bob')).balance, 4 * S);
  assert.equal((await c.earn.balance('alice')).balance, 900_000);
});
test('paid join: insufficient credits → 402, nothing charged, no membership, receipt failed', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice', { entry: 3 });
  await c.ledger.grant('bob', 1 * S, 'test', 'g1');
  const r = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-poor-01' } });
  assert.equal(r.status, 402); assert.equal(r.body.code, 'INSUFFICIENT_CREDITS');
  assert.equal((await c.ledger.balance('bob')).balance, 1 * S);
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).status, 403);
  assert.equal((await c.call('GET', '/receipts', { as: 'bob' })).body.receipts[0].status, 'failed');
  assert.equal((await c.earn.balance('alice')).balance, 0);
});
test('paid join: a failure before payment releases the hold — nothing charged', async (t) => {
  let boom = true;
  const c = await boot({ hooks: { beforeSettle: async () => { if (boom) throw new Error('world exploded'); } } }); t.after(c.close);
  const id = await published(c, 'alice', { entry: 2 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  const r = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-fail-001' } });
  assert.equal(r.status, 502);
  const bal = await c.ledger.balance('bob'); assert.equal(bal.balance, 5 * S); assert.equal(bal.reserved, 0);
  assert.equal((await c.earn.balance('alice')).balance, 0);
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).status, 403);
  // retrying with the SAME key replays the failure; a NEW key can succeed
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-fail-001' } })).body.code, 'JOIN_FAILED');
  boom = false;
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-fail-002' } })).status, 200);
  assert.equal((await c.ledger.balance('bob')).balance, 3 * S);
});
test('paid join: a failure AFTER payment refunds the buyer in full and records no earnings', async (t) => {
  const c = await boot({ hooks: { afterSettle: async () => { throw new Error('earnings store down'); } } }); t.after(c.close);
  const id = await published(c, 'alice', { entry: 2 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  const r = await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'key-refund-1' } });
  assert.equal(r.status, 502); assert.equal(r.body.code, 'JOIN_FAILED_REFUNDED'); assert.equal(r.body.refunded, true);
  assert.equal((await c.ledger.balance('bob')).balance, 5 * S, 'made whole');
  assert.equal((await c.earn.balance('alice')).balance, 0);
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).status, 403);
  const hist = await c.ledger.history('bob'); assert.ok(hist.some((h) => h.kind === 'world_join_refund' && h.amount === 2 * S));
  assert.equal((await c.call('GET', '/receipts', { as: 'bob' })).body.receipts[0].status, 'refunded');
});
test('reconcile finishes a charged-but-unfinished join and fails an unpaid one', async (t) => {
  let now = Date.now();
  const c = await boot({ hooks: { afterSettle: async () => { if (c.crash) throw new Error('crash'); } } }); t.after(c.close);
  c.crash = false;
  const id = await published(c, 'alice', { entry: 2 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  // simulate a crash between settle and finish: settled reservation, receipt still 'held'
  const j = c.router.joins(); j.clock = () => now;
  const w = await c.router.store.get(id);
  const rid = 'wr_crash0001';
  await c.db.run("INSERT INTO worlds_receipts (id, user_id, world_id, creator_id, kind, status, price_micros, fee_micros, creator_micros, idempotency_key, day, created_at) VALUES (?, 'bob', ?, 'alice', 'join', 'held', ?, 200000, 1800000, 'k-crash', ?, ?)", [rid, id, 2 * S, new Date(now).toISOString().slice(0, 10), new Date(now - 10 * 60000).toISOString()]);
  await c.db.run("INSERT INTO worlds_members (world_id, user_id, status, receipt_id, created_at) VALUES (?, 'bob', 'pending', ?, ?)", [id, rid, new Date(now).toISOString()]);
  const res = await c.ledger.reserve('bob', 2 * S, 'world_join', 'worldjoin-hold:' + rid, { ttlMs: 60000 });
  await c.db.run('UPDATE worlds_receipts SET reservation_id = ? WHERE id = ?', [res.id, rid]);
  await c.ledger.settle(res.id, 2 * S);
  const out = await j.reconcile(); assert.equal(out.finished, 1);
  assert.equal((await c.earn.balance('alice')).balance, 1_800_000);
  assert.equal((await c.router.store.member(id, 'bob')).status, 'active');
  assert.equal((await j.reconcile()).finished, 0, 'idempotent');
  // an unpaid stale hold is failed and released
  await c.db.run("INSERT INTO worlds_receipts (id, user_id, world_id, creator_id, kind, status, price_micros, idempotency_key, day, created_at) VALUES ('wr_stale0001', 'carol', ?, 'alice', 'join', 'held', ?, 'k-stale', ?, ?)", [id, 2 * S, new Date(now).toISOString().slice(0, 10), new Date(now - 10 * 60000).toISOString()]);
  assert.equal((await j.reconcile()).failed, 1);
  assert.equal((await c.router.store.receipt('wr_stale0001')).status, 'failed');
  void w;
});
test('caps: per-user daily world-entry cap, per-world max price, paid-join kill switch (free keeps working)', async (t) => {
  const c = await boot({ env: { WORLDS_JOIN_DAILY_CAP_SPARKS: '3' } }); t.after(c.close);
  const w1 = await published(c, 'alice', { entry: 2 }), w2 = await published(c, 'alice', { entry: 2, title: 'second' }), free = await published(c, 'alice', { title: 'free one' });
  await c.ledger.grant('bob', 10 * S, 'test', 'g1');
  assert.equal((await c.call('POST', '/' + w1 + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'cap-key-001' } })).status, 200);
  const over = await c.call('POST', '/' + w2 + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'cap-key-002' } });
  assert.equal(over.status, 429); assert.equal(over.body.code, 'DAILY_CAP');
  assert.equal((await c.ledger.balance('bob')).balance, 8 * S);
  assert.equal((await c.call('PATCH', '/' + w1, { as: 'alice', body: { entrySparks: 26 } })).status, 400, 'above platform max');
  assert.equal((await c.call('PATCH', '/' + w1, { as: 'alice', body: { entrySparks: 0.001 } })).status, 400);
  assert.equal((await c.call('PATCH', '/' + w1, { as: 'alice', body: { entrySparks: -3 } })).status, 400);
  // kill switch
  const sw = await c.call('POST', '/admin/paid-joins', { body: { paused: true } }); assert.equal(sw.body.paused, true);
  const k = await c.call('POST', '/' + w2 + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'cap-key-003' } });
  assert.equal(k.status, 503); assert.equal(k.body.code, 'PAID_PAUSED');
  assert.equal((await c.call('POST', '/' + free + '/join', { as: 'bob', body: {} })).status, 200, 'free worlds unaffected');
  await c.call('POST', '/admin/paid-joins', { body: { paused: false } });
});
test('capacity: a full world refuses new joins before charging', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice', { entry: 1 });
  await c.call('PATCH', '/' + id, { as: 'alice', body: { maxPlayers: 1 } });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1'); await c.ledger.grant('carol', 5 * S, 'test', 'g2');
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'full-key-001' } })).status, 200);
  assert.equal((await c.call('POST', '/' + id + '/presence', { as: 'bob', body: {} })).body.live, 1);
  const r = await c.call('POST', '/' + id + '/join', { as: 'carol', body: {}, headers: { 'idempotency-key': 'full-key-002' } });
  assert.equal(r.status, 409); assert.equal(r.body.code, 'WORLD_FULL'); assert.equal((await c.ledger.balance('carol')).balance, 5 * S);
});
test('payouts: cash-out is disabled (403), still disabled with the flag on (501), no money moves', async (t) => {
  const c = await boot(); t.after(c.close);
  const r = await c.call('POST', '/earnings/cashout', { as: 'alice', body: { amount: 1 } });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'PAYOUTS_DISABLED');
  const c2 = await boot({ env: { WORLDS_PAYOUTS_ENABLED: 'true' } }); t.after(c2.close);
  const r2 = await c2.call('POST', '/earnings/cashout', { as: 'alice', body: { amount: 1 } });
  assert.equal(r2.status, 501);
  assert.equal((await c2.call('GET', '/config')).body.payouts.enabled, false);
});
test('unpublishing/removal: a removed or unpublished world cannot be joined or played', async (t) => {
  const c = await boot(); t.after(c.close);
  const id = await published(c, 'alice', { entry: 1 });
  await c.ledger.grant('bob', 5 * S, 'test', 'g1');
  await c.call('POST', '/' + id + '/join', { as: 'bob', body: {}, headers: { 'idempotency-key': 'unpub-key-1' } });
  await c.call('POST', '/' + id + '/unpublish', { as: 'alice', body: {} });
  assert.equal((await c.call('GET', '/' + id + '/play', { as: 'bob' })).status, 404);
  await c.call('POST', '/' + id + '/publish', { as: 'alice', body: {} });
  assert.equal((await c.call('DELETE', '/' + id, { as: 'alice' })).status, 200);
  assert.equal((await c.call('POST', '/' + id + '/join', { as: 'carol', body: {}, headers: { 'idempotency-key': 'unpub-key-2' } })).status, 404);
  assert.equal((await c.call('GET', '/receipts', { as: 'bob' })).body.receipts.length, 1, 'receipts survive removal');
});
