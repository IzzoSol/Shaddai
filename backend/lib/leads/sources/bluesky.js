'use strict';
// Stub, OFF: public search returned 403 from our box. Verify before enabling.
async function search() { return []; }
module.exports = { name: 'bluesky', search, enabled: () => false };
