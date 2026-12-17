/* world-elevators.js — SHADDAI World elevator + transit platform network
 * NEXUS + TURTLE build — v1.0 (2026-07-02)
 *
 * API:
 *   window.buildWorldElevators({ THREE, scene, layout, playerPos, getGroundY })
 *     → { update(dt, t), platforms, nearestPlatform(x,z), groundY(), isRiding() }
 *
 * Systems (v3.0 redesign, 2026-07-04 — THE SKY NEXUS + temple island + skybridges):
 *   • THE SKY NEXUS (formerly "Sky Observatory") — one grand circular deck floating
 *     ABOVE every building. Solid walkable floor (deckList), glass parapet + rings
 *     + rail. Clean and UNCLUTTERED: the old central ORACLE observatory + QUILL
 *     library that sat on the deck have been REMOVED so the temple is the focus.
 *
 *   • SHADDAI TEMPLE ISLAND — the temple is now MASSIVE (scaled up) and sits OUT
 *     on its own floating island off the -Z side of the Nexus, reached by a
 *     well-lit, walkable GOLDEN SKYBRIDGE (neon rails + inlaid light seam). It no
 *     longer sits in the middle of the deck.
 *
 *   • TWO GRAND STATIONS + GRAND CENTRAL LIFTS — a prominent boarding hub on each
 *     side of the plaza; each lift rides ground → Nexus (opposite timing).
 *
 *   • PER-BUILDING SKY-LIFTS + TOP SKYBRIDGES — every agent building has its own
 *     ground ELEVATOR that lifts the player UP to a small landing at Nexus level,
 *     connected back to the Nexus by a well-lit neon walkable bridge (huge
 *     buildings like QUILL top straight onto the main deck). Agentic-city feel.
 *
 *   • (Legacy per-building VERTICAL ELEVATORS + HORIZONTAL TRANSIT PODS builders
 *     remain in-file for reuse but are NO LONGER placed.)
 *
 *   • RIDING LOGIC — zero-alloc per-frame delta carry:
 *       prevPos cached each frame; Δ(curPos-prevPos) added to playerPos.
 *       Vertical: playerPos.y is set, exposing groundY() override for the camera.
 *       Horizontal: playerPos.x/z only; pod hovers at constant height.
 *
 *   • VISUALS — per-sector colour rim (MeshStandard emissive) + additive halo ring
 *     + pulsing emissive energy columns. All geometry pre-shared; no per-frame alloc.
 *
 * Perf:
 *   • Geometries declared once at module scope, shared by all pads of the same type.
 *   • Materials pooled by colour hex (rimMatCache / glowMatCache).
 *   • All per-frame vectors pre-allocated (_v3a, _v3b, prevPos/curPos per platform).
 *   • Dynamic PointLights: ZERO — visual glow is purely emissive material + AdditiveBlending.
 *   • node --check clean: ES6, no imports/exports, no per-frame `new`.
 */

