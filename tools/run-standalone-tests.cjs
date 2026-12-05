'use strict';
/* tools/run-standalone-tests.cjs — G3 standalone-suite gate (remaining roots).
 *
 * The root node:test gate covers server/agents, backend/markets, backend/*.test.js,
 * backend/forge, backend/tests, test:suites (hall, backend/lib JS + academy,
 * platform, sports, Aura CLI, public JS/sports), and server/tests. This runner
 * covers the self-running suites still outside those globs: backend root
 * *.test.cjs, backend/lib *.test.cjs, Colosseum, tools/tests, tools/ual, and
 * game-forge workflows. Each file is spawned sequentially with a timeout; any
 * nonzero exit or timeout fails the gate. Discovery is explicit so a new suite
 * in these roots is gated automatically instead of silently excluded. Data
 * directories are never walked: backend root discovery is non-recursive, so
 * backup/test artifacts under backend/data stay outside the source gate.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ROOTS = [
  ['backend', /\.test\.cjs$/, false],
  ['backend/lib', /\.test\.cjs$/, true],
  ['tests', /\.test\.(js|cjs|mjs)$/, true],
  ['tools/tests', /\.test\.(js|cjs|mjs)$/, true],
  ['tools/ual', /\.test\.(js|cjs|mjs)$/, true],
  ['workflows/game-forge', /\.test\.(js|cjs|mjs)$/, true],
];
const TIMEOUT_MS = Number(process.env.STANDALONE_TEST_TIMEOUT_MS || 25000);

function walk(dir, re, recursive, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (recursive) walk(full, re, recursive, out);
    } else if (e.isFile() && re.test(e.name)) {
      out.push(path.relative(ROOT, full));
    }
  }
}

const files = [];
for (const [root, re, recursive] of ROOTS) walk(path.join(ROOT, root), re, recursive, files);
files.sort();

if (!files.length) {
  console.error('standalone gate: no test files discovered');
  process.exit(1);
}

let pass = 0;
const failures = [];
for (const rel of files) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [rel], {
    cwd: ROOT,
    env: { ...process.env, NODE_PATH: process.env.NODE_PATH || 'backend/node_modules' },
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: 1024 * 1024 * 8,
  });
  const ms = Date.now() - started;
  const timedOut = r.error && r.error.code === 'ETIMEDOUT';
  if (!timedOut && r.status === 0) {
    pass++;
    console.log(`ok ${rel} (${ms}ms)`);
  } else {
    const status = timedOut ? 'timeout' : `exit ${r.status == null ? 'signal ' + r.signal : r.status}`;
    failures.push({ rel, status });
    console.log(`FAIL ${rel} (${status}, ${ms}ms)`);
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (out) console.log(out.split('\n').slice(-25).join('\n'));
    if (r.error && !timedOut) console.log(String(r.error.stack || r.error));
  }
}

console.log(`standalone gate: ${pass}/${files.length} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('failures:');
  for (const f of failures) console.log(`- ${f.rel} (${f.status})`);
  process.exit(1);
}
