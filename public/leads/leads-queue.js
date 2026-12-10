// Lead Desk slice 4 — draft-only queue UI helpers. No auto-send anywhere:
// Approve/Deny are human taps, Copy needs Approved, X export is a compose
// link the human opens and sends themselves.
export function xReplyDraft(lead, text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  const m = String((lead && lead.url) || '').match(/(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/i);
  return { text: clean, charCount: clean.length,
    intentUrl: m ? `https://x.com/intent/post?text=${encodeURIComponent(clean)}&in_reply_to=${m[1]}` : null };
}
export function canCopy(draft) { return !!draft && draft.state === 'Approved'; }
export function renderQueue(el, drafts, handlers = {}) {
  el.innerHTML = '';
  for (const d of drafts) {
    const card = document.createElement('article');
    card.className = 'lead-draft-card';
    const ta = document.createElement('textarea');
    ta.value = d.text; ta.maxLength = 1000; ta.setAttribute('aria-label', 'Draft text');
    const meta = document.createElement('p');
    meta.textContent = `${d.kind} · template draft · ${d.state} · ${d.text.length} chars`;
    const approve = document.createElement('button'); approve.textContent = 'Approve';
    const deny = document.createElement('button'); deny.textContent = 'Deny';
    const copy = document.createElement('button'); copy.textContent = 'Copy text';
    copy.disabled = !canCopy(d);
    approve.onclick = () => handlers.onApprove && handlers.onApprove(d, ta.value);
    deny.onclick = () => handlers.onDeny && handlers.onDeny(d);
    copy.onclick = () => handlers.onCopy && handlers.onCopy(d, ta.value);
    card.append(meta, ta, approve, deny, copy);
    el.appendChild(card);
  }
  if (!drafts.length) el.textContent = 'No drafts yet. Drafts are never sent automatically.';
}
export function bindQueueKeys(onApprove, onDeny) {
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') onApprove && onApprove();
    if (e.key === 'Escape') onDeny && onDeny();
  });
}
