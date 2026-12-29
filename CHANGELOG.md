# Claude Cortex Plugin — Changelog

## Unreleased — version 3, stages 1 and 2

- **Hubs in either format.** Cortex reads hubs that keep separate `## Open Questions` and `## Active Blockers` lists as well as the table, and adds each new item in the hub's own format, above the footer. Before, a new blocker could land below the footer or start a second section. `open_question` changes only the `updated` line of the frontmatter. See `references/hub-schema.md`.
- **`Blocker` counts as a blocker.** Table rows with that Type were read as questions. Statuses such as "✅ Resolved 2026-08-07" now count as resolved.
- **Search looks for exact words first, then meaning.** It covers whole notes instead of the first 2,000 characters, quotes the matching passage, and returns nothing when the vault doesn't seem to have an answer. Existing indexes upgrade on the first search without re-embedding.
- **The search index keeps itself current.** Edits made by hand in Obsidian are picked up. It used to notice only changes that reached `_changelog.txt`.
- **Two hooks removed.** `user-prompt-submit` read the wrong field, so it never fired. `stop` forced an extra reply after each turn that wrote to the vault. Skills still trigger from their descriptions, and `update_memory` still saves to `memory.md`.
- **Fewer repeated log lines.** An edit is logged once per file in 30 minutes, and an entry with a real note replaces the automatic one. Overwriting a note is logged as UPDATED. Vaults reached through a symlink, and very large notes, are now logged.
- **Registering a repo.** `register_repo` fills in `repo_kind` and `has_cortex_log` when the vault's registry already uses them, and logs a change to an existing registry as UPDATED.
- **Shorter confirmations.** Skills say in a sentence or two what changed, instead of ending with a table of checks. New blockers are logged as blockers. Ingest stays out of the vault's rules and unrelated notes.
- **Evals.** `evals/` holds eight graded jobs on a made-up vault, and two checks to run on a copy of your own. See `evals/README.md`.

## v2.0.0 — 2026-11-21

**Updated for compatibility with Claude Opus 5.5 and Fable 5.2.**

Breaking changes:

- **The `cortex-boot` skill is removed.** Nothing forces a skill call at session start any more. Its rules (what to do at L1, L2 and L3, capture, ambient recall) now arrive inside the `<cortex-session>` block that the `session-start` hook injects. Anything that invoked `cortex-boot` by name should read that block instead. On surfaces where hooks do not run, call the `get_boot_context` MCP tool once.
- **Startup context has a budget.** `budget_chars` defaults to 8000 and the whole rendered block is held under it. `personality.md` and `memory.md` are injected as short summaries (memory as a list of sections with line ranges), not in full. A config with `budget_chars: 0` should be changed to `8000`.

Changes:

- **Calmer startup context.** The block is a plain fact list: vault path, level, project with stage, blockers and open questions, inbox count, and a short "How to use this" list. The `<cortex-boot-required>` wrapper and its all-caps instructions are gone. On Ben's vault the block went from about 34,000 characters to about 5,000.
- **Setup states are told apart.** A missing config or a vault with no `personality.md` gets a short "installed but not set up" block that offers `/cortex-onboard` once. A vault that exists but cannot be read (unmounted drive, bad config, permissions) says so and does not offer onboarding. `get_boot_context` returns the same two states as `not_set_up` and `unreadable`.
- **Hub parsing.** Stage Tracker headings with an emoji, and hub-format `## Active Blockers` / `## Open Questions` lists, are read. Counts are taken before trimming. A section that cannot be read says "not parsed from the hub; call read_hub" instead of showing zero.
- **MCP tool prefix fixed** in five skills (`cortex-update-context`, `cortex-ingest-project`, `cortex-process-meeting`, `cortex-check-status`, `cortex-coach`): `mcp__cortex-vault__*` is now `mcp__plugin_claude-cortex_cortex-vault__*`.
- **Trimmed skills.** Skills, workflows and references are about half the words. Worked examples of obvious behavior and text that restated the vault's own rule files are cut; skills link to the vault's `.claude/rules/` instead. Onboarding detail moved to `references/onboarding/` and is read only when needed. Shouted instructions are rewritten as plain sentences with the same meaning.
- **Closing checks on write skills.** `cortex-update-context`, `cortex-process-meeting`, `cortex-ingest-project`, `cortex-knowledge` and `cortex-register-repo` end by running `validate_frontmatter` on each note written, confirming the MOC entry resolves, and showing the result.
- **Stop hook.** The `memory.md` flush is now visible: one line says what was saved.
- Hook JSON is built with `json.dumps`, so control characters in vault text can no longer break the output.

## v1.5.0 — 2026-07-01

**Obsidian syntax, Bases dashboards, defuddle integration.**

