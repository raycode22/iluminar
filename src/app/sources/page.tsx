import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { SourceRegistry } from "@/components/source-registry";

export default function SourcesPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Source management"
        title="Philippine source directory"
        description="A research directory of registered publishers, agencies, and other information sources. Directory coverage is not the same as article-ingestion coverage."
      />
      <AnalysisPanel
        title="Source registry"
        description="CSV descriptions and feed-status claims remain distinct from application verification and human-reviewed source records."
      >
        <SourceRegistry />
      </AnalysisPanel>
    </div>
  );
}
