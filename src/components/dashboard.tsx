import Link from "next/link";
import { calculateObservedCoverage } from "@/domain/coverage";
import {
  getSyntheticCoverageRecords,
  syntheticCoverageWindow,
} from "@/domain/demo-data";
import {
  syntheticArticles,
  demonstrationMethodologyVersion,
  syntheticStories,
} from "@/domain/media-intelligence";

const eligibleArticles = syntheticArticles.filter(
  (article) => article.eligible,
);
const uniqueSourceCount = new Set(
  eligibleArticles.map((article) => article.sourceId),
).size;
const featuredStory = syntheticStories[0];

if (!featuredStory) {
  throw new Error("Synthetic dashboard requires at least one story");
}

const featuredCoverage = calculateObservedCoverage({
  storyId: featuredStory.id,
  methodologyVersion: demonstrationMethodologyVersion,
  items: getSyntheticCoverageRecords(featuredStory.id),
  window: syntheticCoverageWindow,
});

const buckets = [
  {
    key: "grassroots_watchdog",
    label: "Grassroots / Watchdog & Administration-Critical",
  },
  {
    key: "institutional_corporate",
    label: "Institutional / Corporate Center",
  },
  { key: "establishment_factional", label: "Establishment / Factional" },
] as const;

export function Dashboard() {
  return (
    <div className="dashboard">
      <section className="notice" role="note">
        <strong>Demonstration data</strong>
        <span>
          These are synthetic examples. No real publisher classifications,
          ownership relationships, or factual assessments are implied.
        </span>
      </section>

      <section className="metrics" aria-label="Dashboard summary">
        <article className="metric-card">
          <p>Monitored stories</p>
          <strong>{syntheticStories.length}</strong>
          <span>Fictional story fixtures</span>
        </article>
        <article className="metric-card">
          <p>Observed items</p>
          <strong>{eligibleArticles.length}</strong>
          <span>Eligible synthetic item records</span>
        </article>
        <article className="metric-card">
          <p>Unique sources</p>
          <strong>{uniqueSourceCount}</strong>
          <span>Synthetic source endpoints</span>
        </article>
      </section>

      <section className="dashboard-grid">
        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Story intelligence</p>
              <h2>Developing stories</h2>
            </div>
            <Link href="/stories">View all</Link>
          </div>
          <div className="story-list">
            {syntheticStories.map((story) => {
              const storyArticles = eligibleArticles.filter(
                (article) => article.storyId === story.id,
              );
              const sources = new Set(
                storyArticles.map((article) => article.sourceId),
              ).size;
              return (
                <article className="story-row" key={story.id}>
                  <div>
                    <h3>{story.title}</h3>
                    <p>{story.summary}</p>
                  </div>
                  <div className="story-meta">
                    <span>{sources} source endpoints</span>
                    <span>{storyArticles.length} items</span>
                  </div>
                </article>
              );
            })}
          </div>
          <p className="method-note">
            Window: {syntheticCoverageWindow.start.slice(0, 10)} through{" "}
            {syntheticCoverageWindow.end.slice(0, 10)} (UTC).
          </p>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Coverage share</p>
              <h2>Observed sample</h2>
            </div>
          </div>
          <dl className="coverage-count-list">
            {buckets.map(({ key, label }) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {featuredCoverage.bucketCounts[key]} /{" "}
                  {featuredCoverage.denominator}
                </dd>
              </div>
            ))}
          </dl>
          <p className="method-note">
            {featuredStory.title}. {featuredCoverage.uniquePublisherCount}{" "}
            unique publishers; {featuredCoverage.stateCounts.unclassified}{" "}
            unclassified items. Percentages are not shown because no
            human-reviewed sample-sufficiency policy is configured.
          </p>
        </article>
      </section>
    </div>
  );
}
