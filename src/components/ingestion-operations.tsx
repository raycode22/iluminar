"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const sourceSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  status: z.string(),
  validationStatus: z.string(),
  feedVerificationStatus: z.string(),
  feedLastCheckedAt: z.string().nullable(),
  feedLastSuccessfulAt: z.string().nullable(),
  feedLastError: z.string().nullable(),
  termsReviewed: z.boolean(),
  deactivatedAt: z.string().nullable(),
  pollIntervalSeconds: z.number(),
  lastPolledAt: z.string().nullable(),
  nextPollAt: z.string().nullable(),
});

const sourceListSchema = z.object({
  data: z.array(sourceSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

const runSchema = z.object({
  id: z.string().uuid(),
  jobId: z.string().uuid().nullable(),
  endpointId: z.string().uuid(),
  status: z.string(),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  httpStatus: z.number().nullable(),
  itemsSeen: z.number(),
  itemsCreated: z.number(),
  itemsUpdated: z.number(),
  itemsRejected: z.number(),
  duplicatesFound: z.number(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  retryCount: z.number(),
  publisherName: z.string(),
  feedUrl: z.string(),
});

const runsSchema = z.object({ data: z.array(runSchema) });

function messageFrom(body: unknown, fallback: string): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

function format(value: string | null) {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
}

export function IngestionOperations() {
  const [sources, setSources] = useState<z.infer<typeof sourceSchema>[]>([]);
  const [runs, setRuns] = useState<z.infer<typeof runSchema>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sourceResponse, runResponse] = await Promise.all([
      fetch("/api/ingestion/sources?pageSize=100"),
      fetch("/api/ingestion/runs?limit=50"),
    ]);
    if (sourceResponse.status === 401 || runResponse.status === 401) {
      throw new Error(
        "Sign in with an authorized account to manage ingestion.",
      );
    }
    if (sourceResponse.status === 403 || runResponse.status === 403) {
      throw new Error("Your role does not permit ingestion operations.");
    }
    const sourceBody: unknown = await sourceResponse.json();
    const runBody: unknown = await runResponse.json();
    if (!sourceResponse.ok) {
      throw new Error(
        messageFrom(sourceBody, "Source health could not be loaded."),
      );
    }
    if (!runResponse.ok) {
      throw new Error(
        messageFrom(runBody, "Ingestion runs could not be loaded."),
      );
    }
    setSources(sourceListSchema.parse(sourceBody).data);
    setRuns(runsSchema.parse(runBody).data);
  }, []);

  useEffect(() => {
    async function refresh() {
      setLoading(true);
      setError("");
      try {
        await load();
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Ingestion operations could not be loaded.",
        );
      } finally {
        setLoading(false);
      }
    }
    void refresh();
  }, [load]);

  async function perform(
    id: string,
    action: () => Promise<{ ok: boolean; body: unknown; fallback: string }>,
  ) {
    setBusyId(id);
    setError("");
    setMessage("");
    try {
      const result = await action();
      if (!result.ok) {
        throw new Error(messageFrom(result.body, result.fallback));
      }
      setMessage(result.fallback);
      await load();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "The operation failed.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function runSource(endpointId: string) {
    await perform(endpointId, async () => {
      const response = await fetch(`/api/ingestion/run/${endpointId}`, {
        method: "POST",
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        return {
          ok: false,
          body,
          fallback: "Controlled ingestion failed.",
        };
      }
      const data = z
        .object({
          data: z.object({
            status: z.string(),
            itemsCreated: z.number(),
            duplicatesFound: z.number(),
          }),
        })
        .parse(body).data;
      return {
        ok: true,
        body,
        fallback: `Ingestion ${data.status}: ${data.itemsCreated} new articles, ${data.duplicatesFound} duplicates.`,
      };
    });
  }

  async function deactivate(endpointId: string) {
    await perform(endpointId, async () => {
      const response = await fetch(`/api/ingestion/sources/${endpointId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          active: false,
          rationale: "Deactivated from the ingestion operations interface.",
        }),
      });
      const body: unknown = await response.json();
      return {
        ok: response.ok,
        body,
        fallback: "Source deactivated.",
      };
    });
  }

  async function retry(jobId: string) {
    await perform(jobId, async () => {
      const response = await fetch(`/api/ingestion/jobs/${jobId}/retry`, {
        method: "POST",
      });
      const body: unknown = await response.json();
      return { ok: response.ok, body, fallback: "Failed job re-queued." };
    });
  }

  return (
    <div className="source-directory">
      {error ? (
        <p className="registry-message registry-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="registry-message" role="status">
          {message}
        </p>
      ) : null}
      {loading ? <p role="status">Loading ingestion operations…</p> : null}

      <h3>Source health</h3>
      <div
        className="table-scroll-region"
        role="region"
        aria-label="Source health"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">State</th>
              <th scope="col">Last success</th>
              <th scope="col">Last error</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source) => {
              const active =
                source.status === "active" && !source.deactivatedAt;
              return (
                <tr key={source.id}>
                  <th scope="row">
                    <span className="break-all">{source.url}</span>
                    <span className="table-secondary">
                      Poll interval {source.pollIntervalSeconds}s
                    </span>
                  </th>
                  <td>
                    <span>{active ? "Active" : source.status}</span>
                    <span className="table-secondary">
                      Feed: {source.feedVerificationStatus.replaceAll("_", " ")}
                    </span>
                    <span className="table-secondary">
                      Terms reviewed: {source.termsReviewed ? "yes" : "no"} ·
                      validated: {source.validationStatus}
                    </span>
                  </td>
                  <td>{format(source.feedLastSuccessfulAt)}</td>
                  <td>{source.feedLastError ?? "None recorded"}</td>
                  <td>
                    <div className="registry-row-actions">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busyId !== null}
                        onClick={() => void runSource(source.id)}
                      >
                        {busyId === source.id ? "Working…" : "Run ingestion"}
                      </button>
                      {active ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void deactivate(source.id)}
                        >
                          Deactivate
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && sources.length === 0 ? (
              <tr>
                <td colSpan={5}>No source endpoints are registered.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <h3>Recent ingestion runs</h3>
      <div
        className="table-scroll-region"
        role="region"
        aria-label="Recent ingestion runs"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <thead>
            <tr>
              <th scope="col">Source / time</th>
              <th scope="col">Status</th>
              <th scope="col">Counts</th>
              <th scope="col">Error</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <th scope="row">
                  {run.publisherName}
                  <span className="table-secondary">
                    {format(run.startedAt)}
                  </span>
                </th>
                <td>
                  {run.status}
                  <span className="table-secondary">
                    HTTP {run.httpStatus ?? "n/a"}
                  </span>
                </td>
                <td>
                  {run.itemsCreated} created · {run.itemsUpdated} updated ·{" "}
                  {run.duplicatesFound} duplicates · {run.itemsRejected}{" "}
                  rejected
                  <span className="table-secondary">
                    {run.itemsSeen} entries seen
                  </span>
                </td>
                <td>
                  {run.errorCode ?? "None"}
                  {run.errorMessage ? (
                    <span className="table-secondary">{run.errorMessage}</span>
                  ) : null}
                </td>
                <td>
                  {run.jobId && run.status === "failed" ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={busyId !== null}
                      onClick={() => void retry(run.jobId as string)}
                    >
                      Retry job
                    </button>
                  ) : (
                    <span>No action</span>
                  )}
                </td>
              </tr>
            ))}
            {!loading && runs.length === 0 ? (
              <tr>
                <td colSpan={5}>No ingestion runs have been recorded.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
