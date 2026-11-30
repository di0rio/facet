#!/usr/bin/env bash
# Puts a "Download" section with direct links, one block per OS, above the generated notes of a
# release. Built from the assets that were really uploaded, so a failed macOS build simply leaves
# macOS out instead of linking to a file that does not exist.
#
#   scripts/release-notes.sh <owner/repo> <release id>
#
# Needs gh (signed in, or GH_TOKEN) and jq. Running it twice does not duplicate the section.
# DRY_RUN=1 prints the new body instead of saving it.
set -euo pipefail

repo=$1
release="repos/$repo/releases/$2"
marker='<!-- facet-downloads -->'

json=$(gh api "$release")
tag=$(jq -r .tag_name <<<"$json")
body=$(jq -r '.body // ""' <<<"$json")

# Everything after the marker is GitHub's generated notes; drop an older Download section.
if grep -qF "$marker" <<<"$body"; then
  body=$(awk -v m="$marker" 'found && (NF || text) { text = 1; print } index($0, m) { found = 1 }' <<<"$body")
fi

# First package whose name matches the regex. .sig, latest.json and the updater archives are
# for the app, not for people.
find_asset() {
  jq -r --arg re "$1" '[.assets[].name | select(test("\\.(sig|json|tar\\.gz|zip)$") | not)
    | select(test($re))][0] // empty' <<<"$json"
}

# Markdown link to the asset, with its size.
link() {
  local mb
  mb=$(jq -r --arg n "$1" '.assets[] | select(.name == $n) | .size / 1048576 * 10 | round / 10' <<<"$json")
  printf '[%s](https://github.com/%s/releases/download/%s/%s) (%s MB)' "$1" "$repo" "$tag" "$1" "$mb"
}

exe=$(find_asset '-setup\.exe$')
msi=$(find_asset '\.msi$')
appimage=$(find_asset '\.AppImage$')
deb=$(find_asset '\.deb$')
rpm=$(find_asset '\.rpm$')
mac_arm=$(find_asset 'aarch64\.dmg$')
mac_intel=$(find_asset 'x64\.dmg$')

out=$(mktemp)
trap 'rm -f "$out"' EXIT
{
  echo '## Download'
  echo
  echo 'Pick the file for your system below. After the first install, Facet checks for new versions by itself (Settings → About).'
  echo
  echo "Facet doesn't include the AI agents: it runs their official command-line tools with your own accounts. Install and sign in to at least one, for example Claude Code (\`npm i -g @anthropic-ai/claude-code\`, then \`claude\` and \`/login\`). Settings shows which agents are ready and the install command for the others; the full list is in the [README](https://github.com/$repo#agents)."

  if [[ -n $exe ]]; then
    echo
    echo '### Windows 10 and 11 (64-bit)'
    echo
    echo "**$(link "$exe")** ← most people want this one"
    echo
    echo 'Double-click it and follow the installer.'
    if [[ -n $msi ]]; then
      echo
      echo "Alternative: $(link "$msi"), for installs managed by IT (Group Policy, Intune)."
    fi
    echo
    echo '> Windows may say **"Windows protected your PC"** because the installer is not code-signed yet. Click **More info → Run anyway**.'
  fi

  if [[ -n $appimage ]]; then
    echo
    echo '### Linux (64-bit, x86_64)'
    echo
    echo "**$(link "$appimage")** ← works on any distro and updates itself"
    echo
    echo '```bash'
    echo 'cd ~/Downloads'
    echo "chmod +x $appimage"
    echo "./$appimage"
    echo '```'
    echo
    echo 'If it does not open on Ubuntu 22.04 or newer, install FUSE 2: `sudo apt install libfuse2` (on 24.04 and later: `libfuse2t64`).'
    if [[ -n $deb || -n $rpm ]]; then
      echo
      echo 'Prefer your package manager? These install Facet like any other app, but to update you download the new file and install it again:'
      echo
      [[ -z $deb ]] || echo "- Ubuntu, Debian, Mint, Pop!_OS: $(link "$deb"), then \`sudo apt install ./$deb\`"
      [[ -z $rpm ]] || echo "- Fedora, openSUSE: $(link "$rpm"), then \`sudo dnf install ./$rpm\`"
    fi
  fi

  if [[ -n $mac_arm || -n $mac_intel ]]; then
    echo
    echo '### macOS 11 or newer'
    echo
    [[ -z $mac_arm ]] || echo "- **Apple Silicon** (M1 and newer): $(link "$mac_arm")"
    [[ -z $mac_intel ]] || echo "- **Intel**: $(link "$mac_intel")"
    echo
    echo 'Not sure which Mac you have? Apple menu → About This Mac: "Chip: Apple M…" is Apple Silicon, "Processor: Intel" is Intel.'
    echo
    echo 'Open the `.dmg` and drag Facet to Applications. Facet is not notarized by Apple yet, so the first launch is blocked: right-click Facet → **Open** → **Open** (or System Settings → Privacy & Security → **Open Anyway**). If macOS says the app is damaged, run `xattr -cr /Applications/Facet.app` in Terminal.'
  fi

  echo
  echo "$marker"
  echo
  echo "$body"
} >"$out"

if [[ -n ${DRY_RUN:-} ]]; then
  cat "$out"
else
  gh api "$release" -X PATCH -F "body=@$out" >/dev/null
fi
