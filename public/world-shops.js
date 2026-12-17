/* world-shops.js — SHOP STOCK + BUY/SELL (plan S6.1-S6.2). Real store menus for the city's shop interiors.
 *
 *   WorldShops.catalog(type, seed)      -> deterministic stock list (6-12 items) [{id,name,price,kind,perk?,desc}]  (colosseum-vendors-style rows, object form)
 *   WorldShops.create({key,type,seed,day?,storage?,spend?,add?,balance?,inv?})
 *        -> shop { type, day, stock(), qty(id), buy(id), sell(id), owned(), balance(), isBank() }
 *   WorldShops.typeForRecipe(recipe) · typeForMarker(marker) · priceOf(id) · sellPrice(id) · TYPES · SELL_PCT
 *
 * SPARKS IS CLOSED LOOP. buy = ShdSparks.spend (a sink) THEN ShdInv.add. sell = ShdInv.take THEN ShdSparks.add(floor(price*0.4)).
 * There is no other money path: no minting, no value leaves the game. Stock persists per shop key (localStorage) and
 * restocks daily from a date-seeded RNG (WorldRNG mulberry32 + Fisher-Yates only).
 * Item ids reuse world-gadgets.js (radar, binoculars, jetpack, scent), world-gear.js (buckler, tower, aegis, ember-boots, halo, ...)
 * and world-farm.js crops (seed-bean/berry/pepper). Perks use ShdInv perk names (boostBonus, rebuildDiscount, dye).
 */
