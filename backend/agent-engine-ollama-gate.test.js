#!/usr/bin/env node
'use strict';
/*
 * agent-engine-ollama-gate.test.js — Ollama health gate for agent-engine's
 * pOllama path (+ run_local_llm tool). Zero-dependency; fetch fully stubbed,
 * no network, no real keys.
 *
 * Run:  node backend/agent-engine-ollama-gate.test.js
 * Exits non-zero on any failure. All diagnostics -> stderr.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let failures = 0;
let passed = 0;
let skipped = 0;
async function test(name, fn) {
  try { await fn(); passed++; process.stderr.write('  ok  ' + name + '\n'); }
  catch (e) { failures++; process.stderr.write('  FAIL ' + name + ' — ' + (e && e.message) + '\n'); }
}
function skip(name, why) { skipped++; process.stderr.write('  skip ' + name + ' — ' + why + '\n'); }

function connRefused() {
  const e = new Error('fetch failed'); e.cause = { code: 'ECONNREFUSED' }; return e;
}
function jsonRes(body, status) {
  return { ok: (status || 200) < 300, status: status || 200,
    json: async () => body, text: async () => JSON.stringify(body) };
}

(async () => {
  // ── lib/ollama-gate unit tests ────────────────────────────────────────────
  let gateMod = null;
  await test('lib/ollama-gate loads and exports createOllamaGate + isConnError', async () => {
    gateMod = require(path.join(__dirname, 'lib', 'ollama-gate'));
    assert.strictEqual(typeof gateMod.createOllamaGate, 'function');
    assert.strictEqual(typeof gateMod.isConnError, 'function');
  });
  if (!gateMod) { process.stderr.write('\nagent-engine-ollama-gate: ' + passed + ' passed, ' + failures + ' failed, ' + skipped + ' skipped\n'); process.exit(1); }
  const { createOllamaGate, isConnError } = gateMod;

  function makeGate(routes, opts) {
    const calls = { probe: 0, urls: [] };
    let clock = 1000000;
    const gate = createOllamaGate(Object.assign({
      baseUrl: 'http://localhost:11434',
      ttlMs: 30000,
      timeoutMs: 1500,
      now: () => clock,
      fetchImpl: async (url) => {
        calls.probe++; calls.urls.push(String(url));
        if (routes.probe === 'down') throw connRefused();
        if (routes.probe === 'http500') return jsonRes({ error: 'boom' }, 500);
        return jsonRes({ models: [{ name: 'llama3.2:1b' }] });
      },
    }, opts || {}));
    return { gate, calls, advance: (ms) => { clock += ms; } };
  }

  await test('probe online: /api/tags ok -> true, health online', async () => {
    const { gate, calls } = makeGate({});
    assert.strictEqual(await gate.probe(), true);
    assert.strictEqual(calls.probe, 1);
    assert.ok(calls.urls[0].endsWith('/api/tags'), 'probe hits /api/tags');
    const h = gate.getHealth();
    assert.strictEqual(h.online, true);
    assert.strictEqual(h.lastError, null);
  });

  await test('probe cache: second probe within TTL makes no new fetch', async () => {
    const { gate, calls } = makeGate({});
    await gate.probe(); await gate.probe();
    assert.strictEqual(calls.probe, 1);
  });

  await test('probe offline: conn refused -> false, health offline with error', async () => {
    const { gate } = makeGate({ probe: 'down' });
    assert.strictEqual(await gate.probe(), false);
    const h = gate.getHealth();
    assert.strictEqual(h.online, false);
    assert.ok(/fetch failed/.test(h.lastError || ''), 'lastError recorded');
  });

  await test('offline cache: second probe within TTL skips fetch (skip-fast)', async () => {
    const { gate, calls } = makeGate({ probe: 'down' });
    await gate.probe(); assert.strictEqual(await gate.probe(), false);
    assert.strictEqual(calls.probe, 1);
  });

  await test('probe HTTP 500 -> offline (unhealthy, not a crash)', async () => {
    const { gate } = makeGate({ probe: 'http500' });
    assert.strictEqual(await gate.probe(), false);
    assert.strictEqual(gate.getHealth().online, false);
  });

  await test('circuit: tripIfConnError(conn) marks offline; probe then skips fetch', async () => {
    const { gate, calls } = makeGate({});
    assert.strictEqual(gate.tripIfConnError(connRefused()), true);
    assert.strictEqual(gate.getHealth().online, false);
    assert.strictEqual(await gate.probe(), false);
    assert.strictEqual(calls.probe, 0, 'no probe fetch while circuit tripped within TTL');
  });

  await test('circuit: tripIfConnError(HTTP 500) does NOT trip', async () => {
    const { gate } = makeGate({});
    assert.strictEqual(gate.tripIfConnError(new Error('ollama HTTP 500')), false);
    assert.strictEqual(gate.getHealth().online, null, 'health untouched by non-conn error');
  });

  await test('recovery: after TTL expiry a good probe marks online again', async () => {
    const routes = { probe: 'down' };
    const { gate, calls, advance } = makeGate(routes);
    assert.strictEqual(await gate.probe(), false);
    routes.probe = 'up';
    assert.strictEqual(await gate.probe(), false, 'still cached offline within TTL');
    advance(30001);
    assert.strictEqual(await gate.probe(), true, 're-probes after TTL');
    assert.strictEqual(calls.probe, 2);
    assert.strictEqual(gate.getHealth().online, true);
  });

  await test('isConnError classification matches llm-client semantics', async () => {
    assert.strictEqual(isConnError(connRefused()), true);
    const t = new Error('timed out'); t.name = 'TimeoutError';
    assert.strictEqual(isConnError(t), true);
    assert.strictEqual(isConnError(new Error('ollama HTTP 500')), false);
    assert.strictEqual(isConnError(new Error('ollama empty response')), false);
    assert.strictEqual(isConnError(null), false);
  });

  await test('markOnline clears a tripped circuit', async () => {
    const { gate } = makeGate({});
    gate.tripIfConnError(connRefused());
    gate.markOnline();
    assert.strictEqual(gate.getHealth().online, true);
    assert.strictEqual(await gate.probe(), true);
  });

  // ── agent-engine wiring tests ─────────────────────────────────────────────
  const enginePath = path.join(__dirname, 'agent-engine.js');
  if (!fs.existsSync(enginePath)) {
    skip('agent-engine wiring', 'agent-engine.js not present next to test (staging)');
  } else {
    await test('pOllama probes the gate before the /api/chat fetch', async () => {
      const src = fs.readFileSync(enginePath, 'utf8');
      const start = src.indexOf('async function pOllama()');
      assert.ok(start >= 0, 'pOllama found');
      const end = src.indexOf('async function pOpenAICompatible', start);
      const slice = src.slice(start, end > start ? end : start + 4000);
      const probeAt = slice.indexOf('_ollamaGate.probe()');
      const chatAt = slice.indexOf("'/api/chat'");
      assert.ok(probeAt >= 0, 'gate probe present in pOllama');
      assert.ok(chatAt > probeAt, 'probe runs before chat fetch');
      assert.ok(slice.includes('tripIfConnError'), 'conn failure trips circuit in pOllama');
      assert.ok(slice.includes('ollama offline'), 'offline throw names the gate failure');
    });

    let engine = null;
    await test('agent-engine loads and exports ollamaGate', async () => {
      engine = require(enginePath);
      assert.ok(engine.ollamaGate, 'ollamaGate exported');
      assert.strictEqual(typeof engine.ollamaGate.probe, 'function');
      assert.strictEqual(typeof engine.ollamaGate.getHealth, 'function');
    });

    if (engine) {
      // NOTE: distinct prompts per test — agent-engine wraps tools in a
      // TTL result cache keyed by (toolName + params); identical params
      // would serve the previous test's cached result and never reach
      // the gate. Distinct prompts keep each test on the real path.
      await test('run_local_llm offline: returns unavailable fast, zero chat calls', async () => {
        engine.ollamaGate.reset();
        const calls = { probe: 0, chat: 0 };
        const realFetch = global.fetch;
        global.fetch = async (url) => {
          const u = String(url);
          if (u.includes('/api/tags')) { calls.probe++; throw connRefused(); }
          if (u.includes('/api/chat')) { calls.chat++; return jsonRes({ message: { content: 'should not happen' } }); }
          throw new Error('unexpected fetch: ' + u);
        };
        try {
          const out = await engine.TOOLS.run_local_llm.execute({ prompt: 'hi-offline-gate-check' });
          assert.ok(/Ollama unavailable/.test(out), 'honest unavailable string: ' + out);
          assert.strictEqual(calls.chat, 0, 'no /api/chat burn when offline');
          assert.ok(calls.probe >= 1, 'probe ran');
        } finally { global.fetch = realFetch; engine.ollamaGate.reset(); }
      });

      await test('run_local_llm online: probe ok -> chat serves content', async () => {
        engine.ollamaGate.reset();
        const calls = { probe: 0, chat: 0 };
        const realFetch = global.fetch;
        global.fetch = async (url) => {
          const u = String(url);
          if (u.includes('/api/tags')) { calls.probe++; return jsonRes({ models: [] }); }
          if (u.includes('/api/chat')) { calls.chat++; return jsonRes({ message: { content: 'local answer' } }); }
          throw new Error('unexpected fetch: ' + u);
        };
        try {
          const out = await engine.TOOLS.run_local_llm.execute({ prompt: 'hi-online-gate-check' });
          assert.strictEqual(out, 'local answer');
          assert.ok(calls.probe >= 1, 'probe ran before chat');
          assert.strictEqual(calls.chat, 1);
        } finally { global.fetch = realFetch; engine.ollamaGate.reset(); }
      });
    }
  }

  process.stderr.write('\nagent-engine-ollama-gate: ' + passed + ' passed, ' + failures + ' failed, ' + skipped + ' skipped\n');
  process.exit(failures ? 1 : 0);
})();
