"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const pollIntervalMin = 300;
const pollIntervalMax = 86_400;

const sourceRowSchema = z.object({
  endpointId: z.string(),
  publisherName: z.string(),
  platform: z.string(),
  endpointType: z.string(),
  authorizationStatus: z.string().nullable().optional(),
  active: z.boolean(),
  pollIntervalSeconds: z.number(),
  nextPollAt: z.string().nullable().optional(),
  lastSuccessAt: z.string().nullable().optional(),
  lastError: z.string().nullable().optional(),
});

const listResponseSchema = z.object({
  data: z.array(sourceRowSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
  facets: z
    .object({
      authorizationStatuses: z.array(z.unknown()).optional().default([]),
      healthStates: z.array(z.unknown()).optional().default([]),
    })
    .optional(),
});

type SourceRow = z.infer<typeof sourceRowSchema>;
type Pagination = z.infer<typeof listResponseSchema>["pagination"];

type ListState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      rows: SourceRow[];
      pagination: Pagination;
      authorizationStatuses: string[];
      healthStates: string[];
    };

type Filters = {
  search: string;
  active: string;
  authorizationStatus: string;
  health: string;
  page: number;
};

function facetLabel(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    const record = entry as Record<string, unknown>;
    for (const key of ["value", "key", "status", "state", "label"]) {
      if (typeof record[key] === "string") return record[key];
    }
  }
  return null;
}

async function readApiError(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object") {
    const directReason = "reason" in body && body.reason;
    if (typeof directReason === "string") return directReason;
    if ("error" in body && body.error && typeof body.error === "object") {
      const error = body.error;
      const reason =
        "reason" in error && typeof error.reason === "string"
          ? error.reason
          : null;
      const message =
        "message" in error && typeof error.message === "string"
          ? error.message
          : null;
      return (
        reason ?? message ?? `Request failed with status ${response.status}.`
      );
    }
    if ("message" in body && typeof body.message === "string") {
      return body.message;
    }
  }
  return `Request failed with status ${response.status}.`;
}

