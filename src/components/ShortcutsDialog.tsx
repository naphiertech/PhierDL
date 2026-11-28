import { useRef } from "react";
import { X } from "lucide-react";

import { useModalFocusTrap } from "../hooks/useModalFocusTrap";

interface ShortcutsDialogProps {
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["Ctrl", "N"], label: "New download" },
  { keys: ["Ctrl", "F"], label: "Focus search" },
  { keys: ["Ctrl", "B"], label: "Toggle sidebar" },
  { keys: ["Ctrl", "V"], label: "Paste URL to download" },
  { keys: ["↑", "↓"], label: "Select previous / next download" },
  { keys: ["Shift", "Click"], label: "Select range of downloads" },
  { keys: ["Space"], label: "Pause or resume selected download" },
  { keys: ["Delete"], label: "Remove selected or checked downloads" },
  { keys: ["Esc"], label: "Close dialog, clear selection, or close inspector" },
  { keys: ["?"], label: "Show keyboard shortcuts" },
];

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocusTrap(dialogRef);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-dialog-title"
      className="phier-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[1px]"
    >
      <div className="phier-modal-enter w-full max-w-md overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-floating)]">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-hairline)] px-6 py-4">
          <h2
            id="shortcuts-dialog-title"
            className="truncate text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]"
          >
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="phier-press flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-body)] hover:bg-[var(--color-inset)]"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <ul className="divide-y divide-[var(--color-hairline)] px-6 py-2">
          {SHORTCUTS.map(({ keys, label }) => (
            <li
              key={label}
              className="flex items-center justify-between gap-4 py-2.5 text-[13px]"
            >
              <span className="text-[var(--color-body)]">{label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {keys.map((k) => (
                  <kbd
                    key={k}
                    className="font-mono-tabular inline-flex h-6 min-w-6 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-1.5 text-[11px] font-medium text-[var(--color-ink)]"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
