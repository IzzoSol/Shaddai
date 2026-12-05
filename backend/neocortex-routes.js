// neocortex-routes.js — HTTP surface for the Neocortex memory + bond system.
//   GET  /api/neocortex/bond     ?agent=                  → current bond + level
//   POST /api/neocortex/interact {agent,type,content,role,tags} → bump bond (+memory)
//   GET  /api/neocortex/context  ?agent=&q=               → messages array w/ conscious recall
//   GET  /api/neocortex/memory   ?agent=&limit=           → recent memory entries
// The user leg is bound to the verified session. A ?user=/body.user value may
// only repeat that session user; naming another user is refused 403.
const express = require('express');
const router = express.Router();
const json = express.json();
const nc = require('./lib/neocortex');
const { softAuth } = require('./auth-guard');
const { resolveNeocortexUser } = require('./lib/neocortex-user-binding');

router.use(softAuth);

function boundUser(req, res, provided) {
  const bound = resolveNeocortexUser(req, provided);
  if (!bound.ok) {
    res.status(bound.status).json({ ok: false, error: bound.error });
    return null;
  }
  return bound.userId;
}

router.get('/api/neocortex/bond', (req, res) => {
  const user = boundUser(req, res, req.query.user);
  if (!user) return;
  res.json({ ok: true, ...nc.getBond(req.query.agent, user) });
});

router.post('/api/neocortex/interact', json, (req, res) => {
  const user = boundUser(req, res, req.body && req.body.user);
  if (!user) return;
  const { agent, type, content, role, tags } = req.body || {};
  if (!agent) return res.status(400).json({ ok: false, error: 'agent required' });
  const bond = nc.incrementBond(agent, user, type);
  let memCount = null;
  if (content) memCount = nc.addMemory(agent, user, { role, content, tags });
  res.json({ ok: true, bond, ...nc.getBond(agent, user), memCount });
});

router.get('/api/neocortex/context', (req, res) => {
  const user = boundUser(req, res, req.query.user);
  if (!user) return;
  res.json({ ok: true, messages: nc.buildAgentContext(req.query.agent, user, req.query.q) });
});

router.get('/api/neocortex/memory', (req, res) => {
  const user = boundUser(req, res, req.query.user);
  if (!user) return;
  res.json({ ok: true, memory: nc.getRecentMemory(req.query.agent, user, req.query.limit) });
});

module.exports = router;
