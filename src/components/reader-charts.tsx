import type { ReactNode } from "react";
import { formatManilaDate } from "@/lib/presentation";

/**
 * Small, dependency-free reader visuals. Every value must come from a query
 * result already rendered on the page: nothing here invents a series, a
 * baseline, or a trend.
 */

export function MeterBar({
  share,
  className = "",
}: {
  share: number;
  className?: string;
}) {
  const width = Number.isFinite(share) ? Math.min(100, Math.max(0, share)) : 0;
  return (
    <span className={`meter-bar ${className}`.trim()} aria-hidden="true">
      <i style={{ width: `${width}%` }} />
    </span>
  );
}

export type DistributionRow = {
  key: string;
  label: ReactNode;
  value: number;
  shareLabel: string;
  detail?: ReactNode;
};

export function DistributionChart({
  caption,
  rows,
  emptyLabel = "No records to chart.",
  maxValue,
}: {
  caption?: ReactNode;
  rows: DistributionRow[];
  emptyLabel?: ReactNode;
  maxValue?: number;
}) {
  if (rows.length === 0) {
    return <p className="method-note">{emptyLabel}</p>;
  }
  const max = Math.max(
    1,
    maxValue ?? Math.max(...rows.map((row) => row.value)),
  );
  return (
    <figure className="distribution-chart">
      {caption ? <figcaption>{caption}</figcaption> : null}
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <div className="distribution-row">
              <span className="distribution-label">{row.label}</span>
              <strong className="distribution-value">{row.value}</strong>
            </div>
            <MeterBar share={(row.value / max) * 100} />
            <span className="distribution-share">{row.shareLabel}</span>
            {row.detail ? (
              <span className="distribution-detail">{row.detail}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </figure>
  );
}

const segmentColors = [
  "var(--primary)",
  "var(--accent)",
  "var(--info)",
  "var(--warning)",
  "var(--success)",
  "var(--danger)",
];

export function StackedShareBar({
  caption,
  total,
  segments,
  emptyLabel = "No records to chart.",
}: {
  caption?: ReactNode;
  total: number;
  segments: { key: string; label: string; value: number }[];
  emptyLabel?: ReactNode;
}) {
  if (total <= 0 || segments.length === 0) {
    return <p className="method-note">{emptyLabel}</p>;
  }
  return (
    <figure className="stacked-share">
      {caption ? <figcaption>{caption}</figcaption> : null}
      <span className="stacked-share-track" aria-hidden="true">
        {segments.map((segment, index) => (
          <span
            className="stacked-share-segment"
            key={segment.key}
            style={{
              width: `${(segment.value / total) * 100}%`,
              background: segmentColors[index % segmentColors.length],
            }}
          />
        ))}
      </span>
      <ul className="stacked-share-legend">
        {segments.map((segment, index) => (
          <li key={segment.key}>
            <span
              className="stacked-share-swatch"
              aria-hidden="true"
              style={{
                background: segmentColors[index % segmentColors.length],
              }}
            />
            <span>{segment.label}</span>
            <strong>{segment.value}</strong>
            <span>{Math.round((segment.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function Sparkline({
  values,
  label,
  width = 96,
  height = 24,
}: {
  values: number[];
  label: string;
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - 2 - ((value - min) / range) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function observedSpanMs(
  earliest: Date | string | null,
  latest: Date | string | null,
): number {
  if (!earliest || !latest) return 0;
  const start = new Date(earliest).getTime();
  const end = new Date(latest).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return end - start;
}

export function ObservedActivitySpan({
  earliest,
  latest,
  itemCount,
  maxSpanMs,
}: {
  earliest: Date | string | null;
  latest: Date | string | null;
  itemCount?: number;
  maxSpanMs?: number;
}) {
  const span = observedSpanMs(earliest, latest);
  if (!earliest || !latest) {
    return (
      <p className="activity-span-note">
        Observed activity span: not available in this record.
      </p>
    );
  }
  const start = new Date(earliest).getTime();
  const end = new Date(latest).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return (
      <p className="activity-span-note">
        Observed activity span: dates unavailable.
      </p>
    );
  }
  if (span === 0) {
    return (
      <p className="activity-span-note">
        One observed time ({formatManilaDate(earliest, "date")}) · no span to
        compare.
      </p>
    );
  }
  const width =
    maxSpanMs && maxSpanMs > 0 ? Math.max(8, (span / maxSpanMs) * 100) : 100;
  const hours = Math.round(span / 3_600_000);
  const duration =
    hours < 48
      ? `${hours} hour${hours === 1 ? "" : "s"}`
      : `${Math.round(span / 86_400_000)} days`;
  return (
    <div className="activity-span">
      <span className="activity-span-track" aria-hidden="true">
        <i style={{ width: `${Math.min(100, width)}%` }} />
      </span>
      <p className="activity-span-note">
        Observed {duration} · {formatManilaDate(earliest, "date")} –{" "}
        {formatManilaDate(latest, "date")}
        {itemCount === undefined
          ? ""
          : ` · ${itemCount} article${itemCount === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}

export function ObservedPosition({
  position,
  label,
}: {
  position: number | null;
  label: string;
}) {
  if (position === null) {
    return (
      <p className="activity-span-note">
        No comparable time span in this coverage file.
      </p>
    );
  }
  return (
    <div className="observed-position">
      <span className="observed-position-track" aria-hidden="true">
        <i style={{ left: `${Math.min(100, Math.max(0, position))}%` }} />
      </span>
      <span className="activity-span-note">{label}</span>
    </div>
  );
}

export function NoTimeSeries({
  children = "No time series available for this record.",
}: {
  children?: ReactNode;
}) {
  return <p className="chart-empty">{children}</p>;
}
