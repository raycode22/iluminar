import { PageIntro } from "@/components/analysis-components";
import { AdminIngestionManager } from "./ingestion-manager";

export const dynamic = "force-dynamic";

export default function AdminIngestionPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Ingestion"
        description="Stored ingestion jobs, runs, leases, provider circuits, and recent failures. No live collection is started from this page."
      />
      <AdminIngestionManager />
    </div>
  );
}
