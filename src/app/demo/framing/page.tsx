import Link from "next/link";
import {
  AnalysisPanel,
  MethodologyNote,
  PageIntro,
  SyntheticNotice,
} from "@/components/analysis-components";
import { requireSyntheticSource } from "@/fixtures/synthetic-demo-data";
import {
  syntheticArticles,
  syntheticFramingObservations,
  syntheticStories,
} from "@/fixtures/synthetic-media";

const observationByArticle = new Map(
  syntheticFramingObservations.map((observation) => [
    observation.articleId,
    observation,
  ]),
);

function formatPhilippineTime(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(new Date(value));
}

export default function FramingPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Headline and framing matrix"
        description="Compare exact headlines, publication timing, quoted voices, emphasized facts, and context for items in the same fictional story cluster. Differences in wording or emphasis are observations—not findings of error or intent."
      />
      <SyntheticNotice />

      {syntheticStories.map((story) => {
        const articles = syntheticArticles.filter(
          (article) => article.storyId === story.id && article.eligible,
        );
        return (
          <AnalysisPanel
            id={story.id}
            key={story.id}
            title={story.title}
            description={`${story.summary} · ${story.location}`}
          >
            <div
              className="table-scroll-region"
              role="region"
              aria-label={`Headline and framing comparison for ${story.title}`}
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <caption className="sr-only">
                  Synthetic headline and framing matrix for {story.title}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Publisher / original headline</th>
                    <th scope="col">Published / updated (PHT)</th>
                    <th scope="col">Quoted voices</th>
                    <th scope="col">Facts emphasized</th>
                    <th scope="col">Context included / missing</th>
                    <th scope="col">Assessment</th>
                  </tr>
                </thead>
                <tbody>
                  {articles.map((article) => {
                    const source = requireSyntheticSource(article.sourceId);
                    const observation = observationByArticle.get(article.id);
                    return (
                      <tr key={article.id}>
                        <th scope="row">
                          <span>{source.publisherName}</span>
                          <a
                            className="table-secondary"
                            href={article.canonicalUrl}
                            rel="noopener noreferrer"
                            target="_blank"
                          >
                            {article.headline}
                          </a>
                        </th>
                        <td>
                          {formatPhilippineTime(article.publishedAt)}
                          <span className="table-secondary">
                            {article.updatedAt
                              ? `Updated ${formatPhilippineTime(article.updatedAt)}`
                              : "No update observed"}
                          </span>
                        </td>
                        <td>
                          {observation?.quotedVoices.join(", ") ??
                            "No observation supplied"}
                        </td>
                        <td>
                          {observation?.emphasizedFacts.join(", ") ??
                            "No observation supplied"}
                        </td>
                        <td>
                          <strong>Included:</strong>{" "}
                          {observation?.includedContext.join(", ") ??
                            "Not assessed"}
                          <span className="table-secondary">
                            <strong>Missing:</strong>{" "}
                            {observation?.missingContext.join(", ") ||
                              "Not identified in this fixture"}
                          </span>
                        </td>
                        <td>
                          {observation ? (
                            <>
                              <span>{observation.evaluativeWording}</span>
                              <span className="table-secondary">
                                {observation.narrativeNote}
                              </span>
                              <span className="table-secondary">
                                Method: {observation.methodVersion}
                              </span>
                              <span className="table-secondary">
                                {observation.reviewStatus}
                              </span>
                            </>
                          ) : (
                            "No framing assessment supplied"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <MethodologyNote>
              Comparison context: {story.title}. Exact headline and timestamps
              are synthetic. Evaluative/loaded wording is not automatically
              detected in this demonstration; missing context does not imply
              deliberate omission.
            </MethodologyNote>
            <Link className="inline-link" href="/stories">
              Review story grouping and timeline
            </Link>
          </AnalysisPanel>
        );
      })}
    </div>
  );
}
