import Link from "next/link";
import { listReaderStories } from "@/modules/reader/queries";
import { listReviewCandidates } from "@/modules/articles/queries";
import { EmptyState, SectionHeading, StoryCard } from "@/components/reader";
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

  return (
    <>
      <form className="search-form" role="search" action="/stories">
        <label className="sr-only" htmlFor="story-search">
          Search story files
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
              ? `${stories.length} matching story file${stories.length === 1 ? "" : "s"}`
              : `${stories.length} story file${stories.length === 1 ? "" : "s"}`
          }
          title={search ? `Stories matching “${search}”` : "Latest story files"}
          href={search ? "/stories" : undefined}
          linkLabel="Clear search"
        />
        {stories.length === 0 ? (
          <EmptyState title="No story files match">
            {search
              ? "Try a different headline term. Story files are grouped from persisted articles only."
              : "Stories are created when ingested articles are grouped by the explainable matcher."}
          </EmptyState>
        ) : (
          <div className="story-grid">
            {stories.map((story) => (
              <StoryCard key={story.id} story={story} />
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
            available inside each story file.
          </EmptyState>
        ) : (
          <ul className="evidence-list">
            {candidates.map((candidate) => (
              <li key={candidate.candidateId}>
                <Link href={`/articles/${candidate.contentItemId}`}>
                  {candidate.articleTitle}
                </Link>
                <p>
                  Candidate for <strong>{candidate.storyTitle}</strong> · score{" "}
                  {candidate.score} · {candidate.rationale} · method{" "}
                  {candidate.methodVersion} ·{" "}
                  {formatManilaDate(candidate.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
