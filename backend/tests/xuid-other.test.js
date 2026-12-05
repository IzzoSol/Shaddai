/* G1 X-USER-ID other-backend-files (2026-11-23): the raw identity surface
 * OUTSIDE api-proxy-routes.js — Sparks wallet, Realms characters/guilds,
 * Prove-Edge paper portfolios, profile writes, and the brain free-quota
 * bucket — still trusted caller-supplied ids in deployed posture
 * (NODE_ENV=production, REQUIRE_AUTH unset). Live-proven pre-fix by the
 * interrupted xuid-other lane (probe 2026-11-23 ~00:10 EST, fixture
 * :43441; results in ~/workspace/scratch/xuid-other-2026-11-23/
 * probe-results.json — kept as the pre-fix evidence, do not overwrite):
 *   PRE-FIX:  anon GET /sparks/balance + header victim -> 200, victim's
 *             110-Spark balance; anon POST /sparks/spend -> 200, spent 5;
 *             anon POST /sparks/earn -> 200, earned 10; any fresh id got
 *             a 100-Spark signup grant. Anon GET /api/realms/character
 *             ?uid=victim -> 200, victim's character (gold 500); anon PUT
 *             renamed it 'PWNED' and set gold 99999; anon POST
 *             /api/realms/guild created a guild as the victim. Anon GET
 *             /api/prove-edge/portfolio?userId=victim -> 200, the victim's
 *             $10,000 portfolio + paybox wallets; anon POST /trade added a
 *             trade to it; anon POST /portfolio?reset=1 reset it to $1.
 *             Anon POST /api/profile created the victim's profile, anon
 *             POST overwrote it to displayName 'PWNED'. Anon GET
 *             /api/council with x-telegram-user-id: victim-tg burned the
 *             victim's 3/day free asks (4th call 402) while a fresh id
 *             still passed.
 *   POST-FIX: identity is the verified session ONLY (softAuth), never a
 *             header/body/query id — Sparks/profiles need a session (401
 *             unsigned in prod); Realms/Prove-Edge resolve unsigned callers
 *             to the shared 'local'/'anon' bucket, so a victim's records
 *             are never read or written; the brain quota bucket is the
 *             session uid, 'anon' when unsigned (headers mint no quota).
 * Fix (uncommitted, NOT pushed/deployed): sparks-adapter-routes.js
 * cloudUid, realms-routes.js resolveUid, routes/prove-edge.js softAuth +
 * resolveUserId, profile-routes.js POST session gate, brain-server.js
 * checkFreeQuota — 5 files, +95/-9 lines. Receipt:
 * goals/.../hidden_files/g1-xuid-other-2026-11-23.md
 *
 *   node --test backend/tests/xuid-other.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *
 * SAFETY: Realms/Prove-Edge/Profile use hardcoded REAL backend/data paths,
 * so this file snapshots their exact bytes before the run, merges in
 * BOGUS-PROBE victim seeds, and restores them in after(), then asserts the
 * md5 matches — the suite must leave the data dir byte-identical. The
 * pre-fix probe itself wrote to the real files (its lane was interrupted
 * before restoring); the finish-shaddai run 2026-11-24 restored
 * paper-portfolios.json + realms-characters.json from the lane's .orig
 * backups (385/385 md5) and deleted the probe-created profiles.json +
 * realms-guilds.json (victim/PWNED/VictimGuild residue only). All probe
 * data here is victim-2026-11-23-xuid / BOGUS-PROBE-* — never a real user,
 * never a real secret. Sparks runs on the fixture's isolated economy file
 * (no touch to backend/data). */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const BACKEND = path.join(__dirname, '..');
const DATA = path.join(BACKEND, 'data');
const SCRATCH = '/home/hatch/workspace/scratch/xuid-other-2026-11-23';
// Hardcoded-path files the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [
  path.join(DATA, 'paper-portfolios.json'),
  path.join(DATA, 'realms-characters.json'),
  path.join(DATA, 'realms-guilds.json'),
  path.join(DATA, 'profiles.json'),
  path.join(DATA, 'user-prefs.json'),
];
// Runtime files a router boot may rewrite even with an isolated DATA_DIR.
const BOOT = ['inbox.json', 'demo-limit.json', 'webhooks.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const SNAP = {};
function snap(p) { SNAP[p] = fs.existsSync(p) ? fs.readFileSync(p) : null; }
function restore(p) {
  if (SNAP[p] === null) { try { fs.unlinkSync(p); } catch (_) {} }
  else fs.writeFileSync(p, SNAP[p]);
}
for (const p of [...HARDCODED, ...BOOT.map((f) => path.join(DATA, f))]) snap(p);
const SNAP_MD5 = {};
for (const p of Object.keys(SNAP)) SNAP_MD5[p] = SNAP[p] ? md5(SNAP[p]) : null;

const VICTIM = 'victim-2026-11-23-xuid';
const VICTIM_TG = 'victim-tg-2026-11-23';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'xuid-other-test-'));

