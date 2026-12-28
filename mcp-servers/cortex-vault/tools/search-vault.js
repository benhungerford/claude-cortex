'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { getVaultPath } = require('../lib/vault-path.js');
const { openDb } = require('../lib/search-db.js');
const { embedWithTimeout } = require('../lib/embeddings.js');
const { searchWords, queryWords } = require('../lib/word-search.js');
const {
  parseFrontmatter,
  projectSegment,
  buildScopeMatcher,
  refreshIndex
} = require('../lib/indexer.js');

const SNIPPET_LEN = 200;

// When is there no answer? Return nothing unless one leading passage holds most
// of the question's words, or some note is close enough in meaning. Both cutoffs
// come from the audit questions; rerun eval/search.js after changing either.
const MIN_WORD_COVERAGE = 0.7;
const MIN_MEANING = 0.425;
// A note this close in meaning takes the last place when no word search found it.
const STRONG_MEANING = 0.5;

const clean = (text) => text.replace(/\s+/g, ' ').trim();
const clip = (text) => (text.length > SNIPPET_LEN ? text.slice(0, SNIPPET_LEN) + '…' : text);

// The matching words in context, or the start of the note for a meaning match.
function buildSnippet(db, vaultPath, hit, wordsQuery) {
  if (hit.passageId && wordsQuery) {
    const row = db.prepare(
      `SELECT snippet(passage_words, 1, '', '', '…', 40) AS text
       FROM passage_words WHERE passage_words MATCH ? AND rowid = ?`
    ).get(wordsQuery, BigInt(hit.passageId));
    if (row) return clean(row.text);
  }
  try {
    const content = fs.readFileSync(path.join(vaultPath, hit.path), 'utf8');
    return clip(clean(parseFrontmatter(content).body.replace(/^#+\s+.*$/m, '')));
  } catch {
    return '';
  }
}

function resolveIncludePaths(args) {
  const out = [];
  if (Array.isArray(args.include_paths)) out.push(...args.include_paths);
  else if (typeof args.include_paths === 'string' && args.include_paths) out.push(args.include_paths);
  if (Array.isArray(args.scope)) out.push(...args.scope);
  else if (typeof args.scope === 'string' && args.scope) out.push(args.scope);
  return out;
}

async function handler(args, vaultOverride) {
  const { query, limit = 5 } = args;

  if (!query || typeof query !== 'string' || query.trim().length === 0) {
    return {
      content: [{ type: 'text', text: 'query is required (non-empty string)' }],
      isError: true
    };
  }

  const k = Math.max(1, Math.min(50, Number(limit) || 5));
  // An explicit min_score is a floor on every result, in place of the cutoffs.
  const floor =
    args.min_score === undefined || args.min_score === null
      ? null
      : Math.max(0, Math.min(1, Number(args.min_score)));
  const includePaths = resolveIncludePaths(args);
  const inScope = buildScopeMatcher(includePaths);

  const vault = vaultOverride || getVaultPath();
  if (!vault) {
    return {
      content: [{ type: 'text', text: 'Vault path not configured.' }],
      isError: true
    };
  }

  const db = openDb(vault);

  try {
    const freshness = await refreshIndex(vault, db);
    if (freshness.empty) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                query,
                count: 0,
                results: [],
                index_empty: true,
                note: 'Search index is empty — run /cortex-index to build it.'
              },
              null,
              2
            )
          }
        ]
      };
    }

    // Exact words first.
    const words = searchWords(db, query, { inScope });

    // Then meaning. Without the model, word search still answers.
    const { vector } = await embedWithTimeout(query);
    const meaning = vector
      ? db
          .prepare(
            `SELECT n.id AS id, n.path AS path, n.title AS title, v.distance AS distance
             FROM vec_notes v
             JOIN notes n ON n.id = v.rowid
             WHERE v.embedding MATCH ? AND v.k = ?
             ORDER BY v.distance`
          )
          .all(vector, includePaths.length > 0 ? 4096 : 50)
          .filter((r) => inScope(r.path))
          .map((r) => ({ ...r, score: 1 - r.distance / 2 }))
      : [];
    const scoreOf = (id) => {
      if (!vector) return null;
      const row = db
        .prepare('SELECT vec_distance_l2(embedding, ?) AS d FROM vec_notes WHERE rowid = ?')
        .get(vector, BigInt(id));
      return row ? 1 - row.d / 2 : null;
    };

    const closest = meaning[0];
    const answerable = floor !== null || words.coverage >= MIN_WORD_COVERAGE ||
      (closest !== undefined && closest.score >= MIN_MEANING);

    let hits = [];
    if (answerable) {
      const minMeaning = floor === null ? MIN_MEANING : floor;
      const seen = new Set(words.hits.map((h) => h.id));
      hits = [
        ...words.hits.map((h) => ({ ...h, match: 'words' })),
        ...meaning
          .filter((h) => !seen.has(h.id) && h.score >= minMeaning)
          .map((h) => ({ ...h, match: 'meaning' }))
      ].map((h) => ({ ...h, score: h.score === undefined ? scoreOf(h.id) : h.score }));
      if (floor !== null) hits = hits.filter((h) => h.score !== null && h.score >= floor);

      const top = hits.slice(0, k);
      if (k > 1 && closest && closest.score >= STRONG_MEANING && !top.some((h) => h.id === closest.id)) {
        top[Math.min(top.length, k - 1)] = { ...closest, match: 'meaning' };
      }
      hits = top;
    }

    const wordsQuery = queryWords(query).map((w) => `"${w}"`).join(' OR ');
    const results = hits.map((h) => ({
      path: h.path,
      project: projectSegment(h.path), // W2.3 — attribution
      title: h.title,
      match: h.match,
      score: h.score === null ? null : Number(h.score.toFixed(4)),
      snippet: buildSnippet(db, vault, h, wordsQuery)
    }));

    const payload = { query, count: results.length, results };
    if (floor !== null) payload.min_score = floor;
    if (includePaths.length > 0) payload.scope = includePaths;
    if (!vector) payload.meaning_unavailable = true;
    if (freshness.healed) {
      payload.index_refreshed = true;
    } else if (freshness.stale) {
      payload.index_stale = true;
      payload.note = 'Search index may be stale — run /cortex-index to refresh.';
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }]
    };
  } finally {
    db.close();
  }
}

module.exports = {
  name: 'search_vault',
  description:
    'Search the whole vault by exact words first, then by meaning. Returns the best notes with the matching text, or nothing when the vault does not seem to cover the question. Use when the user asks to find something and you do not know exactly where it lives. Keep names and unusual words from the question in the query. Use include_paths/scope to restrict to a project subtree.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Natural-language query describing what you want to find.'
      },
      limit: {
        type: 'number',
        description: 'Max results to return (default 5, max 50).',
        default: 5
      },
      include_paths: {
        type: 'array',
        items: { type: 'string' },
        description: 'Vault-relative path prefixes to restrict results to (scope). Empty = whole vault.',
        default: []
      },
      scope: {
        type: 'string',
        description: 'Convenience alias for a single include_paths prefix (e.g. a project\'s vault-relative path).'
      },
      min_score: {
        type: 'number',
        description: 'Optional floor (0–1) on how close in meaning every result must be. Leave it out to use the built-in cutoffs.'
      }
    },
    required: ['query']
  },
  handler
};
