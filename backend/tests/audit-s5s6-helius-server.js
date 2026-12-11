// Fixture server for audit-s5s6-helius.test.js — NOT a test file.
// Mounts the REAL helius-listener module and the REAL helius-webhook
// middleware at production paths on an ephemeral port and prints
// `READY <port>` on stdout. Run by the test in a child process; the test
// kills this process.
// The three watcher routes below mirror backend/server-production.js
// (Helius listener block) line-for-line, including requireAdminUser and the
// 429-on-cap branch — keep them in sync with that block.
// Env set by the test's fork: HELIUS_AUTH_HEADER + ADMIN_TOKEN +
// HELIUS_API_KEY (fake value: watch() only needs a key configured to start
// a watcher; its 30 s poll ticks fail quietly against the fake key and the
// child is SIGKILLed after the run).
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
const { requireAdminUser } = require('../auth-guard');
const helius = require('../lib/helius-listener');
const { heliusWebhookAuth, heliusWebhookHandler } = require('../helius-webhook');
app.get('/api/helius/watchers', requireAdminUser, (req, res) => res.json({ ok: true, watchers: helius.list() }));
app.post('/api/helius/watch', express.json(), requireAdminUser, (req, res) => { const b = req.body || {}; const r = helius.watch(b.wallet, b); if (!r.ok && r.limit) return res.status(429).json(r); res.json(r); });
app.post('/api/helius/unwatch', express.json(), requireAdminUser, (req, res) => { const b = req.body || {}; res.json(helius.unwatch(b.wallet)); });
app.post('/api/helius/webhook', express.json(), heliusWebhookAuth, heliusWebhookHandler(helius));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
