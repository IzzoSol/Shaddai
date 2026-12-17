/* tools/serve.cjs — local static server for public/ (2026-10-24). python -m http.server dropped requests when the world asked for ~150
 * scripts at once (random "X is not a function" boots). Node streams every file concurrently.   node tools/serve.cjs [port=3013] */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'public'), PORT = +(process.argv[2] || 3013);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.txt': 'text/plain' };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (p === '/SHADDAI-WORLD-3D.html') { const h = Buffer.from(require('./boot-dist-guard.cjs').worldHtml()); res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': h.length, 'Cache-Control': 'no-cache' }); return res.end(h); }   /* stale bundles -> original scripts */
  fs.stat(f, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    // LOAD 2026-12-06: mirror production cache policy locally (was no-cache on everything, so repeat local loads re-downloaded the world).
    // Hashed boot bundles are immutable; assets 7 d; code/data 1 h; HTML stays no-cache above.
    let cc = 'no-cache';
    if (/[\\/]dist[\\/]boot-\d+\.[0-9a-f]+\.js$/.test(f)) cc = 'public, max-age=31536000, immutable';
    else if (/[\\/]assets[\\/]/i.test(f)) cc = 'public, max-age=604800';
    else if (/\.(js|css|json|wasm)$/i.test(f)) cc = 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cc });
    fs.createReadStream(f).pipe(res);
  });
}).listen(PORT, () => console.log('serving public/ on http://localhost:' + PORT + '/SHADDAI-WORLD-3D.html'));
