#!/usr/bin/env bash
set -euo pipefail

source_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
install_dir="$HOME/.local/opt/spinelgit"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
applications_dir="$data_dir/applications"
icons_dir="$data_dir/icons/hicolor"
desktop_file="$applications_dir/dev.spinel.git.desktop"

if [[ "$install_dir" == *$'\n'* || "$install_dir" == *$'\r'* || "$install_dir" == *%* ]]; then
  echo 'Home paths containing newlines or percent signs are not supported.' >&2
  exit 1
fi
for command in sha256sum desktop-file-validate update-desktop-database gtk-update-icon-cache; do
  command -v "$command" >/dev/null || { echo "Missing command: $command" >&2; exit 1; }
done
expected="$(awk '$2 == "spinel-git" { print $1 }' "$source_root/releases/SHA256SUMS")"
[[ "$expected" =~ ^[[:xdigit:]]{64}$ ]] || { echo 'Invalid release checksum. Run pnpm package:linux first.' >&2; exit 1; }
actual="$(sha256sum "$source_root/releases/spinel-git")"
[[ "${actual%% *}" == "$expected" ]] || { echo 'Release checksum mismatch.' >&2; exit 1; }

# Some desktops cache decoded images by pathname, even after the file changes.
# A content-derived name gives a new logo a new cache key without restarting the shell.
icon_hash="$(sha256sum "$source_root/public/spinel.svg")"
icon_name="dev.spinel.git-${icon_hash:0:16}"
install -d -m755 "$install_dir" "$applications_dir"
binary_tmp="$(mktemp "$install_dir/.spinel-git.XXXXXX")"
desktop_tmp="$(mktemp --suffix=.desktop "$applications_dir/.spinelgit-XXXXXX")"
trap 'rm -f -- "$binary_tmp" "$desktop_tmp"' EXIT
install -m755 "$source_root/releases/spinel-git" "$binary_tmp"

# Escape the executable according to the Desktop Entry Exec quoting rules.
desktop_exec="${install_dir//\\/\\\\}/spinel-git"
desktop_exec="${desktop_exec//\"/\\\"}"
desktop_exec="${desktop_exec//\$/\\\$}"
desktop_exec="${desktop_exec//\`/\\\`}"
desktop_exec="${desktop_exec//\\/\\\\}"
cat > "$desktop_tmp" <<DESKTOP
[Desktop Entry]
Version=1.0
Type=Application
Name=SpinelGit
GenericName=Git Client
GenericName[zh_CN]=Git 客户端
Comment=Review changes, commit and manage Git repositories
Comment[zh_CN]=查看改动、提交和管理 Git 仓库
Exec="$desktop_exec"
Icon=$icon_name
Terminal=false
StartupNotify=true
StartupWMClass=spinel-git
Categories=Development;RevisionControl;
Keywords=Git;GitHub;Repository;Commit;版本控制;仓库;
DESKTOP
desktop-file-validate "$desktop_tmp"
for size in 32 64 128 256 512; do
  install -d -m755 "$icons_dir/${size}x${size}/apps"
  case "$size" in
    32) source_icon="$source_root/src-tauri/icons/32x32.png" ;;
    64) source_icon="$source_root/src-tauri/icons/64x64.png" ;;
    128) source_icon="$source_root/src-tauri/icons/128x128.png" ;;
    256) source_icon="$source_root/src-tauri/icons/128x128@2x.png" ;;
    512) source_icon="$source_root/src-tauri/icons/icon.png" ;;
  esac
  install -m644 "$source_icon" "$icons_dir/${size}x${size}/apps/$icon_name.png"
  install -m644 "$source_icon" "$icons_dir/${size}x${size}/apps/dev.spinel.git.png"
done
install -d -m755 "$icons_dir/scalable/apps"
install -m644 "$source_root/public/spinel.svg" "$icons_dir/scalable/apps/$icon_name.svg"
install -m644 "$source_root/public/spinel.svg" "$icons_dir/scalable/apps/dev.spinel.git.svg"
mv -f -- "$binary_tmp" "$install_dir/spinel-git"
install -m644 "$source_root/releases/BUILD-INFO.txt" "$install_dir/BUILD-INFO.txt"
chmod 644 "$desktop_tmp"
mv -f -- "$desktop_tmp" "$desktop_file"
update-desktop-database "$applications_dir"
gtk-update-icon-cache -f -t "$icons_dir"
cmp "$source_root/releases/spinel-git" "$install_dir/spinel-git"

# SpinelOS provides an explicit application-catalog refresh action. It also
# rebuilds window icons, allowing Dock and Alt+Tab to pick up the new pathname.
if [[ "${XDG_CURRENT_DESKTOP:-}" == *SpinelOS* ]] && command -v gdbus >/dev/null; then
  if ! gdbus call --session --dest org.spinelos.shell --object-path /org/spinelos/shell \
    --method org.gtk.Actions.Activate sync-desktop '[]' '{}' >/dev/null; then
    echo 'Installed successfully; refresh the desktop application catalog to update running-window icons.' >&2
  fi
fi
printf 'Installed: %s\nMenu entry: %s\nIcon: %s\n' "$install_dir/spinel-git" "$desktop_file" "$icon_name"
