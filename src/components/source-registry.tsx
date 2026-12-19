"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import {
  getSourceRoleLabel,
  sourceRoleReviewStatusSchema,
  sourceRoleSchema,
} from "@/modules/sources/taxonomy";

const endpointSchema = z
  .object({
    id: z.string().uuid(),
    url: z.string(),
    status: z.string(),
    validationStatus: z.string(),
    feedVerificationStatus: z.string(),
    feedLastCheckedAt: z.string().nullable(),
    feedLastSuccessfulAt: z.string().nullable(),
    feedLastError: z.string().nullable(),
    language: z.string().nullable(),
    geographicCoverage: z.array(z.string()),
    active: z.boolean(),
    termsReviewed: z.boolean(),
  })
  .nullable();

const policySchema = z
  .object({
    approvalStatus: z.string(),
    collectionMethod: z.string(),
    termsUrl: z.string(),
    reviewedAt: z.string(),
  })
  .nullable();

const directoryRowSchema = z.object({
  id: z.string().uuid(),
  entityId: z.string().uuid(),
  displayName: z.string(),
  sourceType: z.string().nullable(),
  coverageFocus: z.string().nullable(),
  websiteUrl: z.string().nullable(),
  candidateFeedUrl: z.string().nullable(),
  feedStatusClaim: z.string().nullable(),
  socialPresenceNotes: z.string().nullable(),
  verificationNotes: z.string().nullable(),
  notes: z.string().nullable(),
  endpoint: endpointSchema,
  policy: policySchema,
  roles: z.array(
    z.object({
      role: sourceRoleSchema,
      reviewStatus: sourceRoleReviewStatusSchema,
    }),
  ),
});

