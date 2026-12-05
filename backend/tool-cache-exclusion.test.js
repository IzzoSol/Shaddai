#!/usr/bin/env node
'use strict';
/*
 * tool-cache-exclusion.test.js — Lane 1 tool-cache exclusion (2026-11-27).
 *
 * Proves: LLM-generation tools (run_local_llm et al.) are never cached;
 * failure/error results are never cached for any tool; successful non-LLM
 * results still cache. Covers BOTH cache layers: lib/tool-cache (wrapAll)
 * and cache-analytics (extractAndRunTools cache-first path).
 *
 * Zero-dependency; fetch fully stubbed, no network, no real keys.
 * Every test uses DISTINCT prompts/params so no test can be served another
 * test's cached result (the isolation trap from the Ollama-gate run).
 *
 * Run:  node backend/tool-cache-exclusion.test.js
 * Exits non-zero on any failure. All diagnostics -> stderr.
 */
const assert = require('assert');
const path = require('path');

let failures = 0;
let passed = 0;
let skipped = 0;
async function test(name, fn) {
  try { await fn(); passed++; process.stderr.write('  ok  ' + name + '\n'); }
  catch (e) { failures++; process.stderr.write('  FAIL ' + name + ' — ' + (e && e.message) + '\n'); }
}

function connRefused() {
  const e = new Error('fetch failed'); e.cause = { code: 'ECONNREFUSED' }; return e;
}
function jsonRes(body, status) {
  return { ok: (status || 200) < 300, status: status || 200,
    json: async () => body, text: async () => JSON.stringify(body) };
}

