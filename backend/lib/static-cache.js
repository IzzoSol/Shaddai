'use strict';
/**
 * static-cache.js — Cache-Control policy for every static mount + HTML page.
 *
 * Why (2026-12-16 perf check): express.static/serve-static defaults to
 * `public, max-age=0`, so every unversioned /js/*.js, image and font was
 * revalidated against the Render origin on every visit (cf-cache DYNAMIC,
 * ~0.8–1.7s TTFB per asset). Only /assets/* (7d) and hashed world boot
 * bundles (immutable) had a policy. Extensionless page routes served with
 * res.sendFile (/dashboard, /codex, …) also fell back to max-age=0 because
 * the HTML middleware only matched '/' and '*.html'.
 *
 * Policy:
 *  - Versioned URLs (?v=…) and content-hashed filenames: immutable, 1y.
 *    The version in the URL is the cache-buster; bump ?v= when the file
 *    changes (the dashboard already does: shd-*.js?v=119, etc.).
 *  - /assets/* unversioned: 7d + 30d stale-while-revalidate. Filenames are
 *    NOT hashed and are referenced by plain path, so immutable would pin a
 *    stale model/portrait after a re-export. SWR gives instant repeat loads
 *    and refreshes in the background instead.
 *  - Unversioned code/data (js/css/wasm/json): 1h + 1d SWR, ETag revalidate.
 *  - Unversioned media/fonts outside /assets/: 7d + 30d SWR.
 *  - HTML + service workers: no-cache, must-revalidate. Stored (so bfcache
 *    works, unlike no-store) but revalidated before reuse, so a new build
 *    is never masked by a stale page. NOTE: HTML bodies carry a per-request
 *    CSP nonce (lib/security/csp-nonce.js strips ETag + Last-Modified), so
 *    revalidation is a full 200 by design — a 304 would pair the cached
 *    body's old nonce with the new CSP header and block inline scripts.
 *
 * serve-static's setHeaders(res, filePath) cannot see the query string, so
 * the ?v= immutable case is set by middleware() before the static mounts;
 * `send` respects a pre-set Cache-Control, and setHeaders() below refuses
 * to overwrite an immutable header set that way.
 */

const HTML = 'no-cache, must-revalidate';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const ASSETS = 'public, max-age=604800, stale-while-revalidate=2592000';
const CODE = 'public, max-age=3600, stale-while-revalidate=86400';
const MEDIA = 'public, max-age=604800, stale-while-revalidate=2592000';

const CODE_EXT = /\.(?:js|mjs|cjs|css|wasm|json|webmanifest|map)$/i;
const MEDIA_EXT = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp3|mp4|webm|ogg|wav|glb|gltf|bin|hdr|ktx2?)$/i;
const SERVICE_WORKER = /(?:^|\/)(?:sw|sw-heal|service-worker)[\w-]*\.js$/i;
// Content-hashed names: boot-3.1a2b3c4d.js, index-a1b2c3d4.js, app.9f8e7d6c.css
const HASHED_NAME = /(?:^|\/)[\w.-]*[.-][0-9a-f]{8,}\.(?:js|mjs|css|wasm|png|jpe?g|webp|svg|woff2?)$/i;

/** Cache-Control for a static file, or null to leave serve-static's default. */
function cacheControlFor(filePath, { versioned = false } = {}) {
  const p = String(filePath || '').replace(/\\/g, '/');
  if (/\.html?$/i.test(p) || SERVICE_WORKER.test(p)) return HTML;
  if (HASHED_NAME.test(p)) return IMMUTABLE;
  if (versioned && (CODE_EXT.test(p) || MEDIA_EXT.test(p))) return IMMUTABLE;
  if (/\/assets\//i.test(p)) return ASSETS;
  if (CODE_EXT.test(p)) return CODE;
  if (MEDIA_EXT.test(p)) return MEDIA;
  return null;
}

/**
 * Mount BEFORE the static routers. Handles the two cases setHeaders cannot:
 * ?v= versioned URLs (query string) and the '/' HTML page.
 */
function middleware() {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/' || /\.html?$/i.test(req.path)) {
      res.setHeader('Cache-Control', HTML);
      return next();
    }
    if (req.query && req.query.v != null && String(req.query.v) !== '') {
      const cc = cacheControlFor(req.path, { versioned: true });
      if (cc) res.setHeader('Cache-Control', cc);
    }
    next();
  };
}

/** express.static setHeaders hook; never clobbers a preset immutable header. */
function setHeaders(res, filePath) {
  if (String(res.getHeader('Cache-Control') || '').includes('immutable')) return;
  const cc = cacheControlFor(filePath);
  if (cc) res.setHeader('Cache-Control', cc);
}

/** res.sendFile for HTML pages: preset the header send would otherwise default. */
function sendHtml(res, filePath) {
  res.setHeader('Cache-Control', HTML);
  return res.sendFile(filePath);
}

module.exports = { HTML, IMMUTABLE, ASSETS, CODE, MEDIA, cacheControlFor, middleware, setHeaders, sendHtml };
