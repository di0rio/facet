#!/usr/bin/env bash
# Downloads the pinned rtk-oss (Apache-2.0) build for this host into binaries/, after checking
# its SHA256 against the release's checksums.txt. Optional first argument: a target triple.
set -euo pipefail

VERSION="1.2.1"
BASE="https://github.com/rtk-ai/rtk/releases/download/v${VERSION}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/binaries"

triple="${1:-}"
if [ -z "$triple" ]; then
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) triple=x86_64-unknown-linux-musl ;;
    Linux-aarch64 | Linux-arm64) triple=aarch64-unknown-linux-musl ;;
    Darwin-x86_64) triple=x86_64-apple-darwin ;;
    Darwin-arm64) triple=aarch64-apple-darwin ;;
    MINGW* | MSYS* | CYGWIN*) triple=x86_64-pc-windows-msvc ;;
    *) echo "no rtk-oss build for $(uname -s)-$(uname -m)" >&2; exit 1 ;;
  esac
fi
case "$triple" in *windows*) ext=zip ;; *) ext=tar.gz ;; esac
asset="rtk-oss-${triple}.${ext}"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# GitHub's download CDN sometimes answers a one-off error (a 618 once failed a release build);
# the checksum below still guards what finally arrives.
get() { curl -fsSL --retry 5 --retry-all-errors --retry-delay 3 "$1" -o "$2"; }
get "$BASE/checksums.txt" "$tmp/checksums.txt"
get "$BASE/$asset" "$tmp/$asset"

want="$(awk -v a="$asset" '$2 == a { print $1 }' "$tmp/checksums.txt")"
[ -n "$want" ] || { echo "$asset is not in checksums.txt" >&2; exit 1; }
if command -v sha256sum >/dev/null; then got="$(sha256sum "$tmp/$asset" | cut -d' ' -f1)"
else got="$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)"; fi
[ "$got" = "$want" ] || { echo "checksum mismatch for $asset" >&2; exit 1; }

mkdir -p "$OUT" "$tmp/x"
if [ "$ext" = zip ]; then unzip -q "$tmp/$asset" -d "$tmp/x"; else tar -xzf "$tmp/$asset" -C "$tmp/x"; fi
bin="$(find "$tmp/x" -type f \( -name rtk -o -name rtk.exe \) | head -n1)"
[ -n "$bin" ] || { echo "no rtk binary inside $asset" >&2; exit 1; }
cp "$bin" "$OUT/$(basename "$bin")"
chmod +x "$OUT/$(basename "$bin")"
echo "rtk-oss ${VERSION} ($triple) -> $OUT/$(basename "$bin")"
