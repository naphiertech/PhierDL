import { formatSizeMb, type DemoTransfer, type PreviewSurfaceTokens } from "./state";

interface PreviewInspectorProps {
  transfer: DemoTransfer;
  surface: PreviewSurfaceTokens;
}

export function PreviewInspector({ transfer, surface }: PreviewInspectorProps) {
  return (
    <aside
      aria-label="Transfer inspector"
      className={`hidden flex-col border-l ${surface.border} ${surface.elevated} p-3.5 lg:flex`}
    >
      <p
        className={`font-mono-tabular text-[11px] font-medium uppercase ${surface.mute}`}
      >
        Inspector
      </p>
      <h3 className="mt-1.5 break-words text-[14px] font-semibold leading-snug">
        {transfer.filename}
      </h3>

      <dl className="mt-4 space-y-2.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <dt className={surface.body}>Status</dt>
          <dd className="font-mono-tabular capitalize">{transfer.status}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className={surface.body}>Progress</dt>
          <dd className="font-mono-tabular">
            {transfer.percent}%
            {transfer.fragmentIndex && transfer.fragmentCount
              ? ` · seg ${transfer.fragmentIndex}/${transfer.fragmentCount}`
              : ""}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className={surface.body}>Size</dt>
          <dd className="font-mono-tabular">
            {transfer.totalIsEstimate ? "~" : ""}
            {formatSizeMb(transfer.totalMb)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className={surface.body}>Queue</dt>
          <dd>{transfer.queueName}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className={surface.body}>Folder</dt>
          <dd className="font-mono-tabular truncate text-[12px]">
            {transfer.savePath}
          </dd>
        </div>
      </dl>

      <div
        className={`mt-4 rounded-[6px] border ${surface.border} ${surface.canvas} p-2.5 text-[12px] leading-relaxed ${surface.body}`}
      >
        {transfer.detailNote}
      </div>
    </aside>
  );
}
