// node backend/worldgen-routes.test.js — World Forge: signed-in only, metered in Sparks,
// no Sparks = no world, SIM worlds labelled SIM, tickets pay the owner 95/5 and never double-charge.
const assert = require('assert'), path = require('path'), os = require('os'), fs = require('fs'), http = require('http'), express = require('express');

// Stub auth-guard BEFORE the routes module loads it: x-test-user header = signed-in identity.
const authPath = require.resolve('./auth-guard.js');
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { softAuth: (req, _res, next) => { const u = req.headers['x-test-user']; if (u) { req.userId = u; req.isAuthenticated = true; } next(); } } };

const { JsonStore } = require('./lib/json-store');
const { makeRouter } = require('./worldgen-routes');
const meter = require('./credit-meter'); // the REAL meter, reading the REAL credit-costs.json

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worldgen-'));
// Fake economy with the real contract, in ledger units (100 units = 1 Spark):
// spendSparks/grantSparks are idempotent per key; spend throws INSUFFICIENT_FUNDS.
const bal = { rich: 100000, poor: 10, guest: 100000 }, seen = new Set();
const toUnits = (s) => Math.round(s * 100);
const economy = {
  async getBalance(u) { return bal[u] || 0; },
  async spendSparks(u, s, _reason, key) { if (seen.has(key)) return { replayed: true }; const un = toUnits(s); if ((bal[u] || 0) < un) { const e = new Error('no'); e.code = 'INSUFFICIENT_FUNDS'; throw e; } bal[u] -= un; seen.add(key); return { ok: true }; },
  async grantSparks(u, s, _reason, key) { if (seen.has(key)) return { replayed: true }; bal[u] = (bal[u] || 0) + toUnits(s); seen.add(key); return { ok: true }; },
};
const storeFile = path.join(dir, 'worldgen.json');
const app = express();
app.use('/api/worldgen', makeRouter({ store: new JsonStore(storeFile, { worlds: {} }), economy, meter, worldlabs: { apiKey: '', fetchImpl: null } }));
const srv = app.listen(0), port = srv.address().port;
function req(method, url, body, user) { return new Promise((ok, no) => { const d = body ? JSON.stringify(body) : null; const r = http.request({ port, path: url, method, headers: Object.assign({ 'content-type': 'application/json' }, user ? { 'x-test-user': user } : {}) }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode, j: JSON.parse(s || '{}') })); }); r.on('error', no); if (d) r.write(d); r.end(); }); }

