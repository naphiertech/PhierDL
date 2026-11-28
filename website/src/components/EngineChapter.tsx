const SEGMENT_LANES = [94, 86, 72, 91, 64, 79, 58, 83] as const;

export function EngineChapter() {
  return (
    <section
      id="engine"
      className="bg-[#0c0c0d] py-28 text-[#ededed] sm:py-36"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[660px]">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#ededed] sm:text-[48px]">
            Built for speed. Honest about progress.
          </h2>
          <p className="mt-4 text-[17px] leading-[1.55] text-[#a1a1a1]">
            Zero telemetry, local SQLite persistence, and a native Rust engine
            that never guesses silently.
          </p>
        </div>

        {/* 3 open, unboxed visual-first columns separated by whitespace and top hairlines */}
        <div className="mt-16 grid grid-cols-1 gap-14 lg:grid-cols-3 lg:gap-10">
          {/* Pillar 1: Parallel HTTP */}
          <div className="border-t border-white/10 pt-8">
            <div className="rounded-[12px] bg-[#141416] p-5">
              <div className="font-mono-tabular flex items-baseline justify-between text-[12px] text-[#8f8f8f]">
                <span>8 byte ranges</span>
                <span className="text-[#ededed]">46.8 MB/s</span>
              </div>
              <div className="mt-4 grid grid-cols-4 gap-2">
                {SEGMENT_LANES.map((pct, index) => (
                  <div key={index} className="space-y-1.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#ededed]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="font-mono-tabular text-[11px] text-[#8f8f8f]">
                      {pct}%
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <h3 className="mt-6 text-[20px] font-semibold tracking-[-0.02em] text-[#ededed]">
              Parallel HTTP engine
            </h3>
            <p className="mt-2 text-[15px] leading-[1.55] text-[#a1a1a1]">
              Splits large archives across 8 range connections with resumable
              ETags and SHA-256 checks.
            </p>
          </div>

          {/* Pillar 2: Demuxed HLS Safeguard */}
          <div className="border-t border-white/10 pt-8">
            <div className="font-mono-tabular space-y-2.5 rounded-[12px] bg-[#141416] p-5 text-[12px]">
              <div className="flex items-center justify-between text-[#8f8f8f]">
                <span className="truncate">.../1080p/playlist.m3u8</span>
                <span>leaf</span>
              </div>
              <div className="border-l-2 border-[#ededed] pl-3 text-[#ededed]">
                ↑ Upgraded to master.m3u8
              </div>
              <div className="flex items-center justify-between text-[#a1a1a1]">
                <span>+ EXT-X-MEDIA:AUDIO</span>
                <span className="text-[#00dfd8]">muxed mp4</span>
              </div>
            </div>

            <h3 className="mt-6 text-[20px] font-semibold tracking-[-0.02em] text-[#ededed]">
              Demuxed HLS audio safeguard
            </h3>
            <p className="mt-2 text-[15px] leading-[1.55] text-[#a1a1a1]">
              Auto-upgrades leaf video playlists back to verified master
              manifests so downloads keep audio.
            </p>
          </div>

          {/* Pillar 3: Local Loopback, Queues & Honest VBR */}
          <div className="border-t border-white/10 pt-8">
            <div className="font-mono-tabular space-y-2.5 rounded-[12px] bg-[#141416] p-5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-[#8f8f8f]">Loopback bridge</span>
                <span className="text-[#ededed]">127.0.0.1:47832</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#8f8f8f]">HLS progress</span>
                <span className="text-[#ededed]">~166.2 MB · seg 48/142</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#8f8f8f]">Storage</span>
                <span className="text-[#a1a1a1]">Local SQLite</span>
              </div>
            </div>

            <h3 className="mt-6 text-[20px] font-semibold tracking-[-0.02em] text-[#ededed]">
              Local queues and honest math
            </h3>
            <p className="mt-2 text-[15px] leading-[1.55] text-[#a1a1a1]">
              Scheduled queues, clipboard links, clickable alerts, and
              fragment-driven progress bars.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
