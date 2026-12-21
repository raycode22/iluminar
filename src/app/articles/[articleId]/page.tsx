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
import {
  getRealArticle,
  getPublisherDiversity,
} from "@/modules/articles/queries";
import { normalizePublisherName } from "@/modules/sources/identity";
import { listProviderProvenanceForArticle } from "@/modules/reader/queries";
import {
  HonestState,
  PublisherMark,
  plainReviewStatus,
} from "@/components/reader";
import { FramingAnalysisControl } from "@/components/framing-analysis-control";
import { LibrarySaveControl } from "@/components/library-save-control";
import { getPageSession } from "@/modules/auth/page-access";
import { FramingAnalysisPanel } from "@/components/framing-analysis";
import { getArticleFramingView } from "@/modules/framing/assessment";
import { listClaimsForContentItem } from "@/modules/claims/record";
import { listEvidenceForContentItem } from "@/modules/evidence/record";
import { RelevanceReviewControls } from "@/components/relevance-review-controls";
import {
  displayCategory,
  formatManilaDate,
  providerDisplayName,
  renderableImageUrl,
  safeHttpUrl,
} from "@/lib/presentation";

export const dynamic = "force-dynamic";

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
  const viewer = await getPageSession();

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

  const [
    revisions,
    duplicateDecisions,
    relevanceReviews,
    providerRecords,
    framingView,
    evidenceRecords,
    claimRecords,
  ] = await Promise.all([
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
    getArticleFramingView(row.article.id),
    listEvidenceForContentItem(row.article.id, 50).catch(() => null),
    listClaimsForContentItem(row.article.id, 50).catch(() => null),
  ]);

  const articleLink = safeHttpUrl(row.article.canonicalUrl);
  const feedLink = safeHttpUrl(row.endpointUrl);
  const image = renderableImageUrl(row.article.imageUrl);
  const observedAt = row.article.publishedAt ?? row.article.collectedAt;
  const relevance = row.article.relevanceClassification;

  let publisherIdentity: "registered" | "attribution_only" | "unavailable" =
    "unavailable";
  try {
    const diversity = await getPublisherDiversity();
    const normalizedName = normalizePublisherName(row.publisherName);
    const isRegistered = diversity.publishers.some(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    const isAttributed = diversity.attributedPublisherNames.some(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    publisherIdentity = isRegistered
      ? "registered"
      : isAttributed
        ? "attribution_only"
        : "unavailable";
  } catch {
    publisherIdentity = "unavailable";
  }

  const publisherIdentityLabel =
    publisherIdentity === "registered"
      ? "Registered source identity"
      : publisherIdentity === "attribution_only"
        ? "Attribution only"
        : "Not resolved";
  const framingState =
    framingView.state === "available"
      ? framingView.latestReview
        ? `Review: ${framingView.latestReview.decision}`
        : "Draft · no review"
      : framingView.state === "not_analyzed"
        ? "Not analyzed"
        : framingView.state === "not_grouped"
          ? "No coverage file"
          : "Unavailable";
  const glanceItems = [
    {
      label: "Philippine relevance",
      value: relevance ? relevance.replaceAll("_", " ") : "Not assessed",
      detail: "Automatic check",
      href: "#relevance-details",
    },
    {
      label: "Framing analysis",
      value: framingState,
      detail: "Automated draft",
      href: "#framing-details",
    },
    {
      label: "Story membership",
      value: row.storyId ? (row.storyTitle ?? "Grouped") : "No coverage file",
      detail: row.storyId ? "Coverage file" : "Not grouped yet",
      href: "#record-details",
    },
    {
      label: "Where it came from",
      value: `${providerRecords.length} provider observation${
        providerRecords.length === 1 ? "" : "s"
      }`,
      detail: row.providerKey
        ? providerDisplayName(row.providerKey)
        : "Publisher feed",
      href: "#provenance-details",
    },
    {
      label: "Publisher name basis",
      value: publisherIdentityLabel,
      detail: row.publisherDomain ?? row.publisherName,
      href: "#record-details",
    },
  ];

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
              <LibrarySaveControl
                kind="article"
                id={row.article.id}
                signedIn={viewer !== null}
                signInNext={`/articles/${row.article.id}`}
              />
            </div>
          </header>

          <nav aria-label="Analysis at a glance">
            <h2 className="text-sm font-bold tracking-wide uppercase opacity-70">
              Analysis at a glance
            </h2>
            <ul className="mt-2 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3 lg:grid-cols-5">
              {glanceItems.map((item) => (
                <li key={item.label}>
                  <Link
                    className="grid h-full gap-1 rounded-xl border border-base-300 bg-base-100 p-3 text-sm hover:border-primary"
                    href={item.href}
                  >
                    <span className="text-xs tracking-wide uppercase opacity-70">
                      {item.label}
                    </span>
                    <strong>{item.value}</strong>
                    <span className="text-xs opacity-60">{item.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <details className="reader-panel" id="record-details" open>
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
                  <dt>Language</dt>
                  <dd>{row.article.language ?? "Not supplied"}</dd>
                </div>
                <div>
                  <dt>Author</dt>
                  <dd>{row.article.author ?? "Not supplied"}</dd>
                </div>
                <div>
                  <dt>Publisher identity basis</dt>
                  <dd>{publisherIdentityLabel}</dd>
                </div>
                <div>
                  <dt>Story membership</dt>
                  <dd>
                    {row.storyId ? (
                      <Link
                        className="quiet-link"
                        href={`/stories/${row.storyId}`}
                      >
                        {row.storyTitle ?? "Coverage file"}
                      </Link>
                    ) : (
                      "No coverage file yet"
                    )}
                  </dd>
                </div>
              </dl>
              <p className="method-note">
                A publisher name shown here comes from the original provider
                observation when one exists. The API provider is a delivery
                channel, not the publisher.
              </p>
              <details className="reader-subpanel">
                <summary>Technical record</summary>
                <dl className="coverage-count-list">
                  <div>
                    <dt>Collection endpoint</dt>
                    <dd>{feedLink ?? "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>Acquisition method</dt>
                    <dd>{row.article.acquisitionMethod}</dd>
                  </div>
                  <div>
                    <dt>Extraction version</dt>
                    <dd>{row.article.extractionVersion}</dd>
                  </div>
                  <div>
                    <dt>Relevance classifier version</dt>
                    <dd>
                      {row.article.relevanceClassifierVersion ?? "Not assessed"}
                    </dd>
                  </div>
                </dl>
              </details>
            </div>
          </details>

          <details className="reader-panel" id="framing-details" open>
            <summary>Framing, claims, and evidence</summary>
            <div className="reader-panel-body">
              <h3 className="reader-panel-subheading">Article framing</h3>
              <FramingAnalysisPanel view={framingView} />
              <FramingAnalysisControl
                articleId={row.article.id}
                hasAssessment={framingView.state === "available"}
                disabledReason={
                  framingView.state === "not_grouped"
                    ? "Group this article into a story before running a framing assessment."
                    : undefined
                }
              />
              <p className="method-note">
                Framing is kept separate from publisher orientation and from
                factual claim assessment. See the{" "}
                <Link className="quiet-link" href="/framing">
                  framing matrix
                </Link>
                .
              </p>
              <h3 className="reader-panel-subheading">Claims and evidence</h3>
              {evidenceRecords === null || claimRecords === null ? (
                <HonestState title="Claims and evidence: unavailable">
                  The stored records could not be read. Nothing is estimated.
                </HonestState>
              ) : evidenceRecords.length === 0 && claimRecords.length === 0 ? (
                <HonestState title="Claims and evidence: not linked">
                  No evidence or claim has been recorded for this article yet. A
                  claim is a statement to be checked, not a verified fact. See{" "}
                  <Link className="quiet-link" href="/claims">
                    claim analysis
                  </Link>
                  .
                </HonestState>
              ) : (
                <div className="grid gap-3">
                  <p className="method-note m-0">
                    {evidenceRecords.length} evidence record
                    {evidenceRecords.length === 1 ? "" : "s"} ·{" "}
                    {claimRecords.length} claim
                    {claimRecords.length === 1 ? "" : "s"} in the stored sample
                  </p>
                  <div>
                    <h4>Where the information came from</h4>
                    {evidenceRecords.length === 0 ? (
                      <p className="method-note">No evidence records.</p>
                    ) : (
                      <ul className="evidence-list">
                        {evidenceRecords.map((item) => {
                          const link = safeHttpUrl(item.sourceUrl);
                          return (
                            <li key={item.id}>
                              <strong>
                                {item.evidenceType.replaceAll("_", " ")}
                              </strong>
                              <p>
                                {link ? (
                                  <a
                                    className="quiet-link"
                                    href={link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    Source: {new URL(link).hostname}
                                  </a>
                                ) : (
                                  "Source link unavailable"
                                )}{" "}
                                ·{" "}
                                <span className="signal-chip">
                                  {plainReviewStatus(item.reviewStatus)}
                                </span>
                              </p>
                              {item.permittedExcerpt ? (
                                <p>{item.permittedExcerpt}</p>
                              ) : null}
                              <p>Recorded {formatManilaDate(item.createdAt)}</p>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h4>AI-assisted analysis: claims</h4>
                    {claimRecords.length === 0 ? (
                      <p className="method-note">No claims recorded.</p>
                    ) : (
                      <ul className="evidence-list">
                        {claimRecords.map((claim) => (
                          <li key={claim.id}>
                            <strong>{claim.normalizedClaim}</strong>
                            <p>
                              <span className="signal-chip">
                                {plainReviewStatus(claim.reviewStatus)}
                              </span>{" "}
                              · Recorded {formatManilaDate(claim.createdAt)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              <h3 className="reader-panel-subheading" id="relevance-details">
                Philippine relevance
              </h3>
              <dl className="coverage-count-list">
                <div>
                  <dt>Classification</dt>
                  <dd>{relevance?.replaceAll("_", " ") ?? "Not assessed"}</dd>
                </div>
                <div>
                  <dt>Automatic relevance confidence</dt>
                  <dd>
                    {row.article.relevanceConfidence !== null
                      ? `${row.article.relevanceConfidence}% (not a truth score)`
                      : "Not scored"}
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
              <h4>Human review decisions</h4>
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
                        {review.reviewerLabel}
                      </p>
                      <p>{review.rationale}</p>
                      <details className="reader-subpanel">
                        <summary>Technical record</summary>
                        <p>
                          Review method version: {review.methodologyVersion}
                        </p>
                      </details>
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

          <details className="reader-panel" id="provenance-details">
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
                        · status {record.disposition.replaceAll("_", " ")} ·{" "}
                        {formatManilaDate(record.fetchedAt)}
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

              <details className="reader-subpanel">
                <summary>Technical record</summary>
                <h3 className="reader-panel-subheading">Record fingerprint</h3>
                <p className="fingerprint">{row.article.fingerprint}</p>
              </details>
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
                  "No coverage file yet"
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
