'use strict';
// Lead Desk slice 2 — deterministic, explainable buyer-intent scoring.
// No LLM required. Optional re-ranking is a later layer; this always works
// with zero keys and never invents a date, count, or claim.

const INTENT = [
  [/\blooking for\b/i, 22, 'asked for a recommendation'],
  [/\b(anyone|anybody) (recommend|use|using)\b/i, 22, 'asked the community for a recommendation'],
  [/\brecommend(ation|ations)?\b/i, 24, 'mentions a recommendation'],
  [/\balternative to\b/i, 22, 'looking for an alternative'],
  [/\bneed (a|an|the)? ?(way|tool|app|software|service|help)\b/i, 24, 'states a need'],
  [/\bis there (a|an|any) (tool|app|way|software|service)\b/i, 20, 'asks if a tool exists'],
  [/\bhow do (you|i|we) (track|manage|handle|find|organize|organise)\b/i, 16, 'asks how others handle it'],
  [/\btired of\b|\bsick of\b|\bfrustrated (with|by)\b/i, 14, 'frustrated with the current way'],
  [/\bmanual(ly)? (spreadsheet|process|tracking|work)\b|\bspreadsheet\b/i, 12, 'mentions manual spreadsheet work'],
  [/\bswitch(ing)? (from|to)\b|\breplace\b/i, 12, 'considering switching'],
];
const URGENCY = /\b(urgent|urgently|asap|immediately|this week|budget|paying|paid|price|cost|pricing|buy|purchase|subscribe)\b/i;
const NEGATIVE = [
  [/\b(i|we) (built|launched|made|created|shipped)\b|\bcheck out my\b|\bmy (new )?(tool|app|product|startup)\b/i, -45, 'self-promotion'],
  [/\b(hiring|we are hiring|job opening|apply now|send your resume|send your cv)\b/i, -50, 'job post'],
  [/\bgiveaway\b|\bfree (tokens|airdrop)\b/i, -40, 'giveaway'],
  [/\bfor hire\b|\blooking for (a )?job\b|\bopen to work\b/i, -45, 'job seeking'],
];
const HARD_DROP = /\b(nsfw|onlyfans|porn|minor|underage|child sexual)\b/i;

function cleanText(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'").replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}
function clipQuote(s, max) {
  const t = cleanText(s);
  const limit = max || 280;
  if (t.length <= limit) return t;
  return t.slice(0, limit - 1).trimEnd() + '…';
}
function briefTerms(brief) {
  const b = brief || {};
  const raw = [b.sell, b.who, b.where, b.problem, b.keywords].filter(Boolean).join(' ');
  const stop = new Set('the and for with that this from your you are who what when where tools tool app software service help people users small'.split(' '));
  return [...new Set(raw.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w)))].slice(0, 24);
}
function buildQueries(brief) {
  const b = brief || {};
  const sell = cleanText(b.sell || b.topic || 'a tool').slice(0, 80);
  const problem = cleanText(b.problem || '').slice(0, 80);
  const base = problem || sell;
  const qs = [
    'looking for ' + sell,
    'anyone recommend ' + sell,
    'alternative to ' + sell,
    'need a way to ' + base,
    'is there a tool for ' + base,
    'how do you track ' + base,
    'tired of manual ' + base,
    'manual spreadsheet ' + base,
    'recommend ' + sell,
    'switching from ' + sell,
  ];
  return [...new Set(qs.map((q) => q.replace(/\s+/g, ' ').trim()))].slice(0, 12);
}
function problemTag(text, brief) {
  const t = String(text || '').toLowerCase();
  const tags = [
    [/spreadsheet|manual/, 'manual process'],
    [/track|tracking|organize|organise/, 'tracking'],
    [/alternative|switch|replace/, 'switching tools'],
    [/recommend|looking for|is there/, 'seeking a tool'],
    [/price|cost|budget|paying/, 'budget'],
    [/client|customer|lead/, 'finding customers'],
  ];
  for (const [re, tag] of tags) if (re.test(t)) return tag;
  const terms = briefTerms(brief);
  const hit = terms.find((w) => t.includes(w));
  return hit || 'general';
}
function scoreLead(lead, brief, now) {
  const at = now ? new Date(now).getTime() : Date.now();
  const text = cleanText([lead && lead.title, lead && lead.quote].filter(Boolean).join(' — '));
  const reasons = [];
  if (HARD_DROP.test(text)) return { score: 0, intent: 'low', reasons: ['dropped: unsafe content'], problemTag: 'dropped', hardDrop: true };
  let score = 0;
  for (const [re, pts, why] of INTENT) if (re.test(text)) { score += pts; reasons.push(why); }
  if (URGENCY.test(text)) { score += 16; reasons.push('mentions budget or urgency'); }
  if (/\?/.test(text)) { score += 8; reasons.push('asks a question'); }
  const terms = briefTerms(brief);
  const hits = terms.filter((w) => text.toLowerCase().includes(w));
  if (hits.length) { score += Math.min(15, hits.length * 5); reasons.push("mentions '" + hits[0] + "'"); }
  if (lead && /reddit\.com\/r\/(smallbusiness|Entrepreneur|startups|SaaS|marketing)\b/i.test(lead.url || '')) {
    score += 6; reasons.push('asks in a buying-stage community');
  }
  for (const [re, pts, why] of NEGATIVE) if (re.test(text)) { score += pts; reasons.push(why); }
  const posted = lead && lead.postedAt ? new Date(lead.postedAt).getTime() : NaN;
  if (Number.isFinite(posted)) {
    const ageH = Math.max(0, (at - posted) / 3600000);
    if (ageH > 60 * 24) { score -= 25; reasons.push('older than 60 days'); }
    else if (ageH <= 48) { score += 12; reasons.push(ageH < 1 ? 'posted under an hour ago' : 'posted ' + Math.round(ageH) + ' h ago'); }
    else {
      const decay = Math.max(0, 12 * (1 - (ageH - 48) / (30 * 24 - 48)));
      score += Math.round(decay);
      if (decay >= 3) reasons.push('posted ' + Math.round(ageH / 24) + ' d ago');
    }
  } else {
    reasons.push('date unknown');
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const intent = score >= 55 ? 'high' : score >= 35 ? 'medium' : 'low';
  return { score, intent, reasons: [...new Set(reasons)].slice(0, 6), problemTag: problemTag(text, brief), hardDrop: false };
}
module.exports = { buildQueries, scoreLead, cleanText, clipQuote, briefTerms, problemTag };
