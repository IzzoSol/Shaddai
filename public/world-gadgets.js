/* world-gadgets.js — GADGETS (owner 2026-10-01: "radars, jet packs, binoculars, scent away for wolves"): bought with Sparks, used from an on-screen quickbar (also works on touch) + keys.
 *
 *   RADAR       (400)  round HUD radar: red blips = enemies, green = your bots, rim blips = beyond range. Toggle  [  (BracketLeft) or the quickbar.
 *   BINOCULARS  (250)  hold ' (Quote) or the quickbar: smooth 3.2x zoom.
 *   JETPACK     (1800) hold Space while airborne (after a 0.3 s grace so normal jumps are untouched): climbs at up to 8 m/s, burns 28 fuel/s of 100, recharges 20/s on the ground.
 *   SCENT-AWAY  (60 each, stack 5) press ; (Semicolon) or the quickbar: 90 s during which wolves mostly ignore you (WorldMobs.setScentless).
 *
 *   VOID RESPIRATOR (900, worn) owner 2026-10-15: breathe in the Void Castle gas. Sets the perks world-realm-zones.js already reads:
 *               mask-gas 1 · resist-poison 0.5 · resist-void 0.2 (ShdInv.setPerk). Passive once bought.
 *   EMP CHARGE  (150 each, stack 3) press . (Period) or the quickbar: 30 m pulse - every dragon in range is STAGGERED 2.5 s and takes 40 storm
 *               (lightning) damage; their resistances still apply.
 *   Pure helpers (tested): radarPlot(blips, me, yaw, rangeM, sizePx, U) · jetStep(state, dt, {airborne, hold, vy}) · zoomK(cur, want, dt) · empHits(dragons, me, rangeU)
 *   Runtime: WorldGadgets.buy(id) · owned() · useScent() · setRadar(on) · setZoom(on) · jetStep(dt, input) · applyFov(camera, dt) · buildUI({getPlayer, getYaw, getBlips, onScent}) · tick(dt)
 * Persistence: localStorage 'shd_gadgets_v1'. Sparks are closed-loop points; this is a SINK.
 */
