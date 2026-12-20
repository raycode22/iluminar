import { PageIntro } from "@/components/analysis-components";
import { EvidenceClaimManager } from "./evidence-claim-manager";

export const dynamic = "force-dynamic";

export default function AdminEvidencePage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Evidence & claims"
        description="Recorded evidence sources and extracted claims with their review states. A claim is not a verified fact."
      />
      <EvidenceClaimManager />
    </div>
  );
}
