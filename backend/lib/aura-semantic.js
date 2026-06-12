'use strict';
/**
 * aura-semantic.js — real vector embeddings for AURA's semantic cache.
 *
 * Upgrades AURA from word-overlap matching to genuine vector similarity:
 * each prompt becomes a fixed 256-dim unit vector built from token features
 * AND character-trigram features (so typos / morphological variants still
 * land near each other). Cosine similarity of two unit vectors = dot product.
 *
 * Fully local + deterministic — no API, no model download. This is the
 * "real embedding-based semantic cache" AINL mechanic, runnable offline.
 *
 * Exports: { embed, cosine, sim, DIM }
 */

const DIM = 256;

const STOP = new Set(('a an the of to in on at for and or but is are was were be been being ' +
  'this that these those i you he she it we they me my your our their what which who whom how ' +
  'do does did with as by from up out so if then than can could would should will just').split(' '));

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !STOP.has(w));
}

// djb2 string hash → bucket in [0, DIM)
function bucket(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h) % DIM;
}

function trigrams(word) {
  const w = '^' + word + '$';
  const out = [];
  for (let i = 0; i < w.length - 2; i++) out.push(w.slice(i, i + 3));
  return out;
}

/** Embed text → normalized 256-dim Float32Array (unit length). */
function embed(text) {
  const v = new Float32Array(DIM);
  const toks = tokenize(text);
  if (!toks.length) return v;
  // term frequency
  const tf = new Map();
  for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
  for (const [tok, f] of tf) {
    const w = 1 + Math.log(f);            // sublinear TF
    v[bucket('tok:' + tok)] += w;          // whole-token feature
    for (const g of trigrams(tok)) v[bucket('tri:' + g)] += w * 0.5; // char-trigram (typo robust)
  }
  // L2 normalize → unit vector
  let mag = 0;
  for (let i = 0; i < DIM; i++) mag += v[i] * v[i];
  mag = Math.sqrt(mag);
  if (mag > 0) for (let i = 0; i < DIM; i++) v[i] /= mag;
  return v;
}

/** Cosine similarity of two unit vectors = dot product. */
function cosine(a, b) {
  let d = 0;
  for (let i = 0; i < DIM; i++) d += a[i] * b[i];
  return d;
}

/** Convenience: similarity between two raw strings in [0,1]. */
function sim(a, b) { return cosine(embed(a), embed(b)); }

module.exports = { embed, cosine, sim, DIM };
