/* world-realm-fx.js — realm render polish (2026-12). ES module, loaded after the world is playable.
 *
 *   installRealmFx({ THREE, scene, camera, renderer, composer, mobile, U, getSky, getCanon, getTerrain, getPlayer, search })
 *
 *   1. IMAGE-BASED LIGHT  CC0 HDRIs (assets/realm-fx/env-day-1k.hdr, env-night-1k.hdr) -> PMREM, swapped with the
 *                         sky's day/night, replacing the neutral studio environment. Desktop, OPT-IN ?fx_env=1
 *   2. ANTI-ALIASING      the bloom composer renders into non-MSAA targets; desktop 4x MSAA targets. OPT-IN ?fx_aa=1 (cost ~20% fps in tests)
 *   3. FACADES            canon buildings get floor/bay structure in the shader: glazed windows (low roughness,
 *                         darker glass by day, warm/cool lit windows at night), floor trim lines, and large-scale
 *                         weathering from a FastNoiseLite noise texture + a CC0 concrete detail map. No new
 *                         geometry, no extra draw calls. Windows only above one storey (height above terrain is
 *                         baked per vertex in idle slices).                                         OPT-IN ?fx_facade=1
 *   4. PHYSICS CRATES     a small stack of CC0 crates (the only CC0 model added: fills a gap, 0.2 MB) near spawn that you can shove around; Jolt Physics (WASM)
 *                         is only fetched when you walk within 45 m of them. Desktop only.          OPT-IN ?fx_physics=1
 * ?fx=0 skips the whole module (checked by the caller). */
const has = (q, k) => new RegExp('[?&]' + k + '=0\\b').test(q);

export function installRealmFx(o) {
  const q = o.search != null ? o.search : location.search;
  const out = {};
  try { if (!o.mobile && /[?&]fx_aa=1\b/.test(q)) out.aa = enableMsaa(o); } catch (e) { console.warn('[realm-fx] aa', e && e.message); }
  // opt-in: the HDRIs re-light every PBR surface, which shifts the realm's established look (keep the art direction)
  if (!o.mobile && /[?&]fx_env=1\b/.test(q)) envSwap(o).then(r => { out.env = r; }).catch(e => console.warn('[realm-fx] env', e && e.message));
  if (/[?&]fx_facade=1\b/.test(q)) facades(o).then(r => { out.facade = r; }).catch(e => console.warn('[realm-fx] facade', e && e.message));
  if (!o.mobile && /[?&]fx_physics=1\b/.test(q)) out.physics = physicsCrates(o);
  window.__realmFx = out;
  return out;
}

/* ── 2. MSAA on the composer's targets ───────────────────────────────────────────────────── */
function enableMsaa({ renderer, composer }) {
  if (!composer || !renderer.capabilities.isWebGL2) return false;
  const n = Math.min(4, renderer.capabilities.maxSamples || 0);
  if (n < 2) return false;
  [composer.renderTarget1, composer.renderTarget2].forEach(t => { if (t) { t.samples = n; t.dispose(); } });
  return n;
}

/* ── 1. day/night HDRI environment ──────────────────────────────────────────────────────── */
async function envSwap({ THREE, scene, renderer, getSky }) {
  const { HDRLoader } = await import('three/addons/loaders/HDRLoader.js');
  const pm = new THREE.PMREMGenerator(renderer);
  const load = url => new Promise((res, rej) => new HDRLoader().setDataType(THREE.HalfFloatType).load(url, t => { t.mapping = THREE.EquirectangularReflectionMapping; const e = pm.fromEquirectangular(t).texture; t.dispose(); res(e); }, undefined, rej));
  const [day, night] = await Promise.all([load('/assets/realm-fx/env-day-1k.hdr'), load('/assets/realm-fx/env-night-1k.hdr')]);
  pm.dispose();
  const prev = scene.environment;
  let cur = null;
  const apply = () => {
    const sky = getSky && getSky();
    const isNight = sky && sky.isNight ? !!sky.isNight() : false;
    const want = isNight ? night : day;
    if (want !== cur) { cur = want; scene.environment = want; if ('environmentIntensity' in scene) scene.environmentIntensity = isNight ? 0.55 : 0.8; }
  };
  apply();
  setInterval(apply, 2000);
  return { day: true, night: true, replaced: !!prev };
}

