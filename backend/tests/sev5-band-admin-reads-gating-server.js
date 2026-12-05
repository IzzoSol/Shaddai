// Fixture server for sev5-band-admin-reads-gating.test.js — NOT a test file.
// Mounts the real admin-routes router at production paths on an ephemeral
// port and prints `READY <port>` on stdout. Run by the test in a child
// process; the test kills this process.
// Env set by the test's fork: ADMIN_TOKEN to a test value (admin-routes reads
// ADMIN_TOKEN at module load, so it must be in the child env before require).
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use(require('../admin-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
