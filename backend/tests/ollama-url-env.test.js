'use strict';
/**
 * backend/tests/ollama-url-env.test.js
 *
 * Dead-localhost class, follow-up to the council fallback transplant
 * (2026-11-23): two more live Ollama call sites POSTed to a hardcoded
 * 'http://localhost:11434' and ignored OLLAMA_API_URL, so on any host
 * where Ollama runs elsewhere (or on the hosted deployment) they failed
 * with ECONNREFUSED while every other Ollama leg honoured the env var:
 *   - backend/skill-router.js callOllamaWithAgentPersona (axios /api/chat)
 *   - backend/agent-engine.js TOOLS.run_local_llm (fetch /api/chat)
 *   - backend/distill-mastery.js loadProviders() Ollama entry (/api/generate)
 *
 * Cover: with OLLAMA_API_URL pointed at a stub Ollama, all three call
 * sites hit the stub (not localhost:11434). The stub answers a canned
 * Ollama response so the returned text proves which URL was used.
 *
 * Run with NODE_PATH pointing at a node_modules with axios
 * (e.g. ~/workspace/shaddai-repo/node_modules).
 */
const assert = require('assert');
const http = require('http');
const { describe, test, before, after } = require('node:test');

let stub = null;
let stubUrl = null;
let stubCalls = [];
let skillRouter = null;
let agentEngine = null;

before(async () => {
  stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch {}
      stubCalls.push({ url: req.url, model: parsed.model });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { content: 'STUB-OLLAMA-OK' } }));
    });
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  stubUrl = `http://127.0.0.1:${stub.address().port}`;

  // Env MUST be set before requiring the modules: both read
  // OLLAMA_API_URL into a module-level const at load time.
  process.env.OLLAMA_API_URL = stubUrl;

  skillRouter = require('../skill-router');
  agentEngine = require('../agent-engine');
});

after(async () => {
  if (stub) {
    // fetch() keep-alive sockets hold stub.close() open forever; destroy
    // them first or the process never exits.
    try { stub.closeAllConnections(); } catch {}
    await new Promise((r) => stub.close(r));
  }
});

describe('Ollama URL honours OLLAMA_API_URL (not hardcoded localhost:11434)', () => {
  test('skill-router callOllamaWithAgentPersona posts to the env URL', async () => {
    stubCalls = [];
    const agent = { name: 'SHADDAI' };
    const skill = { name: 'orchestration' };
    const text = await skillRouter.callOllamaWithAgentPersona(agent, skill, 'hello stub');
    assert.strictEqual(text, 'STUB-OLLAMA-OK');
    assert.strictEqual(stubCalls.length, 1, 'expected exactly one stub call, got ' + stubCalls.length);
    assert.strictEqual(stubCalls[0].url, '/api/chat');
  });

  test('agent-engine run_local_llm posts to the env URL', async () => {
    stubCalls = [];
    const text = await agentEngine.TOOLS.run_local_llm.execute({ prompt: 'hello stub' });
    assert.strictEqual(text, 'STUB-OLLAMA-OK');
    assert.strictEqual(stubCalls.length, 1, 'expected exactly one stub call, got ' + stubCalls.length);
    assert.strictEqual(stubCalls[0].url, '/api/chat');
  });

  test('distill-mastery Ollama provider entry uses the env URL', () => {
    // loadProviders() runs at require time and reads .env for Groq only;
    // the Ollama entry is built from the same env var the fix honours.
    // Re-read the source contract directly: the entry URL must be derived
    // from OLLAMA_API_URL, not a hardcoded localhost literal.
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'distill-mastery.js'), 'utf8');
    assert.ok(!src.includes("url: 'http://localhost:11434/api/generate'"),
      'distill-mastery still hardcodes the localhost Ollama URL');
    assert.ok(src.includes('OLLAMA_API_URL'),
      'distill-mastery does not reference OLLAMA_API_URL');
  });
});
