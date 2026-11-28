import {
  Bell,
  Clock,
  FolderTree,
  Gauge,
  Radio,
  ShieldCheck,
  Volume2,
} from "lucide-react";

const SEGMENT_LANES = [
  { id: "01", pct: 94 },
  { id: "02", pct: 86 },
  { id: "03", pct: 72 },
  { id: "04", pct: 91 },
  { id: "05", pct: 64 },
  { id: "06", pct: 79 },
  { id: "07", pct: 58 },
  { id: "08", pct: 83 },
] as const;

export function FeatureBento() {
  return (
    <section
      id="features"
      className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[640px]">
          <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
            Architecture &amp; Capabilities
          </p>
          <h2 className="mt-3 text-[32px] font-semibold leading-[1.15] tracking-[-1.28px] text-[var(--color-ink)] sm:text-[40px]">
            Built like systems software, styled like documentation.
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            Every transfer runs natively in Rust with strict zero-unsafe memory
            guarantees, honest progress telemetry, and predictable local file
            organization.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* Card 1: Multi-segment HTTP Engine (wide) */}
          <article className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 lg:col-span-2">
            <div>
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <Gauge size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Multi-Segment HTTP Engine
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                Saturate your link with parallel byte-range transfers.
              </h3>
              <p className="mt-2 max-w-[540px] text-[14px] leading-[1.55] text-[var(--color-body)]">
                Split large archives, ISOs, and installers across concurrent
                HTTP range connections with automatic retry, ETag resume safety,
                and SHA-256 verification.
              </p>
            </div>

            <div className="mt-6 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
              <div className="font-mono-tabular mb-2.5 flex items-center justify-between text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                <span>8 parallel byte ranges</span>
                <span className="text-[var(--color-ink)]">46.8 MB/s</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SEGMENT_LANES.map((lane) => (
                  <div
                    key={lane.id}
                    className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-2"
                  >
                    <div className="font-mono-tabular flex items-center justify-between text-[12px] text-[var(--color-body)]">
                      <span>SEG {lane.id}</span>
                      <span>{lane.pct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-hairline)]">
                      <div
                        className="h-full rounded-full bg-[var(--color-ink)]"
                        style={{ width: `${lane.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </article>

          {/* Card 2: Demuxed HLS Audio Preservation */}
          <article className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6">
            <div>
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <Volume2 size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Demuxed HLS Safeguard
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                Never download silent HLS video again.
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-body)]">
                Modern streaming sites split video and audio into separate child
                playlists. PhierDL ranks and upgrades leaf manifests back to
                their verified master playlist so audio merges cleanly.
              </p>
            </div>

            <div className="font-mono-tabular mt-6 space-y-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3.5 text-[12px]">
              <div className="flex items-center justify-between text-[var(--color-body)]">
                <span className="truncate">.../1080p/playlist.m3u8</span>
                <span className="text-[var(--color-mute)]">LEAF</span>
              </div>
              <div className="border-l-2 border-[var(--color-ink)] pl-2.5 text-[var(--color-ink)]">
                ↑ Auto-upgraded to master.m3u8
              </div>
              <div className="flex items-center justify-between text-[var(--color-body)]">
                <span>+ EXT-X-MEDIA:AUDIO</span>
                <span className="text-[var(--color-link)]">MUXED MP4</span>
              </div>
            </div>
          </article>

          {/* Card 3: Universal Stream Sniffer */}
          <article className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6">
            <div>
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <Radio size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Universal Stream Sniffer
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                HLS, DASH, progressive MP4, and subtitles.
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-body)]">
                Passively detects playable non-DRM streams across embedded
                players, preserves exact{" "}
                <code className="font-mono-tabular text-[13px]">Referer</code>{" "}
                and{" "}
                <code className="font-mono-tabular text-[13px]">Origin</code>{" "}
                headers during Handoff to prevent 403s, and saves matching{" "}
                <code className="font-mono-tabular text-[13px]">.vtt</code>/
                <code className="font-mono-tabular text-[13px]">.srt</code>{" "}
                subtitles.
              </p>
            </div>

            <div className="font-mono-tabular mt-6 flex flex-wrap gap-1.5">
              {["HLS .m3u8", "DASH .mpd", "MP4 / WEBM", "VTT / SRT", "yt-dlp + ffmpeg"].map(
                (badge) => (
                  <span
                    key={badge}
                    className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 py-1 text-[12px] text-[var(--color-body)]"
                  >
                    {badge}
                  </span>
                ),
              )}
            </div>
          </article>

          {/* Card 4: Queues & Bandwidth Caps */}
          <article className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6">
            <div>
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <Clock size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Queues &amp; Speed Limits
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                Schedule overnight queues without choking calls.
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-body)]">
                Group transfers into named Queues with concurrency caps,
                start/stop schedules, and one-click global or per-transfer KB/s
                bandwidth throttling.
              </p>
            </div>

            <div className="font-mono-tabular mt-6 space-y-1.5 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3 text-[12px]">
              <div className="flex items-center justify-between text-[var(--color-ink)]">
                <span>Default Queue</span>
                <span>max 3 · active</span>
              </div>
              <div className="flex items-center justify-between text-[var(--color-body)]">
                <span>Overnight Queue</span>
                <span>01:00–06:00 · max 2</span>
              </div>
            </div>
          </article>

          {/* Card 5: Categories, Clipboard & Clickable Toasts */}
          <article className="flex flex-col justify-between rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6">
            <div>
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <FolderTree size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Categories, Clipboard &amp; Alerts
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                Sorted folders, clipboard URLs, and clickable alerts.
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-body)]">
                Optional clipboard monitoring catches copied links, Categories
                route files into{" "}
                <code className="font-mono-tabular text-[13px]">
                  Downloads\PhierDL\
                </code>{" "}
                subfolders, and clicking any Windows desktop notification jumps
                straight to that row.
              </p>
            </div>

            <div className="mt-6 flex items-center gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-3 py-2.5 text-[12px] text-[var(--color-body)]">
              <Bell size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-[var(--color-ink)]" />
              <span className="truncate">
                Completed · Click to reveal in Video/
              </span>
            </div>
          </article>

          {/* Card 6: Local-First Loopback Security + SQLite + Honest Telemetry */}
          <article className="flex flex-col justify-between gap-6 rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] p-6 md:col-span-2 lg:col-span-3 lg:flex-row lg:items-center">
            <div className="max-w-[620px]">
              <div className="flex items-center gap-2 text-[var(--color-mute)]">
                <ShieldCheck size={16} strokeWidth={1.6} aria-hidden="true" />
                <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4">
                  Local SQLite, Loopback Security &amp; Honest Progress
                </span>
              </div>
              <h3 className="mt-3 text-[20px] font-semibold leading-[1.3] tracking-[-0.4px] text-[var(--color-ink)]">
                Zero telemetry. Authenticated Loopback Bridge. Transparent VBR math.
              </h3>
              <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-body)]">
                Transfer history and Queue schedules persist locally in SQLite
                with zero cloud sync or tracking. The Browser Companion speaks
                exclusively to{" "}
                <code className="font-mono-tabular text-[13px]">127.0.0.1</code>{" "}
                using your Pairing Token, while VBR HLS streams display{" "}
                <code className="font-mono-tabular text-[13px]">~</code>{" "}
                estimated totals and advance by exact fragment counts until
                verified on disk.
              </p>
            </div>

            <div className="font-mono-tabular grid shrink-0 grid-cols-2 gap-2.5 sm:min-w-[320px]">
              <div className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                <p className="text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                  BRIDGE
                </p>
                <p className="mt-1 text-[13px] font-medium text-[var(--color-ink)]">
                  127.0.0.1:47832
                </p>
              </div>
              <div className="rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
                <p className="text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
                  HLS TELEMETRY
                </p>
                <p className="mt-1 text-[13px] font-medium text-[var(--color-ink)]">
                  ~166.2 MB · seg 48/142
                </p>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
