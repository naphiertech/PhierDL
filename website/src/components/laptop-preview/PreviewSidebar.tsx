import {
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  FileArchive,
  Film,
  Layers,
  ListOrdered,
  Package,
} from "lucide-react";

import type {
  CategoryId,
  PreviewSurfaceTokens,
  StatusFilter,
} from "./state";

interface PreviewSidebarProps {
  surface: PreviewSurfaceTokens;
  statusFilter: StatusFilter;
  categoryFilter: CategoryId | null;
  counts: {
    all: number;
    active: number;
    queued: number;
    completed: number;
    video: number;
    archives: number;
    software: number;
  };
  aggregateSpeed: number;
  downloadingCount: number;
  onSelectStatus: (status: StatusFilter) => void;
  onSelectCategory: (category: CategoryId) => void;
}

export function PreviewSidebar({
  surface,
  statusFilter,
  categoryFilter,
  counts,
  aggregateSpeed,
  downloadingCount,
  onSelectStatus,
  onSelectCategory,
}: PreviewSidebarProps) {
  const statusItems = [
    { id: "all" as const, label: "All", Icon: Layers, count: counts.all },
    {
      id: "active" as const,
      label: "Active",
      Icon: ArrowDownToLine,
      count: counts.active,
    },
    { id: "queued" as const, label: "Queued", Icon: Clock, count: counts.queued },
    {
      id: "completed" as const,
      label: "Completed",
      Icon: CheckCircle2,
      count: counts.completed,
    },
  ];

  const categoryItems = [
    { id: "video" as const, label: "Video", Icon: Film, count: counts.video },
    {
      id: "archives" as const,
      label: "Archives",
      Icon: FileArchive,
      count: counts.archives,
    },
    {
      id: "software" as const,
      label: "Software",
      Icon: Package,
      count: counts.software,
    },
  ];

  return (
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
            className={`font-mono-tabular mb-1.5 px-2 text-[11px] font-medium uppercase ${surface.mute}`}
          >
            Transfers
          </p>
          <ul className="space-y-0.5">
            {statusItems.map(({ id, label, Icon, count }) => {
              const active = !categoryFilter && statusFilter === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelectStatus(id)}
                    aria-pressed={active}
                    className={`flex h-7 w-full cursor-pointer items-center justify-between rounded-[6px] border px-2 text-[13px] transition-colors ${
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
                    <span className={`font-mono-tabular text-[12px] ${surface.mute}`}>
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
            className={`font-mono-tabular mb-1.5 px-2 text-[11px] font-medium uppercase ${surface.mute}`}
          >
            Queues
          </p>
          <div className="space-y-0.5 text-[13px]">
            {[
              { name: "Default", count: 3 },
              { name: "Overnight", count: 1 },
            ].map((queue) => (
              <div
                key={queue.name}
                className={`flex h-7 items-center justify-between rounded-[6px] px-2 ${surface.body}`}
              >
                <span className="flex items-center gap-2">
                  <ListOrdered
                    size={13}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className={surface.mute}
                  />
                  <span>{queue.name}</span>
                </span>
                <span className={`font-mono-tabular text-[12px] ${surface.mute}`}>
                  {queue.count}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p
            className={`font-mono-tabular mb-1.5 px-2 text-[11px] font-medium uppercase ${surface.mute}`}
          >
            Categories
          </p>
          <ul className="space-y-0.5">
            {categoryItems.map(({ id, label, Icon, count }) => {
              const active = categoryFilter === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelectCategory(id)}
                    aria-pressed={active}
                    className={`flex h-7 w-full cursor-pointer items-center justify-between rounded-[6px] border px-2 text-[13px] transition-colors ${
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
                    <span className={`font-mono-tabular text-[12px] ${surface.mute}`}>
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
            {aggregateSpeed > 0 ? `${aggregateSpeed.toFixed(1)} MB/s` : "0.0 MB/s"}
          </span>
        </div>
        <div className="mt-0.5 flex items-baseline justify-between">
          <span className={`text-[12px] ${surface.mute}`}>Active</span>
          <span className={`font-mono-tabular text-[12px] ${surface.body}`}>
            {downloadingCount}
          </span>
        </div>
      </div>
    </aside>
  );
}
