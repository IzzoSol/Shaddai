'use strict';
/**
 * csp-nonce.js — per-request CSP nonce for every HTML response.
 *
 * Generates 128 random bits per request (res.locals.cspNonce) and rewrites
 * every <script> start tag in text/html responses to carry nonce="…". The
 * CSP then allows only nonced scripts (plus the listed hosts for external
 * files), so an injected <script> without the nonce does not run.
 *
 * Works for express.static, res.sendFile and res.send alike: it buffers the
 * HTML body (pages are already no-store), rewrites it once, and fixes
 * Content-Length. Non-HTML responses stream through untouched.
 *
 * Note: inline event-handler attributes (onclick=…) are governed separately by
 * script-src-attr; see server-production.js for the current setting.
 */
const crypto = require('crypto');

const SCRIPT_TAG = /<script\b(?![^>]*\bnonce=)/gi;

function addNonce(html, nonce) {
  return html.replace(SCRIPT_TAG, '<script nonce="' + nonce + '"');
}

function cspNonce(req, res, next) {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.locals.cspNonce = nonce;
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();

  const origWrite = res.write, origEnd = res.end, origWriteHead = res.writeHead;
  let chunks = null; let decided = false; let isHtml = false; let pendingHead = null;

  const decide = () => {
    if (decided) return; decided = true;
    const ct = String(res.getHeader('Content-Type') || '');
    const enc = String(res.getHeader('Content-Encoding') || '');
    isHtml = /^text\/html/i.test(ct) && !enc;
    if (isHtml) chunks = [];
  };

  res.writeHead = function (...args) {
    // Defer so we can still fix Content-Length after the rewrite.
    if (!decided) {
      if (args.length && typeof args[args.length - 1] === 'object' && args[args.length - 1]) {
        const h = args[args.length - 1];
        for (const k of Object.keys(h)) res.setHeader(k, h[k]);
      }
      if (typeof args[0] === 'number') res.statusCode = args[0];
      decide();
      if (isHtml) { pendingHead = true; return res; }
    }
    return origWriteHead.apply(res, typeof args[0] === 'number' ? [args[0]] : args);
  };

  res.write = function (chunk, encoding, cb) {
    decide();
    if (!isHtml) return origWrite.call(res, chunk, encoding, cb);
    if (chunk != null) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'));
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };

  res.end = function (chunk, encoding, cb) {
    decide();
    if (!isHtml) return origEnd.call(res, chunk, encoding, cb);
    if (typeof chunk === 'function') { cb = chunk; chunk = null; }
    if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }
    if (chunk != null) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'));
    let body = Buffer.concat(chunks);
    if (body.length && res.statusCode !== 304 && req.method !== 'HEAD') body = Buffer.from(addNonce(body.toString('utf8'), nonce), 'utf8');
    if (!res.headersSent) {
      res.removeHeader('ETag');
      // Last-Modified too: HTML is no-cache (stored, revalidated), and a 304
      // would pair the cached body's old nonce with this response's new CSP
      // nonce and block its inline scripts. Revalidation must be a full 200.
      res.removeHeader('Last-Modified');
      if (res.statusCode !== 304) res.setHeader('Content-Length', body.length);
    }
    if (pendingHead && !res.headersSent) origWriteHead.call(res, res.statusCode);
    return origEnd.call(res, req.method === 'HEAD' ? undefined : body, cb);
  };
  next();
}

module.exports = { cspNonce, addNonce };
