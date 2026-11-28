"use client";

import { useState, type ReactNode } from "react";
import {
  Check,
  Clock,
  Film,
  KeyRound,
  Music,
  ShieldCheck,
  Volume2,
} from "lucide-react";

export interface LiveViewProps {
  tick: number;
}

function LiveCardShell({
  testUi,
  header,
  footer,
  children,
}: {
  testUi: string;
  header: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-ui={testUi}
      className="flex h-full w-full flex-col justify-between bg-[#fafafa] p-4 text-left sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-hairline)] pb-2.5">
        {header}
      </div>
      <div className="my-auto py-2.5">{children}</div>
      <div className="font-mono-tabular flex items-center justify-between gap-2 border-t border-[var(--color-hairline)] pt-2 text-[11px] text-[var(--color-body)]">
        {footer}
      </div>
    </div>
  );
}

const BASE_SEGMENTS = [68, 62, 76, 58, 65, 72, 54, 61] as const;
const TOTAL_ARCHIVE_MB = 348.0;

export function SpeedLiveView({ tick }: LiveViewProps) {
  const step = tick % 12;
  const speeds = [44.8, 46.8, 48.2, 46.1];
  const speed = speeds[tick % speeds.length];
  const segPcts = BASE_SEGMENTS.map((base) => Math.min(99, base + step * 2));
  const avgRatio =
    segPcts.reduce((sum, pct) => sum + pct, 0) / (segPcts.length * 100);
  const downloadedMb = (TOTAL_ARCHIVE_MB * avgRatio).toFixed(1);

  return (
    <LiveCardShell
      testUi="phierdl-live-speed"
      header={
        <>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
              blender-4.4.0-windows-x64.zip
            </p>
            <p className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
              Inspector · 8 parallel byte ranges
            </p>
          </div>
          <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--color-hairline)] bg-white px-2 py-0.5 text-[12px] font-medium text-[var(--color-ink)]">
            {speed.toFixed(1)} MB/s
          </span>
        </>
      }
      footer={
        <>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>SHA-256 · ETag resume</span>
          </span>
          <span className="whitespace-nowrap">
            {downloadedMb} / {TOTAL_ARCHIVE_MB.toFixed(1)} MB
          </span>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {segPcts.map((pct, idx) => (
          <div
            key={idx}
            className="rounded-[6px] border border-[var(--color-hairline)] bg-white p-1.5 sm:p-2"
          >
            <div className="font-mono-tabular flex items-center justify-between text-[10px] text-[var(--color-mute)]">
              <span>0{idx + 1}</span>
              <span className="text-[var(--color-ink)]">{pct}%</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-hairline)]">
              <div
                className="h-full rounded-full bg-[#171717] transition-[width] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </LiveCardShell>
  );
}

const FORMAT_PRESETS = [
  { id: "best_mp4", label: "Best MP4 · 1080p", meta: "H.264 + AAC", icon: Film },
  { id: "720p_mp4", label: "720p MP4", meta: "Compact", icon: Film },
  { id: "audio_m4a", label: "Audio only · M4A", meta: "256 kbps", icon: Music },
] as const;

