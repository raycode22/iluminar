"use client";

import { useEffect, useState } from "react";
import { z } from "zod";

const runSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
  articlesDiscovered: z.number(),
  articlesAccepted: z.number(),
  articlesRejected: z.number(),
  duplicatesFound: z.number(),
  relevanceCounts: z.record(z.string(), z.number()),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
});

const providerSchema = z.object({
  providerKey: z.string(),
  displayName: z.string(),
  docsUrl: z.string(),
  freeTierNotes: z.array(z.string()),
  credentialConfigured: z.boolean(),
  credentialVariable: z.string(),
  enabled: z.boolean(),
  eligibility: z.string(),
  quota: z
    .object({
      dailyUsed: z.number().nullable(),
      creditsUsed: z.number().nullable(),
      remaining: z.number().nullable(),
      limit: z.number().nullable(),
      resetAt: z.string().nullable(),
      rateLimited: z.boolean(),
      capturedAt: z.string(),
    })
    .nullable(),
  circuit: z.object({
    state: z.string(),
    consecutiveFailures: z.number(),
    cooldownUntil: z.string().nullable(),
  }),
  lastSuccessfulAt: z.string().nullable(),
  lastRun: runSchema.nullable(),
});

const responseSchema = z.object({
  data: z.object({
    providers: z.array(providerSchema),
    rss: z.object({
      registeredFeedEndpoints: z.number(),
      persistedArticles: z.number(),
      recentRuns: z.array(
        z.object({
          id: z.string().uuid(),
          status: z.string(),
          startedAt: z.string(),
          itemsSeen: z.number(),
          itemsCreated: z.number(),
          duplicatesFound: z.number(),
          errorCode: z.string().nullable(),
        }),
      ),
    }),
  }),
});

function format(value: string | null) {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : date.toLocaleString("en-PH", { timeZone: "Asia/Manila" });
}

export function ProviderMonitoring() {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; data: z.infer<typeof responseSchema>["data"] }
  >({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/providers", {
          signal: controller.signal,
        });
        const body: unknown = await response.json();
        if (response.status === 401 || response.status === 403) {
          throw new Error(
            "Sign in with an authorized account to view providers.",
          );
        }
        if (!response.ok) {
          throw new Error("Provider monitoring could not be loaded.");
        }
        setState({ kind: "ready", data: responseSchema.parse(body).data });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setState({
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Provider monitoring could not be loaded.",
        });
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (state.kind === "loading")
    return <p role="status">Loading provider status…</p>;
  if (state.kind === "error") {
    return (
      <p className="registry-message registry-error" role="alert">
        {state.message}
      </p>
    );
  }

  return (
    <div className="source-directory">
      <h3>API providers</h3>
      <div
        className="table-scroll-region"
        role="region"
        aria-label="API provider status"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <thead>
            <tr>
              <th scope="col">Provider</th>
              <th scope="col">State</th>
              <th scope="col">Quota</th>
              <th scope="col">Circuit</th>
              <th scope="col">Last run</th>
            </tr>
          </thead>
          <tbody>
            {state.data.providers.map((provider) => (
              <tr key={provider.providerKey}>
                <th scope="row">
                  <a
                    href={provider.docsUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {provider.displayName}
                  </a>
                  <span className="table-secondary">
                    Credential {provider.credentialVariable}:{" "}
                    {provider.credentialConfigured
                      ? "configured"
                      : "not configured"}
                  </span>
                  <span className="table-secondary">
                    {provider.freeTierNotes.join(" ")}
                  </span>
                </th>
                <td>
                  {provider.enabled ? "Enabled" : "Disabled"}
                  <span className="table-secondary">
                    Eligibility: {provider.eligibility.replaceAll("_", " ")}
                  </span>
                  <span className="table-secondary">
                    Last success: {format(provider.lastSuccessfulAt)}
                  </span>
                </td>
                <td>
                  {provider.quota
                    ? `${provider.quota.remaining ?? "?"} remaining of ${
                        provider.quota.limit ?? "?"
                      }; ${provider.quota.dailyUsed ?? "?"} used`
                    : "No quota snapshot"}
                  <span className="table-secondary">
                    Reset: {format(provider.quota?.resetAt ?? null)}
                    {provider.quota?.rateLimited ? " · rate limited" : ""}
                  </span>
                </td>
                <td>
                  {provider.circuit.state.replaceAll("_", " ")}
                  <span className="table-secondary">
                    {provider.circuit.consecutiveFailures} consecutive failures
                  </span>
                </td>
                <td>
                  {provider.lastRun
                    ? `${provider.lastRun.status} · ${format(provider.lastRun.startedAt)}`
                    : "No runs recorded"}
                  {provider.lastRun ? (
                    <span className="table-secondary">
                      {provider.lastRun.articlesAccepted} accepted ·{" "}
                      {provider.lastRun.articlesRejected} rejected ·{" "}
                      {provider.lastRun.duplicatesFound} duplicates
                      {provider.lastRun.errorCode
                        ? ` · ${provider.lastRun.errorCode}`
                        : ""}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>RSS/Atom collection</h3>
      <dl className="coverage-count-list">
        <div>
          <dt>Registered feed endpoints</dt>
          <dd>{state.data.rss.registeredFeedEndpoints}</dd>
        </div>
        <div>
          <dt>Persisted articles</dt>
          <dd>{state.data.rss.persistedArticles}</dd>
        </div>
      </dl>
      {state.data.rss.recentRuns.length === 0 ? (
        <p>No RSS/Atom runs recorded.</p>
      ) : (
        <ul className="story-list">
          {state.data.rss.recentRuns.map((run) => (
            <li key={run.id}>
              {run.status} · {format(run.startedAt)}
              <span className="table-secondary">
                {run.itemsSeen} entries · {run.itemsCreated} created ·{" "}
                {run.duplicatesFound} duplicates
                {run.errorCode ? ` · ${run.errorCode}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="method-note">
        API keys are read only from the environment and are never displayed.
        Provider results are separate from RSS/Atom collection and share the
        same article deduplication pipeline.
      </p>
    </div>
  );
}
