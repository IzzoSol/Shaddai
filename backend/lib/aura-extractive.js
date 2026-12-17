'use strict';
/**
 * SHADDAI AURA — extractive compression + frozen-prefix canonicalizer (Lane 6, 2026-11-27).
 *
 * Original implementation (no third-party code). Two levers, both SIM-proven locally:
 *   1. compressExtractive(text, opts) — sentence-level extractive compression for LONG
 *      prompts only. Scores sentences by query overlap, position, and entity density;
 *      always preserves instructions, questions, numbers, code fences, URLs, negations
 *      and constraints. Short prompts pass through untouched (zero risk).
 *   2. canonicalPrefix({system, tools}) — deterministic, order-independent serialization
 *      of the stable prompt prefix (system + tool schemas) so a provider prompt cache
 *      sees byte-identical prefixes across calls. Returns a sha256 prefix hash.
 *   3. budgetGuard({spentTokens, capTokens}) — warn at 80%, pause at 100% of a token cap.
 *
 * Token counts use Aura's estimator (chars / 4) and are ESTIMATES, not provider-billed
 * counts. Never throws to the caller.
 */

const crypto = require('crypto');

const CHARS_PER_TOK = 4;
const MIN_COMPRESS_CHARS = 800;   // below this, extractive compression is a no-op
const DEFAULT_TARGET_RATIO = 0.55; // keep ~55% of characters on long prompts
const COST_PER_1K = 0.0005;        // blended $/1k estimate, matches aura.js

function estTokens(str) {
  return Math.max(1, Math.ceil(String(str || '').length / CHARS_PER_TOK));
}

function costUsd(tokens) {
  return Math.round((tokens / 1000) * COST_PER_1K * 1e6) / 1e6;
}

// --- sentence splitting that keeps code fences verbatim -------------------
function splitSegments(text) {
  // Returns [{type:'code'|'prose', text}] preserving fenced blocks untouched.
  const parts = String(text || '').split(/(```[\s\S]*?```)/g);
  return parts.filter((p) => p !== '').map((p) => ({
    type: p.startsWith('```') ? 'code' : 'prose',
    text: p,
  }));
}

function splitSentences(prose) {
  // Split on sentence terminators and newlines, keeping delimiters attached.
  const raw = String(prose || '').match(/[^.!?\n]+[.!?]*\n?/g) || [];
  return raw.map((s) => s.trim()).filter(Boolean);
}

