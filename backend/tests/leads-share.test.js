'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createShareStore, createShareRouter, MAX_CIPHERTEXT_BYTES } = require('../lib/leads/share');

const T0 = Date.parse('2026-12-10T12:00:00Z');
const b64url = (b) => Buffer.from(b).toString('base64url');

/* Mirror of the browser format in public/leads/share.html:
   AES-256-GCM, 12-byte IV, auth tag appended to ciphertext. */
function encryptSnapshot(leads) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify({ leads, sharedAt: T0 }), 'utf8'),
    cipher.final(),
  ]);
  return { key, iv: b64url(iv), ciphertext: b64url(Buffer.concat([body, cipher.getAuthTag()])) };
}
function decryptSnapshot(key, ivB64, ciphertextB64) {
  const raw = Buffer.from(ciphertextB64, 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(0, -16)), decipher.final()]).toString('utf8'));
}

describe('Lead Desk slice 5 private expiring share link', () => {
  test('round-trip: server stores ciphertext only, viewer decrypts', () => {
    const store = createShareStore({ now: () => T0 });
    const leads = [{ author: 'shopowner', source: 'hn', url: 'https://example.com/1', quote: 'looking for a tool', postedAt: null }];
    const snap = encryptSnapshot(leads);
    const created = store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ttlHours: 72, ip: '1.2.3.4' });
    expect(created.id).toBeTruthy();
    expect(created.ownerToken).toBeTruthy();
    expect(created.expiresAt).toBe(T0 + 72 * 3600 * 1000);
    const got = store.get(created.id);
    expect(got.ciphertext).toBe(snap.ciphertext);
    expect(JSON.stringify(got)).not.toContain('looking for a tool');
    expect(JSON.stringify(got)).not.toContain(b64url(snap.key));
    expect(decryptSnapshot(snap.key, got.iv, got.ciphertext).leads).toEqual(leads);
  });

  test('expiry removes the entry; ttl allow-list enforced', () => {
    let t = T0;
    const store = createShareStore({ now: () => t });
    const snap = encryptSnapshot([]);
    expect(store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ttlHours: 5, ip: 'a' }).status).toBe(400);
    const created = store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ttlHours: 1, ip: 'a' });
    t = T0 + 3600 * 1000 + 1;
    expect(store.get(created.id).status).toBe(404);
  });

  test('revoke needs the owner token and then reads as revoked', () => {
    const store = createShareStore({ now: () => T0 });
    const snap = encryptSnapshot([]);
    const created = store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ip: 'a' });
    expect(store.revoke(created.id, 'wrong-token').status).toBe(403);
    expect(store.get(created.id).ciphertext).toBe(snap.ciphertext);
    expect(store.revoke(created.id, created.ownerToken).revoked).toBe(true);
    const got = store.get(created.id);
    expect(got.status).toBe(410);
    expect(got.error).toBe('revoked');
  });

  test('oversize snapshot and bad iv rejected; 5 links per IP per day', () => {
    const store = createShareStore({ now: () => T0 });
    const big = b64url(Buffer.alloc(MAX_CIPHERTEXT_BYTES + 1));
    expect(store.create({ ciphertext: big, iv: b64url(Buffer.alloc(12)), ip: 'a' }).status).toBe(413);
    const snap = encryptSnapshot([]);
    expect(store.create({ ciphertext: snap.ciphertext, iv: b64url(Buffer.alloc(8)), ip: 'a' }).status).toBe(400);
    for (let i = 0; i < 5; i++) {
      expect(store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ip: '9.9.9.9' }).id).toBeTruthy();
    }
    expect(store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ip: '9.9.9.9' }).status).toBe(429);
    expect(store.create({ ciphertext: snap.ciphertext, iv: snap.iv, ip: '8.8.8.8' }).id).toBeTruthy();
  });

  test('passcode wraps the key; wrong passcode fails', () => {
    const snap = encryptSnapshot([{ quote: 'q', url: 'https://example.com' }]);
    const salt = crypto.randomBytes(16);
    const wrapIv = crypto.randomBytes(12);
    const wrap = (pass) => crypto.pbkdf2Sync(pass, salt, 210000, 32, 'sha256');
    const c = crypto.createCipheriv('aes-256-gcm', wrap('correct horse'), wrapIv);
    const wrapped = Buffer.concat([c.update(snap.key), c.final(), c.getAuthTag()]);
    const unwrap = (pass) => {
      const d = crypto.createDecipheriv('aes-256-gcm', wrap(pass), wrapIv);
      d.setAuthTag(wrapped.subarray(wrapped.length - 16));
      return Buffer.concat([d.update(wrapped.subarray(0, -16)), d.final()]);
    };
    expect(unwrap('correct horse').equals(snap.key)).toBe(true);
    expect(() => unwrap('wrong')).toThrow();
  });

  test('router rejects key/passcode/plaintext and sets privacy headers', async () => {
    const handlers = {};
    const fakeExpress = () => {};
    fakeExpress.json = () => (req, res, next) => next && next();
    fakeExpress.Router = () => ({
      post: (p, ...fns) => { handlers['POST ' + p] = fns[fns.length - 1]; },
      get: (p, ...fns) => { handlers['GET ' + p] = fns[fns.length - 1]; },
      delete: (p, ...fns) => { handlers['DELETE ' + p] = fns[fns.length - 1]; },
    });
    const store = createShareStore({ now: () => T0 });
    createShareRouter({ store, express: fakeExpress });
    const call = (fn, req) => {
      const res = {
        headers: {}, code: 200, body: null,
        set(k, v) { this.headers[k] = v; },
        status(c) { this.code = c; return this; },
        json(b) { this.body = b; return this; },
      };
      fn({ ip: '1.1.1.1', get: () => undefined, params: {}, ...req }, res);
      return res;
    };
    const snap = encryptSnapshot([]);
    for (const bad of [{ key: 'x' }, { passcode: 'x' }, { leads: [] }, { plaintext: 'x' }]) {
      const res = call(handlers['POST /share'], { body: { ciphertext: snap.ciphertext, iv: snap.iv, ...bad } });
      expect(res.code).toBe(400);
    }
    const created = call(handlers['POST /share'], { body: { ciphertext: snap.ciphertext, iv: snap.iv, ttlHours: 24 } });
    expect(created.code).toBe(201);
    expect(created.headers['Referrer-Policy']).toBe('no-referrer');
    expect(created.headers['X-Robots-Tag']).toMatch(/noindex/);
    expect(created.body.note).toMatch(/reset if the server restarts/);
    const got = call(handlers['GET /share/:id'], { params: { id: created.body.id } });
    expect(got.code).toBe(200);
    expect(got.body.ciphertext).toBe(snap.ciphertext);
    const del = call(handlers['DELETE /share/:id'], {
      params: { id: created.body.id }, get: () => created.body.ownerToken, body: {},
    });
    expect(del.body.revoked).toBe(true);
    expect(call(handlers['GET /share/:id'], { params: { id: created.body.id } }).code).toBe(410);
  });

  test('share.html: noindex, no-referrer, fragment key, no send path, no banned strings', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'leads', 'share.html'), 'utf8');
    expect(html).toMatch(/name="robots" content="noindex/);
    expect(html).toMatch(/name="referrer" content="no-referrer"/);
    expect(html).toMatch(/location\.hash/);
    expect(html).toMatch(/AES-GCM/);
    expect(html).toMatch(/Links reset if the server restarts/);
    expect(html).not.toMatch(/vercel|asimov/i);
    expect(html).not.toMatch(/sw-heal/);
    // Draft-first: the only fetches are to our own share API.
    const fetches = [...html.matchAll(/fetch\(([^)]*)\)/g)].map((m) => m[1]);
    for (const f of fetches) expect(f).toMatch(/apiBase|share/);
    // Notes/drafts are excluded by construction.
    expect(html).toMatch(/pickShareFields/);
    expect(html).not.toMatch(/notes:|draftText:/);
  });
});
