/* world-survival-gear.js — SURVIVAL GEAR (owner 2026-11-30: "Shields health packs and swimming air tank mask etc poison mask and ice jacket / boots" + "Lava boots etc").
 *
 * One plain set, built on the seams that already exist — no parallel economy:
 *   SHIELDS      buckler / tower / aegis ......... mechanics stay in world-gear.js (WorldGear.absorb); this module adds the detailed worn visuals + plain reads.
 *   HEALTH PACKS dressing-spray (+12 HP) · cell-regen (3 HP/s x 12 s) ... existing world-gadgets.js use() values, unchanged.
 *                tl-nano-patch ................... heal amount is UNDEFINED in code — useHealthPack refuses plainly until Israel sets it. Nothing invented.
 *   DIVE GEAR    dive-mask + dive-tank ............ air system on top of world-survival.js breath (25 s). Tank air seconds = PROPOSAL.
 *   POISON MASK  poison-mask ...................... mask-gas perk seam (world-realm-hazards.js zones). Level = PROPOSAL.
 *   ICE GEAR     ice-jacket + ice-boots ........... resist-cold / mask-arctic seams. Sizes = PROPOSAL.
 *   LAVA BOOTS   ember-boots ...................... existing Armory item (lava resist 0.65 in world-gear.js); detailed worn visual here.
 *
 * No prices anywhere in this module. New pieces are grant/loot-gated: equip requires the item in ShdInv (or WorldGear ownership
 * for shields/boots). Equip/unequip is transactional (save failure rolls back, receipt kept). Every PROPOSAL number is labelled
 * in CATALOG.proposal and in plain reads — Israel tunes, code does not settle.
 *
 *   WorldSurvivalGear.CATALOG · grant(id) · equip(id) · unequip(slot) · equipped() · state()
 *   WorldSurvivalGear.gearForHazards() -> {masks, resist} for WorldRealmHazards.tick · protectionRead(zoneId) -> plain text
 *   WorldSurvivalGear.breathStep(st, dt, {underwater}) -> {breath, tank, drowning}  (pure; host may feed WorldSurvival)
 *   WorldSurvivalGear.useHealthPack(id, ctx) -> delegates to WorldGadgets.use for the two defined packs
 *   WorldSurvivalGear.build({THREE, scene, height, getAvatar}) -> {update(dt), state(), dispose()}  worn visuals, bone-followed
 */
