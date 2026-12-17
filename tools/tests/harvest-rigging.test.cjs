'use strict';
/**
 * tools/tests/harvest-rigging.test.cjs — rig validation helpers audit.
 * Covers public/harvest/harvest-rigging.js: pure weight/quaternion helpers,
 * synthetic GLBs (good rig, bad weight sum, missing toe, frozen walk leg),
 * and a real audit of the 15 shipped full-body characters (7 council agents
 * + 8 forge finals), including the PIKADON leg checks.
 * Run: node tools/tests/harvest-rigging.test.cjs
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const rig = require(path.join(ROOT, 'public/harvest/harvest-rigging.js'));
let MeshoptDecoder; try { ({ MeshoptDecoder } = require('meshoptimizer')); } catch { MeshoptDecoder = require(path.join(ROOT, 'public/vendor/meshopt_decoder.js')); } // shipped decoder; no false-green SKIP

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

// --- synthetic GLB builder ---------------------------------------------------
function buildGlb(mutate) {
  const binParts = [], bufferViews = [], accessors = [];
  let binLen = 0;
  function addAccessor(typed, type, componentType, normalized) {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { binParts.push(Buffer.alloc(pad)); binLen += pad; }
    bufferViews.push({ buffer: 0, byteOffset: binLen, byteLength: bytes.length });
    binParts.push(bytes); binLen += bytes.length;
    const nComp = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const acc = { bufferView: bufferViews.length - 1, componentType, count: typed.length / nComp, type };
    if (normalized) acc.normalized = true;
    if (type === 'SCALAR') { acc.min = [Math.min(...typed)]; acc.max = [Math.max(...typed)]; }
    accessors.push(acc);
    return accessors.length - 1;
  }
  const quatX = (deg) => { const a = deg * Math.PI / 360; return [Math.sin(a), 0, 0, Math.cos(a)]; };
  const positions = new Float32Array([
    0, 1.0, 0, 0.12, 0.8, 0, 0.13, 0.5, 0, 0.14, 0.1, 0, 0.15, 0.02, 0.15,
    -0.12, 0.8, 0, -0.13, 0.5, 0, -0.14, 0.1, 0, -0.15, 0.02, 0.15, 0, 1.5, 0
  ]);
  const jointRows = [[0], [1], [2], [3], [4], [5], [6], [7], [8], [10]];
  const joints = new Uint8Array(jointRows.flatMap((r) => [r[0], 0, 0, 0]));
  const weightRows = jointRows.map(() => [255, 0, 0, 0]);
  if (mutate === 'bad-weights') weightRows[1] = [128, 0, 0, 0];
  const weights = new Uint8Array(weightRows.flat());
  const ibm = new Float32Array(11 * 16);
  for (let i = 0; i < 11; i++) { ibm[i * 16] = 1; ibm[i * 16 + 5] = 1; ibm[i * 16 + 10] = 1; ibm[i * 16 + 15] = 1; }

  const posAcc = addAccessor(positions, 'VEC3', 5126);
  const jointAcc = addAccessor(joints, 'VEC4', 5121);
  const weightAcc = addAccessor(weights, 'VEC4', 5121, true);
  const ibmAcc = addAccessor(ibm, 'MAT4', 5126);

  const legNodes = [2, 3, 4, 5, 6, 7, 8, 9];
  function clip(name, swingDeg) {
    const times = addAccessor(new Float32Array([0, 0.5, 1]), 'SCALAR', 5126);
    const samplers = [], channels = [];
    const hipsOut = addAccessor(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 'VEC3', 5126);
    samplers.push({ input: times, output: hipsOut, interpolation: 'LINEAR' });
    channels.push({ sampler: 0, target: { node: 1, path: 'translation' } });
    legNodes.forEach((node, i) => {
      const mid = mutate === 'frozen-walk' && name === 'walk' ? quatX(0) : quatX(swingDeg * (1 - (i % 4) * 0.15));
      const out = addAccessor(new Float32Array([...quatX(0), ...mid, ...quatX(0)]), 'VEC4', 5126);
      samplers.push({ input: times, output: out, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path: 'rotation' } });
    });
    return { name, samplers, channels };
  }

  const toeName = mutate === 'missing-toe' ? 'LeftEnd' : 'LeftToeBase';
  const json = {
    asset: { version: '2.0' },
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Armature', children: [1, 12] },
      { name: 'Hips', translation: [0, 1, 0], children: [2, 6, 10] },
      { name: 'LeftUpLeg', translation: [0.1, -0.1, 0], children: [3] },
      { name: 'LeftLeg', translation: [0, -0.44, 0], children: [4] },
      { name: 'LeftFoot', translation: [0, -0.43, 0], children: [5] },
      { name: toeName, translation: [0, -0.09, 0.12] },
      { name: 'RightUpLeg', translation: [-0.1, -0.1, 0], children: [7] },
      { name: 'RightLeg', translation: [0, -0.44, 0], children: [8] },
      { name: 'RightFoot', translation: [0, -0.43, 0], children: [9] },
      { name: 'RightToeBase', translation: [0, -0.09, 0.12] },
      { name: 'Spine', translation: [0, 0.2, 0], children: [11] },
      { name: 'Head', translation: [0, 0.3, 0] },
      { name: 'Body', mesh: 0, skin: 0 }
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: posAcc, JOINTS_0: jointAcc, WEIGHTS_0: weightAcc } }] }],
    skins: [{ joints: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], inverseBindMatrices: ibmAcc }],
    animations: [clip('idle', 1), clip('walk', 30), clip('run', 45)],
    buffers: [{ byteLength: binLen }],
    bufferViews, accessors
  };
  json.buffers[0].byteLength = binLen;
  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const binBuf = Buffer.concat(binParts);
  const binPad = (4 - (binBuf.length % 4)) % 4;
  const total = 12 + 8 + jsonBuf.length + jsonPad + 8 + binBuf.length + binPad;
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length + jsonPad, 12); out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20); out.fill(0x20, 20 + jsonBuf.length, 20 + jsonBuf.length + jsonPad);
  const binStart = 20 + jsonBuf.length + jsonPad;
  out.writeUInt32LE(binBuf.length + binPad, binStart); out.writeUInt32LE(0x004e4942, binStart + 4);
  binBuf.copy(out, binStart + 8);
  return new Uint8Array(out);
}
const SYNTH_OPTS = { expectedJointCount: 11 };

// --- pure helpers -------------------------------------------------------------
test('normalizeWeights rescales to a unit sum and zeroes an empty row', () => {
  assert.deepStrictEqual(rig.normalizeWeights([2, 2]), [0.5, 0.5]);
  assert.deepStrictEqual(rig.normalizeWeights([0, 0]), [0, 0]);
  assert.ok(Math.abs(rig.weightSumDeviation([0.25, 0.75])) < 1e-9);
});

test('quatAngleDeg measures rotation distance', () => {
  assert.ok(Math.abs(rig.quatAngleDeg([0, 0, 0, 1], [0, 0, 0, 1])) < 1e-6);
  const a = Math.PI / 4;
  assert.ok(Math.abs(rig.quatAngleDeg([0, 0, 0, 1], [Math.sin(a), 0, 0, Math.cos(a)]) - 90) < 1e-6);
});

test('summarizeWeightRows flags bad sums, range errors, and excess influences', () => {
  const good = rig.summarizeWeightRows([[0, 1], [1]], [[0.5, 0.5], [1]], 2);
  assert.strictEqual(good.badWeightSumVertices, 0);
  const bad = rig.summarizeWeightRows([[0], [7], [0, 1, 0, 1, 0]], [[0.5], [1], [0.2, 0.2, 0.2, 0.2, 0.2]], 2);
  assert.strictEqual(bad.badWeightSumVertices, 1);
  assert.strictEqual(bad.outOfRangeJoints, 1);
  assert.strictEqual(bad.overInfluenceVertices, 1);
});

// --- synthetic GLBs -------------------------------------------------------------
test('parseGlb rejects non-GLB bytes', () => {
  assert.throws(() => rig.parseGlb(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])), /bad magic/);
});

test('synthetic good rig passes with complete leg facts', () => {
  const r = rig.validateRig(buildGlb(), SYNTH_OPTS);
  assert.deepStrictEqual(r.errors, [], JSON.stringify(r.errors));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.facts.skins[0].jointCount, 11);
  assert.strictEqual(r.facts.weights.vertices, 10);
  assert.ok(r.facts.legs.left.segments.thighToshin > 0.4);
  const walk = r.facts.clips.find((c) => c.name === 'walk');
  assert.ok(walk.legMotion['left.thigh'].swingDeg > 20, 'walk thigh swing ' + walk.legMotion['left.thigh'].swingDeg);
});

test('synthetic bad weight sum fails with WEIGHT_SUM', () => {
  const r = rig.validateRig(buildGlb('bad-weights'), SYNTH_OPTS);
  assert.strictEqual(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'WEIGHT_SUM'), JSON.stringify(r.errors));
});

test('synthetic missing toe fails with LEG_CHAIN_MISSING', () => {
  const r = rig.validateRig(buildGlb('missing-toe'), SYNTH_OPTS);
  assert.strictEqual(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'LEG_CHAIN_MISSING'), JSON.stringify(r.errors));
});

test('synthetic frozen walk leg warns with LEG_FROZEN', () => {
  const r = rig.validateRig(buildGlb('frozen-walk'), SYNTH_OPTS);
  assert.ok(r.warnings.some((w) => w.code === 'LEG_FROZEN'), JSON.stringify(r.warnings));
});

// --- real characters -------------------------------------------------------------
async function main() {
  await MeshoptDecoder.ready;
  const opts = { meshoptDecoder: MeshoptDecoder };
  const council = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON'];
  const forge = fs.readdirSync(path.join(ROOT, 'public/assets/forge-models')).filter((n) => n.endsWith('-final.glb')).sort();
  const files = council.map((c) => ({ label: c, file: path.join(ROOT, 'public/assets/agents', c + '.glb') }))
    .concat(forge.map((n) => ({ label: n.replace('-final.glb', ''), file: path.join(ROOT, 'public/assets/forge-models', n) })));

  test('15 shipped characters: 24 joints, clean weights, complete legs', () => {
    assert.strictEqual(files.length, 15, 'character count ' + files.length);
    files.forEach(({ label, file }) => {
      const r = rig.validateRig(fs.readFileSync(file), opts);
      console.log('       ' + label + ': errors=' + r.errors.length + ' warnings=' + r.warnings.length +
        (r.warnings.length ? ' [' + [...new Set(r.warnings.map((w) => w.code))].join(',') + ']' : '') +
        ' verts=' + (r.facts.weights && r.facts.weights.vertices) +
        ' maxDev=' + (r.facts.weights && r.facts.weights.maxWeightDeviation.toFixed(4)));
      assert.deepStrictEqual(r.errors, [], label + ' ' + JSON.stringify(r.errors.slice(0, 3)));
      assert.strictEqual(r.facts.skins[0].jointCount, 24, label + ' joint count');
      assert.ok(r.facts.weights.vertices > 1000, label + ' skinned vertices');
      assert.ok(r.facts.legs.left.joints.toe && r.facts.legs.right.joints.toe, label + ' toes');
    });
  });

  test('PIKADON leg audit: chains, weight mass, locomotion swing recorded', () => {
    const r = rig.validateRig(fs.readFileSync(path.join(ROOT, 'public/assets/agents/PIKADON.glb')), opts);
    assert.strictEqual(r.ok, true, JSON.stringify(r.errors.slice(0, 3)));
    const skinJoints = r.facts.skins[0].jointNames;
    ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'].forEach((name) => {
      const slot = skinJoints.indexOf(name);
      assert.ok(slot >= 0, name + ' in skin');
      assert.ok(r.facts.weights.jointMass[slot] > 0, name + ' carries skin weight');
      assert.ok(r.facts.weights.jointDominantVertices[slot] > 0, name + ' dominates vertices');
    });
    ['walk', 'run'].forEach((clipName) => {
      const clip = r.facts.clips.find((c) => c.name === clipName);
      assert.ok(clip, clipName + ' clip facts');
      ['left.thigh', 'left.shin', 'right.thigh', 'right.shin'].forEach((key) => {
        assert.ok(clip.legMotion[key], clipName + ' ' + key + ' motion recorded');
        assert.ok(clip.legMotion[key].swingDeg > 2, clipName + ' ' + key + ' swing ' + clip.legMotion[key].swingDeg);
      });
    });
    console.log('       PIKADON warnings: ' + (r.warnings.map((w) => w.code).join(',') || 'none'));
  });

  test('compressed GLB without a decoder fails closed, never passes', () => {
    const r = rig.validateRig(fs.readFileSync(path.join(ROOT, 'public/assets/agents/PIKADON.glb')), {});
    assert.strictEqual(r.ok, false);
    assert.ok(r.errors.some((e) => e.code === 'DECODE_UNAVAILABLE'), JSON.stringify(r.errors.slice(0, 3)));
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
