#!/usr/bin/env node
//
// backend/scripts/mcp-sync-check.js
// ─────────────────────────────────────────────────────────────────────────────
// Reports DRIFT between the copies of the SHADDAI RAG MCP server that live on
// this machine.
//
// WHAT IT DOES
//   1. Reads the MCP client configs (opencode.json + .claude.json), finds
//      every registered MCP server whose command/args reference "mcp-server-rag"
//      or "shaddai-mcp", and reports — per registration — the server name,
//      the resolved script path, its MD5 and its byte size. THAT IS THE COPY
//      THAT IS ACTUALLY LIVE for that client.
//
//   2. Walks the home directory (bounded depth) for every mcp-server-rag.js on
//      disk and reports, for each: MD5, byte size, last-modified time and the
//      TOOL INVENTORY parsed out of the source. The files are only READ and
//      TEXT-SCALED — they are never executed.
//
//   3. Prints a tool-set matrix (which copy exposes which tools) and a final
//      IN SYNC / DRIFT verdict.
//
// SAFETY
//   This script NEVER prints the contents of a config file, NEVER prints
//   environment values, and NEVER prints API keys or any other secret. It
//   prints only paths, MD5 hashes, byte sizes, timestamps, tool names, and
//   environment variable NAMES.
//
// VERDICT RULE
//   IN SYNC  (exit 0) when
//     • the public repo copy and the published npm copy are byte-identical
//       (same MD5) AND expose the same tool set, AND
//     • every LIVE registration resolves to a file whose MD5 matches that
//       public build.
//   DRIFT    (exit 1) otherwise.
//
//   The canonical internal server (backend/mcp-server-rag.js) is printed for
//   comparison only. It is a DIFFERENT BUILD (engine-backed, writes to the KB)
//   and is NOT expected to hash-match the public edition.
//
// HOW TO RUN
//   node backend/scripts/mcp-sync-check.js            # readable report
//   node backend/scripts/mcp-sync-check.js --json     # machine-readable JSON
//   node backend/scripts/mcp-sync-check.js --depth 5  # shallower disk scan
//   node backend/scripts/mcp-sync-check.js --help
//
// Exit codes: 0 = IN SYNC, 1 = DRIFT, 2 = harness failure.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HOME = process.env.USERPROFILE || process.env.HOME || 'C:\\Users\\Brittany';

// MCP client configs we know how to read.
const CONFIGS = [
  { label: 'opencode', file: path.join(HOME, '.config', 'opencode', 'opencode.json') },
  { label: 'claude', file: path.join(HOME, '.claude.json') },
];

// The three copies this check is about.
const CANONICAL_INTERNAL = path.join(HOME, 'Shaddai', 'backend', 'mcp-server-rag.js');
const PUBLIC_REPO        = path.join(HOME, 'shaddai-mcp-repo', 'mcp-server-rag.js');
const PUBLIC_NPM         = path.join(HOME, 'AppData', 'Roaming', 'npm', 'node_modules', 'shaddai-mcp', 'mcp-server-rag.js');

const DEFAULT_DEPTH = 8;
const TARGET_NAME = 'mcp-server-rag.js';
const MATCH_TOKENS = ['mcp-server-rag', 'shaddai-mcp'];

// ── helpers ──────────────────────────────────────────────────────────────────
function md5File(file) {
  try {
    const buf = fs.readFileSync(file);
    return crypto.createHash('md5').update(buf).digest('hex');
  } catch (_) { return null; }
}

function statFile(file) {
  try {
    const s = fs.statSync(file);
    return { size: s.size, mtime: s.mtime.toISOString() };
  } catch (_) { return null; }
}

function shortHash(h) { return h ? h.slice(0, 12) : '(unreadable)'; }

