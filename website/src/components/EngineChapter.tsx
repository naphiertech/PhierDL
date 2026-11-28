const FEATURE_TILES = [
  {
    id: "speed",
    title: "Parallel Rust Engine",
    caption: "Eight byte-range connections saturate your link.",
    image: "/images/feature-speed.jpg",
    alt: "Monochrome 3D illustration of eight parallel obsidian and frosted glass data rails converging into a silver collector block",
  },
  {
    id: "sniffer",
    title: "Universal Stream Sniffer",
    caption: "Catches HLS, DASH, MP4, and subtitles automatically.",
    image: "/images/feature-sniffer.jpg",
    alt: "Monochrome 3D illustration of frosted glass orbital rings capturing floating media frames around an obsidian optical lens",
  },
  {
    id: "audio",
    title: "Demuxed Audio Preserved",
    caption: "Auto-upgrades HLS playlists so video keeps sound.",
    image: "/images/feature-audio.jpg",
    alt: "Monochrome 3D illustration of a film ribbon and acoustic wave merging cleanly inside a frosted crystal prism",
  },
  {
    id: "local",
    title: "100% Local & Private",
    caption: "Local SQLite queues, loopback bridge, zero telemetry.",
    image: "/images/feature-local.jpg",
    alt: "Monochrome 3D illustration of a matte black vault cube and silver storage discs resting in a frosted glass tray",
  },
] as const;

export function EngineChapter() {
  return (
    <section id="engine" className="bg-white pb-24 pt-16 sm:pb-32 sm:pt-20">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[560px]">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            Built for speed. Simple by default.
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            Native Rust performance, clean media handoff, and zero clutter.
          </p>
        </div>

        {/* Scribblit-inspired 2x2 monochrome visual showcase — images do the talking */}
        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          {FEATURE_TILES.map((tile) => (
            <article
              key={tile.id}
              className="group overflow-hidden rounded-[20px] border border-black/[0.06] bg-[#f4f4f4]"
            >
              <div className="aspect-[16/10] w-full overflow-hidden bg-[#f4f4f4]">
                <img
                  src={tile.image}
                  alt={tile.alt}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-500 ease-[var(--ease-out-smooth)] group-hover:scale-[1.02]"
                />
              </div>
              <div className="border-t border-black/[0.05] bg-white px-6 py-5">
                <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
                  {tile.title}
                </h3>
                <p className="mt-1 text-[14px] text-[var(--color-body)]">
                  {tile.caption}
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
