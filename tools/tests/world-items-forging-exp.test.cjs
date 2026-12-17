/* world-items-forging-exp.test.cjs — items/forging/exp deep pass (2026-11-30).
 * Proves: catalog completeness (every item has a use read; resources >=3 exits),
 * forge recipes consume real resources transactionally, building trim spends at
 * the building exit, mushroom consumable uses the existing Rested buff, and exp
 * comes from real actions only with no double-count and no minted Sparks. */
const vm = require('vm'), fs = require('fs');
let ok = 0, bad = 0;
function t(n, c) { c ? ok++ : (bad++, console.log('FAIL', n)); }
const store = {}; let sparks = 5000;
const ctx = { console, localStorage: { getItem: k => store[k] || null, setItem: (k, v) => store[k] = v },
  ShdSparks: { get: () => sparks, spend: n => { if (sparks < n) return false; sparks -= n; return true; }, add: n => { sparks += n; } } };
ctx.window = ctx; vm.createContext(ctx);
['world-buffs.js', 'world-gadgets.js', 'world-practice.js', 'world-move-upgrades.js', 'world-gear.js'].forEach(f =>
  vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx));
const G = ctx.WorldGadgets, GEAR = ctx.WorldGear, P = ctx.WorldPractice, MU = ctx.WorldMoveUpgrades, B = ctx.WorldBuffs;

// --- catalog completeness audit ---
t('every catalog item has a plain use note', G.CATALOG.every(c => c.note && c.note.length > 8));
t('every item is priced or reward-only (no invented middle)', G.CATALOG.every(c => (c.price > 0) !== !!c.rewardOnly));
const resources = G.CATALOG.filter(c => c.exits);
t('8 resource items', resources.length === 8);
t('every resource has >=3 exits', resources.every(c => c.exits.length >= 3));
const recipeRes = new Set(Object.values(GEAR.RECIPES).flat().map(r => r.res));
t('every forge-fuel resource is consumed by a forge recipe',
  resources.filter(c => c.exits.includes('forge-fuel')).every(c => recipeRes.has(c.id)));
t('recipe resources all exist in the catalog', [...recipeRes].every(id => G.CATALOG.some(c => c.id === id)));

// --- forge recipe flow ---
t('buy buckler', GEAR.buy('buckler').ok && sparks === 4850);
t('recipe read names the material and count', /Bloodwood Bark \(you have 0\)/.test(GEAR.recipeRead('buckler')));
const before = sparks;
const blocked = GEAR.upgrade('buckler');
t('upgrade without recipe material is refused, nothing spent', !blocked.ok && sparks === before && GEAR.owned()[0].level === 1 && /Nothing spent/.test(blocked.msg));
t('grant bloodwood bark', G.grant('bloodwood-bark', 2).ok && G.count('bloodwood-bark') === 2);
const up = GEAR.upgrade('buckler');
t('upgrade consumes 1 bark + 200 Sparks', up.ok && G.count('bloodwood-bark') === 1 && sparks === before - 200);
t('receipt records the recipe', up.receipt.recipe === 'bloodwood-barkx1');
t('forge read is plain and carries exp', /Forge: Spent 1 Bloodwood Bark/.test(up.forgeRead) && /Forging exp 1/.test(up.forgeRead));
t('forging practice counted the real upgrade', P.count('forging') === 1);
t('move exp matches practice (no double count)', MU.exp('forging') === 1);

// --- building exit: forge trim ---
G.grant('mirror-shard', 1); G.grant('frost-crystal', 1);
const trim = GEAR.forgeTrim('mirror-shard');
t('trim spends mirror shard at the building exit', trim.ok && G.count('mirror-shard') === 0 && /trimmed with Mirror Shard/.test(trim.msg));
t('trim read persists', /Trim: mirror-shard on Buckler/.test(GEAR.trimRead()));
t('frost crystal cannot go to building', !GEAR.forgeTrim('frost-crystal').ok && G.count('frost-crystal') === 1);

// --- consumable exit: mushroom -> existing Rested buff ---
G.grant('mushroom-cap', 2);
const eat = G.use('mushroom-cap', {});
t('eating a mushroom spends 1 and grants Rested', eat.ok && G.count('mushroom-cap') === 1 && B.active().some(b => b.id === 'rested'));
t('bazaar-trade is not a spend', !G.spend('mushroom-cap', 1, 'bazaar-trade').ok && G.count('mushroom-cap') === 1);

// --- exp from real actions only ---
t('combat exp gains and reads', MU.gainExp('combat', 3).notice === '+3 exp — Combat' && MU.exp('combat') === 3);
t('cooking exp gains', MU.gainExp('cooking', 1).exp === 1);
t('farming exp gains', MU.gainExp('farming', 1).exp === 1);
t('negative exp never subtracts', MU.gainExp('combat', -5).exp === 3);
t('unknown family gains nothing', MU.gainExp('nope', 5).exp === 0);
t('practice swim feeds swim exp', (P.record('swim', 12), MU.exp('swim') === 12 && MU.tier('swim') === 1));
t('upgrade list shows current + next plainly', MU.list('forging')[0].improves.length > 3 && MU.list('forging')[0].next.length > 3 && MU.list('forging')[0].expToNext === 9);
t('no Sparks were minted anywhere', sparks === 4650);

console.log(bad ? 'FAIL' : 'ok', ok, 'pass'); process.exit(bad ? 1 : 0);
