import { HonestState } from "@/components/reader";
import type { FramingView } from "@/modules/framing/assessment";
import { formatManilaDate } from "@/lib/presentation";

function label(value: string) {
  return value.replaceAll("_", " ");
}

export function FramingAnalysisPanel({ view }: { view: FramingView }) {
  if (view.state === "not_analyzed") {
    return (
      <HonestState title="Framing analysis: not run">
        No machine assessment exists for this article. Run the analysis to
        produce one; it will be stored as an unreviewed draft with its model,
        prompt, and methodology version.
      </HonestState>
    );
  }
  if (view.state === "not_grouped") {
    return (
      <HonestState title="Framing analysis: no story file">
        This article is not grouped into a story, so an article-level framing
        assessment cannot be filed yet.
      </HonestState>
    );
  }
  if (view.state === "unavailable") {
    return (
      <HonestState title="Framing analysis: unavailable">
        {view.reason}
      </HonestState>
    );
  }
  const { observations } = view;
  const reading = observations.interpretation;
  const intensity = observations.signals.deterministicIntensity;
  const review = view.latestReview;
  const reviewTone = review
    ? review.decision === "accept"
      ? "border-success bg-success/10"
      : review.decision === "dispute"
        ? "border-error bg-error/10"
        : "border-warning bg-warning/10"
    : "";
  return (
    <div className="framing-result">
      <div className="framing-badges">
        <span className="signal-chip">Tone: {label(reading.tone)}</span>
        <span className="signal-chip">
          Headline intensity: {label(reading.headlineIntensity)}
        </span>
        <span className="signal-chip">
          Administration stance: {label(reading.administrationStance)}
        </span>
        <span className="signal-chip">
          Political stance: {label(reading.politicalStance)}
        </span>
        <span className="signal-chip">
          Model confidence: {reading.confidence}%
        </span>
        {reading.insufficientInformation ? (
          <span className="signal-chip">Insufficient information</span>
        ) : null}
        {view.stale ? (
          <span className="signal-chip signal-chip-warning">
            Stale: article changed
          </span>
        ) : null}
      </div>

      {review ? (
        <div
          className={`grid gap-2 rounded-lg border p-3 ${reviewTone}`}
          role="note"
          aria-label="Latest human review"
        >
          <div className="framing-badges">
            <span className="signal-chip font-bold">
              Human review: {label(review.decision)}
            </span>
            <span className="signal-chip">
              Reviewer: {review.reviewerLabel}
            </span>
            <span className="signal-chip">
              {formatManilaDate(review.createdAt)}
            </span>
          </div>
          <p className="m-0 text-sm">
            <strong>Rationale:</strong> {review.rationale}
          </p>
        </div>
      ) : (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-base-300 bg-base-200/50 p-3"
          role="note"
          aria-label="Review state"
        >
          <span className="signal-chip">No human review recorded</span>
          <span className="signal-chip">Machine draft</span>
        </div>
      )}

      <div>
        <p className="eyebrow">Deterministic headline intensity</p>
        <div
          className="intensity-meter"
          role="img"
          aria-label={`Deterministic intensity ${intensity.score} out of 100`}
        >
          <span style={{ width: `${intensity.score}%` }} />
        </div>
        <p className="method-note">
          {intensity.score}/100 from TypeScript counts only:{" "}
          {intensity.reasons.join("; ")}.
        </p>
      </div>

      {reading.narrativeFraming.length > 0 ? (
        <div>
          <h4>Observable framing choices</h4>
          <ul className="framing-list">
            {reading.narrativeFraming.map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p>
        <strong>Stance basis:</strong> {reading.stanceBasis}
      </p>

      <p className="method-note">
        AI-assisted analysis assessed {formatManilaDate(view.assessedAt)} ·
        review status {view.reviewStatus}.{" "}
        {view.latestReview
          ? "A human review is recorded above."
          : "No human review is recorded."}
      </p>
      <details className="reader-subpanel">
        <summary>How this was produced</summary>
        <p className="method-note">
          Material:{" "}
          {observations.availableMaterial === "headline_only"
            ? "headline only"
            : "headline and permitted excerpt"}{" "}
          · model {observations.modelIdentifier} · prompt{" "}
          {observations.promptVersion} · method {observations.methodVersion}
        </p>
      </details>
      <p className="method-note">{view.limitations}</p>
      <p className="method-note">
        This is not a truth score, credibility rating, or publisher orientation.
        Claim evidence is assessed separately.
      </p>
    </div>
  );
}
