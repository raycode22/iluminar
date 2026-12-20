import { PageIntro } from "@/components/analysis-components";
import { AiProviderManager } from "./ai-provider-manager";

export const dynamic = "force-dynamic";

export default function AiProvidersPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="AI providers"
        description="Model provider credentials, masked hints, and per-task routing. Credentials are write-only and never returned by the API."
      />
      <AiProviderManager />
    </div>
  );
}
