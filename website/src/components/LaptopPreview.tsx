"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  FileArchive,
  Film,
  Layers,
  ListOrdered,
  Moon,
  Package,
  Pause,
  Play,
  Plus,
  Search,
  Sun,
} from "lucide-react";

type DemoStatus = "downloading" | "paused" | "queued" | "completed";
type StatusFilter = "all" | "active" | "queued" | "completed";
type CategoryId = "video" | "archives" | "software";

interface DemoTransfer {
  id: string;
  filename: string;
  category: CategoryId;
  queueName: string;
  status: DemoStatus;
  protocol: string;
  downloadedMb: number;
  totalMb: number;
  totalIsEstimate: boolean;
  percent: number;
  speedMbps: number;
  fragmentIndex?: number;
  fragmentCount?: number;
  segmentsLabel: string;
  savePath: string;
  detailNote: string;
}

const INITIAL_TRANSFERS: DemoTransfer[] = [
  {
    id: "hls-ep04",
    filename: "Episode 04 — Master HLS Stream.mp4",
    category: "video",
    queueName: "Default",
    status: "downloading",
    protocol: "HLS · 1080p",
    downloadedMb: 16.4,
    totalMb: 166.2,
    totalIsEstimate: true,
    percent: 34,
    speedMbps: 18.6,
    fragmentIndex: 48,
    fragmentCount: 142,
    segmentsLabel: "seg 48/142",
    savePath: "Downloads\\PhierDL\\Video",
    detailNote:
      "Auto-upgraded to master.m3u8 (demuxed AAC audio preserved) · Referer & Origin preserved",
  },
  {
    id: "blender-zip",
    filename: "blender-4.4.0-windows-x64.zip",
    category: "archives",
    queueName: "Default",
    status: "downloading",
    protocol: "HTTP · 8 seg",
    downloadedMb: 214.8,
    totalMb: 348.0,
    totalIsEstimate: false,
    percent: 62,
    speedMbps: 28.2,
    segmentsLabel: "8 connections",
    savePath: "Downloads\\PhierDL\\Archives",
    detailNote: "Multi-segment HTTP range engine · Resumable ETag verified",
  },
  {
    id: "rust-msi",
    filename: "rust-1.86-x86_64-pc-windows-msvc.msi",
    category: "software",
    queueName: "Overnight",
    status: "queued",
    protocol: "HTTP · 8 seg",
    downloadedMb: 0,
    totalMb: 194.5,
    totalIsEstimate: false,
    percent: 0,
    speedMbps: 0,
    segmentsLabel: "Scheduled 01:00",
    savePath: "Downloads\\PhierDL\\Software",
    detailNote: "Queued in Overnight schedule (max 2 concurrent)",
  },
  {
    id: "ubuntu-iso",
    filename: "ubuntu-24.04.2-desktop-amd64.iso",
    category: "software",
    queueName: "Default",
    status: "completed",
    protocol: "HTTP · 8 seg",
    downloadedMb: 5920,
    totalMb: 5920,
    totalIsEstimate: false,
    percent: 100,
    speedMbps: 0,
    segmentsLabel: "SHA-256 verified",
    savePath: "Downloads\\PhierDL\\Software",
    detailNote: "Exact disk size verified · Click desktop toast to reveal in folder",
  },
];

