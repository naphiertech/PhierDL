import { useEffect, useMemo, useState } from "react";

import { AddDownloadDialog } from "./components/AddDownloadDialog";
import { DownloadList } from "./components/DownloadList";
import { Sidebar, type StatusFilter } from "./components/Sidebar";
import { Toolbar } from "./components/Toolbar";
import {
  addDownload,
  getDefaultDownloadDir,
  listDownloads,
  subscribeEngineEvents,
} from "./lib/ipc";
import type {
  AddDownloadRequest,
  DownloadRecord,
  EngineEvent,
} from "./types/download";

const FILTER_PREDICATES: Record<
  StatusFilter,
  (item: DownloadRecord) => boolean
> = {
  all: () => true,
  active: (item) => isActiveStatus(item.status),
  completed: (item) => item.status === "completed",
  failed: (item) => item.status === "failed",
};

function isActiveStatus(status: DownloadRecord["status"]): boolean {
  return (
    status === "queued" ||
    status === "probing" ||
    status === "downloading" ||
    status === "verifying"
  );
}

function applyEngineEvent(
  prev: DownloadRecord[],
  event: EngineEvent,
): DownloadRecord[] {
  switch (event.type) {
    case "added": {
      if (prev.some((d) => d.id === event.download.id)) {
        return prev;
      }
      return [event.download, ...prev];
    }
    case "status_changed": {
      return prev.map((d) =>
        d.id === event.id ? event.download : d,
      );
    }
    case "progress": {
      return prev.map((d) =>
        d.id === event.id
          ? {
              ...d,
              downloadedBytes: event.downloadedBytes,
              totalBytes: event.totalBytes,
              speedBps: event.speedBps,
              etaSeconds: event.etaSeconds,
            }
          : d,
      );
    }
    case "completed": {
      return prev.map((d) =>
        d.id === event.download.id ? event.download : d,
      );
    }
  }
}

export default function App() {
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [defaultDir, setDefaultDir] = useState("");
  const [activeFilter, setActiveFilter] = useState<StatusFilter>("all");
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    void listDownloads().then((items) => {
      if (active) {
        setDownloads(items);
      }
    });

    void getDefaultDownloadDir().then((dir) => {
      if (active) {
        setDefaultDir(dir);
      }
    });

    void subscribeEngineEvents((event) => {
      if (active) {
        setDownloads((prev) => applyEngineEvent(prev, event));
      }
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

  async function handleAddDownload(request: AddDownloadRequest) {
    const created = await addDownload(request);
    setDownloads((prev) =>
      prev.some((d) => d.id === created.id) ? prev : [created, ...prev],
    );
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
          onOpenAddDialog={() => setAddOpen(true)}
        />
        <DownloadList
          downloads={filteredDownloads}
          onOpenAddDialog={() => setAddOpen(true)}
        />
      </main>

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
