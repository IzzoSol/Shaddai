/* G1 SEV-4 band fix — skills/marketplace/MCP subgroup (F7, F8, F10).
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev4-band-probe-receipt-2026-11-22.md
 *   F7  POST /api/skill-packs/install       anon 200 (installed pack as
 *       'guest', purchases+1) -> signed-in only, install namespace is the
 *       verified session identity; body `user` ignored.
 *   F8  POST /api/marketplace/skills/publish anon 200 (listed a skill in the
 *       shared marketplace) -> signed-in only, listing stamped owner=uid.
 *   F10 POST /api/mcp/servers/add           anon 200 (wrote the shared MCP
 *       server config) -> signed-in only. The config file has no owner field,
 *       so owner-scoping cannot apply; the signed-in identity is the gate
 *       (same as the SEV-3 social-keys fix). No dashboard caller for any of
 *       the three (caller census 2026-11-22, public/ grep), so the 401 costs
 *       no live flow.
 *
 *   node --test backend/tests/sev4-band-skills-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The router runs in a CHILD process (sev4-band-skills-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer token).
 *
 * SAFETY: the router reads/writes the REAL backend/data files (no env
 * override exists): skill-packs.json, skill-installs.json,
 * skill_marketplace.json, mcp-servers.json (+ demo-limit.json, webhooks.json
 * boot dirt, custom_agents.json untouched). This file captures each file's
 * exact bytes (or absence) before the run and restores them in after() if
 * anything changed, then asserts the md5s match — the suite must leave the
 * data dir byte-identical. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['skill-packs.json', 'skill-installs.json', 'skill_marketplace.json',
  'mcp-servers.json', 'custom_agents.json', 'demo-limit.json', 'webhooks.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev4-band-skills-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 60000);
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
function readStore(f) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); }
  catch (_) { return null; }
}

test('F7 skill-packs/install anon -> 401, files untouched', async () => {
  const r = await call('POST', '/api/skill-packs/install', { pack_id: 'pack-degen-001' });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(path.join(DATA, 'skill-packs.json'))), ORIG_MD5['skill-packs.json']);
  assert.equal(md5(fs.readFileSync(path.join(DATA, 'skill-installs.json'))), ORIG_MD5['skill-installs.json']);
});

test('F7 skill-packs/install anon bogus pack -> 401 (gate before validation)', async () => {
  const r = await call('POST', '/api/skill-packs/install', { pack_id: 'bogus-pack' });
  assert.equal(r.status, 401);
});

test('F7 skill-packs/install signed-in -> 200 under own uid; body user ignored', async () => {
  const before = (readStore('skill-packs.json') || []).find((p) => p.id === 'pack-degen-001');
  const r = await call('POST', '/api/skill-packs/install', { pack_id: 'pack-degen-001', user: 'victim' }, 'alice');
  assert.equal(r.status, 200);
  assert.match(r.body.message, /for alice$/);
  const installs = readStore('skill-installs.json');
  assert.ok((installs.alice || []).includes('pack-degen-001'), 'install lands under alice');
  assert.equal(installs.victim, undefined, 'body user must not create a victim namespace');
  assert.equal(installs.guest, undefined, 'no guest namespace any more');
  const after = (readStore('skill-packs.json') || []).find((p) => p.id === 'pack-degen-001');
  assert.equal(after.purchases, (before.purchases || 0) + 1);
});

test('F7 skill-packs/install signed-in bogus pack -> 404', async () => {
  const r = await call('POST', '/api/skill-packs/install', { pack_id: 'bogus-pack' }, 'alice');
  assert.equal(r.status, 404);
});

test('F8 marketplace/skills/publish anon -> 401, marketplace file untouched', async () => {
  const r = await call('POST', '/api/marketplace/skills/publish', { name: 'SEV4-PROBE-SKILL', description: 'bogus', price: 0, agent: 'SHADDAI', content: 'bogus' });
  assert.equal(r.status, 401);
  const p = path.join(DATA, 'skill_marketplace.json');
  assert.equal(fs.existsSync(p) ? md5(fs.readFileSync(p)) : null, ORIG_MD5['skill_marketplace.json']);
});

test('F8 marketplace/skills/publish signed-in -> 200, owner stamped', async () => {
  const r = await call('POST', '/api/marketplace/skills/publish', { name: 'SEV4-PROBE-SKILL', description: 'bogus', price: 0, agent: 'SHADDAI', content: 'bogus' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.skill.owner, 'alice');
  const file = readStore('skill_marketplace.json') || [];
  assert.ok(file.some((s) => s.name === 'SEV4-PROBE-SKILL' && s.owner === 'alice'));
});

test('F10 mcp/servers/add anon -> 401, config untouched', async () => {
  const r = await call('POST', '/api/mcp/servers/add', { id: 'sev4-probe-echo', transport: 'stdio', command: 'echo', args: ['sev4-probe'] });
  assert.equal(r.status, 401);
  assert.equal(md5(fs.readFileSync(path.join(DATA, 'mcp-servers.json'))), ORIG_MD5['mcp-servers.json']);
});

test('F10 mcp/servers/add signed-in -> 200, benign entry persisted', async () => {
  const r = await call('POST', '/api/mcp/servers/add', { id: 'sev4-probe-echo', transport: 'stdio', command: 'echo', args: ['sev4-probe'] }, 'alice');
  assert.equal(r.status, 200);
  const raw = readStore('mcp-servers.json') || {};
  const list = Array.isArray(raw) ? raw : (raw.servers || []);
  assert.ok(list.some((s) => s.id === 'sev4-probe-echo'));
});
