import { PageIntro } from "@/components/analysis-components";
import { ResearchManager } from "./research-manager";
import { ResearchPrioritiesPanel } from "./research-priorities";

export const dynamic = "force-dynamic";

export default async function AdminResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ subjectEntityId?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Research"
        description="Evidence-backed research findings with methodology versions, dependency context, review state, and draft orientation proposals. A finding never creates a relationship automatically."
      />
      <ResearchPrioritiesPanel />
      <ResearchManager
        initialSubjectEntityId={params.subjectEntityId?.trim() ?? ""}
      />
    </div>
  );
}
