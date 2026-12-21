import Link from "next/link";
import { desc, gte, sql } from "drizzle-orm";
import {
  AnalysisPanel,
  PageIntro,
  StatusTag,
} from "@/components/analysis-components";
import { formatManilaDate } from "@/lib/presentation";
import {
  missingTaskCapabilities,
  modelProviderRegistry,
  taskCategories,
  taskCategoryDefinitions,
  type ModelCapability,
  type ModelProviderAdapterStatus,
  type ModelProviderKind,
  type ModelTaskCategory,
} from "@/modules/agents/model";
import type { ConfigurationValues } from "@/modules/configuration/registry";
import { getConfigurationValue } from "@/modules/configuration/settings";
import { db } from "@/server/db";
import { agentUsageRecords } from "@/server/db/schema";

export const dynamic = "force-dynamic";

const USAGE_WINDOW_HOURS = 24;
const USAGE_ROW_LIMIT = 50;

type RoutingConfiguration = ConfigurationValues["ai.routing"];

type ModelUsageTotal = {
  provider: string;
  modelIdentifier: string;
  requests: number;
  tokens: number;
};

function lookupProvider(
  providerKey: string,
): ModelProviderAdapterStatus | undefined {
  if (
    !Object.prototype.hasOwnProperty.call(modelProviderRegistry, providerKey)
  ) {
    return undefined;
  }
  return modelProviderRegistry[
    providerKey as keyof typeof modelProviderRegistry
  ];
}

function providerKindLabel(kind: ModelProviderKind | null): string {
  if (kind === "decision") return "Decision model";
  if (kind === "text_generation") return "Text generation";
  return "No adapter";
}

function capabilityLabel(capability: ModelCapability): string {
  return capability.replaceAll("_", " ");
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-PH").format(value);
}

function capabilitySummary(status: ModelProviderAdapterStatus): string | null {
  if (!status.capabilities) return null;
  const declared = status.capabilities.capabilities
    .map(capabilityLabel)
    .join(", ");
  return `${declared || "none declared"} · context ${formatNumber(
    status.capabilities.maxContextTokens,
  )} tokens · output ${formatNumber(status.capabilities.maxOutputTokens)} tokens`;
}

function evaluateSupport(
  providerKey: string,
  category: ModelTaskCategory,
): { supported: boolean; detail: string } {
  const status = lookupProvider(providerKey);
  if (!status) {
    return {
      supported: false,
      detail: "The provider is not declared in the registry.",
    };
  }
  if (!status.implemented || !status.capabilities) {
    return {
      supported: false,
      detail: status.reason ?? "No implemented adapter is available.",
    };
  }
  const missing = missingTaskCapabilities(status.capabilities, category);
  return missing.length === 0
    ? { supported: true, detail: "All required capabilities are declared." }
    : {
        supported: false,
        detail: `Missing ${missing.map(capabilityLabel).join(", ")}.`,
      };
}

async function readRouting(): Promise<RoutingConfiguration | null> {
  try {
    return await getConfigurationValue("ai.routing");
  } catch {
    return null;
  }
}

/** Bounded aggregate: at most one row per provider/model pair in the window. */
async function readUsage(since: Date): Promise<ModelUsageTotal[] | null> {
  try {
    const rows = await db
      .select({
        provider: agentUsageRecords.provider,
        modelIdentifier: agentUsageRecords.modelIdentifier,
        requests: sql<number>`coalesce(sum(${agentUsageRecords.requestCount}), 0)`,
        tokens: sql<number>`coalesce(sum(coalesce(${agentUsageRecords.totalTokens}, coalesce(${agentUsageRecords.inputTokens}, 0) + coalesce(${agentUsageRecords.outputTokens}, 0))), 0)`,
      })
      .from(agentUsageRecords)
      .where(gte(agentUsageRecords.recordedAt, since))
      .groupBy(agentUsageRecords.provider, agentUsageRecords.modelIdentifier)
      .orderBy(desc(sql`coalesce(sum(${agentUsageRecords.requestCount}), 0)`))
      .limit(USAGE_ROW_LIMIT);
    return rows.map((row) => ({
      provider: row.provider,
      modelIdentifier: row.modelIdentifier,
      requests: Number(row.requests),
      tokens: Number(row.tokens),
    }));
  } catch {
    return null;
  }
}

