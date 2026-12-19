"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const articleSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  canonicalUrl: z.string(),
  author: z.string().nullable(),
  publishedAt: z.string().nullable(),
  collectedAt: z.string(),
  permittedExcerpt: z.string().nullable(),
  language: z.string().nullable(),
  category: z.string().nullable(),
  publisherName: z.string(),
  endpointUrl: z.string(),
  storyId: z.string().uuid().nullable(),
  storyTitle: z.string().nullable(),
  inclusionReviewStatus: z.string().nullable(),
});

const sourceFacetSchema = z.object({
  endpointId: z.string().uuid(),
  publisherName: z.string(),
  articleCount: z.number(),
});

const responseSchema = z.object({
  data: z.array(articleSchema),
  sources: z.array(sourceFacetSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export function formatPhilippineDateTime(value: string | null) {
  if (!value) return "Date not supplied";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function RealArticles({
  initialSearch = "",
}: {
  initialSearch?: string;
}) {
  const [search, setSearch] = useState(initialSearch);
  const [source, setSource] = useState("");
  const [publishedFrom, setPublishedFrom] = useState("");
  const [publishedTo, setPublishedTo] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<z.infer<typeof articleSchema>[]>([]);
  const [sources, setSources] = useState<z.infer<typeof sourceFacetSchema>[]>(
    [],
  );
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "20",
      });
      if (search.trim()) params.set("search", search.trim());
      if (source) params.set("source", source);
      if (publishedFrom) {
        params.set("publishedFrom", new Date(publishedFrom).toISOString());
      }
      if (publishedTo) {
        params.set("publishedTo", new Date(publishedTo).toISOString());
      }
      const response = await fetch(`/api/articles?${params}`, { signal });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Articles could not be loaded.";
        throw new Error(message);
      }
      return responseSchema.parse(body);
    },
    [page, publishedFrom, publishedTo, search, source],
  );

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      setLoading(true);
      setError("");
      try {
        const result = await load(controller.signal);
        setRows(result.data);
        setSources(result.sources);
        setTotal(result.pagination.total);
        setTotalPages(result.pagination.totalPages);
      } catch (loadError) {
        if (loadError instanceof Error && loadError.name === "AbortError") {
          return;
        }
        setRows([]);
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Articles could not be loaded.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void refresh();
    return () => controller.abort();
  }, [load]);

  const updateFilter = (update: () => void) => {
    update();
    setPage(1);
  };

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter ingested articles">
        <label>
          Search
          <input
            className="input input-bordered"
            type="search"
            value={search}
            onChange={(event) =>
              updateFilter(() => setSearch(event.target.value))
            }
            placeholder="Headline, publisher, or URL"
          />
        </label>
        <label>
          Source
          <select
            className="select select-bordered"
            value={source}
            onChange={(event) =>
              updateFilter(() => setSource(event.target.value))
            }
          >
            <option value="">All sources</option>
            {sources.map((facet) => (
              <option key={facet.endpointId} value={facet.endpointId}>
                {facet.publisherName} ({facet.articleCount})
              </option>
            ))}
          </select>
        </label>
        <label>
          Published from
          <input
            className="input input-bordered"
            type="date"
            value={publishedFrom}
            onChange={(event) =>
              updateFilter(() => setPublishedFrom(event.target.value))
            }
          />
        </label>
        <label>
          Published to
          <input
            className="input input-bordered"
            type="date"
            value={publishedTo}
            onChange={(event) =>
              updateFilter(() => setPublishedTo(event.target.value))
            }
          />
        </label>
      </div>

      <p className="registry-message" role="note">
        Real ingested records only. Synthetic demonstration fixtures are not
        included in this list or its counts.
      </p>
      {error ? (
        <p className="registry-message registry-error" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <p role="status">Loading ingested articles…</p> : null}

      <div
        className="table-scroll-region"
        role="region"
        aria-label="Ingested articles"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <caption className="sr-only">
            Persisted articles retrieved from approved publisher feeds
          </caption>
          <thead>
            <tr>
              <th scope="col">Headline / publisher</th>
              <th scope="col">Published (PHT)</th>
              <th scope="col">Retrieved (PHT)</th>
              <th scope="col">Story</th>
              <th scope="col">Language / category</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const link = safeHttpUrl(row.canonicalUrl);
              return (
                <tr key={row.id}>
                  <th scope="row">
                    <Link href={`/articles/${row.id}`}>{row.title}</Link>
                    <span className="table-secondary">{row.publisherName}</span>
                    {link ? (
                      <a
                        className="table-secondary"
                        href={link}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        Original article
                      </a>
                    ) : null}
                  </th>
                  <td>{formatPhilippineDateTime(row.publishedAt)}</td>
                  <td>{formatPhilippineDateTime(row.collectedAt)}</td>
                  <td>
                    {row.storyId ? (
                      <Link href={`/stories#${row.storyId}`}>
                        {row.storyTitle}
                      </Link>
                    ) : (
                      <span>Unassigned</span>
                    )}
                    {row.inclusionReviewStatus ? (
                      <span className="table-secondary">
                        Membership:{" "}
                        {row.inclusionReviewStatus.replaceAll("_", " ")}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    {row.language ?? "Not supplied"}
                    <span className="table-secondary">
                      {row.category ?? "No category"}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  {error
                    ? "Article data is unavailable."
                    : total === 0
                      ? "No real articles have been ingested yet. Controlled ingestion must be approved and run by an authorized operator."
                      : "No articles match these filters."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="table-pagination" aria-label="Article pages">
        <p aria-live="polite">
          {total === 0
            ? "No ingested articles"
            : `Showing ${(page - 1) * 20 + 1}–${Math.min(
                page * 20,
                total,
              )} of ${total} articles`}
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
            onClick={() =>
              setPage((value) => Math.min(Math.max(totalPages, 1), value + 1))
            }
            disabled={page >= totalPages || loading}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
