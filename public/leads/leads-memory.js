// Lead Desk outreach memory (slice 3).
// On-device only: raw handles, URLs and notes never leave the browser.
// Sweeps receive sha1 hashes of "source:handle" and nothing else.

export const MEMORY_STATUSES = ['contacted', 'skipped', 'blocked', 'ignored'];
export const MEMORY_KINDS = ['author', 'url', 'domain', 'phrase'];
export const DEFAULT_COOLDOWN_DAYS = 90;
export const HISTORY_LIMIT = 50;
export const UNDO_TOAST_MS = 10000;

// --- sha1 (sync, dependency-free; verified against known vectors in tests)
export function sha1Hex(input) {
  const bytes = new TextEncoder().encode(String(input));
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, bitLen >>> 0);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 4294967296));
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const tmp = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = tmp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

export function normalizeHandle(handle) {
  return String(handle || '').trim().replace(/^@+/, '').toLowerCase();
}
export function normalizeSource(source) {
  return String(source || '').trim().toLowerCase();
}
// Must match backend dedupe authorHash: sha1(source + ':' + handle)
export function authorHash(source, handle) {
  return sha1Hex(normalizeSource(source) + ':' + normalizeHandle(handle));
}
export function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref|ref_src|fbclid|gclid|mc_|igshid)/i.test(k)) u.searchParams.delete(k);
    }
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch { return String(raw || '').trim().toLowerCase(); }
}
export function urlDomain(raw) {
  try { return new URL(String(raw || '')).hostname.toLowerCase().replace(/^www\./, ''); }
  catch { return String(raw || '').trim().toLowerCase().replace(/^www\./, ''); }
}

let seq = 0;
function entryId(now) { return 'mem-' + now.toString(36) + '-' + (++seq).toString(36); }

