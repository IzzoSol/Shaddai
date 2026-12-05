const assert = require('assert');
const V = require('../../public/world-village-npcs.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

/* fake meadow village: 8 homes on a spiral, doors via spawn */
const U = 7 / 1.8;
const homes = [];
for (let i = 0; i < 8; i++) {
  const a = i * 2.399, d = 26 * U * Math.sqrt((i + 0.6) / 8);
  const x = 1000 + Math.cos(a) * d, z = 2000 + Math.sin(a) * d;
  homes.push({ id: 'home:earth-burrow@' + i, type: 'earth-burrow', x, z, yaw: a, spawn: { x: x + Math.sin(a) * 9 * U, z: z + Math.cos(a) * 9 * U } });
}
/* a second, far village (arctic) to prove clustering */
for (let i = 0; i < 3; i++) homes.push({ id: 'home:arctic-dome@' + i, type: 'arctic-dome', x: -5000 + i * 40, z: -6000, yaw: 0, spawn: { x: -5000 + i * 40, z: -6000 + 9 * U } });

const villages = V.clusterVillages(homes);
ok(villages.length === 2, 'homes cluster into 2 villages');
ok(villages.some(v => v.homes.length === 8) && villages.some(v => v.homes.length === 3), 'cluster sizes 8 and 3');

const sim = V.createSim(homes, { seed: 42 });
const byRole = {};
sim.residents.forEach(r => { byRole[r.role] = (byRole[r.role] || 0) + 1; });
ok(byRole.shopkeeper === 2, 'one shopkeeper per village');
ok(byRole.worker === 2 && byRole.gardener === 2, 'one worker + one gardener per village');
ok(byRole.villager === 7, 'villagers capped per village (4 + 3)');
ok(sim.residents.every(r => V.ROLES[r.role] && r.label === V.ROLES[r.role].label), 'every resident carries a plain role label');
ok(Object.values(V.ROLES).every(r => r.kind === 'scrap' || r.kind === 'lanky'), 'resident bodies are walking glow-bot kinds only');

/* deterministic: same seed, same walk */
const sim2 = V.createSim(homes, { seed: 42 });
for (let i = 0; i < 600; i++) { sim.update(0.1, 0.5); sim2.update(0.1, 0.5); }
ok(sim.residents.every((r, i) => Math.abs(r.x - sim2.residents[i].x) < 1e-9 && Math.abs(r.z - sim2.residents[i].z) < 1e-9), 'sim is deterministic for a fixed seed');

/* residents stay near their village and keep living (states change) */
const seen = new Set();
for (let i = 0; i < 1200; i++) { sim.update(0.1, 0.5); sim.residents.forEach(r => seen.add(r.state)); }
ok(seen.has('stroll') && seen.has('work') && seen.has('dwell'), 'residents cycle stroll/work/dwell by day');
ok(sim.residents.every(r => {
  const v = sim.villages.find(x => x.id === r.village);
  return Math.hypot(r.x - v.cx, r.z - v.cz) < 90 * U;
}), 'residents stay inside their village bounds');

/* shopkeeper holds the stall */
const sk = sim.residents.find(r => r.role === 'shopkeeper');
const v0 = sim.villages.find(x => x.id === sk.village);
ok(Math.hypot(sk.x - v0.stall.x, sk.z - v0.stall.z) < 3 * U, 'shopkeeper stays at the stall');

/* night: villagers settle toward their doors */
for (let i = 0; i < 1800; i++) sim.update(0.1, 0.0);
const settled = sim.residents.filter(r => r.role === 'villager').every(r => {
  const d = V.doorOf(r.home);
  return Math.hypot(r.x - d.x, r.z - d.z) < 25 * U;
});
ok(settled, 'at night villagers settle near their home doors');
ok(sim.nightOf(0.0) > 0.9 && sim.nightOf(0.5) === 0, 'night factor: midnight dark, noon zero');

console.log('world-village-npcs: ' + n + ' passed');
