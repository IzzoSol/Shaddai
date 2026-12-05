// Fixture server for sev4-band-eco-gating.test.js — NOT a test file.
// Mounts the real backend/routes/eco-routes router on an ephemeral port and
// prints `READY <port>` on stdout. Run by the test in a child process because
// requiring eco-routes in-process leaves never-settling handles behind that
// make `node --test` report the file as cancelled even when every test
// passes. The test kills this process.
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
process.env.ECO_OWN_SCHEDULER = 'false';
const express = require('express');
const app = express();
app.use(express.json());
app.use(require('../routes/eco-routes').router());
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