/**
 * Parse the tool inventory out of an MCP server source file WITHOUT running it.
 * Tools are declared as  name: '<tool_name>'  inside the TOOLS array and
 * dispatched as  case '<tool_name>':  in the tool switch.
 *
 * A raw regex over the whole file is too noisy: it also picks up the MCP
 * protocol switch ('initialize', 'ping', 'resources/list' ...), the
 * serverInfo name, the self-test's deliberate "unknown tool" probes and the
 * canonical build's event-type cases. So we locate the TOOLS array
 * structurally and read the declarations from inside it; the case labels are
 * collected separately and used to cross-check the declarations.
 *
 * The structural scan needs a JS-aware lexer. These sources contain
 * apostrophes inside comments ("SHADDAI's"), quoted regexes and template
 * literals; a naive quote-masker desynchronises on those and silently
 * swallows the TOOLS array, which forces the fallback onto raw `case` labels
 * and mis-reports protocol methods such as 'initialize' and 'ping' as tools.
 */
function extractTools(file) {
  let src = '';
  try { src = fs.readFileSync(file, 'utf8'); } catch (_) { return { declared: [], dispatched: [], cases: [], tools: [] }; }

  // `code` has comments blanked (strings intact) — safe for label scans.
  // `mask` has comments AND string/regex contents blanked — safe for bracket
  // matching. Both views keep byte offsets identical to `src`.
  const { code, mask } = scanJs(src);

  // 1) locate the TOOLS array and pull the declared names out of it.
  const declared = [];
  const toolsIdx = mask.search(/\bTOOLS\s*=\s*\[/);
  if (toolsIdx !== -1) {
    const open = mask.indexOf('[', toolsIdx);
    const end = matchBracket(mask, open, '[', ']');
    if (end > open) {
      const codeBody = code.slice(open + 1, end);
      const maskBody = mask.slice(open + 1, end);
      // A tool's `name:` sits at brace depth 1 (directly inside its element
      // object). Anything deeper is a nested schema property, not a tool.
      // The KEY is located in the masked view (so a `name:` written inside a
      // description string can never match) and the VALUE is read from the
      // code view (where string contents are still intact).
      const reKey = /\bname\s*:/g;
      let km;
      while ((km = reKey.exec(maskBody)) !== null) {
        if (braceDepthAt(maskBody, km.index) !== 1) continue;
        const after = km.index + km[0].length;
        const vm = /^\s*(['"])([A-Za-z0-9_.-]+)\1/.exec(codeBody.slice(after, after + 96));
        if (vm) declared.push(vm[2]);
      }
    }
  }

  // 2) every case label in the file (protocol switch, event switch, tool switch).
  const cases = [];
  const reCase = /\bcase\s+'([A-Za-z0-9_.-]+)'\s*:/g;
  let cm;
  while ((cm = reCase.exec(code)) !== null) cases.push(cm[1]);

  // 3) the dispatched subset that the server actually serves.
  const dispatched = declared.filter(d => cases.includes(d));

  // Fallback: a file with no recognisable TOOLS array still gets a best-effort
  // inventory from the case labels.
  const tools = declared.length ? [...new Set(declared)].sort() : [...new Set(cases)].sort();

  return {
    declared: [...new Set(declared)].sort(),
    dispatched: [...new Set(dispatched)].sort(),
    cases: [...new Set(cases)].sort(),
    tools,
  };
}

/** Curly-brace depth at `index` within a masked source. */
function braceDepthAt(maskedSrc, index) {
  let depth = 0;
  const stop = Math.min(index, maskedSrc.length);
  for (let i = 0; i < stop; i++) {
    if (maskedSrc[i] === '{') depth++;
    else if (maskedSrc[i] === '}') depth--;
  }
  return depth;
}

/**
 * JS-aware lexer producing two views of a source file:
 *   code — comments blanked, string contents intact (for label / name scans)
 *   mask — comments, string contents and regex literals blanked
 *          (for bracket matching and depth counting)
 * Byte offsets are preserved in both views.
 */
function scanJs(src) {
  const n = src.length;
  const code = src.split('');
  const mask = src.split('');

  const blankCode = (from, to) => {
    for (let k = Math.max(0, from); k < Math.min(n, to); k++) {
      if (code[k] !== '\n' && code[k] !== '\r') { code[k] = ' '; mask[k] = ' '; }
    }
  };
  const blankMask = (from, to) => {
    for (let k = Math.max(0, from); k < Math.min(n, to); k++) {
      if (mask[k] !== '\n' && mask[k] !== '\r') mask[k] = ' ';
    }
  };

  // A '/' starts a regex literal (rather than division) when the previous
  // significant character cannot end an expression.
  const REGEX_PRECEDERS = '(,=:[!&|?{};+-*%~^<>';
  const REGEX_KEYWORDS = new Set([
    'return', 'case', 'typeof', 'instanceof', 'in', 'of', 'do', 'else',
    'yield', 'await', 'new', 'delete', 'void',
  ]);

  let lastSig = '';
  let word = '';
  let i = 0;

  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];

    // line comment
    if (ch === '/' && nx === '/') {
      let j = i + 2;
      while (j < n && src[j] !== '\n' && src[j] !== '\r') j++;
      blankCode(i, j);
      i = j;
      continue;
    }

    // block comment
    if (ch === '/' && nx === '*') {
      let j = i + 2;
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j++;
      const end = Math.min(n, j + 2);
      blankCode(i, end);
      i = end;
      continue;
    }

    // string / template literal
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === q) break;
        if (q === '`' && src[j] === '$' && src[j + 1] === '{') {
          let depth = 1; j += 2;
          while (j < n && depth > 0) {
            if (src[j] === '{') depth++;
            else if (src[j] === '}') depth--;
            j++;
          }
          continue;
        }
        j++;
      }
      blankMask(i + 1, Math.min(n, j));
      i = Math.min(n, j + 1);
      lastSig = q;
      word = '';
      continue;
    }

    // regex literal vs division operator
    if (ch === '/') {
      const isRegex = (lastSig === '' || REGEX_PRECEDERS.includes(lastSig)) || REGEX_KEYWORDS.has(word);
      if (isRegex) {
        let j = i + 1;
        let inClass = false;
        let closed = false;
        while (j < n) {
          const c = src[j];
          if (c === '\\') { j += 2; continue; }
          if (c === '\n' || c === '\r') break;   // not a regex after all
          if (c === ';' || c === '=') break;     // almost certainly not a regex
          if (inClass) { if (c === ']') inClass = false; j++; continue; }
          if (c === '[') { inClass = true; j++; continue; }
          if (c === '/') { closed = true; j++; break; }
          j++;
        }
        if (closed) {
          while (j < n && /[a-z]/i.test(src[j])) j++;   // regex flags
          blankMask(i, j);
          i = j;
          lastSig = '/';
          word = '';
          continue;
        }
      }
      lastSig = '/';
      word = '';
      i++;
      continue;
    }

    if (/[A-Za-z0-9_$]/.test(ch)) { word += ch; lastSig = ch; i++; continue; }
    if (/\s/.test(ch)) { i++; continue; }   // whitespace keeps the current word
    lastSig = ch;
    word = '';
    i++;
  }

  return { code: code.join(''), mask: mask.join('') };
}

