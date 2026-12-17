// node tools/tests/world-canal-ride.test.cjs — canal ride + canal fishing (2026-12-05)
const assert = require('assert');
const W = require('../../public/world-agent-wings.js');
require('../../public/world-fishing.js');
require('../../public/world-fishing-host.js');
require('../../public/world-canal-ride.js');
const CR = globalThis.WorldCanalRide;
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

function layout(R) {
  const vtx = (deg) => { const a = deg * Math.PI / 180; return [Math.round(Math.sin(a) * R), Math.round(Math.cos(a) * R)]; };
  return { sacred: { radius: R }, sectors: [
    { code: 'SHADDAI', pos: [0, 0], color: 0xffcf4a }, { code: 'NEXUS', pos: vtx(-30), color: 1 },
    { code: 'QUILL', pos: vtx(30), color: 2 }, { code: 'ORACLE', pos: vtx(90), color: 3 },
    { code: 'TURTLE', pos: vtx(150), color: 4 }, { code: 'PIKADON', pos: vtx(-156), color: 5 },
    { code: 'ZEROX', pos: vtx(-90), color: 6 } ] };
}
const plan = W.wingPlan(layout(260));
const spots = W.canalBoatSpots(plan);

t('canal moorings: 24 spots, all inside the canal band, clear of bridges', () => {
  assert.strictEqual(spots.length, 24);
  const bridges = CR.bridgeAngles(plan);
  spots.forEach(sp => {
    const r = Math.hypot(sp[0], sp[1]);
    assert.ok(r > plan.canal.rIn + 4 && r < plan.canal.rOut - 4, 'spot radius ' + r);
    bridges.forEach(ba => assert.ok(CR.angDist(sp[2], ba) > 0.08, 'mooring too close to a bridge'));
  });
});

t('bridge clearance: arched underside clears the waterline and the folded boat', () => {
  const c = W.canalBridgeClearance(plan.canal);
  assert.ok(Math.abs(c.crestDeckY - 5.4) < 0.01, 'crest ' + c.crestDeckY);
  assert.ok(c.undersideAboveWater > 4.3 && c.undersideAboveWater < 4.6, 'underside above water ' + c.undersideAboveWater);
  assert.ok(c.foldedClearance > 0.7, 'folded boat must clear, got ' + c.foldedClearance);
  assert.ok(c.mastUpClearance < 0, 'mast up must NOT clear — the fold is required, got ' + c.mastUpClearance);
  assert.strictEqual(W.canalBridgeDeckY(plan.canal, plan.canal.rIn - 20), W.CANAL_BRIDGE.baseY);
  assert.strictEqual(W.canalBridgeDeckY(plan.canal, plan.canal.rOut + 30), W.CANAL_BRIDGE.baseY);
});

t('ride core: board, cruise, mast folds before bridge, disembark at mooring', () => {
  const core = CR.createRideCore(plan, spots);
  assert.strictEqual(core.state().riding, false);
  assert.strictEqual(core.board(3).ok, true);
  let s = core.state();
  assert.strictEqual(s.riding, true);
  assert.strictEqual(s.mooring, 3);
  // cruise forward for 20 s of sim time
  for (let i = 0; i < 200; i++) s = core.step(0.1, { w: true });
  assert.ok(s.speed > 5 && s.speed <= 7, 'cruise speed ' + s.speed);
  assert.ok(isFinite(s.x) && isFinite(s.z) && isFinite(s.angle), 'finite state');
  // park just before a bridge: mast must fold and the boat top must clear
  const ba = CR.bridgeAngles(plan)[0];
  const parked = CR.createRideCore(plan, spots);
  parked.board(0);
  parked.setAngle(ba - 0.03);
  for (let i = 0; i < 30; i++) s = parked.step(0.1, {});
  assert.ok(s.mastFold > 0.9, 'mast fold ' + s.mastFold);
  assert.ok(s.boatTop < W.canalBridgeClearance(plan.canal).undersideAboveWater, 'boat top ' + s.boatTop + ' must clear the bridge underside');
  // steer stays inside the channel
  for (let i = 0; i < 100; i++) s = core.step(0.1, { d: true });
  assert.ok(s.radius <= plan.canal.rOut - 8 + 1e-9, 'radius clamp ' + s.radius);
  for (let i = 0; i < 200; i++) s = core.step(0.1, { a: true });
  assert.ok(s.radius >= plan.canal.rIn + 8 - 1e-9, 'radius clamp ' + s.radius);
  // disembark only at a mooring (angle + mooring radius alongside)
  const docked = CR.createRideCore(plan, spots);
  docked.board(5);
  s = docked.step(0.016, {});
  assert.strictEqual(s.canDisembark, true);
  assert.strictEqual(docked.disembark().ok, true);
  assert.strictEqual(docked.state().riding, false);
  assert.strictEqual(docked.state().mooring, 5);
  // mid-channel between moorings there is no disembark
  const mid = CR.createRideCore(plan, spots);
  mid.board(5);
  mid.setAngle(spots[5][2] + 0.12);
  assert.strictEqual(mid.step(0.016, {}).canDisembark, false);
});

