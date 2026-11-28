'use strict';
// DROP-IN PROPOSAL — stateless sandbox stub for skill certification tests.
// Production hardening (Sprint 5): isolated worker (child process + timeouts +
// memory caps + no network), per-test budgets, result persistence, audit entries.
// Deterministic skills (pure functions of input, no randomness/clock/network)
// auto-certify on pass; LLM-backed skills record AURA-estimated tokens instead.
const { execFile } = require('child_process');

function isDeterministic(manifest) {
  return manifest && manifest.deterministic === true;
}

async function runTests(tests, { md_text, timeoutMs = 10000 } = {}) {
  const results = [];
  for (const t of tests) {
    const started = Date.now();
    try {
      // STUB: shell out to `node -e` with a hard timeout. Production runs each
      // test file from the skill package in a sandboxed worker instead.
      await new Promise((resolve, reject) => {
        execFile(process.execPath, ['-e', t.run || 'process.exit(0)'], { timeout: timeoutMs }, (err) => (err ? reject(err) : resolve()));
      });
      results.push({ name: t.name || 'test', pass: true, ms: Date.now() - started });
    } catch (e) {
      results.push({ name: t.name || 'test', pass: false, ms: Date.now() - started, error: String(e && e.message || e) });
    }
  }
  return { pass: results.every((r) => r.pass), results, deterministic: undefined };
}

module.exports = { runTests, isDeterministic };
