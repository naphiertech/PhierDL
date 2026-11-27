import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Folder,
  Layers,
  ListOrdered,
  Pause,
  Play,
  Plus,
  Settings,
  SlidersHorizontal,
} from "lucide-react";

import { formatSpeed } from "../lib/format";
import type { CategoryRecord, QueueRecord } from "../types/download";

export type StatusFilter = "all" | "active" | "queued" | "completed" | "failed";

export type ActiveNav =
  | { kind: "status"; status: StatusFilter }
  | { kind: "queue"; queueId: string }
  | { kind: "category"; categoryId: string }
  | { kind: "settings" };

interface SidebarProps {
  activeNav: ActiveNav;
  onSelectNav: (nav: ActiveNav) => void;
  statusCounts: Record<StatusFilter, number>;
  queues: QueueRecord[];
  queueCounts: Record<string, number>;
  categories: CategoryRecord[];
  categoryCounts: Record<string, number>;
  aggregateSpeedBps: number;
  activeCount: number;
  onOpenCreateQueue: () => void;
  onOpenEditQueue: (queue: QueueRecord) => void;
  onStartQueue: (queueId: string) => Promise<void>;
  onPauseQueue: (queueId: string) => Promise<void>;
}

const NAV_ITEMS: Array<{
  id: StatusFilter;
  label: string;
  Icon: typeof Layers;
}> = [
  { id: "all", label: "All", Icon: Layers },
  { id: "active", label: "Active", Icon: ArrowDownToLine },
  { id: "queued", label: "Queued", Icon: Clock },
  { id: "completed", label: "Completed", Icon: CheckCircle2 },
  { id: "failed", label: "Failed", Icon: AlertCircle },
];

const NAV_BTN_ACTIVE =
  "border border-[var(--color-hairline)] border-l-2 border-l-[var(--color-accent)] bg-[var(--color-surface)] font-medium text-[var(--color-ink)] shadow-[var(--shadow-whisper)]";
const NAV_BTN_IDLE =
  "border border-transparent text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]";

export function Sidebar({
  activeNav,
  onSelectNav,
  statusCounts,
  queues,
  queueCounts,
  categories,
  categoryCounts,
  aggregateSpeedBps,
  activeCount,
  onOpenCreateQueue,
  onOpenEditQueue,
  onStartQueue,
  onPauseQueue,
}: SidebarProps) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-[var(--color-hairline)] bg-[var(--color-canvas)]">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--color-hairline)] px-4">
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

      <nav
        aria-label="Download navigation"
        className="phier-scroll flex-1 space-y-6 overflow-y-auto px-3 py-4"
      >
        <div>
          <p className="font-mono-tabular mb-2 px-2 text-[12px] font-medium uppercase text-[var(--color-mute)]">
            Transfers
          </p>
          <ul className="space-y-1">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive =
                activeNav.kind === "status" && activeNav.status === id;
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelectNav({ kind: "status", status: id })}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-8 w-full items-center justify-between rounded-[var(--radius-sm)] px-2 text-[14px] transition-colors ${
                      isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE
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
                      {statusCounts[id]}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between px-2">
            <p className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Queues
            </p>
            <button
              type="button"
              onClick={onOpenCreateQueue}
              aria-label="New queue"
              className="flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
            >
              <Plus size={16} strokeWidth={1.5} />
            </button>
          </div>
          <ul className="space-y-1">
            {queues.map((queue) => {
              const isActive =
                activeNav.kind === "queue" && activeNav.queueId === queue.id;
              return (
                <li key={queue.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectNav({ kind: "queue", queueId: queue.id })
                    }
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-8 min-w-0 flex-1 items-center justify-between rounded-[var(--radius-sm)] px-2 text-[14px] transition-colors ${
                      isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ListOrdered
                        size={16}
                        strokeWidth={1.5}
                        className={
                          isActive
                            ? "shrink-0 text-[var(--color-ink)]"
                            : "shrink-0 text-[var(--color-mute)]"
                        }
                      />
                      <span className="truncate">{queue.name}</span>
                    </span>
                    <span className="font-mono-tabular ml-2 shrink-0 text-[12px] text-[var(--color-mute)]">
                      {queueCounts[queue.id] ?? 0}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Start queue ${queue.name}`}
                    onClick={() => void onStartQueue(queue.id)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                  >
                    <Play size={16} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Pause queue ${queue.name}`}
                    onClick={() => void onPauseQueue(queue.id)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                  >
                    <Pause size={16} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Configure queue ${queue.name}`}
                    onClick={() => onOpenEditQueue(queue)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                  >
                    <SlidersHorizontal size={16} strokeWidth={1.5} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <p className="font-mono-tabular mb-2 px-2 text-[12px] font-medium uppercase text-[var(--color-mute)]">
            Categories
          </p>
          <ul className="space-y-1">
            {categories.map((cat) => {
              const isActive =
                activeNav.kind === "category" &&
                activeNav.categoryId === cat.id;
              return (
                <li key={cat.id}>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectNav({ kind: "category", categoryId: cat.id })
                    }
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-8 w-full items-center justify-between rounded-[var(--radius-sm)] px-2 text-[14px] transition-colors ${
                      isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Folder
                        size={16}
                        strokeWidth={1.5}
                        className={
                          isActive
                            ? "shrink-0 text-[var(--color-ink)]"
                            : "shrink-0 text-[var(--color-mute)]"
                        }
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                      {categoryCounts[cat.id] ?? 0}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div className="border-t border-[var(--color-hairline)] px-3 py-3">
        <button
          type="button"
          onClick={() => onSelectNav({ kind: "settings" })}
          aria-current={activeNav.kind === "settings" ? "page" : undefined}
          className={`mb-3 flex h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 text-[14px] transition-colors ${
            activeNav.kind === "settings" ? NAV_BTN_ACTIVE : NAV_BTN_IDLE
          }`}
        >
          <Settings
            size={16}
            strokeWidth={1.5}
            className={
              activeNav.kind === "settings"
                ? "text-[var(--color-ink)]"
                : "text-[var(--color-mute)]"
            }
          />
          <span>Settings</span>
        </button>

        <div className="px-1">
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
      </div>
    </aside>
  );
}
