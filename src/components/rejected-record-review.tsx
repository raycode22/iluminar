"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const rowSchema = z.object({
  id: z.string().uuid(),
  providerKey: z.string(),
  providerArticleId: z.string(),
  articleUrl: z.string(),
  publisherName: z.string(),
  disposition: z.string(),
  relevanceClassification: z.string().nullable(),
  fetchedAt: z.string(),
  runStatus: z.string().nullable(),
  runStartedAt: z.string().nullable(),
  runError: z.string().nullable(),
  hasUrl: z.boolean(),
  hasPublishedAt: z.boolean(),
  provenanceReference: z.string().nullable(),
});
const responseSchema = z.object({
  data: z.array(rowSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export function RejectedRecordReview() {
  const [providerKey, setProviderKey] = useState("");
  const [disposition, setDisposition] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; data: z.infer<typeof responseSchema> }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (providerKey) params.set("providerKey", providerKey);
    if (disposition) params.set("disposition", disposition);
    if (from) params.set("from", new Date(from).toISOString());
    if (to) params.set("to", new Date(to).toISOString());
    const response = await fetch(`/api/ingestion/rejected?${params}`);
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error("Sign in with an authorized account to review records.");
    }
    if (!response.ok) throw new Error("Rejected records could not be loaded.");
    return responseSchema.parse(body);
  }, [disposition, from, page, providerKey, to]);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => {
        if (!cancelled) setState({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : "Rejected records could not be loaded.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <div className="source-directory">
      <div
        className="filter-grid"
        aria-label="Filter rejected provider records"
      >
        <label>
          Provider
          <select
            className="select select-bordered"
            value={providerKey}
            onChange={(event) => {
              setProviderKey(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All providers</option>
            <option value="newsdata_io">NewsData.io</option>
            <option value="newsapi_org">NewsAPI.org</option>
            <option value="freenewsapi_io">FreeNewsAPI.io</option>
          </select>
        </label>
        <label>
          Disposition
          <select
            className="select select-bordered"
            value={disposition}
            onChange={(event) => {
              setDisposition(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All dispositions</option>
            <option value="rejected_missing_url">Missing URL</option>
            <option value="rejected_not_philippine">
              Not Philippine relevant
            </option>
            <option value="accepted">Accepted (reference)</option>
          </select>
        </label>
        <label>
          From
          <input
            className="input input-bordered"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          To
          <input
            className="input input-bordered"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {state.kind === "loading" ? <p role="status">Loading records…</p> : null}
      {state.kind === "error" ? (
        <p className="registry-message registry-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.kind === "ready" ? (
        <>
          <p className="method-note">
            Read-only. {state.data.pagination.total} record(s). Provider request
            failures are shown separately from content rejections.
          </p>
          <div
            className="table-scroll-region"
            role="region"
            aria-label="Rejected and unresolved ingestion records"
            tabIndex={0}
          >
            <table className="table table-zebra data-table">
              <thead>
                <tr>
                  <th scope="col">Provider / identifier</th>
                  <th scope="col">Disposition</th>
                  <th scope="col">Collection</th>
                  <th scope="col">Record quality</th>
                </tr>
              </thead>
              <tbody>
                {state.data.data.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      {row.providerKey.replaceAll("_", " ")}
                      <span className="table-secondary break-all">
                        {row.providerArticleId}
                      </span>
                      <span className="table-secondary">
                        {row.publisherName}
                      </span>
                    </th>
                    <td>
                      {row.disposition.replaceAll("_", " ")}
                      <span className="table-secondary">
                        Relevance:{" "}
                        {row.relevanceClassification ?? "not assessed"}
                      </span>
                    </td>
                    <td>
                      {new Date(row.fetchedAt).toLocaleString("en-PH", {
                        timeZone: "Asia/Manila",
                      })}
                      <span className="table-secondary">
                        Run: {row.runStatus ?? "unknown"}
                        {row.runError ? ` (${row.runError})` : ""}
                      </span>
                    </td>
                    <td>
                      URL: {row.hasUrl ? "available" : "missing"} · timestamp:{" "}
                      {row.hasPublishedAt ? "available" : "missing"}
                      <span className="table-secondary break-all">
                        {row.provenanceReference ?? "No provider reference"}
                      </span>
                    </td>
                  </tr>
                ))}
                {state.data.data.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No records match these filters.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="pagination-controls">
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1}
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.max(state.data.pagination.totalPages, 1)}
            </span>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={() => setPage((value) => value + 1)}
              disabled={page >= state.data.pagination.totalPages}
            >
              Next
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
