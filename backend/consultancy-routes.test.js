// node backend/consultancy-routes.test.js — B2B consultancy intake: valid leads are stored,
// missing required fields are rejected, honeypot submissions are dropped (fake success, nothing stored).
const assert = require('assert'), path = require('path'), os = require('os'), fs = require('fs'), http = require('http'), express = require('express');
const { JsonStore } = require('./lib/json-store'); const { makeRouter, validateIntake, SERVICES } = require('./consultancy-routes');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'consult-'));
const storeFile = path.join(dir, 'leads.json');
const app = express(); app.use('/api/consultancy', makeRouter({ store: new JsonStore(storeFile, { leads: [] }) }));
const srv = app.listen(0), port = srv.address().port;
function req(method, url, body) { return new Promise((ok, no) => { const d = body ? JSON.stringify(body) : null; const r = http.request({ port, path: url, method, headers: { 'content-type': 'application/json' } }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => ok({ status: res.statusCode, j: JSON.parse(s || '{}') })); }); r.on('error', no); if (d) r.write(d); r.end(); }); }
const stored = () => JSON.parse(fs.readFileSync(storeFile, 'utf8')).leads;
const GOOD = { businessName: 'Fernandina Dental Studio', contactName: 'Pat Owner', email: 'Pat@Example.com', phone: '(904) 555-0134', services: ['ai-receptionist', 'review-engine'], details: 'Phones ring off the hook at lunch.', callTime: 'Weekday mornings' };
(async () => { let pass = 0; const t = async (n, f) => { await f(); pass++; console.log('  ok ', n); };
  await t('service list is the honest slate (7 known services)', async () => { assert.strictEqual(SERVICES.length, 7); assert.ok(SERVICES.includes('ai-receptionist') && SERVICES.includes('custom-agents')); });
  await t('valid intake is accepted and stored with its fields', async () => { const r = await req('POST', '/api/consultancy/intake', GOOD); assert.strictEqual(r.status, 200); assert.strictEqual(r.j.ok, true); assert.ok(r.j.id);
    const leads = stored(); assert.strictEqual(leads.length, 1); const L = leads[0]; assert.strictEqual(L.businessName, GOOD.businessName); assert.strictEqual(L.email, 'pat@example.com');
    assert.deepStrictEqual(L.services, ['ai-receptionist', 'review-engine']); assert.strictEqual(L.status, 'new'); assert.ok(L.at); });
  await t('phone-only contact (no email) is accepted', async () => { const r = await req('POST', '/api/consultancy/intake', { businessName: 'Yulee Auto Care', contactName: 'Sam', phone: '9045550119' }); assert.strictEqual(r.j.ok, true); assert.strictEqual(stored().length, 2); });
  await t('missing business name is rejected (400, nothing stored)', async () => { const r = await req('POST', '/api/consultancy/intake', { contactName: 'X', email: 'x@example.com' }); assert.strictEqual(r.status, 400); assert.strictEqual(r.j.ok, false); assert.strictEqual(stored().length, 2); });
  await t('missing contact name is rejected', async () => { const r = await req('POST', '/api/consultancy/intake', { businessName: 'X LLC', email: 'x@example.com' }); assert.strictEqual(r.status, 400); assert.strictEqual(stored().length, 2); });
  await t('no email and no phone is rejected', async () => { const r = await req('POST', '/api/consultancy/intake', { businessName: 'X LLC', contactName: 'X' }); assert.strictEqual(r.status, 400); assert.strictEqual(stored().length, 2); });
  await t('malformed email is rejected', async () => { const r = await req('POST', '/api/consultancy/intake', { businessName: 'X LLC', contactName: 'X', email: 'not-an-email' }); assert.strictEqual(r.status, 400); assert.strictEqual(stored().length, 2); });
  await t('unknown services are filtered out, known ones kept', async () => { const v = validateIntake({ businessName: 'B', contactName: 'C', email: 'a@b.co', services: ['lead-finder', 'teleportation', 'lead-finder'] }); assert.deepStrictEqual(v.lead.services, ['lead-finder']); });
  await t('honeypot submission is dropped: success shape, nothing stored', async () => { const r = await req('POST', '/api/consultancy/intake', Object.assign({}, GOOD, { company_website: 'http://spam.example' })); assert.strictEqual(r.status, 200); assert.strictEqual(r.j.ok, true); assert.strictEqual(r.j.id, null); assert.strictEqual(stored().length, 2); });
  console.log(pass + ' passed, 0 failed'); srv.close(); fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); srv.close(); process.exit(1); });
