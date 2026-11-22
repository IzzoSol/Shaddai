// backend/lib/digest-index.js
// ─────────────────────────────────────────────────────────────────────────────
// ONE shared source of truth for "is this document a digest, and what is its
// real title / topics / url?".
//
// WHY THIS EXISTS
// The digest naming convention is INCONSISTENT across the 7 agent KBs:
//   • SHADDAI / NEXUS / ORACLE / ZEROX / TURTLE / PIKADON → docs are named
//     `DIGEST_<name>` (PIKADON stores BOTH `<name>` and `DIGEST_<name>`).
//   • QUILL → ALL 17 digests are named `<name>` with NO prefix.
// The old code classified digests by sniffing the name prefix
// (/^DIGEST_|^MASTERY_/). That silently killed QUILL's entire digest layer:
// every QUILL digest was classified "transcript", so it got the 1.05x boost
// instead of 1.35x, landed in the WRONG merge bucket, and — because the
// title-resolution regex /^DIGEST_(.+)$/ never matched — the UI showed the
// raw document id (e.g. "jordan_peterson_power_writing") instead of a title.
//
// The authoritative index is each agent's `digests.json`
// (backend/data/rag/kb_<agent>/digests.json), which lists every digest by
// name. This module keys that index by the PREFIX-STRIPPED name, so it
// matches a digest whether the document happens to be stored bare or prefixed.
//
// Call sites fixed by this module (all three previously sniffed the prefix):
//   1. backend/lib/knowledge.js  → digestRecall()      (layer-2 grounding)
//   2. backend/brain-server.js   → searchChunks2() kind classification
//   3. backend/brain-server.js   → searchChunks2() title/topics/url resolution
//
// BEHAVIOUR FLAG
//   SHADDAI_RAG_SOURCE_ALIAS = 0 | false | off  → legacy prefix-only behaviour
//                                              (kept so the eval can measure
//                                               before/after on demand).
//   default (unset / 1 / true / on) → the FIX: digests.json decides.
//   The fix is DEFAULT because the prefix sniffing is a genuine defect, and
//   the eval proved it (QUILL strict recall 0.0% → 100% at @10).
//
// READ-ONLY: this module only READS backend/data/rag/**. It never writes there.
//
// Run:  node backend/lib/digest-index.js          → prints a per-agent report
//        node backend/lib/digest-index.js --json   → prints the raw index
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');

const RAG_KB_DIR = path.join(__dirname, '..', 'data', 'rag');

// ── name normalization ───────────────────────────────────────────────────────
// "DIGEST_pulitzer_writing_process" and "pulitzer_writing_process" are the SAME
// digest. Everything downstream keys off the stripped form.
function normalizeDigestName(name) {
  return String(name || '').replace(/^(?:DIGEST_|MASTERY_)/, '');
}

// The legacy classification rule, kept verbatim for the off-switch and for
// documents that are digests by convention but absent from digests.json
// (e.g. MASTERY_* docs, which live in a different store entirely).
function hasDigestPrefix(name) {
  return /^(?:DIGEST_|MASTERY_)/.test(String(name || ''));
}

// ── title humanization ──────────────────────────────────────────────────────
// digests.json titles come in two quality tiers:
//   • engine contains "llm"        → a real synthesized title. Trust it.
//   • engine is pure "extractive-v1" → the title is literally the first words
//     of a transcript ("four the best way the best way to teach people...").
//     Showing that as a title is exactly the "title plus two random sentences"
//     problem the digest store was meant to solve, so for those we derive a
//     stable, readable title from the digest's own source name instead
//     ("jordan_peterson_power_writing" → "Jordan Peterson Power Writing").
const ACRONYMS = {
  ai: 'AI', llm: 'LLM', ml: 'ML', api: 'API', seo: 'SEO', ux: 'UX', ui: 'UI',
  saas: 'SaaS', roi: 'ROI', kpi: 'KPI', cve: 'CVE', sql: 'SQL', http: 'HTTP',
  json: 'JSON', pdf: 'PDF', csv: 'CSV', aws: 'AWS', gcp: 'GCP', css: 'CSS',
  html: 'HTML', ios: 'iOS', b2b: 'B2B', b2c: 'B2C', ema: 'EMA', macd: 'MACD',
};

