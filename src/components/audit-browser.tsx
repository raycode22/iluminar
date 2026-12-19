"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const eventSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
const responseSchema = z.object({
  data: z.array(eventSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
});

const sensitiveKey =
  /key|token|password|secret|authorization|cookie|credential/i;

export function redactAuditMetadata(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditMetadata);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        sensitiveKey.test(key) ? "[redacted]" : redactAuditMetadata(entry),
      ]),
    );
  }
  return value;
}

export function AuditBrowser() {
  const [actorUserId, setActorUserId] = useState("");
  const [action, setAction] = useState("");
  const [targetType, setTargetType] = useState("");
  const [targetId, setTargetId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; data: z.infer<typeof responseSchema> }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (actorUserId) params.set("actorUserId", actorUserId);
    if (action) params.set("action", action);
    if (targetType) params.set("targetType", targetType);
    if (targetId) params.set("targetId", targetId);
    if (from) params.set("from", new Date(from).toISOString());
    if (to) params.set("to", new Date(to).toISOString());
    const response = await fetch(`/api/admin/audit?${params}`);
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        "Sign in with an administrator account to browse audit history.",
      );
    }
    if (!response.ok) throw new Error("Audit history could not be loaded.");
    return responseSchema.parse(body);
  }, [action, actorUserId, from, page, targetId, targetType, to]);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((data) => {
        if (!cancelled) setState({ kind: "ready", data });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              error instanceof Error
                ? error.message
                : "Audit history could not be loaded.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const filter = (update: () => void) => {
    update();
    setPage(1);
  };

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter audit history">
        <label>
          Actor user ID
          <input
            className="input input-bordered"
            value={actorUserId}
            onChange={(event) =>
              filter(() => setActorUserId(event.target.value))
            }
            placeholder="Optional UUID"
          />
        </label>
        <label>
          Action
          <input
            className="input input-bordered"
            value={action}
            onChange={(event) => filter(() => setAction(event.target.value))}
            placeholder="e.g. ingestion.run"
          />
        </label>
        <label>
          Target type
          <input
            className="input input-bordered"
            value={targetType}
            onChange={(event) =>
              filter(() => setTargetType(event.target.value))
            }
          />
        </label>
        <label>
          Target ID
          <input
            className="input input-bordered"
            value={targetId}
            onChange={(event) => filter(() => setTargetId(event.target.value))}
          />
        </label>
        <label>
          From
          <input
            className="input input-bordered"
            type="date"
            value={from}
            onChange={(event) => filter(() => setFrom(event.target.value))}
          />
        </label>
        <label>
          To
          <input
            className="input input-bordered"
            type="date"
            value={to}
            onChange={(event) => filter(() => setTo(event.target.value))}
          />
        </label>
      </div>
      {state.kind === "loading" ? (
        <p role="status">Loading audit history…</p>
      ) : null}
      {state.kind === "error" ? (
        <p className="registry-message registry-error" role="alert">
          {state.message}
        </p>
      ) : null}
      {state.kind === "ready" ? (
        <>
          <p className="method-note">
            Read-only. {state.data.pagination.total} event(s). Sensitive keys
            are redacted; events cannot be edited or deleted here.
          </p>
          <div
            className="table-scroll-region"
            role="region"
            aria-label="Audit events"
            tabIndex={0}
          >
            <table className="table table-zebra data-table">
              <thead>
                <tr>
                  <th scope="col">Timestamp</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Action</th>
                  <th scope="col">Target</th>
                  <th scope="col">Metadata</th>
                </tr>
              </thead>
              <tbody>
                {state.data.data.map((event) => (
                  <tr key={event.id}>
                    <td>
                      {new Date(event.createdAt).toLocaleString("en-PH", {
                        timeZone: "Asia/Manila",
                      })}
                    </td>
                    <th scope="row">
                      {event.actorUserId ?? "local_operator / system"}
                    </th>
                    <td>{event.action}</td>
                    <td>
                      {event.targetType}
                      {event.targetId ? ` · ${event.targetId}` : ""}
                    </td>
                    <td>
                      <code className="break-all">
                        {JSON.stringify(redactAuditMetadata(event.metadata))}
                      </code>
                    </td>
                  </tr>
                ))}
                {state.data.data.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No audit events match these filters.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="pagination-controls">
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1}
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.max(state.data.pagination.totalPages, 1)}
            </span>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              onClick={() => setPage((value) => value + 1)}
              disabled={page >= state.data.pagination.totalPages}
            >
              Next
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
