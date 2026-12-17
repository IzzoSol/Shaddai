/* world-wearables.js — CLOTHING + ACCESSORIES (Israel 2026-12-01; redo after the
 * samurai-set rejection: sleek seated boots, dense layered garments, rich weathered
 * materials, flowing pieces with real movement reads).
 *
 * Wearable clothing/accessories on the proven fit seam (world-clothing-fit.js):
 * boots seat via seatBoot on the measured foot envelope with the exact seat scale
 * (no second stretch); head/torso/waist/wrist/shin pieces prove coverage against
 * station envelopes. Layered-slice depth (stacked tapered bands, shingled panels,
 * instanced feathers/leaves) informs the construction, but every shipped piece is
 * real 3D geometry meshed to the body — no flat sprite substitutes.
 *
 * No prices anywhere. Pieces are grant/loot-gated through ShdInv. Hazard reads are
 * PROPOSAL-labelled where they exist (Israel tunes); most pieces are cosmetic/identity.
 * Founder set/pricing stays Israel's ruling — nothing here locks either.
 *
 *   WorldWearables.CATALOG · grant(id) · equip(id) · unequip(slot) · revoke(id) · equipped() · state()
 *   WorldWearables.build({THREE, scene, height, getAvatar}) -> {update(dt), state(), detailSpec, dispose()}
 */
