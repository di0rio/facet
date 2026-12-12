#!/usr/bin/env bash
# Adds one latest.json entry per installer (`{os}-{arch}-{installer}`) to a draft release.
#
#   scripts/updater-json.sh <owner/repo> <release id>
#
# The updater looks up `{os}-{arch}-{installer}` for the way the app was installed and falls back
# to `{os}-{arch}`. tauri-action writes only the fallback, with one file per OS (AppImage, MSI),
# so a .deb or .rpm install gets the AppImage and dpkg/rpm refuse it, and an NSIS install gets
# the MSI, which installs a second copy next to it. The bundler signs no .deb/.rpm: those are
# signed here with TAURI_SIGNING_PRIVATE_KEY (and _PASSWORD).
#
# Needs gh (signed in, or GH_TOKEN), jq and the repo's node_modules (bun install): the signer is
# the lockfile's @tauri-apps/cli, since it runs with the update key in its environment. DRY_RUN=1 prints latest.json instead of uploading.
set -euo pipefail

repo=$1
release="repos/$repo/releases/$2"
tauri="$(cd "$(dirname "$0")/.." && pwd)/node_modules/.bin/tauri"
[ -x "$tauri" ] || { echo "no $tauri: run bun install first" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

json=$(gh api "$release")
tag=$(jq -r .tag_name <<<"$json")
download() { gh api -H "Accept: application/octet-stream" "repos/$repo/releases/assets/$1" >"$2"; }
asset_id() { jq -r --arg n "$1" '.assets[] | select(.name == $n) | .id' <<<"$json"; }

download "$(asset_id latest.json)" latest.json
# This release's own URLs, not releases/latest/download: that one moves when the next release
# comes out, so an app that checked just before would download the new file with the old
# signature (the macOS archives have no version in their name).
base="https://github.com/$repo/releases/download/$tag/"
jq --arg b "$base" '.platforms |= map_values(.url = $b + (.url | split("/") | last))' \
  latest.json >tmp.json
mv tmp.json latest.json

for name in $(jq -r '.assets[].name' <<<"$json"); do
  case $name in
    *_amd64.AppImage) key=linux-x86_64-appimage ;;
    *_amd64.deb) key=linux-x86_64-deb ;;
    *.x86_64.rpm) key=linux-x86_64-rpm ;;
    *_x64_*.msi) key=windows-x86_64-msi ;;
    *_x64-setup.exe) key=windows-x86_64-nsis ;;
    *_aarch64.app.tar.gz) key=darwin-aarch64-app ;;
    *_x64.app.tar.gz) key=darwin-x86_64-app ;;
    *) continue ;;
  esac
  sig_id=$(asset_id "$name.sig")
  if [[ -n $sig_id ]]; then
    download "$sig_id" "$name.sig"
  else
    download "$(asset_id "$name")" "$name"
    "$tauri" signer sign "$name" >/dev/null
  fi
  jq --arg k "$key" --arg url "$base$name" --rawfile sig "$name.sig" \
    '.platforms[$k] = {signature: $sig, url: $url}' latest.json >tmp.json
  mv tmp.json latest.json
done

jq '.platforms | map_values(.url)' latest.json
# A renamed package would be skipped above without a word, and that install would fall back to
# another format it cannot install: stop here and the release stays a draft.
for key in linux-x86_64-{appimage,deb,rpm} windows-x86_64-{msi,nsis} darwin-{aarch64,x86_64}-app; do
  jq -e --arg k "$key" '.platforms[$k]' latest.json >/dev/null || { echo "no $key in latest.json"; exit 1; }
done
if [[ -z ${DRY_RUN:-} ]]; then
  gh release upload "$tag" latest.json --clobber -R "$repo"
fi
