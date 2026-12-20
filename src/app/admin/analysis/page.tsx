import { PageIntro } from "@/components/analysis-components";
import { SettingsEditor } from "../settings-editor";

export const dynamic = "force-dynamic";

export default function AdminAnalysisPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Analysis"
        description="Grouped analysis configuration with defaults, database overrides, validation, and a required rationale."
      />
      <SettingsEditor
        apiPath="/api/admin/analysis"
        title="Analysis settings"
        description="Values are grouped by namespace. Defaults and database overrides are labeled separately, and invalid stored values fall back to defaults."
      />
    </div>
  );
}
