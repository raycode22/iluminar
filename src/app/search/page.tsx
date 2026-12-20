import Link from "next/link";
import {
  listReaderArticles,
  searchReaderStories,
} from "@/modules/reader/queries";
import { PageIntro } from "@/components/analysis-components";
import {
  ArticleCard,
  DataDisclosure,
  EmptyState,
  SectionHeading,
} from "@/components/reader";
import { formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const search = q?.trim().slice(0, 200) ?? "";

  let articles: Awaited<ReturnType<typeof listReaderArticles>> | null = null;
  let stories: Awaited<ReturnType<typeof searchReaderStories>> = [];
  let failed = false;
  if (search) {
    try {
      [articles, stories] = await Promise.all([
        listReaderArticles({ search, pageSize: 20 }),
        searchReaderStories(search, 6),
      ]);
    } catch {
      failed = true;
    }
  }

  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Find"
        title="Search"
        description="Search stored headlines, permitted excerpts, URLs, and publisher names. Iluminar does not query an external search engine or fetch the open web."
      />
      <form className="search-form" role="search" action="/search">
        <label className="sr-only" htmlFor="search-query">
          Search news
        </label>
        <input
          className="input input-bordered"
          id="search-query"
          name="q"
          type="search"
          defaultValue={search}
          placeholder="Headline, publisher, or topic"
        />
        <button className="btn-reader" type="submit">
          Search
        </button>
      </form>

      {failed ? (
        <EmptyState title="Search is temporarily unavailable">
          The stored records could not be read. No external results are
          substituted.
        </EmptyState>
      ) : null}

      {!search ? (
        <EmptyState title="Search the collected sample">
          Results come only from persisted articles and story files. Try a
          publisher name, a place, or a word from a headline.
        </EmptyState>
      ) : null}

      {search && articles ? (
        <>
          <section aria-labelledby="article-results">
            <SectionHeading
              id="article-results"
              eyebrow={`${articles.pagination.total} article result${articles.pagination.total === 1 ? "" : "s"} for “${search}”`}
              title="Articles"
            />
            {articles.rows.length === 0 ? (
              <EmptyState title="No articles match">
                Try a shorter term or browse{" "}
                <Link className="quiet-link" href="/categories">
                  categories
                </Link>
                .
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
                eyebrow={`${stories.length} story file${stories.length === 1 ? "" : "s"}`}
                title="Stories"
              />
              <ul className="evidence-list">
                {stories.map((story) => (
                  <li key={story.id}>
                    <Link href={`/stories/${story.id}`}>{story.title}</Link>
                    <p>
                      Review status {story.reviewStatus.replaceAll("_", " ")} ·{" "}
                      {formatManilaDate(story.updatedAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      <DataDisclosure>
        Search covers the persisted monitored sample only. An empty result does
        not mean the story does not exist elsewhere.
      </DataDisclosure>
    </div>
  );
}
