// world-graphics-polish.test.cjs — anisotropy + bounded env response (2026-11-30)
const assert = require('assert');
const GP = require('../../public/world-graphics-polish.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const tex = (a) => ({ isTexture: true, anisotropy: a });
ok(GP.polishTexture(tex(1), 16) === true, 'anisotropy raised');
const t8 = tex(1); GP.polishTexture(t8, 16); ok(t8.anisotropy === 8, 'anisotropy capped at 8');
const t4 = tex(1); GP.polishTexture(t4, 4); ok(t4.anisotropy === 4, 'device cap respected');
ok(GP.polishTexture(tex(8), 16) === false, 'already-sharp texture untouched');
ok(GP.polishTexture(null, 16) === false && GP.polishTexture({}, 16) === false, 'non-textures fail safe');

const std = (env) => ({ isMeshStandardMaterial: true, envMapIntensity: env, userData: {}, map: tex(1), normalMap: tex(2) });
const m1 = std(1); const r1 = GP.polishMaterial(m1, 16);
ok(r1.changed && m1.envMapIntensity === 1.1, 'env response lifted to floor');
ok(m1.map.anisotropy === 8 && m1.normalMap.anisotropy === 8, 'all texture slots polished');
ok(r1.textures === 2, 'texture count reported');
const m2 = std(1.25); GP.polishMaterial(m2, 16); ok(m2.envMapIntensity === 1.25, 'authored stronger env kept');
const m3 = std(2); GP.polishMaterial(m3, 16); ok(m3.envMapIntensity === 1.3, 'env capped at 1.3');
const m4 = std(1); GP.polishMaterial(m4, 16); const again = GP.polishMaterial(m4, 16);
ok(again.changed === false && again.textures === 0, 'idempotent second pass');
const basic = { isMeshBasicMaterial: true, userData: {}, map: tex(1) };
GP.polishMaterial(basic, 16); ok(basic.map.anisotropy === 8 && basic.envMapIntensity === undefined, 'basic materials get anisotropy only');
ok(GP.polishMaterial(null, 16).changed === false, 'null material fails safe');

// colour-slot discipline (2026-12-03): colour maps decode as sRGB, data maps stay linear
ok(m1.map.colorSpace === 'srgb', 'map colour space corrected to sRGB');
ok(m1.normalMap.colorSpace === undefined, 'normal map stays linear');
const em = { isMeshStandardMaterial: true, envMapIntensity: 1, userData: {}, emissiveMap: tex(8), roughnessMap: tex(8) };
GP.polishMaterial(em, 16);
ok(em.emissiveMap.colorSpace === 'srgb' && em.roughnessMap.colorSpace === undefined, 'emissive map sRGB, roughness map linear');
const uploaded = { isTexture: true, anisotropy: 8, version: 3 };
ok(GP.polishTexture(uploaded, 16, 'map') === true && uploaded.needsUpdate === true, 'already-uploaded texture bumps version so the fix re-uploads');
const fresh = { isTexture: true, anisotropy: 8, version: 0 };
GP.polishTexture(fresh, 16, 'map'); ok(fresh.colorSpace === 'srgb' && fresh.needsUpdate === undefined, 'fresh texture needs no version bump');
ok(GP.polishTexture({ isTexture: true, isRenderTargetTexture: true, anisotropy: 1 }, 16, 'map') === false, 'render-target textures untouched');
const already = { isTexture: true, anisotropy: 8, colorSpace: 'srgb', version: 2 };
ok(GP.polishTexture(already, 16, 'map') === false && already.needsUpdate === undefined, 'correct texture left alone');

// scene application counts only real changes
const meshes = [
  { isMesh: true, material: std(1) },
  { isMesh: true, material: [std(1), std(1.2)] },
  { isMesh: false, material: std(1) },
  { isMesh: true, material: null }
];
const scene = { traverse: (fn) => meshes.forEach(fn) };
const renderer = { capabilities: { getMaxAnisotropy: () => 16 } };
const out = GP.applyToScene(scene, renderer);
ok(out.meshes === 2, 'only real meshes counted');
ok(out.materials === 3, 'changed materials counted (env lift + textures)');
ok(out.textures === 6, 'texture changes counted');
ok(GP.applyToScene(null, renderer).materials === 0, 'null scene fails safe');

console.log('world-graphics-polish: ' + n + ' passed, 0 failed');