function readJSON(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

function seed() {
  // Merge the victim into the REAL files (never overwrite whole files —
  // they may hold real user data); restore() puts the exact bytes back.
  const portfolios = readJSON(path.join(DATA, 'paper-portfolios.json')) || {};
  portfolios[VICTIM] = {
    userId: VICTIM, startingBalance: 10000, balance: 10000, perTradeStake: 0.02,
    paybox: [{ label: 'VICTIM · Solana', address: 'V1ct1mS0lanaAddress000000000000000000', chain: 'solana', note: 'victim wallet' }],
    execution: { base: '0xV1CT1M', solana: 'V1ct1mS0l' },
    createdAt: 1795490000000, updatedAt: 1795490000000,
    openTrades: [], closedTrades: [], equity: [{ t: 1795490000000, s: 10000 }],
  };
  fs.writeFileSync(path.join(DATA, 'paper-portfolios.json'), JSON.stringify(portfolios, null, 2));
  const chars = readJSON(path.join(DATA, 'realms-characters.json')) || {};
  chars[VICTIM] = {
    uid: VICTIM, name: 'Victim', class: 'Mage', gender: 'female', walletAddress: null,
    level: 5, xp: 120, gold: 500,
    stats: { hp: 70, atk: 6, def: 4, spd: 9, mag: 18 },
    inventory: [], squad: [], position: { x: 3, y: 4 }, guildId: null,
    createdAt: 1795490000000, updatedAt: 1795490000000,
  };
  fs.writeFileSync(path.join(DATA, 'realms-characters.json'), JSON.stringify(chars, null, 2));
}

function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const h = { 'Connection': 'close', ...headers };
    if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request({ host: '127.0.0.1', port: base, path: p, method, agent: false, headers: h }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(b || '{}'); } catch { parsed = {}; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

let base, child;
test.before(async () => {
  seed();
  child = fork(path.join(__dirname, 'xuid-other-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', REQUIRE_AUTH: '', SHADDAI_DATA_DIR: TMP, AURA_DATA_DIR: TMP },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  base = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 180000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
});

test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  fs.rmSync(TMP, { recursive: true, force: true });
  for (const p of Object.keys(SNAP)) restore(p);
  for (const p of Object.keys(SNAP)) {
    const now = fs.existsSync(p) ? fs.readFileSync(p) : null;
    assert.equal(now ? md5(now) : null, SNAP_MD5[p], p + ' must be byte-identical after the run');
  }
});

test('sparks: anon balance as victim is 401 (no server wallet without a session)', async () => {
  const r = await call('GET', '/sparks/balance', null, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Sign in to use the server wallet (guests stay on the local cache)');
});

test('sparks: anon spend as victim is 401, victim balance untouched', async () => {
  const r = await call('POST', '/sparks/spend', { amount: 5, kind: 'test' }, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
});

test('sparks: anon earn as victim is 401', async () => {
  const r = await call('POST', '/sparks/earn', { amount: 10, kind: 'arcade' }, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
});

test('realms: anon character read as victim is 404, victim not disclosed', async () => {
  const r = await call('GET', '/api/realms/character?uid=' + VICTIM);
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'NO_CHARACTER');
  assert.equal(r.body.character, undefined);
});

test('realms: anon character write as victim is 404, victim record untouched', async () => {
  const r = await call('PUT', '/api/realms/character', { uid: VICTIM, gold: 99999, name: 'PWNED' });
  assert.equal(r.status, 404);
  const chars = readJSON(path.join(DATA, 'realms-characters.json'));
  assert.equal(chars[VICTIM].name, 'Victim');
  assert.equal(chars[VICTIM].gold, 500);
  assert.equal(chars[VICTIM].level, 5);
});

test('realms: anon guild read is 404 before any guild exists', async () => {
  const r = await call('GET', '/api/realms/guild');
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'NO_GUILD');
});

test('realms: anon guild create as victim founds it as local, never the victim', async () => {
  const r = await call('POST', '/api/realms/guild', { uid: VICTIM, name: 'VictimGuild', tag: 'VIC' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.guild.founderUid, 'local');
  assert.notEqual(r.body.guild.founderUid, VICTIM);
  const guilds = readJSON(path.join(DATA, 'realms-guilds.json')) || {};
  assert.ok(!Object.values(guilds).some((g) => g.founderUid === VICTIM), 'no guild may be founded by the victim');
  assert.ok(!Object.values(guilds).some((g) => (g.members || []).some((m) => m.uid === VICTIM)), 'victim may not be a member');
  const chars = readJSON(path.join(DATA, 'realms-characters.json'));
  assert.equal(chars[VICTIM].guildId, null);
});

test('prove-edge: anon portfolio read as victim returns the anon bucket, not the victim', async () => {
  const r = await call('GET', '/api/prove-edge/portfolio?userId=' + VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.exists, false);
  assert.equal(r.body.userId, 'anon');
  assert.equal(r.body.balance, null);
});

test('prove-edge: anon trade as victim fails (anon has no portfolio), victim untouched', async () => {
  const r = await call('POST', '/api/prove-edge/trade', { userId: VICTIM, symbol: 'SOL', side: 'buy', sizePct: 0.02, entry: 150 });
  assert.equal(r.status, 400);
  const portfolios = readJSON(path.join(DATA, 'paper-portfolios.json'));
  assert.equal(portfolios[VICTIM].balance, 10000);
  assert.equal(portfolios[VICTIM].openTrades.length, 0);
});

test('prove-edge: anon portfolio reset as victim seeds anon only, victim untouched', async () => {
  const r = await call('POST', '/api/prove-edge/portfolio?reset=1', { userId: VICTIM, startingBalance: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.body.seeded, true);
  assert.equal(r.body.userId, 'anon');
  const portfolios = readJSON(path.join(DATA, 'paper-portfolios.json'));
  assert.equal(portfolios[VICTIM].balance, 10000);
  assert.equal(portfolios[VICTIM].startingBalance, 10000);
  assert.equal(portfolios[VICTIM].openTrades.length, 0);
  assert.equal(portfolios.anon.balance, 1);
});

test('profile: anon profile write as victim is 401, no profile created', async () => {
  const r = await call('POST', '/api/profile', { uid: VICTIM, displayName: 'PWNED' });
  assert.equal(r.status, 401);
  const g = await call('GET', '/api/profile/' + VICTIM);
  assert.equal(g.status, 200);
  assert.equal(g.body.profile, null);
  assert.equal(fs.existsSync(path.join(DATA, 'profiles.json')), false);
});

test('brain: free quota is the shared anon bucket — headers mint no fresh quota', async () => {
  for (let i = 0; i < 3; i++) {
    const r = await call('GET', '/api/council?q=shaddai&k=1', null, { 'x-telegram-user-id': VICTIM_TG });
    assert.equal(r.status, 200, 'call ' + (i + 1) + ' should pass on the shared anon bucket');
    assert.ok(Array.isArray(r.body.agents));
  }
  const fourth = await call('GET', '/api/council?q=shaddai&k=1', null, { 'x-telegram-user-id': VICTIM_TG });
  assert.equal(fourth.status, 402);
  assert.equal(fourth.body.error, 'free query limit reached');
  const fresh = await call('GET', '/api/council?q=shaddai&k=1', null, { 'x-telegram-user-id': 'fresh-tg-2026-11-23' });
  assert.equal(fresh.status, 402, 'a fresh telegram id must NOT reset the quota');
  const noHeader = await call('GET', '/api/council?q=shaddai&k=1');
  assert.equal(noHeader.status, 402, 'no-header callers share the same exhausted anon bucket');
});

test('pro-signals smoke: anon feed as victim resolves to local (sibling fix holds)', async () => {
  const r = await call('GET', '/api/pro-signals/feed?limit=1', null, { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.userId, 'local');
});

test('seed control: victim records are intact (the suite is not passing because seeds vanished)', async () => {
  const portfolios = readJSON(path.join(DATA, 'paper-portfolios.json'));
  assert.ok(portfolios && portfolios[VICTIM] && portfolios[VICTIM].balance === 10000);
  const chars = readJSON(path.join(DATA, 'realms-characters.json'));
  assert.ok(chars && chars[VICTIM] && chars[VICTIM].name === 'Victim' && chars[VICTIM].gold === 500);
  const eco = readJSON(path.join(SCRATCH, 'economy-isolated.json'));
  assert.ok(eco && eco.economy_accounts && eco.economy_accounts[VICTIM], 'victim economy account must exist');
  assert.equal(eco.economy_accounts[VICTIM].sparks_balance, 1000, 'victim Sparks must still be the 10-seed (1000 units): no spend/earn landed');
});
