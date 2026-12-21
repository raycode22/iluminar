import { PageIntro } from "@/components/analysis-components";
import { ClaimsManager } from "./claims-manager";

export const dynamic = "force-dynamic";

export default function AdminClaimsPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Claims"
        description="Candidate factual statements from source articles, with optional evidence links and review state. A claim is not a verified fact."
      />
      <ClaimsManager />
    </div>
  );
}
