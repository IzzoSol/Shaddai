// Fixture server for sev5-band-chat-task-gating.test.js — NOT a test file.
// Mounts the real aura-routes router (/api/aura) and the real
// api-proxy-routes router (/api) at production paths on an ephemeral port
// and prints `READY <port>` on stdout. Run by the test in a child process;
// the test kills this process. (Requiring api-proxy-routes in-process leaves
// a never-settling promise behind that makes `node --test` report the file
// as cancelled even when every test passes — same reason as the SEV-4 S2
// fixture.)
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/aura', require('../aura-routes'));
app.use('/api', require('../api-proxy-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
