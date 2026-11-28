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
    feature: "Multi-segment HTTP",
    phierdl: "8 parallel byte ranges in Rust",
    browser: "Single connection",
    legacy: "Proprietary",
  },
  {
    feature: "Universal Stream Sniffer",
    phierdl: "HLS, DASH, MP4, subtitles",
    browser: "None",
    browserUnsupported: true,
    legacy: "Paid add-on",
  },
  {
    feature: "Demuxed HLS audio",
    phierdl: "Auto-upgraded master playlist",
    browser: "None",
    browserUnsupported: true,
    legacy: "Often silent",
  },
  {
    feature: "Price and privacy",
    phierdl: "100% Free, open source, local",
    browser: "Free, vendor profile",
    legacy: "$25+ license nags",
  },
];

export function ComparisonSection() {
  return (
    <section
      id="compare"
      className="bg-[var(--color-canvas)] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="max-w-[560px]">
          <h2 className="text-[36px] font-semibold leading-[1.08] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[48px]">
            Free and open source.
          </h2>
          <p className="mt-4 text-[17px] leading-[1.55] text-[var(--color-body)]">
            Every capability ships in the standalone binary with zero paywalls
            or telemetry.
          </p>
        </div>

        <div className="mt-12 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-[15px]">
            <thead>
              <tr className="border-b border-[var(--color-hairline)] text-[13px] text-[var(--color-mute)]">
                <th scope="col" className="pb-4 pr-6 font-medium">
                  Capability
                </th>
                <th
                  scope="col"
                  className="px-6 pb-4 font-semibold text-[var(--color-ink)]"
                >
                  PhierDL
                </th>
                <th scope="col" className="px-6 pb-4 font-medium">
                  Browser Default
                </th>
                <th scope="col" className="pb-4 pl-6 font-medium">
                  Legacy Paid Managers
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-hairline)]">
              {ROWS.map((row) => (
                <tr key={row.feature}>
                  <th
                    scope="row"
                    className="py-5 pr-6 font-medium text-[var(--color-ink)]"
                  >
                    {row.feature}
                  </th>
                  <td className="px-6 py-5 font-medium text-[var(--color-ink)]">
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
                  <td className="px-6 py-5 text-[var(--color-body)]">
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
                  <td className="py-5 pl-6 text-[var(--color-body)]">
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
