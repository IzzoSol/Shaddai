'use strict';
const INTENT = [
  [/\b(looking for|searching for|in the market for)\b/i, 26, 'looking for a solution'],
  [/\b(anyone recommend|recommendations?|what do you use|anyone use|any suggestions)\b/i, 26, 'asked for a recommendation'],
  [/\b(alternative to|alternatives to|switching from|replace|replacement for)\b/i, 24, 'looking for an alternative'],
  [/\b(need a way to|need help|how do (you|i)|is there a tool|is there an app|best way to)\b/i, 20, 'asked how to solve it'],
  [/\b(tired of|frustrated|manual(ly)?|spreadsheet|takes (me )?hours|pain point)\b/i, 14, 'described a painful manual process'],
  [/\b(budget|pay|paid|pricing|cost|worth it|urgent|asap|this week)\b/i, 10, 'mentioned budget or urgency'],
];
const PENALTY = [
  [/\b(i built|i made|we launched|check out my|my new (tool|app|product)|self[- ]promo)\b/i, -45, 'self-promotion'],
  [/\b(hiring|job opening|we are hiring|apply now|salary|full[- ]time role)\b/i, -50, 'job post'],
  [/\b(giveaway|free trial code|promo code|discount code)\b/i, -30, 'giveaway or promo'],
  [/\b(our team|we at|official account)\b/i, -20, 'possible vendor staff'],
];
const HARD_DROP = /\b(nsfw|porn|onlyfans|minor|underage|child sexual)\b/i;
function briefWords(brief) {
  const text = [brief && brief.what, brief && brief.who, brief && brief.problem].filter(Boolean).join(' ');
  return [...new Set(text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3))];
}
function buildQueries(brief) {
  const what = String((brief && brief.what) || 'a tool').trim().slice(0, 80);
  const who = String((brief && brief.who) || '').trim().slice(0, 60);
  const qs = [
    `looking for ${what}`, `anyone recommend ${what}`, `alternative to ${what}`,
    `how do you track ${what}`, `tired of manual ${what}`, `need a way to ${what}`,
    `best ${what} for ${who || 'small teams'}`, `is there a tool for ${what}`,
  ];
  return [...new Set(qs.map((q) => q.replace(/\s+/g, ' ').trim()))].slice(0, 12);
}
function scoreLead(lead, brief, nowMs) {
  const now = nowMs || Date.now();
  const text = `${lead.title || ''} ${lead.quote || ''}`;
  if (HARD_DROP.test(text)) return { score: 0, intent: 'low', reasons: ['dropped: unsafe content'], problemTag: 'dropped', hardDrop: true };
  let score = 10; const reasons = [];
  for (const [re, pts, why] of INTENT) if (re.test(text)) { score += pts; reasons.push(why); }
  for (const [re, pts, why] of PENALTY) if (re.test(text)) { score += pts; reasons.push(why); }
  if (/\?/.test(text)) { score += 8; reasons.push('asked a question'); }
  const words = briefWords(brief);
  const hits = words.filter((w) => text.toLowerCase().includes(w));
  if (hits.length) { score += Math.min(18, hits.length * 6); reasons.push(`mentions '${hits[0]}'`); }
  if (lead.postedAt) {
    const ageH = (now - Date.parse(lead.postedAt)) / 36e5;
    if (Number.isFinite(ageH) && ageH >= 0) {
      if (ageH <= 48) { score += 14; reasons.push(ageH < 1 ? 'posted under an hour ago' : `posted ${Math.round(ageH)} h ago`); }
      else if (ageH <= 24 * 30) score += Math.max(0, 14 - ((ageH - 48) / (24 * 28)) * 14);
      if (ageH > 24 * 60) { score -= 25; reasons.push('older than 60 days'); }
    }
  } else reasons.push('date unknown');
  score = Math.max(0, Math.min(100, Math.round(score)));
  const intent = score >= 65 ? 'high' : score >= 35 ? 'medium' : 'low';
  const problemTag = hits[0] || (INTENT.find(([re]) => re.test(text)) ? 'buyer-intent' : 'general');
  return { score, intent, reasons: reasons.slice(0, 5), problemTag, hardDrop: false };
}
module.exports = { buildQueries, scoreLead, briefWords };
