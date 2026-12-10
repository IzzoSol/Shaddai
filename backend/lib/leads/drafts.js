'use strict';
// Lead Desk slice 4 — draft-only outreach. Nothing here sends, posts, DMs,
// emails, or calls any third-party write API. Output is text a human copies,
// or an X compose link a human opens and taps send themselves.
const B58 = /\b[1-9A-HJ-NP-Za-km-z]{32,}\b/g;
const URL_RE = /https?:\/\/[^\s)]+/gi;
const HYPE = /\b(guaranteed|guarantee|100x|risk[- ]free|act now|limited time)\b/gi;
function cleanDraft(text, allowedUrls = []) {
  let t = String(text || '').replace(B58, '').replace(HYPE, '');
  t = t.replace(URL_RE, (u) => (allowedUrls.includes(u) ? u : ''));
  return t.replace(/\s+/g, ' ').trim();
}
function safetyChecks(text) {
  const t = String(text || '');
  return [
    { id: 'price', label: 'mentions a price?', warn: /[$£€]\s?\d|\b\d+\s?(usd|dollars|per month|\/mo)\b/i.test(t) },
    { id: 'claim', label: 'makes a claim?', warn: /\b(guaranteed|best|#1|proven|results|100x)\b/i.test(t) },
    { id: 'links', label: 'links?', warn: URL_RE.test(t) },
  ];
}
function shortQuote(quote, max = 90) {
  const q = String(quote || '').replace(/\s+/g, ' ').trim();
  return q.length <= max ? q : q.slice(0, max - 1).trimEnd() + '…';
}
function generateDrafts(lead, opts = {}) {
  if (!lead || !lead.id || !lead.quote) throw new Error('lead with id and quote required');
  const q = shortQuote(lead.quote);
  const problem = lead.problemTag || 'this';
  const offer = cleanDraft(opts.offer || 'what I am building', opts.allowedUrls || []);
  const variants = [
    { kind: 'short', text: `Saw your post: "${q}" Happy to share how ${offer} handles ${problem} if useful.` },
    { kind: 'friendly', text: `Hi — your note about ${problem} stood out: "${q}" I have been working on ${offer} for exactly that. Want a quick look, no pitch if it is not a fit?` },
    { kind: 'direct', text: `Re: "${q}" — ${offer} addresses ${problem}. I can send details if you want them.` },
  ].map((v) => ({ ...v, leadId: lead.id, quoteRef: lead.id, label: 'template draft',
    text: cleanDraft(v.text, opts.allowedUrls || []), state: 'Drafted' }));
  return variants;
}
function xReplyDraft(lead, text) {
  const clean = cleanDraft(text).slice(0, 280);
  let intentUrl = null;
  const m = String(lead && lead.url || '').match(/(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/i);
  if (m) intentUrl = `https://x.com/intent/post?text=${encodeURIComponent(clean)}&in_reply_to=${m[1]}`;
  return { text: clean, charCount: clean.length, intentUrl };
}
const STATES = ['Drafted', 'Approved', 'Copied/Opened', 'Marked sent'];
function transition(draft, next) {
  // Approve is a human gate: Copy/Opened requires Approved first. No bypass.
  if (next === 'Copied/Opened' && draft.state !== 'Approved') throw new Error('Approve required before copy/open');
  if (!STATES.includes(next)) throw new Error('unknown state');
  return { ...draft, state: next };
}
module.exports = { cleanDraft, safetyChecks, generateDrafts, xReplyDraft, transition, STATES };
