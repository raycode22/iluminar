"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const providerSchema = z.object({
  providerKey: z.string(),
  displayName: z.string(),
  enabled: z.boolean(),
  eligibility: z.string(),
  circuitState: z.string(),
  lastSuccessAt: z.string().nullable().optional(),
  remainingQuota: z.number().nullable().optional(),
  quotaLimit: z.number().nullable().optional(),
  resetAt: z.string().nullable().optional(),
  consecutiveFailures: z.number(),
  credential: z.object({
    available: z.boolean(),
    origin: z.string().nullable().optional(),
    maskedHint: z.string().nullable().optional(),
  }),
  productionEligible: z.boolean(),
  notes: z.string().nullable().optional(),
});

const credentialSchema = z.object({
  id: z.string(),
  providerKey: z.string(),
  label: z.string(),
  maskedHint: z.string(),
  status: z.string(),
  createdAt: z.string().nullable().optional(),
  rotatedAt: z.string().nullable().optional(),
});

const providersResponseSchema = z.object({
  data: z.object({
    providers: z.array(providerSchema),
    credentials: z.array(credentialSchema),
  }),
});

const checkResponseSchema = z.object({
  data: z.object({ status: z.string(), message: z.string() }),
});

type NewsProvider = z.infer<typeof providerSchema>;
type NewsCredential = z.infer<typeof credentialSchema>;

type Snapshot = {
  providers: NewsProvider[];
  credentials: NewsCredential[];
};

type ViewState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; snapshot: Snapshot };

type Confirmation =
  | { kind: "add"; providerKey: string; label: string; apiKey: string }
  | { kind: "revoke"; credential: NewsCredential };

type Notice = { tone: "success" | "error"; message: string };

const eligibilityOptions = [
  { value: "development_only", label: "Development only" },
  { value: "production_eligible", label: "Production eligible" },
] as const;

function eligibilityLabel(value: string) {
  return (
    eligibilityOptions.find((option) => option.value === value)?.label ?? value
  );
}

function quotaText(provider: NewsProvider) {
  if (
    provider.remainingQuota === null ||
    provider.remainingQuota === undefined ||
    provider.quotaLimit === null ||
    provider.quotaLimit === undefined
  ) {
    return "Quota not reported";
  }
  return `${provider.remainingQuota} of ${provider.quotaLimit} requests remaining`;
}

function errorForStatus(status: number) {
  if (status === 401 || status === 403) return "authorization";
  if (status === 404)
    return "The news provider administration API is not available in this deployment yet.";
  return `The request failed with status ${status}. Nothing was changed or estimated.`;
}

