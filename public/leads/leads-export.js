/* Shaddai Lead Desk — Slice 6: CSV / Notion / Google Sheets export.
   Everything runs on-device. Nothing here sends anything to a third party
   except the optional, clearly labelled "Send to Notion" action, which uses
   the user's OWN Notion integration token (stored only on this device) and
   talks directly from the browser to api.notion.com. The token is never
   sent to the Shaddai server and never written into a backup file.
   Draft-first: exporting never posts, replies, DMs or emails anyone. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.LeadsExport = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var COLUMNS = ['id', 'source', 'url', 'author', 'quote', 'posted_at',
    'retrieved_at', 'score', 'intent', 'reasons', 'problem_tag', 'status',
    'draft_text', 'notes'];

  function str(v) { return v === null || v === undefined ? '' : String(v); }

  function normalizeLead(lead) {
    lead = lead || {};
    return {
      id: str(lead.id),
      source: str(lead.source),
      url: str(lead.url),
      author: str(lead.author),
      quote: str(lead.quote),
      posted_at: str(lead.posted_at || lead.postedAt),
      retrieved_at: str(lead.retrieved_at || lead.retrievedAt),
      score: lead.score === null || lead.score === undefined ? '' : lead.score,
      intent: str(lead.intent),
      reasons: Array.isArray(lead.reasons) ? lead.reasons.join('; ') : str(lead.reasons),
      problem_tag: str(lead.problem_tag || lead.problemTag),
      status: str(lead.status || 'New'),
      draft_text: str(lead.draft_text || lead.draftText || lead.draft),
      notes: str(lead.notes)
    };
  }

  /* Spreadsheet formula-injection guard: a cell that a spreadsheet would
     read as a formula gets a leading apostrophe so it stays plain text. */
  function guardFormula(value) {
    var s = str(value);
    return /^[\s\t\r]*[=+\-@]/.test(s) ? "'" + s : s;
  }

  function csvCell(value) {
    var s = guardFormula(value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* RFC 4180 CSV. opts.bom adds the UTF-8 BOM some spreadsheet apps need. */
  function toCSV(leads, opts) {
    opts = opts || {};
    var rows = [COLUMNS.join(',')];
    (leads || []).forEach(function (lead) {
      var n = normalizeLead(lead);
      rows.push(COLUMNS.map(function (c) { return csvCell(n[c]); }).join(','));
    });
    return (opts.bom ? '\uFEFF' : '') + rows.join('\r\n') + '\r\n';
  }

  /* Tab-separated paste format for Google Sheets (no OAuth, no Google API:
     copy, open a new sheet, paste). Tabs/newlines inside cells become spaces. */
  function toTSV(leads) {
    var rows = [COLUMNS.join('\t')];
    (leads || []).forEach(function (lead) {
      var n = normalizeLead(lead);
      rows.push(COLUMNS.map(function (c) {
        return guardFormula(n[c]).replace(/[\t\r\n]+/g, ' ');
      }).join('\t'));
    });
    return rows.join('\n');
  }

  var SHEETS_NEW_URL = 'https://docs.google.com/spreadsheets/create';

  function mdCell(value) {
    return guardFormula(value).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  }

  function toMarkdownTable(leads) {
    var lines = ['| ' + COLUMNS.join(' | ') + ' |',
      '| ' + COLUMNS.map(function () { return '---'; }).join(' | ') + ' |'];
    (leads || []).forEach(function (lead) {
      var n = normalizeLead(lead);
      lines.push('| ' + COLUMNS.map(function (c) { return mdCell(n[c]); }).join(' | ') + ' |');
    });
    return lines.join('\n');
  }

  /* Copy-paste Markdown for Notion (works with no token at all). */
  function toNotionMarkdown(leads) {
    var lines = ['# Lead Desk export', ''];
    (leads || []).forEach(function (lead) {
      var n = normalizeLead(lead);
      var head = (n.author || 'Unknown author') + (n.source ? ' · ' + n.source : '');
      lines.push('## ' + head);
      if (n.quote) lines.push('> ' + n.quote.replace(/[\r\n]+/g, ' '));
      if (n.url) lines.push('- Source: ' + n.url);
      if (n.posted_at) lines.push('- Posted: ' + n.posted_at);
      if (n.score !== '') lines.push('- Score: ' + n.score + (n.intent ? ' (' + n.intent + ')' : ''));
      if (n.reasons) lines.push('- Why flagged: ' + n.reasons);
      if (n.problem_tag) lines.push('- Problem: ' + n.problem_tag);
      lines.push('- Status: ' + n.status);
      if (n.draft_text) lines.push('- Draft: ' + n.draft_text.replace(/[\r\n]+/g, ' '));
      if (n.notes) lines.push('- Notes: ' + n.notes.replace(/[\r\n]+/g, ' '));
      lines.push('');
    });
    return lines.join('\n');
  }

  function richText(s) {
    s = str(s).slice(0, 2000);
    return s ? [{ type: 'text', text: { content: s } }] : [];
  }

  /* Notion page-create payloads, one per lead. Property names are the common
     defaults; if the user's database uses different names Notion rejects the
     page and the UI falls back to the copy-paste Markdown above. */
  function buildNotionPayloads(leads, databaseId) {
    return (leads || []).map(function (lead) {
      var n = normalizeLead(lead);
      var props = {
        Name: { title: richText((n.author || 'Lead') + (n.source ? ' · ' + n.source : '')) },
        Source: { rich_text: richText(n.source) },
        Status: { rich_text: richText(n.status) },
        Quote: { rich_text: richText(n.quote) },
        Why: { rich_text: richText(n.reasons) }
      };
      if (n.url) props.URL = { url: n.url };
      if (n.score !== '' && isFinite(Number(n.score))) props.Score = { number: Number(n.score) };
      return { parent: { database_id: str(databaseId) }, properties: props };
    });
  }

  /* Optional "Send to Notion": browser -> api.notion.com directly, with the
     user's own token. Never routed through the Shaddai server. */
  function sendToNotion(leads, opts) {
    opts = opts || {};
    var fetchImpl = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchImpl) return Promise.reject(new Error('fetch unavailable'));
    if (!opts.token || !opts.databaseId) {
      return Promise.reject(new Error('Notion token and database id required'));
    }
    var payloads = buildNotionPayloads(leads, opts.databaseId);
    var sent = 0;
    var chain = Promise.resolve();
    payloads.forEach(function (payload) {
      chain = chain.then(function () {
        return fetchImpl('https://api.notion.com/v1/pages', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + opts.token,
            'Notion-Version': '2022-06-28',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }).then(function (res) {
          if (res && res.ok === false) throw new Error('Notion rejected a page (HTTP ' + res.status + ')');
          sent += 1;
        });
      });
    });
    return chain.then(function () { return { sent: sent }; });
  }

  var BACKUP_KIND = 'shaddai-lead-desk-backup';

  /* Whole-desk JSON backup. Secrets are stripped: the Notion token (and any
     key/token/password-shaped setting) never leaves the device in a file. */
  function backupDesk(state, now) {
    state = state || {};
    var settings = {};
    Object.keys(state.settings || {}).forEach(function (k) {
      if (/token|key|secret|password/i.test(k)) return;
      settings[k] = state.settings[k];
    });
    return JSON.stringify({
      kind: BACKUP_KIND,
      version: 1,
      exported_at: (now || new Date()).toISOString(),
      leads: state.leads || [],
      memory: state.memory || [],
      drafts: state.drafts || [],
      runs: state.runs || [],
      settings: settings
    }, null, 2);
  }

  function restoreDesk(json) {
    var data = typeof json === 'string' ? JSON.parse(json) : json;
    if (!data || data.kind !== BACKUP_KIND) throw new Error('Not a Lead Desk backup file');
    if (data.version !== 1) throw new Error('Unsupported backup version: ' + data.version);
    return {
      leads: Array.isArray(data.leads) ? data.leads : [],
      memory: Array.isArray(data.memory) ? data.memory : [],
      drafts: Array.isArray(data.drafts) ? data.drafts : [],
      runs: Array.isArray(data.runs) ? data.runs : [],
      settings: data.settings && typeof data.settings === 'object' ? data.settings : {}
    };
  }

  /* Browser-only download helper (no-op outside a browser). */
  function download(filename, text, mime) {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    return true;
  }

  return {
    COLUMNS: COLUMNS,
    SHEETS_NEW_URL: SHEETS_NEW_URL,
    normalizeLead: normalizeLead,
    guardFormula: guardFormula,
    toCSV: toCSV,
    toTSV: toTSV,
    toMarkdownTable: toMarkdownTable,
    toNotionMarkdown: toNotionMarkdown,
    buildNotionPayloads: buildNotionPayloads,
    sendToNotion: sendToNotion,
    backupDesk: backupDesk,
    restoreDesk: restoreDesk,
    download: download
  };
});
