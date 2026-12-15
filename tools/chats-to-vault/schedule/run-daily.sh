#!/bin/bash
# The daily run of chats-to-vault, started by the launchd timer (see install.sh).
# Paths come from ~/.config/chats-to-vault/config.sh. The Anthropic key comes from the Mac Keychain,
# so no secret is stored in any file.
set -euo pipefail

CONFIG="$HOME/.config/chats-to-vault/config.sh"
KEYCHAIN_ITEM="wisdum-chats-anthropic"

echo "=== $(date '+%Y-%m-%d %H:%M:%S') chats-to-vault starting ==="

if [ ! -f "$CONFIG" ]; then
  echo "Missing $CONFIG. Run tools/chats-to-vault/schedule/install.sh first." >&2
  exit 2
fi
# shellcheck source=/dev/null
source "$CONFIG"

if ! ANTHROPIC_API_KEY="$(security find-generic-password -a "$USER" -s "$KEYCHAIN_ITEM" -w 2>/dev/null)"; then
  echo "No Anthropic key in the Keychain (item $KEYCHAIN_ITEM). See tools/chats-to-vault/README.md." >&2
  osascript -e 'display notification "No Anthropic key in the Keychain. See the README." with title "Chats to vault"' || true
  exit 2
fi
export ANTHROPIC_API_KEY

args=(
  --vault "$VAULT_DIR"
  --claude-code "$HOME/.claude/projects"
  --max-cost "$MAX_COST"
  --settle-minutes 30
  --regrow-threshold 10
  --notify
)
for kind in chatgpt claude gemini; do
  if [ -n "$EXPORTS_DIR" ] && [ -d "$EXPORTS_DIR/$kind" ]; then
    args+=("--$kind" "$EXPORTS_DIR/$kind")
  fi
done

"$NODE_BIN" "$REPO_DIR/tools/chats-to-vault/run.mjs" "${args[@]}"
