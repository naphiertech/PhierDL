import type { ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Lock,
  Plus,
  Puzzle,
  RotateCw,
  X,
} from "lucide-react";

interface ChromeFrameProps {
  tabTitle: string;
  url: string;
  showPinnedExtension?: boolean;
  extensionBadgeCount?: number;
  extensionHighlighted?: boolean;
  isSecure?: boolean;
  popover?: ReactNode;
  children: ReactNode;
}

export function ChromeFrame({
  tabTitle,
  url,
  showPinnedExtension = false,
  extensionBadgeCount,
  extensionHighlighted = false,
  isSecure = false,
  popover,
  children,
}: ChromeFrameProps) {
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-white text-[var(--color-ink)]">
      {/* Chromium tab strip */}
      <div className="flex h-[30px] shrink-0 items-end justify-between bg-[#e9e9eb] px-2.5 pt-1.5">
        <div className="flex min-w-0 items-end gap-1.5">
          <div className="mr-1.5 flex items-center gap-1 pb-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-black/15" />
          </div>

          {/* Active browser tab */}
          <div className="flex h-[24px] max-w-[180px] items-center gap-1.5 rounded-t-[8px] bg-white px-2.5 text-[11px] font-medium text-[var(--color-ink)] shadow-[0_-1px_2px_rgba(0,0,0,0.04)]">
            {isSecure ? (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-[#171717]"
              />
            ) : (
              <Puzzle
                size={11}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--color-mute)]"
              />
            )}
            <span className="truncate">{tabTitle}</span>
            <X
              size={10}
              strokeWidth={1.75}
              aria-hidden="true"
              className="ml-1 shrink-0 text-[var(--color-faint)]"
            />
          </div>

          <span
            aria-hidden="true"
            className="mb-1 flex h-5 w-5 items-center justify-center rounded-full text-[var(--color-mute)]"
          >
            <Plus size={11} strokeWidth={1.75} />
          </span>
        </div>

        <span className="font-mono-tabular hidden pb-1 text-[10px] text-[var(--color-mute)] sm:inline">
          Chromium
        </span>
      </div>

      {/* Chromium navigation + omnibox + pinned extension toolbar */}
      <div className="flex h-[36px] shrink-0 items-center gap-2 border-b border-[var(--color-hairline)] bg-white px-2.5">
        <div
          className="flex items-center gap-1 text-[var(--color-mute)]"
          aria-hidden="true"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full">
            <ArrowLeft size={12} strokeWidth={1.75} />
          </span>
          <span className="flex h-6 w-6 items-center justify-center rounded-full opacity-45">
            <ArrowRight size={12} strokeWidth={1.75} />
          </span>
          <span className="flex h-6 w-6 items-center justify-center rounded-full">
            <RotateCw size={11} strokeWidth={1.75} />
          </span>
        </div>

        {/* Omnibox */}
        <div className="flex h-[24px] min-w-0 flex-1 items-center gap-1.5 rounded-full border border-[var(--color-hairline)] bg-[#f4f4f5] px-2.5 text-[11px] text-[var(--color-body)]">
          {isSecure ? (
            <Lock
              size={10}
              strokeWidth={1.8}
              aria-hidden="true"
              className="shrink-0 text-[var(--color-mute)]"
            />
          ) : null}
          <span className="font-mono-tabular truncate">{url}</span>
        </div>

        {/* Extension actions area */}
        <div className="flex shrink-0 items-center gap-1">
          {showPinnedExtension ? (
            <div
              className={`relative flex h-6 w-6 items-center justify-center rounded-[6px] border transition-all duration-200 ${
                extensionHighlighted
                  ? "border-[#171717] bg-[#171717]/10"
                  : "border-[var(--color-hairline)] bg-[#fafafa]"
              }`}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-[4px] bg-[#171717] text-white">
                <ArrowDownToLine size={10} strokeWidth={2} aria-hidden="true" />
              </span>
              {typeof extensionBadgeCount === "number" &&
              extensionBadgeCount > 0 ? (
                <span className="font-mono-tabular absolute -bottom-1 -right-1 flex h-[13px] min-w-[13px] items-center justify-center rounded-[4px] bg-[#171717] px-0.5 text-[8.5px] font-semibold leading-none text-white ring-1 ring-white">
                  {extensionBadgeCount}
                </span>
              ) : null}
            </div>
          ) : null}

          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--color-mute)]"
          >
            <Puzzle size={12} strokeWidth={1.75} />
          </span>
        </div>
      </div>

      {/* Browser viewport content + anchored extension popover */}
      <div className="relative flex-1 overflow-hidden">
        {children}
        {popover ? (
          <div className="absolute right-3 top-2 z-20">{popover}</div>
        ) : null}
      </div>
    </div>
  );
}
