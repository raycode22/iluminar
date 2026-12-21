import { AnalysisPanel } from "@/components/analysis-components";
import { formatManilaDate } from "@/lib/presentation";
import type { SourceCoverageReport } from "@/modules/source-operations/coverage-report";
import type { SourceLifecycleStage } from "@/modules/source-operations/lifecycle";

const lifecycleStages: Array<{
  stage: SourceLifecycleStage;
  label: string;
}> = [
  { stage: "not_checked", label: "Not checked" },
  { stage: "feed_discovered", label: "Feed discovered" },
  { stage: "verified", label: "Verified" },
  { stage: "authorized", label: "Authorized" },
  { stage: "active", label: "Active" },
  { stage: "monitored", label: "Monitored" },
];

function rateLabel(report: SourceCoverageReport): string {
  const { operationalRate, operationalSources, eligibleSources } =
    report.totals;
  if (operationalRate === null) return "Not available · no eligible sources";
  const percent = Math.round(operationalRate * 1000) / 10;
  return `${percent}% · ${operationalSources} of ${eligibleSources} eligible`;
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="opacity-70">{label}</dt>
      <dd className="m-0 font-semibold">{value}</dd>
    </div>
  );
}

export function ObservedSourceCoveragePanel({
  report,
}: {
  report: SourceCoverageReport | null;
}) {
  if (!report) {
    return (
      <AnalysisPanel
        id="observed-source-coverage"
        title="Observed source coverage"
        description="A 30-day observation of registered RSS/Atom sources."
      >
        <p className="registry-message registry-error" role="alert">
          The source coverage report is unavailable. The coverage query did not
          complete, so no counts, rates, lifecycle stages, or provider channel
          states are shown. Nothing is estimated or substituted.
        </p>
      </AnalysisPanel>
    );
  }

  const lifecycleCounts = new Map<SourceLifecycleStage, number>();
  for (const source of report.sources) {
    lifecycleCounts.set(
      source.lifecycleStage,
      (lifecycleCounts.get(source.lifecycleStage) ?? 0) + 1,
    );
  }
  const shownUnavailable = report.unavailable.slice(0, 10);

  return (
    <AnalysisPanel
      id="observed-source-coverage"
      title="Observed source coverage"
      description={`Registered RSS/Atom sources observed ${formatManilaDate(report.window.start, "date")} – ${formatManilaDate(report.window.end, "date")} (${report.window.days} days), generated ${formatManilaDate(report.generatedAt)} · ${report.methodVersion}`}
    >
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
        <Metric label="Registered" value={report.totals.registeredSources} />
        <Metric
          label="Eligible (denominator)"
          value={report.totals.eligibleSources}
        />
        <Metric label="Operational" value={report.totals.operationalSources} />
        <Metric label="Operational rate" value={rateLabel(report)} />
        <Metric
          label="Unavailable (not operational)"
          value={report.unavailable.length}
        />
        <Metric
          label="Eligible, not operational"
          value={report.totals.eligibleNotOperational}
        />
        <Metric label="Not eligible" value={report.totals.notEligible} />
      </dl>

      <div className="grid gap-2">
        <h3 className="m-0 text-sm font-bold">Lifecycle stage</h3>
        <div className="signal-chips">
          {lifecycleStages.map(({ stage, label }) => (
            <span className="signal-chip" key={stage}>
              {label}: {lifecycleCounts.get(stage) ?? 0}
            </span>
          ))}
        </div>
        <p className="m-0 text-xs opacity-70">
          Stage is the first unmet step of the documented progression. Technical
          verification, collection authorization, and activation remain separate
          states.
        </p>
      </div>

      {report.unavailable.length > 0 ? (
        <details className="rounded-xl border border-base-300 p-3">
          <summary className="cursor-pointer text-sm font-semibold">
            Unavailable sources and observed blockers
          </summary>
          <ul className="mt-2 grid list-none gap-1 p-0 text-xs">
            {shownUnavailable.map((source) => (
              <li key={source.endpointId}>
                <strong>{source.publisherName}</strong> ·{" "}
                {source.blockers.length > 0
                  ? source.blockers.join(", ")
                  : "No blocker recorded"}
              </li>
            ))}
          </ul>
          {report.unavailable.length > shownUnavailable.length ? (
            <p className="m-0 mt-2 text-xs opacity-70">
              Showing {shownUnavailable.length} of {report.unavailable.length}.
            </p>
          ) : null}
        </details>
      ) : null}

      <div className="grid gap-2">
        <h3 className="m-0 text-sm font-bold">
          Provider channels · kept separate
        </h3>
        <p className="m-0 text-xs opacity-70">
          Provider API channels are delivery channels. They are never counted as
          registered sources or as publishers in the totals above.
        </p>
        <ul className="grid list-none gap-2 p-0">
          {report.providerChannels.channels.map((channel) => (
            <li
              key={channel.providerKey}
              className="grid gap-1 rounded-xl border border-base-300 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong>{channel.displayName}</strong>
                <span className="signal-chip">
                  {channel.enabled ? "Enabled" : "Disabled"}
                </span>
                <span className="signal-chip">
                  {channel.eligibility === "production_eligible"
                    ? "Production eligible"
                    : "Development only"}
                </span>
                <span className="signal-chip">
                  {channel.credentialConfigured
                    ? "Credential configured"
                    : "No credential configured"}
                </span>
                <span className="signal-chip">
                  Circuit {channel.circuitState}
                </span>
              </div>
              <p className="m-0 text-xs opacity-70">
                {channel.provenanceRecordsInWindow} provenance records ·{" "}
                {channel.deliveredContentItems} delivered items ·{" "}
                {channel.acceptedRecords} accepted · {channel.duplicateRecords}{" "}
                duplicate · {channel.rejectedRecords} rejected ·{" "}
                {channel.uniquePublishers} unique publishers ·{" "}
                {channel.attributionConflicts} attribution conflicts
              </p>
              <p className="m-0 text-xs opacity-70">
                Last success:{" "}
                {channel.lastSuccessfulAt
                  ? formatManilaDate(channel.lastSuccessfulAt)
                  : "Never recorded"}{" "}
                · {channel.consecutiveFailures} consecutive failures
                {channel.cooldownUntil
                  ? ` · Cooldown until ${formatManilaDate(channel.cooldownUntil)}`
                  : ""}
              </p>
              <p className="m-0 text-xs opacity-70">
                {channel.quota
                  ? `Quota: ${channel.quota.remaining ?? "unknown"} of ${channel.quota.limit ?? "unknown"} remaining${channel.quota.rateLimited ? " · rate limited" : ""} · captured ${formatManilaDate(channel.quota.capturedAt)}`
                  : "Quota: no snapshot recorded"}
              </p>
            </li>
          ))}
        </ul>
      </div>

      <p className="m-0 text-xs opacity-70">
        <strong>Denominator policy.</strong> Failed eligible sources are not
        excluded from the denominator. {report.denominatorPolicy}
      </p>
      <p className="m-0 text-xs opacity-70">{report.disclosure}</p>
    </AnalysisPanel>
  );
}