(function (root) {
  'use strict';
  var U0 = 7 / 1.8, KEY = 'shd_gadgets_v1';
  var CATALOG = [
    { id: 'radar', name: 'Radar', price: 400, key: 'BracketLeft', icon: 'RADAR', note: 'Shows enemies and your bots around you.' },
    { id: 'binoculars', name: 'Electronic Binoculars', price: 250, key: 'Quote', icon: 'SCOPE', note: 'Hold to zoom 3.2x.' },
    { id: 'jetpack', name: 'Jetpack', price: 1800, key: 'Space', icon: 'JET', note: 'Hold Space in the air to climb. 100 fuel, recharges on the ground.' },
    { id: 'scent', name: 'Scent-Away', price: 60, key: 'Semicolon', icon: 'SCENT', stack: 5, note: 'Wolves ignore you for 90 s.' },
    { id: 'respirator', name: 'Respirator', price: 900, icon: 'MASK', wear: true, note: 'Breathe in the Void Castle gas. Gas damage way down, void damage -20%.' },
    { id: 'desert-wrap', name: 'Desert Wrap', price: 700, icon: 'WRAP', wear: true, note: 'Sand-cloth wrap for head and feet. Shrugs off the Searing Sun of the Sand Sea.' },
    { id: 'frost-kit', name: 'Frost Kit', price: 700, icon: 'FROST', wear: true, note: 'Ice cleats + face shield. Walk the Arctic Vault without the Deep Cold sapping you.' },
    { id: 'emp', name: 'EMP', price: 150, key: 'Period', icon: 'EMP', stack: 3, note: '30 m pulse: staggers dragons 2.5 s and hits them for 40 storm damage.' },
    /* ITEMS SHEET (owner 2026-11-28): reward/pickup gear — no invented shop price. Effects hook HP, radar, mobs, dragons, zones and missions. */
    { id: 'tac-computer', name: 'Squad Tactical Computer', icon: 'TAC', rewardOnly: true, note: 'Scans the nearest threat and reads your current mission objective.' },
    { id: 'cell-regen', name: 'Cellular Regenerator', icon: 'REGEN', stack: 3, rewardOnly: true, note: 'Restores HP over 12 s.' },
    { id: 'psi-helmet', name: 'Psi Scram Helmet', icon: 'PSI', wear: true, rewardOnly: true, note: 'Scrambles psi/void pressure. Void damage down.' },
    { id: 'zero-g-pack', name: 'Zero G Backpack', icon: '0G', wear: true, rewardOnly: true, note: 'Caps your fall speed so drops land soft.' },
    { id: 'long-comms', name: 'Long Range Communicator', icon: 'COMMS', rewardOnly: true, note: 'Extends radar range by 60 m.' },
    { id: 'translator', name: 'Translation Unit', icon: 'LANG', rewardOnly: true, note: 'Decodes the nearest enemy signal into plain words.' },
    { id: 'bug', name: 'Bug', icon: 'BUG', stack: 3, rewardOnly: true, note: 'Plant a listening bug. It marks threats on radar.' },
    { id: 'alarm-sensor', name: 'Alarm Sensor', icon: 'ALARM', stack: 3, rewardOnly: true, note: 'Plant a sensor that warns when enemies close in.' },
    { id: 'holoprojector', name: 'Holoprojector', icon: 'HOLO', rewardOnly: true, note: 'Projects a decoy that pulls nearby mobs.' },
    { id: 'cryostasis', name: 'Cryostasis Unit', icon: 'CRYO', stack: 3, rewardOnly: true, note: 'Freezes the nearest mob or staggers a dragon.' },
    { id: 'geiger', name: 'Geiger Counter', icon: 'GEIGER', rewardOnly: true, note: 'Reads realm hazard pressure around you.' },
    { id: 'tac-relay', name: 'Tac Com Relay', icon: 'RELAY', rewardOnly: true, note: 'Extends radar and sensor range.' },
    { id: 'dressing-spray', name: 'Dressing Spray', icon: 'SPRAY', stack: 5, rewardOnly: true, note: 'Quick field dressing. Restores HP now.' },
    { id: 'med-scanner', name: 'Medical Scanner', icon: 'MED', rewardOnly: true, note: 'Reads your HP and the nearest enemy condition.' },
    { id: 'mechandroid', name: 'Mechandroid', icon: 'MECH', rewardOnly: true, note: 'A small companion that zaps the nearest mob.' },
    { id: 'rappel-belt', name: 'Rappelling Belt', icon: 'RAPPEL', wear: true, rewardOnly: true, note: 'Auto-rappels hard falls to a safe descent.' },
    { id: 'gravbelt', name: 'Gravbelt', icon: 'GRAV', wear: true, rewardOnly: true, note: 'Lowers fall speed in the air.' },
    { id: 'holowall', name: 'Holowall', icon: 'WALL', stack: 3, rewardOnly: true, note: 'Raises a short barrier that soaks damage.' },
    { id: 'mil-scanner', name: 'Military Scanner', icon: 'MILSCAN', rewardOnly: true, note: 'Long scan: enemy type, distance and condition.' },
    { id: 'magboots', name: 'Magboots', icon: 'MAG', wear: true, rewardOnly: true, note: 'Magnetic soles cut knockback.' },
    { id: 'rope', name: 'Rope', icon: 'ROPE', stack: 5, rewardOnly: true, note: 'Pulls world pickups from farther away and solves rescue objectives.' },
    /* REALM KEYS (owner 2026-11-28: "secret doors with keys needed from each realm"): one key per realm
       wedge (ids/names from world-layout biomes). Reward-only, no price: each drops from that realm's
       camps through the mobs loot path and opens the castle secret doors that name it. */
    { id: 'key-void', name: 'Deep Void Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Deep Void. Opens castle secret doors that name it.' },
    { id: 'key-desert', name: 'Sand Sea Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Sand Sea. Opens castle secret doors that name it.' },
    { id: 'key-volcano', name: 'Emberfall Key', icon: 'KEY', rewardOnly: true, note: 'Won from Emberfall. Opens castle secret doors that name it.' },
    { id: 'key-forest', name: 'Quill Forest Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Quill Forest. Opens castle secret doors that name it.' },
    { id: 'key-suburb', name: 'Suburbs Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Suburbs. Opens castle secret doors that name it.' },
    { id: 'key-meadow', name: 'Meadowfields Key', icon: 'KEY', rewardOnly: true, note: 'Won from Meadowfields. Opens castle secret doors that name it.' },
    { id: 'key-ocean', name: 'Crystal Sea Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Crystal Sea. Opens castle secret doors that name it.' },
    { id: 'key-darkforest', name: 'Darkforest Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Darkforest. Opens castle secret doors that name it.' },
    { id: 'key-arctic', name: 'Arctic Vault Key', icon: 'KEY', rewardOnly: true, note: 'Won from the Arctic Vault. Opens castle secret doors that name it.' },
    /* RESOURCE ITEMS (2026-11-30): every resource ships with >=3 exits (forge fuel, building, consumable/craft, Marketplace trade). No minted Sparks; no shop price invented (rewardOnly). */
    { id: 'ember-shard', name: 'Ember Shard', icon: 'EMBER', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'building', 'bazaar-trade'], note: 'Hot shard from Emberfall. Forge fuel, building trim, or Marketplace trade.' },
    { id: 'frost-crystal', name: 'Frost Crystal', icon: 'FROSTX', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'consumable', 'bazaar-trade'], note: 'Cold crystal from the Arctic. Forge coolant, chill consumable, or Marketplace trade.' },
    { id: 'storm-cell', name: 'Storm Cell', icon: 'STORM', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'building', 'bazaar-trade'], note: 'Charged cell from storm ground. Forge charge, building power trim, or Marketplace trade.' },
    { id: 'mushroom-cap', name: 'Mushroom Cap', icon: 'SHROOM', stack: 20, rewardOnly: true, exits: ['consumable', 'building', 'bazaar-trade'], note: 'Grove mushroom. Cook it, build with it, or trade it in the Marketplace.' },
    { id: 'crystal-shard', name: 'Crystal Shard', icon: 'CRYS', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'building', 'bazaar-trade'], note: 'Crystal forest shard. Forge inlay, building glass, or Marketplace trade.' },
    { id: 'bloodwood-bark', name: 'Bloodwood Bark', icon: 'BARK', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'building', 'consumable', 'bazaar-trade'], note: 'Red bark. Forge fuel, building timber, dye consumable, or Marketplace trade.' },
    { id: 'sulfur-crystal', name: 'Sulfur Crystal', icon: 'SULF', stack: 20, rewardOnly: true, exits: ['forge-fuel', 'consumable', 'bazaar-trade'], note: 'Barrens sulfur. Forge fuel, field consumable, or Marketplace trade.' },
    { id: 'mirror-shard', name: 'Mirror Shard', icon: 'MIRR', stack: 20, rewardOnly: true, exits: ['building', 'consumable', 'bazaar-trade'], note: 'Steppe mirror shard. Building mirror, signal consumable, or Marketplace trade.' }
  ];
  function exitsFor(id) { var c = byId[id]; return c && c.exits ? c.exits.slice() : []; }
  var EXIT_LABELS = { 'forge-fuel': 'forge fuel', 'building': 'building material', 'consumable': 'field consumable', 'bazaar-trade': 'Marketplace trade' };
  function exitLabel(kind) { return EXIT_LABELS[kind] || kind; }
  // Plain read of every resource you carry: what it is and where it can go.
  function resourceReads() {
    return CATALOG.filter(function (c) { return c.exits; }).map(function (c) {
      return { id: c.id, name: c.name, count: count(c.id), exits: c.exits.map(exitLabel),
        text: c.name + ' x' + count(c.id) + ' — goes to: ' + c.exits.map(exitLabel).join(', ') };
    });
  }
  // Spend a resource at one of its declared exits (forge fuel, building,
  // consumable). Transactional through revoke: a failed save keeps the item.
  // Marketplace trade is NOT a spend — selling pays Sparks through the shops sell
  // path, so it is refused here to keep value from being destroyed silently.
  // No Sparks move here; gameplay resources never mint Sparks.
  function spend(id, n, why) {
    var c = byId[id]; if (!c || !c.exits) return { ok: false, msg: 'Not a resource item' };
    n = Math.max(1, Math.round(+n || 1));
    if (why === 'bazaar-trade') return { ok: false, msg: c.name + ' trades in the Marketplace — sell it there, it is not spent here' };
    if (c.exits.indexOf(why) < 0) return { ok: false, msg: c.name + ' cannot go to ' + exitLabel(why || '') + ' — exits: ' + c.exits.map(exitLabel).join(', ') };
    if (count(id) < n) return { ok: false, msg: 'Need ' + n + ' ' + c.name + ' — you have ' + count(id) };
    var r = revoke(id, n);
    if (!r.ok) return { ok: false, msg: r.msg, receipt: r.receipt };
    var msg = 'Spent ' + n + ' ' + c.name + ' as ' + exitLabel(why) + ' — ' + count(id) + ' left';
    toast(msg);
    return { ok: true, msg: msg, left: count(id), receipt: makeReceipt('spend', id, count(id) + n, count(id), true, { why: why }) };
  }
  var REALM_KEYS = ['key-void', 'key-desert', 'key-volcano', 'key-forest', 'key-suburb', 'key-meadow', 'key-ocean', 'key-darkforest', 'key-arctic'];
  function keyName(id) { var c = byId[id]; return c ? c.name : id; }
  var EMP = { rangeM: 30, stagger: 2.5, dmg: 40 };
  /* pure: which dragons an EMP at me hits. dragons = [{id, f:{x,z}, defeated, ridden}], rangeU in world units */
  function empHits(dragons, me, rangeU) {
    var out = []; (dragons || []).forEach(function (d) { if (!d || d.defeated || d.ridden || !d.f) return; var dx = d.f.x - me.x, dz = d.f.z - me.z; if (dx * dx + dz * dz <= rangeU * rangeU) out.push(d.id); }); return out;
  }
  var JET = { accel: 26, vmax: 8, drain: 28, regen: 20, fuelMax: 100, grace: 0.3, empty: 1.0 }, ZOOM = { mul: 3.2, rate: 7 }, SCENT_S = 90, RADAR_M = 120;
  var byId = {}; CATALOG.forEach(function (c) { byId[c.id] = c; });
  function load() { try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && j.owned) return j; } catch (e) { } return { owned: {}, counts: {}, scent: 0, emp: 0, radarOn: true }; }
  var S = load(); S.counts = S.counts || {}; S.fuel = JET.fuelMax; S.airT = 0; S.lockT = 0; S.zoomK = 0; S.zoomWant = false; S.scentUntil = 0;
  S.regenUntil = 0; S.regenPerS = 0; S.holowallUntil = 0; S.holowallHp = 0; S.decoy = null; S.bugs = []; S.alarms = []; S.mechUntil = 0; S.mechCd = 0; S.lastScan = null;
  var lastSaveOk = true, receipts = [];
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify({ owned: S.owned, counts: S.counts, scent: S.scent, emp: S.emp || 0, radarOn: S.radarOn })); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
  function makeReceipt(action, id, before, after, ok, extra) { var r = { action: action, item: id, before: before, after: after, ok: !!ok, saveOk: lastSaveOk, at: Date.now() }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
  /* lane 15R8: re-read persisted ownership after an account switch / saves hydrate so in-memory state follows the current
     user's (shim-scoped) key instead of the prior account's — mirrors ShdInv._reload. Transient timers reset like a fresh load. */
  function reload() { var fresh = load(); S.owned = fresh.owned || {}; S.counts = fresh.counts || {}; S.scent = fresh.scent || 0; S.emp = fresh.emp || 0; S.radarOn = fresh.radarOn !== false; S.scentUntil = 0; S.regenUntil = 0; S.regenPerS = 0; S.holowallUntil = 0; S.holowallHp = 0; S.decoy = null; S.bugs = []; S.alarms = []; S.mechUntil = 0; S.mechCd = 0; S.lastScan = null; renderBar(); return S; }
  function toast(m) { if (root.Navi && root.Navi.toast) root.Navi.toast(m); }
  function refreshEquip() { try { if (root.__equipAgentGear) root.__equipAgentGear(); } catch (e) { } }   // sheet visuals follow ownership mid-session, not just on body swaps

  // ---------- pure helpers ----------
  /* world blips -> radar pixels. Forward (the player's facing) is UP. yaw: 0 = +z, clockwise (the world's heading convention). Beyond range = clamped to the rim, edge:true. */
  function radarPlot(blips, me, yaw, rangeM, sizePx, U) {
    U = U || U0; var half = sizePx / 2, out = [], sy = Math.sin(yaw), cy = Math.cos(yaw);
    for (var i = 0; i < blips.length; i++) {
      var b = blips[i], dx = (b.x - me.x) / U, dz = (b.z - me.z) / U;
      var fwd = dx * sy + dz * cy, right = -dx * cy + dz * sy;              // metres ahead / to the right of where you face (heading 0 = +z = south, so your right hand is west = -x)
      var d = Math.hypot(fwd, right), k = d > rangeM ? rangeM / d : 1, edge = d > rangeM;
      out.push({ x: half + right * k / rangeM * half * 0.92, y: half - fwd * k / rangeM * half * 0.92, kind: b.kind || 'enemy', type: b.type || '', edge: edge, d: d });
    }
    return out;
  }
  function jetStep(st, dt, inp) {   // st = {fuel, airT, lockT}; inp = {airborne, hold, vy (m/s)} -> {vy, burning, fuel}
    var vy = inp.vy || 0, burning = false;
    st.lockT = Math.max(0, st.lockT - dt);
    if (inp.airborne && inp.hold) st.airT += dt; else st.airT = 0;
    if (inp.airborne && inp.hold && st.airT >= JET.grace && st.fuel > 0 && st.lockT <= 0) {
      burning = true; vy = Math.min(JET.vmax, vy + JET.accel * dt); st.fuel = Math.max(0, st.fuel - JET.drain * dt); if (st.fuel <= 0) st.lockT = JET.empty;
    } else if (!inp.airborne) st.fuel = Math.min(JET.fuelMax, st.fuel + JET.regen * dt);
    return { vy: vy, burning: burning, fuel: st.fuel };
  }
  function zoomK(cur, want, dt) { var tgt = want ? 1 : 0; return cur + (tgt - cur) * Math.min(1, ZOOM.rate * dt); }

  // ---------- runtime ----------
  function count(id) { if (id === 'scent') return S.scent || 0; if (id === 'emp') return S.emp || 0; return S.counts[id] || 0; }
  function setCount(id, n) { n = Math.max(0, Math.round(n || 0)); if (id === 'scent') S.scent = n; else if (id === 'emp') S.emp = n; else S.counts[id] = n; if (n > 0) S.owned[id] = 1; else delete S.owned[id]; }
  function has(id) { var c = byId[id]; if (c && c.stack) return count(id) > 0; return !!S.owned[id]; }
  function owned() { return CATALOG.filter(function (c) { return has(c.id); }).map(function (c) { return c.id; }); }
  function invCount(id) { return root.ShdInv && root.ShdInv.get ? Math.max(0, +root.ShdInv.get(id) || 0) : null; }
  function invAdd(id, n) {
    if (!root.ShdInv || !root.ShdInv.add) return true; // standalone gadget store remains usable in tests/offline harnesses
    var before = invCount(id);
    try { root.ShdInv.add(id, n || 1); } catch (e) { return false; }
    return invCount(id) >= before + (n || 1) && (!root.ShdInv.saveOk || root.ShdInv.saveOk());
  }
  function invTake(id, n) {
    if (!root.ShdInv || !root.ShdInv.take) return true;
    var before = invCount(id), took = false;
    try { took = root.ShdInv.take(id, n || 1); } catch (e) { return false; }
    return !!took && invCount(id) <= before - (n || 1) && (!root.ShdInv.saveOk || root.ShdInv.saveOk());
  }
  function restoreGadget(id, beforeCount, beforeOwned) { if (beforeCount > 0) setCount(id, beforeCount); else { setCount(id, 0); if (beforeOwned) S.owned[id] = 1; } }
  function grant(id, n, opts) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown gadget' }; opts = opts || {}; n = Math.max(1, Math.round(n || 1));
    var before = c.stack ? count(id) : (has(id) ? 1 : 0), beforeOwned = !!S.owned[id];
    if (c.stack) { var room = c.stack - count(id); if (room <= 0) return { ok: false, msg: 'You carry the maximum (' + c.stack + ')', receipt: makeReceipt('grant', id, before, before, false, { reason: 'carry-max' }) }; n = Math.min(n, room); setCount(id, count(id) + n); }
    else { if (has(id)) return { ok: false, msg: 'Already owned', receipt: makeReceipt('grant', id, before, before, false, { reason: 'already-owned' }) }; S.owned[id] = 1; }
    var after = c.stack ? count(id) : 1;
    if (!opts.fromInventory && !invAdd(id, n)) { restoreGadget(id, before, beforeOwned); save(); renderBar(); refreshEquip(); return { ok: false, msg: 'Inventory storage failed', receipt: makeReceipt('grant', id, before, before, false, { reason: 'inventory-mirror' }) }; }
    if (c.wear) wearGear(c.id);
    if (!save()) { if (!opts.fromInventory) invTake(id, n); restoreGadget(id, before, beforeOwned); refreshWear(); renderBar(); refreshEquip(); return { ok: false, msg: 'Gadget storage failed', receipt: makeReceipt('grant', id, before, before, false, { reason: 'gadget-save' }) }; }
    renderBar(); refreshEquip(); return { ok: true, msg: c.name + ' ready', n: n, receipt: makeReceipt('grant', id, before, after, true) };
  }
  function revoke(id, n, opts) {
    var c = byId[id]; if (!c || !has(id)) return { ok: false, msg: 'Not owned' }; opts = opts || {}; n = Math.max(1, Math.round(n || 1));
    var before = c.stack ? count(id) : 1, beforeOwned = !!S.owned[id];
    if (c.stack) setCount(id, count(id) - n); else delete S.owned[id];
    var after = c.stack ? count(id) : 0;
    if (!opts.fromInventory && !invTake(id, n)) { restoreGadget(id, before, beforeOwned); refreshWear(); save(); renderBar(); refreshEquip(); return { ok: false, msg: 'Inventory storage failed', receipt: makeReceipt('revoke', id, before, before, false, { reason: 'inventory-mirror' }) }; }
    refreshWear();
    if (!save()) { if (!opts.fromInventory) invAdd(id, n); restoreGadget(id, before, beforeOwned); refreshWear(); renderBar(); refreshEquip(); return { ok: false, msg: 'Gadget storage failed', receipt: makeReceipt('revoke', id, before, before, false, { reason: 'gadget-save' }) }; }
    renderBar(); refreshEquip(); return { ok: true, msg: c.name + ' removed', receipt: makeReceipt('revoke', id, before, after, true) };
  }
  function syncFromInventory() {
    var I = root.ShdInv; if (!I || !I.get) return { ok: false, msg: 'No inventory' }; var changed = [], failures = [];
    CATALOG.forEach(function (c) {
      var invN = Math.max(0, +I.get(c.id) || 0), gN = c.stack ? count(c.id) : (has(c.id) ? 1 : 0);
      if (invN > gN) { var r = grant(c.id, invN - gN, { fromInventory: true }); if (r.ok) changed.push(c.id); else failures.push(c.id); }
      else if (gN > invN) { if (invAdd(c.id, gN - invN)) changed.push(c.id); else failures.push(c.id); }
    });
    refreshWear();   // reconciliation must also heal wear perks (owned item + lost/stale perks = unprotected otherwise; lane 15R6)
    return { ok: failures.length === 0, changed: changed, failures: failures };
  }
  function buy(id) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown gadget' };
    if (c.rewardOnly) return { ok: false, msg: c.name + ' is found in the world or earned on missions' };
    if (c.stack && count(id) >= c.stack) return { ok: false, msg: 'You carry the maximum (' + c.stack + ')' };
    if (!c.stack && has(id)) return { ok: false, msg: 'Already owned' };
    var sp = root.ShdSparks; if (!sp || !sp.spend || !sp.spend(c.price, 'gadget', id)) return { ok: false, msg: 'Needs ' + c.price + ' Sparks' };
    var r = grant(id, 1);
    if (!r.ok) { var refunded = false; try { if (sp.add) { sp.add(c.price, 'gadget-refund', id); refunded = true; } } catch (e) { } r.refunded = refunded; if (refunded) r.msg = 'Could not store item. Refunded.'; }
    return r;
  }
  var hooks = { onScent: null };
  function consume(id) {
    if (!has(id)) return false;
    var before = count(id);
    setCount(id, before - 1);
    if (!invTake(id, 1)) { setCount(id, before); save(); renderBar(); return false; }
    if (!save()) { invAdd(id, 1); setCount(id, before); renderBar(); return false; }
    makeReceipt('consume', id, before, count(id), true); renderBar(); return true;
  }
  function useScent() {
    if (S.scent <= 0) return { ok: false, msg: 'No Scent-Away left' }; consume('scent'); S.scentUntil = Date.now() + SCENT_S * 1000; save();
    if (hooks.onScent) hooks.onScent(SCENT_S); if (root.__mobs && root.__mobs.setScentless) root.__mobs.setScentless(SCENT_S);
    if (root.__wildlife && root.__wildlife.setScentless) root.__wildlife.setScentless(SCENT_S);   // lane C: forest/wilderness wolves too, not just camp mobs
    if (root.WorldBuffs && root.WorldBuffs.add) root.WorldBuffs.add('scentless');   // lane C: visible timed buff (HUD/Nodes list)
    renderBar(); toast('Scent-Away: wolves will ignore you for ' + SCENT_S + ' s'); return { ok: true, msg: 'Scent masked' };
  }
  // passive realm gear: the perks world-realm-zones.js reads (never lowers a better perk you already have)
  var WEAR = { respirator: { 'mask-gas': 1, 'resist-poison': 0.5, 'resist-void': 0.2 },
    'desert-wrap': { 'mask-wrap': 1, 'resist-sun': 0.5 },
    'frost-kit': { 'mask-arctic': 3, 'resist-cold': 0.4 },
    'psi-helmet': { 'psi-scram': 1, 'resist-void': 0.35 },
    'zero-g-pack': { 'zero-g': 1 },
    'rappel-belt': { 'rappel': 1 },
    'gravbelt': { 'gravbelt': 1 },
    'magboots': { 'magboots': 1 } };
  function wearGear(id) {
    var I = root.ShdInv, w = WEAR[id]; if (!I || !I.setPerk || !w) return false;
    Object.keys(w).forEach(function (k) { if (!((+I.perk(k) || 0) >= w[k])) I.setPerk(k, w[k]); }); return true;
  }
  function refreshWear() {
    var I = root.ShdInv; if (!I || !I.setPerk) return false; var best = {};
    Object.keys(WEAR).forEach(function (id) { if (!has(id)) return; Object.keys(WEAR[id]).forEach(function (k) { best[k] = Math.max(best[k] || 0, WEAR[id][k]); }); });
    Object.keys(WEAR).forEach(function (id) { Object.keys(WEAR[id]).forEach(function (k) { I.setPerk(k, best[k] || 0); }); });
    return true;
  }
  function wearRespirator() { return wearGear('respirator'); }
  function useEmp(me) {
    if ((S.emp || 0) <= 0) return { ok: false, msg: 'No EMP charges left' };
    var D = root.__worldDragons, U = (ui && ui.U) || U0, P = me || (ui && ui.getPlayer && ui.getPlayer() && ui.getPlayer().pos);
    consume('emp');
    var hits = (D && P) ? empHits(D.dragons, P, EMP.rangeM * U) : [];
    hits.forEach(function (id) { var d = D.dragons.filter(function (x) { return x.id === id; })[0]; if (d) d.staggerT = Math.max(d.staggerT || 0, EMP.stagger); try { D.damage(id, EMP.dmg, null, 'lightning'); } catch (e) { } });
    if (root.__hitfx && root.__hitfx.flash) try { root.__hitfx.flash('#5fe0ff'); } catch (e) { }
    toast(hits.length ? 'EMP: ' + hits.length + ' dragon' + (hits.length > 1 ? 's' : '') + ' staggered' : 'EMP fired - nothing in range');
    noteUse('emp', { hits: hits.length }); return { ok: true, hits: hits };
  }
  function hasRadar() { return has('radar') || has('tac-computer') || has('mil-scanner'); }
  function radarRange() { var r = RADAR_M; if (has('long-comms')) r += 60; if (has('tac-relay')) r += 60; if (has('mil-scanner')) r += 40; return r; }
  function setRadar(on) { if (!hasRadar()) return false; S.radarOn = !!on; save(); renderBar(); return S.radarOn; }
  function setZoom(on) { var was = S.zoomWant; S.zoomWant = !!on && has('binoculars'); if (S.zoomWant && !was) noteUse('binoculars', {}); }   // zoom-up counts as a use on both paths (quickbar toggle + Quote key); zoom-down does not
  function jet(dt, input) { if (!has('jetpack')) return { vy: input.vy || 0, burning: false, fuel: S.fuel }; return jetStep(S, dt, input); }
  function fallStep(vy, dt, input) {
    input = input || {}; vy = +vy || 0;
    if (!input.airborne || vy >= 0) return { vy: vy, slowed: false };
    var cap = null;
    if (has('zero-g-pack')) cap = -3.5;
    else if (has('gravbelt')) cap = -5;
    else if (has('rappel-belt')) cap = -6;
    if (cap == null || vy >= cap) return { vy: vy, slowed: false };
    var nv = Math.min(cap, vy + (cap - vy) * Math.min(1, 5 * Math.max(0, dt || 0)));
    return { vy: nv, slowed: true, cap: cap };
  }
  function knockbackScale() { return has('magboots') ? 0.35 : 1; }
  function absorb(dmg) {
    if (!(dmg > 0)) return dmg;
    if (S.holowallHp > 0 && Date.now() < S.holowallUntil) { var soak = Math.min(S.holowallHp, dmg); S.holowallHp -= soak; if (S.holowallHp <= 0) S.holowallUntil = 0; return dmg - soak; }
    return dmg;
  }
  function playerPos(ctx) { return (ctx && (ctx.pos || ctx.me)) || (ui && ui.getPlayer && ui.getPlayer()) || null; }
  function blipsFor(ctx) {
    var P = playerPos(ctx); if (!P) return [];
    if (ctx && ctx.blips) return ctx.blips;
    var U = (ui && ui.U) || U0, r = radarRange() * U;
    if (ui && ui.getBlips) return ui.getBlips(P, r) || [];
    if (root.__mobs && root.__mobs.blips) return root.__mobs.blips(P, r) || [];
    return [];
  }
  function nearestBlip(ctx) {
    var P = playerPos(ctx); if (!P) return null; var U = (ui && ui.U) || U0, best = null, bd = Infinity;
    blipsFor(ctx).forEach(function (b) { if (!b || b.kind === 'bot') return; var d = Math.hypot(b.x - P.x, b.z - P.z) / U; if (d < bd) { bd = d; best = { x: b.x, z: b.z, kind: b.kind || 'enemy', type: b.type || '', hp: b.hp, max: b.max, distM: Math.round(d), bearing: Math.atan2(b.x - P.x, b.z - P.z) }; } });
    return best;
  }
  function hpNow(ctx) { if (ctx && ctx.hp != null) return ctx.hp; return root.__playerHP == null ? 100 : root.__playerHP; }
  function setHp(ctx, v) { v = Math.max(0, Math.min(100, v)); if (ctx && ctx.setHP) ctx.setHP(v); else root.__playerHP = v; return v; }
  function noteUse(id, data) { try { if (root.WorldQuests && root.WorldQuests.noteMission) root.WorldQuests.noteMission('use', Object.assign({ item: id }, data || {})); } catch (e) { } }
  function scan(id, ctx) {
    var near = nearestBlip(ctx), hp = hpNow(ctx), msg = 'Scan clear';
    if (near) msg = (near.type || near.kind) + ' ' + near.distM + ' m away';
    if (id === 'med-scanner') msg = 'HP ' + Math.round(hp) + '/100' + (near ? ' · ' + (near.type || 'enemy') + (near.hp != null ? ' ' + Math.round(near.hp) + '/' + Math.round(near.max || near.hp) + ' HP' : ' ' + near.distM + ' m') : ' · no enemy in range');
    if (id === 'translator') msg = near ? 'Signal decoded: ' + (near.type || 'unknown') + ' is ' + (near.distM < 12 ? 'closing in' : near.distM < 40 ? 'tracking you' : 'holding its ground') : 'No signal to translate';
    if (id === 'tac-computer') { var obj = ''; try { obj = root.WorldQuests && root.WorldQuests.currentObjective ? root.WorldQuests.currentObjective() : ''; } catch (e) { } msg = 'TAC: ' + msg + (obj ? ' · Objective: ' + obj : ''); }
    if (id === 'geiger') { var z = (ctx && ctx.zone) || (root.__realmZones && root.__realmZones.state && root.__realmZones.state()); var zid = z && (z.zone || z.realm) || 'open ground'; var hot = /lava|gas|void|ember|arctic|desert/.test(zid); msg = 'Geiger: ' + zid + (hot ? ' - hazard pressure detected' : ' - background level'); }
    S.lastScan = { id: id, near: near, msg: msg, at: Date.now() }; toast(msg); noteUse(id, { near: near }); return { ok: true, msg: msg, near: near, hp: hp };
  }
  function use(id, ctx) {
    ctx = ctx || {}; var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown gadget' }; if (!has(id)) return { ok: false, msg: c.name + ' not owned' };
    var P = playerPos(ctx), now = Date.now(), r;
    if (id === 'radar') { setRadar(!S.radarOn); return { ok: true, msg: 'Radar ' + (S.radarOn ? 'on' : 'off') }; }
    if (id === 'binoculars') { setZoom(!S.zoomWant); renderBar(); return { ok: true, msg: 'Binoculars ' + (S.zoomWant ? 'up' : 'down') }; }
    if (id === 'scent') return useScent();
    if (id === 'emp') return useEmp(P);
    if (id === 'dressing-spray') { if (hpNow(ctx) >= 100) return { ok: false, msg: 'HP already full' }; consume(id); r = setHp(ctx, hpNow(ctx) + 12); toast('Dressing Spray: HP ' + Math.round(r)); noteUse(id, {}); return { ok: true, msg: 'HP ' + Math.round(r), hp: r }; }
    if (id === 'cell-regen') { if (hpNow(ctx) >= 100) return { ok: false, msg: 'HP already full' }; consume(id); S.regenUntil = now + 12000; S.regenPerS = 3; toast('Cellular Regenerator running'); noteUse(id, {}); return { ok: true, msg: 'Regenerating', until: S.regenUntil }; }
    if (id === 'bug' || id === 'alarm-sensor') {
      if (!P) return { ok: false, msg: 'No position' }; consume(id);
      var sensor = { x: P.x, z: P.z, at: now, kind: id }; if (id === 'bug') S.bugs.push(sensor); else S.alarms.push(sensor);
      toast(c.name + ' planted'); noteUse(id, { x: P.x, z: P.z }); return { ok: true, msg: c.name + ' planted', sensor: sensor };
    }
    if (id === 'holoprojector') { if (!P) return { ok: false, msg: 'No position' }; S.decoy = { x: P.x, z: P.z, until: now + 12000 }; if (root.__mobs && root.__mobs.setDecoy) root.__mobs.setDecoy(S.decoy, 12); toast('Holoprojector decoy live'); noteUse(id, {}); return { ok: true, msg: 'Decoy live', decoy: S.decoy }; }
    if (id === 'cryostasis') {
      if (!P) return { ok: false, msg: 'No position' }; var hit = false;
      if (root.__mobs && root.__mobs.freezeNearest) hit = root.__mobs.freezeNearest(P, 24, 4);
      if (!hit && root.__worldDragons) { var hits = empHits(root.__worldDragons.dragons, P, 24 * ((ui && ui.U) || U0)); hits.forEach(function (did) { var d = root.__worldDragons.dragons.filter(function (x) { return x.id === did; })[0]; if (d) { d.staggerT = Math.max(d.staggerT || 0, 4); hit = true; } }); }
      if (!hit && ctx.freeze) hit = ctx.freeze(P);
      if (!hit) return { ok: false, msg: 'Nothing in cryo range' };
      consume(id); toast('Cryostasis: target frozen'); noteUse(id, {}); return { ok: true, msg: 'Target frozen' };
    }
    if (id === 'holowall') { consume(id); S.holowallHp = 40; S.holowallUntil = now + 10000; toast('Holowall up'); noteUse(id, {}); return { ok: true, msg: 'Holowall up', hp: S.holowallHp }; }
    if (id === 'mechandroid') { S.mechUntil = now + 30000; S.mechCd = 0; toast('Mechandroid deployed'); noteUse(id, {}); return { ok: true, msg: 'Mechandroid deployed', until: S.mechUntil }; }
    if (id === 'rope') { var pulled = 0; if (root.__mobs && root.__mobs.pullPickups && P) pulled = root.__mobs.pullPickups(P, 18); toast(pulled ? 'Rope pulled ' + pulled + ' pickup' + (pulled > 1 ? 's' : '') : 'Rope ready'); noteUse(id, { pulled: pulled }); return { ok: true, msg: 'Rope ready', pulled: pulled }; }
    if (id === 'tac-computer' || id === 'mil-scanner' || id === 'med-scanner' || id === 'translator' || id === 'geiger') return scan(id, ctx);
    if (c.wear) { wearGear(id); return { ok: true, msg: c.name + ' on' }; }
    if (id === 'long-comms' || id === 'tac-relay') { toast(c.name + ': radar ' + radarRange() + ' m'); noteUse(id, {}); return { ok: true, msg: 'Radar range ' + radarRange() + ' m', rangeM: radarRange() }; }
    if (id === 'mushroom-cap') { // consumable exit: eat it for the existing Rested food buff — no new numbers
      var B = root.WorldBuffs; if (!B || !B.add || !B.DEFS || !B.DEFS.rested) return { ok: false, msg: 'Mushroom Cap needs the food system — nothing spent' };
      var sr = spend(id, 1, 'consumable'); if (!sr.ok) return sr;
      B.add('rested'); var em = 'Ate a Mushroom Cap — ' + B.DEFS.rested.name + ' (' + B.DEFS.rested.note + ') · ' + sr.left + ' left'; toast(em); noteUse(id, {}); return { ok: true, msg: em, buff: 'rested' };
    }
    if (c.exits) { var rm = c.name + ' x' + count(id) + ' — goes to: ' + c.exits.map(exitLabel).join(', ') + '. Nothing spent.'; toast(rm); return { ok: true, msg: rm, resource: true }; }
    return { ok: true, msg: c.name + ' ready' };
  }
  var baseFov = null;
  function applyFov(camera, dt) {
    S.zoomK = zoomK(S.zoomK, S.zoomWant, dt);
    if (S.zoomK > 0.002) { if (baseFov == null) baseFov = camera.fov; camera.fov = baseFov / (1 + (ZOOM.mul - 1) * S.zoomK); camera.updateProjectionMatrix(); }
    else if (baseFov != null) { camera.fov = baseFov; camera.updateProjectionMatrix(); baseFov = null; }
  }

  // ---------- UI: quickbar + radar ----------
  var bar = null, radar = null, rctx = null, ui = null, acc = 0;
  function renderBar() {
    if (!bar) return; var ids = owned(), h = '';
    CATALOG.forEach(function (c) {
      if (ids.indexOf(c.id) < 0) return; var on = c.id === 'radar' ? S.radarOn : c.id === 'binoculars' ? S.zoomWant : false;
      var extra = c.stack ? ' x' + count(c.id) : c.wear ? ' ON' : c.id === 'jetpack' ? ' ' + Math.round(S.fuel) + '%' : '';
      h += '<button data-g="' + c.id + '" title="' + c.name + ' - ' + c.note + '" style="pointer-events:auto;cursor:pointer;margin:2px;padding:5px 9px;border-radius:8px;border:1px solid ' + (on ? '#00ff9c' : '#3a5a6a') + ';background:' + (on ? 'rgba(0,255,156,.22)' : 'rgba(8,14,26,.82)') + ';color:#e9f4ee;font:700 11px Rajdhani,sans-serif;letter-spacing:.06em">' + c.icon + extra + '</button>';
    });
    bar.innerHTML = h;
  }
  function buildUI(o) {
    if (typeof document === 'undefined') return null; ui = o || {}; hooks.onScent = ui.onScent || null;
    bar = document.createElement('div'); bar.id = 'gadgetBar'; bar.style.cssText = 'position:fixed;left:14px;top:340px;z-index:7400;display:flex;flex-direction:column;align-items:flex-start;pointer-events:none';
    radar = document.createElement('canvas'); radar.width = radar.height = 132; radar.style.cssText = 'position:fixed;left:14px;top:200px;z-index:7400;pointer-events:none;border-radius:50%;display:none'; rctx = radar.getContext('2d');
    document.body.appendChild(radar); document.body.appendChild(bar);
    bar.addEventListener('click', function (e) { var t = e.target.closest('[data-g]'); if (!t) return; var id = t.getAttribute('data-g'); var r = use(id); if (r && !r.ok) toast(r.msg); renderBar(); });
    addEventListener('keydown', function (e) { if (e.repeat || /input|textarea|select/i.test((document.activeElement || {}).tagName || '')) return; if (e.code === 'BracketLeft') setRadar(!S.radarOn); else if (e.code === 'Semicolon') { var r = useScent(); if (!r.ok) toast(r.msg); } else if (e.code === 'Period') { var re = useEmp(); if (!re.ok) toast(re.msg); } else if (e.code === 'Quote') { setZoom(true); renderBar(); } });
    addEventListener('keyup', function (e) { if (e.code === 'Quote') { setZoom(false); renderBar(); } });
    renderBar(); return { bar: bar, radar: radar };
  }
  function drawRadar() {
    if (!radar || !hasRadar() || !S.radarOn || !ui || !ui.getPlayer) { if (radar) radar.style.display = 'none'; return; }
    radar.style.display = 'block'; var P = ui.getPlayer(), yaw = ui.getYaw ? ui.getYaw() : 0, size = radar.width, h = size / 2, c = rctx; if (!P) return;
    c.clearRect(0, 0, size, size); c.fillStyle = 'rgba(4,10,20,.72)'; c.beginPath(); c.arc(h, h, h - 1, 0, 6.283); c.fill(); c.strokeStyle = 'rgba(0,255,156,.55)'; c.lineWidth = 2; c.stroke();
    c.strokeStyle = 'rgba(0,255,156,.2)'; c.lineWidth = 1; [0.33, 0.66].forEach(function (k) { c.beginPath(); c.arc(h, h, (h - 3) * k, 0, 6.283); c.stroke(); }); c.beginPath(); c.moveTo(h, 4); c.lineTo(h, size - 4); c.moveTo(4, h); c.lineTo(size - 4, h); c.stroke();
    var rangeM = radarRange(), blips = ui.getBlips ? ui.getBlips(P, rangeM * (ui.U || U0)) : [];
    S.bugs.forEach(function (s) { blips.push({ x: s.x, z: s.z, kind: 'sensor', type: 'bug' }); });
    S.alarms.forEach(function (s) { blips.push({ x: s.x, z: s.z, kind: 'sensor', type: 'alarm' }); });
    if (S.decoy && Date.now() < S.decoy.until) blips.push({ x: S.decoy.x, z: S.decoy.z, kind: 'decoy', type: 'holo' });
    var pl = radarPlot(blips, P, yaw, rangeM, size, ui.U || U0);
    pl.forEach(function (b) { c.globalAlpha = b.edge ? 0.45 : 1; c.fillStyle = b.kind === 'bot' ? '#00ff9c' : b.kind === 'boss' ? '#ffcf4a' : b.kind === 'sensor' ? '#27e0ff' : b.kind === 'decoy' ? '#b98cff' : '#ff4a5e'; c.beginPath(); c.arc(b.x, b.y, b.kind === 'boss' ? 4.5 : 3, 0, 6.283); c.fill(); }); c.globalAlpha = 1;
    c.fillStyle = '#e8f6ff'; c.beginPath(); c.moveTo(h, h - 6); c.lineTo(h - 4, h + 4); c.lineTo(h + 4, h + 4); c.closePath(); c.fill();
  }
  function tick(dt, ctx) {
    var now = Date.now();
    if (S.regenUntil > now && S.regenPerS > 0) setHp(ctx, hpNow(ctx) + S.regenPerS * dt); else if (S.regenUntil) { S.regenUntil = 0; S.regenPerS = 0; }
    if (S.holowallUntil && now >= S.holowallUntil) { S.holowallUntil = 0; S.holowallHp = 0; }
    if (S.decoy && now >= S.decoy.until) S.decoy = null;
    if (S.mechUntil > now) {
      S.mechCd -= dt; var P = playerPos(ctx);
      if (S.mechCd <= 0 && P && root.__mobs && root.__mobs.boltHit) { var near = nearestBlip(ctx); if (near && near.distM <= 28) { root.__mobs.boltHit(P, { x: near.x - P.x, z: near.z - P.z }, 32 * ((ui && ui.U) || U0), 8); S.mechCd = 2.5; } else S.mechCd = 0.5; }
    }
    if (S.alarms.length) {
      var blips = blipsFor(ctx), U = (ui && ui.U) || U0, range = (has('tac-relay') ? 45 : 30) * U;
      S.alarms.forEach(function (a) { if (a.warned && now - a.warned < 8000) return; for (var i = 0; i < blips.length; i++) { var b = blips[i]; if (b.kind !== 'bot' && Math.hypot(b.x - a.x, b.z - a.z) <= range) { a.warned = now; toast('Alarm Sensor: ' + (b.type || 'enemy') + ' closing in'); noteUse('alarm-sensor', { triggered: true, type: b.type || '' }); break; } } });
    }
    acc += dt; if (acc >= 0.1) { acc = 0; drawRadar(); if (bar && has('jetpack')) { var b2 = bar.querySelector('[data-g=jetpack]'); if (b2) b2.textContent = 'JET ' + Math.round(S.fuel) + '%'; } }
  }
  syncFromInventory();
  root.WorldGadgets = { CATALOG: CATALOG, REALM_KEYS: REALM_KEYS, keyName: keyName, exitsFor: exitsFor, exitLabel: exitLabel, resourceReads: resourceReads, spend: spend, JET: JET, ZOOM: ZOOM, SCENT_S: SCENT_S, RADAR_M: RADAR_M, radarPlot: radarPlot, jetStep: jetStep, zoomK: zoomK, buy: buy, grant: grant, revoke: revoke, syncFromInventory: syncFromInventory, receipts: function () { return receipts.slice(); }, saveOk: function () { return lastSaveOk; }, _reload: reload, count: count, owned: owned, has: has, use: use, useScent: useScent, useEmp: useEmp, wearRespirator: wearRespirator, wearGear: wearGear, refreshWear: refreshWear, empHits: empHits, EMP: EMP, setRadar: setRadar, setZoom: setZoom, jet: jet, jetpackOn: function () { return has('jetpack'); }, fallStep: fallStep, knockbackScale: knockbackScale, absorb: absorb, radarRange: radarRange, scan: scan, applyFov: applyFov, buildUI: buildUI, tick: tick, state: function () { return { fuel: S.fuel, scent: S.scent, emp: S.emp || 0, counts: Object.assign({}, S.counts), radarOn: S.radarOn, zoom: S.zoomK, owned: owned(), holowallHp: S.holowallHp, bugs: S.bugs.length, alarms: S.alarms.length, decoy: !!S.decoy, mech: S.mechUntil > Date.now(), lastScan: S.lastScan }; }, _reset: function () { S = { owned: {}, counts: {}, scent: 0, emp: 0, radarOn: true, fuel: JET.fuelMax, airT: 0, lockT: 0, zoomK: 0, zoomWant: false, scentUntil: 0, regenUntil: 0, regenPerS: 0, holowallUntil: 0, holowallHp: 0, decoy: null, bugs: [], alarms: [], mechUntil: 0, mechCd: 0, lastScan: null }; baseFov = null; save(); } };
})(typeof window !== 'undefined' ? window : globalThis);
