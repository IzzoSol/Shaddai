// node tools/tests/world-buildings-category-shops.test.cjs — category-shops lane (2026-11-28): interior counters
// open mounts/race, ships and health categories on existing catalogs, existing prices, existing buy paths only.
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const PUB = path.join(__dirname, '..', '..', 'public');
const main = fs.readFileSync(path.join(PUB, 'world-main.js'), 'utf8');
const Shops = require(path.join(PUB, 'world-shops.js'));
let pass = 0; const t = (n, f) => { f(); pass++; console.log('  ok ', n); };

// load mounts + ships + gadgets the way the realm does (window globals, localStorage)
const store = {}; let sparks = 0;
const ctx = { console, Date, localStorage: { getItem: k => store[k] || null, setItem: (k, v) => store[k] = v },
  ShdSparks: { spend: (n) => { if (sparks < n) return false; sparks -= n; return true; }, get: () => sparks } };
ctx.window = ctx; ctx.location = { search: '?strict=1' }; vm.createContext(ctx);
['world-rng.js', 'world-mounts.js', 'world-ships.js', 'world-gadgets.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(PUB, f), 'utf8'), ctx));
const Mo = ctx.WorldMounts, Ws = ctx.WorldShips, G = ctx.WorldGadgets;

t('specialized stores: one category per building, selection wiring, existing buy paths', () => {
  ['data-mbuy', 'data-sbuy', 'data-ssel', 'data-huse', 'data-mstore', 'data-sel', 'setShopSelection', 'storeCategoryFor', 'shop-selinfo'].forEach(a => assert(main.includes(a), a + ' wired'));
  assert(!main.includes('data-cat'), 'category tabs removed — specialized store shows one category');
  assert(main.includes('WorldMounts.buy') && main.includes('WorldShips.buy') && main.includes('WorldGadgets.use'), 'existing buy/use paths called');
  assert(main.includes('__mountRide.panel(true)'), 'Mount Store panel reuse wired');
  assert(main.includes('interiorShopMenus') && main.includes("type !== 'bank'"), 'prior shop-menu hunk preserved');
  ['interiorShopPanelStyle', 'shop-vine', 'shop-hp-fill', '@media (max-width:640px)', 'Out of stock', 'Need '].forEach(s => assert(main.includes(s), 'store UI structure: ' + s));
  ['shop-glyph', 'shop-kind', 'shop-section', 'GLYPHS', 'mountKind', '>Owned</div>', '>Available</div>'].forEach(s => assert(main.includes(s), 'store UI round-2 identity: ' + s));
  // deterministic specialization from existing building data
  assert.strictEqual(Shops.storeCategoryFor({ id: 'a', recipe: 'forge' }), 'mounts');
  assert.strictEqual(Shops.storeCategoryFor({ id: 'a', recipe: 'techlab' }), 'health');
  assert.strictEqual(Shops.storeCategoryFor({ id: 'a', recipe: 'gallery' }), 'items');
  assert.strictEqual(Shops.storeCategoryFor(null), 'items', 'fallback items');
  const c1 = Shops.storeCategoryFor({ id: 'fabric:sc-storefront-l@1,2', recipe: 'storefront-l' });
  assert.strictEqual(c1, Shops.storeCategoryFor({ id: 'fabric:sc-storefront-l@1,2', recipe: 'storefront-l' }), 'stable per building');
  assert(Shops.STORE_CATEGORIES.includes(c1), 'valid category');
});
t('mounts & race catalog: existing prices only, buy spends exactly the catalog price', () => {
  assert(Mo.CATALOG.length >= 20, 'catalog present');
  const pod = Mo.def('car-pod'); assert.strictEqual(pod.price, 1200, 'Rimba Pod Racer price unchanged');
  assert.strictEqual(Mo.def('kart-bruiser').price, 1800, 'race ship price unchanged');
  Mo._reset(); sparks = 5000; const r = Mo.buy('car-pod', (n, k, i) => ctx.ShdSparks.spend(n, k, i));
  assert(r.ok && r.paid === 1200 && sparks === 3800, 'buy at catalog price');
  assert(!Mo.buy('car-pod', (n, k, i) => ctx.ShdSparks.spend(n, k, i)).ok, 'double buy refused');
});
t('ships catalog: 3 classes x 3 tiers, buy + select on existing prices', () => {
  assert.strictEqual(Ws.CATALOG.length, 9);
  Ws._reset(); sparks = 2000; const r = Ws.buy('galleon-1');
  assert(r.ok && r.paid === Ws.def('galleon-1').price && sparks === 2000 - r.paid, 'buy at catalog price');
  assert(Ws.select('galleon-1') && Ws.selected() === 'galleon-1', 'select works');
});
t('health: defined-effect consumables heal through the existing gadgets consumer', () => {
  G._reset(); ctx.__playerHP = 50;
  G.grant('dressing-spray', 1); const r = G.use('dressing-spray');
  assert(r.ok && r.hp === 62, 'dressing spray +12 HP (existing amount)');
  G.grant('cell-regen', 1); const r2 = G.use('cell-regen');
  assert(r2.ok && G.state().counts['cell-regen'] === 0, 'cell-regen consumed (3 HP/s x 12 s in tick)');
});
t('nano patch: priced in pools, no heal amount defined anywhere (flag, not invented)', () => {
  assert.strictEqual(Shops.priceOf('tl-nano-patch'), 90, 'existing pool price');
  assert(!G.CATALOG.some(c => c.id === 'tl-nano-patch'), 'no gadgets entry defines a heal amount for tl-nano-patch');
  const patch = Shops.catalog('techlab', 'flag-check').concat(Shops.catalog('bazaar', 'flag-check')).find(x => x.id === 'tl-nano-patch');
  if (patch) assert(!('heal' in patch) && !('hp' in patch), 'pool entry carries no heal field');
});
console.log(pass + ' passed');
