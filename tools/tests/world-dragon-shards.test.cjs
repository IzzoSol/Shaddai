/* world-dragon-shards.test.cjs — shard tracker regressions (2026-11-27):
 *  1. award() counts only current dragons (stale ids in localStorage must not inflate the tally past the total)
 *  2. attach() called twice must not stack a second tracker box / interval
 *  3. the darkforest dragon awards the Blight Shard
 * Run: node tools/tests/world-dragon-shards.test.cjs */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
let pass = 0, fail = 0; function test(n, f) { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n   ' + e.message); } }

function loadShards(store, opts) {
  opts = opts || {};
  const appended = [], toasts = [], spawns = [];
  const sandbox = {
    console, setInterval: () => 0, setTimeout: () => 0, Date, JSON, Math,
    location: { search: '' },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: {
      createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, innerHTML: '' }),
      body: { appendChild: el => appended.push(el) },
    },
    __toast: m => toasts.push(m),
    __w3dDebug: { playerPos: opts.playerPos || null },
  };
  if (opts.mobs) sandbox.__mobs = { spawnPickup: (item, x, z, o) => { spawns.push({ item, x, z, opts: o }); return { item }; } };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-dragon-shards.js'), 'utf8'), sandbox);
  return { api: sandbox.WorldDragonShards, appended, toasts, spawns };
}
const dragonsApi = { dragons: [
  { id: 'darkvault', name: 'Blight Dragon of Darkvault Station', element: 'blight', state: 'sleep', f: { x: 0, z: 0 } },
  { id: 'arctic', name: 'Frost Dragon of Arctic Outpost Station', element: 'ice', state: 'sleep', f: { x: 9, z: 9 } },
] };

test('attach twice appends one tracker box', () => {
  const { api, appended } = loadShards({});
  api.attach(dragonsApi); api.attach(dragonsApi);
  assert.strictEqual(appended.length, 1);
});
test('award counts only current dragons, never past the total', () => {
  const store = { w3d_dragon_shards: JSON.stringify({ 'retired-dragon': { shard: 'Old Shard', at: 1 } }) };
  const { api } = loadShards(store); let toast = '';
  api.attach(dragonsApi);
  // capture the toast through the sandbox root the module closed over
  api.award({ id: 'arctic', name: 'Frost Dragon of Arctic Outpost Station', element: 'ice' });
  const L = api.list(); assert.strictEqual(L.filter(m => m.have).length, 1); assert.strictEqual(L.length, 2);
  assert.strictEqual(api.owned()['arctic'].shard, 'Frost Shard');
});
test('darkforest dragon awards the Blight Shard', () => {
  const { api } = loadShards({});
  api.attach(dragonsApi);
  api.award({ id: 'darkvault', name: 'Blight Dragon of Darkvault Station', element: 'blight' });
  assert.strictEqual(api.owned()['darkvault'].shard, 'Blight Shard');
  assert.strictEqual(api.SHARD.blight, 'Blight Shard');
});
test('award is idempotent per dragon', () => {
  const { api } = loadShards({});
  api.attach(dragonsApi);
  api.award({ id: 'arctic', element: 'ice' }); const at = api.owned()['arctic'].at;
  api.award({ id: 'arctic', element: 'ice' });
  assert.strictEqual(api.owned()['arctic'].at, at);
});
test('lane03R: award drops the shard physically; ownership lands only on pickup', () => {
  const { api, spawns, toasts } = loadShards({}, { mobs: true });
  api.attach(dragonsApi);
  api.award({ id: 'arctic', name: 'Frost Dragon of Arctic Outpost Station', element: 'ice', pos: { x: 100, z: 200 } });
  assert.strictEqual(spawns.length, 1, 'one physical drop spawned');
  assert.strictEqual(spawns[0].item, 'dragon-shard:arctic');
  assert.strictEqual(spawns[0].opts.label, 'Frost Shard', 'existing shard name labels the drop');
  assert.strictEqual(spawns[0].opts.source, 'dragon-shard');
  assert.strictEqual(spawns[0].x, 100); assert.strictEqual(spawns[0].z, 200);
  assert(!api.owned()['arctic'], 'not owned before pickup');
  assert.strictEqual(api.pending().join(','), 'arctic');
  assert(toasts.some(t => /claim the Frost Shard/.test(t)), 'defeat toast points at the drop: ' + JSON.stringify(toasts));
  const r = spawns[0].opts.onGrant();
  assert.strictEqual(r.ok, true); assert.strictEqual(r.msg, 'Frost Shard');
  assert.strictEqual(api.owned()['arctic'].shard, 'Frost Shard', 'pickup grants ownership');
  assert.strictEqual(api.pending().length, 0);
  assert(toasts.some(t => /you obtained the Frost Shard \(1\/2\)/.test(t)), 'grant toast keeps the tally: ' + JSON.stringify(toasts));
});
test('lane03R: a second award while the drop waits spawns no second drop', () => {
  const { api, spawns } = loadShards({}, { mobs: true });
  api.attach(dragonsApi);
  api.award({ id: 'arctic', element: 'ice', pos: { x: 0, z: 0 } });
  api.award({ id: 'arctic', element: 'ice', pos: { x: 0, z: 0 } });
  assert.strictEqual(spawns.length, 1);
});
test('lane03R: without the pickup system the award falls back to the instant grant', () => {
  const { api } = loadShards({});
  api.attach(dragonsApi);
  api.award({ id: 'arctic', element: 'ice', pos: { x: 0, z: 0 } });
  assert.strictEqual(api.owned()['arctic'].shard, 'Frost Shard');
});
test('lane03R: attach re-drops a shard left unclaimed by a defeated dragon', () => {
  const beaten = { dragons: [
    { id: 'arctic', name: 'Frost Dragon of Arctic Outpost Station', element: 'ice', state: 'peaceful', defeated: true, f: { x: 50, z: 60 } },
    { id: 'darkvault', name: 'Blight Dragon of Darkvault Station', element: 'blight', state: 'sleep', f: { x: 0, z: 0 } },
  ] };
  const { api, spawns } = loadShards({}, { mobs: true });
  api.attach(beaten);
  assert.strictEqual(spawns.length, 1, 'unclaimed shard re-dropped at attach');
  assert.strictEqual(spawns[0].x, 50); assert.strictEqual(spawns[0].z, 60);
  assert(!api.owned()['arctic'], 'still unclaimed until pickup');
});
test('lane03R: an already-owned shard never drops again', () => {
  const beaten = { dragons: [{ id: 'arctic', name: 'Frost Dragon of Arctic Outpost Station', element: 'ice', state: 'peaceful', defeated: true, f: { x: 50, z: 60 } }] };
  const store = { w3d_dragon_shards: JSON.stringify({ arctic: { shard: 'Frost Shard', at: 1 } }) };
  const { api, spawns } = loadShards(store, { mobs: true });
  api.attach(beaten);
  assert.strictEqual(spawns.length, 0);
});
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
