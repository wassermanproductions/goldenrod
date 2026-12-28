#!/usr/bin/env bash
# Goldenrod macOS installer
#
# Downloads the latest release and installs it to /Applications, bypassing
# the Gatekeeper "app is damaged" false alarm that macOS shows for
# browser-downloaded unsigned apps (terminal downloads aren't quarantined).
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/wassermanproductions/goldenrod/main/install.sh | bash
set -euo pipefail

REPO="wassermanproductions/goldenrod"
ASSET="Goldenrod-macOS-universal.zip"

DEST="/Applications"
if [ ! -w "$DEST" ]; then
  DEST="$HOME/Applications"
  mkdir -p "$DEST"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading the latest Goldenrod (universal — Apple Silicon & Intel)..."
curl -fL --progress-bar "https://github.com/$REPO/releases/latest/download/$ASSET" -o "$TMP/$ASSET"

echo "Installing to $DEST..."
rm -rf "$DEST/Goldenrod.app"
ditto -x -k "$TMP/$ASSET" "$DEST"
xattr -cr "$DEST/Goldenrod.app" 2>/dev/null || true

echo "✓ Goldenrod installed — launching."
open "$DEST/Goldenrod.app"
