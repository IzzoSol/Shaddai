'use strict';
/**
 * tools/tests/realm-rig-grounding.test.cjs — realm character rig/grounding guard.
 * Checks the shipped rigged bodies carry the 24-joint skeleton plus idle/walk/run, and that
 * world-main's skinned bounds expand from the toe joint down to the sole (feet on the floor).
 * Run: node tools/tests/realm-rig-grounding.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
function glbJSON(file) {
  const b = fs.readFileSync(file); assert.strictEqual(b.toString('utf8', 0, 4), 'glTF', file + ' is a GLB');
  const len = b.readUInt32LE(12); return JSON.parse(b.toString('utf8', 20, 20 + len));
}
function rigFacts(file) {
  const j = glbJSON(file);
  const joints = (j.skins || []).reduce((n, s) => n + (s.joints || []).length, 0);
  const names = (j.animations || []).map((a) => String(a.name || '').toLowerCase());
  return { joints, names, animations: j.animations || [] };
}
function assertRig(file) {
  const f = rigFacts(file);
  assert.strictEqual(f.joints, 24, file + ' joints=' + f.joints);
  for (const clip of ['idle', 'walk', 'run']) assert.ok(f.names.includes(clip), file + ' missing ' + clip);
  for (const clip of ['idle', 'walk', 'run']) {
    const a = f.animations.find((x) => String(x.name || '').toLowerCase() === clip);
    assert.ok(a && (a.channels || []).length > 0, file + ' ' + clip + ' has no channels');
  }
}
const npcs = fs.readdirSync(path.join(ROOT, 'public/assets/npcs')).filter((n) => n.endsWith('.glb')).sort();
test('NPC bodies: every served GLB is 24-joint with idle/walk/run', () => {
  assert.ok(npcs.length >= 14, 'npc count ' + npcs.length);
  npcs.forEach((n) => assertRig(path.join(ROOT, 'public/assets/npcs', n)));
});
const agents = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON', 'VILLAIN'];
test('Council/agent bodies: shipped GLBs are 24-joint with idle/walk/run', () => {
  agents.forEach((code) => assertRig(path.join(ROOT, 'public/assets/agents', code + '.glb')));
});
const finals = fs.readdirSync(path.join(ROOT, 'public/assets/forge-models')).filter((n) => n.endsWith('-final.glb')).sort();
test('Forge final bodies: every -final GLB is 24-joint with idle/walk/run', () => {
  assert.ok(finals.length >= 8, 'final count ' + finals.length);
  finals.forEach((n) => assertRig(path.join(ROOT, 'public/assets/forge-models', n)));
});
test('world-main skinned bounds expand toe joint down to sole', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/world-main.js'), 'utf8');
  assert.ok(src.includes('toeY - (maxY - minY) * 0.022'), 'sole expansion missing');
  assert.ok(src.includes('/toe|foot/i.test(b.name'), 'toe/foot bone detection missing');
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
