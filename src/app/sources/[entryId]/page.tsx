import { SourceDirectoryDetail } from "@/components/source-directory-detail";
import { AnalysisPanel, PageIntro } from "@/components/analysis-components";

export default async function SourceDetailPage({
  params,
}: {
  params: Promise<{ entryId: string }>;
}) {
  const { entryId } = await params;
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Source management"
        title="Source record"
        description="Review the preserved directory entry, unverified claims, candidate feed state, and application verification history."
      />
      <AnalysisPanel title="Source record">
        <SourceDirectoryDetail entryId={entryId} />
      </AnalysisPanel>
    </div>
  );
}
