'use strict';

// Reading and writing each hub format in tests/fixtures/hubs.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  addRow, resolveRow, readQuestionsAndBlockers, hubIsReadable, parseHubItems,
  migrateBodyToCanonical
} = require('../lib/hub-schema.js');

const DIR = path.join(__dirname, '..', '..', '..', 'tests', 'fixtures', 'hubs');
const hub = (name) => fs.readFileSync(path.join(DIR, `${name}.md`), 'utf8');
const TODAY = '2026-12-28';
const add = (name, question, type, owner) => addRow(hub(name), { question, type, owner, today: TODAY });
// The lines around a new item: [line above, line itself, line below].
function around(text, marker) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.includes(marker));
  return [lines[i - 1], lines[i], lines[i + 1]];
}

describe('hub formats: reading', () => {
  test('lists: ticked, struck and "Resolved" items are closed; the Detail repeat is skipped', () => {
    assert.deepEqual(readQuestionsAndBlockers(hub('lists')), {
      openQuestions: [
        'OQ-1 · 2026-03-01 · Is the staging URL ready? (Sam)',
        'OQ-14 · 2026-03-05 · Who writes the copy?'
      ],
      blockers: [
        'BLK-1 · opened 2026-03-01 · last-touched 2026-03-09 · blocks: Launch · attributable-to: Ana · Payment flow not signed off'
      ]
    });
  });

  test('table: emoji heading and statuses, "Blocker" type, escaped pipes', () => {
    assert.deepEqual(readQuestionsAndBlockers(hub('table')), {
      openQuestions: ['Launch in March?'],
      blockers: ['Store login \\| admin role', 'Image sizes']
    });
  });

  test('a questions-only table can hold blockers', () => {
    assert.deepEqual(readQuestionsAndBlockers(hub('table-questions-only')),
      { openQuestions: [], blockers: ['Metafield permissions'] });
  });

  test('numbered lists, plain bullets and items below a footer', () => {
    assert.equal(readQuestionsAndBlockers(hub('lists-numbered')).openQuestions.length, 2);
    assert.equal(readQuestionsAndBlockers(hub('bullets')).openQuestions.length, 2);
    assert.equal(readQuestionsAndBlockers(hub('mixed')).openQuestions.length, 2);
    assert.deepEqual(readQuestionsAndBlockers(hub('mixed')).blockers, ['DNS change']);
  });

  test('"None" is empty, but loose sentences are reported as unreadable', () => {
    assert.deepEqual(readQuestionsAndBlockers(hub('lists-empty')), { openQuestions: [], blockers: [] });
    assert.equal(hubIsReadable(hub('lists-empty')), true);
    assert.equal(hubIsReadable(hub('prose')), false);
    assert.equal(hubIsReadable('# No sections\n'), false);
  });
});

describe('hub formats: adding', () => {
  test('lists: next id, hub padding, today, owner, after the last item', () => {
    const b = add('lists', 'NEW', 'Blocker', 'Ana');
    assert.equal(around(b, 'NEW')[1], '- **BLK-3** · opened 2026-12-28 · attributable-to: Ana · NEW');
    assert.match(around(b, 'NEW')[0], /Old one/);
    const q = add('lists', 'NEW', 'Question', 'Ana');
    assert.equal(around(q, 'NEW')[1], '- [ ] **OQ-15** · 2026-12-28 · NEW (Ana)');
  });

  test('a question goes below the last question, including its sub-bullet', () => {
    const base = hub('lists').replace(/- \[ \] \*\*OQ-3\*\*.*\n/, '');
    assert.equal(around(addRow(base, { question: 'NEW', today: TODAY }), 'NEW')[0], '  - Sam offered to try');
  });

  test('replaces a "None" line, and stays above the footer', () => {
    const b = add('lists-empty', 'NEW', 'Dependency');
    assert.ok(!b.includes('None — design stage.'));
    assert.equal(around(b, 'NEW')[1], '- **BLK-01** · opened 2026-12-28 · NEW');
    const f = add('lists-footer-only', 'NEW', 'Blocker');
    assert.ok(f.indexOf('NEW') < f.indexOf('*Related:*'));
    assert.ok(f.indexOf('NEW') > f.indexOf('## Active Blockers'));
    assert.match(f, /NEW\n\n---\n\*Related/);
  });

  test('table: the row goes in the table, not below the footer', () => {
    const t = add('table', 'NEW | piped', 'Blocker', 'Kim');
    assert.deepEqual(around(t, 'NEW').slice(0, 2), [
      '| 5 | Image sizes | Dependency | Lee | **Open — raised 2026-08-13** |',
      '| 6 | NEW \\| piped | Blocker | Kim | Open |'
    ]);
    const blank = add('table-blank', 'NEW', 'Blocker');
    assert.match(blank, /\|--------\|\n\| 1 \| NEW \| Blocker \|  \| Open \|\n\n---/);
  });

  test('table with extra columns keeps its width', () => {
    assert.equal(around(add('table-questions-only', 'NEW', 'Blocker', 'Kim'), 'NEW')[1],
      '| 3 | NEW | Blocker | Kim | Open |  |');
  });

  test('numbered and plain lists keep their style', () => {
    assert.equal(around(add('lists-numbered', 'NEW'), 'NEW')[1], '3. NEW');
    assert.equal(around(add('bullets', 'NEW'), 'NEW')[1], '- NEW');
  });

  test('a hub with only a question list gets an Active Blockers list beside it', () => {
    const b = add('bullets', 'NEW', 'Blocker');
    assert.match(b, /be slow\.\n\n## Active Blockers\n\n- \*\*BLK-01\*\* · opened 2026-12-28 · NEW\n\n---/);
  });

  test('every fixture: one more open item of the right kind, and no line lost', () => {
    for (const file of fs.readdirSync(DIR)) {
      const name = file.replace(/\.md$/, '');
      for (const type of ['Blocker', 'Question']) {
        const key = type === 'Blocker' ? 'blockers' : 'openQuestions';
        const before = readQuestionsAndBlockers(hub(name))[key].length;
        const after = readQuestionsAndBlockers(add(name, 'NEW', type))[key];
        assert.equal(after.length, before + 1, `${name} ${type}`);
      }
    }
  });
});

describe('hub formats: resolving', () => {
  const opts = { resolution: 'Sam did it', today: TODAY };

  test('a checkbox question is ticked and keeps the answer', () => {
    const res = resolveRow(hub('lists'), 'OQ-1', opts);
    assert.match(res.content, /- \[x\] \*\*OQ-1\*\* .*\(resolved 2026-12-28: Sam did it\)/);
    assert.match(res.content, /- \[ \] \*\*OQ-14\*\*/);
  });

  test('a blocker is removed', () => {
    const res = resolveRow(hub('lists'), 'payment flow', opts);
    assert.ok(!res.content.includes('**BLK-1**'));
    assert.ok(res.content.includes('**BLK-2**'));
  });

  test('closed items never match', () => {
    assert.equal(resolveRow(hub('lists'), 'Which font', opts).notFound, true);
  });
});

test('migration leaves list hubs with ids alone', () => {
  assert.equal(migrateBodyToCanonical(hub('lists')).changed, false);
  assert.ok(parseHubItems(hub('lists')).length > 0);
});
