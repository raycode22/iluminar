import { PageIntro } from "@/components/analysis-components";
import { AiProviderManager } from "./ai-provider-manager";

export const dynamic = "force-dynamic";

export default function AiProvidersPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="AI providers"
        description="Model provider credentials, masked hints, and per-task routing. SubQ Snap is a decision model: structured judgments only, no free-text generation. Google AI Studio (Gemma) is a text model; providers without an implemented adapter are never selectable. Credentials are write-only and never returned by the API."
      />
      <AiProviderManager />
    </div>
  );
}
