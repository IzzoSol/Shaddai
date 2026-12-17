'use strict';
/** world-forged-agents.test.cjs — forged agents in-world presence (real three, flat height stub). */
const path = require('path'); const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const THREE = require('./_three.cjs');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'world-forged-agents.js'), 'utf8'), { window, Math, console }, { filename: 'world-forged-agents.js' });
const F = window.WorldForgedAgents;
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); } }

test('normalizeAgents dedupes, caps, drops nameless', () => {
  const raw = [{ id: 1, name: 'Nova', color: '#ff2bd6' }, { id: 1, name: 'Dupe' }, { name: '' }, { id: 2, name: 'Kite', pixel: { color: 0x00e5a0 } }, null, 'junk'];
  const out = F.normalizeAgents(raw);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].color, 0xff2bd6);
  assert.strictEqual(F.normalizeAgents('nope').length, 0);
  const many = Array.from({ length: 30 }, (_, i) => ({ id: i, name: 'A' + i }));
  assert.strictEqual(F.normalizeAgents(many).length, F.MAX_AGENTS);
});

let api; const scene = new THREE.Scene();
test('creates presence with fallback bodies', () => {
  api = F.create({ THREE, scene, heightAt: () => 5, getAgents: () => [{ id: 'a1', name: 'Nova', color: '#7a3dff' }, { id: 'a2', name: 'Kite' }] });
  assert.ok(api && api.group.parent === scene);
  assert.strictEqual(api.stats().agents, 2);
  assert.strictEqual(api.group.children.length, 2);
});
test('targets feed is friendly (lock-on fails closed on friendlies)', () => {
  const t = api.targets();
  assert.strictEqual(t.length, 2);
  t.forEach(x => { assert.strictEqual(x.friendly, true); assert.strictEqual(x.enemy, false); assert.ok(isFinite(x.x) && isFinite(x.z) && x.hp > 0); });
});
test('wander stays finite and near home under bad dt', () => {
  api.update(NaN); api.update(-3); api.update(Infinity);
  for (let i = 0; i < 600; i++) api.update(0.1);
  api._agents().forEach(a => {
    assert.ok(isFinite(a.x) && isFinite(a.z));
    assert.ok(Math.hypot(a.x - a.home.x, a.z - a.home.z) < 40, 'near home');
  });
});
test('refresh adds/removes to match dashboard list', () => {
  const s2 = new THREE.Scene(); let list = [{ id: 'x', name: 'Solo' }];
  const a2 = F.create({ THREE, scene: s2, heightAt: () => 0, getAgents: () => list });
  assert.strictEqual(a2.stats().agents, 1);
  list = [{ id: 'x', name: 'Solo' }, { id: 'y', name: 'Duo' }];
  a2.refresh(); assert.strictEqual(a2.stats().agents, 2);
  list = []; a2.refresh(); assert.strictEqual(a2.stats().agents, 0);
  a2.dispose(); assert.strictEqual(a2.group.parent, null);
});
test('body pick honored: slots, archetype, orb colours, codename', () => {
  const out = F.normalizeAgents([
    { id: 's1', codename: 'Slots', slots: { body: 'android' }, archetype: 'scout' },
    { id: 's2', name: 'Vault', archetype: 'high-roller' },
    { id: 's3', name: 'Orb', look: { bodyType: 'full', orb: { c1: '#ff2bd6', c2: '#00b4ff' } }, body: 'full-body' },
    { id: 's4', name: 'Direct', model: 'lanky' }
  ]);
  assert.strictEqual(out[0].kind, 'analyst');
  assert.strictEqual(out[0].name, 'Slots');
  assert.strictEqual(out[1].kind, 'casino');
  assert.strictEqual(out[2].color, 0xff2bd6);
  assert.strictEqual(out[2].color2, 0x00b4ff);
  assert.strictEqual(out[2].bodyType, 'full');
  assert.strictEqual(out[3].kind, 'lanky');
});
test('facing eases (bounded yaw step) and alert stance stays friendly', () => {
  const s3 = new THREE.Scene();
  let threats = [];
  const a3 = F.create({ THREE, scene: s3, heightAt: () => 0, getAgents: () => [{ id: 'g1', name: 'Guard' }], getThreats: () => threats });
  const ag = a3._agents()[0];
  ag.yaw = 0; ag.tx = ag.x - 20; ag.tz = ag.z; // target directly behind
  a3.update(0.05);
  assert.ok(Math.abs(ag.yaw) <= 3.2 * 0.05 + 1e-9, 'yaw step bounded: ' + ag.yaw);
  threats = [{ x: ag.x + 10, z: ag.z }];
  a3.update(0.05);
  assert.strictEqual(ag.stance, 'alert');
  const t = a3.targets()[0];
  assert.strictEqual(t.friendly, true); assert.strictEqual(t.enemy, false);
  assert.strictEqual(t.stance, 'alert');
  threats = []; a3.update(0.05);
  assert.strictEqual(ag.stance, 'idle');
});
test('missing deps return null', () => { assert.strictEqual(F.create({}), null); });
console.log(`\nworld-forged-agents: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
