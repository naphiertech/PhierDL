import type { ReactNode } from "react";

interface StackItem {
  id: string;
  name: string;
  role: string;
  icon: ReactNode;
}

function TechIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-[var(--color-ink)]"
    >
      {children}
    </svg>
  );
}

const ROW_ONE_RIGHT: StackItem[] = [
  {
    id: "rust",
    name: "Rust",
    role: "Edition 2024",
    icon: (
      <TechIcon>
        <circle cx="8" cy="8" r="4.5" />
        <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
      </TechIcon>
    ),
  },
  {
    id: "tokio",
    name: "Tokio",
    role: "Async runtime",
    icon: (
      <TechIcon>
        <path d="M9.5 1.8 4 9h4l-1.5 5.2L12 7H8l1.5-5.2Z" />
      </TechIcon>
    ),
  },
  {
    id: "tauri",
    name: "Tauri v2",
    role: "Native shell",
    icon: (
      <TechIcon>
        <circle cx="5.5" cy="10.5" r="2.75" />
        <circle cx="10.5" cy="5.5" r="2.75" />
      </TechIcon>
    ),
  },
  {
    id: "reqwest",
    name: "Reqwest",
    role: "rustls HTTP",
    icon: (
      <TechIcon>
        <path d="M2.5 8h11M9.5 4.5 13 8l-3.5 3.5" />
      </TechIcon>
    ),
  },
  {
    id: "axum",
    name: "Axum",
    role: "Loopback bridge",
    icon: (
      <TechIcon>
        <rect x="2.2" y="3.5" width="11.6" height="3.5" rx="1" />
        <rect x="2.2" y="9" width="11.6" height="3.5" rx="1" />
      </TechIcon>
    ),
  },
  {
    id: "librqbit",
    name: "librqbit",
    role: "BitTorrent · DHT",
    icon: (
      <TechIcon>
        <circle cx="8" cy="4" r="1.8" />
        <circle cx="3.8" cy="11.5" r="1.8" />
        <circle cx="12.2" cy="11.5" r="1.8" />
        <path d="M7 5.5 4.8 9.9M9 5.5l2.2 4.4M5.6 11.5h4.8" />
      </TechIcon>
    ),
  },
  {
    id: "rusqlite",
    name: "rusqlite",
    role: "Local SQLite",
    icon: (
      <TechIcon>
        <ellipse cx="8" cy="4" rx="5" ry="2" />
        <path d="M3 4v4c0 1.1 2.24 2 5 2s5-.9 5-2V4M3 8v4c0 1.1 2.24 2 5 2s5-.9 5-2V8" />
      </TechIcon>
    ),
  },
  {
    id: "sha2",
    name: "SHA-256",
    role: "Checksums",
    icon: (
      <TechIcon>
        <path d="M8 2 13 4v4c0 3-2.1 5.1-5 6-2.9-.9-5-3-5-6V4l5-2Z" />
        <path d="m6 8 1.5 1.5L10.5 6.5" />
      </TechIcon>
    ),
  },
];

