import Link from "next/link";
import {
  AnalysisPanel,
  PageIntro,
  StatusTag,
  SyntheticNotice,
} from "@/components/analysis-components";
import {
  getSyntheticArticles,
  getSyntheticSource,
} from "@/fixtures/synthetic-demo-data";
import { HeadlineComparison, PublisherMark } from "@/components/reader";
import {
  syntheticArticles,
  syntheticStories,
} from "@/fixtures/synthetic-media";

function formatPhilippineTime(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(new Date(value));
}

export default function StoriesPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Story coverage comparison (synthetic)"
        description="Fictional story clusters, participating publishers, publication sequence, and available updates. This is a development demonstration only and is never counted in real coverage analytics."
      />
      <section aria-label="Synthetic story demonstration">
        <SyntheticNotice />

        <div className="story-comparison">
          {syntheticStories.map((story) => {
            const articles = getSyntheticArticles(story.id)
              .filter((article) => article.eligible)
              .sort(
                (left, right) =>
                  new Date(left.publishedAt).getTime() -
                  new Date(right.publishedAt).getTime(),
              );
            const publisherCount = new Set(
              articles.map((article) => article.publisherId),
            ).size;
            const excluded = getSyntheticArticles(story.id).filter(
              (article) => !article.eligible,
            );

            return (
              <article className="story-comparison-card" key={story.id}>
                <div className="story-card-heading">
                  <div>
                    <p className="eyebrow">{story.topic}</p>
                    <h3>{story.title}</h3>
                  </div>
                  <StatusTag tone="warning">Synthetic cluster</StatusTag>
                </div>
                <p>{story.summary}</p>
                <div className="story-card-meta">
                  <span>Location: {story.location}</span>
                  <span>
                    Started: {formatPhilippineTime(story.startedAt)} PHT
                  </span>
                  <span>{articles.length} eligible items</span>
                  <span>{publisherCount} unique publishers</span>
                </div>
                <p className="table-secondary">
                  Grouping: {story.clusterMethod}. Review:{" "}
                  {story.clusterReviewStatus}
                </p>

                <div className="coverage-grid">
                  {articles.map((article) => {
                    const source = getSyntheticSource(article.sourceId);
                    if (!source) return null;
                    return (
                      <article className="coverage-card" key={article.id}>
                        <header>
                          <PublisherMark name={source.publisherName} />
                          <strong>{source.publisherName}</strong>
                        </header>
                        <h3>{article.headline}</h3>
                        <p>
                          {article.contentMode} · {article.language}
                        </p>
                        <footer>
                          <time dateTime={article.publishedAt}>
                            {formatPhilippineTime(article.publishedAt)}
                          </time>
                          <span>Fictional publisher</span>
                        </footer>
                      </article>
                    );
                  })}
                </div>

                <HeadlineComparison
                  headlines={articles.map((article) => ({
                    key: article.id,
                    title: article.headline,
                    publisherName:
                      getSyntheticSource(article.sourceId)?.publisherName ??
                      "Fictional publisher",
                  }))}
                  intro="Lexical observations of these fictional headlines. Length, punctuation, quotes, and numbers are counted; nothing is interpreted as bias or intent."
                />

                <details className="reader-panel">
                  <summary>Coverage timeline table</summary>
                  <div className="reader-panel-body">
                    <div
                      className="table-scroll-region"
                      role="region"
                      aria-label={`Coverage timeline for ${story.title}`}
                      tabIndex={0}
                    >
                      <table className="table table-zebra data-table">
                        <caption className="sr-only">
                          Synthetic coverage timeline for {story.title}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Publisher</th>
                            <th scope="col">Headline</th>
                            <th scope="col">Published (PHT)</th>
                            <th scope="col">Updated (PHT)</th>
                            <th scope="col">Mode / language</th>
                          </tr>
                        </thead>
                        <tbody>
                          {articles.map((article) => {
                            const source = getSyntheticSource(article.sourceId);
                            if (!source) {
                              throw new Error(
                                `Synthetic article ${article.id} has no source profile`,
                              );
                            }
                            return (
                              <tr key={article.id}>
                                <th scope="row">{source.publisherName}</th>
                                <td>
                                  <a
                                    href={article.canonicalUrl}
                                    rel="noopener noreferrer"
                                    target="_blank"
                                  >
                                    {article.headline}
                                  </a>
                                </td>
                                <td>
                                  {formatPhilippineTime(article.publishedAt)}
                                </td>
                                <td>
                                  {article.updatedAt
                                    ? formatPhilippineTime(article.updatedAt)
                                    : "No update observed"}
                                </td>
                                <td>
                                  {article.contentMode} · {article.language}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>

                {excluded.length > 0 ? (
                  <details className="excluded-items">
                    <summary>
                      {excluded.length} excluded item
                      {excluded.length === 1 ? "" : "s"}
                    </summary>
                    <ul>
                      {excluded.map((article) => (
                        <li key={article.id}>
                          {article.headline}:{" "}
                          {article.exclusionReason ?? "No exclusion reason"}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                <Link
                  className="inline-link"
                  href={`/demo/framing#${story.id}`}
                >
                  Compare headlines and framing
                </Link>
              </article>
            );
          })}
        </div>

        <AnalysisPanel
          title="Grouping review and correction"
          description="Every fixture cluster is manually grouped for demonstration. The current local clustering helper is a similarity candidate only, not a fully calibrated or auto-published clustering system."
        >
          <p>
            The sample includes {syntheticArticles.length} item records across{" "}
            {syntheticStories.length} fictional events. Include/exclude
            decisions and evidence-backed manual corrections are represented in
            the domain foundation; authenticated correction workflows remain
            required before production data can be edited.
          </p>
        </AnalysisPanel>
      </section>
    </div>
  );
}
