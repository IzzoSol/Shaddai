// Draw-call instancing probe (2026-12-08, Slice 2): before/after evidence for
// public/world-drawcall-pass.js (PR #30 merge/atlas/BVH pass + InstancedMesh
// per-biome pass) on the REAL world page (public/SHADDAI-WORLD-3D.html) served
// from this checkout, headless Chromium + SwiftShader = SIM, not a device.
// PR #30's probes targeted __realm-polish-harness.html, which is not on main;
// this probe measures the shipped page instead, at the same two viewpoints:
//   near-forest-edge — Quill Forest edge (WORLD_LAYOUT forest, frac 1.02, ang 0.7)
//   far-topdown      — cam [0,12000,6000] -> origin
// Per view: BEFORE (pass not applied) -> AFTER (apply, render, no sim step
// between captures in the same evaluate) -> CULLED (pass.update + render).
// renderer.info is read after a direct renderer.render(scene,camera) in the
// same synchronous evaluate that positions the camera, so the game loop /
// composer cannot interleave. Breakdown = visible-mesh draw submissions by
// top-level group (frustum culling NOT applied there; renderer.info is truth).
//   TMPDIR=~/tmp node tools/drawcall-instancing-probe.cjs [out.json]
// Env: PASS_OPTS_JSON (extra apply() options), SHOT_DIR (CDP screenshots).
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const WT = path.join(__dirname, '..');
const PUBLIC = path.join(WT, 'public');
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome');
const PORT = 3017, CDP_PORT = 9300 + (process.pid % 150);
const outPath = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream' };

const INPAGE = `
window.__dcProbe = (function () {
  var P = window.__w3dDebug, THREE = P.THREE, scene = P.scene, camera = P.camera, renderer = P.renderer;
  // Freeze the game loop: at SwiftShader frame times a forced render queued
  // behind composer frames takes minutes. One in-flight frame may still run.
  window.requestAnimationFrame = function () { return 0; };
  if (renderer.setAnimationLoop) renderer.setAnimationLoop(null);
  function heightAt(x, z) {
    try { if (P.terrainV4 && P.terrainV4.heightAt) return P.terrainV4.heightAt(x, z) || 0; } catch (e) {}
    try { if (P.terrain && P.terrain.heightAt) return P.terrain.heightAt(x, z) || 0; } catch (e) {}
    return 0;
  }
  function views() {
    var L = window.WORLD_LAYOUT, F = L.biomes.find(function (b) { return b.id === 'forest'; });
    var fe = [F.center[0] + Math.cos(0.7) * F.radius * 1.02, F.center[1] + Math.sin(0.7) * F.radius * 1.02];
    var h = heightAt(fe[0], fe[1]);
    return [
      { name: 'near-forest-edge', cam: [fe[0] + 90, h + 26, fe[1] + 90], tgt: [fe[0], h + 4, fe[1]], fog: [500, 2600] },
      { name: 'far-topdown', cam: [0, 12000, 6000], tgt: [0, 0, 0], fog: [20000, 60000] },
    ];
  }
  function renderAt(v) {
    // SwiftShader: a 900x600 frame of this scene takes minutes. Shrink the
    // drawing buffer (same aspect/frustum, same call count) before forcing.
    if (!renderAt._shrunk) { renderer.setSize(320, 180, false); renderAt._shrunk = true; }
    // Freeze shadow-map updates: counted calls = main + transmission passes,
    // shadow pass excluded (its map is static for a frozen scene). A
    // shadow-enabled forest-edge render measured 3,643 calls on 2026-12-08.
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
    camera.position.set(v.cam[0], v.cam[1], v.cam[2]);
    camera.lookAt(v.tgt[0], v.tgt[1], v.tgt[2]);
    camera.updateMatrixWorld(true);
    if (scene.fog && scene.fog.isFog) { scene.fog.near = v.fog[0]; scene.fog.far = v.fog[1]; }
    renderer.info.reset();
    renderer.render(scene, camera);
    var i = renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  }
  function breakdown() {
    var groups = {}, total = 0;
    function vis(o) { for (var n = o; n; n = n.parent) if (n.visible === false) return false; return true; }
    scene.traverse(function (o) {
      if (!(o.isMesh || o.isPoints || o.isLine) || !vis(o)) return;
      var top = o; while (top.parent && top.parent !== scene) top = top.parent;
      var key = top.name || ('(' + top.type + ')');
      var g = groups[key] || (groups[key] = { draws: 0, meshes: 0, inst: 0, mats: new Set(), dyn: 0, additive: 0, transp: 0 });
      var geo = o.geometry;
      var parts = Array.isArray(o.material) && geo && geo.groups.length ? geo.groups.length : 1;
      g.draws += parts; g.meshes++; if (o.isInstancedMesh) g.inst += o.count;
      if (o.matrixAutoUpdate) g.dyn++;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (!m) return; g.mats.add(m.uuid);
        if (m.blending === 2) g.additive++; if (m.transparent) g.transp++;
      });
      total += parts;
    });
    var rows = Object.keys(groups).map(function (k) {
      var g = groups[k];
      return { group: k, draws: g.draws, meshes: g.meshes, instances: g.inst, materials: g.mats.size, autoMatrix: g.dyn, additive: g.additive, transparent: g.transp };
    }).sort(function (a, b) { return b.draws - a.draws; });
    return { visibleDrawSubmissions: total, groups: rows.length, top: rows.slice(0, 25) };
  }
  return { views: views, renderAt: renderAt, breakdown: breakdown,
    fogType: scene.fog ? (scene.fog.isFogExp2 ? 'FogExp2' : scene.fog.isFog ? 'Fog' : 'other') : 'none' };
})();
'installed'`;

