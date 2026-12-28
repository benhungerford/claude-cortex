'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { indexVault, refreshIndex } = require('../lib/indexer.js');
const { openDb } = require('../lib/search-db.js');
const { splitPassages, queryWords } = require('../lib/word-search.js');
const searchVault = require('../tools/search-vault.js');

const FILLER = 'We walked through the template and nobody asked for changes. '.repeat(120);

function write(vault, rel, text) {
  const abs = path.join(vault, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

describe('word search', { timeout: 180_000 }, () => {
  let vault;
  const search = async (query, extra = {}) =>
    JSON.parse((await searchVault.handler({ query, ...extra }, vault)).content[0].text);

  before(async () => {
    vault = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-words-'));
    write(vault, 'Work/Harbor/2026-11-26 Weekly.md',
      `# Weekly\n\n${FILLER}\n\n## Returns\n\nOpened bags get a free replacement when the roast date is over three weeks old.\n`);
    write(vault, 'Work/Harbor/Design.md', '# Design\n\nInk, foam and copper. Headings in Recoleta.\n');
    write(vault, 'Work/Bramble/Notes.md', '# Notes\n\nCheckout is embedded. Refunds stay with Marcus.\n');
    for (let i = 0; i < 20; i++) write(vault, `Knowledge Base/Note ${i}.md`, `# Note ${i}\n\nGeneral advice about sites, themes and stores.\n`);
    await indexVault(vault);
  });

  after(() => fs.rmSync(vault, { recursive: true, force: true }));

  test('finds a fact deep in a long note and quotes it', async () => {
    const data = await search('returns policy for opened bags');
    assert.equal(data.results[0].path, 'Work/Harbor/2026-11-26 Weekly.md');
    assert.equal(data.results[0].match, 'words');
    assert.match(data.results[0].snippet, /three weeks old/);
  });

  test('returns nothing when the vault has no answer', async () => {
    assert.equal((await search('which vaccinations does a puppy need')).count, 0);
    assert.equal((await search('export invoices from a quickbooks file')).count, 0);
  });

  test('scope applies to word matches', async () => {
    const data = await search('checkout refunds', { scope: 'Work/Harbor', min_score: 0 });
    assert.ok(data.results.every((r) => r.path.startsWith('Work/Harbor/')));
  });

  test('quotes and operators in a query are plain text', async () => {
    assert.equal((await searchVault.handler({ query: '"copper" AND (foam* OR NEAR' }, vault)).isError, undefined);
  });

  test('an edit made outside Claude is found at once, and a deleted note is gone', async () => {
    write(vault, 'Work/Bramble/Notes.md', '# Notes\n\nThe gazebo permit is with the council.\n');
    fs.rmSync(path.join(vault, 'Work/Harbor/Design.md'));
    const data = await search('gazebo permit');
    assert.equal(data.index_refreshed, true);
    assert.equal(data.results[0].path, 'Work/Bramble/Notes.md');
    const again = await search('recoleta headings', { min_score: 0 });
    assert.equal(again.index_refreshed, undefined, 'nothing left to refresh');
    assert.ok(!again.results.some((r) => r.path.endsWith('Design.md')));
  });

  test('an index built before word search gets its words without re-embedding', async () => {
    const db = openDb(vault);
    db.exec('DELETE FROM passages; DELETE FROM passage_words;');
    const vectors = db.prepare('SELECT MAX(updated) AS m FROM notes').get().m;
    assert.equal((await refreshIndex(vault, db)).healed, true);
    assert.equal(db.prepare('SELECT MAX(updated) AS m FROM notes').get().m, vectors);
    db.close();
    assert.equal((await search('gazebo permit')).count > 0, true);
  });
});

test('passages stay within the size limit, even for one unbroken paragraph', () => {
  const parts = splitPassages('word '.repeat(2000));
  assert.ok(parts.length > 5);
  assert.ok(parts.every((p) => p.length <= 1501));
  assert.deepEqual(splitPassages(''), ['']);
});

test('query words drop filler but never everything', () => {
  assert.deepEqual(queryWords('Why did we pick the ACF blocks?'), ['pick', 'acf', 'blocks']);
  assert.deepEqual(queryWords('who are they'), ['who', 'are', 'they']);
});
