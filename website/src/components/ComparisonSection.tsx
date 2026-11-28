import { Check, Minus } from "lucide-react";

interface ComparisonRow {
  feature: string;
  phierdl: string;
  browser: string;
  browserUnsupported?: boolean;
  legacy: string;
}

const ROWS: ComparisonRow[] = [
  {
    feature: "Multi-segment parallel HTTP",
    phierdl: "Yes · Native Rust engine",
    browser: "Single connection",
    legacy: "Yes (proprietary)",
  },
  {
    feature: "Universal HLS & DASH Stream Sniffer",
    phierdl: "Yes · MV3 + Referer/Origin",
    browser: "No",
    browserUnsupported: true,
    legacy: "Paid add-on / brittle",
  },
  {
    feature: "Demuxed HLS audio auto-upgrade",
    phierdl: "Yes · 3-layer master safeguard",
    browser: "No",
    browserUnsupported: true,
    legacy: "Often silent or manual",
  },
  {
    feature: "Design & keyboard ergonomics",
    phierdl: "Geist monochrome · Light/Dark",
    browser: "Basic list",
    legacy: "Dated 2000s toolbar UI",
  },
  {
    feature: "Privacy & network model",
    phierdl: "100% local · Zero telemetry",
    browser: "Browser vendor profile",
    legacy: "License pings / closed binary",
  },
  {
    feature: "Price & license",
    phierdl: "100% Free & Open Source",
    browser: "Free",
    legacy: "$25+ license / nag screens",
  },
];

export function ComparisonSection() {
  return (
    <section
      id="compare"
      className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[640px]">
          <p className="font-mono-tabular text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]">
            Free &amp; Open Source
          </p>
          <h2 className="mt-3 text-[32px] font-semibold leading-[1.15] tracking-[-1.28px] text-[var(--color-ink)] sm:text-[40px]">
            No subscription tiers. No license nags.
          </h2>
          <p className="mt-3 text-[16px] leading-[1.55] text-[var(--color-body)]">
            Every feature ships in the open-source binary. See how PhierDL
            compares against built-in browser downloaders and legacy paid
            managers.
          </p>
        </div>

        <div className="mt-10 overflow-x-auto rounded-[12px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)]">
          <table className="w-full min-w-[680px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-[var(--color-hairline)] bg-[var(--color-canvas)]">
                <th
                  scope="col"
                  className="font-mono-tabular px-5 py-3.5 text-[12px] font-medium uppercase leading-4 text-[var(--color-mute)]"
                >
                  Capability
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-[14px] font-semibold text-[var(--color-ink)]"
                >
                  PhierDL
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-[14px] font-medium text-[var(--color-body)]"
                >
                  Browser Default
                </th>
                <th
                  scope="col"
                  className="px-5 py-3.5 text-[14px] font-medium text-[var(--color-body)]"
                >
                  Legacy Paid Managers
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-hairline)]">
              {ROWS.map((row) => (
                <tr key={row.feature}>
                  <th
                    scope="row"
                    className="px-5 py-4 font-medium text-[var(--color-ink)]"
                  >
                    {row.feature}
                  </th>
                  <td className="px-5 py-4 font-medium text-[var(--color-ink)]">
                    <span className="inline-flex items-center gap-2">
                      <Check
                        size={15}
                        strokeWidth={2}
                        aria-hidden="true"
                        className="shrink-0 text-[var(--color-link)]"
                      />
                      <span>{row.phierdl}</span>
                    </span>
                  </td>
                  <td className="px-5 py-4 text-[var(--color-body)]">
                    <span className="inline-flex items-center gap-1.5">
                      {row.browserUnsupported ? (
                        <Minus
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="text-[var(--color-mute)]"
                        />
                      ) : null}
                      <span>{row.browser}</span>
                    </span>
                  </td>
                  <td className="px-5 py-4 text-[var(--color-body)]">
                    {row.legacy}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
