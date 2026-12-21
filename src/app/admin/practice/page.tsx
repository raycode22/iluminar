import { PageIntro } from "@/components/analysis-components";
import { requireAdministratorPage } from "@/modules/auth/page-access";
import { PracticeManager } from "./practice-manager";

export const dynamic = "force-dynamic";

export default async function AdminPracticePage() {
  const user = await requireAdministratorPage();
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Editorial practice"
        description="Separate assessments of verification and transparency, reporting-versus-opinion separation, and advocacy or partisanship. These dimensions are descriptive and time-bound, and they are never combined into one credibility score."
      />
      <PracticeManager reviewerDefault={user.displayName} />
    </div>
  );
}
