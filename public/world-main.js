/* world-main.js — the world boot module, moved out of SHADDAI-WORLD-3D.html so the browser can cache it (2026-10-24, docs/SPEED-BRIEF-20261024.md).
 * The HTML loads it as /world-main.js?v=<hash>; run node tools/build-dist.cjs after editing to refresh the hash. */
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installKitColorFix } from '/kit-color-fix.js?v=20261022a'; installKitColorFix(GLTFLoader);   // 2026-10-22 owner-approved: kit vertex colours were linearized twice (13x dark); ?kitcolorfix=0 = old
import { installKTX2 } from '/world-ktx2.js?v=20261115a';
import { installAssetOpt } from '/world-asset-opt.js?v=20261203a';   // optimized GLB copies (tools/realm-assets); ?opt=0 = originals   // KTX2 phase 0 (2026-11-15): vendor + ?ktx2=1 wiring only, no .ktx2 assets yet; install call sits after the renderer exists — flag off = untouched
// DEVKIT (world-devkit.js, plan S0a): every GLTF (Meshy included) gets its normals sanitized before use; ?devkit=1 F8 freeze / F9 suspects; ?gui=1
window.__devkit = window.WorldDevkit ? window.WorldDevkit.create({ THREE }) : null;
if(window.__devkit) window.__devkit.patchGLTFLoader(GLTFLoader);
// VFX (world-vfx.js, plan V): soft ROUND points instead of PointsMaterial squares (the owner's "little squares floating").
// ?vfx=0 = the old PointsMaterial everywhere. The engine (bursts/trails/decals) is created once the camera/renderer exist.
const _VFX_ON = !!window.WorldVFX && !/[?&]vfx=0\b/.test(location.search);
function _softPM(o){ return _VFX_ON ? window.WorldVFX.softPointsMaterial(THREE, { color: o.color, size: o.size, opacity: o.opacity != null ? o.opacity : 1, additive: o.blending !== THREE.NormalBlending, vertexColors: !!o.vertexColors }) : new THREE['PointsMaterial'](o); }
import { clone as _cloneSkinnedByName } from 'three/addons/utils/SkeletonUtils.js';   // skeleton-safe clone (plain .clone() breaks skinned meshes)
// SAFE SKINNED CLONE (2026-10-23): SkeletonUtils.clone re-links bones BY NAME; when a name does not resolve the slot is undefined and the
// body renders as an explosion of shards (seen on the player in every hall) + the red "matrixWorld of undefined" banner. Fallback: clone
// the hierarchy and re-link every skeleton by POSITION in a parallel traversal (exact for any rig, names or not).
function cloneSkinned(src){
  const c = _cloneSkinnedByName(src); let bad = false;
  c.traverse(function(o){ if(!o.isSkinnedMesh) return; if(!o.skeleton || o.skeleton.bones.some(function(b){ return !b; })){ bad = true; return; }
    const si = o.geometry && o.geometry.attributes && o.geometry.attributes.skinIndex;   // wave1 fix 1: a name-clone can pair every bone yet still carry skin indices past the bone count — under animation that clone explodes the same way, so it takes the position re-link below too
    if(si){ const nb = o.skeleton.bones.length; for(let v = 0; v < si.count && !bad; v++) for(let j = 0; j < si.itemSize; j++){ if(si.getComponent(v, j) >= nb){ bad = true; break; } } } });
  if(!bad) return c;
  const sl = [], dl = [], c2 = src.clone(true); src.traverse(function(o){ sl.push(o); }); c2.traverse(function(o){ dl.push(o); });
  const map = new Map(); for(let i = 0; i < sl.length; i++) map.set(sl[i], dl[i]);
  for(let i = 0; i < dl.length; i++){ const d = dl[i], s0 = sl[i];
    if(d.isSkinnedMesh && s0.skeleton){ const bones = s0.skeleton.bones.map(function(b){ return map.get(b); });
      if(bones.every(function(b){ return !!b; })) d.bind(new THREE.Skeleton(bones, s0.skeleton.boneInverses.map(function(m){ return m.clone(); })), d.bindMatrix.clone()); } }
  console.warn('[cloneSkinned] name re-link failed; re-linked by hierarchy position'); return c2;
}
// SKIN SANITY (2026-11-15, wave1 fix 1; completed to the Realm Completion Research manual's Fix 1
// validator spec 2026-11-17, manual wave 1): one-time check for a freshly built skinned body/clone —
// every SkinnedMesh must have a skeleton, no undefined bone slots, boneInverses paired 1:1 with bones,
// skinIndex AND skinWeight present, and no skinIndex component at or past the bone count. On top of the
// structural checks it samples the exact CPU path that throws in production — SkinnedMesh.applyBoneTransform
// (r180 dereferences skeleton.bones[i].matrixWorld with NO undefined guard) — every 97th vertex, requiring
// a finite result. A body that fails is near-correct at bind pose but explodes into shards once animation
// rotates the mis-paired bones. Interleaved attributes are read per-component (never via .array, which is
// the whole shared vertex buffer). Runs once per body/clone. Deliberate deviation from the manual's
// listing: it ends in normalizeSkinWeights() (silently repairing weights); this gate REJECTS a bad body
// instead of mutating shipped rig data — the established pattern in this codebase.
function _skinSanity(root){ let ok = true, skinned = false;
  root.traverse(function(o){ if(!ok || !o.isSkinnedMesh) return; skinned = true; const sk = o.skeleton, at = o.geometry && o.geometry.attributes, si = at && at.skinIndex, sw = at && at.skinWeight;
    if(!sk || !sk.bones || !sk.bones.length){ ok = false; return; }
    if(!sk.boneInverses || sk.boneInverses.length !== sk.bones.length){ ok = false; return; }   // manual Fix 1: inverses mismatch
    for(let k = 0; k < sk.bones.length; k++){ if(!sk.bones[k]){ ok = false; return; } }
    if(!si || !sw){ ok = false; return; }   // manual Fix 1: missing skinIndex/skinWeight
    const nb = sk.bones.length; for(let v = 0; v < si.count && ok; v++) for(let c = 0; c < si.itemSize; c++){ if(si.getComponent(v, c) >= nb){ ok = false; break; } } });
  if(ok && skinned){ try{ root.updateMatrixWorld(true); const v = new THREE.Vector3();
    root.traverse(function(o){ if(!ok || !o.isSkinnedMesh) return; const at = o.geometry.attributes, p = at.position;
      for(let i = 0; i < p.count; i += 97){ const r = o.applyBoneTransform(i, v.fromBufferAttribute(p, i));
        if(!r || !isFinite(r.x + r.y + r.z)){ ok = false; return; } } }); }catch(e){ ok = false; } }
  return ok; }
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { initRideables } from './world-rideables.js';   // rideable voyager vehicles (board with G)
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { attachUAL } from './ual-retarget.js?v=20260925a';   // Quaternius UAL2 (CC0) moves on any rigged body — no stretching (docs/COLOSSEUM…, /ual-lab.html)   // ocean/mount GLBs are meshopt-compressed

// GLOBAL TOAST (2026-10-11): ~dozens of modules call window.__toast(msg) behind an `if (window.__toast)` guard, but nothing ever defined it, so every one of those
// messages (train "dragon guards this stop", vendors, races...) was silently dropped and the action looked dead. Now: Navi.toast when present, else a small DOM toast.
if(!window.__toast){ let _tt = null, _tm = 0; window.__toast = function(msg, opts){ try{ if(window.Navi && window.Navi.toast) return window.Navi.toast(msg, opts); }catch(_){}
  try{ if(!_tt){ _tt = document.createElement('div'); _tt.style.cssText = 'position:fixed;left:50%;top:84px;transform:translateX(-50%);z-index:99999;max-width:70vw;padding:10px 18px;background:rgba(6,10,12,.92);border:1px solid #e8c45c;border-radius:10px;color:#eafff3;font:700 14px Rajdhani,Segoe UI,sans-serif;pointer-events:none;opacity:0;transition:opacity .2s'; document.body.appendChild(_tt); }
    _tt.textContent = String(msg); _tt.style.opacity = '1'; clearTimeout(_tm); _tm = setTimeout(function(){ _tt.style.opacity = '0'; }, (opts && opts.life) || 3200); }catch(_){} }; }
// TEXTURE DIET (2026-10-11, owner: "stuck loading for minutes"): a measured tab sat at 2.2 GB on an 8 GB / HD 620 machine. 436 textures, a lot of 2048-4096 px PNG/JPG, each
// uploaded as full RGBA + mips. Every colour/detail texture is now downscaled to at most `cap` px on its longest side BEFORE the first GPU upload (4x less memory per halving).
// cap: 1024 default, ?tex=2048 for big GPUs, ?texdiet=0 off. Covers TextureLoader (props, terrain splat) and ImageBitmapLoader (GLB-embedded textures). Never touches DataTexture / compressed / cube.
// AGENT BODY FIX (2026-10-11, owner: "the characters are coming up as black"): the painted agent GLBs ship metallic (no metallicFactor) with the colour baked in
// base + emissive maps. Whenever the painted map fails to bind (or lights drop), they render black. Force matte + a visible emissive floor on every
// /assets/agents/ and forge-models GLB the moment it parses. ?agentfix=0 = off.
(function agentBodyFix(){ if(/[?&]agentfix=0/.test(location.search)) return; const L = GLTFLoader.prototype.load;
  GLTFLoader.prototype.load = function(url, onLoad, onProgress, onError){
    if(!/\/assets\/(agents|forge-models|characters)\//.test(String(url))) return L.call(this, url, onLoad, onProgress, onError);
    return L.call(this, url, function(g){ try{ g.scene.traverse(function(o){ if(!o.isMesh && !o.isSkinnedMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(function(m){ if(!m || !m.isMeshStandardMaterial) return; m.metalness = 0; if(m.roughness < 0.6) m.roughness = 0.8;
          if(!m.map && m.emissiveMap) m.map = m.emissiveMap;
          if(m.map || m.emissiveMap){ if(!m.emissiveMap) m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = Math.max(m.emissiveIntensity || 0, 3.0); }
          if(m.color && m.color.r + m.color.g + m.color.b < 0.3 && m.map) m.color.setRGB(1, 1, 1); m.needsUpdate = true; }); }); }catch(_){}
      if(onLoad) onLoad(g); }, onProgress, onError); }; })();
if(window.WorldCharacterDetail) window.WorldCharacterDetail.install(THREE, GLTFLoader);   // character detail polish on the real 15 (material sheen + bone-attached trim; ?chardetail=0 = off)
(function textureDiet(){ if(/[?&]texdiet=0\b/.test(location.search)) return;
  const m = /[?&]tex=(\d+)/.exec(location.search), cap = m ? Math.max(256, +m[1]) : 1024; window.__texCap = cap; let shrunk = 0, saved = 0;
  const fit = function(w, h){ const k = cap / Math.max(w, h); return k >= 1 ? null : [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
  const TL = THREE.TextureLoader.prototype.load;
  THREE.TextureLoader.prototype.load = function(url, onLoad, onProgress, onError){
    return TL.call(this, url, function(tex){ try{ const im = tex.image, w = im && (im.naturalWidth || im.width), h = im && (im.naturalHeight || im.height), d = w && h ? fit(w, h) : null;
      if(d && im.getContext === undefined){ const c = document.createElement('canvas'); c.width = d[0]; c.height = d[1]; c.getContext('2d').drawImage(im, 0, 0, d[0], d[1]); tex.image = c; tex.needsUpdate = true; shrunk++; saved += (w * h - d[0] * d[1]) * 4; } }catch(_){}
      if(onLoad) onLoad(tex); }, onProgress, onError); };
  if(THREE.ImageBitmapLoader && /[?&]bmdiet=1/.test(location.search)){ const IB = THREE.ImageBitmapLoader.prototype.load;   // opt-in: GLB mounts/characters load untouched by default
    THREE.ImageBitmapLoader.prototype.load = function(url, onLoad, onProgress, onError){
      return IB.call(this, url, function(bm){ try{ const d = fit(bm.width, bm.height); if(d && typeof createImageBitmap === 'function'){ createImageBitmap(bm, { resizeWidth: d[0], resizeHeight: d[1], resizeQuality: 'medium' }).then(function(nb){ shrunk++; saved += (bm.width * bm.height - d[0] * d[1]) * 4; try{ bm.close(); }catch(_){} if(onLoad) onLoad(nb); }, function(){ if(onLoad) onLoad(bm); }); return; } }catch(_){}
        if(onLoad) onLoad(bm); }, onProgress, onError); }; }
  window.__texDiet = function(){ return { cap: cap, shrunk: shrunk, savedMB: Math.round(saved / 1048576) }; };
})();
// shared Draco decoder so the optimized (Draco-compressed) agent/vehicle GLBs load
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/vendor/three/addons/libs/draco/');
// Enable Three.js binary cache so repeated loads of the same URL skip the network round-trip
THREE.Cache.enabled = true;

// ── Agent roster (7 council; real portraits + hardcoded real tools + creator) ──
const AGENTS = [
  { codename:'SHADDAI', color:'#ffcf4a', rarity:'LEGENDARY', role:'THE SOURCE · orchestrator', creator:'SHADDAI Genesis', price:5, skills:['orchestrate','route_task','search_web','run_js','draft_post','code_gen','run_skill'] },
  { codename:'ZEROX',   color:'#27e0ff', rarity:'EPIC',      role:'Market Intelligence',       creator:'SHADDAI Genesis', price:3, skills:['fetch_price','fear_greed','trending','on_chain','sentiment','risk_mgmt','run_skill'] },
  { codename:'ORACLE',  color:'#c084fc', rarity:'LEGENDARY', role:'Esoteric & Knowledge',      creator:'SHADDAI Genesis', price:3, skills:['research','natal_chart','numerology','chakra_scan','sacred_geometry','run_skill'] },
  { codename:'NEXUS',   color:'#34e5b0', rarity:'EPIC',      role:'Auto-Router',               creator:'SHADDAI Genesis', price:2, skills:['route','workflow','schedule','run_js','search_skills','run_skill'] },
  { codename:'TURTLE',  color:'#1fd6c4', rarity:'RARE',      role:'Creative & Game Design',    creator:'SHADDAI Genesis', price:4, skills:['pixel_sprite','melody_gen','game_design','color_palette','draft_post','run_skill'] },
  { codename:'QUILL',   color:'#ff9d3d', rarity:'RARE',      role:'Writer & Chat',             creator:'SHADDAI Genesis', price:2, skills:['copywrite','tone_engineer','phonetics','docs','draft_post','run_skill'] },
  { codename:'PIKADON', color:'#ff5a6e', rarity:'EPIC',      role:'Security Fortress',         creator:'SHADDAI Genesis', price:3, skills:['check_security','rbac_guard','pgp_encrypt','audit_log','leak_scan','run_skill'] },
];
let SKILLCOUNTS = {};
fetch('/api/skills/stats').then(r=>r.ok?r.json():null).then(d=>{ if(d&&d.bakedByAgent){ for(const k in d.bakedByAgent) SKILLCOUNTS[k.toUpperCase()]=d.bakedByAgent[k]; } }).catch(()=>{});
// pull forged operatives too (optional) so user-created agents appear with their creator
fetch('/api/operatives').then(r=>r.ok?r.json():null).then(d=>{
  const ops=(d&&d.operatives)||[];
  // Skip demo/test seed operatives so they don't spawn as "test agents" cluttering the plaza.
  const _TEST_OWNERS=/^(demo|test|test-?buyer|bob|sample|seed)$/i;
  const _isTest=o=> _TEST_OWNERS.test(String(o.owner||'')) || /test|demo|sample|dummy/i.test(String(o.codename||''));
  ops.slice(0,8).filter(o=>!_isTest(o)).forEach(o=>{
    if(AGENTS.find(a=>a.codename===(o.codename||'').toUpperCase())) return;
    AGENTS.push({ codename:(o.codename||'OP').toUpperCase(), color:'#9fb0e0', rarity:(o.rarity||'common').toUpperCase(), role:(o.archetype||'operative')+' · forged', creator:o.creator||o.owner||'a SHADDAI user', price:(o.listing&&o.listing.pricePerCall)||2, skills:(o.tools||['run_skill']).slice(0,7), portrait:o.portrait, id:o.id, owner:o.owner, isOperative:true, model:(o.model||'SHADDAI') });
  });
  if(world.ready) world.placeAgents(); // re-place if world already built
}).catch(()=>{});

const world = { ready:false, placeAgents:()=>{} };

// ── Three.js scene ──
if(window.__noWebGL){ try{ window.__showGfxPaused && window.__showGfxPaused('The 3D world could not start: WebGL2 is not available in this browser. Try reloading, or play the Classic 2D world instead.'); }catch(_){} throw new Error('[world] WebGL2 unavailable - showing the no-WebGL screen instead of loading'); }   // see WEBGL GATE in the page head; __showGfxPaused = the visible paused screen (2026-11-14 realm-polish — the throw alone left the loader frozen at 0%)
const canvas = document.getElementById('c3d');
// MOBILE LITE (2026-11-14, realm-polish): iPhone Safari killed the tab during load ("A problem repeatedly occurred" = Jetsam memory kill; desktop loads fine). Every mobile fix in this file is gated on this one flag; ?mobilelite=0 disables all of them. Desktop: always false, original behaviour byte-for-byte. See MOBILE_CRASH_AUDIT.md.
const _MOBILE_LITE = !!(window.__isMobile && !/[?&]mobilelite=0/.test(location.search));
window.__mobileLite = _MOBILE_LITE;
// GL CONTEXT RECOVERY (2026-12-20, realm crash lane): a graphics reset during
// load ("Building the Grid" ~54%) used to be terminal — preventDefault() allowed
// the browser to restore the context, but nothing listened for the restore, the
// animate loop kept rendering into the dead context, and RELOAD rebuilt at the
// same peak allocation (desktop pixelRatio 1.5 = ULTRA) and reset again. Now:
// each loss is counted in sessionStorage, quality is auto-downgraded for the
// rest of the session (1 loss -> cap LOW, 2+ -> cap POTATO, enforced in
// _applyQualityTier so the governor/manual setters cannot climb back into the
// reset), a restore clears the stale overlays and re-applies the capped tier
// in place, and a reload after a loss starts already downgraded. Session-scoped
// on purpose: a fresh visit starts uncapped. ?glrecover=0 = previous behaviour.
const _GL_RECOVER = !/[?&]glrecover=0\b/.test(location.search);
const _glRec = (function(){
  var st = { count: 0, cap: 4, at: 0 };
  if(_GL_RECOVER){ try{ var raw = sessionStorage.getItem('shd_gl_ctx_lost_v1'); if(raw){ var j = JSON.parse(raw);
    if(j && isFinite(j.count) && Date.now() - (+j.at || 0) < 30 * 60 * 1000){ st.count = Math.max(0, Math.floor(j.count)); st.at = +j.at || 0; }
  } }catch(_){} }
  st.cap = st.count >= 2 ? 0 : (st.count === 1 ? 1 : 4);   // tier index cap: POTATO / LOW / uncapped
  return st;
})();
window.__glRecovery = _glRec;
window.__glLost = false;
function _glRecPersist(){ try{ sessionStorage.setItem('shd_gl_ctx_lost_v1', JSON.stringify({ count: _glRec.count, at: _glRec.at })); }catch(_){} }
// WAVE4 C-3 (FPS RESEARCH #2): purely-visual secondary rAF loops (reef train/ferry here; race-HQ spin and the
// realm-roads shuttle in their own modules) skip their update body while their surface is hidden/far — the rAF
// itself always stays alive and nothing stateful is ever gated. ?bgloops=on forces every loop to run as before.
const _BG_LOOPS_FORCE = /[?&]bgloops=on\b/.test(location.search);
let renderer;
try{ renderer = new THREE.WebGLRenderer({ canvas, antialias:false, powerPreference:'high-performance' }); }  // AA off: the bloom composer already softens edges, and MSAA under a render-target composer is wasted GPU
catch(e){ try{ window.__showGfxPaused && window.__showGfxPaused('The 3D world could not start: ' + (e && e.message ? e.message : 'your browser or device does not support WebGL2.') + ' Try reloading, or play the Classic 2D world instead.'); }catch(_){} throw e; }   // 2026-11-14 realm-polish: creation failure (three r180 "Error creating WebGL context.") was an uncaught throw — loader froze at 0% with the error buried under it. Same pattern as world3d.html P0-6.
renderer.setPixelRatio(_MOBILE_LITE ? Math.min(devicePixelRatio, 0.55) : Math.min(devicePixelRatio, _GL_RECOVER ? [0.55, 0.75, 0.75, 0.75, 0.75][_glRec.cap] : 1.5));  // GL RECOVERY: desktop used to allocate composer/bloom targets at 1.5 (ULTRA) until _applyQualityTier first ran ~6,500 lines later, even though the governor starts at LOW (0.75) — that pre-entry peak is where the load-time reset hit. Start at the governor's own first tier (or the recovery cap after a loss); the governor still climbs exactly as before. ?glrecover=0 restores 1.5.  // cap for smoothness on high-DPI screens // MOBILE LITE (FIX-C): POTATO ratio from the very first allocation — the EffectComposer + bloom chain built at L2290 capture the renderer's ratio at construction, ~3,100 lines before _applyQualityTier first runs, so mobile otherwise peaks at 1.5x targets pre-entry
installAssetOpt(GLTFLoader, MeshoptDecoder); installKTX2(GLTFLoader, renderer);   // KTX2 phase 0 (2026-11-15): ?ktx2=1 only — returns false + touches nothing when off; no .ktx2 assets ship yet, so flag-on only arms the loader for future converted GLBs
// CONTEXT LOSS (2026-11-08, spec §1.2): phones / iframes drop the GL context under memory pressure. Was a silent freeze; now a clear reload card.
canvas.addEventListener('webglcontextlost', function(e){ e.preventDefault(); console.warn('[world] WebGL context lost');
  window.__glLost = true;
  if(_GL_RECOVER){ _glRec.count++; _glRec.at = Date.now(); _glRec.cap = _glRec.count >= 2 ? 0 : 1; _glRecPersist(); }
  // If the browser restores the context (preventDefault above allows it), the
  // restored handler below clears this card and resumes in place at the capped
  // tier — no reload needed. The card only becomes a reload prompt if no
  // restore arrives; even then the persisted cap makes that reload downgrade.
  if(_MOBILE_LITE && window.__showGfxPaused){ try{ window.__showGfxPaused('The 3D view was paused to save memory on your phone. Your progress is saved. If it does not resume on its own, reload — it will restart at lower quality — or play the Classic 2D world instead.'); }catch(_){} return; }   // MOBILE LITE (FIX-D): phones get the paused screen with the 2D exit; desktop keeps the #glLost card below. (A full Jetsam kill runs no JS at all — the defence for that is the lower peak memory from FIX-A/B/C.)
  var d = document.getElementById('glLost');
  if(!d){ d = document.createElement('div'); d.id = 'glLost';
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;background:rgba(5,9,20,.92);color:#e6edf3;font:15px system-ui,sans-serif;text-align:center';
    d.innerHTML = '<div><div style="color:#e8c45c;font:700 18px system-ui;letter-spacing:.1em">GRAPHICS RESET</div><p id="glLostMsg" style="opacity:.8">The device paused the 3D view to save memory. Restoring at lower quality…</p><a href="" style="display:inline-block;margin-top:8px;padding:10px 18px;background:#e8c45c;color:#050914;border-radius:8px;text-decoration:none;font-weight:700">RELOAD</a> <a href="/" style="display:inline-block;margin-top:8px;padding:10px 18px;border:1px solid #27e0ff;color:#27e0ff;border-radius:8px;text-decoration:none">SIMPLE MODE</a></div>';
    document.body.appendChild(d); }
  d.style.display = 'flex';
  setTimeout(function(){ if(window.__glLost){ var m = document.getElementById('glLostMsg'); if(m) m.textContent = 'The 3D view could not resume on its own. Reload — it will restart at lower quality so it can get in.'; } }, 8000);
}, false);
canvas.addEventListener('webglcontextrestored', function(){ console.warn('[world] WebGL context restored — resuming at capped tier', _glRec.cap);
  window.__glLost = false;
  // Clear every stale failure layer (the buried/stale overlay was its own bug).
  ['glLost', 'gfxPaused'].forEach(function(id){ var el = document.getElementById(id); if(el) el.style.display = 'none'; });
  // Re-apply the (capped) tier: resizes renderer/composer/bloom targets for the
  // restored context. Late-bound — _applyQualityTier/__setQualityTier are
  // defined ~6,500 lines below; if the loss happened before they exist, the
  // initial _applyQualityTier(_Q.tier) call picks the cap up on its own.
  try{ if(window.__setQualityTier) window.__setQualityTier(Math.min(window.__getQualityTier ? window.__getQualityTier() : _glRec.cap, _glRec.cap), 20); }catch(_){}
  try{ if(renderer.compileAsync) renderer.compileAsync(scene, camera).catch(function(){}); }catch(_){}
  try{ window.dispatchEvent(new Event('shd:gl-restored')); }catch(_){}
}, false);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.97;  // ATMOSPHERE POLISH: 0.85→0.9→0.97 — lifts the muddy mid-tones so agents/buildings read richer & more cohesive, still <1.0 so ACES keeps the night mood and never blows out the blacks/highlights.
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060d);
scene.fog = new THREE.FogExp2(0x070b1a, 0.0006);   // MAP v2: 5000u world — soft haze at ~1500u, far-horizon fade at ~2500u (was 0.0026 = 96% fog at 700u)  // FULL MAP: 0.0036→0.0026 — the map tripled (half 380→720); slightly thinner fog keeps the outer realms readable at distance while preserving the night mood.
// PBR metal armor (the agent bodies) needs an environment to reflect, or it renders flat/grey.
{ const _pm = new THREE.PMREMGenerator(renderer); scene.environment = _pm.fromScene(new RoomEnvironment(), 0.03).texture; }
// GRAPHICS POLISH (world-graphics-polish.js): anisotropy + bounded env response on the live scene.
// Idempotent per material, so a slow re-apply catches streamed-in assets at zero per-frame cost.
if(window.WorldGraphicsPolish){ const _gfxApply = function(){ try{ window.WorldGraphicsPolish.applyToScene(scene, renderer); }catch(e){} }; _gfxApply(); setInterval(_gfxApply, 5000); }

const camera = new THREE.PerspectiveCamera(72, innerWidth/innerHeight, 0.1, 6000);   // MAP v2: see distant realms + the mountain ring  // PERF: far 2000→1500. Nothing real lives past ~1300 (world half=380, starfield≤900 from origin, skyDome now camera-follows at r=1400). Tighter far = better z-precision + culls the empty 1500-2000 band.
camera.position.set(110, 380, 0); camera.lookAt(0, 0, 0);   // START IN THE SKY (not [0,2.2,26], which is now INSIDE the enlarged temple — that made the warm-up frame show "inside shaddai's temple")
scene.add(camera);   // first-person viewmodel (NEXUS laser gun) rides the camera — children of camera only render when camera is in the scene graph
window.__w3dDebug = { scene, camera, renderer, THREE };
// REEF STATION (?reef=1, off by default): world-reef.js on the existing ocean. Finds the first stretch of water by a coarse
// grid search over the map, sits the station on it, and logs where it went. No second ocean: it reads _v4Water.
// 2026-10-16 (owner sketch on the Blender map): REEF A sits in the bay EAST of the Crystal Sea islands, REEF B (twin) in the bay to its
// south-west, a glass bridge joins them, and the undersea glass-tube train runs from Reef A back to the mainland REEF LINE SHORE station
// at the city's south-west edge (Blender Reef_Site_A); J there = tunnel-line cutscene to the Colosseum subway. ON by default; ?reef=0 = off.
// Blender metres (x, y) -> game units (x*U, -y*U).
(function bootReef(){ if(/[?&]reef=0\b/.test(location.search)) return; let n = 0;
  const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
    if(!window.__loadPlayable || !window.WorldReef || !_v4Water || !_v4T) return; clearInterval(iv);
    const _bm = function(bx, by){ return { x: bx * V4_U, z: -by * V4_U }; };
    const REEF_A = _bm(-1974.1, -3277.2), REEF_B = _bm(-2714.5, -2774.8), REEF_SHORE = _bm(-1308, -1308);   // owner placed both in Blender (REEF_A / REEF_B empties)
    const YAW_A = -0.64, YAW_B = -0.70;   // Blender rotation Z == THREE rotation.y
    const REEF_ROUTE = [_bm(-2878, -2470), _bm(-2817, -1938), _bm(-2200, -1811)];   // tube bends from Reef B round the west of the big island to the shore (all open water)
    const _waterNear = function(c, maxR){ for(let r = 0; r <= maxR; r += 20){ const steps = r === 0 ? 1 : Math.max(8, Math.round(r / 10)); for(let a = 0; a < steps; a++){ const t = a / steps * Math.PI * 2, x = c.x + Math.cos(t) * r * V4_U, z = c.z + Math.sin(t) * r * V4_U;
      if(_v4Water.isWater(x, z) && _v4Water.isWater(x + 80 * V4_U, z) && _v4Water.isWater(x, z + 80 * V4_U) && _v4Water.isWater(x - 80 * V4_U, z) && _v4Water.isWater(x, z - 80 * V4_U)) return { x: x, z: z }; } } return null; };
    // 2026-10-11: anchor in the CRYSTAL SEA (atlas: southwest, beside the Harbor Line Station) instead of the first water near spawn. Spiral out from the ocean realm's dock, then its
    // centre, until a 40 m water patch is found; falls back to the old whole-map grid search if the layout or water is unavailable.
    const atCrystal = (function(){ try{ const L = window.WORLD_LAYOUT, oc = L && L.biomes && L.biomes.find(function(b){ return b.id === 'ocean'; }); if(!oc) return null;
      const cs = [oc.dock, oc.center].filter(Boolean);
      for(let c = 0; c < cs.length; c++){ for(let r = 0; r <= 520; r += 40){ const steps = r === 0 ? 1 : Math.max(8, Math.round(r / 20)); for(let a = 0; a < steps; a++){ const t = a / steps * Math.PI * 2, x = cs[c][0] + Math.cos(t) * r * V4_U, z = cs[c][1] + Math.sin(t) * r * V4_U;
        if(_v4Water.isWater(x, z) && _v4Water.isWater(x + 80 * V4_U, z) && _v4Water.isWater(x, z + 80 * V4_U) && _v4Water.isWater(x - 80 * V4_U, z) && _v4Water.isWater(x, z - 80 * V4_U)) return { x: x, z: z }; } } }
      return null; }catch(e){ return null; } })();
    const at = (_v4Water.isWater(REEF_A.x, REEF_A.z) ? REEF_A : _waterNear(REEF_A, 400)) || atCrystal || (function(){ const R = 3600 * V4_U / 7 * 7; for(let r = 600; r <= R; r += 200){ for(let a = 0; a < 16; a++){ const x = Math.cos(a / 16 * Math.PI * 2) * r * V4_U, z = Math.sin(a / 16 * Math.PI * 2) * r * V4_U;
      if(_v4Water.isWater(x, z) && _v4Water.isWater(x + 40, z) && _v4Water.isWater(x, z + 40)) return { x: x, z: z }; } } return null; })();
    if(!at){ console.warn('[reef] no water found on the map grid'); return; }
    window.__reefAnchor = at;   // read by world-cutscene-travel.js (Reef City tunnel-line zone)
    // PIVOTS (2026-10-16): each reef city is laid out in absolute coords as before, then turned about its own hub by the owner's Blender rotation.
    // `scene` below is Reef A's pivot; world-level pieces (undersea line, bridge, train) go on _sceneW. Pivot transform = T(H) R(yaw) T(-H).
    const _sceneW = window.__w3dDebug.scene;
    const _pivot = function(H, yaw, name){ const g = new THREE.Group(); g.name = name; g.userData.reefPivot = true; g.rotation.y = yaw;
      const c = Math.cos(yaw), s = Math.sin(yaw); g.position.set(H.x - (H.x * c + H.z * s), 0, H.z - (-H.x * s + H.z * c)); _sceneW.add(g); g.updateMatrixWorld(true); return g; };
    const _rotAbout = function(p, H, yaw){ const c = Math.cos(yaw), s = Math.sin(yaw), dx = p.x - H.x, dz = p.z - H.z; return { x: H.x + dx * c + dz * s, z: H.z - dx * s + dz * c }; };
    const scene = _pivot(at, YAW_A, 'reef-a-pivot');
    // FPS (draw profile 2026-10-16: the two reef cities cost 577 draw calls from spawn): each reef pivot + the bridge + the train only draw within 1.6 km
    // of the player; the instanced glass tube stays (2 draws). ?reefcull=0 = always draw.
    if(!/[?&]reefcull=0/.test(location.search)) setInterval(function(){ const P = playerPos; const _show2 = Math.pow(1550 * V4_U, 2), _hide2 = Math.pow(1650 * V4_U, 2); const _vis = function(o, d2){ const v = o.visible ? d2 < _hide2 : d2 < _show2; if(o.visible !== v) o.visible = v; };   // GLITCH FIX 2026-11-28: hysteresis (show <1550u, hide >1650u) — single 1600u threshold flickered whole reef cities at the boundary; show radius only grew
      [['reef-a-pivot', at], ['reef-b-pivot', window.__reefTwin], ['reef-bridge', window.__reefTwin ? { x: (at.x + window.__reefTwin.x) / 2, z: (at.z + window.__reefTwin.z) / 2 } : null]].forEach(function(e){
        if(!e[1]) return; const o = _sceneW.getObjectByName(e[0]); if(!o) return; const dx = P.x - e[1].x, dz = P.z - e[1].z; _vis(o, dx * dx + dz * dz); });
      const tr = window.__reefTrain; if(tr){ const dx = P.x - tr.position.x, dz = P.z - tr.position.z; _vis(tr, dx * dx + dz * dz); } }, 500);
    // Blender station (assets/reef/reef-station.glb, Draco, 7 meshes, metres): scaled to world units, sat on the water.
    // If it fails to load, the code-built station is used instead.
    const _gl = new GLTFLoader(), _dr = new DRACOLoader(); _dr.setDecoderPath('/vendor/three/addons/libs/draco/'); _gl.setDRACOLoader(_dr);
    // one fetch + parse per GLB: Reef A and the twin share geometry and materials (every caller gets its own clone)
    const _glRaw = _gl.loadAsync.bind(_gl), _glMemo = {};
    _gl.loadAsync = function(url){ if(!_glMemo[url]) _glMemo[url] = _glRaw(url); return _glMemo[url].then(function(g){ return { scene: g.scene.clone(true) }; }); };
    const _wy = _v4Water.waterHeightAt(at.x, at.z);
    // CITY: up to four stations on water, >= 600 m apart (the first site is the search hit above)
    // LAYOUT: site 0 is the HUB (the main city). Four reef stations sit 240 m out on the four bearings, so their ~110 m footprints don't overlap.
    const _sites = [at];
    [0, 90, 180, 270].forEach(function(deg){ const a = deg / 180 * Math.PI; _sites.push({ x: at.x + Math.sin(a) * 150 * V4_U, z: at.z - Math.cos(a) * 150 * V4_U }); });
    (function(){ for(let r = 600; r <= 3600 && false; r += 200){ for(let a = 0; a < 16 && _sites.length < 4; a++){
      const x = Math.cos(a / 16 * Math.PI * 2) * r * V4_U, z = Math.sin(a / 16 * Math.PI * 2) * r * V4_U;
      if(_sites.every(function(s){ return Math.hypot(s.x - x, s.z - z) > 600 * V4_U; }) && _v4Water.isWater(x, z) && _v4Water.isWater(x + 40, z) && _v4Water.isWater(x, z + 40)) _sites.push({ x: x, z: z }); } } })();
    const _fallback = function(){ window.__reef = window.WorldReef.create({ THREE: THREE, scene: scene, U: V4_U, x: at.x, z: at.z,
      waterY: function(x, z){ return _v4Water.waterHeightAt(x, z); }, groundY: function(x, z){ return _v4T.heightAt(x, z); } }); };
    _gl.loadAsync('/assets/reef/reef-station.glb').then(function(g){ const s = g.scene; s.name = 'reef-station-glb'; s.scale.setScalar(V4_U);
      // one loaded GLB, cloned per site (shared geometry and materials)
      window.__reefSites = _sites.slice(1).map(function(p, i){ const c = g.scene.clone(true); c.name = 'reef-station-' + i; c.scale.setScalar(V4_U); c.rotation.y = i * 0.7;
        const w = _v4Water.waterHeightAt(p.x, p.z); c.position.set(p.x, (w != null ? w : 0), p.z); scene.add(c); return c; });
      // DOCK + SUBMERSIBLE: the dock runs along x, 70 m off the first station so it clears the pods; the sub floats beside it
      const _p0 = _sites[1], _w0 = _v4Water.waterHeightAt(_p0.x, _p0.z), _wy0 = (_w0 != null ? _w0 : 0);   // _p0 = station 0 (bearing 0); the hub is _sites[0]
      // ONE HARBOUR at the outer edge of the city (215 m out, past station 0), with 8 boat berths and 4 moored boats
      _gl.loadAsync('/assets/reef/reef-harbor.glb').then(function(d){ const dk = d.scene; dk.name = 'reef-harbor'; dk.scale.setScalar(V4_U);
        dk.position.set(_sites[0].x, _wy0, _sites[0].z - 235 * V4_U); scene.add(dk); })
        .catch(function(e){ console.warn('[reef] harbour failed:', e && e.message); });
      _gl.loadAsync('/assets/reef/reef-harbor-house.glb').then(function(hh){ const hse = hh.scene; hse.name = 'reef-harbor-house'; hse.scale.setScalar(V4_U);
        hse.position.set(_sites[0].x, _wy0, _sites[0].z - 212 * V4_U); scene.add(hse); })
        .catch(function(e){ console.warn('[reef] dock GLB failed:', e && e.message); });
      _gl.loadAsync('/assets/reef/reef-sub.glb').then(function(s){ const sb = s.scene; sb.name = 'reef-sub'; sb.scale.setScalar(V4_U);
        sb.position.set(_p0.x, _wy0, _p0.z + 82 * V4_U); scene.add(sb); })
        .catch(function(e){ console.warn('[reef] sub GLB failed:', e && e.message); });
      // CONNECTORS: walkways at the first station's origin (pod north -> dock, pod south -> tube station)
      _gl.loadAsync('/assets/reef/reef-walkways.glb').then(function(w){ const wk = w.scene; wk.name = 'reef-walkways'; wk.scale.setScalar(V4_U);
        wk.position.set(_p0.x, _wy0, _p0.z); scene.add(wk); })
        .catch(function(e){ console.warn('[reef] walkways GLB failed:', e && e.message); });
      // INTERIOR + ELEVATOR (in pods D and E) and the UNDERWATER TUBE to the main train station (from the station's south side).
      // Offsets match the Blender layout: the station origin is the water surface; decks are 4 m above it; the tube runs 6 m under.
      const _ph = function(name, x, y, z){ _gl.loadAsync('/assets/reef/' + name).then(function(q){ const m = q.scene; m.name = name; m.scale.setScalar(V4_U); m.position.set(x, y, z); scene.add(m); })
        .catch(function(e){ console.warn('[reef] ' + name + ' failed:', e && e.message); }); };
      _ph('reef-interior.glb', _p0.x - 16 * V4_U, _wy0 + 4 * V4_U, _p0.z - 12 * V4_U);
      _ph('reef-elevator.glb', _p0.x + 30 * V4_U, _wy0 + 4 * V4_U, _p0.z - 6 * V4_U);
      _ph('reef-tube-station.glb', _p0.x + 2 * V4_U, _wy0, _p0.z - 60 * V4_U);
      _ph('reef-tube.glb', _p0.x + 52 * V4_U, _wy0 - 6 * V4_U, _p0.z - 60 * V4_U);
      // WALKING DECKS between the city stations: a 40 m segment chained along each straight line, deck 4 m above the water
      _gl.loadAsync('/assets/reef/reef-deck-segment.glb').then(function(sg){ const segSrc = sg.scene;
        for(let i = 0; i + 1 < 0; i++){ const A = _sites[i], B = _sites[i + 1], dx = B.x - A.x, dz = B.z - A.z, D = Math.hypot(dx, dz), n = Math.max(1, Math.floor(D / (40 * V4_U)));   // OFF: stations connect to the HUB by spokes (below), not to each other
          for(let k = 0; k < n; k++){ const t = (k + 0.5) / n, px = A.x + dx * t, pz = A.z + dz * t, w = _v4Water.waterHeightAt(px, pz), s = segSrc.clone(true);
            s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-dz, dx); s.position.set(px, (w != null ? w : _wy0) + 4 * V4_U, pz); s.name = 'reef-deck-' + i + '-' + k; scene.add(s); } } })
        .catch(function(e){ console.warn('[reef] deck segments failed:', e && e.message); });
      // UNDERSEA TRAIN LINE (2026-10-16, owner sketch): from the hub's underwater stop (22 m east of the hub, under the elevator) along the
      // owner's route (REEF_ROUTE bends) to the REEF LINE SHORE station on the mainland. Tiles 6 m under the water, 2 m under the ground on land;
      // the K9 arched glass tube tiles every 18 m (instanced, one draw per mesh part), the K9b shore portal where it leaves the sea.
      // A white capsule train shuttles inside it. ?glasstube=0 = the old reef-tube.glb tiles.
      const reefLine = function(START){
        const P = [START].concat(REEF_ROUTE, [REEF_SHORE]);
        const tileY = function(x, z){ const w = _v4Water.waterHeightAt(x, z); return w != null ? w - 6 * V4_U : _v4T.heightAt(x, z) - 2 * V4_U; };
        const legs = []; let TD = 0;
        for(let i = 0; i + 1 < P.length; i++){ const dx = P[i + 1].x - P[i].x, dz = P[i + 1].z - P[i].z, L = Math.hypot(dx, dz); legs.push({ a: P[i], dx: dx, dz: dz, L: L, s0: TD }); TD += L; }
        const at = function(s){ s = Math.max(0, Math.min(TD - 1e-3, s)); let g = legs[0]; for(let i = 0; i < legs.length; i++){ if(s >= legs[i].s0) g = legs[i]; }
          const t = (s - g.s0) / g.L; return { x: g.a.x + g.dx * t, z: g.a.z + g.dz * t, yaw: Math.atan2(g.dx, g.dz) }; };
        const STEP = 18 * V4_U, N = Math.max(1, Math.ceil(TD / STEP)), tiles = [];
        let shoreK = -1;
        for(let k = 0; k < N; k++){ const p = at((k + 0.5) * TD / N); p.y = tileY(p.x, p.z); tiles.push(p); if(shoreK < 0 && k > 0 && _v4Water.waterHeightAt(p.x, p.z) == null) shoreK = k; }
        window.__reefLine = { length_m: Math.round(TD / V4_U), tiles: N, at: at, total: TD, tileY: tileY };
        window.__reefShore = REEF_SHORE;
        const _oldTube = function(){ _gl.loadAsync('/assets/reef/reef-tube.glb').then(function(tg){ const tsrc = tg.scene;
          for(let k = 0; k < N; k += 3){ const p = tiles[k], s = tsrc.clone(true); s.scale.setScalar(V4_U); s.rotation.y = p.yaw - Math.PI / 2; s.position.set(p.x, p.y, p.z); s.name = 'reef-tube-' + k; _sceneW.add(s); } })
          .catch(function(e){ console.warn('[reef] tube line failed:', e && e.message); }); };
        if(/[?&]glasstube=0/.test(location.search)) _oldTube();
        else Promise.all([_gl.loadAsync('/assets/kits/shaddai_transit_kit_v01.glb'), _gl.loadAsync('/assets/kits/shaddai_water_link_v01.glb').catch(function(){ return null; })]).then(function(r){
          const tile = r[0].scene.getObjectByName('glass_tube_18m'); if(!tile){ _oldTube(); return; }
          const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(V4_U, V4_U, V4_U), p3 = new THREE.Vector3();
          tile.updateMatrixWorld(true); tile.traverse(function(src){ if(!src.isMesh) return; const rel = new THREE.Matrix4().copy(tile.matrixWorld).invert().multiply(src.matrixWorld);
            // sleek glass pass (2026-12-03): the kit's glass gets a polished physical finish
            // (subtle tint, clean env reflections, clearcoat sheen; no transmission cost) and
            // the frame metal a polished rim finish — same geometry, same draw count.
            const sleek = function(m){ if(!m) return m; if(m.name === 'glass_tube') return new THREE.MeshPhysicalMaterial({ color: 0xbfe9f7, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0, envMapIntensity: 1.7, clearcoat: 0.6, clearcoatRoughness: 0.08, depthWrite: false, side: THREE.DoubleSide });
              if(m.name === 'shaddai_body'){ const c = m.clone(); c.roughness = 0.3; c.metalness = 0.8; c.envMapIntensity = 1.25; return c; } return m; };
            const mat = Array.isArray(src.material) ? src.material.map(sleek) : sleek(src.material);
            const im = new THREE.InstancedMesh(src.geometry, mat, N); im.name = 'reef-glass-tube-' + src.name; im.frustumCulled = false;
            for(let k = 0; k < N; k++){ const p = tiles[k]; q.setFromAxisAngle(Y, p.yaw); p3.set(p.x, p.y, p.z); m4.compose(p3, q, sc).multiply(rel); im.setMatrixAt(k, m4); }
            _sceneW.add(im); });
          const portal = r[1] && r[1].scene.getObjectByName('shore_portal');
          if(portal && shoreK > 0){ const p = tiles[shoreK], sp = portal.clone(true); sp.scale.setScalar(V4_U); sp.rotation.y = p.yaw + Math.PI;
            const w0 = _v4Water.waterHeightAt(tiles[shoreK - 1].x, tiles[shoreK - 1].z); sp.position.set(p.x, (w0 != null ? w0 : _v4T.heightAt(p.x, p.z)), p.z); sp.name = 'reef-shore-portal'; _sceneW.add(sp); }
        }).catch(function(e){ console.warn('[reef] glass tube failed, old tube:', e && e.message); _oldTube(); });
        // REEF LINE SHORE station on the mainland end (J here: Colosseum subway / Reef City / Reef Twin)
        _gl.loadAsync('/assets/reef/reef-tube-station.glb').then(function(ts){ const t2 = ts.scene; t2.name = 'reef-shore-station'; t2.scale.setScalar(V4_U);
          const L = legs[legs.length - 1]; t2.rotation.y = Math.atan2(-L.dz, L.dx); t2.position.set(REEF_SHORE.x, _v4T.heightAt(REEF_SHORE.x, REEF_SHORE.z) + 1 * V4_U, REEF_SHORE.z); _sceneW.add(t2); })
          .catch(function(e){ console.warn('[reef] shore station failed:', e && e.message); });
        // the glass stop alone vanished on the beach (headless shot 2026-10-16): the ocean realm's K8 station canopy marks the shore station from afar
        _gl.loadAsync('/assets/kits/shaddai_station_ocean_v01.glb').then(function(q){ const c = q.scene; c.name = 'reef-shore-canopy'; c.scale.setScalar(V4_U);
          const L = legs[legs.length - 1]; c.rotation.y = Math.atan2(L.dx, L.dz); c.position.set(REEF_SHORE.x, _v4T.heightAt(REEF_SHORE.x, REEF_SHORE.z), REEF_SHORE.z); _sceneW.add(c); })
          .catch(function(e){ console.warn('[reef] shore canopy failed:', e && e.message); });
        // THE TRAIN: three coupled white capsule cars (60 m) with a cyan window band, shuttling end to end with a 12 s dwell at each station
        (function reefTrain(){ if(/[?&]reeftrain=0\b/.test(location.search)) return;
          const g = new THREE.Group(); g.name = 'reef-train'; const mBody = new THREE.MeshStandardMaterial({ color: 0xf2f5f8, metalness: 0.55, roughness: 0.25 }),
            mWin = new THREE.MeshStandardMaterial({ color: 0x0a1a22, emissive: 0x66f0ff, emissiveIntensity: 0.9 }), mGold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, emissive: 0xe8c45c, emissiveIntensity: 0.4 });
          const body = new THREE.CapsuleGeometry(1.7 * V4_U, 16 * V4_U, 6, 16); body.rotateX(Math.PI / 2);
          const band = new THREE.BoxGeometry(3.5 * V4_U, 0.7 * V4_U, 15 * V4_U), skid = new THREE.BoxGeometry(1.2 * V4_U, 0.3 * V4_U, 18 * V4_U);
          for(let c = -1; c <= 1; c++){ const z0 = c * 20 * V4_U; const b = new THREE.Mesh(body, mBody); b.position.set(0, 2.2 * V4_U, z0); g.add(b);
            const w = new THREE.Mesh(band, mWin); w.position.set(0, 2.6 * V4_U, z0); g.add(w); const s = new THREE.Mesh(skid, mGold); s.position.set(0, 0.35 * V4_U, z0); g.add(s); }
          _sceneW.add(g); window.__reefTrain = g;
          const V = 45 * V4_U, DWELL = 12; let s = 0, dir = 1, wait = DWELL, t0 = performance.now();
          (function tick(){ requestAnimationFrame(tick); const now = performance.now(), dt = Math.min(0.1, (now - t0) / 1000); t0 = now;
            if(!_BG_LOOPS_FORCE && g.visible === false) return;   // WAVE4 C-3: the reef cull above already hides the train beyond 1.6 km — don't move what isn't drawn (t0 already reset, so it resumes cleanly; ?reefcull=0 keeps it always visible = always running)
            if(wait > 0) wait -= dt; else { s += dir * V * dt; if(s >= TD - 30 * V4_U){ s = TD - 30 * V4_U; dir = -1; wait = DWELL; } if(s <= 30 * V4_U){ s = 30 * V4_U; dir = 1; wait = DWELL; } }
            const p = at(s); g.position.set(p.x, tileY(p.x, p.z), p.z); g.rotation.y = p.yaw; })(); })();
        console.log('[reef] undersea line -> shore: ' + Math.round(TD / V4_U) + ' m, ' + N + ' glass tiles, portal at tile ' + shoreK); };
      // CENTRAL TOWER in the middle of the city: at the first station's origin, base on the water, rising ~100 m
      // OFF: the cone tower was placed in the middle of the sets. Kept as an asset for the city buildings later (?tower=1 shows it).
      if(/[?&]tower=1\b/.test(location.search)) _gl.loadAsync('/assets/reef/reef-tower.glb').then(function(tw){ const tower = tw.scene; tower.name = 'reef-tower'; tower.scale.setScalar(V4_U);
        tower.position.set(_p0.x, _wy0, _p0.z); scene.add(tower); })
        .catch(function(e){ console.warn('[reef] tower GLB failed:', e && e.message); });
      // THE RING AROUND THE TOWER: homes (S, M, L), the water shop and the dome, each on a walking spoke from the tower (75 m out)
      const _ring = [];   // superseded by the four sets below
      _ring.forEach(function(it){ const a = it[1] / 180 * Math.PI, R = 75 * V4_U, x = _p0.x + Math.sin(a) * R, z = _p0.z - Math.cos(a) * R;
        _gl.loadAsync('/assets/reef/' + it[0]).then(function(q){ const m = q.scene; m.name = it[0]; m.scale.setScalar(V4_U); m.position.set(x, _wy0 + 4 * V4_U, z); scene.add(m); })
          .catch(function(e){ console.warn('[reef] ' + it[0] + ' failed:', e && e.message); });
      });
      // the spokes: deck segments from the tower's base out to each building
      _gl.loadAsync('/assets/reef/reef-deck-segment.glb').then(function(sg){ const segSrc = sg.scene;
        _ring.forEach(function(it, si){ const a = it[1] / 180 * Math.PI, R = 75 * V4_U, ex = _p0.x + Math.sin(a) * R, ez = _p0.z - Math.cos(a) * R, dx = ex - _p0.x, dz = ez - _p0.z, n = 2;
          for(let k = 0; k < n; k++){ const t = (k + 0.5) / n, px = _p0.x + dx * t, pz = _p0.z + dz * t, s = segSrc.clone(true);
            s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-dz, dx); s.position.set(px, _wy0 + 4 * V4_U, pz); s.name = 'reef-spoke-' + si + '-' + k; scene.add(s); } }); })
        .catch(function(e){ console.warn('[reef] spokes failed:', e && e.message); });
      // FOUR SETS AROUND THE TOWER: each set is the five buildings (home S, shop, dome, home M, home L) in a row 75 m out on its
      // own bearing (0, 90, 180, 270 deg). Each set gets one spoke from the tower and a 48 m walkway along its row.
      const _sets = [0, 90, 180, 270];
      const _row = [['reef-home-M.glb', -22], ['reef-shop.glb', 0], ['reef-dome.glb', 22]];   // metres sideways from the set centre: three buildings per set
      const _sp = function(a){ return { x: _sites[0].x + Math.sin(a) * 66 * V4_U, z: _sites[0].z - Math.cos(a) * 66 * V4_U }; };   // the sets ring the HUB at 100 m (clears the 1.6x hub)
      // Seat set buildings by their real GLB bbox onto the local deck (2026-12-05 audit:
      // origin placement floated shells ~0.6 m over their discs, the dome interior poked
      // ~5 m through its shell, and every set used station-0's water height).
      const _seatDeck = function(m, x, z, a){ m.scale.setScalar(V4_U); m.rotation.y = a; m.position.set(x, 0, z); m.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(m); const w = _v4Water.waterHeightAt(x, z); const deckY = (w != null ? w : _wy0) + 4 * V4_U;
        m.position.y = deckY - bb.min.y; return bb; };
      /* REEF SHELL DETAIL (2026-12-05 building-detail pass): exterior finish
       * lives in world-reef-shell-detail.js (bbox-measured collars/ribs/
       * thresholds); loaded once, applied after each shell seats. */
      const _reefDetailReady = _loadScript('/world-reef-shell-detail.js?v=20261205a').catch(function(e){ console.warn('[reef] shell detail module failed:', e && e.message); });
      const _reefShellDetail = function(parent, m, file, ox, oz, a){ _reefDetailReady.then(function(){ const RD = window.WorldReefShellDetail; if(RD) RD.build(THREE, parent, m, file, ox, oz, a, V4_U); }); };
      _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), sx = Math.cos(a), sz = Math.sin(a);   // sideways unit vector along the row
        _row.forEach(function(it){ const ox = c0.x + sx * it[1] * V4_U, oz = c0.z + sz * it[1] * V4_U;
          _gl.loadAsync('/assets/reef/' + it[0]).then(function(q){ const m = q.scene; m.name = 'set' + si + '-' + it[0]; _seatDeck(m, ox, oz, a); scene.add(m); _reefShellDetail(scene, m, it[0], ox, oz, a); })
            .catch(function(e){ console.warn('[reef] ' + it[0] + ' failed:', e && e.message); });
          // the dome's INTERIOR (the living room from the reference: skylight, sunken sofa, glass walls) inside the dome
          if(it[0] === 'reef-dome.glb') _gl.loadAsync('/assets/reef/reef-interior.glb').then(function(q){ const m = q.scene; m.name = 'set' + si + '-dome-interior';
            m.scale.setScalar(V4_U); m.updateMatrixWorld(true); const ib = new THREE.Box3().setFromObject(m); const ih = ib.max.y - ib.min.y;
            if(ih > 30 * V4_U) m.scale.multiplyScalar((30 * V4_U) / ih);   // fit under the dome shell
            _seatDeck(m, ox, oz, a); scene.add(m); })
            .catch(function(e){ console.warn('[reef] dome interior failed:', e && e.message); }); });
      });
      _gl.loadAsync('/assets/reef/reef-deck-segment.glb').then(function(sg){ const segSrc = sg.scene;
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), dx = c0.x - _sites[0].x, dz = c0.z - _sites[0].z, sx = Math.cos(a), sz = Math.sin(a);
          const nS = Math.ceil(Math.hypot(dx, dz) / (40 * V4_U));   // enough 40 m segments to cover the spoke with no gaps
          for(let k = 0; k < 0; k++){   // OFF: replaced by continuous bridges (reefSpan) const t = (k + 0.5) / nS, s = segSrc.clone(true); s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-dz, dx);
            s.position.set(_sites[0].x + dx * t, _wy0 + 4 * V4_U, _sites[0].z + dz * t); s.name = 'spoke' + si + '-' + k; scene.add(s); }
          for(let k = 0; k < 0; k++){ const t = (k + 0.5) / 2 - 0.5, s = segSrc.clone(true); s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-sz, sx);
            s.position.set(c0.x + sx * t * 48 * V4_U, _wy0 + 4 * V4_U, c0.z + sz * t * 48 * V4_U); s.name = 'row' + si + '-' + k; scene.add(s); }
        }); }).catch(function(e){ console.warn('[reef] spokes failed:', e && e.message); });
      // HUB SPOKES: a walking deck from the hub out to each reef station (240 m, six 40 m segments per spoke)
      _gl.loadAsync('/assets/reef/reef-glass-bridge.glb').then(function(sg){ const segSrc = sg.scene, H = _sites[0];   // hub spokes are glass bridges too (one connection language)
        _sites.slice(1).forEach(function(st, si){ const dx = st.x - H.x, dz = st.z - H.z, n = 0;
          for(let k = 0; k < n; k++){ const t = (k + 0.5) / n, s = segSrc.clone(true); s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-dz, dx);
            const w = _v4Water.waterHeightAt(H.x + dx * t, H.z + dz * t); s.position.set(H.x + dx * t, (w != null ? w : _wy0) + 4 * V4_U, H.z + dz * t); s.name = 'hub-spoke' + si + '-' + k; scene.add(s); } }); })
        .catch(function(e){ console.warn('[reef] hub spokes failed:', e && e.message); });
      // MAIN CITY HUB at the centre (site 0): the black domes with gold rings, gold temple pavilions and white walkways
      // HUB ATRIUM: the interior (glass dome, spire core, teal pool, planters) sits inside the hub at its centre
      _gl.loadAsync('/assets/reef/reef-atrium.glb').then(function(at2){ const atr = at2.scene; atr.name = 'reef-atrium'; atr.scale.setScalar(V4_U);
        const aw = _v4Water.waterHeightAt(_sites[0].x, _sites[0].z); atr.position.set(_sites[0].x, (aw != null ? aw : 0) + 4 * V4_U, _sites[0].z); scene.add(atr); })
        .catch(function(e){ console.warn('[reef] atrium failed:', e && e.message); });
      _gl.loadAsync('/assets/reef/reef-city-hub.glb').then(function(hb){ const hub = hb.scene; hub.name = 'reef-city-hub'; hub.scale.setScalar(V4_U);   // the focal city: 1.6x, its plaza at deck height (+4 m) so the walkways meet the spokes
        const hw = _v4Water.waterHeightAt(_sites[0].x, _sites[0].z); hub.position.set(_sites[0].x, (hw != null ? hw : 0) + 4 * V4_U, _sites[0].z); scene.add(hub); window.__reefHubPos = _sites[0]; })
        .catch(function(e){ console.warn('[reef] hub GLB failed:', e && e.message); });
      // SET RING WALKWAYS: a walkway chord between each pair of neighbouring sets (N-E, E-S, S-W, W-N), so the four sets join each other and the hub
      _gl.loadAsync('/assets/reef/reef-glass-bridge.glb').then(function(sg){ const segSrc = sg.scene;   // glass bridges join the sets (as in the connection references)
        [[0, 90], [90, 180], [180, 270], [270, 0]].forEach(function(pair){ const A = _sp(pair[0] / 180 * Math.PI), B = _sp(pair[1] / 180 * Math.PI), dx = B.x - A.x, dz = B.z - A.z, n = 0;   // OFF: replaced by continuous bridges (reefSpan)
          for(let k = 0; k < n; k++){ const t = (k + 0.5) / n, s = segSrc.clone(true); s.scale.setScalar(V4_U); s.rotation.y = Math.atan2(-dz, dx);
            const px = A.x + dx * t, pz = A.z + dz * t, w = _v4Water.waterHeightAt(px, pz); s.position.set(px, (w != null ? w : _wy0) + 4 * V4_U, pz); s.name = 'set-ring-' + pair[0] + '-' + k; scene.add(s); } }); })
        .catch(function(e){ console.warn('[reef] set ring failed:', e && e.message); });
      // DOORS: one at each building in the sets (home, shop, dome), 8 m in front of it on the hub side, facing the hub
      _gl.loadAsync('/assets/reef/reef-door.glb').then(function(dq){ const dsrc = dq.scene;
        dsrc.traverse(function(o){ if(o.isMesh && o.material && o.material.name === 'CleanGlass'){ o.material = o.material.clone(); o.material.opacity = 0.9; o.material.color.set(0x1d6a7a); o.material.emissive = new THREE.Color(0x0a3542); o.material.emissiveIntensity = 0.9; o.material.roughness = 0.2; } });   // door leaf reads: shipped glass alpha 0.35 vanished against the white shells (C6)
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), tx = -Math.sin(a), tz = Math.cos(a), sx = Math.cos(a), sz = Math.sin(a);
          _row.forEach(function(it){ const bx = c0.x + sx * it[1] * V4_U, bz = c0.z + sz * it[1] * V4_U, d = dsrc.clone(true);
            d.scale.setScalar(V4_U); const _edge = it[0] === 'reef-shop.glb' ? 2.6 : 11.5; d.position.set(bx + tx * _edge * V4_U, _wy0 + 4 * V4_U, bz + tz * _edge * V4_U); d.rotation.y = Math.atan2(-tx, -tz); d.name = 'door-' + si + '-' + it[0]; scene.add(d); }); }); })
        .catch(function(e){ console.warn('[reef] doors failed:', e && e.message); });
      // REEF HOME DEEDS + REST POINTS (2026-11-28): each set's home-M and dome are buyable lots (home:reef-a:<0..7>,
      // backend/home-deed-routes.js REEF_HOME_LOTS; same 2500-Spark price as town homes). Door points are rotated into
      // world coords (the sets live on the yaw pivot); lots register in __reefHomeLots, which world-home-deeds.js
      // merges with the town lots (realm-kits overwrites __homeLots, so reef lots live apart). Beds = rest points.
      const _reefLots = function(hub, yaw, stationId, spFn){ const lots = window.__reefHomeLots = window.__reefHomeLots || [];
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = spFn(a), sx = Math.cos(a), sz = Math.sin(a), tx = -Math.sin(a), tz = Math.cos(a);
          [['reef-home-M.glb', -22], ['reef-dome.glb', 22]].forEach(function(it, hi){ const bx = c0.x + sx * it[1] * V4_U, bz = c0.z + sz * it[1] * V4_U;
            const door = _rotAbout({ x: bx + tx * 11.5 * V4_U, z: bz + tz * 11.5 * V4_U }, hub, yaw), ctr = _rotAbout({ x: bx, z: bz }, hub, yaw);
            const id = 'home:' + stationId + ':' + (si * 2 + hi);
            if(!lots.some(function(l){ return l.id === id; })) lots.push({ id: id, realm: 'reef', x: door.x, z: door.z });
            const WS = window.WorldSurvival; if(WS && WS.registerRestPoint) WS.registerRestPoint({ id: id, kind: 'realm-bed', name: 'Reef home (rest house)', x: door.x, z: door.z, r: 3.2 * V4_U, spawn: { x: door.x, z: door.z, y: _wy0 + 4 * V4_U, yMode: 'floor', face: { x: ctr.x, z: ctr.z } } }); }); }); };
      // REEF HOME INTERIORS (2026-11-28): furnish home-M + dome insides with the K12 furniture kit
      // (world-reef-interiors.js); exteriors/doors/decks/deed lots untouched. ?reeffurnish=0 = bare shells.
      const _reefIntReady = _loadScript('/world-reef-interiors.js?v=20261206a').catch(function(e){ console.warn('[reef] interiors module failed:', e && e.message); });
      // FURNISHED GATING (2026-11-28): each home carries its deed id; world-reef-interiors dresses it only
      // when the deed is furnished (unfurnished = bare shell). Walls: home/dome/shop shells get OBB colliders.
      const _dressReefHomes = function(parent, hub, yaw, stationId, spFn, y){ _reefIntReady.then(function(){ const RI = window.WorldReefInteriors; if(!RI) return;
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = spFn(a), sx = Math.cos(a), sz = Math.sin(a);
          [['home', -22], ['dome', 22]].forEach(function(it, hi){ RI.dressHome({ THREE: THREE, parent: parent,
            centre: { x: c0.x + sx * it[1] * V4_U, z: c0.z + sz * it[1] * V4_U }, y: y, a: a, type: it[0],
            homeId: 'home:' + stationId + ':' + (si * 2 + hi),
            hub: hub, yaw: yaw, stationId: stationId, setIndex: si, U: V4_U,
            loadFurniture: function(){ const F = window.SHADDAI_FURNITURE; if(!F || F.kinds.length || F._p) return; try{ F.load(THREE, GLTFLoader); }catch(e){} } }); });
          if (RI.dressShop) RI.dressShop({ THREE: THREE, parent: parent,
            centre: { x: c0.x, z: c0.z }, y: y, a: a,
            hub: hub, yaw: yaw, stationId: stationId, setIndex: si, U: V4_U,
            loadFurniture: function(){ const F = window.SHADDAI_FURNITURE; if(!F || F.kinds.length || F._p) return; try{ F.load(THREE, GLTFLoader); }catch(e){} } });
          [['home', -22], ['shop', 0], ['dome', 22]].forEach(function(it){ RI.registerWalls({
            centre: { x: c0.x + sx * it[1] * V4_U, z: c0.z + sz * it[1] * V4_U }, y: y, a: a, type: it[0],
            hub: hub, yaw: yaw, stationId: stationId, setIndex: si, U: V4_U }); }); }); }); };
      _reefLots(_sites[0], YAW_A, 'reef-a', _sp);
      _dressReefHomes(scene, _sites[0], YAW_A, 'reef-a', _sp, _wy0 + 4 * V4_U);
      // CONTINUOUS BRIDGES: one bridge per connection, built to its exact length from start to end (no chained-segment gaps).
      // Local +X runs along the bridge; the deck top is at y. The walkability registry reads each bridge's length from userData.
      const _bdeck = new THREE.MeshPhysicalMaterial({ color: 0xbfe8f5, transparent: true, opacity: 0.45, roughness: 0.05 });
      const _bglow = new THREE.MeshBasicMaterial({ color: 0x4fe3ff });
      const _brail = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.35 });
      const _btrim = new THREE.MeshStandardMaterial({ color: 0xe9f2f7, roughness: 0.42, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      let _bn = 0, _trimSeq = 0;
      window.reefSpan = function(ax, az, bx, bz, y, name){ const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if(L < 1e-3) return;
        const g = new THREE.Group(); g.name = name || ('span-' + (_bn++));
        const deck = new THREE.Mesh(new THREE.BoxGeometry(L, 0.5 * V4_U, 4 * V4_U), _bdeck); deck.position.y = -0.25 * V4_U; g.add(deck);
        // Junction trim (2026-12-05): rails/glow stop at low end pads instead of crossing
        // intersecting spans; pads cover deck overlaps at T/ring junctions. The deck and
        // userData.len stay full-length, so reefWalk support is unchanged.
        const padLen = Math.min(2.7 * V4_U, L * 0.30), railLen = L - 2 * padLen;
        for(const s of [-1, 1]){ const strip = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.06 * V4_U, 0.12 * V4_U), _bglow); strip.position.set(0, 0.03 * V4_U, s * 1.98 * V4_U); g.add(strip);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 1.0 * V4_U, 0.1 * V4_U), _brail); rail.position.set(0, 0.5 * V4_U, s * 2.0 * V4_U); g.add(rail); }
        const trim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), _btrim, 6); trim.name = 'reef-span-junction-trim';
        const tm4 = new THREE.Matrix4(), tq = new THREE.Quaternion(), padY = 0.06 * V4_U + ((_trimSeq++) % 7) * 0.003 * V4_U;
        [-1, 1].forEach(function(e, ei){ tm4.compose(new THREE.Vector3(e * (L / 2 - padLen / 2), padY, 0), tq, new THREE.Vector3(padLen, 0.12 * V4_U, 4.5 * V4_U)); trim.setMatrixAt(ei, tm4); });
        [-1, 1].forEach(function(e, ei){ [-1, 1].forEach(function(s, si){ tm4.compose(new THREE.Vector3(e * railLen / 2, 0.5 * V4_U, s * 2.0 * V4_U), tq, new THREE.Vector3(0.18 * V4_U, 1.0 * V4_U, 0.18 * V4_U)); trim.setMatrixAt(2 + ei * 2 + si, tm4); }); });
        trim.instanceMatrix.needsUpdate = true; g.add(trim);
        g.userData.len = L; g.position.set((ax + bx) / 2, y, (az + bz) / 2); g.rotation.y = Math.atan2(-dz, dx); scene.add(g); return g; };
      const _ry = _wy0 + 4 * V4_U, _H = _sites[0];
      // LAYOUT (matches the Blender reef view): front walkway 13 m toward the hub from each set, ends at +-34 m; hub spoke from the plaza edge (44 m);
      // set ring joins the nearest ends of neighbouring front walkways; station spoke from the plaza edge to the station's hub-side edge (110 m).
      const _fw = _sets.map(function(deg){ const a = deg / 180 * Math.PI, c0 = _sp(a), ux = Math.sin(a), uz = -Math.cos(a), lx = Math.cos(a), lz = Math.sin(a);
        const fc = { x: c0.x - ux * 13 * V4_U, z: c0.z - uz * 13 * V4_U };
        return { fc: fc, u: { x: ux, z: uz }, a: { x: fc.x - lx * 34 * V4_U, z: fc.z - lz * 34 * V4_U }, b: { x: fc.x + lx * 34 * V4_U, z: fc.z + lz * 34 * V4_U } }; });
      _fw.forEach(function(f, si){ reefSpan(_H.x + f.u.x * 44 * V4_U, _H.z + f.u.z * 44 * V4_U, f.fc.x, f.fc.z, _ry, 'spoke-' + si);   // hub -> front walkway
        reefSpan(f.a.x, f.a.z, f.b.x, f.b.z, _ry, 'row-' + si); });                                                                     // front walkway
      // SHOP SPANS: the water shop sits 13 m behind its front walkway with only a 4 m shell —
      // a short deck from the walkway centreline to the shop door (2.6 m) so the shop is reachable on foot.
      _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), tx = -Math.sin(a), tz = Math.cos(a);
        reefSpan(c0.x + tx * 13 * V4_U, c0.z + tz * 13 * V4_U, c0.x + tx * 2.6 * V4_U, c0.z + tz * 2.6 * V4_U, _ry, 'span-shop-' + si); });
      [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(function(p, i){ const A = [_fw[p[0]].a, _fw[p[0]].b], B = [_fw[p[1]].a, _fw[p[1]].b]; let best = null, bd = 1e18;
        A.forEach(function(q){ B.forEach(function(r){ const d = Math.hypot(q.x - r.x, q.z - r.z); if(d < bd){ bd = d; best = [q, r]; } }); });
        reefSpan(best[0].x, best[0].z, best[1].x, best[1].z, _ry, 'set-ring-' + i); });                                                  // set ring
      _sites.slice(1).forEach(function(st, si){ const dx = st.x - _H.x, dz = st.z - _H.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
        reefSpan(_H.x + ux * 44 * V4_U, _H.z + uz * 44 * V4_U, _H.x + ux * 110 * V4_U, _H.z + uz * 110 * V4_U, _ry, 'span-st-' + si); });   // hub -> station
      // INTERIORS: the home and the water shop in each set get their rooms (the same footprint as the exterior)
      _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), sx = Math.cos(a), sz = Math.sin(a);
        [['reef-int-home.glb', -22], ['reef-int-shop.glb', 0]].forEach(function(it){ _gl.loadAsync('/assets/reef/' + it[0]).then(function(q){ const m = q.scene; m.name = 'int-' + si + '-' + it[0];
          m.scale.setScalar(V4_U); m.position.set(c0.x + sx * it[1] * V4_U, _ry, c0.z + sz * it[1] * V4_U); m.rotation.y = a; scene.add(m); })
          .catch(function(e){ console.warn('[reef] interior ' + it[0] + ' failed:', e && e.message); }); }); });
      // STATION LOUNGE: one lounge room in the middle of each reef station (on its deck)
      _sites.slice(1).forEach(function(st, si){ _gl.loadAsync('/assets/reef/reef-int-lounge.glb').then(function(q){ const m = q.scene; m.name = 'lounge-' + si;
        m.scale.setScalar(V4_U); m.position.set(st.x, _wyAt(st.x, st.z) + 4 * V4_U, st.z); scene.add(m); })
        .catch(function(e){ console.warn('[reef] lounge failed:', e && e.message); }); });
      // CENTRAL ELEVATOR at the hub (22 m off the spire): from the plaza deck down to an underwater stop for the train and the water ships
      _gl.loadAsync('/assets/reef/reef-elevator.glb').then(function(e){ const el = e.scene; el.name = 'hub-elevator'; el.scale.setScalar(V4_U);
        el.position.set(_sites[0].x + 22 * V4_U, _ry, _sites[0].z); scene.add(el); })
        .catch(function(e){ console.warn('[reef] hub elevator failed:', e && e.message); });
      _gl.loadAsync('/assets/reef/reef-tube-station.glb').then(function(t){ const ts = t.scene; ts.name = 'hub-underwater-stop'; ts.scale.setScalar(V4_U);
        ts.position.set(_sites[0].x + 22 * V4_U, _ry - 9.9 * V4_U, _sites[0].z); scene.add(ts); })   // GLB tube centre (+3.5 m) aligned to the line tube centre (water-2.4 m); 2026-12-05 real-kit measure
        .catch(function(e){ console.warn('[reef] hub underwater stop failed:', e && e.message); });
      // WATER SHOP MENU: press E near a water shop (one per set) for its stock (WorldShops, Sparks in a closed loop)
      (function reefShopUI(){ if(!window.WorldShops || !window.ShdSparks) return;
        const shopAt = []; _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _rotAbout(_sp(a), _sites[0], YAW_A); shopAt.push({ x: c0.x, z: c0.z, si: si }); });
        const shops = {}; const panel = document.createElement('div'); panel.id = 'reefShopPanel';
        panel.style.cssText = 'position:fixed;right:18px;top:90px;width:270px;max-height:60vh;overflow:auto;z-index:70;background:rgba(6,8,11,.92);border:1px solid #e8c45c;color:#fff;font:13px system-ui,sans-serif;padding:12px;display:none;border-radius:8px';
        document.body.appendChild(panel); let open = null;
        function shopFor(si){ if(!shops[si]) shops[si] = window.WorldShops.create({ key: 'reef-water-' + si, type: 'storefront', seed: si + 1 }); return shops[si]; }
        function draw(){ if(open == null){ panel.style.display = 'none'; return; } const s = shopFor(open); panel.style.display = 'block';
          panel.innerHTML = '<div style="color:#e8c45c;font-weight:700;letter-spacing:.12em">WATER SHOP ' + (open + 1) + '</div>' +
            s.stock().map(function(it){ return '<div style="display:flex;justify-content:space-between;align-items:center;margin:6px 0"><span>' + it.name + '</span><button data-id="' + it.id + '" style="background:#00ff9c;color:#06080b;border:0;padding:3px 8px;border-radius:4px;cursor:pointer">' + it.price + ' Sparks</button></div>'; }).join('') +
            '<div style="margin-top:8px;color:#888">E to close</div>';
          panel.querySelectorAll('button').forEach(function(b){ b.onclick = function(){ s.buy(b.dataset.id); draw(); }; }); }
        addEventListener('keydown', function(e){ if(e.code !== 'KeyE' || e.repeat) return;
          if(open != null){ open = null; draw(); return; }
          let best = null, bd = 1e9; shopAt.forEach(function(p){ const d = Math.hypot(playerPos.x - p.x, playerPos.z - p.z); if(d < bd){ bd = d; best = p; } });
          if(best && bd < 20 * V4_U){ open = best.si; draw(); } });
      })();
      // HUB MISSION BOARD (placeholder for agent missions): press M near the hub to see the mission slots. Missions come from window.__hubMissions
      (function reefHubBoard(){ const hub = _sites[0]; const panel = document.createElement('div'); panel.id = 'reefHubBoard';
        panel.style.cssText = 'position:fixed;left:18px;top:90px;width:280px;z-index:70;background:rgba(6,8,11,.92);border:1px solid #00ff9c;color:#fff;font:13px system-ui,sans-serif;padding:12px;display:none;border-radius:8px';
        document.body.appendChild(panel); let open = false;
        function draw(){ panel.style.display = open ? 'block' : 'none'; if(!open) return; const list = window.__hubMissions || [];
          panel.innerHTML = '<div style="color:#00ff9c;font-weight:700;letter-spacing:.12em">HUB MISSION BOARD</div>' +
            (list.length ? list.map(function(m){ return '<div style="margin:6px 0">' + m.title + '</div>'; }).join('') :
            '<div style="margin:8px 0;color:#aaa">No missions posted yet. Agents will post missions here.</div>') + '<div style="margin-top:8px;color:#888">M to close</div>'; }
        addEventListener('keydown', function(e){ if(e.code !== 'KeyM' || e.repeat) return;
          if(open){ open = false; draw(); return; }
          if(Math.hypot(playerPos.x - hub.x, playerPos.z - hub.z) < 60 * V4_U){ open = true; draw(); } });
      })();
      // WATER FERRY: runs back and forth between the hub and station 0, 8 m off the walkway, bobbing on the water
      (function reefFerry(){ const H = _sites[0], S = _sites[1]; let ferry = null;
        _gl.loadAsync('/assets/reef/reef-ferry.glb').then(function(f){ ferry = f.scene; ferry.name = 'reef-ferry'; ferry.scale.setScalar(V4_U); scene.add(ferry); })
          .catch(function(e){ console.warn('[reef] ferry failed:', e && e.message); });
        const L = Math.hypot(S.x - H.x, S.z - H.z), ux = (S.x - H.x) / L, uz = (S.z - H.z) / L, px = -uz, pz = ux, SPEED = 6 * V4_U, END = 44 * V4_U;   // runs from the plaza edge (44 m) to the station's hub-side edge (~110 m from the hub)
        let s = END, dir = 1, t0 = performance.now();
        const FERRY_GATE_R2 = Math.pow(1600 * V4_U, 2);   // WAVE4 C-3: same 1.6 km radius the reef cull uses
        (function tick(){ requestAnimationFrame(tick); if(!ferry) return;
          const now = performance.now(), dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
          if(!_BG_LOOPS_FORCE){ const fdx = playerPos.x - ferry.position.x, fdz = playerPos.z - ferry.position.z; if(fdx * fdx + fdz * fdz > FERRY_GATE_R2) return; }   // WAVE4 C-3: the ferry is pure scenery (nothing reads its position) — freeze it while the player is beyond the reef cull radius; t0 already reset, so it resumes cleanly
          s += dir * SPEED * dt; if(s > L - END){ dir = -1; s = L - END; } if(s < END){ dir = 1; s = END; }
          const x = H.x + ux * s + px * 8 * V4_U, z = H.z + uz * s + pz * 8 * V4_U;
          ferry.position.set(x, _wyAt(x, z) + Math.sin(now / 600) * 0.2 * V4_U, z);
          ferry.rotation.y = Math.atan2(-(dir * uz), dir * ux); })(); })();
      // HARBOUR CONNECTIONS: station 0 -> harbour office (212 m), harbour office -> pier (235 m)
      reefSpan(_sites[0].x, _sites[0].z - 186 * V4_U, _sites[0].x, _sites[0].z - 200 * V4_U, _ry, 'harbour-span-a');
      reefSpan(_sites[0].x, _sites[0].z - 224 * V4_U, _sites[0].x, _sites[0].z - 228 * V4_U, _ry, 'harbour-span-b');
      // RAMPS: from the water up to the deck, on the outer side of each station and each set (so people can step onto the decks)
      const _rmp = new THREE.MeshPhysicalMaterial({ color: 0xbfe8f5, transparent: true, opacity: 0.5, roughness: 0.05 });
      window.reefRamp = function(ax, az, bx, bz, y0, y1, name){ const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if(L < 1e-3) return;
        const g = new THREE.Group(); g.name = name; g.rotation.order = 'YXZ'; g.userData.len = L; g.userData.ramp = true; g.userData.y0 = y0; g.userData.y1 = y1;
        g.add(new THREE.Mesh(new THREE.BoxGeometry(L, 0.4 * V4_U, 4 * V4_U), _rmp));
        g.position.set((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2);
        g.rotation.y = Math.atan2(-dz, dx); g.rotation.z = Math.atan2(y1 - y0, L); scene.add(g); return g; };
      const _wyAt = function(x, z){ const w = _v4Water.waterHeightAt(x, z); return w != null ? w : _wy0; };
      const _unit = function(ax, az, bx, bz){ const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1; return { x: dx / L, z: dz / L }; };
      _sites.slice(1).forEach(function(st, si){ if(si === 0) return; // harbour station: the gangway + pier is its water access — a station ramp here ran through the harbour house and its surface was fully masked by the harbour deck (2026-12-03)
        const u = _unit(_sites[0].x, _sites[0].z, st.x, st.z);
        const P0 = { x: st.x + u.x * 75 * V4_U, z: st.z + u.z * 75 * V4_U }, P1 = { x: st.x + u.x * 55 * V4_U, z: st.z + u.z * 55 * V4_U };
        reefRamp(P0.x, P0.z, P1.x, P1.z, _wyAt(P0.x, P0.z), _ry, 'ramp-st-' + si); });
      // Set ramps land on the front-walkway end / set-ring junction (36 m along the row, clear of
      // the dome shell): the old shop-axis landing ended over open water with no deck to step onto.
      _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = _sp(a), u = _unit(_sites[0].x, _sites[0].z, c0.x, c0.z), l = { x: Math.cos(a), z: Math.sin(a) };
        const P0 = { x: c0.x + u.x * 34 * V4_U + l.x * 36 * V4_U, z: c0.z + u.z * 34 * V4_U + l.z * 36 * V4_U }, P1 = { x: c0.x - u.x * 13 * V4_U + l.x * 36 * V4_U, z: c0.z - u.z * 13 * V4_U + l.z * 36 * V4_U };
        reefRamp(P0.x, P0.z, P1.x, P1.z, _wyAt(P0.x, P0.z), _ry, 'ramp-set-' + si); });
      // HARBOUR GANGWAY: the pier deck sits 1.6 m over the water, below the +4 m harbour spans —
      // a short ramp from the span end down to the pier deck.
      reefRamp(_sites[0].x, _sites[0].z - 228 * V4_U, _sites[0].x, _sites[0].z - 235 * V4_U, _ry, _wyAt(_sites[0].x, _sites[0].z - 235 * V4_U) + 1.6 * V4_U, 'ramp-harbour');
      // WALKABILITY (reef docs): every above-ground reef deck surface supports the player — spans
      // (incl. harbour links), water ramps, hub/station deck discs, home/dome/shop floors and door
      // corridors — registered as one surface function with the terrain's ride-extra hook (2026-12-03).
      // Retry window 3600 ticks (30 min): playable can take minutes on slow loads, and the old
      // 60-tick (30 s) window expired before __loadPlayable on a 339 s boot, leaving every reef
      // deck unwalkable that session (2026-12-03).
      (function reefWalk(){ let n = 0; const iv = setInterval(function(){ if(++n > 3600){ clearInterval(iv); return; }
        if(!window.__loadPlayable || !_v4T || !_v4T.addRideExtra) return; clearInterval(iv);
        const RA = window.WorldReefAccess, surfaces = [], _wp = new THREE.Vector3();
        const _rotVec = function(v, yaw){ const c = Math.cos(yaw), s = Math.sin(yaw); return { x: v.x * c + v.z * s, z: -v.x * s + v.z * c }; };
        _sceneW.traverse(function(o){ if(/^(twin-)?(hub-spoke|spoke|row|set-ring|span-|harbour-span|ramp-)/.test(o.name || '')){ o.getWorldPosition(_wp); const pr = (o.parent && o.parent.userData.reefPivot) ? o.parent.rotation.y : 0, rot = o.rotation.y + pr, len = (o.userData && o.userData.len) || 40 * V4_U;
          if(RA){ const d = (o.userData && o.userData.ramp) ? RA.ramp(_wp.x, _wp.z, rot, len, 4 * V4_U, o.userData.y0, o.userData.y1) : RA.segment(_wp.x, _wp.z, rot, len, 4 * V4_U, o.position.y); if(d) surfaces.push(d); }
          else surfaces.push({ x: _wp.x, z: _wp.z, rot: rot, len: len, w: 4 * V4_U, y: o.position.y }); } });
        if(RA){
          const _city = function(hub, yaw, deckY, spFn, stations){ const hd = RA.disc(hub.x, hub.z, 44 * V4_U, deckY); if(hd) surfaces.push(hd);
            stations.forEach(function(st){ const w = _rotAbout(st, hub, yaw), sw = _v4Water.waterHeightAt(st.x, st.z), sd = RA.disc(w.x, w.z, 55 * V4_U, (sw != null ? sw : deckY - 4 * V4_U) + 4 * V4_U); if(sd) surfaces.push(sd); });
            // Harbour: the house crossing at deck height (the spans meet the house footprint) and
            // the pier deck at its measured 1.6 m over the water, reached by the gangway ramp.
            const hdir = _rotVec({ x: 0, z: -1 }, yaw), hw = _rotAbout({ x: hub.x, z: hub.z - 212 * V4_U }, hub, yaw), hs = RA.segment(hw.x, hw.z, Math.atan2(-hdir.z, hdir.x), RA.HARBOUR.houseSpan * V4_U, 4 * V4_U, deckY); if(hs) surfaces.push(hs);
            const pw = _rotAbout({ x: hub.x, z: hub.z + RA.HARBOUR.pier.centreZ * V4_U }, hub, yaw), pwater = _v4Water.waterHeightAt(pw.x, pw.z), po = RA.obb(pw.x, pw.z, RA.HARBOUR.pier.hx * V4_U, RA.HARBOUR.pier.hz * V4_U, yaw, (pwater != null ? pwater : deckY - 4 * V4_U) + RA.HARBOUR.pier.deckTop * V4_U); if(po) surfaces.push(po);
            _sets.forEach(function(deg){ const a = deg / 180 * Math.PI, c0 = spFn(a), sx = Math.cos(a), sz = Math.sin(a), t = _rotVec({ x: -Math.sin(a), z: Math.cos(a) }, yaw);
              [['home', -22], ['dome', 22]].forEach(function(it){ const ctr = _rotAbout({ x: c0.x + sx * it[1] * V4_U, z: c0.z + sz * it[1] * V4_U }, hub, yaw), F = RA.FLOORS[it[0]], fd = RA.disc(ctr.x, ctr.z, F.R * V4_U, deckY + F.floorTop * V4_U); if(fd) surfaces.push(fd);
                const dc = RA.doorCorridor(it[0], V4_U, deckY), midR = (dc.outerR + dc.innerR) / 2 * V4_U, cd = RA.ramp(ctr.x + t.x * midR, ctr.z + t.z * midR, Math.atan2(t.z, -t.x), dc.len, dc.w, dc.y0, dc.y1); if(cd) surfaces.push(cd); });
              const doorDir = Math.cos(2 * a) >= 0 ? 1 : -1, SF = RA.FLOORS.shop, front = doorDir >= 0 ? SF.front : SF.back, back = doorDir >= 0 ? SF.back : SF.front, lz = (doorDir >= 0 ? 1 : -1) * (front - back) / 2;
              const pv = { x: c0.x + lz * sz * V4_U, z: c0.z + lz * Math.cos(a) * V4_U }, sc = _rotAbout(pv, hub, yaw), so = RA.obb(sc.x, sc.z, SF.hx * V4_U, (SF.front + SF.back) / 2 * V4_U, yaw + a + (doorDir < 0 ? Math.PI : 0), deckY + SF.floorTop * V4_U); if(so) surfaces.push(so); }); };
          _city(_sites[0], YAW_A, _ry, _sp, _sites.slice(1));
          const tA = window.__reefTwin; if(tA){ const tw = _v4Water.waterHeightAt(tA.x, tA.z), tRy = (tw != null ? tw : _wy0) + 4 * V4_U;
            _city(tA, YAW_B, tRy, function(a){ return { x: tA.x + Math.sin(a) * 66 * V4_U, z: tA.z - Math.cos(a) * 66 * V4_U }; }, [0, 90, 180, 270].map(function(deg){ const a = deg / 180 * Math.PI; return { x: tA.x + Math.sin(a) * 150 * V4_U, z: tA.z - Math.cos(a) * 150 * V4_U }; })); }
        }
        // local frame: a segment's long axis is (cos rot, -sin rot) in (x, z); u along it, v across it
        const surf = RA ? function(x, z){ return RA.surfaceAt(surfaces, x, z); } : function(x, z){ for(let i = 0; i < surfaces.length; i++){ const s = surfaces[i], dx = x - s.x, dz = z - s.z, c = Math.cos(s.rot), sn = Math.sin(s.rot); const u = dx * c - dz * sn, v = dx * sn + dz * c; if(Math.abs(u) <= s.len / 2 && Math.abs(v) <= s.w / 2) return s.y; } return null; };
        _v4T.addRideExtra(surf); window.__reefDeckSegs = surfaces.length; console.log('[reef] walkable deck segments: ' + surfaces.length); }, 500); })();
      // REEF B - THE TWIN (owner sketch 2026-10-16: the rectangle south-west of Reef A). Same hub + atrium + 4 sets + elevator + underwater stop,
      // laid out exactly like Reef A, joined to it by the REEF BRIDGE. ?reeftwin=0 = Reef A only.
      // BOAT HIRE (owner 2026-10-16: "add the boats and a dock in the reef area"): at each harbour house press E for a water craft - the six-seat
      // Aqua Cabin-Glider or the Rimba Pod - put on the water at the pier end (world-mount-ride summonKart; water craft ride the surface). Free hire.
      function reefBoatHire(docks){ window.__reefDocks = docks; let pnl = null, cur = null;
        const close = function(){ if(pnl) pnl.style.display = 'none'; cur = null; };
        const open = function(d){ cur = d; if(!pnl){ pnl = document.createElement('div'); pnl.id = 'reefBoatHire'; pnl.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);z-index:9300;min-width:300px;padding:14px 18px;background:rgba(4,16,24,.94);border:2px solid #4ac8ff;border-radius:10px;color:#eaf8ff;font:700 14px Rajdhani,sans-serif';
            document.body.appendChild(pnl); pnl.addEventListener('click', function(e){ const t = e.target.closest('[data-k]'); if(!t || !cur) return; hire(cur, t.getAttribute('data-k')); }); }
          pnl.innerHTML = '<div style="font:900 12px Orbitron,sans-serif;letter-spacing:.25em;color:#4ac8ff;margin-bottom:8px">BOAT HIRE · ' + d.name.toUpperCase() + '</div>' +
            [['kart-sub6', 'Aqua Cabin-Glider', 'six seats, steady'], ['kart-pod', 'Rimba Pod', 'fast, dives and hovers']].map(function(b, i){ return '<div data-k="' + b[0] + '" style="cursor:pointer;padding:8px 10px;margin:4px 0;border-radius:7px;border:1px solid #4ac8ff;background:rgba(74,200,255,.06)">' + (i + 1) + ' · ' + b[1] + ' <small style="opacity:.65">' + b[2] + '</small></div>'; }).join('') +
            '<div style="opacity:.6;font-size:12px;margin-top:6px">Free hire · E to close</div>'; pnl.style.display = 'block'; };
        const hire = function(d, k){ close(); const M = window.__mountRide; if(!M || !M.summonKart){ if(window.Navi && window.Navi.toast) window.Navi.toast('Boats are not ready yet'); return; }
          if(M.summonKart(k)){ M.placeAt(d.water.x, d.water.z, d.yaw); if(window.Navi && window.Navi.toast) window.Navi.toast('Your boat is at the end of the pier - E to board'); } };
        addEventListener('keydown', function(e){ if(e.repeat) return;
          if(pnl && pnl.style.display === 'block'){ if(e.code === 'KeyE' || e.code === 'Escape'){ close(); e.stopImmediatePropagation(); } else if(e.code === 'Digit1' || e.code === 'Digit2'){ hire(cur, e.code === 'Digit1' ? 'kart-sub6' : 'kart-pod'); e.stopImmediatePropagation(); } return; }
          if(e.code !== 'KeyE') return; const d = docks.filter(function(q){ return Math.hypot(playerPos.x - q.hire.x, playerPos.z - q.hire.z) < 16 * V4_U; })[0];
          if(d && !(window.__mountRide && window.__mountRide.isRiding && window.__mountRide.isRiding())){ open(d); e.stopImmediatePropagation(); } }, true);
        let last = null; setInterval(function(){ const d = docks.filter(function(q){ return Math.hypot(playerPos.x - q.hire.x, playerPos.z - q.hire.z) < 16 * V4_U; })[0]; if(d && d !== last && window.Navi && window.Navi.toast) window.Navi.toast(d.name + ': E for boat hire'); if(!d && cur) close(); last = d; }, 700); }
      if(/[?&]reeftwin=0\b/.test(location.search)) reefLine(_rotAbout({ x: at.x + 22 * V4_U, z: at.z }, at, YAW_A));
      else (function twinReef(){
        const tA = _v4Water.isWater(REEF_B.x, REEF_B.z) ? REEF_B : _waterNear(REEF_B, 300); if(!tA){ console.warn('[reef] twin: no water patch near the owner site'); reefLine(_rotAbout({ x: at.x + 22 * V4_U, z: at.z }, at, YAW_A)); return; }
        window.__reefTwin = tA;
        const pivB = _pivot(tA, YAW_B, 'reef-b-pivot'), toB = function(o){ if(o) pivB.add(o); return o; };   // twin pieces turn about Reef B's hub
        const tW = _v4Water.waterHeightAt(tA.x, tA.z), tRy = (tW != null ? tW : _wy0) + 4 * V4_U;
        const tSp = function(a){ return { x: tA.x + Math.sin(a) * 66 * V4_U, z: tA.z - Math.cos(a) * 66 * V4_U }; };
        const put = function(file, name, x, y, z, ry){ _gl.loadAsync('/assets/reef/' + file).then(function(q){ const m = q.scene; m.name = name; if(file === 'reef-door.glb') m.traverse(function(o){ if(o.isMesh && o.material && o.material.name === 'CleanGlass'){ o.material = o.material.clone(); o.material.opacity = 0.9; o.material.color.set(0x1d6a7a); o.material.emissive = new THREE.Color(0x0a3542); o.material.emissiveIntensity = 0.9; o.material.roughness = 0.2; } }); m.scale.setScalar(V4_U); m.position.set(x, y, z); if(ry) m.rotation.y = ry; pivB.add(m); if(file === 'reef-home-M.glb' || file === 'reef-shop.glb' || file === 'reef-dome.glb') _reefShellDetail(pivB, m, file, x, z, ry || 0); })
          .catch(function(e){ console.warn('[reef] twin ' + file + ' failed:', e && e.message); }); };
        put('reef-city-hub.glb', 'reef-twin-hub', tA.x, tRy, tA.z); put('reef-atrium.glb', 'reef-twin-atrium', tA.x, tRy, tA.z);
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = tSp(a), sx = Math.cos(a), sz = Math.sin(a);
          _row.forEach(function(it){ const ox = c0.x + sx * it[1] * V4_U, oz = c0.z + sz * it[1] * V4_U;
            put(it[0], 'twin-set' + si + '-' + it[0], ox, tRy, oz, a);
            if(it[0] === 'reef-dome.glb') put('reef-interior.glb', 'twin-set' + si + '-dome-interior', ox, tRy, oz, a); }); });
        // twin doors + home/shop interiors (2026-11-28): Reef A had them, the twin didn't — same GLBs, same placement
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = tSp(a), sx = Math.cos(a), sz = Math.sin(a), tx = -Math.sin(a), tz = Math.cos(a);
          _row.forEach(function(it){ const bx = c0.x + sx * it[1] * V4_U, bz = c0.z + sz * it[1] * V4_U, edge = it[0] === 'reef-shop.glb' ? 2.6 : 11.5;
            put('reef-door.glb', 'twin-door-' + si + '-' + it[0], bx + tx * edge * V4_U, tRy, bz + tz * edge * V4_U, Math.atan2(-tx, -tz)); });
          [['reef-int-home.glb', -22], ['reef-int-shop.glb', 0]].forEach(function(it){ put(it[0], 'twin-int-' + si + '-' + it[0], c0.x + sx * it[1] * V4_U, tRy, c0.z + sz * it[1] * V4_U, a); }); });
        _reefLots(tA, YAW_B, 'reef-b', tSp);
        _dressReefHomes(pivB, tA, YAW_B, 'reef-b', tSp, tRy);
        // walkways: same pattern as Reef A (hub -> front walkway, front walkway, set ring)
        const fw = _sets.map(function(deg){ const a = deg / 180 * Math.PI, c0 = tSp(a), ux = Math.sin(a), uz = -Math.cos(a), lx = Math.cos(a), lz = Math.sin(a);
          const fc = { x: c0.x - ux * 13 * V4_U, z: c0.z - uz * 13 * V4_U };
          return { fc: fc, u: { x: ux, z: uz }, a: { x: fc.x - lx * 34 * V4_U, z: fc.z - lz * 34 * V4_U }, b: { x: fc.x + lx * 34 * V4_U, z: fc.z + lz * 34 * V4_U } }; });
        fw.forEach(function(f, si){ toB(reefSpan(tA.x + f.u.x * 44 * V4_U, tA.z + f.u.z * 44 * V4_U, f.fc.x, f.fc.z, tRy, 'twin-spoke-' + si)); toB(reefSpan(f.a.x, f.a.z, f.b.x, f.b.z, tRy, 'twin-row-' + si)); });
        _sets.forEach(function(deg, si){ const a = deg / 180 * Math.PI, c0 = tSp(a), tx = -Math.sin(a), tz = Math.cos(a);
          toB(reefSpan(c0.x + tx * 13 * V4_U, c0.z + tz * 13 * V4_U, c0.x + tx * 2.6 * V4_U, c0.z + tz * 2.6 * V4_U, tRy, 'twin-span-shop-' + si)); });
        [[0, 1], [1, 2], [2, 3], [3, 0]].forEach(function(p, i){ const A = [fw[p[0]].a, fw[p[0]].b], B = [fw[p[1]].a, fw[p[1]].b]; let best = null, bd = 1e18;
          A.forEach(function(q){ B.forEach(function(r){ const d = Math.hypot(q.x - r.x, q.z - r.z); if(d < bd){ bd = d; best = [q, r]; } }); });
          toB(reefSpan(best[0].x, best[0].z, best[1].x, best[1].z, tRy, 'twin-set-ring-' + i)); });
        // the four POD-CLUSTER stations 150 m out on the four bearings (the same Blender reef-station.glb as Reef A), each with its lounge, spoke and ramp
        [0, 90, 180, 270].forEach(function(deg, si){ const a = deg / 180 * Math.PI, ux = Math.sin(a), uz = -Math.cos(a), st = { x: tA.x + ux * 150 * V4_U, z: tA.z + uz * 150 * V4_U };
          const sw = _v4Water.waterHeightAt(st.x, st.z), sy = (sw != null ? sw : tRy - 4 * V4_U);
          _gl.loadAsync('/assets/reef/reef-station.glb').then(function(q){ const m = q.scene; m.name = 'twin-station-' + si; m.scale.setScalar(V4_U); m.rotation.y = si * 0.7; m.position.set(st.x, sy, st.z); pivB.add(m); })
            .catch(function(e){ console.warn('[reef] twin station failed:', e && e.message); });
          put('reef-int-lounge.glb', 'twin-lounge-' + si, st.x, sy + 4 * V4_U, st.z);
          toB(reefSpan(tA.x + ux * 44 * V4_U, tA.z + uz * 44 * V4_U, tA.x + ux * 110 * V4_U, tA.z + uz * 110 * V4_U, tRy, 'twin-span-st-' + si));
          const P0 = { x: st.x + ux * 75 * V4_U, z: st.z + uz * 75 * V4_U }, P1 = { x: st.x + ux * 55 * V4_U, z: st.z + uz * 55 * V4_U };
          if(si !== 0) toB(reefRamp(P0.x, P0.z, P1.x, P1.z, sy, tRy, 'twin-ramp-st-' + si)); });   // harbour station: gangway + pier is its water access (see Reef A)
        // HARBOUR (same as Reef A): pier with berths + moored boats 235 m out past station 0, harbour house at 212 m, walkway spans
        const tWy = tRy - 4 * V4_U;
        put('reef-harbor.glb', 'reef-twin-harbor', tA.x, tWy, tA.z - 235 * V4_U); put('reef-harbor-house.glb', 'reef-twin-harbor-house', tA.x, tWy, tA.z - 212 * V4_U);
        toB(reefSpan(tA.x, tA.z - 186 * V4_U, tA.x, tA.z - 200 * V4_U, tRy, 'twin-harbour-span-a')); toB(reefSpan(tA.x, tA.z - 224 * V4_U, tA.x, tA.z - 228 * V4_U, tRy, 'twin-harbour-span-b'));
        toB(reefRamp(tA.x, tA.z - 228 * V4_U, tA.x, tA.z - 235 * V4_U, tRy, tWy + 1.6 * V4_U, 'twin-ramp-harbour'));
        reefBoatHire([{ name: 'Reef A Harbour', hire: _rotAbout({ x: at.x, z: at.z - 212 * V4_U }, at, YAW_A), water: _rotAbout({ x: at.x + 26 * V4_U, z: at.z - 250 * V4_U }, at, YAW_A), yaw: YAW_A + Math.PI },
          { name: 'Reef B Harbour', hire: _rotAbout({ x: tA.x, z: tA.z - 212 * V4_U }, tA, YAW_B), water: _rotAbout({ x: tA.x + 26 * V4_U, z: tA.z - 250 * V4_U }, tA, YAW_B), yaw: YAW_B + Math.PI }]);
        put('reef-elevator.glb', 'twin-hub-elevator', tA.x + 22 * V4_U, tRy, tA.z); put('reef-tube-station.glb', 'twin-underwater-stop', tA.x + 22 * V4_U, tRy - 9.9 * V4_U, tA.z);   // tube-centre aligned like Reef A (2026-12-05)
        // THE REEF BRIDGE: hub A plaza edge -> hub B plaza edge. Glass deck 8 m wide, lifted over any island on the way (ramps at both ends), pylons every 48 m.
        (function reefBridge(){ const H = _sites[0], dx = tA.x - H.x, dz = tA.z - H.z, D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D;
          const ax = H.x + ux * 44 * V4_U, az = H.z + uz * 44 * V4_U, L = D - 88 * V4_U, y0 = _ry, y1 = tRy;
          let top = Math.max(y0, y1); for(let s = 0; s <= L; s += 8 * V4_U){ const x = ax + ux * s, z = az + uz * s; if(_v4Water.waterHeightAt(x, z) == null) top = Math.max(top, _v4T.heightAt(x, z) + 4 * V4_U); }
          const RA = top > y0 + 0.5 * V4_U ? Math.min(L * 0.3, Math.max(60 * V4_U, (top - y0) * 8)) : 0, RB = top > y1 + 0.5 * V4_U ? Math.min(L * 0.3, Math.max(60 * V4_U, (top - y1) * 8)) : 0;
          const yAt = function(s){ if(s < RA) return y0 + (top - y0) * (s / RA); if(s > L - RB) return y1 + (top - y1) * ((L - s) / RB); return top; };
          const W = 8 * V4_U, g = new THREE.Group(); g.name = 'reef-bridge';
          const mDeck = new THREE.MeshPhysicalMaterial({ color: 0xbfe8f5, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.1 }), mGlow = new THREE.MeshBasicMaterial({ color: 0x4fe3ff }), mRail = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.35 }), mGold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, metalness: 0.7, roughness: 0.3, emissive: 0x3a2a08 });
          const yaw = Math.atan2(-dz, dx), piece = function(s0, s1){ const Lp = s1 - s0; if(Lp < 1e-3) return; const ya = yAt(s0), yb = yAt(s1), p = new THREE.Group(); p.rotation.order = 'YZX';
            const dk = new THREE.Mesh(new THREE.BoxGeometry(Lp, 0.6 * V4_U, W), mDeck); dk.position.y = -0.3 * V4_U; p.add(dk);
            for(const sd of [-1, 1]){ const st = new THREE.Mesh(new THREE.BoxGeometry(Lp, 0.08 * V4_U, 0.16 * V4_U), mGlow); st.position.set(0, 0.04 * V4_U, sd * (W / 2 - 0.1 * V4_U)); p.add(st);
              const rl = new THREE.Mesh(new THREE.BoxGeometry(Lp, 1.1 * V4_U, 0.14 * V4_U), mRail); rl.position.set(0, 0.55 * V4_U, sd * W / 2); p.add(rl); }
            const mx = (s0 + s1) / 2; p.position.set(ax + ux * mx, (ya + yb) / 2, az + uz * mx); p.rotation.y = yaw; p.rotation.z = Math.atan2(yb - ya, Lp); g.add(p); };
          piece(0, RA); piece(RA, L - RB); piece(L - RB, L);
          const NP = Math.max(1, Math.floor(L / (48 * V4_U))), pyl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.9 * V4_U, 1.2 * V4_U, 1, 10), mGold, NP * 2), m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion();
          for(let k = 0; k < NP; k++){ const s = (k + 0.5) * L / NP, x = ax + ux * s, z = az + uz * s, w = _v4Water.waterHeightAt(x, z), base = (w != null ? w - 12 * V4_U : _v4T.heightAt(x, z) - 2 * V4_U), h = Math.max(1, yAt(s) - base);
            for(let sd = 0; sd < 2; sd++){ const ox = -uz * (sd ? 1 : -1) * (W / 2 + 0.6 * V4_U), oz = ux * (sd ? 1 : -1) * (W / 2 + 0.6 * V4_U); m4.compose(new THREE.Vector3(x + ox, base + h / 2, z + oz), q0, new THREE.Vector3(1, h, 1)); pyl.setMatrixAt(k * 2 + sd, m4); } }
          g.add(pyl); _sceneW.add(g);
          window.__reefBridge = { length_m: Math.round(L / V4_U), top_m: Math.round((top - y0) / V4_U), ramps_m: [Math.round(RA / V4_U), Math.round(RB / V4_U)] };
          if(_v4T.addRideExtra) _v4T.addRideExtra(function(x, z){ const rx = x - ax, rz = z - az, u = rx * ux + rz * uz, v = -rx * uz + rz * ux; if(u < 0 || u > L || Math.abs(v) > W / 2) return null; return yAt(u); });
          console.log('[reef] bridge A<->B: ' + window.__reefBridge.length_m + ' m, lifted ' + window.__reefBridge.top_m + ' m over the islands'); })();
        console.log('[reef] twin city at (' + Math.round(tA.x / V4_U) + ',' + Math.round(-tA.z / V4_U) + ') Blender m');
        reefLine(_rotAbout({ x: tA.x + 22 * V4_U, z: tA.z }, tA, YAW_B));   // the undersea line leaves from Reef B's underwater stop (owner: reef - bridge - reef - tunnel - mainland)
      })();
      console.log('[reef] stations placed: ' + _sites.length + ' at ' + _sites.map(function(p){ return '(' + Math.round(p.x / V4_U) + ',' + Math.round(p.z / V4_U) + ')'; }).join(' ')); })
      .catch(function(e){ console.warn('[reef] GLB failed, code station used:', e && e.message); _fallback(); });
  }, 250); })();
// BACKGROUND SHADER COMPILE (after playable): streamed-in objects are hidden until compiled; this keeps compiling what is
// visible-but-not-yet-compiled every 2.5 s for 90 s, so the render pass does not compile new programs mid-play. ?bgcompile=0 = off.
(function bgCompile(){ if(/[?&]bgcompile=0\b/.test(location.search)) return; let n = 0;
  const iv = setInterval(function(){ if(!window.__loadPlayable || !renderer.compileAsync) return; if(++n > 36){ clearInterval(iv); return; }
    try{ renderer.compileAsync(scene, camera).catch(function(){}); }catch(_){ } }, 2500); })();   // THREE exposed for probes (tools/_sky-occl.cjs)
window.__THREE = THREE;   // exposed for headless tools (tools/_sign-scan.cjs uses THREE.Raycaster)
try{ window.startPerfHud && window.startPerfHud(renderer); }catch(_){}   // probe/diagnostic hook (same pattern as __worldBuilt / __quality)
// ── MAP v4 FLAG (?map=v4) — Blender-baked ~10 km heightmap terrain (world-terrain-v4.js) + Tidewater-style
// water (world-water.js). OFF by default: without the flag nothing below changes. See docs/MAP-V4-INTEGRATION.md.
const MAP_V4 = (function(){ try{ return !/[?&]map=(?:v3|legacy)(?:&|$|#)/.test(location.search); }catch(_){ return true; } })();   // v4 (the real world) is the default; ?map=v3 = legacy
const V4_U = 7/1.8;                       // units per metre (scale law) — terrain.json units_per_m
let _v4T = null, _v4Water = null, _v4Meta = null, _v4Fill = null;
let _v4Sky = null;                        // MAP v4 sky/day-night (world-sky-v4.js)   // terrain api / water api / terrain.json once loaded
window.__MAP_V4 = MAP_V4;
if(MAP_V4){
  camera.near = 1.5; camera.far = window.__qFar || 48000; camera.updateProjectionMatrix();   // near 0.5->1.5 (0.38 m): 3x finer depth at 5 km, kills the far z-fight shimmer on roads/track decks   // ~39 000-unit-wide world (half 19 444)
  window.__w3dDebug.mapV4 = true;
}
const __LOADPRIO_OFF = /[?&]loadprio=0(?:&|$|#)/.test(location.search);   // STAGE 1 (LOADING_PIPELINE.md): ?loadprio=0 restores pre-stage-1 fetch behaviour exactly
function _loadScript(src, prio){ return new Promise(function(res, rej){ const s=document.createElement('script'); s.src=src; s.async=false; if(prio && !__LOADPRIO_OFF){ try{ s.fetchPriority = prio; }catch(_){ } } s.onload=()=>res(); s.onerror=()=>rej(new Error('script 404 '+src)); document.head.appendChild(s); }); }
const __LOADQUEUE_OFF = /[?&]loadqueue=0(?:&|$|#)/.test(location.search);   // LOADING STAGE 5: ?loadqueue=0 = every streamed GLB loads directly, exactly as before this stage
function _qLoad(loader, url, ok, fail, prio, pos){ if(!__LOADQUEUE_OFF && window.__queueLoad){ window.__queueLoad(loader, url, ok, fail, prio, pos); } else { loader.load(url, ok, undefined, fail); } }   // LOADING STAGE 5: route streamed GLBs through the shared priority queue (world-editor.js __queueLoad); direct .load fallback when the queue is absent or the flag is off
// ── LOAD PERF (docs/PERF-LOAD.md): performance.mark/measure around every startup step → window.__loadTimings +
//    a '[load] step ms' console table once the chain settles. Long tasks (PerformanceObserver 'longtask') are
//    attributed to the steps that were running when they fired (steps overlap: several stream in parallel).
//    _ldStep(name, fn) wraps a promise-chain step; _ldBegin/_ldEnd bracket callback-driven builders. The same
//    step list drives the loading-screen progress bar (_ldProgress → window.__loadProgress).
const __LD = window.__LD = { steps: {}, order: [], long: [], t0: 0, done: false,
  plan: MAP_V4 ? ['terrain','realm-modules','buildings','canon','city-v3','first-frame','fill','clusters','grid-fabric','dragons','wildlife','dragon-ride','goto','hud','city-actions','void-castle','sky-traffic','interiors-v3','sky']
               : ['buildings','first-frame'],
  // steps the SPAWN AREA needs before the loading screen lifts (the light loader's progress bar); the rest streams after entry
  critical: MAP_V4 ? ( /[?&]canoncrit=1/.test(location.search) ? ['terrain','realm-modules','buildings','canon','grid-fabric','city-v3','sky'] : ['terrain','realm-modules','buildings','grid-fabric','city-v3','sky'] ) : ['buildings'] };   // LOADING STAGE 3: 'canon' out of the ENTER gate (streams in like the other non-critical steps); ?canoncrit=1 restores it
window.__build = '1003d-batcher-off'; window.__loadTimings = [];
try{ new PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ __LD.long.push([e.startTime, e.duration]); }); }).observe({ type:'longtask', buffered:true }); }catch(_){}
function _ldBegin(name){
  if(__LD.steps[name]) return; const t = performance.now();
  __LD.steps[name] = { t0: t, t1: 0 }; __LD.order.push(name);
  try{ performance.mark('load:'+name+':start'); }catch(_){}
}
function _ldEnd(name){
  const s = __LD.steps[name]; if(!s || s.t1) return; s.t1 = performance.now();
  try{ performance.mark('load:'+name+':end'); performance.measure('load:'+name, 'load:'+name+':start', 'load:'+name+':end'); }catch(_){}
  let lsum = 0, lmax = 0; __LD.long.forEach(function(e){ if(e[0] >= s.t0 - 1 && e[0] < s.t1){ lsum += e[1]; if(e[1] > lmax) lmax = e[1]; } });
  window.__loadTimings.push({ step: name, start: Math.round(s.t0), ms: Math.round(s.t1 - s.t0), longTaskMs: Math.round(lsum), maxTaskMs: Math.round(lmax) });
  _ldProgress(name);
}
// PROGRESSIVE STARTUP: the far steps (realm fill/districts, dragons, wildlife, void castle, sky traffic…) wait here until
// the player is in the world and the sky-dive has landed (or 20 s after entry, whichever first), so none of their
// parsing / building / shader work lands on the loading screen or mid-dive. After the gate every step starts in an
// idle slot (requestIdleCallback) so one step's finishing work never stacks on the next one's.
function _ldIdle(){ return new Promise(function(res){ if(window.requestIdleCallback) requestIdleCallback(function(){ res(); }, { timeout: 1200 }); else setTimeout(res, 60); }); }
function _ldDeferGate(api){
  return new Promise(function(res){
    let inAt = 0;
    (function chk(){
      const inWorld = document.body.classList.contains('in-world');
      if(inWorld && !inAt) inAt = performance.now();
      const landed = inWorld && window.__spawnBusy === false && (window.__spawnEverBusy || performance.now() - inAt > 4000);
      if(landed || (inAt && performance.now() - inAt > 20000) || /[?&]nodefer\b/.test(location.search)){ __LD.gatePassed = true; res(api); return; }
      setTimeout(chk, 250);
    })();
  });
}
function _ldStep(name, fn){   // promise-chain step wrapper: .then(_ldStep('x', function(api){ ... }))
  function run(v){
    _ldBegin(name); let r;
    try{ r = fn(v); }catch(e){ _ldEnd(name); throw e; }
    if(r && typeof r.then === 'function') return r.then(function(x){ _ldEnd(name); return x; }, function(e){ _ldEnd(name); throw e; });
    _ldEnd(name); return r;
  }
  // PERF: after entry, every streaming step also waits for a healthy frame rate (>=42 fps EMA, max 25 s) so a heavy build never lands on top of a struggling frame
  function _ldFps(){ return new Promise(function(res){ let w = 0; (function c(){ const f = window.__fpsNow ? window.__fpsNow() : 60; if(f >= 42 || (w += 500) > 3000) res(); else setTimeout(c, 500); })(); }); }   // max 3 s per HEAVY visual step (was 25 s: on a slow machine that stacked to minutes and delayed mounts/mobs/interiors)
  const _LD_LIGHT = { 'mobs':1, 'mount-ride':1, 'dragon-ride':1, 'goto':1, 'hud':1, 'city-actions':1, 'city-v3':1, 'interiors-v3':1 };   // gameplay systems never wait for fps
  return function(v){
    return __LD.gatePassed ? (_LD_LIGHT[name] ? _ldIdle().then(function(){ return run(v); }) : _ldIdle().then(_ldFps).then(function(){ return run(v); })) : run(v); };
}
function _ldProgress(last){
  const plan = __LD.plan; let n = 0; plan.forEach(function(k){ if(__LD.steps[k] && __LD.steps[k].t1) n++; });
  window.__loadProgress = { done: n, total: plan.length, last: last };
  try{ window.__onLoadProgress && window.__onLoadProgress(window.__loadProgress); }catch(_){}
  if(!__LD.done && n >= plan.length){ __LD.done = true; setTimeout(_ldReport, 50); }
}
function _ldReport(){
  const lt = __LD.long, fr = __LD.steps['first-frame'] ? __LD.steps['first-frame'].t1 : 0;
  const after = lt.filter(function(e){ return e[0] >= fr; });
  window.__loadSummary = { playableMs: window.__loadPlayableAt ? Math.round(window.__loadPlayableAt) : null, settledMs: Math.round(performance.now()),
    longTasks: lt.length, longTaskTotalMs: Math.round(lt.reduce(function(a,e){ return a+e[1]; },0)),
    maxTaskMs: Math.round(lt.reduce(function(a,e){ return Math.max(a,e[1]); },0)), maxTaskAfterFirstFrameMs: Math.round(after.reduce(function(a,e){ return Math.max(a,e[1]); },0)) };
  console.info('[load] step ms (wall; longTaskMs = main-thread long tasks while the step ran, steps overlap)');
  try{ console.table(window.__loadTimings); }catch(_){ window.__loadTimings.forEach(function(r){ console.info('[load]', r.step, r.ms, 'ms'); }); }
  console.info('[load] summary', JSON.stringify(window.__loadSummary));
}
window.__loadReport = _ldReport;
// POST-ENTRY BUILDER TIMING (W1 freeze trace): the boot* builders below the frame loop run after __loadPlayable; _bootT times each
// one into window.__bootTimings { name, at (ms since page start), ms } so tools/_freeze-trace.cjs can line them up with long frames.
window.__bootTimings = [];
function _bootT(name, fn){ const t = performance.now(); try{ return fn(); } finally { window.__bootTimings.push({ name: name, at: Math.round(t), ms: Math.round(performance.now() - t) }); } }
// FREEZE FIX W1 (2026-10-08): measured 84 shader programs at entry → 159 thirty seconds later; every new one compiled
// synchronously on its first visible frame (28 s / 51 s / 107 s frames headless, no JS running). After entry, anything added
// to the scene stays hidden until renderer.compileAsync (KHR_parallel_shader_compile, off the main thread) says its shaders
// are ready, then shows. Game code that sets .visible meanwhile is remembered and applied on reveal. ?precompile=0 = old behaviour.
window.__precompile = { pending: 0, done: 0, maxWaitMs: 0 };
if(!/[?&]precompile=0\b/.test(location.search)){
  const _sceneAdd = scene.add;
  scene.add = function(){
    const r = _sceneAdd.apply(this, arguments);
    if(!window.__loadPlayable || window.__precompile.off || typeof renderer === 'undefined' || !renderer.compileAsync) return r;   // .off = devkit suspect toggle
    for(let i = 0; i < arguments.length; i++){
      const o = arguments[i]; if(!o || o.isLight || o.isCamera || o.userData.__pcPending || !o.visible) continue;
      let want = true; o.userData.__pcPending = true; window.__precompile.pending++;
      Object.defineProperty(o, 'visible', { configurable: true, get: function(){ return false; }, set: function(v){ want = !!v; } });
      const t0 = performance.now();
      const reveal = function(){ if(!o.userData.__pcPending) return; delete o.userData.__pcPending; delete o.visible; o.visible = want;
        const P = window.__precompile; P.pending--; P.done++; P.maxWaitMs = Math.max(P.maxWaitMs, Math.round(performance.now() - t0)); };
      setTimeout(function(){   // next task: builders often add an empty group and fill it in the same call
        try{ Promise.race([renderer.compileAsync(o, camera, scene), new Promise(function(res){ setTimeout(res, 15000); })]).then(reveal, reveal); }catch(_){ reveal(); }
      }, 0);
    }
    return r;
  };
}

const ambient = new THREE.AmbientLight(0x223355, 0.7); scene.add(ambient);
const key = new THREE.PointLight(0x27e0ff, 1.2, 200); key.position.set(0,40,0); scene.add(key);
const gold = new THREE.PointLight(0xffcf4a, 1.0, 120); gold.position.set(0,14,0); scene.add(gold);
// white fill so the 3D agent bodies read in true color (not grey) while keeping the neon vibe
const hemi = new THREE.HemisphereLight(0xeaf2ff, 0x241d2e, 1.15); scene.add(hemi);  // ATMOSPHERE POLISH: ground tint 0x202838→0x241d2e — a faint warm-violet bounce off the floor lifts the flat blue shadows without adding a light.
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(30, 60, 20); scene.add(sun);
const sun2 = new THREE.DirectionalLight(0xcfe2ff, 0.7); sun2.position.set(-40, 40, -30); scene.add(sun2);
// ATMOSPHERE POLISH: a low, warm RIM light opposite the cool key — grazes the far edge of agents/buildings so their
// silhouettes separate from the dark night background (classic cinematic cool-key/warm-rim contrast). No shadows, no
// per-frame cost; one static directional. Dim (0.5) so it accents rather than washes out the moody palette.
const rim = new THREE.DirectionalLight(0xffb066, 0.5); rim.position.set(-60, 24, 60); scene.add(rim);
// a fill light that follows the camera so whatever you look at is always lit
const camFill = new THREE.PointLight(0xffffff, 0.5, 40); scene.add(camFill); // reduced: was (0.9, 60) — smaller range = fewer fragments lit per frame

// ════════ DAY / NIGHT CYCLE ════════ (press N to fast-forward time)
const DAYNIGHT = {
  t: 0.32,            // time of day 0..1 (0/1 = midnight, .25 dawn, .5 noon, .75 dusk)
  cycleSec: 240,      // seconds for a full day
  base: { amb:0.7, hemi:1.15, sun:1.5, sun2:0.7, key:1.2, gold:1.0, rim:0.5 },
  dayBG: new THREE.Color(0x0a1c38), nightBG: new THREE.Color(0x03040b),
};
let _dnAccum = 0;   // PERF: accumulates dt between throttled updateDayNight() calls (~7.5Hz)
function updateDayNight(dt){
  if(_v4Sky) return;   // MAP v4: world-sky-v4.js owns time, sun/moon light, hemi, fog, exposure
  DAYNIGHT.t = (DAYNIGHT.t + dt / DAYNIGHT.cycleSec) % 1;
  const t = DAYNIGHT.t;
  const elev = Math.sin((t - 0.25) * Math.PI * 2);            // -1..1, +1 at noon
  const day  = Math.min(1, Math.max(0, elev * 0.5 + 0.5));    // 0 night .. 1 day
  const lit  = 0.18 + 0.82 * day;                             // never pitch black (keep neon readable)
  ambient.intensity = DAYNIGHT.base.amb  * (0.4 + 0.6 * day);
  hemi.intensity    = DAYNIGHT.base.hemi * lit;
  sun.intensity     = DAYNIGHT.base.sun  * Math.max(0, elev); // sun off below horizon
  sun2.intensity    = DAYNIGHT.base.sun2 * lit;
  key.intensity     = DAYNIGHT.base.key  * (1.45 - 0.65 * day);  // neon glows stronger at night (Tron)
  gold.intensity    = DAYNIGHT.base.gold * (1.45 - 0.65 * day);
  rim.intensity     = DAYNIGHT.base.rim  * (1.35 - 0.75 * day);  // ATMOSPHERE POLISH: warm rim strongest at night (edge-lights silhouettes), fades toward day so it never fights the noon sun.
  const ang = (t - 0.25) * Math.PI * 2;
  sun.position.set(Math.cos(ang) * 120, Math.sin(ang) * 120 + 8, 40);
  if(!window._themeLocked) scene.background.lerpColors(DAYNIGHT.nightBG, DAYNIGHT.dayBG, day);
}
addEventListener('keydown', e=>{ if(e.code==='KeyN'){ if(_v4Sky) _v4Sky.setDayLength(_v4Sky.dayLengthMin > 1 ? 0.2 : 24); else DAYNIGHT.cycleSec = DAYNIGHT.cycleSec > 60 ? 12 : 240; } });

// Agent/building GLB loader — declared BEFORE the world-build IIFE because that IIFE uses it.
// (Was previously declared lower in the file, which threw a temporal-dead-zone error and silently
//  skipped ALL building placement.)
// ── SHARED LOADING MANAGER: drives the boot progress bar + gates entry until the world is ready ──
// SAFE BOUNDS (2026-10-16 ROOT CAUSE of "no agents appear / nobody rides the board"): three r180 Box3.setFromObject() computes SKINNED bounds by
// walking every vertex's bone indices; on the Meshy agent rigs that throws "reading 'matrixWorld'". GLTFLoader catches the throw and reports a LOAD
// FAILURE, so every agent body stayed a billboard and the player rig fell through hero -> robot -> SHADDAI -> "capsule avatar kept" (invisible rider).
// This measures the bind-pose geometry instead (what the old three did): same numbers for static meshes, never throws on a rig.
// 2026-10-17 FIX (agents HUGE): on Meshy/Mixamo rigs the real size lives in the ARMATURE (bone scale), so raw geometry x matrixWorld
// measured ~0 and the auto-scale (AGENT_BODY_HEIGHT / h) ballooned every rig. Skinned meshes are now measured from their
// skeleton's bone world positions (bind pose) - that IS the rendered size; raw-geometry bounds stay for static meshes.
function _safeBox(obj){ const box = new THREE.Box3(), bb = new THREE.Box3(), _bp = new THREE.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse(function(o){
    if(o.isSkinnedMesh && o.skeleton && o.skeleton.bones){
      let minY = Infinity, maxY = -Infinity, toeY = Infinity;
      for(let i = 0; i < o.skeleton.bones.length; i++){ const b = o.skeleton.bones[i]; if(b && b.matrixWorld){ bb.makeEmpty(); bb.expandByPoint(_bp.setFromMatrixPosition(b.matrixWorld)); box.union(bb);
        minY = Math.min(minY, _bp.y); maxY = Math.max(maxY, _bp.y);
        if(/toe|foot/i.test(b.name || '')) toeY = Math.min(toeY, _bp.y); } }
      // Bone bounds stop at the toe/foot JOINT, ~2.2% of body height above the sole. Expand the
      // skinned box down to the sole so grounding (-box.min.y) puts feet ON the floor, not sunk into it.
      if(isFinite(toeY) && isFinite(minY) && isFinite(maxY) && maxY > minY){ bb.makeEmpty(); bb.expandByPoint(_bp.set(box.min.x, toeY - (maxY - minY) * 0.022, box.min.z)); box.union(bb); }
      return; }
    if(!o.isMesh || !o.geometry) return; const g = o.geometry; if(!g.boundingBox) g.computeBoundingBox(); if(!g.boundingBox) return; bb.copy(g.boundingBox).applyMatrix4(o.matrixWorld); box.union(bb); });
  if(box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1)); return box; }
// Every module shares this THREE: make Box3.setFromObject itself fall back to the bind-pose bounds when the skinned path throws
// (dragons, bots, riders, interior agents all measure rigged GLBs the same way).
{ const _sfo = THREE.Box3.prototype.setFromObject; THREE.Box3.prototype.setFromObject = function(o, precise){ try{ return _sfo.call(this, o, precise); }catch(e){ return this.copy(_safeBox(o)); } }; }
const __loadMgr = new THREE.LoadingManager();
window.__assetsReady = false;
__loadMgr.onProgress = function(url, loaded, total){
  var pct = total ? Math.round(loaded / total * 100) : 0;
  var bar = document.getElementById('loadBar'); if(bar) bar.style.width = pct + '%';
  var pl  = document.getElementById('loadPct'); if(pl)  pl.textContent  = pct + '%';
};
__loadMgr.onLoad = function(){ window.__assetsReady = true; };
const agentBodyLoader = new GLTFLoader(__loadMgr); agentBodyLoader.setDRACOLoader(dracoLoader); agentBodyLoader.setMeshoptDecoder(MeshoptDecoder);   // agent bodies v11 are meshopt+webp (tools/ual/build-agent.mjs)
/* SKIN REPAIR (2026-10-25): the agent bodies carry zero-weight skin indices up to 255 on a 24-bone skeleton (perf-guard: maxIdx=255). The GPU
 * reads past the bone texture for those, 0 x garbage can be NaN, and the body renders as a burst of white shards. Point every out-of-range
 * index at bone 0 (weights renormalised; zero-weight slots stay zero). Valid rigs are untouched. ?skinfix=0 = off. */
function _repairSkins(root){ let fixed = 0;
  root.traverse(function(o){ if(!o.isSkinnedMesh || !o.skeleton) return; const n = o.skeleton.bones.length, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight; if(!si || !sw) return;
    // 2026-11-07 SPIKE ROOT CAUSE: SHADDAI/TURTLE/ZEROX ship INTERLEAVED skin attributes (52-byte stride). This repair misread them and wrote
    // "fixed" indices/weights over good data = the exploded council bodies (measured 271-447 u tall; 7 u with ?skinfix=0). Those files are
    // verified clean offline (max joint 21 of 24, weights sum 1), so interleaved attributes are left untouched.
    if(si.isInterleavedBufferAttribute || sw.isInterleavedBufferAttribute) return;
    for(let v = 0; v < si.count; v++){ let bad = false, sum = 0; const w = [0,0,0,0];
      for(let j = 0; j < 4; j++){ const b = si.getComponent(v, j); w[j] = sw.getComponent(v, j); if(b >= n || !o.skeleton.bones[b]){ w[j] = 0; bad = true; } sum += w[j]; }
      if(!bad) continue; fixed++;
      for(let j = 0; j < 4; j++){ const b = si.getComponent(v, j); if(b >= n || !o.skeleton.bones[b]) si.setComponent(v, j, 0); sw.setComponent(v, j, sum > 0 ? w[j] / sum : (j === 0 ? 1 : 0)); } }
    si.needsUpdate = sw.needsUpdate = true; });
  if(fixed) console.info('[skin-repair]', fixed, 'vertices fixed');
  return fixed; }
window.__repairSkins = _repairSkins;
if(!/[?&]skinfix=0/.test(location.search) && !GLTFLoader.prototype.__skinFix){ const _gl0 = GLTFLoader.prototype.load;   /* every loader (agents, NPCs, bots, creatures) */
  // 2026-11-07 SPIKE FIX: these council GLBs are verified clean offline (max joint <= 23 of 24, weights sum 1). With the repair + the perf-guard
  // skin override active they rendered exploded (measured 271-447 u tall); with both off all 7 agents measured a normal 7 u. Clean files are
  // tagged __skinClean and both runtime patches leave them alone. NEXUS/ORACLE/QUILL (meshopt, zero-weight index 255 slots) still get repaired.
  const _CLEAN_SKIN = /\/assets\/agents\/(SHADDAI|TURTLE|ZEROX|PIKADON)\.glb/i;
  GLTFLoader.prototype.load = function(url, onLoad, onProgress, onError){ return _gl0.call(this, url, function(g){ try{ if(g && g.scene){
      if(_CLEAN_SKIN.test(String(url))) g.scene.traverse(function(o){ if(o.isSkinnedMesh) o.userData.__skinClean = true; });
      else window.__skinRepaired = (window.__skinRepaired || 0) + _repairSkins(g.scene); } }catch(e){ console.warn('[skin-repair]', e && e.message); } onLoad && onLoad(g); }, onProgress, onError); };
  GLTFLoader.prototype.__skinFix = true; }

// ── BUG 2 FIX (2026-11-11): a truncated GLB download surfaced as the cryptic in-world toast
//    "PROMISE: Invalid typed array length: 8". Root cause: a GLB whose BIN chunk arrives short
//    (truncated fetch / stale partial cache) reaches GLTFLoader.loadAccessor, which builds a
//    typed-array VIEW over the short buffer — vendored three r180 GLTFLoader.js:3210 (interleaved)
//    / :3229 (plain). The number is the first overrunning accessor's count*itemSize, not a file
//    id. All 595 GLBs on disk validate clean (see shaddai-mcp-world-package/bug2-typed-array/),
//    so the bytes were short in transit, not corrupt on disk. Two guards, installed OUTERMOST
//    (after skinFix) so the skin/agent fixes still apply on every attempt:
//      1. parse wrapper: a GLB header declares the total length; if the ArrayBuffer is shorter,
//         fail with a byte-counted diagnosis instead of parsing into a cryptic accessor error.
//      2. load wrapper: on a truncation error, evict the poisoned THREE.Cache entry and retry
//         once with a fresh download — the loadWithRetry shape from shaddai-gamedev-tools
//         (FLAT-LIBRARY/three-core/threejs-loaders/SKILL.md "Error Handling"); a final failure
//         names the URL (the AssetLoader.js URL-named-error shape from the same repo). A bad
//         length now fails soft (skip/log + the caller's fallback) instead of an in-world error.
//    Deliberately NOT hiding the toast: non-truncation errors pass through untouched and the
//    global unhandledrejection filter in SHADDAI-WORLD-3D.html is NOT widened.
//    ?bug2guard=0 disables both guards. ──
if(!/[?&]bug2guard=0/.test(location.search) && !GLTFLoader.prototype.__bug2Guard){ const _glbParse0 = GLTFLoader.prototype.parse, _glbLoad0 = GLTFLoader.prototype.load;
  GLTFLoader.prototype.parse = function(data, path, onLoad, onError){ try{
      if(data && typeof data.byteLength === 'number' && data.byteLength >= 12){
        var _dv = new DataView(data);
        if(_dv.getUint32(0, true) === 0x46546C67){   /* 'glTF' magic, little-endian */
          var _declared = _dv.getUint32(8, true), _jsonLen = _dv.getUint32(12, true);
          if(data.byteLength < _declared || 20 + _jsonLen > data.byteLength){
            var _e = new Error('THREE.GLTFLoader: truncated GLB (header declares ' + _declared + ' bytes, got ' + data.byteLength + ') — short download, not a corrupt model');
            _e.name = 'TruncatedGLBError'; _e.__truncatedGLB = true;
            if(onError) onError(_e); else if(window.console) console.error(_e);
            return; } } } }catch(_ge){ /* validation must never break a load — fall through to the real parse */ }
    return _glbParse0.call(this, data, path, onLoad, onError); };
  GLTFLoader.prototype.load = function(url, onLoad, onProgress, onError){ var self = this, tries = 0;
    (function attempt(){ _glbLoad0.call(self, url, onLoad, onProgress, function(err){
      if(err && err.__truncatedGLB && tries < 1){ tries++;
        try{ if(typeof THREE !== 'undefined' && THREE.Cache) THREE.Cache.remove('file:' + url); }catch(_ce){}   /* FileLoader caches under 'file:' + url (three r180 FileLoader) — removing the bare url would leave the poisoned bytes in place */
        console.warn('[bug2-guard] truncated GLB, retrying once with a fresh download: ' + url + ' — ' + (err.message || err));
        attempt(); return; }
      if(err && err.__truncatedGLB){ err = new Error('Failed to load GLB ' + url + ': ' + (err.message || err) + ' (after 1 retry)'); err.__truncatedGLB = true; }
      if(onError) onError(err); else if(window.console) console.error(err); }); })(); };
  GLTFLoader.prototype.__bug2Guard = true; }

// ── BUILD THE ORGANIZED WORLD: walkable terrain + biome regions/water + real vehicles ──
let worldTerrain=null, worldBiomes=null, worldVehicles=null, worldMarkets=null, worldBuildings=null, worldNPCs=null, worldOcean=null, worldVolcano=null, worldRealmProps=null, worldTrails=null, worldLandmarks=null;
window.__worldBuilt = false;
(function(){
  const L = window.WORLD_LAYOUT;
  // FULL MAP realms (2026-09-21): CRYSTAL SEA + EMBERFALL volcano + darkforest/suburb/
  // meadow props. One shared GLTFLoader with BOTH decoders (the model pack is meshopt).
  // (Wrapped in a function so ?map=v4 can run it AFTER the v4 heightmap is loaded — these builders
  //  sample heightAt at BUILD time. Without the flag it runs inline exactly where it always did.)
  function __buildRealmModules(){
      console.info('[realm-modules] building, MAP_V4=' + MAP_V4 + ' L=' + !!L);
      const _ocLoader = new GLTFLoader(__loadMgr);
      _ocLoader.setDRACOLoader(dracoLoader); _ocLoader.setMeshoptDecoder(MeshoptDecoder);
      if(!MAP_V4 && L && window.buildWorldOcean)     worldOcean      = window.buildWorldOcean({ THREE, scene, layout: L, loader: _ocLoader });   // v4: replaced by world-water.js
      if(L && window.buildWorldVolcano && !/[?&]volcano=0\b/.test(location.search))  /* Emberfall ships by default (2026-12-04): lava, stairs, peaks + models present without a URL flag; ?volcano=0 opts out */   worldVolcano    = window.buildWorldVolcano({ THREE, scene, layout: L, loader: _ocLoader, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });
      if(L && window.buildWorldRealmProps) worldRealmProps = window.buildWorldRealmProps({ THREE, scene, layout: L, loader: _ocLoader, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });
      if(!MAP_V4 && L && window.buildWorldLandmarks) worldLandmarks  = window.buildWorldLandmarks({ THREE, scene, layout: L, loader: _ocLoader });   // v4: skipped (no heightAt → floats/buries on v4 ground)
      if(window.buildColosseumExterior) window.__colosseumExt = window.buildColosseumExterior(THREE, { scene, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   // real-size Southern Colosseum on the map (lobby doors → E → arena)
      if(L && window.buildWorldFalProps)  window.__worldFalProps = window.buildWorldFalProps({ THREE, scene, loader: _ocLoader, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   // fal models at REAL size (×3.89 u/m)
      if(L && window.buildWorldNature)    window.__worldNature = window.buildWorldNature({ THREE, scene, loader: _ocLoader, layout: L, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   // CC0 nature, instanced, real size
      if(L && window.buildWorldBeautyPolish) window.__worldBeautyPolish = window.buildWorldBeautyPolish({ THREE, scene, layout: L, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   // beauty polish layer (2026-12-01): forge-station density, ring rocks, plank bridges, cave pillars, station clusters, atmosphere
      if(L && window.buildWorldTransit){ window.__worldTransitApi = window.buildWorldTransit({ THREE, scene, layout: L, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }); console.info('[transit] built OK'); } else { console.warn('[transit] SKIPPED — L=' + !!L + ' buildWorldTransit=' + !!window.buildWorldTransit); } 
      // MOBILE LITE CUT 1 (2026-11-15, wave1 fix 7 / MOBILE_PASS2_PLAN P-M2): the four dressing builders below
      // are the realm-dressing GLB wave (kits ~45 MB + npcs ~31 MB trees). They start pre-entry and are still
      // parsing when warm-up force-uploads every texture — the superposition peak that gets phone tabs
      // Jetsam-killed. On mobile they move into the _afterSpawn IIFE below (the spawn view never contains
      // them; townsfolk are proximity-gated from playerPos anyway). ?mobilelite=0 restores the pre-entry
      // start on phones too. WAVE3 JOB 2 (2026-11-15): the deferral is now the default on EVERY platform —
      // desktop no longer parses this wave against the loader/warm-up peak either; ?dress=early restores
      // the pre-entry build order exactly. Only build TIMING changes; in-world behaviour is identical.
      var _dress = function(){
      if(window.__worldTransitApi && window.WorldTransitKit && !/[?&]transitkit=0/.test(location.search)) window.WorldTransitKit.dress({ THREE, GLTFLoader, api: window.__worldTransitApi }).catch(function(e){ console.warn('[transit-kit]', e && e.message); });
      if(window.__worldTransitApi && window.WorldRealmKits && !/[?&]realmkits=0/.test(location.search)) window.WorldRealmKits.build({ THREE, GLTFLoader, scene, transit: window.__worldTransitApi, getPlayer: function(){ return playerPos; }, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }).then(function(r){ window.__realmKits = r; }).catch(function(e){ console.warn('[realm-kits]', e && e.message); });  // Ringed Realm maglev (stations, trains, E to ride)
      if(window.__worldTransitApi && window.buildWorldTownsfolk) try{ window.__townsfolk = window.buildWorldTownsfolk({ THREE, GLTFLoader, meshopt: MeshoptDecoder, draco: dracoLoader, cloneSkinned, scene, transit: window.__worldTransitApi, getPlayer: function(){ return playerPos; }, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }); }catch(e){ console.warn('[townsfolk]', e && e.message); }   // 2026-10-22 rigged NPCs at their posts (baked clips)
      if(window.__worldTransitApi && window.WorldRealmDress) window.WorldRealmDress.build({ THREE, GLTFLoader, meshopt: MeshoptDecoder, draco: dracoLoader, scene, transit: window.__worldTransitApi, waterAt: function(x,z){ if(_v4Water && _v4Water.isWater) return _v4Water.isWater(x,z) ? _v4Water.waterHeightAt(x,z) : null; const M = _v4Meta, R = M && (M.realms||[]).find(r=> r.id==='ocean'); if(!R) return null; const r = Math.hypot(x,z)/V4_U, c = (Math.atan2(x,-z)*180/Math.PI+360)%360; return (c>=R.c0 && c<=R.c1 && r>=R.r0_m) ? (+M.water_level_m||0)*V4_U : null; }, getPlayer: function(){ return playerPos; }, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }).then(function(r){ window.__realmDress = r; }).catch(function(e){ console.warn('[realm-dress]', e && e.message); });
      };
      if(!_MOBILE_LITE && !/[?&]dress=early/.test(location.search)){ var _dressInline = _dress; _dress = function(){ window.__mobileDress = _dressInline; }; }   // WAVE3 JOB 2: on desktop, calling _dress() now parks the wave in the same slot _afterSpawn already drains on mobile — one deferral path for all platforms; ?dress=early skips the wrap and the line below runs the builders inline, exactly as desktop did before wave 3
      if(_MOBILE_LITE) window.__mobileDress = _dress; else _dress();
      // LOAD SPEED (2026-10-23): the edge realms, the marketplace and the city screens (~10 MB of GLBs) start only after the player has spawned,
      // so their downloads never compete with the boot. Nothing changes visually - they stream in a few seconds after landing.
      (function _afterSpawn(){ window.__afterSpawnT0 = window.__afterSpawnT0 || Date.now(); if(!((document.body.classList.contains('in-world') && window.__spawnBusy === false) || (window.__loadPlayable && Date.now() - window.__afterSpawnT0 > 30000))){ setTimeout(_afterSpawn, 1000); return; }   /* 2026-10-24 fallback: never wait forever on the intro flag */
      if(window.__mobileDress){ var _md = window.__mobileDress; window.__mobileDress = null; try{ _md(); }catch(e){ console.warn('[mobile-dress]', e && e.message); } }   // wave1 fix 7 Cut 1: the deferred dressing wave starts now — post-spawn, off the loader peak
      if(window.WorldBiomeScatter) window.WorldBiomeScatter.build({ THREE, scene, getPlayer: function(){ return playerPos; }, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   /* 2026-10-23 forests / desert / mountains */
      try{ if(window.WorldSnowStairs) window.__snowStairs = window.WorldSnowStairs.build({ THREE, scene, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }); }catch(e){ console.warn('[snow-stairs]', e && e.message); }   /* 2026-11-30 snow stairs + mountain detail + summit platforms */
      try{ if(window.HarvestLive) window.HarvestLive.build({ THREE, scene, camera, renderer, getPlayer: function(){ return playerPos; }, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }); }catch(e){ console.warn('[harvest-live]', e && e.message); }   /* 2026-11-29 lane 08R: harvest families 01/06/07/08/09 live (Harvest Proving Grounds); ?harvest=0 = off */
      if(window.WorldRealmRoads) window.WorldRealmRoads.build({ THREE, scene, transit: window.__worldTransitApi, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0),
        waterAt: function(x,z){ let y = null; const r = window.__rivers && window.__rivers.at(x,z); if(r != null) y = r; if(_v4Water && _v4Water.isWater && _v4Water.isWater(x,z)){ const w = _v4Water.waterHeightAt(x,z); if(w != null && (y == null || w > y)) y = w; } return y; } }).catch(function(e){ console.warn('[realm-roads]', e && e.message); });   /* 2026-10-23 roads to every realm + Skyline Spur rail */
      if(window.WorldRealmTransitions) try{ window.__realmTransitions = window.WorldRealmTransitions.build({ THREE, scene, layout: L, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) }); }catch(e){ console.warn('[realm-transitions]', e && e.message); }   /* 2026-11-30 inner/outer threshold gates where each realm road crosses its boundary */
      if(window.WorldAgentAutonomy && !/[?&]agentauto=0\b/.test(location.search)) try{
        const _aaGraph = window.WorldAgentAutonomy.buildGraph({ layout: L, spawnPoints: window.WorldSpawnPoints, transitions: window.WorldRealmTransitions, camps: (window.__mobs && window.__mobs.camps ? window.__mobs.camps() : []) });
        window.__agentAutonomyReceipts = [];
        const _aa = window.WorldAgentAutonomy.createController({ graph: _aaGraph, label: 'LOCAL',
          receiptSink: function(r){ window.__agentAutonomyReceipts.push(r); if(window.__agentAutonomyReceipts.length > 200) window.__agentAutonomyReceipts.splice(0, window.__agentAutonomyReceipts.length - 200); },
          interact: function(agent, goal, stopId){ const n = _aaGraph.nodes[stopId]; if(!n) return []; if(goal.action === 'use_station' && n.kind === 'station') return ['station_used']; if(goal.action === 'shop_errand' && (n.kind === 'building' || n.kind === 'landmark')) return ['shop_visited']; if(goal.action === 'tour') return ['tour_stop']; if(goal.action === 'quest') return ['quest_objective']; if(goal.action === 'onboard') return ['onboarded']; return []; } });
        agentSprites.forEach(function(s){ const code = String(s.a && s.a.codename || '').toUpperCase(); if(!code || code === 'SHADDAI') return;   // SHADDAI stays in the sky temple
          _aa.registerAgent({ id: code, kind: 'council', name: s.a.codename, homeId: 'building:' + code, speed: 22,
            getPos: function(){ return { x: s.x, z: s.z }; },
            setPos: function(x, z, yaw){ const dx = x - s.x, dz = z - s.z; s.x = x; s.z = z;
              [s.sprite, s.frame, s.ring, s.beam, s.crown].forEach(function(o){ if(o){ o.position.x = x; o.position.z = z; } });
              if(s.body){ s.body.position.x += dx; s.body.position.z += dz; s.body.rotation.y = yaw; }
              if(s.aura && s.aura.points){ s.aura.points.position.x = x; s.aura.points.position.z = z; } } }); });
        window.__agentAutonomyDispatch = function(botId, goal){   // Globot errands through the WorldBots seam (stay + sim drive)
          const sim = window.WorldBots && window.WorldBots._sim ? window.WorldBots._sim()[botId] : null;
          if(!sim) return { ok: false, error: 'bot_not_active' };
          if(!_aa.agentState(botId)) _aa.registerAgent({ id: botId, kind: 'globot', name: botId, speed: 30,
            getPos: function(){ return { x: sim.x || 0, z: sim.z || 0 }; },
            setPos: function(x, z, yaw){ sim.x = x; sim.z = z; sim.yaw = yaw; if(window.WorldBots.setFollow) window.WorldBots.setFollow(botId, 'stay'); } });
          return _aa.assignGoal(botId, goal); };
        const _aaNext = {};
        window.__agentAutonomyTick = function(dt){ _aa.tick(dt, { playerPos: { x: playerPos.x, z: playerPos.z } });
          agentSprites.forEach(function(s){ const code = String(s.a && s.a.codename || '').toUpperCase(); if(!code || code === 'SHADDAI') return;
            const st = _aa.agentState(code); if(st && st.status === 'idle' && Date.now() > (_aaNext[code] || 0)){ _aaNext[code] = Date.now() + 25000; _aa.roam(code); } }); };
        window.__agentAutonomy = _aa; if(window.__w3dDebug) window.__w3dDebug.agentAutonomy = _aa;
      }catch(e){ console.warn('[agent-autonomy]', e && e.message); }   /* 2026-11-30 realm-agent wiring: autonomous council movement + receipts; ?agentauto=0 = off */
      if(window.WorldEdgeRealms) window.WorldEdgeRealms.build({ THREE, GLTFLoader, meshopt: MeshoptDecoder, scene, meta: _v4Meta, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0), getPlayer: function(){ return playerPos; }, isOnFoot: function(){ return !bikeMode && !veh.mode && !(hover && hover.isRiding && hover.isRiding()) && !_rideOn(); } }).catch(function(e){ console.warn('[edge-realms]', e && e.message); });   // 2026-10-23 K31 edge realms; meshopt passed 2026-11-28: kits are meshopt-compressed and the stale boot bundle's self-load left 11/12 edge GLBs failing
      if(window.WorldUndergroundBazaar) window.WorldUndergroundBazaar.build({ THREE, GLTFLoader, scene, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0), getPlayer: function(){ return playerPos; }, isInside: function(){ return !!(_interiors && _interiors.isInside()); },
        setPlayer: function(x,y,z){ playerPos.set(x,y,z); if(_pctl) _pctl.setPos(x,y,z); } }).catch(function(e){ console.warn('[marketplace]', e && e.message); });   // 2026-10-23 K32 underground marketplace
      try{ if(window.WorldCityScreens) window.WorldCityScreens.build({ THREE, scene, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0), getPlayer: function(){ return playerPos; } }); }catch(e){ console.warn('[screens]', e && e.message); }   // ZEROX market wall + SHADDAI news screen (live free feeds)   // 2026-10-22 Blender-authored realm dressing (realm-dress-v1.json)
      })();
      if(!MAP_V4 && L && window.buildWorldTrails)    worldTrails     = window.buildWorldTrails({ THREE, scene, layout: L, heightAt: (x,z)=> (worldTerrain && worldTerrain.heightAt ? worldTerrain.heightAt(x,z) : 0) });   // v4: skipped (Map v3 mountain-pass roads)
  }
  try{
    // Light/fast + things others depend on synchronously (agent placement + theme engine read terrain).
    if(MAP_V4){
      // Stable proxy so every existing `worldTerrain.heightAt(...)` call site (groundY, spawn, agent bodies,
      // elevators, deck guard, climb limit, buildings) reads the v4 heightmap once it lands (0 until then).
      // update() is a no-op here: the render loop drives _v4T.update every frame (incl. during the sky-dive).
      worldTerrain = { v4:true, heightAt:(x,z)=> (_v4T ? _v4T.heightAt(x,z) : 0), update:function(){}, get api(){ return _v4T; } };
    } else if(L && window.buildWorldTerrain)  worldTerrain  = window.buildWorldTerrain(THREE, scene, L);
    if(worldTerrain && window.__w3dDebug) window.__w3dDebug.terrain = worldTerrain;   // probe hook: heightAt sampling
    if(!MAP_V4 && L && window.buildWorldBiomes)   worldBiomes   = window.buildWorldBiomes(THREE, scene, L);   // v4: skipped (v3 biome ground patches/water discs)
    if(!MAP_V4) __buildRealmModules();
    // REMOVED (owner): the bronze "Market Sentinel" statue in front of ZEROX. worldMarkets stays null (null-guarded in the loop).
    // if(L && window.buildWorldMarketsScreen) worldMarkets = window.buildWorldMarketsScreen(THREE, scene, L);
  }catch(e){ console.warn('world core build failed:', e && e.message); }
  // MAP v4: load terrain → water, THEN the heightAt-dependent realm modules + buildings (below).
  window.__mapV4Ready = !MAP_V4 ? Promise.resolve(null) : (_ldBegin('terrain'), Promise.all([_loadScript('/world-terrain-v4.js?v=20261206a', 'high'), _loadScript('/world-water.js?v=20261207a', 'high')]))   // LOAD 2026-12-06: terrain + water scripts download in parallel (async=false keeps execution order); the water build still waits for the terrain api below
    .then(()=> window.buildWorldTerrainV4({ THREE, scene, camera, base: /[?&]waterways=1\b/.test(location.search) ? '/assets/terrain-ww/' : '/assets/terrain/' }))   // ?waterways=1: patched heightmap + Harbor Ring Canal (tools/carve-ring-canal.py)
    .then(function(api){
      _v4T = api; _v4Meta = api.meta || null; window.__w3dDebug.terrainV4 = api;
      try{ _applyTerrainAF(); }catch(e){}   // C-9: terrain landed after boot — apply the current tier's anisotropy now (it loads at 8)
      try{ _v4Water = _buildV4Water(api); window.__w3dDebug.waterV4 = _v4Water; }catch(e){ console.warn('[map-v4] water build failed:', e && e.message); }
      if(_v4Sky && _v4Water) _v4Sky.setWater(_v4Water);   // sky may have loaded first
      console.info('[map-v4] terrain ready · half', Math.round(api.half||0), 'u · grid centre h', api.heightAt(0,0).toFixed(1), 'u · water', _v4Water ? 'on' : 'off');
      return api;
    })
    .catch(function(e){ window.__mapV4Failed = true; console.warn('[map-v4] terrain failed — flat y=0 fallback:', e && e.message); return null; })
    .then(function(api){ _ldEnd('terrain'); _ldBegin('realm-modules'); try{ __buildRealmModules(); }catch(e){ console.warn('world core build failed:', e && e.message); } _ldEnd('realm-modules'); try{ __kickBuildings(); }catch(e){ console.warn('buildings kick failed:', e && e.message); } return api; })   // ENTER gate needs the terrain + core buildings only, not fabric/canon/dragons/city
    .then(function(api){   // MAP v4 CANON CITY (world-canon-v4.js ← Blender build_canon.py export): Grid, monument, Agora, pads, Meadowfields — solid colliders. LOAD 2026-12-06: canon is NOT in the ENTER critical set, so it builds in parallel instead of blocking grid-fabric/city-v3 (measured 2026-12-06: critical stuck at 4/6 with canon in progress and city-v3 not started). _ldEnd still fires on settle, so ?canoncrit=1 keeps gating on it.
      if(!api){ _ldBegin('canon'); _ldEnd('canon'); return api; }   // terrain-failed fallback: keep the step settled so ?canoncrit=1 cannot hang the gate
      _ldBegin('canon');
      // real maglev train model on the gold ring (owner download, tools/blender/assets/convert-asset.py --opaque)
      // SHADDAI's own maglev (world-train-v2.js, built in code) — preferred; the downloaded GLB stays as fallback
      if(window.__worldTransitApi && window.__worldTransitApi.setTrainModel && window.buildMaglevTrainV2){ try{ const tv2 = window.buildMaglevTrainV2({ THREE }); window.__worldTransitApi.setTrainModel(tv2, tv2.userData.lengthM, 1); if(_v4Sky && _v4Sky.addEmissive) tv2.userData.emissiveMats.forEach(function(m){ _v4Sky.addEmissive(m); }); window.__trainV2 = tv2; }catch(e){ console.warn('[transit] train v2 failed:', e && e.message); } }
      else if(window.__worldTransitApi && window.__worldTransitApi.setTrainModel){ const tl = new GLTFLoader(); tl.setMeshoptDecoder(MeshoptDecoder);
        _qLoad(tl, '/assets/vehicles/maglev-train.glb?v=1', function(g){ try{ window.__worldTransitApi.setTrainModel(g.scene, 60); }catch(e){ console.warn('[transit] train model failed:', e && e.message); } }, function(){}, 1, null); }
      _loadScript('/world-canon-v4.js?v=20261023e', 'high').then(function(){
        const kl = new GLTFLoader(); kl.setDRACOLoader(dracoLoader); kl.setMeshoptDecoder(MeshoptDecoder);
        return window.buildWorldCanonV4({ THREE, scene, loader: kl });
      }).then(function(c){ window.__w3dDebug.canonV4 = c; }).catch(function(e){ console.warn('[map-v4] canon failed:', e && e.message); }).then(function(){ _ldEnd('canon'); });
      return api;   // chain proceeds to grid-fabric/city-v3 now; canon streams in parallel
    })
    .then(_ldStep('grid-fabric', function(api){   // MAP v4 GRID FABRIC (city v3: Commons / NE campus / NW race — Shaddai building library, grid-fabric-v4.json)
      if(!api) return api;
      fetch('/assets/world/track-clear-v4.json').then(function(r){ return r.json(); }).then(function(j){ const m = {}; j.keys.forEach(function(k){ m[k] = 1; }); window.__trackClear = m; }).catch(function(){}).then(function(){ return window.buildWorldClustersV4 ? Promise.resolve() : _loadScript('/world-clusters-v4.js?v=20261115a', 'high'); }).then(function(){
        const gl = new GLTFLoader(); gl.setDRACOLoader(dracoLoader); gl.setMeshoptDecoder(MeshoptDecoder);
        return window.buildWorldClustersV4({ THREE, scene, loader: gl, heightAt: api.heightAt, url: '/assets/world/grid-fabric-v4.json', name: 'grid-fabric-v4',
          onMaterial: function(mat){ const I = window.__clustersV4Internals, g = I && I.glowFor ? I.glowFor(mat) : null; if(g && _v4Sky && _v4Sky.addEmissive) _v4Sky.addEmissive(mat, g); } });   // night glow: real emissive materials only (glass/trim/skylight/artslot/default buckets)   // full <250 m · lod1 <900 · block lod2 <2600
      }).then(function(c){ window.__w3dDebug.gridFabricV4 = c; }).catch(function(e){ console.warn('[map-v4] grid fabric failed:', e && e.message); });
      return api;   // PERF: don't wait for the fabric - it streams in behind the loading screen
    }))
    .then(_ldStep('city-v3', function(api){   // MAP v4 CITY v3 RUNTIME (world-city-v3.js ← markers/plots/art-slots-v4.json): E-prompts, plot beacons (lights = ledger), art slots
      if(!api) return api;
      return _loadScript('/world-city-v3.js?v=20261023a', 'high').then(function(){
        window.__cityV3 = window.buildWorldCityV3({ THREE, scene, heightAt: api.heightAt,
          getPlayer: ()=> ({ pos: (_interiors && _interiors.isInside()) ? null : playerPos }),
          canInteract: ()=> !(typeof bikeMode!=='undefined' && bikeMode) && !(typeof hover!=='undefined' && hover && hover.isRiding && hover.isRiding()) && !((document.getElementById('dossier')||{classList:{contains:()=>false}}).classList.contains('open')) && !(_rideOn()),
          onInteract: m => { if(window.__onCityInteract) window.__onCityInteract(m); else console.info('[city-v3] interact', m.name, m.dashboard_id, m.endpoint); },
          onPing: e => { if(window.__onCityPing) window.__onCityPing(e); } });
        window.__w3dDebug.cityV3 = window.__cityV3;
        return window.__cityV3.ready;
      }).catch(function(e){ console.warn('[map-v4] city v3 failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('city-actions', function(api){   // MAP v4 CITY ACTIONS (world-city-actions.js): E at a marker → action panel (kiosk, hire, academy, seat, home, race, stalls, plots)
      if(!api || !window.__cityV3) return api;
      return _loadScript('/world-city-actions.js?v=20261009c').then(function(){
        window.__cityActions = window.buildCityActions({
          city: window.__cityV3,
          // apiBase: 'https://<api-host>',   // only if the world is not served by the API server itself
          onClose: function(i){ if(i && i.wasLocked && renderer && renderer.domElement.requestPointerLock) try{ renderer.domElement.requestPointerLock(); }catch(_){} }
        });   // sets window.__onCityInteract, which the City v3 onInteract already forwards to
        window.__w3dDebug.cityActions = window.__cityActions;
      }).catch(function(e){ console.warn('[map-v4] city actions failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(function(api){ return _ldDeferGate(api); })   // PROGRESSIVE STARTUP: everything below is far from the spawn → streams in AFTER the sky-dive, one step per idle slot
    // GAMEPLAY SYSTEMS FIRST (mobs + mounts + store panel): they load right after the city actions, ahead of the heavy visual extras (fill / clusters / dragons / wildlife)
    .then(_ldStep('mobs', function(api){   // WILDERNESS MOBS (world-mobs.js): 8 camps, themed enemies, Sparks loot, respawn timer
      if(!api) return api;
      return _loadScript('/world-mobs.js?v=20261206a', 'low').then(function(){
        const _ml = new GLTFLoader(); _ml.setDRACOLoader(dracoLoader); _ml.setMeshoptDecoder(MeshoptDecoder);
        window.__mobs = window.buildWorldMobs({ THREE, scene, camera, heightAt: api.heightAt, terrainMeta: _v4Meta || null,
          wolfModel: { loader: _ml, cloneSkinned, url: '/assets/creatures/wolf.glb' }, characterModel: { loader: _ml, cloneSkinned, url: '/assets/enemies/character.glb', clipsUrl: '/assets/anim/agent-clips.glb' },
          extraCamps: [{ id: 'citadel-guard', kind: 'skeleton', x: 0, z: -4060 * V4_U, n: 6, spread_m: 9 },   /* 2026-10-24 skeleton guard in front of the citadel gate (aggro only within 10 m) */
            { id: 'void-wraiths', kind: 'wraith', x: 150 * V4_U, z: -3980 * V4_U, n: 4, spread_m: 11 },   /* 2026-11-28 void wraiths by the citadel/void gate */
            /* 2026-11-28 pass4 Tier A placed camps: gate boss + castle-approach ambush + void shades; volcano camps ride the biome centre (0.86 = volcano-gate approach factor in world-volcano.js) */
            { id: 'gate-guardian', kind: 'gate_guardian', x: 0, z: -4030 * V4_U, n: 1, spread_m: 9 },
            /* 2026-11-28 pass9: castle camps were anchored at the citadel (x~0, z~-3900 m), ~3.9 km from the keep — derive flank anchors on the real castle approach ribbon (hero-castle -> darkvault, 170 m out, +-16 m flanks; volcano biome-centre precedent) so the guard line reads composed at the castle front */
            /* 2026-11-28 pass19: flank 16 -> 12 m (positions only, no balance change) — at +-16 m the guard line sat at the frame edges behind scatter trees at play distance; +-12 m keeps the formation in view on approach and still clears the 4.5 m walk corridor */
            /* 2026-11-28 pass20: winding-road guard anchor — camps flank the road itself at its -42°/163 m wrap bend (world-realmprops.js roadCtrl), tangent-flanked at the pass19 12 m, so the guard line sits on the real route instead of the old straight bearing */
            ...((()=>{ const L = window.WORLD_LAYOUT || {}; const c = (L.realmModels || []).find(m => m.id === 'hero-castle'); const st = (L.stations || []).find(s => s.id === 'darkvault'); if (!c || !st || !st.pos) return []; let dx = st.pos[0] - c.x, dz = st.pos[1] - c.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl; const fanA = Math.atan2(dz, dx); const pol = (deg, r) => { const a = fanA + deg * Math.PI / 180; return [c.x + Math.cos(a) * r * V4_U, c.z + Math.sin(a) * r * V4_U]; }; const A = pol(-42, 163), B = pol(-18, 152), D = pol(-70, 158); let tx = D[0] - B[0], tz = D[1] - B[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl; const px = -tz, pz = tx, flank = 12 * V4_U, ax = A[0], az = A[1]; return [{ id: 'castle-skeletons-key', kind: 'skeleton', x: ax + px * flank, z: az + pz * flank, n: 3, spread_m: 9, key: 'key-darkforest' }, { id: 'castle-skeletons', kind: 'skeleton', x: ax - px * flank, z: az - pz * flank, n: 3, spread_m: 9 }];   /* owner 2026-12-03: castle guard is skeletons only (bones + skulls) — cultist/mugger camps removed, key stays on the flank camp */ })()),
            /* 2026-11-30 castle-deep lane: outer-bailey guard presence (existing types/stats; gate line + road-wrap ambush) */
            ...((()=>{ const L = window.WORLD_LAYOUT || {}; const c = (L.realmModels || []).find(m => m.id === 'hero-castle'); const st = (L.stations || []).find(s => s.id === 'darkvault'); if (!c || !st || !st.pos) return []; let dx = st.pos[0] - c.x, dz = st.pos[1] - c.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl; const fanA = Math.atan2(dz, dx); const pol = (deg, r) => { const a = fanA + deg * Math.PI / 180; return [c.x + Math.cos(a) * r * V4_U, c.z + Math.sin(a) * r * V4_U]; }; const G = pol(0, 139), GG = pol(0, 148), S = pol(-100, 165); return [{ id: 'castle-bailey-guard', kind: 'skeleton', x: G[0], z: G[1], n: 6, spread_m: 9 }, { id: 'castle-bailey-gate', kind: 'gate_guardian', x: GG[0], z: GG[1], n: 1, spread_m: 9 }, { id: 'castle-road-stalkers', kind: 'stalker', x: S[0], z: S[1], n: 4, spread_m: 10 }]; })()),
            { id: 'void-shades', kind: 'shade', x: -150 * V4_U, z: -4000 * V4_U, n: 3, spread_m: 10, key: 'key-void' },
            { id: 'shadow-wraith', kind: 'shadow_wraith', x: 220 * V4_U, z: -4020 * V4_U, n: 1, spread_m: 10 },
            ...((()=>{ const b = ((window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomes) || []).find(x => x.id === 'volcano'); if (!b) return []; const gx = b.center[0] * 0.86, gz = b.center[1] * 0.86; return [{ id: 'volcano-lavahounds', kind: 'lavahound', x: gx, z: gz, n: 4, spread_m: 10, key: 'key-volcano' }, { id: 'volcano-magmagolem', kind: 'magmagolem', x: b.center[0] * 0.92, z: b.center[1] * 0.92, n: 1, spread_m: 10 }]; })()),
            /* 2026-11-28 realm keys: one key camp per remaining realm wedge (biome-centre factors as volcano; kinds from the camp themes in world-mobs) */
            ...((()=>{ const bs = (window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomes) || []; const out = []; const camp = (id, kind, realm, f, key, n) => { const b = bs.find(x => x.id === realm); if (b) out.push({ id, kind, x: b.center[0] * f, z: b.center[1] * f, n: n || 4, spread_m: 10, key }); };
              camp('desert-mummies', 'mummy', 'desert', 0.9, 'key-desert'); camp('forest-stalkers', 'stalker', 'forest', 0.92, 'key-forest'); camp('meadow-boars', 'boar', 'meadow', 0.9, 'key-meadow'); camp('arctic-wraiths', 'wraith', 'arctic', 0.9, 'key-arctic'); return out; })()),
            /* 2026-11-28 pass8 Tier B placed camps: beach crabs+gulls at the ocean dock/reef edge (dock = shore point; crabs shoreward 0.96, gulls hover seaward 1.02), city drones on the suburb approach (0.86 gate-approach factor, as volcano) */
            ...((()=>{ const bs = (window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomes) || []; const oc = bs.find(x => x.id === 'ocean'), sb = bs.find(x => x.id === 'suburb'); const out = [];
              if (oc) { const dk = oc.dock || [oc.center[0] * 0.66, oc.center[1] * 0.66]; out.push({ id: 'beach-crabs', kind: 'crab', x: dk[0] * 0.96, z: dk[1] * 0.96, n: 4, spread_m: 9, key: 'key-ocean' }, { id: 'beach-gulls', kind: 'gull', x: dk[0] * 1.02, z: dk[1] * 1.02, n: 3, spread_m: 10 }); }
              if (sb) out.push({ id: 'city-drones', kind: 'drone', x: sb.center[0] * 0.86, z: sb.center[1] * 0.86, n: 3, spread_m: 10, key: 'key-suburb' });
              return out; })())],
          getPlayer: ()=> ({ pos: playerPos, alive: (!(_interiors && _interiors.isInside()) || (_interiors.code && _interiors.code() === 'CASTLE')) && (window.__playerHP == null || window.__playerHP > 0) && (!window.WorldCombatMode || window.WorldCombatMode.mobsTarget()) }),   /* castle-deep lane: castle interior guards fight inside the keep */
          nightFactor: ()=> (_v4Sky && _v4Sky.nightFactor != null ? (typeof _v4Sky.nightFactor === 'function' ? _v4Sky.nightFactor() : _v4Sky.nightFactor) : 0),
          onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info),
          isWater: (_v4Water && _v4Water.isWater) ? (x,z)=> _v4Water.isWater(x,z) : null,
          onKill: function(k){ try{ if(window.WorldQuests) { window.WorldQuests.note('kill',1); if(window.WorldQuests.noteMission) window.WorldQuests.noteMission('kill', k); } if(window.ShdSparks) window.ShdSparks.add(k.sparks, 'mob-kill', k.name); const K = JSON.parse(localStorage.getItem('shd_mobkills_v1') || '{"total":0,"by":{}}'); K.total++; K.by[k.type] = (K.by[k.type] || 0) + 1; localStorage.setItem('shd_mobkills_v1', JSON.stringify(K)); }catch(_){}
            if(window.Navi && window.Navi.toast) window.Navi.toast(k.name + ' defeated  +' + k.sparks + ' Sparks' + (k.night ? ' (night bonus)' : '') + (window.WorldCopy ? '  \u2014 ' + window.WorldCopy.pick('toasts.mob_kill') : '')); } });
        if(window.__mobs && window.__mobs.on) window.__mobs.on('pickupStart', function(){ _playPlayerInteraction('pickup', { requireSlow: true }); });   // animations polish: bend/reach as the drop starts its collect flight; grant timing unchanged
        window.__w3dDebug.mobs = window.__mobs; return api;
      }).catch(function(e){ console.warn('[mobs] failed', e && e.message); return api; });
    }))
    .then(_ldStep('dragonfish', function(api){   // DEEP-WATER DRAGON-FISH (world-dragonfish.js): rare telegraphed hazard for swimmers; boats safe
      if(!api || !window.buildWorldDragonFish) return api;
      try {
        window.__dragonFish = window.buildWorldDragonFish({ THREE, scene,
          getPlayer: ()=> ({ pos: playerPos, alive: !(_interiors && _interiors.isInside()) && (window.__playerHP == null || window.__playerHP > 0), swimming: !!_swimming,
            inBoat: !!(_onTrain || veh.mode || _rideOn() || (hover && hover.isRiding && hover.isRiding()) || (window.__naval && window.__naval.active && window.__naval.active())) }),
          waterHeightAt: (_v4Water && _v4Water.waterHeightAt) ? (x,z)=> _v4Water.waterHeightAt(x,z) : null,
          heightAt: api.heightAt,
          onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info),
          onEvent: function(type){ if(type === 'telegraph' && window.Navi && window.Navi.toast) window.Navi.toast('Something long is circling below…'); } });
        window.__w3dDebug.dragonFish = window.__dragonFish;
      } catch(e){ console.warn('[dragonfish] failed', e && e.message); }
      return api;
    }))
    .then(_ldStep('castle-deep', function(api){   // CASTLE DEEP (world-castle-deep.js): flooded deep serpent boss + interior guard camps (2026-11-30)
      if(!api || !window.buildWorldCastleDeep) return api;
      try {
        const SKEY = 'w3d_castle_serpent_defeated';
        window.__castleDeep = window.buildWorldCastleDeep({ THREE,
          getPlayer: ()=> ({ pos: playerPos, alive: (window.__playerHP == null || window.__playerHP > 0), swimming: !!_swimming }),
          isCastleInside: ()=> !!(_interiors && _interiors.isInside && _interiors.isInside() && _interiors.code && _interiors.code() === 'CASTLE'),
          onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info),
          isDefeated: ()=> { try{ return localStorage.getItem(SKEY) === '1'; }catch(_){ return false; } },
          setDefeated: ()=> { try{ localStorage.setItem(SKEY, '1'); }catch(_){} },
          onDefeat: function(e){ const org = window.__castleInteriorOrigin || { x: 0, z: 0 }; const loot = (window.__mobs && window.__mobs.TYPES && window.__mobs.TYPES.gate_guardian) ? window.__mobs.TYPES.gate_guardian.loot : [40, 58]; const sparks = loot[0] + Math.floor(Math.random() * (loot[1] - loot[0] + 1)); try{ if(window.ShdSparks) window.ShdSparks.add(sparks, 'castle-serpent', 'Castle Serpent'); }catch(_){} try{ if(window.__mobs && window.__mobs.spawnPickup) window.__mobs.spawnPickup(window.__mobs.dropFor ? window.__mobs.dropFor('gate_guardian') : 'holowall', org.x + (e.x || 0), org.z + (e.z || -88), { source: 'castle-serpent', kind: 'gate_guardian', y: -44 }); }catch(_){} if(window.Navi && window.Navi.toast) window.Navi.toast('Castle Serpent defeated  +' + sparks + ' Sparks'); },
          onEvent: function(type){ if(type === 'telegraph' && window.Navi && window.Navi.toast) window.Navi.toast('Something long is circling in the deep water…'); } });
        window.__w3dDebug.castleDeep = window.__castleDeep;
        /* interior guard camps land once the castle room origin exists (first castle entry builds the room) */
        let _campsDone = false;
        const _campIv = setInterval(function(){ if(_campsDone){ clearInterval(_campIv); return; } const org = window.__castleInteriorOrigin; if(!org || !window.__mobs || !window.__mobs.addExtraCamp || !window.WorldCastleDeep) return; _campsDone = true; clearInterval(_campIv); window.WorldCastleDeep.INTERIOR_CAMPS.forEach(function(c){ window.__mobs.addExtraCamp({ id: c.id, kind: c.kind, x: org.x + c.lx, z: org.z + c.lz, y: c.y, n: c.n, spread_m: c.spread_m }); }); }, 1000);
      } catch(e){ console.warn('[castle-deep] failed', e && e.message); }
      return api;
    }))
    .then(_ldStep('mount-ride', function(api){   // MOUNTS (world-mount-ride.js + world-mounts.js): M = Mount Store, E = mount / dismount
      if(!api) return api;
      return Promise.all([_loadScript('/world-mounts.js?v=20261016a', 'low'), _loadScript('/world-mount-ride.js?v=20261105a', 'low')]).then(function(){
        const ml = new GLTFLoader(); ml.setDRACOLoader(dracoLoader); ml.setMeshoptDecoder(MeshoptDecoder);
        window.__interiorsExit = function(){ try{ if(_interiors && _interiors.isInside && _interiors.isInside() && _interiors.exit) _interiors.exit(); }catch(_){} };
        window.__interiorsEnter = function(code){ try{ if(_interiors && _interiors.enter){ if(_interiors.isInside && _interiors.isInside() && _interiors.exit) _interiors.exit(); _interiors.enter(code); } }catch(e){ console.warn('[academy] field trip failed:', e && e.message); } };
        window.__mountRide = window.buildMountRide({ THREE, scene, loader: ml, heightAt: api.heightAt, waterAt: function(x, z){ try{ return (_v4Water && _v4Water.isWater(x, z)) ? _v4Water.waterHeightAt(x, z) : null; }catch(_){ return null; } }, playerPos, mounts: window.WorldMounts, onDismount: function(yaw){ try{ playerAvatar.rotation.set(0, yaw, 0); _avatarYaw = yaw; playerAvatar.position.y = playerPos.y; }catch(_){} } });
        window.__w3dDebug.mountRide = window.__mountRide;
        return api;
      }).catch(function(e){ console.warn('[mount-ride] failed', e && e.message); return api; });
    }))
    .then(_ldStep('fill', function(api){   // MAP v4 FILL (world-fill-v4.js): realm vegetation, waystations, floating islands, bridges
      if(!api || !_v4Meta) return api;
      return _loadScript('/world-fill-v4.js?v=20261011k', 'low').then(function(){
        const fl = new GLTFLoader(); fl.setDRACOLoader(dracoLoader); fl.setMeshoptDecoder(MeshoptDecoder);   // own loader: streams after entry
        _v4Fill = window.buildWorldFillV4({ THREE, scene, camera, loader: fl, heightAt: api.heightAt,
          isWater: (_v4Water && _v4Water.isWater) ? (x, z)=> _v4Water.isWater(x, z) : null, terrainMeta: _v4Meta });
        window.__w3dDebug.fillV4 = _v4Fill;
      }).catch(function(e){ console.warn('[map-v4] fill failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('clusters', function(api){   // MAP v4 DISTRICTS (world-clusters-v4.js ← realm-clusters-v4.json, same file as the Blender scene)
      if(!api) return api;
      if(/[?&]realmclusters=0\b/.test(location.search)) return api;   // MISSING-BUILDINGS fix (2026-11-11): realm districts build by default now (?realmclusters=0 opts out). The old ?realmclusters=1 opt-in never worked — raw 0x08 byte instead of \b in the regex.
      return _loadScript('/world-clusters-v4.js?v=20261115a', 'high').then(function(){
        const cl = new GLTFLoader(); cl.setDRACOLoader(dracoLoader); cl.setMeshoptDecoder(MeshoptDecoder);
        return window.buildWorldClustersV4({ THREE, scene, loader: cl, heightAt: api.heightAt });
      }).then(function(c){ window.__w3dDebug.clustersV4 = c; }).catch(function(e){ console.warn('[map-v4] clusters failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('dragons', function(api){   // MAP v4 CROSSING DRAGONS (world-dragons.js) — one per ring station, beaten = crossing open forever
      if(!api) return api;
      return _loadScript('/world-dragons.js?v=20261203a', 'low').then(function(){
        const dl = new GLTFLoader(); dl.setDRACOLoader(dracoLoader); dl.setMeshoptDecoder(MeshoptDecoder);
        const KEY = 'w3d_dragons_defeated';
        const load = ()=>{ try{ const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; }catch(_){ return []; } };   /* lane17R2: non-array JSON must read as no defeats, not throw inside isDefeated at spawn */
        window.__dragons = window.buildWorldDragons({ THREE, scene, camera, loader: dl, heightAt: api.heightAt,
          layout: window.WORLD_LAYOUT,
          getPlayer: ()=> ({ pos: playerAvatar ? playerAvatar.position : playerPos,
                             alive: !(_interiors && _interiors.isInside()) && (window.__playerHP == null || window.__playerHP > 0) && (!window.WorldCombatMode || window.WorldCombatMode.mobsTarget()) }),
          nightFactor: ()=> (_v4Sky && _v4Sky.nightFactor != null ? (typeof _v4Sky.nightFactor === 'function' ? _v4Sky.nightFactor() : _v4Sky.nightFactor) : 0),
          onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info),
          isDefeated: id => load().indexOf(id) >= 0,
          setDefeated: id => {   /* lane17R9 D1: return true only when the id is verified in storage; false lets the core retry instead of marking persisted. Each attempt re-reads the union base, so a concurrent tab's ids are kept; verify-after-write catches a lost update and retries (bounded). */
            for(let attempt = 0; attempt < 3; attempt++){
              const a = load();
              if(a.indexOf(id) >= 0) return true;
              a.push(id);
              try{ localStorage.setItem(KEY, JSON.stringify(a)); }catch(e){ console.warn('[dragons] defeat save failed for ' + id, e && e.message); return false; }
              if(load().indexOf(id) >= 0) return true;
            }
            console.warn('[dragons] defeat save could not be verified for ' + id + '; core will retry');
            return false;
          },
          // LAIRS (owner 2026-10-23: "dragons sleeping in each terrain ... a mission to defeat each and obtain the shard"): each dragon sleeps on the
          // highest dry ground of its realm 3.75-4.5 km out, off the road axis (+-6..18 deg), instead of perching at the train station. ?dragonlairs=0 = old perches.
          lairFor: /[?&]dragonlairs=0/.test(location.search) ? null : function(st){ if(st.realm === 'void') return { x: 70 * V4_U, z: -4050 * V4_U };   /* the Void dragon sleeps by the citadel's keep gate (owner 2026-10-23) */
            if(st.realm === 'darkforest'){ /* 2026-11-28 castle upgrade: the Darkforest dragon guards the Darkrealm Keep approach (owner: "the dragon in each realm protecting each") — lair on the approach flank; defeat-once pacify is the existing isDefeated/setDefeated save above. 2026-12-01 lane7: flank moved 210/55 -> 205/90 (along/perp m): measured 32.4 m from the castle road (was 66.3 m), inside the 45 m sleep-wake radius so road travellers actually wake the guard; still off-road and outside the bailey (r 224 m) */
              const ca2 = 292 * Math.PI / 180, cx2 = Math.sin(ca2) * 3912 * V4_U, cz2 = -Math.cos(ca2) * 3912 * V4_U;
              let adx = st.pos[0] - cx2, adz = st.pos[1] - cz2; const adl = Math.hypot(adx, adz) || 1; adx /= adl; adz /= adl;
              return { x: cx2 + adx * 205 * V4_U - adz * 90 * V4_U, z: cz2 + adz * 205 * V4_U + adx * 90 * V4_U }; }
            const c0 = Math.atan2(st.pos[0], -st.pos[1]) * 180 / Math.PI, wl = ((_v4Meta && +_v4Meta.water_level_m) || 2) + 6; let best = null;
            for(let dc = -18; dc <= 18; dc += 3){ if(Math.abs(dc) < 6) continue; for(let r = 3750; r <= 4500; r += 75){ const a = (c0 + dc) * Math.PI / 180, x = Math.sin(a) * r * V4_U, z = -Math.cos(a) * r * V4_U, g = api.heightAt(x, z);
              if(g > wl * V4_U && (!best || g > best.g)) best = { x, z, g }; } }
            return best; },
          modelFor: () => '/assets/creatures/dragon-rigged.glb',   // rigged dragon (owner download, 136 bones, fly/idle/walk/run) via tools/blender/assets/export-dragon.py
          cloneSkinned: cloneSkinned });
        window.__w3dDebug.dragons = window.__dragons;
        ['land','roar','swoop'].forEach(function(ev){ window.__dragons.on(ev, function(e){
          if(!e || !e.shake || !e.pos) return; const d = Math.hypot(e.pos.x - playerPos.x, e.pos.z - playerPos.z);
          if(d < 150 * V4_U){ window.__dragonShake && window.__dragonShake(e.shake.intensity, e.shake.duration); } }); });
        window.__dragons.on('defeated', function(e){ if(window.WorldQuests && window.WorldQuests.noteMission) window.WorldQuests.noteMission('dragon', e || {}); if(window.WorldDragonShards) window.WorldDragonShards.award(e); else if(window.__toast) window.__toast('' + (e && e.name || 'The dragon') + ' bows'); });   /* lane16: dragon-gate missions read the same defeated event the shard system already uses */
        window.__dragons.on('wake', function(e){ if(window.__toast) window.__toast('' + (e && e.name || 'A dragon') + ' wakes!'); });
        const _defeatSaveWarned = {};
        window.__dragons.on('defeatSaveFailed', function(e){ const id = e && e.id; if(id && _defeatSaveWarned[id]) return; if(id) _defeatSaveWarned[id] = true; if(window.__toast) window.__toast('Dragon defeat could not be saved — keep this tab open, retrying'); });   /* lane17R9 D1: surface once per dragon; core retries with backoff */
        window.__dragons.on('defeatSaveRecovered', function(e){ if(e && e.id) delete _defeatSaveWarned[e.id]; });
        window.addEventListener('storage', function(e){   /* lane17R9 D2: another tab saved a defeat — union-merge into memory so gate/badge/ride refresh without reload; clear/corrupt values never un-defeat */
          if(!e || e.key !== KEY || e.newValue == null) return;
          let remote; try{ remote = JSON.parse(e.newValue); }catch(_){ return; }
          if(!Array.isArray(remote)) return;
          if(window.__dragons && window.__dragons.syncDefeated) window.__dragons.syncDefeated(remote);
        });
        if(window.WorldDragonShards) window.WorldDragonShards.attach(window.__dragons);
        if(window.WorldTitans) window.WorldTitans.build({ THREE, GLTFLoader, scene, cloneSkinned, heightAt: api.heightAt, meta: _v4Meta, getPlayer: ()=> (playerAvatar ? playerAvatar.position : playerPos), onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info) }).catch(function(e){ console.warn('[titans]', e && e.message); });   /* 2026-10-24 realm titans */
        // element status (slow/burn/root/blind/drain/shock) → optional HUD/controller hook; movement reads __dragons.statusMods().speedMul
        window.__dragons.on('status', function(e){ if(window.__onDragonStatus) try{ window.__onDragonStatus(e); }catch(_){} });
      }).catch(function(e){ console.warn('[map-v4] dragons failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('wildlife', function(api){   // MAP v4 WILDLIFE (world-wildlife-v4.js): wolf packs in the wilderness — calm by day, more + hunting at night
      if(!api || !_v4Meta) return api;
      if(/[?&]wildlife=0/.test(location.search) || window.__isMobile) return api;   // wolves off on phones   // owner wants wolves/skeletons kept (2026-10-03); ?wildlife=0 turns them off for perf tests
      return _loadScript('/world-wildlife-v4.js?v=20261205a', 'low').then(function(){
        const wl = new GLTFLoader(); wl.setMeshoptDecoder(MeshoptDecoder);
        window.__wildlife = window.buildWorldWildlifeV4({ THREE, scene, loader: wl, cloneSkinned, heightAt: api.heightAt, terrainMeta: _v4Meta,
          getPlayer: ()=> ({ pos: playerPos, alive: !(_interiors && _interiors.isInside()) }),
          nightFactor: ()=> (_v4Sky && _v4Sky.nightFactor != null ? (typeof _v4Sky.nightFactor === 'function' ? _v4Sky.nightFactor() : _v4Sky.nightFactor) : 0),
          onHitPlayer: (dmg, kind, info)=> window.__onDragonHit && window.__onDragonHit(dmg, kind, info),
          isWater: (_v4Water && _v4Water.isWater) ? (x,z)=> _v4Water.isWater(x,z) : null });
        window.__w3dDebug.wildlife = window.__wildlife;
      }).catch(function(e){ console.warn('[map-v4] wildlife failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('dragon-ride', function(api){   // MAP v4 DRAGON RIDING (world-dragon-ride.js): H at a Perch pad / Dragon Harness → call + ride your dragon
      if(!api) return api;
      return _loadScript('/world-dragon-ride.js?v=20260928elem', 'low').then(function(){
        return fetch('/assets/world/markers-v4.json').then(r => r.json()).then(function(mj){
          const rl = new GLTFLoader(); rl.setDRACOLoader(dracoLoader); rl.setMeshoptDecoder(MeshoptDecoder);
          window.__dragonRide = window.buildDragonRide({ THREE, scene, loader: rl, cloneSkinned, heightAt: api.heightAt,
            playerPos, markers: (mj && mj.markers) || [], dragons: window.__dragons || null, camera,
            hasSkill: function(id){   // live gate: explicit skill store, else pilot.dragon is earned by bowing a first dragon (w3d_dragons_defeated); fails closed
              try{ if(typeof window.__hasSkill === 'function') return !!window.__hasSkill(id);
                const sk = JSON.parse(localStorage.getItem('w3d_skills_v1') || 'null');
                if(Array.isArray(sk) && sk.indexOf(id) >= 0) return true;
                if(sk && typeof sk === 'object' && sk[id]) return true;
                if(id === 'pilot.dragon'){ const df = JSON.parse(localStorage.getItem('w3d_dragons_defeated') || '[]'); return Array.isArray(df) && df.length > 0; }
                return false; }catch(_){ return false; } } });
          window.__w3dDebug.dragonRide = window.__dragonRide;
          // element breath while riding: hold the left mouse button (capture phase so no projectile fires while mounted)
          const _rb = on => e => { if(e.button !== 0 || !window.__dragonRide.isRiding()) return; e.stopImmediatePropagation(); (window.__dragonRideIn || (window.__dragonRideIn = {})).breath = on; };
          addEventListener('mousedown', _rb(true), true); addEventListener('mouseup', _rb(false), true);
          window.__dragonRide.on('refused', function(e){ if(!window.__toast) return;
            window.__toast({ skill: 'Needs the pilot.dragon skill (Perch access)', far: 'Stand on a Perch pad or at the Dragon Harness',
              airborne: 'Land first, or hover low over a Perch pad', wild: 'That dragon has not bowed to you' }[e.reason] || ('' + e.reason)); });
        });
      }).catch(function(e){ console.warn('[map-v4] dragon ride failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('goto', function(api){   // MAP v4 GOTO (world-goto.js): `?goto=<dashboard_id|marker name>` deep link from the dashboard
      if(!api || !window.__cityV3) return api;
      return _loadScript('/world-goto.js?v=20260927a', 'low').then(function(){
        window.__worldGoto = window.buildWorldGoto({
          city: window.__cityV3,
          getPlayerHandle: function(){ return playerPos; },
          // Not just __worldBuilt && !__spawnBusy: both are already true on the LOADING SCREEN, before
          // ENTER is even clicked (spawn starts 'idle' = not busy). Also require 'in-world' (set right
          // before startSkydive(), i.e. ENTER was pressed) AND __spawnEverBusy (the sky-dive/descent has
          // actually run at least once) so apply() can't fire before worldSpawn.pickPortal() places the
          // player — which would otherwise overwrite our move and never re-fire.
          isReady: function(){
            if(!window.__worldBuilt) return false;
            if(!document.body.classList.contains('in-world')) return false;
            if(!worldSpawn) return true;   // no sky-dive system on this build — in-world is enough
            if(window.__spawnBusy !== false){ window.__gotoIdleAt = 0; return false; }
            if(window.__spawnEverBusy) return true;
            // GOTO FIX 2026-10-09: a run that never sky-dives (intro skipped, headless, deep link) never sets __spawnEverBusy, so
            // goto waited forever. Same fallback the loader's landed check uses: spawn idle + in-world for 4 s straight.
            if(!window.__gotoIdleAt) window.__gotoIdleAt = performance.now();
            return performance.now() - window.__gotoIdleAt > 4000;
          },
          onDone: function(found){   // face the marker the same instant the player arrives (snap, like fast travel)
            if(found && window.__worldGoto && window.__worldGoto.approach) { _look.yaw = _look.tYaw = window.__worldGoto.approach.bearing; }
            if(!found) return;
            // PLAZA_SKATE lands at the park GATE (the raw marker sits inside the deck apron); then hold x/z for ~1 s so the park's
            // late setHeightExtra / spawn settling can't drag the player back
            const T = window.__worldGoto.target, P = window.__hoverPark, name = (T ? String(T.name || '') + ' ' + String(T.dashboard_id || '') : '') + ' ' + location.search;
            if(/PLAZA_SKATE/i.test(name) && P && P.entrance){ playerPos.x = P.entrance.x; playerPos.z = P.entrance.z; }
            const hx = playerPos.x, hz = playerPos.z; let k = 0;
            const hold = setInterval(function(){ if(++k > 10){ clearInterval(hold); return; } playerPos.x = hx; playerPos.z = hz; }, 100);
          }
        });
        window.__worldGoto.resolve();
        if(window.__worldGoto.target){
          let _gotoTries = 0;
          const _gotoIv = setInterval(function(){
            if(window.__worldGoto.apply() || ++_gotoTries > 750) clearInterval(_gotoIv);   // give up after ~5 min (750 * 400ms)
          }, 400);
        }
      }).catch(function(e){ console.warn('[map-v4] goto failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('hud', function(api){   // MAP v4 HUD (world-hud-v4.js): HP / stamina bars, dragon boss bar, pack-hunting chip, SPARKS + city ping toasts
      if(!api) return api;
      return _loadScript('/world-hud-v4.js?v=20260927a', 'low').then(function(){
        window.__hudV4 = window.buildHudV4({
          getHP: ()=> window.__playerHP == null ? 100 : window.__playerHP,
          getStamina: ()=> (_rideOn()) ? window.__dragonRide.stamina() : ((_pctlOut && _pctlOut.stamina != null) ? _pctlOut.stamina : 1),
          dragons: window.__dragons || null, wildlife: window.__wildlife || null });
        window.__w3dDebug.hudV4 = window.__hudV4;
        const _prevCityPing = window.__onCityPing;
        window.__onCityPing = function(e){ if(_prevCityPing) try{ _prevCityPing(e); }catch(_){} window.__hudV4.ping(e); };
      }).catch(function(e){ console.warn('[map-v4] hud failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('void-castle', function(api){   // MAP v4 VOID CASTLE (world-void-castle.js): owner's void-castle aesthetic on the Deep Void pit's north lip — procedural, 28k tris, 11 draws
      if(!api || !_v4Meta) return api;
      return _loadScript('/world-void-castle.js?v=20260927a', 'low').then(function(){
        window.__voidCastle = window.buildWorldVoidCastle({ THREE, scene, heightAt: api.heightAt, terrainMeta: _v4Meta,
          getPlayer: ()=> ({ pos: playerPos }),
          nightFactor: ()=> (_v4Sky && _v4Sky.nightFactor != null ? (typeof _v4Sky.nightFactor === 'function' ? _v4Sky.nightFactor() : _v4Sky.nightFactor) : 0),
          quality: window.__quality });
        const L = window.WORLD_LAYOUT;
        if(L){ L.realmColliders = L.realmColliders || []; Array.prototype.push.apply(L.realmColliders, window.__voidCastle.colliders); }
        const tops = window.WORLD_WALKABLE_TOPS = window.WORLD_WALKABLE_TOPS || [];
        Array.prototype.push.apply(tops, window.__voidCastle.walkableTops);
        if(L && window.buildWorldCollision) window.buildWorldCollision(L);
        window.__w3dDebug.voidCastle = window.__voidCastle;
        /* VOID DUNGEON (world-void-dungeon.js, 2026-11-30): undercroft under the plinth + Deep Gate to the serpent deep */
        return _loadScript('/world-void-dungeon.js?v=20261130a').then(function(){
          window.__voidDungeon = window.buildWorldVoidDungeon({ THREE, scene, castle: window.__voidCastle,
            hasKey: function(k){ return !!(window.WorldGadgets && window.WorldGadgets.has && window.WorldGadgets.has(k)); },
            getPlayer: ()=> ({ pos: playerPos }),
            onDeepGate: function(){ try{ if(_interiors && _interiors.enter){ _interiors.enter('CASTLE'); var org = window.__castleInteriorOrigin; if(org && window.WorldVoidDungeon){ var t = window.WorldVoidDungeon.deepGateTarget(org); playerPos.set(t.x, t.y, t.z); if(_pctlOn && _pctl) _pctl.setPos(t.x, t.y, t.z); } if(window.Navi && window.Navi.toast) window.Navi.toast('Deep Gate — the flooded deep'); } }catch(_){} } });
          if(L){ Array.prototype.push.apply(L.realmColliders, window.__voidDungeon.colliders); }
          Array.prototype.push.apply(tops, window.__voidDungeon.walkableTops);
          if(L && window.buildWorldCollision) window.buildWorldCollision(L);
          var _vdCamps = false; var _vdIv = setInterval(function(){ if(_vdCamps){ clearInterval(_vdIv); return; } if(!window.__mobs || !window.__mobs.addExtraCamp) return; _vdCamps = true; clearInterval(_vdIv); window.__voidDungeon.camps.forEach(function(c){ window.__mobs.addExtraCamp(c); }); }, 1000);
          window.__w3dDebug.voidDungeon = window.__voidDungeon;
        }).catch(function(e){ console.warn('[map-v4] void dungeon failed:', e && e.message); });
      }).catch(function(e){ console.warn('[map-v4] void castle failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('void-realm', function(api){   // DEEP VOID SURFACE (world-void-realm.js, 2026-12-06): rim crystals/beacons/approach + surface encounter camps
      if(!api) return api;
      return _loadScript('/world-void-realm.js?v=20261206a', 'low').then(function(){
        window.__voidRealm = window.buildWorldVoidRealm({ THREE, scene, heightAt: api.heightAt, layout: window.WORLD_LAYOUT });
        var _vrCamps = false; var _vrIv = setInterval(function(){ if(_vrCamps){ clearInterval(_vrIv); return; } if(!window.__mobs || !window.__mobs.addExtraCamp) return; _vrCamps = true; clearInterval(_vrIv); window.__voidRealm.camps.forEach(function(c){ window.__mobs.addExtraCamp(c); }); }, 1000);
        window.__w3dDebug.voidRealm = window.__voidRealm;
      }).catch(function(e){ console.warn('[map-v4] void realm failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('forged-agents', function(api){   // FORGED AGENTS IN-WORLD (world-forged-agents.js, 2026-12-06): dashboard Forge builds reflected as glow-body presence
      if(!api) return api;
      return _loadScript('/world-forged-agents.js?v=20261206a', 'low').then(function(){
        window.__forgedAgents = window.WorldForgedAgents.create({ THREE, scene, heightAt: api.heightAt, bodies: window.WorldBotBodies });
        window.__w3dDebug.forgedAgents = window.__forgedAgents;
      }).catch(function(e){ console.warn('[map-v4] forged agents failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('sky-traffic', function(api){   // MAP v4 SKY TRAFFIC (world-sky-traffic.js): 40 voxel ships on 12 lanes over The Grid, night running lights
      // DISABLED 2026-10-03: 40 moving ships = expensive overhead. Polishing core gameplay first.
      if(!api) return api; return api;   // skip sky-traffic load
      return _loadScript('/world-sky-traffic.js?v=20260928a', 'low').then(function(){
        const sl = new GLTFLoader(); sl.setMeshoptDecoder(MeshoptDecoder);
        window.__skyTraffic = window.buildWorldSkyTraffic({ THREE, scene, loader: sl, heightAt: api.heightAt,
          getPlayer: ()=> ({ pos: playerPos }),
          nightFactor: ()=> (_v4Sky && _v4Sky.nightFactor != null ? (typeof _v4Sky.nightFactor === 'function' ? _v4Sky.nightFactor() : _v4Sky.nightFactor) : 0) });
        window.__w3dDebug.skyTraffic = window.__skyTraffic;
        setTimeout(function(){ try{   // RIDERS: two AI agents ride along on sky-traffic ships (docs/RIDERS.md)
          const R = window.__riders, sh = window.__skyTraffic && window.__skyTraffic._debug && window.__skyTraffic._debug.ships;
          if (R && sh && sh.length) ['ORACLE','NEXUS'].forEach(function(n, i){ const w = sh[(i * 11) % sh.length]; if (w) R.spawnCompanion(n, R.skyShipVehicle(w), 'seat'); });
        }catch(e){ console.warn('[riders] ship companions failed:', e && e.message); } }, 20000);
      }).catch(function(e){ console.warn('[map-v4] sky traffic failed:', e && e.message); }).then(function(){ return api; });
    }))
    .then(_ldStep('interiors-v3', function(api){   // MAP v4 INTERIORS v3 (world-interiors-v3.js): 3,349 walk-in shops/offices/labs/market/homes/culture lane/deed office/campus (docs/INTERIORS-V3.md). Lazy: data index only until you are within 40 m.
      if(!api) return api;
      // furniture library (world-furniture.js, Blender kit K12): registers at once, GLB loads in the background; rooms laid out before it lands keep the box fallback. ?furniture=0 = boxes only
      const furn = /[?&]furniture=0/.test(location.search) ? Promise.resolve() : _loadScript('/world-furniture.js?v=20261206a', 'low').catch(function(e){ console.warn('[furniture] loader failed', e); });
      return furn.then(function(){ return _loadScript('/world-interiors-v3.js?v=20261206a', 'low'); }).then(function(){ return _loadScript('/world-highend-homes.js?v=20261130a'); }).then(function(){   // high-end homes 2026-11-30: registers styles/recipes/furniture builders before interiors build
        // load AFTER highend installs its builders (2026-12-01 lane9): the install wraps
        // lib.load to capture THREE; loading first left THREEref null and every high-end
        // piece fell back to boxes in the live host.
        if(window.SHADDAI_FURNITURE) window.SHADDAI_FURNITURE.load(THREE, GLTFLoader);
        window.__interiorsV3 = window.buildWorldInteriorsV3({ THREE, scene, heightAt: api.heightAt, city: window.__cityV3,
          getPlayer: ()=> ({ pos: (_interiors && _interiors.isInside()) ? null : playerPos }),
          onUse: function(e){ if(window.__onInteriorUse) window.__onInteriorUse(e); else console.info('[interiors-v3] use', e.type, e.kind, e.building.id); },
          onEnter: function(b){ if(window.__hudV4 && window.__hudV4.ping) window.__hudV4.ping({ type: 'info', text: 'Entered ' + b.recipe }); } });
        // E at an interior use point: tell v3 (onUse → launch game / rest / lift), then let city-actions open its panel as usual
        const prev = window.__onCityInteract;
        window.__onCityInteract = function(m){ const mine = window.__interiorsV3.handleInteract(m); if(prev && !(mine && m.interior && m.interior.type === 'lift')) prev(m); };
        window.__w3dDebug.interiorsV3 = window.__interiorsV3;
        // CITY SHOP MENUS (2026-11-28 buildings-furnished lane): interior shop uses (storefront/techlab/forge/gallery/
        // market counters) open the real WorldShops menu — Sparks closed-loop, existing pool prices only. Before this,
        // shop uses fell through to console.info and no menu ever opened in a city shop. Bank kiosks keep their own path.
        (function interiorShopMenus(){
          const prevUse = window.__onInteriorUse, shops = {};
          let panel = null, openKey = null, cat = 'items', selSlot = -1;
          function close(){ if(panel) panel.style.display = 'none'; openKey = null; selSlot = -1; if(window.__interiorsV3 && window.__interiorsV3.setShopSelection) window.__interiorsV3.setShopSelection(null); }
          function spendFn(n, k, i){ return window.ShdSparks ? window.ShdSparks.spend(n, k, i) : false; }
          function toast(m){ if(window.__toast) window.__toast(m); }
          function sync(){ if(window.ShdSparks && window.ShdSparks.sync) window.ShdSparks.sync(); }
          function ensureShopStyle(){
            if(document.getElementById('interiorShopPanelStyle')) return;
            const st = document.createElement('style'); st.id = 'interiorShopPanelStyle';
            st.textContent = [
              '#interiorShopPanel{position:fixed;left:24px;bottom:96px;z-index:9300;width:min(540px,94vw);max-height:min(82vh,760px);overflow:hidden;padding:0;background:linear-gradient(145deg,rgba(4,24,20,.82),rgba(3,10,16,.80) 55%,rgba(2,18,14,.86));border:3px solid #00ff9c;border-radius:22px;color:#eafff5;font:700 16px Rajdhani,Arial,sans-serif;box-shadow:0 0 0 1px rgba(0,255,156,.34),0 0 34px rgba(0,255,156,.38),inset 0 0 0 1px rgba(180,255,226,.16),inset 0 1px 0 rgba(255,255,255,.16);backdrop-filter:blur(10px) saturate(1.25);-webkit-backdrop-filter:blur(10px) saturate(1.25)}',
              '#interiorShopPanel .shop-shell{display:flex;flex-direction:column;max-height:min(82vh,760px)}',
              '#interiorShopPanel .shop-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding:18px 20px 12px;border-bottom:1px solid rgba(0,255,156,.28);background:linear-gradient(180deg,rgba(0,255,156,.10),rgba(0,255,156,0))}',
              '#interiorShopPanel .shop-kicker{font:900 11px Orbitron,Arial,sans-serif;letter-spacing:.24em;color:#8fffd2;text-transform:uppercase}',
              '#interiorShopPanel .shop-title{font:900 24px Orbitron,Arial,sans-serif;letter-spacing:.12em;color:#ffffff;line-height:1.05;margin-top:3px;text-shadow:0 0 16px rgba(0,255,156,.45)}',
              '#interiorShopPanel .shop-balance{display:inline-flex;align-items:center;gap:8px;margin-top:10px;padding:7px 11px;border:1px solid #e8c45c;border-radius:999px;color:#ffe9a8;background:rgba(232,196,92,.08);font-size:15px}',
              '#interiorShopPanel .shop-vine{width:118px;height:44px;flex:0 0 auto;opacity:.95;filter:drop-shadow(0 0 8px rgba(0,255,156,.55))}',
              '#interiorShopPanel .shop-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:12px 20px 10px}',
              '#interiorShopPanel .shop-tab{min-height:44px;padding:9px 10px;border:1px solid rgba(0,255,156,.65);border-radius:13px;background:rgba(0,255,156,.06);color:#bfffe4;font:900 15px Rajdhani,Arial,sans-serif;cursor:pointer}',
              '#interiorShopPanel .shop-tab[aria-pressed="true"]{background:#00ff9c;color:#03130d;box-shadow:0 0 18px rgba(0,255,156,.42)}',
              '#interiorShopPanel .shop-body{overflow:auto;min-height:0;padding:4px 20px 16px;scrollbar-color:#00ff9c rgba(0,0,0,.25)}',
              '#interiorShopPanel .shop-row{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:12px;align-items:center;padding:11px 12px;margin:8px 0;border:1px solid rgba(0,255,156,.22);border-radius:15px;background:linear-gradient(135deg,rgba(255,255,255,.055),rgba(0,255,156,.035));box-shadow:inset 0 1px 0 rgba(255,255,255,.06)}',
              '#interiorShopPanel .shop-row.owned{border-color:rgba(0,255,156,.72);box-shadow:inset 3px 0 0 #00ff9c,0 0 12px rgba(0,255,156,.16)}',
              '#interiorShopPanel .shop-row{cursor:pointer}',
              '#interiorShopPanel .shop-row.selected{border-color:#e8c45c;box-shadow:inset 3px 0 0 #e8c45c,0 0 16px rgba(232,196,92,.35)}',
              '#interiorShopPanel .shop-selinfo{margin:10px 20px 0;padding:10px 12px;border:1px solid rgba(232,196,92,.55);border-radius:13px;background:rgba(232,196,92,.07);font-size:15px;color:#ffe9a8}',
              '#interiorShopPanel .shop-glyph{width:52px;height:52px;border:1px solid rgba(0,255,156,.4);border-radius:13px;background:rgba(0,255,156,.07);display:flex;align-items:center;justify-content:center}',
              '#interiorShopPanel .shop-glyph svg{width:34px;height:34px}',
              '#interiorShopPanel .shop-kind{display:inline-block;padding:2px 8px;border-radius:999px;background:rgba(0,255,156,.16);color:#8fffd2;font:900 11px Orbitron,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase}',
              '#interiorShopPanel .shop-section{margin:14px 2px 4px;font:900 12px Orbitron,Arial,sans-serif;letter-spacing:.2em;color:#8fffd2;text-transform:uppercase}',
              '#interiorShopPanel .shop-name{font-size:18px;line-height:1.08;color:#ffffff}',
              '#interiorShopPanel .shop-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;font-size:13px;line-height:1.2;color:#b9d8cb}',
              '#interiorShopPanel .shop-chip{padding:2px 7px;border:1px solid rgba(0,255,156,.28);border-radius:999px;background:rgba(0,0,0,.18)}',
              '#interiorShopPanel .shop-chip.warn{border-color:rgba(255,107,107,.55);color:#ffc4c4}',
              '#interiorShopPanel .shop-action{min-width:132px;min-height:44px;padding:9px 14px;border:1px solid #00ff9c;border-radius:13px;background:linear-gradient(180deg,#37ffb2,#00d982);color:#03130d;font:900 15px Rajdhani,Arial,sans-serif;cursor:pointer;box-shadow:0 0 14px rgba(0,255,156,.28)}',
              '#interiorShopPanel .shop-action.secondary{background:rgba(0,255,156,.08);color:#bfffe4}',
              '#interiorShopPanel .shop-action:disabled{opacity:.46;cursor:not-allowed;box-shadow:none;filter:grayscale(.25)}',
              '#interiorShopPanel .shop-note{margin:10px 2px 2px;color:#a9cabe;font-size:14px;line-height:1.35}',
              '#interiorShopPanel .shop-wide{width:100%;margin-top:10px}',
              '#interiorShopPanel .shop-foot{display:flex;justify-content:flex-end;padding:12px 20px 18px;border-top:1px solid rgba(0,255,156,.22)}',
              '#interiorShopPanel .shop-close{min-height:42px;padding:8px 16px;border:1px solid rgba(234,255,245,.42);border-radius:12px;background:rgba(255,255,255,.05);color:#eafff5;font:900 15px Rajdhani,Arial,sans-serif;cursor:pointer}',
              '#interiorShopPanel .shop-hp{padding:12px;margin:8px 0 12px;border:1px solid rgba(0,255,156,.26);border-radius:15px;background:rgba(0,0,0,.18)}',
              '#interiorShopPanel .shop-hp-top{display:flex;justify-content:space-between;gap:12px;font-size:17px;color:#ffffff}',
              '#interiorShopPanel .shop-hp-track{height:16px;margin-top:9px;border:1px solid rgba(0,255,156,.68);border-radius:999px;background:rgba(0,0,0,.38);overflow:hidden}',
              '#interiorShopPanel .shop-hp-fill{height:100%;background:linear-gradient(90deg,#00c978,#00ff9c);box-shadow:0 0 14px rgba(0,255,156,.72)}',
              '@media (max-width:640px){#interiorShopPanel{left:50%;transform:translateX(-50%);bottom:12px;width:96vw;max-height:88vh;border-radius:18px;font-size:17px}#interiorShopPanel .shop-shell{max-height:88vh}#interiorShopPanel .shop-head{padding:15px 14px 10px}#interiorShopPanel .shop-title{font-size:21px}#interiorShopPanel .shop-vine{width:82px;height:32px}#interiorShopPanel .shop-tabs{grid-template-columns:repeat(2,minmax(0,1fr));padding:10px 14px 8px}#interiorShopPanel .shop-body{padding:2px 14px 14px}#interiorShopPanel .shop-row{grid-template-columns:44px minmax(0,1fr);gap:9px}#interiorShopPanel .shop-glyph{width:44px;height:44px}#interiorShopPanel .shop-row>div:last-child{grid-column:1/-1}#interiorShopPanel .shop-action{width:100%;min-height:48px}#interiorShopPanel .shop-foot{padding:10px 14px 14px}}'
            ].join('\n');
            document.head.appendChild(st);
          }
          function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
          function chip(text, warn){ return '<span class="shop-chip' + (warn ? ' warn' : '') + '">' + esc(text) + '</span>'; }
          var GLYPHS = {
            item: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8l8-4 8 4v8l-8 4-8-4z" fill="none" stroke="#00ff9c" stroke-width="1.8"/><path d="M4 8l8 4 8-4M12 12v8" fill="none" stroke="#00ff9c" stroke-width="1.8"/></svg>',
            mount: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20c-1-6 2-13 8-15 4-1 6 1 6 3l-3 1c1 4-1 9-4 11" fill="none" stroke="#00ff9c" stroke-width="1.8"/><circle cx="16" cy="7" r="1" fill="#00ff9c"/><path d="M5 20h6" stroke="#00ff9c" stroke-width="1.8"/></svg>',
            race: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4" stroke="#00ff9c" stroke-width="1.8"/><path d="M5 4h13l-3 4 3 4H5" fill="rgba(0,255,156,.25)" stroke="#00ff9c" stroke-width="1.8"/></svg>',
            board: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c6 2 12 2 18-1l-2 3c-5 2-10 2-14 0z" fill="rgba(0,255,156,.25)" stroke="#00ff9c" stroke-width="1.8"/><path d="M7 20h10" stroke="#00ff9c" stroke-width="1.8"/></svg>',
            ship: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15h16l-2 4H7z" fill="rgba(0,255,156,.25)" stroke="#00ff9c" stroke-width="1.8"/><path d="M12 15V5l6 7H12" fill="none" stroke="#00ff9c" stroke-width="1.8"/></svg>',
            health: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" fill="rgba(0,255,156,.3)" stroke="#00ff9c" stroke-width="1.6"/></svg>'
          };
          function row(name, meta, action, kind, owned, slot, stockText){ return '<div class="shop-row' + (owned ? ' owned' : '') + (slot === selSlot ? ' selected' : '') + '" data-sel="' + slot + '" data-sel-name="' + esc(name) + '" data-sel-stock="' + esc(stockText || '') + '" tabindex="0"><div class="shop-glyph">' + (GLYPHS[kind] || GLYPHS.item) + '</div><div><div class="shop-name">' + esc(name) + '</div><div class="shop-meta"><span class="shop-kind">' + esc(kind || 'item') + '</span>' + (meta || '') + '</div></div><div>' + action + '</div></div>'; }
          function mountKind(x){ if(x.kind === 'board') return 'board'; if(/^(kart-|car-)/.test(x.id)) return 'race'; return 'mount'; }
          function actionBtn(attr, id, label, disabled, secondary){ return '<button type="button" class="shop-action' + (secondary ? ' secondary' : '') + '"' + (attr ? ' ' + attr + '="' + esc(id) + '"' : '') + (disabled ? ' disabled aria-disabled="true"' : '') + '>' + esc(label) + '</button>'; }
          function priceBtn(attr, id, price, balance, block){ const cant = !block && balance < price; return actionBtn(attr, id, price + ' Sparks', !!(block || cant)); }
          function affordChip(price, balance, block){ if(block) return chip(block, true); if(balance < price) return chip('Need ' + (price - balance) + ' more', true); return chip('Ready'); }
          function itemBlock(x){
            if(!x || (x.qty || 0) <= 0) return 'Out of stock';
            if(window.WorldGadgets && window.WorldGadgets.CATALOG){ const c = window.WorldGadgets.CATALOG.filter(function(g){ return g.id === x.id; })[0]; if(c){ if(c.stack && window.WorldGadgets.count(x.id) >= c.stack) return 'Carry max'; if(!c.stack && window.WorldGadgets.has(x.id)) return 'Already owned'; } }
            if(window.WorldGear && window.WorldGear.owned && window.WorldGear.owned().some(function(g){ return g.id === x.id; })) return 'Already owned';
            return null;
          }
          function draw(shop, title){
            if(!panel){ ensureShopStyle(); panel = document.createElement('div'); panel.id = 'interiorShopPanel';
              document.body.appendChild(panel);
              panel.addEventListener('click', function(ev){
                const s = shops[openKey]; if(!s) return;
                const c = ev.target.closest('[data-close]'); if(c){ close(); return; }
                const rw = ev.target.closest('[data-sel]'); if(rw){ selSlot = +rw.getAttribute('data-sel'); panel._selName = rw.getAttribute('data-sel-name'); panel._selStock = rw.getAttribute('data-sel-stock'); if(window.__interiorsV3 && window.__interiorsV3.setShopSelection) window.__interiorsV3.setShopSelection({ slot: selSlot }); if(!ev.target.closest('button')){ draw(s, panel._title); return; } }
                const we = ev.target.closest('[data-wequip]'); if(we && window.WorldWearables){ const r = window.WorldWearables.equip(we.getAttribute('data-wequip')); toast(r.msg); draw(s, panel._title); return; }
                const t = ev.target.closest('[data-buy]'); if(t){ const bid = t.getAttribute('data-buy'); const r = s.buy(bid); let msg = r.msg; if(r.ok && window.WorldWearables && window.WorldWearables.shopWearable && window.WorldWearables.shopWearable(bid)){ const e2 = window.WorldWearables.equip(bid); if(e2.ok) msg += ' — equipped'; } toast(msg); sync(); draw(s, panel._title); return; }
                const mb = ev.target.closest('[data-mbuy]'); if(mb && window.WorldMounts){ const r = window.WorldMounts.buy(mb.getAttribute('data-mbuy'), spendFn); toast(r.ok ? 'Bought ' + r.item.name + ' for ' + r.paid + ' Sparks' : r.why); sync(); draw(s, panel._title); return; }
                const ms = ev.target.closest('[data-mstore]'); if(ms){ if(window.__mountRide && window.__mountRide.panel){ close(); window.__mountRide.panel(true); } else toast('Mount Store loading...'); return; }
                const sb = ev.target.closest('[data-sbuy]'); if(sb && window.WorldShips){ const r = window.WorldShips.buy(sb.getAttribute('data-sbuy')); toast(r.ok ? 'Bought ' + r.item.name + ' for ' + r.paid + ' Sparks' : r.why); sync(); draw(s, panel._title); return; }
                const ss = ev.target.closest('[data-ssel]'); if(ss && window.WorldShips){ window.WorldShips.select(ss.getAttribute('data-ssel')); toast('Ship selected'); draw(s, panel._title); return; }
                const hu = ev.target.closest('[data-huse]'); if(hu && window.WorldGadgets){ const r = window.WorldGadgets.use(hu.getAttribute('data-huse')); if(r && !r.ok) toast(r.msg); draw(s, panel._title); return; }
              }); }
            panel._title = title;
            const balance = shop.balance();
            const ownedMap = {}; (shop.owned ? shop.owned() : []).forEach(function(o){ ownedMap[o.id] = o.count || 0; });
            let h = '<div class="shop-shell"><div class="shop-head"><div><div class="shop-kicker">Specialized store</div><div class="shop-title">' + esc(title) + '</div><div class="shop-balance">Balance <b>' + balance + ' Sparks</b></div></div>';
            h += '<svg class="shop-vine" viewBox="0 0 120 44" aria-hidden="true"><path d="M4 34 C28 8 44 42 66 18 C82 2 96 8 114 4" fill="none" stroke="#00ff9c" stroke-width="3" stroke-linecap="round"/><path d="M34 24 q-10-12-22-8 q8 12 22 8M76 14 q-4-14-18-14 q4 14 18 14M98 8 q2-12 14-14 q-2 12-14 14" fill="rgba(0,255,156,.22)" stroke="#00ff9c" stroke-width="2"/></svg></div>';
            // SPECIALIZED STORES (2026-11-28): this counter sells ONE category (WorldShops.storeCategoryFor);
            // other categories live at their own stores. Existing catalogs/prices/buy paths only.
            const CAT_LABEL = { items: 'Items', mounts: 'Mounts & Race', ships: 'Ships', health: 'Health' };
            h += '<div class="shop-note" style="margin:10px 20px 0">This store sells <b>' + esc(CAT_LABEL[cat] || cat) + '</b> only — other goods are at their own stores. Tap a row to highlight it on the shelves.</div>';
            if(selSlot >= 0 && panel._selName) h += '<div class="shop-selinfo">Selected: <b>' + esc(panel._selName) + '</b> — ' + esc(panel._selStock || '') + '</div>';
            h += '<div class="shop-body">';
            let slotN = 0;
            if(cat === 'mounts'){
              if(window.WorldMounts){ const Mo = window.WorldMounts, lost = Mo.lost ? Mo.lost() : [];
                const mRow = function(x){ const own = Mo.has(x.id), price = Mo.replaceCost(x.id), isLost = lost.indexOf(x.id) >= 0;
                  return row(x.name, chip(own ? 'Owned' : (isLost ? 'Lost' : 'Catalog')) + (x.flying ? chip('Flying') : '') + chip(price + ' Sparks') + (own ? '' : affordChip(price, balance, null)), own ? actionBtn(null, null, 'Owned', true, true) : priceBtn('data-mbuy', x.id, price, balance, null), mountKind(x), own, slotN++, own ? 'Already owned' : 'Catalog order — no shelf stock tracked'); };
                const mOwn = Mo.CATALOG.filter(function(x){ return Mo.has(x.id); }), mAvail = Mo.CATALOG.filter(function(x){ return !Mo.has(x.id); });
                if(mOwn.length){ h += '<div class="shop-section">Owned</div>'; mOwn.forEach(function(x){ h += mRow(x); }); }
                if(mAvail.length){ h += '<div class="shop-section">Available</div>'; mAvail.forEach(function(x){ h += mRow(x); }); }
                h += '<button type="button" class="shop-action secondary shop-wide" data-mstore="1">Open Mount Store (summon / ride)</button>';
              } else h += '<div class="shop-note">Mount catalog loading...</div>';
            } else if(cat === 'ships'){
              if(window.WorldShips){ const Ws = window.WorldShips, lost = Ws.lost ? Ws.lost() : [];
                const sRow = function(x){ const own = Ws.has(x.id), price = Ws.replaceCost(x.id), selected = Ws.selected() === x.id, isLost = lost.indexOf(x.id) >= 0;
                  return row(x.name, chip(x.note || 'Ship') + chip(own ? (selected ? 'Selected' : 'Owned') : (isLost ? 'Lost' : price + ' Sparks')) + (own ? '' : affordChip(price, balance, null)), own ? actionBtn('data-ssel', x.id, selected ? 'Selected' : 'Select', selected, selected) : priceBtn('data-sbuy', x.id, price, balance, null), 'ship', own, slotN++, own ? 'Already owned' : 'Catalog order — no shelf stock tracked'); };
                const sOwn = Ws.CATALOG.filter(function(x){ return Ws.has(x.id); }), sAvail = Ws.CATALOG.filter(function(x){ return !Ws.has(x.id); });
                if(sOwn.length){ h += '<div class="shop-section">Owned</div>'; sOwn.forEach(function(x){ h += sRow(x); }); }
                if(sAvail.length){ h += '<div class="shop-section">Available</div>'; sAvail.forEach(function(x){ h += sRow(x); }); }
              } else h += '<div class="shop-note">Ship catalog loading...</div>';
            } else if(cat === 'health'){
              const hp = Math.max(0, Math.min(100, window.__playerHP == null ? 100 : Math.round(window.__playerHP)));
              h += '<div class="shop-hp"><div class="shop-hp-top"><span>Health</span><b>' + hp + ' / 100</b></div><div class="shop-hp-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + hp + '"><div class="shop-hp-fill" style="width:' + hp + '%"></div></div></div>';
              if(window.WorldGadgets){ const G = window.WorldGadgets;
                [['dressing-spray','Dressing Spray','+12 HP'],['cell-regen','Cellular Regenerator','3 HP/s for 12 s']].forEach(function(g){ const n = G.count(g[0]), block = n <= 0 ? 'None carried' : (hp >= 100 ? 'HP full' : null);
                  h += row(g[1], chip('Owned x' + n) + chip(g[2]) + (block ? chip(block, true) : chip('Ready')), actionBtn('data-huse', g[0], 'Use', !!block), 'health', n > 0, slotN++, 'Carried: ' + n); });
                h += '<div class="shop-note">Field gear is earned from missions and pickups, not sold.</div>';
              }
              const np = shop.stock().filter(function(x){ return x.id === 'tl-nano-patch'; })[0], npPrice = np ? np.price : (window.WorldShops ? window.WorldShops.priceOf('tl-nano-patch') : 90), npBlock = np ? itemBlock(np) : 'Not stocked here';
              h += row('Nano Repair Patch', chip(np ? 'Stock x' + np.qty : 'Stocked at techlab / marketplace counters') + chip('Owned x' + (ownedMap['tl-nano-patch'] || 0)) + chip(npPrice + ' Sparks') + affordChip(npPrice, balance, npBlock), priceBtn('data-buy', 'tl-nano-patch', npPrice, balance, npBlock), 'health', (ownedMap['tl-nano-patch'] || 0) > 0, slotN++, np ? 'Stock left: ' + np.qty : 'Not stocked here');
            } else {
              shop.stock().forEach(function(x){ const block = itemBlock(x);
                const sw = (ownedMap[x.id] || 0) > 0 && window.WorldWearables && window.WorldWearables.shopWearable ? window.WorldWearables.shopWearable(x.id) : null;
                const worn = sw && window.WorldWearables.equipped()[sw.slot] === sw.id;
                const act = sw ? actionBtn('data-wequip', x.id, worn ? 'Worn' : 'Equip', !!worn, !!worn) : priceBtn('data-buy', x.id, x.price, balance, block);
                h += row(x.name, chip('Stock x' + x.qty) + chip('Owned x' + (ownedMap[x.id] || 0)) + chip(x.price + ' Sparks') + (sw ? chip(worn ? 'Worn' : 'Ready to wear') : affordChip(x.price, balance, block)), act, 'item', (ownedMap[x.id] || 0) > 0, slotN++, 'Stock left: ' + x.qty); });
            }
            h += '</div><div class="shop-foot"><button type="button" class="shop-close" data-close="1">Close</button></div></div>';
            panel.innerHTML = h; panel.style.display = 'block';
          }
          window.__onInteriorUse = function(e){
            if(e && (e.type === 'shop' || e.type === 'trade' || e.type === 'farm-market') && window.WorldShops){
              const type = window.WorldShops.typeForRecipe(e.building && e.building.recipe) || window.WorldShops.typeForMarker(e.marker) || 'bazaar';
              if(type !== 'bank'){ const key = 'int-' + e.building.id;
                if(openKey === key){ close(); return; }
                if(!shops[key]) shops[key] = window.WorldShops.create({ key: key, type: type, seed: e.building.id });
                openKey = key; selSlot = -1; cat = window.WorldShops.storeCategoryFor ? window.WorldShops.storeCategoryFor(e.building) : 'items';
                const TITLES = { items: type.replace(/-/g, ' ').toUpperCase() + ' SHOP', mounts: 'MOUNT STORE', ships: 'SHIP STORE', health: 'HEALTH STORE' };
                draw(shops[key], TITLES[cat] || TITLES.items); return; } }
            if(prevUse) prevUse(e);
          };
        })();
        _loadScript('/world-interior-levels.js?v=20261023a', 'low').then(function(){ if(window.WorldInteriorLevels) window.WorldInteriorLevels.attach({ THREE, scene, interiors: window.__interiorsV3, getPlayer: function(){ return playerPos; } }); }).catch(function(e){ console.warn('[levels]', e && e.message); });   // building upper floors + roof via the lift
        // REAL AGENTS INSIDE (2026-10-16): staff + seated agents instead of capsules (world-interior-agents.js, ?interioragents=0 = capsules)
        _loadScript('/world-interior-agents.js?v=20261016b', 'low').then(function(){ if(window.WorldInteriorAgents) window.WorldInteriorAgents.attach({ THREE, interiors: window.__interiorsV3, loader: agentBodyLoader, cloneSkinned: cloneSkinned, animLib: _agentAnimLib }); }).catch(function(e){ console.warn('[interior-agents]', e && e.message); });
        _loadScript('/world-furniture-placement.js?v=20261206a').then(function(){ if(window.WorldFurniturePlacement) window.__furniturePlacement = window.WorldFurniturePlacement.attach({ THREE, scene, camera, interiors: window.__interiorsV3, getPlayer: function(){ return playerPos; }, getReefHome: function(){ return window.WorldReefInteriors && window.WorldReefInteriors.descriptorAt ? window.WorldReefInteriors.descriptorAt(playerPos) : null; } }); }).catch(function(e){ console.warn('[furniture-placement]', e && e.message); });   // place owned furniture in an owned home
        // REALM HOMES (world-realm-homes.js, docs/REALM-HOMES.md): earth burrows, cave homes, leaf tree homes, pod homes, arctic domes — instanced, enterable
        return window.__interiorsV3.ready.then(function(){ if(window.WorldRealmInteriors) window.WorldRealmInteriors.sync(); return _loadScript('/world-realm-homes.js?v=20261015c', 'low'); }).then(function(){
          const rh = window.__realmHomes = window.buildWorldRealmHomes({ THREE, scene, heightAt: api.heightAt, interiors: window.__interiorsV3, layout: window.WORLD_LAYOUT });
          const PLAN = { meadow: [['earth-burrow', 6], ['cave-home', 2]], forge: [['forge-home', 4]], darkvault: [['leaf-tree-home', 4]], arctic: [['arctic-dome', 6]] };
          const stVillages = function(plan){ ((window.WORLD_LAYOUT && window.WORLD_LAYOUT.stations) || []).forEach(function(st){
            const p = plan[st.id]; if(!p) return; const len = Math.hypot(st.pos[0], st.pos[1]) || 1, ux = st.pos[0]/len, uz = st.pos[1]/len;
            p.forEach(function(pl, k){ if(rh.types[pl[0]]) rh.village(pl[0], st.pos[0] + ux*(170 + k*90), st.pos[1] + uz*(170 + k*90), pl[1], { radius: 26, seed: 11 + k }); });
          }); };
          stVillages(PLAN);
          // BLENDER HOMES (2026-10-15): K21 forest pods replace the code pod-homes (suburb + harbor); K18 desert homes give the desert station a village.
          // Kits missing / ?homekits=0 -> the old code pod villages.
          const _hkLoader = new GLTFLoader(); _hkLoader.setMeshoptDecoder(MeshoptDecoder);   // home kits ship meshopt+quantization (2026-11-28 fps-terrain lane; plain loader could not decode them)
          const _hk = /[?&]homekits=0/.test(location.search) ? Promise.resolve([]) : Promise.all([
            rh.addGlbKits(_hkLoader, '/assets/kits/shaddai_forest_homes_v01.glb?v=20261128b', [['small', 'Forest pod'], ['long', 'Forest long pod'], ['grand', 'Forest grand pod']].map(function(p){ return { type: 'forest-pod-' + p[0], node: 'home_forest_pod_' + p[0], label: p[1], recipe: 'pod-home' }; })),
            rh.addGlbKits(_hkLoader, '/assets/kits/shaddai_desert_homes_v01.glb?v=20261128b', [['twin_dome', 'Desert twin dome'], ['tower_wing', 'Desert tower wing'], ['battered_block', 'Desert block home'], ['arch_compound', 'Desert arch compound']].map(function(p){ return { type: 'desert-' + p[0].replace('_', '-'), node: 'home_desert_' + p[0], label: p[1], recipe: 'cave-home', sink: 0.15 }; }))
          ]).then(function(r){ return r[0].concat(r[1]); });
          _hk.then(function(added){
            const forest = added.indexOf('forest-pod-small') >= 0, desert = added.indexOf('desert-twin-dome') >= 0;
            stVillages({ suburb: forest ? [['forest-pod-small', 2], ['forest-pod-long', 2], ['forest-pod-grand', 1]] : [['pod-home', 5]],
              harbor: forest ? [['forest-pod-small', 2], ['forest-pod-grand', 1]] : [['pod-home', 3]],
              desert: desert ? [['desert-twin-dome', 2], ['desert-tower-wing', 2], ['desert-battered-block', 2], ['desert-arch-compound', 1]] : null });
            rh.update(playerPos.x, playerPos.z); bootVillageNpcs();
          }).catch(function(e){ console.warn('[realm-homes] blender kits failed:', e && e.message); stVillages({ suburb: [['pod-home', 5]], harbor: [['pod-home', 3]] }); bootVillageNpcs(); });
          // VILLAGE RESIDENTS (world-village-npcs.js): glow-bot shopkeeper/worker/gardener/villagers living in the
          // realm villages + stall/paths/lanterns finish dressing; ?villagenpcs=0 = off. Boots once, after all villages placed.
          function bootVillageNpcs(){ if(window.__villageNpcs || !window.WorldVillageNpcs || /[?&]villagenpcs=0/.test(location.search)) return;
            window.__villageNpcs = window.WorldVillageNpcs.build(THREE, scene, { homes: rh.homes, heightAt: api.heightAt, getPlayer: function(){ return { pos: playerPos }; } });
            window.__w3dDebug.villageNpcs = window.__villageNpcs;
            (function loop(){ requestAnimationFrame(loop); if(window.__villageNpcs) window.__villageNpcs.update(1/60, window.__skyPhase != null ? window.__skyPhase : 0.5); })(); }
          window.__botZone = function(){   // where are we, for the bot rules: city (Grid + realm villages) | interior | fight (Colosseum) | void | wilderness
            if(_interiors && _interiors.isInside()) return (window.__colosseumArena && window.__colosseumArena.group.visible) ? 'fight' : 'interior';
            const b = window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomeAt ? window.WORLD_LAYOUT.biomeAt(playerPos.x, playerPos.z) : null;
            if(b && b.id === 'grid') return 'city'; if(b && b.id === 'void') return 'void';
            return (rh.homes.some(function(h){ return Math.hypot(h.x - playerPos.x, h.z - playerPos.z) < 70*3.889; })) ? 'city' : 'wilderness'; };
          if(window.WorldBots) window.WorldBots.spawnBodies(THREE, scene, api.heightAt, { loader: agentBodyLoader, water: function(x,z){ try{ return _v4Water ? _v4Water.waterHeightAt(x,z) : null; }catch(_){ return null; } }, cloneSkinned: (typeof cloneSkinned !== 'undefined' ? cloneSkinned : null) });
          window.__w3dDebug.realmHomes = rh; setInterval(function(){ try{ rh.update(playerPos.x, playerPos.z); }catch(_){} }, 500);
          return window.__interiorsV3.ready;
        });
      }).catch(function(e){ console.warn('[map-v4] interiors v3 failed:', e && e.message); }).then(function(){ return api; });
    }));
  // terrain.json water (metres, atlas XY: +Y = north) → world-water bodies (game units: x = X·U, z = -Y·U)
  function _buildV4Water(api){
    if(!window.buildWorldWater || !_v4Meta) return null;
    const M = _v4Meta, U = +M.units_per_m || V4_U, P = (xy)=> [xy[0]*U, -xy[1]*U];
    const bodies = [];
    (M.water || []).forEach(function(w){
      const lv = (w.level_m != null ? +w.level_m : (+M.water_level_m || 0)) * U;
      if(w.type === 'ocean'){
        // the ocean realm is an annular SECTOR of the ring (compass degrees, 0 = north/+Y, clockwise → x = r·sinθ, y = r·cosθ)
        const R = (M.realms || []).find(r=> r.id === (w.realm || 'ocean')); if(!R) return;
        const c0 = R.c0 - 2, c1 = R.c1 + 2, r0 = +R.r0_m, r1 = +(R.r1_m || M.rim_m || 4800), poly = [];
        for(let a=c0; a<=c1; a+=3) poly.push(P([r1*Math.sin(a*Math.PI/180), r1*Math.cos(a*Math.PI/180)]));
        for(let a=c1; a>=c0; a-=3) poly.push(P([r0*Math.sin(a*Math.PI/180), r0*Math.cos(a*Math.PI/180)]));
        bodies.push({ type:'ocean', polygon: poly, level: lv });
      } else if(w.type === 'lake' && w.center_m){
        bodies.push({ type:'lake', center: P(w.center_m), radius: (+w.radius_m || 100)*U, level: lv });
      } else if(w.type === 'river' && w.path_m && w.path_m.length > 1){
        bodies.push({ type:'river', path: w.path_m.map(P), width: (+w.width_m || 20)*U, level: lv });
      }
    });
    const wapi = window.buildWorldWater({ THREE, scene, camera, renderer, sun, heightAt: api.heightAt, bodies });
    console.info('[map-v4] water bodies:', bodies.map(b=>b.type).join(','), '· build', wapi && wapi.buildMs, 'ms');
    return wapi;
  }
  // HEAVY GEOMETRY (buildings) is built by buildWorldBuildings, which now CHUNKS the towers across
  // animation frames INTERNALLY so the boot/loading warp keeps painting smoothly instead of freezing
  // on one giant synchronous build. The footprint-measure + collision build + __worldBuilt flag are
  // driven from the onComplete callback so they run ONLY after every tower mesh + post-build steps
  // exist (never on a fixed frame defer that could race the async build). ENTER stays locked until
  // __worldBuilt (the loading gate waits for it). REMOVED here: ambient blimps/cars + the old
  // squarescape/emblem ground GLBs (owner: "sloppy") — terrain is the single ground source now.
  var __PERF_WORLD = false; try{ __PERF_WORLD = /[?&]perf\b/.test(location.search); }catch(_){}
  var __worldT0 = (typeof performance!=='undefined'?performance.now():Date.now());
  function __onWorldBuildingsDone(){
    // Paint the FLUX-generated stone onto the buildings (free HF texture). Marble on all facades; the
    // dedicated library-facade art on QUILL. Loaded once, tiled, sRGB. Runs now that towers exist.
    try{ if(worldBuildings && worldBuildings.applyFacadeTexture){
      const _tl=new THREE.TextureLoader();
      const _mk=(url,rep)=>{ const t=_tl.load(url); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(rep,rep); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t; };
      const _marble=_mk('/assets/textures/marble-facade.jpg?v=1',4);
      ['nexus-hub','aegis','museum','markets-exchange','oracle-spire','source-spire'].forEach(c=>{ try{ worldBuildings.applyFacadeTexture(c,_marble); }catch(_){} });
      try{ worldBuildings.applyFacadeTexture('library', _mk('/assets/textures/library-facade.jpg?v=1',3)); }catch(_){}
    } }catch(e){ console.warn('facade texture', e && e.message); }
    // ── MEASURE REAL BUILDING FOOTPRINTS → collision becomes the building's TRUE solid silhouette ──
    // Removes the abstract "barrier": we measure each building's ACTUAL solid mass from the scene meshes it
    // just built and hand the result to world-collision.js (THREE only exists here, in module scope).
    //
    // The key idea: collision happens at the PLAYER'S feet, so we only measure geometry that occupies the
    // player's ground-level height band. This is what makes the collider hug the visible WALLS instead of a
    // forcefield or a walk-in gap:
    //   • y-band [BAND_LO..BAND_HI]  → keeps walls / towers / plinths (they cross the player's body),
    //                                   DROPS high roof caps, entablatures, floating banners, and the huge
    //                                   flat terrain/plaza slab (all outside the band) so the plaza stays open.
    //   • skip InstancedMesh         → a ring of colonnade/greeble instances has ONE box spanning the whole
    //                                   ring (the old forcefield); the solid core is regular Meshes.
    //   • skip PlaneGeometry         → flat banners / holo-screens / decals are not walls.
    // Round buildings (NEXUS dome, ORACLE spires) become a CIRCLE sized from the CORE mesh (centered on the
    // sector) so off-center decorative satellites don't balloon the radius. Runs ONCE, before NPCs build.
    var __fpT0 = (typeof performance!=='undefined'?performance.now():Date.now());
    try{
      if(L && L.sectors && window.setBuildingFootprints && window.buildWorldCollision){
        scene.updateMatrixWorld(true);                 // ensure matrixWorld is current before measuring
        const ROUND   = { NEXUS:true, ORACLE:true };   // round buildings → circle collider (dome / spires)
        const ASSIGN  = 130;                           // a mesh belongs to a building if its center is within this of the sector center
        const BAND_LO = 4.0, BAND_HI = 10;             // player collision band (world Y): start ABOVE low foundation/base slabs + steps so they aren't measured as walls (that inflated the collider into a "force field" you couldn't approach). Only true upright walls (which rise through y4-10) size the collider now.
        const CORE_R  = 60;                            // round buildings: only meshes centered within this of the sector size the radius (core dome, not satellites)
        const acc = {};
        L.sectors.forEach(s=>{ if(s && s.code && s.code!=='SHADDAI' && s.pos) acc[s.code] = { cx:s.pos[0], cz:s.pos[1], minX:Infinity, maxX:-Infinity, minZ:Infinity, maxZ:-Infinity, coreR:0, anyR:0, n:0 }; });
        const _b=new THREE.Box3(), _c=new THREE.Vector3(), _sz=new THREE.Vector3();
        scene.traverse(o=>{
          if(!o.isMesh || !o.geometry) return;
          if(o.isInstancedMesh) return;                                  // ring-spanning box → skip
          if((o.geometry.type||'') === 'PlaneGeometry') return;          // flat banner / screen / decal → not a wall
          _b.setFromObject(o);
          if(!isFinite(_b.min.x) || !isFinite(_b.max.x)) return;
          _b.getSize(_sz);
          if(_sz.x > 480 || _sz.z > 480) return;                         // terrain / giant slab → never a wall
          if(_b.max.y < BAND_LO || _b.min.y > BAND_HI) return;           // outside the player's ground band (high roof / banner / flat floor) → walk under/over it
          _b.getCenter(_c);
          let best=null, bd=ASSIGN;
          for(const code in acc){ const a=acc[code]; const d=Math.hypot(_c.x-a.cx, _c.z-a.cz); if(d<bd){ bd=d; best=code; } }
          if(!best) return;
          const a=acc[best];
          if(_b.min.x<a.minX) a.minX=_b.min.x; if(_b.max.x>a.maxX) a.maxX=_b.max.x;
          if(_b.min.z<a.minZ) a.minZ=_b.min.z; if(_b.max.z>a.maxZ) a.maxZ=_b.max.z;
          // circle radius = center-distance + mesh horizontal half-size; core meshes (centered on the sector) only
          const rr = Math.hypot(_c.x-a.cx, _c.z-a.cz) + 0.5*Math.max(_sz.x, _sz.z);
          if(rr > a.anyR) a.anyR = rr;
          if(bd < CORE_R && rr > a.coreR) a.coreR = rr;
          a.n++;
        });
        const fp={};
        for(const code in acc){ const a=acc[code]; if(a.n<1 || !isFinite(a.minX)) continue;
          if(ROUND[code]){
            const r = a.coreR > 0 ? a.coreR : a.anyR;                    // prefer the core dome radius; fall back to full spread
            fp[code] = { shape:'circle', cx:a.cx, cz:a.cz, r:Math.round(r) };
          } else {
            fp[code] = { shape:'box', minX:Math.round(a.minX), maxX:Math.round(a.maxX), minZ:Math.round(a.minZ), maxZ:Math.round(a.maxZ) };
          }
        }
        window.__measuredFootprints = fp;              // exposed for the headless diagnostic
        window.setBuildingFootprints(fp);
        window.buildWorldCollision(L);                 // rebuild colliders from the REAL geometry
        console.log('[SOLID-FOOTPRINTS] measured '+Object.keys(fp).length+' buildings from real ground-band geometry', fp);
      }
    }catch(e){ console.warn('footprint measure failed:', e && e.message); }
    if(__PERF_WORLD){ try{ console.log('[perf] footprint measure + collision in', Math.round((typeof performance!=='undefined'?performance.now():Date.now()) - __fpT0), 'ms'); }catch(_){} }
    // OWNER DECISION: agents STAND in their lounges (placed by world.placeAgents) — no wandering NPCs.
    // buildWorldNPCs would duplicate the 7 council agents as walking crowd figures, which is NOT wanted.
    // worldNPCs stays null so no wanderers exist. The update() call below is a no-op on null.
    /* worldNPCs = window.buildWorldNPCs(...) — DISABLED */
    window.__worldBuilt = true;   // set ONLY after every tower mesh + footprints + colliders exist
    _ldEnd('buildings');
    if(__PERF_WORLD){ try{ console.log('[perf] TOTAL world build (towers→footprints)', Math.round((typeof performance!=='undefined'?performance.now():Date.now()) - __worldT0), 'ms'); }catch(_){} }
    console.log('✅ world built (heavy geo chunked across frames for a smooth loader)');
  }

  // Kick off the chunked build. Towers build across frames INSIDE buildWorldBuildings; when every
  // tower + its post-build steps are done, __onWorldBuildingsDone fires (facade textures → footprint
  // measure → collision → __worldBuilt). No fixed frame defer — completion drives sequencing.
  function __kickBuildings(){
  try{
    _ldBegin('buildings');
    console.info('[buildings] L=' + !!L + ' buildWorldBuildings=' + !!window.buildWorldBuildings);
    // Tag all meshes added during building with noCull so the perf guard never hides them
    var _origAdd = scene.add.bind(scene);
    scene.add = function(){ for(var i=0;i<arguments.length;i++){ var o=arguments[i]; if(o && o.traverse) o.traverse(function(m){ if(m.isMesh) m.userData.noCull = true; }); else if(o && o.isMesh) o.userData.noCull = true; } return _origAdd.apply(scene, arguments); };
    if(L && window.buildWorldBuildings){
      worldBuildings = window.buildWorldBuildings(THREE, scene, L, worldTerrain && worldTerrain.heightAt, agentBodyLoader, function(){ scene.add = _origAdd; if(__onWorldBuildingsDone) __onWorldBuildingsDone(); console.info('[buildings] build complete, scene.add restored'); });
      try { if (window.buildWorldAgentWings) window.__agentWingsBuilt = window.buildWorldAgentWings({ THREE: THREE, scene: scene, layout: L, heightAt: worldTerrain && worldTerrain.heightAt }); } catch (e) { console.warn('agent wings build failed:', e && e.message); }
      console.info('[buildings] build started');
    } else {
      console.warn('[buildings] SKIPPED — L=' + !!L + ' buildWorldBuildings=' + !!window.buildWorldBuildings);
      window.__worldBuilt = true;   // no builder present → don't trap the loading gate
      _ldEnd('buildings');
    }
  }catch(e){
    console.warn('buildings build failed:', e && e.message);
    try{ window.__reportErr && window.__reportErr('BUILDINGS BUILD FAILED: '+(e&&e.message)+'\n'+(((e&&e.stack)||'').split('\n').slice(1,5).join('\n'))); }catch(_){}
    window.__worldBuilt = true;      // build threw → don't trap the loading gate on the 9s fallback
    _ldEnd('buildings');
  }
  }
  // MAP v4: towers seat on heightAt at build time → wait for the heightmap (the loading gate waits on
  // __worldBuilt, which __onWorldBuildingsDone sets, so ENTER stays locked until the v4 ground exists).
  if(!MAP_V4) __kickBuildings();   // v4: kicked right after the terrain step inside __mapV4Ready
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — ORACLE ZONE ENHANCEMENTS: real moon-phase hologram, holographic projection
// screens, arcane 3D decor (constellations / orbiting rings / pedestals / star dust), and a
// freshened QUILL library reading-nook. Pure Three.js primitives, materials reused, no
// per-frame allocation. Builds once; the moon fades in ONLY while the player stands on the
// Oracle "lunar phase" pad. Matches the neon/cyber palette (ORACLE purple #c084fc + cyan).
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L = window.WORLD_LAYOUT;
  const OR = (L && L.sector && L.sector('ORACLE') && L.sector('ORACLE').pos) || [260,0];   // ORACLE sector centre
  const QU = (L && L.sector && L.sector('QUILL')  && L.sector('QUILL').pos)  || [130,225];  // QUILL library
  const ORX = OR[0], ORZ = OR[1], QUX = QU[0], QUZ = QU[1];
  const PURPLE = 0xc084fc, CYAN = 0x27e0ff, TEAL = 0x5ff0e0, GOLD = 0xffcf4a, WARM = 0xffb46a;

  // ── small reusable canvas-texture signage (built once each) ──
  function labelTex(text, sub, accent){
    const c=document.createElement('canvas'); c.width=512; c.height=160; const g=c.getContext('2d');
    g.clearRect(0,0,512,160);
    g.font='700 54px Orbitron, sans-serif'; g.textAlign='center'; g.textBaseline='middle';
    g.shadowColor=accent; g.shadowBlur=22; g.fillStyle=accent; g.fillText(text,256, sub?60:80);
    if(sub){ g.shadowBlur=8; g.font='400 26px monospace'; g.fillStyle='#dfeaff'; g.fillText(sub,256,116); }
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
  }

  // ── HOLOGRAPHIC SCREEN material (shared): translucent cyan/teal glass + scanlines + flicker + glow ──
  const holoUniforms = { uTime:{value:0}, uColor:{value:new THREE.Color(TEAL)}, uReveal:{value:1} };
  function makeHoloMat(color){
    return new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, side:THREE.DoubleSide, blending:THREE.AdditiveBlending,
      uniforms:{ uTime:holoUniforms.uTime, uColor:{value:new THREE.Color(color||TEAL)}, uReveal:holoUniforms.uReveal },
      vertexShader:'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader:[
        'varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; uniform vec3 uColor; uniform float uReveal;',
        'void main(){',
        '  float scan = 0.5 + 0.5*sin((vUv.y*140.0) - uTime*6.0);',        // travelling scanlines
        '  float fine = 0.85 + 0.15*sin(vUv.y*680.0);',                     // fine raster grain
        '  float edge = smoothstep(0.0,0.06,vUv.x)*smoothstep(1.0,0.94,vUv.x)*smoothstep(0.0,0.06,vUv.y)*smoothstep(1.0,0.94,vUv.y);',
        '  float rim  = 1.0-edge;',                                          // glowing border frame
        '  float flick= 0.9 + 0.1*sin(uTime*40.0)*sin(uTime*13.0);',        // subtle CRT flicker
        '  float fres = pow(1.0-max(dot(vN,vV),0.0),2.0);',
        '  float a = uReveal*flick*( 0.10 + 0.22*scan*fine + 0.55*rim + 0.20*fres );',
        '  vec3 col = uColor*(0.65 + 0.6*scan) + vec3(0.5)*rim;',
        '  gl_FragColor = vec4(col*fine, a);',
        '}'
      ].join('\n')
    });
  }

  // ── ORACLE decor group (constellations, orbiting rings, arcane pedestals, star dust, holo screens) ──
  const oracleGroup = new THREE.Group(); oracleGroup.position.set(ORX,0,ORZ); scene.add(oracleGroup);

  // orbiting arcane rings around the spire crown
  const ringMat = new THREE.MeshBasicMaterial({ color:PURPLE, transparent:true, opacity:0.5, blending:THREE.AdditiveBlending, depthWrite:false });
  const ringMat2= new THREE.MeshBasicMaterial({ color:CYAN,   transparent:true, opacity:0.4, blending:THREE.AdditiveBlending, depthWrite:false });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(14,0.22,8,80), ringMat);  ringA.position.y=34; ringA.rotation.x=Math.PI/2.2;
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(10,0.16,8,64), ringMat2); ringB.position.y=34; ringB.rotation.x=Math.PI/2.6; ringB.rotation.z=0.6;
  oracleGroup.add(ringA, ringB);

  // floating geometric constellations — star points + connecting lines, high above the spire
  const CN=42; const cpos=new Float32Array(CN*3);
  for(let i=0;i<CN;i++){ const a=Math.random()*6.28, r=6+Math.random()*22; cpos[i*3]=Math.cos(a)*r; cpos[i*3+1]=40+Math.random()*26; cpos[i*3+2]=Math.sin(a)*r; }
  const cgeo=new THREE.BufferGeometry(); cgeo.setAttribute('position',new THREE.BufferAttribute(cpos,3));
  oracleGroup.add(new THREE.Points(cgeo, _softPM({ color:0xf0e6ff, size:0.7, transparent:true, opacity:0.9, blending:THREE.AdditiveBlending, depthWrite:false })));
  const lpos=[]; for(let i=0;i<CN;i++){ const j=(i+1+((i*7)%3))%CN; lpos.push(cpos[i*3],cpos[i*3+1],cpos[i*3+2], cpos[j*3],cpos[j*3+1],cpos[j*3+2]); }
  const lgeo=new THREE.BufferGeometry(); lgeo.setAttribute('position',new THREE.Float32BufferAttribute(lpos,3));
  const constellations=new THREE.LineSegments(lgeo, new THREE.LineBasicMaterial({ color:PURPLE, transparent:true, opacity:0.28, blending:THREE.AdditiveBlending, depthWrite:false }));
  oracleGroup.add(constellations);

  // arcane pedestals with slowly spinning crystals (3 around the entrance arc facing the plaza)
  const pedMat=new THREE.MeshStandardMaterial({ color:0x2a1840, emissive:PURPLE, emissiveIntensity:0.25, roughness:0.5, metalness:0.6 });
  const crystalMat=new THREE.MeshBasicMaterial({ color:CYAN, transparent:true, opacity:0.85, blending:THREE.AdditiveBlending });
  const crystals=[];
  for(let k=-1;k<=1;k++){ const ang=Math.PI + k*0.5;   // fan toward world centre (-x from oracle)
    const px=Math.sin(ang)*20, pz=Math.cos(ang)*20;
    const ped=new THREE.Mesh(new THREE.CylinderGeometry(1.5,2.0,3.0,6), pedMat); ped.position.set(px,1.5,pz);
    const cry=new THREE.Mesh(new THREE.IcosahedronGeometry(1.3,0), crystalMat); cry.position.set(px,5.4,pz);
    oracleGroup.add(ped,cry); crystals.push(cry);
  }

  // drifting star dust over the oracle courtyard
  const SD=120; const sdpos=new Float32Array(SD*3), sdph=new Float32Array(SD);
  for(let i=0;i<SD;i++){ const a=Math.random()*6.28,r=Math.random()*34; sdpos[i*3]=Math.cos(a)*r; sdpos[i*3+1]=2+Math.random()*36; sdpos[i*3+2]=Math.sin(a)*r; sdph[i]=Math.random()*6.28; }
  const sdgeo=new THREE.BufferGeometry(); sdgeo.setAttribute('position',new THREE.BufferAttribute(sdpos,3));
  const stardust=new THREE.Points(sdgeo, _softPM({ color:0xd8c8ff, size:0.5, transparent:true, opacity:0.7, blending:THREE.AdditiveBlending, depthWrite:false }));
  oracleGroup.add(stardust);

  // holographic projection screens — hovering translucent panels facing the plaza
  const screens=[];
  function addScreen(dx,dy,dz,w,h,rotY,color){
    const grp=new THREE.Group(); grp.position.set(dx,dy,dz); grp.rotation.y=rotY;
    const panel=new THREE.Mesh(new THREE.PlaneGeometry(w,h), makeHoloMat(color)); grp.add(panel);
    const frame=new THREE.Mesh(new THREE.PlaneGeometry(w*1.06,h*1.06), new THREE.MeshBasicMaterial({ color:color||TEAL, transparent:true, opacity:0.12, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide })); frame.position.z=-0.05; grp.add(frame);
    oracleGroup.add(grp); screens.push({ grp, baseY:dy }); return grp;
  }
  // two side projection screens flanking the entrance + a title screen
  const scrL=addScreen(-14, 9, 16, 9, 5.5,  0.5, TEAL);
  const scrR=addScreen(-14, 9,-16, 9, 5.5, -0.5, CYAN);
  const titleScreen=addScreen(-20, 12, 0, 14, 4, Math.PI/2, PURPLE);
  const titleSign=new THREE.Mesh(new THREE.PlaneGeometry(12,3.6), new THREE.MeshBasicMaterial({ map:labelTex('THE ORACLE','esoteric observatory · lunar archive','#e6ccff'), transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
  titleSign.position.set(0,0,0.06); titleScreen.add(titleSign);

  // ── the "LUNAR PHASE" ground pad — stand on it to summon the moon hologram ──
  const padAng=Math.PI, padR=26;                                   // in front of oracle toward plaza
  const padX=ORX+Math.sin(padAng)*padR, padZ=ORZ+Math.cos(padAng)*padR;
  const padGrp=new THREE.Group(); padGrp.position.set(padX,0.15,padZ); scene.add(padGrp);
  const padRing=new THREE.Mesh(new THREE.RingGeometry(2.6,3.4,48), new THREE.MeshBasicMaterial({ color:PURPLE, transparent:true, opacity:0.6, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
  padRing.rotation.x=-Math.PI/2; padGrp.add(padRing);
  const padDisc=new THREE.Mesh(new THREE.CircleGeometry(2.6,48), new THREE.MeshBasicMaterial({ color:CYAN, transparent:true, opacity:0.14, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
  padDisc.rotation.x=-Math.PI/2; padDisc.position.y=0.02; padGrp.add(padDisc);
  const padSign=new THREE.Mesh(new THREE.PlaneGeometry(6,1.9), new THREE.MeshBasicMaterial({ map:labelTex('◐ LUNAR PHASE','stand here — read tonight’s moon','#cfe0ff'), transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
  padSign.position.y=3.2; padGrp.add(padSign);

  // ── REAL MOON-PHASE HOLOGRAM ──────────────────────────────────────────────────────────
  // Synodic-month phase math (standard). Reference new moon: 2000-01-06 18:14 UTC.
  const SYNODIC=29.530588853, NEWREF=Date.UTC(2000,0,6,18,14,0);
  function moonPhaseFraction(d){ let f=(((d.getTime()-NEWREF)/86400000)%SYNODIC)/SYNODIC; if(f<0) f+=1; return f; } // 0=new .5=full
  // phase angle → light direction in the moon's LOCAL (screen-facing) frame so the terminator is
  // always correct for the viewer: new=dark, first-quarter=right lit, full=lit, last-quarter=left lit.
  const _phaseF = moonPhaseFraction(new Date());
  const _theta  = _phaseF*Math.PI*2;
  const _illum  = (1-Math.cos(_theta))/2;   // illuminated fraction (0..1) — for the readout
  const moonLightLocal = new THREE.Vector3(Math.sin(_theta), 0, -Math.cos(_theta)).normalize();

  const moonMat=new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, blending:THREE.NormalBlending,
    uniforms:{ uTime:{value:0}, uReveal:{value:0}, uLight:{value:moonLightLocal},
      uLit:{value:new THREE.Color(0xdce8ff)}, uDark:{value:new THREE.Color(0x243055)}, uRim:{value:new THREE.Color(PURPLE)} },
    vertexShader:'varying vec3 vNl; varying vec3 vN; varying vec3 vV; void main(){ vNl=normalize(position); vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader:[
      'varying vec3 vNl; varying vec3 vN; varying vec3 vV;',
      'uniform float uTime; uniform float uReveal; uniform vec3 uLight; uniform vec3 uLit; uniform vec3 uDark; uniform vec3 uRim;',
      'void main(){',
      '  float d = dot(normalize(vNl), normalize(uLight));',            // phase terminator in local frame
      '  float lit = smoothstep(-0.12,0.12,d);',                        // soft terminator
      '  float mott = 0.92 + 0.08*sin(vNl.x*22.0)*sin(vNl.y*19.0);',    // faint maria mottling
      '  vec3 col = mix(uDark, uLit, lit)*mott;',
      '  float fres = pow(1.0-max(dot(vN,vV),0.0),3.0);',               // holographic rim light
      '  col += uRim*fres*1.4;',
      '  float scan = 0.94 + 0.06*sin(vNl.y*120.0 - uTime*3.0);',       // hologram scanline shimmer
      '  float flick= 0.94 + 0.06*sin(uTime*30.0);',
      '  float a = uReveal*flick*( 0.30 + 0.55*lit + 0.6*fres )*scan;', // translucent, brighter on lit side + rim
      '  gl_FragColor = vec4(col*scan, a);',
      '}'
    ].join('\n')
  });
  const moonMesh=new THREE.Mesh(new THREE.SphereGeometry(10,48,48), moonMat);
  const moonGroup=new THREE.Group();
  moonGroup.position.set(ORX-46, 92, ORZ-30);   // floats high in the sky over the oracle courtyard
  moonGroup.add(moonMesh);
  // soft halo behind the moon
  const moonHalo=new THREE.Mesh(new THREE.SphereGeometry(13,32,32), new THREE.MeshBasicMaterial({ color:PURPLE, transparent:true, opacity:0.0, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.BackSide }));
  moonGroup.add(moonHalo);
  // projector beam from the pad up toward the moon (thin translucent cone)
  const beamMat=new THREE.MeshBasicMaterial({ color:CYAN, transparent:true, opacity:0.0, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide });
  const beam=new THREE.Mesh(new THREE.CylinderGeometry(0.5,3.0,40,20,1,true), beamMat);
  beam.position.set(padX, 22, padZ); scene.add(beam);
  // phase readout sign under the moon (built once from real phase)
  const phaseName=(function(f){ const names=['New Moon','Waxing Crescent','First Quarter','Waxing Gibbous','Full Moon','Waning Gibbous','Last Quarter','Waning Crescent']; return names[Math.round(f*8)%8]; })(_phaseF);
  const moonReadout=new THREE.Mesh(new THREE.PlaneGeometry(18,5.4), new THREE.MeshBasicMaterial({ map:labelTex(phaseName, Math.round(_illum*100)+'% illuminated · tonight', '#e6ccff'), transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
  moonReadout.position.y=-15; moonGroup.add(moonReadout);

  // ── Oracle dashboard content on the two flanking screens (were blank holo panels) ──
  function dashTex(title, rows, accent){
    const c=document.createElement('canvas'); c.width=512; c.height=320; const g=c.getContext('2d');
    g.clearRect(0,0,512,320);
    g.strokeStyle=accent; g.lineWidth=3; g.globalAlpha=0.85;   // corner brackets
    [[16,16,1,1],[496,16,-1,1],[16,304,1,-1],[496,304,-1,-1]].forEach(function(b){ g.beginPath(); g.moveTo(b[0],b[1]+24*b[3]); g.lineTo(b[0],b[1]); g.lineTo(b[0]+34*b[2],b[1]); g.stroke(); });
    g.globalAlpha=1; g.textAlign='left'; g.textBaseline='middle';
    g.shadowColor=accent; g.shadowBlur=18; g.fillStyle=accent; g.font='700 30px Orbitron, sans-serif'; g.fillText(title, 36, 46);
    g.shadowBlur=0; g.strokeStyle=accent; g.globalAlpha=0.5; g.beginPath(); g.moveTo(36,70); g.lineTo(476,70); g.stroke(); g.globalAlpha=1;
    g.font='400 20px monospace';
    rows.forEach(function(r,i){ const y=108+i*42;
      g.fillStyle='#9fb2d8'; g.textAlign='left'; g.fillText(r[0], 36, y);
      g.fillStyle=accent; g.textAlign='right'; g.shadowColor=accent; g.shadowBlur=8; g.fillText(r[1], 476, y); g.shadowBlur=0;
      g.globalAlpha=0.28; g.fillStyle=accent; g.fillRect(36, y+13, Math.max(0.05,Math.min(1,r[2]||0.5))*440, 3); g.globalAlpha=1;
    });
    g.globalAlpha=0.06; g.fillStyle=accent; for(let y=0;y<320;y+=4) g.fillRect(0,y,512,1); g.globalAlpha=1;
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
  }
  function dashContent(scr, tex){ const p=new THREE.Mesh(new THREE.PlaneGeometry(8.4,5.1), new THREE.MeshBasicMaterial({ map:tex, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide })); p.position.z=0.06; scr.add(p); }
  dashContent(scrL, dashTex('LUNAR ARCHIVE', [['PHASE', phaseName, _phaseF],['ILLUMINATION', Math.round(_illum*100)+'%', _illum],['SYNODIC DAY', (Math.round(_phaseF*29.53*10)/10)+' / 29.5', _phaseF],['SIGN', 'read on the pad ◐', 0.4]], '#7fe9ff'));
  dashContent(scrR, dashTex('ORACLE · OBSERVATORY', [['STATUS', 'ATTUNED', 0.92],['STAR INDEX', '2,548', 0.7],['INSIGHT', 'HIGH', 0.85],['ARCHIVE', 'OPEN', 0.6]], '#8fb4ff'));

  moonGroup.visible=false; scene.add(moonGroup);

  // ── per-frame update (called from animate; playerPos passed in, no allocations) ──
  let reveal=0;   // eased 0..1 presence of the moon hologram
  const _tmp=new THREE.Vector3();
  window._oracleFX={ update:function(t,dt,pp){
    holoUniforms.uTime.value=t;
    ringA.rotation.z = t*0.25; ringB.rotation.z = -t*0.35;
    constellations.rotation.y = t*0.04;
    for(let i=0;i<crystals.length;i++){ const c=crystals[i]; c.rotation.y=t*0.6+i; c.rotation.x=t*0.4; c.position.y=5.4+Math.sin(t*1.2+i)*0.4; }
    // star-dust drift
    const arr=sdgeo.attributes.position.array;
    for(let i=0;i<SD;i++){ arr[i*3+1]+=dt*(1.2+0.6*Math.sin(sdph[i])); if(arr[i*3+1]>40) arr[i*3+1]=2; }
    sdgeo.attributes.position.needsUpdate=true;
    padRing.rotation.z=t*0.5; padDisc.material.opacity=0.10+0.06*(0.5+0.5*Math.sin(t*2.0));
    for(let i=0;i<screens.length;i++){ const s=screens[i]; s.grp.position.y=s.baseY+Math.sin(t*1.1+i)*0.5; }  // gentle hover

    // presence: is the player standing on the lunar pad?
    let on=false; if(pp){ const dx=pp.x-padX, dz=pp.z-padZ; on = (dx*dx+dz*dz) < 16; }   // ~4u radius
    reveal += ((on?1:0)-reveal) * Math.min(1, dt*3.5);                                    // smooth fade in/out
    const showing = reveal>0.01;
    if(moonGroup.visible!==showing){ moonGroup.visible=showing; }
    if(showing){
      moonMat.uniforms.uTime.value=t; moonMat.uniforms.uReveal.value=reveal;
      moonGroup.position.y = 92 + Math.sin(t*0.6)*1.6;                                    // gentle bob
      moonMesh.rotation.y = Math.sin(t*0.15)*0.06;                                        // subtle drift (keeps terminator readable)
      moonMesh.lookAt(camera.position);                                                   // billboard → phase always faces viewer correctly
      moonHalo.material.opacity=0.18*reveal; beam.material.opacity=0.10*reveal;
      moonReadout.lookAt(camera.position.x, moonReadout.getWorldPosition(_tmp).y, camera.position.z);
    } else if(beam.material.opacity!==0){ beam.material.opacity=0; }
  }};
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — QUILL LIBRARY reading-nook: freshened shelving, spines, a reading desk with a
// glowing lamp + open floating book, and readable "THE LIBRARY" signage. Primitives only,
// materials reused, placed in front of the QUILL library facade facing the plaza.
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L = window.WORLD_LAYOUT;
  const QU = (L && L.sector && L.sector('QUILL') && L.sector('QUILL').pos) || [130,225];
  const QX=QU[0], QZ=QU[1], PURPLE=0xb98cff, GOLD=0xffcf4a, WARM=0xffb46a;
  // nook sits just in front of the library, offset toward the plaza (toward world centre)
  const dirx=-QX, dirz=-QZ; const dl=Math.hypot(dirx,dirz)||1; const nx=QX+dirx/dl*34, nz=QZ+dirz/dl*34;
  const faceY=Math.atan2(dirx,dirz);   // face the plaza
  const nook=new THREE.Group(); nook.position.set(nx,0,nz); nook.rotation.y=faceY; scene.add(nook);

  // warm reading-lamp glow lighting the nook (single cheap point light)
  const lamp=new THREE.PointLight(WARM, 0.9, 34, 2.0); lamp.position.set(0,6,0); nook.add(lamp);

  // shared materials
  const woodMat  = new THREE.MeshStandardMaterial({ color:0x2a1c34, roughness:0.7, metalness:0.2, emissive:PURPLE, emissiveIntensity:0.06 });
  const shelfMat = new THREE.MeshStandardMaterial({ color:0x1a1226, roughness:0.8, metalness:0.15 });
  const bookCols = [0xb98cff,0x7dfdfe,0xffad2e,0xff5a8a,0x5ff0e0,0x9b6cff,0xffd166];
  const bookMats = bookCols.map(c=>new THREE.MeshStandardMaterial({ color:c, roughness:0.6, metalness:0.1, emissive:c, emissiveIntensity:0.12 }));

  // two tall bookcases flanking the nook, each filled with instanced book spines
  function bookcase(px, rotY){
    const g=new THREE.Group(); g.position.set(px,0,-4); g.rotation.y=rotY;
    const H=9, W=6, D=1.6, shelves=4;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(W,H,D), shelfMat));                       // carcass
    // shelf boards + a row of book spines per shelf (instanced for cheapness)
    const spineGeo=new THREE.BoxGeometry(0.32,1.5,1.0);
    const perShelf=14, total=shelves*perShelf;
    const inst=new THREE.InstancedMesh(spineGeo, bookMats[0], total);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3();
    let idx=0;
    for(let sh=0; sh<shelves; sh++){
      const sy=-H/2+1.4+sh*(H-2)/shelves;
      const board=new THREE.Mesh(new THREE.BoxGeometry(W-0.3,0.18,D-0.2), woodMat); board.position.set(0,sy-0.85,0); g.add(board);
      for(let b=0;b<perShelf;b++){
        const bx=-W/2+0.6+b*(W-1.1)/(perShelf-1);
        const hh=1.2+Math.random()*0.7;
        s.set(1,hh,1); m.compose(new THREE.Vector3(bx,sy-0.1,0.1), q, s);
        inst.setMatrixAt(idx, m);
        inst.setColorAt(idx, new THREE.Color(bookCols[(b+sh)%bookCols.length]));
        idx++;
      }
    }
    inst.instanceMatrix.needsUpdate=true; if(inst.instanceColor) inst.instanceColor.needsUpdate=true;
    inst.material=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.6, metalness:0.1 });
    g.add(inst); nook.add(g);
  }
  bookcase(-7,  0.25);
  bookcase( 7, -0.25);

  // reading desk + stool
  const desk=new THREE.Mesh(new THREE.BoxGeometry(6,0.4,3), woodMat); desk.position.set(0,3.2,3); nook.add(desk);
  [[-2.6,-1.2],[2.6,-1.2],[-2.6,1.2],[2.6,1.2]].forEach(([lx,lz])=>{ const leg=new THREE.Mesh(new THREE.BoxGeometry(0.3,3,0.3), woodMat); leg.position.set(lx,1.6,3+lz); nook.add(leg); });
  const stool=new THREE.Mesh(new THREE.CylinderGeometry(0.9,0.9,0.4,12), shelfMat); stool.position.set(0,2.0,5.4); nook.add(stool);
  const stoolLeg=new THREE.Mesh(new THREE.CylinderGeometry(0.25,0.25,2,8), woodMat); stoolLeg.position.set(0,1.0,5.4); nook.add(stoolLeg);

  // desk lamp — little glowing orb on a stalk
  const stalk=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.06,1.4,6), woodMat); stalk.position.set(-2.2,4.1,3); nook.add(stalk);
  const bulb=new THREE.Mesh(new THREE.SphereGeometry(0.4,16,16), new THREE.MeshBasicMaterial({ color:WARM })); bulb.position.set(-2.2,4.9,3); nook.add(bulb);

  // open floating book above the desk (two angled pages) — hovers & bobs
  const pageMat=new THREE.MeshStandardMaterial({ color:0xf3ecff, emissive:PURPLE, emissiveIntensity:0.18, roughness:0.5, side:THREE.DoubleSide });
  const openBook=new THREE.Group(); openBook.position.set(1.6,5.2,3);
  const pL=new THREE.Mesh(new THREE.PlaneGeometry(1.5,2.0), pageMat); pL.position.x=-0.78; pL.rotation.y=0.35; pL.rotation.x=-Math.PI/2.3;
  const pR=new THREE.Mesh(new THREE.PlaneGeometry(1.5,2.0), pageMat); pR.position.x= 0.78; pR.rotation.y=-0.35; pR.rotation.x=-Math.PI/2.3;
  openBook.add(pL,pR); nook.add(openBook);

  // readable overhead signage
  const c=document.createElement('canvas'); c.width=512; c.height=140; const g2=c.getContext('2d');
  g2.font='700 60px Orbitron, sans-serif'; g2.textAlign='center'; g2.textBaseline='middle';
  g2.shadowColor='#c9a8ff'; g2.shadowBlur=20; g2.fillStyle='#e6d6ff'; g2.fillText('THE LIBRARY',256,58);
  g2.shadowBlur=6; g2.font='400 24px monospace'; g2.fillStyle='#cdbfff'; g2.fillText('QUILL · writing & knowledge',256,104);
  const signTex=new THREE.CanvasTexture(c); signTex.colorSpace=THREE.SRGBColorSpace; signTex.anisotropy=4;
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(12,3.3), new THREE.MeshBasicMaterial({ map:signTex, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
  sign.position.set(0,12,-4); nook.add(sign);

  // ── LIBRARY DETAIL (2026-07-09): a woven floor rug, floor book-stacks, and a study globe so
  //    the nook reads as a real, lived-in library rather than bare bookcases. All static primitives,
  //    materials reused, added once — zero per-frame cost. ──
  const rug=new THREE.Mesh(new THREE.PlaneGeometry(16,12), new THREE.MeshStandardMaterial({ color:0x241733, roughness:0.95, metalness:0.0, emissive:PURPLE, emissiveIntensity:0.05, side:THREE.DoubleSide }));
  rug.rotation.x=-Math.PI/2; rug.position.set(0,0.06,1.5); nook.add(rug);
  const rugEdge=new THREE.Mesh(new THREE.PlaneGeometry(15,11), new THREE.MeshBasicMaterial({ color:0xb98cff, transparent:true, opacity:0.10, side:THREE.DoubleSide, depthWrite:false }));
  rugEdge.rotation.x=-Math.PI/2; rugEdge.position.set(0,0.07,1.5); nook.add(rugEdge);
  // scattered floor book-stacks (leaning tomes) near the desk & bases of the cases
  function bookStack(px,pz,n,rot){
    const g=new THREE.Group(); g.position.set(px,0,pz); g.rotation.y=rot||0;
    for(let k=0;k<n;k++){ const w=1.1+Math.random()*0.5, d=1.5+Math.random()*0.4, h=0.28+Math.random()*0.12;
      const col=bookCols[(k+px|0)%bookCols.length];
      const bk=new THREE.Mesh(new THREE.BoxGeometry(w,h,d), new THREE.MeshStandardMaterial({ color:col, roughness:0.65, metalness:0.05, emissive:col, emissiveIntensity:0.08 }));
      bk.position.set((Math.random()-0.5)*0.3, 0.16+k*h, (Math.random()-0.5)*0.3); bk.rotation.y=(Math.random()-0.5)*0.25; g.add(bk); }
    nook.add(g);
  }
  bookStack(-4.5, 4.5, 4, 0.3); bookStack(3.8, 5.6, 3, -0.4); bookStack(-6.2, -1.5, 5, 0.1);
  // a study globe on a little stand beside the desk
  const globeStand=new THREE.Mesh(new THREE.CylinderGeometry(0.18,0.28,1.4,10), woodMat); globeStand.position.set(3.4,3.9,3.2); nook.add(globeStand);
  const globe=new THREE.Mesh(new THREE.SphereGeometry(0.85,20,16), new THREE.MeshStandardMaterial({ color:0x1b3b5a, emissive:0x2a6cff, emissiveIntensity:0.18, roughness:0.5, metalness:0.2 }));
  globe.position.set(3.4,5.1,3.2); globe.rotation.z=0.35; nook.add(globe);
  const globeRing=new THREE.Mesh(new THREE.TorusGeometry(0.95,0.05,8,28), new THREE.MeshBasicMaterial({ color:GOLD, toneMapped:false })); globeRing.position.copy(globe.position); globeRing.rotation.x=0.35; nook.add(globeRing);

  window._libraryFX={ update:function(t,dt){
    openBook.position.y=5.2+Math.sin(t*1.1)*0.12; openBook.rotation.y=Math.sin(t*0.5)*0.15;
    lamp.intensity=0.8+0.15*Math.sin(t*3.0);   // soft lamp flicker
    bulb.scale.setScalar(1+0.06*Math.sin(t*3.0));
    globe.rotation.y += dt*0.25;   // slow globe spin — subtle sign of a living study
  }};
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — CHAKRA PATH (headline): 7 glowing chakra floor pads ascend OUTWARD from the Oracle
// observatory (+x, toward the world edge = "ascension"). Step on a pad → a holographic info
// panel (matching the Oracle projection-screen style) fades in showing NAME / GOVERNS / HEALING
// FRUIT, a glowing bridge grows toward the NEXT chakra (stays lit once unlocked), the pad lights
// permanently, and a floating procedural fruit bobs beside it. Pure primitives, materials reused,
// build-once, zero per-frame allocation. Update hook: window._chakraFX.update(t,dt,playerPos).
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L = window.WORLD_LAYOUT;
  const OR = (L && L.sector && L.sector('ORACLE') && L.sector('ORACLE').pos) || [260,0];
  const ORX = OR[0], ORZ = OR[1];
  // 7 chakras, root→crown, laid along +x so the player ascends OUTWARD from the observatory.
  const CH = [
    { c:0xe01e1e, name:'ROOT',         sans:'Muladhara',    gov:'grounding & survival',   fruit:'pomegranate · strawberries · root veg', kind:'pom'   },
    { c:0xff7b1e, name:'SACRAL',       sans:'Svadhisthana', gov:'creativity & emotion',   fruit:'oranges · mango · peaches',             kind:'orange'},
    { c:0xffd21e, name:'SOLAR PLEXUS', sans:'Manipura',     gov:'willpower & confidence', fruit:'banana · pineapple · lemon',            kind:'banana'},
    { c:0x21d07a, name:'HEART',        sans:'Anahata',      gov:'love & compassion',      fruit:'green apple · lime · leafy greens',     kind:'apple' },
    { c:0x1ea0ff, name:'THROAT',       sans:'Vishuddha',    gov:'truth & voice',          fruit:'blueberries · kiwi · coconut water',    kind:'berry' },
    { c:0x4b3bff, name:'THIRD EYE',    sans:'Ajna',         gov:'intuition & insight',    fruit:'purple grapes · plums · blackberries',  kind:'grape' },
    { c:0xa94bff, name:'CROWN',        sans:'Sahasrara',    gov:'consciousness & spirit', fruit:'purple foods · pure water · light',      kind:'lotus' },
  ];
  const PAD_X0 = 292, GAP = 13, PADZ = ORZ, PAD_R = 4.2, PAD_R2 = PAD_R*PAD_R;
  const padX = i => PAD_X0 + i*GAP;

  const root = new THREE.Group(); scene.add(root);   // absolute world coords (no rotation → child==world)

  // ── holographic info-panel texture (built once per chakra), Oracle projection-screen styling ──
  function panelTex(ch){
    const c=document.createElement('canvas'); c.width=512; c.height=320; const g=c.getContext('2d');
    const hex='#'+ch.c.toString(16).padStart(6,'0');
    g.clearRect(0,0,512,320);
    g.textAlign='center'; g.textBaseline='middle';
    g.font='700 52px Orbitron, sans-serif'; g.shadowColor=hex; g.shadowBlur=26; g.fillStyle=hex; g.fillText(ch.name,256,54);
    g.shadowBlur=8; g.font='400 24px monospace'; g.fillStyle='#dfe6ff'; g.fillText(ch.sans+' chakra',256,98);
    g.shadowBlur=4; g.font='700 22px monospace'; g.fillStyle=hex; g.fillText('GOVERNS',256,146);
    g.shadowBlur=6; g.font='400 24px monospace'; g.fillStyle='#eef3ff'; g.fillText(ch.gov,256,178);
    g.shadowBlur=4; g.font='700 22px monospace'; g.fillStyle='#ffd58a'; g.fillText('HEALING FRUIT',256,226);
    // word-wrap the fruit list to fit two lines
    g.shadowBlur=6; g.font='400 22px monospace'; g.fillStyle='#fff2d6';
    const words=ch.fruit.split(' '); let line='', y=260;
    for(let w=0; w<words.length; w++){ const test=line+words[w]+' ';
      if(g.measureText(test).width>470 && line){ g.fillText(line.trim(),256,y); line=words[w]+' '; y+=30; } else line=test; }
    g.fillText(line.trim(),256,y);
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=4; return t;
  }

  // ── procedural fruit (tiny, cheap) — a group that bobs beside its pad ──
  function makeFruit(kind, col){
    const g=new THREE.Group();
    const base=new THREE.MeshStandardMaterial({ color:col, emissive:col, emissiveIntensity:0.35, roughness:0.45, metalness:0.15 });
    const cluster=(color,n,rad,spread)=>{ const m=new THREE.MeshStandardMaterial({ color:color, emissive:color, emissiveIntensity:0.3, roughness:0.4 });
      for(let i=0;i<n;i++){ const s=new THREE.Mesh(new THREE.SphereGeometry(rad,10,10), m);
        s.position.set((Math.random()-0.5)*spread,(Math.random()-0.5)*spread-i*rad*0.5,(Math.random()-0.5)*spread); g.add(s);} };
    if(kind==='pom'){ const b=new THREE.Mesh(new THREE.SphereGeometry(0.85,16,16),base); g.add(b);
      const crown=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.28,0.35,6), new THREE.MeshStandardMaterial({color:0x7a2a2a,emissive:0x5a1010,emissiveIntensity:0.3})); crown.position.y=0.9; g.add(crown); }
    else if(kind==='orange'){ const b=new THREE.Mesh(new THREE.SphereGeometry(0.8,16,16),base); g.add(b);
      const leaf=new THREE.Mesh(new THREE.SphereGeometry(0.18,8,8), new THREE.MeshStandardMaterial({color:0x2fa84a,emissive:0x1c6a2c,emissiveIntensity:0.3})); leaf.scale.set(1.6,0.4,0.9); leaf.position.set(0.2,0.82,0); g.add(leaf); }
    else if(kind==='banana'){ const b=new THREE.Mesh(new THREE.TorusGeometry(0.75,0.2,10,16, Math.PI*0.95), base); b.rotation.z=Math.PI*0.15; g.add(b); }
    else if(kind==='apple'){ const b=new THREE.Mesh(new THREE.SphereGeometry(0.8,16,16),base); b.scale.set(1,0.92,1); g.add(b);
      const stem=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.35,6), new THREE.MeshStandardMaterial({color:0x5a3a1a,emissive:0x000000})); stem.position.y=0.8; g.add(stem); }
    else if(kind==='berry'){ cluster(0x2a6bd8,6,0.34,0.9); }
    else if(kind==='grape'){ cluster(0x6a2fb0,8,0.32,0.85); }
    else { const b=new THREE.Mesh(new THREE.IcosahedronGeometry(0.8,0), base); g.add(b);   // crown = radiant violet lotus-orb
      const halo=new THREE.Mesh(new THREE.SphereGeometry(1.15,16,16), new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.22,blending:THREE.AdditiveBlending,depthWrite:false})); g.add(halo); }
    return g;
  }

  const pads=[], bridges=[];
  for(let i=0;i<CH.length;i++){
    const ch=CH[i], x=padX(i), col=new THREE.Color(ch.c);
    // pad disc + ring + soft rim glow
    const disc=new THREE.Mesh(new THREE.CircleGeometry(PAD_R,40), new THREE.MeshBasicMaterial({ color:ch.c, transparent:true, opacity:0.18, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
    disc.rotation.x=-Math.PI/2; disc.position.set(x,0.12,PADZ); root.add(disc);
    const ring=new THREE.Mesh(new THREE.RingGeometry(PAD_R,PAD_R+0.55,40), new THREE.MeshBasicMaterial({ color:ch.c, transparent:true, opacity:0.55, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
    ring.rotation.x=-Math.PI/2; ring.position.set(x,0.14,PADZ); root.add(ring);
    // ascension beam (lit only once activated)
    const beam=new THREE.Mesh(new THREE.CylinderGeometry(0.15,PAD_R*0.8,10,18,1,true), new THREE.MeshBasicMaterial({ color:ch.c, transparent:true, opacity:0.0, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
    beam.position.set(x,5,PADZ); root.add(beam);
    // colored fill light (cheap fantasy fill for the otherwise-flat outer ground)
    // PERF: NOT added to the scene until the pad is first activated — an unlit light still counts in every
    // material's shader (53→46 lights at spawn for free). Added lazily at activation (rare event = no recompile
    // churn), so the glow appears exactly as before the moment you step on the pad.
    const plight=new THREE.PointLight(ch.c, 0.0, 26, 2.0); plight.position.set(x,4,PADZ);
    // holographic info panel (billboarded, fades in when the player stands on this pad)
    const panel=new THREE.Mesh(new THREE.PlaneGeometry(9,5.6), new THREE.MeshBasicMaterial({ map:panelTex(ch), transparent:true, opacity:0, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
    const panelY=7.2; panel.position.set(x,panelY,PADZ); panel.visible=false; root.add(panel);
    const frame=new THREE.Mesh(new THREE.PlaneGeometry(9.5,6.1), new THREE.MeshBasicMaterial({ color:ch.c, transparent:true, opacity:0, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
    frame.position.set(x,panelY,PADZ-0.05); frame.visible=false; root.add(frame);
    // floating fruit beside the pad (off the walking line, toward +z)
    const fruit=makeFruit(ch.kind, ch.c); fruit.position.set(x, 2.6, PADZ+PAD_R+2.4); fruit.visible=false; root.add(fruit);
    pads.push({ disc, ring, beam, plight, panel, frame, panelY, fruit, col, x, activated:false, pReveal:0, learned:false });
    // bridge from pad i → pad i+1 (grows from this pad; stays lit once unlocked)
    if(i<CH.length-1){
      const grp=new THREE.Group(); grp.position.set(x+PAD_R,0.13,PADZ);   // pivot at edge of this pad
      const len=GAP-PAD_R*2+0.5, w=2.6;
      const strip=new THREE.Mesh(new THREE.PlaneGeometry(len,w), new THREE.MeshBasicMaterial({ color:ch.c, transparent:true, opacity:0.0, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
      strip.rotation.x=-Math.PI/2; strip.position.x=len/2; grp.add(strip);
      grp.scale.x=0.001; root.add(grp);
      bridges.push({ grp, strip, reveal:0, unlocked:false });
    }
  }

  const _v=new THREE.Vector3();
  let _curOn=-1;   // pad the player is currently standing on (for the (L) Learn key)
  window._chakraFX={ update:function(t,dt,pp){
    // which pad is the player standing on?
    let on=-1;
    if(pp){ for(let i=0;i<pads.length;i++){ const dx=pp.x-pads[i].x, dz=pp.z-PADZ; if(dx*dx+dz*dz<PAD_R2){ on=i; break; } } }
    _curOn=on;
    for(let i=0;i<pads.length;i++){
      const p=pads[i], pulse=0.5+0.5*Math.sin(t*2.0+i*0.7);
      // pad glow: brighter once permanently activated
      p.disc.material.opacity = (p.activated?0.30:0.12) + 0.10*pulse;
      p.ring.material.opacity = (p.activated?0.75:0.45) + 0.15*pulse;
      if(i===on && !p.activated){ p.activated=true; if(!p.plight.parent) root.add(p.plight); if(i<bridges.length) bridges[i].unlocked=true; }  // step-to-open
      const litTarget=p.activated?1:0;
      p.pReveal += (litTarget - p.pReveal)*Math.min(1,dt*3);
      p.beam.material.opacity = 0.10*p.pReveal*(0.7+0.3*pulse);
      if(p.plight.parent) p.plight.intensity = 0.9*p.pReveal;
      // fruit bob + slow spin
      // (L) Learn: the healing fruit only appears after the player presses L on this pad.
      p.fruit.visible = p.learned;
      if(p.learned){ p.fruit.position.y = 2.6 + Math.sin(t*1.3+i)*0.35; p.fruit.rotation.y = t*0.5 + i; }
      // info panel: fade in only while standing on THIS pad; billboard when visible
      const panelTarget = (i===on)?1:0;
      const cur = p.panel.material.opacity;
      const na = cur + (panelTarget-cur)*Math.min(1,dt*4);
      const show = na>0.02;
      if(p.panel.visible!==show){ p.panel.visible=show; p.frame.visible=show; }
      if(show){
        p.panel.material.opacity=na; p.frame.material.opacity=na*0.25;
        p.panel.lookAt(camera.position.x, p.panelY, camera.position.z);
        p.frame.lookAt(camera.position.x, p.panelY, camera.position.z);
      } else if(cur!==0){ p.panel.material.opacity=0; p.frame.material.opacity=0; }
    }
    // bridges grow from their source pad and stay lit once unlocked
    for(let i=0;i<bridges.length;i++){ const b=bridges[i];
      b.reveal += ((b.unlocked?1:0)-b.reveal)*Math.min(1,dt*2.2);
      if(b.reveal>0.001){ b.grp.scale.x=Math.max(0.001,b.reveal);
        b.strip.material.opacity = 0.55*b.reveal*(0.75+0.25*Math.sin(t*3.0+i)); }
    }
  }};
  // (L) Learn — reveal the healing fruit for the chakra you're standing on.
  addEventListener('keydown', function(e){ if((e.key==='l'||e.key==='L') && _curOn>=0) pads[_curOn].learned=true; });
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — QUILL LIBRARY: ember-lit upgrade. Adds a flickering FIREPLACE (warm point-light +
// glowing logs + procedural flames) and two AISLES of bookcases the player can walk between,
// deepening the existing reading-nook into a dim, cozy, immersive library. Additive to the
// existing _libraryFX (untouched). Update hook: window._libraryEmberFX.update(t,dt).
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L = window.WORLD_LAYOUT;
  const QU = (L && L.sector && L.sector('QUILL') && L.sector('QUILL').pos) || [130,225];
  const QX=QU[0], QZ=QU[1];
  const dirx=-QX, dirz=-QZ, dl=Math.hypot(dirx,dirz)||1, nx=QX+dirx/dl*34, nz=QZ+dirz/dl*34;
  const faceY=Math.atan2(dirx,dirz);
  const EMBER=0xff7a2a, WARM=0xffb46a, PURPLE=0xb98cff;
  const grp=new THREE.Group(); grp.position.set(nx,0,nz); grp.rotation.y=faceY; scene.add(grp);

  // shared materials
  const woodMat  = new THREE.MeshStandardMaterial({ color:0x241826, roughness:0.75, metalness:0.15, emissive:PURPLE, emissiveIntensity:0.05 });
  const stoneMat = new THREE.MeshStandardMaterial({ color:0x1a1520, roughness:0.9, metalness:0.1 });
  const bookCols = [0xb98cff,0x7dfdfe,0xffad2e,0xff5a8a,0x5ff0e0,0x9b6cff,0xffd166,0xff7a2a];

  // ── FIREPLACE (deep in the nook, local -z toward the library facade) ──
  const fpX=8, fpZ=-12;
  const hearth=new THREE.Mesh(new THREE.BoxGeometry(6,4.5,2.2), stoneMat); hearth.position.set(fpX,2.25,fpZ); grp.add(hearth);
  const firebox=new THREE.Mesh(new THREE.BoxGeometry(4,2.6,0.6), new THREE.MeshBasicMaterial({ color:0x120400 })); firebox.position.set(fpX,1.6,fpZ+1.0); grp.add(firebox);
  const mantel=new THREE.Mesh(new THREE.BoxGeometry(6.8,0.5,2.8), woodMat); mantel.position.set(fpX,4.7,fpZ); grp.add(mantel);
  // glowing logs
  const logMat=new THREE.MeshStandardMaterial({ color:0x3a1c0c, emissive:EMBER, emissiveIntensity:0.5, roughness:0.8 });
  for(let k=-1;k<=1;k++){ const log=new THREE.Mesh(new THREE.CylinderGeometry(0.28,0.28,3.2,8), logMat); log.rotation.z=Math.PI/2; log.rotation.y=k*0.25; log.position.set(fpX+k*0.35,0.9,fpZ+1.0); grp.add(log); }
  const embers=new THREE.Mesh(new THREE.SphereGeometry(1.4,12,10), new THREE.MeshBasicMaterial({ color:EMBER, transparent:true, opacity:0.5, blending:THREE.AdditiveBlending, depthWrite:false })); embers.scale.set(1.4,0.5,0.7); embers.position.set(fpX,0.9,fpZ+1.0); grp.add(embers);
  // procedural flames (additive cones that flicker)
  const flames=[];
  const flameMat=new THREE.MeshBasicMaterial({ color:0xffb02a, transparent:true, opacity:0.8, blending:THREE.AdditiveBlending, depthWrite:false });
  for(let f=0; f<3; f++){ const fl=new THREE.Mesh(new THREE.ConeGeometry(0.55-f*0.12,1.8-f*0.3,10), (f===1)?new THREE.MeshBasicMaterial({color:0xffe27a,transparent:true,opacity:0.85,blending:THREE.AdditiveBlending,depthWrite:false}):flameMat);
    fl.position.set(fpX+(f-1)*0.7, 1.7-f*0.15, fpZ+1.0); grp.add(fl); flames.push(fl); }
  // warm firelight (the ember ambience for the whole nook)
  const fire=new THREE.PointLight(EMBER, 1.4, 78, 1.6); fire.position.set(fpX,3,fpZ+2); grp.add(fire);
  // extra warm fill so the library reads cozy-lit, not too dim
  const libFill=new THREE.PointLight(0xffd9a0, 1.5, 64, 1.7); libFill.position.set(fpX, 7.5, fpZ+8); grp.add(libFill);
  const libFill2=new THREE.PointLight(0xffe6c0, 1.0, 50, 1.8); libFill2.position.set(fpX, 6, fpZ+18); grp.add(libFill2);

  // ── two AISLES of bookcases forming a walkable corridor (behind the existing nook) ──
  function bookcase(px,pz,rotY){
    const g=new THREE.Group(); g.position.set(px,0,pz); g.rotation.y=rotY;
    const H=8.5,W=5,D=1.4,shelves=4;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(W,H,D), new THREE.MeshStandardMaterial({ color:0x181020, roughness:0.85, metalness:0.1 })));
    const spineGeo=new THREE.BoxGeometry(0.3,1.4,0.95), perShelf=12, total=shelves*perShelf;
    const inst=new THREE.InstancedMesh(spineGeo, new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.6, metalness:0.1 }), total);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(); let idx=0;
    for(let sh=0; sh<shelves; sh++){ const sy=-H/2+1.3+sh*(H-2)/shelves;
      const board=new THREE.Mesh(new THREE.BoxGeometry(W-0.3,0.16,D-0.2), woodMat); board.position.set(0,sy-0.8,0); g.add(board);
      for(let b=0;b<perShelf;b++){ const bx=-W/2+0.5+b*(W-1)/(perShelf-1), hh=1.1+Math.random()*0.7;
        s.set(1,hh,1); m.compose(new THREE.Vector3(bx,sy-0.05,0.1), q, s); inst.setMatrixAt(idx,m);
        inst.setColorAt(idx, new THREE.Color(bookCols[(b+sh)%bookCols.length])); idx++; } }
    inst.instanceMatrix.needsUpdate=true; if(inst.instanceColor) inst.instanceColor.needsUpdate=true; g.add(inst); grp.add(g);
  }
  // corridor centered at local z≈-16, walk down the middle (gap 6 between the two rows)
  for(let a=-1;a<=1;a++){ bookcase(a*5.5, -13, 0); bookcase(a*5.5, -19, Math.PI); }
  // a couple of aisle lanterns (dim purple wisps)
  const lanterns=[];
  for(let a=-1;a<=1;a+=2){ const lm=new THREE.Mesh(new THREE.SphereGeometry(0.3,12,12), new THREE.MeshBasicMaterial({color:PURPLE})); lm.position.set(a*3,5.5,-16); grp.add(lm);
    const ll=new THREE.PointLight(PURPLE,1.1,34,2); ll.position.copy(lm.position); grp.add(ll); lanterns.push({lm,ll,ph:a}); }

  window._libraryEmberFX={ update:function(t,dt){
    // fire flicker — irregular warm pulse
    const fk=0.72+0.28*Math.sin(t*11.0)*Math.sin(t*6.3)+0.12*Math.sin(t*23.0);
    fire.intensity=2.6+1.1*fk; fire.color.setHSL(0.05+0.02*fk, 0.85, 0.55);
    embers.material.opacity=0.4+0.2*fk;
    for(let f=0; f<flames.length; f++){ const fl=flames[f]; fl.scale.y=0.8+0.5*Math.abs(Math.sin(t*(9+f*2)+f))+0.2*fk; fl.scale.x=0.85+0.2*Math.sin(t*(7+f)); fl.material.opacity=0.65+0.3*fk; }
    for(let i=0;i<lanterns.length;i++){ lanterns[i].ll.intensity=0.35+0.12*Math.sin(t*3.0+lanterns[i].ph); }
  }};
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — ATMOSPHERE POLISH: drifting glowing orbs, floating runes, ember/petal motes, and a
// soft radial FLOOR GLOW shimmer around the central plaza — tasteful fantasy vibe, existing
// layout untouched, modest counts. Update hook: window._ambienceFX.update(t,dt).
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const root=new THREE.Group(); scene.add(root);

  // ── soft radial floor-glow shimmer (does NOT touch the ground material) ──
  const gc=document.createElement('canvas'); gc.width=256; gc.height=256; const gg=gc.getContext('2d');
  const grd=gg.createRadialGradient(128,128,10,128,128,128);
  grd.addColorStop(0,'rgba(255,224,150,0.55)'); grd.addColorStop(0.4,'rgba(120,200,255,0.22)'); grd.addColorStop(1,'rgba(0,0,0,0)');
  gg.fillStyle=grd; gg.fillRect(0,0,256,256);
  const glowTex=new THREE.CanvasTexture(gc); glowTex.colorSpace=THREE.SRGBColorSpace;
  const floorGlow=new THREE.Mesh(new THREE.PlaneGeometry(520,520), new THREE.MeshBasicMaterial({ map:glowTex, transparent:true, opacity:0.06, blending:THREE.AdditiveBlending, depthWrite:false }));
  floorGlow.rotation.x=-Math.PI/2; floorGlow.position.y=0.05; root.add(floorGlow);

  // ── drifting glowing orbs around the central plaza ──
  const orbCols=[0x27e0ff,0xffcf4a,0xc08cff,0x5ff0e0,0xff7a2a];
  const orbs=[];
  for(let i=0;i<12;i++){ const col=orbCols[i%orbCols.length];
    const o=new THREE.Mesh(new THREE.SphereGeometry(0.6,14,14), new THREE.MeshBasicMaterial({ color:col }));
    const halo=new THREE.Mesh(new THREE.SphereGeometry(1.3,12,12), new THREE.MeshBasicMaterial({ color:col, transparent:true, opacity:0.25, blending:THREE.AdditiveBlending, depthWrite:false }));
    const g=new THREE.Group(); g.add(o,halo);
    const ang=(i/12)*Math.PI*2, rad=70+Math.random()*120;
    g.position.set(Math.cos(ang)*rad, 6+Math.random()*10, Math.sin(ang)*rad); root.add(g);
    orbs.push({ g, bx:g.position.x, bz:g.position.z, by:g.position.y, ph:Math.random()*6.28, sp:0.2+Math.random()*0.3 }); }

  // ── floating runes (mystic glyph planes, billboarded, gently bobbing) ──
  function runeTex(ch,hex){ const c=document.createElement('canvas'); c.width=128; c.height=128; const g=c.getContext('2d');
    g.textAlign='center'; g.textBaseline='middle'; g.font='700 90px serif'; g.shadowColor=hex; g.shadowBlur=24; g.fillStyle=hex; g.fillText(ch,64,72);
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; return t; }
  const glyphs=['✶','☾','✦','◈','♁','۞'], runeHex=['#c08cff','#7dfdfe','#ffcf4a','#5ff0e0','#ff7a8a','#aaccff'];
  const runes=[];
  for(let i=0;i<6;i++){ const r=new THREE.Mesh(new THREE.PlaneGeometry(4,4), new THREE.MeshBasicMaterial({ map:runeTex(glyphs[i],runeHex[i]), transparent:true, depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
    const ang=(i/6)*Math.PI*2+0.5, rad=90+Math.random()*90; r.position.set(Math.cos(ang)*rad, 12+Math.random()*14, Math.sin(ang)*rad); root.add(r); runes.push({ r, by:r.position.y, ph:Math.random()*6.28 }); }

  // ── drifting motes (embers/petals) over the plaza ──
  const MO=180; const mp=new Float32Array(MO*3), mph=new Float32Array(MO);
  for(let i=0;i<MO;i++){ const a=Math.random()*6.28, rr=Math.random()*230; mp[i*3]=Math.cos(a)*rr; mp[i*3+1]=Math.random()*40; mp[i*3+2]=Math.sin(a)*rr; mph[i]=Math.random()*6.28; }
  const mgeo=new THREE.BufferGeometry(); mgeo.setAttribute('position', new THREE.BufferAttribute(mp,3));
  const motes=new THREE.Points(mgeo, _softPM({ color:0xffd9a0, size:0.55, transparent:true, opacity:0.5, blending:THREE.AdditiveBlending, depthWrite:false }));
  root.add(motes);

  window._ambienceFX={ update:function(t,dt){
    floorGlow.material.opacity=0.05+0.02*Math.sin(t*0.5);
    for(let i=0;i<orbs.length;i++){ const o=orbs[i];
      o.g.position.y=o.by+Math.sin(t*o.sp+o.ph)*2.2; o.g.position.x=o.bx+Math.sin(t*0.15+o.ph)*4; o.g.position.z=o.bz+Math.cos(t*0.15+o.ph)*4; }
    for(let i=0;i<runes.length;i++){ const rn=runes[i]; rn.r.position.y=rn.by+Math.sin(t*0.7+rn.ph)*1.5; rn.r.lookAt(camera.position); rn.r.rotation.z=Math.sin(t*0.3+rn.ph)*0.15; }
    const arr=mgeo.attributes.position.array;
    for(let i=0;i<MO;i++){ arr[i*3+1]+=dt*(1.0+0.5*Math.sin(mph[i])); if(arr[i*3+1]>44) arr[i*3+1]=0; arr[i*3]+=Math.sin(t*0.2+mph[i])*dt*0.6; }
    mgeo.attributes.position.needsUpdate=true;
  }};
})();

// ════════════════════════════════════════════════════════════════════════════════════════
// TURTLE — TURTLE STUDIO · MURAL PAINTER / JUMBOTRON. A giant upright neon canvas-screen on a
// frame stands on open desert ground beside TURTLE (The Museum, sector [130,-225]). Its texture
// is a THREE.CanvasTexture backed by an offscreen 1024×600 2D <canvas> that doubles as the
// on-screen "tablet". Step onto the glowing PAINT pad in front → a 2D drawing overlay opens
// (pointer + touch). Every brush stroke draws to the offscreen canvas and flips
// screenTex.needsUpdate=true, so it appears LIVE on the 3D jumbotron. Toolbar = colour swatches,
// brush size, eraser, clear, image upload (fit-to-mural), and "LET IT DRY" which frames +
// vignettes the canvas, freezes it as window._muralFinal (dataURL, NFT hook), plays a shimmer on
// the 3D plane and closes the overlay. Texture only updates while actually drawing. Build-once,
// materials reused, zero per-frame allocation. Hook: window._muralFX.update(t,dt,playerPos).
// ════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L=window.WORLD_LAYOUT;
  const TU=(L&&L.sector&&L.sector('TURTLE')&&L.sector('TURTLE').pos)||[130,-225];
  const TX=TU[0], TZ=TU[1];
  const clen=Math.hypot(TX,TZ)||1, ox=TX/clen, oz=TZ/clen;      // outward unit (from world centre)
  const JBX=TX+ox*95, JBZ=TZ+oz*95;                             // jumbotron centre — 95m out, clear of the R63 building
  const inX=-ox, inZ=-oz;                                       // inward normal → screen faces the viewing area
  const faceY=Math.atan2(inX,inZ);                             // group +z points inward
  const PADX=JBX+inX*15, PADZ=JBZ+inZ*15;                       // PAINT pad, 15m in front of the screen
  const TEAL=0x1fd6c4, MAG=0xff3ea5;
  const INR2=25, OUTR2=100;                                     // step-in radius 5m / re-arm radius 10m
  const SC_W=24, SC_H=14, SC_Y=9;                               // screen 24×14, bottom≈2 top≈16, centre y=9

  // ── 3D FRAME + SCREEN (local space, rotated to face inward) ──────────────────────────────
  const frame=new THREE.Group(); frame.position.set(JBX,0,JBZ); frame.rotation.y=faceY; scene.add(frame);
  const metalMat=new THREE.MeshStandardMaterial({ color:0x12202a, roughness:0.5, metalness:0.6, emissive:TEAL, emissiveIntensity:0.12 });
  const trimMat =new THREE.MeshBasicMaterial({ color:TEAL, toneMapped:false });
  // base platform
  const base=new THREE.Mesh(new THREE.BoxGeometry(SC_W+3,0.6,7), metalMat); base.position.set(0,0.3,0); frame.add(base);
  // vertical posts + top / bottom beams
  const postGeo=new THREE.BoxGeometry(1.1,16.4,1.1);
  const postL=new THREE.Mesh(postGeo, metalMat); postL.position.set(-(SC_W/2+0.6),8.2,0); frame.add(postL);
  const postR=new THREE.Mesh(postGeo, metalMat); postR.position.set( (SC_W/2+0.6),8.2,0); frame.add(postR);
  const beamGeo=new THREE.BoxGeometry(SC_W+2.2,1.0,1.1);
  const beamT=new THREE.Mesh(beamGeo, metalMat); beamT.position.set(0,16.6,0); frame.add(beamT);
  const beamB=new THREE.Mesh(beamGeo, metalMat); beamB.position.set(0,1.4,0);  frame.add(beamB);
  // neon trim strips on the posts
  const stripGeo=new THREE.BoxGeometry(0.18,15.6,0.18);
  const stL=new THREE.Mesh(stripGeo, trimMat); stL.position.set(-(SC_W/2+0.6),8.2,0.62); frame.add(stL);
  const stR=new THREE.Mesh(stripGeo, trimMat); stR.position.set( (SC_W/2+0.6),8.2,0.62); frame.add(stR);

  // ── offscreen 2D canvas (source of the CanvasTexture AND the on-screen tablet) ──
  const CW=1024, CH=600;
  const pcanvas=document.createElement('canvas'); pcanvas.width=CW; pcanvas.height=CH;
  const pctx=pcanvas.getContext('2d');
  function fillGrid(){
    const g=pctx, grd=g.createLinearGradient(0,0,0,CH);
    grd.addColorStop(0,'#0a0f1e'); grd.addColorStop(1,'#0d1830'); g.fillStyle=grd; g.fillRect(0,0,CW,CH);
    g.strokeStyle='rgba(31,214,196,0.12)'; g.lineWidth=1;
    for(let x=0;x<=CW;x+=48){ g.beginPath(); g.moveTo(x,0); g.lineTo(x,CH); g.stroke(); }
    for(let y=0;y<=CH;y+=48){ g.beginPath(); g.moveTo(0,y); g.lineTo(CW,y); g.stroke(); }
  }
  function paintBackdrop(){
    fillGrid(); const g=pctx; g.textAlign='center'; g.textBaseline='middle';
    g.shadowColor='#1fd6c4'; g.shadowBlur=28; g.fillStyle='#1fd6c4'; g.font='700 78px Orbitron, sans-serif'; g.fillText('TURTLE STUDIO',CW/2,CH/2-28);
    g.shadowBlur=10; g.fillStyle='#bfeee9'; g.font='400 30px monospace'; g.fillText('step on the pad to paint the mural',CW/2,CH/2+52);
    g.shadowBlur=0;
  }
  paintBackdrop();
  const screenTex=new THREE.CanvasTexture(pcanvas); screenTex.colorSpace=THREE.SRGBColorSpace; screenTex.anisotropy=4;
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(SC_W,SC_H), new THREE.MeshBasicMaterial({ map:screenTex, toneMapped:false, side:THREE.DoubleSide }));
  screen.position.set(0,SC_Y,0.62); frame.add(screen);
  // glow border (additive, shimmers on "dry")
  const glowMat=new THREE.MeshBasicMaterial({ color:TEAL, transparent:true, opacity:0.30, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide, toneMapped:false });
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(SC_W+1.4,SC_H+1.4), glowMat); glow.position.set(0,SC_Y,0.5); frame.add(glow);
  const screenLight=new THREE.PointLight(TEAL,0.8,60,2.0); screenLight.position.set(0,SC_Y,4); frame.add(screenLight);

  // ── marquee sign above the screen (built once) ──
  (function(){ const c=document.createElement('canvas'); c.width=512; c.height=128; const g=c.getContext('2d');
    g.textAlign='center'; g.textBaseline='middle'; g.shadowColor='#1fd6c4'; g.shadowBlur=22; g.fillStyle='#1fd6c4'; g.font='700 64px Orbitron, sans-serif'; g.fillText('◈ MURAL ◈',256,64);
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(11,2.75), new THREE.MeshBasicMaterial({ map:t, transparent:true, depthWrite:false, toneMapped:false }));
    sign.position.set(0,18.4,0.6); frame.add(sign);
  })();

  // ── PAINT pad (world coords) + billboarded label ──
  const padRoot=new THREE.Group(); scene.add(padRoot);
  const disc=new THREE.Mesh(new THREE.CircleGeometry(5,44), new THREE.MeshBasicMaterial({ color:MAG, transparent:true, opacity:0.16, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
  disc.rotation.x=-Math.PI/2; disc.position.set(PADX,0.12,PADZ); padRoot.add(disc);
  const ring=new THREE.Mesh(new THREE.RingGeometry(4.9,5.6,44), new THREE.MeshBasicMaterial({ color:TEAL, transparent:true, opacity:0.55, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
  ring.rotation.x=-Math.PI/2; ring.position.set(PADX,0.14,PADZ); padRoot.add(ring);
  const padBeam=new THREE.Mesh(new THREE.CylinderGeometry(0.2,4,9,20,1,true), new THREE.MeshBasicMaterial({ color:MAG, transparent:true, opacity:0.10, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide }));
  padBeam.position.set(PADX,4.5,PADZ); padRoot.add(padBeam);
  const padLabel=(function(){ const c=document.createElement('canvas'); c.width=256; c.height=128; const g=c.getContext('2d');
    g.textAlign='center'; g.textBaseline='middle'; g.shadowColor='#ff3ea5'; g.shadowBlur=20; g.fillStyle='#ff8ac6'; g.font='700 60px Orbitron, sans-serif'; g.fillText('PAINT',128,52);
    g.shadowBlur=8; g.fillStyle='#bfeee9'; g.font='400 22px monospace'; g.fillText('step here',128,100);
    const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace;
    const m=new THREE.Mesh(new THREE.PlaneGeometry(6,3), new THREE.MeshBasicMaterial({ map:t, transparent:true, depthWrite:false, toneMapped:false }));
    m.position.set(PADX,3.4,PADZ); padRoot.add(m); return m; })();

  // ── HTML drawing overlay (the tablet) ──────────────────────────────────────────────────
  const overlay=document.createElement('div');
  overlay.style.cssText='position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:9998;display:none;'
    +'background:rgba(6,12,22,0.94);border:1px solid #1fd6c4;border-radius:14px;padding:12px 14px;'
    +'box-shadow:0 0 34px rgba(31,214,196,0.35);font-family:Orbitron,system-ui,sans-serif;max-width:94vw;';
  const head=document.createElement('div');
  head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;';
  head.innerHTML='<span style="color:#1fd6c4;font-weight:700;letter-spacing:1px;font-size:14px;">TURTLE STUDIO · MURAL PAINTER</span>';
  const closeBtn=document.createElement('button'); closeBtn.textContent='✕';
  closeBtn.style.cssText='background:#12202a;color:#8ff;border:1px solid #1fd6c4;border-radius:8px;width:30px;height:30px;cursor:pointer;font-size:15px;';
  head.appendChild(closeBtn); overlay.appendChild(head);
  // the tablet canvas (same element that backs the texture)
  pcanvas.style.cssText='display:block;width:min(86vw,660px);height:auto;border-radius:8px;border:1px solid rgba(31,214,196,0.4);touch-action:none;cursor:crosshair;background:#0a0f1e;';
  overlay.appendChild(pcanvas);
  // toolbar
  const bar=document.createElement('div'); bar.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;';
  const SWATCHES=['#1fd6c4','#ff3ea5','#ffcf4a','#34e5b0','#b98cff','#27e0ff','#ff5a6e','#ffffff'];
  let color=SWATCHES[0], size=16, eraser=false;
  const swWrap=document.createElement('div'); swWrap.style.cssText='display:flex;gap:5px;';
  const swEls=[];
  SWATCHES.forEach(function(col){ const s=document.createElement('button');
    s.style.cssText='width:24px;height:24px;border-radius:50%;cursor:pointer;background:'+col+';border:2px solid '+(col===color?'#fff':'transparent')+';';
    s.onclick=function(){ color=col; eraser=false; swEls.forEach(function(e){ e.style.borderColor='transparent'; }); s.style.borderColor='#fff'; eraserBtn.style.background='#12202a'; };
    swWrap.appendChild(s); swEls.push(s); });
  bar.appendChild(swWrap);
  const btnCss='background:#12202a;color:#bfeee9;border:1px solid #1fd6c4;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:12px;font-family:inherit;';
  const sizeLbl=document.createElement('label'); sizeLbl.style.cssText='color:#8ff;font-size:11px;display:flex;align-items:center;gap:5px;';
  const sizeIn=document.createElement('input'); sizeIn.type='range'; sizeIn.min='2'; sizeIn.max='60'; sizeIn.value=''+size; sizeIn.style.width='90px';
  sizeIn.oninput=function(){ size=+sizeIn.value; }; sizeLbl.appendChild(document.createTextNode('BRUSH')); sizeLbl.appendChild(sizeIn); bar.appendChild(sizeLbl);
  const eraserBtn=document.createElement('button'); eraserBtn.textContent='ERASER'; eraserBtn.style.cssText=btnCss;
  eraserBtn.onclick=function(){ eraser=!eraser; eraserBtn.style.background=eraser?'#2a1830':'#12202a'; };
  bar.appendChild(eraserBtn);
  const clearBtn=document.createElement('button'); clearBtn.textContent='CLEAR'; clearBtn.style.cssText=btnCss;
  clearBtn.onclick=function(){ fillGrid(); screenTex.needsUpdate=true; }; bar.appendChild(clearBtn);
  const upBtn=document.createElement('button'); upBtn.textContent='UPLOAD IMAGE'; upBtn.style.cssText=btnCss;
  const fileIn=document.createElement('input'); fileIn.type='file'; fileIn.accept='image/*'; fileIn.style.display='none';
  upBtn.onclick=function(){ fileIn.click(); };
  fileIn.onchange=function(e){ const f=e.target.files&&e.target.files[0]; if(!f) return; const img=new Image();
    img.onload=function(){ fillGrid(); const s=Math.min(CW/img.width,CH/img.height), w=img.width*s, h=img.height*s;
      pctx.drawImage(img,(CW-w)/2,(CH-h)/2,w,h); screenTex.needsUpdate=true; URL.revokeObjectURL(img.src); };
    img.src=URL.createObjectURL(f); fileIn.value=''; };
  bar.appendChild(upBtn); bar.appendChild(fileIn);
  const dryBtn=document.createElement('button'); dryBtn.textContent='✔ LET IT DRY';
  dryBtn.style.cssText='background:#0e3a34;color:#7dffe9;border:1px solid #1fd6c4;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:12px;font-weight:700;font-family:inherit;';
  bar.appendChild(dryBtn);
  overlay.appendChild(bar);
  document.body.appendChild(overlay);
  // stop overlay clicks from bubbling to the world's click→pointer-lock handler
  ['click','pointerdown','mousedown'].forEach(function(ev){ overlay.addEventListener(ev,function(e){ e.stopPropagation(); }); });

  // ── drawing (pointer + touch) → live to canvas → live to texture ──
  let drawing=false, lastX=0, lastY=0;
  function toXY(e){ const r=pcanvas.getBoundingClientRect();
    const cx=(e.touches&&e.touches[0])?e.touches[0].clientX:e.clientX, cy=(e.touches&&e.touches[0])?e.touches[0].clientY:e.clientY;
    return { x:(cx-r.left)*(CW/r.width), y:(cy-r.top)*(CH/r.height) }; }
  function paintDot(x,y){ pctx.fillStyle=eraser?'#0d1424':color; pctx.beginPath(); pctx.arc(x,y,Math.max(1,size/2),0,6.2832); pctx.fill(); screenTex.needsUpdate=true; }
  function paintSeg(x0,y0,x1,y1){ pctx.strokeStyle=eraser?'#0d1424':color; pctx.lineWidth=size; pctx.lineCap='round'; pctx.lineJoin='round';
    pctx.beginPath(); pctx.moveTo(x0,y0); pctx.lineTo(x1,y1); pctx.stroke(); screenTex.needsUpdate=true; }
  function dStart(e){ e.preventDefault(); drawing=true; const p=toXY(e); lastX=p.x; lastY=p.y; paintDot(p.x,p.y); }
  function dMove(e){ if(!drawing) return; e.preventDefault(); const p=toXY(e); paintSeg(lastX,lastY,p.x,p.y); lastX=p.x; lastY=p.y; }
  function dEnd(){ drawing=false; }
  pcanvas.addEventListener('mousedown',dStart); pcanvas.addEventListener('mousemove',dMove); addEventListener('mouseup',dEnd);
  pcanvas.addEventListener('touchstart',dStart,{passive:false}); pcanvas.addEventListener('touchmove',dMove,{passive:false}); pcanvas.addEventListener('touchend',dEnd);

  // ── open / close (proximity) ──
  let open=false, armed=true, dryT=-1;
  function openStudio(){ if(open) return; open=true; overlay.style.display='block'; try{ controls.unlock(); }catch(e){} }
  function closeStudio(){ if(!open) return; open=false; overlay.style.display='none'; }
  closeBtn.onclick=function(){ closeStudio(); };
  // "LET IT DRY" → frame + vignette, freeze as dataURL (NFT hook), 3D shimmer, close overlay
  dryBtn.onclick=function(){
    const g=pctx; g.save();
    const vg=g.createRadialGradient(CW/2,CH/2,CH*0.34,CW/2,CH/2,CH*0.9);
    vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,0.5)'); g.fillStyle=vg; g.fillRect(0,0,CW,CH);
    g.lineWidth=14; g.strokeStyle='#1fd6c4'; g.shadowColor='#1fd6c4'; g.shadowBlur=26; g.strokeRect(12,12,CW-24,CH-24);
    g.lineWidth=3; g.strokeStyle='#ff3ea5'; g.shadowColor='#ff3ea5'; g.shadowBlur=14; g.strokeRect(26,26,CW-52,CH-52);
    g.restore(); screenTex.needsUpdate=true;
    try{ window._muralFinal=pcanvas.toDataURL('image/png'); }catch(e){ window._muralFinal=null; }
    dryT=0; closeStudio();
  };

  const _v=new THREE.Vector3();
  window._muralFX={ update:function(t,dt,pp){
    // pad pulse + billboard label + screen breathing glow (cheap; no allocation)
    const pulse=0.5+0.5*Math.sin(t*2.2);
    disc.material.opacity=0.14+0.10*pulse; ring.material.opacity=0.5+0.2*pulse;
    padBeam.material.opacity=0.08+0.05*pulse; padBeam.rotation.y=t*0.3;
    padLabel.position.y=3.4+Math.sin(t*1.6)*0.25; padLabel.lookAt(camera.position.x,padLabel.position.y,camera.position.z);
    if(dryT<0){ glowMat.opacity=0.26+0.10*pulse; screenLight.intensity=0.7+0.2*pulse; }
    else { // "drying" shimmer sweep, then settle
      dryT+=dt; const k=dryT/2.6;
      if(k>=1){ dryT=-1; glowMat.opacity=0.30; screenLight.intensity=0.8; }
      else { const s=Math.abs(Math.sin(k*Math.PI*3))*(1-k); glowMat.opacity=0.30+0.7*s; screenLight.intensity=0.8+1.4*s; }
    }
    // proximity: step onto the pad → open; must leave (>10m) to re-arm so closing doesn't reopen
    if(pp){ const dx=pp.x-PADX, dz=pp.z-PADZ, d2=dx*dx+dz*dz;
      if(d2>OUTR2) armed=true;
      if(armed && !open && d2<INR2){ armed=false; openStudio(); }
    }
  }};
})();

// ── terrain presets (environment toggle) ──
const TERRAIN = {
  grid:  { bg:0x04060d, fog:0x04060d, density:0.008, l1:0x27e0ff, l2:0xffcf4a },
  snow:  { bg:0x0a1428, fog:0x9fc0e0, density:0.025, l1:0xaaddff, l2:0xffffff },
  desert:{ bg:0x1a0a00, fog:0xc08040, density:0.018, l1:0xff7a18, l2:0xffcf4a },
  void:  { bg:0x000000, fog:0x000000, density:0.004, l1:0x5a6aff, l2:0xffffff },
  neon:  { bg:0x100018, fog:0x3a0a4a, density:0.016, l1:0xff00ff, l2:0x00e5ff },
  meadow:{ bg:0x0a1f14, fog:0x6fae7a, density:0.010, l1:0xaaffcc, l2:0xffe9a0 },
};
window.applyTerrain = function(k){
  const P=TERRAIN[k]; if(!P) return;
  scene.background.set(P.bg); scene.fog.color.set(P.fog); scene.fog.density=window.__SHD_FOG_ON ? P.density*0.25 : 0;   // MAP v2: presets were tuned for a 760u world; owner 2026-10-08: no fog unless ?fog=1
  key.color.set(P.l1); gold.color.set(P.l2);
  const GC={ grid:null, snow:0xcfe0f0, desert:0xc8903c, void:null, neon:0x3a1050, meadow:0x8fd99a };
  const gc=GC[k]; ground.visible=(gc!=null);
  // apply the HF-generated terrain texture (snow/desert/meadow) — white tint so the texture shows true
  const gt=GROUND_TEX[k]||null; ground.material.map=gt; ground.material.color.set(gt?0xffffff:(gc||0xffffff)); ground.material.needsUpdate=true;
  const showGrid=(k==='grid'||k==='neon'||k==='void'); g1.visible=showGrid; g2.visible=showGrid;
  try{ localStorage.setItem('shaddai_terrain3d', k); }catch(e){}
  const p=document.getElementById('terrPanel'); if(p) p.style.display='none';
};
try{ const sv=(new URLSearchParams(location.search).get('terrain'))||localStorage.getItem('shaddai_terrain3d'); if(sv&&TERRAIN[sv]) setTimeout(()=>window.applyTerrain(sv),50); }catch(e){}

// ── Tron bike light-trail ──
let bikeMode=false; const trailPos=[];
const trailGeo=new THREE.BufferGeometry();
const trailLine=new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color:0x27e0ff, transparent:true, opacity:0.85, blending:THREE.AdditiveBlending }));
scene.add(trailLine);
function updateTrail(){ trailGeo.setAttribute('position', new THREE.Float32BufferAttribute(trailPos,3)); if(trailGeo.attributes.position) trailGeo.attributes.position.needsUpdate=true; }

// ── GRID BIKE — a Tron light cycle (built from primitives, per SHADDAI_LIGHTCYCLE_SPEC) ──
// Faces local +Z; shown only in bikeMode, placed under the player & turned to the look direction.
const gridBike = (function(){
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color:0x0a0c12, metalness:0.85, roughness:0.3 });
  const glow = new THREE.MeshBasicMaterial({ color:0x27e0ff, toneMapped:false });
  const halo = new THREE.MeshBasicMaterial({ color:0x27e0ff, transparent:true, opacity:0.4, blending:THREE.AdditiveBlending, toneMapped:false });
  function wheel(radius, tube, z){
    // housing ring (vertical disc, hole axis along X so it rolls in Z)
    const h = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 40), dark); h.rotation.y = Math.PI/2; h.position.set(0, radius, z); g.add(h);
    const hg = new THREE.Mesh(new THREE.TorusGeometry(radius, tube*1.5, 8, 40), halo); hg.rotation.y = Math.PI/2; hg.position.set(0, radius, z); g.add(hg);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(radius*0.82, radius*0.82, 0.05, 28), glow); inner.rotation.z = Math.PI/2; inner.position.set(0, radius, z); g.add(inner);
  }
  wheel(0.7, 0.12, -1.4);   // rear
  wheel(0.55, 0.10, 1.3);   // front
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 2.5), dark); body.position.set(0, 0.72, -0.05); g.add(body);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 2.1), glow); spine.position.set(0, 1.0, -0.05); g.add(spine);
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 1.0), dark); cockpit.position.set(0, 0.95, -0.25); g.add(cockpit);
  const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 1.0), glow); fairing.position.set(0, 0.62, 0.7); g.add(fairing);
  g.visible = false;
  scene.add(g);
  return g;
})();

// Tron grid floor (two layers)
const g1 = new THREE.GridHelper(600, 120, 0x27e0ff, 0x0c4654); g1.material.transparent=true; g1.material.opacity=.5;
const g2 = new THREE.GridHelper(600, 600, 0x06303a, 0x06303a); g2.material.transparent=true; g2.material.opacity=.22; g2.position.y=-0.02;
if(/[?&]grid=1\b/.test(location.search)){ scene.add(g1); scene.add(g2); }   // 2026-10-11: the two Tron GridHelpers (a 120x120 and a 600x600 line grid at the origin) were an early debug-look leftover drawn every frame; opt-in with ?grid=1
if(MAP_V4){ g1.visible=false; g2.visible=false; }   // v4: flat y=0 Tron grids would cut through the heightmap (themes may re-show them)

// real terrain ground — displaced plane (rolling hills / dunes), shown for snow/desert/neon
const _tnoise=(x,z)=> Math.sin(x*0.08)*Math.cos(z*0.07)*3 + Math.sin(x*0.21+z*0.13)*1.4 + Math.cos(z*0.3)*0.7;
const gGeo=new THREE.PlaneGeometry(800,800,100,100); gGeo.rotateX(-Math.PI/2);
{ const p=gGeo.attributes.position; for(let i=0;i<p.count;i++){ p.setY(i, _tnoise(p.getX(i), p.getZ(i))); } gGeo.computeVertexNormals(); }
const ground=new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ color:0xcfe0f0, roughness:0.92, metalness:0.04, flatShading:true })); ground.position.y=-0.3; ground.visible=false; scene.add(ground);
// real terrain textures (HF-generated), tiled across the ground
const _texL=new THREE.TextureLoader(__loadMgr);
function _terrainTex(name){ const t=_texL.load('/api/forge/art/'+name+'.png'); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(28,28); return t; }
const GROUND_TEX={ meadow:_terrainTex('tex-grass'), snow:_terrainTex('tex-snow'), desert:_terrainTex('tex-sand') };

// ── STARFIELD dome (camera-following, two-layer for depth) ──
// TURTLE SKY POLISH: the old starfield lived at a fixed origin (r=400..900) with an abs()-clamped
// upper hemisphere, so stars bunched overhead and — because it did NOT follow the camera — some
// pulled in close and read as odd "floating specks" as you walked toward the world edge. Now it's a
// large sphere that camera-follows on XZ (like skyDome), pushed far out (r≥620) so no star ever sits
// near a building/agent, wraps the FULL dome above the horizon (no hemisphere bunching), and uses
// additive blending + two size/opacity buckets so the sky reads as a deep field of bright + faint
// stars instead of one flat pale sheet. Grouped so a single position.copy() in animate() follows the cam.
const starGroup = new THREE.Group();
{
  // helper: build one point layer over the sky dome (all stars sit above the horizon, y≥40)
  function starLayer(N, rMin, rSpan, color, size, opacity){
    const pos=new Float32Array(N*3);
    for(let i=0;i<N;i++){
      const r=rMin+Math.random()*rSpan, th=Math.random()*6.283185;
      const ph=Math.acos(Math.random());                 // 0..PI/2 → upper hemisphere, evenly over the dome (no abs bias)
      pos[i*3]  = r*Math.sin(ph)*Math.cos(th);
      pos[i*3+1]= r*Math.cos(ph)+40;                      // lift the whole field so the horizon band stays clear
      pos[i*3+2]= r*Math.sin(ph)*Math.sin(th);
    }
    const geo=new THREE.BufferGeometry(); geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    const pts=new THREE.Points(geo, _softPM({ color, size, sizeAttenuation:true, transparent:true, opacity, blending:THREE.AdditiveBlending, depthWrite:false }));
    pts.frustumCulled=false;                              // camera-centred → never cull
    starGroup.add(pts);
  }
  starLayer(1000, 620, 240, 0xbcd6ff, 1.2, 0.55);        // faint far layer (cool white-blue)
  starLayer( 360, 640, 200, 0xffffff, 2.0, 0.95);        // bright near-ish layer (crisp white highlights)
  starGroup.add(new THREE.Points(                        // a sparse warm-violet accent to match the neon palette
    (function(){ const N=120,pos=new Float32Array(N*3); for(let i=0;i<N;i++){ const r=650+Math.random()*180,th=Math.random()*6.283185,ph=Math.acos(Math.random()); pos[i*3]=r*Math.sin(ph)*Math.cos(th); pos[i*3+1]=r*Math.cos(ph)+40; pos[i*3+2]=r*Math.sin(ph)*Math.sin(th);} const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3)); return g; })(),
    _softPM({ color:0xc9a8ff, size:1.6, sizeAttenuation:true, transparent:true, opacity:0.7, blending:THREE.AdditiveBlending, depthWrite:false })
  ));
  starGroup.children.forEach(c=>{ c.frustumCulled=false; });
  scene.add(starGroup);
}

// ── ATMOSPHERE MOTES: slow-drifting dust/embers that surround the player ──
// A SINGLE THREE.Points buffer (one draw call, additive, depthWrite:false — same pattern as the starfield/library
// motes already in this file). It's a small CAMERA-FOLLOWING cube of points (like the skyDome trick) so a tiny 260-point
// cloud always envelops the viewer instead of needing a world-sized buffer. Positions drift with a cheap per-point sine
// evaluated on a THROTTLED cadence (every 3rd frame) — no per-frame allocations, no lights. Pure ambience.
const _moteN = 260;
const _motePos = new Float32Array(_moteN*3);
const _moteBase = new Float32Array(_moteN*3);   // home offset relative to the camera
const _motePhase = new Float32Array(_moteN);
for(let i=0;i<_moteN;i++){
  const bx=(Math.random()-0.5)*120, by=Math.random()*46+2, bz=(Math.random()-0.5)*120;   // 120u cube around the camera
  _moteBase[i*3]=bx; _moteBase[i*3+1]=by; _moteBase[i*3+2]=bz;
  _motePos[i*3]=bx; _motePos[i*3+1]=by; _motePos[i*3+2]=bz;
  _motePhase[i]=Math.random()*6.28;
}
const _moteGeo = new THREE.BufferGeometry();
_moteGeo.setAttribute('position', new THREE.BufferAttribute(_motePos,3));
const _moteMat = _softPM({ color:0x9fc4ff, size:0.5, sizeAttenuation:true, transparent:true, opacity:0.32, blending:THREE.AdditiveBlending, depthWrite:false });
const _motes = new THREE.Points(_moteGeo, _moteMat);
_motes.frustumCulled = false;   // it's always centred on the camera, so never cull it
scene.add(_motes);
// Called from animate() (throttled). Drifts each mote around its camera-relative home with a slow sine wobble +
// a gentle upward rise that wraps — reads as floating dust catching the neon light.
function _updateMotes(t, camPos){
  const p=_motePos;
  for(let i=0;i<_moteN;i++){
    const j=i*3, ph=_motePhase[i];
    const rise=((t*0.6 + ph*7.3) % 48);   // 0..48 slow vertical wrap
    p[j]   = camPos.x + _moteBase[j]   + Math.sin(t*0.25 + ph)*3.0;
    p[j+1] = camPos.y + (_moteBase[j+1] + rise) % 48 - 4;
    p[j+2] = camPos.z + _moteBase[j+2] + Math.cos(t*0.22 + ph)*3.0;
  }
  _moteGeo.attributes.position.needsUpdate = true;
}

// ── gradient SKY DOME (cinematic deep-space sky with a horizon glow) ──
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {
    top:     { value: new THREE.Color(0x03040a) },
    mid:     { value: new THREE.Color(0x0a1430) },
    horizon: { value: new THREE.Color(0x163a6e) },
    glow:    { value: new THREE.Color(0x33507e) },  // ATMOSPHERE POLISH: horizon glow 0x27406e→0x33507e — slightly brighter/cooler-blue so the horizon reads as a soft atmospheric band that the fog blends into (depth cue), giving the world a sense of distance.
  },
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: [
    'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 glow;',
    'void main(){',
    '  float h = normalize(vP).y;',
    '  float band = smoothstep(-0.06, 0.30, h);',          // horizon -> up
    '  vec3 c = mix(horizon, mid, band);',
    '  c = mix(c, top, smoothstep(0.30, 1.0, h));',
    '  float hg = exp(-abs(h)*9.0);',                        // tight horizon glow
    '  c += glow * hg * 0.6;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}',
  ].join('\n'),
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(5200, 40, 24), skyMat);   // MAP v2: encloses the 5000u map (follows the camera; < far 6000)
skyDome.renderOrder = -1;
scene.add(skyDome);

// Tron sky that SHIFTS color per biome (we control the grid). Updated each frame in animate()
// from the player's nearest biome. (World Labs panorama kept for the future Marble portal world.)
const _skyHorizon = skyMat.uniforms.horizon.value;
const _skyGlow = skyMat.uniforms.glow.value;
const _biomeSky = { grid:0x163a6e, forest:0x1a5a2e, arctic:0x2a5a8e, desert:0x6e4a18, void:0x3a1a6e, ocean:0x0a3a4e, meadow:0x1a4a2e, suburb:0x3a4a6e, volcano:0x4a1a10, darkforest:0x0a1220 };
// Pre-allocated colors — eliminate 3 `new THREE.Color()` allocations per frame
const _skyC1 = new THREE.Color(), _skyC2 = new THREE.Color(), _skyFogC = new THREE.Color();
// PER-REALM NIGHT THEME SYNC (2026-11-30 finish loop): the sky carries per-realm aurora themes
// (emerald city/forest, teal reef, frost arctic, amber desert/volcano, violet void, rose
// suburb/meadow) but nothing called setNightTheme as the player crossed realms. Guarded,
// change-only, ~2 Hz from animate(): biome id in, sky eases its colours toward the new theme.
let _skyThemeRealm = null;
function syncNightThemeForBiome(x, z){
  if(!_v4Sky || !window.WORLD_LAYOUT || !window.WORLD_LAYOUT.biomeAt) return;
  try {
    const b = window.WORLD_LAYOUT.biomeAt(x, z);
    const id = b && b.id;
    if(id && id !== _skyThemeRealm){ _skyThemeRealm = id; _v4Sky.setNightTheme(id); }
  } catch(_){}
}
function updateSkyForBiome(x, z){
  if(_v4Sky) return;                // MAP v4: fog colour must equal the v4 sky horizon
  if(window._themeLocked) return;   // a global theme owns the sky/fog — don't fight it
  if(!window.WORLD_LAYOUT || !window.WORLD_LAYOUT.biomeAt) return;
  const b = window.WORLD_LAYOUT.biomeAt(x, z);
  _skyC1.set(_biomeSky[b.id] || 0x163a6e);
  _skyHorizon.lerp(_skyC1, 0.04);
  _skyC2.set(b.color).multiplyScalar(0.4);
  _skyGlow.lerp(_skyC2, 0.04);
  if(scene.fog){ _skyFogC.set(b.fog || 0x04060d); scene.fog.color.lerp(_skyFogC, 0.04); }
}
// open up the fog so the distant biomes/sky are visible (was 0.008 — swallowed everything past ~200u)
scene.fog.density = 0.0006;   // MAP v2 (see scene.fog above)
// MAP v4: FogExp2 = 1-exp(-(d·ρ)²). ρ=0.000055 → ~6% haze at 5 000u, ~50% at ~15 000u, ~95% at ~31 000u, so the
// far rim of a 39 000u world fades out before the 48 000u far plane instead of a hard cut.
if(MAP_V4) scene.fog.density = 0.000026;   // owner: 'I can't see far' - roughly half the old haze (0.000055); the sky module clamps its palette multiplier too
// OWNER 2026-10-08: fog removed. Default = no fog (density 0). ?fog=1 restores the old haze for comparison.
window.__SHD_FOG_ON = /[?&]fog=1\b/.test(location.search);
if(!window.__SHD_FOG_ON) scene.fog.density = 0;
if(MAP_V4){
  skyDome.visible = false; starGroup.visible = false;   // replaced by world-sky-v4.js (stars/clouds/moon are in its shader)
  sun2.visible = false; rim.visible = false;            // one directional light only: the sky drives `sun`
  _ldBegin('sky'); _loadScript('/world-sky-v4.js?v=20261205a', 'high').then(function(){
    _v4Sky = window.buildWorldSkyV4({ THREE, scene, renderer, camera, sunLight: sun, hemiLight: hemi, ambientLight: ambient,
      fog: scene.fog, water: _v4Water, dayLengthMin: 24,
      themePalette: window.__skyThemePalette || null,   // WAVE2 (issue #5): if a theme was applied before the sky loaded, it owns the palette from frame one
      shadows: /[?&]shadows\b/.test(location.search) });   // PERF: shadow pass OFF by default (measured ~4,900 casters = a 2nd full scene draw on an HD 620); add ?shadows for it
    window.__w3dDebug.skyV4 = _v4Sky;
    // LIGHTING DEPTH 2026-11-30: one cycle clock every system can read (presentation only)
    window.WorldDayClock = { now: function(){ return _v4Sky.clock(); }, phase: function(){ return _v4Sky.phase; }, night: function(){ return _v4Sky.nightFactor; }, lamp: function(){ return _v4Sky.lampFactor; }, hour: function(){ return _v4Sky.getTime() * 24; }, onPhase: function(cb){ return _v4Sky.onPhase(cb); }, setNightTheme: function(r){ _v4Sky.setNightTheme(r); } };
  }).catch(function(e){ console.warn('[map-v4] sky failed:', e && e.message); }).then(function(){ _ldEnd('sky'); });
}

// central monument — THE SOURCE (glowing obelisk)
const monument = new THREE.Group();
{
  const mat = new THREE.MeshBasicMaterial({ color:0xffd24a, toneMapped:false });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.6,1.0,18,6), new THREE.MeshBasicMaterial({color:0x1a1405, toneMapped:false}));
  shaft.position.y=9; monument.add(shaft);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.2,0), mat); core.position.y=20; core.name='core'; monument.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4,0.12,8,40), mat); ring.position.y=20; ring.rotation.x=Math.PI/2; monument.add(ring);
  scene.add(monument);
  monument.visible=false; // hidden: SHADDAI now stands at his Source spire building — no central pole to get stuck in
}

// post-processing bloom
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// WAVE4 C-1 (FPS RESEARCH #2): the bloom pass renders at HALF resolution. UnrealBloomPass builds its whole
// 5-level mip chain from the size it is handed, so halving that size quarters the top-level pixels and cuts
// ~75% of the chain's fragment work [ESTIMATE — FPS_RESEARCH_2.md B3] while strength/radius/threshold and the
// composer's own full-res targets stay exactly as they were. ?bloomres=full = the previous full-res path.
const _BLOOM_HALF = !/[?&]bloomres=full\b/.test(location.search);
const bloom = new UnrealBloomPass(new THREE.Vector2(_BLOOM_HALF ? Math.max(2, Math.round(innerWidth / 2)) : innerWidth, _BLOOM_HALF ? Math.max(2, Math.round(innerHeight / 2)) : innerHeight), 0.14, 0.4, 0.92); // strength starts at MEDIUM (0.14); FPS governor climbs to 0.28 if machine can handle it
composer.addPass(bloom);
// addPass() and every composer.setSize() reset the pass to the composer's FULL effective size, so the half
// size must be re-applied after both (here, and in _applyQualityTier below — the only composer resize site).
const _bloomDbSize = new THREE.Vector2();
function _sizeBloom(){ if(!_BLOOM_HALF) return; renderer.getDrawingBufferSize(_bloomDbSize); bloom.setSize(Math.max(2, Math.round(_bloomDbSize.x / 2)), Math.max(2, Math.round(_bloomDbSize.y / 2))); }
_sizeBloom();
// OUTPUT PASS (2026-11-28, white-film fix): three r180 applies tone mapping + sRGB output ONLY when
// rendering to screen (currentRenderTarget === null). RenderPass renders into the composer's linear
// HalfFloat target with NoToneMapping, and UnrealBloomPass's composite writes those linear values
// raw to the sRGB canvas — the whole realm read as a pale white film over sky, terrain and objects.
// This final ShaderPass is the OutputPass equivalent (vendor addons ship no OutputPass.js): it runs
// last, to screen, applying ACES + sRGB exactly once. Materials that include tonemapping/colorspace
// chunks (sky-v4, water) are no-ops into the linear target, so nothing double-converts.
const _outputPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: [
    'uniform sampler2D tDiffuse;',
    'varying vec2 vUv;',
    'void main() {',
    '  gl_FragColor = texture2D(tDiffuse, vUv);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n')
});
composer.addPass(_outputPass);
// VFX engine: pooled bursts / trails / decals, <= 8 draws, never adds lights (flash hook left empty until it writes into the light pool)
window.__vfx = _VFX_ON ? window.WorldVFX.create({ THREE, scene, camera, unit: V4_U, getTier: function(){ try{ return _Q.tiers[_Q.tier].name; }catch(_){ return 'MEDIUM'; } },   // _Q is declared later (TDZ): `typeof _Q` THROWS there, so try/catch; _applyQualityTier sets the real tier
  getViewHeight: function(){ return renderer.domElement.height; } }) : null;
// DEVKIT suspects (F9 cycles: one OFF at a time, then all ON) — compare a frozen frame (F8) before touching any uniform
if(window.__devkit){
  const _dk = window.__devkit, _byName = function(n){ return scene.getObjectByName(n); };
  _dk.suspect('bloom', function(on){ bloom.enabled = on && _Q.tiers[_Q.tier].bloomStr > 0; });
  _dk.suspect('sky-v4', function(on){ const s = _byName('world-sky-v4'); if(s) s.visible = on; });
  _dk.suspect('speedfx', function(on){ window.__speedFxOff = !on; });
  _dk.suspect('precompile-hold', function(on){ if(window.__precompile) window.__precompile.off = !on; });
  _dk.suspect('water-v4', function(on){ const w = window.__w3dDebug && window.__w3dDebug.waterV4; if(w && w.mesh) w.mesh.visible = on; });
  _dk.suspect('terrain-rock-snow', function(on){ const T = window.__w3dDebug && window.__w3dDebug.terrainV4, S = T && T.material && T.material.userData.splat; if(S) S.uRock.value = on ? 1 : 0; });
  _dk.gui();
}

// ── agent billboards ──
const loader = new THREE.TextureLoader(__loadMgr);
const agentSprites = [];
window.__w3dDebug.agentSprites = agentSprites;   // probe/tests: agent entries (body, _mixer, _actions)
const labelEls = [];
const labelLayer = document.getElementById('labels');
function portraitOf(a){ return a.portrait || ('/assets/agents/'+a.codename.toUpperCase()+'-action.png'); }

// ── PLAYER CHARACTER GLB PRELOAD CACHE ──
// Kick off downloads during the sky-dive (900ms before picker opens) so the GLB is already
// parsed+cached by the time the player picks a portal. setPlayerCharacter() then just clones
// the cached scene — the expensive parse NEVER hits the main thread during descent.
const _pcCache = {};   // UPPERCASE code → Promise<gltf>
window.__pcPreload = function(c){ try{ return _pcPreload(c); }catch(_){ return null; } };   // the picker preloads an operative the moment you click it
function _pcPreload(code){
  if(!code) return;
  code = String(code).toUpperCase();
  if(_pcCache[code]) return _pcCache[code];
  const url = (window.WorldOperatives && /^FORGE-/.test(code)) ? window.WorldOperatives.glbFor(code) : '/assets/agents/'+encodeURIComponent(code)+'.glb?v=16';  // v15 = ZEROX/SHADDAI/TURTLE recompressed meshopt+quantization (2026-11-27); FORGE-<id> = free base operatives (Forge 3D archetypes)
  _pcCache[code] = new Promise(function(res, rej){ _qLoad(agentBodyLoader, url, res, rej, 1, null); });
  return _pcCache[code];
}

// ── agent 3D BODIES — load real GLB (fal.ai / hi-res) per agent, auto-scaled to standee height ──
// Loaded SEQUENTIALLY (one at a time) and DEFERRED until after the world renders, so the
// large hi-res GLBs (50MB+) never block first paint or freeze the tab on startup.
const _agentBodies = {};  // codename -> body mesh, so each agent has exactly ONE body
// ── Per-agent FORWARD-AXIS correction ──────────────────────────────────────────
// Every agent body is aimed at the world center via body.rotation.y = atan2(-x,-z).
// Most Meshy GLBs are authored facing -Z (the convention that formula assumes), so
// they face the plaza correctly. ZEROX's GLB (Neon Valkyrie swap) is authored with a
// 90°-rotated forward axis, so with the shared formula it stood SIDEWAYS. Add a
// per-code yaw offset (radians) that is ADDED to the computed facing so a mis-authored
// model still ends up facing the same way as the others.  ← ZEROX SIDEWAYS FIX
const _AGENT_YAW_FIX = {};   // v6 Meshy bodies all face +Z (ZEROX's old Neon-Valkyrie +90° fix removed)   // +90° to un-rotate ZEROX's sideways stance
const AGENT_BODY_HEIGHT = 7.0;   // match the billboard standee height
// PLAYER body height. Owner: running/movement should "match height" — the player used to be scaled to
// 3.6 units while every NPC agent stands 7.0 tall, so you felt tiny next to them and movement read as
// "gliding" (walk speed tuned for a giant world moved a half-height body too fast). Match the player to the
// agents so scale + eye height + follow-cam are all consistent; speeds stay the same absolute distance/sec
// but now feel grounded against a correctly-sized body. _PLAYER_EYE_K rescales the old 3.6-tuned eye/cam
// offsets by the height ratio so the framing is preserved (no waist-height first-person, no clipping).
const PLAYER_BODY_HEIGHT = AGENT_BODY_HEIGHT;         // was an implicit 3.6 — now matches the world's agents
const _PLAYER_EYE_K = PLAYER_BODY_HEIGHT / 3.6;       // ratio to scale the eye/camera offsets that were tuned at 3.6
let _bodyQueue = [], _bodyBusy = false;
function queueAgentBody(entry){ _bodyQueue.push(entry); if(!_bodyBusy) setTimeout(_nextAgentBody, 1500);
  // LOAD 2026-11-28: warm the HTTP cache for this body while earlier bodies parse serially, so the
  // serial parse (deliberate anti-freeze) never also waits on the network. Download-only; parse order
  // unchanged. Skipped on mobile-lite until in-world so it never competes with the critical loader.
  try{ if(!_MOBILE_LITE || document.body.classList.contains('in-world')){ const _mk = (entry.a.isOperative && entry.a.model) ? String(entry.a.model).toUpperCase() : String(entry.a.codename||'').toUpperCase(); if(_mk) fetch('/assets/agents/' + encodeURIComponent(_mk) + '.glb?v=16').then(function(r){ return r.arrayBuffer(); }).catch(function(){}); } }catch(_){ } }
function _nextAgentBody(){
  if(!window.__loadPlayable && !/[?&]bodies=early/.test(location.search)){ setTimeout(_nextAgentBody, 1000); return; }   // LOADING STAGE 3: council bodies wait for playable on ALL platforms (mobile FIX-B parity) — standees stand in until then; ?bodies=early restores the old desktop timing. Parked branch must NOT set _bodyBusy (the retry timer re-enters on its own).
  // Don't parse body GLBs while the spawn animation is running — the parse blocks the main
  // thread for 100-400ms and causes the ENTER-press and portal-descent freezes.
  if(worldSpawn && worldSpawn.isAnimating()){ setTimeout(_nextAgentBody, 600); return; }
  if(MAP_V4 && !_v4T && !window.__mapV4Failed){ setTimeout(_nextAgentBody, 600); return; }   // v4: bodies seat on heightAt at load → wait for the heightmap
  if(_MOBILE_LITE && !document.body.classList.contains('in-world')){ setTimeout(_nextAgentBody, 800); return; }   // MOBILE LITE (FIX-B): the 7 council GLBs (25.2 MB on disk, ZEROX alone 13 MB) otherwise download+parse DURING the loader, on top of terrain/city — the biggest deferrable pre-entry spike. On phones they wait until the player is in the world (the ENTER flow adds .in-world); the portrait sprites/rings already stand in, exactly like the GLB-error fallback. Desktop unchanged.
  const entry = _bodyQueue.shift();
  if(!entry){ _bodyBusy = false; return; }
  _bodyBusy = true;
  const code = (entry.a.codename||'').toUpperCase();
  // Council agents load their own <CODENAME>.glb. Forged operatives wear the real
  // 3D architect model they picked in the Forge (entry.a.model, UPPERCASE key).
  // If that GLB 404s, the error handler below leaves the billboard/ring fallback up.
  const modelKey = (entry.a.isOperative && entry.a.model) ? String(entry.a.model).toUpperCase() : code;
  const url = (/^FORGE-/.test(modelKey) && window.WorldOperatives && typeof window.WorldOperatives.glbFor === 'function' && !/[?&]forgebodies=0(?:&|$)/.test(location.search))
    ? window.WorldOperatives.glbFor(modelKey)
    : '/assets/agents/' + encodeURIComponent(modelKey) + '.glb?v=16';  // v16 = VILLAIN/PIKADON recompressed (2026-11-28); v15 = ZEROX/SHADDAI/TURTLE recompressed meshopt+quantization (2026-11-27); v12 = SHADDAI rigged; v10 = TURTLE→Neon Valkyrie (dance idle/walk/run/vault); Meshy-rigged bodies
  _qLoad(agentBodyLoader, url, (gltf)=>{
    try{
      const body = gltf.scene;
      body.traverse(c=>{
        if(c.isMesh){
          c.castShadow=true; c.receiveShadow=true;
          // 2026-11-05: skinned council bodies judged by a stale bounding sphere were culled outright up close (rig probe: invisible at
          // 2.7 m with culling on, solid with it off) = agents popping / "not loading". Same rule the player avatar already uses. ?agentcull=1 = old behaviour.
          if(c.isSkinnedMesh && !/[?&]agentcull=1/.test(location.search)) c.frustumCulled = false;
          // Match the WORKING rooms/chamber viewer's material treatment so textured Meshy bodies
          // read as their real texture (not flat/grey/tinted). Key: DON'T stomp the albedo when a
          // texture map exists, force the map to sRGB, and give the body an IBL envMap response.
          const _acc = new THREE.Color((entry.a && entry.a.color) || '#9fb0e0');
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach(m=>{ if(!m || (c.userData && c.userData.shdCharacterDetail)) return;   // character-detail trim keeps its own accent materials
            const hasTex = !!m.map;
            if(hasTex && 'colorSpace' in m.map) m.map.colorSpace = THREE.SRGBColorSpace; // albedo must be sRGB or it renders washed/flat
            if(m.color){
              m.color.set(0xffffff);                       // textured: white multiplier = show the real albedo unchanged
              if(!hasTex) m.color.lerp(_acc, 0.6);         // plain Meshy blob (no texture): tint to the agent color
            }
            if('emissiveIntensity' in m) m.emissiveIntensity = Math.min(m.emissiveIntensity ?? 0, 0.3); // trim self-glow, keep a touch (matches chamber viewer)
            if('metalness' in m) m.metalness = Math.min(m.metalness ?? 0.5, 0.15);  // stop mirroring the sky to a white blob
            if('roughness' in m) m.roughness = Math.min(Math.max(m.roughness ?? 0.5, 0.5), 0.62); // pass10 B2: authored 1.0 read flat at play distance; clamp keeps specular detail
            if('envMapIntensity' in m) m.envMapIntensity = 1.0;                     // IBL gives the body form under the night exposure (pass10 B2)
            if(m.map) m.map.anisotropy = 8; if(m.emissiveMap) m.emissiveMap.anisotropy = 8; // pass10 B2: texture detail at grazing angles
            m.needsUpdate = true;
          });
        }
      });
      // auto-scale to target height + base on ground, centered at the agent's plaza spot
      const box = _safeBox(body);
      const size = new THREE.Vector3(); box.getSize(size);
      const h = size.y || 1;
      const s = AGENT_BODY_HEIGHT / h;
      if(isFinite(s) && s>0) body.scale.setScalar(s);
      const box2 = _safeBox(body);
      const c2 = new THREE.Vector3(); box2.getCenter(c2);
      body.position.x = entry.x - c2.x;
      body.position.z = entry.z - c2.z;
      // SHADDAI stands on his floating sky-temple island (entry.yBase); everyone else on terrain.
      const _gy = entry.yBase ? entry.yBase : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(entry.x, entry.z) : 0);
      body.position.y = -box2.min.y + _gy;      // feet on the terrain (or temple island) at this sector
      body.userData.agent = entry.a;            // clickable like the sprite
      body.rotation.y = Math.atan2(-entry.x, -entry.z) + (_AGENT_YAW_FIX[code] || 0); // face world center (+ per-model forward-axis fix, e.g. ZEROX +90°)
      if(_agentBodies[code]) scene.remove(_agentBodies[code]);  // ONE body per agent (kill duplicates)
      scene.add(body);
      _agentBodies[code] = body;
      entry.body = body; entry.bodyBaseY = body.position.y;
      // ORPHAN WIRING — agent gear (?gear=1 load only, ?gear=preview equips first-per-slot,
      // or window.__GEAR_LOADOUT = { CODENAME: [itemName, …] }). Default OFF.
      if (/[?&]gear=(1|preview)/.test(location.search) && window.WorldAgentGear) {
        try {
          window.WorldAgentGear.load(THREE, GLTFLoader).then(function () {
            try {
              var _names = null;
              var _lo = window.__GEAR_LOADOUT && window.__GEAR_LOADOUT[code];
              if (Array.isArray(_lo)) _names = _lo;
              else if (/[?&]gear=preview/.test(location.search)) {
                var _seen = {}; _names = [];
                (window.WorldAgentGear.items || []).forEach(function (it) { if (!_seen[it.slot]) { _seen[it.slot] = 1; _names.push(it.name); } });
              }
              if (_names) _names.forEach(function (n) { try { window.WorldAgentGear.equip(body, n); } catch (e) {} });
            } catch (e) { console.warn('[gear] equip failed for ' + code, e && e.message); }
          });
        } catch (e) { console.warn('[gear] load failed', e && e.message); }
      }
      // Real skeletal rig (v8 Meshy bodies)? Build a mixer + actions dict and idle-loop it.
      // __hasMixer makes the bones-free procedural animator skip this body.
      if(gltf.animations && gltf.animations.length){
        const mixer = new THREE.AnimationMixer(body);
        const actions = {};
        gltf.animations.forEach(cl=>{ actions[cl.name] = mixer.clipAction(cl); });
        // 2026-10-22: council GLBs now ship the library set BAKED (tools/ual/bake-agent-clips.mjs, same world-anim.js retarget,
        // verified by tools/tests/agents-not-tpose). Such a body needs no runtime re-retarget and no UAL layer — those two
        // async passes raced each other on load (T-pose flash, UAL roll-less aiming twisted forearms/hands).
        entry._bakedSet = ['idle','walk','run','jumpStart','heavy','combo'].every(n=>actions[n]);
        // Alias canonical clip names (idle/walk/run/flip/attack) for rigs whose clips carry
        // descriptive names — e.g. TURTLE = Neon Valkyrie (Walking/Running/Cardio_Dance/Parkour_Vault…).
        // Only fills a canonical slot the model didn't already ship, so native idle/walk/run rigs keep working.
        (function(){ const A=actions, C=gltf.animations, mx=mixer;
          function alias(canon, subs){ if(A[canon]) return; for(const cl of C){ const n=cl.name.toLowerCase(); if(subs.some(s=>n.includes(s))){ A[canon]=mx.clipAction(cl); return; } } }
          alias('walk',['walk']); alias('run',['run','sprint']);
          alias('flip',['vault','backflip','flip','handstand']);
          alias('attack1',['roundhouse','flying','high_kick','kick']);
          alias('attack2',['jab','punch','sweep']);
          alias('heavy',['spin_kick','double_kick']);
        })();
        // STANDING IDLE — many Meshy rigs ship a stiff/T-pose clip literally named "idle".
        // OVERRIDE it: prefer a lively dance/breathing loop; else fall back to the WALK cycle
        // played slow (so ZEROX/TURTLE sway instead of freezing in a T-pose). Never a bare rest pose.
        entry._idleSlow = false;
        (function(){ const C=gltf.animations, mx=mixer; let pick=null;
          // Prefer a lively UPRIGHT in-place loop. Added strut/groove/swing/waltz so rigs that ship
          // those (e.g. TURTLE = Neon Valkyrie: Gangnam_Groove/Confident_Strut/Flirty_Strut_inplace)
          // stand STRAIGHT. Without these, TURTLE's fallback landed on "Sneaky_Walk_inplace" — a
          // hunched forward-leaning stealth crouch (~16° lean, measured) that read as "standing tilted".
          // These upright loops measured ~3.6-4.6° lean, i.e. essentially straight.  ← TURTLE UPRIGHT IDLE FIX
          for(const cl of C){ if(/dance|breath|sway|idle[_ ]?loop|bounce|groove|strut|swing|waltz/i.test(cl.name)){ pick=cl; break; } }
          if(!pick) for(const cl of C){ if(/idle/i.test(cl.name) && !/t[_ ]?pose|rest|a[_ ]?pose/i.test(cl.name)){ pick=cl; break; } }
          // Walk-as-idle last resort: prefer a plain "Walking" travel clip over a "sneaky/crouch/stealth"
          // walk, since the stealth variants hold a deep forward lean that looks tilted when slowed.
          if(!pick) for(const cl of C){ if(/walk/i.test(cl.name) && !/sneak|stealth|crouch|creep/i.test(cl.name)){ pick=cl; entry._idleSlow=true; break; } }
          if(!pick) for(const cl of C){ if(/walk/i.test(cl.name)){ pick=cl; entry._idleSlow=true; break; } }
          if(!pick && C.length){ pick = C[0]; entry._idleSlow = true; }   // last resort (often a bind/T-pose clip): the shared library replaces it
          if(pick){
            // Strip root/hip TRANSLATION so the looping idle plays IN PLACE — otherwise the clip's
            // root motion drifts the body off its plaza spot (the "standing still but off-center" bug),
            // and the HTML name-tile, anchored to the spawn XZ, ends up offset from the body.
            const clip = pick.clone(); clip.tracks = clip.tracks.filter(tr=>!/\.position$/.test(tr.name));
            actions['idle'] = mx.clipAction(clip);
          }
        })();
        body.userData.__hasMixer = true;
        entry._mixer = mixer; entry._actions = actions; entry._curAction = null;
        entry._poseSnap = _snapshotPose(body);   // rest pose → restore after one-shot clips so flip/attack don't leave the body facing backward
        // Pass10 character detail: sheathed agent weapon (world-weapons.js) attached at rest pose, before the first mixer update.
        // Council bodies only (forged operatives keep their Forge look); PIKADON's baked LeftHand hammer wins via the world-weapons guard (no double hammer).
        entry._weapon = null;
        entry._loadout = null;
        // Council loadout auto-equip (2026-12-01): council bodies carry the melee+projectile
        // pair through this same seam (signature slot active, counterpart sheathed — the
        // signature presentation _driveAgentWeapon drives is unchanged; PIKADON's baked
        // hammer still wins via the world-weapons guard). Falls back to the single
        // signature below when the pair cannot attach.
        if(!entry.a.isOperative && window.autoEquipCouncilLoadout){ try{ const _lo = window.autoEquipCouncilLoadout({ THREE, code, body, sheathed: true }); if(_lo){ entry._weapon = _lo.hostWeapon; entry._loadout = _lo; } }catch(_){ entry._weapon = null; entry._loadout = null; } }
        if(!entry._weapon && !entry.a.isOperative && window.buildAgentWeapon && window.attachWeapon && window.WEAPON_AGENTS && window.WEAPON_AGENTS.indexOf(code.toLowerCase()) >= 0){
          try{ const _w = window.buildAgentWeapon({ THREE, agent: code.toLowerCase() }); const _wp = window.attackProfileFor ? window.attackProfileFor(code.toLowerCase()) : null; if(window.attachWeapon(_w, body, { hand: (_wp && _wp.limb) || 'right', sheathed: true })) entry._weapon = _w; }catch(_){ entry._weapon = null; }   // lane06r7: profile limb (SHADDAI palm on the left jab hand; PIKADON fallback left)
        }
        // Archetype auto-equip (2026-12-01): a FORGE-* archetype body carries its PROPOSAL loadout
        // (unlocked:false — carrying is presentation wiring, not an unlock) through this same seam;
        // the loadout facade drives _driveAgentWeapon's draw/update/sheathe like a council weapon.
        if(!entry._weapon && window.autoEquipArchetypeLoadout){ try{ const _lo = window.autoEquipArchetypeLoadout({ THREE, code, body, sheathed: true }); if(_lo){ entry._weapon = _lo.hostWeapon; entry._loadout = _lo; } }catch(_){ entry._weapon = null; entry._loadout = null; } }
        // Baked-set bodies play their baked clips raw (no library fill → no animator stance clamp), so baked toe-off dips sink feet at realm scale (measured ORACLE run sole −0.49 m at 7 m). Give them the same standalone stance clamp the player hero uses, built at rest pose.
        entry._clamp = null;
        if(entry._bakedSet) try{ entry._clamp = window.buildStanceClamp ? window.buildStanceClamp({ THREE, model: body }) : null; }catch(_){ entry._clamp = null; }
        if(!entry._bakedSet) _fillAgentClipsFromLibrary(entry, body);   // shared 75-clip library (idle/walk/run/jump/attacks/block/hit) retargeted onto this rig
        console.log('🕺 '+code+' rig clips:', Object.keys(actions).join(','));
        // UAL2 moves (CC0): a real idle + sword/heavy/flip for agents whose rig ships only walk/run. attachUAL
        // captures this body's rest pose NOW (before the mixer first updates), clips build when the data arrives.
        if(!entry._bakedSet) try{ const _u=attachUAL(THREE, body, mixer, actions); entry._ual=_u;
          _u.ready.then(function(ok){ if(!ok) return;
            ['Idle_FoldArms_Loop','Sword_Regular_A','Sword_Heavy_Combo','NinjaJump_Start'].forEach(function(n){ _u.add(n); });
            if(!actions['attack1'] && actions['ual_Sword_Regular_A']) actions['attack1']=actions['ual_Sword_Regular_A'];
            if(!actions['heavy'] && actions['ual_Sword_Heavy_Combo']) actions['heavy']=actions['ual_Sword_Heavy_Combo'];
            if(!actions['flip'] && actions['ual_NinjaJump_Start']) actions['flip']=actions['ual_NinjaJump_Start'];
            if(entry._idleSlow && actions['ual_Idle_FoldArms_Loop']){ actions['idle']=actions['ual_Idle_FoldArms_Loop']; entry._idleSlow=false; playAgentAction(entry,'idle',{}); }
            try{ mixer.update(0.0001); }catch(_){}   // attachUAL's clip build resets the bones to bind: re-apply the idle so a frozen (far) agent is never left in T-pose
          }); }catch(e){ console.warn('[ual] agent', code, e.message); }
        playAgentAction(entry, 'idle', entry._idleSlow ? {timeScale:0.55, crossfadeDuration:0} : {crossfadeDuration:0});
        try{ mixer.update(0.001); }catch(_){}   // NEVER T-pose: the idle pose is applied to the skeleton before the first render
      }
      // SKIN SANITY (2026-11-15, wave1 fix 1): first-animation-frame check — the idle pose was applied by
      // mixer.update(0.001) above (clip-less bodies are checked at bind pose). __skinClean council rigs are
      // NOT exempt: a mis-paired body explodes into shards under animation and floods the error banner via
      // applyBoneTransform. On failure the body is dropped and the portrait sprite / beam / glow standee
      // stays up — the same fallback as a failed GLB load, never an exploded mesh.
      if(!_skinSanity(body)){ scene.remove(body); if(_agentBodies[code] === body) delete _agentBodies[code]; entry.body = null; entry._mixer = null; console.warn('[agent body] ' + code + ': skin sanity failed — body dropped, portrait sprite kept'); }
      else {
      // real 3D body replaces the floating holograph: drop the billboard, beam & glow.
      // (the agent's portrait card still opens on click / press E via the dossier.)
      if(entry.sprite) entry.sprite.visible = false;
      if(entry.beam)   entry.beam.visible = false;
      if(entry.frame){ entry.frame.visible = false; }
      }
    }catch(e){ console.warn('[agent body] process', code, e.message); }
    setTimeout(_nextAgentBody, 200);           // next one
  }, (err)=>{ console.warn('[agent body]', code, err && err.message);
    // owner 2026-10-16: "agents CANT be missing" - a failed fetch (network blip, busy server) re-queues the body up to 3 times (2 s, 5 s, 10 s)
    entry._tries = (entry._tries || 0) + 1;
    if(entry._tries <= 3) setTimeout(function(){ _bodyQueue.push(entry); if(!_bodyBusy){ _bodyBusy = true; _nextAgentBody(); } }, [2000, 5000, 10000][entry._tries - 1]);
    setTimeout(_nextAgentBody, 200); }, 1, (entry.pos || (entry.a && entry.a.pos) || null));
}

// ── Aura particle ring (build-plan §2) — a living halo of light orbiting each agent ──
function createAura(hexColor, center){
  const count=70, geo=new THREE.BufferGeometry();
  const positions=new Float32Array(count*3), phases=new Float32Array(count);
  for(let i=0;i<count;i++){ phases[i]=(i/count)*Math.PI*2; positions[i*3]=Math.cos(phases[i])*1.6; positions[i*3+1]=(Math.random()-0.5)*4; positions[i*3+2]=Math.sin(phases[i])*1.6; }
  geo.setAttribute('position', new THREE.BufferAttribute(positions,3));
  const mat=_softPM({ color:new THREE.Color(hexColor), size:0.13, transparent:true, opacity:0.75, blending:THREE.AdditiveBlending, depthWrite:false, sizeAttenuation:true });
  const points=new THREE.Points(geo,mat); points.position.copy(center); scene.add(points);
  const update=(time,speed)=>{ const pos=geo.attributes.position.array; const sp=speed||0.5, radius=2.2;
    for(let i=0;i<count;i++){ const ph=phases[i]+time*sp; pos[i*3]=Math.cos(ph)*radius; pos[i*3+1]=Math.sin(ph*2+time)*0.8+Math.sin(phases[i]*3)*1.4+1.0; pos[i*3+2]=Math.sin(ph)*radius; }
    geo.attributes.position.needsUpdate=true; };
  return { update, points };
}
// rarity → crown color + aura speed (build-plan §2 tiers)
const RARITY_CONFIG = {
  common:{crown:null,speed:0.35}, uncommon:{crown:0x18cae6,speed:0.6}, rare:{crown:0x7dfdfe,speed:1.0},
  epic:{crown:0xb06aff,speed:1.3}, legendary:{crown:0xffad2e,speed:1.6}, mythic:{crown:0xffffff,speed:2.0},
};

// ── AGENT ANIMATION LIBRARY (2026-10-15, owner: "agents rigged to perfection - fighting walking run jump"): the 7 council bodies
// only carried the 2-20 clips baked into their own GLB (ORACLE/PIKADON: walk+run only, so they idled in a slowed walk and had no
// attacks/jump). Every rigged body now also gets the shared /assets/anim/agent-clips library (Meshy + Quaternius UAL2 CC0, 75
// clips) retargeted onto ITS skeleton by world-anim.js: canonical idle/walk/run, jumpStart/Loop/Land, roll, hit, death, getUp,
// block, plus attack1/attack2/heavy/kick. Library clips own these core moves (baked ones kept as baked_<name>; dances/flips
// untouched). Retarget runs at the rest pose. ?agentlib=0 = off.
const _AGENT_LIB_ATTACKS = { idle: 'Idle_FoldArms_Loop' /* library default Idle_No_Loop is a head-shake 'no' gesture (TURTLE looked slumped) */, attack1: 'Left_Jab_from_Guard', attack2: 'Lunge_Spin_Kick', heavy: 'Sword_Heavy_Combo', kick: 'Large_step_then_high_kick', combo: 'Double_Combo_Attack', aimfire: 'Aim_Fire' /* NEXUS signature (2026-12-01): same timing as heavy, aim pose instead of sword swing */ };
let _agentLibP = null;
function _agentAnimLib(){
  if(_agentLibP) return _agentLibP;
  _agentLibP = Promise.all([
    new Promise(function(res, rej){ _qLoad(agentBodyLoader, '/assets/anim/agent-clips.glb?v=20261128a', function(g){ res(g.animations || []); }, rej, 2, null); }),
    fetch('/assets/anim/agent-clips.json').then(function(r){ return r.json(); })
  ]).then(function(r){ return { clips: r[0], meta: r[1] }; }).catch(function(e){ console.warn('[agent-lib] library failed to load:', e && e.message); return null; });
  return _agentLibP;
}
function _fillAgentClipsFromLibrary(entry, body){
  if(/[?&]agentlib=0/.test(location.search) || !window.buildAgentAnimator || !entry._actions) return;
  _agentAnimLib().then(function(lib){
    if(!lib || !entry._mixer || entry.body !== body) return;
    try{
      const playing = entry._curAction; if(playing) playing.stop();
      _restorePose(entry._poseSnap); body.updateMatrixWorld(true);              // retarget measures the REST pose
      const anim = window.buildAgentAnimator({ THREE, model: body, clips: lib.clips, meta: lib.meta });
      const L = lib.meta.locomotion || {}, X = lib.meta.actions || {}, A = entry._actions, added = [];
      const want = Object.assign({ idle: L.idle, walk: L.walk, run: L.run }, X, _AGENT_LIB_ATTACKS);
      Object.keys(want).forEach(function(k){
        const src = want[k]; if(!src || !anim.has(src)) return;
        // owner 2026-10-15 ("some agents are deformed"): the baked Meshy clips deform badly on several rigs (TURTLE idle head
        // slump, QUILL neck into the collar, ZEROX chest crumple on kicks). The library clips passed the geometric checks on every
        // rig (tools/tests/world-anim-agents), so they OWN the core moves; the baked clip stays reachable as baked_<name>.
        const clip = anim.clip(src); if(!clip) return;
        if(A[k]) A['baked_' + k] = A[k];
        A[k] = entry._mixer.clipAction(clip); added.push(k);
        if(k === 'idle') entry._idleSlow = false;
      });
      entry._agentLib = { clips: added.length, hit: lib.meta };
      entry._anim = anim;   // stance clamp owner: _animateAgentBody calls anim.applyStanceClamp after the mixer
      playAgentAction(entry, 'idle', { crossfadeDuration: 0.3, force: true });
      console.log('[agent-lib] ' + (entry.a && entry.a.code || '?') + ' +' + added.length + ' clips:', added.join(','));
    }catch(e){ console.warn('[agent-lib] retarget failed for', entry.a && entry.a.code, e && e.message); }
  });
}

// ── Reusable crossfade driver for any rigged agent body (one pattern for the whole roster) ──
// playAgentAction(entry,'attack1',{once:true}) → fades out the current clip, fades in the new one.
function playAgentAction(entry, name, opts){
  opts = opts || {};
  const a = entry._actions && entry._actions[name];
  if(!a){ return null; }
  const dur = (opts.crossfadeDuration != null) ? opts.crossfadeDuration : 0.2;
  const prev = entry._curAction;
  if(prev === a && a.isRunning() && !opts.force) return a;
  a.reset();
  if(opts.once){ a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = !!opts.hold; }
  else { a.setLoop(THREE.LoopRepeat, Infinity); a.clampWhenFinished = false; }
  a.enabled = true; a.setEffectiveTimeScale(opts.timeScale || 1).setEffectiveWeight(1); if(dur > 0) a.fadeIn(dur); a.play();
  if(prev && prev !== a) prev.fadeOut(dur);
  entry._curAction = a; entry._curClipName = name;   // pass17: the weapon host reads the canonical clip name per frame
  // One-shot moves auto-return to idle (or a caller-chosen clip) when finished.
  if(opts.once && !opts.hold){
    const back = opts.returnTo || 'idle';
    const onEnd = (e)=>{ if(e.action !== a) return; entry._mixer.removeEventListener('finished', onEnd); _restorePose(entry._poseSnap); if(entry._weapon && entry._weapon.drawn && window.sheatheWeapon) window.sheatheWeapon(entry._weapon); playAgentAction(entry, back, {crossfadeDuration:0.25}); };
    entry._mixer.addEventListener('finished', onEnd);
  }
  return a;
}

// ── Pass17 weapon host: signature weapons follow the attack phase in-realm ────────────────────
// Pass10 attached sheathed council weapons (entry._weapon); Pass11 landed the measurable phase API.
// This host closes the loop: while an agent's current clip is an attack, its weapon is drawn to the
// hand and w.update() is driven by the phase weapon-state (windup→charge, strike→attack,
// recover→drawn); on return to idle the weapon sheathes (also forced in playAgentAction's onEnd).
// Library-filled bodies read phase via their animator; baked-set bodies (own mixer, no animator)
// use the standalone attackPhaseFor against the library meta. Entries without _weapon (PIKADON —
// baked-hammer guard keeps _weapon null, never a second hammer — and forged operatives) still get
// their phase computed from the clip so their combat hits land (per-agent verification 2026-11-28).
const _AGENT_ATTACK_CLIPS = { attack1: 1, attack2: 1, heavy: 1, kick: 1, combo: 1, aimfire: 1 };
let _weaponMeta = null, _weaponMetaP = null;
function _weaponPhaseMeta(){
  if(_weaponMeta) return _weaponMeta;
  if(!_weaponMetaP) _weaponMetaP = fetch('/assets/anim/agent-clips.json').then(function(r){ return r.json(); }).then(function(m){ _weaponMeta = m; return m; }).catch(function(){ return null; });
  return null;
}
// Attack VFX layer (world-attack-fx.js): cleave arcs + cast circles scheduled around the EXISTING
// hit frames. Visual only — damage, timing and balance stay with the clips/combat core.
let _afx = null;
function _attackFx(){ if(!_afx && window.WorldAttackFx){ try{ _afx = window.WorldAttackFx.create({ THREE, scene, camera, spellBar: true, onSpellSelect: function(k){ window._spellElement = k; }, getSize: () => renderer.getSize(new THREE.Vector2()).multiplyScalar(renderer.getPixelRatio()) }); }catch(_){ _afx = null; } } return _afx; }
function _spellElement(){ const fx = _attackFx(); return (fx && fx.spellElement && window._spellElement) ? fx.spellElement() : null; }
function _driveAgentWeapon(s, dt){
  // Phase is computed from the clip even with NO weapon object: PIKADON (baked-hammer guard keeps
  // _weapon null) and forged operatives (no council weapon) still need _weaponPhase to reach
  // 'attack' or their plaza-combat hits never land (per-agent verification 2026-11-28).
  const w = s._weapon;
  const name = s._curClipName || '';
  if(_AGENT_ATTACK_CLIPS[name] && s._curAction){
    if(w && !w.drawn && window.drawWeapon) window.drawWeapon(w);
    const lib = _AGENT_LIB_ATTACKS[name];
    let st = 'drawn';
    if(lib){
      if(s._anim && s._anim.weaponStateFor) st = s._anim.weaponStateFor(lib, s._curAction.time);
      else { const meta = _weaponPhaseMeta(); if(meta && window.attackPhaseFor) st = window.attackPhaseFor(meta, lib, s._curAction.time).weaponState; }
    }
    if(w) w.update(dt, st); s._weaponPhase = st;
    // VFX: one cleave per swing, telegraphed through the clip's own windup (visual only).
    if(st === 'charge' && s._fxPrevPhase !== 'charge' && s.body){
      const fx = _attackFx();
      if(fx){ let wind = 0.3; const meta2 = _weaponPhaseMeta(); if(lib && meta2 && window.attackPhaseFor){ const ph = window.attackPhaseFor(meta2, lib, s._curAction.time); if(ph && ph.phaseDur > 0) wind = Math.max(0.08, ph.phaseDur - ph.phaseT); }
        const bp2 = s.body.position, yf = _AGENT_YAW_FIX[String(s.a && s.a.codename || '').toUpperCase()] || 0;
        const agentCode = String(s.a && s.a.codename || '').toLowerCase(), yaw2 = s.body.rotation.y - yf;
        if(agentCode === 'pikadon' && fx.spawnHammerSmash) fx.spawnHammerSmash({ x: bp2.x + Math.sin(yaw2) * 0.9 * V4_U, y: bp2.y, z: bp2.z + Math.cos(yaw2) * 0.9 * V4_U, yaw: yaw2, agent: agentCode, windup: wind, strike: 0.18, recover: 0.55, scale: 1.5 });
        else fx.spawnCleave({ x: bp2.x, y: bp2.y, z: bp2.z, yaw: yaw2, agent: agentCode, windup: wind, strike: 0.16, recover: 0.3, scale: name === 'heavy' || name === 'combo' || name === 'aimfire' ? 1.5 : 1.05 }); }
    }
    s._fxPrevPhase = st;
  } else {
    if(w && w.drawn && window.sheatheWeapon) window.sheatheWeapon(w);
    if(w) w.update(dt, 'idle'); s._weaponPhase = 'idle';
  }
}
// Attack profile for any host code: council signatures (world-weapons
// attackProfileFor) first, then Forge archetype profiles (loadout module,
// derived from the archetype moveset; combo/heavy share heavy's 0.507 s
// strike onset, so archetype wiring moves no damage timing).
function _attackProfileForCode(code){
  const c = String(code || '').toLowerCase();
  return (window.attackProfileFor && window.attackProfileFor(c)) || (window.archetypeAttackProfileFor && window.archetypeAttackProfileFor(c)) || null;
}
// Basic-chain strike side: council presents its signature slot (profile limb);
// archetype basic chain presents the melee slot, so its melee hand rules.
function _playerBasicLimb(){
  const lo = window._playerLoadout;
  if(lo && lo.kind === 'archetype' && lo.specs && lo.specs.melee) return lo.specs.melee.hand;
  const p = _attackProfileForCode(window._playerCharacter || '');
  return p ? p.limb : null;
}
// Council attack entry point: plays the agent's signature clip (world-weapons attackProfileFor)
// once; the host above draws + phases the weapon and sheathes it on return to idle.
function playAgentAttack(entry){
  // Forged operatives fight too (owner 2026-11-28: "make sure it works with each agent… and forged
  // agents"): archetype codenames resolve through the loadout attack profile;
  // unknown operative codenames still fall back to heavy.
  if(!entry || !entry.a || !entry._actions) return null;
  const prof = _attackProfileForCode(entry.a.codename || '');
  if(prof && prof.slot && entry._weapon && entry._weapon.setMode) entry._weapon.setMode(prof.slot);   // archetype: present the signature slot for the swing (council profiles carry no slot; their auto-equip already rests on it)
  const clip = (prof && entry._actions[prof.clip]) ? prof.clip : (entry._actions.heavy ? 'heavy' : 'attack1');
  return playAgentAction(entry, clip, { once: true, crossfadeDuration: 0.08 });
}
window.__w3dDebug.agentAttack = function(code){ const e = agentSprites.find(function(s){ return s.a && String(s.a.codename || '').toUpperCase() === String(code || '').toUpperCase(); }); return e ? !!playAgentAttack(e) : false; };

// ── Plaza-agent autonomous combat (r3): council agents fight when a hostile mob is engaged near them.
// Decision is the pure window.agentCombatPick (world-weapons.js); this tick owns facing, cooldown and
// the strike-synced melee hit through the existing mob damage path. Mob balance numbers untouched.
function _agentCombatTick(s, dt){
  if(!s._actions || !s.a || !s.body || !window.__mobs || !window.agentCombatPick) return;
  const _yawFix = _AGENT_YAW_FIX[String(s.a.codename || '').toUpperCase()] || 0;   // entries carry a.codename, not .code (the old s.code key never matched)
  s._atkCd = (s._atkCd || 0) - dt;
  const bp = s.body.position;
  if(s._atkHitAt != null){
    if(s._weaponPhase === 'attack'){   // strike frame reached: land the hit once, aimed at the target's CURRENT position
      const tg = s._atkTarget && window.__mobs.targets().find(function(t){ return t.id === s._atkTarget.id; });
      if(tg && tg.alive){ const dx = tg.x - bp.x, dz = tg.z - bp.z, d = Math.hypot(dx, dz) || 1; s.body.rotation.y = Math.atan2(dx, dz) + _yawFix; window.__mobs.meleeHit(bp, { x: dx / d, z: dz / d }, 5 * V4_U, 12); }
      s._atkHitAt = null; s._atkTarget = null;
    } else if(clock.elapsedTime > s._atkHitAt + 1.2){ s._atkHitAt = null; s._atkTarget = null; }   // clip never reached strike (interrupted): drop the hit
    return;
  }
  if(s._atkCd > 0) return;
  const pick = window.agentCombatPick(bp, window.__mobs.targets(), 14 * V4_U, 7 * V4_U);
  if(!pick) return;
  const dx = pick.x - bp.x, dz = pick.z - bp.z;
  s.body.rotation.y = Math.atan2(dx, dz) + _yawFix;   // face the threat (per-model yaw fix kept); swing only inside melee reach
  if(Math.hypot(dx, dz) > 6 * V4_U) return;
  if(playAgentAttack(s)){ s._atkCd = 2.2; s._atkTarget = pick; s._atkHitAt = clock.elapsedTime + 2; }
}

// ── TURTLE: procedural WALK / IDLE for the static single-mesh agent bodies ──────────────────
// The 7 council GLBs (/assets/agents/<CODE>.glb) are single meshes with 0 bones, so they can't
// play skeletal walk cycles — before this they just stood with a tiny breathing bob (and would
// glide with no body motion if ever moved). This adds bones-free whole-body animation (same
// technique as the XT Adventure standees): a |sin| step-bob + forward lean + side-sway + a
// step-cadence yaw rock while moving (facing the travel direction), and a gentle breathing bob +
// occasional slow look-around while idle. Movement is AUTO-DETECTED from the per-frame position
// delta, so agents that STAND in their lounges (owner decision — no wander system re-enabled)
// get a lively idle, and any body that ever moves gets a real walk cycle. It NEVER touches a
// character driven by a real AnimationMixer (guarded via userData.__hasMixer) — the player hero
// keeps its baked Walk/Run/Idle clips + procedural-bone overlay untouched. Zero per-frame alloc:
// all state lives on the agentSprites entry, math uses scalars only.
function _animateAgentBody(s, t, dt){
  const b = s.body; if(!b) return;
  if(s._mixer){ s._mixer.update(dt); if(s._anim) s._anim.applyStanceClamp(dt); else if(s._clamp){ const _cn = s._curAction ? s._curAction.getClip().name : ''; if(!/^(jumpStart|jumpLoop|jumpLand|doubleJump|vault|slideStart|slideLoop|slideExit|death|getUp|sit|roll|climb)$/.test(_cn)) s._clamp.apply(dt); } _driveAgentWeapon(s, dt); _agentCombatTick(s, dt); return; }   // real rig → mixer, then stance clamp (toe-off dip fix; baked-set bodies use the standalone clamp, air/body-down clips stay unclamped), then pass17 weapon host + r3 autonomous combat
  const baseY = s.bodyBaseY || 0;
  if(s._baseYaw === undefined){                            // lazy init once the body has streamed in
    s._baseYaw = b.rotation.y; s._px = b.position.x; s._pz = b.position.z;
    s._wph = s.bob || 0; s._spd = 0; s._lean = 0;
    s._lookT = 3 + Math.random()*6; s._lookYaw = 0;
  }
  // measured planar speed (units/sec), low-pass smoothed so a single jumpy frame can't jerk the pose
  const dx = b.position.x - s._px, dz = b.position.z - s._pz;
  s._px = b.position.x; s._pz = b.position.z;
  const inst = (dt > 1e-4) ? Math.hypot(dx, dz) / dt : 0;
  s._spd += (inst - s._spd) * Math.min(1, dt * 8);
  if(s._spd > 0.25){
    // ── WALKING: bob + lean + sway + step-yaw, all amplitude-scaled by speed, facing travel dir ──
    const spd = Math.min(s._spd, 9), k = Math.min(spd / 9, 1);
    s._wph += dt * (4.5 + spd * 0.55);                     // step cadence rises with speed
    b.position.y = baseY + Math.abs(Math.sin(s._wph)) * (0.10 + k * 0.22);
    const targetYaw = Math.atan2(dx, dz);                  // model forward convention = player avatar's
    b.rotation.y = _lerpAngle(b.rotation.y, targetYaw, 1 - Math.exp(-9 * dt));
    const lean = k * 0.12;
    s._lean += (lean - s._lean) * Math.min(1, dt * 6);
    b.rotation.x = s._lean + Math.sin(s._wph * 2) * 0.015; // forward lean + faint bounce
    b.rotation.z = Math.sin(s._wph) * (0.05 + k * 0.06);   // side-to-side sway
    s._lookT = 2 + Math.random() * 5;                      // hold off idle look-around while moving
  } else {
    // ── IDLE: breathing bob + occasional slow turn/look, easing posture back to neutral ──
    // Boneless single-mesh council bodies (SHADDAI / NEXUS / QUILL) have NO skeletal rig, so
    // they can't play a real walk cycle. Owner asked for "just walking" motion on them: give
    // these standing bodies a livelier in-place STEP-BOB (a marching-in-place read) instead of
    // only a faint breath. And clamp their side-tilt to zero — SHADDAI was visibly leaning to
    // the side because the generic idle applied an x-lean/z-sway that his authored mesh made
    // read as a tilt. _upright agents get a clean vertical march, no lean/no sway. ← WALK/TILT FIX
    const _code = (s.a && (s.a.codename||'').toUpperCase()) || '';
    const _upright = (_code==='SHADDAI' || _code==='NEXUS' || _code==='QUILL' || _code==='TURTLE' || _code==='PIKADON' || _code==='ORACLE' || _code==='ZEROX');
    if(_upright){
      s._wph += dt * 3.2;                                           // steady in-place step cadence
      b.position.y = baseY + Math.abs(Math.sin(s._wph)) * 0.12      // marching bob (reads as walking-in-place)
                          + Math.sin(t * 1.7 + s.bob) * 0.01;       // + faint breath on top
      b.rotation.x = 0;                                             // stand perfectly upright (no forward lean)
      b.rotation.z = 0;                                             // NO side sway → kills SHADDAI's sideways tilt
      s._lean = 0;
    } else {
      b.position.y = baseY + Math.sin(t * 0.8 + s.bob) * 0.05 + Math.sin(t * 1.7 + s.bob) * 0.012;
      s._lean += (0 - s._lean) * Math.min(1, dt * 4);
      b.rotation.x = s._lean + Math.sin(t * 0.6 + s.bob) * 0.01;   // subtle chest rise/fall
      b.rotation.z = _lerpAngle(b.rotation.z, 0, 1 - Math.exp(-4 * dt));
    }
    s._lookT -= dt;
    if(s._lookT <= 0){ s._lookYaw = (Math.random() - 0.5) * 1.1; s._lookT = 5 + Math.random() * 7; }
    b.rotation.y = _lerpAngle(b.rotation.y, s._baseYaw + s._lookYaw, 1 - Math.exp(-1.6 * dt));
  }
}

world.placeAgents = function(){
  // clear old (remove every tracked object so re-placing after a removal is clean)
  agentSprites.forEach(s=>{ [s.sprite,s.frame,s.ring,s.beam,s.crown,s.body,s.aura&&s.aura.points].forEach(o=>{ if(o) scene.remove(o); }); });
  agentSprites.length=0; labelLayer.innerHTML=''; labelEls.length=0; _bodyQueue.length=0;
  // Spread agents across an immersive plaza — alternating depth bands + angle jitter
  // so they don't clump in the center. SHADDAI (THE SOURCE) sits forward & central.
  const n = AGENTS.length;
  AGENTS.forEach((a,i)=>{
    const isSource = (a.codename||'').toUpperCase()==='SHADDAI';
    // place each council agent in its WORLD_LAYOUT sector (markets/library/aegis/museum/center);
    // forged operatives (not a council sector) fall back to a tidy ring.
    const _sec = (window.WORLD_LAYOUT && window.WORLD_LAYOUT.sector) ? window.WORLD_LAYOUT.sector((a.codename||'').toUpperCase()) : null;
    let x, z, yBase = 0;
    if(_sec){ x = _sec.pos[0]; z = _sec.pos[1]; const d=Math.hypot(x,z);
      if(d<1){
        // SHADDAI (THE SOURCE) is no longer a body standing in the open center forum.
        // His temple floated up to the sky island off The Sky Nexus, so he stands IN it —
        // ride the Grand Lift + skybridge up to meet him. Coords come from the elevator
        // module (window.SHADDAI_SKY); fall back to the known temple spot if not ready yet.
        const _sky = window.SHADDAI_SKY;
        x = (_sky && isFinite(_sky.templeX)) ? _sky.templeX : 0;
        z = (_sky && isFinite(_sky.templeZ)) ? _sky.templeZ : -250;
        yBase = (_sky && isFinite(_sky.templeY)) ? _sky.templeY : 216;
      } else { x-=(x/d)*74; z-=(z/d)*74; } // stand clearly IN FRONT of the door, not inside a pillar
    }
    else { const ang=(i/n)*Math.PI*2+((i%2)?0.22:-0.22); const R=34+(i%3)*11; x=Math.cos(ang)*R; z=Math.sin(ang)*R; }
    const col = new THREE.Color(a.color);
    // portrait sprite (billboard)
    const tex = loader.load(portraitOf(a));
    // Forge-matched character standee — full-body FLUX art built from the agent's forge parts
    // (oni-mask, tech-kimono, aegis-plate, auras, weapons…). Falls back to the portrait if missing.
    const charMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    loader.load('/api/forge/art/char-' + a.codename.toLowerCase() + '.png', t2 => { charMat.map = t2; charMat.needsUpdate = true; });
    const spr = new THREE.Sprite(charMat);
    spr.scale.set(7.4, 7.4, 1); spr.position.set(x, yBase+4.0, z); spr.userData.agent = a; scene.add(spr);
    // soft color glow behind the character
    const frame = new THREE.Sprite(new THREE.SpriteMaterial({ color:col, transparent:true, opacity:.14, blending:THREE.AdditiveBlending }));
    frame.scale.set(8.4,8.4,1); frame.position.set(x,yBase+4.0,z); scene.add(frame);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.3,0.1,8,40), new THREE.MeshBasicMaterial({color:col,toneMapped:false}));
    ring.rotation.x=Math.PI/2; ring.position.set(x,yBase+0.05,z); scene.add(ring);
    // light beam
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06,1.6,7,12,1,true), new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.12,side:THREE.DoubleSide,toneMapped:false,blending:THREE.AdditiveBlending}));
    beam.position.set(x,yBase+3.5,z); scene.add(beam);
    // ── aura ring of light + rarity crown (build-plan §2) ──
    const rc = RARITY_CONFIG[String(a.rarity||'common').toLowerCase()] || RARITY_CONFIG.common;
    const aura = createAura(a.color, new THREE.Vector3(x,yBase+2.5,z));
    let crown=null;
    if(rc.crown){ crown=new THREE.Mesh(new THREE.TorusGeometry(1.5,0.12,10,40), new THREE.MeshBasicMaterial({color:rc.crown,toneMapped:false,transparent:true,opacity:0.9}));
      crown.position.set(x,yBase+8.4,z); crown.rotation.x=Math.PI/2.4; scene.add(crown); }
    const entry = { sprite:spr, frame, ring, beam, a, x, z, yBase, bob:Math.random()*6.28, aura, crown, auraSpeed:rc.speed, body:null };
    agentSprites.push(entry);
    queueAgentBody(entry);   // stream in the real 3D body (sequential, deferred)
    // HTML label
    const el=document.createElement('div'); el.className='lbl';
    el.innerHTML='<div class="nm" style="color:'+a.color+';text-shadow:0 0 12px '+a.color+'">'+a.codename+'</div><div class="sk" id="sk_'+i+'"></div><div class="tag">▶ CLICK TO OPEN</div>';
    labelLayer.appendChild(el); labelEls.push(el);
  });
};
world.ready=true; world.placeAgents();

// ── WATER ── handled by world-biomes.js (animated reflective plane auto-centered on the Arctic biome).
// (Removed the duplicate shader plane that was orphaned at [400,0,0] after the sacred-geometry relayout.)

// ── LOAD GLB MODELS (REAL 3D ASSETS) ──
const gltfLoader = new GLTFLoader(__loadMgr); gltfLoader.setDRACOLoader(dracoLoader);
const models = {};
// Removed: the random-colored capsule placeholders ("floating purple pills") + basic cars.
// Real vehicles now come from world-vehicles.js; agent bodies come from world-layout sectors.
const MODEL_CONFIG = [];

// Create fallback placeholder models (in case GLB loading fails)
function createPlaceholderModel(cfg) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({color: Math.random()*0xffffff, metalness: 0.5, roughness: 0.5});

  if (cfg.type === 'character') {
    // Simple character: body + head
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.2, 4, 8), mat);
    body.position.y = 0.6;
    group.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), mat);
    head.position.y = 1.4;
    group.add(head);
  } else if (cfg.type === 'car' || cfg.type === 'dune_buggy') {
    // Simple car: chassis + wheels
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 1.6), mat);
    group.add(chassis);

    for (let x of [-0.4, 0.4]) {
      for (let z of [-0.4, 0.4]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.3, 16), mat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, -0.3, z);
        group.add(wheel);
      }
    }
  } else if (cfg.type === 'plane') {
    // Simple plane
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1.5, 8), mat);
    group.add(fuselage);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.1, 0.8), mat);
    group.add(wing);
  } else if (cfg.type === 'ship') {
    // Simple ship
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 8), mat);
    group.add(hull);
  }

  return group;
}

let modelsLoaded = 0, modelsFailed = 0;
MODEL_CONFIG.forEach((cfg, idx) => {
  // Add placeholder model immediately so something is visible
  const placeholder = createPlaceholderModel(cfg);
  placeholder.scale.set(cfg.scale, cfg.scale, cfg.scale);
  placeholder.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
  placeholder.userData.isPlaceholder = true;
  scene.add(placeholder);
  models[cfg.name] = { model: placeholder, config: cfg, type: cfg.type, isPlaceholder: true };

  // Try to load real model asynchronously (replace placeholder if successful)
  setTimeout(() => {
    const timeoutId = setTimeout(() => {
      console.warn(`⏱ Timeout: ${cfg.file} (>30s, using placeholder)`);
      modelsFailed++;
    }, 30000);

    if(false) gltfLoader.load(   // DISABLED: base*.glb are 40-58MB fake "vehicles" (~300MB) that froze the page; placeholders remain, real procedural vehicles added separately
      '/assets/models/' + encodeURIComponent(cfg.file),
      (gltf) => {
        clearTimeout(timeoutId);
        console.log(`✅ LOADED ${cfg.name}: ${cfg.file}`);
        const model = gltf.scene;
        model.traverse((child) => {
          if (child.isMesh) { child.castShadow = true; child.receiveShadow = true; }
        });
        model.scale.set(cfg.scale, cfg.scale, cfg.scale);
        model.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);

        // Replace placeholder with real model
        scene.remove(placeholder);
        scene.add(model);
        models[cfg.name] = { model, config: cfg, type: cfg.type, isPlaceholder: false };
        modelsLoaded++;
        console.log(`✅ Loaded ${cfg.name} (${cfg.type})`);
      },
      (prog) => {
        const pct = Math.round((prog.loaded / prog.total) * 100);
        console.log(`⏳ ${cfg.name}: ${pct}% (${(prog.loaded / 1024 / 1024).toFixed(1)}MB / ${(prog.total / 1024 / 1024).toFixed(1)}MB)`);
      },
      (err) => {
        clearTimeout(timeoutId);
        console.warn(`⚠️  ${cfg.file}: using placeholder (${err.message})`);
        modelsFailed++;
      }
    );
  }, 100 * idx); // Stagger loading to not overwhelm network
});

// ── COMMUNITY PORTALS — an organized ARCH RING around the NEXUS hub (NEXUS is the portal keeper) ──
// OVERHAUL (2026-07-09): every portal sits in its own sectioned bay, EVENLY spaced on a ring, and
// FACES THE MIDDLE (the NEXUS hub centre). Each bay gets a beautiful entryway — twin pillars + a
// glowing arch lintel framing the portal disc — so the circle reads as a clean colonnade, not a
// scatter of loose rings. A shared low plinth base ties the bays together as one plaza.
const portals=[]; let nearPortal=null;
const _nx = (window.WORLD_LAYOUT && window.WORLD_LAYOUT.sector && window.WORLD_LAYOUT.sector('NEXUS')) || { pos:[-130,225] };
const PORTAL_RING = { cx:_nx.pos[0], cz:_nx.pos[1], r:44 };  // community portals circle (widened for the arch bays), kept by NEXUS
// A cheap reusable arch-bay builder: two pillars + a lintel + the portal disc, all facing `yaw`
// (toward centre). Pure primitives, materials created per-portal but tiny — POTATO-safe.
function _buildPortalArch(px, pz, yaw, col){
  const g = new THREE.Group(); g.position.set(px, 0, pz); g.rotation.y = yaw;
  const stoneMat = new THREE.MeshStandardMaterial({ color:0x0c1420, emissive:col, emissiveIntensity:0.10, metalness:0.5, roughness:0.6 });
  const glowMat  = new THREE.MeshBasicMaterial({ color:col, toneMapped:false });
  const pillarGeo = new THREE.CylinderGeometry(0.7, 0.9, 11, 10);
  const pL = new THREE.Mesh(pillarGeo, stoneMat); pL.position.set(-5, 5.5, 0); g.add(pL);
  const pR = new THREE.Mesh(pillarGeo, stoneMat); pR.position.set( 5, 5.5, 0); g.add(pR);
  // caps
  [-5,5].forEach(function(x){ const cap=new THREE.Mesh(new THREE.CylinderGeometry(1.05,0.75,0.7,10), glowMat); cap.position.set(x,11.1,0); g.add(cap); });
  // lintel (top beam) with a glowing under-edge
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(12, 1.4, 1.8), stoneMat); lintel.position.set(0, 11.9, 0); g.add(lintel);
  const lintelGlow = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.25, 1.9), glowMat); lintelGlow.position.set(0, 11.1, 0); g.add(lintelGlow);
  // the portal disc itself, framed inside the arch, facing centre
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.9, 0.4, 12, 40), glowMat); ring.position.set(0, 5.2, 0); g.add(ring);
  const inner = new THREE.Mesh(new THREE.CircleGeometry(3.5, 40), new THREE.MeshBasicMaterial({ color:col, transparent:true, opacity:0.15, side:THREE.DoubleSide, blending:THREE.AdditiveBlending })); inner.position.set(0, 5.2, 0.02); g.add(inner);
  scene.add(g);
  return { group:g, ring:ring, inner:inner };
}
fetch('/api/grid/portals').then(r=>r.ok?r.json():null).then(d=>{
  const list=((d&&d.portals)||[]);
  // shared circular plinth so all the bays sit on one organized plaza
  try {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(PORTAL_RING.r+8, PORTAL_RING.r+10, 0.6, 64), new THREE.MeshStandardMaterial({ color:0x080e18, emissive:0x34e5b0, emissiveIntensity:0.06, metalness:0.6, roughness:0.7 }));
    plinth.position.set(PORTAL_RING.cx, 0.3, PORTAL_RING.cz); scene.add(plinth);
    const plinthRing = new THREE.Mesh(new THREE.TorusGeometry(PORTAL_RING.r+8, 0.3, 8, 80), new THREE.MeshBasicMaterial({ color:0x34e5b0, toneMapped:false }));
    plinthRing.rotation.x = Math.PI/2; plinthRing.position.set(PORTAL_RING.cx, 0.7, PORTAL_RING.cz); scene.add(plinthRing);
  } catch(_){}
  const n = Math.max(list.length, 1);
  list.forEach((p,i)=>{
    // EVEN spacing on the ring; each bay FACES THE MIDDLE (yaw points its front toward the ring centre)
    const ang=(i/n)*Math.PI*2;
    const px=PORTAL_RING.cx+Math.cos(ang)*PORTAL_RING.r, pz=PORTAL_RING.cz+Math.sin(ang)*PORTAL_RING.r;
    const col=new THREE.Color(p.color||'#34e5b0');
    // face centre: the arch's local -Z should point toward (cx,cz)
    const yaw = Math.atan2(PORTAL_RING.cx - px, PORTAL_RING.cz - pz);
    const arch = _buildPortalArch(px, pz, yaw, col);
    const el=document.createElement('div'); el.className='lbl';
    el.innerHTML='<div class="nm" style="color:'+p.color+'">'+''+p.name+'</div><div class="sk">'+(p.type==='claimable'?'unclaimed slot':(p.type==='game'?'arcade · free play':(p.entry_fee_usdc>0?'$'+p.entry_fee_usdc+' USDC':'free entry')))+'</div><div class="tag">▶ PRESS P TO '+(p.type==='game'?'PLAY':'ENTER')+'</div>';
    labelLayer.appendChild(el);
    portals.push({ name:p.name, url:p.url, type:p.type, px, pz, ring:arch.ring, inner:arch.inner, group:arch.group, el });
  });
});
// ══════════════════════════════════════════════════════════════════════════════════════════
// PORTAL PLACE — the warehouse-mansion behind the NEXUS hub (2026-07-09)
// A perfectly organized hall of EMPTY portals available for use, laid out in an even grid under
// a grand vaulted roof + colonnade. Includes an "Apply for a Portal" kiosk (contact @SHADDAIAI on
// X / ShaddaiCircle on Telegram) and an AGENTIC toggle button that transforms the hall between
// a "Portal Warehouse" mode and a glowing "Dance Floor / Venue" mode (lights + floor + ambiance).
// Pure primitives + a couple of InstancedMeshes → POTATO-safe. Graceful: nothing here can black-box.
// ══════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const nx=_nx.pos;                                  // NEXUS sector centre
  const dirLen=Math.hypot(nx[0],nx[1])||1;
  // "behind NEXUS" = further from world-centre along the centre→NEXUS vector
  const bx=nx[0]+(nx[0]/dirLen)*70, bz=nx[1]+(nx[1]/dirLen)*70;
  const yawToCenter=Math.atan2(-bx, -bz);           // face the hall's front (−Z) toward world centre
  const HALL={ x:bx, z:bz, w:64, d:44, h:20 };
  const grp=new THREE.Group(); grp.position.set(bx,0,bz); grp.rotation.y=yawToCenter; scene.add(grp);
  const ACCENT=0x8b5cf6;                             // portal-place violet

  // ── shared materials ──
  const wallMat=new THREE.MeshStandardMaterial({ color:0x0b1120, emissive:ACCENT, emissiveIntensity:0.05, metalness:0.5, roughness:0.7 });
  const trimMat=new THREE.MeshBasicMaterial({ color:ACCENT, toneMapped:false });
  const floorMat=new THREE.MeshStandardMaterial({ color:0x070a12, emissive:0x120a24, emissiveIntensity:0.25, metalness:0.7, roughness:0.35 });

  // ── floor + perimeter walls (warehouse-mansion shell) ──
  const floor=new THREE.Mesh(new THREE.BoxGeometry(HALL.w,0.6,HALL.d), floorMat); floor.position.set(0,0.3,0); grp.add(floor);
  // back + side walls (front left open as the grand entrance)
  const backW=new THREE.Mesh(new THREE.BoxGeometry(HALL.w,HALL.h,1), wallMat); backW.position.set(0,HALL.h/2,-HALL.d/2); grp.add(backW);
  [-1,1].forEach(function(s){ const sw=new THREE.Mesh(new THREE.BoxGeometry(1,HALL.h,HALL.d), wallMat); sw.position.set(s*HALL.w/2,HALL.h/2,0); grp.add(sw); });
  // vaulted roof (a low ridge prism) + glowing ridge line
  const roof=new THREE.Mesh(new THREE.CylinderGeometry(HALL.d*0.55,HALL.d*0.55,HALL.w,3,1,true), wallMat);
  roof.rotation.z=Math.PI/2; roof.position.set(0,HALL.h,0); roof.scale.set(0.5,1,1); grp.add(roof);
  const ridge=new THREE.Mesh(new THREE.BoxGeometry(HALL.w,0.4,0.4), trimMat); ridge.position.set(0,HALL.h+HALL.d*0.28,0); grp.add(ridge);
  // front colonnade — evenly spaced pillars framing the grand entrance
  for(let i=-2;i<=2;i++){ const pil=new THREE.Mesh(new THREE.CylinderGeometry(1,1.3,HALL.h,10), wallMat); pil.position.set(i*(HALL.w/5),HALL.h/2,HALL.d/2); grp.add(pil);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(1.5,1,0.8,10), trimMat); cap.position.set(i*(HALL.w/5),HALL.h-0.4,HALL.d/2); grp.add(cap); }

  // ── EMPTY PORTALS — a perfectly even grid, neatly arranged, all available for use ──
  const emptyPortals=[]; const COLS=4, ROWS=2, gx=HALL.w/(COLS+1), gz=HALL.d/(ROWS+1);
  const emptyRingMat=new THREE.MeshBasicMaterial({ color:0x3a2a5a, toneMapped:false });
  for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++){
    const ex=-HALL.w/2+gx*(c+1), ez=-HALL.d/2+gz*(r+1);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(3.2,0.32,10,32), emptyRingMat); ring.position.set(ex,5,ez); grp.add(ring);
    const disc=new THREE.Mesh(new THREE.CircleGeometry(2.9,32), new THREE.MeshBasicMaterial({ color:ACCENT, transparent:true, opacity:0.08, side:THREE.DoubleSide, blending:THREE.AdditiveBlending })); disc.position.set(ex,5,ez+0.02); grp.add(disc);
    const base=new THREE.Mesh(new THREE.CylinderGeometry(3.6,4.0,0.5,24), wallMat); base.position.set(ex,0.55,ez); grp.add(base);
    emptyPortals.push({ ring, disc, ex, ez });
  }

  // ── APPLY-FOR-A-PORTAL kiosk (physical marker in the hall) ──
  const kioskMat=new THREE.MeshStandardMaterial({ color:0x140a24, emissive:ACCENT, emissiveIntensity:0.3, metalness:0.6, roughness:0.4 });
  const kiosk=new THREE.Mesh(new THREE.BoxGeometry(3,6,0.6), kioskMat); kiosk.position.set(0,3,HALL.d/2-4); grp.add(kiosk);
  const kioskGlow=new THREE.Mesh(new THREE.BoxGeometry(3.4,6.4,0.3), new THREE.MeshBasicMaterial({ color:ACCENT, transparent:true, opacity:0.3, toneMapped:false })); kioskGlow.position.set(0,3,HALL.d/2-4.2); grp.add(kioskGlow);

  // ── DANCE-FLOOR extras (hidden until venue mode) — a checker floor + point lights ──
  const danceGroup=new THREE.Group(); danceGroup.visible=false; grp.add(danceGroup);
  const danceTiles=[];
  const tileGeo=new THREE.PlaneGeometry(gx*0.9, gz*0.9);
  for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++){
    const tile=new THREE.Mesh(tileGeo, new THREE.MeshBasicMaterial({ color:0x8b5cf6, transparent:true, opacity:0.5, side:THREE.DoubleSide, toneMapped:false }));
    tile.rotation.x=-Math.PI/2; tile.position.set(-HALL.w/2+gx*(c+1), 0.65, -HALL.d/2+gz*(r+1)); danceGroup.add(tile); danceTiles.push(tile);
  }
  // a small stage at the back + two coloured venue lights (cap total scene lights — only 2, added lazily)
  const stage=new THREE.Mesh(new THREE.BoxGeometry(HALL.w*0.4,1.2,8), new THREE.MeshStandardMaterial({ color:0x1a1030, emissive:ACCENT, emissiveIntensity:0.4, metalness:0.6, roughness:0.4 })); stage.position.set(0,0.9,-HALL.d/2+6); danceGroup.add(stage);
  let venueLights=null;
  function ensureVenueLights(){
    if(venueLights) return; venueLights=[];
    const l1=new THREE.PointLight(0xff3ea5,0,60); l1.position.set(-HALL.w*0.25,HALL.h-3,0);
    const l2=new THREE.PointLight(0x27e0ff,0,60); l2.position.set( HALL.w*0.25,HALL.h-3,0);
    grp.add(l1); grp.add(l2); venueLights=[l1,l2];
  }

  // ── ARCHITECTURE: control booth on a high-rise + twin winding stairs + VIP sections +
  //    an opposite SKY BOOTH. All cheap primitives, no extra real lights (glow = emissive/basic).
  const railMat=new THREE.MeshBasicMaterial({ color:ACCENT, toneMapped:false });
  const deckMat=new THREE.MeshStandardMaterial({ color:0x100a1e, emissive:ACCENT, emissiveIntensity:0.2, metalness:0.6, roughness:0.45 });
  const glassMat=new THREE.MeshBasicMaterial({ color:0x27e0ff, transparent:true, opacity:0.16, side:THREE.DoubleSide, toneMapped:false });
  // A reusable railing ring/box outline for balconies
  function _railBox(w,d,y,x,z){
    const g=new THREE.Group();
    const bar=new THREE.BoxGeometry(w,0.25,0.25), barZ=new THREE.BoxGeometry(0.25,0.25,d);
    const f=new THREE.Mesh(bar,railMat); f.position.set(0,1.1,-d/2); g.add(f);
    const b=new THREE.Mesh(bar,railMat); b.position.set(0,1.1, d/2); g.add(b);
    const l=new THREE.Mesh(barZ,railMat); l.position.set(-w/2,1.1,0); g.add(l);
    const r=new THREE.Mesh(barZ,railMat); r.position.set( w/2,1.1,0); g.add(r);
    g.position.set(x,y,z); return g;
  }
  // CONTROL BOOTH — a raised high-rise deck at the BACK, overlooking the whole warehouse.
  const boothY=HALL.h-4;                              // deck height (up near the roof, overlooks the hall)
  const boothZ=-HALL.d/2+5;
  const boothDeck=new THREE.Mesh(new THREE.BoxGeometry(18,0.8,10), deckMat); boothDeck.position.set(0,boothY,boothZ); grp.add(boothDeck);
  const boothCol=new THREE.Mesh(new THREE.CylinderGeometry(1.4,1.8,boothY,10), wallMat); boothCol.position.set(0,boothY/2,boothZ); grp.add(boothCol);
  const boothGlass=new THREE.Mesh(new THREE.BoxGeometry(16,5,0.3), glassMat); boothGlass.position.set(0,boothY+2.8,boothZ+5); grp.add(boothGlass);
  grp.add(_railBox(18,10,boothY+0.4,0,boothZ));
  // a "console" strip on the booth deck (emissive → reads as a lighting/DJ desk)
  const console_=new THREE.Mesh(new THREE.BoxGeometry(12,0.7,2.2), new THREE.MeshStandardMaterial({ color:0x1a1030, emissive:0xff3ea5, emissiveIntensity:0.5, metalness:0.6, roughness:0.4 })); console_.position.set(0,boothY+0.85,boothZ-2.6); grp.add(console_);
  // WINDING STAIRS on BOTH sides — a helical run of steps up to the booth deck.
  function _windingStair(side){                       // side = -1 (left) | +1 (right)
    const g=new THREE.Group();
    const steps=16, baseX=side*(HALL.w/2-6), baseZ=-HALL.d/2+8, radius=4.2;
    for(let i=0;i<steps;i++){
      const t=i/steps, a=side*t*Math.PI*1.6;          // spiral sweep
      const st=new THREE.Mesh(new THREE.BoxGeometry(4,0.4,2.2), deckMat);
      st.position.set(baseX+Math.sin(a)*radius*side, (boothY)*t+0.6, baseZ+radius-Math.cos(a)*radius);
      st.rotation.y=a; g.add(st);
    }
    // a glowing helical rail line following the steps
    const railPts=[];
    for(let i=0;i<=steps;i++){ const t=i/steps, a=side*t*Math.PI*1.6; railPts.push(new THREE.Vector3(baseX+Math.sin(a)*radius*side, boothY*t+1.6, baseZ+radius-Math.cos(a)*radius)); }
    const railLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints(railPts), new THREE.LineBasicMaterial({ color:ACCENT, toneMapped:false }));
    g.add(railLine);
    return g;
  }
  grp.add(_windingStair(-1)); grp.add(_windingStair(1));
  // VIP SECTIONS — one raised lounge platform on EACH side, railed, overlooking the floor.
  [-1,1].forEach(function(s){
    const vy=6, vx=s*(HALL.w/2-6), vz=HALL.d*0.10;
    const vipDeck=new THREE.Mesh(new THREE.BoxGeometry(12,0.7,14), deckMat); vipDeck.position.set(vx,vy,vz); grp.add(vipDeck);
    const vipCol=new THREE.Mesh(new THREE.CylinderGeometry(1,1.3,vy,8), wallMat); vipCol.position.set(vx,vy/2,vz); grp.add(vipCol);
    grp.add(_railBox(12,14,vy+0.35,vx,vz));
    // "VIP" glow strip on the balcony edge
    const vipStrip=new THREE.Mesh(new THREE.BoxGeometry(12,0.2,0.4), new THREE.MeshBasicMaterial({ color:0xffcf4a, toneMapped:false })); vipStrip.position.set(vx,vy+0.4,vz-7); grp.add(vipStrip);
  });
  // SKY BOOTH — opposite the control booth (FRONT, up in the sky), a floating perch above the entrance.
  const skyY=HALL.h+8, skyZ=HALL.d/2-2;
  const skyDeck=new THREE.Mesh(new THREE.BoxGeometry(12,0.7,8), deckMat); skyDeck.position.set(0,skyY,skyZ); grp.add(skyDeck);
  const skyGlass=new THREE.Mesh(new THREE.BoxGeometry(11,4,0.3), glassMat); skyGlass.position.set(0,skyY+2.2,skyZ-4); grp.add(skyGlass);
  grp.add(_railBox(12,8,skyY+0.35,0,skyZ));
  // a slim mast tying the sky booth visually to the roof ridge
  const skyMast=new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.3,skyY-HALL.h,6), railMat); skyMast.position.set(0,(skyY+HALL.h)/2,skyZ); grp.add(skyMast);

  // ── NEON VISUALIZER CEILING — a grid of emissive panels that pulse & shift hue (cheap, no lights).
  //    Colors are driven per-frame in update(); vertex/emissive glow only → POTATO-safe.
  const vizPanels=[]; const VCOLS=6, VROWS=3;
  const vizGeo=new THREE.PlaneGeometry(HALL.w/VCOLS*0.86, HALL.d/VROWS*0.86);
  for(let r=0;r<VROWS;r++) for(let c=0;c<VCOLS;c++){
    const pm=new THREE.MeshBasicMaterial({ color:0x2a1550, transparent:true, opacity:0.55, side:THREE.DoubleSide, toneMapped:false });
    const p=new THREE.Mesh(vizGeo, pm);
    p.rotation.x=Math.PI/2;
    p.position.set(-HALL.w/2+(HALL.w/VCOLS)*(c+0.5), HALL.h-0.6, -HALL.d/2+(HALL.d/VROWS)*(r+0.5));
    grp.add(p); vizPanels.push(p);
  }
  // RAFTERS — clean beams framing the ceiling; leave open mounting spots for future NFTs / art.
  // TODO: NFT/art in rafters — mount textured planes on these beams (rafterMounts[] hold the anchor points).
  const rafterMounts=[]; const beamMat=new THREE.MeshStandardMaterial({ color:0x0a0f1a, emissive:ACCENT, emissiveIntensity:0.08, metalness:0.5, roughness:0.7 });
  for(let i=1;i<=4;i++){
    const bz=-HALL.d/2+(HALL.d/5)*i;
    const beam=new THREE.Mesh(new THREE.BoxGeometry(HALL.w,0.6,0.8), beamMat); beam.position.set(0,HALL.h-1.4,bz); grp.add(beam);
    // two empty art anchors per rafter (spots reserved for NFTs)
    [-HALL.w*0.22, HALL.w*0.22].forEach(function(ax){
      const anchor=new THREE.Object3D(); anchor.position.set(ax,HALL.h-2.2,bz); grp.add(anchor); rafterMounts.push(anchor);
    });
  }
  window._portalPlaceRafters=rafterMounts;   // exposed so future NFT art can be mounted here

  // ── HTML label (mode-aware) ──
  const el=document.createElement('div'); el.className='lbl'; labelLayer.appendChild(el);
  let venueMode=false;
  function renderLabel(){
    el.innerHTML='<div class="nm" style="color:#b58cff;text-shadow:0 0 12px #8b5cf6">PORTAL PLACE</div>'+
      '<div class="sk">'+(venueMode?'✦ DANCE FLOOR / VENUE MODE ✦':'warehouse of open portals · apply to claim one')+'</div>'+
      '<div class="tag">press J → APPLY · toggle mode below</div>';
  }
  renderLabel();

  // ── AGENTIC MODE TOGGLE (on-screen button) — Warehouse ⇄ Dance Floor / Venue ──
  const toggleBtn=document.createElement('button');
  toggleBtn.id='portalPlaceMode';
  toggleBtn.style.cssText='position:fixed;bottom:64px;right:16px;z-index:56;display:none;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;background:rgba(20,10,36,.9);border:1px solid #8b5cf6;color:#c9adff;padding:9px 15px;border-radius:8px;cursor:pointer;box-shadow:0 0 22px rgba(139,92,246,.3)';
  document.body.appendChild(toggleBtn);
  function reflectToggle(){ toggleBtn.textContent = venueMode ? 'Warehouse mode' : 'Dance Floor / Venue'; }
  function setVenue(on){
    venueMode=on;
    danceGroup.visible=on;
    if(on){ ensureVenueLights(); }
    if(venueLights) venueLights.forEach(function(l){ l.intensity = on?2.2:0; });
    // ambiance: floor + empty rings glow hotter in venue mode
    floorMat.emissive.setHex(on?0x3a1060:0x120a24); floorMat.emissiveIntensity=on?0.5:0.25;
    emptyPortals.forEach(function(p){ p.ring.material.color.setHex(on?0xff3ea5:0x3a2a5a); });
    reflectToggle(); renderLabel();
  }
  toggleBtn.onclick=function(){ setVenue(!venueMode); };
  reflectToggle();

  // ── LIGHT-SHOW button — kicks the neon visualizer + venue lights into a hot animated show ──
  let lightShow=false;
  const lsBtn=document.createElement('button');
  lsBtn.id='portalPlaceLightShow';
  lsBtn.style.cssText='position:fixed;bottom:104px;right:16px;z-index:56;display:none;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;background:rgba(20,10,36,.9);border:1px solid #ff3ea5;color:#ffb0dd;padding:9px 15px;border-radius:8px;cursor:pointer;box-shadow:0 0 22px rgba(255,62,165,.3)';
  document.body.appendChild(lsBtn);
  function reflectLS(){ lsBtn.textContent = lightShow ? 'Light Show: ON' : 'Light Show'; lsBtn.style.borderColor=lightShow?'#ffcf4a':'#ff3ea5'; }
  lsBtn.onclick=function(){ lightShow=!lightShow; ensureVenueLights(); if(venueLights) venueLights.forEach(function(l){ l.intensity=lightShow?3.0:(venueMode?2.2:0); }); reflectLS(); };
  reflectLS();

  // ── APPLY-FOR-A-PORTAL modal (press J near the kiosk, or the toggle is always the entry) ──
  const applyOv=document.createElement('div');
  applyOv.style.cssText='position:fixed;inset:0;z-index:100001;display:none;align-items:center;justify-content:center;background:rgba(4,3,12,.82);backdrop-filter:blur(5px);font-family:monospace';
  applyOv.innerHTML='<div style="width:min(520px,92vw);background:linear-gradient(180deg,#140a24,#0a0714);border:1px solid #8b5cf6;border-radius:16px;box-shadow:0 0 60px rgba(139,92,246,.35);padding:26px 28px;color:#e7ddff">'+
    '<div style="display:flex;align-items:center;gap:12px;border-bottom:1px solid rgba(139,92,246,.3);padding-bottom:14px;margin-bottom:16px">'+
      '<div style="font-size:13px;letter-spacing:2px">PORTAL</div>'+
      '<div><div style="font-size:18px;font-weight:800;letter-spacing:2px;color:#c9adff">APPLY FOR A PORTAL</div>'+
      '<div style="font-size:11px;color:#9a86c8">Portal Place · a warehouse of open portals kept by NEXUS</div></div>'+
      '<div style="margin-left:auto;font-size:20px;color:#9a86c8;cursor:pointer" id="ppApplyX">✕</div>'+
    '</div>'+
    '<div style="font-size:13px;line-height:1.7;color:#d6c9f5">To claim one of the empty portals in this hall and link YOUR world, reach out to the SHADDAI team:</div>'+
    '<div style="display:flex;flex-direction:column;gap:10px;margin:18px 0 6px">'+
      '<a href="https://x.com/SHADDAIAI" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:12px;text-decoration:none;background:rgba(139,92,246,.1);border:1px solid rgba(139,92,246,.5);border-radius:10px;padding:12px 16px;color:#fff">'+
        '<span style="font-size:20px">𝕏</span><div><div style="font-weight:800;letter-spacing:1px">X · @SHADDAIAI</div><div style="font-size:11px;color:#a99cd0">x.com/SHADDAIAI</div></div><span style="margin-left:auto;color:#8b5cf6">▶</span></a>'+
      '<a href="https://t.me/ShaddaiCircle" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:12px;text-decoration:none;background:rgba(39,180,246,.1);border:1px solid rgba(39,180,246,.5);border-radius:10px;padding:12px 16px;color:#fff">'+
        '<span data-shd-icon="send"></span><div><div style="font-weight:800;letter-spacing:1px">Telegram · ShaddaiCircle</div><div style="font-size:11px;color:#8fd0f5">t.me/ShaddaiCircle</div></div><span style="margin-left:auto;color:#27b4f6">▶</span></a>'+
    '</div>'+
    '<div style="font-size:11px;color:#9a86c8;margin-top:14px">Approved portals are placed in the NEXUS arch-ring and here in Portal Place.</div>'+
  '</div>';
  document.body.appendChild(applyOv);
  function openApply(){ applyOv.style.display='flex'; try{ if(document.exitPointerLock) document.exitPointerLock(); }catch(_){} }
  function closeApply(){ applyOv.style.display='none'; }
  applyOv.querySelector('#ppApplyX').onclick=closeApply;
  applyOv.addEventListener('click',function(e){ if(e.target===applyOv) closeApply(); });
  window.openPortalApply=openApply;
  addEventListener('keydown',function(e){
    if(e.key==='Escape' && applyOv.style.display==='flex'){ closeApply(); return; }
    if((e.code==='KeyJ') && !e.repeat && !/input|textarea|select/i.test((document.activeElement||{}).tagName||'')) openApply();
  });

  // ── proximity: reveal the mode toggle + label near the hall; animate dance floor in venue mode ──
  const _pc=new THREE.Vector3();
  window._portalPlace={ update:function(t, dt){
    const px=(window._playerPos&&window._playerPos.x)||0, pz=(window._playerPos&&window._playerPos.z)||0;
    const dist=Math.hypot(px-bx, pz-bz);
    const near = dist<70;
    toggleBtn.style.display = near ? 'block' : 'none';
    lsBtn.style.display = near ? 'block' : 'none';
    // label projection
    _pc.set(bx, HALL.h+6, bz); _pc.project(camera);
    if(_pc.z>1||_pc.z<-1){ el.style.opacity='0'; }
    else { el.style.transform='translate(-50%,-100%) translate3d('+((_pc.x*0.5+0.5)*innerWidth)+'px,'+((-_pc.y*0.5+0.5)*innerHeight)+'px,0)';
      el.style.opacity = dist<220 ? String(Math.max(0.2,1-dist/260)) : '0'; }
    // spin empty portals gently
    for(let i=0;i<emptyPortals.length;i++){ emptyPortals[i].ring.rotation.z += dt*0.4; }
    // NEON VISUALIZER CEILING — always breathing; hue-shifts + brightens with venue / light-show.
    if(vizPanels.length){
      const hot = lightShow || venueMode, spd = lightShow?3.4:(venueMode?2.0:0.7);
      for(let i=0;i<vizPanels.length;i++){
        const ph=i*0.55, hue=((t*(lightShow?0.14:0.05)+i*0.045)%1);
        vizPanels[i].material.color.setHSL(hue, 0.85, hot?0.58:0.42);
        vizPanels[i].material.opacity = 0.35 + (hot?0.5:0.25)*Math.abs(Math.sin(t*spd+ph));
      }
    }
    // venue mode: pulse the dance tiles + swing the lights
    if(venueMode){
      for(let i=0;i<danceTiles.length;i++){ danceTiles[i].material.opacity = 0.25+0.5*Math.abs(Math.sin(t*2.5+i*0.9)); }
    }
    if(venueLights && (venueMode||lightShow)){
      const sw = lightShow?16:10;
      venueLights[0].position.x=-HALL.w*0.25+Math.sin(t*(lightShow?2.6:1.6))*sw;
      venueLights[1].position.x= HALL.w*0.25+Math.cos(t*(lightShow?2.2:1.4))*sw;
      if(lightShow){ venueLights[0].color.setHSL((t*0.2)%1,0.9,0.55); venueLights[1].color.setHSL((t*0.2+0.5)%1,0.9,0.55); }
    }
  }};
})();

// ── visitor agents (F4): inbound federated agents render as orange diamonds ──
const visitors = []; // { mesh, el, name }
function refreshVisitors(){
  fetch('/api/grid/visitors').then(r=>r.ok?r.json():null).then(d=>{
    const list = (d&&d.visitors)||[];
    // remove diamonds for visitors that have left
    for(let i=visitors.length-1;i>=0;i--){
      if(!list.find(v=>v.id===visitors[i].id)){ scene.remove(visitors[i].mesh); if(visitors[i].el) visitors[i].el.remove(); visitors.splice(i,1); }
    }
    list.forEach((v,i)=>{
      if(visitors.find(x=>x.id===v.id)) return; // already shown
      const ang=(i/Math.max(list.length,6))*Math.PI*2, R=30;
      const x=Math.cos(ang)*R, z=Math.sin(ang)*R;
      const mesh=new THREE.Mesh(new THREE.OctahedronGeometry(1.4,0), new THREE.MeshStandardMaterial({color:0xff7a18,emissive:0xff7a18,emissiveIntensity:0.9,metalness:0.6,roughness:0.3,toneMapped:false}));
      mesh.position.set(x,3.2,z); scene.add(mesh);
      const halo=new THREE.Mesh(new THREE.RingGeometry(2.0,2.3,32), new THREE.MeshBasicMaterial({color:0xff7a18,transparent:true,opacity:0.4,side:THREE.DoubleSide,toneMapped:false}));
      halo.rotation.x=Math.PI/2; halo.position.set(x,0.06,z); scene.add(halo);
      const el=document.createElement('div'); el.className='lbl';
      el.innerHTML='<div class="nm" style="color:#ff7a18;text-shadow:0 0 12px #ff7a18">◈ '+v.name+'</div><div class="sk">visitor · '+(v.skill||'a2a')+' → '+(v.agent||'SHADDAI')+'</div><div class="tag">FEDERATED AGENT</div>';
      labelLayer.appendChild(el);
      visitors.push({ id:v.id, name:v.name, mesh, halo, el, x, z, spin:Math.random()*6.28 });
    });
  }).catch(()=>{});
}
// DISABLED 2026-10-03: visitor entities causing lag. Re-enable when Grok bots + real characters are ready.
// refreshVisitors(); setInterval(refreshVisitors, 20000);

// ── 3D MARKETS — live holographic candlestick chart (ZEROX's trading floor) ──
// Chart lives at ZEROX's "The Markets" sector so the holo candlesticks sit at the exchange building.
const _zx = (window.WORLD_LAYOUT && window.WORLD_LAYOUT.sector && window.WORLD_LAYOUT.sector('ZEROX')) || { pos:[-260,0] };
const MKT = { pos:new THREE.Vector3(_zx.pos[0], 0, _zx.pos[1] + 34), symbol:'btc', group:new THREE.Group(), last:null };
scene.add(MKT.group);
{ // base platform + glow ring
  const plat=new THREE.Mesh(new THREE.CylinderGeometry(23,25,1,56), new THREE.MeshStandardMaterial({color:0x06141f,emissive:0x00e5a0,emissiveIntensity:0.16,metalness:0.7,roughness:0.4}));
  plat.position.set(MKT.pos.x,0.3,MKT.pos.z); MKT.group.add(plat);
  const ringP=new THREE.Mesh(new THREE.TorusGeometry(24,0.28,8,72), new THREE.MeshBasicMaterial({color:0x00e5a0,toneMapped:false}));
  ringP.rotation.x=Math.PI/2; ringP.position.set(MKT.pos.x,0.85,MKT.pos.z); MKT.group.add(ringP);
  // back wall (chart backdrop)
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(46,22), new THREE.MeshBasicMaterial({color:0x00e5a0,transparent:true,opacity:0.05,side:THREE.DoubleSide}));
  wall.position.set(MKT.pos.x,11,MKT.pos.z-1); MKT.group.add(wall);
}
const candleGroup=new THREE.Group(); MKT.group.add(candleGroup);
const mktLabel=document.createElement('div'); mktLabel.className='lbl'; labelLayer.appendChild(mktLabel);
function buildCandles(d){
  while(candleGroup.children.length){ const c=candleGroup.children[0]; candleGroup.remove(c); c.geometry&&c.geometry.dispose&&c.geometry.dispose(); }
  const cs=d.candles||[]; if(!cs.length) return;
  const min=Math.min(...cs.map(c=>c.l)), max=Math.max(...cs.map(c=>c.h)), span=(max-min)||1;
  const W=42, n=cs.length, bw=W/n, H=17, x0=MKT.pos.x-W/2;
  cs.forEach((c,i)=>{
    const up=c.c>=c.o, col=up?0x00e5a0:0xff4d6a;
    const yO=((c.o-min)/span)*H, yC=((c.c-min)/span)*H, yL=((c.l-min)/span)*H, yH=((c.h-min)/span)*H;
    const bodyH=Math.max(0.18,Math.abs(yC-yO)), x=x0+i*bw+bw/2;
    const body=new THREE.Mesh(new THREE.BoxGeometry(bw*0.62,bodyH,bw*0.62), new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:0.65,metalness:0.3,roughness:0.4,toneMapped:false}));
    body.position.set(x,1.4+Math.min(yO,yC)+bodyH/2,MKT.pos.z); candleGroup.add(body);
    const wick=new THREE.Mesh(new THREE.BoxGeometry(bw*0.12,Math.max(0.1,yH-yL),bw*0.12), new THREE.MeshBasicMaterial({color:col,toneMapped:false}));
    wick.position.set(x,1.4+(yL+yH)/2,MKT.pos.z); candleGroup.add(wick);
  });
}
// WAVE4 C-7 (FPS RESEARCH #2): pooled candle chart. buildCandles above disposes + recreates ~2 meshes per
// candle on every 60 s refresh — a periodic geometry/GC hitch. This pool creates each body/wick pair ONCE
// (one shared unit-box geometry; four shared materials — the chart only ever uses the up/down colours) and
// rewrites scale/position/material in place per refresh; pairs beyond the current candle count are hidden,
// never disposed. Output is identical: same box dimensions (unit box scaled), same positions, same material
// parameters. ?candlepool=0 = the original rebuild path above.
const _CANDLE_POOL_ON = !/[?&]candlepool=0\b/.test(location.search);
const _candleGeo = new THREE.BoxGeometry(1, 1, 1);
const _candleBodyMatUp = new THREE.MeshStandardMaterial({color:0x00e5a0,emissive:0x00e5a0,emissiveIntensity:0.65,metalness:0.3,roughness:0.4,toneMapped:false});
const _candleBodyMatDn = new THREE.MeshStandardMaterial({color:0xff4d6a,emissive:0xff4d6a,emissiveIntensity:0.65,metalness:0.3,roughness:0.4,toneMapped:false});
const _candleWickMatUp = new THREE.MeshBasicMaterial({color:0x00e5a0,toneMapped:false});
const _candleWickMatDn = new THREE.MeshBasicMaterial({color:0xff4d6a,toneMapped:false});
const _candlePool = [];
function _candlePair(i){
  let p = _candlePool[i];
  if(!p){
    const body = new THREE.Mesh(_candleGeo, _candleBodyMatUp), wick = new THREE.Mesh(_candleGeo, _candleWickMatUp);
    candleGroup.add(body); candleGroup.add(wick);
    p = _candlePool[i] = { body: body, wick: wick };
  }
  return p;
}
function buildCandlesPooled(d){
  const cs=d.candles||[];
  if(!cs.length){ for(let i=0;i<_candlePool.length;i++){ _candlePool[i].body.visible=false; _candlePool[i].wick.visible=false; } return; }
  const min=Math.min(...cs.map(c=>c.l)), max=Math.max(...cs.map(c=>c.h)), span=(max-min)||1;
  const W=42, n=cs.length, bw=W/n, H=17, x0=MKT.pos.x-W/2;
  cs.forEach((c,i)=>{
    const up=c.c>=c.o;
    const yO=((c.o-min)/span)*H, yC=((c.c-min)/span)*H, yL=((c.l-min)/span)*H, yH=((c.h-min)/span)*H;
    const bodyH=Math.max(0.18,Math.abs(yC-yO)), x=x0+i*bw+bw/2;
    const p=_candlePair(i);
    p.body.material = up ? _candleBodyMatUp : _candleBodyMatDn;
    p.body.scale.set(bw*0.62, bodyH, bw*0.62);
    p.body.position.set(x, 1.4+Math.min(yO,yC)+bodyH/2, MKT.pos.z);
    p.body.visible = true;
    p.wick.material = up ? _candleWickMatUp : _candleWickMatDn;
    p.wick.scale.set(bw*0.12, Math.max(0.1,yH-yL), bw*0.12);
    p.wick.position.set(x, 1.4+(yL+yH)/2, MKT.pos.z);
    p.wick.visible = true;
  });
  for(let i=cs.length;i<_candlePool.length;i++){ _candlePool[i].body.visible=false; _candlePool[i].wick.visible=false; }
}
function refreshMarket(){
  fetch('/api/markets/ohlc?symbol='+MKT.symbol).then(r=>r.ok?r.json():null).then(d=>{ if(!d||!d.ok) return; MKT.last=d; (_CANDLE_POOL_ON ? buildCandlesPooled : buildCandles)(d);
    const up=(d.change24h||0)>=0;
    mktLabel.innerHTML='<div class="nm" style="color:#00e5a0;font-size:15px;text-shadow:0 0 12px #00e5a0">'+d.symbol+' · MARKETS</div>'+
      '<div class="sk" style="font-size:13px;color:'+(up?'#00e5a0':'#ff4d6a')+'">$'+Number(d.price).toLocaleString()+'  '+(up?'▲':'▼')+' '+Math.abs(d.change24h)+'%</div>'+
      '<div class="tag" style="opacity:1">press 1·2·3 → BTC · ETH · SOL</div>';
  }).catch(()=>{});
}
refreshMarket(); setInterval(refreshMarket, 60000);
addEventListener('keydown',e=>{ if(e.code==='Digit1'){MKT.symbol='btc';refreshMarket();} else if(e.code==='Digit2'){MKT.symbol='eth';refreshMarket();} else if(e.code==='Digit3'){MKT.symbol='sol';refreshMarket();} });

// ── NEWS kiosk — live crypto headlines (ORACLE / ZEROX) ──
const NEWS = { pos:new THREE.Vector3(-54,0,-74), items:[], idx:0 };
// NOTE (2026-07-19 billboard fix): the physical news board+pole 3D meshes were REMOVED.
// They were a large dark/untextured BoxGeometry plate (color 0x140c06) on a pole with an
// orange emissive frame — an EMPTY billboard in the open (owner: "empty black billboard on a
// pole"). The board never carried any content: the live headlines render entirely through the
// floating HTML `newsLabel` overlay (positioned at NEWS.pos below) + the full-screen N-feed panel.
// So the mesh was pure visual clutter. Data pipeline (fetch/render/label) is left fully intact.
const newsLabel=document.createElement('div'); newsLabel.className='lbl'; labelLayer.appendChild(newsLabel);
function renderNewsLabel(){ const it=NEWS.items[NEWS.idx%Math.max(1,NEWS.items.length)]; if(!it){ return; }
  newsLabel.innerHTML='<div class="nm" style="color:#ff7a18;font-size:14px;text-shadow:0 0 12px #ff7a18">SHADDAI NEWS</div>'+
    '<div class="sk" style="font-size:11px;max-width:360px;white-space:normal;line-height:1.4">'+it.title+'</div>'+
    '<div class="tag" style="opacity:1">press N for the full feed</div>'; }
function refreshNews(){ fetch('/api/news/crypto').then(r=>r.json()).then(d=>{ if(!d||!d.ok) return; NEWS.items=d.news||[]; window._newsData=NEWS.items; renderNewsLabel(); }).catch(()=>{}); }
refreshNews(); setInterval(refreshNews, 300000);
setInterval(()=>{ if(NEWS.items.length){ NEWS.idx++; renderNewsLabel(); } }, 6000);

// ══════════════════════════════════════════════════════════════════════════════════════════
// ARCADE KIOSK (2026-07-09) — walk-up cabinet by the NEXUS Hub (the ARCADE-themed building) that
// LAUNCHES THE CURRENT GAMES in the in-world overlay via window.openGame(). This is the reliable,
// always-present entry point to the updated games (the /api/grid/portals ring is data-driven and
// may be empty). Buttons point at the REAL, current game files (/games/*.html) + the arcade hub.
// Cheap: a few boxed meshes + one canvas screen texture. Proximity + EXPAND handled in DOM.
// ══════════════════════════════════════════════════════════════════════════════════════════
(function(){
  const L = window.WORLD_LAYOUT;
  const NX = (L && L.sector && L.sector('NEXUS') && L.sector('NEXUS').pos) || [-130,225];
  // sit the cabinet just in front of the NEXUS hub, offset toward world-centre so it faces the plaza
  const dirx=-NX[0], dirz=-NX[1], dl=Math.hypot(dirx,dirz)||1;
  const KX=NX[0]+dirx/dl*30, KZ=NX[1]+dirz/dl*30;
  const NEON=0x34e5b0, faceY=Math.atan2(dirx,dirz);
  const kiosk=new THREE.Group(); kiosk.position.set(KX,0,KZ); kiosk.rotation.y=faceY; scene.add(kiosk);

  const bodyMat=new THREE.MeshStandardMaterial({ color:0x0a1622, emissive:NEON, emissiveIntensity:0.22, metalness:0.55, roughness:0.45 });
  const trimMat=new THREE.MeshBasicMaterial({ color:NEON, toneMapped:false });
  // cabinet body (a proper arcade cab: base + angled control deck + tall screen head)
  const base=new THREE.Mesh(new THREE.BoxGeometry(6,7,3.4), bodyMat); base.position.y=3.5; kiosk.add(base);
  const head=new THREE.Mesh(new THREE.BoxGeometry(6.4,4.2,2.4), bodyMat); head.position.set(0,8.6,-0.4); head.rotation.x=-0.12; kiosk.add(head);
  const deck=new THREE.Mesh(new THREE.BoxGeometry(6,0.5,2.6), bodyMat); deck.position.set(0,5.4,1.3); deck.rotation.x=0.5; kiosk.add(deck);
  // neon edge trim on the head + a marquee bar
  const marquee=new THREE.Mesh(new THREE.BoxGeometry(6.8,0.9,2.6), trimMat); marquee.position.set(0,10.9,-0.3); kiosk.add(marquee);
  [[-3.1,8.6],[3.1,8.6]].forEach(([px,py])=>{ const r=new THREE.Mesh(new THREE.BoxGeometry(0.22,4.2,0.22), trimMat); r.position.set(px,py,0.9); kiosk.add(r); });
  // glowing screen (canvas texture)
  const sc=document.createElement('canvas'); sc.width=512; sc.height=384; const sg=sc.getContext('2d');
  function drawScreen(){
    sg.fillStyle='#04121c'; sg.fillRect(0,0,512,384);
    sg.strokeStyle='rgba(52,229,176,0.55)'; sg.lineWidth=6; sg.strokeRect(8,8,496,368);
    sg.textAlign='center'; sg.shadowColor='#34e5b0'; sg.shadowBlur=22;
    sg.fillStyle='#7dffd9'; sg.font='700 60px Orbitron, sans-serif'; sg.fillText('◈ ARCADE', 256, 92);
    sg.shadowBlur=8; sg.fillStyle='#bff7e6'; sg.font='700 40px Orbitron, sans-serif';
    sg.fillText('FOOTBALL · HOOPS · DODGE', 256, 176);
    sg.fillStyle='#9fe8d4'; sg.font='400 26px monospace';
    sg.fillText('GRID GRIDIRON · NEON HOOPS', 256, 236);
    sg.fillText('DODGEBALL · SIGIL STORM', 256, 272);
    sg.shadowBlur=14; sg.fillStyle='#ffe27a'; sg.font='700 30px monospace';
    sg.fillText('▶ PRESS E TO PLAY', 256, 336);
  }
  drawScreen();
  const scTex=new THREE.CanvasTexture(sc); scTex.colorSpace=THREE.SRGBColorSpace; scTex.anisotropy=4;
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(5.4,4.0),
    new THREE.MeshBasicMaterial({ map:scTex, toneMapped:false }));
  screen.position.set(0,8.6,0.85); screen.rotation.x=-0.12; kiosk.add(screen);
  // soft neon fill so the cab reads at night
  const kLight=new THREE.PointLight(NEON, 1.2, 40, 2.0); kLight.position.set(0,9,3); kiosk.add(kLight);

  // floating overhead label (same .lbl system as portals/kiosks)
  const el=document.createElement('div'); el.className='lbl';
  el.innerHTML='<div class="nm" style="color:#34e5b0;text-shadow:0 0 12px #34e5b0">SHADDAI ARCADE</div>'+
    '<div class="sk">the updated games · free play</div>'+
    '<div class="tag">▶ PRESS E TO PLAY</div>';
  labelLayer.appendChild(el);

  // ── DOM launch panel (the EXPAND / readable menu) ─────────────────────────────
  // Small by default (compact card); EXPAND grows it to a large readable game grid.
  const GAMES=[
    { id:'football',   name:'GRID GRIDIRON', url:'/games/football.html',   icon:'◆', note:'just finished · playable' },
    { id:'basketball', name:'NEON HOOPS',    url:'/games/basketball.html', icon:'◎', note:'3D hoops' },
    { id:'dodgeball',  name:'GRID DODGEBALL',url:'/games/dodgeball.html',  icon:'✺', note:'dodge & throw' },
    { id:'sigilstorm', name:'SIGIL STORM',   url:'/games/sigil-storm.html',icon:'✦', note:'roguelite' },
    { id:'xt',         name:'XT ADVENTURE',  url:'/games/xt-adventure.html',icon:'▲', note:'action' },
  ];
  const panel=document.createElement('div');
  panel.id='arcadeKioskPanel';
  panel.style.cssText='position:fixed;z-index:64;left:50%;top:50%;transform:translate(-50%,-50%);'+
    'width:min(420px,92vw);max-height:82vh;overflow:auto;display:none;font-family:monospace;'+
    'background:linear-gradient(180deg,#08131e,#050a12);border:1px solid #34e5b0;border-radius:16px;'+
    'box-shadow:0 0 46px rgba(52,229,176,.28);padding:18px 18px 16px;color:#dff7ee';
  function rowHtml(g,big){
    return '<button data-url="'+g.url+'" data-name="'+g.name+'" class="akGame" style="'+
      'display:flex;align-items:center;gap:12px;width:100%;text-align:left;cursor:pointer;'+
      'margin:6px 0;padding:'+(big?'14px 16px':'10px 12px')+';border-radius:12px;'+
      'background:rgba(52,229,176,.07);border:1px solid rgba(52,229,176,.35);color:#eafff8;'+
      'font-family:monospace;font-size:'+(big?'16px':'14px')+'">'+
      '<span style="font-size:'+(big?'30px':'22px')+'">'+g.icon+'</span>'+
      '<span><b style="color:#7dffd9">'+g.name+'</b><br><span style="opacity:.6;font-size:11px">'+g.note+'</span></span></button>';
  }
  function render(big){
    panel.style.width = big ? 'min(680px,94vw)' : 'min(420px,92vw)';
    panel.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(52,229,176,.3);padding-bottom:10px;margin-bottom:10px">'+
        '<div style="font-size:'+(big?'22px':'18px')+';color:#7dffd9;letter-spacing:2px">SHADDAI ARCADE</div>'+
        '<div>'+
          '<button id="akExpand" style="background:rgba(52,229,176,.12);border:1px solid #34e5b0;color:#7dffd9;border-radius:8px;padding:6px 12px;cursor:pointer;font-family:monospace">'+(big?'▣ SHRINK':'⤢ EXPAND')+'</button> '+
          '<button id="akClose" style="background:rgba(255,90,110,.12);border:1px solid #ff5a6e;color:#ffb3bd;border-radius:8px;padding:6px 12px;cursor:pointer;font-family:monospace">✕</button>'+
        '</div>'+
      '</div>'+
      (big?'<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">':'<div>')+
      GAMES.map(g=>rowHtml(g,big)).join('')+
      '</div>'+
      '<button id="akFull" style="width:100%;margin-top:12px;padding:12px;border-radius:12px;cursor:pointer;'+
        'background:linear-gradient(90deg,#0e3a30,#0a2a3a);border:1px solid #34e5b0;color:#bff7e6;font-family:monospace;font-size:14px">'+
        '▶ OPEN FULL ARCADE HUB</button>';
    // wire buttons
    panel.querySelectorAll('.akGame').forEach(b=>b.addEventListener('click',()=>{
      const u=b.getAttribute('data-url'), n=b.getAttribute('data-name');
      hide(); if(window.openGame) window.openGame(u,n); else window.location.href=u;
    }));
    const exp=panel.querySelector('#akExpand'); if(exp) exp.addEventListener('click',()=>render(!big));
    const cl=panel.querySelector('#akClose'); if(cl) cl.addEventListener('click',hide);
    const full=panel.querySelector('#akFull'); if(full) full.addEventListener('click',()=>{
      hide(); if(window.openGame) window.openGame('/arcade.html','SHADDAI ARCADE'); else window.location.href='/arcade.html';
    });
  }
  function show(){ render(false); panel.style.display='block'; if(document.exitPointerLock) document.exitPointerLock(); }
  function hide(){ panel.style.display='none'; }
  document.body.appendChild(panel);

  // proximity: expose an update() the animate loop calls; also a global open() for menus.
  let _near=false; const _kv=new THREE.Vector3();
  window._arcadeKiosk = {
    update:function(playerPos,camera,tmp){
      const dx=playerPos.x-KX, dz=playerPos.z-KZ; const d2=dx*dx+dz*dz;
      _near = d2 < 18*18;
      // project label
      tmp.set(KX,13,KZ); tmp.project(camera);
      if(tmp.z>1||tmp.z<-1){ el.style.opacity='0'; }
      else { el.style.transform='translate(-50%,-100%) translate3d('+((tmp.x*0.5+0.5)*innerWidth)+'px,'+((-tmp.y*0.5+0.5)*innerHeight)+'px,0)';
        const dist=Math.sqrt(d2); el.style.opacity = dist<150 ? String(Math.max(0.2,1-dist/180)) : '0'; }
      el.classList.toggle('near', _near);
      marquee.material.color.setHSL(0.44, 1, 0.55+0.12*Math.sin(performance.now()*0.004));  // marquee shimmer
    },
    isNear:function(){ return _near; },
    open:show
  };
  // E launches the menu when standing at the cabinet (only if not talking to an agent / typing)
  addEventListener('keydown',e=>{
    if(e.code!=='KeyE' || e.repeat) return;
    if(/input|textarea|select/i.test((document.activeElement||{}).tagName||'')) return;
    if(panel.style.display==='block'){ hide(); return; }
    if(_near){ show(); }
  });
})();

// ── THE MARKETPLACE — a walkable 3D marketplace zone (stalls you walk to; [F] to buy) ──
const MARKETPLACE = { pos:new THREE.Vector3(-100,0,100), stalls:[], near:null };   // SOUTH-WEST (−X=west, +Z=south) — matches the UI note "the green ring & arch, south-west". Was (-100,-100) = NW, which rendered "at the top". Floor/ring/arch/stalls all derive from MARKETPLACE.pos so they move together.
{ // zone floor + glow ring + entrance arch
  const floor=new THREE.Mesh(new THREE.CircleGeometry(34,48), new THREE.MeshStandardMaterial({color:0x0a1810,emissive:0x00e5a0,emissiveIntensity:0.09,roughness:0.85}));
  floor.rotation.x=-Math.PI/2; floor.position.set(MARKETPLACE.pos.x,0.05,MARKETPLACE.pos.z); scene.add(floor);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(34,0.3,8,72), new THREE.MeshBasicMaterial({color:0x00e5a0,toneMapped:false})); ring.rotation.x=Math.PI/2; ring.position.set(MARKETPLACE.pos.x,0.35,MARKETPLACE.pos.z); scene.add(ring);
  const aMat=new THREE.MeshBasicMaterial({color:0x00e5a0,toneMapped:false});
  [-11,11].forEach(dx=>{ const post=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.5,15,8),aMat); post.position.set(MARKETPLACE.pos.x+dx,7.5,MARKETPLACE.pos.z+32); scene.add(post); });
  const top=new THREE.Mesh(new THREE.BoxGeometry(23,1.3,1.3),aMat); top.position.set(MARKETPLACE.pos.x,15,MARKETPLACE.pos.z+32); scene.add(top);
}
// stalls arranged in a ring inside the zone — each holds one live listing
for(let i=0;i<8;i++){
  const a=(i/8)*Math.PI*2, sx=MARKETPLACE.pos.x+Math.cos(a)*20, sz=MARKETPLACE.pos.z+Math.sin(a)*20;
  const col=new THREE.Color().setHSL(i/8,0.7,0.55), g=new THREE.Group(); g.position.set(sx,0,sz); g.rotation.y=-a+Math.PI/2;
  const counter=new THREE.Mesh(new THREE.BoxGeometry(4,1.4,2), new THREE.MeshStandardMaterial({color:0x10141f,emissive:col,emissiveIntensity:0.3,metalness:0.5,roughness:0.5})); counter.position.y=0.7; g.add(counter);
  [[-2,-1],[2,-1],[-2,1],[2,1]].forEach(([px,pz])=>{ const p=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.12,4,6), new THREE.MeshBasicMaterial({color:col,toneMapped:false})); p.position.set(px,2,pz); g.add(p); });
  const canopy=new THREE.Mesh(new THREE.BoxGeometry(5,0.2,3.4), new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:0.45,toneMapped:false,side:THREE.DoubleSide})); canopy.position.y=4.2; canopy.rotation.x=0.12; g.add(canopy);
  const disp=new THREE.Mesh(new THREE.IcosahedronGeometry(0.8,0), new THREE.MeshStandardMaterial({color:col,emissive:col,emissiveIntensity:0.6,toneMapped:false})); disp.position.y=2.7; g.add(disp);
  scene.add(g);
  const el=document.createElement('div'); el.className='lbl'; labelLayer.appendChild(el);
  MARKETPLACE.stalls.push({ x:sx, z:sz, disp, el, listing:null });
}
function fetchBazaar(){ fetch('/api/bazaar/list').then(r=>r.json()).then(d=>{ const L=(d&&d.listings)||[]; MARKETPLACE.stalls.forEach((s,i)=>{ s.listing=L[i]||null; }); }).catch(()=>{}); }
fetchBazaar(); setInterval(fetchBazaar, 30000);
window.fetchBazaarNow = fetchBazaar;
function buyNearStall(){ const s=MARKETPLACE.near; if(!s||!s.listing) return;
  fetch('/api/bazaar/buy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:s.listing.id,buyer:(window.SHADDAI_USER||'owner')})}).then(async r=>{ const d=await r.json().catch(()=>({}));
    if(r.status===402){ alert('Not enough SHAD-Credits for '+s.listing.name); return; }
    if(d.ok){ alert('Bought '+d.bought.name+' for '+d.bought.price+' SHAD (fee '+d.payment.fee+')'); if(window._x402refresh)window._x402refresh(); fetchBazaar(); } }); }
addEventListener('keydown',e=>{ if(e.code==='KeyG') buyNearStall(); });  // buy moved F→G (F is now flip/fly in the unified combat scheme)

function enterPortal(p){
  if(p.type==='claimable' || !p.url){ alert(p.name+' — unclaimed portal. Claim it to link your world here.'); return; }
  // games open in an in-world overlay (keeps the bridge alive); other portals navigate.
  if(p.type==='game' || (p.url && p.url.indexOf('/games/')===0)){ if(window.openGame){ window.openGame(p.url, p.name); return; } }
  if(document.exitPointerLock) document.exitPointerLock();
  window.location.href = p.url;
}

// ── controls: pointer lock + WASD ──
const controls = new PointerLockControls(camera, document.body);
// BUG FIX (pointer lock): lock() can throw / reject if the browser rejects the request
// (needs a fresh user gesture, or fires too soon after an exit). Wrap every lock attempt so
// a transient failure never breaks look-controls — the unhandledrejection guard (top of file)
// already silences the async "pointer lock was already requested" rejection. Clicking the
// canvas simply tries again, so a dropped lock always re-engages on the next click.
function _safeLock(){ try{ if(!controls.isLocked) controls.lock(); }catch(e){} }

// ── SMOOTH MOUSE-LOOK ─────────────────────────────────────────────────────────
// PointerLockControls applies raw movementX/Y straight to the camera every mousemove
// (no damping) → jittery, snappy look on high-poll / high-DPI mice. Neutralize its
// instant apply (pointerSpeed 0) and drive the camera ourselves with an exponential
// low-pass filter: mousemove accumulates a TARGET yaw/pitch; _applyLook() eases the
// live orientation toward it each frame. Nothing else writes camera.quaternion while
// locked, so this is the single source of truth for look (1st- AND 3rd-person).
try { controls.pointerSpeed = 0; } catch(e){}
const _look = { yaw:0, pitch:0, tYaw:0, tPitch:0, init:false };
let _LOOK_SENS = 0.0020;       // radians per mouse unit (matches PLC default feel); NAVI Settings changes it (window.__setLookSens)
let _LOOK_INV = 1;
window.__setLookSens = function(mult, invert){ _LOOK_SENS = 0.0020 * (+mult || 1); _LOOK_INV = invert ? -1 : 1; };
const _LOOK_DAMP = 24;         // higher = snappier / closer to raw; lower = floatier
const _LOOK_PLIM = Math.PI/2 - 0.02;   // pitch clamp (just shy of straight up/down)
const _lookEuler = new THREE.Euler(0,0,0,'YXZ');
function _seedLook(){ _lookEuler.setFromQuaternion(camera.quaternion,'YXZ'); _look.yaw=_look.tYaw=_lookEuler.y; _look.pitch=_look.tPitch=_lookEuler.x; _look.init=true; }
controls.addEventListener('lock', _seedLook);
addEventListener('mousemove', function(e){
  if(window._uiMode!=='play' || !controls.isLocked) return;
  if(!_look.init) _seedLook();
  _look.tYaw   -= e.movementX * _LOOK_SENS;
  _look.tPitch -= e.movementY * _LOOK_SENS * _LOOK_INV;
  if(_look.tPitch >  _LOOK_PLIM) _look.tPitch =  _LOOK_PLIM;
  if(_look.tPitch < -_LOOK_PLIM) _look.tPitch = -_LOOK_PLIM;
}, { passive:true });
function _applyLook(dt){
  if((!(controls.isLocked || _touchCtrl.on || _padCtrl.on)) || window._uiMode!=='play' || !_look.init) return;
  const k = 1 - Math.exp(-_LOOK_DAMP * Math.min(dt, 0.05));   // frame-rate independent; cap dt so a stall can't over-rotate
  _look.yaw   += (_look.tYaw   - _look.yaw)   * k;
  _look.pitch += (_look.tPitch - _look.pitch) * k;
  _lookEuler.set(_look.pitch, _look.yaw, 0);
  camera.quaternion.setFromEuler(_lookEuler);
}

const keys = {};
addEventListener('keydown', e=>{ keys[e.code]=true; });
addEventListener('keyup', e=>{ keys[e.code]=false; });

// ── MOBILE TOUCH CONTROLS (virtual joystick + touch-look) ────────────────────
// Only built when the device asks for touch. A floating left-thumb joystick maps to
// the existing WASD `keys` table (forward/strafe), and dragging the right half of the
// screen feeds camera yaw/pitch into the same smoothed `_look` targets the mouse uses.
// Active only in PLAY mode, so it can never fight pointer-lock or an open tool panel.
const _touchCtrl = { on:false, uid:0 };
const _TOUCH_AWARE = (('ontouchstart' in window) || (matchMedia && matchMedia('(pointer:coarse)').matches))
                     || /\?.*(mobile|touch)=1/.test(location.search);
if(_TOUCH_AWARE){
  const _tzMove = document.createElement('div');
  const _tzLook = document.createElement('div');
  const _joy    = document.createElement('div');
  const _jk     = document.createElement('div');
  _tzMove.id='tzMove'; _tzLook.id='tzLook';
  _joy.id='tJoy'; _jk.id='tJoyKnob'; _joy.appendChild(_jk);
  _tzMove.appendChild(_joy);
  document.body.appendChild(_tzMove); document.body.appendChild(_tzLook);
  const _JOY_R = 52, _DEAD = 0.22;
  let _joyId=-1, _joyOx=0, _joyOy=0, _joyX=0, _joyY=0, _lookId=-1, _lx=0, _ly=0;
  function _touchTick(){ return _touchCtrl.on && !(_dialogue&&_dialogue.isOpen()) && !(_radio&&_radio.isOpen&&_radio.isOpen()); }
  function _joyLook(){
    let dx=(_joyX-_joyOx), dy=(_joyY-_joyOy), d=Math.hypot(dx,dy), mag=Math.min(1, d/_JOY_R);
    if(d>_JOY_R){ dx*=_JOY_R/d; dy*=_JOY_R/d; }
    _jk.style.transform='translate('+dx+'px,'+dy+'px)';
    if(mag<_DEAD){ keys['KeyW']=keys['KeyS']=keys['KeyA']=keys['KeyD']=false; keys['ShiftLeft']=false; return; }
    const nx=dx/(mag*_JOY_R), ny=dy/(mag*_JOY_R);           // normalized -1..1
    keys['KeyW']=ny < -_DEAD; keys['KeyS']= ny > _DEAD;     // up = forward
    keys['KeyA']=nx < -_DEAD; keys['KeyD']= nx > _DEAD;
    keys['ShiftLeft']= mag>0.82;                            // deep push = run
  }
  _tzMove.addEventListener('touchstart', function(e){
    e.preventDefault();
    if(window._uiMode!=='play'){ _touchCtrl.on=true; window._uiMode='play'; controls.isLocked=true; _reflectMode(); }   // touch has no pointer-lock: flag it locked so every key/action handler gated on controls.isLocked works
    for(const t of e.changedTouches){
      if(_joyId>=0) continue;
      _joyId=t.identifier; _joyOx=_joyX=t.clientX; _joyOy=_joyY=t.clientY;
      _joy.style.opacity='1';
      const jr=_JOY_R+22;
      _joy.style.left=t.clientX+'px'; _joy.style.top=t.clientY+'px';
      _joy.style.width=(jr*2)+'px'; _joy.style.height=(jr*2)+'px';
      _jk.style.transform='translate(0px,0px)';
    }
  }, {passive:false});
  _tzMove.addEventListener('touchmove', function(e){
    e.preventDefault();
    for(const t of e.changedTouches){
      if(t.identifier===_joyId){ _joyX=t.clientX; _joyY=t.clientY; _joyLook(); }
    }
  }, {passive:false});
  _tzMove.addEventListener('touchend', function(e){
    e.preventDefault();
    for(const t of e.changedTouches){ if(t.identifier===_joyId){ _joyId=-1; _joy.style.opacity='0';
      keys['KeyW']=keys['KeyS']=keys['KeyA']=keys['KeyD']=keys['ShiftLeft']=false; } }
  }, {passive:false});
  _tzLook.addEventListener('touchstart', function(e){
    e.preventDefault();
    if(window._uiMode!=='play'){ _touchCtrl.on=true; window._uiMode='play'; controls.isLocked=true; _reflectMode(); }   // touch has no pointer-lock: flag it locked so every key/action handler gated on controls.isLocked works
    if(!_look.init) _seedLook();
    for(const t of e.changedTouches){ if(_lookId<0){ _lookId=t.identifier; _lx=t.clientX; _ly=t.clientY; } }
  }, {passive:false});
  _tzLook.addEventListener('touchmove', function(e){
    e.preventDefault();
    for(const t of e.changedTouches){
      if(t.identifier!==_lookId) continue;
      const dx=(t.clientX-_lx), dy=(t.clientY-_ly); _lx=t.clientX; _ly=t.clientY;
      if(!_look.init) _seedLook();
      _look.tYaw   -= dx * _LOOK_SENS;
      _look.tPitch -= dy * _LOOK_SENS * _LOOK_INV;
      if(_look.tPitch >  _LOOK_PLIM) _look.tPitch =  _LOOK_PLIM;
      if(_look.tPitch < -_LOOK_PLIM) _look.tPitch = -_LOOK_PLIM;
    }
  }, {passive:false});
  _tzLook.addEventListener('touchend', function(e){
    e.preventDefault();
    for(const t of e.changedTouches){ if(t.identifier===_lookId){ _lookId=-1; } }
  }, {passive:false});
}

// ── GAMEPAD (world-gamepad.js): full controller support. The pad drives the same
// keys/look/attack paths as keyboard+mouse+touch; these seams are its host side.
// Like touch, pad play needs no real pointer-lock: flag locked so every handler
// gated on controls.isLocked works, and feed the right stick into _look targets.
const _padCtrl = { on:false };
window.__padEnterPlay = function(){ _padCtrl.on = true; if(!_look.init) _seedLook(); controls.isLocked = true; window._uiMode = 'play'; _reflectMode(); };
window.__padExitPlay = function(){ _padCtrl.on = false; controls.isLocked = false; window._uiMode = 'cursor'; _reflectMode(); };
if(window.WorldGamepad) window.WorldGamepad.boot({ root: window, document: document,
  isPlayMode: function(){ return window._uiMode === 'play'; },
  onEnterPlay: window.__padEnterPlay, onExitPlay: window.__padExitPlay,
  onLook: function(dx, dy){ if(!_look.init) _seedLook(); _look.tYaw -= dx; _look.tPitch -= dy * _LOOK_INV; if(_look.tPitch > _LOOK_PLIM) _look.tPitch = _LOOK_PLIM; if(_look.tPitch < -_LOOK_PLIM) _look.tPitch = -_LOOK_PLIM; } });

// ── CURSOR ⇄ PLAY (walk) DUAL MODE ───────────────────────────────────────────
// The world used PointerLockControls with an "any click re-locks" handler, so the
// only way to touch a menu/tool-panel was ESC-then-click (the mouse kept getting
// trapped). Now there are two explicit modes:
//   CURSOR (default): pointer NOT locked; a normal usable arrow cursor; every HUD /
//     tool-panel / building UI is directly clickable — canvas clicks do NOT re-lock.
//   PLAY  : pointer-lock move+look (the original FPS controls).
// The toggle button + Tab swap them; ESC always drops to CURSOR (pointer-lock releases,
// our 'unlock' handler flips the flag). We NEVER auto-trap the pointer. window._uiMode
// is the single source of truth; movement/look/combat gate on it (was controls.isLocked).
window._uiMode = 'cursor';                      // 'cursor' | 'play'
function _reflectMode(){
  var mm=document.getElementById('mtMode'), mk=document.getElementById('mtKey');
  var play = window._uiMode==='play';
  if(mm) mm.textContent = play ? 'PLAY' : 'CURSOR';
  if(mk) mk.textContent = play ? 'click / Tab / ESC → cursor' : 'click / Tab → play (walk)';
  document.body.classList.toggle('play-mode', play);
  document.body.classList.toggle('cursor-mode', !play);
  var mt=document.getElementById('modeToggle'); if(mt) mt.style.display='block';   // reveal once the world is live
}
// controls fire lock/unlock → keep _uiMode in perfect sync no matter how it changed
// (button, Tab, ESC, browser gesture rejection). This is what makes ESC never trap.
controls.addEventListener('lock',   function(){ window._uiMode='play';   _reflectMode(); });
controls.addEventListener('unlock', function(){ window._uiMode='cursor'; _reflectMode(); });
// enter PLAY (must be from a user gesture for pointer-lock): grab the mouse.
window.enterPlayMode = function(){ _safeLock(); };
// leave PLAY → CURSOR: release pointer-lock (unlock handler flips the flag).
window.exitPlayMode  = function(){ if(controls.isLocked){ try{ if(document.exitPointerLock) document.exitPointerLock(); }catch(e){} } else { window._uiMode='cursor'; _reflectMode(); } };
window.toggleWorldMode = function(){ if(window._uiMode==='play') window.exitPlayMode(); else window.enterPlayMode(); };
// Tab = swap CURSOR ⇄ PLAY (don't steal Tab while typing in any input/textarea/select).
addEventListener('keydown', function(e){
  if(e.code!=='Tab') return;
  if(/input|textarea|select/i.test((document.activeElement||{}).tagName||'')) return;
  e.preventDefault(); window.toggleWorldMode();
});
_reflectMode();
// TRAIN FAILSAFE (2026-10-11, owner: "the walkable train doesn't work or appear"): the maglev model is attached inside the canon load step, which is skipped if any earlier
// step returned nothing. Poll after playable and attach SHADDAI's own walkable trainset if the ride is still on the capsule placeholders.
(function trainFailsafe(){ let n = 0; const iv = setInterval(function(){ if(++n > 120){ clearInterval(iv); return; }
  const T = window.__worldTransitApi; if(!T || !T._debug || !window.__loadPlayable || !window.buildMaglevTrainV2) return;
  clearInterval(iv);
  try{ if(!T._debug.walkLayout()){ const tv = window.buildMaglevTrainV2({ THREE }); T.setTrainModel(tv, tv.userData.lengthM, 1); console.info('[transit] failsafe attached the walkable maglev'); } }catch(e){ console.warn('[transit] failsafe failed:', e && e.message); }
}, 1000); })();
// AUTO CURSOR (2026-10-11, owner: "we have to press Tab to move the mouse around"): any button panel that opens over the game (mounts I, MODES, tunnel line,
// shops, race select...) frees the cursor by itself and the mouse is re-captured when the last one closes. Tab still works. ?autocursor=0 = off.
(function autoCursor(){ if(/[?&]autocursor=0\b/.test(location.search) || typeof MutationObserver === 'undefined') return;
  const open = new Set(); let released = false;
  const isPanel = function(n){ try{
    if(!n || n.nodeType !== 1 || n.tagName === 'BUTTON' || n.tagName === 'CANVAS' || n.tagName === 'SCRIPT' || n.tagName === 'STYLE') return false;
    const cs = getComputedStyle(n); if(cs.position !== 'fixed' || (parseInt(cs.zIndex, 10) || 0) < 9000) return false;
    return !!n.querySelector('button,[data-a],[data-i],[data-s],[data-r],[data-to],[data-x]'); }catch(_){ return false; } };
  const settle = function(){ setTimeout(function(){ open.forEach(function(n){ if(!n.isConnected) open.delete(n); });
    if(open.size === 0 && released){ released = false; try{ if(window._uiMode !== 'play') window.enterPlayMode(); }catch(_){} } }, 80); };
  new MutationObserver(function(muts){
    for(const m of muts){
      m.addedNodes.forEach(function(n){ if(isPanel(n)){ open.add(n); if(controls.isLocked){ released = true; try{ document.exitPointerLock(); }catch(_){} } } });
      m.removedNodes.forEach(function(n){ if(open.has(n)){ open.delete(n); settle(); } });
    } }).observe(document.body, { childList: true });
})();

const raycaster = new THREE.Raycaster();
const center = new THREE.Vector2(0,0);
// per-frame caches (avoid rebuilding/allocating every frame)
let _animFrame = 0;                 // frame counter for throttled work
let _rayTargets = [], _rayTargetsFrame = -999;   // raycast target list, rebuilt only every few frames
let _monCore = null, _monCoreChecked = false;    // cached monument core (was getObjectByName every frame)
let _coordsEl = null, _coordsLast = '';          // cached coords element + last value (skip redundant writes)
let _introEl = null, _introGone = false;         // cached intro gate
// INTRO→WORLD lag fix: once ENTER is pressed we begin the ~1.5s dimension-warp (a full-screen canvas
// that still hides the 3D view). Flip this then so the render loop STARTS warming up the scene behind
// the warp — the costly first frame (shader compile + texture/GLB GPU upload) is paid DURING the warp
// instead of as a frozen hitch the instant the intro is removed. Purely a pre-warm; nothing is visible.
let _introWarming = false;
window.__worldWarmup = function(){ _introWarming = true; };
let targeted = null;

// ── player avatar + 1st/3rd person (press V) ──
// BUG FIX (spawn): (0,26) sat INSIDE the SHADDAI temple (~r55) and trapped the player.
// Spawn on the open plaza between the Source and the front agents: (0,200) is clear of
// every building — SHADDAI[0,0]r55 (dist 200), marketplace[0,130]r40 (dist 70), NEXUS/QUILL
// [±130,225]r44 (dist ~132) — with wide margins. Default camera faces -Z → toward center.
const playerPos = new THREE.Vector3(0, 0, 200);
window.__w3dDebug.playerPos = playerPos;
window.__w3dDebug.playerAnim = function(){ return { clips: Object.keys(playerClips || {}), mixer: !!playerMixer, once: function(n){ return playPlayerOnce(n); } }; };   /* probe handle (tools/_agents-probe.cjs) */   // modules (world-transit fast travel) move the player through this handle
window._playerPos = playerPos;   // expose live player position (near-gate for world-buildings live screens; also read at ~L2656)
// Safe spawn/teleport landing: grounded, collider-clear, camp-safe, facing (world-spawn-points.js).
const _safePlayerSpawn = function(cand){
  const SP = window.WorldSpawnPoints;
  const r = SP && SP.resolve ? SP.resolve(cand, {
    heightAt: function(x, z){ const D = window.__w3dDebug, T = D && (D.terrainV4 || D.terrain); try { return T && T.heightAt ? T.heightAt(x, z) : 0; } catch(_){ return 0; } },
    collides: window.WORLD_COLLIDES,
    camps: function(){ try { return window.__mobs && window.__mobs.camps ? window.__mobs.camps() : []; } catch(_){ return []; } }
  }) : cand;
  playerPos.x = r.x; playerPos.z = r.z; if(r.y != null && isFinite(r.y)) playerPos.y = r.y;
  return r;
};
// NEXUS can teleport you to any sector (called from the NEXUS directory panel)
window.teleportTo = function(x, z){ _safePlayerSpawn({ x: x, z: (z||0) + 14, face: { x: x, z: z || 0 } }); if(window.closeDistrict) window.closeDistrict(); };
let thirdPerson = false;

// ── GTA-style SKY-DIVE SPAWN + per-area portals (world-spawn.js) ──
let worldSpawn = null;
if (window.buildWorldSpawn && window.WORLD_LAYOUT) {
  worldSpawn = window.buildWorldSpawn({
    THREE, scene, camera, controls, playerPos,
    layout: window.WORLD_LAYOUT,
    // Who you can play as — the 7 council operatives (each has a real GLB body + portrait).
    characters: window.WorldOperatives ? window.WorldOperatives.list().map(function(o){ return { code:o.code, label:o.name, name:o.name, color:o.color, portrait:o.portrait }; }) : AGENTS.map(function(a){ return {
      code: a.codename,
      name: a.role || a.codename,
      color: (typeof a.color==='string' ? parseInt(a.color.replace('#',''),16) : a.color),
      portrait: portraitOf(a)
    }; }).concat([
      // Playable villain (Crimson Sentinel) — full combat rig; boss AI comes later.
      { code:'VILLAIN', name:'CRIMSON SENTINEL', color:0xff2a4d, portrait:'/assets/agents/VILLAIN-action.png' }
    ]),
    access: window.WorldOperatives ? { owned: window.WorldOperatives.owned, price: window.WorldOperatives.price, unlock: window.WorldOperatives.unlock } : null,
    onArrive: function(code, charCode){
      try{ if(charCode && window.setPlayerCharacter) window.setPlayerCharacter(charCode); }catch(e){}
      // MAP v4: always put the player down at the Grid centre (atlas origin; -100 z clears the Source spire, same
      // offset world-spawn uses for its centre landing). groundY comes from the v4 heightAt next frame.
      if(MAP_V4){ try{ _safePlayerSpawn({ x: 0, z: -100, face: { x: 0, z: 0 }, kind: 'portal' }); }catch(e){} }
      try{ thirdPerson = true; }catch(e){}   // 3rd-person so you SEE the operative you're walking around as
      // MOUSE FIX: land in CURSOR mode — the player can immediately click the HUD/menus/tool-panels.
      // They opt into walking with the ⇄ PLAY toggle (or Tab). We no longer auto-trap the pointer.
      try{ window._uiMode='cursor'; _reflectMode&&_reflectMode(); }catch(e){}
      try{ console.log('🌀 spawned at', code, 'as', charCode); }catch(e){}
    }
  });
  try{ window.worldSpawn = worldSpawn; }catch(e){}   // expose for headless verification / debug (harmless read-only handle)
}

// ── ONE-BUTTON THEME ENGINE (world-themes.js): snow / desert / tron / ocean whole-world snap ──
let _themes = null;
if (window.buildWorldThemes) {
  try {
    _themes = window.buildWorldThemes({ THREE, scene, skyOwnsRig: !!MAP_V4, refs: {
      fog: scene.fog,
      lights: { key, gold, sun, hemi, ambient },
      skyUniforms: { top: skyMat.uniforms.top.value, mid: skyMat.uniforms.mid.value, horizon: skyMat.uniforms.horizon.value, glow: skyMat.uniforms.glow.value },
      grids: [g1, g2],
      terrain: worldTerrain,
    }});
    // Once a global theme is active, stop the per-frame biome-sky + day/night BG lerp from fighting it.
    // WAVE2 (issue #5): the theme no longer writes scene.background / sun / hemi / ambient itself
    // (skyOwnsRig) — it hands sky-v4 a palette and sky-v4, the single owner, applies it coherently.
    if (_themes.onAfterTheme) _themes.onAfterTheme(function(name){ window._themeLocked = (name != null);
      try{ var _pal = (name && _themes.skyPalette) ? _themes.skyPalette(name) : null; window.__skyThemePalette = _pal;
        if (_pal && _v4Sky && _v4Sky.setThemePalette) _v4Sky.setThemePalette(_pal, { snap: !window.__skyPalSnapped });
        window.__skyPalSnapped = true; }catch(e){} });
    window.applyTheme = function(name){ _themes.applyTheme(name); };
    // redirect the existing ⚙ panel buttons (applyTerrain) → the theme engine
    const _TMAP = { grid:'tron', snow:'snow', desert:'desert', void:'void', neon:'neon', meadow:'meadow' };
    window.applyTerrain = function(k){ _themes.applyTheme(_TMAP[k] || k); };
  } catch(e){ console.warn('theme engine init failed:', e && e.message); }
}

// ── BUILDING INTERIORS (world-interiors.js): walk up to a building + press E to go inside ──
let _interiors = null;
if (window.buildWorldInteriors) {
  try {
    _interiors = window.buildWorldInteriors({ THREE, scene, camera, controls, playerPos, layout: window.WORLD_LAYOUT });
    try{ if(window.WorldColosseumIntro) window.WorldColosseumIntro.init({ isInside: function(){ return !!(_interiors && _interiors.isInside && _interiors.isInside()); } }); }catch(e){ console.warn('[colo-intro]', e && e.message); }
    try{ if(window.WorldListeningRoom) window.WorldListeningRoom.attach({ getPlayer: function(){ return playerPos; }, isInside: function(){ return !!(_interiors && _interiors.isInside && _interiors.isInside()); } }); }catch(e){ console.warn('[listening-room]', e && e.message); }   // TURTLE studio listening ring (L)
    // VEHICLE GUARD (2026-10-11, owner: "clicking the hoverboard at all takes me to the castle"): realm keeps can never be entered within 2 s of a mount / board
    // action, whichever handler asked. Door entry from E is also gated by distance (world-interiors.js) and by __lastMountKey (see the E handler).
    try{ const _en = _interiors.enter; _interiors.enter = function(code){ const c = String(code||'').toUpperCase();
      if((c === 'CASTLE' || c === 'FORTRESS') && window.__vehicleActionAt && performance.now() - window.__vehicleActionAt < 2000){ console.warn('[interiors] blocked ' + c + ' entry right after a vehicle action'); return; }
      return _en.apply(this, arguments); }; }catch(_){}
    window.__w3dDebug.interiors = _interiors;   // probe hook (tools/probe-colosseum.cjs)
    const _doorPrompt = document.createElement('div');
    _doorPrompt.style.cssText = 'position:fixed;bottom:96px;left:50%;transform:translateX(-50%);display:none;background:rgba(4,7,14,0.82);color:#eaf2ff;border:1px solid rgba(39,224,255,0.4);padding:7px 18px;border-radius:6px;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;z-index:30;pointer-events:none;text-shadow:0 0 10px rgba(39,224,255,0.6)';
    document.body.appendChild(_doorPrompt);
    window._doorPrompt = _doorPrompt;
    const _cutscene = (window.buildWorldCutscene && window.buildWorldCutscene()) || null;
    const _sectorOf = (code)=> (window.WORLD_LAYOUT && window.WORLD_LAYOUT.sector && window.WORLD_LAYOUT.sector(code)) || { name:code, color:0x27e0ff };
    addEventListener('keydown', e=>{
      if(e.code!=='KeyE' || !_interiors) return;
      if(_cutscene && _cutscene.isPlaying()) return;
      // 2026-10-11 (owner: "when I press the hoverboard it takes me to the castle in a glitch"): E is also the mount/board/dismount key. If a mount or the
      // hoverboard is active, or one was boarded / dismounted a moment ago, this E belongs to the vehicle, not to the door.
      try{ const _M = window.__mountRide; if(_M && ((_M.isRiding && _M.isRiding()) || (_M.near && _M.near()))) return;   // riding, or a summoned mount is within reach: E means mount if(typeof hover !== 'undefined' && hover && hover.isRiding && hover.isRiding()) return;
        const _now = performance.now(); if(window.__lastMountKey && _now - window.__lastMountKey < 700) return; }catch(_){}
      if(_interiors.isInside()){
        // cinematic wipe, teleport OUT at midpoint
        if(_cutscene) _cutscene.play({ name:'THE GRID', color:0x27e0ff, kind:'exit' }, function(){ _interiors.exit(); window._currentInterior=null; window._updateZeroxTerminal&&window._updateZeroxTerminal(); if(window.__shaddaiChat)window.__shaddaiChat.setRoom("lobby"); });
        else { _interiors.exit(); window._currentInterior=null; window._updateZeroxTerminal&&window._updateZeroxTerminal(); if(window.__shaddaiChat)window.__shaddaiChat.setRoom("lobby"); }
      } else {
        const d=_interiors.nearestDoor(playerPos.x, playerPos.z); if(!d) return;
        const s=_sectorOf(d.code);
        if(_cutscene) _cutscene.play({ name:(s.name||d.code).toUpperCase(), color:s.color, kind:'enter', ready:(_interiors&&_interiors.roomReady) }, function(){ _interiors.enter(d.code); window._currentInterior=d.code; window._updateZeroxTerminal&&window._updateZeroxTerminal(); if(window.__shaddaiChat)window.__shaddaiChat.setRoom((d.code||"lobby").toLowerCase()); });
        else { _interiors.enter(d.code); window._currentInterior=d.code; window._updateZeroxTerminal&&window._updateZeroxTerminal(); if(window.__shaddaiChat)window.__shaddaiChat.setRoom((d.code||"lobby").toLowerCase()); }
      }
    });

    // ── TEMPLE PANELS: each agent's FREE-API tools live in their temple. When you're inside a room,
    //    button(s) appear to open a full-screen live panel — TradingView chart in ZEROX, astronomy
    //    observatory in ORACLE, etc. Panels post {type:'shaddai-close-panel'} to close. Extensible per room. ──
    (function(){
      var PANELS = {
        ZEROX:  [ { label:'LIVE CHART',      url:'/zerox-chart.html' },
                  { label:'TUFISH · RESEARCH+AI', url:'/tufish.html' } ],
        ORACLE: [ { label:'OBSERVATORY',     url:'/oracle-sky.html' } ]
      };
      var ov=document.createElement('div');
      ov.style.cssText='position:fixed;inset:0;z-index:100000;display:none;background:#04060d';
      ov.innerHTML='<button id="_panelClose" style="position:absolute;top:14px;right:16px;z-index:2;background:rgba(39,224,255,0.12);border:1px solid #27e0ff;color:#27e0ff;font-family:Orbitron,sans-serif;font-size:11px;padding:8px 16px;border-radius:6px;cursor:pointer">✕ CLOSE</button><iframe id="_panelFrame" title="panel" style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe>';
      document.body.appendChild(ov);
      var frame=ov.querySelector('#_panelFrame');
      function closePanel(){ ov.style.display='none'; frame.src='about:blank'; }
      window.SHADDAI_openPanel=function(url){ frame.src=url; ov.style.display='block'; try{if(document.exitPointerLock)document.exitPointerLock();}catch(_){}};
      ov.querySelector('#_panelClose').onclick=closePanel;
      window.addEventListener('message', function(e){ if(e.data && e.data.type==='shaddai-close-panel') closePanel(); });
      window.addEventListener('keydown', function(e){ if(e.key==='Escape' && ov.style.display==='block') closePanel(); });
      var bar=document.createElement('div');
      bar.style.cssText='position:fixed;bottom:70px;left:50%;transform:translateX(-50%);display:none;z-index:40;flex-wrap:wrap;justify-content:center;max-width:92vw';
      document.body.appendChild(bar);
      var _btns=[];
      // (kept the name _updateZeroxTerminal — the enter/exit flow already calls it) refresh temple buttons per room
      window._updateZeroxTerminal=function(){
        var list=(window._currentInterior && PANELS[window._currentInterior]) || null;
        _btns.forEach(function(b){ b.remove(); }); _btns=[];
        if(!list){ bar.style.display='none'; return; }
        bar.style.display='flex';
        list.forEach(function(p){ var b=document.createElement('button'); b.textContent=p.label;
          b.style.cssText='margin:4px;background:linear-gradient(90deg,#0a2a3a,#0a1a2a);color:#27e0ff;border:1px solid #27e0ff;border-radius:8px;padding:10px 18px;font-family:Orbitron,sans-serif;font-size:12px;letter-spacing:2px;cursor:pointer;box-shadow:0 0 22px rgba(39,224,255,0.30)';
          b.onclick=function(){ window.SHADDAI_openPanel(p.url); };
          bar.appendChild(b); _btns.push(b);
        });
      };
    })();

    // ── ZEROX LOUNGE (world-lounge.js): a DOM-overlay lounge with a COMMUNITY RADIO
    //    (WebAudio EQ visualizer) + a trending-coins CHART VIEWER. Auto-opens once
    //    per entry while inside the ZEROX interior; closes on leaving; KeyL toggles. ──
    (function(){
      var _lounge = null;
      try { if (typeof window.buildZeroxLounge === 'function') _lounge = window.buildZeroxLounge(); }
      catch(e){ console.warn('lounge init failed:', e && e.message); }
      if(!_lounge) return;
      var _wasZerox = false;   // so we auto-open ONCE per entry, not every frame
      function inZerox(){ return !!(_interiors && _interiors.code && _interiors.code() === 'ZEROX'); }
      window.__zeroxLoungePoll = function(){
        var now = inZerox();
        if(now && !_wasZerox){ _lounge.open(); }
        else if(!now && _wasZerox){ _lounge.close(); }
        _wasZerox = now;
      };
      // toggle key — only while inside ZEROX, and never when typing in a field
      addEventListener('keydown', function(e){
        if(e.code !== 'KeyL') return;
        var t = e.target, tag = t && t.tagName;
        if(tag === 'INPUT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
        if(inZerox() || _lounge.isOpen()){ e.preventDefault(); _lounge.toggle(); }
      });
    })();
  } catch(e){ console.warn('interiors init failed:', e && e.message); }
}

// ── NEW WORLD SYSTEMS: minimap · ambient audio · in-world dialogue · Shaddai Radio · rentable portal-plots ──
let _minimap=null, _audio=null, _dialogue=null, _radio=null, _portalPlots=null, _minimapVis=true;
const _mmDir = new THREE.Vector3();
// Minimap disabled (owner: huge/janky/unneeded). _minimap stays null; all later
// code guards with `if(_minimap)` so this is a safe no-op removal.
// try { if(window.buildWorldMinimap) _minimap = window.buildWorldMinimap({ layout: window.WORLD_LAYOUT, getPlayer: function(){ camera.getWorldDirection(_mmDir); return { x: playerPos.x, z: playerPos.z, angle: Math.atan2(_mmDir.x, -_mmDir.z) }; } }); } catch(e){ console.warn('minimap init', e && e.message); }
try { if(window.buildWorldAudio) _audio = window.buildWorldAudio(); } catch(e){ console.warn('audio init', e && e.message); }
try { if(window.buildWorldDialogue) _dialogue = window.buildWorldDialogue({
  agents: AGENTS.map(function(a){ return { code:a.codename, name:a.codename, role:a.role, color:a.color, skills:a.skills||[], portrait: portraitOf(a) }; }),
  getPlayer: function(){ return { x: playerPos.x, z: playerPos.z }; },
  onHire: function(code){ try{ const s=agentSprites.find(function(s){ return (s.a && s.a.codename)===code; }); if(s && typeof openDossier==='function') openDossier(s.a); }catch(e){} }
}); } catch(e){ console.warn('dialogue init', e && e.message); }
try { if(window.buildShaddaiRadio){ _radio = window.buildShaddaiRadio(); window._radio=_radio; } } catch(e){ console.warn('radio init', e && e.message); }
// OWNER: the two portal-rental structures behind NEXUS (rental plot + dome) aren't designed
// well yet — disabled for now to keep the area clean. Flip WORLD_PORTALS_ON=true to restore.
var WORLD_PORTALS_ON = false;
try { if(WORLD_PORTALS_ON && window.buildPortalPlots) _portalPlots = window.buildPortalPlots({ THREE, scene, layout: window.WORLD_LAYOUT, registry: window.PORTALS_REGISTRY }); } catch(e){ console.warn('portalPlots init', e && e.message); }
let _portalDome=null;
try { if(WORLD_PORTALS_ON && window.buildPortalDome && window.PORTALS_REGISTRY && window.PORTALS_REGISTRY.dome) _portalDome = window.buildPortalDome({ THREE, scene, layout: window.WORLD_LAYOUT, registry: window.PORTALS_REGISTRY }); } catch(e){ console.warn('portalDome init', e && e.message); }
let _elevators=null;
try { if(window.buildWorldElevators && window.WORLD_LAYOUT) _elevators = window.buildWorldElevators({ THREE, scene, layout: window.WORLD_LAYOUT, playerPos, getGroundY:(x,z)=> (worldTerrain&&worldTerrain.heightAt)?worldTerrain.heightAt(x,z):0 }); } catch(e){ console.warn('elevators init', e && e.message); }
// ── SHADDAI BODY FIX ──────────────────────────────────────────────────────
// placeAgents() runs BEFORE the elevator module exists, so at placement time window.SHADDAI_SKY is
// undefined and SHADDAI's body/sprite fall back to hardcoded sky-temple coords. Now that the elevators
// (and thus the AUTHORITATIVE SHADDAI_SKY temple position) are built, snap SHADDAI's sprite + streamed
// body onto the real island so he always appears in his temple — even if the temple constants ever
// drift from the hardcoded fallback. Also re-queue his body if it never streamed in. Idempotent.
try{
  var _sky = window.SHADDAI_SKY;
  var _se = agentSprites.find(function(s){ return s.a && (s.a.codename||'').toUpperCase()==='SHADDAI'; });
  if(_sky && _se && isFinite(_sky.templeX) && isFinite(_sky.templeY) && isFinite(_sky.templeZ)){
    var _tx=_sky.templeX, _tz=_sky.templeZ, _ty=_sky.templeY;
    if(_se.x!==_tx || _se.z!==_tz || _se.yBase!==_ty){
      _se.x=_tx; _se.z=_tz; _se.yBase=_ty;
      [ [_se.sprite,4.0], [_se.frame,4.0], [_se.ring,0.05], [_se.beam,3.5], [_se.crown,8.4] ].forEach(function(p){
        if(p[0]) p[0].position.set(_tx, _ty+p[1], _tz);
      });
      if(_se.aura && _se.aura.points) _se.aura.points.position.set(_tx, _ty+2.5, _tz);
      // if the real 3D body already streamed in, slide it onto the island XZ (its Y is already
      // feet-on-island from yBase and matched the fallback, so leave Y alone).
      if(_se.body){ _se.body.position.x=_tx; _se.body.position.z=_tz; }
    }
    // ensure SHADDAI's body streams in — but only if it isn't already loaded AND isn't already queued
    // (placeAgents queued it; avoid a wasteful duplicate load — _nextAgentBody would replace it anyway)
    if(!_se.body && _bodyQueue.indexOf(_se)===-1){ try{ queueAgentBody(_se); }catch(_){} }
  }
}catch(e){ console.warn('shaddai body fix', e && e.message); }
const _liftPrompt = document.createElement('div');
_liftPrompt.style.cssText='position:fixed;bottom:178px;left:50%;transform:translateX(-50%);display:none;background:rgba(4,7,14,0.82);color:#8fefff;border:1px solid rgba(39,224,255,0.5);padding:7px 18px;border-radius:6px;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;z-index:30;pointer-events:none;text-shadow:0 0 10px rgba(39,224,255,0.6)';
document.body.appendChild(_liftPrompt);

// ── CHAT: realm-wide + per-room. Built hidden; opens ONLY via the 💬 button (click). ──
try { if(window.buildWorldChat){ window.__shaddaiChat = window.buildWorldChat(); window.__shaddaiChat.start(); } } catch(e){ console.warn('chat init', e && e.message); }

// ── 💬 CHAT button: the only way to open chat (name is asked on first open, never on load) ──
(function(){
  var btn=document.createElement('button');
  btn.textContent='CHAT'; btn.id='chatBtn';
  btn.title='Open chat';
  btn.style.cssText='position:fixed;top:112px;left:70px;z-index:26;background:rgba(8,12,22,.85);border:1px solid rgba(39,224,255,.4);color:#8fefff;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;padding:8px 14px;border-radius:8px;cursor:pointer';
  document.body.appendChild(btn);
  btn.onclick=function(){ try{ if(window.__shaddaiChat) window.__shaddaiChat.toggle(); }catch(_){} };
})();

// "[T] Talk" prompt element (near the "[E] Enter" one)
const _talkPrompt = document.createElement('div');
_talkPrompt.style.cssText='position:fixed;bottom:137px;left:50%;transform:translateX(-50%);display:none;background:rgba(4,7,14,0.82);color:#eaf2ff;border:1px solid rgba(255,207,74,0.4);padding:7px 18px;border-radius:6px;font-family:Orbitron,sans-serif;font-size:11px;letter-spacing:2px;z-index:30;pointer-events:none;text-shadow:0 0 10px rgba(255,207,74,0.6)';
document.body.appendChild(_talkPrompt);

// hotkeys: M=map · R=Shaddai Radio · T=talk · J=mute  (mute moved K→J: K is now KICK in the unified combat scheme)
addEventListener('keydown', function(e){
  if(e.repeat) return;
  if(/input|textarea|select/i.test((document.activeElement||{}).tagName||'')) return;
  if(e.code==='KeyM' && _minimap){ _minimapVis=!_minimapVis; _minimap.setVisible(_minimapVis); }
  // else if(e.code==='KeyR' && _radio){ _radio.toggle(); }   // disabled: R was popping the radio up unexpectedly (owner). Re-add a button if wanted.
  else if(e.code==='KeyJ' && _audio){ _audio.setEnabled(!_audio.isEnabled()); }
  else if(e.code==='KeyT' && _dialogue){ if(_dialogue.isOpen()){ _dialogue.close(); } else { const ag=_dialogue.nearestAgent(playerPos.x, playerPos.z, playerPos.y); if(ag) _dialogue.open(ag.code); } }
  // R = RIDE the nearby lift (clear, deliberate keybind — no more auto step-on). tryBoard() no-ops if out of range.
  else if(e.code==='KeyR' && controls.isLocked && _elevators && _elevators.tryBoard && !(_interiors && _interiors.isInside())){ _elevators.tryBoard(playerPos.x, playerPos.z); }
});

const avatarMat = new THREE.MeshStandardMaterial({ color:0x1a1405, emissive:0xffcf4a, emissiveIntensity:0.75, roughness:0.4, metalness:0.7 });
const playerAvatar = new THREE.Group(); playerAvatar.name = "player-avatar"; window.__w3dDebug.playerAvatar = playerAvatar;   // probe handle (tools/_ride-shots)
{ const t=new THREE.Mesh(new THREE.CapsuleGeometry(0.6,1.7,6,12),avatarMat); t.position.y=1.85; playerAvatar.add(t);
  const h=new THREE.Mesh(new THREE.SphereGeometry(0.52,16,16),avatarMat); h.position.y=3.25; playerAvatar.add(h);
  const la=new THREE.Mesh(new THREE.CapsuleGeometry(0.18,1.1,4,8),avatarMat); la.position.set(-0.8,1.95,0); la.rotation.z=0.2; playerAvatar.add(la);
  const ra=new THREE.Mesh(new THREE.CapsuleGeometry(0.18,1.1,4,8),avatarMat); ra.position.set(0.8,1.95,0); ra.rotation.z=-0.2; playerAvatar.add(ra);
  const ll=new THREE.Mesh(new THREE.CapsuleGeometry(0.22,1.2,4,8),avatarMat); ll.position.set(-0.3,0.7,0); playerAvatar.add(ll);
  const rl=new THREE.Mesh(new THREE.CapsuleGeometry(0.22,1.2,4,8),avatarMat); rl.position.set(0.3,0.7,0); playerAvatar.add(rl);
}
playerAvatar.visible=false; scene.add(playerAvatar);

// ── PROCEDURAL BONE WALK — ported from basketball.html ──────────────────────────
// Discovers arm/leg/spine bones once per GLB load, then layers a sine-wave swing ON
// TOP of the THREE.AnimationMixer clip every frame — same technique that makes the
// basketball characters feel smooth and alive. Zero allocation per frame (lerp only).
let _playerBones = {};    // bones discovered from the current player GLB
let _playerWalkPhase = 0; // running walk-phase accumulator (radians)

function _discoverPlayerBones(group) {
  const b = {};
  group.traverse(function(obj) {
    const n = obj.name.toLowerCase();
    if (!b.rarm     && /right.*(arm|upperarm|shoulder)/.test(n) && !/fore/.test(n)) b.rarm = obj;
    if (!b.larm     && /left.*(arm|upperarm|shoulder)/.test(n)  && !/fore/.test(n)) b.larm = obj;
    if (!b.rforearm && /right.*(fore|lowerarm|elbow)/.test(n))  b.rforearm = obj;
    if (!b.lforearm && /left.*(fore|lowerarm|elbow)/.test(n))   b.lforearm = obj;
    if (!b.rleg     && /right.*(upleg|thigh)/.test(n))          b.rleg = obj;
    if (!b.lleg     && /left.*(upleg|thigh)/.test(n))           b.lleg = obj;
    if (!b.rfoot    && /right.*(leg$|knee|shin|lowerleg)/.test(n)) b.rfoot = obj;
    if (!b.lfoot    && /left.*(leg$|knee|shin|lowerleg)/.test(n))  b.lfoot = obj;
    if (!b.spine    && /spine[12]?$/.test(n))                   b.spine = obj;
    if (!b.hips     && /(hips?|pelvis|mixamorig:hips)/.test(n)) b.hips = obj;
  });
  _playerBones = b;
  const found = Object.keys(b);
  console.log('[PLAYER-BONES] found:', found.length ? found.join(', ') : 'none (fallback only)');
}

// applyProceduralBones — layered ON TOP of the mixer clip each frame.
// isMoving: player has WASD held; isSprinting: Shift held; speed: units/s XZ velocity.
function _applyPlayerProceduralBones(isMoving, isSprinting, speed) {
  const b = _playerBones;
  if (!b || !Object.keys(b).length) return;
  const lerp = THREE.MathUtils.lerp;
  // Blend strength scales with speed (0 when still → 1 at full speed), so the overlay
  // eases in / out smoothly as the player accelerates and stops.
  const sw = isMoving ? Math.min(1, speed / 10) : 0;
  const ph = _playerWalkPhase;
  const sp = isSprinting ? 1.4 : 1.0;   // sprint widens the arm arc
  const lx = (bone, val, k) => { if (bone) bone.rotation.x = lerp(bone.rotation.x || 0, val, k); };
  const lz = (bone, val, k) => { if (bone) bone.rotation.z = lerp(bone.rotation.z || 0, val, k); };
  // Arm swing — counterbalances legs (right arm forward when left leg forward)
  lx(b.rarm,     -Math.sin(ph) * 0.50 * sw * sp, 0.22);
  lx(b.larm,      Math.sin(ph) * 0.50 * sw * sp, 0.22);
  // Forearm partial curl on the "push" half of each cycle
  lx(b.rforearm,  Math.max(0,  Math.sin(ph)) * 0.22 * sw, 0.18);
  lx(b.lforearm,  Math.max(0, -Math.sin(ph)) * 0.22 * sw, 0.18);
  // Spine: subtle forward lean that grows with speed
  lx(b.spine, isSprinting ? 0.12 * sw : 0.03 * sw, 0.10);
  // Hip lateral sway at half walk-phase frequency (weight-shift feel)
  lz(b.hips, Math.sin(ph * 0.5) * 0.04 * sw, 0.08);
}

// ── rigged WALKING character: swap the capsule figure for the animated soldier (Idle/Walk/Run) ──
let playerMixer=null; const playerClips={}; let playerAction=null; let _playerClamp=null;   // hero stance clamp (world-anim buildStanceClamp), rebuilt per body in _setupPlayerRig
// Bind/rest pose snapshot (per bone) so one-shot clips (flip/attack) can't leave the body facing
// backward: Meshy flip/attack clips rotate the root/hips bone, but the idle clip has NO track for
// that bone — so after the move that bone keeps the flip's final rotation forever. We snapshot the
// rest transforms once after load and restore them the instant a one-shot ends (before idle fades
// back in); idle then re-drives its own tracks on top and the orphaned bones return to rest.
let _playerPoseSnap = null, _wasAttacking = false;
function _snapshotPose(root){
  const snap = [];
  root.traverse(o=>{ if(o.isBone){ snap.push({ b:o, q:o.quaternion.clone(), p:o.position.clone() }); } });
  return snap;
}
function _restorePose(snap){ if(!snap) return; for(const s of snap){ s.b.quaternion.copy(s.q); s.b.position.copy(s.p); } }
// pull an animation clip from a separate GLB onto the player mixer (same Meshy rig/skeleton)
function _addClipsFrom(url){ const _mx=playerMixer; _qLoad(agentBodyLoader, url, (g)=>{ if(!playerMixer || playerMixer!==_mx) return; (g.animations||[]).forEach(cl=>{ if(!playerClips[cl.name]) playerClips[cl.name]=playerMixer.clipAction(cl); }); _resolvePlayerCanon(playerAvatar); }, ()=>{}, 2, null); }

// ── PLAYER LOCOMOTION RIG (T-POSE FIX 2026-09-25) ────────────────────────────────────────────────
// ROOT CAUSE of the T-posed player: 5 of the 8 agent GLBs (SHADDAI/NEXUS/ORACLE/PIKADON/QUILL — and
// SHADDAI.glb is also the default hero on deploys, since player/hero-walk.glb + robot.glb are gitignored)
// ship ONLY walk/run(+attack1), no idle. The old setPlayerAnim('Idle') found no clip, faded the walk out
// and nulled playerAction → the mixer deactivated every action → three.js restoreOriginalState() put
// every bone back to the BIND pose = T-pose whenever you stood still. The picked-operative path only
// escaped it once the async UAL idle arrived (never, for the default hero: _loadHero had no attachUAL),
// and a stale boot _loadHero (hero-walk→robot→SHADDAI chain, 3 sequential requests) could land AFTER the
// picked operative and replace it with the idle-less default body. Also a previous body's UAL .ready
// could write actions for the OLD mixer into the shared playerClips.
// FIX: (1) every rigged body always gets an idle: authored idle > UAL Idle_FoldArms_Loop > a frozen
// "legs-together" frame sampled from the walk clip (+ subtle procedural breathing on the chest);
// (2) idle/walk/run are ALL kept playing and blended by weight from actual speed (weights always sum to
// 1 with any one-shot, so the bind pose can never bleed in); walk/run share one phase so feet stay in
// sync; (3) a generation token drops stale body loads / stale UAL callbacks.
let _pc = { idle:null, walk:null, run:null, hold:null, idleKind:'none', idleName:'', walkName:'', runName:'' };
const _pw = { idle:1, walk:0, run:0 };
let _pLocoPhase = 0, _pOneShot = null, _pBreathBone = null, _playerRigGen = 0;
function _findPlayerClipKey(exact, subs, bad){
  const keys = Object.keys(playerClips);
  for(const e of exact) for(const k of keys){ const kl=k.toLowerCase(); if(kl===e && !(bad && bad.test(kl))) return k; }
  for(const s of subs) for(const k of keys){ const kl=k.toLowerCase(); if(kl.includes(s) && !(bad && bad.test(kl))) return k; }
  return null;
}
// A still, neutral stance from a locomotion clip: sample it where both thighs are closest to rest
// (legs together), bake that single frame into a 2-key clip covering every track of the source.
function _buildHoldIdle(root, src){
  if(!src || !src.tracks || !src.tracks.length) return null;
  const legs = [];
  for(const t of src.tracks){ const d=t.name.lastIndexOf('.'); const bn=t.name.slice(0,d), prop=t.name.slice(d+1);
    if(prop==='quaternion' && /(up_?leg|thigh|upperleg)/i.test(bn)){ const b=root.getObjectByName(bn); if(b) legs.push({ ip:t.createInterpolant(), rest:b.quaternion.clone() }); } }
  let bestT = 0;
  if(legs.length){ let best=Infinity; const q=new THREE.Quaternion(); const N=32;
    for(let i=0;i<N;i++){ const tt=src.duration*i/N; let s=0;
      for(const L of legs){ const v=L.ip.evaluate(tt); q.set(v[0],v[1],v[2],v[3]).normalize(); s+=q.angleTo(L.rest); }
      if(s<best){ best=s; bestT=tt; } } }
  const out = [];
  for(const t of src.tracks){ try{ const v=Array.from(t.createInterpolant().evaluate(bestT)); out.push(new t.constructor(t.name, [0,1], v.concat(v))); }catch(_){} }
  if(!out.length) return null;
  // breathing bone: must be DRIVEN by this clip (the mixer overwrites it every frame → the additive
  // rotateX in _playerBreath never accumulates)
  const names = out.map(t=>t.name.slice(0,t.name.lastIndexOf('.')));
  // prefer the TOP spine bone (the one carrying the neck: Meshy "Spine" under Spine01/Spine02) so only the chest breathes
  const spineBones = names.filter(n=>/spine|chest/i.test(n)).map(n=>root.getObjectByName(n)).filter(Boolean);
  _pBreathBone = spineBones.find(b=>b.children.some(c=>/neck/i.test(c.name))) || spineBones[spineBones.length-1] || null;
  return new THREE.AnimationClip('idle_hold', 1, out);
}
function _setLocoSlot(slot, next){
  const prev = _pc[slot]; if(prev===next) return;
  if(next){ next.enabled=true; next.setLoop(THREE.LoopRepeat, Infinity); next.clampWhenFinished=false;
    next.setEffectiveTimeScale(slot==='idle' ? 1 : 0);   // walk/run: time is driven manually (shared phase)
    next.setEffectiveWeight(_pw[slot]); next.play(); }
  _pc[slot] = next;
  if(prev && prev!==_pOneShot && prev!==_pc.idle && prev!==_pc.walk && prev!==_pc.run) prev.stop();
}
function _resolvePlayerCanon(root){
  if(!playerMixer) return;
  const wk = _findPlayerClipKey(['walk','walking','walking_man'], ['walking_man','walking','walk'], /sneak|stealth|crouch|creep|^ual_/);
  const rk = _findPlayerClipKey(['run','running'], ['running','run','sprint','jog'], /jump|roll|^ual_/);
  let ik = _findPlayerClipKey(['idle','clip0'], ['idle'], /t[_ ]?pose|a[_ ]?pose|rest|^ual_/);
  // Forge bodies (ghost/psionic/vanguard/...) ship 'clip0' = ONE keyframe = the frozen T-pose (2026-10-03): a clip
  // with no real motion is never an idle; fall through to UAL idle / the legs-together hold built from the walk.
  if(ik){ const tr=playerClips[ik].getClip().tracks; if(!tr.some(t=>t.times.length>2)) ik=null; }
  let idle=null, kind='none', iname='';
  if(ik){ idle=playerClips[ik]; kind='authored'; iname=ik; }
  else if(playerClips['ual_Idle_FoldArms_Loop']){ idle=playerClips['ual_Idle_FoldArms_Loop']; kind='ual'; iname='ual_Idle_FoldArms_Loop'; }
  else {
    const loco = !!(wk || rk);   // a hold built before the walk arrived came from a static clip: rebuild once real locomotion exists
    if(!_pc.hold || (loco && !_pc.holdFromLoco)){ const src=(wk&&playerClips[wk]) || (rk&&playerClips[rk]) || Object.values(playerClips)[0];
      const hc=_buildHoldIdle(root, src && src.getClip()); if(hc){ if(_pc.hold && _pc.hold!==_pc.idle) _pc.hold.stop(); _pc.hold=playerMixer.clipAction(hc); _pc.holdFromLoco=loco; } }
    if(_pc.hold){ idle=_pc.hold; kind='hold'; iname='idle_hold(frozen '+((wk||rk||'first clip'))+' frame + breathing)'; }
  }
  _pc.idleKind=kind; _pc.idleName=iname; _pc.walkName=wk||''; _pc.runName=rk||'';
  _setLocoSlot('walk', wk?playerClips[wk]:null);
  _setLocoSlot('run',  rk?playerClips[rk]:null);
  _setLocoSlot('idle', idle);
}
window.__playerRig = function(){ return { idleKind:_pc.idleKind, idle:_pc.idleName, walk:_pc.walkName, run:_pc.runName, clips:Object.keys(playerClips) }; };   // probe/debug
// Per frame, BEFORE playerMixer.update. moving = input held; spd = XZ speed (walk 11, sprint 26).
function _updatePlayerLoco(dt, spd){
  let osw = 0;
  if(_pOneShot){ if(_pOneShot.isRunning()) osw = Math.min(1, _pOneShot.getEffectiveWeight()); else _pOneShot = null; }
  const hW=!!_pc.walk, hR=!!_pc.run, hI=!!_pc.idle;
  const m = (bikeMode || (typeof hover!=='undefined' && hover && hover.isActive())) ? 0 : Math.min(1, spd/4);
  let r = hR ? Math.max(0, Math.min(1, (spd-11)/15)) : 0; if(!hW && hR) r = 1;
  let tI=1-m, tW=m*(1-r), tR=m*r;
  if(!hW && !hR){ tI=1; tW=tR=0; }
  if(!hI){ if(hW) tW+=tI; else if(hR) tR+=tI; tI=0; }
  const k = 1 - Math.exp(-10*dt);
  _pw.idle += (tI-_pw.idle)*k; _pw.walk += (tW-_pw.walk)*k; _pw.run += (tR-_pw.run)*k;
  const keep = 1 - osw;
  if(hI) _pc.idle.setEffectiveWeight(_pw.idle*keep);
  if(hW) _pc.walk.setEffectiveWeight(_pw.walk*keep);
  if(hR) _pc.run.setEffectiveWeight(_pw.run*keep);
  // shared gait phase: cadence scales with speed (same curve as before: spd/10, 0.3..2.5)
  const ts = Math.max(0.3, Math.min(2.5, spd/10));
  const wd = hW ? (_pc.walk.getClip().duration||1) : 1, rd = hR ? (_pc.run.getClip().duration||1) : wd;
  const rate = (ts/(hW?wd:rd))*(1-r) + (ts/rd)*r;
  if(m > 0.01) _pLocoPhase = (_pLocoPhase + dt*rate) % 1;
  if(hW) _pc.walk.time = _pLocoPhase*wd;
  if(hR) _pc.run.time  = _pLocoPhase*rd;
  return osw;
}
// AFTER playerMixer.update: subtle breathing on the frozen-frame idle only (real idles already breathe).
function _playerBreath(t, osw){
  if(_pc.idleKind!=='hold' || !_pBreathBone) return;
  const w = _pw.idle*(1-osw); if(w < 0.01) return;
  _pBreathBone.rotateX(Math.sin(t*1.7)*0.028*w);
  _pBreathBone.updateMatrixWorld(true);
}
// Player Aim_Fire finisher prep (2026-12-01 refill-5): default OFF. The switch itself remains
// Israel's call; until then the player finisher stays heavy. Harness-only enable paths are
// ?playeraimfire=1 or window.__playerAimFireFinisher set to true before the finisher press.
let _playerAimFireFillGen = -1;
function _playerAimFireFinisherOn(){
  try{ return window.__playerAimFireFinisher === true || /[?&]playeraimfire=1(?:&|$)/.test(location.search); }catch(_){ return false; }
}
function _fillPlayerAimFireFromLibrary(body, gen, mixer){
  if(!_playerAimFireFinisherOn() || !body || !mixer || !window.buildAgentAnimator || playerClips.aimfire || _playerAimFireFillGen === gen) return false;
  if(/[?&]agentlib=0/.test(location.search)) return false;
  _playerAimFireFillGen = gen;
  _agentAnimLib().then(function(lib){
    if(!lib || gen !== _playerRigGen || mixer !== playerMixer || playerClips.aimfire) return;
    try{
      _restorePose(_playerPoseSnap); body.updateMatrixWorld(true);   // retarget measures the REST pose (same contract as the NPC library fill)
      const anim = window.buildAgentAnimator({ THREE, model: body, clips: lib.clips, meta: lib.meta });
      const src = _AGENT_LIB_ATTACKS.aimfire; if(!src || !anim.has(src)) return;
      const clip = anim.clip(src); if(!clip) return;
      playerClips.aimfire = mixer.clipAction(clip);
      try{ mixer.update(0.0001); }catch(_){}   // re-apply the current locomotion/one-shot pose after the rest-pose retarget measure
      console.log('[player-anim] Aim_Fire retargeted for player finisher prep (flag on)');
    }catch(e){ console.warn('[player-anim] Aim_Fire retarget failed:', e && e.message); }
  });
  return true;
}
function _ensurePlayerAimFireClip(){
  if(playerClips.aimfire) return true;
  const body = playerAvatar && playerAvatar.children && playerAvatar.children[0];
  _fillPlayerAimFireFromLibrary(body, _playerRigGen, playerMixer);
  return !!playerClips.aimfire;
}
// One place that turns a freshly-loaded body into the player rig (hero + picked operative).
// Must run BEFORE the first playerMixer.update: attachUAL + the hold-idle sampler read the bind pose.
function _setupPlayerRig(m, animations, label, gen){
  if(playerMixer){ try{ playerMixer.stopAllAction(); }catch(_){} }
  for(const k in playerClips) delete playerClips[k];
  _pc = { idle:null, walk:null, run:null, hold:null, idleKind:'none', idleName:'', walkName:'', runName:'' };
  _pw.idle=1; _pw.walk=0; _pw.run=0; _pOneShot=null; _pLocoPhase=0; _pBreathBone=null; playerAction=null; _playerClamp=null; _playerAimFireFillGen=-1;
  let hasBones=false; m.traverse(o=>{ if(o.isBone) hasBones=true; });
  const anims = animations||[];
  playerMixer = (anims.length || hasBones) ? new THREE.AnimationMixer(m) : null;
  _playerBones = {}; _playerWalkPhase = 0;
  if(!playerMixer){ console.info('[player-anim] '+label+' · boneless body → procedural glide/bob (no skeletal clips)'); return; }
  anims.forEach(cl=>{ playerClips[cl.name]=playerMixer.clipAction(cl); });
  let u=null;
  if(hasBones){ try{ u=attachUAL(THREE, m, playerMixer, playerClips); window.__playerUAL=u; }catch(e){ console.warn('[ual] player', e.message); } }
  _resolvePlayerCanon(m);
  playerAction = _pc.idle || _pc.walk || _pc.run || null;
  _discoverPlayerBones(m);                    // arm/leg/spine for the procedural overlay (non-clip rigs only)
  _playerPoseSnap = _snapshotPose(m); _wasAttacking = false;   // rest pose for post-one-shot facing reset
  try{ _playerClamp = window.buildStanceClamp ? window.buildStanceClamp({ THREE, model: m }) : null; }catch(_){ _playerClamp = null; }   // hero stance clamp, built at rest pose (toe-off dip fix, same solve as the agent path)
  try{ playerMixer.update(0.001); }catch(_){}   // NEVER T-pose: idle pose lands on the skeleton before the first render
  const mixer = playerMixer;
  if(hasBones) _fillPlayerAimFireFromLibrary(m, gen, mixer);   // refill-5 prep only: no-ops while the default-off flag is off
  const report = ()=>{ if(gen!==_playerRigGen || mixer!==playerMixer) return;
    console.info('[player-anim] '+label+' · idle='+(_pc.idleName||'NONE')+' ['+_pc.idleKind+'] · walk='+(_pc.walkName||'-')+' · run='+(_pc.runName||'-')+' · clips: '+Object.keys(playerClips).join(',')); };
  if(u && u.ok){
    u.ready.then(function(ok){
      if(gen!==_playerRigGen || mixer!==playerMixer) return;   // body swapped since → never touch the new rig
      if(ok){ ['Idle_FoldArms_Loop','Sword_Regular_A','Sword_Regular_B','Sword_Heavy_Combo','Sword_Block','Idle_Shield_Loop','Idle_Shield_Break','Shield_Dash','Shield_OneShot','NinjaJump_Start','Hit_Knockback','Lie_Down','LayToIdle','NinjaJump_Idle_Loop','NinjaJump_Land','Slide_Start','Slide_Loop','Slide_Exit','ClimbUp_1m','Farm_Harvest','Chest_Open','TreeChopping_Loop','Farm_PlantSeed','Farm_Watering','Walk_Carry_Loop','Consume'].forEach(function(n){ try{ u.add(n); }catch(_){} });
        _resolvePlayerCanon(m); try{ mixer.update(0.0001); }catch(_){} }   // upgrades a frozen-frame idle to the UAL idle (+ re-apply the pose: the UAL clip build resets bones to bind)
      report();
    });
  } else report();
}
function _defaultHeroFile(){ return window.WorldOperatives ? window.WorldOperatives.glbFor(window.WorldOperatives.defaultCode()) : '/assets/agents/SHADDAI.glb'; }   // wave1 fix 4: the committed operative body — the only step of the old hero chain that exists on deploys
function _loadHero(file, gen){
  if(gen===undefined) gen = ++_playerRigGen;
  _qLoad(agentBodyLoader, file.charAt(0)==='/' ? file : '/assets/player/'+file, (g)=>{
    if(gen!==_playerRigGen) return;   // a picked operative (or newer load) superseded this default body
    while(playerAvatar.children.length) playerAvatar.remove(playerAvatar.children[0]); // drop placeholder
    const m=g.scene;
    const box=_safeBox(m); const sz=new THREE.Vector3(); box.getSize(sz);
    m.scale.setScalar(PLAYER_BODY_HEIGHT/(sz.y||1));   // height-match the world's agents (was 3.6 → felt tiny)
    const b2=_safeBox(m); m.position.y=-b2.min.y;
    m.traverse(c=>{ if(c.isMesh){ c.castShadow=true; c.frustumCulled=false;
      const ms = Array.isArray(c.material) ? c.material : [c.material];   // wave1 fix 3: agentBodyFix forced emissiveIntensity >= 3.0 at parse and this path applied NO material treatment, so the boot hero (an agent GLB via WorldOperatives) rendered blown out. Apply the plaza path's 0.3 clamp.
      ms.forEach(mm=>{ if(!mm || (c.userData && c.userData.shdCharacterDetail)) return; if('emissiveIntensity' in mm) mm.emissiveIntensity = Math.min(mm.emissiveIntensity != null ? mm.emissiveIntensity : 0, 0.3); if('roughness' in mm) mm.roughness = Math.min(Math.max(mm.roughness != null ? mm.roughness : 0.5, 0.5), 0.62); if('envMapIntensity' in mm) mm.envMapIntensity = 1.0; if(mm.map) mm.map.anisotropy = 8; if(mm.emissiveMap) mm.emissiveMap.anisotropy = 8; mm.needsUpdate = true; }); } }); // pass10 B2: hero body matches plaza/operative treatment; character-detail trim exempt
    playerAvatar.add(m);
    try{ if(window.__equipAgentGear) window.__equipAgentGear(); }catch(_){}   // sheet gear visuals ride the new body
    _setupPlayerRig(m, g.animations, 'hero '+file, gen);
    // PERF: the extra Run/rigged clip GLBs (~9MB each) are only needed for the DEFAULT hero, which is
    // almost always swapped out when the player picks an operative at the spawn picker. Defer them off the
    // boot+descent critical path (4s) so they don't compete with world geometry + agent bodies for
    // bandwidth/parse time during the exact "coming into the world" window. If the player stays on the
    // default hero, Walk works immediately and Run just becomes available a beat later (_addClipsFrom
    // already tolerates late arrival — the clip simply pops into playerClips when it lands).
    if(file.indexOf('hero')===0){ setTimeout(function(){ _addClipsFrom('/assets/player/hero-run.glb'); _addClipsFrom('/assets/player/hero-rigged.glb'); }, 4000); }
  }, ()=>{   // wave1 fix 4: the chain now STARTS at the committed operative body (_defaultHeroFile) — hero-walk.glb / robot.glb are gitignored player/*.glb that 404 on every deploy (two wasted round-trips on the boot path). If the default body itself fails, the capsule stays.
    if(gen!==_playerRigGen) return;   // superseded: don't restart the fallback over a picked operative
    const _df = _defaultHeroFile(); if(file !== _df) _loadHero(_df, gen); else console.warn('player model failed; capsule avatar kept'); }, 1, null);
}
// Always load a default player body at boot — this is the safety net that guarantees the player
// has a body even if the picker's onArrive never fires setPlayerCharacter (removing it left the
// player bodiless = "models don't load"). The picked operative swaps this out on arrival.
setTimeout(function(){ if(!playerAvatar.children.length) _loadHero(_defaultHeroFile()); }, 22000);   // safety net only: a picked operative normally sets the body first (saves 3 requests + 1.3 MB at boot)

// ── PLAY AS A CHOSEN OPERATIVE: swap the player body for that agent's real GLB (from the spawn picker) ──
// Uses _pcCache — the GLB was preloaded during sky-dive, so .then() fires after the next microtask
// (no main-thread parse stall at the critical moment of descent).
window.setPlayerCharacter = function(code){
  if(!code) return;
  code = String(code).toUpperCase();
  // If not yet in cache, kick off the load now (late preload — better late than never).
  const glbPromise = _pcCache[code] || _pcPreload(code);
  const gen = ++_playerRigGen;   // supersedes the boot hero chain + any earlier pick still loading
  glbPromise.then(function(g){
    if(gen!==_playerRigGen) return;   // a newer pick won
    while(playerAvatar.children.length) playerAvatar.remove(playerAvatar.children[0]);
    // Clone the cached scene so we don't consume the gltf.scene singleton;
    // clone() is ~5ms vs. 200-500ms for a fresh parse.
    const m = cloneSkinned(g.scene);   // SkeletonUtils clone: rebinds the skeleton so rigged bodies actually render
    m.updateMatrixWorld(true);          // pose the cloned skeleton's matrices BEFORE measuring, else box is degenerate → mis-scaled/invisible
    if(!_skinSanity(m)){ console.warn('[setPlayerCharacter] ' + code + ': skin sanity failed — body refused, hero fallback kept'); if(!playerAvatar.children.length) _loadHero(_defaultHeroFile()); return; }   // manual wave1 fix 1: the player/hero path runs the same validator as the council path — a bad clone is refused here instead of exploding on its first animated frame
    const box=_safeBox(m); const sz=new THREE.Vector3(); box.getSize(sz);
    m.scale.setScalar(PLAYER_BODY_HEIGHT/(sz.y||1));   // height-match the world's agents (was 3.6 → felt tiny)
    const b2=_safeBox(m); m.position.y=-b2.min.y;
    const _pa = AGENTS.find(a=>(a.codename||'').toUpperCase()===code);
    const _pacc = new THREE.Color((_pa && _pa.color) || '#9fb0e0');
    m.traverse(function(c){ if(c.isMesh){ c.castShadow=true; c.frustumCulled=false;
      if(c.userData && c.userData.shdCharacterDetail) return;   // character-detail trim keeps its own accent materials
      // Clone materials before mutating so the cached original stays clean for future clones
      const rawMats = Array.isArray(c.material) ? c.material : [c.material];
      const clonedMats = rawMats.map(function(mm){ return mm ? mm.clone() : mm; });
      c.material = Array.isArray(c.material) ? clonedMats : (clonedMats[0]||c.material);
      clonedMats.forEach(function(mm){ if(!mm) return;
        var hasTex = !!mm.map;
        if(hasTex && 'colorSpace' in mm.map) mm.map.colorSpace = THREE.SRGBColorSpace; // albedo must be sRGB or it renders washed/flat
        if(mm.color){ mm.color.set(0xffffff); if(!hasTex) mm.color.lerp(_pacc, 0.6); }  // textured: show real albedo; plain blob: tint to agent color
        if('emissiveIntensity' in mm) mm.emissiveIntensity = Math.min(mm.emissiveIntensity != null ? mm.emissiveIntensity : 0, 0.3);
        if(hasTex && mm.emissive){ mm.emissive.setRGB(1,1,1); if(!mm.emissiveMap) mm.emissiveMap = mm.map; mm.emissiveIntensity = Math.min(mm.emissiveIntensity != null ? mm.emissiveIntensity : 0, 0.3); }   // 2026-11-15 wave1 fix 3: the 2026-10-11 x3 lift (emissiveIntensity = 3.0 + colour x3) is REMOVED — at 3x the texture renders almost unlit and crosses the bloom threshold = the pale glowing "ghost" body (ZEROX_AND_LOAD_DIAGNOSIS #2B). The plaza path's 0.3 clamp governs here too; the lit channel (colour reset to white above) + IBL carry the body, not self-glow.
        if('metalness' in mm) mm.metalness = Math.min(mm.metalness != null ? mm.metalness : 0.5, 0.15);
        if('roughness' in mm) mm.roughness = Math.min(Math.max(mm.roughness != null ? mm.roughness : 0.5, 0.5), 0.62); // pass10 B2, matches plaza path
        if('envMapIntensity' in mm) mm.envMapIntensity = 1.0;                           // IBL gives the body form (pass10 B2)
        if(mm.map) mm.map.anisotropy = 8; if(mm.emissiveMap) mm.emissiveMap.anisotropy = 8; // pass10 B2
        mm.needsUpdate = true;
      });
    }});
    playerAvatar.add(m);
    try{ if(window.__equipAgentGear) window.__equipAgentGear(); }catch(_){}   // sheet gear visuals ride the picked operative body
    // PRE-WARM the picked operative's freshly-cloned + recolored materials NOW. They are brand-new objects
    // (cloned from the cached GLB and mutated above), so the boot-time renderer.compile never saw them —
    // meaning they'd otherwise compile on the FIRST frame the avatar becomes visible = right when you land,
    // which is the entry stutter. Compiling here (avatar still hidden during the sky-dive) moves that cost
    // off the landing frame.
    try { renderer.compile(scene, camera); } catch(_){}
    // mixer + idle/walk/run + UAL2 moves (rest pose captured before the first mixer update)
    _setupPlayerRig(m, g.animations, code, gen);
    _pGun = null;   // council signature weapon rides the player body in 3rd person (holstered until an attack draws it; lane05: was NEXUS-only)
    window._playerLoadout = null;
    // Council loadout auto-equip (2026-12-01): the player council body carries the
    // melee+projectile pair through the same _pGun seam — signature slot active (beam /
    // staff-spec / energy seams forward through the facade), counterpart sheathed until
    // its mode is selected (Q selects projectile below). Falls back to the single
    // signature when the pair cannot attach.
    { const _wa = String(code || '').toLowerCase(); if(window.autoEquipCouncilLoadout){ try{ const _lo = window.autoEquipCouncilLoadout({ THREE, code, body: m, sheathed: true }); if(_lo){ _pGun = _lo.hostWeapon; window._playerLoadout = _lo; } }catch(_){ _pGun = null; window._playerLoadout = null; } } if(_pGun && window.WorldWeaponCustomizerUI) window.WorldWeaponCustomizerUI.applySaved(_wa, _pGun); }
    if(!_pGun){ const _wa = String(code || '').toLowerCase(); if(window.WEAPON_AGENTS && window.WEAPON_AGENTS.indexOf(_wa) >= 0 && window.buildAgentWeapon && window.attachWeapon){ try{ const _gw = window.buildAgentWeapon({ THREE, agent: _wa }); const _wp = window.attackProfileFor ? window.attackProfileFor(_wa) : null; if(window.attachWeapon(_gw, m, { hand: (_wp && _wp.limb) || 'right', sheathed: true })) _pGun = _gw; }catch(_){ _pGun = null; } if(_pGun && window.WorldWeaponCustomizerUI) window.WorldWeaponCustomizerUI.applySaved(_wa, _pGun); } }   // PIKADON baked-hammer guard inside attachWeapon keeps _pGun null on that body (no double hammer); lane06r7: profile limb; saved weapon look re-applied on rebuild
    // Archetype auto-equip (2026-12-01): FORGE-* player bodies carry their PROPOSAL loadout
    // (unlocked:false) through the same _pGun seam — sheathed at rest, drawn on swing by the
    // existing _pGun tick. window._playerLoadout exposes the loadout (mode/moves) for the
    // move layer. FP viewmodel mirrors the loadout slots (refill-7, _updateFpArchetype).
    if(!_pGun && window.autoEquipArchetypeLoadout){ try{ const _lo = window.autoEquipArchetypeLoadout({ THREE, code, body: m, sheathed: true }); if(_lo){ _pGun = _lo.hostWeapon; window._playerLoadout = _lo; } }catch(_){ _pGun = null; window._playerLoadout = null; } if(_pGun && window.WorldWeaponCustomizerUI) window.WorldWeaponCustomizerUI.applySaved(String(code || '').toLowerCase(), _pGun); }   // refill-8: saved weapon look rides the archetype 3P loadout too (facade mirrors it onto both slots)
    _pShieldKey = ''; _syncPlayerShield(m);
    window._playerCharacter = code;
  }).catch(function(e){ console.warn('[setPlayerCharacter] could not load', code, '— falling back to hero body', e && e.message);
    if(gen===_playerRigGen && !playerAvatar.children.length) _loadHero(_defaultHeroFile()); });
};
// map our state names to the model's clip names (Meshy: walking_man/running/clip0; robot: Walking/Running)
const _ALIAS = { Idle:['clip0','Idle','idle'], Walk:['walking_man','Walk','Walking'], Run:['running','Run','Running'],
  // combat one-shots — descriptive Meshy/Mixamo clip names matched by substring (e.g. TURTLE = Neon Valkyrie).
  flip:['flip','backflip','vault','parkour','handstand','roll','ual_ninjajump_start'],
  kick:['kick','roundhouse','high_kick','sweep','flying'],
  heavy:['heavy','spin_kick','double_kick','power','special','cast','ual_sword_heavy_combo'],
  attack1:['roundhouse','flying','high_kick','kick','attack1','ual_sword_regular_a'] };
function _clip(name){
  if(name==='Idle') return _pc.idle; if(name==='Walk') return _pc.walk; if(name==='Run') return _pc.run;   // resolved locomotion set
  const aliases=(_ALIAS[name]||[name]).map(s=>s.toLowerCase());
  const keys=Object.keys(playerClips);
  for(const k of keys){ if(aliases.includes(k.toLowerCase())) return playerClips[k]; }   // exact
  for(const k of keys){ const kl=k.toLowerCase(); if(aliases.some(a=>kl.includes(a))) return playerClips[k]; }  // substring: Meshy "Armature|walking_man|baselayer"
  return null;
}
// (setPlayerAnim removed 2026-09-25: its "no idle clip → fade walk out, playerAction=null" branch is what
//  deactivated every action and dropped the skeleton into its bind/T-pose. Locomotion is now the weight
//  blend in _updatePlayerLoco, which always keeps a full-weight pose.)
addEventListener('keydown', e=>{ if(e.code==='KeyV') thirdPerson=!thirdPerson; });

// ═══ COMBAT — player attack moves, flips & signature VFX projectiles ═══════════════════════
// Left-click = basic combo (attack1↔attack2) · R = signature special (+VFX) · Q = flip/dodge.
// Rigged bodies play real clips; static-body agents (SHADDAI/NEXUS/QUILL) fire VFX + a quick
// procedural lunge/flip so the move still reads (spec §4 fallback).
let _pAttackUntil = 0, _pComboFlip = false, _pTween = null;
let _pWeaponUntil = 0;   // lane06r7: 3P weapon draw window — attack one-shots only (flip/roll/jump/sit must not draw)
// r3 combo chain + hit-frame damage sync: basic attacks chain attack1 -> attack2 -> heavy finisher
// while presses land inside the chain window; damage lands at the clip's first hit frame (library
// meta hitTimes), not at the click. Damage numbers unchanged.
let _pComboStep = 0, _pComboWindowUntil = 0; const _pendingHits = [];
let _fpFireAt = -1, _fpFireUntil = -1;   // laser-gun beam window (set by playerBasicAttack, aligned to the hit frame)
let _beamAimPt = null, _beamAimHit = false;   // lane05r6: beam visual endpoint (world point on the struck surface; full-range point + no impact on a miss)
function _clipHitDelay(clipKey, timeScale){
  const lib = _AGENT_LIB_ATTACKS[clipKey]; const meta = lib ? _weaponPhaseMeta() : null;
  if(meta && window.attackPhaseFor){ const p = window.attackPhaseFor(meta, lib, 0); if(p && p.windup > 0) return (p.windup + Math.min(0.06, p.strike || 0)) / (timeScale || 1); }
  return 0.18;
}
function _scheduleHit(delayS, fn){ _pendingHits.push({ at: clock.elapsedTime + Math.max(0, delayS), fn }); }
function _processPendingHits(){ const now = clock.elapsedTime; for(let i = _pendingHits.length - 1; i >= 0; i--){ if(now >= _pendingHits[i].at){ const h = _pendingHits.splice(i, 1)[0]; try{ h.fn(); }catch(_){} } } }
function _typingNow(){ return /input|textarea|select/i.test((document.activeElement||{}).tagName||''); }
// PLAYER CONTROLLER events -> one-shot clips (resolved by playPlayerOnce; no-op if the rig lacks them)
function _onPctlEvents(evs){
  for (let i=0;i<evs.length;i++){ const e=evs[i];
    if (e.type==='jump' || e.type==='doubleJump') playPlayerOnce('ual_NinjaJump_Start', {timeScale:1.4});
    else if (e.type==='hardLand') playPlayerOnce('ual_Hit_Knockback', {timeScale:1.3});
    else if (e.type==='land' && e.impact > 6 && e.impact <= 12) playPlayerOnce('ual_NinjaJump_Land', {timeScale:1.3});
    else if (e.type==='roll') playPlayerOnce('ual_Slide_Start', {timeScale:1.2});
    else if (e.type==='rollEnd') playPlayerOnce('ual_Slide_Exit', {timeScale:1.4});
    else if (e.type==='climb') { const a = playerClips['ual_ClimbUp_1m']; const d = a && a.getClip() ? a.getClip().duration : 0.6; playPlayerOnce('ual_ClimbUp_1m', {timeScale: d/0.6}); }
  }
}
function playPlayerOnce(clipName, opts){
  opts = opts||{};
  // resolve exact name first, else fall through to alias/substring match (descriptive Meshy clip names).
  const a = playerClips[clipName] || _clip(clipName); if(!a || !playerMixer) return 0;
  if(a===_pc.idle || a===_pc.walk || a===_pc.run) return 0;   // never hijack a locomotion layer as a one-shot
  const dur = (a.getClip() && a.getClip().duration) || 0.6;
  if(_pOneShot && _pOneShot!==a) _pOneShot.fadeOut(0.1);    // locomotion layers are NOT faded: _updatePlayerLoco scales them by (1 - one-shot weight)
  a.reset(); a.setLoop(THREE.LoopOnce,1); a.clampWhenFinished=false;
  a.setEffectiveTimeScale(opts.timeScale||1).setEffectiveWeight(1).fadeIn(0.07).play();
  playerAction = a; _pOneShot = a;
  _pAttackUntil = clock.elapsedTime + dur/(opts.timeScale||1) - 0.07;   // hold off movement-anim until it ends
  if(/^(attack1|attack2|heavy|kick|combo|aimfire)$/.test(clipName)) _pWeaponUntil = _pAttackUntil;   // lane06r7 + refill-5: draw only for attack clips (aimfire included for the flag-gated player finisher prep)
  return dur;
}
// Interaction poses (2026-11-30 animations polish): pickup/storage/forge/work actions use the existing
// UAL work clips. Visual only — grants, prices, damage and use timing stay with their owning systems.
const _PLAYER_INTERACTIONS = { pickup: 'ual_Farm_Harvest', harvest: 'ual_Farm_Harvest', storage: 'ual_Chest_Open', storageOpen: 'ual_Chest_Open', chest: 'ual_Chest_Open', forge: 'ual_TreeChopping_Loop', forgeWork: 'ual_TreeChopping_Loop', work: 'ual_TreeChopping_Loop', plant: 'ual_Farm_PlantSeed', water: 'ual_Farm_Watering', carry: 'ual_Walk_Carry_Loop', consume: 'ual_Consume', use: 'ual_Consume' };
function _playPlayerInteraction(kind, opts){
  opts = opts || {};
  const clip = _PLAYER_INTERACTIONS[kind]; if(!clip) return 0;
  if(opts.requireSlow){ const sp = Math.hypot(_vel.x, _vel.z); if(sp > 14) return 0; }   // sprint-through pickups keep the item fly-to-hand read; slow approaches get the bend/reach
  return playPlayerOnce(clip, { timeScale: opts.timeScale || (kind === 'pickup' || kind === 'harvest' ? 1.5 : 1.15) });
}
window.__playPlayerInteraction = _playPlayerInteraction;
// ═══ UNIFIED CONTROL SCHEME (2026-07-09) — remap from LMB-combo/R-special/Q-flip ════════════
// Q = PROJECTILE (fire the agent's signature VFX bolt) · F = FLIP (rigged flip clip; SHADDAI=fly;
// others no-op) · K = KICK (rigged kick clip; others no-op) · E = building/agent interact
// (SHADDAI: E = SECOND projectile) · WASD move · L learn. Boneless single-mesh agents (SHADDAI/
// NEXUS/QUILL) have no skeletal clips → flip/kick gracefully no-op (SHADDAI's F becomes a fly).
//
// character → signature projectile. vfx: glow(Oracle,PURPLE)/blast(SHADDAI,NEXUS)/feather(Quill)/orb.
//   glide:true → boneless glide locomotion (skip step-bob, forward lean + hover). (SHADDAI, NEXUS)
//   e2 → SHADDAI's SECOND projectile fired on E (he's the only agent with two).
// 2026-10-23: every council body is rigged now (library clips baked in), so all seven punctuate Q with their 'heavy' clip
// (playPlayerOnce falls back to the procedural lunge if a rig lacks it).
const _SIGNATURE = {
  // ORACLE Q = PURPLE blast bolt (oracle-glow prop tinted purple via sig.color). (2026-07-09)
  ORACLE:{vfx:'glow',clip:'heavy',color:0x9b30ff}, SHADDAI:{vfx:'blast',clip:'heavy',color:0xffcf4a,glide:true,e2:{vfx:'orb',color:0xffe27a}},
  // QUILL = "floating scholar" glide (owner-approved 2026-07-09): boneless glide like SHADDAI/NEXUS,
  // but with a slightly UPRIGHT lean + a subtle page-flutter idle sway. glideStyle:'scholar' selects it.
  QUILL:{vfx:'feather',clip:'heavy',color:0xb98cff,glide:true,glideStyle:'scholar'},  ZEROX:{vfx:'orb',clip:'heavy',color:0x27e0ff},
  TURTLE:{vfx:'orb',clip:'heavy',color:0x1fd6c4},  PIKADON:{vfx:'orb',clip:'heavy',color:0xff5a6e},
  // NEXUS shares SHADDAI's 'blast' snowball projectile (both are the "creator/source" pair) + glides. (2026-07-09)
  VILLAIN:{vfx:'orb',clip:'heavy',color:0xff2a4d}, NEXUS:{vfx:'blast',clip:'heavy',color:0x34e5b0,glide:true},
};
// Return the active player's signature entry (or a sane default).
function _playerSig(){ const s = _SIGNATURE[(window._playerCharacter||'').toUpperCase()]; if(s) return s; const d = (window.WorldOperatives && window.WorldOperatives.def) ? window.WorldOperatives.def(window._playerCharacter || '') : null; return {vfx:'orb',clip:null,color:(d && d.color) || 0x9fb0e0}; }   // archetype Q orb carries the operative colour (presentation only)
window.__playerHP = 100; let _dragonKB = null, _shakeT = 0, _shakeI = 0;
// Parry wiring (2026-11-30): a combat-core fighter mirrors the equipped shield's block raise and
// classifies incoming blocked hits. Its 'hit' event with parried:true (hit inside the parry
// window of a fresh raise) spawns the parry outcome FX + PARRY text. Presentation only: damage
// resolution stays with WorldGear.absorb exactly as before — no damage/HP/timing numbers change.
let _parryFighter = null, _parryFxFired = false;
function _parryRaise(){ const f = _parryFighter; if(!f) return; try{ f.input('release-block'); f.input('block'); }catch(_){} }
function _parryFighterGet(){
  if(_parryFighter) return _parryFighter;
  if(!window.WorldCombatCore || !window.WorldCombatCore.create) return null;
  try{
    _parryFighter = window.WorldCombatCore.create({});
    _parryFighter.on('hit', function(h){
      if(!h || !h.parried) return;
      _parryFxFired = true;
      if(window.__hitfx && window.__hitfx.text){ try{ window.__hitfx.text('PARRY', playerPos); }catch(_){} }
      const pfx = _attackFx(); if(pfx && pfx.spawnOutcome && playerPos) pfx.spawnOutcome({ outcome: 'parry', x: playerPos.x, y: playerPos.y, z: playerPos.z, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 });
    });
    _parryRaise();
  }catch(_){ _parryFighter = null; }
  return _parryFighter;
}
window.__parryDebug = function(){ const f = _parryFighter; return { wired: !!f, state: f ? f.state() : null }; };
window.__dragonShake = function(i, d){ _shakeI = Math.max(_shakeI, i || 0.4); _shakeT = Math.max(_shakeT, d || 0.3); };
window.__onDragonHit = function(dmg, kind, info){
  if(window.WorldDodge && window.WorldDodge.blocks(kind || 'dragon')){ if(window.__hitfx && window.__hitfx.text) { try{ window.__hitfx.text('DODGE', playerAvatar && playerAvatar.position); }catch(_){} } const _dfx = _attackFx(); if(_dfx && _dfx.spawnOutcome && playerPos) _dfx.spawnOutcome({ outcome: 'dodge', x: playerPos.x, y: playerPos.y, z: playerPos.z, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 }); return; }   // i-frames of the dodge roll
  if(window.__combatCore){   // ORPHANS (?combat=1): the core owns parry / block / hitstun / knockback for combat damage. A dodged or parried hit never reaches the HP below; a blocked hit arrives reduced; a guard break arrives full. Core death forces the existing death path via __playerHP.
    var _cr = window.__combatCore.hit({ dmg: dmg, kind: kind || 'dragon', dir: (info && info.knockback) ? { x: info.knockback.x, z: info.knockback.z } : { x: 0, z: 0 } });
    if(!_cr.applied) return;
    dmg = _cr.dmg; info = { knockback: _cr.knockback };
    if(_cr.state === 'dead') window.__playerHP = 0;
  }
  const _dmgIn = dmg;
  _parryFxFired = false;
  { const _pf = _parryFighterGet(); if(_pf && _pf.state() === 'block'){ try{ _pf.hit({ dmg: _dmgIn, kind: kind || 'melee' }); }catch(_){} } }   // parry classify only; damage below unchanged
  if(window.WorldGear){ try{ dmg = window.WorldGear.absorb(dmg); }catch(_){} }   // ARMORY: shields reduce / the aegis barrier soaks
  const _blocked = dmg < _dmgIn;
  if(_blocked){ _shieldBlockUntil = clock.elapsedTime + 0.35; _syncPlayerShield(); if(_pShield) _pShield.update(0, 'block'); _playPlayerCombatReaction('block'); if(!_parryFxFired){ if(window.__hitfx && window.__hitfx.text){ try{ window.__hitfx.text('BLOCK', playerPos); }catch(_){} } const _bfx = _attackFx(); if(_bfx && _bfx.spawnOutcome && playerPos) _bfx.spawnOutcome({ outcome: 'block', x: playerPos.x, y: playerPos.y, z: playerPos.z, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 }); } _parryRaise(); }
  if(window.WorldGadgets && window.WorldGadgets.absorb){ try{ dmg = window.WorldGadgets.absorb(dmg); }catch(_){} }   // HOLOWALL: sheet-item barrier soaks after the armory shield
  if(!(dmg > 0)) return;
  if(window.__campfire){ try{ window.__campfire.hurt(); }catch(_){} }   // no fire-healing for 3 s after a hit
  if(window.__hitfx){ try{ const kb = info && info.knockback; window.__hitfx.hurt(dmg, kb ? { dx: -kb.x, dz: -kb.z } : null); }catch(_){} }   // red edge + direction arc
  window.__playerHP = Math.max(0, window.__playerHP - dmg);
  _playPlayerCombatReaction(window.__playerHP <= 0 ? 'death' : _blocked ? 'block' : 'hit');
  if(info && info.knockback) { const _kbK = (window.WorldGadgets && window.WorldGadgets.knockbackScale) ? window.WorldGadgets.knockbackScale() : 1; _dragonKB = { x: info.knockback.x * _kbK, z: info.knockback.z * _kbK, t: 0.35 }; }
  window.__dragonShake(kind === 'stagger' ? 0.25 : 0.6, 0.35);
  if(window.__playerHP <= 0){ if(window.WorldSurvival){ window.WorldSurvival.die('dragon'); } else { window.__playerHP = 100; if(window.__dragons && window.__dragons.clearStatus) window.__dragons.clearStatus(); const c = window.WORLD_LAYOUT.stations[0].pos; _safePlayerSpawn({ x: c[0], z: c[1], face: { x: 0, z: 0 }, kind: 'station' }); if(window.__toast) window.__toast('Downed — back at Central Station'); } }   // wave1 fix 6: this fallback death path had the same 2D-teleport bug as WorldSurvival.respawn — y now sampled from the terrain at Central Station
};
function playerBasicAttack(){
  if(window.__combatCore && !window.__combatCore.input('light')) return;   // ORPHANS (?combat=1): the core gates the swing — hitstun, stamina and buffering live there; a rejected swing plays no clip and lands no hit
  if(window.__weapons) window.__weapons.onAttack();   // ORPHANS (?weapons=1): draw the player's weapon on attack; it sheathes after 3 s idle (weapons boot owns the timer)
  const now = clock.elapsedTime;
  if(window._playerLoadout && window._playerLoadout.kind === 'council' && _pGun && _pGun.setMode) _pGun.setMode(window._playerLoadout.signatureSlot || 'melee');   // council loadout: basic chain presents the signature slot (presentation only; hit scheduling below unchanged)
  if(window._playerLoadout && window._playerLoadout.kind === 'archetype' && _pGun && _pGun.setMode) _pGun.setMode('melee');   // archetype loadout: basic chain presents the melee slot (presentation only; hit scheduling below unchanged)
  if(now > _pComboWindowUntil) _pComboStep = 0;
  const chain = ['attack1', 'attack2', 'heavy'], ts = _pComboStep === 2 ? 1.05 : 1.15;
  let which = chain[_pComboStep];
  if(_pComboStep === 2 && _playerAimFireFinisherOn() && _isNexusPlayer()) which = _ensurePlayerAimFireClip() ? 'aimfire' : 'heavy';   // refill-5 prep: default off; flag-on NEXUS finisher only, heavy fallback keeps timing if the fill has not landed
  const dur = playPlayerOnce(which, { timeScale: ts });
  if(!dur){ _pTween = { t: 0, dur: 0.3, kind: 'lunge' }; _pWeaponUntil = now + 0.3; }   // lane06r7: boneless lunge fallback still draws for the swing
  _pComboStep = (_pComboStep + 1) % 3;
  _pComboWindowUntil = now + (dur ? dur / ts : 0.3) + 0.25;   // next press inside the window advances the chain
  _fpFireAt = now + (dur ? _clipHitDelay(which, ts) : 0.12); _fpFireUntil = _fpFireAt + 0.14;   // laser-gun beam window rides the same hit frame
  if(_hoverCombat && hover && hover.isRiding && hover.isRiding()){ const _hc = _hoverCombatCtx(); _hoverCombat.startStrike({ hitDelay: Math.max(0.05, _fpFireAt - now), comboStep: _pComboStep, airborne: _hc.airborne, speedMS: _hc.speedMS, yawRate: _hc.yawRate, boosting: _hc.boosting, side: _playerBasicLimb() === 'left' ? 'L' : 'R' }); }   // hover combat: swing presentation synced to this same hit frame (damage below unchanged)
  if(_swimCombat && _swimming){ const _sc = _swimCombatCtx(); _swimCombat.startStrike({ hitDelay: Math.max(0.05, _fpFireAt - now), comboStep: _pComboStep, state: _sc.state, speedMps: _sc.speedMps, side: _playerBasicLimb() === 'left' ? 'L' : 'R' }); }   // swim combat: water strike synced to this same hit frame (damage below unchanged)
  _beamAimPt = null; _beamAimHit = false;   // lane05r6: endpoint re-aimed by the hit fn below before the beam shows
  // VFX: cleave arc + cast circle scheduled on the same hit frame (visual only; damage path unchanged).
  { const fx = _attackFx(); if(fx){ const _pa = _fpAgent() || String(window._playerCharacter || '').toLowerCase(); if(_pa === 'pikadon' && which === 'heavy' && fx.spawnHammerSmash) fx.spawnHammerSmash({ x: playerPos.x + fwd.x * 0.9 * V4_U, y: playerPos.y, z: playerPos.z + fwd.z * 0.9 * V4_U, yaw: Math.atan2(fwd.x, fwd.z), agent: _pa, windup: Math.max(0.08, _fpFireAt - now), strike: 0.18, recover: 0.55, scale: 1.6 }); else fx.spawnCleave({ x: playerPos.x, y: playerPos.y, z: playerPos.z, yaw: Math.atan2(fwd.x, fwd.z), element: _spellElement() || undefined, agent: _pa, windup: Math.max(0.08, _fpFireAt - now), strike: 0.16, recover: 0.3, scale: (which === 'heavy' || which === 'aimfire') ? 1.6 : 1.1, arcDir: window.WorldCombatMoves ? window.WorldCombatMoves.attackMoveFor(_pComboStep, { heavy: which === 'heavy' || which === 'aimfire', airborne: !!(_pctlActive && _pctlOut && (_pctlOut.state === 'airborne' || _pctlOut.state === 'jumpStart')) }).arcDir : 1 }); } }   // combat-moves: combo steps alternate the sacred-geometry sweep; PIKADON heavy reads as hammer smash (visual only)
  if(window.__combatCore) return;   // ORPHANS (?combat=1): the hit lands from the core 'active' event at the right moment with the core's damage — the scheduled fan-out below is the no-flag path
  _scheduleHit(dur ? _clipHitDelay(which, ts) : 0.12, function(){
    const _ho = _hitOrigin();   // playerPos-based: playerAvatar.position is stale in first person (avatar hidden, position only set in 3rd-person)
    let _bd = null; if(_isNexusPlayer()){ _bd = new THREE.Vector3(); camera.getWorldDirection(_bd); }   // lane05r4: one true camera dir for every beam test below (pitch included)
    const _oT = {}, _oD = {}, _oW = {}, _oM = {};   // lane05r6: beamHit outs carry each class's visual entry distance (damage/range/radii unchanged)
    if(window.__titans){ if(_bd && window.__titans.beamHit) window.__titans.beamHit(_beamOrigin(), _bd, 32*V4_U, 12, _oT); else window.__titans.meleeHit(_ho, fwd, 6*V4_U, 12); }   // lane05r4: NEXUS beam hitscan vs titans (dmg 12 unchanged); melee fallback where beamHit is absent
    if(window.__dragons){ if(_bd && window.__dragons.beamHit) window.__dragons.beamHit(_beamOrigin(), _bd, 32*V4_U, 12, undefined, _oD); else window.__dragons.meleeHit(_ho, fwd, 6*V4_U, 12); } if(window.__wildlife){ if(_bd && window.__wildlife.beamHit) window.__wildlife.beamHit(_beamOrigin(), _bd, 32*V4_U, 12, _oW); else window.__wildlife.meleeHit(_ho, fwd, 3*V4_U, 12); }   // lane05r4: same for dragons; lane05r5: wildlife on the beam too (dmg 12 unchanged), melee fallback where beamHit is absent
    let _mobHits = 0;
    if(_isNexusPlayer() && window.__mobs && window.__mobs.beamHit){ _mobHits = window.__mobs.beamHit(_beamOrigin(), _bd, 32*V4_U, 14, _oM); }   // lane05r: the laser beam resolves on its own 3D hitscan line (eye origin, true camera dir), not the melee cone; dmg unchanged
    else if(window.__mobs) _mobHits = window.__mobs.meleeHit(_ho, fwd, 5*V4_U, 14); _attackFlash();   // flash at contact, synced with the damage moment
    if(_mobHits > 0) _applyWeaponStatusOnHit(_ho, _bd ? 32 : 6);   // customization status lands on the same contact frame (ice freeze 1s; burn read)
    if(window.__castleDeep){ if(_bd && window.__castleDeep.beamHit) window.__castleDeep.beamHit(_beamOrigin(), _bd, 32*V4_U, 14, _oM); else window.__castleDeep.meleeHit(_ho, fwd, 5*V4_U, 14); }   /* castle-deep lane: the serpent takes the same hits */
    if(_bd){ const _bo = _beamOrigin(); let _be = Infinity; [_oT, _oD, _oW, _oM].forEach(function(o){ if(o.entry != null && o.entry < _be) _be = o.entry; }); _beamAimHit = _be !== Infinity; const _dist = _beamAimHit ? _be : 32*V4_U; _beamAimPt = { x: _bo.x + _bd.x*_dist, y: _bo.y + _bd.y*_dist, z: _bo.z + _bd.z*_dist }; }   // lane05r6: visual endpoint = nearest struck surface across classes; a miss runs to full range with no impact glow
  });
}

// ── Shift+click = HEAVY (?combat=1 only): the core's heavy attack (30 dmg, 22 stamina) with the
// rig's 'heavy' clip. The hit itself lands from the core 'active' event, like the light combo. ──
function playerHeavyAttack(){ if(!window.__combatCore || !window.__combatCore.input('heavy')) return;
  if(window.__weapons) window.__weapons.onAttack();
  if(!playPlayerOnce('heavy',{timeScale:1})) _pTween={t:0,dur:0.35,kind:'lunge'}; }

// ── NEXUS laser gun: first-person viewmodel + 3rd-person player weapon (owner 2026-11-28) ──────────
// FP: a camera-child viewmodel of the same laser gun (world-weapons buildNexus) at the lower-right of
// the screen; its beam fires down the view direction on the combo hit frame (_fpFireAt.._fpFireUntil).
// 3P: the gun attaches to the player body (drawn while attacking, back-holstered otherwise).
// Combo chain + hit-frame damage are camera-mode independent (playerBasicAttack + _hitOrigin).
let _fpGun = null, _pGun = null, _fpGunAgent = null;
let _pShield = null, _pShieldKey = '', _shieldBlockUntil = -1;
function _syncPlayerShield(body){
  const m = body || (playerAvatar && playerAvatar.children && playerAvatar.children[0]);
  const eq = window.WorldGear && window.WorldGear.state ? window.WorldGear.state().equipped : {};
  const kind = eq && eq.shield ? eq.shield : '';
  const key = kind + '|' + (m ? 'body' : 'none') + '|' + String(window._playerCharacter || '');
  if(key === _pShieldKey) return _pShield;
  _pShieldKey = key;
  if(_pShield && _pShield.group && _pShield.group.parent) _pShield.group.parent.remove(_pShield.group);
  _pShield = null;
  if(kind && m && window.buildShield && window.attachShield){
    try{ const sh = window.buildShield({ THREE, kind }); if(window.attachShield(sh, m, { hand: 'left' })) _pShield = sh; }catch(_){ _pShield = null; }
  }
  if(kind){ _parryFighterGet(); _parryRaise(); }   // fresh shield raise opens the parry window
  return _pShield;
}
function _playPlayerCombatReaction(kind){
  if(kind === 'block' && _hoverCombat && hover && hover.isRiding && hover.isRiding()) _hoverCombat.startBlock(); if(kind === 'block' && _swimCombat && _swimming) _swimCombat.startBlock();   // swim combat: shield raise in water   // hover combat: shield raise on the board (clip below is overridden by the rider solve while riding)
  if(!playerMixer) return;
  if(kind === 'death'){ playPlayerOnce('ual_Lie_Down', { timeScale: 1.1 }); return; }
  if(clock.elapsedTime < _pAttackUntil) return;   // never steal the strike pose mid-swing
  if(kind === 'block') playPlayerOnce('ual_Sword_Block', { timeScale: 1.25 });
  else if(kind === 'hit') playPlayerOnce('ual_Hit_Knockback', { timeScale: 1.3 });
}
function _isNexusPlayer(){ return (window._playerCharacter || '').toUpperCase() === 'NEXUS'; }
function _fpAgent(){ const c = (window._playerCharacter || '').toLowerCase(); return (window.WEAPON_AGENTS && window.WEAPON_AGENTS.indexOf(c) >= 0) ? c : null; }   // lane05: FP viewmodel for every council weapon (was NEXUS-only); FORGE archetypes resolve through _fpArchetype below (refill-7)
const _FP_POSES = {   // camera-space poses per weapon; nexus pose unchanged from the 2026-11-28 laser-gun pass
  nexus:   { pos: [0.24, -0.22, -0.5],  rot: [-Math.PI / 2, -0.02, 0],      scale: 0.55 },
  zerox:   { pos: [0.27, -0.25, -0.45], rot: [-Math.PI / 2 + 0.3, -0.18, 0.12], scale: 0.5 },
  pikadon: { pos: [0.27, -0.24, -0.45], rot: [-Math.PI / 2 + 0.2, -0.12, 0.08], scale: 0.5 },
  oracle:  { pos: [0.26, -0.26, -0.45], rot: [-Math.PI / 2 + 0.35, -0.1, 0.05], scale: 0.45 },
  turtle:  { pos: [0.27, -0.24, -0.45], rot: [-Math.PI / 2 + 0.25, -0.12, 0.08], scale: 0.5 },
  quill:   { pos: [0.26, -0.24, -0.45], rot: [-Math.PI / 2 + 0.3, -0.15, 0.1],  scale: 0.5 },
  shaddai: { pos: [0.22, -0.24, -0.5],  rot: [0, -0.08, 0],                  scale: 0.35 }   // palm sigil faces the camera (no blade-forward pitch); lane05 frame read: 0.7 filled the quadrant
};
function _fpGunState(){ const t = clock.elapsedTime; return t < _fpFireAt ? (t > _fpFireAt - 0.35 ? 'charge' : 'drawn') : (t <= _fpFireUntil ? 'attack' : 'drawn'); }
// ── Archetype FP viewmodels (2026-12-01 refill-7) ───────────────────────────────────────────
// FORGE-* players mirror the council camera-child mechanics exactly: same hit-frame fire
// window (_fpGunState, set by playerBasicAttack for every character), same cast-pose
// offsets, same depthTest/renderOrder treatment. The weapons build from the archetype
// loadout (buildCharacterLoadout) so BOTH slots exist — FP presents the slot the 3P
// loadout presents (basic chain = melee, Q = projectile). Presentation only: no timing,
// damage, or cooldown number is read or changed here; loadouts stay PROPOSAL/unlocked:false.
function _fpArchetype(){ const code = window._playerCharacter || ''; if(!window.loadoutIdForHostCode || !window.archetypeAttackProfileFor) return null; const id = window.loadoutIdForHostCode(code); return (id && window.archetypeAttackProfileFor(code)) ? id : null; }   // FORGE-* -> archetype loadout id; council/unknown -> null (namespaces never merge)
const _FP_ARCH_POSES = {   // camera-space scale per archetype slot weapon (from measured weapon heights); signature slots are right-hand, counterpart slots left-hand
  vanguard:       { melee: 0.5,  projectile: 0.45 },
  ghost:          { melee: 0.58, projectile: 0.45 },
  artisan:        { melee: 0.5,  projectile: 0.42 },
  'oracle-forge': { melee: 0.45, projectile: 0.32 },
  'street-deity': { melee: 0.48, projectile: 0.5 },
  'gaia-link':    { melee: 0.32, projectile: 0.45 },
  psionic:        { melee: 0.42, projectile: 0.45 },
  harvester:      { melee: 0.3,  projectile: 0.45 }
};
function _fpArchPose(id, slot, hand){ const s = (_FP_ARCH_POSES[id] && _FP_ARCH_POSES[id][slot]) || 0.45; return hand === 'left' ? { pos: [-0.26, -0.25, -0.48], rot: [-Math.PI / 2 + 0.28, 0.14, -0.08], scale: s } : { pos: [0.26, -0.25, -0.48], rot: [-Math.PI / 2 + 0.28, -0.14, 0.08], scale: s }; }
let _fpArch = null;   // { id, loadout, slot } — camera-child archetype viewmodels, one per slot
function _updateFpArchetype(dt, arch, show){
  if(_fpArch && _fpArch.id !== arch){ try{ camera.remove(_fpArch.loadout.melee.group); camera.remove(_fpArch.loadout.projectile.group); }catch(_){} _fpArch = null; }   // character switch: retire both slot viewmodels
  if(show && arch && !_fpArch && window.buildCharacterLoadout){
    try{ const lo = window.buildCharacterLoadout({ THREE, character: arch });
      ['melee', 'projectile'].forEach(function(slot){ const w = lo[slot], pose = _fpArchPose(arch, slot, lo.specs[slot].hand);
        w.group.position.set(pose.pos[0], pose.pos[1], pose.pos[2]); w.group.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]); w.group.scale.setScalar(pose.scale);
        w.userData = w.userData || {}; w.userData.basePose = { pos: pose.pos.slice(), rot: pose.rot.slice() };   // FP cast-pose offsets ride on this base
        w.group.traverse(function(o){ if(o.isMesh){ o.frustumCulled = false; o.renderOrder = 999; if(o.material) o.material.depthTest = false; } });
        w.group.visible = false; camera.add(w.group); });
      if(window.WorldWeaponCustomizerUI){ const _ca = String(window._playerCharacter || '').toLowerCase(); window.WorldWeaponCustomizerUI.applySaved(_ca, lo.melee); if(lo.projectile !== lo.melee) window.WorldWeaponCustomizerUI.applySaved(_ca, lo.projectile); }   // refill-8: saved weapon look rides both archetype FP slot viewmodels
      _fpArch = { id: arch, loadout: lo, slot: null };
    }catch(_){ _fpArch = null; }
  }
  if(!_fpArch) return;
  const slot = (window._playerLoadout && window._playerLoadout.kind === 'archetype' && window._playerLoadout.mode === 'projectile') ? 'projectile' : (window._playerLoadout && window._playerLoadout.kind === 'archetype' ? 'melee' : (window.archetypeSignatureSlotFor ? window.archetypeSignatureSlotFor(_fpArch.id) : 'melee'));   // FP presents the slot the 3P loadout presents (basic=melee, Q=projectile)
  _fpArch.slot = slot;
  const w = _fpArch.loadout[slot], other = _fpArch.loadout[slot === 'melee' ? 'projectile' : 'melee'];
  if(other && other !== w) other.group.visible = false;
  w.group.visible = show;
  if(show){ w.update(dt, _fpGunState());   // same hit-frame fire window as the council viewmodel (visual only)
    if(window.WorldAttackFx && w.userData && w.userData.basePose){ const bp = w.userData.basePose, t = clock.elapsedTime, st = _fpGunState();
      const t01 = st === 'charge' ? Math.max(0, Math.min(1, 1 - (_fpFireAt - t) / 0.35)) : st === 'attack' ? Math.max(0, Math.min(1, (t - _fpFireAt) / 0.14)) : 1;
      const cp = window.WorldAttackFx.castPose(st === 'charge' ? 'windup' : st === 'attack' ? 'strike' : 'recover', t01);
      w.group.position.set(bp.pos[0] + cp.twist * 0.012, bp.pos[1] + cp.raise * 0.03 - cp.dip * 0.008, bp.pos[2] - cp.thrust * 0.055 + cp.raise * 0.015);
      w.group.rotation.set(bp.rot[0] + cp.dip * 0.14 - cp.thrust * 0.09, bp.rot[1] + cp.twist * 0.06, bp.rot[2]); } }
}
function _updateFpViewmodel(dt){
  const _fa = _fpAgent();
  const show = !!_fa && !thirdPerson && !_spawnBusy && !veh.mode && !_rideOn() && !(_rodPose && _rodPose.visible);   // fishing rod takes the hand while fishing
  if(_fpGun && _fpGunAgent !== _fa){ try{ camera.remove(_fpGun.group); }catch(_){} _fpGun = null; _fpGunAgent = null; }   // character switch: retire the old viewmodel
  if(show && !_fpGun && window.buildAgentWeapon){
    try{ _fpGun = window.buildAgentWeapon({ THREE, agent: _fa });
      const _pose = _FP_POSES[_fa] || _FP_POSES.nexus;
      _fpGun.group.position.set(_pose.pos[0], _pose.pos[1], _pose.pos[2]); _fpGun.group.rotation.set(_pose.rot[0], _pose.rot[1], _pose.rot[2]); _fpGun.group.scale.setScalar(_pose.scale);
      _fpGun.userData = _fpGun.userData || {}; _fpGun.userData.basePose = { pos: _pose.pos.slice(), rot: _pose.rot.slice() };   // FP cast-pose offsets ride on this base
      if(_fpGun.beamLength !== undefined) _fpGun.beamLength = 60;   // camera-space metres: beam reaches ~33 world units toward the crosshair (NEXUS only)
      _fpGun.group.traverse(function(o){ if(o.isMesh){ o.frustumCulled = false; o.renderOrder = 999; if(o.material) o.material.depthTest = false; } });
      camera.add(_fpGun.group); _fpGunAgent = _fa;
      if(window.WorldWeaponCustomizerUI) window.WorldWeaponCustomizerUI.applySaved(_fa, _fpGun);   // saved weapon look rides the viewmodel too
    }catch(_){ _fpGun = null; _fpGunAgent = null; }
  }
  if(_fpGun){ _fpGun.group.visible = show; if(show){ if(_fpGun.setBeamAim){ if(_beamAimPt) _fpGun.setBeamAim(_beamAimPt, _beamAimHit); else _fpGun.clearBeamAim(); } _fpGun.update(dt, _fpGunState()); if(_fpGun.trail) _fpGun.trail.visible = false;
    // FP cast feel: procedural windup raise/twist -> strike thrust -> recover settle (visual only).
    if(window.WorldAttackFx && _fpGun.userData && _fpGun.userData.basePose){ const bp = _fpGun.userData.basePose, t = clock.elapsedTime, st = _fpGunState();
      const t01 = st === 'charge' ? Math.max(0, Math.min(1, 1 - (_fpFireAt - t) / 0.35)) : st === 'attack' ? Math.max(0, Math.min(1, (t - _fpFireAt) / 0.14)) : 1;
      const cp = window.WorldAttackFx.castPose(st === 'charge' ? 'windup' : st === 'attack' ? 'strike' : 'recover', t01);
      _fpGun.group.position.set(bp.pos[0] + cp.twist * 0.012, bp.pos[1] + cp.raise * 0.03 - cp.dip * 0.008, bp.pos[2] - cp.thrust * 0.055 + cp.raise * 0.015);
      _fpGun.group.rotation.set(bp.rot[0] + cp.dip * 0.14 - cp.thrust * 0.09, bp.rot[1] + cp.twist * 0.06, bp.rot[2]); } } }   // lane05 frame read: QUILL ink trail is a swing-arc effect; the static FP viewmodel has no arc, so the ribbon collapsed into a blue slab
  const _arch = _fa ? null : _fpArchetype();
  _updateFpArchetype(dt, _arch, !!_arch && !thirdPerson && !_spawnBusy && !veh.mode && !_rideOn() && !(_rodPose && _rodPose.visible));   // refill-7: archetype FP viewmodels ride the same show gates as the council viewmodel
  if(_pGun){   // 3rd-person player gun follows the same fire window
    const t = clock.elapsedTime, firing = t >= _fpFireAt && t <= _fpFireUntil, swinging = t < _pWeaponUntil;
    if(swinging && !_pGun.drawn && window.drawWeapon) window.drawWeapon(_pGun);
    if(!swinging && _pGun.drawn && window.sheatheWeapon) window.sheatheWeapon(_pGun);
    if(_pGun.setBeamAim){ if(_beamAimPt) _pGun.setBeamAim(_beamAimPt, _beamAimHit); else _pGun.clearBeamAim(); }   // lane05r6: 3P beam ends on the same struck surface as the FP beam
    _pGun.update(dt, firing ? 'attack' : (swinging ? 'charge' : 'idle'));
  }
  _syncPlayerShield();
  if(_parryFighter){ try{ _parryFighter.step(dt); }catch(_){} }   // advance the parry-window timer with the frame
  if(_pShield) _pShield.update(dt, clock.elapsedTime < _shieldBlockUntil ? 'block' : 'idle');
}
window.__fpGunDebug = function(){ return { built: !!_fpGun, agent: _fpGunAgent, visible: !!(_fpGun && _fpGun.group.visible), beam: !!(_fpGun && _fpGun.beam && _fpGun.beam.visible), state: _fpGun ? _fpGun.state : null, thirdPerson, arch: _fpArch ? { id: _fpArch.id, slot: _fpArch.slot, visible: !!(_fpArch.slot && _fpArch.loadout[_fpArch.slot].group.visible), state: _fpArch.slot ? _fpArch.loadout[_fpArch.slot].state : null } : null }; };

// ── FISHING ROD first-person viewmodel (2026-11-30): consumes WorldFishingHost onRodPose poses
// (world-fishing-rod.js camera-space math) and draws grip->mid->tip segments + reel crank + line
// to the water point. Presentation only — fight rules/timing live in world-fishing.js.
let _rodPose = null, _fpRod = null;
function _rodSeg(mesh, a, b){
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.max(0.001, Math.hypot(dx, dy, dz));
  mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
}
function _buildFpRod(){
  const group = new THREE.Group();
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x2b3a42, roughness: 0.5, metalness: 0.3 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x27e0ff, roughness: 0.4, emissive: 0x0a3a44, emissiveIntensity: 0.8 });
  const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.016, 1, 6), rodMat);
  const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.011, 1, 6), tipMat);
  const reel = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.012, 6, 14), new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.35, metalness: 0.6 }));
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.85 }));
  group.add(seg1, seg2, reel, line);
  group.traverse(function(o){ if(o.isMesh || o.isLine){ o.frustumCulled = false; o.renderOrder = 999; if(o.material) o.material.depthTest = false; } });
  camera.add(group);
  return { group, seg1, seg2, reel, line };
}
function _updateFpRod(dt){
  const show = !!(_rodPose && _rodPose.visible) && !thirdPerson && !_spawnBusy && !veh.mode && !_rideOn();
  if(show && !_fpRod){ try{ _fpRod = _buildFpRod(); }catch(_){ _fpRod = null; } }
  if(!_fpRod) return;
  _fpRod.group.visible = show;
  if(!show) return;
  const p = _rodPose, g = p.grip, t = p.tip;
  const mid = [(g[0] + t[0]) / 2, (g[1] + t[1]) / 2 - (p.bend || 0) * 0.05, (g[2] + t[2]) / 2];
  _rodSeg(_fpRod.seg1, g, mid); _rodSeg(_fpRod.seg2, mid, t);
  _fpRod.reel.position.set(g[0] + 0.02, g[1] - 0.035, g[2] + 0.03); _fpRod.reel.rotation.z = p.crank || 0;
  const lp = _fpRod.line.geometry.attributes.position;
  lp.setXYZ(0, t[0], t[1], t[2]); lp.setXYZ(1, p.lineTo[0], p.lineTo[1], p.lineTo[2]); lp.needsUpdate = true;
}
window.__rodDebug = function(){ return { built: !!_fpRod, visible: !!(_fpRod && _fpRod.group.visible), phase: _rodPose ? _rodPose.phase : null, bend: _rodPose ? _rodPose.bend : null, thirdPerson }; };

// Weapon customization status seam (2026-12-01): the held weapon's customization
// spec (world-weapon-customization.js) is read at the CONTACT frame only — status
// never applies on input (realm-combat-timing: hits resolve on arrival). Ice
// freeze = exactly 1s through the mobs freezeNearest seam; burn surfaces its
// read through the existing hit-FX seam (tick damage stays combat-core-owned).
function _playerWeaponStatus(){
  const w = _pGun || _fpGun;
  if(w && window.WorldWeaponCustomization && window.WorldWeaponCustomization.statusOnHit) return window.WorldWeaponCustomization.statusOnHit(w);
  return null;
}
function _applyWeaponStatusOnHit(origin, rangeM){
  const spec = _playerWeaponStatus();
  if(!spec || !window.WorldWeaponCustomization || !window.WorldWeaponCustomization.applyStatusOnHit) return null;
  const r = window.WorldWeaponCustomization.applyStatusOnHit(window.__mobs || {}, origin, rangeM, spec);
  if(spec.type === 'burn'){ let bp = origin; try{ const ts = (window.__mobs && window.__mobs.targets) ? window.__mobs.targets() : []; let bd = rangeM * V4_U; ts.forEach(function(t){ if(!t.alive) return; const d = Math.hypot(t.x - origin.x, t.z - origin.z); if(d < bd){ bd = d; bp = { x: t.x, y: t.y, z: t.z }; } }); }catch(_){} const fx = _attackFx(); if(fx && fx.spawnHit) fx.spawnHit({ x: bp.x, y: bp.y, z: bp.z, element: 'fire', agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 }); if(window.__hitfx && window.__hitfx.text){ try{ window.__hitfx.text('BURN', bp); }catch(_){} } }
  return r;
}
// ORACLE staff customization seam: the staff owns style/projectile/colour spec
// (world-weapons.js); the host only reads it. Ice freeze = 1s (Israel 2026-11-30).
function _oracleStaffSpec(){
  if(String(window._playerCharacter || '').toUpperCase() !== 'ORACLE') return null;
  const w = _pGun || _fpGun;
  return (w && w.projectileSpec) ? w.projectileSpec() : null;
}
// ── Q = PROJECTILE — fire the current agent's signature bolt (+ a cast pose if the rig has one) ──
function playerProjectile(){
  const sig=_playerSig();
  if(window._playerLoadout && window._playerLoadout.kind === 'council' && _pGun && _pGun.setMode) _pGun.setMode('projectile');   // council loadout: Q presents the projectile slot for the cast (presentation only; bolt damage below unchanged)
  let _qClip = sig.clip;
  if(window._playerLoadout && window._playerLoadout.kind === 'archetype'){
    if(_pGun && _pGun.setMode) _pGun.setMode('projectile');   // archetype loadout: Q presents the projectile slot for the cast (presentation only; bolt damage below unchanged)
    const _pm = (window._playerLoadout.moves || []).find(function(m){ return m.slot === 'projectile'; });
    if(_pm) _qClip = _pm.clip;   // archetype cast punctuates with its projectile move clip (attack1/combo; bolt damage stays immediate below)
  }
  const staffSpec=_oracleStaffSpec();
  // rigged bodies punctuate the cast with their 'heavy' clip; boneless bodies get a tiny procedural lunge.
  if(!(_qClip && playPlayerOnce(_qClip))) _pTween={t:0,dur:0.32,kind:'lunge'};
  // VFX: elemental cast circle at the muzzle during the cast (visual only).
  { const fx = _attackFx(); if(fx){ const mz = _muzzle(); fx.spawnCastCircle({ x: mz.x, y: playerPos.y, z: mz.z, element: staffSpec ? staffSpec.element : (_spellElement() || undefined), agent: _fpAgent() || String(window._playerCharacter || '').toLowerCase(), dur: 0.5, radius: 1.6 }); } }
  fireSignatureVFX(sig);
  const _bh = window.__mobs ? window.__mobs.boltHit(_hitOrigin(), fwd, 32*V4_U, 16) : 0;   // Q bolt damages the first mob in line (playerPos origin — FP-safe)
  if(_bh > 0 && staffSpec && staffSpec.freezeSeconds > 0 && window.__mobs.freezeNearest) window.__mobs.freezeNearest(_hitOrigin(), 32, staffSpec.freezeSeconds);   // ice orb: freeze the struck mob for exactly the spec seconds (1)
  else if(_bh > 0) _applyWeaponStatusOnHit(_hitOrigin(), 32);   // non-staff bolts carry the held weapon's customization status on the same contact frame
  if(window.__castleDeep) window.__castleDeep.boltHit(_hitOrigin(), fwd, 32*V4_U, 16);   /* castle-deep lane */
}
// ── E (SHADDAI only) = SECOND projectile — he's the only agent with two attacks and no melee. ──
function playerProjectile2(){
  const sig=_playerSig(); if(!sig.e2) return false;
  _pTween={t:0,dur:0.32,kind:'lunge'};
  // fire the secondary bolt (own vfx/color) reusing the signature VFX pipeline.
  fireSignatureVFX({vfx:sig.e2.vfx||'orb', color:sig.e2.color||sig.color});
  return true;
}
// ── F = FLIP (rigged flip clip). SHADDAI = FLY (rise/float). Others without a flip clip: tiny hop no-op. ──
let _flyUntil = 0, _flyImpulse = 0;
function playerFlipOrFly(){ if(window.__dragons) window.__dragons.setPlayerInvulnerable(0.45);
  const code=(window._playerCharacter||'').toUpperCase();
  if(code==='SHADDAI'){ _flyUntil = clock.elapsedTime + 1.1; _flyImpulse = 1; return; }  // F = fly: brief buoyant rise/float
  if(playPlayerOnce('flip')) return;                       // rigged agents (TURTLE = Backflip / Parkour_Vault) play the real clip
  if(playerMixer) return;                                  // rigged but no flip clip → graceful no-op
  _pTween={t:0,dur:0.5,kind:'hop'};                        // boneless non-SHADDAI → tiny procedural hop
}
// ── K = KICK (rigged kick clip). TURTLE has several kicks (aliased into attack1). Others: no-op. ──
function playerKick(){
  // try common kick clip names first, then the aliased attack slot the loader mapped kicks into.
  const kicked = playPlayerOnce('kick',{timeScale:1.1}) || playPlayerOnce('attack1',{timeScale:1.1});  // TURTLE: roundhouse/high_kick → attack1 alias
  if(!kicked) return;   // no kick clip (boneless / non-kicking rig) → graceful no-op, no damage either
  _scheduleHit(_clipHitDelay('kick', 1.1), function(){   // damage at the kick's hit frame (r3 sync; numbers unchanged)
    if(window.__dragons) window.__dragons.meleeHit(_hitOrigin(), fwd, 6*V4_U, 10); if(window.__wildlife) window.__wildlife.meleeHit(_hitOrigin(), fwd, 3*V4_U, 14);
    if(window.__castleDeep) window.__castleDeep.meleeHit(_hitOrigin(), fwd, 6*V4_U, 10);   /* castle-deep lane */
    _attackFlash();
  });
}
// ── projectile system (mesh props + procedural orbs/feathers) ──
const _projectiles=[]; const _propCache={};
function _loadProp(name){ if(_propCache[name]) return _propCache[name];
  _propCache[name]=new Promise(res=>_qLoad(agentBodyLoader, '/assets/vfx/'+name+'.glb?v=20261128a', g=>res(g.scene), ()=>res(null), 3, null)); return _propCache[name]; }
// Muzzle/VFX origin. y=3.2 & reach=1.8 were tuned for the OLD 3.6-tall body (≈hand/weapon height).
// Body is now PLAYER_BODY_HEIGHT (7.0), so scale both by _PLAYER_EYE_K (=7.0/3.6) to keep the emit point
// at hand/weapon level instead of mid-torso. (3.6→7.0 body change.)
function _hitOrigin(){ return { x: playerPos.x, y: playerPos.y, z: playerPos.z }; }   // combat origin from playerPos — correct in BOTH camera modes (avatar position is only maintained in 3rd person)
function _beamOrigin(){ return { x: playerPos.x, y: playerPos.y + 3.2*_PLAYER_EYE_K, z: playerPos.z }; }   // lane05r: eye-level origin for the NEXUS beam hitscan (same height _muzzle uses); playerPos-based so it is FP-safe
function _muzzle(){ const o=new THREE.Vector3(playerPos.x, playerPos.y, playerPos.z); o.y+=3.2*_PLAYER_EYE_K; o.addScaledVector(fwd,1.8*_PLAYER_EYE_K); return o; }
function _pushProj(o,speed,life,spin,extra){
  // FREEZE FIX (2026-07-09): do NOT add a dynamic PointLight per projectile. Adding/removing a
  // light changes the scene's light count, which forces THREE.js to RECOMPILE every material's
  // shader — a multi-hundred-ms main-thread HITCH on every R press (and again on despawn). That
  // was the "R keeps freezing the game" report. The bolt already reads as glowing via its emissive
  // material + the additive halo sprite + the scene's UnrealBloom pass — no per-bolt light needed.
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({ color:extra&&extra.color||0xffffff,
    transparent:true, opacity:0.55, depthWrite:false, blending:THREE.AdditiveBlending }));
  halo.scale.setScalar(2.4); o.add(halo);
  scene.add(o); _projectiles.push(Object.assign({o,vel:fwd.clone().multiplyScalar(speed),life,age:0,spin:spin||0,fade:null,halo}, extra||{})); }
function _spawnMeshProjectile(src,color,speed,scale,spin){ const o=src.clone(true);
  const box=_safeBox(o); const sz=new THREE.Vector3(); box.getSize(sz); o.scale.setScalar(scale/(sz.y||1));
  o.traverse(c=>{ if(c.isMesh){ c.castShadow=false; c.frustumCulled=false;
    const mats=Array.isArray(c.material)?c.material:[c.material];
    const cm=mats.map(m=>{ if(!m) return m; const mm=m.clone();
      // BOX-ARTIFACT FIX (2026-07-09): the Meshy VFX GLBs (shaddai-blast / oracle-glow) ship as an
      // OPAQUE, double-sided textured mesh. Rendered as-is, the square textured backing draws a solid
      // BOX around the glowing orb. Force ADDITIVE blending + alpha-test + no depth-write so the dark
      // edge pixels of the texture drop out and only the bright core reads → clean glowing bolt, no box.
      if(mm.emissive){ mm.emissive.set(color); mm.emissiveIntensity=2.6; }
      mm.color && mm.color.set(color);
      // BOX FIX HARDEN (2026-07-19): the textured backing quad was still drawing a faint square edge
      // around the bolt. Drop the map entirely (we only want the color-tinted glow) and raise the
      // alphaTest so any residual dark border pixels are discarded, not just alpha-blended. With
      // additive blending + no map + no depth-write, only the bright core survives → clean orb, no box.
      if(mm.map){ mm.map = null; }
      mm.transparent=true; mm.blending=THREE.AdditiveBlending; mm.depthWrite=false;
      mm.alphaTest=0.35; mm.side=THREE.DoubleSide; mm.toneMapped=false;
      return mm; });
    c.material=Array.isArray(c.material)?cm:(cm[0]||c.material); }});
  o.position.copy(_muzzle()); _pushProj(o,speed,1.6,spin,{color}); }
function _spawnOrb(color){ const o=new THREE.Mesh(new THREE.SphereGeometry(0.6,16,12),
    new THREE.MeshStandardMaterial({color:0x000000,emissive:color,emissiveIntensity:2.4,transparent:true}));
  o.position.copy(_muzzle()); _pushProj(o,40,1.4,0,{color}); }
function _spawnFeatherFan(color){ const base=_muzzle(); const baseDir=fwd.clone();
  for(let i=-2;i<=2;i++){ const dir=baseDir.clone().applyAxisAngle(new THREE.Vector3(0,1,0), i*0.16);
    const o=new THREE.Mesh(new THREE.PlaneGeometry(0.35,1.1),
      new THREE.MeshStandardMaterial({color:0xffffff,emissive:color,emissiveIntensity:1.8,side:THREE.DoubleSide,transparent:true}));
    o.position.copy(base); o.lookAt(base.clone().add(dir)); o.rotateX(Math.PI/2);
    scene.add(o); _projectiles.push({o,vel:dir.multiplyScalar(52),life:1.2,age:0,spin:22,feather:true,fade:null,color}); } }
// ── VFX POLISH: pooled short-lived hit/impact sprites ──────────────────────────
// Readability layer for swings + specials. All meshes are POOLED (created lazily,
// then recycled) so the hot path never `new`s geometry/material. Shared geometry
// keeps GPU cost tiny. Each active fx just scales/fades an existing mesh per frame.
// Gameplay untouched — these are purely cosmetic and carry no hitbox/damage.
const _VFX_MAX = 12;                       // hard cap on concurrent polish sprites
const _vfxActive = [];                     // live fx {mesh,age,life,kind,r0,r1,mat}
const _vfxFree = [];                       // recycled meshes by kind: {ring:[],arc:[],flash:[]}
const _vfxGeo = {                          // shared geometry, allocated once
  ring:  new THREE.RingGeometry(0.55, 1.0, 28),   // shock ring / muzzle pop
  arc:   new THREE.RingGeometry(0.72, 1.0, 20, 1, -0.9, 1.8), // slash sweep (partial ring)
  flash: new THREE.CircleGeometry(1.0, 16),       // muzzle flash disc
};
function _vfxGet(kind, color){
  let mesh = (_vfxFree[kind]||(_vfxFree[kind]=[])).pop();
  if(!mesh){
    mesh = new THREE.Mesh(_vfxGeo[kind], new THREE.MeshBasicMaterial({
      color, transparent:true, opacity:1, depthWrite:false,
      blending:THREE.AdditiveBlending, side:THREE.DoubleSide }));
  } else { mesh.material.color.set(color); }
  mesh.visible = true; return mesh;
}
// Spawn one polish fx. kind: 'flash'|'arc'|'ring'. Lives ~life sec, scales r0→r1, fades out.
function _spawnVFX(kind, pos, color, opts){
  opts = opts||{};
  if(_vfxActive.length >= _VFX_MAX){ // recycle oldest rather than grow unbounded
    const old=_vfxActive.shift(); _vfxRelease(old);
  }
  const mesh=_vfxGet(kind, color);
  mesh.position.copy(pos);
  // orient: flash faces camera-ish (flat toward player fwd); arc/ring lie in the swing plane
  if(kind==='ring'){ mesh.rotation.set(-Math.PI/2,0,0); }          // flat shock ring on ground plane feel
  else { mesh.quaternion.copy(camera.quaternion); }                 // billboard toward view
  const r0=opts.r0!=null?opts.r0:0.6, r1=opts.r1!=null?opts.r1:2.2;
  mesh.scale.setScalar(r0);
  scene.add(mesh);
  _vfxActive.push({mesh, age:0, life:opts.life||0.22, r0, r1, base:opts.opacity!=null?opts.opacity:0.9});
}
function _vfxRelease(fx){
  scene.remove(fx.mesh); fx.mesh.visible=false;
  const kind = fx.mesh.geometry===_vfxGeo.ring?'ring':fx.mesh.geometry===_vfxGeo.arc?'arc':'flash';
  (_vfxFree[kind]||(_vfxFree[kind]=[])).push(fx.mesh);  // recycle mesh+material, don't dispose
}
function _updateVFX(dt){
  for(let i=_vfxActive.length-1;i>=0;i--){ const fx=_vfxActive[i];
    fx.age+=dt; const k=fx.age/fx.life;          // 0→1 lifetime
    const s=fx.r0+(fx.r1-fx.r0)*k;               // grow outward
    fx.mesh.scale.setScalar(s);
    fx.mesh.material.opacity = fx.base*(1-k)*(1-k); // ease-out fade, no popping
    if(k>=1){ _vfxRelease(fx); _vfxActive.splice(i,1); }
  }
}
// Quick readable muzzle cue for a basic swing: a flash disc + a slash sweep arc.
function _attackFlash(){
  const sig=_SIGNATURE[(window._playerCharacter||'').toUpperCase()];
  const col=sig?sig.color:0xffffff;
  const p=_muzzle();
  _spawnVFX('flash', p, col, {r0:0.4, r1:1.6, life:0.16, opacity:0.85});
  _spawnVFX('arc',   p, col, {r0:1.0, r1:2.4, life:0.20, opacity:0.75});
  if(window.__vfx) window.__vfx.burst('hit', p, { color: col, count: 10 });   // spark spray in the attacker's signature colour
}
// ── /VFX POLISH ────────────────────────────────────────────────────────────────
function fireSignatureVFX(sig){
  // VFX POLISH: brief, cheap "power" read on the special — a shock ring + muzzle
  // burst at cast, in the character's signature color. Short-lived & pooled, so it
  // punches without blowing out the screen. No gameplay change.
  const _sp=_muzzle();
  _spawnVFX('ring',  _sp, sig.color, {r0:0.6, r1:5.0, life:0.34, opacity:0.85});   // expanding shock ring
  _spawnVFX('flash', _sp, sig.color, {r0:0.6, r1:2.6, life:0.20, opacity:1.0});    // bright cast flash
  if(sig.vfx==='glow'){ const ss=_oracleStaffSpec(); _loadProp('oracle-glow').then(s=> s?_spawnMeshProjectile(s,ss?ss.colorInt:sig.color,42*(ss?ss.speed:1),3.2*(ss?ss.size:1),5):_spawnOrb(ss?ss.colorInt:sig.color)); }   // ORACLE orb bolt visual carries the staff size/speed tradeoff; damage stays playerProjectile boltHit
  else if(sig.vfx==='blast') _loadProp('shaddai-blast').then(s=> s?_spawnMeshProjectile(s,sig.color,46,3.6,4):_spawnOrb(sig.color));
  else if(sig.vfx==='feather') _spawnFeatherFan(sig.color);
  else _spawnOrb(sig.color);
}
function _updateCombat(dt){
  _updateVFX(dt);   // VFX POLISH: advance pooled hit/impact sprites (grow + fade + recycle)
  // projectiles
  for(let i=_projectiles.length-1;i>=0;i--){ const p=_projectiles[i];
    p.age+=dt; p.o.position.addScaledVector(p.vel,dt);
      if(window.__dragons && !p.hitDragon){ const _hid = window.__dragons.hitTest(p.o.position, 1.5);
        if(_hid){ p.hitDragon = true; window.__dragons.damage(_hid, 18, p.o.position, p.dtype || 'arcane'); p.age = p.life; } }
      if(window.__titans && p.age < p.life){ const _tid = window.__titans.hitTest(p.o.position, 1.5); if(_tid){ window.__titans.damage(_tid, 18); p.age = p.life; } }
      if(window.__wildlife && p.age < p.life){ const _wid = window.__wildlife.hitTest(p.o.position, 1.2); if(_wid){ window.__wildlife.damage(_wid, 18); p.age = p.life; } }
    if(p.spin) p.o.rotation.z += p.spin*dt;
    if(p.feather) p.o.rotation.y += 8*dt;
    const k=1-p.age/p.life;
    p.o.traverse(c=>{ if(c.isMesh){ const m=Array.isArray(c.material)?c.material:[c.material]; m.forEach(mm=>{ if(mm&&mm.transparent) mm.opacity=Math.max(0,k); }); }});
    if(p.fade) p.fade.intensity=Math.max(0,k*3.2);
    if(p.halo){ p.halo.material.opacity=Math.max(0,k*0.55); p.halo.scale.setScalar(2.4+(1-k)*1.6); } // VFX POLISH: halo pulses out & fades cleanly
    if(p.age>=p.life){ scene.remove(p.o);
      if(p.halo) p.halo.material.dispose();   // VFX POLISH: free the sprite material (Sprite skipped by isMesh dispose below)
      p.o.traverse(c=>{ if(c.isMesh&&c.geometry&&c.geometry.dispose) c.geometry.dispose(); }); _projectiles.splice(i,1); } }
  // static-body lunge / flip / hop fallback (boneless bodies with no matching clip)
  if(_pTween && playerAvatar){ _pTween.t+=dt; const pr=Math.min(1,_pTween.t/_pTween.dur);
    if(_pTween.kind==='flip'){ const _fp = window.WorldCombatMoves ? window.WorldCombatMoves.flipPose(_pTween.dir || 'back', pr) : null; if(_fp){ playerAvatar.rotation.x = _fp.rotX; playerAvatar.rotation.z = _fp.rotZ; playerAvatar.position.y -= _fp.settle * 0.12 * V4_U; } else playerAvatar.rotation.x = -pr*Math.PI*2; }   // combat-moves flip: rotation completes before touchdown, settle dip absorbs the landing, exactly 0 at pr=1
    else if(_pTween.kind==='hop')  playerAvatar.rotation.x = -Math.sin(pr*Math.PI)*0.5;    // tiny crouch-hop cue (no-op stand-in)
    else                           playerAvatar.rotation.x = -Math.sin(pr*Math.PI)*0.32;    // lunge
    if(pr>=1){ playerAvatar.rotation.x=0; playerAvatar.rotation.z=0; _pTween=null; } }
}
addEventListener('mousedown', e=>{ if(e.button===0 && controls.isLocked && !(window.__fishing && window.__fishing.state === 'fighting') && !(worldSpawn && worldSpawn.isAnimating())){ if(e.shiftKey && window.__combatCore) playerHeavyAttack(); else playerBasicAttack(); } });   // ORPHANS (?combat=1): Shift+click = heavy (core-gated); without the flag Shift+click is a normal swing // ORPHANS (?fishing=1): while a fish is on the line, click reels instead of attacking
// UNIFIED SCHEME: Q = projectile · F = flip (SHADDAI = fly) · K = kick. (E handled in the interact
// listener below — building/agent for everyone, SECOND projectile for SHADDAI.)
addEventListener('keydown', e=>{ if(_typingNow()||e.repeat) return;
  if(!controls.isLocked) return;
  if(e.code==='KeyQ') playerProjectile();
  else if(e.code==='KeyF') playerFlipOrFly();
  else if(e.code==='KeyK') playerKick();
  else if(e.code==='KeyZ' && window.WorldDodge && !(typeof hover!=='undefined' && hover && hover.isRiding && hover.isRiding()) && !(window.__mountRide && window.__mountRide.isRiding()) && !(window.__dragonRide && window.__dragonRide.isRiding())){ if((window.__combatCore ? window.__combatCore.input('roll') : window.WorldDodge.trigger())){ const _air = !!(_pctlActive && _pctlOut && (_pctlOut.state === 'airborne' || _pctlOut.state === 'jumpStart')); const _dfx2 = _attackFx(); if(_dfx2 && _dfx2.spawnOutcome && playerPos) _dfx2.spawnOutcome({ outcome: 'dodge', x: playerPos.x, y: playerPos.y, z: playerPos.z, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 });   // combat-moves: i-frame read at the dodge start, not only on a blocked hit
    if(_air){ const _fd = window.WorldCombatMoves ? window.WorldCombatMoves.flipDirFor({ fwd: !!keys['KeyW'], back: !!keys['KeyS'], left: !!keys['KeyA'], right: !!keys['KeyD'] }) : 'back'; if(!playPlayerOnce('flip',{timeScale:1.3})) _pTween = { t: 0, dur: 0.55, kind: 'flip', dir: _fd }; }   // jumping flip: airborne Z flips toward the held direction, clean landing via flipPose
    else playPlayerOnce('roll',{timeScale:1.35}) || playPlayerOnce('slide',{timeScale:1.3}) || playPlayerOnce('flip',{timeScale:1.3}); } }   // on-foot dodge roll (Z; on a board Z is the barrel roll)
});

addEventListener('click', (ev)=>{
  const d=document.getElementById('dossier');
  if(d.classList.contains('open')) return;          // let dossier buttons handle their own clicks
  // MOUSE FIX: in CURSOR mode NEVER auto-lock — the cursor stays free so every HUD/menu/tool-panel
  // is directly clickable (no ESC dance). A click that lands on any UI element (buttons, panels,
  // links) is left alone. Only a click on the bare 3D canvas while ALREADY in PLAY mode targets an
  // agent. To START playing, use the ⇄ toggle button or Tab (a real user gesture for pointer-lock).
  if(window._uiMode!=='play') return;               // CURSOR mode → do nothing; mouse is fully usable
  if(!controls.isLocked){ return; }                 // (shouldn't happen) never trap from a stray click
  if(targeted){ openDossier(targeted.a); }
});
// MAGLEV aboard (world-transit.js walkable ride): no mounts / vehicles inside the cabin; every other key (M map, C chat,
// T talk, Tab, HUD / phone / inventory) is left alone — the ride itself only ever takes E (sit / stand).
function _onTrainNow(){ const T = window.__worldTransitApi; return !!(T && T.aboard && T.aboard()); }
let _trainWasOn = false, _trainPrevTP = null;
function _rideOn(){ return !!((window.__dragonRide && window.__dragonRide.isRiding && window.__dragonRide.isRiding()) || (window.__mountRide && window.__mountRide.isRiding()) || (window.__canalRide && window.__canalRide.isRiding && window.__canalRide.isRiding())); }
function _AR(){ return (window.__mountRide && window.__mountRide.isRiding()) ? window.__mountRide : window.__dragonRide; }
addEventListener('keydown', function(e){   // DRAGON RIDING keys (capture: runs before the E/F/B/O handlers)
  const R = window.__dragonRide; if(!R || e.repeat) return;
  if(_onTrainNow()) return;   // aboard the maglev: no dragon mount / dismount keys
  if(R.isRiding()){
    if(e.code==='KeyE' || e.code==='KeyF'){ window.__lastMountKey = performance.now(); e.stopImmediatePropagation(); e.preventDefault(); R.dismount(); }
    else if(e.code==='KeyB' || e.code==='KeyO' || e.code==='KeyH'){ e.stopImmediatePropagation(); }   // one mount at a time
    return;
  }
  if(e.code==='KeyH' && controls.isLocked && !R.isArriving() && !(_interiors && _interiors.isInside())){
    if(bikeMode){ bikeMode=false; const h=document.getElementById('bikeHud'); if(h) h.style.display='none'; trailPos.length=0; updateTrail(); }
    if(hover && hover.isRiding()) hover.dismount();
    const wild = window.__dragons && window.__dragons.dragons.find(d => d.defeated && !d.ridden && Math.hypot(d.f.x-playerPos.x, d.f.z-playerPos.z) < 45*V4_U);
    if(R.mount(wild ? wild.id : 'tamed')) thirdPerson = true;
  }
}, true);
addEventListener('keydown', e=>{
  if(e.code==='KeyE' && controls.isLocked){
    // SHADDAI is the only agent with a SECOND projectile → E fires it, UNLESS he's at a building door
    // (building ENTER, handled by its own listener, keeps priority) or has an agent targeted to talk to.
    const _isShaddai=(window._playerCharacter||'').toUpperCase()==='SHADDAI';
    const _atDoor = !!(_interiors && ((_interiors.isInside&&_interiors.isInside()) || (_interiors.nearestDoor&&_interiors.nearestDoor(playerPos.x, playerPos.z))));
    if(_isShaddai && !targeted && !_atDoor){ playerProjectile2(); }
    else if(targeted) openDossier(targeted.a);
  }  // E = talk/open agent + enter buildings (building ENTER handled by its own listener). SHADDAI: E = 2nd projectile. (Lift boarding on R.)
  if(e.code==='KeyP' && controls.isLocked){ if(nearPortal) enterPortal(nearPortal); }  // P = enter/play the community portal — moved off E so it no longer overlaps the NEXUS hub's "[E] ENTER" door prompt
  if(e.code==='KeyM'){ if(document.exitPointerLock) document.exitPointerLock(); }  // M = release mouse / show cursor (Esc also works)
  if(e.code==='Escape') document.getElementById('dossier').classList.remove('open');  // Esc closes dossier + releases mouse
  if((e.code==='KeyB' || e.code==='KeyO') && _onTrainNow()) return;   // maglev cabin: no bike / hoverboard aboard
  if(e.code==='KeyB' && typeof hover!=='undefined' && hover && hover.isRiding()) hover.dismount();   // one vehicle at a time
  // DISABLED 2026-10-03: B key conflicts with castle interaction system (causes unwanted "enter castle" popups)
  // DEBUG TODO: find which other handler is firing on B key press and fix the conflict
  // if(e.code==='KeyB'){ bikeMode=!bikeMode; const h=document.getElementById('bikeHud'); if(h) h.style.display=bikeMode?'block':'none'; if(bikeMode){ thirdPerson=true; } else { trailPos.length=0; updateTrail(); } }  // B = mount/dismount Grid Bike (auto 3rd-person so you see the cycle)
  if(e.code==='KeyO' && !e.repeat && typeof hover!=='undefined' && hover && !(_interiors && _interiors.isInside())){   // O = hoverboard V2
    window.__vehicleActionAt = performance.now();
    if(bikeMode){ bikeMode=false; const h=document.getElementById('bikeHud'); if(h) h.style.display='none'; trailPos.length=0; updateTrail(); }
    if(hover.isRiding()) hover.dismount();
    else { thirdPerson=true; hover.mount(playerAvatar, { yaw: Math.atan2(fwd.x, fwd.z), speedMS: Math.hypot(_vel.x,_vel.z)/(7/1.8) }); }
  }
});

function openDossier(a){
  const d=document.getElementById('dossier'); d.style.setProperty('--pc', a.color);
  document.getElementById('dPor').src = portraitOf(a);
  document.getElementById('dRib').textContent = a.rarity;
  document.getElementById('dNm').textContent = a.codename;
  document.getElementById('dNm').style.color = a.color;
  document.getElementById('dRole').textContent = a.role;
  document.getElementById('dCreator').innerHTML = 'created by <b>'+(a.creator||'a SHADDAI user')+'</b>';
  // stats (derived)
  const skn = SKILLCOUNTS[a.codename] || a.skills.length;
  const pwr = Math.min(100, 60 + a.skills.length*5);
  const intl = Math.min(100, 50 + Math.round(skn/40));
  const spd = Math.min(100, 55 + a.skills.length*4);
  const def = a.rarity==='LEGENDARY'?100:(a.rarity==='EPIC'?85:70);
  const stat=(l,v)=>'<div class="stat"><div class="l">'+l+'</div><div class="v">'+v+'</div><div class="bar"><i style="width:'+v+'%"></i></div></div>';
  document.getElementById('dStats').innerHTML = stat('PWR',pwr)+stat('INT',intl)+stat('SPD',spd)+stat('DEF',def);
  document.getElementById('dChips').innerHTML = a.skills.map(s=>'<span class="chip">'+s+'</span>').join('');
  document.getElementById('dSk').textContent = '✦ '+(skn).toLocaleString()+' runnable skills · $'+a.price+'/call';
  document.getElementById('dHire').onclick = async ()=>{
    try{ parent && parent.postMessage({type:'shaddai-hire',agent:a.codename},'*'); }catch(e){}
    // x402 pay-per-call: debit SHAD-Credits, 5% marketplace fee → treasury, net → the agent
    try{
      const _ch={'Content-Type':'application/json'}; try{ const _ct=localStorage.getItem('shd_token'); if(_ct) _ch.Authorization='Bearer '+_ct; }catch(_){}
      const r = await fetch('/api/x402/charge',{method:'POST',headers:_ch,body:JSON.stringify({amount:Number(a.price)||1,reason:'hire '+a.codename,payee:a.codename})});
      const d = await r.json();
      if(r.status===402){ alert(a.codename+' costs $'+a.price+'/call but your balance is '+d.x402.balance+' SHAD-Credits.\nTop up to hire.'); return; }
      if(d.ok){ alert('Hired '+a.codename+' — charged '+d.charged+' SHAD-Credits (fee '+d.fee+').\nBalance: '+d.balance); window._x402refresh && window._x402refresh(); }
      else alert('x402 hire → '+a.codename+' ($'+a.price+'/call)');
    }catch(e){ alert('x402 hire → '+a.codename+' ($'+a.price+'/call)'); }
  };
  const _dn = window.districtName && window.districtName(a.codename);
  const dEnter = document.getElementById('dDistrict');
  if(dEnter){ if(_dn){ dEnter.style.display=''; dEnter.textContent=_dn; dEnter.onclick=()=>{ document.getElementById('dossier').classList.remove('open'); window.openDistrict(a.codename, a.color); }; } else dEnter.style.display='none'; }
  // REMOVE button — only for forged operatives (the 7 council can't be removed)
  const dRem = document.getElementById('dRemove');
  if(dRem){ if(a.isOperative && a.id){ dRem.style.display=''; dRem.onclick=()=>window.removeAgent(a); } else dRem.style.display='none'; }
  d.classList.add('open');
  if(document.exitPointerLock) document.exitPointerLock();
}

// this is the owner's own world → they hold owner/admin rights here
// G-2 (one identity): read the same session source as the realm bootstrap
// (shd_userid from /api/world/redeem) before the legacy 'owner' fallback —
// in the realm page the HTML bootstrap has already set SHADDAI_USER, so
// this line stays a no-op there; standalone it now prefers the session uid.
window.SHADDAI_USER = window.SHADDAI_USER || (function () { try { return localStorage.getItem('shd_userid') || ''; } catch (e) { return ''; } })() || 'owner';
window.removeAgent = function(a){
  if(!a || !a.id) return;
  if(!confirm('Remove '+a.codename+' from Shaddai World AND the Forge?\nThis permanently deletes the operative.')) return;
  const user = window.SHADDAI_USER || 'owner';
  fetch('/api/operatives/'+encodeURIComponent(a.id)+'?user='+encodeURIComponent(user)+'&world=shaddai',{method:'DELETE'})
    .then(async r=>{ const d=await r.json().catch(()=>({}));
      if(r.status===403){ alert((d.error||'Only the owner or a world admin can remove agents.')); return; }
      if(d.ok){ const i=AGENTS.findIndex(x=>x.codename===a.codename); if(i>=0) AGENTS.splice(i,1);
        document.getElementById('dossier').classList.remove('open'); if(world.placeAgents) world.placeAgents(); }
      else alert('Remove failed: '+(d.error||'unknown')); })
    .catch(()=>alert('Remove failed (network).'));
};

// ── CINEMATIC portal intro (performance-tuned: locked 60fps, zero per-frame allocs) ──
(function(){
  var LITE = !window.__INTRO_CINEMATIC;   // light loading screen (default) — the cinematic below only runs with ?intro=cinematic
  var cv=document.getElementById('portalCv'), x=cv.getContext('2d');

  // === SIZING: cap DPR at 1 during the intro — the 3D world is building behind this
  //    canvas, so keep the boot swirl cheap (fewer pixels = more headroom for Three.js) ===
  var DPR=1;
  var W,H,CX,CY,glowGrad,vortGrad,MR,RING,glowR,dashOuter,dashInner,dashMid,rszT;
  var PI2=6.283185307;

  // Grid horizon: NGRID converging lines + NCROSS horizontal cross-lines.
  // Stored as flat [x1,y1,x2,y2, ...] — recomputed in sz(), never inside RAF.
  var NGRID=16, NCROSS=6, gridBuf=[];

  function sz(){
    W=innerWidth; H=innerHeight; CX=W/2; CY=H/2;
    cv.width=Math.round(W*DPR); cv.height=Math.round(H*DPR);
    cv.style.width=W+'px'; cv.style.height=H+'px';
    var CXD=CX*DPR, CYD=CY*DPR;

    // Center glow gradient (pre-built — never allocate inside RAF)
    var gr=Math.min(W,H)*0.26*DPR;
    glowGrad=x.createRadialGradient(CXD,CYD,0,CXD,CYD,gr);
    glowGrad.addColorStop(0,'rgba(255,226,130,0.68)');
    glowGrad.addColorStop(0.22,'rgba(39,224,255,0.32)');
    glowGrad.addColorStop(0.65,'rgba(192,132,252,0.07)');
    glowGrad.addColorStop(1,'rgba(0,0,0,0)');

    // Vortex dark-core gradient
    var vr=Math.min(W,H)*0.13*DPR;
    vortGrad=x.createRadialGradient(CXD,CYD,0,CXD,CYD,vr);
    vortGrad.addColorStop(0,'rgba(2,3,8,0.98)');
    vortGrad.addColorStop(0.5,'rgba(4,6,13,0.82)');
    vortGrad.addColorStop(1,'rgba(0,0,0,0)');

    MR=Math.max(W,H)*0.80*DPR;
    RING=Math.max(1, Math.min(W,H)*0.285*DPR);   // guard: never let a bad/zero canvas size produce a negative arc radius (crash)
    glowR=Math.max(1, Math.min(W,H)*0.22*DPR);
    // setLineDash arrays pre-allocated here — no array creation inside RAF
    dashOuter=[RING*0.28, RING*0.06];
    dashInner=[RING*0.16, RING*0.05];
    dashMid=[RING*0.06, RING*0.04];

    // Pre-compute perspective grid lines (converge to vanishing point just above center)
    gridBuf.length=0;
    var VX=CXD, VY=CYD*0.64;
    var bW=W*DPR, bH=H*DPR;
    for(var gi=0;gi<NGRID;gi++){
      var u=(gi/(NGRID-1))*1.5-0.25; // spread 25% beyond each edge
      gridBuf.push(VX, VY, u*bW, bH*1.02);
    }
    for(var gi=0;gi<NCROSS;gi++){
      var ft=Math.pow((gi+1)/NCROSS, 1.8);
      var py=VY+(bH-VY)*ft;
      var hw=(0.55+ft*0.5)*bW*0.5;
      gridBuf.push(VX-hw, py, VX+hw, py);
    }
  }
  sz();
  // Throttled resize — not every frame
  addEventListener('resize',function(){clearTimeout(rszT);rszT=setTimeout(sz,200);});

  // === PRE-ALLOCATE EVERYTHING — zero `new` inside the RAF loop ===

  // Warp streaks: 160 total (96 cyan / 44 gold / 20 white-core near-center)
  // All cyan → ONE path, all gold → ONE path, all white → ONE path = 3 stroke() calls, not 160
  var NWARP=90, st=[];
  for(var i=0;i<NWARP;i++){
    var sc=i<54?0:(i<78?1:2); // 0=cyan 1=gold 2=white
    // All start at r=0 → clean "power-on" from center; staggered by z for depth variety
    st.push({a:Math.random()*PI2, r:0, z:0.15+Math.random()*0.85, c:sc});
  }

  // Expanding pulse rings: 6 pre-allocated (cycle 3 colors: cyan / purple / gold)
  var NPLSR=6, pls=[];
  for(var i=0;i<NPLSR;i++) pls.push({r:i/NPLSR, c:i%3});

  // Plasma arcs on portal ring: 8 bezier curves
  var NARC=8, arcs=[];
  for(var i=0;i<NARC;i++) arcs.push({
    a1:Math.random()*PI2, a2:Math.random()*PI2,
    d1:(Math.random()-.5)*0.013, d2:(Math.random()-.5)*0.013,
    al:0.22+Math.random()*0.50
  });

  // Energy nodes on outer ring: 8 angle offsets (positions computed each frame from RING+rot)
  var NNODE=8, nodeOff=[];
  for(var i=0;i<NNODE;i++) nodeOff.push(i*PI2/NNODE);

  // Floating dust: 50 normalized particles — two color buckets (c=2 → gold, rest → cyan)
  var NDUST=28, dust=[];
  for(var i=0;i<NDUST;i++) dust.push({
    x:Math.random(), y:Math.random(),
    vx:(Math.random()-.5)*0.00028, vy:(Math.random()-.5)*0.00028,
    al:0.2+Math.random()*0.55, c:i%3
  });

  // Shockwave: 1 pre-allocated ring — fires when button reveals
  var shock={r:0, al:0, active:false};

  // Pre-built color string constants — V8 interns literals so zero per-frame alloc
  var COL_CYAN='rgba(39,224,255,1)', COL_GOLD='rgba(255,207,74,1)',
      COL_WHITE='rgba(255,255,255,1)', COL_PURP='rgba(192,132,252,1)';
  var STROKE_CYAN='rgba(39,224,255,0.78)', STROKE_GOLD='rgba(255,207,74,0.62)',
      STROKE_WHITE='rgba(255,255,255,0.55)';

  var t0=performance.now(), raf;

  // Fire shockwave the moment button reveals — keeps it in sync with the setTimeout below
  setTimeout(function(){ shock.r=0; shock.al=1.0; shock.active=true; }, 2600);

  var _introLast=0;
  function fr(now){
    raf=requestAnimationFrame(fr);
    if(now-_introLast < 41) return;   // cap the boot swirl at ~24fps — imperceptible, leaves CPU/GPU for loading the world
    _introLast=now;
    var t=Math.max(0,(now-t0)*0.001);   // CLAMP ≥0: a negative elapsed (rAF-timestamp vs start-time edge case) made coreR/arc radii go negative → IndexSizeError crash
    // Warp speed: starts near-zero, accelerates through power-up, caps in ready phase
    var sp=Math.min(0.00048+t*t*0.00165, 0.013);
    // Phase alpha: 0 at t=0 → 1.0 by t=1.5s (drives fade-in of grid, rings, dust)
    var pa=t<1.5?t/1.5:1.0;
    var CXD=CX*DPR, CYD=CY*DPR;

    // ── 1. TRAIL FADE — semi-transparent fill creates motion-blur warp; no full clear ──
    x.globalAlpha=0.18; x.fillStyle='#04060d'; x.fillRect(0,0,cv.width,cv.height); x.globalAlpha=1;

    // ── 2. PERSPECTIVE GRID HORIZON — fades in with pa, stays subtle ──
    var gridAl=pa*0.15;
    if(gridAl>0.005){
      x.globalAlpha=gridAl; x.strokeStyle=COL_CYAN; x.lineWidth=DPR*0.7;
      x.beginPath();
      for(var i=0,n=gridBuf.length;i<n;i+=4){
        x.moveTo(gridBuf[i],gridBuf[i+1]); x.lineTo(gridBuf[i+2],gridBuf[i+3]);
      }
      x.stroke(); x.globalAlpha=1;
    }

    // ── 3. WARP STREAKS — 3 batched passes = 3 stroke() calls total ──
    x.lineWidth=DPR*1.5;

    // Cyan pass (all 96 in one path)
    x.beginPath();
    for(var i=0;i<NWARP;i++){
      var s=st[i]; if(s.c!==0) continue;
      s.r+=sp*(0.50+s.z*0.56); if(s.r>1.08){s.r=0.01;s.a=Math.random()*PI2;}
      var r1=s.r*MR, r0=(s.r-sp*26)*MR; if(r0<0) r0=0;
      x.moveTo(CXD+Math.cos(s.a)*r0, CYD+Math.sin(s.a)*r0);
      x.lineTo(CXD+Math.cos(s.a)*r1, CYD+Math.sin(s.a)*r1);
    }
    x.strokeStyle=STROKE_CYAN; x.stroke();

    // Gold pass (44 in one path)
    x.beginPath();
    for(var i=0;i<NWARP;i++){
      var s=st[i]; if(s.c!==1) continue;
      s.r+=sp*(0.50+s.z*0.56); if(s.r>1.08){s.r=0.01;s.a=Math.random()*PI2;}
      var r1=s.r*MR, r0=(s.r-sp*26)*MR; if(r0<0) r0=0;
      x.moveTo(CXD+Math.cos(s.a)*r0, CYD+Math.sin(s.a)*r0);
      x.lineTo(CXD+Math.cos(s.a)*r1, CYD+Math.sin(s.a)*r1);
    }
    x.strokeStyle=STROKE_GOLD; x.stroke();

    // White-core pass — near-center only (resets at r=0.38 → always short, tunnel-depth look)
    x.beginPath();
    for(var i=0;i<NWARP;i++){
      var s=st[i]; if(s.c!==2) continue;
      s.r+=sp*(0.50+s.z*0.56); if(s.r>0.38){s.r=0.01;s.a=Math.random()*PI2;}
      var r1=s.r*MR, r0=(s.r-sp*20)*MR; if(r0<0) r0=0;
      x.moveTo(CXD+Math.cos(s.a)*r0, CYD+Math.sin(s.a)*r0);
      x.lineTo(CXD+Math.cos(s.a)*r1, CYD+Math.sin(s.a)*r1);
    }
    x.strokeStyle=STROKE_WHITE; x.stroke();

    // ── 4. FLOATING DUST — two color passes (cyan then gold) ──
    var dustAl=pa*0.52;
    if(dustAl>0.02){
      x.fillStyle=COL_CYAN;
      for(var i=0;i<NDUST;i++){
        var d=dust[i]; if(d.c===2) continue;
        d.x+=d.vx*(1+sp*55); d.y+=d.vy*(1+sp*55);
        if(d.x<0)d.x=1; if(d.x>1)d.x=0; if(d.y<0)d.y=1; if(d.y>1)d.y=0;
        x.globalAlpha=dustAl*d.al;
        x.fillRect(d.x*W*DPR, d.y*H*DPR, DPR, DPR);
      }
      x.fillStyle=COL_GOLD;
      for(var i=0;i<NDUST;i++){
        var d=dust[i]; if(d.c!==2) continue;
        d.x+=d.vx*(1+sp*55); d.y+=d.vy*(1+sp*55);
        if(d.x<0)d.x=1; if(d.x>1)d.x=0; if(d.y<0)d.y=1; if(d.y>1)d.y=0;
        x.globalAlpha=dustAl*d.al;
        x.fillRect(d.x*W*DPR, d.y*H*DPR, DPR, DPR);
      }
      x.globalAlpha=1;
    }

    // ── 5. PULSE RINGS — 3 color buckets, each ring pre-allocated ──
    for(var i=0;i<NPLSR;i++){
      var p=pls[i]; p.r+=sp*3.0; if(p.r>1.15) p.r=0;
      var rr=p.r*MR*0.55, al=(1-p.r)*0.44*pa; if(al<0) al=0;
      var lw=DPR*(3.0-p.r*2.2); if(lw<0.4) lw=0.4;
      x.globalAlpha=al; x.lineWidth=lw;
      if(p.c===0) x.strokeStyle=COL_CYAN;
      else if(p.c===1) x.strokeStyle=COL_PURP;
      else x.strokeStyle=COL_GOLD;
      x.beginPath(); x.arc(CXD,CYD,rr,0,PI2); x.stroke();
    }
    x.globalAlpha=1;

    // ── 6. PORTAL RING — 3 concentric rings; outer gold, mid cyan counter-spin, inner purple ──
    var ringAl=Math.min(t/1.0,1.0);
    var rot=t*0.44;
    x.save(); x.translate(CXD,CYD); x.globalAlpha=ringAl;

    // Faint violet aurora halo (breathing) — adds depth behind the rings
    var au=0.10+0.06*Math.sin(t*1.3);
    x.setLineDash([]);
    x.beginPath(); x.arc(0,0,RING*1.10,0,PI2);
    x.strokeStyle='rgba(160,107,255,'+au.toFixed(3)+')'; x.lineWidth=DPR*16; x.stroke();

    // Outer ring (gold dashes, slow spin)
    x.rotate(rot);
    x.setLineDash(dashOuter);
    x.beginPath(); x.arc(0,0,RING,0,PI2);
    x.strokeStyle='rgba(255,207,74,0.26)'; x.lineWidth=DPR*10; x.stroke(); // wide soft halo
    x.strokeStyle='rgba(255,224,140,0.82)'; x.lineWidth=DPR*2.6; x.stroke(); // bright warm rim

    // Mid ring (cyan, counter-spin) — glow + crisp rim
    x.rotate(-rot*2.6);
    x.setLineDash(dashInner);
    x.beginPath(); x.arc(0,0,RING*0.72,0,PI2);
    x.strokeStyle='rgba(39,224,255,0.22)'; x.lineWidth=DPR*6; x.stroke();
    x.strokeStyle='rgba(143,239,255,0.66)'; x.lineWidth=DPR*1.9; x.stroke();

    // Inner ring (violet, faster spin)
    x.rotate(rot*3.8);
    x.setLineDash(dashMid);
    x.beginPath(); x.arc(0,0,RING*0.50,0,PI2);
    x.strokeStyle='rgba(192,132,252,0.55)'; x.lineWidth=DPR*1.4; x.stroke();

    x.setLineDash([]); x.restore();

    // ── 7. ENERGY NODES on outer ring — 8 pulsing white dots that ride the ring ──
    if(ringAl>0.2){
      for(var i=0;i<NNODE;i++){
        var na=nodeOff[i]+rot;
        var nx=CXD+Math.cos(na)*RING, ny=CYD+Math.sin(na)*RING;
        var pulse=0.35+0.65*Math.abs(Math.sin(t*3.5+i*0.785));
        // colored aura (alternating cyan/gold) under a bright white core
        x.globalAlpha=ringAl*pulse*0.35;
        x.fillStyle=i%2===0?'rgba(39,224,255,1)':'rgba(255,207,74,1)';
        x.beginPath(); x.arc(nx,ny,DPR*(3.2+pulse*4.5),0,PI2); x.fill();
        x.globalAlpha=ringAl*pulse*0.92;
        x.fillStyle=COL_WHITE;
        x.beginPath(); x.arc(nx,ny,DPR*(1.2+pulse*1.8),0,PI2); x.fill();
      }
      x.globalAlpha=1;
    }

    // ── 8. PLASMA ARCS — phase-in after t=0.6s ──
    var arcPh=t<0.6?0:(t<1.6?(t-0.6):1.0);
    if(arcPh>0.01){
      x.lineWidth=DPR*1.5;
      for(var i=0;i<NARC;i++){
        var ar=arcs[i]; ar.a1+=ar.d1; ar.a2+=ar.d2;
        var x1=CXD+Math.cos(ar.a1)*RING, y1=CYD+Math.sin(ar.a1)*RING;
        var x2=CXD+Math.cos(ar.a2)*RING, y2=CYD+Math.sin(ar.a2)*RING;
        var mx=(x1+x2)/2, my=(y1+y2)/2;
        var cpx=CXD+(mx-CXD)*0.18, cpy=CYD+(my-CYD)*0.18;
        x.strokeStyle=i%2===0?COL_PURP:COL_CYAN;
        var ga=arcPh*ar.al*(0.4+0.6*Math.sin(t*3.4+i*1.8));
        x.globalAlpha=ga<0?0:ga;
        x.beginPath(); x.moveTo(x1,y1); x.quadraticCurveTo(cpx,cpy,x2,y2); x.stroke();
      }
    }
    x.globalAlpha=1;

    // ── 9. CENTRAL GLOW — pre-built gradient, zero allocs ──
    x.beginPath(); x.arc(CXD,CYD,glowR,0,PI2); x.fillStyle=glowGrad; x.fill();

    // ── 10. VORTEX CORE — dark eye that deepens as warp spins up ──
    var coreR=RING*(0.16+Math.min(t/5.0,0.18));
    x.globalAlpha=Math.min(t/1.2,0.92);
    x.beginPath(); x.arc(CXD,CYD,coreR,0,PI2); x.fillStyle=vortGrad; x.fill();
    x.globalAlpha=1;

    // ── 11. SHOCKWAVE — fires once at button reveal ──
    if(shock.active){
      shock.r+=0.038; shock.al*=0.945;
      if(shock.al<0.012){ shock.active=false; }
      else {
        var sw=DPR*(3.5-shock.r*1.0); if(sw<0.4) sw=0.4;
        x.globalAlpha=shock.al;
        x.strokeStyle=COL_WHITE; x.lineWidth=sw;
        x.beginPath(); x.arc(CXD,CYD,RING*(0.30+shock.r*3.0),0,PI2); x.stroke();
        x.strokeStyle=COL_CYAN; x.lineWidth=DPR*1.2; x.globalAlpha=shock.al*0.50;
        x.beginPath(); x.arc(CXD,CYD,RING*(0.50+shock.r*2.4),0,PI2); x.stroke();
        x.globalAlpha=1;
      }
    }
  }
  if(!LITE) raf=requestAnimationFrame(fr);   // LITE: no full-screen 2D canvas loop competing with the world build
  if(LITE) _liteLoader();

  // Cycle loading messages every 750ms, then reveal button + shockwave at 2.6s
  var msgs=[ /* Lane O: honest states, not invented subsystems */
    'loading the world…',
    'first visit downloads about 30 MB — later visits are faster',
    'press V for first / third person once you are in',
    'hold Shift to sprint · E to interact'
  ];
  var mi=0, ln=document.getElementById('loadNote');
  var msgI=setInterval(function(){ mi=(mi+1)%msgs.length; ln.textContent=msgs[mi]; }, 750);
  if(LITE) clearInterval(msgI);
  // REAL LOADING GATE: don't reveal JACK IN until every asset is loaded AND shaders are pre-compiled,
  // so you drop into a fully-built, stutter-free world — never a half-loaded one.
  var _t0 = Date.now(), _warmed = false;
  if(!LITE) (function _tryReady(){
    var elapsed = Date.now() - _t0;
    // READY GATE: the world is genuinely enterable the moment __worldBuilt is true — every tower,
    // footprint and collider exists. We hold a short 900ms floor only so the warp animation reads,
    // then reveal JACK IN immediately. We deliberately DON'T block on __assetsReady: a single slow
    // or failed agent/texture GLB (which the LoadingManager counts) used to hold the button all the
    // way to the old 9s fallback even though the world was fully walkable. Assets that trickle in a
    // beat late (agent bodies) just pop in behind the already-shown button. Hard 5s fallback so a
    // stuck build can never trap you on the loading screen.
    // SMOOTH INTRO (2026-09-26): also wait for the streamed models (shared load queue) so NOTHING loads during the
    // sky-dive — on integrated GPUs the dive stuttered because GLBs + shader compiles landed mid-flight. Full
    // detail is kept; we just finish loading first (hard cap 25 s so a dead URL can never trap the player).
    var _qs = window.__loadQueueStats ? window.__loadQueueStats() : null, _qBusy = _qs ? (_qs.queued + _qs.active) : 0;
    if(_qs && _qs.total){ var _qp = Math.round(100 * (1 - _qBusy / Math.max(1, _qs.total))); ln.textContent = 'streaming the realms… ' + _qp + '%'; }
    if((window.__worldBuilt && elapsed > 900 && _qBusy === 0) || elapsed > 25000){
      clearInterval(msgI);
      if(!_warmed){
        _warmed = true;
        ln.textContent='compiling the grid…';
        // WARM-UP: compile all shaders + render one frame NOW (behind the intro) so the first
        // frame after you jack in is instant — this is what removes the entry stutter.
        try { if(renderer.compileAsync){ renderer.compileAsync(scene, camera).then(function(){ try{ composer.render(); }catch(_){} }); } else { renderer.compile(scene, camera); composer.render(); } } catch(e){ console.warn('warmup', e && e.message); }   // compileAsync: no main-thread freeze on the loading screen
      }
      var bar=document.getElementById('loadBar'); if(bar) bar.style.width='100%';
      var pl=document.getElementById('loadPct'); if(pl) pl.textContent='100%';
      document.getElementById('enterBtn').classList.add('show');
      ln.textContent='GRID ONLINE · OPERATIVE STANDING BY';
      return;
    }
    // Lane O 2026-12-15: NO fake creep. The bar moves only on real asset
    // progress (LoadingManager onProgress) and the real stream queue above.
    // If it is quiet, the honest note below says so instead of inventing %.
    if(elapsed > 15000 && ln && !/still loading/.test(ln.textContent)) ln.textContent = 'still loading — first visit downloads the whole world (about 30 MB)';
    setTimeout(_tryReady, 200);
  })();

  // ── LIGHT LOADER: progress = the startup steps the SPAWN AREA needs (__LD.critical, see _ldStep); everything else
  //    streams in after entry (time-sliced). Once they're done: async shader warm-up (compileAsync, no main-thread
  //    stall) + two quiet renders behind the screen, then fade straight into the sky-dive — no ENTER click, no warp. ──
  function _liteLoader(){
    setTimeout(function(){ if(!window.__loadPlayable){ var sl = document.getElementById('liteSlow'); if(sl){ sl.style.display = 'block'; sl.textContent = 'First visit downloads the whole world (about 30 MB). It is still working - later visits load much faster.'; } } }, 15000);   // honest slow-load note, never a silent wait (lane O: was 40s, after the 25s force-ready — unreachable)
    try{ if(window.WorldLoadingSlides) window.__liteSlides = window.WorldLoadingSlides.start(document.getElementById('liteSlides')); }catch(_){ }   // agent art slideshow behind the progress bar
    var bar=document.getElementById('liteBar'), pct=document.getElementById('litePct'), stepEl=document.getElementById('liteStep'), tipEl=document.getElementById('liteTip');
    var LABEL={ terrain:'Loading the ground', 'realm-modules':'Raising the realms', buildings:'Building the council towers', canon:'Building the Grid', 'grid-fabric':'Filling the city blocks', 'city-v3':'Lighting the plots', sky:'Painting the sky', warm:'Warming up the renderer' };
    var TIPS=['Press <span>V</span> to switch first / third person.','Hold <span>Shift</span> to sprint.','Press <span>E</span> at a glowing marker to interact.','Press <span>N</span> to fast-forward the day.','The gold ring is the maglev: walk onto a station and press <span>E</span>.','Beat a crossing dragon and its bridge stays open for good.','Press <span>Tab</span> to free the cursor.'];
    var ti=Math.floor(Math.random()*TIPS.length); tipEl.innerHTML=TIPS[ti]; setInterval(function(){ ti=(ti+1)%TIPS.length; tipEl.innerHTML=TIPS[ti]; }, 4500);
    var shown=0, t0=Date.now(), warm=false;
    function set(p, label){ p=Math.max(shown, Math.min(100, Math.round(p))); if(p!==shown){ shown=p; bar.style.width=p+'%'; pct.textContent=p+'%'; } if(label && stepEl.textContent!==label) stepEl.textContent=label; }
    (function tick(){
      var crit=(window.__LD && window.__LD.critical) || [], S=(window.__LD && window.__LD.steps) || {}, done=0, next=null;
      crit.forEach(function(k){ var st=S[k]; if(st && st.t1) done++; else if(!next) next=k; });
      var ready = crit.length ? done>=crit.length : !!window.__worldBuilt;
      if(!ready && Date.now()-t0 < 25000){ set(88*done/Math.max(1,crit.length), LABEL[next] || 'Loading') /* % = share of real startup steps done; 94=warm, 100=ready */; setTimeout(tick, 150); return; }
      if(warm) return; warm=true; set(94, LABEL.warm);
      _ldBegin('warm');
      var p = (renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera)));
      var _wc = /[?&]warmcap=(\d+)/.exec(location.search), _capMs = _wc ? +_wc[1] : 6000;   // ?warmcap=ms overrides the cap (measurement). 2026-11-15 wave1 fix 4: default 30 s -> 6 s on ALL platforms (the proven ?precompile=0 value, now the default so the flag is a no-op alias). The overshoot no longer waits on the loader: bgCompile (top of file) keeps re-running compileAsync every 2.5 s once __loadPlayable (x36), so remaining programs finish lazily in-world instead of blocking entry.
      var _wt0 = performance.now();
      p = Promise.race([p, new Promise(function(r){ setTimeout(r, _capMs); })]);
      p.then(function(){ window.__bootTimings.push({ name: 'warm-programs', at: Math.round(_wt0), ms: Math.round(performance.now() - _wt0), programs: renderer.info.programs ? renderer.info.programs.length : -1, capMs: _capMs }); });   // FREEZE FIX W1: 6 s → 30 s cap; past the cap the rest compiled synchronously on the first in-world frame (21-31 s frame headless). Old PERF note: the whole-scene shader warm-up took 40+ s (the '94%' stall) - cap it; the rest compiles lazily while streaming in. 2026-11-15 wave1 fix 4: cap is 6 s again (above) — bgCompile's post-entry compileAsync loop (verified in this file: gated on __loadPlayable, 2.5 s interval, x36) covers the tail lazily.
      p.catch(function(e){ console.warn('warmup', e && e.message); }).then(function(){
        if(_MOBILE_LITE){ _ldEnd('warm'); set(100); try{ if(window.__liteSlides) window.__liteSlides.stop(); }catch(_){ } setTimeout(function(){ window.__loadPlayable = true; if(!window.__prefetchHold){ document.getElementById('enterBtn').click(); } }, 350); return; }   // MOBILE LITE CUT 2 (2026-11-15, wave1 fix 7 / MOBILE_PASS2_PLAN P-M3): skip the two _introWarming renders on phones — they force-upload every texture built so far in one spike, while the dressing wave may still be parsing. Textures upload lazily during the sky-dive instead (spawn mode is already low-res) and bgCompile keeps warming programs post-entry. The 6 s compile cap itself is global since wave1 fix 4.
        _introWarming = true;   // animate() does quiet composer renders behind the screen (GPU uploads happen now, not on reveal)
        requestAnimationFrame(function(){ requestAnimationFrame(function(){ _ldEnd('warm'); set(100); try{ if(window.__liteSlides) window.__liteSlides.stop(); }catch(_){ } setTimeout(function(){ window.__loadPlayable = true; if(!window.__prefetchHold){ document.getElementById('enterBtn').click(); } }, 350); }); });   // 2026-10-03: was a flat 3 s wait after 100% (dead time); 350 ms = one clean fade
      });
    })();
  }

  // Coming from the dashboard portal (?peek): auto-fire the ENTER flow so you STILL get the GTA
  // sky-dive + portal picker (previously it skipped straight in with no sky-dive).
  // ?prefetch=1 (dashboard idle prefetch, loading stage 2): boot to playable and HOLD —
  // no auto-enter, no audio unlock. The dashboard adopts this frame and calls
  // __releasePrefetch() on the real portal click. ?peek keeps its auto-enter behaviour.
  if (location.search.indexOf('prefetch') >= 0) {
    window.__prefetchHold = true;
    window.__releasePrefetch = function(){ var b = document.getElementById('enterBtn'); if (b) b.click(); };
  } else if(location.search.indexOf('peek')>=0){ (function _waitEnter(){ var b=document.getElementById('enterBtn'); if(b && b.classList.contains('show')){ b.click(); } else setTimeout(_waitEnter, 200); })(); }

  // ── GRID → DIMENSION WARP: neon grid erupts from the button, forms, then rushes forward through a
  //    dimensional gate. Pure 2D canvas (cheap). The world is already loaded + shader-warmed by now,
  //    so when the warp clears you drop straight into a finished world — no pop-in, no stutter. ──
  function _dimensionWarp(done){
    var cv=document.createElement('canvas');
    cv.style.cssText='position:fixed;inset:0;z-index:99999;pointer-events:none';
    document.body.appendChild(cv);
    var ctx=cv.getContext('2d');
    var W,H,cx,cy; function size(){ W=cv.width=innerWidth; H=cv.height=innerHeight; cx=W/2; cy=H/2; } size();
    var t0=performance.now(), DUR=1500, raf2=0;
    function frame(now){
      var p=Math.min(1,(now-t0)/DUR);
      var form=Math.min(1, p/0.55);                 // 0..1 grid forms (first 55%)
      var open=p>0.55 ? (p-0.55)/0.45 : 0;          // then the gate rushes open
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle='rgba(2,4,9,'+(0.25+0.55*form)+')'; ctx.fillRect(0,0,W,H);
      var maxR=Math.hypot(W,H)*0.60*form;
      ctx.save(); ctx.translate(cx,cy);
      // concentric neon squares expanding from the button — the grid "opening"
      ctx.rotate(open*0.14);                          // slight twist as the gate opens = more energy
      var N=15;
      for(var i=1;i<=N;i++){
        var f=i/N, s=(f*maxR)*(1+open*2.6*f);        // on open, rings fly outward = tunnel rush toward you
        var a=Math.max(0,(1-f)*0.85)*(0.35+0.65*form);
        ctx.lineWidth=1.6+open*2.6;
        // forming = cyan→violet gradient of depth; opening = hot gold/white rush
        ctx.strokeStyle= open>0 ? 'rgba(255,'+(190+Math.round(60*(1-f)))+','+(110+Math.round(90*open))+','+a+')'
                                : 'rgba('+(39+Math.round(120*f))+','+(224-Math.round(70*f))+',255,'+a+')';
        ctx.strokeRect(-s,-s,s*2,s*2);
      }
      // radial spokes lock the grid together, then stretch on open
      for(var k=0;k<16;k++){
        var ang=k/16*Math.PI*2, rr=maxR*(1+open*3.0);
        ctx.lineWidth=1+open*1.2;
        ctx.strokeStyle= open>0 ? 'rgba(255,224,150,'+(0.30*form)+')' : 'rgba(120,180,255,'+(0.24*form)+')';
        ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(ang)*rr, Math.sin(ang)*rr); ctx.stroke();
      }
      ctx.restore();
      // violet bloom rising through the forming grid (adds depth before the gate blows open)
      if(form>0.05 && open<0.6){
        var vb=ctx.createRadialGradient(cx,cy,0,cx,cy,Math.max(W,H)*0.5);
        var va=0.10*form*(1-open);
        vb.addColorStop(0,'rgba(160,107,255,'+va+')'); vb.addColorStop(0.55,'rgba(90,60,200,'+(va*0.5)+')'); vb.addColorStop(1,'rgba(90,60,200,0)');
        ctx.fillStyle=vb; ctx.fillRect(0,0,W,H);
      }
      // dimensional flash blowing out from the center as the gate opens
      if(p>0.72){
        var fl=(p-0.72)/0.28;
        var g=ctx.createRadialGradient(cx,cy,0,cx,cy,Math.max(W,H)*(0.15+0.6*fl));
        g.addColorStop(0,'rgba(255,250,235,'+fl+')'); g.addColorStop(0.45,'rgba(255,224,150,'+(fl*0.55)+')'); g.addColorStop(0.75,'rgba(120,230,255,'+(fl*0.4)+')'); g.addColorStop(1,'rgba(120,230,255,0)');
        ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
      }
      if(p<1){ raf2=requestAnimationFrame(frame); }
      else { try{cv.remove();}catch(_){} done&&done(); }
    }
    raf2=requestAnimationFrame(frame);
  }

  document.getElementById('enterBtn').addEventListener('click', function(){
    var btn=this; if(btn._used) return; btn._used=true;   // ignore double-clicks
    cancelAnimationFrame(raf);                             // stop the intro canvas — no competing frames
    try{ window.__worldWarmup && window.__worldWarmup(); }catch(_){}  // warm the 3D pipeline behind the warp → kills the reveal hitch
    btn.style.transition='transform .18s,opacity .3s'; btn.style.transform='scale(1.35)'; btn.style.opacity='0';
    // Kick off audio + STAGGERED character preloads NOW (during the ~1.5s warp) so they're ready on landing.
    (window.WorldOperatives ? [window.WorldOperatives.defaultCode()] : AGENTS.map(function(a){ return a.codename; })).forEach(function(c, i){ setTimeout(function(){ _pcPreload(c); }, i * 500); });   /* LOAD SPEED: only the default operative (the others load when you click them in the picker) - was all 8 forge bases = 28 MB */   // only the operatives you own (bases are free; premium preload once unlocked)
    // Owner: no background music. Skip the ambient synth bed (_audio.start) and the radio auto-start;
    // keep only the one-shot warp SFX. The radio can still be started manually from the stations UI.
    try{ if(_audio && !LITE){ _audio.playSFX('warp'); } }catch(e){}
    // fade the boot text out under the forming grid
    setTimeout(function(){ var ii=document.getElementById('introInner'); if(ii){ ii.style.transition='opacity .45s'; ii.style.opacity='0'; } }, 300);
    // run the grid→dimension transition, THEN drop into the already-loaded world
    (LITE ? function(done){ done(); } : _dimensionWarp)(function(){
      var intro=document.getElementById('intro'); intro.classList.add('gone');
      document.body.classList.add('in-world');   // hides the on-screen cursor-mode pill (Tab/ESC still work)
      setTimeout(function(){ intro.style.display='none'; }, 500);
      if(worldSpawn){ worldSpawn.startSkydive(); setTimeout(function(){ worldSpawn.openPicker(); }, 650); }
      else { _safeLock(); }
    });
  });
})();

// ── SOLID BUILDING COLLISION (BUG FIX) ──────────────────────────────────────
// The shared world-collision.js used radii (SHADDAI 34 / agents 24 / marketplace 22) that are
// far smaller than the real footprints, so the player walked through most of each building.
// Build correctly-sized circle colliders ONCE from WORLD_LAYOUT: SHADDAI temple r55,
// each of the 6 agent buildings r44, the marketplace r40.
// Collider radii sized to the ACTUAL (now bigger) building walls (footprint * ~0.34), so you can no
// longer walk through walls. Each collider also stores a DOOR direction (pointing toward world-center,
// which is the side you approach & spawn from) — the resolver leaves that arc open so you can walk
// straight up to the entrance and get the [E] prompt instead of bouncing off an invisible circle.
// radii = footprint * 0.46 (the actual facade distance) so the wall is SOLID right where you see it —
// no more walking through the visible wall before the collider catches you.
const _BLDG_R = { SHADDAI:76, NEXUS:63, QUILL:118, PIKADON:65, TURTLE:63, ZEROX:65, ORACLE:62 };  // QUILL library enlarged 1.5× → collider now faceR=258·0.46≈118 (was 78) so the bigger walls stay solid
const _CYL_BLDG = { NEXUS:true, ORACLE:true };   // these two are ROUND (cylinder) — everything else is a BOX
const _bldgColliders = (function(){
  const list=[]; const L=window.WORLD_LAYOUT;
  if(L && Array.isArray(L.sectors)){
    L.sectors.forEach(function(s){ if(!s || !s.pos) return;
      if(s.code==='SHADDAI') return;   // center is now the OPEN community forum (temple moved up to its own island off The Sky Nexus) — no collider
      const cx=s.pos[0], cz=s.pos[1];
      const cl=Math.hypot(cx,cz);
      // door faces world-center; SHADDAI sits AT center so its door faces -z (matches the temple front)
      const dnx = cl<1 ? 0 : -cx/cl, dnz = cl<1 ? -1 : -cz/cl;
      list.push({ cx:cx, cz:cz, r:(_BLDG_R[s.code]||50), dnx:dnx, dnz:dnz, box:!_CYL_BLDG[s.code] });
    });
  }
  // (old standalone marketplace collider removed — the marketplace now lives in the central hub; its stalls are
  //  solid via window.__hubColliders, handled in _resolveBuildingCollision.)
  return list;
})();
// ── BUILDING ENTRANCES (owner: "cool looking buildings as models but no way to walk up or into the building"): every council building gets a REAL entrance
//    built exactly where its collider stops you and its [E] door cone fires: gold gate + lintel, stepped approach, glowing door in the building colour, name sign, tall light pillar (visible from far) ──
(function buildEntrances(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const L = window.WORLD_LAYOUT, D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!L || !L.sectors || !H || !H.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  const goldM = new THREE.MeshStandardMaterial({ color: 0xD4AF37, metalness: 0.85, roughness: 0.3, emissive: 0x6b5410, emissiveIntensity: 0.35 }), stoneM = new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.7, metalness: 0.2 });
  const pilG = new THREE.CylinderGeometry(2.3, 2.8, 1, 16), boxG = new THREE.BoxGeometry(1, 1, 1), planeG = new THREE.PlaneGeometry(1, 1), beamG = new THREE.CylinderGeometry(2, 4, 1, 10, 1, true);
  const root = new THREE.Group(); root.name = 'building-entrances'; scene.add(root); window.__entrances = [];
  L.sectors.forEach(function(sec){ if(!sec || !sec.pos || sec.code === 'SHADDAI') return;
    const cx = sec.pos[0], cz = sec.pos[1], r = (_BLDG_R[sec.code] || 50), cl = Math.hypot(cx, cz) || 1, fx = -cx / cl, fz = -cz / cl, round = !!_CYL_BLDG[sec.code];
    let nx, nz, px, pz; if(round){ nx = fx; nz = fz; px = cx + nx * r; pz = cz + nz * r; } else if(Math.abs(fx) >= Math.abs(fz)){ nx = Math.sign(fx) || 1; nz = 0; px = cx + nx * r; pz = cz + fz / Math.abs(fx) * r * 0; } else { nx = 0; nz = Math.sign(fz) || 1; px = cx; pz = cz + nz * r; }
    if(!round && nz === 0) pz = cz; const gy = H.heightAt(px, pz), col = new THREE.Color(sec.color || 0x27e0ff);
    const g = new THREE.Group(); g.position.set(px, gy, pz); g.rotation.y = Math.atan2(nx, nz); root.add(g);   // local +z = outward from the building
    const gw = 15, gh = 36;
    [-1, 1].forEach(function(sd){ const pl = new THREE.Mesh(pilG, goldM); pl.scale.set(1, gh, 1); pl.position.set(sd * gw, gh / 2, 3); g.add(pl); const ledM = new THREE.MeshBasicMaterial({ color: col }); const led = new THREE.Mesh(boxG, ledM); led.scale.set(0.7, gh - 4, 0.7); led.position.set(sd * (gw - 3.2), gh / 2, 4.2); g.add(led); });
    const lin = new THREE.Mesh(boxG, goldM); lin.scale.set(gw * 2 + 10, 4.5, 7); lin.position.set(0, gh + 2, 3); g.add(lin);
    const door = new THREE.Mesh(planeG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); door.scale.set(gw * 2 - 4, gh - 2, 1); door.position.set(0, (gh - 2) / 2 + 0.5, 1.5); g.add(door);
    [[2.2, 5], [1.5, 10], [0.8, 15]].forEach(function(st, i){ const sp = new THREE.Mesh(boxG, stoneM); sp.scale.set(gw * 2 + 16 + i * 6, st[0], 6); sp.position.set(0, st[0] / 2, st[1] + 3); g.add(sp); });   // 3-step approach rising to the door
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 168; const cx2 = cv.getContext('2d'); cx2.fillStyle = 'rgba(8,12,28,0.92)'; cx2.fillRect(0, 0, 768, 168); cx2.strokeStyle = '#D4AF37'; cx2.lineWidth = 7; cx2.strokeRect(6, 6, 756, 156);
    cx2.fillStyle = '#D4AF37'; cx2.font = '700 74px Georgia,serif'; cx2.textAlign = 'center'; cx2.textBaseline = 'middle'; cx2.fillText(String(sec.code), 384, 62); cx2.fillStyle = '#' + col.getHexString(); cx2.font = '600 40px Georgia,serif'; cx2.fillText(String(sec.name || '') + '   \u2022   [E] ENTER', 384, 128);
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.Mesh(planeG, new THREE.MeshBasicMaterial({ map: tx, transparent: true })); sign.scale.set(46, 10, 1); sign.position.set(0, gh + 11, 6.8); g.add(sign);
    const beam = new THREE.Mesh(beamG, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); beam.scale.set(1, 520, 1); beam.position.set(0, 260, 2); g.add(beam);
    window.__entrances.push({ code: sec.code, x: px, z: pz, nx: nx, nz: nz }); });
  console.info('[entrances] built', window.__entrances.length);
  if(window.WorldMerge) try{ root.userData.bake = window.WorldMerge.bake(root, THREE, { name: 'entrances' }); }catch(e){ console.warn('[entrances] bake skipped', e && e.message); }   // PERF 2026-10-04: all static (~66 draws)
}, 1000); })();
// SHAPE-AWARE solid collision with a real door opening:
//  • BOX buildings → axis-aligned box (blocks flat faces AND corners correctly — no "barrier at the face
//    but walk-through at the corner" any more); pushed out along the axis of least penetration (slides).
//  • ROUND buildings (NEXUS/ORACLE) → circle.
//  Buildings are now FULLY SOLID — no door gap. You can never walk through a wall. To go inside you walk
//  up to the door (the "[E] ENTER" prompt fires at the wall) and press E → cutscene → the interior room.
//  Cheap: a few compares, no allocations.
function _resolveBuildingCollision(){
  const BUF=3.0;   // player radius — stop this far OUTSIDE the wall so the camera never clips INTO the building (the "I disappear" bug)
  for(let i=0;i<_bldgColliders.length;i++){
    const c=_bldgColliders[i];
    const dx=playerPos.x-c.cx, dz=playerPos.z-c.cz;
    if(c.box){
      const h=c.r, hb=h+BUF;
      if(Math.abs(dx)<hb && Math.abs(dz)<hb){               // within the buffered box → push out to hb (outside the wall)
        const penX=hb-Math.abs(dx), penZ=hb-Math.abs(dz);
        if(penX<penZ) playerPos.x = c.cx + (dx<0?-hb:hb);
        else          playerPos.z = c.cz + (dz<0?-hb:hb);
      }
    } else {
      const rb=c.r+BUF, d2=dx*dx+dz*dz;
      if(d2 < rb*rb){                                       // within the buffered circle → push out to rb
        const d=Math.sqrt(d2)||0.0001;
        playerPos.x = c.cx + (dx/d)*rb;
        playerPos.z = c.cz + (dz/d)*rb;
      }
    }
  }
  // CENTRAL MARKETPLACE stalls + fountain are solid too — window.__hubColliders = [{cx,cz,r},...] set when the
  // marketplace center builds. Simple solid circles (you walk the aisles, not through the stalls).
  const hc = window.__hubColliders;
  if(hc){ for(let i=0;i<hc.length;i++){ const c=hc[i];
    const dx=playerPos.x-c.cx, dz=playerPos.z-c.cz, d2=dx*dx+dz*dz;
    if(d2 < c.r*c.r){ const d=Math.sqrt(d2)||0.0001; playerPos.x=c.cx+(dx/d)*c.r; playerPos.z=c.cz+(dz/d)*c.r; } } }
}

// ── main loop ──
const fwd=new THREE.Vector3(), right=new THREE.Vector3(), tmp=new THREE.Vector3(), _dv=new THREE.Vector3();
// smooth-movement scratch (pooled, no per-frame alloc)
const _vel=new THREE.Vector3(), _moveDir=new THREE.Vector3(), _targetVel=new THREE.Vector3(), _camTarget=new THREE.Vector3();
let _smoothBaseY;   // eased camera ground height — kills the vertical jitter from raw per-frame terrain sampling
// EDGE-FALL GUARD: the elevated floor height the player stood on last frame (a Sky-Nexus arrival deck /
// skybridge / temple island), or null when on plain terrain. If a move would step them OFF that deck into
// empty air (elevator groundY vanishes while they're still up high), we revert the horizontal move so the
// deck edge acts like a wall you slide along instead of a cliff you plummet from. Owner: "you can fall off
// structures." Pure scalar, zero per-frame allocation.
let _lastDeckY = null;
let _avatarYaw=0, _avatarYawInit=false;   // eased character facing — turns smoothly instead of snapping
// shortest-path angle interpolation (handles the ±π wrap so turning never spins the long way)
function _lerpAngle(a, b, t){ let d=b-a; while(d>Math.PI)d-=6.283185307; while(d<-Math.PI)d+=6.283185307; return a+d*t; }
let _swimming=false;   // SWIM LAW: true while floating on a water surface (slower move, no seafloor walking)
let _pctl = null, _pctlOut = null, _pctlOn = false, _pctlWasOn = false, _pctlDeckY = null, _walkToggle = false;
addEventListener('keydown', e=>{ if(e.code==='CapsLock' && !e.repeat) _walkToggle = !_walkToggle; });
const clock=new THREE.Clock();
// RIDEABLE VOYAGERS REMOVED (owner: "there's a car and a space vehicle under shaddai ... sloppy").
// The stub KEPT the movement hooks (speed/baseY/flyControl/update/mode) alive — and now
// world-actions.js REPLACES the stub with the hoverboard + tricks + Sparks economy.
// The board only spawns at the plaza + the sea dock (contextual, not random clutter).
let veh = { mode:false, speed:function(s){ return s; }, baseY:function(g){ return g; }, flyControl:function(){}, update:function(){} };
let _acLoader = null;
try{
  _acLoader = new GLTFLoader(__loadMgr);
  _acLoader.setDRACOLoader(dracoLoader); _acLoader.setMeshoptDecoder(MeshoptDecoder);
  if (window.buildWorldActions) veh = window.buildWorldActions({
    THREE, scene, loader: _acLoader,
    playerPosGetter: function(){ return playerPos; },
    isShift: function(){ return !!(keys['ShiftLeft']||keys['ShiftRight']); },
    // ── VEHICLES V2 (docs/VEHICLES-V2.md) ──
    bikeMesh: gridBike,
    avatar: playerAvatar,
    heightAt: function(x,z){ return window.WORLD_HEIGHT_AT ? window.WORLD_HEIGHT_AT(x,z) : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(x,z) : 0); },
    getColliders: function(){ return (window.WORLD_LAYOUT && window.WORLD_LAYOUT.realmColliders) || []; },
  });
}catch(e){ console.warn('world-actions init failed:', e && e.message); }
// HOVERBOARD V2 (world-hoverboard.js) — O to ride. Shares the GLTF loader (meshopt+draco).
let hover = null;
try{
  if (window.buildWorldHoverboard && _acLoader) hover = window.buildWorldHoverboard({
    THREE, scene, loader: _acLoader, playerPos,
    heightAt: function(x,z){ if(window.__hoverLeague && window.__hoverLeague.active()){ const _h = window.__hoverLeague.heightAtWorld(x,z); if(isFinite(_h)) return _h; } return window.WORLD_HEIGHT_AT ? window.WORLD_HEIGHT_AT(x,z) : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(x,z) : 0); },   // HOVER LEAGUE: rim quarter-pipe while a match runs
    colliders: function(){ return (window.WORLD_LAYOUT && window.WORLD_LAYOUT.realmColliders) || []; },
    time: function(){ return clock.elapsedTime; },
  });
  window.__hover = hover;   /* probe handle (tools/_skate-probe.cjs) */
}catch(e){ console.warn('world-hoverboard init failed:', e && e.message); }
// HOVER COMBAT (2026-11-30): fighting while hovering — presentation synced to the existing
// hit frame; damage path untouched (playerBasicAttack owns every number).
let _hoverCombat = null;
try{ if (window.WorldHoverCombat) _hoverCombat = window.__hoverCombat = window.WorldHoverCombat.create(); }catch(e){ console.warn('world-hover-combat init failed:', e && e.message); }
// SWIM COMBAT (2026-11-30): fighting in water — presentation synced to the existing hit
// frame; damage path untouched (playerBasicAttack owns every number). Boats stay safer.
let _swimCombat = null;
try{ if (window.WorldSwimCombat) _swimCombat = window.__swimCombat = window.WorldSwimCombat.create(); }catch(e){ console.warn('world-swim-combat init failed:', e && e.message); }
function _swimCombatCtx(){ const sv = window.WorldSurvival && window.WorldSurvival.state; const diving = !!(sv && (sv.diving || sv.underwater)); const spd = Math.hypot(_vel.x, _vel.z) / V4_U; return { swimming: !!_swimming, state: diving ? 'dive' : (spd < 0.35 ? 'tread' : 'surface'), speedMps: spd }; }
function _hoverCombatCtx(){ const st = (hover && hover.state) ? hover.state() : {}; return { riding: !!(hover && hover.isRiding && hover.isRiding()), airborne: !!(hover && hover.isAirborne && hover.isAirborne()), speedMS: hover && hover.speedMS ? hover.speedMS() : 0, yawRate: st.yawRate || 0, boosting: !!(keys['ShiftLeft'] || keys['ShiftRight']) }; }
// RIDERS (world-riders.js, docs/RIDERS.md): the player's agent SITS on the Grid Bike and the dragon saddle (IK on its own
// bones); AI companions ride sky-traffic ships. Hoverboard tricks → toast + 'shaddai:trick' event (SKATE feed).
let _riders = null;
try{
  if (window.buildRiders) {
    _riders = window.__riders = window.buildRiders({ THREE, scene, cloneSkinned, loadCharacter: function(c){ return _pcPreload(c); } });
    if (veh.bike) { veh.bike.setAvatar(null); window.__riderBike = _riders.bikeVehicle(gridBike, veh.bike.points, veh.bike); }   // riders owns the bike rider now
  }
  if (hover && hover.onTrick) hover.onTrick(function(e){
    try{ window.dispatchEvent(new CustomEvent('shaddai:trick', { detail: e })); }catch(_){}
    if (e.kind === 'summary' && window.__toast) window.__toast(e.clean ? ('Clean +' + e.score + (e.combo > 1 ? '  x' + e.combo + ' COMBO' : '')) : 'BAIL');
  });
}catch(e){ console.warn('world-riders init failed:', e && e.message); }
// PLAYER CONTROLLER - real ground, slopes, steps, walls, jump/roll/climb/land compression (docs/PLAYER-CONTROLLER.md)
try{
  if (window.buildPlayerController) {
    const _terrH = function(x,z){ return window.WORLD_HEIGHT_AT ? window.WORLD_HEIGHT_AT(x,z) : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(x,z) : 0); };
    _pctl = window.buildPlayerController({
      THREE,
      heightAt: function(x,z){
        if (window.__groundAtHooks) for (let _k = 0; _k < window.__groundAtHooks.length; _k++) { const _g = window.__groundAtHooks[_k](x, z); if (_g != null && isFinite(_g)) return _g; }   // marketplace floor / building upper floors
        let h = _terrH(x,z);
        if (_pctlDeckY != null && _pctlDeckY > h && Math.abs(x-playerPos.x) < 4 && Math.abs(z-playerPos.z) < 4) h = _pctlDeckY;
        if (window.WORLD_BRIDGE_GROUNDY) { const b = window.WORLD_BRIDGE_GROUNDY(x, z, playerPos.y, 2.5); if (b !== null && b > h) h = b; }
        return h;
      },
      colliders: window.buildPlayerController.worldColliders(window),
      skipWalls: function(){ return !!(window.__bazaar && window.__bazaar.isInside()); },   // the surface city's walls do not exist in the cavern
      tune: /[?&]slow=1/.test(location.search) ? {} : { walk: 4.4, run: 9.5, sprint: 17, staminaSeconds: 14 },   // 2026-10-11 owner: "walking is very slow" - the world is ~6 km, so alpha runs 9.5 m/s / sprints 17 (?slow=1 = old 6.5 / 9.5)
      waterHeightAt: MAP_V4 ? function(x,z){ const cw = window.__castleDeepWaterAt ? window.__castleDeepWaterAt(x,z) : null; if(cw != null) return cw; return _v4Water ? _v4Water.waterHeightAt(x,z) : null; } : function(){ return 0.05; },   /* castle-deep lane: flooded deep counts as water */
      currentAt: MAP_V4 ? function(x,z,d){ return _v4Water && _v4Water.currentAt ? _v4Water.currentAt(x,z,null,d) : null; } : null,   /* shared wave-field current pushes the swimmer */
    });
  }
}catch(e){ console.warn('player controller init failed:', e && e.message); _pctl = null; }

// TACTICS ENGINE (§14.3.1): FFT grid battles — the Colosseum's ENTER FIGHT launches a
// real match (sparks stake in, pool out on victory; bot units pick their own moves).
let worldTactics = null;
try {
  if (window.buildWorldTactics) worldTactics = window.buildWorldTactics({
    sparks: { get: function(){ return veh && veh.sparks ? veh.sparks() : 0; },
             add:  function(n){ if (window.ShdSparks) window.ShdSparks.add(n, 'tactics', 'Colosseum tactics'); } },
  });
}catch(e){ console.warn('world-tactics init failed:', e && e.message); }

// ══════════════════════════════════════════════════════════════════════════
// FPS-ADAPTIVE QUALITY GOVERNOR — auto-tunes render quality to hold 50-60fps
// Inspect with: console.log(window.__quality) or window.__quality in devtools
// ══════════════════════════════════════════════════════════════════════════
const _Q = {
  // 4 tiers: LOW → MEDIUM → HIGH → ULTRA
  // Each tier defines: pixelRatio cap, bloom strength (0=off), prop/NPC cull radius
  tiers: [
    { name:'POTATO', pr:0.55, bloomStr:0,    cullR:170,  af:4  },  // weak GPUs settle here — still playable
    { name:'LOW',    pr:0.75, bloomStr:0,    cullR:230,  af:8  },
    { name:'MEDIUM', pr:1.0,  bloomStr:0.14, cullR:260,  af:8  },  // FPS (2026-11-27): was 220, below LOW's 230 — tier-up shrank the animation/model cull radius; monotonic now
    { name:'HIGH',   pr:1.2,  bloomStr:0.22, cullR:360,  af:16 },
    { name:'ULTRA',  pr:1.5,  bloomStr:0.28, cullR:9999, af:16 },
  ],
  tier:    1,    // start at LOW — smooth first impression; governor climbs within seconds if the machine is fast
  fps:     55,   // EMA fps estimate (seeded at 55 to avoid false-fast on first few frames)
  below45: 0,    // accumulated seconds spent below 45 fps (triggers step-down)
  above58: 0,    // accumulated seconds spent above 58 fps (triggers step-up)
  cooldown:0,    // seconds before next tier change is allowed (hysteresis)
};
window.__quality = _Q.tiers[_Q.tier].name;
window.__fpsNow = function(){ return _Q.fps; };
const _FARCUT_OFF = /[?&]farcut=0\b/.test(location.search);   // ?farcut=0 = no draw-distance cut at any tier (full 48000u far)
const _edgeFarDir = new THREE.Vector3();   // reused by the per-frame edge far exemption in animate() (no per-frame alloc)

// === C9 AF BEGIN ===
// C-9 per-tier terrain anisotropy (FPS_RESEARCH_2.md): POTATO 4 (bandwidth-bound phones),
// LOW/MEDIUM 8 (current behaviour), HIGH/ULTRA 16 (desktop quality upgrade — sharper grazing
// terrain, small bandwidth cost). ?af=N pins one value for every tier (off-switch: ?af=8 =
// current behaviour at all tiers). Capped by the GPU's max anisotropy. No-op until the v4
// terrain lands (worldTerrain.api is null before then); the terrain-side setter is idempotent,
// so per-resize tier re-applies never re-upload textures. Intended value always lands in
// window.__terrainAF for the perf HUD / debugging.
function _applyTerrainAF(){
  try{
    var t = _Q.tiers[_Q.tier]; if(!t) return;
    var m = /[?&]af=([0-9]+)/.exec(location.search);
    var af = m ? parseInt(m[1], 10) : t.af;
    if(!isFinite(af)) af = t.af;
    af = Math.max(1, Math.min(16, af));
    try{ var mx = renderer.capabilities && renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 16; af = Math.min(af, mx || 16); }catch(_){}
    window.__terrainAF = af;
    var api = (typeof worldTerrain !== 'undefined' && worldTerrain && worldTerrain.api) ? worldTerrain.api : null;
    if(api && typeof api.setAnisotropy === 'function') api.setAnisotropy(af);
  }catch(e){}
}
// === C9 AF END ===
try{ const _gl = renderer.getContext(), _dbg = _gl.getExtension('WEBGL_debug_renderer_info'); window.__gpuName = _dbg ? String(_gl.getParameter(_dbg.UNMASKED_RENDERER_WEBGL)) : ''; }catch(_){}   // info only: every GPU starts on the normal tier (LOW) and the governor adapts

function _applyQualityTier(idx){
  if(idx < 0) idx = 0;
  if(idx >= _Q.tiers.length) idx = _Q.tiers.length - 1;
  if(_MOBILE_LITE && idx > 1) idx = 1;
  if(_GL_RECOVER && idx > _glRec.cap) idx = _glRec.cap;   // GL RECOVERY: after a context loss the session stays downgraded (LOW, then POTATO) — governor step-up, perf HUD and Navi all funnel through here, so nothing climbs back into the reset. Fresh session = uncapped; ?glrecover=0 = off.   // MOBILE LITE (FIX-A): hard cap at LOW on phones — the governor's step-up, the perf HUD and Navi all funnel through here, so a phone can never climb to MEDIUM/HIGH/ULTRA (bloom + pr 1.0-1.5 + cull 9999 = the post-entry memory/fill cliff). Desktop uncapped.
  const t = _Q.tiers[idx];
  const pr = Math.min(devicePixelRatio, t.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  // Size composer to physical pixel count so bloom renders at correct resolution
  // FPS FIX 2026-10-08: EffectComposer.setSize already multiplies by its own _pixelRatio (captured from the renderer at
  // construction), so passing innerWidth*pr scaled the bloom targets twice (1.6-2.25x the pixels on a scaled laptop screen).
  composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
  _sizeBloom();   // WAVE4 C-1: composer.setSize just reset the bloom pass to full size — re-apply the half-res size (no-op with ?bloomres=full)
  bloom.strength = t.bloomStr;
  if(window.__vfx) window.__vfx.setTier(t.name);   // particle budget follows the quality tier
  bloom.enabled  = t.bloomStr > 0;   // at POTATO/LOW fully SKIP the multi-pass bloom (was still rendering it at strength 0 = wasted GPU)
  // DRAW DISTANCE (owner 2026-10-16: "there CANT be any lag"): the two lowest tiers stop drawing past 4 km / 6 km (frustum culling drops
  // far terrain tiles, towns and props; the sky follows the camera so it never clips). MEDIUM+ keep the full 12 km view. ?farcut=0 = off.
  // EDGE EXEMPTION (2026-11-28, sweep lane C): that base cut clipped the cloud ring (4.8-8.6 km) + east sky cluster (5.1-6.5 km) from the
  // centre, so POTATO/LOW never saw the outside realms. The base cut stays; per frame (see animate) the far plane extends only as far as
  // the edge landmarks actually in view require (__edgeRealms.farRequired), so the exemption is scoped to the ring/cluster, not the scene.
  if(!_FARCUT_OFF){ const FAR_M = { POTATO: 4000, LOW: 6000 }; window.__qFar = FAR_M[t.name] ? FAR_M[t.name] * 7 / 1.8 : 48000;
    if(camera.far !== window.__qFar){ camera.far = window.__qFar; camera.updateProjectionMatrix(); } window.__qFarEff = camera.far; }
  _Q.tier = idx;
  window.__quality = t.name;
  window.__w3dTierIdx = idx;   // broadcast for the LOD systems (clusters/fill/realmprops tighten their bands on weak GPUs, restore on fast ones)
  if(typeof _v4Sky !== 'undefined' && _v4Sky) _v4Sky.setQuality(t.name);   // shadow map size + cadence
  if(typeof _v4Water !== 'undefined' && _v4Water && _v4Water.setQuality) _v4Water.setQuality(t.name);   // water detail/caustics/refraction gains (heights unchanged)
  _applyTerrainAF();   // C-9: terrain anisotropy follows the tier (POTATO 4 / LOW+MEDIUM 8 / HIGH+ULTRA 16, ?af=N pins)
  // At the low tiers, hide the agents' additive aura/crown particles — they're pure eye-candy and the
  // heaviest transparent OVERDRAW in the scene. Restored automatically when the governor climbs back up.
  try {
    if (typeof agentSprites !== 'undefined' && agentSprites.length){
      const _fx = (t.name !== 'POTATO' && t.name !== 'LOW');   // hide auras at the two lowest tiers — pure eye-candy, heaviest transparent OVERDRAW; restored when the governor climbs
      for (let _i=0;_i<agentSprites.length;_i++){ const _s=agentSprites[_i];
        if(_s.aura && _s.aura.points) _s.aura.points.visible=_fx; else if(_s.aura && _s.aura.visible!==undefined) _s.aura.visible=_fx;
        if(_s.crown) _s.crown.visible=_fx;
      }
    }
  } catch(e){}
  console.log('[SHADDAI quality] tier →', t.name,
    '| pixelRatio:', pr.toFixed(2),
    '| bloom:', t.bloomStr,
    '| cullR:', t.cullR);
}

// ── STATIC MERGE PASS (draw-call cut, nothing removed) ──
// The probe found ~1,250 UNNAMED tiny meshes (glow discs, panels, rings, spawn decorations)
// costing ~195k tris but ~1,250 DRAW CALLS, plus ~334 unnamed InstancedMeshes (building chunks)
// at 187k tris / 334 draws — draw calls are the biggest CPU cost on HD 620.
// This pass merges them per material (opaque + additive-blended only; normal transparents are
// skipped because alpha sort order matters). InstancedMeshes are BAKED (instances → real vertices,
// same tris as drawn, ~6 MB extra memory). Animated objects are excluded. Originals are
// HIDDEN, not removed — everything is recoverable if anything looks wrong.
const _MERGE_GROUPS_OK = { 'world-fal-props': 1 };   // named groups whose content is fully static — safe to merge
let _skipCache = null;
function _mergeSkipSet(){   // animated objects (excluded from both dedup and merge) — cached
  if(_skipCache) return _skipCache;
  const skip = new Set();
  const addSub = function(o){ if(!o || skip.has(o)) return; skip.add(o); if(o.traverse) o.traverse(function(c){ skip.add(c); }); };
  if(typeof portals !== 'undefined') for(const p of portals){ addSub(p.ring); addSub(p.inner); }
  if(typeof visitors !== 'undefined') for(const v of visitors){ addSub(v.mesh); }
  if(typeof MARKETPLACE !== 'undefined' && MARKETPLACE.stalls) for(const s of MARKETPLACE.stalls){ addSub(s.disp); }
  if(typeof danceTiles !== 'undefined') for(const tl of danceTiles){ addSub(tl); }
  if(typeof pads !== 'undefined') for(const p of pads){ addSub(p.disc); addSub(p.ring); addSub(p.beam); addSub(p.panel); addSub(p.frame); addSub(p.fruit); }
  if(typeof bridges !== 'undefined') for(const b of bridges){ addSub(b.grp); }
  if(typeof models !== 'undefined') for(const k in models){ if(models[k] && models[k].model) addSub(models[k].model); }
  if(typeof agentSprites !== 'undefined') for(const s of agentSprites){ addSub(s.body); addSub(s.aura); addSub(s.crown); addSub(s.frame); addSub(s.ring); }
  if(typeof MKT !== 'undefined') addSub(MKT.group);
  if(window._arcadeKiosk) addSub(window._arcadeKiosk.mesh || window._arcadeKiosk);
  _skipCache = skip; return skip;
}
// MATERIAL DEDUP (handoff item 3): 1,564 unique materials for 7,475 MeshStandard — most are identical
// duplicates (same color/rough/metal/map, different uuid). Re-pointing duplicates to one instance
// lets the static merge form big batches (334 building IMs → ~dozens), cuts shader programs and
// texture memory. Visually identical: the duplicates are byte-equal. Animated objects excluded.
function _dedupMaterials(){
  try{
    const skip = _mergeSkipSet(), seen = new Map();
    let n = 0;
    scene.traverseVisible(function(o){
      if(!o.isMesh || !o.material || Array.isArray(o.material)) return;
      for(let a = o; a; a = a.parent){ if(skip.has(a)) return; }
      const m = o.material;
      const key = (m.color ? m.color.getHexString() : '-') + '|' + (m.roughness != null ? (+m.roughness).toFixed(3) : '-') + '|' +
        (m.metalness != null ? (+m.metalness).toFixed(3) : '-') + '|' + (m.emissive ? m.emissive.getHexString() : '-') + '|' +
        (m.emissiveIntensity != null ? (+m.emissiveIntensity).toFixed(3) : '-') + '|' + (m.map ? m.map.uuid : '-') + '|' +
        (m.transparent ? 1 : 0) + '|' + (m.blending || 0) + '|' + (m.opacity != null ? (+m.opacity).toFixed(3) : '-') + '|' + (m.side || 0) + '|' + (m.type || '') + '|' +
        (m.vertexColors ? 1 : 0) + '|' + (m.flatShading ? 1 : 0) + '|' + (m.wireframe ? 1 : 0) + '|' + (m.depthWrite === false ? 0 : 1);
      if(seen.has(key)){ if(o.material !== seen.get(key)){ o.material = seen.get(key); n++; } }
      else seen.set(key, m);
    });
    console.info('[mat-dedup] re-pointed ' + n + ' duplicate materials');
  }catch(e){ console.warn('[mat-dedup] failed:', e && e.message); }
}
function _staticMerge(){
  if(window.__isMobile) return;   // MOBILE (2026-10-04: phones froze): the merge duplicates geometry = memory spike; phones skip it
  if(window.__staticMergeN >= (/[?&]merge3=1/.test(location.search) ? 3 : 1)) return;   /* FREEZE FIX 2026-10-04: passes 2+3 (+40 s, +100 s) hitched mid-play; one pass right after load (?merge3=1 = old behaviour) */ window.__staticMergeN = (window.__staticMergeN || 0) + 1;   // up to 3 passes: +8s, +40s, +100s — later passes catch meshes the streaming steps added
  try{
    _dedupMaterials();
    const skip = _mergeSkipSet();
    const cand = [];
    scene.traverseVisible(function(o){
      if(!o.isMesh || !o.geometry || o.isSkinnedMesh || skip.has(o) || o.name) return;
      let namedOk = false;
      for(let a = o.parent; a && a !== scene; a = a.parent){
        if(skip.has(a)) return;
        if(a.name){ if(_MERGE_GROUPS_OK[a.name]) { namedOk = true; break; } return; }
      }
      if(o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length) return;
      const g = o.geometry;
      const perInstance = (g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) / 3;
      const tris = o.isInstancedMesh ? perInstance * o.count : perInstance;
      if(tris > (namedOk ? 60000 : 2000)) return;   // 2026-10-03: the 5K/100K + min-4 experiment spiked RAM (instances baked one by one) and froze boots — keep these limits
      const m = o.material; if(!m || Array.isArray(m) || !m.isMaterial) return;
      if(m.transparent && m.blending !== THREE.AdditiveBlending) return;   // alpha sort order matters — skip
      cand.push(o);
    });
    if(cand.length < 12){ console.info('[static-merge] only ' + cand.length + ' candidates — skipping'); return; }
    window.__bootTimings.push({ name: 'static-merge-scan', at: Math.round(performance.now()), ms: 0, cand: cand.length });
    import('three/addons/utils/BufferGeometryUtils.js').then(function(BGU){ _bootT('static-merge-build', function(){
      const byKey = {};
      const _im4 = new THREE.Matrix4(), _wm = new THREE.Matrix4();
      for(const o of cand){
        o.updateMatrixWorld(true);
        const g = o.geometry, m = o.material;
        const sig = Object.keys(g.attributes).sort().join(',') + (g.index ? '|i' : '|n');
        const k = m.uuid + '|' + sig + '|' + (m.blending === THREE.AdditiveBlending ? 'add' : 'op');
        (byKey[k] = byKey[k] || { mat: m, geos: [], orig: [] });
        if(o.isInstancedMesh){
          for(let i = 0; i < o.count; i++){
            o.getMatrixAt(i, _im4);
            _wm.multiplyMatrices(o.matrixWorld, _im4);
            byKey[k].geos.push(g.clone().applyMatrix4(_wm));
          }
        } else {
          byKey[k].geos.push(g.clone().applyMatrix4(o.matrixWorld));
        }
        byKey[k].orig.push(o);
      }
      let mergedN = 0, savedN = 0, savedTris = 0;
      for(const k in byKey){
        const b = byKey[k];
        if(b.orig.length < 2){ b.geos.forEach(function(g){ g.dispose(); }); continue; }   // 1 origin = 1 draw either way — pointless merge, wasted memory
        const merged = BGU.mergeGeometries(b.geos, false);
        b.geos.forEach(function(g){ g.dispose(); });
        if(!merged) continue;
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, b.mat);
        mesh.name = 'static-merge';
        scene.add(mesh);
        for(const o of b.orig){ o.visible = false; }   // HIDDEN, not removed — recoverable
        mergedN++; savedN += b.orig.length;
        savedTris += merged.index ? merged.index.count / 3 : 0;
      }
      console.info('[static-merge] merged ' + mergedN + ' batches (' + savedN + ' meshes → ' + mergedN + ' draws, ~' + Math.round(savedTris/1000) + 'k tris kept)');
    }); }).catch(function(e){ console.warn('[static-merge] import failed:', e && e.message); });
  }catch(e){ console.warn('[static-merge] failed:', e && e.message); }
}

// ── C-4: GENERALIZED STATIC-MATRIX FREEZE (FPS research #2 candidate C-4) ──
// world-buildings.js freezes its own subtree at build time (_runBoundsPass — its comment
// calls the freeze "the biggest per-frame CPU lever after culling"), but that pass runs
// before the rest of the world exists, so the dressing kits, the placed GLB statics and
// the wave-2 city district kept paying a per-frame Matrix4.compose() for every node,
// forever. This pass generalizes the same freeze to the audited-static owners, armed on
// the merge pass's schedule (+8 s / +40 s / +100 s after playable — later passes catch
// streamed-in placeables; a pass is a traverse + flag flips only, no geometry work, so
// unlike the merge all 3 passes run by default). Freeze = updateMatrix() once (bakes the
// CURRENT local transform) + matrixAutoUpdate = false. Frozen matrices are bit-identical
// while static — NOT a downgrade. A frozen node's children are independent decisions:
// a moving parent still carries frozen children (their matrixWorld is recomputed from
// the parent's), and a locally-animating child of a frozen parent still animates.
// SAFETY AUDIT (2026-11-16, every candidate read at its owner's update path):
//   ROOTS: city-builder district (window.__gridCity.group — the module has no per-frame
//     transform writes at all), WorldRealmDress group + WorldRealmKits group (their
//     update() only toggles town .visible for distance culling), and every placeable in
//     window.__placeables under an audited-static prefix: 'fal:' (world-falprops holders
//     — transforms set once at placement) and 'realm:' (world-realmprops models — their
//     update() only toggles .visible).
//   DENIED inside 'realm:': 'realm:volcano:' — world-volcano's update() sways its dragon
//     model (rotation.y) and bobs it via userData.baseY; that model registers as a
//     placeable, so the whole volcano prefix stays unfrozen.
//   EXCLUDED prefixes (dynamic — freezing would stick them): 'npc:' (townsfolk walk
//     their posts), 'ocean:' (boats sail/bob), 'transit:' (the hub groups contain the
//     beacon crystals world-transit.js rotates every frame, update() line ~369),
//     'fill:' (world-fill-v4's floating islands bob + drift-rotate in update()),
//     'landmark:' (colosseum group — not transform-audited; left alone).
//   ALREADY FROZEN BY THEIR OWNERS (counted, never re-touched): canon GLB statics
//     (world-canon-v4.js sets matrixAutoUpdate=false at load), terrain patches,
//     world-buildings' own bounds pass.
//   PER-NODE GUARDS inside a root: the merge pass's animated skip-set (_mergeSkipSet) is
//     honoured subtree-wide (a registered-animated node taints its ancestor chain inside
//     the root); SkinnedMesh / Bone / Sprite nodes are never frozen; userData.__noFreeze
//     opts a node out. Editor safety: under ?edit=1 the pass is a no-op — the placement
//     editor mutates placeable transforms live and must never fight a baked matrix.
// Off-switch: ?freezestatic=0 — the pass never runs, nothing is frozen (old behaviour).
// [C4-FREEZE-BEGIN]
const _FREEZE_PLACE_PREFIXES = { 'fal:': 1, 'realm:': 1 };   // audited-static placeable prefixes (see audit above)
const _FREEZE_PLACE_DENY = { 'realm:volcano:': 1 };          // denied prefixes inside an allowed one (volcano dragon)
function _freezeStaticPass(){
  if(/[?&]freezestatic=0/.test(location.search)) return;   // off-switch: old path, nothing frozen
  if(/[?&]edit=1\b/.test(location.search)) return;         // placement editor live-mutates placeables — never freeze under it
  window.__freezeStaticN = (window.__freezeStaticN || 0) + 1;
  try{
    const skip = _mergeSkipSet();
    const roots = [];
    if(window.__gridCity && window.__gridCity.group) roots.push(window.__gridCity.group);
    if(window.__realmDress && window.__realmDress.group) roots.push(window.__realmDress.group);
    if(window.__realmKits && window.__realmKits.group) roots.push(window.__realmKits.group);
    const reg = window.__placeables || {};
    for(const k in reg){
      const p = reg[k]; if(!p || !p.obj) continue;
      let denied = false;
      for(const dx in _FREEZE_PLACE_DENY){ if(k.indexOf(dx) === 0){ denied = true; break; } }
      if(denied) continue;
      for(const px in _FREEZE_PLACE_PREFIXES){ if(k.indexOf(px) === 0){ roots.push(p.obj); break; } }
    }
    let frozen = 0, already = 0, skipped = 0;
    for(const root of roots){
      // honour the animated skip-set subtree-wide: a skip-set node taints its ancestor
      // chain inside this root (same conservative rule the merge pass applies)
      const tainted = new Set();
      root.traverse(function(o){ if(skip.has(o)){ let a = o; while(a){ tainted.add(a); if(a === root) break; a = a.parent; } } });
      root.traverse(function(o){
        if(tainted.has(o) || skip.has(o)){ skipped++; return; }
        if(o.isSkinnedMesh || o.isBone || o.isSprite){ skipped++; return; }
        if(o.userData && o.userData.__noFreeze){ skipped++; return; }
        if(o.matrixAutoUpdate === false){ already++; return; }
        o.updateMatrix(); o.matrixAutoUpdate = false; frozen++;
      });
    }
    window.__freezeStats = { pass: window.__freezeStaticN, roots: roots.length, frozen: frozen, already: already, skipped: skipped };
    console.info('[static-freeze] pass ' + window.__freezeStaticN + ': ' + frozen + ' matrices frozen across ' + roots.length + ' static roots (' + already + ' already frozen, ' + skipped + ' skipped)');
  }catch(e){ console.warn('[static-freeze] failed:', e && e.message); }
}
// [C4-FREEZE-END]

function _updateGovernor(dt){
  const instantFps = dt > 0 ? 1 / dt : 60;
  // EMA fps: alpha 0.18 — reacts over ~5 frames (was 0.12/~8) so dynamic-res responds to a fill-rate stall quickly
  _Q.fps = _Q.fps * 0.82 + instantFps * 0.18;
  if(_Q.cooldown > 0){ _Q.cooldown -= dt; return; }
  // HARD FLOOR: a single very bad frame band (<30fps EMA) drops a tier immediately — no accumulation.
  // This is the "measure rolling FPS, step DOWN when it stays below threshold" fast path for real stalls.
  if(_Q.fps < 30 && _Q.tier > 0){
    _applyQualityTier(_Q.tier - 1);
    _Q.below45 = 0; _Q.above58 = 0; _Q.cooldown = 2.5;
    return;
  }
  if(_Q.fps < 50){   // threshold raised 45→50: react before it feels laggy, not after
    // Running slow: accumulate and step down after 0.6s sustained (was 1.0s) — snappier downshift
    _Q.below45 += dt; _Q.above58 = 0;
    if(_Q.below45 > 0.6 && _Q.tier > 0){
      _applyQualityTier(_Q.tier - 1);
      _Q.below45 = 0; _Q.cooldown = 2.5;
    }
  } else {
    _Q.below45 = Math.max(0, _Q.below45 - dt * 0.5); // bleed off slowly
  }
  if(_Q.fps > 58){
    // Running fast: accumulate and step up after 6s sustained (longer hysteresis going up)
    _Q.above58 += dt; _Q.below45 = 0;
    if(_Q.above58 > 6.0 && _Q.tier < _Q.tiers.length - 1){
      _applyQualityTier(_Q.tier + 1);
      _Q.above58 = 0; _Q.cooldown = 8.0;
    }
  } else {
    _Q.above58 = Math.max(0, _Q.above58 - dt * 0.3);
  }
}

// Apply initial tier now (sets pixelRatio + composer size correctly from the start)
if(_MOBILE_LITE) _Q.tier = 0;
if(_GL_RECOVER && _Q.tier > _glRec.cap) _Q.tier = _glRec.cap;   // GL RECOVERY: reload-after-loss starts already downgraded   // MOBILE LITE (FIX-A): phones start at POTATO (pr 0.55, bloom off, cull 170) — the smallest possible load footprint; the governor may still settle at LOW (the cap) if the phone is fast
_applyQualityTier(_Q.tier);
// Public handles: the Navi caps quality while open, the ?perf=1 HUD forces tiers (keys 1-5, 0 = auto). cooldownS holds the governor off so it can't fight the request.
window.__setQualityTier = function(i, cooldownS){ _applyQualityTier(i); _Q.cooldown = cooldownS == null ? 8 : cooldownS; _Q.below45 = 0; _Q.above58 = 0; };
if(_MOBILE_LITE) try{ window.__setQualityTier(0, 20); }catch(_){}   /* MOBILE LITE (FIX-A): hold POTATO for the first 20 s on phones (the load + dive window) */
else if(window.__isMobile) try{ window.__setQualityTier(1, 20); }catch(_){}   /* 2026-11-08: phones start LOW (owner: 'doesn't work on mobile'); the governor steps up after 20 s if fps allows */   // MOBILE: start at MEDIUM (owner: keep quality); the governor adjusts from there - the crash fix is skipping the merge, not low quality
window.__getQualityTier = function(){ return _Q.tier; };
// === WAVE3 DYNRES BEGIN ===
// WAVE3 JOB 4 (2026-11-15) — ADAPTIVE RESOLUTION: a dynamic pixel-ratio scaler INSIDE the current
// quality tier. The tier governor moves in coarse steps (tier = ratio + bloom + cull together, with
// long cooldowns); this scaler trades ONLY resolution, in 0.1 steps, under SUSTAINED load, and hands
// it back automatically when the load clears — no asset/effect/quality changes anywhere else.
//   frame-time EMA > 20 ms sustained ~2 s  -> ratio -= 0.1 (floor 0.55, the POTATO ratio)
//   frame-time EMA < 12 ms sustained ~5 s  -> ratio += 0.1 (cap = the tier's configured ratio)
// Ratio changes go through the exact calls _applyQualityTier uses (renderer + composer + bloom
// resize), so render targets stay consistent. A tier change resets the scaler to the tier ratio
// (detected via _Q.tier / tier-cap changes — _applyQualityTier itself is untouched).
// Default ON. ?dynres=0 disables completely: sample() is never called and nothing is applied —
// the original path runs byte-identically.
const _DYNRES_ON = !/[?&]dynres=0/.test(location.search);
const _DynRes = {
  emaMs: 16.7, slowT: 0, fastT: 0, cur: null, capPr: null, tierSeen: -1,
  FLOOR: 0.55, STEP: 0.1, SLOW_MS: 20, FAST_MS: 12, DOWN_AFTER: 2.0, UP_AFTER: 5.0,
  _apply: function(pr){
    renderer.setPixelRatio(pr);
    renderer.setSize(innerWidth, innerHeight);
    composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
    _sizeBloom();   // composer.setSize reset the bloom pass size — re-apply, same as _applyQualityTier
  },
  _tierPr: function(){ return Math.min(devicePixelRatio, _Q.tiers[_Q.tier].pr); },
  sample: function(dtMs){
    const dt = dtMs / 1000;
    const tierPr = this._tierPr();
    if(this.tierSeen !== _Q.tier || this.capPr !== tierPr){   // tier change (or DPR change): reset to the tier ratio — _applyQualityTier already applied it
      this.tierSeen = _Q.tier; this.capPr = tierPr; this.cur = tierPr; this.slowT = 0; this.fastT = 0;
    }
    this.emaMs = this.emaMs * 0.9 + dtMs * 0.1;
    if(this.emaMs > this.SLOW_MS){
      this.slowT += dt; this.fastT = 0;
      if(this.slowT >= this.DOWN_AFTER && this.cur > this.FLOOR){
        this.cur = Math.max(this.FLOOR, Math.round((this.cur - this.STEP) * 100) / 100);
        this._apply(this.cur); this.slowT = 0;
        console.log('[dynres] step down ->', this.cur.toFixed(2), '(ema ' + this.emaMs.toFixed(1) + ' ms, tier cap ' + tierPr.toFixed(2) + ')');
      }
    } else if(this.emaMs < this.FAST_MS){
      this.fastT += dt; this.slowT = 0;
      if(this.fastT >= this.UP_AFTER && this.cur < tierPr){
        this.cur = Math.min(tierPr, Math.round((this.cur + this.STEP) * 100) / 100);
        this._apply(this.cur); this.fastT = 0;
        console.log('[dynres] step up ->', this.cur.toFixed(2), '(ema ' + this.emaMs.toFixed(1) + ' ms, tier cap ' + tierPr.toFixed(2) + ')');
      }
    } else {   // deadband: bleed both accumulators so only SUSTAINED load counts
      this.slowT = Math.max(0, this.slowT - dt); this.fastT = Math.max(0, this.fastT - dt);
    }
  }
};
window.__dynRes = _DynRes;
// === WAVE3 DYNRES END ===
// ── MAGLEV SHORTCUT: press U to go to the nearest maglev station (walk onto the glowing lift pad, press E, pick a destination / ride the ring) ──
addEventListener('keydown', function(e){ if(e.code !== 'KeyU' || e.repeat) return; const tg = e.target && e.target.tagName; if(tg === 'INPUT' || tg === 'TEXTAREA') return;
  const T = window.__worldTransitApi; if(!T || !T.stations || !T.stations.length){ if(window.Navi && window.Navi.toast) window.Navi.toast('Maglev is still loading'); return; }
  if(_interiors && _interiors.isInside && _interiors.isInside()) return;
  let best = null, bd = 1e18; T.stations.forEach(function(s){ const d = Math.hypot(s.x - playerPos.x, s.z - playerPos.z); if(d < bd){ bd = d; best = s; } });
  if(!best) return; _safePlayerSpawn({ x: best.x, z: best.z + 20, face: { x: best.x, z: best.z }, kind: 'station' });   // TELEPORT TO NEAREST STATION (2026-10-03: re-enabled for realm travel)
  if(window.Navi && window.Navi.toast) window.Navi.toast('Warped to ' + (best.name || 'station')); });
// ── FACADE DETAILS (world-facade-details.js): rooftop vents/antennas + ground-floor glow bands in district colours, instanced, near the player only ──
(function bootFacade(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.buildFacadeDetails || !H || !H.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  _bootT('facade', function(){ window.__facade = window.buildFacadeDetails({ THREE, scene, heightAt: H.heightAt, getPlayer: function(){ return { pos: playerPos }; } }); D.facade = window.__facade; }); }, 1000); })();
// ── AIR TRAFFIC (world-hovercars.js): ~100 hover cars on altitude lanes + 18 flying riders; a local ring follows you so traffic is always in view ──
(function bootTraffic(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.WorldHoverCars || !H || !H.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  if(window.WorldHoverCars.loadShips) window.WorldHoverCars.loadShips(THREE, GLTFLoader);
  if(window.HoverboardKit && window.HoverboardKit.loadGlb) window.HoverboardKit.loadGlb(THREE, GLTFLoader);   // Blender K22 boards (boards built after this use them)   // Blender K5 race-ship hulls (race karts + ship mounts built after this use them)
  _bootT('traffic', function(){ window.__traffic = window.WorldHoverCars.buildTraffic({ THREE, scene, heightAt: H.heightAt, getPlayer: function(){ return { pos: playerPos }; } }); D.traffic = window.__traffic; }); }, 1000); })();
// ── HAZARDS (world-hazards.js): lava burns you (overworld lava = molten pixels of the terrain colour map; Colosseum lava field); hover above it to cross; water puts you out ──
// DISABLED 2026-10-03: hazard physics expensive, causes "not responsive" hangs. Re-enable when perf is stable.
(function bootHazards(){ return; let n = 0; const iv = setInterval(function(){ if(++n > 500){ clearInterval(iv); return; }
  if(!window.WorldHazards || !_v4T || !_v4Meta || !_v4Meta.half_units || !window.__loadPlayable) return; clearInterval(iv);
  const make = function(allow){ try{ window.__hazards = window.buildWorldHazards({ THREE, scene, U: V4_U, heightAt: _v4T.heightAt, lavaAllow: allow, getPlayer: function(){ return { pos: playerPos, alive: (window.__playerHP == null || window.__playerHP > 0) && !(_interiors && _interiors.isInside() && !(window._currentInterior === 'COLOSSEUM')) }; }, getAvatar: function(){ return playerAvatar; },
      isSwimming: function(){ return !!_swimming; }, getArena: function(){ return window.__colosseumArena; }, survival: window.WorldSurvival, resist: function(){ return window.WorldGear && window.WorldGear.lavaResist ? window.WorldGear.lavaResist() : 0; }, onHurt: function(d){ if(window.__hitfx) window.__hitfx.hurt(d, null); } }); }catch(e){ console.warn('[hazards] failed', e && e.message); } };
  const img = new Image(); img.onload = function(){ try{ const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 256, 256); const m = window.WorldHazards.lavaMask(g.getImageData(0, 0, 256, 256).data, 256, _v4Meta.half_units); console.log('[hazards] lava coverage', (m.coverage*100).toFixed(2) + '%'); make(m.coverage > 0 ? m : null); }catch(e){ make(null); } }; img.onerror = function(){ make(null); }; img.src = '/assets/terrain/color.jpg'; }, 1000); })();
// ── REALM ZONES (world-realm-zones.js): castle gas / arctic cold / volcano heat / void drain vs masks + clothing perks; the Void also forces FIGHT mode; Backslash (\) toggles passive (K is Kick) ──
(function bootRealmZones(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!(window.WorldRealmZones && window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomeAt && window.ShdInv)) return; clearInterval(iv);
  try{ window.__realmZones = window.WorldRealmZones.create({ layout: window.WORLD_LAYOUT, getPos: function(){ return playerPos; }, castle: function(){ return window.__voidCastle && window.__voidCastle.anchors; }, getHP: function(){ return window.__playerHP == null ? 100 : window.__playerHP; },
    setHP: function(v){ window.__playerHP = v; }, perk: function(k){ return window.ShdInv.perk(k); }, onHurt: function(d){ if(window.__hitfx) window.__hitfx.hurt(d, null); },
    toast: function(m, o){ if(window.Navi && window.Navi.toast) window.Navi.toast(m, o); } }); }catch(e){ console.warn('[realm-zones] failed', e && e.message); }
  addEventListener('keydown', function(e){ if(e.code !== 'Backslash' || e.shiftKey || e.repeat || !controls.isLocked) return; /* Shift+\ = campfire (was the same key: one press toggled fight mode AND dropped a fire) */ const r = window.WorldCombatMode.toggle(); if(window.Navi && window.Navi.toast) window.Navi.toast(r.locked ? r.reason : (r.passive ? 'Passive mode ON - no one can hurt you, you cannot fight' : 'Fight mode ON')); });
}, 1500); })();
// ── TERRAIN STARTING GEAR (world-terrain-items.js, owner 2026-11-29): starting in a terrain grants that
// terrain's EXISTING item once (desert-wrap / frost-kit / respirator); volcano heat has no existing item (gap toast only) ──
(function bootTerrainItems(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!(window.WorldTerrainItems && window.__realmZones && window.WorldGadgets)) return; clearInterval(iv);
  try{ window.__terrainItems = window.WorldTerrainItems.watch({ getRealm: function(){ const s = window.__realmZones.state(); return s && s.realm; },
    toast: function(m, o){ if(window.Navi && window.Navi.toast) window.Navi.toast(m, o); } }); }catch(e){ console.warn('[terrain-items] failed', e && e.message); }
}, 1500); })();
// ── PHONE BUTTONS (world-touch-buttons.js): jump / interact / attack / kick / flip / run / ride + Navi / Map / View / Passive + a tray; drive the normal key handlers. Touch devices only (or ?touch=1) ──
(function bootTouchButtons(){ if(typeof _TOUCH_AWARE === 'undefined' || !_TOUCH_AWARE) return; let n = 0; const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; } if(!(window.__loadPlayable && window.WorldTouch)) return; clearInterval(iv);
  try{ const tb = window.WorldTouch.create({ onFirstPress: function(){ if(window._uiMode !== 'play'){ _touchCtrl.on = true; window._uiMode = 'play'; controls.isLocked = true; _reflectMode(); } } }); window.__touchButtons = tb;
    setInterval(function(){ const inWorld = document.body.classList.contains('in-world') && window.__spawnBusy === false; if(inWorld && !tb.isShown()){ tb.show(); document.body.classList.add('touch-ui'); } else if(!inWorld && tb.isShown()){ tb.hide(); document.body.classList.remove('touch-ui'); } }, 700); }catch(e){ console.warn('[touch] failed', e && e.message); }
}, 1000); })();
// ── STATIC BATCHER (world-batch.js): once the world is playable and has settled, merge the thousands of tiny STATIC meshes into a few draw calls (moving ones are left alone). opt-in ONLY with ?batch=1 (off by default); window.__batchReport shows what happened ──
(function bootBatch(){ if(!/[?&]batch=1\b/.test(location.search)) return;   /* OFF BY DEFAULT (2026-10-03): merging removed original meshes (parked bike vanished, ground/buildings broke); opt-in with ?batch=1 until it is made owner-safe */ let n = 0; const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; } if(!(window.__loadPlayable && window.WorldBatch && window.__w3dDebug && window.__w3dDebug.scene)) return; clearInterval(iv);
  setTimeout(function(){ try{ window.WorldBatch.run({ THREE, scene: window.__w3dDebug.scene, U: 7/1.8, settleMs: 3000, log: function(m){ console.log(m); } }).then(function(r){ window.__batchReport = r; }).catch(function(e){ console.warn('[batch] failed', e && e.message); }); }catch(e){ console.warn('[batch] failed', e && e.message); } }, 4000);
}, 1000); })();
// ── FOOTPRINTS (world-footprints.js): prints in snow (Arctic) and sand (Desert) that fade back into the ground; 1 draw call ──
(function bootFootprints(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!(window.buildWorldFootprints && window.WORLD_HEIGHT_AT && window.__realmZones)) return; clearInterval(iv);
  try{ window.__footprints = window.buildWorldFootprints({ THREE, scene, U: 7/1.8, heightAt: function(x,z){ return window.WORLD_HEIGHT_AT(x,z); },
    getPlayer: function(){ const riding = (typeof hover!=='undefined' && hover && hover.isRiding && hover.isRiding()) || (window.__mountRide && window.__mountRide.isRiding()) || (window.__dragonRide && window.__dragonRide.isRiding());
      return { pos: playerPos, grounded: !riding, flying: !!riding }; },
    surfaceAt: function(){ const z = window.__realmZones.state(); const r = z && z.realm; return r === 'arctic' ? 'snow' : (r === 'desert' ? 'sand' : null); } }); }catch(e){ console.warn('[footprints] failed', e && e.message); }
}, 1800); })();
// ── DISTRICT NAMES: the single source is the WorldDistrictSigns crossing toast (world-district-signs.js, tag 'zone').
// P1-12 (2026-11-20): bootDistrictToast was DELETED — it polled WorldDistricts quadrants and fired a second
// district toast ("Campus District - ... (street)") on the same crossing as the signs toast ("ACADEMY - ..."),
// so fast crossings stacked up to 3 stale district names in Navi.toast's 4 s window. WorldDistricts itself
// (quadrants, street names, facade tints/roles) is untouched — only its toast is gone. Note: the signs toast
// covers r 0–1350 m in the Blender-authored wedges; the deleted poll covered r 170–1600 m, so the 1350–1600 m
// ring and the 260–320 m gap between core and wedges now show no district toast (pylons still stand).
// ── REAL GRASS (world-grass.js): wind-swayed tufts that bend away from you; grows only where the terrain colour map is green; scales with the quality tier ──
// RE-ENABLED 2026-11-28 (terrain depth pass): boot waits for __loadPlayable (no load-time cost), starts LOW on mobile-lite, tier sync in the frame loop caps it after; ?grass=0 = off. Was disabled 2026-10-03 for load-time cost.
(function bootGrass(){ if(/[?&]grass=0\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 500){ clearInterval(iv); return; }
  if(!window.WorldGrass || !_v4T || !_v4Meta || !_v4Meta.half_units || !window.__loadPlayable) return; clearInterval(iv);
  window.WorldGrass.loadGreenMask('/assets/terrain/color.jpg', _v4Meta.half_units, 256).then(function(allow){
    var _gq = String(window.__quality || 'MEDIUM').toUpperCase(); if(_gq === 'ULTRA') _gq = 'HIGH'; if(_MOBILE_LITE) _gq = 'LOW';
    window.__grass = window.buildWorldGrass({ THREE, scene, heightAt: _v4T.heightAt, getPlayer: function(){ return { pos: playerPos }; }, allow: allow, waterAt: function(x,z){ return _v4Water ? _v4Water.waterHeightAt(x,z) : null; }, quality: _gq });
    window.__w3dDebug.grass = window.__grass; console.log('[grass] ready, green coverage', Math.round(allow.coverage*100) + '%');
  }).catch(function(e){ console.warn('[grass] off:', e && e.message); }); }, 1000); })();
// ── NIGHT SKY EXTRAS (world-nightsky-extras.js): shooting stars, a second moon, strange planets ──
(function bootNightSky(){ let n = 0; const iv = setInterval(function(){ if(++n > 500){ clearInterval(iv); return; }
  if(!window.buildNightSkyExtras || !_v4Sky || !window.__loadPlayable) return; clearInterval(iv);
  try{ _bootT('nightsky', function(){ window.__skyExtras = window.buildNightSkyExtras({ THREE, scene, camera, getNight: function(){ const nf = _v4Sky.nightFactor; return typeof nf === 'function' ? nf() : (nf || 0); }, getTime: function(){ return _v4Sky.getTime ? _v4Sky.getTime() : 0; }, getEmphasis: function(){ return _v4Sky.planetEmphasis ? _v4Sky.planetEmphasis() : null; } }); }); }catch(e){ console.warn('[skyextras] failed', e && e.message); } }, 1000); })();
// ── CAMPFIRE (world-campfire.js): buy a kit, press Backslash to light; kneel, sparks, flame; warmth heals; animals keep away ──
(function bootCampfire(){ let n = 0; const iv = setInterval(function(){ if(++n > 500){ clearInterval(iv); return; }
  if(!window.WorldCampfire || !_v4T || !window.__loadPlayable) return; clearInterval(iv);
  try{
    _bootT('campfire', function(){ window.__campfire = window.WorldCampfire.create({ THREE, scene, heightAt: _v4T.heightAt, getPlayer: function(){ return { pos: playerPos }; }, getYaw: function(){ return Math.atan2(fwd.x, fwd.z); },
      getNight: function(){ if(!_v4Sky) return 0; const nf = _v4Sky.nightFactor; return typeof nf === 'function' ? nf() : (nf || 0); }, waterAt: function(x,z){ return _v4Water ? _v4Water.waterHeightAt(x,z) : null; },
      onKneel: function(on){ window.__forceCrouch = !!on; }, onHeal: function(h){ window.__playerHP = Math.min(100, (window.__playerHP == null ? 100 : window.__playerHP) + h); } }); });
    if(window.__mobs && window.__mobs.setSafeFn) window.__mobs.setSafeFn(function(x,z){ return window.__campfire && window.__campfire.isSafe(x,z); });
    addEventListener('keydown', function(e){ if(e.code !== 'Backslash' || !e.shiftKey || e.repeat) return; try{ const r = window.__campfire.place(); if(window.Navi && window.Navi.toast) window.Navi.toast(r.msg); }catch(_){} });
    // night camp dressing (world-night-camp.js): tents/bedrolls/lanterns around a pre-lit fire, west wilderness
    if(window.WorldNightCamp){ try{ window.__nightCamp = window.WorldNightCamp.build(THREE, scene, { x: -900, z: 420, heightAt: _v4T.heightAt, campfire: window.__campfire, getNight: function(){ if(!_v4Sky) return 0; const nf = _v4Sky.nightFactor; return typeof nf === 'function' ? nf() : (nf || 0); } }); }catch(e){ console.warn('[night-camp] failed', e && e.message); } }
    // sub-biomes + NPC mini-villages (world-sub-biomes.js): distinct sub-areas inside existing realms
    if(window.WorldSubBiomes){ try{ window.__subBiomes = window.WorldSubBiomes.build(THREE, scene, { layout: window.WORLD_LAYOUT, heightAt: _v4T.heightAt, botBodies: window.WorldBotBodies, spawnPoints: window.WorldSpawnPoints }); window.__subBiomeLabels = window.WorldSubBiomes.labels(window.WORLD_LAYOUT); }catch(e){ console.warn('[sub-biomes] failed', e && e.message); } }
  }catch(e){ console.warn('[campfire] failed', e && e.message); } }, 1000); })();
// ── SKY DOCK (world-skydock.js): launch pads + vendor on the Sky Nexus deck (top of the city) ──
(function bootSkyDock(){ let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(/[?&]skydock=0/.test(location.search)){ clearInterval(iv); return; }   /* owner 2026-10-15: hover take-off platform ON by default (was off 2026-10-04 for perf); ?skydock=0 = off */ if(!window.WorldSkyDock || !window.SHADDAI_SKY || !window.__loadPlayable) return; clearInterval(iv);
  try{ const S = window.SHADDAI_SKY; window.__skyDock = window.WorldSkyDock.build({ THREE, scene, U: V4_U, anchor: { x: S.nexusX || 0, z: S.nexusZ || 0, y: S.nexusY }, getPlayer: function(){ return { pos: playerPos }; } }); }catch(e){ console.warn('[skydock] failed', e && e.message); } }, 1000); })();
// ── NAVAL BATTLE (world-naval.js + world-naval-view.js): first-person water game on the Colosseum water field; opened from I > Colosseum ──
(function bootNaval(){ let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.WorldNavalGame || !window.WorldNaval || !window.__loadPlayable) return; clearInterval(iv);
  try{ if(window.WorldNavalGame && window.WorldNavalGame.loadKit) window.WorldNavalGame.loadKit(THREE, GLTFLoader); }catch(e){}   // Blender K24 galleon / skimmer / nautilus
  try{ _bootT('naval', function(){ window.__naval = window.WorldNavalGame.create({ THREE, getArena: function(){ return window.__colosseumArena; }, enter: function(){ try{ if(window.__travel && window.__travel.colospot) window.__travel.colospot('arena'); }catch(_){} } }); }); }catch(e){ console.warn('[naval] init failed', e && e.message); } }, 1000); })();
window.__GLTFLoaderClass = window.__GLTFLoaderClass || GLTFLoader;   // for classic-script modules that load Blender kits (colosseum metro K9 hall, water link)
// ── HOVER LEAGUE (world-hoverleague-core.js + world-colosseum-hoverleague.js): Colosseum hover field mode; opened from I > Fight ──
(function bootHoverLeague(){ let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; } if(!window.HoverLeague || !window.HoverLeagueCore || typeof hover === 'undefined' || !hover) return; clearInterval(iv);
  try{ window.__hoverLeague = window.HoverLeague.create({ THREE, GLTFLoader, getArena: function(){ return window.__colosseumArena; }, isInside: function(){ return !!(_interiors && _interiors.isInside() && window.__colosseumArena && window.__colosseumArena.group.visible); }, getHover: function(){ return hover; }, getPlayerPos: function(){ return playerPos; }, getCamera: function(){ return camera; },
    // ball-cam look steering (2026-11-28 R2): same damped yaw/tYaw pattern as lock-on/train; presentation computes the want, host owns _look
    setLookYawPitch: function(yaw, pitch, dt){ if(!_look.init) return; let dd = yaw - _look.yaw; while(dd > Math.PI) dd -= 2*Math.PI; while(dd < -Math.PI) dd += 2*Math.PI; const k = dd * (1 - Math.exp(-5 * Math.min(dt || 0.016, 0.05))); _look.yaw += k; _look.tYaw += k; const p = Math.max(-_LOOK_PLIM, Math.min(_LOOK_PLIM, pitch)); const kp = (p - _look.pitch) * (1 - Math.exp(-5 * Math.min(dt || 0.016, 0.05))); _look.pitch += kp; _look.tPitch += kp; },
    enter: function(){ try{ if(window.__travel && window.__travel.colospot) window.__travel.colospot('arena'); }catch(_){} },
    // bots = real rigged agents on full board rigs (same rider IK + moves as the player); light GLBs first
    makeBotRider: function(i, team){
      const codes = ['NEXUS','ORACLE','QUILL','TURTLE','ZEROX','SHADDAI'], code = codes[i % codes.length], own = new THREE.Vector3();   // PIKADON held out of bot riders until his leg deformation is clean (2026-11-28)
      const hb = window.buildWorldHoverboard({ THREE, scene, loader: _acLoader, playerPos: own, colliders: function(){ return []; }, time: function(){ return clock.elapsedTime; },
        heightAt: function(x,z){ const h = window.__hoverLeague ? window.__hoverLeague.heightAtWorld(x,z) : NaN; return isFinite(h) ? h : 0; } });
      return Promise.resolve(_pcPreload(code)).then(function(gl){
        const av = cloneSkinned(gl.scene); if(!_skinSanity(av)){ console.warn('[hoverleague] ' + code + ': skin sanity failed — bot rides board-only'); return { hover: hb, avatar: null, code: code }; }   // manual wave1 fix 1: validator gate on this clone path too (null-avatar fallback already exists)
        const box = _safeBox(av), sz = new THREE.Vector3(); box.getSize(sz); av.scale.multiplyScalar(AGENT_BODY_HEIGHT / (sz.y || 1));
        av.traverse(function(c){ if(c.isMesh){ c.castShadow = true; c.frustumCulled = false; } }); scene.add(av); return { hover: hb, avatar: av, code: code };
      }).catch(function(){ return { hover: hb, avatar: null, code: code }; });
    } }); }catch(e){ console.warn('[hoverleague] init failed', e && e.message); } }, 1000); })();
// ── AGENT HOVER EXHIBITION (world-agent-hover-exhibition.js): named council riders in K40, decisions from HoverLeagueCore; opt-in ?agenthover=1 ──
(function bootAgentHoverExhibition(){ let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; } if(!window.WorldAgentHoverExhibition || !window.HoverLeagueCore || !window.WorldHoverCombat || typeof hover === 'undefined' || !hover) return; clearInterval(iv);
  try{ window.__agentHoverExhibition = window.WorldAgentHoverExhibition.create({ THREE, scene, U: V4_U,
    toWorld: function(x, y, z){ const pk = window.__parkK40; if(pk && pk.world){ const w = pk.world(x, -z); const gy = pk.heightAt ? pk.heightAt(w.x, w.z) : null; return { x: w.x, y: (gy == null ? 0 : gy) + y * V4_U, z: w.z }; } return { x: x * V4_U, y: y * V4_U, z: z * V4_U }; },
    makeRider: function(spec){
      const own = new THREE.Vector3();
      const hb = window.buildWorldHoverboard({ THREE, scene, loader: _acLoader, playerPos: own, colliders: function(){ return []; }, time: function(){ return clock.elapsedTime; },
        heightAt: function(x,z){ const pk = window.__parkK40; const h = pk && pk.heightAt ? pk.heightAt(x,z) : null; return h == null ? 0 : h; } });
      return Promise.resolve(_pcPreload(spec.name)).then(function(gl){
        const av = cloneSkinned(gl.scene); const box = _safeBox(av), sz = new THREE.Vector3(); box.getSize(sz); av.scale.multiplyScalar(AGENT_BODY_HEIGHT / (sz.y || 1));
        av.traverse(function(c){ if(c.isMesh){ c.castShadow = true; c.frustumCulled = false; } }); scene.add(av);
        let weapon = null, shield = null;
        try{ if(window.buildAgentWeapon){ weapon = window.buildAgentWeapon({ THREE, agent: spec.id }); window.attachWeapon(weapon, av, { hand: 'right' }); if(window.drawWeapon) window.drawWeapon(weapon); } }catch(_){}
        try{ if(spec.shield && window.buildShield){ shield = window.buildShield({ THREE, kind: spec.shield }); window.attachShield(shield, av, { hand: 'left' }); } }catch(_){}
        return { hover: hb, avatar: av, weapon: weapon, shield: shield, code: spec.name };
      }).catch(function(){ return { hover: hb, avatar: null, code: spec.name }; });
    } });
    if(/[?&]agenthover=1\b/.test(location.search)){ const iv2 = setInterval(function(){ const pk = window.__parkK40; if(!pk || !pk.state || !pk.state.built) return; clearInterval(iv2); window.__agentHoverExhibition.start({ seed: 115 }).catch(function(e){ console.warn('[agenthover] start failed', e && e.message); }); }, 1000); }
  }catch(e){ console.warn('[agenthover] init failed', e && e.message); } }, 1000); })();
// ── COMBAT LOCK-ON (on by default, ?lockon=0 = off): Tab / middle mouse / LOCK button locks the best wilderness
// mob; Shift+Tab or wheel cycles; the look yaw eases onto the target bearing; ENEMY FELLED card + combat stem
// on kill. Module: world-lockon.js (targeting, DOM). 2026-11-28: default-on, real look yaw, cycle + mobile button.
(function bootLockOn(){ if(/[?&]lockon=0\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.__mobs || !window.WorldLockOn) return; clearInterval(iv);
  const _lv = new THREE.Vector3();
  const toM = function(u){ return u / V4_U; };   // lock-on works in metres; the world works in units
  const _touch = ('ontouchstart' in window) || !!window.__isMobile;
  window.__lock = window.WorldLockOn.create({ doc: document, range: 32, release: 36,
    getPlayer: function(){ return { x: toM(playerPos.x), y: toM(playerPos.y + 3.2*_PLAYER_EYE_K), z: toM(playerPos.z), yaw: _look.yaw + Math.PI }; },   // lock-on forward = (sin,cos); host look dir = (-sin,-cos); y = eye height (lane05r pitch assist)
    getTargets: function(){ const out = window.__mobs.targets().map(function(t){ return { id: t.id, name: t.name, x: toM(t.x), y: toM(t.y), z: toM(t.z), hp: t.hp, maxHp: t.maxHp, alive: t.alive, boss: t.boss }; }); if(window.__castleDeep) window.__castleDeep.targets().forEach(function(t){ out.push({ id: t.id, name: t.name, x: toM(t.x), y: toM(t.y), z: toM(t.z), hp: t.hp, maxHp: t.maxHp, alive: t.alive, boss: t.boss }); }); if(window.__wildlife && window.__wildlife.targets) window.__wildlife.targets().forEach(function(t){ out.push({ id: t.id, name: t.name, x: toM(t.x), y: toM(t.y), z: toM(t.z), hp: t.hp, maxHp: t.maxHp, alive: t.alive, boss: t.boss }); }); if(window.__dragons && window.__dragons.dragons) window.__dragons.dragons.forEach(function(d){ if(d && !d.defeated && !d.ridden && d.f) out.push({ id: 'dragon:' + d.id, name: d.name, x: toM(d.f.x), y: toM(d.f.y), z: toM(d.f.z), hp: d.hp, maxHp: d.hpMax, alive: d.hp > 0, boss: true }); }); if(window.__forgedAgents && window.__forgedAgents.targets) window.__forgedAgents.targets().forEach(function(t){ out.push({ id: t.id, name: t.name, x: toM(t.x), y: toM(t.y), z: toM(t.z), hp: t.hp, maxHp: t.maxHp, alive: t.alive, friendly: true, enemy: false }); }); return out; },   /* castle-deep lane: serpent is lock-on targetable; forest-wolves 2026-12-05: wildlife wolves lock-on targetable + switchable; lockon-all 2026-12-05: wild dragons lock-on targetable (ridden/defeated excluded) */
    project: function(x, y, z){ _lv.set(x * V4_U, y * V4_U, z * V4_U).project(camera); return { x: (_lv.x * 0.5 + 0.5) * innerWidth, y: (-_lv.y * 0.5 + 0.5) * innerHeight, on: _lv.z > -1 && _lv.z < 1 }; },
    canLock: function(){ return (controls.isLocked || _touch) && (!(_interiors && _interiors.isInside()) || (_interiors.code && (_interiors.code() === 'CASTLE' || _interiors.code() === 'COLOSSEUM'))) && (!window.WorldCombatMode || window.WorldCombatMode.mobsTarget()); },   /* castle-deep lane: lock-on works inside the keep; lockon-all 2026-12-05: colosseum arena enemies lockable too */
    onChange: function(t){ if(window.__mobs.setLocked) window.__mobs.setLocked(t ? t.id : null); if(window.__wildlife && window.__wildlife.setLocked) window.__wildlife.setLocked(t ? t.id : null); if(window.__combatMusic){ if(t) window.__combatMusic.engage(); else window.__combatMusic.release(); } } });
  if(window.WorldCombatMusic) window.__combatMusic = window.WorldCombatMusic.create({});
  addEventListener('keydown', function(e){ if(e.code !== 'Tab' || e.repeat || (!controls.isLocked && !_touch)) return; e.preventDefault(); if(e.shiftKey) window.__lock.cycle(-1); else window.__lock.toggle(); });
  addEventListener('mousedown', function(e){ if(e.button !== 1 || !controls.isLocked) return; e.preventDefault(); window.__lock.toggle(); });
  addEventListener('wheel', function(e){ if(window.__lock.isLocked() && controls.isLocked) window.__lock.cycle(e.deltaY < 0 ? -1 : 1); }, { passive: true });
  if(_touch){ const lb = document.createElement('button'); lb.textContent = 'LOCK'; lb.setAttribute('aria-label', 'Lock on to enemy');
    lb.style.cssText = 'position:fixed;right:18px;bottom:120px;z-index:61;width:64px;height:64px;border-radius:50%;border:2px solid #ffd24a;background:rgba(8,4,6,.65);color:#ffd24a;font:700 13px sans-serif';
    lb.addEventListener('click', function(){ if(window.__lock.isLocked()) window.__lock.cycle(); else window.__lock.toggle(); });
    document.body.appendChild(lb); }
  window.__mobs.on('kill', function(info){ if(window.__lock) window.__lock.felled(info.name || 'enemy', info.hx + ',' + info.hz); if(window.__combatMusic) setTimeout(function(){ window.__combatMusic.release(); }, 2000); });   // stem releases 2 s after ENEMY FELLED
  console.log('[combat] lock-on on');
}, 250);
})();
// ── AGENT WEAPONS (?weapons=1, off by default): the 7 code-built council weapons (world-weapons.js).
// Attaches one weapon per seated council body (sheathed on the back) and one to the player's rig.
// The player's weapon draws on attack and sheathes after 3 s idle — no new key (V is the camera,
// every other letter is taken). Emissive mats join the sky night-ramp like the train/clusters.
// Council bodies seat over time via _nextAgentBody, so a 1.5 s scan attaches latecomers too; a
// body swapped out (skin-sanity drop, character change) has its stale entry swept on the next scan.
// NOTE (visual check, founder): attachWeapon wants the rig at REST pose right after load; bodies
// seated before this boot runs are attached mid-idle — the mount tracks the hand bone either way,
// but the grip angle wants an in-game look before the flag ever defaults on.
(function bootWeapons(){ if(!/[?&]weapons=1\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable || typeof playerAvatar === 'undefined') return; clearInterval(iv);
  const W = window.__weapons = { list: [], _lastAtk: 0,
    onAttack: function(){ W._lastAtk = performance.now(); for(var i = 0; i < W.list.length; i++){ var it = W.list[i]; if(it.player && !it.w.drawn && window.drawWeapon) window.drawWeapon(it.w); } },
    _inScene: function(o){ var t = o; while(t && t.parent) t = t.parent; return t === scene; },
    _attach: function(root, agent, isPlayer){
      try{
        var w = window.buildAgentWeapon({ THREE: THREE, agent: agent });
        if(_v4Sky && _v4Sky.addEmissive) w.emissiveMats.forEach(function(m){ try{ _v4Sky.addEmissive(m); }catch(_){} });
        if(!window.attachWeapon(w, root, { hand: 'right', sheathed: true })) { console.warn('[weapons] no hand bone on', agent); return null; }
        var it = { w: w, root: root, agent: agent, player: !!isPlayer }; W.list.push(it); return it;
      }catch(e){ console.warn('[weapons] attach failed', agent, e && e.message); return null; }
    },
    _scan: function(){
      // sweep stale entries (their weapon group no longer reaches the scene: body swapped/dropped)
      W.list = W.list.filter(function(it){ return W._inScene(it.w.group); });
      if(!W.list.some(function(it){ return it.player; })) playerAvatar.__weaponFor = null;   // no live player weapon: allow a re-attach even if the code matches the stale marker (e.g. ZEROX -> VILLAIN -> ZEROX)
      // player rig (playerAvatar children are fully replaced on character change)
      var code = (window._playerCharacter || '').toLowerCase();
      if(playerAvatar.children.length && window.WEAPON_AGENTS.indexOf(code) >= 0 && playerAvatar.__weaponFor !== code){
        playerAvatar.__weaponFor = code; W._attach(playerAvatar, code, true);
      }
      // seated council bodies (keyed by codename; the weapon matches the VISIBLE model, which
      // for forged operatives is entry.a.model, not the codename)
      Object.keys(_agentBodies).forEach(function(k){
        var body = _agentBodies[k]; if(!body || body.__weaponAttached) return;
        var a = body.userData && body.userData.agent, model = ((a && a.model ? String(a.model) : k) || '').toLowerCase();
        if(window.WEAPON_AGENTS.indexOf(model) < 0) return;
        if(W._attach(body, model, false)) body.__weaponAttached = model;
      });
    },
    _tick: function(dt){
      var now = performance.now();
      for(var i = 0; i < W.list.length; i++){ var it = W.list[i], st = 'idle';
        if(it.player){
          if(now - W._lastAtk < 500) st = 'attack';
          else if(now - W._lastAtk < 3000) st = 'drawn';
          else if(it.w.drawn && window.sheatheWeapon) window.sheatheWeapon(it.w);
        }
        if(window.__combatCore){ var cs = window.__combatCore.state(); if(cs === 'heavy' || (cs && cs.indexOf('attack') === 0)) st = 'attack'; else if(cs === 'block') st = 'drawn'; }
        try{ it.w.update(dt, st); }catch(e){ console.warn('[weapons] update failed', it.agent, e && e.message); }
      }
    }
  };
  _loadScript('/world-weapons.js?v=1').then(function(){
    W._scan(); setInterval(W._scan, 1500);
    window.__orphanTicks = window.__orphanTicks || []; window.__orphanTicks.push(function(dt){ W._tick(dt); });
    console.log('[weapons] on (?weapons=1):', window.WEAPON_AGENTS.length, 'agents');
  }).catch(function(e){ console.warn('[weapons] load failed', e && e.message); });
}, 1000);
})();
// ── COMBAT CORE (?combat=1, off by default): the deterministic rules module (world-combat-core.js)
// plugs into the combat the world already has. Light combo / heavy (Shift+click) / roll (Z) /
// block (hold right mouse) all go through the core; incoming damage (mobs via onHitPlayer,
// dragons via __onDragonHit) is routed through core.hit() for parry / block / hitstun /
// knockback. The core's own HP is the COMBAT pool; window.__playerHP stays the death authority
// (hazards still damage it directly via WorldSurvival, bypassing the core — the two pools can
// drift, and the core is re-created after a respawn). Nothing here runs without ?combat=1, and
// the plain fan-out in playerBasicAttack is untouched for the no-flag path.
(function bootCombatCore(){ if(!/[?&]combat=1\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.WorldDodge || !window.__mobs) return; clearInterval(iv);
  function newFighter(){
    var f = window.WorldCombatCore.create({ dodge: window.WorldDodge });
    f.on('active', function(ev){ if(!ev.start) return; var af = f.attackFor(ev.move), dmg = (af && af.dmg) || 12;
      try{
        const _ho = _hitOrigin();   // playerPos-based: playerAvatar.position is stale in first person (avatar hidden, position only set in 3rd-person)
        if(window.__titans) window.__titans.meleeHit(_ho, fwd, 6*V4_U, dmg);
        if(window.__dragons) window.__dragons.meleeHit(_ho, fwd, 6*V4_U, dmg);
        if(window.__wildlife) window.__wildlife.meleeHit(_ho, fwd, 3*V4_U, dmg);
        if(window.__mobs) window.__mobs.meleeHit(_ho, fwd, 5*V4_U, dmg);
        if(window.__siege) window.__siege.credit(dmg);   // ORPHANS (?siege=1): a landed core hit also credits the live siege battle; no-op when the siege is off or not live
      }catch(e){ console.warn('[combat] fan-out failed', e && e.message); }
      _attackFlash();
    });
    f.on('hit', function(e){ if(e && e.parried && window.__toast) window.__toast('🛡️ Parried!'); });
    return f;
  }
  _loadScript('/world-combat-core.js?v=1').then(function(){
    window.__combatCore = newFighter();
    // block = hold right mouse (RMB is otherwise unused; the context menu is suppressed only
    // while pointer-locked with the flag on, so the normal page menu survives elsewhere).
    addEventListener('mousedown', function(e){ if(e.button === 2 && controls.isLocked && window.__combatCore) window.__combatCore.input('block'); });
    addEventListener('mouseup', function(e){ if(e.button === 2 && window.__combatCore) window.__combatCore.input('release-block'); });
    addEventListener('contextmenu', function(e){ if(window.__combatCore && controls.isLocked) e.preventDefault(); });
    window.__orphanTicks = window.__orphanTicks || []; window.__orphanTicks.push(function(dt){
      var f = window.__combatCore; if(!f) return;
      try{ f.step(dt); }catch(e){ console.warn('[combat] step failed', e && e.message); }
      if(f.state() === 'dead' && window.__playerHP > 0) window.__combatCore = newFighter();   // respawned: fresh combat pool
    });
    console.log('[combat] core on (?combat=1): light/heavy/roll/block wired');
  }).catch(function(e){ console.warn('[combat] core load failed', e && e.message); });
}, 1000);
})();
// ── FISHING (?fishing=1, off by default): the pure-rules module (world-fishing.js) gets its host.
// Cast with I (or the 🎣 button that appears near water); a bite rolls 3-8 s later; hold CLICK
// to reel and keep the tension in the green band. Catches pay Sparks (ShdSparks) and put
// raw-fish + rare drops into the shared inventory (ShdInv). The rod is always the tier-1 Hand
// Line for now — better rods as shop stock is the follow-up. Water kind: river (via the rivers
// module) vs bay; realm: river / arctic / void from the terrain realms, else coast. Hour comes
// from the sky clock (paused at the fixed day palette by default, so mostly midday fish).
// Touch: no reel input yet (mouse/keyboard only).
(function bootFishing(){ if(!/[?&]fishing=1\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !_v4Water || !_v4Water.isWater) return; clearInterval(iv);
  _loadScript('/world-fishing.js?v=1').then(function(){
    var WF = window.WorldFishing; if(!WF) return;
    var F = window.__fishing = { state: 'idle', species: null, kg: 0, fight: null, biteAt: 0, _near: false, _reel: false,
      _realm: function(x, z){
        if(window.__rivers && window.__rivers.at && window.__rivers.at(x, z) != null) return 'river';
        var M = _v4Meta, r = Math.hypot(x, z) / V4_U, c = (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360, id = 'coast';
        if(M && M.realms) for(var i = 0; i < M.realms.length; i++){ var R = M.realms[i];
          var inArc = R.c0 <= R.c1 ? (c >= R.c0 && c <= R.c1) : (c >= R.c0 || c <= R.c1);
          if(inArc && r >= (R.r0_m || 0)){ id = R.id; break; } }
        return (id === 'arctic' || id === 'void') ? id : 'coast';
      },
      _waterKind: function(x, z){ return (window.__rivers && window.__rivers.at && window.__rivers.at(x, z) != null) ? 'shallows' : 'bay'; },
      nearWater: function(){
        var x = playerPos.x, z = playerPos.z, d = 3 * V4_U;   // on the water, swimming, or within one cast of the bank
        if(_swimming) return true;
        return _v4Water.isWater(x, z) || _v4Water.isWater(x + d, z) || _v4Water.isWater(x - d, z) || _v4Water.isWater(x, z + d) || _v4Water.isWater(x, z - d);
      },
      cast: function(){
        if(F.state !== 'idle') return;
        if(!F.nearWater()){ if(window.__toast) window.__toast('🎣 No water nearby — cast from a bank, pier or boat'); return; }
        F.state = 'waiting'; F.biteAt = performance.now() + (3000 + Math.random() * 5000);
        if(window.__toast) window.__toast('🎣 Cast! Waiting for a bite…');
      },
      _barEl: function(){
        var el = document.getElementById('fishBar');
        if(el) return el;
        el = document.createElement('div'); el.id = 'fishBar';
        el.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);width:min(320px,60vw);z-index:6500;pointer-events:none;display:none;font:12px system-ui;color:#dfe9ff;text-align:center';
        el.innerHTML = '<div id="fishBarLabel" style="margin-bottom:4px;text-shadow:0 1px 2px #000"></div><div style="position:relative;height:10px;border-radius:5px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.35);overflow:hidden"><div id="fishBarGreen" style="position:absolute;top:0;bottom:0;background:rgba(46,204,113,.45)"></div><div id="fishBarFill" style="position:absolute;left:0;top:0;bottom:0;width:0;background:#37b6ff"></div></div>';
        document.body.appendChild(el); return el;
      },
      _paintBar: function(st){
        var el = F._barEl(); el.style.display = 'block';
        var g = WF.GREEN, label = document.getElementById('fishBarLabel'), fill = document.getElementById('fishBarFill'), green = document.getElementById('fishBarGreen');
        if(label) label.textContent = (WF.SPECIES[F.species] ? WF.SPECIES[F.species].name : F.species) + '  ·  tension ' + Math.round(st.tension * 100) + '%  ·  line ' + Math.round(st.dist * 100) + '%';
        if(fill){ fill.style.width = Math.min(100, Math.max(0, st.tension * 100)) + '%'; fill.style.background = st.tension > 0.95 ? '#ff5a6e' : (st.tension >= g[0] && st.tension <= g[1] ? '#2ecc71' : '#37b6ff'); }
        if(green){ green.style.left = (g[0] * 100) + '%'; green.style.width = ((g[1] - g[0]) * 100) + '%'; }
      },
      _hideBar: function(){ var el = document.getElementById('fishBar'); if(el) el.style.display = 'none'; },
      _btnEl: function(){
        var b = document.getElementById('fishBtn');
        if(b) return b;
        b = document.createElement('button'); b.id = 'fishBtn'; b.textContent = '🎣 Cast line  (I)';
        b.style.cssText = 'position:fixed;right:16px;bottom:120px;z-index:6500;display:none;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.4);background:rgba(8,20,40,.8);color:#dfe9ff;font:13px system-ui;cursor:pointer';
        b.addEventListener('click', function(){ F.cast(); });
        document.body.appendChild(b); return b;
      },
      _tick: function(dt){
        if(F.state === 'waiting' && performance.now() >= F.biteAt){
          var hour = (_v4Sky && _v4Sky.getTime) ? _v4Sky.getTime() * 24 : 12;
          var sp = WF.rollBite(F._waterKind(playerPos.x, playerPos.z), hour, F._realm(playerPos.x, playerPos.z), Math.random, 1);
          if(!sp){ F.state = 'idle'; if(window.__toast) window.__toast('💨 Nothing bit…'); return; }
          F.species = sp; F.kg = WF.rollWeight(sp, Math.random);
          F.fight = WF.createFight(sp, F.kg, 1, Math.random);
          F.state = 'fighting';
          if(window.__toast) window.__toast('🐟 Bite! ' + (WF.SPECIES[sp] ? WF.SPECIES[sp].name : sp) + ' — hold CLICK to reel, keep the tension green!');
        } else if(F.state === 'fighting' && F.fight){
          var st = F.fight.step(dt, F._reel);
          F._paintBar(st);
          if(st.state === 'caught'){
            var rw = WF.rewards(F.species, F.kg, Math.random);
            if(window.ShdSparks) window.ShdSparks.add(rw.sparks, 'fishing', rw.name);
            if(window.ShdInv) Object.keys(rw.items).forEach(function(k){ window.ShdInv.add(k, rw.items[k]); });
            if(window.__toast) window.__toast('🎣 Caught ' + rw.name + ' (' + rw.kg + ' kg, ' + rw.length_cm + ' cm)! +' + rw.sparks + ' Sparks');
            F.state = 'idle'; F.fight = null; F._hideBar();
          } else if(st.state === 'broke'){ F.state = 'idle'; F.fight = null; F._hideBar(); if(window.__toast) window.__toast('💥 The line snapped!'); }
          else if(st.state === 'escaped'){ F.state = 'idle'; F.fight = null; F._hideBar(); if(window.__toast) window.__toast('💨 It got away…'); }
        }
      }
    };
    addEventListener('mousedown', function(e){ if(e.button === 0) F._reel = true; });
    addEventListener('mouseup', function(e){ if(e.button === 0) F._reel = false; });
    addEventListener('keydown', function(e){ if(e.code !== 'KeyI' || e.repeat || _typingNow() || !controls.isLocked) return; F.cast(); });
    setInterval(function(){ F._near = F.nearWater(); var b = F._btnEl(); b.style.display = (F._near && F.state === 'idle') ? 'block' : 'none'; }, 500);
    window.__orphanTicks = window.__orphanTicks || []; window.__orphanTicks.push(function(dt){ F._tick(dt); });
    console.log('[fishing] on (?fishing=1): I to cast near water');
  }).catch(function(e){ console.warn('[fishing] load failed', e && e.message); });
}, 1000);
})();
// ── CASTLE SIEGE DAY (?siege=1, off by default): the pure-rules module (world-castle-siege.js)
// gets its event driver. A 5 s ticker runs the schedule (next Saturday 20:00 UTC), the
// activation gate (50 active players by default — the owner's rule, so a solo player sees the
// dormant preview: schedule + "unlocks at N (now M)"), and a HUD chip with a Join button.
// Joining creates the battle and forces FIGHT mode for the siege (per the module's rules).
// While a battle is live and you have joined, every landed melee swing (plain path and
// combat-core path) credits the first vulnerable living dragon — elder last, shielded until
// the other four fall. Dragon-down drops addressed to you land in the shared inventory
// (ShdInv) with a toast; victory toasts when all five fall. ?siegemin=N lowers the gate for
// testing only (default 50); it is a debug override, not a way to ship a smaller siege.
(function bootSiege(){ if(!/[?&]siege=1\b/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable) return; clearInterval(iv);
  _loadScript('/world-castle-siege.js?v=1').then(function(){
    var S = window.WorldCastleSiege; if(!S) return;
    var _min = /[?&]siegemin=(\d+)/.exec(location.search), MIN = _min ? Math.max(1, +_min[1]) : S.ACTIVATE_MIN;
    var G = window.__siege = { min: MIN, battle: null, start: 0, joined: false, _phase: null,
      _users: function(){ return (window.__presenceCount || 0) + 1; },   // solo until presence lands (G-6 is not in this branch)
      _fmt: function(ms){ if(ms < 0) ms = 0; var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
        return d > 0 ? d + 'd ' + h + 'h' : h > 0 ? h + 'h ' + m + 'm' : m + 'm ' + (s % 60) + 's'; },
      status: function(){ return S.status(Date.now(), G.start, G._users(), G.min); },
      join: function(){
        var st = G.status();
        if(!st.active){ if(window.__toast) window.__toast(st.message || '🏰 Siege Day is dormant'); return false; }
        if(st.phase !== 'gather' && st.phase !== 'live'){ if(window.__toast) window.__toast('🏰 Siege Day is ' + st.phase + ' — join during gather/live'); return false; }
        if(!G.battle){ G.battle = S.create({ rng: Math.random, now: Date.now() }); G.battle.join('you'); G.joined = true;
          if(window.__toast) window.__toast('⚔️ You joined Castle Siege Day! Strike the dragons — elder falls last.'); }
        return true;
      },
      credit: function(dmg){
        if(!G.battle || !G.joined || !(dmg > 0)) return;
        var st = G.status(); if(st.phase !== 'live') return;   // gather is for mustering; damage only counts once live
        var order = ['ember', 'frost', 'storm', 'void', 'elder'], target = null;
        for(var i = 0; i < order.length; i++){ var d = G.battle.state().dragons[order[i]]; if(d && !d.dead && G.battle.vulnerable(order[i])){ target = order[i]; break; } }
        if(!target) return;
        var evs = G.battle.hit('you', target, dmg);
        evs.forEach(function(ev){
          if(ev.type === 'shielded') return;
          if(ev.type === 'dragon-down'){
            var got = [];
            ev.drops.forEach(function(dr){ if(dr.to === 'you'){ if(window.ShdInv) window.ShdInv.add(dr.item, 1); got.push(dr.item + ' (' + dr.why + ')'); } });
            if(window.__toast) window.__toast('Dragon down: ' + (S.DRAGONS[ev.dragon] ? S.DRAGONS[ev.dragon].name : ev.dragon) + ' is down!' + (got.length ? ' You got: ' + got.join(', ') : ''));
          }
          if(ev.type === 'victory' && window.__toast) window.__toast('🏰 VICTORY! All five dragons have fallen — Castle Siege Day is won!');
        });
      },
      _chipEl: function(){
        var el = document.getElementById('siegeChip');
        if(el) return el;
        el = document.createElement('div'); el.id = 'siegeChip';
        el.style.cssText = 'position:fixed;right:16px;top:110px;z-index:6500;max-width:240px;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.35);background:rgba(8,20,40,.82);color:#dfe9ff;font:12px system-ui;text-align:left';
        document.body.appendChild(el); return el;
      },
      _tick: function(){
        var now = Date.now();
        var st = G.status(), el = G._chipEl(), phase = st.phase;   // status FIRST on the current start, so the 'ended' edge fires before the start rolls over
        if(phase !== G._phase){   // phase edges: announce the live window, close out a finished battle
          if(phase === 'live' && G.joined && window.__toast) window.__toast('⚔️ Castle Siege Day is LIVE — strike the dragons!');
          if(phase === 'ended' && G.battle){ var r = G.battle.results(); if(window.__toast) window.__toast('🏰 Siege Day ended — ' + r.dragons.filter(function(d){ return d.dead; }).length + '/5 dragons down. Next: ' + new Date(S.nextStart(now, {})).toUTCString()); G.battle = null; G.joined = false; }
          G._phase = phase;
        }
        if(phase === 'ended' || !G.start) G.start = S.nextStart(now, {});   // roll to the next siege after the window closes
        st = G.status(); phase = st.phase;   // re-read for the chip (post-roll it is idle/announce)
        var html = '<b>🏰 Castle Siege Day</b><br>';
        if(phase === 'dormant') html += (st.message || 'Dormant') + '<br>Next: ' + new Date(G.start).toUTCString().slice(0, 22) + ' UTC';
        else if(phase === 'idle' || phase === 'announce') html += 'Next siege in ' + G._fmt(G.start - now) + ' · ' + G._users() + '/' + G.min + ' players';
        else if(phase === 'gather') html += 'Gathering — starts in ' + G._fmt(G.start - now) + ' · ' + G._users() + '/' + G.min + ' players';
        else if(phase === 'live'){
          html += 'LIVE — ' + G._fmt(G.start + S.LIVE_MIN * 60000 - now) + ' left';
          if(G.battle){ var alive = G.battle.results().dragons.filter(function(d){ return !d.dead; }).length, you = G.battle.results().topPlayers[0];
            html += '<br>' + alive + ' dragon' + (alive === 1 ? '' : 's') + ' standing' + (you ? ' · your damage: ' + Math.round(you.dmg) : ''); }
        }
        if(st.active && (phase === 'gather' || phase === 'live') && !G.joined) html += '<br><button id="siegeJoinBtn" style="margin-top:6px;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.4);background:#7a1f2b;color:#fff;font:12px system-ui;cursor:pointer">⚔️ Join the siege</button>';
        else if(G.joined) html += '<br>⚔️ You are in the fight';
        el.innerHTML = html;
        var btn = document.getElementById('siegeJoinBtn');
        if(btn) btn.addEventListener('click', function(){ G.join(); });
      }
    };
    G.start = S.nextStart(Date.now(), {});
    setInterval(function(){ G._tick(); }, 5000); G._tick();
    console.log('[siege] on (?siege=1): next siege ' + new Date(G.start).toUTCString() + ', gate ' + G.min + ' players');
  }).catch(function(e){ console.warn('[siege] load failed', e && e.message); });
}, 1000);
})();
// ── HIT FEEDBACK + GADGETS (world-hitfx.js / world-gadgets.js): hit marker, damage numbers, hurt arc; radar / binoculars / jetpack / scent-away ──
(function bootFeedback(){ let n = 0; const iv = setInterval(function(){ if(++n > 400){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.__mobs || !window.WorldHitFX || !window.WorldGadgets) return; clearInterval(iv);
  try{
    const _pv = new THREE.Vector3();
    window.__hitfx = window.WorldHitFX.create({ getYaw: function(){ return Math.atan2(fwd.x, fwd.z); }, project: function(x,y,z){ _pv.set(x,y,z).project(camera); return { x: (_pv.x*0.5+0.5)*innerWidth, y: (-_pv.y*0.5+0.5)*innerHeight, on: _pv.z > -1 && _pv.z < 1 }; } });
    window.__mobs.on('hit', function(h){ window.__hitfx.hit(h); const fx = _attackFx(); if(fx){ const el = _spellElement() || undefined; if(h.killed && fx.spawnKill) fx.spawnKill({ x: h.x, y: h.y - 2.4 * V4_U, z: h.z, element: el, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1.2 }); else if(fx.spawnHit) fx.spawnHit({ x: h.x, y: h.y - 2.4 * V4_U, z: h.z, element: el, agent: String(window._playerCharacter || '').toLowerCase(), scale: 1 }); } });
    window.WorldGadgets.buildUI({ U: V4_U, getPlayer: function(){ return playerPos; }, getYaw: function(){ return Math.atan2(fwd.x, fwd.z); },
      getBlips: function(P, r){ const out = window.__mobs.blips ? window.__mobs.blips(P, r) : []; try{ const sims = window.WorldBots && window.WorldBots._sim ? window.WorldBots._sim() : {}; Object.keys(sims).forEach(function(k){ const s = sims[k]; if(s && s.x != null) out.push({ x: s.x, z: s.z, kind: 'bot' }); }); }catch(_){} return out; } });
  }catch(e){ console.warn('[feedback] init failed', e && e.message); } }, 1000); })();
// ── ARMORY VISUALS (world-gear.js): shield plate / aegis barrier / halo / aura follow the avatar ──
(function bootGear(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.WorldGear || !window.__loadPlayable || typeof playerAvatar === 'undefined') return; clearInterval(iv);
  try{ _bootT('gear', function(){ window.__gearVis = window.WorldGear.buildVisuals({ THREE, scene, U: V4_U, height: PLAYER_BODY_HEIGHT, getAvatar: function(){ return playerAvatar; }, hasRiggedShield: function(){ return !!_pShield; } }); }); }catch(e){ console.warn('[gear] visuals failed', e && e.message); } }, 1000); })();
  try{ if(window.WorldGearWear) window.__gearWear = window.WorldGearWear.build({ THREE, scene, height: PLAYER_BODY_HEIGHT, getAvatar: function(){ return playerAvatar; } }); }catch(e){ console.warn('[gear-wear] failed', e && e.message); }
  try{ if(window.WorldWearables) window.__wearables = window.WorldWearables.build({ THREE, scene, height: PLAYER_BODY_HEIGHT, getAvatar: function(){ return playerAvatar; } }); }catch(e){ console.warn('[wearables] failed', e && e.message); }
  try{ if(window.WorldSurvivalGear) window.__survGear = window.WorldSurvivalGear.build({ THREE, scene, height: PLAYER_BODY_HEIGHT, getAvatar: function(){ return playerAvatar; } }); }catch(e){ console.warn('[survival-gear] failed', e && e.message); }
// ── AGENT GEAR (world-agent-gear.js): sheet-item visuals ride the player agent body; re-equips after every body swap ──
(function bootAgentGear(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.WorldAgentGear || !window.WorldGadgets || typeof playerAvatar === 'undefined') return; clearInterval(iv);
  window.__equipAgentGear = function(){ try{ const m = playerAvatar.children && playerAvatar.children[0]; if(m && window.WorldAgentGear.equipOwned) window.WorldAgentGear.equipOwned(m, window.WorldGadgets.owned()); }catch(e){ console.warn('[agent-gear] equip failed', e && e.message); } };
  try{ window.WorldAgentGear.load(THREE, GLTFLoader).then(function(){ window.__equipAgentGear(); }); }catch(e){ console.warn('[agent-gear] load failed', e && e.message); } }, 1000); })();
// ── WEAPON CUSTOMIZER (world-weapon-customizer-ui.js): player-facing window; Y toggles, launcher button always reachable ──
(function bootWeaponCustomizer(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.WorldWeaponCustomizerUI || !window.WorldWeaponCustomization) return; clearInterval(iv);
  try{ _bootT('weapon-customizer', function(){ window.WorldWeaponCustomizerUI.mount({ getAgent: function(){ return String(window._playerCharacter || '').toLowerCase(); }, getWeapons: function(){ return [_pGun, _fpGun].concat(_fpArch ? [_fpArch.loadout.melee, _fpArch.loadout.projectile] : []); }, onApply: function(){ if(window.Navi && window.Navi.toast) window.Navi.toast('Weapon look saved'); } }); }); }catch(e){ console.warn('[weapon-customizer] failed', e && e.message); } }, 1000); })();
// ── PLAYABLE PROPS (world-playable-props.js): kickable soccer ball beside the player ──
(function bootPlayBall(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.WorldPlayableProps || !window.__loadPlayable || typeof playerPos === 'undefined') return; clearInterval(iv);
  try{ window.__playBall = window.WorldPlayableProps.attach({ THREE, scene, U: V4_U, getPlayer: function(){ return playerPos; }, heightAt: function(x, z){ const H = window.__w3dDebug && (window.__w3dDebug.terrainV4 || window.__w3dDebug.terrain); return H && H.heightAt ? H.heightAt(x, z) : 0; } }); }catch(e){ console.warn('[play-ball] failed', e && e.message); } }, 1000); })();
addEventListener('keydown', function(e){ if(e.code !== 'KeyY' || e.repeat) return; const tg = e.target && e.target.tagName; if(tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return; if(window.WorldWeaponCustomizerUI) window.WorldWeaponCustomizerUI.toggle(); });
// ── MISSIONS (world-quests.js): visit objectives tick once a second against the mission anchors ──
(function bootMissions(){ setInterval(function(){ try{ if(window.WorldQuests && window.WorldQuests.tickMissions && typeof playerPos !== 'undefined') window.WorldQuests.tickMissions(playerPos); }catch(_){} }, 1000); })();
// ── FISHING HOST (world-fishing-host.js): cast in Reef water (R / CAST button), hold to reel; a landed catch notes Reef Catch ──
(function bootFishing(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!window.WorldFishingHost || !window.WorldFishing || typeof playerPos === 'undefined') return; clearInterval(iv);
  try{ window.__fishing = window.WorldFishingHost.create({ getPlayer: function(){ return { pos: playerPos }; }, getHour: function(){ return _v4Sky && _v4Sky.getTime ? (_v4Sky.getTime() * 24) % 24 : 12; }, onRodPose: function(p){ _rodPose = p; } }); }catch(e){ console.warn('[fishing] failed', e && e.message); } }, 1000); })();
// ── CANAL RIDE (world-canal-ride.js): board the lantern ferry at a canal mooring (E), ride under the arched bridges, cast for canal fish (R) ──
(function bootCanalRide(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.WorldCanalRide){ if(n === 1){ const s = document.createElement('script'); s.src = '/world-canal-ride.js?v=20261205a'; document.head.appendChild(s); } return; }
  const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.WorldAgentWings || !H || !H.heightAt || typeof playerPos === 'undefined' || !window.__agentWingsBuilt) return; clearInterval(iv);
  try{ window.__canalRide = window.WorldCanalRide.create({ THREE, scene, layout: window.WORLD_LAYOUT, heightAt: H.heightAt, playerPos, getHour: function(){ return _v4Sky && _v4Sky.getTime ? (_v4Sky.getTime() * 24) % 24 : 12; } }); }catch(e){ console.warn('[canal-ride] failed', e && e.message); } }, 1000); })();
// ── COOKING (world-cooking.js): raw fish -> grilled fish at a burning campfire; practice + Atheneum hook seam ──
(function bootCooking(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!window.WorldCooking || typeof playerPos === 'undefined') return; clearInterval(iv);
  try{ window.__cooking = window.WorldCooking.create({ getPlayer: function(){ return { pos: playerPos }; }, getCampfire: function(){ return window.__campfire; },
    onAction: function(kind){ try{ if(window.__playPlayerInteraction) window.__playPlayerInteraction(kind); }catch(_){} },
    onPractice: function(hook){ window.__cookingLearningHook = hook; } }); }catch(e){ console.warn('[cooking] failed', e && e.message); } }, 1000); })();
// ── FARM PATCH (world-farm3d.js): six beds in the SW, growth visible, tap-to-tend button when near ──
(function bootFarm3D(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.buildFarm3D || !H || !H.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  _bootT('farm', function(){ window.__farm3d = window.buildFarm3D({ THREE, scene, heightAt: H.heightAt, getPlayer: function(){ return { pos: playerPos }; } }); D.farm3d = window.__farm3d; }); }, 1000); })();
// ── RACE RESET KEY (T): put yourself back on the course (+3 s, 4 s cooldown). Ignored when a dialogue is open or no race is running. ──
addEventListener('keydown', function(e){ if(e.code !== 'KeyT' || e.repeat) return; try{ if(window.__raceRun && !(window._dialogue && window._dialogue.isOpen && window._dialogue.isOpen())) window.__raceRun.manualReset(); }catch(_){} });
// ── RACE TRACK (world-race-track.js, owner race ref 2026-10-08): real anti-grav track on the circuit — banked deck, kerbs, glowing rails,
//    pylons, gantries, chevrons, boost pads; ~9 draws per circuit. The deck is a RIDE surface (terrain.addRideExtra), the ground mesh is not raised.
//    ?track=0 = old ribbon only. ?tracks=dragon-gate,quarter-loop picks circuits (default dragon-gate while the look is reviewed).
// HARBOR RING CANAL extras (?waterways=1, 2026-10-11): route buoys (instanced, coloured per realm) + the SEA LIFT between the Crystal Sea (2 m) and the canal (25 m).
// Data comes from the patched terrain.json `harbor` block (tools/carve-ring-canal.py). Water craft (kart-sub6 / kart-pod) hold still inside a lift zone for ~1.2 s to ride across.
// ATHENAEUM EXTERIOR (?acadext=1, 2026-10-11): the academy's face in the open world at the CLASS_01 marker (campus petal). Opt-in until verified on screen.
(function bootAcademyExterior(){ if(/[?&]acadext=0\b/.test(location.search)) return; let n = 0;   // 2026-10-17: ON by default at the owner's A district (CLASS_01 moved there)
  const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
    if(!window.__loadPlayable || !window.buildAthenaeumExterior || !window.AthenaeumLayout || !window.__w3dDebug || !window.__w3dDebug.terrainV4) return; clearInterval(iv);
    try{ const x = 3958.8, z = -3117.6, T = window.__w3dDebug.terrainV4;   /* 2026-11-28: door coords (world-interiors ATHENAEUM door). Dropped the dead window.__markers lookup (never set; markers-v4 rows carry pos_m, not pos.x — a set __markers would have thrown here and killed the exterior). Moving to the CLASS_01 marker metres still waits on the Blender front-door audit. */
      const y = T.heightAt ? T.heightAt(x, z) : 0, ext = window.buildAthenaeumExterior(THREE, { scene, x: x, y: y, z: z, yaw: Math.atan2(-x, -z), scale: 1.3 })   /* owner: district buildings big, colosseum-like; faces the city core */;
      if(ext){ window.__acadExterior = ext; console.info('[academy] exterior placed at', Math.round(x / V4_U), Math.round(-z / V4_U), 'm, span', Math.round(ext.footprintM * 0.55), 'm'); setInterval(function(){ ext.tick(0.25); }, 250); } }catch(e){ console.warn('[academy] exterior failed:', e && e.message); } }, 1000); })();
// TUNNEL LINES (2026-10-11): J at a station / the Colosseum metro platform / Reef City / the ring-canal lift opens a destination menu; a 4.5 s cutscene moves you (world-cutscene-travel.js).
(function bootCutsceneTravel(){ let n = 0; const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.WorldCutsceneTravel || !window.WORLD_LAYOUT) return; clearInterval(iv);
  const inside = function(){ try{ return !!(_interiors && _interiors.isInside && _interiors.isInside()); }catch(_){ return false; } };
  window.WorldCutsceneTravel.init({
    getPos: function(){ const p = playerAvatar ? playerAvatar.position : playerPos; return { x: p.x, z: p.z }; },
    teleport: function(x, z, yaw){ const M = window.__mountRide; if(M && M.isRiding && M.isRiding()) M.placeAt(x, z, yaw || 0); else { playerPos.x = x; playerPos.z = z; if(!inside() && _v4T && _v4T.heightAt) playerPos.y = _v4T.heightAt(x, z) + 1; } },
    enter: function(code){ if(window.__interiorsEnter) window.__interiorsEnter(code); },
    exit: function(){ try{ if(inside()) _interiors.exit(); }catch(_){} },
    layout: window.WORLD_LAYOUT,
    reef: function(){ return window.__reefAnchor || null; },
    lift: function(){ const h = _v4Meta && _v4Meta.harbor && _v4Meta.harbor.lift; return h && h.canal_m ? { x: h.canal_m[0] * V4_U, z: -h.canal_m[1] * V4_U } : null; } });
}, 1000); })();
// AUTO MERGE (2026-10-16, owner: "fix draw calls ... SPEED"): 8 s after playable, merge the loose static decor meshes per group x material x 300 m
// cell (world-auto-merge.js; watches 3 s so anything that moves is left alone; one group per idle slice). ?smerge=0 = off.
(function bootAutoMerge(){ if(/[?&]smerge=0/.test(location.search)) return; let n = 0;
  const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
    if(!window.__loadPlayable) return; clearInterval(iv);
    setTimeout(function(){ Promise.all([_loadScript('/world-auto-merge.js?v=20261024a'), import('three/addons/utils/BufferGeometryUtils.js')]).then(function(r){
      if(!window.WorldAutoMerge) return; return window.WorldAutoMerge.run({ THREE, scene, mergeGeometries: r[1].mergeGeometries, log: function(m){ console.info(m); } }).then(function(rep){ window.__autoMerge = rep;
        // FPS lane 2026-12-02: streaming steps keep adding static groups after the first
        // merge pass, so run ONE follow-up pass once the load plan settles to bake those
        // late groups too. Same eligibility/stability rules as the first pass.
        let m = 0; const iv2 = setInterval(function(){ if(++m > 600){ clearInterval(iv2); return; }
          const lp = window.__loadProgress; if(!lp || lp.done < lp.total) return; clearInterval(iv2);
          setTimeout(function(){ window.WorldAutoMerge.run({ THREE, scene, mergeGeometries: r[1].mergeGeometries, log: function(x){ console.info(x); } }).then(function(rep2){ window.__autoMerge2 = rep2; }).catch(function(){}); }, 5000); }, 1000);
      }); })
      .catch(function(e){ console.warn('[auto-merge] off:', e && e.message); }); }, 8000); }, 1000); })();
// STATIC BATCH (default ON, ?batch=0 = off): merge frozen loose meshes that share material values into one mesh each (world-static-batch.js). `?batch=0` / default = off.
(function bootStaticBatch(){ if(!/[?&]batch=1\b/.test(location.search)) return; let n = 0;   // OFF by default again (2026-10-11): the merge runs on the main thread right after playable and can stall low-end GPUs; opt in with ?batch=1
  const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
    if(!window.__loadPlayable || !window.WorldStaticBatch) return; clearInterval(iv);
    setTimeout(function(){ import('three/addons/utils/BufferGeometryUtils.js').then(function(BGU){
      const r = window.WorldStaticBatch.run({ THREE, scene, mergeGeometries: BGU.mergeGeometries, minGroup: 8, log: function(m){ console.info(m); } }); window.__staticBatch = r; })
      .catch(function(e){ console.warn('[batch] off:', e && e.message); }); }, 4000); }, 1000); })();
(function bootHarborCanal(){ if(!/[?&]waterways=1\b/.test(location.search)) return; let n = 0;
  const iv = setInterval(function(){ if(++n > 600){ clearInterval(iv); return; }
    if(!window.__loadPlayable || !_v4Meta || !_v4Meta.harbor || !_v4Water || !window.__mountRide) return; clearInterval(iv);
    const Hh = _v4Meta.harbor, lvl = (Hh.level_m || 25) * V4_U, PAL = { ring: 0xe8c45c, void: 0xb06cff, desert: 0xffb24a, volcano: 0xff5a2a, suburb: 0xaab4c2, forest: 0x2bff88, meadow: 0xa8ff6a, darkforest: 0x2affd0, arctic: 0xbfe8ff, ocean: 0x4ac8ff, grid: 0xe8c45c };
    // buoys: one InstancedMesh (post + lamp merged by two instanced draws would be 2 calls; a single stretched octahedron reads fine at distance)
    const B = Hh.buoys || [], geo = new THREE.OctahedronGeometry(1.1 * V4_U, 0).scale(1, 1.7, 1), bm = new THREE.MeshBasicMaterial({ toneMapped: false }), im = new THREE.InstancedMesh(geo, bm, Math.max(1, B.length)), d = new THREE.Object3D(), c = new THREE.Color();
    B.forEach(function(b, i){ d.position.set(b.e * V4_U, lvl + 1.6 * V4_U, -b.n * V4_U); d.updateMatrix(); im.setMatrixAt(i, d.matrix); c.setHex(PAL[b.realm] || 0xe8c45c); im.setColorAt(i, c); });
    im.instanceMatrix.needsUpdate = true; if(im.instanceColor) im.instanceColor.needsUpdate = true; im.frustumCulled = false; im.name = 'harbor-buoys'; scene.add(im);
    // lift: a gold arch + emerald beam at each end
    const L = Hh.lift; if(!L || !L.canal_m || !L.sea_m){ console.info('[harbor] buoys:', B.length, '(no lift data)'); return; }
    const A = { x: L.sea_m[0] * V4_U, z: -L.sea_m[1] * V4_U, y: (_v4Water.waterHeightAt(L.sea_m[0] * V4_U, -L.sea_m[1] * V4_U) || 2 * V4_U) }, Bz = { x: L.canal_m[0] * V4_U, z: -L.canal_m[1] * V4_U, y: lvl };
    const gold = new THREE.MeshBasicMaterial({ color: 0xe8c45c, toneMapped: false }), beam = new THREE.MeshBasicMaterial({ color: 0x2bff88, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    [A, Bz].forEach(function(p, k){ const g = new THREE.Group(); g.name = 'harbor-lift-' + (k ? 'canal' : 'sea');
      const arch = new THREE.Mesh(new THREE.TorusGeometry(14 * V4_U, 0.9 * V4_U, 8, 36, Math.PI), gold); arch.rotation.y = Math.atan2(Bz.z - A.z, Bz.x - A.x) + Math.PI / 2; g.add(arch);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(9 * V4_U, 9 * V4_U, 40 * V4_U, 20, 1, true), beam); col.position.y = 20 * V4_U; g.add(col);
      g.position.set(p.x, p.y, p.z); scene.add(g); });
    const near = function(M, p){ return Math.hypot(M.x - p.x, M.z - p.z) < 26 * V4_U; };
    let held = 0, last = 0;
    setInterval(function(){ try{ const M = window.__mountRide; if(!M || !M.isRiding || !M.isRiding()) { held = 0; return; } const st = M.state(); if(!/^kart-(sub6|pod)$/.test(String(st.id || ''))) { held = 0; return; }
      const now = performance.now(); if(now - last < 4000) return;
      const toB = near(st, A), toA = near(st, Bz); if((toB || toA) && Math.abs(st.sp) < 9){ held += 0.25; } else held = 0;
      if(held >= 1.2){ const dst = toB ? Bz : A; M.placeAt(dst.x, dst.z, st.yaw); held = 0; last = now; if(window.Navi && window.Navi.toast) window.Navi.toast(toB ? 'Harbor lift: up to the Ring Canal' : 'Harbor lift: down to the Crystal Sea'); } }catch(_){} }, 250);
    console.info('[harbor] ring canal extras: buoys', B.length, '| lift', Math.round(Math.hypot(A.x - Bz.x, A.z - Bz.z) / V4_U), 'm span, level', Hh.level_m, 'm'); }, 1000); })();
// HOME DEEDS (2026-10-16): buy realm-town homes with Sparks at their front doors (world-home-deeds.js -> /api/home-deeds; ?homedeeds=0 off)
(function bootHomeDeeds(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.WorldHomeDeeds || !window.__homeLots) return; clearInterval(iv);
  try{ window.WorldHomeDeeds.init({ U: V4_U, getPlayer: function(){ return (_interiors && _interiors.isInside && _interiors.isInside()) ? null : playerPos; } }); }catch(e){ console.warn('[home-deeds]', e && e.message); } }, 1000); })();
// RIVERS (2026-10-16, owner drawing): a small river loop round the city; boats ride it (world-rivers.js; _v4Water answers for the river too). ?rivers=0 off
(function bootRivers(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !_v4T || !_v4T.heightAt || !_v4Water) return; clearInterval(iv);
  Promise.all([_loadScript('/world-rivers.js?v=20261024a'), fetch('/assets/world/city-zones-v1.json').then(function(r){ return r.json(); })]).then(function(r){
    if(!window.WorldRivers) return; const R = window.WorldRivers.build({ THREE, scene, U: V4_U, heightAt: _v4T.heightAt, zones: r[1] }); if(!R) return;
    const iw = _v4Water.isWater.bind(_v4Water), wh = _v4Water.waterHeightAt.bind(_v4Water);
    _v4Water.isWater = function(x, z){ return iw(x, z) || R.at(x, z) != null; };
    _v4Water.waterHeightAt = function(x, z, t){ const w = wh(x, z, t); return w != null ? w : R.at(x, z); };
    console.info('[rivers]', R.segments, 'segments'); }).catch(function(e){ console.warn('[rivers]', e && e.message); }); }, 1000); })();
// CITY LAYOUT ROADS + PLOTS (2026-10-16, ref image 66): the designed district layout's roads and claimable plots (world-city-layout.js; ?citylayout=0 off)
(function bootCityLayout(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.__cityLayout && n >= 10){ console.info('[city-layout] __cityLayout missing — fetching directly'); fetch('/assets/world/grid-fabric-districts-v1.json?v=20261023n').then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function(plan){ if(plan && plan.roads){ window.__cityLayout = plan; console.info('[city-layout] fetched layout, roads=' + plan.roads.length); } else { console.warn('[city-layout] plan has no roads'); } }).catch(function(e){ console.warn('[city-layout] fetch failed:', e && e.message); }); return; }
  if(!window.__loadPlayable || !_v4T || !_v4T.heightAt || !window.__cityLayout) return; clearInterval(iv);
  _loadScript('/world-city-layout.js?v=20261128d').then(function(){ if(window.WorldCityLayout) window.__cityLayoutView = window.WorldCityLayout.build({ THREE, scene, U: V4_U, heightAt: _v4T.heightAt, layout: window.__cityLayout, planMeta: window.__cityPlanMeta || null }); })
    .catch(function(e){ console.warn('[city-layout]', e && e.message); }); }, 1000); })();
// GRID CITY BUILDER (WAVE2, issue #6): the designed Grid city (grid-city-v4.json — 318 buildings) finally gets
// built as geometry: instanced tiers/lamps/plazas/parks/trees, phased in after spawn via the
// same __loadPlayable gate as the other deferred builders so boot time does not regress. ?citybuilder=0 off.
// (world-grid-city-v4.js stays unwired — superseded; this is a new consumer.)
// BUILDINGS-PRESENT fix (2026-11-28): radius 700 m built only 70 of 318 plan buildings — the outer Grid
// (700–1600 m) read as bare terrain in wide views. Full plan radius (1600 m) builds 316 of 318 (b563/b565
// held out by the hover-skate-park keep-out in world-city-builder.js); still O(archetypes) instanced draw
// calls, so the wider district costs no extra draw calls.
// CLEAN-CITY alignment (2026-11-28, Israel's clean Blender photos + main b6d674d): the full-radius
// build read as random clutter stacked on the designed districts. Main builds the 700 m spawn
// district only; the outer band belongs to the designed fabric (roads/plots/seated items). Radius
// back to main's 700 m; clearance re-seat still applies inside it. ?cityfull=1 restores 1600 m.
(function bootCityBuilder(){ if(/[?&]citybuilder=0\b/.test(location.search)){ window.__cityBuilderDone = true; return; } let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); window.__cityBuilderDone = true; return; }
  if(!window.__loadPlayable || !worldTerrain || !worldTerrain.heightAt || (MAP_V4 && !_v4T)) return; clearInterval(iv);
  Promise.all([_loadScript('/world-city-builder.js?v=20261128c'), fetch('/assets/world/grid-city-v4.json').then(function(r){ return r.json(); }),
    fetch('/assets/world/grid-fabric-districts-v1.json?v=20261023n').then(function(r){ return r.ok ? r.json() : null; }).catch(function(){ return null; })]).then(function(r){
    if(!window.WorldCityBuilder) return; const lay = r[2];
    const clearance = lay && lay.roads ? { roads: lay.roads, plots: lay.plots || [], obstacles: (lay.items || []).map(function(it){ return { x_m: it.x_m, y_m: it.y_m, hd: (it.len_m || 20) / 2 }; }) } : null;
    window.__cityPlanMeta = { core_r_m: r[1].core_r_m, rings_m: r[1].rings_m };   // CITY DECLUTTER (2026-11-28): plan ring geometry for the layout's inner subdivisions
    const B = window.WorldCityBuilder.build({ THREE, scene, plan: r[1], U: V4_U, heightAt: function(x, z){ return worldTerrain.heightAt(x, z); }, radiusM: /[?&]city700=1\b/.test(location.search) ? 700 : 1600, clearance: clearance, planBlocks: /[?&]planblocks=1\b/.test(location.search) });   // 2026-11-29: plan-block tiers deleted from the default city (Israel rejected the blocks); buildings are the GLB designed district items. ?planblocks=1 restores blocks for reference.
    if(B){ window.__gridCity = B; console.info('[city-builder] spawn district:', B.stats.buildings, 'buildings,', B.stats.tiers, 'tiers,', B.stats.lamps, 'lamps,', B.stats.plazas, 'plazas,', B.stats.parks, 'parks,', B.stats.trees, 'trees,', B.stats.drawCalls, 'draw calls, reseated', B.stats.reseated || 0, 'unresolved', (B.stats.unresolved || []).length); } window.__cityBuilderDone = true; }).catch(function(e){ console.warn('[city-builder]', e && e.message); window.__cityBuilderDone = true; }); }, 1000); })();
// DISTRICT SIGNS (2026-10-16): holo pylon per Grid district + a toast when you cross into one (world-districts.js, data = Blender-authored districts-v1.json)
(function bootDistricts(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !_v4T || !_v4T.heightAt) return; clearInterval(iv);
  Promise.all([_loadScript('/world-district-signs.js?v=20261016a'), fetch('/assets/world/districts-v1.json').then(function(r){ return r.json(); })]).then(function(r){
    if(window.WorldDistrictSigns) window.__districtSigns = window.WorldDistrictSigns.build({ THREE, scene, U: V4_U, heightAt: _v4T.heightAt, data: r[1], getPlayer: function(){ return playerPos; } }); })
    .catch(function(e){ console.warn('[districts]', e && e.message); }); }, 1000); })();
// RACE HQ (2026-10-16): the starting point for both races; showroom + race desk (world-race-hq.js, ?racehq=0 off)
(function bootRaceHQ(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; }
  if(!window.__loadPlayable || !window.WorldRaceHQ || !_v4T || !_v4T.heightAt) return; clearInterval(iv);
  try{ window.WorldRaceHQ.init({ THREE, scene, GLTFLoader, U: V4_U, heightAt: _v4T.heightAt, getPlayer: function(){ return (_interiors && _interiors.isInside && _interiors.isInside()) ? null : playerPos; } }); }catch(e){ console.warn('[race-hq]', e && e.message); } }, 1000); })();
(function bootRaceTrack(){ if(/[?&]track=0\b/.test(location.search)){ window.__raceTrackDone = true; return; } let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); window.__raceTrackDone = true; return; } const D = window.__w3dDebug, H = D && D.terrainV4;
  if(!window.buildRaceTrack || !window.WorldRace || !H || !H.groundAt || !window.__loadPlayable) return; clearInterval(iv);
  const m = /[?&]tracks=([\w,-]+)/.exec(location.search), ids = m ? m[1].split(',') : ['dragon-gate'];
  // CITY CIRCUITS (S2.2): quarter-loop / grid-ring fly over the towers — deck clears building tops (grid-city-v4.json tiers) by 12 m.
  // The 2 m height raster takes ~2-4 s to build, so it is only built when a city circuit is requested (TODO: move into a Worker).
  const needCity = ids.some(function(c){ return c === 'quarter-loop' || c === 'grid-ring' || /^(meridian-(8|tri)|grand-course)/.test(c); });
  // WAVE2 (issue #4): the height raster used to be built synchronously inside this promise chain — a 2-4 s
  // main-thread block landing right after a race click. It is now (a) built with WorldCityHeights.buildAsync
  // (time-sliced, yields every ~8 ms), (b) memoised so boot / prebuild / race-start share ONE build, and
  // (c) prebuilt during idle after spawn (below), so a city-race click normally finds it already done.
  let _chP = null;
  // LANE 14R5: a failed heights load is NOT memoised — the memo is cleared on failure so the next
  // loadCH() retries the script/fetch/raster instead of reusing a poisoned null for the whole session.
  const loadCH = function(){ if(_chP) return _chP; _chP = _loadScript('/world-city-heights.js?v=20261206a').then(function(){ return fetch('/assets/world/grid-city-v4.json'); })
    .then(function(r){ return r.json(); }).then(function(plan){ return _bootT('city-heights', function(){ return window.WorldCityHeights.buildAsync ? window.WorldCityHeights.buildAsync({ plan: plan, U: V4_U, cell: 2 }) : window.WorldCityHeights.build({ plan: plan, U: V4_U, cell: 2 }); }); })
    .then(function(CH){ if(CH) window.__cityHeights = CH; else _chP = null; return CH; })
    .catch(function(e){ _chP = null; console.warn('[race-track] city heights off:', e && e.message); return null; }); return _chP; };
  const cityH = !needCity ? Promise.resolve(null) : loadCH();
  Promise.all([import('three/addons/utils/BufferGeometryUtils.js'), cityH]).then(function(res){ const BGU = res[0], CH = res[1];
    window.__raceTracks = {}; window.__cityHeights = CH;
    const buildCircuit = function(cid, CHx){
      // LANE 14R5: city decks are only built with obstacle clearance. Without usable heights the deck
      // runs at ground + 0.7 m through the towers (lane 14R5 probe: meridian-8 clearance-less deck
      // penetrates buildings on 159/1790 frames, max 150.7 m), so refuse the build: readiness stays
      // unproven and the start path reports build-failed (retryable once heights load) instead of
      // starting a clearance-less race. Non-city circuits never needed heights and are unaffected.
      const cityCid = cid === 'quarter-loop' || cid === 'grid-ring' || /^(meridian-(8|tri)|grand-course)/.test(cid);
      if(cityCid && !(CHx && typeof CHx.topAt === 'function')){ console.warn('[race-track] ' + cid + ' needs city heights; not building without obstacle clearance'); return; }
      try{ _bootT('race-track:' + cid, function(){
      const city = CHx && cityCid;
      const t = window.buildRaceTrack({ THREE, scene, groundAt: H.groundAt, waterAt: (_v4Water && _v4Water.waterHeightAt) ? function(x, z){ return _v4Water.waterHeightAt(x, z); } : undefined, WorldRace: window.WorldRace, circuit: cid, U: V4_U, mergeGeometries: BGU.mergeGeometries,
        obstacleAt: city ? (function(){ const tun = (window.WorldRace.CIRCUITS[cid] || {}).tunnels || []; if(!tun.length) return CHx.topAt;
          return function(x, z){ const e = x / V4_U, nn = -z / V4_U; for(let k = 0; k < tun.length; k++){ const t = tun[k], th = t.rot * Math.PI / 180, dx = e - t.e, dy = nn - t.n, u = dx * Math.cos(th) + dy * Math.sin(th), v = -dx * Math.sin(th) + dy * Math.cos(th); if(Math.abs(u) <= t.w / 2 + 5 && Math.abs(v) <= t.d / 2 + 5) return -Infinity; } return CHx.topAt(x, z); }; })() : undefined,
        tunnels: (window.WorldRace.CIRCUITS[cid] || {}).tunnels, gateTowers: (window.WorldRace.CIRCUITS[cid] || {}).gateTowers || 0, obstacleClearM: 12, maxDeckM: 250, overpassOf: cid === 'meridian-8b' && window.__raceTracks['meridian-8'] ? window.__raceTracks['meridian-8'].surfaceAt : undefined, overpassGapM: 16, padCount: /^(meridian-(8|tri)|grand-course)/.test(cid) ? 6 : 4 });
      if(t){ window.__raceTracks[cid] = t;
        // FULL COURSE: its deck (bridges + the Meridian run) exists only while it is the selected race; hidden = no surface, no walls
        if(cid === 'grand-course'){ t.group.visible = false; H.addRideExtra(function(x, z){ return t.group.visible ? t.surfaceAt(x, z) : null; }); } else H.addRideExtra(t.surfaceAt);
        if(window.WorldRaceKit && !/[?&]racekit=0/.test(location.search)) window.WorldRaceKit.dress({ THREE, GLTFLoader, track: t, cid: cid, U: V4_U, groundAt: H.groundAt, getPlayer: function(){ return playerPos; } }).then(function(r){ t.kit = r; }).catch(function(e){ console.warn('[race-kit]', e && e.message); }); }
    }); }catch(e){ console.warn('[race-track] ' + cid + ' failed', e && e.message); } };
    window.__raceBuild = { build: buildCircuit, loadCH: loadCH, BGU: BGU };
    ids.forEach(function(cid){ buildCircuit(cid, CH); });
    // WAVE2 (issue #4): idle prebuild of the city-heights raster after spawn — bootRaceTrack only runs once
    // __loadPlayable, so this never competes with the loader; the sliced build keeps each chunk ~8 ms.
    if(!window.__cityHeights){ const _pre = function(){ loadCH(); };
      if(window.requestIdleCallback) requestIdleCallback(_pre, { timeout: 10000 }); else setTimeout(_pre, 5000); }
    ['meridian-8', 'meridian-8b'].forEach(function(p){ const t = window.__raceTracks[p]; if(t) ['-lobe-n', '-lobe-s'].forEach(function(sx){ window.__raceTracks[p + sx] = t; }); });   // short laps ride the full 8's deck
    D.raceTracks = window.__raceTracks;
  }).catch(function(e){ console.warn('[race-track] off:', e && e.message); }).then(function(){ window.__raceTrackDone = true; });
}, 1000); })();
// ── DRAGON GATE CIRCUIT landmarks (world-race-landmarks.js): torii start gate, lantern posts, cones, faint track ribbon ──
(function bootRaceLandmarks(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.buildRaceLandmarks || !window.WorldRace || !H || !H.heightAt || !window.__loadPlayable || !window.__raceTrackDone) return; clearInterval(iv);   // after the track: start line / posts sit on the deck
  const realTrack = !!(window.__raceTracks && window.__raceTracks['dragon-gate']);   // the deck replaces the old ribbon + edge strips; posts/start line sized to the real deck
  try{ _bootT('race-landmarks', function(){ window.__raceLandmarks = window.buildRaceLandmarks({ THREE, scene, heightAt: H.heightAt, WorldRace: window.WorldRace, noRibbon: realTrack, trackHalfM: realTrack ? 7 : 0 }); D.raceLandmarks = window.__raceLandmarks; }); }catch(e){ console.warn('[race-landmarks] failed', e && e.message); } }, 1000); })();
// ── OUTDOOR HIDE (PERF 2026-10-03): interiors sit on a far island but the city kept drawing (~2,000 calls) behind the walls.
// Inside: hide every top-level owner that is far from the room (named world groups AND the unnamed ones), never lights/cameras/the sky;
// exit restores exactly what was visible before. Called by world-interiors enter() and by the frame loop on any state change.
window.__setOutdoorHidden = function(on, roomX){
  if(on === !!window.__outdoorHidden) return; window.__outdoorHidden = on;
  const KEEP = { 'world-sky-v4':1 }, sc = window.__w3dDebug && window.__w3dDebug.scene; if(!sc) return;
  for(const o of sc.children){
    if(on){
      if(!o.visible || KEEP[o.name] || o.isLight || o.isCamera || /^interior_/.test(o.name)) continue;
      if(Math.abs(o.position.x - roomX) < 3000) continue;   // on the room island (player avatar, room props)
      let hasLight = false; o.traverse(function(c){ if(c.isLight || c.isCamera) hasLight = true; }); if(hasLight) continue;
      o.userData._outVis = true; o.visible = false;
    } else if(o.userData._outVis){ o.visible = true; delete o.userData._outVis; }
  }
};
// ── FLOATING-SQUARE SWEEP (owner 2026-10-04: "little squares floating in the air" — untextured THREE.Points render as squares): every 4 s hide
// outdoor Points without a sprite map (biome motes, fireflies, spawn dust, theme flakes). Keeps board trails + anything inside a room. ?fx=1 = keep all.
(function sweepSquares(){ if(/[?&]fx=1/.test(location.search)) return;
  if(_VFX_ON) return;   // RETIRED with VFX on (2026-10-09): every Points material is now a soft round WorldVFX material, so there are no squares to hide
                        // (and soft materials have no .map, so this sweep would wrongly hide them). It also removes a whole-scene traverse every 4 s.
  setInterval(function(){ const sc = window.__w3dDebug && window.__w3dDebug.scene; if(!sc) return;
  sc.traverse(function(o){ if(!o.isPoints || !o.visible || (o.material && o.material.map)) return;
    for(let a = o; a; a = a.parent){ if(/^interior_|trail|board/i.test(a.name || '')) return; }
    o.visible = false; o.userData._sweptSquare = true; }); }, 4000); })();
// ── ACADEMY CAMPUS stations: E at a station opens its panel (world-academy-client.js); capture phase so the interiors door key never sees it ──
addEventListener('keydown', function(e){
  if(e.code !== 'KeyE' || e.repeat || !window.__athStation || !window.WorldAcademy) return;
  e.stopImmediatePropagation(); e.preventDefault();
  try{ (window.__academy = window.__academy || window.WorldAcademy.create({ toast: window.__toast })).open(window.__athStation); }catch(er){ console.warn('[academy] open failed', er && er.message); }
}, true);
// ── CITIZENS (world-crowd.js): ~90 pedestrians strolling between entrances / forum / kiosks / stations; never inside measured building footprints ──
(function bootCrowd(){ if(!/[?&]crowd=1/.test(location.search)) return;   /* PERF 2026-10-03: unrigged citizens off (opt-in ?crowd=1) */ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.buildWorldCrowd || !H || !H.heightAt || !window.__loadPlayable || !window.__entrances) return; clearInterval(iv);
  window.__crowd = window.buildWorldCrowd({ THREE, scene, heightAt: H.heightAt, getPlayer: function(){ return { pos: playerPos }; }, footprints: function(){ return window.__measuredFootprints || null; },
    onTalk: function(c){ try{ const d = window.WorldCopy.district(c.x, c.z), line = window.WorldCopy.pick('citizens.' + d); if(!line) return; let b = document.getElementById('citizenBubble');
      if(!b){ b = document.createElement('div'); b.id = 'citizenBubble'; b.style.cssText = 'position:fixed;left:50%;bottom:168px;transform:translateX(-50%);z-index:9100;max-width:min(88vw,430px);padding:9px 16px;border-radius:14px;background:linear-gradient(180deg,rgba(12,18,30,.94),rgba(5,8,15,.97));border:1px solid rgba(0,255,156,.45);color:#e9f4ee;font:600 13px "Chakra Petch",Rajdhani,sans-serif;letter-spacing:.04em;text-align:center;box-shadow:0 8px 22px rgba(0,0,0,.5);pointer-events:none;opacity:0;transition:opacity .25s'; document.body.appendChild(b); }
      const names = { commons: 'Commons', campus: 'Campus', race_quarter: 'Race Quarter', plots: 'Plots' }; b.innerHTML = '<div style="color:#00ff9c;font-size:10px;letter-spacing:.2em;margin-bottom:2px">CITIZEN \u00B7 ' + String(names[d] || d).toUpperCase() + '</div>' + line; b.style.opacity = '1'; clearTimeout(b.__t); b.__t = setTimeout(function(){ b.style.opacity = '0'; }, 4200); }catch(_){} } }); D.crowd = window.__crowd; }, 1000); })();
// ── AMBIENT LIFE (world-ambient-life.js): NPC hover cars on the roads, road walkers, birds, court lanterns; ?ambient=0 = off ──
(function bootAmbient(){ if(/[?&]ambient=0/.test(location.search)) return; let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.WorldAmbientLife || !H || !H.heightAt || !window.__loadPlayable || !window.WORLD_LAYOUT) return; clearInterval(iv);
  _bootT('ambient-life', function(){ window.__ambient = window.WorldAmbientLife.build(THREE, scene, { layout: window.WORLD_LAYOUT, heightAt: H.heightAt, getPlayer: function(){ return { pos: playerPos }; }, waterSampleAt: (D.waterV4 && D.waterV4.waterSampleAt) ? function(x,z){ return D.waterV4.waterSampleAt(x,z); } : null });   /* boats ride the shared wave field */
    window.__w3dDebug.ambient = window.__ambient;
    (function loop(){ requestAnimationFrame(loop); if(window.__ambient){ const ph = window.__skyPhase != null ? window.__skyPhase : 0.5; window.__ambient.update(1/60, ph); } })(); }); }, 1000); })();
// ── USER WORLDS (world-user-worlds.js): ?world=<id> grows a player's Shaddai World as an island in open water; ticket-gated via the realm handoff API; ?userworlds=0 = off ──
(function bootUserWorlds(){ if(/[?&]userworlds=0/.test(location.search)) return; const _wid = new URLSearchParams(location.search).get('world'); if(!_wid) return; let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, T = D && D.terrainV4;
  if(!window.WorldUserWorlds || !T || !T.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  _bootT('user-worlds', function(){ let _uid = ''; try{ _uid = localStorage.getItem('shd_signed_in') || ''; }catch(_){}
    window.WorldUserWorlds.fetchRealm(_wid, { userId: _uid }).then(function(out){
      const toast = function(m){ if(window.Navi && window.Navi.toast) window.Navi.toast(m); };
      if(!out.ok){ window.__userWorld = { error: out.error, status: out.status, quote: out.quote || null };
        toast(out.error === 'TICKET_REQUIRED' ? 'This world needs a ticket — buy it in the Worlds tab first.' : 'That world could not be opened.');
        console.warn('[user-worlds] realm fetch failed', out.status, out.error); return; }
      const realm = out.realm, plan = window.WorldUserWorlds.planWorld(realm);
      const islandR = Math.max(plan.widthM, plan.depthM) / 2 * V4_U;
      const edgeR = (((_v4Meta && +_v4Meta.rim_m) || 4800) * V4_U - 6);
      const sea = (T.seaLevel != null && isFinite(T.seaLevel)) ? T.seaLevel : 0;
      const spot = window.WorldUserWorlds.findWaterSpot(function(x, z){ return T.heightAt(x, z); }, sea, edgeR, islandR);
      if(!spot){ window.__userWorld = { error: 'NO_WATER_SPOT' }; toast('No open water found for that world right now.'); return; }
      const built = window.WorldUserWorlds.build(THREE, realm, { origin: spot, baseY: sea + 1.0 * V4_U, unitsPerMeter: V4_U });
      scene.add(built.group);
      (window.__groundHooks = window.__groundHooks || []).push(function(p){ return built.heightAt(p.x, p.z); });
      window.__userWorld = built; if(window.__w3dDebug) window.__w3dDebug.userWorld = built;
      playerPos.x = built.spawn.x; playerPos.z = built.spawn.z; const _sy = built.heightAt(built.spawn.x, built.spawn.z); if(_sy != null) playerPos.y = _sy;
      toast('Welcome to "' + (realm.name || 'your world') + '".');
    }); }); }, 1000); })();
// ── HOVERBOARD RIDE + SKATE JAM: I panel > Boards > Ride mounts the board (style from the catalog); I > Races > Skate Jam starts the trick game ──
window.__rideBoard = function(styleId){ try{ window.__vehicleActionAt = performance.now(); if(!hover) return false; if(window.__mountRide && window.__mountRide.isRiding()) window.__mountRide.dismount(); if(!hover.isRiding()) hover.toggle(playerAvatar, {}); if(styleId && hover.setStyle){ const ids = (window.HoverboardKit && window.HoverboardKit.STYLES || []).map(function(x){ return x.id; }); hover.setStyle(ids.indexOf(styleId) >= 0 ? styleId : (ids[0] || styleId)); }
    try{ const dye = window.ShdInv && window.ShdInv.perk('dye'); if(dye && hover.setPalette){ const c = parseInt(String(dye).replace('#',''), 16); hover.setPalette({ deck: c, trim: 0xffffff, accent: c, glow: c }); } }catch(_){} return hover.isRiding(); }catch(e){ return false; } };
(function bootJam(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } if(!window.buildSkateJam || typeof hover === 'undefined' || !hover || !window.__loadPlayable) return; clearInterval(iv);
  _bootT('skate-jam', function(){ window.__skateJam = window.buildSkateJam({ hover, playerPos, toast: function(m){ if(window.Navi && window.Navi.toast) window.Navi.toast(m); } }); window.__w3dDebug.skateJam = window.__skateJam; }); }, 1000); })();
// ── CHALLENGE RACES (world-race-challenge.js): I > Races. Rival speed follows YOUR ride; wagers are Sparks (closed loop, 5% burn) ──
(function bootChallenge(){ let n = 0; const iv = setInterval(function(){ if(++n > 300){ clearInterval(iv); return; } const D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!window.buildRaceChallenge || !H || !H.heightAt || !window.__loadPlayable) return; clearInterval(iv);
  _bootT('race-challenge', function(){ window.__raceChallenge = window.buildRaceChallenge({ THREE, scene, heightAt: H.heightAt, playerPos,
    getRider: function(){ const M = window.__mountRide; if(M && M.isRiding()){ const st = M.state(); return { id: st.id || 'bull', kind: st.flying ? 'fly' : 'ground' }; } if(typeof hover !== 'undefined' && hover && hover.isRiding && hover.isRiding()) return { id: 'board', kind: 'board' }; return { id: 'foot', kind: 'foot' }; },
    spend: function(a, k, i){ return window.ShdSparks ? window.ShdSparks.spend(a, k, i) : false; }, add: function(a, k, i){ if(window.ShdSparks) window.ShdSparks.add(a, k, i); },
    toast: function(m){ if(window.Navi && window.Navi.toast) window.Navi.toast(m); } }); });
}, 1000); })();
// ── TRAVEL (M panel > Travel): jump to the maglev / hoverskate park / Colosseum / Grid centre so every area can be tested quickly ──
window.__travel = {
  maglev: function(){ const T = window.__worldTransitApi; if(!T || !T.stations) return false; let best = null, bd = 1e18; T.stations.forEach(function(s){ const d = Math.hypot(s.x - playerPos.x, s.z - playerPos.z); if(d < bd){ bd = d; best = s; } }); if(!best) return false; if(_interiors && _interiors.isInside && _interiors.isInside()) _interiors.exit(); _safePlayerSpawn({ x: best.x, z: best.z + 14, face: { x: best.x, z: best.z }, kind: 'station' }); return best.name; },
  park: function(){ const P = window.__hoverPark; if(!P) return false; if(_interiors && _interiors.isInside && _interiors.isInside()) _interiors.exit(); playerPos.x = P.entrance.x; playerPos.z = P.entrance.z; return 'Hoverskate Park'; },
  colosseum: function(){ if(!_interiors) return false; try{ if(!_interiors.isInside()){ _interiors.enter('COLOSSEUM'); window._currentInterior = 'COLOSSEUM'; } }catch(e){ return false; } return 'Colosseum'; },
  // Colosseum spots (local metres -> island world units): 'lobby' = in the grand hall, 'arena' = middle of the arena floor
  colospot: function(where){ const I = window.COLOSSEUM_ISLAND; if(!I || !_interiors) return false; try{ if(!_interiors.isInside()){ _interiors.enter('COLOSSEUM'); window._currentInterior = 'COLOSSEUM'; } }catch(e){ return false; }
    const lz = where === 'lobby' ? I.lobbyZ0 + 12 : 0, place = function(){ playerPos.x = I.x; playerPos.z = I.z + lz * I.U; }; place(); setTimeout(place, 1500); setTimeout(place, 3500);   // entering sets its own spawn a moment later - re-place after it
    return where === 'lobby' ? 'Colosseum lobby' : 'Colosseum arena floor'; },
  field: function(name){ const A = window.__colosseumArena; if(!A || !A.setField) return false; try{ A.setField(name); }catch(e){ return false; } return 'Arena floor: ' + name; },
  grid: function(){ if(_interiors && _interiors.isInside && _interiors.isInside()) _interiors.exit(); _safePlayerSpawn({ x: 0, z: 200, face: { x: 0, z: 0 }, kind: 'realm' }); return 'The Grid'; }
};
// ── CHARACTER POP (owner: "the character blends into the terrain"): fresnel rim light on the player's body (threejs-game-skills shader-cookbook recipe) + a soft contact shadow under the feet ──
(function characterPop(){ const rimC = new THREE.Color(0xffd9a0); let shadow = null, lastApply = 0;
  function rim(obj){ obj.traverse(function(o){ if(!(o.isMesh || o.isSkinnedMesh)) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
    ms.forEach(function(m){ if(!m || (m.userData && m.userData.__rim) || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) return; m.userData = m.userData || {}; m.userData.__rim = 1;
      const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
      m.onBeforeCompile = function(sh, r){ if(prev) prev.call(this, sh, r); sh.uniforms.uRimColor = { value: rimC }; sh.uniforms.uRimPower = { value: 2.6 }; sh.uniforms.uRimStrength = { value: 0.55 };
        sh.fragmentShader = 'uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float fres = pow(1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition))), uRimPower);\n totalEmissiveRadiance += uRimColor * fres * uRimStrength;'); };
      m.customProgramCacheKey = function(){ return 'rim|' + (prevKey ? prevKey.call(this) : ''); }; m.needsUpdate = true; }); }); }
  function makeShadow(){ const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(0,0,0,0.65)'); g.addColorStop(0.55, 'rgba(0,0,0,0.32)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv); const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.rotation.x = -Math.PI / 2; m.scale.set(11, 11, 1); m.renderOrder = 2; m.name = 'player-contact-shadow'; scene.add(m); return m; }
  (function loop(){ requestAnimationFrame(loop); try{ const av = (typeof playerAvatar !== 'undefined') ? playerAvatar : null; if(!av) return; const now = performance.now();
    if(now - lastApply > 1500){ lastApply = now; rim(av); }
    if(!shadow) shadow = makeShadow(); shadow.visible = !!av.visible; if(av.visible){ shadow.position.set(av.position.x, av.position.y + 0.25, av.position.z); } }catch(_){} })();
})();
// ── ENTRANCE BEACONS: tall glowing light pillars over the Colosseum door (gold) and every maglev station (cyan) so the entrances can be seen from far away; walk in and press E ──
(function beacons(){ let n = 0; const iv = setInterval(function(){ if(++n > 240){ clearInterval(iv); return; } const C = window.COLOSSEUM_WORLD, T = window.__worldTransitApi, D = window.__w3dDebug, H = D && (D.terrainV4 || D.terrain);
  if(!C || !T || !T.stations || !T.stations.length || !H || !H.heightAt) return; clearInterval(iv);
  const mk = function(x, z, col, tall){ const g = new THREE.Group(); const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 6, tall, 12, 1, true), m); beam.position.y = tall / 2; g.add(beam);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(14, 1.2, 8, 32), new THREE.MeshBasicMaterial({ color: col, fog: false })); ring.rotation.x = Math.PI / 2; ring.position.y = 3; g.add(ring);
    g.position.set(x, H.heightAt(x, z), z); g.name = 'entrance-beacon'; scene.add(g); return g; };
  mk(C.door[0], C.door[1], 0xffcf4a, 700); T.stations.forEach(function(st){ mk(st.x, st.z, 0x27e0ff, 500); });
  let m = 0; const iv2 = setInterval(function(){ if(++m > 240){ clearInterval(iv2); return; } const P = window.__hoverPark; if(!P || !P.entrance) return; clearInterval(iv2); mk(P.entrance.x, P.entrance.z, 0xff3ea5, 600); }, 1000);   // magenta beacon at the Hoverskate park gate
}, 1000); })();
// ── CAMP STATUS HUD: when a mob camp is near, show its name, how many are alive and the respawn timer ──
(function campHud(){ let el = null; setInterval(function(){ const M = window.__mobs; if(!M || (_interiors && _interiors.isInside && _interiors.isInside())){ if(el) el.style.display = 'none'; return; }
  const c = M.nearestCamp(playerPos); if(!el){ el = document.createElement('div'); el.id = 'campHud'; el.style.cssText = 'position:fixed;left:24px;bottom:44px;z-index:21;padding:6px 12px;border-radius:10px;background:linear-gradient(180deg,rgba(12,18,30,.88),rgba(5,8,15,.94));border:1px solid rgba(232,196,92,.34);color:#e9f4ee;font:600 11px "Chakra Petch",Rajdhani,sans-serif;letter-spacing:.08em;pointer-events:none;display:none'; document.body.appendChild(el); }
  if(!c || c.distM > 170){ el.style.display = 'none'; return; } el.style.display = 'block';
  el.innerHTML = '<span style="color:#e8c45c">' + c.name.toUpperCase() + ' CAMP</span> &middot; ' + c.alive + '/' + c.total + ' alive' + (c.respawnIn != null ? ' &middot; <span style="color:#00ff9c">respawn in ' + c.respawnIn + 's</span>' : '') + ' &middot; ' + c.distM + ' m'; }, 500); })();
// STARTER SPARKS (closed-loop, no cash-out): 500 welcome Sparks once, +100 daily check-in, so a new player can buy a mount / enter a race / reach the realms ──
(function starterSparks(){ let n = 0; const iv = setInterval(function(){ if(++n > 120){ clearInterval(iv); return; } const S = window.ShdSparks; if(!S || !S.add) return; clearInterval(iv);
  try{ const now = Date.now(); if(!localStorage.getItem('shd_welcome_v3')){ localStorage.setItem('shd_welcome_v3', String(now)); S.add(10000, 'welcome', 'beta test Sparks'); if(window.Navi && window.Navi.toast) window.Navi.toast('Beta: +10,000 Sparks - press I for mounts, bots, boards, travel'); }
    const last = +localStorage.getItem('shd_checkin_v1') || 0; if(now - last > 20*3600*1000 && localStorage.getItem('shd_welcome_v3') !== String(now)){ localStorage.setItem('shd_checkin_v1', String(now)); S.add(100, 'checkin', 'daily check-in'); if(window.Navi && window.Navi.toast) window.Navi.toast('Daily check-in +100 Sparks'); } else if(!last) localStorage.setItem('shd_checkin_v1', String(now)); }catch(_){}
  try{ const m = /[?&]sparks=(\d+)/.exec(location.search); if(m){ const amt = Math.min(1000000, parseInt(m[1],10)||0); if(amt>0 && localStorage.getItem('shd_sparks_grant') !== m[1]){ localStorage.setItem('shd_sparks_grant', m[1]); S.add(amt, 'grant', 'url grant'); if(window.Navi && window.Navi.toast) window.Navi.toast('Dev grant: +' + amt.toLocaleString() + ' Sparks'); } } }catch(_){}
}, 1000); })();
// ── HOVERSKATE PARK + RACE (docs/MASTER-TASKBOARD.md): park at the PLAZA_SKATE marker (NW race quarter); Navi > Sparks > races starts a heat; R uses your item ──
(function bootRace(){
  let tries = 0; const iv = setInterval(function(){
    if(++tries > 600){ clearInterval(iv); return; }
    const D = window.__w3dDebug, cm = window.__cityV3, T = D && (D.terrainV4 || D.terrain);
    if(!(cm && cm.markers && cm.markers.length && T && T.heightAt && window.WorldHoverPark && window.WorldRaceRun && window.WorldRace && typeof hover !== 'undefined' && hover)) return;
    clearInterval(iv);
    const mk = cm.markers.filter(function(m){ return m.name === 'PLAZA_SKATE'; })[0]; if(!mk || !mk.pos){ console.warn('[race] PLAZA_SKATE marker missing'); return; }
    try {
      const park = window.__hoverPark = window.WorldHoverPark.build({ THREE, scene, anchor: { x: mk.pos.x, z: mk.pos.z }, heightAt: T.heightAt, yaw: Math.atan2(-mk.pos.x, -mk.pos.z), U: V4_U });
      try{ if(hover && hover.moves && park.railsWorld) hover.moves.setRails(park.railsWorld()); }catch(_){}
      if(window.WorldParkDress) window.WorldParkDress.dress({ THREE, GLTFLoader, park, U: V4_U }).then(function(r){ if(!r) return; window.__parkDress = r; if(hover && hover.wallride && r.walls) hover.wallride.setWalls(r.walls); }).catch(function(e){ console.warn('[park-dress]', e && e.message); });   // Blender K25 gate / stands / lamps / rim posts / signs / crown
      if(park.towerLift) addEventListener('keydown', function(e){   // DROP TOWER LIFT (park v2): E on a lift pad = ride to the other stop (height comes from park.heightAt)
        if(e.code !== 'KeyE' || e.repeat) return; const to = park.towerLift(playerPos.x, playerPos.z); if(!to) return;
        e.stopImmediatePropagation(); e.preventDefault(); playerPos.x = to.x; playerPos.z = to.z;
        const say = (window.Navi && window.Navi.toast) ? window.Navi.toast : window.__toast; if(say) say(to.up ? 'Lift ▲ Drop deck: ride the ramp into the bowl' : 'Lift ▼ Ground');
      }, true);   // magnet rails + the plaza ledge are grindable
      if(T.setHeightExtra) T.setHeightExtra(park.heightAt);   // banks / kicker / bowl / deck + apron are now real ground for the player, boards, NPCs
      if(window.WorldHoverParkK40) try{ window.WorldHoverParkK40.attach({ THREE, GLTFLoader, scene, park, T, hover, U: V4_U, anchor: { x: mk.pos.x, z: mk.pos.z } }); }catch(e){ console.warn('[park-k40]', e && e.message); }   /* 2026-10-23 K40 park look + ride surfaces (?park=v2 = old) */
      const run = window.__raceRun = window.WorldRaceRun.create({ THREE, scene, park, hover, sparks: window.ShdSparks, U: V4_U, heightAt: T.heightAt,
        aiMesh: function(a){ if(!window.__raceKart || !window.WorldHoverCars) return null; const T2 = window.WorldHoverCars.TYPES, i = (a.id.charCodeAt(2) || 0), g = window.WorldHoverCars.buildGroup(THREE, T2[(i * 7) % T2.length].id, [0xffffff,0x6fd0ff,0xff7aa8,0xffd36a,0x9affc2,0xc7a6ff,0xff9a5a][i % 7]); g.scale.setScalar(V4_U); return g; },
        onEvent: function(e){
        try{ window.dispatchEvent(new CustomEvent('shaddai:race', { detail: e })); }catch(_){}
        if(e.type === 'finish' && e.id === 'you' && window.__mountRide) setTimeout(function(){ window.__mountRide.setRaceMode(false); }, 7000);
        const N = window.Navi; const say = function(m){ if(N && N.toast) N.toast(m); else if(window.__toast) window.__toast(m); };
        if(e.type === 'go') say('GO!  X drift (hold in a turn, release = boost) · R item · T reset'); else if(e.type === 'crate') say('Item: ' + e.item + '  (R to use)'); else if(e.type === 'pad') say('TURBO');
        else if(e.type === 'hit' && e.id === 'you') say(e.blocked ? 'Ward blocked it' : ('Hit -' + e.dmg + ' HP ' + (e.why || ''))); else if(e.type === 'warp' && e.id === 'you'){ const _mw = window.__mountRide; if(e.x != null && _mw && _mw.isRiding && _mw.isRiding() && _mw.placeAt) _mw.placeAt(e.x, e.z, e.yaw != null ? e.yaw : 0, true); else if(e.x != null){ playerPos.x = e.x; playerPos.z = e.z; } say('Warp!'); } else if(e.type === 'respawn' && e.id === 'you'){ playerPos.x = e.x; playerPos.z = e.z; try{ const hs = hover && hover.state && hover.state(); if(hs && e.yaw != null){ hs.x = e.x; hs.z = e.z; hs.psi = e.yaw; hs.v = 0; } if(e.yaw != null) _avatarYaw = e.yaw; const _mr = window.__mountRide; if(window.__raceKart && _mr && _mr.isRiding && _mr.isRiding() && _mr.placeAt) _mr.placeAt(e.x, e.z, e.yaw != null ? e.yaw : 0); }catch(_){} say(e.why === 'out of bounds' ? 'Out of bounds - back on the course (+' + (e.penaltyS||3) + 's)' : e.why === 'reset' ? 'Reset to the course (+' + (e.penaltyS||3) + 's)' : 'Respawn at the last checkpoint'); }
        else if(e.type === 'drift'){ say(['','BLUE','ORANGE','PURPLE'][e.level] + ' sparks - release for a boost'); } else if(e.type === 'driftboost'){ say('MINI-TURBO x' + e.mul); } else if(e.type === 'rocket'){ say('ROCKET START!'); } else if(e.type === 'slipstream'){ if(e.on) say('Slipstream - draft!'); } else if(e.type === 'lap'){ say('Lap ' + e.lap + ' done  ' + e.timeS + 's  (best ' + e.bestS + 's)'); } else if(e.type === 'seeker'){ say('Seeker Missile launched'); }
        else if(e.type === 'warn'){ say(e.kind === 'incoming' ? 'INCOMING SEEKER - use your Ward!' : e.kind === 'earlystart' ? 'Too early - no rocket start' : e.kind === 'wrongway' ? 'WRONG WAY - turn around' : e.kind === 'oob' ? 'OUT OF BOUNDS - return to the course (' + e.left + 's)' : 'Off the course'); }
        else if(e.type === 'finish') say('FINISH  P' + e.place + '/' + e.of + '  ' + e.timeS + 's  +' + e.prize + ' Sparks' + (e.pb && e.pb.newTotal ? '  NEW BEST!' : (e.pb && e.pb.newLap ? '  best lap!' : '')));
      } });
      // Navi pins: the 7 rooms + the gate
      if(window.Navi && window.Navi.registerPin){ park.rooms.forEach(function(r){ window.Navi.registerPin({ id: 'park-' + r.id, t: 'Hoverskate · ' + r.name, kind: 'Hoverskate', x: r.x, z: r.z, when: r.tag }); }); window.Navi.registerPin({ id: 'park-gate', t: 'Hoverskate Park (SHADDAI gate)', kind: 'Hoverskate', x: park.entrance.x, z: park.entrance.z }); }
      window.NaviHooks = window.NaviHooks || {};
      // NAVI -> BACKEND (2026-10-16, backend/navi-routes.js): name, event signup and class enrolment are stored server-side (the Navi UI still updates at once).
      (function(){ const H = window.NaviHooks, base = (window.SHADDAI_API_BASE || '').replace(/\/$/, '');
        const post = function(path, body){ const h = { 'content-type': 'application/json' }; try{ const tk = localStorage.getItem('shd_token'); if(tk) h.Authorization = 'Bearer ' + tk; }catch(_){}
          return fetch(base + '/api/navi/' + path, { method: 'POST', headers: h, body: JSON.stringify(body) }).then(function(r){ return r.json(); })
            .then(function(j){ if(!j.ok && window.Navi && window.Navi.toast) window.Navi.toast(j.error === 'sign in first' ? 'Sign in to save this to your account' : 'Navi: ' + (j.error || 'not saved')); return j; })
            .catch(function(){ if(window.Navi && window.Navi.toast) window.Navi.toast('Navi is offline - saved on this device only'); }); };
        if(!H.onName) H.onName = function(n){ post('name', { name: n }); };
        if(!H.onSparksSignup) H.onSparksSignup = function(id){ post('signup', { eventId: id }); };
        if(!H.onEnrollBot) H.onEnrollBot = function(cls, bot){ post('enroll', { classId: cls, botId: bot == null ? null : String(bot) }); }; })();
      if(window.WorldNaviChat && !/[?&]chat=0/.test(location.search)) window.WorldNaviChat.start({ getPlayer: function(){ return playerPos; } });
      if(window.WorldRaceSelect) window.WorldRaceSelect.init({ THREE });
      window.NaviHooks.onRaceEnter = function(cid, ranked){
        if(window.WorldRaceSelect){ window.WorldRaceSelect.open({ cid: cid, ranked: !!ranked, prepaid: true }); return; }   // Navi already charged the entry: pick your ride, then GO
        // No-select fallback (lane 14R5): start through the host path so lazy city builds, deck raising,
        // failure cleanup and exactly-once outcome reporting apply as for every other caller. The old
        // direct run.start teleported the player and raced deckless on unbuilt city circuits, never set
        // __raceActive (no EXIT RACE button; the deck keeper could reclaim the player mid-race), left the
        // grand-course deck hidden, and ignored start failure. vehicle:'board' preserves this fallback's
        // hoverboard ride (the host default would rent a kart; 'kart-<type>' = car, anything else = board).
        if(typeof window.__raceStart !== 'function'){ if(window.Navi && window.Navi.toast) window.Navi.toast('Race runtime still loading - try again in a moment'); return; }
        let failReason = null;
        const okStart = window.__raceStart(cid, { ranked: !!ranked, ais: 5, vehicle: 'board', onResult: function(ok, reason){ if(!ok) failReason = reason; } });
        // Synchronous start-failed is the one outcome the host leaves to the caller to message (lazy and
        // builder-unavailable failures already toast host-side); surface it here instead of failing silent.
        if(!okStart && failReason !== 'builder-unavailable' && window.Navi && window.Navi.toast) window.Navi.toast('Could not start the race');
      };
      // RACE START with a chosen ride (world-race-select.js): kart-<type> = a rented hover car, anything else = hoverboard
      // EXIT RACE / MODE (2026-10-11, owner: "I can't exit the race mode without restarting"): stops the run, drops the kart or board, puts you on foot where you are.
      window.__raceExit = function(){ try{ try{ run.stop(); }catch(_){}
        window.__freeRide = null; window.__raceKart = false; run.shipId = null; try{ run.setVehicle(null); }catch(_){}
        const M = window.__mountRide; if(M){ try{ M.setRaceMode(false); }catch(_){} try{ if(M.isRiding()) M.dismount(true); }catch(_){} try{ M.stow(); }catch(_){} }
        try{ if(hover.isRiding()) hover.dismount(); if(hover.hide) hover.hide(); }catch(_){}
        window.__raceActive = false; const b = document.getElementById('raceExitBtn'); if(b) b.remove();
        if(window.Navi && window.Navi.toast) window.Navi.toast('Left the race - you are on foot'); return true; }catch(e){ console.warn('[race-exit]', e && e.message); return false; } };
      (function raceExitBtn(){ setInterval(function(){ const on = !!window.__raceActive, b = document.getElementById('raceExitBtn');
        if(on && !b){ const e = document.createElement('button'); e.id = 'raceExitBtn'; e.textContent = 'EXIT RACE  [Backspace]';
          e.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:9800;padding:8px 18px;border-radius:10px;border:1px solid #ff5f5f;background:rgba(40,8,8,.88);color:#ffb0b0;font:900 12px Orbitron,sans-serif;letter-spacing:.15em;cursor:pointer';
          e.addEventListener('click', function(){ window.__raceExit(); }); document.body.appendChild(e); }
        else if(!on && b) b.remove(); }, 500);
        addEventListener('keydown', function(e){ if(e.code === 'Backspace' && window.__raceActive && !/input|textarea/i.test((document.activeElement||{}).tagName||'')){ e.preventDefault(); window.__raceExit(); } }, true); })();
      // START FAILURE PROPAGATION (lane 14R3, 2026-11-29): a start attempt reports its outcome exactly once —
      // synchronously via the return value when it can, otherwise via o.onResult(ok, reason) plus a
      // 'shaddai:race-start' CustomEvent when the lazy build settles. A failed start leaves no race state
      // behind (flags cleared, run stopped, decks restored, board-path teleport undone) so the player can
      // retry. Fee/refund handling stays with the caller (world-race-select / lane 03R10 packet); nothing
      // here moves Sparks.
      const _raceStartFail = function(prevPos, moved){ window.__raceActive = false; window.__raceKart = false; window.__freeRide = null; run.shipId = null; try{ run.stop(); }catch(_){} try{ run.setVehicle(null); }catch(_){}
        const M = window.__mountRide; if(M){ try{ M.setRaceMode(false); }catch(_){} try{ if(M.isRiding()) M.dismount(true); }catch(_){} try{ M.stow(); }catch(_){} }
        try{ if(hover.isRiding()) hover.dismount(); if(hover.hide) hover.hide(); }catch(_){}
        if(moved && prevPos){ playerPos.x = prevPos.x; playerPos.z = prevPos.z; }
        if(window.__raceDeck) window.__raceDeck(null); if(window.__wireEdges) window.__wireEdges(); };
      const _raceStartDone = function(cid, o, ok, reason){ try{ window.dispatchEvent(new CustomEvent('shaddai:race-start', { detail: { cid: cid, ok: !!ok, reason: reason || null } })); }catch(_){}
        if(o && typeof o.onResult === 'function'){ try{ o.onResult(!!ok, reason || null); }catch(_){} } return !!ok; };
      window.__raceStart = function(cid, o){ o = o || {}; if(!o.vehicle && !o.free && window.WorldHoverCars && window.WorldHoverCars.TYPES && window.WorldHoverCars.TYPES[0]) o.vehicle = 'kart-' + window.WorldHoverCars.TYPES[0].id;   /* track races: always in a car */ const prevPos = { x: playerPos.x, z: playerPos.z }; let moved = false; try{ const M = window.__mountRide, sp = run.startPose(cid); window.__raceKart = !!(o.vehicle && /^kart-/.test(o.vehicle)); window.__raceActive = true;
        if(window.__raceKart){ if(!M){ _raceStartFail(prevPos, moved); return false; } if(hover.isRiding()) hover.dismount(); if(hover.hide) hover.hide(); if(!M.rentRace(o.vehicle, sp.x, sp.z, sp.yaw || 0)){ _raceStartFail(prevPos, moved); return false; } run.setVehicle(M.raceAdapter); run.shipId = String(o.vehicle).replace(/^kart-/, ''); }
        else { run.shipId = null; if(M){ if(M.isRiding()) M.dismount(); M.setRaceMode(false); } run.setVehicle(null); playerPos.x = sp.x; playerPos.z = sp.z; moved = true; if(!hover.isRiding() && typeof playerAvatar !== 'undefined') hover.toggle(playerAvatar, { yaw: sp.yaw || 0 }); if(o.style && hover.setStyle) hover.setStyle(o.style);
          setTimeout(function(){ try{ if(window.__raceActive && !window.__raceKart && !hover.isRiding()) hover.mount(playerAvatar, { yaw: sp.yaw || 0 }); }catch(_){} }, 500); }
        if(o.free){ window.__freeRide = { cid: cid, t: 0, fallT: 0 }; window.__wireEdges(); if(window.Navi && window.Navi.toast) window.Navi.toast('Free ride: the whole track is yours. Open I > Races any time to start a race.'); return true; }   // no race state: just placed on the start line, mounted
        window.__freeRide = null; window.__wireEdges();
        if(!run.start(cid, { ranked: !!o.ranked, ais: o.ais == null ? 5 : o.ais, level: o.level })){ _raceStartFail(prevPos, moved); return false; }
        try{ if(window.__prize){ window.__prize.dispose(); window.__prize = null; run.onCrate = null; }   // PRIZE BOXES on city circuits (park circuits draw their own crates)
          const cr = run.crates ? run.crates() : []; if(cr.length && cr[0].track && window.WorldRacePrizeBox){ window.__prize = window.WorldRacePrizeBox.create({ THREE, scene, U: V4_U, crates: cr }); run.onCrate = function(i, v){ if(window.__prize){ window.__prize.setVisible(i, v); if(!v) window.__prize.pop(i); } }; } }catch(pe){ console.warn('[race] prize boxes off:', pe && pe.message); }
        return true; }catch(err){ console.warn('[race] start failed', err && err.message); _raceStartFail(prevPos, moved); return false; } };
      // LAZY CITY CIRCUITS (2026-10-11): the Meridian circuits are built the first time you start one (about 3-5 s: the building-height raster), so the default world pays nothing at boot.
      // FULL COURSE BRIDGE (owner 2026-10-16: "a bridge that appears when you select full course"): selecting it raises the full-course deck (both bridges + the
      // Meridian run) out of the ground over 3 s and hides the plain Meridian-8 deck it overlaps; any other race / exit lowers it again.
      window.__raceDeck = function(cid){ try{ const T = window.__raceTracks || {}, G = T['grand-course'], M8 = T['meridian-8'], DG = T['dragon-gate'], on = cid === 'grand-course';
        const kitOf = function(t){ return t && t.kit && t.kit.group; };
        if(M8){ M8.group.visible = !on; const k = kitOf(M8); if(k) k.visible = !on; }
        if(DG){ DG.group.visible = !on; const k = kitOf(DG); if(k) k.visible = !on; }   // the full course runs a Dragon Gate lap on its own deck (same line): one deck at a time
        if(G){ const k = kitOf(G); if(k) k.visible = on;
          if(on && !G.group.visible){ G.group.visible = true; G.group.position.y = -60 * V4_U; const t0 = performance.now();
            if(window.Navi && window.Navi.toast) window.Navi.toast('Full Course: the HQ bridges are rising');
            (function rise(){ const k2 = Math.min(1, (performance.now() - t0) / 3000); G.group.position.y = -60 * V4_U * Math.pow(1 - k2, 3); if(k2 < 1) requestAnimationFrame(rise); })(); }
          else if(!on){ G.group.visible = false; G.group.position.y = 0; } }
        if(window.__wireEdges) window.__wireEdges(); }catch(e){ console.warn('[race-deck]', e && e.message); } };
      { const _rs = window.__raceStart; window.__raceStart = function(cid, o){ window.__raceDeck(cid); return _rs(cid, o); }; }
      { const _rx = window.__raceExit; window.__raceExit = function(){ window.__raceDeck(null); return _rx(); }; }
      window.__raceStartNow = window.__raceStart;
      window.__ensureRaceTracks = function(list){ return new Promise(function(res){ try{ const T = window.__raceTracks || (window.__raceTracks = {}), B = window.__raceBuild; if(!B) return res(false);
        let base = []; list.forEach(function(c){ const b = c.replace(/-lobe-[ns]$/, ''); if(base.indexOf(b) < 0) base.push(b); });
        if(base.indexOf('meridian-8b') >= 0 && base.indexOf('meridian-8') < 0 && !T['meridian-8']) base.unshift('meridian-8');
        const alias = function(){ ['meridian-8', 'meridian-8b'].forEach(function(p){ if(T[p]) ['-lobe-n', '-lobe-s'].forEach(function(sx){ T[p + sx] = T[p]; }); }); };
        const ready = function(){ alias(); return list.every(function(c){ return !!T[c]; }); };   // buildCircuit swallows build errors, so readiness is proven by the track existing, never assumed
        const todo = base.filter(function(c){ return !T[c] && /^(quarter-loop|grid-ring|meridian-(8|tri)|grand-course)/.test(c); }); if(!todo.length) return res(ready());
        const pre = window.__cityHeights ? Promise.resolve(window.__cityHeights) : B.loadCH();
        pre.then(function(CHx){ window.__cityHeights = CHx; todo.forEach(function(c){ if(!T[c]) B.build(c, CHx); });
          const D = window.__w3dDebug; if(D) D.raceTracks = T; res(ready()); }).catch(function(){ res(false); }); }catch(e){ res(false); } }); };
      window.__raceStartPending = window.__raceStartPending || {};
      window.__raceStart = function(cid, o){ o = o || {};
        if(/^(quarter-loop|grid-ring|meridian-(8|tri)|grand-course)/.test(cid) && !(window.__raceTracks && window.__raceTracks[cid])){
          if(!window.__raceBuild){ if(window.Navi && window.Navi.toast) window.Navi.toast('Race track builder still loading - try again in a moment'); return _raceStartDone(cid, o, false, 'builder-unavailable'); }
          const pend = window.__raceStartPending[cid]; if(pend){ pend.push(o); return true; }   // one build + one start per circuit; every caller still gets its outcome
          window.__raceStartPending[cid] = [o];
          if(window.Navi && window.Navi.toast) window.Navi.toast('Building the track...');
          window.__ensureRaceTracks([cid]).then(function(ok){ const waiters = window.__raceStartPending[cid] || []; delete window.__raceStartPending[cid];
            if(!ok){ if(window.Navi && window.Navi.toast) window.Navi.toast('Track failed to build'); waiters.forEach(function(w){ _raceStartDone(cid, w, false, 'build-failed'); }); return; }
            const started = window.__raceStartNow(cid, o);
            if(!started && window.Navi && window.Navi.toast) window.Navi.toast('Could not start the race');
            waiters.forEach(function(w){ _raceStartDone(cid, w, started, started ? null : 'start-failed'); }); });
          return true;
        }
        const started = window.__raceStartNow(cid, o);
        return _raceStartDone(cid, o, started, started ? null : 'start-failed'); };
      addEventListener('keydown', function(e){ if(e.code === 'KeyR' && run.state() && run.state().phase === 'race' && !e.repeat){ run.useItem(); e.stopImmediatePropagation(); } }, true);
      // EDGES: elevated decks have a wall line for karts (race + free ride). Provider picks the deck whose top is nearest the rider's height.
      window.__wireEdges = function(){ try{ const M = window.__mountRide; if(!M || !M.setEdgeProvider) return; const T = window.__raceTracks || {}, uniq = []; Object.keys(T).forEach(function(k){ if(T[k] && uniq.indexOf(T[k]) < 0 && T[k].edgeAt && !(T[k].group && !T[k].group.visible)) uniq.push(T[k]); });
        M.setEdgeProvider(window.__raceKart || window.__freeRide ? function(x, z, y){ let best = null, bd = 1e9; for(let i = 0; i < uniq.length; i++){ const e = uniq[i].edgeAt(x, z); if(!e) continue; const dy = Math.abs(e.y - y); if(dy < 10 * V4_U && dy < bd){ bd = dy; best = e; } } return best; } : null); }catch(_){} };
      // FREE RIDE keeper: the game mode has no penalties or timer, but falling off the deck still puts you back on it (instantly, no +3 s).
      function _freeKeeper(dt){ const F = window.__freeRide, M = window.__mountRide; if(!F || !M || !M.isRiding || !M.isRiding()) return; F.t -= dt; if(F.t > 0) return; F.t = 0.2;
        const T = window.__raceTracks && window.__raceTracks[F.cid]; if(!T || !T.edgeAt) return; const s = M.state(), e = T.edgeAt(s.x, s.z);
        if(e && s.y < e.py - 12 * V4_U){ M.placeAt(e.px, e.pz, e.yaw); if(window.Navi && window.Navi.toast) window.Navi.toast('Back on the track'); } }
      window.__raceTick = function(dt){ park.update(dt); _freeKeeper(dt); if(window.__prize) window.__prize.update(dt); run.setInput({ drift: !!keys['KeyX'], accel: !!(keys['KeyW'] || keys['ArrowUp']) }); run.update(dt); };   // X = drift, W held at GO = rocket start
      console.info('[race] hoverskate park built at PLAZA_SKATE', Math.round(mk.pos.x), Math.round(mk.pos.z));
    } catch(err){ console.warn('[race] boot failed', err && err.message); }
  }, 500);
})();

window.__qualityTierCount = _Q.tiers.length;

// PERF (GLM handoff sec.1): long-frame logger, opt-in via ?perf=1. Logs any frame over 50 ms so
// start-of-game freezes can be traced to the system that ran. Off by default: no console cost.
var _perfOn=/[?&]perf=1\b/.test(location.search), _perfLast=0;
var _NAVI_NOTHROTTLE=/[?&]navithrottle=0\b/.test(location.search), _naviFrame=0;   // world redraw 1-in-4 while Navi is open (see the render call)
// LIGHT POOL step (was an IIFE re-created every frame). FPS S1b: the whole-scene traverse that registers accent lights now runs
// only when the scene changed (child count / geometry count) — plus a 20 s safety rescan — instead of every 4 s; the nearest-N
// pick reuses fixed arrays (no per-tick [score,obj] tuples + sort). Behaviour unchanged: same POOL_N, same scoring, same copy.
function _lightPoolStep(dt){
  const POOL_N = 6, st = window.__lightSweep = window.__lightSweep || { inside: null, t: 0, safe: 0, sig: '', sel: 0, acc: [], pool: null, v: new THREE.Vector3(), reg: new Set(), bs: new Float64Array(POOL_N), bo: new Array(POOL_N), bn: 0 };
  if(!st.pool){ st.pool = []; for(let i = 0; i < POOL_N; i++){ const L = new THREE.PointLight(0xffffff, 0, 60, 2); L.name = 'accent-pool'; scene.add(L); st.pool.push(L); } }
  const inside = !!(_interiors && _interiors.isInside && _interiors.isInside()); st.t -= dt; st.sel -= dt; st.safe -= dt;
  if(st.t <= 0){ st.t = 1;
    const sig = scene.children.length + ':' + renderer.info.memory.geometries;
    if(sig !== st.sig || st.safe <= 0){ st.sig = sig; st.safe = 20;
      scene.traverse(function(o){ if(!o.isPointLight || o.name === 'accent-pool' || o === key || o === gold || o === camFill || st.reg.has(o)) return; st.reg.add(o); st.acc.push(o); o.visible = false; }); } }
  if(inside !== st.inside){ st.inside = inside; st.sel = 0; }
  if(st.sel <= 0){ st.sel = 0.3; const cp = camera.position; st.bn = 0;
    for(let i = 0; i < st.acc.length; i++){ const o = st.acc[i]; if(o.visible) o.visible = false; o.getWorldPosition(st.v); const far = Math.abs(st.v.x) > 5500 || Math.abs(st.v.z) > 5500;
      if(inside ? !far : far) continue; const dx = st.v.x - cp.x, dy = st.v.y - cp.y, dz = st.v.z - cp.z, d = Math.sqrt(dx*dx + dy*dy + dz*dz), rng = (o.distance || 60), sc = d - rng * 0.8;
      if(!(d < rng * 2.2 && o.intensity > 0.001)) continue;
      // insertion into the fixed best-N list (ascending score)
      let j; if(st.bn < POOL_N) j = st.bn++; else { if(sc >= st.bs[POOL_N - 1]) continue; j = POOL_N - 1; }
      while(j > 0 && st.bs[j-1] > sc){ st.bs[j] = st.bs[j-1]; st.bo[j] = st.bo[j-1]; j--; }
      st.bs[j] = sc; st.bo[j] = o; } }
  for(let i = 0; i < POOL_N; i++){ const L = st.pool[i], o = i < st.bn ? st.bo[i] : null;
    if(o){ o.getWorldPosition(L.position); L.color.copy(o.color); L.intensity = o.intensity; L.distance = o.distance; L.decay = o.decay; } else L.intensity = 0; }
}
function animate(){
  requestAnimationFrame(animate);
  if(window.__glLost) return;   // GL RECOVERY: never render into a lost context (clock delta is capped at 0.05, so resume has no time jump); restored handler re-applies the capped tier
  if(_perfOn){ var _pn=performance.now(); if(_perfLast && _pn-_perfLast>50) console.warn('[perf] long frame '+Math.round(_pn-_perfLast)+' ms at '+Math.round(_pn)+' ms'); _perfLast=_pn; }
  // INTRO PERF: while the intro overlay is still up (before ENTER), do NOT run the heavy 3D
  // updates + render — the intro covers the canvas, so rendering the whole world behind it was
  // wasting the frame budget and making the intro laggy/janky. Resume once ENTER adds '.gone'.
  // INTRO gate: once the intro is gone, stop touching the DOM every frame (cache + flag).
  if(!_introGone){
    if(!_introEl) _introEl=document.getElementById('intro');
    if(_introEl && _introEl.style.display!=='none' && !_introEl.classList.contains('gone')){
      // Not fully entered yet. If ENTER was pressed (warp running), do a couple of quiet warm-up
      // renders behind the warp so the GPU uploads/shader-compiles NOW — avoids the reveal hitch.
      // Skip the heavy per-frame world updates; a bare composer.render primes the pipeline cheaply.
      if(_introWarming && !window.__glLost){ try{ composer.render(); }catch(_){ try{ renderer.render(scene,camera); }catch(__){} } }
      return;
    }
    _introGone = true;   // never check again
    _ldBegin('first-frame'); requestAnimationFrame(function(){ _ldEnd('first-frame'); if(window.__loadPlayableAt == null) window.__loadPlayableAt = performance.now(); });
  }
  _animFrame++;
  const _pt0 = _perfOn ? performance.now() : 0;   // ?perf=1: CPU split (sim vs render submit)
  const _rawDt=Math.min(0.05, clock.getDelta());   // always read the clock so a thaw never jumps
  const dt=(window.__devkit && window.__devkit.frozen) ? 0 : _rawDt;   // devkit F8: freeze the sim, keep rendering
  // PERF LIGHT POOL: three shades every lit pixel against EVERY visible light (was 38-40, mostly small accent lights scattered over the
  // city core, the volcano, interiors and the far room island). All accent PointLights are now registered here, hidden, and a FIXED pool
  // of POOL_N real lights follows the nearest ones (position/colour/intensity/range copied from the originals every frame, so their own
  // animation code keeps working). The light COUNT never changes after setup, so no shader recompiles mid-play.
  _lightPoolStep(dt);
  if((window.__staticMergeN || 0) < (/[?&]merge3=1/.test(location.search) ? 3 : 1) && window.__loadPlayable){   // draw-call cut: merge tiny unnamed static meshes; pass 1 at +8s, later passes catch streaming additions
    if(window.__mergeArm == null) window.__mergeArm = performance.now();
    else if(performance.now() - window.__mergeArm > (window.__staticMergeN === 1 ? 8000 : window.__staticMergeN === 2 ? 40000 : 100000)) _bootT('static-merge', _staticMerge);
  }
  if(window.__loadPlayable && !/[?&]freezestatic=0/.test(location.search)){   // C-4: generalized static-matrix freeze, armed like the merge pass (+8 s / +40 s / +100 s after playable); passes are traverse-only (no geometry work), so all 3 run by default — later passes catch streamed-in placeables
    if(window.__freezeArm == null) window.__freezeArm = performance.now();
    else if((window.__freezeStaticN || 0) < 3 && performance.now() - window.__freezeArm > [8000, 40000, 100000][window.__freezeStaticN || 0]) _bootT('static-freeze', _freezeStaticPass);
  }
  _updateGovernor(dt);   // FPS governor: auto-adjusts pixelRatio/bloom/cullR every frame (cheap EMA)
  if(_DYNRES_ON) _DynRes.sample(dt * 1000);   // WAVE3 JOB 4: adaptive resolution inside the tier (?dynres=0 = never called, original path)
  // SKY-DIVE SPAWN: drives portal markers + the sky/descent camera. While animating it OWNS the camera.
  if(worldSpawn) worldSpawn.update(dt, clock.elapsedTime);
  if(_elevators) _elevators.update(dt, clock.elapsedTime);   // moving platforms carry the player + set elevator groundY
  if(window.WorldPVS) window.WorldPVS.update(camera);   // C-6 PVS-lite: hides raster-proven-invisible low cells (500 ms / 10 m gates inside; fails open)
  if(_elevators){
    if(_elevators.isRiding()){ _liftPrompt.style.display='block'; _liftPrompt.textContent='◘ RIDING — walk off the pad to step off'; }
    else if(_elevators.nearestInfo){ const _ni=_elevators.nearestInfo(playerPos.x, playerPos.z);
      if(_ni && _ni.label){ _liftPrompt.style.display='block'; _liftPrompt.textContent='▸ Press R to ride  ·  '+_ni.label; } else _liftPrompt.style.display='none';
    } else _liftPrompt.style.display='none';
  }
  const _spawnBusy = !!(worldSpawn && worldSpawn.isAnimating());
  window.__spawnBusy = _spawnBusy;   // read by the ?room=colosseum deep link (never enter a room mid-sky-dive)
  if(_spawnBusy) window.__spawnEverBusy = true;   // one-shot latch: true once the sky-dive has actually run (?goto= readiness gate — see below)
  // MAGLEV (world-transit.js): trains move BEFORE the player so a rider walking the aisle never lags the car a frame
  if(window.__worldTransitApi && !_spawnBusy) window.__worldTransitApi.update(clock.elapsedTime, dt);
  const _onTrain = _onTrainNow();
  if(_onTrain && _look.init){ const _tyd = window.__worldTransitApi.aboardYawDelta(); _look.yaw += _tyd; _look.tYaw += _tyd; }   // the view turns with the train
  if(_onTrain !== _trainWasOn){ if(_onTrain){ _trainPrevTP = thirdPerson; thirdPerson = false; } else if(_trainPrevTP !== null){ thirdPerson = _trainPrevTP; _trainPrevTP = null; } _trainWasOn = _onTrain; }   // cabin = 1st person (V still toggles)
  if(!_spawnBusy) _applyLook(dt);   // damped mouse-look → drives camera orientation before movement reads it
  // movement (manual, relative to camera yaw)
  camera.getWorldDirection(fwd); fwd.y=0; fwd.normalize();
  right.crossVectors(fwd, camera.up).normalize();
  const _uiOpen = (_dialogue&&_dialogue.isOpen()) || (_radio&&_radio.isOpen&&_radio.isOpen());
  if(window.__dragonRide){   // DRAGON RIDING: the ride owns playerPos while mounted (and animates the call-in glide)
    const _rl = (controls.isLocked || _touchCtrl.on) && !_uiOpen, _ri = window.__dragonRideIn || (window.__dragonRideIn = {});
    _ri.fwd = _rl && !!(keys['KeyW']||keys['ArrowUp']); _ri.back = _rl && !!(keys['KeyS']||keys['ArrowDown']);
    _ri.left = _rl && !!(keys['KeyA']||keys['ArrowLeft']); _ri.right = _rl && !!(keys['KeyD']||keys['ArrowRight']);
    _ri.climb = _rl && !!keys['Space']; _ri.dive = _rl && !!(keys['ShiftLeft']||keys['ShiftRight']);
    window.__dragonRide.update(dt, _ri);
  }
  if(window.__mountRide){ playerPos.__yaw = Math.atan2(fwd.x, fwd.z); const _mi = window.__mountIn || (window.__mountIn = {}), _mu = _uiOpen; _mi.fwd = !_mu && !!(keys['KeyW']||keys['ArrowUp']); _mi.back = !_mu && !!(keys['KeyS']||keys['ArrowDown']); _mi.left = !_mu && !!(keys['KeyA']||keys['ArrowLeft']); _mi.right = !_mu && !!(keys['KeyD']||keys['ArrowRight']); _mi.climb = !_mu && !!keys['Space']; _mi.dive = !_mu && !!(keys['ShiftLeft']||keys['ShiftRight']); window.__mountRide.update(dt, _mi); }
  if(window.__realmZones){ try{ window.__realmZones.update(dt); }catch(e){ console.warn('[realm-zones] disabled after error', e && e.message); window.__realmZones = null; } }
  if(window.__footprints){ try{ window.__footprints.update(dt); }catch(e){ console.warn('[footprints] disabled after error', e && e.message); window.__footprints = null; } }
  if(window.__hazards){ try{ window.__hazards.update(dt); }catch(e){ console.warn('[hazards] disabled after error', e && e.message); try{ window.__hazards.dispose(); }catch(_){} window.__hazards = null; } }
  if(window.__grass){ try{ window.__grass.update(dt); if((_animFrame & 127) === 0){ const q = String(window.__quality || 'MEDIUM').toUpperCase(); window.__grass.setQuality(q === 'ULTRA' ? 'HIGH' : q); } }catch(e){ console.warn('[grass] disabled after error', e && e.message); try{ window.__grass.dispose(); }catch(_){} window.__grass = null; } }
  if(window.__skyExtras){ try{ window.__skyExtras.update(dt); }catch(e){ console.warn('[skyextras] disabled after error', e && e.message); try{ window.__skyExtras.dispose(); }catch(_){} window.__skyExtras = null; } }
  if(window.__campfire){ try{ window.__campfire.update(dt); }catch(e){ console.warn('[campfire] disabled after error', e && e.message); try{ window.__campfire.dispose(); }catch(_){} window.__campfire = null; } }
  if(window.__nightCamp){ try{ window.__nightCamp.update(dt); }catch(_){ window.__nightCamp = null; } }
  if(window.__subBiomes){ try{ window.__subBiomes.update(dt, playerPos); }catch(_){ window.__subBiomes = null; } }
  if(window.__skyDock){ try{ window.__skyDock.update(dt); }catch(e){ console.warn('[skydock] disabled after error', e && e.message); try{ window.__skyDock.dispose(); }catch(_){} window.__skyDock = null; } }
  if(window.__hitfx){ try{ window.__hitfx.update(dt); }catch(_){} }
  if(window.WorldGadgets){ try{ window.WorldGadgets.tick(dt); }catch(_){} }
  if(window.__playBall){ try{ window.__playBall.update(dt); }catch(e){ console.warn('[play-ball] disabled after error', e && e.message); try{ window.__playBall.dispose(); }catch(_){} window.__playBall = null; } }
  if(window.__gearWear){ try{ window.__gearWear.update(dt); }catch(e){ console.warn('[gear-wear] disabled after error', e && e.message); try{ window.__gearWear.dispose(); }catch(_){} window.__gearWear = null; } }
  if(window.__wearables){ try{ window.__wearables.update(dt); }catch(e){ console.warn('[wearables] disabled after error', e && e.message); try{ window.__wearables.dispose(); }catch(_){} window.__wearables = null; } }
  if(window.__survGear){ try{ window.__survGear.update(dt); }catch(e){ console.warn('[survival-gear] disabled after error', e && e.message); try{ window.__survGear.dispose(); }catch(_){} window.__survGear = null; } }
  if(window.__gearVis){ try{ window.__gearVis.update(dt); }catch(e){ console.warn('[gear] disabled after error', e && e.message); try{ window.__gearVis.dispose(); }catch(_){} window.__gearVis = null; } }
  if(window.__farm3d){ try{ window.__farm3d.update(dt); }catch(e){ console.warn('[farm3d] disabled after error', e && e.message); try{ window.__farm3d.dispose(); }catch(_){} window.__farm3d = null; } }
  if(window.__traffic && !(_interiors && _interiors.isInside())){ try{ window.__traffic.update(dt); }catch(e){ console.warn('[traffic] disabled after error', e && e.message); window.__traffic = null; } }
  if(window.__facade && !(_interiors && _interiors.isInside())){ try{ window.__facade.update(dt); }catch(e){ console.warn('[facade] disabled after error', e && e.message); window.__facade = null; } }
  if(window.__mobs){ try{ window.__mobs.update(dt); }catch(e){ console.warn('[mobs] disabled after error', e && e.message); window.__mobs = null; } }   // wilderness mobs
  if(window.__dragonFish){ try{ window.__dragonFish.update(dt); }catch(e){ console.warn('[dragonfish] disabled after error', e && e.message); window.__dragonFish = null; } }   // deep-water dragon-fish
  if(window.__castleDeep){ try{ window.__castleDeep.update(dt); }catch(e){ console.warn('[castle-deep] disabled after error', e && e.message); window.__castleDeep = null; } }   // castle serpent boss
  if(window.__lock){ window.__lock.update(dt);   // combat lock-on: look yaw eases onto the locked target via the module's tested yawAssist (damp k=4; lane05 dedupe of the inline copy)
    if(_look && _look.init){ const _aa = window.__lock.aimAssist ? window.__lock.aimAssist(_look.yaw + Math.PI, _look.pitch, Math.min(dt, 0.05)) : null; const _af = ((_hoverCombat && window.WorldHoverCombat) ? window.WorldHoverCombat.aimFactorFor(_hoverCombatCtx()) : 1) * ((_swimCombat && window.WorldSwimCombat) ? window.WorldSwimCombat.aimFactorFor(_swimCombatCtx()) : 1);   // swim combat: lock-on assist in water (presentation only) const _k = (_aa ? _aa.yawDelta : window.__lock.yawAssist(_look.yaw + Math.PI, Math.min(dt, 0.05))) * _af; _look.yaw += _k; _look.tYaw += _k;   // +PI converts host look yaw (dir -sin,-cos) to lock-on yaw (dir sin,cos); the delta is identical in both; hover combat: assist settles faster while riding (presentation only)
      const _kp = (_aa ? _aa.pitchDelta : window.__lock.pitchAssist(_look.pitch, Math.min(dt, 0.05))) * _af; _look.pitch += _kp; _look.tPitch += _kp;   // combat r3: soft aim assist settles yaw+pitch together inside the cone (host Euler.x: + = up, same convention as the module)
      if(_look.pitch > _LOOK_PLIM) _look.pitch = _LOOK_PLIM; if(_look.pitch < -_LOOK_PLIM) _look.pitch = -_LOOK_PLIM; if(_look.tPitch > _LOOK_PLIM) _look.tPitch = _LOOK_PLIM; if(_look.tPitch < -_LOOK_PLIM) _look.tPitch = -_LOOK_PLIM; } }
  // UNDERWATER LOOK (water terrain): camera below the water surface -> a deep-teal tint over the view (the fog is rewritten every frame
  // by the sky and themes, so a full-screen tint is the reliable layer). Above the water it is off.
  if(_v4Water){ const _wy = _v4Water.isWater(camera.position.x, camera.position.z) ? _v4Water.waterHeightAt(camera.position.x, camera.position.z) : null;
    const _under = _wy != null && camera.position.y < _wy;
    if(_under !== window.__uwOn){ window.__uwOn = _under; let _o = document.getElementById('uwOverlay');
      if(!_o){ _o = document.createElement('div'); _o.id = 'uwOverlay'; _o.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;background:linear-gradient(180deg,rgba(24,110,142,0.30),rgba(4,44,78,0.46));mix-blend-mode:multiply;display:none;transition:opacity .4s'; document.body.appendChild(_o); }   // deeper water colour (2026-12-03): bright surface light above, deep teal below
      _o.style.display = _under ? 'block' : 'none'; } }
  if(window.__combatMusic) window.__combatMusic.update(dt);
  if(window.__orphanTicks){ for(var _oi = 0; _oi < window.__orphanTicks.length; _oi++){ try{ window.__orphanTicks[_oi](dt); }catch(e){ console.warn('[orphans] tick failed, dropping it', e && e.message); window.__orphanTicks.splice(_oi, 1); _oi--; } } }   // ORPHANS: per-frame hooks registered by the ?weapons=1 / ?combat=1 / ?fishing=1 boots (one fn per system, dropped on error like the other systems above)
  if(window.__crowd && !(_interiors && _interiors.isInside())){ try{ window.__crowd.update(dt); }catch(e){ console.warn('[crowd] disabled after error', e && e.message); window.__crowd = null; } }   // citizens
  if(window.__skateJam){ try{ window.__skateJam.update(dt); }catch(e){ console.warn('[skatejam] disabled after error', e && e.message); window.__skateJam = null; } }   // skate jam run + hoverboard HUD (speed lines, stamina)
  if(window.__raceChallenge){ try{ window.__raceChallenge.update(dt); }catch(e){ console.warn('[racechallenge] disabled after error', e && e.message); window.__raceChallenge = null; } }   // challenge races: countdown, rivals, checkpoints, payout   // MOUNTS (world-mount-ride.js)
_pctlOn = !!_pctl && !_spawnBusy && !window.__noWalk && !(window.WorldSit && window.WorldSit.isSeated()) && !bikeMode && !(veh.bike && veh.bike.isRiding()) && !(hover && hover.isRiding()) && !veh.mode
          && !(_interiors && _interiors.isInside()) && !(_elevators && _elevators.isRiding()) && !(_rideOn()) && !_onTrain;
_pctlDeckY = (_pctlOn && _elevators && _elevators.groundY) ? _elevators.groundY() : null;
  if((controls.isLocked || _touchCtrl.on) && !_uiOpen){
    const _prevX = playerPos.x, _prevZ = playerPos.z;          // capture pre-move position for collision resolver
    const baseSp = bikeMode?36:(keys['ShiftLeft']||keys['ShiftRight']?26:(_swimming?7*(window.WorldPractice?window.WorldPractice.effects('swim').speedMult:1):11));   // practice: swimming gets a little faster the more you swim (modest, bounded)
    if(_swimming && window.WorldPractice){ window.__swimPracticeAcc=(window.__swimPracticeAcc||0)+Math.hypot(_vel.x,_vel.z)/V4_U*dt; if(window.__swimPracticeAcc>=1){ const _pr=window.WorldPractice.record('swim',Math.floor(window.__swimPracticeAcc)); window.__swimPracticeAcc%=1; if(_pr.notice && window.__hitfx && window.__hitfx.toast) window.__hitfx.toast(_pr.notice); } }
    const _maxSp = veh.speed(baseSp);                          // VEHICLE-HOOK: faster when mounted
    // Build the desired move direction from input, then ease VELOCITY toward it (accel/decel) instead of
    // snapping speed 0↔max every frame — makes walking + start/stop feel smooth, not robotic.
    const _px0 = playerPos.x, _pz0 = playerPos.z;
    const _camYaw = Math.atan2(fwd.x, fwd.z);
    if (veh.bike && (bikeMode || veh.bike.isRiding())) {
      // GRID BIKE V2: throttle/brake/steer physics moves playerPos (world-actions.js BIKE_TUNE)
      const _thr = ((keys['KeyW']||keys['ArrowUp'])?1:0) - ((keys['KeyS']||keys['ArrowDown'])?1:0);
      const _str = ((keys['KeyD']||keys['ArrowRight'])?1:0) - ((keys['KeyA']||keys['ArrowLeft'])?1:0);
      const _bo = veh.bike.step(dt, { riding: bikeMode, throttle: _thr, steer: _str, camYaw: _camYaw, pos: playerPos, vel: _vel });
      _vel.x = _bo.vx; _vel.z = _bo.vz;          // hand the momentum back to walking on dismount
    } else if (_onTrain) {   // MAGLEV: WASD walks the cabin in train-local space (colliders + seats); E sits (world-transit.js)
      const _tv = window.__worldTransitApi.walk(dt, { fwd: !!(keys['KeyW']||keys['ArrowUp']), back: !!(keys['KeyS']||keys['ArrowDown']),
        left: !!(keys['KeyA']||keys['ArrowLeft']), right: !!(keys['KeyD']||keys['ArrowRight']), sprint: !!(keys['ShiftLeft']||keys['ShiftRight']) }, _camYaw);
      _vel.x = _tv.x; _vel.z = _tv.z;
    } else if (window.WorldSit && window.WorldSit.isSeated()) {
      _vel.x = 0; _vel.z = 0;                       // seated: WorldSit pins position + facing
    } else if (_rideOn()) {
      _vel.x = 0; _vel.z = 0;                       // position already written by the ride
    } else if (hover && hover.isRiding()) {
      hover.step(dt, { fwd: !!(keys['KeyW']||keys['ArrowUp']), back: !!(keys['KeyS']||keys['ArrowDown']),
        left: !!(keys['KeyA']||keys['ArrowLeft']), right: !!(keys['KeyD']||keys['ArrowRight']),
        boost: !!(keys['ShiftLeft']||keys['ShiftRight']), jump: !!keys['Space'], rollL: !!keys['KeyZ'], rollR: !!keys['KeyC'], manual: !!(keys['KeyG'] && !(keys['ShiftLeft'] || keys['ShiftRight'])), manualNose: !!(keys['KeyG'] && (keys['ShiftLeft'] || keys['ShiftRight'])), grabKind: keys['KeyQ'] ? 'melon' : keys['KeyE'] ? 'nose' : keys['KeyR'] ? 'tail' : keys['KeyF'] ? 'stale' : 'indy' }, _camYaw);   // Z/C = barrel roll (in air)
      const _hv = hover.velocity(); _vel.x = _hv.x; _vel.z = _hv.z;
      if(_hoverCombat && hover.setCombatPose) hover.setCombatPose(_hoverCombat.step(dt, _hoverCombatCtx()));   // hover combat pose -> rider solve (feet stay planted)
    } else if (_pctlOn) {
      { const _cp = _pctl.getPos();
        if (!_pctlWasOn) _pctl.setPos(playerPos.x, undefined, playerPos.z);
        else if (Math.abs(playerPos.x-_cp.x) + Math.abs(playerPos.z-_cp.z) > 1e-3) _pctl.setPos(playerPos.x, playerPos.y, playerPos.z); }
      _pctl.setFacing(_avatarYaw);
      _pctlOut = _pctl.step(dt, Object.assign({
        fwd: !!(keys['KeyW']||keys['ArrowUp']), back: !!(keys['KeyS']||keys['ArrowDown']),
        left: !!(keys['KeyA']||keys['ArrowLeft']), right: !!(keys['KeyD']||keys['ArrowRight']),
        sprint: !!(keys['ShiftLeft']||keys['ShiftRight']), jump: !!keys['Space'],
        roll: !!keys['KeyC'], crouch: !!keys['KeyZ'] || !!window.__forceCrouch, walk: _walkToggle },
        (window.WorldGamepad && window.WorldGamepad.analog().mag > 0) ? { x: window.WorldGamepad.analog().x, y: window.WorldGamepad.analog().y } : {}), _camYaw);   // gamepad analog: gentle push walks, full push runs (controller analog path); keyboard untouched when the stick is centred
      playerPos.set(_pctlOut.pos.x, _pctlOut.pos.y, _pctlOut.pos.z);   // host keeps ownership of playerPos (y = feet)
      _vel.x = _pctlOut.vel.x; _vel.z = _pctlOut.vel.z;
      _onPctlEvents(_pctlOut.events);
      /* JETPACK (world-gadgets.js): hold Space in the air (after a 0.3 s grace) -> thrust through the controller's own velocity */
      if(window.WorldGadgets && window.WorldGadgets.jetpackOn()){ try{ const _j = window.WorldGadgets.jet(dt, { airborne: _pctlOut.state === 'airborne', hold: !!keys['Space'], vy: _pctlOut.vel.y / V4_U }); if(_j.burning) _pctl.setVel(_pctlOut.vel.x, _j.vy * V4_U, _pctlOut.vel.z); }catch(_){} }
      if(window.WorldGadgets && window.WorldGadgets.fallStep){ try{ const _f = window.WorldGadgets.fallStep(_pctlOut.vel.y / V4_U, dt, { airborne: _pctlOut.state === 'airborne' }); if(_f.slowed) _pctl.setVel(_pctlOut.vel.x, _f.vy * V4_U, _pctlOut.vel.z); }catch(_){} }   // ZERO-G / GRAVBELT / RAPPEL: sheet movement gear caps hard falls
    } else {
      _moveDir.set(0,0,0);
      if(keys['KeyW']||keys['ArrowUp'])    _moveDir.add(fwd);
      if(keys['KeyS']||keys['ArrowDown'])  _moveDir.sub(fwd);
      if(keys['KeyA']||keys['ArrowLeft'])  _moveDir.sub(right);
      if(keys['KeyD']||keys['ArrowRight']) _moveDir.add(right);
      if(_moveDir.lengthSq() > 1e-6) _moveDir.normalize();
      const _dm = window.__dragons && window.__dragons.statusMods ? window.__dragons.statusMods() : null;   // dragon status: ice/shock slow, thorn root
      _targetVel.copy(_moveDir).multiplyScalar(_dm ? (_dm.rooted ? 0 : _maxSp * _dm.speedMul) : _maxSp);
      const _acc = 1 - Math.exp(-14*dt);                          // ~14/s: responsive but smooth (frame-rate independent)
      _vel.x += (_targetVel.x - _vel.x) * _acc;
      _vel.z += (_targetVel.z - _vel.z) * _acc;
      playerPos.x += _vel.x * dt;
      playerPos.z += _vel.z * dt;
    }
    // CLIMB LIMIT (mountain ring only, R 370-530): slopes steeper than ~40° block the move, so the passes
    // are the real routes between realms. City/realm ground, interiors, lifts and flying craft are untouched.
    { const _r = Math.hypot(playerPos.x, playerPos.z);
      const _MN=(window.WORLD_LAYOUT&&window.WORLD_LAYOUT.mountains)||{r0:380,r1:520};
      if (!_pctlOn && !_onTrain && _r > _MN.r0 - 10 && _r < _MN.r1 + 10 && worldTerrain && worldTerrain.heightAt && !(_interiors && _interiors.isInside()) && !(_elevators && _elevators.isRiding())) {
        const _h0 = worldTerrain.heightAt(_px0, _pz0), _h1 = worldTerrain.heightAt(playerPos.x, playerPos.z);
        const _run = Math.hypot(playerPos.x - _px0, playerPos.z - _pz0), _flying = veh.mode && veh.baseY(_h1) > _h1 + 2;
        if (!_flying && _run > 1e-4 && (_h1 - _h0) / _run > 0.84) { playerPos.x = _px0; playerPos.z = _pz0; _vel.x *= -0.2; _vel.z *= -0.2; }
      } }
    // CASTLE ACCESS (2026-11-28 tunnels/road lane, Israel: "the road is the only way up"): on foot,
    // crossing the Darkrealm platform rim inward is allowed only via the winding road + stair
    // sector (world-realmprops __castleAccess); terrain/platform slopes elsewhere stop at the rim.
    // Applies after both movement paths (player controller + legacy); flying/riding/interiors skip.
    if (window.__castleAccess && !_onTrain && !veh.mode && !bikeMode && !(hover && hover.isRiding()) && !_rideOn() && !(_interiors && _interiors.isInside()) && !(_elevators && _elevators.isRiding())) {
      if (window.__castleAccess.resolve(playerPos, _px0, _pz0) && _pctlOn && _pctl) _pctl.setPos(playerPos.x, playerPos.y, playerPos.z);
    }
    if(window.__colosseumArena && _interiors && _interiors.isInside() && window.__colosseumArena.contains(playerPos.x, playerPos.z)) window.__colosseumArena.resolve(playerPos, _px0, _pz0);   // arena: 1 m
      if(window.__athenaeumCampus && window.__athenaeumCampus.group.visible && window.__athenaeumCampus.contains(playerPos.x, playerPos.z)) window.__athenaeumCampus.resolve(playerPos, _px0, _pz0);   // Academy campus walls step-up rule (walls/podium solid, tiers + ramps walkable)
    veh.flyControl(veh.speed(11), dt);                          // VEHICLE-HOOK: craft up/down (Space/Shift)
    if(bikeMode){ trailPos.push(playerPos.x, veh.bike ? veh.bike.trailY() : 0.35, playerPos.z); if(trailPos.length>240) trailPos.splice(0,3); updateTrail(); }
    // Inside a building interior the player is teleported far off-map (rooms at x≈6000) — skip the
    // world-edge clamp and outdoor building collision so they can walk freely in the room.
    const _skyPass = !!(window.__skyCityPass && playerPos.x > 0 && Math.hypot(playerPos.x, playerPos.z) < 7400 * V4_U);   // SKY GATE (2026-12-16): guardian-granted pass exempts the rim clamp in the sky-cluster sector only
    if(!_skyPass && !(_interiors && _interiors.isInside()) && !(_elevators && _elevators.isRiding()) && !_onTrain){
      const _edge = MAP_V4 ? (((_v4Meta && +_v4Meta.rim_m) || 4800) * V4_U - 6)   // v4: the island rim (beyond = the -420 m cloud-sea drop)
                           : (((window.WORLD_LAYOUT && window.WORLD_LAYOUT.half) || 380) - 6);
      playerPos.x = Math.max(-_edge, Math.min(_edge, playerPos.x));
      playerPos.z = Math.max(-_edge, Math.min(_edge, playerPos.z));
      if(MAP_V4){ const _rr = Math.hypot(playerPos.x, playerPos.z); if(_rr > _edge){ playerPos.x *= _edge/_rr; playerPos.z *= _edge/_rr; } }   // v4 island is round
      // building collision: single source of truth — right-sized solid walls WITH a door gap.
      // Use world-collision.js as the single source of truth (fully-solid, shape-aware colliders
      // built from WORLD_LAYOUT). Entry is via door + cutscene, not walking through the wall.
      if (!_pctlOn) { if (window.WORLD_RESOLVE_POS) window.WORLD_RESOLVE_POS(playerPos); else _resolveBuildingCollision(); }
      // VEHICLE COLLISION (P1-8): ground mounts resolve against the same collider set as
      // on-foot movement. Flying mounts are exempt: colliders are XZ-only, and a dragon
      // above the roofs must not be pushed around by footprints below it.
      // ?vehcollide=0 = pre-fix behaviour.
      if (!/[?&]vehcollide=0/.test(location.search) && window.WORLD_RESOLVE_POS) {
        var _mounted = (typeof veh !== 'undefined' && veh && veh.mode) || (typeof hover !== 'undefined' && hover && hover.isRiding && hover.isRiding());
        if (_mounted) {
          var _gy = window.WORLD_HEIGHT_AT ? window.WORLD_HEIGHT_AT(playerPos.x, playerPos.z) : 0;
          if (playerPos.y - _gy < 3) window.WORLD_RESOLVE_POS(playerPos);
        }
      }
      // ── ANTI-FALL EDGE CLAMP (owner: "you can fall off structures / between walls") ──
      // Elevated Sky-Nexus arrival decks, skybridges and the SHADDAI temple island are walkable floors
      // exposed only through _elevators.groundY() (deck footprint lives in world-elevators.js). They have NO
      // horizontal collider, so stepping past the deck rim made groundY() go null → the player instantly
      // dropped to terrain far below. Fix WITHOUT touching the elevators module: if we were standing on such
      // an elevated deck this-frame's-start, and the just-moved XZ steps off it (deck height no longer found
      // at the new spot while we're still up high), revert the horizontal move to the last safe position.
      // The rim now behaves like a wall you slide along. Terrain-to-terrain walking is untouched (guard only
      // arms when the last floor was clearly ABOVE local terrain), so no pocket/dead-floor is created.
      if(_elevators && _elevators.groundY){
        const _deckNow = _elevators.groundY();               // deck/lift height at the NEW position, or null on open ground
        if(_lastDeckY !== null && _deckNow === null){
          // We just walked off the edge of an elevated deck into thin air → undo the horizontal step.
          const _terr = (worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(playerPos.x, playerPos.z) : 0;
          if(_lastDeckY - _terr > 6){                        // only when the deck was genuinely elevated (not a ground-level pad)
            playerPos.x = _prevX; playerPos.z = _prevZ;       // stay on the deck; edge = wall
          } else {
            _lastDeckY = null;                                // stepped off a low pad onto adjacent ground — fine, disarm
          }
        } else {
          _lastDeckY = _deckNow;                              // remember the current elevated floor (null on plain terrain)
        }
      }
    }
  } else {
    if (_pctlOn && _pctlWasOn) { const _cpU = _pctl.getPos();   // 2026-11-15 wave1 fix 5: this unlocked branch never resynced _pctl — its internal pos stays frozen at the mount point for the whole ride (its step is gated off while riding), so the first unlocked step after dismount stamped the mount point back into playerPos = teleport to where you got on. The same stale step hit MAP travel and every external teleport made while unlocked. Mirror the locked branch's divergence guard before stepping.
      const _ux0 = playerPos.x, _uz0 = playerPos.z;
      if (Math.abs(playerPos.x-_cpU.x) + Math.abs(playerPos.z-_cpU.z) > 1e-3) _pctl.setPos(playerPos.x, playerPos.y, playerPos.z);
      _pctlOut = _pctl.step(dt, {}, Math.atan2(fwd.x, fwd.z)); playerPos.set(_pctlOut.pos.x, _pctlOut.pos.y, _pctlOut.pos.z); _vel.x = _pctlOut.vel.x; _vel.z = _pctlOut.vel.z;
      if (window.__castleAccess && window.__castleAccess.resolve(playerPos, _ux0, _uz0)) _pctl.setPos(playerPos.x, playerPos.y, playerPos.z); }   // castle rim gate also holds on the no-input coast path
    _vel.x *= Math.max(0, 1 - dt*12);   // no input / not locked: coast to a stop, don't freeze mid-stride
    _vel.z *= Math.max(0, 1 - dt*12);
  }
  _pctlWasOn = _pctlOn;
  // place camera by view mode (1st person = eyes; 3rd person = pulled back behind the avatar)
  // Eye height scales with the (now taller) player body so 1st-person sits at the head, not the waist,
  // and the 3rd-person cam frames the full body. Bike eye is left as-is (you sit low on the bike).
  const eye = bikeMode ? (1.9 * _PLAYER_EYE_K) : (_onTrain ? (3.2 * _PLAYER_EYE_K) : (2.2 * _PLAYER_EYE_K));   // MAGLEV cabin: head-level eye (3.2K = the beam/lock-on eye height) — the 2.2K chest eye put the seated camera inside the seatbacks (seatDrop assumes a 1.62 m standing eye)
  // walk ON the terrain: sample ground height under the player (never let the eye dip below the surface)
  let groundY;
  { const _ey = _elevators ? _elevators.groundY() : null;
    groundY = (_ey!=null) ? _ey : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(playerPos.x, playerPos.z) : 0); }
  if(_onTrain) groundY = playerPos.y;   // MAGLEV: the cabin floor under you (world-transit.js writes playerPos.y)
  if(window.__canalRide && window.__canalRide.isRiding && window.__canalRide.isRiding()) groundY = playerPos.y;   // CANAL RIDE: the boat deck under you (world-canal-ride.js writes playerPos)
  if(!isFinite(groundY)) groundY = 0;   // guard: a bad height sample must never drop the player through the floor
  if(_interiors && _interiors.isInside()) groundY = (window.__colosseumArena && window.__colosseumArena.contains(playerPos.x, playerPos.z)) ? Math.min(window.__colosseumArena.heightAt(playerPos.x, playerPos.z), 400) : 0;   // interiors: flat floor, except the real-size colosseum (walkable tiers)
  // GROUND HOOKS (2026-10-23): building upper floors (world-interior-levels.js), the underground marketplace, the portal stair. Each hook
  // returns a floor height for the player's spot or null; the last non-null wins.
  if(window.__groundHooks && !_onTrain) for(let _gi = 0; _gi < window.__groundHooks.length; _gi++){ try{ const _g = window.__groundHooks[_gi](playerPos, groundY); if(_g != null && isFinite(_g)) groundY = _g; }catch(_e){} }
  // ── SWIM LAW (five-laws §14.3): if the terrain under us is below the waterline, the player
  // FLOATS on the surface (bob included) instead of walking the seafloor. Water bodies are
  // the Crystal Sea basin + any biome marked water:true with a floor below ~-0.45.
  if (MAP_V4) {
    // v4 swim law: float on the REAL water surface (world-water.js CPU mirror of the shader waves) wherever
    // the ground is more than ~1u under it. No water api (load failed) → just walk the terrain.
    _swimming = false;
    if (!veh.mode && !_onTrain && !(_elevators && _elevators.isRiding()) && !(_rideOn())) {
      const _cw = window.__castleDeepWaterAt ? window.__castleDeepWaterAt(playerPos.x, playerPos.z) : null;   /* castle-deep lane: swim the flooded deep inside the keep */
      const _wh = _cw != null ? _cw : ((_v4Water && !(_interiors && _interiors.isInside())) ? _v4Water.waterHeightAt(playerPos.x, playerPos.z) : null);
      if (_wh != null && isFinite(_wh) && groundY < _wh - 1.0) { groundY = _wh - 1.05; _swimming = true; }
    }
  } else
  if (!veh.mode && !_onTrain && !(hover && hover.isRiding()) && !(_elevators && _elevators.isRiding()) && !(_interiors && _interiors.isInside())) {
    if (groundY < -0.45) {
      const _ocean = window.__worldOcean;
      const _wave = (_ocean && _ocean.waveH) ? _ocean.waveH(playerPos.x, playerPos.z, clock.elapsedTime) * 0.55 : 0;
      groundY = 0.05 + _wave - 1.05;            // body floats: eye sits above the surface, legs submerged
      _swimming = true;
    } else _swimming = false;
  } else _swimming = false;
  const _pctlActive = _pctlOn && !!_pctlOut;
if (_pctlActive) { groundY = _pctlOut.renderPos.y; _swimming = _pctlOut.swimming; }   // controller owns ground + swim
let _diveY = 0;   // WorldSurvival: X = dive, Space = surface; breath meter + drowning live there
if (window.WorldSurvival) {
  let _wY = null, _fY = 0;
  if (_swimming) { const _cw2 = window.__castleDeepWaterAt ? window.__castleDeepWaterAt(playerPos.x, playerPos.z) : null; _wY = _cw2 != null ? _cw2 : (_v4Water ? _v4Water.waterHeightAt(playerPos.x, playerPos.z) : null); _fY = _cw2 != null ? -44 : ((worldTerrain && worldTerrain.heightAt) ? worldTerrain.heightAt(playerPos.x, playerPos.z) : ((_wY || 0) - 30)); }   /* castle-deep lane: dive/breath read the deep floor */
  _diveY = window.WorldSurvival.diveOffset(dt, { swimming: _swimming && _wY != null && isFinite(_wY), waterY: _wY || 0, floorY: _fY, U: V4_U, wantDive: !!keys['KeyX'], wantUp: !!keys['Space'] });
}
if (window.WorldBots) { window.WorldBots.update(dt, playerPos, window.__botZone ? window.__botZone() : 'wilderness', window._currentInterior);   /* place: no wheel bots in the Athenaeum / Colosseum */ }
if (window.__agentAutonomyTick) { try { window.__agentAutonomyTick(dt); } catch(_){} }   /* realm-agent autonomy: council roam + Globot errands, receipted */
if (window.__raceTick) window.__raceTick(dt);   // park crates spin + race runtime (no-op until a heat starts)
if (window.WorldSit) _diveY += window.WorldSit.update(dt, playerPos, playPlayerOnce, clock.elapsedTime, V4_U);   // seated: pins pos, plays Sit_Chair_Loop, lowers the body onto the seat
if (_onTrain && window.__worldTransitApi.seatDrop) { _diveY += window.__worldTransitApi.seatDrop(); if (window.__worldTransitApi.seatYaw() !== null && clock.elapsedTime > (window.__trainSitT || 0)) { playPlayerOnce('ual_Sit_Chair_Loop'); window.__trainSitT = clock.elapsedTime + 0.8; } }   // MAGLEV seated: camera drop + sit pose (train seats are transit-owned, not WorldSit)
const _rawBaseY = (_pctlActive ? _pctlOut.renderPos.y : _onTrain ? playerPos.y : ((_rideOn()) ? playerPos.y : (hover && hover.isRiding()) ? hover.rideBaseY() : veh.baseY(groundY))) - _diveY;
const _pDip = _pctlActive ? _pctlOut.compression * 0.35 * V4_U : 0;   // landing / crouch camera dip (<= 0.35 m)
const _feetY = _pctlActive ? _pctlOut.renderPos.y - _diveY : null;             // exact feet for the avatar (never the eased camera height)          // VEHICLE-HOOK: flight altitude when flying the craft, else ground
  // Ease the ground height so walking over terrain undulations glides instead of jittering the view.
  // SNAP (no ease) on spawn, flight, interior teleports, elevators, or any big jump so those don't slide.
  if(_smoothBaseY===undefined || _spawnBusy || _onTrain || (veh && veh.mode) || (hover && hover.isRiding()) || (_elevators && _elevators.isRiding()) ||
     (_interiors && _interiors.isInside()) || (_rideOn()) || Math.abs(_rawBaseY - _smoothBaseY) > 4){
    _smoothBaseY = _rawBaseY;
  } else {
    _smoothBaseY += (_rawBaseY - _smoothBaseY) * Math.min(1, dt*16);
  }
  const baseY = _smoothBaseY;
  if(_animFrame%2===0) updateSkyForBiome(playerPos.x, playerPos.z);   // biome sky lerps at 0.04 — 30Hz is imperceptible, saves a spatial lookup/frame
  if(_animFrame%30===0) syncNightThemeForBiome(playerPos.x, playerPos.z);   // per-realm aurora theme follows the player (~2 Hz, change-only)
  // PERF: day/night recomputes 7 light intensities + sun arc + bg lerp. Over a 240s cycle this is
  // glacially slow, so running it every frame is wasteful. Accumulate dt and apply every 8th frame
  // (~7.5Hz). Passing the ACCUMULATED dt keeps the cycle advancing at the exact same real-time rate,
  // and the per-step change is so tiny (≈0.03° of sun arc) that it's visually indistinguishable.
  _dnAccum += dt;
  if(_animFrame % 8 === 0){ updateDayNight(_dnAccum); _dnAccum = 0; }
  _processPendingHits();   // hit-frame damage must land even without a player mixer (boneless bodies, FP) — the in-mixer call below becomes a no-op
  // walking character animation: Walk/Run when moving, Idle otherwise
  if(playerMixer){
    const mv = (controls.isLocked || _touchCtrl.on) && (keys['KeyW']||keys['KeyS']||keys['KeyA']||keys['KeyD']||keys['ArrowUp']||keys['ArrowDown']||keys['ArrowLeft']||keys['ArrowRight']);
    const rn = keys['ShiftLeft']||keys['ShiftRight'];
    _processPendingHits();   // r3: hit-frame-synced attack damage
    const _attacking = clock.elapsedTime < _pAttackUntil;   // a one-shot attack/flip owns the mixer right now
    if(_wasAttacking && !_attacking) _restorePose(_playerPoseSnap);  // one-shot just ended: clear residual orphan-bone rotation so the body faces forward again (fixes facing-backward after flip/attack)
    _wasAttacking = _attacking;
    // idle ↔ walk ↔ run blended by ACTUAL speed (walk 11 u/s, sprint 26 u/s), shared gait phase so the
    // feet keep up with the floor; weights + one-shot always sum to 1 → never the bind/T-pose.
    const _pSpdL = bikeMode ? 0 : Math.sqrt(_vel.x*_vel.x + _vel.z*_vel.z);
    if (_pctlOn && _pctlOut && clock.elapsedTime >= _pAttackUntil) {   // looped air / slide poses via the one-shot layer
      if (_pctlOut.state==='airborne') playPlayerOnce('ual_NinjaJump_Idle_Loop');
      else if (_pctlOut.state==='slide') playPlayerOnce('ual_Slide_Loop');
    }
    const _osw = _updatePlayerLoco(dt, _pSpdL);
    playerMixer.update(dt);
    if(_playerClamp && !_swimming && !(hover && hover.isRiding && hover.isRiding()) && !(_pctlActive && _pctlOut && _pctlOut.state==='airborne')) _playerClamp.apply(dt);   // stance clamp: baked toe-off dips plant instead of sinking; airborne/swim frames stay unclamped; while riding the deck is the ground (rider IK plants the feet)
    _playerBreath(clock.elapsedTime, _osw);
    // SWIM RIG (2026-11-28): procedural stroke/tread/dive pose layered on the mixer for every rigged body
    if (_swimming && window.WorldSwimRig) { try { const _sv = window.WorldSurvival && window.WorldSurvival.state; window.WorldSwimRig.apply(playerAvatar, window.WorldSwimRig.poseAt({ time: clock.elapsedTime, speedMps: _pSpdL / V4_U, swimming: true, diving: !!(_sv && _sv.diving), underwater: !!(_sv && _sv.underwater) })); } catch (_) {} }
    if (_swimCombat && window.WorldSwimCombat) { try { const _scp = _swimCombat.step(dt, _swimCombatCtx()); window.__swimCombatPose = _scp; if (_scp.active && window.WorldSwimRig) { const _bn = window.WorldSwimRig.bonesFor(playerAvatar); const _arm = _scp.side === 'L' ? _bn.larm : _bn.rarm; const _ad = window.WorldSwimCombat.armDelta(_scp); if (_arm && _arm.quaternion) { const _q = new THREE.Quaternion().setFromEuler(new THREE.Euler(_ad[0], _ad[1], _ad[2])); _arm.quaternion.multiply(_q); } if (_bn.spine && _bn.spine.quaternion) { const _qs = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, _scp.twist * 0.4, 0)); _bn.spine.quaternion.multiply(_qs); } } } catch (_) {} }   // swim combat: weapon arm strikes over the swim pose; kick + off-arm stroke continue
    if(!_attacking){
      // ── Procedural bone overlay (port of basketball.html applyProceduralBones) ──
      // Advances the walk phase and applies arm/leg/spine rotations layered on the mixer.
      // SKIP for rigs with real locomotion clips (incl. TURTLE/ZEROX "Walking"/"Running", which the old
      // lowercase-key check missed): the overlay fights the baked animation and deforms the rig.
      const _rigged = !!(_pc.walk || _pc.run || _pc.idleKind==='authored' || _pc.idleKind==='ual');
      if(!_rigged && playerAvatar.visible && !bikeMode){
        const _pSpd2 = Math.sqrt(_vel.x*_vel.x + _vel.z*_vel.z);
        if(mv) _playerWalkPhase += dt * (rn ? 7.5 : 5.5);
        _applyPlayerProceduralBones(!!mv, !!rn, _pSpd2);
      }
    }
  }
  _updateCombat(dt);   // projectiles + static-body lunge/flip fallback (always runs)
  if(_spawnBusy){
    // sky-dive / descent controls the camera this frame — skip normal placement
    playerAvatar.visible=false;
  } else if(thirdPerson){
    // smooth follow-cam: glide toward the behind-player position instead of hard-setting it every frame.
    // This turns the landing hand-off (descent-end → 3rd-person pull-back) into a smooth swoop, and makes
    // walking feel less rigid. SNAP on big jumps (interior teleport / respawn) so we never slide the map.
    // Pull-back distance + camera lift scale with body height so the taller player is framed the same
    // (was fwd*8 and eye+2.2, both tuned for the old 3.6 body). eye is already height-scaled above.
    _camTarget.set(playerPos.x - fwd.x*(8*_PLAYER_EYE_K), baseY - _pDip + eye + 2.2*_PLAYER_EYE_K, playerPos.z - fwd.z*(8*_PLAYER_EYE_K));
    if(camera.position.distanceToSquared(_camTarget) > 1600) camera.position.copy(_camTarget);   // >40u = teleport → snap
    else camera.position.lerp(_camTarget, 1 - Math.exp(-9*dt));
    // CAMERA COLLISION (P1-8): walk the head→camera segment in XZ; stop at the last
    // sample that is not inside a collider, so the follow cam never sits inside a wall.
    // ?camcollide=0 = pre-fix behaviour.
    if (!/[?&]camcollide=0/.test(location.search) && window.WORLD_COLLIDES) {
      var _hx = playerPos.x, _hz = playerPos.z;
      var _cx = camera.position.x, _cz = camera.position.z;
      if (window.WORLD_COLLIDES(_cx, _cz)) {
        var _t = 0.95;
        while (_t > 0.1 && window.WORLD_COLLIDES(_hx + (_cx - _hx) * _t, _hz + (_cz - _hz) * _t)) _t -= 0.05;
        camera.position.x = _hx + (_cx - _hx) * _t;
        camera.position.z = _hz + (_cz - _hz) * _t;
      }
    }
    playerAvatar.visible=!veh.mode;
    if (_feetY !== null) playerAvatar.position.set(_pctlOut.renderPos.x, _feetY, _pctlOut.renderPos.z); else playerAvatar.position.set(playerPos.x,baseY,playerPos.z);   // FEET ON THE GROUND (was the eased camera height)
    { const _yt=(window.WorldSit && window.WorldSit.yaw()!=null) ? window.WorldSit.yaw() : (_pctlActive && (_pctlOut.state==='roll'||_pctlOut.state==='climb')) ? _pctlOut.facing : Math.atan2(fwd.x, fwd.z);   // ease facing toward the look direction (model faces -Z) — no snap-turn
      if(!_avatarYawInit){ _avatarYaw=_yt; _avatarYawInit=true; } else _avatarYaw=_lerpAngle(_avatarYaw, _yt, 1-Math.exp(-11*dt));
      playerAvatar.rotation.y=_avatarYaw; if (_pctlActive && playerMixer) playerAvatar.rotation.z = -_pctlOut.lean * 0.12; }
    /* SWIM POSE (owner 2026-10-01): in deep water the avatar pitches face-down toward its heading and rides the surface; eases back upright on land. */
    try{ playerAvatar.rotation.order='YXZ'; const _sw = _swimming && _pctlActive ? 1 : 0, _mvS = Math.min(1, Math.hypot(_vel.x, _vel.z) / (V4_U * 1.2));
      window.__swimK = (window.__swimK || 0) + (_sw - (window.__swimK || 0)) * (1 - Math.exp(-6*dt));
      const _sv2 = window.WorldSurvival && window.WorldSurvival.state;
      const _sp = window.WorldSwimRig ? window.WorldSwimRig.poseAt({ time: clock.elapsedTime, speedMps: Math.hypot(_vel.x, _vel.z) / V4_U, swimming: !!_sw, diving: !!(_sv2 && _sv2.diving), underwater: !!(_sv2 && _sv2.underwater) }) : null;
      playerAvatar.rotation.x = window.__swimK * (_sp ? _sp.rootPitch : (0.35 + 0.8 * _mvS));
      playerAvatar.rotation.z = window.__swimK * (_sp ? _sp.rootRoll : 0);
      if (window.__swimK > 0.01) playerAvatar.position.y += window.__swimK * (0.55 + 0.45 * _mvS) * V4_U + (_sp ? _sp.bobM * V4_U * window.__swimK : 0); }catch(_){ }
    // procedural WALK for characters with no skeletal clips (agent standees) — step bob + sway.
    // GLIDE agents (SHADDAI / NEXUS): skip the |sin| step-bob → smooth hover + slight forward lean,
    // so their locomotion reads as gliding, not stepping. SHADDAI's F = FLY adds a buoyant rise.
    if(!playerMixer && playerAvatar.visible){
      const _mv2 = controls.isLocked && (keys['KeyW']||keys['KeyS']||keys['KeyA']||keys['KeyD']||keys['ArrowUp']||keys['ArrowDown']||keys['ArrowLeft']||keys['ArrowRight']);
      const _sig = _playerSig();
      const _glide = !!(_sig && _sig.glide);
      const _scholar = _glide && _sig.glideStyle==='scholar';   // QUILL: floating scholar variant
      const _flying = clock.elapsedTime < _flyUntil;
      const _rise = _flying ? Math.sin(Math.min(1,(_flyUntil-clock.elapsedTime)/1.1)*Math.PI) * 2.4 : 0;  // F=fly: rise then settle
      if(_scholar){
        // QUILL "floating scholar": buoyant hover + slightly UPRIGHT posture (small BACKWARD lean, more
        // when idle) + a gentle page-flutter idle sway (tiny z-roll) so he reads as a drifting scribe.
        playerAvatar.position.y = (_feetY !== null ? _feetY : baseY) + _rise + Math.sin(clock.elapsedTime*1.25)*0.07;   // soft buoyant hover
        playerAvatar.rotation.x = (_mv2 ? -0.02 : 0.05);                                   // upright: nose-up drift when idle, near-flat when gliding forward
        playerAvatar.rotation.z = (_mv2 ? 0 : Math.sin(clock.elapsedTime*2.6)*0.035);      // page-flutter idle sway
      } else if(_glide){
        // smooth hover (no footstep bob) + gentle forward head/torso lean when moving
        playerAvatar.position.y = (_feetY !== null ? _feetY : baseY) + _rise + Math.sin(clock.elapsedTime*1.4)*0.06;   // slight buoyant hover
        playerAvatar.rotation.x = (_mv2 ? -0.10 : -0.04);                                  // lean forward (more while moving)
        playerAvatar.rotation.z = 0;
      } else {
        const _wt2 = clock.elapsedTime * ((keys['ShiftLeft']||keys['ShiftRight']) ? 15 : 10);
        if(_mv2){ playerAvatar.position.y = (_feetY !== null ? _feetY : baseY) + Math.abs(Math.sin(_wt2))*0.35; playerAvatar.rotation.z = Math.sin(_wt2)*0.06; }
        else { playerAvatar.position.y = (_feetY !== null ? _feetY : baseY) + Math.sin(clock.elapsedTime*2)*0.05; playerAvatar.rotation.z = 0; }
      }
    }
  } else {
    camera.position.set(playerPos.x, baseY - _pDip + eye, playerPos.z);
    playerAvatar.visible=false;
  }
  if(_rideOn()){   // DRAGON RIDING chase cam + seated avatar
    const _ar = _AR(), _c = _ar.camera(), _s = _ar.saddle();
    if(window.__rideBaseFov == null) window.__rideBaseFov = camera.fov;
    camera.position.set(_c.x, _c.y, _c.z); camera.lookAt(_c.lx, _c.ly, _c.lz);
    const _fov = window.__rideBaseFov + (_c.fov - _ar.tune.fovBase) + (window.__shipLock ? window.__shipLock.fovAdd() : 0);   // boost FOV kick relative to the host FOV
    if(Math.abs(camera.fov - _fov) > 0.05){ camera.fov = _fov; camera.updateProjectionMatrix(); }
    playerAvatar.visible = true; playerAvatar.position.set(_s.x, _s.y, _s.z); playerAvatar.rotation.set(0, _s.yaw, 0);
  } else if(window.__rideBaseFov != null){ camera.fov = window.__rideBaseFov; camera.updateProjectionMatrix(); window.__rideBaseFov = null; }
  if(window.__hoverLeague && window.__hoverLeague.active()){ try{ window.__hoverLeague.update(dt); }catch(e){ console.warn('[hoverleague] stopped after error', e && e.message); try{ window.__hoverLeague.stop(); }catch(_){} } }
  if(window.__agentHoverExhibition && window.__agentHoverExhibition.active()){ try{ window.__agentHoverExhibition.update(dt); }catch(e){ console.warn('[agenthover] stopped after error', e && e.message); try{ window.__agentHoverExhibition.stop(); }catch(_){} } }
  if(window.__naval && window.__naval.active()){ try{ window.__naval.update(dt); window.__naval.applyCamera(camera); }catch(e){ console.warn('[naval] stopped after error', e && e.message); try{ window.__naval.stop(); }catch(_){} } }
  if(window.WorldGadgets && !_rideOn()){ try{ window.WorldGadgets.applyFov(camera, dt); }catch(_){} }   // binoculars zoom
  if(_onTrain && playerAvatar.visible){ const _sy = window.__worldTransitApi.seatYaw(); if(_sy !== null){ playerAvatar.rotation.y = _sy; _avatarYaw = _sy; } }   // MAGLEV: seated → face along the seat
  _updateFpViewmodel(dt);   // NEXUS laser-gun viewmodel (FP) + player gun phase (3P)
  _updateFpRod(dt);   // fishing rod viewmodel (FP) while fishing at the Reef
  if(_afx) _afx.update(dt);   // attack VFX layer (cleave arcs / cast circles; visual only)
  camFill.position.copy(camera.position);   // keep the fill light on whatever you're looking at
  skyDome.position.copy(camera.position);   // PERF: sky follows the camera (standard skybox trick) so the r=1400 dome is always centred on the viewer → the tightened far plane (1500) never clips it. Gradient is direction-based so the look is identical.
  starGroup.position.set(camera.position.x, 0, camera.position.z);   // TURTLE SKY POLISH: starfield follows the camera on XZ only (keeps its own overhead Y) so stars stay an infinite dome — never pull in close and read as floating specks near the world edge.
  veh.update(dt, fwd);                       // VEHICLE-HOOK: vehicle follows player + board/dismount prompt
  // GRID BIKE: ride it in bike mode — sits under the player, faces the look direction
  // VEHICLES V2: bike + hoverboard place themselves AND the rider (seated / surf-stance IK)
  const _flatGround = !!((_interiors && _interiors.isInside()) || (_elevators && _elevators.isRiding()));
  if (veh.bike) {
    gridBike.visible = veh.bike.visible();          // parked bike stays where you left it
    veh.bike.pose(dt, { groundY, flat: _flatGround, showRider: thirdPerson });
  } else {
    gridBike.visible = bikeMode;
    if(bikeMode){ gridBike.position.set(playerPos.x, groundY, playerPos.z); gridBike.rotation.y = Math.atan2(fwd.x, fwd.z); playerAvatar.visible = true; playerAvatar.position.set(playerPos.x, groundY+0.6, playerPos.z); }
  }
  if (hover) hover.pose(dt, { showRider: thirdPerson ? true : undefined });
  // BOARD TRICK STRIP (owner 2026-10-16: "never seen the hoverboard stuff"): while riding, the trick keys sit above the controls panel
  if (hover && hover.isRiding) { const on = !!hover.isRiding(); let el = document.getElementById('boardTricksHud');
    if (on && !el) { el = document.createElement('div'); el.id = 'boardTricksHud';
      el.style.cssText = 'position:fixed;left:50%;bottom:150px;transform:translateX(-50%);z-index:60;padding:7px 14px;border-radius:10px;background:rgba(5,10,16,.82);border:1px solid #27e0ff;color:#dff6ff;font:700 12px Rajdhani,sans-serif;letter-spacing:.04em;pointer-events:none;white-space:nowrap';
      el.innerHTML = '<b style="color:#27e0ff">BOARD</b> &nbsp; Space pop (hold = fly) · in air: A/D spin · Shift+W/S flip · Shift grab · Shift+A/D varial · Z/C roll · G manual · Shift+G nose manual · O get off';
      document.body.appendChild(el); }
    if (el) el.style.display = on ? 'block' : 'none'; }
  if (_riders) {   // RIDERS: seat the player on the bike / dragon (after both placed themselves), then solve every rider
    if (window.__riderBike) _riders.sync(playerAvatar, !!veh.bike.isRiding(), window.__riderBike, 'seat', { visible: function(){ return thirdPerson; } });
    if (window.__dragonRide) { window.__riderDragon = window.__riderDragon || _riders.dragonVehicle(window.__dragonRide); _riders.sync(playerAvatar, window.__dragonRide.isRiding(), window.__riderDragon, 'saddle'); }
    if (window.__mountRide) { window.__riderMount = window.__riderMount || _riders.dragonVehicle(window.__mountRide); _riders.sync(playerAvatar, window.__mountRide.isRiding(), window.__riderMount, window.__mountRide.seatKind ? window.__mountRide.seatKind() : 'saddle'); }
    _riders.update(dt);
  }
  const t=clock.elapsedTime;
  // MAP v4: stream terrain LOD + animate water EVERY frame (also during the sky-dive, so the landing zone
  // is already refined when you touch down). Budgeted inside the module (≤4 patch builds / 2.5 ms).
  // 2026-10-23 finish-pass ticks: each guarded so one failure never stops the others (first error kept in window.__tickErr for the audit)
  { const _tk = function(n, f){ try{ f(); }catch(e){ if(!window.__tickErr){ window.__tickErr = n + ': ' + (e && e.message); console.warn('[tick]', window.__tickErr); } } };
    _tk('bazaar', function(){ if(window.__bazaar) window.__bazaar.tick(t); });
    _tk('athlifts', function(){ if(window.WorldAthenaeumLifts && !window.__athLifts) window.WorldAthenaeumLifts.attach({ getPlayer: function(){ return playerPos; }, setPlayer: function(x,y,z){ playerPos.set(x,y,z); }, isInsideAthenaeum: function(){ return !!(_interiors && _interiors.isInside && _interiors.isInside()); } }); if(window.__athLifts) window.__athLifts.tick(dt); });
    _tk('screens', function(){ if(window.__cityScreens) window.__cityScreens.tick(t); });
    _tk('edge', function(){ if(window.__edgeRealms) window.__edgeRealms.tick(t); });
    _tk('perfguard', function(){ if(window.__perfGuard === undefined && window.WorldPerfGuard) window.__perfGuard = window.WorldPerfGuard.attach({ THREE, scene, camera, renderer }) || false;
      if(window.__perfGuard) window.__perfGuard.tick(dt); }); }   // speck cull (< 2 px meshes skip their draw) + skinned-mesh bounds guard
  if(MAP_V4){ if(_v4Sky) _v4Sky.update(dt, playerPos); if(_v4T) _v4T.update(t, dt); if(_v4Water) _v4Water.update(t, dt); if(_v4Fill) _v4Fill.update(t, dt, camera.position); if(window.__w3dDebug.clustersV4 && window.__w3dDebug.clustersV4.update) window.__w3dDebug.clustersV4.update(t, dt, camera.position); if(window.__w3dDebug.gridFabricV4 && window.__w3dDebug.gridFabricV4.update) window.__w3dDebug.gridFabricV4.update(t, dt, camera.position); }
  if(MAP_V4 && window.__dragons && !_spawnBusy) window.__dragons.update(dt);
  if(MAP_V4 && window.__wildlife && !_spawnBusy) window.__wildlife.update(dt);
  if(MAP_V4 && window.__cityV3 && !_spawnBusy) window.__cityV3.update(dt);
  if(MAP_V4 && window.__interiorsV3 && !_spawnBusy) window.__interiorsV3.update(dt);
  if(MAP_V4 && window.__hudV4) window.__hudV4.update(dt);
  if(MAP_V4 && window.__voidCastle) window.__voidCastle.update(t, dt);
  if(MAP_V4 && window.__voidDungeon) window.__voidDungeon.update(dt);   /* void dungeon doors + Deep Gate (2026-11-30) */
  if(MAP_V4 && window.__voidRealm) window.__voidRealm.update(t, dt);   /* Deep Void surface dressing pulse (2026-12-06) */
  if(MAP_V4 && window.__forgedAgents) window.__forgedAgents.update(dt);   /* forged-agent presence wander (2026-12-06) */
  if(MAP_V4 && window.__skyTraffic) window.__skyTraffic.update(dt);   // outside _spawnBusy: bars stay live during a sky-dive
  if(_dragonKB){ playerPos.x += _dragonKB.x*dt; playerPos.z += _dragonKB.z*dt; if((_dragonKB.t -= dt) <= 0) _dragonKB = null; }
  // ENTRY-LAG FIX: during the sky-dive / descent, the heavy per-frame work (NPC AI, building &
  // biome animation, theme particles, minimap redraw) is invisible/irrelevant — skip it and render
  // cheap so the fall is buttery. Everything resumes the instant you land.
  if(_spawnBusy){
    // Enter low-res spawn mode ONCE, not every frame. renderer.setPixelRatio() reallocates the WebGL
    // drawing buffer on every call, so firing it each descent frame was itself a per-frame hitch during
    // the exact "coming into the world is laggy" window. Downshift a single time on spawn entry.
    if(!window.__spawnWasLo){
      renderer.setPixelRatio(0.7);
      if(bloom){ bloom.strength = 0; bloom.enabled = false; }   // skip the whole bloom pass during the fall
      window.__spawnWasLo = true;
    }
  } else {
    if(window.__spawnWasLo){ _applyQualityTier(_Q.tier); window.__spawnWasLo = false; }  // restore full quality the instant we land
    // drive the organized-world modules (only when NOT mid-spawn)
    if(worldBiomes)   worldBiomes.update(t);
    if(worldOcean)    worldOcean.update(t);
    if(worldVolcano)  worldVolcano.update(t);
    if(worldTrails)   worldTrails.update(t);
    // (maglev update moved to the top of the frame, before player movement — see _onTrainNow)
    if(worldLandmarks) worldLandmarks.update(t);
    if(worldRealmProps) worldRealmProps.update(t, camera.position);   // distance-hide far realm GLBs (was never called: 28 full-detail landmarks with zero culling)
    if(window.__worldBeautyPolish) window.__worldBeautyPolish.update(t, dt, camera.position);   // beauty polish: wind particles + feature distance culling
    if(window.__colosseumExt){ window.__colosseumExt.update(t);
      const _ce = window.COLOSSEUM_WORLD, _cg = window.__colosseumExt.group;   // 2026-10-11 owner: colosseum "janky": its ~50 draws / hundreds of k tris only draw within 1.8 km (+ always while you are inside the island)
      if(_ce && _cg){ const _cd = Math.hypot(_ce.x - playerPos.x, _ce.z - playerPos.z), _show = _cd < 7000; if(_cg.visible !== _show) _cg.visible = _show; } }
    if(worldTerrain)  worldTerrain.update(t);
    if(worldMarkets)  worldMarkets.update(t);
    if(worldBuildings) worldBuildings.update(t);
    // NPC AI is background — run it at 30Hz (accumulated dt keeps walk speed identical), halving its cost.
    if(worldNPCs && _animFrame%2===0) worldNPCs.update(dt*2);
    if(_themes) _themes.update(dt);                // theme particle animation (snow/sand/etc.)
    if(_interiors){                                // interiors: animate props + show "Press E" door prompt
      // NaN GUARD (owner 2026-10-04 screenshot "X NaN · Z NaN" after riding the foil/board): one NaN in the player position blacks the
      // screen and makes every distance test pass (ghost "ENTER CASTLE", dragon bar). Restore the last finite spot, drop any ride, log the mode.
      if(!(isFinite(playerPos.x) && isFinite(playerPos.z) && isFinite(playerPos.y))){
        const g = window.__lastGoodPos || { x: 0, y: 0, z: -100 };
        console.warn('[nan-guard] player position went NaN — restoring', { mount: !!(window.__mountRide && window.__mountRide.isRiding && window.__mountRide.isRiding()), hover: !!(typeof hover !== 'undefined' && hover && hover.isRiding && hover.isRiding()) });
        try{ if(window.__mountRide && window.__mountRide.dismount) window.__mountRide.dismount(); }catch(_){}
        try{ const hv0 = (typeof hover !== 'undefined' && hover) || window.__hover, hs = hv0 && hv0.state && hv0.state(); if(hs){ hs.x = g.x; hs.z = g.z; hs.y = g.y; hs.v = 0; hs.vy = 0; } if(hv0 && hv0.dismount) hv0.dismount(); }catch(_){}
        playerPos.x = g.x; playerPos.y = g.y; playerPos.z = g.z;
        if(window.__toast) window.__toast('Position glitch caught - you were put back');
      } else { const g = window.__lastGoodPos || (window.__lastGoodPos = { x: 0, y: 0, z: 0 }); g.x = playerPos.x; g.y = playerPos.y; g.z = playerPos.z; }
      // BOARD + CAMERA GUARD (owner 2026-10-04: "hoverboard + Space → black screen, have to reset the game"): the board's own state or the
      // camera can go non-finite while the player position looks fine. Reset both to the player, drop the board, log what broke.
      try{
        const hv = (typeof hover !== 'undefined' && hover) || window.__hover, hs = hv && hv.state && hv.state();
        const bad = hs && [hs.x, hs.y, hs.z, hs.v, hs.vy, hs.psi].some(function(v){ return v != null && !isFinite(v); });
        const cp = camera.position, cq = camera.quaternion, camBad = !(isFinite(cp.x) && isFinite(cp.y) && isFinite(cp.z) && isFinite(cq.x) && isFinite(cq.w));
        if(bad || camBad){
          console.warn('[nan-guard] board/camera went non-finite', { board: bad ? { x: hs.x, y: hs.y, z: hs.z, v: hs.v, vy: hs.vy, psi: hs.psi, air: hs.air, flying: hs.flying } : 'ok', camera: camBad });
          if(hs){ hs.x = playerPos.x; hs.z = playerPos.z; hs.y = playerPos.y; hs.v = 0; hs.vy = 0; if(!isFinite(hs.psi)) hs.psi = 0; hs.air = false; hs.flying = false; }
          try{ if(hv && hv.dismount) hv.dismount(); }catch(_){}
          if(camBad){ camera.position.set(playerPos.x, playerPos.y + 12, playerPos.z + 24); camera.quaternion.set(0, 0, 0, 1); camera.lookAt(playerPos.x, playerPos.y + 4, playerPos.z); camera.updateMatrixWorld(true); }
          if(window.__toast) window.__toast('Board glitch caught - reset');
        }
      }catch(_){}
      // WORLD EDGE (owner 2026-10-04: "I keep flying into blackness"): a soft wall just inside the terrain rim (4 800 m). Skipped indoors —
      // interiors live on a far island. Mounts clamp themselves to the same radius (world-mount-ride.js reads window.__worldRimU).
      if(!_interiors.isInside()){ const _R = window.__worldRimU || (window.__worldRimU = 4650 * V4_U), _r = Math.hypot(playerPos.x, playerPos.z);
        if(_r > _R){ playerPos.x *= _R / _r; playerPos.z *= _R / _r; if(!window.__edgeToastT || performance.now() - window.__edgeToastT > 4000){ window.__edgeToastT = performance.now(); if(window.__toast) window.__toast('Edge of the Ringed Realm'); } } }
      _interiors.update(dt, t);
      // PERF 2026-10-03: interiors live on a far island, but the outdoor city kept drawing (~2,000 calls) behind the walls.
      // Hide the heavy outdoor owners (by name, measured with tools/_draw-profile.cjs) while inside; restore exactly on exit.
      const _inNow = _interiors.isInside();
      if(_inNow !== !!window.__outdoorHidden) window.__setOutdoorHidden(_inNow, playerPos.x);
      const _ath = window.__athenaeumCampus;   // ACADEMY CAMPUS: animate + "[E] station" prompt while inside
      if(_ath && _ath.group.visible){ _ath.tick(dt); const st = _ath.nearestStation(playerPos.x, playerPos.z); if(st !== window.__athStation){ window.__athStation = st; if(st && window.__toast) window.__toast('[E] ' + st.label + (st.locked ? ' (locked)' : '')); } }
      else if(window.__athStation) window.__athStation = null;
      if(window.__zeroxLoungePoll) window.__zeroxLoungePoll();   // auto-open/close ZEROX lounge on room change
      if(window._doorPrompt){
        let _dpTxt='';   // desired prompt text ('' = hidden)
        if(_interiors.isInside()) _dpTxt='[ E ]  EXIT';
        else { const _d=_interiors.nearestDoor(playerPos.x, playerPos.z); if(_d) _dpTxt='[ E ]  ENTER '+_d.code; }
        if(_dpTxt!==window._doorPromptLast){   // only touch the DOM when the prompt actually changes
          window._doorPromptLast=_dpTxt;
          if(_dpTxt){ window._doorPrompt.style.display='block'; window._doorPrompt.textContent=_dpTxt;
            // EXIT prompt sits at the TOP (out of the way); ENTER prompt stays at the bottom
            var _ins=_interiors.isInside();
            window._doorPrompt.style.top = _ins ? '14px' : 'auto';
            window._doorPrompt.style.bottom = _ins ? 'auto' : '96px'; }
          else window._doorPrompt.style.display='none';
        }
      }
    }
    if(_minimap && _animFrame%3===0) _minimap.update();   // minimap redraws a full 2D canvas — 20Hz is plenty
    if(window._oracleFX) window._oracleFX.update(t, dt, playerPos);   // TURTLE: Oracle constellations + moon-phase hologram + holo-screens
    if(window._libraryFX) window._libraryFX.update(t, dt);            // TURTLE: QUILL library reading-nook ambience
    if(window._chakraFX) window._chakraFX.update(t, dt, playerPos);   // TURTLE: chakra path — step-to-open bridges + holo panels + fruit
    if(window._libraryEmberFX) window._libraryEmberFX.update(t, dt);  // TURTLE: QUILL ember fireplace + book aisles
    // DISABLED 2026-10-03: ambience FX causing lag. Re-enable when performance optimized.
    // if(window._ambienceFX) window._ambienceFX.update(t, dt);          // TURTLE: floating orbs/runes/motes + floor glow
    if(window._muralFX) window._muralFX.update(t, dt, playerPos);     // TURTLE: TURTLE STUDIO mural painter — proximity pad + live canvas→jumbotron + "let it dry"
    // ATMOSPHERE POLISH: drift the camera-following dust motes. Throttled to every 3rd frame (~20Hz) — the drift is
    // slow enough that this is imperceptible, and it keeps the single 260-point buffer write off the hot 60Hz path.
    if(_animFrame % 3 === 0) _updateMotes(t, camera.position);
  }
  if(_portalPlots) _portalPlots.update(dt, t);
  if(_portalDome) _portalDome.update(dt, t);
  if(window._portalPlace) window._portalPlace.update(t, dt);   // Portal Place: mode toggle proximity + venue FX
  if(_dialogue){
    _dialogue.update(dt);
    if(_dialogue.isOpen()){ _talkPrompt.style.display='none'; }
    else if(controls.isLocked && !(_interiors&&_interiors.isInside())){
      const _ta=_dialogue.nearestAgent(playerPos.x, playerPos.z, playerPos.y);
      if(_ta){ _talkPrompt.style.display='block'; _talkPrompt.textContent='[ T ]  Talk to '+_ta.name; } else { _talkPrompt.style.display='none'; }
    } else { _talkPrompt.style.display='none'; }
  }
  // monument spin (core cached once — was a scene-graph getObjectByName every frame)
  if(!_monCoreChecked){ _monCore=monument.getObjectByName('core'); _monCoreChecked=true; }
  if(_monCore){ _monCore.rotation.y+=dt*0.6; _monCore.rotation.x+=dt*0.2; _monCore.position.y=20+Math.sin(t*1.4)*0.5; }
  // TARGETING: a recursive raycast against full 3D agent bodies is the single most expensive per-frame
  // CPU op here. A reticle doesn't need 60Hz — run it every 3rd frame (~20Hz). `targeted` persists in
  // between, so highlighting stays responsive at a fraction of the cost.
  if(_animFrame % 3 === 0){
    raycaster.setFromCamera(center, camera);
    if(_animFrame - _rayTargetsFrame >= 12){   // rebuild target list ~5×/sec (bodies stream in slowly)
      _rayTargets.length = 0;
      for(let i=0;i<agentSprites.length;i++){ const s=agentSprites[i]; _rayTargets.push((s.body && s.sprite && !s.sprite.visible) ? s.body : s.sprite); }
      _rayTargetsFrame = _animFrame;
    }
    const hit = raycaster.intersectObjects(_rayTargets, true)[0];
    targeted = null;
    if(hit && hit.distance < 26){
      let o = hit.object; while(o && !o.userData.agent) o = o.parent;
      const ag = o && o.userData.agent;
      if(ag) targeted = agentSprites.find(s=>s.a===ag);
    }
  }
  // FPS (S1b): world-space DOM labels write transform/opacity ONLY when they change (>= 1 px / >= 0.05 alpha). Most labels sit
  // hidden or still most frames, so this removes the bulk of the per-frame style writes (each one dirties style/compositing).
  function _lblPos(el, px, py){ px = Math.round(px); py = Math.round(py); if(el._lx === px && el._ly === py) return; el._lx = px; el._ly = py; el.style.transform = 'translate(-50%,-100%) translate3d(' + px + 'px,' + py + 'px,0)'; }
  function _lblOp(el, o){ o = Math.round(o * 20) / 20; if(el._lo === o) return; el._lo = o; el.style.opacity = String(o); }
  // PERF: plain indexed for-loop instead of agentSprites.forEach((s,i)=>{...}) — the arrow callback was a
  // fresh closure allocated every frame (GC pressure in the hot path). Body is unchanged; return→continue.
  for(let i=0;i<agentSprites.length;i++){ const s=agentSprites[i];
    const _yb = s.yBase || 0;   // SHADDAI floats on his sky-temple island; everyone else at 0
    s.sprite.position.y = _yb + 4.0 + Math.sin(t*1.0 + s.bob)*0.12;
    s.frame.position.y = s.sprite.position.y;
    // Distance for cull guards (aura + body animation). Cheap squared-distance, no alloc.
    const _sd2=(s.x-playerPos.x)**2+(s.z-playerPos.z)**2, _cr=_Q.tiers[_Q.tier].cullR;
    // 3D body: bones-free procedural WALK / breathing IDLE — OR drive the skeletal mixer. PERF: skip the
    // per-frame mixer + procedural pose update for agents beyond the tier's cull radius. A distant agent's
    // subtle idle sway / breathing is imperceptible at that range, and skinned-mesh mixer.update() (bone
    // matrix recompute + skinning) is one of the heavier CPU ops in the loop. Animation resumes the instant
    // you walk back within range — no state is lost (mixer just advances less often when far).
    if(s.body && _sd2 < _cr*_cr) _animateAgentBody(s, t, dt);
    // FPS (2026-11-27): skinned agent bodies keep frustumCulled=false (stale bounds culled them up close),
    // so without this they DRAW from anywhere on the 39k-unit map. Hide the body mesh beyond 2.2x the
    // tier cull radius (a 7-unit body is a few pixels there); sprite/ring/labels stay. ?agentvis=0 = old behaviour.
    if(s.body && !/[?&]agentvis=0\b/.test(location.search)){ const _vr=_cr*2.2; const _vis=s.body.visible ? _sd2 < (_vr*1.07)*(_vr*1.07) : _sd2 < _vr*_vr; if(s.body.visible!==_vis) s.body.visible=_vis; }   // GLITCH FIX 2026-11-28: 7% hysteresis — strafing at the 2.2x boundary flickered bodies per frame; show radius unchanged
    // Distance-cull aura particles: skip update for agents beyond the tier's cull radius (cheap visibility guard)
    if(s.aura && _sd2 < _cr*_cr) s.aura.update(t, s.auraSpeed);
    if(s.crown){ s.crown.rotation.z += dt*0.6; s.crown.position.y = _yb + 8.4 + Math.sin(t*1.2 + s.bob)*0.2; }
    s.ring.material.opacity = (targeted===s)?1:0.6;
    s.ring.scale.setScalar((targeted===s)?1.15:1);
    // project label to screen
    tmp.set(s.x, _yb + 8.4, s.z); tmp.project(camera);
    const el=labelEls[i]; if(!el) continue;
    if(tmp.z>1 || tmp.z<-1){ _lblOp(el, 0); continue; }
    _dv.set(s.x,3,s.z); const dist=camera.position.distanceTo(_dv); // _dv: pre-allocated, no per-frame alloc
    _lblOp(el, dist<70 ? Math.max(0.15, 1-dist/90) : 0);
    if(dist < 70) _lblPos(el, (tmp.x*0.5+0.5)*innerWidth, (-tmp.y*0.5+0.5)*innerHeight);  // transform, not left/top → GPU composite, no layout reflow
    if(el._near !== (targeted===s)){ el._near = (targeted===s); el.classList.toggle('near', el._near); }
    // skill count never changes — write it ONCE, not every frame (was ~7 DOM writes/frame of churn)
    if(!s._skSet){ const sk=document.getElementById('sk_'+i); if(sk){ const c=SKILLCOUNTS[s.a.codename]; sk.textContent = c? ('✦ '+c.toLocaleString()+' skills'):''; s._skSet=true; } }
  }
  // coords
  // coords: cache the element + only write when the rounded value actually changes (was a DOM write every frame)
  if(!_coordsEl) _coordsEl=document.getElementById('coords');
  if(_coordsEl){ const _cs='X '+playerPos.x.toFixed(0)+' · Z '+playerPos.z.toFixed(0); if(_cs!==_coordsLast){ _coordsEl.textContent=_cs; _coordsLast=_cs; } }
  // portals: spin, proximity (press E to enter), label projection
  nearPortal=null; let _npd=18*18;
  for(const p of portals){
    p.ring.rotation.z += dt*0.6; p.inner.rotation.z -= dt*0.35;
    const d2=(playerPos.x-p.px)**2+(playerPos.z-p.pz)**2;
    if(d2 < _npd){ _npd=d2; nearPortal=p; }
    const dist=Math.sqrt(d2);
    if(dist >= 150){ _lblOp(p.el, 0); continue; }   // out of label range: skip the projection entirely
    tmp.set(p.px, 10, p.pz); tmp.project(camera);
    if(tmp.z>1||tmp.z<-1){ _lblOp(p.el, 0); }
    else { _lblPos(p.el, (tmp.x*0.5+0.5)*innerWidth, (-tmp.y*0.5+0.5)*innerHeight); _lblOp(p.el, Math.max(0.2,1-dist/180)); }
  }
  for(const p of portals){ const nr = nearPortal===p; if(p.el._near !== nr){ p.el._near = nr; p.el.classList.toggle('near', nr); } }
  if(window._arcadeKiosk) window._arcadeKiosk.update(playerPos, camera, tmp);   // arcade cabinet proximity + label + marquee shimmer
  // visitor diamonds: spin, float, label projection
  for(const v of visitors){
    v.mesh.rotation.y += dt*1.2; v.mesh.rotation.x += dt*0.5;
    v.mesh.position.y = 3.2 + Math.sin(t*1.3 + v.spin)*0.3;
    _dv.set(v.x,3,v.z); const dist=camera.position.distanceTo(_dv);
    if(dist >= 120){ _lblOp(v.el, 0); continue; }
    tmp.set(v.x, 6, v.z); tmp.project(camera);
    if(tmp.z>1||tmp.z<-1){ _lblOp(v.el, 0); }
    else { _lblPos(v.el, (tmp.x*0.5+0.5)*innerWidth, (-tmp.y*0.5+0.5)*innerHeight); _lblOp(v.el, Math.max(0.2,1-dist/150)); }
  }
  // markets chart: project the floating price label
  { const md=camera.position.distanceTo(MKT.pos);
    if(md >= 150) _lblOp(mktLabel, 0);
    else { tmp.set(MKT.pos.x, 21, MKT.pos.z); tmp.project(camera);
      if(tmp.z>1||tmp.z<-1) _lblOp(mktLabel, 0); else { _lblPos(mktLabel, (tmp.x*0.5+0.5)*innerWidth, (-tmp.y*0.5+0.5)*innerHeight); _lblOp(mktLabel, Math.max(0.2,1-md/190)); } } }
  // news kiosk label
  { const nd=camera.position.distanceTo(NEWS.pos);
    if(nd >= 150) _lblOp(newsLabel, 0);
    else { tmp.set(NEWS.pos.x, 22, NEWS.pos.z); tmp.project(camera);
      if(tmp.z>1||tmp.z<-1) _lblOp(newsLabel, 0); else { _lblPos(newsLabel, (tmp.x*0.5+0.5)*innerWidth, (-tmp.y*0.5+0.5)*innerHeight); _lblOp(newsLabel, Math.max(0.2,1-nd/190)); } } }
  // THE MARKETPLACE — spin item displays, find nearest stall, project stall labels + [F] buy prompt
  MARKETPLACE.near=null; let _nbd=11*11;
  for(const s of MARKETPLACE.stalls){
    s.disp.rotation.y+=dt*0.8; s.disp.rotation.x+=dt*0.35; s.disp.position.y=2.7+Math.sin(t*1.5+s.x)*0.15;
    const d2=(playerPos.x-s.x)**2+(playerPos.z-s.z)**2; if(d2<_nbd && s.listing){ _nbd=d2; MARKETPLACE.near=s; }
  }
  for(const s of MARKETPLACE.stalls){
    tmp.set(s.x,4.8,s.z); tmp.project(camera);
    if(tmp.z>1||tmp.z<-1||!s.listing){ s.el.style.opacity='0'; continue; }
    s.el.style.transform='translate(-50%,-100%) translate3d('+((tmp.x*0.5+0.5)*innerWidth)+'px,'+((-tmp.y*0.5+0.5)*innerHeight)+'px,0)';
    const dist=Math.sqrt((playerPos.x-s.x)**2+(playerPos.z-s.z)**2);
    // innerHTML only changes when the [F] BUY prompt toggles — rebuild it then, not every frame (was re-parsing HTML per stall per frame)
    const _near=(MARKETPLACE.near===s);
    if(s._elNear!==_near || !s._elBuilt){
      s.el.innerHTML='<div class="nm" style="color:#00e5a0;font-size:11px">'+s.listing.name+'</div><div class="sk">·'+s.listing.kind+'· '+s.listing.price+' SHAD'+'</div>'+(_near?'<div class="tag" style="opacity:1;color:#ffcf4a">[G] BUY</div>':'');
      s._elNear=_near; s._elBuilt=true;
    }
    s.el.style.opacity = dist<70 ? String(Math.max(0.2,1-dist/90)) : '0';
    s.el.classList.toggle('near', MARKETPLACE.near===s);
  }

  // (water is animated inside worldBiomes.update)

  // ── Animate loaded GLB models with vehicle-specific physics ──
  // PERF (2026-07-13): distance-cull the whole per-model update. These GLB vehicles/
  // characters patrol far out on the map; their subtle motion is imperceptible past the
  // tier cull radius, and the wheel/prop spin traverse() (a recursive scene-graph walk)
  // is real per-frame CPU. Skip any model beyond cull range — motion resumes instantly
  // when you approach (it's time-based, so no state drifts). Cheap squared distance.
  const _mCull = _Q.tiers[_Q.tier].cullR, _mCull2 = _mCull * _mCull;
  // FPS (S1b): spinning parts are collected ONCE per model (was a full traverse + 2 toLowerCase per child every 2nd frame)
  function _spinParts(m, re){ if(!m._spin){ m._spin = []; m.model.traverse(function(c){ if(c.isMesh && re.test(c.name.toLowerCase())) m._spin.push(c); }); } return m._spin; }
  for(const name in models){
    const m = models[name];
    if(!m.model) continue;
    { const _mp = m.model.position; const _mdx = _mp.x - playerPos.x, _mdz = _mp.z - playerPos.z;
      if(_mdx*_mdx + _mdz*_mdz > _mCull2) continue; }   // too far to notice — skip its update entirely

    const type = m.type;
    const base = m.basePos || (m.config && m.config.pos) || [0,0,0];

    // CHARACTERS: Idle stance with breathing + look-around
    if(type === 'character'){
      m.model.position.y = base[1] + Math.sin(t * 0.6) * 0.15; // breathing
      m.model.rotation.y = Math.sin(t * 0.3) * 0.15; // gentle head turn
      m.model.rotation.x = Math.cos(t * 0.25) * 0.08;
    }
    // CAR/DUNE_BUGGY: Wheels rotating + smooth patrol on roads
    else if(type === 'car' || type === 'dune_buggy'){
      const speed = 0.4, radius = 50;
      const px = base[0] + Math.cos(t * speed) * radius;
      const pz = base[2] + Math.sin(t * speed) * radius;
      const heading = Math.atan2(Math.cos(t * speed), Math.sin(t * speed));

      m.model.position.x = px;
      m.model.position.z = pz;
      m.model.position.y = base[1] + Math.sin(t * 1.5) * 0.2; // suspension bounce
      m.model.rotation.y = heading;
      m.model.rotation.x = Math.sin(t * 0.8) * 0.05; // pitch from terrain

      // Spin wheels (PERF: throttle the recursive traverse to every 2nd frame — 2× the
      // step keeps the same visual rate at half the scene-graph-walk cost).
      if(_animFrame % 2 === 0){ const sp = _spinParts(m, /wheel|tire/); for(let i = 0; i < sp.length; i++) sp[i].rotation.x += dt * 16; }   // wheel rotation speed (×2 to offset the 2-frame throttle)
    }
    // SHIP: Water surface patrol with wave motion + propeller spin
    else if(type === 'ship'){
      const speed = 0.2, radius = 60;
      const px = base[0] + Math.cos(t * speed) * radius;
      const pz = base[2] + Math.sin(t * speed) * radius;
      const heading = Math.atan2(Math.cos(t * speed), Math.sin(t * speed));

      m.model.position.x = px;
      m.model.position.z = pz;
      m.model.position.y = 0 + Math.sin(t * 1.8) * 0.6; // wave bobbing on water surface
      m.model.rotation.y = heading;
      m.model.rotation.z = Math.sin(t * 1.2) * 0.12; // hull roll from waves
      m.model.rotation.x = Math.sin(t * 0.9) * 0.08; // pitch

      // Spin propeller (PERF: throttle traverse to every 2nd frame, 2× step)
      if(_animFrame % 2 === 0){ const sp = _spinParts(m, /prop|screw/); for(let i = 0; i < sp.length; i++) sp[i].rotation.z += dt * 12; }
    }
    // PLANE: High altitude patrol with banking + propeller/jet spin
    else if(type === 'plane'){
      const speed = 0.6, radius = 150;
      const px = base[0] + Math.cos(t * speed) * radius;
      const pz = base[2] + Math.sin(t * speed) * radius;
      const heading = Math.atan2(Math.cos(t * speed), Math.sin(t * speed));
      const altitude = base[1] + Math.sin(t * 0.8) * 15; // altitude changes

      m.model.position.x = px;
      m.model.position.z = pz;
      m.model.position.y = altitude;
      m.model.rotation.y = heading;
      m.model.rotation.z = Math.sin(t * 0.7) * 0.3; // banking into turns
      m.model.rotation.x = Math.cos(t * 0.5) * 0.15; // pitch up/down

      // Spin engines (PERF: throttle traverse to every 2nd frame, 2× step)
      if(_animFrame % 2 === 0){ const sp = _spinParts(m, /prop|engine/); for(let i = 0; i < sp.length; i++) sp[i].rotation.x += dt * 24; }
    }
  }

  if(window.__probeCam){ const pc=window.__probeCam; camera.position.set(pc.pos[0],pc.pos[1],pc.pos[2]); camera.lookAt(pc.look[0],pc.look[1],pc.look[2]); }   // probe-only camera override (tools/probe-falprops.cjs); unset in normal play
  if(_shakeT > 0){ _shakeT -= dt; camera.position.x += (Math.random()-0.5)*_shakeI; camera.position.y += (Math.random()-0.5)*_shakeI; }   // dragon hits / stomps
  // RACING FEEL (world-speed-fx.js): FOV kick + edge speed lines on the board, boost pads on the race track (?speedfx=0 = off)
  if(!window.__speedFx && window.WorldSpeedFX && typeof hover !== 'undefined' && hover && hover.tune){
    window.__speedFx = window.WorldSpeedFX.create({ camera, topMS: hover.tune.topMS, boostMS: hover.tune.boostMS,
      getRiding: function(){ return hover.isRiding(); }, getSpeed: function(){ return hover.speedMS(); }, getPos: function(){ return playerPos; },
      tracks: function(){ const T = window.__raceTracks; return T ? Object.keys(T).map(function(k){ return T[k]; }) : []; },
      onBoost: function(){ hover.setModifier({ mul: 1.45, dur: 1.4 }); if(window.Navi && window.Navi.toast) window.Navi.toast('BOOST'); if(window.__vfx) window.__vfx.burst('boost', playerPos); } });
  }
  if(window.__speedFx && !window.__speedFxOff) window.__speedFx.update(dt);
  // SHIP LOCK-ON + SPEED FEEL (world-shiplock.js; ?lockon=0 = off): reticle/brackets/lock on dragons, km/h, FOV (read above), pull-back + boost shake, left mouse fires at the lock
  if(window.__shipLock === undefined && window.WorldShipLock && window.__mountRide){
    const _slD = new THREE.Vector3(), _slP = new THREE.Vector3(), _slMR = () => window.__mountRide.isRiding(), _slHV = () => (typeof hover !== 'undefined' && hover && hover.isRiding && hover.isRiding());
    window.__shipLock = window.WorldShipLock.create({ camera, U: V4_U, doc: document, topMS: 30, boostMS: 60,
      getRide: () => _slMR() || _slHV(), speedMS: () => _slMR() ? window.__mountRide.speedMS() : hover.speedMS(),
      boosting: () => _slMR() ? window.__mountRide.boosting() : (hover.tune ? hover.speedMS() > hover.tune.topMS * 1.05 : false),
      inRace: () => !!window.__raceActive, streaks: () => _slMR(),   // hoverboard already has world-speed-fx lines
      getTargets: () => (window.__worldDragons || window.__dragons || { dragons: [] }).dragons,
      posOf: (t, o) => { o.x = t.f.x; o.y = t.f.y; o.z = t.f.z; return o; },
      camState: (o) => { camera.getWorldDirection(_slD); o.x = camera.position.x; o.y = camera.position.y; o.z = camera.position.z; o.dx = _slD.x; o.dy = _slD.y; o.dz = _slD.z; return o; },
      project: (x, y, z, o) => { _slP.set(x, y, z).project(camera); o.x = (_slP.x * 0.5 + 0.5) * innerWidth; o.y = (-_slP.y * 0.5 + 0.5) * innerHeight; o.on = _slP.z > -1 && _slP.z < 1; return o; },
      damage: (id, amt, pos, type) => { const W = window.__worldDragons || window.__dragons; return !!(W && W.damage(id, amt, pos, type)); } });
    addEventListener('mousedown', function(e){ if(e.button === 0 && controls.isLocked && window.__shipLock && window.__shipLock.target() !== null) window.__shipLock.fire(); }, true);   // ship shots only while a lock is held; on-foot attack untouched
  }
  if(window.__shipLock){ try{ window.__shipLock.update(dt); window.__shipLock.applyCamera(); }catch(e){ console.warn('[shiplock] disabled after error', e && e.message); window.__shipLock = null; } }
  if(window.__vfx) window.__vfx.update(dt);   // also keeps the shared soft-point size uniform (viewport height) current
  if(window.WorldLightBudget) window.WorldLightBudget.tick(dt, camera, scene);   // 2026-11-05: only the nearest 8 point + 2 spot lights shade (count constant = no recompiles)
  const _pt1 = _perfOn ? performance.now() : 0;
  // EDGE FAR EXEMPTION (2026-11-28, sweep lane C): on POTATO/LOW extend the far plane only while edge landmarks are in view.
  if(!_FARCUT_OFF && window.__qFar && window.__qFar < 48000 && window.__edgeRealms && window.__edgeRealms.farRequired){
    camera.getWorldDirection(_edgeFarDir);
    const _efCos = Math.cos(Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.sqrt(1 + camera.aspect * camera.aspect)) + 0.25);
    const _efReq = window.__edgeRealms.farRequired(camera.position, _edgeFarDir, _efCos, window.__qFar);
    if(Math.abs(_efReq - camera.far) > 40){ camera.far = _efReq; camera.updateProjectionMatrix(); window.__qFarEff = _efReq; }
  }
  // NAVI OPEN (2026-11-05, owner: "navi polished"): the world sits behind a 55-82 % dark veil and blurred plates, but was still redrawn every frame
  // (and every redraw re-runs the plates' backdrop blur). Redraw it 1 frame in 4 while Navi is up so the holo menu gets the GPU. ?navithrottle=0 = off.
  const _naviUp = document.body.classList.contains('navi-open') && !_NAVI_NOTHROTTLE;
  if(!_naviUp || (++_naviFrame % 4) === 0) composer.render();
  if(_perfOn){ const _pt2 = performance.now(); window.__perfSplit = { simMs: +(_pt1 - _pt0).toFixed(1), renderCpuMs: +(_pt2 - _pt1).toFixed(1) }; }
  if(window.__perfFrame) window.__perfFrame(dt);   // ?perf=1 profiler (guarded: a dropped script must not throw every frame) (world-perf-hud.js; our gamedev repo's game-qa-performance pattern)
}
animate();
// dev: overhead camera for screenshots — ?overhead=tx,tz overrides to a top-down view of that point
{ const _oh=new URLSearchParams(location.search).get('overhead'); if(_oh){ const p=_oh.split(',').map(Number); (function ohLoop(){ requestAnimationFrame(ohLoop); camera.position.set(p[0]||0, 95, (p[1]||0)+34); camera.lookAt(p[0]||0, 0, p[1]||0); })(); } }
// REALM FX (world-realm-fx.js, 2026-12): CC0 HDRI day/night light, MSAA, shader facades (windows/trim/weathering), Jolt crates. ?fx=0 = off
if(!/[?&]fx=0\b/.test(location.search)){ (function _fxGo(){ if(!window.__loadPlayable){ setTimeout(_fxGo, 1000); return; }
  import('/world-realm-fx.js?v=20261203a').then(function(m){ m.installRealmFx({ THREE, scene, camera, renderer, composer, mobile: _MOBILE_LITE, U: V4_U,
    getSky: function(){ return window.__w3dDebug && window.__w3dDebug.skyV4; }, getCanon: function(){ return window.__w3dDebug && window.__w3dDebug.canonV4; },
    getTerrain: function(){ return window.__w3dDebug && window.__w3dDebug.terrainV4; }, getPlayer: function(){ return playerPos; } }); }).catch(function(e){ console.warn('[realm-fx] not loaded:', e && e.message); }); })(); }
// dev: free camera for milestone screenshots — ?cam=px,py,pz,lx,ly,lz, or (?shots=1) window.__camOverride = { p:[px,py,pz,lx,ly,lz] }
{ const _q=new URLSearchParams(location.search), _cm=_q.get('cam'); if(_cm || _q.get('shots')==='1'){ (function camLoop(){ requestAnimationFrame(camLoop); const o=window.__camOverride || (_cm && { p:_cm.split(',').map(Number) }); if(!o || !o.p || o.p.length < 6) return; camera.position.set(o.p[0], o.p[1], o.p[2]); camera.lookAt(o.p[3], o.p[4], o.p[5]); })(); } }
// studio deep-links — ?room=observatory|library|museum spawns the camera facing that hall
// (used by the Athenaeum's "In the World" buttons). Override loop keeps the view pinned,
// the same way ?overhead does for screenshots.
{ const _rm=(new URLSearchParams(location.search).get('room')||'').toLowerCase();
  // ?room=colosseum — walk straight into the real-size arena once you've picked a spawn (C = broadcast cams, X = back)
  if(_rm==='colosseum'){ let _landed=0; const _t=setInterval(()=>{ const I=window.__w3dDebug&&window.__w3dDebug.interiors, sp=document.getElementById('spawnPicker');
    const ready = I && window.__worldBuilt && (!sp || sp.offsetParent===null) && window.__spawnBusy===false;
    _landed = ready ? _landed+1 : 0;                         // must stay landed ~1.2 s (sky-dive fully over) before entering
    if(_landed>=2){ clearInterval(_t); if(!I.isInside()) I.enter('COLOSSEUM'); } }, 600); }
  // ?room=athenaeum|council|forge — the Athenaeum page's other "In the World" links
  // (athenaeum.html). These were NOT handled at all — only colosseum + the three
  // camera pins below were — so the Halls links silently dropped the player at the
  // default plaza spawn (the founder's 'glitched Halls' screenshots, 2026-11-15:
  // bazaar-entrance spawn + intro camera inside the plaza disc). Land the PLAYER
  // (not a camera pin) at a viewpoint facing the destination, reusing the colosseum
  // branch's landed-wait so we never teleport mid-sky-dive.
  if(_rm==='athenaeum'||_rm==='council'||_rm==='forge'){
    const _dest3 = function(){
      if(_rm==='athenaeum'){
        const mk=(window.__markers||[]).find(function(m){ return m && m.name==='CLASS_01'; });
        return { x: mk ? mk.pos.x : 3958.8, z: mk ? mk.pos.z : -3117.6, inset: 150 };   // same CLASS_01 fallback as bootAcademyExterior
      }
      const _s3=(window.WORLD_LAYOUT&&window.WORLD_LAYOUT.sector&&window.WORLD_LAYOUT.sector(_rm==='council'?'SHADDAI':'NEXUS'));
      const _p3=_s3 && _s3.pos;
      return _p3 ? { x:_p3[0], z:_p3[1], inset: 60 } : null;
    };
    let _landed3=0; const _t3=setInterval(()=>{
      const sp3=document.getElementById('spawnPicker');
      const ready3 = window.__worldBuilt && (!sp3 || sp3.offsetParent===null) && window.__spawnBusy===false;
      _landed3 = ready3 ? _landed3+1 : 0;                 // must stay landed ~1.2 s (sky-dive fully over), same gate as ?room=colosseum
      if(_landed3>=2){ clearInterval(_t3);
        const d3=_dest3(); if(!d3) return;
        const len3=Math.hypot(d3.x, d3.z);
        const vx = len3>1 ? d3.x - (d3.x/len3)*d3.inset : d3.x;
        const vz = len3>1 ? d3.z - (d3.z/len3)*d3.inset : d3.z + d3.inset;
        playerPos.x = vx; playerPos.z = vz;
        if(_v4T && _v4T.heightAt) playerPos.y = _v4T.heightAt(vx, vz) + 1;
        if(_pctl && _pctl.setPos) _pctl.setPos(playerPos.x, playerPos.y, playerPos.z);
      }
    }, 600);
  }
  if(_rm==='observatory'||_rm==='library'||_rm==='museum'){
    const _L3=window.WORLD_LAYOUT||{};
    const _sec3=(c)=>(_L3.sector&&_L3.sector(c)&&_L3.sector(c).pos)||null;
    const _or=_sec3('ORACLE'), _qu=_sec3('QUILL'), _tu=_sec3('TURTLE');
    const ROOMS={
      observatory:{ look:[(_or&&_or[0])||260,20,(_or&&_or[1])||0],  cam:[((_or&&_or[0])||260)-50,42,((_or&&_or[1])||0)+24]  },
      library:    { look:[(_qu&&_qu[0])||130,8,(_qu&&_qu[1])||225], cam:[((_qu&&_qu[0])||130)-32,26,((_qu&&_qu[1])||225)+27] },
      museum:     { look:[(_tu&&_tu[0])||130,8,(_tu&&_tu[1])||-225],cam:[((_tu&&_tu[0])||130)-32,26,((_tu&&_tu[1])||-225)-27] },
    };
    const _R=ROOMS[_rm];
    camera.position.set(_R.cam[0],_R.cam[1],_R.cam[2]); camera.lookAt(_R.look[0],_R.look[1],_R.look[2]);
    (function rmLoop(){ requestAnimationFrame(rmLoop); camera.position.set(_R.cam[0],_R.cam[1],_R.cam[2]); camera.lookAt(_R.look[0],_R.look[1],_R.look[2]); })();
  } }

addEventListener('resize', ()=>{ camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); _applyQualityTier(_Q.tier); }); // _applyQualityTier calls renderer.setSize + composer.setSize at the correct physical resolution for the current tier
