import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { AuditBrowser } from "@/components/audit-browser";
import { SecurityAuditSummary } from "./security-summary";

export const dynamic = "force-dynamic";

export default function AdminSecurityPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Security & audit"
        description="Read-only security summaries and the existing audit browser. Nothing here can be deleted or changed."
      />
      <p className="m-0 rounded-xl border border-base-300 bg-base-100 p-3 text-sm">
        This page is read-only: it offers no deletion or mutation controls.
        Secret values, passwords, and session tokens are never displayed.
      </p>
      <SecurityAuditSummary />
      <AnalysisPanel
        title="Audit history"
        description="The existing read-only audit browser with filters for actor, action, target, and date."
      >
        <AuditBrowser />
      </AnalysisPanel>
    </div>
  );
}
