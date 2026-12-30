#!/bin/sh
# Installs BuddyTG: curl -fsSL https://tg.buddytools.org/install.sh | sh
#
# BUDDYTG_VERSION=1.1.0        install that version instead of the latest
# BUDDYTG_INSTALL_DIR=/path    install there instead of ~/.local/bin
set -eu

fail() {
  echo "BuddyTG was not installed: $1" >&2
  exit 1
}

# Everything runs from main, so a download cut off halfway runs nothing.
main() {
  releases="${BUDDYTG_RELEASES_URL:-https://github.com/OxFrancesco/BuddyTG/releases}"
  install_dir="${BUDDYTG_INSTALL_DIR:-$HOME/.local/bin}"

  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "it runs on macOS and Linux, not $(uname -s)." ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) arch=arm64 ;;
    x86_64 | amd64) arch=x64 ;;
    *) fail "there is no build for $(uname -m)." ;;
  esac
  # A terminal running under Rosetta reports x86_64 on an Apple silicon Mac.
  if [ "$os" = darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; fi
  if [ "$os" = linux ] && [ -n "$(find /lib -maxdepth 1 -name 'ld-musl-*' 2>/dev/null)" ]; then
    fail "the Linux build needs glibc, and this system uses musl. Build it from source: https://github.com/OxFrancesco/BuddyTG"
  fi
  command -v curl >/dev/null || fail "curl is missing."

  archive="buddytg-$os-$arch.tar.gz"
  if [ -n "${BUDDYTG_VERSION:-}" ]; then base="$releases/download/v${BUDDYTG_VERSION#v}"; else base="$releases/latest/download"; fi

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  echo "Downloading $archive"
  curl -fSL --progress-bar "$base/$archive" -o "$tmp/$archive" || fail "could not download $base/$archive"
  curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "could not download the checksums."
  expected="$(awk -v name="$archive" '$2 == name { print $1 }' "$tmp/SHA256SUMS")"
  if command -v sha256sum >/dev/null; then actual="$(sha256sum "$tmp/$archive" | cut -d ' ' -f 1)"
  else actual="$(shasum -a 256 "$tmp/$archive" | cut -d ' ' -f 1)"; fi
  [ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "the checksum of $archive does not match."

  tar -xzf "$tmp/$archive" -C "$tmp"
  chmod 755 "$tmp/buddytg"
  version="$("$tmp/buddytg" --version)" || fail "the program does not start on this system."
  mkdir -p "$install_dir"
  # Copy beside the target, then rename, so a running copy keeps working.
  cp "$tmp/buddytg" "$install_dir/.buddytg.$$"
  mv -f "$install_dir/.buddytg.$$" "$install_dir/buddytg"

  echo "Installed BuddyTG $version in $install_dir"
  case ":$PATH:" in
    *":$install_dir:"*) echo "Next: buddytg login" ;;
    *)
      echo "That folder is not on your PATH yet. Add this line to your shell's startup file, then open a new terminal:"
      echo "  export PATH=\"$install_dir:\$PATH\""
      echo "Next: $install_dir/buddytg login"
      ;;
  esac
}

main "$@"
