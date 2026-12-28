#!/usr/bin/env bash
# Runs in each eval's empty workspace, with HOME set to a temporary folder.
# The workspace becomes the made-up vault and Cortex is pointed at it.
set -euo pipefail
python3 "$1/mkvault.py" "$PWD"
mkdir -p "$PWD/_repos/bramble-app" "$HOME/.claude/cortex"
printf '# bramble-app\n\nNext.js app. Run `npm run dev`. Never commit .env.local.\n' > "$PWD/_repos/bramble-app/CLAUDE.md"
printf '{"vault_path":"%s","schema_version":1,"budget_chars":8000}\n' "$PWD" > "$HOME/.claude/cortex/config.json"
