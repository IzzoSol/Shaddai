// backend/tests/mcp-legacy-server-gate.test.js
// G1(iii) pin (2026-11-27): the legacy shaddai-mcp/mcp-server.js ran
// its 4 spend tools live-by-default (no SHADDAI_ENABLE_MONEY check,
// no session principal) and its execute tools + 6 specialist aliases
// unbound — any MCP client config pointing at the legacy file could
// create/revoke spend agents and run agent work with no identity.
// Fix (Option B of mcp-legacy-server-decision-2026-11-27): money gate
// first (PIKADON text, fail-closed before any fetch), then the shared
// session gate (SHADDAI_MCP_USER_ID principal; args.user_id may only
// agree), https/loopback API-URL guard, unknown tool = -32602.
// Reads + plan-only orchestrate stay open. Stub API is loopback-only;
// no real provider/money call fires.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const LEGACY = path.join(__dirname, '..', '..', 'shaddai-mcp', 'mcp-server.js');
const SRC = fs.readFileSync(LEGACY, 'utf8');
const gate = require('../../shaddai-mcp/lib/mcp-session-gate');

const hits = [];
let stub;
let api;
before(async () => {
  stub = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      hits.push(req.url);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        ok: true,
        agent: { id: 'agt_1', name: 'x', daily_cap_usd: 5, per_call_cap_usd: 1 },
        response: 'stub-ok', toolsUsed: [], deliverable: 'd', agents: [], plan: [], results: [],
        ledger: [], records: [],
      }));
    });
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  api = 'http://127.0.0.1:' + stub.address().port;
});
after(() => { if (stub) stub.close(); });

function call(env, msgs) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [LEGACY], { env: { ...process.env, ...env } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', () => resolve(out));
    msgs.forEach((m, i) => p.stdin.write(JSON.stringify({
      jsonrpc: '2.0', id: i + 1, method: 'tools/call',
      params: { name: m[0], arguments: m[1] || {} },
    }) + '\n'));
    setTimeout(() => { p.stdin.end(); }, 250);
    setTimeout(() => { try { p.kill(); } catch (_) {} }, 2500);
  });
}

test('money off: spend refuses with the PIKADON error even on a bound session, no API hit', async () => {
  hits.length = 0;
  const out = await call(
    { SHADDAI_API_URL: api, SHADDAI_MCP_USER_ID: 'alice' },
    [['shaddai_create_agent', { name: 'x' }], ['shaddai_revoke_agent', { id: 'agt_1' }]],
  );
  assert.strictEqual((out.match(/Money tools are disabled/g) || []).length, 2);
  assert.deepStrictEqual(hits, [], 'money refusal happens before any fetch');
});

test('money on, unbound: spend/execute/specialists refuse; reads + plan stay open', async () => {
  hits.length = 0;
  const out = await call(
    { SHADDAI_API_URL: api, SHADDAI_ENABLE_MONEY: '1' },
    [
      ['shaddai_create_agent', { name: 'x', user_id: 'alice' }],
      ['shaddai_run_agent', { agent: 'ORACLE', task: 't' }],
      ['shaddai_generate_image', { prompt: 'p' }],
      ['shaddai_orchestrate', { task: 't', execute: true }],
      ['shaddai_oracle', { task: 't' }],
      ['shaddai_list_agents', {}],
      ['shaddai_orchestrate', { task: 't', execute: false }],
    ],
  );
  assert.strictEqual((out.match(/session identity required/g) || []).length, 5, 'all 5 gated calls refused');
  assert.ok(out.includes('SHADDAI — orchestrator'), 'list_agents read stays open');
  assert.ok(hits.includes('/api/orchestrate'), 'plan-only orchestrate reaches the API');
  assert.ok(!hits.some((h) => h.startsWith('/api/policy') || h === '/api/agentic/run' || h === '/api/image/generate'),
    'no gated handler reached the API');
});

test('money on, bound: spend reaches the API; a mismatched user_id is refused', async () => {
  hits.length = 0;
  const out = await call(
    { SHADDAI_API_URL: api, SHADDAI_ENABLE_MONEY: '1', SHADDAI_MCP_USER_ID: 'alice' },
    [
      ['shaddai_create_agent', { name: 'x' }],
      ['shaddai_revoke_agent', { id: 'agt_1', user_id: 'bob' }],
      ['shaddai_oracle', { task: 't' }],
    ],
  );
  assert.ok(hits.includes('/api/policy/agent'), 'bound spend reaches the API');
  assert.ok(hits.includes('/api/agentic/run'), 'bound specialist reaches the API');
  assert.ok(/identity mismatch/.test(out), 'asserted user_id cannot override the session');
  assert.ok(!hits.some((h) => h.includes('/revoke')), 'mismatched call never reaches the API');
});

test('unknown tool is a -32602 error, not a success result', async () => {
  const out = await call({ SHADDAI_API_URL: api }, [['shaddai_nope', {}]]);
  assert.ok(out.includes('"code":-32602'), 'unknown tool returns -32602');
});

test('classification: legacy surface classes match the shared gate', () => {
  for (const t of ['shaddai_create_agent', 'shaddai_set_spend_policy', 'shaddai_revoke_agent', 'shaddai_get_agent_ledger']) {
    assert.strictEqual(gate.sessionGateClass(t, {}, null), 'spend', t);
  }
  for (const t of ['shaddai_run_agent', 'shaddai_generate_image', 'shaddai_oracle', 'shaddai_zerox', 'shaddai_nexus', 'shaddai_turtle', 'shaddai_quill', 'shaddai_pikadon']) {
    assert.strictEqual(gate.sessionGateClass(t, {}, null), 'execute', t);
  }
  assert.strictEqual(gate.sessionGateClass('shaddai_orchestrate', { execute: true }, null), 'execute');
  assert.strictEqual(gate.sessionGateClass('shaddai_orchestrate', { execute: false }, null), null);
  assert.strictEqual(gate.sessionGateClass('shaddai_list_agents', {}, null), null);
  assert.strictEqual(gate.sessionGateClass('shaddai_search_mastery', {}, null), null);
});

test('source pins: money gate precedes session gate precedes handlers; no anonymous fallback', () => {
  const ct = SRC.slice(SRC.indexOf('async function callTool'));
  assert.ok(ct.indexOf('MONEY_ENABLED') > -1 && ct.indexOf('MONEY_ENABLED') < ct.indexOf('gateDecision'), 'money first');
  assert.ok(ct.indexOf('gateDecision') < ct.indexOf("name === 'shaddai_list_agents'"), 'session gate before handlers');
  assert.ok(!SRC.includes("'anonymous'"), 'no anonymous principal fallback');
  assert.ok(SRC.includes('rejected by PIKADON guard'), 'API URL guard present');
});