/* ── 3. facades ─────────────────────────────────────────────────────────────────────────── */
const FACADE_MESH = /^(ACADEMY_HALL|BLD_|CULTURE_LANE|FORGE_HALL|EMB_Terrace_Towers|PERCH_SPIRE)/;

async function noiseTexture(THREE) {
  const { default: FastNoiseLite } = await import('/vendor/fastnoise-lite-1.1.1/FastNoiseLite.js');
  const N = 256, d = new Uint8Array(N * N * 4);
  const a = new FastNoiseLite(1337); a.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2); a.SetFractalType(FastNoiseLite.FractalType.FBm); a.SetFractalOctaves(4); a.SetFrequency(0.02);
  const b = new FastNoiseLite(7); b.SetNoiseType(FastNoiseLite.NoiseType.Cellular); b.SetFrequency(0.05);
  // tileable: sample a torus in 4-D-ish by blending the four wrapped corners
  const s = (n, x, y) => { const fx = x / N, fy = y / N; return n.GetNoise(x, y) * (1 - fx) * (1 - fy) + n.GetNoise(x - N, y) * fx * (1 - fy) + n.GetNoise(x, y - N) * (1 - fx) * fy + n.GetNoise(x - N, y - N) * fx * fy; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = (s(a, x, y) * 0.5 + 0.5) * 255; d[i + 1] = (s(b, x, y) * 0.5 + 0.5) * 255; d[i + 2] = ((x * 73856093 ^ y * 19349663) >>> 0) % 255; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

async function facades({ THREE, renderer, getCanon, getTerrain, getSky, U }) {
  const canon = await waitFor(() => getCanon && getCanon() && getCanon().group, 120000);
  if (!canon) return { meshes: 0 };
  const T = getTerrain && getTerrain();
  const [noise, detail] = await Promise.all([noiseTexture(THREE), new Promise(res => new THREE.TextureLoader().load('/assets/realm-fx/facade-detail-512.webp', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); res(t); }, undefined, () => res(null)))]);
  const uni = { uFxNight: { value: 0 }, uFxNoise: { value: noise }, uFxDetail: { value: detail || noise }, uFxFloor: { value: 3.6 * U }, uFxBay: { value: 3.2 * U }, uFxGlow: { value: 1.6 } };
  const meshes = [];
  canon.traverse(m => { if (m.isMesh && FACADE_MESH.test(m.name || '') && m.material) meshes.push(m); });
  const done = new Set();
  for (const m of meshes) {
    await bakeHeightAboveGround(THREE, m, T);
    (Array.isArray(m.material) ? m.material : [m.material]).forEach(mat => { if (!done.has(mat)) { done.add(mat); patchFacade(mat, uni); } });
  }
  const sky = () => getSky && getSky();
  setInterval(() => { const s = sky(); const want = s && s.isNight ? (s.isNight() ? 1 : 0) : 0; uni.uFxNight.value += (want - uni.uFxNight.value) * 0.25; }, 250);
  return { meshes: meshes.length, materials: done.size };
}

// per-vertex height above the terrain (world units) -> attribute aFxHag; done in ~50k-vertex idle slices
async function bakeHeightAboveGround(THREE, mesh, T) {
  const g = mesh.geometry, p = g.attributes.position;
  if (!p || g.attributes.aFxHag) return;
  const out = new Float32Array(p.count), v = new THREE.Vector3();
  mesh.updateMatrixWorld(true);
  const hAt = T && T.heightAt ? (x, z) => T.heightAt(x, z) : () => 0;
  for (let i0 = 0; i0 < p.count; i0 += 50000) {
    const i1 = Math.min(p.count, i0 + 50000);
    for (let i = i0; i < i1; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); const h = hAt(v.x, v.z); out[i] = v.y - (isFinite(h) ? h : 0); }
    await new Promise(r => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 200 }) : setTimeout(r, 0)));
  }
  g.setAttribute('aFxHag', new THREE.BufferAttribute(out, 1));
}

