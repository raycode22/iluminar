import Link from "next/link";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { AnalyticalLayerHeader } from "@/components/analytical-layer";
import { listClaimsWithAssessmentState } from "@/modules/claims/assess";
import { formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

export default async function ClaimsPage() {
  let claims: Awaited<ReturnType<typeof listClaimsWithAssessmentState>> | null =
    null;
  try {
    claims = await listClaimsWithAssessmentState();
  } catch {
    claims = null;
  }
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow={claims?.length ? "Stored records" : "No reviewed records"}
        title="Claim analysis"
        description="Claims are kept separate from framing and publisher orientation. A model suggestion is never treated as verified evidence."
      />
      <AnalyticalLayerHeader
        layer="Layer 3 · Claim analysis"
        question="What factual claim was made, and what evidence supports or contradicts it?"
        neededData="Extracted claims linked to supporting, contradicting, qualifying, or inconclusive evidence with an explicit review state."
        available={
          claims === null
            ? "Unavailable: claim records could not be read."
            : `${claims.length} claim${
                claims.length === 1 ? "" : "s"
              } stored; ${
                claims.filter((claim) => claim.latestAssessment).length
              } with an assessment; ${
                claims.filter((claim) => claim.reviewStatus !== "draft").length
              } with a non-draft claim review status.`
        }
        limitation="A machine suggestion is not verified evidence, and claim assessment does not decide framing or credibility."
      />
      {claims === null ? (
        <p className="registry-message registry-error" role="alert">
          Claim records are temporarily unavailable. No figures are substituted.
        </p>
      ) : claims.length === 0 ? (
        <AnalysisPanel title="No assessed records" description="Empty state">
          <p>
            This view will list extracted factual claims, their linked
            supporting, contradicting, qualifying, or inconclusive evidence, and
            the review state of each assessment. Evidence must be referenced and
            reviewable; a model output alone is not enough.
          </p>
          <p>
            Nothing is displayed here until claims and assessments exist. Read
            the{" "}
            <Link className="quiet-link" href="/methodology">
              methodology
            </Link>{" "}
            or the{" "}
            <Link className="quiet-link" href="/operations/audit">
              operations audit
            </Link>{" "}
            page.
          </p>
          <p>
            Synthetic examples remain available only at the explicitly labeled{" "}
            <Link className="quiet-link" href="/demo/claims">
              claims demo
            </Link>
            .
          </p>
        </AnalysisPanel>
      ) : (
        <AnalysisPanel
          title="Stored claims"
          description="Newest first, limited to 50. Claim and assessment review states are shown exactly as stored."
        >
          <div className="story-grid">
            {claims.map((claim) => (
              <article className="story-card" key={claim.id}>
                <div className="story-card-topline">
                  <span className="story-card-publishers">
                    Claim review: {claim.reviewStatus}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {claim.assessmentCount} assessment
                    {claim.assessmentCount === 1 ? "" : "s"}
                  </span>
                </div>
                <h3>
                  {claim.sourceContentItemId ? (
                    <Link href={`/articles/${claim.sourceContentItemId}`}>
                      {claim.normalizedClaim}
                    </Link>
                  ) : (
                    claim.normalizedClaim
                  )}
                </h3>
                <p className="story-card-meta">
                  {claim.latestAssessment
                    ? `Latest: ${claim.latestAssessment.outcome.replaceAll(
                        "_",
                        " ",
                      )} · assessment review ${
                        claim.latestAssessment.reviewStatus
                      } · ${formatManilaDate(
                        claim.latestAssessment.assessedAt,
                      )}`
                    : "No assessment recorded"}
                </p>
                <p className="story-card-meta">
                  Recorded {formatManilaDate(claim.createdAt)}
                </p>
              </article>
            ))}
          </div>
        </AnalysisPanel>
      )}
    </div>
  );
}
