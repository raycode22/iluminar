import { RealStories } from "@/components/real-stories";
import { PageIntro } from "@/components/analysis-components";

export default function StoriesPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 2 · Coverage Comparison"
        title="Story coverage comparison"
        description="Stories grouped from persisted articles by the explainable matcher. Uncertain matches require human review, and a story is a developing-event grouping rather than a verified event identity."
      />
      <RealStories />
    </div>
  );
}
