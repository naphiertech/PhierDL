"use client";

import { ArrowDownToLine, Check, FolderOpen, Pause, Play, Puzzle } from "lucide-react";

import { TUTORIAL_STEPS, type PlaybackState } from "./timeline";

interface CompanionStageProps {
  playback: PlaybackState;
  isPlaying: boolean;
  reducedMotion: boolean;
  onTogglePlay: () => void;
  onSelectScene: (index: 0 | 1 | 2) => void;
}

interface CursorPose {
  xPct: number;
  yPct: number;
  clicking: boolean;
}

function getCursorPose(sceneIndex: 0 | 1 | 2, beat: 0 | 1 | 2): CursorPose {
  if (sceneIndex === 0) {
    if (beat === 0) return { xPct: 82, yPct: 24, clicking: false };
    if (beat === 1) return { xPct: 24, yPct: 40, clicking: true };
    return { xPct: 54, yPct: 68, clicking: false };
  }
  if (sceneIndex === 1) {
    if (beat === 0) return { xPct: 82, yPct: 52, clicking: true };
    if (beat === 1) return { xPct: 56, yPct: 57, clicking: false };
    return { xPct: 77, yPct: 80, clicking: true };
  }
  if (beat === 0) return { xPct: 84, yPct: 16, clicking: true };
  if (beat === 1) return { xPct: 79, yPct: 53, clicking: false };
  return { xPct: 79, yPct: 53, clicking: true };
}

function AnimatedPointer({
  pose,
  hidden,
}: {
  pose: CursorPose;
  hidden: boolean;
}) {
  if (hidden) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-30 transition-all duration-700 ease-[var(--ease-out-smooth)]"
      style={{
        left: `${pose.xPct}%`,
        top: `${pose.yPct}%`,
        transform: `translate(-4px, -4px) scale(${pose.clicking ? 0.9 : 1})`,
      }}
    >
      {pose.clicking ? (
        <span className="absolute -left-2 -top-2 h-6 w-6 rounded-full border border-[#0070f3]/60 bg-[#0070f3]/15" />
      ) : null}
      <svg
        viewBox="0 0 20 20"
        width="18"
        height="18"
        fill="#171717"
        stroke="#ffffff"
        strokeWidth="1.4"
        strokeLinejoin="round"
        className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.22)]"
      >
        <path d="M3.5 2.5 16 10.5l-5.6 1.2-2.8 5.2-4.1-14.4Z" />
      </svg>
    </div>
  );
}

