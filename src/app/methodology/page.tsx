import Link from "next/link";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { DataDisclosure } from "@/components/reader";

export const metadata = {
  title: "How Iluminar reads the news · Iluminar",
};

const layers = [
  {
    href: "/landscape",
    title: "Media Landscape",
    question:
      "Who is this source, who owns or controls it, and what is documented about its practice and focus?",
  },
  {
    href: "/coverage",
    title: "Coverage Comparison",
    question:
      "Which sources appear in this observed sample, how is attention distributed, and how do headlines frame the same story?",
  },
  {
    href: "/claims",
    title: "Claim Analysis",
    question:
      "What specific factual claim was made, and what supporting, contradicting, qualifying, or inconclusive evidence exists?",
  },
] as const;

const dimensions = [
  [
    "Political alignment",
    "Documented party or coalition ties and recurring alignment. Time-bounded, and separate from formal affiliation.",
  ],
  [
    "Institutional orientation",
    "How a source treats specific institutions and issues. One universal stance is not assumed.",
  ],
  [
    "Editorial perspective",
    "Editorial priorities, newsroom practice, and patterns in what is emphasized or scrutinized.",
  ],
  [
    "Ownership and interests",
    "Verified ownership, control, funding, and documented relationships, kept apart from allegations and inference.",
  ],
  [
    "Issue-based perspective",
    "Positions that may differ by issue: labor, economy, foreign policy, rights, environment, health, education, and more.",
  ],
  [
    "Geographic perspective",
    "National, regional, provincial, local, community, or diaspora focus, including whose experiences are represented.",
  ],
  [
    "Coverage diversity",
    "Which monitored sources cover an event and which do not appear in the observed sample. Absence never implies intent.",
  ],
  [
    "Article framing",
    "Wording, sources quoted, facts emphasized, context included or absent, tone, and narrative of one item. It does not define the publisher.",
  ],
] as const;

const orientations = [
  "Grassroots / Progressive Left",
  "Opposition / Administration-Critical",
  "Institutional / Corporate Center",
  "Establishment / Pro-Administration",
  "Populist / Factional-Partisan",
] as const;

export default function MethodologyPage() {
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Methodology"
        title="How Iluminar reads the news"
        description="Iluminar describes Philippine media through separate questions. Evidence, uncertainty, and the limits of the sample stay visible, and nothing is collapsed into one bias or credibility score."
      />

      <AnalysisPanel
        title="Three layers, three questions"
        description="The layers may share evidence, but they never share a single score."
      >
        <ul className="layer-grid">
          {layers.map((layer) => (
            <li key={layer.href}>
              <Link className="layer-card" href={layer.href}>
                <strong>{layer.title}</strong>
                <span>{layer.question}</span>
              </Link>
            </li>
          ))}
        </ul>
      </AnalysisPanel>

      <AnalysisPanel
        title="Eight analytical dimensions"
        description="Each dimension answers a different question and is reported separately."
      >
        <ol className="evidence-list">
          {dimensions.map(([title, detail]) => (
            <li key={title}>
              <strong>{title}</strong>
              <p>{detail}</p>
            </li>
          ))}
        </ol>
        <p className="method-note">
          Related layers:{" "}
          <Link className="quiet-link" href="/framing">
            headline and framing matrix
          </Link>{" "}
          and{" "}
          <Link className="quiet-link" href="/ownership">
            ownership and Conflict Watch
          </Link>
          .
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Five orientation umbrellas"
        description="These are descriptive labels, not a universal left-right line, moral ranking, credibility ranking, or truth score."
      >
        <ol className="evidence-list">
          {orientations.map((orientation) => (
            <li key={orientation}>
              <strong>{orientation}</strong>
            </li>
          ))}
        </ol>
        <div className="framing-badges">
          {[
            "Mixed / Issue-Dependent",
            "Unclassified",
            "Insufficient Evidence",
            "Under Review",
          ].map((state) => (
            <span className="signal-chip" key={state}>
              {state}
            </span>
          ))}
        </div>
        <p className="method-note">
          Labels are time-bound and may change with the political period,
          evidence, or issue. A source may be mixed or issue-dependent. An
          administration-critical source is not automatically progressive, and a
          commercial newsroom is not automatically neutral.
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="What the numbers can and cannot say"
        description="Each limit is part of the result, not a footnote."
      >
        <ul className="evidence-list">
          <li>
            <strong>Coverage share needs a disclosed denominator.</strong>
            <p>
              Every share names the observed sample, time window, and unit. Gaps
              describe disparities inside that sample, not proof of suppression,
              censorship, coordination, or intent.
            </p>
          </li>
          <li>
            <strong>Ownership context is not proof of interference.</strong>
            <p>
              Documented relationships are disclosed as context. They do not by
              themselves show that owners shaped coverage.
            </p>
          </li>
          <li>
            <strong>Article framing is not factual accuracy.</strong>
            <p>
              Framing describes emphasis, wording, and context. Whether a claim
              is true is assessed separately, with evidence.
            </p>
          </li>
          <li>
            <strong>AI output is not evidence.</strong>
            <p>
              Machine drafts are labeled and never presented as verified
              findings. Consequential public labels require human review.
            </p>
          </li>
        </ul>
      </AnalysisPanel>

      <AnalysisPanel
        title="What is unavailable in this deployment"
        description="Missing analysis is shown as missing rather than estimated."
      >
        <dl className="coverage-count-list">
          <div>
            <dt>Live AI analysis</dt>
            <dd>
              Not available to readers. Running framing or agent analysis needs
              a configured model provider and an authorized editor session, and
              it never runs automatically.
            </dd>
          </div>
          <div>
            <dt>Assessed records</dt>
            <dd>
              No human-reviewed source classifications or assessed claims exist
              in the current sample, and no reviewed sufficiency policy is
              configured. Coverage Share percentages and claim assessments are
              therefore withheld instead of estimated.
            </dd>
          </div>
        </dl>
      </AnalysisPanel>

      <DataDisclosure>
        Iluminar reports on the sources it can lawfully collect. The monitored
        sample is not complete coverage of Philippine media, and an empty or
        unassessed state is not evidence about the rest of the press.
      </DataDisclosure>
    </div>
  );
}
