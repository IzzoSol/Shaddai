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
// THE TWIN PROBLEM (layer 2 — "digested knowledge")
// ─────────────────────────────────────────────────────────────────────────────
// For 6 of the 7 agent KBs each digest exists TWICE in the corpus:
//
//   <name>            → the RAW TRANSCRIPT   (kind:'transcript', or undefined)
//   DIGEST_<name>     → the SYNTHESIZED DIGEST (kind:'digest', or undefined)
//
// `digests.json` lists the BARE names. Because this module keys the index by
// the PREFIX-STRIPPED name, BOTH twins classify as "a digest" — which is
// correct for classification, but WRONG for RECALL: a ranked hit list that
// contains both twins can easily put the raw transcript first, and layer 2
// then renders raw transcript prose under a heading that promises organized,
// digested knowledge.
//
// So classification alone is not enough. This module ALSO answers the harder
// question: "for this source, WHICH document is the synthesized digest?"
// — `canonicalDigestDoc()`. The rule is deliberately conservative, because
// `kind` is NOT reliable across the corpus:
//
//   priority 4  kind === 'digest'          (ORACLE/ZEROX/NEXUS/TURTLE/PIKADON)
//   priority 3  DIGEST_/MASTERY_ prefix    (SHADDAI — kind is undefined there)
//   priority 2  kind undefined             (QUILL — bare name IS the digest)
//   priority 1  kind === 'transcript'       (raw twin, last-resort fallback)
//
// Per-agent outcome (measured against the live corpus, see the CLI report):
//
//   SHADDAI  6 digests — bare = raw transcript, DIGEST_<name> twin = synthesized
//            digest (kind undefined, text starts "DIGEST · SHADDAI · …").
//            → the TWIN wins (priority 3 > 2).
//   ORACLE   8 digests — bare = transcript (kind), DIGEST_<name> = digest (kind).
//            → the TWIN wins (priority 4 > 1).
//   ZEROX    8 digests — same as ORACLE. (ZEROX also keeps a MASTERY_ twin for
//            one source; the kind:'digest' DIGEST_ twin still outranks it.)
//   NEXUS    6 digests — same as ORACLE.
//   TURTLE   6 digests — same as ORACLE.
//   QUILL   17 digests — NO prefixed twin at all; the bare doc IS the digest.
//            → the BARE doc wins (priority 2). This agent is why a
//              `kind === 'digest'` FILTER would be catastrophic: it would
//              silently empty QUILL's whole digest layer.
//   PIKADON  5 digests — 4 with twins (transcript + digest kinds), 1
//            (DIGEST_pikadon_pentagi_doctrine) is listed in digests.json but
//            has NO document at all → dangling, no canonical, safely skipped.
//
// A rule keyed on `kind === 'digest'` alone is therefore WRONG in both
// directions: it kills QUILL and SHADDAI (no kind:'digest' docs) and it is
// unnecessary for the other five (the prefix already identifies the twin).
// The priority ladder above is correct for all 7 agents and always falls
// back to "show the document the retriever found" when nothing better exists.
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

// ── the corpus view: WHICH document is the synthesized digest? ───────────────
//
// The digest index above says "this name IS a digest". It cannot say "this
// name is the DIGEST (as opposed to the raw transcript it was made from)"
// because digests.json records one name for a pair of documents.
//
// This view answers that question by looking at the agent's OWN corpus
// (`backend/data/rag/kb_<agent>/docs.json`) and picking, per SOURCE, the
// document that best represents the synthesized digest. It is cached by
// (mtime,size) of the store, so the file is parsed once per corpus change,
// not once per query.
//
// It deliberately does NOT touch the retrieval path: it never ranks, never
// re-scores and never changes which SOURCES are relevant. It only decides
// WHICH FORM of an already-relevant source gets rendered.
const _corpusCache = new Map(); // ns -> { sig, byName: Map<name, info>, canonical: Map<key, entry> }

/** How strongly a document looks like "the synthesized digest" of its source. */
function _digestPriority(info) {
  const kind = info.kind;
  if (kind === 'digest') return 4;                                  // explicit
  if (hasDigestPrefix(info.name) && kind !== 'transcript') return 3; // convention
  if (kind === 'transcript') return 1;                               // raw source
  return 2;                                                        // kind unknown
}

/** Deterministic tie-break between two documents of equal priority. */
function _betterName(a, b) {
  const pa = hasDigestPrefix(a) ? 1 : 0;
  const pb = hasDigestPrefix(b) ? 1 : 0;
  if (pa !== pb) return pa > pb;
  const da = /^DIGEST_/.test(a) ? 1 : 0;
  const db = /^DIGEST_/.test(b) ? 1 : 0;
  if (da !== db) return da > db;
  return String(a) < String(b);
}

