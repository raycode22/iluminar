"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { ArticleCard } from "@/components/reader";
import { displayCategory } from "@/lib/presentation";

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
  imageUrl: z.string().nullable().optional(),
  relevanceClassification: z.string().nullable().optional(),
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

const languageFacetSchema = z.object({
  language: z.string().nullable(),
  articleCount: z.number(),
});

const responseSchema = z.object({
  data: z.array(articleSchema),
  sources: z.array(sourceFacetSchema),
  languages: z.array(languageFacetSchema).optional().default([]),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

export function RealArticles({
  initialSearch = "",
  initialCategory = "",
  categories = [],
}: {
  initialSearch?: string;
  initialCategory?: string;
  categories?: string[];
}) {
  const [search, setSearch] = useState(initialSearch);
  const [source, setSource] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [language, setLanguage] = useState("");
  const [publishedFrom, setPublishedFrom] = useState("");
  const [publishedTo, setPublishedTo] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<z.infer<typeof articleSchema>[]>([]);
  const [sources, setSources] = useState<z.infer<typeof sourceFacetSchema>[]>(
    [],
  );
  const [languages, setLanguages] = useState<
    z.infer<typeof languageFacetSchema>[]
  >([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "18",
      });
      if (search.trim()) params.set("search", search.trim());
      if (source) params.set("source", source);
      if (category) params.set("category", category);
      if (language) params.set("language", language);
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
    [page, publishedFrom, publishedTo, search, source, category, language],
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
        setLanguages(result.languages);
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

  const hasFilters = Boolean(
    search.trim() ||
    source ||
    category ||
    language ||
    publishedFrom ||
    publishedTo,
  );

  return (
    <div className="reader-feed">
      <div className="reader-filter-bar" aria-label="Filter articles">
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
          Collection source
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
          Category
          <select
            className="select select-bordered"
            value={category}
            onChange={(event) =>
              updateFilter(() => setCategory(event.target.value))
            }
          >
            <option value="">All categories</option>
            {categories.map((entry) => (
              <option key={entry} value={entry}>
                {displayCategory(entry)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Language
          <select
            className="select select-bordered"
            value={language}
            onChange={(event) =>
              updateFilter(() => setLanguage(event.target.value))
            }
          >
            <option value="">All languages</option>
            {languages.map((facet) => (
              <option key={facet.language} value={facet.language ?? ""}>
                {facet.language ?? "Unknown"} ({facet.articleCount})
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

      <p className="method-note">
        Real ingested records only. Synthetic demonstration fixtures are never
        included in this list or its counts.
      </p>

      {error ? (
        <div className="reader-empty" role="alert">
          <strong>Articles are unavailable</strong>
          <p>{error}</p>
        </div>
      ) : null}

      {loading ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">Loading articles…</span>
          <div className="news-grid" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="animate-pulse overflow-hidden rounded-2xl border border-base-300 bg-base-100 motion-reduce:animate-none"
              >
                <div className="h-36 bg-base-300" />
                <div className="grid gap-2 p-4">
                  <div className="h-3 w-1/3 rounded bg-base-300" />
                  <div className="h-4 w-full rounded bg-base-300" />
                  <div className="h-4 w-4/5 rounded bg-base-300" />
                  <div className="h-3 w-2/3 rounded bg-base-300" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!loading && rows.length > 0 ? (
        <div className="news-grid">
          {rows.map((row) => (
            <ArticleCard
              key={row.id}
              article={{
                id: row.id,
                title: row.title,
                canonicalUrl: row.canonicalUrl,
                publishedAt: row.publishedAt,
                collectedAt: row.collectedAt,
                permittedExcerpt: row.permittedExcerpt,
                category: row.category,
                imageUrl: row.imageUrl ?? null,
                publisherName: row.publisherName,
                relevanceClassification: row.relevanceClassification ?? null,
                storyId: row.storyId,
              }}
            />
          ))}
        </div>
      ) : null}

      {!loading && rows.length === 0 && !error ? (
        <div className="reader-empty" role="status">
          <strong>
            {hasFilters
              ? "No articles match these filters"
              : "No real articles have been ingested yet"}
          </strong>
          <p>
            {hasFilters
              ? "Adjust the search or filters. Counts describe the stored sample only."
              : "Controlled ingestion must be approved and run by an authorized operator."}
          </p>
        </div>
      ) : null}

      <div className="reader-pagination" aria-label="Article pages">
        <p aria-live="polite">
          {loading
            ? "Loading articles…"
            : total === 0
              ? "No ingested articles"
              : `Showing ${(page - 1) * 18 + 1}–${Math.min(page * 18, total)} of ${total} articles`}
        </p>
        <div className="reader-pagination-controls">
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