function patchFacade(mat, uni) {
  if (!mat.isMeshStandardMaterial) return;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFxHag;\nvarying vec3 vFxW;\nvarying vec3 vFxN;\nvarying float vFxHag;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
  { vec4 fw = vec4(transformed, 1.0); vec3 fn = objectNormal;
  #ifdef USE_INSTANCING
    fw = instanceMatrix * fw; fn = mat3(instanceMatrix) * fn;
  #endif
    fw = modelMatrix * fw; vFxW = fw.xyz; vFxN = normalize(mat3(modelMatrix) * fn); vFxHag = aFxHag; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uFxNight, uFxFloor, uFxBay, uFxGlow; uniform sampler2D uFxNoise, uFxDetail;
varying vec3 vFxW; varying vec3 vFxN; varying float vFxHag;
float fxHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  float fxWin = 0.0, fxLit = 0.0, fxTrim = 0.0; vec3 fxWarm = vec3(0.0);
  {
    vec3 N = normalize(vFxN); float vert = 1.0 - abs(N.y);
    vec2 tang = normalize(vec2(-N.z, N.x) + 1e-5);
    float along = dot(vFxW.xz, tang);
    // large-scale weathering (FastNoiseLite) + concrete detail (CC0): albedo + roughness variation on every face
    vec4 nz = texture2D(uFxNoise, vec2(along, vFxW.y) * 0.0025 + vFxW.xz * (1.0 - vert) * 0.0025);
    vec3 dt = texture2D(uFxDetail, vec2(along, vFxW.y) * 0.06 + vFxW.xz * (1.0 - vert) * 0.06).rgb;
    float grime = smoothstep(0.35, 0.9, nz.r) * 0.22 * smoothstep(0.0, 6.0 * uFxFloor, vFxHag + 1.0);
    diffuseColor.rgb *= (1.0 - grime) * (0.93 + 0.14 * dt.r);
    roughnessFactor = clamp(roughnessFactor * (0.85 + 0.3 * dt.b) + grime * 0.2, 0.04, 1.0);
    if (vert > 0.92 && vFxHag > uFxFloor * 1.1) {
      vec2 f = vec2(along / uFxBay, vFxW.y / uFxFloor), c = fract(f), id = floor(f);
      float aa = fwidth(f.y) * 1.5 + fwidth(f.x) * 1.5;
      fxWin = smoothstep(0.16, 0.16 + aa, c.x) * (1.0 - smoothstep(0.84 - aa, 0.84, c.x)) * smoothstep(0.3, 0.3 + aa, c.y) * (1.0 - smoothstep(0.8 - aa, 0.8, c.y));
      fxWin *= 1.0 - smoothstep(0.6, 1.0, aa * 6.0);          // fade the pattern out where it would alias (far away)
      fxTrim = (1.0 - smoothstep(0.0, 0.045 + aa, c.y)) * (1.0 - smoothstep(0.6, 1.0, aa * 6.0));
      float rnd = fxHash(id + floor(vFxW.xz / (uFxBay * 9.0)));
      fxLit = step(0.42, rnd) * uFxNight;
      fxWarm = mix(vec3(1.0, 0.74, 0.42), vec3(0.62, 0.86, 1.0), step(0.82, rnd)) * (0.7 + 0.6 * fract(rnd * 17.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.28 + vec3(0.015, 0.025, 0.04), fxWin * 0.85);
      diffuseColor.rgb *= 1.0 - fxTrim * 0.35;
      roughnessFactor = mix(roughnessFactor, 0.06, fxWin);
      metalnessFactor = mix(metalnessFactor, 0.0, fxWin);
    }
  }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += fxWin * fxLit * fxWarm * uFxGlow;`);
  };
  const k0 = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
  mat.customProgramCacheKey = () => k0() + '|realm-facade-1';
  mat.needsUpdate = true;
}

/* ── 4. physics crates (Jolt) ───────────────────────────────────────────────────────────── */
function physicsCrates(o) {
  const st = { state: 'waiting' };
  waitFor(() => o.getPlayer && o.getPlayer() && window.__spawnEverBusy && !window.__spawnBusy, 180000).then(p0 => {
    if (!p0) return;
    const U = o.U, base = { x: p0.x, z: p0.z };
    // first clear 6 m patch 10-30 m from where the player landed
    let spot = null;
    for (let r = 10; r <= 30 && !spot; r += 4) for (let a = 0; a < 12 && !spot; a++) {
      const x = base.x + Math.cos(a / 12 * 6.283) * r * U, z = base.z + Math.sin(a / 12 * 6.283) * r * U;
      let ok = true; for (let dx = -3; dx <= 3 && ok; dx += 1.5) for (let dz = -3; dz <= 3 && ok; dz += 1.5) if (window.WORLD_COLLIDES && window.WORLD_COLLIDES(x + dx * U, z + dz * U)) ok = false;
      if (ok) spot = { x, z };
    }
    if (!spot) { st.state = 'no-spot'; return; }
    st.spot = spot; st.state = 'armed';
    const iv = setInterval(() => {
      const p = o.getPlayer(); if (!p) return;
      if (Math.hypot(p.x - spot.x, p.z - spot.z) < 45 * U) { clearInterval(iv); st.state = 'loading'; startJolt(o, spot, st).catch(e => { st.state = 'error'; console.warn('[realm-fx] physics', e && e.message); }); }
    }, 1000);
  });
  return st;
}

async function startJolt({ THREE, scene, getTerrain, getPlayer, U }, spot, st) {
  const [{ default: initJolt }, kit] = await Promise.all([
    import('/vendor/jolt-physics-1.1.2/jolt-physics.wasm.js'),
    window.SHADDAI_FURNITURE && window.SHADDAI_FURNITURE.load ? window.SHADDAI_FURNITURE._p || Promise.resolve() : Promise.resolve(),
  ]);
  const Jolt = await initJolt({ locateFile: f => '/vendor/jolt-physics-1.1.2/' + f });
  const T = getTerrain && getTerrain(), gy = T && T.heightAt ? T.heightAt(spot.x, spot.z) : 0;
  // Jolt world in METRES around the spot (keeps floats small); render = spot + metres * U
  const LAYER_STATIC = 0, LAYER_MOVING = 1;
  const objFilter = new Jolt.ObjectLayerPairFilterTable(2); objFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING); objFilter.EnableCollision(LAYER_MOVING, LAYER_STATIC);
  const bpI = new Jolt.BroadPhaseLayerInterfaceTable(2, 2); bpI.MapObjectToBroadPhaseLayer(LAYER_STATIC, new Jolt.BroadPhaseLayer(0)); bpI.MapObjectToBroadPhaseLayer(LAYER_MOVING, new Jolt.BroadPhaseLayer(1));
  const settings = new Jolt.JoltSettings(); settings.mObjectLayerPairFilter = objFilter; settings.mBroadPhaseLayerInterface = bpI;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(settings.mBroadPhaseLayerInterface, 2, settings.mObjectLayerPairFilter, 2);
  const jolt = new Jolt.JoltInterface(settings); Jolt.destroy(settings);
  const sys = jolt.GetPhysicsSystem(), bi = sys.GetBodyInterface();
  const V = (x, y, z) => new Jolt.Vec3(x, y, z), RV = (x, y, z) => new Jolt.RVec3(x, y, z), Q = new Jolt.Quat(0, 0, 0, 1);
  const mk = (shape, pos, motion, layer) => { const cs = new Jolt.BodyCreationSettings(shape, pos, Q, motion, layer); cs.mFriction = 0.7; cs.mRestitution = 0.1; const b = bi.CreateBody(cs); Jolt.destroy(cs); bi.AddBody(b.GetID(), motion === Jolt.EMotionType_Static ? Jolt.EActivation_DontActivate : Jolt.EActivation_Activate); return b; };
  mk(new Jolt.BoxShape(V(30, 1, 30), 0.05, null), RV(0, -1, 0), Jolt.EMotionType_Static, LAYER_STATIC);   // local ground slab
  // crates: kit model when available, else a box
  const proto = window.SHADDAI_FURNITURE && window.SHADDAI_FURNITURE.build && window.SHADDAI_FURNITURE.build('crate');
  const size = new THREE.Vector3(0.55, 0.55, 0.55);
  if (proto) { new THREE.Box3().setFromObject(proto).getSize(size); }
  const half = V(size.x / 2, size.y / 2, size.z / 2), crateShape = new Jolt.BoxShape(half, 0.02, null);
  const group = new THREE.Group(); group.name = 'realm-physics-crates'; scene.add(group);
  const crates = [];
  const layout = [[0, 0], [1, 0], [2, 0], [0.5, 1], [1.5, 1], [1, 2], [-2, 1.5], [3.5, -1]];
  layout.forEach(([c, row], i) => {
    const x = (c - 1) * (size.x + 0.04), y = size.y / 2 + row * (size.y + 0.01) + (i > 5 ? 0 : 0), z = i > 5 ? (i - 6) * 1.6 - 2 : 0;
    const body = mk(crateShape, RV(x, y, z), Jolt.EMotionType_Dynamic, LAYER_MOVING);
    const vis = proto ? window.SHADDAI_FURNITURE.build('crate') : new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.8 }));
    const holder = new THREE.Group(); const inner = vis; if (proto) inner.position.y = -size.y / 2; holder.add(inner); holder.scale.setScalar(U); group.add(holder);
    crates.push({ body, holder });
  });
  // the player: a kinematic capsule we move to the player's position every step
  const pShape = new Jolt.CapsuleShape(0.6, 0.35);
  const pBody = mk(pShape, RV(0, 1, 50), Jolt.EMotionType_Kinematic, LAYER_MOVING);
  st.state = 'running'; st.crates = crates.length;
  let last = performance.now(), acc = 0;
  const tmpQ = new THREE.Quaternion();
  (function step() {
    requestAnimationFrame(step);
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; acc += dt;
    const p = getPlayer && getPlayer(); if (!p) return;
    const px = (p.x - spot.x) / U, pz = (p.z - spot.z) / U, py = ((p.y != null ? p.y : gy) - gy) / U + 0.95;
    const far = Math.hypot(px, pz) > 80;
    group.visible = !far || Math.hypot(px, pz) < 160;
    if (far) return;                                                   // asleep while you are away
    bi.MoveKinematic(pBody.GetID(), RV(px, Math.max(0.95, py), pz), Q, Math.max(dt, 1 / 120));
    if (acc >= 1 / 60) { jolt.Step(Math.min(acc, 1 / 30), acc > 1 / 45 ? 2 : 1); acc = 0; }
    for (const c of crates) {
      const pos = c.body.GetPosition(), r = c.body.GetRotation();
      c.holder.position.set(spot.x + pos.GetX() * U, gy + pos.GetY() * U, spot.z + pos.GetZ() * U);
      c.holder.quaternion.copy(tmpQ.set(r.GetX(), r.GetY(), r.GetZ(), r.GetW()));
      if (pos.GetY() < -20) { bi.SetPositionAndRotation(c.body.GetID(), RV(0, 3, 0), Q, Jolt.EActivation_Activate); }
    }
  })();
}

function waitFor(fn, ms) {
  return new Promise(res => { const t0 = Date.now(); (function poll() { let v = null; try { v = fn(); } catch (_) {} if (v) return res(v); if (Date.now() - t0 > ms) return res(null); setTimeout(poll, 500); })(); });
}