/** Index of the bracket closing the one at openIdx, or -1. */
function matchBracket(src, openIdx, open, close) {
  if (openIdx < 0 || src[openIdx] !== open) return -1;
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close) { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/**
 * Walk the home directory for every mcp-server-rag.js.
 * Bounded depth; never descends into .git; never descends into
 * node_modules/.bin (those are shims, not sources).
 */
function findCopies(root, maxDepth) {
  const found = [];
  const skipNames = new Set(['.git']);
  const visited = new Set();

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let key;
    try { key = fs.realpathSync(dir); } catch (_) { key = dir; }
    if (visited.has(key)) return;
    visited.add(key);

    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }

    for (const e of entries) {
      const p = path.join(dir, e.name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      if (e.isSymbolicLink()) continue; // do not follow links (junctions/cycles)

      if (isDir) {
        if (skipNames.has(e.name)) continue;
        // node_modules/.bin holds shims, not sources.
        if (e.name === '.bin' && path.basename(dir).toLowerCase() === 'node_modules') continue;
        walk(p, depth + 1);
      } else if (isFile && e.name === TARGET_NAME) {
        const st = statFile(p);
        found.push({
          path: p,
          md5: md5File(p),
          size: st ? st.size : null,
          modified: st ? st.mtime : null,
          tools: extractTools(p),
        });
      }
    }
  }

  walk(root, 1);
  found.sort((a, b) => a.path.localeCompare(b.path));
  return found;
}

