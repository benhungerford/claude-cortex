#!/usr/bin/env bash
# Automated hook test runner for claude-cortex
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURES="$REPO_ROOT/tests/fixtures"
PASS=0
FAIL=0

export CLAUDE_PLUGIN_ROOT="$REPO_ROOT"
export CLAUDE_PLUGIN_DATA="/tmp/cortex-hook-test-$$"
mkdir -p "$CLAUDE_PLUGIN_DATA/session-cache"

# Create a self-contained temp vault for testing
TEST_VAULT="/tmp/cortex-test-vault-$$"
mkdir -p "$TEST_VAULT"
echo "# Vault Memory" > "$TEST_VAULT/memory.md"
echo "" > "$TEST_VAULT/_changelog.txt"
cat > "$TEST_VAULT/personality.md" << 'PEOF'
---
identity:
  name: "Test User"
  role: "Developer"
mental_model:
  bucket_term: "Projects"
  buckets:
    - name: "Alpha"
      type: "Active Project"
    - name: "Beta"
      type: "Ongoing Support"
progressive_features:
  active:
    - core_capture
  dormant:
    - name: weekly_review
      activation_signal: "changelog_lines >= 50"
---

# Test Personality

This is a test personality file.
PEOF

# Config pointing at our test vault
TEST_CONFIG="/tmp/cortex-test-config-$$.json"
printf '{"vault_path": "%s", "schema_version": 1}' "$TEST_VAULT" > "$TEST_CONFIG"

# Write vault path cache (points at our temp vault)
echo "$TEST_VAULT" > "$CLAUDE_PLUGIN_DATA/session-cache/vault-path.txt"

