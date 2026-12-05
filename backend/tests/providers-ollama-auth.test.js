// backend/tests/providers-ollama-auth.test.js
// G1(iii) pin: two unauthenticated provider POST routes in
// server-production.js.
// 1. POST /api/providers/reset-circuit must sit behind an admin gate
//    (opsAdmin or requireAdmin): resetting a circuit breaker is an ops
//    action, not an anonymous one.
// 2. POST /api/ollama/generate must bind to the verified session:
//    softAuth on the registration, anonymous/sentinel callers refused
//    401 before any model call.
// No shipped caller posts to either route.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server-production.js'), 'utf8');

function routeBlock(route) {
  const i = SRC.indexOf(`app.post('${route}'`);
  assert.ok(i >= 0, `${route} route registration exists`);
  return SRC.slice(i, i + 900);
}

test('G1: /api/providers/reset-circuit registration includes an admin gate', () => {
  const block = routeBlock('/api/providers/reset-circuit');
  const regLine = block.slice(0, block.indexOf('=>'));
  assert.match(regLine, /(opsAdmin|requireAdmin)/, 'admin middleware on the route');
});

test('G1: /api/ollama/generate registration includes softAuth', () => {
  const block = routeBlock('/api/ollama/generate');
  const regLine = block.slice(0, block.indexOf('async'));
  assert.match(regLine, /softAuth/, 'softAuth middleware on the route');
});

test('G1: anonymous caller is refused before callOllama', () => {
  const block = routeBlock('/api/ollama/generate');
  assert.match(block, /401/, '401 for anonymous');
  assert.ok(block.indexOf('401') < block.indexOf('callOllama'), 'gate precedes callOllama');
});

test('G1: softAuth attaches req.userId from the verified token', () => {
  const guard = fs.readFileSync(path.join(__dirname, '..', 'auth-guard.js'), 'utf8');
  assert.match(guard, /req\.userId = uid \|\| 'local'/, "softAuth sets req.userId, 'local' = anonymous");
});
