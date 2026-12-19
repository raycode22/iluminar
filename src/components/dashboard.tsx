import Link from "next/link";
import Image from "next/image";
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
import { LatestArticlesSummary } from "@/components/latest-articles-summary";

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
      <section className="dashboard-brand card bg-base-100">
        <Image
          src="/iluminar-brand.png"
          alt="Iluminar logo"
          width={512}
          height={512}
        />
        <div className="dashboard-brand-copy">
          <p className="eyebrow">Philippine news intelligence</p>
          <h2>See Philippine news in context.</h2>
          <p>
            Compare how stories are covered across sources, framing, and
            evidence.
          </p>
        </div>
      </section>

      <section className="dashboard-grid">
        <LatestArticlesSummary />
      </section>

      <section className="notice alert alert-info" role="note">
        <strong>Demonstration data</strong>
        <span>
          These are synthetic examples. No real publisher classifications,
          ownership relationships, or factual assessments are implied.
        </span>
      </section>

      <section
        className="stats stats-vertical lg:stats-horizontal metrics"
        aria-label="Dashboard summary"
      >
        <article className="stat metric-card">
          <div className="stat-title">Monitored stories</div>
          <div className="stat-value">{syntheticStories.length}</div>
          <div className="stat-desc">Fictional story fixtures</div>
        </article>
        <article className="stat metric-card">
          <div className="stat-title">Observed items</div>
          <div className="stat-value">{eligibleArticles.length}</div>
          <div className="stat-desc">Eligible synthetic item records</div>
        </article>
        <article className="stat metric-card">
          <div className="stat-title">Unique sources</div>
          <div className="stat-value">{uniqueSourceCount}</div>
          <div className="stat-desc">Synthetic source endpoints</div>
        </article>
      </section>

      <section className="dashboard-grid">
        <article className="panel card bg-base-100">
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

        <article className="panel card bg-base-100">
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
