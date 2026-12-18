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