(function (root) {
  'use strict';
  var CATALOG = [
    { id: 'buckler', slot: 'shield', name: 'Buckler', existing: 'world-gear', protects: 'Shaves 15% off hits that land (Armory tuning).', where: 'Everywhere combat happens.' },
    { id: 'tower', slot: 'shield', name: 'Tower Shield', existing: 'world-gear', protects: 'Shaves 30% off hits that land (Armory tuning).', where: 'Everywhere combat happens.' },
    { id: 'aegis', slot: 'shield', name: 'Aegis Barrier', existing: 'world-gear', protects: 'Energy barrier soaks damage, recharges when left alone (Armory tuning).', where: 'Everywhere combat happens.' },
    { id: 'dressing-spray', slot: 'pack', name: 'Dressing Spray', existing: 'world-gadgets', protects: 'Restores 12 HP now.', where: 'Anywhere. One use per spray.' },
    { id: 'cell-regen', slot: 'pack', name: 'Cellular Regenerator', existing: 'world-gadgets', protects: 'Restores 3 HP per second for 12 seconds.', where: 'Anywhere. One use per charge.' },
    { id: 'tl-nano-patch', slot: 'pack', name: 'Nano Repair Patch', existing: 'world-shops', protects: 'Heal amount not set yet — waiting on Israel.', where: 'Not usable until the heal amount is set.', heal: null },
    { id: 'dive-mask', slot: 'dive', name: 'Dive Mask', protects: 'Lets you use tank air underwater and see clearly.', where: 'Underwater: Reef, flooded deep, any dive.', proposal: { needsTankForAir: true } },
    { id: 'dive-tank', slot: 'tank', name: 'Air Tank', protects: 'Extra air underwater after your breath runs out.', where: 'Underwater, worn with the Dive Mask.', proposal: { tankAirSec: 90 } },
    { id: 'poison-mask', slot: 'mask', name: 'Poison Mask', protects: 'Filters poison gas and void drain.', where: 'Castle gas, void realm, toxic areas.', proposal: { 'mask-gas': 10 } },
    { id: 'ice-jacket', slot: 'jacket', name: 'Ice Jacket', protects: 'Cuts Deep Cold damage and stamina drain.', where: 'Arctic Vault and snow areas.', proposal: { 'resist-cold': 0.3 } },
    { id: 'ice-boots', slot: 'boots', name: 'Ice Boots', protects: 'Cleated boots for ice and snow; counts toward arctic protection.', where: 'Arctic Vault and snow areas.', proposal: { 'mask-arctic': 3 } },
    { id: 'ember-boots', slot: 'boots', name: 'Lava Boots (Ember Boots)', existing: 'world-gear', protects: 'Lava burns 65% slower (Armory tuning).', where: 'Volcano realm, lava fields, scorching air.' }
  ];
  var byId = {}; CATALOG.forEach(function (c) { byId[c.id] = c; });
  var KEY = 'shd_survival_gear_v1';
  function fresh() { return { equipped: {} }; }
  var S = (function () { try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && j.equipped) return j; } catch (e) { } return fresh(); })();
  var lastSaveOk = true, receipts = [];
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(S)); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
  function receipt(action, id, ok, extra) { var r = { action: action, item: id, ok: !!ok, saveOk: lastSaveOk, at: Date.now() }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
  function invCount(id) { return root.ShdInv && root.ShdInv.get ? Math.max(0, +root.ShdInv.get(id) || 0) : 0; }
  function owned(id) {
    var c = byId[id]; if (!c) return false;
    if (c.existing === 'world-gear') return !!(root.WorldGear && root.WorldGear.owned && root.WorldGear.owned().some(function (g) { return g.id === id; }));
    if (c.existing === 'world-gadgets') return !!(root.WorldGadgets && root.WorldGadgets.has && root.WorldGadgets.has(id));
    return invCount(id) > 0;
  }
  function grant(id) {   // loot/grant path for the new pieces: inventory add is the gate, no Sparks anywhere
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown item' };
    if (c.existing) return { ok: false, msg: c.name + ' comes through its existing system' };
    if (!root.ShdInv || !root.ShdInv.add) return { ok: false, msg: 'No inventory' };
    var before = invCount(id); try { root.ShdInv.add(id, 1); } catch (e) { return { ok: false, msg: 'Inventory failed', receipt: receipt('grant', id, false, { reason: 'inventory' }) }; }
    if (invCount(id) < before + 1) return { ok: false, msg: 'Inventory failed', receipt: receipt('grant', id, false, { reason: 'inventory' }) };
    return { ok: true, msg: c.name + ' acquired', receipt: receipt('grant', id, true) };
  }
  function equip(id) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown item' };
    if (c.slot === 'pack') return { ok: false, msg: c.name + ' is used, not worn' };
    if (!owned(id)) return { ok: false, msg: c.name + ' not owned — found in the world or granted', receipt: receipt('equip', id, false, { reason: 'not-owned' }) };
    if (c.existing === 'world-gear') { var r = root.WorldGear.equip(id); if (!r.ok) return r; }
    var before = S.equipped[c.slot] || null; S.equipped[c.slot] = id;
    if (!save()) { if (before) S.equipped[c.slot] = before; else delete S.equipped[c.slot]; if (c.existing === 'world-gear') { if (before) root.WorldGear.equip(before); else root.WorldGear.unequip(c.slot); } return { ok: false, msg: 'Gear storage failed', receipt: receipt('equip', id, false, { reason: 'save' }) }; }
    applyPerks();
    return { ok: true, msg: c.name + ' on — ' + c.protects, receipt: receipt('equip', id, true) };
  }
  function unequip(slot) {
    var before = S.equipped[slot] || null; if (!before) return { ok: false, msg: 'Nothing worn there' };
    var c = byId[before];
    if (c && c.existing === 'world-gear') root.WorldGear.unequip(slot);
    delete S.equipped[slot];
    if (!save()) { S.equipped[slot] = before; if (c && c.existing === 'world-gear') root.WorldGear.equip(before); return { ok: false, msg: 'Gear storage failed', receipt: receipt('unequip', before, false, { reason: 'save' }) }; }
    return { ok: true, msg: (c ? c.name : before) + ' off', receipt: receipt('unequip', before, true) };
  }
  function equipped() { return Object.assign({}, S.equipped); }
  /* hazard gear from what is WORN (proposal numbers included, labelled in reads). Shield/boots Armory state is read live. */
  function gearForHazards() {
    var masks = { gas: 0, lava: 0, arctic: 0, wrap: 0 }, resist = { fire: 0, cold: 0, poison: 0, void: 0, sun: 0 };
    Object.keys(S.equipped).forEach(function (slot) {
      var c = byId[S.equipped[slot]]; if (!c || !c.proposal) return;
      if (c.proposal['mask-gas']) masks.gas = Math.max(masks.gas, c.proposal['mask-gas']);
      if (c.proposal['mask-arctic']) masks.arctic = Math.max(masks.arctic, c.proposal['mask-arctic']);
      if (c.proposal['resist-cold']) resist.cold = Math.max(resist.cold, c.proposal['resist-cold']);
    });
    if (S.equipped.boots === 'ember-boots' && root.WorldGear && root.WorldGear.lavaResist) resist.fire = Math.max(resist.fire, root.WorldGear.lavaResist());
    return { masks: masks, resist: resist };
  }
  function applyPerks() {   // raise-only, same pattern as world-gadgets WEAR: never lowers a better perk from another system
    var I = root.ShdInv; if (!I || !I.setPerk || !I.perk) return false;
    var g = gearForHazards(), pairs = [['mask-gas', g.masks.gas], ['mask-arctic', g.masks.arctic], ['resist-cold', g.resist.cold]];
    pairs.forEach(function (p) { if (p[1] > 0 && (+I.perk(p[0]) || 0) < p[1]) I.setPerk(p[0], p[1]); });
    return true;
  }
  function protectionRead(zoneId) {
    var H = root.WorldRealmHazards; if (!H || !H.ZONES[zoneId]) return 'Unknown hazard.';
    var z = H.ZONES[zoneId], t = H.tick(zoneId, gearForHazards(), 1);
    var worn = Object.keys(S.equipped).map(function (s) { return byId[S.equipped[s]].name; }).join(', ') || 'nothing';
    return z.name + ': your gear blocks ' + t.protectedPct + '% of it (wearing: ' + worn + ').' + (t.warn ? ' ' + t.warn + '.' : ' Fully covered.') + ' Gear sizes marked PROPOSAL are Israel\u2019s to tune.';
  }
  /* air: breath first (world-survival.js owns the 25 s breath + drowning damage), then tank air while the dive mask is worn.
     Pure step so the host can feed it or tests can prove it. tankAirSec is PROPOSAL. */
  var BREATH_SEC = 25;
  function breathStep(st, dt, ctx) {
    st = st || { breath: 1, tank: 1 }; ctx = ctx || {};
    var tankSec = (byId['dive-tank'].proposal && byId['dive-tank'].proposal.tankAirSec) || 0;
    var canUseTank = S.equipped.dive === 'dive-mask' && S.equipped.tank === 'dive-tank' && owned('dive-tank');
    if (ctx.underwater) {
      if (st.breath > 0) st.breath = Math.max(0, st.breath - dt / BREATH_SEC);
      else if (canUseTank && st.tank > 0) st.tank = Math.max(0, st.tank - dt / tankSec);
    } else { st.breath = Math.min(1, st.breath + dt * 5 / BREATH_SEC); st.tank = Math.min(1, st.tank + dt / tankSec); }
    return { breath: st.breath, tank: st.tank, drowning: !!ctx.underwater && st.breath <= 0 && (!canUseTank || st.tank <= 0), onTank: !!ctx.underwater && st.breath <= 0 && canUseTank && st.tank > 0 };
  }
  function useHealthPack(id, ctx) {
    var c = byId[id]; if (!c || c.slot !== 'pack') return { ok: false, msg: 'Not a health pack' };
    if (id === 'tl-nano-patch') return { ok: false, msg: 'Nano Repair Patch: heal amount not set yet — Israel sets it, nothing invented.', heal: null };
    if (!root.WorldGadgets || !root.WorldGadgets.use) return { ok: false, msg: 'Health system not ready' };
    return root.WorldGadgets.use(id, ctx || {});
  }
  function state() { return { equipped: equipped(), gear: gearForHazards(), nanoHeal: null }; }

  // ---------- worn visuals (detail pass 2026-11-30 r2: fitted clothing, full-coverage boots, flowing secondary motion) ----------
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]survgear=0/.test(location.search || '')) return null;
    var THREE = o.THREE, H = o.height || 7, M = H / 1.8;
    var g = new THREE.Group(); g.name = 'survival-gear'; o.scene.add(g);
    var elapsed = 0, _t = 0, _speed = 0, _prevPos = null, flow = [], bubbles = [];
    function std(c, e, ei, x) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0, emissive: e || 0, emissiveIntensity: ei || 0, side: THREE.DoubleSide }, x || {})); }
    var MAT = {
      steel: std(0xc7d5df, 0x101820, 0.18, { metalness: 1, roughness: 0.28 }),
      steelDark: std(0x394653, 0x05080c, 0.12, { metalness: 1, roughness: 0.42 }),
      brass: std(0xd8b13a, 0x3a2600, 0.22, { metalness: 1, roughness: 0.3 }),
      rubber: std(0x151a20, 0, 0, { roughness: 0.82 }),
      rubberBlue: std(0x12394f, 0x06283a, 0.25, { roughness: 0.62 }),
      glass: std(0xbdf3ff, 0x2a9fd8, 0.55, { transparent: true, opacity: 0.58, roughness: 0.06 }),
      glassDark: std(0x7fd8ef, 0x0b5f7a, 0.35, { transparent: true, opacity: 0.74, roughness: 0.08 }),
      ice: std(0x2f7fb8, 0x0d3f66, 0.28, { roughness: 0.58 }),
      iceDeep: std(0x1d5f8f, 0x082f4d, 0.22, { roughness: 0.64 }),
      iceLight: std(0x9fd9f5, 0x2a7fb8, 0.3, { roughness: 0.5 }),
      fur: std(0xf4fbff, 0x223344, 0.08, { roughness: 1 }),
      snow: std(0xffffff, 0x9fc8e8, 0.12, { roughness: 0.95 }),
      lavaPlate: std(0x3a2418, 0x1a0800, 0.25, { metalness: 1, roughness: 0.46 }),
      ember: std(0xff7a2a, 0xff4d00, 1.5, { roughness: 0.4 }),
      filter: std(0x5a6a4a, 0x1d3a1d, 0.25, { metalness: 1, roughness: 0.5 }),
      cyan: std(0x27e0ff, 0x27e0ff, 1.1, { roughness: 0.35 }),
      bubble: std(0xd8fbff, 0x9fe8ff, 0.7, { transparent: true, opacity: 0.42, roughness: 0.05 })
    };
    var GEO = {
      rivet: new THREE.SphereGeometry(0.008 * M, 8, 6),
      tread: new THREE.BoxGeometry(0.03 * M, 0.016 * M, 0.055 * M),
      cleat: new THREE.ConeGeometry(0.009 * M, 0.03 * M, 6),
      furTuft: new THREE.SphereGeometry(0.014 * M, 8, 6),
      bubble: new THREE.SphereGeometry(0.012 * M, 10, 8),
      snap: new THREE.CylinderGeometry(0.009 * M, 0.009 * M, 0.008 * M, 10)
    };
    function add(parent, geo, material, x, y, z, rx, ry, rz, sx, sy, sz) {
      var m = new THREE.Mesh(geo, material);
      m.position.set((x || 0) * M, (y || 0) * M, (z || 0) * M);
      m.rotation.set(rx || 0, ry || 0, rz || 0);
      m.scale.set(sx || 1, sy || 1, sz || 1);
      m.castShadow = true;
      parent.add(m);
      return m;
    }
    function box(parent, w, h, d, material, x, y, z, rx, ry, rz) { return add(parent, new THREE.BoxGeometry(w * M, h * M, d * M), material, x, y, z, rx, ry, rz); }
    function cyl(parent, rt, rb, h, material, x, y, z, rx, ry, rz, seg, open, thetaStart, thetaLength) {
      return add(parent, new THREE.CylinderGeometry(rt * M, rb * M, h * M, seg || 18, 1, !!open, thetaStart || 0, thetaLength == null ? Math.PI * 2 : thetaLength), material, x, y, z, rx, ry, rz);
    }
    function sph(parent, r, material, x, y, z, sx, sy, sz) { return add(parent, new THREE.SphereGeometry(r * M, 16, 12), material, x, y, z, 0, 0, 0, sx, sy, sz); }
    function tor(parent, r, tube, material, x, y, z, rx, ry, rz, sx, sy, sz, arc) {
      return add(parent, new THREE.TorusGeometry(r * M, tube * M, 10, 28, arc == null ? Math.PI * 2 : arc), material, x, y, z, rx, ry, rz, sx, sy, sz);
    }
    function panel(parent, r, h, material, x, y, z, thetaStart, thetaLength, sx, sz) {
      var m = add(parent, new THREE.CylinderGeometry(r * M, r * M, h * M, 28, 1, true, thetaStart, thetaLength), material, x, y, z);
      m.scale.set(sx || 1, 1, sz || 1);
      return m;
    }
    function tube(parent, pts, r, material, seg) {
      var curve = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p[0] * M, p[1] * M, p[2] * M); }));
      var m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg || 24, r * M, 8, false), material);
      m.castShadow = true;
      parent.add(m);
      return m;
    }
    function inst(parent, geo, material, transforms) {
      var im = new THREE.InstancedMesh(geo, material, transforms.length);
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
      transforms.forEach(function (t, i) {
        e.set(t[3] || 0, t[4] || 0, t[5] || 0); q.setFromEuler(e);
        v.set(t[0] * M, t[1] * M, t[2] * M); s.set(t[6] || 1, t[7] || t[6] || 1, t[8] || t[6] || 1);
        m4.compose(v, q, s); im.setMatrixAt(i, m4);
      });
      im.instanceMatrix.needsUpdate = true; im.castShadow = true; parent.add(im); return im;
    }
    function flowPart(obj, kind, phase) { flow.push({ obj: obj, kind: kind || 'strap', phase: phase || 0 }); }
    function furRing(parent, rx, rz, y, count, zc) {
      var ts = [];
      for (var i = 0; i < count; i++) {
        var a = i / count * Math.PI * 2;
        ts.push([Math.cos(a) * rx, y, (zc || 0) + Math.sin(a) * rz, Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25, 1]);
      }
      return inst(parent, GEO.furTuft, MAT.fur, ts);
    }

    // ---------- dive mask: curved lens, nose pocket, regulator, hose, bubbles ----------
    var diveMask = new THREE.Group(); diveMask.name = 'dive-mask-detail';
    panel(diveMask, 0.128, 0.09, MAT.rubberBlue, 0, 0.105, 0.052, -1.08, 2.16, 1.18, 0.72);
    panel(diveMask, 0.12, 0.068, MAT.glass, 0, 0.108, 0.056, -0.94, 1.88, 1.16, 0.74);
    panel(diveMask, 0.132, 0.014, MAT.rubber, 0, 0.156, 0.052, -1.08, 2.16, 1.18, 0.72);
    panel(diveMask, 0.132, 0.014, MAT.rubber, 0, 0.06, 0.052, -1.08, 2.16, 1.18, 0.72);
    box(diveMask, 0.012, 0.07, 0.012, MAT.rubber, 0, 0.108, 0.137);
    sph(diveMask, 0.036, MAT.rubberBlue, 0, 0.042, 0.122, 1.05, 0.82, 0.72);
    box(diveMask, 0.052, 0.032, 0.034, MAT.rubberBlue, 0, 0.028, 0.138, 0.18);
    cyl(diveMask, 0.028, 0.033, 0.046, MAT.steelDark, 0, 0.002, 0.145, Math.PI / 2);
    cyl(diveMask, 0.017, 0.017, 0.012, MAT.brass, 0, 0.002, 0.172, Math.PI / 2);
    box(diveMask, 0.026, 0.014, 0.02, MAT.rubber, -0.04, 0.002, 0.14);
    box(diveMask, 0.026, 0.014, 0.02, MAT.rubber, 0.04, 0.002, 0.14);
    tor(diveMask, 0.122, 0.012, MAT.rubber, 0, 0.105, 0, Math.PI / 2, 0, 0, 1.18, 0.9, 1);
    [-1, 1].forEach(function (s) {
      box(diveMask, 0.026, 0.04, 0.018, MAT.steelDark, s * 0.145, 0.105, 0.045, 0, s * 0.25);
      var tail = new THREE.Group(); tail.position.set(s * 0.15 * M, 0.09 * M, -0.02 * M); diveMask.add(tail);
      box(tail, 0.018, 0.07, 0.008, MAT.rubber, 0, -0.035, 0);
      flowPart(tail, 'strap', s);
    });
    tube(diveMask, [[0.035, 0.002, 0.145], [0.12, 0.025, 0.12], [0.165, 0.09, 0.02], [0.14, 0.17, -0.08]], 0.012, MAT.rubber, 24);
    for (var bi = 0; bi < 12; bi++) {
      var bm = add(diveMask, GEO.bubble, MAT.bubble, 0, 0, 0);
      bubbles.push({ mesh: bm, x: (bi % 3 - 1) * 0.018, y: 0.015, z: 0.17, speed: 0.22 + (bi % 4) * 0.035, phase: bi / 12 });
    }

    // ---------- air tank: valve, gauge, backplate, straps, corrugated hose ----------
    var tank = new THREE.Group(); tank.name = 'air-tank-detail';
    cyl(tank, 0.082, 0.082, 0.5, MAT.brass, 0, 0, 0, 0, 0, 0, 22);
    sph(tank, 0.082, MAT.brass, 0, 0.25, 0, 1, 0.55, 1);
    sph(tank, 0.082, MAT.brass, 0, -0.25, 0, 1, 0.45, 1);
    cyl(tank, 0.09, 0.094, 0.055, MAT.rubber, 0, -0.285, 0, 0, 0, 0, 22);
    cyl(tank, 0.02, 0.02, 0.07, MAT.steel, 0, 0.315, 0);
    box(tank, 0.055, 0.04, 0.055, MAT.steelDark, 0, 0.355, 0);
    tor(tank, 0.035, 0.007, MAT.steel, 0, 0.39, 0, Math.PI / 2);
    box(tank, 0.06, 0.008, 0.01, MAT.steel, 0, 0.39, 0);
    box(tank, 0.01, 0.008, 0.06, MAT.steel, 0, 0.39, 0);
    cyl(tank, 0.026, 0.026, 0.014, MAT.steelDark, 0.07, 0.345, -0.01, 0, 0, Math.PI / 2);
    cyl(tank, 0.02, 0.02, 0.004, MAT.glass, 0.079, 0.345, -0.01, 0, 0, Math.PI / 2);
    box(tank, 0.003, 0.014, 0.003, MAT.ember, 0.082, 0.35, -0.01, 0, 0, -0.7);
    [-0.16, 0.06, 0.2].forEach(function (y) {
      tor(tank, 0.086, 0.011, MAT.steelDark, 0, y, 0, Math.PI / 2);
      box(tank, 0.035, 0.026, 0.018, MAT.steel, 0, y, -0.09);
    });
    box(tank, 0.2, 0.42, 0.025, MAT.steelDark, 0, 0, 0.105);
    box(tank, 0.16, 0.34, 0.018, MAT.rubberBlue, 0, 0, 0.122);
    [-1, 1].forEach(function (s) {
      tube(tank, [[s * 0.07, 0.28, 0.03], [s * 0.16, 0.36, 0.16], [s * 0.17, 0.12, 0.3], [s * 0.145, -0.18, 0.3]], 0.016, MAT.rubberBlue, 24);
      box(tank, 0.055, 0.3, 0.018, MAT.rubberBlue, s * 0.145, -0.02, 0.305);
      box(tank, 0.04, 0.035, 0.014, MAT.steel, s * 0.145, -0.16, 0.32);
    });
    panel(tank, 0.21, 0.045, MAT.rubber, 0, -0.22, 0.22, 0, Math.PI * 2, 1.14, 0.8);
    box(tank, 0.06, 0.04, 0.018, MAT.steel, 0, -0.22, 0.39);
    var tankTail = new THREE.Group(); tankTail.position.set(0.17 * M, -0.2 * M, 0.3 * M); tank.add(tankTail);
    box(tankTail, 0.02, 0.09, 0.008, MAT.rubber, 0, -0.045, 0); flowPart(tankTail, 'strap', 1.2);
    tube(tank, [[0.05, 0.355, 0], [0.17, 0.42, 0.12], [0.2, 0.2, 0.27], [0.09, 0.04, 0.34]], 0.013, MAT.rubber, 28);
    [[0.12, 0.4, 0.07], [0.185, 0.31, 0.2], [0.17, 0.12, 0.31]].forEach(function (p) { tor(tank, 0.017, 0.004, MAT.steelDark, p[0], p[1], p[2], Math.PI / 3, 0, 0.4); });

    // ---------- poison mask: sealed facepiece, twin filters, harness ----------
    var poison = new THREE.Group(); poison.name = 'poison-mask-detail';
    panel(poison, 0.125, 0.165, MAT.rubberBlue, 0, 0.075, 0.045, -1.12, 2.24, 1.12, 0.75);
    [-1, 1].forEach(function (s) {
      cyl(poison, 0.033, 0.033, 0.012, MAT.glassDark, s * 0.055, 0.115, 0.126, Math.PI / 2);
      tor(poison, 0.037, 0.007, MAT.steelDark, s * 0.055, 0.115, 0.133);
      cyl(poison, 0.04, 0.045, 0.075, MAT.filter, s * 0.105, -0.005, 0.105, Math.PI / 2);
      tor(poison, 0.042, 0.006, MAT.steelDark, s * 0.105, -0.005, 0.145);
      tor(poison, 0.028, 0.004, MAT.steelDark, s * 0.105, -0.005, 0.148);
      cyl(poison, 0.012, 0.012, 0.01, MAT.steel, s * 0.105, -0.005, 0.15, Math.PI / 2);
      tube(poison, [[s * 0.085, 0.01, 0.11], [s * 0.055, 0.025, 0.13], [s * 0.025, 0.03, 0.135]], 0.011, MAT.rubber, 12);
    });
    box(poison, 0.018, 0.055, 0.02, MAT.steelDark, 0, 0.105, 0.132);
    box(poison, 0.11, 0.018, 0.018, MAT.steelDark, 0, 0.158, 0.118);
    [-1, 1].forEach(function (s) { box(poison, 0.028, 0.075, 0.02, MAT.rubber, s * 0.096, 0.045, 0.105, 0, s * 0.2); });
    box(poison, 0.09, 0.07, 0.045, MAT.rubber, 0, 0.018, 0.125);
    [-0.018, 0, 0.018].forEach(function (y) { box(poison, 0.045, 0.006, 0.008, MAT.steelDark, 0, 0.018 + y, 0.151); });
    cyl(poison, 0.02, 0.02, 0.018, MAT.steel, 0, 0.005, 0.152, Math.PI / 2);
    tor(poison, 0.12, 0.011, MAT.rubber, 0, 0.09, 0, Math.PI / 2, 0, 0, 1.14, 0.9, 1);
    tube(poison, [[-0.12, 0.08, 0], [-0.08, 0.19, -0.02], [0, 0.215, -0.03], [0.08, 0.19, -0.02], [0.12, 0.08, 0]], 0.01, MAT.rubber, 20);
    [-1, 1].forEach(function (s) { box(poison, 0.024, 0.036, 0.016, MAT.steelDark, s * 0.14, 0.09, 0.03, 0, s * 0.25); });

    // ---------- ice jacket: fitted quilted panels, sleeves follow arms, flowing hem/cords ----------
    var jacket = new THREE.Group(); jacket.name = 'ice-jacket-detail';
    /* Tapered bands following the torso surface (chest wider, waist narrower) — one constant
       radius read as a barrel; stacked bands read as a fitted jacket. */
    panel(jacket, 0.165, 0.24, MAT.iceDeep, 0, -0.08, 0, 1.12, 4.04, 1.08, 0.74);
    panel(jacket, 0.168, 0.24, MAT.ice, 0, -0.08, 0, 0.14, 1.02, 1.08, 0.74);
    panel(jacket, 0.168, 0.24, MAT.ice, 0, -0.08, 0, -1.16, 1.02, 1.08, 0.74);
    panel(jacket, 0.142, 0.2, MAT.iceDeep, 0, -0.29, 0, 1.12, 4.04, 1.08, 0.74);
    panel(jacket, 0.145, 0.2, MAT.ice, 0, -0.29, 0, 0.14, 1.02, 1.08, 0.74);
    panel(jacket, 0.145, 0.2, MAT.ice, 0, -0.29, 0, -1.16, 1.02, 1.08, 0.74);
    panel(jacket, 0.164, 0.4, MAT.iceDeep, 0, -0.2, 0, 1.16, 0.34, 1.08, 0.8);
    panel(jacket, 0.164, 0.4, MAT.iceDeep, 0, -0.2, 0, -1.5, 0.34, 1.08, 0.8);
    [[0.02, 0.168], [-0.08, 0.168], [-0.18, 0.158], [-0.28, 0.145], [-0.38, 0.145]].forEach(function (b) { tor(jacket, b[1], 0.007, MAT.iceLight, 0, b[0], 0, Math.PI / 2, 0, 0, 1.08, 0.74, 1); });
    for (var zi = 0; zi < 6; zi++) box(jacket, 0.026, 0.055, 0.012, MAT.steelDark, 0, 0.0 - zi * 0.075, 0.128);
    box(jacket, 0.045, 0.42, 0.012, MAT.iceDeep, 0.035, -0.2, 0.126, 0, -0.06);
    inst(jacket, GEO.snap, MAT.steel, [[0.035, -0.04, 0.134, Math.PI / 2], [0.035, -0.14, 0.134, Math.PI / 2], [0.035, -0.24, 0.134, Math.PI / 2], [0.035, -0.34, 0.134, Math.PI / 2]]);
    var zipPull = new THREE.Group(); zipPull.position.set(0, -0.01 * M, 0.138 * M); jacket.add(zipPull);
    box(zipPull, 0.018, 0.05, 0.008, MAT.steel, 0, -0.028, 0); flowPart(zipPull, 'strap', 0.4);
    [-1, 1].forEach(function (s) {
      box(jacket, 0.085, 0.07, 0.018, MAT.iceDeep, s * 0.082, -0.3, 0.11, 0, -s * 0.24);
      box(jacket, 0.09, 0.025, 0.02, MAT.iceLight, s * 0.082, -0.255, 0.115, 0, -s * 0.24);
      sph(jacket, 0.045, MAT.ice, s * 0.17, 0.015, 0, 1.25, 0.62, 1.05);
    });
    box(jacket, 0.07, 0.055, 0.016, MAT.iceDeep, -0.075, -0.08, 0.122, 0, 0.2);
    panel(jacket, 0.125, 0.09, MAT.fur, 0, 0.055, 0, -2.25, 4.5, 1.05, 0.78);
    panel(jacket, 0.112, 0.07, MAT.iceDeep, 0, 0.045, 0, -2.1, 4.2, 1.02, 0.76);
    var hem = new THREE.Group(); hem.position.set(0, -0.43 * M, 0); jacket.add(hem);
    panel(hem, 0.163, 0.09, MAT.ice, 0, -0.045, 0, -1.2, 2.4, 1.08, 0.8);
    panel(hem, 0.163, 0.09, MAT.iceDeep, 0, -0.045, 0, 1.2, 3.88, 1.08, 0.8);
    tor(hem, 0.161, 0.014, MAT.fur, 0, -0.09, 0, Math.PI / 2, 0, 0, 1.08, 0.8, 1);
    flowPart(hem, 'hem', 0.8);
    [-1, 1].forEach(function (s) {
      var cord = new THREE.Group(); cord.position.set(s * 0.04 * M, -0.42 * M, 0.17 * M); jacket.add(cord);
      tube(cord, [[0, 0, 0], [s * 0.012, -0.08, 0.012], [-s * 0.008, -0.16, 0.02]], 0.006, MAT.iceLight, 12);
      sph(cord, 0.011, MAT.steel, -s * 0.008, -0.165, 0.02);
      flowPart(cord, 'strap', s * 0.7);
    });
    function sleeveSet() {
      var upper = new THREE.Group(), fore = new THREE.Group();
      cyl(upper, 0.041, 0.038, 1, MAT.ice, 0, 0.5, 0, 0, 0, 0, 18);
      [0.25, 0.5, 0.75].forEach(function (y) { tor(upper, 0.04, 0.005, MAT.iceLight, 0, y, 0, Math.PI / 2); });
      sph(upper, 0.05, MAT.ice, 0, 0.02, 0, 1.15, 0.72, 1.05);
      sph(upper, 0.045, MAT.iceDeep, 0, 0.98, 0.01, 1, 0.7, 1);
      cyl(fore, 0.036, 0.033, 1, MAT.ice, 0, 0.5, 0, 0, 0, 0, 18);
      [0.3, 0.62].forEach(function (y) { tor(fore, 0.035, 0.005, MAT.iceLight, 0, y, 0, Math.PI / 2); });
      tor(fore, 0.04, 0.013, MAT.fur, 0, 0.94, 0, Math.PI / 2);
      return { upper: upper, fore: fore };
    }
    var sleeves = [sleeveSet(), sleeveSet()];

    // ---------- boots: full foot coverage (toe, heel, sole, shaft, straps) ----------
    function bootPair(kind) {
      return [-1, 1].map(function (side) {
        var f = new THREE.Group(); f.name = (kind === 'ice' ? 'ice-boot-' : 'lava-boot-') + (side < 0 ? 'left' : 'right'); f.rotation.order = 'YXZ';
        var shell = kind === 'ice' ? MAT.ice : MAT.lavaPlate;
        var accent = kind === 'ice' ? MAT.iceLight : MAT.ember;
        box(f, 0.17, 0.045, 0.44, MAT.rubber, 0, -0.108, 0.09);
        sph(f, 0.085, MAT.rubber, 0, -0.1, 0.29, 1.02, 0.42, 0.85);
        box(f, 0.16, 0.05, 0.1, MAT.rubber, 0, -0.105, -0.09);
        var lugs = [];
        [-0.08, 0.0, 0.08, 0.16, 0.24].forEach(function (z) { [-0.052, 0.052].forEach(function (x) { lugs.push([x, -0.122, z]); }); });
        inst(f, GEO.tread, kind === 'ice' ? MAT.rubber : MAT.steelDark, lugs);
        sph(f, 0.072, shell, 0, -0.025, 0.185, 1.06, 0.78, 1.25);
        sph(f, 0.07, shell, 0, 0.005, 0.16, 1.02, 1, 1.05);
        sph(f, 0.07, accent, 0, -0.03, 0.28, 1.1, 0.82, 0.9);
        box(f, 0.15, 0.13, 0.06, shell, 0, -0.02, -0.085);
        cyl(f, 0.082, 0.088, 0.17, shell, 0, 0.02, -0.01, 0, 0, 0, 20);
        box(f, 0.09, 0.13, 0.025, shell, 0, 0.015, 0.078, -0.12);
        [-1, 1].forEach(function (s) { box(f, 0.012, 0.115, 0.2, accent, s * 0.096, -0.045, 0.07); });
        [0.0, 0.07].forEach(function (y) {
          tor(f, 0.09, 0.011, MAT.rubber, 0, y, -0.005, Math.PI / 2, 0, 0, 1.05, 0.92, 1);
          box(f, 0.032, 0.028, 0.014, MAT.steel, side * 0.096, y, 0.02, 0, side * 0.25);
        });
        var strapTab = new THREE.Group(); strapTab.position.set(side * 0.096 * M, 0.07 * M, 0.02 * M); f.add(strapTab);
        box(strapTab, 0.014, 0.07, 0.032, MAT.rubber, side * 0.008, -0.032, 0);
        flowPart(strapTab, 'strap', side > 0 ? 0.4 : 1.3);
        if (kind === 'ice') {
          tor(f, 0.086, 0.008, MAT.fur, 0, 0.11, -0.01, Math.PI / 2, 0, 0, 1.05, 0.92, 1);
          var cleats = [];
          [-0.06, 0.04, 0.14, 0.24].forEach(function (z) { [-0.045, 0.045].forEach(function (x) { cleats.push([x, -0.138, z, Math.PI]); }); });
          inst(f, GEO.cleat, MAT.steel, cleats);
          sph(f, 0.032, MAT.snow, -0.045, -0.075, 0.24, 1.2, 0.45, 0.8);
          sph(f, 0.026, MAT.snow, 0.05, -0.08, 0.18, 1, 0.4, 0.8);
        } else {
          sph(f, 0.072, MAT.steelDark, 0, -0.022, 0.28, 1.08, 0.78, 0.8);
          [0.0, 0.05, 0.1].forEach(function (y) { box(f, 0.11, 0.045, 0.018, MAT.steelDark, 0, y, 0.088, -0.08); });
          [-0.02, 0.06, 0.14, 0.22].forEach(function (z) { box(f, 0.12, 0.012, 0.035, MAT.ember, 0, -0.078, z); });
          tor(f, 0.088, 0.01, MAT.ember, 0, 0.11, -0.01, Math.PI / 2, 0, 0, 1.05, 0.92, 1);
          inst(f, GEO.rivet, MAT.steel, [[-0.06, 0.09, 0.1], [0.06, 0.09, 0.1], [-0.06, 0.0, 0.1], [0.06, 0.0, 0.1], [-0.07, -0.05, 0.24], [0.07, -0.05, 0.24]]);
        }
        f.userData = { kind: kind, side: side, heelZ: -0.14, toeZ: 0.35, width: 0.18, soleY: -0.12, topY: 0.075, shaftTopY: 0.12, toe: 0.35, heel: -0.14, soleBottom: -0.12, top: 0.12 };
        return f;
      });
    }
    var iceBoots = bootPair('ice'), lavaBoots = bootPair('lava');

    // ---------- shields: layered faces, rims, grips/straps ----------
    var buckler = new THREE.Group(); buckler.name = 'buckler-detail';
    cyl(buckler, 0.2, 0.2, 0.028, MAT.steel, 0, 0, 0, Math.PI / 2, 0, 0, 28);
    tor(buckler, 0.2, 0.016, MAT.brass, 0, 0, 0.016);
    tor(buckler, 0.13, 0.008, MAT.steelDark, 0, 0, 0.018);
    sph(buckler, 0.055, MAT.brass, 0, 0, 0.032, 1, 1, 0.55);
    inst(buckler, GEO.rivet, MAT.brass, [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) { var a = i / 8 * Math.PI * 2; return [Math.cos(a) * 0.165, Math.sin(a) * 0.165, 0.02]; }));
    box(buckler, 0.12, 0.025, 0.02, MAT.rubber, 0, 0, -0.032);
    tor(buckler, 0.07, 0.01, MAT.rubber, 0, 0, -0.045, 0, Math.PI / 2, 0, 1, 1, 1, Math.PI);
    var tower = new THREE.Group(); tower.name = 'tower-shield-detail';
    box(tower, 0.44, 0.66, 0.035, MAT.steelDark, 0, 0, -0.004);
    box(tower, 0.4, 0.62, 0.03, MAT.steel, 0, 0, 0.002);
    box(tower, 0.44, 0.035, 0.04, MAT.brass, 0, 0.33, 0.004);
    box(tower, 0.44, 0.035, 0.04, MAT.brass, 0, -0.33, 0.004);
    box(tower, 0.035, 0.66, 0.04, MAT.brass, -0.205, 0, 0.004);
    box(tower, 0.035, 0.66, 0.04, MAT.brass, 0.205, 0, 0.004);
    box(tower, 0.07, 0.5, 0.014, MAT.cyan, 0, 0, 0.022);
    box(tower, 0.3, 0.07, 0.014, MAT.cyan, 0, 0.05, 0.022);
    sph(tower, 0.045, MAT.brass, 0, 0.05, 0.032, 1, 1, 0.5);
    box(tower, 0.012, 0.54, 0.008, MAT.steelDark, -0.11, 0, 0.021);
    box(tower, 0.012, 0.54, 0.008, MAT.steelDark, 0.11, 0, 0.021);
    box(tower, 0.07, 0.07, 0.012, MAT.steelDark, -0.17, 0.27, 0.024, 0, 0, 0.2);
    box(tower, 0.07, 0.07, 0.012, MAT.steelDark, 0.17, -0.27, 0.024, 0, 0, 0.2);
    inst(tower, GEO.rivet, MAT.brass, [[-0.18, 0.28, 0.026], [0.18, 0.28, 0.026], [-0.18, -0.28, 0.026], [0.18, -0.28, 0.026], [-0.18, 0, 0.026], [0.18, 0, 0.026]]);
    box(tower, 0.16, 0.03, 0.025, MAT.rubber, 0, 0, -0.035);
    tor(tower, 0.09, 0.012, MAT.rubber, 0, -0.08, -0.05, 0, Math.PI / 2, 0, 1, 1, 1, Math.PI);
    var aegis = new THREE.Group(); aegis.name = 'aegis-detail';
    tor(aegis, 0.25, 0.022, MAT.cyan, 0, 0, 0);
    cyl(aegis, 0.19, 0.19, 0.008, MAT.glass, 0, 0, -0.004, Math.PI / 2, 0, 0, 32);
    sph(aegis, 0.06, MAT.glass, 0, 0, 0.01, 1, 1, 0.55);
    tor(aegis, 0.15, 0.01, MAT.cyan, 0, 0, 0.006, Math.PI / 3, 0.4, 0);
    [0, 1, 2, 3, 4, 5].forEach(function (i) { var a = i / 6 * Math.PI * 2; sph(aegis, 0.018, MAT.cyan, Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.012); });
    box(aegis, 0.12, 0.025, 0.02, MAT.rubber, 0, 0, -0.03);

    var all = [diveMask, tank, poison, jacket, buckler, tower, aegis].concat(iceBoots, lavaBoots);
    sleeves.forEach(function (s) { all.push(s.upper, s.fore); });
    all.forEach(function (p) { p.visible = false; g.add(p); });

    function countMeshes(rootObj) {
      var n = 0, tri = 0;
      rootObj.traverse(function (x) {
        if (x.isMesh || x.isInstancedMesh) {
          n++;
          var geo = x.geometry;
          if (geo) {
            var idx = geo.index ? geo.index.count : (geo.attributes.position ? geo.attributes.position.count : 0);
            tri += Math.floor(idx / 3) * (x.isInstancedMesh ? x.count : 1);
          }
        }
      });
      return { meshes: n, triangles: tri };
    }
    var detailSpec = {
      detailPass: '2026-11-30-r2',
      features: ['curved dive lens + regulator + bubbles', 'tank valve/gauge/backplate/straps/hose', 'sealed poison respirator with twin filter grilles', 'fitted quilted ice jacket with arm-following sleeves', 'flowing hem, zipper pull, drawcords and strap tails', 'full-coverage boots: toe/heel/sole/shaft/straps', 'layered shields with rims, rivets, grips and straps', 'shared materials/geometries and instanced repeats'],
      bootCoverage: { ice: iceBoots[0].userData, lava: lavaBoots[0].userData, proof: root.WorldClothingFit ? { ice: root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope('ice')), lava: root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope('lava')) } : null },
      clothing: { fittedPanels: true, sleevesFollowArms: true, flowParts: flow.length, bubbles: bubbles.length },
      counts: {
        diveMask: countMeshes(diveMask), tank: countMeshes(tank), poison: countMeshes(poison),
        jacket: countMeshes(jacket), sleeves: { meshes: countMeshes(sleeves[0].upper).meshes + countMeshes(sleeves[0].fore).meshes + countMeshes(sleeves[1].upper).meshes + countMeshes(sleeves[1].fore).meshes },
        iceBoots: countMeshes(iceBoots[0]), lavaBoots: countMeshes(lavaBoots[0]),
        buckler: countMeshes(buckler), tower: countMeshes(tower), aegis: countMeshes(aegis)
      }
    };

    var bones = { av: null }, v = new THREE.Vector3(), v2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), st = {};
    function findBones(av) {
      bones = { av: av, head: null, chest: null, lf: null, rf: null, lt: null, rt: null, ll: null, rl: null, lh: null, rh: null, la: null, ra: null, lfa: null, rfa: null };
      var spine = null, spine1 = null, spine2 = null;
      av.traverse(function (n) {
        if (!n.isBone) return;
        if (n.name === 'Head') bones.head = n;
        else if (n.name === 'Spine02') spine2 = n;
        else if (n.name === 'Spine01') spine1 = n;
        else if (n.name === 'Spine') spine = n;
        else if (n.name === 'LeftFoot') bones.lf = n;
        else if (n.name === 'RightFoot') bones.rf = n;
        else if (n.name === 'LeftToeBase') bones.lt = n;
        else if (n.name === 'RightToeBase') bones.rt = n;
        else if (n.name === 'LeftLeg') bones.ll = n;
        else if (n.name === 'RightLeg') bones.rl = n;
        else if (n.name === 'LeftHand') bones.lh = n;
        else if (n.name === 'RightHand') bones.rh = n;
        else if (n.name === 'LeftArm') bones.la = n;
        else if (n.name === 'RightArm') bones.ra = n;
        else if (n.name === 'LeftForeArm') bones.lfa = n;
        else if (n.name === 'RightForeArm') bones.rfa = n;
      });
      bones.chest = spine2 || spine1 || spine;
    }
    function at(obj, bone, av, fy, side, back, dy, fwd) {
      var yaw = av.rotation.y;
      if (bone) {
        bone.getWorldPosition(v); obj.position.copy(v);
        obj.position.x += Math.cos(yaw) * (side || 0) * 0.1 * M - Math.sin(yaw) * ((back || 0) - (fwd || 0)) * M;
        obj.position.z += -Math.sin(yaw) * (side || 0) * 0.1 * M - Math.cos(yaw) * ((back || 0) - (fwd || 0)) * M;
        if (dy) obj.position.y += dy * M;
      } else {
        obj.position.set(av.position.x + Math.cos(yaw) * side * 0.1 * M - Math.sin(yaw) * ((back || 0) - (fwd || 0)) * M, av.position.y + fy * H + (dy || 0) * M, av.position.z - Math.sin(yaw) * side * 0.1 * M - Math.cos(yaw) * ((back || 0) - (fwd || 0)) * M);
      }
      obj.rotation.set(0, yaw, 0);
    }
    function placeLimb(obj, from, to) {
      if (!from || !to) return false;
      from.getWorldPosition(v); to.getWorldPosition(v2);
      var dir = v2.sub(v), len = dir.length();
      if (!len) return false;
      obj.position.copy(v);
      obj.quaternion.setFromUnitVectors(up, dir.normalize());
      obj.scale.set(1, len / M, 1);
      return true;
    }
    var _m4 = new THREE.Matrix4(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _leg = new THREE.Vector3();
    function boneBasis(bone) {
      var q = bone.getWorldQuaternion(new THREE.Quaternion());
      var ax = function (x, y, z) { var t = new THREE.Vector3(x, y, z).applyQuaternion(q); return { x: t.x, y: t.y, z: t.z }; };
      return { x: ax(1, 0, 0), y: ax(0, 1, 0), z: ax(0, 0, 1) };
    }
    function setBasis(obj, b) {
      _bx.set(b.right.x, b.right.y, b.right.z); _by.set(b.up.x, b.up.y, b.up.z); _bz.set(b.fwd.x, b.fwd.y, b.fwd.z);
      _m4.makeBasis(_bx, _by, _bz); obj.quaternion.setFromRotationMatrix(_m4);
    }
    var bootSeats = {};
    function placeBoot(obj, foot, toe, leg, av, side, kind) {
      if (foot && toe && root.WorldClothingFit && root.WorldClothingFit.seatBoot) {
        foot.getWorldPosition(v); toe.getWorldPosition(v2);
        var legP = null; if (leg) { leg.getWorldPosition(_leg); legP = { x: _leg.x, y: _leg.y, z: _leg.z }; }
        var seat = root.WorldClothingFit.seatBoot({ x: v.x, y: v.y, z: v.z }, { x: v2.x, y: v2.y, z: v2.z }, legP, kind, boneBasis(foot));
        var b = seat.basis;
        obj.position.set(
          v.x + (b.right.x * seat.offset.x + b.up.x * seat.offset.y + b.fwd.x * seat.offset.z) * M,
          v.y + (b.right.y * seat.offset.x + b.up.y * seat.offset.y + b.fwd.y * seat.offset.z) * M,
          v.z + (b.right.z * seat.offset.x + b.up.z * seat.offset.y + b.fwd.z * seat.offset.z) * M);
        setBasis(obj, b);
        obj.scale.set(seat.scale.x * 1.12, seat.scale.y, seat.scale.z * 1.3);
        obj.position.x += b.fwd.x * 0.03 * M; obj.position.y += b.fwd.y * 0.03 * M; obj.position.z += b.fwd.z * 0.03 * M;
        bootSeats[obj.name] = seat.margins;
      } else if (foot && toe) {
        foot.getWorldPosition(v); toe.getWorldPosition(v2);
        obj.position.copy(v);
        var dx = v2.x - v.x, dz = v2.z - v.z, dy = v2.y - v.y;
        var yaw = Math.atan2(dx, dz), horiz = Math.hypot(dx, dz) || 1;
        obj.rotation.set(-Math.atan2(dy, horiz) * 0.8, yaw, 0);
        obj.position.x += Math.sin(yaw) * 0.03 * M;
        obj.position.z += Math.cos(yaw) * 0.03 * M;
      } else {
        at(obj, foot, av, 0.04, side, 0, 0, 0.03);
      }
    }
    function update(dt) {
      dt = (typeof dt === 'number' && dt > 0 && dt < 0.5) ? dt : 0.016;
      _t += dt; elapsed = _t;
      var av = o.getAvatar && o.getAvatar(); if (!av) { g.visible = false; return; }
      g.visible = av.visible !== false; if (bones.av !== av) findBones(av);
      av.updateMatrixWorld(true);
      if (_prevPos) { var dx = av.position.x - _prevPos.x, dz = av.position.z - _prevPos.z; _speed = _speed * 0.8 + (Math.sqrt(dx * dx + dz * dz) / dt / M) * 0.2; }
      _prevPos = { x: av.position.x, z: av.position.z };
      if (root.WorldClothingFit) root.WorldClothingFit.applyFlow(flow, _t, _speed);
      var eq = S.equipped;
      st = { diveMask: eq.dive === 'dive-mask', tank: eq.tank === 'dive-tank', poison: eq.mask === 'poison-mask', jacket: eq.jacket === 'ice-jacket', iceBoots: eq.boots === 'ice-boots', lavaBoots: eq.boots === 'ember-boots', shield: eq.shield || null, detail: detailSpec };
      diveMask.visible = st.diveMask; tank.visible = st.tank; poison.visible = st.poison; jacket.visible = st.jacket;
      iceBoots[0].visible = iceBoots[1].visible = st.iceBoots; lavaBoots[0].visible = lavaBoots[1].visible = st.lavaBoots;
      buckler.visible = st.shield === 'buckler'; tower.visible = st.shield === 'tower'; aegis.visible = st.shield === 'aegis';
      if (st.diveMask) { at(diveMask, bones.head, av, 0.9, 0); if (bones.head && root.WorldClothingFit) { var hb = boneBasis(bones.head); setBasis(diveMask, root.WorldClothingFit.orientBasis(hb.x, { x: 0, y: 1, z: 0 }, { x: -hb.x.z, y: 0, z: hb.x.x })); } }
      if (st.poison) { at(poison, bones.head, av, 0.9, 0); if (bones.head && root.WorldClothingFit) { var pb = boneBasis(bones.head); setBasis(poison, root.WorldClothingFit.orientBasis(pb.x, { x: 0, y: 1, z: 0 }, { x: -pb.x.z, y: 0, z: pb.x.x })); } }
      if (st.tank) at(tank, bones.chest, av, 0.62, 0, 0.24, -0.02);
      if (st.jacket) { var jb = null; if (bones.chest && root.WorldClothingFit) { var cb = boneBasis(bones.chest); jb = root.WorldClothingFit.orientBasis(cb.x, cb.y, cb.z); setBasis(jacket, jb); } if (bones.head) { bones.head.getWorldPosition(v); var up = jb ? jb.up : { x: 0, y: 1, z: 0 }; jacket.position.set(v.x - up.x * 0.24 * M, v.y - up.y * 0.24 * M, v.z - up.z * 0.24 * M); } else if (bones.chest) { bones.chest.getWorldPosition(v); jacket.position.copy(v); } else at(jacket, null, av, 0.62, 0, 0, 0.1); } // origin at the neck station (head - 0.24 along chest up): collar below the chin, panels chest->hip, sleeves meet at the shoulders
      var sleeveOk = false;
      if (st.jacket) {
        sleeveOk = placeLimb(sleeves[0].upper, bones.la, bones.lfa) && placeLimb(sleeves[0].fore, bones.lfa, bones.lh) && placeLimb(sleeves[1].upper, bones.ra, bones.rfa) && placeLimb(sleeves[1].fore, bones.rfa, bones.rh);
      }
      sleeves.forEach(function (s) { s.upper.visible = s.fore.visible = st.jacket && sleeveOk; });
      st.sleevesFollowArms = sleeveOk;
      if (st.iceBoots) { placeBoot(iceBoots[0], bones.lf, bones.lt, bones.ll, av, 1, 'ice'); placeBoot(iceBoots[1], bones.rf, bones.rt, bones.rl, av, -1, 'ice'); }
      if (st.lavaBoots) { placeBoot(lavaBoots[0], bones.lf, bones.lt, bones.ll, av, 1, 'lava'); placeBoot(lavaBoots[1], bones.rf, bones.rt, bones.rl, av, -1, 'lava'); }
      st.bootSeats = bootSeats;
      var sh = st.shield === 'buckler' ? buckler : st.shield === 'tower' ? tower : st.shield === 'aegis' ? aegis : null;
      if (sh) { at(sh, bones.lh, av, 0.55, 2.2, 0, -0.3, 0.18); sh.rotation.x = -0.06; sh.rotation.z = 0.04; }
      if (!root.WorldClothingFit) {
        flow.forEach(function (f) {
          if (f.kind === 'hem') f.obj.rotation.x = Math.sin(elapsed * 1.3 + f.phase) * 0.02;
          else f.obj.rotation.z = Math.sin(elapsed * 2.0 + f.phase) * 0.015;
        });
      }
      bubbles.forEach(function (b) {
        var p = (elapsed * b.speed + b.phase) % 1;
        b.mesh.position.set((b.x + Math.sin(elapsed * 2 + b.phase * 6) * 0.01) * M, (b.y + p * 0.34) * M, b.z * M);
        b.mesh.scale.setScalar(0.7 + p * 0.7);
        b.mesh.visible = st.diveMask;
      });
    }
    return { group: g, update: update, state: function () { return st; }, detailSpec: detailSpec, dispose: function () { o.scene.remove(g); } };
  }
  function bootCoverage(kind) {
    if (!root.WorldClothingFit) return null;
    return root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope(kind));
  }
  root.WorldSurvivalGear = { CATALOG: CATALOG, BREATH_SEC: BREATH_SEC, grant: grant, equip: equip, unequip: unequip, equipped: equipped, owned: owned, gearForHazards: gearForHazards, protectionRead: protectionRead, breathStep: breathStep, useHealthPack: useHealthPack, state: state, build: build, bootCoverage: bootCoverage, receipts: function () { return receipts.slice(); }, saveOk: function () { return lastSaveOk; }, _reset: function () { S = fresh(); save(); } };
})(typeof window !== 'undefined' ? window : globalThis);
