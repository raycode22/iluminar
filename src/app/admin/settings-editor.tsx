"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { z } from "zod";

const definitionSchema = z.looseObject({
  namespace: z.string(),
  key: z.string(),
  description: z.string(),
  source: z.string(),
  valid: z.boolean(),
  error: z.string().nullable().optional(),
});

const settingsResponseSchema = z.object({
  data: z.object({
    values: z.record(z.string(), z.unknown()),
    definitions: z.array(definitionSchema),
  }),
});

type Definition = z.infer<typeof definitionSchema>;

type SettingsState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      values: Record<string, unknown>;
      definitions: Definition[];
    };

type DraftValue = string | boolean;

type Confirmation = {
  values: Record<string, unknown>;
  rationale: string;
  changes: Array<{ key: string; from: string; to: string }>;
};

function resolvedValue(
  values: Record<string, unknown>,
  definition: Definition,
): unknown {
  const direct = values[definition.key];
  if (direct !== undefined) return direct;
  return values[`${definition.namespace}.${definition.key}`];
}

function draftFromValue(value: unknown): DraftValue {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return JSON.stringify(value, null, 2);
}

function summary(value: unknown): string {
  if (value === null || value === undefined) return "Not set";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export function SettingsEditor({
  apiPath,
  title,
  description,
}: {
  apiPath: string;
  title: string;
  description: string;
}) {
  const [state, setState] = useState<SettingsState>({ kind: "loading" });
  const [draft, setDraft] = useState<Record<string, DraftValue>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [rationale, setRationale] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const response = await fetch(apiPath, { signal, cache: "no-store" });
        if (response.status === 401 || response.status === 403) {
          setState({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404) {
          setState({
            kind: "unavailable",
            message:
              "The settings API is not available in this deployment yet. No values are displayed or changed.",
          });
          return;
        }
        if (!response.ok) {
          setState({
            kind: "error",
            message: `The settings API returned ${response.status}. Nothing is estimated.`,
          });
          return;
        }
        const parsed = settingsResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setState({
            kind: "error",
            message:
              "The settings API returned an unexpected shape. Nothing is displayed as if it succeeded.",
          });
          return;
        }
        setState({
          kind: "ready",
          values: parsed.data.data.values,
          definitions: parsed.data.data.definitions,
        });
        setDraft(
          Object.fromEntries(
            parsed.data.data.definitions.map((definition) => [
              definition.key,
              draftFromValue(
                resolvedValue(parsed.data.data.values, definition),
              ),
            ]),
          ),
        );
        setFieldErrors({});
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setState({
          kind: "error",
          message: "Settings could not be loaded. Try again.",
        });
      }
    },
    [apiPath],
  );

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const ready = state.kind === "ready" ? state : null;
  const groups = useMemo(() => {
    if (!ready) return [];
    const map = new Map<string, Definition[]>();
    for (const definition of ready.definitions) {
      map.set(definition.namespace, [
        ...(map.get(definition.namespace) ?? []),
        definition,
      ]);
    }
    return [...map.entries()];
  }, [ready]);
  const overrideCount =
    ready?.definitions.filter((definition) => definition.source === "database")
      .length ?? 0;
  const defaultCount =
    ready?.definitions.filter((definition) => definition.source === "default")
      .length ?? 0;
  const invalidCount =
    ready?.definitions.filter((definition) => !definition.valid).length ?? 0;

  function reviewSave() {
    if (!ready) return;
    const nextValues: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    const changes: Confirmation["changes"] = [];
    for (const definition of ready.definitions) {
      const current = resolvedValue(ready.values, definition);
      const value = draft[definition.key];
      let parsed: unknown = value;
      if (typeof current === "boolean") {
        parsed = Boolean(value);
      } else if (typeof current === "number") {
        const asNumber = Number(value);
        if (value === "" || Number.isNaN(asNumber)) {
          errors[definition.key] = "Enter a valid number.";
          continue;
        }
        parsed = asNumber;
      } else if (current !== null && typeof current === "object") {
        try {
          parsed = JSON.parse(String(value));
        } catch {
          errors[definition.key] = "Enter valid JSON.";
          continue;
        }
      } else {
        parsed = String(value);
      }
      nextValues[definition.key] = parsed;
      const before = JSON.stringify(current);
      const after = JSON.stringify(parsed);
      if (before !== after) {
        changes.push({
          key: `${definition.namespace}.${definition.key}`,
          from: summary(current),
          to: summary(parsed),
        });
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setNotice({
        tone: "error",
        message: "Fix the highlighted fields before saving.",
      });
      return;
    }
    if (rationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A rationale of at least 10 characters is required.",
      });
      return;
    }
    setConfirmation({
      values: nextValues,
      rationale: rationale.trim(),
      changes,
    });
  }

  async function submitSave() {
    if (!confirmation) return;
    setBusy("save");
    setNotice(null);
    try {
      const response = await fetch(apiPath, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          values: confirmation.values,
          rationale: confirmation.rationale,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setState({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body
            ? (() => {
                const error = body.error;
                return error &&
                  typeof error === "object" &&
                  "message" in error &&
                  typeof error.message === "string"
                  ? error.message
                  : `The settings API returned ${response.status}.`;
              })()
            : `The settings API returned ${response.status}.`;
        setNotice({ tone: "error", message });
        return;
      }
      setNotice({ tone: "success", message: "Settings saved." });
      setRationale("");
      setConfirmation(null);
      await load();
    } catch {
      setNotice({ tone: "error", message: "Settings could not be saved." });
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
          aria-label="Confirm settings save"
        >
          <strong>Save these settings?</strong>
          <p className="m-0 text-sm">
            {confirmation.changes.length === 0
              ? "No values changed, but the save will still be recorded with your rationale."
              : `${confirmation.changes.length} value${
                  confirmation.changes.length === 1 ? "" : "s"
                } will change:`}
          </p>
          {confirmation.changes.length > 0 ? (
            <ul className="m-0 grid list-none gap-1 p-0 text-xs">
              {confirmation.changes.map((change) => (
                <li key={change.key}>
                  <strong>{change.key}</strong>: {change.from} → {change.to}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="m-0 text-xs opacity-70">
            Rationale: {confirmation.rationale}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-reader"
              type="button"
              onClick={() => void submitSave()}
              disabled={busy !== null}
            >
              {busy === "save" ? "Saving…" : "Confirm save"}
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
        aria-labelledby="settings-heading"
      >
        <div className="grid gap-1">
          <h2 id="settings-heading" className="m-0 text-lg">
            {title}
          </h2>
          <p className="m-0 text-sm opacity-70">{description}</p>
        </div>

        {state.kind === "loading" ? (
          <div className="grid gap-2" role="status">
            <span className="sr-only">Loading settings…</span>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : state.kind === "unauthorized" ? (
          <div className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-3">
            <strong>
              {state.status === 401 ? "Sign in required" : "Not authorized"}
            </strong>
            <p className="m-0 text-sm">
              {state.status === 401
                ? "Your session is missing or expired, so no settings were returned."
                : "Your account cannot manage these settings."}
            </p>
            <Link className="quiet-link" href="/login?next=%2Fadmin">
              Go to sign in
            </Link>
          </div>
        ) : state.kind === "unavailable" || state.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {state.kind === "unavailable"
                ? "Settings are unavailable"
                : "Settings could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{state.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setState({ kind: "loading" });
                void load();
              }}
            >
              Retry
            </button>
          </div>
        ) : ready && ready.definitions.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            The settings API returned no definitions.
          </p>
        ) : ready ? (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="signal-chip">{defaultCount} using defaults</span>
              <span className="signal-chip">
                {overrideCount} database override
                {overrideCount === 1 ? "" : "s"}
              </span>
              {invalidCount > 0 ? (
                <span className="signal-chip signal-chip-warning">
                  {invalidCount} invalid stored value
                  {invalidCount === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>

            {groups.map(([namespace, definitions]) => (
              <fieldset
                key={namespace}
                className="grid gap-3 rounded-xl border border-base-300 p-3"
              >
                <legend className="px-1 text-sm font-bold">{namespace}</legend>
                {definitions.map((definition) => {
                  const value = draft[definition.key] ?? "";
                  const error = fieldErrors[definition.key] ?? definition.error;
                  const current = resolvedValue(ready.values, definition);
                  return (
                    <div className="grid gap-1" key={definition.key}>
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          className="text-sm font-semibold"
                          htmlFor={`setting-${definition.namespace}-${definition.key}`}
                        >
                          {definition.key}
                        </label>
                        <span className="signal-chip">{definition.source}</span>
                      </div>
                      <p className="m-0 text-xs opacity-70">
                        {definition.description}
                      </p>
                      {typeof current === "boolean" ? (
                        <input
                          id={`setting-${definition.namespace}-${definition.key}`}
                          className="checkbox checkbox-sm"
                          type="checkbox"
                          checked={Boolean(value)}
                          onChange={(event) =>
                            setDraft((currentDraft) => ({
                              ...currentDraft,
                              [definition.key]: event.target.checked,
                            }))
                          }
                        />
                      ) : current !== null && typeof current === "object" ? (
                        <textarea
                          id={`setting-${definition.namespace}-${definition.key}`}
                          className="textarea textarea-bordered font-mono text-xs"
                          rows={4}
                          value={String(value)}
                          onChange={(event) =>
                            setDraft((currentDraft) => ({
                              ...currentDraft,
                              [definition.key]: event.target.value,
                            }))
                          }
                        />
                      ) : (
                        <input
                          id={`setting-${definition.namespace}-${definition.key}`}
                          className="input input-bordered input-sm"
                          type={typeof current === "number" ? "number" : "text"}
                          value={String(value)}
                          onChange={(event) =>
                            setDraft((currentDraft) => ({
                              ...currentDraft,
                              [definition.key]: event.target.value,
                            }))
                          }
                        />
                      )}
                      {!definition.valid ? (
                        <p className="m-0 text-xs font-semibold" role="alert">
                          Using default because the stored value is invalid.
                          {error ? ` ${error}` : ""}
                        </p>
                      ) : error ? (
                        <p className="m-0 text-xs" role="alert">
                          {error}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </fieldset>
            ))}

            <label className="grid gap-1 text-sm">
              Rationale (10–3000 characters, required)
              <textarea
                className="textarea textarea-bordered"
                rows={2}
                maxLength={3000}
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                placeholder="Why is this change being made?"
              />
            </label>
            <button
              className="btn-reader justify-self-start"
              type="button"
              disabled={busy !== null}
              onClick={reviewSave}
            >
              Review and save
            </button>
          </>
        ) : null}
      </section>
    </div>
  );
}
