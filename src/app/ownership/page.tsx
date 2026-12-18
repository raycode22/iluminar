import {
  AnalysisPanel,
  MethodologyNote,
  PageIntro,
  StatusTag,
  SyntheticNotice,
} from "@/components/analysis-components";
import { syntheticOwnershipIllustration } from "@/domain/media-intelligence";

export default function OwnershipPage() {
  const [relatedEntity, subjectEntity] =
    syntheticOwnershipIllustration.entities;
  const relationship = syntheticOwnershipIllustration.relationship;

  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow="Layer 1 · Ownership and institutional context"
        title="Ownership and Conflict Watch"
        description="Inspect dated relationships between distinct entities with evidence, verification state, source references, review history, and corrections. A relationship disclosure is context—not proof of editorial interference or corruption."
      />
      <SyntheticNotice />

      <AnalysisPanel
        title="Relationship ledger"
        description="Legal ownership, parent entities, beneficial ownership, control, funding, business interests, and institutional associations are represented as separate relationship records."
      >
        <div
          className="table-scroll-region"
          role="region"
          aria-label="Synthetic ownership relationship ledger"
          tabIndex={0}
        >
          <table className="table table-zebra data-table">
            <caption className="sr-only">
              Fictional relationship ledger example
            </caption>
            <thead>
              <tr>
                <th scope="col">Involved entities</th>
                <th scope="col">Relationship type</th>
                <th scope="col">Verification state</th>
                <th scope="col">Evidence / source reference</th>
                <th scope="col">Effective dates / review</th>
                <th scope="col">Disclosure</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">
                  {relatedEntity.name}
                  <span className="table-secondary">Illustrative parent</span>
                  <span className="table-secondary">{subjectEntity.name}</span>
                  <span className="table-secondary">Illustrative newsroom</span>
                </th>
                <td>{relationship.type}</td>
                <td>
                  <StatusTag tone="warning">{relationship.status}</StatusTag>
                </td>
                <td>
                  {relationship.sourceReference}
                  <span className="table-secondary">
                    No external document or real-world source is represented.
                  </span>
                </td>
                <td>
                  {relationship.effectivePeriod}
                  <span className="table-secondary">
                    Review history: synthetic demonstration only; no human
                    review recorded.
                  </span>
                </td>
                <td>{relationship.rationale}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <MethodologyNote>
          This row exists only to demonstrate the relationship interface.
          Iluminar contains no real ownership or institutional relationship
          findings in this synthetic dataset.
        </MethodologyNote>
      </AnalysisPanel>

      <AnalysisPanel
        title="Evidence and relationship states"
        description="Relationships retain type, involved entities, supporting and countervailing evidence, dates, source references, method, reviewer history, and dispute/correction state."
      >
        <div className="relationship-state-grid">
          <article>
            <h4>Verified fact</h4>
            <p>
              Requires reliable, dated evidence and a documented human review.
            </p>
          </article>
          <article>
            <h4>Attributed claim</h4>
            <p>
              Identifies who made the claim; it is not upgraded to a verified
              relationship by attribution alone.
            </p>
          </article>
          <article>
            <h4>Alleged or disputed</h4>
            <p>
              Preserves the allegation or dispute state and its response,
              without presenting it as established fact.
            </p>
          </article>
          <article>
            <h4>Historical or inferred</h4>
            <p>
              Separates time-bounded historical records from associations or
              analytical inferences.
            </p>
          </article>
        </div>
      </AnalysisPanel>

      <AnalysisPanel
        title="Conflict Watch disclosure"
        description="A future alert may surface a documented relationship relevant to a story or article; it must explain the exact relationship and evidence."
      >
        <p>
          No Conflict Watch alert is generated from this fixture. A relationship
          alone does not demonstrate editorial influence, misconduct, or
          compromised reporting. Disputes and correction history must remain
          available to readers.
        </p>
      </AnalysisPanel>
    </div>
  );
}
