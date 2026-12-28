#!/usr/bin/env node
'use strict';

// Check every project hub in a COPY of your vault: can Cortex read it, and does
// a new blocker and a new question land where the hub keeps them?
//
//   node evals/on-your-vault/hubs.js <vault copy>

const fs = require('node:fs');
const path = require('node:path');
const { SERVER, requireVaultCopy } = require('./common.js');
const { parseHubItems, hubIsReadable } = require(path.join(SERVER, 'lib', 'hub-schema.js'));
const openQuestion = require(path.join(SERVER, 'tools', 'open-question.js'));

function findHubs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith('.') ? [] : findHubs(full);
    return e.name.endsWith(' — Project Context.md') ? [full] : [];
  });
}

const headings = (text) => text.split('\n').filter((l) => l.startsWith('## '));
const openTexts = (text, blocker) =>
  parseHubItems(text).filter((it) => it.open && it.blocker === blocker).map((it) => it.text);

async function checkAdd(vault, hub, type, marker) {
  const before = fs.readFileSync(hub, 'utf8');
  const isBlocker = type === 'Blocker';
  const res = await openQuestion.handler(
    { project_path: path.relative(vault, path.dirname(hub)), action: 'add', type, text: marker }, vault);
  const after = fs.readFileSync(hub, 'utf8');
  fs.writeFileSync(hub, before);
  if (res.isError) return res.content[0].text;

  const problems = [];
  if (openTexts(after, isBlocker).length !== openTexts(before, isBlocker).length + 1) problems.push('not read back');
  if (openTexts(after, !isBlocker).length !== openTexts(before, !isBlocker).length) problems.push('changed the other list');
  // The new item must touch another item, its table, or its heading.
  const lines = after.split('\n');
  const at = lines.findIndex((l) => l.includes(marker));
  let above = at - 1;
  while (above > 0 && lines[above].trim() === '') above--;
  if (/^\s*(-{3,}|\*Related)/.test(lines[above] || '')) problems.push('below the footer');
  const added = headings(after).length - headings(before).length;
  const hadPlace = parseHubItems(before).some((it) => it.blocker === isBlocker) ||
    headings(before).some((h) => (isBlocker ? /blocker/i : /question/i).test(h) && !/resolved|detail/i.test(h));
  if (added > (hadPlace ? 0 : 1)) problems.push('added a second section');
  // Nothing that was there may be lost, other than a "None." line, the blank
  // starter row and the updated date.
  const lost = before.split('\n').filter((l) => l.trim() && !after.includes(l) &&
    !/^updated:/.test(l) && !/^[\s*_(-]*(none|no )/i.test(l) && !/^\|\s*\d+\s*\|[\s|]*Open\s*\|$/.test(l));
  if (lost.length > 0) problems.push(`lost ${lost.length} line(s)`);
  return problems.join(', ') || null;
}

async function main() {
  const vault = requireVaultCopy(process.argv[2]);
  const hubs = findHubs(path.join(vault, 'Work'));
  let readable = 0, blockers = 0, questions = 0;
  for (const hub of hubs) {
    const name = path.relative(vault, path.dirname(hub));
    if (hubIsReadable(fs.readFileSync(hub, 'utf8'))) readable++;
    else console.log(`UNREADABLE  ${name}`);
    const b = await checkAdd(vault, hub, 'Blocker', 'EVAL new blocker');
    if (b) console.log(`BLOCKER     ${name}: ${b}`); else blockers++;
    const q = await checkAdd(vault, hub, 'Question', 'EVAL new question');
    if (q) console.log(`QUESTION    ${name}: ${q}`); else questions++;
  }
  const n = hubs.length;
  console.log(`\nReadable ${readable} of ${n}\nBlocker placed correctly ${blockers} of ${n}\nQuestion placed correctly ${questions} of ${n}`);
  const pass = n > 0 && readable === n && blockers === n && questions === n;
  console.log(pass ? 'PASS' : 'FAIL');
  process.exitCode = pass ? 0 : 1;
}

main().catch((err) => { console.error(err.message); process.exitCode = 2; });
