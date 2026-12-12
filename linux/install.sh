#!/bin/sh
# Add Katib to Ubuntu's desktop (for your user only):
#   * "Katib" in the applications menu;
#   * .brhn files are known as AlBurhan files and open in Katib with a double click;
#   * Katib in "Open With" for folders and .lean files.
#
#   sh linux/install.sh            install
#   sh linux/install.sh --remove   remove
#
# Each of these runs linux/katib.sh (Docker), so keep this folder where it is.
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
apps=${XDG_DATA_HOME:-$HOME/.local/share}/applications
mime=${XDG_DATA_HOME:-$HOME/.local/share}/mime
desktop=$apps/katib.desktop

if [ "$1" = "--remove" ]; then
  rm -f "$desktop" "$mime/packages/katib-alburhan.xml"
  update-mime-database "$mime" 2>/dev/null || true
  update-desktop-database "$apps" 2>/dev/null || true
  echo "Katib was removed."
  exit 0
fi

chmod +x "$here/linux/katib.sh"
mkdir -p "$apps" "$mime/packages"
cat > "$mime/packages/katib-alburhan.xml" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="text/x-alburhan">
    <sub-class-of type="text/plain"/>
    <comment>AlBurhan file</comment>
    <glob pattern="*.brhn"/>
  </mime-type>
  <mime-type type="text/x-lean">
    <sub-class-of type="text/plain"/>
    <comment>Lean file</comment>
    <glob pattern="*.lean"/>
  </mime-type>
</mime-info>
EOF
cat > "$desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Katib
Name[ar]=كاتب
Comment=The editor for AlBurhan and Lean
Exec="$here/linux/katib.sh" %f
Icon=$here/src-tauri/icons/128x128.png
Terminal=false
Categories=Development;TextEditor;
MimeType=text/x-alburhan;text/x-lean;inode/directory;
EOF
update-mime-database "$mime" 2>/dev/null || true
update-desktop-database "$apps" 2>/dev/null || true
xdg-mime default katib.desktop text/x-alburhan 2>/dev/null || true
echo "Done. Double-click a .brhn file, or right-click a folder > Open With > Katib."
