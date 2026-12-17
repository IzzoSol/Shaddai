// node backend/city-deed-routes.test.js — city plot deeds: catalog carries real plot data,
// occupied parcels are not claimable, pricing-unset never charges, one owner one debit.
const assert = require('assert'), path = require('path'), os = require('os'), fs = require('fs'), http = require('http'), express = require('express');
const { JsonStore } = require('./lib/json-store');
const { makeCityDeedRouter, buildCatalog, occupantFor } = require('./city-deed-routes');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'citydeeds-'));
// fake economy with the real contract: spend(user, amount, reason, idemKey) idempotent per key, throws INSUFFICIENT_FUNDS
const bal = { rich: 10000000, poor: 100, rich2: 10000000 }, seen = new Set(), debits = [];
const economy = { async spend(u, amt, reason, key) { if (seen.has(key)) return { replayed: true }; if ((bal[u] || 0) < amt) { const e = new Error('no'); e.code = 'INSUFFICIENT_FUNDS'; throw e; } bal[u] -= amt; seen.add(key); debits.push([u, amt, key]); return { ok: true }; } };
const app = express(); app.use((req, _r, next) => { req.userId = req.headers['x-test-user'] || undefined; next(); });
// test-only unit price so the money path can run; the shipped default stays unset (503).
app.use('/api/city-deeds', makeCityDeedRouter({ store: new JsonStore(path.join(dir, 'd.json'), { deeds: {} }), economy, pricePerM2: 1 }));
app.use('/api/city-deeds-unpriced', makeCityDeedRouter({ store: new JsonStore(path.join(dir, 'u.json'), { deeds: {} }), economy, pricePerM2: null }));
const srv = app.listen(0), port = srv.address().port;
function req(method, url, body, user) { return new Promise((ok, no) => { const d = body ? JSON.stringify(body) : null; const r = http.request({ port, path: url, method, headers: Object.assign({ 'content-type': 'application/json' }, user ? { 'x-test-user': user } : {}) }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode, j: JSON.parse(s || '{}') })); }); r.on('error', no); if (d) r.write(d); r.end(); }); }
(async () => { let pass = 0; const t = async (n, f) => { await f(); pass++; console.log('  ok ', n); };
  const cat = buildCatalog({});
  const ring = cat.filter((c) => c.source === 'city-ring'), sw = cat.filter((c) => c.source === 'city-sw');
  await t('catalog: 159 ring plots + SW plots, sources labelled, districts distinct', async () => {
    assert.strictEqual(ring.length, 159); assert.ok(sw.length > 1000);
    assert.ok(ring.every((c) => c.zone === 'ring')); assert.ok(sw.every((c) => c.zone === 'city-sw'));
  });
  await t('occupied parcels: building-overlap plots are built + not claimable, clear plots open', async () => {
    const built = ring.filter((c) => c.baseState === 'built'), open = ring.filter((c) => c.baseState === 'open');
    assert.strictEqual(built.length, 79); assert.strictEqual(open.length, 80);
    assert.ok(built.every((c) => c.occupant)); assert.ok(open.every((c) => !c.occupant));
    const rb = ring.filter((c) => c.roadBlocked);
    assert.strictEqual(rb.length, 4);
    assert.deepStrictEqual(rb.map((c) => c.plotId).sort(), ['PLOT-R1-052', 'PLOT-R1-055', 'PLOT-R1-073', 'PLOT-R1-076']);
  });
  await t('occupantFor finds the coincident building', async () => {
    const occ = occupantFor({ x_m: 0, y_m: 0, size_m: 70 }, [{ x_m: 0, y_m: 0, len_m: 40, key: 'sc-garden' }]);
    assert.strictEqual(occ.key, 'sc-garden');
    assert.strictEqual(occupantFor({ x_m: 500, y_m: 0, size_m: 70 }, [{ x_m: 0, y_m: 0, len_m: 40 }]), null);
  });
  const openPlot = ring.find((c) => c.baseState === 'open' && !c.roadBlocked).plotId;
  const builtPlot = ring.find((c) => c.baseState === 'built').plotId;
  await t('catalog endpoint: counts + pricing set + records carry data, no raw owner ids', async () => {
    const r = await req('GET', '/api/city-deeds/catalog');
    assert.strictEqual(r.j.counts.total, cat.length); assert.strictEqual(r.j.pricing.set, true);
    const rec = r.j.plots.find((p) => p.plotId === openPlot);
    assert.strictEqual(rec.state, 'open'); assert.strictEqual(rec.claimable, true);
    assert.strictEqual(rec.area_m2, 4900); assert.strictEqual(rec.price_sparks, 4900);
    assert.ok(!('owner' in rec)); assert.strictEqual(rec.owner_ref, null);
  });
  await t('pricing unset: price null + buy 503 PRICING_NOT_SET, no debit, no deed', async () => {
    const r = await req('POST', '/api/city-deeds-unpriced/buy', { plotId: openPlot }, 'rich');
    assert.strictEqual(r.status, 503); assert.strictEqual(r.j.code, 'PRICING_NOT_SET');
    const c = await req('GET', '/api/city-deeds-unpriced/catalog');
    assert.strictEqual(c.j.pricing.set, false);
    assert.strictEqual(c.j.plots.find((p) => p.plotId === openPlot).price_sparks, null);
    assert.strictEqual(debits.length, 0);
  });
  await t('must be signed in', async () => { assert.strictEqual((await req('POST', '/api/city-deeds/buy', { plotId: openPlot })).status, 401); });
  await t('unknown plot 404', async () => { assert.strictEqual((await req('POST', '/api/city-deeds/buy', { plotId: 'PLOT-NOPE' }, 'rich')).status, 404); });
  await t('occupied parcel cannot be claimed (409, not charged)', async () => {
    const r = await req('POST', '/api/city-deeds/buy', { plotId: builtPlot }, 'rich');
    assert.strictEqual(r.status, 409); assert.strictEqual(debits.length, 0);
  });
  await t('road-blocked plot cannot be claimed (409, not charged)', async () => {
    const r = await req('POST', '/api/city-deeds/buy', { plotId: 'PLOT-R1-052' }, 'rich');
    assert.strictEqual(r.status, 409); assert.strictEqual(debits.length, 0);
    const c = await req('GET', '/api/city-deeds/catalog');
    const rec = c.j.plots.find((p) => p.plotId === 'PLOT-R1-052');
    assert.strictEqual(rec.road_blocked, true); assert.strictEqual(rec.claimable, false);
  });
  await t('buy debits once and records the owner with a record ref', async () => {
    const before = bal.rich;
    const r = await req('POST', '/api/city-deeds/buy', { plotId: openPlot }, 'rich');
    assert.strictEqual(r.j.ok, true); assert.strictEqual(bal.rich, before - 4900);
    assert.strictEqual(r.j.plot.state, 'claimed'); assert.strictEqual(r.j.plot.deed_kind, 'deed');
    assert.ok(r.j.plot.owner_ref.startsWith('owner:')); assert.ok(r.j.plot.record_ref.startsWith('rec:'));
    const pub = await req('GET', '/api/city-deeds');
    assert.strictEqual(pub.j.deeds[openPlot].owner_ref, r.j.plot.owner_ref);
    assert.ok(!JSON.stringify(pub.j).includes('"rich"'));
  });
  await t('retry by the owner is a replay (no second debit)', async () => {
    const r = await req('POST', '/api/city-deeds/buy', { plotId: openPlot }, 'rich');
    assert.strictEqual(r.j.replayed, true); assert.strictEqual(debits.length, 1);
  });
  await t('someone else cannot buy a claimed plot (409, not charged)', async () => {
    const before = bal.rich2;
    assert.strictEqual((await req('POST', '/api/city-deeds/buy', { plotId: openPlot }, 'rich2')).status, 409);
    assert.strictEqual(bal.rich2, before);
  });
  await t('not enough Sparks -> 402 and no deed', async () => {
    const p2 = ring.filter((c) => c.baseState === 'open' && !c.roadBlocked)[1].plotId;
    assert.strictEqual((await req('POST', '/api/city-deeds/buy', { plotId: p2 }, 'poor')).status, 402);
    const pub = await req('GET', '/api/city-deeds'); assert.ok(!pub.j.deeds[p2]);
  });
  await t('mine lists only the caller plots with full records', async () => {
    const m = await req('GET', '/api/city-deeds/mine', null, 'rich');
    assert.strictEqual(m.j.plots.length, 1); assert.strictEqual(m.j.plots[0].plotId, openPlot);
    assert.strictEqual((await req('GET', '/api/city-deeds/mine', null, 'rich2')).j.plots.length, 0);
    assert.strictEqual((await req('GET', '/api/city-deeds/mine')).status, 401);
  });
  await t('SW plot claim path works on the same deed surface', async () => {
    const swOpen = sw.find((c) => c.baseState === 'open');
    const r = await req('POST', '/api/city-deeds/buy', { plotId: swOpen.plotId }, 'rich2');
    assert.strictEqual(r.j.ok, true); assert.strictEqual(r.j.plot.source, 'city-sw');
    assert.strictEqual(r.j.plot.price_sparks, swOpen.area_m2);
  });
  console.log(pass + ' passed, 0 failed'); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); srv.close(); process.exit(1); });
