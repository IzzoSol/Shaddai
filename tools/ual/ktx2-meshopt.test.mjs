// node tools/ual/ktx2-meshopt.test.mjs — KTX2Loader + MeshoptDecoder wiring (muse/3-ktx2-meshopt, 2026-12-06).
// Pure Node: no WebGL, no browser. The world-ktx2.js module is imported fresh per
// case group (query string = separate module instance, since it holds singletons).
// Run: node tools/ual/ktx2-meshopt.test.mjs  (from the repo root; needs nothing installed)
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log('  ok ', name); };
const fresh = (tag) => import(`../../public/world-ktx2.js?case=${tag}`);

function mockLoaderClass() {
  class FakeGLTFLoader {
    constructor() { this.ktx2Loader = null; this.loadCalls = []; }
    setKTX2Loader(l) { this.ktx2Loader = l; return this; }
    load(url, onLoad) { this.loadCalls.push(url); if (onLoad) onLoad({}); return this; }
  }
  return FakeGLTFLoader;
}
class FakeKTX2Loader {
  constructor() { this.transcoderPath = null; this.supportChecked = false; }
  setTranscoderPath(p) { this.transcoderPath = p; return this; }
  detectSupport(renderer) { this.supportChecked = true; this.renderer = renderer; return this; }
}
const okFactory = () => Promise.resolve({ KTX2Loader: FakeKTX2Loader });
const fakeRenderer = { isWebGLRenderer: true };

// 1. Flag parsing.
await t('ktx2Enabled: ?ktx2=1 on, ?ktx2=0/?/empty off, ?ktx2=10 off', async () => {
  const m = await fresh('flag');
  assert.strictEqual(m.ktx2Enabled('?ktx2=1'), true);
  assert.strictEqual(m.ktx2Enabled('?a=1&ktx2=1&b=2'), true);
  assert.strictEqual(m.ktx2Enabled('?ktx2=0'), false);
  assert.strictEqual(m.ktx2Enabled(''), false);
  assert.strictEqual(m.ktx2Enabled('?ktx2=10'), false);
});

// 2. Flag off: install is a no-op, prototype untouched.
await t('flag off: installKTX2 returns false, prototype.load unchanged', async () => {
  const m = await fresh('off');
  const L = mockLoaderClass();
  const load0 = L.prototype.load;
  assert.strictEqual(m.installKTX2(L, fakeRenderer, '?ktx2=0', okFactory), false);
  assert.strictEqual(L.prototype.load, load0);
  assert.strictEqual(m.getKTX2Loader(), null);
  assert.strictEqual(m.ktx2Ready(), false);
});

// 3. Flag on + working factory: shared loader init, prototype patch attaches it.
await t('flag on: shared KTX2Loader init, transcoder path, detectSupport, load attaches it', async () => {
  const m = await fresh('on');
  const L = mockLoaderClass();
  const p = m.installKTX2(L, fakeRenderer, '?ktx2=1', okFactory);
  assert(p && typeof p.then === 'function', 'install returns a promise when flag is on');
  const loader = await p;
  assert(loader instanceof FakeKTX2Loader, 'resolves to the KTX2Loader');
  assert.strictEqual(loader.transcoderPath, '/vendor/three/addons/libs/basis/');
  assert.strictEqual(loader.supportChecked, true);
  assert.strictEqual(loader.renderer, fakeRenderer);
  assert.strictEqual(m.getKTX2Loader(), loader);
  assert.strictEqual(m.ktx2Ready(), true);
  const inst = new L();
  inst.load('/assets/agents/ZEROX.glb', () => {});
  assert.strictEqual(inst.ktx2Loader, loader, 'patched load() attaches the shared loader');
  assert.deepStrictEqual(inst.loadCalls, ['/assets/agents/ZEROX.glb']);
  assert.strictEqual(m.installKTX2(L, fakeRenderer, '?ktx2=1', okFactory), false, 'second install is a no-op');
});

// 4. Flag on + failing factory: resolves null, plain GLB loads still go through.
await t('flag on + broken transcoder: resolves null, plain loads still work', async () => {
  const m = await fresh('fail');
  const L = mockLoaderClass();
  const loader = await m.installKTX2(L, fakeRenderer, '?ktx2=1', () => Promise.reject(new Error('no wasm')));
  assert.strictEqual(loader, null);
  assert.strictEqual(m.getKTX2Loader(), null);
  const inst = new L();
  let called = false;
  inst.load('/assets/agents/ZEROX.glb', () => { called = true; });
  assert.strictEqual(called, true, 'original load still runs');
  assert.strictEqual(inst.ktx2Loader, null, 'no loader attached when init failed');
});

// 5. world-main.js wiring (source-level: the runtime hook, no browser needed).
await t('world-main.js wires installKTX2 + MeshoptDecoder', async () => {
  const src = fs.readFileSync(path.join(root, 'public', 'world-main.js'), 'utf8');
  assert(src.includes("import { installKTX2 } from '/world-ktx2.js"), 'installKTX2 import present');
  assert(src.includes('installKTX2(GLTFLoader, renderer)'), 'installKTX2 call present');
  const meshoptUses = (src.match(/setMeshoptDecoder\(MeshoptDecoder\)/g) || []).length;
  assert(meshoptUses >= 10, `MeshoptDecoder set on loaders (${meshoptUses} uses)`);
  assert(src.includes("import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'"), 'MeshoptDecoder import present');
});

// 6. Vendored three r180 KTX2 files: present, byte-identical to npm three@0.180.0.
await t('vendored KTX2 files match three@0.180.0 sha256', async () => {
  const expected = {
    'public/vendor/three/addons/loaders/KTX2Loader.js': 'c43052b95310199d50935bdc41fcd0fc347f25eac3b4f0245e6e4de1ef6e1d93',
    'public/vendor/three/addons/utils/WorkerPool.js': '5ac7095fd566bc9ae48376055fd66edf27cb9ebbf9e1269dc206bfd4933ae9eb',
    'public/vendor/three/addons/libs/ktx-parse.module.js': 'f40c491f6c44dde511268121f778a0050e73b1a15fd844c1ae2c78c73213eafc',
    'public/vendor/three/addons/libs/zstddec.module.js': '5cbf818e842628a4464e748594a6deae18ceddda3c2f541e7b3a0ff5fc7611e2',
    'public/vendor/three/addons/math/ColorSpaces.js': 'cc35c01c793cd17ccded7bc8142abffd3ce0d60dd6de8d5d216983bd05aee262',
    'public/vendor/three/addons/libs/basis/basis_transcoder.js': '8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1',
    'public/vendor/three/addons/libs/basis/basis_transcoder.wasm': '6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a',
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const buf = fs.readFileSync(path.join(root, rel));
    assert.strictEqual(createHash('sha256').update(buf).digest('hex'), sha, rel);
  }
  const ktx2 = fs.readFileSync(path.join(root, 'public/vendor/three/addons/loaders/KTX2Loader.js'), 'utf8');
  assert(ktx2.includes('class KTX2Loader'), 'KTX2Loader class present');
  const ktx2mod = fs.readFileSync(path.join(root, 'public/world-ktx2.js'), 'utf8');
  assert(ktx2mod.includes("TRANSCODER_PATH = '/vendor/three/addons/libs/basis/'"), 'transcoder path matches vendored basis dir');
});

console.log(`${pass} passed, 0 failed`);
