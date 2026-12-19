import { describe, expect, it } from "vitest";
import { roleHasPermission } from "@/modules/auth/roles";

describe("role permissions", () => {
  it("grants least-privilege read-only access", () => {
    expect(roleHasPermission("read_only", "content.read")).toBe(true);
    expect(roleHasPermission("read_only", "sources.manage")).toBe(false);
  });

  it("grants review permissions to reviewers", () => {
    expect(roleHasPermission("reviewer", "editorial.mutate")).toBe(true);
    expect(roleHasPermission("reviewer", "users.manage")).toBe(false);
  });

  it("grants user management only to administrators", () => {
    expect(roleHasPermission("administrator", "users.manage")).toBe(true);
    expect(roleHasPermission("editor", "users.manage")).toBe(false);
  });
});

describe("role permission matrix", () => {
  const roles = [
    "administrator",
    "editor",
    "reviewer",
    "analyst",
    "read_only",
  ] as const;
  const permissions = [
    "users.manage",
    "sources.manage",
    "editorial.mutate",
    "editorial.propose",
    "ingestion.run",
    "content.read",
  ];

  it("never grants a permission to an unknown role combination", () => {
    const grants = Object.fromEntries(
      roles.map((role) => [
        role,
        permissions.filter((permission) => roleHasPermission(role, permission)),
      ]),
    );
    expect(grants).toEqual({
      administrator: [
        "users.manage",
        "sources.manage",
        "editorial.mutate",
        "editorial.propose",
        "ingestion.run",
        "content.read",
      ],
      editor: [
        "sources.manage",
        "editorial.mutate",
        "editorial.propose",
        "ingestion.run",
        "content.read",
      ],
      reviewer: ["editorial.mutate", "editorial.propose", "content.read"],
      analyst: ["editorial.propose", "content.read"],
      read_only: ["content.read"],
    });
  });

  it("keeps read-only and analyst roles unable to mutate editorially", () => {
    for (const role of ["read_only", "analyst"] as const) {
      expect(roleHasPermission(role, "editorial.mutate")).toBe(false);
      expect(roleHasPermission(role, "sources.manage")).toBe(false);
      expect(roleHasPermission(role, "users.manage")).toBe(false);
    }
  });

  it("denies privileges that no role should hold implicitly", () => {
    expect(roleHasPermission("reviewer", "users.manage")).toBe(false);
    expect(roleHasPermission("editor", "users.manage")).toBe(false);
    expect(roleHasPermission("read_only", "ingestion.run")).toBe(false);
  });
});
