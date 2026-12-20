import Link from "next/link";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import type { AdminSection } from "./admin-sections";

export function AdminSectionPlaceholder({
  section,
}: {
  section: AdminSection;
}) {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center"
        title={section.label}
        description={section.description}
      />
      <AnalysisPanel
        title="Not yet available"
        description="This section is declared but not implemented in this round."
      >
        <p>
          The Control Center layout, navigation, and Overview are implemented
          now. This section will show: {section.description}
        </p>
        <p>
          Required permission: <strong>{section.permission}</strong>. No data is
          displayed or invented until the section is implemented and its access
          rules are enforced.
        </p>
        <div className="lead-actions">
          <Link className="btn-reader" href="/admin">
            Back to overview
          </Link>
        </div>
      </AnalysisPanel>
    </div>
  );
}
