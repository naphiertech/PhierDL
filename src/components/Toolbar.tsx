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
  "phier-press inline-flex h-8 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 text-[14px] font-medium text-[var(--color-ink)] hover:bg-[var(--color-inset)]";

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
    <header className="@container flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-4 @[640px]:gap-3">
      <div className="flex min-w-0 shrink items-center gap-2">
        <h1 className="truncate whitespace-nowrap text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
          {title}
        </h1>
        {activeQueue ? (
          <div className="flex shrink-0 items-center gap-2">
            <span className="font-mono-tabular hidden text-[12px] text-[var(--color-mute)] @[960px]:inline">
              Max {activeQueue.maxConcurrent}
              {activeQueue.scheduleEnabled &&
              activeQueue.scheduleStartTime &&
              activeQueue.scheduleStopTime
                ? ` · ${activeQueue.scheduleStartTime}–${activeQueue.scheduleStopTime}`
                : ""}
            </span>
            <button
              type="button"
              aria-label="Start queue"
              title="Start queue"
              onClick={() => void onStartQueue(activeQueue.id)}
              className={`${GHOST_BTN} @[760px]:px-3`}
            >
              <Play size={16} strokeWidth={1.5} />
              <span className="hidden @[760px]:inline">Start queue</span>
            </button>
            <button
              type="button"
              aria-label="Pause queue"
              title="Pause queue"
              onClick={() => void onPauseQueue(activeQueue.id)}
              className={`${GHOST_BTN} @[760px]:px-3`}
            >
              <Pause size={16} strokeWidth={1.5} />
              <span className="hidden @[760px]:inline">Pause queue</span>
            </button>
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 @[640px]:gap-2">
        <div className="relative hidden min-w-[72px] max-w-[220px] flex-1 items-center @[300px]:flex">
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
            placeholder="Search..."
            className="h-8 w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] pl-8 pr-7 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]"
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
          className="hidden shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-1 @[440px]:flex"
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
            className={`phier-press inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-[var(--radius-sm)] px-2 text-[12px] font-medium ${
              globalLimit.enabled
                ? "bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                : "text-[var(--color-body)] hover:bg-[var(--color-inset)]"
            }`}
          >
            <Gauge size={16} strokeWidth={1.5} />
            <span className="hidden @[640px]:inline">
              {globalLimit.enabled ? "Limit" : "Unlimited"}
            </span>
          </button>
          <input
            type="number"
            min={0}
            aria-label="Global speed limit in KB/s"
            value={kbInput}
            onChange={(e) => setKbInput(e.target.value)}
            placeholder="KB/s"
            className="font-mono-tabular phier-no-spin h-6 w-16 rounded-[var(--radius-sm)] bg-transparent px-1.5 text-right text-[12px] text-[var(--color-ink)] placeholder:text-[var(--color-mute)]"
          />
          {globalLimit.enabled ? (
            <>
              <span className="font-mono-tabular hidden text-[12px] text-[var(--color-mute)] @[640px]:inline">
                KB/s
              </span>
              <button
                type="button"
                aria-label="Set speed limit to unlimited"
                title="Set unlimited"
                onClick={() => void handleSetUnlimited()}
                className="phier-press flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </>
          ) : null}
        </form>

        <button
          type="button"
          aria-label="Pause all"
          title="Pause all"
          onClick={() => void onPauseAll()}
          className={`${GHOST_BTN} hidden @[380px]:inline-flex @[920px]:px-3`}
        >
          <Pause size={16} strokeWidth={1.5} />
          <span className="hidden @[920px]:inline">Pause all</span>
        </button>

        <button
          type="button"
          aria-label="Resume all"
          title="Resume all"
          onClick={() => void onResumeAll()}
          className={`${GHOST_BTN} hidden @[380px]:inline-flex @[920px]:px-3`}
        >
          <Play size={16} strokeWidth={1.5} />
          <span className="hidden @[920px]:inline">Resume all</span>
        </button>

        <button
          type="button"
          aria-label="New download"
          title="New download"
          onClick={onOpenAddDialog}
          className="phier-press inline-flex h-8 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-2 text-[14px] font-medium text-[var(--color-on-primary)] hover:opacity-90 @[560px]:px-3"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span className="hidden @[560px]:inline">New download</span>
        </button>
      </div>
    </header>
  );
}