// ── config scanning ──────────────────────────────────────────────────────────
/**
 * Recursively find MCP server registrations in a parsed config.
 * Handles both shapes:
 *   flat   { command: 'node', args: [...], env: {...} }
 *   nested { command: { command: 'node', args: [...], environment: {...} } }
 * Only NAMES, paths and env KEY names are collected — never env values.
 */
function collectRegistrations(node, nameHint, scope, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((v) => collectRegistrations(v, nameHint, scope, out));
    return;
  }

  const cmd = node.command;
  const flat = typeof cmd === 'string';
  const nested = cmd && typeof cmd === 'object' && typeof cmd.command === 'string';

  if (flat || nested) {
    const command = flat ? cmd : cmd.command;
    const args = flat
      ? (Array.isArray(node.args) ? node.args : [])
      : (Array.isArray(cmd.args) ? cmd.args : []);
    const envObj = node.env || (nested ? (cmd.environment || cmd.env) : null) || {};
    out.push({
      name: nameHint || '(unnamed)',
      scope: scope || '(root)',
      command: String(command),
      args: args.map(a => String(a)),
      envKeys: Object.keys(envObj).sort(),
    });
  }

  for (const [k, v] of Object.entries(node)) {
    if (k === 'command' || k === 'args' || k === 'env' || k === 'environment') continue;
    collectRegistrations(v, k, scope ? scope + '.' + k : k, out);
  }
}

/** Resolve the script path a registration would actually execute. */
function resolveScript(reg) {
  for (const a of reg.args) {
    if (/\.js$/i.test(a)) return path.resolve(a);
  }
  if (reg.args.some(a => a.includes('shaddai-mcp'))) return 'shaddai-mcp (npm package — resolved by npx/npm)';
  if (/\.js$/i.test(reg.command)) return path.resolve(reg.command);
  return null;
}

function scanConfigs() {
  const out = [];
  for (const cfg of CONFIGS) {
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(cfg.file, 'utf8')); } catch (_) { raw = null; }
    if (!raw) { out.push({ config: cfg.label, file: cfg.file, readable: false, servers: [] }); continue; }

    const regs = [];
    collectRegistrations(raw, null, '', regs);

    const matched = regs.filter(r => {
      const hay = [r.command].concat(r.args).join(' ');
      return MATCH_TOKENS.some(t => hay.toLowerCase().includes(t.toLowerCase()));
    });

    out.push({
      config: cfg.label,
      file: cfg.file,
      readable: true,
      servers: matched.map(r => {
        const script = resolveScript(r);
        const isFile = script && fs.existsSync(script) && fs.statSync(script).isFile();
        const st = isFile ? statFile(script) : null;
        const isRagCopy = isFile && path.basename(script).toLowerCase() === TARGET_NAME.toLowerCase();
        return {
          name: r.name,
          scope: r.scope,
          command: r.command,
          args: r.args,
          envKeys: r.envKeys,
          script: script || '(not a file path)',
          resolvedToFile: !!isFile,
          // 'rag-copy' = an mcp-server-rag.js build; 'other' = a different
          // SHADDAI server (e.g. mcp-unified.js) that merely matches the
          // "shaddai-mcp" token — it is reported but NOT compared against the
          // public RAG build.
          kind: isRagCopy ? 'rag-copy' : (isFile ? 'other' : 'not-a-file'),
          md5: isFile ? md5File(script) : null,
          size: st ? st.size : null,
          tools: isFile && isRagCopy ? extractTools(script).tools : [],
        };
      }),
    });
  }
  return out;
}

