export default function CoveragePage() {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Coverage comparison</p>
          <h2>Coverage share and gaps</h2>
        </div>
      </div>
      <div className="method-note">
        Coverage calculations require a disclosed story, time window, source
        sample, unique-source count, denominator, and unclassified count.
      </div>
    </section>
  );
}
