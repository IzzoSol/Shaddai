/* _athenaeum-classroom-shot.cjs — headless classroom frames for the Athenaeum campus.
 *   TMPDIR=~/tmp node tools/_athenaeum-classroom-shot.cjs [outDir]
 * Fix for the prior campus-capture timeouts: local three.js (no CDN), ?athk33=0
 * (no heavy K33 GLB), a small harness page, explicit rendered-frame readiness,
 * long protocol timeouts. Serves ./public itself. SIM/harness proof only. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const THREE_MODULE = path.join(ROOT, 'tools/ual/node_modules/three/build/three.module.js');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '.shots'));
const CHROME = process.env.CHROME_PATH || '/home/hatch/tmp/pptr-own/chrome-headless-shell-linux64/chrome-headless-shell';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HARNESS = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Athenaeum classroom harness</title>
<style>body{margin:0;overflow:hidden;background:#06080b}#stats{position:fixed;top:8px;left:8px;color:#00ff9c;font:12px monospace;z-index:9}</style></head>
<body><div id="stats">loading</div>
<script type="importmap">{ "imports": { "three": "/__three.module.js" } }</script>
<script src="/athenaeum-layout.js"></script>
<script src="/world-athenaeum.js"></script>
<script type="module">
import * as THREE from 'three';
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x06080b); scene.fog = new THREE.FogExp2(0x06080b, 0.0009);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 4000);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.97;
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); document.body.appendChild(renderer.domElement);
const qaSun = new THREE.DirectionalLight(0xbcd8ff, 1.6); qaSun.position.set(400, 600, 300); scene.add(qaSun); scene.add(new THREE.AmbientLight(0x20303a, 0.8));
const campus = window.buildAthenaeumCampus(THREE, { scene, originX: 0, originZ: 0 });
campus.group.visible = true;
const U = campus.layout.U, L = campus.layout;
const lib = L.wings.find((w) => w.id === 'library');
const m = (v) => v * U;
function lookAt(along, across, y, tAlong, tAcross, tY) {
  const p = L.at(lib, along, across), t = L.at(lib, tAlong, tAcross);
  camera.position.set(m(p.x), m(y), m(p.z)); camera.lookAt(m(t.x), m(tY), m(t.z));
}
const views = {
  wide: () => lookAt(43, 0, 3.6, 74, 0, 2.0),
  close: () => lookAt(53.5, 1.2, 2.0, 61, 6.5, 0.9),
  board: () => lookAt(64, 6.5, 1.7, 83, 0, 3.4)
};
views.wide();
let frames = 0, last = performance.now();
(function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now;
  campus.tick(dt); renderer.render(scene, camera); frames++;
  if (frames === 40) {
    const names = []; campus.group.traverse((o) => { if (o.name) names.push(o.name); });
    window.__classroom = { ready: true, frames, draws: renderer.info.render.calls, tris: renderer.info.render.triangles, views, names };
    document.getElementById('stats').textContent = 'ready draws=' + renderer.info.render.calls;
  }
})(last);
</script></body></html>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/__classroom.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HARNESS); }
    if (urlPath === '/__three.module.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return fs.createReadStream(THREE_MODULE).pipe(res); }
    const p = path.join(PUBLIC, urlPath);
    if (!p.startsWith(PUBLIC) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nope'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ headless: 'new', executablePath: fs.existsSync(CHROME) ? CHROME : undefined, protocolTimeout: 300000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200))); page.on('console', (mm) => { if (mm.type() === 'error') errs.push(String(mm.text()).slice(0, 200)); });
  await page.goto(base + '/__classroom.html?athk33=0', { waitUntil: 'domcontentloaded', timeout: 180000 });
  let ready = false;
  for (let i = 0; i < 180; i++) { ready = await page.evaluate(() => !!(window.__classroom && window.__classroom.ready)).catch(() => false); if (ready) break; await sleep(1000); }
  if (!ready) throw new Error('classroom harness never became ready; errors=' + JSON.stringify(errs.slice(0, 5)));
  console.log('ready', await page.evaluate(() => ({ draws: window.__classroom.draws, tris: window.__classroom.tris, names: window.__classroom.names.filter((n) => /classroom|teaching|desk|board/.test(n)) })));
  for (const name of ['wide', 'close', 'board']) {
    await page.evaluate((n) => window.__classroom.views[n](), name);
    await sleep(2500);
    await page.screenshot({ path: path.join(OUT, 'classroom-' + name + '.png') });
    console.log('shot', name);
  }
  console.log('errors', JSON.stringify(errs.slice(0, 5)));
  await browser.close(); server.close();
})().catch((e) => { console.error('FAILED', e && e.stack || e); process.exit(1); });
