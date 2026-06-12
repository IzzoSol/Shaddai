'use strict';
/**
 * aura-ir.js — compact Intermediate Representation for inter-agent messages.
 *
 * AINL insight: agents passing full natural-language paragraphs to each other
 * burns 60-80% more tokens than necessary. AURA-IR encodes a delegation as a
 * terse, structured directive that the receiving agent expands — same intent,
 * far fewer tokens.
 *
 * Format (one line):
 *   IR1 <AGENT> <INTENT> k=v;k=v :: <compressed-context>
 *
 * Exports: { encodeIR, decodeIR, toIR, expandIR, estTokens }
 */

const estTokens = (s) => Math.ceil(String(s || '').length / 4);

const INTENT_VERBS = ['fetch','get','analyze','summarize','write','generate','research','check',
  'compare','audit','price','scan','monitor','create','review','translate','classify','rank','find'];

const STOP = new Set(('a an the of to in on at for and or but is are was were be please go and then ' +
  'me back clearly it this that with using your you i we they report return give show tell about').split(' '));

// ── structured IR <-> string (exact round-trip) ──────────────────────────────
function encodeIR(ir) {
  const agent = (ir.agent || 'SHADDAI').toUpperCase();
  const intent = (ir.intent || 'do').toLowerCase();
  const params = Object.entries(ir.params || {})
    .map(([k, v]) => `${k}=${String(v).replace(/[;:|]/g, '_')}`).join(';');
  const ctx = (ir.context || '').replace(/[\r\n]+/g, ' ').trim();
  return `IR1 ${agent} ${intent}${params ? ' ' + params : ''}${ctx ? ' :: ' + ctx : ''}`;
}

function decodeIR(str) {
  const m = String(str || '').match(/^IR1\s+(\S+)\s+(\S+)(?:\s+([^:]+?))?(?:\s*::\s*(.*))?$/);
  if (!m) return { agent: 'SHADDAI', intent: 'do', params: {}, context: String(str || '') };
  const params = {};
  if (m[3]) m[3].trim().split(';').forEach(p => { const [k, ...r] = p.split('='); if (k) params[k.trim()] = r.join('='); });
  return { agent: m[1], intent: m[2], params, context: (m[4] || '').trim() };
}

// ── natural language → compact IR (the token-saving compressor) ──────────────
function toIR(naturalTask, agent) {
  const text = String(naturalTask || '');
  const low = text.toLowerCase();
  const intent = INTENT_VERBS.find(v => new RegExp('\\b' + v + '\\b').test(low)) || 'do';
  const params = {};

  // entity extraction (deterministic, no LLM)
  const sym = low.match(/\b(bitcoin|btc|ethereum|eth|solana|sol|[a-z]{2,6})\b\s*(?:price|token|coin)/);
  if (sym) params.target = sym[1];
  const quoted = text.match(/["“]([^"”]{2,60})["”]/); if (quoted) params.q = quoted[1];
  const url = text.match(/https?:\/\/\S+/); if (url) params.url = url[0];
  const num = text.match(/\b(\d+(?:\.\d+)?)\s*(usd|days?|hours?|%|km|mi|words?)?\b/);
  if (num) params.n = num[1] + (num[2] ? num[2] : '');

  // compressed context = top content keywords (dedup, no stopwords)
  const kw = [...new Set(low.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length >= 4 && !STOP.has(w)))].slice(0, 8).join(' ');

  const ir = { agent: agent || 'SHADDAI', intent, params, context: kw };
  const encoded = encodeIR(ir);
  return {
    ir, encoded,
    tokensBefore: estTokens(text),
    tokensAfter: estTokens(encoded),
    savedPct: text.length ? Math.round((1 - encoded.length / text.length) * 100) : 0,
  };
}

// ── IR → a short instruction the receiving agent can act on ──────────────────
function expandIR(str) {
  const d = decodeIR(str);
  const p = Object.entries(d.params).map(([k, v]) => `${k}: ${v}`).join(', ');
  return `Task for ${d.agent}: ${d.intent}${p ? ' (' + p + ')' : ''}${d.context ? '. Context: ' + d.context : ''}. Use your tools; deliver concrete results.`;
}

module.exports = { encodeIR, decodeIR, toIR, expandIR, estTokens };
