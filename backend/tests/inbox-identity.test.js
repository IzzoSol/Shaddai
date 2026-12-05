/* G1 X-USER-ID inbox identity (2026-11-23): the inbox read route and the
 * setInboxOwner middleware used to trust the raw x-user-id header, so any
 * anonymous caller could READ another user's inbox entries by naming them
 * and STAMP agent outputs as that user via save_to_inbox. Live-proven in
 * deployed posture (NODE_ENV=production, REQUIRE_AUTH unset) on port 8994
 * before the fix — see receipt:
 * goals/.../hidden_files/g1-inbox-identity-2026-11-23.md
 *   PRE-FIX:  anon GET /api/agent/inbox + header x-user-id: victim -> 200
 *             with the victim's entry; anon POST /api/agent/tool
 *             save_to_inbox + header victim -> entry written owner='victim'.
 *   POST-FIX: anon read as victim -> total 0; anon write as victim ->
 *             entry owner null (ownerless, withheld from everyone).
 * Fix (branch realm-g1-sev4sib-2026-11-22, IDENTITY SWEEP 2026-11-20):
 * both sites now use the verified session identity (req.userId) ONLY.
 *
 *   node --test backend/tests/inbox-identity.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *
 * SAFETY: the inbox routes read/write the REAL backend/data/inbox.json (the
 * path is hardcoded in api-proxy-routes.js and agent-engine.js — no env
 * override exists). This file captures its exact bytes before the run and
 * restores them in after() if anything changed, then asserts the md5
 * matches — the suite must leave the data dir byte-identical. Booting the
 * router also rewrites two other tracked runtime files (demo-limit.json day
 * rollover, webhooks.json retry counters); those are snapshotted and
 * restored the same way (precedent: sev3-keys-gating.test.js).
 * All probe data here is BOGUS-PROBE-* / probe-inbox-identity-* — never a
 * real user, never a real secret. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['inbox.json', 'demo-limit.json', 'webhooks.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

const VICTIM = 'victim-test';
const READ_ID = 'probe-inbox-identity-read';
const WRITE_SUBJECT = 'PROBE-INBOX-IDENTITY-WRITE';

function readInbox() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'inbox.json'), 'utf8')); }
  catch (_) { return null; }
}
function writeInbox(d) {
  fs.writeFileSync(path.join(DATA, 'inbox.json'), JSON.stringify(d, null, 2), 'utf8');
}

let base, child;
test.before(async () => {
  // Seed one victim-owned entry; drop any stale probe entries first so a
  // crashed earlier run cannot poison this one.
  const inbox = readInbox() || [];
  const clean = inbox.filter((e) => e && !String(e.id || '').startsWith('probe-inbox-identity-'));
  clean.unshift({ id: READ_ID, subject: 'PROBE-READ', content: 'probe read entry', agent: 'PROBE', ts: '2026-11-23T22:45:00.000Z', read: false, owner: VICTIM });
  writeInbox(clean);
  child = fork(path.join(__dirname, 'inbox-identity-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 180000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
  base = 'http://127.0.0.1:' + port;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

// Raw http: agent:false + Connection: close, so every request socket ends
// deterministically. Content-Length is set explicitly (see sev3 header).
function call(method, url, body, uid) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('anon read as victim discloses nothing (header is not identity)', async () => {
  const r = await call('GET', '/api/agent/inbox', null, VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 0);
  assert.deepEqual(r.body.inbox, []);
});

test('anon read with no header discloses nothing', async () => {
  const r = await call('GET', '/api/agent/inbox');
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 0);
});

test('anon save_to_inbox as victim stamps owner null, not the victim', async () => {
  const r = await call('POST', '/api/agent/tool',
    { tool: 'save_to_inbox', params: { subject: WRITE_SUBJECT, content: 'probe write entry', agent: 'PROBE' } }, VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  const inbox = readInbox();
  const entry = inbox.find((e) => e && e.subject === WRITE_SUBJECT);
  assert.ok(entry, 'probe write entry must exist on disk');
  assert.equal(entry.owner, null, 'owner must be null, not the forged header value');
});

test('seeded victim entry is still on disk (control: the test is not passing because the seed vanished)', async () => {
  const inbox = readInbox();
  const seed = inbox.find((e) => e && e.id === READ_ID);
  assert.ok(seed, 'seeded victim entry must still exist');
  assert.equal(seed.owner, VICTIM);
});

test('anon read as victim still discloses nothing after the write', async () => {
  const r = await call('GET', '/api/agent/inbox', null, VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 0);
});
