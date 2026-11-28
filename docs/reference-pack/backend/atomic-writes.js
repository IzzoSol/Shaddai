// REFERENCE ONLY (external drop) — SUPERSEDED by backend/lib/json-store.js. Do not import.
// Kept so Opus can see what was proposed. Bugs documented in ../OPUS-REVIEW.md (R1).
const fs = require('fs');
const path = require('path');

async function writeJsonAtomic(filePath, obj) {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const data = JSON.stringify(obj, null, 2);
  await fs.promises.writeFile(tmp, data, { encoding: 'utf8' });
  await fs.promises.fsync(await openFd(tmp)); // helper to fsync file
  await fs.promises.rename(tmp, filePath);
}

async function openFd(file) {
  return new Promise((resolve, reject) => {
    fs.open(file, 'r', (err, fd) => (err ? reject(err) : resolve(fd)));
  });
}

module.exports = { writeJsonAtomic };
