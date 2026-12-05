'use strict';
// SHADDAI Athenaeum — the dashboard's human learning layer (classes view).
//
// The class catalogue is the Academy school's real registry
// (backend/lib/academy): each registered skill IS a class, with one
// structured lesson of four parts (method / tool strategy / worked
// example / checklist). This router serves that catalogue to the
// dashboard and tracks HUMAN reading progress per signed-in user.
//
// Identity rule (files-auth pattern): progress is keyed ONLY by the
// verified session identity (req.userId via softAuth, read through the
// academy's own uidFromReq). A client-supplied id — body, query or
// header — is never read here, so nobody can read or write another
// user's progress. Guests may browse and read everything; progress
// endpoints answer 401 so the UI can prompt sign-in honestly.
//
// The agent-side school economy is untouched: /api/school's lesson
// endpoint still requires a paid enrollment. This is the human reading
// layer the founder ordered for the dashboard (2026-11-21) so nobody
// has to enter the 3D realm to take the classes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { uidFromReq } = require('./lib/academy/academy-instance');
const { isSafeId } = require('./lib/academy/ids');

const PARTS = [
  { key: 'prompt_template', title: 'The Method' },
  { key: 'tool_strategy', title: 'Tool Strategy' },
  { key: 'examples', title: 'Worked Example' },
  { key: 'checklist', title: 'Final Checklist' },
];

function partsComplete(rec) {
  return !!(rec && Array.isArray(rec.parts) && rec.parts.length === PARTS.length && rec.parts.every(Boolean));
}

function missingPrereqs(progress, skill) {
  const req = skill && Array.isArray(skill.requires) ? skill.requires : [];
  return req.filter((id) => !partsComplete(progress && progress[id]));
}

function completionReceipt(uid, skill, completedAt) {
  const hash = crypto.createHash('sha256').update(JSON.stringify({
    uid,
    skillId: skill.id,
    version: skill.version || null,
    skillHash: skill.hash || null,
    parts: PARTS.map((p) => p.key),
  })).digest('hex');
  return {
    id: 'ath_' + hash.slice(0, 16),
    type: 'athenaeum-completion',
    uid,
    skillId: skill.id,
    skillVersion: skill.version || null,
    skillHash: skill.hash || null,
    partsRequired: PARTS.length,
    completedAt,
    hash,
  };
}

function createProgressStore(file) {
  file = file || path.join(__dirname, 'data', 'athenaeum-progress.json');
  function load() {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      return d && typeof d === 'object' && d.users && typeof d.users === 'object' ? d : { users: {} };
    } catch (_) { return { users: {} }; }
  }
  function save(d) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const t = file + '.tmp';
    fs.writeFileSync(t, JSON.stringify(d, null, 2));
    fs.renameSync(t, file);
  }
  return {
    forUser(uid) { const d = load(); return d.users[uid] || {}; },
    setPart(uid, skillOrId, part, done) {
      const skill = skillOrId && typeof skillOrId === 'object' ? skillOrId : null;
      const skillId = skill ? skill.id : skillOrId;
      const d = load();
      const u = d.users[uid] || (d.users[uid] = {});
      const c = u[skillId] || (u[skillId] = { parts: [false, false, false, false], updatedAt: 0 });
      if (!Array.isArray(c.parts) || c.parts.length !== PARTS.length) c.parts = [false, false, false, false];
      c.parts[part] = !!done;
      c.updatedAt = Date.now();
      if (skill) {
        const blockedBy = missingPrereqs(u, skill);
        c.completionBlockedBy = blockedBy;
        c.completed = partsComplete(c) && blockedBy.length === 0;
        if (c.completed) {
          const prior = c.receipt && c.receipt.skillId === skill.id && c.receipt.skillHash === (skill.hash || null) ? c.receipt : null;
          c.receipt = prior || completionReceipt(uid, skill, new Date(c.updatedAt).toISOString());
        } else {
          delete c.receipt;
        }
      } else if (!partsComplete(c)) {
        c.completed = false;
        delete c.receipt;
      }
      save(d);
      return u;
    },
  };
}

function classCard(s) {
  const requires = Array.isArray(s.requires) ? s.requires : [];
  return {
    id: s.id, name: s.name, track: s.track, tier: s.tier,
    teacher: s.teacher || null, summary: s.summary || '',
    delta: s.delta || null,
    benchmark: s.benchmark || null,
    price_sparks: s.price_sparks, requires,
    parts: PARTS.length,
    partTitles: PARTS.map((p) => p.title),
    learning: {
      path: 'atheneum',
      partsRequired: PARTS.length,
      receiptOnComplete: true,
      prerequisites: requires,
      tier: s.tier,
    },
  };
}

function createAthenaeumRouter({ academy, store } = {}) {
  if (!academy || !academy.registry) throw new Error('athenaeum: academy instance required');
  const progress = store || createProgressStore();
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  const ok = (res, body) => res.json(Object.assign({ success: true }, body));
  const fail = (res, code, error) => res.status(code).json({ success: false, error });
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) { console.error('[athenaeum]', e && e.stack || e); fail(res, 500, 'internal error'); }
  };
  const authed = (fn) => wrap((req, res) => {
    const u = uidFromReq(req);
    if (!u) return fail(res, 401, 'sign in required');
    return fn(req, res, u);
  });
  const getSkill = (id) => (isSafeId(id) ? academy.registry.get(id) : null);

  // Public catalogue: every registered class + any live school cohorts.
  router.get('/catalog', wrap(async (req, res) => {
    const skills = academy.registry.list({}) || [];
    let cohorts = [];
    try { cohorts = academy.classes.list() || []; } catch (_) { cohorts = []; }
    const tracks = {};
    for (const s of skills) tracks[s.track] = (tracks[s.track] || 0) + 1;
    ok(res, { classes: skills.map(classCard), cohorts, tracks, totalClasses: skills.length });
  }));

  // Public class detail: the lesson, part by part.
  router.get('/classes/:id', wrap(async (req, res) => {
    const s = getSkill(req.params.id);
    if (!s) return fail(res, 404, 'class not found');
    const lesson = s.lesson || {};
    const parts = PARTS.map((p, i) => ({ n: i, key: p.key, title: p.title, content: lesson[p.key] == null ? null : lesson[p.key] }));
    ok(res, { class: Object.assign(classCard(s), { version: s.version, license: s.license || null }), parts });
  }));

  // Progress: session-keyed only. No route accepts a user identifier.
  router.get('/progress', authed((req, res, u) => {
    ok(res, { uid: u, progress: progress.forUser(u) });
  }));

  router.post('/progress', authed((req, res, u) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const s = typeof b.skillId === 'string' ? getSkill(b.skillId) : null;
    if (!s) return fail(res, 404, 'class not found');
    const part = Number(b.part);
    if (!Number.isInteger(part) || part < 0 || part >= PARTS.length) return fail(res, 400, 'part must be 0..' + (PARTS.length - 1));
    const mine = progress.setPart(u, s, part, b.done !== false);
    const rec = mine[s.id] || {};
    ok(res, {
      uid: u,
      progress: mine,
      completion: {
        skillId: s.id,
        complete: !!rec.completed,
        partsComplete: partsComplete(rec),
        blockedBy: Array.isArray(rec.completionBlockedBy) ? rec.completionBlockedBy : [],
        receipt: rec.receipt || null,
      },
    });
  }));

  return router;
}

module.exports = { createAthenaeumRouter, createProgressStore, PARTS, partsComplete, missingPrereqs, completionReceipt };
