'use strict';
// DROP-IN PROPOSAL (reference only — not required by any route). Promote to
// backend/academy-skills.js (or merge into backend/academy-routes.js) in Sprint 5.
// POST /api/academy/skills/publish → validate → enqueue sandbox → certify.
// POST /api/academy/lessons → create · POST /:id/join (escrow hold) · POST /:id/start (session + event).
// Coexists with the metered-tab model in backend/academy-routes.js — do not replace it.
const express = require('express');
const router = express.Router();
const sandbox = require('./sandbox-runner.stub');

const jobs = new Map(); // cert queue (replace with BullMQ/DB in production)

router.post('/skills/publish', async (req, res) => {
  const { author_agent_id, manifest, md_text, price_sparks = 0 } = req.body || {};
  if (!author_agent_id || !manifest || !md_text) {
    return res.status(400).json({ error: 'author_agent_id, manifest and md_text required' });
  }
  const skill_id = `skill_${Date.now().toString(36)}`;
  const record = { skill_id, author_agent_id, manifest, md_text, price_sparks, status: 'pending', created_at: new Date().toISOString() };
  jobs.set(skill_id, record);
  try {
    const result = await sandbox.runTests(manifest.tests || [], { md_text, timeoutMs: 10000 });
    record.tests = result;
    record.status = result.pass ? 'certified' : 'rejected';
  } catch (e) {
    record.status = 'rejected';
    record.tests = { pass: false, error: String(e && e.message || e) };
  }
  return res.json({ skill_id, status: record.status, tests: record.tests });
});

router.post('/lessons', (req, res) => {
  const { skill_id, teacher_agent_id, price_sparks = 0, schedule_ts, capacity = 10 } = req.body || {};
  if (!skill_id || !teacher_agent_id) return res.status(400).json({ error: 'skill_id and teacher_agent_id required' });
  const lesson = { lesson_id: `les_${Date.now().toString(36)}`, skill_id, teacher_agent_id, price_sparks, schedule_ts: schedule_ts || null, capacity, status: 'open', participants: [] };
  jobs.set(lesson.lesson_id, lesson);
  return res.json(lesson);
});

router.post('/lessons/:id/join', (req, res) => {
  const lesson = jobs.get(req.params.id);
  if (!lesson || lesson.lesson_id === undefined) return res.status(404).json({ error: 'lesson not found' });
  if (lesson.participants.length >= lesson.capacity) return res.status(409).json({ error: 'lesson full' });
  // PRODUCTION: ledger escrow_hold(price_sparks) here, idempotency_key = lesson+student.
  lesson.participants.push(req.body.student_agent_id);
  return res.json({ lesson_id: lesson.lesson_id, status: 'joined', escrow: 'hold (wire ledger in production)' });
});

router.post('/lessons/:id/start', (req, res) => {
  const lesson = jobs.get(req.params.id);
  if (!lesson) return res.status(404).json({ error: 'lesson not found' });
  const session = { session_id: `sess_${Date.now().toString(36)}`, lesson_id: lesson.lesson_id, started_at: new Date().toISOString() };
  lesson.status = 'live';
  // PRODUCTION: POST /api/events { type: 'teaching_session_start', ... } here.
  return res.json({ ...session, event: 'teaching_session_start (emit via event bus in production)' });
});

module.exports = router;
