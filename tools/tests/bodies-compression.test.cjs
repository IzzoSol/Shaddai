'use strict';
/**
 * tools/tests/bodies-compression.test.cjs — body compression guard (2026-11-27).
 * Council ZEROX/SHADDAI/TURTLE and the 7 townsfolk NPC bodies ship in the ORACLE profile:
 * EXT_meshopt_compression + KHR_mesh_quantization + EXT_texture_webp, under size caps,
 * still 24-joint with idle/walk/run. Recompress with tools/recompress-bodies.mjs,
 * prove with tools/ual/validate-recompress.mjs.
 * Run: node tools/tests/bodies-compression.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
function glbJSON(file) {
  const b = fs.readFileSync(file); assert.strictEqual(b.toString('utf8', 0, 4), 'glTF', file + ' is a GLB');
  const len = b.readUInt32LE(12); return JSON.parse(b.toString('utf8', 20, 20 + len));
}
function assertProfile(file, capBytes) {
  const j = glbJSON(file), size = fs.statSync(file).size;
  const ext = j.extensionsUsed || [];
  for (const e of ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp'])
    assert.ok(ext.includes(e), file + ' missing ' + e + ' (has ' + ext.join(',') + ')');
  assert.ok(size <= capBytes, file + ' is ' + size + ' bytes, cap ' + capBytes);
  const joints = (j.skins || []).reduce((n, s) => n + (s.joints || []).length, 0);
  assert.strictEqual(joints, 24, file + ' joints=' + joints);
  const names = (j.animations || []).map((a) => String(a.name || '').toLowerCase());
  for (const clip of ['idle', 'walk', 'run']) assert.ok(names.includes(clip), file + ' missing ' + clip);
}
test('ZEROX/SHADDAI/TURTLE ship meshopt+quantization+webp under caps', () => {
  assertProfile(path.join(ROOT, 'public/assets/agents/ZEROX.glb'), 8_500_000); // 2048 texture kept lossless (pixel-exact); geometry ~1MB
  assertProfile(path.join(ROOT, 'public/assets/agents/SHADDAI.glb'), 1_600_000);
  assertProfile(path.join(ROOT, 'public/assets/agents/TURTLE.glb'), 1_800_000);
});
test('townsfolk NPC bodies ship meshopt+quantization+webp under caps', () => {
  for (const n of ['warrior', 'mage', 'scout', 'engineer', 'explorer', 'gabi', 'gaeli'])
    assertProfile(path.join(ROOT, 'public/assets/npcs', n + '.glb'), 1_200_000);
});
test('council body total stays under 16 MB (was 26.39 MB pre-compression)', () => {
  const total = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON']
    .reduce((s, c) => s + fs.statSync(path.join(ROOT, 'public/assets/agents', c + '.glb')).size, 0);
  assert.ok(total <= 16_000_000, 'council total ' + total);
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