# Patch fixture paths to use the temp vault
for f in "$FIXTURES"/*.json; do
    sed "s|/home/testuser/vault|$TEST_VAULT|g" "$f" > "$CLAUDE_PLUGIN_DATA/$(basename "$f")"
done

# --- Test helpers ---

run_test() {
    local name="$1"
    local hook="$2"
    local fixture="$3"
    local pattern="$4"

    output=$(cat "$CLAUDE_PLUGIN_DATA/$fixture" | bash "$REPO_ROOT/hooks/$hook" 2>/dev/null || echo "HOOK_ERROR")

    if echo "$output" | grep -q "$pattern"; then
        echo "  PASS: $name"
        PASS=$((PASS + 1))
    else
        echo "  FAIL: $name"
        echo "    Expected pattern: $pattern"
        echo "    Got: $(echo "$output" | head -3)"
        FAIL=$((FAIL + 1))
    fi
}

run_test_empty() {
    local name="$1"
    local hook="$2"
    local fixture="$3"

    output=$(cat "$CLAUDE_PLUGIN_DATA/$fixture" | bash "$REPO_ROOT/hooks/$hook" 2>/dev/null || echo "HOOK_ERROR")

    if [ -z "$output" ] || [ "$output" = "{}" ]; then
        echo "  PASS: $name"
        PASS=$((PASS + 1))
    else
        echo "  FAIL: $name (expected empty output)"
        echo "    Got: $(echo "$output" | head -3)"
        FAIL=$((FAIL + 1))
    fi
}

run_boot_test() {
    local name="$1"
    local extra_args="$2"
    local check_expr="$3"

    local output
    output=$(python3 "$REPO_ROOT/hooks/lib/boot-context.py" \
        --config "$TEST_CONFIG" --cwd "/tmp" $extra_args 2>/dev/null) || {
        if [[ "$check_expr" == "EXIT_NONZERO" ]]; then
            echo "  PASS: $name"
            PASS=$((PASS + 1))
            return
        fi
        echo "  FAIL: $name (python exited non-zero)"
        FAIL=$((FAIL + 1))
        return
    }

    if [[ "$check_expr" == "EXIT_NONZERO" ]]; then
        echo "  FAIL: $name (expected non-zero exit but got 0)"
        FAIL=$((FAIL + 1))
        return
    fi

    local result
    result=$(python3 -c "
import json, sys
data = json.loads(sys.stdin.read())
print('true' if ($check_expr) else 'false')
" <<< "$output" 2>/dev/null)

    if [[ "$result" == "true" ]]; then
        echo "  PASS: $name"
        PASS=$((PASS + 1))
    else
        echo "  FAIL: $name"
        echo "    Check: $check_expr"
        echo "    Output keys: $(python3 -c "import json,sys; print(list(json.loads(sys.stdin.read()).keys()))" <<< "$output" 2>/dev/null)"
        FAIL=$((FAIL + 1))
    fi
}

# --- Tests ---

echo "=== Claude Cortex Hook Tests ==="
echo

echo "session-start:"
CORTEX_BOOT_CONFIG="$TEST_CONFIG" run_test "loads vault context" "session-start" "session-start-input.json" "cortex-session"

# Restore test vault path — session-start overwrites the cache with the real vault
echo "$TEST_VAULT" > "$CLAUDE_PLUGIN_DATA/session-cache/vault-path.txt"

echo
echo "post-tool-use:"
run_test "logs vault write" "post-tool-use" "post-tool-use-vault-write.json" "cortex-changelog"
run_test_empty "skips non-vault" "post-tool-use" "post-tool-use-non-vault.json"

# post_write <session> <tool_input JSON> [tool] [tool_response JSON]
post_write() {
    printf '{"session_id":"%s","tool_name":"%s","tool_input":%s,"tool_response":%s}' \
        "$1" "${3:-Write}" "$2" "${4:-{\}}" | bash "$REPO_ROOT/hooks/post-tool-use" 2>/dev/null || echo "HOOK_ERROR"
}
check() {
    if eval "$2"; then echo "  PASS: $1"; PASS=$((PASS + 1)); else echo "  FAIL: $1"; FAIL=$((FAIL + 1)); fi
}
LOG="$TEST_VAULT/_changelog.txt"
logged() { grep -c "FILE: $1 " "$LOG" || true; }

for _ in 1 2 3; do post_write s1 "{\"file_path\":\"$TEST_VAULT/Work/Repeat.md\"}" >/dev/null; done
post_write s1 "{\"file_path\":\"$TEST_VAULT/Work/Repeat.md\"}" Edit >/dev/null
check "one file edited four times is logged once" '[[ "$(logged Repeat.md)" == 1 ]]'

out="$(post_write s1 "{\"file_path\":\"$TEST_VAULT/Work/Old.md\"}" Write '{"type":"update"}')"
check "overwriting a note is logged as UPDATED" 'grep -q "UPDATED \[auto\] | FILE: Old.md" "$LOG"'
check "an update adds nothing to the conversation" '[[ "$out" == "{}" ]]'

printf '[2020-01-01 09:00] UPDATED [auto] | FILE: Aged.md | DEST: Work/ | NOTE: x\n' >> "$LOG"
post_write s1 "{\"file_path\":\"$TEST_VAULT/Work/Aged.md\"}" Edit >/dev/null
check "an old entry does not hide a new edit" '[[ "$(logged Aged.md)" == 2 ]]'

ln -s "$TEST_VAULT" "$TEST_VAULT-link"
post_write s1 "{\"file_path\":\"$TEST_VAULT-link/Work/Linked.md\"}" >/dev/null
rm -f "$TEST_VAULT-link"
check "a write through a symlink to the vault is logged" 'grep -q "FILE: Linked.md | DEST: Work/ " "$LOG"'

python3 -c "import json,sys; print(json.dumps({'session_id':'s1','tool_name':'Write','tool_input':{'file_path':sys.argv[1],'content':'x'*3000000}}))" \
    "$TEST_VAULT/Work/Huge.md" | bash "$REPO_ROOT/hooks/post-tool-use" >/dev/null 2>&1 || true
check "a 3 MB write is logged" '[[ "$(logged Huge.md)" == 1 ]]'

check "only SessionStart and PostToolUse hooks are registered" \
    '[[ "$(python3 -c "import json;print(*sorted(json.load(open(\"$REPO_ROOT/hooks/hooks.json\"))[\"hooks\"]))")" == "PostToolUse SessionStart" ]]'

echo
echo "boot-context.py:"

# Test 1: L1 — no registry match
run_boot_test "L1 — no registry match" "" \
    "data['activation_level'] == 1 and data['project'] is None and 'Test User' in data['personality'] and data['memory'] != ''"

# Test 5: Missing files graceful
SAVED_MEMORY="$(cat "$TEST_VAULT/memory.md")"
SAVED_CHANGELOG="$(cat "$TEST_VAULT/_changelog.txt")"
rm -f "$TEST_VAULT/memory.md" "$TEST_VAULT/_changelog.txt"

run_boot_test "missing files graceful" "" \
    "data['memory'] == '' and data['recent_activity'] == '' and data['personality'] != ''"

echo "$SAVED_MEMORY" > "$TEST_VAULT/memory.md"
echo "$SAVED_CHANGELOG" > "$TEST_VAULT/_changelog.txt"

# Test 6: No config — non-zero exit
SAVED_CONFIG="$TEST_CONFIG"
TEST_CONFIG="/tmp/cortex-nonexistent-config-$$.json"
run_boot_test "no config — non-zero exit" "" "EXIT_NONZERO"

# 2.0.0 — with no config, session-start still emits a calm not-set-up block
# (it is what starts onboarding on a first install), in the normal wrapper.
nosetup_out=$(HOME="/tmp" CORTEX_BOOT_CONFIG="$TEST_CONFIG" bash "$REPO_ROOT/hooks/session-start" < /dev/null 2>/dev/null || echo "HOOK_ERROR")
nosetup_ctx=$(printf '%s' "$nosetup_out" | python3 -c "import json,sys; print(json.load(sys.stdin)['hookSpecificOutput']['additionalContext'])" 2>/dev/null || true)
if [[ "$nosetup_ctx" == *"installed but not set up"* && "$nosetup_ctx" == *"/cortex-onboard"* && "$nosetup_ctx" == *"<cortex-session>"* ]]; then
    echo "  PASS: no config — session-start offers /cortex-onboard"
    PASS=$((PASS + 1))
else
    echo "  FAIL: no config — missing not-set-up block"
    echo "    Got: $(echo "$nosetup_out" | head -3)"
    FAIL=$((FAIL + 1))
fi

# 2.0.0 — a set-up vault that can't be read must NOT be offered onboarding.
check_unreadable() {
    local name="$1" cfg="$2" want="$3"
    local out ctx
    out=$(HOME="/tmp" CORTEX_BOOT_CONFIG="$cfg" bash "$REPO_ROOT/hooks/session-start" < /dev/null 2>/dev/null || echo "HOOK_ERROR")
    ctx=$(printf '%s' "$out" | python3 -c "import json,sys; print(json.load(sys.stdin)['hookSpecificOutput']['additionalContext'])" 2>/dev/null || true)
    if [[ "$ctx" == *"could not read the vault"* && "$ctx" == *"$want"* && "$ctx" == *"don't offer onboarding"* && "$ctx" != *"/cortex-onboard"* ]]; then
        echo "  PASS: $name — says vault unreadable, no onboarding offer"
        PASS=$((PASS + 1))
    else
        echo "  FAIL: $name"
        echo "    Got: $(echo "$out" | head -3)"
        FAIL=$((FAIL + 1))
    fi
}
BAD_CFG="/tmp/cortex-bad-config-$$.json"
printf '{"vault_path": "%s"' "$TEST_VAULT" > "$BAD_CFG"
check_unreadable "unparseable config" "$BAD_CFG" "config.json could not be read"
GONE_VAULT="/tmp/cortex-unmounted-vault-$$"
printf '{"vault_path": "%s", "schema_version": 1}' "$GONE_VAULT" > "$BAD_CFG"
check_unreadable "unreachable vault dir" "$BAD_CFG" "$GONE_VAULT"
rm -f "$BAD_CFG"
TEST_CONFIG="$SAVED_CONFIG"

# Test 3: L2 — cwd inside vault
run_boot_test "L2 — cwd inside vault" "--cwd $TEST_VAULT" \
    "data['activation_level'] == 2 and data['project'] is None"

# Test 2: L3 — cwd matches registered repo (needs registry + repo dir)
TEST_REPO="/tmp/cortex-test-repo-$$"
mkdir -p "$TEST_REPO"
mkdir -p "$TEST_VAULT/.claude/cortex"
mkdir -p "$TEST_VAULT/Work/TestClient/Test Project"

# Create a minimal project hub
cat > "$TEST_VAULT/Work/TestClient/Test Project/Test Project — Project Context.md" << 'HUBEOF'
---
type: project-context
project: "Test Project"
client: "TestClient"
status: "In Progress"
health: "on-track"
---

# Test Project — Project Context

## Stage Tracker
| Stage | Status | Notes |
|-------|--------|-------|
| Discovery & Brief | Complete | Done |
| Design / Wireframes | Complete | Done |
| Core Build | In Progress | Active |
| QA & Testing | Not Started | |

## Open Questions & Blockers
| # | Question / Blocker | Type | Owner | Status |
|---|-------------------|------|-------|--------|
| 1 | Waiting on API keys | Dependency | Client | Open |
| 2 | Color palette finalized? | Question | Design | Open |
| 3 | Old hosting resolved | Internal | Dev | Resolved |
HUBEOF

# Create project Changelog.md
cat > "$TEST_VAULT/Work/TestClient/Test Project/Changelog.md" << 'CEOF'
[2026-04-01] Decided to use Next.js for frontend
[2026-04-03] Switched from REST to GraphQL
[2026-04-05] Approved mobile-first approach
[2026-04-07] Deferred dark mode to v2
[2026-04-09] Locked header layout
[2026-04-10] Added search component
CEOF

# Create registry pointing test repo at this project
cat > "$TEST_VAULT/.claude/cortex/registry.json" << REOF
{
  "schema_version": 1,
  "projects": [
    {
      "id": "test-project",
      "vault_path": "Work/TestClient/Test Project",
      "context_file": "Test Project — Project Context.md",
      "repo_paths": ["$TEST_REPO"]
    }
  ]
}
REOF

run_boot_test "L3 — cwd matches registered repo" "--cwd $TEST_REPO" \
    "data['activation_level'] == 3 and data['project'] is not None and data['project']['id'] == 'test-project'"

# Test 2b: L3 — verify hub data is populated
run_boot_test "L3 — hub data populated" "--cwd $TEST_REPO" \
    "data['project']['stage'] == 'Core Build' and len(data['project']['blockers']) == 1 and 'API keys' in data['project']['blockers'][0] and len(data['project']['open_questions']) == 1 and len(data['project']['recent_decisions']) == 5"

# W3.5 — L2 boot surfaces registered project NAMES (not just bucket names) in
# the active_projects anchor. With the registry above, an L2 session (cwd inside
# vault) should list both buckets and the "Test Project" project name.
run_boot_test "L2 active_projects includes project NAMES (W3.5)" "--cwd $TEST_VAULT" \
    "data['activation_level'] == 2 and data['active_projects'] is not None and 'Test Project' in data['active_projects'] and 'Projects:' in data['active_projects']"

# Test 4: Memory cap
python3 -c "
for i in range(200):
    print(f'Line {i+1}: memory entry')
" > "$TEST_VAULT/memory.md"

run_boot_test "memory cap at 100" "--memory-cap 100" \
    "'Line 101' in data['memory'] and 'Line 1:' not in data['memory'] and 'Line 200' in data['memory']"

# Restore normal memory
echo "# Vault Memory" > "$TEST_VAULT/memory.md"

# Test 7: Dormant feature detection
python3 -c "
for i in range(120):
    print(f'[2026-04-{(i%28)+1:02d}] Entry {i+1}')
" > "$TEST_VAULT/_changelog.txt"

run_boot_test "dormant feature detection" "" \
    "data['feature_suggestion'] is not None and 'weekly_review' in data['feature_suggestion']"

# W3.3 — dormant suppression: the previous boot test just suggested
# weekly_review and wrote its last_suggested date, so a second boot the same
# day must NOT re-suggest the same (and only) dormant feature.
run_boot_test "dormant suppression (no re-suggest same day)" "" \
    "data['feature_suggestion'] is None"

# Clear the suppression state so later tests aren't affected.
rm -f "$TEST_VAULT/.claude/cortex/dormant-suggested.json"

# Restore normal changelog
echo "" > "$TEST_VAULT/_changelog.txt"

# Test: token budget — large memory gets truncated when budget is small
python3 -c "
import sys
# Generate ~20k chars of memory
content = ('memory line padded to ~80 chars per line ' * 250)
print(content)
" > "$TEST_VAULT/memory.md"

run_boot_test "token budget truncates oversized memory" "--budget-chars 2000 --memory-cap 1000" \
    "'_budget' in data and 'memory' in data['_budget']['truncated']"

# Test: budget=0 disables truncation entirely
run_boot_test "token budget=0 disables gate" "--budget-chars 0 --memory-cap 1000" \
    "'_budget' not in data"

# 2.0.0 — a sectioned memory.md is summarized as a section index with line
# ranges instead of its tail.
python3 -c "
print('# Vault Memory')
print('## Filing Decisions')
for i in range(30): print(f'- decision {i}')
print('## Session Log')
for i in range(300): print(f'### Session {i}'); print('long log line ' * 20)
" > "$TEST_VAULT/memory.md"
run_boot_test "sectioned memory.md becomes a section index" "" \
    "'Filing Decisions (lines 2-32)' in data['memory'] and 'Session Log' in data['memory'] and '300 entries' in data['memory'] and 'long log line' not in data['memory']"

# 2.0.0 — the rendered session block stays under the default 8000-char budget
# even with an oversized personality.md and changelog.
cp "$TEST_VAULT/personality.md" "$TEST_VAULT/personality.md.bak"
python3 -c "print('padding paragraph about the user ' * 800)" >> "$TEST_VAULT/personality.md"
python3 -c "
for i in range(40): print(f'[2026-11-21 10:{i:02d}] UPDATED | FILE: note{i}.md | DEST: Work/ | NOTE: ' + 'x' * 400)
" > "$TEST_VAULT/_changelog.txt"
budget_len=$(HOME="/tmp" CORTEX_BOOT_CONFIG="$TEST_CONFIG" bash "$REPO_ROOT/hooks/session-start" < /dev/null 2>/dev/null \
    | python3 -c "import json,sys; d=json.load(sys.stdin); print(len(d['hookSpecificOutput']['additionalContext']))" 2>/dev/null || echo 99999)
if [[ "$budget_len" -lt 8000 ]]; then
    echo "  PASS: rendered session block under 8000 chars ($budget_len)"
    PASS=$((PASS + 1))
else
    echo "  FAIL: rendered session block is $budget_len chars (budget 8000)"
    FAIL=$((FAIL + 1))
fi
mv "$TEST_VAULT/personality.md.bak" "$TEST_VAULT/personality.md"

# 2.0.0 — ESC / BEL in _changelog.txt must still give valid hook JSON.
printf '[2026-11-21 10:00] UPDATED | FILE: a.md | NOTE: color \033[31mred\033[0m bell \007 end\n' > "$TEST_VAULT/_changelog.txt"
ctrl_ok=$(HOME="/tmp" CORTEX_BOOT_CONFIG="$TEST_CONFIG" bash "$REPO_ROOT/hooks/session-start" < /dev/null 2>/dev/null \
    | python3 -c "import json,sys; c=json.load(sys.stdin)['hookSpecificOutput']['additionalContext']; print('yes' if '\x1b[31mred' in c and '\x07' in c else 'no')" 2>/dev/null || echo "invalid")
if [[ "$ctrl_ok" == "yes" ]]; then
    echo "  PASS: control characters in recent activity give valid JSON"
    PASS=$((PASS + 1))
else
    echo "  FAIL: control characters broke the hook JSON ($ctrl_ok)"
    FAIL=$((FAIL + 1))
fi
echo "" > "$TEST_VAULT/_changelog.txt"
echo "$TEST_VAULT" > "$CLAUDE_PLUGIN_DATA/session-cache/vault-path.txt"

# Restore normal memory
echo "# Vault Memory" > "$TEST_VAULT/memory.md"

echo
echo "session-start (v2 integration):"

# Test 8: Full L3 session block
# Override HOME to prevent finding real config, use CORTEX_BOOT_CONFIG for test config
v2_output=$(cd "$TEST_REPO" && HOME="/tmp" \
    CORTEX_BOOT_CONFIG="$TEST_CONFIG" \
    bash "$REPO_ROOT/hooks/session-start" < /dev/null 2>/dev/null || echo "HOOK_ERROR")

v2_pass=true
for pattern in "cortex-session" "Level: L3" "Project: Test Project" "Stage: Core Build" "Blockers (1)" "How to use this" "L3: open your first reply" "Profile (summary of personality.md)" "User: Test User"; do
    if ! echo "$v2_output" | grep -q "$pattern"; then
        echo "  FAIL: L3 session block — missing '$pattern'"
        echo "    Got: $(echo "$v2_output" | head -5)"
        FAIL=$((FAIL + 1))
        v2_pass=false
        break
    fi
done
if $v2_pass; then
    echo "  PASS: L3 session block"
    PASS=$((PASS + 1))
fi

# 2.0.0 — no forced skill call and no shouting in the session block.
if echo "$v2_output" | grep -qE "cortex-boot|EXTREMELY|MUST|not negotiable"; then
    echo "  FAIL: session block still forces cortex-boot or shouts"
    FAIL=$((FAIL + 1))
else
    echo "  PASS: session block has no forced skill call"
    PASS=$((PASS + 1))
fi

# Test 10: vault-path is cached for downstream hooks (replaces the v1.x
# capture-rules/trigger-phrases caching that was removed in the refactor).
if [[ -f "$CLAUDE_PLUGIN_DATA/session-cache/vault-path.txt" ]]; then
    cached_vault="$(cat "$CLAUDE_PLUGIN_DATA/session-cache/vault-path.txt")"
    if [[ "$cached_vault" == "$TEST_VAULT" ]]; then
        echo "  PASS: vault-path cached"
        PASS=$((PASS + 1))
    else
        echo "  FAIL: vault-path cached (wrong path: $cached_vault)"
        FAIL=$((FAIL + 1))
    fi
else
    echo "  FAIL: vault-path cached (file missing)"
    FAIL=$((FAIL + 1))
fi

# Test 11: hub-schema parser agreement (W1.1).
# Python parse_hub and JS read_hub must extract the SAME blockers/questions
# from the same hub, and the same items from every format in
# tests/fixtures/hubs — the cross-language guard that keeps the two parsers from
# drifting apart again.
echo
echo "hub-schema parser agreement (Python parse_hub == JS read_hub):"
FIXTURE_VAULT="$REPO_ROOT/mcp-servers/cortex-vault/tests/fixtures/vault"
MCP_DIR="$REPO_ROOT/mcp-servers/cortex-vault"
BC_PATH="$REPO_ROOT/hooks/lib/boot-context.py"
if command -v python3 >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
  agree_out="$(python3 - "$FIXTURE_VAULT" "$MCP_DIR" "$BC_PATH" <<'PYEOF'
import importlib.util, json, subprocess, sys
vault, mcp_dir, bc_path = sys.argv[1], sys.argv[2], sys.argv[3]
proj = "Work/TBL/Test Client/Test Project"
ctx = "Test Project — Project Context.md"

spec = importlib.util.spec_from_file_location("boot_context", bc_path)
bc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bc)
py = bc.parse_hub(vault, {"vault_path": proj, "context_file": ctx})
py_set = {"blockers": sorted(py["blockers"]), "open_questions": sorted(py["open_questions"])}

node_src = (
    "require('./tools/read-hub.js').handler({project_path:process.argv[1]}, process.argv[2])"
    ".then(r=>{const d=JSON.parse(r.content[0].text);"
    "console.log(JSON.stringify({blockers:d.blockers.sort(),open_questions:d.open_questions.sort()}));});"
)
node = subprocess.run(["node", "-e", node_src, proj, vault], cwd=mcp_dir,
                      capture_output=True, text=True)
js_set = json.loads(node.stdout.strip())
import glob, os
hubs = sorted(glob.glob(os.path.join(os.path.dirname(bc_path), "..", "..", "tests", "fixtures", "hubs", "*.md")))
items_src = (
    "const h=require('./lib/hub-schema.js'),fs=require('fs');"
    "console.log(JSON.stringify(process.argv.slice(1).map(f=>{const t=fs.readFileSync(f,'utf8');"
    "return [h.hubIsReadable(t),h.parseHubItems(t).map(i=>[i.id,i.text,i.blocker,i.open])]})));"
)
js_items = json.loads(subprocess.run(["node", "-e", items_src, *hubs], cwd=mcp_dir,
                                     capture_output=True, text=True).stdout)
for f, js_hub in zip(hubs, js_items):
    found, items = bc.parse_hub_items(open(f, encoding="utf-8").read())
    py_hub = [found, [[i["id"], i["text"], i["blocker"], i["open"]] for i in items]]
    if py_hub != js_hub:
        print("MISMATCH %s py=%s js=%s" % (os.path.basename(f), py_hub, js_hub))
        sys.exit()
if hubs and py_set == js_set and py_set["blockers"]:
    print("OK, %d hub formats, " % len(hubs) + json.dumps(py_set))
else:
    print("MISMATCH py=%s js=%s err=%s" % (json.dumps(py_set), json.dumps(js_set), node.stderr.strip()))
PYEOF
)"
  if [[ "$agree_out" == OK* ]]; then
    echo "  PASS: parsers agree ($agree_out)"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: parser disagreement — $agree_out"
    FAIL=$((FAIL + 1))
  fi
else
  echo "  SKIP: python3 or node not available"
fi

# Test 12: boot-context token-budget behavior (W1.4).
echo
echo "boot-context token budget (W1.4):"
if command -v python3 >/dev/null 2>&1; then
  if python3 "$REPO_ROOT/tests/test_boot_budget.py" >/dev/null 2>&1; then
    echo "  PASS: budget reserves bucket list, drops overflow cleanly, signals truncation"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: boot budget tests"
    FAIL=$((FAIL + 1))
  fi
else
  echo "  SKIP: python3 not available"
fi

echo
echo "=== Results: $PASS passed, $FAIL failed ==="

# Cleanup — only temp directories, never touches a real vault
rm -rf "$CLAUDE_PLUGIN_DATA"
rm -rf "$TEST_VAULT"
rm -f "$TEST_CONFIG"
rm -rf "$TEST_REPO"

[ "$FAIL" -eq 0 ] && exit 0 || exit 1