// ── report ───────────────────────────────────────────────────────────────────
function buildReport(depth) {
  const configs = scanConfigs();
  const copies = findCopies(HOME, depth);

  const byPath = new Map(copies.map(c => [c.path.toLowerCase(), c]));
  const repo = byPath.get(PUBLIC_REPO.toLowerCase()) || null;
  const npm = byPath.get(PUBLIC_NPM.toLowerCase()) || null;
  const canonical = byPath.get(CANONICAL_INTERNAL.toLowerCase()) || null;

  // Every live registration that resolves to a real mcp-server-rag.js must
  // match the public build. Other SHADDAI servers (mcp-unified.js etc.) are
  // reported but are a different product and are not part of this comparison.
  const liveFiles = [];
  for (const c of configs) {
    for (const s of c.servers) {
      if (!s.resolvedToFile || s.kind !== 'rag-copy') continue;
      const copy = byPath.get(String(s.script).toLowerCase());
      liveFiles.push({ config: c.config, server: s.name, scope: s.scope, path: s.script, md5: s.md5, matchedPublic: !!repo && s.md5 === repo.md5 });
    }
  }

  const publicIdentical = !!repo && !!npm && repo.md5 === npm.md5
    && JSON.stringify(repo.tools.tools) === JSON.stringify(npm.tools.tools);
  const liveOnPublicBuild = liveFiles.length === 0 || liveFiles.every(l => l.matchedPublic);
  const inSync = publicIdentical && liveOnPublicBuild;

  // Tool-set matrix over the three primary copies.
  const primary = [
    { key: 'canonical (internal)', copy: canonical },
    { key: 'public repo', copy: repo },
    { key: 'npm global', copy: npm },
  ];
  const allToolNames = [...new Set(primary.flatMap(p => (p.copy ? p.copy.tools.tools : [])))].sort();
  const matrix = allToolNames.map(name => {
    const row = { tool: name };
    for (const p of primary) row[p.key] = !!(p.copy && p.copy.tools.tools.includes(name));
    return row;
  });

  return {
    generatedAt: new Date().toISOString(),
    home: HOME,
    depth,
    configs,
    liveFiles,
    copies,
    primary: {
      canonical: canonical ? { path: canonical.path, md5: canonical.md5, size: canonical.size, tools: canonical.tools.tools, note: 'internal build — different architecture, not expected to hash-match the public edition' } : null,
      publicRepo: repo ? { path: repo.path, md5: repo.md5, size: repo.size, tools: repo.tools.tools } : null,
      publicNpm: npm ? { path: npm.path, md5: npm.md5, size: npm.size, tools: npm.tools.tools } : null,
    },
    matrix,
    checks: {
      publicCopiesIdentical: publicIdentical,
      liveOnPublicBuild,
      publicRepoMd5: repo ? repo.md5 : null,
      publicNpmMd5: npm ? npm.md5 : null,
      canonicalMd5: canonical ? canonical.md5 : null,
    },
    verdict: inSync ? 'IN SYNC' : 'DRIFT',
    exitCode: inSync ? 0 : 1,
  };
}

