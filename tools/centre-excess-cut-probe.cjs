// Centre excess cut probe (2026-12-08): before/after evidence on the REAL
// world page (public/SHADDAI-WORLD-3D.html) served from this checkout,
// headless Chromium + SwiftShader = headless capture of the actual built
// realm, NOT a device, NOT a live deploy. Adapted from
// tools/glass-transmission-probe.cjs. Stages: BEFORE = ?time=0.5&bundle=0&
// excess=1 (excess restored), AFTER = ?time=0.5&bundle=0 (default cut).
// bundle=0 loads original source scripts (static server would otherwise
// serve the stale minified bundle). Per load: wait playable + 25 s settle,
// census the scene, freeze the game loop, direct renderer.render at the
// centre and duplicate-bazaar viewpoints, screenshot each.
//   TMPDIR=~/tmp node tools/centre-excess-cut-probe.cjs <out-dir>
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const WT = path.join(__dirname, '..');
const PUBLIC = path.join(WT, 'public');
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome');
const PORT = 3019, CDP_PORT = 9600 + (process.pid % 150);
const outDir = process.argv[2] || path.join(os.homedir(), 'tmp', 'centre-excess-cut-captures');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream' };

const INPAGE = `
window.__ceProbe = (function () {
  var P = window.__w3dDebug, scene = P.scene, camera = P.camera, renderer = P.renderer;
  function census() {
    var phTotal = 0, phVisible = 0, dupVisible = 0, dupTotal = 0, beams = 0;
    var v = new (camera.position.constructor)();
    scene.traverse(function (o) {
      if (o.userData && o.userData.isPlaceholder) { phTotal++; if (o.visible) phVisible++; }
      if (!o.isMesh) return;
      o.getWorldPosition(v);
      var dx = v.x - (-100), dz = v.z - 100;
      if (dx * dx + dz * dz < 40 * 40 && v.y < 25) { dupTotal++; if (o.visible) dupVisible++; }
      var m = o.material;
      if (m && m.blending === 2 && o.geometry && o.geometry.type === 'CylinderGeometry' && m.opacity > 0) beams++;
    });
    var news = null;
    document.querySelectorAll('.lbl').forEach(function (el) {
      if ((el.textContent || '').indexOf('SHADDAI NEWS') >= 0) news = { display: el.style.display || '(default)', text: el.textContent.slice(0, 60) };
    });
    var banner = null;
    document.querySelectorAll('div').forEach(function (el) {
      var t = (el.textContent || '').trim();
      if (/^(error|failed|crash)/i.test(t) && t.length < 200 && el.children.length === 0) banner = t.slice(0, 160);
    });
    return {
      placeholdersTotal: phTotal, placeholdersVisible: phVisible,
      dupBazaarMeshesTotal: dupTotal, dupBazaarMeshesVisible: dupVisible,
      additiveBeamMeshesOpacityGt0: beams,
      hubMonument: !!(window.__hubMonument && window.__hubMonument.group),
      hubCentre: window.__hubMonument ? [window.__hubMonument.cx, window.__hubMonument.cz] : null,
      newsLabel: news, errorBannerText: banner,
    };
  }
  function freeze() {
    window.requestAnimationFrame = function () { return 0; };
    if (renderer.setAnimationLoop) renderer.setAnimationLoop(null);
    return 'frozen';
  }
  function shoot(cam, tgt) {
    var sp = document.getElementById('spawnPicker');
    if (sp) sp.style.display = 'none';
    document.querySelectorAll('div').forEach(function (el) {
      var r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (cs.position === 'fixed' && r.width > innerWidth * 0.8 && r.height > innerHeight * 0.8) el.style.display = 'none';
    });
    renderer.setSize(960, 540, false);
    camera.aspect = 960 / 540; camera.updateProjectionMatrix();
    camera.position.set(cam[0], cam[1], cam[2]);
    camera.lookAt(tgt[0], tgt[1], tgt[2]);
    camera.updateMatrixWorld(true);
    if (scene.fog && scene.fog.isFog) { scene.fog.near = 800; scene.fog.far = 6000; }
    renderer.info.reset();
    renderer.render(scene, camera);
    var i = renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles };
  }
  return { census: census, freeze: freeze, shoot: shoot };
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
  fs.mkdirSync(outDir, { recursive: true });
  const srv = http.createServer((req, res) => {
    try {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const fp = path.join(PUBLIC, url === '/' ? 'SHADDAI-WORLD-3D.html' : url);
      if (!fp.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
      fs.readFile(fp, (e, data) => { if (e) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(data); });
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((res, rej) => { srv.on('error', rej); srv.listen(PORT, '127.0.0.1', res); });
  const userData = path.join(os.homedir(), 'tmp', 'chrome-centre-excess-' + process.pid);
  fs.mkdirSync(userData, { recursive: true });
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--mute-audio', '--hide-scrollbars', '--window-size=960,540', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + userData, 'about:blank'], { stdio: 'ignore', env: { ...process.env, TMPDIR: path.join(os.homedir(), 'tmp') } });
  const errors = [];
  var result = { label: 'headless capture of actual built realm (Chromium + SwiftShader, real world page; not device, not live deploy)', date: new Date().toISOString(), stages: {} };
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false }, sessionId);
    async function stage(name, query) {
      const errBefore = errors.length;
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
      const census = await cdp.eval(sessionId, 'window.__ceProbe.census()', 600000);
      console.error('[probe] ' + name + ' census ' + JSON.stringify(census));
      const c = census.hubCentre || [0, 0];
      const views = [
        { name: 'centre', cam: [c[0] + 430, 95, c[1] + 430], tgt: [c[0], 35, c[1]] },
        { name: 'dup-bazaar', cam: [-100 + 170, 150, 100 + 170], tgt: [-100, 2, 100] },
      ];
      const shots = {};
      await cdp.eval(sessionId, 'window.__ceProbe.freeze()', 60000);
      await sleep(3000);
      for (const v of views) {
        shots[v.name] = await cdp.eval(sessionId, `window.__ceProbe.shoot(${JSON.stringify(v.cam)},${JSON.stringify(v.tgt)})`, 600000);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        const fp = path.join(outDir, name + '-' + v.name + '.png');
        fs.writeFileSync(fp, Buffer.from(shot.data, 'base64'));
        shots[v.name].file = fp;
        console.error('[probe] ' + name + ' ' + v.name + ' ' + JSON.stringify(shots[v.name]));
      }
      result.stages[name] = { query, census, shots, pageErrors: errors.slice(errBefore, errBefore + 8) };
    }
    await stage('before-excess1', 'time=0.5&bundle=0&excess=1');
    await stage('after-default-cut', 'time=0.5&bundle=0');
    fs.writeFileSync(path.join(outDir, 'probe-result.json'), JSON.stringify(result, null, 1));
    console.log(JSON.stringify(result, null, 1));
    ws.close();
    process.exitCode = 0;
    return;
  } catch (e) {
    const partial = { pass: false, error: String(e && e.message || e).slice(0, 600), pageErrors: errors.slice(0, 8), partialResult: result };
    try { fs.writeFileSync(path.join(outDir, 'probe-result.json'), JSON.stringify(partial, null, 1)); } catch (e2) {}
    console.log(JSON.stringify(partial));
    process.exitCode = 1;
    return;
  } finally { try { chrome.kill('SIGKILL'); } catch (e) {} try { srv.close(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 500); }
})();
