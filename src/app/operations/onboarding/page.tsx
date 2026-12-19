import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { PublisherOnboarding } from "@/components/publisher-onboarding";

export default function PublisherOnboardingPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Administration"
        title="Publisher onboarding"
        description="Research, authorization, correspondence, and collection state for Philippine publishers. Registered, technically verified, authorized, and actively collecting are separate states."
      />
      <AnalysisPanel
        title="Publisher authorization workflow"
        description="Operator-only records. No publisher has been contacted by the application."
      >
        <PublisherOnboarding />
      </AnalysisPanel>
    </div>
  );
}
