export type ToolGrant = {
  tool: string;
  capabilities: string[];
  autonomyLevel:
    "propose" | "act_with_audit" | "act_and_self_correct" | "restricted";
  resourceScope: string[];
  allowedOperations: string[];
};

export type ToolRequest = {
  tool: string;
  capability: string;
  operation: string;
  resource: string;
  autonomyLevel: ToolGrant["autonomyLevel"];
};

export type ToolDecision =
  { allowed: true } | { allowed: false; reason: string };

/** Default deny: every dimension must be explicitly granted. */
export function authorizeToolInvocation(
  grants: ToolGrant[],
  request: ToolRequest,
): ToolDecision {
  const grant = grants.find((entry) => entry.tool === request.tool);
  if (!grant) return { allowed: false, reason: "Tool is not granted" };
  if (!grant.capabilities.includes(request.capability)) {
    return { allowed: false, reason: "Capability is not granted" };
  }
  if (!grant.allowedOperations.includes(request.operation)) {
    return { allowed: false, reason: "Operation is not granted" };
  }
  if (!grant.resourceScope.includes(request.resource)) {
    return { allowed: false, reason: "Resource is outside the granted scope" };
  }
  if (grant.autonomyLevel !== request.autonomyLevel) {
    return {
      allowed: false,
      reason: "Autonomy level does not match the grant",
    };
  }
  if (grant.autonomyLevel === "restricted") {
    return {
      allowed: false,
      reason: "Restricted tools require owner authorization",
    };
  }
  return { allowed: true };
}
