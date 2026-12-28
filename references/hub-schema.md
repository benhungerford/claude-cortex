# Hub questions and blockers

A project hub (`<Project> — Project Context.md`) keeps its open questions and
blockers in one of two formats. Cortex reads both and writes each hub in the
format it already uses. It never converts a hub.

## Format 1: table

```markdown
## Open Questions & Blockers
| # | Question / Blocker | Type | Owner | Status |
|---|-------------------|------|-------|--------|
| 1 | Which payment provider? | Question | Client | Open |
| 2 | Stripe sandbox creds | Dependency | Client | Open |
```

- Columns are found by name, so extra columns and different spacing are fine.
- A row is a **blocker** when its Type is `Blocker`, `Dependency`, `Internal` or
  `Unknown`. Any other Type is an open question.
- A row is closed when its Status starts with a word such as Resolved, Done or
  Closed (an emoji may come first), or starts with ✅ or 🟢.
- A new project gets this table with one blank row, which readers ignore.

## Format 2: lists

```markdown
## Open Questions
- [ ] **OQ-13** · 2026-04-15 · Can we reuse the OAuth flow?
- [x] **OQ-12** · 2026-04-08 · Line-sheet format (resolved 2026-04-14)

## Active Blockers
- **BLK-02** · opened 2026-04-10 · attributable-to: Ashley · Awaiting API credentials
```

- `## Blockers` works too, and headings may start with an emoji.
- An item is closed when it is ticked, struck through, or marked `**Resolved …**`.
- Numbered lists and plain bullets are read, and new items follow that style.
- A line such as "None." means there are no items.

## Rules for both

- A section named "Resolved Blockers" is skipped. A section with "Detail" in its
  name repeats items listed elsewhere, so it counts only when it is the only one.
- A section holding loose sentences and no items is reported as unreadable, not
  as "0 blockers".
- A new item goes after the last one, above the footer. Its number follows the
  highest in the hub.
- If a hub has a question list but no blocker list, the first blocker starts an
  `## Active Blockers` list beside it.
- Resolving ticks a checkbox question and adds the answer. It removes a table
  row, a blocker or a plain bullet. Either way `_changelog.txt` records it.

## Where the code is

| Language | Where | Role |
|---|---|---|
| JS | `mcp-servers/cortex-vault/lib/hub-schema.js` | reads and writes |
| Python | `hooks/lib/boot-context.py`, `parse_hub_items` | reads, at session start |

If you change the rules, change both. `tests/run-hook-tests.sh` checks that they
agree on every file in `tests/fixtures/hubs/`.

## Converting to the table

`node mcp-servers/cortex-vault/bin/migrate-hubs.js [vaultPath] [--apply]` turns
old checkbox lists without ids into the table. It is optional, and it leaves
hubs that use `OQ-` or `BLK-` ids alone.
