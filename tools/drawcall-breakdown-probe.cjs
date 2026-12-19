// Draw-call breakdown probe (2026-12-07, Lane 3 draw calls): who owns the
// renderer.info.render.calls in the realm-polish harness? Walks the scene in
// the real three.js harness (headless Chromium + SwiftShader = SIM, not a
// device), groups every visible mesh by top-level ancestor name, and counts
// draw submissions (InstancedMesh = 1, multi-material groups = N), triangles,
// materials, textures, meshes and instances per group.
//   TMPDIR=~/tmp NODE_PATH=<repo>/node_modules node tools/drawcall-breakdown-probe.cjs
const puppeteer = require('puppeteer'), fs = require('fs'), http = require('http'), path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.css': 'text/css', '.bin': 'application/octet-stream' };
const ROOT = path.join(__dirname, '..', 'public');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? '__realm-polish-harness.html' : u);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); } });
});
(async () => {
  await new Promise(r => server.listen(8949, r));
  const browser = await puppeteer.launch({ headless: 'new', protocolTimeout: 300000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 600 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
  await page.goto('http://127.0.0.1:8949/__realm-polish-harness.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 90; i++) { await sleep(1500); if (await page.evaluate(() => window.__polish && window.__polish.ready).catch(() => false)) break; }
  await sleep(2000);
  const views = await page.evaluate(() => {
    const L = window.__polish.layout, H = window.__polish.H;
    const F = L.biomes.find(b => b.id === 'forest');
    const edge = (B, frac, ang) => [B.center[0] + Math.cos(ang) * B.radius * frac, B.center[1] + Math.sin(ang) * B.radius * frac];
    const fe = edge(F, 1.02, 0.7);
    return [
      { name: 'near-forest-edge', cam: [fe[0] + 90, H(fe[0], fe[1]) + 26, fe[1] + 90], tgt: [fe[0], H(fe[0], fe[1]) + 4, fe[1]], fog: [500, 2600] },
      { name: 'far-topdown', cam: [0, 12000, 6000], tgt: [0, 0, 0], fog: [20000, 60000] },
    ];
  });
  for (const v of views) {
    await page.evaluate((v) => { const P = window.__polish; P.setFog(v.fog[0], v.fog[1]); P.setCam(v.cam[0], v.cam[1], v.cam[2], v.tgt[0], v.tgt[1], v.tgt[2]); P.step(3); }, v);
    await sleep(1200);
    const r = await page.evaluate(() => {
      const P = window.__polish;
      P.step(1);
      const S = P.scene;
      const vis = o => { for (let n = o; n; n = n.parent) if (n.visible === false) return false; return true; };
      const groups = {};
      let totalDraws = 0, totalMeshes = 0;
      S.traverse(o => {
        if (!(o.isMesh || o.isPoints || o.isLine) || !vis(o)) return;
        let top = o; while (top.parent && top.parent !== S) top = top.parent;
        const key = top.name || ('(' + top.type + ')');
        const g = groups[key] || (groups[key] = { draws: 0, tris: 0, mats: new Set(), tex: new Set(), meshes: 0, inst: 0, dyn: 0 });
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const geo = o.geometry;
        const idx = geo && geo.index ? geo.index.count : (geo && geo.attributes.position ? geo.attributes.position.count : 0);
        const parts = Array.isArray(o.material) && geo && geo.groups.length ? geo.groups.length : 1;
        g.draws += parts; g.meshes++; if (o.isInstancedMesh) g.inst += o.count;
        g.tris += (o.isInstancedMesh ? o.count : 1) * idx / 3;
        if (o.matrixAutoUpdate) g.dyn++;
        mats.forEach(m => { if (!m) return; g.mats.add(m.uuid + ':' + m.type); ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'].forEach(k => { if (m[k]) g.tex.add(m[k].uuid); }); });
        totalDraws += parts; totalMeshes++;
      });
      const rows = Object.keys(groups).map(k => ({ group: k, draws: groups[k].draws, meshes: groups[k].meshes, instances: groups[k].inst, kTris: Math.round(groups[k].tris / 1000), materials: groups[k].mats.size, textures: groups[k].tex.size, autoMatrix: groups[k].dyn })).sort((a, b) => b.draws - a.draws);
      const i = P.renderer.info;
      return { info: { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures }, singlePassDraws: totalDraws, totalMeshes, groups: rows.length, top: rows.slice(0, 25) };
    });
    console.log('BREAKDOWN ' + v.name + ' ' + JSON.stringify(r, null, 1));
  }
  console.log('PAGEERRORS', JSON.stringify(errs.slice(0, 8)));
  await browser.close(); server.close();
})().catch(e => { console.error('probe failed', e.message); process.exit(1); });
