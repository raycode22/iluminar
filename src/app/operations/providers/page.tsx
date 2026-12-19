import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { ProviderMonitoring } from "@/components/provider-monitoring";

export default function ProviderOperationsPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="News provider operations"
        description="Monitor external API providers alongside RSS/Atom collection. Provider credentials are configured only in the local environment."
      />
      <AnalysisPanel
        title="Provider and feed health"
        description="Quota, circuit, eligibility, and collection outcomes from persisted records."
      >
        <ProviderMonitoring />
      </AnalysisPanel>
    </div>
  );
}
