import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  displayCategory,
  formatManilaDate,
  headlineSignals,
  isGenericSection,
  publisherInitial,
  renderableImageUrl,
  safeHttpUrl,
  sharedHeadlineTerms,
} from "@/lib/presentation";
import { ObservedActivitySpan } from "@/components/reader-charts";

export type ReaderStorySummary = {
  id: string;
  title: string;
  summary: string | null;
  reviewStatus: string;
  methodVersion: string;
  updatedAt: Date;
  itemCount: number;
  publisherCount: number;
  earliestPublished: Date | null;
  latestPublished: Date | null;
  latestTitle: string | null;
  latestExcerpt: string | null;
};

export function PublisherMark({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  return (
    <span className={`publisher-mark ${className}`.trim()} aria-hidden="true">
      {publisherInitial(name)}
    </span>
  );
}

export function plainReviewStatus(value: string): string {
  const labels: Record<string, string> = {
    draft: "Draft",
    under_review: "Being examined",
    reviewed: "Reviewed",
    disputed: "Disputed",
    corrected: "Corrected",
    superseded: "Updated assessment",
    pending: "Being examined",
    approved: "Reviewed",
    rejected: "Not accepted",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

export function CategoryTag({ category }: { category: string | null }) {
  if (!category || isGenericSection(category)) return null;
  return <span className="category-tag">{displayCategory(category)}</span>;
}

const relevanceLabels: Record<string, string> = {
  confirmed: "Philippine relevance: confirmed",
  probable: "Philippine relevance: probable",
  uncertain: "Philippine relevance: uncertain",
  not_relevant: "Outside Philippine relevance",
};

export function RelevanceTag({
  classification,
}: {
  classification: string | null;
}) {
  if (!classification) return null;
  return (
    <span className={`relevance-tag relevance-${classification}`}>
      {relevanceLabels[classification] ?? classification.replaceAll("_", " ")}
    </span>
  );
}

export type ArticleCardData = {
  id: string;
  title: string;
  canonicalUrl: string;
  publishedAt: Date | string | null;
  collectedAt: Date | string;
  permittedExcerpt: string | null;
  category: string | null;
  imageUrl: string | null;
  publisherName: string;
  relevanceClassification: string | null;
  storyId: string | null;
};

function ArticleMedia({ article }: { article: ArticleCardData }) {
  const image = renderableImageUrl(article.imageUrl);
  return (
    <div className="news-card-media">
      {image ? (
        <Image
          src={image}
          alt=""
          fill
          sizes="(max-width: 700px) 100vw, 380px"
          unoptimized
        />
      ) : (
        <div className="news-card-fallback" aria-hidden="true">
          <span>{publisherInitial(article.publisherName)}</span>
          <i />
        </div>
      )}
      <CategoryTag category={article.category} />
    </div>
  );
}

export function ArticleCard({
  article,
  compact = false,
}: {
  article: ArticleCardData;
  compact?: boolean;
}) {
  const original = safeHttpUrl(article.canonicalUrl);
  return (
    <article className={`news-card${compact ? " news-card-compact" : ""}`}>
      <ArticleMedia article={article} />
      <div className="news-card-body">
        <p className="news-card-kicker">
          <PublisherMark name={article.publisherName} />
          <span className="news-card-publisher">{article.publisherName}</span>
          <span aria-hidden="true">·</span>
          <time
            dateTime={new Date(
              article.publishedAt ?? article.collectedAt,
            ).toISOString()}
          >
            {formatManilaDate(
              article.publishedAt ?? article.collectedAt,
              "date",
            )}
          </time>
        </p>
        <h3>
          <Link href={`/articles/${article.id}`}>{article.title}</Link>
        </h3>
        {!compact && article.permittedExcerpt ? (
          <p className="news-card-excerpt">{article.permittedExcerpt}</p>
        ) : null}
        <div className="news-card-footer">
          {article.storyId ? (
            <Link className="quiet-link" href={`/stories/${article.storyId}`}>
              Coverage file
            </Link>
          ) : (
            <span className="quiet-text">No coverage file yet</span>
          )}
          <RelevanceTag classification={article.relevanceClassification} />
          {original ? (
            <a
              className="quiet-link"
              href={original}
              target="_blank"
              rel="noopener noreferrer"
            >
              Original
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function StoryCard({
  story,
  maxSpanMs,
}: {
  story: ReaderStorySummary;
  maxSpanMs?: number;
}) {
  return (
    <article className="story-card">
      <div className="story-card-topline">
        <span className="story-card-publishers">
          {story.publisherCount === 1
            ? "1 publisher"
            : `${story.publisherCount} publishers`}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {story.itemCount === 1 ? "1 article" : `${story.itemCount} articles`}
        </span>
        <span className="story-card-review">
          {plainReviewStatus(story.reviewStatus)}
        </span>
      </div>
      <h3>
        <Link href={`/stories/${story.id}`}>
          {story.latestTitle ?? story.title}
        </Link>
      </h3>
      {story.latestExcerpt || story.summary ? (
        <p className="story-card-excerpt">
          {story.latestExcerpt ?? story.summary}
        </p>
      ) : null}
      <ObservedActivitySpan
        earliest={story.earliestPublished}
        latest={story.latestPublished}
        itemCount={story.itemCount}
        maxSpanMs={maxSpanMs}
      />
    </article>
  );
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  href,
  linkLabel = "View all",
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h2 id={id}>{title}</h2>
      </div>
      {href ? (
        <Link className="section-heading-link" href={href}>
          {linkLabel}
        </Link>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="reader-empty" role="status">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

export function DataDisclosure({ children }: { children: ReactNode }) {
  return (
    <p className="data-disclosure">
      <span className="data-disclosure-dot" aria-hidden="true" />
      {children}
    </p>
  );
}

export function StatTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail?: string;
}) {
  return (
    <div className="stat-tile">
      <span className="stat-tile-value">{value}</span>
      <span className="stat-tile-label">{label}</span>
      {detail ? <span className="stat-tile-detail">{detail}</span> : null}
    </div>
  );
}

export function HonestState({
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

/**
 * Lexical headline observations shared by the real story file and the
 * synthetic demonstration. Nothing here is interpreted as bias or intent.
 */
export function HeadlineComparison({
  headlines,
  intro,
}: {
  headlines: { key: string; title: string; publisherName: string }[];
  intro?: string;
}) {
  const sharedTerms = sharedHeadlineTerms(headlines.map((row) => row.title));
  return (
    <div className="reader-panel-body">
      <p className="reader-panel-intro">
        {intro ??
          "Automatic observations about the headlines themselves. Length, punctuation, quotations, and numbers are counted, not interpreted. They are not findings of bias or intent."}
      </p>
      {sharedTerms.length > 0 ? (
        <div>
          <p className="eyebrow">Distinctive terms shared across headlines</p>
          <div className="shared-terms">
            {sharedTerms.map((term) => (
              <span className="shared-term" key={term}>
                {term}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div className="headline-compare">
        {headlines.map((row) => {
          const signals = headlineSignals(row.title);
          return (
            <div className="headline-row" key={row.key}>
              <h4>{row.title}</h4>
              <p className="method-note">{row.publisherName}</p>
              <div className="signal-chips">
                <span className="signal-chip">{signals.wordCount} words</span>
                {signals.isQuestion ? (
                  <span className="signal-chip">Question form</span>
                ) : null}
                {signals.isExclamation ? (
                  <span className="signal-chip">Exclamation</span>
                ) : null}
                {signals.quotedPhrases.map((phrase) => (
                  <span className="signal-chip" key={phrase}>
                    Quote: {phrase}
                  </span>
                ))}
                {signals.numbers.map((number) => (
                  <span className="signal-chip" key={number}>
                    Number: {number}
                  </span>
                ))}
                <span className="signal-chip">
                  Opens: {signals.firstWords}…
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {headlines.length < 2 ? (
        <HonestState title="Comparison needs more than one publisher">
          Only one article is grouped into this story in the monitored sample.
          Emphasis and narrative differences are not inferred from a single
          headline.
        </HonestState>
      ) : null}
    </div>
  );
}
