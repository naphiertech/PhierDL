"use client";

import {
  ArrowDownToLine,
  FolderOpen,
  Pause,
  Play,
  Puzzle,
  Search,
  Volume2,
} from "lucide-react";

import { ChromeFrame } from "./ChromeFrame";
import {
  CompanionPopupMock,
  type DetectedStreamItem,
} from "./CompanionPopupMock";
import { DesktopAppFrame } from "./DesktopAppFrame";
import {
  getCursorPose,
  TUTORIAL_STEPS,
  type BeatIndex,
  type CursorPose,
  type PlaybackState,
} from "./timeline";

interface CompanionStageProps {
  playback: PlaybackState;
  isPlaying: boolean;
  reducedMotion: boolean;
  onTogglePlay: () => void;
  onSelectScene: (index: 0 | 1 | 2) => void;
}

const DETECTED_STREAMS: readonly DetectedStreamItem[] = [
  {
    id: "hls",
    badge: "HLS",
    title: "Episode 04 — Master Playlist (1080p)",
    meta: "hls · stream.example.net · 1080p",
  },
  {
    id: "mp4",
    badge: "MP4",
    title: "trailer-60fps-direct.mp4",
    meta: "mp4 · 84.2 MB · direct",
  },
  {
    id: "sub",
    badge: "SUB",
    title: "episode-04-en.vtt",
    meta: "vtt · English subtitles",
  },
];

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
        transform: `translate(-4px, -4px) scale(${pose.clicking ? 0.88 : 1})`,
      }}
    >
      {pose.clicking ? (
        <span className="absolute -left-2 -top-2 h-6 w-6 rounded-full border border-[#171717]/40 bg-[#171717]/10" />
      ) : null}
      <svg
        viewBox="0 0 20 20"
        width="18"
        height="18"
        fill="#171717"
        stroke="#ffffff"
        strokeWidth="1.4"
        strokeLinejoin="round"
        className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.24)]"
      >
        <path d="M3.5 2.5 16 10.5l-5.6 1.2-2.8 5.2-4.1-14.4Z" />
      </svg>
    </div>
  );
}

