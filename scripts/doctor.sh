#!/usr/bin/env bash
set -u

missing=0
if [ -r /etc/os-release ]; then
  . /etc/os-release
  printf '[info] Execution environment: %s\n' "${PRETTY_NAME:-${ID:-Linux}}"
fi
check_command() {
  if command -v "$1" >/dev/null 2>&1; then
    printf '[ok] %s: %s\n' "$1" "$(command -v "$1")"
  else
    printf '[missing] %s\n' "$1"
    missing=1
  fi
}

for tool in node pnpm git cargo rustc cc pkg-config; do check_command "$tool"; done
for tool in cargo rustc; do
  if command -v "$tool" >/dev/null 2>&1; then
    if version="$("$tool" --version 2>&1)"; then
      printf '[ok] %s\n' "$version"
    else
      printf '[missing] %s is on PATH but cannot run: %s\n' "$tool" "$version"
      missing=1
    fi
  fi
done
if command -v node >/dev/null 2>&1; then
  if node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 12) ? 0 : 1)' >/dev/null 2>&1; then
    printf '[ok] Node.js satisfies the project requirement (>=22.12.0)\n'
  else
    printf '[missing] A working Node.js >=22.12.0; update Node.js before running pnpm install\n'
    missing=1
  fi
fi
if command -v pkg-config >/dev/null 2>&1; then
  for library in webkit2gtk-4.1 gtk+-3.0 librsvg-2.0; do
    if pkg-config --exists "$library"; then
      printf '[ok] %s %s\n' "$library" "$(pkg-config --modversion "$library")"
    else
      printf '[missing] %s\n' "$library"
      missing=1
    fi
  done
fi
if [ "$missing" -ne 0 ]; then
  printf '\nSee docs/development.md. On Arch Linux or Ubuntu/Debian, run bash scripts/install-linux-deps.sh.\n'
  printf 'On Arch, install missing frontend tools with: sudo pacman -S --needed nodejs pnpm\n'
  printf 'If Rust is missing on Arch: sudo pacman -S --needed rustup; rustup toolchain install stable --profile minimal --component rustfmt --component clippy\n'
  printf 'If Rust is installed but missing from PATH, run: source "$HOME/.cargo/env"\n'
  exit 1
fi
printf '\nLinux development prerequisites are ready. Run pnpm tauri dev.\n'
