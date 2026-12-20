"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const autonomyLevels = [
  "propose",
  "act_with_audit",
  "act_and_self_correct",
  "restricted",
] as const;

const taskStatuses = [
  "pending",
  "queued",
  "running",
  "succeeded",
  "failed",
  "retry_wait",
  "cancelled",
  "quota_exhausted",
] as const;

const usageSchema = z.object({
  requestCount: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  estimatedCostMicros: z.number(),
});

const definitionSchema = z.looseObject({
  id: z.string(),
  agentKey: z.string(),
  name: z.string(),
  role: z.string(),
  version: z.string(),
  active: z.boolean(),
  autonomyLevel: z.string(),
  allowedCapabilities: z.array(z.string()).default([]),
  allowedTools: z.array(z.string()).default([]),
  status: z.string(),
  queue: z.record(z.string(), z.number()).default({}),
  usageInWindow: usageSchema.default({
    requestCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostMicros: 0,
  }),
  lastErrorCategory: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

const agentsResponseSchema = z.object({
  data: z.object({
    definitions: z.array(definitionSchema),
    routing: z.unknown().optional(),
    usageWindowHours: z.number(),
    queueStatuses: z.array(z.string()),
  }),
  disclosure: z.object({ note: z.string() }).optional(),
});

const taskSchema = z.looseObject({
  id: z.string(),
  taskType: z.string(),
  agentId: z.string(),
  agentKey: z.string(),
  agentName: z.string(),
  status: z.string(),
  priority: z.number(),
  retryCount: z.number(),
  maxAttempts: z.number(),
  correlationId: z.string(),
  createdAt: z.string(),
  queuedAt: z.string().nullable().optional(),
  availableAt: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  failedAt: z.string().nullable().optional(),
  errorCategory: z.string().nullable().optional(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
});

const tasksResponseSchema = z.object({
  data: z.array(taskSchema),
  payloadIncluded: z.boolean(),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
  note: z.string().optional(),
});

type AgentDefinition = z.infer<typeof definitionSchema>;
type AgentsData = z.infer<typeof agentsResponseSchema>["data"];
type TasksData = z.infer<typeof tasksResponseSchema>;

type AgentsState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: AgentsData; disclosure?: string };

type TasksState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: TasksData };

type Confirmation = {
  kind: "pause" | "resume";
  agent: AgentDefinition;
  rationale: string;
};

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

function formatCost(micros: number) {
  return `$${(micros / 1_000_000).toFixed(4)} estimated`;
}

export function AdminAgentManager() {
  const [agentsState, setAgentsState] = useState<AgentsState>({
    kind: "loading",
  });
  const [tasksState, setTasksState] = useState<TasksState>({ kind: "loading" });
  const [taskFilters, setTaskFilters] = useState({
    status: "",
    agentId: "",
    taskType: "",
    includePayload: false,
    page: 1,
  });
  const [taskDraft, setTaskDraft] = useState({
    status: "",
    agentId: "",
    taskType: "",
    includePayload: false,
  });
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState({
    active: true,
    autonomyLevel: "propose",
    rationale: "",
  });
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadAgents = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/agents", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setAgentsState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setAgentsState({
          kind: "unavailable",
          message:
            "The agent administration API is not available in this deployment yet.",
        });
        return;
      }
      if (!response.ok) {
        setAgentsState({
          kind: "error",
          message: `${await readApiError(response)} Nothing is estimated.`,
        });
        return;
      }
      const parsed = agentsResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setAgentsState({
          kind: "error",
          message: "The agent administration API returned an unexpected shape.",
        });
        return;
      }
      setAgentsState({
        kind: "ready",
        data: parsed.data.data,
        disclosure: parsed.data.disclosure?.note,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setAgentsState({
        kind: "error",
        message: "Agent definitions could not be loaded. Try again.",
      });
    }
  }, []);

  const loadTasks = useCallback(
    async (filters: typeof taskFilters, signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(filters.page),
        pageSize: "25",
      });
      if (filters.status) params.set("status", filters.status);
      if (filters.agentId) params.set("agentId", filters.agentId);
      if (filters.taskType) params.set("taskType", filters.taskType);
      if (filters.includePayload) params.set("includePayload", "true");
      try {
        const response = await fetch(`/api/admin/agents/tasks?${params}`, {
          signal,
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          setTasksState({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404) {
          setTasksState({
            kind: "unavailable",
            message:
              "The agent task API is not available in this deployment yet.",
          });
          return;
        }
        if (!response.ok) {
          setTasksState({
            kind: "error",
            message: `${await readApiError(response)} Nothing is estimated.`,
          });
          return;
        }
        const parsed = tasksResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setTasksState({
            kind: "error",
            message: "The agent task API returned an unexpected shape.",
          });
          return;
        }
        setTasksState({ kind: "ready", data: parsed.data });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setTasksState({
          kind: "error",
          message: "Agent tasks could not be loaded. Try again.",
        });
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAgents(controller.signal);
    return () => controller.abort();
  }, [loadAgents]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTasks(taskFilters, controller.signal);
    return () => controller.abort();
  }, [taskFilters, loadTasks]);

  const agents =
    agentsState.kind === "ready" ? agentsState.data.definitions : [];
  const selectedAgent =
    agents.find((agent) => agent.id === selectedAgentId) ?? null;

  function selectAgent(agent: AgentDefinition) {
    setSelectedAgentId(agent.id);
    setSettingsDraft({
      active: agent.active,
      autonomyLevel: agent.autonomyLevel,
      rationale: "",
    });
    setNotice(null);
  }

  async function saveSettings() {
    if (!selectedAgent) return;
    if (settingsDraft.rationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A rationale of at least 10 characters is required.",
      });
      return;
    }
    setBusy("settings");
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/agents/${selectedAgent.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          active: settingsDraft.active,
          autonomyLevel: settingsDraft.autonomyLevel,
          rationale: settingsDraft.rationale.trim(),
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setAgentsState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({ tone: "success", message: "Agent settings saved." });
      setSettingsDraft((current) => ({ ...current, rationale: "" }));
      await loadAgents();
    } catch {
      setNotice({
        tone: "error",
        message: "Agent settings could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function submitPauseResume() {
    if (!confirmation) return;
    setBusy("pause-resume");
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/agents/${confirmation.agent.id}/${confirmation.kind}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rationale: confirmation.rationale }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setAgentsState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: `Agent ${confirmation.kind === "pause" ? "paused" : "resumed"}.`,
      });
      setConfirmation(null);
      await loadAgents();
    } catch {
      setNotice({
        tone: "error",
        message: "The pause or resume request failed.",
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

      {confirmation ? (
        <div
          className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-4"
          role="alertdialog"
          aria-label="Confirm agent action"
        >
          <strong>
            {confirmation.kind === "pause" ? "Pause" : "Resume"}{" "}
            {confirmation.agent.name}?
          </strong>
          <p className="m-0 text-sm">
            The rationale “{confirmation.rationale}” will be recorded in the
            audit log.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-reader"
              type="button"
              onClick={() => void submitPauseResume()}
              disabled={busy !== null}
            >
              {busy === "pause-resume" ? "Working…" : "Confirm"}
            </button>
            <button
              className="btn-reader-ghost"
              type="button"
              onClick={() => setConfirmation(null)}
              disabled={busy !== null}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="agent-definitions-heading"
      >
        <div className="grid gap-1">
          <h2 id="agent-definitions-heading" className="m-0 text-lg">
            Agent definitions
          </h2>
          <p className="m-0 text-sm opacity-70">
            Definitions are separate from human users. Permission scopes, model
            configuration, leases, and payloads are not returned here.
          </p>
        </div>
        {agentsState.kind === "loading" ? (
          <div className="grid gap-2" role="status">
            <span className="sr-only">Loading agent definitions…</span>
            {[0, 1].map((index) => (
              <div
                key={index}
                className="h-24 animate-pulse rounded-xl bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : agentsState.kind === "unauthorized" ? (
          <div className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-3">
            <strong>
              {agentsState.status === 401
                ? "Sign in required"
                : "Not authorized"}
            </strong>
            <p className="m-0 text-sm">
              {agentsState.status === 401
                ? "Your session is missing or expired."
                : "Your account cannot administer agents."}
            </p>
            <Link className="quiet-link" href="/login?next=%2Fadmin%2Fagents">
              Go to sign in
            </Link>
          </div>
        ) : agentsState.kind === "unavailable" ||
          agentsState.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {agentsState.kind === "unavailable"
                ? "Agent administration is unavailable"
                : "Agent definitions could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{agentsState.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setAgentsState({ kind: "loading" });
                void loadAgents();
              }}
            >
              Retry
            </button>
          </div>
        ) : agents.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No agent definitions are registered.
          </p>
        ) : (
          <ul className="grid list-none gap-3 p-0 xl:grid-cols-2">
            {agents.map((agent) => (
              <li
                key={agent.id}
                className="grid content-start gap-2 rounded-xl border border-base-300 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{agent.name}</strong>
                  <span className="signal-chip">{agent.agentKey}</span>
                  <span className="signal-chip">v{agent.version}</span>
                  <span
                    className={`signal-chip ${
                      agent.active ? "" : "signal-chip-warning"
                    }`}
                  >
                    {agent.status}
                  </span>
                  <span className="signal-chip">
                    Autonomy: {agent.autonomyLevel.replaceAll("_", " ")}
                  </span>
                </div>
                <p className="m-0 text-xs opacity-70">Role: {agent.role}</p>
                <p className="m-0 text-xs">
                  Capabilities:{" "}
                  {agent.allowedCapabilities.join(", ") || "None recorded"}
                </p>
                <p className="m-0 text-xs opacity-70">
                  Tools: {agent.allowedTools.join(", ") || "None recorded"}
                </p>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(agent.queue).map(([status, value]) => (
                    <span className="signal-chip" key={status}>
                      {status}: {value}
                    </span>
                  ))}
                </div>
                <p className="m-0 text-xs opacity-70">
                  Last {agentsState.data.usageWindowHours}h usage:{" "}
                  {agent.usageInWindow.requestCount} requests ·{" "}
                  {agent.usageInWindow.totalTokens} tokens ·{" "}
                  {formatCost(agent.usageInWindow.estimatedCostMicros)}
                </p>
                <p className="m-0 text-xs opacity-70">
                  Last error: {agent.lastErrorCategory ?? "None recorded"} ·
                  Updated {formatManilaDate(agent.updatedAt ?? null)}
                </p>
                <button
                  className="btn btn-outline btn-xs justify-self-start"
                  type="button"
                  onClick={() => selectAgent(agent)}
                >
                  Manage
                </button>
              </li>
            ))}
          </ul>
        )}

        {selectedAgent ? (
          <div className="grid gap-3 rounded-xl border border-base-300 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>Settings for {selectedAgent.name}</strong>
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => setSelectedAgentId(null)}
              >
                Close
              </button>
            </div>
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
                Active
              </label>
              <label className="grid gap-1 text-sm">
                Autonomy level
                <select
                  className="select select-bordered select-sm"
                  value={settingsDraft.autonomyLevel}
                  onChange={(event) =>
                    setSettingsDraft((current) => ({
                      ...current,
                      autonomyLevel: event.target.value,
                    }))
                  }
                >
                  {autonomyLevels.map((level) => (
                    <option key={level} value={level}>
                      {level.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              Rationale (10–3000 characters, required)
              <textarea
                className="textarea textarea-bordered"
                rows={2}
                maxLength={3000}
                value={settingsDraft.rationale}
                onChange={(event) =>
                  setSettingsDraft((current) => ({
                    ...current,
                    rationale: event.target.value,
                  }))
                }
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-outline btn-sm"
                type="button"
                disabled={busy !== null}
                onClick={() => void saveSettings()}
              >
                Save settings
              </button>
              <button
                className="btn btn-warning btn-sm"
                type="button"
                disabled={
                  busy !== null || settingsDraft.rationale.trim().length < 10
                }
                onClick={() =>
                  setConfirmation({
                    kind: selectedAgent.active ? "pause" : "resume",
                    agent: selectedAgent,
                    rationale: settingsDraft.rationale.trim(),
                  })
                }
              >
                {selectedAgent.active ? "Pause agent" : "Resume agent"}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="agent-tasks-heading"
      >
        <div className="grid gap-1">
          <h2 id="agent-tasks-heading" className="m-0 text-lg">
            Agent tasks
          </h2>
          <p className="m-0 text-sm opacity-70">
            Payloads are hidden by default. When requested they are redacted by
            the API; lease hashes and execution metadata are never returned.
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setTaskFilters({ ...taskDraft, page: 1 });
          }}
          aria-label="Filter agent tasks"
        >
          <label className="grid gap-1 text-sm">
            Status
            <select
              className="select select-bordered select-sm"
              value={taskDraft.status}
              onChange={(event) =>
                setTaskDraft((current) => ({
                  ...current,
                  status: event.target.value,
                }))
              }
            >
              <option value="">All statuses</option>
              {taskStatuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Agent
            <select
              className="select select-bordered select-sm"
              value={taskDraft.agentId}
              onChange={(event) =>
                setTaskDraft((current) => ({
                  ...current,
                  agentId: event.target.value,
                }))
              }
            >
              <option value="">All agents</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Task type
            <input
              className="input input-bordered input-sm"
              value={taskDraft.taskType}
              onChange={(event) =>
                setTaskDraft((current) => ({
                  ...current,
                  taskType: event.target.value,
                }))
              }
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              className="checkbox"
              type="checkbox"
              checked={taskDraft.includePayload}
              onChange={(event) =>
                setTaskDraft((current) => ({
                  ...current,
                  includePayload: event.target.checked,
                }))
              }
            />
            Include redacted payloads
          </label>
          <button className="btn btn-outline btn-sm" type="submit">
            Apply
          </button>
        </form>

        {tasksState.kind === "loading" ? (
          <div className="grid gap-2" role="status">
            <span className="sr-only">Loading agent tasks…</span>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : tasksState.kind === "unauthorized" ? (
          <p className="m-0 text-sm" role="status">
            {tasksState.status === 401 ? "Sign in required" : "Not authorized"}{" "}
            · no tasks are shown.
          </p>
        ) : tasksState.kind === "unavailable" || tasksState.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {tasksState.kind === "unavailable"
                ? "Agent task history is unavailable"
                : "Agent tasks could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{tasksState.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setTasksState({ kind: "loading" });
                void loadTasks(taskFilters);
              }}
            >
              Retry
            </button>
          </div>
        ) : tasksState.data.data.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No agent tasks match these filters.
          </p>
        ) : (
          <>
            <div
              className="table-scroll-region"
              role="region"
              aria-label="Agent tasks"
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col">Agent</th>
                    <th scope="col">Status</th>
                    <th scope="col">Attempts</th>
                    <th scope="col">Created</th>
                    <th scope="col">Error</th>
                  </tr>
                </thead>
                <tbody>
                  {tasksState.data.data.map((task) => (
                    <tr key={task.id}>
                      <th scope="row">
                        {task.taskType}
                        <span className="table-secondary">{task.id}</span>
                        {task.input !== undefined ||
                        task.output !== undefined ? (
                          <details>
                            <summary>Redacted payload</summary>
                            <pre className="overflow-x-auto text-xs">
                              {JSON.stringify(
                                { input: task.input, output: task.output },
                                null,
                                2,
                              )}
                            </pre>
                          </details>
                        ) : null}
                      </th>
                      <td>
                        {task.agentName}
                        <span className="table-secondary">{task.agentKey}</span>
                      </td>
                      <td>
                        <span
                          className={`signal-chip ${
                            task.status === "failed"
                              ? "signal-chip-warning"
                              : ""
                          }`}
                        >
                          {task.status}
                        </span>
                      </td>
                      <td>
                        {task.retryCount}/{task.maxAttempts}
                      </td>
                      <td>{formatManilaDate(task.createdAt)}</td>
                      <td>
                        {task.errorCategory ?? "None recorded"}
                        {task.failedAt
                          ? ` · ${formatManilaDate(task.failedAt)}`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-xs opacity-70">
                Page {tasksState.data.pagination.page} of{" "}
                {Math.max(tasksState.data.pagination.totalPages, 1)} ·{" "}
                {tasksState.data.pagination.total} task
                {tasksState.data.pagination.total === 1 ? "" : "s"} in the
                stored sample
                {tasksState.data.payloadIncluded
                  ? " · payloads included and redacted"
                  : " · payloads excluded"}
              </p>
              <div className="flex gap-2">
                <button
                  className="btn btn-outline btn-sm"
                  type="button"
                  disabled={tasksState.data.pagination.page <= 1}
                  onClick={() =>
                    setTaskFilters((current) => ({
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
                  disabled={
                    tasksState.data.pagination.page >=
                    tasksState.data.pagination.totalPages
                  }
                  onClick={() =>
                    setTaskFilters((current) => ({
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
        {tasksState.kind === "ready" && tasksState.data.note ? (
          <p className="m-0 text-xs opacity-70">{tasksState.data.note}</p>
        ) : null}
      </section>
    </div>
  );
}
