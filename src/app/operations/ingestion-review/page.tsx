import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { RejectedRecordReview } from "@/components/rejected-record-review";

export default function IngestionReviewPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Ingestion record review"
        description="Read-only inspection of rejected, unresolved, and quarantined provider entries with their collection provenance."
      />
      <AnalysisPanel title="Rejected and unresolved records">
        <RejectedRecordReview />
      </AnalysisPanel>
    </div>
  );
}
