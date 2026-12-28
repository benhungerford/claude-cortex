'use strict';

const path = require('node:path');
const { readFile, appendFile, updateFileAtomic } = require('./file-ops.js');

// Single source of truth for vault changelog format.
//
// All writers — MCP tools, the post-tool-use hook, reindex-one — produce
// entries via formatChangelogEntry so the line shape stays in lockstep.
// Drift here breaks downstream parsers (boot-context.py recent_activity,
// check-dormant-features session counter, the cortex-status read flow).

const VALID_ACTIONS = [
  'CREATED', 'MOVED', 'RENAMED', 'TAGGED', 'UPDATED', 'LINKED',
  'PULLED', 'ARCHIVED', 'SKIPPED', 'UNKNOWN', 'MEMORY_UPDATED',
  'MOC_UPDATED', 'STATUS_CHANGED', 'INDEX_FAILED'
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTimestamp(date) {
  return (
    `${date.getFullYear()}-` +
    `${pad2(date.getMonth() + 1)}-` +
    `${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:` +
    `${pad2(date.getMinutes())}`
  );
}

// Build a single changelog line. The trailing newline is the caller's
// responsibility (appendFile adds one if missing).
//
// {action, file, dest, note, automated?} — automated=true tags the entry
// as `[auto]` so humans can distinguish hook-driven entries from skill
// captures.
function formatChangelogEntry({ action, file, dest, note, automated = false, timestamp = new Date() }) {
  if (!VALID_ACTIONS.includes(action)) {
    throw new Error(`Invalid changelog action "${action}". Must be one of: ${VALID_ACTIONS.join(', ')}`);
  }
  const tag = automated ? ' [auto]' : '';
  return `[${formatTimestamp(timestamp)}] ${action}${tag} | FILE: ${file} | DEST: ${dest} | NOTE: ${note}`;
}

const REPEAT_WINDOW_MS = 30 * 60 * 1000;
const LINE = /^\[(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)\] ([A-Z_]+)( \[auto\])? \| FILE: (.*?) \| DEST: (.*?) \| NOTE: /;

function recentLines(content, now) {
  const lines = content.split('\n');
  const out = [];
  // Entries are in time order, so the last few hundred cover the window.
  for (let i = Math.max(0, lines.length - 500); i < lines.length; i++) {
    const m = lines[i].match(LINE);
    if (!m) continue;
    const at = new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    if (Math.abs(now.getTime() - at) > REPEAT_WINDOW_MS) continue;
    out.push({ index: i, action: m[6], auto: Boolean(m[7]), file: m[8], dest: m[9] });
  }
  return { lines, recent: out };
}

// "Work/P", "Work/P/" and "Work/P/Note.md" all name the same place.
function sameFile(line, file, dest) {
  const folder = (d) => {
    const clean = String(d || '').replace(/^\/+|\/+$/g, '');
    return clean === file || clean.endsWith(`/${file}`) ? clean.slice(0, -file.length).replace(/\/$/, '') : clean;
  };
  return line.file === file && folder(line.dest) === folder(dest);
}

const EDITS = new Set(['CREATED', 'UPDATED', 'TAGGED']);

// Add one entry without repeating a file's edit within 30 minutes. An automatic
// line is skipped when any entry already covers the edit. A described entry
// takes the place of the automatic line for the same edit. Returns false when
// nothing was written.
function logChange(vaultPath, { action, file, dest, note, automated = false, timestamp = new Date() }) {
  const entry = formatChangelogEntry({ action, file, dest, note, automated, timestamp });
  const changelog = path.join(vaultPath, '_changelog.txt');
  const sameEdits = (content) => {
    const { lines, recent } = recentLines(content || '', timestamp);
    return { lines, same: recent.filter((l) => EDITS.has(l.action) && sameFile(l, file, dest)) };
  };
  // An automatic CREATED line stays when the described entry is only an update.
  const replaced = (same) => same.filter((l) => l.auto && (l.action === action || l.action !== 'CREATED'));

  if (EDITS.has(action)) {
    const { same } = sameEdits(readFile(changelog));
    if (automated && same.some((l) => l.action === action || action !== 'CREATED')) return false;
    if (!automated && replaced(same).length > 0) {
      updateFileAtomic(changelog, (content) => {
        const now = sameEdits(content);
        const drop = new Set(replaced(now.same).map((l) => l.index));
        const kept = now.lines.filter((_, i) => !drop.has(i)).join('\n');
        return `${kept}${kept === '' || kept.endsWith('\n') ? '' : '\n'}${entry}\n`;
      }, { retries: 3 });
      return true;
    }
  }
  appendFile(changelog, entry);
  return true;
}

module.exports = {
  logChange,
  VALID_ACTIONS,
  formatTimestamp,
  formatChangelogEntry
};
