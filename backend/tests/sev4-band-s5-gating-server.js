// Fixture server for sev4-band-s5-gating.test.js — NOT a test file.
// Mounts the real admin-routes router and the real Helius webhook handler
// (backend/helius-webhook.js, the same module server-production.js uses) at
// production paths on an ephemeral port and prints `READY <port>` on stdout.
// Run by the test in a child process; the test kills this process.
// Env set by the test's fork: HELIUS_AUTH_HEADER + ADMIN_TOKEN to test
// values, so the auth paths are exercised (admin-routes reads ADMIN_TOKEN at
// module load, so it must be in the child env before require).
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use(require('../admin-routes'));
const helius = require('../lib/helius-listener');
const { heliusWebhookAuth, heliusWebhookHandler } = require('../helius-webhook');
app.post('/api/helius/webhook', express.json(), heliusWebhookAuth, heliusWebhookHandler(helius));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