/** Normalize one corpus document into the few fields the digest path needs. */
function _docInfo(d) {
  const chunks = Array.isArray(d.chunks) ? d.chunks : [];
  const c0 = chunks[0] || null;
  return {
    name: String(d.name),
    id: d.id || null,
    kind: (d.kind === undefined || d.kind === null) ? null : String(d.kind),
    // The document's own text is the canonical digest body. Some synthesized
    // digests are stored un-chunked (SHADDAI) — their text is the digest.
    text: String(d.text || '') || (c0 ? String(c0.text || '') : ''),
    chunkCount: chunks.length,
  };
}

/**
 * The corpus view for one agent: every digest candidate document, plus the
 * canonical (synthesized) document per SOURCE key.
 * @returns {{byName: Map<string, object>, canonical: Map<string, object>}}
 */
function corpusIndex(agent) {
  const ns = nsFor(agent);
  const file = path.join(RAG_KB_DIR, ns, 'docs.json');
  // The corpus view depends on BOTH stores: docs.json for the documents and
  // digests.json for "which names are digests at all".
  const sig = _signature(file) + '|' + _signature(path.join(RAG_KB_DIR, ns, 'digests.json'));
  const cached = _corpusCache.get(ns);
  if (cached && cached.sig === sig) return cached;

  const byName = new Map();
  const canonical = new Map();

  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const docs = Array.isArray(raw) ? raw : ((raw && raw.docs) || []);

    // Source keys that are digests according to digests.json.
    const digestKeys = new Set();
    for (const e of digestIndex(agent).values()) digestKeys.add(sourceKey(e.name));

    for (const d of docs) {
      if (!d || !d.name) continue;
      const info = _docInfo(d);
      const key = sourceKey(info.name);
      const isDigestKind = info.kind === 'digest';
      const prefixed = hasDigestPrefix(info.name);
      // Only digest candidates matter here: a document that is neither a
      // digest by kind, nor digest-named, nor listed in digests.json can
      // never be the canonical form of a digest source.
      if (!isDigestKind && !prefixed && !digestKeys.has(key)) continue;

      byName.set(info.name, info);
      const pri = _digestPriority(info);
      const cur = canonical.get(key);
      if (!cur || pri > cur.pri || (pri === cur.pri && _betterName(info.name, cur.info.name))) {
        canonical.set(key, { key, info, pri });
      }
    }
  } catch (_) { /* agent has no corpus */ }

  const out = { sig, byName, canonical };
  _corpusCache.set(ns, out);
  return out;
}

/**
 * The corpus record for one document name (or null).
 */
function docInfoFor(agent, docName) {
  const name = String(docName || '');
  if (!name) return null;
  const idx = corpusIndex(agent);
  return idx.byName.get(name) || null;
}

/**
 * The SYNTHESIZED digest document for the source a document belongs to.
 *
 * Returns null when the corpus has nothing better than what the caller
 * already has (e.g. a dangling digests.json entry with no document), so
 * callers can always fall back to the document the retriever found.
 *
 * @returns {{key:string, info:object, pri:number}|null}
 */
function canonicalDigestDoc(agent, docName) {
  const key = sourceKey(docName);
  if (!key) return null;
  try {
    const idx = corpusIndex(agent);
    return idx.canonical.get(key) || null;
  } catch (_) { return null; }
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
  // ── the twin view: which document IS the synthesized digest? ──
  corpusIndex,
  docInfoFor,
  canonicalDigestDoc,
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

      // Which twin does layer 2 render for each digest? (the twin view)
      const corpus = corpusIndex(agent);
      const twinRows = [];
      for (const e of entries) {
        const canon = corpus.canonical.get(sourceKey(e.name));
        const bare = corpus.byName.get(e.name);
        const pref = corpus.byName.get('DIGEST_' + e.name);
        const kindOf = (d) => (d ? (d.kind || 'undef') : '-');
        twinRows.push(
          `    ${e.name.padEnd(42)} bare=${kindOf(bare).padEnd(10)}` +
          ` DIGEST_=${kindOf(pref).padEnd(10)} canonical=${canon ? canon.info.name : '(none)'}` +
          ` [${canon ? 'pri ' + canon.pri : '-'}]`
        );
      }
      if (twinRows.length) console.log(twinRows.join('\n'));
    }
  }
}
