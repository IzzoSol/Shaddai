const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const files = [
  'public/leads/index.html',
  'public/leads/leads.css',
  'public/leads/leads.js',
  'public/leads/leads-db.js',
  'public/leads/leads-manifest.json',
  'public/leads/icons/icon.svg',
];

describe('Lead Desk slice 1 UI shell', () => {
  test('static shell is self-contained and installable-shaped', () => {
    const html = read('public/leads/index.html');
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('leads-manifest.json');
    expect(html).not.toContain('sw-heal.js');
    expect(html).not.toMatch(/https?:\/\/cdn|fonts\.googleapis/i);
    const manifest = JSON.parse(read('public/leads/leads-manifest.json'));
    expect(manifest).toMatchObject({ name: 'Shaddai Lead Desk', short_name: 'Lead Desk', start_url: '/leads/', scope: '/leads/', display: 'standalone' });
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.shortcuts.map((item) => item.name)).toEqual(['New sweep', 'Review drafts']);
  });

  test('empty state and labelled examples are honest and excluded from counts', () => {
    const js = read('public/leads/leads.js');
    expect(js).toContain('No leads yet. Add a brief and run a sweep.');
    expect(js).toContain('Example format — not real people');
    expect(js).toContain('realLeadCount');
    expect(js).toContain('!lead.example');
    expect(js).toContain("value ? new Date(value).toLocaleDateString() : 'date unknown'");
  });

  test('IndexedDB wrapper declares all stores and migration hook', () => {
    const db = read('public/leads/leads-db.js');
    for (const store of ['leads', 'memory', 'drafts', 'runs', 'settings']) expect(db).toContain(`'${store}'`);
    expect(db).toContain('onupgradeneeded');
    expect(db).toContain('createObjectStore');
  });

  test('no banned strings and no third-party send path', () => {
    const all = files.map(read).join('\n');
    expect(all).not.toMatch(/vercel|asimov/i);
    expect(all).not.toMatch(/fetch\s*\(|XMLHttpRequest|sendBeacon|\.post\s*\(/i);
    expect(all).toContain('Nothing is ever sent for you');
  });
});
