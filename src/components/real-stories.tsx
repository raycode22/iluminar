import Link from "next/link";
import {
  listRealStories,
  listReviewCandidates,
} from "@/modules/articles/queries";

function format(value: Date | string | null) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}

export async function RealStories() {
  let stories: Awaited<ReturnType<typeof listRealStories>>;
  let candidates: Awaited<ReturnType<typeof listReviewCandidates>>;
  try {
    [stories, candidates] = await Promise.all([
      listRealStories(),
      listReviewCandidates(),
    ]);
  } catch {
    return (
      <section className="analysis-panel card bg-base-100" role="region">
        <div className="card-body">
          <h3>Ingested stories</h3>
          <p className="registry-message registry-error" role="alert">
            Real story data is temporarily unavailable. The synthetic
            demonstration below is unaffected.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      className="analysis-panel card bg-base-100"
      aria-label="Ingested stories"
    >
      <div className="card-body">
        <h3>Ingested stories</h3>
        <p>
          Real records only. A story is an explainable grouping of articles
          about a developing event; it is not a verified event identity.
        </p>
        {stories.length === 0 ? (
          <p role="status">
            No real stories exist yet. Stories are created when ingested
            articles are grouped by the explainable matcher.
          </p>
        ) : (
          <ul className="story-list">
            {stories.map(
              ({
                story,
                itemCount,
                publisherCount,
                earliestPublished,
                latestPublished,
              }) => (
                <li key={story.id} id={story.id}>
                  <Link href={`/stories/${story.id}`}>
                    <strong>{story.title}</strong>
                  </Link>
                  <p className="table-secondary">
                    {itemCount} items · {publisherCount} publisher endpoints ·
                    method {story.methodVersion} · review {story.reviewStatus}
                  </p>
                  <p className="table-secondary">
                    Observed {format(earliestPublished)} to{" "}
                    {format(latestPublished)} (PHT display)
                  </p>
                </li>
              ),
            )}
          </ul>
        )}
        <h4>Matches awaiting human review</h4>
        {candidates.length === 0 ? (
          <p>No uncertain story matches are awaiting review.</p>
        ) : (
          <ul className="story-list">
            {candidates.map((candidate) => (
              <li key={candidate.candidateId}>
                <Link href={`/articles/${candidate.contentItemId}`}>
                  {candidate.articleTitle}
                </Link>{" "}
                → {candidate.storyTitle}
                <p className="table-secondary">
                  Score {candidate.score} · {candidate.rationale} · method{" "}
                  {candidate.methodVersion}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
