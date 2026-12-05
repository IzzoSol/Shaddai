'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('./signup-core.js');

const page = fs.readFileSync(path.join(__dirname, 'signup.html'), 'utf8');

function freshStore() {
  let tick = 0;
  return S.createStore(S.memoryStorage(), () => '2026-11-30T18:0' + (tick++) + ':00.000Z');
}

test('valid signup is stored and counted', () => {
  const store = freshStore();
  const r = store.add({ name: ' Alex Rivera ', email: 'Alex@Example.com', interest: 'agent-office', consent: true });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'added');
  assert.equal(r.count, 1);
  assert.equal(r.entry.name, 'Alex Rivera');
  assert.equal(r.entry.email, 'alex@example.com');
  assert.equal(store.count(), 1);
});

test('invalid input fails with plain errors and stores nothing', () => {
  const store = freshStore();
  const r = store.add({ name: '', email: 'not-an-email', interest: 'nope', consent: false });
  assert.equal(r.ok, false);
  assert.equal(r.status, 'invalid');
  assert.equal(r.errors.length, 4);
  assert.equal(store.count(), 0);
});

test('duplicate email updates the entry and keeps the count', () => {
  const store = freshStore();
  store.add({ name: 'Alex', email: 'alex@example.com', interest: 'trading', consent: true });
  const r = store.add({ name: 'Alex R', email: ' ALEX@example.com ', interest: 'worlds', consent: true });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'duplicate-updated');
  assert.equal(r.count, 1);
  assert.equal(r.entry.name, 'Alex R');
  assert.equal(r.entry.interest, 'worlds');
  assert.equal(r.entry.createdAt, '2026-11-30T18:00:00.000Z');
  assert.equal(r.entry.updatedAt, '2026-11-30T18:01:00.000Z');
});

test('CSV export has header, plain interest labels, and escaped cells', () => {
  const store = freshStore();
  store.add({ name: 'Rivera, Alex', email: 'alex@example.com', interest: 'building', consent: true });
  const csv = store.toCsv();
  assert.ok(csv.startsWith('name,email,interest,consent,created_at,updated_at\n'));
  assert.ok(csv.includes('"Rivera, Alex",alex@example.com,Building,yes,'));
});

test('all four interests are offered with plain labels', () => {
  assert.deepEqual(S.INTERESTS, ['agent-office', 'trading', 'worlds', 'building']);
  for (const label of ['Agent office', 'Trading', 'Worlds', 'Building']) {
    assert.ok(page.includes(label), label);
  }
});

test('page states what you get, when, and free joining — no price or scarcity claims', () => {
  for (const phrase of ['What you get:', 'When:', 'Cost to join:', 'nothing. Joining the list is free', 'No date is promised here', 'Unsubscribe anytime']) {
    assert.ok(page.includes(phrase), phrase);
  }
  for (const banned of ['$9', '$19', '$49', '$250', 'founder spot', 'spots left', 'going fast', 'sold out', 'limited time']) {
    assert.equal(page.toLowerCase().includes(banned.toLowerCase()), false, banned);
  }
});

test('confirmation offers the Discord invite Israel supplied', () => {
  assert.ok(page.includes('https://discord.gg/fnRfNKeft'));
  assert.ok(page.includes('Join the Discord while you wait'));
});

test('page uses the window standard and labels the local preview honestly', () => {
  assert.ok(page.includes('/shd-window-standard.css'));
  assert.ok(page.includes('shd-window'));
  assert.ok(page.includes('SIM · Local preview'));
  assert.ok(page.includes('saved in this browser on this device'));
  assert.ok(page.includes('Export CSV'));
});
