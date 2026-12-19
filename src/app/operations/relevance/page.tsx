import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { RelevanceReviewQueue } from "@/components/relevance-review-queue";

export default function RelevanceOperationsPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Relevance review"
        description="Probable and uncertain Philippine relevance records remain excluded from definitive analytics until an authorized reviewer confirms, rejects, or retains them with evidence."
      />
      <AnalysisPanel
        title="Pending review queue"
        description="Open a record to see its classifier evidence, immutable decision history, and the review form."
      >
        <RelevanceReviewQueue />
      </AnalysisPanel>
    </div>
  );
}
