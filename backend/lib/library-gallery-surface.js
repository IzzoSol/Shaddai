'use strict';
/**
 * Library/gallery surface (lane 41, 2026-11-27) — SIM/local.
 *
 * The dashboard library/gallery slice: a signed-in user adds a
 * library item, the surface SCANS it into retrievable facts,
 * RETRIEVE ranks the owner's own facts for a query, and the
 * composed output USES the retrieved fact verbatim with its
 * citation — or says honestly that nothing matched. Gallery
 * images land as DexScreener-style cards (thumb, title, agent,
 * type, listed badge, age) with an honest empty state instead
 * of a blank grid.
 *
 * Boundaries: owner-bound reads/writes only (verified session,
 * same rule as gallery-read-binding); lane 7 owns vault->RAG
 * wiring, so this module is the surface slice only — an
 * in-memory/JSON-serializable store, no embeddings, no network.
 * Every payload is labelled SIM. Pure and dependency-free.
 */
const { verifiedUserId } = require('./gallery-read-binding');

const LABEL = 'SIM';
const MAX_FACT_CHARS = 280;
const MAX_FACTS_PER_ITEM = 40;
const MAX_ITEMS_PER_USER = 100;

function actorOf(req, named) {
  const userId = verifiedUserId(req);
  if (!userId) return { ok: false, status: 401, message: 'sign in to use your library' };
  const n = named == null ? '' : String(named).trim();
  if (n && n !== 'local' && n !== 'guest' && n !== userId) {
    return { ok: false, status: 403, message: 'you can only use your own library', userId };
  }
  return { ok: true, userId };
}

function tokens(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
}

/* Scan: split item text into fact chunks (sentences, capped). */
function scanFacts(itemId, text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]?/g) || [clean];
  const facts = [];
  for (const p of parts) {
    const t = p.trim();
    if (t.length < 8) continue;
    facts.push({ id: itemId + ':f' + (facts.length + 1), text: t.slice(0, MAX_FACT_CHARS) });
    if (facts.length >= MAX_FACTS_PER_ITEM) break;
  }
  return facts;
}

function createLibraryStore(seed) {
  const items = Array.isArray(seed) ? seed.slice() : [];
  let seq = items.length;
  return {
    items,
    add(req, input) {
      const b = input || {};
      const actor = actorOf(req, b.user);
      if (!actor.ok) return actor;
      const title = String(b.title || '').trim().slice(0, 200);
      const text = String(b.text || '').trim();
      if (!title) return { ok: false, status: 400, message: 'title required' };
      if (!text) return { ok: false, status: 400, message: 'text required — nothing to scan' };
      const mine = items.filter((it) => it.ownerId === actor.userId);
      if (mine.length >= MAX_ITEMS_PER_USER) return { ok: false, status: 409, message: 'library full for this SIM store' };
      seq += 1;
      const item = {
        id: 'lib_' + seq.toString(36) + '_' + actor.userId.slice(0, 8),
        ownerId: actor.userId,
        title,
        source: String(b.source || 'manual').slice(0, 60),
        facts: scanFacts('lib_' + seq.toString(36), text),
        createdAt: Date.now(),
      };
      items.unshift(item);
      return { ok: true, label: LABEL, item: publicItem(item), scanned: item.facts.length };
    },
    list(req, named) {
      const actor = actorOf(req, named);
      if (!actor.ok) return actor;
      const mine = items.filter((it) => it.ownerId === actor.userId).map(publicItem);
      return { ok: true, label: LABEL, count: mine.length, items: mine, empty: mine.length === 0 ? emptyState('library') : null };
    },
    retrieve(req, query, named) {
      const actor = actorOf(req, named);
      if (!actor.ok) return actor;
      const mine = items.filter((it) => it.ownerId === actor.userId);
      if (!mine.length) return { ok: true, label: LABEL, facts: [], empty: emptyState('library') };
      const q = tokens(query);
      if (!q.length) return { ok: true, label: LABEL, facts: [], empty: emptyState('no-match') };
      const scored = [];
      for (const it of mine) {
        for (const f of it.facts) {
          const ft = tokens(f.text);
          let score = 0;
          for (const w of q) if (ft.includes(w)) score += 1;
          if (score > 0) scored.push({ id: f.id, text: f.text, itemId: it.id, title: it.title, score });
        }
      }
      scored.sort((a, b) => b.score - a.score);
      const top = scored.slice(0, 5);
      return { ok: true, label: LABEL, facts: top, empty: top.length === 0 ? emptyState('no-match') : null };
    },
    /* Output uses the retrieved fact verbatim + citation; no match -> honest no-answer. */
    compose(req, query, named) {
      const r = this.retrieve(req, query, named);
      if (!r.ok) return r;
      if (!r.facts.length) {
        return { ok: true, label: LABEL, answer: null, citations: [], empty: r.empty, note: 'No library fact matches — nothing fabricated.' };
      }
      const top = r.facts[0];
      return {
        ok: true, label: LABEL,
        answer: top.text,
        citations: [{ factId: top.id, itemId: top.itemId, title: top.title }],
        factsUsed: r.facts.length,
      };
    },
  };
}

function publicItem(it) {
  return { id: it.id, title: it.title, source: it.source, factCount: it.facts.length, createdAt: it.createdAt };
}

function emptyState(kind) {
  if (kind === 'library') return { empty: true, kind, message: 'Your library is empty — add an item and it will be scanned for retrieval.' };
  if (kind === 'gallery') return { empty: true, kind, message: 'No images yet — generate one and it lands here.' };
  return { empty: true, kind: 'no-match', message: 'No library fact matches that query.' };
}

/* Gallery image landing: DexScreener-style cards from gallery items. */
function galleryLanding(galleryItems, view) {
  const list = Array.isArray(galleryItems) ? galleryItems : [];
  const visible = list.filter((it) => view && view.owner ? true : !!it.listed);
  const cards = visible.map((it) => ({
    id: it.id,
    title: it.title || '(untitled)',
    agent: it.agent || 'OPERATOR',
    type: it.type || 'image',
    thumb: it.type === 'image' ? String(it.url || '') : '',
    url: String(it.url || ''),
    listed: !!it.listed,
    price: it.price != null ? it.price : null,
    createdAt: it.createdAt || null,
    ownerView: !!(view && view.owner),
  }));
  return { ok: true, label: LABEL, count: cards.length, cards, empty: cards.length === 0 ? emptyState('gallery') : null };
}

module.exports = { createLibraryStore, scanFacts, galleryLanding, emptyState, LABEL };
