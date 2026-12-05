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
    phierdl: "8 lanes in Rust",
    browser: "Single stream",
    legacy: "Proprietary",
  },
  {
    feature: "BitTorrent & Magnets",
    phierdl: "Pure-Rust DHT, auto-stop",
    browser: "None",
    browserUnsupported: true,
    legacy: "Separate client",
  },
  {
    feature: "Stream Sniffer",
    phierdl: "HLS, DASH, MP4, subs",
    browser: "None",
    browserUnsupported: true,
    legacy: "Paid add-on",
  },
  {
    feature: "Demuxed HLS audio",
    phierdl: "Master auto-upgrade",
    browser: "None",
    browserUnsupported: true,
    legacy: "Often silent",
  },
  {
    feature: "Price & privacy",
    phierdl: "Free, OSS, local",
    browser: "Free, vendor profile",
    legacy: "$25+ license",
  },
];

export function ComparisonSection() {
  return (
    <section id="compare" className="bg-white py-20 sm:py-28">
      <div className="mx-auto max-w-[1000px] px-4 sm:px-6">
        <div className="text-center">
          <h2 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.04em] text-[var(--color-ink)] sm:text-[42px]">
            Free and open source.
          </h2>
          <p className="mt-2.5 text-[15px] text-[var(--color-body)]">
            Every feature ships in the standalone binary.
          </p>
        </div>

        <div className="mt-10 overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-[var(--color-hairline)] text-[13px] text-[var(--color-mute)]">
                <th scope="col" className="pb-3.5 pr-6 font-medium">
                  Capability
                </th>
                <th
                  scope="col"
                  className="px-6 pb-3.5 font-semibold text-[var(--color-ink)]"
                >
                  PhierDL
                </th>
                <th scope="col" className="px-6 pb-3.5 font-medium">
                  Browser
                </th>
                <th scope="col" className="pb-3.5 pl-6 font-medium">
                  Paid Managers
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-hairline)]">
              {ROWS.map((row) => (
                <tr key={row.feature}>
                  <th
                    scope="row"
                    className="py-4 pr-6 font-medium text-[var(--color-ink)]"
                  >
                    {row.feature}
                  </th>
                  <td className="px-6 py-4 font-medium text-[var(--color-ink)]">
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
                  <td className="px-6 py-4 text-[var(--color-body)]">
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
                  <td className="py-4 pl-6 text-[var(--color-body)]">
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
