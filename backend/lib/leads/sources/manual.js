'use strict';
const { assertPublicUrl } = require('../dedupe');
const { clipQuote, cleanText } = require('../score');

function fromManual(input) {
  const i = input || {};
  const url = assertPublicUrl(i.url).toString();
  const quote = clipQuote(i.quote || '');
  if (!quote) throw new Error('quote required');
  return {
    id: 'manual-' + Date.now().toString(36), source: 'manual', url,
    author: cleanText(i.author || '').slice(0, 80), title: cleanText(i.title || ''),
    quote, postedAt: i.postedAt || null, raw: {},
  };
}
async function search(opts) {
  const o = opts || {};
  return (o.manualLeads || []).map(fromManual);
}
module.exports = { name: 'manual', search, fromManual };
