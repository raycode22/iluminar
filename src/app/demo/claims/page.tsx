import {
  AnalysisPanel,
  MethodologyNote,
  PageIntro,
  StatusTag,
  SyntheticNotice,
} from "@/components/analysis-components";
import { requireSyntheticSource } from "@/fixtures/synthetic-demo-data";
import { syntheticArticles, syntheticClaim } from "@/fixtures/synthetic-media";

const relationLabels = {
  supports: "Supports",
  contradicts: "Contradicts",
  qualifies: "Qualifies",
  inconclusive: "Does not resolve",
} as const;

export default function ClaimsPage() {
  const claimArticle = syntheticArticles.find(
    (article) => article.id === syntheticClaim.articleId,
  );
  if (!claimArticle) {
    throw new Error("Synthetic claim references an unknown article");
  }
  const claimSource = requireSyntheticSource(claimArticle.sourceId);

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 3 · Claim Analysis"
        title="Claims and evidence"
        description="Inspect a specific factual claim, its article attribution, supporting and qualifying evidence, assessment status, methodology, and review state. Evidence remains visible even when the outcome is unresolved."
      />
      <SyntheticNotice />

      <AnalysisPanel
        title="Claim record"
        description="Claim analysis is separate from publisher orientation, editorial practice, article framing, and ownership."
      >
        <div className="claim-record">
          <p className="eyebrow">
            Claim attributed to {claimSource.publisherName}
          </p>
          <blockquote>{syntheticClaim.statement}</blockquote>
          <div className="state-list">
            <StatusTag tone="warning">Assessment: Unresolved</StatusTag>
            <StatusTag tone="warning">{syntheticClaim.reviewStatus}</StatusTag>
            <StatusTag>{syntheticClaim.methodVersion}</StatusTag>
          </div>
          <p>{syntheticClaim.rationale}</p>
          <a
            href={claimArticle.canonicalUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            View fictional source item: {claimArticle.headline}
          </a>
        </div>
      </AnalysisPanel>

      <AnalysisPanel
        title="Evidence ledger"
        description="Evidence roles are evaluated at the claim level; source provenance, publication date, and limitations remain attached."
      >
        <ol className="evidence-list">
          {syntheticClaim.evidence.map((evidence) => (
            <li key={evidence.id}>
              <div className="evidence-heading">
                <h4>{evidence.label}</h4>
                <StatusTag
                  tone={evidence.relation === "supports" ? "info" : "warning"}
                >
                  {relationLabels[evidence.relation]}
                </StatusTag>
              </div>
              <p>Source: {evidence.source}</p>
              <p>
                Published:{" "}
                {new Intl.DateTimeFormat("en-PH", {
                  dateStyle: "medium",
                  timeZone: "Asia/Manila",
                }).format(new Date(evidence.publishedAt))}{" "}
                (PHT)
              </p>
              <p>
                Provenance: fictional supporting record; not an external
                document or real-world evidence.
              </p>
            </li>
          ))}
        </ol>
        <MethodologyNote>
          Evidence can support, contradict, qualify, or fail to resolve a claim.
          The synthetic example has no factual conclusion and no human review.
          AI-generated summaries are not evidence.
        </MethodologyNote>
      </AnalysisPanel>
    </div>
  );
}
