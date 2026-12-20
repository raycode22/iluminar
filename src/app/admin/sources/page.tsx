import { PageIntro } from "@/components/analysis-components";
import { AdminSourceManager } from "./source-manager";

export const dynamic = "force-dynamic";

export default function AdminSourcesPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Sources"
        description="Publisher endpoints, authorization state, technical verification evidence, and collection activation. These are separate states, never one permission."
      />
      <AdminSourceManager />
    </div>
  );
}
