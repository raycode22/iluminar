export function AnalyticalLayerHeader({
  layer,
  question,
  neededData,
  available,
  limitation,
}: {
  layer: string;
  question: string;
  neededData: string;
  available: string;
  limitation: string;
}) {
  const entries = [
    ["Question", question],
    ["Data it needs", neededData],
    ["Available now", available],
    ["Limitation", limitation],
  ] as const;
  return (
    <section
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
      aria-label={`${layer} analytical layer`}
    >
      <p className="eyebrow m-0">{layer}</p>
      <dl className="m-0 grid gap-3 sm:grid-cols-2">
        {entries.map(([label, value]) => (
          <div key={label} className="grid gap-0.5">
            <dt className="text-xs font-bold tracking-wide uppercase opacity-70">
              {label}
            </dt>
            <dd className="m-0 text-sm leading-relaxed">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
