'use strict';
/**
 * aura-tokens.js — exact token counting via gpt-tokenizer (MIT, pure-JS,
 * no native deps). Falls back to a char/4 heuristic if the package is ever
 * absent, so this never breaks a deploy.
 *
 * Used by aura-budget (guardrails) and aura (savings stats) so token math is
 * accurate, not approximate.
 *
 * Exports: { count, countMessages, exact }
 */

let _encode = null, _exact = false;
try { _encode = require('gpt-tokenizer').encode; _exact = true; }
catch (_) { _encode = null; _exact = false; }

/** Count tokens in a string. Exact when gpt-tokenizer is present. */
function count(text) {
  const s = String(text || '');
  if (!s) return 0;
  if (_encode) {
    try { return _encode(s).length; } catch (_) { /* fall through */ }
  }
  return Math.ceil(s.length / 4);
}

/** Count tokens across a chat message array (role + content), incl. ~4 tok/msg overhead. */
function countMessages(messages) {
  if (!Array.isArray(messages)) return count(messages);
  let t = 0;
  for (const m of messages) t += count((m && m.content) || '') + 4;
  return t;
}

module.exports = { count, countMessages, exact: () => _exact };
