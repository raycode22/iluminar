export default function StoriesPage() {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Story intelligence</p>
          <h2>Stories</h2>
        </div>
      </div>
      <div className="method-note">
        Story clustering is not yet backed by the local database. This view
        awaits reviewed ingestion and clustering methods.
      </div>
    </section>
  );
}
