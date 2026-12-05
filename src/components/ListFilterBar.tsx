import { useEffect, useRef, useState } from "react";
import { ArrowUpDown, RotateCcw, Trash2, X } from "lucide-react";

import type { StatusFilter } from "./Sidebar";

export type KindFilter = "all" | "http" | "media" | "torrent";
export type SortOption = "default" | "name" | "size" | "speed" | "progress";

interface ListFilterBarProps {
  kindFilter: KindFilter;
  onKindFilterChange: (value: KindFilter) => void;
  showStatusFilter: boolean;
  secondaryStatus: StatusFilter;
  onSecondaryStatusChange: (value: StatusFilter) => void;
  sortKey: SortOption;
  onSortKeyChange: (value: SortOption) => void;
  isQueueView: boolean;
  completedCount: number;
  clearingCompleted: boolean;
  onClearCompleted: () => Promise<void>;
  visibleCount: number;
  checkedCount: number;
  allVisibleChecked: boolean;
  someVisibleChecked: boolean;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onRequestBulkRemove: () => void;
}

const KIND_OPTIONS: Array<{ id: KindFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "http", label: "Direct" },
  { id: "media", label: "Media" },
  { id: "torrent", label: "Torrent" },
];

export function ListFilterBar({
  kindFilter,
  onKindFilterChange,
  showStatusFilter,
  secondaryStatus,
  onSecondaryStatusChange,
  sortKey,
  onSortKeyChange,
  isQueueView,
  completedCount,
  clearingCompleted,
  onClearCompleted,
  visibleCount,
  checkedCount,
  allVisibleChecked,
  someVisibleChecked,
  onToggleSelectAll,
  onClearSelection,
  onRequestBulkRemove,
}: ListFilterBarProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        someVisibleChecked && !allVisibleChecked;
    }
  }, [someVisibleChecked, allVisibleChecked]);

  useEffect(() => {
    if (completedCount === 0) {
      setConfirmClear(false);
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    }
  }, [completedCount]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  function handleClearClick() {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
      }
      confirmTimerRef.current = setTimeout(() => {
        setConfirmClear(false);
        confirmTimerRef.current = null;
      }, 4000);
      return;
    }

    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmClear(false);
    void onClearCompleted();
  }

  const hasActiveFilter =
    kindFilter !== "all" || (showStatusFilter && secondaryStatus !== "all");

  if (checkedCount > 0) {
    return (
      <div
        role="region"
        aria-label="Bulk selection actions"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] bg-[var(--color-surface)] px-4 py-2"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--color-ink)]">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allVisibleChecked}
              aria-label="Select all visible downloads"
              onChange={onToggleSelectAll}
              className="h-4 w-4 cursor-pointer rounded-[4px] accent-[var(--color-accent)]"
            />
            <span className="font-mono-tabular">
              {checkedCount} selected
            </span>
          </label>

          <button
            type="button"
            onClick={onClearSelection}
            className="phier-press inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-2 text-[12px] font-medium text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
          >
            <X size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onRequestBulkRemove}
          className="phier-press inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-error)] bg-[var(--color-surface)] px-2.5 text-[12px] font-medium text-[var(--color-error)] hover:bg-[var(--color-inset)]"
        >
          <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>Delete selected ({checkedCount})</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {visibleCount > 0 ? (
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allVisibleChecked}
            aria-label="Select all visible downloads"
            title="Select all visible downloads"
            onChange={onToggleSelectAll}
            className="h-4 w-4 cursor-pointer rounded-[4px] accent-[var(--color-accent)]"
          />
        ) : null}

        <div
          role="radiogroup"
          aria-label="Filter by type"
          className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-0.5"
        >
          {KIND_OPTIONS.map(({ id, label }) => {
            const active = kindFilter === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onKindFilterChange(id)}
                className={`phier-press h-6 rounded-[4px] px-2.5 text-[12px] font-medium ${
                  active
                    ? "bg-[var(--color-inset)] text-[var(--color-ink)]"
                    : "text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {showStatusFilter ? (
          <select
            aria-label="Filter by status"
            value={secondaryStatus}
            onChange={(e) =>
              onSecondaryStatusChange(e.target.value as StatusFilter)
            }
            className="h-7 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-ink)]"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="queued">Queued</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>
        ) : null}

        {hasActiveFilter ? (
          <button
            type="button"
            onClick={() => {
              onKindFilterChange("all");
              onSecondaryStatusChange("all");
            }}
            className="phier-press inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5">
          <ArrowUpDown
            size={14}
            strokeWidth={1.5}
            aria-hidden="true"
            className="shrink-0 text-[var(--color-mute)]"
          />
          <select
            aria-label="Sort downloads"
            value={sortKey}
            onChange={(e) => onSortKeyChange(e.target.value as SortOption)}
            className="h-7 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[12px] text-[var(--color-ink)]"
          >
            <option value="default">
              {isQueueView ? "Queue order" : "Newest"}
            </option>
            <option value="name">Name (A–Z)</option>
            <option value="size">Size (Largest)</option>
            <option value="speed">Speed (Fastest)</option>
            <option value="progress">Progress</option>
          </select>
        </div>

        {completedCount > 0 ? (
          <button
            type="button"
            disabled={clearingCompleted}
            onClick={handleClearClick}
            className={`phier-press inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border px-2.5 text-[12px] font-medium disabled:opacity-50 ${
              confirmClear
                ? "border-[var(--color-error)] bg-[var(--color-surface)] text-[var(--color-error)]"
                : "border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
            }`}
          >
            <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>
              {clearingCompleted
                ? "Clearing..."
                : confirmClear
                  ? `Confirm clear (${completedCount})`
                  : "Clear completed"}
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