(function (root) {
  'use strict';
  var CATALOG = [
    { id: 'sand-boots', slot: 'boots', name: 'Sand Boots', kind: 'sand', wears: 'Gaitered boots that keep sand out.', where: 'Sand Sea and desert areas.', proposal: { 'mask-sand': 2 } },
    { id: 'storm-boots', slot: 'boots', name: 'Storm Boots', kind: 'storm', wears: 'Tall sealed boots for flooded streets and storm wash.', where: 'Storm coast, flooded areas, heavy rain.' },
    { id: 'trail-boots', slot: 'boots', name: 'Trail Boots', kind: 'trail', wears: 'Lugged boots with leaf guards for rough ground.', where: 'Forest, swamp edges, mountain paths.' },
    { id: 'sun-hood', slot: 'head', name: 'Sun Hood', wears: 'Wide brim and neck drape against hard sun.', where: 'Sand Sea, open desert, bright coasts.', proposal: { 'resist-sun': 0.2 } },
    { id: 'lantern-cap', slot: 'head', name: 'Lantern Cap', wears: 'Cap with a small glow bead that lights your steps.', where: 'Night travel, caves, dark forest.' },
    { id: 'rain-poncho', slot: 'torso', name: 'Rain Poncho', wears: 'Layered storm poncho that sheds rain off the shoulders.', where: 'Storm coast and rainy realms.', proposal: { 'resist-storm': 0.15 } },
    { id: 'reef-rashguard', slot: 'torso', name: 'Reef Rashguard', wears: 'Close-fit swim top for long dives.', where: 'Reef, harbors, swimming anywhere.' },
    { id: 'leaf-cloak', slot: 'cloak', name: 'Leaf Cloak', wears: 'Layered leaf cloak that breaks up your outline in green places.', where: 'Forest and meadow travel.' },
    { id: 'grip-gloves', slot: 'hands', name: 'Grip Gloves', wears: 'Padded gloves with grip palms for climbing and tools.', where: 'Climbing, forging, rough work.' },
    { id: 'satchel-belt', slot: 'waist', name: 'Satchel Belt', wears: 'Belt with a side satchel and tool loops.', where: 'Everywhere — carries the small things.' },
    { id: 'knee-guards', slot: 'legs', name: 'Knee Guards', wears: 'Padded guards strapped over the knees.', where: 'Climbing, kneeling work, rough landings.' },
    { id: 'straw-hat', slot: 'head', name: 'Straw Hat', wears: 'Woven wide-brim hat with layered straw rings and a chin cord.', where: 'Fields, roads, and bright open country.' },
    { id: 'feather-mantle', slot: 'mantle', name: 'Feather Mantle', wears: 'Layered feather mantle over the shoulders, flowing as you move.', where: 'Ceremony, high places, cold wind.' },
    { id: 'wrap-sash', slot: 'waist', name: 'Wrap Sash', wears: 'Patterned wrapped sash with knotted tails.', where: 'Everywhere — worn over robes and travel clothes.' },
    { id: 'flowing-scarf', slot: 'neck', name: 'Flowing Scarf', wears: 'Long layered scarf that streams behind you as you move.', where: 'Roads, high places, cold wind.' }
  ];
  var byId = {}; CATALOG.forEach(function (c) { byId[c.id] = c; });
  /* Store apparel reconciliation (2026-12-16, lane J): world-shops.js sells 5 apparel
     SKUs whose ids never matched this catalog, so bought apparel could not be worn.
     Each shop id maps to the closest EXISTING garment builder below — no new geometry
     styles, no prices here (shop prices stay in world-shops.js). The distinct neon/holo
     look of the shop names is PROPOSAL until Izzo approves dedicated builders; what
     equips today is the mapped garment, labelled as such in the equip message. */
  var SHOP_MAP = {
    'sf-neon-jacket': 'reef-rashguard',   /* torso: close-fit top + sleeves */
    'sf-holo-visor': 'lantern-cap',       /* head: cap + front glow bead */
    'sf-grav-sneakers': 'storm-boots',    /* boots: sealed shell, glow trim */
    'sf-lumen-gloves': 'grip-gloves',     /* hands: cuffed gloves */
    'sf-flux-scarf': 'flowing-scarf'      /* neck: layered streaming scarf */
  };
  function shopWearable(id) { var t = SHOP_MAP[id]; return (t && byId[t]) ? { id: t, slot: byId[t].slot, shopId: id } : null; }
  var REDO = {
    pass: '2026-12-01-redo',
    bootSeatScale: 'seatBoot-exact',
    bootSilhouette: 'sleek tapered toe, low vamp, slim shaft',
    mantleConstruction: 'shingled feather rows over a layered shoulder cape',
    sashConstruction: 'three wrapped cloth bands with patterned knot and segmented tails',
    scarfConstruction: 'layered neck wrap, chest fall, segmented streaming tails',
    hatConstruction: 'conical woven kasa with radial spokes and chin cords'
  };
  var KEY = 'shd_wearables_v1';
  function fresh() { return { equipped: {} }; }
  var S = (function () { try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && j.equipped) return j; } catch (e) { } return fresh(); })();
  var lastSaveOk = true, receipts = [];
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(S)); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
  function receipt(action, id, ok, extra) { var r = { action: action, item: id, ok: !!ok, saveOk: lastSaveOk, at: Date.now() }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
  function invCount(id) { return root.ShdInv && root.ShdInv.get ? Math.max(0, +root.ShdInv.get(id) || 0) : 0; }
  function owned(id) { return (!!byId[id] || !!SHOP_MAP[id]) && invCount(id) > 0; }
  function grant(id) {
    var c = byId[id]; if (!c) return { ok: false, msg: 'Unknown item' };
    if (!root.ShdInv || !root.ShdInv.add) return { ok: false, msg: 'No inventory' };
    var before = invCount(id); try { root.ShdInv.add(id, 1); } catch (e) { return { ok: false, msg: 'Inventory failed', receipt: receipt('grant', id, false, { reason: 'inventory' }) }; }
    if (invCount(id) < before + 1) return { ok: false, msg: 'Inventory failed', receipt: receipt('grant', id, false, { reason: 'inventory' }) };
    return { ok: true, msg: c.name + ' acquired', receipt: receipt('grant', id, true) };
  }
  function equip(id) {
    var shop = shopWearable(id), c = byId[id] || (shop && byId[shop.id]);
    if (!c) return { ok: false, msg: 'Unknown item' };
    if (!owned(id)) return { ok: false, msg: c.name + ' not owned — found in the world or granted', receipt: receipt('equip', id, false, { reason: 'not-owned' }) };
    var before = S.equipped[c.slot] || null; S.equipped[c.slot] = c.id;
    if (!save()) { if (before) S.equipped[c.slot] = before; else delete S.equipped[c.slot]; return { ok: false, msg: 'Gear storage failed', receipt: receipt('equip', id, false, { reason: 'save' }) }; }
    return { ok: true, msg: c.name + ' on — ' + c.wears, receipt: receipt('equip', id, true, shop ? { wears: c.id } : null) };
  }
  function unequip(slot) {
    var before = S.equipped[slot] || null; if (!before) return { ok: false, msg: 'Nothing worn there' };
    delete S.equipped[slot];
    if (!save()) { S.equipped[slot] = before; return { ok: false, msg: 'Gear storage failed', receipt: receipt('unequip', before, false, { reason: 'save' }) }; }
    return { ok: true, msg: (byId[before] ? byId[before].name : before) + ' off', receipt: receipt('unequip', before, true) };
  }
  /* Sell-back seam (2026-12-16 lane L): caller removes the item from inventory
     FIRST (world-shops sell does inv.take before syncRevoke, gear pattern), then
     revoke unequips the garment only when no ownership source remains — the
     catalog garment itself or any shop id mapping to it. Selling one of two
     copies, or the shop scarf while owning a granted Flowing Scarf, keeps it
     worn. Save failure restores the slot and reports ok:false (fail-closed:
     the shop then rolls the sale back). */
  function revoke(id) {
    var shop = shopWearable(id), c = byId[id] || (shop && byId[shop.id]);
    if (!c) return { ok: false, msg: 'Unknown item' };
    if (S.equipped[c.slot] !== c.id) return { ok: true, msg: c.name + ' not worn', receipt: receipt('revoke', id, true, { wears: c.id, unequipped: null }) };
    var stillOwned = invCount(c.id) > 0 || Object.keys(SHOP_MAP).some(function (k) { return SHOP_MAP[k] === c.id && invCount(k) > 0; });
    if (stillOwned) return { ok: true, msg: c.name + ' stays on — still owned', receipt: receipt('revoke', id, true, { wears: c.id, unequipped: null, kept: true }) };
    delete S.equipped[c.slot];
    if (!save()) { S.equipped[c.slot] = c.id; return { ok: false, msg: 'Gear storage failed', receipt: receipt('revoke', id, false, { reason: 'save' }) }; }
    return { ok: true, msg: c.name + ' off', receipt: receipt('revoke', id, true, { wears: c.id, unequipped: c.slot }) };
  }
  function equipped() { return Object.assign({}, S.equipped); }
  function state() { return { equipped: equipped() }; }

  /* Built bounds per piece (metres, station frame) — proven against station envelopes. */
  var BOUNDS = {
    'sun-hood': { rx: 0.16, rz: 0.165, yTop: 0.185, yBot: -0.1 },
    'lantern-cap': { rx: 0.12, rz: 0.13, yTop: 0.19, yBot: -0.075 },
    'rain-poncho': { rx: 0.192, rz: 0.148, yTop: 0.09, yBot: -0.5 },
    'reef-rashguard': { rx: 0.172, rz: 0.125, yTop: 0.085, yBot: -0.46 },
    'leaf-cloak': { rx: 0.21, rz: 0.168, yTop: 0.07, yBot: -0.55 },
    'grip-gloves': { rx: 0.046, rz: 0.046, yTop: 0.03, yBot: -0.13 },
    'satchel-belt': { rx: 0.168, rz: 0.132, yTop: 0.045, yBot: -0.085 },
    'knee-guards': { rx: 0.06, rz: 0.06, yTop: 0.055, yBot: -0.13 },
    'straw-hat': { rx: 0.208, rz: 0.208, yTop: 0.19, yBot: -0.075 },
    'feather-mantle': { rx: 0.2, rz: 0.16, yTop: 0.07, yBot: -0.5 },
    'wrap-sash': { rx: 0.172, rz: 0.137, yTop: 0.05, yBot: -0.09 },
    'flowing-scarf': { rx: 0.2, rz: 0.16, yTop: 0.07, yBot: -0.46 }
  };

  function build(o) {
    if (typeof location !== 'undefined' && /[?&]wear=0/.test(location.search || '')) return null;
    var THREE = o.THREE, H = o.height || 7, M = H / 1.8;
    var g = new THREE.Group(); g.name = 'wearables'; o.scene.add(g);
    var _t = 0, _speed = 0, _prevPos = null, flow = [];
    function std(c, e, ei, x) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6, metalness: 0, emissive: e || 0, emissiveIntensity: ei || 0, side: THREE.DoubleSide }, x || {})); }
    var MAT = {
      sand: std(0xc9a86a, 0x2a1c05, 0.15, { roughness: 0.85 }),
      sandDark: std(0x9a7a45, 0x1c1204, 0.12, { roughness: 0.9 }),
      storm: std(0x2a4a6a, 0x081c2e, 0.2, { roughness: 0.5 }),
      stormHi: std(0x27e0ff, 0x27e0ff, 0.9, { roughness: 0.35 }),
      trail: std(0x5a4632, 0x140c04, 0.12, { roughness: 0.85 }),
      leaf: std(0x2e7d46, 0x0a2e16, 0.18, { roughness: 0.8 }),
      leafLight: std(0x4da862, 0x123d20, 0.2, { roughness: 0.75 }),
      cloth: std(0xe8dcc0, 0x2a2110, 0.1, { roughness: 0.95 }),
      poncho: std(0x3a6a9a, 0x0a2438, 0.2, { roughness: 0.55 }),
      ponchoDark: std(0x2a5078, 0x06182a, 0.15, { roughness: 0.6 }),
      reef: std(0x127a8a, 0x06303a, 0.25, { roughness: 0.45 }),
      reefAccent: std(0xff8a5e, 0x8a2a08, 0.3, { roughness: 0.5 }),
      leather: std(0x6a4a2e, 0x180c02, 0.1, { roughness: 0.8 }),
      leatherDark: std(0x3d2b1d, 0x0d0602, 0.08, { roughness: 0.88 }),
      clothDark: std(0x2b241d, 0x080604, 0.06, { roughness: 0.96 }),
      clothIndigo: std(0x263d5c, 0x050d18, 0.08, { roughness: 0.92 }),
      clothRusset: std(0x7a4030, 0x180806, 0.08, { roughness: 0.94 }),
      clothCream: std(0xd8c7a3, 0x241a0c, 0.08, { roughness: 0.96 }),
      featherDark: std(0x33291f, 0x090604, 0.06, { roughness: 0.95 }),
      featherRusset: std(0x8a5636, 0x1c0d04, 0.08, { roughness: 0.92 }),
      featherCream: std(0xe2d2ae, 0x2a1e0e, 0.08, { roughness: 0.95 }),
      featherSlate: std(0x59666d, 0x0c1216, 0.08, { roughness: 0.9 }),
      strawLight: std(0xd9bd7a, 0x2a1c05, 0.1, { roughness: 0.92 }),
      strawDark: std(0xa67c3f, 0x1c1204, 0.08, { roughness: 0.95 }),
      steel: std(0xc7d5df, 0x101820, 0.18, { metalness: 1, roughness: 0.28 }),
      brass: std(0xd8b13a, 0x3a2600, 0.22, { metalness: 1, roughness: 0.3 }),
      glow: std(0xffe9a3, 0xffc83a, 1.6, { roughness: 0.3 }),
      rubber: std(0x151a20, 0, 0, { roughness: 0.82 })
    };
    var GEO = {
      tread: new THREE.BoxGeometry(0.024 * M, 0.012 * M, 0.04 * M),
      rivet: new THREE.SphereGeometry(0.008 * M, 8, 6),
      stitch: new THREE.SphereGeometry(0.0035 * M, 6, 5),
      leaf: new THREE.SphereGeometry(0.03 * M, 10, 7),
      spoke: new THREE.BoxGeometry(0.005 * M, 0.0035 * M, 0.155 * M),
      diamond: new THREE.BoxGeometry(0.014 * M, 0.014 * M, 0.006 * M)
    };
    function add(parent, geo, material, x, y, z, rx, ry, rz, sx, sy, sz) {
      var m = new THREE.Mesh(geo, material);
      m.position.set((x || 0) * M, (y || 0) * M, (z || 0) * M);
      m.rotation.set(rx || 0, ry || 0, rz || 0);
      m.scale.set(sx || 1, sy || 1, sz || 1);
      m.castShadow = true; parent.add(m); return m;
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
      m.scale.set(sx || 1, 1, sz || 1); return m;
    }
    function tube(parent, pts, r, material, seg) {
      var curve = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p[0] * M, p[1] * M, p[2] * M); }));
      var m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg || 24, r * M, 8, false), material);
      m.castShadow = true; parent.add(m); return m;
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

    /* Layered-slice construction: stacked tapered bands give real 3D depth the way
       slice-stacking gives pseudo-depth — but as solid geometry that wraps the body. */
    function bandStack(parent, bands, sx, sz) {
      bands.forEach(function (b) {
        panel(parent, b.r, b.h, b.mat, 0, b.y, 0, b.ts == null ? 0 : b.ts, b.tl == null ? Math.PI * 2 : b.tl, sx, sz);
      });
    }
    /* Shingled rows around the back/sides: each scale is a flattened, elongated 3D
       feather/leaf overlapping the row below, so the garment reads dense from the
       back, side, and shoulder line instead of as a few floating tabs. */
    function backShingles(parent, rows) {
      rows.forEach(function (row) {
        [0, 1].forEach(function (layer) {
          var transforms = [];
          for (var i = 0; i < row.count; i++) {
            var a = -row.spread / 2 + row.spread * (row.count === 1 ? 0.5 : (i + layer * 0.5) / row.count);
            var jitter = ((i * 29 + layer * 13) % 5 - 2) * 0.006;
            var lenK = 0.88 + ((i * 37 + layer * 11) % 5) * 0.07;
            transforms.push([
              Math.sin(a) * (row.rx - layer * 0.004),
              row.y + jitter - layer * 0.018,
              -Math.cos(a) * (row.rz - layer * 0.003),
              Math.cos(a) * 0.28,
              -a,
              -Math.sin(a) * 0.34,
              row.sx, row.sy * lenK, row.sz
            ]);
          }
          inst(parent, GEO.leaf, layer ? (row.altMat || row.mat) : row.mat, transforms);
        });
      });
    }
    function taperedPanel(parent, rt, rb, h, material, x, y, z, thetaStart, thetaLength, sx, sz) {
      var m = add(parent, new THREE.CylinderGeometry(rt * M, rb * M, h * M, 30, 1, true, thetaStart, thetaLength), material, x, y, z);
      m.scale.set(sx || 1, 1, sz || 1); return m;
    }
    /* A cloth tail built from hinged-looking segments along a curve. The outer
       group carries the authored sweep; the inner flow group moves it in play. */
    function segmentedTail(parent, x, y, z, side, mats, len, phase, back, width) {
      var outer = new THREE.Group(); outer.position.set(x * M, y * M, z * M); parent.add(outer);
      var inner = new THREE.Group(); outer.add(inner);
      var n = 6, w = width || 0.062;
      for (var i = 0; i < n; i++) {
        var seg = box(inner, w - i * 0.002, len / n + 0.07, 0.011, mats[i % mats.length],
          side * i * 0.01, -0.03 - i * (len / n), (back ? -1 : 1) * i * 0.018,
          (back ? 0.16 : -0.08) + i * 0.06, 0, side * (0.04 + i * 0.04));
        seg.castShadow = true;
      }
      box(inner, w - 0.004, 0.016, 0.012, MAT.brass, side * 0.08, -0.03 - len, (back ? -1 : 1) * 0.13, back ? 0.5 : -0.2, 0, side * 0.24);
      [-0.018, 0, 0.018].forEach(function (fx) {
        box(inner, 0.006, 0.035, 0.008, mats[0], side * 0.08 + fx, -0.05 - len, (back ? -1 : 1) * 0.135, back ? 0.5 : -0.2, 0, side * 0.24);
      });
      flowPart(inner, 'hem', phase || 0);
      return outer;
    }

    // ---------- boots: sand / storm / trail on the shared measured shell ----------
    function bootPair(kind) {
      return [-1, 1].map(function (side) {
        var f = new THREE.Group(); f.name = kind + '-boot-' + (side < 0 ? 'left' : 'right'); f.rotation.order = 'YXZ';
        var shell = kind === 'sand' ? MAT.sand : kind === 'storm' ? MAT.storm : MAT.trail;
        var accent = kind === 'sand' ? MAT.sandDark : kind === 'storm' ? MAT.stormHi : MAT.leaf;
        var shaft = new THREE.Group(); shaft.name = kind + '-boot-shaft'; f.userData.shaft = shaft;
        /* Sleek seated shell: the local bounds still meet BOOT_GEOMETRY, but the
           visible mass is a low tapered toe and slim shaft — no toe ball, no
           second stretch after seatBoot. */
        box(f, 0.19, 0.03, 0.44, MAT.rubber, 0, -0.12, 0.095);
        sph(f, 0.075, MAT.rubber, 0, -0.115, 0.305, 1.22, 0.32, 1.25);
        box(f, 0.145, 0.034, 0.09, MAT.rubber, 0, -0.11, -0.085);
        [-1, 1].forEach(function (s) { box(f, 0.01, 0.014, 0.34, MAT.leatherDark, s * 0.086, -0.098, 0.08); });
        var lugs = [];
        [-0.06, 0.03, 0.12, 0.21].forEach(function (z) { [-0.045, 0.045].forEach(function (x) { lugs.push([x, -0.124, z]); }); });
        inst(f, GEO.tread, kind === 'trail' ? MAT.steel : MAT.rubber, lugs);
        /* Lofted upper: one sleek shell following the foot profile from heel
           to toe, replacing stacked ellipsoids. */
        (function () {
          var rings = [
            [-0.1, 0.055, 0.02, -0.1], [-0.04, 0.068, 0.045, -0.105], [0.03, 0.072, 0.055, -0.108],
            [0.1, 0.076, 0.063, -0.11], [0.17, 0.074, 0.065, -0.112], [0.23, 0.074, 0.065, -0.11],
            [0.29, 0.062, 0.05, -0.1], [0.34, 0.038, 0.022, -0.08], [0.365, 0.012, -0.01, -0.055]
          ];
          var SEG = 20, pos = [], idx = [];
          rings.forEach(function (r) {
            var cy = (r[2] + r[3]) / 2, ry = (r[2] - r[3]) / 2;
            for (var i = 0; i <= SEG; i++) {
              var a = i / SEG * Math.PI * 2;
              var ca = Math.cos(a), sa = Math.sin(a);
              var px = Math.sign(ca) * Math.pow(Math.abs(ca), 0.4) * r[1];
              var py = cy + Math.sign(sa) * Math.pow(Math.abs(sa), 0.55) * ry;
              pos.push(px * M, py * M, r[0] * M);
            }
          });
          for (var k = 0; k < rings.length - 1; k++) {
            for (var i2 = 0; i2 < SEG; i2++) {
              var a0 = k * (SEG + 1) + i2, b0 = a0 + SEG + 1;
              idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
            }
          }
          var geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          geo.setIndex(idx); geo.computeVertexNormals();
          add(f, geo, shell, 0, 0, 0);
        })();
        sph(f, 0.05, accent, 0, -0.02, 0.31, 1.1, 0.35, 0.7);
        sph(f, 0.06, shell, 0, -0.04, -0.085, 1.05, 0.75, 0.45);
        cyl(shaft, 0.07, 0.078, 0.17, shell, 0, 0.025, -0.01, 0, 0, 0, 24, true);
        tor(shaft, 0.071, 0.006, MAT.leatherDark, 0, 0.11, -0.01, Math.PI / 2, 0, 0, 1, 0.92, 1);
        cyl(shaft, 0.074, 0.08, 0.035, MAT.leatherDark, 0, -0.045, -0.01, 0, 0, 0, 24, true);
        box(shaft, 0.07, 0.1, 0.018, shell, 0, 0.02, 0.062, -0.1);
        var stitches = [];
        [-1, 1].forEach(function (s) {
          [-0.02, 0.05, 0.12, 0.19, 0.25].forEach(function (z) { stitches.push([s * 0.083, -0.055, z]); });
          box(f, 0.006, 0.014, 0.22, MAT.leatherDark, s * 0.08, -0.068, 0.08);
        });
        inst(f, GEO.stitch, MAT.brass, stitches);
        [0.015, 0.075].forEach(function (y) {
          tor(shaft, 0.078, 0.007, MAT.leatherDark, 0, y, -0.005, Math.PI / 2, 0, 0, 1.02, 0.9, 1);
          box(shaft, 0.026, 0.022, 0.01, MAT.steel, side * 0.082, y, 0.02, 0, side * 0.2);
        });
        if (kind === 'sand') {
          /* Gaiter: two slim wrapped bands and a drawcord, seated on the shaft. */
          bandStack(shaft, [{ r: 0.079, h: 0.04, y: 0.055, mat: MAT.sandDark }, { r: 0.076, h: 0.04, y: 0.095, mat: MAT.sand }], 1.02, 0.9);
          tor(shaft, 0.075, 0.006, MAT.leather, 0, 0.118, -0.005, Math.PI / 2, 0, 0, 1.02, 0.9, 1);
          tube(shaft, [[side * 0.07, 0.11, 0.03], [side * 0.085, 0.07, 0.045], [side * 0.078, 0.035, 0.05]], 0.004, MAT.leather, 10);
        } else if (kind === 'storm') {
          cyl(shaft, 0.072, 0.077, 0.06, shell, 0, 0.09, -0.01, 0, 0, 0, 24, true);
          tor(shaft, 0.074, 0.004, MAT.stormHi, 0, 0.118, -0.005, Math.PI / 2, 0, 0, 1.02, 0.9, 1);
          [-1, 1].forEach(function (s) { box(shaft, 0.003, 0.07, 0.006, MAT.stormHi, s * 0.078, 0.055, 0.025); });
          box(shaft, 0.004, 0.085, 0.006, MAT.stormHi, 0, 0.045, 0.072);
        } else {
          [-1, 1].forEach(function (s) {
            box(shaft, 0.008, 0.07, 0.05, MAT.leatherDark, s * 0.076, 0.035, 0.02);
            box(shaft, 0.008, 0.018, 0.06, MAT.leaf, s * 0.078, 0.075, 0.02);
          });
          box(f, 0.12, 0.016, 0.07, MAT.leatherDark, 0, -0.075, 0.27, -0.08);
          tor(shaft, 0.076, 0.006, MAT.leather, 0, 0.112, -0.005, Math.PI / 2, 0, 0, 1.02, 0.9, 1);
        }
        return f;
      });
    }
    var sandBoots = bootPair('sand'), stormBoots = bootPair('storm'), trailBoots = bootPair('trail');

    // ---------- sun hood: dome, wide brim, neck drape, chin cord ----------
    var sunHood = new THREE.Group(); sunHood.name = 'sun-hood-detail';
    sph(sunHood, 0.12, MAT.cloth, 0, 0.105, -0.01, 1.05, 0.8, 1.08);
    tor(sunHood, 0.155, 0.012, MAT.sand, 0, 0.085, 0.01, Math.PI / 2, 0, 0, 1.05, 1, 1);
    panel(sunHood, 0.155, 0.012, MAT.sand, 0, 0.085, 0.01, 0, Math.PI * 2, 1.05, 1);
    bandStack(sunHood, [
      { r: 0.13, h: 0.07, y: 0.01, mat: MAT.cloth, ts: 1.25, tl: 3.8 },
      { r: 0.14, h: 0.07, y: -0.055, mat: MAT.sand, ts: 1.25, tl: 3.8 }
    ], 1.05, 1.1);
    tor(sunHood, 0.118, 0.008, MAT.sandDark, 0, 0.075, 0, Math.PI / 2, 0, 0, 1.05, 0.95, 1);
    [-1, 1].forEach(function (s) {
      var cord = new THREE.Group(); cord.position.set(s * 0.09 * M, 0.02 * M, 0.06 * M); sunHood.add(cord);
      tube(cord, [[0, 0, 0], [s * 0.01, -0.07, 0.01], [0, -0.12, 0.015]], 0.005, MAT.sandDark, 10);
      sph(cord, 0.01, MAT.brass, 0, -0.125, 0.015);
      flowPart(cord, 'strap', s * 0.5);
    });

    // ---------- lantern cap: crown, brim, glow bead on a front arm ----------
    var lanternCap = new THREE.Group(); lanternCap.name = 'lantern-cap-detail';
    sph(lanternCap, 0.118, MAT.leather, 0, 0.08, 0, 1.02, 0.8, 1.08);
    tor(lanternCap, 0.115, 0.01, MAT.brass, 0, 0.045, 0, Math.PI / 2, 0, 0, 1.02, 0.95, 1);
    box(lanternCap, 0.13, 0.012, 0.09, MAT.leather, 0, 0.05, 0.13, 0.12);
    tube(lanternCap, [[0, 0.13, 0.05], [0, 0.16, 0.12], [0, 0.12, 0.17]], 0.006, MAT.brass, 12);
    sph(lanternCap, 0.02, MAT.glow, 0, 0.1, 0.175, 1, 1.25, 1);
    tor(lanternCap, 0.026, 0.004, MAT.brass, 0, 0.1, 0.175, Math.PI / 2);
    sph(lanternCap, 0.014, MAT.brass, 0, 0.17, 0);

    // ---------- rain poncho: stacked storm bands, hood ring, flowing hem ----------
    var poncho = new THREE.Group(); poncho.name = 'rain-poncho-detail';
    cyl(poncho, 0.1, 0.168, 0.11, MAT.poncho, 0, 0.035, 0, 0, 0, 0, 28, true).scale.set(1.08, 1, 0.8);
    /* Tapered wrap panels, not a barrel: chest narrows to the waist, then the
       hem flares; front, sides, and back overlap with diagonal storm flaps. */
    taperedPanel(poncho, 0.168, 0.156, 0.2, MAT.poncho, 0, -0.08, 0, -0.72, 1.44, 1.08, 0.8);
    taperedPanel(poncho, 0.156, 0.184, 0.2, MAT.poncho, 0, -0.27, 0, -0.72, 1.44, 1.08, 0.8);
    taperedPanel(poncho, 0.174, 0.162, 0.19, MAT.ponchoDark, 0, -0.085, 0, 0.78, 1.5, 1.08, 0.8);
    taperedPanel(poncho, 0.162, 0.188, 0.19, MAT.ponchoDark, 0, -0.265, 0, 0.78, 1.5, 1.08, 0.8);
    taperedPanel(poncho, 0.172, 0.16, 0.2, MAT.poncho, 0, -0.08, 0, 2.36, 1.58, 1.08, 0.8);
    taperedPanel(poncho, 0.16, 0.19, 0.2, MAT.poncho, 0, -0.27, 0, 2.36, 1.58, 1.08, 0.8);
    taperedPanel(poncho, 0.174, 0.162, 0.19, MAT.ponchoDark, 0, -0.085, 0, 4.02, 1.5, 1.08, 0.8);
    taperedPanel(poncho, 0.162, 0.188, 0.19, MAT.ponchoDark, 0, -0.265, 0, 4.02, 1.5, 1.08, 0.8);
    taperedPanel(poncho, 0.17, 0.164, 0.3, MAT.clothRusset, 0, -0.16, 0, -0.62, 0.78, 1.08, 0.8);
    taperedPanel(poncho, 0.168, 0.17, 0.24, MAT.ponchoDark, 0, -0.19, 0, 0.18, 0.62, 1.08, 0.8);
    box(poncho, 0.018, 0.34, 0.012, MAT.clothRusset, -0.035, -0.16, 0.138, 0, 0, 0.42);
    box(poncho, 0.018, 0.3, 0.012, MAT.clothCream, 0.045, -0.18, 0.136, 0, 0, -0.36);
    tube(poncho, [[-0.12, 0.02, 0.105], [-0.02, -0.12, 0.145], [0.09, -0.3, 0.13]], 0.004, MAT.brass, 14);
    [-0.07, -0.19, -0.31].forEach(function (y, i) {
      taperedPanel(poncho, 0.176 - i * 0.004, 0.18 + i * 0.003, 0.07, i % 2 ? MAT.poncho : MAT.ponchoDark, 0, y, 0, -0.68, 1.36, 1.08, 0.8);
    });
    [-1, 1].forEach(function (s) {
      sph(poncho, 0.052, MAT.poncho, s * 0.168, 0.005, 0, 1.3, 0.55, 1.05);
      panel(poncho, 0.176, 0.16, MAT.ponchoDark, 0, -0.05, 0, s > 0 ? 1.05 : 4.55, 0.85, 1.08, 0.8);
    });
    panel(poncho, 0.12, 0.075, MAT.ponchoDark, 0, 0.055, 0, 2.1, 2.1, 1.05, 0.85);
    box(poncho, 0.1, 0.09, 0.018, MAT.ponchoDark, 0, -0.18, 0.145, 0.05);
    inst(poncho, GEO.rivet, MAT.brass, [[-0.04, -0.15, 0.16], [0.04, -0.15, 0.16], [-0.055, -0.3, 0.155], [0.055, -0.3, 0.155]]);
    var ponchoHem = new THREE.Group(); ponchoHem.position.set(0, -0.38 * M, 0); poncho.add(ponchoHem);
    panel(ponchoHem, 0.184, 0.1, MAT.ponchoDark, 0, -0.05, 0, -0.7, 1.4, 1.08, 0.8);
    panel(ponchoHem, 0.186, 0.11, MAT.poncho, 0, -0.055, 0, 2.35, 1.6, 1.08, 0.8);
    var hemPoints = [];
    for (var hi = 0; hi < 18; hi++) { var ha = hi / 18 * Math.PI * 2; hemPoints.push([Math.sin(ha) * 0.198, -0.105, Math.cos(ha) * 0.148, 0, ha, 0.78, 0.75]); }
    inst(ponchoHem, GEO.diamond, MAT.ponchoDark, hemPoints);
    flowPart(ponchoHem, 'hem', 0.3);

    // ---------- reef rashguard: close bands, accent stripes, collar ----------
    var rashguard = new THREE.Group(); rashguard.name = 'reef-rashguard-detail';
    cyl(rashguard, 0.1, 0.16, 0.11, MAT.reef, 0, 0.03, 0, 0, 0, 0, 24, true).scale.set(1.06, 1, 0.76);
    bandStack(rashguard, [
      { r: 0.162, h: 0.2, y: -0.08, mat: MAT.reef },
      { r: 0.155, h: 0.18, y: -0.26, mat: MAT.reef },
      { r: 0.15, h: 0.12, y: -0.4, mat: MAT.reef }
    ], 1.06, 0.76);
    [0.0, -0.17, -0.34].forEach(function (y, i) { tor(rashguard, [0.16, 0.154, 0.15][i], 0.005, MAT.reefAccent, 0, y, 0, Math.PI / 2, 0, 0, 1.06, 0.76, 1); });
    panel(rashguard, 0.105, 0.05, MAT.reef, 0, 0.045, 0, 0, Math.PI * 2, 1.02, 0.85);
    panel(rashguard, 0.166, 0.3, MAT.reefAccent, 0, -0.16, 0, -0.5, 0.72, 1.06, 0.76);
    panel(rashguard, 0.164, 0.26, MAT.reef, 0, -0.18, 0, 0.25, 0.62, 1.06, 0.76);
    box(rashguard, 0.012, 0.4, 0.009, MAT.reefAccent, 0, -0.2, 0.12);
    [-1, 1].forEach(function (s) {
      sph(rashguard, 0.048, MAT.reef, s * 0.162, 0.005, 0, 1.25, 0.62, 1.05);
      box(rashguard, 0.008, 0.28, 0.012, MAT.reefAccent, s * 0.165, -0.2, 0.02, 0, 0, s * 0.04);
    });

    // ---------- sleeves: arm-following garment sleeves for poncho/rashguard ----------
    function sleeveSet(kind) {
      function limb(rTop, rBot, len, mat, accentMat) {
        var f = new THREE.Group();
        cyl(f, rTop, rBot, len, mat, 0, -len / 2, 0, 0, 0, 0, 20, true);
        tor(f, rBot + 0.004, 0.006, accentMat, 0, -len + 0.012, 0, Math.PI / 2);
        tor(f, rTop + 0.003, 0.005, accentMat, 0, -0.03, 0, Math.PI / 2);
        if (kind === 'poncho') {
          panel(f, rBot + 0.006, len * 0.42, MAT.ponchoDark, 0, -len * 0.62, 0, -0.7, 1.4, 1, 1);
          tor(f, rBot + 0.007, 0.004, MAT.stormHi, 0, -len * 0.42, 0, Math.PI / 2);
        } else {
          box(f, 0.008, len * 0.72, 0.01, MAT.reefAccent, rBot + 0.002, -len / 2, 0);
        }
        return f;
      }
      return {
        upper: kind === 'poncho' ? limb(0.078, 0.066, 0.27, MAT.poncho, MAT.ponchoDark) : limb(0.052, 0.046, 0.26, MAT.reef, MAT.reefAccent),
        fore: kind === 'poncho' ? limb(0.062, 0.052, 0.24, MAT.ponchoDark, MAT.stormHi) : limb(0.044, 0.038, 0.23, MAT.reef, MAT.reefAccent)
      };
    }
    var ponchoSleeves = [sleeveSet('poncho'), sleeveSet('poncho')];
    var rashSleeves = [sleeveSet('rash'), sleeveSet('rash')];

    // ---------- leaf cloak: stacked leaf bands down the back, clasp, flowing tail ----------
    var cloak = new THREE.Group(); cloak.name = 'leaf-cloak-detail';
    taperedPanel(cloak, 0.158, 0.18, 0.13, MAT.leaf, 0, -0.04, 0, 1.75, 2.8, 1.06, 0.8);
    taperedPanel(cloak, 0.18, 0.196, 0.14, MAT.leafLight, 0, -0.16, 0, 1.75, 2.8, 1.06, 0.8);
    taperedPanel(cloak, 0.196, 0.206, 0.14, MAT.leaf, 0, -0.29, 0, 1.75, 2.8, 1.06, 0.8);
    taperedPanel(cloak, 0.206, 0.212, 0.12, MAT.leafLight, 0, -0.41, 0, 1.85, 2.6, 1.06, 0.8);
    backShingles(cloak, [
      { count: 24, spread: 4.5, rx: 0.176, rz: 0.142, y: -0.035, mat: MAT.leafLight, altMat: MAT.leaf, sx: 1.15, sy: 1.65, sz: 0.22 },
      { count: 26, spread: 4.6, rx: 0.192, rz: 0.154, y: -0.145, mat: MAT.leaf, altMat: MAT.leafLight, sx: 1.2, sy: 1.75, sz: 0.22 },
      { count: 26, spread: 4.6, rx: 0.204, rz: 0.163, y: -0.26, mat: MAT.leafLight, altMat: MAT.leaf, sx: 1.2, sy: 1.75, sz: 0.22 },
      { count: 22, spread: 4.3, rx: 0.21, rz: 0.168, y: -0.37, mat: MAT.leaf, altMat: MAT.leafLight, sx: 1.12, sy: 1.65, sz: 0.22 }
    ]);
    [-1, 1].forEach(function (s) { sph(cloak, 0.052, MAT.leaf, s * 0.165, 0.005, 0, 1.3, 0.5, 1.05); });
    sph(cloak, 0.022, MAT.brass, 0, 0.03, 0.135);
    tube(cloak, [[-0.1, 0.05, 0.1], [0, 0.03, 0.135], [0.1, 0.05, 0.1]], 0.006, MAT.leather, 12);
    var cloakTail = new THREE.Group(); cloakTail.position.set(0, -0.42 * M, -0.12 * M); cloak.add(cloakTail);
    panel(cloakTail, 0.178, 0.14, MAT.leaf, 0, -0.07, 0.02, 1.9, 2.5, 1.06, 0.8);
    backShingles(cloakTail, [{ count: 16, spread: 3.8, rx: 0.18, rz: 0.145, y: -0.08, mat: MAT.leafLight, altMat: MAT.leaf, sx: 1.05, sy: 1.55, sz: 0.22 }]);
    flowPart(cloakTail, 'hem', 1.1);

    // ---------- grip gloves: cuff, palm shell, knuckle pads ----------
    function glovePair() {
      return [-1, 1].map(function (side) {
        var f = new THREE.Group(); f.name = 'grip-glove-' + (side < 0 ? 'left' : 'right');
        cyl(f, 0.04, 0.044, 0.065, MAT.leather, 0, 0.012, 0, 0, 0, 0, 18);
        tor(f, 0.043, 0.006, MAT.brass, 0, -0.018, 0, Math.PI / 2);
        tor(f, 0.041, 0.005, MAT.leatherDark, 0, 0.032, 0, Math.PI / 2);
        sph(f, 0.043, MAT.leather, 0, -0.055, 0, 0.9, 1.1, 0.95);
        box(f, 0.066, 0.045, 0.018, MAT.rubber, 0, -0.08, 0.026);
        [-0.027, -0.009, 0.009, 0.027].forEach(function (x) {
          sph(f, 0.0095, MAT.steel, x, -0.042, 0.04);
          cyl(f, 0.007, 0.008, 0.035, MAT.leatherDark, x, -0.105, 0.018, 0.18, 0, 0, 8);
        });
        cyl(f, 0.007, 0.008, 0.032, MAT.leatherDark, side * 0.04, -0.075, 0.012, 0.1, 0, side * -0.55, 8);
        return f;
      });
    }
    var gloves = glovePair();

    // ---------- satchel belt: belt ring, buckle, side satchel, tool loops ----------
    var satchel = new THREE.Group(); satchel.name = 'satchel-belt-detail';
    tor(satchel, 0.158, 0.016, MAT.leather, 0, 0, 0, Math.PI / 2, 0, 0, 1.06, 0.82, 1);
    box(satchel, 0.05, 0.04, 0.016, MAT.brass, 0, 0, 0.132);
    box(satchel, 0.11, 0.13, 0.055, MAT.leather, 0.15, -0.05, 0.02, 0, -0.3);
    box(satchel, 0.115, 0.04, 0.06, MAT.sandDark, 0.15, 0.02, 0.02, 0, -0.3);
    sph(satchel, 0.012, MAT.brass, 0.165, -0.01, 0.055);
    [-0.06, -0.11].forEach(function (x) { tor(satchel, 0.016, 0.005, MAT.leather, x, -0.02, 0.115, 0, 0.3, 0); });
    var satchelFlap = new THREE.Group(); satchelFlap.position.set(0.15 * M, 0.03 * M, 0.05 * M); satchel.add(satchelFlap);
    box(satchelFlap, 0.02, 0.06, 0.01, MAT.sandDark, 0, -0.03, 0.005);
    flowPart(satchelFlap, 'strap', 0.9);

    // ---------- knee guards: shell, pad, straps ----------
    function kneePair() {
      return [-1, 1].map(function (side) {
        var f = new THREE.Group(); f.name = 'knee-guard-' + (side < 0 ? 'left' : 'right');
        sph(f, 0.052, MAT.steel, 0, 0, 0.018, 0.95, 1.05, 0.68);
        sph(f, 0.038, MAT.leather, 0, 0, 0.04, 0.9, 1, 0.5);
        box(f, 0.07, 0.018, 0.012, MAT.brass, 0, 0.035, 0.052);
        box(f, 0.07, 0.018, 0.012, MAT.brass, 0, -0.035, 0.052);
        [0.042, -0.046].forEach(function (y) { tor(f, 0.054, 0.007, MAT.leather, 0, y, 0, Math.PI / 2, 0, 0, 1, 0.92, 1); });
        inst(f, GEO.rivet, MAT.brass, [[-0.034, 0.026, 0.05], [0.034, 0.026, 0.05], [-0.034, -0.03, 0.05], [0.034, -0.03, 0.05]]);
        return f;
      });
    }
    var knees = kneePair();

    // ---------- straw hat: layered woven rings, crown dome, chin cord ----------
    var strawHat = new THREE.Group(); strawHat.name = 'straw-hat-detail';
    /* Conical woven kasa: sloped straw surface, visible radial spokes, layered
       rings, dark underside, crown knot, and chin cords. */
    cyl(strawHat, 0.036, 0.208, 0.09, MAT.strawLight, 0, 0.125, 0, 0, 0, 0, 40, true).scale.set(1, 1, 1.02);
    cyl(strawHat, 0.04, 0.201, 0.082, MAT.strawDark, 0, 0.12, 0, 0, 0, 0, 40, true).scale.set(1, 1, 1.02);
    [0.205, 0.175, 0.145, 0.115, 0.085].forEach(function (r, i) {
      tor(strawHat, r, 0.0045, i % 2 ? MAT.strawDark : MAT.strawLight, 0, 0.083 + i * 0.016, 0, Math.PI / 2, 0, 0, 1, 1.02, 1);
    });
    tor(strawHat, 0.208, 0.006, MAT.strawDark, 0, 0.081, 0, Math.PI / 2, 0, 0, 1, 1.02, 1);
    for (var si = 0; si < 28; si++) {
      var sa = si / 28 * Math.PI * 2;
      tube(strawHat, [[0, 0.168, 0], [Math.sin(sa) * 0.11, 0.122, Math.cos(sa) * 0.112], [Math.sin(sa) * 0.2, 0.084, Math.cos(sa) * 0.204]], 0.0024, MAT.strawDark, 6);
    }
    sph(strawHat, 0.038, MAT.strawLight, 0, 0.165, 0, 1, 0.55, 1.05);
    tor(strawHat, 0.041, 0.006, MAT.leather, 0, 0.156, 0, Math.PI / 2, 0, 0, 1, 0.95, 1);
    sph(strawHat, 0.015, MAT.leatherDark, 0, 0.182, 0);
    [-1, 1].forEach(function (s) {
      var cord = new THREE.Group(); cord.position.set(s * 0.1 * M, 0.055 * M, 0.02 * M); strawHat.add(cord);
      tube(cord, [[0, 0, 0], [s * 0.008, -0.075, 0.01], [0, -0.125, 0.015]], 0.004, MAT.leather, 10);
      sph(cord, 0.009, MAT.brass, 0, -0.13, 0.015);
      flowPart(cord, 'strap', s * 0.6);
    });

    // ---------- feather mantle: layered feather rows over shoulders, flowing edge ----------
    var mantle = new THREE.Group(); mantle.name = 'feather-mantle-detail';
    /* Dense shoulder cape: layered under-panels, six shingled feather rows,
       fur collar, shoulder caps, front straps, and flowing feather tails. */
    bandStack(mantle, [
      { r: 0.184, h: 0.13, y: -0.025, mat: MAT.clothDark, ts: 1.72, tl: 2.85 },
      { r: 0.192, h: 0.13, y: -0.14, mat: MAT.clothRusset, ts: 1.72, tl: 2.85 },
      { r: 0.19, h: 0.13, y: -0.26, mat: MAT.clothDark, ts: 1.8, tl: 2.7 },
      { r: 0.184, h: 0.11, y: -0.37, mat: MAT.leatherDark, ts: 1.9, tl: 2.5 }
    ], 1.06, 0.8);
    backShingles(mantle, [
      { count: 28, spread: 4.55, rx: 0.196, rz: 0.157, y: -0.015, mat: MAT.featherCream, altMat: MAT.featherRusset, sx: 0.76, sy: 1.85, sz: 0.24 },
      { count: 30, spread: 4.65, rx: 0.2, rz: 0.16, y: -0.085, mat: MAT.featherRusset, altMat: MAT.featherDark, sx: 0.78, sy: 1.95, sz: 0.24 },
      { count: 30, spread: 4.65, rx: 0.2, rz: 0.16, y: -0.16, mat: MAT.featherDark, altMat: MAT.featherSlate, sx: 0.78, sy: 2.0, sz: 0.24 },
      { count: 28, spread: 4.5, rx: 0.197, rz: 0.158, y: -0.235, mat: MAT.featherSlate, altMat: MAT.featherRusset, sx: 0.76, sy: 1.95, sz: 0.24 },
      { count: 26, spread: 4.35, rx: 0.193, rz: 0.155, y: -0.31, mat: MAT.featherRusset, altMat: MAT.featherDark, sx: 0.74, sy: 1.9, sz: 0.24 },
      { count: 22, spread: 4.05, rx: 0.188, rz: 0.151, y: -0.385, mat: MAT.featherDark, altMat: MAT.featherRusset, sx: 0.72, sy: 1.8, sz: 0.24 }
    ]);
    var collarTufts = [], collarTufts2 = [];
    for (var ci = 0; ci < 30; ci++) {
      var ca = ci / 30 * Math.PI * 2;
      var tuft = [Math.sin(ca) * 0.112, 0.045 + (ci % 2) * 0.008, Math.cos(ca) * 0.095, 0.2, ca, 0, 2.4, 1.25, 1.25];
      (ci % 2 ? collarTufts : collarTufts2).push(tuft);
    }
    inst(mantle, GEO.rivet, MAT.featherCream, collarTufts);
    inst(mantle, GEO.rivet, MAT.featherDark, collarTufts2);
    [-1, 1].forEach(function (s) {
      sph(mantle, 0.058, MAT.featherDark, s * 0.168, 0.012, 0, 1.35, 0.5, 1.08);
      panel(mantle, 0.178, 0.17, MAT.clothRusset, 0, -0.045, 0, s > 0 ? 1.0 : 4.6, 0.8, 1.06, 0.8);
      tube(mantle, [[s * 0.145, 0.035, 0.075], [s * 0.07, 0.015, 0.125], [0, 0.025, 0.14]], 0.006, MAT.leather, 12);
    });
    sph(mantle, 0.024, MAT.brass, 0, 0.025, 0.14);
    tor(mantle, 0.034, 0.006, MAT.brass, 0, 0.025, 0.142);
    var mantleEdge = new THREE.Group(); mantleEdge.position.set(0, -0.4 * M, -0.1 * M); mantle.add(mantleEdge);
    panel(mantleEdge, 0.184, 0.12, MAT.clothDark, 0, -0.055, 0.02, 1.9, 2.5, 1.06, 0.8);
    backShingles(mantleEdge, [{ count: 18, spread: 3.9, rx: 0.184, rz: 0.148, y: -0.075, mat: MAT.featherRusset, altMat: MAT.featherDark, sx: 0.68, sy: 1.7, sz: 0.22 }]);
    flowPart(mantleEdge, 'hem', 0.5);

    // ---------- wrap sash: patterned wrapped bands, knot, flowing tails ----------
    var sash = new THREE.Group(); sash.name = 'wrap-sash-detail';
    /* Three wrapped cloth bands with a diagonal overwrap, patterned diamonds,
       stitched edges, a real knot, and segmented flowing tails. */
    panel(sash, 0.16, 0.042, MAT.clothIndigo, 0, 0.018, 0, 0, Math.PI * 2, 1.06, 0.82);
    panel(sash, 0.163, 0.042, MAT.clothRusset, 0, -0.022, 0, 0, Math.PI * 2, 1.06, 0.82);
    panel(sash, 0.159, 0.036, MAT.clothCream, 0, -0.058, 0, 0, Math.PI * 2, 1.06, 0.82);
    panel(sash, 0.166, 0.052, MAT.clothRusset, 0, -0.008, 0, -0.72, 1.5, 1.06, 0.82);
    [0.04, -0.002, -0.04, -0.075].forEach(function (y, i) {
      tor(sash, [0.16, 0.163, 0.16, 0.159][i], 0.0035, i % 2 ? MAT.brass : MAT.clothCream, 0, y, 0, Math.PI / 2, 0, 0, 1.06, 0.82, 1);
    });
    var sashPattern = [], sashStitches = [];
    for (var pi = 0; pi < 24; pi++) {
      var pa = pi / 24 * Math.PI * 2;
      sashPattern.push([Math.sin(pa) * 0.174, -0.02, Math.cos(pa) * 0.136, 0, pa, Math.PI / 4]);
      sashStitches.push([Math.sin(pa) * 0.171, 0.018, Math.cos(pa) * 0.133]);
      sashStitches.push([Math.sin(pa) * 0.168, -0.058, Math.cos(pa) * 0.131]);
    }
    inst(sash, GEO.diamond, MAT.brass, sashPattern);
    inst(sash, GEO.stitch, MAT.clothCream, sashStitches);
    sph(sash, 0.03, MAT.clothRusset, 0.105, -0.005, 0.108, 1.15, 0.82, 0.82);
    tor(sash, 0.032, 0.007, MAT.clothIndigo, 0.105, -0.005, 0.112, 0.25, -0.35, 0.2);
    sph(sash, 0.013, MAT.brass, 0.105, -0.005, 0.132);
    segmentedTail(sash, 0.12, -0.015, 0.07, 1, [MAT.clothRusset, MAT.clothRusset], 0.19, 0.7, false, 0.05);
    segmentedTail(sash, 0.15, -0.015, 0.03, 1, [MAT.clothCream, MAT.clothCream], 0.16, 1.15, false, 0.05);

    // ---------- flowing scarf: neck wrap, layered streaming tails ----------
    var scarf = new THREE.Group(); scarf.name = 'flowing-scarf-detail';
    /* Layered neck wrap, patterned chest fall, and two segmented streaming
       tails that stay visible from the side and back while moving. */
    panel(scarf, 0.108, 0.045, MAT.clothCream, 0, 0.035, 0, 0, Math.PI * 2, 1.05, 0.9);
    panel(scarf, 0.114, 0.042, MAT.clothIndigo, 0, 0.0, 0, 0, Math.PI * 2, 1.05, 0.9);
    tor(scarf, 0.112, 0.006, MAT.clothRusset, 0, 0.058, 0, Math.PI / 2, 0, 0, 1.05, 0.9, 1);
    tor(scarf, 0.116, 0.005, MAT.brass, 0, -0.02, 0, Math.PI / 2, 0, 0, 1.05, 0.9, 1);
    panel(scarf, 0.128, 0.19, MAT.clothCream, 0, -0.115, 0, -0.38, 0.76, 1.05, 0.85);
    panel(scarf, 0.132, 0.13, MAT.clothIndigo, 0, -0.09, 0, -0.2, 0.42, 1.05, 0.85);
    var scarfPattern = [];
    [-0.06, -0.115, -0.17].forEach(function (y) { scarfPattern.push([0, y, 0.112, 0, 0, Math.PI / 4]); });
    inst(scarf, GEO.diamond, MAT.clothRusset, scarfPattern);
    sph(scarf, 0.026, MAT.clothIndigo, 0.035, -0.025, 0.105, 1.1, 0.8, 0.8);
    segmentedTail(scarf, -0.055, -0.005, -0.09, -1, [MAT.clothCream, MAT.clothCream], 0.4, 0.35, true, 0.085);
    segmentedTail(scarf, 0.055, -0.005, -0.09, 1, [MAT.clothIndigo, MAT.clothIndigo], 0.36, 0.8, true, 0.085);
    segmentedTail(scarf, -0.095, 0.005, -0.025, -1, [MAT.clothCream, MAT.clothCream], 0.3, 1.2, true, 0.08);

    var all = [sunHood, lanternCap, poncho, rashguard, cloak, satchel, strawHat, mantle, sash, scarf].concat(sandBoots, stormBoots, trailBoots, gloves, knees);
    sandBoots.concat(stormBoots, trailBoots).forEach(function (b) { all.push(b.userData.shaft); });
    ponchoSleeves.concat(rashSleeves).forEach(function (s) { all.push(s.upper, s.fore); });
    all.forEach(function (p) { p.visible = false; g.add(p); });

    function countMeshes(rootObj) {
      var n = 0, tri = 0;
      rootObj.traverse(function (x) {
        if (x.isMesh || x.isInstancedMesh) {
          n++;
          var geo = x.geometry;
          if (geo) { var idx = geo.index ? geo.index.count : (geo.attributes.position ? geo.attributes.position.count : 0); tri += Math.floor(idx / 3) * (x.isInstancedMesh ? x.count : 1); }
        }
      });
      return { meshes: n, triangles: tri };
    }
    var coverageProof = {};
    Object.keys(BOUNDS).forEach(function (id) { coverageProof[id] = root.WorldClothingFit ? root.WorldClothingFit.wearableCoverage(id, BOUNDS[id]) : null; });
    var detailSpec = {
      detailPass: '2026-12-01-redo',
      redo: REDO,
      features: ['sleek sand/storm/trail boots with exact seatBoot scale, low tapered toes, slim shafts, stitched welts', 'conical woven straw kasa with radial spokes, layered rings, dark underside, chin cords', 'feather mantle with six shingled feather rows, fur collar, shoulder caps, front straps, flowing edge', 'wrap sash with three cloth bands, patterned diamonds, stitched edges, knot, segmented tails', 'flowing scarf with layered neck wrap, patterned chest fall, segmented streaming tails', 'rain poncho rebuilt as segmented wrap panels with storm flaps and pointed flowing hem', 'leaf cloak with four shingled leaf rows and flowing tail', 'sun hood with brim, neck drape, flowing chin cords', 'lantern cap with glow bead', 'grip gloves with cuffs, knuckle plates, finger segments', 'satchel belt with buckle, satchel, tool loops', 'slim knee guards with layered plates and straps', 'layered-slice depth as real 3D geometry'],
      coverage: coverageProof,
      bootCoverage: root.WorldClothingFit ? { sand: root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope('sand')), storm: root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope('storm')), trail: root.WorldClothingFit.coverage(root.WorldClothingFit.bootEnvelope('trail')) } : null,
      counts: { sunHood: countMeshes(sunHood), lanternCap: countMeshes(lanternCap), poncho: countMeshes(poncho), rashguard: countMeshes(rashguard), cloak: countMeshes(cloak), satchel: countMeshes(satchel), strawHat: countMeshes(strawHat), mantle: countMeshes(mantle), sash: countMeshes(sash), scarf: countMeshes(scarf), sandBoot: countMeshes(sandBoots[0]), stormBoot: countMeshes(stormBoots[0]), trailBoot: countMeshes(trailBoots[0]), glove: countMeshes(gloves[0]), knee: countMeshes(knees[0]) }
    };

    var bones = { av: null }, v = new THREE.Vector3(), v2 = new THREE.Vector3(), st = {};
    function findBones(av) {
      bones = { av: av, head: null, chest: null, hips: null, lf: null, rf: null, lt: null, rt: null, ll: null, rl: null, lh: null, rh: null, la: null, ra: null, lfa: null, rfa: null };
      var spine = null, spine1 = null, spine2 = null;
      av.traverse(function (n) {
        if (!n.isBone) return;
        if (n.name === 'Head') bones.head = n;
        else if (n.name === 'Spine02') spine2 = n;
        else if (n.name === 'Spine01') spine1 = n;
        else if (n.name === 'Spine') spine = n;
        else if (n.name === 'Hips') bones.hips = n;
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
    function boneBasis(bone) {
      var q = bone.getWorldQuaternion(new THREE.Quaternion());
      var ax = function (x, y, z) { var t = new THREE.Vector3(x, y, z).applyQuaternion(q); return { x: t.x, y: t.y, z: t.z }; };
      return { x: ax(1, 0, 0), y: ax(0, 1, 0), z: ax(0, 0, 1) };
    }
    var _m4 = new THREE.Matrix4(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _leg = new THREE.Vector3();
    function setBasis(obj, b) {
      _bx.set(b.right.x, b.right.y, b.right.z); _by.set(b.up.x, b.up.y, b.up.z); _bz.set(b.fwd.x, b.fwd.y, b.fwd.z);
      _m4.makeBasis(_bx, _by, _bz); obj.quaternion.setFromRotationMatrix(_m4);
    }
    function quatFromBasis(b) {
      _bx.set(b.right.x, b.right.y, b.right.z); _by.set(b.up.x, b.up.y, b.up.z); _bz.set(b.fwd.x, b.fwd.y, b.fwd.z);
      _m4.makeBasis(_bx, _by, _bz); return new THREE.Quaternion().setFromRotationMatrix(_m4);
    }
    function atBone(obj, bone, av, fy) {
      if (bone) { bone.getWorldPosition(v); obj.position.copy(v); }
      else obj.position.set(av.position.x, av.position.y + fy * H, av.position.z);
      obj.rotation.set(0, av.rotation.y, 0);
    }
    function headSeat(obj, av) {
      atBone(obj, bones.head, av, 0.9);
      if (bones.head && root.WorldClothingFit) { var hb = boneBasis(bones.head); setBasis(obj, root.WorldClothingFit.orientBasis(hb.x, { x: 0, y: 1, z: 0 }, { x: -hb.x.z, y: 0, z: hb.x.x })); }
    }
    function torsoSeat(obj, av) {
      var jb = null;
      if (bones.chest && root.WorldClothingFit) { var cb = boneBasis(bones.chest); jb = root.WorldClothingFit.orientBasis(cb.x, cb.y, cb.z); setBasis(obj, jb); }
      if (bones.head) { bones.head.getWorldPosition(v); var up = jb ? jb.up : { x: 0, y: 1, z: 0 }; obj.position.set(v.x - up.x * 0.24 * M, v.y - up.y * 0.24 * M, v.z - up.z * 0.24 * M); }
      else if (bones.chest) { bones.chest.getWorldPosition(v); obj.position.copy(v); }
      else atBone(obj, null, av, 0.62);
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
        /* Exact seat scale only: a second width/length stretch was what turned
           the previous boots oversized and broke the hug margins visually. */
        obj.scale.set(seat.scale.x, seat.scale.y, seat.scale.z);
        /* The shaft is a sibling aligned to the shin, not the foot pitch:
           during toe-off the sole rolls with the foot while the shaft stays
           around the leg. */
        if (obj.userData.shaft && legP && root.WorldClothingFit) {
          var shin = { x: legP.x - v.x, y: legP.y - v.y, z: legP.z - v.z };
          var shinLen = Math.sqrt(shin.x * shin.x + shin.y * shin.y + shin.z * shin.z) || 1;
          var shinN = { x: shin.x / shinLen, y: shin.y / shinLen, z: shin.z / shinLen };
          var fwdDot = b.fwd.x * shinN.x + b.fwd.y * shinN.y + b.fwd.z * shinN.z;
          var fwdP = { x: b.fwd.x - shinN.x * fwdDot, y: b.fwd.y - shinN.y * fwdDot, z: b.fwd.z - shinN.z * fwdDot };
          var shaftBasis = root.WorldClothingFit.orientBasis(
            { x: shin.y * fwdP.z - shin.z * fwdP.y, y: shin.z * fwdP.x - shin.x * fwdP.z, z: shin.x * fwdP.y - shin.y * fwdP.x },
            shin, fwdP);
          obj.userData.shaft.position.copy(obj.position);
          obj.userData.shaft.scale.copy(obj.scale);
          obj.userData.shaft.quaternion.copy(quatFromBasis(shaftBasis));
          obj.userData.shaft.visible = true;
        }
        bootSeats[obj.name] = seat.margins;
      } else atBone(obj, foot, av, 0.04);
    }
    function placeGlove(obj, fore, hand, av) {
      if (!hand) { obj.visible = false; return; }
      hand.getWorldPosition(v); obj.position.copy(v);
      if (fore) {
        fore.getWorldPosition(v2);
        var dir = v.clone().sub(v2).normalize();
        obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      } else obj.rotation.set(0, av.rotation.y, 0);
      obj.visible = true;
    }
    function placeKnee(obj, leg, foot, av) {
      if (!leg) { obj.visible = false; return; }
      leg.getWorldPosition(v); obj.position.copy(v);
      if (foot) { foot.getWorldPosition(v2); var dir = v.clone().sub(v2).normalize(); obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); }
      else obj.rotation.set(0, av.rotation.y, 0);
      obj.visible = true;
    }
    function placeLimb(obj, from, to) {
      if (!from || !to) { obj.visible = false; return false; }
      from.getWorldPosition(v); to.getWorldPosition(v2);
      obj.position.copy(v);
      var dir = v2.clone().sub(v);
      if (dir.lengthSq() < 1e-8) { obj.visible = false; return false; }
      obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
      obj.visible = true; return true;
    }
    function update(dt) {
      dt = (typeof dt === 'number' && dt > 0 && dt < 0.5) ? dt : 0.016;
      _t += dt;
      var av = o.getAvatar && o.getAvatar(); if (!av) { g.visible = false; return; }
      g.visible = av.visible !== false; if (bones.av !== av) findBones(av);
      av.updateMatrixWorld(true);
      if (_prevPos) { var dx = av.position.x - _prevPos.x, dz = av.position.z - _prevPos.z; _speed = _speed * 0.8 + (Math.sqrt(dx * dx + dz * dz) / dt / M) * 0.2; }
      _prevPos = { x: av.position.x, z: av.position.z };
      if (root.WorldClothingFit) root.WorldClothingFit.applyFlow(flow, _t, _speed);
      var eq = S.equipped;
      /* Survival boots win the feet if both systems have boots on — never two pairs at once. */
      var survivalBoots = !!(root.WorldSurvivalGear && root.WorldSurvivalGear.equipped && root.WorldSurvivalGear.equipped().boots);
      st = { sandBoots: eq.boots === 'sand-boots' && !survivalBoots, stormBoots: eq.boots === 'storm-boots' && !survivalBoots, trailBoots: eq.boots === 'trail-boots' && !survivalBoots, sunHood: eq.head === 'sun-hood', lanternCap: eq.head === 'lantern-cap', strawHat: eq.head === 'straw-hat', poncho: eq.torso === 'rain-poncho', rashguard: eq.torso === 'reef-rashguard', cloak: eq.cloak === 'leaf-cloak', mantle: eq.mantle === 'feather-mantle', scarf: eq.neck === 'flowing-scarf', gloves: eq.hands === 'grip-gloves', satchel: eq.waist === 'satchel-belt', sash: eq.waist === 'wrap-sash', knees: eq.legs === 'knee-guards', detail: detailSpec };
      sandBoots[0].visible = sandBoots[1].visible = st.sandBoots;
      stormBoots[0].visible = stormBoots[1].visible = st.stormBoots;
      trailBoots[0].visible = trailBoots[1].visible = st.trailBoots;
      sandBoots.concat(stormBoots, trailBoots).forEach(function (b) { if (!b.visible) b.userData.shaft.visible = false; });
      sunHood.visible = st.sunHood; lanternCap.visible = st.lanternCap; strawHat.visible = st.strawHat;
      poncho.visible = st.poncho; rashguard.visible = st.rashguard; cloak.visible = st.cloak; satchel.visible = st.satchel;
      mantle.visible = st.mantle; sash.visible = st.sash; scarf.visible = st.scarf;
      if (st.sandBoots) { placeBoot(sandBoots[0], bones.lf, bones.lt, bones.ll, av, 1, 'sand'); placeBoot(sandBoots[1], bones.rf, bones.rt, bones.rl, av, -1, 'sand'); }
      if (st.stormBoots) { placeBoot(stormBoots[0], bones.lf, bones.lt, bones.ll, av, 1, 'storm'); placeBoot(stormBoots[1], bones.rf, bones.rt, bones.rl, av, -1, 'storm'); }
      if (st.trailBoots) { placeBoot(trailBoots[0], bones.lf, bones.lt, bones.ll, av, 1, 'trail'); placeBoot(trailBoots[1], bones.rf, bones.rt, bones.rl, av, -1, 'trail'); }
      st.bootSeats = bootSeats;
      if (st.sunHood) headSeat(sunHood, av);
      if (st.lanternCap) headSeat(lanternCap, av);
      if (st.strawHat) headSeat(strawHat, av);
      if (st.poncho) torsoSeat(poncho, av);
      if (st.rashguard) torsoSeat(rashguard, av);
      var ponchoSleeveOk = st.poncho && placeLimb(ponchoSleeves[0].upper, bones.la, bones.lfa) && placeLimb(ponchoSleeves[0].fore, bones.lfa, bones.lh) && placeLimb(ponchoSleeves[1].upper, bones.ra, bones.rfa) && placeLimb(ponchoSleeves[1].fore, bones.rfa, bones.rh);
      ponchoSleeves.forEach(function (s) { s.upper.visible = s.fore.visible = !!ponchoSleeveOk; });
      var rashSleeveOk = st.rashguard && placeLimb(rashSleeves[0].upper, bones.la, bones.lfa) && placeLimb(rashSleeves[0].fore, bones.lfa, bones.lh) && placeLimb(rashSleeves[1].upper, bones.ra, bones.rfa) && placeLimb(rashSleeves[1].fore, bones.rfa, bones.rh);
      rashSleeves.forEach(function (s) { s.upper.visible = s.fore.visible = !!rashSleeveOk; });
      st.sleevesFollowArms = !!(ponchoSleeveOk || rashSleeveOk);
      if (st.cloak) torsoSeat(cloak, av);
      if (st.mantle) torsoSeat(mantle, av);
      if (st.scarf) torsoSeat(scarf, av);
      if (st.sash) { atBone(sash, bones.hips, av, 0.52); if (bones.hips && root.WorldClothingFit) { var hb3 = boneBasis(bones.hips); setBasis(sash, root.WorldClothingFit.orientBasis(hb3.x, { x: 0, y: 1, z: 0 }, { x: -hb3.x.z, y: 0, z: hb3.x.x })); } }
      if (st.satchel) { atBone(satchel, bones.hips, av, 0.52); if (bones.hips && root.WorldClothingFit) { var hb2 = boneBasis(bones.hips); setBasis(satchel, root.WorldClothingFit.orientBasis(hb2.x, { x: 0, y: 1, z: 0 }, { x: -hb2.x.z, y: 0, z: hb2.x.x })); } }
      if (st.gloves) { placeGlove(gloves[0], bones.lfa, bones.lh, av); placeGlove(gloves[1], bones.rfa, bones.rh, av); }
      else { gloves[0].visible = gloves[1].visible = false; }
      if (st.knees) { placeKnee(knees[0], bones.ll, bones.lf, av); placeKnee(knees[1], bones.rl, bones.rf, av); }
      else { knees[0].visible = knees[1].visible = false; }
    }
    return { group: g, update: update, state: function () { return st; }, detailSpec: detailSpec, dispose: function () { o.scene.remove(g); } };
  }
  root.WorldWearables = { CATALOG: CATALOG, BOUNDS: BOUNDS, REDO: REDO, SHOP_MAP: SHOP_MAP, shopWearable: shopWearable, grant: grant, equip: equip, unequip: unequip, revoke: revoke, equipped: equipped, owned: owned, state: state, build: build, receipts: function () { return receipts.slice(); }, saveOk: function () { return lastSaveOk; }, _reset: function () { S = fresh(); save(); } };
})(typeof window !== 'undefined' ? window : globalThis);
