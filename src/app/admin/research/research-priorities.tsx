import Link from "next/link";
import { AnalysisPanel } from "@/components/analysis-components";
import {
  buildResearchQueue,
  summarizeResearchQueue,
} from "@/modules/research/planner";

/**
 * Deterministic research queue. Scores rank where to look next; they are
 * planning heuristics, never assessments of a publisher.
 */
export async function ResearchPrioritiesPanel() {
  let items: Awaited<ReturnType<typeof buildResearchQueue>>;
  try {
    items = await buildResearchQueue({ limit: 10 });
  } catch {
    return (
      <AnalysisPanel
        id="research-priorities"
        title="Research priorities"
        description="Planning heuristics only."
      >
        <p className="registry-message registry-error" role="alert">
          Research priorities are temporarily unavailable. Nothing is estimated
          or substituted.
        </p>
      </AnalysisPanel>
    );
  }
  const summary = summarizeResearchQueue(items);
  return (
    <AnalysisPanel
      id="research-priorities"
      title="Research priorities"
      description={`${summary.totalItems} prioritized publisher${summary.totalItems === 1 ? "" : "s"} (high ${summary.byPriorityBand.high}, medium ${summary.byPriorityBand.medium}, low ${summary.byPriorityBand.low}). Scores are planning heuristics only: they rank where to look next and are never evidence that a relationship exists.`}
    >
      {items.length === 0 ? (
        <p role="status">
          No research subjects are registered yet, so the queue is empty.
        </p>
      ) : (
        <ul className="evidence-list">
          {items.map((item) => (
            <li key={item.subjectEntityId}>
              <strong>
                {item.subjectName}{" "}
                <span className="signal-chip">
                  {item.priorityBand} · {item.priorityScore}
                </span>
              </strong>
              <p>
                {item.reasons
                  .map(
                    (reason) =>
                      `${reason.kind.replaceAll("_", " ")} (+${reason.weight}): ${reason.observed}`,
                  )
                  .join("; ")}
              </p>
              <p>
                Evidence to seek: {item.requiredEvidenceKinds.join(", ")} ·
                existing findings: {item.existingFindings.total}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="method-note">
        {summary.disclosure}{" "}
        <Link className="quiet-link" href="/methodology">
          How Iluminar separates its layers
        </Link>
      </p>
    </AnalysisPanel>
  );
}
