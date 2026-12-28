'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const sqliteVec = require('sqlite-vec');

const VECTOR_DIM = 384;

function openDb(vaultPath) {
  const cortexDir = path.join(vaultPath, '.cortex');
  fs.mkdirSync(cortexDir, { recursive: true });

  const dbPath = path.join(cortexDir, 'search.db');
  const db = new Database(dbPath);
  // WAL keeps readers (search_vault, recall_related) from blocking on
  // concurrent writers (post-tool-use re-embed, reindex_vault). busy_timeout
  // covers the brief contention window between sqlite-vec writes.
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  sqliteVec.load(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY,
      path TEXT UNIQUE NOT NULL,
      mtime INTEGER NOT NULL,
      hash TEXT NOT NULL,
      title TEXT,
      updated INTEGER NOT NULL
    );
  `);

  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS vec_notes USING vec0(
      embedding float[${VECTOR_DIM}]
    );
  `);

  // Word search. One row per whole note, plus one per passage of about 1,500
  // characters. Passages keep their text so results can quote it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS passages (
      id INTEGER PRIMARY KEY,
      note_id INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS passages_note ON passages(note_id);
    CREATE VIRTUAL TABLE IF NOT EXISTS note_words USING fts5(
      title, body, content='', contentless_delete=1, tokenize='porter unicode61'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS passage_words USING fts5(
      title, body, tokenize='porter unicode61'
    );
  `);

  return db;
}

// Count indexed notes. 0 ⇒ the index has never been built (or was cleared).
function indexCount(db) {
  try {
    return db.prepare('SELECT COUNT(*) AS n FROM notes').get().n;
  } catch {
    return 0;
  }
}

module.exports = {
  openDb,
  VECTOR_DIM,
  indexCount
};
