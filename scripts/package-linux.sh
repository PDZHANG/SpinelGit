#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$repo_root"
if [[ "${1:-}" != "" && "${1:-}" != "--skip-build" ]] || (( $# > 1 )); then
  echo 'Usage: bash scripts/package-linux.sh [--skip-build]' >&2
  exit 2
fi
if [[ "${1:-}" != "--skip-build" ]]; then
  pnpm tauri build --bundles appimage
fi

version="$(node -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).version")"
architecture="$(uname -m)"
target_dir="$(cargo metadata --manifest-path src-tauri/Cargo.toml --no-deps --format-version 1 | node -e "let input='';process.stdin.on('data',chunk=>input+=chunk).on('end',()=>process.stdout.write(JSON.parse(input).target_directory))")"
release_dir="$target_dir/release"
binary="$release_dir/spinel-git"
shopt -s nullglob
appimages=("$release_dir/bundle/appimage/SpinelGit_${version}_"*.AppImage)
if [[ ! -x "$binary" ]] || (( ${#appimages[@]} != 1 )); then
  echo 'Expected a release executable and exactly one AppImage for this version. Run pnpm tauri build --bundles appimage first.' >&2
  exit 1
fi

output="$repo_root/releases"
mkdir -p -- "$output"
install -m755 -- "$binary" "$output/spinel-git"
staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
mkdir -p -- "$staging/SpinelGit"
install -m755 -- "$binary" "$staging/SpinelGit/spinel-git"
install -m644 -- src-tauri/icons/128x128.png "$staging/SpinelGit/spinelgit.png"
cat > "$staging/SpinelGit/使用说明.txt" <<'EOF'
SpinelGit · Linux 原生版

解压后双击 spinel-git，或在解压目录运行：
  ./spinel-git

无需 pnpm、Cargo 或开发服务器。此原生版使用系统的 Git、GTK 3 和
WebKitGTK 4.1，适合已装好依赖的 Arch / SpinelOS 本机。
首次启动后点击 Open repository，选择本地 Git 仓库。
支持查看改动、提交、创建与切换分支、Fetch、Push、仅快进 Pull。

AppImage 是另一个独立文件。若文件管理器未允许执行，先运行：
  chmod +x SpinelGit_*.AppImage
再双击或通过终端启动。
EOF
archive="SpinelGit_${version}_linux_${architecture}.tar.gz"
tar -czf "$output/$archive" -C "$staging" SpinelGit
install -m755 -- "${appimages[0]}" "$output/$(basename -- "${appimages[0]}")"
cat > "$output/BUILD-INFO.txt" <<EOF
SpinelGit $version
Architecture: $architecture
Built on: $(date -u +'%Y-%m-%dT%H:%M:%SZ')
Source base: $(git rev-parse HEAD)
Source: current local checkout, including uncommitted changes
Native dependencies: system Git, GTK 3, WebKitGTK 4.1
EOF
(
  cd -- "$output"
  sha256sum -- spinel-git "$archive" "$(basename -- "${appimages[0]}")" > SHA256SUMS
)
printf 'Linux packages are ready in %s\n' "$output"
ls -lh -- "$output/spinel-git" "$output/$archive" "$output/$(basename -- "${appimages[0]}")"
