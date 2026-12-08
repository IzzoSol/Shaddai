// Draw-call pass probe (2026-12-07, Lane 3): before/after evidence for
// public/world-drawcall-pass.js in the real three.js harness (headless
// Chromium + SwiftShader = SIM, not a device).
// Per view (near forest-edge ground, far whole-realm top-down):
//   BEFORE  — step(3), render: renderer.info + screenshot
//   AFTER   — apply pass, render WITHOUT stepping (identical sim time):
//             renderer.info + screenshot + in-page pixel diff vs BEFORE
//   CULLED  — pass.update() + render: renderer.info with 120 m / fog culling
//   RESTORED— pass.dispose(), render: renderer.info (must equal BEFORE)
// Plus: BVH raycast hits on merged meshes (distances vs unmerged scene),
// live-set motion after the merge (trains / beacons / spinners still move),
// merged-mesh inventory + pass.stats().
//   OUT=<frames dir> TMPDIR=~/tmp NODE_PATH=<repo>/node_modules node tools/drawcall-pass-probe.cjs
const puppeteer = require('puppeteer'), fs = require('fs'), http = require('http'), path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.css': 'text/css', '.bin': 'application/octet-stream' };
const ROOT = path.join(__dirname, '..', 'public');
const OUT = process.env.OUT || path.join(__dirname, '..', '..', 'frames-drawcall-pass-2026-12-07');
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? '__realm-polish-harness.html' : u);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); } });
});
(async () => {
  await new Promise(r => server.listen(8955, r));
  const browser = await puppeteer.launch({ headless: 'new', protocolTimeout: 300000, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 600 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
  await page.goto('http://127.0.0.1:8955/__realm-polish-harness.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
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
  const info = () => page.evaluate(() => {
    const P = window.__polish, i = P.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  });
  const shot = name => page.screenshot({ path: path.join(OUT, name + '.png') });
  const pixels = () => page.evaluate(() => {
    const c = window.__polish.renderer.domElement;
    const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height;
    const x = cv.getContext('2d'); x.drawImage(c, 0, 0);
    return Array.from(x.getImageData(0, 0, cv.width, cv.height).data);
  });
  function diffPx(a, b) {
    let sum = 0, over10 = 0, over25 = 0, max = 0;
    const n = a.length / 4;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      sum += d; if (d > max) max = d; if (d > 10) over10++; if (d > 25) over25++;
    }
    return { meanAbs: +(sum / n).toFixed(3), pctOver10: +(100 * over10 / n).toFixed(2), pctOver25: +(100 * over25 / n).toFixed(2), maxDiff: max };
  }
  for (const v of views) {
    await page.evaluate((v) => { const P = window.__polish; P.setFog(v.fog[0], v.fog[1]); P.setCam(v.cam[0], v.cam[1], v.cam[2], v.tgt[0], v.tgt[1], v.tgt[2]); P.step(3); }, v);
    // Scatter runs its own 500 ms wall-clock interval cull: let it settle on
    // the new playerPos before the BEFORE capture, or trees pop in between
    // the two captures and pollute the pixel diff.
    await sleep(1800);
    // Fresh render AFTER the settle sleep: the canvas still holds step(3)'s
    // frame, taken before the scatter interval cull ran with the new
    // playerPos — capturing it would compare a stale buffer.
    await page.evaluate(() => { const P = window.__polish; P.renderer.render(P.scene, P.camera); });
    const beforeInfo = await info();
    await shot(v.name + '-BEFORE');
    const beforePx = await pixels();
    // Raycast BEFORE (unmerged scene) at 5 screen points.
    const raysBefore = await page.evaluate(() => {
      const P = window.__polish, R = new P.THREE.Raycaster();
      const pts = [[0, 0], [-0.5, 0.2], [0.5, 0.2], [-0.3, -0.4], [0.3, -0.4]];
      return pts.map(([x, y]) => {
        R.setFromCamera(new P.THREE.Vector2(x, y), P.camera);
        const hits = R.intersectObjects(P.scene.children, true);
        return hits.length ? +hits[0].distance.toFixed(1) : null;
      });
    });
    const applyMs = await page.evaluate(() => {
      const t0 = performance.now();
      const pass = window.__polish.applyDrawcallPass();
      return { ms: Math.round(performance.now() - t0), stats: pass.stats() };
    });
    // AFTER: render with NO step (identical sim time to BEFORE).
    await page.evaluate(() => { const P = window.__polish; P.renderer.render(P.scene, P.camera); });
    const afterInfo = await info();
    await shot(v.name + '-AFTER');
    const afterPx = await pixels();
    const px = diffPx(beforePx, afterPx);
    // Raycast AFTER (merged scene) at the same 5 points.
    const raysAfter = await page.evaluate(() => {
      const P = window.__polish, R = new P.THREE.Raycaster();
      const pts = [[0, 0], [-0.5, 0.2], [0.5, 0.2], [-0.3, -0.4], [0.3, -0.4]];
      return pts.map(([x, y]) => {
        R.setFromCamera(new P.THREE.Vector2(x, y), P.camera);
        const hits = R.intersectObjects(P.scene.children, true);
        const merged = hits.find(h => h.object && h.object.name && h.object.name.indexOf('drawcall-merged') === 0);
        return { first: hits.length ? +hits[0].distance.toFixed(1) : null, merged: merged ? +merged.distance.toFixed(1) : null };
      });
    });
    // Targeted BVH check: raycast at a merged mesh's own bounding-sphere
    // centre — must hit a drawcall-merged mesh (BVH-accelerated raycast).
    const bvhHit = await page.evaluate(() => {
      const P = window.__polish, R = new P.THREE.Raycaster();
      const ms = [];
      P.scene.traverse(o => { if (o.isMesh && o.name && o.name.indexOf('drawcall-merged') === 0 && o.geometry.boundingSphere) ms.push(o); });
      if (!ms.length) return { mergedMeshes: 0 };
      const m = ms[0], c = m.geometry.boundingSphere.center;
      const dir = new P.THREE.Vector3().subVectors(c, P.camera.position).normalize();
      R.set(P.camera.position, dir);
      const hits = R.intersectObjects(P.scene.children, true);
      const merged = hits.find(h => h.object && h.object.name && h.object.name.indexOf('drawcall-merged') === 0);
      return { mergedMeshes: ms.length, bvhOnFirst: !!m.geometry.boundsTree, raycastIsBVH: m.raycast && m.raycast.name !== 'raycast', firstHitIsMerged: !!merged && hits[0] === merged, mergedDist: merged ? +merged.distance.toFixed(1) : null, sphereDist: +P.camera.position.distanceTo(c).toFixed(1) };
    });
    const culled = await page.evaluate(() => {
      const P = window.__polish;
      const hidden = P.drawcallPass.update(0, P.camera);
      P.renderer.render(P.scene, P.camera);
      const i = P.renderer.info;
      return { hidden, calls: i.render.calls, triangles: i.render.triangles };
    });
    await shot(v.name + '-CULLED');
    // RESTORE: dispose must return the scene to the BEFORE counts.
    const restored = await page.evaluate(() => {
      const P = window.__polish;
      P.drawcallPass.dispose();
      P.renderer.render(P.scene, P.camera);
      const i = P.renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles };
    });
    console.log('VIEW ' + v.name + ' ' + JSON.stringify({ before: beforeInfo, after: afterInfo, culled, restored, pixelDiff: px, raysBefore, raysAfter, bvhHit, applyMs }));
  }
  // Live-set motion AFTER a merge (trains / beacons / spinners must still move).
  await page.evaluate(() => { window.__polish.applyDrawcallPass(); });
  const motion = await page.evaluate(async () => {
    const P = window.__polish, S = P.scene;
    const snap = () => {
      const out = [];
      S.traverse(o => {
        if (!o.isMesh) return;
        let top = o; while (top.parent && top.parent !== S) top = top.parent;
        const g = top.name || '(Mesh)';
        if (g === 'world-transit' || g === 'hub-monument') {
          out.push({ g, q: [o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w], p: [o.position.x, o.position.y, o.position.z] });
        }
      });
      return out;
    };
    const a = snap();
    P.step(60);
    const b = snap();
    let movers = 0;
    for (let i = 0; i < a.length; i++) {
      const dp = Math.hypot(b[i].p[0] - a[i].p[0], b[i].p[1] - a[i].p[1], b[i].p[2] - a[i].p[2]);
      const dq = Math.abs(b[i].q[0] - a[i].q[0]) + Math.abs(b[i].q[1] - a[i].q[1]) + Math.abs(b[i].q[2] - a[i].q[2]) + Math.abs(b[i].q[3] - a[i].q[3]);
      if (dp > 0.001 || dq > 0.001) movers++;
    }
    return { checked: a.length, moversAfterMerge: movers };
  });
  console.log('MOTION ' + JSON.stringify(motion));
  console.log('PAGEERRORS', JSON.stringify(errs.slice(0, 8)));
  await browser.close(); server.close();
})().catch(e => { console.error('probe failed', e.message); process.exit(1); });
