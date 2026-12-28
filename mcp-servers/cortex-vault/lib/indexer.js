'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { openDb, indexCount } = require('./search-db.js');
const { splitPassages, pathWords } = require('./word-search.js');
const { embed } = require('./embeddings.js');

const EXCLUDED_DIRS = new Set(['_Templates', 'Archives', '.cortex', 'node_modules']);

function isExcludedPath(relPath) {
  const parts = relPath.split(path.sep);
  for (const p of parts) {
    if (!p) continue;
    if (p.startsWith('.')) return true; // hidden dirs/files
    if (EXCLUDED_DIRS.has(p)) return true;
  }
  return false;
}

function walk(rootDir, relDir = '') {
  const out = [];
  const full = path.join(rootDir, relDir);
  let entries;
  try {
    entries = fs.readdirSync(full, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = relDir ? path.join(relDir, e.name) : e.name;
    if (isExcludedPath(rel)) continue;
    if (e.isDirectory()) {
      out.push(...walk(rootDir, rel));
    } else if (e.isFile() && e.name.endsWith('.md')) {
      out.push(rel);
    }
  }
  return out;
}

function hashContent(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function parseFrontmatter(text) {
  if (!text.startsWith('---')) return { frontmatter: null, body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { frontmatter: null, body: text };
  const frontmatter = text.slice(3, end).trim();
  const body = text.slice(end + 4).replace(/^\r?\n/, '');
  return { frontmatter, body };
}

function extractTitle(frontmatter, body, filePath) {
  if (frontmatter) {
    const m = frontmatter.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (m) return m[1].trim();
  }
  const h1 = body.match(/^#\s+(.+)$/m);
  if (h1) return h1[1].trim();
  return path.basename(filePath, '.md');
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

// W2.3 — attribution. Derive a coarse "project" label from a vault-relative
// path: the first non-empty path segment (e.g. "Work/FKT/auth.md" -> "Work",
// "FKT/auth.md" -> "FKT"). Used to tag recall/search results so hints can read
// "Worth knowing (FKT): [[...]]". Returns '' for top-level files.
function projectSegment(relPath) {
  if (!relPath || typeof relPath !== 'string') return '';
  const parts = toPosix(relPath).split('/').filter(Boolean);
  return parts.length > 1 ? parts[0] : '';
}

// W2.3 — scope filter. A result is in-scope when its path is under any of the
// include_paths prefixes (vault-relative, '/'-normalized). Empty includes ⇒
// everything is in scope. Prefix match is segment-aware so "Work" does not
// match "Workshop".
function buildScopeMatcher(includePaths) {
  const prefixes = (Array.isArray(includePaths) ? includePaths : [])
    .map((p) => toPosix(String(p)).replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  if (prefixes.length === 0) return () => true;
  return (relPath) => {
    const norm = toPosix(String(relPath));
    return prefixes.some(
      (pre) => norm === pre || norm.startsWith(pre + '/')
    );
  };
}

function deleteNote(db, id) {
  const rowid = BigInt(id);
  db.prepare('DELETE FROM vec_notes WHERE rowid=?').run(rowid);
  deleteWords(db, id);
  db.prepare('DELETE FROM notes WHERE id=?').run(id);
}

function deleteWords(db, id) {
  db.prepare('DELETE FROM note_words WHERE rowid=?').run(BigInt(id));
  db.prepare('DELETE FROM passage_words WHERE rowid IN (SELECT id FROM passages WHERE note_id=?)').run(id);
  db.prepare('DELETE FROM passages WHERE note_id=?').run(id);
}

function writeWords(db, id, relPath, content) {
  deleteWords(db, id);
  const title = pathWords(toPosix(relPath));
  db.prepare('INSERT INTO note_words(rowid, title, body) VALUES (?, ?, ?)').run(BigInt(id), title, content);
  const addPassage = db.prepare('INSERT INTO passages(note_id) VALUES (?)');
  const addWords = db.prepare('INSERT INTO passage_words(rowid, title, body) VALUES (?, ?, ?)');
  for (const text of splitPassages(content)) {
    addWords.run(BigInt(addPassage.run(id).lastInsertRowid), title, text);
  }
}

async function upsertNote(db, vaultPath, relPath, stat, content) {
  const { frontmatter, body } = parseFrontmatter(content);
  const title = extractTitle(frontmatter, body, relPath);
  const hash = hashContent(content);

  const existing = db
    .prepare('SELECT id, hash FROM notes WHERE path=?')
    .get(toPosix(relPath));

  if (existing && existing.hash === hash) {
    // Same text. Record the new mtime so it isn't re-read next time, and add
    // the words if this index was built before word search existed.
    const hasWords = db.prepare('SELECT 1 FROM passages WHERE note_id=? LIMIT 1').get(existing.id);
    db.transaction(() => {
      db.prepare('UPDATE notes SET mtime=? WHERE id=?').run(stat.mtimeMs, existing.id);
      if (!hasWords) writeWords(db, existing.id, relPath, content);
    })();
    return hasWords ? 'skipped' : 'indexed';
  }

  const embedInput = body.trim().length > 0 ? body : title;
  const vector = await embed(embedInput);

  db.transaction(() => {
    const now = Date.now();
    // Re-read the row: another process may have indexed it during the embed.
    const row = db.prepare('SELECT id FROM notes WHERE path=?').get(toPosix(relPath));
    let id;
    if (row) {
      id = row.id;
      db.prepare(
        'UPDATE notes SET mtime=?, hash=?, title=?, updated=? WHERE id=?'
      ).run(stat.mtimeMs, hash, title, now, id);
      db.prepare('DELETE FROM vec_notes WHERE rowid=?').run(BigInt(id));
    } else {
      const info = db
        .prepare(
          'INSERT INTO notes(path, mtime, hash, title, updated) VALUES (?, ?, ?, ?, ?)'
        )
        .run(toPosix(relPath), stat.mtimeMs, hash, title, now);
      id = Number(info.lastInsertRowid);
    }
    db.prepare('INSERT INTO vec_notes(rowid, embedding) VALUES (?, ?)').run(BigInt(id), vector);
    writeWords(db, id, relPath, content);
  }).immediate();

  return 'indexed';
}

async function indexVault(vaultPath, opts = {}) {
  const onProgress = opts.onProgress || (() => {});
  const start = Date.now();
  const db = openDb(vaultPath);

  try {
    const files = walk(vaultPath);
    const seen = new Set();
    let indexed = 0;
    let skipped = 0;

    for (const relPath of files) {
      const abs = path.join(vaultPath, relPath);
      let stat;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      const content = fs.readFileSync(abs, 'utf8');
      const status = await upsertNote(db, vaultPath, relPath, stat, content);
      if (status === 'indexed') indexed++;
      else skipped++;
      seen.add(toPosix(relPath));
      onProgress({ file: relPath, status });
    }

    // Remove rows for files that no longer exist
    const allPaths = db.prepare('SELECT id, path FROM notes').all();
    let removed = 0;
    for (const row of allPaths) {
      if (!seen.has(row.path)) {
        db.transaction(() => deleteNote(db, row.id))();
        removed++;
      }
    }

    return { indexed, skipped, removed, elapsed_ms: Date.now() - start };
  } finally {
    db.close();
  }
}

async function indexOne(vaultPath, relPath) {
  const normalized = toPosix(relPath);
  if (isExcludedPath(normalized)) {
    return { status: 'skipped-excluded', path: normalized };
  }
  if (!normalized.endsWith('.md')) {
    return { status: 'skipped-not-markdown', path: normalized };
  }

  const db = openDb(vaultPath);
  try {
    const abs = path.join(vaultPath, normalized);
    if (!fs.existsSync(abs)) {
      const row = db.prepare('SELECT id FROM notes WHERE path=?').get(normalized);
      if (row) {
        db.transaction(() => deleteNote(db, row.id))();
        return { status: 'removed', path: normalized };
      }
      return { status: 'missing', path: normalized };
    }
    const stat = fs.statSync(abs);
    const content = fs.readFileSync(abs, 'utf8');
    const status = await upsertNote(db, vaultPath, normalized, stat, content);
    return { status, path: normalized };
  } finally {
    db.close();
  }
}

// What changed on disk since each note was indexed. Compares every note's own
// mtime, so edits made by hand in Obsidian count too.
function findChanges(vaultPath, db) {
  const known = new Map(
    db.prepare(`SELECT id, path, mtime,
        EXISTS (SELECT 1 FROM passages p WHERE p.note_id = notes.id) AS has_words
      FROM notes`).all().map((r) => [r.path, r])
  );
  const changed = [];
  for (const relPath of walk(vaultPath)) {
    const key = toPosix(relPath);
    const row = known.get(key);
    known.delete(key);
    let stat;
    try {
      stat = fs.statSync(path.join(vaultPath, relPath));
    } catch {
      continue;
    }
    if (!row || row.mtime !== stat.mtimeMs || !row.has_words) changed.push({ relPath, stat });
  }
  return { changed, removed: [...known.values()] };
}

function autoReindexDisabled() {
  return ['1', 'true', 'yes'].includes(process.env.CORTEX_NO_AUTO_REINDEX);
}

// Bring the index up to date before a search. Returns { empty } when it was
// never built, { healed } when it was refreshed, { stale } when it is behind
// and refreshing is off or failed. Set CORTEX_NO_AUTO_REINDEX=1 to turn it off.
async function refreshIndex(vaultPath, db) {
  if (indexCount(db) === 0) return { empty: true };
  const { changed, removed } = findChanges(vaultPath, db);
  if (changed.length === 0 && removed.length === 0) return {};
  if (autoReindexDisabled()) return { stale: true };
  try {
    for (const { relPath, stat } of changed) {
      const content = fs.readFileSync(path.join(vaultPath, relPath), 'utf8');
      await upsertNote(db, vaultPath, relPath, stat, content);
    }
    for (const row of removed) db.transaction(() => deleteNote(db, row.id))();
    return { healed: true };
  } catch (e) {
    process.stderr.write(`[cortex-vault] auto-reindex skipped: ${e.message}\n`);
    return { stale: true };
  }
}

module.exports = {
  indexVault,
  indexOne,
  refreshIndex,
  isExcludedPath,
  parseFrontmatter,
  extractTitle,
  projectSegment,
  buildScopeMatcher,
  toPosix
};