- **Obsidian syntax in all write paths** — decisions get linkable block IDs, meeting notes open with summary callouts, Knowledge Base quirks/tips use callouts, shared content is embedded instead of copied (`references/obsidian-syntax.md`).
- **Bases dashboards** — new `generate_base` MCP tool; `scaffold_project` gives every new client a live `<Client> — Projects.base` view embedded in its MOC; `bin/generate-dashboards.js` backfills existing clients (dry-run by default).
- **Defuddle web clipping** — `cortex-knowledge` prefers `defuddle parse <url> --md` for article fetches, with WebFetch fallback.

## v1.4.3 — 2026-06-25

**Boot hook crash fix.**

- `hooks/session-start`: the inline block-builder read budget-trimmed fields with `data.get('memory', '').rstrip()`. When `apply_token_budget` drops a field to fit the char budget it sets the key to `None` (not absent), so the `''` default never applied and `None.rstrip()` raised `AttributeError` — the hook exited 1 and no `<cortex-session>` block was emitted, silently falling back to the `get_boot_context` MCP tool. A vault whose `personality.md` alone exceeds the 8000-char default budget triggered this on every session.
- Made `personality`, `memory`, and `learner_profile` null-safe with `(data.get(x) or '')`. Nulled sections now render empty and the existing `_budget` line flags the trim. `recent_activity` was already truthiness-guarded.

## v1.4.2 — 2026-06-25

**cortex-daily — daily-routine generator skill.**

- **cortex-daily skill** — New generator skill that emits a tailored, copy-paste prompt for a Claude Routine running the unattended daily pipeline (connector pull → dedup → file → stepped briefing). Connector-agnostic (keys off connector type, not vendor), fully customizable sections (YouTube opt-in only), chat + saved copy at `.claude/cortex/daily-routine.md` with diff-based refresh, L1 confirm-before-write. Wired into the dormant `daily_briefing` activation handoff and the trigger table.
- 28 structural tests (`tests/test_cortex_daily.py`) + 2 behavioral scenarios.

## v1.4.1 — 2026-06-24

**Cowork / hookless-surface reliability.**

- MCP server **auto-installs missing dependencies on launch** (announced on stderr, public npm packages only, no vault data sent) so the tools work in no-terminal surfaces like Cowork. Opt out with `CORTEX_SKIP_NPM_INSTALL=1`. Replaces the previous consent-gated fail-fast as the default.
- `recall_related` / `search_vault` **self-heal a stale semantic index**: when the freshness gate reports drift, they run the incremental indexer (hash-skips unchanged notes) before querying, so recent edits are found without the `post-tool-use` re-embed hook (which never fires on hookless surfaces). Opt out with `CORTEX_NO_AUTO_REINDEX=1`.
- `cortex-boot`: new **Step 1b hookless-surface maintenance contract** — when booted via the `get_boot_context` MCP fallback (hooks not running), the model appends the changelog after direct vault writes and relies on search self-heal for re-embedding.
- Docs: corrected README (ONNX weight is committed, 16 MCP tools, auto-install behavior); added v1.4.0 + v1.4.1 to version history.
- New self-heal regression test (`tests/self-heal-index.test.js`).

## v1.4.0 — 2026-05-09

**Onboarding rewrite + Q1 hardening + Q2 foundations.**

Onboarding:
- Comprehensive onboarding rewrite from 100-profile audit addressing 31 systemic gaps
- Adaptive tone register (4 levels: warm/terse/casual/formal) with separate trust register
- Surface awareness: Claude Code CLI vs Claude Desktop branching, iPad hard-pivot
- Compliance auto-detection for 50+ regulatory regimes (HIPAA, GDPR, FERPA, FINRA, etc.)
- Multi-axis schema: `secondary_axes` as list, per-bucket compliance variation, 3-level hierarchy support
- Three build modes: fresh / sandbox / metadata-only for existing vault integration
- Cloud-sync collision detection, IT/DLP awareness, accessibility across 5 dimensions
- ESL idiom screening, minor user protections, co-installer acknowledgment
- Expanded failure mode table covering 30+ edge cases

Q1 — Hardening:
- Path-traversal guard: `resolveInsideVault()` wired into 7 MCP tools
- Cross-platform hook guards: `command -v python3` gating on all 4 hooks
- `boot-context.py`: `encoding="utf-8"` on all `open()` calls with `UnicodeDecodeError` handling
- `search-db.js`: `journal_mode=WAL` + `busy_timeout=5000` for concurrent access
- Dead code removal: session-start trigger-phrase cache (never read)
- `install-desktop.sh`: reads version from `plugin.json` instead of hardcoded value

Q2 — Foundations:
- Registry reconciliation: `<vault>/.claude/cortex/registry.json` as single source of truth
- New `register_repo` MCP tool (14 tools total)
- Shared `lib/registry.js` for load/save/lookup with legacy `_repo_registry.json` fallback
- Changelog write chokepoint: `lib/changelog-format.js` with `formatChangelogEntry()`
- `bin/append-changelog-cli.js` Node helper for hooks
- Token-budgeted boot: `boot-context.py --budget-chars` (default ~8000 chars ≈ 2000 tokens)
- 119/119 MCP tests, 20/20 hook tests

