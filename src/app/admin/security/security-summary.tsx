"use client";

import { useEffect, useState } from "react";
import { z } from "zod";

const auditResponseSchema = z.object({
  pagination: z.object({ total: z.number() }),
});

type MetricState =
  | { kind: "loading" }
  | { kind: "ready"; count: number }
  | { kind: "unavailable"; message: string };

const metrics = [
  {
    key: "auth.login",
    label: "Successful sign-ins",
    action: "auth.login",
    detail: "Audit action auth.login",
    fetchable: true,
  },
  {
    key: "auth.login_failed",
    label: "Failed sign-ins",
    action: "auth.login_failed",
    detail:
      "No auth.login_failed audit action is recorded by this deployment. Failed attempts are held by the login throttle and are not exposed here.",
    fetchable: false,
  },
  {
    key: "user.role_changed",
    label: "Role changes",
    action: "user.role_changed",
    detail: "Permission changes recorded in the audit log",
    fetchable: true,
  },
  {
    key: "secrets.created",
    label: "Secrets created",
    action: "secrets.created",
    detail: "Count only; secret values are never displayed",
    fetchable: true,
  },
  {
    key: "secrets.status_changed",
    label: "Secret status changes",
    action: "secrets.status_changed",
    detail: "Enable, disable, or revoke events",
    fetchable: true,
  },
] as const;

export function SecurityAuditSummary() {
  const [states, setStates] = useState<Record<string, MetricState>>(() =>
    Object.fromEntries(
      metrics.map((metric) => [
        metric.key,
        metric.fetchable
          ? { kind: "loading" }
          : {
              kind: "unavailable",
              message: metric.detail,
            },
      ]),
    ),
  );
  const [unauthorized, setUnauthorized] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function load(metric: (typeof metrics)[number]) {
      try {
        const response = await fetch(
          `/api/admin/audit?action=${encodeURIComponent(metric.action)}&pageSize=1`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          setUnauthorized(response.status);
          return;
        }
        if (!response.ok) {
          setStates((current) => ({
            ...current,
            [metric.key]: {
              kind: "unavailable",
              message: `The audit API returned ${response.status}.`,
            },
          }));
          return;
        }
        const parsed = auditResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setStates((current) => ({
            ...current,
            [metric.key]: {
              kind: "unavailable",
              message: "The audit API returned no readable count.",
            },
          }));
          return;
        }
        setStates((current) => ({
          ...current,
          [metric.key]: { kind: "ready", count: parsed.data.pagination.total },
        }));
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        if (!active) return;
        setStates((current) => ({
          ...current,
          [metric.key]: {
            kind: "unavailable",
            message: "The audit API could not be reached.",
          },
        }));
      }
    }
    for (const metric of metrics) {
      if (!metric.fetchable) continue;
      // The state updates happen after the awaited API responses.
      void load(metric);
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  if (unauthorized !== null) {
    return (
      <p
        className="m-0 rounded-xl border border-warning bg-warning/10 p-3 text-sm"
        role="alert"
      >
        {unauthorized === 401
          ? "Sign in with an administrator account to read security audit summaries."
          : "This account is not authorized to read security audit summaries."}
      </p>
    );
  }

  return (
    <section
      className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
      aria-labelledby="security-summary-heading"
    >
      <div className="grid gap-1">
        <h2 id="security-summary-heading" className="m-0 text-lg">
          Sessions and permission changes
        </h2>
        <p className="m-0 text-sm opacity-70">
          Counts are audit records matching each action name. A zero means no
          matching record is stored, not that the event never happened outside
          the audit log.
        </p>
      </div>
      <dl className="coverage-count-list">
        {metrics.map((metric) => {
          const state = states[metric.key] ?? { kind: "loading" };
          return (
            <div key={metric.key}>
              <dt>
                {metric.label}
                <span className="table-secondary">{metric.action}</span>
              </dt>
              <dd>
                {state.kind === "loading" ? (
                  <span role="status" aria-label={`Loading ${metric.label}`}>
                    Loading…
                  </span>
                ) : state.kind === "ready" ? (
                  state.count
                ) : (
                  <>Unavailable · {state.message}</>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
