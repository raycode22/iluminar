import { PageIntro } from "@/components/analysis-components";
import { requireAdministratorPage } from "@/modules/auth/page-access";
import {
  getSourceCoverageReport,
  type SourceCoverageReport,
} from "@/modules/source-operations/coverage-report";
import { ObservedSourceCoveragePanel } from "./observed-coverage-panel";
import { AdminSourceManager } from "./source-manager";

export const dynamic = "force-dynamic";

export default async function AdminSourcesPage() {
  await requireAdministratorPage();
  let coverage: SourceCoverageReport | null = null;
  try {
    coverage = await getSourceCoverageReport({ windowDays: 30 });
  } catch {
    coverage = null;
  }
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Sources"
        description="Publisher endpoints, authorization state, technical verification evidence, and collection activation. These are separate states, never one permission."
      />
      <ObservedSourceCoveragePanel report={coverage} />
      <AdminSourceManager />
    </div>
  );
}
