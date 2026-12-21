import { db } from "@/server/db";
import { agentDefinitions, auditEvents } from "@/server/db/schema";
import {
  validateActivationRouting,
  type AgentAutonomyLevel,
} from "@/modules/agents/administration";
import {
  assertDefaultAgentRoster,
  defaultAgentRoleKeys,
  defaultAgentRoster,
  defaultAgentRosterVersion,
  type DefaultAgentRole,
  type DefaultAgentRoleKey,
} from "@/modules/agents/default-roster";
import type { ModelTaskCategory } from "@/modules/agents/model";

export const defaultAgentRegistrationAuditAction =
  "agent.default_roster.registered.local_operator";

export type RegisterDefaultAgentsOptions = {
  /** Validate and report only; nothing is written. */
  dryRun?: boolean;
  /** Request activation. Defaults to false. */
  activate?: boolean;
  /** Restrict to these agent keys. Repeatable on the command line. */
  only?: readonly string[];
  /**
   * Definition version to upsert. Defaults to the roster version (1.0.0);
   * integration tests pass a unique value so they cannot disturb local rows.
   */
  version?: string;
};

export type DefaultAgentRegistration = {
  /** Null for a dry run: nothing was persisted. */
  agentId: string | null;
  agentKey: DefaultAgentRoleKey;
  version: string;
  active: boolean;
  autonomyLevel: AgentAutonomyLevel;
  allowedCapabilities: string[];
  allowedTools: string[];
  taskCategory: ModelTaskCategory | null;
};

/** Validates `--only` values and preserves the roster's declared order. */
export function selectDefaultAgentRoles(
  only: readonly string[] = [],
): DefaultAgentRole[] {
  if (only.length === 0) return [...defaultAgentRoster];
  const known = new Set<string>(defaultAgentRoleKeys);
  const requested = new Set<string>();
  for (const key of only) {
    if (!known.has(key)) {
      throw new Error(`Unknown default agent role: ${key}`);
    }
    requested.add(key);
  }
  return defaultAgentRoster.filter((role) => requested.has(role.agentKey));
}

/**
 * Upserts the default roster by agent key and version. Registration is
 * idempotent: repeats update the same row instead of creating another one, and
 * every persisted registration appends an audit event. Activation reuses the
 * administration rule, so a role without a supported model assignment is
 * refused before any write.
 */
export async function registerDefaultAgents(
  options: RegisterDefaultAgentsOptions = {},
): Promise<DefaultAgentRegistration[]> {
  assertDefaultAgentRoster();
  const roles = selectDefaultAgentRoles(options.only);
  const version = options.version ?? defaultAgentRosterVersion;
  const activate = options.activate ?? false;
  const dryRun = options.dryRun ?? false;

  if (activate) {
    // Routing reads configuration through the global connection, so it must
    // run before a transaction holds the single pooled connection.
    for (const role of roles) {
      await validateActivationRouting(role.modelConfig);
    }
  }

  const summarize = (
    role: DefaultAgentRole,
    agentId: string | null,
  ): DefaultAgentRegistration => ({
    agentId,
    agentKey: role.agentKey,
    version,
    active: activate,
    autonomyLevel: role.autonomyLevel,
    allowedCapabilities: [...role.allowedCapabilities],
    allowedTools: [...role.allowedTools],
    taskCategory: role.modelConfig.taskCategory ?? null,
  });

  if (dryRun) {
    return roles.map((role) => summarize(role, null));
  }

  return db.transaction(async (transaction) => {
    const results: DefaultAgentRegistration[] = [];
    for (const role of roles) {
      const modelConfig = role.modelConfig.taskCategory
        ? { taskCategory: role.modelConfig.taskCategory }
        : {};
      const [agent] = await transaction
        .insert(agentDefinitions)
        .values({
          agentKey: role.agentKey,
          name: role.name,
          description: role.description,
          role: role.role,
          version,
          active: activate,
          autonomyLevel: role.autonomyLevel,
          allowedCapabilities: [...role.allowedCapabilities],
          allowedTools: [...role.allowedTools],
          modelConfig,
        })
        .onConflictDoUpdate({
          target: [agentDefinitions.agentKey, agentDefinitions.version],
          set: {
            name: role.name,
            description: role.description,
            role: role.role,
            active: activate,
            autonomyLevel: role.autonomyLevel,
            allowedCapabilities: [...role.allowedCapabilities],
            allowedTools: [...role.allowedTools],
            modelConfig,
            updatedAt: new Date(),
          },
        })
        .returning({ id: agentDefinitions.id });
      await transaction.insert(auditEvents).values({
        actorUserId: null,
        action: defaultAgentRegistrationAuditAction,
        targetType: "agent_definition",
        targetId: agent.id,
        metadata: {
          invocationSource: "local_operator",
          agentKey: role.agentKey,
          version,
          active: activate,
          autonomyLevel: role.autonomyLevel,
          allowedCapabilities: [...role.allowedCapabilities],
          allowedTools: [...role.allowedTools],
          taskCategory: role.modelConfig.taskCategory ?? null,
        },
      });
      results.push(summarize(role, agent.id));
    }
    return results;
  });
}
