'use strict';
/**
 * gltf-validate.js — structural validation + storage handlers for user GLB
 * uploads (S-1 forge-upload lockdown).
 *
 * validateGlb() is a dependency-free structural check of a binary glTF
 * (GLB) buffer: magic bytes, version, declared length, chunk walk, JSON
 * chunk parse, asset version, and a self-containment rule (no external
 * buffer/image URIs — an uploaded model must carry its data with it).
 * It is deliberately NOT a full glTF spec validator; adopting a full
 * validator package is a separate, approval-gated dependency decision.
 *
 * createForgeUploadHandlers() returns the upload + serve handlers mounted
 * by server-production.js. Uploads land in a NON-public store directory
 * and are served back through the serve handler with a fixed content
 * type, nosniff, and a content disposition — never from the static
 * public tree.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GLB_MAGIC = 0x46546c67; // 'glTF' little-endian
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'
const MAX_GLB_BYTES = 25 * 1024 * 1024;
const MAX_MODELS_PER_USER = 20;
const MAX_BYTES_PER_USER = 100 * 1024 * 1024;
const MODEL_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UPLOADS_PER_HOUR = 10;
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

function fail(error) {
  return { ok: false, error };
}

/** Structural GLB validation. Returns { ok:true, json } or { ok:false, error }. */
function validateGlb(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20) return fail('file too small to be a GLB');
  if (buf.readUInt32LE(0) !== GLB_MAGIC) return fail('bad magic bytes (not a GLB)');
  if (buf.readUInt32LE(4) !== 2) return fail('unsupported glTF version (need 2)');
  if (buf.readUInt32LE(8) !== buf.length) return fail('declared length does not match file size');

  let offset = 12;
  let json = null;
  let chunkIndex = 0;
  while (offset < buf.length) {
    if (offset + 8 > buf.length) return fail('truncated chunk header');
    const chunkLength = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (chunkLength % 4 !== 0) return fail('chunk length is not 4-byte aligned');
    if (dataStart + chunkLength > buf.length) return fail('chunk overruns file');
    if (chunkIndex === 0) {
      if (chunkType !== CHUNK_JSON) return fail('first chunk is not JSON');
      try {
        json = JSON.parse(buf.toString('utf8', dataStart, dataStart + chunkLength));
      } catch (_) {
        return fail('JSON chunk does not parse');
      }
    } else if (chunkType !== CHUNK_BIN) {
      return fail('unexpected chunk type');
    }
    offset = dataStart + chunkLength;
    chunkIndex += 1;
  }
  if (!json || typeof json !== 'object') return fail('missing JSON chunk');
  const assetVersion = json.asset && json.asset.version;
  if (assetVersion !== '2.0') {
    return fail('asset.version is not "2.0"');
  }
  const uriCheck = rejectExternalUris(json);
  if (!uriCheck.ok) return uriCheck;
  return { ok: true, json };
}

/** Self-containment: no external buffer/image URIs (http/file/.. etc.). */
function rejectExternalUris(json) {
  for (const listName of ['buffers', 'images']) {
    const list = Array.isArray(json[listName]) ? json[listName] : [];
    for (const entry of list) {
      if (entry && typeof entry.uri === 'string' && !entry.uri.startsWith('data:')) {
        return fail('external resource URI is not allowed in an uploaded model');
      }
    }
  }
  return { ok: true };
}

/** Structural .gltf (JSON) validation. Returns { ok:true, json } or { ok:false, error }. */
function validateGltfJson(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return fail('file too small to be a .gltf');
  let json;
  try {
    json = JSON.parse(buf.toString('utf8'));
  } catch (_) {
    return fail('.gltf does not parse as JSON');
  }
  if (!json || typeof json !== 'object') return fail('.gltf JSON is not an object');
  const assetVersion = json.asset && json.asset.version;
  if (assetVersion !== '2.0') return fail('asset.version is not "2.0"');
  const uriCheck = rejectExternalUris(json);
  if (!uriCheck.ok) return uriCheck;
  return { ok: true, json };
}

/** Per-user storage directory name: a hash, never the raw user id. */
function userDirName(userId) {
  return crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 32);
}

function readManifest(manifestPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.models && typeof parsed.models === 'object') return parsed;
  } catch (_) { /* missing or unreadable manifest starts empty */ }
  return { models: {} };
}

function writeManifest(manifestPath, manifest) {
  const tmp = manifestPath + '.tmp-' + crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2));
  fs.renameSync(tmp, manifestPath);
}

function userUsage(userDir) {
  let count = 0;
  let bytes = 0;
  let names = [];
  try { names = fs.readdirSync(userDir); } catch (_) { return { count, bytes }; }
  for (const name of names) {
    if (!name.endsWith('.glb') && !name.endsWith('.gltf')) continue;
    try {
      bytes += fs.statSync(path.join(userDir, name)).size;
      count += 1;
    } catch (_) { /* vanished mid-scan: ignore */ }
  }
  return { count, bytes };
}

