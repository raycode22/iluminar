import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import type { ReactNode } from "react";
import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  articleRelevanceReviews,
  contentItemRevisions,
  ingestionDuplicateDecisions,
} from "@/server/db/schema";
import { getRealArticle } from "@/modules/articles/queries";
import { listProviderProvenanceForArticle } from "@/modules/reader/queries";
import { PublisherMark } from "@/components/reader";
import { RelevanceReviewControls } from "@/components/relevance-review-controls";
import {
  displayCategory,
  formatManilaDate,
  providerDisplayName,
  renderableImageUrl,
  safeHttpUrl,
} from "@/lib/presentation";

export const dynamic = "force-dynamic";

function HonestState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="honest-state">
      <span className="honest-state-icon" aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </div>
  );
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
      <div className="article-shell">
        <h1>Article</h1>
        <HonestState title="Article data is temporarily unavailable">
          The record could not be read. No estimated or synthetic content is
          substituted. Check the database connection and try again.
        </HonestState>
      </div>
    );
  }
  if (!row) notFound();

  const [revisions, duplicateDecisions, relevanceReviews, providerRecords] =
    await Promise.all([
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
      listProviderProvenanceForArticle(row.article.id),
    ]);

  const articleLink = safeHttpUrl(row.article.canonicalUrl);
  const feedLink = safeHttpUrl(row.endpointUrl);
  const image = renderableImageUrl(row.article.imageUrl);
  const observedAt = row.article.publishedAt ?? row.article.collectedAt;
  const relevance = row.article.relevanceClassification;

  return (
    <div className="article-shell">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">News</Link>
        <span aria-hidden="true">/</span>
        <Link href="/articles">Articles</Link>
        <span aria-hidden="true">/</span>
        <span>Article</span>
      </nav>

      <div className="article-layout">
        <article className="article-main">
          <header className="article-header">
            <p className="article-kicker">
              {row.article.category
                ? displayCategory(row.article.category)
                : "Uncategorized"}
              <span aria-hidden="true">·</span>
              <span>{row.publisherName}</span>
              {row.article.language ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{row.article.language}</span>
                </>
              ) : null}
            </p>
            <h1 className="article-title">{row.article.title}</h1>
            <div className="article-byline">
              <PublisherMark name={row.publisherName} />
              <span>{row.publisherName}</span>
              {row.article.author ? <span>{row.article.author}</span> : null}
              <span aria-hidden="true">·</span>
              <time dateTime={observedAt.toISOString()}>
                {formatManilaDate(observedAt)}
              </time>
            </div>
            {row.article.permittedExcerpt ? (
              <p className="article-excerpt">{row.article.permittedExcerpt}</p>
            ) : (
              <HonestState title="No permitted excerpt was supplied">
                This record has metadata only. Iluminar does not reproduce the
                publisher&apos;s full article.
              </HonestState>
            )}
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="article-image"
                src={image}
                alt={row.article.title}
                width={1200}
                height={675}
              />
            ) : null}
            <div className="article-actions">
              {articleLink ? (
                <a
                  className="btn-reader"
                  href={articleLink}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  Read at publisher
                </a>
              ) : null}
              {row.storyId ? (
                <Link
                  className="btn-reader-outline"
                  href={`/stories/${row.storyId}`}
                >
                  Open coverage file
                </Link>
              ) : null}
            </div>
          </header>

          <details className="reader-panel" open>
            <summary>What Iluminar recorded</summary>
            <div className="reader-panel-body">
              <p className="reader-panel-intro">
                Stored metadata and provenance for this record. Full article
                text is not stored.
              </p>
              <dl className="coverage-count-list">
                <div>
                  <dt>Original publisher</dt>
                  <dd>{row.publisherName}</dd>
                </div>
                <div>
                  <dt>Collection endpoint</dt>
                  <dd>{feedLink ?? "Unavailable"}</dd>
                </div>
                <div>
                  <dt>Published</dt>
                  <dd>{formatManilaDate(row.article.publishedAt)}</dd>
                </div>
                <div>
                  <dt>Retrieved</dt>
                  <dd>{formatManilaDate(row.article.collectedAt)}</dd>
                </div>
                <div>
                  <dt>Category as supplied</dt>
                  <dd>
                    {row.article.category
                      ? displayCategory(row.article.category)
                      : "Not supplied"}
                  </dd>
                </div>
                <div>
                  <dt>Language</dt>
                  <dd>{row.article.language ?? "Not supplied"}</dd>
                </div>
                <div>
                  <dt>Author</dt>
                  <dd>{row.article.author ?? "Not supplied"}</dd>
                </div>
                <div>
                  <dt>Acquisition</dt>
                  <dd>
                    {row.article.acquisitionMethod} ·{" "}
                    {row.article.extractionVersion}
                  </dd>
                </div>
              </dl>
              <p className="method-note">
                A publisher name shown here comes from the original provider
                observation when one exists. The API provider is a delivery
                channel, not the publisher.
              </p>
            </div>
          </details>

          <details className="reader-panel" open>
            <summary>Framing, claims, and evidence</summary>
            <div className="reader-panel-body">
              <HonestState title="Article framing: not assessed">
                No framing assessment exists for this article. Framing, headline
                emphasis, tone, and potential omissions will appear only when an
                assessment with evidence is recorded. See the{" "}
                <Link className="quiet-link" href="/framing">
                  framing matrix
                </Link>
                .
              </HonestState>
              <HonestState title="Claims and evidence: not linked">
                No claim extracted from this article has been assessed. Iluminar
                does not treat a model output as verified evidence. See{" "}
                <Link className="quiet-link" href="/claims">
                  claim analysis
                </Link>
                .
              </HonestState>

              <h3 className="reader-panel-subheading">Philippine relevance</h3>
              <dl className="coverage-count-list">
                <div>
                  <dt>Classification</dt>
                  <dd>{relevance?.replaceAll("_", " ") ?? "Not assessed"}</dd>
                </div>
                <div>
                  <dt>Confidence</dt>
                  <dd>
                    {row.article.relevanceConfidence !== null
                      ? `${row.article.relevanceConfidence}% (classifier, not a truth score)`
                      : "Not scored"}
                  </dd>
                </div>
                <div>
                  <dt>Classifier version</dt>
                  <dd>
                    {row.article.relevanceClassifierVersion ?? "Not assessed"}
                  </dd>
                </div>
              </dl>
              {row.article.relevanceEvidence.length > 0 ? (
                <ul className="evidence-list">
                  {row.article.relevanceEvidence.map((entry, index) => (
                    <li key={index}>
                      <strong>{String(entry.signal ?? "evidence")}</strong>
                      {entry.detail ? <p>{String(entry.detail)}</p> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="method-note">
                  No classifier evidence is recorded.
                </p>
              )}
              <h4>Review decisions</h4>
              {relevanceReviews.length === 0 ? (
                <p className="method-note">
                  No human review has been recorded.
                </p>
              ) : (
                <ul className="evidence-list">
                  {relevanceReviews.map((review) => (
                    <li key={review.id}>
                      <strong>
                        {review.nextClassification.replaceAll("_", " ")}
                      </strong>
                      <p>
                        From {review.previousClassification ?? "unassessed"} ·{" "}
                        {formatManilaDate(review.reviewedAt)} ·{" "}
                        {review.reviewerLabel} · method{" "}
                        {review.methodologyVersion}
                      </p>
                      <p>{review.rationale}</p>
                    </li>
                  ))}
                </ul>
              )}
              <details className="reader-subpanel">
                <summary>Editorial review controls</summary>
                <RelevanceReviewControls
                  articleId={row.article.id}
                  currentClassification={relevance}
                />
              </details>
            </div>
          </details>

          <details className="reader-panel">
            <summary>Provenance and revision history</summary>
            <div className="reader-panel-body">
              <h3 className="reader-panel-subheading">Provider observations</h3>
              {providerRecords.length === 0 ? (
                <p className="method-note">
                  This record came directly from a publisher feed. No API
                  provider provenance is attached.
                </p>
              ) : (
                <ul className="evidence-list">
                  {providerRecords.map((record, index) => (
                    <li key={`${record.providerKey}-${index}`}>
                      <strong>{providerDisplayName(record.providerKey)}</strong>
                      <p>
                        Publisher: {record.publisherName}
                        {record.publisherDomain
                          ? ` (${record.publisherDomain})`
                          : ""}{" "}
                        · disposition {record.disposition.replaceAll("_", " ")}{" "}
                        · {formatManilaDate(record.fetchedAt)}
                      </p>
                      <p>
                        Provider article identifier: {record.providerArticleId}
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="reader-panel-subheading">Revision history</h3>
              {revisions.length === 0 ? (
                <p className="method-note">No revisions have been observed.</p>
              ) : (
                <ul className="evidence-list">
                  {revisions.map((revision) => (
                    <li key={revision.id}>
                      <strong>{revision.changeType}</strong>
                      <p>{formatManilaDate(revision.observedAt)}</p>
                      <p>Previous title: {revision.title}</p>
                      {revision.metadata.changedFields ? (
                        <p>
                          Changed:{" "}
                          {(revision.metadata.changedFields as string[]).join(
                            ", ",
                          )}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="reader-panel-subheading">Duplicate decisions</h3>
              {duplicateDecisions.length === 0 ? (
                <p className="method-note">
                  No duplicate decisions reference this record.
                </p>
              ) : (
                <ul className="evidence-list">
                  {duplicateDecisions.map((decision) => (
                    <li key={decision.id}>
                      <strong>{decision.decision.replaceAll("_", " ")}</strong>
                      <p>
                        Similarity {decision.similarity ?? "n/a"}% ·{" "}
                        {formatManilaDate(decision.createdAt)}
                      </p>
                      <p>{decision.rationale}</p>
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="reader-panel-subheading">Record fingerprint</h3>
              <p className="fingerprint">{row.article.fingerprint}</p>
            </div>
          </details>
        </article>

        <aside className="article-meta-panel" aria-label="Article summary">
          <h2>At a glance</h2>
          <dl className="metadata-list">
            <div>
              <dt>Publisher</dt>
              <dd>{row.publisherName}</dd>
            </div>
            <div>
              <dt>Published</dt>
              <dd>{formatManilaDate(row.article.publishedAt)}</dd>
            </div>
            <div>
              <dt>Retrieved</dt>
              <dd>{formatManilaDate(row.article.collectedAt)}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>
                {row.article.category
                  ? displayCategory(row.article.category)
                  : "Not supplied"}
              </dd>
            </div>
            <div>
              <dt>Philippine relevance</dt>
              <dd>{relevance?.replaceAll("_", " ") ?? "Not assessed"}</dd>
            </div>
            <div>
              <dt>Publisher context</dt>
              <dd>
                <Link className="quiet-link" href="/landscape">
                  Media landscape
                </Link>
              </dd>
            </div>
            <div>
              <dt>Coverage file</dt>
              <dd>
                {row.storyId ? (
                  <Link className="quiet-link" href={`/stories/${row.storyId}`}>
                    {row.storyTitle ?? "Open story"}
                  </Link>
                ) : (
                  "Ungrouped"
                )}
              </dd>
            </div>
          </dl>
          <p className="method-note">
            Assessments are separate. Iluminar never combines framing,
            ownership, and claim evidence into one bias or credibility score.
          </p>
          <Link className="quiet-link" href="/articles">
            All articles
          </Link>
        </aside>
      </div>
    </div>
  );
}
