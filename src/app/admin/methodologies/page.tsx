import { asc, count, desc } from "drizzle-orm";
import { AnalysisPanel, PageIntro } from "@/components/analysis-components";
import { formatManilaDate } from "@/lib/presentation";
import { db } from "@/server/db";
import {
  articleRelevanceReviews,
  framingAssessments,
  methodologyVersions,
  orientationAssessments,
} from "@/server/db/schema";

export const dynamic = "force-dynamic";

const VERSION_LIMIT = 500;

type MethodologyVersionRow = {
  id: string;
  name: string;
  version: string;
  effectiveAt: Date;
  publicationState: string;
  changeRationale: string | null;
};

type VersionAssessmentCounts = {
  framing: number;
  orientation: number;
};

type AssessmentCountResult = {
  byVersionId: Map<string, VersionAssessmentCounts>;
  relevanceByLabel: Map<string, number>;
  unavailable: string[];
};

async function readVersions(): Promise<MethodologyVersionRow[] | null> {
  try {
    return await db
      .select({
        id: methodologyVersions.id,
        name: methodologyVersions.name,
        version: methodologyVersions.version,
        effectiveAt: methodologyVersions.effectiveAt,
        publicationState: methodologyVersions.publicationState,
        changeRationale: methodologyVersions.changeRationale,
      })
      .from(methodologyVersions)
      .orderBy(
        asc(methodologyVersions.name),
        desc(methodologyVersions.effectiveAt),
        asc(methodologyVersions.version),
      )
      .limit(VERSION_LIMIT);
  } catch {
    return null;
  }
}

/**
 * Counts stored assessments per methodology version. Framing and orientation
 * reference versions by id; relevance reviews store a free-text version label.
 * A failed count marks only its own source unavailable.
 */
async function readAssessmentCounts(): Promise<AssessmentCountResult> {
  const byVersionId = new Map<string, VersionAssessmentCounts>();
  const relevanceByLabel = new Map<string, number>();
  const unavailable: string[] = [];

  const framingResult = await db
    .select({
      methodologyVersionId: framingAssessments.methodologyVersionId,
      value: count(),
    })
    .from(framingAssessments)
    .groupBy(framingAssessments.methodologyVersionId)
    .then((rows) => rows)
    .catch(() => null);
  if (framingResult === null) {
    unavailable.push("framing assessments");
  } else {
    for (const row of framingResult) {
      const existing = byVersionId.get(row.methodologyVersionId) ?? {
        framing: 0,
        orientation: 0,
      };
      byVersionId.set(row.methodologyVersionId, {
        ...existing,
        framing: Number(row.value),
      });
    }
  }

  const orientationResult = await db
    .select({
      methodologyVersionId: orientationAssessments.methodologyVersionId,
      value: count(),
    })
    .from(orientationAssessments)
    .groupBy(orientationAssessments.methodologyVersionId)
    .then((rows) => rows)
    .catch(() => null);
  if (orientationResult === null) {
    unavailable.push("orientation assessments");
  } else {
    for (const row of orientationResult) {
      const existing = byVersionId.get(row.methodologyVersionId) ?? {
        framing: 0,
        orientation: 0,
      };
      byVersionId.set(row.methodologyVersionId, {
        ...existing,
        orientation: Number(row.value),
      });
    }
  }

  const relevanceResult = await db
    .select({
      methodologyVersion: articleRelevanceReviews.methodologyVersion,
      value: count(),
    })
    .from(articleRelevanceReviews)
    .groupBy(articleRelevanceReviews.methodologyVersion)
    .then((rows) => rows)
    .catch(() => null);
  if (relevanceResult === null) {
    unavailable.push("article relevance reviews");
  } else {
    for (const row of relevanceResult) {
      relevanceByLabel.set(row.methodologyVersion, Number(row.value));
    }
  }

  return { byVersionId, relevanceByLabel, unavailable };
}

function CountCell({
  framing,
  orientation,
  relevance,
  relevanceUnavailable,
}: {
  framing: number;
  orientation: number;
  relevance: number;
  relevanceUnavailable: boolean;
}) {
  const total = framing + orientation + relevance;
  if (total === 0) {
    return (
      <div className="grid gap-0.5">
        <span className="table-secondary">No assessments recorded</span>
        {relevanceUnavailable ? (
          <span className="table-secondary">
            Relevance review counts unavailable.
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <div className="grid gap-0.5 text-xs">
      <span>Total: {total}</span>
      <span className="table-secondary">
        Framing {framing} · Orientation {orientation} · Relevance{" "}
        {relevanceUnavailable ? "unavailable" : relevance}
      </span>
    </div>
  );
}

export default async function AdminMethodologiesPage() {
  const [versions, assessmentCounts] = await Promise.all([
    readVersions(),
    readAssessmentCounts(),
  ]);
  const relevanceUnavailable = assessmentCounts.unavailable.includes(
    "article relevance reviews",
  );

  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Methodologies"
        description="Registered methodology versions with their effective dates, publication state, and how many stored assessments reference each one. This page is read-only."
      />

      <AnalysisPanel
        title="Version registry"
        description={`At most ${VERSION_LIMIT} versions are listed, ordered by name and then newest effective date.`}
      >
        {versions === null ? (
          <p className="registry-message registry-error" role="alert">
            Methodology versions are unavailable, so nothing is listed. No
            versions or counts are guessed.
          </p>
        ) : versions.length === 0 ? (
          <p className="registry-message" role="status">
            No methodology versions are registered yet.
          </p>
        ) : (
          <>
            {assessmentCounts.unavailable.length > 0 ? (
              <p className="registry-message registry-error" role="alert">
                Some assessment counts are unavailable:{" "}
                {assessmentCounts.unavailable.join(", ")}. Counts that are shown
                remain exact.
              </p>
            ) : null}
            <div className="table-scroll-region">
              <table className="table table-zebra data-table">
                <caption className="table-secondary">
                  Methodology versions and stored assessment counts
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Version</th>
                    <th scope="col">Effective date</th>
                    <th scope="col">Publication state</th>
                    <th scope="col">Assessment counts</th>
                    <th scope="col">Change rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((row) => {
                    const counts = assessmentCounts.byVersionId.get(row.id);
                    return (
                      <tr key={row.id}>
                        <th scope="row">{row.name}</th>
                        <td>{row.version}</td>
                        <td>{formatManilaDate(row.effectiveAt, "date")}</td>
                        <td>{row.publicationState}</td>
                        <td>
                          <CountCell
                            framing={counts?.framing ?? 0}
                            orientation={counts?.orientation ?? 0}
                            relevance={
                              assessmentCounts.relevanceByLabel.get(
                                row.version,
                              ) ?? 0
                            }
                            relevanceUnavailable={relevanceUnavailable}
                          />
                          {relevanceUnavailable ? null : (
                            <span className="table-secondary">
                              Relevance reviews matched by stored version label.
                            </span>
                          )}
                        </td>
                        <td>
                          {row.changeRationale ?? (
                            <span className="table-secondary">
                              No rationale recorded
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="How methodology history works"
        description="Why this page has no editing controls."
      >
        <p className="m-0">
          Methodology changes are append-only: a revision registers a new
          version instead of altering an existing one. Historical assessments
          keep the version they were recorded with, so the counts here describe
          stored records, not current editorial practice.
        </p>
        <p className="methodology-note m-0">
          Framing and orientation assessments reference a version by id. Article
          relevance reviews store a free-text version label, so they are counted
          only when that label matches a registered version string.
        </p>
      </AnalysisPanel>
    </div>
  );
}
