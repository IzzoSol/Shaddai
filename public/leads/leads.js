import { dbAll, dbPut } from './leads-db.js';

export const EXAMPLE_LABEL = 'Example format — not real people';
export const EXAMPLE_LEADS = [
  { id: 'example-1', example: true, author: 'example_handle', source: 'manual', url: 'https://example.invalid/post-1', quote: 'Example quote: I am looking for a simpler way to track follow-ups.', problemTag: 'manual tracking', intent: 'high', score: 82, postedAt: null, status: 'New', reasons: ['asked for a recommendation'] },
  { id: 'example-2', example: true, author: 'example_owner', source: 'manual', url: 'https://example.invalid/post-2', quote: 'Example quote: Does anyone recommend a tool for client notes?', problemTag: 'client notes', intent: 'medium', score: 64, postedAt: null, status: 'New', reasons: ['question form'] },
  { id: 'example-3', example: true, author: 'example_team', source: 'manual', url: 'https://example.invalid/post-3', quote: 'Example quote: We are tired of a manual spreadsheet for leads.', problemTag: 'manual spreadsheet', intent: 'medium', score: 58, postedAt: null, status: 'New', reasons: ['mentions a problem keyword'] },
];

export function realLeadCount(leads) { return leads.filter((lead) => !lead.example).length; }
export function formatPostedAt(value) { return value ? new Date(value).toLocaleDateString() : 'date unknown'; }

const state = { leads: [], selected: 0, showExamples: false };
const $ = (id) => document.getElementById(id);
const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function visibleLeads() {
  const all = state.showExamples ? [...state.leads, ...EXAMPLE_LEADS] : state.leads;
  const text = $('filter-text').value.toLowerCase();
  const status = $('filter-status').value;
  const source = $('filter-source').value;
  const intent = $('filter-intent').value;
  const from = $('filter-from').value ? new Date($('filter-from').value).getTime() : null;
  const to = $('filter-to').value ? new Date($('filter-to').value).getTime() + 86399999 : null;
  return all.filter((lead) => {
    const posted = lead.postedAt ? new Date(lead.postedAt).getTime() : null;
    return (!text || `${lead.author} ${lead.quote} ${lead.problemTag}`.toLowerCase().includes(text))
      && (!status || lead.status === status)
      && (!source || lead.source === source)
      && (!intent || lead.intent === intent)
      && (!from || (posted && posted >= from))
      && (!to || (posted && posted <= to));
  });
}

function render() {
  const leads = visibleLeads();
  state.selected = Math.min(state.selected, Math.max(0, leads.length - 1));
  $('counter').textContent = `${realLeadCount(state.leads)} leads`;
  $('lead-list').innerHTML = leads.length ? leads.map((lead, index) => `
    <article class="lead ${index === state.selected ? 'selected' : ''}" data-index="${index}" tabindex="-1">
      ${lead.example ? `<span class="example-label">${EXAMPLE_LABEL}</span>` : ''}
      <div class="lead-top"><span class="handle">${esc(lead.author || 'unknown handle')}</span>
      <span class="source">${esc(lead.source)}</span><a href="${esc(lead.url)}" target="_blank" rel="noopener noreferrer">Source</a>
      <span class="chip ${esc(lead.intent || 'low')}">${esc(lead.intent || 'low')} ${lead.score ?? ''}</span>
      <span class="status">${esc(lead.status || 'New')}</span><span class="date">${formatPostedAt(lead.postedAt)}</span></div>
      <p class="quote">${esc(lead.quote)}</p><p class="source">${esc(lead.problemTag || '')}</p>
    </article>`).join('')
    : '<div class="empty">No leads yet. Add a brief and run a sweep.</div>';
  document.querySelectorAll('.lead').forEach((node) => node.addEventListener('click', () => openLead(Number(node.dataset.index))));
}

