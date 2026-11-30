#!/usr/bin/env bash
# Registers Facet with the Linux desktop so the dock, Alt+Tab and the app grid show its logo.
# GNOME on Wayland ignores the icon a window sets: it looks up a .desktop file named after the
# window's app id, which is the binary name ("facet", since enableGTKAppId is off). Installed
# packages bring their own entry; this is for a binary run from the repo or an AppImage.
# Usage: scripts/install-desktop.sh [path to the facet binary or AppImage]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="${1:-}"
if [ -z "$BIN" ]; then
  for b in "$ROOT/target/release/facet" "$ROOT/target/debug/facet"; do
    [ -x "$b" ] && { BIN="$b"; break; }
  done
fi
[ -n "$BIN" ] && [ -x "$BIN" ] || { echo "no facet binary: build it first or pass its path" >&2; exit 1; }
BIN="$(realpath "$BIN")"

DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
for pair in "32x32:32x32.png" "128x128:128x128.png" "256x256:128x128@2x.png" "512x512:icon.png"; do
  dir="$DATA/icons/hicolor/${pair%%:*}/apps"
  mkdir -p "$dir"
  cp "$ROOT/icons/${pair#*:}" "$dir/facet.png"
done

mkdir -p "$DATA/applications"
cat > "$DATA/applications/facet.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Facet
Comment=Chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode
Exec="$BIN"
Icon=facet
Terminal=false
Categories=Development;Utility;
StartupWMClass=facet
DESKTOP

command -v update-desktop-database >/dev/null && update-desktop-database "$DATA/applications" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$DATA/icons/hicolor" || true
echo "Facet registered: $DATA/applications/facet.desktop -> $BIN"
