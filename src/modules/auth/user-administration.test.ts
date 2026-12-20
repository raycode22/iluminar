import { describe, expect, it } from "vitest";
import { removesLastActiveAdministrator } from "@/modules/auth/user-administration";

describe("last active administrator protection", () => {
  it("blocks demoting or deactivating the only active administrator", () => {
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 1,
        targetRole: "administrator",
        targetStatus: "active",
        nextRole: "editor",
      }),
    ).toBe(true);
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 1,
        targetRole: "administrator",
        targetStatus: "active",
        nextStatus: "inactive",
      }),
    ).toBe(true);
  });

  it("allows the change when another active administrator remains", () => {
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 2,
        targetRole: "administrator",
        targetStatus: "active",
        nextRole: "editor",
      }),
    ).toBe(false);
  });

  it("ignores non-administrators and changes that keep administrator access", () => {
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 1,
        targetRole: "editor",
        targetStatus: "active",
        nextRole: "reviewer",
      }),
    ).toBe(false);
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 1,
        targetRole: "administrator",
        targetStatus: "inactive",
        nextStatus: "active",
      }),
    ).toBe(false);
    expect(
      removesLastActiveAdministrator({
        activeAdministrators: 1,
        targetRole: "administrator",
        targetStatus: "active",
        nextRole: "administrator",
        nextStatus: "active",
      }),
    ).toBe(false);
  });
});
