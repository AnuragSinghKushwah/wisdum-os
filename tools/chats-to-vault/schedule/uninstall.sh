#!/bin/bash
# Stops the daily chats-to-vault timer and removes the files install.sh made.
# It does not touch your vault, your notes, your Keychain item or the log file.
set -euo pipefail

LABEL="com.wisdum.chats-to-vault"
PLIST_TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
CONFIG_FILE="$HOME/.config/chats-to-vault/config.sh"

if [ -f "$PLIST_TARGET" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST_TARGET" 2>/dev/null || true
  rm -f "$PLIST_TARGET"
  echo "Removed $PLIST_TARGET"
else
  echo "No timer file found at $PLIST_TARGET"
fi
rm -f "$CONFIG_FILE"
rmdir "$HOME/.config/chats-to-vault" 2>/dev/null || true
echo "Done. To also remove the saved key:  security delete-generic-password -a \"\$USER\" -s wisdum-chats-anthropic"
