/* world-mounts.js — MOUNT + HOVERBOARD catalog, per-realm STORES, ownership and LOSS rules (owner 2026-09-29).
 *   WorldMounts.CATALOG / storesAt(id) / buy(id, spend) / owned() / has(id) / lose(id, cause) / replaceCost(id) / summon(id)
 * Models: public/assets/mounts/<x>.glb (rigged, 'saddle' node). Boards: HoverboardKit styles. Prices are Sparks (closed-loop). */
(function (root) {
  'use strict';
  var KEY = 'shd_mounts_v1', TUNE = { flyMul: 3.2, rebuyDiscount: 0.15, abandonMin: 60 };
  var CATALOG = [
    { id: 'mammoth', name: 'Glacier Mammoth', kind: 'mount', flying: false, store: ['arctic'], price: 600, model: '/assets/mounts/mammoth.glb', clips: { idle: 'idle', walk: 'walk', run: 'run' }, saddle: 'saddle', note: 'Arctic Vault mount store' },
    { id: 'bull', name: 'Forge Bull', kind: 'mount', flying: false, store: ['forge', 'meadow'], price: 400, model: '/assets/mounts/bull.glb', clips: { idle: 'idle', walk: 'walk', run: 'run' }, saddle: 'saddle', note: 'Emberfall + Meadowfields' },
    { id: 'gorilla', name: 'Canopy Gorilla', kind: 'mount', flying: false, store: ['darkvault', 'suburb'], price: 500, model: '/assets/mounts/gorilla.glb', clips: { idle: 'idle', walk: 'walk', run: 'run' }, saddle: 'saddle', note: 'Darkforest + Suburbs' },
    { id: 'hawk', name: 'Sky Hawk', kind: 'mount', flying: true, store: ['harbor'], price: 0, model: '/assets/mounts/hawk.glb', clips: { idle: 'idle', fly: 'fly', glide: 'glide' }, saddle: 'saddle', note: 'Crystal Harbor - flying, the priciest mount' },
    { id: 'skiff', name: 'Aero Skiff (hover ship)', kind: 'mount', flying: true, store: ['central', 'harbor'], price: 0, model: null, procedural: 'skiff', clips: null, saddle: 'saddle', note: 'flying hover ship - Shaddai neon' },
    { id: 'car-pod', name: 'Rimba Pod Racer', kind: 'mount', flying: false, store: ['central', 'harbor'], price: 1200, model: null, procedural: 'car:pod', clips: null, saddle: 'saddle', note: 'hover racing pod - fastest on the ground' },
    { id: 'car-sedan', name: 'Streak Sedan', kind: 'mount', flying: false, store: ['central', 'suburb'], price: 700, model: null, procedural: 'car:sedan', clips: null, saddle: 'saddle', note: 'retro hover sedan' },
    { id: 'car-van', name: 'Courier Van', kind: 'mount', flying: false, store: ['central', 'suburb', 'forge'], price: 500, model: null, procedural: 'car:van', clips: null, saddle: 'saddle', note: 'hover van - slow, roomy' },
    { id: 'board-street', name: 'Street Hoverboard', kind: 'board', flying: false, store: ['central', 'suburb', 'harbor'], price: 150, style: 'sunburst', note: 'ground board (pad)' },
    { id: 'board-foil', name: 'Foil Hoverboard', kind: 'board', flying: true, store: ['central', 'harbor'], price: 0, style: 'racer', note: 'flying board (foil) - costs more' },
    // HOVERBOARDS v02 (owner 2026-10-16: "the new hoverboard and new ships in the prices"): every K22 board design is its own buy (ground boards)
    { id: 'board-obsidian', name: 'Obsidian Gold Board', kind: 'board', flying: false, store: ['central', 'forge'], price: 450, style: 'obsidian', note: 'v02 board' },
    { id: 'board-redline', name: 'Redline H-Frame Board', kind: 'board', flying: false, store: ['central', 'suburb'], price: 300, style: 'redline', note: 'v02 board' },
    { id: 'board-batwing', name: 'Night Batwing Board', kind: 'board', flying: false, store: ['darkvault', 'central'], price: 350, style: 'batwing', note: 'v02 board' },
    { id: 'board-checker', name: 'Checker Rail Board', kind: 'board', flying: false, store: ['meadow', 'central'], price: 250, style: 'checker', note: 'v02 board' },
    { id: 'board-ringfan', name: 'Quad Ring-Fan Board', kind: 'board', flying: false, store: ['harbor', 'central'], price: 350, style: 'ringfan', note: 'v02 board' },
    { id: 'board-bluejet', name: 'Blue Twin-Jet Board', kind: 'board', flying: false, store: ['arctic', 'central'], price: 300, style: 'bluejet', note: 'v02 board' },
    { id: 'board-hauler', name: 'Brass Hauler Board', kind: 'board', flying: false, store: ['desert', 'central'], price: 200, style: 'hauler', note: 'v02 board' },
    { id: 'board-skullpunk', name: 'Skull Punk Board', kind: 'board', flying: false, store: ['volcano', 'central'], price: 400, style: 'skullpunk', note: 'v02 board' },
    // RACE SHIPS (K5 Blender ships, world-hovercars.js): rideable anywhere as mounts (kart-* = the racing handling); also rentable per race at Race HQ
    { id: 'kart-arrow', name: 'Meridian Arrowhead (race ship)', kind: 'mount', flying: false, store: ['central', 'grid'], price: 1500, model: null, procedural: 'car:arrow', clips: null, saddle: 'saddle', note: 'race ship' },
    { id: 'kart-viper', name: 'Void Viper (race ship)', kind: 'mount', flying: false, store: ['central', 'void'], price: 1500, model: null, procedural: 'car:viper', clips: null, saddle: 'saddle', note: 'race ship' },
    { id: 'kart-raptor', name: 'Night Raptor (race ship)', kind: 'mount', flying: false, store: ['central', 'darkvault'], price: 1600, model: null, procedural: 'car:raptor', clips: null, saddle: 'saddle', note: 'race ship' },
    { id: 'kart-lancer', name: 'Gilded Lancer (race ship)', kind: 'mount', flying: false, store: ['central', 'forge'], price: 1700, model: null, procedural: 'car:lancer', clips: null, saddle: 'saddle', note: 'race ship' },
    { id: 'kart-bruiser', name: 'Iron Bruiser (race ship)', kind: 'mount', flying: false, store: ['central', 'volcano'], price: 1800, model: null, procedural: 'car:bruiser', clips: null, saddle: 'saddle', note: 'race ship' }
  ];
  var BASE = { hawk: 700, skiff: 900, 'board-foil': 350 };   // price before the flying multiplier
  CATALOG.forEach(function (c) { if (c.flying && !c.price) c.price = Math.round(BASE[c.id] * TUNE.flyMul); });
  var byId = {}; CATALOG.forEach(function (c) { byId[c.id] = c; });
  /* MOUNT_POINTS (2026-11-28): mount-point records per rideable asset, in the rider-systems schema
   * (~/workspace/rider-systems-side-2026-11-13/RIDER_RESEARCH.md §5). seatLift = saddle-node Y minus
   * the posed back-surface Y at the saddle XZ, in metres at the mount's ride scale (world-mount-ride
   * FEEL tall), measured 2026-11-28 by posed-surface raycast (receipt:
   * ~/workspace/realm-world-complete-2026-11-28/ships-mounts/measurements-surface.json). Positive =
   * node floats above the surface; negative = node is buried in the back. world-mount-ride subtracts
   * seatLift so the rider sits ON the surface. feet = per-mount ANKLE targets (socket-frame m, [L,R]),
   * measured 2026-11-28 from barrel profiles: sole clears the barrel, reach <= 0.70 m (mammoth feet
   * rest ON the back top; barrel half-width 1.44 m is beyond leg reach). seatLifts vs run-clip surface. */
  var MOUNT_POINTS = {
    bull:    { mountId: 'bull', asset: 'assets/mounts/bull.glb', cls: 'quadruped', socket: { type: 'node', name: 'saddle' }, seatLift: 0.009, verified: true, stance: 'saddle', barrelHalfW: [[-0.3, 0.639], [-0.45, 0.663], [-0.6, 0.694], [-0.75, 0.432]], feet: [[0.715, -0.25, 0.1], [-0.715, -0.25, 0.1]], clips: { idle: 'idle', move: 'walk', fast: 'run' } },
    mammoth: { mountId: 'mammoth', asset: 'assets/mounts/mammoth.glb', cls: 'quadruped', socket: { type: 'node', name: 'saddle' }, seatLift: -0.485, verified: true, stance: 'saddle', barrelHalfW: [[-0.15, 1.476], [-0.3, 1.445], [-0.45, 1.405], [-0.6, 1.37], [-0.75, 1.339]], feet: [[0.58, 0.14, 0.12], [-0.58, 0.14, 0.12]], clips: { idle: 'idle', move: 'walk', fast: 'run' } },
    gorilla: { mountId: 'gorilla', asset: 'assets/mounts/gorilla.glb', cls: 'quadruped', socket: { type: 'node', name: 'saddle' }, seatLift: -0.106, verified: true, stance: 'saddle', barrelHalfW: [[-0.15, 0.687], [-0.3, 0.842], [-0.45, 1.056], [-0.6, 1.212], [-0.75, 1.27]], feet: [[0.74, -0.33, -0.15], [-0.74, -0.33, -0.15]], clips: { idle: 'idle', move: 'walk', fast: 'run' } },
    hawk:    { mountId: 'hawk', asset: 'assets/mounts/hawk.glb', cls: 'flyer', socket: { type: 'node', name: 'saddle' }, seatLift: 0.09, verified: true, stance: 'saddle', barrelHalfW: [[-0.15, 0.711], [-0.3, 0.656], [-0.45, 0.484], [-0.6, 0.461], [-0.75, 0.44]], feet: [[0.56, -0.35, 0.1], [-0.56, -0.35, 0.1]], clips: { idle: 'idle', move: 'fly', fast: 'glide' } },
    'dragon-rigged': { mountId: 'dragon-rigged', asset: 'assets/creatures/dragon-rigged.glb', cls: 'flyer-dragon', socket: { type: 'bone', bone: 'breast', offset: [0, 0.55, -0.15], frame: 'spine-local metres at wingspan 22 (surface = breast +0.55±0.05, measured 2026-11-28; rider proof used +0.80 incl. seat flesh)' }, seatLift: null, verified: true, stance: 'saddle', feet: [[0.52, -0.42, 0.1], [-0.52, -0.42, 0.1]], clearances: [{ parts: ['footL', 'wingL:rootSegment'], min: 0.20 }, { parts: ['footR', 'wingR:rootSegment'], min: 0.20 }], clips: { idle: 'idle', move: 'fly', fast: 'fly' }, runtime: 'world-dragon-ride saddle() = breast-bone phase-lock (setSaddleOverride, 2026-11-28) over wingspan fractions saddleUp 0.20 / saddleFwd 0.155' },
    skiff:   { mountId: 'skiff', asset: null, cls: 'ship', socket: { type: 'synth', name: 'saddle', frame: 'procedural buildSkiff INTERIOR seat at [0,0.74,-0.05] m under canopy top 1.68 m (2026-11-28: rider in the ship; head clearance +0.19 m measured)' }, seatLift: null, verified: true, stance: 'seat' },
    'car-pod': { mountId: 'car-pod', asset: null, cls: 'car', socket: { type: 'synth', name: 'saddle', frame: 'WorldHoverCars.buildGroup saddle node' }, seatLift: null, verified: false, stance: 'seat' },
    'car-sedan': { mountId: 'car-sedan', asset: null, cls: 'car', socket: { type: 'synth', name: 'saddle', frame: 'WorldHoverCars.buildGroup saddle node' }, seatLift: null, verified: false, stance: 'seat' },
    'car-van': { mountId: 'car-van', asset: null, cls: 'car', socket: { type: 'synth', name: 'saddle', frame: 'WorldHoverCars.buildGroup saddle node' }, seatLift: null, verified: false, stance: 'seat' }
  };
  CATALOG.forEach(function (c) {   // boards + race karts: synth sockets, honestly unverified seat surfaces
    if (MOUNT_POINTS[c.id]) return;
    if (c.kind === 'board') MOUNT_POINTS[c.id] = { mountId: c.id, asset: 'assets/kits/shaddai_hoverboards_v02.glb', cls: 'board', socket: { type: 'synth', name: 'stand', frame: 'deck top (HoverboardKit stand socket)' }, seatLift: null, verified: false, stance: 'stand' };
    else MOUNT_POINTS[c.id] = { mountId: c.id, asset: null, cls: 'ship', socket: { type: 'synth', name: 'saddle', frame: 'WorldHoverCars.buildGroup saddle node (Blender saddle_<id> hook when present)' }, seatLift: null, verified: false, stance: 'seat' };
  });
  // sky-traffic ships + rideables pods: unrigged meshes, INTERIOR seats (2026-11-28: rider in the ship, not on it; world-riders skyShipVehicle raycasts the hull floor/ceiling at the seat)
  ['chopper', 'cross', 'gunbike', 'tracer', 'pyramidship'].forEach(function (id) {
    MOUNT_POINTS['ship-' + id] = { mountId: 'ship-' + id, asset: 'assets/vehicles/ships/' + id + '.glb', cls: 'ship', socket: { type: 'synth', name: 'seat', frame: 'interior seat raycast from baked-metre geometry (world-riders skyShipVehicle): feet above hull floor, head below hull top; traffic + companion seat only, not player-rideable' }, seatLift: null, verified: true, stance: 'seat' };
  });
  MOUNT_POINTS['pod-blue'] = { mountId: 'pod-blue', asset: 'assets/models/veh-hover-pod-blue.glb', cls: 'ship', socket: { type: 'synth', name: 'seat', frame: 'rideables craft: bbox-normalised, nose -X (faceOffset PI/2); INTERIOR seat measured 2026-11-28 at [0, 0.79, -0.90] m (9 m scale, nose +Z, origin bottom-centre, under the canopy dome; head clearance +2.60 m)' }, seatLift: null, verified: true, stance: 'seat' };
  MOUNT_POINTS['pod-green'] = { mountId: 'pod-green', asset: 'assets/models/veh-hover-pod-green.glb', cls: 'car', socket: { type: 'synth', name: 'seat', frame: 'rideables rover: bbox-normalised, nose -X (faceOffset PI/2); INTERIOR seat measured 2026-11-28 at [0, 0.62, 0.85] m (7 m scale, nose +Z, origin bottom-centre, under the glass dome; head clearance +1.80 m)' }, seatLift: null, verified: true, stance: 'seat' };
  var S = (function () { try { var j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && j.owned) return j; } catch (e) { } return { owned: [], lost: [] }; })();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }
  // ALPHA (2026-10-11, owner: "the mounts don't appear (sky hawk)"): every mount and board is owned from the start; `?strict=1` restores the Sparks stores.
  if (typeof location !== 'undefined' && !/[?&]strict=1/.test(location.search || '')) { CATALOG.forEach(function (c) { if (!has(c.id) && S.lost.indexOf(c.id) < 0) S.owned.push({ id: c.id, at: Date.now(), hp: 100 }); }); }
  function has(id) { return S.owned.some(function (o) { return o.id === id; }); }
  function storesAt(station) { return CATALOG.filter(function (c) { return c.store.indexOf(station) >= 0; }); }
  function replaceCost(id) { var c = byId[id]; if (!c) return 0; return S.lost.indexOf(id) >= 0 ? Math.round(c.price * (1 - TUNE.rebuyDiscount)) : c.price; }
  function buy(id, spend, station) {
    var c = byId[id]; if (!c) return { ok: false, why: 'unknown item' };
    if (station && c.store.indexOf(station) < 0) return { ok: false, why: c.name + ' is not sold at this store' };
    if (has(id)) return { ok: false, why: 'you already own it' };
    var cost = replaceCost(id); if (!spend || !spend(cost, 'mount', id)) return { ok: false, why: 'not enough Sparks (' + cost + ')' };
    S.owned.push({ id: id, at: Date.now(), hp: 100 }); S.lost = S.lost.filter(function (x) { return x !== id; }); save(); return { ok: true, paid: cost, item: c };
  }
  function lose(id, cause) { if (!has(id)) return false;
    var ins = root.ShdInv && root.ShdInv.perk('insured'); if (ins && ins[id]) { delete ins[id]; root.ShdInv.setPerk('insured', ins); if (root.Navi && root.Navi.toast) root.Navi.toast('Insurance paid out - your ' + byId[id].name + ' is repaired'); return false; }   /* PIKADON policy consumed */
    S.owned = S.owned.filter(function (o) { return o.id !== id; }); if (S.lost.indexOf(id) < 0) S.lost.push(id); save(); if (root.Navi && root.Navi.toast) root.Navi.toast('You lost your ' + byId[id].name + ' (' + (cause || 'abandoned') + '). Buy another at a mount store.'); return true; }
  function damage(id, n) { var o = S.owned.filter(function (x) { return x.id === id; })[0]; if (!o) return null; o.hp = Math.max(0, o.hp - n); if (o.hp <= 0) lose(id, 'destroyed'); else save(); return o.hp; }
  function summon(id) { var c = byId[id]; if (!c || !has(id)) return null; return { id: id, procedural: c.procedural || null, kind: c.kind, flying: c.flying, model: c.model || null, style: c.style || null, clips: c.clips || null, saddle: c.saddle || 'stand', mountPoint: MOUNT_POINTS[id] || null }; }
  root.WorldMounts = { CATALOG: CATALOG, MOUNT_POINTS: MOUNT_POINTS, mountPoint: function (id) { return MOUNT_POINTS[id] || null; }, TUNE: TUNE, def: function (id) { return byId[id]; }, storesAt: storesAt, buy: buy, has: has, owned: function () { return S.owned.slice(); }, lost: function () { return S.lost.slice(); }, lose: lose, damage: damage, replaceCost: replaceCost, summon: summon, _reset: function () { S = { owned: [], lost: [] }; save(); } };
})(typeof window !== 'undefined' ? window : globalThis);
                                                                 