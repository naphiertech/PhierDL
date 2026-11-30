import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  File,
  FileArchive,
  FileText,
  Film,
  Folder,
  HelpCircle,
  Image,
  Layers,
  ListOrdered,
  Music,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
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
  collapsed: boolean;
  onToggleCollapse: () => void;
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
  onOpenShortcuts: () => void;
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

const CATEGORY_ICONS: Record<string, typeof Folder> = {
  documents: FileText,
  archives: FileArchive,
  video: Film,
  audio: Music,
  software: Package,
  images: Image,
  other: File,
};

function categoryIconFor(cat: CategoryRecord): typeof Folder {
  return (
    CATEGORY_ICONS[cat.id.toLowerCase()] ??
    CATEGORY_ICONS[cat.name.toLowerCase()] ??
    Folder
  );
}

const NAV_BTN_ACTIVE =
  "border border-[var(--color-hairline)] border-l-2 border-l-[var(--color-accent)] bg-[var(--color-surface)] font-medium text-[var(--color-ink)] shadow-[var(--shadow-whisper)]";
const NAV_BTN_IDLE =
  "border border-transparent text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]";

export function Sidebar({
  collapsed,
  onToggleCollapse,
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
  onOpenShortcuts,
}: SidebarProps) {
  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      className={`flex shrink-0 flex-col overflow-hidden border-r border-[var(--color-hairline)] bg-[var(--color-canvas)] transition-[width] duration-[var(--duration-panel)] ease-[var(--ease-drawer)] ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <div
        className={`flex h-14 shrink-0 items-center border-b border-[var(--color-hairline)] ${
          collapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
        }`}
      >
        {!collapsed ? (
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
            >
              <ArrowDownToLine size={16} strokeWidth={1.5} />
            </span>
            <span className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
              PhierDL
            </span>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
        >
          {collapsed ? (
            <PanelLeftOpen size={16} strokeWidth={1.5} />
          ) : (
            <PanelLeftClose size={16} strokeWidth={1.5} />
          )}
        </button>
      </div>

      <nav
        aria-label="Download navigation"
        className={`phier-scroll flex-1 overflow-y-auto py-4 ${
          collapsed ? "space-y-4 px-2" : "space-y-6 px-3"
        }`}
      >
        <div>
          {!collapsed ? (
            <p className="font-mono-tabular mb-2 px-2 text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Transfers
            </p>
          ) : null}
          <ul className="space-y-1">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive =
                activeNav.kind === "status" && activeNav.status === id;
              const count = statusCounts[id];
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelectNav({ kind: "status", status: id })}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={collapsed ? label : undefined}
                    title={collapsed ? `${label} (${count})` : undefined}
                    className={`phier-press flex h-8 w-full items-center rounded-[var(--radius-sm)] text-[14px] ${
                      collapsed ? "justify-center px-0" : "justify-between px-2"
                    } ${isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE}`}
                  >
                    <span
                      className={`flex min-w-0 items-center ${
                        collapsed ? "" : "gap-2"
                      }`}
                    >
                      <Icon
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className={
                          isActive
                            ? "shrink-0 text-[var(--color-ink)]"
                            : "shrink-0 text-[var(--color-mute)]"
                        }
                      />
                      {!collapsed ? (
                        <span className="truncate">{label}</span>
                      ) : null}
                    </span>
                    {!collapsed ? (
                      <span className="font-mono-tabular ml-2 shrink-0 text-[12px] text-[var(--color-mute)]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div
          className={
            collapsed ? "border-t border-[var(--color-hairline)] pt-4" : ""
          }
        >
          <div
            className={`mb-2 flex items-center ${
              collapsed ? "justify-center" : "justify-between px-2"
            }`}
          >
            {!collapsed ? (
              <p className="font-mono-tabular text-[12px] font-medium uppercase text-[var(--color-mute)]">
                Queues
              </p>
            ) : null}
            <button
              type="button"
              onClick={onOpenCreateQueue}
              aria-label="New queue"
              title="New queue"
              className="phier-press flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
            >
              <Plus size={16} strokeWidth={1.5} />
            </button>
          </div>
          <ul className="space-y-1">
            {queues.map((queue) => {
              const isActive =
                activeNav.kind === "queue" && activeNav.queueId === queue.id;
              const count = queueCounts[queue.id] ?? 0;
              return (
                <li key={queue.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectNav({ kind: "queue", queueId: queue.id })
                    }
                    aria-current={isActive ? "page" : undefined}
                    aria-label={collapsed ? queue.name : undefined}
                    title={collapsed ? `${queue.name} (${count})` : undefined}
                    className={`phier-press flex h-8 min-w-0 flex-1 items-center rounded-[var(--radius-sm)] text-[14px] ${
                      collapsed ? "justify-center px-0" : "justify-between px-2"
                    } ${isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE}`}
                  >
                    <span
                      className={`flex min-w-0 items-center ${
                        collapsed ? "" : "gap-2"
                      }`}
                    >
                      <ListOrdered
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        className={
                          isActive
                            ? "shrink-0 text-[var(--color-ink)]"
                            : "shrink-0 text-[var(--color-mute)]"
                        }
                      />
                      {!collapsed ? (
                        <span className="truncate">{queue.name}</span>
                      ) : null}
                      {!collapsed && queue.isPaused ? (
                        <span className="font-mono-tabular shrink-0 rounded-[4px] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1 py-0.5 text-[10px] font-medium uppercase leading-none text-[var(--color-mute)]">
                          Paused
                        </span>
                      ) : null}
                    </span>
                    {!collapsed ? (
                      <span className="font-mono-tabular ml-2 shrink-0 text-[12px] text-[var(--color-mute)]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                  {!collapsed ? (
                    <>
                      <button
                        type="button"
                        aria-label={`Start queue ${queue.name}`}
                        title={
                          queue.isPaused
                            ? `Resume paused queue ${queue.name}`
                            : `Start queue ${queue.name}`
                        }
                        onClick={() => void onStartQueue(queue.id)}
                        className={`phier-press flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] hover:bg-[var(--color-inset)] ${
                          queue.isPaused
                            ? "text-[var(--color-accent)]"
                            : "text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                        }`}
                      >
                        <Play size={16} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Pause queue ${queue.name}`}
                        title={`Pause queue ${queue.name}`}
                        onClick={() => void onPauseQueue(queue.id)}
                        className="phier-press flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                      >
                        <Pause size={16} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Configure queue ${queue.name}`}
                        title={`Configure queue ${queue.name}`}
                        onClick={() => onOpenEditQueue(queue)}
                        className="phier-press flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
                      >
                        <SlidersHorizontal size={16} strokeWidth={1.5} />
                      </button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>

        <div
          className={
            collapsed ? "border-t border-[var(--color-hairline)] pt-4" : ""
          }
        >
          {!collapsed ? (
            <p className="font-mono-tabular mb-2 px-2 text-[12px] font-medium uppercase text-[var(--color-mute)]">
              Categories
            </p>
          ) : null}
          <ul className="space-y-1">
            {categories.map((cat) => {
              const isActive =
                activeNav.kind === "category" &&
                activeNav.categoryId === cat.id;
              const CategoryIcon = categoryIconFor(cat);
              const count = categoryCounts[cat.id] ?? 0;
              return (
                <li key={cat.id}>
                  <button
                    type="button"
                    onClick={() =>
                      onSelectNav({ kind: "category", categoryId: cat.id })
                    }
                    aria-current={isActive ? "page" : undefined}
                    aria-label={collapsed ? cat.name : undefined}
                    title={collapsed ? `${cat.name} (${count})` : undefined}
                    className={`phier-press flex h-8 w-full items-center rounded-[var(--radius-sm)] text-[14px] ${
                      collapsed ? "justify-center px-0" : "justify-between px-2"
                    } ${isActive ? NAV_BTN_ACTIVE : NAV_BTN_IDLE}`}
                  >
                    <span
                      className={`flex min-w-0 items-center ${
                        collapsed ? "" : "gap-2"
                      }`}
                    >
                      <CategoryIcon
                        size={16}
                        strokeWidth={1.5}
                        aria-hidden="true"
                        data-category-icon={cat.id}
                        className={
                          isActive
                            ? "shrink-0 text-[var(--color-ink)]"
                            : "shrink-0 text-[var(--color-mute)]"
                        }
                      />
                      {!collapsed ? (
                        <span className="truncate">{cat.name}</span>
                      ) : null}
                    </span>
                    {!collapsed ? (
                      <span className="font-mono-tabular ml-2 shrink-0 text-[12px] text-[var(--color-mute)]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>

      <div
        className={`border-t border-[var(--color-hairline)] py-3 ${
          collapsed ? "px-2" : "px-3"
        }`}
      >
        <div
          className={`mb-3 flex items-center ${
            collapsed ? "flex-col gap-1" : "gap-1.5"
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectNav({ kind: "settings" })}
            aria-current={activeNav.kind === "settings" ? "page" : undefined}
            aria-label={collapsed ? "Settings" : undefined}
            title={collapsed ? "Settings" : undefined}
            className={`phier-press flex h-8 items-center rounded-[var(--radius-sm)] text-[14px] ${
              collapsed ? "w-full justify-center px-0" : "min-w-0 flex-1 gap-2 px-2"
            } ${activeNav.kind === "settings" ? NAV_BTN_ACTIVE : NAV_BTN_IDLE}`}
          >
            <Settings
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className={
                activeNav.kind === "settings"
                  ? "shrink-0 text-[var(--color-ink)]"
                  : "shrink-0 text-[var(--color-mute)]"
              }
            />
            {!collapsed ? <span className="truncate">Settings</span> : null}
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className={`phier-press flex h-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)] ${
              collapsed ? "w-full" : "w-8"
            }`}
          >
            <HelpCircle size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {collapsed ? (
          <div
            title={`Speed: ${formatSpeed(aggregateSpeedBps)} · Active: ${activeCount}`}
            className="flex flex-col items-center gap-0.5 text-center"
          >
            <span className="font-mono-tabular w-full truncate text-[10px] font-medium text-[var(--color-ink)]">
              {formatSpeed(aggregateSpeedBps)}
            </span>
            <span className="font-mono-tabular text-[10px] text-[var(--color-mute)]">
              {activeCount}
            </span>
          </div>
        ) : (
          <div className="px-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] text-[var(--color-mute)]">
                Speed
              </span>
              <span className="font-mono-tabular truncate text-[14px] font-medium text-[var(--color-ink)]">
                {formatSpeed(aggregateSpeedBps)}
              </span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-[12px] text-[var(--color-mute)]">
                Active
              </span>
              <span className="font-mono-tabular text-[12px] text-[var(--color-body)]">
                {activeCount}
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
