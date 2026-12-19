// LOD + far-culling probe (2026-12-08, Izzo slice 2 of 4): before/after
// evidence for public/world-lod-culling.js (THREE.LOD 0/120/320 m + <2px
// speck) on the REAL world page, headless Chromium + SwiftShader = SIM.
// Adapted from tools/glass-transmission-probe.cjs (PR #40) / PR #36 probe.
// One load, ?time=0.5&bundle=0&lod=0 (boot wiring off; bundle=0 = original
// source scripts as production guard serves when dist is stale):
// playable + 25 s settle, transmission toggled OFF in-scene first so the
// baseline is main + slice-1 glass-off state, render BEFORE at both
// viewpoints, distance-band census, then load + apply the LOD module with
// the game loop still running (real motion exclusion), freeze loop,
// lod.update() per viewpoint camera, render AFTER, then dispose() and
// render RESTORED. Direct renderer.render, renderer.info, shadow frozen.
// Speck cull evaluated at the 480x270 probe viewport height.
//   TMPDIR=~/tmp node tools/lod-far-culling-probe.cjs [out.json]
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const WT = path.join(__dirname, '..');
const PUBLIC = path.join(WT, 'public');
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome');
const PORT = 3020, CDP_PORT = 9450 + (process.pid % 150);
const outPath = process.argv[2] || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream' };

