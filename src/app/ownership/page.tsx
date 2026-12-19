import { PageIntro, AnalysisPanel } from "@/components/analysis-components";

export default function OwnershipPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="No reviewed records"
        title="Ownership and Conflict Watch"
        description="No reviewed real-world records support this analytical view yet. Counts and classifications are withheld rather than invented."
      />
      <AnalysisPanel title="No assessed records" description="Empty state">
        <p>
          This view does not display invented statistics, classifications, or
          coverage percentages. Synthetic examples remain available only at the
          explicitly labeled /demo route.
        </p>
      </AnalysisPanel>
    </div>
  );
}
