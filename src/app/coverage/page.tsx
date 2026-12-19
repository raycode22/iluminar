import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import {
  getPublisherDiversity,
  listRealStories,
} from "@/modules/articles/queries";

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

export default async function CoveragePage() {
  let stories: Awaited<ReturnType<typeof listRealStories>>;
  let diversity: Awaited<ReturnType<typeof getPublisherDiversity>>;
  try {
    [stories, diversity] = await Promise.all([
      listRealStories(),
      getPublisherDiversity(),
    ]);
  } catch {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Layer 2 · Coverage Comparison"
          title="Coverage analysis"
          description="Observed coverage from persisted article records."
        />
        <p className="registry-message registry-error" role="alert">
          Coverage data is temporarily unavailable. No estimated or synthetic
          figures are substituted.
        </p>
      </div>
    );
  }

  const totalArticles = stories.reduce(
    (total, row) => total + Number(row.itemCount),
    0,
  );
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Coverage analysis"
        description="Counts describe only persisted articles in the observed sample. They are not audience share, reach, influence, or national coverage."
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
            <dt>Unique publisher outlets</dt>
            <dd>{diversity.uniquePublishers}</dd>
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

      <AnalysisPanel
        title="Observed stories"
        description="Article and publisher counts per persisted story."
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
                  <th scope="col">Publisher endpoints</th>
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
                          Review: {story.reviewStatus} · method{" "}
                          {story.methodVersion}
                        </span>
                      </th>
                      <td>{Number(itemCount)}</td>
                      <td>{Number(publisherCount)}</td>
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
      </AnalysisPanel>
    </div>
  );
}
