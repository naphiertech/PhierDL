import { AlertCircle, Check, Info, X } from "lucide-react";

export type ToastTone = "success" | "info" | "error";

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100vw-2rem)] max-w-xs flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="phier-toast-enter pointer-events-auto flex items-center justify-between gap-2.5 rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3 py-2 text-[13px] text-[var(--color-ink)] shadow-[var(--shadow-floating)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            {toast.tone === "success" ? (
              <Check
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-ink)]"
              />
            ) : toast.tone === "error" ? (
              <AlertCircle
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-error)]"
              />
            ) : (
              <Info
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-mute)]"
              />
            )}
            <span className="truncate font-medium">{toast.message}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => onDismiss(toast.id)}
            className="phier-press flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-[var(--color-mute)] hover:bg-[var(--color-inset)] hover:text-[var(--color-ink)]"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      ))}
    </div>
  );
}