function formatSizeMb(mb: number): string {
  if (mb >= 1000) {
    return `${(mb / 1000).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function LaptopPreview() {
  const [transfers, setTransfers] = useState<DemoTransfer[]>(INITIAL_TRANSFERS);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | null>(null);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(INITIAL_TRANSFERS[0].id);
  const [darkTheme, setDarkTheme] = useState(false);

  const filteredTransfers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return transfers.filter((item) => {
      if (categoryFilter && item.category !== categoryFilter) {
        return false;
      }
      if (!categoryFilter) {
        if (
          statusFilter === "active" &&
          item.status !== "downloading" &&
          item.status !== "paused"
        ) {
          return false;
        }
        if (statusFilter === "queued" && item.status !== "queued") {
          return false;
        }
        if (statusFilter === "completed" && item.status !== "completed") {
          return false;
        }
      }
      if (query && !item.filename.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [transfers, statusFilter, categoryFilter, search]);

  const counts = useMemo(() => {
    return {
      all: transfers.length,
      active: transfers.filter(
        (t) => t.status === "downloading" || t.status === "paused",
      ).length,
      queued: transfers.filter((t) => t.status === "queued").length,
      completed: transfers.filter((t) => t.status === "completed").length,
      video: transfers.filter((t) => t.category === "video").length,
      archives: transfers.filter((t) => t.category === "archives").length,
      software: transfers.filter((t) => t.category === "software").length,
    };
  }, [transfers]);

  const aggregateSpeed = useMemo(
    () =>
      transfers
        .filter((t) => t.status === "downloading")
        .reduce((acc, t) => acc + t.speedMbps, 0),
    [transfers],
  );

  const selectedTransfer =
    filteredTransfers.find((t) => t.id === selectedId) ??
    filteredTransfers[0] ??
    transfers[0];

  const togglePause = (id: string) => {
    setTransfers((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (item.status === "downloading") {
          return { ...item, status: "paused" };
        }
        if (item.status === "paused" || item.status === "queued") {
          return {
            ...item,
            status: "downloading",
            speedMbps: item.speedMbps > 0 ? item.speedMbps : 14.4,
          };
        }
        return item;
      }),
    );
  };

  const pauseAll = () => {
    setTransfers((prev) =>
      prev.map((item) =>
        item.status === "downloading" ? { ...item, status: "paused" } : item,
      ),
    );
  };

  const resumeAll = () => {
    setTransfers((prev) =>
      prev.map((item) =>
        item.status === "paused"
          ? {
              ...item,
              status: "downloading",
              speedMbps: item.speedMbps > 0 ? item.speedMbps : 18.6,
            }
          : item,
      ),
    );
  };

  const surface = darkTheme
    ? {
        canvas: "bg-[#0a0a0a]",
        elevated: "bg-[#141414]",
        inset: "bg-[#1f1f1f]",
        border: "border-white/10",
        ink: "text-[#ededed]",
        body: "text-[#a1a1a1]",
        mute: "text-[#8f8f8f]",
        primaryBg: "bg-[#ededed] text-[#0a0a0a]",
        progressTrack: "bg-white/10",
        progressFill: "bg-[#ededed]",
      }
    : {
        canvas: "bg-[#fafafa]",
        elevated: "bg-white",
        inset: "bg-[#f2f2f2]",
        border: "border-[#ebebeb]",
        ink: "text-[#171717]",
        body: "text-[#4d4d4d]",
        mute: "text-[#8f8f8f]",
        primaryBg: "bg-[#171717] text-white",
        progressTrack: "bg-[#ebebeb]",
        progressFill: "bg-[#171717]",
      };

  const activeTitle = categoryFilter
    ? `${categoryFilter[0].toUpperCase()}${categoryFilter.slice(1)}`
    : statusFilter === "all"
      ? "All downloads"
      : `${statusFilter[0].toUpperCase()}${statusFilter.slice(1)} downloads`;

  return (
    <section
      aria-label="Interactive PhierDL desktop preview"
      className="relative mx-auto mt-14 w-full max-w-[1040px]"
    >
      {/* Minimal monochrome laptop screen bezel */}
      <div
        className="rounded-t-[16px] rounded-b-[12px] border border-[#2a2a2a] bg-[#141414] p-2.5 sm:p-3.5"
        style={{ boxShadow: "var(--shadow-floating)" }}
      >
        {/* Top bezel indicator + inner preview theme toggle */}
        <div className="mb-2 flex items-center justify-between px-2 text-[12px] text-[#8f8f8f]">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-white/15" />
            <span className="h-2 w-2 rounded-full bg-white/15" />
            <span className="h-2 w-2 rounded-full bg-white/15" />
          </div>
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-[#00dfd8]" />
            <span className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[#a1a1a1]">
              Live Interactive Preview
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDarkTheme((d) => !d)}
            aria-pressed={darkTheme}
            aria-label={
              darkTheme
                ? "Switch preview to light theme"
                : "Switch preview to dark theme"
            }
            className="phier-press inline-flex h-6 items-center gap-1 rounded-[6px] border border-white/15 bg-white/5 px-2 text-[12px] font-medium text-[#ededed] hover:bg-white/10"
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

        {/* Inner PhierDL Desktop Application Window */}
        <div
          className={`overflow-hidden rounded-[12px] border ${surface.border} ${surface.canvas} ${surface.ink} text-left transition-colors duration-200`}
        >
          <div className="grid min-h-[430px] grid-cols-1 md:grid-cols-[196px_minmax(0,1fr)] lg:grid-cols-[196px_minmax(0,1fr)_248px]">
            {/* Sidebar mirroring src/components/Sidebar.tsx */}
            <aside
              className={`hidden flex-col border-r ${surface.border} ${surface.canvas} md:flex`}
            >
              <div
                className={`flex h-12 items-center gap-2 border-b ${surface.border} px-3.5`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-6 w-6 items-center justify-center rounded-[6px] ${surface.primaryBg}`}
                >
                  <ArrowDownToLine size={13} strokeWidth={1.75} />
                </span>
                <span className="text-[14px] font-semibold tracking-[-0.28px]">
                  PhierDL
                </span>
              </div>

              <div className="flex-1 space-y-5 p-2.5">
                <div>
                  <p
                    className={`font-mono-tabular mb-1.5 px-2 text-[12px] font-medium uppercase leading-4 ${surface.mute}`}
                  >
                    Transfers
                  </p>
                  <ul className="space-y-0.5">
                    {(
                      [
                        { id: "all", label: "All", Icon: Layers, count: counts.all },
                        {
                          id: "active",
                          label: "Active",
                          Icon: ArrowDownToLine,
                          count: counts.active,
                        },
                        {
                          id: "queued",
                          label: "Queued",
                          Icon: Clock,
                          count: counts.queued,
                        },
                        {
                          id: "completed",
                          label: "Completed",
                          Icon: CheckCircle2,
                          count: counts.completed,
                        },
                      ] as const
                    ).map(({ id, label, Icon, count }) => {
                      const active = !categoryFilter && statusFilter === id;
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            onClick={() => {
                              setCategoryFilter(null);
                              setStatusFilter(id);
                            }}
                            aria-pressed={active}
                            className={`flex h-7 w-full items-center justify-between rounded-[6px] border px-2 text-[13px] transition-colors ${
                              active
                                ? `${surface.border} ${surface.elevated} font-medium ${surface.ink}`
                                : `border-transparent ${surface.body} hover:opacity-80`
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Icon
                                size={13}
                                strokeWidth={1.6}
                                aria-hidden="true"
                                className={active ? surface.ink : surface.mute}
                              />
                              <span>{label}</span>
                            </span>
                            <span
                              className={`font-mono-tabular text-[12px] ${surface.mute}`}
                            >
                              {count}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div>
                  <p
                    className={`font-mono-tabular mb-1.5 px-2 text-[12px] font-medium uppercase leading-4 ${surface.mute}`}
                  >
                    Queues
                  </p>
                  <div className="space-y-0.5 text-[13px]">
                    <div
                      className={`flex h-7 items-center justify-between rounded-[6px] px-2 ${surface.body}`}
                    >
                      <span className="flex items-center gap-2">
                        <ListOrdered
                          size={13}
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className={surface.mute}
                        />
                        <span>Default</span>
                      </span>
                      <span className={`font-mono-tabular text-[12px] ${surface.mute}`}>
                        3
                      </span>
                    </div>
                    <div
                      className={`flex h-7 items-center justify-between rounded-[6px] px-2 ${surface.body}`}
                    >
                      <span className="flex items-center gap-2">
                        <ListOrdered
                          size={13}
                          strokeWidth={1.6}
                          aria-hidden="true"
                          className={surface.mute}
                        />
                        <span>Overnight</span>
                      </span>
                      <span className={`font-mono-tabular text-[12px] ${surface.mute}`}>
                        1
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <p
                    className={`font-mono-tabular mb-1.5 px-2 text-[12px] font-medium uppercase leading-4 ${surface.mute}`}
                  >
                    Categories
                  </p>
                  <ul className="space-y-0.5">
                    {(
                      [
                        { id: "video", label: "Video", Icon: Film, count: counts.video },
                        {
                          id: "archives",
                          label: "Archives",
                          Icon: FileArchive,
                          count: counts.archives,
                        },
                        {
                          id: "software",
                          label: "Software",
                          Icon: Package,
                          count: counts.software,
                        },
                      ] as const
                    ).map(({ id, label, Icon, count }) => {
                      const active = categoryFilter === id;
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            onClick={() =>
                              setCategoryFilter(active ? null : id)
                            }
                            aria-pressed={active}
                            className={`flex h-7 w-full items-center justify-between rounded-[6px] border px-2 text-[13px] transition-colors ${
                              active
                                ? `${surface.border} ${surface.elevated} font-medium ${surface.ink}`
                                : `border-transparent ${surface.body} hover:opacity-80`
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Icon
                                size={13}
                                strokeWidth={1.6}
                                aria-hidden="true"
                                className={active ? surface.ink : surface.mute}
                              />
                              <span>{label}</span>
                            </span>
                            <span
                              className={`font-mono-tabular text-[12px] ${surface.mute}`}
                            >
                              {count}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              <div className={`border-t ${surface.border} px-3.5 py-2.5`}>
                <div className="flex items-baseline justify-between">
                  <span className={`text-[12px] ${surface.mute}`}>Speed</span>
                  <span className="font-mono-tabular text-[13px] font-medium">
                    {aggregateSpeed > 0
                      ? `${aggregateSpeed.toFixed(1)} MB/s`
                      : "0.0 MB/s"}
                  </span>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between">
                  <span className={`text-[12px] ${surface.mute}`}>Active</span>
                  <span className={`font-mono-tabular text-[12px] ${surface.body}`}>
                    {transfers.filter((t) => t.status === "downloading").length}
                  </span>
                </div>
              </div>
            </aside>

            {/* Center Toolbar + Transfer List */}
            <div className="flex min-w-0 flex-col">
              {/* Mobile quick filter bar (status + category pills) */}
              <div
                className={`flex items-center gap-1 overflow-x-auto border-b ${surface.border} px-3 py-2 md:hidden`}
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
                      className={`shrink-0 rounded-[6px] border px-2.5 py-1 text-[12px] capitalize ${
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
                      onClick={() => setCategoryFilter(active ? null : cat)}
                      className={`shrink-0 rounded-[6px] border px-2.5 py-1 text-[12px] capitalize ${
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
                    className={`phier-press inline-flex h-7 items-center gap-1 rounded-[6px] border ${surface.border} ${surface.elevated} px-2 text-[12px] font-medium`}
                  >
                    <Pause size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span className="hidden xl:inline">Pause all</span>
                  </button>
                  <button
                    type="button"
                    onClick={resumeAll}
                    aria-label="Resume all preview transfers"
                    className={`phier-press inline-flex h-7 items-center gap-1 rounded-[6px] border ${surface.border} ${surface.elevated} px-2 text-[12px] font-medium`}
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
                              className="min-w-0 flex-1 text-left"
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
                                onClick={() => togglePause(item.id)}
                                aria-pressed={item.status === "paused"}
                                aria-label={
                                  item.status === "downloading"
                                    ? `Pause ${item.filename}`
                                    : `Resume ${item.filename}`
                                }
                                className={`phier-press flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border ${surface.border} ${surface.canvas} ${surface.ink}`}
                              >
                                {item.status === "downloading" ? (
                                  <Pause size={12} strokeWidth={1.75} aria-hidden="true" />
                                ) : (
                                  <Play size={12} strokeWidth={1.75} aria-hidden="true" />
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
                              className={`h-full rounded-full transition-[width] duration-200 ${surface.progressFill}`}
                              style={{ width: `${item.percent}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Compact Inspector summary on mobile/tablet (< lg) */}
                {selectedTransfer ? (
                  <div
                    className={`mt-3 rounded-[6px] border ${surface.border} ${surface.elevated} p-3 text-[12px] lg:hidden`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono-tabular text-[12px] font-medium uppercase leading-4 ${surface.mute}`}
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

            {/* Right Inspector Drawer mirroring src/components/InspectorDrawer.tsx */}
            {selectedTransfer ? (
              <aside
                aria-label="Transfer inspector"
                className={`hidden flex-col border-l ${surface.border} ${surface.elevated} p-3.5 lg:flex`}
              >
                <p
                  className={`font-mono-tabular text-[12px] font-medium uppercase leading-4 ${surface.mute}`}
                >
                  Inspector
                </p>
                <h3 className="mt-1.5 break-words text-[14px] font-semibold leading-snug">
                  {selectedTransfer.filename}
                </h3>

                <dl className="mt-4 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className={surface.body}>Status</dt>
                    <dd className="font-mono-tabular capitalize">
                      {selectedTransfer.status}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className={surface.body}>Progress</dt>
                    <dd className="font-mono-tabular">
                      {selectedTransfer.percent}%
                      {selectedTransfer.fragmentIndex &&
                      selectedTransfer.fragmentCount
                        ? ` · seg ${selectedTransfer.fragmentIndex}/${selectedTransfer.fragmentCount}`
                        : ""}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className={surface.body}>Size</dt>
                    <dd className="font-mono-tabular">
                      {selectedTransfer.totalIsEstimate ? "~" : ""}
                      {formatSizeMb(selectedTransfer.totalMb)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className={surface.body}>Queue</dt>
                    <dd>{selectedTransfer.queueName}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className={surface.body}>Folder</dt>
                    <dd className="font-mono-tabular truncate text-[12px]">
                      {selectedTransfer.savePath}
                    </dd>
                  </div>
                </dl>

                <div
                  className={`mt-4 rounded-[6px] border ${surface.border} ${surface.canvas} p-2.5 text-[12px] leading-relaxed ${surface.body}`}
                >
                  {selectedTransfer.detailNote}
                </div>
              </aside>
            ) : null}
          </div>
        </div>
      </div>

      {/* Minimal laptop chassis base lip */}
      <div
        aria-hidden="true"
        className="mx-auto h-3 w-[96%] rounded-b-[12px] border-x border-b border-[#d4d4d4] bg-gradient-to-b from-[#e9e9e9] to-[#d9d9d9]"
      >
        <div className="mx-auto h-1 w-24 rounded-b-full bg-[#bdbdbd]" />
      </div>
    </section>
  );
}
