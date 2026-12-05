/**
 * cosmetics-routes.test.js — Forge character-kit cosmetics store.
 * Accessories are back: public/assets/accessories/catalog.json serves 13
 * priced items (an earlier version of this suite asserted an empty shelf
 * from the period when accessories were removed — that premise is stale).
 * What this suite now pins is the route's honesty contract: the catalog
 * serves the real priced items, an unknown accessory is rejected 400
 * before any operative lookup, and a real accessory with a missing
 * operative is 404.
 */
const express = require('express');
const request = require('supertest');
const routes = require('../cosmetics-routes');

function makeApp(userId) {
  const app = express();
  app.use(express.json());
  if (userId !== undefined) {
    app.use((req, _res, next) => { req.userId = userId; next(); });
  }
  app.use('/api/cosmetics', routes);
  return app;
}

describe('GET /api/cosmetics/catalog', () => {
  test('serves the accessory catalog from public/assets/accessories/catalog.json', async () => {
    const res = await request(makeApp('u1')).get('/api/cosmetics/catalog');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(Array.isArray(res.body.accessories)).toBe(true);
    let expected = 0;
    try { const j = require('../../public/assets/accessories/catalog.json'); expected = (Array.isArray(j) ? j : (j.accessories || [])).length; } catch (_) {}
    expect(res.body.accessories.length).toBe(expected);
    expect(res.body.accessories.length).toBe(13);
    for (const a of res.body.accessories) {
      expect(typeof a.id).toBe('string');
      expect(a.sparksPrice).toBeGreaterThan(0);
    }
  });
});

describe('POST /api/cosmetics/purchase', () => {
  test('rejects an accessory that is not in the catalog', async () => {
    const res = await request(makeApp('u1')).post('/api/cosmetics/purchase')
      .send({ operativeId: 'any', accessoryId: 'definitely_not_an_item_zz' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('unknown accessory');
  });

  test('a real accessory with a missing operative is 404', async () => {
    const res = await request(makeApp('u1')).post('/api/cosmetics/purchase')
      .send({ operativeId: 'no-such-operative', accessoryId: 'hat_crown' });
    expect(res.status).toBe(404);
    expect(res.body.error).toContain('operative not found');
  });
});
