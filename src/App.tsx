import { useEffect, useMemo, useState } from "react";

import { AddDownloadDialog } from "./components/AddDownloadDialog";
import { DownloadList } from "./components/DownloadList";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { Sidebar, type StatusFilter } from "./components/Sidebar";
import { Toolbar } from "./components/Toolbar";
import {
  addDownload,
  cancelDownload,
  getDefaultDownloadDir,
  getGlobalSpeedLimit,
  listDownloads,
  pauseAll,
  pauseDownload,
  refreshDownloadLink,
  restartDownload,
  resumeAll,
  resumeDownload,
  retryDownload,
  setDownloadSpeedLimit,
  setGlobalSpeedLimit,
  subscribeEngineEvents,
  verifyDownloadChecksum,
} from "./lib/ipc";
import type {
  AddDownloadRequest,
  ChecksumAlgorithm,
  DownloadRecord,
  EngineEvent,
  GlobalSpeedLimit,
  RefreshLinkRequest,
} from "./types/download";

const FILTER_PREDICATES: Record<
  StatusFilter,
  (item: DownloadRecord) => boolean
> = {
  all: () => true,
  active: (item) => isActiveStatus(item.status),
  completed: (item) => item.status === "completed",
  failed: (item) =>
    item.status === "failed" || item.status === "needs_refresh",
};

function isActiveStatus(status: DownloadRecord["status"]): boolean {
  return (
    status === "queued" ||
    status === "probing" ||
    status === "downloading" ||
    status === "verifying"
  );
}

function upsertDownload(
  prev: DownloadRecord[],
  record: DownloadRecord,
): DownloadRecord[] {
  const exists = prev.some((d) => d.id === record.id);
  if (!exists) {
    return [record, ...prev];
  }
  return prev.map((d) => (d.id === record.id ? record : d));
}

function applyEngineEvent(
  prev: DownloadRecord[],
  event: EngineEvent,
): DownloadRecord[] {
  switch (event.type) {
    case "added":
    case "completed":
    case "updated":
      return upsertDownload(prev, event.download);
    case "status_changed":
      return upsertDownload(prev, event.download);
    case "progress":
      return prev.map((d) =>
        d.id === event.id
          ? {
              ...d,
              downloadedBytes: event.downloadedBytes,
              totalBytes: event.totalBytes,
              speedBps: event.speedBps,
              etaSeconds: event.etaSeconds,
              segments: event.segments,
            }
          : d,
      );
    case "global_speed_limit_changed":
      return prev;
  }
}

export default function App() {
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [defaultDir, setDefaultDir] = useState("");
  const [globalLimit, setGlobalLimit] = useState<GlobalSpeedLimit>({
    enabled: false,
    limitBps: 0,
  });
  const [activeFilter, setActiveFilter] = useState<StatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    void listDownloads().then((items) => {
      if (active) setDownloads(items);
    });

    void getDefaultDownloadDir().then((dir) => {
      if (active) setDefaultDir(dir);
    });

    void getGlobalSpeedLimit().then((limit) => {
      if (active) setGlobalLimit(limit);
    });

    void subscribeEngineEvents((event) => {
      if (!active) return;
      if (event.type === "global_speed_limit_changed") {
        setGlobalLimit({ enabled: event.enabled, limitBps: event.limitBps });
        return;
      }
      setDownloads((prev) => applyEngineEvent(prev, event));
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const counts = useMemo<Record<StatusFilter, number>>(
    () => ({
      all: downloads.length,
      active: downloads.filter(FILTER_PREDICATES.active).length,
      completed: downloads.filter(FILTER_PREDICATES.completed).length,
      failed: downloads.filter(FILTER_PREDICATES.failed).length,
    }),
    [downloads],
  );

  const aggregateSpeedBps = useMemo(() => {
    let total = 0;
    for (const item of downloads) {
      if (item.status === "downloading") {
        total += item.speedBps;
      }
    }
    return total;
  }, [downloads]);

  const filteredDownloads = useMemo(
    () => downloads.filter(FILTER_PREDICATES[activeFilter]),
    [downloads, activeFilter],
  );

  const selectedDownload = useMemo(
    () => downloads.find((d) => d.id === selectedId) ?? null,
    [downloads, selectedId],
  );

  async function handleAddDownload(request: AddDownloadRequest) {
    const created = await addDownload(request);
    setDownloads((prev) => upsertDownload(prev, created));
    setSelectedId(created.id);
  }

  async function handlePause(id: string) {
    const updated = await pauseDownload(id);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleResume(id: string) {
    const updated = await resumeDownload(id);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleCancel(id: string, deletePart: boolean) {
    const updated = await cancelDownload(id, deletePart);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleRetry(id: string) {
    const updated = await retryDownload(id);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleRestart(id: string) {
    const updated = await restartDownload(id);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleRefreshLink(id: string, req: RefreshLinkRequest) {
    const updated = await refreshDownloadLink(id, req);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleSetDownloadSpeedLimit(
    id: string,
    limitBps: number | null,
  ) {
    const updated = await setDownloadSpeedLimit(id, limitBps);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleVerifyChecksum(
    id: string,
    algo: ChecksumAlgorithm | null,
    expectedHex: string | null,
  ) {
    const updated = await verifyDownloadChecksum(id, algo, expectedHex);
    setDownloads((prev) => upsertDownload(prev, updated));
  }

  async function handleUpdateGlobalLimit(enabled: boolean, limitBps: number) {
    const updated = await setGlobalSpeedLimit(enabled, limitBps);
    setGlobalLimit(updated);
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <Sidebar
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        counts={counts}
        aggregateSpeedBps={aggregateSpeedBps}
        activeCount={counts.active}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <Toolbar
          activeFilter={activeFilter}
          globalLimit={globalLimit}
          onUpdateGlobalLimit={handleUpdateGlobalLimit}
          onPauseAll={pauseAll}
          onResumeAll={resumeAll}
          onOpenAddDialog={() => setAddOpen(true)}
        />
        <DownloadList
          downloads={filteredDownloads}
          selectedId={selectedId}
          onSelect={(id) =>
            setSelectedId((prev) => (prev === id ? null : id))
          }
          onPause={handlePause}
          onResume={handleResume}
          onRetry={handleRetry}
          onCancel={handleCancel}
          onOpenAddDialog={() => setAddOpen(true)}
        />
      </main>

      {selectedDownload ? (
        <InspectorDrawer
          download={selectedDownload}
          onClose={() => setSelectedId(null)}
          onPause={handlePause}
          onResume={handleResume}
          onCancel={handleCancel}
          onRetry={handleRetry}
          onRestart={handleRestart}
          onRefreshLink={handleRefreshLink}
          onSetSpeedLimit={handleSetDownloadSpeedLimit}
          onVerifyChecksum={handleVerifyChecksum}
        />
      ) : null}

      {addOpen ? (
        <AddDownloadDialog
          defaultDir={defaultDir}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAddDownload}
        />
      ) : null}
    </div>
  );
}
