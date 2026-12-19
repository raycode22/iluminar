import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { RealArticles } from "@/components/real-articles";

export default function ArticlesPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Real ingested records"
        title="Latest articles"
        description="Metadata and permitted short excerpts persisted from publisher RSS/Atom feeds. Each record keeps its original publisher link, retrieval time, and story association."
      />
      <AnalysisPanel
        title="Article registry"
        description="These are real records from the configured sources, separate from the synthetic demonstration fixtures used elsewhere."
      >
        <RealArticles />
      </AnalysisPanel>
    </div>
  );
}
