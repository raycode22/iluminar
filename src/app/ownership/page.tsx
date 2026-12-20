import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { AnalyticalLayerHeader } from "@/components/analytical-layer";
import { db } from "@/server/db";
import { entities, entityRelationships } from "@/server/db/schema";
import { formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

type RelationshipRow = {
  id: string;
  subjectName: string;
  relatedName: string;
  relationshipType: string;
  status: string;
  reviewStatus: string;
  evidenceStatus: string;
  confidence: number | null;
  validFrom: Date | null;
  validTo: Date | null;
  rationale: string | null;
};

async function loadRelationships(): Promise<RelationshipRow[] | null> {
  try {
    const subject = alias(entities, "subject_entity");
    const related = alias(entities, "related_entity");
    return await db
      .select({
        id: entityRelationships.id,
        subjectName: subject.canonicalName,
        relatedName: related.canonicalName,
        relationshipType: entityRelationships.relationshipType,
        status: entityRelationships.status,
        reviewStatus: entityRelationships.reviewStatus,
        evidenceStatus: entityRelationships.evidenceStatus,
        confidence: entityRelationships.confidence,
        validFrom: entityRelationships.validFrom,
        validTo: entityRelationships.validTo,
        rationale: entityRelationships.rationale,
      })
      .from(entityRelationships)
      .innerJoin(subject, eq(entityRelationships.subjectEntityId, subject.id))
      .innerJoin(related, eq(entityRelationships.relatedEntityId, related.id))
      .orderBy(desc(entityRelationships.createdAt))
      .limit(12);
  } catch {
    return null;
  }
}

export default async function OwnershipPage() {
  const relationships = await loadRelationships();
  return (
    <div className="analysis-page">
      <PageIntro
        eyebrow={
          relationships?.length ? "Stored records" : "No reviewed records"
        }
        title="Ownership and Conflict Watch"
        description="Documented ownership and control relationships are disclosed as context. Counts and classifications are never invented."
      />
      <AnalyticalLayerHeader
        layer="Layer 1 · Media landscape"
        question="Who owns or controls a source, and what relationships are documented?"
        neededData="Verified ownership or control records with evidence references, effective dates, and an explicit review state."
        available={
          relationships === null
            ? "Unavailable: relationship records could not be read."
            : `${relationships.length} relationship record${
                relationships.length === 1 ? "" : "s"
              } in this view (up to 12 shown); ${
                relationships.filter((row) => row.reviewStatus !== "draft")
                  .length
              } with a non-draft review status.`
        }
        limitation="A documented relationship is context, not proof that owners shaped coverage."
      />
      {relationships === null ? (
        <p className="registry-message registry-error" role="alert">
          Relationship records are temporarily unavailable. No figures are
          substituted.
        </p>
      ) : relationships.length === 0 ? (
        <AnalysisPanel title="No assessed records" description="Empty state">
          <p>
            This view will list documented ownership, control, and affiliation
            relationships between publishers and other entities. Each record
            must carry evidence references, an effective period, confidence
            where available, and a review state. A relationship is context, not
            proof of editorial interference.
          </p>
          <p>
            Nothing is displayed here until such records are reviewed. Read the{" "}
            <Link className="quiet-link" href="/methodology">
              methodology
            </Link>{" "}
            or the{" "}
            <Link className="quiet-link" href="/operations/relationships">
              relationship review operations
            </Link>{" "}
            page.
          </p>
          <p>
            Synthetic examples remain available only at the explicitly labeled{" "}
            <Link className="quiet-link" href="/demo/ownership">
              ownership demo
            </Link>
            .
          </p>
        </AnalysisPanel>
      ) : (
        <AnalysisPanel
          title="Documented relationships"
          description="Newest first, limited to 12. Review states are shown exactly as stored."
        >
          <div className="story-grid">
            {relationships.map((relationship) => (
              <article className="story-card" key={relationship.id}>
                <div className="story-card-topline">
                  <span className="story-card-publishers">
                    {relationship.subjectName} → {relationship.relatedName}
                  </span>
                  <span className="story-card-review">
                    Review: {relationship.reviewStatus}
                  </span>
                </div>
                <h3>{relationship.relationshipType.replaceAll("_", " ")}</h3>
                <p className="story-card-meta">
                  Status: {relationship.status} · Evidence:{" "}
                  {relationship.evidenceStatus}
                  {relationship.confidence === null
                    ? ""
                    : ` · Confidence ${relationship.confidence} of 100`}
                </p>
                {relationship.rationale ? (
                  <p className="story-card-excerpt">{relationship.rationale}</p>
                ) : null}
                <p className="story-card-meta">
                  Valid {formatManilaDate(relationship.validFrom, "date")} –{" "}
                  {relationship.validTo
                    ? formatManilaDate(relationship.validTo, "date")
                    : "present"}
                </p>
              </article>
            ))}
          </div>
        </AnalysisPanel>
      )}
    </div>
  );
}
