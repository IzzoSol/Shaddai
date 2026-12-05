// Fixture server for sev3-keys-gating.test.js — NOT a test file.
// Mounts the four REAL routers at their production paths on an ephemeral
// port and prints `READY <port>` on stdout. Run by the test in a child
// process because requiring api-proxy-routes in-process leaves a
// never-settling promise behind that makes `node --test` report the file as
// cancelled even when every test passes. The test kills this process.
// NODE_ENV=test so x-user-id is honoured (alice/bob simulation); REQUIRE_AUTH
// unset (= deployed false posture for the softAuth gate).
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
delete process.env.ADMIN_TOKEN;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
app.use('/api/v1', require('../public-api-routes'));
app.use('/api/vault', require('../lib/api-vault').router);
app.use('/api/keys', require('../keys-routes').router);
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
