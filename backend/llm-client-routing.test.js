#!/usr/bin/env node
'use strict';
/*
 * llm-client-routing.test.js — Ollama-offline detection + NVIDIA/Groq/BYOK
 * routing for llm-client.js. Zero-dependency; global fetch is fully stubbed,
 * no network, no real keys (fake test keys only).
 *
 * Run:  node backend/llm-client-routing.test.js
 * Exits non-zero on any failure. All diagnostics → stderr.
 */
const assert = require('assert');
const path = require('path');

const MSGS = [{ role: 'user', content: 'hello' }];
const ENV_KEYS = ['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'OLLAMA_API_KEY', 'NVIDIA_API_KEY', 'NVIDIA_MODEL', 'OLLAMA_URL', 'OLLAMA_MODEL'];

let failures = 0;
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; process.stderr.write('  ok  ' + name + '\n'); }
  catch (e) { failures++; process.stderr.write('  FAIL ' + name + ' — ' + (e && e.message) + '\n'); }
}

function freshClient(env) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, env || {});
  for (const p of ['./llm-client', './key-pool']) {
    delete require.cache[require.resolve(path.join(__dirname, p))];
  }
  return require(path.join(__dirname, 'llm-client'));
}

function jsonRes(body, status) {
  return { ok: (status || 200) < 300, status: status || 200,
    json: async () => body, text: async () => JSON.stringify(body) };
}
function connRefused() {
  const e = new Error('fetch failed'); e.cause = { code: 'ECONNREFUSED' }; return e;
}

