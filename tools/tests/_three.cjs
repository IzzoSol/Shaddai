// tools/tests/_three.cjs — three.js for node tests, without a local npm install.
// tools/ual/node_modules is gitignored, so a fresh checkout has no three.cjs there
// (MODULE_NOT_FOUND). Prefer that pinned build when present (npm i in tools/ual);
// otherwise fall back to the three build already shipped in the repo at
// public/vendor/three/three.module.js (ESM; Node >= 22.12 can require() it).
const fs = require('fs'), path = require('path');
const ual = path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs');
const vendor = path.join(__dirname, '..', '..', 'public', 'vendor', 'three', 'three.module.js');
module.exports = require(fs.existsSync(ual) ? ual : vendor);