export function NewsProviderManager() {
  const [view, setView] = useState<ViewState>({ kind: "loading" });
  const [providerKey, setProviderKey] = useState("");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [checkResults, setCheckResults] = useState<
    Record<string, { status: string; message: string }>
  >({});
  const [eligibilityDraft, setEligibilityDraft] = useState<
    Record<string, string>
  >({});

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/news/providers", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setView({
          kind: "unavailable",
          message:
            "The news provider administration API is not available in this deployment yet. No provider, quota, or credential state is displayed or changed.",
        });
        return;
      }
      if (!response.ok) {
        setView({
          kind: "error",
          message: `The news provider API returned ${response.status}. Nothing is estimated.`,
        });
        return;
      }
      const parsed = providersResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setView({
          kind: "error",
          message:
            "The news provider API returned an unexpected shape. Nothing is displayed as if it succeeded.",
        });
        return;
      }
      setView({ kind: "ready", snapshot: parsed.data.data });
      setEligibilityDraft(
        Object.fromEntries(
          parsed.data.data.providers.map((provider) => [
            provider.providerKey,
            provider.eligibility,
          ]),
        ),
      );
      setProviderKey(
        (current) =>
          current || parsed.data.data.providers[0]?.providerKey || "",
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setView({
        kind: "error",
        message: "The news provider data could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function submitConfirmation() {
    if (!confirmation) return;
    setBusy(confirmation.kind);
    setNotice(null);
    try {
      if (confirmation.kind === "add") {
        const response = await fetch("/api/admin/news/providers", {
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
          `/api/admin/news/providers/${encodeURIComponent(
            confirmation.credential.providerKey,
          )}/credentials/${confirmation.credential.id}`,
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

  async function updateCredentialStatus(
    credential: NewsCredential,
    status: string,
  ) {
    setBusy(`status:${credential.id}`);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/news/providers/${credential.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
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

  async function saveSettings(
    provider: NewsProvider,
    patch: { enabled?: boolean; eligibility?: string },
  ) {
    setBusy(`settings:${provider.providerKey}`);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/news/providers/${encodeURIComponent(
          provider.providerKey,
        )}/settings`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            enabled: patch.enabled ?? provider.enabled,
            eligibility:
              patch.eligibility ??
              eligibilityDraft[provider.providerKey] ??
              provider.eligibility,
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: errorForStatus(response.status) });
        return;
      }
      setNotice({ tone: "success", message: "Provider settings saved." });
      await load();
    } catch {
      setNotice({
        tone: "error",
        message: "Provider settings could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function checkCredential(provider: NewsProvider) {
    setBusy(`check:${provider.providerKey}`);
    try {
      const response = await fetch(
        `/api/admin/news/providers/${encodeURIComponent(
          provider.providerKey,
        )}/check`,
        { method: "POST" },
      );
      if (response.status === 401 || response.status === 403) {
        setView({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setCheckResults((current) => ({
          ...current,
          [provider.providerKey]: {
            status: "unavailable",
            message:
              "The credential check endpoint is not available in this deployment yet.",
          },
        }));
        return;
      }
      if (!response.ok) {
        setCheckResults((current) => ({
          ...current,
          [provider.providerKey]: {
            status: "unavailable",
            message: errorForStatus(response.status),
          },
        }));
        return;
      }
      const parsed = checkResponseSchema.safeParse(await response.json());
      setCheckResults((current) => ({
        ...current,
        [provider.providerKey]: parsed.success
          ? parsed.data.data
          : {
              status: "unavailable",
              message: "The check endpoint returned an unexpected response.",
            },
      }));
    } catch {
      setCheckResults((current) => ({
        ...current,
        [provider.providerKey]: {
          status: "unavailable",
          message: "The credential check request failed.",
        },
      }));
    } finally {
      setBusy(null);
    }
  }

  if (view.kind === "loading") {
    return (
      <div className="grid gap-3" role="status" aria-live="polite">
        <span className="sr-only">Loading news provider configuration…</span>
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-2xl border border-base-300 bg-base-200 motion-reduce:animate-none"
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
            : "Your account is signed in but does not have permission to manage news providers."}
        </p>
        <Link
          className="quiet-link"
          href="/login?next=%2Fadmin%2Fnews-providers"
        >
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
            ? "News provider administration is unavailable"
            : "News provider data could not be loaded"}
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
    snapshot.providers.find((provider) => provider.providerKey === key)
      ?.displayName ?? key;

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
          aria-label="Confirm news provider action"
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
        aria-labelledby="news-providers-heading"
      >
        <div className="grid gap-1">
          <h2 id="news-providers-heading" className="m-0 text-lg">
            News API providers
          </h2>
          <p className="m-0 text-sm opacity-70">
            Provider configuration, quota state, and credential presence.
            Credential values are never returned or displayed.
          </p>
        </div>
        {snapshot.providers.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No news API providers are configured. Nothing is invented to fill
            this list.
          </p>
        ) : (
          <ul className="grid list-none gap-3 p-0 xl:grid-cols-2">
            {snapshot.providers.map((provider) => {
              const check = checkResults[provider.providerKey];
              const draftEligibility =
                eligibilityDraft[provider.providerKey] ?? provider.eligibility;
              const settingsBusy =
                busy === `settings:${provider.providerKey}` ||
                busy === `check:${provider.providerKey}`;
              return (
                <li
                  key={provider.providerKey}
                  className="grid content-start gap-2 rounded-xl border border-base-300 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{provider.displayName}</strong>
                    <span className="signal-chip">{provider.providerKey}</span>
                    <span
                      className={`signal-chip ${
                        provider.enabled ? "" : "signal-chip-warning"
                      }`}
                    >
                      {provider.enabled ? "Enabled" : "Disabled"}
                    </span>
                    <span className="signal-chip">
                      {eligibilityLabel(provider.eligibility)}
                    </span>
                    <span className="signal-chip">
                      Circuit: {provider.circuitState}
                    </span>
                    <span
                      className={`signal-chip ${
                        provider.productionEligible ? "" : "signal-chip-warning"
                      }`}
                    >
                      {provider.productionEligible
                        ? "Adapter production eligible"
                        : "Adapter not production eligible"}
                    </span>
                  </div>

                  <div className="grid gap-1">
                    <div
                      className="publisher-bar"
                      role="img"
                      aria-label={`${provider.displayName}: ${quotaText(
                        provider,
                      )}`}
                    >
                      <i
                        style={{
                          width: `${
                            provider.remainingQuota !== null &&
                            provider.remainingQuota !== undefined &&
                            provider.quotaLimit
                              ? Math.min(
                                  100,
                                  Math.max(
                                    (provider.remainingQuota /
                                      provider.quotaLimit) *
                                      100,
                                    2,
                                  ),
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <p className="m-0 text-xs opacity-70">
                      {quotaText(provider)} · resets{" "}
                      {provider.resetAt
                        ? formatManilaDate(provider.resetAt)
                        : "not reported"}
                    </p>
                  </div>

                  <dl className="m-0 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="opacity-70">Last success</dt>
                      <dd className="m-0">
                        {provider.lastSuccessAt
                          ? formatManilaDate(provider.lastSuccessAt)
                          : "Not recorded"}
                      </dd>
                    </div>
                    <div>
                      <dt className="opacity-70">Consecutive failures</dt>
                      <dd className="m-0">{provider.consecutiveFailures}</dd>
                    </div>
                    <div>
                      <dt className="opacity-70">Credential origin</dt>
                      <dd className="m-0">
                        {provider.credential.origin ?? "Not reported"}
                      </dd>
                    </div>
                    <div>
                      <dt className="opacity-70">Masked hint</dt>
                      <dd className="m-0 font-mono">
                        {provider.credential.available
                          ? (provider.credential.maskedHint ?? "Not provided")
                          : "No credential available"}
                      </dd>
                    </div>
                  </dl>

                  {provider.notes ? (
                    <p className="m-0 text-xs opacity-70">{provider.notes}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      className="btn btn-outline btn-sm"
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void saveSettings(provider, {
                          enabled: !provider.enabled,
                        })
                      }
                    >
                      {provider.enabled ? "Disable" : "Enable"}
                    </button>
                    <label className="flex items-center gap-2 text-xs">
                      Eligibility
                      <select
                        className="select select-bordered select-sm"
                        value={draftEligibility}
                        onChange={(event) =>
                          setEligibilityDraft((current) => ({
                            ...current,
                            [provider.providerKey]: event.target.value,
                          }))
                        }
                      >
                        {eligibilityOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="btn btn-outline btn-sm"
                      type="button"
                      disabled={
                        busy !== null ||
                        draftEligibility === provider.eligibility
                      }
                      onClick={() =>
                        void saveSettings(provider, {
                          eligibility: draftEligibility,
                        })
                      }
                    >
                      Save eligibility
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      disabled={settingsBusy || busy !== null}
                      onClick={() => void checkCredential(provider)}
                    >
                      Check credential presence
                    </button>
                  </div>

                  {draftEligibility === "production_eligible" &&
                  provider.eligibility !== "production_eligible" ? (
                    <p className="m-0 text-xs font-semibold">
                      Warning: production eligibility asserts that the
                      provider&apos;s plan and terms permit production
                      collection. Confirm quota, contract, and terms first.
                      {provider.productionEligible
                        ? ""
                        : " The adapter reports this provider is not production eligible."}
                    </p>
                  ) : null}
                  <p className="m-0 text-xs opacity-70">
                    The credential check inspects stored credential presence
                    only. No live request is made to the provider.
                  </p>
                  {check ? (
                    <p
                      className="m-0 text-xs"
                      role={check.status === "available" ? "status" : "alert"}
                    >
                      Check: {check.status} · {check.message}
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
        aria-labelledby="news-credentials-heading"
      >
        <div className="grid gap-1">
          <h2 id="news-credentials-heading" className="m-0 text-lg">
            Stored credentials
          </h2>
          <p className="m-0 text-sm opacity-70">
            Masked hints only. The API never returns the secret, and this page
            never displays it.
          </p>
        </div>
        {snapshot.credentials.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No news provider credentials are stored. Add one below.
          </p>
        ) : (
          <ul className="grid list-none gap-3 p-0 md:grid-cols-2">
            {snapshot.credentials.map((credential) => (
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
                </div>
                <p className="m-0 font-mono text-sm">{credential.maskedHint}</p>
                <p className="m-0 text-xs opacity-70">
                  Created{" "}
                  {credential.createdAt
                    ? formatManilaDate(credential.createdAt)
                    : "not recorded"}{" "}
                  · rotated{" "}
                  {credential.rotatedAt
                    ? formatManilaDate(credential.rotatedAt)
                    : "not recorded"}
                </p>
                <div className="flex flex-wrap gap-2">
                  {credential.status !== "active" ? (
                    <button
                      className="btn btn-outline btn-sm"
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void updateCredentialStatus(credential, "active")
                      }
                    >
                      Enable
                    </button>
                  ) : (
                    <button
                      className="btn btn-outline btn-sm"
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void updateCredentialStatus(credential, "disabled")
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
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="news-add-heading"
      >
        <div className="grid gap-1">
          <h2 id="news-add-heading" className="m-0 text-lg">
            Add or replace a credential
          </h2>
          <p className="m-0 text-sm opacity-70">
            The API key is sent once and never shown again. Adding a credential
            creates a new stored entry; it does not reveal an existing key.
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
              {snapshot.providers.map((provider) => (
                <option key={provider.providerKey} value={provider.providerKey}>
                  {provider.displayName}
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
            disabled={busy !== null || snapshot.providers.length === 0}
          >
            Review and add
          </button>
        </form>
      </section>

      <p className="m-0 text-xs opacity-70">
        Credentials are never returned by the API. Quota and collection state
        are read from the stored provider configuration; the credential check
        never contacts the provider. See{" "}
        <Link className="quiet-link" href="/admin">
          Control Center overview
        </Link>{" "}
        for current system state.
      </p>
    </div>
  );
}
