"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const rowSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  canonicalUrl: z.string(),
  collectedAt: z.string(),
  relevanceClassification: z.string().nullable(),
  relevanceConfidence: z.number().nullable(),
  relevanceClassifierVersion: z.string().nullable(),
  relevanceEvidence: z.array(z.record(z.string(), z.unknown())),
  publisherName: z.string(),
  feedUrl: z.string(),
  reviews: z.array(
    z.object({
      id: z.string().uuid(),
      nextClassification: z.string(),
      rationale: z.string(),
      methodologyVersion: z.string(),
      reviewerLabel: z.string(),
      reviewedAt: z.string(),
    }),
  ),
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

export function RelevanceReviewQueue() {
  const [classification, setClassification] = useState("all");
  const [providerEndpointId, setProviderEndpointId] = useState("");
  const [collectedFrom, setCollectedFrom] = useState("");
  const [collectedTo, setCollectedTo] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; data: z.infer<typeof responseSchema> }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), classification });
    if (providerEndpointId)
      params.set("providerEndpointId", providerEndpointId);
    if (collectedFrom) {
      params.set("collectedFrom", new Date(collectedFrom).toISOString());
    }
    if (collectedTo) {
      params.set("collectedTo", new Date(collectedTo).toISOString());
    }
    const response = await fetch(`/api/articles/relevance-reviews?${params}`);
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        "Sign in with an authorized account to review relevance.",
      );
    }
    if (!response.ok) throw new Error("The review queue could not be loaded.");
    return responseSchema.parse(body);
  }, [classification, collectedFrom, collectedTo, page, providerEndpointId]);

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
                : "The review queue could not be loaded.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter relevance review queue">
        <label>
          Classification
          <select
            className="select select-bordered"
            value={classification}
            onChange={(event) => {
              setClassification(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">Probable and uncertain</option>
            <option value="probable">Probable</option>
            <option value="uncertain">Uncertain</option>
          </select>
        </label>
        <label>
          Provider endpoint ID
          <input
            className="input input-bordered"
            value={providerEndpointId}
            onChange={(event) => {
              setProviderEndpointId(event.target.value);
              setPage(1);
            }}
            placeholder="Optional UUID"
          />
        </label>
        <label>
          Collected from
          <input
            className="input input-bordered"
            type="date"
            value={collectedFrom}
            onChange={(event) => {
              setCollectedFrom(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Collected to
          <input
            className="input input-bordered"
            type="date"
            value={collectedTo}
            onChange={(event) => {
              setCollectedTo(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>

      {state.kind === "loading" ? (
        <p role="status">Loading review queue…</p>
      ) : null}
      {state.kind === "error" ? (
        <p className="registry-message registry-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.kind === "ready" ? (
        <>
          <p className="method-note">
            {state.data.pagination.total} record(s) awaiting possible review.
            Nothing is confirmed automatically.
          </p>
          {state.data.data.length === 0 ? (
            <p>No probable or uncertain records match these filters.</p>
          ) : (
            <ul className="story-list">
              {state.data.data.map((row) => (
                <li key={row.id}>
                  <Link href={`/articles/${row.id}`}>{row.title}</Link>
                  <p className="table-secondary">
                    {row.publisherName} · {row.relevanceClassification} ·{" "}
                    confidence {row.relevanceConfidence ?? "n/a"} ·{" "}
                    {row.relevanceClassifierVersion ?? "unversioned"}
                  </p>
                  <p className="table-secondary">
                    Evidence:{" "}
                    {row.relevanceEvidence
                      .map(
                        (entry) =>
                          `${String(entry.signal)}${
                            entry.detail ? ` (${String(entry.detail)})` : ""
                          }`,
                      )
                      .join(", ") || "none recorded"}
                  </p>
                  <p className="table-secondary">
                    Collected{" "}
                    {new Date(row.collectedAt).toLocaleString("en-PH", {
                      timeZone: "Asia/Manila",
                    })}{" "}
                    · reviews: {row.reviews.length}
                    {row.reviews[0]
                      ? ` · latest ${row.reviews[0].nextClassification} (${row.reviews[0].methodologyVersion})`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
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
              onClick={() =>
                setPage((value) =>
                  Math.min(
                    Math.max(state.data.pagination.totalPages, 1),
                    value + 1,
                  ),
                )
              }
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