function SceneLoadUnpacked({ beat }: { beat: BeatIndex }) {
  const devModeOn = beat >= 1;
  const pickerClicked = beat === 2;
  const loaded = beat >= 3;

  return (
    <ChromeFrame
      tabTitle="Extensions"
      url="chrome://extensions"
      showPinnedExtension={loaded}
    >
      <div className="flex h-full flex-col bg-[#f8f9fa]">
        {/* Authentic Chrome Extensions header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#ebebeb] bg-white px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-[5px] bg-[#f4f4f5] text-[#171717]">
              <Puzzle size={13} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#171717]">
              Extensions
            </span>
          </div>

          <div className="hidden h-7 max-w-[200px] flex-1 items-center gap-1.5 rounded-full border border-[#ebebeb] bg-[#f4f4f5] px-2.5 text-[11px] text-[#8f8f8f] sm:flex">
            <Search size={11} strokeWidth={1.75} aria-hidden="true" />
            <span>Search extensions</span>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-[#4d4d4d]">
            <span>Developer mode</span>
            <span
              className={`relative inline-flex h-[18px] w-[32px] items-center rounded-full transition-colors duration-300 ${
                devModeOn ? "bg-[#171717]" : "bg-[#d4d4d8]"
              }`}
            >
              <span
                className={`h-[14px] w-[14px] rounded-full bg-white shadow-xs transition-transform duration-300 ${
                  devModeOn ? "translate-x-[16px]" : "translate-x-[2px]"
                }`}
              />
            </span>
          </div>
        </div>

        {/* Chrome Developer mode action strip */}
        <div
          className={`flex flex-wrap items-center gap-2 border-b border-[#ebebeb] bg-white px-4 transition-all duration-300 ${
            devModeOn
              ? "max-h-14 py-2 opacity-100"
              : "max-h-0 overflow-hidden border-b-0 py-0 opacity-0"
          }`}
        >
          <span
            className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[11px] font-medium transition-colors duration-200 ${
              pickerClicked
                ? "border-[#171717] bg-[#171717] text-white"
                : "border-[#d4d4d8] bg-white text-[#171717]"
            }`}
          >
            <FolderOpen size={11} strokeWidth={1.75} aria-hidden="true" />
            <span>Load unpacked</span>
          </span>
          <span className="rounded-[6px] border border-[#ebebeb] bg-[#fafafa] px-2.5 py-1 text-[11px] text-[#666666]">
            Pack extension
          </span>
          <span className="rounded-[6px] border border-[#ebebeb] bg-[#fafafa] px-2.5 py-1 text-[11px] text-[#666666]">
            Update
          </span>
          {pickerClicked ? (
            <span className="font-mono-tabular ml-auto rounded-[5px] border border-[#171717]/20 bg-[#f4f4f5] px-2 py-0.5 text-[10px] text-[#171717]">
              Selecting extensions/browser/
            </span>
          ) : null}
        </div>

        {/* Extensions card grid */}
        <div className="flex flex-1 items-start justify-start p-4">
          {loaded ? (
            <div className="w-full max-w-[360px] rounded-[10px] border border-[#e5e5e5] bg-white p-3.5 shadow-[var(--shadow-whisper)] transition-all duration-400 ease-[var(--ease-out-smooth)]">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[#171717] text-white">
                  <ArrowDownToLine size={16} strokeWidth={1.85} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5">
                    <p className="truncate text-[12.5px] font-semibold text-[#171717]">
                      PhierDL Browser Companion
                    </p>
                    <span className="font-mono-tabular text-[10.5px] text-[#666666]">
                      1.1.0
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-[1.4] text-[#4d4d4d]">
                    Sniff HLS/MP4 media streams and hand off browser downloads to
                    PhierDL over localhost.
                  </p>
                  <p className="font-mono-tabular mt-1.5 text-[10px] text-[#8f8f8f]">
                    ID: phierdlcompanionmv3 · Loaded from extensions/browser/
                  </p>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-[#f0f0f0] pt-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-[5px] border border-[#e5e5e5] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#171717]">
                    Details
                  </span>
                  <span className="rounded-[5px] border border-[#e5e5e5] bg-white px-2.5 py-0.5 text-[10.5px] font-medium text-[#666666]">
                    Remove
                  </span>
                </div>
                <span className="inline-flex h-[18px] w-[32px] items-center rounded-full bg-[#171717]">
                  <span className="h-[14px] w-[14px] translate-x-[16px] rounded-full bg-white" />
                </span>
              </div>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] border border-dashed border-[#e4e4e7] bg-white/70 p-6 text-center">
              <Puzzle
                size={20}
                strokeWidth={1.5}
                aria-hidden="true"
                className="text-[#a1a1a1]"
              />
              <p className="mt-2 text-[12px] font-medium text-[#4d4d4d]">
                {devModeOn
                  ? "Click Load unpacked and choose extensions/browser/"
                  : "Turn on Developer mode in the top-right to load PhierDL"}
              </p>
              <p className="font-mono-tabular mt-1 text-[10.5px] text-[#8f8f8f]">
                Manifest V3 · Chrome, Edge, Brave, Firefox
              </p>
            </div>
          )}
        </div>
      </div>
    </ChromeFrame>
  );
}

function ScenePairLocally({ beat }: { beat: BeatIndex }) {
  const showBrowserPopup = beat >= 2;
  const tokenCopied = beat >= 1;
  const connected = beat >= 3;

  return (
    <div className="relative h-full w-full">
      {/* Beats 0–1: Real PhierDL Desktop App Settings -> Browser integration */}
      <div
        aria-hidden={showBrowserPopup}
        className={`absolute inset-0 transition-all duration-400 ease-[var(--ease-out-smooth)] ${
          showBrowserPopup
            ? "pointer-events-none scale-[0.98] opacity-0"
            : "scale-100 opacity-100"
        }`}
      >
        <DesktopAppFrame mode="settings-bridge" tokenCopied={tokenCopied} />
      </div>

      {/* Beats 2–3: Real Chromium Browser + anchored authentic popup.html */}
      <div
        aria-hidden={!showBrowserPopup}
        className={`absolute inset-0 transition-all duration-400 ease-[var(--ease-out-smooth)] ${
          showBrowserPopup
            ? "scale-100 opacity-100"
            : "pointer-events-none scale-[1.01] opacity-0"
        }`}
      >
        <ChromeFrame
          tabTitle="PhierDL — New Tab"
          url="https://phierdl.vercel.app"
          isSecure
          showPinnedExtension
          extensionHighlighted
          popover={
            <CompanionPopupMock
              connected={connected}
              calloutText={
                connected
                  ? undefined
                  : "Paste your Pairing token from PhierDL Settings to connect."
              }
              drawerOpen
              tokenFilled
              saved={connected}
              visible={showBrowserPopup}
            />
          }
        >
          {/* Subtle browser page backdrop beneath the anchored popup */}
          <div className="flex h-full flex-col justify-between bg-[#fafafa] p-5">
            <div className="max-w-[230px] space-y-2 opacity-60">
              <div className="h-2.5 w-20 rounded-full bg-black/10" />
              <div className="h-5 w-44 rounded-[6px] bg-black/[0.08]" />
              <div className="h-2.5 w-36 rounded-full bg-black/[0.06]" />
              <div className="pt-2">
                <div className="h-24 w-48 rounded-[10px] border border-[#ebebeb] bg-white" />
              </div>
            </div>
            <p className="font-mono-tabular text-[10px] text-[#8f8f8f]">
              Loopback bridge: 127.0.0.1:47832
            </p>
          </div>
        </ChromeFrame>
      </div>
    </div>
  );
}

function SceneOneClickHandoff({ beat }: { beat: BeatIndex }) {
  const sent = beat >= 2;
  const desktopFocused = beat >= 3;

  return (
    <div className="relative h-full w-full">
      {/* Layer 1: Real Chromium video page + anchored Companion popup */}
      <div
        className={`absolute inset-0 transition-all duration-400 ease-[var(--ease-out-smooth)] ${
          desktopFocused ? "scale-[0.97] brightness-[0.92]" : "scale-100"
        }`}
      >
        <ChromeFrame
          tabTitle="Episode 04 — Watch"
          url="https://stream.example.net/watch/ep-04"
          isSecure
          showPinnedExtension
          extensionBadgeCount={3}
          extensionHighlighted={!desktopFocused}
          popover={
            <CompanionPopupMock
              connected
              detectedStreams={DETECTED_STREAMS}
              highlightedStreamId={beat >= 1 ? "hls" : undefined}
              sentStreamId={sent ? "hls" : undefined}
              interceptEnabled
              drawerOpen={false}
              visible={!desktopFocused}
            />
          }
        >
          {/* Realistic video streaming page inside the browser viewport */}
          <div className="flex h-full flex-col bg-[#fafafa] p-3.5">
            <div className="relative flex aspect-[16/9] max-h-[220px] w-full flex-col justify-between overflow-hidden rounded-[10px] bg-[#141416] p-3 text-white">
              <div className="flex items-center justify-between text-[10px] text-white/65">
                <span className="font-mono-tabular rounded-[4px] bg-white/10 px-1.5 py-0.5">
                  HLS · 1080p60
                </span>
                <span className="font-mono-tabular">04:18 / 24:10</span>
              </div>

              <div className="flex items-center justify-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur-xs">
                  <Play size={16} fill="currentColor" aria-hidden="true" />
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                  <div className="h-full w-[26%] rounded-full bg-white" />
                </div>
                <div className="flex items-center justify-between text-[10px] text-white/75">
                  <span className="flex items-center gap-2">
                    <Pause size={10} aria-hidden="true" />
                    <Volume2 size={10} aria-hidden="true" />
                    <span className="font-mono-tabular">1080p</span>
                  </span>
                  <span className="font-mono-tabular">stream.example.net</span>
                </div>
              </div>
            </div>

            <div className="mt-3 max-w-[300px]">
              <p className="truncate text-[12.5px] font-semibold text-[#171717]">
                Episode 04 — Architecture Deep Dive
              </p>
              <p className="mt-0.5 text-[11px] text-[#666666]">
                3 media assets sniffed automatically by PhierDL Companion
              </p>
            </div>
          </div>
        </ChromeFrame>
      </div>

      {/* Layer 2 (Beat 3): Real PhierDL Desktop App slides into focus receiving the stream */}
      <div
        aria-hidden={!desktopFocused}
        className={`absolute inset-3 z-20 overflow-hidden rounded-[12px] border border-black/[0.12] shadow-[0_24px_60px_-16px_rgba(0,0,0,0.34)] transition-all duration-500 ease-[var(--ease-out-smooth)] ${
          desktopFocused
            ? "translate-y-0 scale-100 opacity-100"
            : "pointer-events-none translate-y-6 scale-[0.97] opacity-0"
        }`}
      >
        <DesktopAppFrame mode="downloads-handoff" handoffActive={desktopFocused} />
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
      className="rounded-[24px] border border-black/[0.05] bg-[#f0f0f0] p-3 sm:p-4"
    >
      {/* Tall crisp showcase viewport for faithful browser & desktop UIs */}
      <div className="relative h-[410px] overflow-hidden rounded-[16px] border border-black/[0.07] bg-white shadow-[var(--shadow-floating)] sm:h-[440px]">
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
