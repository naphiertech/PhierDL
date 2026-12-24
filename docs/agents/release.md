# Release Process

Authoritative checklist for cutting a new PhierDL release (`vX.Y.Z`), updating installer/updater config, or verifying post-release automation.

## Version Sync (Single SemVer Everywhere)

Every release MUST bump the exact same SemVer (`X.Y.Z`, no `v` prefix in manifests) across all files before tagging `vX.Y.Z`:

1. `Cargo.toml` (`[workspace.package].version`)
2. `package.json` (`version`)
3. `src-tauri/tauri.conf.json` (`version`)
4. `extensions/browser/manifest.json` (`version`)
5. `website/src/config/site.ts` (`fallbackRelease.version` as `vX.Y.Z`, `fallbackRelease.assetName` as `PhierDL_X.Y.Z_x64-setup.exe`, and `fallbackRelease.macAssetName` as `PhierDL_X.Y.Z_universal.dmg`)

`.github/workflows/release.yml` enforces manifest-to-tag parity and fails the build on any mismatch.

## Updater Signing Invariant

- `src-tauri/tauri.conf.json` -> `plugins.updater.pubkey` holds **only** the public key. Never commit private keys (`~/.tauri/phierdl.key`) or passwords.
- **Do not rotate the signing keypair after public users are installed** — existing PhierDL installs verify `latest.json` against their compiled-in `pubkey`, so rotating breaks in-app upgrades for older versions.
- Required GitHub Actions repository secrets:
  - `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/phierdl.key`)
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (only if the key is password-protected; omit for passwordless CI keys)
  - `VERCEL_DEPLOY_HOOK_URL` (optional; triggers instant landing page rebuild on publish)

## Pre-Release Verification Gate

Run all gates locally before committing a release bump:

```powershell
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm typecheck
pnpm test
pnpm --dir website typecheck
pnpm --dir website test
pnpm --dir website build
```

Update the matching feature spec under `.scratch/<slug>/spec.md` (with `Status:` current) per the Documentation gate in `AGENTS.md`.

## Cutting & Publishing a Release

1. Commit version bumps and docs to `main` and push:
   ```powershell
   git add -A
   git commit -m "chore(release): prepare vX.Y.Z"
   git push origin main
   ```
2. Trigger `.github/workflows/release.yml` either by pushing the matching tag:
   ```powershell
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
   or via GitHub UI **Actions -> Release Windows -> Run workflow** on `main` (which reads `version` from `src-tauri/tauri.conf.json` and creates tag `vX.Y.Z`).
3. Confirm the published GitHub Release contains all 8 expected assets:
   - `PhierDL_X.Y.Z_x64-setup.exe` + `.sig`
   - `PhierDL_X.Y.Z_universal.dmg`
   - `PhierDL.app.tar.gz` + `.sig`
   - `latest.json` (with `windows-x86_64`, `windows-x86_64-nsis`, `darwin-aarch64`, `darwin-x86_64`, `darwin-aarch64-app`, `darwin-x86_64-app`)
   - `phierdl-browser-companion.zip`
   - `SHA256SUMS.txt`
4. Sync local tags if triggered via `workflow_dispatch`:
   ```powershell
   git fetch --tags --force
   ```

## Post-Release Smoke Checks

- **Landing page (`phierdl.vercel.app`)**: Download CTA points to `PhierDL_X.Y.Z_x64-setup.exe`, shows `vX.Y.Z`, and Companion download links to `phierdl-browser-companion.zip`.
- **In-app auto-updater**: On a previous installed version, confirm startup banner or **Settings -> App updates -> Check for updates** detects `vX.Y.Z`, guards active transfers, downloads, and upgrades cleanly.
- **Clean-machine Windows check**: For packaging, WebView2, or media-tool (`yt-dlp` / `ffmpeg` / `deno`) changes, verify the NSIS installer on a clean Windows Sandbox/VM with zero dev tools installed.

## CI Workflow Gotchas

- Never reference `secrets.*` inside a GitHub Actions step `if:` expression; pass the secret in `env:` and check `[string]::IsNullOrWhiteSpace($env:...)` inside `pwsh`.
- Keep the repository **Public** so end users, `phierdl.vercel.app`, and `tauri-plugin-updater` can reach GitHub Releases and `latest.json` unauthenticated.
