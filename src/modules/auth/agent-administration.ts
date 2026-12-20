import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  agentAutonomyLevelEnum,
  agentDefinitions,
  auditEvents,
} from "@/server/db/schema";

export const agentParamsSchema = z.object({ agentId: z.string().uuid() });

export const autonomyLevelSchema = z.enum(agentAutonomyLevelEnum.enumValues);

export const rationaleSchema = z.string().trim().min(10).max(3000);

/** Credential-free projection of an agent definition. */
export const agentSummaryProjection = {
  id: agentDefinitions.id,
  agentKey: agentDefinitions.agentKey,
  name: agentDefinitions.name,
  role: agentDefinitions.role,
  version: agentDefinitions.version,
  active: agentDefinitions.active,
  autonomyLevel: agentDefinitions.autonomyLevel,
  allowedCapabilities: agentDefinitions.allowedCapabilities,
  allowedTools: agentDefinitions.allowedTools,
  createdAt: agentDefinitions.createdAt,
  updatedAt: agentDefinitions.updatedAt,
} as const;

export type AgentSummary = {
  id: string;
  agentKey: string;
  name: string;
  role: string;
  version: string;
  active: boolean;
  autonomyLevel: (typeof agentAutonomyLevelEnum.enumValues)[number];
  allowedCapabilities: string[];
  allowedTools: string[];
  createdAt: Date;
  updatedAt: Date;
};

export type AgentDefinitionChangeResult =
  | { kind: "not_found" }
  | { kind: "no_change" }
  | { kind: "no_capabilities" }
  | { kind: "updated"; agent: AgentSummary };

/**
 * Applies a validated agent definition change transactionally. An agent may
 * only be activated when it has at least one allowed capability; permission
 * scopes and model configuration are never touched or returned here.
 */
export async function applyAgentDefinitionChange(input: {
  agentId: string;
  nextActive?: boolean;
  nextAutonomyLevel?: (typeof agentAutonomyLevelEnum.enumValues)[number];
  rationale: string;
  actorUserId: string;
  action: string;
}): Promise<AgentDefinitionChangeResult> {
  return db.transaction(async (transaction) => {
    const [target] = await transaction
      .select({
        id: agentDefinitions.id,
        agentKey: agentDefinitions.agentKey,
        active: agentDefinitions.active,
        autonomyLevel: agentDefinitions.autonomyLevel,
        allowedCapabilities: agentDefinitions.allowedCapabilities,
      })
      .from(agentDefinitions)
      .where(eq(agentDefinitions.id, input.agentId))
      .limit(1)
      .for("update");
    if (!target) return { kind: "not_found" as const };

    const nextActive = input.nextActive ?? target.active;
    const nextAutonomyLevel = input.nextAutonomyLevel ?? target.autonomyLevel;
    if (
      nextActive === target.active &&
      nextAutonomyLevel === target.autonomyLevel
    ) {
      return { kind: "no_change" as const };
    }
    if (
      nextActive &&
      !target.active &&
      target.allowedCapabilities.length === 0
    ) {
      return { kind: "no_capabilities" as const };
    }

    const [updated] = await transaction
      .update(agentDefinitions)
      .set({
        active: nextActive,
        autonomyLevel: nextAutonomyLevel,
        updatedAt: new Date(),
      })
      .where(eq(agentDefinitions.id, input.agentId))
      .returning(agentSummaryProjection);
    await transaction.insert(auditEvents).values({
      actorUserId: input.actorUserId,
      action: input.action,
      targetType: "agent_definition",
      targetId: input.agentId,
      metadata: {
        agentKey: target.agentKey,
        previousActive: target.active,
        nextActive,
        previousAutonomyLevel: target.autonomyLevel,
        nextAutonomyLevel,
        rationale: input.rationale,
      },
    });
    return { kind: "updated" as const, agent: updated };
  });
}
