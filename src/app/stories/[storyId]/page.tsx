import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getRealStory } from "@/modules/articles/queries";
import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { StoryCorrectionControls } from "@/components/story-correction-controls";

export const dynamic = "force-dynamic";

function format(value: Date | string | null) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : new Intl.DateTimeFormat("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Manila",
      }).format(date);
}

function safeHttpUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export default async function StoryComparisonPage({
  params,
}: {
  params: Promise<{ storyId: string }>;
}) {
  const parsed = z
    .string()
    .uuid()
    .safeParse((await params).storyId);
  if (!parsed.success) notFound();

  let result: Awaited<ReturnType<typeof getRealStory>>;
  try {
    result = await getRealStory(parsed.data);
  } catch {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Layer 2 · Coverage Comparison"
          title="Story comparison"
          description="The story record could not be loaded."
        />
        <p className="registry-message registry-error" role="alert">
          Story data is temporarily unavailable. No estimated or synthetic
          figures are substituted.
        </p>
      </div>
    );
  }
  if (!result) notFound();

  const publishers = new Set(result.items.map((item) => item.publisherId));
  const languages = new Set(
    result.items.flatMap((item) => (item.language ? [item.language] : [])),
  );
  const regions = new Set(
    result.items.flatMap((item) => item.geographicCoverage),
  );

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title={result.story.title}
        description="Cross-publisher comparison of persisted article metadata. Headline differences are observations, not findings of bias or intent."
      />
      <Link className="inline-link" href="/stories">
        Back to stories
      </Link>

      <AnalysisPanel
        title="Comparison summary"
        description="Automatically derived from persisted records unless marked as reviewed."
      >
        <dl className="coverage-count-list">
          <div>
            <dt>Participating publishers</dt>
            <dd>{publishers.size}</dd>
          </div>
          <div>
            <dt>Article records</dt>
            <dd>{result.items.length}</dd>
          </div>
          <div>
            <dt>Languages supplied by feeds</dt>
            <dd>{[...languages].join(", ") || "Not supplied"}</dd>
          </div>
          <div>
            <dt>Verified geographic coverage</dt>
            <dd>{[...regions].join(", ") || "Not verified"}</dd>
          </div>
          <div>
            <dt>Story review status</dt>
            <dd>
              {result.story.reviewStatus} · method {result.story.methodVersion}
            </dd>
          </div>
        </dl>
        <p className="method-note">
          Named sources, emphasized facts, and context require article-level
          extraction or human review. They are shown as unavailable rather than
          inferred from headlines.
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Publisher comparison"
        description="Original links, timestamps, and membership provenance for each article."
      >
        <div
          className="table-scroll-region"
          role="region"
          aria-label="Cross-publisher article comparison"
          tabIndex={0}
        >
          <table className="table table-zebra data-table">
            <thead>
              <tr>
                <th scope="col">Publisher / headline</th>
                <th scope="col">Published (PHT)</th>
                <th scope="col">Language / type</th>
                <th scope="col">Membership</th>
                <th scope="col">Unavailable analysis</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => {
                const link = safeHttpUrl(item.canonicalUrl);
                return (
                  <tr key={item.contentItemId}>
                    <th scope="row">
                      {link ? (
                        <a
                          href={link}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                      <span className="table-secondary">
                        {item.publisherName}
                      </span>
                      {item.author ? (
                        <span className="table-secondary">
                          Author: {item.author}
                        </span>
                      ) : null}
                    </th>
                    <td>
                      {format(item.publishedAt)}
                      <span className="table-secondary">
                        Retrieved {format(item.collectedAt)}
                      </span>
                    </td>
                    <td>
                      {item.language ?? "Not supplied"}
                      <span className="table-secondary">
                        {item.languageSource
                          ? `Language provenance: ${item.languageSource}`
                          : "Language provenance unrecorded"}
                      </span>
                      <span className="table-secondary">
                        {item.contentMode ?? "Type not supplied"}
                      </span>
                    </td>
                    <td>
                      {item.reviewStatus.replaceAll("_", " ")}
                      <span className="table-secondary">
                        Confidence {item.matchConfidence ?? "not scored"} ·{" "}
                        {item.methodVersion}
                      </span>
                      <span className="table-secondary">
                        {item.rationale ?? "No rationale recorded"}
                      </span>
                    </td>
                    <td>
                      <span>Named sources: not extracted</span>
                      <span className="table-secondary">
                        Key facts, framing, context, and differences: not
                        assessed
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </AnalysisPanel>

      <AnalysisPanel
        title="Correct this grouping"
        description="Manual decisions are auditable and require editorial.mutate permission."
      >
        <StoryCorrectionControls
          storyId={result.story.id}
          items={result.items.map((item) => ({
            id: item.contentItemId,
            title: item.title,
          }))}
        />
      </AnalysisPanel>
    </div>
  );
}