export function makeEntry(input, now = Date.now()) {
  const kind = MEMORY_KINDS.includes(input && input.kind) ? input.kind : 'author';
  const status = MEMORY_STATUSES.includes(input && input.status) ? input.status : 'contacted';
  const entry = {
    id: (input && input.id) || entryId(now),
    kind,
    status,
    source: normalizeSource(input && input.source),
    handle: normalizeHandle(input && input.handle),
    url: input && input.url ? normalizeUrl(input.url) : '',
    domain: input && input.domain ? urlDomain(input.domain) : '',
    phrase: String((input && input.phrase) || '').trim().toLowerCase(),
    why: String((input && input.why) || '').trim(),
    cooldownDays: Number.isFinite(input && input.cooldownDays)
      ? Math.max(0, Math.floor(input.cooldownDays)) : DEFAULT_COOLDOWN_DAYS,
    createdAt: (input && input.createdAt) || new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
  if (kind === 'author' && !entry.handle) throw new Error('author memory needs a handle');
  if (kind === 'url' && !entry.url) throw new Error('url memory needs a url');
  if (kind === 'domain' && !entry.domain) throw new Error('domain memory needs a domain');
  if (kind === 'phrase' && !entry.phrase) throw new Error('phrase memory needs a phrase');
  return entry;
}

function cooldownActive(entry, now) {
  if (entry.status === 'blocked' || entry.status === 'ignored') return true;
  if (entry.status === 'skipped') return true;
  const since = Date.parse(entry.updatedAt || entry.createdAt);
  if (!Number.isFinite(since)) return true;
  return now - since < entry.cooldownDays * 86400000;
}

export function matchLead(lead, entries, now = Date.now()) {
  const source = normalizeSource(lead && lead.source);
  const handle = normalizeHandle(lead && (lead.author || lead.handle));
  const url = lead && lead.url ? normalizeUrl(lead.url) : '';
  const domain = lead && lead.url ? urlDomain(lead.url) : '';
  const text = ((lead && lead.title) || '') + ' ' + ((lead && lead.quote) || '');
  for (const entry of entries || []) {
    let hit = false;
    if (entry.kind === 'author') hit = !!handle && entry.handle === handle && (!entry.source || entry.source === source);
    else if (entry.kind === 'url') hit = !!url && entry.url === url;
    else if (entry.kind === 'domain') hit = !!domain && (domain === entry.domain || domain.endsWith('.' + entry.domain));
    else if (entry.kind === 'phrase') hit = !!entry.phrase && text.toLowerCase().includes(entry.phrase);
    if (!hit) continue;
    const when = new Date(entry.updatedAt || entry.createdAt);
    const dateLabel = Number.isFinite(when.getTime())
      ? when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'earlier';
    if (cooldownActive(entry, now)) {
      return { hidden: true, entry, badge: 'Already ' + entry.status + ' ' + dateLabel + ' — hidden',
        reason: entry.why || ('In outreach memory (' + entry.status + ')') };
    }
    return { hidden: false, entry, badge: 'Contacted ' + dateLabel + ' — cooldown over',
      reason: entry.why || 'Cooldown over' };
  }
  return { hidden: false, entry: null, badge: 'New', reason: '' };
}

export class MemoryStore {
  constructor(entries = [], opts = {}) {
    this.entries = entries.map((e) => makeEntry(e, Date.parse(e.createdAt) || Date.now()));
    this.history = [];
    this.undoStack = [];
    this.now = opts.now || (() => Date.now());
    this.onChange = opts.onChange || null;
  }
  _snapshot() { return JSON.parse(JSON.stringify(this.entries)); }
  _record(label, before) {
    this.undoStack.push({ label, before, at: new Date(this.now()).toISOString() });
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.history.unshift({ label, at: new Date(this.now()).toISOString(), count: this.entries.length });
    if (this.history.length > HISTORY_LIMIT) this.history.length = HISTORY_LIMIT;
    if (this.onChange) this.onChange(this);
  }
  add(input, label) {
    const before = this._snapshot();
    const entry = makeEntry(input, this.now());
    const existing = this.entries.findIndex((e) => e.kind === entry.kind && e.source === entry.source &&
      e.handle === entry.handle && e.url === entry.url && e.domain === entry.domain && e.phrase === entry.phrase);
    if (existing >= 0) { entry.id = this.entries[existing].id; entry.createdAt = this.entries[existing].createdAt; this.entries[existing] = entry; }
    else this.entries.push(entry);
    this._record(label || ('Marked ' + entry.status + ': ' + (entry.handle || entry.url || entry.domain || entry.phrase)), before);
    return entry;
  }
  markLead(lead, status, why) {
    return this.add({ kind: 'author', status, source: lead && lead.source,
      handle: lead && (lead.author || lead.handle), why: why || '' });
  }
  edit(id, patch) {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) throw new Error('memory entry not found');
    const before = this._snapshot();
    this.entries[i] = makeEntry({ ...this.entries[i], ...patch, id }, this.now());
    this._record('Edited memory entry', before);
    return this.entries[i];
  }
  remove(id) {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return false;
    const before = this._snapshot();
    this.entries.splice(i, 1);
    this._record('Deleted memory entry', before);
    return true;
  }
  bulkAdd(inputs) {
    const before = this._snapshot();
    const made = (inputs || []).map((input) => makeEntry(input, this.now()));
    for (const entry of made) {
      const i = this.entries.findIndex((e) => e.kind === entry.kind && e.source === entry.source &&
        e.handle === entry.handle && e.url === entry.url && e.domain === entry.domain && e.phrase === entry.phrase);
      if (i >= 0) { entry.id = this.entries[i].id; this.entries[i] = entry; } else this.entries.push(entry);
    }
    this._record('Bulk import (' + made.length + ')', before);
    return made;
  }
  undo() {
    const last = this.undoStack.pop();
    if (!last) return null;
    this.entries = last.before;
    this.history.unshift({ label: 'Undo: ' + last.label, at: new Date(this.now()).toISOString(), count: this.entries.length });
    if (this.history.length > HISTORY_LIMIT) this.history.length = HISTORY_LIMIT;
    if (this.onChange) this.onChange(this);
    return last.label;
  }
  search(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [...this.entries];
    return this.entries.filter((e) => [e.kind, e.status, e.source, e.handle, e.url, e.domain, e.phrase, e.why]
      .join(' ').toLowerCase().includes(q));
  }
  // Only hashes leave the device. Contacted authors inside cooldown,
  // plus skipped/blocked authors, are suppressed server-side.
  suppressHashes(now = this.now()) {
    return this.entries
      .filter((e) => e.kind === 'author' && e.handle && cooldownActive(e, now))
      .map((e) => authorHash(e.source, e.handle));
  }
  sweepPayload(now = this.now()) {
    return { suppressHashes: this.suppressHashes(now) };
  }
  exportJson() {
    return JSON.stringify({ app: 'shaddai-lead-desk-memory', version: 1,
      exportedAt: new Date(this.now()).toISOString(), entries: this.entries }, null, 2);
  }
  importJson(text) {
    const data = JSON.parse(String(text || ''));
    const list = Array.isArray(data) ? data : data.entries;
    if (!Array.isArray(list)) throw new Error('memory file has no entries list');
    return this.bulkAdd(list);
  }
}

// IndexedDB persistence in the same database/stores as slice 1 leads-db.js.
export function persistMemory(store, indexedDBImpl = globalThis.indexedDB) {
  if (!indexedDBImpl) return Promise.resolve(false);
  return new Promise((resolve) => {
    const request = indexedDBImpl.open('shaddai-lead-desk', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['leads', 'memory', 'drafts', 'runs', 'settings']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onerror = () => resolve(false);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('memory', 'readwrite');
      const os = tx.objectStore('memory');
      os.clear();
      for (const entry of store.entries) os.put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    };
  });
}
export function loadMemory(indexedDBImpl = globalThis.indexedDB) {
  if (!indexedDBImpl) return Promise.resolve([]);
  return new Promise((resolve) => {
    const request = indexedDBImpl.open('shaddai-lead-desk', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['leads', 'memory', 'drafts', 'runs', 'settings']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    request.onerror = () => resolve([]);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('memory')) return resolve([]);
      const get = db.transaction('memory').objectStore('memory').getAll();
      get.onsuccess = () => resolve(get.result || []);
      get.onerror = () => resolve([]);
    };
  });
}

