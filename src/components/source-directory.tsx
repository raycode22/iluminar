"use client";

import { useMemo, useState } from "react";
import {
  editorialOrientationLabels,
  type SourceProfile,
} from "@/domain/media-intelligence";

const stateLabels: Record<SourceProfile["orientationState"], string> = {
  category_assigned: "Synthetic category",
  unclassified: "Unclassified",
  insufficient_evidence: "Insufficient evidence",
  under_review: "Under review",
};

export function SourceDirectory({ sources }: { sources: SourceProfile[] }) {
  const [query, setQuery] = useState("");
  const [geography, setGeography] = useState("all");
  const [language, setLanguage] = useState("all");
  const [orientation, setOrientation] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(3);

  const geographies = useMemo(
    () => [...new Set(sources.flatMap((source) => source.geographicFocus))],
    [sources],
  );
  const languages = useMemo(
    () => [...new Set(sources.flatMap((source) => source.languages))],
    [sources],
  );
  const orientations = useMemo(
    () => [...new Set(sources.map((source) => source.orientationState))].sort(),
    [sources],
  );
  const filteredSources = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return sources.filter((source) => {
      const searchableText = [
        source.publisherName,
        source.endpointName,
        ...source.sourceTypes,
        ...source.mediaFormats,
        ...source.geographicFocus,
        ...source.languages,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return (
        (!normalizedQuery || searchableText.includes(normalizedQuery)) &&
        (geography === "all" || source.geographicFocus.includes(geography)) &&
        (language === "all" || source.languages.includes(language)) &&
        (orientation === "all" || source.orientationState === orientation)
      );
    });
  }, [geography, language, orientation, query, sources]);

  const pageCount = Math.max(1, Math.ceil(filteredSources.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleSources = filteredSources.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  const updateFilter = (update: () => void) => {
    update();
    setPage(1);
  };

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter synthetic sources">
        <label>
          Search publishers and facets
          <input
            className="input input-bordered"
            type="search"
            value={query}
            onChange={(event) =>
              updateFilter(() => setQuery(event.target.value))
            }
            placeholder="Search name, format, or source type"
          />
        </label>
        <label>
          Geography
          <select
            className="select select-bordered"
            value={geography}
            onChange={(event) =>
              updateFilter(() => setGeography(event.target.value))
            }
          >
            <option value="all">All areas</option>
            {geographies.map((value) => (
              <option key={value} value={value}>
                {value}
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
            <option value="all">All languages</option>
            {languages.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Orientation state
          <select
            className="select select-bordered"
            value={orientation}
            onChange={(event) =>
              updateFilter(() => setOrientation(event.target.value))
            }
          >
            <option value="all">All states</option>
            {orientations.map((value) => (
              <option key={value} value={value}>
                {stateLabels[value]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        className="table-scroll-region"
        role="region"
        aria-label="Source directory"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <caption className="sr-only">
            Synthetic source profiles with separate facets and orientation
            states
          </caption>
          <thead>
            <tr>
              <th scope="col">Publisher / endpoint</th>
              <th scope="col">Source type / format</th>
              <th scope="col">Geography / language</th>
              <th scope="col">Editorial orientation</th>
              <th scope="col">Method / review</th>
            </tr>
          </thead>
          <tbody>
            {visibleSources.map((source) => (
              <tr key={source.id}>
                <th scope="row">
                  <strong>{source.publisherName}</strong>
                  <span className="table-secondary">{source.endpointName}</span>
                  <a
                    className="table-secondary"
                    href={source.canonicalUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Fictional endpoint
                  </a>
                </th>
                <td>
                  <span>{source.sourceTypes.join(", ")}</span>
                  <span className="table-secondary">
                    {source.mediaFormats.join(", ")}
                  </span>
                </td>
                <td>
                  <span>{source.geographicFocus.join(", ")}</span>
                  <span className="table-secondary">
                    {source.languages.join(", ")}
                  </span>
                </td>
                <td>
                  {source.orientationCategory ? (
                    <span>
                      {editorialOrientationLabels[source.orientationCategory]}
                    </span>
                  ) : null}
                  <span className="table-secondary">
                    {stateLabels[source.orientationState]} ·{" "}
                    {source.orientationScope}
                  </span>
                </td>
                <td>
                  <span>{source.orientationMethodology}</span>
                  <span className="table-secondary">
                    {source.orientationReviewStatus}
                  </span>
                </td>
              </tr>
            ))}
            {visibleSources.length === 0 ? (
              <tr>
                <td colSpan={5}>No synthetic sources match these filters.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="table-pagination" aria-label="Source directory pages">
        <p aria-live="polite">
          {filteredSources.length === 0
            ? "No matching sources"
            : `Showing ${(currentPage - 1) * pageSize + 1}–${Math.min(
                currentPage * pageSize,
                filteredSources.length,
              )} of ${filteredSources.length} synthetic sources`}
        </p>
        <div className="pagination-controls">
          <label>
            Rows
            <select
              className="select select-bordered"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              <option value={3}>3</option>
              <option value={5}>5</option>
              <option value={10}>10</option>
            </select>
          </label>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={currentPage <= 1}
          >
            Previous
          </button>
          <span>
            Page {currentPage} of {pageCount}
          </span>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            disabled={currentPage >= pageCount}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
