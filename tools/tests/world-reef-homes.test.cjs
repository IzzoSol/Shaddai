/* world-reef-homes.test.cjs — reef home deed wiring (2026-11-28): backend lot validation for reef stations,
 * client lot merge, and the world-main reef lot registration shape. Run: node tools/tests/world-reef-homes.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
const deeds = require(path.join(__dirname, '../../backend/home-deed-routes.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

t('town lots still validate exactly 0..1 per station', () => {
  assert.ok(deeds.validHomeId('home:ocean:0'));
  assert.ok(deeds.validHomeId('home:ocean:1'));
  assert.ok(!deeds.validHomeId('home:ocean:2'), 'town lot 2 must stay invalid (no phantom homes)');
});

t('reef lots validate 0..7 for reef-a and reef-b only', () => {
  for (let i = 0; i < 8; i++) {
    assert.ok(deeds.validHomeId('home:reef-a:' + i), 'reef-a:' + i);
    assert.ok(deeds.validHomeId('home:reef-b:' + i), 'reef-b:' + i);
  }
  assert.ok(!deeds.validHomeId('home:reef-a:8'));
  assert.ok(!deeds.validHomeId('home:reef-c:2'), 'non-reef stations stay capped at town lots');
  assert.ok(!deeds.validHomeId('home:reef:2'));
});

t('malformed ids stay invalid', () => {
  assert.ok(!deeds.validHomeId(''));
  assert.ok(!deeds.validHomeId('home:reef-a'));
  assert.ok(!deeds.validHomeId('reef-a:0'));
  assert.ok(!deeds.validHomeId('home:REEF-A:0'));
});

t('client deed near() merges reef lots with town lots', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-home-deeds.js'), 'utf8');
  assert.ok(src.includes('__reefHomeLots'), 'deeds client reads __reefHomeLots');
  assert.ok(src.includes('__homeLots'), 'deeds client still reads __homeLots');
});

t('world-main registers reef lots for both cities with rotated door points', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(src.includes("_reefLots(_sites[0], YAW_A, 'reef-a', _sp)"), 'reef-a lots registered');
  assert.ok(src.includes("_reefLots(tA, YAW_B, 'reef-b', tSp)"), 'reef-b lots registered');
  assert.ok(src.includes('_rotAbout({ x: bx + tx * 11.5 * V4_U'), 'door points rotated into world coords');
  assert.ok(src.includes("realm: 'reef'"), 'lots carry reef realm label');
});

t('twin city gets doors and home/shop interiors like Reef A', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(src.includes("'twin-door-'"), 'twin doors placed');
  assert.ok(src.includes("'twin-int-'"), 'twin interiors placed');
  assert.ok(src.includes("'reef-int-home.glb', -22"), 'twin home interior in row');
});

t('reef shell detail wired for both cities (2026-12-05 building-detail pass)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(src.includes('_reefShellDetail(scene, m, it[0], ox, oz, a)'), 'Reef A shells detailed after seating');
  assert.ok(src.includes("_reefShellDetail(pivB, m, file, x, z, ry || 0)"), 'twin shells detailed');
  assert.ok(src.includes("'/world-reef-shell-detail.js?v=20261205a'"), 'shell detail module loaded');
  const mod = fs.readFileSync(path.join(__dirname, '../../public/world-reef-shell-detail.js'), 'utf8');
  assert.ok(mod.includes("'reef-base-collar'") && mod.includes("'reef-wall-ribs'") && mod.includes("'reef-threshold'"), 'collar, ribs and threshold pieces present');
  assert.ok(mod.includes("file === 'reef-shop.glb' ? 2.6 : 11.5"), 'threshold seated at the door edge per shell type');
  assert.ok(mod.includes('Box3().setFromObject(m)'), 'detail measured from the real shell bbox');
});

t('reef lot ids are unique across both cities (16 lots)', () => {
  const ids = new Set();
  ['reef-a', 'reef-b'].forEach((s) => { for (let si = 0; si < 4; si++) for (let hi = 0; hi < 2; hi++) ids.add('home:' + s + ':' + (si * 2 + hi)); });
  assert.strictEqual(ids.size, 16);
  ids.forEach((id) => assert.ok(deeds.validHomeId(id), id + ' validates'));
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
