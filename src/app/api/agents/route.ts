import { desc } from "drizzle-orm";
import { db } from "@/server/db";
import { agentDefinitions } from "@/server/db/schema";
import { handleApiError, requirePermission } from "@/server/api";

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const rows = await db
      .select({
        id: agentDefinitions.id,
        agentKey: agentDefinitions.agentKey,
        name: agentDefinitions.name,
        description: agentDefinitions.description,
        role: agentDefinitions.role,
        version: agentDefinitions.version,
        active: agentDefinitions.active,
        autonomyLevel: agentDefinitions.autonomyLevel,
        allowedCapabilities: agentDefinitions.allowedCapabilities,
        allowedTools: agentDefinitions.allowedTools,
      })
      .from(agentDefinitions)
      .orderBy(desc(agentDefinitions.agentKey), desc(agentDefinitions.version));
    return Response.json({
      data: rows,
      disclosure: {
        note: "Agent identities are separate from human users and hold no inherited user permissions.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
