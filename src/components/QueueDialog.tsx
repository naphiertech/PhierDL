import { useRef, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";

import type {
  CreateQueueRequest,
  QueueRecord,
  UpdateQueueRequest,
} from "../types/download";

interface QueueDialogProps {
  queue: QueueRecord | null;
  onClose: () => void;
  onCreate: (req: CreateQueueRequest) => Promise<void>;
  onUpdate: (id: string, req: UpdateQueueRequest) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const WEEKDAYS = [
  { label: "Mon", bit: 1 << 0 },
  { label: "Tue", bit: 1 << 1 },
  { label: "Wed", bit: 1 << 2 },
  { label: "Thu", bit: 1 << 3 },
  { label: "Fri", bit: 1 << 4 },
  { label: "Sat", bit: 1 << 5 },
  { label: "Sun", bit: 1 << 6 },
];

const LABEL_CLASS =
  "mb-1 block text-[14px] font-medium text-[var(--color-ink)]";
const INPUT_CLASS =
  "w-full rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[14px] text-[var(--color-ink)] placeholder:text-[var(--color-faint)]";

export function QueueDialog({
  queue,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: QueueDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  const [name, setName] = useState(queue?.name ?? "");
  const [maxConcurrent, setMaxConcurrent] = useState(
    String(queue?.maxConcurrent ?? 3),
  );
  const [scheduleEnabled, setScheduleEnabled] = useState(
    queue?.scheduleEnabled ?? false,
  );
  const [startTime, setStartTime] = useState(
    queue?.scheduleStartTime ?? "02:00",
  );
  const [stopTime, setStopTime] = useState(queue?.scheduleStopTime ?? "06:00");
  const [daysMask, setDaysMask] = useState(queue?.scheduleDaysMask ?? 0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleDay(bit: number) {
    setDaysMask((prev) => prev ^ bit);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Queue name is required");
      return;
    }
    const maxC = Math.max(
      1,
      Math.min(16, Number.parseInt(maxConcurrent, 10) || 3),
    );
    setSubmitting(true);
    setError(null);
    try {
      if (queue) {
        await onUpdate(queue.id, {
          name: trimmed,
          maxConcurrent: maxC,
          scheduleEnabled,
          scheduleStartTime: scheduleEnabled ? startTime : null,
          scheduleStopTime: scheduleEnabled ? stopTime : null,
          scheduleDaysMask: scheduleEnabled ? daysMask : 0,
        });
      } else {
        await onCreate({
          name: trimmed,
          maxConcurrent: maxC,
          scheduleEnabled,
          scheduleStartTime: scheduleEnabled ? startTime : null,
          scheduleStopTime: scheduleEnabled ? stopTime : null,
          scheduleDaysMask: scheduleEnabled ? daysMask : 0,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!queue || queue.isDefault) return;
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(queue.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="queue-dialog-title"
      className="phier-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
    >
      <div className="phier-modal-enter w-full max-w-md rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-6 py-4">
          <h2
            id="queue-dialog-title"
            className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
          >
            {queue ? "Configure queue" : "New queue"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue dialog"
            className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="queue-name" className={LABEL_CLASS}>
              Queue name
            </label>
            <input
              id="queue-name"
              type="text"
              autoFocus={!queue?.isDefault}
              required
              disabled={queue?.isDefault}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Overnight"
              className={`${INPUT_CLASS} disabled:opacity-60`}
            />
          </div>

          <div>
            <label htmlFor="queue-concurrency" className={LABEL_CLASS}>
              Max concurrent downloads (1–16)
            </label>
            <input
              id="queue-concurrency"
              type="number"
              autoFocus={Boolean(queue?.isDefault)}
              min={1}
              max={16}
              value={maxConcurrent}
              onChange={(e) => setMaxConcurrent(e.target.value)}
              className={`font-mono-tabular ${INPUT_CLASS}`}
            />
          </div>

          <div className="space-y-3 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3">
            <label className="flex items-center gap-2 text-[14px] font-medium text-[var(--color-ink)]">
              <input
                type="checkbox"
                checked={scheduleEnabled}
                onChange={(e) => setScheduleEnabled(e.target.checked)}
              />
              <span>Enable recurring schedule</span>
            </label>

            {scheduleEnabled ? (
              <div className="phier-view-enter space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="queue-start-time"
                      className="mb-1 block text-[12px] text-[var(--color-mute)]"
                    >
                      Start time
                    </label>
                    <input
                      id="queue-start-time"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className={`font-mono-tabular ${INPUT_CLASS}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="queue-stop-time"
                      className="mb-1 block text-[12px] text-[var(--color-mute)]"
                    >
                      Stop time
                    </label>
                    <input
                      id="queue-stop-time"
                      type="time"
                      value={stopTime}
                      onChange={(e) => setStopTime(e.target.value)}
                      className={`font-mono-tabular ${INPUT_CLASS}`}
                    />
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[12px] text-[var(--color-mute)]">
                    Active days (leave all unchecked for daily)
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAYS.map(({ label, bit }) => {
                      const active = (daysMask & bit) !== 0;
                      return (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDay(bit)}
                          className={`h-7 rounded-[var(--radius-sm)] border px-2 text-[12px] font-medium transition-colors ${
                            active
                              ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-on-primary)]"
                              : "border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="text-[12px] text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-between pt-2">
            {queue && !queue.isDefault ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleDelete()}
                className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-error)] transition-colors hover:bg-[var(--color-inset)]"
              >
                <Trash2 size={16} strokeWidth={1.5} />
                <span>Delete queue</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-inset)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-8 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {queue ? "Save queue" : "Create queue"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