(async () => { let pass = 0; const t = async (n, f) => { await f(); pass++; console.log('  ok ', n); };
  let worldId, draftId, privId;
  await t('credit meter carries the worldgen costs (25 / 200 / 300 credits)', async () => {
    assert.strictEqual(meter.getActionCost('worldgen_draft'), 25);
    assert.strictEqual(meter.getActionCost('worldgen_standard'), 200);
    assert.strictEqual(meter.getActionCost('worldgen_plus'), 300);
  });
  await t('pricing is public, SIM without a key, proposed Sparks prices + tier perks', async () => {
    const r = await req('GET', '/api/worldgen/pricing');
    assert.strictEqual(r.j.ok, true); assert.strictEqual(r.j.mode, 'SIM'); assert.strictEqual(r.j.liveCapable, false);
    assert.strictEqual(r.j.tiers.draft.sparks, 0.25); assert.strictEqual(r.j.tiers.standard.sparks, 2); assert.strictEqual(r.j.tiers.plus.sparks, 3);
    assert.strictEqual(r.j.tiers.standard.model, 'marble-1.1');
    assert.deepStrictEqual(r.j.perks.map((p) => [p.plan, p.priceUsd]), [['Build', 9], ['Builder', 19], ['Pro', 49]]);
  });
  await t('anonymous callers get 401 on generate / mine / worlds / ticket', async () => {
    assert.strictEqual((await req('POST', '/api/worldgen/generate', { prompt: 'a calm room' })).status, 401);
    assert.strictEqual((await req('GET', '/api/worldgen/mine')).status, 401);
    assert.strictEqual((await req('GET', '/api/worldgen/worlds')).status, 401);
    assert.strictEqual((await req('POST', '/api/worldgen/world_x/ticket', {})).status, 401);
  });
  await t('not enough Sparks -> 402, balance untouched, nothing stored', async () => {
    const r = await req('POST', '/api/worldgen/generate', { prompt: 'a grand realm', type: 'realm', tier: 'standard' }, 'poor');
    assert.strictEqual(r.status, 402); assert.strictEqual(r.j.needed, 2);
    assert.strictEqual(bal.poor, 10);
    assert.strictEqual((await req('GET', '/api/worldgen/mine', null, 'poor')).j.worlds.length, 0);
  });
  await t('SIM generation returns a stored, SIM-labelled world and charges 2 Sparks', async () => {
    const r = await req('POST', '/api/worldgen/generate', { prompt: 'emerald reading room with a window bay', type: 'room', tier: 'standard' }, 'rich');
    assert.strictEqual(r.j.ok, true); assert.strictEqual(r.j.chargedSparks, 2);
    const w = r.j.world; worldId = w.id;
    assert.strictEqual(w.mode, 'SIM'); assert.strictEqual(w.status, 'ready'); assert.strictEqual(w.visit, 'private');
    assert.strictEqual(w.model, 'marble-1.1'); assert.ok(w.assets && w.assets.scene && w.assets.scene.kind === 'sim-scene');
    assert.strictEqual(bal.rich, 100000 - 200);
    const mine = (await req('GET', '/api/worldgen/mine', null, 'rich')).j.worlds;
    assert.strictEqual(mine.length, 1); assert.strictEqual(mine[0].id, worldId);
    const onDisk = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
    assert.ok(onDisk.worlds[worldId] && onDisk.worlds[worldId].owner === 'rich');
  });
  await t('draft tier charges 0.25 Sparks', async () => {
    const r = await req('POST', '/api/worldgen/generate', { prompt: 'quick draft office', type: 'office', tier: 'draft' }, 'rich');
    assert.strictEqual(r.j.ok, true); draftId = r.j.world.id;
    assert.strictEqual(bal.rich, 100000 - 200 - 25);
  });
  await t('validation: bad tier / bad type / short prompt -> 400, no charge', async () => {
    const before = bal.rich;
    assert.strictEqual((await req('POST', '/api/worldgen/generate', { prompt: 'fine prompt', tier: 'mega' }, 'rich')).status, 400);
    assert.strictEqual((await req('POST', '/api/worldgen/generate', { prompt: 'fine prompt', type: 'castle' }, 'rich')).status, 400);
    assert.strictEqual((await req('POST', '/api/worldgen/generate', { prompt: 'no' }, 'rich')).status, 400);
    assert.strictEqual(bal.rich, before);
  });
  await t('settings: only the owner can change them (stranger -> 404)', async () => {
    assert.strictEqual((await req('PATCH', '/api/worldgen/' + worldId + '/settings', { visit: 'open' }, 'guest')).status, 404);
    const bad = await req('PATCH', '/api/worldgen/' + worldId + '/settings', { visit: 'paid' }, 'rich');
    assert.strictEqual(bad.status, 400); // paid without a price
    const ok = await req('PATCH', '/api/worldgen/' + worldId + '/settings', { visit: 'paid', accessPriceSparks: 2, allowed: ['vip1'] }, 'rich');
    assert.strictEqual(ok.j.ok, true); assert.strictEqual(ok.j.world.visit, 'paid'); assert.strictEqual(ok.j.world.accessPriceSparks, 2);
  });
  await t('paid world is listed for others without assets until they hold a ticket', async () => {
    const list = (await req('GET', '/api/worldgen/worlds', null, 'guest')).j.worlds;
    const w = list.find((x) => x.id === worldId);
    assert.ok(w); assert.strictEqual(w.canEnter, false); assert.strictEqual(w.assets, undefined);
  });
  await t('ticket: visitor pays 2 Sp, owner receives 1.9 (95/5), replay never double-charges', async () => {
    const richBefore = bal.rich, guestBefore = bal.guest;
    const r = await req('POST', '/api/worldgen/' + worldId + '/ticket', {}, 'guest');
    assert.strictEqual(r.j.ok, true); assert.strictEqual(r.j.price, 2);
    assert.strictEqual(bal.guest, guestBefore - 200); assert.strictEqual(bal.rich, richBefore + 190);
    const again = await req('POST', '/api/worldgen/' + worldId + '/ticket', {}, 'guest');
    assert.strictEqual(again.j.replayed, true);
    assert.strictEqual(bal.guest, guestBefore - 200); assert.strictEqual(bal.rich, richBefore + 190);
    const view = (await req('GET', '/api/worldgen/' + worldId, null, 'guest')).j.world;
    assert.strictEqual(view.canEnter, true); assert.ok(view.assets);
  });
  await t('ticket on a non-paid world -> 400; owner buying own ticket is a no-op', async () => {
    assert.strictEqual((await req('POST', '/api/worldgen/' + draftId + '/ticket', {}, 'guest')).status, 400);
    const own = await req('POST', '/api/worldgen/' + worldId + '/ticket', {}, 'rich');
    assert.strictEqual(own.j.alreadyOwner, true);
  });
  await t('private world is invisible to strangers (404 + absent from listing)', async () => {
    const r = await req('POST', '/api/worldgen/generate', { prompt: 'my private realm', type: 'realm', tier: 'draft' }, 'rich');
    privId = r.j.world.id;
    assert.strictEqual((await req('GET', '/api/worldgen/' + privId, null, 'guest')).status, 404);
    const list = (await req('GET', '/api/worldgen/worlds', null, 'guest')).j.worlds;
    assert.ok(!list.some((x) => x.id === privId));
  });
  console.log(pass + ' passed, 0 failed'); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); srv.close(); process.exit(1); });

