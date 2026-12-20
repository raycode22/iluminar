import { PageIntro } from "@/components/analysis-components";
import { NewsProviderManager } from "./news-provider-manager";

export const dynamic = "force-dynamic";

export default function NewsProvidersPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="News API providers"
        description="Provider configuration, quota state, and write-only credentials for news collection. Credentials are never returned by the API."
      />
      <NewsProviderManager />
    </div>
  );
}
