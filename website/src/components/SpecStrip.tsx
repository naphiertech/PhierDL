const SPECS = [
  { label: "ENGINE", value: "Rust + Tokio Async" },
  { label: "SHELL", value: "Tauri v2 Native" },
  { label: "COMPANION", value: "Manifest V3 Sniffer" },
  { label: "STORAGE", value: "Local SQLite" },
  { label: "TELEMETRY", value: "Zero Tracking" },
] as const;

export function SpecStrip() {
  return (
    <section
      aria-label="Technical architecture highlights"
      className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)]"
    >
      <div className="mx-auto grid max-w-[1200px] grid-cols-2 divide-y divide-[var(--color-hairline)] px-4 sm:grid-cols-3 sm:divide-y-0 sm:px-6 lg:grid-cols-5">
        {SPECS.map((spec, idx) => (
          <div
            key={spec.label}
            className={`py-5 sm:px-4 ${
              idx > 0 ? "lg:border-l lg:border-[var(--color-hairline)]" : "lg:pl-0"
            }`}
          >
            <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
              {spec.label}
            </p>
            <p className="mt-1 text-[14px] font-medium tracking-[-0.2px] text-[var(--color-ink)]">
              {spec.value}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