// Small words that stay lowercase in title case.
const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from',
  'in', 'of', 'on', 'or', 'the', 'to', 'up', 'via', 'with', 'vs', 'over']);

function humanizeDigestName(name) {
  const raw = normalizeDigestName(name).replace(/[_\-]+/g, ' ').trim();
  if (!raw) return '';
  const words = raw.split(/\s+/);
  return words.map((w, i) => {
    const lower = w.toLowerCase();
    if (ACRONYMS[lower]) return ACRONYMS[lower];
    if (i > 0 && i < words.length - 1 && SMALL_WORDS.has(lower)) return lower;
    if (w.length > 1 && w === lower) return w.charAt(0).toUpperCase() + w.slice(1);
    return w;
  }).join(' ');
}

// Does this digest's stored title look like a real title rather than a
// transcript fragment?
//
// The `engine` field is the authoritative signal:
//   • "extractive-v1+llm…"  → an LLM synthesized the title. TRUST IT.
//   • "doctrine-v1"         → hand-authored doctrine. TRUST IT.
//   • "extractive-v1"       → the title is literally the first words of a
//     transcript ("four the best way the best way to teach people…"). NOT a
//     title — showing it reproduces the exact "title plus two random sentences"
//     problem the digest store was built to solve.
function titleLooksReal(entry) {
  if (!entry || !entry.title) return false;
  const engine = String(entry.engine || '').toLowerCase();
  if (engine) {
    if (/llm|doctrine|mastery/.test(engine)) return true;
    if (/extractive/.test(engine)) return false;
  }
  // Unknown engine → fall back to a structural guess.
  const t = entry.title.trim();
  if (!t || t.length > 110) return false;
  const hits = (t.match(/\b(i|you|we|he|she|they|it|and|but|so|like|okay|right|um|uh)\b/gi) || []).length;
  return hits < 2;
}

/**
 * The display title for a digest.
 * @returns {string} never empty when a name is available.
 */
function displayTitle(entry, fallbackName) {
  if (entry && titleLooksReal(entry)) return entry.title.trim();
  const human = humanizeDigestName(entry ? entry.name : fallbackName);
  if (human) return human;
  if (entry && entry.title) return entry.title.trim();
  return String(fallbackName || '');
}

/**
 * The extractive fragment that the digest engine generated as a stand-in
 * title. For pure-extractive digests this is genuine content (the opening
 * lines of the source), so it is preserved as a SUMMARY rather than shown as
 * a title — nothing is lost when we swap the fragment out of the title slot.
 */
function extractiveSummary(entry) {
  if (!entry) return '';
  if (titleLooksReal(entry)) return '';
  return String(entry.title || '').trim();
}

// ── the index ───────────────────────────────────────────────────────────────
const _cache = new Map(); // ns -> { sig, byNorm: Map<normName, entry> }

function nsFor(agent) {
  return 'kb_' + String(agent || 'shaddai').toLowerCase();
}

function _signature(file) {
  try {
    const st = fs.statSync(file);
    return st.mtimeMs + ':' + st.size;
  } catch (_) { return 'missing'; }
}

/**
 * Build (or fetch from cache) the digest index for an agent.
 * @returns {Map<string, object>} normalized digest name → entry
 */
function digestIndex(agent) {
  const ns = nsFor(agent);
  const file = path.join(RAG_KB_DIR, ns, 'digests.json');
  const sig = _signature(file);
  const cached = _cache.get(ns);
  if (cached && cached.sig === sig) return cached.byNorm;

  const byNorm = new Map();
  try {
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const d of (store.digests || [])) {
      if (!d || !d.name) continue;
      const norm = normalizeDigestName(d.name);
      // First entry wins: digests.json order is the author's order, and a
      // later duplicate must not shadow the first.
      if (byNorm.has(norm)) continue;
      byNorm.set(norm, {
        name: d.name,
        norm,
        title: d.title || '',
        topics: d.topics || [],
        url: d.url || null,
        videoId: d.videoId || null,
        engine: d.engine || '',
        thesis: d.thesis || '',
        words: d.words || 0,
        durationSec: d.durationSec || 0,
        generatedAt: d.generatedAt || null,
        chapters: d.chapters || [],
      });
    }
  } catch (_) { /* agent has no digests.json */ }

  _cache.set(ns, { sig, byNorm });
  return byNorm;
}