(async () => {
  const tc = require(path.join(__dirname, 'lib', 'tool-cache'));
  const ca = require(path.join(__dirname, 'cache-analytics'));

  // ── policy classification ─────────────────────────────────────────────────
  await test('ttlFor: LLM-generation tools get TTL 0 (never cached)', async () => {
    assert.strictEqual(tc.ttlFor('run_local_llm'), 0);
    assert.strictEqual(tc.ttlFor('delegate_to_agent'), 0);
    assert.strictEqual(tc.ttlFor('run_skill'), 0);
    assert.strictEqual(tc.ttlFor('my_future_llm_tool'), 0);
  });

  await test('ttlFor: successful non-LLM TTLs unchanged', async () => {
    assert.strictEqual(tc.ttlFor('fetch_price'), 45000, 'volatile 45s');
    assert.strictEqual(tc.ttlFor('calculate'), 60000, 'default 60s');
    assert.strictEqual(tc.ttlFor('search_web'), 300000, 'semi 5min');
    assert.strictEqual(tc.ttlFor('get_github_repo'), 7200000, 'stable 2h');
    assert.strictEqual(tc.ttlFor('post_discord'), 0, 'mutating still never cached');
  });

  await test('isLlmGenerationTool classification', async () => {
    assert.strictEqual(tc.isLlmGenerationTool('run_local_llm'), true);
    assert.strictEqual(tc.isLlmGenerationTool('runLocalLlm'), true);
    assert.strictEqual(tc.isLlmGenerationTool('chat_completion'), true);
    assert.strictEqual(tc.isLlmGenerationTool('fetch_price'), false);
    assert.strictEqual(tc.isLlmGenerationTool('calculate'), false);
    assert.strictEqual(tc.isLlmGenerationTool('summarize_text'), false, 'extractive, deterministic — stays cacheable');
  });

  await test('isFailureResult: failure strings and JSON failures detected', async () => {
    const failuresIn = [
      'Ollama unavailable: health probe failed. Start Ollama with: ollama serve',
      'No response from Ollama',
      'Tool error: boom',
      'Moon data unavailable',
      'City "Nowhereville" not found.',
      'No CoinGecko data for "xyz". Try the full name like "bitcoin" not "BTC".',
      '[run_skill] Error: "skill" param is required.',
      'Binance error: Invalid symbol',
      '{"error":"Invalid expression: Unexpected token"}',
      '{"success":false,"error":"code must be a string"}',
      '{"ok":false,"error":"URL must not contain embedded credentials"}',
      '',
    ];
    for (const f of failuresIn) assert.strictEqual(tc.isFailureResult(f), true, JSON.stringify(f));
    assert.strictEqual(tc.isFailureResult(new Error('x')), true);
    assert.strictEqual(tc.isFailureResult({ success: false, error: 'x' }), true);
  });

  await test('isFailureResult: successful results are not flagged', async () => {
    const successes = [
      '{"symbol":"bitcoin","price":"$97,000","change24h":"1.0%"}',
      '{"expression":"2+3","result":5}',
      '{"success":true,"ok":true,"note":"Generated via keyless free fallback (HF pool unavailable: x)"}',
      'Weather — London:\nTemp: 10°C (50.0°F)\nCondition: Clear',
      'Summary (2 key sentences from 9 total):\nCats sleep. Dogs bark.',
      'No entities detected in text.',
      'Skill: market-brief\nAgent: ZEROX\nCategory: markets',
    ];
    for (const s of successes) assert.strictEqual(tc.isFailureResult(s), false, JSON.stringify(s));
    assert.strictEqual(tc.isFailureResult({ symbol: 'bitcoin', price: '$1' }), false);
    assert.strictEqual(tc.isFailureResult(42), false);
  });

  // ── lib/tool-cache wrapExecute behaviour ──────────────────────────────────
  await test('wrapExecute run_local_llm: identical params execute twice (no cache hit)', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('run_local_llm', async () => { calls++; return 'answer-' + calls; });
    const a = await fn({ prompt: 'cache-excl-unit-llm-twice' });
    const b = await fn({ prompt: 'cache-excl-unit-llm-twice' });
    assert.strictEqual(calls, 2, 'underlying fn ran twice');
    assert.strictEqual(a, 'answer-1');
    assert.strictEqual(b, 'answer-2');
    assert.strictEqual(tc.getStats().pullsSaved, 0, 'zero cache hits for LLM tool');
  });

  await test('wrapExecute failure string: not cached, retry re-executes, later success caches', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('fetch_price', async () => {
      calls++;
      return calls === 1 ? 'Price data unavailable from upstream.' : '{"symbol":"cache-excl-coin","price":"$1"}';
    });
    const first = await fn({ symbol: 'cache-excl-failure-coin' });
    assert.ok(/unavailable/.test(first), 'first call is the failure');
    const second = await fn({ symbol: 'cache-excl-failure-coin' });
    assert.strictEqual(calls, 2, 'failure was not served from cache — fn re-ran');
    assert.ok(/cache-excl-coin/.test(second), 'retry returns the recovered success');
    const third = await fn({ symbol: 'cache-excl-failure-coin' });
    assert.strictEqual(calls, 2, 'recovered success IS cached');
    assert.strictEqual(third, second);
  });

  await test('wrapExecute JSON failure: not cached on retry', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('calculate', async () => {
      calls++;
      return calls === 1 ? '{"error":"Invalid expression: cache-excl"}' : '{"expression":"cache-excl","result":7}';
    });
    await fn({ expression: 'cache-excl-json-failure' });
    const retry = await fn({ expression: 'cache-excl-json-failure' });
    assert.strictEqual(calls, 2, 'JSON error result was not cached');
    assert.ok(/"result":7/.test(retry));
  });

  await test('wrapExecute thrown error: not cached on retry', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('get_weather', async () => {
      calls++;
      if (calls === 1) throw new Error('cache-excl upstream boom');
      return '{"city":"CacheExclCity","tempC":"20°C"}';
    });
    await assert.rejects(() => fn({ city: 'CacheExclCity' }), /upstream boom/);
    const retry = await fn({ city: 'CacheExclCity' });
    assert.strictEqual(calls, 2, 'thrown error left nothing in cache');
    assert.ok(/CacheExclCity/.test(retry));
  });

  await test('wrapExecute successful non-LLM result still caches', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('calculate', async () => { calls++; return '{"expression":"cache-excl-ok","result":42}'; });
    const a = await fn({ expression: 'cache-excl-success' });
    const b = await fn({ expression: 'cache-excl-success' });
    assert.strictEqual(calls, 1, 'second identical call served from cache');
    assert.strictEqual(a, b);
    assert.strictEqual(tc.getStats().pullsSaved, 1);
  });

  await test('wrapExecute successful object result caches as a fresh copy', async () => {
    tc._reset();
    let calls = 0;
    const fn = tc.wrapExecute('get_global_market', async () => { calls++; return { total: 'cache-excl-object', n: calls }; });
    const a = await fn({ scope: 'cache-excl-object' });
    a.n = 999;
    const b = await fn({ scope: 'cache-excl-object' });
    assert.strictEqual(calls, 1);
    assert.strictEqual(b.n, 1, 'cached copy unaffected by caller mutation');
  });

  // ── cache-analytics layer (extractAndRunTools cache-first path) ───────────
  await test('cache-analytics: run_local_llm result is never stored', async () => {
    ca.set('run_local_llm', { prompt: 'cache-excl-ca-llm' }, 'a generated answer');
    assert.strictEqual(ca.get('run_local_llm', { prompt: 'cache-excl-ca-llm' }), null);
  });

  await test('cache-analytics: failure result is never stored', async () => {
    ca.set('fetch_price', { symbol: 'cache-excl-ca-fail' }, 'CoinGecko unavailable for cache-excl-ca-fail');
    assert.strictEqual(ca.get('fetch_price', { symbol: 'cache-excl-ca-fail' }), null);
    ca.set('calculate', { expression: 'cache-excl-ca-json-fail' }, '{"error":"Invalid expression: cache-excl"}');
    assert.strictEqual(ca.get('calculate', { expression: 'cache-excl-ca-json-fail' }), null);
  });

  await test('cache-analytics: successful non-LLM result still stored', async () => {
    ca.set('fetch_price', { symbol: 'cache-excl-ca-ok' }, '{"symbol":"cache-excl-ca-ok","price":"$1"}');
    assert.strictEqual(ca.get('fetch_price', { symbol: 'cache-excl-ca-ok' }), '{"symbol":"cache-excl-ca-ok","price":"$1"}');
  });

  // ── agent-engine wiring (stubbed fetch, distinct prompts) ─────────────────
  let engine = null;
  await test('agent-engine loads for cache-exclusion wiring tests', async () => {
    engine = require(path.join(__dirname, 'agent-engine.js'));
    assert.ok(engine.TOOLS && engine.TOOLS.run_local_llm, 'run_local_llm tool present');
    assert.ok(engine.ollamaGate, 'ollamaGate exported');
  });

  if (engine) {
    await test('engine run_local_llm: identical prompt executes twice (chat x2)', async () => {
      engine.ollamaGate.reset();
      const calls = { probe: 0, chat: 0 };
      const realFetch = global.fetch;
      global.fetch = async (url) => {
        const u = String(url);
        if (u.includes('/api/tags')) { calls.probe++; return jsonRes({ models: [] }); }
        if (u.includes('/api/chat')) { calls.chat++; return jsonRes({ message: { content: 'answer-' + calls.chat } }); }
        throw new Error('unexpected fetch: ' + u);
      };
      try {
        const a = await engine.TOOLS.run_local_llm.execute({ prompt: 'cache-excl-engine-twice' });
        const b = await engine.TOOLS.run_local_llm.execute({ prompt: 'cache-excl-engine-twice' });
        assert.strictEqual(calls.chat, 2, 'both calls reached /api/chat — no cache hit');
        assert.strictEqual(a, 'answer-1');
        assert.strictEqual(b, 'answer-2');
      } finally { global.fetch = realFetch; engine.ollamaGate.reset(); }
    });

    await test('engine run_local_llm: cached failure does not mask recovery', async () => {
      engine.ollamaGate.reset();
      const calls = { probe: 0, chat: 0 };
      let down = true;
      const realFetch = global.fetch;
      global.fetch = async (url) => {
        const u = String(url);
        if (u.includes('/api/tags')) { calls.probe++; if (down) throw connRefused(); return jsonRes({ models: [] }); }
        if (u.includes('/api/chat')) { calls.chat++; return jsonRes({ message: { content: 'recovered answer' } }); }
        throw new Error('unexpected fetch: ' + u);
      };
      try {
        const first = await engine.TOOLS.run_local_llm.execute({ prompt: 'cache-excl-engine-recovery' });
        assert.ok(/Ollama unavailable/.test(first), 'first call honestly unavailable: ' + first);
        assert.strictEqual(calls.chat, 0);
        down = false;
        engine.ollamaGate.reset();
        const second = await engine.TOOLS.run_local_llm.execute({ prompt: 'cache-excl-engine-recovery' });
        assert.strictEqual(second, 'recovered answer', 'same prompt re-executes after recovery — failure was not cached');
        assert.strictEqual(calls.chat, 1);
      } finally { global.fetch = realFetch; engine.ollamaGate.reset(); }
    });

    await test('engine calculate: successful non-LLM tool still caches', async () => {
      tc._reset();
      const a = await engine.TOOLS.calculate.execute({ expression: '11+31' });
      const b = await engine.TOOLS.calculate.execute({ expression: '11+31' });
      assert.strictEqual(a, b);
      assert.ok(/"result":42/.test(a), 'calculate result: ' + a);
      assert.ok(tc.getStats().pullsSaved >= 1, 'second calculate call was a tool-cache hit');
    });
  }

  process.stderr.write('\ntool-cache-exclusion: ' + passed + ' passed, ' + failures + ' failed, ' + skipped + ' skipped\n');
  process.exit(failures ? 1 : 0);
})();
