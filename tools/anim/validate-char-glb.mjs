// node tools/anim/validate-char-glb.mjs <name>   (run from the repo root)
// Realm character gate for public/assets/models/chars/<name>{,-walk,-run,-action}.glb:
//   24 joints (exact realm names), body tris <= 35000, file <= 5 MB, textures <= 2048,
//   walk/run clips present with Hips.position tracks, world3d BONES all present,
//   cross-file clips drive the body (hips height stays in 0.5-1.2 m at t=0 and t=0.5).
// Exit 1 on any FAIL. Read-only.
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url';
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder as MD, MeshoptEncoder as ME } from 'meshoptimizer';
await MD.ready; await ME.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MD, 'meshopt.encoder': ME });
const NM = path.resolve('tools/ual/node_modules');
const T = await import(pathToFileURL(NM + '/three/build/three.module.js').href);
const { GLTFLoader } = await import(pathToFileURL(NM + '/three/examples/jsm/loaders/GLTFLoader.js').href);
const { MeshoptDecoder } = await import(pathToFileURL(NM + '/three/examples/jsm/libs/meshopt_decoder.module.js').href);
await MeshoptDecoder.ready;
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const parse = async (f) => { const doc = await io.read(f); doc.getRoot().listTextures().forEach(t => t.dispose()); doc.getRoot().listMaterials().forEach(m => m.dispose()); const b = Buffer.from(await io.writeBinary(doc)); return new Promise((res, rej) => loader.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', res, rej)); };

const NAME = process.argv[2];
if (!NAME) { console.error('usage: validate-char-glb.mjs <name>'); process.exit(2); }
const DIR = process.env.CHAR_DIR || 'public/assets/models/chars';
const JOINTS = ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase', 'Spine02', 'Spine01', 'Spine', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'neck', 'Head', 'head_end', 'headfront'];
const BONES = ['Hips', 'Spine', 'Spine01', 'Spine02', 'neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
let fails = 0;
const check = (ok, label, detail = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + label + (detail ? ' — ' + detail : '')); if (!ok) fails++; };

async function census(f) {
  const doc = await io.read(f); const root = doc.getRoot();
  let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const i = p.getIndices(); tris += i ? i.getCount() / 3 : p.getAttribute('POSITION').getCount() / 3; }
  const joints = root.listSkins().length ? root.listSkins()[0].listJoints().map(j => j.getName()) : [];
  const texMax = Math.max(0, ...root.listTextures().map(t => { const s = t.getSize(); return s ? Math.max(s[0], s[1]) : 0; }));
  return { bytes: fs.statSync(f).size, tris: Math.round(tris), joints, texMax, anims: root.listAnimations().map(a => a.getName()) };
}

const files = { body: `${DIR}/${NAME}.glb`, walk: `${DIR}/${NAME}-walk.glb`, run: `${DIR}/${NAME}-run.glb`, action: `${DIR}/${NAME}-action.glb` };
for (const [kind, f] of Object.entries(files)) {
  if (!fs.existsSync(f)) { check(kind === 'action', `${kind} exists`, f + ' missing' + (kind === 'action' ? ' (optional)' : '')); continue; }
  const c = await census(f);
  check(c.joints.length === 24 && JOINTS.every(j => c.joints.includes(j)), `${kind} 24 realm joints`, c.joints.length + ' joints');
  check(c.bytes <= 5 * 1024 * 1024, `${kind} <=5MB`, (c.bytes / 1024).toFixed(0) + 'KB');
  check(c.texMax <= 2048, `${kind} textures <=2048`, c.texMax + 'px');
  if (kind === 'body') check(c.tris <= 35000, 'body tris <=35000', c.tris + ' tris');
  check(c.anims.length >= 1, `${kind} has a clip`, c.anims.join(','));
}
if (fs.existsSync(files.body)) {
  const body = await parse(files.body);
  const missing = BONES.filter(bn => !body.scene.getObjectByName(bn));
  check(missing.length === 0, 'world3d BONES present', missing.join(','));
  const mixer = new T.AnimationMixer(body.scene);
  for (const kind of ['walk', 'run']) {
    if (!fs.existsSync(files[kind])) continue;
    const g = await parse(files[kind]); const clip = g.animations[0];
    check(clip.tracks.some(t => t.name === 'Hips.position'), `${kind} clip has Hips.position`);
    mixer.stopAllAction(); mixer.clipAction(clip).play();
    let ok = true, detail = '';
    for (const t of [0, 0.5]) {
      mixer.setTime(t * clip.duration); body.scene.updateMatrixWorld(true);
      const hy = new T.Vector3().setFromMatrixPosition(body.scene.getObjectByName('Hips').matrixWorld).y;
      detail += ` t=${t} hipsY=${hy.toFixed(3)}`;
      if (!(hy > 0.5 && hy < 1.2)) ok = false;
    }
    check(ok, `${kind} clip drives body in range`, detail.trim());
  }
}
console.log(fails ? `RESULT: ${fails} FAIL` : 'RESULT: ALL PASS');
process.exit(fails ? 1 : 0);
