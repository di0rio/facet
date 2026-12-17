# Releases and auto-update

Facet updates itself with `tauri-plugin-updater`, reading `latest.json` from the latest GitHub Release of `di0rio/facet`. Every package is signed (minisign); without the right key the app refuses the update.

**The repository must be public.** The updater downloads `latest.json` and the packages without signing in, so a private repo answers 404 and the app never sees an update.

Platforms: Windows (NSIS/MSI), Linux (AppImage, plus `.deb`/`.rpm`) and macOS (Apple Silicon and Intel `.dmg`). Each install updates with its own format: `scripts/updater-json.sh` adds a `{os}-{arch}-{installer}` entry to `latest.json` for every package (the updater looks that up first) and signs the `.deb`/`.rpm`, which the bundler leaves unsigned. A `.deb`/`.rpm` update asks for the password through `pkexec`. macOS builds are ad-hoc signed (`bundle.macOS.signingIdentity: "-"`), not notarized: there is no Apple Developer ID, so Gatekeeper asks once on first launch. Every platform is required: a failed build keeps the release a draft.

## One-time setup

Done: the key exists, the secrets are set, the public key is in `tauri.conf.json` and the repo is public. The steps stay here in case the key ever has to be replaced.

1. Generate the key pair (the private key **never** goes into the repo):
   ```
   npx @tauri-apps/cli signer generate -w ~/.tauri/facet.key
   ```
   The current key (2026-11-30) has no password, so `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is not set.
2. Store the secrets in GitHub:
   ```
   gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/facet.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
   ```
3. Paste the contents of `~/.tauri/facet.key.pub` into `plugins.updater.pubkey` in `tauri.conf.json`.
4. Back up the private key: if it is lost, installed apps no longer accept updates.
5. Make the repository public (`gh repo edit di0rio/facet --visibility public --accept-visibility-change-consequences`).

## Publish a version

1. Bump the version in `Cargo.toml` and `tauri.conf.json` (same number, e.g. `0.2.0`) in the PR that ships the change. CI fails if the two differ.
2. Merge it. On every push to `main`, `release.yml` reads the version; if it has no tag and no release yet (drafts included), it releases it, tagged `v0.2.0` on that commit. A merge without a version bump releases nothing. No tag to push by hand: a tag pushed by a workflow with `GITHUB_TOKEN` would not start another workflow, so the release creates the tag itself when it is published.
   Pushing a tag by hand still works (`git tag v0.2.0 && git push origin v0.2.0`); the tag must match the version in the files.
3. `release.yml` creates a draft release, builds Windows, Linux and macOS in parallel, signs them and uploads the packages and `latest.json`. Once Windows and Linux are up, `scripts/release-notes.sh` writes a "Download" section above the generated notes (direct links per OS, built from the files actually uploaded, with install steps), then the release is published, and from then on installed apps see it. To redo the section on an existing release: `scripts/release-notes.sh di0rio/facet <release id>` (`DRY_RUN=1` only prints it).

If a build fails, the draft stays and blocks that version: use "Re-run failed jobs" (it keeps the draft), or delete the draft and re-run the whole workflow.

`ci.yml` builds the interface (`bun run build`), then runs fmt, clippy, the tests, and Biome and `tsc` on the interface (`bun run check`) on every pull request and push to `main`, on Linux and Windows.

The app checks by itself 1.5 s after launch, every half hour while it stays open and when the window comes back to the front (at most every ten minutes), and from the "Check for updates" button in Settings → About (`UpdateCheck` in `web/src/components/Updater.tsx`). A found update starts downloading in the background right away, so installing it does not fetch it again.