function SceneLoadUnpacked({ beat }: { beat: 0 | 1 | 2 }) {
  const devModeOn = beat >= 1;
  const loaded = beat >= 2;

  return (
    <div className="flex h-full flex-col">
      {/* Mini Chromium address bar */}
      <div className="flex items-center justify-between border-b border-[var(--color-hairline)] bg-[#fafafa] px-3.5 py-2.5">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2 w-2 rounded-full bg-black/15" />
          <span className="h-2 w-2 rounded-full bg-black/15" />
          <span className="h-2 w-2 rounded-full bg-black/15" />
        </div>
        <div className="font-mono-tabular rounded-full border border-[var(--color-hairline)] bg-white px-3 py-0.5 text-[11px] text-[var(--color-body)]">
          chrome://extensions
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-body)]">
          <span className="hidden sm:inline">Developer mode</span>
          <span
            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors duration-300 ${
              devModeOn ? "bg-[#171717]" : "bg-[#dcdcdc]"
            }`}
          >
            <span
              className={`h-3 w-3 rounded-full bg-white transition-transform duration-300 ${
                devModeOn ? "translate-x-3.5" : "translate-x-0.5"
              }`}
            />
          </span>
        </div>
      </div>

      {/* Action row revealed when Developer mode turns on */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-hairline)] bg-white px-4 py-2.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[12px] font-medium transition-all duration-300 ${
            devModeOn
              ? beat === 1
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-[var(--color-hairline)] bg-[#fafafa] text-[var(--color-ink)]"
              : "border-transparent bg-[#f4f4f4] text-[var(--color-faint)]"
          }`}
        >
          <FolderOpen size={12} strokeWidth={1.75} aria-hidden="true" />
          <span>Load unpacked</span>
        </span>
        <span className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
          {beat >= 1 ? "extensions/browser/" : "Toggle Developer mode first"}
        </span>
      </div>

      {/* Extensions grid body */}
      <div className="flex flex-1 items-center justify-center bg-[#fafafa] p-4">
        <div
          className={`w-full max-w-[360px] rounded-[12px] border border-[var(--color-hairline)] bg-white p-4 shadow-[var(--shadow-whisper)] transition-all duration-500 ease-[var(--ease-out-smooth)] ${
            loaded
              ? "translate-y-0 scale-100 opacity-100"
              : "translate-y-3 scale-[0.97] opacity-0"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-[#171717] text-white">
                <ArrowDownToLine size={15} strokeWidth={1.75} />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-[var(--color-ink)]">
                  PhierDL Companion{" "}
                  <span className="font-mono-tabular font-normal text-[var(--color-mute)]">
                    0.1.0
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--color-body)]">
                  Manifest V3 · Unpacked extension
                </p>
              </div>
            </div>
            <span className="inline-flex h-4 w-7 items-center rounded-full bg-[#171717]">
              <span className="h-3 w-3 translate-x-3.5 rounded-full bg-white" />
            </span>
          </div>
          <p className="font-mono-tabular mt-3 rounded-[6px] bg-[#fafafa] px-2.5 py-1.5 text-[11px] text-[var(--color-mute)]">
            ID: phierdl-companion · Ready to pair
          </p>
        </div>
      </div>
    </div>
  );
}

function ScenePairLocally({ beat }: { beat: 0 | 1 | 2 }) {
  const showPopup = beat >= 1;
  const connected = beat >= 2;

  return (
    <div className="flex h-full flex-col bg-[#fafafa]">
      <div className="flex items-center justify-between border-b border-[var(--color-hairline)] bg-white px-4 py-2.5 text-[12px]">
        <span className="font-medium text-[var(--color-ink)]">
          {showPopup
            ? "PhierDL Companion · Connection & Filters"
            : "PhierDL Settings → Browser integration"}
        </span>
        <span className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
          127.0.0.1:47832
        </span>
      </div>

      <div className="relative flex flex-1 items-center justify-center p-4">
        {!showPopup ? (
          <div className="w-full max-w-[360px] rounded-[12px] border border-[var(--color-hairline)] bg-white p-4 shadow-[var(--shadow-whisper)]">
            <p className="text-[12px] font-medium text-[var(--color-ink)]">
              Pairing token
            </p>
            <div className="mt-2 flex items-center gap-2">
              <div className="font-mono-tabular flex-1 truncate rounded-[6px] border border-[var(--color-hairline)] bg-[#fafafa] px-2.5 py-1.5 text-[12px] text-[var(--color-body)]">
                phdl_9f4a8c••••••••••
              </div>
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#171717] px-2.5 py-1.5 text-[11px] font-medium text-white">
                <Check size={12} strokeWidth={2} aria-hidden="true" />
                <span>Copied</span>
              </span>
            </div>
            <p className="mt-2.5 text-[11px] text-[var(--color-mute)]">
              Pairing token copied — paste inside the extension popup.
            </p>
          </div>
        ) : (
          <div className="w-full max-w-[360px] rounded-[12px] border border-[var(--color-hairline)] bg-white p-4 shadow-[var(--shadow-floating)]">
            <div className="flex items-center justify-between border-b border-[var(--color-hairline)] pb-2.5">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-[#171717] text-white">
                  <ArrowDownToLine size={12} strokeWidth={1.75} />
                </span>
                <span className="text-[13px] font-semibold text-[var(--color-ink)]">
                  PhierDL
                </span>
              </div>
              <span
                className={`font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors duration-300 ${
                  connected
                    ? "border-[#0070f3]/30 bg-[#0070f3]/10 text-[#0070f3]"
                    : "border-[var(--color-hairline)] bg-[#fafafa] text-[var(--color-mute)]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connected ? "bg-[#0070f3]" : "bg-[#a1a1a1]"
                  }`}
                />
                {connected ? "Connected · v0.1" : "Unpaired"}
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              <div>
                <p className="text-[11px] font-medium text-[var(--color-body)]">
                  Pairing token
                </p>
                <div className="font-mono-tabular mt-1 rounded-[6px] border border-[var(--color-hairline)] bg-[#fafafa] px-2.5 py-1.5 text-[12px] text-[var(--color-ink)]">
                  ••••••••••••••••••••
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-[11px] text-[var(--color-mute)]">
                  Port 47832
                </span>
                <span
                  className={`rounded-[6px] px-3 py-1 text-[11px] font-medium transition-colors duration-200 ${
                    connected
                      ? "bg-[#171717] text-white"
                      : "border border-[var(--color-hairline)] bg-[#fafafa] text-[var(--color-ink)]"
                  }`}
                >
                  {connected ? "Saved ✓" : "Save settings"}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SceneOneClickHandoff({ beat }: { beat: 0 | 1 | 2 }) {
  const popupOpen = beat >= 1;
  const sent = beat >= 2;

  return (
    <div className="flex h-full flex-col bg-[#fafafa]">
      {/* Browser toolbar with PhierDL Companion badge count */}
      <div className="flex items-center justify-between border-b border-[var(--color-hairline)] bg-white px-3.5 py-2">
        <div className="font-mono-tabular truncate rounded-full border border-[var(--color-hairline)] bg-[#fafafa] px-3 py-0.5 text-[11px] text-[var(--color-body)]">
          stream.example.net/watch/ep-04
        </div>
        <div className="relative flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--color-hairline)] bg-[#fafafa] text-[var(--color-ink)]">
          <Puzzle size={13} strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono-tabular absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#171717] px-1 text-[10px] font-semibold text-white">
            3
          </span>
        </div>
      </div>

      {/* Live stream stage + Companion popup */}
      <div className="relative flex flex-1 items-center justify-center p-4">
        <div
          className={`w-full max-w-[380px] rounded-[12px] border border-[var(--color-hairline)] bg-white p-3.5 shadow-[var(--shadow-floating)] transition-all duration-400 ease-[var(--ease-out-smooth)] ${
            popupOpen
              ? "translate-y-0 opacity-100"
              : "translate-y-2 opacity-60"
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-hairline)] pb-2">
            <span className="text-[12px] font-semibold text-[var(--color-ink)]">
              Detected media
            </span>
            <span className="font-mono-tabular inline-flex items-center gap-1 text-[11px] text-[var(--color-body)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0070f3]" />
              Connected · v0.1
            </span>
          </div>

          <ul className="mt-2.5 space-y-1.5">
            {[
              {
                id: "hls",
                badge: "HLS",
                title: "Episode 04 — Master Playlist (1080p)",
                active: true,
              },
              {
                id: "mp4",
                badge: "MP4",
                title: "trailer-60fps-direct.mp4 · 84.2 MB",
                active: false,
              },
              {
                id: "sub",
                badge: "SUB",
                title: "episode-04-en.vtt",
                active: false,
              },
            ].map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--color-hairline)] bg-[#fafafa] px-2.5 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono-tabular rounded-[4px] border border-[var(--color-hairline)] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink)]">
                    {item.badge}
                  </span>
                  <span className="truncate text-[12px] font-medium text-[var(--color-ink)]">
                    {item.title}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-200 ${
                    item.active && sent
                      ? "bg-[#0070f3] text-white"
                      : "bg-[#171717] text-white"
                  }`}
                >
                  {item.active && sent ? "Sent ✓" : "Download"}
                </span>
              </li>
            ))}
          </ul>

          <div
            className={`font-mono-tabular mt-2.5 flex items-center justify-between rounded-[6px] bg-[#171717] px-2.5 py-1.5 text-[11px] text-white transition-all duration-300 ${
              sent ? "opacity-100" : "opacity-0"
            }`}
          >
            <span>Handed off to PhierDL</span>
            <span className="text-white/70">127.0.0.1:47832</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CompanionStage({
  playback,
  isPlaying,
  reducedMotion,
  onTogglePlay,
  onSelectScene,
}: CompanionStageProps) {
  const activeStep = TUTORIAL_STEPS[playback.sceneIndex];
  const cursorPose = getCursorPose(playback.sceneIndex, playback.beat);

  return (
    <div
      data-ui="phierdl-companion-tutorial"
      className="rounded-[24px] border border-black/[0.05] bg-[#f0f0f0] p-3.5 sm:p-5"
    >
      {/* Animated 16:10 walkthrough screen */}
      <div className="relative h-[300px] overflow-hidden rounded-[16px] border border-black/[0.06] bg-white shadow-[var(--shadow-floating)] sm:h-[320px]">
        {playback.sceneIndex === 0 ? (
          <SceneLoadUnpacked beat={playback.beat} />
        ) : playback.sceneIndex === 1 ? (
          <ScenePairLocally beat={playback.beat} />
        ) : (
          <SceneOneClickHandoff beat={playback.beat} />
        )}

        <AnimatedPointer pose={cursorPose} hidden={reducedMotion} />
      </div>

      {/* Minimal playback bar: Play/Pause + 3 clickable progress segments */}
      <div className="mt-3.5 flex items-center justify-between gap-3 px-1">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause setup tutorial" : "Play setup tutorial"}
          className="phier-press inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-black/[0.08] bg-white text-[var(--color-ink)] hover:bg-[#fafafa]"
        >
          {isPlaying ? (
            <Pause size={12} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Play size={12} strokeWidth={2} aria-hidden="true" />
          )}
        </button>

        <div
          role="tablist"
          aria-label="Tutorial scenes"
          className="flex flex-1 items-center gap-2"
        >
          {TUTORIAL_STEPS.map((step) => {
            const isPast = step.index < playback.sceneIndex;
            const isActive = step.index === playback.sceneIndex;
            const fillPct = isPast
              ? 100
              : isActive
                ? Math.round(playback.sceneProgress * 100)
                : 0;

            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Jump to step ${step.index + 1}: ${step.title}`}
                onClick={() => onSelectScene(step.index)}
                className="group flex flex-1 cursor-pointer py-2"
              >
                <span className="block h-1 w-full overflow-hidden rounded-full bg-black/10">
                  <span
                    className="block h-full rounded-full bg-[#171717] transition-[width] duration-75"
                    style={{ width: `${fillPct}%` }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        <span className="font-mono-tabular shrink-0 text-[11px] text-[var(--color-body)]">
          {playback.sceneIndex + 1}/3 · {activeStep.title}
        </span>
      </div>
    </div>
  );
}
