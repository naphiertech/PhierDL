import { Plus } from "lucide-react";

import type { StatusFilter } from "./Sidebar";

interface ToolbarProps {
  activeFilter: StatusFilter;
  onOpenAddDialog: () => void;
}

const TITLES: Record<StatusFilter, string> = {
  all: "All downloads",
  active: "Active downloads",
  completed: "Completed downloads",
  failed: "Failed downloads",
};

export function Toolbar({ activeFilter, onOpenAddDialog }: ToolbarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6">
      <h1 className="text-[16px] font-semibold tracking-[-0.32px] text-[var(--color-ink)]">
        {TITLES[activeFilter]}
      </h1>

      <button
        type="button"
        onClick={onOpenAddDialog}
        className="inline-flex h-8 items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-3 text-[14px] font-medium text-[var(--color-on-primary)] transition-opacity hover:opacity-90"
      >
        <Plus size={16} strokeWidth={1.5} />
        <span>New download</span>
      </button>
    </header>
  );
}