export default async function AdminModelsPage() {
  const now = new Date();
  const since = new Date(now.getTime() - USAGE_WINDOW_HOURS * 60 * 60 * 1000);
  const [routing, usage] = await Promise.all([readRouting(), readUsage(since)]);
  const defaultProviderStatus = routing
    ? lookupProvider(routing.defaultProvider)
    : undefined;

  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Models & routing"
        description="Which model serves which task, read from the stored ai.routing configuration and the declared provider registry. This page is read-only; unsupported assignments are shown, never silently substituted."
      />

      <AnalysisPanel
        title="Default assignment"
        description="The fallback pair used by any task without an explicit assignment."
      >
        {routing === null ? (
          <p className="registry-message registry-error" role="alert">
            The ai.routing configuration is unavailable, so no default or
            per-task assignment is shown. No values are guessed.
          </p>
        ) : (
          <>
            <dl className="coverage-count-list">
              <div>
                <dt>Default provider</dt>
                <dd>{routing.defaultProvider}</dd>
              </div>
              <div>
                <dt>Default model</dt>
                <dd>{routing.defaultModel}</dd>
              </div>
            </dl>
            {!defaultProviderStatus ? (
              <p className="registry-message registry-error" role="alert">
                The default provider is not declared in the model provider
                registry; assignments using it cannot be supported.
              </p>
            ) : (
              <div className="signal-chips">
                <span className="signal-chip">
                  {defaultProviderStatus.implemented
                    ? "Implemented adapter"
                    : "No implemented adapter"}
                </span>
                <span className="signal-chip">
                  {providerKindLabel(defaultProviderStatus.providerKind)}
                </span>
              </div>
            )}
          </>
        )}
        <p className="methodology-note">
          Routing changes are made on{" "}
          <Link className="quiet-link" href="/admin/ai-providers">
            AI providers
          </Link>
          , where they are validated server-side before being stored. This page
          only displays the effective configuration.
        </p>
      </AnalysisPanel>

      <AnalysisPanel
        title="Per-task assignment"
        description={`${taskCategories.length} registered task categories. An explicit assignment overrides the default; support is evaluated against each provider's declared capabilities.`}
      >
        <div className="table-scroll-region">
          <table className="table table-zebra data-table">
            <caption className="table-secondary">
              Effective assignment per task category
            </caption>
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col">Provider</th>
                <th scope="col">Model</th>
                <th scope="col">Required capabilities</th>
                <th scope="col">Support</th>
              </tr>
            </thead>
            <tbody>
              {taskCategories.map((category) => {
                const definition = taskCategoryDefinitions[category];
                const assigned = routing?.tasks[category];
                const providerKey =
                  assigned?.provider ?? routing?.defaultProvider;
                const modelIdentifier =
                  assigned?.model ?? routing?.defaultModel;
                const support =
                  routing && providerKey
                    ? evaluateSupport(providerKey, category)
                    : null;
                return (
                  <tr key={category}>
                    <th scope="row">
                      {category.replaceAll("_", " ")}
                      <span className="table-secondary">
                        {definition.description}
                      </span>
                    </th>
                    <td>{providerKey ?? "Unavailable"}</td>
                    <td>{modelIdentifier ?? "Unavailable"}</td>
                    <td>
                      <div className="signal-chips">
                        {definition.requiredCapabilities.map((capability) => (
                          <span className="signal-chip" key={capability}>
                            {capabilityLabel(capability)}
                          </span>
                        ))}
                        {(definition.requiredCapabilityGroups ?? []).map(
                          (group) => (
                            <span className="signal-chip" key={group.join("|")}>
                              {group.map(capabilityLabel).join(" or ")}
                            </span>
                          ),
                        )}
                      </div>
                    </td>
                    <td>
                      {support === null ? (
                        <StatusTag tone="warning">Unavailable</StatusTag>
                      ) : (
                        <>
                          <StatusTag
                            tone={support.supported ? "info" : "warning"}
                          >
                            {support.supported ? "Supported" : "Unsupported"}
                          </StatusTag>
                          <span className="table-secondary">
                            {support.detail}
                          </span>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </AnalysisPanel>

      <AnalysisPanel
        title="Provider catalogue"
        description="Declared model providers. Only an implemented adapter is selectable; declared-only providers are listed so the gap is visible."
      >
        <ul className="grid list-none gap-2 p-0">
          {Object.entries(modelProviderRegistry).map(
            ([providerKey, status]) => {
              const summary = capabilitySummary(status);
              return (
                <li
                  key={providerKey}
                  className="grid gap-1 rounded-xl border border-base-300 p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{status.displayName}</strong>
                    <span className="signal-chip">{providerKey}</span>
                    <span
                      className={`signal-chip${status.implemented ? "" : " signal-chip-warning"}`}
                    >
                      {status.implemented ? "Implemented" : "Not implemented"}
                    </span>
                    <span className="signal-chip">
                      {providerKindLabel(status.providerKind)}
                    </span>
                    <span className="signal-chip">
                      {status.available ? "Available" : "Unavailable"}
                    </span>
                  </div>
                  <p className="m-0 text-xs opacity-70">
                    {summary ??
                      status.reason ??
                      "No capabilities are declared."}
                  </p>
                </li>
              );
            },
          )}
        </ul>
      </AnalysisPanel>

      <AnalysisPanel
        title={`Model usage · last ${USAGE_WINDOW_HOURS} hours`}
        description={`Rolling window ${formatManilaDate(since)} to ${formatManilaDate(now)} (Asia/Manila), aggregated from stored agent_usage_records. At most ${USAGE_ROW_LIMIT} provider/model groups are listed.`}
      >
        {usage === null ? (
          <p className="registry-message registry-error" role="alert">
            Usage records are unavailable, so no request or token totals are
            shown. No values are estimated.
          </p>
        ) : usage.length === 0 ? (
          <p className="registry-message" role="status">
            No usage recorded in this 24-hour window.
          </p>
        ) : (
          <div className="table-scroll-region">
            <table className="table table-zebra data-table">
              <caption className="table-secondary">
                Requests and tokens per provider and model
              </caption>
              <thead>
                <tr>
                  <th scope="col">Provider</th>
                  <th scope="col">Model</th>
                  <th scope="col">Requests</th>
                  <th scope="col">Tokens</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((row) => (
                  <tr key={`${row.provider}:${row.modelIdentifier}`}>
                    <th scope="row">{row.provider}</th>
                    <td>{row.modelIdentifier}</td>
                    <td>{formatNumber(row.requests)}</td>
                    <td>{formatNumber(row.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="methodology-note">
          Tokens use the recorded total when present; otherwise they are the sum
          of recorded input and output tokens. A request with no token fields
          still counts as a request.
        </p>
      </AnalysisPanel>
    </div>
  );
}
