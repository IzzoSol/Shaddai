/* world-asset-opt.js — serve the realm's optimized GLBs (2026-12).
 * tools/realm-assets/optimize.mjs writes meshopt-compressed, WebP-textured copies of the big
 * GLBs to /assets/_opt/ plus a manifest. This one-time GLTFLoader.prototype.load patch swaps
 * the URL for the optimized copy and attaches the shared MeshoptDecoder, so every loader in the
 * realm (module or classic script) benefits without code changes. If the manifest is missing,
 * or ?opt=0, nothing changes. A failed optimized load falls back to the original file. */
let _patched = false;

export function installAssetOpt(GLTFLoader, MeshoptDecoder, search) {
  if (_patched || !GLTFLoader || !GLTFLoader.prototype || !GLTFLoader.prototype.load) return null;
  if (/[?&]opt=0(?:&|$)/.test(search != null ? search : (typeof location !== 'undefined' ? location.search : ''))) return null;
  _patched = true;
  let map = null;
  const ready = fetch('/assets/_opt/manifest.json', { cache: 'force-cache' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => { map = (j && j.files) || {}; return map; })
    .catch(() => { map = {}; return map; });
  const norm = u => { try { return new URL(u, location.href).pathname; } catch (_) { return String(u || '').split('?')[0]; } };
  const load0 = GLTFLoader.prototype.load;
  GLTFLoader.prototype.load = function (url, onLoad, onProgress, onError) {
    const self = this;
    // Every realm loader gets the shared meshopt decoder (classic scripts often build a bare GLTFLoader).
    try { if (!self.meshoptDecoder && MeshoptDecoder) self.setMeshoptDecoder(MeshoptDecoder); } catch (_) {}
    const go = () => {
      const hit = typeof url === 'string' && map && map[norm(url)];
      if (!hit) return load0.call(self, url, onLoad, onProgress, onError);
      return load0.call(self, hit.opt, onLoad, onProgress, function (err) {
        console.warn('[asset-opt] optimized copy failed, using original:', hit.opt);
        load0.call(self, url, onLoad, onProgress, onError);
      });
    };
    if (map) return go();
    ready.then(go);
  };
  return ready;
}
