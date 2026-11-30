"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Moon, Pause, Play, Plus, Search, Sun } from "lucide-react";

import { PreviewInspector } from "./PreviewInspector";
import { PreviewSidebar } from "./PreviewSidebar";
import {
  advancePreviewTransfers,
  computePreviewCounts,
  filterTransfers,
  formatSizeMb,
  getPreviewSurface,
  INITIAL_TRANSFERS,
  resetCompletedDemoTransfers,
  toggleTransferPause,
  type CategoryId,
  type DemoTransfer,
  type StatusFilter,
} from "./state";

const LIVE_TICK_MS = 650;
const LOOP_RESET_DELAY_MS = 3200;

export function LaptopPreview() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const tickRef = useRef(0);
  const [transfers, setTransfers] = useState<DemoTransfer[]>(INITIAL_TRANSFERS);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | null>(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(INITIAL_TRANSFERS[0].id);
  const [darkTheme, setDarkTheme] = useState(false);
  const [inView, setInView] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      setReducedMotion(
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    }
  }, []);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const hasDownloading = useMemo(
    () => transfers.some((t) => t.status === "downloading"),
    [transfers],
  );

  const allSeededFinished = useMemo(
    () =>
      transfers
        .filter((t) => t.id === "hls-ep04" || t.id === "blender-zip")
        .every((t) => t.status === "completed"),
    [transfers],
  );

  // Real-time sample download progression while visible in viewport
  useEffect(() => {
    if (!inView || reducedMotion || !hasDownloading) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        tickRef.current += 1;
        setTransfers((prev) => advancePreviewTransfers(prev, tickRef.current));
      }
    }, LIVE_TICK_MS);

    return () => window.clearInterval(timer);
  }, [inView, reducedMotion, hasDownloading]);

  // Smoothly restart the two sample active transfers shortly after both finish so the preview stays alive
  useEffect(() => {
    if (!inView || reducedMotion || !allSeededFinished) return;

    const timer = window.setTimeout(() => {
      setTransfers((prev) => resetCompletedDemoTransfers(prev));
    }, LOOP_RESET_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [inView, reducedMotion, allSeededFinished]);

  const filteredTransfers = useMemo(
    () => filterTransfers(transfers, statusFilter, categoryFilter, search),
    [transfers, statusFilter, categoryFilter, search],
  );

  const counts = useMemo(() => computePreviewCounts(transfers), [transfers]);

  const aggregateSpeed = useMemo(
    () =>
      transfers
        .filter((t) => t.status === "downloading")
        .reduce((acc, t) => acc + t.speedMbps, 0),
    [transfers],
  );

  const downloadingCount = useMemo(
    () => transfers.filter((t) => t.status === "downloading").length,
    [transfers],
  );

  const selectedTransfer =
    filteredTransfers.find((t) => t.id === selectedId) ??
    filteredTransfers[0] ??
    transfers[0];

  const surface = getPreviewSurface(darkTheme);

  const activeTitle = categoryFilter
    ? `${categoryFilter[0].toUpperCase()}${categoryFilter.slice(1)}`
    : statusFilter === "all"
      ? "All downloads"
      : `${statusFilter[0].toUpperCase()}${statusFilter.slice(1)} downloads`;

  const pauseAll = () =>
    setTransfers((prev) =>
      prev.map((item) =>
        item.status === "downloading"
          ? { ...item, status: "paused", speedMbps: 0 }
          : item,
      ),
    );

  const resumeAll = () =>
    setTransfers((prev) =>
      prev.map((item) =>
        item.status === "paused"
          ? {
              ...item,
              status: "downloading",
              speedMbps: item.baseSpeedMbps > 0 ? item.baseSpeedMbps : 18.6,
            }
          : item,
      ),
    );

  return (
    <section
      ref={sectionRef}
      aria-label="Interactive PhierDL desktop preview"
      data-ui="phierdl-desktop"
      className="relative mx-auto mt-14 w-full max-w-[1060px]"
    >
      {/* Mobbin-style soft light pearl showcase frame */}
      <div className="rounded-[24px] border border-black/[0.06] bg-[#efefef]/90 p-2.5 sm:p-4">
        <div
          className={`overflow-hidden rounded-[16px] border ${surface.border} ${surface.canvas} ${surface.ink} text-left transition-colors duration-200`}
          style={{
            boxShadow:
              "0 20px 50px -20px rgba(0, 0, 0, 0.14), 0 4px 12px -4px rgba(0, 0, 0, 0.05)",
          }}
        >
          {/* Minimal integrated window chrome bar */}
          <div
            className={`flex h-10 items-center justify-between border-b ${surface.border} ${surface.elevated} px-3.5`}
          >
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  darkTheme ? "bg-white/15" : "bg-black/10"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  darkTheme ? "bg-white/15" : "bg-black/10"
                }`}
              />
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  darkTheme ? "bg-white/15" : "bg-black/10"
                }`}
              />
            </div>

            <span className={`text-[12px] ${surface.mute}`}>
              PhierDL — Interactive preview
            </span>

            <button
              type="button"
              onClick={() => setDarkTheme((d) => !d)}
              aria-pressed={darkTheme}
              aria-label={
                darkTheme
                  ? "Switch preview to light theme"
                  : "Switch preview to dark theme"
              }
              className={`phier-press inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border px-2 text-[12px] font-medium ${surface.border} ${surface.canvas} ${surface.ink} hover:opacity-80`}
            >
              {darkTheme ? (
                <>
                  <Sun size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>

          <div className="grid min-h-[430px] grid-cols-1 md:grid-cols-[196px_minmax(0,1fr)] lg:grid-cols-[196px_minmax(0,1fr)_248px]">
            <PreviewSidebar
              surface={surface}
              statusFilter={statusFilter}
              categoryFilter={categoryFilter}
              counts={counts}
              aggregateSpeed={aggregateSpeed}
              downloadingCount={downloadingCount}
              onSelectStatus={(status) => {
                setCategoryFilter(null);
                setStatusFilter(status);
              }}
              onSelectCategory={(cat) =>
                setCategoryFilter((current) => (current === cat ? null : cat))
              }
            />

            {/* Center Toolbar + Transfer List */}
            <div className="flex min-w-0 flex-col">
              <div
                className={`phier-no-scrollbar flex items-center gap-1 overflow-x-auto border-b ${surface.border} px-3 py-2 md:hidden`}
              >
                {(["all", "active", "queued", "completed"] as const).map((id) => {
                  const active = !categoryFilter && statusFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setCategoryFilter(null);
                        setStatusFilter(id);
                      }}
                      className={`shrink-0 cursor-pointer rounded-[6px] border px-2.5 py-1 text-[12px] capitalize ${
                        active
                          ? `${surface.border} ${surface.elevated} font-medium`
                          : `border-transparent ${surface.body}`
                      }`}
                    >
                      {id}
                    </button>
                  );
                })}
                {(["video", "archives", "software"] as const).map((cat) => {
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setCategoryFilter((current) =>
                          current === cat ? null : cat,
                        )
                      }
                      className={`shrink-0 cursor-pointer rounded-[6px] border px-2.5 py-1 text-[12px] capitalize ${
                        active
                          ? `${surface.border} ${surface.elevated} font-medium`
                          : `border-transparent ${surface.body}`
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div
                className={`flex h-12 items-center justify-between gap-2 border-b ${surface.border} px-3.5`}
              >
                <span className="truncate text-[14px] font-semibold tracking-[-0.24px]">
                  {activeTitle}
                </span>

                <div className="flex items-center gap-1.5">
                  <div className="relative hidden sm:block">
                    <Search
                      size={13}
                      strokeWidth={1.6}
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 ${surface.mute}`}
                    />
                    <input
                      type="search"
                      aria-label="Filter preview transfers"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search..."
                      className={`h-7 w-32 rounded-[6px] border ${surface.border} ${surface.elevated} pl-7 pr-2 text-[12px] ${surface.ink} placeholder:opacity-50`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={pauseAll}
                    aria-label="Pause all preview transfers"
                    className={`phier-press inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border ${surface.border} ${surface.elevated} px-2 text-[12px] font-medium`}
                  >
                    <Pause size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span className="hidden xl:inline">Pause all</span>
                  </button>
                  <button
                    type="button"
                    onClick={resumeAll}
                    aria-label="Resume all preview transfers"
                    className={`phier-press inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] border ${surface.border} ${surface.elevated} px-2 text-[12px] font-medium`}
                  >
                    <Play size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span className="hidden xl:inline">Resume all</span>
                  </button>
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium ${surface.primaryBg}`}
                  >
                    <Plus size={12} strokeWidth={1.75} />
                    <span className="hidden sm:inline">New</span>
                  </span>
                </div>
              </div>

              <div className="flex-1 p-2.5">
                {filteredTransfers.length === 0 ? (
                  <div
                    className={`flex h-48 items-center justify-center rounded-[6px] border border-dashed ${surface.border} text-[13px] ${surface.body}`}
                  >
                    No transfers match this filter.
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {filteredTransfers.map((item) => {
                      const isSelected = selectedTransfer?.id === item.id;
                      const sizeLabel = `${formatSizeMb(item.downloadedMb)} / ${
                        item.totalIsEstimate ? "~" : ""
                      }${formatSizeMb(item.totalMb)}`;

                      return (
                        <li
                          key={item.id}
                          className={`rounded-[6px] border p-2.5 transition-colors ${
                            isSelected
                              ? `${surface.border} ${surface.elevated} shadow-[var(--shadow-whisper)]`
                              : `border-transparent ${surface.elevated}/60`
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedId(item.id)}
                              aria-pressed={isSelected}
                              aria-label={`Select transfer ${item.filename}`}
                              className="min-w-0 flex-1 cursor-pointer text-left"
                            >
                              <div className="flex items-center gap-2">
                                <span className="truncate text-[13px] font-medium">
                                  {item.filename}
                                </span>
                                <span
                                  className={`font-mono-tabular shrink-0 rounded-[6px] border ${surface.border} ${surface.inset} px-1.5 py-0.5 text-[11px] font-medium ${surface.body}`}
                                >
                                  {item.protocol}
                                </span>
                              </div>
                              <div
                                className={`font-mono-tabular mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] ${surface.body}`}
                              >
                                <span>{sizeLabel}</span>
                                <span>
                                  {item.status === "downloading"
                                    ? `${item.speedMbps.toFixed(1)} MB/s`
                                    : item.status === "paused"
                                      ? "Paused"
                                      : item.status === "queued"
                                        ? "Queued"
                                        : "Completed"}
                                </span>
                                <span>{item.segmentsLabel}</span>
                              </div>
                            </button>

                            {item.status !== "completed" ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setTransfers((prev) =>
                                    toggleTransferPause(prev, item.id),
                                  )
                                }
                                aria-pressed={item.status === "paused"}
                                aria-label={
                                  item.status === "downloading"
                                    ? `Pause ${item.filename}`
                                    : `Resume ${item.filename}`
                                }
                                className={`phier-press flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border ${surface.border} ${surface.canvas} ${surface.ink}`}
                              >
                                {item.status === "downloading" ? (
                                  <Pause
                                    size={12}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Play
                                    size={12}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            ) : (
                              <span
                                aria-hidden="true"
                                className={`flex h-7 w-7 shrink-0 items-center justify-center ${surface.mute}`}
                              >
                                <CheckCircle2 size={14} strokeWidth={1.75} />
                              </span>
                            )}
                          </div>

                          <div
                            className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${surface.progressTrack}`}
                          >
                            <div
                              className={`h-full rounded-full transition-[width] duration-500 ease-linear motion-reduce:transition-none ${surface.progressFill}`}
                              style={{ width: `${item.percent}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {selectedTransfer ? (
                  <div
                    className={`mt-3 rounded-[6px] border ${surface.border} ${surface.elevated} p-3 text-[12px] lg:hidden`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono-tabular text-[11px] font-medium uppercase ${surface.mute}`}
                      >
                        Inspector
                      </span>
                      <span className="font-mono-tabular text-[12px]">
                        {selectedTransfer.percent}%
                        {selectedTransfer.fragmentIndex &&
                        selectedTransfer.fragmentCount
                          ? ` · seg ${selectedTransfer.fragmentIndex}/${selectedTransfer.fragmentCount}`
                          : ""}
                      </span>
                    </div>
                    <p className={`mt-1.5 leading-relaxed ${surface.body}`}>
                      {selectedTransfer.detailNote}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>

            {selectedTransfer ? (
              <PreviewInspector transfer={selectedTransfer} surface={surface} />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
