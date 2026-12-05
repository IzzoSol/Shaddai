// node tools/tests/world-buildings-furnished.test.cjs — buildings furnished lane (2026-11-28): agent-room office+seating
// completeness, sofa seat registration wiring, interior shop-menu wiring, shop category mapping (existing prices only).
const assert = require('assert'), fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
const interiors = fs.readFileSync(path.join(PUB, 'world-interiors.js'), 'utf8');
const main = fs.readFileSync(path.join(PUB, 'world-main.js'), 'utf8');
const elevators = fs.readFileSync(path.join(PUB, 'world-elevators.js'), 'utf8');
const Shops = require(path.join(PUB, 'world-shops.js'));
let pass = 0; const t = (n, f) => { f(); pass++; console.log('  ok ', n); };

t('every agent room plan carries an office piece (desk/workbench/lectern/broadcast-desk) and a sofa', () => {
  const m = interiors.match(/var FURNISH = \{([\s\S]*?)\n  \};/); assert(m, 'FURNISH table found');
  const OFFICE = ['desk', 'workbench', 'lectern', 'broadcast-desk'];
  ['SHADDAI', 'NEXUS', 'ORACLE', 'TURTLE', 'PIKADON', 'ZEROX', 'QUILL'].forEach((code) => {
    const line = m[1].split('\n').find((l) => l.includes(code + ':')); assert(line, code + ' plan');
    assert(OFFICE.some((k) => line.includes("'" + k + "'")), code + ' has an office piece');
    assert(line.includes("'sofa'"), code + ' has a sofa');
  });
});
t('sofa seats register with WorldSit in world space', () => {
  assert(interiors.includes('registerSofaSeats') && interiors.includes('WorldSit.register') && interiors.includes('localToWorld'), 'seat registration wired');
});
t('interior shop uses open the WorldShops menu (world-main), bank excluded', () => {
  assert(main.includes('interiorShopMenus') && main.includes('WorldShops.create') && main.includes("type !== 'bank'"), 'shop menu wiring present');
  assert(main.includes('typeForRecipe') && main.includes('typeForMarker'), 'recipe/marker type mapping used');
});
t('shop categories map from existing recipes with existing prices only', () => {
  assert.strictEqual(Shops.typeForRecipe('storefront-s'), 'storefront');
  assert.strictEqual(Shops.typeForRecipe('techlab'), 'techlab');
  assert.strictEqual(Shops.typeForRecipe('forge'), 'forge');
  assert.strictEqual(Shops.typeForRecipe('gallery'), 'gallery');
  assert.strictEqual(Shops.typeForRecipe('market'), 'bazaar');
  ['storefront', 'techlab', 'forge', 'gallery', 'bazaar'].forEach((type) => {
    const stock = Shops.catalog(type, 'test'); assert(stock.length >= 6, type + ' stock');
    stock.forEach((x) => assert(x.price > 0, type + '/' + x.id + ' priced'));
  });
});
t('elevator pods stay glass (rider window view): opacity 0.16, chrome mullions', () => {
  assert(/opacity:\s*0\.16|opacity = 0\.16|0\.16/.test(elevators) && elevators.includes('mullion'), 'glass pod intact');
});
console.log(pass + ' passed, 0 failed');
