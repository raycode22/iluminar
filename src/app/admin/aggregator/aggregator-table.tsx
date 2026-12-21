"use client";

import { useMemo, useState } from "react";
import type {
  AggregatorTableRow,
  AggregatorTierOption,
} from "./aggregator-view";

function FeedCell({
  value,
  href,
  mentionsHardBlockedHost,
}: {
  value: string;
  href: string | null;
  mentionsHardBlockedHost: boolean;
}) {
  if (!value) {
    return <span className="table-secondary">Not listed</span>;
  }
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all"
      >
        {value}
      </a>
    );
  }
  return (
    <span className="grid gap-1">
      <code className="break-all text-xs">{value}</code>
      <span className="badge badge-warning badge-outline w-fit text-xs">
        Not linked
      </span>
      {mentionsHardBlockedHost ? (
        <span className="table-secondary">
          Hard-blocked host is displayed as text only.
        </span>
      ) : null}
    </span>
  );
}

export function AggregatorTable({
  rows,
  categories,
  tiers,
}: {
  rows: AggregatorTableRow[];
  categories: string[];
  tiers: AggregatorTierOption[];
}) {
  const [tier, setTier] = useState("all");
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (tier !== "all" && row.tier !== tier) return false;
      if (category !== "all" && row.category !== category) return false;
      if (needle && !row.outletName.toLowerCase().includes(needle))
        return false;
      return true;
    });
  }, [rows, tier, category, search]);

  return (
    <section className="grid min-w-0 gap-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[14rem_14rem_minmax(0,1fr)]">
        <label className="grid gap-1 text-sm font-semibold">
          Tier
          <select
            className="select select-bordered w-full min-w-0"
            value={tier}
            onChange={(event) => setTier(event.target.value)}
          >
            <option value="all">All tiers</option>
            {tiers.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Category
          <select
            className="select select-bordered w-full min-w-0"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">All categories</option>
            {categories.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Outlet search
          <input
            type="search"
            className="input input-bordered w-full min-w-0"
            placeholder="Filter by outlet name"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

      <p className="m-0 text-sm opacity-70" role="status">
        Showing {filtered.length} of {rows.length} accepted catalog entries.
      </p>

      {filtered.length === 0 ? (
        <div
          className="rounded-xl border border-dashed border-base-300 p-6 text-center text-sm"
          role="status"
        >
          <strong className="block">No rows match these filters.</strong>
          <span className="opacity-70">
            Clear the search or choose another tier or category. No results are
            substituted with invented entries.
          </span>
        </div>
      ) : (
        <div className="table-scroll-region">
          <table className="table table-zebra data-table">
            <caption className="table-secondary">
              Aggregator-ready catalog · {filtered.length} displayed entries ·
              availability is not collection permission
            </caption>
            <thead>
              <tr>
                <th scope="col">Outlet</th>
                <th scope="col">Category</th>
                <th scope="col">Tier</th>
                <th scope="col">Recommended ingestion</th>
                <th scope="col">Native feed / API</th>
                <th scope="col">Google News bridge</th>
                <th scope="col">Feed status</th>
                <th scope="col">Security flag</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.rowNumber}>
                  <th scope="row" className="min-w-40">
                    {row.outletName}
                    {row.subType ? (
                      <span className="table-secondary">{row.subType}</span>
                    ) : null}
                  </th>
                  <td>{row.category || "Unclassified"}</td>
                  <td>
                    <span className="badge badge-outline badge-sm whitespace-nowrap">
                      Tier {row.tierLevel ?? "?"}
                    </span>
                    <span className="table-secondary">{row.tierLabel}</span>
                  </td>
                  <td>{row.recommendedIngestion || "Not specified"}</td>
                  <td>
                    <FeedCell
                      value={row.nativeFeedUrl}
                      href={row.nativeHref}
                      mentionsHardBlockedHost={
                        row.nativeMentionsHardBlockedHost
                      }
                    />
                  </td>
                  <td>
                    {row.bridgeHref ? (
                      <>
                        <span className="badge badge-info badge-outline badge-sm">
                          Available
                        </span>
                        <a
                          href={row.bridgeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="table-secondary break-all"
                        >
                          {row.bridgeFeedUrl}
                        </a>
                      </>
                    ) : (
                      <FeedCell
                        value={row.bridgeFeedUrl}
                        href={null}
                        mentionsHardBlockedHost={
                          row.bridgeMentionsHardBlockedHost
                        }
                      />
                    )}
                  </td>
                  <td>
                    <span className="table-secondary">
                      {row.feedStatus || "Not recorded"}
                    </span>
                    <span className="table-secondary">Display only</span>
                  </td>
                  <td>
                    {row.securityFlag ? (
                      <>
                        <span className="table-secondary">
                          {row.securityFlag}
                        </span>
                        {row.securityMentionsHardBlockedHost ? (
                          <span className="badge badge-warning badge-outline badge-sm w-fit">
                            Hard-blocked host cited as text
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="table-secondary">None recorded</span>
                    )}
                    <span className="table-secondary">Display only</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
