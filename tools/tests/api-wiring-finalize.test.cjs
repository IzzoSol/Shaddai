'use strict';
// tools/tests/api-wiring-finalize.test.cjs — core-surface API wiring
// guard (Izzo finalize, 2026-12-16): every /api/<prefix> the landing,
// dashboard, Pro Signals and Forge pages call must have a backend
// route. Found by this audit: agent-proof / offline-play / worldgen
// route modules existed and panels called them, but nothing mounted
// them (404s) — now mounted in server-production.js. External calls
// (clipper service, local Ollama) and two flagged gaps are allowlisted
// exactly; any NEW unwired prefix fails.
// Run: node tools/tests/api-wiring-finalize.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

const CORE = ['public/index.html', 'public/enter.html', 'public/pro-signals.html', 'public/forge-demo.html'];
const called = new Map();
for (const f of CORE) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of s.matchAll(/['"`](\/api\/[a-zA-Z0-9_-]+)/g)) {
    if (!called.has(m[1])) called.set(m[1], new Set());
    called.get(m[1]).add(f);
  }
}

// Route prefixes from backend + server sources: app.use('/api/x', ...),
// router.get('/x', ...) on routers mounted under /api, and full
// '/api/x' route definitions.
function routePrefixes() {
  const out = new Set();
  const dirs = ['backend', 'backend/routes', 'backend/lib', 'server'];
  for (const d of dirs) {
    const dir = path.join(ROOT, d);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
      const s = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const m of s.matchAll(/\.(?:get|post|put|delete|patch|use|all)\(['"`](\/[a-zA-Z0-9_\/:-]*)/g)) {
        const p = m[1];
        if (p.startsWith('/api/')) out.add('/api/' + p.split('/')[2]);
        else if (p.length > 1) out.add('/api/' + p.split('/')[1]);
      }
    }
  }
  return out;
}
const routed = routePrefixes();

// Exact allowlist: external services + flagged gaps (Izzo calls).
const ALLOW = {
  '/api/clips': 'external clipper service (shaddai-clipper.onrender.com)',
  '/api/tags': 'local Ollama (localhost:11434)',
  '/api/stake': 'FLAGGED: dashboard stake panel, no backend module — money logic, Izzo call',
  '/api/notes': 'FLAGGED: diagnostics endpoint list only, no notes API',
};

test('core surfaces call a real API surface (' + called.size + ' prefixes)', () => {
  assert.ok(called.size >= 100, 'only ' + called.size + ' prefixes found');
  for (const p of ['/api/subscribe', '/api/pro-signals', '/api/agent-forge', '/api/achievements'])
    assert.ok(called.has(p), p + ' not called by core surfaces');
});

test('every core-surface /api prefix has a backend route (or exact allowlist)', () => {
  const missing = [...called.keys()].filter((p) => !routed.has(p) && !ALLOW[p]).sort();
  assert.deepStrictEqual(missing, [], 'unwired prefixes: ' + missing.join(', '));
});

test('agent-proof / offline-play / worldgen are mounted in server-production', () => {
  const server = fs.readFileSync(path.join(ROOT, 'backend/server-production.js'), 'utf8');
  for (const [mount, factory] of [
    ["'/api/agent-proof'", 'makeAgentProofRouter()'],
    ["'/api/offline-play'", 'makeOfflinePlayRouter()'],
    ["'/api/worldgen'", 'makeRouter()'],
  ]) {
    assert.ok(server.includes('app.use(' + mount), mount + ' mount missing');
    assert.ok(server.includes(factory), factory + ' factory call missing');
  }
});

test('allowlist stays exact (no stale entries hiding fixed gaps)', () => {
  for (const p of Object.keys(ALLOW))
    assert.ok(called.has(p), p + ' allowlisted but no longer called — remove it');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