// ── LIVE path against a FAKE World Labs fetch (no real key, no real API) ──
(async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'worldgen-live-'));
  const bal2 = { live1: 100000, live2: 100000 }, seen2 = new Set();
  const economy2 = {
    async getBalance(u) { return bal2[u] || 0; },
    async spendSparks(u, s, _r, key) { if (seen2.has(key)) return { replayed: true }; const un = Math.round(s * 100); if ((bal2[u] || 0) < un) { const e = new Error('no'); e.code = 'INSUFFICIENT_FUNDS'; throw e; } bal2[u] -= un; seen2.add(key); return { ok: true }; },
    async grantSparks(u, s, _r, key) { if (seen2.has(key)) return { replayed: true }; bal2[u] = (bal2[u] || 0) + Math.round(s * 100); seen2.add(key); return { ok: true }; },
  };
  const state = { starts: 0, failOp: false };
  const jsonRes = (obj, status) => ({ ok: !status || status < 300, status: status || 200, json: async () => obj, headers: { get: () => null } });
  const fakeFetch = async (url) => {
    const u = String(url);
    if (u.includes('/marble/v1/worlds:generate')) { state.starts++; return jsonRes({ operation_id: 'op_1', done: false, error: null, metadata: { world_id: 'wl_1' }, cost: null }); }
    if (u.includes('/marble/v1/operations/')) {
      if (state.failOp) return jsonRes({ operation_id: 'op_1', done: true, error: { code: 7, message: 'content rejected' }, metadata: { world_id: 'wl_1' }, cost: null });
      return jsonRes({ operation_id: 'op_1', done: true, error: null, metadata: { world_id: 'wl_1', progress: { status: 'SUCCEEDED' } }, cost: { total_credits: 1580, line_items: [] } });
    }
    if (u.includes('/marble/v1/worlds/wl_1')) return jsonRes({ world_id: 'wl_1', world_marble_url: 'https://marble.worldlabs.ai/world/wl_1', assets: { splats: { spz_urls: { '500k': 'https://cdn.example/splat.spz', 'full_res': 'https://cdn.example/full.spz' }, semantics_metadata: { metric_scale_factor: 2.5, ground_plane_offset: 1.25 } }, mesh: { collider_mesh_url: 'https://cdn.example/collider.glb' }, imagery: { pano_url: 'https://cdn.example/pano.png' }, thumbnail_url: 'https://cdn.example/thumb.jpg', caption: 'a test world' } });
    return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => new TextEncoder().encode('FAKEBYTES-' + u.split('/').pop()).buffer };
  };
  const app2 = express();
  app2.use('/api/worldgen', makeRouter({ store: new JsonStore(path.join(dir2, 'w.json'), { worlds: {} }), economy: economy2, meter, worldlabs: { apiKey: 'opaque-test-key', fetchImpl: fakeFetch, pollMs: 1, backoffMs: 1, startIntervalMs: 0, maxStartsPerHour: 60 }, assetsDir: path.join(dir2, 'assets') }));
  const srv2 = app2.listen(0), port2 = srv2.address().port;
  function req2(method, url, body, user, raw) { return new Promise((ok, no) => { const d = body ? JSON.stringify(body) : null; const r = http.request({ port: port2, path: url, method, headers: Object.assign({ 'content-type': 'application/json' }, user ? { 'x-test-user': user } : {}) }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode, j: raw ? null : JSON.parse(s || '{}'), body: s })); }); r.on('error', no); if (d) r.write(d); r.end(); }); }
  const until = async (fn, timeoutMs) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > timeoutMs) throw new Error('timeout waiting for world state'); await new Promise((r) => setTimeout(r, 25)); } };
  let pass = 0; const t = async (n, f) => { await f(); pass++; console.log('  ok ', n); };
  try {
    await t('LIVE: generation queues, settles ready with vendor id + exact credit cost + scale semantics', async () => {
      const r = await req2('POST', '/api/worldgen/generate', { prompt: 'a live test office', type: 'office', tier: 'standard' }, 'live1');
      assert.strictEqual(r.j.world.mode, 'LIVE'); assert.strictEqual(r.j.world.status, 'generating');
      const w = await until(async () => { const m = (await req2('GET', '/api/worldgen/mine', null, 'live1')).j.worlds[0]; return m && m.status === 'ready' ? m : null; }, 8000);
      assert.strictEqual(w.vendorWorldId, 'wl_1'); assert.strictEqual(w.totalCredits, 1580);
      assert.strictEqual(w.assets.scale.metricScaleFactor, 2.5); assert.strictEqual(w.assets.scale.groundPlaneOffset, 1.25);
      assert.strictEqual(w.assets.rehosted, true); assert.ok(w.assets.urls && w.assets.urls.splat && w.assets.urls.collider);
      assert.strictEqual(bal2.live1, 100000 - 200);
      global.__liveWorldId = w.id;
    });
    await t('LIVE: re-hosted asset is served through our route to the owner, 404 to a stranger', async () => {
      const own = await req2('GET', '/api/worldgen/' + global.__liveWorldId + '/asset/splat', null, 'live1', true);
      assert.strictEqual(own.status, 200); assert.ok(own.body.includes('FAKEBYTES-splat.spz'));
      assert.strictEqual((await req2('GET', '/api/worldgen/' + global.__liveWorldId + '/asset/splat', null, 'live2', true)).status, 404);
    });
    await t('LIVE: a failed vendor operation marks the world failed (never faked) and refunds the charge', async () => {
      state.failOp = true;
      const before = bal2.live2;
      await req2('POST', '/api/worldgen/generate', { prompt: 'a doomed draft', type: 'room', tier: 'draft' }, 'live2');
      const w = await until(async () => { const m = (await req2('GET', '/api/worldgen/mine', null, 'live2')).j.worlds[0]; return m && m.status === 'failed' ? m : null; }, 8000);
      assert.ok(/content rejected/.test(w.error));
      assert.strictEqual(bal2.live2, before); // charged 25 units, then refunded in full
    });
    console.log('LIVE suite: ' + pass + ' passed, 0 failed');
  } catch (e) { console.error(e); process.exitCode = 1; }
  srv2.close(); fs.rmSync(dir2, { recursive: true, force: true });
})();
