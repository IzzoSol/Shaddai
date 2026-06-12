'use strict';
/**
 * aura-compress.js — context-window compression for AURA.
 *
 * AINL insight: re-sending the full conversation every call causes the
 * "context window explosion" that drives $100+ bills. AURA compresses older
 * history into a lean "compressed state" before each LLM call:
 *   - system + the most recent N turns are kept verbatim (fidelity where it matters)
 *   - older turns are extractively summarized (keep info-dense sentences, drop filler)
 *   - near-duplicate lines are removed
 *
 * Deterministic by default (no LLM needed). An optional async llmSummarize hook
 * can replace the extractive pass with a real summary when a model is available.
 *
 * Exports: { compress, compressAsync, estTokens }
 */

const estTokens = (s) => Math.ceil(String(s || '').length / 4);

function sentences(text) {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
}

// score a sentence for information density
function scoreSentence(s) {
  let sc = Math.min(s.length / 80, 1) * 0.4;
  if (/\d/.test(s)) sc += 0.3;                                  // numbers/data
  if (/[$%]|\b(usd|btc|eth|error|fail|done|result|because|so that|decided|must)\b/i.test(s)) sc += 0.3;
  if (/\b(todo|next|plan|goal|deliver)\b/i.test(s)) sc += 0.15;
  return sc;
}

function extractiveSummary(text, keepRatio = 0.35, maxChars = 600) {
  const sents = sentences(text);
  if (sents.length <= 2) return text.slice(0, maxChars);
  const ranked = sents.map((s, i) => ({ s, i, sc: scoreSentence(s) }))
    .sort((a, b) => b.sc - a.sc)
    .slice(0, Math.max(1, Math.ceil(sents.length * keepRatio)))
    .sort((a, b) => a.i - b.i);                                 // restore order
  let out = ranked.map(r => r.s).join(' ');
  if (out.length > maxChars) out = out.slice(0, maxChars) + '…';
  return out;
}

function dedupe(messages) {
  const seen = new Set(); const out = [];
  for (const m of messages) {
    const key = (m.role || '') + '|' + String(m.content || '').slice(0, 120).toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key); out.push(m);
  }
  return out;
}

/**
 * compress(messages, opts) — deterministic.
 * opts: { keepRecent=4 } — number of most-recent non-system turns kept verbatim.
 */
function compress(messages, opts = {}) {
  const keepRecent = opts.keepRecent != null ? opts.keepRecent : 4;
  const msgs = dedupe(messages || []);
  const before = estTokens(msgs.map(m => m.content).join('\n'));

  const system = msgs.filter(m => m.role === 'system');
  const convo = msgs.filter(m => m.role !== 'system');
  const recent = convo.slice(-keepRecent);
  const older = convo.slice(0, Math.max(0, convo.length - keepRecent));

  const out = [...system];
  if (older.length) {
    const blob = older.map(m => `${m.role}: ${m.content}`).join('\n');
    out.push({ role: 'system', content: '[Compressed earlier context]\n' + extractiveSummary(blob, 0.35, 900) });
  }
  out.push(...recent);

  const after = estTokens(out.map(m => m.content).join('\n'));
  return { messages: out, tokensBefore: before, tokensAfter: after, savedPct: before ? Math.round((1 - after / before) * 100) : 0 };
}

/**
 * compressAsync(messages, { keepRecent, llmSummarize })
 * If llmSummarize(text)->Promise<string> is supplied, use it for the older
 * block (real summary); otherwise falls back to the deterministic extractive pass.
 */
async function compressAsync(messages, opts = {}) {
  if (!opts.llmSummarize) return compress(messages, opts);
  const keepRecent = opts.keepRecent != null ? opts.keepRecent : 4;
  const msgs = dedupe(messages || []);
  const before = estTokens(msgs.map(m => m.content).join('\n'));
  const system = msgs.filter(m => m.role === 'system');
  const convo = msgs.filter(m => m.role !== 'system');
  const recent = convo.slice(-keepRecent);
  const older = convo.slice(0, Math.max(0, convo.length - keepRecent));
  const out = [...system];
  if (older.length) {
    const blob = older.map(m => `${m.role}: ${m.content}`).join('\n');
    let summary;
    try { summary = await opts.llmSummarize(blob); } catch (_) { summary = null; }
    out.push({ role: 'system', content: '[Compressed earlier context]\n' + (summary && summary.length > 10 ? summary : extractiveSummary(blob, 0.35, 900)) });
  }
  out.push(...recent);
  const after = estTokens(out.map(m => m.content).join('\n'));
  return { messages: out, tokensBefore: before, tokensAfter: after, savedPct: before ? Math.round((1 - after / before) * 100) : 0 };
}

module.exports = { compress, compressAsync, estTokens };
