import {
  AnalysisPanel,
  MethodologyNote,
  PageIntro,
  StatusTag,
  SyntheticNotice,
} from "@/components/analysis-components";
import {
  calculateObservedCoverage,
  evaluateCoverageGap,
} from "@/domain/coverage";
import {
  getSyntheticCoverageRecords,
  requireSyntheticSource,
  syntheticCoverageWindow,
} from "@/fixtures/synthetic-demo-data";
import {
  editorialOrientationCategories,
  editorialOrientationLabels,
  orientationBucketMap,
} from "@/domain/media-intelligence";
import {
  demonstrationMethodologyVersion,
  syntheticStories,
} from "@/fixtures/synthetic-media";

const buckets = [
  {
    key: "grassroots_watchdog",
    label: "Grassroots / Watchdog & Administration-Critical",
  },
  {
    key: "institutional_corporate",
    label: "Institutional / Corporate Center",
  },
  { key: "establishment_factional", label: "Establishment / Factional" },
] as const;

const gapLabels = {
  establishment: "Establishment Coverage Gap",
  mainstream: "Mainstream Coverage Gap",
  cross_spectrum: "Cross-Spectrum Coverage Gap",
} as const;

export default function CoveragePage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Coverage share and gap monitoring"
        description="Counts describe only eligible unique content items in the stated synthetic story sample and time window. They are not audience share, reach, influence, or national coverage."
      />
      <SyntheticNotice />

      {syntheticStories.map((story) => {
        const records = getSyntheticCoverageRecords(story.id);
        const result = calculateObservedCoverage({
          storyId: story.id,
          methodologyVersion: demonstrationMethodologyVersion,
          items: records,
          window: syntheticCoverageWindow,
        });
        const gapEvaluation = evaluateCoverageGap({
          storyId: story.id,
          items: records,
        });

        return (
          <AnalysisPanel
            key={story.id}
            title={story.title}
            description={`${story.location} · ${story.topic}`}
          >
            <div className="coverage-summary-grid">
              <div className="coverage-summary">
                <strong>{result.denominator}</strong>
                <span>Eligible unique items (denominator)</span>
              </div>
              <div className="coverage-summary">
                <strong>{result.uniquePublisherCount}</strong>
                <span>Unique publishers</span>
              </div>
              <div className="coverage-summary">
                <strong>{result.uniqueSourceCount}</strong>
                <span>Unique source endpoints</span>
              </div>
              <div className="coverage-summary">
                <strong>
                  {result.stateCounts.unclassified} / {result.denominator}
                </strong>
                <span>Unclassified items in observed sample</span>
              </div>
            </div>

            <p className="methodology-note">
              Window: {syntheticCoverageWindow.start.slice(0, 10)} through{" "}
              {syntheticCoverageWindow.end.slice(0, 10)} (UTC). Denominator:
              eligible unique content item IDs after duplicate-record
              elimination. Excluded items are listed below.
            </p>

            <div
              className="table-scroll-region"
              role="region"
              aria-label={`Coverage buckets for ${story.title}`}
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <caption className="sr-only">
                  Coverage bucket counts for {story.title}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Coverage bucket</th>
                    <th scope="col">Numerator / denominator</th>
                    <th scope="col">Article count</th>
                    <th scope="col">Percentage</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map(({ key, label }) => (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>
                        {result.numeratorByBucket[key]} / {result.denominator}
                      </td>
                      <td>{result.bucketCounts[key]}</td>
                      <td>
                        {result.percentages
                          ? `${result.percentages[key].toFixed(1)}%`
                          : "Not displayed"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="data-completeness" aria-label="Sample completeness">
              <h4>Classification completeness</h4>
              <p>
                {result.classifiedCount} of {result.denominator} items have a
                category-assigned orientation. Unclassified:{" "}
                {result.stateCounts.unclassified}; insufficient evidence:{" "}
                {result.stateCounts.insufficient_evidence}; under review:{" "}
                {result.stateCounts.under_review}.
              </p>
              <p>
                Mixed / Issue-Dependent:{" "}
                {result.categoryCounts.mixed_issue_dependent}. These items are
                not forced into one of the three display buckets.
              </p>
            </div>

            <AnalysisPanel
              title="Five-category and source drill-down"
              description="Source orientation is a synthetic illustration, separate from format, editorial practice, framing, ownership, and claims."
            >
              <div
                className="table-scroll-region"
                role="region"
                aria-label={`Category and source drill-down for ${story.title}`}
                tabIndex={0}
              >
                <table className="table table-zebra data-table">
                  <caption className="sr-only">
                    Category and source drill-down for {story.title}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Category or state</th>
                      <th scope="col">Bucket</th>
                      <th scope="col">Items</th>
                      <th scope="col">Sources</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editorialOrientationCategories.map((category) => (
                      <tr key={category}>
                        <th scope="row">
                          {editorialOrientationLabels[category]}
                        </th>
                        <td>{orientationBucketMap[category] ?? "Separate"}</td>
                        <td>{result.categoryCounts[category]}</td>
                        <td>
                          {result.sourceBreakdown
                            .filter((source) =>
                              source.categories.includes(category),
                            )
                            .map((source) => {
                              return requireSyntheticSource(source.sourceId)
                                .publisherName;
                            })
                            .join(", ") || "None in this sample"}
                        </td>
                      </tr>
                    ))}
                    {(
                      [
                        "unclassified",
                        "insufficient_evidence",
                        "under_review",
                      ] as const
                    ).map((state) => (
                      <tr key={state}>
                        <th scope="row">{state.replaceAll("_", " ")}</th>
                        <td>Not assigned</td>
                        <td>{result.stateCounts[state]}</td>
                        <td>
                          {result.sourceBreakdown
                            .filter((source) =>
                              source.orientationStates.includes(state),
                            )
                            .map((source) => {
                              return requireSyntheticSource(source.sourceId)
                                .publisherName;
                            })
                            .join(", ") || "None in this sample"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AnalysisPanel>

            {result.exclusions.length > 0 ? (
              <div className="exclusion-list">
                <h4>Exclusions</h4>
                <ul>
                  {result.exclusions.map((exclusion) => (
                    <li key={exclusion.reason}>
                      {exclusion.reason}: {exclusion.count}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <MethodologyNote>
              Sample sufficiency policy: {result.sufficiency}. Percentage
              display remains disabled until a human-reviewed sample policy
              specifies minimum item count, unique publisher count, and
              classification coverage. Count calculation method:{" "}
              {result.methodologyVersion}. Sample sufficiency policy version:{" "}
              {result.sufficiencyPolicyVersion ?? "not configured"}.
            </MethodologyNote>

            <div className="gap-evaluation">
              <h4>Coverage Gap Alerts</h4>
              <p>
                No gap is calculated from this fixture. A reviewed baseline,
                monitored source sets, time window, threshold, and methodology
                version have not been configured.
              </p>
              <div className="state-list">
                {Object.entries(gapLabels).map(([key, label]) => (
                  <StatusTag key={key} tone="warning">
                    {label} · {gapEvaluation.status.replaceAll("_", " ")}
                  </StatusTag>
                ))}
              </div>
              <p className="table-secondary">{gapEvaluation.reason}</p>
              <MethodologyNote>
                An observed gap can describe only this monitored sample. It is
                not evidence of censorship, suppression, coordination, or
                intent.
              </MethodologyNote>
            </div>
          </AnalysisPanel>
        );
      })}
    </div>
  );
}
