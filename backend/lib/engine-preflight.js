'use strict';
// Preflight for the local sidecar engines (media-engine, clipper-engine). Before this, the
// runners spawned the engine even when its node_modules were never installed, so every boot
// logged a module-not-found crash. Now a missing dependency skips the spawn with one clear
// line saying how to install it.
const fs = require('fs');
const path = require('path');

// Dependencies declared in <dir>/package.json that cannot be found in <dir>/node_modules or
// any parent node_modules up to <stopAt> (covers npm and pnpm-workspace layouts).
function missingDeps(dir, stopAt) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch (e) { return ['package.json']; }
  const deps = Object.keys(pkg.dependencies || {});
  const roots = [];
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    roots.push(path.join(d, 'node_modules'));
    if (!stopAt || d === path.resolve(stopAt) || d === path.dirname(d)) break;
  }
  return deps.filter((dep) => !roots.some((r) => fs.existsSync(path.join(r, dep, 'package.json'))));
}

module.exports = { missingDeps };
