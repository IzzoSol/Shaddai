'use strict';
// Sidecar engines skip cleanly (no crash loop) when their dependencies are not installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { missingDeps } = require('../../lib/engine-preflight');

test('missingDeps reports uninstalled deps and finds hoisted ones', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-eng-'));
  const app = path.join(root, 'api');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ dependencies: { alpha: '1', beta: '1' } }));
  assert.deepEqual(missingDeps(app, root), ['alpha', 'beta']);
  fs.mkdirSync(path.join(root, 'node_modules', 'alpha'), { recursive: true });   // hoisted (pnpm workspace root)
  fs.writeFileSync(path.join(root, 'node_modules', 'alpha', 'package.json'), '{}');
  assert.deepEqual(missingDeps(app, root), ['beta']);
  assert.deepEqual(missingDeps(app, app), ['alpha', 'beta'], 'does not look above stopAt');
  assert.deepEqual(missingDeps(path.join(root, 'nope'), root), ['package.json']);
});