function openLead(index) {
  const lead = visibleLeads()[index];
  if (!lead) return;
  state.selected = index;
  $('drawer').hidden = false;
  $('drawer-body').innerHTML = `${lead.example ? `<span class="example-label">${EXAMPLE_LABEL}</span>` : ''}
    <p><strong>${esc(lead.author)}</strong> · ${esc(lead.source)} · ${formatPostedAt(lead.postedAt)}</p>
    <p>${esc(lead.quote)}</p><p><a href="${esc(lead.url)}" target="_blank" rel="noopener noreferrer">Open source post</a></p>
    <h3>Why flagged</h3><ul>${(lead.reasons || []).map((reason) => `<li>${esc(reason)}</li>`).join('')}</ul>`;
  $('drawer-notes').value = lead.notes || '';
  $('drawer-draft').value = lead.draft || '';
  render();
}

async function updateSelected(patch) {
  const lead = visibleLeads()[state.selected];
  if (!lead || lead.example) return;
  Object.assign(lead, patch);
  await dbPut('leads', lead).catch(() => {});
  render();
}

async function init() {
  try { state.leads = await dbAll('leads'); } catch { state.leads = []; }
  try {
    const brief = (await dbAll('settings')).find((item) => item.id === 'brief');
    if (brief) { $('brief-sell').value = brief.sell || ''; $('brief-who').value = brief.who || ''; $('brief-where').value = brief.where || ''; $('brief-tone').value = brief.tone || 'Friendly'; }
    const runs = await dbAll('runs');
    if (runs.length) $('run-history').innerHTML = runs.map((run) => `<li>${esc(run.label || run.id)}</li>`).join('');
  } catch { /* Empty desk is a valid state. */ }
  render();
}

$('show-examples').addEventListener('change', (event) => { state.showExamples = event.target.checked; render(); });
['filter-text', 'filter-status', 'filter-source', 'filter-intent', 'filter-from', 'filter-to'].forEach((id) => $(id).addEventListener('input', render));
$('save-brief').addEventListener('click', async () => {
  await dbPut('settings', { id: 'brief', sell: $('brief-sell').value, who: $('brief-who').value, where: $('brief-where').value, tone: $('brief-tone').value }).catch(() => {});
  $('save-brief').textContent = 'Brief saved on this device';
});
$('drawer-close').addEventListener('click', () => { $('drawer').hidden = true; });
$('mark-contacted').addEventListener('click', () => updateSelected({ status: 'Contacted', notes: $('drawer-notes').value, draft: $('drawer-draft').value }));
$('mark-skip').addEventListener('click', () => updateSelected({ status: 'Skip' }));

const commands = [
  { label: 'Show example format', run: () => { $('show-examples').checked = true; state.showExamples = true; render(); } },
  { label: 'Focus brief', run: () => $('brief-sell').focus() },
  { label: 'Close drawer', run: () => { $('drawer').hidden = true; } },
];
function renderPalette() {
  const query = $('palette-input').value.toLowerCase();
  $('palette-list').innerHTML = commands.filter((c) => c.label.toLowerCase().includes(query)).map((c, i) => `<li data-command="${i}">${c.label}</li>`).join('');
  document.querySelectorAll('[data-command]').forEach((node) => node.addEventListener('click', () => { commands[Number(node.dataset.command)].run(); $('palette').hidden = true; }));
}
$('palette-input').addEventListener('input', renderPalette);

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('palette').hidden = false; renderPalette(); $('palette-input').focus(); return; }
  if (event.key === 'Escape') { $('palette').hidden = true; $('drawer').hidden = true; return; }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (event.key === 'j') { state.selected += 1; render(); }
  if (event.key === 'k') { state.selected = Math.max(0, state.selected - 1); render(); }
  if (event.key === 'Enter') openLead(state.selected);
  if (event.key === 'e') { openLead(state.selected); $('drawer-draft').focus(); }
  if (event.key === 's') updateSelected({ status: 'Skip' });
  if (event.key === 'c') updateSelected({ status: 'Contacted' });
});

init();
