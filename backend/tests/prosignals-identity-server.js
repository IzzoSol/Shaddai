// Fixture server for prosignals-identity.test.js + the pre-fix probe —
// NOT a test file. Mounts the real backend/api-proxy-routes +
// routes/pro-signals on an ephemeral port and prints `READY <port>`.
// NODE_ENV=production so softAuth ignores the raw x-user-id header (the
// deployed posture); REQUIRE_AUTH unset (= deployed false posture).
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
app.use('/api/pro-signals', require('../routes/pro-signals'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
