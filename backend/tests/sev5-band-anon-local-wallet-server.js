// Fixture server for sev5-band-anon-local-wallet.test.js — NOT a test file.
// Mounts the real hire-routes, skills-market-routes (WITH softAuth, as in
// prod) and x402-routes at production paths on an ephemeral port and prints
// `READY <port>` on stdout. Run by the test in a child process; the test
// kills this process.
// The fixture runs NODE_ENV=test with JWT_SECRET=sev5-fixture-throwaway-
// secret-only, so the test can mint real guest JWTs (uid `guest:<uuid>`)
// with the same secret and verify guest flows end to end.
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'sev5-fixture-throwaway-secret-only';
const express = require('express');
const { softAuth } = require('../auth-guard');
const app = express();
app.use(softAuth, require('../skills-market-routes'));
app.use(require('../hire-routes'));
app.use(require('../x402-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
