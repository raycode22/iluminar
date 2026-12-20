"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const summarySchema = z.object({
  jobsByStatus: z.record(z.string(), z.number()).optional().default({}),
  runsByStatus: z.record(z.string(), z.number()).optional().default({}),
  oldestPendingAgeSeconds: z.number().nullable().optional(),
  activeLeases: z.number(),
  expiredLeases: z.number(),
  failedLast24h: z.number(),
  providerCircuits: z.unknown(),
  sourcesByState: z.record(z.string(), z.number()).optional().default({}),
});

const summaryResponseSchema = z.object({ data: summarySchema });

const failedItemSchema = z.looseObject({
  id: z.string(),
  kind: z.string().optional(),
  jobId: z.string().optional(),
  endpointId: z.string().optional(),
  endpointName: z.string().optional(),
  publisherName: z.string().optional(),
  status: z.string().optional(),
  errorCode: z.string().nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  failedAt: z.string().nullable().optional(),
  createdAt: z.string().nullable().optional(),
});

const failedResponseSchema = z.object({
  data: z.array(failedItemSchema),
  pagination: z
    .object({
      page: z.number(),
      pageSize: z.number(),
      total: z.number(),
      totalPages: z.number(),
    })
    .optional(),
});

type Summary = z.infer<typeof summarySchema>;
type FailedItem = z.infer<typeof failedItemSchema>;
type Pagination = z.infer<typeof failedResponseSchema>["pagination"];

type SummaryState =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "unauthorized"; status: number }
  | { kind: "ready"; summary: Summary };

type FailedState =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "unauthorized"; status: number }
  | { kind: "ready"; items: FailedItem[]; pagination: Pagination | null };

