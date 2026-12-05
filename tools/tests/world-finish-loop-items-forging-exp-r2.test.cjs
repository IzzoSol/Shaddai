/* world-finish-loop-items-forging-exp-r2.test.cjs — Loop 2 gear seam (2026-11-30 EST).
 * Verifies WorldGear.upgrade() against the Sparks two-pockets ruling: gameplay
 * forging spends existing Sparks/resources and gains exp, but never mints
 * Sparks. Refunds only reverse a failed spend back to net 0. Thresholds stay
 * PROPOSAL [0,10,30,75,150]; no upgrade price is invented for Ember Boots. */
const vm = require('vm'), fs = require('fs');
let ok = 0, bad = 0;
function t(n, c) { c ? ok++ : (bad++, console.log('FAIL', n)); }
function storage(failKeys) {
  const map = new Map(), fail = new Set(failKeys || []);
  return { map, fail, getItem(k) { return map.has(k) ? map.get(k) : null; }, setItem(k, v) { if (fail.has(k)) throw new Error('storage full'); map.set(k, String(v)); }, removeItem(k) { map.delete(k); } };
}
function sparks(balance) {
  return { bal: balance, spends: [], adds: [], get() { return this.bal; }, spend(n, k, id) { if (this.bal < n) return false; this.bal -= n; this.spends.push([n, k, id]); return true; }, add(n, k, id) { this.bal += n; this.adds.push([n, k, id]); return this.bal; } };
}
function load(files, store, sp) {
  const ctx = { console, localStorage: store, ShdSparks: sp };
  ctx.window = ctx; vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx, { filename: f }));
  return ctx;
}

const sp = sparks(5000);
const ctx = load(['world-gadgets.js', 'world-practice.js', 'world-move-upgrades.js', 'world-gear.js'], storage(), sp);
const G = ctx.WorldGadgets, GEAR = ctx.WorldGear, P = ctx.WorldPractice, MU = ctx.WorldMoveUpgrades;
const buckler = GEAR.CATALOG.find(c => c.id === 'buckler');
const boots = GEAR.CATALOG.find(c => c.id === 'ember-boots');

t('practice thresholds stay PROPOSAL [0,10,30,75,150]', JSON.stringify(P.THRESHOLDS) === '[0,10,30,75,150]');
t('exp thresholds stay PROPOSAL [0,10,30,75,150]', JSON.stringify(MU.THRESHOLDS) === '[0,10,30,75,150]');
t('existing buckler price/upgrade costs unchanged', buckler.price === 150 && JSON.stringify(buckler.up) === '[200,400]');
t('ember boots has no invented upgrade price table', !boots.up);
t('buy buckler spends existing Sparks only', GEAR.buy('buckler').ok && sp.bal === 4850 && sp.adds.length === 0);
const blocked = GEAR.upgrade('buckler');
t('blocked recipe upgrade is refused with Nothing spent', !blocked.ok && /Nothing spent/.test(blocked.msg));
t('blocked recipe moves no Sparks and mints none', sp.bal === 4850 && sp.adds.length === 0);
t('blocked recipe keeps level and forging exp at 0', GEAR.owned().find(x => x.id === 'buckler').level === 1 && P.count('forging') === 0);
t('grant bloodwood bark for the recipe', G.grant('bloodwood-bark', 2).ok && G.count('bloodwood-bark') === 2);
const up = GEAR.upgrade('buckler');
t('successful forge upgrade reaches level 2', up.ok && GEAR.owned().find(x => x.id === 'buckler').level === 2);
t('successful forge spends 200 Sparks and calls add zero times', sp.bal === 4650 && sp.adds.length === 0);
t('successful forge consumes exactly one recipe resource', G.count('bloodwood-bark') === 1);
t('success receipt records Sparks net -200 and minted 0', up.receipt.sparksNet === -200 && up.receipt.sparksMinted === 0 && up.receipt.recipe === 'bloodwood-barkx1');
t('forge read says no Sparks minted and carries exp', /no Sparks minted/.test(up.forgeRead) && /Forging exp 1/.test(up.forgeRead));
t('forging practice and exp agree after the real upgrade', P.count('forging') === 1 && MU.exp('forging') === 1);
t('buy ember boots spends existing Sparks only', GEAR.buy('ember-boots').ok && sp.bal === 3750 && sp.adds.length === 0);
const bootsUp = GEAR.upgrade('ember-boots');
t('ember boots upgrade refuses cleanly instead of crashing', !bootsUp.ok && /does not upgrade/.test(bootsUp.msg));
t('ember boots refusal moves no Sparks and keeps level 1', sp.bal === 3750 && sp.adds.length === 0 && GEAR.owned().find(x => x.id === 'ember-boots').level === 1);

G.grant('ember-shard', 1);
const realSpend = G.spend;
G.spend = () => ({ ok: false, msg: 'storage race' });
const race = GEAR.upgrade('buckler');
G.spend = realSpend;
t('resource-spend race is refused and refunded', !race.ok && race.refunded === true);
t('resource-spend race returns Sparks to net 0', sp.bal === 3750 && sp.adds.length === 1 && sp.adds[0][0] === 400 && race.receipt.sparksNet === 0 && race.receipt.sparksMinted === 0);
t('resource-spend race keeps level, material, and exp unchanged', GEAR.owned().find(x => x.id === 'buckler').level === 2 && G.count('ember-shard') === 1 && P.count('forging') === 1);

const store2 = storage();
const sp2 = sparks(500);
const ctx2 = load(['world-inventory.js', 'world-gear.js'], store2, sp2);
t('storage-failure setup buys buckler', ctx2.WorldGear.buy('buckler').ok && sp2.bal === 350);
store2.fail.add('shd_gear_v1');
const saveFail = ctx2.WorldGear.upgrade('buckler');
t('gear-save failure refunds back to the pre-upgrade balance', !saveFail.ok && saveFail.refunded === true && sp2.bal === 350);
t('gear-save failure receipt is net 0 with none minted and level unchanged', saveFail.receipt.sparksNet === 0 && saveFail.receipt.sparksMinted === 0 && ctx2.WorldGear.owned().find(x => x.id === 'buckler').level === 1);

console.log(bad ? 'FAIL' : 'ok', ok, 'pass'); process.exit(bad ? 1 : 0);