const CONSTRAINT_RE = /\b(must|never|always|only|not|no|don'?t|do not|required|exactly|at most|at least|before|after|without)\b/i;
const ENTITY_RE = /(\d|https?:\/\/|www\.|\$|%|@|#|\b[A-Z][a-z]+\s[A-Z][a-z]+\b)/;

function scoreSentence(sentence, queryTerms, index, total) {
  const s = String(sentence || '');
  const lower = s.toLowerCase();
  let score = 0;
  // Query overlap dominates: sentences answering the ask survive.
  for (const t of queryTerms) {
    if (t.length >= 3 && lower.includes(t)) score += 3;
  }
  // Entity density: numbers, money, percents, URLs, proper names carry facts.
  const entities = (s.match(/\d+(?:\.\d+)?%?/g) || []).length;
  score += Math.min(entities, 4) * 2;
  if (ENTITY_RE.test(s)) score += 2;
  if (CONSTRAINT_RE.test(s)) score += 3;
  if (s.includes('?')) score += 4;
  // Position: openings (instructions) and closings (the actual question) matter most.
  if (index === 0) score += 3;
  if (index === total - 1) score += 3;
  if (index === 1) score += 1;
  // Mild length penalty so filler rambles drop first.
  score -= Math.min(2, Math.floor(s.length / 160));
  return score;
}

function isProtected(sentence, index, total) {
  const s = String(sentence || '');
  if (index === 0 || index === total - 1) return true; // instruction + question
  if (s.includes('?')) return true;
  if (/\d/.test(s)) return true;                       // any number is a fact
  if (/https?:\/\/|www\./.test(s)) return true;
  if (CONSTRAINT_RE.test(s)) return true;
  if (/^#{1,6}\s/.test(s)) return true;                // headings
  return false;
}

/**
 * compressExtractive(text, {query, targetRatio}) ->
 *   { compressed, originalTokens, compressedTokens, savedTokens, kept, dropped, applied }
 * Query defaults to the last sentence (usually the actual ask).
 */
function compressExtractive(text, opts = {}) {
  try {
    const original = String(text || '');
    const originalTokens = estTokens(original);
    if (original.length < MIN_COMPRESS_CHARS) {
      return { compressed: original, originalTokens, compressedTokens: originalTokens, savedTokens: 0, kept: 0, dropped: 0, applied: false };
    }
    const targetRatio = Number(opts.targetRatio) > 0 && Number(opts.targetRatio) < 1
      ? Number(opts.targetRatio) : DEFAULT_TARGET_RATIO;
    const targetChars = Math.max(200, Math.floor(original.length * targetRatio));

    const segments = splitSegments(original);
    let kept = 0, dropped = 0;
    const outParts = [];

    for (const seg of segments) {
      if (seg.type === 'code') { outParts.push(seg.text); continue; }
      const sentences = splitSentences(seg.text);
      if (sentences.length <= 3) { outParts.push(seg.text.trim()); kept += sentences.length; continue; }
      const query = String(opts.query || sentences[sentences.length - 1] || '');
      const queryTerms = [...new Set(query.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3))];
      const scored = sentences.map((s, i) => ({
        s, i,
        score: scoreSentence(s, queryTerms, i, sentences.length),
        protected: isProtected(s, i, sentences.length),
      }));
      // Greedy: protected first, then highest score, until target met.
      const ranked = [...scored].sort((a, b) => (b.protected - a.protected) || (b.score - a.score) || (a.i - b.i));
      const keepSet = new Set();
      let chars = 0;
      for (const r of ranked) {
        if (r.protected || chars + r.s.length <= targetChars) {
          keepSet.add(r.i);
          chars += r.s.length + 1;
        }
      }
      const keptSentences = scored.filter((r) => keepSet.has(r.i)).map((r) => r.s);
      kept += keptSentences.length;
      dropped += sentences.length - keptSentences.length;
      outParts.push(keptSentences.join(' '));
    }

    const compressed = outParts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const compressedTokens = estTokens(compressed);
    return {
      compressed,
      originalTokens,
      compressedTokens,
      savedTokens: Math.max(0, originalTokens - compressedTokens),
      kept, dropped, applied: dropped > 0,
    };
  } catch (_) {
    const original = String(text || '');
    const t = estTokens(original);
    return { compressed: original, originalTokens: t, compressedTokens: t, savedTokens: 0, kept: 0, dropped: 0, applied: false };
  }
}

// --- frozen canonical prefix for provider prompt caching -------------------
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

/**
 * canonicalPrefix({system, tools}) -> { prefix, prefixHash, prefixTokens, toolCount }
 * Tools are sorted by name and serialized with sorted keys, so the same logical
 * prefix is byte-identical regardless of input ordering — the precondition for
 * provider prompt-cache hits. The variable suffix (user prompt/history) stays out.
 */
function canonicalPrefix({ system = '', tools = [] } = {}) {
  try {
    const sys = String(system || '').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const toolList = (Array.isArray(tools) ? tools : [])
      .map((t) => ({ name: String(t.name || ''), description: String(t.description || ''), schema: t.schema || {} }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const prefix = sys + '\n---TOOLS---\n' + stableStringify(toolList);
    return {
      prefix,
      prefixHash: crypto.createHash('sha256').update(prefix).digest('hex'),
      prefixTokens: estTokens(prefix),
      toolCount: toolList.length,
    };
  } catch (_) {
    return { prefix: '', prefixHash: '', prefixTokens: 0, toolCount: 0 };
  }
}

// --- spend guard: warn / pause caps -----------------------------------------
/**
 * budgetGuard({spentTokens, capTokens}) ->
 *   { state: 'ok'|'warn'|'pause', spentTokens, capTokens, remainingTokens, pctUsed }
 * warn at >=80% of cap, pause at >=100%. capTokens<=0 means no cap (state ok).
 */
function budgetGuard({ spentTokens = 0, capTokens = 0 } = {}) {
  const spent = Math.max(0, Number(spentTokens) || 0);
  const cap = Number(capTokens) || 0;
  if (cap <= 0) return { state: 'ok', spentTokens: spent, capTokens: 0, remainingTokens: Infinity, pctUsed: 0 };
  const pctUsed = Math.round((spent / cap) * 1000) / 1000;
  const state = spent >= cap ? 'pause' : (spent >= cap * 0.8 ? 'warn' : 'ok');
  return { state, spentTokens: spent, capTokens: cap, remainingTokens: Math.max(0, cap - spent), pctUsed };
}

module.exports = { compressExtractive, canonicalPrefix, budgetGuard, estTokens, costUsd, MIN_COMPRESS_CHARS };
