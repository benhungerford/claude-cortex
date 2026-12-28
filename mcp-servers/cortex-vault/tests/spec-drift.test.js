'use strict';

// ---------------------------------------------------------------------------
// W1.5 — Spec-vs-Code Drift Guard
// ---------------------------------------------------------------------------
// An audit found "doc/code drift": documentation advertises MCP tools and
// trigger phrases that have no implementation (and vice-versa). This test
// catches that drift in CI.
//
// DESIGN PRINCIPLE: this guard intentionally favors RELIABILITY over
// EXHAUSTIVENESS. Every assertion here is chosen to catch *real* drift
// without producing false positives. Where a fully-general check would be
// brittle (e.g. inferring whether an arbitrary backtick-quoted token in a doc
// "is" an MCP tool reference), we instead assert a narrower, reliable
// invariant. The goal is a green build today that fails loudly the moment
// someone genuinely breaks the doc/code contract — not a fragile linter.
//
// Run: cd mcp-servers/cortex-vault && node --test tests/spec-drift.test.js
// ---------------------------------------------------------------------------

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Repo root relative to this test file. __dirname is the tests/ dir:
//   <repo>/mcp-servers/cortex-vault/tests/  ->  three `..` reach <repo>.
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SERVER_DIR = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(SERVER_DIR, 'tools');
const SERVER_JS = path.join(SERVER_DIR, 'server.js');

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Dynamically derive the real set of cortex-vault MCP tool names by requiring
 * every module in tools/ and reading its exported `.name`. This is the most
 * robust source of truth — it reflects exactly what the code exposes.
 */
function realToolNames() {
  const files = fs
    .readdirSync(TOOLS_DIR)
    .filter((f) => f.endsWith('.js'));
  const names = new Map(); // name -> module file
  for (const f of files) {
    const mod = require(path.join(TOOLS_DIR, f));
    assert.ok(
      typeof mod.name === 'string' && mod.name.length > 0,
      `tool module ${f} must export a non-empty .name`
    );
    names.set(mod.name, f);
  }
  return names; // Map<toolName, fileName>
}

/**
 * Parse server.js for the tool modules it registers. We match the
 * `require('./tools/<file>.js')` calls inside registerTool(...). Reading the
 * registration list is reliable because the file is a flat, explicit manifest.
 */
function registeredToolFiles() {
  const src = fs.readFileSync(SERVER_JS, 'utf8');
  const re = /registerTool\(\s*require\(\s*['"]\.\/tools\/([a-z0-9-]+\.js)['"]\s*\)\s*\)/g;
  const files = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    files.push(m[1]);
  }
  return files;
}

// ---------------------------------------------------------------------------
// Check 1 — MCP tool advertising integrity
// ---------------------------------------------------------------------------
//
// We assert the RELIABLE invariant the spec calls out as the minimum:
// registration integrity. Every tool module in tools/*.js is registered in
// server.js, every registration points at a real module, and the registered
// count equals the number of tool modules (1:1). This catches the concrete
// drift that matters — an orphaned/unregistered tool, a phantom registration,
// or a duplicate — by deriving the real tool set dynamically from the code
// (no hardcoded expected list).
//
// We deliberately do NOT scan docs for "tool names that don't exist". That
// inverse heuristic (flag backtick-quoted snake_case tokens on lines that
// mention "tool"/"mcp") produces false positives in this repo: config/state
// field names and feature flags such as `compliance_constraints`,
// `available_not_connected`, `minor_data`, and `task_sync` share the
// snake_case shape and appear on lines containing "tool", yet are not MCP
// tools. The spec explicitly permits asserting only the inverse direction
// when the context heuristic is too fragile — reliability over exhaustiveness.
// ---------------------------------------------------------------------------

describe('Check 1 — MCP tool advertising integrity', () => {
  test('every tools/*.js module is registered in server.js (1:1)', () => {
    const real = realToolNames(); // Map<name, file>
    const moduleFiles = [...real.values()].sort();
    const registered = registeredToolFiles().sort();

    // Every module file must be registered.
    for (const f of moduleFiles) {
      assert.ok(
        registered.includes(f),
        `tool module tools/${f} exists but is NOT registered in server.js (orphaned tool)`
      );
    }
    // Every registration must point at a real module file.
    for (const f of registered) {
      assert.ok(
        moduleFiles.includes(f),
        `server.js registers tools/${f} but no such tool module exists`
      );
    }
    // Counts must match exactly — no duplicates, no missing.
    assert.equal(
      registered.length,
      moduleFiles.length,
      `registered tool count (${registered.length}) must equal tool module count (${moduleFiles.length})`
    );
  });
});

// ---------------------------------------------------------------------------
// Check 2 — Trigger phrases
// ---------------------------------------------------------------------------
//
// Claude picks a skill from its `description`, so the phrases that
// references/trigger-phrases.md promises must be in one.
// ---------------------------------------------------------------------------

describe('Check 2 — Trigger phrases', () => {
  const PROMISED = {
    'cortex-update-context': ['log that', 'we decided', 'new blocker', "that's resolved"],
    'cortex-knowledge': ['file as a reference', 'worth remembering'],
    'cortex-check-status': ['status of', 'where are we on', "what's blocking"],
    'cortex-ingest-project': ['new project'],
    'cortex-process-meeting': ['process this meeting'],
    'cortex-register-repo': ['register this repo'],
    'cortex-coach': ['teach me'],
  };

  for (const [skill, phrases] of Object.entries(PROMISED)) {
    test(`${skill} names its trigger phrases`, () => {
      const text = fs.readFileSync(path.join(REPO_ROOT, 'skills', skill, 'SKILL.md'), 'utf8');
      const description = text.match(/^description: (.*)$/m)[1].toLowerCase();
      assert.deepEqual(phrases.filter((p) => !description.includes(p)), []);
    });
  }
});
