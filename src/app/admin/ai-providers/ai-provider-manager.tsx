"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const assignmentSchema = z.object({
  providerKey: z.string(),
  model: z.string(),
});

const credentialSchema = z.object({
  id: z.string(),
  providerKey: z.string(),
  label: z.string(),
  maskedHint: z.string(),
  status: z.string(),
  adapterImplemented: z.boolean(),
  rotatedAt: z.string().nullable().optional(),
});

const catalogEntrySchema = z.object({
  key: z.string(),
  displayName: z.string(),
  adapterImplemented: z.boolean(),
});

const providersResponseSchema = z.object({
  data: z.array(credentialSchema),
  providers: z.array(catalogEntrySchema),
  routing: z
    .object({ assignments: z.record(z.string(), assignmentSchema) })
    .optional(),
});

const routingResponseSchema = z.object({
  data: z.object({ assignments: z.record(z.string(), assignmentSchema) }),
  tasks: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      requiredCapabilities: z.array(z.string()),
    }),
  ),
});

const testResponseSchema = z.object({
  data: z.object({ status: z.string(), message: z.string() }),
});

type Credential = z.infer<typeof credentialSchema>;
type CatalogEntry = z.infer<typeof catalogEntrySchema>;
type Assignment = z.infer<typeof assignmentSchema>;
type Task = z.infer<typeof routingResponseSchema>["tasks"][number];

type Snapshot = {
  credentials: Credential[];
  catalog: CatalogEntry[];
  assignments: Record<string, Assignment>;
  tasks: Task[];
};

type ViewState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; snapshot: Snapshot };

type Confirmation =
  | { kind: "add"; providerKey: string; label: string; apiKey: string }
  | { kind: "revoke"; credential: Credential };

type Notice = { tone: "success" | "error"; message: string };

function errorForStatus(status: number) {
  if (status === 401 || status === 403) return "authorization";
  if (status === 404)
    return "The AI provider administration API is not available in this deployment yet.";
  return `The request failed with status ${status}. Nothing was changed or estimated.`;
}