/**
 * Build the upload + serve handlers.
 * opts: { storeDir, maxBytes, maxModels, maxTotalBytes }
 * The route mount is responsible for auth (softAuth + requireUser) and
 * rate limiting; the handlers re-check identity as defence in depth.
 */
function createForgeUploadHandlers(opts = {}) {
  const storeDir = opts.storeDir;
  if (!storeDir) throw new Error('createForgeUploadHandlers: storeDir required');
  const maxBytes = opts.maxBytes || MAX_GLB_BYTES;
  const maxModels = opts.maxModels || MAX_MODELS_PER_USER;
  const maxTotalBytes = opts.maxTotalBytes || MAX_BYTES_PER_USER;
  const uploadsPerHour = opts.uploadsPerHour || UPLOADS_PER_HOUR;
  const manifestPath = path.join(storeDir, 'manifest.json');
  const uploadHits = new Map(); // hashed user id -> [epoch-ms timestamps]

  function upload(req, res) {
    if (!req.userId || !req.isAuthenticated) {
      return res.status(401).json({ ok: false, error: 'authentication required' });
    }
    // Per-user rate limit: 10 uploads/hour/user (sliding window).
    const owner = userDirName(req.userId);
    const now = Date.now();
    const hits = (uploadHits.get(owner) || []).filter((t) => t > now - UPLOAD_WINDOW_MS);
    if (hits.length >= uploadsPerHour) {
      uploadHits.set(owner, hits);
      return res.status(429).json({ ok: false, error: 'upload rate limit exceeded (10 per hour)' });
    }
    const contentType = String((req.headers && req.headers['content-type']) || '').split(';')[0].trim().toLowerCase();
    const isGlb = contentType === 'model/gltf-binary';
    const isGltf = contentType === 'model/gltf+json';
    if (!isGlb && !isGltf) {
      return res.status(415).json({ ok: false, error: 'content-type must be model/gltf-binary or model/gltf+json' });
    }
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      return res.status(400).json({ ok: false, error: 'no data' });
    }
    if (buf.length > maxBytes) {
      return res.status(413).json({ ok: false, error: 'model too large (25 MB max)' });
    }
    const verdict = isGlb ? validateGlb(buf) : validateGltfJson(buf);
    if (!verdict.ok) {
      return res.status(422).json({ ok: false, error: 'invalid model: ' + verdict.error });
    }
    const userDir = path.join(storeDir, owner);
    const usage = userUsage(userDir);
    if (usage.count >= maxModels || usage.bytes + buf.length > maxTotalBytes) {
      return res.status(413).json({ ok: false, error: 'upload quota exceeded' });
    }
    const id = crypto.randomUUID();
    const ext = isGlb ? '.glb' : '.gltf';
    try {
      fs.mkdirSync(userDir, { recursive: true });
      fs.writeFileSync(path.join(userDir, id + ext), buf);
      const manifest = readManifest(manifestPath);
      manifest.models[id] = { owner, file: id + ext, bytes: buf.length, createdAt: new Date().toISOString() };
      writeManifest(manifestPath, manifest);
    } catch (_) {
      return res.status(500).json({ ok: false, error: 'could not store model' });
    }
    hits.push(now);
    uploadHits.set(owner, hits);
    return res.json({ ok: true, id, url: '/api/forge/models/' + id + ext });
  }

  function serve(req, res) {
    if (!req.userId || !req.isAuthenticated) {
      return res.status(401).json({ ok: false, error: 'authentication required' });
    }
    const file = String((req.params && req.params.file) || '');
    const match = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(glb|gltf)$/.exec(file);
    if (!match || !MODEL_ID_RE.test(match[1])) return res.status(404).json({ ok: false, error: 'not found' });
    const entry = readManifest(manifestPath).models[match[1]];
    if (!entry || !/^[a-f0-9]{32}$/.test(String(entry.owner || '')) || entry.file !== match[1] + '.' + match[2]) {
      return res.status(404).json({ ok: false, error: 'not found' });
    }
    const abs = path.resolve(storeDir, entry.owner, entry.file);
    if (!abs.startsWith(path.resolve(storeDir) + path.sep)) {
      return res.status(404).json({ ok: false, error: 'not found' });
    }
    if (!fs.existsSync(abs)) return res.status(404).json({ ok: false, error: 'not found' });
    res.set('Content-Type', match[2] === 'glb' ? 'model/gltf-binary' : 'model/gltf+json');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'inline; filename="' + match[1] + '.' + match[2] + '"');
    res.set('Cache-Control', 'private, max-age=3600');
    return res.sendFile(abs);
  }

  return { upload, serve };
}

module.exports = {
  validateGlb,
  validateGltfJson,
  createForgeUploadHandlers,
  userDirName,
  MAX_GLB_BYTES,
  MAX_MODELS_PER_USER,
  MAX_BYTES_PER_USER,
  UPLOADS_PER_HOUR,
};
