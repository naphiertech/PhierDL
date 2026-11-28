# 0002 — Editorial Light & Obsidian Contrast Chapters for the Landing Page

Status: accepted

While the PhierDL desktop application (`src/`) strictly follows `DESIGN.md`'s uniform light/dark chrome and compact uppercase sidebar labels, the public marketing site (`website/`) adopts an editorial 5-chapter layout alternating Geist Light (`#fafafa`) and Deep Obsidian (`#0c0c0d`) surfaces, removing decorative eyebrow labels, hero pill badges, and multi-card icon bento grids. Keeping the desktop app's utilitarian tokens untouched while letting the landing page rely on larger Geist Sans display scale, structured monochrome ASCII framing, and open unboxed visual sections prevents the site from reading like a dense dashboard and improves first-screen clarity.

## Considered Options

- **Uniform `#fafafa` light page with 6-card bento grid (v1)**: Strictest match to `DESIGN.md` marketing examples, but produced excessive card borders and copy density across 7 sections.
- **Full Obsidian dark page (Griffin-style)**: High visual drama, but diverged too far from PhierDL's default Geist light desktop identity.
- **External component library (`@uiarc/*` via shadcn)**: Adds registry configuration and component overhead unnecessary for a 5-section single-route site.

## Consequences

- `website/` stays zero-extra-dependency (pure Tailwind CSS v4 + Geist Sans / Geist Mono) while adopting Arc / editorial restraint (no eyebrows, no card walls, short copy).
- `DESIGN.md` continues to govern the desktop app (`src/`) and the live interactive PhierDL UI preview inside `LaptopPreview` unchanged.
