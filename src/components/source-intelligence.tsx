"use client";

import { useMemo, useState } from "react";

export type SourceIntelligenceRow = {
  endpointId: string;
  publisherName: string;
  channel: string;
  feedVerificationStatus: string;
  active: boolean;
  authorizationStatus: string | null;
  lastSuccessfulCollection: string | null;
  latestRunStatus: string | null;
  failureReason: string | null;
  health: string;
  metadata: { score: number; missing: string[]; denominator: number };
  attributionCompleteness: number | null;
  relevance: Record<string, number>;
  duplicateRate: number | null;
  unresolvedRecords: number;
  geographicFocus: string[];
  language: string | null;
};

export function SourceIntelligence({
  rows,
}: {
  rows: SourceIntelligenceRow[];
}) {
  const [search, setSearch] = useState("");
  const [health, setHealth] = useState("");
  const [channel, setChannel] = useState("");
  const [verified, setVerified] = useState("");
  const [active, setActive] = useState("");

  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (
          search &&
          !row.publisherName
            .toLocaleLowerCase()
            .includes(search.toLocaleLowerCase())
        ) {
          return false;
        }
        if (health && row.health !== health) return false;
        if (channel && row.channel !== channel) return false;
        if (
          verified &&
          (verified === "verified") !==
            (row.feedVerificationStatus === "live_verified")
        )
          return false;
        if (active && (active === "active") !== row.active) return false;
        return true;
      }),
    [rows, search, health, channel, verified, active],
  );

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter source health">
        <label>
          Search source
          <input
            className="input input-bordered"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label>
          Collection health
          <select
            className="select select-bordered"
            value={health}
            onChange={(event) => setHealth(event.target.value)}
          >
            <option value="">All health states</option>
            {[
              "healthy",
              "stale",
              "failed",
              "inactive",
              "unverified",
              "unavailable",
            ].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Collection channel
          <select
            className="select select-bordered"
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
          >
            <option value="">All channels</option>
            <option value="rss_atom">RSS/Atom</option>
            <option value="api_provider">API provider</option>
          </select>
        </label>
        <label>
          Feed verification
          <select
            className="select select-bordered"
            value={verified}
            onChange={(event) => setVerified(event.target.value)}
          >
            <option value="">All</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
          </select>
        </label>
        <label>
          Activation
          <select
            className="select select-bordered"
            value={active}
            onChange={(event) => setActive(event.target.value)}
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>

      <div
        className="table-scroll-region"
        role="region"
        aria-label="Source ingestion health"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <thead>
            <tr>
              <th scope="col">Source / channel</th>
              <th scope="col">States</th>
              <th scope="col">Latest collection</th>
              <th scope="col">Metadata</th>
              <th scope="col">Attribution / duplicates</th>
              <th scope="col">Relevance</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <tr key={row.endpointId}>
                <th scope="row">
                  {row.publisherName}
                  <span className="table-secondary">
                    {row.channel === "api_provider"
                      ? "API provider"
                      : "RSS/Atom"}
                  </span>
                  <span className="table-secondary">
                    {row.language ?? "Language not verified"} ·{" "}
                    {row.geographicFocus.join(", ") || "Geography not verified"}
                  </span>
                </th>
                <td>
                  <span className="badge badge-outline">{row.health}</span>
                  <span className="table-secondary">
                    Feed: {row.feedVerificationStatus.replaceAll("_", " ")}
                  </span>
                  <span className="table-secondary">
                    {row.active ? "Active" : "Inactive"} ·{" "}
                    {row.authorizationStatus?.replaceAll("_", " ") ??
                      "Not reviewed"}
                  </span>
                </td>
                <td>
                  {row.lastSuccessfulCollection
                    ? new Date(row.lastSuccessfulCollection).toLocaleString(
                        "en-PH",
                        { timeZone: "Asia/Manila" },
                      )
                    : "No successful collection"}
                  <span className="table-secondary">
                    Latest attempt:{" "}
                    {row.latestRunStatus?.replaceAll("_", " ") ?? "none"}
                  </span>
                  {row.failureReason ? (
                    <span className="table-secondary">{row.failureReason}</span>
                  ) : null}
                </td>
                <td>
                  {row.metadata.score}% of {row.metadata.denominator} fields
                  <span className="table-secondary">
                    Missing: {row.metadata.missing.slice(0, 4).join(", ")}
                    {row.metadata.missing.length > 4 ? "…" : ""}
                  </span>
                </td>
                <td>
                  Attribution:{" "}
                  {row.attributionCompleteness === null
                    ? "unknown"
                    : `${row.attributionCompleteness}%`}
                  <span className="table-secondary">
                    Duplicate rate:{" "}
                    {row.duplicateRate === null
                      ? "unknown"
                      : `${row.duplicateRate}%`}
                  </span>
                  <span className="table-secondary">
                    Unresolved: {row.unresolvedRecords}
                  </span>
                </td>
                <td>
                  {Object.entries(row.relevance)
                    .map(([key, value]) => `${key}: ${value}`)
                    .join(" · ") || "No stored articles"}
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6}>No sources match these filters.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
