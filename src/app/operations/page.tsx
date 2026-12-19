import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { IngestionOperations } from "@/components/ingestion-operations";

export default function OperationsPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Ingestion operations"
        description="Inspect source health and recent runs, trigger a controlled ingestion for an approved source, retry an eligible failed job, or deactivate a problematic source. These controls require an authenticated role with the relevant permission."
      />
      <AnalysisPanel
        title="Controlled ingestion"
        description="Sources must be active, validated, terms-reviewed, and have an approved metadata-only collection policy review before a run can start."
      >
        <IngestionOperations />
      </AnalysisPanel>
    </div>
  );
}
