import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { Gauge, Pause, Play, Plus, Search, X } from "lucide-react";

import type { GlobalSpeedLimit, QueueRecord } from "../types/download";

interface ToolbarProps {
  title: string;
  activeQueue: QueueRecord | null;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  globalLimit: GlobalSpeedLimit;
  onUpdateGlobalLimit: (enabled: boolean, limitBps: number) => Promise<void>;
  onPauseAll: () => Promise<void>;
  onResumeAll: () => Promise<void>;
  onStartQueue: (queueId: string) => Promise<void>;
  onPauseQueue: (queueId: string) => Promise<void>;
  onOpenAddDialog: () => void;
}

const GHOST_BTN =
  "inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]";

export function Toolbar({
  title,
  activeQueue,
  searchQuery,
  onSearchChange,
  searchInputRef,
  globalLimit,
  onUpdateGlobalLimit,
  onPauseAll,
  onResumeAll,
  onStartQueue,
  onPauseQueue,
  onOpenAddDialog,
}: ToolbarProps) {
  const lastLimitKbRef = useRef<number>(
    globalLimit.limitBps > 0 ? Math.round(globalLimit.limitBps / 1024) : 1024,
  );
  const [kbInput, setKbInput] = useState(() =>
    globalLimit.enabled && globalLimit.limitBps > 0
      ? String(Math.round(globalLimit.limitBps / 1024))
      : "",
  );

  useEffect(() => {
    if (globalLimit.limitBps > 0) {
      lastLimitKbRef.current = Math.round(globalLimit.limitBps / 1024);
    }
    if (globalLimit.enabled && globalLimit.limitBps > 0) {
      setKbInput(String(Math.round(globalLimit.limitBps / 1024)));
    } else if (!globalLimit.enabled) {
      setKbInput("");
    }
  }, [globalLimit.enabled, globalLimit.limitBps]);

  async function handleToggleLimit() {
    if (globalLimit.enabled) {
      await onUpdateGlobalLimit(false, lastLimitKbRef.current * 1024);
      return;
    }
    const parsed = Number.parseInt(kbInput, 10);
    const kb =
      Number.isFinite(parsed) && parsed > 0 ? parsed : lastLimitKbRef.current;
    lastLimitKbRef.current = kb;
    await onUpdateGlobalLimit(true, kb * 1024);
  }

  async function handleSetUnlimited() {
    setKbInput("");
    await onUpdateGlobalLimit(false, lastLimitKbRef.current * 1024);
  }

  async function handleLimitSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = kbInput.trim();
    const kb = trimmed ? Number.parseInt(trimmed, 10) : 0;
    if (!Number.isFinite(kb) || kb <= 0) {
      await handleSetUnlimited();
      return;
    }
    lastLimitKbRef.current = kb;
    await onUpdateGlobalLimit(true, kb * 1024);
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6">
      <div className="flex min-w-0 items-center gap-3">
        <h1 className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
          {title}
        </h1>
        {activeQueue ? (
          <div className="flex items-center gap-2">
            <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
              Max {activeQueue.maxConcurrent}
              {activeQueue.scheduleEnabled &&
              activeQueue.scheduleStartTime &&
              activeQueue.scheduleStopTime
                ? ` · ${activeQueue.scheduleStartTime}–${activeQueue.scheduleStopTime}`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => void onStartQueue(activeQueue.id)}
              className={GHOST_BTN}
            >
              <Play size={16} strokeWidth={1.5} />
              <span>Start queue</span>
            </button>
            <button
              type="button"
              onClick={() => void onPauseQueue(activeQueue.id)}
              className={GHOST_BTN}
            >
              <Pause size={16} strokeWidth={1.5} />
              <span>Pause queue</span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 items-center gap-2">
        <div className="relative flex min-w-[120px] items-center">
          <Search
            size={16}
            strokeWidth={1.5}
            aria-hidden="true"
            className="pointer-events-none absolute left-2 text-[var(--color-mute)]"
          />
          <input
            ref={searchInputRef}
            type="search"
            aria-label="Search downloads"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search filename or URL"
            className="h-8 w-44 min-w-[120px] rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] pl-8 pr-7 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange("")}
              className="absolute right-1 flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:text-[var(--color-ink)]"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>

        <form
          onSubmit={handleLimitSubmit}
          className="flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-1"
        >
          <button
            type="button"
            onClick={() => void handleToggleLimit()}
            aria-pressed={globalLimit.enabled}
            aria-label="Toggle global speed limit"
            title={
              globalLimit.enabled
                ? "Click to set speed limit to unlimited"
                : "Click to enable global speed limit"
            }
            className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-[var(--radius-sm)] px-2 text-[12px] font-medium transition-colors ${
              globalLimit.enabled
                ? "bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                : "text-[var(--color-body)] hover:bg-[var(--color-inset)]"
            }`}
          >
            <Gauge size={16} strokeWidth={1.5} />
            <span>{globalLimit.enabled ? "Limit" : "Unlimited"}</span>
          </button>
          <input
            type="number"
            min={0}
            aria-label="Global speed limit in KB/s"
            value={kbInput}
            onChange={(e) => setKbInput(e.target.value)}
            placeholder="Unlimited"
            className="font-mono-tabular h-6 w-20 rounded-[var(--radius-sm)] bg-transparent px-1 text-right text-[12px] text-[var(--color-ink)] placeholder:text-[var(--color-mute)]"
          />
          {globalLimit.enabled ? (
            <>
              <span className="font-mono-tabular text-[12px] text-[var(--color-mute)]">
                KB/s
              </span>
              <button
                type="button"
                aria-label="Set speed limit to unlimited"
                title="Set unlimited"
                onClick={() => void handleSetUnlimited()}
                className="flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] transition-colors hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </>
          ) : (
            <span className="font-mono-tabular pr-1 text-[12px] text-[var(--color-mute)]">
              KB/s
            </span>
          )}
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
          className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span>New download</span>
        </button>
      </div>
    </header>
  );
}
