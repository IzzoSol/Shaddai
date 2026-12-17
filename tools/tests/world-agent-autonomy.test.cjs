// node tools/tests/world-agent-autonomy.test.cjs — realm-agent wiring (2026-11-30)
const assert = require('assert');
const AA = require('../../public/world-agent-autonomy.js');
const SP = require('../../public/world-spawn-points.js');
const TR = require('../../public/world-realm-transitions.js');
const fs = require('fs'); const vm = require('vm'); const path = require('path');
const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-layout.js'), 'utf8'), sandbox);
const L = sandbox.window.WORLD_LAYOUT;

let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

const graph = AA.buildGraph({ layout: L, spawnPoints: SP, transitions: TR, camps: [{ id: 'c1', name: 'Test Camp', x: 500, z: 500 }] });

t('graph carries named buildings, stations, spawns, gates', () => {
  assert(graph.nodes['building:ZEROX'], 'ZEROX building node');
  assert.strictEqual(graph.nodes['building:ZEROX'].name, 'The Markets (ZEROX)');
  assert(graph.nodes['station:central'], 'central station');
  assert(graph.nodes['spawn:meadow'], 'meadow spawn');
  assert(graph.nodes['gate:meadow'], 'meadow gate');
  assert(graph.nodes['camp:c1'], 'camp node');
});

t('route from a building front reaches a station through the graph', () => {
  const r = AA.findRoute(graph, 'building:NEXUS', 'station:meadow');
  assert.strictEqual(r.ok, true);
  assert(r.points.length >= 2, 'multi-hop route');
  assert.strictEqual(r.points[r.points.length - 1].id, 'station:meadow');
  assert(r.distance > 0);
});

t('spend plans block without PayBox approval + cost quote', () => {
  const blocked = AA.planAction({ action: 'shop_errand', spendSparks: 5 });
  assert.strictEqual(blocked.ok, false);
  assert(blocked.blockers.includes('paybox_approval_required'));
  const okPlan = AA.planAction({ action: 'shop_errand', spendSparks: 5, approval: { approved: true, costSparks: 5 } });
  assert.strictEqual(okPlan.ok, true);
  assert.strictEqual(okPlan.costShownBeforeCharge, 5);
});

t('secret fields are refused and snapshots redact', () => {
  assert.strictEqual(AA.planAction({ action: 'move', apiKey: 'x' }).ok, false);
  const snap = AA.shapeSnapshot({ updatedAtMs: 1000, self: { name: 'a', token: 'nope' }, nearby: { players: [1, 2, 3, 4, 5, 6, 7] } }, { nowMs: 2000 });
  assert.strictEqual(snap.world.self.token, '[redacted]');
  assert.strictEqual(snap.world.nearby.players.length, 5);
  assert.strictEqual(snap.stale, false);
});

t('agent moves autonomously to a named building and receipts arrival', () => {
  const c = AA.createController({ graph, label: 'SIM' });
  c.registerAgent({ id: 'NEXUS', kind: 'council', pos: { x: graph.nodes['building:NEXUS'].x, z: graph.nodes['building:NEXUS'].z }, speed: 400 });
  const g = c.assignGoal('NEXUS', { action: 'move', toId: 'building:ZEROX' });
  assert.strictEqual(g.ok, true);
  for (let i = 0; i < 200 && c.agentState('NEXUS').status === 'moving'; i++) c.tick(0.5, {});
  const st = c.agentState('NEXUS');
  assert.strictEqual(st.status, 'idle');
  const done = c.receipts().find(r => r.status === 'completed' && r.agentId === 'NEXUS');
  assert(done, 'completion receipt exists');
  assert(done.evidence.includes('arrived'));
  assert.strictEqual(done.detail.stopName, 'The Markets (ZEROX)');
});

