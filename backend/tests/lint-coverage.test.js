// B10 (audit 2026-12-10): the backend lint gate must cover ALL backend files.
//
// Before this slice, `npm run lint` named ~20 files/dirs, so ~940 backend
// files were never linted and their no-undef errors were invisible. These
// tests pin the fix:
//   1. the `lint` / `lint:no-undef` scripts target the whole backend (`.`),
//      not a hand-picked file list;
//   2. the eslint config resolves the right env per directory/file class —
//      jest env for tests, browser env for the two puppeteer page scripts,
//      module sourceType for the ESM sources — so no-undef is meaningful
//      instead of drowning in false positives;
//   3. a census: every JS file under backend/ (except node_modules) sits
//      inside the lint target.
//
// The tests assert config/script coverage only. They do NOT assert a clean
// lint run: the codebase still has real pre-existing no-undef errors (now
// visible via `npm run lint:no-undef`), fixed by follow-up slices.
// Dual-harness: jest provides describe/test/expect as globals; under
// node --test (the root `npm test` path) they are not globals, so fall back
// to node:test + the jest-compat shim (same pattern as the binding suites).
let describeFn;
let testFn;
let expectFn;
if (typeof globalThis.describe !== 'undefined' && typeof globalThis.test !== 'undefined' && typeof globalThis.expect !== 'undefined') {
  describeFn = globalThis.describe;
  testFn = globalThis.test;
  expectFn = globalThis.expect;
} else {
  ({ describe: describeFn, test: testFn } = require('node:test'));
  ({ expect: expectFn } = require('../jest-shim.cjs'));
}
const describe = describeFn;
const test = testFn;
const expect = expectFn;

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const BACKEND = path.join(__dirname, '..');
const ESLINT_BIN = path.join(BACKEND, 'node_modules', '.bin', 'eslint');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(BACKEND, rel), 'utf8'));
}

// Resolved eslint config for one file (proves overrides actually apply).
function printConfig(rel) {
  const out = execFileSync(ESLINT_BIN, ['--print-config', rel], {
    cwd: BACKEND,
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

function walkJs(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (/\.(js|cjs|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('lint coverage (B10)', () => {
  test('lint script runs eslint over the whole backend, not a file list', () => {
    const pkg = readJson('package.json');
    const lint = pkg.scripts.lint;
    expect(typeof lint).toBe('string');
    // Target is the whole backend directory...
    expect(lint).toMatch(/(^|\s)eslint\s+\./);
    // ...with all JS extensions, and no hand-picked paths or ignores.
    expect(lint).toContain('--ext .js,.cjs,.mjs');
    expect(lint).not.toContain('--ignore-pattern');
    expect(lint).not.toMatch(/\b(lib|routes|tests)\//);
  });

  test('lint:no-undef script exists and targets the whole backend', () => {
    const pkg = readJson('package.json');
    const script = pkg.scripts['lint:no-undef'];
    expect(typeof script).toBe('string');
    expect(script).toMatch(/(^|\s)eslint\s+\./);
    expect(script).toContain('-c eslint.no-undef.cjs');
    expect(fs.existsSync(path.join(BACKEND, 'eslint.no-undef.cjs'))).toBe(true);
    const gate = require(path.join(BACKEND, 'eslint.no-undef.cjs'));
    expect(gate.rules['no-undef']).toBe('error');
  });

  test('resolved config gives test files the jest env', () => {
    const cfg = printConfig('tests/sandbox.test.js');
    expect(cfg.env.jest).toBe(true);
    expect(cfg.env.node).toBe(true);
  });

  test('resolved config gives the puppeteer page scripts the browser env', () => {
    // window/document are used inside page.evaluate() callbacks, which run
    // in the browser page — not in Node. Without this, no-undef reports
    // 28 false positives in these two files alone.
    for (const f of ['scripts/world-diagnose.js', 'scripts/_verify_world.js']) {
      const cfg = printConfig(f);
      expect(cfg.env.browser).toBe(true);
      expect(cfg.env.node).toBe(true);
    }
  });

  test('resolved config parses ESM sources as modules', () => {
    // Vendored media engine (its api package.json sets "type": "module")
    // and pikadon-middleware.js (uses `export function review`).
    for (const f of ['media-engine/api/src/engine.js', 'pikadon-middleware.js']) {
      const cfg = printConfig(f);
      expect(cfg.parserOptions.sourceType).toBe('module');
    }
  });

  test('resolved config keeps plain server files on node + script', () => {
    const cfg = printConfig('server-production.js');
    expect(cfg.env.node).toBe(true);
    expect(cfg.env.jest).toBeUndefined();
    expect(cfg.env.browser).toBeUndefined();
    expect(cfg.parserOptions.sourceType).toBe('script');
  });

  test('census: every backend JS file is inside the lint target', () => {
    const files = walkJs(BACKEND, []);
    // Floor, not an exact count: guards against a mass exclusion while
    // tolerating files being added or removed. Recalibrated for main
    // (mf6, 2026-12-11): the slice floor 900 was ~92% of the working
    // copy's 975 backend JS files; main has 710, so 650 keeps the same
    // ratio (712 at landing, incl. this file + eslint.no-undef.cjs).
    expect(files.length).toBeGreaterThan(650);
    for (const f of files) {
      expect(f.startsWith(BACKEND + path.sep)).toBe(true);
      expect(f).not.toContain(`${path.sep}node_modules${path.sep}`);
    }
  });
});