(function (root) {
  'use strict';
  var RNG = root.WorldRNG || (typeof require !== 'undefined' ? require('./world-rng.js') : null);
  var SELL_PCT = 0.4, STORE_PREFIX = 'shd_shop_v1:';

  function it(id, name, price, kind, desc, perk) { var o = { id: id, name: name, price: price, kind: kind, desc: desc }; if (perk) o.perk = perk; return o; }

  var POOLS = {
    storefront: [
      it('sf-neon-jacket', 'Neon Pulse Jacket', 220, 'apparel', 'Light-piped shell that breathes with your stride.'),
      it('sf-holo-visor', 'Holo Visor', 180, 'apparel', 'A thin projected visor. Pure style.'),
      it('sf-grav-sneakers', 'Gravity Sneakers', 260, 'apparel', 'Soles with a soft magnetic glow.'),
      it('sf-lumen-gloves', 'Lumen Gloves', 120, 'apparel', 'Fingertips that trace light.'),
      it('sf-aero-cape', 'Aero-Weave Cape', 150, 'cosmetic', 'Ultralight cape that ripples in any wind.'),
      it('sf-chroma-dye', 'Chroma Dye: Shaddai Gold', 80, 'cosmetic', 'Tints hover-car bodies gold.', { name: 'dye', value: '#e8c45c' }),
      it('sf-prism-mask', 'Prism Mask', 140, 'cosmetic', 'Splits light into a slow rainbow edge.'),
      it('sf-flux-scarf', 'Flux Scarf', 90, 'apparel', 'Fibre-optic scarf, cool to the touch.'),
      it('sf-halo-pin', 'Halo Pin', 200, 'cosmetic', 'A tiny orbiting ring for your collar.'),
      it('sf-circuit-patch', 'Circuit Skin Patch', 110, 'cosmetic', 'Temporary glowing trace-lines.')
    ],
    techlab: [
      it('radar', 'Radar', 400, 'gadget', 'Shows enemies and your bots around you.'),
      it('binoculars', 'Binoculars', 250, 'gadget', 'Hold to zoom 3.2x.'),
      it('jetpack', 'Jetpack', 1800, 'gadget', 'Hold Space in the air to climb. Recharges on the ground.'),
      it('scent', 'Scent-Away', 60, 'gadget', 'Wolves ignore you for 90 s.'),
      it('respirator', 'Respirator', 900, 'gadget', 'Breathe in the Void Castle gas.'),
      it('emp', 'EMP', 150, 'gadget', '30 m pulse: staggers dragons and hits them for 40 storm damage.'),
      it('tl-fuel-cell', 'Jet Fuel Cell', 120, 'consumable', 'A spare charge for the jetpack.'),
      it('tl-drone-lens', 'Drone Lens', 300, 'gadget', 'Clip-on optic for scouting drones.'),
      it('tl-signal-booster', 'Signal Booster', 220, 'gadget', 'Extends your comms range.'),
      it('tl-nano-patch', 'Nano Repair Patch', 90, 'consumable', 'Self-seals small damage.'),
      it('tl-bot-parts', 'Bot Part Pack', 500, 'perk', 'Cheaper bot rebuilds (-25%).', { name: 'rebuildDiscount', value: 0.25 }),
      it('tl-turbo-core', 'Turbo Core', 700, 'perk', 'Race boosts hit 10% harder.', { name: 'boostBonus', value: 0.1 })
    ],
    forge: [
      it('buckler', 'Pulse Buckler', 150, 'gear', 'Light energy shield. -15% damage.'),
      it('tower', 'Bulwark Plate', 600, 'gear', 'Heavy plate. -30% damage.'),
      it('aegis', 'Aegis Barrier', 1500, 'gear', 'Energy barrier that soaks damage and recharges.'),
      it('ember-boots', 'Ember Boots', 900, 'gear', 'Lava burns 65% slower.'),
      it('fg-plasma-edge', 'Plasma Edge', 450, 'gear', 'A blade of contained plasma.'),
      it('fg-flux-gauntlet', 'Flux Gauntlet', 380, 'gear', 'Servo-assisted grip and strike.'),
      it('fg-pulse-plate', 'Pulse Plate Insert', 260, 'gear', 'Armour insert that dampens impacts.'),
      it('fg-mag-grip', 'Mag-Grip Handle', 140, 'gear', 'Magnetic handle that never slips.'),
      it('fg-ion-core', 'Ion Core', 340, 'gear', 'Power cell for forge-built gear.')
    ],
    bank: [],
    gallery: [
      it('gl-nebula-print', 'Nebula Print', 160, 'art', 'Giclee of a drifting nebula.'),
      it('gl-void-bloom', 'Void Bloom Print', 190, 'art', 'Violet petals on black.'),
      it('gl-circuit-garden', 'Circuit Garden Print', 175, 'art', 'A garden grown from traces.'),
      it('gl-aurora-study', 'Aurora Study Print', 150, 'art', 'Emerald ribbons over ice.'),
      it('gl-holo-frame', 'Holo Frame', 120, 'frame', 'Floating frame with a soft glow.'),
      it('gl-chrome-frame', 'Chrome Frame', 100, 'frame', 'Mirror-bright slim frame.'),
      it('gl-prism-frame', 'Prism Frame', 130, 'frame', 'Edge-lit refractive frame.'),
      it('gl-plasma-frame', 'Plasma Frame', 140, 'frame', 'Slow-moving plasma border.'),
      it('halo', 'Gold Halo', 300, 'cosmetic', 'A ring of light above your head.'),
      it('halo-void', 'Void Halo', 300, 'cosmetic', 'Violet ring.')
    ],
    'farm-market': [
      it('seed-bean', 'Noodle Bean Seeds', 8, 'seed', 'Ready in 5 min.'),
      it('seed-berry', 'Glow-Berry Seeds', 20, 'seed', 'Ready in 10 min.'),
      it('seed-pepper', 'Void-Pepper Seeds', 50, 'seed', 'Ready in 20 min.'),
      it('fm-grow-lamp', 'Grow Lamp Kit', 120, 'kit', 'Full-spectrum lamp for any bed.'),
      it('fm-hydro-mist', 'Hydro-Mist Nozzle', 70, 'kit', 'Fine mist, half the water.'),
      it('fm-nutrient-gel', 'Nutrient Gel', 30, 'consumable', 'One dose of bed feed.'),
      it('fm-soil-probe', 'Soil Probe', 90, 'kit', 'Reads moisture and mineral balance.'),
      it('fm-bio-compost', 'Bio-Compost Brick', 40, 'consumable', 'Slow-release soil boost.'),
      it('fm-pollen-drone', 'Pollen Drone', 260, 'kit', 'Tiny drone that tends blossoms.')
    ]
  };
  // marketplace = a mixed table assembled from the other pools by id
  var BAZAAR_IDS = ['sf-holo-visor', 'sf-flux-scarf', 'scent', 'tl-nano-patch', 'fg-mag-grip', 'gl-chrome-frame', 'seed-bean', 'seed-berry', 'fm-nutrient-gel', 'tl-fuel-cell', 'sf-circuit-patch', 'fm-bio-compost'];
  var BY_ID = {};
  Object.keys(POOLS).forEach(function (t) { POOLS[t].forEach(function (x) { BY_ID[x.id] = x; }); });
  POOLS.bazaar = BAZAAR_IDS.map(function (id) { return BY_ID[id]; });
  // race-souvenirs (2026-11-29): the Race HQ lobby souvenir stand. Assembled BY ID from the existing
  // storefront + gallery pools exactly like marketplace — every id, name and price already exists above;
  // nothing is invented here. Race-branded merch (circuit tees/caps) has NO catalog entry anywhere,
  // so it is not sold: the HQ panel labels it coming-soon with no charge path.
  var RACE_SOUVENIR_IDS = ['sf-neon-jacket', 'sf-holo-visor', 'sf-grav-sneakers', 'sf-lumen-gloves', 'sf-aero-cape', 'sf-chroma-dye', 'sf-prism-mask', 'sf-flux-scarf', 'sf-halo-pin', 'sf-circuit-patch', 'gl-nebula-print', 'gl-aurora-study', 'gl-holo-frame', 'halo'];
  POOLS['race-souvenirs'] = RACE_SOUVENIR_IDS.map(function (id) { return BY_ID[id]; });
  var TYPES = Object.keys(POOLS);

  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function copy(x) { var o = {}; for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) o[k] = x[k]; if (x.perk) o.perk = { name: x.perk.name, value: x.perk.value }; return o; }
  // Prototype-named ids are NOT catalog entries: BY_ID['constructor'] reads
  // Object (truthy) off the prototype, so priceOf returned undefined and
  // sellPrice NaN. Own-entry only; unknown ids price 0, never undefined.
  function priceOf(id) { var x = hasOwn(BY_ID, id) ? BY_ID[id] : null; return (x && typeof x.price === 'number' && isFinite(x.price)) ? x.price : 0; }
  function sellPrice(id) { return Math.floor(priceOf(id) * SELL_PCT); }

  // deterministic stock: Fisher-Yates shuffle of the type pool, keep 6-12 items (never more than the pool holds)
  function catalog(type, seed) {
    // POOLS['constructor'] is Object (truthy, .length 1, no .map) so the old
    // truthiness check threw; prototype-named types read as empty stock.
    var pool = hasOwn(POOLS, type) ? POOLS[type] : null;
    if (!Array.isArray(pool) || !pool.length) return [];
    var rng = RNG.create(RNG.hashSeed(type + '|' + seed));
    var shuffled = pool.map(copy);
    rng.shuffle(shuffled);
    var n = Math.min(pool.length, 6 + rng.int(7));
    return shuffled.slice(0, n);
  }

  var RECIPE_TYPE = {
    'storefront-s': 'storefront', 'storefront-l': 'storefront', storefront: 'storefront',
    techlab: 'techlab', forge: 'forge', bank: 'bank', gallery: 'gallery',
    'farm-tower': 'farm-market', 'farm-market': 'farm-market', market: 'bazaar', bazaar: 'bazaar',
    'race-hq': 'race-souvenirs'
  };
  // RECIPE_TYPE['constructor'] is Object (truthy) so the old lookup returned
  // a function as the "type", which world-main passed into create() -> catalog()
  // -> throw. Own-entry only; unknown recipes read null.
  function typeForRecipe(recipe) { var k = String(recipe || ''); return hasOwn(RECIPE_TYPE, k) ? RECIPE_TYPE[k] : null; }
  // marker → shop type (explicit props first, then marker-name conventions from world-interiors-v3 USE_MARKERS)
  function typeForMarker(m) {
    if (!m) return null;
    var p = m.props || {}, t = typeForRecipe(p.shop_type) || typeForRecipe(p.recipe) || typeForRecipe(m.recipe);
    if (t) return t;
    var n = String(m.name || ''), d = String(m.dashboard_id || p.dashboard_id || '');
    if (/^STALL_FARM_/.test(n) || /^farm\./.test(d)) return 'farm-market';
    if (n === 'BLD_GALLERY_SHOP' || /^SLOT_GALLERY_/.test(n) || /^culture\.gallery/.test(d)) return 'gallery';
    if (n === 'OBJ_SPARKS_KIOSK') return 'bank';
    if (/^STALL_/.test(n)) {
      var s = n.toLowerCase();
      if (/forge/.test(s)) return 'forge';
      if (/tech|lab/.test(s)) return 'techlab';
      if (/bank/.test(s)) return 'bank';
      if (/shop|store|front/.test(s)) return 'storefront';
      return 'bazaar';
    }
    return null;
  }

  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function defaultStorage() {
    try { if (root.localStorage) return root.localStorage; } catch (e) { }
    var mem = {}; return { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = String(v); } };
  }

  function create(o) {
    o = o || {};
    var type = o.type, seed = o.seed == null ? o.key : o.seed, key = String(o.key || type), day = o.day || today();
    var store = o.storage || defaultStorage();
    var sp = o.spend || (root.ShdSparks && function (n, k, id) { return root.ShdSparks.spend(n, k, id); });
    var ad = o.add || (root.ShdSparks && function (n, k, id) { return root.ShdSparks.add(n, k, id); });
    var bal = o.balance || (root.ShdSparks && function () { return root.ShdSparks.get(); });
    var inv = o.inv || root.ShdInv;
    var items = catalog(type, seed + '|' + day), qtyMap = {};

    // persisted qty is untrusted input: only integers 0..5 (the restock range) survive;
    // Infinity/fractional/string/missing values read as sold out, never as stock.
    function cleanQty(v) { return (typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= 5) ? v : 0; }
    (function load() {
      var j = null; try { j = JSON.parse(store.getItem(STORE_PREFIX + key) || 'null'); } catch (e) { }
      if (j && j.day === day && j.qty && typeof j.qty === 'object') { qtyMap = {}; items.forEach(function (x) { qtyMap[x.id] = cleanQty(j.qty[x.id]); }); return; }
      var rng = RNG.create(RNG.hashSeed('qty|' + type + '|' + seed + '|' + day));
      items.forEach(function (x) { qtyMap[x.id] = 1 + rng.int(5); });
      save();
    })();
    var lastSaveOk = true, receipts = [];
    function save() { try { store.setItem(STORE_PREFIX + key, JSON.stringify({ day: day, qty: qtyMap })); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
    function makeReceipt(action, id, ok, extra) { var r = { action: action, item: id, ok: !!ok, saveOk: lastSaveOk, at: Date.now(), shop: key, type: type }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
    function find(id) { for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i]; return null; }
    function fail(msg) { return { ok: false, msg: msg }; }
    function functionalOwner(id) {
      if (root.WorldGadgets && root.WorldGadgets.CATALOG.some(function (c) { return c.id === id; })) return root.WorldGadgets;
      if (root.WorldGear && root.WorldGear.CATALOG.some(function (c) { return c.id === id; })) return root.WorldGear;
      return null;
    }
    function syncBlock(id) {
      var owner = functionalOwner(id); if (!owner) return null;
      var c = owner.CATALOG.filter(function (x) { return x.id === id; })[0];
      if (owner === root.WorldGadgets && c.stack && owner.count(id) >= c.stack) return 'You carry the maximum (' + c.stack + ')';
      if (owner === root.WorldGadgets && !c.stack && owner.has(id)) return 'Already owned';
      if (owner === root.WorldGear && owner.owned().some(function (x) { return x.id === id; })) return 'Already owned';
      return null;
    }
    function ownerCount(id) {
      var owner = functionalOwner(id); if (!owner) return 0;
      try {
        if (owner === root.WorldGadgets) { var gc = (owner.CATALOG || []).filter(function (x) { return x.id === id; })[0]; return gc && gc.stack && owner.count ? Math.max(0, +owner.count(id) || 0) : (owner.has && owner.has(id) ? 1 : 0); }
        if (owner === root.WorldGear) return owner.owned && owner.owned().some(function (x) { return x.id === id; }) ? 1 : 0;
      } catch (e) { return -1; }
      return 0;
    }
    function ownerHas(id) { return ownerCount(id) > 0; }
    /* Apparel sell-back (2026-12-16 lane L): wearables ownership IS the inventory
       row, so grant is a no-op — except restoring the equip that syncRevoke
       removed when a sale rolls back (refund failure re-adds the item, then
       syncGrant). Snapshot is per-shop-instance and cleared on use, so a plain
       buy never auto-equips here (world-main owns buy auto-equip). */
    var wearSnapshot = {};
    function wearableOwner(id) {
      return (root.WorldWearables && root.WorldWearables.shopWearable && root.WorldWearables.shopWearable(id)) ? root.WorldWearables : null;
    }
    function syncGrant(id) {
      var wear = wearableOwner(id);
      if (wear) {
        var slot = wearSnapshot[id]; delete wearSnapshot[id];
        if (slot && wear.equip && !(wear.equipped && wear.equipped()[slot])) { try { wear.equip(id); } catch (e) { } }
        return { ok: true };
      }
      var owner = functionalOwner(id); if (!owner) return { ok: true };
      if (!owner.grant) return { ok: false, msg: 'Item owner offline' };
      var before = ownerCount(id);
      try {
        var r = owner === root.WorldGear ? owner.grant(id, { fromInventory: true }) : owner.grant(id, 1, { fromInventory: true });
        return (r && r.ok && ownerCount(id) >= before + 1) ? r : { ok: false, msg: (r && r.msg) || 'Item owner did not accept grant' };
      } catch (e) { return { ok: false, msg: 'Item owner failed' }; }
    }
    function syncRevoke(id) {
      var wear = wearableOwner(id);
      if (wear) {
        delete wearSnapshot[id];
        if (!wear.revoke) return { ok: false, msg: 'Item owner offline' };
        try {
          var wr = wear.revoke(id);
          if (wr && wr.ok && wr.receipt && wr.receipt.unequipped) wearSnapshot[id] = wr.receipt.unequipped;
          return (wr && wr.ok) ? wr : { ok: false, msg: (wr && wr.msg) || 'Item owner did not accept removal' };
        } catch (e) { return { ok: false, msg: 'Item owner failed' }; }
      }
      var owner = functionalOwner(id); if (!owner) return { ok: true };
      if (!owner.revoke) return { ok: false, msg: 'Item owner offline' };
      var before = ownerCount(id);
      try {
        var r = owner === root.WorldGear ? owner.revoke(id, { fromInventory: true }) : owner.revoke(id, 1, { fromInventory: true });
        return (r && r.ok && ownerCount(id) <= Math.max(0, before - 1)) ? r : { ok: false, msg: (r && r.msg) || 'Item owner did not accept removal' };
      } catch (e) { return { ok: false, msg: 'Item owner failed' }; }
    }

    function buy(id) {
      var x = find(id); if (!x) return fail('Not sold here');
      var q0 = cleanQty(qtyMap[id]); if (q0 <= 0) return fail('Sold out until tomorrow');
      if (!sp || !inv) return fail('Shop offline');
      var blocked = syncBlock(id); if (blocked) return fail(blocked);
      var bNow = bal ? bal() : null;
      if (!(bNow === null || (typeof bNow === 'number' && isFinite(bNow) && bNow >= x.price))) return fail('Needs ' + x.price + ' Sparks');
      if (!sp(x.price, 'shop', id)) return fail('Needs ' + x.price + ' Sparks');
      var beforeInv = inv.get ? Math.max(0, +inv.get(id) || 0) : 0, beforeQty = q0;
      function rollbackBuy(reason) {
        syncRevoke(id); if (inv.take) inv.take(id, 1); qtyMap[id] = beforeQty; save();
        var refunded = false; try { if (ad) { ad(x.price, 'shop-refund', id); refunded = true; } } catch (e) { }
        var f = fail(refunded ? 'Could not store item. Refunded.' : reason); f.refunded = refunded; f.receipt = makeReceipt('buy', id, false, { price: x.price, reason: reason, refunded: refunded }); return f;
      }
      try { inv.add(id, 1); } catch (e) { return rollbackBuy('Could not add item.'); }   // refund is exactly the price, never more
      if ((inv.get && Math.max(0, +inv.get(id) || 0) < beforeInv + 1) || (inv.saveOk && !inv.saveOk())) return rollbackBuy('Inventory storage failed');
      var granted = syncGrant(id); if (!granted.ok) return rollbackBuy(granted.msg || 'Item owner failed');
      qtyMap[id] = q0 - 1;
      if (!save()) return rollbackBuy('Shop storage failed');
      if (x.perk && inv.setPerk) {
        var cur = inv.perk ? inv.perk(x.perk.name) : undefined;
        if (typeof x.perk.value === 'number') { if (!(typeof cur === 'number' && cur >= x.perk.value)) inv.setPerk(x.perk.name, x.perk.value); }
        else inv.setPerk(x.perk.name, x.perk.value);
      }
      return { ok: true, msg: 'Bought ' + x.name, item: id, price: x.price, receipt: makeReceipt('buy', id, true, { price: x.price, qty: qtyMap[id] }) };
    }
    function sell(id) {
      var base = hasOwn(BY_ID, id) ? BY_ID[id] : null; if (!base) return fail('The shop does not take that');
      if (type === 'bank') return fail('Nothing to sell here');
      if (!inv) return fail('Shop offline');
      var refund = sellPrice(id);
      if (!inv.take(id, 1)) return fail('You do not own that');
      if (inv.saveOk && !inv.saveOk()) { if (inv.add) inv.add(id, 1); var fs = fail('Inventory storage failed'); fs.receipt = makeReceipt('sell', id, false, { reason: 'inventory-save' }); return fs; }
      var revoked = syncRevoke(id);
      if (!revoked.ok) { if (inv.add) inv.add(id, 1); var fo = fail(revoked.msg || 'Item owner failed'); fo.receipt = makeReceipt('sell', id, false, { reason: 'owner-revoke' }); return fo; }
      if (refund > 0) {
        var paid = false; try { if (ad) { ad(refund, 'shop-sell', id); paid = true; } } catch (e) { }
        if (!paid) { if (inv.add) inv.add(id, 1); syncGrant(id); var fp = fail('Shop offline'); fp.receipt = makeReceipt('sell', id, false, { reason: 'refund-failed', refund: refund }); return fp; }
      }
      delete wearSnapshot[id]; /* sale landed: no rollback restore owed */
      return { ok: true, msg: 'Sold ' + base.name + ' for ' + refund, item: id, refund: refund, receipt: makeReceipt('sell', id, true, { refund: refund }) };
    }
    function owned() {
      var all = inv && inv.all ? inv.all() : {}, out = [];
      Object.keys(all).forEach(function (id) { var c = all[id]; if (hasOwn(BY_ID, id) && typeof c === 'number' && isFinite(c) && Math.floor(c) === c && c > 0) out.push({ id: id, name: BY_ID[id].name, count: c, refund: sellPrice(id) }); });
      return out;
    }
    return {
      type: type, key: key, day: day,
      isBank: function () { return type === 'bank'; },
      stock: function () { return items.map(function (x) { var c = copy(x); c.qty = cleanQty(qtyMap[x.id]); return c; }); },
      qty: function (id) { return cleanQty(qtyMap[id]); },
      buy: buy, sell: sell, owned: owned, receipts: function () { return receipts.slice(); }, saveOk: function () { return lastSaveOk; },
      balance: function () { var b = bal ? bal() : 0; return (typeof b === 'number' && isFinite(b)) ? b : 0; }
    };
  }

  // SPECIALIZED STORES (2026-11-28): each shop building carries ONE store category so players travel
  // between stores. Deterministic from existing building data (recipe + id); world-interiors-v3 signage
  // uses the identical FNV-1a rule so the sign and the menu always agree. No id -> items (prior default).
  var STORE_CATEGORIES = ['items', 'mounts', 'ships', 'health'];
  function storeCategoryFor(b) {
    if (!b) return 'items';
    var r = String(b.recipe || '');
    if (r === 'forge') return 'mounts';
    if (r === 'techlab' || r === 'farm-tower' || r === 'farm-market') return 'health';
    if (r === 'gallery') return 'items';
    var id = String(b.id || ''); if (!id) return 'items';
    return STORE_CATEGORIES[RNG.hashSeed('store-cat|' + id) % STORE_CATEGORIES.length];
  }

  var api = { catalog: catalog, create: create, typeForRecipe: typeForRecipe, typeForMarker: typeForMarker, priceOf: priceOf, sellPrice: sellPrice, TYPES: TYPES, SELL_PCT: SELL_PCT, STORE_CATEGORIES: STORE_CATEGORIES, storeCategoryFor: storeCategoryFor, RACE_SOUVENIR_IDS: RACE_SOUVENIR_IDS };
  root.WorldShops = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
