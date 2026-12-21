import Link from "next/link";
import {
  getReaderStats,
  listReaderArticles,
  listReaderCategoryFacets,
  listReaderPublisherFacets,
  listReaderStories,
} from "@/modules/reader/queries";
import {
  ArticleCard,
  DataDisclosure,
  EmptyState,
  PublisherMark,
  SectionHeading,
  StatTile,
  StoryCard,
} from "@/components/reader";
import { MeterBar, observedSpanMs } from "@/components/reader-charts";
import {
  categoryHref,
  displayCategory,
  formatManilaDate,
  isGenericSection,
  providerDisplayName,
  publisherInitial,
  safeHttpUrl,
} from "@/lib/presentation";

export const dynamic = "force-dynamic";

async function loadHomepage() {
  const [latest, stats, publishers, contrasts, categories] = await Promise.all([
    listReaderArticles({ pageSize: 13 }),
    getReaderStats(),
    listReaderPublisherFacets(8),
    listReaderStories({ limit: 4, minPublishers: 2 }),
    listReaderCategoryFacets(),
  ]);
  const sectionCandidates = categories
    .filter(
      (entry) => !isGenericSection(entry.category) && entry.articleCount >= 2,
    )
    .slice(0, 3);
  const sections = await Promise.all(
    sectionCandidates.map(async (entry) => ({
      ...entry,
      articles: (
        await listReaderArticles({ category: entry.category, pageSize: 3 })
      ).rows,
    })),
  );
  return { latest, stats, publishers, contrasts, sections };
}

const intelligenceLayers = [
  {
    href: "/landscape",
    title: "Media landscape",
    detail:
      "Who is registered, verified, authorized, and actually collecting, with independence kept separate.",
  },
  {
    href: "/coverage",
    title: "Coverage share",
    detail:
      "Observed sample distributions with explicit denominators, never a claim about all Philippine media.",
  },
  {
    href: "/framing",
    title: "Headline & framing",
    detail:
      "Article-level framing assessments, kept apart from factual claim assessment.",
  },
  {
    href: "/ownership",
    title: "Ownership & Conflict Watch",
    detail:
      "Documented relationships and evidence. A relationship is context, not proof of interference.",
  },
  {
    href: "/claims",
    title: "Claim analysis",
    detail:
      "Claims linked to supporting and contradicting evidence with lifecycle states.",
  },
] as const;

