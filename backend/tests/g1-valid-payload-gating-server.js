// Fixture server for g1-valid-payload-gating.test.js — NOT a test file.
// Mounts the real route files for the 5 G1 valid-payload routes on an
// ephemeral port and prints `READY <port>` on stdout. Run by the test in a
// child process because requiring api-proxy-routes in-process leaves a
// never-settling promise behind that makes `node --test` report the file as
// cancelled even when every test passes. The test kills this process.
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
app.use(require('../routes/eco-routes').router());
app.use(require('../referral-routes'));
app.use(require('../sap-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
