/* world-hoverboard.js — HOVERBOARD V2 (2026-09-26). docs/VEHICLES-V2.md has the host wiring.
 *
 * Owner: "fix the bike stuff and add the hoverboard stuff". Reference mood: a skater carving a
 * glowing light-trail across the sky — so the board FLOATS (spring-damper hover, gentle bob),
 * CARVES (leans into turns like a surfboard), leaves a short, subtle light ribbon, and works
 * over the sea as well as land. The rider stands in a surf stance (feet along the deck, knees
 * bent, arms out) solved on the avatar's own bones by window.WorldRiderPose (world-actions.js).
 *
 *   var hover = window.buildWorldHoverboard({
 *     THREE, scene, loader,                  // GLTFLoader (meshopt/draco already set is fine)
 *     heightAt: function (x, z) {...},       // terrain height (world units)
 *     waterHeightAt: function (x, z, t) {},  // OPTIONAL: water surface or null/NaN where dry
 *     colliders: [...] | function () {},     // circles {x,z,r} — WORLD_LAYOUT.realmColliders
 *     playerPos: THREE.Vector3,              // OPTIONAL: the host's player position (mutated while riding)
 *     time: function () {},                  // OPTIONAL: the clock the ocean shader uses (wave phase sync)
 *   });
 *   hover.mount(avatar) / hover.dismount() / hover.isRiding()
 *   hover.update(dt, {fwd,back,left,right,boost,jump}, camYaw)   // every frame, riding or not
 *   hover.board                                                  // the THREE.Group
 *
 * 2026-09-28 FLY + TRICKS + 9 STYLES (docs/RIDERS.md): when public/world-hoverboards.js is loaded and no
 * opts.modelUrl is given, the board is one of 9 CODE-BUILT styles (HoverboardKit; opts.style, opts.palette,
 * hover.setStyle(id, palette)) with thruster flames + a pooled particle trail. Airborne:
 *   hold Space (after ~0.2 s)  -> FLY: climb (drains stamina), release = glide; capped altitude + stamina
 *   A / D                       -> spin (auto-completes to the next 180)
 *   Shift+W / Shift+S           -> front / back flip          Shift alone -> grab
 *   Shift+A / Shift+D           -> varial (board spins under your feet)
 * or pass explicit input fields {spinL, spinR, flipF, flipB, grab, varialL, varialR}. Landing is checked
 * (spin/flip/varial residual + board tilt): clean -> onTrick events with score/combo; too tilted -> BAIL.
 *   hover.onTrick(fn) -> off()   fn({name, kind, deg, score, clean, combo, total, air})
 *
 * ES5 classic script (same style as the other world-*.js modules): no imports, no build step.
 * Scale law: 1 m = 7/1.8 = 3.889 world units (characters are 7 u tall).
 */
