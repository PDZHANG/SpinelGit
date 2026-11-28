#!/usr/bin/env bash
set -euo pipefail

dry_run=false
family=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=true; shift ;;
    --distro)
      if [ "$#" -lt 2 ]; then printf 'Expected --distro arch|debian\n' >&2; exit 2; fi
      family="$2"; shift 2 ;;
    --help|-h)
      printf 'Usage: bash scripts/install-linux-deps.sh [--dry-run] [--distro arch|debian]\n'
      exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

if [ -z "$family" ]; then
  if [ -r /etc/os-release ]; then
    # os-release describes the machine running this script, including derivatives.
    . /etc/os-release
  fi
  case " ${ID:-} ${ID_LIKE:-} " in
    *' arch '*) family=arch ;;
    *' debian '*|*' ubuntu '*) family=debian ;;
    *)
      if command -v pacman >/dev/null 2>&1; then family=arch
      elif command -v apt-get >/dev/null 2>&1; then family=debian
      fi ;;
  esac
fi
case "$family" in
  arch|debian) ;;
  *)
    printf 'Supported families: Arch Linux and Debian/Ubuntu. See https://v2.tauri.app/start/prerequisites/ for other distributions.\n' >&2
    exit 2 ;;
esac

if [ "$(id -u)" -eq 0 ]; then
  elevate=()
else
  elevate=(sudo)
fi

run() {
  if [ "$dry_run" = true ]; then
    printf 'Would run:'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

printf 'Dependency family: %s\n' "$family"
rustup_command="$(command -v rustup || true)"
if [ -z "$rustup_command" ] && [ -x "$HOME/.cargo/bin/rustup" ]; then
  rustup_command="$HOME/.cargo/bin/rustup"
fi
if [ "$family" = arch ]; then
  frontend_packages=()
  if ! command -v node >/dev/null 2>&1; then frontend_packages+=(nodejs); fi
  if ! command -v pnpm >/dev/null 2>&1; then frontend_packages+=(pnpm); fi
  if [ -z "$rustup_command" ] && { ! command -v cargo >/dev/null 2>&1 || ! command -v rustc >/dev/null 2>&1; }; then
    frontend_packages+=(rustup)
    rustup_command=rustup
  fi
  run "${elevate[@]}" pacman -S --needed base-devel pkgconf git curl wget file webkit2gtk-4.1 gtk3 openssl appmenu-gtk-module libappindicator-gtk3 librsvg xdotool "${frontend_packages[@]}"
  if [ -n "$rustup_command" ]; then
    # Run as the invoking user, not through sudo. The repository selects stable.
    run "$rustup_command" toolchain install stable --profile minimal --component rustfmt --component clippy
  fi
else
  run "${elevate[@]}" apt-get update
  run "${elevate[@]}" apt-get install -y build-essential pkg-config git curl file libwebkit2gtk-4.1-dev libssl-dev librsvg2-dev libxdo-dev libayatana-appindicator3-dev
fi
if [ "$dry_run" = true ]; then
  printf '\nDry run complete; no system changes were made.\n'
  exit 0
fi
printf '\nSystem packages installed. Run bash scripts/doctor.sh to check Node.js, pnpm, Rust and native dependencies.\n'
if [ -x "$HOME/.cargo/bin/cargo" ] && ! command -v cargo >/dev/null 2>&1; then
  printf 'Cargo exists outside PATH. In your current terminal run: source "$HOME/.cargo/env"\n'
fi
