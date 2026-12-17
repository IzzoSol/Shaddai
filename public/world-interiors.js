/* world-interiors.js — SHADDAI World 3D  (TURTLE cinematic v2, 2026-07-02)
 *
 * Classic script — no import/export.  Requires THREE + scene loaded first.
 *
 * Exposes ONE global factory:
 *   window.buildWorldInteriors({ THREE, scene, camera, controls, playerPos, layout })
 *     → { enter(code), exit(), isInside(), update(dt, t), nearestDoor(x, z, y?) }
 *
 * v2 UPGRADES:
 *   • 3-light cinematic rig per room  (key + soft fill + accent rim)
 *   • Reflective floor sheen          (roughness 0.55, metalness 0.18)
 *   • emissiveIntensity hard-capped   at 0.50 — kills white-glow blowout
 *   • Light shafts                    (additive CylinderGeometry cones, ~0.04 opacity)
 *   • Floating motes / data rain      (THREE.Points ~60 particles, active-room-only update)
 *   • InstancedMesh                   (racks, terminals, stalls, ingots, frames, orbs)
 *   • Per-room animObjs               (orrery, hologlobe, pages) — active-room-only
 *   • Themed ceiling details          (grid, vault ribs, skylight panels)
 *   • Richer hero pieces              (dais+throne, orrery, ticker wall, vault door, etc.)
 *   • Clear exit portal               (glowing arch + filled portal plane)
 */
(function (global) {
  'use strict';

  /* ─── layout constants ──────────────────────────────────────────────────── */
  /* Off-map room island. world-layout.js publishes window.ROOM_ISLAND_X (Map v3: 6000; ?map=v4: 30000, because the
     v4 terrain reaches ±19444u). The colosseum arena instance sits at ROOM_ISLAND_X + COLOSSEUM_ISLAND_DX
     (v3: 12000) — world-colosseum.js must read the same global (see docs/LAYOUT-V4.md). */
  var _MAP_V4 = false; try { _MAP_V4 = /[?&]map=v4(?:&|$|#)/.test(global.location.search); } catch (e) {}
  var ROOM_ISLAND_X  = (typeof global.ROOM_ISLAND_X === 'number' && isFinite(global.ROOM_ISLAND_X)) ? global.ROOM_ISLAND_X : (_MAP_V4 ? 30000 : 6000);
  global.ROOM_ISLAND_X = ROOM_ISLAND_X;   /* set early (parse time) — world-colosseum.js builds its arena lazily */
  var COLOSSEUM_ISLAND_DX = 6000;
  var ATHENAEUM_ISLAND_DX = 9000;   // Academy campus (world-athenaeum.js default origin = ROOM_ISLAND_X + 9000)
  var ROOM_SPACING   = 500;
  var ROOM_W         = 80;
  var K34_HALLS      = { SHADDAI: 1, NEXUS: 1, ZEROX: 1, PIKADON: 1, ORACLE: 1, QUILL: 1, TURTLE: 1 };   // Blender council-hall shells (world-interiors buildRoom)
  var ROOM_H         = 22;
  var ROOM_D         = 80;
  var PLAYER_EYE_Y   = 3.6;
  var SPAWN_Z_OFFSET = 28;

  // MUST match the actual building wall radius (footprint*0.46) so the "[E] ENTER" prompt fires when you
  // stand at the door — before this these were 24-34 while the walls sit at 62-119, so you hit the wall
  // and could NEVER reach the trigger ("no door / can't get in"). Now the prompt reaches just outside each wall.
  // RADII RE-DERIVED from the actual footprints in world-buildings.js × 0.46 (the dressed-wall faceR):
  //   NEXUS/TURTLE fp140→64 · ZEROX/PIKADON fp145→67 · ORACLE fp138→64 · QUILL/Library fp258→119.
  //   QUILL was the big miss: the library was grown 172→258 but this table still read 78, putting the
  //   ENTER trigger (78+16=94) a full ~24u INSIDE the fp*0.46=119 wall — you hit the wall before the
  //   prompt could ever fire ("can't get into the library"). Now 119 matches the wall. SHADDAI's entry
  //   here is unused (its door uses TEMPLE_DOOR_R at the sky temple — the ground centre is the open marketplace).
  var COLLIDER_R = {
    SHADDAI: 76, ZEROX: 67, ORACLE: 64, NEXUS: 64,
    TURTLE: 64,  QUILL: 119, PIKADON: 67, bazaar: 37,
    // REALM STRUCTURES (interior law, 2026-09-23): doors at each realm's real position on
    // the big map — colosseum floor r46 south [-14,460]; garage pad [26,96] by the plaza;
    // fortress on the volcano crater shelf [420,-380]; castle keep in darkforest [-420,-380].
    COLOSSEUM: 46, GARAGE: 12, FORTRESS: 34, CASTLE: 34
  };
  // FRONT-DOOR GATE: the "[E] ENTER" prompt only fires when the player stands on the
  // building's ENTRANCE side — the side facing world-centre. We bake a normalized front
  // vector per door (frontDir = normalize(centre - buildingPos)) and require the player
  // to be inside a cone around it (dot-product test). SHADDAI sits AT centre so its door
  // faces -Z. COS_FRONT = cos(60deg) -> a 120deg-wide front arc; this stops the prompt
  // from firing at the back/sides of a building.
  var COS_FRONT  = 0.5;
  var COS_FRONT2 = COS_FRONT * COS_FRONT;
  var WORLD_CX   = 0;   // world centre X (SHADDAI sits here)
  var WORLD_CZ   = 0;   // world centre Z

  var DOOR_EXTRA = 16;   // how far OUTSIDE the wall the prompt still triggers — walk up to the door and it fires

  /* SHADDAI sky-temple door (2026-11-28, throne-room entry lane): the temple floats on its
     island off the Sky Nexus (world-elevators.js: temple (0,-250), island top y216, colonnade
     R 23 × scale 1.9 ≈ 43.7, base R ≈ 57). Its door anchors to the TEMPLE, not the sector
     pos [0,0] (the open ground forum), and is Y-gated to deck altitude — the same gate as
     SHADDAI dialogue (world-dialogue.js: y > 100) — so it can never fire from the ground
     below the island. Threshold = colonnade face + DOOR_EXTRA → the prompt fires at the
     temple steps on the bridge-facing (+Z) side. */
  var TEMPLE_DOOR_R     = 46;
  var TEMPLE_DOOR_MIN_Y = 100;

  /* GROUND-DOOR FLOOR BAND (2026-12-03 centre doors slice): ground doors are
     lounge-level features, but nearestDoor() scanned XZ only, so the ENTER
     prompt fired from the floor-2 deck (+46u), while flying, and from the
     bazaar cavern below — the same ghost class the v3 doors fixed earlier
     today. Each ground door bakes its floor height from WORLD_HEIGHT_AT at
     its wall face (lazily, once terrain is ready) and only fires within
     [floorY − 1.5 m, floorY + 4 m]: +4 m covers the tallest legitimate door
     stand (Colosseum podium steps, 3.5 m) while the floor-2 deck (11.8 m)
     stays out; −1.5 m is step-down slack. No heightAt yet → no gate (old
     contract), and a missing player y keeps the old contract. */
  var DOOR_FLOOR_BELOW = 1.5 * (7 / 1.8);
  var DOOR_FLOOR_ABOVE = 4 * (7 / 1.8);

  /* ─── themes ─────────────────────────────────────────────────────────────── */
  var THEMES = {
    SHADDAI : { label: 'SHADDAI — The Source',    accent: 0xffcf4a, floor: 0x100d00, propFn: 'throneRoom'    },
    NEXUS   : { label: 'NEXUS — Navigator Core',  accent: 0x34e5b0, floor: 0x001a10, propFn: 'serverRoom'    },
    QUILL   : { label: 'QUILL — The Library',     accent: 0xb98cff, floor: 0x0d0820, propFn: 'library'       },
    ORACLE  : { label: 'ORACLE — The Observatory', accent: 0xc084fc, floor: 0x0c0820, propFn: 'observatory'   },
    TURTLE  : { label: 'TURTLE — The Museum',     accent: 0x1fd6c4, floor: 0x001414, propFn: 'museum'        },
    PIKADON : { label: 'PIKADON — The Aegis',     accent: 0xff5a6e, floor: 0x1a0206, propFn: 'vaultRoom'     },
    ZEROX   : { label: 'ZEROX — The Markets',     accent: 0x27e0ff, floor: 0x001220, propFn: 'tradingFloor'  },
    bazaar  : { label: 'THE MARKETPLACE — Agora Hall', accent: 0x00e5a0, floor: 0x000d08, propFn: 'bazaarHall'    },
    // REALM VENUES (interior law): themed rooms behind the realm-structure doors. V1 reuses
    // the strongest existing room-builders with new accents; Thursday's fal pass dresses
    // each with its own furniture kit + dressed walls in the same code slots.
    COLOSSEUM: { label: 'COLOSSEUM — Tourney Hall', accent: 0xe8c45c, floor: 0x141005, propFn: 'tradingFloor' },
    ATHENAEUM: { label: 'THE ATHENAEUM: Academy Campus', accent: 0x00ff9c, floor: 0x16222a, propFn: 'tradingFloor' },
    GARAGE   : { label: 'GARAGE — Hover Works',     accent: 0x00ff9c, floor: 0x00140d, propFn: 'serverRoom'   },
    FORTRESS : { label: 'EMBERFALL — War Room',     accent: 0xff5a10, floor: 0x140802, propFn: 'throneRoom'  },
    CASTLE   : { label: 'DARKREALM — Siege Keep',    accent: 0x9b59f5, floor: 0x0c0514, propFn: 'castleKeep' },
  };

  /* ─── factory ────────────────────────────────────────────────────────────── */
  /* per-room furniture plans: [kind, side (-1 left wall, +1 right wall, 0 back wall), along (-1..1 of the wall), rotY extra] */
  var FURNISH = {
    SHADDAI: [['sofa', -1, -0.2], ['sofa', -1, 0.25], ['rug', -1, 0.02], ['lectern', 1, 0], ['planter', 1, -0.7], ['holo-shelf', 1, 0.6], ['desk', 0, -0.5], ['terminal', 0, 0.5]],
    NEXUS:   [['server-rack', 1, -0.6], ['server-rack', 1, -0.35], ['server-rack', 1, -0.1], ['terminal', -1, -0.4], ['terminal', -1, 0], ['desk', -1, 0.45], ['sofa', 0, 0.3]],
    ORACLE:  [['holo-shelf', -1, -0.55], ['holo-shelf', -1, -0.15], ['shelf', 1, -0.5], ['shelf', 1, -0.1], ['desk', 1, 0.45], ['rug', 0, 0], ['sofa', -1, 0.3], ['terminal', 0, -0.4]],
    TURTLE:  [['gallery-frame', -1, -0.5], ['gallery-frame', -1, 0], ['gallery-frame', 1, -0.5], ['gallery-frame', 1, 0], ['workbench', 0, -0.5], ['planter', 0, 0.5], ['desk', 0, 0], ['sofa', 1, 0.7]],
    PIKADON: [['wardrobe', -1, -0.6], ['wardrobe', -1, -0.35], ['stash', -1, 0.1], ['stash', -1, 0.3], ['terminal', 1, -0.3], ['comms-console', 1, 0.2], ['desk', 0, 0], ['sofa', 0, -0.55]],
    ZEROX:   [['desk', -1, -0.5], ['desk', -1, 0], ['desk', 1, -0.5], ['desk', 1, 0], ['broadcast-desk', 0, 0], ['mail-terminal', 1, 0.5], ['sofa', 0, 0.6]],
    QUILL:   [['shelf', -1, -0.6], ['shelf', -1, -0.25], ['shelf', 1, -0.6], ['shelf', 1, -0.25], ['lectern', 0, 0], ['class-desk-row', -1, 0.4], ['desk', 1, 0.45], ['sofa', 1, 0.8]]
  };
  var PM_F = 7 / 1.8;   /* furniture is authored in metres */
  function furnishRoom(group, code) {
    var plan = FURNISH[code]; if (!plan || /[?&]roomfurn=0/.test(global.location ? global.location.search : '')) return;
    var F, tries = 0;
    var wait = function () {                    /* rooms build before world-furniture.js loads: poll (2 s, up to 2 min), then furnish once */
      F = global.SHADDAI_FURNITURE;
      if (F && F.kinds && F.kinds.length) return go();
      if (F && F._p) return F._p.then(function (n) { if (n) go(); });
      if (++tries < 60 && typeof setTimeout === 'function') setTimeout(wait, 2000);
    };
    var go = function () {
      plan.concat([['planter', 0, -0.85], ['planter', 0, 0.85], ['ceiling-light', 2, -0.4], ['ceiling-light', 2, 0.4]]).forEach(function (it) {
        var kind = it[0], side = it[1], along = it[2], meta = F.meta(kind), obj = F.build(kind); if (!obj) return;
        var d = (meta && meta.footprint_m ? meta.footprint_m[1] : 1) * PM_F, half = ROOM_W / 2 - 1.5 - d / 2;
        obj.scale.setScalar(PM_F);
        if (side === -1) { obj.position.set(-half, 0, along * ROOM_D * 0.42); obj.rotation.y = Math.PI / 2; }        /* left wall, faces +x */
        else if (side === 1) { obj.position.set(half, 0, along * ROOM_D * 0.42); obj.rotation.y = -Math.PI / 2; }    /* right wall, faces -x */
        else if (side === 0) { obj.position.set(along * ROOM_W * 0.42, 0, -ROOM_D / 2 + 1.5 + d / 2); }             /* back wall, faces +z */
        else { obj.position.set(0, ROOM_H - (meta ? meta.height_m * PM_F : 0.3), along * ROOM_D * 0.5); }          /* ceiling */
        obj.name = 'furn-' + code + '-' + kind; group.add(obj);
        if (kind === 'sofa') registerSofaSeats(group, code, obj);
      });
    };
    /* sofas get real sittable seats (world-sit.js): two cushion points in world space, registered once the room
       group is in the scene so its world matrix is final (2026-11-28 buildings-furnished lane). */
    var _seatSeq = 0;
    function registerSofaSeats(group, code, obj) {
      var idx = _seatSeq++, tries = 0;
      var attempt = function () {
        if (!global.WorldSit || !global.WorldSit.register) return;
        if (!group.parent) { if (++tries < 10 && typeof setTimeout === 'function') setTimeout(attempt, 3000); return; }
        group.updateWorldMatrix(true, false); obj.updateWorldMatrix(false, false);
        var dir = obj.position.clone(); obj.getWorldDirection(dir);
        var yaw = Math.atan2(dir.x, dir.z);
        [-0.55, 0.55].forEach(function (sx, s) {
          var v = obj.position.clone(); v.set(sx, 0.45, 0.06); obj.localToWorld(v);
          global.WorldSit.register({ id: 'agentroom-' + code + '-sofa' + idx + '-' + s, x: v.x, y: v.y, z: v.z, yaw: yaw });
        });
      };
      attempt();
    }
    wait();
  }

  global._interiorFurnish = { FURNISH: FURNISH, furnishRoom: furnishRoom };
  global.buildWorldInteriors = function (opts) {
    var THREE     = opts.THREE;
    var scene     = opts.scene;
    var camera    = opts.camera;
    var controls  = opts.controls;
    var playerPos = opts.playerPos;
    var layout    = opts.layout || global.WORLD_LAYOUT || {};

    // shared instancing scratch object — used by every room builder (fixes "dum is not defined")
    var dum = new THREE.Object3D();

    var allSectors = [];
    if (layout.sectors) {
      for (var i = 0; i < layout.sectors.length; i++) allSectors.push(layout.sectors[i]);
    }
    var baz = layout.landmark && layout.landmark('bazaar');
    if (baz) allSectors.push({ code: 'bazaar', name: 'The Marketplace',
                               pos: baz.pos, color: baz.color || 0x00e5a0 });

    // ── REALM STRUCTURES as enterable doors (interior law, 2026-09-23) ─────────────
    // Each sits at its real position on the big map — realms are separated by terrain
    // and distance; these doors are the E-portals into sized-correct interior instances.
    // MAP v3 (2026-09-25): positions come from the live layout — the old hard-coded v2 spots left doors floating
    // in empty terrain ("press E everywhere"). Colosseum door = its real lobby doors (world-colosseum.js);
    // keeps = the hero models' real collider circles.
    var _LY = global.WORLD_LAYOUT || {}, _rc = function (id) { return (_LY.realmColliders || []).find(function (c) { return c.label === id; }); };
    var _cw = global.COLOSSEUM_WORLD, _fo = _rc('hero-fortress'), _ca = _rc('hero-castle');
    if (_cw) COLLIDER_R.COLOSSEUM = 4;
    if (_fo) COLLIDER_R.FORTRESS = _fo.r;
    if (_ca) COLLIDER_R.CASTLE = _ca.r;
    COLLIDER_R.ATHENAEUM = 6;
    var REALM_SECTORS = [
      // colosseum: sector centre sits just inside the lobby doors so the door leaf lands ON them, facing the city
      { code: 'COLOSSEUM', name: 'The Colosseum', pos: _cw ? [_cw.door[0] - _cw.front[0] * 4.5, _cw.door[1] - _cw.front[1] * 4.5] : [0, 1210], color: 0xe8c45c },
      { code: 'ATHENAEUM', name: 'The Athenaeum', pos: [3958.8, -3117.6], color: 0x00ff9c },  // Academy campus door = CLASS_01 academy-hall marker (move to the real front door in the Blender audit)
      { code: 'GARAGE',    name: 'The Garage',     pos: [26, 96],   color: 0x00ff9c },  // plaza east
      { code: 'FORTRESS',  name: 'Emberfall Keep', pos: _fo ? [_fo.x, _fo.z] : [1477, -642], color: 0xff5a10 },
      { code: 'CASTLE',    name: 'Darkrealm Keep', pos: _ca ? [_ca.x, _ca.z] : [-1970, -635], color: 0x9b59f5 },
    ];
    // MISSING-BUILDINGS fix: raw 0x08 byte -> \b in the regex below, so ?volcano=1 can actually match.
    var _noVolcano = typeof location !== 'undefined' && !/[?&]volcano=1\b/.test(location.search || '');   // Emberfall removed for now (owner 2026-10-11)
    for (var _ri = 0; _ri < REALM_SECTORS.length; _ri++) { if (_noVolcano && REALM_SECTORS[_ri].code === 'FORTRESS') continue; allSectors.push(REALM_SECTORS[_ri]); }

    /* ── state ── */
    var currentCode   = null;
    var outdoorReturn = { x: 0, z: 0, y: 0 };
    var rooms         = {};
    var glowPool      = [];   /* { mat, base, phase, amp } */
    var overlayEl     = null;
    var hintEl        = null;
    var outdoorDoors  = [];   /* animated door leaves standing at each building entrance */
    var doorsBuilt    = false;
    var _disposeTimer = null;  /* pending grace-period disposal of the room just left (see scheduleDispose) */
    /* INSIDE-STATE GUARDS (2026-09-25, stuck "COLOSSEUM — Tourney Hall" HUD outdoors):
       _entering / _exiting cover the 170ms fade window so a 2nd E press, key-repeat or deep link can't
       double-enter or enter/exit bounce; _warnedOnce keeps the per-frame guard's console.warn to one line. */
    var _entering     = false;
    var _exiting      = false;
    var _warnedOnce   = {};
    var _lastT        = 0;   /* last finite absolute clock time for prop pulse/bob/custom updates */
    /* the room island band: rooms at ROOM_ISLAND_X + idx*ROOM_SPACING, the colosseum instance at
       ROOM_ISLAND_X + COLOSSEUM_ISLAND_DX (v3: x=12000, ±1200 walkable). Anything outside this X band is the
       normal map → you are NOT inside. (v3: [5000, 14500]; v4: [29000, 38500] — beyond the ±19444u terrain.) */
    var ISLAND_X_MIN  = ROOM_ISLAND_X - 1000;
    var ISLAND_X_MAX  = Math.max(ROOM_ISLAND_X + COLOSSEUM_ISLAND_DX + 2500, ROOM_ISLAND_X + ATHENAEUM_ISLAND_DX + 1500);
    var ROOM_BAND     = 240;   /* generic 80×80 room: past this from its origin you walked out through a wall */

    /* ── basic helpers ── */
    function upperCode(c) { return (c || '').toUpperCase(); }

    function sectorIndexOf(code) {
      var uc = upperCode(code);
      for (var i = 0; i < allSectors.length; i++) {
        if (upperCode(allSectors[i].code) === uc) return i;
      }
      return 0;
    }

    function themeOf(code) {
      return THEMES[upperCode(code)] || THEMES[code] || {
        label: upperCode(code), accent: 0xffffff, floor: 0x111111, propFn: 'genericRoom'
      };
    }

    function roomOrigin(code) {
      return { x: ROOM_ISLAND_X + sectorIndexOf(code) * ROOM_SPACING, y: 0, z: 0 };
    }

    function colliderR(code) { return COLLIDER_R[upperCode(code)] || COLLIDER_R[code] || 24; }

    /* ── PERF: precomputed door table for nearestDoor() ──────────────────────
       nearestDoor(x,z) runs EVERY frame. Sector list + collider radii are
       static, so bake { code, sx, sz, thrSq } once here. This removes the
       per-frame, per-sector upperCode() string allocation (was via colliderR)
       and the per-sector Math.sqrt — the hot loop is now pure squared-distance
       compares with zero allocations. */
    var doors = [];
    for (var _di = 0; _di < allSectors.length; _di++) {
      var _ds  = allSectors[_di];
      /* SHADDAI: no door at the ground centre (that's the open bazaar/forum now) — its door
         stands at the sky temple instead (see TEMPLE_DOOR_R above). Interiors build BEFORE
         elevators (world-main.js), so SHADDAI_SKY may not exist yet at bake time: fall back
         to the known temple spot and snap to SHADDAI_SKY lazily in nearestDoor(). */
      var _isSkyTemple = String(_ds.code).toUpperCase() === 'SHADDAI';
      var _sky = _isSkyTemple ? (global.SHADDAI_SKY || null) : null;
      // FIX 2026-10-04 (owner: "ENTERING CASTLE" fired far from any castle): realm structures take their collider from the WHOLE model
      // (castle/fortress radius = hundreds of units), so their "door" covered half the map and stole every E. Cap at the biggest agent building.
      var _thr = _isSkyTemple ? TEMPLE_DOOR_R + DOOR_EXTRA
               : (_ds.code === 'CASTLE' || _ds.code === 'FORTRESS') ? colliderR(_ds.code) + DOOR_EXTRA : Math.min(colliderR(_ds.code) + DOOR_EXTRA, 140);   // 2026-11-28: realm keeps fire at their real gate (collider + extra); the old 60u cap sat inside the keep collider, so collision stopped the player before the prompt could fire
      var _sx  = _isSkyTemple ? ((_sky && isFinite(_sky.templeX)) ? _sky.templeX : 0)    : (_ds.pos ? _ds.pos[0] : 0);
      var _sz  = _isSkyTemple ? ((_sky && isFinite(_sky.templeZ)) ? _sky.templeZ : -250) : (_ds.pos ? _ds.pos[1] : 0);
      /* front vector = normalize(centre - buildingPos). SHADDAI sits at centre so its
         door faces -Z (fallback). Baked once here — nearestDoor() stays allocation-free. */
      var _fdx = WORLD_CX - _sx, _fdz = WORLD_CZ - _sz;
      var _flen = Math.sqrt(_fdx * _fdx + _fdz * _fdz);
      var _fx, _fz;
      if (_flen < 1e-3) { _fx = 0; _fz = -1; }
      else              { _fx = _fdx / _flen; _fz = _fdz / _flen; }
      var _faceR = colliderR(_ds.code);   /* wall-face radius: where the player stands to use this door */
      doors.push({
        code:  _ds.code,
        sx:    _sx,
        sz:    _sz,
        fx:    _fx,
        fz:    _fz,
        thrSq: _thr * _thr + 1,   /* +1 epsilon: diagonal sectors (NEXUS/TURTLE) land a float hair past the exact boundary at wall+16 and the ENTER prompt never fired there */
        minY:  _isSkyTemple ? TEMPLE_DOOR_MIN_Y : null,   /* sky-temple door only fires at deck altitude */
        sky:   _isSkyTemple,                              /* anchor follows SHADDAI_SKY once elevators build */
        skySnapped: !!_sky,
        faceX: _sx + _fx * _faceR,   /* door-face point: floor height bakes here, not at the building centre */
        faceZ: _sz + _fz * _faceR,
        floorY: null,                /* ground-door floor height, baked lazily from WORLD_HEIGHT_AT (see DOOR_FLOOR_*) */
      });
    }

    /* ── material helpers ── */

    /* Hard-cap emissiveIntensity at 0.50 — prevents white-glow blowout */
    function mat(color, emissive, ei, roughness, metalness, transparent, opacity) {
      return new THREE.MeshStandardMaterial({
        color:             color    || 0x111111,
        emissive:          emissive || 0x000000,
        emissiveIntensity: Math.min(ei != null ? ei : 0, 0.50),
        roughness:         roughness  != null ? roughness  : 0.88,
        metalness:         metalness  != null ? metalness  : 0.08,
        transparent:       !!transparent,
        opacity:           opacity    != null ? opacity    : 1,
      });
    }

    /* Reflective floor material */
    function floorMat(color, accent) {
      return new THREE.MeshStandardMaterial({
        color: color || 0x111111, emissive: accent || 0x000000,
        emissiveIntensity: 0.025, roughness: 0.55, metalness: 0.18,
      });
    }

    /* Register material for glow pulse — auto-caps so base+amp ≤ 0.50 */
    function glow(m, base, phase, amp) {
      var b = base || 0.12;
      var a = amp  || 0.08;
      if (b + a > 0.50) a = 0.50 - b;
      if (a < 0) a = 0;
      glowPool.push({ mat: m, base: b, phase: phase || 0, amp: a });
    }

    /* ── atmosphere builders ── */

    /* Floating dust/ember/data motes — THREE.Points stored on room.motes */
    function buildMotes(group, accent, count, falling) {
      var hs  = ROOM_W * 0.70 * 0.5;
      var pos = new Float32Array(count * 3);
      var vel = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) {
        pos[i*3]   = (Math.random() - 0.5) * hs * 2;
        pos[i*3+1] = Math.random() * (ROOM_H - 2) + 1;
        pos[i*3+2] = (Math.random() - 0.5) * hs * 2;
        vel[i*3]   = (Math.random() - 0.5) * 0.015;
        vel[i*3+1] = falling
          ? -(Math.random() * 0.022 + 0.008)
          :   Math.random() * 0.013 + 0.004;
        vel[i*3+2] = (Math.random() - 0.5) * 0.015;
      }
      var geo  = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var pMat = (typeof WorldVFX !== 'undefined' && WorldVFX.softPointsMaterial)
        ? WorldVFX.softPointsMaterial(THREE, { color: accent, size: 0.15, opacity: 0.50, additive: true })
        : new THREE.PointsMaterial({
          color: accent, size: 0.15, transparent: true, opacity: 0.50,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
      var pts = new THREE.Points(geo, pMat);
      group.add(pts);
      return { pts: pts, vel: vel, count: count, hs: hs, falling: !!falling };
    }

    /* Additive light-shaft cone */
    function buildShaft(group, x, z, topR, botR, h, accent, op) {
      h = h || ROOM_H * 0.76;
      var geo = new THREE.CylinderGeometry(topR || 0.7, botR || 4, h, 8, 1, true);
      var shM = new THREE.MeshBasicMaterial({
        color: accent, transparent: true, opacity: op || 0.038,
        side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      var mesh = new THREE.Mesh(geo, shM);
      mesh.position.set(x, h * 0.5 + 1, z);
      group.add(mesh);
    }

    /* Instanced ceiling grid */
    function buildCeilGrid(group, accent, rows, cols) {
      var tw  = (ROOM_W - 2) / cols;
      var td  = (ROOM_D - 2) / rows;
      var geo = new THREE.PlaneGeometry(tw - 0.5, td - 0.5);
      var tm  = mat(0x040404, accent, 0.08, 0.92, 0, true, 0.80);
      glow(tm, 0.07, 0, 0.05);
      var im  = new THREE.InstancedMesh(geo, tm, rows * cols);
      var dum = new THREE.Object3D();
      var idx = 0;
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          dum.position.set(
            -ROOM_W/2 + 1 + (c + 0.5) * tw,
            ROOM_H - 0.06,
            -ROOM_D/2 + 1 + (r + 0.5) * td
          );
          dum.rotation.set(Math.PI / 2, 0, 0);
          dum.updateMatrix();
          im.setMatrixAt(idx++, dum.matrix);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    }

    /* ── ROOM SHELL ── */
    function buildShell(group, accent, floorCol) {
      /* reflective floor */
      var fl = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat(floorCol, accent));
      fl.rotation.x = -Math.PI / 2;
      group.add(fl);

      /* ceiling */
      var cM  = mat(0x060606, accent, 0.04, 1, 0);
      var cel = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), cM);
      cel.rotation.x = Math.PI / 2;
      cel.position.y = ROOM_H;
      group.add(cel);

      /* walls */
      var wallM = mat(floorCol, accent, 0.04, 0.92, 0.04);
      var wdefs = [
        { w: ROOM_W, h: ROOM_H, x: 0,          y: ROOM_H/2, z: -ROOM_D/2, ry: 0           },
        { w: ROOM_W, h: ROOM_H, x: 0,          y: ROOM_H/2, z:  ROOM_D/2, ry: Math.PI     },
        { w: ROOM_D, h: ROOM_H, x: -ROOM_W/2,  y: ROOM_H/2, z: 0,         ry:  Math.PI/2  },
        { w: ROOM_D, h: ROOM_H, x:  ROOM_W/2,  y: ROOM_H/2, z: 0,         ry: -Math.PI/2  },
      ];
      for (var i = 0; i < wdefs.length; i++) {
        var d  = wdefs[i];
        var wm = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), wallM.clone());
        wm.position.set(d.x, d.y, d.z);
        wm.rotation.y = d.ry;
        group.add(wm);
      }

      /* crown trim rail (shared geo for H and V runs) */
      var tGH = new THREE.BoxGeometry(ROOM_W - 0.4, 0.55, 0.36);
      var tGV = new THREE.BoxGeometry(0.36, 0.55, ROOM_D - 0.4);
      var trM = mat(accent, accent, 0.20, 0.45, 0.55);
      glow(trM, 0.18, 0, 0.10);
      var tdefs = [
        { g: tGH, x: 0,             y: ROOM_H - 0.28, z: -ROOM_D/2 + 0.22 },
        { g: tGH, x: 0,             y: ROOM_H - 0.28, z:  ROOM_D/2 - 0.22 },
        { g: tGV, x: -ROOM_W/2+0.22, y: ROOM_H - 0.28, z: 0               },
        { g: tGV, x:  ROOM_W/2-0.22, y: ROOM_H - 0.28, z: 0               },
      ];
      for (var j = 0; j < tdefs.length; j++) {
        var t = new THREE.Mesh(tdefs[j].g, trM);
        t.position.set(tdefs[j].x, tdefs[j].y, tdefs[j].z);
        group.add(t);
      }

      /* base skirting */
      var skM = mat(accent, accent, 0.12, 0.6, 0.4);
      var sdefs = [
        { g: tGH, x: 0,              z: -ROOM_D/2 + 0.22 },
        { g: tGH, x: 0,              z:  ROOM_D/2 - 0.22 },
        { g: tGV, x: -ROOM_W/2+0.22, z: 0                },
        { g: tGV, x:  ROOM_W/2-0.22, z: 0                },
      ];
      for (var k = 0; k < sdefs.length; k++) {
        var sk = new THREE.Mesh(sdefs[k].g, skM.clone());
        sk.position.set(sdefs[k].x, 0.30, sdefs[k].z);
        group.add(sk);
      }
    }

    /* AGENT-ROOM FLOOR + IDENTITY POLISH (2026-11-28, Israel: agent rooms + agent-building floors polished):
       visual-only floor inlay for the seven council rooms — accent border, centre medallion, door runner,
       per-agent identity bars on the back wall, warm emissive practical strips. No colliders, no use points,
       no furniture/seat changes. Hidden with the code shell when a K34 hall replaces it. */
    var AGENT_ROOM_CODES = ['SHADDAI', 'NEXUS', 'QUILL', 'ORACLE', 'TURTLE', 'PIKADON', 'ZEROX'];
    function polishAgentRoom(group, uc, theme) {
      var ai = AGENT_ROOM_CODES.indexOf(uc); if (ai < 0) return;
      var accent = theme.accent, pieces = 0;
      var inM = mat(accent, accent, 0.35, 0.4, 0.6); glow(inM, 0.22, ai * 0.7, 0.08);
      var darkM = mat(0x0a0d12, accent, 0.06, 0.7, 0.3);
      function bx(w, h, d, x, y, z, m, name) { var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.name = name; group.add(o); pieces++; return o; }
      var hw = ROOM_W / 2 - 1.1, hd = ROOM_D / 2 - 1.1;
      bx(ROOM_W - 2.0, 0.06, 0.35, 0, 0.04, -hd, inM, 'agentroom-polish-border');
      bx(ROOM_W - 2.0, 0.06, 0.35, 0, 0.04, hd, inM, 'agentroom-polish-border');
      bx(0.35, 0.06, ROOM_D - 2.0, -hw, 0.04, 0, inM, 'agentroom-polish-border');
      bx(0.35, 0.06, ROOM_D - 2.0, hw, 0.04, 0, inM, 'agentroom-polish-border');
      var med = new THREE.Mesh(new THREE.TorusGeometry(Math.min(ROOM_W, ROOM_D) * 0.16, 0.09, 6, 48), inM);
      med.rotation.x = Math.PI / 2; med.position.y = 0.05; med.name = 'agentroom-polish-medallion'; group.add(med); pieces++;
      bx(2.6, 0.05, ROOM_D * 0.42, 0, 0.035, ROOM_D * 0.27, darkM, 'agentroom-polish-runner');
      bx(0.18, 0.06, ROOM_D * 0.42, -1.35, 0.04, ROOM_D * 0.27, inM, 'agentroom-polish-runner-edge');
      bx(0.18, 0.06, ROOM_D * 0.42, 1.35, 0.04, ROOM_D * 0.27, inM, 'agentroom-polish-runner-edge');
      var bars = ai + 2;
      for (var b = 0; b < bars; b++) bx(0.5, 2.6 + (b % 3) * 0.7, 0.14, (b - (bars - 1) / 2) * 1.15, ROOM_H * 0.62, -ROOM_D / 2 + 0.3, inM, 'agentroom-polish-identity');
      bx(ROOM_W * 0.5, 0.16, 0.16, 0, ROOM_H - 0.75, -ROOM_D / 2 + 0.3, inM, 'agentroom-polish-practical');
      bx(ROOM_W * 0.5, 0.16, 0.16, 0, ROOM_H - 0.75, ROOM_D / 2 - 0.3, inM, 'agentroom-polish-practical');
      // deeper floor treatment (2026-11-28): cross inlay strips, door threshold, corner inlays
      [-0.28, 0, 0.28].forEach(function (fz) { bx(ROOM_W - 2.4, 0.045, 0.22, 0, 0.03, ROOM_D * fz, darkM, 'agentroom-polish-floor-strip'); });
      bx(4.4, 0.07, 0.5, 0, 0.05, ROOM_D / 2 - 0.75, inM, 'agentroom-polish-threshold');
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (cs) { bx(1.1, 0.05, 1.1, cs[0] * (hw - 0.8), 0.04, cs[1] * (hd - 0.8), inM, 'agentroom-polish-corner'); });
      group.userData.agentPolish = { code: uc, pieces: pieces };
    }

    /* AGENT-ROOM CLARITY LAYER (2026-11-28, Israel on the QUILL frame: "that room looks janky
       idk what that is"): the K34 hall GLBs hide the code shell + themed props, so the council
       rooms lost their readable identity (QUILL read as partitions + a paper tree). This layer
       is built AFTER the K34 hide slices are captured (called after hangArt in buildRoom), so
       it stays visible with or without the hall: plain room-name signage, warm practical
       lamps + light, twin identity banners, and one readable set piece per agent. Visual
       only — no colliders, no use points, seats/uses/elevators untouched. */
    function clarityAgentRoom(group, uc, theme) {
      var ai = AGENT_ROOM_CODES.indexOf(uc); if (ai < 0) return;
      var accent = theme.accent, pieces = 0;
      var woodM = mat(0x2a1c10, 0x000000, 0, 0.85, 0.05);
      var darkM = mat(0x14161c, accent, 0.05, 0.7, 0.3);
      var accM = mat(accent, accent, 0.3, 0.45, 0.4); glow(accM, 0.2, ai * 0.9, 0.06);
      var warmM = mat(0xffe2b0, 0xffc060, 0.45, 0.8, 0);
      function bx(w, h, d, x, y, z, m, name, ry) { var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); if (ry) o.rotation.y = ry; o.name = name; group.add(o); pieces++; return o; }
      function cyl(rt, rb, h, seg, x, y, z, m, name) { var o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.position.set(x, y, z); o.name = name; group.add(o); pieces++; return o; }
      /* plain signage: the room names itself (the prop-builder label hides with the K34 shell) */
      buildNameLabel(group, theme.label, accent); pieces++;
      /* warm practicals: two standing lamps + one warm light so the room reads warm, not dark */
      [-20, 20].forEach(function (lx) {
        cyl(0.12, 0.2, 5.2, 6, lx, 2.6, -12, darkM, 'agentroom-clarity-lamp-pole');
        var sh = new THREE.Mesh(new THREE.ConeGeometry(1.15, 1.3, 10, 1, true), warmM); sh.position.set(lx, 5.6, -12); sh.name = 'agentroom-clarity-lamp-shade'; group.add(sh); pieces++;
      });
      var warm = new THREE.PointLight(0xffd9a0, 0.85, ROOM_W * 1.2); warm.position.set(0, 13, -10); warm.name = 'agentroom-clarity-warm-light'; group.add(warm); pieces++;
      /* twin identity banners flanking the back wall */
      [-18, 18].forEach(function (bxp) {
        bx(3.4, 11, 0.18, bxp, 12.5, -ROOM_D / 2 + 0.7, darkM, 'agentroom-clarity-banner');
        bx(3.4, 0.5, 0.22, bxp, 17.6, -ROOM_D / 2 + 0.7, accM, 'agentroom-clarity-banner-trim');
        bx(0.7, 6.5, 0.22, bxp, 12.5, -ROOM_D / 2 + 0.72, accM, 'agentroom-clarity-banner-mark');
      });
      var bookPal = [0x7a1e1e, 0x1e3a5a, 0x264d2a, 0x5a3a12, 0x4a1e4a, 0x8a6a1e, 0x2a2a4a, 0x6a2a2a];
      function bookRow(x, y, z, n, ry) {   // y is the board top; each book centre sits half its height above it
        for (var i = 0; i < n; i++) {
          var bm = mat(bookPal[(i * 3 + ai) % bookPal.length], 0x000000, 0, 0.9, 0.02);
          var off = (i - (n - 1) / 2) * 0.85, bh = 1.45 + (i % 3) * 0.12;
          bx(0.62, bh, 1.1, x + Math.cos(ry || 0) * off, y + bh / 2, z - Math.sin(ry || 0) * off, bm, 'agentroom-clarity-book', ry || 0);
        }
      }
      function shelfUnit(x, z, ry) {   // shelf detail pass (2026-12-05): open frame — back panel, uprights, boards, brackets — books seated inside
        var c = Math.cos(ry || 0), s = Math.sin(ry || 0);
        function lb(w, h, d, lx, y, lz, m, name) { return bx(w, h, d, x + c * lx + s * lz, y, z - s * lx + c * lz, m, name, ry || 0); }
        lb(7.6, 10.5, 0.18, 0, 5.25, -0.71, woodM, 'agentroom-clarity-shelf-back');
        [-3.625, 3.625].forEach(function (lx) { lb(0.35, 10.5, 1.6, lx, 5.25, 0, woodM, 'agentroom-clarity-shelf-upright'); });
        lb(7.6, 0.35, 1.6, 0, 10.325, 0, woodM, 'agentroom-clarity-shelf-top');
        lb(7.6, 0.5, 1.6, 0, 0.25, 0, woodM, 'agentroom-clarity-shelf-plinth');
        lb(7.2, 0.18, 0.08, 0, 10.05, 0.82, accM, 'agentroom-clarity-shelf-trim');
        [0.5, 2.9, 5.3, 7.7].forEach(function (seatY, r) {
          if (r > 0) {
            lb(7.2, 0.22, 1.5, 0, seatY - 0.11, 0, darkM, 'agentroom-clarity-shelf-board');
            [-2.8, 2.8].forEach(function (lx) { lb(0.18, 0.5, 0.9, lx, seatY - 0.47, -0.2, darkM, 'agentroom-clarity-shelf-bracket'); });
          }
          bookRow(x + s * 0.15, seatY, z + c * 0.15, 7, ry || 0);
        });
      }
      function deskUnit(x, z, ry, screen) {
        bx(7.5, 0.5, 3.2, x, 2.6, z, woodM, 'agentroom-clarity-desk', ry);
        bx(0.5, 2.4, 2.8, x - Math.cos(ry || 0) * 3.3, 1.2, z + Math.sin(ry || 0) * 3.3, darkM, 'agentroom-clarity-desk-leg', ry);
        bx(0.5, 2.4, 2.8, x + Math.cos(ry || 0) * 3.3, 1.2, z - Math.sin(ry || 0) * 3.3, darkM, 'agentroom-clarity-desk-leg', ry);
        if (screen) {
          var sm = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.85, toneMapped: false });
          var scr = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.6), sm);
          scr.position.set(x - Math.sin(ry || 0) * 1.1, 4.6, z - Math.cos(ry || 0) * 1.1); scr.rotation.y = ry || 0; scr.name = 'agentroom-clarity-screen'; group.add(scr); pieces++;
          bx(4.9, 0.25, 0.2, x - Math.sin(ry || 0) * 1.15, 6.0, z - Math.cos(ry || 0) * 1.15, darkM, 'agentroom-clarity-screen-frame', ry);
        }
      }
      if (uc === 'QUILL') {
        shelfUnit(-ROOM_W / 2 + 2.2, -18, Math.PI / 2);
        shelfUnit(-ROOM_W / 2 + 2.2, -6, Math.PI / 2);
        shelfUnit(-14, -ROOM_D / 2 + 2.2, 0);
        shelfUnit(16, -ROOM_D / 2 + 2.2, 0);
        deskUnit(-15, -15, 0, false);
        var parch = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.8), mat(0xf0e6c8, 0x000000, 0, 1, 0));
        parch.rotation.x = -Math.PI / 2; parch.position.set(-15, 2.88, -15); parch.name = 'agentroom-clarity-parchment'; group.add(parch); pieces++;
        var qsh2 = cyl(0.05, 0.16, 3.4, 6, -13.4, 3.6, -14.2, mat(0xf0e8d0, 0x000000, 0, 0.9, 0), 'agentroom-clarity-quill'); qsh2.rotation.z = 0.5;
        var vn = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.4), mat(0xe8dfc0, accent, 0.08, 1, 0, true, 0.9));
        vn.position.set(-12.7, 4.4, -14.2); vn.rotation.z = 0.5; vn.name = 'agentroom-clarity-quill-vane'; group.add(vn); pieces++;
        cyl(0.5, 0.6, 0.8, 10, -16.6, 3.25, -15.8, darkM, 'agentroom-clarity-inkwell');
      } else if (uc === 'SHADDAI') {
        deskUnit(0, -ROOM_D / 2 + 8, 0, false);
        bx(1.2, 4.6, 1.2, -10, 2.3, -ROOM_D / 2 + 8, woodM, 'agentroom-clarity-lectern');
        bx(2.6, 0.3, 1.8, -10, 4.8, -ROOM_D / 2 + 8, accM, 'agentroom-clarity-lectern-top');
        cyl(0.14, 0.14, 11, 6, 10, 5.5, -ROOM_D / 2 + 8, darkM, 'agentroom-clarity-standard-pole');
        var disc = cyl(1.7, 1.7, 0.3, 20, 10, 10.6, -ROOM_D / 2 + 8, accM, 'agentroom-clarity-standard-disc'); disc.rotation.x = Math.PI / 2;
      } else if (uc === 'ZEROX') {
        deskUnit(-13, -ROOM_D / 2 + 8, 0, true);
        deskUnit(0, -ROOM_D / 2 + 8, 0, true);
        deskUnit(13, -ROOM_D / 2 + 8, 0, true);
        bx(ROOM_W * 0.6, 0.7, 0.2, 0, 9.5, -ROOM_D / 2 + 0.7, accM, 'agentroom-clarity-ticker');
      } else if (uc === 'ORACLE') {
        cyl(2.2, 2.8, 2.4, 12, 0, 1.2, -ROOM_D / 2 + 10, darkM, 'agentroom-clarity-orrery-base');
        var core = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), accM); core.position.set(0, 6.2, -ROOM_D / 2 + 10); core.name = 'agentroom-clarity-orrery-core'; group.add(core); pieces++;
        [[3.4, Math.PI / 2, 0], [4.2, Math.PI / 3, 0.6], [5.0, Math.PI / 5, -0.4]].forEach(function (rd) {
          var ring = new THREE.Mesh(new THREE.TorusGeometry(rd[0], 0.09, 6, 40), accM);
          ring.position.set(0, 6.2, -ROOM_D / 2 + 10); ring.rotation.set(rd[1], rd[2], 0); ring.name = 'agentroom-clarity-orrery-ring'; group.add(ring); pieces++;
        });
        shelfUnit(-ROOM_W / 2 + 2.2, -14, Math.PI / 2);
      } else if (uc === 'NEXUS') {
        deskUnit(-11, -ROOM_D / 2 + 8, 0, true);
        bx(6.5, 9.5, 2.2, 12, 4.75, -ROOM_D / 2 + 2.4, darkM, 'agentroom-clarity-server-rack');
        for (var sl2 = 0; sl2 < 5; sl2++) bx(5.6, 0.35, 0.2, 12, 1.8 + sl2 * 1.7, -ROOM_D / 2 + 3.6, accM, 'agentroom-clarity-server-light');
        bx(7.5, 0.4, 3.0, 0, 2.4, -ROOM_D / 2 + 8, woodM, 'agentroom-clarity-workbench');
        bx(1.4, 0.8, 1.0, -1.6, 3.0, -ROOM_D / 2 + 8, accM, 'agentroom-clarity-tool-block');
        bx(1.0, 0.6, 0.8, 1.2, 2.9, -ROOM_D / 2 + 8, darkM, 'agentroom-clarity-tool-block');
      } else if (uc === 'TURTLE') {
        var easel = bx(0.3, 6.5, 0.3, -12, 3.25, -ROOM_D / 2 + 9, woodM, 'agentroom-clarity-easel'); easel.rotation.x = -0.15;
        var canvas = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.4), mat(0x2fb7c9, 0x2fb7c9, 0.18, 0.9, 0));
        canvas.position.set(-12, 4.4, -ROOM_D / 2 + 9.4); canvas.rotation.x = -0.15; canvas.name = 'agentroom-clarity-canvas'; group.add(canvas); pieces++;
        [-6, 6, 12].forEach(function (px) {
          cyl(1.1, 1.4, 1.6, 10, px, 0.8, -ROOM_D / 2 + 7, darkM, 'agentroom-clarity-planter');
          var bush = new THREE.Mesh(new THREE.IcosahedronGeometry(1.7, 0), mat(0x1f6a3a, 0x000000, 0, 0.9, 0));
          bush.position.set(px, 2.8, -ROOM_D / 2 + 7); bush.name = 'agentroom-clarity-plant'; group.add(bush); pieces++;
        });
        deskUnit(14, -ROOM_D / 2 + 8, 0, false);
      } else if (uc === 'PIKADON') {
        var shield = cyl(3.4, 3.4, 0.35, 24, 0, 9, -ROOM_D / 2 + 1.0, accM, 'agentroom-clarity-shield'); shield.rotation.x = Math.PI / 2;
        bx(0.8, 5.6, 0.4, 0, 9, -ROOM_D / 2 + 1.25, darkM, 'agentroom-clarity-shield-cross');
        bx(5.6, 0.8, 0.4, 0, 9, -ROOM_D / 2 + 1.25, darkM, 'agentroom-clarity-shield-cross');
        deskUnit(0, -ROOM_D / 2 + 9, 0, true);
        bx(1.6, 7.5, 0.8, -16, 3.75, -ROOM_D / 2 + 3, woodM, 'agentroom-clarity-weapon-rack');
        [-17.2, -16, -14.8].forEach(function (wx) { cyl(0.09, 0.09, 6.4, 6, wx, 3.4, -ROOM_D / 2 + 3.8, darkM, 'agentroom-clarity-weapon'); });
      }
      group.userData.agentClarity = { code: uc, pieces: pieces };
    }

    /* ── EXIT PORTAL (front wall, +Z side) ── */
    function buildExitFrame(group, accent) {
      var doorH = 8.5, doorW = 5.5;
      var zPos  = ROOM_D / 2 - 0.4;

      /* arch jambs and header */
      var fM  = mat(0x1c1c1c, accent, 0.22, 0.40, 0.55);
      glow(fM, 0.20, 2.1, 0.12);
      var jamb   = new THREE.BoxGeometry(0.55, doorH, 0.65);
      var header = new THREE.BoxGeometry(doorW + 1.2, 0.55, 0.65);
      var lj = new THREE.Mesh(jamb,   fM); lj.position.set(-doorW/2, doorH/2, zPos); group.add(lj);
      var rj = new THREE.Mesh(jamb,   fM); rj.position.set( doorW/2, doorH/2, zPos); group.add(rj);
      var hd = new THREE.Mesh(header, fM); hd.position.set(0, doorH + 0.28, zPos);   group.add(hd);

      /* glowing portal fill plane */
      var pfM = new THREE.MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0.12,
        depthWrite: false, blending: THREE.AdditiveBlending,
      });
      var pf = new THREE.Mesh(new THREE.PlaneGeometry(doorW - 0.1, doorH - 0.1), pfM);
      pf.position.set(0, doorH/2, zPos + 0.05);
      group.add(pf);

      /* EXIT label */
      try {
        var cv  = document.createElement('canvas'); cv.width = 256; cv.height = 64;
        var ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, 256, 64);
        ctx.font = 'bold 34px monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#' + accent.toString(16).padStart(6, '0');
        ctx.fillText('[ EXIT ]', 128, 32);
        var tex = new THREE.CanvasTexture(cv);
        var lbM = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
        var lb  = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.55), lbM);
        lb.position.set(0, doorH + 1.9, zPos + 0.12);
        group.add(lb);
      } catch (e) { /* headless */ }
    }

    /* ── ROOM NAME LABEL ── */
    function buildNameLabel(group, text, accent) {
      try {
        var cv  = document.createElement('canvas'); cv.width = 1024; cv.height = 192;
        var ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, 1024, 192);
        ctx.font = 'bold 78px monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#' + accent.toString(16).padStart(6, '0');
        ctx.fillText(text, 512, 96);
        var tex = new THREE.CanvasTexture(cv);
        var m   = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
        var msh = new THREE.Mesh(new THREE.PlaneGeometry(28, 5.25), m);
        msh.position.set(0, ROOM_H - 6.5, -ROOM_D/2 + 0.55);
        group.add(msh);
      } catch (e) { /* headless */ }
    }

    /* ── SHARED PROP HELPERS ── */

    function pedestal(group, accent, yBase) {
      yBase = yBase || 0;
      var pM  = mat(0x1a1a1a, accent, 0.10, 0.45, 0.5);
      var b   = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 1.2, 10), pM);
      b.position.set(0, yBase + 0.6, 0); group.add(b);
      var sh  = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.2, 3, 10), pM.clone());
      sh.position.set(0, yBase + 2.7, 0); group.add(sh);
      var cap = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.2, 0.5, 10), pM.clone());
      cap.position.set(0, yBase + 4.65, 0); group.add(cap);
      var oM  = mat(accent, accent, 0.36, 0.25, 0.05);
      glow(oM, 0.32, 0.7, 0.12);
      var orb = new THREE.Mesh(new THREE.SphereGeometry(1.35, 20, 14), oM);
      orb.position.set(0, yBase + 6.2, 0); group.add(orb);
    }

    function column(group, accent, x, z) {
      var cM  = mat(0x141414, accent, 0.07, 0.6, 0.25);
      var sh  = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, ROOM_H * 0.85, 9), cM);
      sh.position.set(x, ROOM_H * 0.425, z); group.add(sh);
      var cap = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.1, 1.0, 9), cM.clone());
      cap.position.set(x, ROOM_H * 0.85, z); group.add(cap);
    }

    function wallPanels(group, accent, count, zOff) {
      zOff = zOff || 0;
      var pM  = mat(0x0d0d0d, accent, 0.13, 0.55, 0.40);
      glow(pM, 0.12, 1.0, 0.07);
      var spc = (ROOM_W - 12) / (count - 1);
      for (var i = 0; i < count; i++) {
        var px = -ROOM_W/2 + 6 + i * spc;
        var p  = new THREE.Mesh(new THREE.BoxGeometry(9, 10, 0.4), pM.clone());
        p.position.set(px, 9, -ROOM_D/2 + 1.6 + zOff);
        group.add(p);
        var sM = mat(accent, accent, 0.28, 0.5, 0.1);
        glow(sM, 0.24, i * 0.55, 0.12);
        var s  = new THREE.Mesh(new THREE.BoxGeometry(7, 0.25, 0.46), sM);
        s.position.set(px, 12, -ROOM_D/2 + 1.6 + zOff);
        group.add(s);
      }
    }

    /* Generic canvas text label plane — DoubleSide so it's readable from any angle.
       Optional sub-caption on a second line (e.g. "press E"). */
    function textLabel(text, planeW, planeH, hexColor, fontPx, sub) {
      try {
        var cv  = document.createElement('canvas'); cv.width = 512; cv.height = 128;
        var ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, 512, 128);
        ctx.font = 'bold ' + (fontPx || 44) + 'px monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#' + hexColor.toString(16).padStart(6, '0');
        ctx.fillText(text, 256, sub ? 50 : 64);
        if (sub) {
          ctx.font = '22px monospace';
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.fillText(sub, 256, 98);
        }
        var tex = new THREE.CanvasTexture(cv);
        var m   = new THREE.MeshBasicMaterial({
          map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        });
        return new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), m);
      } catch (e) {
        return new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001),
          new THREE.MeshBasicMaterial({ visible: false }));
      }
    }

    /* A themed, LABELED tool station: plinth + glowing cap + angled console screen +
       floating icon orb + a "TOOL — press E" plate. These read as "here is where you
       use this agent's tools/skills". Physically built + tagged; wiring is left to the
       world lead (see TODO below). Marked userData.toolStation + userData.toolName. */
    function toolStation(group, accent, x, z, label, ry) {
      ry = ry || 0;
      var s = new THREE.Group();
      s.position.set(x, 0, z);
      s.rotation.y = ry;

      var plM = mat(0x141418, accent, 0.10, 0.50, 0.45);
      var pl  = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 1.1, 8), plM);
      pl.position.y = 0.55; s.add(pl);
      var capM = mat(accent, accent, 0.22, 0.40, 0.50);
      glow(capM, 0.18, x * 0.3 + z * 0.2, 0.10);
      var cap  = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.6, 0.24, 8), capM);
      cap.position.y = 1.18; s.add(cap);

      var slabM = mat(0x0a0a12, accent, 0.14, 0.40, 0.60);
      var slab  = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.9, 0.28), slabM);
      slab.position.set(0, 2.55, 0.16); slab.rotation.x = -0.42; s.add(slab);
      var scrM  = new THREE.MeshBasicMaterial({
        color: accent, transparent: true, opacity: 0.18,
        depthWrite: false, blending: THREE.AdditiveBlending,
      });
      var scr   = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.55), scrM);
      scr.position.set(0, 2.57, 0.33); scr.rotation.x = -0.42; s.add(scr);

      var orbM = mat(accent, accent, 0.42, 0.25, 0.05);
      glow(orbM, 0.34, x + z, 0.12);
      var orb  = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 0), orbM);
      orb.position.set(0, 4.6, 0); s.add(orb);

      var lbl = textLabel(label, 5.4, 1.35, accent, 40, 'press E');
      lbl.position.set(0, 6.1, 0); s.add(lbl);

      s.name = 'tool-station:' + label;
      s.userData.toolStation = true;
      s.userData.toolName    = label;
      /* TODO(world-lead): wire real tool invocation here. When the player is near this
         station and presses E (or clicks the orb/screen), call the agent's real skill,
         e.g. fetch('/api/agent/' + code + '/tool', { name: s.userData.toolName }).
         The physical station + userData.toolName are ready — only the handler is missing. */

      group.add(s);
      if (group.userData.animObjs) {
        group.userData.animObjs.push({ mesh: orb, axis: 'y', speed: 0.6 });
      }
      return s;
    }

    /* Lay out a row of tool stations centred on X at depth cz, under a "TOOLS" banner. */
    function buildToolRow(group, accent, names, cz, ry) {
      var n = names.length, spacing = 8.6;
      var startX = -((n - 1) * spacing) / 2;
      for (var i = 0; i < n; i++) {
        toolStation(group, accent, startX + i * spacing, cz, names[i], ry || 0);
      }
      var hdr = textLabel('◈  TOOLS  ◈', 11, 1.7, accent, 48);
      hdr.position.set(0, 8.5, cz);
      hdr.rotation.y = ry || 0;
      group.add(hdr);
    }

    /* ── FRAMED WALL ART (TURTLE, 2026-07-09) ─────────────────────────────────
       Hangs ONE themed FLUX painting per room. A dark bevel frame with an
       accent inner reveal + a soft accent sconce (point light) so each piece
       reads as native to the room. The art texture is loaded ONCE via
       TextureLoader (colorSpace = SRGBColorSpace so the JPG isn't washed out);
       no per-frame work is added — update() never touches these meshes. Frame
       geometry/materials + the loaded texture are freed automatically by the
       room's disposeObject3D() teardown (it disposes every material's maps).

       ART table: file + wall placement per room. Default wall = LEFT (x=-40),
       facing +X into the room, at comfortable eye height. Placements are chosen
       to sit on a clear stretch of wall — never over the +Z EXIT PORTAL, never
       over a back-wall hero piece — so the room stays fully walkable and the
       exit reachable. `z` is the along-wall offset; art hangs flat on the wall. */
    var ART = {
      SHADDAI: { file: 'shaddai.jpg', z:  0,  w: 13 },   /* left wall, clear of dais(-Z)+runner */
      /* NEXUS left wall is dense with 11.5-tall portals (z=-24,-8,8,24). Fit the
         piece in the clear z=0 gap AND above the portal tops (y≈16.5) so it never
         overlaps a portal — smaller + raised for this one room only. */
      NEXUS:   { file: 'nexus.jpg',   z:  0,  w: 7,  y: 16.6 },
      QUILL:   { file: 'quill.jpg',   z:  0,  w: 12 },
      ORACLE:  { file: 'oracle.jpg',  z:  0,  w: 12 },
      TURTLE:  { file: 'turtle.jpg',  z:  0,  w: 13 },
      PIKADON: { file: 'pikadon.jpg', z:  0,  w: 12 },
      ZEROX:   { file: 'zerox.jpg',   z:  0,  w: 12 },
      bazaar:  { file: 'marketplace.jpg',  z:  0,  w: 13 },
    };

    /* Hang the matching room's framed piece on the LEFT wall (x=-40), facing +X.
       Safe if the room has no art entry (no-op) or if the texture fails to load
       (the frame + reveal still render). Called once at build time per room. */
    function hangArt(group, code, accent) {
      var cfg = ART[upperCode(code)] || ART[code];
      if (!cfg) return;
      var artW = cfg.w || 12;
      var artH = artW;                       /* source art is square (768×768) */
      var wallX = -ROOM_W / 2 + 0.35;        /* just off the left wall face */
      var cz    = cfg.z || 0;                /* along-wall (Z) offset */
      var cy    = cfg.y || 8.4;              /* centre height (default eye level) */
      var ry    = Math.PI / 2;               /* face +X (into the room) */

      var art = new THREE.Group();
      art.position.set(wallX, cy, cz);
      art.rotation.y = ry;

      /* dark outer frame slab (art plane sits proud of it) */
      var frameM = mat(0x0a0a0c, accent, 0.10, 0.55, 0.45);
      var frame  = new THREE.Mesh(
        new THREE.BoxGeometry(artW + 1.6, artH + 1.6, 0.4), frameM);
      frame.position.set(0, 0, 0);           /* local: plane is on +Z of the group */
      art.add(frame);

      /* accent inner reveal (thin glowing liner around the canvas) */
      var revM = mat(accent, accent, 0.24, 0.45, 0.30);
      glow(revM, 0.20, cz * 0.2 + 0.5, 0.10);
      var reveal = new THREE.Mesh(
        new THREE.BoxGeometry(artW + 0.5, artH + 0.5, 0.34), revM);
      reveal.position.set(0, 0, 0.06); art.add(reveal);

      /* the art plane itself — unlit basic material so the painting shows true */
      var artMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      var artMesh = new THREE.Mesh(new THREE.PlaneGeometry(artW, artH), artMat);
      artMesh.position.set(0, 0, 0.24); art.add(artMesh);
      try {
        new THREE.TextureLoader().load('/assets/interiors/' + cfg.file, function (tex) {
          if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;   /* correct gamma */
          artMat.map = tex; artMat.needsUpdate = true;
        });
      } catch (e) { /* headless / no loader → frame still renders */ }

      /* soft accent sconce that grazes the canvas (in front, angled down) */
      var sconce = new THREE.PointLight(accent, 0.55, 26);
      sconce.position.set(wallX + 7, cy + 5, cz);   /* out in the room, above */
      group.add(sconce);

      group.add(art);
    }

    /* ────────────────────────────────────────────────────────────────────────
       THEMED PROP BUILDERS
       Each receives (group, accent) and pushes animatable objects onto
       group.userData.animObjs = [{ mesh, axis, speed }]
       and stores group.userData.motes for particle updates.
    ──────────────────────────────────────────────────────────────────────── */
    var propBuilders = {

      /* ── SHADDAI — golden throne room ── */
      throneRoom: function (group, accent) {
        group.userData.animObjs = [];

        /* --- raised dais (3 steps) --- */
        var daisM = mat(0x1a1200, accent, 0.08, 0.50, 0.35);
        var stepSizes = [[32, 2.0, 28], [24, 1.5, 20], [16, 1.0, 13]];
        var stepY = 0;
        for (var si = 0; si < stepSizes.length; si++) {
          var ss  = stepSizes[si];
          var stp = new THREE.Mesh(new THREE.BoxGeometry(ss[0], ss[1], ss[2]), daisM.clone());
          stepY += ss[1];
          stp.position.set(0, stepY - ss[1]/2, -18);
          group.add(stp);
        }
        var daisTop = stepY; /* y of dais surface = 4.5 */

        /* --- grand throne --- */
        var thM = mat(0x1a0e00, accent, 0.16, 0.30, 0.70);
        glow(thM, 0.14, 1.5, 0.10);
        /* seat */
        var seat = new THREE.Mesh(new THREE.BoxGeometry(8, 2.8, 5.5), thM.clone());
        seat.position.set(0, daisTop + 1.4, -18); group.add(seat);
        /* high back */
        var back = new THREE.Mesh(new THREE.BoxGeometry(8, 16, 1.2), thM.clone());
        back.position.set(0, daisTop + 10.8, -21); group.add(back);
        /* armrests */
        var arM = mat(0x241400, accent, 0.12, 0.35, 0.65);
        [[-4.2, daisTop+2.6], [4.2, daisTop+2.6]].forEach(function (p) {
          var ar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 5.5), arM.clone());
          ar.position.set(p[0], p[1], -18); group.add(ar);
        });
        /* crown finials on throne top */
        var finM = mat(accent, accent, 0.35, 0.20, 0.80);
        glow(finM, 0.30, 0.4, 0.12);
        var finPos = [[-3, daisTop + 19.5, -21], [0, daisTop + 20.5, -21], [3, daisTop + 19.5, -21]];
        for (var fi = 0; fi < finPos.length; fi++) {
          var fin = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 6), finM.clone());
          fin.position.set(finPos[fi][0], finPos[fi][1], finPos[fi][2]);
          group.add(fin);
        }

        /* --- banner drapes flanking throne --- */
        var bannerM = mat(0x5a0010, accent, 0.07, 0.95, 0);
        [[-12, -19], [12, -19]].forEach(function (p) {
          var ban = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 14), bannerM.clone());
          ban.position.set(p[0], daisTop + 9, p[1]);
          group.add(ban);
          /* gold border strip */
          var bord = new THREE.Mesh(new THREE.BoxGeometry(0.3, 14, 0.2),
            mat(accent, accent, 0.20, 0.40, 0.65));
          bord.position.set(p[0] + 2.35, daisTop + 9, p[1]);
          group.add(bord);
        });

        /* --- floor sigil (Star of David) --- */
        var sigM = mat(accent, accent, 0.22, 0.9, 0, true, 0.30);
        glow(sigM, 0.20, 0.3, 0.08);
        for (var ri = 1; ri <= 4; ri++) {
          var ring = new THREE.Mesh(new THREE.RingGeometry(ri*7.5-1, ri*7.5, 48), sigM.clone());
          ring.rotation.x = -Math.PI/2; ring.position.set(0, 0.06, -18);
          ring.renderOrder = 1; group.add(ring);
        }
        /* star arms */
        for (var arm = 0; arm < 6; arm++) {
          var aRad = arm * Math.PI / 3;
          var armM = mat(accent, accent, 0.18, 0.9, 0, true, 0.22);
          var armP = new THREE.Mesh(new THREE.PlaneGeometry(2, 28), armM);
          armP.rotation.x = -Math.PI/2; armP.rotation.z = aRad;
          armP.position.set(0, 0.07, -18); armP.renderOrder = 1;
          group.add(armP);
        }

        /* --- animated CROWN RINGS floating above throne --- */
        var crownM  = mat(accent, accent, 0.38, 0.18, 0.85);
        glow(crownM, 0.32, 0.5, 0.12);
        var crownR1 = new THREE.Mesh(new THREE.TorusGeometry(5.0, 0.28, 8, 40), crownM);
        crownR1.position.set(0, daisTop + 22, -21); crownR1.rotation.x = Math.PI/2;
        group.add(crownR1);
        group.userData.animObjs.push({ mesh: crownR1, axis: 'y', speed: 0.38 });
        var crownM2 = mat(accent, accent, 0.28, 0.22, 0.80);
        glow(crownM2, 0.24, 1.8, 0.10);
        var crownR2 = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.20, 8, 32), crownM2);
        crownR2.position.set(0, daisTop + 22, -21); crownR2.rotation.x = Math.PI/3;
        group.add(crownR2);
        group.userData.animObjs.push({ mesh: crownR2, axis: 'y', speed: -0.26 });
        /* glowing SHADDAI orb at crown center */
        var cOrbM = mat(accent, accent, 0.42, 0.20, 0.05);
        glow(cOrbM, 0.36, 2.2, 0.12);
        var cOrb  = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), cOrbM);
        cOrb.position.set(0, daisTop + 22, -21); group.add(cOrb);
        group.userData.animObjs.push({ mesh: cOrb, axis: 'y', speed: 0.55 });

        /* --- columns --- */
        column(group, accent, -20, -10);
        column(group, accent,  20, -10);
        column(group, accent, -20,  12);
        column(group, accent,  20,  12);
        column(group, accent, -28, -24);
        column(group, accent,  28, -24);

        /* --- light shafts from ceiling --- */
        buildShaft(group, -12, -18, 0.5, 3, ROOM_H, 0xffd060, 0.045);
        buildShaft(group,   0, -14, 0.5, 3.5, ROOM_H, 0xffcf4a, 0.055);
        buildShaft(group,  12, -18, 0.5, 3, ROOM_H, 0xffd060, 0.045);

        wallPanels(group, accent, 5);

        /* --- PROCESSIONAL FLOOR RUNNER (entrance → dais) ---------------------
           The front/centre floor read empty between the spawn (z≈+28) and the
           throne dais (z=-18). A thin crimson runner + flanking gold inlay strips
           give the walk to the throne purpose. All planes sit flat at y≈0.05 so
           they are purely visual and fully WALKABLE — the spawn→exit path (the
           +Z centreline) is a flat carpet, never blocked. */
        var runnerM = new THREE.MeshBasicMaterial({
          color: 0x3a0008, transparent: true, opacity: 0.55, depthWrite: false,
        });
        var runner  = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 44), runnerM);
        runner.rotation.x = -Math.PI / 2;
        runner.position.set(0, 0.045, 4);     /* from ~z+26 back to the dais front */
        runner.renderOrder = 1; group.add(runner);
        /* gold trim strips down both edges of the runner (thin, glowing) */
        var runTrimM = mat(accent, accent, 0.16, 0.7, 0.1, true, 0.42);
        glow(runTrimM, 0.14, 0.4, 0.06);
        [-3.9, 3.9].forEach(function (rx) {
          var rt = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 44), runTrimM.clone());
          rt.rotation.x = -Math.PI / 2;
          rt.position.set(rx, 0.05, 4); rt.renderOrder = 2; group.add(rt);
        });

        /* --- FLANKING BRAZIERS (two, seated on the floor, off the walk path) ---
           Well-proportioned: 1.5-tall bowl on a stem, ember orb on top → ~3.2 tall,
           placed at x=±16 (clear of the 7.5-wide runner and the tool row). */
        var brzStemM = mat(0x141008, accent, 0.08, 0.5, 0.4);
        var brzBowlM = mat(0x1a1200, accent, 0.16, 0.4, 0.55);
        glow(brzBowlM, 0.14, 1.0, 0.08);
        var brzEmberM = mat(0xffb040, 0xffb040, 0.42, 0.3, 0.05);
        glow(brzEmberM, 0.36, 0.6, 0.12);
        [[-16, 6], [16, 6], [-16, -8], [16, -8]].forEach(function (bp, bi) {
          var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 2.2, 8), brzStemM.clone());
          stem.position.set(bp[0], 1.1, bp[1]); group.add(stem);
          var bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.8, 0.9, 10), brzBowlM.clone());
          bowl.position.set(bp[0], 2.5, bp[1]); group.add(bowl);
          var ember = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 8), brzEmberM.clone());
          ember.position.set(bp[0], 3.0, bp[1]); group.add(ember);
        });

        /* TOOLS — SHADDAI's council of decisions (front-of-room, faces the entrant) */
        buildToolRow(group, accent, ['STRATEGY', 'DECREE', 'COUNCIL', 'VISION', 'LAUNCH'], 12, 0);

        buildNameLabel(group, 'SHADDAI', accent);

        /* --- golden ember motes --- */
        group.userData.motes = buildMotes(group, 0xffd060, 60, false);
      },

      /* ── NEXUS — PORTAL LOUNGE ── */
      serverRoom: function (group, accent) {
        group.userData.animObjs = [];

        /* ── PALETTE / CONSTANTS ─────────────────────────────────────────── */
        var TEAL = accent;   /* 0x34e5b0 */
        var PW   = 7.0;      /* portal clear width  */
        var PH   = 11.5;     /* portal clear height */
        var JT   = 0.70;     /* jamb / header thickness */
        var OFF  = 0.20;     /* stand-off from wall surface */

        /* 12 unique portal fill colours */
        var PCOLS = [
          0x34e5b0, 0x7c3aed, 0xff6b35, 0x00d4ff,
          0xff3366, 0xf59e0b, 0x10b981, 0x3b82f6,
          0xa855f7, 0xef4444, 0x14b8a6, 0xfbbf24
        ];

        /* ── 12 PORTAL DEFINITIONS ───────────────────────────────────────── */
        /*  ry = 0      → normal +Z  (back wall,  z ≈ -40)                   */
        /*  ry = +π/2   → normal +X  (left wall,  x ≈ -40)                   */
        /*  ry = -π/2   → normal -X  (right wall, x ≈ +40)                   */
        var BW = -ROOM_D / 2 + 0.72;   /* back wall portal z  */
        var LW = -ROOM_W / 2 + 0.72;   /* left wall portal x  */
        var RW =  ROOM_W / 2 - 0.72;   /* right wall portal x */
        var pDefs = [
          /* Back wall — PORTAL 01-04 */
          { x: -27, z: BW, ry: 0 },
          { x:  -9, z: BW, ry: 0 },
          { x:   9, z: BW, ry: 0 },
          { x:  27, z: BW, ry: 0 },
          /* Left wall — PORTAL 05-08 */
          { x: LW, z: -24, ry:  Math.PI / 2 },
          { x: LW, z:  -8, ry:  Math.PI / 2 },
          { x: LW, z:   8, ry:  Math.PI / 2 },
          { x: LW, z:  24, ry:  Math.PI / 2 },
          /* Right wall — PORTAL 09-12 */
          { x: RW, z: -24, ry: -Math.PI / 2 },
          { x: RW, z:  -8, ry: -Math.PI / 2 },
          { x: RW, z:   8, ry: -Math.PI / 2 },
          { x: RW, z:  24, ry: -Math.PI / 2 },
        ];
        var NP = 12;

        /* ── PORTAL FRAME INSTANCED MESHES ──────────────────────────────── */
        var jambGeo  = new THREE.BoxGeometry(JT, PH + JT, JT);
        var hdGeo    = new THREE.BoxGeometry(PW + JT * 2, JT, JT);
        var rimVGeo  = new THREE.BoxGeometry(0.10, PH, 0.10);        /* inner vert rim */
        var rimHGeo  = new THREE.BoxGeometry(PW, 0.10, 0.10);        /* inner top rim  */
        var frmM     = mat(0x0a0f10, 0x1a3030, 0.06, 0.35, 0.82);
        var rimM     = mat(TEAL, TEAL, 0.38, 0.40, 0.10);
        glow(rimM, 0.32, 0, 0.12);

        var jambIM  = new THREE.InstancedMesh(jambGeo, frmM, NP * 2);
        var hdIM    = new THREE.InstancedMesh(hdGeo,   frmM, NP);
        var rimVIM  = new THREE.InstancedMesh(rimVGeo, rimM, NP * 2);
        var rimHIM  = new THREE.InstancedMesh(rimHGeo, rimM, NP);

        var jY  = PH / 2 + JT / 2;   /* jamb centre Y   */
        var hdY = PH + JT / 2;        /* header centre Y */

        for (var pi = 0; pi < NP; pi++) {
          var pd   = pDefs[pi];
          var cosR = Math.cos(pd.ry);
          var sinR = Math.sin(pd.ry);
          /* local-x offsets for jambs / rims:
             world Δx = localX * cosR,  world Δz = -localX * sinR  */
          var lx  = -(PW / 2 + JT / 2);    /* left jamb  local-x */
          var rx  =  (PW / 2 + JT / 2);    /* right jamb local-x */
          var lrx = -(PW / 2) + 0.05;      /* inner-left  rim    */
          var rrx =  (PW / 2) - 0.05;      /* inner-right rim    */

          dum.position.set(pd.x + cosR * lx, jY, pd.z - sinR * lx);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          jambIM.setMatrixAt(pi * 2, dum.matrix);

          dum.position.set(pd.x + cosR * rx, jY, pd.z - sinR * rx);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          jambIM.setMatrixAt(pi * 2 + 1, dum.matrix);

          dum.position.set(pd.x, hdY, pd.z);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          hdIM.setMatrixAt(pi, dum.matrix);

          dum.position.set(pd.x + cosR * lrx, jY, pd.z - sinR * lrx);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          rimVIM.setMatrixAt(pi * 2, dum.matrix);

          dum.position.set(pd.x + cosR * rrx, jY, pd.z - sinR * rrx);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          rimVIM.setMatrixAt(pi * 2 + 1, dum.matrix);

          dum.position.set(pd.x, PH + 0.05, pd.z);
          dum.rotation.set(0, pd.ry, 0); dum.updateMatrix();
          rimHIM.setMatrixAt(pi, dum.matrix);

          /* per-portal fill plane — unique colour, must be individual mesh   */
          var pCol   = PCOLS[pi];
          var fillM  = new THREE.MeshBasicMaterial({
            color: pCol, transparent: true, opacity: 0.15,
            depthWrite: false, blending: THREE.AdditiveBlending,
          });
          /* local +Z in world = (sinR, 0, cosR) → offset away from wall     */
          var fillPl = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.1, PH), fillM);
          fillPl.position.set(pd.x + sinR * OFF, PH / 2 + JT / 2, pd.z + cosR * OFF);
          fillPl.rotation.y = pd.ry;
          group.add(fillPl);

          /* "PORTAL 01" … "PORTAL 12" label above each frame */
          try {
            var numStr = (pi + 1 < 10 ? '0' : '') + (pi + 1);
            var lCv  = document.createElement('canvas'); lCv.width = 256; lCv.height = 48;
            var lCtx = lCv.getContext('2d');
            lCtx.clearRect(0, 0, 256, 48);
            lCtx.font = 'bold 20px monospace';
            lCtx.textAlign = 'center'; lCtx.textBaseline = 'middle';
            lCtx.fillStyle = '#' + pCol.toString(16).padStart(6, '0');
            lCtx.fillText('PORTAL ' + numStr, 128, 24);
            var lbMsh = new THREE.Mesh(
              new THREE.PlaneGeometry(5, 0.94),
              new THREE.MeshBasicMaterial({
                map: new THREE.CanvasTexture(lCv),
                transparent: true, depthWrite: false
              })
            );
            lbMsh.position.set(
              pd.x + sinR * (OFF + 0.18),
              hdY + 1.3,
              pd.z + cosR * (OFF + 0.18)
            );
            lbMsh.rotation.y = pd.ry;
            group.add(lbMsh);
          } catch (e) { /* headless */ }
        }

        jambIM.instanceMatrix.needsUpdate  = true;
        hdIM.instanceMatrix.needsUpdate    = true;
        rimVIM.instanceMatrix.needsUpdate  = true;
        rimHIM.instanceMatrix.needsUpdate  = true;
        group.add(jambIM); group.add(hdIM);
        group.add(rimVIM); group.add(rimHIM);

        /* ── LOUNGE SEATING (centre-front zone) ─────────────────────────── */
        var LCX = 0, LCZ = 8;   /* lounge centre */

        var sofaBaseGeo = new THREE.BoxGeometry(8, 1.2, 2.8);
        var sofaBackGeo = new THREE.BoxGeometry(8, 2.0, 0.55);
        var seatM       = mat(0x0d1a16, TEAL, 0.04, 0.90, 0.04);
        var cshM        = mat(0x0f201a, TEAL, 0.03, 0.92, 0);
        var sofaIM      = new THREE.InstancedMesh(sofaBaseGeo, seatM, 4);
        var backIM      = new THREE.InstancedMesh(sofaBackGeo, cshM,  4);

        /* teal LED accent strip along top of each sofa back */
        var sAccGeo = new THREE.BoxGeometry(8, 0.14, 0.08);
        var sAccM   = mat(TEAL, TEAL, 0.38, 0.40, 0.10);
        glow(sAccM, 0.32, 1.5, 0.10);
        var sAccIM  = new THREE.InstancedMesh(sAccGeo, sAccM, 4);

        /*  sDefs: ry=0 → sofa faces +Z; local -Z = back-rest direction
         *  back-rest world offset = (-sinRy*1.4, 0, -cosRy*1.4)            */
        var sDefs = [
          { x: LCX,     z: LCZ - 8, ry: 0            },   /* S face +Z */
          { x: LCX,     z: LCZ + 8, ry: Math.PI      },   /* N face -Z */
          { x: LCX - 8, z: LCZ,     ry:  Math.PI / 2 },   /* W face +X */
          { x: LCX + 8, z: LCZ,     ry: -Math.PI / 2 },   /* E face -X */
        ];
        for (var si = 0; si < 4; si++) {
          var sd  = sDefs[si];
          var cS  = Math.cos(sd.ry), sS = Math.sin(sd.ry);
          var bx  = sd.x - sS * 1.4;
          var bz  = sd.z - cS * 1.4;

          dum.position.set(sd.x, 0.6, sd.z);
          dum.rotation.set(0, sd.ry, 0); dum.updateMatrix();
          sofaIM.setMatrixAt(si, dum.matrix);

          dum.position.set(bx, 1.75, bz);
          dum.rotation.set(0, sd.ry, 0); dum.updateMatrix();
          backIM.setMatrixAt(si, dum.matrix);

          dum.position.set(bx, 2.82, bz);
          dum.rotation.set(0, sd.ry, 0); dum.updateMatrix();
          sAccIM.setMatrixAt(si, dum.matrix);
        }
        sofaIM.instanceMatrix.needsUpdate = true;
        backIM.instanceMatrix.needsUpdate = true;
        sAccIM.instanceMatrix.needsUpdate = true;
        group.add(sofaIM); group.add(backIM); group.add(sAccIM);

        /* ── COFFEE TABLE ────────────────────────────────────────────────── */
        var ctM   = mat(0x081410, TEAL, 0.07, 0.45, 0.45);
        var ctTop = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.18, 4.5), ctM);
        ctTop.position.set(LCX, 0.92, LCZ); group.add(ctTop);
        var ctLegGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.9, 6);
        var legPos   = [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]];
        for (var li = 0; li < 4; li++) {
          var cl = new THREE.Mesh(ctLegGeo, ctM.clone());
          cl.position.set(LCX + legPos[li][0], 0.45, LCZ + legPos[li][1]);
          group.add(cl);
        }
        var ctGlM = new THREE.MeshBasicMaterial({
          color: TEAL, transparent: true, opacity: 0.055,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
        var ctGl = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 4.3), ctGlM);
        ctGl.rotation.x = -Math.PI / 2;
        ctGl.position.set(LCX, 1.0, LCZ); ctGl.renderOrder = 1;
        group.add(ctGl);

        /* ── FLOOR RUG + HEX EMBLEM ──────────────────────────────────────── */
        var rugM = new THREE.MeshBasicMaterial({
          color: 0x091510, transparent: true, opacity: 0.58, depthWrite: false,
        });
        var rug = new THREE.Mesh(new THREE.PlaneGeometry(22, 24), rugM);
        rug.rotation.x = -Math.PI / 2;
        rug.position.set(LCX, 0.02, LCZ); rug.renderOrder = 1;
        group.add(rug);

        /* concentric ring emblem at room centre */
        var embM = mat(TEAL, TEAL, 0.16, 0.9, 0, true, 0.20);
        glow(embM, 0.14, 0.3, 0.08);
        for (var er = 1; er <= 3; er++) {
          var ering = new THREE.Mesh(
            new THREE.RingGeometry(er * 7.5 - 0.5, er * 7.5, 48), embM.clone()
          );
          ering.rotation.x = -Math.PI / 2;
          ering.position.set(0, 0.05, 0); ering.renderOrder = 2;
          group.add(ering);
        }
        var spokeM = mat(TEAL, TEAL, 0.10, 0.9, 0, true, 0.12);
        for (var es = 0; es < 6; es++) {
          var spk = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 22.5), spokeM.clone());
          spk.rotation.x = -Math.PI / 2;
          spk.rotation.z = es * Math.PI / 3;
          spk.position.set(0, 0.06, 0); spk.renderOrder = 2;
          group.add(spk);
        }

        /* ── BAR COUNTER (back-left, z ≈ -16) ───────────────────────────── */
        var BCX = -18, BCZ = -16;
        var barM2    = mat(0x0a1810, TEAL, 0.08, 0.45, 0.40);
        var barBody  = new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 2.5), barM2);
        barBody.position.set(BCX, 1.6, BCZ); group.add(barBody);
        var barTopM  = mat(TEAL, TEAL, 0.32, 0.40, 0.15);
        glow(barTopM, 0.28, 2.0, 0.10);
        var barTop   = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.14, 2.7), barTopM);
        barTop.position.set(BCX, 3.27, BCZ); group.add(barTop);
        var bkShelf  = new THREE.Mesh(
          new THREE.BoxGeometry(14, 8, 0.4),
          mat(0x060e0c, TEAL, 0.05, 0.80, 0.15)
        );
        bkShelf.position.set(BCX, 6, BCZ - 1.5); group.add(bkShelf);

        /* glowing bottles on shelf (varied colours — individual meshes) */
        var btlCols = [0x00ddff, 0x00ff88, 0xffaa00, 0xff3366,
                       0x44aaff, 0x88ff44, 0xff7700, 0x9933ff];
        var btlGeo  = new THREE.CylinderGeometry(0.28, 0.32, 1.8, 6);
        for (var btl = 0; btl < 8; btl++) {
          var bM2 = mat(btlCols[btl], btlCols[btl], 0.28, 0.60, 0.10, true, 0.85);
          glow(bM2, 0.22, btl * 0.35, 0.08);
          var btlMsh = new THREE.Mesh(btlGeo, bM2);
          btlMsh.position.set(BCX - 5.5 + btl * 1.58, 5.5, BCZ - 1.2);
          group.add(btlMsh);
        }

        /* bar stools (InstancedMesh, 5) */
        var stoolIM = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.7, 0.55, 2.5, 8),
          mat(0x0d1a14, TEAL, 0.04, 0.72, 0.22),
          5
        );
        for (var stl = 0; stl < 5; stl++) {
          dum.position.set(BCX - 6 + stl * 3, 1.25, BCZ + 2.2);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          stoolIM.setMatrixAt(stl, dum.matrix);
        }
        stoolIM.instanceMatrix.needsUpdate = true;
        group.add(stoolIM);

        /* ── PLANTERS — four corners ─────────────────────────────────────── */
        var potGeo  = new THREE.CylinderGeometry(2.4, 1.9, 3.0, 10);
        var potM    = mat(0x0a1810, TEAL, 0.05, 0.78, 0.18);
        var potIM   = new THREE.InstancedMesh(potGeo, potM, 4);
        var pltPos  = [[-31, 28], [31, 28], [-31, -28], [31, -28]];
        for (var pk = 0; pk < 4; pk++) {
          dum.position.set(pltPos[pk][0], 1.5, pltPos[pk][1]);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          potIM.setMatrixAt(pk, dum.matrix);
        }
        potIM.instanceMatrix.needsUpdate = true;
        group.add(potIM);
        var gCols = [0x22cc66, 0x33bb55, 0x11aa44, 0x44cc44];
        for (var gk = 0; gk < 4; gk++) {
          var gfM = mat(gCols[gk], gCols[gk], 0.10, 0.95, 0, true, 0.80);
          glow(gfM, 0.08, gk * 0.6, 0.06);
          var gf  = new THREE.Mesh(new THREE.SphereGeometry(2.7, 10, 7), gfM);
          gf.position.set(pltPos[gk][0], 4.7, pltPos[gk][1]); group.add(gf);
        }

        /* ── CHAT KIOSK ──────────────────────────────────────────────────── */
        var KX = 5.5, KZ = LCZ - 2.5;
        var kbM   = mat(0x081210, TEAL, 0.08, 0.40, 0.65);
        var kBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 1.4), kbM.clone());
        kBase.position.set(KX, 0.14, KZ); group.add(kBase);
        var kPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 3.8, 8), kbM.clone());
        kPole.position.set(KX, 2.04, KZ); group.add(kPole);

        /* the hookable screen — chatKiosk = true lets the lead wire click/E */
        var kScrM = mat(0x00ffcc, 0x00ffcc, 0.42, 0.75, 0.05);
        glow(kScrM, 0.36, 3.5, 0.10);
        var kScr = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 0.12), kScrM);
        kScr.position.set(KX, 4.88, KZ - 0.12);
        kScr.name = 'nexus-chat-kiosk';
        kScr.userData.chatKiosk = true;
        group.add(kScr);

        var kFrmM = mat(0x0d2020, TEAL, 0.16, 0.35, 0.75);
        glow(kFrmM, 0.13, 3.2, 0.08);
        var kFrm  = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.6, 0.08), kFrmM);
        kFrm.position.set(KX, 4.88, KZ - 0.07); group.add(kFrm);

        try {
          var kCv  = document.createElement('canvas'); kCv.width = 256; kCv.height = 128;
          var kCtx = kCv.getContext('2d');
          kCtx.clearRect(0, 0, 256, 128);
          kCtx.fillStyle = 'rgba(0,255,200,0.07)';
          kCtx.fillRect(0, 0, 256, 128);
          kCtx.font = 'bold 42px monospace';
          kCtx.textAlign = 'center'; kCtx.textBaseline = 'middle';
          kCtx.fillStyle = '#00ffcc';
          kCtx.fillText('[ CHAT ]', 128, 52);
          kCtx.font = '15px monospace';
          kCtx.fillStyle = 'rgba(0,255,200,0.62)';
          kCtx.fillText('press E to open', 128, 98);
          var kLbl = new THREE.Mesh(
            new THREE.PlaneGeometry(1.7, 0.85),
            new THREE.MeshBasicMaterial({
              map: new THREE.CanvasTexture(kCv), transparent: true, depthWrite: false,
            })
          );
          kLbl.position.set(KX, 4.88, KZ - 0.22); group.add(kLbl);
        } catch (e) { /* headless */ }

        /* ── ATMOSPHERE ──────────────────────────────────────────────────── */
        buildShaft(group, LCX, LCZ,  0.5, 5.0, ROOM_H, TEAL,    0.042);
        buildShaft(group, BCX, BCZ,  0.4, 3.0, ROOM_H, 0x00ffaa, 0.030);
        buildShaft(group, 0,   -24,  0.3, 4.5, ROOM_H, TEAL,    0.032);

        buildCeilGrid(group, TEAL, 4, 8);

        /* teal motes rise softly — lounge vibe, not data-rain */
        group.userData.motes = buildMotes(group, TEAL, 60, false);

        /* TOOLS — NEXUS's backend/infra stations (front-right open lane) */
        buildToolRow(group, TEAL, ['DEPLOY', 'API FORGE', 'DATABASE', 'SCALE', 'LOGS'], 24, 0);

        buildNameLabel(group, 'NEXUS — PORTAL LOUNGE', TEAL);
      },

      /* ── QUILL — scriptorium / library ── */
      scriptorium: function (group, accent) {
        group.userData.animObjs = [];

        /* --- FLOOR-TO-CEILING bookshelves (open frames, 7 per side wall): back panels + uprights + boards --- */
        var shelfGeo = new THREE.BoxGeometry(0.25, ROOM_H - 1.5, 6.5);   /* back panel */
        var shelfM   = mat(0x0e0820, accent, 0.06, 0.95, 0);
        var shelfIM  = new THREE.InstancedMesh(shelfGeo, shelfM, 14);
        var xSides   = [-ROOM_W/2 + 2.0, ROOM_W/2 - 2.0];
        var shIdx    = 0;
        for (var ws = 0; ws < 2; ws++) {
          for (var sr = 0; sr < 7; sr++) {
            dum.position.set(ws === 0 ? -ROOM_W / 2 + 0.85 : ROOM_W / 2 - 0.85, (ROOM_H - 1.5) * 0.5, -27 + sr * 9);
            dum.rotation.set(0, 0, 0); dum.updateMatrix();
            shelfIM.setMatrixAt(shIdx++, dum.matrix);
          }
        }
        shelfIM.instanceMatrix.needsUpdate = true;
        group.add(shelfIM);
        var upIM = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, ROOM_H - 1.5, 0.3), shelfM, 28);
        var upIdx = 0;
        for (var uw = 0; uw < 2; uw++) for (var ur = 0; ur < 7; ur++) for (var ue = 0; ue < 2; ue++) {
          dum.position.set(xSides[uw], (ROOM_H - 1.5) * 0.5, -27 + ur * 9 + (ue ? 3.1 : -3.1));
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          upIM.setMatrixAt(upIdx++, dum.matrix);
        }
        upIM.instanceMatrix.needsUpdate = true;
        group.add(upIM);

        /* shelf boards (InstancedMesh) */
        var sdGeo = new THREE.BoxGeometry(2.3, 0.22, 6.3);
        var sdM   = mat(accent, accent, 0.14, 0.65, 0.20);
        glow(sdM, 0.12, 0.8, 0.07);
        var SHELF_LEVELS = 6;
        var sdIM  = new THREE.InstancedMesh(sdGeo, sdM, 14 * SHELF_LEVELS);
        var sdIdx = 0;
        for (var ws2 = 0; ws2 < 2; ws2++) {
          for (var sr2 = 0; sr2 < 7; sr2++) {
            for (var sl = 0; sl < SHELF_LEVELS; sl++) {
              dum.position.set(xSides[ws2], 2.2 + sl * 3.0, -27 + sr2 * 9);
              dum.rotation.set(0, 0, 0); dum.updateMatrix();
              sdIM.setMatrixAt(sdIdx++, dum.matrix);
            }
          }
        }
        sdIM.instanceMatrix.needsUpdate = true;
        group.add(sdIM);

        /* --- BOOK SPINES filling the side-wall shelves (one InstancedMesh + per-instance
               colour). This is what makes the shelves read as a real, stocked library
               rather than empty boxes. ~504 books, single draw call. --- */
        var bookGeo = new THREE.BoxGeometry(1.5, 2.4, 0.55);   /* depthX · heightY · spineZ */
        var bookM   = mat(0xffffff, accent, 0.03, 0.94, 0.03); /* white base × instanceColor */
        var BK_SPN = 6, BK_LV = 6;
        var stripYs = [2.2, 5.2, 8.2, 11.2, 14.2, 17.2];       /* matches shelf-level strips */
        var bookPal = [0x9a2e2e, 0x2e4e72, 0x356b3a, 0x7a521e, 0x63306a,
                       0xb08a2e, 0x3c3c66, 0x8a3a3a, 0x2e6a6a, 0xc9a24a];   // shelves fix 2026-12-05: spines read at distance, not silhouettes
        var BK_CAP = 16;
        var sideBookIM = new THREE.InstancedMesh(bookGeo, bookM, 2 * 7 * BK_LV * BK_CAP);
        var bkI = 0, bkC = new THREE.Color();
        for (var bkSide = 0; bkSide < 2; bkSide++) {
          var bkX = xSides[bkSide] + (bkSide === 0 ? 0.35 : -0.35);   /* inside the open frame, front recessed from the upright face */
          for (var bkR = 0; bkR < 7; bkR++) {
            var bkZc = -27 + bkR * 9;
            for (var bkL = 0; bkL < BK_LV; bkL++) {   /* shelves fix 2026-12-05: dense varied rows */
              var bkZ = bkZc - 2.7, bkN = 0;
              while (bkZ < bkZc + 2.7 && bkN < BK_CAP) {
                var bkSeed = Math.sin((bkSide * 613 + bkR * 271 + bkL * 97 + bkN * 37) * 12.9898) * 43758.5453; bkSeed -= Math.floor(bkSeed);
                var bkW = 0.4 + bkSeed * 0.5;
                var bkH = 0.72 + bkSeed * 0.4;   /* vary book height 0.72..1.12, clear of the board above */
                if (bkSeed > 0.95) { bkZ += 0.35; bkN++; continue; }
                dum.position.set(bkX, stripYs[bkL] + 0.12 + 2.4 * bkH * 0.5, bkZ + 0.55 * bkW * 0.5);
                dum.rotation.set(bkSeed > 0.9 ? 0.06 : 0, 0, 0);
                dum.scale.set(1, bkH, bkW);
                dum.updateMatrix();
                sideBookIM.setMatrixAt(bkI, dum.matrix);
                sideBookIM.setColorAt(bkI, bkC.setHex(bookPal[(bkI * 7) % bookPal.length]));
                bkI++; bkN++;
                bkZ += 0.55 * bkW + 0.03;
              }
            }
          }
        }
        sideBookIM.count = bkI;
        dum.scale.set(1, 1, 1);   /* IMPORTANT: reset shared scratch scale for later builders */
        sideBookIM.instanceMatrix.needsUpdate = true;
        if (sideBookIM.instanceColor) sideBookIM.instanceColor.needsUpdate = true;
        group.add(sideBookIM);

        /* --- grand bookcase back wall (open frame: back panel + uprights + top rail) --- */
        var bcM = mat(0x0c0818, accent, 0.07, 0.92, 0);
        var bc  = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 8, ROOM_H - 1, 0.25), bcM);
        bc.position.set(0, (ROOM_H - 1) * 0.5, -ROOM_D/2 + 0.65); group.add(bc);
        [-1, 1].forEach(function (bs) {
          var up = new THREE.Mesh(new THREE.BoxGeometry(0.4, ROOM_H - 1, 2.2), bcM);
          up.position.set(bs * (ROOM_W / 2 - 4.2), (ROOM_H - 1) * 0.5, -ROOM_D / 2 + 1.6); group.add(up);
        });
        var bcTop = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 8, 0.4, 2.2), bcM);
        bcTop.position.set(0, ROOM_H - 1.2, -ROOM_D / 2 + 1.6); group.add(bcTop);

        /* bookcase shelf dividers (horizontal, instanced) */
        var bcShGeo = new THREE.BoxGeometry(ROOM_W - 10, 0.28, 2.4);
        var bcShM   = mat(0x1a1030, accent, 0.10, 0.80, 0.05);
        glow(bcShM, 0.08, 1.2, 0.06);
        var bcShIM  = new THREE.InstancedMesh(bcShGeo, bcShM, 7);
        for (var bcs = 0; bcs < 7; bcs++) {
          dum.position.set(0, 2.5 + bcs * 2.8, -ROOM_D/2 + 1.6);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          bcShIM.setMatrixAt(bcs, dum.matrix);
        }
        bcShIM.instanceMatrix.needsUpdate = true;
        group.add(bcShIM);

        /* books lining the grand back bookcase (face +Z, one InstancedMesh) */
        var bbGeo = new THREE.BoxGeometry(0.55, 2.2, 1.3);   /* spineX · heightY · depthZ */
        var bbM   = mat(0xffffff, accent, 0.03, 0.94, 0.03);
        var BB_SH = 7, BB_CAP = 150;
        var bbShelfY = [2.5, 5.3, 8.1, 10.9, 13.7, 16.5, 19.3];
        var backBookIM = new THREE.InstancedMesh(bbGeo, bbM, BB_SH * BB_CAP);
        var bbI = 0, bbC = new THREE.Color();
        for (var bbS = 0; bbS < BB_SH; bbS++) {   /* shelves fix 2026-12-05: dense varied rows, no sparse slabs */
          var bbX = -32.5, bbN = 0;
          while (bbX < 32.5 && bbN < BB_CAP) {
            var bbSeed = Math.sin((bbS * 977 + bbN * 131) * 78.233) * 43758.5453; bbSeed -= Math.floor(bbSeed);
            var bbW = 0.35 + bbSeed * 0.55;   /* spine width scale 0.35..0.9 of 0.55 m */
            var bbMax = (bbS < BB_SH - 1 ? 2.52 : 1.5) / 2.2;   /* clear the divider above; top row clears the bookcase top */
            var bbH = Math.min(0.72 + bbSeed * 0.38, bbMax);
            if (bbSeed > 0.94) { bbX += 0.7; bbN++; continue; }   /* occasional breathing gap */
            dum.position.set(bbX + 0.55 * bbW * 0.5, bbShelfY[bbS] + 0.14 + 2.2 * bbH * 0.5, -ROOM_D / 2 + 1.7);   /* seated on the divider top, inside the frame */
            dum.rotation.set(0, 0, bbSeed > 0.88 ? 0.07 : 0);
            dum.scale.set(bbW, bbH, 1);
            dum.updateMatrix();
            backBookIM.setMatrixAt(bbI, dum.matrix);
            backBookIM.setColorAt(bbI, bbC.setHex(bookPal[(bbI * 3 + 4) % bookPal.length]));
            bbI++; bbN++;
            bbX += 0.55 * bbW + 0.03;
          }
        }
        backBookIM.count = bbI;
        dum.scale.set(1, 1, 1);
        backBookIM.instanceMatrix.needsUpdate = true;
        if (backBookIM.instanceColor) backBookIM.instanceColor.needsUpdate = true;
        group.add(backBookIM);

        /* stained-glass light on LEFT and RIGHT walls (visible over bookshelves) */
        var winCols = [0xff3366, 0xffaa00, 0xb98cff, 0x33ccff, 0x66ff66];
        for (var wc = 0; wc < 5; wc++) {
          var wML = new THREE.MeshBasicMaterial({
            color: winCols[wc], transparent: true, opacity: 0.22,
            depthWrite: false, blending: THREE.AdditiveBlending,
          });
          var wpL = new THREE.Mesh(new THREE.PlaneGeometry(7, 14), wML);
          wpL.rotation.y = Math.PI / 2;
          wpL.position.set(-ROOM_W/2 + 0.5, 13, -24 + wc * 12);
          group.add(wpL);
          var wpR = new THREE.Mesh(new THREE.PlaneGeometry(7, 14), wML.clone());
          wpR.rotation.y = -Math.PI / 2;
          wpR.position.set(ROOM_W/2 - 0.5, 13, -24 + wc * 12);
          group.add(wpR);
          /* coloured light shaft from each window */
          buildShaft(group, -ROOM_W/2 + 8, -24 + wc * 12, 0.15, 2.0, ROOM_H * 0.8, winCols[wc], 0.028);
        }

        /* --- reading desks (5, instanced) + parchments + desk lamps --- */
        var deskGeo = new THREE.BoxGeometry(8, 1, 4.5);
        var deskM   = mat(0x12100a, accent, 0.05, 0.82, 0.04);
        var deskIM  = new THREE.InstancedMesh(deskGeo, deskM, 5);
        for (var dk = 0; dk < 5; dk++) {
          dum.position.set(-16 + dk * 8, 1, 8); dum.rotation.set(0,0,0); dum.updateMatrix();
          deskIM.setMatrixAt(dk, dum.matrix);
        }
        deskIM.instanceMatrix.needsUpdate = true;
        group.add(deskIM);

        /* parchment scrolls on desks */
        var parchM = mat(0xf0e6c8, accent, 0.03, 1, 0);
        for (var pk = 0; pk < 5; pk++) {
          var pa = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.8), parchM.clone());
          pa.rotation.x = -Math.PI/2; pa.position.set(-16 + pk*8, 1.52, 8); group.add(pa);
        }

        /* desk lamps (pole + shade, 5) */
        var lampPoleM  = mat(0x1a1200, accent, 0.06, 0.60, 0.30);
        var lampShadeM = mat(0xffee88, 0xffee88, 0.40, 0.80, 0);
        glow(lampShadeM, 0.34, 0, 0.10);
        var lampPoleGeo  = new THREE.CylinderGeometry(0.08, 0.08, 2.5, 6);
        var lampShadeGeo = new THREE.ConeGeometry(0.7, 0.85, 8, 1, true);
        var lpIM = new THREE.InstancedMesh(lampPoleGeo,  lampPoleM,  5);
        var lsIM = new THREE.InstancedMesh(lampShadeGeo, lampShadeM, 5);
        for (var lk = 0; lk < 5; lk++) {
          dum.position.set(-16 + lk*8, 2.25, 7.0); dum.rotation.set(0,0,0); dum.updateMatrix();
          lpIM.setMatrixAt(lk, dum.matrix);
          dum.position.set(-16 + lk*8, 3.15, 7.0); dum.rotation.set(Math.PI, 0, 0); dum.updateMatrix();
          lsIM.setMatrixAt(lk, dum.matrix);
        }
        lpIM.instanceMatrix.needsUpdate = true; lsIM.instanceMatrix.needsUpdate = true;
        group.add(lpIM); group.add(lsIM);

        /* --- HERO: giant quill on pedestal at room center --- */
        var qPedM  = mat(0x1a1200, accent, 0.10, 0.50, 0.40);
        var qPed   = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.3, 1.2, 12), qPedM);
        qPed.position.set(0, 0.6, -4); group.add(qPed);
        var qPedCap = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.9, 0.3, 12), qPedM.clone());
        qPedCap.position.set(0, 1.35, -4); group.add(qPedCap);

        /* ink well at quill base */
        var inkM = mat(0x0a0618, accent, 0.16, 0.40, 0.50);
        glow(inkM, 0.14, 1.5, 0.08);
        var ink  = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.2, 1.5, 12), inkM);
        ink.position.set(0, 2.05, -4); group.add(ink);
        var inkSurfM = new THREE.MeshBasicMaterial({
          color: accent, transparent: true, opacity: 0.40, depthWrite: false
        });
        var inkSurf = new THREE.Mesh(new THREE.CircleGeometry(0.95, 14), inkSurfM);
        inkSurf.rotation.x = -Math.PI/2; inkSurf.position.set(0, 2.82, -4);
        inkSurf.renderOrder = 1; group.add(inkSurf);

        /* the quill shaft (16 units tall, leaning gracefully) */
        var qM  = mat(0xf0e8d0, accent, 0.06, 0.90, 0);
        var qsh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.34, 16, 7), qM);
        qsh.position.set(0, 11, -4); qsh.rotation.z = 0.18; group.add(qsh);
        /* quill vanes */
        var vaneM = mat(0xe8dfc0, accent, 0.05, 1, 0, true, 0.84);
        var vaneL = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 14), vaneM);
        vaneL.position.set(-2.0, 11, -4); vaneL.rotation.z = 0.18; group.add(vaneL);
        var vaneR = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 14), vaneM.clone());
        vaneR.position.set( 2.0, 11, -4); vaneR.rotation.z = 0.18; group.add(vaneR);
        /* quill glow halo at tip */
        var tipM = mat(accent, accent, 0.42, 0.30, 0.05);
        glow(tipM, 0.36, 2.5, 0.12);
        var tip  = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), tipM);
        tip.position.set(-1.48, 18.8, -4); group.add(tip);

        /* --- CHANDELIER at room ceiling center --- */
        var chanM  = mat(0x1a1200, accent, 0.16, 0.35, 0.70);
        glow(chanM, 0.14, 0.8, 0.10);
        var chanRing = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.28, 8, 28), chanM);
        chanRing.position.set(0, ROOM_H - 1.6, 0); chanRing.rotation.x = Math.PI/2;
        group.add(chanRing);
        var candGeo = new THREE.CylinderGeometry(0.13, 0.16, 1.2, 6);
        var candM   = mat(0xfff8e0, 0xffee66, 0.42, 0.90, 0);
        glow(candM, 0.36, 0, 0.10);
        var candIM  = new THREE.InstancedMesh(candGeo, candM, 12);
        for (var ci = 0; ci < 12; ci++) {
          var ca = ci * Math.PI * 2 / 12;
          dum.position.set(Math.sin(ca)*4.5, ROOM_H - 2.2, Math.cos(ca)*4.5);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          candIM.setMatrixAt(ci, dum.matrix);
        }
        candIM.instanceMatrix.needsUpdate = true;
        group.add(candIM);

        /* --- floating pages (8, animated) --- */
        var pageCols = [0xf8f0e0, 0xf4ecd8, 0xf0e4d0, 0xeadcc8,
                        0xe8d8c0, 0xf0eae0, 0xece4d4, 0xe4dcc8];
        var pageOffX = [-22, -15, -8,  0,  8, 14, 20, 26];
        var pageOffY = [  6,  9, 13,  7, 11,  5, 14,  8];
        var pageOffZ = [-16, -8,  2,-14, 18, -4, 10, -20];
        for (var fp = 0; fp < 8; fp++) {
          var pgM  = mat(pageCols[fp], accent, 0.04, 1, 0, true, 0.84);
          var pg   = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 4.5), pgM);
          pg.position.set(pageOffX[fp], pageOffY[fp], pageOffZ[fp]);
          pg.rotation.set((fp%3-1)*0.28, (fp%5-2)*0.40, (fp%3-1)*0.22);
          group.add(pg);
          group.userData.animObjs.push({
            mesh: pg, axis: 'y', speed: (fp % 2 === 0 ? 1 : -1) * 0.14
          });
        }

        /* --- KNOWLEDGE ORRERY / living index (rotating armillary above the reading floor).
               This is the library's second hero: a glowing catalogue-core wrapped in three
               tilted rings, ringed by six orbiting tomes — "the index that reads itself". --- */
        var koPivot = new THREE.Group();
        koPivot.position.set(0, 13.5, -22);
        var koM   = mat(accent, accent, 0.30, 0.35, 0.55, true, 0.82);
        glow(koM, 0.24, 0.6, 0.12);
        var koCore = new THREE.Mesh(new THREE.SphereGeometry(1.7, 18, 14), koM.clone());
        koPivot.add(koCore);
        var koRingDefs = [
          [4.4, Math.PI / 2, 0],
          [4.4, Math.PI / 3, Math.PI / 4],
          [5.4, Math.PI / 5, -Math.PI / 6],
        ];
        for (var koR = 0; koR < 3; koR++) {
          var koRing = new THREE.Mesh(
            new THREE.TorusGeometry(koRingDefs[koR][0], 0.12, 8, 48), koM.clone());
          koRing.rotation.set(koRingDefs[koR][1], koRingDefs[koR][2], 0);
          koPivot.add(koRing);
        }
        group.add(koPivot);
        group.userData.animObjs.push({ mesh: koPivot, axis: 'y', speed: 0.18 });
        group.userData.animObjs.push({ mesh: koCore, axis: 'y', speed: 0.50 });
        /* six mini-tomes orbiting the index (own counter-rotating pivot) */
        var tomePiv = new THREE.Group();
        tomePiv.position.set(0, 13.5, -22);
        var tomeM = mat(0x2a1840, accent, 0.10, 0.85, 0.05);
        for (var tmk = 0; tmk < 6; tmk++) {
          var tmA  = tmk * Math.PI / 3;
          var tome = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 0.42), tomeM.clone());
          tome.position.set(Math.sin(tmA) * 6.6, (tmk % 3 - 1) * 1.4, Math.cos(tmA) * 6.6);
          tome.rotation.y = tmA;
          tomePiv.add(tome);
        }
        group.add(tomePiv);
        group.userData.animObjs.push({ mesh: tomePiv, axis: 'y', speed: -0.22 });

        /* --- CARD CATALOG / index cabinet (reading-floor left, small drawers) --- */
        var ccM  = mat(0x140e26, accent, 0.06, 0.85, 0.05);
        var ccBody = new THREE.Mesh(new THREE.BoxGeometry(7, 4.5, 3), ccM);
        ccBody.position.set(-20, 2.25, 20); group.add(ccBody);
        var ccDrwGeo = new THREE.BoxGeometry(1.5, 0.9, 0.2);
        var ccDrwM   = mat(0x241640, accent, 0.14, 0.7, 0.1);
        glow(ccDrwM, 0.10, 1.4, 0.06);
        var ccDrwIM  = new THREE.InstancedMesh(ccDrwGeo, ccDrwM, 16);
        var ccI = 0;
        for (var ccr = 0; ccr < 4; ccr++) {
          for (var ccc = 0; ccc < 4; ccc++) {
            dum.position.set(-20 - 2.4 + ccc * 1.6, 3.6 - ccr * 1.0, 21.55);
            dum.rotation.set(0, 0, 0); dum.updateMatrix();
            ccDrwIM.setMatrixAt(ccI++, dum.matrix);
          }
        }
        ccDrwIM.instanceMatrix.needsUpdate = true;
        group.add(ccDrwIM);

        /* TOOLS — QUILL's writing/communication skills (reading-floor front) */
        buildToolRow(group, accent, ['DRAFT', 'EDIT', 'SUMMARIZE', 'TRANSLATE', 'OUTLINE'], 28, 0);

        /* warm candlelight motes */
        group.userData.motes = buildMotes(group, 0xffc060, 55, false);

        buildNameLabel(group, 'QUILL', accent);
      },

      /* ── CASTLE — Darkrealm Keep hall + throne + crypt (2026-11-28 castle upgrade) ──
         Entry hall with guard posts, the empty throne seat of the keep at the back (Villain #1's
         seat — chamber only, no villain model exists), and a sunken crypt vault reached by stairs
         through a floor opening on the east side. The crypt floor comes from a __groundHooks entry
         (same host pattern as the bazaar/levels), so the player walks down and back up.
         Pass 20 (2026-11-28): lighting + detail — brazier PointLights at the flames, violet
         ambient lift, banners, runner, pillar/dais trim, crypt door/chest/altar detail.
         Depth rebuild (same pass): procedural ashlar stone + banner/rune textures, carved-relief
         pillar shafts with capitals/bases, wall torches with light falloff, sprite-stacked
         flames, chandelier, dressed benches/altar/door/chests, stair stringers + handrail.
         Crypt hook, chest gadget tags and the empty throne are unchanged. */
      castleKeep: function (group, accent) {
        group.userData.animObjs = [];
        function box(w, h, d, m, x, y, z, ry) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); if (ry) b.rotation.y = ry; group.add(b); return b; }
        /* Pass 20 depth rebuild: procedural ashlar stone, banner cloth and rune textures (canvas,
           original art), the shared carved-relief map on pillar shafts, sprite-stacked flames. */
        function canvasTex(w, h, draw, rx, ry) {
          try {
            var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
            draw(cv.getContext('2d'), w, h);
            var tx = new THREE.CanvasTexture(cv);
            tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(rx || 1, ry || 1);
            if (THREE.SRGBColorSpace) tx.colorSpace = THREE.SRGBColorSpace;
            tx.anisotropy = 4;
            return tx;
          } catch (e) { return null; }
        }
        var stoneTex = canvasTex(256, 256, function (g, w, h) {
          g.fillStyle = '#5a5570'; g.fillRect(0, 0, w, h);
          var rows = 6, bh = h / rows;
          for (var r = 0; r < rows; r++) {
            var off = (r % 2) * 42;
            for (var bx = -1; bx < 4; bx++) {
              var x = bx * 84 + off, v = 118 + ((r * 37 + bx * 53) % 46);
              g.fillStyle = 'rgb(' + v + ',' + (v - 4) + ',' + (v + 18) + ')';
              g.fillRect(x + 2, r * bh + 2, 80, bh - 4);
              g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 2, r * bh + 2, 80, 3);
              g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x + 2, (r + 1) * bh - 5, 80, 3);
            }
          }
          g.strokeStyle = 'rgba(20,16,34,0.55)'; g.lineWidth = 1;
          for (var c = 0; c < 7; c++) { g.beginPath(); var cx = (c * 71) % w, cy = (c * 43) % h; g.moveTo(cx, cy); g.lineTo(cx + 12, cy + 22); g.lineTo(cx + 5, cy + 40); g.stroke(); }
          for (var s = 0; s < 260; s++) { g.fillStyle = 'rgba(' + (s % 2 ? '255,255,255' : '0,0,0') + ',0.05)'; g.fillRect((s * 97) % w, (s * 57) % h, 2, 2); }
        }, 2, 2);
        function stoneMat(color, ei) {
          var m = mat(color, accent, ei, 0.92, 0.05);
          if (stoneTex) { m.map = stoneTex; m.bumpMap = stoneTex; m.bumpScale = 0.35; }
          return m;
        }
        var stone = stoneMat(0x6a6288, 0.10);
        var stoneL = stoneMat(0x7d74a0, 0.12);
        var stoneTrim = stoneMat(0x8f84b4, 0.14);
        var gold = mat(0xc9a227, 0xc9a227, 0.25, 0.45, 0.65);
        var tealGlow = mat(0x2affd0, 0x2affd0, 0.5, 0.4, 0.1, true, 0.85); glow(tealGlow, 0.3, 0, 0.1);
        var flameCore = mat(0xffc060, 0xffa030, 0.5, 0.4, 0.1, true, 0.9); glow(flameCore, 0.35, 1.3, 0.12);
        var reliefTex = null;
        try { var _tl = new THREE.TextureLoader(); reliefTex = _tl.load('/assets/pillar-relief.jpg', undefined, undefined, function () {}); reliefTex.wrapS = reliefTex.wrapT = THREE.RepeatWrapping; reliefTex.repeat.set(2, 4); reliefTex.anisotropy = 4; if (THREE.SRGBColorSpace) reliefTex.colorSpace = THREE.SRGBColorSpace; } catch (e) { reliefTex = null; }
        var shaftMat = mat(0x8a80ac, accent, 0.12, 0.88, 0.06); if (reliefTex) { shaftMat.map = reliefTex; shaftMat.bumpMap = reliefTex; shaftMat.bumpScale = 0.8; }
        var bannerTex = canvasTex(256, 512, function (g, w, h) {
          g.fillStyle = '#0e4a3c'; g.fillRect(0, 0, w, h);
          for (var f = 0; f < 8; f++) { var grd = g.createLinearGradient(f * w / 8, 0, (f + 1) * w / 8, 0); grd.addColorStop(0, 'rgba(0,0,0,0.28)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.07)'); grd.addColorStop(1, 'rgba(0,0,0,0.28)'); g.fillStyle = grd; g.fillRect(f * w / 8, 0, w / 8, h); }
          g.strokeStyle = '#c9a227'; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
          g.lineWidth = 3; g.strokeRect(34, 34, w - 68, h - 68);
          g.fillStyle = '#2affd0'; g.beginPath(); g.moveTo(w / 2, h * 0.30); g.lineTo(w * 0.68, h * 0.44); g.lineTo(w / 2, h * 0.58); g.lineTo(w * 0.32, h * 0.44); g.closePath(); g.fill();
          g.fillStyle = '#0e4a3c'; g.beginPath(); g.moveTo(w / 2, h * 0.37); g.lineTo(w * 0.59, h * 0.44); g.lineTo(w / 2, h * 0.51); g.lineTo(w * 0.41, h * 0.44); g.closePath(); g.fill();
          g.fillStyle = '#c9a227'; for (var i = 0; i < 9; i++) g.fillRect(24 + i * (w - 48) / 8 - 3, h - 26, 6, 18);
        }, 1, 1);
        var bannerMat = mat(0xffffff, 0x0a2f28, 0.3, 0.92, 0.02); bannerMat.side = THREE.DoubleSide; if (bannerTex) bannerMat.map = bannerTex;
        var runeTex = canvasTex(256, 256, function (g, w, h) {
          g.fillStyle = '#241f3d'; g.fillRect(0, 0, w, h);
          g.strokeStyle = '#2affd0'; g.lineWidth = 5; g.strokeRect(12, 12, w - 24, h - 24);
          g.lineWidth = 4;
          for (var r = 0; r < 5; r++) for (var c = 0; c < 4; c++) { var x = 44 + c * 56, y = 44 + r * 44; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18, y + 12); g.lineTo(x, y + 26); if ((r + c) % 2) { g.moveTo(x + 18, y); g.lineTo(x, y + 12); } g.stroke(); }
          g.fillStyle = '#c9a227'; g.beginPath(); g.moveTo(w / 2, 86); g.lineTo(w / 2 + 26, 112); g.lineTo(w / 2, 138); g.lineTo(w / 2 - 26, 112); g.closePath(); g.fill();
        }, 1, 1);
        var runeMat = mat(0xffffff, 0x2affd0, 0.18, 0.85, 0.05); if (runeTex) runeMat.map = runeTex;
        var haloTex = canvasTex(128, 128, function (g, w, h) { var grd = g.createRadialGradient(64, 64, 2, 64, 64, 62); grd.addColorStop(0, 'rgba(255,255,255,0.85)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.28)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = grd; g.fillRect(0, 0, w, h); }, 1, 1);
        var runnerMat = mat(0x2a1450, accent, 0.12, 0.95, 0.02);
        var inlayM = mat(accent, accent, 0.22, 0.8, 0.1, true, 0.55); glow(inlayM, 0.16, 0.4, 0.06);
        function flameStack(x, y, z, s) {
          /* sprite-stacked flame: stone-thin slices shrinking + rotating as they rise, warm core low */
          for (var i = 0; i < 6; i++) {
            var f = i / 5, sz = (1.5 - f * 1.05) * s;
            var sl = new THREE.Mesh(new THREE.BoxGeometry(sz, 0.16 * s, sz), i < 2 ? flameCore : tealGlow);
            sl.rotation.y = i * 0.5;
            sl.position.set(x + Math.sin(i * 1.7) * 0.08 * s, y + i * 0.34 * s, z + Math.cos(i * 1.3) * 0.08 * s);
            sl.renderOrder = 3; group.add(sl);
          }
          var tip = new THREE.Mesh(new THREE.ConeGeometry(0.32 * s, 1.1 * s, 8), tealGlow); tip.position.set(x, y + 2.15 * s, z); group.add(tip);
          if (haloTex) { var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: 0x7dffdf, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.set(5.5 * s, 5.5 * s, 1); halo.position.set(x, y + 1.1 * s, z); group.add(halo); }
        }
        function reliefDiamond(x, y, z, s, m, ry) {
          for (var i = 0; i < 3; i++) {
            var d = new THREE.Mesh(new THREE.BoxGeometry(s * (1 - i * 0.28), s * (1 - i * 0.28), 0.16), i === 2 ? gold : m);
            d.rotation.order = 'YXZ'; d.rotation.y = ry || 0; d.rotation.z = Math.PI / 4;
            d.position.set(x + Math.sin(ry || 0) * i * 0.12, y, z + Math.cos(ry || 0) * i * 0.12); group.add(d);
          }
        }
        /* Pass 20 lighting: a low violet lift (gallery-room precedent: ambient + hemisphere)
           so the Darkrealm stone reads in the dark theme, plus a real PointLight at every
           brazier flame — the flames were emissive cones with no light of their own. */
        group.add(new THREE.HemisphereLight(0xb9a8ff, 0x140a20, 0.4));
        group.add(new THREE.AmbientLight(0x6a5f9e, 0.26));
        function brazier(x, y, z, s, inten, dist) {
          s = s || 1;
          var bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.15 * s, 0.55 * s, 0.7 * s, 10), stone); bowl.position.set(x, y, z); group.add(bowl);
          var rim = new THREE.Mesh(new THREE.TorusGeometry(1.12 * s, 0.13 * s, 8, 18), gold); rim.rotation.x = Math.PI / 2; rim.position.set(x, y + 0.38 * s, z); group.add(rim);
          for (var lg = 0; lg < 3; lg++) { var la = lg / 3 * Math.PI * 2; var leg = box(0.2 * s, 0.9 * s, 0.2 * s, gold, x + Math.cos(la) * 0.55 * s, y - 0.55 * s, z + Math.sin(la) * 0.55 * s); leg.rotation.z = Math.cos(la) * 0.35; leg.rotation.x = -Math.sin(la) * 0.35; }
          flameStack(x, y + 0.55 * s, z, s);
          var li = new THREE.PointLight(0xffb35c, inten || 26, dist || 48, 1.6); li.position.set(x, y + 2.0 * s, z); group.add(li);
          return li;
        }
        function torch(x, y, z, ry, inten) {
          var nx = Math.sin(ry), nz = Math.cos(ry);
          box(0.7, 2.2, 0.25, stoneTrim, x, y, z, ry);
          reliefDiamond(x + nx * 0.16, y - 0.4, z + nz * 0.16, 0.55, stoneL, ry);
          box(0.22, 0.22, 1.5, gold, x + nx * 0.7, y + 0.55, z + nz * 0.7, ry);
          var cup = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.28, 0.6, 8), gold); cup.position.set(x + nx * 1.35, y + 0.85, z + nz * 1.35); group.add(cup);
          flameStack(x + nx * 1.35, y + 1.15, z + nz * 1.35, 0.85);
          var li = new THREE.PointLight(0xffb35c, inten || 15, 34, 1.7); li.position.set(x + nx * 1.6, y + 2.0, z + nz * 1.6); group.add(li);
          return li;
        }
        function pillar(x, z) {
          box(4.2, 0.7, 4.2, stone, x, 0.35, z); box(3.6, 0.6, 3.6, stoneL, x, 1.0, z);
          var base = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.1, 0.7, 12), stoneTrim); base.position.set(x, 1.65, z); group.add(base);
          var shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.45, 14.6, 12), shaftMat); shaft.position.set(x, 9.3, z); group.add(shaft);
          for (var f = 0; f < 8; f++) { var fa = f / 8 * Math.PI * 2; box(0.28, 14.6, 0.28, stoneTrim, x + Math.cos(fa) * 1.38, 9.3, z + Math.sin(fa) * 1.38); }
          var neck = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.22, 8, 16), gold); neck.rotation.x = Math.PI / 2; neck.position.set(x, 16.75, z); group.add(neck);
          var cap = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.3, 1.3, 12), stoneTrim); cap.position.set(x, 17.5, z); group.add(cap);
          box(3.8, 0.55, 3.8, stoneL, x, 18.4, z);
          [[-1.55, -1.55], [1.55, -1.55], [-1.55, 1.55], [1.55, 1.55]].forEach(function (v) { var vol = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), gold); vol.position.set(x + v[0], 17.9, z + v[1]); group.add(vol); });
          box(0.18, 12, 0.7, tealGlow, x - Math.sign(x) * 1.55, 9.3, z);
        }
        function banner(x, y, z, w, h, ry) {
          ry = ry || 0;
          var geo = new THREE.PlaneGeometry(w, h, 10, 14);
          var pa = geo.attributes.position;
          for (var i = 0; i < pa.count; i++) { var vx = pa.getX(i), vy = pa.getY(i); var depth = 0.5 - vy / h; pa.setZ(i, Math.sin((vx / w + 0.5) * Math.PI * 5) * 0.16 * (0.35 + depth)); }
          geo.computeVertexNormals();
          var bn = new THREE.Mesh(geo, bannerMat); bn.position.set(x, y, z); bn.rotation.y = ry; group.add(bn);
          var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, w + 1.0, 8), gold); rod.rotation.order = 'YXZ'; rod.rotation.y = ry; rod.rotation.z = Math.PI / 2; rod.position.set(x, y + h / 2 + 0.18, z); group.add(rod);
          [-1, 1].forEach(function (sd) { var fin = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), gold); fin.position.set(x + Math.cos(ry) * sd * (w / 2 + 0.5), y + h / 2 + 0.18, z - Math.sin(ry) * sd * (w / 2 + 0.5)); group.add(fin); });
          box(w, 0.3, 0.1, gold, x, y - h / 2 + 0.15, z, ry);
        }
        /* entry hall: full pillars (plinth, fluted relief shaft, capital) + entablature beams */
        [-20, 20].forEach(function (px) { [-18, 2, 22].forEach(function (pz) { pillar(px, pz); }); });
        [-20, 20].forEach(function (px) { box(2.4, 1.0, 46, stone, px, 19.2, 2); box(2.6, 0.25, 46, gold, px, 18.65, 2); });
        [-18, 2, 22].forEach(function (pz) { box(42, 0.9, 2.0, stoneTrim, 0, 19.6, pz); });
        box(30, 0.3, 30, stone, 0, 21.8, 3); box(31, 0.18, 0.4, gold, 0, 21.6, -12); box(31, 0.18, 0.4, gold, 0, 21.6, 18);   /* ceiling panel */
        /* wall stonework: wainscot, panel frames, relief diamonds — no bare wall planes */
        [-1, 1].forEach(function (sd) {
          box(0.4, 4.4, 78, stoneL, sd * 39.7, 2.2, 0); box(0.5, 0.35, 78, gold, sd * 39.7, 4.55, 0);
          [-30, -18, -6, 6, 18, 30].forEach(function (pz) { box(0.3, 7, 4.6, stone, sd * 39.75, 8.6, pz); box(0.34, 0.3, 4.9, gold, sd * 39.75, 12.2, pz); box(0.34, 0.3, 4.9, gold, sd * 39.75, 5.0, pz); });
          [-24, -12, 0, 12, 24].forEach(function (pz) { reliefDiamond(sd * 39.8, 15.5, pz, 1.5, stoneTrim, sd < 0 ? Math.PI / 2 : -Math.PI / 2); });
          torch(sd * 39.55, 9, -12, sd < 0 ? Math.PI / 2 : -Math.PI / 2, 15);
          torch(sd * 39.55, 9, 12, sd < 0 ? Math.PI / 2 : -Math.PI / 2, 15);
        });
        box(78, 4.4, 0.4, stoneL, 0, 2.2, -39.7); box(78, 0.35, 0.5, gold, 0, 4.55, -39.7);
        box(34, 15, 0.4, stone, 0, 10.5, -39.65); box(35, 0.4, 0.3, gold, 0, 18.2, -39.5); box(35, 0.4, 0.3, gold, 0, 2.9, -39.5);   /* throne backdrop panel */
        [-26, 26].forEach(function (tx) { torch(tx, 10, -39.55, 0, 15); });
        /* entry (+z) wall stonework: same wainscot/panel/relief language as the side walls,
           split around the exit portal (jambs x±2.75, header top y9.06) so the opening,
           portal fill and EXIT label stay clear; no new lights (lane5 refill-11) */
        [-1, 1].forEach(function (sd) { box(35.4, 4.4, 0.4, stoneL, sd * 21.3, 2.2, 39.7); box(35.4, 0.35, 0.5, gold, sd * 21.3, 4.55, 39.7); });
        [-31.5, -19.5, -7.5, 7.5, 19.5, 31.5].forEach(function (px) { box(4.6, 7, 0.3, stone, px, 8.6, 39.75); box(4.9, 0.3, 0.34, gold, px, 12.2, 39.75); box(4.9, 0.3, 0.34, gold, px, 5.0, 39.75); });
        [-25.5, -13.5, 0, 13.5, 25.5].forEach(function (px) { reliefDiamond(px, 15.5, 39.8, 1.5, stoneTrim, Math.PI); });
        /* chandelier ring over the runner */
        (function () {
          var ring = new THREE.Mesh(new THREE.TorusGeometry(6, 0.35, 8, 32), gold); ring.rotation.x = Math.PI / 2; ring.position.set(0, 16.8, 3); group.add(ring);
          for (var ci = 0; ci < 8; ci++) { var ca = ci / 8 * Math.PI * 2, cx = Math.cos(ca) * 6, cz = 3 + Math.sin(ca) * 6; var cd = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.8, 6), stoneTrim); cd.position.set(cx, 17.4, cz); group.add(cd); flameStack(cx, 17.85, cz, 0.4); }
          [[-4, -4], [4, -4], [-4, 4], [4, 4]].forEach(function (v) { var ch = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.2, 5), gold); ch.position.set(v[0] * 0.7, 19.4, 3 + v[1] * 0.7); ch.rotation.z = v[0] * 0.06; ch.rotation.x = -v[1] * 0.06; group.add(ch); });
          var cl = new THREE.PointLight(0xffd9a0, 26, 58, 1.6); cl.position.set(0, 17.6, 3); group.add(cl);
        })();
        [-9, 9].forEach(function (gx) {
          box(2.4, 5.5, 2.4, stoneL, gx, 2.75, 16);                                   /* guard post plinth */
          reliefDiamond(gx, 2.8, 17.25, 1.2, stoneTrim, 0);
          box(2.8, 0.4, 2.8, gold, gx, 5.6, 16);
          brazier(gx, 6.1, 16, 1.1, 30, 52);
          box(0.5, 7, 0.5, gold, gx, 3.5, 20.5);                                      /* spear standard */
          var spear = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.0, 8), gold); spear.position.set(gx, 7.5, 20.5); group.add(spear);
          box(2.8, 0.2, 0.2, gold, gx, 6.2, 20.5);
          banner(gx, 4.4, 20.9, 2.6, 3.2, 0);
        });
        [-13, 13].forEach(function (gx) { box(1.6, 3.2, 1.6, stone, gx, 1.6, 2); reliefDiamond(gx - Math.sign(gx) * 0.85, 1.8, 2, 0.9, stoneTrim, gx < 0 ? Math.PI / 2 : -Math.PI / 2); brazier(gx, 3.6, 2, 1, 26, 48); });   /* mid-hall braziers */
        /* carpet runner spawn → dais + floor medallion inlay */
        var runner = new THREE.Mesh(new THREE.PlaneGeometry(7, 56), runnerMat); runner.rotation.x = -Math.PI / 2; runner.position.set(0, 0.06, 3); runner.renderOrder = 1; group.add(runner);
        [-3.3, 3.3].forEach(function (rx) { box(0.35, 0.07, 56, gold, rx, 0.07, 3); });
        [-22, -12, -2, 8, 18, 28].forEach(function (rz) { box(7, 0.07, 0.4, stoneTrim, 0, 0.07, rz); });
        [9, 13].forEach(function (rr) { var ring = new THREE.Mesh(new THREE.RingGeometry(rr - 0.5, rr, 48), inlayM); ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.05, 3); ring.renderOrder = 1; group.add(ring); });
        /* wall banners: back wall flanking the throne label, side walls clear of the left-wall art (z 0) */
        [-16, 16].forEach(function (bx) { banner(bx, 10, -39.4, 5, 12, 0); });
        [-14, 16].forEach(function (bz) { banner(-39.4, 10.5, bz, 5, 11, Math.PI / 2); banner(39.4, 10.5, bz, 5, 11, -Math.PI / 2); });
        /* throne dais at the back — the empty seat of the keep */
        box(30, 1.2, 12, stoneL, 0, 0.6, -32); box(22, 1.2, 9, stone, 0, 1.8, -33); box(14, 1.2, 6.5, stoneL, 0, 3.0, -34);
        box(30, 0.28, 0.28, gold, 0, 1.06, -25.9); box(22, 0.28, 0.28, gold, 0, 2.26, -28.4); box(14, 0.28, 0.28, gold, 0, 3.46, -30.65);   /* step-edge trim */
        box(5.5, 2.2, 5, stone, 0, 4.7, -35); box(5.5, 8.5, 1.2, stone, 0, 8.2, -37.2); box(6.5, 0.7, 1.6, gold, 0, 12.7, -37.2);
        box(4.6, 0.35, 4.2, runnerMat, 0, 5.95, -35);                                 /* seat cushion */
        box(3.6, 5.5, 0.25, stoneTrim, 0, 8.6, -36.55);                               /* back inset panel */
        var backGem = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), tealGlow); backGem.rotation.z = Math.PI / 4; backGem.position.set(0, 9.6, -36.35); group.add(backGem);
        [-2.9, 2.9].forEach(function (ax) { box(0.5, 2.6, 0.5, stone, ax, 4.9, -33.4); box(0.7, 0.5, 4.2, gold, ax, 6.3, -35); });   /* armrests */
        [-4.2, 4.2].forEach(function (tx) { box(1.1, 9, 1.1, gold, tx, 8.1, -37.2); var fin = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), gold); fin.position.set(tx, 13.1, -37.2); group.add(fin); });
        var throneGlowM = tealGlow.clone(); throneGlowM.opacity = 0.45;
        var throneGlow = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), throneGlowM); throneGlow.position.set(0, 7, -38.05); group.add(throneGlow);
        /* dais carpet treads + front reliefs + throne arch, spire and studs */
        box(5, 0.1, 3.4, runnerMat, 0, 1.26, -27.5); box(5, 0.1, 2.6, runnerMat, 0, 2.46, -29.6); box(5, 0.1, 2.2, runnerMat, 0, 3.66, -31.6);
        [-12, -6, 0, 6, 12].forEach(function (rx) { reliefDiamond(rx, 0.6, -25.85, 1.1, stoneTrim, 0); });
        [-1, 1].forEach(function (sd) { var arch = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.6, 0.8), gold); arch.position.set(sd * 2.1, 14.0, -37.2); arch.rotation.z = -sd * 0.588; group.add(arch); });
        var spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.2, 8), gold); spire.position.set(0, 16.0, -37.2); group.add(spire);
        var spireGem = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), tealGlow); spireGem.position.set(0, 16.75, -37.2); group.add(spireGem);
        [-1.7, 1.7].forEach(function (sx) { [6.2, 7.5, 8.8, 10.1, 11.4].forEach(function (sy) { box(0.22, 0.22, 0.14, gold, sx, sy, -36.35); }); });
        box(3.4, 4.6, 0.18, mat(0x4a2a7a, accent, 0.12, 0.95, 0.02), 0, 8.4, -36.42);   /* back cushion panel */
        box(3.7, 0.22, 0.2, gold, 0, 10.8, -36.4); box(3.7, 0.22, 0.2, gold, 0, 6.0, -36.4); box(0.22, 4.9, 0.2, gold, -1.82, 8.4, -36.4); box(0.22, 4.9, 0.2, gold, 1.82, 8.4, -36.4);   /* cushion frame */
        box(4.8, 0.3, 0.2, gold, 0, 5.6, -32.45);                                     /* seat front trim */
        [-7.5, 7.5].forEach(function (gx) { box(1.6, 3.2, 1.6, stone, gx, 1.6, -24); brazier(gx, 3.6, -24, 1, 28, 50); });   /* dais braziers */
        /* council benches facing the throne */
        [-11, 11].forEach(function (bx) {
          box(3, 1.6, 16, stone, bx, 0.8, -18); box(3.4, 0.5, 16.4, gold, bx, 1.85, -18);
          box(0.5, 2.6, 16, stoneL, bx + Math.sign(bx) * 1.55, 2.6, -18); box(0.6, 0.3, 16.2, gold, bx + Math.sign(bx) * 1.55, 4.0, -18);   /* backrest + rail */
          box(3.6, 2.2, 0.6, stoneTrim, bx, 1.1, -26.2); box(3.6, 2.2, 0.6, stoneTrim, bx, 1.1, -9.8);                                       /* end caps */
          [-23, -18, -13].forEach(function (cz) { box(2.6, 0.35, 4.6, runnerMat, bx, 2.25, cz); reliefDiamond(bx + Math.sign(bx) * 1.85, 2.6, cz, 1.0, stoneTrim, bx < 0 ? -Math.PI / 2 : Math.PI / 2); });
          [-26.2, -9.8].forEach(function (fz) { var bf = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), gold); bf.position.set(bx + Math.sign(bx) * 1.55, 4.35, fz); group.add(bf); });
        });
        /* ── crypt: floor opening (east), stairs down to a vault floor at y=-16 ── */
        var fl0 = group.children[0]; if (fl0) fl0.visible = false;                    /* shell floor → replaced with holed slabs */
        var fm = fl0 ? fl0.material : stone;
        function slab(w, d, x, z) { var s = new THREE.Mesh(new THREE.PlaneGeometry(w, d), fm); s.rotation.x = -Math.PI / 2; s.position.set(x, 0, z); group.add(s); }
        slab(13, 80, -9.5, 0); slab(13, 80, 9.5, 0); slab(6, 32, 0, -24); slab(6, 32, 0, 24);   /* centre slabs around the shortcut-stair hole x[-3,3] z[-8,8] (secret-doors lane) */
        slab(24, 14, 28, 33); slab(17, 34, 24.5, 9); slab(1, 34, 39.5, 9); slab(24, 2, 28, -39);   /* east slabs: crypt hole + service-corridor stair hole x[33,39] z[-8,26] (castle-deep lane) */
        slab(24, 14, -28, 33); slab(17, 34, -24.5, 9); slab(1, 34, -39.5, 9); slab(24, 2, -28, -39);   /* west slabs: ossuary hole + sand-sluice stair hole x[-39,-33] z[-8,26] (castle-deep lane) */
        box(8.8, 16, 0.8, stone, 20.4, -8, -38.4); box(8.8, 16, 0.8, stone, 35.6, -8, -38.4); box(6.4, 9, 0.8, stone, 28, -3.5, -38.4);   /* south crypt wall split around the boss-vault secret-door opening x[24.8,31.2] y[-16,-7] */
        box(24, 16, 0.8, stone, 28, -8, -7.6); box(0.8, 16, 30, stone, 39.6, -8, -23);
        box(24, 0.8, 30, stoneL, 28, -16.4, -23);                                     /* vault floor */
        for (var si = 0; si < 10; si++) { box(2, 0.8, 12, si % 2 ? stone : stoneL, 17 + si * 1.05, -1.2 - si * 1.6, -23); box(0.28, 0.18, 12, tealGlow, 17 + si * 1.05 - 0.88, -0.78 - si * 1.6, -23); box(0.14, 0.5, 12, tealGlow, 17 + si * 1.05 - 1.02, -1.2 - si * 1.6, -23); }   /* stair flight + tread/riser glow */
        box(1, 16, 18, stone, 16.4, -8, -31); box(1, 16, 8, stone, 16.4, -8, -20); box(1, 8, 10, stone, 16.4, -4, -11);  /* stairwell cheeks; south cheek split so the under-hall tunnel mouth (z[-16,-8], y[-16,-8]) opens under its lintel */
        [-29.3, -16.7].forEach(function (sz) { var str = new THREE.Mesh(new THREE.BoxGeometry(19.5, 0.5, 0.4), stoneTrim); str.position.set(21.25, -8.6, sz); str.rotation.z = -0.99; group.add(str); });   /* stringers */
        var rail2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 19.1, 8), gold); rail2.rotation.z = 0.581; rail2.position.set(21.25, -5.2, -17.4); group.add(rail2);   /* handrail */
        [[18, -1.65], [21.25, -6.6], [24.5, -11.55]].forEach(function (pp) { var post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 6), gold); post.position.set(pp[0], pp[1], -17.4); group.add(post); });
        /* crypt pit rim trim (west segments leave the stair band z[-29,-17] open) */
        box(24.6, 0.35, 0.7, stoneTrim, 28, 0.12, -38.2); box(24.6, 0.35, 0.7, stoneTrim, 28, 0.12, -7.8); box(0.7, 0.35, 30.6, stoneTrim, 40.2, 0.12, -23);
        box(0.7, 0.35, 8.6, stoneTrim, 15.8, 0.12, -33.7); box(0.7, 0.35, 8.6, stoneTrim, 15.8, 0.12, -12.3);
        box(24.6, 0.14, 0.25, gold, 28, 0.34, -38.2); box(24.6, 0.14, 0.25, gold, 28, 0.34, -7.8);
        /* vault dressing: altar, braziers, loot chests (existing gadget ids only — visual tags, no economy wiring) */
        box(9, 0.6, 4.4, stone, 28, -15.7, -35); box(8, 0.6, 3.8, stoneL, 28, -15.1, -35);   /* altar stepped base */
        box(7, 1.6, 3, stoneL, 28, -15.2, -35); box(7.6, 0.5, 3.4, gold, 28, -14.2, -35);   /* lowered altar profile (top -13.95) so the sealed boss slab reads over it from the crypt floor (lane5 refill-4) */
        box(5, 0.3, 0.15, tealGlow, 28, -14.2, -33.22);                               /* altar rune strip (on the gold cap front) */
        reliefDiamond(28, -15.1, -33.02, 0.55, stoneTrim, 0);
        function candelabrum(cx3, cz3) {
          var st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.3, 2.2, 8), gold); st2.position.set(cx3, -12.85, cz3); group.add(st2);
          box(1.8, 0.16, 0.16, gold, cx3, -11.9, cz3);
          [-0.8, 0, 0.8].forEach(function (off) { var cd = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.7, 6), stoneTrim); cd.position.set(cx3 + off, -11.55, cz3); group.add(cd); flameStack(cx3 + off, -11.15, cz3, 0.32); });
        }
        candelabrum(25.2, -35.8); candelabrum(30.8, -35.8);
        [25.5, 30.5].forEach(function (tx3) { var tablet = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.4, 0.25), runeMat); tablet.position.set(tx3, -12.7, -36.2); tablet.rotation.x = -0.15; group.add(tablet); });   /* twin rune tablets flank the door ring/gem/handles (was one centred tablet shadowing the slab centre) */
        var bowl2 = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.18, 8, 18), gold); bowl2.rotation.x = Math.PI / 2; bowl2.position.set(28, -13.7, -34.2); group.add(bowl2);
        [[27.6, -34.4], [28.3, -34.0], [28, -34.5]].forEach(function (gp) { var gem = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), tealGlow); gem.position.set(gp[0], -13.55, gp[1]); group.add(gem); });
        var altarLight = new THREE.PointLight(0xffc060, 22, 36, 1.6); altarLight.position.set(28, -11.6, -34.5); group.add(altarLight);
        [[20, -11], [31, -11], [20, -35], [36, -35]].forEach(function (bp) { box(1.6, 3.4, 1.6, stone, bp[0], -14.3, bp[1]); brazier(bp[0], -12.4, bp[1], 0.95, 24, 40); });   /* north-east brazier at x31, clear of the arctic sluice slab x[34,39] (was x36: pedestal sat on the slab, gem inside it — lane5 refill-7) */
        var lootIds = ['dressing-spray', 'holowall', 'emp', 'jetpack'];
        lootIds.forEach(function (id, li) {
          var cx2 = 21 + li * 4.6;
          var ch = box(3.2, 1.8, 2.2, stoneL, cx2, -15.1, -31); ch.name = 'castle-crypt-chest'; ch.userData.gadgetId = id;
          box(3.4, 0.3, 2.4, gold, cx2, -14.15, -31);                                 /* rim band */
          var lid = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 3.2, 12), stoneL); lid.rotation.z = Math.PI / 2; lid.scale.x = 0.55; lid.position.set(cx2, -14.2, -31); group.add(lid);   /* curved lid */
          [-1.0, 1.0].forEach(function (off) { box(0.3, 0.2, 2.5, gold, cx2 + off, -13.85, -31); box(0.3, 1.9, 0.18, gold, cx2 + off, -15.05, -29.9); });   /* straps */
          box(0.25, 1.9, 2.3, stone, cx2 - 1.35, -15.05, -31); box(0.25, 1.9, 2.3, stone, cx2 + 1.35, -15.05, -31);   /* side bands */
          box(0.5, 0.7, 0.18, gold, cx2, -14.6, -29.85);                              /* latch */
          box(0.34, 0.34, 0.14, tealGlow, cx2, -15.05, -29.85);                       /* gem */
          [[-1.5, -29.95], [1.5, -29.95]].forEach(function (cp2) { box(0.28, 0.5, 0.14, gold, cx2 + cp2[0], -14.4, cp2[1]); });   /* corner brackets */
        });
        /* boss vault SECRET door (2026-11-28 secret-doors lane, Israel: "secret doors with keys
           needed from each realm"): the framed slab is now a working door — it reads as wall
           dressing, sinks into the floor only for a bearer of the Darkforest, Deep Void and
           Emberfall keys, and gates the boss-vault annex behind the south crypt wall. */
        box(10, 12, 0.8, stone, 28, -10, -37.8);
        var bossDoorGroup = new THREE.Group(); bossDoorGroup.name = 'castle-secret-door-boss'; group.add(bossDoorGroup);
        function dbox(w, h, d, m, x, y, z) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); bossDoorGroup.add(b); return b; }
        dbox(6.4, 8.6, 0.5, stoneL, 28, -11.2, -37.3);
        dbox(0.4, 8.6, 0.2, gold, 24.9, -11.2, -37.0); dbox(0.4, 8.6, 0.2, gold, 31.1, -11.2, -37.0); dbox(6.8, 0.4, 0.2, gold, 28, -7.0, -37.0);
        box(0.5, 1.2, 0.25, gold, 24.75, -9, -37.0); box(0.5, 1.2, 0.25, gold, 24.75, -13.5, -37.0);   /* hinges (frame side, stay) */
        box(1.6, 1.0, 0.7, gold, 28, -6.3, -37.5);                                    /* keystone crowning the door */
        var doorRing = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.14, 8, 24), tealGlow); doorRing.position.set(28, -11, -36.95); bossDoorGroup.add(doorRing);
        var doorGem = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), tealGlow); doorGem.rotation.z = Math.PI / 4; doorGem.position.set(28, -11, -36.9); bossDoorGroup.add(doorGem);
        dbox(0.18, 8.6, 0.1, stone, 28, -11.2, -37.02);                                /* double-door split */
        [25.8, 28, 30.2].forEach(function (sx) { [-13.5, -11.5, -9.5].forEach(function (sy) { var stud = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), gold); stud.position.set(sx, sy, -37.0); bossDoorGroup.add(stud); }); });
        [26.8, 29.2].forEach(function (hx) { var hnd = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.09, 8, 16), gold); hnd.position.set(hx, -11, -36.9); bossDoorGroup.add(hnd); });
        dbox(3.4, 2.2, 0.15, runeMat, 28, -8.6, -37.0);                                /* rune panel */
        /* boss-vault annex behind the secret door: x[19,37] z[-47,-38], floor y=-16 (visual dressing only) */
        box(18, 0.8, 9, stoneL, 28, -16.4, -42.5); box(18, 0.8, 9, stone, 28, -7.6, -42.5);
        box(18, 16, 0.8, stone, 28, -8, -47.4); box(0.8, 16, 9, stone, 18.6, -8, -42.5); box(0.8, 16, 9, stone, 37.4, -8, -42.5);
        var annexSar = box(3.2, 1.7, 6.2, stoneL, 28, -15.15, -44.5); annexSar.name = 'castle-boss-vault-sarcophagus';
        box(3.5, 0.45, 6.5, stoneTrim, 28, -14.1, -44.5); reliefDiamond(28, -14.9, -41.3, 1.0, stoneTrim, 0);
        [[21, -40], [35, -40]].forEach(function (bp) { box(1.6, 3.4, 1.6, stone, bp[0], -14.3, bp[1]); brazier(bp[0], -12.4, bp[1], 0.95, 24, 40); });
        [[23.5, -43], [32.5, -43]].forEach(function (gp) { var pile = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.9, 10), gold); pile.position.set(gp[0], -15.55, gp[1]); pile.name = 'castle-boss-vault-gold'; group.add(pile); });
        var annexRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.0, 36), inlayM); annexRing.rotation.x = -Math.PI / 2; annexRing.position.set(28, -15.93, -42.5); annexRing.renderOrder = 1; group.add(annexRing);
        torch(28, -10, -47.0, 0, 13);
        [-1, 1].forEach(function (sd) { var darch = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.5, 0.5), gold); darch.position.set(28 + sd * 1.6, -6.0, -37.2); darch.rotation.z = -sd * 0.5; group.add(darch); });
        [23.8, 32.2].forEach(function (px2) { var dp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 8.6, 10), stoneTrim); dp.position.set(px2, -11.2, -37.1); group.add(dp); box(1.3, 0.5, 1.3, gold, px2, -6.7, -37.1); box(1.3, 0.5, 1.3, gold, px2, -15.7, -37.1); });   /* door mini-pillars */
        [-14, -23, -32].forEach(function (pz) { box(1.0, 16, 2.2, stoneL, 39.1, -8, pz); box(1.2, 0.6, 2.6, gold, 39.1, -1.2, pz); });   /* east-wall pilasters */
        [-18.5, -27.5].forEach(function (pz) { box(0.3, 7, 4.2, stone, 39.15, -9, pz); box(0.34, 0.3, 4.5, gold, 39.15, -5.4, pz); box(0.34, 0.3, 4.5, gold, 39.15, -12.6, pz); reliefDiamond(38.95, -9, pz, 1.3, stoneTrim, -Math.PI / 2); });   /* east-wall niches */
        torch(39.55, -8, -18.5, -Math.PI / 2, 13);
        [24, 32].forEach(function (bx) { banner(bx, -9, -8.15, 3.4, 6, Math.PI); });   /* south-wall banners */
        torch(28, -8, -8.15, Math.PI, 13);
        [20, 24, 28, 32, 36].forEach(function (fx) { box(0.18, 0.05, 29, stone, fx, -15.96, -23); });
        [-36, -31.7, -27.4, -23.1, -18.8, -14.5, -10.2].forEach(function (fz) { box(23, 0.05, 0.18, stone, 28, -15.96, fz); });   /* vault floor tile lines */
        var vaultRing = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.2, 40), inlayM); vaultRing.rotation.x = -Math.PI / 2; vaultRing.position.set(28, -15.93, -23); vaultRing.renderOrder = 1; group.add(vaultRing);
        box(2.4, 0.08, 2.4, gold, 28, -15.95, -23, Math.PI / 4);                      /* floor diamond */
        /* ── west ossuary + under-hall tunnel + hall side corridors (2026-11-28 tunnels lane,
           Israel: "More tunnels or crypt and corridors inside") ──
           A second crypt chamber mirrors the east vault on the west side, reached by its own
           stair flight from the hall; an under-hall tunnel at vault level (z[-16,-8]) joins the
           two chambers. Torch-lit side corridors run along both hall walls (front half). The
           east crypt, its hook returns, chest tags and the empty throne are unchanged. */
        box(24, 16, 0.8, stone, -28, -8, -38.4); box(24, 16, 0.8, stone, -28, -8, -7.6); box(0.8, 16, 30, stone, -39.6, -8, -23);
        box(24, 0.8, 30, stoneL, -28, -16.4, -23);                                   /* west vault floor */
        for (var wi = 0; wi < 10; wi++) { box(2, 0.8, 12, wi % 2 ? stoneL : stone, -17 - wi * 1.05, -1.2 - wi * 1.6, -23); box(0.28, 0.18, 12, tealGlow, -17 - wi * 1.05 + 0.88, -0.78 - wi * 1.6, -23); box(0.14, 0.5, 12, tealGlow, -17 - wi * 1.05 + 1.02, -1.2 - wi * 1.6, -23); }   /* west stair flight + glow */
        box(1, 16, 18, stone, -16.4, -8, -31); box(1, 16, 8, stone, -16.4, -8, -20); box(1, 8, 10, stone, -16.4, -4, -11);   /* west stairwell cheeks + tunnel lintel */
        [-29.3, -16.7].forEach(function (sz) { var str = new THREE.Mesh(new THREE.BoxGeometry(19.5, 0.5, 0.4), stoneTrim); str.position.set(-21.25, -8.6, sz); str.rotation.z = 0.99; group.add(str); });
        var rail3 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 19.1, 8), gold); rail3.rotation.z = -0.581; rail3.position.set(-21.25, -5.2, -17.4); group.add(rail3);
        [[-18, -1.65], [-21.25, -6.6], [-24.5, -11.55]].forEach(function (pp) { var post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 6), gold); post.position.set(pp[0], pp[1], -17.4); group.add(post); });
        box(24.6, 0.35, 0.7, stoneTrim, -28, 0.12, -38.2); box(24.6, 0.35, 0.7, stoneTrim, -28, 0.12, -7.8); box(0.7, 0.35, 30.6, stoneTrim, -40.2, 0.12, -23);
        box(0.7, 0.35, 8.6, stoneTrim, -15.8, 0.12, -33.7); box(0.7, 0.35, 8.6, stoneTrim, -15.8, 0.12, -12.3);
        box(24.6, 0.14, 0.25, gold, -28, 0.34, -38.2); box(24.6, 0.14, 0.25, gold, -28, 0.34, -7.8);
        /* ossuary dressing: sarcophagi, niches, braziers, torches — visual only, no loot/economy */
        [-33, -23].forEach(function (sz) {
          var sar = box(3.2, 1.7, 6.2, stoneL, -36.8, -15.15, sz); sar.name = 'castle-ossuary-sarcophagus';
          box(3.5, 0.45, 6.5, stoneTrim, -36.8, -14.1, sz); box(3.5, 0.22, 0.5, gold, -36.8, -13.8, sz);
          reliefDiamond(-35.1, -14.9, sz, 1.0, stoneTrim, Math.PI / 2);
          box(0.3, 6.4, 4.4, stone, -39.2, -9.5, sz); box(0.34, 0.3, 4.7, gold, -39.2, -6.2, sz); box(0.34, 0.3, 4.7, gold, -39.2, -12.8, sz);
        });
        /* third sarcophagus on the south wall: the old z-13 west-wall spot overlapped the meadow
           drain slab x[-39,-34] z[-13.5,-8.5] with the door gem inside the sarcophagus box
           (lane5 refill-7 frame 35 + raycast) — relocated, not removed */
        var sarS = box(6.2, 1.7, 3.2, stoneL, -28, -15.15, -36.8); sarS.name = 'castle-ossuary-sarcophagus';
        box(6.5, 0.45, 3.5, stoneTrim, -28, -14.1, -36.8); box(0.5, 0.22, 3.5, gold, -28, -13.8, -36.8);
        reliefDiamond(-28, -14.9, -35.1, 1.0, stoneTrim, 0);
        box(4.4, 6.4, 0.3, stone, -28, -9.5, -37.85); box(4.7, 0.3, 0.34, gold, -28, -6.2, -37.85); box(4.7, 0.3, 0.34, gold, -28, -12.8, -37.85);
        [[-31, -11], [-20, -11], [-36, -35], [-20, -35]].forEach(function (bp) { box(1.6, 3.4, 1.6, stone, bp[0], -14.3, bp[1]); brazier(bp[0], -12.4, bp[1], 0.95, 24, 40); });   /* north-west brazier at x-31, clear of the meadow drain slab x[-39,-34] (was x-36: pedestal sat on the slab, gem inside it — lane5 refill-7) */
        torch(-39.55, -8, -23, Math.PI / 2, 13); torch(-28, -8, -8.15, Math.PI, 13);
        [-32, -24].forEach(function (bx) { banner(bx, -9, -8.15, 3.4, 6, Math.PI); });
        [0, 1, 2, 3, 4].forEach(function (fi) { box(0.18, 0.05, 29, stone, -36 + fi * 4, -15.96, -23); });
        [-36, -31.7, -27.4, -23.1, -18.8, -14.5, -10.2].forEach(function (fz) { box(23, 0.05, 0.18, stone, -28, -15.96, fz); });
        var westRing = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.2, 40), inlayM); westRing.rotation.x = -Math.PI / 2; westRing.position.set(-28, -15.93, -23); westRing.renderOrder = 1; group.add(westRing);
        var westLight = new THREE.PointLight(0x2affd0, 20, 58, 1.5); westLight.position.set(-28, -5, -23); group.add(westLight);
        torch(-17.0, -3.2, -19.5, -Math.PI / 2, 12); torch(-17.0, -9.2, -26.5, -Math.PI / 2, 12);
        /* under-hall tunnel: vault-level corridor joining the two chambers (floor y=-16) */
        box(53, 0.8, 8, stoneL, 0, -16.4, -12); box(53, 0.8, 8, stone, 0, -7.6, -12);
        box(53, 8, 0.8, stone, 0, -12, -16.4);
        box(23.5, 8, 0.8, stone, -14.75, -12, -7.6); box(23.5, 8, 0.8, stone, 14.75, -12, -7.6);   /* south tunnel wall split around the shortcut secret door x[-3,3] */
        var shortcutSlab = box(6, 8, 0.5, stoneL, 0, -12, -7.8); shortcutSlab.name = 'castle-secret-door-shortcut';
        /* door trim rides the slab (slides with it) on BOTH faces: the tunnel face is the approach
           (prompt at (0,-9.5)) — lane5 refill-7 frame 29 showed plain brick from the tunnel while
           trim+ring sat on the stair face and would float mid-opening when the slab slides open */
        [-1, 1].forEach(function (sd) {
          [-2.85, 2.85].forEach(function (tx) { var tr = new THREE.Mesh(new THREE.BoxGeometry(0.3, 8, 0.2), gold); tr.position.set(tx, 0, sd * 0.32); shortcutSlab.add(tr); });
          var tb = new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, 0.2), gold); tb.position.set(0, 3.8, sd * 0.32); shortcutSlab.add(tb);
          var rg = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.1, 8, 20), tealGlow); rg.position.set(0, 0, sd * 0.38); shortcutSlab.add(rg);
        });
        /* shortcut stair: tunnel floor (z=-8) up to the hall floor (z=8), behind the secret door */
        for (var ssi = 0; ssi < 10; ssi++) { box(6, 0.8, 1.7, ssi % 2 ? stone : stoneL, 0, -15.2 + ssi * 1.6, -7.2 + ssi * 1.6); box(6, 0.14, 0.24, tealGlow, 0, -14.75 + ssi * 1.6, -7.95 + ssi * 1.6); }
        box(0.6, 16, 16, stone, -3.3, -8, 0); box(0.6, 16, 16, stone, 3.3, -8, 0);
        box(0.7, 0.35, 16.6, stoneTrim, -3.3, 0.12, 0); box(0.7, 0.35, 16.6, stoneTrim, 3.3, 0.12, 0);
        torch(-3.0, -13, -6.5, Math.PI / 2, 12); torch(3.0, -3, 6.5, -Math.PI / 2, 12);
        box(53, 0.06, 0.4, tealGlow, 0, -15.95, -12);
        [-20, -12, -4, 4, 12, 20].forEach(function (bx) { box(0.6, 0.6, 8, stoneTrim, bx, -8.2, -12); box(0.6, 8, 0.3, stoneTrim, bx, -12, -16.05); box(0.6, 8, 0.3, stoneTrim, bx, -12, -7.95); });
        [-26.5, 26.5].forEach(function (px3) {
          box(0.7, 8.6, 1.0, stoneTrim, px3, -11.7, -16.2); box(0.7, 8.6, 1.0, stoneTrim, px3, -11.7, -7.8);
          box(0.7, 0.8, 9.4, gold, px3, -7.9, -12); box(0.5, 2.2, 3.4, runeMat, px3, -9.4, -12);
          var tRing = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.11, 8, 20), tealGlow); tRing.rotation.y = Math.PI / 2; tRing.position.set(px3, -11.5, -12); group.add(tRing);
        });
        [-18, -6, 6, 18].forEach(function (tx2, ti) { if (ti % 2) torch(tx2, -12, -7.85, Math.PI, 12); else torch(tx2, -12, -16.15, 0, 12); });
        var tunnelLight = new THREE.PointLight(0xffc060, 18, 44, 1.6); tunnelLight.position.set(0, -10, -12); group.add(tunnelLight);
        /* hall side corridors: partition walls with arch gaps along both front-half walls */
        [-1, 1].forEach(function (sd) {
          var px4 = sd * 32;
          box(0.6, 10, 10, stone, px4, 5, -3); box(0.6, 10, 12, stone, px4, 5, 14); box(0.6, 10, 10, stone, px4, 5, 31);
          box(0.7, 2.2, 6, stoneTrim, px4, 9.1, 5); box(0.7, 2.2, 6, stoneTrim, px4, 9.1, 23);
          box(0.75, 0.3, 44, gold, px4, 10.15, 14); box(0.75, 0.3, 44, gold, px4, 0.4, 14);
          [5, 23].forEach(function (az) { box(0.8, 0.35, 6.4, gold, px4, 7.9, az); reliefDiamond(px4 - sd * 0.45, 8.9, az, 0.8, stoneTrim, sd < 0 ? Math.PI / 2 : -Math.PI / 2); });
          box(7, 0.06, 44, runnerMat, sd * 36, 0.05, 14);
          torch(px4 + sd * 0.45, 6, 5, sd < 0 ? -Math.PI / 2 : Math.PI / 2, 12);
          torch(px4 + sd * 0.45, 6, 23, sd < 0 ? -Math.PI / 2 : Math.PI / 2, 12);
        });
        /* ── CASTLE DEEP (2026-11-30, Israel: "under the castle to be water when you go deep
           enough and this is something you have to fight" + bigger + more dangerous + the
           5-people-with-all-keys difficulty law) ──
           A flooded deep below the crypt: maintenance stair from the tunnel (the long
           unkeyed route), keyed shortcut stairs, a flooded channel, a dry shore landing
           and the serpent arena (floor -44, water -34). Five new key doors give the five
           previously-ungated realm keys their gates; with the two existing doors every
           one of the 9 keys now gates a castle route. The serpent itself is built by
           world-castle-deep.js into deepGroup. */
        var deepGroup = new THREE.Group(); deepGroup.name = 'castle-deep'; group.add(deepGroup);
        function dbox2(w, h, d, m, x, y, z) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); deepGroup.add(b); return b; }
        function stairFlight(cx, w, zTop, zBot, yTop, yBot, steps) {
          for (var i = 0; i < steps; i++) {
            var f = (i + 0.5) / steps, zz = zTop + (zBot - zTop) * f, yy = yTop + (yBot - yTop) * f;
            dbox2(w, 0.8, Math.abs(zBot - zTop) / steps + 0.4, i % 2 ? stone : stoneL, cx, yy - 0.4, zz);
            dbox2(w, 0.14, 0.3, tealGlow, cx, yy + 0.05, zz + (zBot > zTop ? -1 : 1) * (Math.abs(zBot - zTop) / steps / 2 - 0.15));
          }
        }
        function deepGem(x, y, z, ry) { var gm = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), tealGlow); gm.rotation.order = 'YXZ'; gm.rotation.y = ry || 0; gm.rotation.z = Math.PI / 4; gm.position.set(x, y, z); deepGroup.add(gm); return gm; }
        /* keyed hall<->crypt stairs (sand sluice west / service corridor east) */
        stairFlight(-36, 6, 26, -8, 0, -16, 14); stairFlight(36, 6, 26, -8, 0, -16, 14);
        dbox2(0.6, 16, 34, stone, -32.7, -8, 9); dbox2(0.6, 16, 34, stone, 32.7, -8, 9);
        var sandDoor = dbox2(6, 0.5, 8, stoneL, -36, 0.25, 22); sandDoor.name = 'castle-secret-door-sand-sluice';
        dbox2(6.4, 0.3, 0.4, gold, -36, 0.55, 18.2); dbox2(6.4, 0.3, 0.4, gold, -36, 0.55, 25.8); deepGem(-36, 0.6, 22, 0).rotation.x = -Math.PI / 2;
        var serviceDoor = dbox2(6, 0.5, 8, stoneL, 36, 0.25, 22); serviceDoor.name = 'castle-secret-door-service-corridor';
        dbox2(6.4, 0.3, 0.4, gold, 36, 0.55, 18.2); dbox2(6.4, 0.3, 0.4, gold, 36, 0.55, 25.8); deepGem(36, 0.6, 22, 0).rotation.x = -Math.PI / 2;
        /* deep stairs: maintenance (public long route), meadow drain, arctic sluice, boss-vault stair */
        stairFlight(-21, 6, -16, -30, -16, -32, 8);
        stairFlight(-36.5, 5, -8, -20, -16, -32, 7);
        stairFlight(36.5, 5, -8, -20, -16, -32, 7);
        stairFlight(34.5, 5, -47, -56, -16, -32, 6);
        dbox2(0.6, 16, 14, stone, -24.3, -24, -23); dbox2(0.6, 16, 14, stone, -17.7, -24, -23);
        var meadowDoor = dbox2(5, 0.4, 5, stoneL, -36.5, -15.8, -11); meadowDoor.name = 'castle-secret-door-meadow-drain';
        dbox2(5.4, 0.25, 0.35, gold, -36.5, -15.5, -8.7); deepGem(-36.5, -15.45, -11, 0).rotation.x = -Math.PI / 2;
        var arcticDoor = dbox2(5, 0.4, 5, stoneL, 36.5, -15.8, -11); arcticDoor.name = 'castle-secret-door-arctic-sluice';
        dbox2(5.4, 0.25, 0.35, gold, 36.5, -15.5, -8.7); deepGem(36.5, -15.45, -11, 0).rotation.x = -Math.PI / 2;
        /* deep landings + flooded channel + shore + arena */
        dbox2(22, 1, 10, stoneL, -29, -32.5, -25);                                   /* west landing x[-40,-18] z[-30,-20] */
        dbox2(14, 1, 36, stoneL, 37, -32.5, -38);                                    /* east landing x[30,44] z[-56,-20] */
        dbox2(6, 1, 26, stone, -21, -44.5, -43);                                     /* channel floor x[-24,-18] z[-56,-30] */
        dbox2(0.8, 28, 26, stone, -24.4, -30, -43); dbox2(0.8, 28, 26, stone, -17.6, -30, -43);
        dbox2(140, 1, 6, stoneL, 0, -32.5, -53);                                     /* shore landing x[-70,70] z[-56,-50] */
        dbox2(6, 1, 6, stone, -37, -44.5, -53);                                      /* west breach swim x[-40,-34] */
        for (var bs = 0; bs < 4; bs++) dbox2(12, 0.8, 1.8, bs % 2 ? stone : stoneL, 38, -33.5 - bs * 3, -50.8 - bs * 1.5);   /* boss-gate shore slope */
        dbox2(140, 1, 64, stone, 0, -44.5, -88);                                     /* arena floor x[-70,70] z[-120,-56] */
        dbox2(30, 24, 1, stone, -55, -32, -56); dbox2(10, 24, 1, stone, -29, -32, -56); dbox2(50, 24, 1, stone, 7, -32, -56); dbox2(26, 24, 1, stone, 57, -32, -56);   /* arena north wall (gate gaps: breach/ocean/boss) */
        dbox2(140, 24, 1, stone, 0, -32, -120); dbox2(1, 24, 64, stone, -70, -32, -88); dbox2(1, 24, 64, stone, 70, -32, -88);
        /* drowned-hall pillars + living water (2026-11-30 visual pass): carved stone
           columns with algae waterlines and broken variants; segmented water with
           travelling waves, foam at pillar bases/walls, and reflected pillar light.
           Presentation only — layout, ground, water height and serpent tune unchanged. */
        var deepWetStone = stoneMat(0x52646a, 0.08);
        var deepAlgaeM = mat(0x1f6f4a, 0x062015, 0.10, 0.96, 0.02);
        var deepDarkWetM = mat(0x24383d, 0x041014, 0.08, 0.92, 0.03);
        var deepWaterTex = canvasTex(256, 256, function (g, w, h) {
          g.fillStyle = '#0d5f6d'; g.fillRect(0, 0, w, h);
          for (var i = 0; i < 42; i++) {
            var y = (i * 37) % h, x = (i * 61) % w, len = 34 + (i % 5) * 13;
            g.strokeStyle = i % 3 ? 'rgba(150,240,255,0.20)' : 'rgba(42,255,208,0.16)';
            g.lineWidth = 2 + (i % 3);
            g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + len * 0.3, y - 7, x + len * 0.7, y + 7, x + len, y); g.stroke();
          }
          for (var s = 0; s < 180; s++) { g.fillStyle = 'rgba(220,255,250,' + (0.04 + (s % 4) * 0.025) + ')'; g.fillRect((s * 83) % w, (s * 47) % h, 3, 2); }
        }, 8, 4);
        var deepFoamTex = canvasTex(128, 128, function (g, w, h) {
          g.clearRect(0, 0, w, h);
          for (var i = 0; i < 54; i++) {
            var x = (i * 41) % w, y = (i * 67) % h, r = 4 + (i % 5) * 2;
            g.fillStyle = 'rgba(240,255,250,' + (0.20 + (i % 4) * 0.10) + ')';
            g.beginPath(); g.ellipse(x, y, r * 1.7, r * 0.55, (i % 7) * 0.4, 0, Math.PI * 2); g.fill();
          }
        }, 2, 2);
        var deepCausticTex = canvasTex(256, 256, function (g, w, h) {
          g.clearRect(0, 0, w, h);
          for (var i = 0; i < 90; i++) {
            var x = (i * 53) % w, y = (i * 71) % h, r = 10 + (i % 5) * 6;
            g.strokeStyle = 'rgba(170,255,240,' + (0.10 + (i % 4) * 0.06) + ')'; g.lineWidth = 1.6 + (i % 3);
            g.beginPath(); g.ellipse(x, y, r * 1.5, r * 0.55, (i % 7) * 0.45, 0, Math.PI * 2); g.stroke();
            g.strokeStyle = 'rgba(90,220,255,' + (0.06 + (i % 3) * 0.04) + ')';
            g.beginPath(); g.ellipse(x + 9, y + 5, r, r * 0.4, (i % 5) * 0.5, 0, Math.PI * 2); g.stroke();
          }
        }, 10, 5);
        var deepWaterM = new THREE.MeshStandardMaterial({ color: 0x12707f, emissive: 0x0a4a55, emissiveIntensity: 0.42, emissiveMap: deepCausticTex || undefined, roughness: 0.18, metalness: 0.22, transparent: true, opacity: 0.82, map: deepWaterTex || undefined, bumpMap: deepWaterTex || undefined, bumpScale: 0.28 });
        var deepFoamM = new THREE.MeshBasicMaterial({ color: 0xdffcf4, map: deepFoamTex || undefined, transparent: true, opacity: 0.58, depthWrite: false, side: THREE.DoubleSide });
        var deepReflectM = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, map: haloTex || undefined, transparent: true, opacity: 0.20, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
        var deepCausticM = new THREE.MeshBasicMaterial({ color: 0x9fffe8, map: deepCausticTex || undefined, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
        var deepShaftM = new THREE.MeshBasicMaterial({ color: 0x7fe8d8, map: deepCausticTex || undefined, transparent: true, opacity: 0.10, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
        var deepPillars = [], deepFoams = [], deepWaters = [], deepCaustics = [], deepReflections = [], deepShafts = [];
        function deepPillar(x, z, variant) {
          var pg = new THREE.Group(); pg.name = 'castle-deep-pillar-' + x + '-' + z; pg.userData.variant = variant; deepGroup.add(pg); deepPillars.push(pg);
          function pbox(w, h, d, m, px, py, pz, ry, rz) { var b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(px, py, pz); if (ry) b.rotation.y = ry; if (rz) b.rotation.z = rz; pg.add(b); return b; }
          function pcyl(rt, rb, h, m, px, py, pz, seg) { var c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 14), m); c.position.set(px, py, pz); pg.add(c); return c; }
          pbox(4.6, 0.8, 4.6, stone, x, -43.6, z); pbox(4.0, 0.7, 4.0, stoneL, x, -42.9, z);
          pcyl(2.05, 2.3, 0.8, stoneTrim, x, -42.2, z, 14);
          var shaftH = variant === 'broken' ? 11.5 : variant === 'cracked' ? 17.5 : 19;
          var shaftY = -41.8 + shaftH / 2;
          pcyl(1.35, 1.55, shaftH, shaftMat, x, shaftY, z, 16);
          for (var f = 0; f < 8; f++) { var fa = f / 8 * Math.PI * 2; pbox(0.24, shaftH, 0.24, stoneTrim, x + Math.cos(fa) * 1.48, shaftY, z + Math.sin(fa) * 1.48); }
          pcyl(1.62, 1.66, 0.55, deepAlgaeM, x, -34.55, z, 16); pcyl(1.58, 1.62, 0.42, deepAlgaeM, x, -33.85, z, 16); pcyl(1.54, 1.58, 0.34, deepWetStone, x, -33.15, z, 16);
          var wl = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.09, 8, 20), deepDarkWetM); wl.rotation.x = Math.PI / 2; wl.position.set(x, -34.02, z); pg.add(wl);
          for (var sp = 0; sp < 7; sp++) { var sa = sp * 2.399, speck = new THREE.Mesh(new THREE.SphereGeometry(0.16 + (sp % 3) * 0.05, 7, 5), deepAlgaeM); speck.position.set(x + Math.cos(sa) * 1.58, -34.8 + (sp % 4) * 0.55, z + Math.sin(sa) * 1.58); pg.add(speck); }
          deepGem(x, variant === 'broken' ? -31.4 : -28.5, z + (z < -88 ? -1.66 : 1.66), z < -88 ? Math.PI : 0);
          if (variant === 'broken') {
            [-0.8, 0.1, 0.85].forEach(function (off, ji) { var jag = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5 + ji * 0.35, 6), stoneTrim); jag.position.set(x + off, -29.9 + ji * 0.22, z + (ji - 1) * 0.45); jag.rotation.z = off * 0.18; pg.add(jag); });
            var fallenCap = pcyl(2.0, 1.35, 1.25, stoneTrim, x + 3.4, -42.9, z + 2.5, 12); fallenCap.rotation.z = 1.15; fallenCap.rotation.x = 0.25;
            var drum = pcyl(1.25, 1.25, 2.4, shaftMat, x - 3.1, -42.75, z + 3.1, 14); drum.rotation.z = Math.PI / 2; drum.rotation.y = 0.5;
          } else {
            var neck = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.22, 8, 18), gold); neck.rotation.x = Math.PI / 2; neck.position.set(x, -22.65, z); pg.add(neck);
            var cap = pcyl(2.05, 1.35, 1.2, stoneTrim, x, -21.85, z, 14);
            if (variant === 'cracked') { cap.rotation.z = 0.10; pbox(2.0, 0.55, 3.8, stoneL, x - 0.9, -20.95, z, 0, 0.06); pbox(0.28, 4.8, 0.28, deepDarkWetM, x + 1.52, -26.5, z + 0.4, 0, 0.16); }
            else { pbox(3.8, 0.55, 3.8, stoneL, x, -20.95, z); pbox(3.4, 0.28, 3.4, gold, x, -20.55, z); }
          }
          var foam = new THREE.Mesh(new THREE.RingGeometry(2.05, 3.65, 30), deepFoamM.clone());
          foam.rotation.x = -Math.PI / 2; foam.position.set(x, -33.78, z); foam.renderOrder = 4; foam.name = 'castle-deep-foam-' + x + '-' + z; deepGroup.add(foam); deepFoams.push(foam);
          var refl = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 18), deepReflectM.clone());
          refl.rotation.x = -Math.PI / 2; refl.position.set(x, -33.86, z + (z < -88 ? 9 : -9)); refl.renderOrder = 3; refl.name = 'castle-deep-pillar-reflection-' + x + '-' + z; refl.userData.phase = (x * 0.37 + z * 0.61) % 6.28; deepGroup.add(refl); deepReflections.push(refl);
          return pg;
        }
        [[-52, -62, 'full'], [-26, -62, 'full'], [26, -62, 'cracked'], [52, -62, 'full'], [-52, -114, 'full'], [-26, -114, 'broken'], [26, -114, 'full'], [52, -114, 'cracked']].forEach(function (p) { deepPillar(p[0], p[1], p[2]); });
        [[-39, -62, 26], [0, -62, 52], [39, -62, 26], [-39, -114, 26], [39, -114, 26]].forEach(function (bm) { dbox2(bm[2], 1.1, 2.4, stoneTrim, bm[0], -20.2, bm[1]); dbox2(bm[2], 0.22, 2.6, gold, bm[0], -20.85, bm[1]); });
        [[-52, -88, 52], [52, -88, 52], [26, -75, 26]].forEach(function (rb) { dbox2(2.2, 1.0, rb[2], stoneTrim, rb[0], -20.35, rb[1]); dbox2(2.4, 0.2, rb[2], gold, rb[0], -20.95, rb[1]); });
        dbox2(140, 1.1, 0.18, deepAlgaeM, 0, -34.4, -119.45); dbox2(0.18, 1.1, 64, deepAlgaeM, -69.45, -34.4, -88); dbox2(0.18, 1.1, 64, deepAlgaeM, 69.45, -34.4, -88);
        dbox2(140, 0.28, 0.2, gold, 0, -24.5, -119.45); dbox2(0.2, 0.28, 64, gold, -69.45, -24.5, -88); dbox2(0.2, 0.28, 64, gold, 69.45, -24.5, -88);
        [-40, 0, 40].forEach(function (px6) { dbox2(2.2, 2.2, 2.2, stone, px6, -31, -53); var fl = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.8, 8), tealGlow); fl.position.set(px6, -29.2, -53); deepGroup.add(fl); });
        var deepLight = new THREE.PointLight(0x2affd0, 30, 90, 1.5); deepLight.position.set(0, -26, -88); deepGroup.add(deepLight);
        var deepLight2 = new THREE.PointLight(0xffc060, 18, 60, 1.6); deepLight2.position.set(-21, -26, -43); deepGroup.add(deepLight2);
        /* water surfaces (the flooded deep): segmented, wave-displaced, foam-edged */
        function waterPlane(w, d, x, z, nm, segX, segZ, amp) {
          var wp = new THREE.Mesh(new THREE.PlaneGeometry(w, d, segX, segZ), deepWaterM);
          wp.rotation.x = -Math.PI / 2; wp.position.set(x, -34, z); wp.name = nm; wp.renderOrder = 2;
          wp.userData.waveAmp = amp; wp.userData.base = new Float32Array(wp.geometry.attributes.position.array);
          deepGroup.add(wp); deepWaters.push(wp); return wp;
        }
        waterPlane(140, 64, 0, -88, 'castle-deep-water', 64, 30, 0.22); waterPlane(6, 26, -21, -43, 'castle-deep-water-channel', 4, 20, 0.10); waterPlane(6, 6, -37, -53, 'castle-deep-water-breach', 4, 4, 0.08);
        [[140, 1.2, 0, -56.8, 'castle-deep-foam-shore'], [140, 1.2, 0, -119.2, 'castle-deep-foam-south'], [1.2, 64, -69.2, -88, 'castle-deep-foam-west'], [1.2, 64, 69.2, -88, 'castle-deep-foam-east'], [0.7, 26, -23.6, -43, 'castle-deep-foam-channel-west'], [0.7, 26, -18.4, -43, 'castle-deep-foam-channel-east'], [0.7, 6, -39.6, -53, 'castle-deep-foam-breach-west'], [0.7, 6, -34.4, -53, 'castle-deep-foam-breach-east']].forEach(function (fs) {
          var strip = new THREE.Mesh(new THREE.PlaneGeometry(fs[0], fs[1]), deepFoamM.clone());
          strip.rotation.x = -Math.PI / 2; strip.position.set(fs[2], -33.8, fs[3]); strip.renderOrder = 4; strip.name = fs[4]; deepGroup.add(strip); deepFoams.push(strip);
        });
        /* caustic light sheets on the flooded floors (refraction read under the surface) */
        [[140, 64, 0, -88, 'castle-deep-caustics-arena'], [6, 26, -21, -43, 'castle-deep-caustics-channel'], [6, 6, -37, -53, 'castle-deep-caustics-breach']].forEach(function (cs) {
          var sheet = new THREE.Mesh(new THREE.PlaneGeometry(cs[0], cs[1]), deepCausticM.clone());
          sheet.rotation.x = -Math.PI / 2; sheet.position.set(cs[2], -43.94, cs[3]); sheet.renderOrder = 1; sheet.name = cs[4]; deepGroup.add(sheet); deepCaustics.push(sheet);
        });
        function updateDeepWater(t) {
          if (deepWaterTex) { deepWaterTex.offset.x = (t * 0.012) % 1; deepWaterTex.offset.y = (t * 0.007) % 1; }
          if (deepCausticTex) { deepCausticTex.offset.x = (-t * 0.009) % 1; deepCausticTex.offset.y = (t * 0.013) % 1; }
          var q = (typeof window !== 'undefined' && window.__quality) || 'MEDIUM';
          var qk = q === 'POTATO' ? 0.35 : q === 'LOW' ? 0.6 : 1;
          deepWaters.forEach(function (wp) {
            var pos = wp.geometry.attributes.position, base = wp.userData.base, amp = wp.userData.waveAmp;
            for (var i = 0; i < pos.count; i++) {
              var x = base[i * 3], y = base[i * 3 + 1];
              pos.array[i * 3 + 2] = Math.sin(x * 0.32 + t * 1.7) * amp + Math.cos(y * 0.41 - t * 1.25) * amp * 0.72 + Math.sin((x + y) * 0.18 + t * 0.8) * amp * 0.45 + Math.sin(x * 0.11 - y * 0.23 + t * 0.55) * amp * 0.3;
            }
            pos.needsUpdate = true; wp.geometry.computeVertexNormals();
          });
          deepFoams.forEach(function (f, i) { var s = 1 + Math.sin(t * 1.6 + i * 1.37) * 0.045; f.scale.set(s, s, 1); f.material.opacity = 0.46 + Math.sin(t * 1.25 + i * 0.9) * 0.12; });
          deepCaustics.forEach(function (c, i) { c.material.opacity = (0.24 + Math.sin(t * 1.4 + i * 1.9) * 0.07) * qk; });
          deepReflections.forEach(function (r) { var ph = r.userData.phase || 0; r.material.opacity = (0.16 + Math.sin(t * 1.8 + ph) * 0.05) * qk; var sx = 1 + Math.sin(t * 1.3 + ph) * 0.08; r.scale.set(sx, 1, 1); });
          deepWaterM.emissiveIntensity = 0.38 + Math.sin(t * 0.9) * 0.05 * qk;
        }
        updateDeepWater(0);
        group.userData.animObjs.push({ mesh: deepGroup, update: function (t) { updateDeepWater(t); } });
        [14, 22, 30].forEach(function (rr2) { var wr = new THREE.Mesh(new THREE.RingGeometry(rr2 - 0.4, rr2, 48), inlayM); wr.rotation.x = -Math.PI / 2; wr.position.set(0, -33.82, -88); wr.renderOrder = 3; deepGroup.add(wr); });
        /* ocean portcullis (raises with the Crystal Sea Key) */
        var oceanDoor = new THREE.Group(); oceanDoor.name = 'castle-secret-door-ocean-portcullis'; deepGroup.add(oceanDoor);
        [-23.5, -22.25, -21, -19.75, -18.5].forEach(function (bx2) { var bar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 10, 0.35), gold); bar.position.set(bx2, -39, -53); oceanDoor.add(bar); });
        var beam2 = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.6, 0.6), stoneTrim); beam2.position.set(-21, -34.2, -53); oceanDoor.add(beam2);
        var oGem = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), tealGlow); oGem.rotation.z = Math.PI / 4; oGem.position.set(-21, -36.5, -52.6); oceanDoor.add(oGem);
        group.userData.castleCrypt = { floorY: -16, hole: { x0: 16, x1: 40, z0: -38, z1: -8 }, stair: { x0: 16, x1: 26.5, z0: -29, z1: -17 }, lootIds: lootIds, west: { floorY: -16, hole: { x0: -40, x1: -16, z0: -38, z1: -8 }, stair: { x0: -26.5, x1: -16, z0: -29, z1: -17 } }, tunnel: { floorY: -16, x0: -26.5, x1: 26.5, z0: -16, z1: -8 }, corridors: 2, deep: { landingY: -32, floorY: -44, waterY: -34, arena: { x0: -70, x1: 70, z0: -120, z1: -56 } }, secretDoors: [{ id: 'boss-vault', keys: ['key-darkforest', 'key-void', 'key-volcano'] }, { id: 'tunnel-shortcut', keys: ['key-forest'] }, { id: 'sand-sluice', keys: ['key-desert'] }, { id: 'service-corridor', keys: ['key-suburb'] }, { id: 'meadow-drain', keys: ['key-meadow'] }, { id: 'arctic-sluice', keys: ['key-arctic'] }, { id: 'ocean-portcullis', keys: ['key-ocean'] }] };
        if (typeof window !== 'undefined' && !window.__castleCryptHook) {
          window.__castleCryptHook = true;
          var ox = group.position.x, oz = group.position.z;
          var belowLevel = false;   /* tunnel runs under the hall floor: only a player already at vault level (via either stair/chamber) stands in it */
          /* SECRET DOORS (2026-11-28): locked doors return no ground beyond their line, so the
             16 m riser blocks passage exactly like the platform tiers; holding every named realm
             key slides the slab open and the hook serves the chamber/stair ground. */
          var KEY_NAMES = { 'key-void': 'Deep Void Key', 'key-desert': 'Sand Sea Key', 'key-volcano': 'Emberfall Key', 'key-forest': 'Quill Forest Key', 'key-suburb': 'Suburbs Key', 'key-meadow': 'Meadowfields Key', 'key-ocean': 'Crystal Sea Key', 'key-darkforest': 'Darkforest Key', 'key-arctic': 'Arctic Vault Key' };
          var DOORS = [
            { id: 'boss-vault', keys: ['key-darkforest', 'key-void', 'key-volcano'], mesh: bossDoorGroup, axis: 'y', base: 0, open: -9.5, px: 28, pz: -35.5, r: 6.5 },
            { id: 'tunnel-shortcut', keys: ['key-forest'], mesh: shortcutSlab, axis: 'x', base: 0, open: 6.2, px: 0, pz: -9.5, r: 5 },
            { id: 'sand-sluice', keys: ['key-desert'], mesh: sandDoor, axis: 'x', base: 0, open: 6.2, px: -36, pz: 24, r: 6 },
            { id: 'service-corridor', keys: ['key-suburb'], mesh: serviceDoor, axis: 'x', base: 0, open: -6.2, px: 36, pz: 24, r: 6 },
            { id: 'meadow-drain', keys: ['key-meadow'], mesh: meadowDoor, axis: 'x', base: 0, open: 5.2, px: -36, pz: -9, r: 6 },
            { id: 'arctic-sluice', keys: ['key-arctic'], mesh: arcticDoor, axis: 'x', base: 0, open: -5.2, px: 36, pz: -9, r: 6 },
            { id: 'ocean-portcullis', keys: ['key-ocean'], mesh: oceanDoor, axis: 'y', base: 0, open: 9, px: -21, pz: -49, r: 7 }
          ];
          var deepLevel = false;   /* flooded-deep state: deep zones serve ground only to a player who descended (stairs set it) */
          window.__castleInteriorOrigin = { x: ox, z: oz };
          window.__castleDeepGroup = deepGroup;
          window.__castleDeepWaterAt = function (x, z) {
            var lx = x - ox, lz = z - oz;
            if (lx >= -70 && lx <= 70 && lz >= -120 && lz <= -56) return -34;                 /* serpent arena */
            if (lx >= -24 && lx <= -18 && lz >= -56 && lz <= -30) return -34;                 /* flooded channel + ocean gate */
            if (lx >= -40 && lx <= -34 && lz >= -56 && lz <= -50) return -34;                 /* west breach */
            if (lx >= 32 && lx <= 44 && lz >= -56 && lz <= -53) return -34;                   /* boss-gate slope foot */
            return null;
          };
          function doorMissing(d) { return d.keys.filter(function (k) { return !(window.WorldGadgets && window.WorldGadgets.has && window.WorldGadgets.has(k)); }); }
          function doorIsOpen(d) { return doorMissing(d).length === 0; }
          function doorPrompt(d) { var m = doorMissing(d); if (!m.length) return ''; var names = m.map(function (k) { return (window.WorldGadgets && window.WorldGadgets.keyName) ? window.WorldGadgets.keyName(k) : (KEY_NAMES[k] || k); }); var list = names.length > 1 ? names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1] : names[0]; return 'Sealed — needs the ' + list; }
          function refreshDoors() {
            DOORS.forEach(function (d) {
              if (!d.mesh) return;
              var want = d.base + (doorIsOpen(d) ? d.open : 0);
              var cur = d.axis === 'y' ? d.mesh.position.y : d.mesh.position.x;
              var step = Math.max(-0.35, Math.min(0.35, want - cur));
              if (d.axis === 'y') d.mesh.position.y = cur + step; else d.mesh.position.x = cur + step;
            });
          }
          window.__castleSecretDoors = {
            list: function () { return DOORS.map(function (d) { return { id: d.id, keys: d.keys.slice(), open: doorIsOpen(d), missing: doorMissing(d) }; }); },
            isOpen: function (id) { var d = DOORS.find(function (x) { return x.id === id; }); return d ? doorIsOpen(d) : false; },
            missing: function (id) { var d = DOORS.find(function (x) { return x.id === id; }); return d ? doorMissing(d) : []; },
            promptText: function (id) { var d = DOORS.find(function (x) { return x.id === id; }); return d ? doorPrompt(d) : ''; },
            refresh: refreshDoors
          };
          var lastDoorPrompt = -99;
          (window.__groundHooks = window.__groundHooks || []).push(function (p) {
            var lx = p.x - ox, lz = p.z - oz;
            refreshDoors();
            var nowS = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
            if (nowS - lastDoorPrompt > 4) {
              for (var di = 0; di < DOORS.length; di++) {
                var dd = DOORS[di];
                if (!doorIsOpen(dd) && Math.hypot(lx - dd.px, lz - dd.pz) < dd.r) {
                  lastDoorPrompt = nowS;
                  try { if (window.Navi && window.Navi.toast) window.Navi.toast(doorPrompt(dd)); } catch (e) { }
                  break;
                }
              }
            }
            /* CASTLE DEEP routes (2026-11-30): keyed hall<->crypt stairs, deep stairs, flooded deep */
            if (lx >= -39 && lx <= -33 && lz >= -8 && lz <= 26) { if (!doorIsOpen(DOORS[2])) return null; var ssy2 = -16 * (26 - lz) / 34; if (belowLevel || ssy2 > -8) { belowLevel = ssy2 <= -4; deepLevel = false; return ssy2; } return null; }   /* sand sluice (key-desert) */
            if (lx >= 33 && lx <= 39 && lz >= -8 && lz <= 26) { if (!doorIsOpen(DOORS[3])) return null; var ssy3 = -16 * (26 - lz) / 34; if (belowLevel || ssy3 > -8) { belowLevel = ssy3 <= -4; deepLevel = false; return ssy3; } return null; }   /* service corridor (key-suburb) */
            if (lx >= -24 && lx <= -18 && lz >= -30 && lz <= -16) { var my = -16 - 16 * (-16 - lz) / 14; if (belowLevel || deepLevel || my > -20) { deepLevel = my <= -24; belowLevel = true; return my; } return null; }   /* maintenance stair: the long unkeyed route down */
            if (lx >= -39 && lx <= -34 && lz >= -20 && lz <= -8) { if (!doorIsOpen(DOORS[4])) return null; var dy = -16 - 16 * (-8 - lz) / 12; deepLevel = dy <= -24; belowLevel = true; return dy; }   /* meadow drain (key-meadow) */
            if (lx >= 34 && lx <= 39 && lz >= -20 && lz <= -8) { if (!doorIsOpen(DOORS[5])) return null; var ay = -16 - 16 * (-8 - lz) / 12; deepLevel = ay <= -24; belowLevel = true; return ay; }   /* arctic sluice (key-arctic) */
            if (lx >= 32 && lx <= 37 && lz >= -56 && lz <= -47) { if (!doorIsOpen(DOORS[0])) return null; var by = -16 - 16 * (-47 - lz) / 9; deepLevel = by <= -24; belowLevel = true; return by; }   /* boss-vault deep stair */
            if (deepLevel) {
              if (lx >= -70 && lx <= 70 && lz >= -120 && lz <= -56) return -44;   /* serpent arena floor (water -34) */
              if (lx >= -70 && lx <= 70 && lz > -56 && lz <= -50) {
                if (lx >= -24 && lx <= -18) { if (!doorIsOpen(DOORS[6])) return null; return -44; }   /* ocean portcullis (key-ocean) */
                if (lx >= -40 && lx <= -34) return -44;   /* west breach swim (unkeyed way in) */
                if (lx >= 32 && lx <= 44) return -32 - 12 * (-50 - lz) / 6;   /* boss-gate shore slope */
                return -32;   /* dry shore landing */
              }
              if (lx >= -24 && lx <= -18 && lz > -50 && lz <= -30) return -44;   /* flooded channel */
              if (lx >= -40 && lx <= -18 && lz >= -30 && lz <= -20) return -32;   /* west deep landing */
              if (lx >= 30 && lx <= 44 && lz >= -56 && lz <= -20) return -32;   /* east deep landing */
            }
            if (lx >= 19 && lx <= 37 && lz >= -47 && lz < -38) { if (doorIsOpen(DOORS[0])) { belowLevel = true; return -16; } return null; }   /* boss-vault annex: key-gated */
            if (lx >= -3 && lx <= 3 && lz >= -8 && lz <= 8) {   /* shortcut stair (key-gated) */
              if (!doorIsOpen(DOORS[1])) return null;
              var ssy = -16 * (8 - lz) / 16;
              if (belowLevel || ssy > -1.5) { belowLevel = ssy <= -8; return ssy; }
              return null;
            }
            if (lx >= 26.5 && lx <= 40 && lz >= -38 && lz <= -8) { belowLevel = true; return -16; }
            if (lx >= 16 && lx < 26.5 && lz >= -29 && lz <= -17) { var sy = -((lx - 16) / 10.5) * 16; belowLevel = sy <= -8; return sy; }
            if (lx >= -40 && lx < -26.5 && lz >= -38 && lz <= -8) { belowLevel = true; return -16; }
            if (lx >= -26.5 && lx < -16 && lz >= -29 && lz <= -17) { var wy = ((lx + 16) / 10.5) * 16; belowLevel = wy <= -8; return wy; }
            if (lx >= -26.5 && lx < 26.5 && lz >= -16 && lz <= -8) return belowLevel ? -16 : null;
            if (lx >= -40 && lx <= 40 && lz >= -40 && lz <= 40) { belowLevel = false; deepLevel = false; }
            return null;
          });
        }
        var throneLight = new THREE.PointLight(0xffd9a0, 34, 64, 1.5); throneLight.position.set(0, 10, -24); group.add(throneLight);
        var cryptLight = new THREE.PointLight(0x2affd0, 20, 58, 1.5); cryptLight.position.set(28, -5, -23); group.add(cryptLight);
        var stairLight = new THREE.PointLight(0x2affd0, 16, 32, 1.6); stairLight.position.set(21, -3.5, -23); group.add(stairLight);
        torch(17.0, -3.2, -19.5, Math.PI / 2, 12); torch(17.0, -9.2, -26.5, Math.PI / 2, 12);   /* stairwell wall torches */
        group.userData.motes = buildMotes(group, accent, 40, false);
        buildNameLabel(group, 'DARKREALM KEEP', accent);
      },

      /* ── ORACLE — arcane library / orrery room ── */
      arcaneLibrary: function (group, accent) {
        group.userData.animObjs = [];

        /* --- six arcane pillars in hex ring --- */
        var hexAngles = [0, 60, 120, 180, 240, 300];
        for (var ha = 0; ha < 6; ha++) {
          var hr = hexAngles[ha] * Math.PI / 180;
          var hx = Math.sin(hr) * 22, hz = Math.cos(hr) * 22;
          column(group, accent, hx, hz);
          /* rune panel facing center */
          var runeM = mat(0x080610, accent, 0.16, 0.65, 0.30, true, 0.88);
          glow(runeM, 0.14, ha * 0.75, 0.10);
          var rune  = new THREE.Mesh(new THREE.PlaneGeometry(6, 11), runeM);
          rune.position.set(hx * 1.28, 8, hz * 1.28);
          rune.lookAt(0, 8, 0); group.add(rune);
        }

        /* --- orrery: central armillary sphere --- */
        var orrM    = mat(accent, accent, 0.32, 0.30, 0.60, true, 0.72);
        glow(orrM, 0.28, 0.5, 0.10);
        var orrCore = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), orrM.clone());
        orrCore.position.set(0, 12, 0); group.add(orrCore);
        group.userData.animObjs.push({ mesh: orrCore, axis: 'y', speed: 0.25 });

        /* three tilted orbital rings at different angles */
        var orrRingDefs = [
          { r: 10, t: 0.32, rx: Math.PI/2, ry: 0,          speed: 0.30 },
          { r: 10, t: 0.25, rx: Math.PI/3, ry: Math.PI/4,  speed: -0.22 },
          { r: 12, t: 0.20, rx: Math.PI/5, ry: -Math.PI/6, speed: 0.18 },
        ];
        for (var or = 0; or < orrRingDefs.length; or++) {
          var ord  = orrRingDefs[or];
          var orrR = new THREE.Mesh(
            new THREE.TorusGeometry(ord.r, ord.t, 8, 56),
            orrM.clone()
          );
          orrR.position.set(0, 12, 0);
          orrR.rotation.set(ord.rx, ord.ry, 0);
          group.add(orrR);
          group.userData.animObjs.push({ mesh: orrR, axis: 'y', speed: ord.speed });
        }

        /* --- PLANET ORBS orbiting the orrery (pivot groups) --- */
        var planetDefs = [
          { r: 8,  speed:  0.52, size: 0.55, col: 0x4488ff },
          { r: 11, speed: -0.30, size: 0.42, col: 0xff8844 },
          { r: 14, speed:  0.20, size: 0.70, col: 0x44ff88 },
          { r: 9,  speed: -0.45, size: 0.34, col: 0xee44ff },
        ];
        for (var pdx = 0; pdx < 4; pdx++) {
          var plD    = planetDefs[pdx];
          var plPiv  = new THREE.Group();
          plPiv.position.set(0, 12, 0);
          var plM = mat(plD.col, plD.col, 0.38, 0.55, 0.05, true, 0.88);
          glow(plM, 0.32, pdx * 1.5, 0.10);
          var plMsh = new THREE.Mesh(new THREE.SphereGeometry(plD.size, 10, 8), plM);
          plMsh.position.set(plD.r, 0, 0);
          plPiv.add(plMsh);
          group.add(plPiv);
          group.userData.animObjs.push({ mesh: plPiv, axis: 'y', speed: plD.speed });
        }

        /* --- floating rune orbs (InstancedMesh, 12 orbs) --- */
        var orbGeo = new THREE.SphereGeometry(0.65, 10, 7);
        var orbM   = mat(accent, accent, 0.40, 0.30, 0.05, true, 0.78);
        glow(orbM, 0.34, 1.0, 0.10);
        var orbIM  = new THREE.InstancedMesh(orbGeo, orbM, 12);
        for (var oi = 0; oi < 12; oi++) {
          var oAng = oi * Math.PI / 6;
          var oRad = 18 + (oi % 3) * 4;
          dum.position.set(
            Math.sin(oAng) * oRad,
            4 + (oi % 4) * 4,
            Math.cos(oAng) * oRad
          );
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          orbIM.setMatrixAt(oi, dum.matrix);
        }
        orbIM.instanceMatrix.needsUpdate = true;
        group.add(orbIM);

        /* --- floor runic circle --- */
        var runicM = mat(accent, accent, 0.18, 0.9, 0, true, 0.25);
        glow(runicM, 0.16, 0.2, 0.08);
        for (var rr = 1; rr <= 3; rr++) {
          var rring = new THREE.Mesh(new THREE.RingGeometry(rr*8-0.5, rr*8, 56), runicM.clone());
          rring.rotation.x = -Math.PI/2; rring.position.y = 0.05; rring.renderOrder = 1;
          group.add(rring);
        }

        /* --- star map motes on ceiling (silver) --- */
        group.userData.motes = buildMotes(group, 0xc0c8ff, 70, false);

        /* light shaft from ceiling onto orrery */
        buildShaft(group, 0, 0, 0.3, 2.5, ROOM_H, accent, 0.048);

        /* grand tome on lectern */
        var lM  = mat(0x1a0830, accent, 0.08, 0.60, 0.25);
        var lec = new THREE.Mesh(new THREE.BoxGeometry(3, 3.5, 2), lM);
        lec.position.set(0, 1.75, 22); group.add(lec);
        var bkM = mat(0x080418, accent, 0.06, 0.90, 0);
        var bk  = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.4, 2.2), bkM);
        bk.position.set(0, 3.7, 22); bk.rotation.x = -0.25; group.add(bk);

        /* --- ZODIAC FLOOR INLAY (12 marks on an outer ring) -------------------
           The wide floor annulus between the hex pillars (R=22) and the walls
           (R=40) read empty. A ring of 12 faint glyph-plates at R=30 gives the
           esoteric floor structure. Flat at y≈0.06 → purely visual, walkable. */
        var zMarkGeo = new THREE.PlaneGeometry(2.4, 3.4);
        var zMarkM   = mat(accent, accent, 0.12, 0.9, 0, true, 0.30);
        glow(zMarkM, 0.10, 0.5, 0.06);
        var zMarkIM  = new THREE.InstancedMesh(zMarkGeo, zMarkM, 12);
        for (var zk = 0; zk < 12; zk++) {
          var zA = zk * Math.PI / 6;
          dum.position.set(Math.sin(zA) * 30, 0.06, Math.cos(zA) * 30);
          dum.rotation.set(-Math.PI / 2, 0, -zA);   /* lie flat, face inward */
          dum.updateMatrix();
          zMarkIM.setMatrixAt(zk, dum.matrix);
        }
        zMarkIM.instanceMatrix.needsUpdate = true;
        group.add(zMarkIM);

        /* --- LOW STUDY BENCHES flanking the orrery (seated on the floor) ------
           Two stone benches at x=±26 give the observatory a place to "sit and
           read the sky". Off the +Z spawn→exit centreline, clear of pillars. */
        var benchM = mat(0x120a24, accent, 0.06, 0.85, 0.08);
        [[-26, 4], [26, 4]].forEach(function (bp) {
          var seat = new THREE.Mesh(new THREE.BoxGeometry(3, 1.1, 9), benchM.clone());
          seat.position.set(bp[0], 0.85, bp[1]); group.add(seat);
          var legG = new THREE.BoxGeometry(2.6, 0.9, 1.0);
          [-3.4, 3.4].forEach(function (lz) {
            var leg = new THREE.Mesh(legG, benchM.clone());
            leg.position.set(bp[0], 0.45, bp[1] + lz); group.add(leg);
          });
        });

        /* TOOLS — ORACLE's research & intelligence stations (front, before exit) */
        buildToolRow(group, accent, ['RESEARCH', 'SCRY', 'FORECAST', 'ANALYZE', 'DECODE'], 30, 0);

        buildNameLabel(group, 'ORACLE', accent);
      },

      /* ── TURTLE — art studio / museum ── */
      /* ── ORACLE — OBSERVATORY (2026-10-23, owner: "ORACLE observatory with telescopes"; TURTLE spec: triple-lens array,
         observation chairs, holo star-map table, starfield dome). Keeps the whole arcane room (pillars, runes, orrery) and adds the
         instruments; a separate builder so the castle (which reuses arcaneLibrary) does not get telescopes. Units = room units. ── */
      observatory: function (group, accent) {
        propBuilders.arcaneLibrary(group, accent);
        var anim = group.userData.animObjs || (group.userData.animObjs = []);
        var steel = mat(0x1a1d24, 0x000000, 0, 0.35, 0.75), brass = mat(0x8a6a2a, 0x3a2a08, 0.12, 0.30, 0.85), lens = mat(0x0a1420, accent, 0.45, 0.05, 0.2, true, 0.85);
        /* telescope array: rotating mount at the back wall, three tubes tilted up toward the dome */
        var mount = new THREE.Group(); mount.position.set(0, 0, -30); group.add(mount);
        var base = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, 3, 24), steel); base.position.y = 1.5; mount.add(base);
        var ring = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.25, 8, 40), brass); ring.rotation.x = Math.PI / 2; ring.position.y = 3.05; mount.add(ring);
        var yoke = new THREE.Group(); yoke.position.y = 3; mount.add(yoke); anim.push({ mesh: yoke, axis: 'y', speed: 0.06 });
        [-1.5, 0, 1.5].forEach(function (sx, i) {
          var tilt = new THREE.Group(); tilt.position.set(sx * 2.4, 4 + (i === 1 ? 1 : 0), 0); tilt.rotation.x = -0.9; yoke.add(tilt);
          var L = i === 1 ? 16 : 12,   /* fits ROOM_H 22: top ~ 3 + 5 + 16*cos(0.9) = 18 */ r = i === 1 ? 1.5 : 1.0;
          var tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, L, 20), steel); tube.position.y = L / 2; tilt.add(tube);
          var band = new THREE.Mesh(new THREE.TorusGeometry(r * 1.22, 0.18, 6, 24), brass); band.rotation.x = Math.PI / 2; band.position.y = L * 0.3; tilt.add(band);
          var glass = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 20), lens); glass.rotation.x = -Math.PI / 2; glass.position.y = L + 0.02; tilt.add(glass);
        });
        var post = new THREE.Mesh(new THREE.BoxGeometry(1.2, 6, 1.2), steel); post.position.set(0, 3, 0); yoke.add(post);
        /* observation chairs between the pillars, facing the array */
        [[-12, -14], [12, -14], [-16, -2], [16, -2]].forEach(function (c) {
          var ch = new THREE.Group(); ch.position.set(c[0], 0, c[1]); ch.lookAt(0, 0, -30); group.add(ch);
          var seat = new THREE.Mesh(new THREE.BoxGeometry(3, 0.8, 3), steel); seat.position.y = 2; ch.add(seat);
          var back = new THREE.Mesh(new THREE.BoxGeometry(3, 3.4, 0.6), steel); back.position.set(0, 3.6, -1.3); back.rotation.x = -0.45; ch.add(back);
          var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 2, 10), brass); stem.position.y = 1; ch.add(stem);
        });
        /* holo star-map table */
        var tbl = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 0.6, 32), steel); tbl.position.set(14, 3.4, 12); group.add(tbl);
        var leg = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.0, 3.1, 16), brass); leg.position.set(14, 1.55, 12); group.add(leg);
        var mapM = mat(0x050a14, accent, 0.5, 0.2, 0.1, true, 0.55); glow(mapM, 0.35, 0.3, 0.12);
        var holo = new THREE.Mesh(new THREE.SphereGeometry(3, 18, 12), mapM); holo.position.set(14, 7.5, 12); group.add(holo); anim.push({ mesh: holo, axis: 'y', speed: 0.35 });
        /* starfield dome overhead */
        var sp = [], n = 260; for (var k = 0; k < n; k++) { var u = Math.random() * Math.PI * 2, v = Math.random() * 0.5 * Math.PI, R = 34; sp.push(Math.cos(u) * Math.cos(v) * R, 14 + Math.sin(v) * 7, Math.sin(u) * Math.cos(v) * R); }   /* under the 22-unit ceiling */
        var sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
        var stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xe8f0ff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false })); group.add(stars);
        anim.push({ mesh: stars, axis: 'y', speed: 0.01 });
        /* OBSERVATORY IDENTITY (2026-11-30, Israel's reference): star-dome ceiling with a radial
           sunburst centre, sacred-geometry floor rings, teal glow with warm lantern accents.
           Sacred geometry only — concentric rings + star-polygon spokes, no occult styling. */
        var teal = 0x2fe8d8, tealM = mat(0x062a2a, teal, 0.85, 0.3, 0.1, true, 0.9);
        var idKeep = group.userData.observatoryIdentity = [mount, stars];   /* K34 hall load keeps the telescope + identity (2026-11-30 finalization) */
        /* sunburst dome disc: canvas radial rays around a bright centre, hung under the ceiling */
        var cv = document.createElement('canvas'); cv.width = cv.height = 256;
        var cx2 = cv.getContext('2d'); cx2.fillStyle = '#04202a'; cx2.fillRect(0, 0, 256, 256);
        cx2.translate(128, 128);
        for (var ri = 0; ri < 48; ri++) { var ra = ri / 48 * Math.PI * 2; cx2.strokeStyle = ri % 2 ? 'rgba(47,232,216,0.55)' : 'rgba(160,255,240,0.85)'; cx2.lineWidth = ri % 2 ? 2 : 3; cx2.beginPath(); cx2.moveTo(Math.cos(ra) * 14, Math.sin(ra) * 14); cx2.lineTo(Math.cos(ra) * 118, Math.sin(ra) * 118); cx2.stroke(); }
        [34, 62, 92, 118].forEach(function (rr) { cx2.strokeStyle = 'rgba(47,232,216,0.8)'; cx2.lineWidth = 2; cx2.beginPath(); cx2.arc(0, 0, rr, 0, Math.PI * 2); cx2.stroke(); });
        var grd = cx2.createRadialGradient(0, 0, 0, 0, 0, 30); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.4, 'rgba(160,255,240,0.9)'); grd.addColorStop(1, 'rgba(47,232,216,0)');
        cx2.fillStyle = grd; cx2.beginPath(); cx2.arc(0, 0, 30, 0, Math.PI * 2); cx2.fill();
        var sunTex = new THREE.CanvasTexture(cv); if (THREE.SRGBColorSpace) sunTex.colorSpace = THREE.SRGBColorSpace;
        var domeDisc = new THREE.Mesh(new THREE.CircleGeometry(26, 48), new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, opacity: 0.95, depthWrite: false }));
        domeDisc.rotation.x = Math.PI / 2; domeDisc.position.set(0, 21.4, -8); domeDisc.renderOrder = 2; group.add(domeDisc); idKeep.push(domeDisc);
        var domeRim = new THREE.Mesh(new THREE.TorusGeometry(26, 0.35, 8, 64), tealM); domeRim.rotation.x = Math.PI / 2; domeRim.position.set(0, 21.4, -8); group.add(domeRim); idKeep.push(domeRim);
        /* sacred-geometry floor rings around the telescope axis: concentric rings + 8 spokes */
        [6, 10, 15, 21].forEach(function (rr, i2) {
          var fr = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.16, 6, 72), tealM);
          fr.rotation.x = Math.PI / 2; fr.position.set(0, 0.12 + i2 * 0.02, -8); group.add(fr); idKeep.push(fr);
        });
        for (var si = 0; si < 8; si++) {
          var sa = si / 8 * Math.PI * 2;
          var spoke = new THREE.Mesh(new THREE.BoxGeometry(15, 0.1, 0.35), tealM);
          spoke.position.set(Math.cos(sa) * 13.5, 0.14, -8 + Math.sin(sa) * 13.5); spoke.rotation.y = -sa; group.add(spoke); idKeep.push(spoke);
        }
        var floorCore = new THREE.Mesh(new THREE.CircleGeometry(3.2, 32), tealM); floorCore.rotation.x = -Math.PI / 2; floorCore.position.set(0, 0.16, -8); group.add(floorCore); idKeep.push(floorCore);
        /* warm lantern accents on stands between the pillars */
        var warmM = mat(0x2a1806, 0xffa63c, 0.9, 0.4, 0.1, true, 0.95);
        [[-22, -18], [22, -18], [-22, 6], [22, 6]].forEach(function (lp) {
          var stand = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 5, 8), steel); stand.position.set(lp[0], 2.5, lp[1]); group.add(stand);
          var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 8), warmM); lamp.position.set(lp[0], 5.6, lp[1]); group.add(lamp);
          var cap = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.8, 8), brass); cap.position.set(lp[0], 6.6, lp[1]); group.add(cap); idKeep.push(stand, lamp, cap);
        });
      },

      /* ── QUILL — LIBRARY hero (2026-10-23, TURTLE spec): the Quill Tree, branches holding floating glowing scrolls. Wraps scriptorium. ── */
      library: function (group, accent) {
        propBuilders.scriptorium(group, accent);
        var anim = group.userData.animObjs || (group.userData.animObjs = []);
        var bark = mat(0x2a1d16, 0x000000, 0, 0.9, 0.05), scrollM = mat(0xf2e6c8, accent, 0.4, 0.6, 0.0);
        var tree = new THREE.Group(); tree.position.set(0, 0, -22); group.add(tree);
        var trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.2, 12, 9), bark); trunk.position.y = 6; tree.add(trunk);
        for (var b = 0; b < 6; b++) {
          var a0 = b * Math.PI / 3, br = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.6, 8, 6), bark);
          br.position.set(Math.cos(a0) * 3, 13, Math.sin(a0) * 3); br.rotation.set(Math.sin(a0) * 0.9, 0, -Math.cos(a0) * 0.9); tree.add(br);
          var sc = new THREE.Group(); sc.position.set(Math.cos(a0) * 6.5, 16 + (b % 2) * 1.2, Math.sin(a0) * 6.5); tree.add(sc);
          var roll = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.6, 10), scrollM); roll.rotation.z = Math.PI / 2; sc.add(roll);
          anim.push({ mesh: sc, axis: 'y', speed: 0.4 + b * 0.05 });
        }
        var crown = new THREE.Mesh(new THREE.IcosahedronGeometry(5.5, 0), mat(0x1a3a26, accent, 0.18, 0.8, 0.0)); crown.position.y = 17.5; crown.scale.y = 0.55; tree.add(crown);
        /* FLOATING SWIVEL BOOKCASES (owner ref 2026-10-23: tall library, book-filled blocks hanging in the air, slowly turning) */
        var shelfM = mat(0x3a2414, 0x000000, 0, 0.85, 0.05), spineCols = [0x7a2e2e, 0x2e4a7a, 0x6a5a2a, 0x2e6a4a, 0x5a2e6a, 0xb98cff];
        [[-26, -8, 12], [26, -12, 15], [-24, 18, 16], [24, 16, 11], [0, 26, 17]].forEach(function (c, k) {
          var piv = new THREE.Group(); piv.position.set(c[0], c[2], c[1]); group.add(piv);
          var bc = new THREE.Group(); piv.add(bc);
          /* open double-sided frame: centre spine panel, uprights, top/bottom rails, boards under each row */
          var spinePanel = new THREE.Mesh(new THREE.BoxGeometry(7, 6, 0.18), shelfM); bc.add(spinePanel);
          [-3.35, 3.35].forEach(function (fx) { var up = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 2.2), shelfM); up.position.x = fx; bc.add(up); });
          [-2.85, 2.85].forEach(function (fy) { var rail = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 2.2), shelfM); rail.position.y = fy; bc.add(rail); });
          for (var row = 0; row < 3; row++) {
            var seatY = -2.5 + row * 1.9;
            var board = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.18, 2.0), shelfM); board.position.y = seatY - 0.09; bc.add(board);
            for (var bk = 0; bk < 9; bk++) {
              var bh = 1.1 + ((bk * 7 + row * 3) % 4) * 0.09, spine = new THREE.Mesh(new THREE.BoxGeometry(0.62, bh, 0.7), mat(spineCols[(bk + row + k) % 6], spineCols[(bk + row) % 6], 0.12, 0.7, 0.05));
              spine.position.set(-2.9 + bk * 0.72, seatY + bh / 2, 0.55); bc.add(spine);
              var back = spine.clone(); back.position.z = -0.55; bc.add(back);
            }
          }
          var halo = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.08, 6, 36), mat(accent, accent, 0.5, 0.3, 0.2, true, 0.6)); halo.rotation.x = Math.PI / 2; halo.position.y = -3.6; bc.add(halo);
          anim.push({ mesh: bc, axis: 'y', speed: 0.12 + k * 0.03 * (k % 2 ? -1 : 1) });
        });
      },

      /* ── TURTLE — MUSEUM hero (2026-10-23, TURTLE spec): "Genesis", a faceted sculpture rotating on a gold-rimmed plinth. Wraps artStudio. ── */
      museum: function (group, accent) {
        propBuilders.artStudio(group, accent);
        var anim = group.userData.animObjs || (group.userData.animObjs = []);
        var plinth = new THREE.Mesh(new THREE.CylinderGeometry(6, 7, 2.4, 6), mat(0x0a0a0a, 0x000000, 0, 0.4, 0.6)); plinth.position.set(0, 1.2, -18); group.add(plinth);
        var rim = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.25, 6, 6), mat(0xd4af37, 0x6a5010, 0.3, 0.3, 0.9)); rim.rotation.x = Math.PI / 2; rim.position.set(0, 2.45, -18); group.add(rim);
        var gen = new THREE.Group(); gen.position.set(0, 2.4, -18); group.add(gen); anim.push({ mesh: gen, axis: 'y', speed: 0.18 });
        var gm = mat(0x10302c, accent, 0.35, 0.25, 0.55);
        var g1 = new THREE.Mesh(new THREE.OctahedronGeometry(4.2, 0), gm); g1.position.y = 8; g1.scale.set(0.8, 1.6, 0.8); gen.add(g1);
        var g2 = new THREE.Mesh(new THREE.TetrahedronGeometry(2.6, 0), mat(0xd4af37, 0x6a5010, 0.35, 0.3, 0.9)); g2.position.set(0, 15.2, 0); gen.add(g2);
        var g3 = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.3, 6, 7), gm); g3.position.y = 8; g3.rotation.x = 1.1; gen.add(g3);
        var spot = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.2, 6, 40), mat(0xd4af37, 0xd4af37, 0.5, 0.3, 0.6)); spot.rotation.x = Math.PI / 2; spot.position.set(0, 20.5, -18); group.add(spot);
        /* LISTENING RING (owner ref 2026-10-23): the studio's collaborative listening room - 7 coloured wedges round a dark centre;
           stand on it and press L (world-listening-room.js reads global.__listeningRing). */
        var lr = new THREE.Group(); lr.position.set(18, 0.05, 14); lr.userData.radius = 9; group.add(lr);
        [0xe0457b, 0x2fb7c9, 0xf06a8a, 0xf0a03a, 0x6fd39a, 0x5a7cf0, 0xb45af0].forEach(function (c, k) {
          var w = new THREE.Mesh(new THREE.RingGeometry(3.2, 7, 12, 1, k * 2 * Math.PI / 7 + 0.03, 2 * Math.PI / 7 - 0.06), mat(c, c, 0.45, 0.5, 0.1, true, 0.75));
          w.rotation.x = -Math.PI / 2; w.position.y = 0.06; lr.add(w);
        });
        var core = new THREE.Mesh(new THREE.CircleGeometry(3, 32), mat(0x0d1226, accent, 0.25, 0.4, 0.2)); core.rotation.x = -Math.PI / 2; core.position.y = 0.08; lr.add(core);
        var wave = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.08, 6, 40), mat(0x2fb7c9, 0x2fb7c9, 0.5, 0.3, 0.2)); wave.position.y = 2.2; lr.add(wave); anim.push({ mesh: wave, axis: 'y', speed: 0.8 });
        global.__listeningRing = lr;
      },

      artStudio: function (group, accent) {
        group.userData.animObjs = [];

        /* --- GALLERY COLUMNS (owner ask #1: pillars OFF the paintings) ---------
           Real museum columns, placed ONLY in the four corners so they frame the
           hall without ever standing in front of wall art. The wall paintings sit
           on the back wall (z=-39), the two side walls, and the left-wall FLUX
           piece (x=-40, z=0); corner columns at (±32, ±32) are well inboard of
           every artwork and never break a viewer's sightline to a canvas. */
        column(group, accent, -32, -32);
        column(group, accent,  32, -32);
        column(group, accent, -32,  32);
        column(group, accent,  32,  32);

        /* --- skylight shafts (moved to sit ABOVE the corner columns / centre,
           pulled off the wall lines so they never wash over a painting) --------- */
        buildShaft(group, -32, -32, 0.5, 3,   ROOM_H, 0xfffae8, 0.048);
        buildShaft(group,  32, -32, 0.5, 3,   ROOM_H, 0xfff8e0, 0.048);
        buildShaft(group,   0,   0, 0.6, 3.5, ROOM_H, 0xfffae8, 0.055);  /* over the central exhibit */

        /* --- InstancedMesh gallery frames (10, two walls) --- */
        var frmGeo = new THREE.BoxGeometry(9.5, 7.5, 0.5);
        var frmM   = mat(0x1a1010, accent, 0.06, 0.80, 0.10);
        var frmIM  = new THREE.InstancedMesh(frmGeo, frmM, 10);
        var artColors = [0xff3366, 0x33ccff, 0xffcc00, 0x66ff66, 0xff6600,
                         0xcc33ff, 0x00ffcc, 0xff9900, 0x3399ff, 0xff6699];
        var artGeo = new THREE.PlaneGeometry(8.5, 6.5);
        for (var frm = 0; frm < 5; frm++) {
          /* back wall frames */
          dum.position.set(-26 + frm * 13, 10, -ROOM_D/2 + 1.0);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          frmIM.setMatrixAt(frm, dum.matrix);
          var aM = mat(artColors[frm], artColors[frm], 0.16, 0.95, 0);
          glow(aM, 0.14, frm * 0.7, 0.08);
          var art = new THREE.Mesh(artGeo, aM);
          art.position.set(-26 + frm*13, 10, -ROOM_D/2 + 1.28); group.add(art);
          /* side wall frames */
          dum.position.set(-26 + frm*13, 10, ROOM_D/2 - 1.0);
          dum.rotation.set(0, Math.PI, 0); dum.updateMatrix();
          frmIM.setMatrixAt(frm + 5, dum.matrix);
          var aM2 = mat(artColors[frm+5], artColors[frm+5], 0.15, 0.95, 0);
          glow(aM2, 0.12, frm * 0.6 + 1.2, 0.08);
          var art2 = new THREE.Mesh(artGeo, aM2);
          art2.position.set(-26 + frm*13, 10, ROOM_D/2 - 1.28); art2.rotation.y = Math.PI;
          group.add(art2);
        }
        frmIM.instanceMatrix.needsUpdate = true;
        group.add(frmIM);

        /* --- hero easel --- */
        var eM   = mat(0x1a0e00, accent, 0.07, 0.75, 0.05);
        var legs = [[-2, 2, 0], [2, 2, 0], [0, -2, 0]];
        for (var ll = 0; ll < 3; ll++) {
          var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 11, 6), eM.clone());
          leg.position.set(legs[ll][0], 5.5, legs[ll][1] - 8);
          leg.rotation.z = legs[ll][0] * 0.12; group.add(leg);
        }
        var cvsM = mat(0xfaf4ee, accent, 0.04, 1, 0);
        var cvs  = new THREE.Mesh(new THREE.PlaneGeometry(9, 11), cvsM);
        cvs.position.set(0, 8.5, -8.5); group.add(cvs);
        /* paint smears on canvas */
        var smearCols = [0xff3366, 0x33ffcc, 0xffcc00, 0x6633ff, 0xff6600, 0x00ccff, 0xff00aa, 0xaaff00];
        for (var sm = 0; sm < smearCols.length; sm++) {
          var smM = mat(smearCols[sm], smearCols[sm], 0.22, 0.9, 0, true, 0.72);
          glow(smM, 0.20, sm * 0.55, 0.08);
          var smR = new THREE.Mesh(new THREE.PlaneGeometry(1.4 + Math.random()*1.8, 1+Math.random()*1.4), smM);
          smR.position.set(-4 + sm * 1.1, 7 + Math.random()*4, -8.38); group.add(smR);
        }

        /* ══ HERO FLOATING CENTRAL EXHIBIT (owner ask #3) ════════════════════════
           THE centerpiece of the museum, dead-centre at (0,0) — forward of the
           +Z spawn (z=+28) and 40u clear of the exit portal (z=+40), so it never
           blocks the spawn→exit path. Sized to the 80×80×22 room: a low pedestal
           + a floating, slowly-rotating holographic artifact caged in a glass
           vitrine, lit from a ceiling skylight coffer above. Player walks a full
           360° around it. Rotation + bob run active-room-only (see animObjs). */

        /* pedestal / plinth (stepped, museum-style) */
        var pedM = mat(0x14100a, accent, 0.06, 0.55, 0.35);
        var pedBase = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.2, 1.2, 24), pedM.clone());
        pedBase.position.set(0, 0.6, 0); group.add(pedBase);
        var pedMid  = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.4, 2.6, 24), pedM.clone());
        pedMid.position.set(0, 2.5, 0); group.add(pedMid);
        var pedCapM = mat(accent, accent, 0.20, 0.35, 0.55);
        glow(pedCapM, 0.16, 0.4, 0.10);
        var pedCap  = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 3.6, 0.5, 24), pedCapM);
        pedCap.position.set(0, 4.05, 0); group.add(pedCap);

        /* emerald hologram base disc glowing up into the artifact */
        var holoDiscM = new THREE.MeshBasicMaterial({
          color: accent, transparent: true, opacity: 0.22,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
        var holoDisc = new THREE.Mesh(new THREE.CircleGeometry(3.4, 24), holoDiscM);
        holoDisc.rotation.x = -Math.PI/2; holoDisc.position.set(0, 4.35, 0);
        holoDisc.renderOrder = 1; group.add(holoDisc);

        /* the FLOATING holographic sculpture (crossed torii + faceted emerald core) */
        var sculM   = mat(accent, accent, 0.20, 0.30, 0.60);
        var sculGrp = new THREE.Group();
        sculGrp.position.set(0, 11.0, 0);        /* hovers mid-air above the plinth */
        var s1 = new THREE.Mesh(new THREE.TorusGeometry(3.0, 0.42, 10, 32), sculM.clone());
        glow(s1.material, 0.18, 0.3, 0.12);
        s1.rotation.x = Math.PI/2; sculGrp.add(s1);
        var s2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.34, 10, 28), sculM.clone());
        glow(s2.material, 0.18, 1.1, 0.12);
        s2.rotation.x = Math.PI/4; sculGrp.add(s2);
        var coreM = mat(accent, accent, 0.42, 0.20, 0.05);
        glow(coreM, 0.34, 1.6, 0.14);
        var s3 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 1), coreM);
        sculGrp.add(s3);
        group.add(sculGrp);
        /* slow spin + gentle vertical bob — active-room-only */
        group.userData.animObjs.push({ mesh: sculGrp, axis: 'y', speed: 0.34, bobAmp: 0.9, bobSpeed: 0.7, baseY: 11.0 });

        /* upward hologram beam (soft emerald cone hugging the artifact) */
        buildShaft(group, 0, 0, 0.7, 3.2, 15, accent, 0.045);

        /* GLASS VITRINE / display case — thin emerald-edged cylinder enclosing it.
           Additive + no depth-write so it never occludes the exhibit or the view. */
        var vitM = new THREE.MeshBasicMaterial({
          color: accent, transparent: true, opacity: 0.055,
          depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        });
        var vitrine = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.0, 12.5, 20, 1, true), vitM);
        vitrine.position.set(0, 10.6, 0); group.add(vitrine);
        /* vitrine cap + base rings (glowing emerald edges) */
        var vRingM = mat(accent, accent, 0.24, 0.35, 0.5);
        glow(vRingM, 0.20, 0.9, 0.12);
        var vTop = new THREE.Mesh(new THREE.TorusGeometry(5.0, 0.14, 8, 32), vRingM.clone());
        vTop.rotation.x = Math.PI/2; vTop.position.set(0, 16.85, 0); group.add(vTop);
        var vBot = new THREE.Mesh(new THREE.TorusGeometry(5.0, 0.14, 8, 32), vRingM.clone());
        vBot.rotation.x = Math.PI/2; vBot.position.set(0, 4.35, 0); group.add(vBot);

        /* small pedestal LABEL plate (facing +Z toward the spawn/approach) */
        var exLbl = textLabel('◈  PRIMA OPERA  ◈', 6.2, 1.55, accent, 40, 'TURTLE · Central Exhibit');
        exLbl.position.set(0, 5.6, 4.5); group.add(exLbl);

        /* CEILING FEATURE — coffered emerald skylight panel directly above the
           exhibit, so the piece reads as lit from a gallery skylight. */
        var skyPanM = mat(0x05100e, accent, 0.14, 0.85, 0.05, true, 0.9);
        glow(skyPanM, 0.12, 0.2, 0.08);
        var skyPan = new THREE.Mesh(new THREE.BoxGeometry(16, 0.4, 16), skyPanM);
        skyPan.position.set(0, ROOM_H - 0.25, 0); group.add(skyPan);
        var skyGlowM = new THREE.MeshBasicMaterial({
          color: accent, transparent: true, opacity: 0.16,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
        var skyGlow = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), skyGlowM);
        skyGlow.rotation.x = Math.PI/2; skyGlow.position.set(0, ROOM_H - 0.5, 0);
        skyGlow.renderOrder = 1; group.add(skyGlow);
        /* coffered grid lines on the skylight */
        var cofM = mat(accent, accent, 0.22, 0.4, 0.5);
        glow(cofM, 0.18, 1.3, 0.10);
        for (var cf = -1; cf <= 1; cf++) {
          var cfBarH = new THREE.Mesh(new THREE.BoxGeometry(16, 0.22, 0.3), cofM.clone());
          cfBarH.position.set(0, ROOM_H - 0.45, cf * 5); group.add(cfBarH);
          var cfBarV = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 16), cofM.clone());
          cfBarV.position.set(cf * 5, ROOM_H - 0.45, 0); group.add(cfBarV);
        }

        /* floor paint spots (instanced) */
        var spotGeo = new THREE.CircleGeometry(1.2, 8);
        var spotCols2 = [0xff0044, 0x00ccff, 0xffee00, 0x00ff88, 0xff6600, 0x8800ff, 0xff4488, 0x44aaff];
        for (var sp = 0; sp < 8; sp++) {
          var spM = new THREE.MeshBasicMaterial({
            color: spotCols2[sp], transparent: true, opacity: 0.28 + Math.random()*0.15,
            depthWrite: false, blending: THREE.AdditiveBlending,
          });
          var spm = new THREE.Mesh(spotGeo, spM);
          spm.rotation.x = -Math.PI/2;
          spm.position.set(-28 + sp * 8 + Math.random()*4, 0.04, 10 + Math.random()*8);
          spm.renderOrder = 1; group.add(spm);
        }

        /* pigment cans */
        var canCols = [0xff0044, 0x00ccff, 0xffee00, 0xff6600, 0x8800ff];
        for (var can = 0; can < 5; can++) {
          var cM2 = mat(canCols[can], canCols[can], 0.28, 0.85, 0);
          glow(cM2, 0.24, can * 0.5, 0.10);
          var cn  = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 1.2, 8), cM2);
          cn.position.set(-18 + can * 6, 0.6, 14); group.add(cn);
        }

        /* --- PALETTE TABLE (mixing station, center-left) --- */
        var palTblM = mat(0x1a0e00, accent, 0.05, 0.80, 0.04);
        var palTbl  = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 5), palTblM);
        palTbl.position.set(-16, 0.5, 18); group.add(palTbl);
        /* palette board */
        var palBrdM = mat(0xf4ede0, 0xf4ede0, 0.03, 1, 0);
        var palBrd  = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.12, 10), palBrdM);
        palBrd.position.set(-16, 1.06, 18); group.add(palBrd);
        /* paint daubs (InstancedMesh, 8 colour blobs on palette) */
        var daubCols = [0xff0044, 0x00ccff, 0xffee00, 0x00ff88, 0xff6600, 0x8800ff, 0xffffff, 0xff66aa];
        var daubGeo  = new THREE.CircleGeometry(0.55, 8);
        for (var db = 0; db < 8; db++) {
          var dbM = new THREE.MeshBasicMaterial({ color: daubCols[db], transparent: true, opacity: 0.85, depthWrite: false });
          var dbA = db * Math.PI * 2 / 8;
          var dbl = new THREE.Mesh(daubGeo, dbM);
          dbl.rotation.x = -Math.PI/2;
          dbl.position.set(-16 + Math.sin(dbA)*2.2, 1.13, 18 + Math.cos(dbA)*2.2);
          dbl.renderOrder = 2; group.add(dbl);
        }

        /* --- REFERENCE WALL (right wall, mood board) --- */
        var refCols = [0xff3366, 0xffcc00, 0x33ffcc, 0x9966ff, 0xff9900, 0x3399ff];
        for (var rf = 0; rf < 6; rf++) {
          var rfM = mat(refCols[rf], refCols[rf], 0.14, 0.92, 0, true, 0.70);
          glow(rfM, 0.12, rf * 0.5, 0.07);
          var rfP = new THREE.Mesh(new THREE.PlaneGeometry(5.5 + (rf%2)*2, 7), rfM);
          rfP.rotation.y = -Math.PI/2;
          rfP.position.set(ROOM_W/2 - 0.6, 8 + (rf%3-1)*3, -22 + rf * 9);
          group.add(rfP);
        }

        /* --- DROP-CLOTH under the easel (grounds the hero, fills empty floor) --
           A paint-spattered canvas sheet beneath the easel/sculpture zone. Flat
           at y≈0.03 → walkable, purely visual. */
        var clothM = new THREE.MeshBasicMaterial({
          color: 0xe8e0d2, transparent: true, opacity: 0.32, depthWrite: false,
        });
        var cloth  = new THREE.Mesh(new THREE.PlaneGeometry(20, 16), clothM);
        cloth.rotation.x = -Math.PI / 2;
        cloth.position.set(-2, 0.03, -6); cloth.renderOrder = 1; group.add(cloth);
        /* a few colour splatters on the cloth (instanced circles) */
        var splGeo  = new THREE.CircleGeometry(0.9, 8);
        var splCols = [0xff3366, 0x33ccff, 0xffcc00, 0x66ff66, 0xff6600, 0x9966ff];
        /* white base material — per-instance colour comes from setColorAt() below
           (InstancedMesh.instanceColor multiplies the base, no vertexColors needed) */
        var splIM   = new THREE.InstancedMesh(
          splGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }), 6
        );
        var splC = new THREE.Color();
        for (var sc2 = 0; sc2 < 6; sc2++) {
          dum.position.set(-9 + sc2 * 3, 0.04, -10 + (sc2 % 3) * 5);
          dum.rotation.set(-Math.PI / 2, 0, sc2); dum.scale.set(1 + (sc2 % 2) * 0.5, 1, 1);
          dum.updateMatrix();
          splIM.setMatrixAt(sc2, dum.matrix);
          splIM.setColorAt(sc2, splC.setHex(splCols[sc2]));
        }
        dum.scale.set(1, 1, 1);   /* reset shared scratch scale */
        splIM.instanceMatrix.needsUpdate = true;
        if (splIM.instanceColor) splIM.instanceColor.needsUpdate = true;
        group.add(splIM);

        /* --- GALLERY VIEWING BENCHES (two, seated on floor, flank the walk) ----
           Museum-style upholstered benches at x=±22 to view the wall art. Clear
           of the +Z spawn→exit centreline and all hero props. */
        var gBenchM = mat(0x161008, accent, 0.05, 0.85, 0.06);
        var gBTopM  = mat(0x241a10, accent, 0.05, 0.9, 0.02);
        [[-22, 20], [22, 20]].forEach(function (bp) {
          var bBase = new THREE.Mesh(new THREE.BoxGeometry(9, 1.0, 3), gBenchM.clone());
          bBase.position.set(bp[0], 0.5, bp[1]); group.add(bBase);
          var bTop  = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.5, 3.2), gBTopM.clone());
          bTop.position.set(bp[0], 1.25, bp[1]); group.add(bTop);
        });

        /* ══ GALLERY LIGHTING (owner ask #2) ═════════════════════════════════════
           Static gallery-style spotlights that GRAZE each wall of art plus a warm
           downlight on the central exhibit, and a soft ambient lift so the hall
           reads bright-but-cinematic (not dim, not blown out). All lights are
           children of the room group → they dispose with the room. No per-frame
           light churn: positions/targets are set once here. */

        /* soft ambient lift — brings the whole hall up off "dim" */
        group.add(new THREE.AmbientLight(0xdfeee9, 0.30));
        /* warm hemisphere: gallery ceiling wash from above, cool floor bounce */
        group.add(new THREE.HemisphereLight(0xfff4e0, 0x0a1614, 0.35));

        /* helper: a downward gallery spot aimed at a wall point */
        function galSpot(px, py, pz, tx, ty, tz, colr, inten, ang) {
          var sp = new THREE.SpotLight(colr, inten, 60, ang || 0.6, 0.45, 1.2);
          sp.position.set(px, py, pz);
          sp.target.position.set(tx, ty, tz);
          group.add(sp);
          group.add(sp.target);   /* target must be in the graph; disposes with room */
          return sp;
        }

        /* BACK-WALL gallery run (5 frames at z≈-39, x=-26..26, y=10) */
        for (var bl = 0; bl < 5; bl++) {
          var bx = -26 + bl * 13;
          galSpot(bx, ROOM_H - 1.5, -30, bx, 10, -ROOM_D/2 + 1.0, 0xfff2dc, 0.85, 0.55);
        }
        /* SIDE-WALL gallery run (5 frames at z≈+39) */
        for (var sl = 0; sl < 5; sl++) {
          var sx = -26 + sl * 13;
          galSpot(sx, ROOM_H - 1.5, 30, sx, 10, ROOM_D/2 - 1.0, 0xfff2dc, 0.80, 0.55);
        }
        /* LEFT-WALL FLUX hero painting (hangArt hangs it at x=-40, z=0, y≈8.4) */
        galSpot(-30, ROOM_H - 1.0, 0, -ROOM_W/2 + 0.6, 8.4, 0, 0xfff6e6, 1.10, 0.5);
        /* RIGHT-WALL reference/mood board */
        galSpot(30, ROOM_H - 1.5, 0, ROOM_W/2 - 0.6, 9, 0, 0xeef6ff, 0.70, 0.6);
        /* CENTRAL EXHIBIT downlight — emerald-warm key from the skylight coffer */
        galSpot(0, ROOM_H - 1.0, 0, 0, 8, 0, accent, 1.20, 0.7);
        galSpot(0, ROOM_H - 1.2, 0, 0, 11, 0, 0xfff4e0, 0.90, 0.85);

        /* warm daylight motes */
        group.userData.motes = buildMotes(group, 0xfff8c0, 55, false);

        /* TOOLS — TURTLE's creative/design stations (front of studio) */
        buildToolRow(group, accent, ['PAINT', 'COMPOSE', 'ANIMATE', 'PALETTE', 'RENDER'], 28, 0);

        buildNameLabel(group, 'TURTLE', accent);
      },

      /* ── PIKADON — vault / security room ── */
      vaultRoom: function (group, accent) {
        group.userData.animObjs = [];

        /* --- MASSIVE VAULT DOOR (left wall) --- */
        var vdM  = mat(0x0c0404, accent, 0.16, 0.22, 0.88);
        glow(vdM, 0.14, 0, 0.10);
        var vd   = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 2.2, 32), vdM);
        vd.rotation.z = Math.PI/2; vd.position.set(-ROOM_W/2 + 2, 11, 0); group.add(vd);
        /* vault spokes (8, instanced) */
        var spokGeo = new THREE.BoxGeometry(1.0, 0.55, 20);
        var spokM   = mat(0x1e1e1e, accent, 0.10, 0.40, 0.82);
        var spokIM  = new THREE.InstancedMesh(spokGeo, spokM, 8);
        for (var spk = 0; spk < 8; spk++) {
          dum.position.set(-ROOM_W/2 + 2, 11, 0);
          dum.rotation.set(spk * Math.PI/4, 0, 0); dum.updateMatrix();
          spokIM.setMatrixAt(spk, dum.matrix);
        }
        spokIM.instanceMatrix.needsUpdate = true;
        group.add(spokIM);
        /* vault door rim ring */
        var vRimM = mat(accent, accent, 0.30, 0.30, 0.80);
        glow(vRimM, 0.26, 0.5, 0.10);
        var rimR  = new THREE.Mesh(new THREE.TorusGeometry(11.3, 0.5, 8, 40), vRimM);
        rimR.rotation.z = Math.PI/2; rimR.position.set(-ROOM_W/2 + 1, 11, 0); group.add(rimR);
        /* vault door inner ring (spinning) */
        var vInnerM = mat(0x2a0a08, accent, 0.20, 0.35, 0.75);
        glow(vInnerM, 0.17, 0.8, 0.08);
        var vInner = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.32, 8, 32), vInnerM);
        vInner.rotation.z = Math.PI/2; vInner.position.set(-ROOM_W/2 + 2.5, 11, 0);
        group.add(vInner);
        group.userData.animObjs.push({ mesh: vInner, axis: 'x', speed: 0.30 });

        /* --- THREAT BOARD — full back-wall surveillance monitor array --- */
        var tbBgM = mat(0x080000, 0x140000, 0.05, 0.85, 0.10);
        var tbBg  = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 4, 19, 0.7), tbBgM);
        tbBg.position.set(0, 11.5, -ROOM_D/2 + 0.8); group.add(tbBg);
        /* monitor screens (InstancedMesh, 4×5 = 20) */
        var monGeo  = new THREE.PlaneGeometry(9.5, 6.5);
        var monM    = mat(0x0a0000, 0xff1400, 0.38, 0.80, 0);
        glow(monM, 0.30, 0.4, 0.12);
        var monIM   = new THREE.InstancedMesh(monGeo, monM, 20);
        /* monitor frames (InstancedMesh, 4×5 = 20) */
        var mFrmGeo = new THREE.BoxGeometry(10.2, 7.2, 0.4);
        var mFrmM   = mat(0x1a1a1a, 0x220808, 0.06, 0.30, 0.80);
        var mFrmIM  = new THREE.InstancedMesh(mFrmGeo, mFrmM, 20);
        var mIdx = 0;
        for (var mr = 0; mr < 4; mr++) {
          for (var mc = 0; mc < 5; mc++) {
            dum.position.set(-24 + mc*12, 18.5 - mr*6, -ROOM_D/2 + 1.22);
            dum.rotation.set(0, 0, 0); dum.updateMatrix();
            monIM.setMatrixAt(mIdx, dum.matrix);
            dum.position.set(-24 + mc*12, 18.5 - mr*6, -ROOM_D/2 + 0.98);
            dum.updateMatrix();
            mFrmIM.setMatrixAt(mIdx, dum.matrix);
            mIdx++;
          }
        }
        monIM.instanceMatrix.needsUpdate  = true;
        mFrmIM.instanceMatrix.needsUpdate = true;
        group.add(monIM); group.add(mFrmIM);

        /* --- GOLD INGOT VAULT (right-back, 5×6 stack behind bars) --- */
        var ingotGeo = new THREE.BoxGeometry(3.5, 1.0, 1.8);
        var ingotM   = mat(0xd4a000, 0xffcf00, 0.18, 0.28, 0.75);
        glow(ingotM, 0.15, 1.2, 0.08);
        var ingotIM  = new THREE.InstancedMesh(ingotGeo, ingotM, 30);
        var ingIdx   = 0;
        for (var ig = 0; ig < 5; ig++) {
          for (var il = 0; il < 6; il++) {
            dum.position.set(14 + ig * 4.2, 0.5 + il * 1.1, -22);
            dum.rotation.set(0, 0, 0); dum.updateMatrix();
            ingotIM.setMatrixAt(ingIdx++, dum.matrix);
          }
        }
        ingotIM.instanceMatrix.needsUpdate = true;
        group.add(ingotIM);
        /* ingot spotlight */
        buildShaft(group, 28, -22, 0.2, 4.0, ROOM_H, 0xffd060, 0.045);

        /* --- SECURITY BARS (cage wall between vault and command zone) --- */
        var barGeo = new THREE.CylinderGeometry(0.25, 0.25, ROOM_H, 6);
        var barM   = mat(0x1a1a1a, accent, 0.04, 0.30, 0.85);
        var barIM  = new THREE.InstancedMesh(barGeo, barM, 9);
        for (var br = 0; br < 9; br++) {
          dum.position.set(-8 + br * 5, ROOM_H/2, -10);
          dum.rotation.set(0, 0, 0); dum.updateMatrix();
          barIM.setMatrixAt(br, dum.matrix);
        }
        barIM.instanceMatrix.needsUpdate = true;
        group.add(barIM);
        /* horizontal crossbars (InstancedMesh) */
        var hBarGeo = new THREE.BoxGeometry(44, 0.40, 0.40);
        var hBarM   = mat(0x1a1a1a, accent, 0.04, 0.30, 0.82);
        var hBarIM  = new THREE.InstancedMesh(hBarGeo, hBarM, 4);
        for (var hb = 0; hb < 4; hb++) {
          dum.position.set(12, 3 + hb * 4.5, -10); dum.rotation.set(0,0,0); dum.updateMatrix();
          hBarIM.setMatrixAt(hb, dum.matrix);
        }
        hBarIM.instanceMatrix.needsUpdate = true;
        group.add(hBarIM);

        /* --- COMMAND CONSOLE (center desk with screens) --- */
        var consM  = mat(0x0a0810, accent, 0.12, 0.30, 0.75);
        glow(consM, 0.10, 1.0, 0.08);
        var consFront = new THREE.Mesh(new THREE.BoxGeometry(22, 2, 5), consM);
        consFront.position.set(0, 1, 12); group.add(consFront);
        /* console screens (3, InstancedMesh) */
        var cScrGeo = new THREE.PlaneGeometry(6, 4);
        var cScrM   = mat(accent, accent, 0.40, 0.80, 0);
        glow(cScrM, 0.34, 2.0, 0.10);
        var cScrIM  = new THREE.InstancedMesh(cScrGeo, cScrM, 3);
        for (var cs = 0; cs < 3; cs++) {
          dum.position.set(-8 + cs*8, 5.0, 9.6);
          dum.rotation.set(-0.28, 0, 0); dum.updateMatrix();
          cScrIM.setMatrixAt(cs, dum.matrix);
        }
        cScrIM.instanceMatrix.needsUpdate = true;
        group.add(cScrIM);
        /* operator chairs (InstancedMesh, 3) */
        var chairGeo = new THREE.CylinderGeometry(0.9, 0.7, 2.2, 8);
        var chairM   = mat(0x1a0808, accent, 0.03, 0.85, 0.05);
        var chairIM  = new THREE.InstancedMesh(chairGeo, chairM, 3);
        for (var ch = 0; ch < 3; ch++) {
          dum.position.set(-8 + ch*8, 1.1, 16.5); dum.rotation.set(0,0,0); dum.updateMatrix();
          chairIM.setMatrixAt(ch, dum.matrix);
        }
        chairIM.instanceMatrix.needsUpdate = true;
        group.add(chairIM);

        /* --- BIOMETRIC ARCH at entrance (z ≈ +20) --- */
        var archM = mat(0x1a0a10, accent, 0.20, 0.30, 0.80);
        glow(archM, 0.18, 0.3, 0.10);
        var archLeg = new THREE.BoxGeometry(1.2, 10.5, 1.2);
        var archHdr = new THREE.BoxGeometry(12.6, 1.2, 1.2);
        var aL = new THREE.Mesh(archLeg, archM.clone()); aL.position.set(-5.7, 5.25, 21); group.add(aL);
        var aR = new THREE.Mesh(archLeg, archM.clone()); aR.position.set( 5.7, 5.25, 21); group.add(aR);
        var aH = new THREE.Mesh(archHdr, archM.clone()); aH.position.set(0, 10.8,  21); group.add(aH);
        /* arch glow fill */
        var archFill = new THREE.MeshBasicMaterial({
          color: 0xff0022, transparent: true, opacity: 0.055,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
        var archPl = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 10.2), archFill);
        archPl.position.set(0, 5.1, 21.1); group.add(archPl);
        /* biometric scanner screens */
        var bioScrM = mat(0x00ff88, 0x00ff88, 0.40, 0.90, 0);
        glow(bioScrM, 0.34, 2.5, 0.10);
        [[-5.7, 4, 20.4], [5.7, 4, 20.4]].forEach(function(p) {
          var bs = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.4), bioScrM.clone());
          bs.position.set(p[0], p[1], p[2]); group.add(bs);
        });

        /* --- FLOOR WARNING STRIPES (approach to vault) --- */
        var warnGeo = new THREE.BoxGeometry(ROOM_W - 4, 0.08, 1.2);
        var warnY   = mat(0x888800, 0xffff00, 0.18, 0.90, 0);
        var warnB   = mat(0x080808, 0x000000, 0, 0.95, 0);
        for (var ws2 = 0; ws2 < 10; ws2++) {
          var wm  = (ws2 % 2 === 0) ? warnY : warnB;
          var wp2 = new THREE.Mesh(warnGeo, wm.clone());
          wp2.position.set(0, 0.05, -6 + ws2 * 2.0); group.add(wp2);
        }

        /* --- LASER GRID over vault area --- */
        var laserM   = new THREE.MeshBasicMaterial({
          color: 0xff2244, transparent: true, opacity: 0.07,
          depthWrite: false, blending: THREE.AdditiveBlending,
        });
        var laserGeo = new THREE.PlaneGeometry(ROOM_W - 10, 30);
        for (var lg = 0; lg < 4; lg++) {
          var lp = new THREE.Mesh(laserGeo, laserM.clone());
          lp.rotation.x = -Math.PI/2; lp.position.set(12, 2.5 + lg * 3.5, -15);
          lp.renderOrder = 1; group.add(lp);
        }

        /* --- SURVEILLANCE CAMERAS --- */
        var camM  = mat(0x0a0a0a, accent, 0.09, 0.30, 0.80);
        var cams  = [[16,18,-28], [-16,18,-28], [0,20,20], [28,16,-10], [-28,16,-10]];
        for (var cp = 0; cp < cams.length; cp++) {
          var cc  = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 3), camM.clone());
          cc.position.set(cams[cp][0], cams[cp][1], cams[cp][2]);
          cc.lookAt(0, 4, 0); group.add(cc);
          var indM = mat(0xff0000, 0xff0000, 0.45, 0.9, 0);
          glow(indM, 0.40, cp * 1.1, 0.08);
          var ind  = new THREE.Mesh(new THREE.SphereGeometry(0.3, 6, 4), indM);
          ind.position.set(cams[cp][0], cams[cp][1], cams[cp][2] - 2.2);
          group.add(ind);
        }

        /* light shafts */
        buildShaft(group, 0, 12, 0.2, 2.0, ROOM_H, 0xffffff, 0.038);
        buildShaft(group, 0, -6, 0.15, 1.8, ROOM_H, accent, 0.040);

        /* red paranoia motes */
        group.userData.motes = buildMotes(group, 0xff2040, 45, false);

        /* TOOLS — PIKADON's security stations (front, past the biometric arch) */
        buildToolRow(group, accent, ['AUDIT', 'SCAN', 'ENCRYPT', 'THREAT', 'LOCKDOWN'], 30, 0);

        buildNameLabel(group, 'PIKADON', accent);
      },

      /* ── ZEROX — trading floor ── */
      tradingFloor: function (group, accent) {
        group.userData.animObjs = [];

        /* --- InstancedMesh for 15 terminal consoles (3 rows × 5 cols) --- */
        var termGeo = new THREE.BoxGeometry(4.5, 3, 2.2);
        var termM   = mat(0x001420, accent, 0.09, 0.50, 0.50);
        var termIM  = new THREE.InstancedMesh(termGeo, termM, 15);
        var scrGeo2 = new THREE.PlaneGeometry(3.6, 2.2);
        var scrM2   = mat(accent, accent, 0.42, 0.80, 0);
        glow(scrM2, 0.36, 3.0, 0.10);
        var scrIM2  = new THREE.InstancedMesh(scrGeo2, scrM2, 15);
        var tIdx    = 0;
        for (var tr2 = -1; tr2 <= 1; tr2++) {
          for (var tc2 = -2; tc2 <= 2; tc2++) {
            dum.position.set(tc2*12, 1.5, tr2*12 - 4); dum.rotation.set(0,0,0); dum.updateMatrix();
            termIM.setMatrixAt(tIdx, dum.matrix);
            dum.position.set(tc2*12, 2.6, tr2*12 - 5.12); dum.updateMatrix();
            scrIM2.setMatrixAt(tIdx, dum.matrix);
            tIdx++;
          }
        }
        termIM.instanceMatrix.needsUpdate = true;
        scrIM2.instanceMatrix.needsUpdate = true;
        group.add(termIM); group.add(scrIM2);

        /* --- giant ticker wall (full back wall height) --- */
        var tickBgM = mat(0x000a14, accent, 0.06, 0.75, 0.15);
        var tickBg  = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 4, 16, 0.9), tickBgM);
        tickBg.position.set(0, 11, -ROOM_D/2 + 0.9); group.add(tickBg);
        /* data rows (green=up, red=down, alternating) */
        var rowCols = [0x00ff88, 0xff3344, 0x00cc66, 0xff5566, 0x00ff99,
                       0xff2233, 0x33ff88, 0xff4455];
        for (var tl2 = 0; tl2 < 8; tl2++) {
          var rlM = mat(rowCols[tl2], rowCols[tl2], 0.38, 0.90, 0);
          glow(rlM, 0.32, tl2 * 0.8, 0.10);
          var rl  = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 12, 0.38, 0.55), rlM);
          rl.position.set(0, 5.5 + tl2 * 2.0, -ROOM_D/2 + 1.38); group.add(rl);
        }

        /* --- holographic globe / orb in trading pit center --- */
        var hgM   = mat(accent, accent, 0.36, 0.55, 0.10, true, 0.58);
        glow(hgM, 0.30, 0.4, 0.10);
        var hgR1  = new THREE.Mesh(new THREE.TorusGeometry(5, 0.20, 8, 48), hgM.clone());
        hgR1.position.set(0, 8, 16); hgR1.rotation.x = Math.PI/2;
        group.add(hgR1);
        group.userData.animObjs.push({ mesh: hgR1, axis: 'y', speed: 0.55 });

        var hgR2  = new THREE.Mesh(new THREE.TorusGeometry(5, 0.15, 8, 40), hgM.clone());
        hgR2.position.set(0, 8, 16); hgR2.rotation.x = Math.PI/3;
        group.add(hgR2);
        group.userData.animObjs.push({ mesh: hgR2, axis: 'y', speed: -0.38 });

        var hgCore = new THREE.Mesh(new THREE.SphereGeometry(2, 14, 10), hgM.clone());
        hgCore.position.set(0, 8, 16); group.add(hgCore);
        group.userData.animObjs.push({ mesh: hgCore, axis: 'y', speed: 0.20 });

        /* floor zone markers */
        var zoneM = mat(accent, accent, 0.12, 0.90, 0, true, 0.18);
        for (var zn = 1; zn <= 3; zn++) {
          var zr = new THREE.Mesh(new THREE.RingGeometry(zn*6, zn*6+0.5, 40), zoneM.clone());
          zr.rotation.x = -Math.PI/2; zr.position.set(0, 0.04, 16); zr.renderOrder = 1;
          group.add(zr);
        }

        /* --- VERTICAL PRICE CHART COLUMNS flanking ticker wall --- */
        var chartCols2 = [0x00ff88, 0x27e0ff, 0xff3344, 0xffcc00];
        var chartGeo   = new THREE.PlaneGeometry(0.55, 16);
        for (var vc2 = 0; vc2 < 4; vc2++) {
          var vcM2 = mat(chartCols2[vc2], chartCols2[vc2], 0.36, 0.80, 0);
          glow(vcM2, 0.28, vc2 * 1.0, 0.10);
          var vcP2 = new THREE.Mesh(chartGeo, vcM2);
          vcP2.position.set(-30 + vc2 * 20, 11, -ROOM_D/2 + 1.5); group.add(vcP2);
        }

        /* --- VIP TRADING DESK (raised platform, back-right) --- */
        var vipDeskM = mat(0x001a2a, accent, 0.10, 0.35, 0.60);
        glow(vipDeskM, 0.08, 1.5, 0.07);
        var vipBase = new THREE.Mesh(new THREE.BoxGeometry(14, 0.4, 6), vipDeskM);
        vipBase.position.set(22, 3.2, -22); group.add(vipBase);
        var vipRiser = new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 6), vipDeskM.clone());
        vipRiser.position.set(22, 1.6, -22); group.add(vipRiser);
        /* vip screens (2, individual — unique content) */
        var vScrM1 = mat(0x00ff88, 0x00ff88, 0.42, 0.80, 0);
        glow(vScrM1, 0.36, 3.0, 0.10);
        var vScrM2 = mat(0xff3344, 0xff3344, 0.38, 0.80, 0);
        glow(vScrM2, 0.32, 3.8, 0.10);
        var vs1 = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4), vScrM1);
        vs1.position.set(18, 6.5, -21.5); vs1.rotation.x = -0.22; group.add(vs1);
        var vs2 = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4), vScrM2);
        vs2.position.set(26, 6.5, -21.5); vs2.rotation.x = -0.22; group.add(vs2);

        /* ceiling grid */
        buildCeilGrid(group, accent, 4, 8);

        /* data rain motes (falling) */
        group.userData.motes = buildMotes(group, accent, 65, true);

        /* TOOLS — ZEROX's markets/revenue stations (front of the trading pit) */
        buildToolRow(group, accent, ['QUOTE', 'CHART', 'BACKTEST', 'LEDGER', 'YIELD'], 28, 0);

        buildNameLabel(group, 'ZEROX', accent);
      },

      /* ── MARKETPLACE — agora market hall ── */
      bazaarHall: function (group, accent) {
        group.userData.animObjs = [];

        /* --- InstancedMesh for 15 stall bases (3 rows × 5 cols) --- */
        var stallGeo = new THREE.BoxGeometry(9, 5, 7);
        var stallM   = mat(0x0a0010, accent, 0.07, 0.85, 0.05);
        var stallIM  = new THREE.InstancedMesh(stallGeo, stallM, 15);
        var awningCols = [0xff6600, 0x0066cc, 0x00cc44, 0xff0066, 0xffcc00,
                          0x6600cc, 0xff3300, 0x0099ff, 0x33cc00, 0xff0099,
                          0xffaa00, 0x9900ff, 0xff5500, 0x0077ee, 0x22cc55];
        var awGeo  = new THREE.BoxGeometry(10, 0.5, 8);
        var awIM   = new THREE.InstancedMesh(awGeo, new THREE.MeshStandardMaterial({ vertexColors: false }), 15);
        var stIdx  = 0;
        for (var str = -1; str <= 1; str++) {
          for (var stc = -2; stc <= 2; stc++) {
            var sx = stc * 16, sz = str * 18 - 4;
            dum.position.set(sx, 2.5, sz); dum.rotation.set(0,0,0); dum.updateMatrix();
            stallIM.setMatrixAt(stIdx, dum.matrix);
            dum.position.set(sx, 5.3, sz); dum.updateMatrix();
            awIM.setMatrixAt(stIdx, dum.matrix);
            stIdx++;
          }
        }
        stallIM.instanceMatrix.needsUpdate = true;
        awIM.instanceMatrix.needsUpdate    = true;
        group.add(stallIM);

        /* awnings as individual meshes with distinct colors (15 meshes — acceptable, festive) */
        var awi = 0;
        for (var awr = -1; awr <= 1; awr++) {
          for (var awc = -2; awc <= 2; awc++) {
            var awM = mat(awningCols[awi], awningCols[awi], 0.18, 0.90, 0);
            glow(awM, 0.15, awi * 0.25, 0.08);
            var aw  = new THREE.Mesh(awGeo, awM);
            aw.position.set(awc*16, 5.3, awr*18 - 4); group.add(aw);
            awi++;
          }
        }

        /* --- hanging lanterns (InstancedMesh, 20 at ceiling) --- */
        var lanGeo = new THREE.SphereGeometry(0.7, 8, 6);
        var lanM   = mat(0xffcc44, 0xffa000, 0.40, 0.80, 0);
        glow(lanM, 0.34, 0, 0.10);
        var lanIM  = new THREE.InstancedMesh(lanGeo, lanM, 20);
        for (var ln = 0; ln < 20; ln++) {
          var lna = ln * Math.PI * 2 / 20;
          dum.position.set(
            Math.sin(lna) * 26 + (Math.random() - 0.5) * 8,
            ROOM_H - 2 - Math.random() * 4,
            Math.cos(lna) * 22 + (Math.random() - 0.5) * 8
          );
          dum.rotation.set(0,0,0); dum.updateMatrix();
          lanIM.setMatrixAt(ln, dum.matrix);
        }
        lanIM.instanceMatrix.needsUpdate = true;
        group.add(lanIM);

        /* --- grand fountain (center-back, spiraling motes handled below) --- */
        var fontM  = mat(0x001a10, accent, 0.13, 0.50, 0.30);
        glow(fontM, 0.11, 0.5, 0.08);
        var font   = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.5, 1.8, 20), fontM);
        font.position.set(0, 0.9, 20); group.add(font);
        var fRing  = new THREE.Mesh(new THREE.TorusGeometry(5.8, 0.35, 8, 36), fontM.clone());
        fRing.position.set(0, 1.8, 20); fRing.rotation.x = Math.PI/2; group.add(fRing);
        var fPil   = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 5.5, 8), fontM.clone());
        fPil.position.set(0, 4.55, 20); group.add(fPil);
        var fTop   = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), mat(accent, accent, 0.40, 0.30, 0.05));
        glow(fTop.material, 0.34, 0.6, 0.10);
        fTop.position.set(0, 7.8, 20); group.add(fTop);

        /* water spout rings (animated) */
        var wRM = mat(0x44ccff, 0x88eeff, 0.30, 0.60, 0.10, true, 0.45);
        glow(wRM, 0.25, 1.0, 0.10);
        for (var wr = 0; wr < 3; wr++) {
          var wRing = new THREE.Mesh(new THREE.TorusGeometry(2 + wr*1.2, 0.12, 6, 24), wRM.clone());
          wRing.position.set(0, 5.5 + wr * 0.8, 20);
          wRing.rotation.x = Math.PI/2;
          group.add(wRing);
          group.userData.animObjs.push({ mesh: wRing, axis: 'y', speed: 0.35 - wr*0.08 });
        }

        /* --- merchant banners hanging from ceiling --- */
        var banCols = [0xff4400, 0x0055ff, 0x00aa44, 0xcc0088, 0xffbb00];
        for (var bn = 0; bn < 5; bn++) {
          var bnM = mat(banCols[bn], banCols[bn], 0.14, 0.95, 0, true, 0.80);
          var bnP = new THREE.Mesh(new THREE.PlaneGeometry(5, 9), bnM);
          bnP.position.set(-20 + bn * 10, ROOM_H - 5, -20); group.add(bnP);
        }

        /* goods boxes on stalls (instanced) */
        var goodGeo = new THREE.BoxGeometry(2, 1.5, 2);
        var goodM   = mat(accent, accent, 0.06, 0.90, 0);
        var goodIM  = new THREE.InstancedMesh(goodGeo, goodM, 15);
        var gi      = 0;
        for (var gr = -1; gr <= 1; gr++) {
          for (var gc = -2; gc <= 2; gc++) {
            dum.position.set(gc*16, 5.8, gr*18 - 3.5); dum.rotation.set(0,0,0); dum.updateMatrix();
            goodIM.setMatrixAt(gi++, dum.matrix);
          }
        }
        goodIM.instanceMatrix.needsUpdate = true;
        group.add(goodIM);

        /* --- OVERHEAD BANNER ARCH (main entrance) --- */
        var archBanM = mat(0xffd060, 0xffd060, 0.22, 0.40, 0.55);
        glow(archBanM, 0.18, 1.0, 0.08);
        var archBan = new THREE.Mesh(new THREE.TorusGeometry(9, 0.4, 8, 32, Math.PI), archBanM);
        archBan.position.set(0, 10, ROOM_D/2 - 6); archBan.rotation.x = Math.PI/2;
        group.add(archBan);

        /* --- CROWD MARKER INDICATORS (simple glowing orbs at stall positions) --- */
        var cMkGeo = new THREE.SphereGeometry(0.5, 6, 5);
        var cMkM   = mat(accent, accent, 0.28, 0.70, 0);
        glow(cMkM, 0.22, 0, 0.08);
        var cMkIM  = new THREE.InstancedMesh(cMkGeo, cMkM, 12);
        for (var mk = 0; mk < 12; mk++) {
          var mka = mk * Math.PI * 2 / 12;
          dum.position.set(Math.sin(mka)*16, 0.5, Math.cos(mka)*12 - 2);
          dum.rotation.set(0,0,0); dum.updateMatrix();
          cMkIM.setMatrixAt(mk, dum.matrix);
        }
        cMkIM.instanceMatrix.needsUpdate = true;
        group.add(cMkIM);

        /* warm festive motes */
        group.userData.motes = buildMotes(group, 0xffdd80, 65, false);

        /* TOOLS — the Agora's marketplace actions (front of hall) */
        buildToolRow(group, accent, ['BROWSE', 'BID', 'LIST', 'TRADE'], 30, 0);

        buildNameLabel(group, 'THE MARKETPLACE', accent);
      },

      genericRoom: function (group, accent) {
        group.userData.animObjs = [];
        pedestal(group, accent);
        wallPanels(group, accent, 4);

        /* four corner columns frame the empty box so it doesn't read as a bare
           cube (the pedestal alone left a huge blank floor + walls) */
        column(group, accent, -26, -26);
        column(group, accent,  26, -26);
        column(group, accent, -26,  26);
        column(group, accent,  26,  26);

        /* centred floor inlay rings under the pedestal — gives the hero a base
           and structures the empty floor. Flat at y≈0.05 → walkable. */
        var gInlayM = mat(accent, accent, 0.14, 0.9, 0, true, 0.22);
        glow(gInlayM, 0.12, 0.3, 0.06);
        for (var gir = 1; gir <= 3; gir++) {
          var gRing = new THREE.Mesh(new THREE.RingGeometry(gir * 6 - 0.4, gir * 6, 48), gInlayM.clone());
          gRing.rotation.x = -Math.PI / 2; gRing.position.y = 0.05;
          gRing.renderOrder = 1; group.add(gRing);
        }

        /* a soft light shaft onto the pedestal for cinematic depth */
        buildShaft(group, 0, 0, 0.3, 2.5, ROOM_H, accent, 0.04);

        group.userData.motes = buildMotes(group, accent, 40, false);
      }
    };

    /* ── 2ND-LEVEL SKY-NEXUS ELEVATOR — REMOVED (2026-07-04) ───────────────────
       The in-room elevator (car + pad + shaft + mezzanine) and its step-on
       ascendToSky() hand-off used to live here. Elevators have moved BACK OUTSIDE
       next to each building (owned by world-elevators.js). Interiors now do ONE
       thing: you enter, explore the themed room, and EXIT (exit() drops you at the
       door outside) — then take the OUTSIDE elevator up. No skyPad / ascendToSky
       remains, so there are no dead references and no memory leak. */

    /* ── ROOM BUILDER (lazy — built on first enter) ── */
    /* ── PERF: interior DISPOSAL ─────────────────────────────────────────────
       Interiors are heavy (full rooms of geometry/materials/textures). Left in
       the scene forever they leak memory and grow every traverse. These helpers
       thoroughly free a room's GPU resources and drop it from scene + registry
       so it rebuilds lazily on the next enter(). Everything is null-safe and
       wrapped so disposal can NEVER throw and break enter/exit/update. */
    function disposeMaterial(m) {
      if (!m) return;
      try {
        for (var k in m) {                       /* dispose any texture maps */
          var v = m[k];
          if (v && v.isTexture && typeof v.dispose === 'function') v.dispose();
        }
        if (typeof m.dispose === 'function') m.dispose();
      } catch (e) { /* never throw */ }
    }
    function disposeObject3D(root) {
      if (!root || typeof root.traverse !== 'function') return;
      root.traverse(function (o) {
        try {
          if (o.geometry && typeof o.geometry.dispose === 'function') o.geometry.dispose();
          var mm = o.material;
          if (Array.isArray(mm)) { for (var j = 0; j < mm.length; j++) disposeMaterial(mm[j]); }
          else                    disposeMaterial(mm);
        } catch (e) { /* never throw */ }
      });
    }
    /* Free ONE built room. Refuses to free the room the player is standing in. */
    function disposeRoom(uc) {
      uc = upperCode(uc);
      if (uc === currentCode) return;            /* never nuke the active room */
      var r = rooms[uc];
      if (!r) return;
      try {
        if (typeof r.dispose === 'function') { r.dispose(); if (r === global.__athenaeumCampus) global.__athenaeumCampus = null; delete rooms[uc]; return; }
        if (r.group) {
          if (r.group.parent)      r.group.parent.remove(r.group);
          else if (scene && scene.remove) scene.remove(r.group);
          disposeObject3D(r.group);
        }
      } catch (e) { /* never throw */ }
      /* drop references so nothing lingers + so update() can't touch stale data */
      r.group = null; r.glowEntries = null; r.animObjs = null;
      r.motes = null;
      delete rooms[uc];
    }
    /* Ensure only ONE interior lives in memory: free every built room but keepUc. */
    function disposeAllExcept(keepUc) {
      keepUc = upperCode(keepUc);
      var keys = Object.keys(rooms);
      for (var k = 0; k < keys.length; k++) {
        if (upperCode(keys[k]) !== keepUc) disposeRoom(keys[k]);
      }
    }
    /* Grace-period free: after leaving a room, dispose it a few seconds later
       UNLESS the player has re-entered it (cheap re-enter guard). */
    function scheduleDispose(uc) {
      uc = upperCode(uc);
      if (_disposeTimer) { clearTimeout(_disposeTimer); _disposeTimer = null; }
      var pending = uc;
      _disposeTimer = setTimeout(function () {
        _disposeTimer = null;
        if (currentCode !== pending) disposeRoom(pending);   /* still outside → free */
      }, 4000);
    }

    function buildRoom(code) {
      var uc     = upperCode(code);
      /* COLOSSEUM = the real-size arena instance (world-colosseum.js), not a generic hall. */
      if (uc === 'COLOSSEUM' && global.buildColosseumArena) {
        disposeAllExcept(uc);
        rooms[uc] = global.buildColosseumArena(THREE, { scene: scene });
        return;
      }
      /* ATHENAEUM = the Academy campus (world-athenaeum.js): self-animating via tick, own dispose. */
      if (uc === 'ATHENAEUM' && global.buildAthenaeumCampus) {
        disposeAllExcept(uc);
        rooms[uc] = global.__athenaeumCampus = global.buildAthenaeumCampus(THREE, { scene: scene });
        return;
      }
      /* PERF: only ONE interior in memory at a time — free every other built
         room before this one is created (guards against warming several rooms
         while walking past their doors outdoors). */
      disposeAllExcept(uc);
      var theme  = themeOf(uc);
      var origin = roomOrigin(code);
      var group  = new THREE.Group();
      group.position.set(origin.x, 0, origin.z);
      group.visible = false;
      group.name    = 'interior_' + code;
      group.userData.animObjs = [];

      /* PERF: capture exactly this room's glow materials. glow() appends to the
         shared glowPool during the build below; we splice them back out into the
         room right after, so glowPool stays a transient scratch (never grows /
         leaks) and each room owns its own glow list for disposal + pulsing. */
      var glowStart = glowPool.length;

      var _k0 = group.children.length;
      buildShell(group, theme.accent, theme.floor);
      polishAgentRoom(group, uc, theme);
      var _k1 = group.children.length;
      buildExitFrame(group, theme.accent);

      /* ── 3-light cinematic rig: key + soft fill + accent rim ── */

      /* Key light — warm directional from above-back */
      var keyLight = new THREE.PointLight(0xfff5e0, 1.0, ROOM_W * 1.4);
      keyLight.position.set(0, ROOM_H * 0.85, -ROOM_D * 0.25);
      group.add(keyLight);

      /* Fill light — cool, soft, from low-front */
      var fillLight = new THREE.PointLight(0x4060a0, 0.35, ROOM_W * 1.1);
      fillLight.position.set(0, ROOM_H * 0.25, ROOM_D * 0.30);
      group.add(fillLight);

      /* Rim / accent light — colored to room accent, from one side */
      var rimLight = new THREE.PointLight(theme.accent, 0.60, ROOM_W * 0.90);
      rimLight.position.set(-ROOM_W * 0.35, ROOM_H * 0.55, -ROOM_D * 0.10);
      group.add(rimLight);

      /* themed props */
      var fn = propBuilders[theme.propFn] || propBuilders.genericRoom;
      var _p0 = group.children.length;
      fn(group, theme.accent);
      var _p1 = group.children.length;
      /* K34 COUNCIL HALLS (2026-10-23, owner: "these are the inside of the shaddai city buildings ... needs to be fixed"; TURTLE direction):
         Blender shells for SHADDAI / NEXUS / ZEROX / PIKADON (shaddai_hall_<code>_v01.glb, game units, door on +z). On load the code shell +
         themed hero props hide; the exit frame, furniture, wall art, NPC slots and use-points stay. ?halls=0 = old look. */
      if (K34_HALLS[uc] && global.__GLTFLoaderClass && !(typeof location !== 'undefined' && /[?&]halls=0/.test(location.search || ''))) {
        var _hide = group.children.slice(_k0, _k1).concat(group.children.slice(_p0, _p1));
        new global.__GLTFLoaderClass().load('/assets/kits/shaddai_hall_' + uc.toLowerCase() + '_v01.glb?v=20261023p', function (gl) {
          if (!group.parent && rooms[uc] && rooms[uc].group !== group) return;   // room disposed while loading
          var k = gl.scene; k.name = 'k34-hall-' + uc;
          k.traverse(function (n) { if (!n.isMesh || !n.material) return; var nm = n.material.name || '';
            if (/^hall_glass/.test(nm)) n.material = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.2, depthWrite: false });
            else if (/^hall_holo/.test(nm)) n.material = new THREE.MeshBasicMaterial({ color: n.material.emissive || 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); });
          group.add(k); _hide.forEach(function (o) { var keep = false; o.traverse(function (n) { if (n === global.__listeningRing) keep = true; }); var idl = group.userData.observatoryIdentity; if (idl && idl.indexOf(o) >= 0) keep = true; if (!keep) o.visible = false; });   // TURTLE ring + ORACLE observatory identity stay
        }, undefined, function () { _warnOnce('k34:' + uc, 'K34 hall missing for ' + uc + ', code hall kept'); });
      }

      /* FURNITURE (2026-10-15, owner: "the insides of the shaddai buildings, all the furniture"): the Blender K12 library
         (world-furniture.js) along the side walls / back corners, facing into the room - the hero props keep the centre. */
      furnishRoom(group, uc);

      /* framed FLUX wall-art (left wall, eye height) — one themed piece per room.
         Added AFTER props so its glow material joins this room's glowEntries splice. */
      hangArt(group, uc, theme.accent);

      /* clarity layer (2026-11-28): built after the K34 hide slices above were captured, so
         the council rooms keep their readable identity with or without the hall GLB. */
      clarityAgentRoom(group, uc, theme);

      /* NOTE: the 2nd-level in-room elevator/skyPad was removed — elevators now
         live OUTSIDE next to each building (world-elevators.js). Interiors are
         explore-and-exit only. */

      scene.add(group);
      /* pull this room's glow materials out of the shared scratch pool */
      var glowEntries = glowPool.splice(glowStart);
      rooms[uc] = {
        group:      group,
        origin:     origin,
        code:       uc,
        animObjs:   group.userData.animObjs || [],
        motes:      group.userData.motes    || null,
        glowEntries: glowEntries,
      };
    }

    function getOrBuild(code) {
      var uc = upperCode(code);
      /* re-entering the room pending grace-disposal? cancel the timer, keep it. */
      if (_disposeTimer && rooms[uc]) { clearTimeout(_disposeTimer); _disposeTimer = null; }
      if (!rooms[uc]) buildRoom(uc);
      return rooms[uc];
    }

    /* ── OUTDOOR DOORS ────────────────────────────────────────────────────────
       Owner ask #1: "if we can walk into the building, show a DOOR that OPENS."
       Every enterable building now gets a real twin-leaf door standing at its
       entrance (world-centre-facing side). The leaves SLIDE APART when the player
       walks up (proximity) and close behind them — entry is via this door + the
       cutscene, not by clipping through a wall. Built lazily once (first update)
       so it never blocks initial world load. Fully null-safe / dependency-free. */
    function buildDoorLabel(text, sub, accent) {
      /* uses textLabel() (canvas plane, DoubleSide, headless-safe) */
      return textLabel(text, 8.4, 2.0, accent, 42, sub);
    }

    function buildOutdoorDoors() {
      if (doorsBuilt) return;
      doorsBuilt = true;
      if (!scene || !THREE || !THREE.Group) return;
      /* ── ORPHANED-DOOR REMOVAL (2026-07-05) ────────────────────────────────
         The buildings are now LIFTED ~46u onto pillars (world-buildings.js
         AGENT_LIFT), with an open walk-through lounge underneath and an
         elevator up. These twin-leaf outdoor doors were built at GROUND height
         (baseY = terrain), so once the building rose onto its pillars each door
         was left standing alone in the open lounge — a frame + two leaves that
         "open in the middle" of nowhere as you walk up (no wall behind them).
         Entry is now via the lounge ELEVATOR (press R), not a ground door, so
         we no longer build these floating doors. nearestDoor()/enter() still
         work off the `doors` proximity table (unchanged) for the [E] interior
         entry; only the orphaned VISUAL door geometry is gone. */
      return;
      /* eslint-disable no-unreachable */
      for (var i = 0; i < doors.length; i++) {
        try {
          var d      = doors[i];
          var uc     = upperCode(d.code);
          var theme  = themeOf(uc);
          var accent = theme.accent;
          var R      = colliderR(uc);           /* building wall radius */
          var fx     = d.fx, fz = d.fz;         /* unit front dir (building → centre) */

          /* ground height under the door (null-safe) */
          var baseY = 0;
          if (typeof global.WORLD_HEIGHT_AT === 'function') {
            var gy = global.WORLD_HEIGHT_AT(d.sx, d.sz);
            if (typeof gy === 'number' && isFinite(gy)) baseY = gy;
          }

          /* door sits on the wall face, on the centre-facing side */
          var doorX = d.sx + fx * (R + 0.5);
          var doorZ = d.sz + fz * (R + 0.5);
          var ry    = Math.atan2(fx, fz);       /* local +Z aligns with front dir */

          var DH   = 15;                          /* door clear height */
          var DW   = 11;                          /* door clear width  */
          var LEAF = DW / 2;                       /* each leaf width   */
          var JT   = 0.85;                         /* jamb / header thickness */

          var grp = new THREE.Group();
          grp.position.set(doorX, baseY, doorZ);
          grp.rotation.y = ry;
          grp.name = 'outdoor-door:' + uc;

          /* frame — jambs + header (static, softly lit) */
          var frameM = mat(0x0c0c12, accent, 0.16, 0.45, 0.55);
          var jambG  = new THREE.BoxGeometry(JT, DH + JT, JT);
          var lj = new THREE.Mesh(jambG, frameM);        lj.position.set(-(LEAF + JT / 2), DH / 2, 0); grp.add(lj);
          var rj = new THREE.Mesh(jambG, frameM);        rj.position.set( (LEAF + JT / 2), DH / 2, 0); grp.add(rj);
          var hd = new THREE.Mesh(new THREE.BoxGeometry(DW + JT * 2, JT, JT), frameM);
          hd.position.set(0, DH + JT / 2, 0); grp.add(hd);

          /* threshold plate + glowing landing strip on the ground */
          var thrM = mat(accent, accent, 0.20, 0.45, 0.50);
          var thr  = new THREE.Mesh(new THREE.BoxGeometry(DW + JT * 2, 0.35, 2.2), thrM);
          thr.position.set(0, 0.18, 0.4); grp.add(thr);

          /* two sliding leaves */
          var leafGeo = new THREE.BoxGeometry(LEAF - 0.2, DH - 0.4, 0.5);
          var leafM   = mat(theme.floor, accent, 0.10, 0.42, 0.35, true, 0.97);
          var leafL   = new THREE.Mesh(leafGeo, leafM.clone());
          var leafR   = new THREE.Mesh(leafGeo, leafM.clone());
          var closedL = -LEAF / 2, closedR = LEAF / 2;
          leafL.position.set(closedL, DH / 2, 0);
          leafR.position.set(closedR, DH / 2, 0);
          grp.add(leafL); grp.add(leafR);

          /* neon seam strip down the centre join of each leaf */
          var seamM = mat(accent, accent, 0.34, 0.40, 0.10);
          var seamGeo = new THREE.BoxGeometry(0.18, DH - 1.0, 0.12);
          /* seams are children of the leaves (slide with them) → LEAF-LOCAL coords.
             leaf origin is its centre; inner edge (the centre join) is at ±(LEAF-0.2)/2. */
          var seamInner = (LEAF - 0.2) / 2 - 0.2;
          var seamL = new THREE.Mesh(seamGeo, seamM); seamL.position.set( seamInner, 0, 0.32); leafL.add(seamL);
          var seamR = new THREE.Mesh(seamGeo, seamM); seamR.position.set(-seamInner, 0, 0.32); leafR.add(seamR);

          /* "[ E ] ENTER — CODE" plate hovering above the door */
          var lbl = buildDoorLabel('[ E ]  ENTER', uc, accent);
          lbl.position.set(0, DH + 2.6, 0); grp.add(lbl);

          scene.add(grp);
          outdoorDoors.push({
            code:      uc,
            grp:       grp,
            leafL:     leafL,
            leafR:     leafR,
            sx:        d.sx,
            sz:        d.sz,
            closedL:   closedL,
            closedR:   closedR,
            openShift: LEAF - 0.3,                 /* how far each leaf slides */
            open:      0,                          /* 0 = shut, 1 = fully open */
            openR:     R + DOOR_EXTRA + 14,        /* proximity radius that triggers opening */
            openR2:    (R + DOOR_EXTRA + 14) * (R + DOOR_EXTRA + 14),
            prebuilt:  false,
          });
        } catch (e) { /* skip a bad door, never throw */ }
      }
    }

    /* ease-in-out for the leaf slide */
    function _easeIO(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

    /* Animate every outdoor door toward open/closed based on player proximity.
       Also warms (pre-builds) a room the moment the player enters its door radius,
       OFF the critical path (requestIdleCallback), so the enter cutscene never has
       to build heavy geometry mid-transition — kills the "lag" during the wipe. */
    function updateOutdoorDoors(px, pz, dt) {
      if (!doorsBuilt || !outdoorDoors.length) return;
      var step = Math.min(0.06, (dt || 0.016) * 3.6);   /* clamp so slow frames don't slam it open */
      for (var i = 0; i < outdoorDoors.length; i++) {
        var od = outdoorDoors[i];
        var dx = px - od.sx, dz = pz - od.sz;
        var d2 = dx * dx + dz * dz;
        var near = (currentCode === null) && (d2 < od.openR2);
        var target = near ? 1 : 0;

        if (od.open < target)      od.open = Math.min(target, od.open + step);
        else if (od.open > target) od.open = Math.max(target, od.open - step);

        var e = _easeIO(od.open);
        od.leafL.position.x = od.closedL - e * od.openShift;
        od.leafR.position.x = od.closedR + e * od.openShift;

        /* warm the interior while walking up (non-blocking) */
        if (near && !od.prebuilt) {
          od.prebuilt = true;
          _warmRoom(od.code);
        }
      }
    }

    /* Pre-build a room off the critical path so the enter cutscene stays smooth.
       Separate function => the captured code can't be clobbered by the next loop
       iteration (avoids a classic shared-var closure bug). */
    function _warmRoom(code) {
      var idle = global.requestIdleCallback || function (f) { return setTimeout(f, 0); };
      idle(function () { try { getOrBuild(code); } catch (e) {} });
    }

    /* Public helper: force a specific building's door fully open (e.g. the instant
       before an enter cutscene fires). Null-safe no-op if the door isn't built. */
    function openDoor(code) {
      if (!code) return;
      var uc = upperCode(code);
      for (var i = 0; i < outdoorDoors.length; i++) {
        if (outdoorDoors[i].code === uc) { outdoorDoors[i].open = 1; return; }
      }
    }

    /* ── DOM overlay & hint ── */
    function ensureOverlay() {
      if (overlayEl) return;
      overlayEl = document.createElement('div');
      overlayEl.id = 'wi-overlay';
      var s = overlayEl.style;
      s.position = 'fixed'; s.inset = '0'; s.background = '#000';
      s.opacity = '0'; s.pointerEvents = 'none';
      s.transition = 'opacity 0.16s ease'; s.zIndex = '9900';
      document.body.appendChild(overlayEl);
    }

    function ensureHint() {
      if (hintEl) return;
      hintEl = document.createElement('div');
      hintEl.id = 'wi-hint';
      var s = hintEl.style;
      s.position = 'fixed'; s.bottom = '64px'; s.left = '50%';
      s.transform = 'translateX(-50%)'; s.display = 'none';
      s.background = 'rgba(0,0,0,0.82)'; s.color = '#fff';
      s.padding = '7px 22px'; s.borderRadius = '6px';
      s.fontFamily = 'monospace'; s.fontSize = '13px';
      s.letterSpacing = '0.07em'; s.zIndex = '9901';
      s.border = '1px solid rgba(255,255,255,0.14)';
      s.backdropFilter = 'blur(5px)'; s.pointerEvents = 'none';
      document.body.appendChild(hintEl);
    }

    function fadeIn(cb)  { ensureOverlay(); overlayEl.style.opacity = '1'; if (cb) setTimeout(cb, 170); }
    function fadeOut()   { ensureOverlay(); overlayEl.style.opacity = '0'; }
    function showHint(t) { ensureHint(); hintEl.textContent = t; hintEl.style.display = 'block'; }
    function hideHint()  { if (hintEl) hintEl.style.display = 'none'; }

    /* ════════════════════════════════════════════════════════════════════════
       IN-INTERIOR TOOL PANEL — a 2D HUD showing THIS agent's REAL tools, usable
       from inside the building.

         • data  : GET /api/agent/tools → [{name,description,schema,agents:[CODE]}]
                   (fetched once, cached). Filtered to tools whose `agents` array
                   includes the room's agent code.
         • run   : POST /api/tools/run {tool,args} → {ok,tool,result} | {ok:false,
                   error,needsAuth?}. The REAL result is shown; needsAuth is stated
                   honestly and never faked.
         • NEXUS : also gets a GAMES launcher (existing arcade pages).

       The panel is created fresh on enter() and fully removed from the DOM on
       exit() (removing its child listeners with it) — no overlay / listener leaks.
    ════════════════════════════════════════════════════════════════════════ */
    var toolPanelEl   = null;   /* current panel root — recreated per enter, removed on exit */
    var _toolsCache   = null;   /* GET /api/agent/tools payload, cached across enters       */
    var _toolsFetch   = null;   /* in-flight fetch promise (dedupe)                         */

    /* games available inside each room. NEXUS (the Navigator Core / server room) = arcade. */
    var ROOM_GAMES = {
      NEXUS: [
        { label: '▶ AGENT ARCADE', url: '/arcade.html'    },
        { label: '▶ GRID SERPENT', url: '/tron-snake.html' },
      ],
    };

    function _accentHex(uc) {
      var n = (themeOf(uc).accent || 0x27e0ff) & 0xffffff;
      return '#' + n.toString(16).padStart(6, '0');
    }

    function fetchAgentTools() {
      if (_toolsCache) return Promise.resolve(_toolsCache);
      if (_toolsFetch) return _toolsFetch;
      _toolsFetch = fetch('/api/agent/tools')
        .then(function (r) { return r.json(); })
        .then(function (d) { _toolsCache = (d && d.tools) || []; return _toolsCache; })
        .catch(function () { _toolsFetch = null; return []; });
      return _toolsFetch;
    }

    /* Launch a game — prefer the world's embedded iframe overlay (handles pointer-
       lock release + ESC close); fall back to a new tab if it isn't present. */
    function launchGame(url) {
      try {
        if (typeof global.SHADDAI_openPanel === 'function') { global.SHADDAI_openPanel(url); return; }
      } catch (e) {}
      try { global.open(url, '_blank'); } catch (e) {}
    }

    /* Build one tool card: name + description + schema-driven inputs + Run button. */
    function buildToolCard(tool, accent) {
      var card = document.createElement('div');
      card.style.cssText =
        'border:1px solid rgba(255,255,255,0.10);border-radius:8px;padding:9px 10px;' +
        'margin-bottom:8px;background:rgba(255,255,255,0.03)';

      var nm = document.createElement('div');
      nm.textContent = tool.name;
      nm.style.cssText = 'color:' + accent + ';font-weight:700;font-size:12px;letter-spacing:0.04em';
      card.appendChild(nm);

      if (tool.description) {
        var ds = document.createElement('div');
        ds.textContent = tool.description;
        ds.style.cssText = 'color:rgba(255,255,255,0.55);font-size:10.5px;margin:3px 0 6px;line-height:1.4';
        card.appendChild(ds);
      }

      var schema = tool.schema || {};
      var keys   = Object.keys(schema);
      var inputs = {};   /* key -> { el, isNum } */
      for (var i = 0; i < keys.length; i++) {
        var key  = keys[i];
        var desc = String(schema[key] || '');
        var isNum = /\bnumber\b/i.test(desc);
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:4px 0';
        var lab = document.createElement('label');
        lab.textContent = key;
        lab.style.cssText = 'color:rgba(255,255,255,0.75);font-size:10px;min-width:78px;font-family:monospace';
        var inp = document.createElement('input');
        inp.type = isNum ? 'number' : 'text';
        inp.placeholder = desc.slice(0, 46);
        inp.title = desc;
        inp.style.cssText =
          'flex:1;min-width:0;background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.14);' +
          'color:#fff;font-size:11px;padding:4px 6px;border-radius:5px;font-family:monospace';
        row.appendChild(lab); row.appendChild(inp);
        card.appendChild(row);
        inputs[key] = { el: inp, isNum: isNum };
      }

      var runBtn = document.createElement('button');
      runBtn.textContent = keys.length ? 'RUN ▸' : 'RUN (no input) ▸';
      runBtn.style.cssText =
        'margin-top:6px;background:' + accent + '22;border:1px solid ' + accent + ';color:' + accent + ';' +
        'font-family:monospace;font-size:11px;font-weight:700;padding:5px 14px;border-radius:6px;cursor:pointer';

      var out = document.createElement('pre');
      out.style.cssText =
        'display:none;margin:7px 0 0;max-height:150px;overflow:auto;white-space:pre-wrap;word-break:break-word;' +
        'background:rgba(0,0,0,0.55);border:1px solid rgba(255,255,255,0.10);border-radius:6px;' +
        'padding:7px 8px;font-size:10px;line-height:1.45;color:#cfe';

      runBtn.onclick = function () {
        var args = {};
        for (var k in inputs) {
          if (!Object.prototype.hasOwnProperty.call(inputs, k)) continue;
          var v = inputs[k].el.value;
          if (v === '') continue;
          args[k] = inputs[k].isNum ? Number(v) : v;
        }
        out.style.display = 'block';
        out.style.color = '#cfe';
        out.textContent = '⟳ running ' + tool.name + '…';
        runBtn.disabled = true;
        fetch('/api/tools/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: tool.name, args: args }),
        })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            runBtn.disabled = false;
            if (d && d.ok) {
              out.style.color = '#bff5d8';
              var res = d.result;
              out.textContent = (typeof res === 'string') ? res : JSON.stringify(res, null, 2);
            } else if (d && d.needsAuth) {
              out.style.color = '#ffd479';
              out.textContent = '🔐 needs auth / API key: ' + (d.error || 'credential required') +
                                '\n(configure this key in the dashboard to use this tool)';
            } else {
              out.style.color = '#ff9aa6';
              out.textContent = '✗ ' + ((d && d.error) || 'tool failed');
            }
          })
          .catch(function (e) {
            runBtn.disabled = false;
            out.style.color = '#ff9aa6';
            out.textContent = '✗ network error: ' + (e && e.message ? e.message : e);
          });
      };

      card.appendChild(runBtn);
      card.appendChild(out);
      return card;
    }

    /* ── ZEROX MARKETS chart card — canvas line chart of live OHLC closes ──────────
       Draws BTC/ETH/SOL from /api/markets/ohlc (the world's existing markets feed). Falls
       back to a clean sample sine-wave chart if the endpoint is unavailable (no black boxes).
       `root` is the panel root so the canvas can resize when the panel is EXPANDED (#2). */
    function buildMarketChartCard(body, accent, root) {
      var card = document.createElement('div');
      card.style.cssText =
        'border:1px solid ' + accent + '44;border-radius:9px;padding:9px 10px;margin-bottom:12px;' +
        'background:rgba(0,0,0,0.30)';

      var hdr = document.createElement('div');
      hdr.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:7px';
      var title = document.createElement('div');
      title.style.cssText = 'flex:1;color:' + accent + ';font-weight:700;font-size:12px;letter-spacing:0.04em';
      title.textContent = '📈 LIVE CHART';
      hdr.appendChild(title);
      ['BTC', 'ETH', 'SOL'].forEach(function (sym) {
        var b = document.createElement('button');
        b.textContent = sym;
        b.style.cssText =
          'background:' + accent + '18;border:1px solid ' + accent + '66;color:#cfe;' +
          'font-family:monospace;font-size:10px;font-weight:700;padding:3px 8px;border-radius:5px;cursor:pointer';
        b.onclick = function () { load(sym.toLowerCase()); };
        hdr.appendChild(b);
      });
      card.appendChild(hdr);

      var cv = document.createElement('canvas');
      cv.width = 300; cv.height = 150;
      cv.style.cssText = 'display:block;width:100%;height:auto;border-radius:7px;background:rgba(0,0,0,0.45)';
      card.appendChild(cv);

      var meta = document.createElement('div');
      meta.style.cssText = 'font-size:10.5px;color:rgba(255,255,255,0.7);margin-top:6px;font-family:monospace';
      meta.textContent = 'loading…';
      card.appendChild(meta);

      body.appendChild(card);

      function draw(pts, label, up) {
        var ctx = cv.getContext('2d');
        var W = cv.width, H = cv.height, pad = 10;
        ctx.clearRect(0, 0, W, H);
        // grid
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
        for (var g = 0; g <= 4; g++) { var gy = pad + (H - 2 * pad) * g / 4; ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(W - pad, gy); ctx.stroke(); }
        if (!pts.length) return;
        var min = Math.min.apply(null, pts), max = Math.max.apply(null, pts), span = (max - min) || 1;
        var col = up ? '#00e5a0' : '#ff4d6a';
        // area fill
        var grad = ctx.createLinearGradient(0, pad, 0, H - pad);
        grad.addColorStop(0, up ? 'rgba(0,229,160,0.35)' : 'rgba(255,77,106,0.35)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.beginPath();
        pts.forEach(function (p, i) {
          var x = pad + (W - 2 * pad) * i / (pts.length - 1 || 1);
          var y = (H - pad) - (H - 2 * pad) * (p - min) / span;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        var lx = W - pad, ly = H - pad;
        ctx.lineTo(lx, ly); ctx.lineTo(pad, ly); ctx.closePath();
        ctx.fillStyle = grad; ctx.fill();
        // line
        ctx.beginPath();
        pts.forEach(function (p, i) {
          var x = pad + (W - 2 * pad) * i / (pts.length - 1 || 1);
          var y = (H - pad) - (H - 2 * pad) * (p - min) / span;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.shadowColor = col; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
      }

      function sample(sym) {
        // graceful fallback: a clean sample series so the chart is never blank/broken
        var base = sym === 'btc' ? 68000 : sym === 'eth' ? 3600 : 165, arr = [];
        for (var i = 0; i < 40; i++) arr.push(base * (1 + 0.04 * Math.sin(i / 5) + (Math.random() - 0.5) * 0.01));
        return arr;
      }

      function load(sym) {
        // Enlarge the render buffer when the panel is expanded so the chart stays crisp.
        var big = root && /width:min\(860px/.test(root.style.cssText || '');
        cv.width = big ? 760 : 300; cv.height = big ? 300 : 150;
        meta.textContent = sym.toUpperCase() + ' · loading…';
        fetch('/api/markets/ohlc?symbol=' + sym)
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d || !d.ok || !d.candles || !d.candles.length) throw new Error('no data');
            var closes = d.candles.map(function (c) { return c.c; });
            var up = (d.change24h || 0) >= 0;
            draw(closes, sym, up);
            meta.textContent = (d.symbol || sym.toUpperCase()) + '  $' + Number(d.price).toLocaleString() +
              '   ' + (up ? '▲' : '▼') + ' ' + Math.abs(d.change24h || 0) + '%  ·  ⤢ expand for a big chart';
            meta.style.color = up ? '#8ff0cf' : '#ffb0bb';
          })
          .catch(function () {
            draw(sample(sym), sym, true);
            meta.textContent = sym.toUpperCase() + ' · sample data (live feed offline) · ⤢ expand for a big chart';
            meta.style.color = 'rgba(255,255,255,0.6)';
          });
      }
      // let the panel's ⤢ EXPAND redraw the chart crisp at the new size (see expBtn handler)
      if (root) root._onResize = function () { load(_lastSym); };
      var _lastSym = 'btc';
      var _origLoad = load;
      load = function (s) { _lastSym = s; return _origLoad(s); };
      load('btc');
      return card;
    }

    /* Show the tool panel for room `uc`. Rebuilt fresh each time. */
    function showToolPanel(uc) {
      if (typeof document === 'undefined') return;
      hideToolPanel();   /* never stack two panels */
      /* only ever show the in-room HUD while actually inside THIS room, on the room island */
      if (!isInside() || currentCode !== uc) return;
      var accent = _accentHex(uc);
      var theme  = themeOf(uc);

      var root = document.createElement('div');
      root.id = 'wi-tools';
      /* Compact style — a slim panel docked top-right. The ⤢ EXPAND button (added to the header
         below) swaps these inline styles for the large centered-modal styles so cramped tool/info
         panels become big + readable (mirrors the museum kiosk's expand). */
      var COMPACT_CSS =
        'position:fixed;top:64px;right:16px;left:auto;bottom:auto;transform:none;width:330px;max-height:calc(100vh - 140px);' +
        'display:flex;flex-direction:column;z-index:9902;' +
        'background:rgba(6,9,14,0.90);backdrop-filter:blur(7px);' +
        'border:1px solid ' + accent + '55;border-radius:11px;' +
        'box-shadow:0 8px 34px rgba(0,0,0,0.55);font-family:system-ui,sans-serif;' +
        'color:#fff;overflow:hidden';
      var EXPANDED_CSS =
        'position:fixed;top:50%;left:50%;right:auto;bottom:auto;transform:translate(-50%,-50%);' +
        'width:min(860px,94vw);max-height:88vh;' +
        'display:flex;flex-direction:column;z-index:9903;' +
        'background:rgba(6,9,14,0.97);backdrop-filter:blur(10px);' +
        'border:1px solid ' + accent + ';border-radius:16px;' +
        'box-shadow:0 0 60px rgba(0,0,0,0.75),0 0 40px ' + accent + '33;font-family:system-ui,sans-serif;' +
        'color:#fff;overflow:hidden';
      var _expanded = false;
      root.style.cssText = COMPACT_CSS;

      /* keep keystrokes inside the panel from driving the world (WASD) or exiting (E/Esc) */
      ['keydown', 'keyup', 'keypress'].forEach(function (ev) {
        root.addEventListener(ev, function (e) { e.stopPropagation(); }, true);
      });

      /* header + collapse toggle */
      var head = document.createElement('div');
      head.style.cssText =
        'display:flex;align-items:center;gap:8px;padding:10px 12px;cursor:pointer;' +
        'border-bottom:1px solid rgba(255,255,255,0.10);flex:0 0 auto';
      var tog = document.createElement('span');
      tog.textContent = '▾';
      tog.style.cssText = 'color:' + accent + ';font-size:12px';
      var ttl = document.createElement('div');
      ttl.textContent = (theme.label || uc) + ' — TOOLS';
      ttl.style.cssText = 'flex:1;color:' + accent + ';font-weight:700;font-size:12px;letter-spacing:0.05em';
      /* ⤢ EXPAND — opens a large, readable centered-modal version of this same panel (live tool
         cards move with it — no clone, so Run buttons keep working). Toggles back to ⤡ SHRINK. */
      var expBtn = document.createElement('button');
      expBtn.textContent = '⤢';
      expBtn.title = 'Expand to a large, readable panel';
      expBtn.style.cssText =
        'flex:0 0 auto;background:' + accent + '22;border:1px solid ' + accent + ';color:' + accent + ';' +
        'font-size:13px;line-height:1;padding:3px 8px;border-radius:6px;cursor:pointer';
      head.appendChild(tog); head.appendChild(ttl); head.appendChild(expBtn);
      root.appendChild(head);

      var body = document.createElement('div');
      body.style.cssText = 'padding:10px 12px 12px;overflow:auto;flex:1 1 auto';
      root.appendChild(body);

      /* clicking the header (title/collapse ▾) still collapses; the ⤢ button is its own control */
      head.onclick = function () {
        var hidden = body.style.display === 'none';
        body.style.display = hidden ? 'block' : 'none';
        tog.textContent = hidden ? '▾' : '▸';
      };
      expBtn.onclick = function (ev) {
        ev.stopPropagation();                 /* don't trigger the header collapse */
        _expanded = !_expanded;
        root.style.cssText = _expanded ? EXPANDED_CSS : COMPACT_CSS;
        body.style.display = 'block';         /* expanding always reveals the body */
        tog.textContent = '▾';
        expBtn.textContent = _expanded ? '⤡' : '⤢';
        expBtn.title = _expanded ? 'Shrink back to the docked panel' : 'Expand to a large, readable panel';
        ttl.textContent = (theme.label || uc) + (_expanded ? ' — TOOLS  ·  press ⤡ or M to shrink/free cursor' : ' — TOOLS');
        try { if (typeof root._onResize === 'function') root._onResize(); } catch (e) {}   /* redraw chart crisp at the new size */
      };

      /* ── ZEROX MARKETS — in-panel price chart ─────────────────────────────────
         The player can VIEW CHARTS right inside the ZEROX Markets tool panel: a canvas
         line chart of BTC/ETH/SOL drawn from the SAME data the world already fetches
         (/api/markets/ohlc — reused from the outdoor holo-candlestick board). BTC/ETH/SOL
         switch buttons refresh it. It scales up with the ⤢ EXPAND button (#2) → big + readable.
         LIVE-DATA HOOK: swap the fetch URL below for a websocket/poll if a live feed is added. */
      if (uc === 'ZEROX') { buildMarketChartCard(body, accent, root); }

      /* NEXUS games launcher (uses existing arcade pages) */
      var games = ROOM_GAMES[uc];
      if (games && games.length) {
        var gh = document.createElement('div');
        gh.textContent = '◈ GAMES';
        gh.style.cssText = 'color:' + accent + ';font-size:11px;font-weight:700;letter-spacing:0.06em;margin:0 0 6px';
        body.appendChild(gh);
        var grow = document.createElement('div');
        grow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px';
        games.forEach(function (g) {
          var b = document.createElement('button');
          b.textContent = g.label;
          b.style.cssText =
            'background:' + accent + '22;border:1px solid ' + accent + ';color:' + accent + ';' +
            'font-family:monospace;font-size:11px;font-weight:700;padding:6px 12px;border-radius:6px;cursor:pointer';
          b.onclick = function () { launchGame(g.url); };
          grow.appendChild(b);
        });
        body.appendChild(grow);
      }

      /* tools list — filtered to this agent, populated async */
      var status = document.createElement('div');
      status.textContent = '⟳ loading tools…';
      status.style.cssText = 'color:rgba(255,255,255,0.6);font-size:11px;padding:4px 0';
      body.appendChild(status);

      var listWrap = document.createElement('div');
      body.appendChild(listWrap);

      toolPanelEl = root;
      document.body.appendChild(root);

      fetchAgentTools().then(function (tools) {
        if (toolPanelEl !== root) return;   /* exited before fetch resolved */
        if (!isInside() || currentCode !== uc) { hideToolPanel(); return; }   /* left (or healed) mid-fetch */
        var mine = tools.filter(function (t) {
          var ags = t && t.agents;
          if (!ags || !ags.length) return false;
          for (var i = 0; i < ags.length; i++) {
            if (String(ags[i]).toUpperCase() === uc) return true;
          }
          return false;
        });
        if (!mine.length) {
          if (!root.querySelector('button:not([data-x])') || root.querySelectorAll('button').length <= 1) { hideToolPanel(); return; }   // nothing to offer: no empty panel on screen (clean HUD)
          status.textContent = '';
          return;
        }
        status.textContent = mine.length + ' tool' + (mine.length === 1 ? '' : 's') +
                             '  ·  press M to free the cursor';
        status.style.color = accent;
        for (var i = 0; i < mine.length; i++) {
          listWrap.appendChild(buildToolCard(mine[i], accent));
        }
      });
    }

    /* Remove the tool panel entirely (DOM + its child listeners) — called on exit. */
    function hideToolPanel() {
      if (toolPanelEl && toolPanelEl.parentNode) {
        toolPanelEl.parentNode.removeChild(toolPanelEl);
      }
      toolPanelEl = null;
    }

    /* ── PUBLIC API ── */

    /* NOTE: ascendToSky() (the old 2nd-level in-room elevator → Sky Nexus hand-off)
       was removed on 2026-07-04. Elevators moved OUTSIDE (world-elevators.js), so
       the player now EXITS the building (exit() → back at the door) and rides the
       outside lift up. Nothing calls ascendToSky anymore. */

    /* ── inside-state helpers (2026-09-25 stuck-HUD fix) ───────────────────────
       ROOT CAUSE: the inside-HUD (hint "… · [E] or [ESC] to exit" + "<ROOM> — TOOLS" panel) was tied to
       currentCode, but currentCode could outlive the teleport: (1) other systems move the player through
       the shared playerPos handle (spawn picker / sky-dive, transit fast-travel, respawn) without calling
       exit(); (2) enter()/exit() had no in-flight flag, so a 2nd E press / key-repeat / deep link during the
       170ms fade double-entered or enter→exit bounced; (3) exit() with currentCode already null never cleaned
       the HUD; (4) nothing stopped you walking out through a room wall onto the empty island (collisions are
       off inside), and the old heal only fired west of x=5000. Now: one clearInsideState() teardown used by
       exit()/heal/guard, a per-frame guard in update(), and the tools panel refuses to show unless inside. */
    function _warnOnce(key, msg) {
      if (_warnedOnce[key]) return;
      _warnedOnce[key] = true;
      try { console.warn('[world-interiors] ' + msg); } catch (e) {}
    }
    function playerOnIsland() {
      if (!playerPos) return false;
      var x = playerPos.x;
      return typeof x === 'number' && isFinite(x) && x >= ISLAND_X_MIN && x <= ISLAND_X_MAX;
    }
    /* is (x,z) within the walkable footprint of room `uc`? (colosseum = its own contains()) */
    function inRoomBounds(uc, x, z) {
      var r = rooms[uc];
      if (!r) return false;
      if (typeof r.contains === 'function') { try { return !!r.contains(x, z); } catch (e) { return true; } }
      var o = r.origin || roomOrigin(uc);
      return Math.abs(x - o.x) <= ROOM_BAND && Math.abs(z - o.z) <= ROOM_BAND;
    }
    /* Tear down EVERY bit of inside-state + inside-UI. Idempotent; never teleports. */
    function clearInsideState() {
      var was = currentCode;
      if (was && rooms[was] && rooms[was].group) rooms[was].group.visible = false;
      currentCode = null;
      hideHint();
      hideToolPanel();
      if (overlayEl) overlayEl.style.opacity = '0';
      global.__wiRoomReady = true;
      /* host globals the HTML / world-actions read (window._currentInterior, chat room, ZEROX terminal) */
      try {
        if (global._currentInterior) {
          global._currentInterior = null;
          if (global._updateZeroxTerminal) global._updateZeroxTerminal();
          if (global.__shaddaiChat && global.__shaddaiChat.setRoom) global.__shaddaiChat.setRoom('lobby');
        }
      } catch (e) {}
      if (was) scheduleDispose(was);
    }

    function enter(code) {
      if (currentCode || _entering || _exiting) return;   /* already inside / a fade is in flight */
      var uc   = upperCode(code);
      global.__wiRoomReady = false;             /* cutscene can gate its reveal on this */
      var room;
      try { room = getOrBuild(uc); }            /* if warmed on approach this is instant */
      catch (err) { global.__wiRoomReady = true; _warnOnce('build:' + uc, 'room build failed for ' + uc + ': ' + (err && err.message)); return; }
      if (!room || !room.origin) { global.__wiRoomReady = true; return; }
      _entering = true;
      openDoor(uc);                             /* the door we walked through is fully open */

      outdoorReturn.x = playerPos.x;
      outdoorReturn.z = playerPos.z;
      outdoorReturn.y = (camera && camera.position) ? camera.position.y : 0;   // remember height so exiting an elevated temple (observatory) returns you UP THERE, not on the ground

      fadeIn(function () {
        try {
          var keys = Object.keys(rooms);
          for (var k = 0; k < keys.length; k++) {
            if (rooms[keys[k]] && rooms[keys[k]].group) rooms[keys[k]].group.visible = false;
          }
          if (room.group) room.group.visible = true;
          global.__wiRoomReady = true;   /* interior is now on-screen → safe to reveal */

          var o = room.origin;
          playerPos.x = o.x;
          playerPos.z = o.z + SPAWN_Z_OFFSET;
          if (playerPos.y !== undefined) playerPos.y = 0;

          camera.position.set(o.x, PLAYER_EYE_Y, o.z + SPAWN_Z_OFFSET + 2);
          camera.lookAt(o.x, PLAYER_EYE_Y, o.z);

          if (controls && controls.target && controls.target.set) {
            controls.target.set(o.x, PLAYER_EYE_Y, o.z);
            if (controls.update) controls.update();
          }

          /* never flip inside-state without an actual teleport onto the island */
          if (!playerOnIsland()) {
            _warnOnce('enter-noteleport', 'enter(' + uc + ') aborted — player did not land on the room island (x=' + playerPos.x + ')');
            if (room.group) room.group.visible = false;
            fadeOut();
            return;
          }

          currentCode = uc;
          if (global.__setOutdoorHidden) global.__setOutdoorHidden(true, room.origin.x);   /* PERF: stop drawing the city behind the walls — only AFTER a confirmed landing (an aborted enter left the world hidden = black screen) */
          fadeOut();

          var theme = themeOf(uc);
          showHint(theme.label + '   ·   [E] or [ESC] to exit');
          if (uc !== 'ATHENAEUM') showToolPanel(uc);   /* in-interior HUD (the Academy campus uses its own E-stations): this agent's REAL tools (+ games in NEXUS) */
        } catch (err) {
          _warnOnce('enter:' + uc, 'enter(' + uc + ') failed mid-fade: ' + (err && err.message));
        } finally {
          _entering = false;
          global.__wiRoomReady = true;
          fadeOut();   /* 2026-10-15 (old handoff #4 "MODES > Colosseum = black screen"): an exception after fadeIn used to skip fadeOut and leave the overlay opaque; the door path hid it behind its cutscene */
        }
      });
    }

    function exit() {
      if (_exiting) return;                      /* 2nd call during the fade → no-op */
      if (!currentCode) { clearInsideState(); fadeOut(); return; }   /* already out → just make sure no inside-UI lingers */
      _exiting = true;
      var _leftUc = currentCode;                 /* remember which room to free */
      fadeIn(function () {
        try {
          if (currentCode !== _leftUc) return;   /* healed / moved elsewhere mid-fade → don't teleport (finally cleans) */
          if (rooms[currentCode] && rooms[currentCode].group) rooms[currentCode].group.visible = false;

          var rx = outdoorReturn.x, rz = outdoorReturn.z;
          playerPos.x = rx;
          playerPos.z = rz;
          // Return to the height we entered from. If you entered at ground, this ≈ ground; if you entered
          // from an elevated deck (the observatory), this keeps you up there (the deck's groundY takes over).
          var eyeY = outdoorReturn.y || ((global.WORLD_HEIGHT_AT ? global.WORLD_HEIGHT_AT(rx, rz) : 0) + PLAYER_EYE_Y);
          if (playerPos.y !== undefined) playerPos.y = eyeY - PLAYER_EYE_Y;
          camera.position.set(rx, eyeY, rz + 12);
          camera.lookAt(rx, eyeY - PLAYER_EYE_Y + 2, rz);

          if (controls && controls.target && controls.target.set) {
            controls.target.set(rx, eyeY - PLAYER_EYE_Y + 2, rz);
            if (controls.update) controls.update();
          }
        } finally {
          /* ALWAYS: clear currentCode + hint + tools panel + overlay (+ host globals), free the room */
          clearInsideState();
          fadeOut();
          _exiting = false;
        }
      });
    }

    function isInside() {
      /* SAFETY NET: every room lives on the off-map island band. If we think we're inside but the player is
         on the normal map (spawn sky-dive, transit, respawn moved them after enter()), clear the stuck state —
         otherwise collisions, terrain height and door prompts all switch off outdoors and the HUD sticks. */
      if (currentCode !== null && !_exiting && !playerOnIsland()) {
        _warnOnce('heal-offisland', 'inside ' + currentCode + ' but player is off the room island (x=' +
                  (playerPos && playerPos.x) + ') — clearing inside state/HUD');
        clearInsideState();
      }
      return currentCode !== null;
    }

    /* E-key gate — registered on window (bubble) at build time, i.e. BEFORE the host's interiors E handler
       (SHADDAI-WORLD-3D.html registers right after buildWorldInteriors returns), so it runs first for the same
       press. Capture-phase consumers (world-transit station menu, npc-dialog) already stopImmediatePropagation
       before either runs. Here we swallow ONLY the presses that would wrongly toggle a room:
         - typing E in any input/textarea/contenteditable (chat) while at a door or inside
         - auto-repeat from holding E (enter/exit bounce)
         - E already consumed (defaultPrevented) by another handler
         - E during an enter/exit fade in flight */
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('keydown', function (e) {
        if (e.code !== 'KeyE') return;
        var relevant = _entering || _exiting || currentCode !== null ||
                       !!(playerPos && nearestDoor(playerPos.x, playerPos.z));
        if (!relevant) return;
        var a = (typeof document !== 'undefined') && document.activeElement;
        var typing = !!(a && (/^(INPUT|TEXTAREA|SELECT)$/i.test(a.tagName || '') || a.isContentEditable));
        if (typing || e.repeat || e.defaultPrevented || _entering || _exiting) {
          e.stopImmediatePropagation();
        }
      });
    }

    function nearestDoor(x, z, y) {
      /* PERF: O(doors), zero allocations, squared-distance compares.
         Only one Math.sqrt at the very end (when a door is actually in range),
         and the returned {code,dist} object is only allocated on a hit —
         identical to the previous public contract. `y` is optional: omitted →
         the live playerPos.y (every existing 2-arg call site keeps working);
         only the Y-gated sky-temple door reads it. */
      var bestCode = null, bestDistSq = Infinity;
      if (!isFinite(x) || !isFinite(z)) return null;   // a NaN position made every comparison false → first door "in range" (ghost ENTER CASTLE)
      var py = (typeof y === 'number' && isFinite(y)) ? y
             : ((playerPos && typeof playerPos.y === 'number' && isFinite(playerPos.y)) ? playerPos.y : 0);
      var pyKnown = (typeof y === 'number' && isFinite(y)) || !!(playerPos && typeof playerPos.y === 'number' && isFinite(playerPos.y));
      for (var i = 0; i < doors.length; i++) {
        var d      = doors[i];
        /* sky-temple anchor: snap once to the authoritative SHADDAI_SKY temple spot
           (elevators build after interiors; the baked fallback already matches it). */
        if (d.sky && !d.skySnapped) {
          var _sk = global.SHADDAI_SKY;
          if (_sk && isFinite(_sk.templeX) && isFinite(_sk.templeZ)) {
            d.sx = _sk.templeX; d.sz = _sk.templeZ;
            var _sdx = WORLD_CX - d.sx, _sdz = WORLD_CZ - d.sz;
            var _slen = Math.sqrt(_sdx * _sdx + _sdz * _sdz);
            if (_slen < 1e-3) { d.fx = 0; d.fz = -1; } else { d.fx = _sdx / _slen; d.fz = _sdz / _slen; }
            d.skySnapped = true;
          }
        }
        if (d.minY != null && !(py > d.minY)) continue;   /* deck-altitude gate (mirrors SHADDAI dialogue) */
        /* ground-door floor band: bake the door's floor height once terrain is
           ready, then only fire near that floor (no floor-2 / flying / cavern ghosts) */
        if (!d.sky && d.floorY == null && typeof global.WORLD_HEIGHT_AT === 'function') {
          var _gy = global.WORLD_HEIGHT_AT(d.faceX, d.faceZ);
          if (typeof _gy === 'number' && isFinite(_gy)) d.floorY = _gy;
        }
        if (d.floorY != null && pyKnown && (py < d.floorY - DOOR_FLOOR_BELOW || py > d.floorY + DOOR_FLOOR_ABOVE)) continue;
        var dx     = x - d.sx;
        var dz     = z - d.sz;
        var distSq = dx * dx + dz * dz;
        if (distSq > d.thrSq || distSq >= bestDistSq) continue;
        /* FRONT-ONLY gate: player must be on the door side (facing world-centre).
           dot = (player-building)·frontDir. dot>0 → front half-space; then
           dot*dot >= COS_FRONT2*distSq → inside the cone. All squared, zero allocs.
           Within 2u of the centre counts as inside (the open sky temple has no collider
           keeping the player off its centre, where dot is exactly 0). */
        var dot = dx * d.fx + dz * d.fz;
        if (dot <= 0 && distSq > 4) continue;
        if (dot * dot < COS_FRONT2 * distSq) continue;
        bestDistSq = distSq; bestCode = d.code;
      }
      return bestCode ? { code: bestCode, dist: Math.sqrt(bestDistSq) } : null;
    }

    /**
     * update(dt, t) — allocation-free.
     * - glowPool: all registered materials pulsed (just Math.sin, negligible cost).
     * - animObjs: only the ACTIVE room's rotating meshes are stepped.
     * - motes:    only the ACTIVE room's particle buffer is updated.
     */
    function update(dt, t) {
      var i, g, wave;

      /* FINITE CLOCK SEAM (2026-12-04 buildings slice): the host caps dt, but
         Math.min(0.05, NaN) is NaN, and the raw clock fed every prop seam —
         NaN/Infinity dt permanently NaNed accumulated rotations, negative dt
         rewound them, NaN/Infinity t NaNed glow/bob/custom prop updates, and
         motes advanced even on the devkit frozen frame. Bad dt now reads as
         the frozen frame; bad t reuses the last finite time. Valid positive
         dt and finite t are bit-identical. */
      dt = (typeof dt === 'number' && isFinite(dt) && dt > 0) ? dt : 0;
      if (typeof t === 'number' && isFinite(t)) _lastT = t;
      t = _lastT;

      /* OUTDOOR DOORS — built lazily on first update (after the world/scene is
         fully live), then animated open/closed by player proximity. Runs whether
         or not the player is inside a room (doors close themselves while inside). */
      if (!doorsBuilt) buildOutdoorDoors();
      updateOutdoorDoors(playerPos ? playerPos.x : 0, playerPos ? playerPos.z : 0, dt);

      /* PER-FRAME INSIDE GUARD — inside-UI may only exist while the player is really in the room.
         (1) currentCode set but player off the room island → clear state/HUD (no teleport).
         (2) on the island but walked out of the room's footprint (collisions are off inside) → proper exit()
             back to the door, instead of wandering the empty island with the HUD up.
         (3) not inside and no fade in flight, but a hint / tools panel / host _currentInterior lingers → clear. */
      if (!_entering && !_exiting) {
        if (currentCode !== null) {
          if (!playerOnIsland()) {
            _warnOnce('guard-offisland', 'update(): inside ' + currentCode + ' but player x=' + (playerPos && playerPos.x) +
                      ' is outside the room island band [' + ISLAND_X_MIN + ',' + ISLAND_X_MAX + '] — clearing inside state/HUD');
            clearInsideState();
          } else if (rooms[currentCode] && !inRoomBounds(currentCode, playerPos.x, playerPos.z)) {
            _warnOnce('guard-outofroom:' + currentCode, 'update(): player walked out of ' + currentCode + ' footprint — exiting to the door');
            exit();
          }
        } else if ((hintEl && hintEl.style.display !== 'none') || toolPanelEl ||
                   (global._currentInterior && THEMES[upperCode(global._currentInterior)])) {
          _warnOnce('guard-orphanui', 'update(): inside-UI visible while not inside — clearing');
          clearInsideState();
        }
      }

      /* PERF: interior prop animation only matters while the player is actually
         inside a room — every interior is off-map and invisible otherwise.
         Bail immediately when not inside so NO prop work (glow pulse, rotations,
         motes) runs off-screen. Zero per-frame allocations below this point. */
      if (!currentCode || !rooms[currentCode]) return;
      var r = rooms[currentCode];

      /* glow pulse — ONLY the active room's own material list (see buildRoom).
         Emissive intensity is a pure function of (t, phase), so a re-entered
         room snaps to the correct value instantly — no visible behavior change. */
      var ge = r.glowEntries;
      if (ge) {
        for (i = 0; i < ge.length; i++) {
          g = ge[i];
          if (!g || !g.mat) continue;
          wave = 0.5 + 0.5 * Math.sin(t * 1.15 + g.phase);
          g.mat.emissiveIntensity = g.base + g.amp * wave;
        }
      }

      /* rotations (+ optional vertical bob) — active room only, alloc-free */
      var ao = r.animObjs;
      if (ao) {
        for (i = 0; i < ao.length; i++) {
          var aoi = ao[i];
          if (aoi.update) aoi.update(t, dt);
          if (aoi.axis) aoi.mesh.rotation[aoi.axis] += aoi.speed * dt;
          /* optional float: {bobAmp, bobSpeed, baseY} → gentle Y hover */
          if (aoi.bobAmp) {
            aoi.mesh.position.y = aoi.baseY + aoi.bobAmp * Math.sin(t * aoi.bobSpeed);
          }
        }
      }

      /* particle motes — frame-stepped, so a frozen/bad dt must not advance them */
      var m = r.motes;
      if (m && dt > 0) {
        var pa = m.pts.geometry.attributes.position.array;
        var hs = m.hs;
        for (i = 0; i < m.count; i++) {
          pa[i*3]   += m.vel[i*3];
          pa[i*3+1] += m.vel[i*3+1];
          pa[i*3+2] += m.vel[i*3+2];
          /* wrap Y */
          if (m.falling) {
            if (pa[i*3+1] < 0.5) pa[i*3+1] = ROOM_H - 1;
          } else {
            if (pa[i*3+1] > ROOM_H - 1) pa[i*3+1] = 1;
          }
          /* wrap XZ */
          if (pa[i*3]   >  hs) pa[i*3]   -= hs * 2;
          if (pa[i*3]   < -hs) pa[i*3]   += hs * 2;
          if (pa[i*3+2] >  hs) pa[i*3+2] -= hs * 2;
          if (pa[i*3+2] < -hs) pa[i*3+2] += hs * 2;
        }
        m.pts.geometry.attributes.position.needsUpdate = true;
      }
    }

    return { enter: enter, exit: exit, isInside: isInside, update: update,
             code: function () { return currentCode; },
             origin: function () { return currentCode ? roomOrigin(currentCode) : null; },   /* room-island origin of the active room (world-sit derives v2 room seats from it) */
             nearestDoor: nearestDoor, openDoor: openDoor, roomReady: function () { return global.__wiRoomReady !== false; } };
  };

}(window));
