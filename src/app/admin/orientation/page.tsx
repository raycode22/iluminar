import { PageIntro } from "@/components/analysis-components";
import { OrientationManager } from "./orientation-manager";

export const dynamic = "force-dynamic";

export default function AdminOrientationPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Orientation spectrum"
        description="Publisher orientation assessments with evidence, review state, and time-bound umbrellas. These are descriptive layers, never a credibility score."
      />
      <OrientationManager />
    </div>
  );
}
