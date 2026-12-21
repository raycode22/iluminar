import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getRealStory } from "@/modules/articles/queries";
import {
  HeadlineComparison,
  HonestState,
  PublisherMark,
  plainReviewStatus,
} from "@/components/reader";
import {
  DistributionChart,
  ObservedPosition,
} from "@/components/reader-charts";
import { StoryCorrectionControls } from "@/components/story-correction-controls";
import { LibrarySaveControl } from "@/components/library-save-control";
import { getPageSession } from "@/modules/auth/page-access";
import { formatManilaDate, safeHttpUrl } from "@/lib/presentation";

export const dynamic = "force-dynamic";

export default async function StoryComparisonPage({
  params,
}: {
  params: Promise<{ storyId: string }>;
}) {
  const parsed = z
    .string()
    .uuid()
    .safeParse((await params).storyId);
  if (!parsed.success) notFound();
  const viewer = await getPageSession();

  let result: Awaited<ReturnType<typeof getRealStory>>;
  try {
    result = await getRealStory(parsed.data);
  } catch {
    return (
      <div className="article-shell">
        <h1>Story coverage</h1>
        <HonestState title="Story data is temporarily unavailable">
          The record could not be read. No estimated or synthetic figures are
          substituted.
        </HonestState>
      </div>
    );
  }
  if (!result) notFound();

  const publishers = new Set(result.items.map((item) => item.publisherName));
  const languages = new Set(
    result.items.flatMap((item) => (item.language ? [item.language] : [])),
  );
  const regions = new Set(
    result.items.flatMap((item) => item.geographicCoverage),
  );
  const observedDates = result.items
    .map((item) => item.publishedAt ?? item.collectedAt)
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
  const timeEntries = result.items.map((item) => {
    const observed = item.publishedAt ?? item.collectedAt;
    const time = new Date(observed).getTime();
    return { item, observed, time: Number.isNaN(time) ? null : time };
  });
  const validTimes = timeEntries
    .flatMap((entry) => (entry.time === null ? [] : [entry.time]))
    .sort((a, b) => a - b);
  const earliestTime = validTimes[0] ?? null;
  const latestTime = validTimes[validTimes.length - 1] ?? null;
  const observedSpan =
    earliestTime !== null && latestTime !== null
      ? latestTime - earliestTime
      : 0;
  const hasTimeSpan = validTimes.length > 1 && observedSpan > 0;
  const orderedTimeEntries = [...timeEntries].sort(
    (a, b) =>
      (a.time ?? Number.POSITIVE_INFINITY) -
      (b.time ?? Number.POSITIVE_INFINITY),
  );
  const observedRank = new Map(
    orderedTimeEntries.map((entry, index) => [
      entry.item.contentItemId,
      index + 1,
    ]),
  );
  const publisherCounts = [
    ...result.items.reduce((counts, item) => {
      counts.set(item.publisherName, (counts.get(item.publisherName) ?? 0) + 1);
      return counts;
    }, new Map<string, number>()),
  ].sort((left, right) => right[1] - left[1]);

  return (
    <div className="article-shell">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/">News</Link>
        <span aria-hidden="true">/</span>
        <Link href="/stories">Stories</Link>
        <span aria-hidden="true">/</span>
        <span>Coverage file</span>
      </nav>

      <header className="article-header">
        <p className="article-kicker">
          Coverage file
          <span aria-hidden="true">·</span>
          <span>
            {publishers.size} publisher{publishers.size === 1 ? "" : "s"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {result.items.length} article{result.items.length === 1 ? "" : "s"}
          </span>
        </p>
        <h1 className="article-title">{result.story.title}</h1>
        {result.story.summary ? (
          <p className="article-excerpt">{result.story.summary}</p>
        ) : (
          <p className="article-byline">
            A developing-event grouping from the explainable matcher. It is not
            a verified event identity.
          </p>
        )}
        <div className="article-byline">
          <span>Review: {plainReviewStatus(result.story.reviewStatus)}</span>
          {observedDates.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Observed {formatManilaDate(observedDates[0])} to{" "}
                {formatManilaDate(observedDates[observedDates.length - 1])}
              </span>
            </>
          ) : null}
        </div>
        <div className="article-actions">
          <LibrarySaveControl
            kind="story"
            id={result.story.id}
            signedIn={viewer !== null}
            signInNext={`/stories/${result.story.id}`}
          />
        </div>
      </header>

      <section aria-labelledby="coverage-heading">
        <div className="section-heading">
          <h2 id="coverage-heading">Coverage in this sample</h2>
          <span className="section-heading-link">
            {publishers.size} publisher{publishers.size === 1 ? "" : "s"}
          </span>
        </div>
        <DistributionChart
          caption={`Article records by publisher in this coverage file (${result.items.length} records).`}
          rows={publisherCounts.map(([name, count]) => ({
            key: name,
            label: name,
            value: count,
            shareLabel: `${count} of ${result.items.length} record${
              result.items.length === 1 ? "" : "s"
            }`,
          }))}
          emptyLabel="No article records are grouped into this coverage file."
        />
        <div className="coverage-grid">
          {result.items.map((item) => {
            const link = safeHttpUrl(item.canonicalUrl);
            const observed = item.publishedAt ?? item.collectedAt;
            const observedTime = new Date(observed).getTime();
            const position =
              hasTimeSpan &&
              earliestTime !== null &&
              !Number.isNaN(observedTime)
                ? ((observedTime - earliestTime) / observedSpan) * 100
                : null;
            return (
              <article className="coverage-card" key={item.contentItemId}>
                <header>
                  <PublisherMark name={item.publisherName} />
                  <strong>{item.publisherName}</strong>
                </header>
                <h3>
                  <Link href={`/articles/${item.contentItemId}`}>
                    {item.title}
                  </Link>
                </h3>
                {item.permittedExcerpt ? (
                  <p>{item.permittedExcerpt}</p>
                ) : (
                  <p>No permitted excerpt was supplied for this record.</p>
                )}
                <ObservedPosition
                  position={position}
                  label={
                    position === null
                      ? `Observed ${formatManilaDate(observed)} · no comparable span`
                      : `Observed record ${observedRank.get(
                          item.contentItemId,
                        )} of ${result.items.length} by time · ${formatManilaDate(
                          observed,
                        )}`
                  }
                />
                <footer>
                  <time dateTime={new Date(observed).toISOString()}>
                    {formatManilaDate(observed)}
                  </time>
                  <span aria-hidden="true">·</span>
                  <span>{item.language ?? "Language not supplied"}</span>
                  {link ? (
                    <a
                      className="quiet-link"
                      href={link}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Original
                    </a>
                  ) : null}
                </footer>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="headline-heading">
        <div className="section-heading">
          <h2 id="headline-heading">Headline comparison</h2>
        </div>
        <HeadlineComparison
          headlines={result.items.map((item) => ({
            key: item.contentItemId,
            title: item.title,
            publisherName: item.publisherName,
          }))}
        />
      </section>

      <div className="article-layout">
        <section className="article-main" aria-labelledby="timeline-heading">
          <div className="section-heading">
            <h2 id="timeline-heading">Publication timeline</h2>
          </div>
          <ol className="grid list-none gap-3 p-0">
            {orderedTimeEntries.map(({ item, observed, time }, index) => {
              const position =
                hasTimeSpan && time !== null && earliestTime !== null
                  ? ((time - earliestTime) / observedSpan) * 100
                  : 50;
              return (
                <li key={item.contentItemId} className="grid gap-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <time
                      className="text-xs opacity-70"
                      dateTime={new Date(observed).toISOString()}
                    >
                      {formatManilaDate(observed)}
                    </time>
                    <span className="text-xs font-semibold">
                      {item.publisherName}
                    </span>
                  </div>
                  <div
                    className="relative mx-2 h-2 rounded-full bg-base-300"
                    aria-hidden="true"
                  >
                    <span
                      className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-base-100"
                      style={{ left: `${position}%` }}
                    />
                  </div>
                  <p className="text-xs leading-snug opacity-70">
                    {item.title}
                  </p>
                  <span className="sr-only">
                    {hasTimeSpan
                      ? `Position ${Math.round(
                          position,
                        )}% from the earliest to the latest observed time, article ${
                          index + 1
                        } of ${orderedTimeEntries.length}.`
                      : `No comparable time span, article ${index + 1} of ${
                          orderedTimeEntries.length
                        }.`}
                  </span>
                </li>
              );
            })}
          </ol>
          {orderedTimeEntries.length === 1 ? (
            <p className="method-note">
              One article record in this sample. The mark is centered because
              there is no second observed time to compare.
            </p>
          ) : !hasTimeSpan ? (
            <p className="method-note">
              All {orderedTimeEntries.length} article records share the same
              observed time. Marks are centered; no interval is inferred.
            </p>
          ) : (
            <p className="method-note">
              Marks are positioned between the earliest and latest observed
              times in this sample. They are not event times or verified
              publication order.
            </p>
          )}
        </section>

        <aside className="article-meta-panel" aria-label="Story summary">
          <h2>At a glance</h2>
          <dl className="metadata-list">
            <div>
              <dt>Publishers</dt>
              <dd>{publishers.size}</dd>
            </div>
            <div>
              <dt>Article records</dt>
              <dd>{result.items.length}</dd>
            </div>
            <div>
              <dt>Languages supplied</dt>
              <dd>{[...languages].join(", ") || "Not supplied"}</dd>
            </div>
            <div>
              <dt>Verified geographic coverage</dt>
              <dd>{[...regions].join(", ") || "Not verified"}</dd>
            </div>
            <div>
              <dt>Review status</dt>
              <dd>{plainReviewStatus(result.story.reviewStatus)}</dd>
            </div>
          </dl>
          <p className="method-note">
            Publisher count uses original attribution, not API endpoints.
            Geographic coverage is shown only when a source record verifies it.
          </p>
        </aside>
      </div>

      <section
        className="reader-panel-body"
        aria-labelledby="assessments-heading"
      >
        <div className="section-heading">
          <h2 id="assessments-heading">Framing and evidence</h2>
        </div>
        <HonestState title="Framing assessments: no records">
          Tone, emphasis, named sources, and potential omissions require an
          evidence-backed article-level assessment. None exists for these
          articles yet. See the{" "}
          <Link className="quiet-link" href="/framing">
            framing matrix
          </Link>
          .
        </HonestState>
        <HonestState title="Claim evidence: no records">
          No claims from this story have been linked to evidence. A model
          suggestion is never presented as a verified fact. See{" "}
          <Link className="quiet-link" href="/claims">
            claim analysis
          </Link>
          .
        </HonestState>
      </section>

      <details className="reader-panel">
        <summary>Correct this grouping</summary>
        <div className="reader-panel-body">
          <p className="reader-panel-intro">
            Manual include, exclude, merge, split, and retitle decisions are
            audited and require editorial permission. They do not delete the
            original matcher rationale.
          </p>
          <details className="reader-subpanel">
            <summary>Technical record</summary>
            <p className="method-note">
              Matching method version: {result.story.methodVersion}
            </p>
          </details>
          <StoryCorrectionControls
            storyId={result.story.id}
            items={result.items.map((item) => ({
              id: item.contentItemId,
              title: item.title,
            }))}
          />
        </div>
      </details>
    </div>
  );
}