export function AiProviderManager() {
  const [view, setView] = useState<ViewState>({ kind: "loading" });
  const [routingDraft, setRoutingDraft] = useState<Record<string, Assignment>>(
    {},
  );
  const [providerKey, setProviderKey] = useState("");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { status: string; message: string }>
  >({});

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [providersResponse, routingResponse] = await Promise.all([
        fetch("/api/admin/ai/providers", { signal, cache: "no-store" }),
        fetch("/api/admin/ai/routing", { signal, cache: "no-store" }),
      ]);
      const unauthorized = [providersResponse, routingResponse].find(
        (response) => response.status === 401 || response.status === 403,
      );
      if (unauthorized) {
        setView({ kind: "unauthorized", status: unauthorized.status });
        return;
      }
      if (providersResponse.status === 404 || routingResponse.status === 404) {
        setView({
          kind: "unavailable",
          message:
            "The AI provider administration API is not available in this deployment yet. No credentials, routing, or provider state are displayed or changed.",
        });
        return;
      }
      if (!providersResponse.ok || !routingResponse.ok) {
        setView({
          kind: "error",
          message: `The AI provider API returned ${providersResponse.status} for credentials and ${routingResponse.status} for routing. Nothing is estimated.`,
        });
        return;
      }
      const providersBody = providersResponseSchema.safeParse(
        await providersResponse.json(),
      );
      const routingBody = routingResponseSchema.safeParse(
        await routingResponse.json(),
      );
      if (!providersBody.success || !routingBody.success) {
        setView({
          kind: "error",
          message:
            "The AI provider API returned an unexpected shape. Nothing is displayed as if it succeeded.",
        });
        return;
      }
      const snapshot: Snapshot = {
        credentials: providersBody.data.data,
        catalog: providersBody.data.providers,
        assignments:
          providersBody.data.routing?.assignments ??
          routingBody.data.data.assignments,
        tasks: routingBody.data.tasks,
      };
      setView({ kind: "ready", snapshot });
      setRoutingDraft(snapshot.assignments);
      setProviderKey((current) => current || snapshot.catalog[0]?.key || "");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setView({
        kind: "error",
        message: "The AI provider data could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API responses, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const modelOptions = useMemo(() => {
    const map = new Map<string, Set<string>>();
    const add = (assignment?: Assignment) => {
      if (!assignment) return;
      const models = map.get(assignment.providerKey) ?? new Set<string>();
      if (assignment.model) models.add(assignment.model);
      map.set(assignment.providerKey, models);
    };
    if (view.kind === "ready") {
      Object.values(view.snapshot.assignments).forEach(add);
    }
    Object.values(routingDraft).forEach(add);
    return map;
  }, [view, routingDraft]);

  const ready = view.kind === "ready" ? view.snapshot : null;
  const implementedProviders =
    ready?.catalog.filter((provider) => provider.adapterImplemented) ?? [];
  const unsupportedProviders =
    ready?.catalog.filter((provider) => !provider.adapterImplemented) ?? [];
  const routingDirty =
    ready !== null &&
    JSON.stringify(routingDraft) !== JSON.stringify(ready.assignments);

  async function submitConfirmation() {
    if (!confirmation) return;
    setBusy(confirmation.kind);
    setNotice(null);
    try {
      if (confirmation.kind === "add") {
        const response = await fetch("/api/admin/ai/providers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            providerKey: confirmation.providerKey,
            label: confirmation.label,
            apiKey: confirmation.apiKey,
          }),
        });
        if (response.status === 401 || response.status === 403) {
          setView({ kind: "unauthorized", status: response.status });
          return;
        }
        if (!response.ok) {
          setNotice({
            tone: "error",
            message: errorForStatus(response.status),
          });
          return;
        }
        setNotice({
          tone: "success",
          message:
            "Credential stored. The API key is write-only and was not returned.",
        });
        setApiKey("");
        setLabel("");
      } else {
        const response = await fetch(
          `/api/admin/ai/providers/${confirmation.credential.id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status: "revoked" }),
          },
        );
        if (response.status === 401 || response.status === 403) {
          setView({ kind: "unauthorized", status: response.status });
          return;
        }
        if (!response.ok) {
          setNotice({
            tone: "error",
            message: errorForStatus(response.status),
          });
          return;
        }
        setNotice({ tone: "success", message: "Credential revoked." });
      }
      setConfirmation(null);
      await load();
    } catch {
      setNotice({
        tone: "error",
        message: "The request could not be completed. Nothing was assumed.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function updateStatus(credential: Credential, status: string) {
    setBusy(`status:${credential.id}`);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/ai/providers/${credential.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: errorForStatus(response.status) });
        return;
      }
      setNotice({ tone: "success", message: `Credential set to ${status}.` });
      await load();
    } catch {
      setNotice({
        tone: "error",
        message: "The status change could not be completed.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function testCredential(credential: Credential) {
    setBusy(`test:${credential.id}`);
    try {
      const response = await fetch(
        `/api/admin/ai/providers/${credential.id}/test`,
        { method: "POST" },
      );
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setTestResults((current) => ({
          ...current,
          [credential.id]: {
            status: "unavailable",
            message:
              "The provider test endpoint is not available in this deployment yet.",
          },
        }));
        return;
      }
      if (!response.ok) {
        setTestResults((current) => ({
          ...current,
          [credential.id]: {
            status: "unavailable",
            message: errorForStatus(response.status),
          },
        }));
        return;
      }
      const parsed = testResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setTestResults((current) => ({
          ...current,
          [credential.id]: {
            status: "unavailable",
            message: "The test endpoint returned an unexpected response.",
          },
        }));
        return;
      }
      setTestResults((current) => ({
        ...current,
        [credential.id]: parsed.data.data,
      }));
    } catch {
      setTestResults((current) => ({
        ...current,
        [credential.id]: {
          status: "unavailable",
          message: "The provider test request failed.",
        },
      }));
    } finally {
      setBusy(null);
    }
  }

  async function saveRouting() {
    setBusy("routing");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/ai/routing", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignments: routingDraft }),
      });
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: errorForStatus(response.status) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Routing saved. Configured limits still apply.",
      });
      await load();
    } catch {
      setNotice({ tone: "error", message: "Routing could not be saved." });
    } finally {
      setBusy(null);
    }
  }

  if (view.kind === "loading") {
    return (
      <div className="grid gap-3" role="status" aria-live="polite">
        <span className="sr-only">Loading AI provider configuration…</span>
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-2xl border border-base-300 bg-base-200 motion-reduce:animate-none"
            aria-hidden="true"
          />
        ))}
      </div>
    );
  }

  if (view.kind === "unauthorized") {
    return (
      <div className="grid gap-2 rounded-2xl border border-warning bg-warning/10 p-4">
        <strong>
          {view.status === 401 ? "Sign in required" : "Not authorized"}
        </strong>
        <p className="m-0 text-sm">
          {view.status === 401
            ? "Your session is missing or expired, so no provider data was returned."
            : "Your account is signed in but does not have permission to manage AI providers."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Fai-providers">
          Go to sign in
        </Link>
      </div>
    );
  }

  if (view.kind === "unavailable" || view.kind === "error") {
    return (
      <div className="grid gap-2 rounded-2xl border border-base-300 bg-base-100 p-4">
        <strong>
          {view.kind === "unavailable"
            ? "AI provider administration is unavailable"
            : "AI provider data could not be loaded"}
        </strong>
        <p className="m-0 text-sm">{view.message}</p>
        <button
          className="btn btn-outline btn-sm justify-self-start"
          type="button"
          onClick={() => {
            setView({ kind: "loading" });
            void load();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const { snapshot } = view;
  const providerName = (key: string) =>
    snapshot.catalog.find((entry) => entry.key === key)?.displayName ?? key;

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
          aria-label="Confirm provider action"
        >
          <strong>
            {confirmation.kind === "add"
              ? "Add this credential?"
              : "Revoke this credential?"}
          </strong>
          <p className="m-0 text-sm">
            {confirmation.kind === "add"
              ? `A credential for ${providerName(
                  confirmation.providerKey,
                )} labeled “${confirmation.label}” will be stored. The API key cannot be retrieved later.`
              : `“${confirmation.credential.label}” will be revoked. This is destructive and the stored credential cannot be restored.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-reader"
              type="button"
              onClick={() => void submitConfirmation()}
              disabled={busy !== null}
            >
              {busy ? "Working…" : "Confirm"}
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
        aria-labelledby="ai-credentials-heading"
      >
        <div className="grid gap-1">
          <h2 id="ai-credentials-heading" className="m-0 text-lg">
            Provider credentials
          </h2>
          <p className="m-0 text-sm opacity-70">
            Masked hints only. Credentials are write-only: the API never returns
            the secret, and this page never displays it.
          </p>
        </div>
        {snapshot.credentials.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No AI provider credentials are configured. Add one below; nothing is
            invented to fill this list.
          </p>
        ) : (
          <ul className="grid list-none gap-3 p-0 md:grid-cols-2">
            {snapshot.credentials.map((credential) => {
              const test = testResults[credential.id];
              const working =
                busy === `status:${credential.id}` ||
                busy === `test:${credential.id}`;
              return (
                <li
                  key={credential.id}
                  className="grid content-start gap-2 rounded-xl border border-base-300 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{credential.label}</strong>
                    <span className="signal-chip">
                      {providerName(credential.providerKey)}
                    </span>
                    <span
                      className={`signal-chip ${
                        credential.status === "revoked"
                          ? "bg-error/20 font-bold"
                          : credential.status === "disabled"
                            ? "signal-chip-warning"
                            : ""
                      }`}
                    >
                      {credential.status}
                    </span>
                    <span className="signal-chip">
                      {credential.adapterImplemented
                        ? "Adapter implemented"
                        : "Unsupported provider"}
                    </span>
                  </div>
                  <p className="m-0 font-mono text-sm">
                    {credential.maskedHint}
                  </p>
                  <p className="m-0 text-xs opacity-70">
                    Rotated{" "}
                    {credential.rotatedAt
                      ? formatManilaDate(credential.rotatedAt)
                      : "not recorded"}{" "}
                    · ID {credential.id.slice(0, 8)}…
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {credential.status !== "active" ? (
                      <button
                        className="btn btn-outline btn-sm"
                        type="button"
                        disabled={working || busy !== null}
                        onClick={() => void updateStatus(credential, "active")}
                      >
                        Enable
                      </button>
                    ) : (
                      <button
                        className="btn btn-outline btn-sm"
                        type="button"
                        disabled={working || busy !== null}
                        onClick={() =>
                          void updateStatus(credential, "disabled")
                        }
                      >
                        Disable
                      </button>
                    )}
                    {credential.status !== "revoked" ? (
                      <button
                        className="btn btn-error btn-sm"
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          setConfirmation({ kind: "revoke", credential })
                        }
                      >
                        Revoke
                      </button>
                    ) : null}
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      disabled={working || busy !== null}
                      onClick={() => void testCredential(credential)}
                    >
                      Test
                    </button>
                  </div>
                  {test ? (
                    <p
                      className="m-0 text-xs"
                      role={test.status === "ok" ? "status" : "alert"}
                    >
                      Test: {test.status} · {test.message}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="ai-add-heading"
      >
        <div className="grid gap-1">
          <h2 id="ai-add-heading" className="m-0 text-lg">
            Add or replace a credential
          </h2>
          <p className="m-0 text-sm opacity-70">
            The API key is sent once and never shown again. Adding a credential
            for the same provider creates a new stored entry; it does not reveal
            the old key.
          </p>
        </div>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (!providerKey || !label.trim() || !apiKey) {
              setNotice({
                tone: "error",
                message: "Choose a provider and enter a label and API key.",
              });
              return;
            }
            setConfirmation({
              kind: "add",
              providerKey,
              label: label.trim(),
              apiKey,
            });
          }}
        >
          <label className="grid gap-1 text-sm">
            Provider
            <select
              className="select select-bordered"
              value={providerKey}
              onChange={(event) => setProviderKey(event.target.value)}
            >
              {snapshot.catalog.map((provider) => (
                <option key={provider.key} value={provider.key}>
                  {provider.displayName}
                  {provider.adapterImplemented ? "" : " (unsupported provider)"}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Label
            <input
              className="input input-bordered"
              value={label}
              maxLength={200}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Production key, rotation 2…"
            />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            API key (write-only)
            <input
              className="input input-bordered"
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="Paste the key; it will not be displayed again"
            />
          </label>
          <button
            className="btn-reader justify-self-start"
            type="submit"
            disabled={busy !== null}
          >
            Review and add
          </button>
        </form>
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="ai-routing-heading"
      >
        <div className="grid gap-1">
          <h2 id="ai-routing-heading" className="m-0 text-lg">
            Task routing
          </h2>
          <p className="m-0 text-sm opacity-70">
            Provider choices are limited to adapters implemented in this
            deployment. Model choices come only from models already recorded in
            routing assignments; no model catalog is invented.
          </p>
        </div>
        {unsupportedProviders.length > 0 ? (
          <p className="m-0 text-xs">
            Unsupported providers (excluded from routing):{" "}
            {unsupportedProviders
              .map((provider) => `${provider.displayName} [${provider.key}]`)
              .join(", ")}
          </p>
        ) : null}
        {snapshot.tasks.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            The routing API returned no tasks.
          </p>
        ) : (
          <div className="grid gap-3">
            {snapshot.tasks.map((task) => {
              const assignment = routingDraft[task.key] ?? {
                providerKey: "",
                model: "",
              };
              const models = [
                ...(modelOptions.get(assignment.providerKey) ?? []),
              ];
              return (
                <div
                  key={task.key}
                  className="grid gap-2 rounded-xl border border-base-300 p-3 sm:grid-cols-[minmax(0,1fr)_12rem_12rem] sm:items-end"
                >
                  <div className="grid gap-1">
                    <strong>{task.label}</strong>
                    <span className="text-xs opacity-70">{task.key}</span>
                    <span className="flex flex-wrap gap-1">
                      {task.requiredCapabilities.map((capability) => (
                        <span className="signal-chip" key={capability}>
                          {capability}
                        </span>
                      ))}
                    </span>
                  </div>
                  <label className="grid gap-1 text-xs">
                    Provider
                    <select
                      className="select select-bordered select-sm"
                      value={assignment.providerKey}
                      onChange={(event) => {
                        const nextProvider = event.target.value;
                        const firstModel =
                          [...(modelOptions.get(nextProvider) ?? [])][0] ?? "";
                        setRoutingDraft((current) => ({
                          ...current,
                          [task.key]: {
                            providerKey: nextProvider,
                            model: firstModel,
                          },
                        }));
                      }}
                    >
                      <option value="">Unassigned</option>
                      {implementedProviders.map((provider) => (
                        <option key={provider.key} value={provider.key}>
                          {provider.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs">
                    Model
                    <select
                      className="select select-bordered select-sm"
                      value={assignment.model}
                      disabled={!assignment.providerKey || models.length === 0}
                      onChange={(event) =>
                        setRoutingDraft((current) => ({
                          ...current,
                          [task.key]: {
                            providerKey: assignment.providerKey,
                            model: event.target.value,
                          },
                        }))
                      }
                    >
                      {models.length === 0 ? (
                        <option value="">No model catalog supplied</option>
                      ) : (
                        models.map((model) => (
                          <option key={model} value={model}>
                            {model}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-reader"
            type="button"
            onClick={() => void saveRouting()}
            disabled={busy !== null || !routingDirty}
          >
            {busy === "routing" ? "Saving…" : "Save routing"}
          </button>
          <span className="text-xs opacity-70">
            {routingDirty
              ? "Unsaved routing changes."
              : "Routing matches the stored assignment."}
          </span>
        </div>
      </section>

      <p className="m-0 text-xs opacity-70">
        Credentials are never returned by the API. Provider tests are
        best-effort and an unavailable test endpoint is reported honestly. See{" "}
        <Link className="quiet-link" href="/admin">
          Control Center overview
        </Link>{" "}
        for current system state.
      </p>
    </div>
  );
}