(function () {
  // ── SHARED GEOMETRY POOL — created once, reused everywhere ──────────────
  // Declared lazily inside buildWorldElevators so THREE is available.

  window.buildWorldElevators = function (opts) {
    var THREE      = opts.THREE;
    var scene      = opts.scene;
    var layout     = opts.layout || window.WORLD_LAYOUT;
    var playerPos  = opts.playerPos;
    var getGroundY = opts.getGroundY || window.WORLD_HEIGHT_AT || function () { return 0; };

    // ── TUNING ─────────────────────────────────────────────────────────────
    var ELEV_HIGH        = 26;     // elevator upper floor height (world-Y)
    var ELEV_PAUSE       = 1.6;   // dwell seconds at each end (was 2.6 — owner: elevators too slow)
    var ELEV_SPEED       = 17;    // units/s vertical (was 9 — owner: elevators too slow)
    var TRANSIT_HEIGHT   = 1.9;   // transit pod hover above ground
    var TRANSIT_SPEED    = 24;    // units/s horizontal (was 16)
    var TRANSIT_PAUSE    = 3.0;   // dwell at each terminus
    var ELEV_PAD_R       = 5.4;   // elevator pad ride-detection radius (forgiving; pad disc R≈4.0)
    var TRANSIT_PAD_R    = 6.8;   // transit pod ride-detection radius (forgiving; pad disc R≈5.4)
    var RIDE_Y_TOL       = 3.6;   // Y tolerance for step-on detection (forgiving vertical reach)
    var EXIT_R_MULT      = 1.35;  // hysteresis: once riding, stay on until this×radius — no edge fall-off
    var BOARD_R_MULT     = 1.5;   // [E]-key boarding: forgiving range = padR × this (wider than step-on)

    // ── ARRIVAL-DECK / CLEARANCE TUNING ──────────────────────────────────────
    var DECK_R           = 9.0;   // arrival-deck outer floor radius (visual footprint)
    var DECK_STAND_R     = 8.5;   // walkable radius on the deck (just inside the rail)
    var DECK_STAND_R2    = DECK_STAND_R * DECK_STAND_R;
    var DECK_STAND_TOL   = 4.5;   // player counts as "on deck" within this many Y of the deck surface
                                   // (widened 2.6→4.5, 2026-07-04: the grand lifts DWELL then descend, so a
                                   //  rider who steps off a beat late lands on a pad that has dropped a few
                                   //  units below PLAZA_Y — the old 2.6 tol then failed _checkDeck() and the
                                   //  player was teleported to terrain. 4.5 covers that late-step-off gap; the
                                   //  smootherstep ease is near-zero velocity at the top so real drops stay tiny.)
    var BLDG_CLEAR       = 22;    // min gap to keep pad/deck/pod clear of ANY building footprint
    var WORLD_HALF       = 380;   // world half-size — keep everything inside this bound

    // Collision half-widths per building (units from each building's center).
    // An elevator/deck/pod must sit OUTSIDE (half + BLDG_CLEAR + footprint) of every one.
    var BLDG_HALF = {
      SHADDAI: 76, NEXUS: 63, QUILL: 78, PIKADON: 65,
      TURTLE: 63, ZEROX: 65, ORACLE: 62, MARKETPLACE: 42,
    };
    function bldgHalf(code) {
      return (BLDG_HALF[code] != null) ? BLDG_HALF[code] : 60;
    }

    var ACCENTS_ON = !/[?&]accents=0\b/.test((window.location && window.location.search) || '');

    // ── SHARED GEOMETRIES ──────────────────────────────────────────────────
    var GEO = {
      padElev:    new THREE.CylinderGeometry(3.8, 4.0, 0.30, 32, 1),
      padTransit: new THREE.CylinderGeometry(5.0, 5.4, 0.34, 32, 1),
      rimElev:    new THREE.TorusGeometry(3.90, 0.14, 8, 48),
      rimTransit: new THREE.TorusGeometry(5.15, 0.16, 8, 48),
      haloElev:   new THREE.TorusGeometry(3.90, 0.32, 4, 48),
      halosTransit: new THREE.TorusGeometry(5.15, 0.42, 4, 48),
      capElev:    new THREE.CylinderGeometry(3.0, 3.0, 0.07, 24, 1),
      capTransit: new THREE.CylinderGeometry(4.0, 4.0, 0.07, 24, 1),
      // Energy column parts — heights differ per elevator so those CylinderGeoms
      // are created once per elevator in buildVerticalElevator(), but the cap
      // orbs are shared:
      capOrb:     new THREE.CylinderGeometry(0.52, 0.52, 0.20, 14, 1),
      // ── ARRIVAL DECK (top-of-run observation platform) — all shared, built once ──
      // SOLID disc slab (not a ring): a real walkable floor to stand on at the top.
      deckFloor:  new THREE.CylinderGeometry(9.0, 9.0, 0.5, 44, 1), // solid floor, axis=Y → horizontal disc
      deckRail:   new THREE.TorusGeometry(8.7, 0.14, 8, 44),        // outer safety rail
      deckRailIn: new THREE.TorusGeometry(4.7, 0.10, 8, 36),        // decorative inner ring
      deckPost:   new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6, 1),
      callGlow:   new THREE.TorusGeometry(4.45, 0.07, 6, 48),
    };

    // ── SHARED MATERIALS ───────────────────────────────────────────────────
    var MAT = {
      padBody: new THREE.MeshStandardMaterial({
        color: 0x090f1e, metalness: 0.75, roughness: 0.32,
        emissive: new THREE.Color(0x08213e), emissiveIntensity: 0.38,
      }),
      column: new THREE.MeshStandardMaterial({
        color: 0x040c1a, metalness: 0.88, roughness: 0.22,
        emissive: new THREE.Color(0x001e40), emissiveIntensity: 0.45,
        transparent: true, opacity: 0.72,
      }),
      // Chrome shaft rail (owner ref 2026-11-28): bright polished metal so the lift shafts read as chrome
      // columns against sky and building; the per-lift coloured core inside carries the glow.
      chromeRail: new THREE.MeshStandardMaterial({
        color: 0xc9d2dc, metalness: 1.0, roughness: 0.16,
        emissive: new THREE.Color(0x1a2028), emissiveIntensity: 0.25,
      }),
    };

    // Per-colour rim + halo materials — cached by hex to avoid duplicates
    var _rimCache  = {};
    var _haloCache = {};

    function rimMat(colorHex) {
      if (!_rimCache[colorHex]) {
        _rimCache[colorHex] = new THREE.MeshStandardMaterial({
          color:             new THREE.Color(colorHex),
          emissive:          new THREE.Color(colorHex),
          emissiveIntensity: 0.90,
          metalness:  0.60,
          roughness:  0.22,
        });
      }
      return _rimCache[colorHex];
    }

    function haloMat(colorHex) {
      if (!_haloCache[colorHex]) {
        _haloCache[colorHex] = new THREE.MeshBasicMaterial({
          color:       new THREE.Color(colorHex),
          transparent: true,
          opacity:     0.20,
          blending:    THREE.AdditiveBlending,
          depthWrite:  false,
          side:        THREE.DoubleSide,
        });
      }
      return _haloCache[colorHex];
    }

    // Per-elevator capOrb material created fresh (emissiveIntensity animated)
    function capOrbMat(colorHex) {
      return new THREE.MeshStandardMaterial({
        color:             new THREE.Color(colorHex),
        emissive:          new THREE.Color(colorHex),
        emissiveIntensity: 0.90,
        metalness:  0.80,
        roughness:  0.20,
      });
    }

    // Per-elevator core material created fresh (opacity animated)
    function coreMat(colorHex) {
      return new THREE.MeshBasicMaterial({
        color:       new THREE.Color(colorHex),
        transparent: true,
        opacity:     0.50,
        blending:    THREE.AdditiveBlending,
        depthWrite:  false,
      });
    }

    // ── EASE CURVE ─────────────────────────────────────────────────────────
    // smootherstep (Ken Perlin's 6u⁵−15u⁴+10u³): ZERO velocity AND zero
    // acceleration at both endpoints — gentler than plain smoothstep, so the
    // lift eases off the ground and settles onto the deck with no abrupt
    // start/stop. Pure scalar math; no allocation. Shared by lifts + pods.
    function smoother(u) {
      return u * u * u * (u * (u * 6 - 15) + 10);
    }

    // ── FRAME-DELTA CLAMP (JANK FIX 2026-07-09) ──────────────────────────────
    // If a frame HITCHES (GC pause, tab refocus, heavy load), dt spikes and the
    // raw progress step (ELEV_SPEED*dt/span) balloons — the pad (and the carried
    // camera) then teleports a big chunk in a single frame = a visible SNAP. We
    // clamp the effective dt used for lift/pod motion so one bad frame can only
    // advance the ride by a small, smooth amount; the ride simply continues next
    // frame. Pure scalar; zero alloc. 1/24s ≈ the slowest we still treat as
    // "one smooth step" — anything longer is capped so it can't lurch.
    var MOVE_DT_CAP = 1 / 24;   // ≈0.0417s — max motion step per frame (anti-hitch)
    function moveDt(dt) {
      /* finite seam (2026-12-04 buildings slice): NaN dt slipped past the cap
         compare and NaNed yNorm/segNorm forever; bad dt now freezes motion. */
      return (isFinite(dt) && dt > 0) ? ((dt > MOVE_DT_CAP) ? MOVE_DT_CAP : dt) : 0;
    }

    // ── PRE-ALLOCATED WORKING VECTORS (ZERO per-frame alloc) ───────────────
    // _v3a and _v3b are available for any scratch use inside update().
    // Each platform has its own prevPos + curPos.
    var _v3a = new THREE.Vector3();

    // Scratch object reused by nearestInfo() so the per-frame hot path never
    // allocates. Its fields are overwritten on each successful call.
    var _info = { dist: 0, label: '' };

    // ── PLATFORM REGISTRY ─────────────────────────────────────────────────
    var platforms = [];

    // ── PER-BUILDING SKY-SHAFT REGISTRY ───────────────────────────────────
    // Maps a building CODE ("ZEROX", "NEXUS", …) → its interior-only sky-lift.
    // These lifts are boarded ONLY from inside the building's 2nd level (via the
    // interiors hand-off forceBoardBuilding()); they are NOT walk-up boardable in
    // the plaza. Populated in the sectors.forEach() build loop below.
    var _buildingLifts = {};

    // ── ARRIVAL-DECK REGISTRY ─────────────────────────────────────────────
    // Each entry { x, z, y, r2 } is a solid elevated floor. When the player is
    // over one at (near) its height, they stand on it. Populated at build time.
    var deckList = [];
    if (window.clearWorldBridges) window.clearWorldBridges();   // reset bridge corridors on (re)build

    // _checkDeck() — is the player currently standing on an arrival deck?
    // Writes the deck height into _deckHitY and returns true if so. ZERO alloc:
    // pre-owned scalars only; called from update() and groundY() each frame.
    var _deckHitY = null;
    function _checkDeck() {
      var px = playerPos.x, pz = playerPos.z, py = playerPos.y;
      // continuous bridge corridors FIRST (registered via world-collision.js
      // addWorldBridge): they interpolate the real floor height along the span.
      // Flat landing corridors return PLAZA_Y (identical to their patches), and
      // the sloped temple corridor must win over the big deck patch or the ramp
      // start reads flat and feet sink into the visual ramp (2026-12-03).
      if (window.WORLD_BRIDGE_GROUNDY) {
        var _by = window.WORLD_BRIDGE_GROUNDY(px, pz, py, DECK_STAND_TOL);
        if (_by !== null) { _deckHitY = _by; return true; }
      }
      for (var i = 0; i < deckList.length; i++) {
        var d  = deckList[i];
        var dx = px - d.x, dz = pz - d.z;
        if (dx * dx + dz * dz < d.r2 && Math.abs(py - d.y) < DECK_STAND_TOL) {
          _deckHitY = d.y;
          return true;
        }
      }
      _deckHitY = null;
      return false;
    }

    // ── HUD ───────────────────────────────────────────────────────────────
    var _hud = document.createElement('div');
    _hud.style.cssText = [
      'position:fixed', 'bottom:120px', 'left:50%', 'transform:translateX(-50%)',
      'z-index:22', "font-family:'Orbitron',sans-serif", 'font-size:12px',
      'letter-spacing:3px', 'color:#27e0ff',
      'text-shadow:0 0 14px #27e0ff,0 0 36px rgba(39,224,255,0.4)',
      'background:rgba(0,8,24,0.78)', 'border:1px solid rgba(39,224,255,0.26)',
      'border-radius:7px', 'padding:7px 22px', 'display:none', 'pointer-events:none',
    ].join(';');
    document.body.appendChild(_hud);
    var _hudLast = '';
    // NOTE (2026-07-05): the host page (SHADDAI-WORLD-3D.html) draws its OWN lift
    // prompt (_liftPrompt) — a single "▸ Press R to ride" / "RIDING" banner. This
    // internal _hud duplicated it and stacked a second box on screen, so it is now
    // suppressed (kept as a no-op to preserve the call sites / API shape).
    var _HUD_ENABLED = false;
    function _setHud(text) {
      if (!_HUD_ENABLED) return;
      if (_hudLast === text) return;
      _hudLast = text;
      if (text) { _hud.textContent = text; _hud.style.display = 'block'; }
      else       { _hud.style.display = 'none'; }
    }

    // ── PAD MESH BUILDER ──────────────────────────────────────────────────
    // Returns { group, rim, halo } — all meshes parented to group.
    function _makePad(type, colorHex, wx, gy, wz, stopCount) {
      var isElev = (type === 'elev');
      var group  = new THREE.Group();

      // Base disc
      var disc = new THREE.Mesh(isElev ? GEO.padElev : GEO.padTransit, MAT.padBody);
      group.add(disc);

      // Glowing rim torus
      var rim = new THREE.Mesh(isElev ? GEO.rimElev : GEO.rimTransit, rimMat(colorHex));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.18;
      group.add(rim);

      // Additive halo ring
      var halo = new THREE.Mesh(isElev ? GEO.haloElev : GEO.halosTransit, haloMat(colorHex));
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.18;
      group.add(halo);

      // Thin accent top cap
      var cap = new THREE.Mesh(isElev ? GEO.capElev : GEO.capTransit, rimMat(colorHex));
      cap.position.y = 0.28;
      group.add(cap);

      var cabin = null;
      if (isElev) {
        var shell = _capsuleShell(stopCount || 2);   // glass capsule cab (owner ref 2026-10-03: chrome + glass pods, warm gold light)
        group.add(shell);
        cabin = shell.userData;
      }

      group.position.set(wx, gy, wz);
      scene.add(group);
      return { group: group, rim: rim, halo: halo, cabin: cabin };
    }

    // Glass capsule cab (owner ref 2026-11-28: glass pods on chrome shafts, warm gold interior, riders visible):
    // one lathe (rounded base + wall + dome) in glass, chrome collar + vertical chrome mullions, a gold crown band,
    // a warm lit floor disc and an interior crown light band — shared geometry/materials across every lift, no extra
    // lights (all warmth is emissive). Glass stays at 0.16 opacity so riders read clearly from outside.
    var _capGeo = null;
    function _capsuleShell(stopCount) {
      if (!_capGeo) {
        var R = 4.05, H = 8.6, pts = [], i;
        // Rounded base: the pod swells from a narrower foot up to full radius (capsule, not a plain cylinder).
        for (i = 0; i <= 4; i++) { var b = i / 4 * Math.PI / 2; pts.push(new THREE.Vector2(R * (0.62 + 0.38 * Math.sin(b)), 0.15 + 1.05 * (1 - Math.cos(b)))); }
        pts.push(new THREE.Vector2(R, H));
        for (i = 1; i <= 10; i++) { var a = i / 10 * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(0.01, R * Math.cos(a)), H + R * 0.55 * Math.sin(a))); }
        _capGeo = {
          glass: new THREE.LatheGeometry(pts, 40),
          collar: new THREE.TorusGeometry(R + 0.12, 0.28, 10, 48),
          crown: new THREE.TorusGeometry(R + 0.05, 0.16, 8, 48),
          mullion: new THREE.BoxGeometry(0.16, H - 0.6, 0.10),
          floorDisc: new THREE.CylinderGeometry(R - 0.35, R - 0.35, 0.10, 32, 1),
          innerBand: new THREE.TorusGeometry(R - 0.30, 0.09, 6, 40),
          handrail: new THREE.TorusGeometry(R - 0.48, 0.07, 6, 44),
          floorPlate: new THREE.CylinderGeometry(R - 0.42, R - 0.42, 0.07, 32, 1),
          floorRing: new THREE.TorusGeometry(2.65, 0.05, 6, 40),
          ceilingLight: new THREE.CylinderGeometry(1.45, 1.45, 0.08, 24, 1),
          threshold: new THREE.BoxGeometry(2.7, 0.12, 0.52),
          doorL: new THREE.CylinderGeometry(R + 0.03, R + 0.03, 7.15, 10, 1, true, -0.64, 0.64),
          doorR: new THREE.CylinderGeometry(R + 0.03, R + 0.03, 7.15, 10, 1, true, 0, 0.64),
          doorEdge: new THREE.BoxGeometry(0.09, 7.15, 0.08),
          indicatorPanel: new THREE.BoxGeometry(1.9, 0.58, 0.08),
          indicatorTick: new THREE.BoxGeometry(0.24, 0.32, 0.05),
          chevron: new THREE.ConeGeometry(0.17, 0.32, 4),
          arrivalHalo: new THREE.TorusGeometry(R + 0.18, 0.055, 6, 48),
          mGlass: new THREE.MeshStandardMaterial({ color: 0xcfe9ff, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
          mDoor: new THREE.MeshStandardMaterial({ color: 0xbfe3ff, metalness: 0.12, roughness: 0.08, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
          mFloor: new THREE.MeshStandardMaterial({ color: 0x1c2733, metalness: 0.55, roughness: 0.32 }),
          mChrome: new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 1.0, roughness: 0.18 }),
          mGold: new THREE.MeshStandardMaterial({ color: 0x2a1e08, emissive: 0xe8c45c, emissiveIntensity: 1.6 }),
          mWarm: new THREE.MeshStandardMaterial({ color: 0x2a1a05, emissive: 0xffc46a, emissiveIntensity: 1.15, metalness: 0.4, roughness: 0.4 })
        };
      }
      var g = new THREE.Group(); g.name = 'lift-capsule';
      var glass = new THREE.Mesh(_capGeo.glass, _capGeo.mGlass); glass.renderOrder = 2; g.add(glass);
      var collar = new THREE.Mesh(_capGeo.collar, _capGeo.mChrome); collar.rotation.x = Math.PI / 2; collar.position.y = 0.32; g.add(collar);
      var crown = new THREE.Mesh(_capGeo.crown, _capGeo.mGold); crown.rotation.x = Math.PI / 2; crown.position.y = 8.6; g.add(crown);
      // Six vertical chrome mullions — the pod's chrome frame, reads against sky and building alike.
      for (var mi = 0; mi < 6; mi++) {
        var ma = (mi / 6) * Math.PI * 2 + Math.PI / 6;
        var mull = new THREE.Mesh(_capGeo.mullion, _capGeo.mChrome);
        mull.position.set(Math.cos(ma) * 4.08, 4.55, Math.sin(ma) * 4.08);
        mull.rotation.y = -ma;
        g.add(mull);
      }
      // Warm lit floor + interior crown band: the golden interior glow of the reference, emissive-only.
      var flr = new THREE.Mesh(_capGeo.floorDisc, _capGeo.mWarm); flr.position.y = 0.34; g.add(flr);
      var band = new THREE.Mesh(_capGeo.innerBand, _capGeo.mWarm); band.rotation.x = Math.PI / 2; band.position.y = 8.15; g.add(band);
      g.userData = { doors: [], ticks: [], chevron: null, indicatorMat: null, arrivalMat: null };
      if (ACCENTS_ON) {
        var indicatorMat = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.82, depthWrite: false });
        var arrivalMat = new THREE.MeshStandardMaterial({ color: 0x2a1e08, emissive: 0xe8c45c, emissiveIntensity: 1.1, metalness: 0.35, roughness: 0.35 });
        var rail = new THREE.Mesh(_capGeo.handrail, _capGeo.mChrome); rail.rotation.x = Math.PI / 2; rail.position.y = 3.05; g.add(rail);
        var plate = new THREE.Mesh(_capGeo.floorPlate, _capGeo.mFloor); plate.position.y = 0.43; g.add(plate);
        var floorRing = new THREE.Mesh(_capGeo.floorRing, _capGeo.mGold); floorRing.rotation.x = Math.PI / 2; floorRing.position.y = 0.50; g.add(floorRing);
        var ceiling = new THREE.Mesh(_capGeo.ceilingLight, _capGeo.mWarm); ceiling.position.y = 8.28; g.add(ceiling);
        var threshold = new THREE.Mesh(_capGeo.threshold, _capGeo.mChrome); threshold.position.set(0, 0.43, 3.88); g.add(threshold);
        var doorGeos = [_capGeo.doorL, _capGeo.doorR];
        for (var di = 0; di < 2; di++) {
          var door = new THREE.Group();
          var panel = new THREE.Mesh(doorGeos[di], _capGeo.mDoor); panel.position.y = 4.35; panel.renderOrder = 3; door.add(panel);
          var edge = new THREE.Mesh(_capGeo.doorEdge, _capGeo.mChrome); edge.position.set(0, 4.35, 4.10); door.add(edge);
          g.add(door);
          g.userData.doors.push(door);
        }
        var panelBack = new THREE.Mesh(_capGeo.indicatorPanel, _capGeo.mFloor); panelBack.position.set(0, 7.48, 3.94); g.add(panelBack);
        var ticks = Math.max(2, Math.min(4, stopCount || 2));
        for (var ti = 0; ti < ticks; ti++) {
          var tick = new THREE.Mesh(_capGeo.indicatorTick, indicatorMat);
          tick.position.set((ti - (ticks - 1) / 2) * 0.48, 7.48, 4.01);
          g.add(tick);
          g.userData.ticks.push(tick);
        }
        var chevron = new THREE.Mesh(_capGeo.chevron, indicatorMat); chevron.position.set(0, 8.02, 3.98); chevron.rotation.y = Math.PI / 4; g.add(chevron);
        var arrival = new THREE.Mesh(_capGeo.arrivalHalo, arrivalMat); arrival.rotation.x = Math.PI / 2; arrival.position.y = 8.78; g.add(arrival);
        g.userData.chevron = chevron;
        g.userData.indicatorMat = indicatorMat;
        g.userData.arrivalMat = arrivalMat;
      }
      return g;
    }

    // ── ENERGY COLUMN BUILDER (vertical elevators only) ───────────────────
    // Returns { group, cores[], capOrbs[] } for per-frame animation.
    function _makeRailColumn(wx, wz, gy, height, colorHex) {
      var g = new THREE.Group();

      // Outer rail tube — chrome shaft (owner ref 2026-11-28)
      var rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.17, height, 12, 1),
        MAT.chromeRail
      );
      rail.position.y = height / 2;
      g.add(rail);

      // Inner energy core (bright, additive)
      var core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, height * 0.94, 6, 1),
        coreMat(colorHex)
      );
      core.position.y = height / 2;
      g.add(core);

      // Top cap orb
      var orbTop = new THREE.Mesh(GEO.capOrb, capOrbMat(colorHex));
      orbTop.position.y = height + 0.12;
      g.add(orbTop);

      // Bottom cap (dark)
      var orbBot = new THREE.Mesh(GEO.capOrb, MAT.column);
      orbBot.position.y = 0.12;
      g.add(orbBot);

      g.position.set(wx, gy, wz);
      scene.add(g);
      return { group: g, core: core, orbTop: orbTop };
    }

    // ── ARRIVAL DECK BUILDER (vertical elevators only) ────────────────────
    // A real second-level landing at the TOP of the lift's run: a circular
    // observation deck (annular floor the lift docks flush into), safety
    // railing on posts, and a glowing beacon orb overhead. 100% static
    // geometry — built once at construction time, never touched per frame.
    function _makeArrivalDeck(wx, wz, topY, colorHex) {
      var g = new THREE.Group();

      // SOLID disc floor — a real, walkable surface. The lift pad docks flush at
      // the deck level so you step straight off the lift onto solid ground.
      // Cylinder axis is Y, so it is already a horizontal slab (no rotation).
      // Top surface sits at local y=0 (= deck level); slab hangs 0.5 below.
      var floor = new THREE.Mesh(GEO.deckFloor, MAT.padBody);
      floor.position.y = -0.25;
      g.add(floor);

      // Outer + inner glowing safety rails
      var rail = new THREE.Mesh(GEO.deckRail, rimMat(colorHex));
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 1.1;
      g.add(rail);

      var railIn = new THREE.Mesh(GEO.deckRailIn, rimMat(colorHex));
      railIn.rotation.x = Math.PI / 2;
      railIn.position.y = 0.7;
      g.add(railIn);

      // Railing posts around the outer edge
      for (var pi = 0; pi < 8; pi++) {
        var pa = (pi / 8) * Math.PI * 2;
        var post = new THREE.Mesh(GEO.deckPost, MAT.column);
        post.position.set(Math.cos(pa) * 8.7, 0.55, Math.sin(pa) * 8.7);
        g.add(post);
      }

      // Beacon orb hovering over the shaft — a visible "you have arrived" light
      var beacon = new THREE.Mesh(GEO.capOrb, capOrbMat(colorHex));
      beacon.scale.set(1.6, 1.6, 1.6);
      beacon.position.y = 3.6;
      g.add(beacon);

      g.position.set(wx, topY, wz);
      scene.add(g);
      return g;
    }

    // ── BUILD: VERTICAL ELEVATOR ──────────────────────────────────────────
    // Placed just outside each building, offset toward the world center so
    // it doesn't clip the building mesh. Three rail columns form a triangle
    // around the pad; the pad itself travels between lowY and highY.
    function buildVerticalElevator(code, wx, wz, colorHex) {
      // Find an open pad location that clears EVERY building footprint (temple,
      // all agent buildings, marketplace) by BLDG_CLEAR + the deck's radius. This puts
      // the shaft + pad + arrival deck out in the plaza, never inside a building.
      var safe  = findSafePad(wx, wz);
      var padX  = safe.x;
      var padZ  = safe.z;

      var gy    = (getGroundY(padX, padZ) || 0);
      var lowY  = gy + 0.08;
      var highY = gy + ELEV_HIGH;

      // 3 rail columns arranged in equilateral triangle around the pad
      // Rail radius 4.75 keeps the chrome shafts OUTSIDE the glass capsule (R 4.05 + mullions) and the pad
      // disc (R 4.0) — at the old 3.6 the columns pierced the cab and pad on every ride (fix 2026-11-28).
      var columnData = [];
      for (var i = 0; i < 3; i++) {
        var ang = (i / 3) * Math.PI * 2 + Math.PI / 6;
        var cx  = padX + Math.cos(ang) * 4.75;
        var cz  = padZ + Math.sin(ang) * 4.75;
        var col = _makeRailColumn(cx, cz, gy, ELEV_HIGH + 2.2, colorHex);
        columnData.push(col);
      }

      // Real second-level destination: an observation deck at the top of the run.
      _makeArrivalDeck(padX, padZ, highY, colorHex);
      var destLabel = code + ' OBSERVATION DECK';

      // Register the deck as a SOLID WALKABLE FLOOR: when the player is over this
      // footprint at (near) the deck's height, groundY() returns the deck height
      // so they stand on it instead of falling through to terrain.
      deckList.push({ x: padX, z: padZ, y: highY, r2: DECK_STAND_R2 });

      var padObj = _makePad('elev', colorHex, padX, lowY, padZ, 2);

      // Pre-allocated vectors per platform
      var curPos  = new THREE.Vector3(padX, lowY, padZ);
      var prevPos = new THREE.Vector3(padX, lowY, padZ);

      var p = {
        type:      'elev',
        code:      code,
        colorHex:  colorHex,
        group:     padObj.group,
        rim:       padObj.rim,
        halo:      padObj.halo,
        cabin:     padObj.cabin,
        doorOpen:  1,
        arrivalT:  0,
        columns:   columnData,      // for animation
        curPos:    curPos,
        prevPos:   prevPos,
        lowY:      lowY,
        highY:     highY,
        yNorm:     0,               // 0 = at lowY, 1 = at highY (eased into curPos.y)
        dir:       1,               // +1 rising, -1 descending
        pauseT:    ELEV_PAUSE,      // start paused at ground
        isRiding:  false,
        label:     code + ' LIFT',
        destLabel: destLabel,             // human name of the top destination
        rideLabel: 'RIDE TO ' + destLabel, // used by nearestInfo() for the [E] prompt
        px:        padX,
        pz:        padZ,
        padR:      ELEV_PAD_R,
        padR2:     ELEV_PAD_R * ELEV_PAD_R,
        padR2Exit: (ELEV_PAD_R * EXIT_R_MULT) * (ELEV_PAD_R * EXIT_R_MULT),
      };
      platforms.push(p);
      return p;
    }

    // ── BUILD: HORIZONTAL TRANSIT POD ─────────────────────────────────────
    // Travels along a road spoke from the SHADDAI center to an agent building.
    // Pod starts at the center-side terminus and shuttles back and forth.
    function buildTransitPod(codeA, axW, azW, codeB, bxW, bzW, colorHex) {
      var gy = (getGroundY((axW + bxW) * 0.5, (azW + bzW) * 0.5) || 0);
      var hY = gy + TRANSIT_HEIGHT;

      // Inset each end by that building's actual half-width + clearance so the
      // pod's travel corridor stays OUTSIDE both footprints (never clips a building).
      var dx  = bxW - axW, dz = bzW - azW;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      var nx  = dx / len, nz = dz / len;
      var insA = bldgHalf(codeA) + BLDG_CLEAR + TRANSIT_PAD_R;
      var insB = bldgHalf(codeB) + BLDG_CLEAR + TRANSIT_PAD_R;
      // Guarantee a usable travel corridor: if the two insets would swallow the
      // spoke, scale them down proportionally to leave at least 20u of travel.
      if (insA + insB > len - 20) {
        var scale = (len - 20) / (insA + insB);
        insA *= scale;
        insB *= scale;
      }

      var startPos = new THREE.Vector3(axW + nx * insA, hY, azW + nz * insA);
      var endPos   = new THREE.Vector3(bxW - nx * insB, hY, bzW - nz * insB);
      var totalDist = startPos.distanceTo(endPos);

      var padObj = _makePad('transit', colorHex, startPos.x, startPos.y, startPos.z);

      var curPos  = new THREE.Vector3().copy(startPos);
      var prevPos = new THREE.Vector3().copy(startPos);

      var p = {
        type:      'transit',
        codeFrom:  codeA,
        codeTo:    codeB,
        colorHex:  colorHex,
        group:     padObj.group,
        rim:       padObj.rim,
        halo:      padObj.halo,
        columns:   null,
        curPos:    curPos,
        prevPos:   prevPos,
        startPos:  startPos,
        endPos:    endPos,
        totalDist: totalDist,
        tNorm:     0,               // 0 = at startPos, 1 = at endPos
        dir:       1,
        pauseT:    TRANSIT_PAUSE,   // start paused
        isRiding:  false,
        label:     codeA + ' → ' + codeB,
        destLabel: codeB + ' TERMINAL',
        rideLabel: 'RIDE TO ' + codeB, // used by nearestInfo() for the [E] prompt
        px:        startPos.x,
        pz:        startPos.z,
        padR:      TRANSIT_PAD_R,
        padR2:     TRANSIT_PAD_R * TRANSIT_PAD_R,
        padR2Exit: (TRANSIT_PAD_R * EXIT_R_MULT) * (TRANSIT_PAD_R * EXIT_R_MULT),
      };
      platforms.push(p);
      return p;
    }

    // ── POPULATE FROM LAYOUT ──────────────────────────────────────────────

    var sectors = (layout && layout.sectors) || [];
    var roads   = (layout && layout.roads)   || [];
    var bazaarLmk = (layout && layout.landmark) ? layout.landmark('bazaar') : null;

    // ── BUILDING FOOTPRINT TABLE ──────────────────────────────────────────
    // Every collidable building center + half-width. Used by findSafePad() so
    // elevators land in open plaza, never inside a building. Built once.
    var buildingList = [];
    buildingList.push({ x: 0, z: 0, half: bldgHalf('SHADDAI') }); // central temple
    sectors.forEach(function (s) {
      buildingList.push({ x: s.pos[0], z: s.pos[1], half: bldgHalf(s.code) });
    });
    if (bazaarLmk) {
      buildingList.push({ x: bazaarLmk.pos[0], z: bazaarLmk.pos[1], half: bldgHalf('MARKETPLACE') });
    }

    // MAIN FLOOR ABOVE THE MARKETPLACE (2026-11-28, owner: "above the marketplace is the main floor
    // with the agent buildings"): the plaza floor over the cavern carries the seven fixed
    // agent buildings. ROADS (2026-11-28, owner: "Fix the roads on the platform to the
    // buildings"): each spoke is a proper surfaced road — dark slab with gold kerb edges,
    // a centre glow seam, cross-joint bands, and a door apron — running continuously from
    // the centre ring (r=38) to the building door. Visual only; buildings unmoved, no
    // colliders, doors and lift landings unblocked (slab sits 0.06 above the floor).
    // COBBLESTONE (2026-11-29, owner: "road and entry way cobblestone ... perfect entry ways and
    // accents"): procedural sett texture (in-code canvas, no external asset) on the road slabs —
    // same slab/kerb/seam/joint language, finished stone read instead of flat metal.
    function _mfCobbleTex() {
      if (typeof document === 'undefined' || !document.createElement) return null;
      var cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
      var cx = cv.getContext('2d'); if (!cx) return null;
      cx.fillStyle = '#14181f'; cx.fillRect(0, 0, 256, 256);
      var tones = ['#232a36', '#2a323f', '#1f2631', '#303947', '#28303d'];
      for (var r2 = 0; r2 < 8; r2++) {
        var off = (r2 % 2) * 21;
        for (var c2 = -1; c2 < 7; c2++) {
          var x = c2 * 42 + off + 3, y = r2 * 32 + 3, w = 36, h = 26;
          cx.fillStyle = tones[(r2 * 7 + c2 + 7) % tones.length];
          cx.beginPath(); if (cx.roundRect) cx.roundRect(x, y, w, h, 7); else cx.rect(x, y, w, h); cx.fill();
          cx.fillStyle = 'rgba(255,255,255,0.08)'; cx.fillRect(x + 3, y + 2, w - 6, 3);
        }
      }
      var tx = new THREE.CanvasTexture(cv);
      tx.wrapS = THREE.RepeatWrapping; tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(10, 2);
      tx.anisotropy = 4; tx.colorSpace = THREE.SRGBColorSpace || tx.colorSpace;
      return tx;
    }
    var _mfCobble = _mfCobbleTex();
    var _mfRoadMat = _mfCobble
      ? new THREE.MeshStandardMaterial({ map: _mfCobble, metalness: 0.25, roughness: 0.62, emissive: new THREE.Color(0x0a0d12), emissiveIntensity: 0.25 })
      : new THREE.MeshStandardMaterial({ color: 0x14181f, metalness: 0.55, roughness: 0.42, emissive: new THREE.Color(0x0a0d12), emissiveIntensity: 0.4 });
    var _mfKerbMat = new THREE.MeshStandardMaterial({ color: 0x2a2205, metalness: 0.82, roughness: 0.30, emissive: new THREE.Color(0xffcf4a), emissiveIntensity: 0.35 });
    var _mfGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x27e0ff), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    sectors.forEach(function (s) {
      var bx2 = s.pos[0], bz2 = s.pos[1], dist = Math.hypot(bx2, bz2);
      if (dist < 60) return;
      var ang = Math.atan2(bz2, bx2), half = bldgHalf(s.code);
      var r0 = 38, r1 = dist - half - 2, len = r1 - r0;
      if (len < 10) return;
      var mid = (r0 + r1) / 2, mx = Math.cos(ang) * mid, mz = Math.sin(ang) * mid;
      var gy2 = (getGroundY(mx, mz) || 0);
      var road = new THREE.Group(); road.name = 'mainfloor-road-' + s.code;
      road.position.set(mx, gy2, mz); road.rotation.y = -ang; scene.add(road);
      var slab = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 10), _mfRoadMat);
      slab.position.y = 0.06; slab.name = 'mainfloor-road-slab-' + s.code; road.add(slab);
      [-5.15, 5.15].forEach(function (kz) {
        var kerb = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.5), _mfKerbMat);
        kerb.position.set(0, 0.11, kz); kerb.name = 'mainfloor-road-kerb-' + s.code; road.add(kerb);
      });
      var seam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.5), _mfGlowMat);
      seam.position.y = 0.14; seam.name = 'mainfloor-road-seam-' + s.code; road.add(seam);
      var joints = Math.max(2, Math.floor(len / 36));
      for (var ji = 1; ji < joints; ji++) {
        var joint = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 10), _mfKerbMat);
        joint.position.set(-len / 2 + (len / joints) * ji, 0.13, 0); joint.name = 'mainfloor-road-joint-' + s.code; road.add(joint);
      }
      var apron = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.6, 0.14, 36), _mfRoadMat);
      apron.position.set(Math.cos(ang) * r1, gy2 + 0.07, Math.sin(ang) * r1);
      apron.name = 'mainfloor-door-apron-' + s.code; scene.add(apron);
      var door = new THREE.Mesh(new THREE.TorusGeometry(7, 0.3, 6, 40), _mfGlowMat);
      door.rotation.x = Math.PI / 2;
      door.position.set(Math.cos(ang) * r1, gy2 + 0.16, Math.sin(ang) * r1);
      door.name = 'mainfloor-door-ring-' + s.code; scene.add(door);
      // ENTRY FINISH (2026-11-29): threshold step across the road end + gold accent posts flanking
      // the apron, so the road → apron → door sequence reads finished. Visual only; the threshold
      // sits on the slab (0.09 high) and the posts stand beside the apron — doors/landings clear.
      var thresh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 10), _mfKerbMat);
      thresh.position.set(len / 2 - 0.6, 0.15, 0); thresh.name = 'mainfloor-entry-threshold-' + s.code; road.add(thresh);
      [-1, 1].forEach(function (ps) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 3.2, 8), _mfKerbMat);
        post.position.set(Math.cos(ang) * r1 - Math.sin(ang) * 6.4 * ps, gy2 + 1.6, Math.sin(ang) * r1 + Math.cos(ang) * 6.4 * ps);
        post.name = 'mainfloor-entry-post-' + s.code; scene.add(post);
        var cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), _mfGlowMat);
        cap.position.set(post.position.x, gy2 + 3.35, post.position.z);
        cap.name = 'mainfloor-entry-postcap-' + s.code; scene.add(cap);
      });
    });

    // clearsAll(x,z) — true if a pad/deck of radius DECK_R centered here keeps
    // BLDG_CLEAR of every building footprint AND stays inside the world bound.
    function clearsAll(x, z) {
      var edge = WORLD_HALF - DECK_R;
      if (x * x + z * z > edge * edge) return false;
      for (var i = 0; i < buildingList.length; i++) {
        var b = buildingList[i];
        var dx = x - b.x, dz = z - b.z;
        var need = b.half + BLDG_CLEAR + DECK_R;
        if (dx * dx + dz * dz < need * need) return false;
      }
      return true;
    }

    // findSafePad(bx,bz) — pick an open spot on the building's spoke that clears
    // every footprint. Prefers the plaza between the temple and the building
    // (inward), then a ring just outside the building (outward), widening the
    // angular sweep until a clear spot is found. Build-time only (allocs OK).
    function findSafePad(bx, bz) {
      var r0   = Math.sqrt(bx * bx + bz * bz);
      var ang0 = (r0 > 0.001) ? Math.atan2(bz, bx) : 0;
      var angOff = [0, 0.14, -0.14, 0.28, -0.28, 0.44, -0.44, 0.62, -0.62, 0.9, -0.9, 1.2, -1.2];
      var radii  = [];
      for (var r = 150; r >= 100; r -= 4) radii.push(r);                               // inward plaza
      for (var r2 = r0 + 96; r2 <= WORLD_HALF - DECK_R - 6; r2 += 8) radii.push(r2);    // outward ring
      for (var ri = 0; ri < radii.length; ri++) {
        for (var ai = 0; ai < angOff.length; ai++) {
          var a = ang0 + angOff[ai];
          var x = Math.cos(a) * radii[ri];
          var z = Math.sin(a) * radii[ri];
          if (clearsAll(x, z)) return { x: x, z: z };
        }
      }
      return { x: Math.cos(ang0) * 120, z: Math.sin(ang0) * 120 }; // safe-ish fallback
    }

    // ── REDESIGN (2026-07-04): ONE CENTRAL STATION → ONE GRAND OBSERVATORY ──
    // The scattered per-building lifts and the 7 horizontal transit pods have
    // been REMOVED from what gets built. The vertical system is now simple and
    // legible: you walk to the SINGLE Grand Station in the plaza and take ONE
    // lift up to the Sky Observatory that floats above the entire city.
    // (buildVerticalElevator() / buildTransitPod() remain defined above for
    //  reuse but are intentionally no longer invoked — nothing is placed here.)
    void roads; // roads network no longer spawns transit pods

    // ═══════════════════════════════════════════════════════════════════════
    // GRAND STATION  →  SKY OBSERVATORY   (the ONE grand top floor)
    // ─────────────────────────────────────────────────────────────────────────
    // The ONE-and-only vertical experience of the world:
    //   • GRAND STATION — a single prominent transit hub in the open plaza just
    //     outside the SHADDAI temple. A lit platform pad, a tall ring arch/gate
    //     and signage. THIS is where you board to go up. (Built below.)
    //   • SKY OBSERVATORY / AGENTS' SUMMIT — a huge circular deck floating high
    //     ABOVE the entire ring of buildings. The grand destination. Walkable
    //     (deckList). A clean sacred summit of temples + glowing roads (SHADDAI /
    //     ORACLE / QUILL). This is the ONLY elevated floor — no secondary lookouts.
    //   • GRAND CENTRAL LIFT — the single lift at the station that rides ALL the
    //     way from the ground up to the observatory. "RIDE TO THE SKY OBSERVATORY".
    // All static geometry is built ONCE here at construction time (allocs OK);
    // the per-frame update() hot path stays allocation-free.
    // ═══════════════════════════════════════════════════════════════════════
    var SKY_CY     = 0x27e0ff;   // SHADDAI cyan
    var SKY_GOLD   = 0xffcf4a;   // SHADDAI gold
    var SKY_DARK   = 0x0a1226;   // deep hull
    var SKY_VIOLET = 0x9a5cff;   // ORACLE / QUILL violet

    var PLAZA_Y          = 200;                       // observatory floor height (well above the tallest building)
    var PLAZA_FLOOR_R    = 150;                        // visual floor radius (spans above the whole building ring)
    var PLAZA_STAND_R    = 144;                        // walkable radius (just inside the rail)
    var PLAZA_STAND_R2   = PLAZA_STAND_R * PLAZA_STAND_R;

    // Dedicated build-time materials for the sky structures (created once).
    var _skyFloorMat = new THREE.MeshStandardMaterial({
      color: 0x41597a, metalness: 0.55, roughness: 0.45,
      emissive: new THREE.Color(0x06131f), emissiveIntensity: 0.35,
    });
    var _skyGlowCy = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY_CY), transparent: true, opacity: 0.42,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    var _skyGlowGold = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY_GOLD), transparent: true, opacity: 0.40,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    var _skyBridgeMat = new THREE.MeshStandardMaterial({
      color: 0x0c1a2e, metalness: 0.70, roughness: 0.35,
      emissive: new THREE.Color(SKY_CY), emissiveIntensity: 0.35,
    });
    // Violet additive glow (ORACLE observatory + QUILL archives + purple roads).
    var _skyGlowViolet = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY_VIOLET), transparent: true, opacity: 0.42,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    // Inlaid ROAD base materials — flush paved walkways (visual only, no collision).
    var _goldRoadMat = new THREE.MeshStandardMaterial({
      color: 0x2a2205, metalness: 0.82, roughness: 0.30,
      emissive: new THREE.Color(SKY_GOLD), emissiveIntensity: 0.50,
    });
    var _violetRoadMat = new THREE.MeshStandardMaterial({
      color: 0x160b2e, metalness: 0.80, roughness: 0.32,
      emissive: new THREE.Color(SKY_VIOLET), emissiveIntensity: 0.48,
    });
    var _oracleDomeMat = new THREE.MeshStandardMaterial({
      color: 0x141026, metalness: 0.78, roughness: 0.28,
      emissive: new THREE.Color(SKY_VIOLET), emissiveIntensity: 0.20,
    });
    var _screenMat = new THREE.MeshStandardMaterial({
      color: 0x0a0820, metalness: 0.30, roughness: 0.12,
      emissive: new THREE.Color(SKY_VIOLET), emissiveIntensity: 0.55,
    });

    // ── buildRoad() — a flush, glowing inlaid walkway from (near) deck centre
    // outward along `ang`, spanning radius r0→r1. Static geometry, no collision;
    // sits flat on the deck floor (local y≈0). Reused for the gold + purple roads.
    function buildRoad(parent, ang, r0, r1, width, baseMat, glowMat) {
      var len  = r1 - r0;
      var midR = (r0 + r1) * 0.5;
      var cx   = Math.cos(ang) * midR, cz = Math.sin(ang) * midR;
      var road = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, width), baseMat);
      road.position.set(cx, 0.07, cz);
      road.rotation.y = -ang;
      parent.add(road);
      // Glowing inlaid centre seam.
      var seam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, width * 0.30), glowMat);
      seam.position.set(cx, 0.15, cz);
      seam.rotation.y = -ang;
      parent.add(seam);
      return road;
    }

    // ── makeSign() — a small illuminated marquee panel with readable text drawn
    // to a canvas texture (build-time only). Used for the ORACLE + QUILL signs.
    function makeSign(text, w, h, colorHex) {
      var cvs = document.createElement('canvas');
      cvs.width = 512; cvs.height = 128;
      var ctx = cvs.getContext('2d');
      var hex = '#' + ('000000' + (colorHex >>> 0).toString(16)).slice(-6);
      ctx.fillStyle = 'rgba(6,9,24,0.94)';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = hex; ctx.lineWidth = 6; ctx.strokeRect(5, 5, 502, 118);
      ctx.fillStyle = hex;
      ctx.font = 'bold 40px Orbitron, Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 66);
      var tex = new THREE.CanvasTexture(cvs);
      var mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      });
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    }

    // ── buildCustomLift(cfg) — a vertical lift with an arbitrary lowY/highY.
    // Same platform shape/fields as buildVerticalElevator() so update() and the
    // API treat it identically. Optionally `locked` (parked + un-boardable).
    function buildCustomLift(cfg) {
      var padX = cfg.padX, padZ = cfg.padZ;
      var gy   = cfg.baseY;
      // MULTI-STOP support: cfg.stops = ascending [y0, y1, y2 …] floors the lift
      // visits in sequence (dwelling at each). lowY/highY derive from the extremes
      // so the shared platform fields + ride-detection stay identical to a 2-point lift.
      var stops = (cfg.stops && cfg.stops.length >= 2) ? cfg.stops.slice() : null;
      var lowY  = stops ? stops[0]            : cfg.lowY;
      var highY = stops ? stops[stops.length - 1] : cfg.highY;
      // Visible rail-column height can be capped (cfg.colHeight) so a tall multi-stop
      // shaft doesn't spear the whole building — the pad rides on beyond the columns
      // as a glowing disc. Defaults to spanning the full run.
      var colHeight = (cfg.colHeight != null) ? cfg.colHeight : ((highY - gy) + 2.2);

      // Rail radius 4.75: chrome shafts stand clear of the glass capsule (R 4.05) and pad disc (R 4.0) —
      // at the old 3.6 they pierced the cab on every ride (fix 2026-11-28).
      var columnData = [];
      for (var i = 0; i < 3; i++) {
        var ang = (i / 3) * Math.PI * 2 + Math.PI / 6;
        var cx  = padX + Math.cos(ang) * 4.75;
        var cz  = padZ + Math.sin(ang) * 4.75;
        columnData.push(_makeRailColumn(cx, cz, gy, colHeight, cfg.colorHex));
      }

      var padObj  = _makePad('elev', cfg.colorHex, padX, lowY, padZ, stops ? stops.length : 2);

      // ── PHASE / TIMING START STATE ──────────────────────────────────────
      // Optional cfg.startYNorm / cfg.startDir / cfg.startPause let two lifts
      // run on OPPOSITE timing (one at the top while the other is at the
      // bottom). The initial pad Y is derived from the eased start-norm so the
      // pad spawns at its true phase position (no first-frame jump).
      var startYNorm = (cfg.startYNorm != null) ? cfg.startYNorm : 0;
      var startDir   = (cfg.startDir   != null) ? cfg.startDir   : 1;
      var eY0        = smoother(startYNorm);
      // Multi-stop stagger (owner ref 2026-11-28: pods at varied heights, never all moving in sync):
      // cfg.startStop / cfg.startSeg place the pod mid-route at load. Direction is clamped so
      // curStop+dir always names a real neighbouring floor. Defaults keep the old docked-at-ground spawn.
      var startStop = 0, startSeg = 0;
      if (stops) {
        startStop = Math.max(0, Math.min(stops.length - 1, cfg.startStop | 0));
        if (startStop >= stops.length - 1) startDir = -1;
        else if (startStop <= 0) startDir = 1;
        startSeg = Math.max(0, Math.min(0.95, (cfg.startSeg != null) ? cfg.startSeg : 0));
      }
      var startY     = stops
        ? (stops[startStop] + (stops[startStop + startDir] - stops[startStop]) * smoother(startSeg))
        : (lowY + (highY - lowY) * eY0);

      var curPos  = new THREE.Vector3(padX, startY, padZ);
      var prevPos = new THREE.Vector3(padX, startY, padZ);
      var pR      = ELEV_PAD_R;

      var p = {
        type:      'elev',
        code:      cfg.code,
        colorHex:  cfg.colorHex,
        group:     padObj.group,
        rim:       padObj.rim,
        halo:      padObj.halo,
        cabin:     padObj.cabin,
        doorOpen:  (cfg.startPause != null && cfg.startPause > 0 && startSeg === 0) ? 1 : 0,
        arrivalT:  0,
        callMat:   null,
        callGlows: [],
        columns:   columnData,
        curPos:    curPos,
        prevPos:   prevPos,
        lowY:      lowY,
        highY:     highY,
        yNorm:     startYNorm,
        dir:       startDir,
        // ── MULTI-STOP fields (null for a plain 2-point lift) ──────────────
        stops:     stops,     // ascending floor Ys, e.g. [ground, interior, observatory]
        curStop:   startStop, // index of the floor currently rested at / departing from
        segNorm:   startSeg,  // 0..1 progress within the active stop→stop segment
        stopPause: (cfg.stopPause != null) ? cfg.stopPause : ELEV_PAUSE, // dwell at each floor
        // Locked lift stays parked at lowY forever (huge dwell never elapses).
        pauseT:    cfg.locked ? 1e9 : ((cfg.startPause != null) ? cfg.startPause : ELEV_PAUSE),
        isRiding:  false,
        locked:    !!cfg.locked,
        // interiorOnly: this lift is a building's private sky-shaft — it only
        // carries a rider after the interior 2nd-level hand-off ARMS it (armed=true).
        // It never latches by walking over it in the plaza and shows no plaza prompt.
        interiorOnly: !!cfg.interiorOnly,
        armed:     false,
        label:     cfg.label,
        destLabel: cfg.destLabel,
        rideLabel: cfg.rideLabel,
        lockLabel: cfg.lockLabel || null,
        px:        padX,
        pz:        padZ,
        padR:      pR,
        padR2:     pR * pR,
        padR2Exit: (pR * EXIT_R_MULT) * (pR * EXIT_R_MULT),
      };
      if (ACCENTS_ON) {
        p.callMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.colorHex), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        var callStops = stops || [lowY, highY];
        for (var ci = 0; ci < callStops.length; ci++) {
          var call = new THREE.Mesh(GEO.callGlow, p.callMat);
          call.rotation.x = Math.PI / 2;
          call.position.set(padX, callStops[ci] + 0.22, padZ);
          call.name = 'lift-call-glow';
          scene.add(call);
          p.callGlows.push(call);
        }
      }
      platforms.push(p);
      return p;
    }

    // ── BUILD THE AGENTS' SUMMIT / SKY OBSERVATORY (static geometry, once) ──
    // A grand circular deck floating above the whole city: solid walkable floor,
    // concentric light rings, a tall glass parapet + rail. A clean, sacred summit
    // hosting the SHADDAI temple, the ORACLE observatory and the QUILL archives —
    // connected by glowing inlaid roads. No party furniture. Marquee destination.
    var _plaza = new THREE.Group();

    // Solid walkable floor disc (Cylinder axis=Y → horizontal slab). Top at y=0.
    var _pFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(PLAZA_FLOOR_R, PLAZA_FLOOR_R, 0.6, 72, 1),
      _skyFloorMat
    );
    _pFloor.position.y = -0.3;
    _plaza.add(_pFloor);

    // FINISHED HULL (2026-12-03, owner: centre top must read finished, not a
    // paper-thin disc): a rim fascia band under the deck edge, a tapered centre
    // hull cone and a hub with a glow ring + orb, so the platform reads as a
    // built structure from the side and below. The cone/hub stay inside r=95 —
    // the grand-lift shafts (r 108–130) and the rim fascia (r 147–150) never
    // cross them, and the disc's own bottom cap remains the mid underside.
    var _skyHullMat = new THREE.MeshStandardMaterial({
      color: 0x0d1a2e, metalness: 0.75, roughness: 0.35,
      emissive: new THREE.Color(SKY_CY), emissiveIntensity: 0.12, side: THREE.DoubleSide,
    });
    var _fascia = new THREE.Mesh(
      new THREE.CylinderGeometry(PLAZA_FLOOR_R, PLAZA_FLOOR_R - 1.6, 2.2, 96, 1, true), _skyHullMat);
    _fascia.position.y = -1.7; _fascia.name = 'nexus-deck-fascia'; _plaza.add(_fascia);
    var _fasciaTrim = new THREE.Mesh(
      new THREE.TorusGeometry(PLAZA_FLOOR_R - 1.6, 0.18, 6, 128), rimMat(SKY_GOLD));
    _fasciaTrim.rotation.x = Math.PI / 2; _fasciaTrim.position.y = -2.8;
    _fasciaTrim.name = 'nexus-deck-fascia-trim'; _plaza.add(_fasciaTrim);
    // SLEEK EDGE (2026-12-04 correction, owner: platform edge must read sleek,
    // no chunky connectors): two continuous light strips run the full rim —
    // a cyan deck-edge line at floor level and a gold under-line — so the
    // edge reads as one finished light band from every side.
    [[PLAZA_FLOOR_R + 0.12, -0.35, _skyGlowCy], [PLAZA_FLOOR_R - 0.7, -2.15, _skyGlowGold]].forEach(function (_el) {
      var _edgeLight = new THREE.Mesh(new THREE.TorusGeometry(_el[0], 0.14, 6, 160), _el[2]);
      _edgeLight.rotation.x = Math.PI / 2; _edgeLight.position.y = _el[1];
      _edgeLight.name = 'nexus-deck-edge-light'; _plaza.add(_edgeLight);
    });
    var _hull = new THREE.Mesh(
      new THREE.CylinderGeometry(95, 52, 7, 64, 1, true), _skyHullMat);
    _hull.position.y = -4.1; _hull.name = 'nexus-deck-hull'; _plaza.add(_hull);
    var _hub = new THREE.Mesh(
      new THREE.CylinderGeometry(52, 46, 2.2, 48, 1), _skyFloorMat);
    _hub.position.y = -8.7; _hub.name = 'nexus-deck-hub'; _plaza.add(_hub);
    var _hubRing = new THREE.Mesh(
      new THREE.TorusGeometry(46, 0.35, 6, 72), _skyGlowCy);
    _hubRing.rotation.x = Math.PI / 2; _hubRing.position.y = -9.8;
    _hubRing.name = 'nexus-deck-hub-ring'; _plaza.add(_hubRing);
    var _hubOrb = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), capOrbMat(SKY_CY));
    _hubOrb.position.y = -11.4; _hubOrb.name = 'nexus-deck-hub-orb'; _plaza.add(_hubOrb);
    // DECK UNDERSIDE STRUCTURE (2026-12-04, corrected same day: struts into
    // the buildings rejected — bridges + lifts are the only connections):
    // slim radial ribs + two under-rings finish the mid underside (r95–147)
    // so the deck reads as a built structure from below. Visual only;
    // deckList/routes unchanged.
    var _ribDummy = new THREE.Object3D();
    var _ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(95, 1.0, 1.6), _skyHullMat, 24);
    for (var _rb = 0; _rb < 24; _rb++) {
      var _ra = _rb / 24 * Math.PI * 2;
      _ribDummy.position.set(Math.cos(_ra) * 97.5, -3.4, Math.sin(_ra) * 97.5);
      _ribDummy.rotation.set(0, -_ra, 0); _ribDummy.updateMatrix();
      _ribs.setMatrixAt(_rb, _ribDummy.matrix);
    }
    _ribs.instanceMatrix.needsUpdate = true; _ribs.name = 'nexus-deck-rib'; _plaza.add(_ribs);
    [105, 130].forEach(function (_ur) {
      var _uring = new THREE.Mesh(new THREE.TorusGeometry(_ur, 0.32, 6, 128), rimMat(SKY_GOLD));
      _uring.rotation.x = Math.PI / 2; _uring.position.y = -3.8;
      _uring.name = 'nexus-deck-under-ring'; _plaza.add(_uring);
    });

    // Finished deck-top inlay: paved stone bands so the deck reads as a
    // built floor from above, not a plain black disc (2026-12-04).
    var _deckInlayMat = new THREE.MeshStandardMaterial({
      color: 0x3a4658, metalness: 0.35, roughness: 0.55,
      emissive: new THREE.Color(SKY_GOLD), emissiveIntensity: 0.06, side: THREE.DoubleSide,
    });
    [[58, 72], [92, 106], [124, 140]].forEach(function (_ib) {
      var _inlay = new THREE.Mesh(new THREE.RingGeometry(_ib[0], _ib[1], 96), _deckInlayMat);
      _inlay.rotation.x = -Math.PI / 2; _inlay.position.y = 0.05;
      _inlay.name = 'nexus-deck-inlay'; _plaza.add(_inlay);
    });

    // BUILT DECK PAVING (2026-12-04 round 4): the sky platform finishes as
    // a built surface, not a dark inlaid disc — warm stone paving rings
    // with radial seams, a finished edge cap, and a paved observatory
    // terrace. Visual only; deckList/routes unchanged, no struts to the
    // buildings (bridges + lifts stay the only connections).
    var _deckStoneMat = new THREE.MeshStandardMaterial({
      color: 0x77694f, metalness: 0.08, roughness: 0.8,
      emissive: new THREE.Color(SKY_GOLD), emissiveIntensity: 0.04, side: THREE.DoubleSide,
    });
    var _deckStoneDarkMat = new THREE.MeshStandardMaterial({
      color: 0x4a4238, metalness: 0.1, roughness: 0.85,
      emissive: new THREE.Color(SKY_GOLD), emissiveIntensity: 0.03, side: THREE.DoubleSide,
    });
    [[30, 54], [58, 90], [94, 118], [122, 144]].forEach(function (_pb, _pi) {
      var _paving = new THREE.Mesh(new THREE.RingGeometry(_pb[0], _pb[1], 96), _pi % 2 ? _deckStoneDarkMat : _deckStoneMat);
      _paving.rotation.x = -Math.PI / 2; _paving.position.y = 0.07;
      _paving.name = 'nexus-deck-paving'; _plaza.add(_paving);
    });
    var _seamDummy = new THREE.Object3D();
    var _seams = new THREE.InstancedMesh(new THREE.BoxGeometry(112, 0.08, 0.5), _deckStoneDarkMat, 24);
    for (var _sb = 0; _sb < 24; _sb++) {
      var _sa = _sb / 24 * Math.PI * 2;
      _seamDummy.position.set(Math.cos(_sa) * 88, 0.1, Math.sin(_sa) * 88);
      _seamDummy.rotation.set(0, -_sa, 0); _seamDummy.updateMatrix();
      _seams.setMatrixAt(_sb, _seamDummy.matrix);
    }
    _seams.instanceMatrix.needsUpdate = true; _seams.name = 'nexus-deck-paving-seam'; _plaza.add(_seams);
    var _edgeCap = new THREE.Mesh(new THREE.TorusGeometry(PLAZA_FLOOR_R - 0.8, 0.45, 8, 160), _deckStoneMat);
    _edgeCap.rotation.x = Math.PI / 2; _edgeCap.position.y = 0.32;
    _edgeCap.name = 'nexus-deck-edge-cap'; _plaza.add(_edgeCap);
    var _obsTerrace = new THREE.Mesh(new THREE.RingGeometry(27.5, 38, 72), _deckStoneMat);
    _obsTerrace.rotation.x = -Math.PI / 2; _obsTerrace.position.y = 0.09;
    _obsTerrace.name = 'sky-observatory-terrace'; _plaza.add(_obsTerrace);
    for (var _tl = 0; _tl < 8; _tl++) {
      var _ta = _tl / 8 * Math.PI * 2 + 0.2;
      var _tlamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), _skyGlowGold);
      _tlamp.position.set(Math.cos(_ta) * 34, 1.0, Math.sin(_ta) * 34);
      _tlamp.name = 'sky-observatory-terrace-light'; _plaza.add(_tlamp);
    }

    // Glowing concentric floor rings — the "party" light pattern.
    var _plazaRingR = [38, 70, 102, 130];
    for (var pr = 0; pr < _plazaRingR.length; pr++) {
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(_plazaRingR[pr], 0.30, 6, 96),
        (pr % 2 === 0) ? _skyGlowCy : _skyGlowGold
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.10;
      _plaza.add(ring);
    }

    // Perimeter parapet — FINISHED 2026-12-03 (owner: rails + connections at
    // the centre top must read complete): the old continuous glass cylinder +
    // mid-height rail crossed every bridge (glass and rail ran straight
    // through the walkways) and the glass top had no cap. The parapet is now
    // built AFTER the landing loop below, as glass / mid-rail / cap-rail arc
    // segments BETWEEN the bridge azimuths (temple bridge seeded here, each
    // landing bridge pushes its own), with instanced posts tying cap to deck.
    var _glassMat = new THREE.MeshStandardMaterial({
      color: 0x0e2740, metalness: 0.20, roughness: 0.06,
      emissive: new THREE.Color(SKY_CY), emissiveIntensity: 0.18,
      transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
    });
    var _bridgeAz = [-Math.PI / 2];   // temple bridge (-Z); landings push theirs below

    // HOVER-SHIP TAKEOFF PADS (2026-11-28, owner: the upper platform carries the observatory
    // and hover ship takeoff pads). Three marked pads on the Sky Nexus deck: dark disc, gold
    // ring, cyan inner ring, perimeter lights, centre chevron. Visual only — the deck floor
    // (PLAZA_STAND_R) already carries walking; pads sit inside it. Angles avoid the -Z temple
    // bridge (-90°) and the grand-lift corridors (~30° / ~210°).
    [100, 190, 340].forEach(function (deg, pi) {
      var pa = deg * Math.PI / 180, px = Math.cos(pa) * 118, pz = Math.sin(pa) * 118;
      var pad = new THREE.Group(); pad.name = 'sky-takeoff-pad-' + pi; pad.position.set(px, 0, pz);
      var disc = new THREE.Mesh(new THREE.CylinderGeometry(13, 14, 0.5, 40), _skyFloorMat); disc.position.y = 0.25; pad.add(disc);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(12.2, 0.35, 8, 64), rimMat(SKY_GOLD)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.55; pad.add(ring);
      var inner = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.22, 6, 48), _skyGlowCy); inner.rotation.x = Math.PI / 2; inner.position.y = 0.55; pad.add(inner);
      for (var li = 0; li < 8; li++) {
        var la = li / 8 * Math.PI * 2;
        var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), _skyGlowGold);
        lamp.position.set(Math.cos(la) * 11, 0.9, Math.sin(la) * 11); lamp.name = 'sky-takeoff-pad-light'; pad.add(lamp);
      }
      var chev = new THREE.Mesh(new THREE.BoxGeometry(6, 0.15, 1.2), _skyGlowGold); chev.position.y = 0.55; pad.add(chev);
      var chev2 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.15, 6), _skyGlowGold); chev2.position.y = 0.55; pad.add(chev2);
      _plaza.add(pad);
    });

    // SKY OBSERVATORY (finished 2026-12-04, owner: the observatory read plain
    // gold / janky / basic): rebuilt as an annular pavilion AROUND the glass
    // chute — the chute now rises through the dome's oculus as the observatory's
    // central light pier instead of spearing a small dome. Stepped stone tiers,
    // a mullioned glass drum, a ribbed dome with a shuttered aperture slot, a
    // fork-mounted telescope with finder + counterweight, entry steps and a
    // railed star-chart terrace. Visual only; the deck floor (PLAZA_STAND_R)
    // already carries walking around it, and the takeoff pads (r=118) and temple
    // bridge stay clear (pavilion radius 26).
    var _obs = new THREE.Group(); _obs.name = 'sky-observatory'; _plaza.add(_obs);
    var _obsBase = new THREE.Mesh(new THREE.CylinderGeometry(26, 27.5, 1.2, 56), _skyFloorMat);
    _obsBase.position.y = 0.6; _obsBase.name = 'sky-observatory-base'; _obs.add(_obsBase);
    var _obsStep = new THREE.Mesh(new THREE.CylinderGeometry(23, 24, 1.0, 56), _skyHullMat);
    _obsStep.position.y = 1.7; _obsStep.name = 'sky-observatory-step'; _obs.add(_obsStep);
    var _obsRing = new THREE.Mesh(new THREE.TorusGeometry(24.5, 0.35, 8, 80), rimMat(SKY_GOLD));
    _obsRing.rotation.x = Math.PI / 2; _obsRing.position.y = 1.25; _obsRing.name = 'sky-observatory-ring'; _obs.add(_obsRing);
    var _obsStar = new THREE.Mesh(new THREE.TorusGeometry(19, 0.22, 6, 72), _skyGlowCy);
    _obsStar.rotation.x = Math.PI / 2; _obsStar.position.y = 2.25; _obsStar.name = 'sky-observatory-star-ring'; _obs.add(_obsStar);
    // Star-chart tick marks around the terrace ring (one instanced draw).
    var _obsTicks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 0.12, 1.6), rimMat(SKY_GOLD), 24);
    var _obsDummy = new THREE.Object3D();
    for (var _ot = 0; _ot < 24; _ot++) {
      var _ota = _ot / 24 * Math.PI * 2;
      _obsDummy.position.set(Math.cos(_ota) * 21, 2.28, Math.sin(_ota) * 21);
      _obsDummy.rotation.set(0, -_ota, 0); _obsDummy.updateMatrix();
      _obsTicks.setMatrixAt(_ot, _obsDummy.matrix);
    }
    _obsTicks.instanceMatrix.needsUpdate = true; _obsTicks.name = 'sky-observatory-tick'; _obs.add(_obsTicks);
    // Oculus collar where the glass chute rises through the pavilion centre.
    var _obsOculus = new THREE.Mesh(new THREE.TorusGeometry(11, 0.5, 8, 56), rimMat(SKY_CY));
    _obsOculus.rotation.x = Math.PI / 2; _obsOculus.position.y = 2.3; _obsOculus.name = 'sky-observatory-oculus'; _obs.add(_obsOculus);
    var _obsDrum = new THREE.Mesh(new THREE.CylinderGeometry(20, 20.8, 6, 48, 1, true), _glassMat);
    _obsDrum.position.y = 5.2; _obsDrum.name = 'sky-observatory-drum'; _obs.add(_obsDrum);
    var _obsMullions = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.28, 6, 8), rimMat(SKY_CY), 16);
    for (var _om = 0; _om < 16; _om++) {
      var _oma = _om / 16 * Math.PI * 2;
      _obsDummy.position.set(Math.cos(_oma) * 20.2, 5.2, Math.sin(_oma) * 20.2);
      _obsDummy.rotation.set(0, 0, 0); _obsDummy.updateMatrix();
      _obsMullions.setMatrixAt(_om, _obsDummy.matrix);
    }
    _obsMullions.instanceMatrix.needsUpdate = true; _obsMullions.name = 'sky-observatory-mullion'; _obs.add(_obsMullions);
    [2.2, 8.2].forEach(function (_dy) {
      var _dring = new THREE.Mesh(new THREE.TorusGeometry(20.2, 0.3, 8, 72), rimMat(SKY_GOLD));
      _dring.rotation.x = Math.PI / 2; _dring.position.y = _dy; _dring.name = 'sky-observatory-drum-ring'; _obs.add(_dring);
    });
    var _obsDome = new THREE.Mesh(new THREE.SphereGeometry(20, 44, 22, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2a1a4a, metalness: 0.45, roughness: 0.22, emissive: new THREE.Color(0xc084fc), emissiveIntensity: 0.18, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    _obsDome.position.y = 8.2; _obsDome.name = 'sky-observatory-dome'; _obs.add(_obsDome);
    // Dome meridian ribs (one instanced draw of half-torus arcs).
    var _obsRibs = new THREE.InstancedMesh(new THREE.TorusGeometry(20.1, 0.22, 6, 28, Math.PI), rimMat(SKY_GOLD), 12);
    for (var _or2 = 0; _or2 < 12; _or2++) {
      _obsDummy.position.set(0, 8.2, 0);
      _obsDummy.rotation.set(0, _or2 / 12 * Math.PI * 2, 0); _obsDummy.updateMatrix();
      _obsRibs.setMatrixAt(_or2, _obsDummy.matrix);
    }
    _obsRibs.instanceMatrix.needsUpdate = true; _obsRibs.name = 'sky-observatory-dome-rib'; _obs.add(_obsRibs);
    var _obsApex = new THREE.Mesh(new THREE.TorusGeometry(7, 0.45, 8, 48), rimMat(SKY_CY));
    _obsApex.rotation.x = Math.PI / 2; _obsApex.position.y = 27.4; _obsApex.name = 'sky-observatory-oculus'; _obs.add(_obsApex);
    // Shuttered aperture slot over the telescope line (-Z).
    var _obsSlot = new THREE.Mesh(new THREE.BoxGeometry(5, 0.6, 18), rimMat(SKY_GOLD));
    _obsSlot.position.set(0, 24.5, -8); _obsSlot.rotation.x = -0.5; _obsSlot.name = 'sky-observatory-slot'; _obs.add(_obsSlot);
    [-1, 1].forEach(function (_ss) {
      var _shutter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 17), _skyHullMat);
      _shutter.position.set(_ss * 3.6, 24.2, -8); _shutter.rotation.x = -0.5;
      _shutter.name = 'sky-observatory-shutter'; _obs.add(_shutter);
    });
    // Fork-mounted telescope: pier, fork arms, tube, finder, counterweight.
    var _obsMount = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.4, 6, 14), _skyFloorMat);
    _obsMount.position.set(0, 5.2, -9); _obsMount.name = 'sky-observatory-mount'; _obs.add(_obsMount);
    [-1, 1].forEach(function (_fs) {
      var _fork = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.5, 1.6), rimMat(SKY_CY));
      _fork.position.set(_fs * 2.2, 9.4, -9); _fork.name = 'sky-observatory-fork'; _obs.add(_fork);
    });
    var _obsScope = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 20, 14), rimMat(SKY_CY));
    _obsScope.position.set(0, 12.5, -11); _obsScope.rotation.x = -0.62; _obsScope.name = 'sky-observatory-telescope'; _obs.add(_obsScope);
    var _obsFinder = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 7, 8), rimMat(SKY_GOLD));
    _obsFinder.position.set(1.9, 14, -12.5); _obsFinder.rotation.x = -0.62; _obsFinder.name = 'sky-observatory-finder'; _obs.add(_obsFinder);
    var _obsWeight = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 1.6, 12), _skyHullMat);
    _obsWeight.position.set(0, 7.6, -5.2); _obsWeight.rotation.x = -0.62; _obsWeight.name = 'sky-observatory-counterweight'; _obs.add(_obsWeight);
    // Entry door + steps on the south face, terrace rail + lamps.
    var _obsDoor = new THREE.Mesh(new THREE.BoxGeometry(4.2, 5.4, 0.5), rimMat(SKY_GOLD));
    _obsDoor.position.set(0, 4.9, 20.4); _obsDoor.name = 'sky-observatory-door'; _obs.add(_obsDoor);
    [0, 1, 2].forEach(function (_si2) {
      var _ostep = new THREE.Mesh(new THREE.BoxGeometry(6 - _si2, 0.5, 1.6), _skyFloorMat);
      _ostep.position.set(0, 1.9 - _si2 * 0.55, 22.4 + _si2 * 1.5); _ostep.name = 'sky-observatory-step'; _obs.add(_ostep);
    });
    var _obsRail = new THREE.Mesh(new THREE.TorusGeometry(25, 0.22, 6, 80), rimMat(SKY_CY));
    _obsRail.rotation.x = Math.PI / 2; _obsRail.position.y = 3.6; _obsRail.name = 'sky-observatory-rail'; _obs.add(_obsRail);
    var _obsPosts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 1.5, 6), rimMat(SKY_CY), 20);
    for (var _op = 0; _op < 20; _op++) {
      var _opa = _op / 20 * Math.PI * 2;
      _obsDummy.position.set(Math.cos(_opa) * 25, 2.85, Math.sin(_opa) * 25);
      _obsDummy.rotation.set(0, 0, 0); _obsDummy.updateMatrix();
      _obsPosts.setMatrixAt(_op, _obsDummy.matrix);
    }
    _obsPosts.instanceMatrix.needsUpdate = true; _obsPosts.name = 'sky-observatory-rail-post'; _obs.add(_obsPosts);
    for (var oi = 0; oi < 6; oi++) {
      var oa = oi / 6 * Math.PI * 2;
      var olamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), _skyGlowGold);
      olamp.position.set(Math.cos(oa) * 24, 2.9, Math.sin(oa) * 24); olamp.name = 'sky-observatory-light'; _obs.add(olamp);
    }

    // OBSERVATORY FINISH + WALKWAY (2026-12-04 correction, owner: observatory
    // still reads basic, its walkway does not connect, nothing may sit in the
    // walkway): dome latitude bands + a door portico finish the pavilion, and
    // a finished walkway now runs from the entry steps south to the deck ring
    // road — aligned thresholds at both ends, clear of every prop.
    [0.38, 0.68].forEach(function (_lf) {
      var _la = _lf * Math.PI / 2;
      var _band = new THREE.Mesh(new THREE.TorusGeometry(20 * Math.cos(_la) * 1.005, 0.16, 6, 72), rimMat(SKY_GOLD));
      _band.rotation.x = Math.PI / 2; _band.position.y = 8.2 + 20 * Math.sin(_la);
      _band.name = 'sky-observatory-dome-band'; _obs.add(_band);
    });
    [-1, 1].forEach(function (_ps) {
      var _pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 6.4, 10), rimMat(SKY_GOLD));
      _pPost.position.set(_ps * 3.4, 5.4, 22.2); _pPost.name = 'sky-observatory-portico'; _obs.add(_pPost);
    });
    var _pLintel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.7, 1.1), _skyFloorMat);
    _pLintel.position.set(0, 8.9, 22.2); _pLintel.name = 'sky-observatory-portico'; _obs.add(_pLintel);
    var _pGlow = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.14, 0.5), _skyGlowGold);
    _pGlow.position.set(0, 8.5, 22.2); _pGlow.name = 'sky-observatory-portico-glow'; _obs.add(_pGlow);
    var _oWalk = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.22, 17), _skyFloorMat);
    _oWalk.position.set(0, 0.11, 33.5); _oWalk.name = 'sky-observatory-walkway'; _obs.add(_oWalk);
    [-1, 1].forEach(function (_ws) {
      var _wEdge = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 17), rimMat(SKY_GOLD));
      _wEdge.position.set(_ws * 3.05, 0.16, 33.5); _wEdge.name = 'sky-observatory-walkway-edge'; _obs.add(_wEdge);
      var _wLamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), _skyGlowCy);
      _wLamp.position.set(_ws * 3.05, 0.85, 41); _wLamp.name = 'sky-observatory-walkway-light'; _obs.add(_wLamp);
    });
    var _oSeam = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.26, 17), _skyGlowGold);
    _oSeam.position.set(0, 0.14, 33.5); _oSeam.name = 'sky-observatory-walkway-seam'; _obs.add(_oSeam);
    var _oThresh = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.3, 2.2), _skyFloorMat);
    _oThresh.position.set(0, 0.15, 25.6); _oThresh.name = 'sky-observatory-walkway-threshold'; _obs.add(_oThresh);

    // (REMOVED 2026-07-04) The "party/bazaar" décor — perimeter LANTERN pillars,
    // scattered SEATING clusters, and the central HOLO-FOUNTAIN beacon — has been
    // stripped out. The deck is now a clean, sacred AGENTS' SUMMIT: the temples
    // and their glowing roads carry the space, not market/party furniture.

    // ── (RETIRED 2026-07-05) PER-BUILDING GROUND SKY-LIFTS ─────────────────
    // This loop used to build a SECOND elevator per building — a ground SKY-LIFT
    // out beside the building that rode straight to the Sky Nexus, plus its own
    // Nexus landing + bridge + ground station. That made TWO lifts per building
    // (this one + the lounge lift). Per the owner's single-shaft flow, the two are
    // now UNIFIED into ONE multi-stop lift (lounge → interior → observatory), built
    // in the PILLAR-PAVILION loop below — which now also builds each building's
    // Sky-Nexus landing + bridge (at the lounge-lift XZ, so its top stop lands on
    // solid floor). Nothing is placed here anymore. `_buildLoungeObsLanding()` and
    // the unified lift replace everything this block used to do.

    // helper — a building's Sky-Nexus arrival landing + a walkable neon bridge back
    // to the main deck, both parented to _plaza (local XZ == world XZ; local y 0 ==
    // world PLAZA_Y). Registers walkable deckList patches at y=PLAZA_Y so the rider
    // steps off the unified lift's TOP stop onto solid floor and walks in to the Nexus.
    var OBS_LAND_R = 14;                       // per-building observatory landing radius
    function _buildLoungeObsLanding(lx, lz, col, code) {
      var az   = Math.atan2(lz, lx);           // azimuth of this building's shaft
      _bridgeAz.push(az);                      // parapet gap where this bridge crosses the deck edge
      var cA   = Math.cos(az), sA = Math.sin(az);
      var outR = Math.hypot(lx, lz);           // landing sits directly above the lounge lift
      var inR  = PLAZA_STAND_R - 6;            // bridge meets the main deck just inside its rail
      // LANDING DISC (solid, walkable) floating above the building at Nexus height.
      var _land = new THREE.Mesh(
        new THREE.CylinderGeometry(OBS_LAND_R, OBS_LAND_R + 2, 1.0, 40, 1), _skyFloorMat);
      _land.position.set(lx, -0.5, lz); _plaza.add(_land);
      var _lRim = new THREE.Mesh(new THREE.TorusGeometry(OBS_LAND_R, 0.34, 8, 56), rimMat(col));
      _lRim.rotation.x = Math.PI / 2; _lRim.position.set(lx, 0.34, lz); _plaza.add(_lRim);
      var _lArch = new THREE.Mesh(new THREE.TorusGeometry(4.8, 0.3, 8, 40), rimMat(col));
      _lArch.position.set(lx, 5.4, lz); _lArch.rotation.y = -az; _plaza.add(_lArch);
      // Arch feet (2026-12-03): two posts tie the ring to the landing disc at
      // its lower-side points (radial ±3.39, ring centreline y≈2.0 there) —
      // the ring no longer floats 0.3 above the deck.
      for (var af = 0; af < 2; af++) {
        var _aOff = (af === 0 ? -1 : 1) * 3.39;
        var _foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 2.3, 8, 1), rimMat(col));
        _foot.position.set(lx - sA * _aOff * 1.42, 1.15, lz + cA * _aOff * 1.42);
        _foot.name = 'nexus-landing-arch-foot'; _plaza.add(_foot);
      }
      deckList.push({ x: lx, z: lz, y: PLAZA_Y, r2: (OBS_LAND_R - 1) * (OBS_LAND_R - 1) });
      // WELL-LIT WALKABLE BRIDGE from the main deck edge out to this landing.
      var brOut = outR - (OBS_LAND_R - 5);
      var midR  = (inR + brOut) * 0.5;
      var len   = Math.max(6, brOut - inR);
      var floor = new THREE.Mesh(new THREE.BoxGeometry(len, 2.2, 16), _skyFloorMat);
      floor.position.set(cA * midR, -1.1, sA * midR); floor.rotation.y = -az;
      floor.name = 'nexus-roof-bridge-deck'; _plaza.add(floor);
      // Sleek bridge finish (2026-12-04 correction): under-glow strip, edge
      // light lines and a landing threshold plate — the bridge reads as a
      // finished skybridge, never a bare plank or a diagonal strut.
      var _bUnder = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 1.6), haloMat(col));
      _bUnder.position.set(cA * midR, -0.78, sA * midR); _bUnder.rotation.y = -az;
      _bUnder.name = 'nexus-roof-bridge-underglow'; _plaza.add(_bUnder);
      [-1, 1].forEach(function (_bs) {
        var _bEdge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.3), haloMat(col));
        _bEdge.position.set(cA * midR - sA * _bs * 5.7, 0.06, sA * midR + cA * _bs * 5.7);
        _bEdge.rotation.y = -az; _bEdge.name = 'nexus-roof-bridge-light'; _plaza.add(_bEdge);
      });
      var _bThresh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.3, 12.6), _skyFloorMat);
      _bThresh.position.set(cA * brOut, 0.12, sA * brOut); _bThresh.rotation.y = -az;
      _bThresh.name = 'nexus-roof-bridge-threshold'; _plaza.add(_bThresh);
      // register the bridge as a CONTINUOUS walkable corridor (fixes the invisible line that
      // blocked the mini-bridges — the sparse deckList patches below left dead gaps).
      if (window.addWorldBridge) window.addWorldBridge(cA * inR, sA * inR, PLAZA_Y, cA * brOut, sA * brOut, PLAZA_Y, 6);
      var seam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, 2.0), haloMat(col));
      seam.position.set(cA * midR, 0.1, sA * midR); seam.rotation.y = -az; _plaza.add(seam);
      for (var rr = 0; rr < 2; rr++) {
        var off  = (rr === 0 ? -1 : 1) * 5.5;
        var rail = new THREE.Mesh(new THREE.BoxGeometry(len, 1.8, 0.5), rimMat(col));
        rail.position.set(cA * midR - sA * off, 0.9, sA * midR + cA * off);
        rail.rotation.y = -az; _plaza.add(rail);
      }
      // Threshold collar (2026-12-03): a finished plate + glow strip where the
      // bridge crosses the deck edge through its parapet gap, so the
      // bridge-to-deck connection reads built, not butt-jointed.
      var _collar = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.35, 12.4), _skyFloorMat);
      _collar.position.set(cA * (PLAZA_FLOOR_R - 2), 0.18, sA * (PLAZA_FLOOR_R - 2));
      _collar.rotation.y = -az; _collar.name = 'nexus-landing-collar'; _plaza.add(_collar);
      var _collarGlow = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 2.0), haloMat(col));
      _collarGlow.position.set(cA * (PLAZA_FLOOR_R - 2), 0.4, sA * (PLAZA_FLOOR_R - 2));
      _collarGlow.rotation.y = -az; _collarGlow.name = 'nexus-landing-collar-glow'; _plaza.add(_collarGlow);
      // Destination sign (2026-12-16 polish pass): bridges had origin signs only —
      // name where this skybridge lands, facing the plaza centre over the collar.
      if (code) {
        var _destSign = makeSign(code + ' BRIDGE', 11, 2.0, col);
        _destSign.position.set(cA * (PLAZA_FLOOR_R - 2), 5.4, sA * (PLAZA_FLOOR_R - 2));
        _destSign.rotation.y = -az - Math.PI / 2;
        _destSign.name = 'nexus-bridge-destination-sign'; _destSign.userData.signText = code + ' BRIDGE';
        _plaza.add(_destSign);
      }
      // ROOFTOP ENTRANCE (2026-12-04 correction, owner: bridges land at a
      // rooftop entrance with elevator/portal access): a portal frame spans
      // the bridge at the landing threshold and elevator doors flank the lift
      // pad on the outward side — the bridge arrives AT the building's roof
      // entrance, aligned with the walkway, nothing standing in the path.
      [-1, 1].forEach(function (_es) {
        var _ePost = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 6.8, 10), rimMat(col));
        _ePost.position.set(cA * brOut - sA * _es * 6.3, 3.4, sA * brOut + cA * _es * 6.3);
        _ePost.name = 'nexus-rooftop-entrance-post'; _plaza.add(_ePost);
        var _eDoor = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5.2, 2.6), _skyFloorMat);
        _eDoor.position.set(lx + cA * 6.4 - sA * _es * 1.45, 2.6, lz + sA * 6.4 + cA * _es * 1.45);
        _eDoor.rotation.y = -az; _eDoor.name = 'nexus-rooftop-entrance-door'; _plaza.add(_eDoor);
        var _eDoorGlow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 0.22), haloMat(col));
        _eDoorGlow.position.set(lx + cA * 6.4 - sA * _es * 0.12, 2.6, lz + sA * 6.4 + cA * _es * 0.12);
        _eDoorGlow.rotation.y = -az; _eDoorGlow.name = 'nexus-rooftop-entrance-door-glow'; _plaza.add(_eDoorGlow);
      });
      var _eLintel = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 13.4), _skyFloorMat);
      _eLintel.position.set(cA * brOut, 7.1, sA * brOut); _eLintel.rotation.y = -az;
      _eLintel.name = 'nexus-rooftop-entrance-lintel'; _plaza.add(_eLintel);
      var _eLintelGlow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 13.4), haloMat(col));
      _eLintelGlow.position.set(cA * brOut, 6.7, sA * brOut); _eLintelGlow.rotation.y = -az;
      _eLintelGlow.name = 'nexus-rooftop-entrance-glow'; _plaza.add(_eLintelGlow);
      var steps = Math.max(2, Math.round(len / 10));
      for (var st = 0; st <= steps; st++) {
        var rAt = inR + (len * st / steps);
        deckList.push({ x: cA * rAt, z: sA * rAt, y: PLAZA_Y, r2: 6.0 * 6.0 });
      }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // PILLAR-PAVILION LOUNGE LIFTS (2026-07-05) — ONE clean lift per building.
    // Each agent building now stands lifted on huge pillars (world-buildings.js
    // AGENT_LIFT=46) with an open walk-through lounge under it at ground level.
    // This lift stands to the SIDE inside that lounge (never in the doorway axis)
    // and rides the player straight UP from the lounge onto the building's elevated
    // floor — a walkable deck spanning the footprint — landing them at the entrance.
    // Separate from the SKY-LIFTS above (those go all the way to the Sky Nexus).
    // Interiors (tool/game rooms on the elevated floor) are a later pass.
    // ═══════════════════════════════════════════════════════════════════════
    var BUILD_LIFT = 46;                                  // MUST match world-buildings.js AGENT_LIFT
    var LOUNGE_FP  = { NEXUS: 140, QUILL: 258, PIKADON: 145, TURTLE: 140, ZEROX: 145, ORACLE: 138 };
    // Pod stagger table (owner ref 2026-11-28): the six building pods start at varied floors/heights so the
    // agent city reads as many glass pods riding chrome shafts at once, never six pods moving in lockstep.
    var _podStagger = [
      { stop: 0, seg: 0,    dir: 1,  pause: 3.6 },
      { stop: 0, seg: 0.55, dir: 1,  pause: 0 },
      { stop: 1, seg: 0,    dir: 1,  pause: 1.8 },
      { stop: 1, seg: 0.45, dir: -1, pause: 0 },
      { stop: 2, seg: 0,    dir: -1, pause: 2.6 },
      { stop: 0, seg: 0.25, dir: 1,  pause: 0.9 },
    ];
    var _liftIdx = 0;
    sectors.forEach(function (s) {
      var code = String(s.code).toUpperCase();
      if (code === 'SHADDAI') return;                     // sky temple — no ground building
      var bx = s.pos[0], bz = s.pos[1];
      var fp = LOUNGE_FP[code] || 140;
      var col = (s.color != null) ? s.color : SKY_CY;
      // Direction toward world-centre (the entrance faces this) + its tangent (the side).
      var toC = Math.atan2(-bz, -bx);
      var tx  = -Math.sin(toC), tz = Math.cos(toC);       // unit tangent
      // Pad offset to ONE SIDE inside the lounge, pushed further out (0.28→0.38 fp,
      // min 34u) so the lift NEVER sits on the agent's talk spot. The agent stands
      // at the building centre (world-dialogue TALK_RADIUS=14u); this keeps the lift
      // pad + its [R]-to-ride zone well clear of that talk zone (no prompt collision).
      var SIDE = Math.max(34, fp * 0.38);
      var lx  = bx + tx * SIDE;
      var lz  = bz + tz * SIDE;
      var gY  = (getGroundY(lx, lz) || 0);
      var interiorY = gY + BUILD_LIFT;                     // elevated building floor level (stop 2)
      var obsY      = PLAZA_Y;                             // Sky Nexus / observatory level (stop 3)

      // STOP-2 landing: the whole elevated footprint is a SOLID walkable floor (the
      // building's upper deck) so a rider steps off the lift onto real ground there.
      // Upper-floor deck: radius = full building footprint (fp) so the player can walk
      // anywhere on the elevated level without falling through near the walls.
      // Old value fp*0.42 was too small — players at the wall face (~fp*0.46) or near
      // corners (~fp*0.65) exited the zone and dropped to terrain. fp*1.0 covers every
      // building shape (circle r≤88, box corners ≤fp*0.65).
      deckList.push({ x: bx, z: bz, y: interiorY, r2: fp * fp });
      // STOP-3 landing + bridge: a walkable disc floating above the building at Nexus
      // height, joined to the main deck by a neon bridge (so the top stop lands solid).
      _buildLoungeObsLanding(lx, lz, col, code);

      // ── THE ONE UNIFIED LIFT — three stops on ONE shaft ──────────────────
      //   stop 0  ground / lounge      (board here, talk to the agents)
      //   stop 1  building interior    (elevated floor deck — step off to explore)
      //   stop 2  observatory / Nexus  (continue up the SAME lift to the Sky Nexus)
      // It dwells at every floor, so you ride lounge→interior, step off, then re-board
      // to continue interior→observatory. Rail columns are capped near the interior
      // level (colHeight) so the shaft doesn't spear the building; the pad rides on up
      // to the observatory as a glowing disc. Registered as the building's lift so the
      // interiors hand-off (forceBoardBuilding) drives this same shaft.
      var _stag = _podStagger[_liftIdx % _podStagger.length]; _liftIdx++;
      var _ul = buildCustomLift({
        code:      code + '-LIFT',
        padX:      lx, padZ: lz, baseY: gY,
        stops:     [gY + 0.08, interiorY, obsY],
        stopPause: 3.6,                                    // generous dwell → easy step-off at each floor
        colHeight: BUILD_LIFT + 8,                         // visible shaft ≈ lounge→interior only
        colorHex:  col,
        label:     code + ' LIFT',
        destLabel: code + ' — INTERIOR / OBSERVATORY',
        rideLabel: 'RIDE UP INTO ' + code,
        locked:    false, interiorOnly: false,
        startStop: _stag.stop, startSeg: _stag.seg, startDir: _stag.dir, startPause: _stag.pause,
      });
      _buildingLifts[code] = _ul;

      // Landing rims (interior + ground) + boarding posts with signs at BOTH floors, so the boarding point
      // reads clearly from the lounge and from the building floor. (The old ground beacon floated at the shaft
      // centre — inside the glass cab where the rider stands; the post now stands beside the pad, 2026-11-28.)
      try {
        var _lrim = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.22, 8, 48), rimMat(col));
        _lrim.rotation.x = Math.PI / 2; _lrim.position.set(lx, interiorY + 0.2, lz); scene.add(_lrim);
        var _grim = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.24, 8, 56), rimMat(col));
        _grim.rotation.x = Math.PI / 2; _grim.position.set(lx, gY + 0.2, lz); scene.add(_grim);
        // Landing floor inlay (2026-11-28 agent-building floors polish): inner accent rings so both floors read finished.
        var _lin = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.09, 6, 48), rimMat(col));
        _lin.rotation.x = Math.PI / 2; _lin.position.set(lx, interiorY + 0.22, lz); _lin.name = 'agent-landing-inlay'; scene.add(_lin);
        var _gin = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.09, 6, 56), rimMat(col));
        _gin.rotation.x = Math.PI / 2; _gin.position.set(lx, gY + 0.22, lz); _gin.name = 'agent-landing-inlay'; scene.add(_gin);
        // Boarding post on the centre-facing side of the pad (clear of the cab's 4.75 rail circle).
        var _postX = lx + Math.cos(toC) * 7.4, _postZ = lz + Math.sin(toC) * 7.4;
        var _postGeo = new THREE.CylinderGeometry(0.16, 0.22, 4.6, 10, 1);
        var _gpost = new THREE.Mesh(_postGeo, MAT.chromeRail);
        _gpost.position.set(_postX, gY + 2.3, _postZ); scene.add(_gpost);
        var _lbea = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), capOrbMat(col));
        _lbea.position.set(_postX, gY + 4.9, _postZ); scene.add(_lbea);
        var _gsign = makeSign(code + ' · GROUND', 7.5, 1.9, col);
        _gsign.position.set(_postX, gY + 6.4, _postZ); _gsign.rotation.y = Math.PI / 2 - toC; scene.add(_gsign);
        var _ipost = new THREE.Mesh(_postGeo, MAT.chromeRail);
        _ipost.position.set(_postX, interiorY + 2.3, _postZ); scene.add(_ipost);
        var _ibea = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), capOrbMat(col));
        _ibea.position.set(_postX, interiorY + 4.9, _postZ); scene.add(_ibea);
        var _isign = makeSign(code + ' · FLOOR 2', 7.5, 1.9, col);
        _isign.position.set(_postX, interiorY + 6.4, _postZ); _isign.rotation.y = Math.PI / 2 - toC; scene.add(_isign);
      } catch (_e) { /* decor is optional — never block world load */ }
    });

    // ── PLATFORM-TO-BUILDING CONNECTION (2026-12-04 correction, owner: the
    // blue diagonal struts into the buildings are extra and rejected): the
    // deck is NOT strut-connected to any building. Each building connects by
    // its sleek roof bridge to its rooftop entrance (built in
    // _buildLoungeObsLanding above) and by its unified lift. Underside ribs
    // and rings stay as the deck's own finished structure only.

    // ── FINISHED PARAPET (2026-12-03) — glass + mid-rail + cap-rail arc
    // segments between the bridge azimuths, posts tying cap to deck. Gaps are
    // centred on every bridge (temple + 6 landings) with a 0.075 rad guard, so
    // no glass or rail crosses a walkway. Cylinder theta: three.js places
    // vertices at x=r·sinθ, z=r·cosθ, so azimuth az = π/2 − θ and a segment
    // az∈[segA,segB] is thetaStart = π/2 − segB, thetaLength = segB − segA.
    // Torus arcs start at +X and sweep toward +Z once rotation.x=π/2, so a
    // segment group rotated y=−segA starts its arc at azimuth segA.
    var _PAR_R = PLAZA_FLOOR_R - 1.4, _PAR_H = 3.2, _PAR_GUARD = 0.075;
    var _parAz = _bridgeAz.slice().sort(function (a, b) { return a - b; });
    function _parSegment(segA, segB) {
      var segLen = segB - segA;
      if (segLen <= 0.02) return;
      var glass = new THREE.Mesh(
        new THREE.CylinderGeometry(_PAR_R, _PAR_R, _PAR_H, Math.max(4, Math.round(segLen * 24)), 1, true, Math.PI / 2 - segB, segLen),
        _glassMat);
      glass.position.y = _PAR_H / 2; glass.name = 'nexus-parapet-glass'; _plaza.add(glass);
      var grp = new THREE.Group(); grp.rotation.y = -segA; _plaza.add(grp);
      var mid = new THREE.Mesh(new THREE.TorusGeometry(_PAR_R - 0.6, 0.4, 8, Math.max(6, Math.round(segLen * 20)), segLen), rimMat(SKY_CY));
      mid.rotation.x = Math.PI / 2; mid.position.y = 1.6; mid.name = 'nexus-parapet-midrail'; grp.add(mid);
      var cap = new THREE.Mesh(new THREE.TorusGeometry(_PAR_R, 0.3, 8, Math.max(6, Math.round(segLen * 20)), segLen), rimMat(SKY_CY));
      cap.rotation.x = Math.PI / 2; cap.position.y = _PAR_H; cap.name = 'nexus-parapet-caprail'; grp.add(cap);
    }
    for (var _pg = 0; _pg < _parAz.length; _pg++) {
      var _segA = _parAz[_pg] + _PAR_GUARD;
      var _segB = ((_pg + 1 < _parAz.length) ? _parAz[_pg + 1] : _parAz[0] + Math.PI * 2) - _PAR_GUARD;
      _parSegment(_segA, _segB);
    }
    // Posts: one InstancedMesh, every 7.5°, skipping the bridge guards.
    var _postSpots = [];
    for (var _pp = 0; _pp < 48; _pp++) {
      var _pa2 = _pp / 48 * Math.PI * 2;
      var _clear = true;
      for (var _pb = 0; _pb < _parAz.length; _pb++) {
        var _pd = Math.abs(_pa2 - _parAz[_pb]) % (Math.PI * 2);
        if (_pd > Math.PI) _pd = Math.PI * 2 - _pd;
        if (_pd < _PAR_GUARD + 0.02) { _clear = false; break; }
      }
      if (_clear) _postSpots.push(_pa2);
    }
    var _posts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.26, _PAR_H, 8, 1), MAT.chromeRail, _postSpots.length);
    var _pdummy = new THREE.Object3D();
    for (var _pi2 = 0; _pi2 < _postSpots.length; _pi2++) {
      _pdummy.position.set(Math.cos(_postSpots[_pi2]) * _PAR_R, _PAR_H / 2, Math.sin(_postSpots[_pi2]) * _PAR_R);
      _pdummy.rotation.set(0, 0, 0); _pdummy.updateMatrix();
      _posts.setMatrixAt(_pi2, _pdummy.matrix);
    }
    _posts.instanceMatrix.needsUpdate = true; _posts.name = 'nexus-parapet-posts'; _plaza.add(_posts);

    _plaza.position.set(0, PLAZA_Y, 0);
    scene.add(_plaza);

    // Register the Nexus deck as a big SOLID WALKABLE FLOOR (deckList).
    deckList.push({ x: 0, z: 0, y: PLAZA_Y, r2: PLAZA_STAND_R2 });

    // ── TWO GRAND STATIONS — one on each side, so a lift is almost always
    // near the ground to board (they run on OPPOSITE timing). Each is a
    // prominent transit hub in the open plaza, clear of the temple and every
    // building. Radius ≤130 sits INSIDE the deck-edge skybridges (BR_IN≈138)
    // and well inside the walkable deck (144), so each lift tops out cleanly ON
    // the deck floor — not under/inside a skybridge, landing or temple bridge.
    //
    // CLIP FIX (2026-07-04): the agent buildings sit on a hexagon every 60°, and
    // each has a per-building SKY-LIFT + LANDING + SKYBRIDGE radiating along its
    // own heading (ORACLE=+X/0°, ZEROX=−X/180°, QUILL=60°, NEXUS=120°, TURTLE=
    // −60°, PIKADON=−120°); the SHADDAI temple bridge runs out along −Z (−90°).
    // Boarding the grand lifts on 0°/180° (the old spots) put their shafts right
    // on top of the ORACLE/ZEROX skylifts and under those skybridges. We now
    // reject any candidate whose heading falls inside a guard band around ANY of
    // those radial corridors, so the grand shafts sit in the OPEN gaps between
    // buildings and never pass through a structure on the way up.
    var _corridorAng = [-Math.PI / 2];          // −Z golden temple bridge
    for (var _si = 0; _si < sectors.length; _si++) {
      var _sp = sectors[_si].pos;
      if (_sp[0] === 0 && _sp[1] === 0) continue; // skip the central Source
      _corridorAng.push(Math.atan2(_sp[1], _sp[0]));
    }
    var _CORRIDOR_GUARD = 0.32;                  // ~18° clearance from every corridor
    function _angDiff(a, b) {
      var d = Math.abs(a - b) % (Math.PI * 2);
      return d > Math.PI ? (Math.PI * 2 - d) : d;
    }
    function _clearsCorridors(a) {
      for (var ci = 0; ci < _corridorAng.length; ci++) {
        if (_angDiff(a, _corridorAng[ci]) < _CORRIDOR_GUARD) return false;
      }
      return true;
    }
    // Marketplace surface openings (world-underground-bazaar.js, anchor = world centre):
    // centre gap r=14 m + six glass oculi r=5 m on the 28 m ring (U=7/1.8 units/m).
    // The station slab (r=12) must clear every opening. The old sweep ignored them
    // and parked both grand stations dead-centre on oculi (0.9u from hole centres,
    // r=108.9 at the 30°/210° gap headings) — the marketplace ground patch then discarded
    // the docked pad/station fragments inside the holes. Clearance = hole r + slab r.
    var _bzU = 7 / 1.8;
    var _bzHoles = [{ x: 0, z: 0, need: 14 * _bzU + 12 }];
    for (var _bk = 0; _bk < 6; _bk++) {
      var _ba = (30 + 60 * _bk) * Math.PI / 180;
      _bzHoles.push({ x: Math.cos(_ba) * 28 * _bzU, z: -Math.sin(_ba) * 28 * _bzU, need: 5 * _bzU + 12 });
    }
    function _clearsBazaarHoles(x, z) {
      for (var i = 0; i < _bzHoles.length; i++) {
        var h = _bzHoles[i], dx = x - h.x, dz = z - h.z;
        if (dx * dx + dz * dz < h.need * h.need) return false;
      }
      return true;
    }

    // pickStationSpot(preferAng) sweeps outward around a preferred heading for a
    // spot whose whole shaft clears every building footprint, every deck
    // corridor AND every marketplace surface opening. preferAng should already be
    // aimed at an open gap (e.g. 30°).
    function pickStationSpot(preferAng) {
      // Angular offsets fanned symmetrically out from the preferred heading so
      // the chosen spot stays as close as possible to the requested side.
      // Fine 0.04 rad steps: the oculi sit at the gap centres, so the clear
      // spots hug the corridor-guard edges and coarse steps miss them.
      var offs = [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, 0.16, -0.16,
                  0.20, -0.20, 0.24, -0.24, 0.28, -0.28, 0.32, -0.32,
                  0.40, -0.40, 0.48, -0.48, 0.56, -0.56, 0.64, -0.64];
      for (var radius = 108; radius <= 130; radius += 2) {
        for (var oi = 0; oi < offs.length; oi++) {
          var a = preferAng + offs[oi];
          if (!_clearsCorridors(a)) continue;
          var x = Math.cos(a) * radius, z = Math.sin(a) * radius;
          if (clearsAll(x, z) && _clearsBazaarHoles(x, z)) return { x: x, z: z };
        }
      }
      return { x: Math.cos(preferAng) * 120, z: Math.sin(preferAng) * 120 };
    }

    // ── STATION STRUCTURE BUILDER (static geometry, built once per station) ─
    // A lit platform pad + a tall ring gate/arch + illuminated signage so the
    // hub reads unmistakably as "board here to ascend". Reused for both sides.
    function buildStation(spotX, spotZ, baseY) {
      var _station = new THREE.Group();

      // Raised, lit boarding pad the lift docks into at ground level.
      var _stPad = new THREE.Mesh(
        new THREE.CylinderGeometry(11, 12, 0.7, 48, 1),
        _skyFloorMat
      );
      _stPad.position.y = 0.35;
      _station.add(_stPad);

      // Glowing pad rim + inner ring — the landing lights.
      var _stRim = new THREE.Mesh(new THREE.TorusGeometry(11.2, 0.22, 8, 72), rimMat(SKY_CY));
      _stRim.rotation.x = Math.PI / 2; _stRim.position.y = 0.74;
      _station.add(_stRim);
      var _stRimIn = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.14, 6, 56), _skyGlowGold);
      _stRimIn.rotation.x = Math.PI / 2; _stRimIn.position.y = 0.76;
      _station.add(_stRimIn);

      // Tall RING ARCH straddling the pad — the iconic gateway of the station.
      var _arch = new THREE.Mesh(new THREE.TorusGeometry(9.4, 0.5, 10, 80), rimMat(SKY_CY));
      _arch.position.y = 9.6;          // stands vertically as a portal ring
      _station.add(_arch);
      var _archGlow = new THREE.Mesh(new THREE.TorusGeometry(9.4, 0.9, 6, 80), _skyGlowCy);
      _archGlow.position.y = 9.6;
      _station.add(_archGlow);

      // Two support pylons for the arch, flanking the pad.
      var _pylonGeo = new THREE.CylinderGeometry(0.55, 0.75, 10.0, 10, 1);
      for (var sp = 0; sp < 2; sp++) {
        var pylon = new THREE.Mesh(_pylonGeo, MAT.column);
        pylon.position.set((sp === 0 ? -9.4 : 9.4), 5.0, 0);
        _station.add(pylon);
      }

      // SIGNAGE — a glowing marquee bar above the arch that announces the station.
      // Sign raised + pushed proud of the arch ring so the ring stops cutting the
      // text at eye level (2026-12-05 buildings audit: read "GRAND LIFT · GR OUND").
      var _signBar = new THREE.Mesh(new THREE.BoxGeometry(15, 2.1, 0.5), _skyBridgeMat);
      _signBar.position.set(0, 16.1, 0.25);
      _station.add(_signBar);
      var _signGlow = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.18, 0.6), _skyGlowCy);
      _signGlow.position.set(0, 14.9, 0.25);
      _station.add(_signGlow);
      var _signText = makeSign('GRAND LIFT · GROUND', 13.5, 1.8, SKY_CY);
      _signText.position.set(0, 16.1, 0.55);
      _station.add(_signText);
      // Beacon orb crowning the station so it's visible from across the world.
      var _stBeacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 12), capOrbMat(SKY_CY));
      _stBeacon.position.set(0, 17.4, 0);
      _station.add(_stBeacon);

      // Orient the arch so its ring plane faces the world center (nice entry read),
      // then plant the whole station at the boarding spot.
      _station.rotation.y = Math.atan2(spotZ, spotX);
      _station.position.set(spotX, baseY, spotZ);
      scene.add(_station);
      return _station;
    }

    // Side A aimed at the OPEN 30° gap (between ORACLE at 0° and QUILL at 60°);
    // side B on the OPPOSITE heading (angA + π ≈ 210°, the gap between ZEROX at
    // 180° and PIKADON at −120°). Both gaps are clear of every agent skybridge
    // AND the −Z temple bridge, so neither grand shaft clips a structure.
    var _glSpotA  = pickStationSpot(Math.PI / 6);
    var _angA     = Math.atan2(_glSpotA.z, _glSpotA.x);
    var _glSpotB  = pickStationSpot(_angA + Math.PI);
    var _glBaseYA = (getGroundY(_glSpotA.x, _glSpotA.z) || 0);
    var _glBaseYB = (getGroundY(_glSpotB.x, _glSpotB.z) || 0);

    buildStation(_glSpotA.x, _glSpotA.z, _glBaseYA);
    buildStation(_glSpotB.x, _glSpotB.z, _glBaseYB);

    // ── TWO GRAND CENTRAL LIFTS — both ride ground → observatory deck, run on
    // OPPOSITE timing so one is at/near the ground whenever the other is up top.
    //   • Lift A starts at the BOTTOM  (yNorm 0, dir +1) — begins by rising.
    //   • Lift B starts at the TOP     (yNorm 1, dir -1) — begins by descending.
    // Identical dwell + smoothstep on both keeps them ~180° out of phase for the
    // whole cycle, so the ride to the top is faster (grab whichever is low).
    buildCustomLift({
      code:      'GRAND-A',
      padX:      _glSpotA.x,
      padZ:      _glSpotA.z,
      baseY:     _glBaseYA,
      lowY:      _glBaseYA + 0.08,
      highY:     PLAZA_Y,               // rides ALL the way up to the observatory
      colorHex:  SKY_CY,
      label:     'GRAND CENTRAL LIFT',
      destLabel: 'THE SKY NEXUS',
      rideLabel: 'RIDE TO THE SKY NEXUS',
      locked:    false,
      startYNorm: 0, startDir: 1,       // starts docked at the ground
    });
    buildCustomLift({
      code:      'GRAND-B',
      padX:      _glSpotB.x,
      padZ:      _glSpotB.z,
      baseY:     _glBaseYB,
      lowY:      _glBaseYB + 0.08,
      highY:     PLAZA_Y,               // rides ALL the way up to the observatory
      colorHex:  SKY_CY,
      label:     'GRAND CENTRAL LIFT',
      destLabel: 'THE SKY NEXUS',
      rideLabel: 'RIDE TO THE SKY NEXUS',
      locked:    false,
      startYNorm: 1, startDir: -1,      // starts at the top, opposite phase
    });

    // ═══════════════════════════════════════════════════════════════════════
    // (a) STEP-OFF FIX  +  (b) GLASS SKY-BRIDGES  +  (c) GLASS CHUTE
    //     (2026-07-04, TURTLE build — beautiful + walkable)
    // ─────────────────────────────────────────────────────────────────────────
    // (a) STEP-OFF FIX — the two grand lifts board at radius ~108–130 and top out
    //     at y=PLAZA_Y, then DWELL and immediately descend. A rider who steps off a
    //     beat late did so onto a pad already a few units below PLAZA_Y; the old
    //     DECK_STAND_TOL (2.6) then failed _checkDeck() → teleport to terrain. FIX:
    //     (1) DECK_STAND_TOL widened to 4.5 above, and (2) a solid, generously-sized
    //     LANDING patch registered in deckList at each grand-lift top XZ (y=PLAZA_Y)
    //     that OVERLAPS the r=144 main deck, so the pad→deck-centre transition zone
    //     is walkable in EVERY direction. A glass landing disc makes it read as real.
    // (b) GLASS SKY-BRIDGES — lit translucent glass walkways from each grand landing
    //     inward to the deck's sacred centre hub (where the golden temple bridge
    //     continues out to the SHADDAI temple) — glowing balustrades, floor light
    //     seam, walk-through neon ring arches and lantern point-lights.
    // (c) GLASS CHUTE — a tall luminous glass column of light at the deck centre:
    //     translucent tube, internal glowing core, stacked cyan/gold light rings, a
    //     glowing plinth + crowning beacon and a static internal point-light.
    // All static geometry + lights built ONCE here (build-time alloc OK); nothing
    // below is touched per frame → update()'s hot path stays allocation-free.
    // ═══════════════════════════════════════════════════════════════════════
    var GL_LANDING_R = 20;   // walkable landing radius around each grand-lift top pad
    // Register walkable LANDING patches (they overlap the r=144 main deck so the
    // whole transition zone is continuous — the player can never step into a gap).
    deckList.push({ x: _glSpotA.x, z: _glSpotA.z, y: PLAZA_Y, r2: GL_LANDING_R * GL_LANDING_R });
    deckList.push({ x: _glSpotB.x, z: _glSpotB.z, y: PLAZA_Y, r2: GL_LANDING_R * GL_LANDING_R });

    // ── Glass materials (built once) ─────────────────────────────────────────
    var _glassDeckMat = new THREE.MeshStandardMaterial({
      color: 0x0c2436, metalness: 0.30, roughness: 0.05,
      emissive: new THREE.Color(SKY_CY), emissiveIntensity: 0.16,
      transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false,
    });
    var _glassChuteMat = new THREE.MeshStandardMaterial({
      color: 0x123049, metalness: 0.20, roughness: 0.04,
      emissive: new THREE.Color(SKY_CY), emissiveIntensity: 0.30,
      transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false,
    });
    var _chuteCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SKY_CY), transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });

    // ── buildGlassLanding — a translucent glass disc + glowing rings at a grand
    // lift top, so the (already walkable) landing reads as a designed glass deck.
    function buildGlassLanding(cx, cz, colorHex) {
      var disc = new THREE.Mesh(
        new THREE.CylinderGeometry(GL_LANDING_R, GL_LANDING_R, 0.3, 48, 1), _glassDeckMat);
      disc.position.set(cx, -0.05, cz); disc.renderOrder = 1;
      _plaza.add(disc);
      var lrim = new THREE.Mesh(new THREE.TorusGeometry(GL_LANDING_R - 0.5, 0.30, 8, 72), rimMat(colorHex));
      lrim.rotation.x = Math.PI / 2; lrim.position.set(cx, 0.4, cz);
      _plaza.add(lrim);
      var lring = new THREE.Mesh(new THREE.TorusGeometry(GL_LANDING_R * 0.55, 0.18, 6, 56), haloMat(colorHex));
      lring.rotation.x = Math.PI / 2; lring.position.set(cx, 0.2, cz);
      _plaza.add(lring);
    }

    // ── buildGlassBridge — a lit translucent glass walkway from (fx,fz)→(tx,tz)
    // at deck level (local y≈0). Flat glass floor (reliably walkable) + glowing
    // neon balustrades, a floor light seam, evenly spaced walk-through glowing
    // ring arches and lantern point-lights. Parented to _plaza (local XZ == world
    // XZ). Spans lie within the r=144 main deck, which is already walkable, so no
    // extra deckList entries are needed. Built once.
    function buildGlassBridge(fx, fz, tx, tz, colorHex, width) {
      var dx = tx - fx, dz = tz - fz;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      var ang = Math.atan2(dz, dx);
      var mx = (fx + tx) * 0.5, mz = (fz + tz) * 0.5;
      var w  = width || 9;
      var perpX = -Math.sin(ang), perpZ = Math.cos(ang);

      // Translucent glass floor slab.
      var floor = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, w), _glassDeckMat);
      floor.position.set(mx, 0.12, mz); floor.rotation.y = -ang; floor.renderOrder = 2;
      _plaza.add(floor);
      // Glowing centre light seam.
      var seam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.10, w * 0.22), haloMat(colorHex));
      seam.position.set(mx, 0.26, mz); seam.rotation.y = -ang;
      _plaza.add(seam);
      // Neon balustrades (glowing rail + low glass panel) on both sides.
      for (var s = 0; s < 2; s++) {
        var o = (s === 0 ? -1 : 1) * (w / 2);
        var rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.28, 0.28), rimMat(colorHex));
        rail.position.set(mx + perpX * o, 1.15, mz + perpZ * o); rail.rotation.y = -ang;
        _plaza.add(rail);
        var panel = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.10), _glassDeckMat);
        panel.position.set(mx + perpX * o, 0.55, mz + perpZ * o); panel.rotation.y = -ang;
        panel.renderOrder = 2;
        _plaza.add(panel);
      }
      // Walk-through glowing ring arches + lantern point-lights at intervals.
      var rings = Math.max(2, Math.round(len / 16));
      for (var ri = 1; ri < rings; ri++) {
        var f  = ri / rings;
        var px = fx + dx * f, pz = fz + dz * f;
        var R  = w * 0.72;
        var arch = new THREE.Mesh(new THREE.TorusGeometry(R, 0.16, 8, 28), rimMat(colorHex));
        arch.rotation.y = -ang + Math.PI / 2;      // ring you walk through, spanning the walkway
        arch.position.set(px, R * 0.92, pz);
        _plaza.add(arch);
        var archGlow = new THREE.Mesh(new THREE.TorusGeometry(R, 0.5, 6, 28), haloMat(colorHex));
        archGlow.rotation.y = -ang + Math.PI / 2;
        archGlow.position.set(px, R * 0.92, pz);
        _plaza.add(archGlow);
        // PERF 2026-10-04: the dim per-arch PointLights are gone — each one taxed every lit material world-wide for a
        // barely-visible 0.5-intensity pool; the emissive archGlow ring above carries the look.
      }
    }

    // ── bridgeLandingToHub — route a glass bridge from a grand landing radially
    // inward to the deck's central hub ring (meets the glass-chute plinth).
    // ALIGN FIX (2026-07-09): the old hubR=34 left the bridge hanging ~24u short of
    // the CHUTE_R+4≈10.5 plinth — the two glass spans pointed at the chute but never
    // touched it (a floater). Bring the inner end flush to the plinth so each bridge
    // visibly lands on the central chute base.
    function bridgeLandingToHub(sx, sz, colorHex) {
      var ang    = Math.atan2(sz, sx);
      var hubR   = 10;                                   // = CHUTE_R(6.5)+3.5 → meet the chute plinth edge (no gap)
      var startR = Math.max(hubR + 8, Math.hypot(sx, sz) - (GL_LANDING_R - 3));
      buildGlassBridge(Math.cos(ang) * startR, Math.sin(ang) * startR,
                       Math.cos(ang) * hubR,   Math.sin(ang) * hubR, colorHex, 9);
    }

    // Build the two glass landings + their inward glass bridges (cyan A, gold B).
    buildGlassLanding(_glSpotA.x, _glSpotA.z, SKY_CY);
    buildGlassLanding(_glSpotB.x, _glSpotB.z, SKY_GOLD);
    bridgeLandingToHub(_glSpotA.x, _glSpotA.z, SKY_CY);
    bridgeLandingToHub(_glSpotB.x, _glSpotB.z, SKY_GOLD);

    // ── (c) GLASS CHUTE — luminous glass column of light at the deck centre ──
    var CHUTE_R = 6.5, CHUTE_H = 64;
    var _chute  = new THREE.Group();
    // Outer translucent glass tube.
    var _chuteGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(CHUTE_R, CHUTE_R, CHUTE_H, 40, 1, true), _glassChuteMat);
    _chuteGlass.position.y = CHUTE_H / 2; _chuteGlass.renderOrder = 2;
    _chute.add(_chuteGlass);
    // Inner glowing core of light.
    var _chuteCore = new THREE.Mesh(
      new THREE.CylinderGeometry(CHUTE_R * 0.42, CHUTE_R * 0.42, CHUTE_H * 0.98, 20, 1), _chuteCoreMat);
    _chuteCore.position.y = CHUTE_H / 2;
    _chute.add(_chuteCore);
    // Stacked internal light rings (alternating cyan/gold) climbing the column.
    var _chuteRingN = 10;
    for (var cr = 0; cr < _chuteRingN; cr++) {
      var cry = (cr + 0.5) * (CHUTE_H / _chuteRingN);
      var chuteRing = new THREE.Mesh(
        new THREE.TorusGeometry(CHUTE_R * 0.92, 0.12, 6, 40),
        (cr % 2 === 0) ? rimMat(SKY_CY) : rimMat(SKY_GOLD));
      chuteRing.rotation.x = Math.PI / 2; chuteRing.position.y = cry;
      _chute.add(chuteRing);
    }
    // Glowing plinth + base rim.
    var _chutePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(CHUTE_R + 3, CHUTE_R + 4, 1.0, 40, 1), _skyFloorMat);
    _chutePlinth.position.y = 0.5; _chute.add(_chutePlinth);
    var _chuteBaseRim = new THREE.Mesh(new THREE.TorusGeometry(CHUTE_R + 3, 0.4, 8, 64), rimMat(SKY_CY));
    _chuteBaseRim.rotation.x = Math.PI / 2; _chuteBaseRim.position.y = 1.05; _chute.add(_chuteBaseRim);
    // Crowning beacon orb.
    var _chuteCap = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), capOrbMat(SKY_CY));
    _chuteCap.position.y = CHUTE_H + 1.5; _chute.add(_chuteCap);
    // Static internal point-light (built once, never touched per frame).
    var _chuteLight = new THREE.PointLight(SKY_CY, 1.4, 130, 2);
    _chuteLight.position.y = CHUTE_H * 0.5; _chute.add(_chuteLight);
    _chute.position.set(0, 0, 0);
    _plaza.add(_chute);

    // (REMOVED 2026-07-04) The central HOLO-FOUNTAIN beacon `_feature` (tiered
    // plinth + stacked halo plumes + beacon orb) is gone — the deck centre is now
    // an open sacred plaza where the golden + purple roads converge.

    // ── THE SHADDAI TEMPLE — MASSIVE, moved OFF the deck onto its own island ──
    // The golden throne-temple no longer sits in the middle of the Sky Nexus.
    // It has been scaled up LARGE and pushed OUT to the far (-Z) side onto its own
    // floating temple island, reached from the deck by a well-lit GOLDEN BRIDGE.
    // A -Z gap between buildings (no agent tower there) keeps its bridge clear of
    // every building skybridge. Built once (static geo); added as a child of the
    // Nexus group so island + bridge + temple all ride at deck height (y=200).
    var TEMPLE_DIST  = 250;              // distance from deck centre out along -Z to the temple island
    var TEMPLE_SCALE = 1.9;             // "massive" — scales the whole temple group up (bigger, floating focus)
    var TEMPLE_LIFT  = 16;              // how far the temple island FLOATS ABOVE the Sky Nexus deck (bridge ramps up)
    var TEMPLE_X   = 0;                  // (kept for back-compat refs; temple now placed via TEMPLE_DIST/-Z)
    var _tmplMat = new THREE.MeshStandardMaterial({
      color: 0x4a3f22, metalness: 0.92, roughness: 0.32,
      emissive: new THREE.Color(SKY_GOLD), emissiveIntensity: 0.10,
    });
    var _temple = new THREE.Group();

    // Stepped golden base the whole temple stands on (deck top = local y 0).
    var _tB1 = new THREE.Mesh(new THREE.CylinderGeometry(30, 32, 1.6, 44, 1), _tmplMat);
    _tB1.position.y = 0.8; _temple.add(_tB1);
    var _tB2 = new THREE.Mesh(new THREE.CylinderGeometry(26, 28, 1.4, 44, 1), _tmplMat);
    _tB2.position.y = 2.3; _temple.add(_tB2);
    var _tBaseRim = new THREE.Mesh(new THREE.TorusGeometry(30, 0.35, 8, 72), rimMat(SKY_GOLD));
    _tBaseRim.rotation.x = Math.PI / 2; _tBaseRim.position.y = 1.6; _temple.add(_tBaseRim);

    // Golden colonnade — a full ring of columns.
    var _colR = 23, _colGeo = new THREE.CylinderGeometry(1.1, 1.35, 18, 12, 1);
    for (var tc = 0; tc < 12; tc++) {
      var ta = (tc / 12) * Math.PI * 2;
      var col = new THREE.Mesh(_colGeo, _tmplMat);
      col.position.set(Math.cos(ta) * _colR, 3.0 + 9.0, Math.sin(ta) * _colR);
      col.castShadow = true;
      _temple.add(col);
    }

    // Entablature ring atop the columns + a luminous seam.
    var _tArch = new THREE.Mesh(new THREE.TorusGeometry(_colR, 1.6, 8, 56), _tmplMat);
    _tArch.rotation.x = Math.PI / 2; _tArch.position.y = 21.0; _temple.add(_tArch);
    var _tArchGlow = new THREE.Mesh(new THREE.TorusGeometry(_colR, 0.45, 6, 56), rimMat(SKY_GOLD));
    _tArchGlow.rotation.x = Math.PI / 2; _tArchGlow.position.y = 21.0; _temple.add(_tArchGlow);

    // Golden dome roof crowning the colonnade.
    var _tDomeR = 25;
    var _tGlassMat = new THREE.MeshStandardMaterial({ color: 0x9fd8e8, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.32, emissive: new THREE.Color(0x2a6a7a), emissiveIntensity: 0.25, side: THREE.DoubleSide });
    var _tDome = new THREE.Mesh(
      new THREE.SphereGeometry(_tDomeR, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2), _tGlassMat);
    _tDome.name = 'obs-island-glass-dome';
    _tDome.position.y = 21.0; _tDome.castShadow = true; _temple.add(_tDome);
    var _tDomeSeam = new THREE.Mesh(new THREE.TorusGeometry(_tDomeR, 0.4, 8, 64), rimMat(SKY_GOLD));
    _tDomeSeam.rotation.x = Math.PI / 2; _tDomeSeam.position.y = 21.4; _temple.add(_tDomeSeam);
    // Rooftop finish (2026-11-28, owner: rooftops for each agent building): gold latitude
    // trim rings + a finial orb so the SHADDAI temple roof reads finished like the ring towers.
    [0.42, 0.72].forEach(function (latF) {
      var _latA = latF * Math.PI / 2;
      var _lat = new THREE.Mesh(new THREE.TorusGeometry(_tDomeR * Math.cos(_latA) * 1.005, 0.3, 6, 56), rimMat(SKY_GOLD));
      _lat.rotation.x = Math.PI / 2; _lat.position.y = 21.0 + _tDomeR * Math.sin(_latA); _lat.name = 'temple-roof-trim'; _temple.add(_lat);
    });
    var _tFinial = new THREE.Mesh(new THREE.SphereGeometry(1.6, 14, 10), capOrbMat(SKY_GOLD));
    _tFinial.position.y = 21.0 + _tDomeR + 1.2; _tFinial.name = 'temple-roof-finial'; _temple.add(_tFinial);
    var _tDomeTop = 21.0 + _tDomeR;   // ≈ 46
    // GOLD DOME FINISH (2026-12-04 correction, owner: the gold dome still
    // reads plain/basic): meridian ribs over the dome shell and a lit window
    // band under the entablature give the roof real form and detail.
    var _tRibs = new THREE.InstancedMesh(new THREE.TorusGeometry(_tDomeR * 1.005, 0.22, 6, 30, Math.PI), rimMat(SKY_GOLD), 16);
    var _tDummy = new THREE.Object3D();
    for (var _tr = 0; _tr < 16; _tr++) {
      _tDummy.position.set(0, 21.0, 0);
      _tDummy.rotation.set(0, _tr / 16 * Math.PI * 2, 0); _tDummy.updateMatrix();
      _tRibs.setMatrixAt(_tr, _tDummy.matrix);
    }
    _tRibs.instanceMatrix.needsUpdate = true; _tRibs.name = 'temple-dome-rib'; _temple.add(_tRibs);
    var _tWins = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 3.4, 0.3), _skyGlowGold, 24);
    for (var _tw = 0; _tw < 24; _tw++) {
      var _twa = _tw / 24 * Math.PI * 2;
      _tDummy.position.set(Math.cos(_twa) * (_colR - 0.4), 18.6, Math.sin(_twa) * (_colR - 0.4));
      _tDummy.rotation.set(0, Math.PI / 2 - _twa, 0); _tDummy.updateMatrix();
      _tWins.setMatrixAt(_tw, _tDummy.matrix);
    }
    _tWins.instanceMatrix.needsUpdate = true; _tWins.name = 'temple-dome-window'; _temple.add(_tWins);

    // OBSERVATORY CONVERSION (2026-12-04, owner: the yellow temple part is
    // rejected — redo completely as the observatory): the altar/throne/
    // emblem are gone. A fork-mounted telescope on a pier stands under the
    // glass dome, aimed through the dome slot; a portico entrance faces the
    // bridge (+Z) with steps and a lit doorway, clear of every path.
    var _pier = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 7, 16), _tmplMat);
    _pier.position.y = 6.5; _pier.name = 'obs-island-telescope-pier'; _temple.add(_pier);
    [-1, 1].forEach(function (_fs) {
      var _forkArm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 6.5, 1.4), _tmplMat);
      _forkArm.position.set(_fs * 2.6, 12.5, 0); _forkArm.name = 'obs-island-telescope-fork'; _temple.add(_forkArm);
    });
    var _scope = new THREE.Group(); _scope.position.set(0, 15, 0); _scope.rotation.x = -0.62; _temple.add(_scope);
    var _tube = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.0, 15, 18), new THREE.MeshStandardMaterial({ color: 0xd8dee6, metalness: 0.85, roughness: 0.25 }));
    _tube.name = 'obs-island-telescope'; _scope.add(_tube);
    var _tubeRing = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.25, 8, 24), rimMat(SKY_GOLD));
    _tubeRing.rotation.x = Math.PI / 2; _tubeRing.position.y = 5.5; _tubeRing.name = 'obs-island-telescope-ring'; _scope.add(_tubeRing);
    var _finder = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 5, 10), _tmplMat);
    _finder.position.set(2.2, 3, 0); _finder.name = 'obs-island-telescope-finder'; _scope.add(_finder);
    var _cw = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.6, 12), _tmplMat);
    _cw.position.y = -8.6; _cw.name = 'obs-island-telescope-counterweight'; _scope.add(_cw);
    // Entrance portico on the bridge axis (+Z): posts OUTSIDE the walkway,
    // lintel above head height, lit doorway, threshold steps.
    [-1, 1].forEach(function (_es2) {
      var _ePost2 = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 9, 10), _tmplMat);
      _ePost2.position.set(_es2 * 6.4, 7.5, _colR - 1); _ePost2.name = 'obs-island-entrance-post'; _temple.add(_ePost2);
    });
    var _eLintel2 = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.0, 1.6), _tmplMat);
    _eLintel2.position.set(0, 12.4, _colR - 1); _eLintel2.name = 'obs-island-entrance-lintel'; _temple.add(_eLintel2);
    var _eDoor2 = new THREE.Mesh(new THREE.BoxGeometry(5.5, 8, 0.4), _skyGlowCy);
    _eDoor2.position.set(0, 7, _colR - 2.2); _eDoor2.name = 'obs-island-entrance-door'; _temple.add(_eDoor2);
    // Entrance steps are built in plaza space with the island walkway
    // (2026-12-04 walk-up redo): two seated flights island → base → door
    // floor, replacing the single floating tread that sat inside the base.

    // Banner + shield-lock plaque REMOVED (2026-12-04, owner: no banner in
    // any path, no floating lock icon on the observatory).

    // Halo rings + crowning beacon above the dome — the Source at the pinnacle.
    var _tHaloR = [10, 7, 4.5];
    for (var th = 0; th < _tHaloR.length; th++) {
      var thal = new THREE.Mesh(
        new THREE.TorusGeometry(_tHaloR[th], 0.35, 6, 56),
        (th % 2 === 0) ? _skyGlowGold : _skyGlowCy);
      thal.rotation.x = Math.PI / 2;
      thal.position.y = _tDomeTop + 3.0 + th * 3.4;
      _temple.add(thal);
    }
    var _tApex = new THREE.Mesh(new THREE.SphereGeometry(2.4, 20, 16), capOrbMat(SKY_GOLD));
    _tApex.position.y = _tDomeTop + 16.0; _temple.add(_tApex);

    // Warm gold light bathing the temple.
    var _tLight = new THREE.PointLight(SKY_GOLD, 1.3, 200, 2);
    _tLight.position.set(0, 26, 0); _temple.add(_tLight);

    // MASSIVE + FLOATING HIGHER: scale the whole temple up and plant it out on its
    // own floating island along -Z, lifted TEMPLE_LIFT units ABOVE the deck so it
    // clearly reads as the huge temple floating in the sky (reached up the bridge).
    _temple.scale.set(TEMPLE_SCALE, TEMPLE_SCALE, TEMPLE_SCALE);
    _temple.position.set(TEMPLE_X, TEMPLE_LIFT, -TEMPLE_DIST);   // massive temple, floating on the -Z sky island
    _plaza.add(_temple);

    // ── TEMPLE ISLAND + GOLDEN SKYBRIDGE (floats ABOVE the deck) ────────────
    // The temple sits out at (0, -TEMPLE_DIST) and floats TEMPLE_LIFT units ABOVE
    // the Sky Nexus deck on its own elevated island — so it reads as "the huge
    // temple floating higher in the sky." A single well-lit golden bridge RAMPS up
    // from the deck edge to the island. Island + every bridge span are registered
    // as walkable decks (climbing patches) so groundY() carries the player up the
    // ramp and holds them on the island.
    var TEMPLE_BASE_R = 32 * TEMPLE_SCALE;             // scaled temple base radius
    var TEMPLE_ISLAND_R = TEMPLE_BASE_R + 12;          // island a bit wider than the base
    var _isleTopLocal = TEMPLE_LIFT;                   // island TOP surface (local y; deck top = 0)
    // Solid island disc under the massive temple (top surface at local y=TEMPLE_LIFT).
    var _tIsle = new THREE.Mesh(
      new THREE.CylinderGeometry(TEMPLE_ISLAND_R, TEMPLE_ISLAND_R + 6, 2.4, 64, 1),
      _skyFloorMat);
    _tIsle.position.set(0, _isleTopLocal - 1.2, -TEMPLE_DIST);
    _plaza.add(_tIsle);
    // Glowing gold rim ring around the island edge.
    var _tIsleRim = new THREE.Mesh(new THREE.TorusGeometry(TEMPLE_ISLAND_R, 0.5, 8, 96), rimMat(SKY_GOLD));
    _tIsleRim.rotation.x = Math.PI / 2; _tIsleRim.position.set(0, _isleTopLocal + 0.4, -TEMPLE_DIST);
    _plaza.add(_tIsleRim);
    // Tapered underside so the island reads as suspended in mid-air (glow cone).
    var _tIsleUnder = new THREE.Mesh(
      new THREE.ConeGeometry(TEMPLE_ISLAND_R + 4, 26, 44, 1, true), _skyGlowGold);
    _tIsleUnder.rotation.x = Math.PI;
    _tIsleUnder.position.set(0, _isleTopLocal - 14, -TEMPLE_DIST);
    _plaza.add(_tIsleUnder);
    deckList.push({ x: 0, z: -TEMPLE_DIST, y: PLAZA_Y + TEMPLE_LIFT, r2: (TEMPLE_ISLAND_R - 3) * (TEMPLE_ISLAND_R - 3) });
    // ISLAND WALKWAY + OBSERVATORY WALK-UP (2026-12-04 redo, owner: the
    // walk up to the observatory reads ugly): the walkway now matches the
    // bridge width (16) end to end and two seated stair flights carry it
    // island apron (y0) → base tier 1 (y3.04) → door floor (y5.7), with
    // cheek walls and gold nosings — no dead-end into the base wall. A
    // short bridge corridor interpolates the climb so feet follow the
    // steps. Star-ring inlay at the landing borrows the sky-observatory
    // design language (owner: use the existing inside observatory design).
    var _tWalk = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 17), _skyFloorMat);
    _tWalk.position.set(0, _isleTopLocal + 0.13, -TEMPLE_DIST + TEMPLE_ISLAND_R - 8);
    _tWalk.name = 'temple-walkway'; _plaza.add(_tWalk);
    [-1, 1].forEach(function (_ts) {
      var _tEdge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.32, 17), rimMat(SKY_GOLD));
      _tEdge.position.set(_ts * 7.8, _isleTopLocal + 0.18, -TEMPLE_DIST + TEMPLE_ISLAND_R - 8);
      _tEdge.name = 'temple-walkway-edge'; _plaza.add(_tEdge);
      var _tLampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 3.2, 8), _skyFloorMat);
      _tLampPost.position.set(_ts * 9.4, _isleTopLocal + 1.6, -TEMPLE_DIST + TEMPLE_ISLAND_R - 4);
      _tLampPost.name = 'temple-walkway-lantern-post'; _plaza.add(_tLampPost);
      var _tLamp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), _skyGlowGold);
      _tLamp.position.set(_ts * 9.4, _isleTopLocal + 3.5, -TEMPLE_DIST + TEMPLE_ISLAND_R - 4);
      _tLamp.name = 'temple-walkway-lantern'; _plaza.add(_tLamp);
    });
    var _tThresh = new THREE.Mesh(new THREE.BoxGeometry(17, 0.32, 2.4), _skyFloorMat);
    _tThresh.position.set(0, _isleTopLocal + 0.16, -TEMPLE_DIST + TEMPLE_ISLAND_R - 1.5);
    _tThresh.name = 'temple-walkway-threshold'; _plaza.add(_tThresh);
    var _tStar = new THREE.Mesh(new THREE.TorusGeometry(5, 0.3, 8, 48), rimMat(SKY_GOLD));
    _tStar.rotation.x = Math.PI / 2;
    _tStar.position.set(0, _isleTopLocal + 0.3, -TEMPLE_DIST + TEMPLE_ISLAND_R - 8);
    _tStar.name = 'obs-island-walkway-star-ring'; _plaza.add(_tStar);
    // Stair flights (plaza space; temple base tiers: B1 top r57/y3.04,
    // B2 top r49.4/y5.7 at TEMPLE_SCALE 1.9). Each tread is a solid box
    // seated on the tier below, width 14 inside cheek walls at ±7.3.
    // Tread radii sit OUTSIDE each tier's slope at that height (B1: r60.8→57
    // over y0→3.04; B2: r53.2→49.4 over y3.04→5.7) so every tread reads.
    var _stepTops = [[60.6, 1.0], [58.9, 2.0], [57.3, 3.04], [52.9, 3.9], [51.4, 4.8], [49.9, 5.7]];
    _stepTops.forEach(function (_st, _si) {
      var _step = new THREE.Mesh(new THREE.BoxGeometry(14, _st[1], 2.2), _skyFloorMat);
      _step.position.set(0, _isleTopLocal + _st[1] / 2, -TEMPLE_DIST + _st[0]);
      _step.name = 'obs-island-entrance-steps'; _plaza.add(_step);
      var _nose = new THREE.Mesh(new THREE.BoxGeometry(14, 0.18, 0.3), rimMat(SKY_GOLD));
      _nose.position.set(0, _isleTopLocal + _st[1] + 0.05, -TEMPLE_DIST + _st[0] + 1.0);
      _nose.name = 'obs-island-entrance-step-nosing'; _plaza.add(_nose);
      void _si;
    });
    [-1, 1].forEach(function (_cs) {
      var _cheek = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.4, 8), _tmplMat);
      _cheek.position.set(_cs * 7.3, _isleTopLocal + 1.7, -TEMPLE_DIST + 59);
      _cheek.name = 'obs-island-entrance-cheek'; _plaza.add(_cheek);
      var _cheek2 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.2, 7), _tmplMat);
      _cheek2.position.set(_cs * 7.3, _isleTopLocal + 4.6, -TEMPLE_DIST + 51);
      _cheek2.name = 'obs-island-entrance-cheek'; _plaza.add(_cheek2);
    });
    // Walkable climb: corridor from the island apron to the door floor.
    if (window.addWorldBridge) {
      window.addWorldBridge(0, -TEMPLE_DIST + 64, PLAZA_Y + TEMPLE_LIFT,
        0, -TEMPLE_DIST + 42, PLAZA_Y + TEMPLE_LIFT + 5.7, 7);
    }

    // GOLDEN BRIDGE — a single solid span that RAMPS up from the deck edge to the
    // floating island. Floor/seam/rails are tilted by the ramp incline; the span
    // is registered as a CONTINUOUS bridge corridor (2026-12-03) so groundY()
    // interpolates the climb PLAZA_Y → PLAZA_Y+TEMPLE_LIFT along the visual ramp.
    // (The old stepped deck patches, first-match at Δy≈2.67, sank feet up to ~3.0
    // below the ramp surface; they remain only as the no-collision fallback.)
    var _brStart = PLAZA_STAND_R - 6;                  // just inside the deck rail (deck level)
    var _brEnd   = TEMPLE_DIST - (TEMPLE_ISLAND_R - 6); // just onto the island
    var _brLen   = _brEnd - _brStart;
    var _brMid   = (_brStart + _brEnd) * 0.5;
    var _brWidth = 16;
    var _brRise  = TEMPLE_LIFT;                         // total climb deck → island
    var _brTilt  = Math.atan2(_brRise, _brLen);        // ramp incline (raises the -Z island end)
    var _brYc    = (_brRise - 0.8) * 0.5;              // ramp centre height (deck end ≈ -0.4, island end ≈ rise-0.4)
    var _brFloor = new THREE.Mesh(new THREE.BoxGeometry(_brWidth, 0.8, _brLen), _skyFloorMat);
    _brFloor.position.set(0, _brYc, -_brMid); _brFloor.rotation.x = _brTilt;
    _plaza.add(_brFloor);
    // Inlaid glowing gold centre road on the ramp.
    var _brSeam = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.2, _brLen), _skyGlowGold);
    _brSeam.position.set(0, _brYc + 0.52, -_brMid); _brSeam.rotation.x = _brTilt;
    _plaza.add(_brSeam);
    // Neon side rails climbing the ramp (well-lit gold).
    for (var brs = 0; brs < 2; brs++) {
      var railX = (brs === 0 ? -1 : 1) * (_brWidth / 2 - 0.4);
      var _brRail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.4, _brLen), rimMat(SKY_GOLD));
      _brRail.position.set(railX, _brYc + 0.9, -_brMid); _brRail.rotation.x = _brTilt;
      _plaza.add(_brRail);
    }
    // Threshold collar (2026-12-03): finished plate where the ramp crosses the
    // deck edge through its parapet gap (ramp surface at r=148 ≈ y 3.14).
    var _tCollar = new THREE.Mesh(new THREE.BoxGeometry(_brWidth + 1, 0.35, 3.5), _skyFloorMat);
    _tCollar.position.set(0, _brRise * ((PLAZA_FLOOR_R - 2 - _brStart) / _brLen) - 0.4 + 0.18, -(PLAZA_FLOOR_R - 2));
    _tCollar.rotation.x = _brTilt; _tCollar.name = 'nexus-temple-collar'; _plaza.add(_tCollar);
    // Continuous walkable corridor for the ramp (half-width = floor half-width,
    // parity with the old patch radius). Corridors are checked before deck
    // patches in _checkDeck(), so the climb follows the visual floor.
    var _templeCorridor = false;
    if (window.addWorldBridge) {
      window.addWorldBridge(0, -_brStart, PLAZA_Y, 0, -_brEnd, PLAZA_Y + TEMPLE_LIFT, _brWidth / 2);
      _templeCorridor = true;
    }
    // Balustrade posts + lantern point-lights (+ fallback patches, see below).
    var _brPostGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.9, 8, 1);
    var _brPostN = Math.max(6, Math.round(_brLen / 8));
    for (var bp = 0; bp <= _brPostN; bp++) {
      var _bf = bp / _brPostN;                          // 0 = deck end, 1 = island end
      var _bz = -(_brStart + _brLen * _bf);
      var _byWorld = PLAZA_Y + _brRise * _bf;           // world height climbing the ramp
      var _byLocal = _brRise * _bf - 0.4;               // local ramp-surface height
      for (var bpx = 0; bpx < 2; bpx++) {
        var post = new THREE.Mesh(_brPostGeo, capOrbMat(SKY_GOLD));
        post.position.set((bpx === 0 ? -1 : 1) * (_brWidth / 2 - 0.4), _byLocal + 1.4, _bz);
        _plaza.add(post);
      }
      // Fallback only: stepped patches when no collision module registered the
      // corridor (e.g. the lane11 harness without world-collision.js).
      if (!_templeCorridor) deckList.push({ x: 0, z: _bz, y: _byWorld, r2: (_brWidth / 2) * (_brWidth / 2) });
      // Lantern point-lights so the golden bridge stays well-lit.
      if (bp % 2 === 0) {
        var _brLamp = new THREE.PointLight(SKY_GOLD, 0.55, 60, 2);
        _brLamp.position.set(0, _byLocal + 4.2, _bz);
        _plaza.add(_brLamp);
      }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // (REMOVED 2026-07-04) The central ORACLE OBSERVATORY dome + telescope and
    // the QUILL RARE-ARCHIVES library that used to sit UP ON the deck have been
    // stripped out per the owner's vision: the top is now UNCLUTTERED so the
    // massive SHADDAI temple (out on its bridge) is the sole focus of the Nexus.
    // Their build blocks and purple roads are gone; the deck centre stays an
    // open sacred plaza. (`_oracleDomeMat`, `_screenMat`, `_violetRoadMat`,
    // `_skyGlowViolet`, `makeSign` remain defined above — harmless if unused.)
    // ═══════════════════════════════════════════════════════════════════════
    void _oracleDomeMat; void _screenMat; void _violetRoadMat; void _skyGlowViolet;

    // Back-compat no-op: there is no longer any gated overlook to unlock.
    window.SHADDAI_unlockOverlook = function () { /* removed: single grand deck */ };

    window.SHADDAI_SKY = {
      // The Sky Nexus (the ONE marquee destination above all buildings)
      nexusY: PLAZA_Y, nexusR: PLAZA_STAND_R,
      // Back-compat aliases (older callers used observatory*)
      observatoryY: PLAZA_Y, observatoryR: PLAZA_STAND_R,
      // The TWO Grand Stations you board at ground level (opposite sides).
      // stationX/Z/BaseY keep back-compat pointing at side A.
      stationX: _glSpotA.x, stationZ: _glSpotA.z, stationBaseY: _glBaseYA,
      stationAX: _glSpotA.x, stationAZ: _glSpotA.z, stationABaseY: _glBaseYA,
      stationBX: _glSpotB.x, stationBZ: _glSpotB.z, stationBBaseY: _glBaseYB,
      // Back-compat aliases (older callers used plaza*)
      plazaY: PLAZA_Y, plazaR: PLAZA_STAND_R,
      // THE SHADDAI TEMPLE — massive, floating on its own island off the -Z side of
      // the Sky Nexus deck. SHADDAI (THE SOURCE) stands here, in his temple, not on
      // the ground forum. Standing surface = island top (PLAZA_Y + TEMPLE_LIFT).
      templeX: TEMPLE_X, templeZ: -TEMPLE_DIST, templeY: PLAZA_Y + TEMPLE_LIFT,
    };

    // ── STATE for Y return-to-ground when stepping off a vertical elevator
    var _ridingElevY = null;   // null when not on an elevator; number when on one
    var _yReturnLerp = 0;      // 0→1 lerp fraction for smooth landing
    var _lastT = 0;            // last finite clock time (bad t reuses it, never NaNs the pads)

    // ── UPDATE — called every frame from animate(dt, t) ───────────────────
    // ZERO per-frame allocation. All vectors pre-owned by their platform object.
    function update(dt, t) {
      /* finite seam (2026-12-04 buildings slice): raw dt fed pauseT/doorOpen/
         arrivalT/Y-return and raw t fed every sin() bob — NaN dt poisoned
         doorOpen + pad progress permanently, Infinity t NaNed pad meshes.
         Bad dt freezes the frame; bad t reuses the last finite time. Valid
         dt/t pass through bit-identical. Bounded seam (2026-12-06): a huge
         finite t overflowed t*1.3..t*3.5 to Infinity and NaNed pad meshes,
         and a huge finite dt blew pauseT to -1e308 — a locked lift's 1e9
         dwell included, so the locked pad started moving. t wraps at 200π
         (every bob/pulse frequency is a multiple of 0.01, phases preserved)
         and dt caps at 5 s, above every real dwell (max stopPause 3.6) and
         every saturating factor, so dt <= 5 is bit-identical. */
      dt = (isFinite(dt) && dt > 0) ? (dt > 5 ? 5 : dt) : 0;
      if (isFinite(t)) _lastT = t; t = _lastT;
      if (t > 1e6 || t < -1e6) t = t % (200 * Math.PI);
      var nearPlat    = null;
      var nearDist2   = 16 * 16;   // HUD hint range
      var ridingAny   = false;
      var ridingElev  = false;

      for (var i = 0; i < platforms.length; i++) {
        var p = platforms[i];

        // ── Cache previous position before this frame's movement ──────────
        p.prevPos.copy(p.curPos);

        // ── Move the platform ─────────────────────────────────────────────

        if (p.type === 'elev') {
          if (p.stops) {
            // ── MULTI-STOP LIFT: ride stop→stop, DWELL at each floor ─────────
            // One shaft visits every floor in sequence (…ground→interior→
            // observatory→interior→ground…). It pauses at EVERY stop — including
            // the middle interior floor — so a rider can step off there, then
            // re-board to continue up on the SAME lift. smootherstep eases each
            // segment (zero start/stop velocity) so the carried camera is smooth.
            var _st = p.stops, _n = _st.length;
            if (p.pauseT > 0) {
              p.pauseT -= dt;
            } else {
              var _toI = p.curStop + p.dir;
              var _seg = Math.abs(_st[_toI] - _st[p.curStop]);
              // JANK FIX (2026-07-09): use the clamped moveDt() so a frame hitch
              // can't fling segNorm (and the carried camera) a big chunk at once.
              var _mrate = (_seg > 0.001) ? (ELEV_SPEED * moveDt(dt) / _seg) : 1;
              p.segNorm += _mrate;
              if (p.segNorm >= 1) {
                // Arrived at the next floor. Snap segNorm to exactly 0 and DWELL:
                // the pad must rest EXACTLY on the floor Y during the pause so a
                // rider can step off level with the deck (carrying the sub-frame
                // overshoot into position would leave the pad a hair off the floor
                // during dwell → an unlevel step-off). smootherstep already made the
                // approach velocity ~0 here, so snapping the tiny remainder is
                // invisible; the intentional dwell dominates. No mid-floor jerk.
                p.segNorm = 0;
                p.curStop = _toI;
                if (p.curStop >= _n - 1)      p.dir = -1;   // reached top → head down
                else if (p.curStop <= 0)      p.dir = 1;    // reached bottom → head up
                p.pauseT  = p.stopPause;                    // dwell at this floor
                p.arrivalT = 1;                             // arrival chime-light pulse
              }
            }
            // Eased position within the current segment (dir already reversed at
            // the ends, so curStop+dir is always a valid neighbouring floor).
            var _fY = _st[p.curStop];
            var _nY = _st[p.curStop + p.dir];
            p.curPos.y = _fY + (_nY - _fY) * smoother(p.segNorm);
          } else {
          // Vertical elevator: rise/lower between lowY ↔ highY.
          // Progress advances linearly in yNorm; a smoothstep ease maps it to
          // the actual Y so the pad accelerates off each end and decelerates
          // into it (no jerky snap at the extremes of travel).
          var span = p.highY - p.lowY;
          if (p.pauseT > 0) {
            p.pauseT -= dt;
          } else {
            // JANK FIX (2026-07-09): clamp dt via moveDt() so a frame hitch can't
            // spike `rate` and fling yNorm (→ eased pad Y → carried camera) a big
            // jump in one frame. The ride just resumes smoothly next frame.
            var rate = (span > 0.001) ? (ELEV_SPEED * moveDt(dt) / span) : 1;
            p.yNorm += p.dir * rate;
            if (p.yNorm >= 1) {
              p.yNorm  = 1;
              p.dir    = -1;
              p.pauseT = ELEV_PAUSE;
              p.arrivalT = 1;
            } else if (p.yNorm <= 0) {
              p.yNorm  = 0;
              p.dir    = 1;
              p.pauseT = ELEV_PAUSE;
              p.arrivalT = 1;
            }
          }
          // smootherstep(yNorm): buttery ease-in-out — gentle acceleration off
          // the ground and gentle deceleration onto the deck (zero velocity AND
          // zero acceleration at both ends → no abrupt start/stop jolt).
          var eY = smoother(p.yNorm);
          p.curPos.y = p.lowY + span * eY;
          }

          // Subtle idle float — SUPPRESSED while a rider is aboard so the ride
          // (and the carried camera) is perfectly smooth with zero micro-jitter.
          var elevBob = p.isRiding ? 0 : Math.sin(t * 1.3 + i * 0.5) * 0.10;
          p.group.position.set(p.curPos.x, p.curPos.y + elevBob, p.curPos.z);
          if (ACCENTS_ON && p.cabin) {
            var stopYs = p.stops || null;
            var nearest = 0, nearestDist = Infinity;
            if (stopYs) {
              for (var si = 0; si < stopYs.length; si++) {
                var sd = Math.abs(p.curPos.y - stopYs[si]);
                if (sd < nearestDist) { nearestDist = sd; nearest = si; }
              }
            } else {
              nearestDist = Math.min(Math.abs(p.curPos.y - p.lowY), Math.abs(p.curPos.y - p.highY));
              nearest = (Math.abs(p.curPos.y - p.highY) < Math.abs(p.curPos.y - p.lowY)) ? 1 : 0;
            }
            var parked = nearestDist < 0.35 && p.pauseT > 0;
            var doorTarget = (!p.locked && parked) ? 1 : 0;
            p.doorOpen += (doorTarget - p.doorOpen) * Math.min(1, dt * 2.4);
            if (Math.abs(doorTarget - p.doorOpen) < 0.001) p.doorOpen = doorTarget;
            if (p.arrivalT > 0) p.arrivalT = Math.max(0, p.arrivalT - dt * 0.7);
            if (p.cabin.doors.length === 2) {
              p.cabin.doors[0].rotation.y = -p.doorOpen * 0.55;
              p.cabin.doors[1].rotation.y = p.doorOpen * 0.55;
            }
            for (var ti = 0; ti < p.cabin.ticks.length; ti++) {
              if (ti === nearest) p.cabin.ticks[ti].scale.set(1.5, 1.8, 1);
              else p.cabin.ticks[ti].scale.set(1, 1, 1);
            }
            if (p.cabin.chevron) p.cabin.chevron.rotation.z = p.dir > 0 ? 0 : Math.PI;
            if (p.cabin.indicatorMat) p.cabin.indicatorMat.opacity = 0.72 + p.arrivalT * 0.28;
            if (p.cabin.arrivalMat) p.cabin.arrivalMat.emissiveIntensity = 1.1 + p.arrivalT * 2.2 + (parked ? 0.35 : 0);
            if (p.callMat) p.callMat.opacity = Math.min(0.85, 0.12 + Math.max(0, 0.5 - nearestDist / 40) + p.arrivalT * 0.35 + (parked ? 0.18 : 0));
          }

        } else {
          // Horizontal transit pod: slide between startPos ↔ endPos
          if (p.pauseT > 0) {
            p.pauseT -= dt;
          } else {
            // JANK FIX (2026-07-09): clamped moveDt() — a hitch can't lurch the pod.
            var tStep = (p.totalDist > 0.001) ? (TRANSIT_SPEED * moveDt(dt) / p.totalDist) : 1;
            p.tNorm  += p.dir * tStep;
            if (p.tNorm >= 1) {
              p.tNorm  = 1;
              p.dir    = -1;
              p.pauseT = TRANSIT_PAUSE;
            } else if (p.tNorm <= 0) {
              p.tNorm  = 0;
              p.dir    = 1;
              p.pauseT = TRANSIT_PAUSE;
            }
            // smootherstep ease so the pod accelerates out of / decelerates into
            // each terminus instead of lurching. lerpVectors is zero-alloc.
            var eT = smoother(p.tNorm);
            p.curPos.lerpVectors(p.startPos, p.endPos, eT);
          }
          // Hover bob for visual polish
          var podBob = Math.sin(t * 1.5 + i * 0.8) * 0.20;
          p.group.position.set(p.curPos.x, p.curPos.y + podBob, p.curPos.z);
        }

        // ── Ride detection ────────────────────────────────────────────────
        // Player is "on" this platform when their XZ is within the pad footprint
        // AND their Y is close enough to the pad surface (step-on condition).
        // Once riding, they stay riding until they leave the XZ footprint.
        var dxP  = playerPos.x - p.curPos.x;
        var dzP  = playerPos.z - p.curPos.z;
        var d2   = dxP * dxP + dzP * dzP;
        // Hysteresis: forgiving board radius, and a wider "keep riding" radius
        // so you don't drop off the moment you drift toward the pad edge.
        var inXZ = p.isRiding ? (d2 < p.padR2Exit) : (d2 < p.padR2);
        // For initial step-on: check Y proximity. Once already riding,
        // skip the Y check so the elevator can carry them upward.
        var inY  = p.isRiding || (Math.abs(playerPos.y - p.curPos.y) < RIDE_Y_TOL);

        // Locked platforms (gated teasers) never latch a rider — you can walk
        // over the parked pad but it will not carry you until it is unlocked.
        // Interior-only sky-shafts only latch once ARMED by an interior hand-off,
        // so they are never boardable by walking over them out in the plaza.
        var boardable = !p.locked && (!p.interiorOnly || p.armed);
        var wasRiding = p.isRiding;
        // BOARD ONLY VIA [R] (2026-07-05): the player no longer AUTO-rides by
        // walking over a pad — that whisked people up unexpectedly and made the
        // lift collide with the agent talk spot. tryBoard()/forceBoardBuilding()
        // (driven by the R key / interior hand-off) set isRiding=true and snap
        // the rider onto the pad; update() then only KEEPS that ride alive while
        // they stay on the pad (wasRiding gate). No wasRiding ⇒ never latches here.
        p.isRiding    = boardable && inXZ && inY && wasRiding;

        // Stepped off the top of a building sky-shaft → relock it so it can't be
        // re-boarded from the deck (it stays a private, interior-entered shaft).
        if (p.interiorOnly && wasRiding && !p.isRiding) p.armed = false;

        if (p.isRiding) {
          ridingAny = true;

          // Delta carry — zero-alloc arithmetic on scalars
          var ddx = p.curPos.x - p.prevPos.x;
          var ddy = p.curPos.y - p.prevPos.y;
          var ddz = p.curPos.z - p.prevPos.z;

          playerPos.x += ddx;
          playerPos.z += ddz;

          if (p.type === 'elev') {
            // Vertical carry: track player Y to the pad
            playerPos.y += ddy;
            ridingElev = true;
            _ridingElevY = p.curPos.y;
            // CAPSULE WALL (owner 2026-10-03: "you can walk off the elevator and float"): between floors the cab is
            // closed — keep the rider inside the pad; stepping out is only possible once it is parked at a floor.
            var _sy = p.stops || [p.lowY, p.highY], _parked = false;
            for (var _sk = 0; _sk < _sy.length; _sk++) if (Math.abs(p.curPos.y - _sy[_sk]) < 0.35) { _parked = true; break; }
            if (!_parked) {
              var _cr = Math.min(3.5, Math.sqrt(p.padR2) * 0.85), _cx = playerPos.x - p.curPos.x, _cz = playerPos.z - p.curPos.z, _cd = Math.sqrt(_cx * _cx + _cz * _cz);
              if (_cd > _cr) { playerPos.x = p.curPos.x + _cx / _cd * _cr; playerPos.z = p.curPos.z + _cz / _cd * _cr; }
            }
          }
          // Transit pods: only XZ — they hover at constant height, Y unchanged

        } else if (wasRiding && p.type === 'elev') {
          // ── STEP-OFF HAND-OFF (STUCK FIX 2026-07-19) ─────────────────────
          // Owner bug: "when you walk off an elevator you're stuck in a glitch."
          // Root cause: on the exit frame the rider was left standing on the LIVE
          // pad Y (which immediately dwells → descends). _ridingElevY nulls, so
          // groundY() falls to _checkDeck(); if the pad had already eased a hair
          // off the true floor (> DECK_STAND_TOL), _checkDeck() returned null and
          // the host's anti-fall edge-clamp then reverted the player's XZ move
          // every frame — pinning them on the pad edge, unable to walk off (and
          // the camera sinking as the pad dropped away). FIX: the instant the ride
          // ends, SNAP the player's Y to the NEAREST real floor of THIS lift
          // (a fixed stop / lowY / highY — never the moving pad), so they land
          // level on solid destination ground. This puts them squarely inside a
          // deckList patch → _checkDeck() succeeds → host clamp sees a valid floor
          // and movement is fully restored. Works identically at TOP and BOTTOM.
          var _padY = p.curPos.y;
          var _floorY;
          if (p.stops) {
            // Multi-stop: snap to whichever registered floor the pad is nearest.
            _floorY = p.stops[0];
            var _bestD = Math.abs(_padY - _floorY);
            for (var _si2 = 1; _si2 < p.stops.length; _si2++) {
              var _dS = Math.abs(_padY - p.stops[_si2]);
              if (_dS < _bestD) { _bestD = _dS; _floorY = p.stops[_si2]; }
            }
          } else {
            // 2-point lift: snap to the nearer end (low or high floor).
            _floorY = (Math.abs(_padY - p.highY) <= Math.abs(_padY - p.lowY))
              ? p.highY : p.lowY;
          }
          playerPos.y   = _floorY;   // place cleanly on the destination floor
          _ridingElevY  = null;      // no longer carried by the pad
          _yReturnLerp  = 0;
        }

        // ── Visual animation ──────────────────────────────────────────────
        // Rim emissive pulse
        if (p.rim && p.rim.material) {
          p.rim.material.emissiveIntensity = (p.isRiding ? 1.55 : 0.90)
            + Math.sin(t * 2.4 + i * 1.1) * 0.28;
        }
        // Halo opacity pulse + slow rotation
        if (p.halo) {
          if (p.halo.material) {
            p.halo.material.opacity = 0.12
              + Math.sin(t * 1.9 + i * 0.75) * 0.07
              + (p.isRiding ? 0.13 : 0);
          }
          p.halo.rotation.z = t * 0.28 + i * 0.4;
        }

        // Energy column animation (elevator only)
        if (p.columns) {
          for (var ci = 0; ci < p.columns.length; ci++) {
            var col = p.columns[ci];
            if (col.core && col.core.material) {
              col.core.material.opacity = 0.30
                + Math.sin(t * 3.5 + ci * 2.2 + i * 0.6) * 0.22;
            }
            if (col.orbTop && col.orbTop.material) {
              col.orbTop.material.emissiveIntensity = 0.75
                + Math.sin(t * 2.6 + ci * 1.8) * 0.30;
            }
          }
        }

        // ── Nearest-platform tracking for HUD ─────────────────────────────
        // Interior-only sky-shafts get NO plaza "step on to ride" hint — they are
        // boarded from inside the building only.
        if (!p.interiorOnly && d2 < nearDist2) {
          nearDist2 = d2;
          nearPlat  = p;
        }
      } // end platform loop

      // ── Y return-to-ground when not riding a vertical elevator ───────────
      if (!ridingElev) {
        _ridingElevY = null;
        // If standing on an arrival deck, the deck IS the floor — hold that height
        // instead of sinking to terrain. Otherwise fall/settle to terrain height.
        var groundTarget = _checkDeck() ? _deckHitY : (getGroundY(playerPos.x, playerPos.z) || 0);
        if (Math.abs(playerPos.y - groundTarget) > 0.02) {
          // Smooth descent: lerp ~85% of the gap closed per second
          playerPos.y += (groundTarget - playerPos.y) * Math.min(1, dt * 7);
        } else {
          playerPos.y = groundTarget;
        }
      }

      // Expose riding state globally so the lead can gate world-edge clamp
      window._elevatorRiding = ridingAny;

      // ── HUD message ───────────────────────────────────────────────────────
      if (ridingAny) {
        var rp = null;
        for (var j = 0; j < platforms.length; j++) {
          if (platforms[j].isRiding) { rp = platforms[j]; break; }
        }
        _setHud(rp ? ('▲▼  RIDING  ' + rp.label + (rp.type === 'elev' ? '  ▲▼' : '  ◄►')) : null);
      } else if (nearPlat) {
        _setHud(nearPlat.type === 'elev'
          ? ('▲▼  ' + nearPlat.label + '  — STEP ON TO RIDE')
          : ('◄►  TRANSIT  ' + nearPlat.label + '  — STEP ON TO RIDE'));
      } else {
        _setHud(null);
      }
    }

    // ── PUBLIC API ────────────────────────────────────────────────────────

    // nearestPlatform(x, z) — returns the closest platform object by XZ distance
    function nearestPlatform(x, z) {
      var best = null, bd2 = Infinity;
      for (var i = 0; i < platforms.length; i++) {
        var p  = platforms[i];
        var dx = x - p.curPos.x, dz = z - p.curPos.z;
        var d2 = dx * dx + dz * dz;
        if (d2 < bd2) { bd2 = d2; best = p; }
      }
      return best;
    }

    // groundY() — the player's floor height override:
    //   • while riding a vertical lift → the live pad height (exact carry up/down)
    //   • while standing on an arrival deck → the deck height (SOLID walkable floor)
    //   • otherwise → null, so the lead falls back to terrain heightAt().
    // ZERO alloc: _checkDeck() uses only pre-owned scalars.
    function groundY() {
      if (_ridingElevY !== null) return _ridingElevY;
      if (_checkDeck()) return _deckHitY;
      return null;
    }

    // isRiding() — true if the player is on any platform this frame
    function isRiding() {
      return !!window._elevatorRiding;
    }

    // ── Nearest boardable platform to (x,z), ignoring any beyond [E] range ──
    // Shared helper for tryBoard() + nearestInfo(). Returns the platform and
    // writes the squared distance into _boardScan.d2. Zero allocation.
    var _boardScan = { p: null, d2: Infinity };
    function _scanBoardable(x, z) {
      /* finite seam (2026-12-04 buildings slice): a NaN player height made
         the floor-gate compare false, so the gate vanished and tryBoard()
         teleported the rider onto the pad from an unknown height. Fail
         closed: no prompt, no board, player unmoved. */
      if (!isFinite(x) || !isFinite(z) || !playerPos || !isFinite(playerPos.y)) {
        _boardScan.p = null; _boardScan.d2 = Infinity; return null;
      }
      var best = null, bd2 = Infinity;
      for (var i = 0; i < platforms.length; i++) {
        var p  = platforms[i];
        if (p.interiorOnly) continue;   // never plaza-boardable — interior hand-off only
        // Floor gate: a lift is boardable only while its pad is docked at the
        // player's own floor. Without this, tryBoard() snapped the rider onto
        // the pad from ANY height (deck → ground pad, ground → top pad) —
        // a teleport instead of a ride, and the prompt showed on every floor.
        if (Math.abs(playerPos.y - p.curPos.y) >= RIDE_Y_TOL) continue;
        var dx = x - p.curPos.x, dz = z - p.curPos.z;
        var d2 = dx * dx + dz * dz;
        if (d2 < bd2) { bd2 = d2; best = p; }
      }
      _boardScan.p  = best;
      _boardScan.d2 = bd2;
      return best;
    }

    // tryBoard(x, z) — board the nearest platform IF within [E] range.
    // Snaps the player onto the pad, forces riding state, and (for vertical
    // lifts) locks groundY() to the pad's live height so the smoothstep-eased
    // ascent carries the camera smoothly. Returns true if boarded, else false.
    function tryBoard(x, z) {
      var p = _scanBoardable(x, z);
      if (!p) return false;
      var br = p.padR * BOARD_R_MULT;
      if (_boardScan.d2 > br * br) return false;
      // Sealed lift: refuse to board (locked feel — stays put until unlocked).
      if (p.locked) return false;

      // Snap onto the pad centre so ride detection latches this frame + next.
      playerPos.x = p.curPos.x;
      playerPos.z = p.curPos.z;
      p.isRiding  = true;

      if (p.type === 'elev') {
        playerPos.y  = p.curPos.y;   // dock onto the pad; ascent carries from here
        _ridingElevY = p.curPos.y;
      }
      window._elevatorRiding = true;
      return true;
    }

    // nearestInfo(x, z) — { dist, label } for the nearest boardable platform,
    // or null if none is within [E] range. Reuses a scratch object (_info);
    // allocates nothing on the hot path (called every frame for the prompt).
    function nearestInfo(x, z) {
      var p = _scanBoardable(x, z);
      if (!p) return null;
      var br = p.padR * BOARD_R_MULT;
      if (_boardScan.d2 > br * br) return null;
      _info.dist  = Math.sqrt(_boardScan.d2);
      // Sealed lifts advertise their locked banner instead of a ride prompt.
      _info.label = (p.locked && p.lockLabel) ? p.lockLabel : p.rideLabel;
      return _info;
    }

    // ── INTERIOR HAND-OFF — board a building's private sky-shaft ────────────
    // Called by world-interiors.js the instant the player steps onto that
    // building's 2nd-level elevator pad (after the interior fades out). It snaps
    // the player onto the shaft's ground pad, ARMS the shaft, and forces the
    // riding state so the existing smoothstep ascent carries them (and, via
    // groundY(), the camera) straight up to the Sky Nexus deck. Returns true if
    // the building has a shaft, else false (caller falls back to a deck drop).
    function forceBoardBuilding(code) {
      var p = _buildingLifts[String(code || '').toUpperCase()];
      if (!p) return false;
      // Start the shaft docked at the bottom and rising immediately.
      p.armed   = true;
      p.locked  = false;
      p.yNorm   = 0;
      p.dir     = 1;
      p.pauseT  = 0;
      if (p.stops) { p.curStop = 0; p.segNorm = 0; }   // reset multi-stop traveller to ground
      p.curPos.x = p.px; p.curPos.z = p.pz; p.curPos.y = p.lowY;
      p.prevPos.copy(p.curPos);
      // Snap the player onto the pad so ride detection latches this frame + next.
      playerPos.x = p.px;
      playerPos.z = p.pz;
      if (playerPos.y !== undefined) playerPos.y = p.lowY;
      p.isRiding   = true;
      _ridingElevY = p.lowY;
      window._elevatorRiding = true;
      return true;
    }

    var _api = {
      update:          update,
      platforms:       platforms,
      nearestPlatform: nearestPlatform,
      groundY:         groundY,
      isRiding:        isRiding,
      tryBoard:        tryBoard,
      nearestInfo:     nearestInfo,
      forceBoardBuilding: forceBoardBuilding,
      hasBuildingLift: function (code) { return !!_buildingLifts[String(code || '').toUpperCase()]; },
    };

    // Expose a stable global so world-interiors.js (built BEFORE this module) can
    // reach the hand-off lazily at ride time without an explicit wiring in the host.
    window.__shaddaiElevators = _api;

    return _api;
  };

})();
