import { PageIntro } from "@/components/analysis-components";
import { AdminAgentManager } from "./agent-manager";

export const dynamic = "force-dynamic";

export default function AdminAgentsPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Agents"
        description="Agent definitions, autonomy, capabilities, queue state, usage, and tasks. Agent identities are separate from human users."
      />
      <AdminAgentManager />
    </div>
  );
}
