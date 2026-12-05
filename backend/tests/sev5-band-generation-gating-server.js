// Fixture server for sev5-band-generation-gating.test.js — NOT a test file.
// Mounts the real brain-server, pnl-image, pnl-imagery and media-gen
// routers at production paths on an ephemeral port and prints `READY <port>`
// on stdout. Run by the test in a child process; the test kills this process.
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api', require('../brain-server'));
app.use('/api/pnl', require('../pnl-image'));
app.use('/api/pnl-imagery', require('../routes/pnl-imagery'));
app.use('/api/media-gen', require('../media-gen'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
