'use strict';
// Three.js pin audit — every public page must load Three.js from the local
// vendor build or an explicitly pinned, allowlisted CDN version. Legacy
// pins are grandfathered only on the recorded exception pages below; new
// legacy pins fail. r187+ is gated on a deprecation sweep, so it fails here
// until the allowlist is deliberately revised.
const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const CURRENT_CDN_VERSION = '0.180.0';
const LEGACY_EXCEPTIONS = {
  '0.160.0': [
    '_modelshot.html',
    'agents.html',
    'games/skate.html',
    'museum-3d.html',
    'ual-lab.html',
    'world3d.html'
  ],
  'r128': [
    'SHADDAI-WORLD-COMPLETE.html',
    'arena.html',
    'athenaeum-class.html',
    'debug.html',
    'forge-demo.html',
    'games/gridiron-prospect.html',
    'hello.html',
    'open-colosseum.html',
    'stadium.html',
    'test.html',
    'wallet-network-viz.html',
    'worlds-viewer.html'
  ],
  '0.128.0': [
    'forge-demo.html'
  ]
};

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function refsFrom(text) {
  const refs = [];
  const attrRe = /(?:src|href)=["']([^"']*three[^"']*)["']/g;
  let m;
  while ((m = attrRe.exec(text))) refs.push(m[1]);
  const importMapRe = /"(three(?:\/addons\/)?)"\s*:\s*"([^"]+)"/g;
  while ((m = importMapRe.exec(text))) refs.push(m[2]);
  return refs;
}

function versionOf(ref) {
  let m = /three@([0-9]+\.[0-9]+\.[0-9]+|r[0-9]+|latest)/.exec(ref);
  if (m) return m[1];
  m = /three\.js\/(r[0-9]+)\//.exec(ref);
  if (m) return m[1];
  return null;
}

function isVendorRef(ref) {
  return ref.startsWith('/vendor/three/') || ref.startsWith('./vendor/three/') || ref.startsWith('vendor/three/');
}

function vendorExists(ref) {
  const clean = ref.split('?')[0].replace(/^\.?\//, '');
  const full = path.join(PUBLIC_DIR, clean);
  return fs.existsSync(full);
}

const files = walk(PUBLIC_DIR, [])
  .map((full) => ({ full, rel: path.relative(PUBLIC_DIR, full).split(path.sep).join('/') }))
  .filter(({ rel }) => !rel.includes('backup') && !rel.includes('__probe'));

const failures = [];
const byVersion = new Map();
let refCount = 0;

for (const { full, rel } of files) {
  const text = fs.readFileSync(full, 'utf8');
  for (const ref of refsFrom(text)) {
    refCount++;
    if (isVendorRef(ref)) {
      byVersion.set('vendor', (byVersion.get('vendor') || 0) + 1);
      if (!vendorExists(ref)) failures.push(rel + ': vendor Three.js ref does not exist: ' + ref);
      continue;
    }
    const version = versionOf(ref);
    if (!version) {
      failures.push(rel + ': unpinned Three.js ref: ' + ref);
      continue;
    }
    byVersion.set(version, (byVersion.get(version) || 0) + 1);
    if (version === CURRENT_CDN_VERSION) continue;
    const exceptions = LEGACY_EXCEPTIONS[version] || [];
    if (exceptions.includes(rel)) continue;
    failures.push(rel + ': Three.js ' + version + ' is not allowlisted here: ' + ref);
  }
}

console.log('Three.js pin audit: ' + files.length + ' HTML files, ' + refCount + ' refs');
for (const [version, count] of [...byVersion.entries()].sort()) console.log('  ' + version + ': ' + count);
if (failures.length) {
  console.error('FAILURES:');
  for (const failure of failures) console.error('  ' + failure);
  process.exit(1);
}
console.log('Three.js pin audit PASS');
