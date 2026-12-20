import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase, db } from "../src/server/db/index.ts";
import { agentDefinitions, auditEvents } from "../src/server/db/schema.ts";
import {
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Agent registration", async () => {
  const args = parseArguments(process.argv.slice(2), {
    key: { required: true },
    name: { required: true },
    role: { required: true },
    description: { required: true },
    version: {},
    active: {},
    autonomy: {},
    capability: { repeatable: true },
    tool: { repeatable: true },
  });
  const agentKey = required(args, "key");
  const version = args.version?.[0] ?? "1.0.0";
  const active = args.active
    ? z.enum(["true", "false"]).parse(required(args, "active")) === "true"
    : false;
  const autonomyLevel = z
    .enum(["propose", "act_with_audit", "act_and_self_correct", "restricted"])
    .parse(args.autonomy?.[0] ?? "propose");
  try {
    const [agent] = await db
      .insert(agentDefinitions)
      .values({
        agentKey,
        name: required(args, "name"),
        description: required(args, "description"),
        role: required(args, "role"),
        version,
        active,
        autonomyLevel,
        allowedCapabilities: repeated(args, "capability"),
        allowedTools: repeated(args, "tool"),
      })
      .onConflictDoUpdate({
        target: [agentDefinitions.agentKey, agentDefinitions.version],
        set: {
          name: required(args, "name"),
          description: required(args, "description"),
          role: required(args, "role"),
          active,
          autonomyLevel,
          allowedCapabilities: repeated(args, "capability"),
          allowedTools: repeated(args, "tool"),
          updatedAt: new Date(),
        },
      })
      .returning();
    await db.insert(auditEvents).values({
      actorUserId: null,
      action: "agent.definition.registered.local_operator",
      targetType: "agent_definition",
      targetId: agent.id,
      metadata: {
        invocationSource: "local_operator",
        agentKey,
        version,
        active,
        autonomyLevel,
      },
    });
    stdout.write(
      `Agent ${agent.agentKey}@${agent.version} registered (active=${agent.active}, autonomy=${agent.autonomyLevel}).\n`,
    );
  } finally {
    await closeDatabase();
  }
});
