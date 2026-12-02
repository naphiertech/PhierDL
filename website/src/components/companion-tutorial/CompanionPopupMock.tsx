import {
  ArrowDownToLine,
  ChevronDown,
  Eye,
  RefreshCw,
} from "lucide-react";

export interface DetectedStreamItem {
  id: string;
  badge: "HLS" | "MP4" | "SUB";
  title: string;
  meta: string;
}

interface CompanionPopupMockProps {
  connected: boolean;
  versionLabel?: string;
  calloutText?: string;
  detectedStreams?: readonly DetectedStreamItem[];
  highlightedStreamId?: string;
  sentStreamId?: string;
  interceptEnabled?: boolean;
  drawerOpen?: boolean;
  tokenFilled?: boolean;
  saved?: boolean;
  visible?: boolean;
}

export function CompanionPopupMock({
  connected,
  versionLabel = "v1.1",
  calloutText,
  detectedStreams,
  highlightedStreamId,
  sentStreamId,
  interceptEnabled = true,
  drawerOpen = false,
  tokenFilled = false,
  saved = false,
  visible = true,
}: CompanionPopupMockProps) {
  return (
    <div
      className={`w-[258px] overflow-hidden rounded-[12px] border border-black/[0.10] bg-[#fafafa] text-[#171717] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.28),0_4px_12px_-4px_rgba(0,0,0,0.08)] transition-all duration-300 ease-[var(--ease-out-smooth)] sm:w-[276px] ${
        visible
          ? "translate-y-0 scale-100 opacity-100"
          : "-translate-y-2 scale-[0.97] opacity-0"
      }`}
    >
      <div className="flex flex-col gap-2 p-2.5">
        {/* Authentic popup.html header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-[#171717] text-white"
            >
              <ArrowDownToLine size={12} strokeWidth={1.85} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11.5px] font-semibold leading-tight tracking-[-0.01em] text-[#171717]">
                PhierDL
              </p>
              <p className="truncate text-[9.5px] leading-tight text-[#666666]">
                Browser Companion
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span className="font-mono-tabular inline-flex h-[20px] items-center gap-1 rounded-[5px] border border-[#ebebeb] bg-white px-1.5 text-[9.5px] text-[#171717]">
              <span
                className={`h-[6px] w-[6px] rounded-full transition-colors duration-200 ${
                  connected ? "bg-[#16a34a]" : "bg-[#dc2626]"
                }`}
              />
              <span>{connected ? `Connected · ${versionLabel}` : "Unpaired"}</span>
            </span>
            <span
              aria-hidden="true"
              className="flex h-[20px] w-[20px] items-center justify-center rounded-[5px] border border-[#ebebeb] bg-white text-[#666666]"
            >
              <RefreshCw size={10} strokeWidth={1.75} />
            </span>
          </div>
        </div>

        {/* Unpaired warning callout (mirrors .callout in popup.css) */}
        {calloutText ? (
          <div className="rounded-[7px] border border-[#f5dfb2] bg-[#fff8eb] px-2 py-1.5 text-[10px] leading-[1.35] text-[#8a5300]">
            {calloutText}
          </div>
        ) : null}

        {/* Detected media card (mirrors #detected-section in popup.html) */}
        {detectedStreams && detectedStreams.length > 0 ? (
          <div className="flex flex-col gap-1.5 rounded-[9px] border border-[#ebebeb] bg-white p-2">
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.04em] text-[#666666]">
                Detected media
              </span>
              <span className="font-mono-tabular text-[9.5px] text-[#666666]">
                {detectedStreams.length}
              </span>
            </div>

            <div className="flex flex-col gap-1">
              {detectedStreams.map((stream) => {
                const isSent = sentStreamId === stream.id;
                const isHighlighted = highlightedStreamId === stream.id;
                return (
                  <div
                    key={stream.id}
                    className={`flex items-center justify-between gap-1.5 rounded-[6px] border px-1.5 py-1 transition-colors duration-200 ${
                      isHighlighted || isSent
                        ? "border-[#171717]/30 bg-[#f4f4f5]"
                        : "border-[#ebebeb] bg-[#fafafa]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="font-mono-tabular shrink-0 rounded-[3px] border border-[#ebebeb] bg-white px-1 py-[1px] text-[8.5px] font-semibold text-[#171717]">
                          {stream.badge}
                        </span>
                        <span className="truncate text-[10.5px] font-medium text-[#171717]">
                          {stream.title}
                        </span>
                      </div>
                      <p className="font-mono-tabular truncate pl-0.5 text-[9px] text-[#666666]">
                        {stream.meta}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-[5px] border px-2 py-[3px] text-[9.5px] font-medium transition-colors duration-200 ${
                        isSent
                          ? "border-[#171717] bg-[#171717] text-white"
                          : isHighlighted
                            ? "border-[#171717]/40 bg-white text-[#171717]"
                            : "border-[#ebebeb] bg-white text-[#171717]"
                      }`}
                    >
                      {isSent ? "Sent ✓" : "Download"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Intercept switch card (compact version of popup.html main card) */}
        {!drawerOpen ? (
          <div className="flex items-center justify-between gap-2 rounded-[9px] border border-[#ebebeb] bg-white px-2.5 py-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-medium text-[#171717]">
                Intercept downloads
              </p>
              <p className="text-[9px] text-[#666666]">
                Catches files before Save-As
              </p>
            </div>
            <span
              className={`relative inline-flex h-[16px] w-[28px] shrink-0 items-center rounded-full transition-colors ${
                interceptEnabled ? "bg-[#171717]" : "bg-[#f2f2f2]"
              }`}
            >
              <span
                className={`h-[12px] w-[12px] rounded-full transition-transform ${
                  interceptEnabled
                    ? "translate-x-[14px] bg-white"
                    : "translate-x-[2px] bg-[#666666]"
                }`}
              />
            </span>
          </div>
        ) : null}

        {/* Connection & Filters drawer (mirrors #settings-drawer in popup.html) */}
        <div className="overflow-hidden rounded-[9px] border border-[#ebebeb] bg-white">
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium text-[#4d4d4d]">
            <span>Connection &amp; Filters</span>
            <ChevronDown
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
              className={`transition-transform duration-200 ${
                drawerOpen ? "rotate-180" : ""
              }`}
            />
          </div>

          {drawerOpen ? (
            <div className="space-y-2 border-t border-[#ebebeb] px-2.5 py-2">
              <div>
                <p className="mb-1 text-[9.5px] font-medium text-[#4d4d4d]">
                  Pairing token
                </p>
                <div className="flex items-center gap-1">
                  <div
                    className={`font-mono-tabular flex h-[26px] flex-1 items-center truncate rounded-[5px] border px-2 text-[10.5px] transition-colors ${
                      tokenFilled
                        ? "border-[#171717]/40 bg-[#fafafa] text-[#171717]"
                        : "border-[#ebebeb] bg-[#fafafa] text-[#a1a1a1]"
                    }`}
                  >
                    {tokenFilled
                      ? "••••••••••••••••••••••••"
                      : "Copy from PhierDL Settings"}
                  </div>
                  <span
                    aria-hidden="true"
                    className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[5px] border border-[#ebebeb] bg-[#fafafa] text-[#666666]"
                  >
                    <Eye size={11} strokeWidth={1.75} />
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <p className="mb-1 text-[9.5px] font-medium text-[#4d4d4d]">
                    Loopback port
                  </p>
                  <div className="font-mono-tabular flex h-[24px] items-center rounded-[5px] border border-[#ebebeb] bg-[#fafafa] px-2 text-[10px] text-[#171717]">
                    47832
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-[9.5px] font-medium text-[#4d4d4d]">
                    Min size (KB)
                  </p>
                  <div className="font-mono-tabular flex h-[24px] items-center rounded-[5px] border border-[#ebebeb] bg-[#fafafa] px-2 text-[10px] text-[#171717]">
                    1024
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <span className="font-mono-tabular text-[9.5px] text-[#666666]">
                  {saved ? "Saved · 127.0.0.1:47832" : "127.0.0.1:47832"}
                </span>
                <span
                  className={`rounded-[5px] px-2.5 py-1 text-[10px] font-medium transition-all duration-200 ${
                    saved
                      ? "bg-[#171717] text-white"
                      : "bg-[#171717] text-white opacity-90"
                  }`}
                >
                  {saved ? "Saved ✓" : "Save settings"}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