const INPAGE = `
window.__dcProbe = (function () {
  var P = window.__w3dDebug, scene = P.scene, camera = P.camera, renderer = P.renderer, THREE = P.THREE;
  function freeze(){ window.requestAnimationFrame = function () { return 0; };
    if (renderer.setAnimationLoop) renderer.setAnimationLoop(null); }
  var U = 7/1.8;
  function heightAt(x,z){ try{ if(P.terrainV4&&P.terrainV4.heightAt) return P.terrainV4.heightAt(x,z)||0; }catch(e){} return 0; }
  function views(){ var L=window.WORLD_LAYOUT, F=L.biomes.find(function(b){return b.id==='forest';});
    var fe=[F.center[0]+Math.cos(0.7)*F.radius*1.02, F.center[1]+Math.sin(0.7)*F.radius*1.02]; var h=heightAt(fe[0],fe[1]);
    return [ {name:'near-forest-edge',cam:[fe[0]+90,h+26,fe[1]+90],tgt:[fe[0],h+4,fe[1]],fog:[500,2600]},
             {name:'far-topdown',cam:[0,12000,6000],tgt:[0,0,0],fog:[20000,60000]} ]; }
  function renderAt(v){ if(!renderAt._s){renderer.setSize(320,180,false);renderAt._s=true;}
    renderer.shadowMap.autoUpdate=false; renderer.shadowMap.needsUpdate=false;
    camera.position.set(v.cam[0],v.cam[1],v.cam[2]); camera.lookAt(v.tgt[0],v.tgt[1],v.tgt[2]); camera.updateMatrixWorld(true);
    if (window.__lodInstance) window.__lodInstance.update();
    renderer.info.reset(); renderer.render(scene,camera); var i=renderer.info;
    return {calls:i.render.calls,triangles:i.render.triangles,geometries:i.memory.geometries,textures:i.memory.textures}; }
  function setTransmission(v){ var n=0; scene.traverse(function(o){ if(!o.isMesh)return;
    (Array.isArray(o.material)?o.material:[o.material]).forEach(function(m){ if(m&&m.isMeshPhysicalMaterial&&m.transmission>0){m.transmission=v;m.needsUpdate=true;n++;} }); }); return n; }
  function tris(o){ var g=o.geometry; if(!g||!g.attributes.position) return 0;
    var t=(g.index?g.index.count:g.attributes.position.count)/3; if(o.isInstancedMesh) t*=o.count; return t; }
  function census(v){
    camera.position.set(v.cam[0],v.cam[1],v.cam[2]); camera.lookAt(v.tgt[0],v.tgt[1],v.tgt[2]); camera.updateMatrixWorld(true);
    var frustum=new THREE.Frustum(), pm=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pm);
    var bands={}, tops={}, kinds={};
    function add(map,k,t){ var e=map[k]||(map[k]={n:0,tris:0}); e.n++; e.tris+=Math.round(t); }
    scene.traverse(function(o){
      if(!o.isMesh&&!o.isPoints&&!o.isLine&&!o.isSprite) return;
      for(var a=o;a;a=a.parent) if(!a.visible) return;
      if(o.layers.mask!==1){ add(kinds,'layer!=1',tris(o)); return; }
      var g=o.geometry; if(!g) return;
      if(o.isInstancedMesh){ if(!o.boundingSphere) o.computeBoundingSphere(); }
      else if(g&&!g.boundingSphere) g.computeBoundingSphere();
      var bs=o.isInstancedMesh?o.boundingSphere:(g&&g.boundingSphere); if(!bs) return;
      var sph=bs.clone().applyMatrix4(o.matrixWorld);
      if(o.frustumCulled!==false && !frustum.intersectsSphere(sph)) return;
      var d=Math.max(0,camera.position.distanceTo(sph.center)-sph.radius)/U; // metres to surface
      var band=d<120?'<120m':(d<320?'120-320m':'>320m');
      var rM=sph.radius/U;
      var kind=o.isSkinnedMesh?'skinned':o.isInstancedMesh?'instanced':o.isPoints?'points':o.isLine?'line':o.isSprite?'sprite':'mesh';
      var mat=Array.isArray(o.material)?o.material[0]:o.material;
      var transp=mat&&(mat.transparent||mat.blending!==THREE.NormalBlending)?'|transp':'';
      var fc=o.frustumCulled===false?'|fc=false':'';
      add(bands,band+' '+kind+transp+fc,tris(o));
      add(bands,band+' radius'+(rM<2?'<2m':rM<8?'2-8m':rM<30?'8-30m':'>30m'),tris(o));
      var top=o; while(top.parent&&top.parent!==scene) top=top.parent;
      add(tops,(top.name||top.type)+' ['+band+']',tris(o));
    });
    function top(map,n){ return Object.keys(map).map(function(k){return [k,map[k].n,map[k].tris];}).sort(function(a,b){return b[2]-a[2];}).slice(0,n); }
    return {bands:top(bands,60), topsByTris:top(tops,25)};
  }
  function applyLod(){ return new Promise(function(res,rej){
      var sc=document.createElement('script'); sc.src='/world-lod-culling.js';
      sc.onload=function(){ try{
        window.__lodInstance=window.WorldLodCulling.create({THREE:THREE,scene:scene,camera:camera,renderer:renderer,unitsPerMeter:U});
        if(!window.__lodInstance) return rej(new Error('create returned null'));
        window.__lodInstance.apply().then(res,rej);
      }catch(e){ rej(e); } };
      sc.onerror=function(){ rej(new Error('lod script 404')); };
      document.head.appendChild(sc); }); }
  function disposeLod(){ var st=window.__lodInstance?window.__lodInstance.dispose():null; window.__lodInstance=null; return st; }
  return {views:views,renderAt:renderAt,setTransmission:setTransmission,census:census,freeze:freeze,applyLod:applyLod,disposeLod:disposeLod};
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
  const userData = path.join(os.homedir(), 'tmp', 'chrome-lod-culling-' + process.pid);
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
      const toggled = await cdp.eval(sessionId, 'window.__dcProbe.setTransmission(0)');
      const views = await cdp.eval(sessionId, 'window.__dcProbe.views()');
      const out = { query, baseline: 'main + transmission toggled off in-scene (slice-1 glass-off state), lod boot off via ?lod=0', transmissionToggledOff: toggled, before: {}, census: {}, after: {}, restored: {} };
      for (const v of views) {
        out.before[v.name] = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
        console.error('[probe] before ' + v.name + ' ' + JSON.stringify(out.before[v.name]));
        out.census[v.name] = await cdp.eval(sessionId, `window.__dcProbe.census(${JSON.stringify(v)})`, 600000);
      }
      out.lodStats = await cdp.eval(sessionId, 'window.__dcProbe.applyLod()', 600000);
      console.error('[probe] lodStats ' + JSON.stringify(out.lodStats));
      await cdp.eval(sessionId, 'window.__dcProbe.freeze()');
      await sleep(1000);
      for (const v of views) {
        out.after[v.name] = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
        console.error('[probe] after ' + v.name + ' ' + JSON.stringify(out.after[v.name]));
      }
      out.disposeStats = await cdp.eval(sessionId, 'window.__dcProbe.disposeLod()');
      for (const v of views) {
        out.restored[v.name] = await cdp.eval(sessionId, `window.__dcProbe.renderAt(${JSON.stringify(v)})`, 600000);
        console.error('[probe] restored ' + v.name + ' ' + JSON.stringify(out.restored[v.name]));
      }
      result.stages[name] = out;
    }
    await stage('lod-far-culling', 'time=0.5&bundle=0&lod=0');
    result.pageErrors = errors.slice(0, 8);
    const out = JSON.stringify(result, null, 1);
    if (outPath) fs.writeFileSync(outPath, out);
    console.log(out);
    ws.close(); process.exitCode = 0; return;
  } catch (e) {
    const partial = { pass: false, error: String(e && e.message || e).slice(0, 600), pageErrors: errors.slice(0, 8), partialResult: (typeof result !== 'undefined' ? result : null) };
    if (outPath) { try { fs.writeFileSync(outPath, JSON.stringify(partial, null, 1)); } catch (e2) {} }
    console.log(JSON.stringify(partial));
    process.exitCode = 1;
    return;
  } finally { try { chrome.kill('SIGKILL'); } catch (e) {} try { srv.close(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 500); }
})();
