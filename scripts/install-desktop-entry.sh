#!/bin/bash
# Installs a launcher entry and icons so the app launcher, dock and bar show
# Nunchaku's own icon (the shell looks icons up by the window's app id, "nunchaku").
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
bin="$root/src-tauri/target/release/nunchaku"
[ -x "$bin" ] || bin="$root/src-tauri/target/debug/nunchaku"
for s in 32 64 128 256; do
  d="$HOME/.local/share/icons/hicolor/${s}x${s}/apps"
  mkdir -p "$d"
  magick "$root/src-tauri/icons/icon.png" -resize ${s}x${s} "$d/nunchaku.png"
done
# Scalable first: icon lookups prefer SVG over PNG, so a stale nunchaku.svg
# from anything else would win over the PNGs above.
mkdir -p "$HOME/.local/share/icons/hicolor/scalable/apps"
cp "$root/src-tauri/icons/icon.svg" "$HOME/.local/share/icons/hicolor/scalable/apps/nunchaku.svg"
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/nunchaku.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Nunchaku
Comment=Chat with Claude Code
Exec=$bin
Icon=nunchaku
Terminal=false
Categories=Development;
StartupWMClass=nunchaku
DESK
gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
update-desktop-database -q "$HOME/.local/share/applications" 2>/dev/null || true
echo "Installed nunchaku.desktop → $bin"
