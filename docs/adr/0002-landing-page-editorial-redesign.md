# 0002 — Light Monochrome Visual Editorial Direction for the Landing Page

Status: accepted

While the PhierDL desktop application (`src/`) uses utilitarian Geist chrome and compact uppercase sidebar labels, the public marketing site (`website/`) adopts a serene light-monochrome visual-first gallery layout (pure white `#ffffff` and soft pearl `#f4f4f4` surfaces, `#171717` ink, zero eyebrows or hero pill badges). Rather than dense text-heavy card walls or a heavy black laptop bezel, the hero frames the live interactive PhierDL desktop UI inside a soft pearl gallery showcase (`rounded-[24px] bg-[#efefef]`), pairs four bespoke monochrome 3D studio illustrations (`website/public/images/`) in a 2×2 grid that smoothly cross-fade into real-time PhierDL desktop app views on scroll, hover, or toggle (`Live view` / `Artwork`), pairs a scroll-triggered 3-scene animated Browser Companion walkthrough beside three scannable setup chapters, and closes with a fine-art monochrome mist CTA banner and airy light footer.

## Considered Options

- **6-card text bento + SpecStrip (v1)**: Too text-heavy and cluttered with eyebrow pills and nested borders.
- **Alternating Light + Deep Obsidian text chapters (v2)**: Improved contrast rhythm, but the dark engine columns and Companion section still relied heavily on prose instead of visual storytelling, and the black laptop bezel felt heavier than a pearl gallery frame.

## Consequences

- Five static monochrome assets (`feature-speed.jpg`, `feature-sniffer.jpg`, `feature-audio.jpg`, `feature-local.jpg`, `cta-backdrop.jpg`) live in `website/public/images/` and ship with zero runtime dependencies.
- `DESIGN.md` continues to govern the desktop app (`src/`), the live interactive PhierDL UI inside `LaptopPreview`, and the embedded real-time app fragments inside `EngineChapter` and `CompanionStage`.
