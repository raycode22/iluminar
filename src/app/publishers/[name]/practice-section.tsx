import { getPublisherPracticeView } from "@/modules/practice/assessment";
import { formatManilaDate } from "@/lib/presentation";

/**
 * Editorial-practice profile section for a publisher page, kept visually and
 * semantically separate from orientation. Only reviewed rows are findings.
 */
export async function PublisherPracticeSection({
  subjectEntityId,
}: {
  subjectEntityId: string | null;
}) {
  const view = subjectEntityId
    ? await getPublisherPracticeView(subjectEntityId).catch(() => null)
    : null;

  return (
    <section
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-5"
      aria-labelledby="publisher-practice-heading"
    >
      <h2 id="publisher-practice-heading" className="text-base font-bold">
        Editorial practice
      </h2>
      <p className="m-0 text-xs opacity-70">
        A separate profile from orientation. Verification and transparency,
        reporting-versus-opinion separation, and advocacy or partisanship are
        assessed as distinct dimensions and are never combined into one
        credibility score. Each dimension is descriptive and time-bound.
      </p>
      {!subjectEntityId ? (
        <p className="m-0 rounded-xl border border-dashed border-base-300 p-3 text-sm">
          No publisher entity is linked, so no editorial-practice assessment can
          be shown. The orientation section does not stand in for practice.
        </p>
      ) : !view ? (
        <p className="m-0 rounded-xl border border-dashed border-base-300 p-3 text-sm">
          Editorial-practice records are temporarily unavailable. Nothing is
          estimated or substituted.
        </p>
      ) : (
        <div className="grid gap-3">
          {view.dimensions.map((dimension) => (
            <article
              className="grid gap-1 rounded-xl border border-base-300 p-3"
              key={dimension.dimension}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">{dimension.label}</strong>
                <span className="badge badge-ghost badge-sm">
                  {dimension.state === "reviewed"
                    ? "Reviewed"
                    : dimension.state === "under_review"
                      ? "Being examined"
                      : "Not enough information yet"}
                </span>
              </div>
              {dimension.reviewed.length === 0 ? (
                <p className="m-0 text-xs opacity-70">
                  No reviewed assessment for this dimension.
                </p>
              ) : (
                dimension.reviewed.slice(0, 3).map((row) => (
                  <p className="m-0 text-sm" key={row.id}>
                    <strong>{row.ratingLabel ?? row.rating}</strong> ·{" "}
                    {row.scope} · confidence {row.confidence ?? "not scored"} ·
                    assessed {formatManilaDate(row.assessedAt)}
                    <span className="block text-xs opacity-70">
                      {row.rationale}
                    </span>
                  </p>
                ))
              )}
              {dimension.underReview.length > 0 ? (
                <p className="m-0 text-xs opacity-70">
                  {dimension.underReview.length} under-review record
                  {dimension.underReview.length === 1 ? "" : "s"} not shown as
                  findings.
                </p>
              ) : null}
            </article>
          ))}
          <p className="m-0 text-xs opacity-70">{view.separation}</p>
        </div>
      )}
    </section>
  );
}