export function SnifferLiveView() {
  const [selected, setSelected] = useState<string>("best_mp4");

  return (
    <LiveCardShell
      testUi="phierdl-live-sniffer"
      header={
        <>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
              Confirm download · Media format
            </p>
            <p className="font-mono-tabular truncate text-[11px] text-[var(--color-mute)]">
              HLS (.m3u8) · Referer &amp; Origin preserved
            </p>
          </div>
          <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--color-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--color-body)]">
            yt-dlp
          </span>
        </>
      }
      footer={
        <>
          <span className="truncate">+ episode-04-en.vtt subtitle</span>
          <span className="shrink-0 text-[var(--color-ink)]">Video/</span>
        </>
      }
    >
      <div className="space-y-1.5">
        {FORMAT_PRESETS.map((preset) => {
          const Icon = preset.icon;
          const active = selected === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelected(preset.id)}
              aria-pressed={active}
              className={`phier-press flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] border px-3 py-2 text-left text-[12px] transition-colors ${
                active
                  ? "border-[#171717] bg-white font-medium text-[var(--color-ink)]"
                  : "border-[var(--color-hairline)] bg-white/70 text-[var(--color-body)] hover:bg-white"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon
                  size={13}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span className="truncate">{preset.label}</span>
              </span>
              <span className="font-mono-tabular flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--color-mute)]">
                <span>{preset.meta}</span>
                {active ? (
                  <Check
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="text-[#0070f3]"
                  />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </LiveCardShell>
  );
}

const HLS_ESTIMATED_TOTAL_MB = 166.2;
const HLS_FRAGMENT_COUNT = 142;

export function AudioLiveView({ tick }: LiveViewProps) {
  const fragIndex = 48 + (tick % 14);
  const ratio = fragIndex / HLS_FRAGMENT_COUNT;
  const pct = Math.round(ratio * 100);
  const downloadedMb = (HLS_ESTIMATED_TOTAL_MB * ratio).toFixed(1);

  return (
    <LiveCardShell
      testUi="phierdl-live-audio"
      header={
        <>
          <div className="flex min-w-0 items-center gap-2">
            <Volume2
              size={15}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-[var(--color-ink)]"
            />
            <span className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
              Demuxed HLS master upgrade
            </span>
          </div>
          <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-full bg-[#0070f3]/10 px-2 py-0.5 text-[11px] font-medium text-[#0070f3]">
            AAC muxed
          </span>
        </>
      }
      footer={
        <>
          <span className="text-[var(--color-mute)]">Honest VBR ~ estimate</span>
          <span className="whitespace-nowrap text-[var(--color-mute)]">
            Exact size on finish
          </span>
        </>
      }
    >
      <div className="space-y-2">
        <div className="font-mono-tabular space-y-1.5 rounded-[8px] border border-[var(--color-hairline)] bg-white p-2.5 text-[11px] sm:p-3">
          <div className="flex items-center justify-between gap-2 text-[var(--color-mute)]">
            <span className="truncate">.../1080p/playlist.m3u8</span>
            <span className="shrink-0">leaf</span>
          </div>
          <div className="border-l-2 border-[#171717] pl-2.5 font-medium text-[var(--color-ink)]">
            ↑ Auto-upgraded to master.m3u8
          </div>
          <div className="flex items-center justify-between gap-2 text-[var(--color-body)]">
            <span className="truncate">#EXT-X-MEDIA:TYPE=AUDIO</span>
            <span className="shrink-0 text-[#0070f3]">ffmpeg</span>
          </div>
        </div>

        <div className="rounded-[8px] border border-[var(--color-hairline)] bg-white p-2.5">
          <div className="font-mono-tabular flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--color-ink)]">
              {downloadedMb} MB / ~{HLS_ESTIMATED_TOTAL_MB.toFixed(1)} MB
            </span>
            <span className="shrink-0 text-[var(--color-mute)]">
              seg {fragIndex}/{HLS_FRAGMENT_COUNT} · {pct}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-hairline)]">
            <div
              className="h-full rounded-full bg-[#171717] transition-[width] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </LiveCardShell>
  );
}

const LOCAL_ITEMS = [
  { icon: Clock, label: "Overnight queue", value: "01:00–06:00 · max 2" },
  { icon: KeyRound, label: "Loopback Bridge", value: "127.0.0.1:47832" },
  { icon: ShieldCheck, label: "Database", value: "phierdl.db · SQLite" },
] as const;

export function LocalLiveView() {
  return (
    <LiveCardShell
      testUi="phierdl-live-local"
      header={
        <>
          <span className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
            Local storage &amp; Queues
          </span>
          <span className="font-mono-tabular shrink-0 whitespace-nowrap rounded-[6px] border border-[var(--color-hairline)] bg-white px-2 py-0.5 text-[11px] text-[var(--color-body)]">
            0 telemetry
          </span>
        </>
      }
      footer={
        <>
          <span className="truncate text-[var(--color-mute)]">
            Downloads\PhierDL\&#123;Video,Archives&#125;
          </span>
          <span className="shrink-0 text-[var(--color-ink)]">100% offline</span>
        </>
      }
    >
      <div className="space-y-2 text-[12px]">
        {LOCAL_ITEMS.map(({ icon: Icon, label, value }) => (
          <div
            key={label}
            className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--color-hairline)] bg-white px-3 py-2"
          >
            <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--color-ink)]">
              <Icon
                size={13}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0"
              />
              <span className="truncate">{label}</span>
            </span>
            <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--color-body)]">
              {value}
            </span>
          </div>
        ))}
      </div>
    </LiveCardShell>
  );
}
