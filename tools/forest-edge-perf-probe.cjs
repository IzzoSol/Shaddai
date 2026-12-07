// Forest edge perf probe (2026-12-06, ITEM 3 prep): before/after draw-call +
// triangle + feather-mesh inventory for the forest-edge feathering, measured in
// the real three.js harness (headless Chromium + SwiftShader = SIM, not a
// device). Serves public/ and drives __realm-polish-harness.html at two views:
//   near — forest-edge ground cam (~130 m from the feathers, LOD near expected)
//   far  — whole-realm top-down cam (LOD far expected)
// Prints one JSON line per view: renderer.info.render.calls/triangles,
// beauty.stats(), feather InstancedMesh inventory, SIM step ms.
// Usage: OUT=... node tools/forest-edge-perf-probe.cjs   (node_modules via NODE_PATH)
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
  await new Promise(r => server.listen(8948, r));
  const browser = await puppeteer.launch({ headless: 'new', protocolTimeout: 300000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 600 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
  await page.goto('http://127.0.0.1:8948/__realm-polish-harness.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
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
    await sleep(1500);
    const t0 = Date.now();
    const m = await page.evaluate(() => {
      const P = window.__polish;
      P.step(2);
      const info = P.renderer.info.render;
      let feather = [];
      P.scene.traverse(o => {
        if (!o.isInstancedMesh) return;
        let p = o, under = false;
        while (p) { if (p.name && p.name.indexOf('edge-feather') >= 0) { under = true; break; } p = p.parent; }
        if (!under) return;
        feather.push({ count: o.count, geo: (o.geometry.type || '?') + '/seg' + (o.geometry.parameters ? o.geometry.parameters.radialSegments : '?'),
          mat: o.material && o.material.color ? '#' + o.material.color.getHexString() : '?',
          sphereR: o.boundingSphere ? Math.round(o.boundingSphere.radius) : null,
          sphereC: o.boundingSphere ? [Math.round(o.boundingSphere.center.x), Math.round(o.boundingSphere.center.z)] : null });
      });
      return { calls: info.calls, triangles: info.triangles, beauty: P.beauty ? P.beauty.stats() : null, feather };
    });
    const stepMs = Date.now() - t0;
    console.log('PROBE ' + v.name + ' ' + JSON.stringify({ calls: m.calls, triangles: m.triangles, stepMsSIM: stepMs, beautyDrawObjects: m.beauty && m.beauty.drawObjects, beautyInstances: m.beauty && m.beauty.instances, feather: m.feather, featherStat: m.beauty && m.beauty.feather }));
    // Toggle check: how many draw calls do the feather meshes cost in this view?
    // Render directly (no step()/update()) so the 0.5 s cull cadence cannot
    // flip another group between the two renders.
    const tog = await page.evaluate(() => {
      const P = window.__polish;
      const groups = [];
      P.scene.traverse(o => { if (o.isGroup && o.name.indexOf('edge-feather') >= 0) groups.push(o); });
      P.beauty.update(10, 1, P.playerPos);   // settle culling + LOD deterministically
      const render = () => { P.renderer.render(P.scene, P.camera); const i = P.renderer.info.render; return { calls: i.calls, triangles: i.triangles }; };
      groups.forEach(g => { g.visible = false; });
      const hid = render();
      groups.forEach(g => { g.visible = true; });
      const sho = render();
      return { featherGroups: groups.length, callsShown: sho.calls, callsHidden: hid.calls, featherCalls: sho.calls - hid.calls, featherTris: sho.triangles - hid.triangles };
    });
    console.log('TOGGLE ' + v.name + ' ' + JSON.stringify(tog));
  }
  console.log('PAGEERRORS', JSON.stringify(errs.slice(0, 8)));
  await browser.close(); server.close();
})().catch(e => { console.error('probe failed', e.message); process.exit(1); });
