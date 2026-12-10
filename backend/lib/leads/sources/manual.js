'use strict';
const { lead, assertPublicHttpsUrl } = require('./http');
async function search({ manual }) {
  const out = [];
  for (const m of manual || []) {
    try { assertPublicHttpsUrl(m.url); } catch { continue; }
    const item = lead('manual', { id: m.url, url: m.url, author: m.author || 'manual', title: m.title || '', quote: m.quote, postedAt: m.postedAt || null });
    if (item) out.push(item);
  }
  return out;
}
module.exports = { name: 'manual', enabled: () => true, search };
