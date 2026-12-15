#!/bin/bash
# Sets up the daily chats-to-vault timer on this Mac. It copies a file into ~/Library/LaunchAgents
# and writes ~/.config/chats-to-vault/config.sh (paths only, no secrets). Undo with uninstall.sh.
#
# Usage:
#   tools/chats-to-vault/schedule/install.sh --vault "<your vault>" [--exports "<folder>"] \
#       [--max-cost 2] [--hour 21] [--no-load]
set -euo pipefail

LABEL="com.wisdum.chats-to-vault"
KEYCHAIN_ITEM="wisdum-chats-anthropic"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$HERE/../../.." && pwd)"
CONFIG_DIR="$HOME/.config/chats-to-vault"
PLIST_TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_FILE="$HOME/Library/Logs/chats-to-vault.log"

VAULT_DIR=""
EXPORTS_DIR=""
MAX_COST="2"
HOUR="21"
LOAD="yes"

while [ $# -gt 0 ]; do
  case "$1" in
    --vault) VAULT_DIR="${2:-}"; shift 2 ;;
    --exports) EXPORTS_DIR="${2:-}"; shift 2 ;;
    --max-cost) MAX_COST="${2:-}"; shift 2 ;;
    --hour) HOUR="${2:-}"; shift 2 ;;
    --no-load) LOAD="no"; shift ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$VAULT_DIR" ] || [ ! -d "$VAULT_DIR" ]; then
  echo "--vault must be an existing folder (your Obsidian vault)." >&2
  exit 2
fi
if ! [[ "$HOUR" =~ ^([0-9]|1[0-9]|2[0-3])$ ]]; then
  echo "--hour must be 0 to 23." >&2
  exit 2
fi
if ! [[ "$MAX_COST" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
  echo "--max-cost must be a number of dollars, like 2 or 0.5." >&2
  exit 2
fi
if [ -n "$EXPORTS_DIR" ] && [ ! -d "$EXPORTS_DIR" ]; then
  echo "--exports folder does not exist: $EXPORTS_DIR" >&2
  exit 2
fi

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "Cannot find node. Install Node.js 22 or newer first." >&2
  exit 2
fi
if [ ! -f "$REPO_DIR/platform/inputs/dist/index.js" ]; then
  echo "The packages are not built yet. Run: npm run build   (in $REPO_DIR)" >&2
  exit 2
fi

mkdir -p "$CONFIG_DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
{
  echo "# Written by install.sh. Paths only, no secrets."
  printf 'REPO_DIR=%q\n' "$REPO_DIR"
  printf 'NODE_BIN=%q\n' "$NODE_BIN"
  printf 'VAULT_DIR=%q\n' "$VAULT_DIR"
  printf 'EXPORTS_DIR=%q\n' "$EXPORTS_DIR"
  printf 'MAX_COST=%q\n' "$MAX_COST"
} > "$CONFIG_DIR/config.sh"

sed \
  -e "s|@RUN_SCRIPT@|$HERE/run-daily.sh|g" \
  -e "s|@HOUR@|$HOUR|g" \
  -e "s|@LOG_FILE@|$LOG_FILE|g" \
  "$HERE/$LABEL.plist" > "$PLIST_TARGET"
plutil -lint "$PLIST_TARGET" >/dev/null

echo "Wrote $CONFIG_DIR/config.sh"
echo "Wrote $PLIST_TARGET (runs every day at $HOUR:00, spending at most \$$MAX_COST per run)"

if ! security find-generic-password -a "$USER" -s "$KEYCHAIN_ITEM" >/dev/null 2>&1; then
  echo
  echo "Next: add your Anthropic key to the Keychain. Terminal asks for it, so it never lands in your shell history:"
  echo "  security add-generic-password -a \"\$USER\" -s $KEYCHAIN_ITEM -w"
fi

if [ "$LOAD" = "yes" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST_TARGET" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST_TARGET"
  echo
  echo "The timer is loaded. To run it once now:  launchctl kickstart gui/$(id -u)/$LABEL"
  echo "Log:                                     $LOG_FILE"
else
  echo "Not loaded (--no-load)."
fi
