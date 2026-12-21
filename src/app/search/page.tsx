import Link from "next/link";
import {
  listReaderArticles,
  listReaderCategoryFacets,
  searchReaderStories,
} from "@/modules/reader/queries";
import { PageIntro } from "@/components/analysis-components";
import {
  ArticleCard,
  DataDisclosure,
  EmptyState,
  SectionHeading,
  plainReviewStatus,
} from "@/components/reader";
import { displayCategory, formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

type SearchValues = {
  q?: string;
  category?: string;
  from?: string;
  to?: string;
};

function searchHref(values: SearchValues, page?: number) {
  const params = new URLSearchParams();
  if (values.q) params.set("q", values.q);
  if (values.category) params.set("category", values.category);
  if (values.from) params.set("from", values.from);
  if (values.to) params.set("to", values.to);
  if (page && page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/search?${query}` : "/search";
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchValues & { page?: string }>;
}) {
  const params = await searchParams;
  const values: SearchValues = {
    q: params.q?.trim().slice(0, 200) || undefined,
    category: params.category?.trim().slice(0, 200) || undefined,
    from:
      params.from && datePattern.test(params.from) ? params.from : undefined,
    to: params.to && datePattern.test(params.to) ? params.to : undefined,
  };
  const search = values.q ?? "";
  const page = Math.max(
    1,
    Math.min(1000, Number.parseInt(params.page ?? "1", 10) || 1),
  );
  const hasFilters = Boolean(
    values.q || values.category || values.from || values.to,
  );

  let categories: Awaited<ReturnType<typeof listReaderCategoryFacets>> = [];
  try {
    categories = await listReaderCategoryFacets();
  } catch {
    categories = [];
  }

  let articles: Awaited<ReturnType<typeof listReaderArticles>> | null = null;
  let stories: Awaited<ReturnType<typeof searchReaderStories>> = [];
  let failed = false;
  if (hasFilters) {
    try {
      [articles, stories] = await Promise.all([
        listReaderArticles({
          search: values.q,
          category: values.category,
          publishedFrom: values.from
            ? new Date(`${values.from}T00:00:00`).toISOString()
            : undefined,
          publishedTo: values.to
            ? new Date(`${values.to}T23:59:59.999`).toISOString()
            : undefined,
          page,
          pageSize: 20,
        }),
        search ? searchReaderStories(search, 6) : Promise.resolve([]),
      ]);
    } catch {
      failed = true;
    }
  }

  const activeFilters = [
    values.q ? { key: "q" as const, label: `Query: ${values.q}` } : null,
    values.category
      ? {
          key: "category" as const,
          label: `Category: ${displayCategory(values.category)}`,
        }
      : null,
    values.from
      ? { key: "from" as const, label: `From: ${values.from}` }
      : null,
    values.to ? { key: "to" as const, label: `To: ${values.to}` } : null,
  ].filter((entry) => entry !== null);

  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Find"
        title="Search"
        description="Search stored headlines, permitted excerpts, URLs, and publisher names. Iluminar does not query an external search engine or fetch the open web."
      />
      <form
        className="reader-filter-bar"
        role="search"
        action="/search"
        aria-label="Search and filter stored articles"
      >
        <label>
          <span className="sr-only" id="search-query-label">
            Search news
          </span>
          <input
            className="input input-bordered"
            id="search-query"
            aria-labelledby="search-query-label"
            name="q"
            type="search"
            defaultValue={search}
            placeholder="Headline, publisher, or topic"
          />
        </label>
        <label>
          Category
          <select
            className="select select-bordered"
            name="category"
            defaultValue={values.category ?? ""}
          >
            <option value="">All categories</option>
            {categories.map((entry) => (
              <option key={entry.category} value={entry.category}>
                {displayCategory(entry.category)} ({entry.articleCount}{" "}
                observed)
              </option>
            ))}
          </select>
        </label>
        <label>
          Published from
          <input
            className="input input-bordered"
            name="from"
            type="date"
            defaultValue={values.from ?? ""}
          />
        </label>
        <label>
          Published to
          <input
            className="input input-bordered"
            name="to"
            type="date"
            defaultValue={values.to ?? ""}
          />
        </label>
        <button className="btn-reader" type="submit">
          Apply filters
        </button>
      </form>

      {activeFilters.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Active filters"
        >
          <span className="text-xs font-bold tracking-wide uppercase opacity-70">
            Active filters
          </span>
          {activeFilters.map((filter) => (
            <span className="signal-chip" key={filter.key}>
              {filter.label}{" "}
              <Link
                className="quiet-link"
                href={searchHref({ ...values, [filter.key]: undefined })}
                aria-label={`Remove filter ${filter.label}`}
              >
                ×
              </Link>
            </span>
          ))}
          <Link className="quiet-link" href="/search">
            Clear all
          </Link>
        </div>
      ) : null}

      {failed ? (
        <EmptyState title="Search is temporarily unavailable">
          The stored records could not be read. No external results are
          substituted.
        </EmptyState>
      ) : null}

      {!hasFilters ? (
        <EmptyState title="Search the collected sample">
          Results come only from stored articles and coverage files. Try a
          publisher name, a place, or a word from a headline. Category and date
          filters also work without a query.
        </EmptyState>
      ) : null}

      {hasFilters && articles ? (
        <>
          <section aria-labelledby="article-results">
            <SectionHeading
              id="article-results"
              eyebrow={`${articles.pagination.total} article result${
                articles.pagination.total === 1 ? "" : "s"
              } in the observed sample${
                search ? ` for “${search}”` : " for these filters"
              }`}
              title="Articles"
            />
            {articles.rows.length === 0 ? (
              <EmptyState title="No articles match">
                Try a shorter term, remove a filter, or browse{" "}
                <Link className="quiet-link" href="/categories">
                  categories
                </Link>
                .{" "}
                <Link className="quiet-link" href="/search">
                  Clear all filters
                </Link>
              </EmptyState>
            ) : (
              <div className="news-grid">
                {articles.rows.map((article) => (
                  <ArticleCard key={article.id} article={article} />
                ))}
              </div>
            )}
          </section>

          {stories.length > 0 ? (
            <section aria-labelledby="story-results">
              <SectionHeading
                id="story-results"
                eyebrow={`${stories.length} coverage file${
                  stories.length === 1 ? "" : "s"
                } in the observed sample matching the query text`}
                title="Stories"
              />
              <ul className="evidence-list">
                {stories.map((story) => (
                  <li key={story.id}>
                    <Link href={`/stories/${story.id}`}>{story.title}</Link>
                    <p>
                      Review status {plainReviewStatus(story.reviewStatus)} ·{" "}
                      {formatManilaDate(story.updatedAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {articles.pagination.totalPages > 1 ? (
            <nav className="reader-pagination" aria-label="Search result pages">
              <p aria-live="polite">
                Page {articles.pagination.page} of{" "}
                {articles.pagination.totalPages} · {articles.pagination.total}{" "}
                article
                {articles.pagination.total === 1 ? "" : "s"} in the observed
                sample
              </p>
              <div className="reader-pagination-controls">
                {articles.pagination.page > 1 ? (
                  <Link
                    className="btn btn-outline btn-sm"
                    href={searchHref(values, articles.pagination.page - 1)}
                  >
                    Previous
                  </Link>
                ) : (
                  <span className="btn btn-outline btn-sm opacity-50">
                    Previous
                  </span>
                )}
                {articles.pagination.page < articles.pagination.totalPages ? (
                  <Link
                    className="btn btn-outline btn-sm"
                    href={searchHref(values, articles.pagination.page + 1)}
                  >
                    Next
                  </Link>
                ) : (
                  <span className="btn btn-outline btn-sm opacity-50">
                    Next
                  </span>
                )}
              </div>
            </nav>
          ) : null}
        </>
      ) : null}

      <DataDisclosure>
        Search and filters cover the stored monitored sample only. Counts are
        observed stored records, not estimates of national coverage. An empty
        result does not mean the story does not exist elsewhere. Date filters
        include the whole end date.
      </DataDisclosure>
    </div>
  );
}