/**
 * Resolve a document name to its digest entry.
 * Matches bare AND prefixed forms, in either direction (the digest's own name
 * may itself carry a prefix — PIKADON has one such entry).
 * @returns {object|null}
 */
function resolveDigest(agent, docName) {
  const name = String(docName || '');
  if (!name) return null;
  const idx = digestIndex(agent);
  const byNorm = idx.get(normalizeDigestName(name));
  if (byNorm) return byNorm;
  // Rare: digest named with a prefix, doc named differently.
  return idx.get(name) || null;
}

/**
 * Is this document an organized digest?
 * @param {string} agent
 * @param {string} docName
 * @param {{legacyOnly?: boolean}} [opts] override the env switch
 */
function isDigestDocName(agent, docName, opts) {
  const name = String(docName || '');
  if (!name) return false;
  if (hasDigestPrefix(name)) return true;   // legacy rule always applies
  const legacyOnly = (opts && typeof opts.legacyOnly === 'boolean')
    ? !!opts.legacyOnly
    : !aliasEnabled();
  if (legacyOnly) return false;
  return !!resolveDigest(agent, name);
}

/** 'digest' | 'transcript' — the merge-bucket + boost classification. */
function classifyKind(agent, docName, opts) {
  return isDigestDocName(agent, docName, opts) ? 'digest' : 'transcript';
}

// ── the environment switch ───────────────────────────────────────────────────
function aliasEnabled() {
  const v = String(process.env.SHADDAI_RAG_SOURCE_ALIAS || '').trim().toLowerCase();
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return true;                                  // THE FIX IS THE DEFAULT
}

// Legacy classification, for A/B measurement only.
function legacyClassifyKind(docName) {
  return hasDigestPrefix(docName) ? 'digest' : 'transcript';
}

/**
 * A stable cross-path identity for a source document.
 * Path A (rag-index) calls it `docName`; Path B (brain-index) calls it
 * `title`/`system`. Both can refer to the same underlying source, so the
 * normalized digest name is the best join key we have.
 */
function sourceKey(docName) {
  return normalizeDigestName(docName).toLowerCase();
}

module.exports = {
  RAG_KB_DIR,
  normalizeDigestName,
  hasDigestPrefix,
  humanizeDigestName,
  titleLooksReal,
  displayTitle,
  extractiveSummary,
  digestIndex,
  resolveDigest,
  isDigestDocName,
  classifyKind,
  legacyClassifyKind,
  aliasEnabled,
  sourceKey,
  nsFor,
};

// ── CLI report ───────────────────────────────────────────────────────────────
if (require.main === module) {
  if (process.argv.includes('--json')) {
    const out = {};
    for (const agent of ['SHADDAI', 'NEXUS', 'ZEROX', 'ORACLE', 'TURTLE', 'QUILL', 'PIKADON']) {
      out[agent] = [...digestIndex(agent).values()];
    }
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } else {
    console.log('digest-index — per-agent report');
    console.log('aliasEnabled (the fix):', aliasEnabled());
    console.log('');
    for (const agent of ['SHADDAI', 'NEXUS', 'ZEROX', 'ORACLE', 'TURTLE', 'QUILL', 'PIKADON']) {
      const idx = digestIndex(agent);
      const ns = nsFor(agent);
      let docs = new Set();
      try {
        docs = new Set((JSON.parse(fs.readFileSync(path.join(RAG_KB_DIR, ns, 'docs.json'), 'utf8')) || [])
          .map(d => d && d.name).filter(Boolean));
      } catch (_) {}
      const entries = [...idx.values()];
      const dangling = entries.filter(e => !docs.has(e.name) && !docs.has('DIGEST_' + e.name) && !docs.has(e.norm));
      const realTitles = entries.filter(e => titleLooksReal(e));
      console.log(
        `${agent.padEnd(9)} digests=${String(entries.length).padStart(2)}` +
        ` realTitles=${String(realTitles.length).padStart(2)}` +
        ` dangling=${String(dangling.length).padStart(2)}` +
        (dangling.length ? '  ' + JSON.stringify(dangling.map(d => d.name)) : '')
      );
    }
  }
}