const ROW_TWO_LEFT: StackItem[] = [
  {
    id: "typescript",
    name: "TypeScript",
    role: "Strict types",
    icon: (
      <TechIcon>
        <rect x="2" y="2" width="12" height="12" rx="2" />
        <path d="M5 6.5h4M7 6.5v5M10.2 10.8c.4.4 1.6.4 1.6-.6 0-.9-1.6-.8-1.6-1.7 0-.8 1.1-.9 1.6-.5" />
      </TechIcon>
    ),
  },
  {
    id: "react",
    name: "React 19",
    role: "Desktop UI",
    icon: (
      <TechIcon>
        <circle cx="8" cy="8" r="1.3" fill="currentColor" stroke="none" />
        <ellipse cx="8" cy="8" rx="6" ry="2.4" />
        <ellipse
          cx="8"
          cy="8"
          rx="6"
          ry="2.4"
          transform="rotate(60 8 8)"
        />
        <ellipse
          cx="8"
          cy="8"
          rx="6"
          ry="2.4"
          transform="rotate(120 8 8)"
        />
      </TechIcon>
    ),
  },
  {
    id: "tailwind",
    name: "Tailwind v4",
    role: "Geist tokens",
    icon: (
      <TechIcon>
        <path d="M2.5 6.5c1-2 2.5-2.5 4.2-1.2 1.2.9 2.3 1.2 3.3 0M6 10.7c1-2 2.5-2.5 4.2-1.2 1.2.9 2.3 1.2 3.3 0" />
      </TechIcon>
    ),
  },
  {
    id: "vite",
    name: "Vite",
    role: "Fast bundler",
    icon: (
      <TechIcon>
        <path d="M3 3.5 8 13.5 13 3.5 8 5.8 3 3.5Z" />
      </TechIcon>
    ),
  },
  {
    id: "mv3",
    name: "Manifest V3",
    role: "Stream sniffer",
    icon: (
      <TechIcon>
        <circle cx="8" cy="8" r="5.5" />
        <circle cx="8" cy="8" r="2.2" />
        <path d="M8 2.5h5M5.8 7.5 3.4 3.4M9.8 9.2 7.2 13.4" />
      </TechIcon>
    ),
  },
  {
    id: "ytdlp",
    name: "yt-dlp",
    role: "Media pipeline",
    icon: (
      <TechIcon>
        <rect x="2" y="3.5" width="12" height="9" rx="2" />
        <path d="m6.8 6.2 3.4 1.8-3.4 1.8V6.2Z" fill="currentColor" stroke="none" />
      </TechIcon>
    ),
  },
  {
    id: "ffmpeg",
    name: "FFmpeg",
    role: "HLS/DASH mux",
    icon: (
      <TechIcon>
        <path d="M3 4h4l-4 4h6l-6 4h4M13 4l-6 8M13 8l-3 4" />
      </TechIcon>
    ),
  },
  {
    id: "vitest",
    name: "Vitest",
    role: "Test runner",
    icon: (
      <TechIcon>
        <path d="m3.5 8.5 3 3 6-7" />
      </TechIcon>
    ),
  },
];

function MarqueeRow({
  items,
  direction,
}: {
  items: StackItem[];
  direction: "right" | "left";
}) {
  const animClass =
    direction === "right" ? "phier-marquee-right" : "phier-marquee-left";

  const renderGroup = (hidden: boolean) => (
    <ul
      aria-hidden={hidden || undefined}
      className={`flex shrink-0 items-center gap-3 pr-3 ${
        hidden ? "motion-reduce:hidden" : "motion-reduce:flex-wrap motion-reduce:justify-center"
      }`}
    >
      {items.map((item) => (
        <li
          key={hidden ? `${item.id}-dup` : item.id}
          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-black/[0.06] bg-[#fafafa] px-4 py-2 text-[13px] transition-colors hover:border-black/[0.14] hover:bg-white"
        >
          {item.icon}
          <span className="font-medium text-[var(--color-ink)]">
            {item.name}
          </span>
          <span className="text-[12px] text-[var(--color-mute)]">
            {item.role}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="phier-marquee-mask group relative overflow-hidden">
      <div
        className={`flex w-max group-hover:[animation-play-state:paused] motion-reduce:w-full motion-reduce:justify-center ${animClass}`}
      >
        {renderGroup(false)}
        {renderGroup(true)}
      </div>
    </div>
  );
}

export function StackMarquee() {
  return (
    <section
      aria-label="Technologies and packages powering PhierDL"
      className="border-y border-[var(--color-hairline)] bg-white py-10 sm:py-12"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <p className="mb-6 text-center text-[12px] font-medium text-[var(--color-mute)]">
          Powered by native Rust crates and modern web tooling
        </p>
        <div className="space-y-3">
          <MarqueeRow items={ROW_ONE_RIGHT} direction="right" />
          <MarqueeRow items={ROW_TWO_LEFT} direction="left" />
        </div>
      </div>
    </section>
  );
}