function renderText(r) {
  const L = [];
  const line = '='.repeat(74);
  L.push(line);
  L.push(' SHADDAI MCP COPY SYNC CHECK');
  L.push(line);
  L.push(`Generated : ${r.generatedAt}`);
  L.push(`Home      : ${r.home}`);
  L.push(`Scan depth: ${r.depth}`);
  L.push('');
  L.push('-- LIVE COPIES (registered MCP servers) ' + '-'.repeat(40));
  L.push('Only paths, hashes, sizes and env KEY NAMES are shown. No values, no secrets.');
  for (const c of r.configs) {
    L.push(`config: ${c.config}  (${c.file})  readable=${c.readable}`);
    if (!c.servers.length) { L.push('  (no MCP server references mcp-server-rag / shaddai-mcp)'); continue; }
    for (const s of c.servers) {
      L.push(`  server      : ${s.name}   [scope: ${s.scope}]   kind: ${s.kind}`);
      L.push(`  command     : ${s.command} ${s.args.join(' ')}`.trimEnd());
      L.push(`  script      : ${s.script}`);
      L.push(`  md5 / bytes : ${shortHash(s.md5)} / ${s.size === null ? '-' : s.size}`);
      L.push(`  env keys    : ${s.envKeys.length ? s.envKeys.join(', ') : '(none)'}`);
      L.push(`  tools       : ${s.tools.length ? s.tools.join(', ') : '(none detected)'}`);
    }
  }
  L.push('');
  L.push('-- COPIES ON DISK ' + '-'.repeat(55));
  L.push('#   md5          bytes    modified              tools  path');
  r.copies.forEach((c, i) => {
    L.push(`${String(i + 1).padStart(2)}  ${shortHash(c.md5)}  ${String(c.size === null ? '-' : c.size).padStart(8)}  ` +
      `${(c.modified || '-').padEnd(19)}  ${String(c.tools.tools.length).padStart(5)}  ${c.path}`);
  });
  L.push('');
  L.push('-- TOOL-SET MATRIX ' + '-'.repeat(53));
  const cols = ['canonical (internal)', 'public repo', 'npm global'];
  L.push('tool'.padEnd(20) + cols.map(c => c.slice(0, 16).padEnd(18)).join(''));
  for (const row of r.matrix) {
    L.push(row.tool.padEnd(20) + cols.map(c => (row[c] ? 'yes' : '-').padEnd(18)).join(''));
  }
  L.push('');
  L.push('-- VERDICT ' + '-'.repeat(61));
  const p = r.primary;
  L.push(`canonical (internal) md5 : ${p.canonical ? p.canonical.md5 : '(not found)'}   <- DIFFERENT build (internal), not expected to hash-match`);
  L.push(`public repo           md5 : ${p.publicRepo ? p.publicRepo.md5 : '(not found)'}`);
  L.push(`npm global            md5 : ${p.publicNpm ? p.publicNpm.md5 : '(not found)'}`);
  L.push(`public copies byte-identical : ${r.checks.publicCopiesIdentical}`);
  L.push(`live registrations on public build : ${r.checks.liveOnPublicBuild}`);
  L.push('');
  L.push(r.verdict === 'IN SYNC'
    ? 'IN SYNC — the public repo copy and the published npm copy are identical, and every live registration points at that build.'
    : 'DRIFT — see the md5 / live-registration lines above.');
  L.push('');
  return L.join('\n');
}

// ── entrypoint ───────────────────────────────────────────────────────────────
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(
      'SHADDAI MCP copy sync check\n\n' +
      '  node backend/scripts/mcp-sync-check.js            readable report\n' +
      '  node backend/scripts/mcp-sync-check.js --json     machine-readable JSON\n' +
      '  node backend/scripts/mcp-sync-check.js --depth N   disk-scan depth (default 8)\n\n' +
      'Exit 0 = IN SYNC, 1 = DRIFT, 2 = harness failure.\n'
    );
    process.exit(0);
  }

  let depth = DEFAULT_DEPTH;
  const di = argv.indexOf('--depth');
  if (di !== -1) {
    const n = parseInt(argv[di + 1], 10);
    if (Number.isFinite(n) && n > 0) depth = n;
  }

  let report;
  try {
    report = buildReport(depth);
  } catch (e) {
    process.stderr.write('mcp-sync-check FAILED: ' + ((e && e.stack) || e) + '\n');
    process.exit(2);
  }

  if (argv.includes('--json')) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(renderText(report));

  process.exit(report.exitCode);
}

main();
