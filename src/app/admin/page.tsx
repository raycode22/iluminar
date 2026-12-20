import Link from "next/link";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { PageIntro, AnalysisPanel } from "@/components/analysis-components";
import { db } from "@/server/db";
import {
  agentDefinitions,
  agentTasks,
  auditEvents,
  ingestionJobs,
  ingestionProviders,
  providerCollectionState,
  users,
} from "@/server/db/schema";
import { readDailyModelUsage } from "@/modules/agents/executor";
import { providerIsCredentialConfigured } from "@/modules/providers/registry";
import { providerKeys } from "@/modules/providers/types";
import { formatManilaDate } from "@/lib/presentation";

export const dynamic = "force-dynamic";

function settled<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail: string;
}) {
  return (
    <div className="grid content-start gap-1 rounded-2xl border border-base-300 bg-base-100 p-4">
      <span className="text-xs font-bold tracking-wide uppercase opacity-70">
        {label}
      </span>
      <strong className="text-xl">{value}</strong>
      <span className="text-xs leading-snug opacity-70">{detail}</span>
    </div>
  );
}

async function checkDatabase() {
  await db.execute(sql`select 1`);
  return true;
}

export default async function AdminOverviewPage() {
  const [
    databaseResult,
    providersResult,
    providerStatesResult,
    jobCountsResult,
    agentDefinitionsResult,
    taskCountsResult,
    usageResult,
    auditResult,
    administratorsResult,
  ] = await Promise.allSettled([
    checkDatabase(),
    db
      .select()
      .from(ingestionProviders)
      .orderBy(asc(ingestionProviders.displayName)),
    db
      .select()
      .from(providerCollectionState)
      .orderBy(asc(providerCollectionState.providerKey)),
    db
      .select({ status: ingestionJobs.status, value: count() })
      .from(ingestionJobs)
      .groupBy(ingestionJobs.status),
    db
      .select({
        id: agentDefinitions.id,
        name: agentDefinitions.name,
        active: agentDefinitions.active,
      })
      .from(agentDefinitions),
    db
      .select({ status: agentTasks.status, value: count() })
      .from(agentTasks)
      .groupBy(agentTasks.status),
    readDailyModelUsage(),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        targetType: auditEvents.targetType,
        targetId: auditEvents.targetId,
        createdAt: auditEvents.createdAt,
      })
      .from(auditEvents)
      .orderBy(desc(auditEvents.createdAt))
      .limit(8),
    db
      .select({ value: count() })
      .from(users)
      .where(and(eq(users.role, "administrator"), eq(users.status, "active"))),
  ]);

  const databaseOk = settled(databaseResult);
  const providers = settled(providersResult);
  const providerStates = settled(providerStatesResult);
  const jobCounts = settled(jobCountsResult);
  const definitions = settled(agentDefinitionsResult);
  const taskCounts = settled(taskCountsResult);
  const usage = settled(usageResult);
  const recentAudit = settled(auditResult);
  const administrators = settled(administratorsResult);
  const administratorCount =
    administrators === null ? null : Number(administrators[0]?.value ?? 0);

  const credentialByKey = new Map<string, boolean>(
    providerKeys.map((key) => [key, providerIsCredentialConfigured(key)]),
  );
  const stateByProvider = new Map(
    (providerStates ?? []).map((state) => [state.providerKey, state]),
  );

  const alerts: string[] = [];
  if (databaseOk === null)
    alerts.push("Database connectivity could not be checked.");
  if (administratorCount === 0) {
    alerts.push("No active administrator account exists.");
  }
  for (const provider of providers ?? []) {
    if (!provider.enabled) {
      alerts.push(`${provider.displayName} is disabled.`);
    }
  }
  for (const state of providerStates ?? []) {
    if (state.circuitState !== "closed") {
      alerts.push(
        `${state.providerKey} collection circuit is ${state.circuitState}.`,
      );
    }
  }
  const failedTasks =
    taskCounts?.find((row) => row.status === "failed")?.value ?? 0;
  if (failedTasks > 0) {
    alerts.push(
      `${failedTasks} agent task${failedTasks === 1 ? " is" : "s are"} in the failed state.`,
    );
  }
  const unavailableSections = [
    databaseOk === null ? "database" : null,
    providers === null ? "providers" : null,
    providerStates === null ? "provider collection state" : null,
    jobCounts === null ? "ingestion jobs" : null,
    definitions === null ? "agents" : null,
    taskCounts === null ? "agent tasks" : null,
    usage === null ? "model usage" : null,
    recentAudit === null ? "audit events" : null,
    administrators === null ? "administrator accounts" : null,
  ].filter((entry) => entry !== null);
  const ingestionTotal =
    jobCounts?.reduce((sum, row) => sum + Number(row.value), 0) ?? null;

  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Administrator"
        title="Control Center"
        description="Operational state read from this deployment's database and configuration. Every figure is a stored or configured value; unavailable metrics say so instead of being estimated."
      />

      {unavailableSections.length > 0 ? (
        <p className="registry-message registry-error" role="alert">
          Some metrics are temporarily unavailable:{" "}
          {unavailableSections.join(", ")}. No values are estimated.
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Database"
          value={databaseOk === null ? "Unavailable" : "Connected"}
          detail="PostgreSQL connectivity check"
        />
        <MetricCard
          label="Environment"
          value={process.env.NODE_ENV ?? "development"}
          detail="Runtime mode. Secrets and connection strings are never shown."
        />
        <MetricCard
          label="Active administrators"
          value={administratorCount ?? "Unavailable"}
          detail="Active accounts with the administrator role"
        />
        <MetricCard
          label="Model usage today"
          value={usage ? `${usage.requestsToday} requests` : "Unavailable"}
          detail={
            usage
              ? `${usage.tokensToday} tokens recorded in the current UTC day`
              : "Usage records could not be read"
          }
        />
      </div>

      <AnalysisPanel
        title="Derived alerts"
        description="Alerts are derived only from the metrics above and the configuration rows below."
      >
        {alerts.length === 0 ? (
          <p role="status">
            No alerts were derived from the available metrics.
          </p>
        ) : (
          <ul className="evidence-list">
            {alerts.map((alert) => (
              <li key={alert}>{alert}</li>
            ))}
          </ul>
        )}
      </AnalysisPanel>

      <AnalysisPanel
        title="Ingestion providers"
        description="Configured provider rows, credential presence, and collection state. Credential values are never read into this page."
      >
        {providers === null ? (
          <p role="status">Provider configuration is unavailable.</p>
        ) : providers.length === 0 ? (
          <p role="status">
            No ingestion provider configuration rows exist.{" "}
            <Link className="quiet-link" href="/admin/news-providers">
              News API providers
            </Link>{" "}
            is available for configuration.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {providers.map((provider) => {
              const state = stateByProvider.get(provider.providerKey);
              return (
                <li
                  key={provider.providerKey}
                  className="grid gap-1 rounded-xl border border-base-300 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{provider.displayName}</strong>
                    <span className="signal-chip">
                      {provider.enabled ? "Enabled" : "Disabled"}
                    </span>
                    <span className="signal-chip">
                      {provider.eligibility.replaceAll("_", " ")}
                    </span>
                    <span className="signal-chip">
                      {credentialByKey.get(provider.providerKey)
                        ? "Credential present"
                        : "Credential missing"}
                    </span>
                    <span className="signal-chip">
                      Circuit: {state?.circuitState ?? "no state"}
                    </span>
                  </div>
                  <p className="m-0 text-xs opacity-70">
                    Last configured{" "}
                    {formatManilaDate(provider.lastConfiguredAt)} · last
                    successful collection{" "}
                    {state
                      ? formatManilaDate(state.lastSuccessfulAt)
                      : "not recorded"}{" "}
                    · consecutive failures {state?.consecutiveFailures ?? 0}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </AnalysisPanel>

      <div className="grid gap-4 xl:grid-cols-2">
        <AnalysisPanel
          title="Ingestion jobs"
          description="Stored jobs by status."
        >
          {jobCounts === null ? (
            <p role="status">Ingestion job counts are unavailable.</p>
          ) : jobCounts.length === 0 ? (
            <p role="status">No ingestion jobs are stored.</p>
          ) : (
            <dl className="coverage-count-list">
              {jobCounts.map((row) => (
                <div key={row.status}>
                  <dt>{row.status}</dt>
                  <dd>{Number(row.value)}</dd>
                </div>
              ))}
              <div>
                <dt>Total</dt>
                <dd>{ingestionTotal}</dd>
              </div>
            </dl>
          )}
        </AnalysisPanel>

        <AnalysisPanel
          title="Agents"
          description="Agent definitions and task states. No task output is shown here."
        >
          {definitions === null ? (
            <p role="status">Agent definitions are unavailable.</p>
          ) : definitions.length === 0 ? (
            <p role="status">No agent definitions are registered.</p>
          ) : (
            <p className="m-0 text-sm">
              {definitions.length} definition
              {definitions.length === 1 ? "" : "s"} ·{" "}
              {definitions.filter((row) => row.active).length} active
            </p>
          )}
          {taskCounts === null ? (
            <p role="status">Agent task counts are unavailable.</p>
          ) : taskCounts.length === 0 ? (
            <p role="status">No agent tasks are stored.</p>
          ) : (
            <dl className="coverage-count-list">
              {taskCounts.map((row) => (
                <div key={row.status}>
                  <dt>{row.status}</dt>
                  <dd>{Number(row.value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </AnalysisPanel>
      </div>

      <AnalysisPanel
        title="Recent audit events"
        description="Newest eight stored events. Metadata is not expanded here."
      >
        {recentAudit === null ? (
          <p role="status">Audit events are unavailable.</p>
        ) : recentAudit.length === 0 ? (
          <p role="status">No audit events are stored.</p>
        ) : (
          <ul className="evidence-list">
            {recentAudit.map((event) => (
              <li key={event.id}>
                <strong>{event.action}</strong>
                <p>
                  {event.targetType}
                  {event.targetId ? ` · ${event.targetId}` : ""} ·{" "}
                  {formatManilaDate(event.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </AnalysisPanel>
    </div>
  );
}
