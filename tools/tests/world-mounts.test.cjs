// world-mounts tests — stores, prices, loss + rebuy
const assert = require('assert'), store = {}; global.window = global; global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
require('../../public/world-mounts.js'); const M = global.WorldMounts;
let pass = 0; const t = (n, f) => { try { M._reset(); f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const wallet = b => { const w = { bal: b, spend: n => { if (w.bal < n) return false; w.bal -= n; return true; } }; return w; };
t('catalog counts; each realm store sells its own', () => { assert.strictEqual(M.CATALOG.filter(c => c.kind === 'mount').length, 13); assert.strictEqual(M.CATALOG.filter(c => c.kind === 'mount' && /^kart-/.test(c.id)).length, 5); assert.strictEqual(M.CATALOG.filter(c => c.kind === 'board').length, 10); assert(M.storesAt('arctic').some(c => c.id === 'mammoth') && !M.storesAt('arctic').some(c => ['bull', 'gorilla', 'hawk'].includes(c.id))); assert(M.storesAt('forge').some(c => c.id === 'bull')); });
t('the FLYING mount and the FLYING board cost more than their ground siblings', () => {
  const ground = M.CATALOG.filter(c => c.kind === 'mount' && !c.flying).map(c => c.price), fly = M.def('hawk').price; assert(fly > Math.max(...ground), 'hawk ' + fly + ' > ' + Math.max(...ground)); assert(M.def('board-foil').price > M.def('board-street').price);
});
t('buy only at a store that sells it, only once, only with enough Sparks', () => {
  const w = wallet(5000); assert.strictEqual(M.buy('mammoth', w.spend, 'forge').ok, false, 'wrong store'); assert.strictEqual(M.buy('mammoth', w.spend, 'arctic').ok, true); assert.strictEqual(w.bal, 5000 - 600);
  assert.strictEqual(M.buy('mammoth', w.spend, 'arctic').why, 'you already own it'); assert.strictEqual(M.buy('hawk', wallet(10).spend, 'harbor').ok, false);
});
t('you can LOSE a mount or board; the rebuy is a little cheaper; the record is gone until rebought', () => {
  const w = wallet(5000); M.buy('bull', w.spend, 'forge'); assert(M.has('bull')); assert(M.lose('bull', 'destroyed')); assert(!M.has('bull')); assert.strictEqual(M.summon('bull'), null);
  assert(M.replaceCost('bull') < M.def('bull').price); const quote = M.replaceCost('bull'), before = w.bal; M.buy('bull', w.spend, 'forge'); assert.strictEqual(before - w.bal, quote); assert.strictEqual(quote, Math.round(400 * 0.85));
});
t('damage destroys at 0 HP; summon returns the model, clips and saddle node for the rider', () => {
  M.buy('hawk', wallet(99999).spend, 'harbor'); const s = M.summon('hawk'); assert(s.flying && s.model === '/assets/mounts/hawk.glb' && s.clips.fly === 'fly' && s.saddle === 'saddle'); assert.strictEqual(M.damage('hawk', 60), 40); M.damage('hawk', 60); assert(!M.has('hawk'));
});
t('mount-point records (2026-11-28): measured seatLifts for the 4 rigged mounts, dragon bone socket, summon carries the record', () => {
  assert(Math.abs(M.mountPoint('bull').seatLift - 0.009) < 0.001 && M.mountPoint('bull').verified);
  assert(M.mountPoint('mammoth').seatLift < -0.45 && M.mountPoint('gorilla').seatLift < -0.09, 'mammoth/gorilla saddle nodes are buried below the run-clip back surface');
  assert(Math.abs(M.mountPoint('hawk').seatLift - 0.09) < 0.001);
  ['bull', 'mammoth', 'gorilla', 'hawk', 'dragon-rigged'].forEach(id => { const f = M.mountPoint(id).feet; assert(f && f.length === 2 && Math.abs(f[0][0] + f[1][0]) < 1e-9 && f[0][0] > 0.4, id + ' has mirrored registry feet'); });
  const d = M.mountPoint('dragon-rigged'); assert(d.socket.type === 'bone' && d.socket.bone === 'breast' && d.clearances[0].min === 0.20);
  M.CATALOG.forEach(c => assert(M.mountPoint(c.id), 'every catalog item has a mount-point record: ' + c.id));
  M.buy('mammoth', wallet(99999).spend, 'arctic'); assert.strictEqual(M.summon('mammoth').mountPoint.seatLift, M.mountPoint('mammoth').seatLift);
  assert.strictEqual(M.mountPoint('nope'), null);
});
console.log(pass + ' passed');
                                                           