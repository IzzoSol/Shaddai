'use strict';
/**
 * tools/tests/world-forge-manifest.test.cjs — Forge bodies carry their full
 * clip sets (2026-11-28 R2 wiring bundle): the manifest and every Forge
 * loader point at the 23-clip <id>-final.glb variants, never the 1-clip
 * <id>.glb files. Roster law: the manifest holds exactly the 8 Forge
 * archetypes (characters, not agents); no council agent or VILLAIN entry.
 * Run: node tools/tests/world-forge-manifest.test.cjs (exits non-zero on failure)
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const MODELS = path.join(ROOT, 'public', 'assets', 'forge-models');
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, 'manifest.json'), 'utf8'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
function clipNames(file) {
  const b = fs.readFileSync(file);
  assert.strictEqual(b.toString('ascii', 0, 4), 'glTF', file + ' is not a GLB');
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.toString('utf8', 20, 20 + len));
  return (json.animations || []).map((a) => a.name);
}

const EXPECTED = ['artisan', 'gaia-link', 'ghost', 'harvester', 'oracle', 'psionic', 'street-deity', 'vanguard'];

test('manifest holds exactly the 8 Forge archetypes, no agents, no VILLAIN', () => {
  assert.deepStrictEqual(Object.keys(manifest.archetypes).sort(), EXPECTED);
});

for (const id of EXPECTED) {
  test(id + ': manifest GLB is the -final variant and carries idle/run/attack (23 clips)', () => {
    const m = manifest.archetypes[id];
    assert.ok(new RegExp('^/assets/forge-models/' + id + '-final\\.glb(\\?v=[^&]+)?$').test(m.glb), 'glb=' + m.glb);
    const file = path.join(MODELS, m.glb.split('?')[0].split('/').pop());
    assert.ok(fs.existsSync(file), 'missing ' + file);
    const clips = clipNames(file);
    assert.strictEqual(clips.length, 23, id + ' has ' + clips.length + ' clips');
    for (const need of ['idle', 'walk', 'run', 'attack1', 'attack2', 'heavy', 'kick', 'combo']) {
      assert.ok(clips.includes(need), id + ' missing clip ' + need);
    }
    assert.ok(fs.existsSync(path.join(MODELS, m.thumb.split('/').pop())), id + ' thumb missing');
  });
  test(id + ': plain <id>.glb is the 1-clip file the manifest must not point at', () => {
    assert.strictEqual(clipNames(path.join(MODELS, id + '.glb')).length, 1);
  });
}

test('realm + dashboard Forge loaders resolve -final bodies', () => {
  const operatives = fs.readFileSync(path.join(ROOT, 'public', 'world-operatives.js'), 'utf8');
  assert.ok(/-final\.glb/.test(operatives), 'world-operatives lost -final');
  for (const f of ['forge.html', 'forge-gallery.html']) {
    const src = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
    assert.ok(src.indexOf('-final.glb') > -1 && src.indexOf('-final.glb') < src.indexOf('-walk.glb'), f + ' must try -final before the fallbacks');
  }
});

test('market manifest consumer accepts cache-busted -final URLs', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'market-3d.routes.js'), 'utf8');
  assert.ok(/split\('\?'\)\[0\]/.test(src), 'getPathSafe must strip the query before validating the filename');
});

test('purchased-download route serves the -final body, not the 1-clip file', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'server-production.js'), 'utf8');
  assert.ok(/arch \+ '-final\.glb'/.test(src), 'market/file must prefer <arch>-final.glb');
});

console.log('world-forge-manifest: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
