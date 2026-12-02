import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Film,
  Layers,
  ListOrdered,
  Pause,
  Plus,
  RefreshCw,
  Settings,
} from "lucide-react";

type DesktopViewMode = "settings-bridge" | "downloads-handoff";

interface DesktopAppFrameProps {
  mode: DesktopViewMode;
  tokenCopied?: boolean;
  handoffActive?: boolean;
}

export function DesktopAppFrame({
  mode,
  tokenCopied = false,
  handoffActive = false,
}: DesktopAppFrameProps) {
  const isSettings = mode === "settings-bridge";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#fafafa] text-[#171717]">
      {/* Windows / Tauri minimal window chrome */}
      <div className="flex h-[30px] shrink-0 items-center justify-between border-b border-[#ebebeb] bg-white px-3">
        <div className="flex items-center gap-1.5">
          <span className="flex h-4 w-4 items-center justify-center rounded-[4px] bg-[#171717] text-white">
            <ArrowDownToLine size={10} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold tracking-[-0.02em] text-[#171717]">
            PhierDL
          </span>
          <span className="font-mono-tabular text-[10px] text-[#a1a1a1]">
            v1.1.0
          </span>
        </div>
        <div className="flex items-center gap-2 text-[#a1a1a1]" aria-hidden="true">
          <span className="h-[1px] w-2 bg-current" />
          <span className="h-2 w-2 rounded-[1px] border border-current" />
          <span className="text-[10px] leading-none">×</span>
        </div>
      </div>

      {/* Main split: real Sidebar + Content Pane */}
      <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[148px_minmax(0,1fr)]">
        {/* Authentic Sidebar matching src/components/Sidebar.tsx */}
        <aside className="hidden flex-col border-r border-[#ebebeb] bg-[#fafafa] sm:flex">
          <div className="flex-1 space-y-3 p-2.5">
            <div>
              <p className="font-mono-tabular mb-1 px-1.5 text-[9.5px] font-medium uppercase text-[#666666]">
                Transfers
              </p>
              <div className="space-y-0.5 text-[11px]">
                {[
                  {
                    label: "All",
                    Icon: Layers,
                    count: handoffActive ? 4 : 3,
                    active: !isSettings,
                  },
                  {
                    label: "Active",
                    Icon: ArrowDownToLine,
                    count: handoffActive ? 2 : 1,
                    active: false,
                  },
                  { label: "Queued", Icon: Clock, count: 1, active: false },
                  {
                    label: "Completed",
                    Icon: CheckCircle2,
                    count: 1,
                    active: false,
                  },
                ].map(({ label, Icon, count, active }) => (
                  <div
                    key={label}
                    className={`flex h-6 items-center justify-between rounded-[5px] border px-1.5 ${
                      active
                        ? "border-[#ebebeb] border-l-2 border-l-[#171717] bg-white font-medium text-[#171717]"
                        : "border-transparent text-[#4d4d4d]"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon
                        size={11}
                        strokeWidth={1.6}
                        aria-hidden="true"
                        className={active ? "text-[#171717]" : "text-[#666666]"}
                      />
                      <span>{label}</span>
                    </span>
                    <span className="font-mono-tabular text-[10px] text-[#666666]">
                      {count}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <p className="font-mono-tabular mb-1 px-1.5 text-[9.5px] font-medium uppercase text-[#666666]">
                Queues
              </p>
              <div className="flex h-6 items-center justify-between rounded-[5px] px-1.5 text-[11px] text-[#4d4d4d]">
                <span className="flex items-center gap-1.5">
                  <ListOrdered
                    size={11}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="text-[#666666]"
                  />
                  <span>Default</span>
                </span>
                <span className="font-mono-tabular text-[10px] text-[#666666]">
                  {handoffActive ? 3 : 2}
                </span>
              </div>
            </div>

            <div>
              <p className="font-mono-tabular mb-1 px-1.5 text-[9.5px] font-medium uppercase text-[#666666]">
                System
              </p>
              <div
                className={`flex h-6 items-center gap-1.5 rounded-[5px] border px-1.5 text-[11px] ${
                  isSettings
                    ? "border-[#ebebeb] border-l-2 border-l-[#171717] bg-white font-medium text-[#171717]"
                    : "border-transparent text-[#4d4d4d]"
                }`}
              >
                <Settings
                  size={11}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className={isSettings ? "text-[#171717]" : "text-[#666666]"}
                />
                <span>Settings</span>
              </div>
            </div>
          </div>

          {/* Sidebar speed telemetry footer */}
          <div className="border-t border-[#ebebeb] px-3 py-2">
            <div className="flex items-baseline justify-between text-[10px]">
              <span className="text-[#666666]">Speed</span>
              <span className="font-mono-tabular font-medium text-[#171717]">
                {handoffActive ? "28.4 MB/s" : "0.0 MB/s"}
              </span>
            </div>
          </div>
        </aside>

        {/* Right content pane */}
        {isSettings ? (
          <div className="flex min-w-0 flex-col bg-[#fafafa] p-3.5 sm:p-4">
            <div className="mb-3 flex items-center justify-between border-b border-[#ebebeb] pb-2">
              <div>
                <h4 className="text-[13px] font-semibold tracking-[-0.02em] text-[#171717]">
                  Settings
                </h4>
                <p className="text-[10.5px] text-[#666666]">
                  Desktop, browser bridge &amp; media tools
                </p>
              </div>
              <span className="font-mono-tabular rounded-[5px] border border-[#ebebeb] bg-white px-2 py-0.5 text-[10px] text-[#666666]">
                127.0.0.1:47832
              </span>
            </div>

            {/* Authentic SettingsView.tsx Browser integration card */}
            <div className="rounded-[10px] border border-[#ebebeb] bg-white p-3.5 shadow-[var(--shadow-whisper)]">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-mono-tabular text-[10px] font-medium uppercase text-[#666666]">
                  Browser integration
                </p>
                {tokenCopied ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#16a34a]">
                    <Check size={11} strokeWidth={2} aria-hidden="true" />
                    <span>Pairing token copied</span>
                  </span>
                ) : null}
              </div>

              <p className="text-[11px] leading-[1.45] text-[#666666]">
                Local HTTP bridge bound strictly to{" "}
                <span className="font-mono-tabular text-[#171717]">
                  127.0.0.1:47832
                </span>{" "}
                for the PhierDL Manifest V3 companion extension.
              </p>

              <div className="mt-3 flex items-center gap-2 text-[11px] text-[#171717]">
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border border-[#d4d4d4] bg-[#fafafa]" />
                <span>Auto-start browser downloads silently</span>
              </div>

              <div className="mt-3 flex items-end gap-2">
                <div className="w-[100px]">
                  <p className="mb-1 text-[10.5px] font-medium text-[#171717]">
                    Loopback port
                  </p>
                  <div className="font-mono-tabular flex h-7 items-center rounded-[6px] border border-[#ebebeb] bg-white px-2 text-[11px] text-[#171717]">
                    47832
                  </div>
                </div>
                <span className="inline-flex h-7 items-center rounded-[6px] border border-[#ebebeb] bg-white px-2.5 text-[11px] font-medium text-[#171717]">
                  Save port
                </span>
              </div>

              <div className="mt-3">
                <p className="mb-1 text-[10.5px] font-medium text-[#171717]">
                  Pairing token
                </p>
                <div className="flex items-center gap-1.5">
                  <div className="font-mono-tabular flex h-7 min-w-0 flex-1 items-center truncate rounded-[6px] border border-[#ebebeb] bg-[#fafafa] px-2 text-[11px] text-[#4d4d4d]">
                    phdl_9f4a8c2e71b3d04f9a6e82c1
                  </div>
                  <span
                    className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] border px-2.5 text-[11px] font-medium transition-colors duration-200 ${
                      tokenCopied
                        ? "border-[#171717] bg-[#171717] text-white"
                        : "border-[#ebebeb] bg-white text-[#171717]"
                    }`}
                  >
                    {tokenCopied ? (
                      <Check size={11} strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Copy size={11} strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{tokenCopied ? "Copied" : "Copy token"}</span>
                  </span>
                  <span className="hidden h-7 shrink-0 items-center gap-1 rounded-[6px] border border-[#ebebeb] bg-white px-2 text-[11px] font-medium text-[#171717] sm:inline-flex">
                    <RefreshCw size={10} strokeWidth={1.75} aria-hidden="true" />
                    <span>Regenerate</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col bg-white">
            {/* Desktop app toolbar */}
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#ebebeb] px-3.5">
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-semibold text-[#171717]">
                  All downloads
                </span>
                <span className="font-mono-tabular rounded-[4px] border border-[#ebebeb] bg-[#fafafa] px-1.5 py-0.5 text-[9.5px] text-[#16a34a]">
                  Bridge · 127.0.0.1:47832
                </span>
              </div>
              <span className="inline-flex h-6 items-center gap-1 rounded-[6px] bg-[#171717] px-2 text-[10.5px] font-medium text-white">
                <Plus size={11} strokeWidth={2} aria-hidden="true" />
                <span>Add URL</span>
              </span>
            </div>

            {/* Download list rows matching real DownloadList.tsx */}
            <div className="flex-1 divide-y divide-[#ebebeb] p-2.5">
              {/* Newly handed-off HLS stream row */}
              <div className="rounded-[8px] border border-[#171717]/15 bg-[#fafafa] p-2.5 shadow-[var(--shadow-whisper)]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[#ebebeb] bg-white text-[#171717]">
                      <Film size={13} strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[11.5px] font-semibold text-[#171717]">
                          Episode 04 — Master Playlist (1080p).mp4
                        </span>
                        <span className="font-mono-tabular shrink-0 rounded-[4px] bg-[#171717] px-1.5 py-[1px] text-[8.5px] font-medium text-white">
                          HLS
                        </span>
                      </div>
                      <p className="font-mono-tabular mt-0.5 text-[10px] text-[#666666]">
                        19.8 MB / ~166.2 MB · seg 14/142 · 28.4 MB/s · 00:05 left
                      </p>
                    </div>
                  </div>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border border-[#ebebeb] bg-white text-[#171717]">
                    <Pause size={10} strokeWidth={1.8} aria-hidden="true" />
                  </span>
                </div>

                {/* Live progress bar */}
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#ebebeb]">
                  <div className="h-full w-[38%] rounded-full bg-[#171717] transition-all duration-700" />
                </div>
              </div>

              {/* Existing completed transfer rows for realistic context */}
              {[
                {
                  name: "blender-4.3.2-windows-x64.zip",
                  meta: "348.0 MB · Completed · SHA-256 verified",
                },
                {
                  name: "ubuntu-24.04.2-desktop-amd64.iso",
                  meta: "5.9 GB · Completed · Archives",
                },
              ].map((row) => (
                <div
                  key={row.name}
                  className="mt-1.5 flex items-center justify-between gap-2 px-2 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#4d4d4d]">
                      {row.name}
                    </p>
                    <p className="font-mono-tabular text-[9.5px] text-[#a1a1a1]">
                      {row.meta}
                    </p>
                  </div>
                  <CheckCircle2
                    size={12}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="shrink-0 text-[#666666]"
                  />
                </div>
              ))}
            </div>

            {/* In-app arrival toast matching ToastViewport */}
            <div className="px-3 pb-2.5">
              <div className="flex items-center justify-between rounded-[7px] bg-[#171717] px-2.5 py-1.5 text-[10.5px] text-white">
                <span className="flex items-center gap-1.5 font-medium">
                  <Check size={11} strokeWidth={2.2} aria-hidden="true" />
                  <span>Handed off from Browser Companion</span>
                </span>
                <span className="font-mono-tabular text-[9.5px] text-white/70">
                  Downloading
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
