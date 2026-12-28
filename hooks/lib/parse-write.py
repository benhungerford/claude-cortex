#!/usr/bin/env python3
"""Work out which vault file a PostToolUse event wrote.

stdin: the hook's JSON payload. argv: plugin data folder, config.json path.
Prints four lines: vault path, path inside the vault, action, session namespace.
Prints nothing when the event isn't a vault write worth logging.
"""
import hashlib
import json
import os
import re
import sys

ACTIONS = {
    "Write": "CREATED",
    "Edit": "UPDATED",
    "mcp__obsidian__write_note": "CREATED",
    "mcp__obsidian__patch_note": "UPDATED",
    "mcp__obsidian__update_frontmatter": "UPDATED",
    "mcp__obsidian__move_note": "MOVED",
    "mcp__obsidian__manage_tags": "TAGGED",
}
OPERATIONAL = {"_changelog.txt", "_pipeline_state.json", "_session_manifest.md"}


def session_namespace(data):
    """Same rule as cortex_session_ns in hooks/session-start."""
    raw = data.get("session_id") or os.environ.get("CLAUDE_SESSION_ID") or ""
    if not raw:
        cwd = os.environ.get("PWD") or "/"
        raw = "cwd-" + hashlib.sha1(cwd.encode()).hexdigest()[:16]
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(raw))[:64] or "default"


def read_text(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


def vault_path(plugin_data, config, ns):
    cache = os.path.join(plugin_data, "session-cache")
    for path in (os.path.join(cache, "ns", ns, "vault-path.txt"), os.path.join(cache, "vault-path.txt")):
        found = read_text(path)
        if found:
            return found
    try:
        return json.loads(read_text(config) or "{}").get("vault_path") or ""
    except (ValueError, AttributeError):
        return ""


def action_for(tool, tool_input, response):
    # Write replaces a whole file. Claude Code says whether it was there before.
    if tool == "Write" and isinstance(response, dict) and response.get("type") == "update":
        return "UPDATED"
    if tool == "mcp__obsidian__write_note" and tool_input.get("mode") in ("append", "prepend"):
        return "UPDATED"
    return ACTIONS[tool]


def main():
    plugin_data, config = sys.argv[1:3]
    data = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace"))
    tool, tool_input = data.get("tool_name"), data.get("tool_input") or {}
    if tool not in ACTIONS:
        return
    key = {"Write": "file_path", "Edit": "file_path", "mcp__obsidian__move_note": "newPath"}.get(tool, "path")
    target = tool_input.get(key)
    ns = session_namespace(data)
    vault = vault_path(plugin_data, config, ns)
    if not target or not vault or not os.path.isdir(vault):
        return
    # Compare real paths, so a vault reached through a symlink still matches.
    root = os.path.realpath(vault)
    full = os.path.realpath(target if tool in ("Write", "Edit") else os.path.join(root, target.lstrip("/")))
    if not full.startswith(root + os.sep) or os.path.basename(full) in OPERATIONAL:
        return
    print(root, os.path.relpath(full, root), action_for(tool, tool_input, data.get("tool_response")), ns, sep="\n")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError):
        pass
