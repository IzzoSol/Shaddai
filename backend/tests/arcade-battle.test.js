// arcade-battle.test.js — the Athenaeum "study the bots" endpoints live.
// Covers the 2026-11-24 G4-A wiring-census finding (2 real-dead paths):
// the dashboard Athenaeum (public/shd-athenaeum.js loadBots) called
// GET /api/arcade/battle/meta + GET /api/arcade/battle/leaderboard, but
// no /battle/* route existed anywhere, so the bots section always showed
// "unavailable". The fix adds both routes to backend/arcade-routes.js,
// serving exactly the shapes the dashboard reads, from engine pieces
// the Arcade already uses:
//   (a) /battle/meta → { ok, roster } — the 7 council agents, each with
//       name + overall + the 7 engine stats (shooting, ballControl,
//       speed, defense, vertical, stamina, iq), computed by
//       personality.botStats (SIM — same source as /agent-vs-agent);
//   (b) /battle/leaderboard → { ok, totalMatches, agents } — real
//       recorded-bout standings from battle-results.json via
//       battle.leaderboard(); each agent row carries key + games +
//       wins + winRate, and winRate === wins/games.
//   (c) The two payloads join the way renderBots joins them: every
//       leaderboard key matches a roster name, so standings attach.
//   (d) Pre-existing neighbours still work: GET /api/arcade/leaderboard
//       (game scores) and GET /api/arcade/agents are unaffected.
// Fixture: real router on an ephemeral port (arcade-battle-server.js).
// Read-only GETs only — no ledger, no data writes, no auth.
// Run: node --test backend/tests/arcade-battle.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

const STAT_KEYS = ['shooting', 'ballControl', 'speed', 'defense', 'vertical', 'stamina', 'iq'];
const COUNCIL = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON'];

let server = null;
let port = 0;

async function get(p) {
  const res = await fetch('http://127.0.0.1:' + port + p);
  return { status: res.status, body: await res.json() };
}

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, 'arcade-battle-server.js')], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture server did not print READY: ' + out)), 15000);
    server.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/READY (\d+)/);
      if (m) { clearTimeout(to); port = Number(m[1]); resolve(); }
    });
    server.on('error', reject);
  });
});

after(() => { if (server) server.kill(); });

test('GET /api/arcade/battle/meta returns the 7-agent roster with engine stats', async () => {
  const { status, body } = await get('/api/arcade/battle/meta');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(Array.isArray(body.roster), 'roster is an array');
  assert.deepEqual(body.roster.map((a) => a.name).sort(), COUNCIL.slice().sort());
  for (const a of body.roster) {
    assert.equal(typeof a.overall, 'number');
    assert.ok(a.overall >= 5 && a.overall <= 92, 'overall in engine range for ' + a.name);
    for (const k of STAT_KEYS) {
      assert.equal(typeof a.stats[k], 'number', a.name + '.' + k + ' is a number');
      assert.ok(a.stats[k] >= 5 && a.stats[k] <= 92, a.name + '.' + k + ' in engine range');
    }
    // overall is the mean of the 7 stats (botStats contract)
    const mean = Math.round(STAT_KEYS.reduce((s, k) => s + a.stats[k], 0) / STAT_KEYS.length);
    assert.equal(a.overall, mean, a.name + ' overall == mean of stats');
  }
});

test('GET /api/arcade/battle/leaderboard returns real recorded-bout standings', async () => {
  const { status, body } = await get('/api/arcade/battle/leaderboard');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(typeof body.totalMatches, 'number');
  assert.ok(Array.isArray(body.agents), 'agents is an array');
  assert.ok(body.totalMatches >= 1, 'at least one recorded bout exists in battle-results.json');
  for (const row of body.agents) {
    assert.equal(typeof row.key, 'string');
    assert.ok(Number.isInteger(row.games) && row.games >= 1);
    assert.ok(Number.isInteger(row.wins) && row.wins >= 0 && row.wins <= row.games);
    assert.equal(row.winRate, +(row.wins / row.games).toFixed(3), row.key + ' winRate == wins/games');
  }
});

test('meta + leaderboard join the way the dashboard joins them', async () => {
  const meta = (await get('/api/arcade/battle/meta')).body;
  const board = (await get('/api/arcade/battle/leaderboard')).body;
  const names = new Set(meta.roster.map((a) => a.name));
  for (const row of board.agents) {
    assert.ok(names.has(row.key), 'leaderboard key ' + row.key + ' matches a roster name');
  }
});

test('pre-existing arcade neighbours still work', async () => {
  const lb = await get('/api/arcade/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.body.ok, true);
  assert.ok(Array.isArray(lb.body.scores));
  const ag = await get('/api/arcade/agents');
  assert.equal(ag.status, 200);
  assert.equal(ag.body.agents.length, 7);
});
