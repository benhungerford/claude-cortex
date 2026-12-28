#!/usr/bin/env node
'use strict';

// Score search_vault on your own questions, against a COPY of your vault.
//
//   node evals/on-your-vault/search.js <vault copy> <questions.json>
//
// questions.json holds { "questions": [ { "question": "…",
//   "expected_note_path_contains": ["part of a path", …] }, … ] }.
// Leave the expected list empty when the vault has no answer: any result then
// counts as wrong. Keep the file out of this repository; it describes your notes.

const fs = require('node:fs');
const path = require('node:path');
const { SERVER, requireVaultCopy } = require('./common.js');

const PASS_FOUND = 37 / 40;

async function main() {
  const vault = requireVaultCopy(process.argv[2]);
  const { questions } = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const { indexVault } = require(path.join(SERVER, 'lib', 'indexer.js'));
  const search = require(path.join(SERVER, 'tools', 'search-vault.js'));

  const built = await indexVault(vault);
  console.log(`Index: ${built.indexed} notes indexed, ${built.skipped} unchanged, ${(built.elapsed_ms / 1000).toFixed(1)}s`);

  let found = 0, answerable = 0, wrong = 0, unanswerable = 0;
  const times = [];
  for (const [i, q] of questions.entries()) {
    const started = Date.now();
    const res = await search.handler({ query: q.question }, vault);
    times.push(Date.now() - started);
    const { results } = JSON.parse(res.content[0].text);
    const want = q.expected_note_path_contains || [];
    const id = q.id || i + 1;
    if (want.length === 0) {
      unanswerable++;
      if (results.length > 0) {
        wrong++;
        console.log(`WRONG  ${id}  ${q.question}\n         returned ${results[0].path}`);
      }
      continue;
    }
    answerable++;
    const rank = results.findIndex((r) => want.some((w) => r.path.includes(w))) + 1;
    if (rank > 0) found++;
    else console.log(`MISSED ${id}  ${q.question}`);
  }
  times.sort((a, b) => a - b);
  console.log(`\nFound ${found} of ${answerable} in the top 5`);
  console.log(`Wrong answers to questions with no answer: ${wrong} of ${unanswerable}`);
  console.log(`Median time ${times[times.length >> 1]} ms`);
  const pass = answerable > 0 && found / answerable >= PASS_FOUND && wrong === 0;
  console.log(pass ? 'PASS' : 'FAIL');
  process.exitCode = pass ? 0 : 1;
}

main().catch((err) => { console.error(err.message); process.exitCode = 2; });
