export type DemoStatus = "downloading" | "paused" | "queued" | "completed";
export type StatusFilter = "all" | "active" | "queued" | "completed";
export type CategoryId = "video" | "archives" | "software";

export interface DemoTransfer {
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
  baseSpeedMbps: number;
  fragmentIndex?: number;
  fragmentCount?: number;
  segmentsLabel: string;
  savePath: string;
  detailNote: string;
}

export interface PreviewSurfaceTokens {
  canvas: string;
  elevated: string;
  inset: string;
  border: string;
  ink: string;
  body: string;
  mute: string;
  primaryBg: string;
  progressTrack: string;
  progressFill: string;
}

export const INITIAL_TRANSFERS: DemoTransfer[] = [
  {
    id: "hls-ep04",
    filename: "Episode 04 — Master HLS Stream.mp4",
    category: "video",
    queueName: "Default",
    status: "downloading",
    protocol: "HLS · 1080p",
    downloadedMb: 56.2,
    totalMb: 166.2,
    totalIsEstimate: true,
    percent: 34,
    speedMbps: 18.6,
    baseSpeedMbps: 18.6,
    fragmentIndex: 48,
    fragmentCount: 142,
    segmentsLabel: "seg 48/142",
    savePath: "Downloads\\PhierDL\\Video",
    detailNote:
      "Auto-upgraded to master.m3u8 with demuxed AAC audio preserved. Referer and Origin headers intact.",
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
    baseSpeedMbps: 28.2,
    segmentsLabel: "8 connections",
    savePath: "Downloads\\PhierDL\\Archives",
    detailNote: "Multi-segment HTTP range engine with resumable ETag checks.",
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
    baseSpeedMbps: 22.4,
    segmentsLabel: "Scheduled 01:00",
    savePath: "Downloads\\PhierDL\\Software",
    detailNote: "Queued in Overnight schedule (max 2 concurrent transfers).",
  },
  {
    id: "ubuntu-iso",
    filename: "ubuntu-24.04.2-desktop-amd64.iso",
    category: "software",
    queueName: "Default",
    status: "completed",
    protocol: "Torrent · DHT",
    downloadedMb: 5920,
    totalMb: 5920,
    totalIsEstimate: false,
    percent: 100,
    speedMbps: 0,
    baseSpeedMbps: 0,
    segmentsLabel: "Auto-stopped · 46 seeds",
    savePath: "Downloads\\PhierDL\\Software",
    detailNote:
      "Pure-Rust BitTorrent (librqbit) with DHT, PEX, and per-file selection. Automatically stops seeding on completion.",
  },
];

// Deterministic mild network jitter offsets so speed feels organic without Math.random()
const SPEED_JITTER_OFFSETS = [-1.4, 0.8, 1.9, -0.6, 1.2, -1.1, 0.4, 1.5] as const;

export function advancePreviewTransfers(
  transfers: DemoTransfer[],
  tick: number,
): DemoTransfer[] {
  let anyChanged = false;

  const next = transfers.map((item, idx) => {
    if (item.status !== "downloading") {
      return item;
    }

    anyChanged = true;
    const jitter =
      SPEED_JITTER_OFFSETS[(tick + idx * 3) % SPEED_JITTER_OFFSETS.length];
    const nextSpeed = Math.max(
      4.2,
      Number((item.baseSpeedMbps + jitter).toFixed(1)),
    );

    // Fragment-driven HLS transfer (mirrors crates/engine/src/media.rs exact fragment math)
    if (item.fragmentCount && item.fragmentCount > 0) {
      const currentFrag = item.fragmentIndex ?? 0;
      const nextFrag = Math.min(item.fragmentCount, currentFrag + 2);
      const ratio = nextFrag / item.fragmentCount;

      if (nextFrag >= item.fragmentCount) {
        return {
          ...item,
          status: "completed" as const,
          downloadedMb: item.totalMb,
          totalIsEstimate: false,
          percent: 100,
          speedMbps: 0,
          fragmentIndex: item.fragmentCount,
          segmentsLabel: `seg ${item.fragmentCount}/${item.fragmentCount}`,
        };
      }

      return {
        ...item,
        downloadedMb: Number((item.totalMb * ratio).toFixed(1)),
        percent: Math.round(ratio * 100),
        speedMbps: nextSpeed,
        fragmentIndex: nextFrag,
        segmentsLabel: `seg ${nextFrag}/${item.fragmentCount}`,
      };
    }

    // Multi-segment HTTP transfer (scaled sample delta per ~650ms tick)
    const deltaMb = Number((nextSpeed * 0.24).toFixed(1));
    const nextDownloaded = Math.min(
      item.totalMb,
      Number((item.downloadedMb + deltaMb).toFixed(1)),
    );

    if (nextDownloaded >= item.totalMb) {
      return {
        ...item,
        status: "completed" as const,
        downloadedMb: item.totalMb,
        totalIsEstimate: false,
        percent: 100,
        speedMbps: 0,
        segmentsLabel: "SHA-256 verified",
      };
    }

    return {
      ...item,
      downloadedMb: nextDownloaded,
      percent: Math.min(99, Math.round((nextDownloaded / item.totalMb) * 100)),
      speedMbps: nextSpeed,
    };
  });

  return anyChanged ? next : transfers;
}

export function resetCompletedDemoTransfers(
  transfers: DemoTransfer[],
): DemoTransfer[] {
  const initialById = new Map(INITIAL_TRANSFERS.map((item) => [item.id, item]));
  return transfers.map((item) => {
    const seed = initialById.get(item.id);
    if (seed && seed.status === "downloading" && item.status === "completed") {
      return { ...seed };
    }
    return item;
  });
}

export function formatSizeMb(mb: number): string {
  if (mb >= 1000) {
    return `${(mb / 1000).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export function filterTransfers(
  transfers: DemoTransfer[],
  statusFilter: StatusFilter,
  categoryFilter: CategoryId | null,
  search: string,
): DemoTransfer[] {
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
}

export function computePreviewCounts(transfers: DemoTransfer[]) {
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
}

export function toggleTransferPause(
  transfers: DemoTransfer[],
  id: string,
): DemoTransfer[] {
  return transfers.map((item) => {
    if (item.id !== id) return item;
    if (item.status === "downloading") {
      return { ...item, status: "paused", speedMbps: 0 };
    }
    if (item.status === "paused" || item.status === "queued") {
      return {
        ...item,
        status: "downloading",
        speedMbps: item.baseSpeedMbps > 0 ? item.baseSpeedMbps : 14.4,
        segmentsLabel:
          item.fragmentCount && item.fragmentIndex !== undefined
            ? `seg ${item.fragmentIndex}/${item.fragmentCount}`
            : "8 connections",
      };
    }
    return item;
  });
}

export function getPreviewSurface(darkTheme: boolean): PreviewSurfaceTokens {
  return darkTheme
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
}
