## Agent skills

### Issue tracker

Issues and specs are tracked as local markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Documentation gate

Every user-facing feature or behavioral change MUST create or update its spec under `.scratch/<feature-slug>/spec.md` (with `Status:` kept current, plus `extensions/browser/README.md` when browser extension behavior changes) before declaring work done or committing. Never commit feature or behavior changes in `src/`, `crates/`, or `extensions/` without matching documentation.

### Releases

When bumping versions, cutting a release, or modifying Windows packaging, the Tauri auto-updater, `.github/workflows/release.yml`, or website release fetching, follow `docs/agents/release.md`.
