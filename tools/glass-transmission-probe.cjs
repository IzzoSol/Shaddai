// Glass transmission probe (2026-12-08): before/after evidence for cheap
// glass (public/world-transit.js, transmission 0 by default, ?glass=hq
// restores 0.6) on the REAL world page (public/SHADDAI-WORLD-3D.html)
// served from this checkout, headless Chromium + SwiftShader = SIM, not a
// device, not live. Adapted from tools/drawcall-instancing-probe.cjs (PR #36).
// One run, stages in order: BEFORE = ?time=0.5&bundle=0&glass=hq
// (transmission on), AFTER-same-scene = same page with transmission toggled
// to 0 in-page (isolates the transmission pass from streaming noise), then
// AFTER-flag = fresh ?time=0.5&bundle=0 load (default cheap glass; census
// must show 0 transmission materials). bundle=0 loads the original source
// scripts: the production server (tools/boot-dist-guard.cjs worldHtml)
// does the same automatically when dist bundles are stale, while this
// probe's static server would otherwise serve the stale minified bundle.
// Per load: wait playable + 25 s settle, freeze the
// game loop, direct renderer.render(scene,camera) per viewpoint, read
// renderer.info. Shadow-map updates frozen (shadow pass excluded).
// Viewpoints: near-forest-edge, far-topdown (same as PR #36 probe).
//   TMPDIR=~/tmp node tools/glass-transmission-probe.cjs [out.json]
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const WT = path.join(__dirname, '..');
const PUBLIC = path.join(WT, 'public');
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome');
const PORT = 3018, CDP_PORT = 9450 + (process.pid % 150);
const outPath = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream' };

const INPAGE = `
window.__dcProbe = (function () {
  var P = window.__w3dDebug, scene = P.scene, camera = P.camera, renderer = P.renderer;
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
    if (!renderAt._shrunk) { renderer.setSize(320, 180, false); renderAt._shrunk = true; }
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
  function census() {
    var mats = new Map(), meshes = 0;
    scene.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (m && m.transmission > 0) { if (!mats.has(m.uuid)) mats.set(m.uuid, { type: m.type, transmission: m.transmission, opacity: m.opacity, roughness: m.roughness, envMapIntensity: m.envMapIntensity, meshes: 0 }); mats.get(m.uuid).meshes++; meshes++; }
      });
    });
    return { transmissionMaterials: mats.size, transmissionMeshes: meshes, detail: Array.from(mats.values()) };
  }
  function setTransmission(v) {
    var n = 0;
    scene.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (m && m.isMeshPhysicalMaterial && m.transmission !== undefined && (m.transmission > 0 || v > 0) && m.opacity === 0.35 && m.roughness === 0.08) { m.transmission = v; m.needsUpdate = true; n++; }
      });
    });
    return n;
  }
  return { views: views, renderAt: renderAt, census: census, setTransmission: setTransmission };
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
  const userData = path.join(os.homedir(), 'tmp', 'chrome-glass-transmission-' + process.pid);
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
    var result = { label: 'SIM (headless Chromium + SwiftShader, real world page, direct renderer.render; shadow updates frozen)', date: new Date().toISOString(), stages: {} };
    async function stage(name, query) {
      await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/SHADDAI-WORLD-3D.html?' + query }, sessionId);
      const t0 = Date.now(); let ok = false;
      while (Date.now() - t0 < 900000) {
        await sleep(5000);
        try { if (await cdp.eval(sessionId, '!!(window.__loadPlayable && window.__w3dDebug && window.WORLD_LAYOUT)', 25000)) { ok = true; break; } } catch (e) {}
        if ((Date.now() - t0) % 60000 < 5000) console.error('[probe] ' + name + ' ' + Math.round((Date.now() - t0) / 1000) + 's waiting playable');
      }
      if (!ok) throw new Error(name + ': world never became playable');
      console.error('[probe] ' + name + ' playable after ' + Math.round((Date.now() - t0) / 1000) + 's, settling 25s');
      await sleep(25000);
      await cdp.eval(sessionId, INPAGE, 600000);
      await sleep(3000);
      const out = { query, census: await cdp.eval(sessionId, 'window.__dcProbe.census()'), views: {} };
      const views = await cdp.eval(sessionId, 'window.__dcProbe.views()');
      for (const v of views) {
        out.views[v.name] = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
        console.error('[probe] ' + name + ' ' + v.name + ' ' + JSON.stringify(out.views[v.name]));
      }
      console.error('[probe] ' + name + ' census ' + JSON.stringify(out.census));
      result.stages[name] = out;
    }
    if (process.env.GLASS_PROBE_ONLY === 'default') {
      await stage('after-default-cheap', 'time=0.5&bundle=0');
      result.pageErrors = errors.slice(0, 8);
      const out0 = JSON.stringify(result, null, 1);
      if (outPath) fs.writeFileSync(outPath, out0);
      console.log(out0);
      ws.close(); process.exitCode = 0; return;
    }
    await stage('before-glass-hq', 'time=0.5&bundle=0&glass=hq');
    // Same-scene toggle: identical streamed assets, only transmission changes.
    const toggled = await cdp.eval(sessionId, 'window.__dcProbe.setTransmission(0)');
    const sameScene = { toggledMeshMaterials: toggled, census: await cdp.eval(sessionId, 'window.__dcProbe.census()'), views: {} };
    for (const v of await cdp.eval(sessionId, 'window.__dcProbe.views()')) {
      sameScene.views[v.name] = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
      console.error('[probe] after-same-scene ' + v.name + ' ' + JSON.stringify(sameScene.views[v.name]));
    }
    result.stages['after-same-scene-toggle'] = sameScene;
    await stage('after-default-cheap', 'time=0.5&bundle=0');
    result.pageErrors = errors.slice(0, 8);
    const out = JSON.stringify(result, null, 1);
    if (outPath) fs.writeFileSync(outPath, out);
    console.log(out);
    ws.close();
    process.exitCode = 0;
    return;
  } catch (e) {
    const partial = { pass: false, error: String(e && e.message || e).slice(0, 600), pageErrors: errors.slice(0, 8), partialResult: (typeof result !== 'undefined' ? result : null) };
    if (outPath) { try { fs.writeFileSync(outPath, JSON.stringify(partial, null, 1)); } catch (e2) {} }
    console.log(JSON.stringify(partial));
    process.exitCode = 1;
    return;
  } finally { try { chrome.kill('SIGKILL'); } catch (e) {} try { srv.close(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 500); }
})();
