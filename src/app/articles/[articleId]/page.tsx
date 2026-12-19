import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  articleRelevanceReviews,
  contentItemRevisions,
  ingestionDuplicateDecisions,
} from "@/server/db/schema";
import { getRealArticle } from "@/modules/articles/queries";
import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { RelevanceReviewControls } from "@/components/relevance-review-controls";

export const dynamic = "force-dynamic";

function format(value: Date | string | null | undefined) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-PH", {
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

export default async function ArticleDetailPage({
  params,
}: {
  params: Promise<{ articleId: string }>;
}) {
  const parsed = z
    .string()
    .uuid()
    .safeParse((await params).articleId);
  if (!parsed.success) notFound();

  let row: Awaited<ReturnType<typeof getRealArticle>>;
  try {
    row = await getRealArticle(parsed.data);
  } catch {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Real ingested records"
          title="Article record"
          description="The article record could not be loaded."
        />
        <p className="registry-message registry-error" role="alert">
          Article data is temporarily unavailable. Check the database connection
          and try again.
        </p>
      </div>
    );
  }
  if (!row) notFound();

  const [revisions, duplicateDecisions, relevanceReviews] = await Promise.all([
    db
      .select()
      .from(contentItemRevisions)
      .where(eq(contentItemRevisions.contentItemId, row.article.id))
      .orderBy(desc(contentItemRevisions.observedAt))
      .limit(50),
    db
      .select()
      .from(ingestionDuplicateDecisions)
      .where(eq(ingestionDuplicateDecisions.contentItemId, row.article.id))
      .orderBy(desc(ingestionDuplicateDecisions.createdAt))
      .limit(50),
    db
      .select()
      .from(articleRelevanceReviews)
      .where(eq(articleRelevanceReviews.contentItemId, row.article.id))
      .orderBy(desc(articleRelevanceReviews.reviewedAt))
      .limit(50),
  ]);
  const articleLink = safeHttpUrl(row.article.canonicalUrl);
  const feedLink = safeHttpUrl(row.endpointUrl);

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Real ingested record"
        title={row.article.title}
        description="Stored metadata, provenance, and revision history for one article. Full article text is not stored."
      />
      <Link className="inline-link" href="/articles">
        Back to latest articles
      </Link>

      <AnalysisPanel title="Attribution and provenance">
        <dl className="coverage-count-list">
          <div>
            <dt>Publisher</dt>
            <dd>{row.publisherName}</dd>
          </div>
          <div>
            <dt>Original article</dt>
            <dd>
              {articleLink ? (
                <a href={articleLink} rel="noopener noreferrer" target="_blank">
                  {articleLink}
                </a>
              ) : (
                "Unsafe or unavailable link"
              )}
            </dd>
          </div>
          <div>
            <dt>Feed endpoint</dt>
            <dd>{feedLink ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Author</dt>
            <dd>{row.article.author ?? "Not supplied"}</dd>
          </div>
          <div>
            <dt>Published</dt>
            <dd>{format(row.article.publishedAt)} (PHT display)</dd>
          </div>
          <div>
            <dt>Retrieved</dt>
            <dd>{format(row.article.collectedAt)} (PHT display)</dd>
          </div>
          <div>
            <dt>Language / category</dt>
            <dd>
              {row.article.language ?? "Not supplied"} /{" "}
              {row.article.category ?? "No category"}
            </dd>
          </div>
          <div>
            <dt>Acquisition / extraction</dt>
            <dd>
              {row.article.acquisitionMethod} / {row.article.extractionVersion}
            </dd>
          </div>
          <div>
            <dt>Fingerprint</dt>
            <dd className="break-all">{row.article.fingerprint}</dd>
          </div>
        </dl>
        <p className="method-note">
          Permitted excerpt:{" "}
          {row.article.permittedExcerpt ??
            "No excerpt was supplied by the feed."}
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Story association"
        description="Grouping is an explainable candidate match, not verified event identity."
      >
        {row.storyId ? (
          <>
            <p>
              <strong>{row.storyTitle}</strong> · story review status:{" "}
              {row.storyReviewStatus}
            </p>
            <p className="table-secondary">
              Membership review: {row.inclusionReviewStatus ?? "unrecorded"} ·
              match confidence: {row.matchConfidence ?? "not scored"} · method:{" "}
              {row.matchingMethod ?? "unrecorded"}
            </p>
            <Link className="inline-link" href={`/stories#${row.storyId}`}>
              Open story
            </Link>
          </>
        ) : (
          <p>This article is not assigned to a story.</p>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="Revision history"
        description="Previous metadata is retained when a feed entry changes."
      >
        {revisions.length === 0 ? (
          <p>No revisions have been observed.</p>
        ) : (
          <ul className="story-list">
            {revisions.map((revision) => (
              <li key={revision.id}>
                <strong>{revision.changeType}</strong> ·{" "}
                {format(revision.observedAt)}
                <p className="table-secondary">
                  Previous title: {revision.title}
                  {revision.metadata.changedFields
                    ? ` · changed: ${(revision.metadata.changedFields as string[]).join(", ")}`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="Philippine relevance"
        description="Rule-based classification with versioned evidence, separate from human review."
      >
        <dl className="coverage-count-list">
          <div>
            <dt>Classification</dt>
            <dd>{row.article.relevanceClassification ?? "Not assessed"}</dd>
          </div>
          <div>
            <dt>Confidence</dt>
            <dd>{row.article.relevanceConfidence ?? "Not scored"}</dd>
          </div>
          <div>
            <dt>Classifier version</dt>
            <dd>{row.article.relevanceClassifierVersion ?? "Not assessed"}</dd>
          </div>
        </dl>
        {row.article.relevanceEvidence.length > 0 ? (
          <ul className="story-list">
            {row.article.relevanceEvidence.map((entry, index) => (
              <li key={index}>
                {String(entry.signal ?? "evidence")}
                {entry.detail ? `: ${String(entry.detail)}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p>No classifier evidence is recorded.</p>
        )}
        <h4>Review decisions</h4>
        {relevanceReviews.length === 0 ? (
          <p>No human review has been recorded.</p>
        ) : (
          <ul className="story-list">
            {relevanceReviews.map((review) => (
              <li key={review.id}>
                <strong>
                  {review.nextClassification.replaceAll("_", " ")}
                </strong>{" "}
                · from {review.previousClassification ?? "unassessed"} ·{" "}
                {format(review.reviewedAt)}
                <p className="table-secondary">
                  {review.rationale} · method {review.methodologyVersion} ·{" "}
                  {review.reviewerLabel}
                </p>
              </li>
            ))}
          </ul>
        )}
        <RelevanceReviewControls
          articleId={row.article.id}
          currentClassification={row.article.relevanceClassification}
        />
      </AnalysisPanel>

      <AnalysisPanel
        title="Duplicate decisions"
        description="Recorded comparisons from repeated ingestion runs."
      >
        {duplicateDecisions.length === 0 ? (
          <p>No duplicate decisions reference this record yet.</p>
        ) : (
          <ul className="story-list">
            {duplicateDecisions.map((decision) => (
              <li key={decision.id}>
                <strong>{decision.decision.replaceAll("_", " ")}</strong> ·{" "}
                {decision.similarity ?? "n/a"}% · {format(decision.createdAt)}
                <p className="table-secondary">{decision.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </AnalysisPanel>
    </div>
  );
}
