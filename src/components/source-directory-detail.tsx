"use client";

import Link from "next/link";
import { SourceMetadataVerification } from "@/components/source-metadata-verification";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  getSourceRoleLabel,
  sourceRoleReviewStatusSchema,
  sourceRoleSchema,
} from "@/modules/sources/taxonomy";

const detailSchema = z.object({
  displayName: z.string(),
  sourceType: z.string().nullable(),
  coverageFocus: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  candidateFeedUrl: z.string().nullable(),
  feedStatusClaim: z.string().nullable(),
  socialPresenceNotes: z.string().nullable(),
  verificationNotes: z.string().nullable(),
  notes: z.string().nullable(),
  rawHeaders: z.array(z.string()),
  rawCells: z.array(z.string()),
  endpointId: z.string().uuid().nullable(),
  policy: z
    .object({
      approvalStatus: z.string(),
      authorizationStatus: z.string().optional(),
      collectionMethod: z.string(),
      termsUrl: z.string(),
      reviewedAt: z.string(),
      restrictions: z.array(z.string()).optional(),
      approvedScope: z.string().nullable().optional(),
      approvedMetadataFields: z.array(z.string()).optional(),
      retentionRestriction: z.string().nullable().optional(),
      attributionRequirement: z.string().nullable().optional(),
      excerptRestriction: z.string().nullable().optional(),
      commercialUseRestriction: z.string().nullable().optional(),
      reviewDueAt: z.string().nullable().optional(),
      expiresAt: z.string().nullable().optional(),
      supportingEvidence: z.array(z.record(z.string(), z.unknown())).optional(),
      contactHistory: z.array(z.record(z.string(), z.unknown())).optional(),
    })
    .nullable()
    .optional(),
  endpoint: z
    .object({
      id: z.string().uuid(),
      url: z.string(),
      status: z.string(),
      validationStatus: z.string(),
      feedVerificationStatus: z.string(),
      feedLastCheckedAt: z.string().nullable(),
      feedLastSuccessfulAt: z.string().nullable(),
      feedLastError: z.string().nullable(),
      feedParserResult: z.record(z.string(), z.unknown()).nullable(),
      feedVerificationMethod: z.string().nullable(),
      language: z.string().nullable(),
      geographicCoverage: z.array(z.string()),
      termsReviewed: z.boolean(),
      deactivatedAt: z.string().nullable(),
    })
    .nullable(),
  roles: z.array(
    z.object({
      id: z.string().uuid(),
      role: sourceRoleSchema,
      reviewStatus: sourceRoleReviewStatusSchema,
      rationale: z.string().nullable(),
      evidenceReferences: z.array(z.record(z.string(), z.unknown())),
    }),
  ),
  roleReviewHistory: z.array(
    z.object({
      history: z.object({
        id: z.string().uuid(),
        reviewerUserId: z.string().uuid().nullable(),
        previousStatus: sourceRoleReviewStatusSchema.nullable(),
        nextStatus: sourceRoleReviewStatusSchema,
        rationale: z.string(),
        evidenceReferences: z.array(z.record(z.string(), z.unknown())),
        createdAt: z.string(),
      }),
      role: sourceRoleSchema,
    }),
  ),
  verificationHistory: z.array(
    z.object({
      id: z.string().uuid(),
      status: z.string(),
      robotsStatus: z.string().nullable(),
      httpStatus: z.number().nullable(),
      parserResult: z.record(z.string(), z.unknown()).nullable(),
      error: z.string().nullable(),
      method: z.string(),
      checkedAt: z.string(),
    }),
  ),
});

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "Not recorded";
  return JSON.stringify(value) ?? String(value);
}