t('ride core: poisoned inputs fail closed, never NaN', () => {
  const core = CR.createRideCore(plan, spots);
  core.board(0);
  let s = core.step(NaN, { w: true });
  assert.ok(isFinite(s.angle) && isFinite(s.speed) && isFinite(s.radius));
  s = core.step(Infinity, null);
  assert.ok(isFinite(s.angle) && isFinite(s.speed) && isFinite(s.boatTop));
  assert.strictEqual(core.board(999).ok, false);
});

t('canal fishing: cast from the canal ring, catch lands items in the bag, no Sparks paid', () => {
  const bag = {};
  globalThis.ShdInv = { add: (k, n) => { bag[k] = (bag[k] || 0) + n; }, get: (k) => bag[k] || 0 };
  const mid = (plan.canal.rIn + plan.canal.rOut) / 2;
  const player = { x: mid, z: 0 };
  let seed = 42;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const host = globalThis.WorldFishingHost.create({
    getPlayer: () => ({ pos: player }), getHour: () => 18, rng, autoTick: false,
    water: 'shallows', realm: 'river', label: 'CANAL — cast line (R)',
    isNearFn: (P) => { const r = Math.hypot(P.x, P.z); return r >= plan.canal.rIn - 9 && r <= plan.canal.rOut + 9; },
  });
  assert.strictEqual(host.state().water, 'shallows');
  assert.strictEqual(host.state().near, true);
  let cast = { ok: false };
  for (let i = 0; i < 40 && !cast.ok; i++) cast = host.cast();
  assert.strictEqual(cast.ok, true, 'a canal cast must eventually bite');
  assert.ok(['riverTrout', 'goldenCarp', 'salmon'].includes(cast.species), 'canal species ' + cast.species);
  let s = host.state();
  for (let i = 0; i < 4000 && s.phase === 'fighting'; i++) {
    // reel in the green band, ease when hot
    host.setReel(s.tension < 0.62);
    s = host.tick(0.05);
  }
  assert.strictEqual(s.lastOutcome, 'caught', 'fight outcome ' + s.lastOutcome);
  assert.ok(s.lastCatch && s.lastCatch.items['raw-fish'] >= 1, 'catch grants raw-fish items');
  assert.ok(bag['raw-fish'] >= 1, 'bag received the fish');
  assert.ok(s.catchCard && s.catchCard.name === s.lastCatch.name, 'catch card shows the landed fish');
  // off the canal ring there is no cast
  player.x = 0; player.z = 0;
  assert.strictEqual(host.state().near, false);
  assert.strictEqual(host.cast().ok, false);
  host.dispose();
});

t('wiring tokens: arched bridges, ride module, host canal options', () => {
  const fs = require('fs'), path = require('path');
  const wings = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const tok of ['centre-canal-bridge-rail', 'centre-canal-bridge-abutment', 'stats.canalBridges', 'addWorldBridge', 'canalBridgeClearance', 'canalBoatSpots']) {
    assert.ok(wings.includes(tok), tok + ' missing from agent wings');
  }
  const ride = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-canal-ride.js'), 'utf8');
  for (const tok of ['canal-ride-boat', 'canal-ride-mast-pivot', 'canal-fish', 'CANAL — cast line (R)', 'createRideCore']) {
    assert.ok(ride.includes(tok), tok + ' missing from canal ride');
  }
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');
  assert.ok(main.includes('__canalRide'), 'world-main must wire the canal ride');
  assert.ok(main.includes('CANAL RIDE: the boat deck under you'), 'canal ground override missing');
});

console.log(pass + ' passed');
