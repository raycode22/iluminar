import Link from "next/link";

const stories = [
  {
    title: "Metro transport fare policy under review",
    summary: "Synthetic sample story for validating cross-source comparison.",
    sources: 12,
    updates: "2h",
  },
  {
    title: "Provincial water infrastructure update",
    summary: "Demonstration cluster with regional and national source facets.",
    sources: 8,
    updates: "5h",
  },
  {
    title: "Public health advisory timeline",
    summary: "Synthetic example for claims and evidence presentation.",
    sources: 15,
    updates: "7h",
  },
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
          <strong>24</strong>
          <span>Sample window: last 24 hours</span>
        </article>
        <article className="metric-card">
          <p>Observed items</p>
          <strong>186</strong>
          <span>Not audience reach or total coverage</span>
        </article>
        <article className="metric-card">
          <p>Unique sources</p>
          <strong>31</strong>
          <span>Synthetic monitored sample</span>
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
            {stories.map((story) => (
              <article className="story-row" key={story.title}>
                <div>
                  <h3>{story.title}</h3>
                  <p>{story.summary}</p>
                </div>
                <div className="story-meta">
                  <span>{story.sources} sources</span>
                  <span>{story.updates} ago</span>
                </div>
              </article>
            ))}
          </div>
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Coverage share</p>
              <h2>Observed sample</h2>
            </div>
          </div>
          <div className="coverage-bars" aria-label="Synthetic coverage share">
            <div>
              <span>Grassroots / Watchdog</span>
              <div className="bar">
                <i style={{ width: "32%" }} />
              </div>
              <strong>32%</strong>
            </div>
            <div>
              <span>Institutional / Corporate</span>
              <div className="bar">
                <i style={{ width: "44%" }} />
              </div>
              <strong>44%</strong>
            </div>
            <div>
              <span>Establishment / Factional</span>
              <div className="bar">
                <i style={{ width: "24%" }} />
              </div>
              <strong>24%</strong>
            </div>
          </div>
          <p className="method-note">
            Synthetic counts. Percentages require the disclosed denominator,
            time window, unique sources, and unclassified items.
          </p>
        </article>
      </section>
    </div>
  );
}
