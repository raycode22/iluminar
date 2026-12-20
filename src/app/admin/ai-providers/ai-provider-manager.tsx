"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

/* ------------------------------------------------------------------------- */
/* API contract                                                              */
/* ------------------------------------------------------------------------- */

const credentialSchema = z
  .object({
    id: z.string(),
    providerKey: z.string(),
    label: z.string(),
    maskedHint: z.string(),
    status: z.string(),
    keyVersion: z.number().optional(),
    createdAt: z.string().nullable().optional(),
    rotatedAt: z.string().nullable().optional(),
    disabledAt: z.string().nullable().optional(),
  })
  .passthrough();

const providerSchema = z
  .object({
    providerKey: z.unknown().optional(),
    key: z.unknown().optional(),
    id: z.unknown().optional(),
    displayName: z.unknown().optional(),
    label: z.unknown().optional(),
    adapterImplemented: z.unknown().optional(),
    implemented: z.unknown().optional(),
    modelKind: z.unknown().optional(),
    kind: z.unknown().optional(),
    capabilities: z.unknown().optional(),
    models: z.unknown().optional(),
    modelCatalog: z.unknown().optional(),
    taskTypes: z.unknown().optional(),
    supportedTasks: z.unknown().optional(),
  })
  .passthrough();

const providersEnvelopeSchema = z
  .object({
    data: z.unknown(),
    providers: z.array(providerSchema).optional(),
    routing: z.unknown().optional(),
  })
  .passthrough();

const taskSchema = z
  .object({
    key: z.string(),
    label: z.unknown().optional(),
    name: z.unknown().optional(),
    description: z.unknown().optional(),
    requiredCapabilities: z.unknown().optional(),
  })
  .passthrough();

const routingEnvelopeSchema = z
  .object({
    data: z.unknown(),
    tasks: z.array(taskSchema).optional(),
  })
  .passthrough();

const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string().optional(),
        message: z.string(),
        details: z.unknown().optional(),
      })
      .passthrough(),
  })
  .passthrough();

const testResponseSchema = z.object({
  data: z.object({ status: z.string(), message: z.string() }),
});

