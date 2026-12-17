/* world-gear.js — THE ARMORY (owner 2026-10-01: "items upgrades and cosmetics shields etc"): shields that really reduce/absorb damage, upgrade levels, and cosmetics. Bought with Sparks (a SINK).
 *
 *   SHIELDS (equip one):  buckler  -15% damage            (150)   upgrades +5%/level  (max L3)
 *                         tower    -30% damage            (600)   upgrades +4%/level
 *                         aegis    barrier: absorbs 60 dmg, recharges after 25 s untouched   (1500)  upgrades +20 absorb/level
 *   COSMETICS (equip one per slot): halo (head) · aura (body glow colour) · trail (feet)  — visual only, never affect stats
 *   WorldGear.absorb(dmg) -> dmg after shield (host calls it at the top of the damage handler)   WorldGear.tick(dt) (recharge)
 *   WorldGear.buy(id) · equip(id) · unequip(slot) · upgrade(id) · owned() · state() · open() · close()
 *   WorldGear.buildVisuals({THREE, scene, getAvatar}) -> { update(dt), flash() }   (follows the avatar; survives character swaps)
 * Persistence: localStorage 'shd_gear_v1'. Prices/reductions live in CATALOG so tuning is one table.
 */
(function (root) {
  'use strict';
  var CATALOG = [
    { id: 'buckler', slot: 'shield', name: 'Buckler', kind: 'reduce', base: 0.15, per: 0.05, price: 150, up: [200, 400], note: 'Light round shield. -15% damage.' },
    { id: 'tower', slot: 'shield', name: 'Tower Shield', kind: 'reduce', base: 0.30, per: 0.04, price: 600, up: [500, 900], note: 'Heavy plate. -30% damage.' },
    { id: 'aegis', slot: 'shield', name: 'Aegis Barrier', kind: 'barrier', base: 60, per: 20, price: 1500, up: [900, 1600], note: 'Energy barrier: soaks 60 damage, recharges when you are left alone.' },
    { id: 'ember-boots', slot: 'boots', name: 'Ember Boots', kind: 'resist', resist: 0.65, price: 900, note: 'Lava burns 65% slower.' },
    { id: 'halo', slot: 'halo', name: 'Gold Halo', kind: 'cosmetic', price: 300, color: 0xffd36a, note: 'A ring of light above your head.' },
    { id: 'halo-void', slot: 'halo', name: 'Void Halo', kind: 'cosmetic', price: 300, color: 0xb06bff, note: 'Violet ring.' },
    { id: 'aura-emerald', slot: 'aura', name: 'Emerald Aura', kind: 'cosmetic', price: 400, color: 0x00ff9c, note: 'A soft emerald glow around you.' },
    { id: 'aura-ember', slot: 'aura', name: 'Ember Aura', kind: 'cosmetic', price: 400, color: 0xff7a2a, note: 'Warm ember glow.' },
    { id: 'trail-neon', slot: 'trail', name: 'Neon Trail', kind: 'cosmetic', price: 350, color: 0x27e0ff, note: 'Cyan light follows your steps.' }
  ];
  var MAXL = 3, RECHARGE_S = 25, KEY = 'shd_gear_v1';
  /* FORGE RECIPES (2026-11-30): each upgrade step also consumes real resources at their
   * forge-fuel exit (WorldGadgets.spend), so the 2026-11-30 resource items have a real
   * forge consumer. Spark costs are unchanged. Recipe quantities are PROPOSAL values
   * for Israel to tune. Enforced only when WorldGadgets is loaded; standalone gear
   * keeps the Sparks-only path. */
  var RECIPES = {
    'buckler': [{ res: 'bloodwood-bark', n: 1 }, { res: 'ember-shard', n: 1 }],
    'tower': [{ res: 'crystal-shard', n: 1 }, { res: 'sulfur-crystal', n: 1 }],
    'aegis': [{ res: 'storm-cell', n: 1 }, { res: 'frost-crystal', n: 1 }]
  };
  function recipeFor(id) { var L = lvl(id); var r = RECIPES[id]; return r && L >= 1 && L < MAXL ? r[L - 1] : null; }
  function recipeRead(id) {
    var r = recipeFor(id); if (!r) return '';
    var G = root.WorldGadgets, c = G && G.CATALOG ? G.CATALOG.filter(function (x) { return x.id === r.res; })[0] : null;
    var have = G && G.count ? G.count(r.res) : 0;
    return 'Forge needs: ' + r.n + ' ' + (c ? c.name : r.res) + ' (you have ' + have + ')';
  }
  var byId = {}; CATALOG.forEach(function (c) { byId[c.id] = c; });
  function fresh() { return { owned: {}, equipped: {}, barrier: null, sinceHit: 99 }; }
  var S = (function () { try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && j.owned) { j.sinceHit = 99; return j; } } catch (e) { } return fresh(); })();
  var lastSaveOk = true, receipts = [];
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify({ owned: S.owned, equipped: S.equipped, trim: S.trim || null })); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
  function makeReceipt(action, id, before, after, ok, extra) { var r = { action: action, item: id, before: before, after: after, ok: !!ok, saveOk: lastSaveOk, at: Date.now() }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
  function invCount(id) { return root.ShdInv && root.ShdInv.get ? Math.max(0, +root.ShdInv.get(id) || 0) : null; }
  function invAdd(id) { if (!root.ShdInv || !root.ShdInv.add) return true; var before = invCount(id); try { root.ShdInv.add(id, 1); } catch (e) { return false; } return invCount(id) >= before + 1 && (!root.ShdInv.saveOk || root.ShdInv.saveOk()); }
  function invTake(id) { if (!root.ShdInv || !root.ShdInv.take) return true; var before = invCount(id), took = false; try { took = root.ShdInv.take(id, 1); } catch (e) { return false; } return !!took && invCount(id) <= before - 1 && (!root.ShdInv.saveOk || root.ShdInv.saveOk()); }
  function refund(sp, amount, kind, id) { try { if (sp && sp.add) { sp.add(amount, kind, id); return true; } } catch (e) { } return false; }
  function toast(m) { if (root.Navi && root.Navi.toast) root.Navi.toast(m); }
  function lvl(id) { return S.owned[id] || 0; }                       // 0 = not owned, 1..MAXL
  function owned() { return CATALOG.filter(function (c) { return lvl(c.id) > 0; }).map(function (c) { return { id: c.id, level: lvl(c.id), equipped: S.equipped[c.slot] === c.id }; }); }
  function shield() { var id = S.equipped.shield; return id && lvl(id) ? byId[id] : null; }
  function power(c) { return c.base + c.per * (lvl(c.id) - 1); }     // reduction fraction, or barrier hp
  function lavaResist() { var id = S.equipped.boots, c = id && lvl(id) ? byId[id] : null; return c && c.resist ? c.resist : 0; }
  function barrierMax() { var c = shield(); return c && c.kind === 'barrier' ? power(c) : 0; }
  function sync() { var m = barrierMax(); if (!m) S.barrier = null; else if (S.barrier == null || S.barrier > m) S.barrier = m; }
  function grant(id, opts) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown item' }; if (lvl(id)) return { ok: false, msg: 'Already owned', receipt: makeReceipt('grant', id, lvl(id), lvl(id), false, { reason: 'already-owned' }) }; opts = opts || {};
    var beforeEq = S.equipped[c.slot] || null;
    S.owned[id] = 1; if (!S.equipped[c.slot]) S.equipped[c.slot] = id; sync();
    if (!save()) { delete S.owned[id]; if (beforeEq) S.equipped[c.slot] = beforeEq; else delete S.equipped[c.slot]; sync(); return { ok: false, msg: 'Gear storage failed', receipt: makeReceipt('grant', id, 0, 0, false, { reason: 'gear-save' }) }; }
    if (!opts.fromInventory && !invAdd(id)) { delete S.owned[id]; if (beforeEq) S.equipped[c.slot] = beforeEq; else delete S.equipped[c.slot]; sync(); save(); return { ok: false, msg: 'Inventory storage failed', receipt: makeReceipt('grant', id, 0, 0, false, { reason: 'inventory-mirror' }) }; }
    return { ok: true, msg: c.name + ' acquired', receipt: makeReceipt('grant', id, 0, 1, true) };
  }
  function revoke(id, opts) {
    var c = byId[id]; if (!c || !lvl(id)) return { ok: false, msg: 'Not owned' }; opts = opts || {};
    var before = lvl(id), beforeEq = S.equipped[c.slot] || null;
    delete S.owned[id]; if (S.equipped[c.slot] === id) delete S.equipped[c.slot]; sync();
    if (!save()) { S.owned[id] = before; if (beforeEq) S.equipped[c.slot] = beforeEq; sync(); return { ok: false, msg: 'Gear storage failed', receipt: makeReceipt('revoke', id, before, before, false, { reason: 'gear-save' }) }; }
    if (!opts.fromInventory && !invTake(id)) { S.owned[id] = before; if (beforeEq) S.equipped[c.slot] = beforeEq; sync(); save(); return { ok: false, msg: 'Inventory storage failed', receipt: makeReceipt('revoke', id, before, before, false, { reason: 'inventory-mirror' }) }; }
    return { ok: true, msg: c.name + ' removed', receipt: makeReceipt('revoke', id, before, 0, true) };
  }
  function syncFromInventory() {
    var I = root.ShdInv; if (!I || !I.get) return { ok: false, msg: 'No inventory' }; var changed = [], failures = [];
    CATALOG.forEach(function (c) {
      var invN = Math.max(0, +I.get(c.id) || 0);
      if (invN > 0 && !lvl(c.id)) { var r = grant(c.id, { fromInventory: true }); if (r.ok) changed.push(c.id); else failures.push(c.id); }
      else if (lvl(c.id) && invN === 0) { if (invAdd(c.id)) changed.push(c.id); else failures.push(c.id); }
    });
    return { ok: failures.length === 0, changed: changed, failures: failures };
  }
  function buy(id) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown item' }; if (lvl(id)) return { ok: false, msg: 'Already owned' };
    var sp = root.ShdSparks; if (!sp || !sp.spend || !sp.spend(c.price, 'gear', id)) return { ok: false, msg: 'Needs ' + c.price + ' Sparks' };
    var r = grant(id);
    if (!r.ok) { r.refunded = refund(sp, c.price, 'gear-refund', id); if (r.refunded) r.msg = 'Could not store item. Refunded.'; }
    return r;
  }
  function upgrade(id) {
    var c = byId[id]; if (!c || !lvl(id)) return { ok: false, msg: 'Not owned' }; if (c.kind === 'cosmetic') return { ok: false, msg: 'Cosmetics do not upgrade' };
    var L = lvl(id); if (L >= MAXL) return { ok: false, msg: 'Max level' };
    var cost = c.up ? c.up[L - 1] : 0; if (!(cost > 0)) return { ok: false, msg: c.name + ' does not upgrade' };
    // Recipe pre-check: resources are verified BEFORE any Sparks move, so a
    // short recipe spends nothing. Resources themselves are spent only after
    // the level save lands (transactional: failure refunds Sparks, keeps items).
    var rec = recipeFor(id), G = root.WorldGadgets;
    if (rec && G && G.count && G.spend) {
      if (G.count(rec.res) < rec.n) return { ok: false, msg: recipeRead(id) + ' — forge more first. Nothing spent.' };
    } else rec = null;
    var sp = root.ShdSparks; if (!sp || !sp.spend || !sp.spend(cost, 'gear-up', id)) return { ok: false, msg: 'Needs ' + cost + ' Sparks' };
    var beforeBarrier = S.barrier;
    S.owned[id] = L + 1; sync(); if (S.equipped[c.slot] === id && c.kind === 'barrier') S.barrier = barrierMax();
    if (!save()) { S.owned[id] = L; S.barrier = beforeBarrier; sync(); var refunded = refund(sp, cost, 'gear-up-refund', id); return { ok: false, msg: refunded ? 'Forge storage failed. Refunded.' : 'Forge storage failed', refunded: refunded, receipt: makeReceipt('forge-upgrade', id, L, L, false, { cost: cost, sparksNet: refunded ? 0 : -cost, sparksMinted: 0, reason: 'gear-save' }) }; }
    var spent = null;
    if (rec) {
      spent = G.spend(rec.res, rec.n, 'forge-fuel');
      if (!spent.ok) { // pre-checked, so this is a storage race: roll the level back and refund
        S.owned[id] = L; S.barrier = beforeBarrier; sync(); save();
        var rf = refund(sp, cost, 'gear-up-refund', id);
        return { ok: false, msg: 'Forge material storage failed. ' + (rf ? 'Refunded.' : ''), refunded: rf, receipt: makeReceipt('forge-upgrade', id, L, L, false, { cost: cost, sparksNet: rf ? 0 : -cost, sparksMinted: 0, reason: 'resource-spend' }) };
      }
    }
    var practice = null; try { if (root.WorldPractice) practice = root.WorldPractice.record('forging', 1); } catch (e) { }
    var expRead = ''; try { if (root.WorldMoveUpgrades) expRead = ' · Forging exp ' + root.WorldMoveUpgrades.exp('forging'); } catch (e) { }
    var forgeRead = 'Forge: ' + (spent ? spent.msg : 'Sparks only') + ' · ' + c.name + ' L' + L + ' → L' + (L + 1) + ' · Sparks spent ' + cost + ' · no Sparks minted' + expRead;
    return { ok: true, msg: c.name + ' is now level ' + (L + 1) + (practice && practice.notice ? ' · ' + practice.notice : ''), practice: practice, forgeRead: forgeRead, receipt: makeReceipt('forge-upgrade', id, L, L + 1, true, { cost: cost, sparksNet: -cost, sparksMinted: 0, recipe: rec ? rec.res + 'x' + rec.n : null }) };
  }
  /* FORGE TRIM (2026-11-30): building-exit resources (mirror shard, mushroom cap,
   * crystal shard...) can be spent as building material to trim the equipped
   * shield. Presentation only — no stat, price, or Sparks change. Transactional
   * through WorldGadgets.spend('building'); trim read persists with gear state. */
  function forgeTrim(resourceId) {
    var sh = shield(); if (!sh) return { ok: false, msg: 'Equip a shield first — trim goes on the shield' };
    var G = root.WorldGadgets; if (!G || !G.spend) return { ok: false, msg: 'Materials unavailable' };
    // Transactional, same discipline as upgrade(): the trim save lands BEFORE
    // material moves, so a storage failure spends nothing; a material-spend
    // failure rolls the trim back. Trim never touches Sparks (material only).
    var beforeTrim = S.trim || null;
    S.trim = { shield: sh.id, res: resourceId };
    if (!save()) { S.trim = beforeTrim; return { ok: false, msg: 'Trim storage failed — nothing spent', receipt: makeReceipt('forge-trim', sh.id, 0, 0, false, { res: resourceId, sparksNet: 0, sparksMinted: 0, reason: 'gear-save' }) }; }
    var r = G.spend(resourceId, 1, 'building');
    if (!r.ok) { S.trim = beforeTrim; save(); return r; }
    var c = G.CATALOG.filter(function (x) { return x.id === resourceId; })[0];
    var msg = sh.name + ' trimmed with ' + (c ? c.name : resourceId) + ' — ' + r.left + ' left';
    toast(msg);
    return { ok: true, msg: msg, receipt: makeReceipt('forge-trim', sh.id, 0, 1, true, { res: resourceId, sparksNet: 0, sparksMinted: 0 }) };
  }
  function trimRead() { return S.trim ? 'Trim: ' + S.trim.res + ' on ' + (byId[S.trim.shield] ? byId[S.trim.shield].name : S.trim.shield) : ''; }
  function equip(id) { var c = byId[id]; if (!c || !lvl(id)) return { ok: false, msg: 'Not owned' }; var before = S.equipped[c.slot] || null; S.equipped[c.slot] = id; sync(); if (!save()) { if (before) S.equipped[c.slot] = before; else delete S.equipped[c.slot]; sync(); return { ok: false, msg: 'Gear storage failed' }; } return { ok: true, msg: c.name + ' equipped' }; }
  function unequip(slot) { var before = S.equipped[slot] || null; delete S.equipped[slot]; sync(); if (!save()) { if (before) S.equipped[slot] = before; sync(); return { ok: false, msg: 'Gear storage failed' }; } return { ok: true }; }
  /* damage in -> damage out. Reduce shields shave a fraction (min 1 dmg of any hit that lands); the barrier soaks until empty, then the rest goes through. */
  var onFlash = null;
  function absorb(dmg) {
    S.sinceHit = 0; var c = shield(); if (!c || !(dmg > 0)) return dmg;
    if (c.kind === 'reduce') { if (onFlash) onFlash(); return Math.max(1, Math.round(dmg * (1 - power(c)))); }
    sync(); var soak = Math.min(S.barrier || 0, dmg); S.barrier = (S.barrier || 0) - soak; if (soak > 0 && onFlash) onFlash(); return dmg - soak;
  }
  function tick(dt) { S.sinceHit += dt; var m = barrierMax(); if (m && S.sinceHit >= RECHARGE_S && (S.barrier || 0) < m) S.barrier = Math.min(m, (S.barrier || 0) + (m / 6) * dt); }
  function state() { sync(); return { equipped: Object.assign({}, S.equipped), barrier: S.barrier, barrierMax: barrierMax(), reduction: (shield() && shield().kind === 'reduce') ? power(shield()) : 0 }; }

  // ---------- visuals (follow the avatar; never parented to it, so character swaps cannot delete them) ----------
  function buildVisuals(o) {
    var THREE = o.THREE, g = new THREE.Group(); g.name = 'gear-visuals'; o.scene.add(g);
    var U = o.U || 7 / 1.8, H = (o.height || 7) * 1.0, t = 0, flashT = 0;
    var halo = new THREE.Mesh(new THREE.TorusGeometry(0.55 * U * 0.5, 0.05 * U, 8, 28), new THREE.MeshBasicMaterial({ color: 0xffd36a, fog: false })); halo.rotation.x = Math.PI / 2; halo.visible = false; g.add(halo);
    var aura = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.12, depthWrite: false, fog: false })); aura.visible = false; g.add(aura);
    var plate = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * U * 0.5, 0.5 * U * 0.5, 0.08 * U, 6), new THREE.MeshStandardMaterial({ color: 0xc8d4e0, metalness: 0.7, roughness: 0.35, emissive: 0x0a2a4a, emissiveIntensity: 0.4 })); plate.rotation.z = Math.PI / 2; plate.visible = false; g.add(plate);
    var bar = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0x27e0ff, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, fog: false })); bar.visible = false; g.add(bar);
    // trail + boots visuals (r3): the trail slot and ember boots had catalog entries but no worn visual.
    // Trail: a small pool of fading ground discs dropped as the avatar moves. Boots: ember glow at the feet.
    var trailPool = [], trailT = 0, lastX = 0, lastZ = 0, trailInit = false;
    for (var ti = 0; ti < 14; ti++) { var td = new THREE.Mesh(new THREE.CircleGeometry(0.32 * U, 14), new THREE.MeshBasicMaterial({ color: 0x27e0ff, transparent: true, opacity: 0, depthWrite: false, fog: false })); td.rotation.x = -Math.PI / 2; td.visible = false; td.userData.life = 0; o.scene.add(td); trailPool.push(td); }
    var bootL = new THREE.Mesh(new THREE.SphereGeometry(0.16 * U, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.85, fog: false })); bootL.visible = false; g.add(bootL);
    var bootR = bootL.clone(); bootR.visible = false; g.add(bootR);
    onFlash = function () { flashT = 0.35; };
    function update(dt) {
      var av = o.getAvatar && o.getAvatar(); if (!av) { g.visible = false; return; } g.visible = av.visible !== false; t += dt; tick(dt);
      g.position.copy(av.position); g.rotation.y = av.rotation.y;
      var eq = S.equipped, h = eq.halo && byId[eq.halo], a = eq.aura && byId[eq.aura], sh = shield();
      halo.visible = !!h; if (h) { halo.material.color.setHex(h.color); halo.position.y = H * 1.08 + Math.sin(t * 2) * 0.05 * U; halo.rotation.z = t * 0.8; }
      aura.visible = !!a; if (a) { aura.material.color.setHex(a.color); aura.position.y = H * 0.5; aura.scale.set(H * 0.38, H * 0.56, H * 0.38); aura.material.opacity = 0.09 + 0.04 * Math.sin(t * 2.4); }
      plate.visible = !!sh && sh.kind === 'reduce' && !(o.hasRiggedShield && o.hasRiggedShield()); if (plate.visible) { plate.position.set(-0.34 * U, H * 0.5, 0.15 * U); plate.scale.setScalar(sh.id === 'tower' ? 1.5 : 1); }
      var bm = barrierMax(); bar.visible = bm > 0 && (S.barrier || 0) > 0.5; if (bar.visible) { var f = (S.barrier || 0) / bm; bar.position.y = H * 0.5; bar.scale.set(H * 0.5, H * 0.62, H * 0.5); bar.material.opacity = 0.05 + 0.1 * f + (flashT > 0 ? 0.35 * (flashT / 0.35) : 0); }
      var tr = eq.trail && byId[eq.trail];
      if (!trailInit) { lastX = av.position.x; lastZ = av.position.z; trailInit = true; }
      trailT -= dt;
      var moved = Math.hypot(av.position.x - lastX, av.position.z - lastZ);
      if (tr && moved > 0.5 * U && trailT <= 0) {
        trailT = 0.12; lastX = av.position.x; lastZ = av.position.z;
        for (var tj = 0; tj < trailPool.length; tj++) if (trailPool[tj].userData.life <= 0) { var tp2 = trailPool[tj]; tp2.material.color.setHex(tr.color); tp2.position.set(av.position.x, av.position.y + 0.06 * U, av.position.z); tp2.userData.life = 0.9; tp2.visible = true; break; }
      }
      for (var tk = 0; tk < trailPool.length; tk++) { var td2 = trailPool[tk]; if (td2.userData.life > 0) { td2.userData.life -= dt; td2.material.opacity = 0.5 * Math.max(0, td2.userData.life / 0.9); td2.visible = td2.userData.life > 0; } }
      var bootsOn = !!(eq.boots && byId[eq.boots]);
      bootL.visible = bootR.visible = bootsOn;
      if (bootsOn) { var bp = 0.75 + 0.25 * Math.sin(t * 6); bootL.material.opacity = bootR.material.opacity = bp; bootL.position.set(-0.22 * U, 0.1 * U, 0.1 * U); bootR.position.set(0.22 * U, 0.1 * U, 0.1 * U); }
      if (flashT > 0) flashT -= dt;
    }
    return { group: g, update: update, flash: onFlash, dispose: function () { o.scene.remove(g); trailPool.forEach(function (td) { o.scene.remove(td); }); } };
  }

  // ---------- armory panel ----------
  function receiptLine(r) {   // plain receipt read under the result message: what happened, saved or refunded
    var rc = r && r.receipt; if (!rc) return '';
    var c = byId[rc.item], name = c ? c.name : rc.item;
    if (rc.action === 'forge-upgrade') return rc.ok ? ' Receipt: ' + name + ' L' + rc.before + ' → L' + rc.after + ' · saved · Sparks spent ' + rc.cost + ' · none minted.' : ' Receipt: forge failed' + (r.refunded ? ' · refunded · Sparks net 0' : '') + ' · level unchanged.';
    if (rc.action === 'forge-trim') return rc.ok ? ' Receipt: ' + name + ' trim saved · material spent · no Sparks minted.' : ' Receipt: trim failed · nothing spent · Sparks net 0 · trim unchanged.';
    if (rc.action === 'grant') return rc.ok ? ' Receipt: ' + name + ' stored · saved.' : ' Receipt: not stored · nothing charged.';
    if (rc.action === 'revoke') return rc.ok ? ' Receipt: ' + name + ' removed · saved.' : ' Receipt: removal failed · unchanged.';
    return rc.ok ? ' Receipt: saved.' : ' Receipt: failed · unchanged.';
  }
  var panel = null;
  function close() { if (panel) { panel.remove(); panel = null; } }
  function render() {
    if (!panel) return; var B = 'background:linear-gradient(180deg,rgba(0,255,156,.28),rgba(0,120,80,.4));border:1px solid #00ff9c;border-radius:7px;color:#eafff6;padding:4px 9px;cursor:pointer;font:700 12px Rajdhani,sans-serif;margin:2px 3px 0 0', G = B.replace(/0,255,156/g, '232,196,92').replace('#00ff9c', '#e8c45c').replace('0,120,80', '120,80,10').replace('#eafff6', '#ffe9b0'), sp = root.ShdSparks && root.ShdSparks.get ? root.ShdSparks.get() : 0, st = state();
    var h = '<div style="opacity:.7;margin-bottom:6px">Sparks ' + sp + (st.barrierMax ? ' · barrier ' + Math.round(st.barrier || 0) + '/' + st.barrierMax : '') + (st.reduction ? ' · shield -' + Math.round(st.reduction * 100) + '%' : '') + '</div><div style="opacity:.65;font-size:12px;margin-bottom:4px">Forge upgrades spend Sparks you already have. Forging exp never mints Sparks.</div>';
    [['shield', 'Shields'], ['boots', 'Boots'], ['halo', 'Halos'], ['aura', 'Auras'], ['trail', 'Trails']].forEach(function (pair) { var slot = pair[0];
      h += '<div style="color:#e8c45c;font-weight:700;margin:8px 0 3px;text-transform:uppercase">' + pair[1] + '</div>';
      CATALOG.filter(function (c) { return c.slot === slot; }).forEach(function (c) {
        var L = lvl(c.id), on = S.equipped[slot] === c.id, canUp = !!(L && c.up && L < MAXL && c.up[L - 1] > 0);
        h += '<div style="padding:6px 0;border-top:1px solid rgba(255,255,255,.07)"><div style="display:flex;justify-content:space-between"><b>' + c.name + (L ? ' <small style="opacity:.7">L' + L + '</small>' : '') + '</b><span style="opacity:.6">' + (L ? (on ? 'equipped' : 'owned') : c.price + '&#9889;') + '</span></div><small style="opacity:.65">' + c.note + '</small>' + (canUp && recipeRead(c.id) ? '<div><small style="color:#7dffd4">' + recipeRead(c.id) + ' + ' + c.up[L - 1] + ' Sparks · recipe quantities PROPOSAL</small></div>' : '') + (on && slot === 'shield' && trimRead() ? '<div><small style="color:#e8c45c">' + trimRead() + '</small></div>' : '') + '<div>' +
          (!L ? '<button data-a="buy" data-i="' + c.id + '" style="' + G + '">BUY ' + c.price + '</button>' : (on ? '<button data-a="off" data-s="' + slot + '" style="' + B + '">UNEQUIP</button>' : '<button data-a="eq" data-i="' + c.id + '" style="' + B + '">EQUIP</button>') + (canUp ? '<button data-a="up" data-i="' + c.id + '" style="' + G + '">UPGRADE ' + c.up[L - 1] + '</button>' : (c.kind !== 'cosmetic' ? '<small style="opacity:.6">' + (L >= MAXL ? 'Max level' : 'Does not upgrade') + '</small>' : ''))) + '</div></div>';
      });
    });
    if (root.WorldCampfire) {
      var cf = root.WorldCampfire, cs = cf.state();
      h += '<div style="color:#e8c45c;font-weight:700;margin:10px 0 3px">CAMPFIRE</div><div style="opacity:.7;font-size:12px">Camp kit ' + cs.kits + ' &middot; logs ' + cs.logs + ' &middot; light it with the Backslash key or the button. Warmth heals, animals keep away.</div><div style="margin:4px 0">' +
        '<button data-a="ckit" style="' + G + '">KIT ' + cf.PRICES.kit + '</button><button data-a="clog" style="' + G + '">LOG ' + cf.PRICES.log + '</button><button data-a="clight" style="' + B + '">LIGHT FIRE</button><button data-a="caddlog" style="' + B + '">ADD LOG</button></div><div>' +
        Object.keys(cf.STYLES).map(function (k) { var st = cf.STYLES[k], own = cs.owned.indexOf(k) >= 0; return '<button data-a="cstyle" data-i="' + k + '" style="' + (cs.style === k ? G : B) + '">' + st.name + (own ? '' : ' ' + st.price) + '</button>'; }).join('') + '</div>';
    }
    if (root.WorldGadgets) {
      h += '<div style="color:#e8c45c;font-weight:700;margin:10px 0 3px">GADGETS</div>';
      root.WorldGadgets.CATALOG.forEach(function (c) {
        var have = c.stack ? root.WorldGadgets.count(c.id) : (root.WorldGadgets.has(c.id) ? 1 : 0), cap = c.stack ? have >= c.stack : have > 0;
        h += '<div style="padding:6px 0;border-top:1px solid rgba(255,255,255,.07)"><div style="display:flex;justify-content:space-between"><b>' + c.name + (c.stack ? ' <small style="opacity:.7">x' + have + '</small>' : '') + '</b><span style="opacity:.6">' + (c.rewardOnly ? 'world find' : c.price + '&#9889;') + '</span></div><small style="opacity:.65">' + c.note + '</small><div>' +
          (c.rewardOnly ? '<small style="opacity:.6">' + (have > 0 ? 'owned' : 'found in the world / missions') + '</small>' : cap ? '<small style="opacity:.6">' + (c.stack ? 'max carried' : 'owned') + '</small>' : '<button data-a="gbuy" data-i="' + c.id + '" style="' + G + '">BUY ' + c.price + '</button>') + (c.id === 'scent' && have > 0 ? '<button data-a="guse" style="' + B + '">USE NOW</button>' : '') + '</div></div>';
      });
    }
    panel.querySelector('#gearBody').innerHTML = '<button data-a="forgeui" style="width:100%;padding:14px;margin:8px 0 4px;border-radius:12px;border:2px solid #ffd45e;background:#ffd45e;color:#1a1405;font:900 16px Rajdhani,sans-serif;letter-spacing:.06em;cursor:pointer">OPEN THE FORGE — upgrade gear step by step</button>' + h + '<div id="gearMsg" style="color:#e8c45c;min-height:18px;margin-top:6px"></div>';
  }
  function open() {
    if (typeof document === 'undefined') return; close(); panel = document.createElement('div'); panel.id = 'gearPanel';
    panel.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9600;width:min(94vw,520px);max-height:84vh;overflow:auto;padding:16px;border-radius:14px;background:linear-gradient(180deg,rgba(10,40,28,.97),rgba(4,18,12,.98));border:2px solid #34e5b0;color:#eafff6;font:600 13px Rajdhani,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.65),0 0 24px rgba(52,229,176,.28),inset 0 0 0 1px rgba(232,196,92,.45)';
    panel.innerHTML = '<div style="display:flex;justify-content:space-between;color:#e8c45c;font:900 16px Orbitron,sans-serif;letter-spacing:.14em"><span>ARMORY</span><span data-a="x" style="cursor:pointer">&#10005;</span></div><div id="gearBody"></div>'; document.body.appendChild(panel);
    panel.addEventListener('click', function (e) { var t = e.target.closest('[data-a]'); if (!t) return; var a = t.getAttribute('data-a'), id = t.getAttribute('data-i'), r; if (a === 'x') return close();
      if (a === 'forgeui') { close(); if (root.WorldForgeUI) root.WorldForgeUI.open(); return; }
      if (a === 'ckit') r = root.WorldCampfire.buyKit(); else if (a === 'clog') r = root.WorldCampfire.buyLog(); else if (a === 'clight') r = root.__campfire ? root.__campfire.place() : { ok: false, msg: 'Not ready' }; else if (a === 'caddlog') r = root.__campfire ? root.__campfire.addLog() : { ok: false, msg: 'Not ready' }; else if (a === 'cstyle') { r = root.WorldCampfire.state().owned.indexOf(id) >= 0 ? root.WorldCampfire.equipStyle(id) : root.WorldCampfire.buyStyle(id); } else if (a === 'gbuy') r = root.WorldGadgets.buy(id); else if (a === 'guse') r = root.WorldGadgets.useScent(); else if (a === 'buy') r = buy(id); else if (a === 'eq') r = equip(id); else if (a === 'up') r = upgrade(id); else if (a === 'off') r = unequip(t.getAttribute('data-s'));
      render(); var m = panel && panel.querySelector('#gearMsg'); if (m && r && r.msg) m.textContent = r.msg + receiptLine(r); if (r && r.msg) toast(r.msg); }); render();
  }
  syncFromInventory();
  root.WorldGear = { CATALOG: CATALOG, MAXL: MAXL, RECHARGE_S: RECHARGE_S, RECIPES: RECIPES, recipeFor: recipeFor, recipeRead: recipeRead, forgeTrim: forgeTrim, trimRead: trimRead, buy: buy, grant: grant, revoke: revoke, syncFromInventory: syncFromInventory, receipts: function () { return receipts.slice(); }, saveOk: function () { return lastSaveOk; }, upgrade: upgrade, equip: equip, unequip: unequip, absorb: absorb, lavaResist: lavaResist, tick: tick, owned: owned, state: state, buildVisuals: buildVisuals, open: open, close: close, _reset: function () { S = fresh(); save(); } };
})(typeof window !== 'undefined' ? window : globalThis);
