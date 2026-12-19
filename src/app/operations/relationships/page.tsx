import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { RelationshipReview } from "@/components/relationship-review";

export default function RelationshipsPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Ownership and relationship evidence"
        description="Review proposed publisher relationships with their evidence. Only verified ownership or control relationships affect independence; syndication, licensing, and affiliation never establish common ownership."
      />
      <AnalysisPanel title="Relationship ledger">
        <RelationshipReview />
      </AnalysisPanel>
    </div>
  );
}
