"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";

const listResponseSchema = z.object({
  data: z.array(z.record(z.string(), z.unknown())).optional().default([]),
  pagination: z.object({ total: z.number() }),
});

type SectionState =
  | { kind: "loading" }
  | { kind: "ready"; count: number; detail?: string }
  | { kind: "unavailable"; message: string }
  | { kind: "unauthorized"; status: number };

const sections = [
  {
    key: "relationships",
    title: "Disputed agreements and relationships",
    description:
      "Ownership and relationship evidence ledger, including records marked disputed.",
    href: "/operations/relationships",
    api: "/api/relationships?pageSize=100",
  },
  {
    key: "relevance",
    title: "Relevance reviews",
    description:
      "Article records awaiting a Philippine-relevance decision from an authorized reviewer.",
    href: "/operations/relevance",
    api: "/api/articles/relevance-reviews",
  },
  {
    key: "rejections",
    title: "Ingestion rejections",
    description:
      "Rejected, unresolved, and quarantined provider entries with collection provenance.",
    href: "/operations/ingestion-review",
    api: "/api/ingestion/rejected",
  },
  {
    key: "escalations",
    title: "Audit-backed escalations",
    description: "Audit events whose action matches “escalation”.",
    href: "/operations/audit",
    api: "/api/admin/audit?action=escalation",
  },
] as const;

export function ReviewCenterSummary() {
  const [states, setStates] = useState<Record<string, SectionState>>(() =>
    Object.fromEntries(
      sections.map((section) => [section.key, { kind: "loading" }]),
    ),
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function load(section: (typeof sections)[number]) {
      try {
        const response = await fetch(section.api, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          setStates((current) => ({
            ...current,
            [section.key]: { kind: "unauthorized", status: response.status },
          }));
          return;
        }
        if (!response.ok) {
          setStates((current) => ({
            ...current,
            [section.key]: {
              kind: "unavailable",
              message:
                response.status === 404
                  ? "This review API is not available in this deployment yet."
                  : `The review API returned ${response.status}.`,
            },
          }));
          return;
        }
        const parsed = listResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setStates((current) => ({
            ...current,
            [section.key]: {
              kind: "unavailable",
              message: "The review API returned no readable count.",
            },
          }));
          return;
        }
        const count = parsed.data.pagination.total;
        const detail =
          section.key === "relationships"
            ? `${parsed.data.data.filter((row) => row.status === "disputed").length} marked disputed on the first ${parsed.data.data.length} records`
            : undefined;
        setStates((current) => ({
          ...current,
          [section.key]: { kind: "ready", count, detail },
        }));
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        if (!active) return;
        setStates((current) => ({
          ...current,
          [section.key]: {
            kind: "unavailable",
            message: "The review API could not be reached.",
          },
        }));
      }
    }
    for (const section of sections) {
      // The state updates happen after the awaited API responses.
      void load(section);
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {sections.map((section) => {
        const state = states[section.key] ?? { kind: "loading" };
        return (
          <article
            className="grid content-start gap-2 rounded-2xl border border-base-300 bg-base-100 p-4"
            key={section.key}
            aria-labelledby={`review-${section.key}-heading`}
          >
            <h2
              id={`review-${section.key}-heading`}
              className="m-0 text-base font-bold"
            >
              {section.title}
            </h2>
            <p className="m-0 text-sm opacity-70">{section.description}</p>
            {state.kind === "loading" ? (
              <div
                className="h-8 w-24 animate-pulse rounded bg-base-200 motion-reduce:animate-none"
                role="status"
                aria-label={`Loading ${section.title} count`}
              />
            ) : state.kind === "ready" ? (
              <div className="grid gap-0.5">
                <strong className="text-2xl">{state.count}</strong>
                <span className="text-xs opacity-70">
                  Records reported by the API
                  {state.detail ? ` · ${state.detail}` : ""}
                </span>
              </div>
            ) : state.kind === "unauthorized" ? (
              <p className="m-0 text-sm" role="status">
                {state.status === 401 ? "Sign in required" : "Not authorized"} ·
                no count is shown.
              </p>
            ) : (
              <p className="m-0 text-sm" role="status">
                Unavailable: {state.message}
              </p>
            )}
            <Link className="quiet-link text-sm" href={section.href}>
              Open the full review surface
            </Link>
          </article>
        );
      })}
    </div>
  );
}
