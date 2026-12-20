'use strict';
/* mdLite (public/js/rag-brain.js) — escape-first mini markdown.
   Standalone, no deps: node test/rag-brain-mdlite.test.js
   Extracts esc()+mdLite() from the shipped file so the tests always
   exercise the real code, not a copy. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'rag-brain.js'), 'utf8');
const start = src.indexOf('  function esc(s)');
const end = src.indexOf('  function render()');
assert(start !== -1 && end > start, 'esc/mdLite block not found in rag-brain.js');
const mdLite = new Function(src.slice(start, end) + '\nreturn mdLite;')();

let n = 0;
const eq = (got, want, name) => { assert.strictEqual(got, want, name + ': ' + JSON.stringify(got)); n++; };
const has = (got, needle, name) => { assert(got.includes(needle), name + ': ' + JSON.stringify(got)); n++; };
const lacks = (got, needle, name) => { assert(!got.includes(needle), name + ': ' + JSON.stringify(got)); n++; };

// bold
eq(mdLite('**x**'), '<strong>x</strong>', 'bold');
// raw HTML stays escaped (escape-first)
eq(mdLite('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;', 'script escaped');
lacks(mdLite('<img src=x onerror=alert(1)> **y**'), '<img', 'img tag never raw');
has(mdLite('<b>**y**</b>'), '&lt;b&gt;<strong>y</strong>&lt;/b&gt;', 'bold inside escaped html');
// links: https only
has(mdLite('[docs](https://example.com/a?b=1&c=2)'),
  '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">docs</a>', 'https link');
lacks(mdLite('[x](javascript:alert(1))'), '<a ', 'javascript: not linkified');
lacks(mdLite('[x](http://example.com)'), '<a ', 'http: not linkified');
lacks(mdLite('[x](https://example.com" onclick="alert(1))'), 'onclick="', 'quote cannot break href');
// code fence preserved, contents not markdown-processed, HTML inside escaped
eq(mdLite('```\n**not bold** <b>\nline2\n```'),
  '<pre><code>**not bold** &lt;b&gt;<br>line2</code></pre>'.replace('<br>', '\n'), 'code fence');
eq(mdLite('run `**x**` now'), 'run <code>**x**</code> now', 'inline code not bolded');
// lists + headings
eq(mdLite('- one\n- two'), '• one<br>• two', 'dash list');
eq(mdLite('* one'), '• one', 'star list');
eq(mdLite('# Title\nbody'), '<strong>Title</strong><br>body', 'heading');
eq(mdLite('### Deep'), '<strong>Deep</strong>', 'h3 heading');
// paragraphs / null-safety
eq(mdLite('a\n\nb'), 'a<br><br>b', 'paragraph break');
eq(mdLite(null), '', 'null');
eq(mdLite(undefined), '', 'undefined');
eq(mdLite('plain text'), 'plain text', 'plain unchanged');

console.log('rag-brain mdLite: ' + n + ' assertions passed');
