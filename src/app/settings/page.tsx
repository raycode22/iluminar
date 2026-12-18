import { AppearanceSettings } from "@/components/appearance-settings";
import { PageIntro } from "@/components/analysis-components";

export default function SettingsPage() {
  return (
    <div className="analysis-page settings-page">
      <PageIntro
        eyebrow="Preferences"
        title="Make Iluminar yours"
        description="Choose how Iluminar looks and how much space content uses. These preferences are stored locally in this browser."
      />
      <AppearanceSettings />
    </div>
  );
}
