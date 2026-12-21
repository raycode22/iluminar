import Link from "next/link";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { AnalyticalLayerHeader } from "@/components/analytical-layer";
import { listFramingAssessments } from "@/modules/framing/assessment";
import { formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

function label(value: string) {
  return value.replaceAll("_", " ");
}

function reviewLabel(value: string) {
  return value === "draft" ? "Draft · not reviewed" : label(value);
}

export default async function FramingPage() {
  let rows: Awaited<ReturnType<typeof listFramingAssessments>>;
  try {
    rows = await listFramingAssessments();
  } catch {
    return (
      <div className="analysis-page">
        <PageIntro
          eyebrow="Layer 2 · Coverage comparison"
          title="Headline and framing matrix"
          description="Article framing assessments are machine-generated drafts kept separate from publisher orientation and factual claim assessment."
        />
        <p className="registry-message registry-error" role="alert">
          Framing records are temporarily unavailable. No figures are
          substituted.
        </p>
        <AnalyticalLayerHeader
          layer="Layer 2 · Coverage comparison"
          question="What wording, emphasis, sources, and context does one article use?"
          neededData="A stored article with a generated framing assessment and its method, prompt, and model versions."
          available="Unavailable: the framing query failed, so no draft count is shown."
          limitation="Article framing describes emphasis, not factual accuracy or publisher orientation."
        />
      </div>
    );
  }

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow={
          rows.length === 0
            ? "Layer 2 · Coverage comparison"
            : `${rows.length} machine-generated draft${rows.length === 1 ? "" : "s"}`
        }
        title="Headline and framing matrix"
        description="Article framing assessments are machine-generated drafts. They are kept separate from publisher orientation and from factual claim assessment, and they are not a credibility score."
      />
      <AnalyticalLayerHeader
        layer="Layer 2 · Coverage comparison"
        question="What wording, emphasis, sources, and context does one article use?"
        neededData="A stored article with a generated framing assessment and its method, prompt, and model versions."
        available={`${rows.length} framing draft${
          rows.length === 1 ? "" : "s"
        } stored; ${
          rows.filter((row) => row.reviewStatus !== "draft").length
        } with a non-draft stored review status. Human review decisions are not included in this list.`}
        limitation="Article framing describes emphasis, not factual accuracy or publisher orientation."
      />
      <p className="method-note">
        Machine drafts can be inspected and reviewed in the{" "}
        <Link href="/admin/framing-review">
          Control Center framing review queue
        </Link>
        . Reviews are append-only and never modify the stored assessment.
      </p>
      {rows.length === 0 ? (
        <AnalysisPanel
          title="No framing assessments yet"
          description="The view stays empty rather than showing invented statistics, classifications, or coverage percentages."
        >
          <p>
            A framing assessment is produced from an article record, or with the
            local operator command. Synthetic examples are available only in the
            explicitly labeled demo.
          </p>
          <div className="lead-actions">
            <Link className="btn-reader" href="/stories">
              Browse story files
            </Link>
            <Link className="quiet-link" href="/demo/framing">
              View the synthetic framing demo
            </Link>
          </div>
        </AnalysisPanel>
      ) : (
        <AnalysisPanel
          title="Assessed articles"
          description="Newest first. Cards show the machine-draft state stored with each assessment. Human review decisions are not exposed in this list; open an article to read its latest recorded review."
        >
          <div className="story-grid">
            {rows.map((row) => (
              <article className="story-card" key={row.id}>
                <div className="story-card-topline">
                  <span className="story-card-publishers">
                    {row.interpretation?.tone
                      ? `Tone: ${label(row.interpretation.tone)}`
                      : "Unreadable assessment"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {row.confidence === null
                      ? "Confidence unrecorded"
                      : `Model confidence ${row.confidence}/100`}
                  </span>
                  <span className="story-card-review">
                    {reviewLabel(row.reviewStatus)}
                  </span>
                </div>
                <h3>
                  <Link href={`/articles/${row.contentItemId}`}>
                    {row.articleTitle}
                  </Link>
                </h3>
                {row.interpretation ? (
                  <>
                    <p className="story-card-excerpt">
                      {row.interpretation.narrativeFraming.join(" · ") ||
                        row.interpretation.stanceBasis}
                    </p>
                    <div className="framing-badges">
                      <span className="signal-chip">
                        Headline intensity:{" "}
                        {label(row.interpretation.headlineIntensity)}
                      </span>
                      <span className="signal-chip">
                        Administration stance:{" "}
                        {label(row.interpretation.administrationStance)}
                      </span>
                      <span className="signal-chip">
                        Political stance:{" "}
                        {label(row.interpretation.politicalStance)}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="story-card-excerpt">
                    Stored observations do not match the current schema.
                  </p>
                )}
                <p className="story-card-meta">
                  Assessed {formatManilaDate(row.assessedAt)}
                </p>
                <details>
                  <summary>How this was produced</summary>
                  <p className="story-card-meta">
                    Model {row.modelIdentifier ?? "unrecorded"} · prompt{" "}
                    {row.promptVersion ?? "unrecorded"} · method{" "}
                    {row.methodVersion ?? "unrecorded"}
                  </p>
                </details>
              </article>
            ))}
          </div>
        </AnalysisPanel>
      )}
    </div>
  );
}
