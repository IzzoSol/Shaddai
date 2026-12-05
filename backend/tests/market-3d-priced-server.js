// Fixture server for market-3d-priced.test.js — NOT a test file.
// Mounts the REAL market-3d router with softAuth (as in prod, mounted at
// /api/market-3d in server-production.js) at the production path on an
// ephemeral port and prints `READY <port>` on stdout. Run by the test in a
// child process; the test kills this process.
// The fixture runs NODE_ENV=production with JWT_SECRET=<redacted>
// secret-only, so the test can mint real guest JWTs (uid `guest:<uuid>`)
// with the same secret and verify signed-in flows end to end.
// SHADDAI_OPERATIVES_FILE may point at a seed operatives file (override test).
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-jwt-secret-2026-11-24';
const express = require('express');
const { softAuth } = require('../auth-guard');
const app = express();
app.use(express.json());
app.use('/api/market-3d', softAuth, require('../market-3d.routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
