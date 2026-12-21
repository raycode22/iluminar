import {
  agentCapabilityRegistry,
  type AgentAutonomyLevel,
  type AgentCapability,
} from "@/modules/agents/administration";
import { taskCategories, type ModelTaskCategory } from "@/modules/agents/model";

/**
 * Declarative roster of the seven logical specialist roles described in
 * docs/AI/AGENT-ARCHITECTURE.md. These are registered definitions, not
 * services: one shared execution system (`agent_tasks` / `agent_task_attempts`)
 * runs every role. The Truth Orchestrator coordinates them and is deliberately
 * not part of this roster.
 *
 * Autonomy defaults to "propose" for every role. AUTONOMY-POLICY.md records
 * target levels of A1/A2 for several of these agents, but those targets assume
 * a tool broker, evaluations, and audited mutations that do not exist yet. The
 * registered default therefore keeps the decision with the owner or
 * orchestrator policy; escalation is a reviewed settings change.
 *
 * Capabilities come from `agentCapabilityRegistry`. No role receives
 * `editorial.mutate`, `sources.manage`, `ingestion.run`, or `users.manage`:
 * this initial roster declares reads, model invocation, and (for roles that
 * append assessments) editorial proposals only. Source and ingestion mutations
 * remain local operator commands. `allowedTools` is empty for every role
 * because no tool registry exists yet; inventing tool names would grant
 * nothing real and would sidestep default-deny tool authorization.
 */
export const defaultAgentRosterVersion = "1.0.0";

export const defaultAgentRoleKeys = [
  "source-intelligence",
  "evidence-research",
  "claim-verification",
  "news-intelligence",
  "media-analysis",
  "monitoring",
  "integrity",
] as const;

export type DefaultAgentRoleKey = (typeof defaultAgentRoleKeys)[number];

/**
 * `taskCategory` uses only existing Control Center task categories.
 *
 * - source-intelligence -> source_research
 * - evidence-research -> evidence_evaluation
 * - claim-verification -> claim_extraction (the role's distinctive first step;
 *   evidence assessment is shared with evidence-research)
 * - news-intelligence -> story_analysis
 * - media-analysis -> article_framing (closest existing category; ownership
 *   and orientation research are not framing and must not be routed as such)
 * - monitoring -> absent: no category describes feed, quota, or health checks
 * - integrity -> absent: no category describes provenance or policy auditing
 *
 * The two absent categories are left unrouted rather than forced into an
 * unrelated category. The existing activation rule therefore refuses to
 * activate them until a fitting category is added.
 */
export type DefaultAgentModelConfig = {
  taskCategory?: ModelTaskCategory;
};

export type DefaultAgentRole = {
  agentKey: DefaultAgentRoleKey;
  name: string;
  description: string;
  role: "specialist";
  autonomyLevel: AgentAutonomyLevel;
  allowedCapabilities: AgentCapability[];
  allowedTools: string[];
  modelConfig: DefaultAgentModelConfig;
};

export const defaultAgentRoster: readonly DefaultAgentRole[] = [
  {
    agentKey: "source-intelligence",
    name: "Source Intelligence",
    description:
      "Researches publisher identity, domains, feeds, geography, language, and documentation, and detects source changes for review.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke"],
    allowedTools: [],
    modelConfig: { taskCategory: "source_research" },
  },
  {
    agentKey: "evidence-research",
    name: "Evidence Research",
    description:
      "Finds primary documents, official records, and independent reporting, and groups supporting and contradictory evidence by dependency.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke"],
    allowedTools: [],
    modelConfig: { taskCategory: "evidence_evaluation" },
  },
  {
    agentKey: "claim-verification",
    name: "Claim Verification",
    description:
      "Extracts and decomposes claims, assesses evidence, and documents verification outcomes that reopen when evidence changes.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke", "editorial.propose"],
    allowedTools: [],
    modelConfig: { taskCategory: "claim_extraction" },
  },
  {
    agentKey: "news-intelligence",
    name: "News Intelligence",
    description:
      "Identifies events, groups reports, compares publishers, and tracks contradictions, corrections, and timelines.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke", "editorial.propose"],
    allowedTools: [],
    modelConfig: { taskCategory: "story_analysis" },
  },
  {
    agentKey: "media-analysis",
    name: "Media Analysis",
    description:
      "Compares framing and attribution, researches documented ownership, and assesses orientation while keeping source and article levels separate.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke", "editorial.propose"],
    allowedTools: [],
    modelConfig: { taskCategory: "article_framing" },
  },
  {
    agentKey: "monitoring",
    name: "Monitoring",
    description:
      "Watches feeds, quotas, provider availability, failures, source health, and anomalies, and requests only permitted retries.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read"],
    allowedTools: [],
    modelConfig: {},
  },
  {
    agentKey: "integrity",
    name: "Integrity",
    description:
      "Audits provenance, evidence dependency, citations, contradictions, and policy compliance, and records review findings.",
    role: "specialist",
    autonomyLevel: "propose",
    allowedCapabilities: ["content.read", "model.invoke"],
    allowedTools: [],
    modelConfig: {},
  },
];

export function findDefaultAgentRole(
  agentKey: string,
): DefaultAgentRole | undefined {
  return defaultAgentRoster.find((role) => role.agentKey === agentKey);
}

/**
 * Structural guard for the roster. It fails closed on duplicate keys, unknown
 * capabilities or task categories, and any tool grant, so a future edit cannot
 * silently widen privilege.
 */
export function assertDefaultAgentRoster(
  roster: readonly DefaultAgentRole[] = defaultAgentRoster,
): void {
  const seenKeys = new Set<string>();
  for (const role of roster) {
    if (seenKeys.has(role.agentKey)) {
      throw new Error(`Duplicate default agent key: ${role.agentKey}`);
    }
    seenKeys.add(role.agentKey);
    const seenCapabilities = new Set<string>();
    for (const capability of role.allowedCapabilities) {
      if (
        !(agentCapabilityRegistry as readonly string[]).includes(capability)
      ) {
        throw new Error(
          `Unknown capability ${capability} for ${role.agentKey}`,
        );
      }
      if (seenCapabilities.has(capability)) {
        throw new Error(
          `Duplicate capability ${capability} for ${role.agentKey}`,
        );
      }
      seenCapabilities.add(capability);
    }
    if (role.allowedTools.length > 0) {
      throw new Error(
        `No tools are registered; ${role.agentKey} must not declare tools`,
      );
    }
    const category = role.modelConfig.taskCategory;
    if (category && !(taskCategories as readonly string[]).includes(category)) {
      throw new Error(`Unknown task category ${category} for ${role.agentKey}`);
    }
  }
}
