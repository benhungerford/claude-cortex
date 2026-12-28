'use strict';

// Exact-word search over the vault (SQLite FTS5, ranked with BM25).
//
// Two rankings are mixed: whole notes, which favour a note that is about the
// question, and passages, which favour a note that answers it in one place.

const PASSAGE_CHARS = 1500;
const RANK_DEPTH = 400;

const STOPWORDS = new Set((
  'a an the is are was were be been being am do does did done to of in on for with and or that ' +
  'this these those it its my mine our ours i we me you your they them their he she his her ' +
  'who whom whose what which why when where how from by at as us so can could will would should ' +
  'may might must any some just only still not no but if than then there here have has had having ' +
  'get gets getting got s t re ve ll d m don didn doesn isn wasn couldn wouldn shouldn won aren ' +
  'every all about into over out up down off once very really go goes going'
).split(' '));

// Letters and digits of any script, matching FTS5's unicode61 tokenizer.
function queryWords(query) {
  const all = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const unique = [...new Set(all)];
  const useful = unique.filter((w) => !STOPWORDS.has(w));
  return useful.length > 0 ? useful : unique;
}

function pathWords(relPath) {
  return relPath.replace(/\.md$/, '').replace(/[/_—-]/g, ' ');
}

// Split on headings, blank lines, list items and table rows, then pack the
// pieces into passages. A long unbroken paragraph is cut at a space.
function splitPassages(text, max = PASSAGE_CHARS) {
  const out = [];
  let current = '';
  const flush = () => { if (current.trim()) out.push(current); current = ''; };
  for (let piece of text.split(/\n(?=#|\n|- |\|)/)) {
    if (current.length + piece.length > max) flush();
    while (piece.length > max) {
      const space = piece.lastIndexOf(' ', max);
      const cut = space > 0 ? space : max;
      out.push(piece.slice(0, cut));
      piece = piece.slice(cut);
    }
    current += `\n${piece}`;
  }
  flush();
  return out.length > 0 ? out : [text];
}

const quote = (word) => `"${word.replace(/"/g, '""')}"`;
const anyOf = (words) => words.map(quote).join(' OR ');

// How much each word narrows things down. A word no note contains weighs as much
// as the rarest one, so a question about something absent gets a low coverage.
function wordWeights(db, words) {
  const total = db.prepare('SELECT COUNT(*) AS n FROM notes').get().n;
  const count = db.prepare('SELECT COUNT(*) AS n FROM note_words WHERE note_words MATCH ?');
  return new Map(words.map((w) => {
    const n = Math.max(1, count.get(quote(w)).n);
    return [w, Math.log((total - n + 0.5) / (n + 0.5) + 1)];
  }));
}

function coverage(db, passageId, weights) {
  const has = db.prepare('SELECT 1 FROM passage_words WHERE passage_words MATCH ? AND rowid = ?');
  let matched = 0;
  let total = 0;
  for (const [word, weight] of weights) {
    total += weight;
    if (has.get(quote(word), BigInt(passageId))) matched += weight;
  }
  return total > 0 ? matched / total : 0;
}

// Returns { hits: [{ id, path, title, passageId }], coverage }, best first.
// coverage (0 to 1) is the largest share of the question's words, weighted by
// how rare they are, that one leading passage contains.
function searchWords(db, query, { limit = 50, inScope = () => true } = {}) {
  const words = queryWords(query);
  if (words.length === 0) return { hits: [], coverage: 0 };
  const match = anyOf(words);

  const byPassage = new Map();
  const passageRows = db.prepare(`
    SELECT p.note_id AS id, passage_words.rowid AS passageId, n.path AS path, n.title AS title
    FROM passage_words
    JOIN passages p ON p.id = passage_words.rowid
    JOIN notes n ON n.id = p.note_id
    WHERE passage_words MATCH ? ORDER BY bm25(passage_words, 1, 1)`);
  for (const row of passageRows.iterate(match)) {
    if (byPassage.has(row.id) || !inScope(row.path)) continue;
    byPassage.set(row.id, row);
    if (byPassage.size >= RANK_DEPTH) break;
  }

  const byNote = [];
  const noteRows = db.prepare(`
    SELECT n.id AS id, n.path AS path, n.title AS title
    FROM note_words JOIN notes n ON n.id = note_words.rowid
    WHERE note_words MATCH ? ORDER BY bm25(note_words, 5, 1)`);
  for (const row of noteRows.iterate(match)) {
    if (!inScope(row.path)) continue;
    byNote.push(row);
    if (byNote.length >= limit) break;
  }

  // Take turns: best passage, best note, second-best passage, …
  const passages = [...byPassage.values()];
  const hits = new Map();
  for (let i = 0; i < limit && hits.size < limit; i++) {
    for (const row of [passages[i], byNote[i]]) {
      if (!row || hits.has(row.id) || hits.size >= limit) continue;
      hits.set(row.id, { ...row, passageId: (byPassage.get(row.id) || {}).passageId || null });
    }
  }

  const weights = wordWeights(db, words);
  const best = Math.max(0, ...passages.slice(0, 5).map((p) => coverage(db, p.passageId, weights)));
  return { hits: [...hits.values()], coverage: best };
}

module.exports = { searchWords, splitPassages, queryWords, pathWords };
