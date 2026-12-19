import {
  AnalysisPanel,
  PageIntro,
  StatusTag,
  SyntheticNotice,
} from "@/components/analysis-components";
import { SourceDirectory } from "@/components/source-directory";
import {
  editorialOrientationCategories,
  editorialOrientationLabels,
} from "@/domain/media-intelligence";
import { syntheticSources } from "@/fixtures/synthetic-media";

const categoryDescriptions = {
  grassroots_progressive_left:
    "Recurring emphasis on labor, human rights, social justice, and systemic reform.",
  opposition_administration_critical:
    "Administration-relative watchdog and accountability focus; time-bound.",
  institutional_corporate_center:
    "Broad-audience commercial or institutional newsroom practice; not a neutrality claim.",
  establishment_pro_administration:
    "Recurring deference or alignment requires a documented pattern, not isolated coverage.",
  populist_factional_partisan:
    "Recurring factional or movement alignment; commentary and reporting remain distinct.",
  mixed_issue_dependent:
    "Issue-dependent profiles are supported but are not one of the five umbrella categories.",
} as const;

export default function LandscapePage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 1 · Media Landscape"
        title="Sources, facets, and editorial context"
        description="Inspect fictional publisher profiles across overlapping formats, source types, geographic focus, and languages. Orientation and editorial practice remain separate, dated, and evidence-dependent."
      />
      <SyntheticNotice />

      <AnalysisPanel
        title="Synthetic source directory"
        description="Filters and pagination operate on this local demonstration set only."
      >
        <SourceDirectory sources={syntheticSources} />
      </AnalysisPanel>

      <AnalysisPanel
        title="Philippine editorial-orientation vocabulary"
        description="Descriptive umbrellas—not a left-to-right ranking, credibility score, or claim about any real source."
      >
        <div className="category-list">
          {editorialOrientationCategories
            .filter((category) => category !== "mixed_issue_dependent")
            .map((category, index) => (
              <article className="category-row" key={category}>
                <span className="category-index">{index + 1}</span>
                <div>
                  <h4>{editorialOrientationLabels[category]}</h4>
                  <p>{categoryDescriptions[category]}</p>
                </div>
              </article>
            ))}
        </div>
        <div className="state-list" aria-label="Additional orientation states">
          <StatusTag>Mixed / Issue-Dependent</StatusTag>
          <StatusTag>Unclassified</StatusTag>
          <StatusTag tone="warning">Insufficient Evidence</StatusTag>
          <StatusTag tone="warning">Under Review</StatusTag>
        </div>
      </AnalysisPanel>

      <div className="analysis-grid">
        <AnalysisPanel title="Editorial orientation">
          <p>
            A time-bounded, evidence-backed description of recurring editorial
            tendencies. A source may vary across issues and periods.
          </p>
        </AnalysisPanel>
        <AnalysisPanel title="Editorial practice">
          <p>
            Verification and transparency, separation of reporting from opinion,
            and advocacy indicators are distinct dimensions. No synthetic
            practice assessment is represented here.
          </p>
        </AnalysisPanel>
      </div>
    </div>
  );
}
