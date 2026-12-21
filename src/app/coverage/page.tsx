import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { AnalyticalLayerHeader } from "@/components/analytical-layer";
import { EmptyState, plainReviewStatus } from "@/components/reader";
import {
  DistributionChart,
  MeterBar,
  Sparkline,
} from "@/components/reader-charts";
import {
  getPublisherDiversity,
  listRealStories,
} from "@/modules/articles/queries";
import { getCoverageSnapshot } from "@/modules/coverage/snapshot";

export const dynamic = "force-dynamic";

function format(value: Date | string | null) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : new Intl.DateTimeFormat("en-PH", {
        dateStyle: "medium",
        timeZone: "Asia/Manila",
      }).format(date);
}

function share(value: number | null) {
  return value === null ? "Not available" : `${(value * 100).toFixed(1)}%`;
}

export default async function CoveragePage() {
  const [storiesResult, diversityResult, snapshotResult] =
    await Promise.allSettled([
      listRealStories(),
      getPublisherDiversity(),
      getCoverageSnapshot({ windowDays: 30 }),
    ]);
  if (
    storiesResult.status !== "fulfilled" ||
    diversityResult.status !== "fulfilled"
  ) {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Layer 2 · Coverage Comparison"
          title="Coverage analysis"
          description="Observed coverage from stored article records."
        />
        <p className="registry-message registry-error" role="alert">
          Coverage data is temporarily unavailable. No estimated or synthetic
          figures are substituted.
        </p>
      </div>
    );
  }
  const stories = storiesResult.value;
  const diversity = diversityResult.value;
  const snapshot =
    snapshotResult.status === "fulfilled" ? snapshotResult.value : null;
  const summary = snapshot?.summary ?? null;
  const disparities =
    summary?.stories.filter((story) => story.observedDisparity) ?? [];

  const totalArticles = stories.reduce(
    (total, row) => total + Number(row.itemCount),
    0,
  );
  const maxStoryArticles = Math.max(
    1,
    ...stories.map((row) => Number(row.itemCount)),
  );
  const maxStoryPublishers = Math.max(
    1,
    ...stories.map((row) => Number(row.publisherCount)),
  );
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Coverage analysis"
        description="Counts describe only stored articles in the observed sample. They are not audience share, reach, influence, or national coverage."
      />
      <AnalyticalLayerHeader
        layer="Layer 2 · Coverage comparison"
        question="Which sources appear in the observed sample, and how is attention distributed?"
        neededData="Stored articles with publisher attribution, story grouping, and a disclosed time window."
        available={`${
          summary
            ? `Observed sample denominator ${summary.denominator}; ${summary.uniquePublishers} unique publishers`
            : "Coverage snapshot unavailable"
        }; ${diversity.uniquePublishers} registered publisher identities; ${
          diversity.attributedPublisherNames.length
        } attributed publisher names.`}
        limitation="Observed-sample shares are not reach, influence, or national coverage, and a gap is not proof of suppression or intent."
      />
      <AnalysisPanel
        title="Observed sample summary"
        description="No editorial orientation is assigned, so no Coverage Share percentage is displayed."
      >
        <dl className="coverage-count-list">
          <div>
            <dt>Eligible observed articles</dt>
            <dd>{totalArticles}</dd>
          </div>
          <div>
            <dt>Stories with observed items</dt>
            <dd>{stories.filter((row) => Number(row.itemCount) > 0).length}</dd>
          </div>
          <div>
            <dt>Registered publisher identities</dt>
            <dd>{diversity.uniquePublishers}</dd>
          </div>
          <div>
            <dt>Publisher names in collected records</dt>
            <dd>{diversity.attributedPublisherNames.length}</dd>
          </div>
          <div>
            <dt>Attribution-only names without registered identity</dt>
            <dd>
              {diversity.attributionOnlyPublisherNames.length === 0
                ? "None"
                : diversity.attributionOnlyPublisherNames
                    .map((row) => `${row.name} (${row.articleCount})`)
                    .join(", ")}
            </dd>
          </div>
          <div>
            <dt>Parent publishing groups</dt>
            <dd>{diversity.parentGroups}</dd>
          </div>
          <div>
            <dt>Confirmed independent publishers</dt>
            <dd>{diversity.confirmedIndependentPublishers}</dd>
          </div>
          <div>
            <dt>Publishers with unknown ownership</dt>
            <dd>{diversity.unknownOwnershipPublishers}</dd>
          </div>
          <div>
            <dt>Languages observed</dt>
            <dd>
              {diversity.languages
                .map(
                  ({ language, count }) =>
                    `${language ?? "Unknown"} (${count})`,
                )
                .join(", ") || "None"}
            </dd>
          </div>
          <div>
            <dt>Classified sources</dt>
            <dd>0</dd>
          </div>
          <div>
            <dt>Excluded: not confirmed Philippine-relevant</dt>
            <dd>
              Records without a confirmed classification are excluded from these
              counts and remain reviewable in the article register.
            </dd>
          </div>
          <div>
            <dt>Sufficiency policy</dt>
            <dd>Not configured</dd>
          </div>
        </dl>
        <p className="method-note">
          Percentages are withheld until a reviewed sufficiency policy and
          human-reviewed source classifications exist. Primary-source and
          official records are not treated as independent newsroom coverage.
        </p>
      </AnalysisPanel>

      {snapshot && summary ? (
        <AnalysisPanel
          title="Observed sample distribution"
          description={`Coverage Share over the last ${snapshot.windowDays} days. Every percentage here is an observed-sample share.`}
        >
          <dl className="coverage-count-list">
            <div>
              <dt>Denominator: unique article observations</dt>
              <dd>{summary.denominator}</dd>
            </div>
            <div>
              <dt>Time window</dt>
              <dd>
                {format(snapshot.window.start)} – {format(snapshot.window.end)}
              </dd>
            </div>
            <div>
              <dt>Unique publishers</dt>
              <dd>{summary.uniquePublishers}</dd>
            </div>
            <div>
              <dt>Unknown-publisher observations</dt>
              <dd>
                {summary.unknownPublisher.observations}
                {summary.unknownPublisher.share === null
                  ? ""
                  : ` · ${share(summary.unknownPublisher.share)} observed sample share of ${summary.denominator} observations`}
              </dd>
            </div>
            <div>
              <dt>Excluded observations</dt>
              <dd>
                {summary.excluded.duplicateObservations} duplicate ·{" "}
                {summary.excluded.outsideWindow} outside window
              </dd>
            </div>
          </dl>

          {summary.denominator === 0 ? (
            <EmptyState title="No observations in this window">
              {summary.disclosure.denominator}
            </EmptyState>
          ) : (
            <>
              <h3 className="text-base font-bold">Publisher distribution</h3>
              <Sparkline
                values={summary.publisherCounts
                  .map((publisher) => publisher.count)
                  .sort((left, right) => right - left)}
                label="Publisher observation counts ranked from largest to smallest. This is a ranked distribution, not a time trend."
              />
              <DistributionChart
                caption={`${summary.publisherCounts.length} publisher name${
                  summary.publisherCounts.length === 1 ? "" : "s"
                } · ${summary.denominator} unique article observations`}
                rows={summary.publisherCounts.map((publisher) => ({
                  key: publisher.publisherKey,
                  label: publisher.publisherName,
                  value: publisher.count,
                  shareLabel: `${share(publisher.share)} observed sample share of ${summary.denominator} observations`,
                }))}
                emptyLabel="No publisher observations in this window."
              />
              <p className="method-note">
                Bars scale to the largest publisher count in this window. The
                line above is the same ranked counts, not a trend over time.
              </p>

              <h3 className="text-base font-bold">Concentration</h3>
              <dl className="coverage-count-list">
                <div>
                  <dt>Top publisher observed sample share</dt>
                  <dd>
                    {summary.concentration.topPublisher
                      ? `${summary.concentration.topPublisher.publisherName} · ${share(
                          summary.concentration.topPublisherShare,
                        )} of ${summary.denominator} observations`
                      : "None"}
                    <MeterBar
                      share={
                        (summary.concentration.topPublisherShare ?? 0) * 100
                      }
                    />
                  </dd>
                </div>
                <div>
                  <dt>Top-3 observed sample share</dt>
                  <dd>
                    {share(summary.concentration.top3Share)} of{" "}
                    {summary.denominator} observations
                    <MeterBar
                      share={(summary.concentration.top3Share ?? 0) * 100}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Publishers needed for 50%</dt>
                  <dd>
                    {summary.concentration.publishersNeededFor50 ??
                      "Not reached"}
                  </dd>
                </div>
              </dl>
              <p className="method-note">
                Concentration bars show observed-sample shares of{" "}
                {summary.denominator} observations. They are not audience or
                influence measures.
              </p>

              <h3 className="text-base font-bold">Story disparities</h3>
              {disparities.length === 0 ? (
                <p className="method-note">
                  No observed sample disparity met the module&apos;s rule in
                  this window. That is not proof of balanced coverage.
                </p>
              ) : (
                <ul className="evidence-list">
                  {disparities.slice(0, 5).map((story) => (
                    <li key={story.storyId}>
                      <strong>{story.storyTitle}</strong>
                      <p>
                        {story.observationCount} observation
                        {story.observationCount === 1 ? "" : "s"} ·{" "}
                        {story.publisherCount} publisher
                        {story.publisherCount === 1 ? "" : "s"}
                      </p>
                      <MeterBar
                        share={
                          (story.observationCount /
                            Math.max(
                              1,
                              ...disparities.map(
                                (entry) => entry.observationCount,
                              ),
                            )) *
                          100
                        }
                      />
                      {story.absentPublishersElsewhere.length > 0 ? (
                        <p>
                          Active elsewhere in the sample but absent here:{" "}
                          {story.absentPublishersElsewhere
                            .map((publisher) => publisher.publisherName)
                            .join(", ")}
                        </p>
                      ) : null}
                      <p>{story.disparityNote}</p>
                    </li>
                  ))}
                </ul>
              )}
              {disparities.length > 0 ? (
                <p className="method-note">
                  Bars scale to the largest observation count in this list. They
                  describe the observed sample only and are not severity scores.
                </p>
              ) : null}
              {disparities.length > 5 ? (
                <p className="method-note">
                  Showing 5 of {disparities.length} stories with an observed
                  disparity.
                </p>
              ) : null}
            </>
          )}

          {summary.denominator > 0 ? (
            <p className="method-note">{summary.disclosure.denominator}</p>
          ) : null}
          <p className="method-note">
            These distribution shares are observed-sample shares, not Coverage
            Share percentages under a sufficiency policy. The identity summary
            above keeps its percentages withheld.
          </p>
        </AnalysisPanel>
      ) : (
        <AnalysisPanel
          title="Observed sample distribution"
          description="Coverage Share over the last 30 days."
        >
          <EmptyState title="Observed sample distribution is temporarily unavailable">
            The coverage snapshot could not be read. The identity summary above
            is unchanged, and no figures are estimated or substituted.
          </EmptyState>
        </AnalysisPanel>
      )}

      <AnalysisPanel
        title="Observed stories"
        description="Article and publisher counts per stored story."
      >
        {stories.length === 0 ? (
          <p role="status">No articles have been collected yet.</p>
        ) : (
          <div
            className="table-scroll-region"
            role="region"
            aria-label="Observed story coverage"
            tabIndex={0}
          >
            <table className="table table-zebra data-table">
              <thead>
                <tr>
                  <th scope="col">Story</th>
                  <th scope="col">Articles</th>
                  <th scope="col">Publishers</th>
                  <th scope="col">Observed period</th>
                </tr>
              </thead>
              <tbody>
                {stories.map(
                  ({
                    story,
                    itemCount,
                    publisherCount,
                    earliestPublished,
                    latestPublished,
                  }) => (
                    <tr key={story.id}>
                      <th scope="row">
                        {story.title}
                        <span className="table-secondary">
                          Review: {plainReviewStatus(story.reviewStatus)}
                        </span>
                      </th>
                      <td>
                        {Number(itemCount)}
                        <MeterBar
                          share={(Number(itemCount) / maxStoryArticles) * 100}
                        />
                      </td>
                      <td>
                        {Number(publisherCount)}
                        <MeterBar
                          share={
                            (Number(publisherCount) / maxStoryPublishers) * 100
                          }
                        />
                      </td>
                      <td>
                        {format(earliestPublished)} – {format(latestPublished)}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
        <p className="method-note">
          Bars scale to the largest count in each column. A story file groups
          articles; it is not a verified event identity.
        </p>
      </AnalysisPanel>
    </div>
  );
}
