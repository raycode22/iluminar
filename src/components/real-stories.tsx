import Link from "next/link";
import { listReaderStories } from "@/modules/reader/queries";
import { listReviewCandidates } from "@/modules/articles/queries";
import { EmptyState, SectionHeading, StoryCard } from "@/components/reader";
import { observedSpanMs } from "@/components/reader-charts";
import { formatManilaDate } from "@/lib/presentation";

export async function RealStories({ search = "" }: { search?: string }) {
  let stories: Awaited<ReturnType<typeof listReaderStories>>;
  let candidates: Awaited<ReturnType<typeof listReviewCandidates>>;
  try {
    [stories, candidates] = await Promise.all([
      listReaderStories({ limit: 100, search }),
      listReviewCandidates(),
    ]);
  } catch {
    return (
      <EmptyState title="Story data is temporarily unavailable">
        The story records could not be read. No estimated or synthetic values
        are substituted.
      </EmptyState>
    );
  }

  const maxSpanMs = Math.max(
    0,
    ...stories.map((story) =>
      observedSpanMs(story.earliestPublished, story.latestPublished),
    ),
  );

  return (
    <>
      <form className="search-form" role="search" action="/stories">
        <label className="sr-only" htmlFor="story-search">
          Search coverage files
        </label>
        <input
          className="input input-bordered"
          id="story-search"
          name="q"
          type="search"
          defaultValue={search}
          placeholder="Search story headlines"
        />
        <button className="btn-reader" type="submit">
          Search
        </button>
      </form>

      <section aria-labelledby="story-files-heading">
        <SectionHeading
          id="story-files-heading"
          eyebrow={
            search
              ? `${stories.length} matching coverage file${stories.length === 1 ? "" : "s"}`
              : `${stories.length} coverage file${stories.length === 1 ? "" : "s"}`
          }
          title={
            search ? `Stories matching “${search}”` : "Latest coverage files"
          }
          href={search ? "/stories" : undefined}
          linkLabel="Clear search"
        />
        {stories.length === 0 ? (
          <EmptyState title="No coverage files match">
            {search
              ? "Try a different headline term. Coverage files are grouped from stored articles only."
              : "Stories are created when ingested articles are grouped by the explainable matcher."}
          </EmptyState>
        ) : (
          <div className="story-grid">
            {stories.map((story) => (
              <StoryCard key={story.id} story={story} maxSpanMs={maxSpanMs} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="review-candidates-heading">
        <SectionHeading
          id="review-candidates-heading"
          eyebrow="Uncertain matches"
          title="Awaiting review"
        />
        {candidates.length === 0 ? (
          <EmptyState title="No uncertain story matches">
            Every automatic grouping decision so far is either confidently
            matched or below the review band. Manual corrections remain
            available inside each coverage file.
          </EmptyState>
        ) : (
          <ul className="evidence-list">
            {candidates.map((candidate) => (
              <li key={candidate.candidateId}>
                <Link href={`/articles/${candidate.contentItemId}`}>
                  {candidate.articleTitle}
                </Link>
                <p>
                  Possible match for <strong>{candidate.storyTitle}</strong> ·{" "}
                  {formatManilaDate(candidate.createdAt)}
                </p>
                <p>{candidate.rationale}</p>
                <details className="reader-subpanel">
                  <summary>Technical record</summary>
                  <p>
                    Match score {candidate.score} of 100 · matching method{" "}
                    {candidate.methodVersion} · candidate{" "}
                    {candidate.candidateId}
                  </p>
                </details>
                <p className="method-note">
                  A candidate is a proposal for review, not a confirmed match.
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
