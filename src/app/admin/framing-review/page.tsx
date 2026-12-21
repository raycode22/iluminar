import { desc, inArray } from "drizzle-orm";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { requireAdministratorPage } from "@/modules/auth/page-access";
import { listFramingAssessments } from "@/modules/framing/assessment";
import { db } from "@/server/db";
import { framingAssessmentReviews } from "@/server/db/schema";
import {
  FramingReviewQueue,
  type FramingQueueItem,
  type LatestFramingReview,
} from "./framing-review-queue";

export const dynamic = "force-dynamic";

/** The queue is bounded to the newest assessments; older drafts are not shown. */
const queueLimit = 50;
/**
 * One bounded read supplies the latest review per listed assessment. The
 * framing query module does not expose reviews, so this mirrors the review
 * API's own list without changing module code.
 */
const latestReviewScanLimit = 500;

async function readLatestReviews(
  assessmentIds: string[],
): Promise<Map<string, LatestFramingReview>> {
  if (assessmentIds.length === 0) return new Map();
  const rows = await db
    .select({
      assessmentId: framingAssessmentReviews.assessmentId,
      decision: framingAssessmentReviews.decision,
      rationale: framingAssessmentReviews.rationale,
      reviewerLabel: framingAssessmentReviews.reviewerLabel,
      createdAt: framingAssessmentReviews.createdAt,
    })
    .from(framingAssessmentReviews)
    .where(inArray(framingAssessmentReviews.assessmentId, assessmentIds))
    .orderBy(desc(framingAssessmentReviews.createdAt))
    .limit(latestReviewScanLimit);
  const latest = new Map<string, LatestFramingReview>();
  for (const row of rows) {
    if (!latest.has(row.assessmentId)) {
      latest.set(row.assessmentId, {
        decision: row.decision,
        rationale: row.rationale,
        reviewerLabel: row.reviewerLabel,
        createdAt: row.createdAt.toISOString(),
      });
    }
  }
  return latest;
}

export default async function AdminFramingReviewPage() {
  const user = await requireAdministratorPage();

  let rows: Awaited<ReturnType<typeof listFramingAssessments>> | null = null;
  try {
    rows = await listFramingAssessments(queueLimit);
  } catch {
    rows = null;
  }

  let latestReviews: Map<string, LatestFramingReview> | null = null;
  if (rows && rows.length > 0) {
    try {
      latestReviews = await readLatestReviews(rows.map((row) => row.id));
    } catch {
      latestReviews = null;
    }
  }

  const items: FramingQueueItem[] = (rows ?? []).map((row) => {
    const latest = latestReviews?.get(row.id);
    return {
      id: row.id,
      contentItemId: row.contentItemId,
      articleTitle: row.articleTitle,
      assessedAt: row.assessedAt.toISOString(),
      confidence: row.confidence,
      reviewStatus: row.reviewStatus,
      tone: row.interpretation?.tone ?? null,
      headlineIntensity: row.interpretation?.headlineIntensity ?? null,
      modelIdentifier: row.modelIdentifier,
      promptVersion: row.promptVersion,
      methodVersion: row.methodVersion,
      latestReview: !latestReviews
        ? { state: "unavailable" }
        : latest
          ? { state: "recorded", ...latest }
          : { state: "none" },
    };
  });

  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Framing review"
        description="Machine-generated article framing drafts. A review records a human decision next to the draft; it never changes the original assessment. Tone, intensity, and confidence describe how one article presents its subject, not factual accuracy, publisher orientation, or credibility."
      />
      {rows === null ? (
        <AnalysisPanel
          title="Framing drafts are unavailable"
          description="The stored assessments could not be read, so no queue or count is shown."
        >
          <p className="registry-message registry-error" role="alert">
            The framing query failed. Nothing is substituted, and no review can
            be recorded from this page until the records load.
          </p>
        </AnalysisPanel>
      ) : (
        <FramingReviewQueue
          items={items}
          reviewerDefault={user.displayName}
          queueLimit={queueLimit}
        />
      )}
      <p className="m-0 text-xs opacity-70">
        Human reviews are append-only. The original assessment and its evidence
        basis are read but never updated or deleted, and the stored review state
        of the assessment row does not change when a review is recorded.
        Reviewer account identifiers are returned only to users who can manage
        users; reviewer labels are always shown.
      </p>
    </div>
  );
}