window.buildWorldHoverboard = function (opts) {
  'use strict';
  var THREE = opts && opts.THREE, scene = opts && opts.scene;
  if (!THREE || !scene) return null;
  var U = 7 / 1.8;

  // ── TUNABLES (real metres / seconds; converted with U) ────────────────────────────
  // WHY between run and bike: sprint is 26 u/s ≈ 6.7 m/s, the Grid Bike tops out at 25 m/s.
  // The board should feel like a clear upgrade on foot but not replace the bike for travel.
  var TUNE = {
    lengthM: 1.6,        // real board length; the GLB is normalised to this
    hoverM: 0.45,        // ride height above terrain / water
    bobM: 0.035,         // idle bob amplitude (gentle — it's a mag-lev, not a boat)
    springK: 55,         // hover spring stiffness (1/s²)…
    damping: 0.55,       // …and damping ratio (<1 = soft, slightly bouncy landing)
    topMS: 14,           // cruise top speed
    boostMS: 20,         // Shift-boost top speed
    accelMS2: 6,         // throttle
    boostAccelMS2: 9,    // throttle while boosting
    brakeMS2: 10,        // S while moving forward
    reverseMS: 3,        // S from a stop drifts backwards
    coastMS2: 1.2,       // friction-free-ish glide when no input
    dragK: 0.012,        // aero drag (per m of v^2)
    slopeGravity: 0.5,    // hovering feels hills less than wheels do
    steerGain: 5,        // heading chases camera yaw (mouse steers)
    carveOffset: 0.5,    // A/D add ±rad to the heading target
    turnRateLow: 3.0,    // rad/s at a crawl…
    turnRateHigh: 1.6,   // …and at top speed
    rollMaxDeg: 25,      // carve lean clamp; lean = atan(v·yawRate/g)
    poseSmooth: 9,       // pitch/roll smoothing (1/s)
    hopMS: 6.2,          // jump impulse (m/s up) → ~0.7 m hop
    swooshMS: 4,         // landing kick per second of clean air (2026-10-04 feel pass)
    swooshMaxMS: 6,      // cap on that kick
    gravityK: 1.6,       // airborne gravity multiplier (snappy, arcade)
    radiusM: 0.45,       // collision radius vs colliders
    impactLoss: 0.7,
    mountTime: 0.3,      // seconds to hop on / off
    crouchM: 0.2,        // how much the hips drop below standing height (knees bent)
    stanceM: 0.62,       // distance between the feet along the deck
    trailLen: 36,        // ribbon samples (≈0.6 s at 60 fps)
    trailWidthM: 0.2,
    trailColor: 0x00ff9c,
    trailIntensity: 0.85,// additive brightness (2026-11-30 league pass: layered core+halo, reads at phone size)
    light: false,        // under-glow PointLight (off by default: a dynamic light costs every lit material)
    // -- FLY (2026-09-28) --
    flyDelay: 0.22,      // s of air before a held Space turns into FLY (so a tap is still a hop)
    flyClimbMS: 7,       // climb rate while held
    flyAccel: 4,         // 1/s - how fast vy chases the climb / glide rate
    glideSinkMS: 1.15,    // gentle sink after releasing (or when out of stamina)
    flyMaxAltM: 45,      // ceiling above the surface under you
    staminaDrain: 0.2,   // per second of climbing (~5 s of climb from full)
    staminaRegen: 0.3,   // per second while hovering on the ground
    flyResume: 0.15,     // after running dry, need this much back before climbing again
    // -- TRICKS --
    pivotM: 0.9,         // flips/spins pivot about the rider's waist, not the deck
    bailSpeedK: 0.35,    // speed kept after a bail
    bailTime: 0.7,       // wobble seconds
  };
  var MODEL = opts.modelUrl || '/assets/models/fal/veh-hoverboard-v2.glb';

  var heightAt = function (x, z) { var f = opts.heightAt || window.WORLD_HEIGHT_AT; var h = f ? f(x, z) : 0; return isFinite(h) ? h : 0; };
  // Water: prefer the host's function; else derive from the ocean module the same way the
  // host's SWIM LAW does (terrain below -0.45 = sea, surface = 0.05 + waveH·0.55).
  var waterAt = function (x, z, t) {
    if (opts.waterHeightAt) { var w = opts.waterHeightAt(x, z, t); return (w === null || w === undefined || !isFinite(w)) ? NaN : w; }
    if (heightAt(x, z) >= -0.45) return NaN;
    var O = window.__worldOcean;
    return 0.05 + (O && O.waveH ? O.waveH(x, z, t) * 0.55 : 0);
  };
  var colliders = function () {
    var c = opts.colliders;
    if (typeof c === 'function') c = c();
    return c || (window.WORLD_LAYOUT && window.WORLD_LAYOUT.realmColliders) || [];
  };
  var disposables = [];
  function track(o) { disposables.push(o); return o; }

  // ── BOARD: outer group = physics transform (YXZ euler), inner = normalised model ──
  var board = new THREE.Group();
  board.name = 'hoverboard-v2';
  board.rotation.order = 'YXZ';
  board.visible = false;                     // appears on first mount (summoned under your feet)
  scene.add(board);
  // trick node: spins / flips about the rider's waist (pivotM above the board origin); inner = the mesh
  // (varial spins only the inner, so the rider's feet stay put while the board turns under them)
  var PIV = TUNE.pivotM * U;
  var trick = new THREE.Group(); trick.rotation.order = 'YXZ'; trick.position.y = PIV;
  board.add(trick);
  var inner = new THREE.Group(); inner.position.y = -PIV;
  trick.add(inner);
  var deckTop = 0.12 * U;                    // updated from the real model's bounds
  var boardBotY = -0.1 * U, boardHalfL = 0, boardHalfW = 0;   // measured board extents (clearance floor)
  var KIT = window.HoverboardKit, kit = null, styleId = null;
  var useKit = !!(KIT && !opts.modelUrl && opts.style !== 'glb');
  var fx = (useKit && window.buildHoverboardFX) ? window.buildHoverboardFX({ THREE: THREE, scene: scene, max: 160, size: 0.35 * U }) : null;
  var MOD = { mul: 1, t: 0, stun: 0, noise: 0, nt: 0, turn: 1, tt: 0 };   // external race modifiers (see setModifier)
  var TR = window.HoverboardTricks ? window.HoverboardTricks.create(opts.trickTune) : null;
  var MV = window.HoverboardMoves ? window.HoverboardMoves.create() : null;
  var WR = window.HoverboardWallRide ? window.HoverboardWallRide.create() : null;   // wall rides on the park's Matrix walls (world-hoverboard-wallride.js)   // rail grinds + manuals (world-hoverboard-moves.js)

  // Normalise any board model: longest horizontal axis → +Z, length → TUNE.lengthM, bottom
  // on y=0, centred. WHY: fal exports arrive with arbitrary axes/scales; one routine means a
  // re-generated board drops in with no code change.
  function fit(obj) {
    obj.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(obj), sz = box.getSize(new THREE.Vector3());
    if (sz.x > sz.z) obj.rotation.y = Math.PI / 2;
    obj.updateMatrixWorld(true);
    box.setFromObject(obj); sz = box.getSize(new THREE.Vector3());
    var k = TUNE.lengthM * U / Math.max(sz.z, 1e-3);
    obj.scale.multiplyScalar(k);
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    var c = box.getCenter(new THREE.Vector3());
    obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= box.min.y;
    obj.updateMatrixWorld(true);
    box.setFromObject(obj);
    deckTop = box.max.y;
    boardBotY = box.min.y; boardHalfL = (box.max.z - box.min.z) / 2; boardHalfW = (box.max.x - box.min.x) / 2;
    // a board should never read taller than ~0.25 m (a fat bounding box = fins/antennae)
    deckTop = Math.min(deckTop, 0.25 * U);
    inner.add(obj);
  }
  function fallback() {
    var g = new THREE.Group();
    var deck = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.06, 1.6)),
      track(new THREE.MeshStandardMaterial({ color: 0x14121c, roughness: 0.35, metalness: 0.8 })));
    deck.position.y = 0.05; g.add(deck);
    var strip = new THREE.Mesh(track(new THREE.BoxGeometry(0.34, 0.015, 1.45)),
      track(new THREE.MeshBasicMaterial({ color: TUNE.trailColor, toneMapped: false })));
    strip.position.y = 0.012; g.add(strip);
    return g;
  }
  function setStyle(id, palette) {
    if (!KIT) return null;
    if (kit) { inner.remove(kit); kit.userData.dispose(); }
    kit = KIT.build(THREE, id || 'obsidian', palette || opts.palette);
    styleId = kit.userData.style;
    var _kb = new THREE.Box3().setFromObject(kit);   // kit unparented at origin (metres)
    boardBotY = _kb.min.y * U; boardHalfL = (_kb.max.z - _kb.min.z) / 2 * U; boardHalfW = (_kb.max.x - _kb.min.x) / 2 * U;
    kit.scale.setScalar(U);
    inner.add(kit);
    deckTop = kit.userData.deckTopM * U;
    return kit;
  }
  if (useKit) setStyle(opts.style);
  else if (opts.loader) {
    opts.loader.load(MODEL, function (g) {
      g.scene.traverse(function (o) {
        if (o.isMesh) { o.castShadow = true; if (o.material && o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace; }
      });
      fit(g.scene);
    }, undefined, function () { console.warn('[hoverboard] ' + MODEL + ' failed — procedural board'); fit(fallback()); });
  } else fit(fallback());

  // ── UNDER-THRUST: additive emissive disc (+ optional light) ──
  // WHY a disc not a light: an additive unlit disc "reads" as glow at zero lighting cost.
  var thrustMat = track(new THREE.MeshBasicMaterial({ color: TUNE.trailColor, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  var thrust = new THREE.Mesh(track(new THREE.CircleGeometry(0.34 * U, 28)), thrustMat);
  thrust.rotation.x = -Math.PI / 2;
  thrust.scale.set(0.55, 1, 1);             // oval under a long deck (x narrow before the -90° tilt → local x stays x)
  thrust.position.y = -0.02 * U;
  thrust.renderOrder = 2;
  thrust.visible = !useKit;                  // kit boards carry their own underglow + flames
  inner.add(thrust);
  // ground pool: an additive disc on the surface under the board. Tight + bright when low/slow, wide + faint when high.
  var poolMat = track(new THREE.MeshBasicMaterial({ color: TUNE.trailColor, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  var pool = new THREE.Mesh(track(new THREE.CircleGeometry(0.5 * U, 32)), poolMat);
  pool.rotation.x = -Math.PI / 2; pool.renderOrder = 1; pool.visible = false; scene.add(pool);
  var flash = 0, flashC = new THREE.Color(0xffffff), baseC = new THREE.Color(TUNE.trailColor), tmpC = new THREE.Color();
  var FLASH_COL = { grab: 0xffd24a, flip: 0x7ad7ff, spin: 0xff6bd6, grind: 0xff9a3c, manual: 0x9dff7a, land: 0xffe9a8 };
  // LANDING RING (2026-11-30 movement pass): one pooled sacred-gold ring blooms on a clean
  // touchdown and fades — landing feedback without a particle system or extra lights.
  // SACRED GEOMETRY (2026-11-30 league visual pass): outer ring + counter-rotating inner
  // ring + eight spokes — the same ring language as the attack FX, still one pooled group.
  var ringMat = track(new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  var landRing = new THREE.Group(); landRing.name = 'hover-landing-ring';
  var ringOuter = new THREE.Mesh(track(new THREE.RingGeometry(0.44, 0.5, 48)), ringMat);
  ringOuter.rotation.x = -Math.PI / 2; ringOuter.renderOrder = 2; landRing.add(ringOuter);
  var ringInner = new THREE.Mesh(track(new THREE.RingGeometry(0.27, 0.305, 40)), ringMat);
  ringInner.rotation.x = -Math.PI / 2; ringInner.renderOrder = 2; landRing.add(ringInner);
  var ringSpokes = new THREE.InstancedMesh(track(new THREE.BoxGeometry(0.035, 0.012, 0.16)), ringMat, 8);
  ringSpokes.renderOrder = 2;
  for (var rsi = 0; rsi < 8; rsi++) { var rsa = rsi * Math.PI / 4; ringSpokes.setMatrixAt(rsi, new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(rsa) * 0.375, 0, Math.sin(rsa) * 0.375), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rsa), new THREE.Vector3(1, 1, 1))); }
  ringSpokes.instanceMatrix.needsUpdate = true; landRing.add(ringSpokes);
  landRing.visible = false; scene.add(landRing);
  var ringT = 1e9;
  var flashKind = '';
  if (TR) TR.onTrick(function (e) { if (e && e.clean !== false) { flash = Math.min(1, 0.6 + 0.1 * (e.combo || 0)); flashKind = e.kind || ''; } });
  var glowLight = null;
  if (TUNE.light) { glowLight = new THREE.PointLight(TUNE.trailColor, 1.6, 3 * U); glowLight.position.y = -0.1 * U; board.add(glowLight); }

  // ── LIGHT TRAIL: a camera-agnostic horizontal ribbon from the board's tail ──
  // Vertex colours fade to black toward the old end; with ADDITIVE blending black = invisible,
  // so we get a soft fade without sorting or an alpha attribute.
  var NT = TUNE.trailLen;
  var tPos = new Float32Array(NT * 2 * 3), tCol = new Float32Array(NT * 2 * 3);
  var tIdx = [];
  for (var i = 0; i < NT - 1; i++) { var a = i * 2; tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  var tGeo = track(new THREE.BufferGeometry());
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage));
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3).setUsage(THREE.DynamicDrawUsage));
  tGeo.setIndex(tIdx);
  var trail = new THREE.Mesh(tGeo, track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })));
  trail.frustumCulled = false;               // positions are world-space and change every frame
  trail.visible = false;
  scene.add(trail);
  var trailCount = 0, trailC = new THREE.Color(TUNE.trailColor);
  // TRAIL HALO (2026-11-30 league visual pass): a second, wider ribbon under the core —
  // layered glow like the league rider trails (bright core, soft energy wash around it).
  var hPos = new Float32Array(NT * 2 * 3), hCol = new Float32Array(NT * 2 * 3);
  var hGeo = track(new THREE.BufferGeometry());
  hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3).setUsage(THREE.DynamicDrawUsage));
  hGeo.setAttribute('color', new THREE.BufferAttribute(hCol, 3).setUsage(THREE.DynamicDrawUsage));
  hGeo.setIndex(tIdx);
  var trailHalo = new THREE.Mesh(hGeo, track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })));
  trailHalo.frustumCulled = false; trailHalo.visible = false; trailHalo.renderOrder = 1; trail.renderOrder = 2;
  scene.add(trailHalo);
  // BOOST CONE (2026-11-30): an energy cone off the tail that grows with boost heat —
  // the league boost read. Presentation only; thrust physics untouched.
  var boostMat = track(new THREE.MeshBasicMaterial({ color: 0xbff8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  var boostCone = new THREE.Mesh(track(new THREE.ConeGeometry(0.15 * U, 1.1 * U, 14, 1, true)), boostMat);
  boostCone.rotation.x = -Math.PI / 2; boostCone.position.set(0, 0.05 * U, -0.95 * U); boostCone.renderOrder = 2; boostCone.visible = false;
  inner.add(boostCone);
  // STRIKE ARC (2026-11-30): a sacred-gold arc that flashes through the swing so hover
  // strikes read at phone size. Driven by the combat pose (thru), never by damage code.
  var arcMat = track(new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  var strikeArc = new THREE.Mesh(track(new THREE.TorusGeometry(0.85 * U, 0.055 * U, 6, 28, 2.0)), arcMat);
  strikeArc.frustumCulled = false; strikeArc.renderOrder = 3; strikeArc.visible = false;
  scene.add(strikeArc);
  var sprayAcc = 0;

  // ── STATE ──
  var s = {
    riding: false, w: 0, restored: true, avatar: null,
    x: 0, z: 0, y: 0, vy: 0, air: false, v: 0, psi: 0, yawRate: 0, thr: 0,
    pitch: 0, roll: 0, jumpHeld: false, t: 0, surface: 0,
    airT: 0, flying: false, climbing: false, stamina: 1, exhausted: false, bail: 0, thrustK: 0, restPrev: 0, restPrevOk: false,
    _stX: 0, _stY: 0, _stZ: 0, _stP: 0,   // grind entry-settle offsets (eased out after lock; see the MV block in step)
  };
  var TIN = { grabKind: 'indy', spinL: false, spinR: false, flipF: false, flipB: false, grab: false, varialL: false, varialR: false, rollL: false, rollR: false };
  var own = new THREE.Vector3();
  var pos = opts.playerPos || own;
  var RP = window.WorldRiderPose ? window.WorldRiderPose.create(THREE) : null;
  var V3 = THREE.Vector3;
  var _up = new V3(), _fw = new V3(), _lf = new V3(), _rf = new V3(), _rl = new V3(), _tp = new V3();
  var _standP = new V3(), _standQ = new THREE.Quaternion(), _riderQ = new THREE.Quaternion(), _yq = new THREE.Quaternion();
  var _trQ = new THREE.Quaternion(), _handR = new V3(), _elbR = new V3(), _handL = new V3(), _elbL = new V3(), _bx = new V3(), _av1 = new V3();
  // RIDER ACTIONS (2026-10-15 owner: "rig the characters on the hoverboard, all their moves and motions"): one-shot / held upper-body
  // moves layered on the surf stance. hover.setAction(kind, dur) - kind: carry (held: hands open toward the orb in front) | shoot (throw)
  // | bolt (lead-arm punch) | ram (shoulder charge) | stun (flinch). Automatic: pop (jump take-off), land (absorb), boost tuck,
  // wall-ride hand drag, bail flail.
  var ACT = { kind: null, t: 0, dur: 0, carry: false }, MOVE = { popT: 0, landT: 0, prevAir: false };
  // HOVER COMBAT (2026-11-30): pose spec from world-hover-combat.js, blended into the rider
  // solve below. Feet targets are never modified by combat — the rider stays planted.
  var CB = { active: false, swing: 0, coil: 0, thru: 0, twist: 0, counterRoll: 0, block: 0, side: 'R', airborne: false, move: null };
  var _Y = new V3(0, 1, 0);
  var T = { spineDir: new V3(), neckDir: new V3(), footL: new V3(), footR: new V3(), footDirL: null, footDirR: null, footUp: null,
            kneePoleL: new V3(), kneePoleR: new V3(), armDirL: new V3(), armDirR: new V3(), foreDirL: new V3(), foreDirR: new V3() };

  function wrap(a) { while (a > Math.PI) a -= 6.283185307; while (a < -Math.PI) a += 6.283185307; return a; }
  function ease(t) { return t * t * (3 - 2 * t); }
  // wave phase must match the ocean shader's clock (host passes opts.time = () => clock.elapsedTime)
  function surfaceAt(x, z) { var h = heightAt(x, z), w = waterAt(x, z, opts.time ? opts.time() : s.t); return isFinite(w) ? Math.max(h, w) : h; }

  function mount(avatar, o) {
    o = o || {};
    s.avatar = avatar || s.avatar;
    if (s.riding) return;
    s.riding = true; board.visible = true;
    s.x = pos.x; s.z = pos.z;
    s.psi = isFinite(o.yaw) ? o.yaw : (s.avatar ? s.avatar.rotation.y : 0);
    s.v = isFinite(o.speedMS) ? Math.max(0, o.speedMS) : 0;
    s.surface = surfaceAt(s.x, s.z);
    s.y = s.surface + 0.05 * U; s.vy = 1.5 * U; s.air = false;   // a small lift-off as it powers up
    s.pitch = 0; s.roll = 0; s.yawRate = 0; s.thr = 0; trailCount = 0; s._stX = s._stY = s._stZ = s._stP = 0;
    s.airT = 0; s.flying = false; s.climbing = false; s.bail = 0; s.restPrevOk = false;
    if (TR) TR.reset();
  }
  function dismount() {
    if (!s.riding) return;
    s.riding = false; s.v = 0; s.yawRate = 0; s.air = false;
    // step off to the toe side (rider faces the board's right, see stance below)
    pos.x = s.x - Math.cos(s.psi) * 0.7 * U; pos.z = s.z + Math.sin(s.psi) * 0.7 * U;
  }

  /* step(dt, input, camYaw) — PHYSICS (moves playerPos while riding). */
  // CLEARANCE FLOOR (2026-11-28): floor the origin so the lowest footprint point stays >= 4 cm
  // over its surface (centre-only hover let rolled corners dip -0.17 m into slopes).
  var _cfE = new THREE.Euler(), _cfV = new V3();
  var _cfPts = [[1, 1], [-1, 1], [1, -1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0]];
  function clearanceFloor() {
    var hl = boardHalfL > 0 ? boardHalfL : 0.46 * (kit ? kit.userData.lengthM : TUNE.lengthM) * U;
    var hw = boardHalfW > 0 ? boardHalfW : 0.46 * (kit ? kit.userData.widthM : 0.42) * U;
    _cfE.set(s.pitch, s.psi, s.roll, 'YXZ');
    var floor = s.surface + 0.08 * U;
    for (var i = 0; i < _cfPts.length; i++) {
      _cfV.set(_cfPts[i][0] * hw, boardBotY, _cfPts[i][1] * hl).applyEuler(_cfE);
      var need = surfaceAt(s.x + _cfV.x, s.z + _cfV.z) - _cfV.y + 0.04 * U;
      if (need > floor) floor = need;
    }
    return floor;
  }

  function step(dt, inp, camYaw) {
    dt = Math.min(dt, 0.05);
    s.t += dt;
    if (!s.riding) return;
    inp = inp || {};
    var B = TUNE;
    if (MOD.t > 0) MOD.t -= dt; if (MOD.stun > 0) MOD.stun -= dt;   // race modifiers: boost (mul), stun, steer noise (Sway Dust) — set by world-race-run.js
    if (MOD.noise > 0) { MOD.nt -= dt; if (MOD.nt <= 0) MOD.noise = 0; else s.psi += Math.sin(s.t * 35) * MOD.noise * dt; }
    s.x = pos.x; s.z = pos.z;                            // accept host collision corrections
    // steering: mouse (camera yaw) + A/D carve
    var steer = s.air ? 0 : (inp.right ? 1 : 0) - (inp.left ? 1 : 0);   // airborne: A/D are trick keys
    var target = (isFinite(camYaw) ? camYaw : s.psi) - steer * B.carveOffset;
    var boost = !!inp.boost && !s.air;                   // airborne: Shift is the trick modifier
    var top = (boost ? B.boostMS : B.topMS) * (MOD.t > 0 ? MOD.mul : 1) * (MOD.stun > 0 ? 0.2 : 1);
    var sf = Math.min(1, Math.abs(s.v) / B.topMS);
    if (MOD.tt > 0) MOD.tt -= dt; var maxRate = (B.turnRateLow + (B.turnRateHigh - B.turnRateLow) * sf) * (s.air ? 0.5 : 1) * (MOD.tt > 0 ? MOD.turn : 1);   // drift = wider/tighter arc
    var rate = Math.max(-maxRate, Math.min(maxRate, wrap(target - s.psi) * B.steerGain));
    s.psi = wrap(s.psi + rate * dt);
    s.yawRate += (rate - s.yawRate) * (1 - Math.exp(-8 * dt));
    // throttle / brake / reverse / coast
    var want = MOD.stun > 0 ? 0 : ((s.air && inp.boost) ? 0 : (inp.fwd ? 1 : 0) - (inp.back ? 1 : 0));   // Shift+W/S in the air = flips, not throttle
    s.thr += (want - s.thr) * (1 - Math.exp(-8 * dt));
    var th = s.thr, a = 0;
    if (th > 0.02) a = s.v < -0.2 ? B.brakeMS2 : ((boost || (MOD.t > 0 && MOD.mul > 1)) ? B.boostAccelMS2 : B.accelMS2) * th * Math.max(0, 1 - (s.v / top) * (s.v / top));
    else if (th < -0.02) a = s.v > 0.2 ? -B.brakeMS2 * -th : -B.accelMS2 * 0.4 * -th * Math.max(0, 1 + s.v / B.reverseMS);
    if (s.v > top) a -= 3;                               // boost released: bleed back to cruise, don't snap
    var sx = Math.sin(s.psi), cz = Math.cos(s.psi), hl = 0.5 * B.lengthM * U;
    var grade = (heightAt(s.x + sx * hl, s.z + cz * hl) - heightAt(s.x - sx * hl, s.z - cz * hl)) / (2 * hl);
    if (!s.air) a -= 9.81 * B.slopeGravity * grade / Math.sqrt(1 + grade * grade);
    var vPrev = s.v;
    s.v += a * dt;
    if (Math.abs(th) <= 0.02 || (th > 0 && s.v > 0) || (th < 0 && s.v < 0)) {
      var dv = (B.coastMS2 * (th > 0.02 ? 0.25 : 1) + B.dragK * s.v * s.v) * dt;
      s.v = Math.abs(s.v) <= dv ? 0 : s.v - (s.v > 0 ? dv : -dv);
    }
    if (vPrev > 0 && s.v < 0 && th >= -0.02) s.v = 0;
    s.v = Math.max(-B.reverseMS, Math.min(B.boostMS * 1.05 * (MOD.t > 0 ? Math.max(1, MOD.mul) : 1), s.v));
    // move + collide (circle slide), then world edge
    var d_ = s.v * U * dt;
    s.x += sx * d_; s.z += cz * d_;
    var cs = colliders(), rb = B.radiusM * U;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i]; if (!c) continue;
      var rr = c.r + rb, dx = s.x - c.x, dz = s.z - c.z;
      if (dx > rr || dx < -rr || dz > rr || dz < -rr) continue;
      var d2 = dx * dx + dz * dz; if (d2 >= rr * rr || d2 < 1e-8) continue;
      var d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      s.x = c.x + nx * rr; s.z = c.z + nz * rr;
      var into = -(sx * nx + cz * nz) * (s.v >= 0 ? 1 : -1);
      if (into > 0) s.v *= 1 - B.impactLoss * into;
    }
    var edge = (opts.worldHalf || (window.WORLD_LAYOUT && window.WORLD_LAYOUT.half) || 380) - 6;
    if (s.x > edge || s.x < -edge || s.z > edge || s.z < -edge) {
      s.x = Math.max(-edge, Math.min(edge, s.x)); s.z = Math.max(-edge, Math.min(edge, s.z)); s.v *= 0.5;
    }
    pos.x = s.x; pos.z = s.z;
    if (window.WORLD_RESOLVE_POS) { window.WORLD_RESOLVE_POS(pos); s.x = pos.x; s.z = pos.z; }   // building walls too
    // hover: spring-damper to (surface + hover + bob); ballistic while airborne
    s.surface = surfaceAt(s.x, s.z);
    var bob = Math.sin(s.t * 2.1) * B.bobM * U * (1 - 0.6 * Math.min(1, Math.abs(s.v) / B.topMS));
    var rest = s.surface + B.hoverM * U + bob;
    var jump = !!inp.jump;
    if (jump && !s.jumpHeld && !s.air && s.y < rest + 0.15 * U) { s.vy = B.hopMS * U; s.air = true; s.airT = 0; s.flying = false; }
    s.jumpHeld = jump;
    if (s.bail > 0) s.bail = Math.max(0, s.bail - dt);
    s.climbing = false;
    if (s.air) {
      s.airT += dt;
      // FLY: hold Space -> climb on stamina; release (or run dry) -> glide; otherwise ballistic
      if (s.exhausted && s.stamina >= B.flyResume) s.exhausted = false;
      var kf = 1 - Math.exp(-B.flyAccel * dt);
      if (jump && s.airT > B.flyDelay && s.stamina > 0 && !s.exhausted) {
        s.flying = true; s.climbing = true;
        s.vy += (B.flyClimbMS * U - s.vy) * kf;
        s.stamina = Math.max(0, s.stamina - B.staminaDrain * dt);
        if (s.stamina <= 0) s.exhausted = true;
      } else if (s.flying && s.vy < -B.glideSinkMS * U) {
        s.vy += (-B.glideSinkMS * U - s.vy) * kf;          // glide: bleed a dive back to a gentle sink
      } else {
        var _apex = (!s.flying && Math.abs(s.vy) < 2.2 * U) ? 0.55 : 1;   // HANGTIME: soften gravity near the top of the arc (float, then swoosh down)
        s.vy -= 9.81 * B.gravityK * U * dt * (s.flying ? 0.35 : 1) * _apex;   // glide sinks gently, a hop is snappy
        if (s.flying && s.vy < -B.glideSinkMS * U) s.vy = -B.glideSinkMS * U;
      }
      s.y += s.vy * dt;
      var ceil = s.surface + B.flyMaxAltM * U;
      if (isFinite(opts.flyCeilingY) && opts.flyCeilingY < ceil) ceil = opts.flyCeilingY;
      if (s.y > ceil) { s.y = ceil; if (s.vy > 0) s.vy = 0; }
      var _cf = clearanceFloor();
      if (s.y < _cf) s.y = _cf;   // terrain rose under a glide: corners clear it too
      rest = Math.max(rest, _cf);   // touchdown is the floored rest (a pitched board lands on its low corner)
      // tricks: explicit fields win, else map WASD+Shift (see header)
      if (TR) {
        var sh = !!inp.boost;
        TIN.spinL = inp.spinL !== undefined ? !!inp.spinL : (!sh && !!inp.left);
        TIN.spinR = inp.spinR !== undefined ? !!inp.spinR : (!sh && !!inp.right);
        TIN.varialL = inp.varialL !== undefined ? !!inp.varialL : (sh && !!inp.left);
        TIN.varialR = inp.varialR !== undefined ? !!inp.varialR : (sh && !!inp.right);
        TIN.flipF = inp.flipF !== undefined ? !!inp.flipF : (sh && !!inp.fwd);
        TIN.flipB = inp.flipB !== undefined ? !!inp.flipB : (sh && !!inp.back);
        TIN.rollL = !!inp.rollL; TIN.rollR = !!inp.rollR;
        TIN.grab = inp.grab !== undefined ? !!inp.grab : (sh && !inp.left && !inp.right && !inp.fwd && !inp.back);
        TIN.grabKind = inp.grabKind || 'indy';
        TR.step(dt, TIN, true);
      }
      if (s.y <= rest && s.vy < 0) land();                 // spring catches the landing (soft compression)
    } else {
      if (TR) TR.step(dt, null, false);
      s.stamina = Math.min(1, s.stamina + B.staminaRegen * dt);
      // damp relative to the ground's vertical speed (feed-forward): follow rolling terrain at speed
      var K = B.springK, C = 2 * Math.sqrt(K) * B.damping;
      var gv = s.restPrevOk ? Math.max(-40 * U, Math.min(40 * U, (rest - s.restPrev) / Math.max(dt, 1e-4))) : 0;
      // RAMP LAUNCH (owner 2026-10-04): ground falls away at a lip -> fly off with the climb speed.
      if (s.gvPrev > 2.5 * U && gv < s.gvPrev - 6 * U && Math.abs(s.v) > 6) { s.air = true; s.airT = 0; s.flying = false; s.vy = s.gvPrev * 1.05; s.gvPrev = 0; }
      else s.gvPrev = gv;
      var _cf = clearanceFloor();   // corners clear rising ground, not just the centre
      rest = Math.max(rest, _cf);
      s.vy += (K * (rest - s.y) - C * (s.vy - gv)) * dt;
      s.y += s.vy * dt;
      if (s.y < _cf) { s.y = _cf; if (s.vy < 0) s.vy = 0; }   // hard floor: spring lag must not clip a corner
    }
    s.restPrev = rest; s.restPrevOk = !s.air;
    /* RAIL GRINDS + MANUALS (guarded: any error just disables the moves) */
    if (MV) { try {
      var mo = MV.step(dt, { x: s.x, y: s.y, z: s.z, psi: s.psi, v: s.v, air: s.air, vy: s.vy, inp: { manual: !!inp.manual, manualNose: !!inp.manualNose, jump: !!inp.jump }, U: U });
      s.manualK = mo.pose.manual; s.grindK = mo.pose.grind; s.slideYaw = mo.pose.slideYaw;
      if (mo.lock && mo.lock.entered && s.air) { land(); if (s.bail > 0) { MV.reset(); mo = { lock: null, events: [], pose: mo.pose }; s.grindK = 0; } }   /* a messy landing on the rail is a bail, not a grind */
      if (mo.lock) {
        // ENTRY SETTLE (2026-11-28 grind polish lane): the lock used to teleport x/z/y/psi in one frame (a high catch dropped the board ~0.9 m instantly). Keep the entry offset and ease it out instead — the rider's feet are placed from the board transform every frame, so they stay planted through the settle. Y eases down from above only: entering from below still snaps up so the board never clips through the rail.
        if (mo.lock.entered) { s._stX = s.x - mo.lock.x; s._stZ = s.z - mo.lock.z; s._stY = Math.max(0, s.y - mo.lock.y); s._stP = wrap(s.psi - mo.lock.psi); }
        s.x = mo.lock.x + s._stX; s.z = mo.lock.z + s._stZ; pos.x = s.x; pos.z = s.z; s.y = mo.lock.y + s._stY; s.vy = 0; s.air = false; s.airT = 0; s.psi = wrap(mo.lock.psi + s._stP); s.v = mo.lock.v; s.grinding = true;
        var _sk = Math.exp(-12 * dt), _sp = Math.exp(-9 * dt);   // psi settles at the moves slideYaw ease rate (9/s) so board world yaw stays continuous into a boardslide/crooked
        s._stX *= _sk; s._stZ *= _sk; s._stY *= _sk; s._stP *= _sp;
        if (mo.pop) { s.vy = TUNE.hopMS * U; s.air = true; s.grinding = false; s.jumpHeld = true; s._stX = s._stY = s._stZ = s._stP = 0; }
        else if (mo.lock.ended) { s.air = true; s.vy = 0; s.grinding = false; s._stX = s._stY = s._stZ = s._stP = 0; }
      } else s.grinding = false;
      if (mo.events.length && TR && TR.inject) mo.events.forEach(function (ev) { TR.inject(ev); });
    } catch (e) { MV = null; if (window.console) console.warn('[hoverboard] moves disabled:', e && e.message); } }
    /* WALL RIDES (guarded like the moves): lock along a wall face, bank into it, sparks off the contact edge */
    if (WR && !s.grinding) { try {
      var wo = WR.step(dt, { x: s.x, y: s.y, z: s.z, psi: s.psi, v: s.v, air: s.air, vy: s.vy, inp: { jump: !!inp.jump }, U: U });
      if (wo.lock) {
        // ENTRY SETTLE (2026-11-28 wallride lane): the lock used to teleport x/z/psi in one frame (~1 m + the approach angle).
        // Keep the entry offset and ease it out, mirroring the grind lock; the offset points away from the face, so the board
        // never clips it while settling. The pop turn eases the same way (offset kept, decayed in the air below).
        if (!s.wallriding) { s._wX = s.x - wo.lock.x; s._wZ = s.z - wo.lock.z; }
        s._wP = wrap(s.psi - wo.lock.psi);
        s.x = wo.lock.x + (s._wX || 0); s.z = wo.lock.z + (s._wZ || 0); pos.x = s.x; pos.z = s.z; s.y = wo.lock.y; s.vy = 0; s.air = false; s.airT = 0; s.psi = wrap(wo.lock.psi + s._wP); s.v = wo.lock.v; s.wallRoll = wo.lock.roll; s.wallriding = true;
        var _wk = Math.exp(-12 * dt), _wp = Math.exp(-9 * dt);
        s._wX = (s._wX || 0) * _wk; s._wZ = (s._wZ || 0) * _wk; s._wP *= _wp;
        if (wo.pop) { s.vy = TUNE.hopMS * U; s.air = true; s.wallriding = false; s.jumpHeld = true; s._wX = s._wZ = 0; }
        else if (wo.lock.ended) { s.air = true; s.vy = 0; s.wallriding = false; s._wX = s._wZ = 0; }
        if (fx && wo.spark) for (var sq = 0; sq < 4; sq++) fx.emit(wo.spark.x, wo.spark.y, wo.spark.z, (wo.spark.nx * 1.5 + (Math.random() - 0.5) * 2.4) * U, (0.6 + Math.random() * 2.2) * U, (wo.spark.nz * 1.5 + (Math.random() - 0.5) * 2.4) * U, sq ? 0xffa53a : 0xfff0b8, 0.25 + Math.random() * 0.35);
      } else { s.wallriding = false; if (s._wP) { var _wp2 = s._wP * Math.exp(-9 * dt); s.psi = wrap(s.psi + (_wp2 - s._wP)); s._wP = Math.abs(_wp2) < 1e-4 ? 0 : _wp2; } }   // pop turn / entry yaw offset finishes easing in the air
      if (wo.events.length && TR && TR.inject) wo.events.forEach(function (ev) { TR.inject(ev); });
    } catch (e) { WR = null; if (window.console) console.warn('[hoverboard] wall rides disabled:', e && e.message); } }
  }

  // touchdown: the trick core checks spin/flip/varial residuals + board tilt -> clean or BAIL
  function land() {
    var airT = s.airT || 0, wasFlying = s.flying;
    s.air = false; s.flying = false; s.airT = 0;
    var clean = true;
    if (TR) { var tilt = Math.max(Math.abs(s.pitch), Math.abs(s.roll)); if (!TR.land(tilt)) { clean = false; s.v *= TUNE.bailSpeedK; s.bail = TUNE.bailTime; if (s.vy > 0) s.vy = 0; } }
    // SWOOSH (owner 2026-10-04): a clean landing after real air rolls out FASTER — longer air = bigger kick, capped above boost speed
    if (clean && !wasFlying && airT > 0.45) { var dir = s.v >= 0 ? 1 : -1, kick = Math.min(TUNE.swooshMaxMS, TUNE.swooshMS * (airT - 0.3)); s.v = dir * Math.min(TUNE.boostMS * 1.2, Math.abs(s.v) + kick); s.swoosh = 0.6; }
    if (clean && airT > 0.25) { ringT = 0; landRing.position.set(s.x, surfaceAt(s.x, s.z) + 0.12 * U, s.z); landRing.visible = true; flash = Math.max(flash, 0.5); flashKind = 'land'; }   // clean touchdown feedback (2026-11-30); +0.12U clears dressing floor overlays
  }

  /* pose(dt) — VISUALS: board transform, glow, trail, rider stance. Call after the host has
   * placed playerAvatar for the frame (it overrides it while riding / fading). */
  function pose(dt, ctx) {
    ctx = ctx || {};
    var B = TUNE, k = 1 - Math.exp(-B.poseSmooth * (s.grinding ? 3 : 1) * dt);   // grind: pitch/roll settle fast so a board corner does not graze the rail top on entry (2026-11-28 grind lane)
    if (s.swoosh > 0) s.swoosh = Math.max(0, s.swoosh - dt);   // swoosh trail flash decays over 0.6 s
    if (board.visible) {
      if (!s.riding) {                                   // parked: idle hover where you left it
        s.surface = surfaceAt(s.x, s.z);
        s.y += (s.surface + B.hoverM * U * 0.6 + Math.sin(s.t * 1.6) * B.bobM * 1.6 * U - s.y) * k;
      }
      var sx = Math.sin(s.psi), cz = Math.cos(s.psi), hl = 0.4 * B.lengthM * U, hw = 0.2 * U;
      var pT = 0, rT = 0;
      if (!s.air) {
        var hf = surfaceAt(s.x + sx * hl, s.z + cz * hl), hb = surfaceAt(s.x - sx * hl, s.z - cz * hl);
        var hL = surfaceAt(s.x + cz * hw, s.z - sx * hw), hR = surfaceAt(s.x - cz * hw, s.z + sx * hw);
        pT = -Math.atan2(hf - hb, 2 * hl) * 0.8;
        rT = Math.atan2(hL - hR, 2 * hw) * 0.25;
      } else pT = -Math.atan2(s.vy, Math.max(Math.abs(s.v) * U, 1)) * 0.3;   // nose follows the arc a little
      var idle = s.riding ? Math.max(0, 1 - Math.abs(s.v) / 3) : 1;   // 1 when sitting still, 0 once rolling
      if (!s.air) { pT += Math.sin(s.t * 1.3) * 0.022 * idle; rT += Math.sin(s.t * 1.7 + 1.1) * 0.03 * idle; }   // mag-lev sway while hovering in place
      pT += (s.manualK || 0) * 0.22;   /* manual: nose up (nose manual: tail up) */
      var rmax = B.rollMaxDeg * Math.PI / 180;
      var carve = (s.riding && !s.grinding) ? Math.max(-rmax, Math.min(rmax, -Math.atan(s.v * s.yawRate / 9.81))) : 0;   // a locked board stays level on the rail: steering yawRate during the entry settle banked it to the 25 deg clamp and dipped a corner into the rail (2026-11-28 grind polish lane)
      s.pitch += (pT - s.pitch) * k;
      s.roll += ((s.wallriding ? (s.wallRoll || 0) : rT + carve) - s.roll) * Math.min(1, k * (s.wallriding ? 1.4 : s.air ? 2.2 : 1));   /* wall ride: bank into the face (1.4, not 2.5: the bank-in read as a ~16 deg/frame snap); airborne roll levels faster so a wallride exit touches down flat (2026-11-28 wallride lane) */
      var wob = s.bail > 0 ? Math.sin(s.t * 26) * 0.18 * (s.bail / TUNE.bailTime) : 0;   // bail wobble
      board.position.set(s.x, s.y, s.z);
      board.rotation.set(s.pitch, s.psi, s.roll + wob + (CB.active ? CB.counterRoll : 0), 'YXZ');   // hover combat: board counter-rolls against the swing so weight reads planted (feet follow the deck)
      if (TR) { var A = TR.angles; trick.rotation.set(A.flip, A.spin, A.roll || 0, 'YXZ'); inner.rotation.y = A.varial + (s.slideYaw || 0); }
      board.updateMatrixWorld(true);
      if (kit) {
        var tk = s.riding ? 0.25 + 0.6 * Math.min(1, Math.abs(s.v) / B.topMS) + (s.v > B.topMS ? 0.3 : 0) + (s.climbing ? 0.7 : 0) + (s.air ? 0.1 : 0) : 0.12;
        s.thrustK += (tk - s.thrustK) * Math.min(1, dt * 8);
        kit.userData.setThrust(s.thrustK, Math.sin(s.t * 37));
        if (fx && s.riding) fx.emitFromBoard(kit, dt, s.thrustK, U);
      }
      // thrust glow breathes with throttle/boost and flares on a hop
      var sp = Math.min(1, Math.abs(s.v) / B.boostMS);
      thrustMat.opacity = (s.riding ? 0.35 + 0.45 * sp : 0.22) + (s.air ? 0.15 : 0) + Math.sin(s.t * 9) * 0.04;
      if (glowLight) glowLight.intensity = 0.8 + 1.4 * sp;
      // LIGHTS: base colour drifts toward white-hot at boost speed; tricks flash their own colour and fade
      flash = Math.max(0, flash - dt * 2.2);
      var hot = s.riding ? Math.max(0, Math.min(1, (s.v - B.topMS) / Math.max(1, B.boostMS - B.topMS))) : 0;
      tmpC.copy(baseC).lerp(flashC.set(0xbff8ff), hot * 0.7).lerp(flashC.set(FLASH_COL[flashKind] || 0xffffff), Math.min(1, flash));
      thrustMat.color.copy(tmpC); poolMat.color.copy(tmpC);
      trailC.copy(tmpC);   // league pass: the trail runs hot at boost and flashes with tricks, like the glow
      thrustMat.opacity += flash * 0.35;
      // boost cone: grows + brightens with boost heat, flickers like the kit flames
      boostCone.visible = s.riding && hot > 0.04;
      if (boostCone.visible) { var bcK = hot * (1 + 0.14 * Math.sin(s.t * 37)); boostCone.scale.set(0.6 + 0.7 * hot, 1, Math.max(0.05, bcK * 1.6)); boostMat.opacity = 0.5 * hot; boostMat.color.copy(tmpC); }
      // ground pool follows the surface under the board; fades with height, breathes at idle
      var hAbove = Math.max(0, s.y - surfaceAt(s.x, s.z)), hM = hAbove / U;
      pool.visible = hM < 6;
      if (pool.visible) {
        pool.position.set(s.x, surfaceAt(s.x, s.z) + 0.03 * U, s.z);
        var idleK = s.riding ? 0 : 1, breathe = 0.5 + 0.5 * Math.sin(s.t * 2.4);
        pool.scale.setScalar((0.9 + hM * 0.5 + 0.12 * breathe * (idleK || 0.4)) * (1 + flash * 0.5));
        poolMat.opacity = Math.min(0.55, (0.38 + 0.12 * breathe + flash * 0.3) / (1 + hM * 1.4));
      }
      updateTrail(sx, cz);
      // CARVE SPRAY (2026-11-30): energy spray off the downhill edge on a hard carve —
      // pooled FX particles, presentation only.
      if (fx && s.riding && !s.air && Math.abs(s.roll) > 0.28 && Math.abs(s.v) > 6) {
        sprayAcc += dt * 46;
        var edgeS = s.roll > 0 ? 1 : -1;
        while (sprayAcc >= 1) { sprayAcc -= 1;
          fx.emit(s.x + cz * edgeS * 0.3 * U, surfaceAt(s.x, s.z) + 0.08 * U, s.z - sx * edgeS * 0.3 * U,
            cz * edgeS * (1.2 + Math.random()) * U, (0.8 + Math.random() * 1.4) * U, -sx * edgeS * (1.2 + Math.random()) * U,
            tmpC.getHex(), 0.28 + Math.random() * 0.2); }
      } else sprayAcc = 0;
      // STRIKE ARC: flashes through the swing window, sweeping with the weapon side
      strikeArc.visible = CB.active && CB.swing > 0.3;
      if (strikeArc.visible) {
        var arcS = CB.side === 'L' ? 1 : -1;
        strikeArc.position.set(s.x, s.y + 0.95 * U, s.z);
        strikeArc.rotation.set(0.45, s.psi - arcS * (0.9 - CB.thru * 1.3), 0.5);
        strikeArc.scale.setScalar(0.9 + 0.5 * CB.swing);
        arcMat.opacity = Math.min(1, 1.15 * CB.thru);
        arcMat.color.copy(tmpC).lerp(flashC.set(0xffe9a8), 0.8);
      }
      if (ringT < 0.55) { ringT += dt; var rk = ringT / 0.55; landRing.scale.setScalar((0.9 + rk * 4.2) * U); ringMat.opacity = 0.95 * Math.pow(1 - rk, 1.2); ringInner.rotation.z = rk * 1.4; ringSpokes.rotation.y = -rk * 0.9; if (ringT >= 0.55) landRing.visible = false; }   // landing ring bloom + fade, inner ring counter-rotates
    } else pool.visible = false;
    if (fx) fx.update(dt);
    // rider
    s.w = Math.max(0, Math.min(1, s.w + (s.riding ? dt : -dt) / B.mountTime));
    var av = s.avatar;
    if (!av) return;
    if (s.w <= 0) { if (!s.restored && RP && RP.rig()) RP.restore(); s.restored = true; return; }
    s.restored = false;
    var e = ease(s.w), rig = RP ? RP.bind(av) : null;
    // SURF STANCE (regular foot): body faces the board's RIGHT side, so the rider's left
    // (+X local) points at the nose. Rider yaw = board yaw − 90°, then the board's pitch/roll.
    trick.getWorldQuaternion(_trQ);                         // board + spin/flip (varial excluded: feet stay)
    if (s.slideYaw) _trQ.multiply(_yq.setFromAxisAngle(_Y, s.slideYaw));   // boardslide: rider + feet turn WITH the sideways board, else the ankles sit past the deck edge (2026-11-28 grind lane)
    _yq.setFromAxisAngle(_Y, -Math.PI / 2);
    _riderQ.copy(_trQ).multiply(_yq);
    _up.set(0, 1, 0).applyQuaternion(_trQ);
    var grabW = TR ? TR.angles.grab : 0;
    var tuck = TR && TR.state.air ? Math.min(1, (Math.abs(TR.angles.flip) + Math.abs(TR.angles.roll || 0)) / 1.2) : 0;   // knees pulled in mid-flip/roll
    if (s.air && !MOVE.prevAir) MOVE.popT = 0.32; if (!s.air && MOVE.prevAir) MOVE.landT = 0.3; MOVE.prevAir = s.air;
    MOVE.popT = Math.max(0, MOVE.popT - dt); MOVE.landT = Math.max(0, MOVE.landT - dt); if (ACT.t > 0) { ACT.t = Math.max(0, ACT.t - dt); if (ACT.t <= 0) ACT.kind = null; }
    var popP = MOVE.popT > 0 ? 1 - MOVE.popT / 0.32 : 1, popK = popP < 0.3 ? Math.sin(popP / 0.3 * Math.PI) : 0, popTuck = MOVE.popT > 0 && popP >= 0.3 ? Math.sin((popP - 0.3) / 0.7 * Math.PI) : 0,   /* ollie: snap tall, then knees tuck */ landK = MOVE.landT > 0 ? MOVE.landT / 0.3 : 0;
    var boostK = s.riding && !s.air ? Math.max(0, Math.min(1, (s.v - B.topMS) / Math.max(1, B.boostMS - B.topMS) * 1.6)) : 0;
    var ramK = ACT.kind === 'ram' ? Math.sin((1 - ACT.t / ACT.dur) * Math.PI) : 0;
    var hipH = rig ? rig.hipH : 3.6, standH = rig && rig.hasBones ? (B.crouchM + 0.25 * grabW + 0.16 * tuck + 0.12 * (s.grindK || 0) + (s.wallriding ? 0.26 : 0) - 0.14 * popK + 0.42 * popTuck + 0.22 * landK + 0.3 * boostK + 0.28 * ramK) * U : 0;   /* wall ride: deeper crouch into the face (2026-11-28 wallride lane) */
    _tp.set(0, deckTop - PIV, 0); trick.localToWorld(_tp);  // deck centre (world)
    _tp.addScaledVector(_up, -standH);                      // root drops → IK bends the knees
    _standP.copy(av.position); _standQ.copy(av.quaternion);
    av.position.lerpVectors(_standP, _tp, e);
    av.quaternion.slerpQuaternions(_standQ, _riderQ, e);
    if (ctx.showRider !== undefined) av.visible = !!ctx.showRider;
    av.updateMatrixWorld(true);
    if (!RP || !rig || !rig.hasBones) return;
    _fw.set(0, 0, 1).applyQuaternion(_trQ);                // board nose
    _rf.set(0, 0, 1).applyQuaternion(_riderQ);             // rider's chest direction (board's right)
    _rl.set(1, 0, 0).applyQuaternion(_riderQ);             // rider's left (= board nose)
    // feet on the deck, spread along the board: rider-left foot at the nose
    var half = B.stanceM * 0.5 * U;
    _tp.set(0, deckTop - PIV, 0); trick.localToWorld(_tp);
    // ankle sits a FULL ankle-height above the deck (was 0.8x = soles sunk ~2 cm) and the sole is laid flat
    // on the deck plane, toes toward the rider's chest side (2026-11-28 hoverboard lane).
    T.footL.copy(_tp).addScaledVector(_fw, half).addScaledVector(_up, rig.footHL || rig.footH);
    T.footR.copy(_tp).addScaledVector(_fw, -half).addScaledVector(_up, rig.footHR || rig.footH);
    T.footDirL = _rf; T.footDirR = _rf; T.footUp = _up;
    T.kneePoleL.copy(_rf).addScaledVector(_rl, 0.4).addScaledVector(_up, 0.1);
    T.kneePoleR.copy(_rf).addScaledVector(_rl, -0.4).addScaledVector(_up, 0.1);
    // torso: slight athletic hunch toward the toes + lean with the carve
    T.spineDir.copy(_up).multiplyScalar(0.94 - 0.2 * tuck).addScaledVector(_rf, 0.26 + 0.4 * tuck).addScaledVector(_fw, -0.32 * (s.manualK || 0)).normalize();   // manual: lean back, nose manual: lean forward
    if (s.wallriding) T.spineDir.lerp(_av1.set(0, 1, 0), 0.85).normalize();   // wall ride: torso stays mostly upright against gravity instead of lying perpendicular to the 70 deg bank (2026-11-28 wallride lane)
    // head: look where the board goes, not where the chest points
    T.neckDir.copy(_up).multiplyScalar(0.85).addScaledVector(_fw, 0.5).normalize();
    if (s.wallriding) T.neckDir.lerp(_av1.set(0, 1, 0), 0.7).normalize();   // wall ride: head levels with the torso blend (without it the head stayed banked on one travel direction)
    // arms out for balance, along the board axis, slightly down; forearms relax forward
    T.armDirL.copy(_rl).multiplyScalar(0.85).addScaledVector(_up, -0.42).addScaledVector(_rf, 0.18);
    T.armDirR.copy(_rl).multiplyScalar(-0.85).addScaledVector(_up, -0.42).addScaledVector(_rf, 0.18);
    T.foreDirL.copy(_rl).multiplyScalar(0.75).addScaledVector(_up, -0.2).addScaledVector(_rf, 0.4);
    T.foreDirR.copy(_rl).multiplyScalar(-0.75).addScaledVector(_up, -0.2).addScaledVector(_rf, 0.4);
    // MOVES: boost tuck (lean to the nose, arms swept back) · ram (shoulder charge) · pop (arms rise)
    if (boostK > 0 || ramK > 0) {
      var lk = Math.max(boostK * 0.6, ramK);
      T.spineDir.addScaledVector(_fw, 1.1 * lk).addScaledVector(_rf, 0.45 * lk).addScaledVector(_up, -0.25 * lk).normalize();
      T.neckDir.copy(_up).multiplyScalar(0.7).addScaledVector(_fw, 0.9).normalize();
      T.armDirL.lerp(_av1.copy(_rl).multiplyScalar(-0.3).addScaledVector(_up, -0.8).addScaledVector(_rf, 0.2), boostK * 0.8);
      T.armDirR.lerp(_av1.copy(_rl).multiplyScalar(-0.75).addScaledVector(_up, -0.55).addScaledVector(_rf, -0.1), Math.max(boostK * 0.8, ramK));
      if (ramK > 0) { T.armDirL.lerp(_av1.copy(_rl).multiplyScalar(0.4).addScaledVector(_up, -0.6).addScaledVector(_rf, 0.55), ramK); T.foreDirL.lerp(_av1.copy(_up).multiplyScalar(0.6).addScaledVector(_rf, 0.6), ramK); }
    }
    if (popK > 0) { T.armDirL.addScaledVector(_up, 0.7 * popK); T.armDirR.addScaledVector(_up, 0.7 * popK); }
    if (popTuck > 0) { T.spineDir.addScaledVector(_rf, 0.35 * popTuck).normalize(); T.armDirL.addScaledVector(_up, 0.35 * popTuck); T.armDirR.addScaledVector(_up, 0.35 * popTuck); }
    // GRAB: trailing hand reaches down to the toe-side rail (two-bone IK), knees deeper
    if (grabW > 0.5) {
      _handR.copy(_tp).addScaledVector(_rf, 0.18 * U).addScaledVector(_fw, -0.12 * U).addScaledVector(_up, 0.05 * U);
      _elbR.copy(_rl).multiplyScalar(-0.6).addScaledVector(_up, 0.3).addScaledVector(_rf, 0.5);
      T.handR = _handR; T.elbowPoleR = _elbR;
    } else { T.handR = null; T.elbowPoleR = null; }
    T.handL = null; T.elbowPoleL = null;
    // WALL RIDE: the hand on the wall side drags along the face (sparks come off the board edge)
    if (s.wallriding && grabW <= 0.5) {
      _bx.set(1, 0, 0).applyQuaternion(_trQ); var side = (s.wallRoll || 0) > 0 ? -1 : 1, toe = _bx.dot(_rf) * side > 0;
      var H = toe ? _handR : _handL, E = toe ? _elbR : _elbL;
      // target ON the face: the old board-frame offset cancelled itself (the _up term points away from the wall at a 70 deg bank,
      // leaving the hand ~1.5 m off the face). Aim horizontally at the face instead: -_up's horizontal component points at it.
      _av1.set(-_up.x, 0, -_up.z); if (_av1.lengthSq() < 1e-6) _av1.copy(_bx).multiplyScalar(side); _av1.normalize();
      H.copy(_tp).addScaledVector(_av1, 0.62 * U).addScaledVector(_fw, -0.2 * U); H.y += 0.45 * U;   // 0.62 m toward the face at shoulder height, so the arm extends at the face instead of down at the deck
      E.copy(_up).multiplyScalar(0.6).addScaledVector(_bx, -side * 0.3);
      if (toe) { T.handR = H; T.elbowPoleR = E; } else { T.handL = H; T.elbowPoleL = E; }
    }
    // ACTIONS (league / combat)
    var ak = ACT.kind, ap = ACT.dur > 0 ? 1 - ACT.t / ACT.dur : 0;
    if (ACT.carry || ak === 'carry') {          // energy ball held in front of the nose: both palms open toward it
      T.armDirL.copy(_rl).multiplyScalar(0.9).addScaledVector(_up, 0.1).addScaledVector(_rf, 0.35); T.foreDirL.copy(_rl).multiplyScalar(0.8).addScaledVector(_up, 0.25).addScaledVector(_rf, 0.2);
      T.armDirR.copy(_rl).multiplyScalar(0.55).addScaledVector(_up, 0.05).addScaledVector(_rf, 0.75); T.foreDirR.copy(_rl).multiplyScalar(0.85).addScaledVector(_up, 0.25);
      T.spineDir.addScaledVector(_rl, 0.12).normalize(); T.neckDir.copy(_up).multiplyScalar(0.8).addScaledVector(_fw, 0.6).normalize();
    }
    if (ak === 'shoot') {                       // throw: trailing arm winds back then whips through toward the nose, chest twists with it
      var wind = ap < 0.3 ? ap / 0.3 : 1 - (ap - 0.3) / 0.7, thru = ap < 0.3 ? 0 : Math.min(1, (ap - 0.3) / 0.35);
      T.armDirR.copy(_rl).multiplyScalar(-0.9 * wind + 0.95 * thru).addScaledVector(_up, 0.45 * wind + 0.15 * thru).addScaledVector(_rf, 0.2 + 0.3 * thru);
      T.foreDirR.copy(T.armDirR).addScaledVector(_up, 0.25 * wind);
      T.spineDir.addScaledVector(_rl, 0.3 * thru - 0.2 * wind).normalize();
      T.armDirL.copy(_rl).multiplyScalar(0.6 - 0.5 * thru).addScaledVector(_up, -0.3).addScaledVector(_rf, 0.4);
    }
    if (ak === 'bolt') {                        // energy bolt: lead arm punches straight at the nose, palm out
      var pk = Math.min(1, ap / 0.25) * (ap > 0.7 ? (1 - ap) / 0.3 : 1);
      T.armDirL.lerp(_av1.copy(_rl).addScaledVector(_up, 0.12), pk); T.foreDirL.lerp(_av1.copy(_rl).addScaledVector(_up, 0.15), pk);
      T.armDirR.lerp(_av1.copy(_rl).multiplyScalar(-0.7).addScaledVector(_up, -0.2).addScaledVector(_rf, -0.2), pk);
      T.spineDir.addScaledVector(_rl, 0.2 * pk).normalize(); T.neckDir.copy(_up).multiplyScalar(0.75).addScaledVector(_fw, 0.65).normalize();
    }
    if (ak === 'stun' || s.bail > 0) {          // flinch / bail: head snaps back, arms flail up and out
      var fk = ak === 'stun' ? Math.min(1, ACT.t / Math.max(0.01, ACT.dur) * 1.5) : Math.min(1, s.bail / TUNE.bailTime), ws = Math.sin(s.t * 22);
      T.armDirL.lerp(_av1.copy(_rl).multiplyScalar(0.5).addScaledVector(_up, 0.75 + 0.2 * ws).addScaledVector(_rf, -0.2), fk);
      T.armDirR.lerp(_av1.copy(_rl).multiplyScalar(-0.5).addScaledVector(_up, 0.75 - 0.2 * ws).addScaledVector(_rf, -0.2), fk);
      T.spineDir.addScaledVector(_rf, -0.35 * fk).normalize(); T.neckDir.copy(_up).addScaledVector(_rf, -0.5 * fk).normalize();
    }
    // HOVER COMBAT (2026-11-30): weapon arm coils back on windup, whips across the nose on
    // strike; spine twists with it; shield arm raises on block. Feet/knee targets untouched.
    if (CB.active || CB.block > 0) {
      var wSide = CB.side === 'L' ? 1 : -1;   // weapon arm is on the rider's right (-_rl) unless profile says left
      var WArm = CB.side === 'L' ? T.armDirL : T.armDirR, WFore = CB.side === 'L' ? T.foreDirL : T.foreDirR;
      var SArm = CB.side === 'L' ? T.armDirR : T.armDirL, SFore = CB.side === 'L' ? T.foreDirR : T.foreDirL;
      if (CB.active) {
        var drop = CB.airborne ? -0.35 * CB.thru : 0;   // aerial strike drives downward
        // coil: weapon arm pulls back + up; thru: whips forward across the chest toward the nose
        _av1.copy(_rl).multiplyScalar(wSide * (0.55 + 0.5 * CB.coil) - wSide * 1.5 * CB.thru)
          .addScaledVector(_up, 0.25 * CB.coil + drop).addScaledVector(_rf, 0.25 + 0.45 * CB.thru).normalize();
        WArm.lerp(_av1, Math.min(1, CB.swing + CB.coil * 0.5));
        _av1.copy(_rl).multiplyScalar(wSide * 0.3 - wSide * 1.1 * CB.thru)
          .addScaledVector(_up, 0.35 * CB.coil + drop).addScaledVector(_rf, 0.5 + 0.4 * CB.thru).normalize();
        WFore.lerp(_av1, Math.min(1, CB.swing + CB.coil * 0.5));
        // off arm counter-balances (sweeps opposite the swing)
        _av1.copy(_rl).multiplyScalar(-wSide * (0.7 + 0.3 * CB.thru)).addScaledVector(_up, -0.35).addScaledVector(_rf, 0.1).normalize();
        SArm.lerp(_av1, CB.swing * 0.8);
        // spine twist + slight nose lean on the strike; head stays on the travel line
        T.spineDir.addScaledVector(_rl, CB.twist * 0.35).addScaledVector(_fw, 0.3 * CB.thru).normalize();
        T.neckDir.copy(_up).multiplyScalar(0.8).addScaledVector(_fw, 0.6).normalize();
      }
      if (CB.block > 0) {   // shield arm raises across the chest, spine braces
        _av1.copy(_rl).multiplyScalar(-wSide * 0.15).addScaledVector(_up, 0.45).addScaledVector(_rf, 0.85).normalize();
        SArm.lerp(_av1, CB.block);
        _av1.copy(_rl).multiplyScalar(-wSide * 0.25).addScaledVector(_up, 0.85).addScaledVector(_rf, 0.45).normalize();
        SFore.lerp(_av1, CB.block);
        T.spineDir.addScaledVector(_rf, -0.12 * CB.block).normalize();
      }
    }
    RP.apply(e, T);
  }

  // push a new tail sample, age the rest; hidden when slow/parked so it never smears idle
  var _tail = new V3(), _side = new V3();
  function updateTrail(sx, cz) {
    var moving = s.riding && Math.abs(s.v) > 3;
    if (!moving) {
      if (trailCount > 0) trailCount = Math.max(0, trailCount - 2);   // fade out over a few frames
      if (!trailCount) { trail.visible = false; trailHalo.visible = false; return; }
    } else {
      _tail.set(0, 0.04 * U, -0.5 * TUNE.lengthM * U); inner.localToWorld(_tail);
      _side.set(cz, 0, -sx).multiplyScalar(TUNE.trailWidthM * 0.5 * U);   // board-left, horizontal
      tPos.copyWithin(6, 0, (NT - 1) * 6);                 // shift history back one sample
      tPos[0] = _tail.x + _side.x; tPos[1] = _tail.y; tPos[2] = _tail.z + _side.z;
      tPos[3] = _tail.x - _side.x; tPos[4] = _tail.y; tPos[5] = _tail.z - _side.z;
      if (trailCount < NT) {                               // first frames: collapse unused samples onto the head
        for (var j = trailCount + 1; j < NT; j++) for (var q = 0; q < 6; q++) tPos[j * 6 + q] = tPos[q];
      }
      trailCount = Math.min(NT, trailCount + 1);
    }
    var sp = Math.min(1, Math.abs(s.v) / TUNE.boostMS);
    for (var i = 0; i < NT; i++) {
      var f = i < trailCount ? Math.pow(1 - i / NT, 1.6) * TUNE.trailIntensity * (0.5 + 0.5 * sp) * (1 + 2.2 * Math.max(0, s.swoosh || 0)) : 0;
      for (var side = 0; side < 2; side++) {
        var o = (i * 2 + side) * 3;
        tCol[o] = trailC.r * f; tCol[o + 1] = trailC.g * f; tCol[o + 2] = trailC.b * f;
      }
    }
    tGeo.attributes.position.needsUpdate = true;
    tGeo.attributes.color.needsUpdate = true;
    trail.visible = true;
    // halo ribbon: same centreline, 3x the width, a third of the brightness, head whitened
    for (var hi = 0; hi < NT; hi++) {
      var ho = hi * 6, cxp = (tPos[ho] + tPos[ho + 3]) / 2, cyp = tPos[ho + 1], czp = (tPos[ho + 2] + tPos[ho + 5]) / 2;
      var svx = (tPos[ho] - tPos[ho + 3]) * 1.5, svz = (tPos[ho + 2] - tPos[ho + 5]) * 1.5;
      hPos[ho] = cxp + svx; hPos[ho + 1] = cyp; hPos[ho + 2] = czp + svz;
      hPos[ho + 3] = cxp - svx; hPos[ho + 4] = cyp; hPos[ho + 5] = czp - svz;
      var hf = hi < trailCount ? Math.pow(1 - hi / NT, 1.3) * TUNE.trailIntensity * 0.34 * (0.5 + 0.5 * sp) * (1 + 2.2 * Math.max(0, s.swoosh || 0)) : 0;
      var hw = Math.max(0, 1 - hi / 6) * 0.4;   // white-hot head, league trail read
      for (var hs = 0; hs < 2; hs++) {
        var o2 = (hi * 2 + hs) * 3;
        hCol[o2] = (trailC.r + (1 - trailC.r) * hw) * hf; hCol[o2 + 1] = (trailC.g + (1 - trailC.g) * hw) * hf; hCol[o2 + 2] = (trailC.b + (1 - trailC.b) * hw) * hf;
      }
    }
    hGeo.attributes.position.needsUpdate = true;
    hGeo.attributes.color.needsUpdate = true;
    trailHalo.visible = true;
  }

  return {
    board: board,
    tune: TUNE,
    mount: mount,
    dismount: dismount,
    hide: function () { if (!s.riding) board.visible = false; },   // 2026-10-11: race karts hide the parked board (owner: a board she can't ride shows up in race mode)
    toggle: function (avatar, o) { if (s.riding) dismount(); else mount(avatar, o); return s.riding; },
    isRiding: function () { return s.riding; },
    isActive: function () { return s.riding || s.w > 0; },          // still fading the rider off
    speedMS: function () { return s.v; },
    setAction: function (kind, dur) { if (kind === 'carry-on') { ACT.carry = true; return; } if (kind === 'carry-off') { ACT.carry = false; return; } ACT.kind = kind; ACT.dur = ACT.t = dur || ({ shoot: 0.55, bolt: 0.45, ram: 0.5, stun: 0.7 }[kind] || 0.5); },
    setCombatPose: function (p) { if (!p) { CB.active = false; CB.block = 0; return; } CB.active = !!p.active; CB.swing = p.swing || 0; CB.coil = p.coil || 0; CB.thru = p.thru || 0; CB.twist = p.twist || 0; CB.counterRoll = p.counterRoll || 0; CB.block = p.block || 0; CB.side = p.side === 'L' ? 'L' : 'R'; CB.airborne = !!p.airborne; CB.move = p.move || null; },   // hover combat pose spec (world-hover-combat.js); feet targets untouched
    combatPose: function () { return CB; },
    action: function () { return { kind: ACT.kind, t: ACT.t, carry: ACT.carry, pop: MOVE.popT, land: MOVE.landT }; },
    setModifier: function (o) { o = o || {}; if (o.mul != null) { MOD.mul = o.mul; MOD.t = o.dur || 1; } if (o.stun != null) MOD.stun = o.stun; if (o.noise != null) { MOD.noise = o.noise; MOD.nt = o.noiseDur || 2; } if (o.turn != null) { MOD.turn = o.turn; MOD.tt = o.turnDur || 0.15; } },   // race power-ups / attacks / drift steering
    modifier: function () { return MOD; },
    heading: function () { return s.psi; },
    velocity: function () { return { x: Math.sin(s.psi) * s.v * U, z: Math.cos(s.psi) * s.v * U }; },
    rideBaseY: function () { return s.y + deckTop - (TUNE.crouchM * U); },   // camera/eye base while riding
    // -- 2026-09-28: styles, fly, tricks --
    setStyle: function (id, palette) { if (!KIT) return null; useKit = true; thrust.visible = false; return setStyle(id, palette); },
    setPalette: function (p) { if (kit) kit.userData.setPalette(p); },
    style: function () { return styleId; },
    kit: function () { return kit; },
    moves: MV, wallride: WR, trickNode: trick,
    fx: fx,
    tricks: TR,
    onTrick: function (fn) { return TR ? TR.onTrick(fn) : function () {}; },
    stamina: function () { return s.stamina; },
    isFlying: function () { return s.flying; },
    isAirborne: function () { return s.air; },
    isBailing: function () { return s.bail > 0; },
    altitudeM: function () { return (s.y - s.surface) / U; },
    state: function () { return s; },
    step: step,
    pose: pose,
    update: function (dt, input, camYaw, ctx) { step(dt, input, camYaw); pose(dt, ctx); },
    dispose: function () {
      scene.remove(board); scene.remove(trail); scene.remove(trailHalo); scene.remove(pool); scene.remove(landRing); scene.remove(strikeArc);
      if (kit) kit.userData.dispose();
      if (fx) fx.dispose();
      disposables.forEach(function (d) { if (d.dispose) d.dispose(); });
      if (RP) RP.restore();
    },
  };
};
                                                                                           