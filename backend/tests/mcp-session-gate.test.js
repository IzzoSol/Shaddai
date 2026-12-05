'use strict';
/* MCP session gate pins (2026-11-27): spend/execute tools require a
 * BOUND session principal. Pre-fix, an unbound stdio session could run
 * spend/execute tools on a bare args.user_id assertion (or the
 * 'anonymous' x402 fallback) — anyone the client named. Post-fix:
 * unbound direct calls refuse before handlers even with money enabled;
 * a bound session (SHADDAI_MCP_USER_ID) or a server-threaded workflow
 * ctx caller is the only principal; reads and plan-only calls stay open.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const MCP = path.join(__dirname, '..', '..', 'shaddai-mcp', 'mcp-unified.js');
const GATE_LIB = path.join(__dirname, '..', '..', 'shaddai-mcp', 'lib', 'mcp-session-gate.js');
const SESSION_REFUSAL = /session identity required|bound.*session|session.*bound/i;

function rpcSession(env, calls) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP], {
      env: { ...process.env, SHADDAI_ENABLE_MONEY: '1', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const responses = new Map();
    let buf = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('mcp session timed out')); }, 15000);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined) responses.set(msg.id, msg);
        } catch (_) {}
        if (responses.size >= calls.length) {
          clearTimeout(timer);
          child.kill('SIGKILL');
          resolve(responses);
        }
      }
    });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    calls.forEach((c, idx) => {
      child.stdin.write(JSON.stringify({
        jsonrpc: '2.0', id: idx + 1, method: 'tools/call',
        params: { name: c.name, arguments: c.arguments || {} },
      }) + '\n');
    });
  });
}
const textOf = (msg) => (msg && msg.error && msg.error.message) || (msg && msg.result && msg.result.content && msg.result.content[0] && msg.result.content[0].text) || '';

test('unbound session: spend tools refuse before handlers (money on)', async () => {
  const r = await rpcSession({ SHADDAI_MCP_USER_ID: '' }, [
    { name: 'x402_intent', arguments: { tool: 'nope-free', user_id: 'victim-bob' } },
    { name: 'ledger_receipt', arguments: { user_id: 'victim-bob' } },
    { name: 'x402_confirm', arguments: { intent_id: 'nope', tx: 'x', user_id: 'victim-bob' } },
    { name: 'plot_buy', arguments: { plot_id: 'nope', owner: 'victim-bob' } },
  ]);
  for (const id of [1, 2, 3, 4]) {
    assert.match(textOf(r.get(id)), SESSION_REFUSAL, `call ${id} refuses unbound: ${textOf(r.get(id)).slice(0, 160)}`);
    assert.doesNotMatch(textOf(r.get(id)), /is free|Receipt logged|PAYMENT VERIFIED|purchased by/, `call ${id} did no spend work`);
  }
});

test('unbound session: execute tools refuse; reads and plan-only stay open', async () => {
  const r = await rpcSession({ SHADDAI_MCP_USER_ID: '' }, [
    { name: 'workflow_run', arguments: { workflow_id: 'nope', user_id: 'victim-bob' } },
    { name: 'bridge_call', arguments: { agent_id: 'nope', tool: 'scan', user_id: 'victim-bob' } },
    { name: 'shaddai_list_agents', arguments: {} },
    { name: 'quota_status', arguments: { user_id: 'legacy-carol' } },
  ]);
  assert.match(textOf(r.get(1)), SESSION_REFUSAL, 'workflow_run refuses unbound: ' + textOf(r.get(1)).slice(0, 160));
  assert.match(textOf(r.get(2)), SESSION_REFUSAL, 'bridge_call refuses unbound: ' + textOf(r.get(2)).slice(0, 160));
  assert.doesNotMatch(textOf(r.get(3)), SESSION_REFUSAL, 'list_agents stays open');
  assert.match(textOf(r.get(4)), /Free-tier quota for legacy-carol/, 'quota read keeps legacy assertion');
});

test('bound session: spend/execute reach handlers as the session principal', async () => {
  const r = await rpcSession({ SHADDAI_MCP_USER_ID: 'session-alice' }, [
    { name: 'x402_intent', arguments: { tool: 'nope-free' } },
    { name: 'workflow_run', arguments: { workflow_id: 'nope' } },
    { name: 'x402_intent', arguments: { tool: 'nope-free', user_id: 'victim-bob' } },
  ]);
  assert.doesNotMatch(textOf(r.get(1)), SESSION_REFUSAL, 'bound x402_intent reaches handler: ' + textOf(r.get(1)).slice(0, 160));
  assert.doesNotMatch(textOf(r.get(2)), SESSION_REFUSAL, 'bound workflow_run reaches handler: ' + textOf(r.get(2)).slice(0, 160));
  assert.match(textOf(r.get(3)), /session/i, 'mismatched user_id still refused: ' + textOf(r.get(3)).slice(0, 160));
});

test('pure gate: classification and principal resolution', () => {
  const gate = require(GATE_LIB);
  assert.equal(gate.sessionGateClass('x402_intent', {}, null), 'spend');
  assert.equal(gate.sessionGateClass('ledger_receipt', {}, null), 'spend');
  assert.equal(gate.sessionGateClass('shaddai_create_agent', {}, null), 'spend');
  assert.equal(gate.sessionGateClass('workflow_run', {}, null), 'execute');
  assert.equal(gate.sessionGateClass('shaddai_run_agent', {}, null), 'execute');
  assert.equal(gate.sessionGateClass('shaddai_orchestrate', { execute: true }, null), 'execute');
  assert.equal(gate.sessionGateClass('shaddai_orchestrate', { execute: false }, null), null);
  assert.equal(gate.sessionGateClass('shaddai_list_agents', {}, null), null);
  assert.equal(gate.sessionGateClass('quota_status', {}, null), null);
  assert.equal(gate.sessionGateClass('zerox_paper_portfolio', {}, null), null);

  const unbound = gate.gateDecision('x402_intent', { user_id: 'victim-bob' }, null, null);
  assert.equal(unbound.allowed, false, 'asserted user_id is not a principal');
  const bound = gate.gateDecision('x402_intent', {}, null, 'session-alice');
  assert.equal(bound.allowed, true);
  assert.equal(bound.principal, 'session-alice');
  const mismatch = gate.gateDecision('x402_intent', { user_id: 'victim-bob' }, null, 'session-alice');
  assert.equal(mismatch.allowed, false);
  const ctxBound = gate.gateDecision('ledger_receipt', { user_id: 'victim-bob' }, { callerId: 'ctx-owner' }, null);
  assert.equal(ctxBound.allowed, true, 'server-threaded ctx caller is bound');
  assert.equal(ctxBound.principal, 'ctx-owner');
  const read = gate.gateDecision('quota_status', { user_id: 'legacy-carol' }, null, null);
  assert.equal(read.allowed, true, 'reads stay open unbound');
});

test('specialist aliases: execute class, unbound refused, bound passes, mismatch refused', async () => {
  const gate = require(GATE_LIB);
  const ALIASES = ['shaddai_oracle', 'shaddai_zerox', 'shaddai_nexus', 'shaddai_turtle', 'shaddai_quill', 'shaddai_pikadon'];
  for (const a of ALIASES) {
    assert.equal(gate.sessionGateClass(a, { task: 'x' }, null), 'execute', `${a} classifies execute`);
    assert.equal(gate.gateDecision(a, { task: 'x', user_id: 'victim-bob' }, null, null).allowed, false, `${a} unbound refused`);
    const bound = gate.gateDecision(a, { task: 'x' }, null, 'session-alice');
    assert.equal(bound.allowed, true, `${a} bound passes`);
    assert.equal(bound.principal, 'session-alice');
    assert.equal(gate.gateDecision(a, { task: 'x', user_id: 'victim-bob' }, null, 'session-alice').allowed, false, `${a} disagreeing user_id refused`);
  }
  // Alias list must match the unified server's SPECIALISTS keys exactly.
  const src = fs.readFileSync(MCP, 'utf8');
  const keys = [...src.matchAll(/\{ key: '([a-z]+)',\s+agent:/g)].map(m => 'shaddai_' + m[1]);
  assert.deepEqual([...gate.SPECIALIST_ALIASES].sort(), keys.sort(), 'alias set mirrors SPECIALISTS');

  const unbound = await rpcSession({ SHADDAI_MCP_USER_ID: '' }, [
    { name: 'shaddai_oracle', arguments: { task: 'research x', user_id: 'victim-bob' } },
    { name: 'shaddai_pikadon', arguments: { task: 'audit x' } },
  ]);
  assert.match(textOf(unbound.get(1)), SESSION_REFUSAL, 'unbound alias refused before handler: ' + textOf(unbound.get(1)).slice(0, 160));
  assert.match(textOf(unbound.get(2)), SESSION_REFUSAL, 'unbound alias refused before handler: ' + textOf(unbound.get(2)).slice(0, 160));

  const boundRpc = await rpcSession({ SHADDAI_MCP_USER_ID: 'session-alice' }, [
    { name: 'shaddai_oracle', arguments: { task: 'research x' } },
    { name: 'shaddai_oracle', arguments: { task: 'research x', user_id: 'victim-bob' } },
  ]);
  assert.doesNotMatch(textOf(boundRpc.get(1)), SESSION_REFUSAL, 'bound alias reaches handler: ' + textOf(boundRpc.get(1)).slice(0, 160));
  assert.match(textOf(boundRpc.get(2)), /session/i, 'alias mismatched user_id refused: ' + textOf(boundRpc.get(2)).slice(0, 160));
});

test('money-off order: money block still fires before the session gate', async () => {
  const r = await rpcSession({ SHADDAI_ENABLE_MONEY: '0', SHADDAI_MCP_USER_ID: '' }, [
    { name: 'shaddai_create_agent', arguments: { name: 'x', user_id: 'victim-bob' } },
  ]);
  assert.match(textOf(r.get(1)), /Money tools are disabled/, 'money block first: ' + textOf(r.get(1)).slice(0, 160));
  assert.doesNotMatch(textOf(r.get(1)), SESSION_REFUSAL, 'session gate not reached when money blocks');
  const src = fs.readFileSync(MCP, 'utf8');
  assert.ok(src.indexOf('Money tools are disabled') < src.indexOf('gateDecision('), 'money gate precedes session gate in callTool');
});

test('source pins: gate wired before handlers, no anonymous intent fallback', () => {
  const src = fs.readFileSync(MCP, 'utf8');
  assert.match(src, /mcp-session-gate/, 'unified server loads the session gate');
  assert.match(src, /gateDecision\(/, 'callTool consults the gate');
  assert.doesNotMatch(src, /callerId \|\| 'anonymous'/, 'x402 intent never falls back to anonymous');
  assert.doesNotMatch(src, /args\.user_id \|\| 'anonymous'/, 'no bare args anonymous fallback');
});