type Credential = z.infer<typeof credentialSchema>;
type Assignment = { providerKey: string; model: string };
type ProviderRole = "decision" | "text" | "unimplemented" | "unknown";
type ProviderModel = { id: string; tasks: string[]; capabilities: string[] };
type Provider = {
  key: string;
  displayName: string;
  adapterImplemented: boolean;
  role: ProviderRole;
  capabilities: string[];
  taskTypes: string[];
  models: ProviderModel[];
  fromApi: boolean;
};
type Task = {
  key: string;
  label: string;
  description: string;
  requiredCapabilities: string[];
};
type Snapshot = {
  credentials: Credential[];
  catalog: Provider[];
  assignments: Record<string, Assignment>;
  tasks: Task[];
  defaultProvider: string;
  defaultModel: string;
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

/* ------------------------------------------------------------------------- */
/* Normalization helpers                                                     */
/* ------------------------------------------------------------------------- */

const KNOWN_PROVIDERS: Record<
  string,
  { displayName: string; role: ProviderRole }
> = {
  subq: { displayName: "SubQ Snap", role: "decision" },
  google_ai_studio: {
    displayName: "Google AI Studio (Gemma)",
    role: "text",
  },
  openai: { displayName: "OpenAI", role: "unimplemented" },
  anthropic: { displayName: "Anthropic", role: "unimplemented" },
};

const ROLE_COPY: Record<ProviderRole, { label: string; detail: string }> = {
  decision: {
    label: "Decision model",
    detail:
      "Returns structured judgments only. It does not generate free text.",
  },
  text: {
    label: "Text model",
    detail: "Generates free-text responses.",
  },
  unimplemented: {
    label: "Not implemented",
    detail: "No adapter is implemented, so it cannot be selected.",
  },
  unknown: {
    label: "Role not reported",
    detail: "The API did not describe this provider's model role.",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function firstBoolean(...values: unknown[]): boolean | undefined {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

function parsedArray<T>(schema: z.ZodType<T>, value: unknown): T[] {
  const parsed = z.array(schema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function humanize(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function resolveProviderRole(input: {
  key: string;
  adapterImplemented: boolean;
  kind?: string;
  capabilities: string[];
}): ProviderRole {
  if (!input.adapterImplemented) return "unimplemented";
  const signal = [input.kind ?? "", ...input.capabilities]
    .join(" ")
    .toLowerCase();
  if (/decision|structured|judg/.test(signal)) return "decision";
  if (/text|generat|complet/.test(signal)) return "text";
  const known = KNOWN_PROVIDERS[input.key]?.role;
  return known === "decision" || known === "text" ? known : "unknown";
}

function normalizeModels(value: unknown): ProviderModel[] {
  if (!Array.isArray(value)) return [];
  const models: ProviderModel[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) {
      models.push({ id: entry.trim(), tasks: [], capabilities: [] });
      continue;
    }
    if (!isRecord(entry)) continue;
    const id = firstString(entry.id, entry.model, entry.name, entry.key);
    if (!id) continue;
    models.push({
      id,
      tasks: [
        ...new Set([
          ...stringList(entry.tasks),
          ...stringList(entry.taskTypes),
          ...stringList(entry.supportedTasks),
        ]),
      ],
      capabilities: stringList(entry.capabilities),
    });
  }
  const seen = new Set<string>();
  return models.filter((model) => {
    if (seen.has(model.id)) return false;
    seen.add(model.id);
    return true;
  });
}

function modelsFromRoutingCatalog(
  value: unknown,
): Map<string, ProviderModel[]> {
  const catalog = new Map<string, ProviderModel[]>();
  const add = (providerKey: string, models: ProviderModel[]) => {
    if (!providerKey || models.length === 0) return;
    const current = catalog.get(providerKey) ?? [];
    catalog.set(providerKey, [...current, ...models]);
  };
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (!isRecord(entry)) continue;
      const providerKey = firstString(
        entry.providerKey,
        entry.provider,
        entry.key,
      );
      if (!providerKey) continue;
      add(
        providerKey,
        normalizeModels(
          entry.models ?? entry.modelCatalog ?? entry.availableModels,
        ),
      );
    }
  } else if (isRecord(value)) {
    for (const [providerKey, models] of Object.entries(value)) {
      add(providerKey, normalizeModels(models));
    }
  }
  return catalog;
}

function normalizeProvider(
  entry: z.infer<typeof providerSchema>,
): Provider | null {
  const record: Record<string, unknown> = entry;
  const key = firstString(record.providerKey, record.key, record.id);
  if (!key) return null;
  const known = KNOWN_PROVIDERS[key];
  const adapterImplemented =
    firstBoolean(record.adapterImplemented, record.implemented) ?? false;
  const capabilities = [
    ...stringList(record.capabilities),
    ...stringList(record.supportedCapabilities),
  ];
  const kind = firstString(record.modelKind, record.kind, record.modelType);
  return {
    key,
    displayName:
      firstString(record.displayName, record.label) ??
      known?.displayName ??
      humanize(key),
    adapterImplemented,
    role: resolveProviderRole({ key, adapterImplemented, kind, capabilities }),
    capabilities,
    taskTypes: [
      ...new Set([
        ...stringList(record.taskTypes),
        ...stringList(record.supportedTasks),
      ]),
    ],
    models: normalizeModels(
      record.models ?? record.modelCatalog ?? record.availableModels,
    ),
    fromApi: true,
  };
}

function buildProviderDirectory(catalog: Provider[]): Provider[] {
  const directory = new Map(
    catalog.map((provider) => [provider.key, provider]),
  );
  for (const [key, known] of Object.entries(KNOWN_PROVIDERS)) {
    if (directory.has(key)) continue;
    directory.set(key, {
      key,
      displayName: known.displayName,
      adapterImplemented: false,
      role: known.role,
      capabilities: [],
      taskTypes: [],
      models: [],
      fromApi: false,
    });
  }
  const rank: Record<ProviderRole, number> = {
    decision: 0,
    text: 1,
    unknown: 2,
    unimplemented: 3,
  };
  return [...directory.values()].sort(
    (left, right) =>
      rank[left.role] - rank[right.role] ||
      left.displayName.localeCompare(right.displayName),
  );
}

function normalizeTask(entry: z.infer<typeof taskSchema>): Task {
  const record: Record<string, unknown> = entry;
  return {
    key: entry.key,
    label: firstString(record.label, record.name) ?? humanize(entry.key),
    description: firstString(record.description) ?? "",
    requiredCapabilities: stringList(
      record.requiredCapabilities ?? record.capabilities,
    ),
  };
}

function normalizeRouting(value: unknown): {
  assignments: Record<string, Assignment>;
  defaultProvider: string;
  defaultModel: string;
} {
  const assignments: Record<string, Assignment> = {};
  if (!isRecord(value)) {
    return { assignments, defaultProvider: "", defaultModel: "" };
  }
  const taskRecord = isRecord(value.tasks)
    ? value.tasks
    : isRecord(value.assignments)
      ? value.assignments
      : {};
  for (const [taskKey, entry] of Object.entries(taskRecord)) {
    if (!isRecord(entry)) continue;
    const providerKey = firstString(
      entry.provider,
      entry.providerKey,
      entry.provider_key,
    );
    const model = firstString(entry.model, entry.modelId, entry.model_id);
    if (providerKey && model) assignments[taskKey] = { providerKey, model };
  }
  return {
    assignments,
    defaultProvider: firstString(value.defaultProvider) ?? "",
    defaultModel: firstString(value.defaultModel) ?? "",
  };
}

function providerSupportsTask(provider: Provider, task: Task): boolean {
  if (!provider.adapterImplemented) return false;
  if (provider.taskTypes.length > 0 && !provider.taskTypes.includes(task.key)) {
    return false;
  }
  if (
    task.requiredCapabilities.length > 0 &&
    provider.capabilities.length > 0
  ) {
    return task.requiredCapabilities.some((capability) =>
      provider.capabilities.includes(capability),
    );
  }
  return true;
}

function collectTaskModels(
  provider: Provider | undefined,
  taskKey: string,
  assignments: Assignment[],
): string[] {
  const models = new Set<string>();
  provider?.models.forEach((model) => {
    if (model.tasks.length === 0 || model.tasks.includes(taskKey)) {
      models.add(model.id);
    }
  });
  assignments.forEach((assignment) => {
    if (
      provider &&
      assignment.providerKey === provider.key &&
      assignment.model
    ) {
      models.add(assignment.model);
    }
  });
  return [...models];
}

function describeDetails(details: unknown): string {
  if (!Array.isArray(details)) return "";
  const parts = details
    .map((issue) => {
      if (!isRecord(issue)) return "";
      const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
      const message = firstString(issue.message) ?? "";
      return [path, message].filter(Boolean).join(": ");
    })
    .filter(Boolean);
  return parts.length > 0 ? ` (${parts.join("; ")})` : "";
}

async function readApiError(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const parsed = apiErrorSchema.safeParse(await response.json());
    if (!parsed.success) return fallback;
    const { code, message, details } = parsed.data.error;
    return `${code ? `${code}: ` : ""}${message}${describeDetails(details)}`;
  } catch {
    return fallback;
  }
}

function statusMessage(status: number): string {
  if (status === 404) {
    return "This administration endpoint is not available in this deployment.";
  }
  return `The request failed with status ${status}. Nothing was changed or estimated.`;
}

/* ------------------------------------------------------------------------- */
/* Component                                                                 */
/* ------------------------------------------------------------------------- */

export function AiProviderManager() {
  const [view, setView] = useState<ViewState>({ kind: "loading" });
  const [routingDraft, setRoutingDraft] = useState<Record<string, Assignment>>(
    {},
  );
  const [providerKey, setProviderKey] = useState("");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [changeReason, setChangeReason] = useState("");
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
        const failed = !providersResponse.ok
          ? providersResponse
          : routingResponse;
        const reason = await readApiError(failed, statusMessage(failed.status));
        setView(
          failed.status >= 500
            ? {
                kind: "unavailable",
                message: `The AI provider API is temporarily unavailable (${failed.status}). ${reason}`,
              }
            : {
                kind: "error",
                message: `The AI provider API refused the read (${failed.status}). ${reason}`,
              },
        );
        return;
      }

      const providersBody = providersEnvelopeSchema.safeParse(
        await providersResponse.json(),
      );
      const routingBody = routingEnvelopeSchema.safeParse(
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

      const providersPayload = providersBody.data.data;
      let credentials: Credential[] = [];
      let providerEntries: z.infer<typeof providerSchema>[] = [];
      let providersRouting: unknown;
      if (Array.isArray(providersPayload)) {
        credentials = parsedArray(credentialSchema, providersPayload);
        providerEntries = providersBody.data.providers ?? [];
        providersRouting = providersBody.data.routing;
      } else if (isRecord(providersPayload)) {
        credentials = parsedArray(
          credentialSchema,
          providersPayload.credentials,
        );
        providerEntries = parsedArray(
          providerSchema,
          providersPayload.providers,
        );
        providersRouting = providersPayload.routing;
      }

      const routingPayload = routingBody.data.data;
      let routingValue: unknown;
      let taskEntries: z.infer<typeof taskSchema>[] = [];
      let routingModels: unknown;
      if (
        isRecord(routingPayload) &&
        "assignments" in routingPayload &&
        !("routing" in routingPayload)
      ) {
        routingValue = routingPayload;
        taskEntries = routingBody.data.tasks ?? [];
      } else if (isRecord(routingPayload)) {
        routingValue = routingPayload.routing;
        taskEntries = parsedArray(
          taskSchema,
          routingPayload.taskCategories ?? routingPayload.tasks,
        );
        routingModels = routingPayload.modelCatalog ?? routingPayload.models;
      }

      const routingCatalog = modelsFromRoutingCatalog(routingModels);
      const catalog = providerEntries
        .map(normalizeProvider)
        .filter((provider): provider is Provider => provider !== null)
        .map((provider) => ({
          ...provider,
          models: [
            ...provider.models,
            ...(routingCatalog.get(provider.key) ?? []),
          ].filter(
            (model, index, list) =>
              list.findIndex((candidate) => candidate.id === model.id) ===
              index,
          ),
        }));
      const routing = normalizeRouting(routingValue ?? providersRouting);

      const snapshot: Snapshot = {
        credentials,
        catalog,
        assignments: routing.assignments,
        tasks: taskEntries.map(normalizeTask),
        defaultProvider: routing.defaultProvider,
        defaultModel: routing.defaultModel,
      };
      setView({ kind: "ready", snapshot });
      setRoutingDraft(snapshot.assignments);
      setProviderKey(
        (current) =>
          current ||
          snapshot.catalog.find((provider) => provider.adapterImplemented)
            ?.key ||
          snapshot.catalog[0]?.key ||
          "",
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setView({
        kind: "unavailable",
        message:
          "The AI provider API could not be reached. No state is estimated.",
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

  const ready = view.kind === "ready" ? view.snapshot : null;
  const directory = useMemo(
    () => buildProviderDirectory(ready?.catalog ?? []),
    [ready],
  );
  const credentialProvider = directory.find(
    (provider) => provider.key === providerKey,
  );

  const pendingTasks = useMemo(() => {
    if (view.kind !== "ready") return {};
    const pending: Record<string, { provider: string; model: string }> = {};
    for (const [taskKey, draft] of Object.entries(routingDraft)) {
      if (!draft.providerKey || !draft.model) continue;
      const stored = view.snapshot.assignments[taskKey];
      if (
        !stored ||
        stored.providerKey !== draft.providerKey ||
        stored.model !== draft.model
      ) {
        pending[taskKey] = {
          provider: draft.providerKey,
          model: draft.model,
        };
      }
    }
    return pending;
  }, [view, routingDraft]);

  const routingDirty = Object.keys(pendingTasks).length > 0;
  const hasClearedAssignment = useMemo(() => {
    if (view.kind !== "ready") return false;
    return Object.entries(view.snapshot.assignments).some(
      ([taskKey, stored]) => {
        const draft = routingDraft[taskKey];
        return Boolean(
          draft && (!draft.providerKey || !draft.model) && stored.providerKey,
        );
      },
    );
  }, [view, routingDraft]);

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
          const reason = await readApiError(
            response,
            statusMessage(response.status),
          );
          setNotice({
            tone: "error",
            message: `The credential was refused: ${reason}`,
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
          const reason = await readApiError(
            response,
            statusMessage(response.status),
          );
          setNotice({
            tone: "error",
            message: `The revoke request was refused: ${reason}`,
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
        const reason = await readApiError(
          response,
          statusMessage(response.status),
        );
        setNotice({
          tone: "error",
          message: `The status change was refused: ${reason}`,
        });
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
        const reason = await readApiError(
          response,
          statusMessage(response.status),
        );
        setTestResults((current) => ({
          ...current,
          [credential.id]: { status: "unavailable", message: reason },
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
    if (Object.keys(pendingTasks).length === 0) {
      setNotice({
        tone: "error",
        message:
          "No changed assignment is ready to save. Choose a provider and model first.",
      });
      return;
    }
    setBusy("routing");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/ai/routing", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tasks: pendingTasks,
          ...(changeReason.trim() ? { changeReason: changeReason.trim() } : {}),
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const reason = await readApiError(
          response,
          statusMessage(response.status),
        );
        setNotice({
          tone: "error",
          message: `Routing was refused by the server: ${reason}`,
        });
        return;
      }
      setNotice({
        tone: "success",
        message: "Routing saved. The API accepted the assignment.",
      });
      setChangeReason("");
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
    directory.find((entry) => entry.key === key)?.displayName ?? key;
  const providerRole = (key: string) =>
    directory.find((entry) => entry.key === key)?.role ?? "unknown";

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
        aria-labelledby="ai-catalogue-heading"
      >
        <div className="grid gap-1">
          <h2 id="ai-catalogue-heading" className="m-0 text-lg">
            Provider catalogue
          </h2>
          <p className="m-0 text-sm opacity-70">
            Model role and implementation status as reported by this API.
            Decision models return structured judgments only; text models
            generate free text. A provider marked “Not implemented” is never
            selectable.
          </p>
        </div>
        <ul className="grid list-none gap-3 p-0 md:grid-cols-2">
          {directory.map((provider) => {
            const role = ROLE_COPY[provider.role];
            const availability = provider.fromApi
              ? provider.adapterImplemented
                ? "Adapter implemented"
                : "Not implemented"
              : "Not reported by this API";
            return (
              <li
                key={provider.key}
                className="grid content-start gap-2 rounded-xl border border-base-300 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{provider.displayName}</strong>
                  <span className="signal-chip">{provider.key}</span>
                  <span
                    className={`signal-chip ${
                      provider.role === "unimplemented"
                        ? "signal-chip-warning"
                        : ""
                    }`}
                  >
                    {role.label}
                  </span>
                  <span className="signal-chip">{availability}</span>
                </div>
                <p className="m-0 text-sm">{role.detail}</p>
                {provider.models.length > 0 ? (
                  <p className="m-0 text-xs opacity-70">
                    Models reported:{" "}
                    {provider.models.map((model) => model.id).join(", ")}
                  </p>
                ) : null}
                {provider.taskTypes.length > 0 ? (
                  <p className="m-0 text-xs opacity-70">
                    Tasks reported: {provider.taskTypes.join(", ")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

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
              const role = ROLE_COPY[providerRole(credential.providerKey)];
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
                    <span className="signal-chip">{role.label}</span>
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
                    {credential.status === "active" ? (
                      <>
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
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          disabled={working || busy !== null}
                          onClick={() => void testCredential(credential)}
                        >
                          Test
                        </button>
                      </>
                    ) : null}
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
                  </div>
                  {credential.status === "disabled" ? (
                    <p className="m-0 text-xs opacity-70">
                      Disabled credentials cannot be re-enabled. Store a new
                      credential or revoke this one.
                    </p>
                  ) : null}
                  {credential.status === "revoked" ? (
                    <p className="m-0 text-xs opacity-70">
                      Revoked credentials cannot be reactivated.
                    </p>
                  ) : null}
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
            The API key is sent once and never shown again. Credentials are
            write-only. Adding a credential for the same provider creates a new
            stored entry; it does not reveal the old key.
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
          <div className="grid min-w-0 content-start gap-1 text-sm">
            <label className="grid gap-1">
              Provider
              <select
                className="select select-bordered w-full min-w-0"
                value={providerKey}
                aria-describedby={
                  credentialProvider ? "ai-provider-role-hint" : undefined
                }
                onChange={(event) => setProviderKey(event.target.value)}
              >
                {directory.map((provider) => (
                  <option
                    key={provider.key}
                    value={provider.key}
                    disabled={provider.role === "unimplemented"}
                  >
                    {provider.displayName} ({provider.key})
                    {provider.role === "unimplemented"
                      ? " · not implemented"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            {credentialProvider ? (
              <span id="ai-provider-role-hint" className="text-xs opacity-70">
                {ROLE_COPY[credentialProvider.role].label} ·{" "}
                {credentialProvider.fromApi
                  ? credentialProvider.adapterImplemented
                    ? "adapter implemented"
                    : "not implemented"
                  : "not reported by this API"}
              </span>
            ) : null}
          </div>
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
          {credentialProvider && !credentialProvider.fromApi ? (
            <p className="m-0 text-xs sm:col-span-2" role="note">
              This API does not report {credentialProvider.displayName} yet. A
              credential request may be refused, and the server reason will be
              shown here.
            </p>
          ) : null}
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
            Provider choices are limited to adapters the API reports as
            implemented. Model choices come from the model catalog reported by
            the API and from models already recorded in routing assignments; no
            model is invented here.
          </p>
          {snapshot.defaultProvider ? (
            <p className="m-0 text-xs opacity-70">
              Default fallback: {providerName(snapshot.defaultProvider)}
              {snapshot.defaultModel ? ` · ${snapshot.defaultModel}` : ""}
            </p>
          ) : null}
        </div>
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
              const assignedProvider = snapshot.catalog.find(
                (provider) => provider.key === assignment.providerKey,
              );
              const compatibleProviders = snapshot.catalog.filter((provider) =>
                providerSupportsTask(provider, task),
              );
              const providerOptions =
                assignedProvider &&
                !compatibleProviders.some(
                  (provider) => provider.key === assignedProvider.key,
                )
                  ? [...compatibleProviders, assignedProvider]
                  : compatibleProviders;
              const models = collectTaskModels(assignedProvider, task.key, [
                ...Object.values(routingDraft),
                ...Object.values(snapshot.assignments),
              ]);
              const modelOptions =
                assignment.model && !models.includes(assignment.model)
                  ? [...models, assignment.model]
                  : models;
              return (
                <div
                  key={task.key}
                  className="grid gap-2 rounded-xl border border-base-300 p-3 lg:grid-cols-[minmax(0,1fr)_12rem_12rem] lg:items-end"
                >
                  <div className="grid gap-1">
                    <strong>{task.label}</strong>
                    <span className="text-xs opacity-70">{task.key}</span>
                    {task.description ? (
                      <span className="text-xs opacity-70">
                        {task.description}
                      </span>
                    ) : null}
                    <span className="flex flex-wrap gap-1">
                      {task.requiredCapabilities.map((capability) => (
                        <span className="signal-chip" key={capability}>
                          {capability}
                        </span>
                      ))}
                    </span>
                  </div>
                  <label className="grid min-w-0 gap-1 text-xs">
                    Provider
                    <select
                      className="select select-bordered select-sm w-full min-w-0"
                      value={assignment.providerKey}
                      onChange={(event) => {
                        const nextProvider = event.target.value;
                        const provider = snapshot.catalog.find(
                          (entry) => entry.key === nextProvider,
                        );
                        const firstModel =
                          collectTaskModels(provider, task.key, [])[0] ?? "";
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
                      {providerOptions.map((provider) => (
                        <option key={provider.key} value={provider.key}>
                          {provider.displayName}
                          {provider.role === "decision"
                            ? " · decision"
                            : provider.role === "text"
                              ? " · text"
                              : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid min-w-0 gap-1 text-xs">
                    Model
                    <select
                      className="select select-bordered select-sm w-full min-w-0"
                      value={assignment.model}
                      disabled={
                        !assignment.providerKey || modelOptions.length === 0
                      }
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
                      {modelOptions.length === 0 ? (
                        <option value="">No model catalog supplied</option>
                      ) : (
                        modelOptions.map((model) => (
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
        <label className="grid max-w-md gap-1 text-sm">
          Change reason (optional)
          <input
            className="input input-bordered"
            value={changeReason}
            maxLength={500}
            onChange={(event) => setChangeReason(event.target.value)}
            placeholder="Why this routing changes"
          />
        </label>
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
        {hasClearedAssignment ? (
          <p className="m-0 text-xs" role="note">
            Clearing an assignment is not supported by this API. Choose another
            model, or leave the stored assignment unchanged.
          </p>
        ) : null}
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