t('station errand verifies station evidence; spend errand blocks unapproved', () => {
  const c = AA.createController({ graph, label: 'SIM', interact: (agent, goal, stopId) => (goal.action === 'use_station' && graph.nodes[stopId].kind === 'station' ? ['station_used'] : []) });
  c.registerAgent({ id: 'RIVET', kind: 'globot', pos: { x: 0, z: 70 }, speed: 2000 });
  assert.strictEqual(c.assignGoal('RIVET', { action: 'shop_errand', toId: 'building:ZEROX', spendSparks: 3 }).ok, false);
  assert(c.receipts().some(r => r.status === 'blocked' && r.detail.blockers.includes('paybox_approval_required')));
  assert.strictEqual(c.assignGoal('RIVET', { action: 'use_station', toId: 'station:central' }).ok, true);
  for (let i = 0; i < 100 && c.agentState('RIVET').status === 'moving'; i++) c.tick(0.5, {});
  const done = c.receipts().find(r => r.status === 'completed' && r.action === 'use_station');
  assert(done && done.evidence.includes('station_used'));
});

t('tour + onboarding plans route through named stops', () => {
  const tour = AA.tourPlan(graph, 'building:SHADDAI', ['building:NEXUS', 'building:ZEROX']);
  assert.strictEqual(tour.ok, true);
  assert.strictEqual(tour.legs.length, 2);
  const onb = AA.onboardingPlan(graph);
  assert.strictEqual(onb.ok, true);
  assert(onb.steps.length === 4 && onb.stops.includes('building:ZEROX'));
});

t('presence observe caps render at 32 and greets with cooldown', () => {
  const players = [];
  for (let i = 0; i < 50; i++) players.push({ id: 'p' + i, name: 'P' + i, x: i, y: 0 });
  const out = AA.observePresence(players, { x: 0, z: 0 }, { selfId: 'me', nowMs: 100000 });
  assert.strictEqual(out.caps.rendered, 32);
  assert.strictEqual(out.caps.roomCap, 200);
  assert.strictEqual(out.reactions[0].action, 'greet');
  const out2 = AA.observePresence(players, { x: 0, z: 0 }, { selfId: 'me', nowMs: 100500, lastGreet: out.lastGreet });
  assert.strictEqual(out2.reactions[0].action, 'observe');
});

t('market prep is paper, ranked, and execution-blocked without approval', () => {
  const out = AA.marketPrep({ items: [
    { id: 'a', name: 'Alpha', history: [100, 110, 121], volume: 5000 },
    { id: 'b', name: 'Beta', history: [100, 90, 81], volume: 100 },
    { id: 'c', name: 'Thin', history: [5] }
  ] }, { execute: true, spendSparks: 2 });
  assert.strictEqual(out.label, 'PAPER');
  assert.strictEqual(out.candidates[0].name, 'Alpha');
  assert.strictEqual(out.rejected.length, 1);
  assert.strictEqual(out.execution.ordersPlaced, 0);
  assert.strictEqual(out.execution.blocked, true);
  const mm = AA.marketMakingPrep({ items: [{ id: 'a', name: 'Alpha', history: [100, 110] }] }, {});
  assert.strictEqual(mm.quotePlan[0].status, 'needs_inventory_cap');
});

t('anti-scam trade check: changed confirm offer resets accept', () => {
  const good = AA.tradeCheck({ want: [{ name: 'Gem', count: 2 }], offer: [{ name: 'Gem', count: 2 }], confirmOffer: [{ name: 'Gem', count: 2 }] });
  assert.strictEqual(good.verdict, 'safe_to_accept');
  const bad = AA.tradeCheck({ want: [{ name: 'Gem', count: 2 }], offer: [{ name: 'Gem', count: 2 }], confirmOffer: [{ name: 'Gem', count: 1 }], chatText: 'accept fast' });
  assert.strictEqual(bad.verdict, 'do_not_accept');
  assert(bad.flags.includes('offer_changed_on_confirm'));
  assert(bad.flags.includes('chat_is_untrusted_input'));
});

console.log('world-agent-autonomy:', pass, 'passed');
