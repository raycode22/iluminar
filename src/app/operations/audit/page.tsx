import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { AuditBrowser } from "@/components/audit-browser";

export default function AuditPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Audit history"
        description="Traceable editorial and administrative activity. This view is read-only and redacts sensitive values."
      />
      <AnalysisPanel title="Audit events">
        <AuditBrowser />
      </AnalysisPanel>
    </div>
  );
}