## v1.3.1 — 2026-04-19

**Auto-install MCP dependencies on launch.**

- New `mcp-servers/cortex-vault/bootstrap.js` wrapper is now the entry point the MCP client invokes. Before loading the server, it verifies required deps (`@modelcontextprotocol/sdk`, `@huggingface/transformers`, `better-sqlite3`, `sqlite-vec`, `js-yaml`) and runs `npm install` if any are missing.
- Survives plugin cache refreshes — Claude Code periodically re-extracts the plugin source, which was wiping `node_modules/` and silently breaking every cortex-vault MCP tool until the user manually reinstalled.
- Zero overhead on happy path (a few `fs.existsSync` checks). Slow only on first post-refresh launch while deps install.
- `.mcp.json` now points at `bootstrap.js` instead of `server.js`.
- New `lib/bootstrap-check.js` with `needsInstall()` — extracted for testability. Covered by 5 unit tests.

Fixes the silent post-update failure observed on the v1.3.0 rollout.

## v1.3.0 — 2026-04-19

**Semantic search + ambient recall.**

- `cortex-vault` MCP server gains 3 new tools: `search_vault`, `recall_related`, `reindex_vault` (13 total)
- Local embeddings via `@huggingface/transformers` running `all-MiniLM-L6-v2` (384-dim, ~22MB, no API key, offline)
- Vector index stored in SQLite + `sqlite-vec` at `{vault}/.cortex/search.db`
- New `/cortex-index` slash command to rebuild the index on demand
- `post-tool-use` hook auto-re-embeds any `.md` file written or edited inside the vault (silent, fire-and-forget)
- `cortex-boot` skill gains a "Step 6 — Ambient recall" contract: Claude now proactively surfaces semantically related prior vault notes when the user starts a task, names a vendor/tool, or hits a blocker
- Source inspiration: MemPalace (items #1 semantic search and #4 cross-project discovery)

## v1.1.0 — 2026-04-10

**Boot pipeline rewrite + no-permission boot.**

- `cortex-boot` rewritten as zero-read interpreter — reads nothing itself, operates entirely on pre-loaded `<cortex-session>` block from the session hook
- `session-start` hook rewritten to use `boot-context.py` module for vault reading
- `boot-context.py` with core vault reading, hub parsing, CWD resolution via registry lookup, and dormant feature detection
- L1/L2/L3 test suites for boot-context pipeline
- `cortex-extend` skill for creating custom companion plugins
- No-permission boot: L1 activation works without any file-read approvals
- Marketplace naming fix to match GitHub owner-repo convention
- Documentation: activation levels, getting started guide, repo-claude-stub updates

## v1.0.0 — 2026-04-09

**Stage 4: cortex-vault MCP server.**

- `cortex-vault` MCP server with 10 tools enforcing vault conventions at the tool layer:
  `append_changelog`, `update_moc`, `read_hub`, `find_project_by_cwd`, `validate_frontmatter`,
  `scaffold_project`, `thread_meeting`, `check_dormant_features`, `list_projects`, `open_question`
- Shared libraries: vault-path resolution, YAML parsing, file operations
- Integration test (server start + tool listing)
- MCP tool preferences added to 5 skills (prefer MCP tools over manual file operations)
- Install scripts updated to v1.0.0

## v0.3.0-hooks — 2026-04-09

**Stage 3: deterministic lifecycle hooks.**

- 4 hooks: `session-start`, `post-tool-use`, `user-prompt-submit`, `stop`
- `session-start` loads vault context and caches trigger phrases before the model's first turn
- `post-tool-use` auto-logs vault file writes to `_changelog.txt`
- `user-prompt-submit` routes trigger phrases to the matching skill
- `stop` flushes pending memory updates on session end
- Polyglot hook wrapper (`run-hook.cmd`) for cross-platform support
- Automated test runner with 8 assertions

## v0.2.0-a-plus — 2026-04-08

**Stage 2: A+ skill rewrite.**

- Monolith skill split into 8 focused skills: `cortex-boot`, `cortex-check-status`,
  `cortex-update-context`, `cortex-process-meeting`, `cortex-ingest-project`,
  `cortex-register-repo`, `cortex-knowledge`, `cortex-onboarding`
- 7 slash commands: `cortex-capture`, `cortex-status`, `cortex-ingest`, `cortex-meeting`,
  `cortex-weekly`, `cortex-backfill`, `cortex-onboard`
- 4 cross-cutting reference guides (activation levels, capture rules, trigger phrases, vault conventions)
- 10 human-runnable test scenarios covering all skills
- Cowork install mechanism corrected (separate plugin store)

## v0.1.0-scaffold — 2026-04-08

**Stage 1: plugin scaffolding, no behavior changes.**

- Initial plugin repo
- Migrated existing Cortex skill into `skills/cortex/`
- Plugin manifest and local marketplace manifest
- Install scripts for Claude Code (CLI) and Claude Desktop