const listResponseSchema = z.object({
  data: z.array(directoryRowSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

const importResponseSchema = z.object({
  data: z.object({
    insertedRecords: z.number(),
    updatedRecords: z.number(),
    skippedRecords: z.number(),
    rejectedRecords: z.number(),
    rejectedFeedEndpoints: z.number(),
  }),
});

const ingestionResponseSchema = z.object({
  data: z.object({
    status: z.string(),
    itemsSeen: z.number(),
    itemsCreated: z.number(),
    duplicatesFound: z.number(),
  }),
});

const feedStatuses = [
  ["not_checked", "Not checked"],
  ["live_verified", "Live verified"],
  ["third_party_listed_not_tested", "Third-party listed, not tested"],
  ["not_found", "Not found"],
  ["invalid_feed", "Invalid feed"],
  ["blocked", "Blocked"],
  ["robots_disallowed", "Robots disallowed"],
  ["temporarily_unavailable", "Temporarily unavailable"],
  ["under_review", "Under review"],
  ["no_feed", "No candidate feed"],
] as const;

const roles = sourceRoleSchema.options;
const roleReviewLabels = {
  suggested: "Suggested, unreviewed",
  reviewed: "Human reviewed",
  rejected: "Rejected",
  superseded: "Superseded",
  synthetic_fixture: "Synthetic fixture",
} as const;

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

function displayDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

function errorMessage(body: unknown): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return "The request could not be completed.";
}

export function SourceRegistry() {
  const [rows, setRows] = useState<z.infer<typeof directoryRowSchema>[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [feedStatus, setFeedStatus] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const [verifyingEntryId, setVerifyingEntryId] = useState<string | null>(null);
  const [ingestingEndpointId, setIngestingEndpointId] = useState<string | null>(
    null,
  );

  const fetchRows = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "25",
      });
      if (query.trim()) params.set("search", query.trim());
      if (role) params.set("role", role);
      if (feedStatus) params.set("feedStatus", feedStatus);

      const response = await fetch(`/api/source-directory?${params}`, {
        signal,
      });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(body));
      return listResponseSchema.parse(body);
    },
    [feedStatus, page, query, role],
  );

  const loadRows = useCallback(async () => {
    try {
      const result = await fetchRows();
      setRows(result.data);
      setTotal(result.pagination.total);
      setTotalPages(result.pagination.totalPages);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Source directory could not be loaded.",
      );
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [fetchRows]);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const result = await fetchRows(controller.signal);
        setRows(result.data);
        setTotal(result.pagination.total);
        setTotalPages(result.pagination.totalPages);
      } catch (loadError) {
        if (loadError instanceof Error && loadError.name === "AbortError") {
          return;
        }
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Source directory could not be loaded.",
        );
        setRows([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void refresh();
    return () => controller.abort();
  }, [fetchRows]);

  async function importDirectory() {
    setImporting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/source-directory/import", {
        method: "POST",
      });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(body));
      const result = importResponseSchema.parse(body).data;
      setMessage(
        `Import complete: ${result.insertedRecords} inserted, ${result.updatedRecords} updated, ${result.skippedRecords} unchanged, ${result.rejectedRecords} rejected, ${result.rejectedFeedEndpoints} feed endpoints not linked.`,
      );
      setLoading(true);
      await loadRows();
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "Source directory import failed.",
      );
    } finally {
      setImporting(false);
    }
  }

  async function verifyFeed(entryId: string) {
    setVerifyingEntryId(entryId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/source-directory/${entryId}/verify-feed`,
        { method: "POST" },
      );
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(body));
      setMessage("Feed verification finished. The source remains inactive.");
      setLoading(true);
      await loadRows();
    } catch (verificationError) {
      setError(
        verificationError instanceof Error
          ? verificationError.message
          : "Feed verification failed.",
      );
    } finally {
      setVerifyingEntryId(null);
    }
  }

  async function runIngestion(endpointId: string) {
    setIngestingEndpointId(endpointId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/ingestion/run/${endpointId}`, {
        method: "POST",
      });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(errorMessage(body));
      const result = ingestionResponseSchema.parse(body).data;
      setMessage(
        `Ingestion ${result.status}: ${result.itemsSeen} items seen, ${result.itemsCreated} created, ${result.duplicatesFound} duplicates.`,
      );
      setLoading(true);
      await loadRows();
    } catch (ingestionError) {
      setError(
        ingestionError instanceof Error
          ? ingestionError.message
          : "Source ingestion failed.",
      );
    } finally {
      setIngestingEndpointId(null);
    }
  }

  function updateFilter(update: () => void) {
    update();
    setPage(1);
    setLoading(true);
    setError("");
    setMessage("");
  }

  return (
    <div className="source-directory">
      <div className="registry-actions">
        <p>
          Directory descriptions and CSV feed claims are preserved as supplied.
          Suggested source roles and feed URLs are not independently verified.
        </p>
        <button
          type="button"
          className="btn btn-primary btn-sm registry-action"
          onClick={() => void importDirectory()}
          disabled={importing}
        >
          {importing ? "Importing…" : "Import / refresh directory"}
        </button>
      </div>

      <div className="filter-grid" aria-label="Filter registered sources">
        <label>
          Search sources
          <input
            className="input input-bordered"
            type="search"
            value={query}
            onChange={(event) =>
              updateFilter(() => setQuery(event.target.value))
            }
            placeholder="Name, type, or coverage focus"
          />
        </label>
        <label>
          Suggested or reviewed role
          <select
            className="select select-bordered"
            value={role}
            onChange={(event) =>
              updateFilter(() => setRole(event.target.value))
            }
          >
            <option value="">All roles</option>
            {roles.map((value) => (
              <option key={value} value={value}>
                {getSourceRoleLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Feed verification
          <select
            className="select select-bordered"
            value={feedStatus}
            onChange={(event) =>
              updateFilter(() => setFeedStatus(event.target.value))
            }
          >
            <option value="">All feed states</option>
            {feedStatuses.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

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
      {loading ? <p role="status">Loading source directory…</p> : null}

      <div
        className="table-scroll-region"
        role="region"
        aria-label="Registered sources"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <caption className="sr-only">
            Registered source directory and feed verification status
          </caption>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Source type / role</th>
              <th scope="col">Verified geography / language</th>
              <th scope="col">Feed verification</th>
              <th scope="col">Activation / review</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const website = safeHttpUrl(row.websiteUrl);
              const feedUrl = safeHttpUrl(row.candidateFeedUrl);
              const endpoint = row.endpoint;
              return (
                <tr key={row.id}>
                  <th scope="row">
                    <Link href={`/sources/${row.id}`}>{row.displayName}</Link>
                    <span className="table-secondary">
                      {row.coverageFocus || "Coverage not specified"}
                    </span>
                    {website ? (
                      <a
                        className="table-secondary"
                        href={website}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Website
                      </a>
                    ) : null}
                  </th>
                  <td>
                    <span>{row.sourceType || "Type not specified"}</span>
                    {row.roles.map((assignment) => (
                      <span className="table-secondary" key={assignment.role}>
                        {getSourceRoleLabel(assignment.role)} ·{" "}
                        {roleReviewLabels[assignment.reviewStatus]}
                      </span>
                    ))}
                  </td>
                  <td>
                    <span>
                      {endpoint?.geographicCoverage.join(", ") ||
                        "Geography not verified"}
                    </span>
                    <span className="table-secondary">
                      {endpoint?.language || "Language not verified"}
                    </span>
                  </td>
                  <td>
                    {feedUrl ? (
                      <a href={feedUrl} rel="noreferrer" target="_blank">
                        Candidate feed
                      </a>
                    ) : (
                      <span>No candidate feed</span>
                    )}
                    <span className="table-secondary">
                      {endpoint?.feedVerificationStatus.replaceAll("_", " ") ??
                        "Not registered"}
                    </span>
                    <span className="table-secondary">
                      Last success:{" "}
                      {displayDate(endpoint?.feedLastSuccessfulAt ?? null)}
                    </span>
                    {row.feedStatusClaim ? (
                      <span className="table-secondary">
                        CSV claim: {row.feedStatusClaim}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <span>{endpoint?.active ? "Active" : "Inactive"}</span>
                    {!endpoint?.active &&
                    row.policy?.approvalStatus !== "approved" ? (
                      <span className="badge badge-warning">
                        Unavailable: Seeking Authorization
                      </span>
                    ) : null}
                    {row.policy ? (
                      <span className="table-secondary">
                        Policy: {row.policy.approvalStatus.replaceAll("_", " ")}{" "}
                        · {row.policy.collectionMethod.replaceAll("_", " ")}
                      </span>
                    ) : null}
                    <span className="table-secondary">
                      {endpoint?.validationStatus.replaceAll("_", " ") ??
                        "No feed endpoint"}
                    </span>
                    {row.verificationNotes ? (
                      <span className="table-secondary">
                        CSV note: {row.verificationNotes}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <div className="registry-row-actions">
                      {endpoint ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm registry-action"
                          onClick={() => void verifyFeed(row.id)}
                          disabled={
                            verifyingEntryId !== null ||
                            ingestingEndpointId !== null
                          }
                        >
                          {verifyingEntryId === row.id
                            ? "Checking…"
                            : "Verify feed"}
                        </button>
                      ) : (
                        <span>No feed to verify</span>
                      )}
                      {endpoint?.active &&
                      endpoint.validationStatus === "validated" &&
                      endpoint.termsReviewed ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm registry-action"
                          onClick={() => void runIngestion(endpoint.id)}
                          disabled={
                            ingestingEndpointId !== null ||
                            verifyingEntryId !== null
                          }
                        >
                          {ingestingEndpointId === endpoint.id
                            ? "Ingesting…"
                            : "Run ingestion"}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  {error
                    ? "The source directory is unavailable."
                    : total === 0
                      ? "No source records yet. An authorized user can import the preserved directory."
                      : "No sources match these filters."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="table-pagination" aria-label="Source registry pages">
        <p aria-live="polite">
          {total === 0
            ? "No registered sources"
            : `Showing ${(page - 1) * 25 + 1}–${Math.min(
                page * 25,
                total,
              )} of ${total} sources`}
        </p>
        <div className="pagination-controls">
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={page <= 1 || loading}
          >
            Previous
          </button>
          <span>
            Page {page} of {Math.max(totalPages, 1)}
          </span>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            disabled={page >= totalPages || loading}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
