import { RealStories } from "@/components/real-stories";
import { PageIntro } from "@/components/analysis-components";

export const dynamic = "force-dynamic";

export default async function StoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const search = q?.trim().slice(0, 200) ?? "";
  return (
    <div className="reader-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage comparison"
        title="Stories"
        description="Coverage files group articles about a developing event. Grouping is explainable and correctable; it is not a verified event identity, and a single-publisher file does not establish independent coverage."
      />
      <RealStories search={search} />
    </div>
  );
}
