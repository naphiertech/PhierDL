# 11: End-to-end hardening, accessibility & unslop audit, and Windows release build

**What to build:** Verify the complete PhierDL application under real concurrent load, failure modes, visual/accessibility craft standards, and Windows release packaging so the first version is genuinely shippable.

**Blocked by:** 07: Auto-categorization, duplicate policies & searchable download history, 08: Streaming file integrity verification (SHA-256, SHA-512, MD5, SHA-1), 09: System tray, close-to-tray, native notifications & quiet clipboard monitor, 10: Authenticated loopback HTTP bridge & Manifest V3 browser companion extension

**Status:** ready-for-human

- [x] Full Rust test suite passes with zero warnings (`cargo test`, `cargo clippy --all-targets --all-features -- -D warnings`), including concurrent multi-download stress, crash-recovery, and rate-limit tests
- [x] Full frontend verification passes (`tsc --noEmit`, Vitest behavioral suite, production Vite build)
- [x] Visual and `unslop` audit confirms faithful `DESIGN.md` compliance across Light, Dark, and custom Accent states (4px spacing grid, 1px hairlines, `tabular-nums`, Lucide 16px/1.5px icons, zero gradients/glows/emojis, >= 4.5:1 contrast, reduced-motion support, full keyboard navigation)
- [ ] Windows Tauri release bundle builds cleanly and manual smoke test verifies launch, multi-connection download, pause/resume, checksum verification, tray minimize, and browser extension handoff *(optimized Windows executable `target/release/phierdl-desktop.exe` built cleanly; MSI/NSIS installer packaging via `@tauri-apps/cli` or `cargo-tauri` and manual GUI smoke test remain for human verification)*
