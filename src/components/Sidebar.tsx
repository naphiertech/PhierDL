import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Layers,
} from "lucide-react";

import { formatSpeed } from "../lib/format";

export type StatusFilter = "all" | "active" | "completed" | "failed";

interface SidebarProps {
  activeFilter: StatusFilter;
  onSelectFilter: (filter: StatusFilter) => void;
  counts: Record<StatusFilter, number>;
  aggregateSpeedBps: number;
  activeCount: number;
}

const NAV_ITEMS: Array<{
  id: StatusFilter;
  label: string;
  Icon: typeof Layers;
}> = [
  { id: "all", label: "All", Icon: Layers },
  { id: "active", label: "Active", Icon: ArrowDownToLine },
  { id: "completed", label: "Completed", Icon: CheckCircle2 },
  { id: "failed", label: "Failed", Icon: AlertCircle },
];

export function Sidebar({
  activeFilter,
  onSelectFilter,
  counts,
  aggregateSpeedBps,
  activeCount,
}: SidebarProps) {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-[var(--color-hairline)] bg-[var(--color-canvas)]">
      <div className="flex h-14 items-center gap-2 border-b border-[var(--color-hairline)] px-4">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
        >
          <ArrowDownToLine size={16} strokeWidth={1.5} />
        </span>
        <span className="text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
          PhierDL
        </span>
      </div>

      <nav aria-label="Download status views" className="flex-1 px-3 py-4">
        <p className="font-mono-tabular mb-2 px-2 text-[12px] font-medium text-[var(--color-mute)]">
          Transfers
        </p>
        <ul className="space-y-1">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeFilter === id;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => onSelectFilter(id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex h-8 w-full items-center justify-between rounded-[var(--radius-sm)] px-2 text-[14px] transition-colors ${
                    isActive
                      ? "border border-[var(--color-hairline)] bg-[var(--color-surface)] font-medium text-[var(--color-ink)] shadow-[var(--shadow-whisper)]"
                      : "border border-transparent text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon
                      size={16}
                      strokeWidth={1.5}
                      className={
                        isActive
                          ? "text-[var(--color-ink)]"
                          : "text-[var(--color-mute)]"
                      }
                    />
                    <span>{label}</span>
                  </span>
                  <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                    {counts[id]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-[var(--color-hairline)] px-4 py-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] text-[var(--color-mute)]">Speed</span>
          <span className="font-mono-tabular text-[14px] font-medium text-[var(--color-ink)]">
            {formatSpeed(aggregateSpeedBps)}
          </span>
        </div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-[12px] text-[var(--color-mute)]">Active</span>
          <span className="font-mono-tabular text-[12px] text-[var(--color-body)]">
            {activeCount}
          </span>
        </div>
      </div>
    </aside>
  );
}