function stubFetch(routes) {
  const calls = { probe: 0, ollamaChat: 0, groq: 0, nvidia: 0, openrouter: 0, nvidiaBodies: [], groqAuth: [] };
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/api/tags')) {
      calls.probe++;
      if (routes.probe === 'down') throw connRefused();
      return jsonRes({ models: [{ name: 'llama3.2:1b' }] });
    }
    if (u.includes('localhost:11434') || u.includes('/api/chat')) {
      calls.ollamaChat++;
      if (routes.ollamaChat === 'down') throw connRefused();
      if (routes.ollamaChat === 'empty') return jsonRes({ message: { content: '' } });
      return jsonRes({ message: { content: 'ollama answer' }, prompt_eval_count: 11, eval_count: 7 });
    }
    if (u.includes('api.groq.com')) {
      calls.groq++; calls.groqAuth.push((opts && opts.headers && opts.headers.Authorization) || '');
      if (routes.groq === '429') return jsonRes({ error: { message: 'rate limit' } }, 429);
      if (routes.groq === 'down') throw connRefused();
      return jsonRes({ choices: [{ message: { content: 'groq answer' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    }
    if (u.includes('integrate.api.nvidia.com')) {
      calls.nvidia++; calls.nvidiaBodies.push(JSON.parse((opts && opts.body) || '{}'));
      if (routes.nvidia === 'down') throw connRefused();
      if (routes.nvidia === 'empty') return jsonRes({ choices: [{ message: { content: '' } }], usage: { prompt_tokens: 3, completion_tokens: 0 } });
      return jsonRes({ choices: [{ message: { content: 'nvidia answer' } }], usage: { prompt_tokens: 20, completion_tokens: 9 } });
    }
    if (u.includes('openrouter.ai')) {
      calls.openrouter++;
      if (routes.openrouter === 'down') throw connRefused();
      return jsonRes({ choices: [{ message: { content: 'openrouter answer' } }], usage: { prompt_tokens: 8, completion_tokens: 4 } });
    }
    throw new Error('unexpected fetch in test: ' + u);
  };
  return calls;
}

(async () => {
  await test('ollama offline: probe failure skips the chat call entirely (no 25s burn)', async () => {
    const llm = freshClient({});
    const calls = stubFetch({ probe: 'down', ollamaChat: 'down' });
    await assert.rejects(() => llm.callLLM(MSGS, {}), /ollama/i);
    assert.strictEqual(calls.ollamaChat, 0, 'ollama chat must not be attempted when probe says offline, got ' + calls.ollamaChat);
  });

  await test('ollama offline routes to groq when groq is keyed', async () => {
    const llm = freshClient({ GROQ_API_KEY: 'test-groq-key-00000001' });
    const calls = stubFetch({ probe: 'down', ollamaChat: 'down', groq: 'ok' });
    const r = await llm.callLLM(MSGS, {});
    assert.strictEqual(r.provider, 'groq');
    assert.strictEqual(calls.ollamaChat, 0, 'offline ollama chat attempted');
  });

  await test('BYOK-only groq (no env key) is tried and marked byok', async () => {
    const llm = freshClient({});
    const calls = stubFetch({ probe: 'down', ollamaChat: 'down', groq: 'ok' });
    const r = await llm.callLLM(MSGS, { byok: { groq: 'test-byok-key-00000002' } });
    assert.strictEqual(r.provider, 'groq', 'BYOK provider was skipped');
    assert.strictEqual(r.byok, true, 'result must flag BYOK (0-credit charging)');
    assert.ok(calls.groqAuth[0].includes('test-byok-key-00000002'), 'BYOK key not sent');
  });

  await test('NVIDIA env key routes; nemotron token floor applied', async () => {
    const llm = freshClient({ NVIDIA_API_KEY: 'test-nvidia-key-000003' });
    const calls = stubFetch({ probe: 'down', ollamaChat: 'down', nvidia: 'ok' });
    const r = await llm.callLLM(MSGS, { maxTokens: 800 });
    assert.strictEqual(r.provider, 'nvidia', 'nvidia provider missing from chain');
    assert.strictEqual(r.content, 'nvidia answer');
    assert.ok(calls.nvidiaBodies[0].max_tokens >= 4096, 'nemotron floor missing, got ' + calls.nvidiaBodies[0].max_tokens);
  });

  await test('NVIDIA empty content falls through to ollama (never a blank success)', async () => {
    const llm = freshClient({ NVIDIA_API_KEY: 'test-nvidia-key-000003' });
    stubFetch({ probe: 'ok', ollamaChat: 'ok', nvidia: 'empty' });
    const r = await llm.callLLM(MSGS, {});
    assert.strictEqual(r.provider, 'ollama');
    assert.strictEqual(r.content, 'ollama answer');
  });

  await test('ollama online serves when no cloud keys; receipt totals add up', async () => {
    const llm = freshClient({});
    stubFetch({ probe: 'ok', ollamaChat: 'ok' });
    const r = await llm.callLLM(MSGS, {});
    assert.strictEqual(r.provider, 'ollama');
    assert.strictEqual(r.tokens.input, 11);
    assert.strictEqual(r.tokens.output, 7);
    assert.strictEqual(r.tokens.total, 18, 'tokens.total missing/wrong');
    assert.strictEqual(typeof r.latencyMs, 'number', 'latencyMs missing from receipt');
    assert.ok(Array.isArray(r.attempts) && r.attempts.some(a => a.provider === 'ollama' && a.ok), 'attempts receipt missing');
  });

  await test('circuit: ollama conn failure marks offline; next call skips fast', async () => {
    const llm = freshClient({});
    const calls = stubFetch({ probe: 'ok', ollamaChat: 'down' });
    await assert.rejects(() => llm.callLLM(MSGS, {}));
    const chatAfterFirst = calls.ollamaChat;
    await assert.rejects(() => llm.callLLM(MSGS, {}), /offline|ollama/i);
    assert.strictEqual(calls.ollamaChat, chatAfterFirst, 'second call re-attempted dead ollama chat');
    assert.strictEqual(calls.probe, 1, 'probe re-ran inside TTL, got ' + calls.probe);
  });

  await test('getAvailableProviders is honest: offline ollama out, keyed nvidia in', async () => {
    const llm = freshClient({ NVIDIA_API_KEY: 'test-nvidia-key-000003' });
    // NVIDIA down too, so the chain reaches Ollama and the probe establishes
    // known-offline state (a cloud win never probes the local fallback).
    stubFetch({ probe: 'down', ollamaChat: 'down', nvidia: 'down' });
    await assert.rejects(() => llm.callLLM(MSGS, {}));
    const avail = llm.getAvailableProviders();
    assert.ok(avail.includes('nvidia'), 'nvidia missing from available: ' + avail.join(','));
    assert.ok(!avail.includes('ollama'), 'offline ollama still advertised: ' + avail.join(','));
  });

  await test('all providers failing throws with provider names, never hangs', async () => {
    const llm = freshClient({ GROQ_API_KEY: 'test-groq-key-00000001' });
    stubFetch({ probe: 'down', ollamaChat: 'down', groq: 'down' });
    await assert.rejects(() => llm.callLLM(MSGS, {}), /groq/i);
  });

  process.stderr.write(`\nllm-client-routing: ${passed} passed, ${failures} failed\n`);
  process.exit(failures ? 1 : 0);
})();