// 10-second Undo toast. Returns a dismiss function.
export function showUndoToast(doc, label, onUndo, ms = UNDO_TOAST_MS) {
  const bar = doc.createElement('div');
  bar.className = 'leads-undo-toast';
  bar.setAttribute('role', 'status');
  const text = doc.createElement('span');
  text.textContent = label;
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Undo';
  bar.append(text, button);
  doc.body.appendChild(bar);
  const timer = setTimeout(() => bar.remove(), ms);
  button.addEventListener('click', () => { clearTimeout(timer); bar.remove(); onUndo(); });
  return () => { clearTimeout(timer); bar.remove(); };
}

export function bindUndoKeys(target, store, onUndo) {
  const handler = (event) => {
    if ((event.metaKey || event.ctrlKey) && String(event.key).toLowerCase() === 'z') {
      event.preventDefault();
      const label = store.undo();
      if (label && onUndo) onUndo(label);
    }
  };
  target.addEventListener('keydown', handler);
  return () => target.removeEventListener('keydown', handler);
}

// Searchable memory viewer: list, why, edit why/cooldown, delete,
// import/export JSON, and the last-50 history panel.
export function renderMemoryViewer(container, store, opts = {}) {
  const doc = container.ownerDocument;
  container.textContent = '';
  const heading = doc.createElement('h2');
  heading.textContent = 'Outreach memory';
  const note = doc.createElement('p');
  note.textContent = 'Stored on this device only. Sweeps send hashed ids, never raw handles.';
  const search = doc.createElement('input');
  search.type = 'search';
  search.placeholder = 'Search memory';
  search.setAttribute('aria-label', 'Search memory');
  const list = doc.createElement('ul');
  list.className = 'leads-memory-list';
  const historyBox = doc.createElement('div');
  historyBox.className = 'leads-memory-history';
  const actions = doc.createElement('div');
  const exportBtn = doc.createElement('button');
  exportBtn.type = 'button'; exportBtn.textContent = 'Export JSON';
  const importBtn = doc.createElement('button');
  importBtn.type = 'button'; importBtn.textContent = 'Import JSON';
  const file = doc.createElement('input');
  file.type = 'file'; file.accept = 'application/json'; file.hidden = true;
  actions.append(exportBtn, importBtn, file);
  container.append(heading, note, search, actions, list, historyBox);

  function refresh() {
    list.textContent = '';
    const rows = store.search(search.value);
    if (!rows.length) {
      const li = doc.createElement('li');
      li.textContent = 'No memory entries yet.';
      list.appendChild(li);
    }
    for (const entry of rows) {
      const li = doc.createElement('li');
      const main = doc.createElement('span');
      main.textContent = entry.status + ' · ' + (entry.handle || entry.url || entry.domain || entry.phrase) +
        (entry.source ? ' · ' + entry.source : '') + (entry.why ? ' — ' + entry.why : '') +
        ' · cooldown ' + entry.cooldownDays + 'd';
      const edit = doc.createElement('button');
      edit.type = 'button'; edit.textContent = 'Edit why';
      edit.addEventListener('click', () => {
        const why = opts.prompt ? opts.prompt('Why is this in memory?', entry.why) : entry.why;
        if (why !== null && why !== undefined) { store.edit(entry.id, { why }); refresh(); }
      });
      const del = doc.createElement('button');
      del.type = 'button'; del.textContent = 'Delete';
      del.addEventListener('click', () => { store.remove(entry.id); refresh(); });
      li.append(main, edit, del);
      list.appendChild(li);
    }
    historyBox.textContent = '';
    const h = doc.createElement('h3');
    h.textContent = 'History';
    historyBox.appendChild(h);
    const ul = doc.createElement('ul');
    for (const item of store.history.slice(0, HISTORY_LIMIT)) {
      const li = doc.createElement('li');
      li.textContent = item.at + ' · ' + item.label;
      ul.appendChild(li);
    }
    historyBox.appendChild(ul);
  }
  search.addEventListener('input', refresh);
  exportBtn.addEventListener('click', () => {
    if (opts.onExport) return opts.onExport(store.exportJson());
    const blob = new Blob([store.exportJson()], { type: 'application/json' });
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lead-desk-memory.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  importBtn.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    store.importJson(await chosen.text());
    refresh();
  });
  refresh();
  return { refresh };
}
