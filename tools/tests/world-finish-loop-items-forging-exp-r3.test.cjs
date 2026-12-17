/* world-finish-loop-items-forging-exp-r3.test.cjs — Loop 3 forgeTrim safety
 * + label polish (2026-12-01 EST). forgeTrim is transactional: the trim save
 * lands before material moves, so a storage failure spends nothing and a
 * material-spend failure rolls the trim back. Trim is material-only — Sparks
 * net 0, none minted, on every path. Also guards the BOOTSS slot label and
 * the repeated Combat header, and re-verifies Loop 2 invariants (two-pockets
 * journey, Ember Boots refusal, thresholds PROPOSAL, catalog prices). */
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
function load(files, store, sp, extra) {
  const ctx = Object.assign({ console, localStorage: store, ShdSparks: sp }, extra || {});
  ctx.window = ctx; vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx, { filename: f }));
  return ctx;
}

/* ---------- Loop 2 invariants re-verified ---------- */
const sp = sparks(5000);
const ctx = load(['world-gadgets.js', 'world-practice.js', 'world-move-upgrades.js', 'world-gear.js'], storage(), sp);
const G = ctx.WorldGadgets, GEAR = ctx.WorldGear, P = ctx.WorldPractice, MU = ctx.WorldMoveUpgrades;
const buckler = GEAR.CATALOG.find(c => c.id === 'buckler');
const boots = GEAR.CATALOG.find(c => c.id === 'ember-boots');

t('practice thresholds stay PROPOSAL [0,10,30,75,150]', JSON.stringify(P.THRESHOLDS) === '[0,10,30,75,150]');
t('exp thresholds stay PROPOSAL [0,10,30,75,150]', JSON.stringify(MU.THRESHOLDS) === '[0,10,30,75,150]');
t('catalog prices unchanged (buckler 150, upgrades [200,400], boots 900)', buckler.price === 150 && JSON.stringify(buckler.up) === '[200,400]' && boots.price === 900);
t('ember boots still has no invented upgrade price table', !boots.up);
t('buy buckler spends existing Sparks only', GEAR.buy('buckler').ok && sp.bal === 4850 && sp.adds.length === 0);
const blockedUp = GEAR.upgrade('buckler');
t('blocked recipe upgrade spends 0 and mints 0', !blockedUp.ok && sp.bal === 4850 && sp.adds.length === 0 && GEAR.owned().find(x => x.id === 'buckler').level === 1);
G.grant('bloodwood-bark', 1);
const up = GEAR.upgrade('buckler');
t('successful forge is spend-only with minted 0', up.ok && sp.bal === 4650 && sp.adds.length === 0 && up.receipt.sparksNet === -200 && up.receipt.sparksMinted === 0);
GEAR.buy('ember-boots');
const bootsUp = GEAR.upgrade('ember-boots');
t('ember boots refusal spends 0', !bootsUp.ok && /does not upgrade/.test(bootsUp.msg) && sp.bal === 3750 && sp.adds.length === 0);

/* ---------- forgeTrim: blocked paths spend 0 ---------- */
t('trim setup grants mirror shards', G.grant('mirror-shard', 2).ok && G.count('mirror-shard') === 2);
GEAR.unequip('shield');
const noShield = GEAR.forgeTrim('mirror-shard');
t('trim with no shield equipped is blocked and spends 0 material', !noShield.ok && G.count('mirror-shard') === 2 && GEAR.trimRead() === '');
GEAR.equip('buckler');
const noMat = GEAR.forgeTrim('crystal-shard');
t('trim with no material is blocked and spends 0', !noMat.ok && G.count('crystal-shard') === 0 && GEAR.trimRead() === '' && sp.bal === 3750 && sp.adds.length === 0);

/* ---------- forgeTrim: success spends material only ---------- */
const trim = GEAR.forgeTrim('mirror-shard');
t('trim success spends exactly 1 material', trim.ok && G.count('mirror-shard') === 1);
t('trim success receipt is Sparks net 0, minted 0', trim.receipt.sparksNet === 0 && trim.receipt.sparksMinted === 0 && sp.bal === 3750 && sp.adds.length === 0);
t('trim read names the material on the shield', /mirror-shard/.test(GEAR.trimRead()) && /Buckler/.test(GEAR.trimRead()));

/* ---------- forgeTrim: material-spend failure rolls the trim back ---------- */
const realSpend = G.spend;
G.spend = () => ({ ok: false, msg: 'storage race' });
const raceTrim = GEAR.forgeTrim('crystal-shard');
G.spend = realSpend;
t('trim spend failure is refused', !raceTrim.ok);
t('trim spend failure keeps the prior trim and material', /mirror-shard/.test(GEAR.trimRead()) && G.count('mirror-shard') === 1 && sp.bal === 3750 && sp.adds.length === 0);

/* ---------- forgeTrim: gear-save failure spends nothing ---------- */
const store2 = storage();
const sp2 = sparks(500);
const ctx2 = load(['world-gadgets.js', 'world-gear.js'], store2, sp2);
t('save-failure setup buys buckler', ctx2.WorldGear.buy('buckler').ok && sp2.bal === 350);
ctx2.WorldGadgets.grant('mirror-shard', 1);
store2.fail.add('shd_gear_v1');
const trimFail = ctx2.WorldGear.forgeTrim('mirror-shard');
t('trim save failure is refused with nothing spent', !trimFail.ok && /nothing spent/.test(trimFail.msg));
t('trim save failure keeps the material (net 0)', ctx2.WorldGadgets.count('mirror-shard') === 1);
t('trim save failure receipt is Sparks net 0, minted 0', trimFail.receipt.sparksNet === 0 && trimFail.receipt.sparksMinted === 0 && sp2.bal === 350 && sp2.adds.length === 0);
t('trim save failure leaves no trim in memory', ctx2.WorldGear.trimRead() === '');

/* ---------- label polish: Combat header once, all families present ---------- */
const el = { innerHTML: '' };
MU.render(el);
const combatHeaders = (el.innerHTML.match(/Combat ·/g) || []).length;
t('upgrades panel shows the Combat header exactly once', combatHeaders === 1);
t('upgrades panel still lists every combat move', /Hover Strike/.test(el.innerHTML) && /Elemental Style/.test(el.innerHTML) && /Strike/.test(el.innerHTML));
t('upgrades panel keeps the PROPOSAL footer', /proposal/i.test(el.innerHTML));
t('list() order is unchanged for other consumers', MU.list()[9].move === 'Hover Strike' && MU.list().length === 12);

/* ---------- label polish: BOOTSS slot label ---------- */
const body = { innerHTML: '' };
const panelStub = { style: {}, innerHTML: '', id: '', addEventListener() {}, remove() {}, querySelector(sel) { return sel === '#gearBody' ? body : null; } };
const docStub = { createElement() { return panelStub; }, body: { appendChild() {} } };
const ctx3 = load(['world-gear.js'], storage(), sparks(0), { document: docStub });
ctx3.WorldGear.open();
t('armory slot header reads BOOTS, not BOOTSS', /BOOTS/.test(body.innerHTML.toUpperCase()) && !/BOOTSS/.test(body.innerHTML.toUpperCase()));
t('armory keeps the two-pockets line', /never mints Sparks/.test(body.innerHTML));

console.log(bad ? 'FAIL' : 'ok', ok, 'pass'); process.exit(bad ? 1 : 0);
