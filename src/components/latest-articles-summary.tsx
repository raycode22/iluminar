"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { z } from "zod";

const summarySchema = z.object({
  data: z.array(
    z.object({
      id: z.string().uuid(),
      title: z.string(),
      publisherName: z.string(),
      publishedAt: z.string().nullable(),
      collectedAt: z.string(),
      storyId: z.string().uuid().nullable(),
    }),
  ),
  pagination: z.object({ total: z.number() }),
});

export function LatestArticlesSummary() {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | {
        kind: "ready";
        total: number;
        rows: z.infer<typeof summarySchema>["data"];
      }
  >({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/articles?pageSize=5", {
          signal: controller.signal,
        });
        const body: unknown = await response.json();
        if (!response.ok) {
          throw new Error("Latest ingested articles could not be loaded.");
        }
        const parsed = summarySchema.parse(body);
        setState({
          kind: "ready",
          total: parsed.pagination.total,
          rows: parsed.data,
        });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setState({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Latest ingested articles could not be loaded.",
        });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  return (
    <article className="panel card bg-base-100">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Real ingested records</p>
          <h2>Latest articles</h2>
        </div>
        <Link href="/articles">View all</Link>
      </div>
      {state.kind === "loading" ? <p role="status">Loading…</p> : null}
      {state.kind === "error" ? (
        <p className="registry-message registry-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.kind === "ready" && state.rows.length === 0 ? (
        <p>
          No real articles have been ingested yet. The synthetic demonstration
          below is separate and is never counted here.
        </p>
      ) : null}
      {state.kind === "ready" && state.rows.length > 0 ? (
        <>
          <p className="method-note">
            {state.total} persisted article records from publisher feeds.
          </p>
          <ul className="story-list">
            {state.rows.map((row) => (
              <li key={row.id}>
                <Link href={`/articles/${row.id}`}>{row.title}</Link>
                <p className="table-secondary">
                  {row.publisherName} · retrieved{" "}
                  {new Date(row.collectedAt).toLocaleString("en-PH", {
                    timeZone: "Asia/Manila",
                  })}
                  {row.storyId ? " · assigned to a story" : " · unassigned"}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </article>
  );
}
