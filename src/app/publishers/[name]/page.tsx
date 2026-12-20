import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublisherDiversity } from "@/modules/articles/queries";
import {
  listReaderArticles,
  listReaderPublisherFacets,
} from "@/modules/reader/queries";
import { normalizePublisherName } from "@/modules/sources/identity";
import {
  ArticleCard,
  DataDisclosure,
  EmptyState,
  PublisherMark,
  SectionHeading,
} from "@/components/reader";
import { displayCategory } from "@/lib/presentation";

export const dynamic = "force-dynamic";

function decodeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

type IdentityState = "registered" | "attribution_only" | "unavailable";

const identityLabels: Record<IdentityState, string> = {
  registered: "Registered source identity",
  attribution_only: "Attribution only",
  unavailable: "Identity status unavailable",
};

function countValues(values: (string | null)[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export default async function PublisherProfilePage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const normalizedName = normalizePublisherName(decodeSegment(name));

  let facets: Awaited<ReturnType<typeof listReaderPublisherFacets>>;
  try {
    facets = await listReaderPublisherFacets(100);
  } catch {
    return (
      <div className="reader-page">
        <h1>Publisher profile</h1>
        <EmptyState title="Publisher data is temporarily unavailable">
          The stored article records could not be read. No identity or count is
          estimated or substituted.
        </EmptyState>
      </div>
    );
  }

  const publisher = facets.find(
    (facet) => normalizePublisherName(facet.name) === normalizedName,
  );
  if (!publisher) notFound();

  const totalArticles = facets.reduce(
    (sum, facet) => sum + facet.articleCount,
    0,
  );
  const largestCount = facets[0]?.articleCount ?? 0;
  const share =
    largestCount > 0 ? (publisher.articleCount / largestCount) * 100 : 0;
  const sampleShare =
    totalArticles > 0 ? (publisher.articleCount / totalArticles) * 100 : 0;

  let identity: IdentityState = "unavailable";
  try {
    const diversity = await getPublisherDiversity();
    const isRegistered = diversity.publishers.some(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    const isAttributed = diversity.attributedPublisherNames.some(
      (entry) => normalizePublisherName(entry.name) === normalizedName,
    );
    identity = isRegistered
      ? "registered"
      : isAttributed
        ? "attribution_only"
        : "unavailable";
  } catch {
    identity = "unavailable";
  }

  let articles: Awaited<ReturnType<typeof listReaderArticles>> | null = null;
  try {
    articles = await listReaderArticles({
      search: publisher.name,
      pageSize: 12,
    });
  } catch {
    articles = null;
  }
  const publisherArticles =
    articles?.rows.filter(
      (row) => normalizePublisherName(row.publisherName) === normalizedName,
    ) ?? [];
  const categories = countValues(publisherArticles.map((row) => row.category));
  const languages = countValues(publisherArticles.map((row) => row.language));

  return (
    <div className="reader-page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">News</Link>
        <span aria-hidden="true">/</span>
        <Link href="/publishers">Publishers</Link>
        <span aria-hidden="true">/</span>
        <span>Profile</span>
      </nav>

      <header className="page-intro">
        <p className="eyebrow">Publisher profile</p>
        <h1>{publisher.name}</h1>
        <p>
          Articles attributed to this publisher name in the collected sample.
          Attribution is a delivery-layer observation, not a verified legal
          identity.
        </p>
      </header>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
        aria-labelledby="publisher-summary-heading"
      >
        <div className="flex flex-wrap items-center gap-3">
          <PublisherMark name={publisher.name} />
          <h2 id="publisher-summary-heading" className="text-lg font-bold">
            {publisher.name}
          </h2>
          <span className="signal-chip">{identityLabels[identity]}</span>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="opacity-70">Stored articles</dt>
            <dd className="font-semibold">{publisher.articleCount}</dd>
          </div>
          <div>
            <dt className="opacity-70">Domain</dt>
            <dd className="font-semibold break-all">
              {publisher.domain ?? "Not supplied"}
            </dd>
          </div>
          <div>
            <dt className="opacity-70">Share of sample</dt>
            <dd className="font-semibold">
              {totalArticles > 0 ? `${Math.round(sampleShare)}%` : "No sample"}
            </dd>
          </div>
          <div>
            <dt className="opacity-70">Identity basis</dt>
            <dd className="font-semibold">
              {identity === "registered"
                ? "Name matches a registered source entity"
                : identity === "attribution_only"
                  ? "Provider name, no registered entity match"
                  : "Not determined"}
            </dd>
          </div>
        </dl>
        <span className="publisher-bar" aria-hidden="true">
          <i style={{ width: `${Math.max(share, 4)}%` }} />
        </span>
        <p className="text-xs opacity-70">
          Bar length is proportional to the largest publisher count in the
          sample. It does not measure reach or influence.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link
            className="quiet-link"
            href={`/search?q=${encodeURIComponent(publisher.name)}`}
          >
            Search stored records
          </Link>
          <Link className="quiet-link" href="/articles">
            Article registry
          </Link>
          <Link className="quiet-link" href="/landscape">
            Media landscape
          </Link>
        </div>
      </section>

      {categories.length > 0 || languages.length > 0 ? (
        <section
          className="grid gap-2"
          aria-labelledby="publisher-observation-heading"
        >
          <h2
            id="publisher-observation-heading"
            className="text-base font-bold"
          >
            Observed in the latest records
          </h2>
          <div className="flex flex-wrap gap-2">
            {categories.map(([category, articleCount]) => (
              <span className="category-tag" key={category}>
                {displayCategory(category)} · {articleCount}
              </span>
            ))}
            {languages.map(([language, articleCount]) => (
              <span className="signal-chip" key={language}>
                {language} · {articleCount}
              </span>
            ))}
          </div>
          <p className="text-xs opacity-70">
            Values are derived from up to 12 readable article records returned
            for this name; they are not a full language or topic inventory.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="publisher-articles-heading">
        <SectionHeading
          id="publisher-articles-heading"
          eyebrow={
            articles
              ? `${articles.pagination.total} stored record${articles.pagination.total === 1 ? "" : "s"} matched the name search`
              : "Name search unavailable"
          }
          title="Latest articles"
        />
        {publisherArticles.length > 0 ? (
          <div className="news-grid">
            {publisherArticles.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        ) : (
          <EmptyState title="No readable articles for this publisher">
            {articles
              ? "The stored records returned for this name are not attributed to this exact publisher name, or none have been collected yet."
              : "The article records could not be read. Nothing is estimated or substituted."}
          </EmptyState>
        )}
      </section>

      <DataDisclosure>
        Provider-attributed names are not verified identities. A profile groups
        records by the display name the delivery layer supplied; it is not proof
        that one organization owns every record, and several names may describe
        one publisher. Identity basis compares normalized names against
        registered source entities that have collected articles.
      </DataDisclosure>
    </div>
  );
}