export function AdminSourceManager() {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [filters, setFilters] = useState<Filters>({
    search: "",
    active: "",
    authorizationStatus: "",
    health: "",
    page: 1,
  });
  const [draft, setDraft] = useState({
    search: "",
    active: "",
    authorizationStatus: "",
    health: "",
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState({
    active: false,
    pollIntervalSeconds: 3600,
    rationale: "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const load = useCallback(
    async (activeFilters: Filters, signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(activeFilters.page),
        pageSize: "20",
      });
      if (activeFilters.search) params.set("search", activeFilters.search);
      if (activeFilters.active) params.set("active", activeFilters.active);
      if (activeFilters.authorizationStatus)
        params.set("authorizationStatus", activeFilters.authorizationStatus);
      if (activeFilters.health) params.set("health", activeFilters.health);
      try {
        const response = await fetch(`/api/admin/sources?${params}`, {
          signal,
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          setList({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404) {
          setList({
            kind: "unavailable",
            message:
              "The source administration API is not available in this deployment yet. No sources, policies, or activation state are displayed or changed.",
          });
          return;
        }
        if (!response.ok) {
          setList({
            kind: "error",
            message: `${await readApiError(response)} Nothing is estimated.`,
          });
          return;
        }
        const parsed = listResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setList({
            kind: "error",
            message:
              "The source administration API returned an unexpected shape. Nothing is displayed as if it succeeded.",
          });
          return;
        }
        setList({
          kind: "ready",
          rows: parsed.data.data,
          pagination: parsed.data.pagination,
          authorizationStatuses: [
            ...new Set(
              (parsed.data.facets?.authorizationStatuses ?? [])
                .map(facetLabel)
                .filter((entry): entry is string => entry !== null),
            ),
          ],
          healthStates: [
            ...new Set(
              (parsed.data.facets?.healthStates ?? [])
                .map(facetLabel)
                .filter((entry): entry is string => entry !== null),
            ),
          ],
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setList({
          kind: "error",
          message: "The source records could not be loaded. Try again.",
        });
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(filters, controller.signal);
    return () => controller.abort();
  }, [filters, load]);

  const selected =
    list.kind === "ready"
      ? (list.rows.find((row) => row.endpointId === selectedId) ?? null)
      : null;

  function selectSource(row: SourceRow) {
    setSelectedId(row.endpointId);
    setSettingsDraft({
      active: row.active,
      pollIntervalSeconds: row.pollIntervalSeconds,
      rationale: "",
    });
    setNotice(null);
  }

  async function saveSettings() {
    if (!selected) return;
    if (
      !Number.isInteger(settingsDraft.pollIntervalSeconds) ||
      settingsDraft.pollIntervalSeconds < pollIntervalMin ||
      settingsDraft.pollIntervalSeconds > pollIntervalMax
    ) {
      setNotice({
        tone: "error",
        message: `Poll interval must be an integer between ${pollIntervalMin} and ${pollIntervalMax} seconds.`,
      });
      return;
    }
    if (!settingsDraft.rationale.trim()) {
      setNotice({
        tone: "error",
        message: "A rationale is required before changing source settings.",
      });
      return;
    }
    if (settingsDraft.active && !selected.active) {
      const confirmed = window.confirm(
        "Activate collection for this source? Activation requires an authorized collection policy. A technically verified feed is not permission to collect.",
      );
      if (!confirmed) return;
    }
    setBusy("settings");
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/sources/${selected.endpointId}/settings`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            active: settingsDraft.active,
            pollIntervalSeconds: settingsDraft.pollIntervalSeconds,
            rationale: settingsDraft.rationale.trim(),
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({ tone: "success", message: "Source settings saved." });
      setSettingsDraft((current) => ({ ...current, rationale: "" }));
      await load(filters);
    } catch {
      setNotice({
        tone: "error",
        message: "Source settings could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      {notice ? (
        <p
          className={`m-0 rounded-xl border p-3 text-sm ${
            notice.tone === "success"
              ? "border-success bg-success/10"
              : "border-error bg-error/10"
          }`}
          role={notice.tone === "success" ? "status" : "alert"}
        >
          {notice.message}
        </p>
      ) : null}

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="source-table-heading"
      >
        <div className="grid gap-1">
          <h2 id="source-table-heading" className="m-0 text-lg">
            Source endpoints
          </h2>
          <p className="m-0 text-sm opacity-70">
            Authorization, technical verification evidence, and activation are
            separate columns. A verified feed is never treated as permission to
            collect.
          </p>
        </div>

        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({ ...draft, page: 1 });
          }}
          aria-label="Filter source endpoints"
        >
          <label className="grid gap-1 text-sm">
            Search
            <input
              className="input input-bordered input-sm"
              type="search"
              value={draft.search}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  search: event.target.value,
                }))
              }
              placeholder="Publisher or endpoint"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Active
            <select
              className="select select-bordered select-sm"
              value={draft.active}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  active: event.target.value,
                }))
              }
            >
              <option value="">All</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Authorization
            <select
              className="select select-bordered select-sm"
              value={draft.authorizationStatus}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  authorizationStatus: event.target.value,
                }))
              }
            >
              <option value="">All</option>
              {(list.kind === "ready" ? list.authorizationStatuses : []).map(
                (status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Health
            <select
              className="select select-bordered select-sm"
              value={draft.health}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  health: event.target.value,
                }))
              }
            >
              <option value="">All</option>
              {(list.kind === "ready" ? list.healthStates : []).map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-outline btn-sm" type="submit">
            Apply
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              setDraft({
                search: "",
                active: "",
                authorizationStatus: "",
                health: "",
              });
              setFilters({
                search: "",
                active: "",
                authorizationStatus: "",
                health: "",
                page: 1,
              });
            }}
          >
            Reset
          </button>
        </form>

        {list.kind === "loading" ? (
          <div className="grid gap-2" role="status" aria-live="polite">
            <span className="sr-only">Loading source endpoints…</span>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : list.kind === "unauthorized" ? (
          <div className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-3">
            <strong>
              {list.status === 401 ? "Sign in required" : "Not authorized"}
            </strong>
            <p className="m-0 text-sm">
              {list.status === 401
                ? "Your session is missing or expired, so no sources were returned."
                : "Your account is signed in but cannot manage sources."}
            </p>
            <Link className="quiet-link" href="/login?next=%2Fadmin%2Fsources">
              Go to sign in
            </Link>
          </div>
        ) : list.kind === "unavailable" || list.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {list.kind === "unavailable"
                ? "Source administration is unavailable"
                : "Sources could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{list.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setList({ kind: "loading" });
                void load(filters);
              }}
            >
              Retry
            </button>
          </div>
        ) : list.rows.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No source endpoints match these filters. The table stays empty
            rather than showing invented entries.
          </p>
        ) : (
          <>
            <div
              className="table-scroll-region"
              role="region"
              aria-label="Source endpoints"
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <thead>
                  <tr>
                    <th scope="col">Publisher / endpoint</th>
                    <th scope="col">Authorization</th>
                    <th scope="col">Technical evidence</th>
                    <th scope="col">Activation</th>
                    <th scope="col">Poll interval</th>
                    <th scope="col">Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {list.rows.map((row) => (
                    <tr key={row.endpointId}>
                      <th scope="row">
                        {row.publisherName}
                        <span className="table-secondary">
                          {row.platform} · {row.endpointType}
                        </span>
                      </th>
                      <td>
                        <span className="signal-chip">
                          {row.authorizationStatus ?? "Not recorded"}
                        </span>
                      </td>
                      <td>
                        <span className="table-secondary">
                          Last success:{" "}
                          {row.lastSuccessAt
                            ? formatManilaDate(row.lastSuccessAt)
                            : "Not recorded"}
                        </span>
                        <span className="table-secondary">
                          {row.lastError
                            ? `Last error: ${row.lastError}`
                            : "No stored error"}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`signal-chip ${
                            row.active ? "" : "signal-chip-warning"
                          }`}
                        >
                          {row.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td>{row.pollIntervalSeconds}s</td>
                      <td>
                        <button
                          className="btn btn-outline btn-xs"
                          type="button"
                          onClick={() => selectSource(row)}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-xs opacity-70">
                Page {list.pagination.page} of{" "}
                {Math.max(list.pagination.totalPages, 1)} ·{" "}
                {list.pagination.total} endpoint
                {list.pagination.total === 1 ? "" : "s"} in the stored sample
              </p>
              <div className="flex gap-2">
                <button
                  className="btn btn-outline btn-sm"
                  type="button"
                  disabled={list.pagination.page <= 1}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page - 1,
                    }))
                  }
                >
                  Previous
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  type="button"
                  disabled={list.pagination.page >= list.pagination.totalPages}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page + 1,
                    }))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}

        {selected ? (
          <div className="grid gap-3 rounded-xl border border-base-300 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>Settings for {selected.publisherName}</strong>
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => setSelectedId(null)}
              >
                Close
              </button>
            </div>
            <p className="m-0 text-xs opacity-70">
              Documented poll interval bounds: {pollIntervalMin}–
              {pollIntervalMax} seconds (5 minutes to 24 hours).
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  className="checkbox"
                  type="checkbox"
                  checked={settingsDraft.active}
                  onChange={(event) =>
                    setSettingsDraft((current) => ({
                      ...current,
                      active: event.target.checked,
                    }))
                  }
                />
                Active collection
              </label>
              <label className="grid gap-1 text-sm">
                Poll interval (seconds)
                <input
                  className="input input-bordered input-sm"
                  type="number"
                  min={pollIntervalMin}
                  max={pollIntervalMax}
                  step={1}
                  value={settingsDraft.pollIntervalSeconds}
                  onChange={(event) =>
                    setSettingsDraft((current) => ({
                      ...current,
                      pollIntervalSeconds: Number(event.target.value),
                    }))
                  }
                />
              </label>
            </div>
            {settingsDraft.active && !selected.active ? (
              <p className="m-0 rounded-lg border border-warning bg-warning/10 p-2 text-xs">
                Activation requires an authorized collection policy. Technical
                verification alone is not permission to collect.
              </p>
            ) : null}
            <label className="grid gap-1 text-sm">
              Rationale (required)
              <textarea
                className="textarea textarea-bordered"
                rows={2}
                maxLength={1000}
                value={settingsDraft.rationale}
                onChange={(event) =>
                  setSettingsDraft((current) => ({
                    ...current,
                    rationale: event.target.value,
                  }))
                }
                placeholder="Why is this change being made?"
              />
            </label>
            <button
              className="btn-reader justify-self-start"
              type="button"
              disabled={busy !== null}
              onClick={() => void saveSettings()}
            >
              {busy === "settings" ? "Saving…" : "Save source settings"}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
