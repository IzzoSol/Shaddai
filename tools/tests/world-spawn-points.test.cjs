// node tools/tests/world-spawn-points.test.cjs — safe spawn resolver + survival respawn integration
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const SP = require('../../public/world-spawn-points.js');
const U = SP.U;
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

t('resolve grounds Y and faces the target', () => {
  const r = SP.resolve({ x: 0, z: 0, face: { x: 0, z: 10 * U } }, { heightAt: () => 7, camps: [] });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.y, 7.1);
  assert.strictEqual(r.groundY, 7);
  assert.ok(Math.abs(r.yaw - 0) < 1e-9, 'faces +Z target');
});

t('resolve moves a blocked candidate clear of colliders', () => {
  const boxes = [{ x: 0, z: 0, hx: 2 * U, hz: 2 * U, rot: 0 }];
  const r = SP.resolve({ x: 0, z: 0, face: { x: 0, z: 20 * U } }, { heightAt: () => 0, boxes, camps: [] });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.clear, true);
  assert.ok(!SP.pointInBox(r.x, r.z, boxes[0]), 'outside the box');
  assert.ok(r.movedM > 0, 'moved off the blocked point');
});

t('resolve keeps spawns outside enemy-camp aggro range when a clear ring exists', () => {
  const camps = [{ x: 0, z: 0 }];
  const r = SP.resolve({ x: 40 * U, z: 0 }, { heightAt: () => 0, camps });
  assert.strictEqual(r.ok, true);
  assert.ok(r.campM >= SP.DEFAULT_MIN_CAMP_M, 'camp distance ' + r.campM);
});

t('resolve avoids a steep spawn slope', () => {
  const heightAt = (x) => Math.abs(x) < 2 * U ? x * 2 : 0;
  const r = SP.resolve({ x: 0, z: 0 }, { heightAt, camps: [] });
  assert.strictEqual(r.ok, true);
  assert.ok(r.slope <= SP.DEFAULT_MAX_SLOPE, 'slope ' + r.slope);
  assert.ok(r.movedM > 0, 'moved off the steep pocket');
});

t('floor/deck spawns keep their explicit Y instead of sampling terrain', () => {
  const r = SP.resolve({ x: 0, z: 0, y: 42, yMode: 'floor', face: { x: 0, z: U } }, { heightAt: () => -100, camps: [] });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.y, 42);
});

t('station and realm spawns sit on the city side of the station and face it', () => {
  const layout = { spawn: [0, 2, 70], stations: [{ id: 'meadow', name: 'Meadowfields Halt', realm: 'meadow', pos: [1000, 0] }] };
  const s = SP.spawnForRealm(layout, 'meadow', { heightAt: () => 3, camps: [] });
  assert.ok(s, 'meadow spawn exists');
  assert.ok(s.x < 1000, 'city side of the station');
  assert.ok(Math.abs(s.yaw - Math.PI / 2) < 1e-9, 'faces +X toward the station');
  const all = SP.realmSpawns(layout, { heightAt: () => 0, camps: [] });
  assert.deepStrictEqual(all.map(x => x.realm), ['grid', 'meadow']);
});

t('doorSpawn returns an inside point in the room and an outside point past the door wall', () => {
  const d = SP.doorSpawn({ x: 100, z: 200, yaw: 0, size: [12, 10, 5], y: 9 });
  assert.ok(d.inside.z < 200 + 5 * U, 'inside is before the +z wall');
  assert.ok(d.outside.z > 200 + 5 * U, 'outside is past the +z wall');
  assert.strictEqual(d.outside.y, 9);
  assert.strictEqual(d.outside.face.x, 100);
});

t('WorldSurvival respawn uses the resolver: blocked Bazaar point moves clear and grounds Y', () => {
  const store = {};
  const mk = () => ({ style: {}, appendChild() {}, firstChild: { style: {} }, set innerHTML(v) {}, set textContent(v) { this._t = v; } });
  const win = {
    WorldSpawnPoints: SP,
    __w3dDebug: { playerPos: { x: 500, y: 999, z: 500 }, terrainV4: { heightAt: () => 12 } },
    WORLD_LAYOUT: { stations: [{ id: 'bazaar', pos: [-100, 100] }] },
    WORLD_COLLIDES: (x, z) => Math.hypot(x + 100, z - 100) < 2 * U,
    __mobs: { camps: () => [{ x: -100 + 40 * U, z: 100 }] },
    __playerHP: 100
  };
  const ctx = { window: win, localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    document: { createElement: mk, body: { appendChild() {} }, getElementById: () => null }, setTimeout: (f) => { win.__later = f; }, console };
  win.window = win; vm.createContext(Object.assign(ctx, win, { window: win }));
  vm.runInContext(fs.readFileSync('public/world-survival.js', 'utf8'), Object.assign(ctx, {}));
  const WS = ctx.window.WorldSurvival || win.WorldSurvival; assert(WS, 'survival loaded');
  WS.respawn();
  const p = win.__w3dDebug.playerPos;
  assert.ok(!(p.x === -100 && p.z === 100), 'moved off the blocked Bazaar centre');
  assert.strictEqual(p.y, 12.1, 'grounded from terrain');
  assert.ok(Math.hypot(p.x - (-100 + 40 * U), p.z - 100) / U >= SP.DEFAULT_MIN_CAMP_M, 'outside camp aggro');
});

console.log(pass + ' passed');