export default async function HomePage() {
  let data: Awaited<ReturnType<typeof loadHomepage>>;
  try {
    data = await loadHomepage();
  } catch {
    return (
      <div className="reader-page">
        <h1>Iluminar</h1>
        <EmptyState title="News is temporarily unavailable">
          The collected news records could not be read. Nothing is being
          estimated or filled in. Check the database connection and try again.
        </EmptyState>
        <Link className="btn-reader" href="/articles">
          Open the article registry
        </Link>
      </div>
    );
  }

  const [lead, ...rest] = data.latest.rows;
  const latest = rest.slice(0, 6);
  const leadOriginal = lead ? safeHttpUrl(lead.canonicalUrl) : null;
  const maxContrastSpan = Math.max(
    0,
    ...data.contrasts.map((story) =>
      observedSpanMs(story.earliestPublished, story.latestPublished),
    ),
  );
  const publisherTotal = data.publishers.reduce(
    (sum, publisher) => sum + publisher.articleCount,
    0,
  );
  const largestPublisherCount = data.publishers[0]?.articleCount ?? 0;

  return (
    <div className="reader-page home-page">
      <h1 className="sr-only">Iluminar: Philippine news intelligence</h1>

      {lead ? (
        <section className="home-hero" aria-label="Lead story">
          <article className="lead-card">
            <div className="lead-card-orbit" aria-hidden="true">
              <span>{publisherInitial(lead.publisherName)}</span>
            </div>
            <p className="lead-kicker">
              {lead.category && !isGenericSection(lead.category)
                ? displayCategory(lead.category)
                : "Latest"}{" "}
              ·<span> {lead.publisherName}</span>
            </p>
            <h2 className="lead-title">
              <Link href={`/articles/${lead.id}`}>{lead.title}</Link>
            </h2>
            {lead.permittedExcerpt ? (
              <p className="lead-excerpt">{lead.permittedExcerpt}</p>
            ) : (
              <dl className="lead-facts">
                <div>
                  <dt>Publisher</dt>
                  <dd>{lead.publisherName}</dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>
                    {lead.category
                      ? displayCategory(lead.category)
                      : "Not supplied"}
                  </dd>
                </div>
                <div>
                  <dt>Observed</dt>
                  <dd>
                    {formatManilaDate(lead.publishedAt ?? lead.collectedAt)}
                  </dd>
                </div>
                <div>
                  <dt>Attribution</dt>
                  <dd>
                    {lead.providerKey
                      ? `Via ${providerDisplayName(lead.providerKey)}`
                      : "Publisher feed"}
                  </dd>
                </div>
              </dl>
            )}
            {latest.length > 0 ? (
              <div className="lead-more">
                <p className="lead-more-label">Also in the feed</p>
                <ul>
                  {latest.slice(0, 2).map((article) => (
                    <li key={article.id}>
                      <Link href={`/articles/${article.id}`}>
                        {article.title}
                      </Link>
                      <span>{article.publisherName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="lead-footer">
              <time
                className="lead-time"
                dateTime={(lead.publishedAt ?? lead.collectedAt).toISOString()}
              >
                {formatManilaDate(lead.publishedAt ?? lead.collectedAt)}
              </time>
              <div className="lead-actions">
                <Link className="btn-reader" href={`/articles/${lead.id}`}>
                  Open article
                </Link>
                {leadOriginal ? (
                  <a
                    className="btn-reader-ghost"
                    href={leadOriginal}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open publisher
                  </a>
                ) : null}
              </div>
            </div>
          </article>

          <aside className="home-rail" aria-label="Sample context">
            <div className="rail-panel">
              <SectionHeading eyebrow="Observed now" title="In this sample" />
              <div className="stat-grid">
                <StatTile label="Articles" value={data.stats.articles} />
                <StatTile
                  label="Publishers represented"
                  value={data.stats.publishers}
                />
                <StatTile label="Coverage files" value={data.stats.stories} />
                <StatTile
                  label="Active collection sources"
                  value={data.stats.activeSources}
                />
              </div>
              <DataDisclosure>
                Counts describe stored records from authorized collection at{" "}
                {formatManilaDate(data.stats.latestCollection)}. They are not a
                national coverage estimate.
              </DataDisclosure>
            </div>

            <div className="rail-panel">
              <SectionHeading
                eyebrow="Attribution"
                title="Publishers represented"
              />
              <ul className="publisher-list">
                {data.publishers.map((publisher) => (
                  <li key={publisher.name}>
                    <div className="publisher-list-row">
                      <PublisherMark name={publisher.name} />
                      <span className="publisher-list-name">
                        {publisher.name}
                      </span>
                      <strong>{publisher.articleCount}</strong>
                    </div>
                    <MeterBar
                      share={
                        largestPublisherCount > 0
                          ? (publisher.articleCount / largestPublisherCount) *
                            100
                          : 0
                      }
                    />
                    <span className="distribution-share">
                      {publisher.articleCount} article
                      {publisher.articleCount === 1 ? "" : "s"} ·{" "}
                      {publisherTotal > 0
                        ? `${Math.round(
                            (publisher.articleCount / publisherTotal) * 100,
                          )}% of the represented publishers' stored articles`
                        : "No stored articles"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="method-note">
                Bar length is proportional to the largest publisher count in
                this list. Attribution is the original publisher recorded at
                collection, not the API provider that delivered the record.
              </p>
            </div>
          </aside>
        </section>
      ) : (
        <EmptyState title="No articles have been collected yet">
          Authorized collection must run before the news feed can appear. The
          application never fills this space with invented articles.
        </EmptyState>
      )}

      {latest.length > 0 ? (
        <section aria-labelledby="latest-news">
          <SectionHeading
            id="latest-news"
            eyebrow="Fresh from the feed"
            title="Latest news"
            href="/articles"
          />
          <div className="news-grid">
            {latest.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="contrast-heading">
        <SectionHeading
          id="contrast-heading"
          eyebrow="Coverage comparison"
          title="One story, many voices"
          href="/stories"
          linkLabel="All coverage files"
        />
        {data.contrasts.length > 0 ? (
          <div className="story-grid">
            {data.contrasts.map((story) => (
              <StoryCard
                key={story.id}
                story={story}
                maxSpanMs={maxContrastSpan}
              />
            ))}
          </div>
        ) : (
          <EmptyState title="No multi-publisher stories in this sample yet">
            A story appears here only when the explainable matcher groups
            articles from more than one publisher. Single-publisher coverage
            files remain available under{" "}
            <Link className="quiet-link" href="/stories">
              Stories
            </Link>
            .
          </EmptyState>
        )}
      </section>

      {data.sections.map((section, index) => (
        <section
          key={section.category}
          aria-labelledby={`feed-section-${index}`}
        >
          <SectionHeading
            id={`feed-section-${index}`}
            eyebrow={`${section.articleCount} article${section.articleCount === 1 ? "" : "s"} in this feed category`}
            title={displayCategory(section.category)}
            href={categoryHref(section.category)}
          />
          <div className="news-grid">
            {section.articles.map((article) => (
              <ArticleCard key={article.id} article={article} compact />
            ))}
          </div>
        </section>
      ))}

      <section aria-labelledby="intelligence-heading">
        <SectionHeading
          id="intelligence-heading"
          eyebrow="Separate layers, separate questions"
          title="Explore the intelligence"
        />
        <div className="layer-grid">
          {intelligenceLayers.map((layer) => (
            <Link className="layer-card" href={layer.href} key={layer.href}>
              <strong>{layer.title}</strong>
              <span>{layer.detail}</span>
            </Link>
          ))}
        </div>
      </section>

      <DataDisclosure>
        Iluminar reports on the sources it can lawfully collect. Empty and
        unassessed states are shown as such. Publisher orientation, ownership,
        framing, and claim evidence are never combined into one credibility
        score.
      </DataDisclosure>
    </div>
  );
}
