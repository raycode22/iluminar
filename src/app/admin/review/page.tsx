import { PageIntro } from "@/components/analysis-components";
import { ReviewCenterSummary } from "./review-center";

export const dynamic = "force-dynamic";

export default function AdminReviewPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Review center"
        description="A summary of the existing review surfaces. Counts are shown only when their API responds; open a surface to act on a record."
      />
      <ReviewCenterSummary />
      <p className="m-0 text-xs opacity-70">
        This center never invents pending counts. A missing count means the API
        did not report one, not that the queue is empty.
      </p>
    </div>
  );
}
