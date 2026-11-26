import { useEffect, useState, type FormEvent } from "react";
import { Gauge, Pause, Play, Plus } from "lucide-react";

import type { GlobalSpeedLimit } from "../types/download";
import type { StatusFilter } from "./Sidebar";

interface ToolbarProps {
  activeFilter: StatusFilter;
  globalLimit: GlobalSpeedLimit;
  onUpdateGlobalLimit: (enabled: boolean, limitBps: number) => Promise<void>;
  onPauseAll: () => Promise<void>;
  onResumeAll: () => Promise<void>;
  onOpenAddDialog: () => void;
}

const TITLES: Record<StatusFilter, string> = {
  all: "All downloads",
  active: "Active downloads",
  completed: "Completed downloads",
  failed: "Failed downloads",
};

const GHOST_BTN =
  "inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]";

export function Toolbar({
  activeFilter,
  globalLimit,
  onUpdateGlobalLimit,
  onPauseAll,
  onResumeAll,
  onOpenAddDialog,
}: ToolbarProps) {
  const [kbInput, setKbInput] = useState(() =>
    globalLimit.limitBps > 0 ? String(Math.round(globalLimit.limitBps / 1024)) : "1024",
  );

  useEffect(() => {
    if (globalLimit.limitBps > 0) {
      setKbInput(String(Math.round(globalLimit.limitBps / 1024)));
    }
  }, [globalLimit.limitBps]);

  async function handleToggleLimit() {
    const kb = Math.max(1, Number.parseInt(kbInput, 10) || 1024);
    await onUpdateGlobalLimit(!globalLimit.enabled, kb * 1024);
  }

  async function handleLimitSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kb = Math.max(0, Number.parseInt(kbInput, 10) || 0);
    await onUpdateGlobalLimit(kb > 0, kb * 1024);
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6">
      <h1 className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
        {TITLES[activeFilter]}
      </h1>

      <div className="flex items-center gap-2">
        <form
          onSubmit={handleLimitSubmit}
          className="flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => void handleToggleLimit()}
            aria-pressed={globalLimit.enabled}
            aria-label="Toggle global speed limit"
            className={`inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium transition-colors ${
              globalLimit.enabled
                ? "bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                : "text-[var(--color-body)] hover:bg-[var(--color-inset)]"
            }`}
          >
            <Gauge size={16} strokeWidth={1.5} />
            <span>Limit</span>
          </button>
          <input
            type="number"
            min={0}
            aria-label="Global speed limit in KB/s"
            value={kbInput}
            onChange={(e) => setKbInput(e.target.value)}
            className="font-mono-tabular h-6 w-20 rounded-[var(--radius-sm)] bg-transparent px-1 text-right text-[12px] text-[var(--color-ink)]"
          />
          <span className="font-mono-tabular pr-1 text-[12px] text-[var(--color-mute)]">
            KB/s
          </span>
        </form>

        <button
          type="button"
          onClick={() => void onPauseAll()}
          className={GHOST_BTN}
        >
          <Pause size={16} strokeWidth={1.5} />
          <span>Pause all</span>
        </button>

        <button
          type="button"
          onClick={() => void onResumeAll()}
          className={GHOST_BTN}
        >
          <Play size={16} strokeWidth={1.5} />
          <span>Resume all</span>
        </button>

        <button
          type="button"
          onClick={onOpenAddDialog}
          className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span>New download</span>
        </button>
      </div>
    </header>
  );
}
