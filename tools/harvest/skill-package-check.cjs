'use strict';
/** tools/harvest/skill-package-check.cjs — packaging gate for custom skills.
 * Usage: node tools/harvest/skill-package-check.cjs <skill-dir> [more dirs...]
 * Checks the Shaddai skill contract: frontmatter name/description with a
 * "Use when" trigger, Done/guardrails/defaults/steps/verify/pitfalls/chaining
 * sections, and no placeholder slots left unfilled. Exit 1 on any failure. */
const fs = require('fs'), path = require('path');
function check(dir) {
  const file = path.join(dir, 'SKILL.md');
  const checks = [];
  const add = (name, pass, detail) => checks.push({ name, pass: !!pass, detail: detail || '' });
  add('SKILL.md present', fs.existsSync(file), file);
  if (!fs.existsSync(file)) return { dir, checks, passed: 0, total: checks.length };
  const text = fs.readFileSync(file, 'utf8');
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  add('frontmatter parses', !!fm);
  const name = fm && (fm[1].match(/^name:\s*(\S+)/m) || [])[1];
  add('name kebab-case', !!name && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), name || '');
  add('name matches folder', name === path.basename(dir), name || '');
  add('description has Use when trigger', /description:[\s\S]*Use when/.test(fm ? fm[1] : ''));
  add('Done means section', /## Done means/.test(text));
  add('stop-and-ask guardrails', /Guardrails: stop and ask/.test(text));
  add('never guardrails', /Guardrails: never/.test(text));
  add('defaults table', /## Defaults/.test(text) && /\|.*\|.*\|/.test(text));
  add('steps section', /## Steps/.test(text));
  add('verify step', /[Vv]erif/.test(text));
  add('pitfalls section', /## Common pitfalls/.test(text));
  add('chaining declared', /## Chaining/.test(text));
  add('no unfilled placeholders', !/<(kebab-case-name|Title|One dense|Observable|number|one line)>/.test(text));
  add('proof named (command or demo)', /node |demo\/|expected-output|verification run|named counts/.test(text));
  return { dir, checks, passed: checks.filter((c) => c.pass).length, total: checks.length };
}
const dirs = process.argv.slice(2);
if (!dirs.length) { console.error('usage: skill-package-check.cjs <skill-dir> [...]'); process.exit(2); }
const results = dirs.map(check);
const failed = results.filter((r) => r.passed !== r.total).length;
console.log(JSON.stringify({ tool: 'skill-package-check', skills: results.length, failed, results }, null, 2));
process.exit(failed ? 1 : 0);