function formatAge(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "Not reported";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m (${seconds}s)`;
}

function circuitEntries(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((entry, index) => {
      if (entry && typeof entry === "object") {
        const record = entry as Record<string, unknown>;
        return {
          key: String(
            record.providerKey ?? record.key ?? `provider-${index + 1}`,
          ),
          state: String(record.circuitState ?? record.state ?? "unknown"),
        };
      }
      return { key: `provider-${index + 1}`, state: String(entry) };
    });
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(
      ([key, entry]) => {
        if (entry && typeof entry === "object") {
          const record = entry as Record<string, unknown>;
          return {
            key,
            state: String(record.circuitState ?? record.state ?? "unknown"),
          };
        }
        return { key, state: String(entry) };
      },
    );
  }
  return [];
}

async function readApiError(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      return error.message;
    }
  }
  return `Request failed with status ${response.status}.`;
}

function MetricTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail: string;
}) {
  return (
    <div className="grid content-start gap-1 rounded-xl border border-base-300 p-3">
      <span className="text-xs font-bold tracking-wide uppercase opacity-70">
        {label}
      </span>
      <strong className="text-xl">{value}</strong>
      <span className="text-xs leading-snug opacity-70">{detail}</span>
    </div>
  );
}

export function AdminIngestionManager() {
  const [summaryState, setSummaryState] = useState<SummaryState>({
    kind: "loading",
  });
  const [failedPage, setFailedPage] = useState(1);
  const [failedState, setFailedState] = useState<FailedState>({
    kind: "loading",
  });
  const [retryTarget, setRetryTarget] = useState<{
    jobId: string;
    label: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/ingestion", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setSummaryState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setSummaryState({
          kind: "unavailable",
          message:
            "The ingestion administration API is not available in this deployment yet. No counts are displayed or estimated.",
        });
        return;
      }
      if (!response.ok) {
        setSummaryState({
          kind: "error",
          message: `${await readApiError(response)} Nothing is estimated.`,
        });
        return;
      }
      const parsed = summaryResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setSummaryState({
          kind: "error",
          message:
            "The ingestion API returned an unexpected shape. Nothing is displayed as if it succeeded.",
        });
        return;
      }
      setSummaryState({ kind: "ready", summary: parsed.data.data });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setSummaryState({
        kind: "error",
        message: "Ingestion summary data could not be loaded. Try again.",
      });
    }
  }, []);

  const loadFailed = useCallback(async (page: number, signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/admin/ingestion/failed?page=${page}`, {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setFailedState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setFailedState({
          kind: "unavailable",
          message:
            "The failed-ingestion API is not available in this deployment yet. No failed items are displayed or estimated.",
        });
        return;
      }
      if (!response.ok) {
        setFailedState({
          kind: "error",
          message: `${await readApiError(response)} Nothing is estimated.`,
        });
        return;
      }
      const parsed = failedResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setFailedState({
          kind: "error",
          message:
            "The failed-ingestion API returned an unexpected shape. Nothing is displayed as if it succeeded.",
        });
        return;
      }
      setFailedState({
        kind: "ready",
        items: parsed.data.data,
        pagination: parsed.data.pagination ?? null,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFailedState({
        kind: "error",
        message: "Recent failed items could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSummary(controller.signal);
    return () => controller.abort();
  }, [loadSummary]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadFailed(failedPage, controller.signal);
    return () => controller.abort();
  }, [failedPage, loadFailed]);

  async function retryJob() {
    if (!retryTarget) return;
    setBusy("retry");
    setNotice(null);
    try {
      const response = await fetch(
        `/api/ingestion/jobs/${retryTarget.jobId}/retry`,
        { method: "POST" },
      );
      if (response.status === 401 || response.status === 403) {
        setFailedState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Ingestion job queued for retry.",
      });
      setRetryTarget(null);
      await loadFailed(failedPage);
    } catch {
      setNotice({ tone: "error", message: "The retry request failed." });
    } finally {
      setBusy(null);
    }
  }

  const summary = summaryState.kind === "ready" ? summaryState.summary : null;
  const circuits = summary ? circuitEntries(summary.providerCircuits) : [];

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

      {retryTarget ? (
        <div
          className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-4"
          role="alertdialog"
          aria-label="Confirm ingestion retry"
        >
          <strong>Retry {retryTarget.label}?</strong>
          <p className="m-0 text-sm">
            The failed job is requeued only when it still has attempts
            remaining. The retry is recorded in the audit log.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-reader"
              type="button"
              onClick={() => void retryJob()}
              disabled={busy !== null}
            >
              {busy === "retry" ? "Retrying…" : "Confirm retry"}
            </button>
            <button
              className="btn-reader-ghost"
              type="button"
              onClick={() => setRetryTarget(null)}
              disabled={busy !== null}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="ingestion-summary-heading"
      >
        <div className="grid gap-1">
          <h2 id="ingestion-summary-heading" className="m-0 text-lg">
            Ingestion summary
          </h2>
          <p className="m-0 text-sm opacity-70">
            Counts are stored states. Ages are as of page load; the 24-hour
            failure count has an explicit rolling window.
          </p>
        </div>
        {summaryState.kind === "loading" ? (
          <div
            className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
            role="status"
          >
            <span className="sr-only">Loading ingestion summary…</span>
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="h-20 animate-pulse rounded-xl bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : summaryState.kind === "unauthorized" ? (
          <div className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-3">
            <strong>
              {summaryState.status === 401
                ? "Sign in required"
                : "Not authorized"}
            </strong>
            <p className="m-0 text-sm">
              {summaryState.status === 401
                ? "Your session is missing or expired, so no ingestion data was returned."
                : "Your account cannot read ingestion operations."}
            </p>
            <Link
              className="quiet-link"
              href="/login?next=%2Fadmin%2Fingestion"
            >
              Go to sign in
            </Link>
          </div>
        ) : summaryState.kind === "unavailable" ||
          summaryState.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {summaryState.kind === "unavailable"
                ? "Ingestion administration is unavailable"
                : "Ingestion summary could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{summaryState.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setSummaryState({ kind: "loading" });
                void loadSummary();
              }}
            >
              Retry
            </button>
          </div>
        ) : summary ? (
          <>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <MetricTile
                label="Oldest pending"
                value={formatAge(summary.oldestPendingAgeSeconds)}
                detail="Age as of page load; stored pending jobs only"
              />
              <MetricTile
                label="Active leases"
                value={summary.activeLeases}
                detail="Currently held job leases"
              />
              <MetricTile
                label="Expired leases"
                value={summary.expiredLeases}
                detail="Leases past expiry at page load"
              />
              <MetricTile
                label="Failed last 24h"
                value={summary.failedLast24h}
                detail="Rolling 24 hours ending at page load"
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <h3 className="m-0 text-sm font-bold">
                  Jobs by status (all stored)
                </h3>
                <dl className="coverage-count-list">
                  {Object.entries(summary.jobsByStatus).map(
                    ([status, value]) => (
                      <div key={status}>
                        <dt>{status}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                  )}
                </dl>
              </div>
              <div>
                <h3 className="m-0 text-sm font-bold">
                  Runs by status (all stored)
                </h3>
                <dl className="coverage-count-list">
                  {Object.entries(summary.runsByStatus).map(
                    ([status, value]) => (
                      <div key={status}>
                        <dt>{status}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                  )}
                </dl>
              </div>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <div>
                <h3 className="m-0 text-sm font-bold">Provider circuits</h3>
                {circuits.length === 0 ? (
                  <p className="m-0 text-sm opacity-70">
                    No provider circuit state was returned.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {circuits.map((circuit) => (
                      <span className="signal-chip" key={circuit.key}>
                        {circuit.key}: {circuit.state}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <h3 className="m-0 text-sm font-bold">Sources by state</h3>
                <dl className="coverage-count-list">
                  {Object.entries(summary.sourcesByState).map(
                    ([state, value]) => (
                      <div key={state}>
                        <dt>{state}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                  )}
                </dl>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="failed-ingestion-heading"
      >
        <div className="grid gap-1">
          <h2 id="failed-ingestion-heading" className="m-0 text-lg">
            Recent failed items
          </h2>
          <p className="m-0 text-sm opacity-70">
            Bounded to this page. Error codes and endpoint names are shown as
            stored; no failure is inferred.
          </p>
        </div>
        {failedState.kind === "loading" ? (
          <div className="grid gap-2" role="status">
            <span className="sr-only">Loading failed ingestion items…</span>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : failedState.kind === "unauthorized" ? (
          <p role="status" className="m-0 text-sm">
            {failedState.status === 401
              ? "Sign in required to read failed items."
              : "Not authorized to read failed items."}
          </p>
        ) : failedState.kind === "unavailable" ||
          failedState.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {failedState.kind === "unavailable"
                ? "Failed-item history is unavailable"
                : "Failed items could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{failedState.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setFailedState({ kind: "loading" });
                void loadFailed(failedPage);
              }}
            >
              Retry
            </button>
          </div>
        ) : failedState.items.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No failed ingestion items are stored on this page.
          </p>
        ) : (
          <>
            <div
              className="table-scroll-region"
              role="region"
              aria-label="Recent failed ingestion items"
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <thead>
                  <tr>
                    <th scope="col">Endpoint</th>
                    <th scope="col">Kind / status</th>
                    <th scope="col">Error</th>
                    <th scope="col">When</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {failedState.items.map((item) => {
                    const jobId =
                      item.jobId ?? (item.kind === "job" ? item.id : undefined);
                    return (
                      <tr key={item.id}>
                        <th scope="row">
                          {item.endpointName ??
                            item.publisherName ??
                            "Unknown endpoint"}
                          <span className="table-secondary">
                            {item.endpointId ?? "Endpoint ID not supplied"}
                          </span>
                        </th>
                        <td>
                          {item.kind ?? "item"} · {item.status ?? "unknown"}
                        </td>
                        <td>
                          <strong>{item.errorCode ?? "No error code"}</strong>
                          <span className="table-secondary">
                            {item.errorMessage ?? "No stored message"}
                          </span>
                        </td>
                        <td>
                          {formatManilaDate(
                            item.failedAt ?? item.createdAt ?? null,
                          )}
                        </td>
                        <td>
                          {jobId ? (
                            <button
                              className="btn btn-outline btn-xs"
                              type="button"
                              onClick={() =>
                                setRetryTarget({
                                  jobId,
                                  label:
                                    item.endpointName ??
                                    item.publisherName ??
                                    "this failed job",
                                })
                              }
                            >
                              Retry
                            </button>
                          ) : (
                            <span className="text-xs opacity-70">
                              No retry target
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {failedState.pagination ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 text-xs opacity-70">
                  Page {failedState.pagination.page} of{" "}
                  {Math.max(failedState.pagination.totalPages, 1)} ·{" "}
                  {failedState.pagination.total} failed item
                  {failedState.pagination.total === 1 ? "" : "s"}
                </p>
                <div className="flex gap-2">
                  <button
                    className="btn btn-outline btn-sm"
                    type="button"
                    disabled={failedState.pagination.page <= 1}
                    onClick={() =>
                      setFailedPage((page) => Math.max(1, page - 1))
                    }
                  >
                    Previous
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    type="button"
                    disabled={
                      failedState.pagination.page >=
                      failedState.pagination.totalPages
                    }
                    onClick={() => setFailedPage((page) => page + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      <p className="m-0 text-xs opacity-70">
        Retry is available only because an authorized ingestion retry API
        exists; it is offered per failed job with confirmation. No live
        collection is started from this page. See{" "}
        <Link className="quiet-link" href="/admin">
          Control Center overview
        </Link>{" "}
        for current system state.
      </p>
    </div>
  );
}