async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error('GET ' + url + ' -> ' + r.status); return r.json(); }
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = []; ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } else if (m.method) this.handlers.forEach(h => h(m)); }; }
  onEvent(h) { this.handlers.push(h); }
  send(method, params, sessionId) { return new Promise((res, rej) => { const id = ++this.id; this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params: params || {}, sessionId })); }); }
  async eval(sessionId, expr, timeoutMs) {
    const t = timeoutMs || 120000;
    return Promise.race([
      (async () => { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId); if (r.exceptionDetails) throw new Error('eval exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result && r.result.value; })(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('eval timeout ' + t + 'ms')), t)),
    ]);
  }
}

(async () => {
  if (!fs.existsSync(CHROME)) { console.log(JSON.stringify({ pass: false, error: 'NO CHROME at ' + CHROME })); process.exitCode = 2; return; }
  const srv = http.createServer((req, res) => {
    try {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const fp = path.join(PUBLIC, url === '/' ? 'SHADDAI-WORLD-3D.html' : url);
      if (!fp.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
      fs.readFile(fp, (e, data) => { if (e) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(data); });
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((res, rej) => { srv.on('error', rej); srv.listen(PORT, '127.0.0.1', res); });
  const userData = path.join(os.homedir(), 'tmp', 'chrome-drawcall-instancing');
  fs.mkdirSync(userData, { recursive: true });
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars', '--window-size=480,270', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + userData, 'about:blank'], { stdio: 'ignore', env: { ...process.env, TMPDIR: path.join(os.homedir(), 'tmp') } });
  const errors = [];
  try {
    let version = null;
    for (let i = 0; i < 60 && !version; i++) { try { version = await getJson('http://127.0.0.1:' + CDP_PORT + '/json/version'); } catch (e) { await sleep(500); } }
    if (!version) throw new Error('chrome CDP endpoint never came up');
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new CDP(ws);
    cdp.onEvent(m => { if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 300)); });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 270, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/SHADDAI-WORLD-3D.html?time=0.5' }, sessionId);
    const t0 = Date.now(); let ok = false;
    while (Date.now() - t0 < 900000) {
      await sleep(5000);
      try { if (await cdp.eval(sessionId, '!!(window.__loadPlayable && window.__w3dDebug && window.WORLD_LAYOUT)', 25000)) { ok = true; break; } } catch (e) {}
      if ((Date.now() - t0) % 60000 < 5000) console.error('[probe] ' + Math.round((Date.now() - t0) / 1000) + 's waiting playable');
    }
    if (!ok) throw new Error('world never became playable');
    console.error('[probe] playable after ' + Math.round((Date.now() - t0) / 1000) + 's, settling 25s');
    await sleep(25000); // assets keep streaming after playable; settle first
    await cdp.eval(sessionId, INPAGE, 600000);
    await sleep(3000); // let any in-flight loop frame finish after the freeze
    const shot = async (name) => {
      if (!process.env.SHOT_DIR) return;
      fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
      const s = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.writeFileSync(path.join(process.env.SHOT_DIR, name + '.png'), Buffer.from(s.data, 'base64'));
    };
    const result = { label: 'SIM (headless Chromium + SwiftShader, real world page, direct renderer.render)', date: new Date().toISOString(), views: {} };
    result.fogType = await cdp.eval(sessionId, 'window.__dcProbe.fogType');
    const views = await cdp.eval(sessionId, 'window.__dcProbe.views()');
    for (const v of views) {
      result.views[v.name] = { view: v, before: await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000) };
      await shot(v.name + '-BEFORE');
      console.error('[probe] ' + v.name + ' BEFORE ' + JSON.stringify(result.views[v.name].before));
    }
    result.breakdownBefore = await cdp.eval(sessionId, 'window.__dcProbe.breakdown()');
    console.error('[probe] breakdownBefore ' + JSON.stringify(result.breakdownBefore).slice(0, 1200));
    // Load pass + BVH + BufferGeometryUtils. Stage 1: merge-only
    // (instancing:false — PR #30 behaviour + attribute-normalisation fix).
    // Stage 2: dispose, re-apply full (merge + per-biome instancing).
    const passOpts = process.env.PASS_OPTS_JSON || '{}';
    const applyExpr = (extra) => `(async () => {
      if (!window.__dcDeps) {
        const [bgu, bvh] = await Promise.all([
          import('/vendor/three/addons/utils/BufferGeometryUtils.js'),
          import('/vendor/three-mesh-bvh.js'),
        ]);
        const src = await (await fetch('/world-drawcall-pass.js')).text();
        (0, eval)(src);
        window.__dcDeps = { bgu, bvh };
      }
      const P = window.__w3dDebug;
      const t0 = performance.now();
      window.__dcPass = window.WorldDrawcallPass.apply(Object.assign({
        THREE: P.THREE, scene: P.scene, camera: P.camera,
        mergeGeometries: window.__dcDeps.bgu.mergeGeometries, BVH: window.__dcDeps.bvh,
        biomes: (window.WORLD_LAYOUT && window.WORLD_LAYOUT.biomes) || [],
      }, ${passOpts}, ${extra}));
      return { ms: Math.round(performance.now() - t0), stats: window.__dcPass.stats() };
    })()`;
    result.applyMergeOnly = await cdp.eval(sessionId, applyExpr('{ instancing: false }'), 600000);
    console.error('[probe] applyMergeOnly ' + JSON.stringify(result.applyMergeOnly).slice(0, 800));
    for (const v of views) {
      result.views[v.name].mergeOnly = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
      console.error('[probe] ' + v.name + ' MERGE-ONLY ' + JSON.stringify(result.views[v.name].mergeOnly));
    }
    await cdp.eval(sessionId, 'window.__dcPass.dispose(); "disposed"', 120000);
    result.apply = await cdp.eval(sessionId, applyExpr('{}'), 600000);
    console.error('[probe] apply ' + JSON.stringify(result.apply).slice(0, 1200));
    for (const v of views) {
      result.views[v.name].after = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
      await shot(v.name + '-AFTER');
      result.views[v.name].culled = await cdp.eval(sessionId, `(() => { const hidden = window.__dcPass.update(0, window.__w3dDebug.camera); const info = window.__dcProbe.renderAt(${JSON.stringify(v)}); return Object.assign({ hidden }, info); })()`, 600000);
      await shot(v.name + '-CULLED');
      console.error('[probe] ' + v.name + ' AFTER ' + JSON.stringify(result.views[v.name].after) + ' CULLED ' + JSON.stringify(result.views[v.name].culled));
    }
    result.breakdownAfter = await cdp.eval(sessionId, 'window.__dcProbe.breakdown()');
    result.pageErrors = errors.slice(0, 8);
    const out = JSON.stringify(result, null, 1);
    if (outPath) fs.writeFileSync(outPath, out);
    console.log(out);
    ws.close();
    process.exitCode = 0;
    return;
  } catch (e) {
    console.log(JSON.stringify({ pass: false, error: String(e && e.message || e).slice(0, 600), pageErrors: errors.slice(0, 8) }));
    process.exitCode = 1;
    return;
  } finally { try { chrome.kill('SIGKILL'); } catch (e) {} try { srv.close(); } catch (e) {} }
})();
