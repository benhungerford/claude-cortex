'use strict';

// Hub questions and blockers: one reader and one writer for every format a
// project hub uses. The rules live in references/hub-schema.md, and
// hooks/lib/boot-context.py (parse_hub_items) is the Python copy of the reader.
//
// Two formats are supported, and a hub is always written back in its own:
//
//   Table   ## Open Questions & Blockers
//           | # | Question / Blocker | Type | Owner | Status |
//
//   Lists   ## Open Questions
//           - [ ] **OQ-13** · 2026-04-15 · Can we reuse the OAuth flow?
//           ## Active Blockers
//           - **BLK-02** · opened 2026-04-10 · Awaiting API credentials

const HUB_SECTION = '## Open Questions & Blockers';
const TABLE_HEADER = '| # | Question / Blocker | Type | Owner | Status |';
const TABLE_DIVIDER = '|---|-------------------|------|-------|--------|';
const BLOCKER_TYPES = new Set(['Dependency', 'Internal', 'Unknown', 'Blocker']);
const BLOCKER_TYPES_LOWER = new Set([...BLOCKER_TYPES].map((t) => t.toLowerCase()));

function emptyTable() {
  return `${HUB_SECTION}\n${TABLE_HEADER}\n${TABLE_DIVIDER}\n| 1 | | | | Open |\n`;
}

// ── Reading ─────────────────────────────────────────────────────────────────

// "combined" | "questions" | "blockers" | null. Leading emoji are ignored.
function sectionKind(heading) {
  const h = heading.toLowerCase().replace(/^[^a-z]+/, '');
  if (/^(open )?questions? *(&|\/|and) *(active |open )?blockers?\b/.test(h)) return 'combined';
  if (/^(active |current |open )?blockers? *(&|\/|and) *(open )?questions?\b/.test(h)) return 'combined';
  if (/^open questions?\b/.test(h)) return 'questions';
  if (/^(active |current |open )?blockers?\b/.test(h)) return 'blockers';
  return null;
}

function splitCells(line) {
  // "| a | b \| c |" => ["a", "b \| c"]
  return line.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1')
    .split(/(?<!\\)\|/).map((c) => c.trim());
}

function isDivider(line) {
  return /^\s*\|[\s|:-]*-[\s|:-]*$/.test(line);
}

function isRule(line) {
  return /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);
}

