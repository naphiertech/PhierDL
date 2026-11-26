# 07: Auto-categorization, duplicate policies & searchable download history

**What to build:** Automatically sort finished downloads into extension-based category folders, protect existing files with configurable duplicate filename policies, and provide fast searchable/filterable download history with one-click file actions.

**Blocked by:** 01: Tracer bullet — Single-stream download end-to-end, 06: Settings shell, Light/Dark/System themes, Accent colors & keyboard navigation

**Status:** ready-for-agent

- [ ] Built-in categories (`Documents`, `Archives`, `Video`, `Audio`, `Software`, `Images`, `Other`) automatically classify downloads by extension and route them to `<DefaultDir>/<Category>` unless overridden per download or disabled in Settings
- [ ] Users can edit category extension lists and destination folders inside Settings
- [ ] Duplicate filename policy defaults to automatic renaming (`file (1).ext`), with Settings options for Overwrite or Prompt when a destination path already exists
- [ ] Sidebar category filters, status filters (`All`, `Active`, `Queued`, `Completed`, `Failed`), and toolbar text search (matching filename or URL) query persisted history accurately
- [ ] Completed entries support Open File, Reveal in File Manager, Copy Source URL, and Remove from History (with optional delete-from-disk toggle), and display a clear missing-file indicator if moved or deleted externally
- [ ] Engine integration tests verify extension classification, custom category routing, auto-rename/overwrite duplicate policies, history filtering, and missing-file detection
- [ ] Frontend tests verify search/category filtering, duplicate prompt handling, and completed-item action triggers
