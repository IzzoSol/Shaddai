/* Lead Desk slice 6 — export tests. Pure logic, no network:
   the Notion send is exercised with a mocked fetch. */
const fs = require('fs');
const path = require('path');
const X = require('../../public/leads/leads-export.js');

const lead = {
  id: 'hn-1', source: 'hn', url: 'https://news.ycombinator.com/item?id=1',
  author: 'someone', quote: 'Looking for a tool, "please" — anyone?\nSecond line 🎯',
  postedAt: '2026-12-09T10:00:00Z', retrievedAt: '2026-12-09T12:00:00Z',
  score: 82, intent: 'high', reasons: ['asked for a recommendation', 'posted 2 h ago'],
  problemTag: 'manual spreadsheet', status: 'New', draftText: 'Hi — saw your post.',
  notes: 'follow up'
};

describe('CSV export', () => {
  test('golden file: quotes, commas, newlines, emoji, CRLF', () => {
    const csv = X.toCSV([lead]);
    const expected =
      'id,source,url,author,quote,posted_at,retrieved_at,score,intent,reasons,problem_tag,status,draft_text,notes\r\n' +
      'hn-1,hn,https://news.ycombinator.com/item?id=1,someone,' +
      '"Looking for a tool, ""please"" — anyone?\nSecond line 🎯",' +
      '2026-12-09T10:00:00Z,2026-12-09T12:00:00Z,82,high,' +
      'asked for a recommendation; posted 2 h ago,manual spreadsheet,New,Hi — saw your post.,follow up\r\n';
    expect(csv).toBe(expected);
  });

  test('empty list still exports the header row', () => {
    expect(X.toCSV([])).toBe(X.COLUMNS.join(',') + '\r\n');
  });

  test('BOM option prefixes the UTF-8 BOM', () => {
    expect(X.toCSV([], { bom: true }).charCodeAt(0)).toBe(0xfeff);
    expect(X.toCSV([]).charCodeAt(0)).not.toBe(0xfeff);
  });

  test('formula injection: cells starting = + - @ are apostrophe-guarded', () => {
    ['=2+2', '+cmd', '-2+2', '@SUM(A1)'].forEach((evil) => {
      const csv = X.toCSV([{ ...lead, quote: evil }]);
      expect(csv).toContain("'" + evil);
      expect(csv).not.toContain(',' + evil + ',');
    });
    expect(X.guardFormula('  =HYPERLINK("x")')).toBe('\'  =HYPERLINK("x")');
    expect(X.guardFormula('=2+2')).toBe("'=2+2");
    expect(X.guardFormula('normal text')).toBe('normal text');
    expect(X.guardFormula('a=b')).toBe('a=b');
  });
});

describe('Sheets TSV + Markdown', () => {
  test('TSV paste format: header, tabs, no embedded tabs/newlines', () => {
    const tsv = X.toTSV([lead]);
    const rows = tsv.split('\n');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toBe(X.COLUMNS.join('\t'));
    expect(rows[1].split('\t')).toHaveLength(X.COLUMNS.length);
    expect(rows[1]).toContain('Second line 🎯');
    expect(X.SHEETS_NEW_URL).toBe('https://docs.google.com/spreadsheets/create');
  });

  test('Markdown table escapes pipes', () => {
    const md = X.toMarkdownTable([{ ...lead, quote: 'a | b' }]);
    expect(md).toContain('a \\| b');
    expect(md.split('\n')).toHaveLength(3);
  });
});

describe('Notion export', () => {
  test('copy-paste Markdown carries quote, link, score, reasons', () => {
    const md = X.toNotionMarkdown([lead]);
    expect(md).toContain('someone · hn');
    expect(md).toContain('https://news.ycombinator.com/item?id=1');
    expect(md).toContain('Score: 82 (high)');
    expect(md).toContain('asked for a recommendation');
  });

  test('payload builder: one page per lead, typed properties', () => {
    const [p] = X.buildNotionPayloads([lead], 'db-123');
    expect(p.parent).toEqual({ database_id: 'db-123' });
    expect(p.properties.Name.title[0].text.content).toContain('someone');
    expect(p.properties.URL.url).toBe(lead.url);
    expect(p.properties.Score.number).toBe(82);
  });

  test('send uses only api.notion.com and the user token stays out of our server', async () => {
    const calls = [];
    const fetchImpl = (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: true, status: 200 }); };
    const out = await X.sendToNotion([lead, lead], { token: 'user-own-token', databaseId: 'db-1', fetchImpl });
    expect(out.sent).toBe(2);
    calls.forEach((c) => {
      expect(c.url).toBe('https://api.notion.com/v1/pages');
      expect(c.opts.headers.Authorization).toBe('Bearer user-own-token');
    });
    await expect(X.sendToNotion([lead], { fetchImpl })).rejects.toThrow(/token/);
  });
});

describe('JSON backup / restore', () => {
  test('round-trip preserves desk state and strips secrets', () => {
    const state = {
      leads: [lead], memory: [{ handle: 'x' }], drafts: [{ id: 'd1' }], runs: [{ id: 'r1' }],
      settings: { tone: 'friendly', notionToken: 'secret-token', apiKey: 'secret-key' }
    };
    const json = X.backupDesk(state, new Date('2026-12-09T00:00:00Z'));
    expect(json).not.toContain('secret-token');
    expect(json).not.toContain('secret-key');
    const back = X.restoreDesk(json);
    expect(back.leads).toEqual([lead]);
    expect(back.memory).toEqual(state.memory);
    expect(back.settings).toEqual({ tone: 'friendly' });
  });

  test('restore rejects foreign or wrong-version files', () => {
    expect(() => X.restoreDesk('{"kind":"other","version":1}')).toThrow(/Not a Lead Desk backup/);
    expect(() => X.restoreDesk('{"kind":"shaddai-lead-desk-backup","version":99}')).toThrow(/Unsupported/);
  });
});

describe('hard rules', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/leads/leads-export.js'), 'utf8');
  test('no banned strings, no sw-heal, no auto-send endpoints', () => {
    expect(src).not.toMatch(/vercel|asimov/i);
    expect(src).not.toMatch(/sw-heal/);
    expect(src).not.toMatch(/api\.twitter|x\.com\/i\/|reddit\.com\/api/);
  });
});
