// Fixture server for xuserid-writes.test.js — NOT a test file.
// Mounts the real backend/api-proxy-routes on an ephemeral port and prints
// `READY <port>` on stdout. Run by the test in a child process because
// requiring api-proxy-routes in-process leaves a never-settling promise
// behind that makes `node --test` report the file as cancelled even when
// every test passes. The test kills this process.
// NODE_ENV=production so softAuth ignores the raw x-user-id header (the
// deployed posture); REQUIRE_AUTH unset (= deployed false posture).
// SHADDAI_DATA_DIR is passed through from the test (an isolated tmp dir
// seeded with victim-owned records) — the webhook-log route reads from
// DATA_DIR. The collectibles + billing routes use hardcoded real paths
// (backend/data/collectibles.json, backend/customers.json); the test
// snapshots and restores those instead.
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