export function SourceDirectoryDetail({ entryId }: { entryId: string }) {
  const [record, setRecord] = useState<z.infer<typeof detailSchema> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [roleReviewInputs, setRoleReviewInputs] = useState<
    Record<string, { rationale: string; sourceUrl: string; note: string }>
  >({});
  const [reviewingRoleId, setReviewingRoleId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/source-directory/${entryId}`, {
          signal: controller.signal,
        });
        const body: unknown = await response.json();
        if (!response.ok) {
          const apiMessage =
            body &&
            typeof body === "object" &&
            "error" in body &&
            body.error &&
            typeof body.error === "object" &&
            "message" in body.error &&
            typeof body.error.message === "string"
              ? body.error.message
              : "The source record could not be loaded.";
          throw new Error(apiMessage);
        }
        const responseSchema = z.object({ data: detailSchema });
        setRecord(responseSchema.parse(body).data);
      } catch (loadError) {
        if (loadError instanceof Error && loadError.name === "AbortError") {
          return;
        }
        setError(
          loadError instanceof Error
            ? loadError.message
            : "The source record could not be loaded.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [entryId]);

  async function verifyFeed() {
    setVerifying(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/source-directory/${entryId}/verify-feed`,
        { method: "POST" },
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        const apiMessage =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Feed verification failed.";
        throw new Error(apiMessage);
      }
      setMessage("Feed verification completed. The endpoint remains inactive.");
      const refreshedResponse = await fetch(`/api/source-directory/${entryId}`);
      const updated: unknown = await refreshedResponse.json();
      if (!refreshedResponse.ok) {
        throw new Error(
          "Feed verification was saved but the record could not refresh.",
        );
      }
      setRecord(z.object({ data: detailSchema }).parse(updated).data);
    } catch (verifyError) {
      setError(
        verifyError instanceof Error
          ? verifyError.message
          : "Feed verification failed.",
      );
    } finally {
      setVerifying(false);
    }
  }

  async function runIngestion() {
    if (!record?.endpoint) return;
    setIngesting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/ingestion/run/${record.endpoint.id}`, {
        method: "POST",
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const apiMessage =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Source ingestion failed.";
        throw new Error(apiMessage);
      }
      const result = z
        .object({
          data: z.object({
            status: z.string(),
            itemsSeen: z.number(),
            itemsCreated: z.number(),
            duplicatesFound: z.number(),
          }),
        })
        .parse(body).data;
      setMessage(
        `Ingestion ${result.status}: ${result.itemsSeen} items seen, ${result.itemsCreated} created, ${result.duplicatesFound} duplicates.`,
      );
    } catch (ingestionError) {
      setError(
        ingestionError instanceof Error
          ? ingestionError.message
          : "Source ingestion failed.",
      );
    } finally {
      setIngesting(false);
    }
  }

  async function reviewRole(
    roleId: string,
    reviewStatus: "reviewed" | "rejected",
  ) {
    const input = roleReviewInputs[roleId];
    let evidenceUrl: URL;
    try {
      evidenceUrl = new URL(input?.sourceUrl ?? "");
    } catch {
      setError("Enter a valid HTTP or HTTPS evidence URL.");
      return;
    }
    if (
      !input ||
      input.rationale.trim().length < 10 ||
      !input.note.trim() ||
      !["http:", "https:"].includes(evidenceUrl.protocol) ||
      evidenceUrl.username ||
      evidenceUrl.password
    ) {
      setError(
        "Provide a rationale, a credential-free HTTP(S) evidence URL, and an evidence note.",
      );
      return;
    }
    setError("");
    setMessage("");
    setReviewingRoleId(roleId);
    try {
      const response = await fetch(
        `/api/source-directory/${entryId}/roles/${roleId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            reviewStatus,
            rationale: input.rationale,
            evidenceReferences: [
              { sourceUrl: input.sourceUrl, note: input.note },
            ],
          }),
        },
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        const apiMessage =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Source role review could not be saved.";
        throw new Error(apiMessage);
      }
      const refreshedResponse = await fetch(`/api/source-directory/${entryId}`);
      const updated: unknown = await refreshedResponse.json();
      if (!refreshedResponse.ok) {
        throw new Error(
          "Role review was saved but the source record could not refresh.",
        );
      }
      setRecord(z.object({ data: detailSchema }).parse(updated).data);
      setMessage("Evidence-backed source-role decision recorded.");
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : "Source role review could not be saved.",
      );
    } finally {
      setReviewingRoleId(null);
    }
  }

  if (loading) return <p role="status">Loading source record…</p>;
  if (error && !record) return <p role="alert">{error}</p>;
  if (!record) return <p role="alert">Source record is unavailable.</p>;

  const website = safeHttpUrl(record.websiteUrl);
  const feed = safeHttpUrl(record.candidateFeedUrl);

  return (
    <div className="source-directory-detail">
      <Link href="/sources">Back to source registry</Link>
      {error ? (
        <p className="registry-message registry-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="registry-message" role="status">
          {message}
        </p>
      ) : null}

      <section className="registry-detail-grid" aria-label="Source details">
        <article>
          <h2>Directory information</h2>
          <dl>
            <dt>Name</dt>
            <dd>{record.displayName}</dd>
            <dt>CSV type</dt>
            <dd>{record.sourceType || "Not specified"}</dd>
            <dt>Coverage / focus</dt>
            <dd>{record.coverageFocus || "Not specified"}</dd>
            <dt>Website</dt>
            <dd>
              {website ? (
                <a href={website} rel="noreferrer" target="_blank">
                  {website}
                </a>
              ) : (
                "Not provided"
              )}
            </dd>
            <dt>Candidate feed URL</dt>
            <dd>
              {feed ? (
                <a href={feed} rel="noreferrer" target="_blank">
                  {feed}
                </a>
              ) : (
                "No candidate feed"
              )}
            </dd>
            <dt>CSV feed-status claim</dt>
            <dd>{record.feedStatusClaim || "No claim"}</dd>
            <dt>Social presence / notes</dt>
            <dd>{record.socialPresenceNotes || "Not provided"}</dd>
            <dt>Verification note</dt>
            <dd>{record.verificationNotes || "Not provided"}</dd>
            <dt>Additional notes</dt>
            <dd>{record.notes || "Not provided"}</dd>
          </dl>
          <p>
            CSV notes are retained as unverified source material. They are not
            editorial assessments, ownership evidence, or application feed
            verification.
          </p>
        </article>

        <article>
          <h2>Feed registry status</h2>
          {record.endpoint ? (
            <>
              <dl>
                <dt>Application verification</dt>
                <dd>
                  {record.endpoint.feedVerificationStatus.replaceAll("_", " ")}
                </dd>
                <dt>Authorization state</dt>
                <dd>
                  {record.policy?.authorizationStatus?.replaceAll("_", " ") ??
                    "Not reviewed"}
                </dd>
                <dt>Collection policy</dt>
                <dd>
                  {record.policy
                    ? `${record.policy.approvalStatus} · ${record.policy.collectionMethod.replaceAll("_", " ")} · reviewed ${record.policy.reviewedAt.slice(0, 10)}`
                    : "No policy review recorded"}
                  {!(
                    record.endpoint.status === "active" &&
                    !record.endpoint.deactivatedAt
                  ) && record.policy?.approvalStatus !== "approved" ? (
                    <span className="badge badge-warning">
                      Unavailable: Seeking Authorization
                    </span>
                  ) : null}
                </dd>
                {record.policy?.approvedScope ? (
                  <>
                    <dt>Approved scope</dt>
                    <dd>{record.policy.approvedScope}</dd>
                  </>
                ) : null}
                {record.policy?.restrictions?.length ? (
                  <>
                    <dt>Restrictions</dt>
                    <dd>{record.policy.restrictions.join("; ")}</dd>
                  </>
                ) : null}
                {record.policy?.retentionRestriction ? (
                  <>
                    <dt>Retention</dt>
                    <dd>{record.policy.retentionRestriction}</dd>
                  </>
                ) : null}
                <dt>Activation</dt>
                <dd>
                  {record.endpoint.status === "active" &&
                  !record.endpoint.deactivatedAt
                    ? "Active"
                    : "Inactive"}
                </dd>
                <dt>Source validation</dt>
                <dd>{record.endpoint.validationStatus.replaceAll("_", " ")}</dd>
                <dt>Terms reviewed</dt>
                <dd>{record.endpoint.termsReviewed ? "Yes" : "No"}</dd>
                <dt>Geographic coverage</dt>
                <dd>
                  {record.endpoint.geographicCoverage.length
                    ? record.endpoint.geographicCoverage.join(", ")
                    : "Not verified"}
                </dd>
                <dt>Language</dt>
                <dd>{record.endpoint.language || "Not verified"}</dd>
                <dt>Last checked</dt>
                <dd>
                  {record.endpoint.feedLastCheckedAt
                    ? new Date(
                        record.endpoint.feedLastCheckedAt,
                      ).toLocaleString()
                    : "Never"}
                </dd>
                <dt>Last successful retrieval</dt>
                <dd>
                  {record.endpoint.feedLastSuccessfulAt
                    ? new Date(
                        record.endpoint.feedLastSuccessfulAt,
                      ).toLocaleString()
                    : "Never"}
                </dd>
                <dt>Last error</dt>
                <dd>{record.endpoint.feedLastError || "None"}</dd>
                <dt>Verification method</dt>
                <dd>
                  {record.endpoint.feedVerificationMethod || "Not checked"}
                </dd>
              </dl>
              <button
                type="button"
                className="btn btn-outline btn-sm registry-action"
                onClick={() => void verifyFeed()}
                disabled={verifying || ingesting}
              >
                {verifying ? "Checking…" : "Verify candidate feed"}
              </button>
              {record.endpoint.status === "active" &&
              !record.endpoint.deactivatedAt &&
              record.endpoint.validationStatus === "validated" &&
              record.endpoint.termsReviewed ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm registry-action"
                  onClick={() => void runIngestion()}
                  disabled={ingesting || verifying}
                >
                  {ingesting ? "Ingesting…" : "Run ingestion"}
                </button>
              ) : null}
            </>
          ) : (
            <p>This source has no registered candidate feed endpoint.</p>
          )}
        </article>
      </section>

      <section className="registry-detail-section card bg-base-100">
        <h2>Source-role suggestions</h2>
        {record.roles.length ? (
          <div className="source-role-review-list">
            {record.roles.map((assignment) => (
              <article key={assignment.id}>
                <h3>
                  {getSourceRoleLabel(assignment.role)} —{" "}
                  {assignment.reviewStatus.replaceAll("_", " ")}
                </h3>
                {assignment.rationale ? <p>{assignment.rationale}</p> : null}
                {assignment.evidenceReferences.map((reference, index) => {
                  const sourceUrl =
                    typeof reference.sourceUrl === "string"
                      ? safeHttpUrl(reference.sourceUrl)
                      : null;
                  return (
                    <p
                      className="table-secondary"
                      key={`${assignment.id}-${index}`}
                    >
                      {sourceUrl ? (
                        <a href={sourceUrl} rel="noreferrer" target="_blank">
                          Evidence reference
                        </a>
                      ) : (
                        "Evidence reference"
                      )}
                      {typeof reference.note === "string"
                        ? ` — ${reference.note}`
                        : ""}
                    </p>
                  );
                })}
                {assignment.reviewStatus === "suggested" ? (
                  <form
                    className="role-review-form"
                    onSubmit={(event) => event.preventDefault()}
                  >
                    <label>
                      Review rationale
                      <textarea
                        className="textarea textarea-bordered"
                        required
                        minLength={10}
                        maxLength={3000}
                        value={roleReviewInputs[assignment.id]?.rationale ?? ""}
                        onChange={(event) =>
                          setRoleReviewInputs((current) => ({
                            ...current,
                            [assignment.id]: {
                              rationale: event.target.value,
                              sourceUrl:
                                current[assignment.id]?.sourceUrl ?? "",
                              note: current[assignment.id]?.note ?? "",
                            },
                          }))
                        }
                      />
                    </label>
                    <label>
                      Evidence URL
                      <input
                        className="input input-bordered"
                        type="url"
                        required
                        value={roleReviewInputs[assignment.id]?.sourceUrl ?? ""}
                        onChange={(event) =>
                          setRoleReviewInputs((current) => ({
                            ...current,
                            [assignment.id]: {
                              rationale:
                                current[assignment.id]?.rationale ?? "",
                              sourceUrl: event.target.value,
                              note: current[assignment.id]?.note ?? "",
                            },
                          }))
                        }
                      />
                    </label>
                    <label>
                      Evidence note
                      <input
                        className="input input-bordered"
                        required
                        maxLength={500}
                        value={roleReviewInputs[assignment.id]?.note ?? ""}
                        onChange={(event) =>
                          setRoleReviewInputs((current) => ({
                            ...current,
                            [assignment.id]: {
                              rationale:
                                current[assignment.id]?.rationale ?? "",
                              sourceUrl:
                                current[assignment.id]?.sourceUrl ?? "",
                              note: event.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                    <div className="registry-row-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm registry-action"
                        onClick={() =>
                          void reviewRole(assignment.id, "reviewed")
                        }
                        disabled={reviewingRoleId !== null}
                      >
                        {reviewingRoleId === assignment.id
                          ? "Saving…"
                          : "Confirm role"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm registry-action"
                        onClick={() =>
                          void reviewRole(assignment.id, "rejected")
                        }
                        disabled={reviewingRoleId !== null}
                      >
                        Reject suggestion
                      </button>
                    </div>
                  </form>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <p>No roles assigned.</p>
        )}
      </section>

      <section className="registry-detail-section card bg-base-100">
        <h2>Source-role review history</h2>
        {record.roleReviewHistory.length ? (
          <ul>
            {record.roleReviewHistory.map(({ history, role }) => (
              <li key={history.id}>
                {getSourceRoleLabel(role)}:{" "}
                {history.previousStatus?.replaceAll("_", " ") ?? "suggested"} to{" "}
                {history.nextStatus.replaceAll("_", " ")} — {history.rationale}{" "}
                ({new Date(history.createdAt).toLocaleString()})
              </li>
            ))}
          </ul>
        ) : (
          <p>No human role-review decisions recorded.</p>
        )}
      </section>

      <section className="registry-detail-section card bg-base-100">
        <h2>Feed verification history</h2>
        {record.verificationHistory.length ? (
          <div
            className="table-scroll-region"
            role="region"
            aria-label="Feed verification history"
            tabIndex={0}
          >
            <table className="table table-zebra data-table">
              <thead>
                <tr>
                  <th scope="col">Checked at</th>
                  <th scope="col">Result</th>
                  <th scope="col">Robots</th>
                  <th scope="col">HTTP</th>
                  <th scope="col">Parser / error</th>
                  <th scope="col">Method</th>
                </tr>
              </thead>
              <tbody>
                {record.verificationHistory.map((attempt) => (
                  <tr key={attempt.id}>
                    <td>{new Date(attempt.checkedAt).toLocaleString()}</td>
                    <td>{attempt.status.replaceAll("_", " ")}</td>
                    <td>{attempt.robotsStatus || "Not evaluated"}</td>
                    <td>{attempt.httpStatus ?? "—"}</td>
                    <td>
                      {attempt.error ||
                        formatValue(attempt.parserResult ?? "No parser result")}
                    </td>
                    <td>{attempt.method}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No application verification attempts recorded.</p>
        )}
      </section>

      {record.endpoint ? (
        <SourceMetadataVerification endpointId={record.endpoint.id} />
      ) : null}

      <details>
        <summary>Original CSV row</summary>
        <dl>
          {record.rawHeaders.map((header, index) => (
            <div key={`${header || "unnamed"}-${index}`}>
              <dt>{header || `Unnamed column ${index + 1}`}</dt>
              <dd>{record.rawCells[index] || "Blank"}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
