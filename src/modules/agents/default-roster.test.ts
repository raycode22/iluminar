import { describe, expect, it } from "vitest";
import { agentCapabilityRegistry } from "@/modules/agents/administration";
import {
  assertDefaultAgentRoster,
  defaultAgentRoleKeys,
  defaultAgentRoster,
  findDefaultAgentRole,
} from "@/modules/agents/default-roster";
import { taskCategories } from "@/modules/agents/model";

describe("default agent roster", () => {
  it("declares exactly the seven specialist roles", () => {
    expect(defaultAgentRoster).toHaveLength(7);
    expect(defaultAgentRoster.map((role) => role.agentKey)).toEqual([
      ...defaultAgentRoleKeys,
    ]);
    expect(defaultAgentRoleKeys).toEqual([
      "source-intelligence",
      "evidence-research",
      "claim-verification",
      "news-intelligence",
      "media-analysis",
      "monitoring",
      "integrity",
    ]);
  });

  it("uses unique keys and resolvable names", () => {
    const keys = defaultAgentRoster.map((role) => role.agentKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(findDefaultAgentRole(key)?.agentKey).toBe(key);
      expect(findDefaultAgentRole(key)?.name.length).toBeGreaterThan(0);
      expect(findDefaultAgentRole(key)?.description.length).toBeGreaterThan(0);
    }
  });

  it("grants least privilege with no tools", () => {
    for (const role of defaultAgentRoster) {
      expect(role.allowedTools).toEqual([]);
      expect(role.autonomyLevel).toBe("propose");
      expect(role.allowedCapabilities.length).toBeGreaterThan(0);
      expect(new Set(role.allowedCapabilities).size).toBe(
        role.allowedCapabilities.length,
      );
      for (const capability of role.allowedCapabilities) {
        expect(agentCapabilityRegistry).toContain(capability);
      }
      expect(role.allowedCapabilities).not.toContain("editorial.mutate");
      expect(role.allowedCapabilities).not.toContain("sources.manage");
      expect(role.allowedCapabilities).not.toContain("ingestion.run");
      expect(role.allowedCapabilities).not.toContain("users.manage");
    }
  });

  it("routes only to existing task categories", () => {
    for (const role of defaultAgentRoster) {
      const category = role.modelConfig.taskCategory;
      if (category) expect(taskCategories).toContain(category);
    }
    expect(findDefaultAgentRole("monitoring")?.modelConfig.taskCategory).toBe(
      undefined,
    );
    expect(findDefaultAgentRole("integrity")?.modelConfig.taskCategory).toBe(
      undefined,
    );
  });

  it("passes its own structural guard", () => {
    expect(() => assertDefaultAgentRoster()).not.toThrow();
    expect(() =>
      assertDefaultAgentRoster([
        {
          ...defaultAgentRoster[0],
          allowedTools: ["shell"],
        },
      ]),
    ).toThrow(/must not declare tools/);
  });
});