function columnMap(headerCells) {
  const find = (re, fallback) => {
    const i = headerCells.findIndex((c) => re.test(c));
    return i === -1 ? fallback : i;
  };
  return {
    question: find(/question|blocker|item|issue/i, 1),
    type: find(/^type$/i, -1),
    owner: find(/^owner$/i, -1),
    status: find(/^status$/i, -1),
    num: find(/^#$/, -1),
    width: headerCells.length,
  };
}

// "Resolved", "✅ Resolved 2026-08-07 — …", "🟢 Done", "**Closed** …"
function statusIsResolved(status) {
  const s = (status || '').trim().toLowerCase();
  const words = s.replace(/^[^a-z]+/, '');
  if (/^(resolved|closed|done|complete|completed|superseded|cancelled|canceled)\b/.test(words)) return true;
  return (s.startsWith('✅') || s.startsWith('🟢')) && !words.startsWith('open');
}

function isPlaceholder(text) {
  return /^[*_(\s]*(none|n\/a|no (open|active|current) (questions|blockers))\b/i.test(text);
}

function listItemIsResolved(text, isBlocker) {
  if (/^(\*\*[A-Z]+-[\w-]+\*\*\s*·?\s*)?~~/.test(text) && !/~~\s*\*\*(re-?framed|reopened)/i.test(text)) return true;
  if (/\*\*\W*(resolved|closed)\b/i.test(text)) return true;
  return isBlocker && /\bresolved \d{4}-\d{2}-\d{2}/i.test(text);
}

// Sections that hold live questions/blockers. A "… Detail" section repeats
// items listed elsewhere, so it only counts when it is the only one.
function findSections(lines) {
  const found = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    if (!/^##? /.test(lines[i])) continue;
    if (current) { current.end = i; current = null; }
    const heading = lines[i].replace(/^#+ /, '').trim();
    const kind = lines[i].startsWith('## ') ? sectionKind(heading) : null;
    if (kind) {
      current = { kind, start: i, end: lines.length, detail: /\bdetails?\b/i.test(heading) };
      found.push(current);
    }
  }
  const main = found.filter((s) => !s.detail);
  return main.length > 0 ? main : found;
}

// Every question/blocker in one section, in file order.
function sectionItems(lines, section) {
  const items = [];
  let cols = null;
  for (let i = section.start + 1; i < section.end; i++) {
    const line = lines[i];
    if (line.trim().startsWith('|')) {
      if (isDivider(line)) continue;
      if (!cols) {
        cols = columnMap(splitCells(line));
        cols.headerLine = i;
        continue;
      }
      const cells = splitCells(line);
      const cell = (k) => (cols[k] === -1 ? '' : cells[cols[k]] || '');
      const type = cell('type');
      const blocker = section.kind === 'blockers' || BLOCKER_TYPES_LOWER.has(type.toLowerCase());
      items.push({
        style: 'table', line: i, end: i + 1, cols,
        id: null, num: cell('num'), text: cell('question'),
        type, owner: cell('owner'), status: cell('status'),
        blocker, open: !statusIsResolved(cell('status')),
      });
      continue;
    }
    cols = null;
    const m = isRule(line) ? null : line.match(/^ ?([-*+]|\d+[.)])\s+(.*)$/);
    if (!m || m[2].trim() === '') continue;
    let text = m[2].trim();
    let style = /\d/.test(m[1]) ? 'numbered' : 'bullet';
    let ticked = false;
    const box = text.match(/^\[([ xX-])\]\s*(.*)$/);
    if (box) {
      style = 'checkbox';
      ticked = box[1] !== ' ';
      text = box[2].trim();
    }
    if (!text || (!box && isPlaceholder(text))) continue;
    const idMatch = text.match(/^(?:~~)?\*\*([A-Z]+-[\w-]+)\*\*/);
    const id = idMatch ? idMatch[1] : null;
    const blocker = section.kind === 'blockers' || /^BLK-/.test(id || '') ||
      (section.kind === 'combined' && /^\W*blocker\b/i.test(text));
    let end = i + 1;
    while (end < section.end && /^(\s{2,}|\t)\S/.test(lines[end])) end++;
    items.push({
      style, line: i, end,
      id, num: style === 'numbered' ? m[1].replace(/\D/g, '') : '',
      text: id ? text.replace(`**${id}**`, id) : text,
      type: '', owner: '', status: '',
      blocker, open: !ticked && !listItemIsResolved(text, blocker),
    });
  }
  return items;
}

function parseHubItems(content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  return findSections(lines)
    .flatMap((s) => sectionItems(lines, s))
    .filter((it) => it.text !== '');
}

// What every reader shows: the open items, split in two.
function readQuestionsAndBlockers(content) {
  const open = parseHubItems(content).filter((it) => it.open);
  return {
    openQuestions: open.filter((it) => !it.blocker).map((it) => it.text),
    blockers: open.filter((it) => it.blocker).map((it) => it.text),
  };
}

// False means "Cortex can't read this hub's questions and blockers", which is
// different from there being none: no section, or only loose sentences in one.
function hubIsReadable(content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const sections = findSections(lines);
  const unread = (s) => sectionItems(lines, s).length === 0 &&
    lines.slice(s.start + 1, s.end).some((l) =>
      l.trim() !== '' && !/^\s*([|>#*_-]|<!--)/.test(l) && !isPlaceholder(l));
  return sections.length > 0 && !sections.some(unread);
}

function parseQuestionBlockerRows(content) {
  return parseHubItems(content)
    .filter((it) => it.style === 'table')
    .map(({ num, text, type, owner, status }) => ({ num, question: text, type, owner, status }));
}

function classifyRows(rows) {
  const openQuestions = [];
  const blockers = [];
  for (const r of rows) {
    if (!r.question || statusIsResolved(r.status)) continue;
    if (BLOCKER_TYPES_LOWER.has((r.type || '').toLowerCase())) blockers.push(r.question);
    else openQuestions.push(r.question);
  }
  return { openQuestions, blockers };
}

// ── Writing ─────────────────────────────────────────────────────────────────

function oneLine(text) {
  return String(text || '').replace(/\s*\n\s*/g, ' ').trim();
}

function tableCell(text) {
  return oneLine(text).replace(/(?<!\\)\|/g, '\\|');
}

function serializeRow({ num, question, type, owner, status }) {
  return `| ${num} | ${question || ''} | ${type || ''} | ${owner || ''} | ${status || 'Open'} |`;
}

// Insert the section (with header + divider) before the footer or at end.
function insertSection(content, rowLine) {
  const block = `${HUB_SECTION}\n${TABLE_HEADER}\n${TABLE_DIVIDER}\n${rowLine}\n`;
  const footerIdx = content.lastIndexOf('\n---\n');
  if (footerIdx !== -1) {
    return content.slice(0, footerIdx) + `\n\n${block}` + content.slice(footerIdx + 1);
  }
  return `${content.trimEnd()}\n\n${block}`;
}

// Next OQ-/BLK- number in the whole hub (resolved ones included), padded the
// way the hub already pads.
function nextId(content, prefix) {
  const nums = [...content.matchAll(new RegExp(`\\*\\*${prefix}-(\\d+)\\*\\*`, 'g'))].map((m) => m[1]);
  const next = String(Math.max(0, ...nums.map(Number)) + 1);
  const pad = nums.length === 0 || nums.some((n) => n.startsWith('0'));
  return `${prefix}-${pad ? next.padStart(2, '0') : next}`;
}

// The footer is a rule followed by nothing but one line of links.
function footerLine(lines, section) {
  for (let i = section.start + 1; i < section.end; i++) {
    if (!isRule(lines[i])) continue;
    let j = i + 1;
    while (j < section.end && lines[j].trim() === '') j++;
    if (j >= section.end || /^[*_]+(related|project|see also)\b/i.test(lines[j].trim())) return i;
  }
  return section.end;
}

function listLine(content, items, { question, owner, isBlocker, today }) {
  const text = oneLine(question);
  if (isBlocker) {
    const who = owner ? `attributable-to: ${oneLine(owner)} · ` : '';
    return `- **${nextId(content, 'BLK')}** · opened ${today} · ${who}${text}`;
  }
  const suffix = owner ? `${text} (${oneLine(owner)})` : text;
  const last = items[items.length - 1];
  if (last && last.style === 'numbered') {
    return `${Math.max(...items.map((it) => Number(it.num) || 0)) + 1}. ${suffix}`;
  }
  if (last && last.style === 'bullet' && !last.id) return `- ${suffix}`;
  return `- [ ] **${nextId(content, 'OQ')}** · ${today} · ${suffix}`;
}

function addToTable(lines, section, items, args) {
  const rows = items.filter((it) => it.style === 'table');
  let headerLine = -1;
  for (let i = section.start + 1; i < section.end; i++) {
    if (lines[i].trim().startsWith('|')) { headerLine = i; break; }
  }
  const cols = columnMap(splitCells(lines[headerLine]));
  let after = headerLine;
  while (after + 1 < section.end && lines[after + 1].trim().startsWith('|')) after++;

  const cells = new Array(cols.width).fill('');
  const set = (k, v) => { if (cols[k] !== -1) cells[cols[k]] = v; };
  const used = rows.filter((r) => r.text !== '').map((r) => Number(r.num) || 0);
  set('num', String(Math.max(0, ...used) + 1));
  set('question', tableCell(args.question));
  set('type', tableCell(args.type));
  set('owner', tableCell(args.owner));
  set('status', 'Open');
  lines.splice(after + 1, 0, `| ${cells.join(' | ')} |`);

  // The scaffold's blank row has done its job.
  const blank = rows.find((r) => r.text === '' && r.line <= after);
  if (blank) lines.splice(blank.line, 1);
}

function addToList(lines, section, items, newLine) {
  const footer = footerLine(lines, section);
  const before = items.filter((it) => it.line < footer);
  if (before.length > 0) {
    lines.splice(before[before.length - 1].end, 0, newLine);
    return;
  }
  // Empty section: take the place of a "None." line, or go under the heading.
  for (let i = section.start + 1; i < footer; i++) {
    if (isPlaceholder(lines[i].replace(/^\s*[-*+]\s+/, ''))) { lines[i] = newLine; return; }
  }
  const next = lines[section.start + 1];
  const block = next !== undefined && next.trim() === '' ? ['', newLine] : [newLine];
  if (next !== undefined && next.trim() !== '') block.push('');
  lines.splice(section.start + 1, 0, ...block);
}

function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Add one open question or blocker, in the section and format the hub uses.
function addRow(content, { question, type = 'Question', owner = '', today = localDate() }) {
  const lines = content.split('\n');
  const sections = findSections(lines);
  const isBlocker = BLOCKER_TYPES_LOWER.has(type.toLowerCase());

  if (sections.length === 0) {
    return insertSection(content, serializeRow({
      num: '1', question: tableCell(question), type: tableCell(type), owner: tableCell(owner), status: 'Open',
    }));
  }

  const hasTable = (s) => lines.slice(s.start + 1, s.end).some(isDivider);
  const typed = (s) => sectionItems(lines, s).some((it) => it.style === 'table' && it.cols.type !== -1);
  const target = sections.find((s) => s.kind === (isBlocker ? 'blockers' : 'questions')) ||
    sections.find((s) => s.kind === 'combined') ||
    (isBlocker ? sections.find((s) => s.kind === 'questions' && typed(s)) : undefined);

  if (!target) {
    // The hub keeps separate lists but lacks this one: start it next door.
    const near = sections[sections.length - 1];
    const line = listLine(content, [], { question, owner, isBlocker, today });
    let at = footerLine(lines, near);
    while (at > near.start + 1 && lines[at - 1].trim() === '') at--;
    lines.splice(at, 0, '', isBlocker ? '## Active Blockers' : '## Open Questions', '', line);
    if (lines[at + 4] !== undefined && lines[at + 4].trim() !== '') lines.splice(at + 4, 0, '');
    return lines.join('\n');
  }

  const items = sectionItems(lines, target);
  if (hasTable(target)) {
    addToTable(lines, target, items, { question, type, owner });
  } else {
    addToList(lines, target, items, listLine(content, items, { question, owner, isBlocker, today }));
  }
  return lines.join('\n');
}

// Close one open item. A checkbox question is ticked and keeps its answer; a
// table row, a blocker or a plain bullet is removed.
function resolveRow(content, text, { resolution = '', today = localDate() } = {}) {
  const lines = content.split('\n');
  const wanted = text.trim().toLowerCase();
  const open = findSections(lines)
    .flatMap((s) => sectionItems(lines, s))
    .filter((it) => it.text !== '' && it.open);

  let matches = open.filter((it) => (it.id || '').toLowerCase() === wanted || it.text.toLowerCase() === wanted);
  if (matches.length === 0 && !/^(oq|blk)-\d+$/.test(wanted)) {
    matches = open.filter((it) => it.text.toLowerCase().includes(wanted));
  }
  if (matches.length === 0) return { notFound: true };
  if (matches.length > 1) return { error: 'ambiguous', candidates: matches.map((m) => m.text) };

  const [item] = matches;
  if (item.style === 'checkbox' && !item.blocker) {
    const note = resolution ? `: ${oneLine(resolution)}` : '';
    lines[item.line] = `${lines[item.line].replace('[ ]', '[x]').trimEnd()} (resolved ${today}${note})`;
    return { content: lines.join('\n'), closed: item.text, ticked: true };
  }
  lines.splice(item.line, item.end - item.line);
  return { content: lines.join('\n'), removed: item.text, closed: item.text, ticked: false };
}

// ── Legacy migration ────────────────────────────────────────────────────────
// Old hubs (and the old scaffold) used "## Open Questions" + "## Blockers"
// checkbox lists. Convert them to the canonical pipe-table.

// Remove a "## <name>" section; return { body, items } where items are the
// raw checkbox item strings found inside it.
function spliceSection(body, name) {
  const lines = body.split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === `## ${name}`) { start = i; break; }
  }
  if (start === -1) return { body, items: [] };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) { end = i; break; }
  }
  const items = [];
  for (let i = start + 1; i < end; i++) {
    const m = lines[i].match(/^- \[([ xX])\]\s*(.*)$/);
    if (m) items.push({ checked: m[1].toLowerCase() === 'x', text: m[2].trim() });
  }
  lines.splice(start, end - start);
  return { body: lines.join('\n'), items };
}

function legacyItemToRow(item, defaultType, num) {
  let question = item.text;
  let status = item.checked ? 'Resolved' : 'Open';
  const resolvedSplit = question.split(/\s+—\s+Resolved:/);
  if (resolvedSplit.length > 1) {
    question = resolvedSplit[0].trim();
    status = 'Resolved';
  }
  return { num: String(num), question, type: defaultType, owner: '', status };
}

function migrateBodyToCanonical(body) {
  if (body.includes(HUB_SECTION)) return { body, changed: false };
  // Lists with OQ-/BLK- ids are a supported format, not a legacy one.
  if (parseHubItems(body).some((it) => it.id)) return { body, changed: false };

  let working = body;
  const oq = spliceSection(working, 'Open Questions');
  working = oq.body;
  const bl = spliceSection(working, 'Blockers');
  working = bl.body;

  if (oq.items.length === 0 && bl.items.length === 0) {
    // Nothing legacy to migrate and no canonical section: add an empty table.
    return { body: insertSection(working, '| 1 | | | | Open |'), changed: working !== body || true };
  }

  let n = 0;
  const rows = [
    ...oq.items.map((it) => legacyItemToRow(it, 'Question', ++n)),
    ...bl.items.map((it) => legacyItemToRow(it, 'Dependency', ++n)),
  ];
  const rowLines = rows.map(serializeRow).join('\n');
  const withSection = insertSection(working, rowLines);
  return { body: withSection, changed: true };
}

module.exports = {
  HUB_SECTION,
  TABLE_HEADER,
  TABLE_DIVIDER,
  BLOCKER_TYPES,
  isBlockerType: (type) => BLOCKER_TYPES_LOWER.has(String(type || '').toLowerCase()),
  emptyTable,
  parseHubItems,
  readQuestionsAndBlockers,
  hubIsReadable,
  parseQuestionBlockerRows,
  classifyRows,
  serializeRow,
  addRow,
  resolveRow,
  migrateBodyToCanonical,
};
